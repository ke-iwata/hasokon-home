/**
 * 文字化け 復元の純関数。
 *
 * 仕様: docs/features/mojibake-fukugen.md
 *
 * 化けは「元の文字列 →（文字コード A で書く）→ バイト列 →（文字コード B で読む）→ 化けた文字列」。
 * 戻すには逆をたどる：化けた文字列 →（B で書き戻す）→ バイト列 →（A で読む）→ 元の文字列。
 * A・B の組み合わせ（5×4＝20 通り）と、2回化けたもの（A→B→A→B の2段）を総当たりし、
 * 日本語らしさ（lib/charset-guess.ts の `japaneseScore`）で並べる。
 *
 * - `U+FFFD`（と、貼り直しで `・` になったもの）は「元のバイトが失われた所」として扱い、
 *   その文字だけを `�` のまま残して、ほかは戻す（部分的に戻す）
 * - B が Windows-1252 のときは、貼るときに消えやすい 5 バイト（0x81・0x8D・0x8F・0x90・0x9D）と
 *   空白になった NBSP（0xA0）を、UTF-8 の並びが崩れた位置でだけ補って試す
 * - UTF-8 の決まりから失われた文字を推測して埋めることはしない（もっともらしい誤りを出さない）
 * - 通信しない（`fetch` を使わない）。DOM・React に依存しない
 */

import { encodeCandidates } from '@/lib/charset-encode';
import { japaneseScore } from '@/lib/charset-guess';

// ---------------------------------------------------------------------------
// 定数
// ---------------------------------------------------------------------------

/**
 * 文字化け 復元で扱う文字コード。`charset-guess.ts` の `Charset` は広げない
 * （URL デコード・Base64 の選択肢に windows-1252 が出てしまうため）
 */
export type MojibakeCharset = 'utf-8' | 'shift_jis' | 'euc-jp' | 'iso-2022-jp' | 'windows-1252';

export const MOJIBAKE_CHARSETS: readonly MojibakeCharset[] = ['utf-8', 'shift_jis', 'euc-jp', 'iso-2022-jp', 'windows-1252'];

export const MOJIBAKE_LABELS: Record<MojibakeCharset, string> = {
  'utf-8': 'UTF-8',
  shift_jis: 'Shift_JIS',
  'euc-jp': 'EUC-JP',
  'iso-2022-jp': 'ISO-2022-JP（JIS）',
  'windows-1252': 'Windows-1252（Latin-1）',
};

/** 計測（tool_use）に使う短い名前。入力・結果は送らない */
export const MOJIBAKE_TRACK: Record<MojibakeCharset, string> = {
  'utf-8': 'utf8',
  shift_jis: 'sjis',
  'euc-jp': 'eucjp',
  'iso-2022-jp': 'jis',
  'windows-1252': 'cp1252',
};

/** 入力の上限（文字数）。超えた分は打ち切る */
export const MAX_INPUT_CHARS = 100_000;

/** 失われた文字の割合がこれを超える候補は出さない */
export const MAX_LOST_RATIO = 0.3;

/** 候補に残す日本語らしさの下限（ASCII だけの文が 1、ひらがな・第1水準の漢字だけの文が 2） */
export const MIN_SCORE = 1;

/** 長い入力で、組み合わせを絞るために先に試す先頭の文字数 */
export const SAMPLE_CHARS = 2_000;

/** 先頭で残った組み合わせのうち、全文で試す数 */
export const MAX_SAMPLE_PAIRS = 6;

/** 出す候補の数 */
export const MAX_CANDIDATES = 3;

/** 画面の最初に入れておくサンプル（UTF-8 の「こんにちは」を Shift_JIS で読んだもの） */
export const SAMPLE_INPUT = new TextDecoder('shift_jis').decode(new TextEncoder().encode('こんにちは'));

/** Windows-1252 で読んだときに見えない制御文字になり、貼るときに消えやすいバイト */
export const CP1252_FRAGILE_BYTES: readonly number[] = [0x81, 0x8d, 0x8f, 0x90, 0x9d];

const REPLACEMENT = '�';
const KATAKANA_MIDDLE_DOT = '・';
/** 失われたバイトの印 */
const HOLE = -1;

type Cell = number;

// ---------------------------------------------------------------------------
// B で書き戻す（文字列 → バイト列）
// ---------------------------------------------------------------------------

const utf8Encoder = new TextEncoder();

/** UTF-8 の状態機械を1バイト進める。[次に要る続きバイトの数, そのバイトが並びに合っていたか] */
function utf8Step(need: number, b: number): [number, boolean] {
  if (b === HOLE) return [0, false];
  if (b >= 0x80 && b <= 0xbf) return need > 0 ? [need - 1, true] : [0, false];
  const ok = need === 0;
  if (b < 0x80) return [0, ok];
  if (b >= 0xc2 && b <= 0xdf) return [1, ok];
  if (b >= 0xe0 && b <= 0xef) return [2, ok];
  if (b >= 0xf0 && b <= 0xf4) return [3, ok];
  return [0, false];
}

/**
 * 化けた文字列を B のバイト列に書き戻す。表に無い文字があれば null（その組み合わせは捨てる）。
 * `U+FFFD`（と `dotAsHole` のときの `・`）は失われたバイトの印にする。
 * 同じ字が複数のバイト列から読まれる場合は、A が UTF-8 なら並びに合うほうを選ぶ
 */
function writeBack(text: string, via: MojibakeCharset, from: MojibakeCharset, dotAsHole: boolean): Cell[] | null {
  const out: Cell[] = [];
  let need = 0;
  let jisKanji = false;
  const push = (bytes: ArrayLike<number>) => {
    for (let k = 0; k < bytes.length; k++) {
      out.push(bytes[k]);
      [need] = utf8Step(need, bytes[k]);
    }
  };
  for (const ch of text) {
    if (ch === REPLACEMENT || (dotAsHole && ch === KATAKANA_MIDDLE_DOT)) {
      // ISO-2022-JP の漢字の途中で失われたときは、状態がわからなくなるので ASCII に戻したものとみなす
      out.push(HOLE);
      need = 0;
      continue;
    }
    if (via === 'utf-8') {
      push(utf8Encoder.encode(ch));
      continue;
    }
    if (via === 'iso-2022-jp') {
      const cp = ch.codePointAt(0)!;
      if (cp < 0x80 && cp !== 0x1b) {
        if (jisKanji) push([0x1b, 0x28, 0x42]);
        jisKanji = false;
        push([cp]);
        continue;
      }
      const euc = encodeCandidates(ch, 'euc-jp', 'roundtrip')?.find((b) => b.length === 2 && b[0] >= 0xa1 && b[1] >= 0xa1);
      if (!euc) return null;
      if (!jisKanji) push([0x1b, 0x24, 0x42]);
      jisKanji = true;
      push([euc[0] - 0x80, euc[1] - 0x80]);
      continue;
    }
    const list = encodeCandidates(ch, via, 'roundtrip');
    if (!list) return null;
    let best = list[0];
    if (list.length > 1 && from === 'utf-8') {
      let bestFit = -1;
      for (const cand of list) {
        let n = need;
        let fit = 0;
        for (const b of cand) {
          const [next, ok] = utf8Step(n, b);
          if (ok) fit += 1;
          n = next;
        }
        if (fit > bestFit) {
          bestFit = fit;
          best = cand;
        }
      }
    }
    push(best);
  }
  if (via === 'iso-2022-jp' && jisKanji) out.push(0x1b, 0x28, 0x42);
  return out;
}

// ---------------------------------------------------------------------------
// A で読む（バイト列 → 文字列。失われた所は LOST）
// ---------------------------------------------------------------------------

const LOST = null;
type Piece = string | typeof LOST;

function seqLength(b: number): number {
  if (b < 0x80) return 1;
  if (b >= 0xc2 && b <= 0xdf) return 2;
  if (b >= 0xe0 && b <= 0xef) return 3;
  if (b >= 0xf0 && b <= 0xf4) return 4;
  return 0;
}

const isCont = (b: Cell | undefined) => b !== undefined && b >= 0x80 && b <= 0xbf;

function contOk(lead: number, index: number, b: number): boolean {
  if (index !== 1) return b >= 0x80 && b <= 0xbf;
  if (lead === 0xe0) return b >= 0xa0 && b <= 0xbf;
  if (lead === 0xed) return b >= 0x80 && b <= 0x9f;
  if (lead === 0xf0) return b >= 0x90 && b <= 0xbf;
  if (lead === 0xf4) return b >= 0x80 && b <= 0x8f;
  return b >= 0x80 && b <= 0xbf;
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Windows-1252 で消えたバイトを補って、lead から始まる1文字を読み直す。
 * 補う数が少ないもの → 日本語らしいもの → 続きバイトを残さないものの順に選ぶ
 */
function repairCp1252(cells: Cell[], i: number): { ch: string; end: number } | null {
  const lead = cells[i];
  const n = seqLength(lead);
  if (n < 2) return null;
  let best: { ch: string; end: number; key: number[] } | null = null;
  const bytes: number[] = [lead];
  let firstInsert = 0;
  const search = (slot: number, pos: number, repairs: number) => {
    if (repairs > 2) return;
    if (slot === n) {
      let ch: string;
      try {
        ch = utf8Decoder.decode(Uint8Array.from(bytes));
      } catch {
        return;
      }
      // 同点なら、補う位置が先頭寄りのもの（ひらがなの 0x81 が最も消えやすい）
      const key = [repairs, -japaneseScore(ch), isCont(cells[pos]) ? 1 : 0, firstInsert];
      if (!best || compareKeys(key, best.key) < 0) best = { ch, end: pos, key };
      return;
    }
    const b = cells[pos];
    if (b !== undefined && b !== HOLE && contOk(lead, slot, b)) {
      bytes.push(b);
      search(slot + 1, pos + 1, repairs);
      bytes.pop();
    }
    if (b === 0x20 && contOk(lead, slot, 0xa0)) {
      bytes.push(0xa0);
      search(slot + 1, pos + 1, repairs + 1);
      bytes.pop();
    }
    for (const f of CP1252_FRAGILE_BYTES) {
      if (!contOk(lead, slot, f)) continue;
      const saved = firstInsert;
      if (firstInsert === 0) firstInsert = slot;
      bytes.push(f);
      search(slot + 1, pos, repairs + 1);
      bytes.pop();
      firstInsert = saved;
    }
  };
  search(1, i + 1, 0);
  if (!best) return null;
  const found = best as { ch: string; end: number; key: number[] };
  // 何も補わずに読めるならここには来ない。補えたときだけ返す
  return found.key[0] > 0 ? { ch: found.ch, end: found.end } : null;
}

function compareKeys(a: number[], b: number[]): number {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k];
  return 0;
}

/** UTF-8 として読む。失われたバイトの前後で崩れた文字は LOST にする（推測で埋めない） */
function readUtf8(cells: Cell[], repair: boolean): Piece[] {
  const out: Piece[] = [];
  let i = 0;
  const lastLost = () => out.length > 0 && out[out.length - 1] === LOST;
  while (i < cells.length) {
    const b = cells[i];
    if (b === HOLE) {
      const prevLost = lastLost();
      while (cells[i] === HOLE) i += 1;
      // 失われた所のすぐ後ろの続きバイト（先頭が失われた文字の残り）
      let m = 0;
      while (isCont(cells[i + m])) m += 1;
      if (m > 0) {
        out.push(LOST);
        i += m;
      } else if (!prevLost) {
        out.push(LOST);
      }
      continue;
    }
    const n = seqLength(b);
    if (n === 1) {
      out.push(String.fromCharCode(b));
      i += 1;
      continue;
    }
    if (n === 0) {
      if (isCont(b)) {
        // 先頭の無い続きバイトの並び（最大3つで1文字とみなす）
        let m = 0;
        while (m < 3 && isCont(cells[i + m])) m += 1;
        out.push(LOST);
        i += m;
      } else {
        out.push(LOST);
        i += 1;
      }
      continue;
    }
    let k = 1;
    while (k < n && cells[i + k] !== undefined && cells[i + k] !== HOLE && contOk(b, k, cells[i + k])) k += 1;
    if (k === n) {
      out.push(String.fromCodePoint(decodeSeq(cells, i, n)));
      i += n;
      continue;
    }
    if (cells[i + k] === HOLE) {
      // 文字の途中が失われた。後ろの続きバイトと合わせても足りなければ、同じ1文字の残りとみなす
      let j = i + k;
      while (cells[j] === HOLE) j += 1;
      let m = 0;
      while (isCont(cells[j + m])) m += 1;
      out.push(LOST);
      if (m > 0 && k - 1 + m <= n - 2) i = j + m;
      else if (m > 0) {
        out.push(LOST);
        i = j + m;
      } else i = j;
      continue;
    }
    if (repair) {
      const fixed = repairCp1252(cells, i);
      if (fixed) {
        out.push(fixed.ch);
        i = fixed.end;
        continue;
      }
    }
    out.push(LOST);
    i += k;
  }
  return out;
}

function decodeSeq(cells: Cell[], i: number, n: number): number {
  const b = cells[i];
  let cp = n === 2 ? b & 0x1f : n === 3 ? b & 0x0f : b & 0x07;
  for (let k = 1; k < n; k++) cp = (cp << 6) | (cells[i + k] & 0x3f);
  return cp;
}

const decoders = new Map<MojibakeCharset, TextDecoder>();
function decoderFor(cs: MojibakeCharset): TextDecoder {
  let d = decoders.get(cs);
  if (!d) {
    d = new TextDecoder(cs, { fatal: false, ignoreBOM: true });
    decoders.set(cs, d);
  }
  return d;
}

/** UTF-8 以外で読む。失われたバイトで区切って読み、`U+FFFD` になった所を LOST にする */
function readOther(cells: Cell[], from: MojibakeCharset): Piece[] {
  const out: Piece[] = [];
  let i = 0;
  while (i <= cells.length) {
    let j = i;
    while (j < cells.length && cells[j] !== HOLE) j += 1;
    if (j > i) {
      for (const ch of decoderFor(from).decode(Uint8Array.from(cells.slice(i, j)))) out.push(ch === REPLACEMENT ? LOST : ch);
    }
    if (j >= cells.length) break;
    if (!(out.length > 0 && out[out.length - 1] === LOST)) out.push(LOST);
    while (cells[j] === HOLE) j += 1;
    i = j;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1段・2段の戻し
// ---------------------------------------------------------------------------

export interface Segment {
  text: string;
  /** 元の情報が失われた文字（画面では色を付ける） */
  lost: boolean;
}

export interface Restored {
  /** 戻した文字列。失われた文字は `�` のまま */
  text: string;
  segments: Segment[];
  /** 失われた文字の数 */
  lostCount: number;
  /** 失われた文字の位置（コードポイントで数えた 0 始まり） */
  lostPositions: number[];
  /** 全体の文字数 */
  total: number;
}

function toRestored(pieces: Piece[]): Restored {
  const segments: Segment[] = [];
  const lostPositions: number[] = [];
  let text = '';
  pieces.forEach((p, idx) => {
    const lost = p === LOST;
    const ch = lost ? REPLACEMENT : p;
    if (lost) lostPositions.push(idx);
    text += ch;
    const last = segments[segments.length - 1];
    if (last && last.lost === lost) last.text += ch;
    else segments.push({ text: ch, lost });
  });
  return { text, segments, lostCount: lostPositions.length, lostPositions, total: pieces.length };
}

function stepOnce(text: string, from: MojibakeCharset, via: MojibakeCharset, dotAsHole: boolean): Restored | null {
  const cells = writeBack(text, via, from, dotAsHole);
  if (!cells) return null;
  const pieces = from === 'utf-8' ? readUtf8(cells, via === 'windows-1252') : readOther(cells, from);
  return toRestored(pieces);
}

/**
 * 1段だけ戻す（B で書き戻して A で読む）。書き戻せない文字があれば null。
 * `・` を含むときは、本物の `・` として読む場合と、失われた文字の印として読む場合の両方を試し、
 * 失われた文字が少ないほうを使う
 */
export function restoreOnce(text: string, from: MojibakeCharset, via: MojibakeCharset): Restored | null {
  if (!text.includes(KATAKANA_MIDDLE_DOT) || via === 'utf-8' || via === 'windows-1252') return stepOnce(text, from, via, false);
  const dotted = stepOnce(text, from, via, true);
  // UTF-8 を Shift_JIS で読んだ化けに本物の「・」（0x81 0x45）が出るのは、元の文に「0x81 で終わる字＋E」が
  // 並んだときだけ。続きバイトがたまたま合って「チE」のような誤りを出すほうが多いので、印として読む
  if (from === 'utf-8' && via === 'shift_jis' && dotted) return dotted;
  const plain = stepOnce(text, from, via, false);
  if (!plain) return dotted;
  if (!dotted) return plain;
  return dotted.lostCount < plain.lostCount ? dotted : plain;
}

/** A→B の化けを stages 段ぶん戻す（2 段は A→B→A→B 型） */
export function restoreWith(text: string, from: MojibakeCharset, via: MojibakeCharset, stages: 1 | 2 = 1): Restored | null {
  const first = restoreOnce(text, from, via);
  if (!first || stages === 1) return first;
  return restoreOnce(first.text, from, via);
}

// ---------------------------------------------------------------------------
// 候補を並べる
// ---------------------------------------------------------------------------

export interface Candidate extends Restored {
  /** 元の書き方 A */
  from: MojibakeCharset;
  /** 誤って読んだ B */
  via: MojibakeCharset;
  stages: 1 | 2;
  /** なぜ化けたか（1段は1文、2段は2文） */
  explanation: string[];
  /** 失われた文字があるときの1文 */
  lostNote: string | null;
  /** 並べるための点（高いほど上） */
  rank: number;
  /** 計測用の短い名前（`utf8-sjis`・2段は `x2-utf8-sjis`） */
  track: string;
}

export type MojibakeResult =
  | { kind: 'empty'; truncated: false }
  | { kind: 'restored'; candidates: Candidate[]; truncated: boolean }
  | { kind: 'unrecoverable'; message: string; truncated: boolean }
  | { kind: 'not-found'; message: string; truncated: boolean };

export const UNRECOVERABLE_MESSAGE =
  '元の文字の情報が失われていて、この文字列からは戻せません。元のファイル・メールを、文字コードを指定して開き直してください。';
export const NOT_FOUND_MESSAGE = '化けの型が見つかりませんでした。化けていない文章か、このツールが扱わない文字コード（中国語・韓国語など）の可能性があります。';

/** なぜ化けたかの説明 */
export function explain(from: MojibakeCharset, via: MojibakeCharset, stages: 1 | 2): string[] {
  const a = MOJIBAKE_LABELS[from];
  const b = MOJIBAKE_LABELS[via];
  if (stages === 1) return [`${a} で書かれた文章を ${b} として読んだときの化けです。`];
  return [
    `1 段目：${a} で書かれた文章を ${b} として読んで化けました。`,
    `2 段目：その化けた文章を ${a} で保存し直し、もう一度 ${b} として読んで、さらに化けました。`,
  ];
}

export function lostNote(lostCount: number): string | null {
  if (lostCount === 0) return null;
  return `一部の文字（${lostCount}文字）は元の情報が失われています。色の付いた所は、元のファイル・メールを文字コードを指定して開き直すと読めます。`;
}

/** 入力を上限で打ち切る（サロゲートペアを割らない） */
export function truncateInput(input: string): { text: string; truncated: boolean } {
  if (input.length <= MAX_INPUT_CHARS) return { text: input, truncated: false };
  const chars = Array.from(input);
  if (chars.length <= MAX_INPUT_CHARS) return { text: input, truncated: false };
  return { text: chars.slice(0, MAX_INPUT_CHARS).join(''), truncated: true };
}

function keptScore(r: Restored): number {
  return japaneseScore(r.text.replaceAll(REPLACEMENT, ''));
}

/** 1つの組み合わせを試して候補にする（化けていない・失われすぎのものも返す。選ぶのは呼ぶ側） */
export function tryPair(text: string, from: MojibakeCharset, via: MojibakeCharset, stages: 1 | 2): Candidate | null {
  const r = restoreWith(text, from, via, stages);
  if (!r || r.total === 0) return null;
  const score = keptScore(r);
  const lostRatio = r.lostCount / r.total;
  return {
    ...r,
    from,
    via,
    stages,
    explanation: explain(from, via, stages),
    lostNote: lostNote(r.lostCount),
    // 2段は同じ点なら1段の後ろに
    rank: score * (1 - lostRatio) - (stages === 2 ? 0.05 : 0),
    track: `${stages === 2 ? 'x2-' : ''}${MOJIBAKE_TRACK[from]}-${MOJIBAKE_TRACK[via]}`,
  };
}

/**
 * 候補が無いときに「戻せません」と言ってよいか。`U+FFFD` があるか、
 * `・` を失われた印として UTF-8→Shift_JIS を戻すと文字が失われる（`繝・せ繝・` 型）とき
 */
function looksLost(text: string): boolean {
  if (text.includes(REPLACEMENT)) return true;
  // ふつうの日本語（点が高い）の「・」は中黒そのもの
  if (!text.includes(KATAKANA_MIDDLE_DOT) || japaneseScore(text) >= MIN_SCORE) return false;
  const r = restoreOnce(text, 'utf-8', 'shift_jis');
  return r !== null && r.lostCount > 0;
}

/**
 * 化けた文字列から元の日本語の候補を出す。
 * 入力より日本語らしくなり、失われた文字が 3 割以下の候補だけを、点の高い順に最大3件
 */
export function restoreMojibake(input: string): MojibakeResult {
  if (input.trim() === '') return { kind: 'empty', truncated: false };
  const { text, truncated } = truncateInput(input);
  const all: Pair[] = [];
  for (const stages of [1, 2] as const) {
    for (const from of MOJIBAKE_CHARSETS) {
      for (const via of MOJIBAKE_CHARSETS) if (from !== via) all.push({ from, via, stages });
    }
  }
  // 長い入力は、先頭の一部で全ての組み合わせを試して絞り、残った組み合わせだけで全文を戻す
  // （10 万文字で 40 通りを全文で試すと数秒止まるため。仕様「脆弱性の観点」）
  const chars = text.length > SAMPLE_CHARS ? Array.from(text) : null;
  let pairs = all;
  if (chars && chars.length > SAMPLE_CHARS) {
    const head = chars.slice(0, SAMPLE_CHARS).join('');
    pairs = evaluate(head, all).slice(0, MAX_SAMPLE_PAIRS);
  }
  const good = pairs.length > 0 ? evaluate(text, pairs) : [];
  const seen = new Set<string>();
  const candidates = good.filter((c) => (seen.has(c.text) ? false : (seen.add(c.text), true))).slice(0, MAX_CANDIDATES);
  if (candidates.length > 0) return { kind: 'restored', candidates, truncated };
  if (looksLost(text)) return { kind: 'unrecoverable', message: UNRECOVERABLE_MESSAGE, truncated };
  return { kind: 'not-found', message: NOT_FOUND_MESSAGE, truncated };
}

interface Pair {
  from: MojibakeCharset;
  via: MojibakeCharset;
  stages: 1 | 2;
}

/** 漢字・かな・全角の文字が1つも無い（欧文だけの）文字列か */
function latinOnly(text: string): boolean {
  return !/[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(text);
}

/** ASCII と日本語の範囲（全角記号・かな・CJK 統合漢字・互換漢字・全角英数と半角カナ）だけの文字列 */
const JAPANESE_ONLY = /^[\u0000-\u007f\u3000-\u30ff\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]*$/;

/** 組み合わせを試し、候補に残るものを点の高い順に返す */
function evaluate(text: string, pairs: readonly Pair[]): Candidate[] {
  const base = japaneseScore(text.replaceAll(REPLACEMENT, ''));
  const latin = latinOnly(text);
  const good: Candidate[] = [];
  for (const { from, via, stages } of pairs) {
    const c = tryPair(text, from, via, stages);
    if (!c || c.text === text) continue;
    if (c.lostCount === c.total) continue;
    if (c.lostCount / c.total > MAX_LOST_RATIO) continue;
    // 2段で文字が失われた候補は、Shift_JIS と EUC-JP の取り違えで第1水準の漢字が並ぶ誤検出が多いので出さない
    // （手動モードでは出せる）
    if (stages === 2 && c.lostCount > 0) continue;
    // 欧文だけの入力（Café など）を漢字の列に「直さない」。欧文から戻すのは、1文字も失われず、
    // ASCII 以外がすべて日本語の範囲（かな・漢字・全角記号）に収まるときだけ（株式会社 のような漢字だけの化けは戻す）
    if (latin && (c.lostCount > 0 || !JAPANESE_ONLY.test(c.text))) continue;
    const score = keptScore(c);
    if (score <= base || score < MIN_SCORE) continue;
    good.push(c);
  }
  return good.sort((x, y) => y.rank - x.rank);
}
