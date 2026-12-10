/**
 * 「文字列 → バイト列」の逆引きの表（Shift_JIS・EUC-JP・Windows-1252）。
 *
 * ブラウザ標準の `TextEncoder` は UTF-8 しか書けないので、`TextDecoder` で全てのバイト列を一度だけ
 * 読んで逆引きを作る（変換表のデータをバンドルに持たない。初回に数十ミリ秒。作った表は使い回す）。
 *
 * 寄せ方は `mode` で選ぶ（仕様: docs/features/mojibake-fukugen.md「逆向きの表」）:
 * - `'output'`：CSV ⇔ JSON の Shift_JIS 出力。WHATWG Encoding Standard の encoder と同じく
 *   0xED・0xEE 行（NEC 選定 IBM 拡張）を使わず、同じ字が2か所にあるときは先に現れたほうを使う
 * - `'roundtrip'`：文字化け 復元。`TextDecoder` が読んだバイト列にそのまま戻すことを優先し、
 *   同じ字が複数のバイト列から読まれる場合は**すべての候補**を返す（どれを使うかは呼ぶ側が決める）
 *
 * - 通信しない。DOM・React に依存しない（Web Worker と Node のテストから呼ぶ）
 */

export type EncodeCharset = 'shift_jis' | 'euc-jp' | 'windows-1252';
export type EncodeMode = 'output' | 'roundtrip';

const REPLACEMENT = '�';

// ---------------------------------------------------------------------------
// output（CSV ⇔ JSON の Shift_JIS 出力。lib/csv-json.ts から移した）
// ---------------------------------------------------------------------------

let sjisOutput: Map<number, number> | null = null;

/**
 * Shift_JIS（Windows-31J）の出力用の逆引きの表（コードポイント → 1〜2バイトを数にしたもの）。
 * WHATWG の encoder と同じく 0xED・0xEE 行（NEC 選定 IBM 拡張。同じ字が 0xFA〜0xFC にある）は使わず、
 * 同じ字が2か所にあるときは先に現れたほう（NEC 特殊文字の ≒ など）を使う。
 * ASCII（0x00〜0x7F）と半角カナ（0xA1〜0xDF）は表に入れていない（呼ぶ側が計算で書く）
 */
export function shiftJisTable(): Map<number, number> {
  if (sjisOutput) return sjisOutput;
  const map = new Map<number, number>();
  const d = new TextDecoder('shift_jis', { fatal: false });
  for (let lead = 0x81; lead <= 0xfc; lead++) {
    if (lead >= 0xa0 && lead <= 0xdf) continue;
    if (lead === 0xed || lead === 0xee) continue;
    for (let trail = 0x40; trail <= 0xfc; trail++) {
      if (trail === 0x7f) continue;
      const ch = d.decode(Uint8Array.of(lead, trail));
      if (ch.length !== 1 || ch === REPLACEMENT) continue;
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
  sjisOutput = map;
  return map;
}

// ---------------------------------------------------------------------------
// roundtrip（文字化け 復元）
// ---------------------------------------------------------------------------

type Table = Map<string, number[][]>;
const roundtripTables = new Map<EncodeCharset, Table>();

function add(table: Table, ch: string, bytes: number[]) {
  const list = table.get(ch);
  if (!list) table.set(ch, [bytes]);
  else if (!list.some((b) => b.length === bytes.length && b.every((x, i) => x === bytes[i]))) list.push(bytes);
}

/** 1つのバイト列を読んで、ちょうど1文字（U+FFFD 以外）になったら表に入れる */
function addIfSingle(table: Table, d: TextDecoder, bytes: number[]) {
  // 前に空白を1つ置いて読む（Node の TextDecoder は ignoreBOM のとき 0xFF 1バイトだけを空文字に読むため）
  const ch = d.decode(Uint8Array.from([0x20, ...bytes])).slice(1);
  if (ch === REPLACEMENT || [...ch].length !== 1) return;
  add(table, ch, bytes);
}

function buildRoundtrip(charset: EncodeCharset): Table {
  const table: Table = new Map();
  const d = new TextDecoder(charset, { fatal: false, ignoreBOM: true });
  for (let b = 0; b <= 0xff; b++) addIfSingle(table, d, [b]);
  if (charset === 'shift_jis') {
    for (let lead = 0x81; lead <= 0xfc; lead++) {
      if (lead >= 0xa0 && lead <= 0xdf) continue;
      for (let trail = 0x40; trail <= 0xfc; trail++) {
        if (trail === 0x7f) continue;
        addIfSingle(table, d, [lead, trail]);
      }
    }
  } else if (charset === 'euc-jp') {
    // 2バイトは範囲を絞らずに総なめにする（半角カナの SS2 のほか、実装によって 0x8E の後ろに読む字があるため）
    for (let lead = 0x80; lead <= 0xff; lead++) {
      for (let trail = 0x40; trail <= 0xff; trail++) addIfSingle(table, d, [lead, trail]);
    }
    // JIS X 0212（SS3。WHATWG の decoder は読むが encoder は書かない）
    for (let lead = 0xa1; lead <= 0xfe; lead++) {
      for (let trail = 0xa1; trail <= 0xfe; trail++) addIfSingle(table, d, [0x8f, lead, trail]);
    }
  }
  return table;
}

/** 文字化け 復元用の表（文字 → その文字に読まれるバイト列のすべて） */
export function roundtripTable(charset: EncodeCharset): Table {
  let t = roundtripTables.get(charset);
  if (!t) {
    t = buildRoundtrip(charset);
    roundtripTables.set(charset, t);
  }
  return t;
}

/**
 * 1文字をバイト列にする候補。表せない文字は null。
 * - `'output'`：候補は1つ（Shift_JIS は CSV ⇔ JSON と同じ寄せ方。EUC-JP は 2 バイトまでの最初の候補）
 * - `'roundtrip'`：`TextDecoder` がこの文字に読むバイト列のすべて
 */
export function encodeCandidates(ch: string, charset: EncodeCharset, mode: EncodeMode): number[][] | null {
  if (mode === 'roundtrip') return roundtripTable(charset).get(ch) ?? null;
  const cp = ch.codePointAt(0)!;
  if (charset === 'shift_jis') {
    if (cp < 0x80) return [[cp]];
    if (cp >= 0xff61 && cp <= 0xff9f) return [[cp - 0xff61 + 0xa1]];
    const code = cp <= 0xffff ? shiftJisTable().get(cp) : undefined;
    if (code === undefined) return null;
    return [code < 0x100 ? [code] : [code >> 8, code & 0xff]];
  }
  const list = roundtripTable(charset).get(ch);
  const first = list?.find((b) => b.length <= 2);
  return first ? [first] : null;
}
