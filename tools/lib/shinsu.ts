/**
 * 進数変換（2進数・16進数・2の補数・ビット演算・小数と IEEE 754）のロジック。
 *
 * 仕様: docs/features/shinsu-henkan.md
 *
 * - 純関数のみ。DOM・React に依存しない
 * - 整数は **BigInt** で扱い、桁数の上限を設けない（2の補数・ビット演算はビット幅の範囲で）
 * - 10 進の小数は**文字列から分数（BigInt の有理数）にして扱い、`Number` を通さない**。
 *   `0.1` を `Number` にした時点で誤差が入り、「0.1 の2進数」も「0.1 の格納値と誤差」も出せなくなる
 * - 10 進 → 浮動小数点の丸めは、**入力の分数から最近接・偶数丸めで直接**決める。
 *   `Math.fround(Number(s))` は倍精度に丸めてから単精度に丸める二重丸めで、まれに 1 ulp ずれる
 *   （`1.0000001788139343` は正しくは `0x3F800001`。二重丸めだと `0x3F800002`）
 * - 格納値と誤差の 10 進は **BigInt で厳密に展開**する（2^−k ＝ 5^k ÷ 10^k なので必ず書き切れる）。
 *   `Number#toString` は最短表記に戻してしまう（`(0.1).toString()` は `"0.1"`）ので使わない
 *
 * 外部の規格・仕様（説明のための参照。条文の転載はしない）:
 * - IEEE 754-2019（浮動小数点数の2進交換形式 binary32・binary64、最近接偶数丸め）
 * - ECMAScript の Number（binary64）・BigInt
 */

// ---------------------------------------------------------------------------
// 共通
// ---------------------------------------------------------------------------

export type Width = 8 | 16 | 32 | 64;
export const WIDTHS: readonly Width[] = [8, 16, 32, 64];

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function abs(v: bigint): bigint {
  return v < 0n ? -v : v;
}

function gcd(a: bigint, b: bigint): bigint {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

/** 0 以上の BigInt のビット数（0 は 0） */
export function bitLength(v: bigint): number {
  if (v < 0n) v = -v;
  return v === 0n ? 0 : v.toString(2).length;
}

/** 数字を上付きにする（2⁸ の表記用） */
export function superscript(n: number | bigint): string {
  const map: Record<string, string> = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻',
  };
  return String(n)
    .split('')
    .map((c) => map[c] ?? c)
    .join('');
}

/** 文字列を右から size 文字ごとに区切る（`11110000` → `1111 0000`） */
export function groupFromRight(s: string, size: number, sep = ' '): string {
  if (size <= 0 || s.length <= size) return s;
  const out: string[] = [];
  for (let end = s.length; end > 0; end -= size) out.unshift(s.slice(Math.max(0, end - size), end));
  return out.join(sep);
}

// ---------------------------------------------------------------------------
// 入力の読み取り
// ---------------------------------------------------------------------------

export type BaseChoice = number | 'auto';

export interface IntegerInput {
  kind: 'integer';
  value: bigint;
  /** 何進数として読んだか */
  base: number;
  /** 読み方についての注意（「8進のつもりなら 0o を」など） */
  warnings: string[];
  /** 「◯進数のつもりなら」の切り替え候補（勝手に決めない） */
  alternatives: number[];
  /** `#1F` のように色の書き方で入れた */
  colorLike: boolean;
  /** `-0` と入れた（IEEE 754 で −0 を出すため） */
  negativeZero: boolean;
}

export interface FractionInput {
  kind: 'fraction';
  /** 符号を含む分子（約分済み） */
  numerator: bigint;
  /** 分母（正。約分済み） */
  denominator: bigint;
  negative: boolean;
  /** 区切りを取り除いた 10 進の文字列（IEEE 754 の計算に渡す） */
  decimal: string;
  warnings: string[];
}

export interface SpecialInput {
  kind: 'special';
  name: 'NaN' | 'Infinity' | '-Infinity';
  warnings: string[];
}

export interface ErrorInput {
  kind: 'error';
  message: string;
}

export type ParsedInput = IntegerInput | FractionInput | SpecialInput | ErrorInput;

/** 区切りとして無視する文字（空白・`_`・`,`） */
function stripSeparators(text: string): string {
  return text.replace(/[\s_,]/g, '');
}

/** 全角の英数字・記号を半角にそろえる（スマホの日本語入力のまま打っても読めるように） */
function toHalfWidth(text: string): string {
  return text
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .replace(/[−ー―‐]/g, '-');
}

function digitsValid(body: string, base: number): boolean {
  if (body === '') return false;
  const allowed = DIGITS.slice(0, base);
  return body
    .toUpperCase()
    .split('')
    .every((c) => allowed.includes(c));
}

/** 指定の基数で読む（符号なし・接頭辞なしの本体） */
function parseDigits(body: string, base: number): bigint {
  const b = BigInt(base);
  let v = 0n;
  for (const c of body.toUpperCase()) v = v * b + BigInt(DIGITS.indexOf(c));
  return v;
}

const PREFIX: Record<string, number> = { '0b': 2, '0o': 8, '0x': 16 };

const DECIMAL_RE = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i;

/** 指数表記の上限（`1e999999` で BigInt の 10 のべき乗を作らせない） */
const MAX_EXPONENT = 1000;

/**
 * 10 進の小数の文字列を分数にする。`Number` を通さない。
 * 読めなければ null
 */
export function parseDecimal(text: string): { numerator: bigint; denominator: bigint; negative: boolean } | null {
  const s = stripSeparators(toHalfWidth(text));
  const m = DECIMAL_RE.exec(s);
  if (!m) return null;
  const [, sign, intPart, fracPart = '', expPart] = m;
  if (intPart === '' && fracPart === '') return null;
  const exp = expPart === undefined ? 0 : Number(expPart);
  if (!Number.isFinite(exp) || Math.abs(exp) > MAX_EXPONENT) return null;
  let num = BigInt((intPart || '0') + fracPart);
  let den = 10n ** BigInt(fracPart.length);
  if (exp > 0) num *= 10n ** BigInt(exp);
  if (exp < 0) den *= 10n ** BigInt(-exp);
  const g = gcd(num, den) || 1n;
  num /= g;
  den /= g;
  const negative = sign === '-';
  return { numerator: negative ? -num : num, denominator: den, negative };
}

/**
 * 入力欄の文字列を読む。
 *
 * 自動判定（base が 'auto'）の規則は仕様書の表のとおり:
 * - `0b`・`0o`・`0x` の接頭辞、末尾の `h`、先頭の `#` は 16 進
 * - 末尾の `b` は**本体が 0 と 1 だけ**のときに限って 2 進。2〜9・A〜F を含めば 16 進の数字として読む
 * - 先頭の 0 は **8 進と読まない**（10 進のまま、「8進のつもりなら 0o を」と添える）
 * - 0 と 1 だけの数は 10 進として読み、2 進の切り替え候補を返す
 * - 符号つきの接頭辞（`-0x80`）は「その数の負」
 */
export function parseInput(text: string, base: BaseChoice = 'auto'): ParsedInput {
  const raw = stripSeparators(toHalfWidth(text));
  if (raw === '') return { kind: 'error', message: '数を入れてください' };

  // NaN・Infinity は IEEE 754 の特別な値として扱う（10 進か自動のときだけ）
  if (base === 'auto' || base === 10) {
    const special = /^([+-]?)(nan|inf|infinity|∞)$/i.exec(raw);
    if (special) {
      if (special[2].toLowerCase() === 'nan') return { kind: 'special', name: 'NaN', warnings: [] };
      return { kind: 'special', name: special[1] === '-' ? '-Infinity' : 'Infinity', warnings: [] };
    }
  }

  let sign = 1n;
  let s = raw;
  if (s[0] === '-' || s[0] === '+') {
    if (s[0] === '-') sign = -1n;
    s = s.slice(1);
  }
  const negativeZero = sign < 0n;
  const warnings: string[] = [];

  const integer = (value: bigint, b: number, extra: Partial<IntegerInput> = {}): IntegerInput => ({
    kind: 'integer',
    value: sign * value,
    base: b,
    warnings,
    alternatives: [],
    colorLike: false,
    negativeZero: negativeZero && value === 0n,
    ...extra,
  });

  // 小数（10 進のみ）。指数表記（1e5）は自動か 10 進のときだけ。
  // 16 進などを選んだときの `1E08` は 16 進の数字として読む（16 進ダンプ・アドレスをそのまま貼れるように）
  const exponential = /^\d*\.?\d+e[+-]?\d+$/i.test(s);
  if (/[.]/.test(s) || (exponential && (base === 'auto' || base === 10))) {
    if (base !== 'auto' && base !== 10) {
      return { kind: 'error', message: '小数は 10 進数で入れてください（基数を「自動」か「10 進」に）' };
    }
    const dec = parseDecimal(raw);
    if (!dec) return { kind: 'error', message: '小数として読めませんでした（例：0.1・-12.375）' };
    // 自動で `1E08` のような「数字E数字」を指数として読んだときは、16 進の可能性を添える（1Fb と同じ扱い）
    if (base === 'auto' && /^\d+e\d+$/i.test(s)) {
      warnings.push(`指数表記（${s.replace(/e/i, '×10^')}）として 10 進数で読みました。16 進のつもりなら 0x を付けると確実です（例：0x${s}）`);
    }
    if (dec.denominator === 1n) {
      // 12.0 のような整数は整数として扱う
      return integer(abs(dec.numerator), 10);
    }
    return { kind: 'fraction', ...dec, decimal: raw, warnings };
  }

  const lower = s.toLowerCase();
  const prefix = lower.slice(0, 2);

  if (base !== 'auto') {
    // 基数を選んだとき：その基数の接頭辞だけは受ける
    let body = s;
    if (PREFIX[prefix] === base) body = s.slice(2);
    else if (base === 16 && body.startsWith('#')) body = body.slice(1);
    if (!digitsValid(body, base)) {
      return { kind: 'error', message: `${base} 進数に使えない文字が入っています（使えるのは ${DIGITS[0]}〜${DIGITS[base - 1]}）` };
    }
    return integer(parseDigits(body, base), base);
  }

  // 接頭辞
  if (PREFIX[prefix] !== undefined) {
    const b = PREFIX[prefix];
    const body = s.slice(2);
    if (!digitsValid(body, b)) {
      return { kind: 'error', message: `${prefix} のあとに ${b} 進数に使えない文字が入っています` };
    }
    return integer(parseDigits(body, b), b);
  }
  if (s.startsWith('#')) {
    const body = s.slice(1);
    if (!digitsValid(body, 16)) return { kind: 'error', message: '# のあとに 16 進数に使えない文字が入っています' };
    return integer(parseDigits(body, 16), 16, { colorLike: true });
  }

  // 末尾の h（16 進）
  if (/^[0-9a-f]+h$/i.test(s)) {
    return integer(parseDigits(s.slice(0, -1), 16), 16);
  }

  // 末尾の b：本体が 0 と 1 だけなら 2 進
  if (/^[01]+b$/i.test(s)) {
    return integer(parseDigits(s.slice(0, -1), 2), 2);
  }

  // 10 進の数字だけ
  if (/^\d+$/.test(s)) {
    if (s.length > 1 && s[0] === '0') {
      warnings.push('先頭の 0 は 8 進数とは読まず、10 進数として読みました。8 進のつもりなら 0o を付けてください（例：0o17）');
    }
    const alternatives: number[] = [];
    if (s.length > 1 && /^[01]+$/.test(s)) alternatives.push(2);
    if (s.length > 1 && /^[0-7]+$/.test(s) && s[0] === '0') alternatives.push(8);
    return integer(parseDigits(s, 10), 10, { alternatives });
  }

  // 16 進の数字（A〜F を含む）
  if (/^[0-9a-f]+$/i.test(s)) {
    if (/b$/i.test(s)) {
      warnings.push('末尾の b は 0 と 1 だけのときに 2 進の印として読みます。ここでは 16 進の数字として読みました。16 進のつもりなら 0x を付けると確実です');
    } else {
      warnings.push('A〜F を含むので 16 進数として読みました。16 進のつもりなら 0x を付けると確実です');
    }
    return integer(parseDigits(s, 16), 16);
  }

  if (/^[0-9a-z]+$/i.test(s)) {
    return { kind: 'error', message: 'G〜Z を含む数は、基数（2〜36 進）を選んでから入れてください（例：36 進の zz）' };
  }
  return { kind: 'error', message: '数として読めませんでした（例：255・0xFF・0b1010・-5・0.1）' };
}

// ---------------------------------------------------------------------------
// 進数の表記
// ---------------------------------------------------------------------------

export interface ToBaseOptions {
  /** 右から何桁ごとに区切るか（0 は区切らない） */
  group?: number;
  /** 区切りの桁の倍数まで 0 で埋める（2 進を 4 ビットそろえにする） */
  pad?: boolean;
  /** 最低の桁数（0 埋め） */
  minDigits?: number;
}

/** value を base 進数の文字列にする（16 進以上は大文字。負は先頭に −） */
export function toBase(value: bigint, base: number, opts: ToBaseOptions = {}): string {
  if (base < 2 || base > 36) throw new RangeError('base must be 2..36');
  const neg = value < 0n;
  let s = abs(value).toString(base).toUpperCase();
  const group = opts.group ?? 0;
  if (opts.minDigits && s.length < opts.minDigits) s = s.padStart(opts.minDigits, '0');
  if (opts.pad && group > 0 && s.length % group !== 0) s = s.padStart(Math.ceil(s.length / group) * group, '0');
  if (group > 0) s = groupFromRight(s, group);
  return (neg ? '-' : '') + s;
}

/** 4 つの進数の表示とコピーの値。表示は区切りあり／なしを選べる */
export function fourBases(value: bigint, grouped: boolean) {
  return {
    2: toBase(value, 2, grouped ? { group: 4, pad: true } : {}),
    8: toBase(value, 8),
    10: toBase(value, 10, grouped ? { group: 3 } : {}).replace(/ /g, ','),
    16: toBase(value, 16, grouped ? { group: 2, pad: true } : {}),
  } as const;
}

/** 「2 のべき乗との位置」（255 は 2⁸−1、256 は 2⁸、200 は 2⁷ と 2⁸ の間） */
export function powerOfTwoNote(value: bigint): string {
  const v = abs(value);
  const sign = value < 0n ? '−' : '';
  if (v === 0n) return '0 です';
  const n = bitLength(v);
  if (v === 1n << BigInt(n - 1)) return `${sign}2${superscript(n - 1)} です`;
  if (v === (1n << BigInt(n)) - 1n) return `${sign}(2${superscript(n)}−1) です`;
  return `${sign}2${superscript(n - 1)}（${toBase(1n << BigInt(n - 1), 10)}）と ${sign}2${superscript(n)}（${toBase(1n << BigInt(n), 10)}）の間です`;
}

// ---------------------------------------------------------------------------
// ビット幅と2の補数
// ---------------------------------------------------------------------------

/** 幅の中に入るか（負は2の補数の符号つき、0 以上は符号なしの範囲で見る） */
export function fitsWidth(value: bigint, width: number): boolean {
  const w = BigInt(width);
  if (value < 0n) return value >= -(1n << (w - 1n));
  return value < 1n << w;
}

/** 入るいちばん小さい幅（8／16／32／64）。64 ビットにも入らなければ null */
export function autoWidthOf(value: bigint): Width | null {
  return WIDTHS.find((w) => fitsWidth(value, w)) ?? null;
}

/**
 * いくつかの値がすべて入る幅。**それぞれの自動幅の大きいほう、最小 8 ビット**。
 * どれかが 64 ビットに入らなければ null
 */
export function autoWidth(...values: bigint[]): Width | null {
  let best: Width = 8;
  for (const v of values) {
    const w = autoWidthOf(v);
    if (w === null) return null;
    if (w > best) best = w;
  }
  return best;
}

function mask(width: number): bigint {
  return (1n << BigInt(width)) - 1n;
}

/** 幅の中のビット列（2の補数）。範囲外なら null */
export function toTwosComplement(value: bigint, width: number): string | null {
  if (!fitsWidth(value, width)) return null;
  return (value & mask(width)).toString(2).padStart(width, '0');
}

/** ビット列を符号つき（2の補数）で読む */
export function fromTwosComplement(bits: string, width: number): bigint {
  const clean = bits.replace(/[^01]/g, '');
  const u = clean === '' ? 0n : BigInt('0b' + clean) & mask(width);
  return u >= 1n << BigInt(width - 1) ? u - (1n << BigInt(width)) : u;
}

/** 幅の中の符号なしの値を符号つきで読む */
function toSigned(u: bigint, width: number): bigint {
  return u >= 1n << BigInt(width - 1) ? u - (1n << BigInt(width)) : u;
}

export function signedRange(width: number): [bigint, bigint] {
  const w = BigInt(width);
  return [-(1n << (w - 1n)), (1n << (w - 1n)) - 1n];
}

export function unsignedMax(width: number): bigint {
  return mask(width);
}

export interface WidthView {
  width: number;
  fits: true;
  bits: string;
  unsigned: bigint;
  signed: bigint;
}

export interface WidthMiss {
  width: number;
  fits: false;
  /** 「−200 は 8 ビットの符号つき（−128〜127）に入りません」 */
  message: string;
  /** 入るいちばん小さい幅と、その幅でのビット列（64 ビットにも入らなければ null） */
  suggestion: { width: Width; bits: string } | null;
}

/** 選んだ幅での読み方（符号なし・符号つきの両方）。範囲外は止めずに言う */
export function widthView(value: bigint, width: number): WidthView | WidthMiss {
  const bits = toTwosComplement(value, width);
  if (bits !== null) {
    const u = BigInt('0b' + bits);
    return { width, fits: true, bits, unsigned: u, signed: toSigned(u, width) };
  }
  const [lo, hi] = signedRange(width);
  const v = toBase(value, 10).replace('-', '−');
  const message =
    value < 0n
      ? `${v} は ${width} ビットの符号つき（${toBase(lo, 10).replace('-', '−')}〜${toBase(hi, 10)}）に入りません。`
      : `${v} は ${width} ビット（符号なしで 0〜${toBase(unsignedMax(width), 10)}）に入りません。`;
  const w = autoWidthOf(value);
  return {
    width,
    fits: false,
    message,
    suggestion: w === null ? null : { width: w, bits: toTwosComplement(value, w)! },
  };
}

export interface NegationSteps {
  /** 絶対値のビット列 */
  absolute: string;
  /** 反転 */
  inverted: string;
  /** ＋1（＝答え） */
  result: string;
}

/** 負の数の2の補数の途中式（5 → 0000 0101 → 反転 1111 1010 → ＋1 → 1111 1011）。負でなければ null */
export function negationSteps(value: bigint, width: number): NegationSteps | null {
  if (value >= 0n || !fitsWidth(value, width)) return null;
  const a = abs(value);
  const m = mask(width);
  const absolute = (a & m).toString(2).padStart(width, '0');
  const inv = ~a & m;
  const inverted = inv.toString(2).padStart(width, '0');
  const result = ((inv + 1n) & m).toString(2).padStart(width, '0');
  return { absolute, inverted, result };
}

/** バイト列（16 進 2 桁ずつ）。ビッグエンディアンとリトルエンディアン */
export function byteOrder(bits: string): { big: string[]; little: string[] } {
  const big: string[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    big.push(parseInt(bits.slice(i, i + 8), 2).toString(16).toUpperCase().padStart(2, '0'));
  }
  return { big, little: [...big].reverse() };
}

// ---------------------------------------------------------------------------
// ビット演算
// ---------------------------------------------------------------------------

export type BitOp = 'and' | 'or' | 'xor' | 'not' | 'shl' | 'shr' | 'ushr';

export const BIT_OPS: { id: BitOp; label: string; symbol: string }[] = [
  { id: 'and', label: 'AND（論理積）', symbol: 'AND' },
  { id: 'or', label: 'OR（論理和）', symbol: 'OR' },
  { id: 'xor', label: 'XOR（排他的論理和）', symbol: 'XOR' },
  { id: 'not', label: 'NOT（反転）', symbol: 'NOT' },
  { id: 'shl', label: '<<（左シフト）', symbol: '<<' },
  { id: 'shr', label: '>>（算術右シフト）', symbol: '>>' },
  { id: 'ushr', label: '>>>（論理右シフト）', symbol: '>>>' },
];

export function isShift(op: BitOp): boolean {
  return op === 'shl' || op === 'shr' || op === 'ushr';
}

/** シフト量を読む。**10 進の 0 以上の整数だけ**受ける */
export function parseShiftAmount(text: string): { ok: true; value: number } | { ok: false; message: string } {
  const s = stripSeparators(toHalfWidth(text));
  if (s === '') return { ok: false, message: 'シフト量（何ビットずらすか）を入れてください' };
  if (/^-\d+$/.test(s)) return { ok: false, message: 'シフト量に負は使えません' };
  if (!/^\+?\d+$/.test(s)) return { ok: false, message: 'シフト量は 10 進の数で入れてください（例：2）' };
  const n = Number(s.replace('+', ''));
  if (!Number.isSafeInteger(n)) return { ok: false, message: 'シフト量が大きすぎます' };
  return { ok: true, value: n };
}

export interface BitOpResult {
  op: BitOp;
  width: number;
  /** 幅の中の A のビット列 */
  a: string;
  /** 幅の中の B のビット列（NOT・シフトは null） */
  b: string | null;
  /** シフト量（シフトのとき） */
  shift: number | null;
  result: string;
  unsigned: bigint;
  signed: bigint;
  /**
   * はみ出たビット。左シフトなら結果の左（上位）に、右シフトなら右（下位）に薄く出す。
   * 幅より多くずらしたときは幅ぶんまで
   */
  overflow: { side: 'left' | 'right'; bits: string } | null;
  notes: string[];
}

/**
 * ビット演算。`width` は呼ぶ側が決めて渡す（「自動」なら `autoWidth(a, b)`）。
 * 負の数は幅の中の2の補数として演算する。幅に入らない値は下位のビットで計算し、そう言う
 */
export function bitOp(a: bigint, b: bigint, op: BitOp, width: number): BitOpResult {
  const m = mask(width);
  const w = BigInt(width);
  const notes: string[] = [];
  if (!fitsWidth(a, width)) notes.push(`A は ${width} ビットに入らないので、下位 ${width} ビットで計算しました`);
  const ua = a & m;
  const bitsOf = (v: bigint) => v.toString(2).padStart(width, '0');
  let r = 0n;
  let overflow: BitOpResult['overflow'] = null;
  let ub: bigint | null = null;
  let shift: number | null = null;

  if (op === 'and' || op === 'or' || op === 'xor') {
    if (!fitsWidth(b, width)) notes.push(`B は ${width} ビットに入らないので、下位 ${width} ビットで計算しました`);
    ub = b & m;
    r = op === 'and' ? ua & ub : op === 'or' ? ua | ub : ua ^ ub;
  } else if (op === 'not') {
    r = ~ua & m;
  } else {
    if (b < 0n) throw new RangeError('シフト量に負は使えません');
    shift = Number(b);
    const n = b > w ? w : b;
    if (op === 'shl') {
      const full = ua << n;
      r = full & m;
      const out = full >> w;
      if (n > 0n) overflow = { side: 'left', bits: out.toString(2).padStart(Number(n), '0').slice(-width) };
      if (b >= w) notes.push(`${width} ビットで ${shift} ビットずらすと、全部はみ出して 0 です`);
    } else {
      const out = ua & ((1n << n) - 1n);
      if (n > 0n) overflow = { side: 'right', bits: out.toString(2).padStart(Number(n), '0') };
      if (op === 'ushr') {
        r = b >= w ? 0n : ua >> n;
        if (b >= w) notes.push(`${width} ビットで ${shift} ビットずらすと、全部はみ出して 0 です`);
      } else {
        const sa = toSigned(ua, width);
        r = (b >= w ? (sa < 0n ? -1n : 0n) : sa >> n) & m;
        if (b >= w) notes.push(`${width} ビットで ${shift} ビットずらすと全部はみ出し、符号ビットだけが残ります（${sa < 0n ? '−1' : '0'}）`);
        else if (sa < 0n && n > 0n) notes.push('算術右シフトは、空いた上位のビットを符号ビット（1）で埋めます');
      }
    }
  }
  return {
    op,
    width,
    a: bitsOf(ua),
    b: ub === null ? null : bitsOf(ub),
    shift,
    result: bitsOf(r),
    unsigned: r,
    signed: toSigned(r, width),
    overflow,
    notes,
  };
}

export interface ColumnBlock {
  /** 左端のビット位置（63 など） */
  hi: number;
  /** 右端のビット位置（48 など） */
  lo: number;
  /** ビット列の切り出し位置 [start, end) */
  start: number;
  end: number;
}

/**
 * 縦の筆算の段。A・B・結果の3行を1組にして、**perRow ビットごとに段を変える**
 * （3行を別々に折り返すと桁がずれるため）。上位の段から並べる
 */
export function columnBlocks(width: number, perRow: number): ColumnBlock[] {
  const blocks: ColumnBlock[] = [];
  const size = Math.max(1, Math.min(perRow, width));
  for (let start = 0; start < width; start += size) {
    const end = Math.min(width, start + size);
    blocks.push({ hi: width - 1 - start, lo: width - end, start, end });
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// 小数（10 進 → 2 進）
// ---------------------------------------------------------------------------

/** 2 の q を法とする位数（2^k ≡ 1 となる最小の k）。q は 1 より大きい奇数。求めきれなければ null */
export function multiplicativeOrderOf2(q: bigint, limit = 200000): number | null {
  if (q <= 1n) return 0;
  if (q % 2n === 0n) throw new RangeError('q must be odd');
  // 10 進の小数の分母は 2^a・5^b なので、2 を除くと 5 のべき乗になる。
  // 2 は 5 の原始根で、さらに 25 を法としても原始根なので、5^b を法とする位数は φ(5^b) ＝ 4・5^(b−1)
  let t = q;
  let b = 0;
  while (t % 5n === 0n) {
    t /= 5n;
    b++;
  }
  if (t === 1n && b <= 20) return 4 * 5 ** (b - 1);
  let x = 2n % q;
  for (let k = 1; k <= limit; k++) {
    if (x === 1n) return k;
    x = (x * 2n) % q;
  }
  return null;
}

export interface BinaryFraction {
  /** 整数部の 2 進 */
  integerBits: string;
  /** 小数部の桁（先頭から。最大 maxDigits 桁） */
  digits: string;
  /** 有限桁で書き切れる */
  finite: boolean;
  /** 循環の始まる位置（小数部の何桁目から。0 始まり）。有限なら null */
  repeatStart: number | null;
  /** 循環節の長さ。有限なら 0、求めきれなければ null */
  repeatLength: number | null;
  /** 循環節（表示できる長さのとき） */
  cycle: string | null;
  /** 先頭 maxDigits 桁で打ち切った */
  truncated: boolean;
  maxDigits: number;
}

/**
 * 分数（0 以上）を 2 進数にする。循環するなら循環節の開始位置と長さを返す。
 *
 * 循環節の長さは事前に計算できる：約分した分母を 2^k・q（q は奇数）とすると、
 * 循環が始まるのは小数第 k+1 位、長さは 2 の q を法とする位数（`0.1` は 4、`0.001` は 100）
 */
export function fractionToBinary(numerator: bigint, denominator: bigint, maxDigits = 64): BinaryFraction {
  if (denominator <= 0n) throw new RangeError('denominator must be positive');
  const n = abs(numerator);
  const g = gcd(n, denominator) || 1n;
  const num = n / g;
  const den = denominator / g;
  const integerBits = (num / den).toString(2);
  let rem = num % den;

  let k = 0;
  let q = den;
  while (q % 2n === 0n) {
    q /= 2n;
    k++;
  }
  const finite = q === 1n;
  const period = finite ? 0 : multiplicativeOrderOf2(q);
  const needed = finite ? k : period === null ? Infinity : k + period;
  const count = Math.min(needed, maxDigits);
  let digits = '';
  for (let i = 0; i < count && (finite ? rem !== 0n : true); i++) {
    rem *= 2n;
    if (rem >= den) {
      digits += '1';
      rem -= den;
    } else digits += '0';
  }
  const truncated = needed > maxDigits;
  const cycle = !finite && period !== null && !truncated ? digits.slice(k, k + period) : null;
  return {
    integerBits,
    digits,
    finite,
    repeatStart: finite ? null : k,
    repeatLength: finite ? 0 : period,
    cycle,
    truncated,
    maxDigits,
  };
}

/** 2 の倍の表を読みやすく書いた 2 進の小数（`0.0 0011 0011 …`）と、添える説明 */
export function formatBinaryFraction(f: BinaryFraction, negative = false): { text: string; note: string } {
  const sign = negative ? '−' : '';
  if (f.finite) {
    const text = f.digits === '' ? `${sign}${f.integerBits}` : `${sign}${f.integerBits}.${groupLeft(f.digits)}`;
    return { text, note: '有限の桁で書き切れます（分母が 2 のべき乗の分数）' };
  }
  if (f.truncated || f.cycle === null) {
    const len = f.repeatLength === null ? 'とても長い' : `${f.repeatLength} 桁`;
    return {
      text: `${sign}${f.integerBits}.${groupLeft(f.digits)} …`,
      note: `割り切れずに循環します。循環節は ${len}です。先頭 ${f.maxDigits} 桁だけ表示しています`,
    };
  }
  const pre = f.digits.slice(0, f.repeatStart!);
  const reps = f.cycle.length <= 8 ? 2 : 1;
  const parts = [pre, ...Array(reps).fill(f.cycle)].filter((p) => p !== '');
  return {
    text: `${sign}${f.integerBits}.${parts.join(' ')} …`,
    note: `${f.cycle} のくり返し（小数第 ${f.repeatStart! + 1} 位から、${f.cycle.length} 桁ごと）。分母が 2 のべき乗でない小数は、2 進数では有限の桁で表せません`,
  };
}

function groupLeft(s: string, size = 4): string {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
  return out.join(' ');
}

// ---------------------------------------------------------------------------
// 分数・2 進の値を 10 進に厳密に展開する
// ---------------------------------------------------------------------------

/**
 * 分数を 10 進で書く。分母が 2 と 5 だけでできていれば**有限桁で厳密に**書き切る。
 * それ以外は maxDigits 桁で打ち切り、末尾に … を付ける
 */
export function rationalToDecimal(numerator: bigint, denominator: bigint, maxDigits = 2000): string {
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const neg = numerator < 0n;
  let n = abs(numerator);
  const g = gcd(n, denominator) || 1n;
  n /= g;
  const d = denominator / g;
  // 分母の 2 と 5 を数える
  let t = d;
  let twos = 0;
  let fives = 0;
  while (t % 2n === 0n) {
    t /= 2n;
    twos++;
  }
  while (t % 5n === 0n) {
    t /= 5n;
    fives++;
  }
  const exact = t === 1n;
  const scale = exact ? Math.max(twos, fives) : maxDigits;
  const scaled = (n * 10n ** BigInt(scale)) / d;
  let s = scaled.toString().padStart(scale + 1, '0');
  const intPart = s.slice(0, s.length - scale);
  let frac = s.slice(s.length - scale);
  if (exact) frac = frac.replace(/0+$/, '');
  s = frac === '' ? intPart : `${intPart}.${frac}`;
  if (!exact) s += '…';
  if (neg && /[1-9]/.test(s)) s = '-' + s;
  return s;
}

/** m × 2^e を 10 進に厳密に展開する（2^−k ＝ 5^k ÷ 10^k） */
export function dyadicToDecimal(m: bigint, e: number): string {
  if (e >= 0) return (m << BigInt(e)).toString();
  return rationalToDecimal(m, 1n << BigInt(-e));
}

// ---------------------------------------------------------------------------
// IEEE 754
// ---------------------------------------------------------------------------

export type FloatWidth = 32 | 64;

export const FLOAT_FORMATS: Record<FloatWidth, { exp: number; mant: number; bias: number; label: string }> = {
  32: { exp: 8, mant: 23, bias: 127, label: '単精度（32 ビット）' },
  64: { exp: 11, mant: 52, bias: 1023, label: '倍精度（64 ビット）' },
};

export type FloatKind = 'zero' | 'subnormal' | 'normal' | 'infinity' | 'nan';

export const FLOAT_KIND_LABEL: Record<FloatKind, string> = {
  zero: 'ゼロ',
  subnormal: '非正規化数',
  normal: '正規化数',
  infinity: '無限大（Infinity）',
  nan: '非数（NaN）',
};

export interface FloatBits {
  width: FloatWidth;
  bits: bigint;
  /** 0x を付けない 16 進（桁をそろえる） */
  hex: string;
  sign: 0 | 1;
  /** 指数部のビット列 */
  exponentBits: string;
  /** 仮数部のビット列 */
  mantissaBits: string;
  kind: FloatKind;
  /** 名前（`−0`・`NaN`・`Infinity` など。ふつうの数は null） */
  name: string | null;
  /** 指数部の値（バイアスを引く前） */
  biasedExponent: number;
  /** 2 の何乗か（正規化数・非正規化数のとき） */
  exponent: number | null;
  /** 実際に格納される値（10 進。厳密） */
  stored: string;
  /** 格納値 ＝ storedMantissa × 2^storedExp2（NaN・Infinity は null） */
  storedMantissa: bigint | null;
  storedExp2: number | null;
}

/** ビット列を符号・指数・仮数に分け、格納値を厳密な 10 進で出す */
export function decomposeFloat(bits: bigint, width: FloatWidth): FloatBits {
  const f = FLOAT_FORMATS[width];
  const all = bits & mask(width);
  const sign = Number(all >> BigInt(width - 1)) as 0 | 1;
  const be = Number((all >> BigInt(f.mant)) & mask(f.exp));
  const frac = all & mask(f.mant);
  const maxE = (1 << f.exp) - 1;
  const base = {
    width,
    bits: all,
    hex: all.toString(16).toUpperCase().padStart(width / 4, '0'),
    sign,
    exponentBits: be.toString(2).padStart(f.exp, '0'),
    mantissaBits: frac.toString(2).padStart(f.mant, '0'),
    biasedExponent: be,
  };
  const s = sign ? '-' : '';
  if (be === maxE) {
    if (frac === 0n) {
      return { ...base, kind: 'infinity', name: sign ? '-Infinity' : 'Infinity', exponent: null, stored: `${s}Infinity`, storedMantissa: null, storedExp2: null };
    }
    return { ...base, kind: 'nan', name: 'NaN', exponent: null, stored: 'NaN', storedMantissa: null, storedExp2: null };
  }
  if (be === 0) {
    if (frac === 0n) {
      return { ...base, kind: 'zero', name: sign ? '−0' : null, exponent: null, stored: `${s}0`, storedMantissa: 0n, storedExp2: 0 };
    }
    const e2 = 1 - f.bias - f.mant;
    const m = sign ? -frac : frac;
    return { ...base, kind: 'subnormal', name: '非正規化数', exponent: 1 - f.bias, stored: dyadicToDecimal(m, e2), storedMantissa: m, storedExp2: e2 };
  }
  const full = frac | (1n << BigInt(f.mant));
  const e2 = be - f.bias - f.mant;
  const m = sign ? -full : full;
  return { ...base, kind: 'normal', name: null, exponent: be - f.bias, stored: dyadicToDecimal(m, e2), storedMantissa: m, storedExp2: e2 };
}

function specialBits(name: 'NaN' | 'Infinity' | '-Infinity' | '-0', width: FloatWidth): bigint {
  const f = FLOAT_FORMATS[width];
  const expAll = mask(f.exp) << BigInt(f.mant);
  const signBit = 1n << BigInt(width - 1);
  if (name === 'NaN') return expAll | (1n << BigInt(f.mant - 1)); // quiet NaN
  if (name === 'Infinity') return expAll;
  if (name === '-Infinity') return signBit | expAll;
  return signBit;
}

/**
 * 分数（符号つき）を浮動小数点に丸める。**最近接・偶数丸め**を有理数のまま直接行う
 * （倍精度を経由しないので二重丸めが起きない）
 */
export function rationalToFloatBits(numerator: bigint, denominator: bigint, width: FloatWidth, negativeZero = false): bigint {
  const f = FLOAT_FORMATS[width];
  const signBit = 1n << BigInt(width - 1);
  const neg = numerator < 0n || (numerator === 0n && negativeZero);
  const sign = neg ? signBit : 0n;
  const n = abs(numerator);
  const d = denominator;
  if (n === 0n) return sign;

  // e ＝ floor(log2(n/d)) を求める
  let e = bitLength(n) - bitLength(d);
  const geq = (exp: number) => (exp >= 0 ? n >= d << BigInt(exp) : n << BigInt(-exp) >= d);
  if (!geq(e)) e--;
  // 念のための補正（bitLength の差は ±1 しかずれない）
  while (geq(e + 1)) e++;

  const emin = 1 - f.bias;
  const emax = f.bias;
  if (e > emax) return sign | (mask(f.exp) << BigInt(f.mant));
  const subnormal = e < emin;
  const s = (subnormal ? emin : e) - f.mant; // 仮数の単位（2^s）
  // q ＝ round(n/d ÷ 2^s)
  let N = n;
  let D = d;
  if (s < 0) N <<= BigInt(-s);
  else D <<= BigInt(s);
  let q = N / D;
  const r2 = (N % D) * 2n;
  if (r2 > D || (r2 === D && (q & 1n) === 1n)) q += 1n;

  const hidden = 1n << BigInt(f.mant);
  let be: number;
  if (subnormal) {
    // 丸めで 2^mant に届いたら最小の正規化数になる
    be = q >= hidden ? 1 : 0;
  } else {
    be = e + f.bias;
    if (q === hidden << 1n) {
      q >>= 1n;
      be++;
    }
  }
  if (be >= (1 << f.exp) - 1) return sign | (mask(f.exp) << BigInt(f.mant));
  const frac = q & (hidden - 1n);
  return sign | (BigInt(be) << BigInt(f.mant)) | frac;
}

export interface FloatConversion extends FloatBits {
  /** 格納値 − 入力（10 進。厳密）。NaN・Infinity・入力が無限のときは null */
  error: string | null;
  /** 格納値が入力とぴったり同じ */
  exact: boolean;
}

/**
 * 10 進の文字列を浮動小数点に変換する。`NaN`・`Infinity`・`-0` も受ける。
 * 読めなければ null
 */
export function toFloatBits(decimal: string, width: FloatWidth): FloatConversion | null {
  const s = stripSeparators(toHalfWidth(decimal));
  const special = /^([+-]?)(nan|inf|infinity|∞)$/i.exec(s);
  if (special) {
    const name = special[2].toLowerCase() === 'nan' ? 'NaN' : special[1] === '-' ? '-Infinity' : 'Infinity';
    return { ...decomposeFloat(specialBits(name, width), width), error: null, exact: true };
  }
  const p = parseDecimal(s);
  if (!p) return null;
  const negZero = p.numerator === 0n && s.startsWith('-');
  const bits = rationalToFloatBits(p.numerator, p.denominator, width, negZero);
  const fb = decomposeFloat(bits, width);
  if (fb.storedMantissa === null || fb.storedExp2 === null) {
    return { ...fb, error: null, exact: false };
  }
  // 誤差 ＝ M・2^E − n/d を分数で
  const M = fb.storedMantissa;
  const E = fb.storedExp2;
  const errNum = E >= 0 ? (M << BigInt(E)) * p.denominator - p.numerator : M * p.denominator - (p.numerator << BigInt(-E));
  const errDen = E >= 0 ? p.denominator : p.denominator << BigInt(-E);
  return { ...fb, error: rationalToDecimal(errNum, errDen), exact: errNum === 0n };
}

/**
 * 16 進のビット列から浮動小数点の値に戻す（`0x3DCCCCCD` → 0.1 に近い値）。
 * ビット列 → 値の向きは丸めが起きないので、値そのものは `DataView` で読む。読めなければ null
 */
export function bitsToFloat(hex: string, width: FloatWidth): (FloatBits & { jsValue: number }) | null {
  const s = stripSeparators(toHalfWidth(hex)).replace(/^0x/i, '');
  if (!/^[0-9a-f]+$/i.test(s) || s.length > width / 4) return null;
  const bits = BigInt('0x' + s);
  const view = new DataView(new ArrayBuffer(8));
  if (width === 32) view.setUint32(0, Number(bits));
  else view.setBigUint64(0, bits);
  const jsValue = width === 32 ? view.getFloat32(0) : view.getFloat64(0);
  return { ...decomposeFloat(bits, width), jsValue };
}

/** JavaScript の数（倍精度）のビット列。本文の「0.1 + 0.2」の説明で使う */
export function numberBits(x: number): bigint {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  return view.getBigUint64(0);
}

// ---------------------------------------------------------------------------
// 途中式（学習向け）
// ---------------------------------------------------------------------------

export interface DivideRow {
  dividend: bigint;
  quotient: bigint;
  remainder: number;
}

/** 10 進 → base 進：base で割った余りを下から読む表（値は絶対値で） */
export function stepsDivide(value: bigint, base = 2): DivideRow[] {
  const b = BigInt(base);
  let v = abs(value);
  const rows: DivideRow[] = [];
  if (v === 0n) return [{ dividend: 0n, quotient: 0n, remainder: 0 }];
  while (v > 0n) {
    rows.push({ dividend: v, quotient: v / b, remainder: Number(v % b) });
    v /= b;
  }
  return rows;
}

export interface WeightRow {
  bit: 0 | 1;
  power: number;
  weight: bigint;
  /** bit × weight */
  term: bigint;
}

/** 2 進 → 10 進：重み（2⁷・2⁶ …）をかけて足す表（上位から。値は絶対値で） */
export function stepsWeights(value: bigint): { rows: WeightRow[]; total: bigint } {
  const bits = abs(value).toString(2);
  const rows = bits.split('').map((c, i) => {
    const power = bits.length - 1 - i;
    const weight = 1n << BigInt(power);
    const bit = (c === '1' ? 1 : 0) as 0 | 1;
    return { bit, power, weight, term: bit ? weight : 0n };
  });
  return { rows, total: abs(value) };
}

export interface NibbleRow {
  bits: string;
  hex: string;
  value: number;
}

/** 2 進 ⇔ 16 進：4 ビットずつ区切って読む表（上位から。値は絶対値で） */
export function stepsHex(value: bigint): NibbleRow[] {
  let bits = abs(value).toString(2);
  if (bits.length % 4) bits = bits.padStart(Math.ceil(bits.length / 4) * 4, '0');
  const rows: NibbleRow[] = [];
  for (let i = 0; i < bits.length; i += 4) {
    const nib = bits.slice(i, i + 4);
    const v = parseInt(nib, 2);
    rows.push({ bits: nib, hex: v.toString(16).toUpperCase(), value: v });
  }
  return rows;
}

export interface FractionRow {
  /** 2 をかける前の小数部（10 進） */
  value: string;
  /** 2 をかけた値（10 進） */
  doubled: string;
  /** 取り出す整数部（0 か 1） */
  digit: 0 | 1;
  /** この行から循環が始まる */
  cycleStart: boolean;
}

/**
 * 小数 → 2 進：2 をかけて整数部を上から読む表。
 * 循環を見つけたら（小数部が前に出た値に戻ったら）そこで止める。最大 maxRows 行
 */
export function stepsFraction(numerator: bigint, denominator: bigint, maxRows = 64): { rows: FractionRow[]; repeated: boolean; truncated: boolean } {
  const f = fractionToBinary(numerator, denominator, maxRows);
  const n = abs(numerator);
  let rem = n % denominator;
  const rows: FractionRow[] = [];
  for (let i = 0; i < f.digits.length; i++) {
    const doubled = rem * 2n;
    const digit = (doubled >= denominator ? 1 : 0) as 0 | 1;
    rows.push({
      value: rationalToDecimal(rem, denominator, 30),
      doubled: rationalToDecimal(doubled, denominator, 30),
      digit,
      cycleStart: f.repeatStart !== null && i === f.repeatStart,
    });
    rem = digit ? doubled - denominator : doubled;
  }
  return { rows, repeated: !f.finite && !f.truncated, truncated: f.truncated };
}

/**
 * 表の長さの約束：**12 行を超える表は先頭 8 行と末尾 2 行だけ出し、間を折りたたむ**
 */
export function foldRows<T>(rows: T[], limit = 12, head = 8, tail = 2): { head: T[]; hidden: T[]; tail: T[] } {
  if (rows.length <= limit) return { head: rows, hidden: [], tail: [] };
  return { head: rows.slice(0, head), hidden: rows.slice(head, rows.length - tail), tail: rows.slice(rows.length - tail) };
}
