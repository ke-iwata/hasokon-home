/**
 * Markdown の表 作成・変換の純関数。
 *
 * 仕様: docs/features/markdown-table.md
 *
 * - 通信しない。DOM・React に依存しない（Node のテストから呼ぶ）
 * - 表の読み込み（区切りの判定・RFC 4180・上限）と CSV の書き出し（数式対策）は
 *   lib/csv-json.ts の部品を**そのまま使う**。同じ判定を2か所に持たない
 * - 書き出す表は GitHub Flavored Markdown の Tables (extension)
 *   https://github.github.com/gfm/#tables-extension-
 * - 列の幅は East Asian Width（UAX #11）で数える。`hankaku-zenkaku.ts` の幅は
 *   文字数制限のためにわざと多めに数える作りなので流用しない（仕様「幅の数え方」）
 */

import {
  DELIMITERS,
  MAX_INPUT_BYTES,
  MAX_ROWS,
  defaultFormulaGuard,
  detectDelimiter,
  parseCsv,
  writeCsv,
  type Delimiter,
  type OutputEncoding,
} from '@/lib/csv-json';
import { EAW_AMBIGUOUS, EAW_UNICODE_VERSION, EAW_WIDE } from '@/lib/east-asian-width-data';

export { DELIMITERS, MAX_INPUT_BYTES, MAX_ROWS, EAW_UNICODE_VERSION };
export type { Delimiter, OutputEncoding };

// ---------------------------------------------------------------------------
// 幅の数え方（仕様「幅の数え方」）
// ---------------------------------------------------------------------------

function inRanges(ranges: readonly number[], cp: number): boolean {
  // [from, to, from, to, ...] の昇順。二分探索
  let lo = 0;
  let hi = ranges.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < ranges[mid * 2]) hi = mid - 1;
    else if (cp > ranges[mid * 2 + 1]) lo = mid + 1;
    else return true;
  }
  return false;
}

const ZERO_WIDTH = /^[\p{Mn}\p{Me}\u200B-\u200F\u2060\uFEFF\uFE00-\uFE0F\u{E0100}-\u{E01EF}]$/u;
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
const REGIONAL_INDICATOR = /[\u{1F1E6}-\u{1F1FF}]/u;
const EMOJI_MODIFIER = /[\u{1F3FB}-\u{1F3FF}]/u;

/**
 * 1 つのコードポイントの幅。
 * F・W は 2、A は既定 1（ambiguousWide で 2）、結合文字（Mn・Me）・異体字セレクタ・ZWJ は 0、それ以外は 1
 */
export function codePointWidth(cp: number, ambiguousWide = false): number {
  if (cp === 0) return 0;
  if (ZERO_WIDTH.test(String.fromCodePoint(cp))) return 0;
  if (inRanges(EAW_WIDE, cp)) return 2;
  if (ambiguousWide && inRanges(EAW_AMBIGUOUS, cp)) return 2;
  return 1;
}

let segmenter: Intl.Segmenter | null | undefined;
function graphemes(s: string): string[] {
  if (segmenter === undefined) {
    segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('ja', { granularity: 'grapheme' }) : null;
  }
  if (!segmenter) return Array.from(s);
  return Array.from(segmenter.segment(s), (g) => g.segment);
}

/**
 * 書記素（見た目の 1 文字）の幅。
 *
 * 絵文字（Extended_Pictographic）は、それ自体が W のもの・U+FE0F（絵文字の見た目の指定）や
 * ZWJ・肌の色でつながったものを 1 つにまとめて 2 とする。`©` のように単独では
 * 文字として描かれる（EAW が N・A の）ものは、その幅のまま
 */
export function graphemeWidth(g: string, ambiguousWide = false): number {
  const cps = Array.from(g, (c) => c.codePointAt(0)!);
  if (PICTOGRAPHIC.test(g)) {
    const emojiPresentation =
      cps.some((cp) => inRanges(EAW_WIDE, cp)) || g.includes('\uFE0F') || g.includes('\u200D') || EMOJI_MODIFIER.test(g);
    if (emojiPresentation) return 2;
  }
  if (cps.length >= 2 && cps.every((cp) => REGIONAL_INDICATOR.test(String.fromCodePoint(cp)))) return 2;
  let w = 0;
  for (const cp of cps) w += codePointWidth(cp, ambiguousWide);
  return w;
}

/** 文字列の幅（等幅フォントの半角何文字ぶんか） */
export function stringWidth(s: string, ambiguousWide = false): number {
  // ASCII だけなら速く
  if (/^[\x20-\x7e]*$/.test(s)) return s.length;
  let w = 0;
  for (const g of graphemes(s)) w += graphemeWidth(g, ambiguousWide);
  return w;
}

// ---------------------------------------------------------------------------
// 表の読み込み（貼り付け・CSV・TSV）
// ---------------------------------------------------------------------------

export type ReadTableResult =
  | { ok: true; rows: string[][]; delimiter: Delimiter; unclosedQuoteLine: number | null }
  | { ok: false; message: string };

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

/**
 * 貼り付けた表（Excel・スプレッドシートのコピーはタブ区切り）・CSV・TSV を行とセルにする。
 *
 * - 区切りは `detectDelimiter`（csv-json と同じ判定）。手で決めてもよい
 * - セル内改行は `"` で囲まれて届く（Excel のコピー）ので `parseCsv` で読む
 * - **末尾の空行は捨てる**（Excel のコピーは最後に改行が付く）
 * - 上限は csv-json の `MAX_INPUT_BYTES`・`MAX_ROWS`。超えたら止める
 */
export function readTable(text: string, delimiter: Delimiter | 'auto' = 'auto'): ReadTableResult {
  if (text.length > MAX_INPUT_BYTES || byteLength(text) > MAX_INPUT_BYTES) {
    return { ok: false, message: `入力が大きすぎます（${MAX_INPUT_BYTES / 1024 / 1024}MB まで）。表を分けて貼ってください。` };
  }
  const d = delimiter === 'auto' ? detectDelimiter(text) : delimiter;
  const parsed = parseCsv(text, d, MAX_ROWS + 1);
  if (parsed.truncated || parsed.rows.length > MAX_ROWS) {
    return { ok: false, message: `行が多すぎます（${MAX_ROWS.toLocaleString('ja-JP')} 行まで）。表を分けて貼ってください。` };
  }
  const rows = parsed.rows;
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === '')) rows.pop();
  return { ok: true, rows, delimiter: d, unclosedQuoteLine: parsed.unclosedQuoteLine };
}

// ---------------------------------------------------------------------------
// 表 → Markdown
// ---------------------------------------------------------------------------

/** 列の寄せ。`none` は区切り行に `:` を付けない（`---`。表示は左寄せ） */
export type Align = 'none' | 'left' | 'center' | 'right';
export type AlignChoice = 'auto' | Align;

export const ALIGN_LABELS: Record<AlignChoice, string> = {
  auto: '自動',
  none: '指定なし',
  left: '左',
  center: '中央',
  right: '右',
};

/** セルの改行をどう書くか */
export type NewlineMode = 'br' | 'space';

/**
 * 数値とみなすセル（半角の数字だけ）。`1,234`・`-5`・`3.14`・`+1`・`12%`・`¥1,000`・`1,000円`。
 * 全角数字（`１２３`）は文字列とみなす
 */
const NUMERIC_CELL = /^[+-]?[¥$]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:%|円)?$|^[+-]?\.\d+$/;

export function isNumericCell(s: string): boolean {
  return NUMERIC_CELL.test(s.trim());
}

/** 列が数値だけか（空のセルは見ない。見出し行は含めない。全部空なら false） */
export function isNumericColumn(body: readonly (readonly string[])[], col: number): boolean {
  let seen = false;
  for (const row of body) {
    const c = (row[col] ?? '').trim();
    if (c === '') continue;
    if (!isNumericCell(c)) return false;
    seen = true;
  }
  return seen;
}

/** セルを Markdown に書ける形にする。`|` は `\|`、改行は `<br>` か半角空白。ほかはエスケープしない */
export function escapeMarkdownCell(cell: string, newline: NewlineMode = 'br'): string {
  return cell.replace(/\|/g, '\\|').replace(/\r\n|\r|\n/g, newline === 'br' ? '<br>' : ' ');
}

export interface ToMarkdownOptions {
  /** 1 行目を見出しにする（既定オン）。オフなら空の見出し行を足す */
  header: boolean;
  /** 列ごとの寄せ。足りない列・`auto` は「数値だけの列は右、ほかは指定なし」 */
  align?: readonly AlignChoice[];
  /** 見た目をそろえる（全角＝2 で列の幅をそろえる）。既定オン */
  pretty: boolean;
  newline: NewlineMode;
  /** Ambiguous の文字を全角（2）で数える */
  ambiguousWide?: boolean;
}

export const DEFAULT_TO_MARKDOWN: ToMarkdownOptions = { header: true, pretty: true, newline: 'br', ambiguousWide: false };

export interface MarkdownResult {
  text: string;
  columnCount: number;
  /** 見出しを除く行数 */
  rowCount: number;
  /** 実際に使った寄せ */
  aligns: Align[];
  /** 見出しより列の多い行（1 始まりの入力の行番号）。捨てずに見出しを空で足した */
  wideRows: number[];
  /** 列が足りず空のセルで埋めた行の数 */
  paddedRows: number;
}

/** 区切り行の 1 セル。width が 0 なら最小の形（`---`・`:---`・`---:`・`:---:`） */
function delimiterCell(align: Align, width: number): string {
  if (width === 0) return align === 'left' ? ':---' : align === 'right' ? '---:' : align === 'center' ? ':---:' : '---';
  const w = Math.max(3, width);
  switch (align) {
    case 'left':
      return ':' + '-'.repeat(w - 1);
    case 'right':
      return '-'.repeat(w - 1) + ':';
    case 'center':
      return ':' + '-'.repeat(w - 2) + ':';
    default:
      return '-'.repeat(w);
  }
}

function padCell(s: string, width: number, align: Align, ambiguousWide: boolean): string {
  const gap = width - stringWidth(s, ambiguousWide);
  if (gap <= 0) return s;
  if (align === 'right') return ' '.repeat(gap) + s;
  if (align === 'center') {
    const left = Math.floor(gap / 2);
    return ' '.repeat(left) + s + ' '.repeat(gap - left);
  }
  return s + ' '.repeat(gap);
}

/** 行・セルを GFM の表にする */
export function tableToMarkdown(rows: readonly (readonly string[])[], options: ToMarkdownOptions = DEFAULT_TO_MARKDOWN): MarkdownResult {
  const amb = options.ambiguousWide ?? false;
  if (rows.length === 0) return { text: '', columnCount: 0, rowCount: 0, aligns: [], wideRows: [], paddedRows: 0 };

  const headerLen = options.header ? rows[0].length : 0;
  const columnCount = Math.max(1, ...rows.map((r) => r.length));
  const wideRows: number[] = [];
  let paddedRows = 0;
  rows.forEach((r, i) => {
    if (options.header && i > 0 && r.length > headerLen) wideRows.push(i + 1);
    if (r.length < columnCount) paddedRows += 1;
  });

  const headCells = options.header ? rows[0] : [];
  const body = options.header ? rows.slice(1) : rows;
  const fill = (r: readonly string[]) => Array.from({ length: columnCount }, (_, i) => escapeMarkdownCell(r[i] ?? '', options.newline));
  const head = fill(headCells);
  const cells = body.map(fill);

  const aligns: Align[] = Array.from({ length: columnCount }, (_, i) => {
    const choice = options.align?.[i] ?? 'auto';
    if (choice !== 'auto') return choice;
    return isNumericColumn(body, i) ? 'right' : 'none';
  });

  let widths: number[];
  if (options.pretty) {
    widths = aligns.map((a, i) => {
      let w = a === 'center' ? 5 : 3;
      for (const r of [head, ...cells]) w = Math.max(w, stringWidth(r[i], amb));
      return w;
    });
  } else {
    widths = aligns.map(() => 0);
  }

  const line = (r: string[]) =>
    '| ' + r.map((c, i) => (options.pretty ? padCell(c, widths[i], aligns[i], amb) : c)).join(' | ') + ' |';
  const delim = '| ' + aligns.map((a, i) => delimiterCell(a, widths[i])).join(' | ') + ' |';
  const out = [line(head), delim, ...cells.map(line)];
  // 空のセルの行末の空白（`|  |`）はそのまま。GFM では問題ない
  return {
    text: out.join('\n') + '\n',
    columnCount,
    rowCount: body.length,
    aligns,
    wideRows,
    paddedRows,
  };
}

// ---------------------------------------------------------------------------
// Markdown → 表
// ---------------------------------------------------------------------------

/** 1 行を `|` で分ける。`\|` は区切らず `|` に戻す。先頭・末尾の `|` は外す */
export function splitMarkdownRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && s[i + 1] === '|') {
      cur += '|';
      i += 1;
    } else if (c === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  cells.push(cur.trim());
  return cells;
}

const DELIM_CELL = /^:?-+:?$/;

function parseDelimiterRow(line: string): Align[] | null {
  if (!line.includes('-')) return null;
  const t = line.trim();
  // 1 列だけの表は `|---|` か `---|` のように縦線が要る（GFM）
  if (!t.includes('|')) return null;
  const cells = splitMarkdownRow(t);
  if (cells.length === 0 || !cells.every((c) => DELIM_CELL.test(c))) return null;
  return cells.map((c) => {
    const l = c.startsWith(':');
    const r = c.endsWith(':');
    return l && r ? 'center' : r ? 'right' : l ? 'left' : 'none';
  });
}

export type ParseMarkdownResult =
  | {
      ok: true;
      header: string[];
      rows: string[][];
      aligns: Align[];
      /** 見出しより多く、GFM どおり読み捨てたセルがあった行（1 始まりの入力の行番号） */
      droppedCellLines: number[];
      /** 表のあとに続いていて読まなかった行の数 */
      ignoredAfter: number;
    }
  | { ok: false; message: string };

export interface ParseMarkdownOptions {
  /** `<br>` をセル内の改行に戻す（既定オン） */
  brToNewline: boolean;
}

/**
 * 貼った Markdown から最初の表を読む。区切り行（`---`・`:---`・`:---:`・`---:`）から寄せも読み取る。
 *
 * - 見出し行と区切り行のセルの数が違えば表ではない（GFM）
 * - 本文の行のセルが足りなければ空で埋め、多すぎれば読み捨てる（GFM）
 * - 表は空行か `|` を含まない行で終わる
 */
export function parseMarkdownTable(text: string, options: ParseMarkdownOptions = { brToNewline: true }): ParseMarkdownResult {
  if (text.length > MAX_INPUT_BYTES || byteLength(text) > MAX_INPUT_BYTES) {
    return { ok: false, message: `入力が大きすぎます（${MAX_INPUT_BYTES / 1024 / 1024}MB まで）。表を分けて貼ってください。` };
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  let start = -1;
  let aligns: Align[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].includes('|')) continue;
    const a = parseDelimiterRow(lines[i + 1]);
    if (!a) continue;
    if (splitMarkdownRow(lines[i]).length !== a.length) continue;
    start = i;
    aligns = a;
    break;
  }
  if (start < 0) {
    if (text.trim() === '') return { ok: false, message: 'Markdown の表を貼ってください。' };
    return {
      ok: false,
      message:
        'Markdown の表が見つかりません。見出し行のすぐ下に「| --- | --- |」のような区切り行があり、見出しと区切り行のセルの数がそろっている必要があります。',
    };
  }
  const n = aligns.length;
  const restore = (c: string) => (options.brToNewline ? c.replace(/<br\s*\/?>/gi, '\n') : c);
  const fit = (cells: string[]) => Array.from({ length: n }, (_, i) => restore(cells[i] ?? ''));
  const header = fit(splitMarkdownRow(lines[start]));
  const rows: string[][] = [];
  const droppedCellLines: number[] = [];
  let i = start + 2;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (l.trim() === '' || !l.includes('|')) break;
    if (rows.length >= MAX_ROWS) {
      return { ok: false, message: `行が多すぎます（${MAX_ROWS.toLocaleString('ja-JP')} 行まで）。表を分けて貼ってください。` };
    }
    const cells = splitMarkdownRow(l);
    if (cells.length > n) droppedCellLines.push(i + 1);
    rows.push(fit(cells));
  }
  const ignoredAfter = lines.slice(i).filter((l) => l.trim() !== '').length;
  return { ok: true, header, rows, aligns, droppedCellLines, ignoredAfter };
}

// ---------------------------------------------------------------------------
// 表 → CSV・TSV（数式対策は csv-json の writeCsv）
// ---------------------------------------------------------------------------

export type DelimitedFormat = 'csv' | 'tsv';

/** CSV・TSV を出す先。数式対策の既定が違う（仕様「CSV・TSV の出力の文字コードと数式対策」） */
export type OutputTarget = { kind: 'tsv-copy' } | { kind: 'csv-copy' } | { kind: 'csv-download'; encoding: OutputEncoding };

/**
 * 数式対策（`=`・`+`・`-`・`@` 始まりに `'`）の既定。
 * クリップボード（TSV・CSV のコピー）は貼った先の Excel で数式として動くのでオン。
 * CSV のダウンロードは csv-json と同じ `defaultFormulaGuard(encoding)`
 */
export function defaultGuardFor(target: OutputTarget): boolean {
  if (target.kind === 'csv-download') return defaultFormulaGuard(target.encoding);
  return true;
}

/** CSV のダウンロードの既定の文字コード（UTF-8 BOM付き・Excel 向け） */
export const DEFAULT_DOWNLOAD_ENCODING: OutputEncoding = 'utf8-bom';

export interface DelimitedOptions {
  format: DelimitedFormat;
  formulaGuard: boolean;
  /** 既定は CSV が CRLF（RFC 4180）、TSV が LF */
  newline?: 'crlf' | 'lf';
}

/** 表を CSV か TSV にする。区切り・`"`・改行を含むセルは `"` で囲む（Excel もそう貼り付けを読む） */
export function toDelimited(table: readonly (readonly string[])[], options: DelimitedOptions): { text: string; guarded: number } {
  return writeCsv(table, {
    delimiter: options.format === 'csv' ? ',' : '\t',
    newline: options.newline ?? (options.format === 'csv' ? 'crlf' : 'lf'),
    formulaGuard: options.formulaGuard,
  });
}

// ---------------------------------------------------------------------------
// プレビュー
// ---------------------------------------------------------------------------

/**
 * プレビューのセルを行に分ける。`<br>` と改行だけを改行として扱い、ほかの HTML は文字のまま返す
 * （画面は React のテキストとして描く。HTML として差し込まない）
 */
export function previewLines(cell: string): string[] {
  return cell.split(/<br\s*\/?>|\r\n|\r|\n/i);
}
