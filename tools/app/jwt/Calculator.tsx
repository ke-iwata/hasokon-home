'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  CLOCK_SKEW_NOTE,
  JWT_SIGNATURE_NOTE,
  SAMPLE_SECRET,
  SAMPLE_TOKEN,
  SHARED_KEY_CAUTION,
  analyzeJwt,
  parseJstInput,
  toJstInput,
  verifyJwt,
  type JwsAnalysis,
  type VerifyResult,
} from '@/lib/jwt';

/**
 * JWT デコード・検証の画面。ロジックは lib/jwt.ts。
 *
 * - **トークン・鍵はこのコンポーネントの state にだけある。** 送信しない・URL（クエリもハッシュも）に入れない・
 *   ブラウザの保存領域に入れない。タブを閉じたら消える（tests/jwt.test.ts がソースを見張る）
 * - tool_use は初回の解読で 1 回だけ。値（トークン・alg）は送らない
 * - 入力欄はすべて autocomplete・spellcheck・autocapitalize を切る（綴りチェックで外部に送る実装があるため）
 *
 * 仕様: docs/features/jwt-decode.md
 */

/** iOS Safari は 16px 未満の入力欄で拡大するので 16px */
const FONT_SIZE = 16;

const mono: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

const buttonStyle = (active = false): React.CSSProperties => ({
  minHeight: 44,
  padding: '8px 14px',
  borderRadius: 8,
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 600,
  cursor: 'pointer',
});

const rowStyle: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' };

/** 整形した JSON はブロックの中だけで横スクロール（ページは動かさない） */
const jsonBox: React.CSSProperties = {
  ...mono,
  margin: 0,
  padding: 12,
  borderRadius: 8,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  whiteSpace: 'pre',
  maxHeight: '24em',
  overflow: 'auto',
  fontSize: 'var(--fs-sm)',
};

/**
 * 3 つの部分の色。どれもサイトの文字色の変数で、明・暗どちらの背景でも 4.5:1 以上
 * （色だけに頼らず、区切りの前にラベルも付ける）
 */
const PART_COLORS = ['var(--danger-fg)', 'var(--cat-pick)', 'var(--info-fg)'] as const;
const PART_LABELS = ['ヘッダー', 'ペイロード', '署名'] as const;

const tag: React.CSSProperties = {
  display: 'inline-block',
  fontSize: 'var(--fs-xs)',
  fontFamily: 'inherit',
  border: '1px solid currentColor',
  borderRadius: 4,
  padding: '0 4px',
  margin: '0 4px',
  verticalAlign: 'middle',
  lineHeight: 1.4,
};

function ColoredToken({ parts }: { parts: readonly string[] }) {
  return (
    <p style={{ ...mono, wordBreak: 'break-all', overflowWrap: 'anywhere', margin: '8px 0', fontSize: 'var(--fs-sm)' }}>
      {parts.map((p, i) => (
        <span key={i} style={{ color: PART_COLORS[i] }}>
          {i > 0 && <strong style={{ color: 'var(--text)' }}>.</strong>}
          <span style={tag}>{PART_LABELS[i]}</span>
          {p || <span className="hint">（空）</span>}
        </span>
      ))}
    </p>
  );
}

/** キーと値を縦に 2 段で積む（スマホで横スクロールさせない） */
function KV({ rows }: { rows: { k: React.ReactNode; v: React.ReactNode }[] }) {
  return (
    <dl style={{ margin: 0, display: 'grid', gap: 6 }}>
      {rows.map((r, i) => (
        <div key={i} className="panel" style={{ margin: 0 }}>
          <dt className="hint" style={{ margin: 0 }}>{r.k}</dt>
          <dd style={{ margin: 0, fontWeight: 600, overflowWrap: 'anywhere' }}>{r.v}</dd>
        </div>
      ))}
    </dl>
  );
}

function JsonBlock({ title, value, id, copied, onCopy }: {
  title: string;
  value: string;
  id: string;
  copied: string | null;
  onCopy: (value: string, id: string) => void;
}) {
  return (
    <div style={{ margin: '12px 0' }}>
      <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
        <strong>{title}</strong>
        <button type="button" onClick={() => onCopy(value, id)} style={buttonStyle()} aria-label={`${title}をコピー`}>
          {copied === id ? 'コピーしました' : 'コピー'}
        </button>
      </div>
      <pre style={jsonBox} tabIndex={0}>{value}</pre>
    </div>
  );
}

const VERIFY_COLORS: Partial<Record<VerifyResult['status'], React.CSSProperties>> = {
  valid: { background: 'var(--ok-soft)', borderLeft: '4px solid var(--ok-fg)' },
  invalid: { background: 'var(--danger-soft)', borderLeft: '4px solid var(--danger-fg)' },
};

export default function Calculator() {
  const [input, setInput] = useState('');
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [secretB64, setSecretB64] = useState(false);
  const [publicKey, setPublicKey] = useState('');
  const [keysOpen, setKeysOpen] = useState(false);
  const [verifyOn, setVerifyOn] = useState(false);
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  /** 基準の時刻。'' なら「いま」。マウント後にだけ時計を読む（ビルド時刻を焼かない） */
  const [baseInput, setBaseInput] = useState('');
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const baseMs = baseInput ? parseJstInput(baseInput) : nowMs;

  const analysis = useMemo(() => analyzeJwt(input, baseMs), [input, baseMs]);
  const jws: JwsAnalysis | null = analysis.kind === 'jws' ? analysis : null;

  // tool_use は初回の解読で 1 回だけ。値は送らない
  const tracked = useRef(false);
  useEffect(() => {
    if (tracked.current || (analysis.kind !== 'jws' && analysis.kind !== 'jwe')) return;
    tracked.current = true;
    trackToolUse('jwt', 'decode');
  }, [analysis.kind]);

  // 「署名を検証する」を押した後は、トークン・鍵を変えるたびに検証し直す
  const parts = jws?.parts.join('.') ?? '';
  const alg = jws?.alg ?? null;
  useEffect(() => {
    if (!verifyOn || !jws) {
      setVerify(null);
      return;
    }
    let cancelled = false;
    void verifyJwt({ parts: jws.parts, alg }, { secret, secretIsBase64url: secretB64, publicKey }).then((r) => {
      if (!cancelled) setVerify(r);
    });
    return () => {
      cancelled = true;
    };
    // jws.parts は parts（文字列）で見る。毎回作り直される配列で再実行しないため
  }, [verifyOn, parts, alg, secret, secretB64, publicKey]);

  const clearKeys = () => {
    setSecret('');
    setPublicKey('');
    setShowSecret(false);
    setVerify(null);
  };

  const onCopy = async (value: string, id: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // クリップボードが使えない環境では何もしない（結果を手で選んでコピーできる）
    }
  };

  const fillSample = () => {
    setInput(SAMPLE_TOKEN);
    setSecret(SAMPLE_SECRET);
    setSecretB64(false);
    setPublicKey('');
    setKeysOpen(true);
    setVerifyOn(true);
  };

  const keyBlocked = verify?.status === 'private' || verify?.status === 'certificate';

  return (
    <div className="card">
      <p className="hint" style={{ marginTop: 0 }}>
        <strong>このページは JWT・鍵を送信も保存もしません（ブラウザの中だけで解読します）。</strong>
      </p>

      <div className="field">
        <label htmlFor="jwt-input">JWT（eyJ… で始まる、「.」で区切った文字列）</label>
        <textarea
          id="jwt-input"
          rows={5}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOi…"
          style={{ ...mono, fontSize: FONT_SIZE, width: '100%', wordBreak: 'break-all' }}
        />
        <p className="hint">前後の空白・改行・「Bearer 」は外して読みます。</p>
      </div>

      <div style={rowStyle}>
        <button type="button" style={buttonStyle(true)} onClick={fillSample}>
          サンプルを入れる
        </button>
        {input && (
          <button type="button" style={buttonStyle()} onClick={() => setInput('')}>
            トークンを消す
          </button>
        )}
      </div>

      <details open={keysOpen} onToggle={(e) => setKeysOpen((e.target as HTMLDetailsElement).open)} style={{ margin: '12px 0' }}>
        <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 600 }}>
          鍵を入れて署名を検証する（入れたときだけ）
        </summary>
        <div className="note" role="note" style={{ marginTop: 8 }}>
          {SHARED_KEY_CAUTION}
        </div>

        <div className="field">
          <label htmlFor="jwt-secret">共有鍵（HS256・HS384・HS512）</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              id="jwt-secret"
              type={showSecret ? 'text' : 'password'}
              // password 欄では "off" が無視されやすく、パスワードマネージャーが保存を提案するので new-password
              autoComplete="new-password"
              spellCheck={false}
              autoCapitalize="off"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              style={{ ...mono, fontSize: FONT_SIZE, flex: 1, minWidth: 0 }}
            />
            <button type="button" style={{ ...buttonStyle(showSecret), flexShrink: 0 }} aria-pressed={showSecret} onClick={() => setShowSecret((v) => !v)}>
              {showSecret ? '隠す' : '表示する'}
            </button>
          </div>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', minHeight: 44, fontWeight: 400 }}>
            <input type="checkbox" checked={secretB64} onChange={(e) => setSecretB64(e.target.checked)} />
            base64url で入れる（{'{"kty":"oct","k":"…"}'} の JWK もそのまま貼れます）
          </label>
        </div>

        <div className="field">
          <label htmlFor="jwt-public">公開鍵（RS・PS・ES・EdDSA。PEM の -----BEGIN PUBLIC KEY----- か JWK）</label>
          <textarea
            id="jwt-public"
            rows={4}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            value={publicKey}
            onChange={(e) => setPublicKey(e.target.value)}
            placeholder={'-----BEGIN PUBLIC KEY-----\n…\n-----END PUBLIC KEY-----'}
            style={{ ...mono, fontSize: FONT_SIZE, width: '100%', wordBreak: 'break-all' }}
          />
        </div>

        <div style={rowStyle}>
          <button type="button" style={buttonStyle(true)} onClick={() => setVerifyOn(true)} disabled={!jws}>
            署名を検証する
          </button>
          <button type="button" style={buttonStyle()} onClick={clearKeys}>
            鍵を消す
          </button>
        </div>
        {keyBlocked && (
          <div className="note" role="alert">
            <strong>{verify!.message}</strong>
            <div style={{ marginTop: 8 }}>
              <button type="button" style={buttonStyle(true)} onClick={clearKeys}>
                鍵を消す
              </button>
            </div>
          </div>
        )}
      </details>

      <div className="field">
        <span id="jwt-base-label" style={{ fontWeight: 600 }}>基準の時刻（exp・nbf の判定に使う）</span>
        <div role="group" aria-labelledby="jwt-base-label" style={rowStyle}>
          <button type="button" style={buttonStyle(!baseInput)} aria-pressed={!baseInput} onClick={() => setBaseInput('')}>
            いま
          </button>
          <button
            type="button"
            style={buttonStyle(!!baseInput)}
            aria-pressed={!!baseInput}
            onClick={() => setBaseInput(toJstInput(nowMs ?? 0))}
            disabled={nowMs === null}
          >
            日時を指定する
          </button>
          {baseInput && (
            <input
              type="datetime-local"
              step={1}
              aria-label="基準の時刻（日本時間）"
              value={baseInput}
              onChange={(e) => setBaseInput(e.target.value)}
              style={{ fontSize: FONT_SIZE }}
            />
          )}
        </div>
        {baseInput && <p className="hint">日本時間で入れてください。</p>}
      </div>

      {analysis.kind === 'error' && (
        <div className="note" role="alert">
          {analysis.message}
        </div>
      )}

      {analysis.kind === 'jwe' && (
        <>
          <div className="note" role="note">
            {analysis.message}
          </div>
          {analysis.problems.map((p) => (
            <div key={p} className="note">{p}</div>
          ))}
          {analysis.headerJson && <JsonBlock title="ヘッダー" value={analysis.headerJson} id="jwe-header" copied={copied} onCopy={onCopy} />}
        </>
      )}

      {jws && (
        <div aria-live="polite">
          <ColoredToken parts={jws.parts} />

          {verify && !keyBlocked && verify.status !== 'no-key' && (
            <div className="note" role="status" style={VERIFY_COLORS[verify.status]}>
              <strong>{verify.message}</strong>
              {verify.status === 'valid' && '（入れた鍵で署名を確かめました。期限や受け手（aud）は別に確かめてください）'}
              {verify.status === 'invalid' && '（トークンが書き換えられたか、鍵が違います）'}
            </div>
          )}
          {/* 検証の結果が出ていないあいだは必ず出す（未検証・鍵なし・秘密鍵や証明書で止めたときも。Base64 のころからの約束） */}
          {(!verify || verify.status === 'no-key' || keyBlocked) && (
            <p className="hint">
              <strong>{JWT_SIGNATURE_NOTE}</strong>。
              {keyBlocked && verify && <>（{verify.message}）</>}
            </p>
          )}

          {jws.warnings.map((w) => (
            <div key={w} className="note" role="note">
              {w}
            </div>
          ))}
          {jws.problems.map((p) => (
            <div key={p} className="note">{p}</div>
          ))}

          {jws.times.length > 0 && (
            <>
              <KV
                rows={jws.times.map((t) => ({
                  k: t.label,
                  v: (
                    <>
                      {t.jst ? `${t.jst}（日本時間）` : '日付に直せません'}
                      {t.status && (
                        <>
                          {' — '}
                          <span style={t.alert ? { color: 'var(--danger-fg)' } : undefined}>{t.status}</span>
                        </>
                      )}
                      <br />
                      <span className="hint" style={mono}>UNIX {t.seconds}</span>
                      {t.msNote && (
                        <>
                          <br />
                          <span className="hint">{t.msNote}</span>
                        </>
                      )}
                    </>
                  ),
                }))}
              />
              <p className="hint">{CLOCK_SKEW_NOTE}。</p>
            </>
          )}

          {jws.headerJson && <JsonBlock title={`ヘッダー${jws.alg ? `（alg: ${jws.alg}）` : ''}`} value={jws.headerJson} id="jwt-header" copied={copied} onCopy={onCopy} />}
          {jws.headerNotes.length > 0 && (
            <ul className="hint" style={{ marginTop: 0 }}>
              {jws.headerNotes.map((n) => (
                <li key={n.name}>
                  <code>{n.name}</code>：{n.note}
                </li>
              ))}
            </ul>
          )}
          {jws.payloadJson && <JsonBlock title="ペイロード（暗号化されていません）" value={jws.payloadJson} id="jwt-payload" copied={copied} onCopy={onCopy} />}
          {jws.claimNotes.length > 0 && (
            <ul className="hint" style={{ marginTop: 0 }}>
              {jws.claimNotes.map((n) => (
                <li key={n.name}>
                  <code>{n.name}</code>：{n.note}
                </li>
              ))}
            </ul>
          )}

          <div style={{ margin: '12px 0' }}>
            <strong>署名</strong>
            {jws.signatureBytes !== null && <span className="hint">（{jws.signatureBytes} バイト）</span>}
            <p style={{ ...mono, wordBreak: 'break-all', overflowWrap: 'anywhere', margin: '4px 0', color: PART_COLORS[2], fontSize: 'var(--fs-sm)' }}>
              {jws.parts[2] || '（空。署名がありません）'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
