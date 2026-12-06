/**
 * UUID 生成・解析（v4・v7・ULID・v3・v5）。純関数のみ（DOM・React に依存しない）。
 *
 * - **時刻と乱数は引数で受ける**（テストで固定するため）。ページからは `Date.now` と
 *   `crypto.getRandomValues` を渡す。**Math の擬似乱数は使わない**（tests/uuid.test.ts がソースを見張る）
 * - 解析は**例外を投げずに理由を返す**
 * - 日本時間の表示は lib/unix-jikan.ts の部品を使う
 *
 * 出典:
 * - RFC 9562「Universally Unique IDentifiers (UUIDs)」（2024-05）— 版・変種・v7 の構造・6.2 Method 1・付録のテストベクタ
 * - ULID Spec（github.com/ulid/spec）— Crockford Base32・monotonic
 * - MySQL 8.0 Reference Manual「UUID_TO_BIN(string_uuid, swap_flag)」
 *
 * 仕様: docs/features/uuid-seisei.md
 */
import { hashBytes, toBase64 } from '@/lib/hash/digest';
import { formatHms, formatRelative, formatYmd, wallClockAt } from '@/lib/unix-jikan';

// ---------------------------------------------------------------------------
// 型と定数
// ---------------------------------------------------------------------------

/** 乱数で配列を埋める関数（ページでは `crypto.getRandomValues`） */
export type RandomFill = (bytes: Uint8Array) => void;

export type Kind = 'v4' | 'v7' | 'ulid' | 'v5' | 'v3' | 'nil' | 'max';

export const KINDS: readonly Kind[] = ['v4', 'v7', 'ulid', 'v5', 'v3', 'nil', 'max'];

export const KIND_LABELS: Record<Kind, string> = {
  v4: 'v4（乱数）',
  v7: 'v7（時刻＋乱数）',
  ulid: 'ULID',
  v5: 'v5（名前・SHA-1）',
  v3: 'v3（名前・MD5）',
  nil: 'Nil（全部 0）',
  max: 'Max（全部 f）',
};

/** 一度に作れる個数の上限 */
export const MAX_COUNT = 1000;

const JST_OFFSET_MS = 9 * 3_600_000;

/** RFC 9562 付録 A の名前空間 */
export const NAMESPACES = {
  dns: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
  url: '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
  oid: '6ba7b812-9dad-11d1-80b4-00c04fd430c8',
  x500: '6ba7b814-9dad-11d1-80b4-00c04fd430c8',
} as const;

export type NamespaceKey = keyof typeof NAMESPACES | 'custom';

export const NAMESPACE_LABELS: Record<NamespaceKey, string> = {
  dns: 'DNS（ドメイン名）',
  url: 'URL',
  oid: 'OID',
  x500: 'X.500',
  custom: '任意の UUID',
};

/** 13 文字目（版）の早見表。本文の表はここから作る */
export const VERSIONS: readonly { version: number; name: string; note: string }[] = [
  { version: 1, name: '時刻＋MAC アドレス', note: '1582-10-15 起点の 100 ナノ秒。末尾 12 桁に作った機械の MAC アドレスが入ることがある' },
  { version: 2, name: 'DCE Security', note: 'ほぼ使われていない。RFC 9562 でも中身を定めていない' },
  { version: 3, name: '名前ベース（MD5）', note: '名前空間＋名前から毎回同じ値。新しく使うなら v5' },
  { version: 4, name: '乱数', note: 'いちばん一般的。122 ビットが乱数で、時刻などは入っていない' },
  { version: 5, name: '名前ベース（SHA-1）', note: '名前空間＋名前から毎回同じ値' },
  { version: 6, name: '時刻（並べ替え版 v1）', note: 'v1 の時刻を上位から並べ直し、文字列の順が時刻の順になる' },
  { version: 7, name: 'UNIX 時間（ミリ秒）＋乱数', note: '先頭 48 ビットがミリ秒。主キー向け。作成時刻が読める' },
  { version: 8, name: '独自形式', note: '版と変種以外は作る側が自由に決める。時刻とは限らない' },
];

// ---------------------------------------------------------------------------
// 128 ビットの相互変換
// ---------------------------------------------------------------------------

const HEX = '0123456789abcdef';

export function bytesToHex(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += HEX[x >> 4] + HEX[x & 15];
  return s;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** 16 バイト → `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`（小文字） */
export function bytesToUuid(b: Uint8Array): string {
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** UUID の文字列（ハイフンあり・なし、大文字可）→ 16 バイト。形が違えば null */
export function uuidToBytes(s: string): Uint8Array | null {
  const hex = s.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return hexToBytes(hex);
}

/** Crockford Base32（I・L・O・U を除く） */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function bytesToBigInt(b: Uint8Array): bigint {
  let n = 0n;
  for (const x of b) n = (n << 8n) | BigInt(x);
  return n;
}

function bigIntToBytes(n: bigint, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
}

/** 16 バイト → ULID の 26 文字（大文字） */
export function bytesToUlid(b: Uint8Array): string {
  let n = bytesToBigInt(b);
  let s = '';
  for (let i = 0; i < 26; i++) {
    s = CROCKFORD[Number(n & 31n)] + s;
    n >>= 5n;
  }
  return s;
}

/**
 * ULID の 26 文字 → 16 バイト。大文字・小文字は問わない。
 * 先頭が 8 以上だと 128 ビットを超えるので null（ULID 仕様の上限 7ZZZZZZZZZZZZZZZZZZZZZZZZZ）
 */
export function ulidToBytes(s: string): Uint8Array | null {
  const u = s.toUpperCase();
  if (u.length !== 26) return null;
  let n = 0n;
  for (const c of u) {
    const v = CROCKFORD.indexOf(c);
    if (v < 0) return null;
    n = (n << 5n) | BigInt(v);
  }
  if (n >> 128n) return null;
  return bigIntToBytes(n, 16);
}

/** base64url・パディングなし（22 文字） */
export function bytesToBase64url(b: Uint8Array): string {
  return toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 標準 Base64（24 文字・`==` 付き） */
export function bytesToBase64(b: Uint8Array): string {
  return toBase64(b);
}

// ---------------------------------------------------------------------------
// 生成
// ---------------------------------------------------------------------------

function setVersionVariant(b: Uint8Array, version: number): Uint8Array {
  b[6] = (b[6] & 0x0f) | (version << 4);
  b[8] = (b[8] & 0x3f) | 0x80;
  return b;
}

function writeMs48(b: Uint8Array, ms: number): void {
  // 48 ビットは Number で正確に持てる（2^53 未満）
  let t = ms;
  for (let i = 5; i >= 0; i--) {
    b[i] = t % 256;
    t = Math.floor(t / 256);
  }
}

/** v4：122 ビットを乱数で埋めて版・変種を立てる */
export function newV4(rand: RandomFill): Uint8Array {
  const b = new Uint8Array(16);
  rand(b);
  return setVersionVariant(b, 4);
}

/**
 * v7 の作り手。**同じミリ秒で複数作っても単調増加**（RFC 9562 6.2 Method 1：rand_a の 12 ビットをカウンタに使う）
 *
 * - ミリ秒が変わるたびにカウンタを乱数で始める。**最上位ビットは 0**（始点 0〜2047。少なくとも 2,048 個は +1 で進める）
 * - 同じミリ秒の 2 個目以降は +1。4095 を超えたら時刻を +1ms 進めて同じ規則で始め直す
 * - 時計が戻ったときは前回の時刻を使い続け、カウンタを +1（単調性を優先）
 * - rand_b（62 ビット）は 1 個ごとに引き直す
 */
export class V7Generator {
  private lastMs = -1;
  private counter = 0;

  private startCounter(rand: RandomFill): void {
    const r = new Uint8Array(2);
    rand(r);
    this.counter = ((r[0] << 8) | r[1]) & 0x07ff;
  }

  next(now: number, rand: RandomFill): Uint8Array {
    const ms = Math.max(0, Math.floor(now));
    if (ms > this.lastMs) {
      this.lastMs = ms;
      this.startCounter(rand);
    } else {
      this.counter++;
      if (this.counter > 0x0fff) {
        this.lastMs++;
        this.startCounter(rand);
      }
    }
    const b = new Uint8Array(16);
    rand(b);
    writeMs48(b, this.lastMs);
    b[6] = 0x70 | (this.counter >> 8);
    b[7] = this.counter & 0xff;
    b[8] = (b[8] & 0x3f) | 0x80;
    return b;
  }
}

/**
 * ULID の作り手（monotonic）。同じミリ秒は乱数部を +1。
 * **+1 で 80 ビットがあふれたら、ULID 仕様のエラーにはせず v7 とそろえて時刻を +1ms 進め、乱数部を引き直す**
 */
export class UlidGenerator {
  private lastMs = -1;
  private random = new Uint8Array(10);

  next(now: number, rand: RandomFill): Uint8Array {
    const ms = Math.max(0, Math.floor(now));
    if (ms > this.lastMs) {
      this.lastMs = ms;
      rand(this.random);
    } else {
      // 末尾から繰り上げ
      let i = 9;
      while (i >= 0 && this.random[i] === 0xff) {
        this.random[i] = 0;
        i--;
      }
      if (i >= 0) {
        this.random[i]++;
      } else {
        this.lastMs++;
        rand(this.random);
      }
    }
    const b = new Uint8Array(16);
    writeMs48(b, this.lastMs);
    b.set(this.random, 6);
    return b;
  }
}

/** v3（MD5）・v5（SHA-1）：名前空間の 16 バイト＋名前（UTF-8）のハッシュの先頭 16 バイト */
export function nameBased(version: 3 | 5, namespace: string, name: string): Uint8Array | null {
  const ns = uuidToBytes(normalizeText(namespace));
  if (!ns) return null;
  const nameBytes = new TextEncoder().encode(name);
  const data = new Uint8Array(16 + nameBytes.length);
  data.set(ns, 0);
  data.set(nameBytes, 16);
  const digest = hashBytes(version === 5 ? 'sha1' : 'md5', data);
  return setVersionVariant(digest.slice(0, 16), version);
}

export interface Generators {
  v7: V7Generator;
  ulid: UlidGenerator;
}

export function createGenerators(): Generators {
  return { v7: new V7Generator(), ulid: new UlidGenerator() };
}

export interface GenerateOptions {
  /** v3・v5 の名前空間（UUID の文字列） */
  namespace?: string;
  /** v3・v5 の名前 */
  name?: string;
  /** 呼び出しをまたいで単調増加を保つための作り手（画面では1つを使い回す） */
  generators?: Generators;
}

export type GenerateResult =
  | { ok: true; kind: Kind; values: string[] }
  | { ok: false; kind: Kind; reason: string };

/** 個数を 1〜1,000 に収める */
export function clampCount(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_COUNT, Math.max(1, Math.floor(n)));
}

/**
 * まとめて作る。値は正規形（UUID は小文字・ハイフンあり、ULID は大文字 26 文字）。
 * v3・v5・Nil・Max は同じ入力なら必ず同じ値なので、個数によらず 1 個だけ返す
 */
export function generate(kind: Kind, n: number, now: number | (() => number), rand: RandomFill, opts: GenerateOptions = {}): GenerateResult {
  const count = clampCount(n);
  const clock = typeof now === 'function' ? now : () => now;
  const gens = opts.generators ?? createGenerators();
  switch (kind) {
    case 'v4':
      return { ok: true, kind, values: Array.from({ length: count }, () => bytesToUuid(newV4(rand))) };
    case 'v7':
      return { ok: true, kind, values: Array.from({ length: count }, () => bytesToUuid(gens.v7.next(clock(), rand))) };
    case 'ulid':
      return { ok: true, kind, values: Array.from({ length: count }, () => bytesToUlid(gens.ulid.next(clock(), rand))) };
    case 'nil':
      return { ok: true, kind, values: ['00000000-0000-0000-0000-000000000000'] };
    case 'max':
      return { ok: true, kind, values: ['ffffffff-ffff-ffff-ffff-ffffffffffff'] };
    case 'v3':
    case 'v5': {
      const b = nameBased(kind === 'v5' ? 5 : 3, opts.namespace ?? NAMESPACES.dns, opts.name ?? '');
      if (!b) return { ok: false, kind, reason: '名前空間が UUID の形ではありません（例：6ba7b810-9dad-11d1-80b4-00c04fd430c8）' };
      return { ok: true, kind, values: [bytesToUuid(b)] };
    }
  }
}

// ---------------------------------------------------------------------------
// 表記とコピーの形
// ---------------------------------------------------------------------------

export interface DisplayOptions {
  /** UUID を大文字に（UUID の既定は小文字） */
  upper: boolean;
  hyphens: boolean;
  braces: boolean;
  urn: boolean;
  /** ULID を小文字に（ULID の既定は大文字。ULID 仕様の正規の形） */
  ulidLower?: boolean;
}

export const DEFAULT_DISPLAY: DisplayOptions = { upper: false, hyphens: true, braces: false, urn: false, ulidLower: false };

/**
 * 正規形の値を表記の指定どおりに。
 * - ULID は大文字・小文字だけが効き、**何も指定しなければ大文字**（`ulidLower` で小文字）
 * - **`urn` を優先する**：RFC 9562 の URN は `urn:uuid:` ＋ハイフンありの 36 文字なので、
 *   `urn` のときは `{}` を付けずハイフンも残す（`urn:uuid:{…}` という規格外の形を作らない）
 */
export function formatValue(value: string, o: DisplayOptions): string {
  if (value.length === 26) return o.ulidLower ? value.toLowerCase() : value.toUpperCase();
  const urn = o.urn;
  let s = o.hyphens || urn ? value : value.replace(/-/g, '');
  if (o.upper) s = s.toUpperCase();
  if (urn) return `urn:uuid:${s}`;
  if (o.braces) s = `{${s}}`;
  return s;
}

export type CopyFormat = 'lines' | 'json' | 'sql-in' | 'sql-values' | 'pg' | 'mysql' | 'mysql-hex';

export const COPY_FORMATS: readonly CopyFormat[] = ['lines', 'json', 'sql-in', 'sql-values', 'pg', 'mysql', 'mysql-hex'];

export const COPY_FORMAT_LABELS: Record<CopyFormat, string> = {
  lines: '1 行ずつ',
  json: 'JSON 配列',
  'sql-in': "SQL の IN ('…')",
  'sql-values': 'SQL の VALUES 行',
  pg: "PostgreSQL '…'::uuid",
  mysql: 'MySQL UUID_TO_BIN',
  'mysql-hex': "MySQL X'…'",
};

/** 正規形の値 → 16 バイト（UUID・ULID どちらも） */
function valueBytes(value: string): Uint8Array | null {
  return value.length === 26 ? ulidToBytes(value) : uuidToBytes(value);
}

/**
 * MySQL に入れる形。**版で出し分ける**：v1 だけ `UUID_TO_BIN('…', 1)`（time-low と time-high を入れ替えて時刻順にする）、
 * それ以外は `UUID_TO_BIN('…')`（swap_flag なし）。**v7 に swap_flag = 1 を付けない**（先頭がもともと時刻なので逆に並びが崩れる）。
 * ULID は UUID の文字列ではないので `X'…'`
 */
export function mysqlExpr(value: string): string {
  if (value.length === 26) return mysqlHex(value);
  const b = uuidToBytes(value);
  const version = b ? b[6] >> 4 : 0;
  const rfc = b ? (b[8] & 0xc0) === 0x80 : false;
  return rfc && version === 1 ? `UUID_TO_BIN('${value}', 1)` : `UUID_TO_BIN('${value}')`;
}

/** `X'…'`：ハイフンを除いた 16 進そのまま（並べ替えない） */
export function mysqlHex(value: string): string {
  const b = valueBytes(value);
  return `X'${b ? bytesToHex(b).toUpperCase() : value.replace(/-/g, '')}'`;
}

/** まとめてコピーする文字列。display は lines・json・SQL の文字列に効く（PostgreSQL・MySQL は正規形のまま） */
export function copyText(values: readonly string[], format: CopyFormat, display: DisplayOptions = DEFAULT_DISPLAY): string {
  const shown = values.map((v) => formatValue(v, display));
  switch (format) {
    case 'lines':
      return shown.join('\n');
    case 'json':
      return JSON.stringify(shown);
    case 'sql-in':
      return `IN (${shown.map((v) => `'${v}'`).join(', ')})`;
    case 'sql-values':
      return `VALUES\n${shown.map((v) => `  ('${v}')`).join(',\n')}`;
    case 'pg':
      return values.map((v) => `'${v.length === 26 ? bytesToUuid(ulidToBytes(v) ?? new Uint8Array(16)) : v}'::uuid`).join(',\n');
    case 'mysql':
      return values.map(mysqlExpr).join(',\n');
    case 'mysql-hex':
      return values.map(mysqlHex).join(',\n');
  }
}

// ---------------------------------------------------------------------------
// 解析
// ---------------------------------------------------------------------------

export type Variant = 'rfc' | 'ncs' | 'microsoft' | 'reserved';

export const VARIANT_LABELS: Record<Variant, string> = {
  rfc: 'RFC 9562（ふつうの UUID）',
  ncs: 'NCS（昔の互換用）',
  microsoft: 'Microsoft GUID（昔の互換用）',
  reserved: '予約（将来用）',
};

export type TimeSource = 'v7' | 'ulid' | 'v1' | 'v6';

export interface ParsedId {
  ok: true;
  input: string;
  format: 'uuid' | 'ulid';
  /** 正規形（小文字・ハイフンあり） */
  uuid: string;
  ulid: string;
  /** ハイフンなし 16 進（小文字） */
  hex: string;
  base64url: string;
  base64: string;
  /** 'nil' | 'max' のときは version・variant を見ない */
  special: 'nil' | 'max' | null;
  /** 変種が RFC 9562 のときだけ版を返す（それ以外は null） */
  version: number | null;
  variant: Variant;
  /** 作成時刻（UNIX ミリ秒）。時刻を持つ版（v1・v6・v7）と ULID だけ */
  timeMs: number | null;
  timeSource: TimeSource | null;
  /** MySQL UUID_TO_BIN(…, 1) で入る並び（v1 だけ） */
  mysqlSwapped: string | null;
  /** Microsoft GUID の変種のとき、先頭 3 区切りのバイト順を入れ替えた値 */
  guidSwapped: string | null;
  /** v1 の末尾 12 桁（ノード）。multicast ビットが立っていれば乱数で埋めたもの */
  node: { value: string; random: boolean } | null;
  notes: string[];
}

export interface ParseError {
  ok: false;
  input: string;
  reason: string;
}

export type ParseResult = ParsedId | ParseError;

/** 時刻が読める版の注意（v7・v1・v6・ULID） */
export const TIME_LEAK_NOTE = 'この ID からは作成時刻（ミリ秒）が読めます。会員番号・招待 URL など外に見せる ID には v4 を';

/** 1582-10-15 から 1970-01-01 までの 100 ナノ秒の数 */
const GREGORIAN_OFFSET = 0x01b21dd213814000n;

const YEAR_1990_MS = Date.UTC(1990, 0, 1);

/** 前後の空白・`urn:uuid:`・`{}` を外す（大文字・小文字はそのまま） */
export function normalizeText(s: string): string {
  let t = s.trim();
  if (/^urn:uuid:/i.test(t)) t = t.slice(9);
  if (t.startsWith('{') && t.endsWith('}')) t = t.slice(1, -1);
  return t.trim();
}

/** どこが違うかを位置つきで（1 文字目から数える） */
function explain(t: string): string {
  if (t === '') return '空です';
  const hasHyphen = t.includes('-');
  if (hasHyphen) {
    if (t.length !== 36) return `長さが違います（${t.length} 文字。ハイフンありの UUID は 36 文字）`;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      const want = i === 8 || i === 13 || i === 18 || i === 23;
      if (want && c !== '-') return `${i + 1} 文字目は「-」のはずが「${c}」です`;
      if (!want && !/[0-9a-fA-F]/.test(c)) return `${i + 1} 文字目「${c}」は 16 進の文字（0〜9・a〜f）ではありません`;
    }
  }
  if (t.length === 26) {
    for (let i = 0; i < t.length; i++) {
      if (!CROCKFORD.includes(t[i].toUpperCase())) return `${i + 1} 文字目「${t[i]}」は ULID の文字（I・L・O・U を除く英数字）ではありません`;
    }
    return `1 文字目が「${t[0]}」です。ULID の 1 文字目は 0〜7 まで（128 ビットを超えるため）`;
  }
  if (t.length === 32) {
    for (let i = 0; i < t.length; i++) {
      if (!/[0-9a-fA-F]/.test(t[i])) return `${i + 1} 文字目「${t[i]}」は 16 進の文字（0〜9・a〜f）ではありません`;
    }
  }
  return `長さが違います（${t.length} 文字。UUID は 36 文字かハイフンなしの 32 文字、ULID は 26 文字）`;
}

function variantOf(b: Uint8Array): Variant {
  const x = b[8];
  if ((x & 0x80) === 0) return 'ncs';
  if ((x & 0xc0) === 0x80) return 'rfc';
  if ((x & 0xe0) === 0xc0) return 'microsoft';
  return 'reserved';
}

function readMs48(b: Uint8Array): number {
  let t = 0;
  for (let i = 0; i < 6; i++) t = t * 256 + b[i];
  return t;
}

/** v1：time_low（0〜3）・time_mid（4〜5）・time_hi（6〜7 の下位 12 ビット）→ UNIX ミリ秒 */
function v1TimeMs(b: Uint8Array): number {
  const low = BigInt(((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3]);
  const mid = BigInt((b[4] << 8) | b[5]);
  const hi = BigInt(((b[6] & 0x0f) << 8) | b[7]);
  const ts = (hi << 48n) | (mid << 32n) | low;
  return Number((ts - GREGORIAN_OFFSET) / 10000n);
}

/** v6：上位 48 ビット＋6〜7 の下位 12 ビット → UNIX ミリ秒 */
function v6TimeMs(b: Uint8Array): number {
  const high = BigInt(readMs48(b));
  const low = BigInt(((b[6] & 0x0f) << 8) | b[7]);
  const ts = (high << 12n) | low;
  return Number((ts - GREGORIAN_OFFSET) / 10000n);
}

/** MySQL UUID_TO_BIN(…, 1)：time-high（6〜7）と time-low（0〜3）を入れ替え → time-high・time-mid・time-low・残り */
export function mysqlSwap(b: Uint8Array): Uint8Array {
  const out = new Uint8Array(16);
  out.set(b.subarray(6, 8), 0);
  out.set(b.subarray(4, 6), 2);
  out.set(b.subarray(0, 4), 4);
  out.set(b.subarray(8, 16), 8);
  return out;
}

/** Windows の GUID 表記：先頭 3 区切り（4・2・2 バイト）をリトルエンディアンに */
export function guidSwap(b: Uint8Array): Uint8Array {
  const out = Uint8Array.from(b);
  out.set([b[3], b[2], b[1], b[0], b[5], b[4], b[7], b[6]], 0);
  return out;
}

/**
 * 1 つ読む。**例外を投げずに理由を返す**。
 * nowMs を渡すと「時刻が未来」の注意を出す（マウント後にだけ渡す。ビルド時刻を焼かないため）
 */
export function parse(text: string, nowMs: number | null = null): ParseResult {
  const input = text;
  const t = normalizeText(text);
  let bytes: Uint8Array | null = null;
  let format: 'uuid' | 'ulid' = 'uuid';
  if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(t) || /^[0-9a-fA-F]{32}$/.test(t)) {
    bytes = uuidToBytes(t);
  } else if (t.length === 26) {
    bytes = ulidToBytes(t);
    format = 'ulid';
  }
  if (!bytes) return { ok: false, input, reason: explain(t) };

  const hex = bytesToHex(bytes);
  const special = /^0{32}$/.test(hex) ? 'nil' : /^f{32}$/.test(hex) ? 'max' : null;
  const variant = variantOf(bytes);
  const version = special === null && variant === 'rfc' ? bytes[6] >> 4 : null;

  let timeMs: number | null = null;
  let timeSource: TimeSource | null = null;
  if (format === 'ulid') {
    timeMs = readMs48(bytes);
    timeSource = 'ulid';
  } else if (version === 7) {
    timeMs = readMs48(bytes);
    timeSource = 'v7';
  } else if (version === 1) {
    timeMs = v1TimeMs(bytes);
    timeSource = 'v1';
  } else if (version === 6) {
    timeMs = v6TimeMs(bytes);
    timeSource = 'v6';
  }

  const notes: string[] = [];
  if (special === null && format === 'uuid' && variant === 'rfc' && version !== null && (version === 0 || version > 8)) {
    notes.push(`版 ${version} は RFC 9562 に定義がありません`);
  }
  if (timeSource) {
    notes.push(TIME_LEAK_NOTE);
    if (timeMs !== null && (timeMs < YEAR_1990_MS || (nowMs !== null && timeMs > nowMs + 60_000))) {
      notes.push(`作成時刻が${timeMs < YEAR_1990_MS ? ' 1990 年より前' : '未来'}です。時刻ではない値かもしれません（v8 の独自形式・テスト用の値）`);
    }
  }

  let node: ParsedId['node'] = null;
  if (version === 1) {
    const random = (bytes[10] & 0x01) === 1;
    node = { value: hex.slice(20), random };
    notes.push(
      random
        ? '末尾 12 桁は MAC アドレスではなく、乱数で埋めたものです（multicast ビットが立っています）'
        : 'v1 は作った機械の MAC アドレスが入ることがあります（末尾 12 桁）',
    );
  }

  const guidSwapped = special === null && variant === 'microsoft' ? bytesToUuid(guidSwap(bytes)) : null;
  if (guidSwapped) notes.push('Windows の GUID はバイト順が異なる表記があります（先頭 3 区切りがリトルエンディアン）');

  return {
    ok: true,
    input,
    format,
    uuid: bytesToUuid(bytes),
    ulid: bytesToUlid(bytes),
    hex,
    base64url: bytesToBase64url(bytes),
    base64: bytesToBase64(bytes),
    special,
    version,
    variant,
    timeMs,
    timeSource,
    mysqlSwapped: version === 1 ? bytesToHex(mysqlSwap(bytes)).toUpperCase() : null,
    guidSwapped,
    node,
    notes,
  };
}

export interface ParseManyResult {
  items: ParseResult[];
  /** 同じ値が 2 回以上出た行の番号（0 始まり） */
  duplicates: number[];
  /**
   * 時刻を持つ値が 2 つ以上あるとき、「文字列の順に並べたら時刻の順にもなっているか」。
   * v7・ULID を主キーにして挿入順で並ぶかの確認。比べられないときは null
   */
  sameOrder: boolean | null;
}

/** 複数行をまとめて読む（空行は飛ばす） */
export function parseMany(text: string, nowMs: number | null = null): ParseManyResult {
  const items = text
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => parse(l, nowMs));

  const seen = new Map<string, number>();
  const dup = new Set<number>();
  items.forEach((it, i) => {
    if (!it.ok) return;
    const first = seen.get(it.hex);
    if (first === undefined) seen.set(it.hex, i);
    else {
      dup.add(first);
      dup.add(i);
    }
  });

  const timed = items.filter((it): it is ParsedId => it.ok && it.timeMs !== null);
  let sameOrder: boolean | null = null;
  if (timed.length >= 2) {
    const byString = [...timed].sort((a, b) => (a.hex < b.hex ? -1 : a.hex > b.hex ? 1 : 0));
    sameOrder = byString.every((it, i) => i === 0 || (it.timeMs as number) >= (byString[i - 1].timeMs as number));
  }

  return { items, duplicates: [...dup].sort((a, b) => a - b), sameOrder };
}

// ---------------------------------------------------------------------------
// 表示の部品
// ---------------------------------------------------------------------------

/** '2022-02-23 04:22:22.000'（日本時間） */
export function formatJst(ms: number): string {
  const w = wallClockAt(ms, JST_OFFSET_MS);
  return `${formatYmd(w)} ${formatHms(w, true)}`;
}

/** '2022-02-22 19:22:22.000'（UTC） */
export function formatUtc(ms: number): string {
  const w = wallClockAt(ms, 0);
  return `${formatYmd(w)} ${formatHms(w, true)}`;
}

/** 「◯日前」。nowMs はマウント後にだけ渡す */
export function formatAgo(ms: number, nowMs: number): string {
  return formatRelative(ms, nowMs);
}

/** 版の見出し（'v7'・'Nil'・'ULID（中身は v7）' など） */
export function versionLabel(p: ParsedId): string {
  if (p.special === 'nil') return 'Nil（全部 0）';
  if (p.special === 'max') return 'Max（全部 f）';
  const v = p.version !== null ? `v${p.version}` : null;
  if (p.format === 'ulid') return v && p.version !== null && p.version >= 1 && p.version <= 8 ? `ULID（UUID としては ${v} の形）` : 'ULID';
  return v ?? `（変種が ${VARIANT_LABELS[p.variant]} のため版はありません）`;
}

/**
 * v4 の衝突確率の目安（誕生日問題の近似 n² ÷ 2^123）。FAQ の文面に使う
 */
export function v4CollisionProbability(n: number): number {
  return (n * n) / 2 ** 123;
}

/** count を GA4 に送らないための区分けは持たない（tool_use は action だけを送る） */
