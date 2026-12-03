/**
 * JWT（JSON Web Token）の解読・署名の検証・警告。
 *
 * 仕様: docs/features/jwt-decode.md（解読の部分は docs/features/base64-henkan.md から移した）
 *
 * - **解読の実装はここに 1 つだけ。** Base64 ツール（lib/base64.ts）はここから re-export して使う。
 *   `decodeJwt()`・`expiryNote()` の出力・境目（`exp` ちょうどで「期限切れ」）は Base64 のころのまま変えない
 * - 署名の検証は **Web Crypto（`crypto.subtle`）だけ**。依存パッケージを足さない
 * - **通信しない。保存しない。** DOM・React に依存しない
 *
 * 根拠: RFC 7519（JWT）・RFC 7515（JWS）・RFC 7517（JWK）・RFC 7518（JWA）・RFC 8037（EdDSA）・RFC 8725（BCP）
 */

import { base64ToBytes, compact } from './base64';
import { JST_OFFSET_MS, formatJa, wallClockAt } from './unix-jikan';

// ---------------------------------------------------------------------------
// 解読（Base64 ツールと共有。base64-henkan.md のまま）
// ---------------------------------------------------------------------------

/** 結果の上に必ず出す（Base64 ツールのデコードの約束 5） */
export const JWT_SIGNATURE_NOTE = '署名は検証していません。中身が読めても、本物のトークンとは限りません';

/** 日本時間に直して並べる時刻のクレーム */
export const JWT_TIME_CLAIMS = ['exp', 'iat', 'nbf'] as const;

const JWT_TIME_LABELS: Record<(typeof JWT_TIME_CLAIMS)[number], string> = {
  exp: '有効期限（exp）',
  iat: '発行（iat）',
  nbf: '使い始め（nbf）',
};

export interface JwtTime {
  claim: (typeof JWT_TIME_CLAIMS)[number];
  label: string;
  seconds: number;
  /** '2026年11月12日（木） 09:00:00'（日本時間） */
  jst: string;
  /** exp だけ。「期限切れ」／「あと◯時間◯分」。nowMs が無ければ null */
  remaining: string | null;
}

export interface JwtResult {
  kind: 'jwt';
  headerJson: string | null;
  payloadJson: string | null;
  /** header・payload が JSON として読めなかったときの説明 */
  problems: string[];
  times: JwtTime[];
  alg: string | null;
  hasSignature: boolean;
}

/** exp の残り。期限を過ぎていれば「期限切れ」（RFC 7519 4.1.4: exp ちょうど以後は受け付けない） */
export function expiryNote(expSeconds: number, nowMs: number): string {
  const diff = expSeconds * 1000 - nowMs;
  if (diff <= 0) return '期限切れ';
  const minutes = Math.floor(diff / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `あと${days.toLocaleString('ja-JP')}日${hours}時間`;
  if (hours > 0) return `あと${hours}時間${mins}分`;
  if (mins > 0) return `あと${mins}分`;
  return 'あと1分未満';
}

function partToJson(part: string, name: string, problems: string[]): Record<string, unknown> | null {
  const r = base64ToBytes(part);
  if (!r.ok) {
    problems.push(`${name}の base64url が壊れています（${r.message}）`);
    return null;
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(r.bytes);
  } catch {
    problems.push(`${name}が UTF-8 の文字になりません`);
    return null;
  }
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
    problems.push(`${name}が JSON のオブジェクトではありません`);
  } catch {
    problems.push(`${name}が JSON として読めません`);
  }
  return null;
}

/** header と payload を base64url でデコードし、JSON として整形する。署名は検証しない */
export function decodeJwt(input: string, nowMs: number | null = null): JwtResult {
  const [h = '', p = '', s = ''] = compact(input).split('.');
  const problems: string[] = [];
  const header = partToJson(h, 'ヘッダー', problems);
  const payload = partToJson(p, 'ペイロード', problems);
  const times: JwtTime[] = [];
  if (payload) {
    for (const claim of JWT_TIME_CLAIMS) {
      const v = payload[claim];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      const ms = v * 1000;
      if (Math.abs(ms) > 8.64e15) continue;
      times.push({
        claim,
        label: JWT_TIME_LABELS[claim],
        seconds: v,
        jst: formatJa(wallClockAt(ms, JST_OFFSET_MS)),
        remaining: claim === 'exp' && nowMs !== null ? expiryNote(v, nowMs) : null,
      });
    }
  }
  return {
    kind: 'jwt',
    headerJson: header ? JSON.stringify(header, null, 2) : null,
    payloadJson: payload ? JSON.stringify(payload, null, 2) : null,
    problems,
    times,
    alg: header && typeof header.alg === 'string' ? header.alg : null,
    hasSignature: s.length > 0,
  };
}

// ---------------------------------------------------------------------------
// JWT のページで足すもの：時刻（auth_time・ミリ秒の注記・「◯前」）
// ---------------------------------------------------------------------------

/**
 * exp を過ぎてからの時間（「3時間前」）。まだ過ぎていなければ null。
 * `expiryNote()` を変えずに「期限切れ（3時間前）」の括弧の中を作るための関数
 */
export function expiredAgo(expSeconds: number, nowMs: number): string | null {
  const diff = nowMs - expSeconds * 1000;
  if (diff < 0) return null;
  const minutes = Math.floor(diff / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60);
  if (days > 0) return `${days.toLocaleString('ja-JP')}日前`;
  if (hours > 0) return `${hours}時間前`;
  if (minutes > 0) return `${minutes}分前`;
  return '1分以内';
}

/** JWT のページで並べる時刻（RFC 7519 の 3 つ＋ OpenID Connect の auth_time） */
export const JWT_PAGE_TIME_CLAIMS = ['exp', 'iat', 'nbf', 'auth_time'] as const;
export type JwtPageTimeClaim = (typeof JWT_PAGE_TIME_CLAIMS)[number];

const PAGE_TIME_LABELS: Record<JwtPageTimeClaim, string> = {
  ...JWT_TIME_LABELS,
  auth_time: 'ログインした時刻（auth_time）',
};

export const MS_NOTE = 'ミリ秒で入っている可能性があります（JWT の時刻は秒で書きます）';

export interface JwtTimeRow {
  claim: JwtPageTimeClaim;
  label: string;
  seconds: number;
  /** 日本時間。日付に直せない大きさなら null */
  jst: string | null;
  /** exp:「あと14分」「期限切れ（3時間前）」／nbf:「まだ使えない（あと5分）」「使える」 */
  status: string | null;
  /** exp が切れている・nbf がまだ、のとき true（画面で強調する） */
  alert: boolean;
  /** 13 桁以上（ミリ秒らしい） */
  msNote: string | null;
}

export function timeRows(payload: Record<string, unknown> | null, nowMs: number | null): JwtTimeRow[] {
  if (!payload) return [];
  const rows: JwtTimeRow[] = [];
  for (const claim of JWT_PAGE_TIME_CLAIMS) {
    const v = payload[claim];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const ms = v * 1000;
    const jst = Math.abs(ms) > 8.64e15 ? null : formatJa(wallClockAt(ms, JST_OFFSET_MS));
    let status: string | null = null;
    let alert = false;
    if (nowMs !== null && claim === 'exp') {
      const note = expiryNote(v, nowMs);
      const ago = expiredAgo(v, nowMs);
      alert = note === '期限切れ';
      status = alert && ago ? `期限切れ（${ago}）` : note;
    }
    if (nowMs !== null && claim === 'nbf') {
      // nbf ちょうどからは使える（RFC 7519 4.1.5「より前は受け付けない」）
      alert = ms > nowMs;
      status = alert ? `まだ使えない（${expiryNote(v, nowMs)}）` : '使える';
    }
    rows.push({
      claim,
      label: PAGE_TIME_LABELS[claim],
      seconds: v,
      jst,
      status,
      alert,
      msNote: Math.abs(v) >= 1e12 ? MS_NOTE : null,
    });
  }
  return rows;
}

/** 結果の下に添える 1 行（判定は変えない） */
export const CLOCK_SKEW_NOTE =
  '受け取る側は、サーバーどうしの時計のずれに備えて数十秒〜数分の猶予を持たせることが多いので、期限の直前・直後は判定が分かれることがあります';

/** `datetime-local` の値（'2026-11-30T21:15'）を日本時間として読み、UNIX 時間（ミリ秒）にする */
export function parseJstInput(value: string): number | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '0'] = m;
  const ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - JST_OFFSET_MS;
  return Number.isFinite(ms) ? ms : null;
}

/** UNIX 時間（ミリ秒）→ `datetime-local` の値（日本時間・秒まで） */
export function toJstInput(ms: number): string {
  const w = wallClockAt(ms, JST_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${String(w.year).padStart(4, '0')}-${p(w.month)}-${p(w.day)}T${p(w.hour)}:${p(w.minute)}:${p(w.second)}`;
}

// ---------------------------------------------------------------------------
// 登録済みクレーム（RFC 7519 4.1）とヘッダー（RFC 7515 4.1）の 1 行説明
// ---------------------------------------------------------------------------

export const CLAIM_NOTES: Record<string, string> = {
  iss: '発行した者（Issuer）',
  sub: 'だれについてのトークンか（Subject。ユーザーの ID など）',
  aud: '受け取る相手（Audience）。自分宛てでなければ受け付けない',
  exp: '有効期限（Expiration Time）。この時刻ちょうど以後は受け付けない',
  nbf: '使い始め（Not Before）。この時刻より前は受け付けない',
  iat: '発行した時刻（Issued At）',
  jti: 'トークンごとの一意の ID（JWT ID）。使い回しの検出に使う',
};

export const HEADER_NOTES: Record<string, string> = {
  alg: '署名のアルゴリズム',
  typ: 'トークンの種類（ふつうは JWT）',
  kid: 'どの鍵で署名したかの目印（Key ID）',
  cty: '中身の種類（入れ子の JWT のときなど）',
};

export interface ClaimNote {
  name: string;
  note: string;
}

function notesFor(obj: Record<string, unknown> | null, table: Record<string, string>): ClaimNote[] {
  if (!obj) return [];
  return Object.keys(table)
    .filter((k) => k in obj)
    .map((k) => ({ name: k, note: table[k] }));
}

// ---------------------------------------------------------------------------
// トークンを読む（ページの入口）
// ---------------------------------------------------------------------------

/** 前後の空白・改行・`Bearer ` を外し、途中の空白・改行も取る */
export function normalizeToken(input: string): string {
  return input
    .trim()
    .replace(/^(?:authorization\s*:\s*)?bearer\s+/i, '')
    .replace(/\s+/g, '');
}

export const JWE_NOTE = '暗号化された JWT（JWE）です。鍵が無いと中身は読めません（このページは JWE を復号しません）';

export type JwtAnalysis =
  | { kind: 'empty' }
  | { kind: 'error'; message: string }
  | { kind: 'jwe'; headerJson: string | null; problems: string[]; message: string }
  | JwsAnalysis;

export interface JwsAnalysis {
  kind: 'jws';
  /** 外した後のトークン */
  token: string;
  parts: [string, string, string];
  header: Record<string, unknown> | null;
  payload: Record<string, unknown> | null;
  headerJson: string | null;
  payloadJson: string | null;
  /** 部分ごとの壊れ方（他の部分は出す） */
  problems: string[];
  alg: string | null;
  /** 署名のバイト数。読めなければ null */
  signatureBytes: number | null;
  times: JwtTimeRow[];
  headerNotes: ClaimNote[];
  claimNotes: ClaimNote[];
  /** 鍵に関係しない警告 */
  warnings: string[];
}

function partsMessage(n: number): string {
  return `JWT は「.」で区切った 3 つの部分でできています（いま ${n} つ）`;
}

/**
 * トークンを読む。鍵は使わない（署名の検証は `verifyJwt()`）。
 * @param nowMs exp・nbf の判定に使う基準の時刻。null なら判定しない（ビルド時刻を焼かない）
 */
export function analyzeJwt(input: string, nowMs: number | null = null): JwtAnalysis {
  const token = normalizeToken(input);
  if (!token) return { kind: 'empty' };
  const parts = token.split('.');
  if (parts.length === 5) {
    const problems: string[] = [];
    const header = partToJson(parts[0], 'ヘッダー', problems);
    return { kind: 'jwe', headerJson: header ? JSON.stringify(header, null, 2) : null, problems, message: JWE_NOTE };
  }
  if (parts.length !== 3) return { kind: 'error', message: partsMessage(parts.length) };

  const [h, p, s] = parts as [string, string, string];
  const problems: string[] = [];
  const header = partToJson(h, 'ヘッダー', problems);
  const payload = partToJson(p, 'ペイロード', problems);
  let signatureBytes: number | null = null;
  if (s) {
    const r = base64ToBytes(s);
    if (r.ok) signatureBytes = r.bytes.length;
    else problems.push(`署名の base64url が壊れています（${r.message}）`);
  } else {
    signatureBytes = 0;
  }
  const alg = header && typeof header.alg === 'string' ? header.alg : null;
  return {
    kind: 'jws',
    token,
    parts: [h, p, s],
    header,
    payload,
    headerJson: header ? JSON.stringify(header, null, 2) : null,
    payloadJson: payload ? JSON.stringify(payload, null, 2) : null,
    problems,
    alg,
    signatureBytes,
    times: timeRows(payload, nowMs),
    headerNotes: notesFor(header, HEADER_NOTES),
    claimNotes: notesFor(payload, CLAIM_NOTES),
    warnings: jwtWarnings({ parts: [h, p, s], header, payload }),
  };
}

// ---------------------------------------------------------------------------
// 警告（断定しすぎない文面で）
// ---------------------------------------------------------------------------

export const WARN_ALG_NONE = '署名の無いトークンです（alg: none）。受け取る側で拒否する設定にしてください';
export const WARN_NO_EXP = '有効期限（exp）がありません。漏れたときにいつまでも使えてしまうおそれがあります';
export const WARN_PII = 'ペイロードにメールアドレス・電話番号らしき値があります。ペイロードは暗号化されていません。誰でも読めます';
export const WARN_PADDING = '標準 Base64 の「+」「/」「=」が混ざっています。JWT は base64url（パディング「=」無し）で書くのが正です（読める範囲で読みました）';
export const WARN_CONFUSION =
  'ヘッダーの alg は共有鍵（HMAC）の方式なのに、入っているのは公開鍵です。アルゴリズムの取り違え（RFC 8725 3.1）に注意してください。受け取る側は alg をトークンから信じず、鍵ごとに使う方式を決めておくのが安全です';

const EMAIL_RE = /[^\s@"]+@[^\s@"]+\.[A-Za-z]{2,}/;
/** 日本の電話番号（0 または +81 で始まる 10〜11 桁。区切りの - と空白は許す） */
const PHONE_RE = /^(?:\+81[-\s]?|0)\d{1,4}[-\s]?\d{1,4}[-\s]?\d{3,4}$/;
/**
 * 電話番号として見るキー名（OpenID Connect の phone_number など）。
 * 値の形だけで見ると、0 始まり 11 桁の ID（`sub: "01234567890"`）まで誤検知するため
 */
const PHONE_KEY_RE = /phone|tel|mobile|fax|電話/i;

function looksPhone(v: string): boolean {
  const t = v.trim();
  const digits = t.replace(/[-\s+]/g, '');
  return PHONE_RE.test(t) && digits.length >= 10 && digits.length <= 12;
}

function looksPersonal(v: unknown, key = '', depth = 0): boolean {
  if (depth > 8) return false;
  if (typeof v === 'string') {
    if (EMAIL_RE.test(v.trim())) return true;
    return PHONE_KEY_RE.test(key) && looksPhone(v);
  }
  if (Array.isArray(v)) return v.some((x) => looksPersonal(x, key, depth + 1));
  if (v && typeof v === 'object') return Object.entries(v).some(([k, x]) => looksPersonal(x, k, depth + 1));
  return false;
}

/** 鍵に関係しない警告 */
export function jwtWarnings(t: {
  parts: [string, string, string];
  header: Record<string, unknown> | null;
  payload: Record<string, unknown> | null;
}): string[] {
  const out: string[] = [];
  const alg = t.header && typeof t.header.alg === 'string' ? t.header.alg : null;
  if (alg !== null && alg.toLowerCase() === 'none') out.push(WARN_ALG_NONE);
  if (t.payload && !('exp' in t.payload)) out.push(WARN_NO_EXP);
  if (t.payload && looksPersonal(t.payload)) out.push(WARN_PII);
  if (t.parts.some((p) => /[+/=]/.test(p))) out.push(WARN_PADDING);
  return out;
}

// ---------------------------------------------------------------------------
// 鍵を読む（PEM・JWK・共有鍵）
// ---------------------------------------------------------------------------

export const PRIVATE_KEY_MESSAGE = '公開鍵を入れてください。秘密鍵はこのページに貼らないでください';
export const CERTIFICATE_MESSAGE = '証明書です。公開鍵を取り出して（openssl x509 -pubkey -noout）貼ってください';
export const SHARED_KEY_CAUTION = '本番の鍵は貼らないでください。テスト用の鍵か、期限切れのトークンで試すのが確実です';

/** 鍵の種類（JWK の kty の言い方にそろえる） */
export type KeyType = 'oct' | 'RSA' | 'EC' | 'OKP' | 'unknown';

export type ParsedKey =
  | { kind: 'empty' }
  | { kind: 'private' }
  | { kind: 'certificate' }
  | { kind: 'error'; message: string }
  | { kind: 'secret'; bytes: Uint8Array }
  | { kind: 'spki'; der: Uint8Array; keyType: KeyType; crv: string | null }
  | { kind: 'jwk'; jwk: Record<string, unknown>; keyType: KeyType; crv: string | null };

const PEM_RE = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/;

// SPKI の中の OID（DER のバイト列そのまま）
const OID = {
  rsa: [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01],
  rsaPss: [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0a],
  ec: [0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01],
  p256: [0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07],
  p384: [0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x22],
  p521: [0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x23],
  ed25519: [0x06, 0x03, 0x2b, 0x65, 0x70],
  ed448: [0x06, 0x03, 0x2b, 0x65, 0x71],
};

function includesBytes(hay: Uint8Array, needle: number[], limit = 40): boolean {
  const end = Math.min(hay.length - needle.length, limit);
  outer: for (let i = 0; i <= end; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

/** SPKI の DER から鍵の種類を読む（先頭のアルゴリズムの OID だけを見る） */
export function spkiKeyType(der: Uint8Array): { keyType: KeyType; crv: string | null } {
  if (includesBytes(der, OID.rsa) || includesBytes(der, OID.rsaPss)) return { keyType: 'RSA', crv: null };
  if (includesBytes(der, OID.ec)) {
    if (includesBytes(der, OID.p256)) return { keyType: 'EC', crv: 'P-256' };
    if (includesBytes(der, OID.p384)) return { keyType: 'EC', crv: 'P-384' };
    if (includesBytes(der, OID.p521)) return { keyType: 'EC', crv: 'P-521' };
    return { keyType: 'EC', crv: null };
  }
  if (includesBytes(der, OID.ed25519)) return { keyType: 'OKP', crv: 'Ed25519' };
  if (includesBytes(der, OID.ed448)) return { keyType: 'OKP', crv: 'Ed448' };
  return { keyType: 'unknown', crv: null };
}

function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  const bytes: number[] = [];
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return [0x80 | bytes.length, ...bytes];
}

function derTlv(tag: number, body: ArrayLike<number>): Uint8Array {
  const len = derLength(body.length);
  const out = new Uint8Array(1 + len.length + body.length);
  out[0] = tag;
  out.set(len, 1);
  out.set(body as ArrayLike<number>, 1 + len.length);
  return out;
}

/** `BEGIN RSA PUBLIC KEY`（PKCS#1）を SPKI に包む。Web Crypto は SPKI しか読めないため */
export function pkcs1ToSpki(pkcs1: Uint8Array): Uint8Array {
  const algId = new Uint8Array([0x30, 0x0d, ...OID.rsa, 0x05, 0x00]);
  const bitString = derTlv(0x03, [0x00, ...pkcs1]);
  const body = new Uint8Array(algId.length + bitString.length);
  body.set(algId, 0);
  body.set(bitString, algId.length);
  return derTlv(0x30, body);
}

const JWK_PRIVATE_FIELDS = ['d', 'p', 'q', 'dp', 'dq', 'qi'];

function parseJwk(text: string): ParsedKey {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { kind: 'error', message: 'JWK（JSON）として読めません' };
  }
  if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray((v as { keys?: unknown }).keys)) {
    return { kind: 'error', message: 'JWK Set（keys の配列）です。使う鍵を 1 つだけ（{ "kty": … } の部分を）貼ってください' };
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { kind: 'error', message: 'JWK は { "kty": … } の形の JSON です' };
  const jwk = v as Record<string, unknown>;
  const kty = jwk.kty;
  if (kty !== 'oct' && kty !== 'RSA' && kty !== 'EC' && kty !== 'OKP') {
    return { kind: 'error', message: `JWK の kty が分かりません（${typeof kty === 'string' ? kty : 'なし'}）` };
  }
  if (kty !== 'oct' && JWK_PRIVATE_FIELDS.some((f) => f in jwk)) return { kind: 'private' };
  if (kty === 'oct') {
    if (typeof jwk.k !== 'string') return { kind: 'error', message: '共有鍵の JWK に k がありません' };
    const r = base64ToBytes(jwk.k);
    if (!r.ok) return { kind: 'error', message: `JWK の k が base64url として読めません（${r.message}）` };
    return { kind: 'secret', bytes: r.bytes };
  }
  return { kind: 'jwk', jwk, keyType: kty, crv: typeof jwk.crv === 'string' ? jwk.crv : null };
}

/**
 * 公開鍵の欄（PEM・JWK）を読む。秘密鍵・証明書は読まずに種類だけ返す
 */
export function parsePublicKey(input: string): ParsedKey {
  const text = input.trim();
  if (!text) return { kind: 'empty' };
  if (/PRIVATE KEY-----/.test(text)) return { kind: 'private' };
  if (/BEGIN CERTIFICATE-----/.test(text)) return { kind: 'certificate' };
  if (text.startsWith('{')) return parseJwk(text);
  const m = text.match(PEM_RE);
  if (!m) return { kind: 'error', message: '公開鍵は PEM（-----BEGIN PUBLIC KEY-----）か JWK（{ "kty": … }）で入れてください' };
  const label = m[1];
  const r = base64ToBytes(m[2]);
  if (!r.ok) return { kind: 'error', message: `PEM の中身が Base64 として読めません（${r.message}）` };
  if (label === 'PUBLIC KEY') return { kind: 'spki', der: r.bytes, ...spkiKeyType(r.bytes) };
  if (label === 'RSA PUBLIC KEY') return { kind: 'spki', der: pkcs1ToSpki(r.bytes), keyType: 'RSA', crv: null };
  return { kind: 'error', message: `この PEM（${label}）は読めません。-----BEGIN PUBLIC KEY----- の形で入れてください` };
}

/**
 * 共有鍵の欄を読む。文字列そのまま（UTF-8）か、base64url として読むか。
 * `{"kty":"oct","k":"…"}` の JWK も受ける。秘密鍵の PEM・JWK は読まない
 */
export function parseSharedKey(input: string, base64url: boolean): ParsedKey {
  if (input === '') return { kind: 'empty' };
  if (/PRIVATE KEY-----/.test(input)) return { kind: 'private' };
  const t = input.trim();
  if (t.startsWith('{') && /"kty"/.test(t)) {
    const k = parseJwk(t);
    return k.kind === 'jwk' ? { kind: 'error', message: '公開鍵の JWK は「公開鍵（PEM・JWK）」の欄に入れてください' } : k;
  }
  if (/-----BEGIN /.test(t)) return { kind: 'error', message: 'PEM は「公開鍵（PEM・JWK）」の欄に入れてください' };
  if (base64url) {
    const r = base64ToBytes(t);
    if (!r.ok) return { kind: 'error', message: `共有鍵が base64url として読めません（${r.message}）` };
    return { kind: 'secret', bytes: r.bytes };
  }
  return { kind: 'secret', bytes: new TextEncoder().encode(input) };
}

// ---------------------------------------------------------------------------
// 署名の検証（Web Crypto だけ）
// ---------------------------------------------------------------------------

type Family = 'HS' | 'RS' | 'PS' | 'ES' | 'EdDSA';

interface AlgSpec {
  family: Family;
  hash: 'SHA-256' | 'SHA-384' | 'SHA-512' | null;
  /** ES の曲線 */
  crv?: 'P-256' | 'P-384' | 'P-521';
}

const ALGS: Record<string, AlgSpec> = {
  HS256: { family: 'HS', hash: 'SHA-256' },
  HS384: { family: 'HS', hash: 'SHA-384' },
  HS512: { family: 'HS', hash: 'SHA-512' },
  RS256: { family: 'RS', hash: 'SHA-256' },
  RS384: { family: 'RS', hash: 'SHA-384' },
  RS512: { family: 'RS', hash: 'SHA-512' },
  PS256: { family: 'PS', hash: 'SHA-256' },
  PS384: { family: 'PS', hash: 'SHA-384' },
  PS512: { family: 'PS', hash: 'SHA-512' },
  ES256: { family: 'ES', hash: 'SHA-256', crv: 'P-256' },
  ES384: { family: 'ES', hash: 'SHA-384', crv: 'P-384' },
  ES512: { family: 'ES', hash: 'SHA-512', crv: 'P-521' },
  EdDSA: { family: 'EdDSA', hash: null },
  // RFC 9864 の新しい名前
  Ed25519: { family: 'EdDSA', hash: null },
};

/** 検証できる alg（画面の案内用） */
export const SUPPORTED_ALGS = Object.keys(ALGS);

const HASH_BYTES = { 'SHA-256': 32, 'SHA-384': 48, 'SHA-512': 64 } as const;

const FAMILY_KEY: Record<Family, KeyType> = { HS: 'oct', RS: 'RSA', PS: 'RSA', ES: 'EC', EdDSA: 'OKP' };

export type VerifyStatus =
  | 'valid'
  | 'invalid'
  | 'no-key'
  | 'unsupported'
  | 'no-ed25519'
  | 'private'
  | 'certificate'
  | 'mismatch'
  | 'key-error';

export interface VerifyResult {
  status: VerifyStatus;
  message: string;
}

export const VERIFY_VALID = '署名は正しい';
export const VERIFY_INVALID = '署名が一致しない';
export const NO_ED25519 = 'このブラウザでは Ed25519 を検証できません';

/** RFC 8037 付録 A.2 の公開鍵。Ed25519 を読めるブラウザかを確かめるためだけに使う */
const ED25519_PROBE = new Uint8Array([
  0xd7, 0x5a, 0x98, 0x01, 0x82, 0xb1, 0x0a, 0xb7, 0xd5, 0x4b, 0xfe, 0xd3, 0xc9, 0x64, 0x07, 0x3a,
  0x0e, 0xe1, 0x72, 0xf3, 0xda, 0xa6, 0x23, 0x25, 0xaf, 0x02, 0x1a, 0x68, 0xf7, 0x07, 0x51, 0x1a,
]);

/** Ed25519 の機能検出（ブラウザの名前で分けない） */
export async function supportsEd25519(subtle: SubtleCrypto): Promise<boolean> {
  try {
    await subtle.importKey('raw', ED25519_PROBE, { name: 'Ed25519' }, false, ['verify']);
    return true;
  } catch {
    return false;
  }
}

/** Web Crypto が嫌う JWK の付帯情報（alg・key_ops・use・ext）を外す。値の検証は importKey に任せる */
function bareJwk(jwk: Record<string, unknown>): JsonWebKey {
  const rest: Record<string, unknown> = { ...jwk };
  delete rest.alg;
  delete rest.key_ops;
  delete rest.use;
  delete rest.ext;
  delete rest.kid;
  delete rest.x5c;
  delete rest.x5t;
  delete rest['x5t#S256'];
  delete rest.x5u;
  return rest as JsonWebKey;
}

function importParams(spec: AlgSpec): RsaHashedImportParams | EcKeyImportParams | Algorithm {
  switch (spec.family) {
    case 'RS':
      return { name: 'RSASSA-PKCS1-v1_5', hash: spec.hash! };
    case 'PS':
      return { name: 'RSA-PSS', hash: spec.hash! };
    case 'ES':
      return { name: 'ECDSA', namedCurve: spec.crv! };
    case 'EdDSA':
      return { name: 'Ed25519' };
    default:
      return { name: 'HMAC', hash: spec.hash! } as Algorithm;
  }
}

function verifyParams(spec: AlgSpec): Algorithm | RsaPssParams | EcdsaParams {
  switch (spec.family) {
    case 'RS':
      return { name: 'RSASSA-PKCS1-v1_5' };
    case 'PS':
      // RFC 7518 3.5: salt の長さはハッシュの長さ
      return { name: 'RSA-PSS', saltLength: HASH_BYTES[spec.hash!] };
    case 'ES':
      // JWS の ECDSA 署名は R‖S の連結（RFC 7518 3.4）。Web Crypto の形式と同じ
      return { name: 'ECDSA', hash: spec.hash! };
    case 'EdDSA':
      return { name: 'Ed25519' };
    default:
      return { name: 'HMAC' };
  }
}

export interface VerifyKeys {
  /** 共有鍵の欄 */
  secret: string;
  /** 共有鍵を base64url として読むか */
  secretIsBase64url: boolean;
  /** 公開鍵の欄（PEM・JWK） */
  publicKey: string;
}

function keyLabel(k: KeyType, crv: string | null): string {
  if (k === 'oct') return '共有鍵';
  if (k === 'RSA') return 'RSA の公開鍵';
  if (k === 'EC') return `EC の公開鍵${crv ? `（${crv}）` : ''}`;
  if (k === 'OKP') return `${crv ?? 'OKP'} の公開鍵`;
  return '種類の分からない公開鍵';
}

/**
 * 署名を検証する。鍵の欄を 1 つも入れていなければ `no-key`。
 * @param subtle テストでモックに差し替える（既定はブラウザの `crypto.subtle`）
 */
export async function verifyJwt(
  t: Pick<JwsAnalysis, 'parts' | 'alg'>,
  keys: VerifyKeys,
  subtle: SubtleCrypto | undefined = globalThis.crypto?.subtle,
): Promise<VerifyResult> {
  const shared = parseSharedKey(keys.secret, keys.secretIsBase64url);
  const pub = parsePublicKey(keys.publicKey);
  if (shared.kind === 'empty' && pub.kind === 'empty') return { status: 'no-key', message: '' };
  // 秘密鍵・証明書は alg に関係なく先に止める（読まない）
  if (shared.kind === 'private' || pub.kind === 'private') return { status: 'private', message: PRIVATE_KEY_MESSAGE };
  if (pub.kind === 'certificate') return { status: 'certificate', message: CERTIFICATE_MESSAGE };

  const alg = t.alg;
  if (alg === null) return { status: 'unsupported', message: 'ヘッダーに alg が無いので検証できません' };
  if (alg.toLowerCase() === 'none') return { status: 'unsupported', message: 'alg: none のトークンには署名がありません（検証するものがありません）' };
  const spec = ALGS[alg];
  if (!spec) return { status: 'unsupported', message: `この alg（${alg}）は検証できません` };
  if (!subtle) return { status: 'unsupported', message: 'このブラウザでは署名を検証できません（Web Crypto がありません）' };

  const want = FAMILY_KEY[spec.family];
  // alg に合う欄を選ぶ。HS は共有鍵の欄を先に、それ以外は公開鍵の欄を先に見る
  const key = spec.family === 'HS' ? (shared.kind !== 'empty' ? shared : pub) : pub.kind !== 'empty' ? pub : shared;
  if (key.kind === 'error') return { status: 'key-error', message: key.message };
  if (key.kind === 'empty' || key.kind === 'certificate') return { status: 'no-key', message: '' };
  const have: KeyType = key.kind === 'secret' ? 'oct' : key.keyType;
  const crv = key.kind === 'secret' ? null : key.crv;
  if (have !== want) {
    if (spec.family === 'HS') return { status: 'mismatch', message: WARN_CONFUSION };
    return {
      status: 'mismatch',
      message: `alg は ${alg} なので ${keyLabel(want, spec.crv ?? null)} で検証します。入っているのは${keyLabel(have, crv)}です`,
    };
  }
  if (spec.family === 'ES' && crv && crv !== spec.crv) {
    return { status: 'mismatch', message: `alg は ${alg} なので曲線は ${spec.crv} です。入っている鍵は ${crv} です` };
  }
  if (spec.family === 'EdDSA') {
    if (crv && crv !== 'Ed25519') return { status: 'unsupported', message: `${crv} の鍵は検証できません（Ed25519 だけ）` };
    if (!(await supportsEd25519(subtle))) return { status: 'no-ed25519', message: NO_ED25519 };
  }
  if (key.kind === 'jwk' && typeof key.jwk.alg === 'string' && key.jwk.alg !== alg) {
    return { status: 'mismatch', message: `鍵（JWK）の alg は ${key.jwk.alg}、トークンの alg は ${alg} です。合っていません` };
  }
  if (key.kind === 'secret' && key.bytes.length === 0) return { status: 'key-error', message: '共有鍵が空です' };

  let cryptoKey: CryptoKey;
  try {
    const params = importParams(spec);
    if (key.kind === 'secret') cryptoKey = await subtle.importKey('raw', key.bytes as BufferSource, params, false, ['verify']);
    else if (key.kind === 'spki') cryptoKey = await subtle.importKey('spki', key.der as BufferSource, params, false, ['verify']);
    else cryptoKey = await subtle.importKey('jwk', bareJwk(key.jwk), params, false, ['verify']);
  } catch {
    return { status: 'key-error', message: `鍵を読み込めません（${keyLabel(have, crv)}として壊れているか、${alg} では使えない鍵です）` };
  }

  const [h, p, s] = t.parts;
  const sig = base64ToBytes(s);
  if (!s || !sig.ok) return { status: 'invalid', message: VERIFY_INVALID };
  const data = new TextEncoder().encode(`${h}.${p}`);
  try {
    const ok = await subtle.verify(verifyParams(spec), cryptoKey, sig.bytes as BufferSource, data);
    return ok ? { status: 'valid', message: VERIFY_VALID } : { status: 'invalid', message: VERIFY_INVALID };
  } catch {
    return { status: 'invalid', message: VERIFY_INVALID };
  }
}

// ---------------------------------------------------------------------------
// サンプル（自前で作った HS256。鍵 hasokon-sample）
// ---------------------------------------------------------------------------

export const SAMPLE_SECRET = 'hasokon-sample';

/**
 * 「サンプルを入れる」のトークン。header {"alg":"HS256","typ":"JWT"}、
 * payload は架空の値（`sub: "sample-user"`・2026-12-01 00:00 発行・2099-12-31 23:59:59 まで有効。どちらも日本時間）。
 * 正しい署名は tests/jwt.test.ts が鍵 `hasokon-sample` で確かめている
 */
export const SAMPLE_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL2hhc29rb24uY29tL3Rvb2xzL2p3dC8iLCJzdWIiOiJzYW1wbGUtdXNlciIsImF1ZCI6InNhbXBsZS1hcHAiLCJpYXQiOjE3OTYwNTA4MDAsImV4cCI6NDEwMjQxMjM5OSwibmFtZSI6IuOBr-OBneOBk-OCkyDlpKrpg44ifQ.1RxuR3onv4OvWWGdQEYApomPxzqlOPdLi86n3ZBiCeg';
