import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CERTIFICATE_MESSAGE,
  CLOCK_SKEW_NOTE,
  JWE_NOTE,
  MS_NOTE,
  NO_ED25519,
  PRIVATE_KEY_MESSAGE,
  SAMPLE_SECRET,
  SAMPLE_TOKEN,
  VERIFY_INVALID,
  VERIFY_VALID,
  WARN_ALG_NONE,
  WARN_CONFUSION,
  WARN_NO_EXP,
  WARN_PADDING,
  WARN_PII,
  analyzeJwt,
  decodeJwt as decodeFromJwt,
  expiredAgo,
  expiryNote,
  normalizeToken,
  parseJstInput,
  parsePublicKey,
  parseSharedKey,
  pkcs1ToSpki,
  toJstInput,
  verifyJwt,
  type JwsAnalysis,
  type VerifyKeys,
} from '@/lib/jwt';
import { decodeJwt as decodeFromBase64 } from '@/lib/base64';

/**
 * JWT デコード・検証のテスト。
 *
 * 仕様: docs/features/jwt-decode.md「確かめること（テスト）」
 */

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
const b64url = (s: string | Uint8Array) => Buffer.from(s).toString('base64url');
const enc = (o: object) => b64url(JSON.stringify(o));

function jws(input: string): JwsAnalysis {
  const r = analyzeJwt(input);
  if (r.kind !== 'jws') throw new Error(`jws ではない: ${r.kind}`);
  return r;
}

const keys = (k: Partial<VerifyKeys>): VerifyKeys => ({ secret: '', secretIsBase64url: false, publicKey: '', ...k });

/**
 * 署名の中ほどの 1 文字を変える（1 文字だけ違うトークン）。
 * 最後の文字は使わない端数のビットしか持たないことがあり、変えても同じバイト列になるため
 */
function tamper(token: string): string {
  const i = token.length - 6;
  return token.slice(0, i) + (token[i] === 'A' ? 'B' : 'A') + token.slice(i + 1);
}

function toPem(der: ArrayBuffer, label = 'PUBLIC KEY'): string {
  const body = Buffer.from(der).toString('base64').replace(/(.{64})/g, '$1\n');
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----`;
}

async function signed(alg: string, header: object, payload: object, key: CryptoKey, params: AlgorithmIdentifier | RsaPssParams | EcdsaParams) {
  const h = enc({ alg, ...header });
  const p = enc(payload);
  const sig = await subtle.sign(params, key, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
}

// ---------------------------------------------------------------------------
// RFC のテストベクタ
// ---------------------------------------------------------------------------

/** RFC 7515 付録 A.1（HS256） */
const RFC7515_A1 =
  'eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC7515_A1_JWK = '{"kty":"oct","k":"AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow"}';

/** RFC 8037 付録 A.1・A.2・A.4（Ed25519） */
const RFC8037_PUBLIC = '{"kty":"OKP","crv":"Ed25519","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"}';
const RFC8037_PRIVATE =
  '{"kty":"OKP","crv":"Ed25519","d":"nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A","x":"11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"}';
const RFC8037_A4 =
  'eyJhbGciOiJFZERTQSJ9.RXhhbXBsZSBvZiBFZDI1NTE5IHNpZ25pbmc.hgyY0il_MGCjP0JzlnLWG1PPOt7-09PGcvMg3AIbQR6dWbhijcNR4ki4iylGjg5BhVsPt9g7sVvpAr_MuM0KAg';

describe('RFC 7515 付録 A.1（HS256）', () => {
  it('解読できる（ヘッダー・ペイロード・署名のバイト数）', () => {
    const r = jws(RFC7515_A1);
    expect(r.alg).toBe('HS256');
    expect(r.payload).toEqual({ iss: 'joe', exp: 1300819380, 'http://example.com/is_root': true });
    expect(r.signatureBytes).toBe(32);
    expect(r.problems).toEqual([]);
  });

  it('付録の JWK（kty: oct）で「署名は正しい」、1 文字変えると「一致しない」', async () => {
    const ok = await verifyJwt(jws(RFC7515_A1), keys({ publicKey: RFC7515_A1_JWK }), subtle);
    expect(ok).toEqual({ status: 'valid', message: VERIFY_VALID });
    const bad = await verifyJwt(jws(tamper(RFC7515_A1)), keys({ publicKey: RFC7515_A1_JWK }), subtle);
    expect(bad).toEqual({ status: 'invalid', message: VERIFY_INVALID });
  });

  it('同じ JWK を共有鍵の欄に貼っても検証できる', async () => {
    const ok = await verifyJwt(jws(RFC7515_A1), keys({ secret: RFC7515_A1_JWK }), subtle);
    expect(ok.status).toBe('valid');
  });

  it('共有鍵の欄で base64url として入れても検証できる', async () => {
    const k = JSON.parse(RFC7515_A1_JWK).k as string;
    expect((await verifyJwt(jws(RFC7515_A1), keys({ secret: k, secretIsBase64url: true }), subtle)).status).toBe('valid');
    // 文字列のまま読むと別の鍵になる
    expect((await verifyJwt(jws(RFC7515_A1), keys({ secret: k }), subtle)).status).toBe('invalid');
  });
});

describe('RFC 8037 付録 A（Ed25519）', () => {
  it('公開鍵の JWK で正、1 文字変えると誤', async () => {
    expect(await verifyJwt(jws(RFC8037_A4), keys({ publicKey: RFC8037_PUBLIC }), subtle)).toEqual({ status: 'valid', message: VERIFY_VALID });
    expect((await verifyJwt(jws(tamper(RFC8037_A4)), keys({ publicKey: RFC8037_PUBLIC }), subtle)).status).toBe('invalid');
  });

  it('ペイロードが JSON でなくても、その部分だけ「読めません」と出して署名は検証する', () => {
    const r = jws(RFC8037_A4);
    expect(r.payloadJson).toBeNull();
    expect(r.problems).toContain('ペイロードが JSON として読めません');
    expect(r.headerJson).not.toBeNull();
  });

  it('alg: Ed25519（RFC 9864 の名前）でも検証する', async () => {
    const pk = await subtle.importKey('jwk', JSON.parse(RFC8037_PRIVATE), { name: 'Ed25519' }, false, ['sign']);
    const t = await signed('Ed25519', {}, { sub: '1', exp: 2000000000 }, pk, { name: 'Ed25519' });
    expect((await verifyJwt(jws(t), keys({ publicKey: RFC8037_PUBLIC }), subtle)).status).toBe('valid');
  });

  it('importKey が Ed25519 を受け付けない環境（モック）では「このブラウザでは検証できません」', async () => {
    const mock = {
      importKey: async (...args: unknown[]) => {
        const alg = args[2] as { name: string };
        if (alg.name === 'Ed25519') throw new DOMException('not supported', 'NotSupportedError');
        return subtle.importKey(...(args as Parameters<SubtleCrypto['importKey']>));
      },
      verify: subtle.verify.bind(subtle),
    } as unknown as SubtleCrypto;
    expect(await verifyJwt(jws(RFC8037_A4), keys({ publicKey: RFC8037_PUBLIC }), mock)).toEqual({ status: 'no-ed25519', message: NO_ED25519 });
  });
});

// ---------------------------------------------------------------------------
// テストの中で鍵を作って署名する（RS・PS・ES）
// ---------------------------------------------------------------------------

describe('RS256・PS256・ES256（テストの中で作った鍵）', () => {
  const payload = { sub: 'test', exp: 2000000000 };

  it('RS256：PEM の公開鍵で正・誤', async () => {
    const kp = await subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    );
    const t = await signed('RS256', { typ: 'JWT' }, payload, kp.privateKey, { name: 'RSASSA-PKCS1-v1_5' });
    const pem = toPem(await subtle.exportKey('spki', kp.publicKey));
    expect(parsePublicKey(pem)).toMatchObject({ kind: 'spki', keyType: 'RSA' });
    expect((await verifyJwt(jws(t), keys({ publicKey: pem }), subtle)).status).toBe('valid');
    expect((await verifyJwt(jws(tamper(t)), keys({ publicKey: pem }), subtle)).status).toBe('invalid');
    // JWK の公開鍵でも（alg・use・key_ops・kid が付いていても）
    const jwk = { ...(await subtle.exportKey('jwk', kp.publicKey)), alg: 'RS256', use: 'sig', kid: 'k1' };
    delete (jwk as { d?: string }).d;
    expect((await verifyJwt(jws(t), keys({ publicKey: JSON.stringify(jwk) }), subtle)).status).toBe('valid');
  });

  it('RS256：BEGIN RSA PUBLIC KEY（PKCS#1）も SPKI に包んで読む', async () => {
    const kp = await subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    );
    const t = await signed('RS256', {}, payload, kp.privateKey, { name: 'RSASSA-PKCS1-v1_5' });
    const spki = new Uint8Array(await subtle.exportKey('spki', kp.publicKey));
    // SPKI の BIT STRING の中身（先頭の 0x00 の後ろ）が PKCS#1
    const node = await import('node:crypto');
    const pkcs1 = node.createPublicKey({ key: Buffer.from(spki), format: 'der', type: 'spki' }).export({ format: 'der', type: 'pkcs1' });
    expect(Buffer.from(pkcs1ToSpki(new Uint8Array(pkcs1)))).toEqual(Buffer.from(spki));
    const pem = toPem(new Uint8Array(pkcs1).buffer, 'RSA PUBLIC KEY');
    expect((await verifyJwt(jws(t), keys({ publicKey: pem }), subtle)).status).toBe('valid');
  });

  it('PS256：RSA-PSS（salt はハッシュ長）で正・誤', async () => {
    const kp = await subtle.generateKey(
      { name: 'RSA-PSS', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    );
    const t = await signed('PS256', {}, payload, kp.privateKey, { name: 'RSA-PSS', saltLength: 32 });
    const jwk = JSON.stringify(await subtle.exportKey('jwk', kp.publicKey));
    expect((await verifyJwt(jws(t), keys({ publicKey: jwk }), subtle)).status).toBe('valid');
    expect((await verifyJwt(jws(tamper(t)), keys({ publicKey: jwk }), subtle)).status).toBe('invalid');
  });

  it('ES256：PEM・JWK の公開鍵で正・誤（署名は R‖S の 64 バイト）', async () => {
    const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const t = await signed('ES256', {}, payload, kp.privateKey, { name: 'ECDSA', hash: 'SHA-256' });
    expect(jws(t).signatureBytes).toBe(64);
    const pem = toPem(await subtle.exportKey('spki', kp.publicKey));
    expect(parsePublicKey(pem)).toMatchObject({ kind: 'spki', keyType: 'EC', crv: 'P-256' });
    expect((await verifyJwt(jws(t), keys({ publicKey: pem }), subtle)).status).toBe('valid');
    expect((await verifyJwt(jws(tamper(t)), keys({ publicKey: pem }), subtle)).status).toBe('invalid');
    const jwk = JSON.stringify(await subtle.exportKey('jwk', kp.publicKey));
    expect((await verifyJwt(jws(t), keys({ publicKey: jwk }), subtle)).status).toBe('valid');
  });

  it('ES384 のトークンに P-256 の鍵 → 曲線が合わない', async () => {
    const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const t = await signed('ES384', {}, payload, kp.privateKey, { name: 'ECDSA', hash: 'SHA-384' });
    const pem = toPem(await subtle.exportKey('spki', kp.publicKey));
    const r = await verifyJwt(jws(t), keys({ publicKey: pem }), subtle);
    expect(r.status).toBe('mismatch');
    expect(r.message).toContain('P-384');
  });

  it('RS256 のトークンに共有鍵だけ → 公開鍵で検証する旨', async () => {
    const t = `${enc({ alg: 'RS256' })}.${enc(payload)}.c2ln`;
    const r = await verifyJwt(jws(t), keys({ secret: 'abc' }), subtle);
    expect(r.status).toBe('mismatch');
    expect(r.message).toContain('RSA の公開鍵');
  });
});

// ---------------------------------------------------------------------------
// 秘密鍵・証明書・取り違え
// ---------------------------------------------------------------------------

describe('秘密鍵・証明書は読まない', () => {
  const t = jws(RFC8037_A4);

  it('秘密の JWK（d 付き）は RSA・EC・OKP とも検証せずに案内', async () => {
    const rsa = JSON.stringify({ kty: 'RSA', n: 'AQAB', e: 'AQAB', d: 'AQAB' });
    const ec = JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'AA', y: 'AA', d: 'AA' });
    for (const k of [rsa, ec, RFC8037_PRIVATE]) {
      expect(parsePublicKey(k)).toEqual({ kind: 'private' });
      expect(await verifyJwt(t, keys({ publicKey: k }), subtle)).toEqual({ status: 'private', message: PRIVATE_KEY_MESSAGE });
    }
  });

  it('PRIVATE KEY の PEM（公開鍵の欄・共有鍵の欄のどちらでも）は検証せずに案内', async () => {
    for (const label of ['PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'ENCRYPTED PRIVATE KEY', 'OPENSSH PRIVATE KEY']) {
      const pem = `-----BEGIN ${label}-----\nMIIB\n-----END ${label}-----`;
      expect((await verifyJwt(t, keys({ publicKey: pem }), subtle)).status).toBe('private');
      expect((await verifyJwt(jws(RFC7515_A1), keys({ secret: pem }), subtle)).status).toBe('private');
    }
  });

  it('CERTIFICATE の PEM は取り出し方の案内', async () => {
    const pem = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
    expect(await verifyJwt(t, keys({ publicKey: pem }), subtle)).toEqual({ status: 'certificate', message: CERTIFICATE_MESSAGE });
    expect(CERTIFICATE_MESSAGE).toContain('openssl x509 -pubkey -noout');
  });

  it('HS256 のトークンに公開鍵 → アルゴリズムの取り違え（RFC 8725 3.1）の警告で、検証しない', async () => {
    const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pem = toPem(await subtle.exportKey('spki', kp.publicKey));
    const r = await verifyJwt(jws(RFC7515_A1), keys({ publicKey: pem }), subtle);
    expect(r).toEqual({ status: 'mismatch', message: WARN_CONFUSION });
    expect(WARN_CONFUSION).toContain('RFC 8725 3.1');
  });

  it('鍵を入れていなければ no-key（何も出さない）', async () => {
    expect((await verifyJwt(t, keys({}), subtle)).status).toBe('no-key');
  });

  it('知らない alg・alg: none は検証できない', async () => {
    const odd = jws(`${enc({ alg: 'HS1' })}.${enc({})}.c2ln`);
    expect((await verifyJwt(odd, keys({ secret: 'x' }), subtle)).message).toBe('この alg（HS1）は検証できません');
    const none = jws(`${enc({ alg: 'none' })}.${enc({})}.`);
    expect((await verifyJwt(none, keys({ secret: 'x' }), subtle)).status).toBe('unsupported');
  });

  it('JWK Set・読めない PEM はその旨を返す', () => {
    expect(parsePublicKey('{"keys":[]}')).toMatchObject({ kind: 'error' });
    expect(parsePublicKey('abc')).toMatchObject({ kind: 'error' });
    expect(parseSharedKey('!!', true)).toMatchObject({ kind: 'error' });
    expect(parseSharedKey('', false)).toEqual({ kind: 'empty' });
  });
});

// ---------------------------------------------------------------------------
// トークンの形
// ---------------------------------------------------------------------------

describe('トークンの形', () => {
  it('Bearer 付き・改行入り・前後空白を受ける', () => {
    const split = `${RFC7515_A1.slice(0, 30)}\n${RFC7515_A1.slice(30, 90)}\r\n${RFC7515_A1.slice(90)}`;
    for (const input of [`Bearer ${RFC7515_A1}`, `  ${RFC7515_A1}\n`, split, `Authorization: Bearer ${RFC7515_A1}`]) {
      expect(normalizeToken(input)).toBe(RFC7515_A1);
      expect(jws(input).alg).toBe('HS256');
    }
  });

  it('2 つ・4 つに分かれたものは理由つきで拒否、5 つは JWE', () => {
    expect(analyzeJwt('aaa.bbb')).toEqual({ kind: 'error', message: 'JWT は「.」で区切った 3 つの部分でできています（いま 2 つ）' });
    expect(analyzeJwt('a.b.c.d')).toEqual({ kind: 'error', message: 'JWT は「.」で区切った 3 つの部分でできています（いま 4 つ）' });
    const jwe = analyzeJwt(`${enc({ alg: 'RSA-OAEP', enc: 'A256GCM' })}.aaa.bbb.ccc.ddd`);
    expect(jwe.kind).toBe('jwe');
    if (jwe.kind === 'jwe') {
      expect(jwe.message).toBe(JWE_NOTE);
      expect(JSON.parse(jwe.headerJson!)).toEqual({ alg: 'RSA-OAEP', enc: 'A256GCM' });
    }
    expect(analyzeJwt('   ')).toEqual({ kind: 'empty' });
  });

  it('壊れた部分だけ「読めません」と出し、他の部分は出す', () => {
    const r = jws(`${enc({ alg: 'HS256' })}.${b64url('not json')}.c2ln`);
    expect(r.headerJson).not.toBeNull();
    expect(r.payloadJson).toBeNull();
    expect(r.problems).toEqual(['ペイロードが JSON として読めません']);
  });

  it('登録済みクレームとヘッダーに 1 行の説明', () => {
    const r = jws(RFC7515_A1);
    expect(r.claimNotes.map((c) => c.name)).toEqual(['iss', 'exp']);
    expect(r.headerNotes.map((c) => c.name)).toEqual(['alg', 'typ']);
  });
});

// ---------------------------------------------------------------------------
// 警告
// ---------------------------------------------------------------------------

describe('警告', () => {
  it('alg: none', () => {
    expect(jws(`${enc({ alg: 'none' })}.${enc({ exp: 1 })}.`).warnings).toContain(WARN_ALG_NONE);
    expect(jws(RFC7515_A1).warnings).not.toContain(WARN_ALG_NONE);
  });

  it('exp が無い', () => {
    expect(jws(`${enc({ alg: 'HS256' })}.${enc({ sub: '1' })}.c2ln`).warnings).toContain(WARN_NO_EXP);
    expect(jws(RFC7515_A1).warnings).not.toContain(WARN_NO_EXP);
  });

  it('メールアドレス・電話番号らしき値', () => {
    const mail = jws(`${enc({ alg: 'HS256' })}.${enc({ exp: 1, email: 'taro@example.com' })}.c2ln`);
    expect(mail.warnings).toContain(WARN_PII);
    const tel = jws(`${enc({ alg: 'HS256' })}.${enc({ exp: 1, profile: { tel: '090-1234-5678' } })}.c2ln`);
    expect(tel.warnings).toContain(WARN_PII);
    const plain = jws(`${enc({ alg: 'HS256' })}.${enc({ exp: 1, sub: '1234567890', iat: 1516239022 })}.c2ln`);
    expect(plain.warnings).not.toContain(WARN_PII);
    // 0 始まり 11 桁の ID は、電話番号のキー名でなければ警告しない
    const id = jws(`${enc({ alg: 'HS256' })}.${enc({ exp: 1, sub: '01234567890' })}.c2ln`);
    expect(id.warnings).not.toContain(WARN_PII);
    const oidc = jws(`${enc({ alg: 'HS256' })}.${enc({ exp: 1, phone_number: '+81 90 1234 5678' })}.c2ln`);
    expect(oidc.warnings).toContain(WARN_PII);
  });

  it('標準 Base64 の + / = が混ざっていたら警告して読む', () => {
    const h = Buffer.from(JSON.stringify({ alg: 'HS256', n: 'x' })).toString('base64');
    expect(h).toContain('=');
    const r = jws(`${h}.${enc({ exp: 1 })}.c2ln`);
    expect(r.warnings).toContain(WARN_PADDING);
    expect(r.alg).toBe('HS256');
  });
});

// ---------------------------------------------------------------------------
// 時刻
// ---------------------------------------------------------------------------

describe('時刻', () => {
  // 2026-11-30 21:15:00（日本時間）
  const EXP = Date.UTC(2026, 10, 30, 12, 15) / 1000;
  const token = `${enc({ alg: 'HS256' })}.${enc({ iat: EXP - 3600, nbf: EXP - 600, exp: EXP, auth_time: EXP - 7200 })}.c2ln`;

  it('exp・iat・nbf・auth_time を日本時間で並べる', () => {
    const r = analyzeJwt(token, EXP * 1000 - 14 * 60_000) as JwsAnalysis;
    expect(r.times.map((t) => t.claim)).toEqual(['exp', 'iat', 'nbf', 'auth_time']);
    const exp = r.times[0];
    expect(exp.jst).toBe('2026年11月30日（月） 21:15:00');
    expect(exp.status).toBe('あと14分');
    expect(exp.alert).toBe(false);
  });

  it('exp の判定は expiryNote() のまま：1 秒前は「あと1分未満」、ちょうどは「期限切れ」', () => {
    expect(expiryNote(EXP, EXP * 1000 - 1000)).toBe('あと1分未満');
    expect(expiryNote(EXP, EXP * 1000)).toBe('期限切れ');
    const r = analyzeJwt(token, EXP * 1000) as JwsAnalysis;
    expect(r.times[0].status).toBe('期限切れ（1分以内）');
    expect(r.times[0].alert).toBe(true);
  });

  it('expiredAgo()：3 時間後に「3時間前」、期限前は null', () => {
    expect(expiredAgo(EXP, EXP * 1000 + 3 * 3600_000)).toBe('3時間前');
    expect(expiredAgo(EXP, EXP * 1000 + 25 * 60_000)).toBe('25分前');
    expect(expiredAgo(EXP, EXP * 1000 + 3 * 86_400_000)).toBe('3日前');
    expect(expiredAgo(EXP, EXP * 1000 - 1)).toBeNull();
    const r = analyzeJwt(token, EXP * 1000 + 3 * 3600_000) as JwsAnalysis;
    expect(r.times[0].status).toBe('期限切れ（3時間前）');
  });

  it('nbf より前は「まだ使えない（あと5分）」、ちょうどからは「使える」', () => {
    const nbf = EXP - 600;
    const before = analyzeJwt(token, (nbf - 5 * 60 - 30) * 1000) as JwsAnalysis;
    const row = before.times.find((t) => t.claim === 'nbf')!;
    expect(row.status).toBe('まだ使えない（あと5分）');
    expect(row.alert).toBe(true);
    const at = analyzeJwt(token, nbf * 1000) as JwsAnalysis;
    expect(at.times.find((t) => t.claim === 'nbf')!.status).toBe('使える');
  });

  it('基準の時刻が無ければ判定しない', () => {
    const r = analyzeJwt(token) as JwsAnalysis;
    expect(r.times.every((t) => t.status === null)).toBe(true);
  });

  it('13 桁の exp にミリ秒の注記', () => {
    const r = jws(`${enc({ alg: 'HS256' })}.${enc({ exp: EXP * 1000 })}.c2ln`);
    expect(r.times[0].msNote).toBe(MS_NOTE);
    expect(jws(token).times[0].msNote).toBeNull();
  });

  it('基準の時刻は日本時間で入れる（datetime-local）', () => {
    expect(parseJstInput('2026-11-30T21:15')).toBe(EXP * 1000);
    expect(parseJstInput('2026-11-30T21:15:30')).toBe(EXP * 1000 + 30_000);
    expect(parseJstInput('')).toBeNull();
    expect(toJstInput(EXP * 1000)).toBe('2026-11-30T21:15:00');
  });

  it('時計のずれの注記は「判定は変えない」1 行', () => {
    expect(CLOCK_SKEW_NOTE).toContain('猶予');
  });
});

// ---------------------------------------------------------------------------
// サンプル
// ---------------------------------------------------------------------------

describe('サンプル（自前の HS256・鍵 hasokon-sample）', () => {
  it('鍵 hasokon-sample で「署名は正しい」', async () => {
    const r = jws(SAMPLE_TOKEN);
    expect(r.alg).toBe('HS256');
    expect(r.warnings).toEqual([]);
    expect((await verifyJwt(r, keys({ secret: SAMPLE_SECRET }), subtle)).status).toBe('valid');
    expect((await verifyJwt(r, keys({ secret: 'wrong' }), subtle)).status).toBe('invalid');
  });
});

// ---------------------------------------------------------------------------
// Base64 ツールとの一本化
// ---------------------------------------------------------------------------

describe('Base64 ツールとの一本化', () => {
  it('base64.ts の decodeJwt は jwt.ts のものと同じ（実装を 1 つにする）', () => {
    expect(decodeFromBase64).toBe(decodeFromJwt);
  });

  it('base64.ts に JWT の解読の実装が残っていない', () => {
    const src = readFileSync(fileURLToPath(new URL('../lib/base64.ts', import.meta.url)), 'utf8');
    expect(src).not.toMatch(/function (decodeJwt|expiryNote|partToJson)\b/);
  });
});

// ---------------------------------------------------------------------------
// トークンを外に出さない（いちばん大事）
// ---------------------------------------------------------------------------

describe('トークンを外に出さない', () => {
  const dir = fileURLToPath(new URL('../app/jwt/', import.meta.url));
  const sources = readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => ({ name: f, src: readFileSync(join(dir, f), 'utf8') }));
  const lib = readFileSync(fileURLToPath(new URL('../lib/jwt.ts', import.meta.url)), 'utf8');

  it.each(['fetch(', 'sendBeacon', 'localStorage', 'sessionStorage', 'indexedDB', 'XMLHttpRequest', 'history.pushState', 'history.replaceState', 'location.hash', 'new Image('])(
    'app/jwt/ と lib/jwt.ts に %s が無い',
    (word) => {
      for (const { name, src } of [...sources, { name: 'lib/jwt.ts', src: lib }]) {
        expect(src.includes(word), `${name} に ${word}`).toBe(false);
      }
    },
  );

  it('tool_use は初回の解読で 1 回だけ。引数は直書きの文字列（トークン・alg を送らない）', () => {
    const calls = sources.flatMap(({ src }) => [...src.matchAll(/trackToolUse\(([^)]*)\)/g)].map((m) => m[1].trim()));
    expect(calls).toEqual(["'jwt', 'decode'"]);
  });

  it('入力欄はすべて autocomplete="off"・spellcheck={false}・autoCapitalize="off"', () => {
    const calc = sources.find((s) => s.name === 'Calculator.tsx')!.src;
    const fields = [...calc.matchAll(/<(textarea|input)\b[\s\S]*?\/?>/g)]
      .map((m) => m[0])
      .filter((tag) => !/type="(checkbox|datetime-local)"/.test(tag));
    expect(fields.length).toBeGreaterThanOrEqual(3);
    for (const tag of fields) {
      // 共有鍵の password 欄だけは new-password（"off" はパスワードマネージャーに無視されやすい）
      expect(tag).toContain(tag.includes('id="jwt-secret"') ? 'autoComplete="new-password"' : 'autoComplete="off"');
      expect(tag).toContain('spellCheck={false}');
      expect(tag).toContain('autoCapitalize="off"');
    }
  });

  it('共有鍵の欄は伏せ字（type="password"）で「表示する」の切り替えがある', () => {
    const calc = sources.find((s) => s.name === 'Calculator.tsx')!.src;
    const secret = calc.match(/<input\b[^>]*id="jwt-secret"[\s\S]*?\/>/)![0];
    expect(secret).toMatch(/type=\{showSecret \? 'text' : 'password'\}/);
    expect(calc).toContain('表示する');
    expect(calc).toContain('鍵を消す');
  });

  it('検証の結果が出ていないとき（未検証・鍵なし・秘密鍵／証明書で止めた）は「署名は検証していません」を必ず出す', () => {
    const calc = sources.find((s) => s.name === 'Calculator.tsx')!.src;
    expect(calc).toContain("{(!verify || verify.status === 'no-key' || keyBlocked) && (");
    expect(calc).toContain('{JWT_SIGNATURE_NOTE}');
  });
});
