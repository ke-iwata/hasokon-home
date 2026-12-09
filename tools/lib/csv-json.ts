/**
 * CSV ⇔ JSON 変換の純関数。
 *
 * 仕様: docs/features/csv-json-henkan.md
 *
 * - 通信しない（`fetch` を使わない）。DOM・React に依存しない（Web Worker と Node のテストから呼ぶ）
 * - CSV の読み方は RFC 4180（`"` 囲み・`""`・セル内の改行）に従い、壊れた行は行番号で返す
 * - 文字コードの判別は lib/charset-guess.ts（URL デコード・Base64 と共有）
 * - JSON の構文エラーは lib/json-seikei.ts の `checkJson` と同じ言い回し
 * - Shift_JIS への符号化は、ブラウザ標準の `TextDecoder('shift_jis')` を一度だけ総なめにして
 *   逆引きの表を作る（変換表のデータをバンドルに持たない。WHATWG Encoding Standard の
 *   Shift_JIS encoder と同じく、0xED・0xEE 行（NEC 選定 IBM 拡張）は符号化に使わない）
 */

import { guessCharsetOfBytes, type Charset } from '@/lib/charset-guess';
import { checkJson, MAX_INPUT_BYTES as JSON_CHECK_MAX_BYTES, type JsonNode } from '@/lib/json-seikei';

// ---------------------------------------------------------------------------
// 定数
// ---------------------------------------------------------------------------

/** 固まらずに処理する上限（仕様「共通」） */
export const MAX_INPUT_BYTES = 10 * 1024 * 1024;
/** 行数の上限。超えたら「先頭 10 万行だけ」を選べる */
export const MAX_ROWS = 100_000;
/** 壊れた行を一覧に出す件数 */
export const ISSUE_LIST_MAX = 20;
/** プレビューに出す行数 */
export const PREVIEW_ROWS = 50;
/** 区切り文字の自動判定で見る行数 */
export const DETECT_LINES = 20;
/** 入れ子をドットで平らにする深さ */
export const FLATTEN_DEPTH = 3;

export type Delimiter = ',' | '\t' | ';' | '|';

export const DELIMITERS: readonly Delimiter[] = [',', '\t', ';', '|'];

export const DELIMITER_LABELS: Record<Delimiter, string> = {
  ',': 'カンマ（,）',
  '\t': 'タブ',
  ';': 'セミコロン（;）',
  '|': '縦線（|）',
};

/** CSV を読むときに選べる文字コード */
export type InputCharset = Extract<Charset, 'utf-8' | 'shift_jis' | 'euc-jp'>;
export const INPUT_CHARSETS: readonly InputCharset[] = ['utf-8', 'shift_jis', 'euc-jp'];

/** CSV を書き出すときの文字コード */
export type OutputEncoding = 'utf8-bom' | 'utf8' | 'sjis';

export const OUTPUT_ENCODING_LABELS: Record<OutputEncoding, string> = {
  'utf8-bom': 'UTF-8（BOM付き・Excel向け）',
  utf8: 'UTF-8（BOMなし・プログラム向け）',
  sjis: 'Shift_JIS（古い業務システム向け）',
};

export type JsonFormat = 'pretty' | 'minify' | 'jsonl';

export const JSON_FORMAT_LABELS: Record<JsonFormat, string> = {
  pretty: '整形',
  minify: '1行',
  jsonl: 'JSON Lines',
};

// ---------------------------------------------------------------------------
// バイト列 → 文字列（文字コードの判別）
// ---------------------------------------------------------------------------

/** 判別に使う先頭のバイト数（10MB を全部配列にしないため） */
const GUESS_SAMPLE_BYTES = 64 * 1024;

export interface DecodedCsv {
  text: string;
  charset: InputCharset;
  /** 先頭に BOM（EF BB BF）があった（UTF-8 と確定し、値には混ぜない） */
  bom: boolean;
}

/** 先頭の BOM があるか */
export function hasUtf8Bom(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

/** バイト列の文字コードを当てる。BOM があれば UTF-8 と確定 */
export function guessInputCharset(bytes: Uint8Array): InputCharset {
  if (hasUtf8Bom(bytes)) return 'utf-8';
  let end = Math.min(bytes.length, GUESS_SAMPLE_BYTES);
  if (end < bytes.length) {
    // 改行（0x0A）で切る。Shift_JIS の2バイト目に 0x0A は来ないので、文字の途中で切れない
    const nl = bytes.lastIndexOf(0x0a, end - 1);
    if (nl > 0) end = nl + 1;
  }
  const guess = guessCharsetOfBytes(bytes.subarray(0, end));
  if (guess.unreadable) return 'utf-8';
  if (guess.charset === 'shift_jis' || guess.charset === 'euc-jp') return guess.charset;
  return 'utf-8';
}

/** バイト列を文字列にする。charset を省くと自動判別。BOM は値に混ぜない */
export function decodeCsvBytes(bytes: Uint8Array, charset?: InputCharset): DecodedCsv {
  const bom = hasUtf8Bom(bytes);
  const cs = charset ?? guessInputCharset(bytes);
  const body = bom && cs === 'utf-8' ? bytes.subarray(3) : bytes;
  const text = new TextDecoder(cs, { ignoreBOM: true }).decode(body);
  return { text, charset: cs, bom };
}

// ---------------------------------------------------------------------------
// CSV の読み取り（RFC 4180）
// ---------------------------------------------------------------------------

export interface CsvParse {
  rows: string[][];
  /** rows[i] が始まる物理行（1 始まり。セル内の改行も1行に数える） */
  rowLines: number[];
  /** 閉じていない `"` が始まった行（なければ null） */
  unclosedQuoteLine: number | null;
  /** maxRows で打ち切った */
  truncated: boolean;
}

/**
 * CSV を行・セルに分ける。
 *
 * - `"` で始まるセルは、区切り・改行・`""`（`"` 1つ）を含めてよい
 * - 閉じた `"` のあとに区切り以外が続いたら、そのまま値に足す（Excel と同じく寛容に）
 * - セルの途中の `"` はただの文字
 * - 改行は CRLF・LF・CR のどれでもよい。最後の改行はあってもなくてもよい
 * - 空の行（セルが1つで空）は飛ばす
 */
export function parseCsv(
  input: string,
  delimiter: Delimiter,
  maxRows = Infinity,
  onProgress?: (fraction: number) => void,
): CsvParse {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  const rowLines: number[] = [];
  const n = text.length;
  const d = delimiter.charCodeAt(0);
  let i = 0;
  let line = 1;
  let unclosedQuoteLine: number | null = null;
  let truncated = false;
  let nextProgress = 1 << 18;

  while (i < n) {
    if (rows.length >= maxRows) {
      truncated = true;
      break;
    }
    if (onProgress && i >= nextProgress) {
      onProgress(i / n);
      nextProgress = i + (1 << 18);
    }
    const startLine = line;
    const row: string[] = [];
    let endOfRow = false;
    while (!endOfRow) {
      let cell = '';
      if (text.charCodeAt(i) === 0x22) {
        // 囲まれたセル
        const quoteLine = line;
        i += 1;
        let closed = false;
        let start = i;
        while (i < n) {
          const c = text.charCodeAt(i);
          if (c === 0x22) {
            if (text.charCodeAt(i + 1) === 0x22) {
              cell += text.slice(start, i + 1);
              i += 2;
              start = i;
              continue;
            }
            cell += text.slice(start, i);
            i += 1;
            closed = true;
            break;
          }
          if (c === 0x0a) line += 1;
          else if (c === 0x0d && text.charCodeAt(i + 1) !== 0x0a) line += 1;
          i += 1;
        }
        if (!closed) {
          cell += text.slice(start, i);
          if (unclosedQuoteLine === null) unclosedQuoteLine = quoteLine;
        }
        // 閉じた " のあとの、区切り・改行までの文字はそのまま足す
        const restStart = i;
        while (i < n) {
          const c = text.charCodeAt(i);
          if (c === d || c === 0x0a || c === 0x0d) break;
          i += 1;
        }
        cell += text.slice(restStart, i);
      } else {
        const start = i;
        while (i < n) {
          const c = text.charCodeAt(i);
          if (c === d || c === 0x0a || c === 0x0d) break;
          i += 1;
        }
        cell = text.slice(start, i);
      }
      row.push(cell);
      if (i >= n) {
        endOfRow = true;
      } else {
        const c = text.charCodeAt(i);
        if (c === d) {
          i += 1;
          // 区切りで終わる入力は、最後に空のセルが1つある
          if (i >= n) {
            row.push('');
            endOfRow = true;
          }
        } else {
          // 改行
          if (c === 0x0d && text.charCodeAt(i + 1) === 0x0a) i += 2;
          else i += 1;
          line += 1;
          endOfRow = true;
        }
      }
    }
    if (row.length === 1 && row[0] === '') continue;
    rows.push(row);
    rowLines.push(startLine);
  }
  return { rows, rowLines, unclosedQuoteLine, truncated };
}

/**
 * 区切り文字の自動判定。先頭 20 行を `"` の外だけ数え、
 * 列数がそろう（2 列以上で、行ごとの列数が同じ）ものを選ぶ。
 * どれもそろわなければ、2 列以上になる行がいちばん多いもの。何も無ければカンマ。
 */
export function detectDelimiter(text: string): Delimiter {
  // 先頭 20 行（セル内の改行は数えない）を取り出す。長すぎる入力でも先頭だけ見る
  const head = text.slice(0, 256 * 1024);
  let best: { delim: Delimiter; score: number } | null = null;
  for (const delim of DELIMITERS) {
    const { rows } = parseCsv(head, delim, DETECT_LINES);
    // 打ち切りで最後の行が半端になりうるので、2 行以上あるときは最後を除く
    const sample = rows.length > 2 && head.length < text.length ? rows.slice(0, -1) : rows;
    if (sample.length === 0) continue;
    const counts = sample.map((r) => r.length);
    const multi = counts.filter((c) => c >= 2).length;
    if (multi === 0) continue;
    const first = counts[0];
    const consistent = counts.every((c) => c === first) && first >= 2;
    // そろっているものを最優先。同点なら列数の多いもの、さらに同点なら DELIMITERS の順
    const score = (consistent ? 1_000_000 : 0) + multi * 1000 + Math.min(first, 999);
    if (!best || score > best.score) best = { delim, score };
  }
  return best?.delim ?? ',';
}

// ---------------------------------------------------------------------------
// 見出し・値の型
// ---------------------------------------------------------------------------

export interface HeaderRename {
  /** 何列目か（1 始まり） */
  column: number;
  from: string;
  to: string;
}

/**
 * 見出しの重複・空を付け直す。空は `列3`（3 列目）、重複は後から現れたほうに `氏名_2`・`氏名_3`。
 * 付け直した名前がほかの見出しとぶつかるときは、さらに番号を進める
 */
export function normalizeHeaders(raw: readonly string[]): { headers: string[]; renamed: HeaderRename[] } {
  const taken = new Set<string>();
  const headers: string[] = [];
  const renamed: HeaderRename[] = [];
  // 元からある名前は先に押さえる（後ろの空の列が `列3` を名乗って、元の `列3` を押しのけないように）
  const original = new Set(raw.filter((h) => h !== ''));
  raw.forEach((h, idx) => {
    let name = h;
    if (name === '') {
      name = `列${idx + 1}`;
      let k = 2;
      while (taken.has(name) || (original.has(name) && raw.indexOf(name) !== idx)) name = `列${idx + 1}_${k++}`;
    } else if (taken.has(name)) {
      let k = 2;
      while (taken.has(`${h}_${k}`) || original.has(`${h}_${k}`)) k++;
      name = `${h}_${k}`;
    }
    taken.add(name);
    headers.push(name);
    if (name !== h) renamed.push({ column: idx + 1, from: h, to: name });
  });
  return { headers, renamed };
}

export type CellValue = string | number | boolean | null;

/** 数値・桁区切り・全角数字など、数に見える書き方（文字列のまま残した件数を数えるため） */
const LOOKS_NUMERIC = /^[+\-＋－]?(?:[0-9０-９][0-9０-９,，]*(?:[.．][0-9０-９]*)?|[.．][0-9０-９]+)(?:[eE][+\-]?[0-9]+)?$/;

/**
 * 「数値・真偽・空を変換」の規則（仕様「CSV → JSON」4）。
 *
 * - 数値にするのは `String(Number(s)) === s` が成り立つセルだけ（元の書き方に戻せるものだけ）
 * - 真偽は `true` / `false`（小文字ちょうど）だけ
 * - 空文字のセルだけを `null`
 */
export function convertCell(s: string): CellValue {
  if (s === '') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  const num = Number(s);
  if (Number.isFinite(num) && String(num) === s) return num;
  return s;
}

/** convertCell で文字列のまま残る、数に見えるセルか */
export function keptAsNumericString(s: string): boolean {
  return typeof convertCell(s) === 'string' && LOOKS_NUMERIC.test(s);
}

// ---------------------------------------------------------------------------
// CSV → JSON
// ---------------------------------------------------------------------------

export interface RowIssue {
  /** 物理行（1 始まり） */
  line: number;
  kind: 'columns' | 'quote';
  message: string;
}

export interface CsvToJsonOptions {
  /** 'auto' で自動判定 */
  delimiter: Delimiter | 'auto';
  /** 1 行目を見出しにする */
  header: boolean;
  /** 数値・真偽・空を変換する（false＝すべて文字列） */
  typed: boolean;
  /** 10 万行を超えたら先頭だけ変換する */
  allowTruncate?: boolean;
}

export type CsvToJsonResult =
  | {
      ok: true;
      /** 見出しありならオブジェクトの配列、なしなら配列の配列 */
      records: Record<string, CellValue>[] | CellValue[][];
      headers: string[];
      renamed: HeaderRename[];
      delimiter: Delimiter;
      /** 先頭 ISSUE_LIST_MAX 件 */
      issues: RowIssue[];
      issueCount: number;
      /** 「数値・真偽・空を変換」で、数に見えるが文字列のまま残したセルの数 */
      keptAsString: number;
      /** 見出しを除くデータの行数 */
      rowCount: number;
      /** 先頭 10 万行で打ち切った */
      truncated: boolean;
    }
  | { ok: false; reason: 'empty' | 'too-many-rows'; message: string };

export function csvToJson(
  text: string,
  options: CsvToJsonOptions,
  onProgress?: (fraction: number) => void,
): CsvToJsonResult {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (body.trim() === '') return { ok: false, reason: 'empty', message: 'CSV を貼り付けるか、ファイルを選んでください。' };
  const delimiter = options.delimiter === 'auto' ? detectDelimiter(body) : options.delimiter;
  const limit = MAX_ROWS + (options.header ? 1 : 0);
  const parsed = parseCsv(body, delimiter, limit, onProgress);
  if (parsed.truncated && !options.allowTruncate) {
    return {
      ok: false,
      reason: 'too-many-rows',
      message: `${MAX_ROWS.toLocaleString('ja-JP')} 行を超えています。先頭 ${MAX_ROWS.toLocaleString('ja-JP')} 行だけ変換できます。`,
    };
  }
  const { rows, rowLines } = parsed;
  const issues: RowIssue[] = [];
  let issueCount = 0;
  const addIssue = (issue: RowIssue) => {
    issueCount += 1;
    if (issues.length < ISSUE_LIST_MAX) issues.push(issue);
  };
  if (parsed.unclosedQuoteLine !== null) {
    addIssue({
      line: parsed.unclosedQuoteLine,
      kind: 'quote',
      message: `${parsed.unclosedQuoteLine} 行目の " が閉じていません。この行から最後まで1つのセルとして読まれています。`,
    });
  }

  let headers: string[] = [];
  let renamed: HeaderRename[] = [];
  let dataStart = 0;
  if (options.header && rows.length > 0) {
    ({ headers, renamed } = normalizeHeaders(rows[0]));
    dataStart = 1;
  }
  const expected = options.header ? headers.length : (rows[0]?.length ?? 0);

  let keptAsString = 0;
  const cell = (s: string): CellValue => {
    if (!options.typed) return s;
    const v = convertCell(s);
    if (typeof v === 'string' && LOOKS_NUMERIC.test(s)) keptAsString += 1;
    return v;
  };

  const records: (Record<string, CellValue> | CellValue[])[] = [];
  for (let r = dataStart; r < rows.length; r++) {
    const row = rows[r];
    if (row.length !== expected) {
      const what = options.header ? '見出し' : '1 行目';
      const extra =
        // 見出しなし（配列の配列）は全セルをそのまま残すので、捨てた・埋めたとは書かない
        !options.header
          ? ''
          : row.length > expected
            ? `余った ${row.length - expected} 個のセルは捨てました。`
            : '足りない列は空にしました。';
      addIssue({
        line: rowLines[r],
        kind: 'columns',
        message: `${rowLines[r]} 行目は ${row.length} 列あります（${what}は ${expected} 列）。${extra}`,
      });
    }
    if (options.header) {
      const obj: Record<string, CellValue> = {};
      for (let c = 0; c < headers.length; c++) {
        const key = headers[c];
        const value = cell(row[c] ?? '');
        // obj['__proto__'] = … はプロトタイプへの代入になり、列が黙って消える。自前のプロパティとして入れる
        if (key === '__proto__') Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
        else obj[key] = value;
      }
      records.push(obj);
    } else {
      records.push(row.map(cell));
    }
  }
  // 行番号の順に並べる（閉じていない " は最後に見つかるが、行は前にある）
  issues.sort((a, b) => a.line - b.line);

  return {
    ok: true,
    records: records as Record<string, CellValue>[] | CellValue[][],
    headers,
    renamed,
    delimiter,
    issues,
    issueCount,
    keptAsString,
    rowCount: rows.length - dataStart,
    truncated: parsed.truncated,
  };
}

/** JSON の文字列にする。JSON Lines は 1 行 1 レコード */
export function renderJson(records: readonly unknown[], format: JsonFormat): string {
  if (format === 'jsonl') return records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : '');
  if (format === 'minify') return JSON.stringify(records);
  return JSON.stringify(records, null, 2);
}

// ---------------------------------------------------------------------------
// JSON → CSV
// ---------------------------------------------------------------------------

/**
 * JSON の値。数値は元の書き方（`raw`）のまま持つ
 * （12345678901234567890 や 1.50 を JavaScript の数に丸めないため）
 */
export type JValue =
  | string
  | boolean
  | null
  | { num: string }
  | JValue[]
  | { obj: [string, JValue][] };

function isNum(v: JValue): v is { num: string } {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'num' in v;
}
function isObj(v: JValue): v is { obj: [string, JValue][] } {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'obj' in v;
}

/** json-seikei の木を JValue に。同じキーが2回あれば後ろの値（JSON.parse と同じ） */
function fromTree(node: JsonNode): JValue {
  switch (node.kind) {
    case 'string':
      return JSON.parse(`"${node.raw}"`) as string;
    case 'number':
      return { num: node.raw };
    case 'literal':
      return node.raw === 'null' ? null : node.raw === 'true';
    case 'array':
      return node.items.map(fromTree);
    case 'object': {
      const map = new Map<string, JValue>();
      for (const m of node.members) {
        const key = JSON.parse(`"${m.key}"`) as string;
        map.delete(key);
        map.set(key, fromTree(m.value));
      }
      return { obj: [...map.entries()] };
    }
  }
}

/** JSON.parse の結果を JValue に（5MB を超えて木を作らないとき） */
function fromPlain(v: unknown): JValue {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return { num: String(v) };
  if (Array.isArray(v)) return v.map(fromPlain);
  return { obj: Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, fromPlain(x)] as [string, JValue]) };
}

/** JValue を JSON の文字列に（セルに入れるとき。数値は元の書き方のまま） */
export function stringifyJValue(v: JValue): string {
  if (v === null) return 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return String(v);
  if (isNum(v)) return v.num;
  if (Array.isArray(v)) return `[${v.map(stringifyJValue).join(',')}]`;
  return `{${v.obj.map(([k, x]) => `${JSON.stringify(k)}:${stringifyJValue(x)}`).join(',')}}`;
}

export type JsonInput =
  | { ok: true; kind: 'objects' | 'arrays'; items: JValue[]; jsonLines: boolean }
  | { ok: false; message: string; line?: number; column?: number; hint?: string };

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** 1 つの JSON を読む。エラーは json-seikei と同じ言い回し */
function readOneJson(text: string): { ok: true; value: JValue } | { ok: false; message: string; line: number; column: number; hint?: string } {
  if (utf8Length(text) <= JSON_CHECK_MAX_BYTES) {
    const check = checkJson(text);
    if (check.ok) return { ok: true, value: fromTree(check.tree) };
    return { ok: false, message: check.message, line: check.line, column: check.column, hint: check.hint };
  }
  // 大きい入力は JSON.parse だけで読む（数値の書き方は保てない）
  try {
    const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    return { ok: true, value: fromPlain(JSON.parse(body)) };
  } catch (e) {
    return { ok: false, message: `JSON として読めません（${(e as Error).message}）`, line: 0, column: 0 };
  }
}

/**
 * JSON → CSV の入力を読む。オブジェクトの配列（ふつう）・配列の配列・JSON Lines を受け付ける。
 * オブジェクトが1つだけなら 1 行の表として扱う
 */
export function readJsonInput(text: string): JsonInput {
  if (text.trim() === '') return { ok: false, message: 'JSON を貼り付けるか、ファイルを選んでください。' };
  const one = readOneJson(text);
  let items: JValue[];
  let jsonLines = false;
  if (one.ok) {
    if (Array.isArray(one.value)) items = one.value;
    else if (isObj(one.value)) items = [one.value];
    else return { ok: false, message: 'オブジェクトの配列（[{…}, {…}]）か、配列の配列を入れてください。' };
  } else {
    // JSON Lines（1 行に 1 つの JSON）として読めるか
    const lines = text.split(/\r\n|\n|\r/);
    const values: JValue[] = [];
    let lineError: { line: number; message: string; column: number; hint?: string } | null = null;
    let nonEmpty = 0;
    for (let i = 0; i < lines.length; i++) {
      const l = i === 0 && lines[i].charCodeAt(0) === 0xfeff ? lines[i].slice(1) : lines[i];
      if (l.trim() === '') continue;
      nonEmpty += 1;
      const r = readOneJson(l);
      if (!r.ok) {
        lineError = { line: i + 1, column: r.column, message: r.message, hint: r.hint };
        break;
      }
      values.push(r.value);
    }
    if (lineError || nonEmpty < 2) {
      // JSON Lines らしい（2 行目までは読めた）ときはその行を、そうでなければ JSON としてのエラーを出す
      if (lineError && values.length >= 2) {
        return { ok: false, message: `JSON Lines の ${lineError.line} 行目：${lineError.message}`, line: lineError.line, column: lineError.column, hint: lineError.hint };
      }
      return { ok: false, message: one.message, line: one.line || undefined, column: one.column || undefined, hint: one.hint };
    }
    items = values;
    jsonLines = true;
  }
  if (items.length === 0) return { ok: true, kind: 'objects', items, jsonLines };
  if (Array.isArray(items[0])) {
    const bad = items.findIndex((x) => !Array.isArray(x));
    if (bad >= 0) return { ok: false, message: `${bad + 1} 件目が配列ではありません。配列の配列は、すべての要素を配列にしてください。` };
    return { ok: true, kind: 'arrays', items, jsonLines };
  }
  const bad = items.findIndex((x) => !isObj(x));
  if (bad >= 0) return { ok: false, message: `${bad + 1} 件目がオブジェクトではありません。オブジェクトの配列（[{…}, {…}]）にしてください。` };
  return { ok: true, kind: 'objects', items, jsonLines };
}

export interface ColumnRename {
  /** 元のキーの道筋（入れ子なら複数） */
  path: string[];
  /** ドットでつないだ名前 */
  from: string;
  to: string;
}

export interface Flattened {
  columns: string[];
  rows: string[][];
  /** rows と同じ形。JSON で数値だったセルは true（数式インジェクション対策をかけない） */
  numeric: boolean[][];
  renamed: ColumnRename[];
  /** 深さ 3 を超えた・配列の値を JSON の文字列にしたセルの数 */
  jsonCells: number;
}

/** セルに入れる文字列（数値は元の書き方・null は空・真偽は true/false） */
function scalarCell(v: JValue): string {
  if (v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return String(v);
  if (isNum(v)) return v.num;
  return stringifyJValue(v);
}

/**
 * オブジェクトの配列を表にする。列は全オブジェクトのキーの和集合を最初に現れた順。
 * 入れ子のオブジェクトは `住所.市区町村` のようにドットでつなぐ（深さ 3 まで）。
 * 元から `"住所.市区町村"` というキーがあってぶつかるときは、後から現れたほうに `_2`・`_3`
 */
export function flattenObjects(items: readonly JValue[]): Flattened {
  const colIndex = new Map<string, number>(); // 道筋の識別子 → 列番号
  const names: string[] = [];
  const taken = new Set<string>();
  const renamed: ColumnRename[] = [];
  let jsonCells = 0;
  const rows: Map<number, string>[] = [];
  const numericCells: Set<number>[] = [];

  const columnFor = (path: string[]): number => {
    const id = JSON.stringify(path);
    const found = colIndex.get(id);
    if (found !== undefined) return found;
    const base = path.join('.');
    let name = base;
    let k = 2;
    while (taken.has(name)) name = `${base}_${k++}`;
    if (name !== base) renamed.push({ path, from: base, to: name });
    taken.add(name);
    names.push(name);
    colIndex.set(id, names.length - 1);
    return names.length - 1;
  };

  for (const item of items) {
    const row = new Map<number, string>();
    const nums = new Set<number>();
    const walk = (v: JValue, path: string[]) => {
      if (isObj(v) && path.length < FLATTEN_DEPTH && v.obj.length > 0) {
        for (const [k, x] of v.obj) walk(x, [...path, k]);
        return;
      }
      if (path.length === 0) return;
      if (Array.isArray(v) || isObj(v)) jsonCells += 1;
      const col = columnFor(path);
      row.set(col, scalarCell(v));
      if (isNum(v)) nums.add(col);
      else nums.delete(col);
    };
    if (isObj(item)) for (const [k, x] of item.obj) walk(x, [k]);
    rows.push(row);
    numericCells.push(nums);
  }
  return {
    columns: names,
    rows: rows.map((r) => names.map((_, i) => r.get(i) ?? '')),
    numeric: numericCells.map((n) => names.map((_, i) => n.has(i))),
    renamed,
    jsonCells,
  };
}

/** 配列の配列をそのまま表にする（1 行目が見出しのことが多いが、手を加えない） */
export function arraysToRows(items: readonly JValue[]): { rows: string[][]; numeric: boolean[][]; jsonCells: number } {
  let jsonCells = 0;
  const rows = items.map((row) =>
    (row as JValue[]).map((v) => {
      if (Array.isArray(v) || isObj(v)) jsonCells += 1;
      return scalarCell(v);
    }),
  );
  const numeric = items.map((row) => (row as JValue[]).map(isNum));
  return { rows, numeric, jsonCells };
}

/** 数値として読める文字列（数式インジェクション対策の対象外。仕様「JSON → CSV」5(a)） */
const NUMERIC_LIKE = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const FORMULA_START = /^[=+\-@\t\r]/;

/** セルの先頭に `'` を付けるべきか（OWASP「CSV Injection」） */
export function needsFormulaGuard(cell: string): boolean {
  return FORMULA_START.test(cell) && !NUMERIC_LIKE.test(cell);
}

/** 出力の文字コードごとの数式インジェクション対策の既定（Excel で開く前提ならオン） */
export function defaultFormulaGuard(encoding: OutputEncoding): boolean {
  return encoding !== 'utf8';
}

export interface CsvWriteOptions {
  delimiter: ',' | '\t';
  newline: 'crlf' | 'lf';
  formulaGuard: boolean;
}

/** 1 つのセルを CSV に書く。区切り・`"`・改行を含むなら `"` で囲む */
export function escapeCell(cell: string, delimiter: string): string {
  if (cell.includes('"') || cell.includes(delimiter) || cell.includes('\n') || cell.includes('\r')) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

/**
 * 表を CSV に書く。numeric（table と同じ形）で true のセルは JSON で数値だったもので、
 * 数式になりえないので数式インジェクション対策をかけない（`-1.5e-7` に ' を付けない）
 */
export function writeCsv(
  table: readonly (readonly string[])[],
  options: CsvWriteOptions,
  numeric?: readonly (readonly boolean[])[],
): { text: string; guarded: number } {
  const nl = options.newline === 'crlf' ? '\r\n' : '\n';
  let guarded = 0;
  const lines = table.map((row, r) =>
    row
      .map((c, i) => {
        let cell = c;
        if (options.formulaGuard && !numeric?.[r]?.[i] && needsFormulaGuard(cell)) {
          cell = `'${cell}`;
          guarded += 1;
        }
        return escapeCell(cell, options.delimiter);
      })
      .join(options.delimiter),
  );
  return { text: lines.length ? lines.join(nl) + nl : '', guarded };
}

export type JsonToCsvResult =
  | {
      ok: true;
      text: string;
      /** 見出しを含む表（プレビュー用。先頭 PREVIEW_ROWS+1 行） */
      preview: string[][];
      kind: 'objects' | 'arrays';
      jsonLines: boolean;
      /** 見出しを除く行数 */
      rowCount: number;
      columnCount: number;
      renamed: ColumnRename[];
      jsonCells: number;
      /** 先頭に ' を付けたセルの数 */
      guarded: number;
    }
  | { ok: false; message: string; line?: number; column?: number; hint?: string };

export function jsonToCsv(text: string, options: CsvWriteOptions): JsonToCsvResult {
  const input = readJsonInput(text);
  if (!input.ok) return input;
  let table: string[][];
  let numeric: boolean[][];
  let renamed: ColumnRename[] = [];
  let jsonCells: number;
  let rowCount: number;
  if (input.kind === 'objects') {
    const flat = flattenObjects(input.items);
    table = [flat.columns, ...flat.rows];
    numeric = [flat.columns.map(() => false), ...flat.numeric];
    renamed = flat.renamed;
    jsonCells = flat.jsonCells;
    rowCount = flat.rows.length;
  } else {
    const a = arraysToRows(input.items);
    table = a.rows;
    numeric = a.numeric;
    jsonCells = a.jsonCells;
    rowCount = Math.max(0, a.rows.length - 1);
  }
  const { text: csv, guarded } = writeCsv(table, options, numeric);
  return {
    ok: true,
    text: csv,
    preview: table.slice(0, PREVIEW_ROWS + 1),
    kind: input.kind,
    jsonLines: input.jsonLines,
    rowCount,
    columnCount: table.reduce((m, r) => Math.max(m, r.length), 0),
    renamed,
    jsonCells,
    guarded,
  };
}

// ---------------------------------------------------------------------------
// 文字列 → バイト列（出力の文字コード）
// ---------------------------------------------------------------------------

let sjisTable: Map<number, number> | null = null;

/**
 * Shift_JIS（Windows-31J）の逆引きの表。`TextDecoder('shift_jis')` で全ての2バイトを一度読んで作る。
 * WHATWG の encoder と同じく 0xED・0xEE 行（NEC 選定 IBM 拡張。同じ字が 0xFA〜0xFC にある）は使わず、
 * 同じ字が2か所にあるときは先に現れたほう（NEC 特殊文字の ≒ など）を使う
 */
function shiftJisTable(): Map<number, number> {
  if (sjisTable) return sjisTable;
  const map = new Map<number, number>();
  const d = new TextDecoder('shift_jis', { fatal: false });
  for (let lead = 0x81; lead <= 0xfc; lead++) {
    if (lead >= 0xa0 && lead <= 0xdf) continue;
    if (lead === 0xed || lead === 0xee) continue;
    for (let trail = 0x40; trail <= 0xfc; trail++) {
      if (trail === 0x7f) continue;
      const ch = d.decode(Uint8Array.of(lead, trail));
      if (ch.length !== 1 || ch === '�') continue;
      const cp = ch.charCodeAt(0);
      // 私用領域（0xF040〜の外字）は書き出さない
      if (cp >= 0xe000 && cp <= 0xf8ff) continue;
      if (!map.has(cp)) map.set(cp, (lead << 8) | trail);
    }
  }
  // WHATWG の encoder が足している対応（¥→5C・‾→7E・−→817C）
  map.set(0xa5, 0x5c);
  map.set(0x203e, 0x7e);
  map.set(0x2212, 0x817c);
  sjisTable = map;
  return map;
}

export type EncodeResult =
  | { ok: true; bytes: Uint8Array }
  | {
      ok: false;
      /** 表せない文字（最初の1つ） */
      char: string;
      /** 何行目の何文字目か（1 始まり。CSV の物理行） */
      line: number;
      column: number;
      /** 表せない文字の数 */
      count: number;
    };

/** Shift_JIS に符号化する。表せない文字があれば位置を返して止める（黙って ? にしない） */
export function encodeShiftJis(text: string): EncodeResult {
  const table = shiftJisTable();
  const out = new Uint8Array(text.length * 2);
  let o = 0;
  let line = 1;
  let col = 1;
  let first: { char: string; line: number; column: number } | null = null;
  let count = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) {
      out[o++] = cp;
    } else if (cp >= 0xff61 && cp <= 0xff9f) {
      out[o++] = cp - 0xff61 + 0xa1;
    } else {
      const code = cp <= 0xffff ? table.get(cp) : undefined;
      if (code === undefined) {
        count += 1;
        if (!first) first = { char: ch, line, column: col };
      } else if (code < 0x100) {
        out[o++] = code;
      } else {
        out[o++] = code >> 8;
        out[o++] = code & 0xff;
      }
    }
    if (ch === '\n') {
      line += 1;
      col = 1;
    } else if (ch !== '\r') {
      col += 1;
    }
  }
  if (first) return { ok: false, ...first, count };
  return { ok: true, bytes: out.slice(0, o) };
}

/** 出力の文字コードでバイト列にする */
export function encodeOutput(text: string, encoding: OutputEncoding): EncodeResult {
  if (encoding === 'sjis') return encodeShiftJis(text);
  const body = new TextEncoder().encode(text);
  if (encoding === 'utf8') return { ok: true, bytes: body };
  const bytes = new Uint8Array(body.length + 3);
  bytes.set([0xef, 0xbb, 0xbf], 0);
  bytes.set(body, 3);
  return { ok: true, bytes };
}

/** 表せない文字の説明（絵文字なら U+ の番号も） */
export function describeUnencodable(r: Extract<EncodeResult, { ok: false }>): string {
  const cp = r.char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
  const more = r.count > 1 ? `（ほか ${r.count - 1} 文字）` : '';
  return `${r.line} 行目の ${r.column} 文字目の「${r.char}」（U+${cp}）は Shift_JIS で表せません${more}。この文字を直すか、UTF-8 を選んでください。`;
}
