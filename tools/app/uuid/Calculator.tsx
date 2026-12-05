'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  COPY_FORMATS,
  COPY_FORMAT_LABELS,
  DEFAULT_DISPLAY,
  KIND_LABELS,
  KINDS,
  MAX_COUNT,
  NAMESPACES,
  NAMESPACE_LABELS,
  VARIANT_LABELS,
  clampCount,
  copyText,
  createGenerators,
  formatAgo,
  formatJst,
  formatUtc,
  formatValue,
  generate,
  parseMany,
  versionLabel,
  type CopyFormat,
  type DisplayOptions,
  type Kind,
  type NamespaceKey,
  type ParsedId,
} from '@/lib/uuid';

/**
 * UUID 生成・解析の画面。ロジックは lib/uuid.ts。
 *
 * - **生成も解析もブラウザの中だけ。** 入力・結果は送信しない・URL に入れない・保存しない（tests/uuid.test.ts がソースを見張る）
 * - 乱数は `crypto.getRandomValues`。Math の擬似乱数は使わない
 * - tool_use は「作る」「読む」それぞれ初回だけ。値は送らない
 *
 * 仕様: docs/features/uuid-seisei.md
 */

/** iOS Safari は 16px 未満の入力欄で拡大するので 16px */
const FONT_SIZE = 16;

const mono: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

const buttonStyle = (active = false): React.CSSProperties => ({
  minHeight: 44,
  minWidth: 44,
  padding: '8px 14px',
  borderRadius: 8,
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  flexShrink: 0,
});

const rowStyle: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' };

/**
 * ID の等幅の大きさ。36 文字が 375px・390px で 1 行に収まる大きさ（12.5px では 375px で 2 行になった）
 */
const ID_FONT_SIZE = '0.72rem';

/** 320px でも横スクロールさせずに折り返す */
const wrap: React.CSSProperties = { overflowWrap: 'anywhere', wordBreak: 'break-all' };

const randomFill = (b: Uint8Array) => {
  crypto.getRandomValues(b);
};

/** 画面に一度に並べる行数（それ以上はコピーで受け取る） */
const SHOW_LIMIT = 100;

type Tab = 'generate' | 'parse';

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const onCopy = async (value: string, id: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // クリップボードが使えない環境では何もしない（結果を手で選んでコピーできる）
    }
  };
  return { copied, onCopy };
}

function CopyButton({ value, id, label, copied, onCopy }: {
  value: string;
  id: string;
  label: string;
  copied: string | null;
  onCopy: (value: string, id: string) => void;
}) {
  return (
    <button type="button" style={buttonStyle()} onClick={() => onCopy(value, id)} aria-label={`${label}をコピー`}>
      {copied === id ? 'コピーしました' : 'コピー'}
    </button>
  );
}

/** キーと値を縦に積む（スマホで横スクロールさせない） */
function KV({ rows }: { rows: { k: React.ReactNode; v: React.ReactNode }[] }) {
  return (
    <dl style={{ margin: 0, display: 'grid', gap: 6 }}>
      {rows.map((r, i) => (
        <div key={i} className="panel" style={{ margin: 0, padding: 12 }}>
          <dt className="hint" style={{ margin: 0 }}>{r.k}</dt>
          {/* 折り返しは ID の文字列（IdLine）にだけ付ける。日付の数字を途中で折らないため */}
          <dd style={{ margin: 0, fontWeight: 600 }}>{r.v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * ID の文字列とコピーボタン。収まらないときはボタンが値の下に回る（flex-wrap）。
 * 等幅を少し小さくして、375〜390px で 36 文字が 1 行に収まるようにしている（320px では折り返す）
 */
function IdLine({ value, id, label, copied, onCopy }: {
  value: string;
  id: string;
  label: string;
  copied: string | null;
  onCopy: (value: string, id: string) => void;
}) {
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 8px', alignItems: 'center', justifyContent: 'space-between' }}>
      <span style={{ ...mono, ...wrap, fontSize: ID_FONT_SIZE, flex: '1 1 auto', minWidth: 0 }}>{value}</span>
      <CopyButton value={value} id={id} label={label} copied={copied} onCopy={onCopy} />
    </span>
  );
}

function Generate() {
  const [kind, setKind] = useState<Kind>('v4');
  const [countText, setCountText] = useState('1');
  const [display, setDisplay] = useState<DisplayOptions>(DEFAULT_DISPLAY);
  const [nsKey, setNsKey] = useState<NamespaceKey>('dns');
  const [customNs, setCustomNs] = useState('');
  const [name, setName] = useState('');
  const [values, setValues] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<CopyFormat>('lines');
  const { copied, onCopy } = useCopy();
  // v7・ULID は押し直しても単調増加にするため、作り手を使い回す
  const gens = useRef(createGenerators());
  const tracked = useRef(false);

  const nameBased = kind === 'v3' || kind === 'v5';
  const fixed = nameBased || kind === 'nil' || kind === 'max';
  const isUlid = kind === 'ulid';

  const run = () => {
    const n = clampCount(Number(countText));
    // 0・空欄・1,000 超は直した値で作るので、欄の表示もそろえる
    if (!fixed) setCountText(String(n));
    const namespace = nsKey === 'custom' ? customNs : NAMESPACES[nsKey];
    const r = generate(kind, n, () => Date.now(), randomFill, { namespace, name, generators: gens.current });
    if (r.ok) {
      setValues(r.values);
      setError(null);
    } else {
      setValues([]);
      setError(r.reason);
    }
    if (!tracked.current) {
      tracked.current = true;
      trackToolUse('uuid', 'generate');
    }
  };

  // v3・v5 は入力が変わるたびに作り直す（同じ入力なら同じ値）
  useEffect(() => {
    if (nameBased) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, nsKey, customNs, name]);

  const text = useMemo(() => copyText(values, format, display), [values, format, display]);
  const setOpt = (k: keyof DisplayOptions) => (e: React.ChangeEvent<HTMLInputElement>) => setDisplay({ ...display, [k]: e.target.checked });

  return (
    <div>
      <fieldset style={{ border: 0, padding: 0, margin: '8px 0' }}>
        <legend style={{ fontWeight: 600, marginBottom: 4 }}>種類</legend>
        <div style={rowStyle} role="radiogroup">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              style={buttonStyle(kind === k)}
              onClick={() => {
                setKind(k);
                setValues([]);
                setError(null);
              }}
            >
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
      </fieldset>

      {nameBased && (
        <>
          <div className="field">
            <label htmlFor="uuid-ns">名前空間</label>
            <select id="uuid-ns" value={nsKey} onChange={(e) => setNsKey(e.target.value as NamespaceKey)} style={{ fontSize: FONT_SIZE }}>
              {(Object.keys(NAMESPACE_LABELS) as NamespaceKey[]).map((k) => (
                <option key={k} value={k}>
                  {NAMESPACE_LABELS[k]}
                </option>
              ))}
            </select>
            {nsKey === 'custom' && (
              <input
                aria-label="名前空間の UUID"
                value={customNs}
                onChange={(e) => setCustomNs(e.target.value)}
                placeholder="6ba7b810-9dad-11d1-80b4-00c04fd430c8"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                style={{ ...mono, fontSize: FONT_SIZE, width: '100%', marginTop: 8 }}
              />
            )}
          </div>
          <div className="field">
            <label htmlFor="uuid-name">名前</label>
            <input
              id="uuid-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="www.example.com"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="off"
              style={{ ...mono, fontSize: FONT_SIZE, width: '100%' }}
            />
            <p className="hint">同じ名前空間と名前からは、いつ・どこで作っても同じ値になります。</p>
          </div>
        </>
      )}

      {!fixed && (
        <div className="field">
          <label htmlFor="uuid-count">個数（1〜{MAX_COUNT.toLocaleString('ja-JP')}）</label>
          <input
            id="uuid-count"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_COUNT}
            value={countText}
            onChange={(e) => setCountText(e.target.value)}
            style={{ fontSize: FONT_SIZE, width: '8em' }}
          />
        </div>
      )}

      <div style={rowStyle}>
        {isUlid ? (
          <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', minHeight: 44 }}>
            <input type="checkbox" checked={!!display.ulidLower} onChange={setOpt('ulidLower')} /> 小文字
          </label>
        ) : (
          <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', minHeight: 44 }}>
            <input type="checkbox" checked={display.upper} onChange={setOpt('upper')} /> 大文字
          </label>
        )}
        {!isUlid && (
          <>
            {/* urn:uuid: はハイフンありの 36 文字が続く形（RFC 9562）なので、付けている間は外す・囲むを選べない */}
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', minHeight: 44, opacity: display.urn ? 0.6 : 1 }}>
              <input type="checkbox" checked={display.hyphens || display.urn} disabled={display.urn} onChange={setOpt('hyphens')} /> ハイフン
            </label>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', minHeight: 44, opacity: display.urn ? 0.6 : 1 }}>
              <input type="checkbox" checked={display.braces && !display.urn} disabled={display.urn} onChange={setOpt('braces')} /> {'{ }'} で囲む
            </label>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', minHeight: 44 }}>
              <input type="checkbox" checked={display.urn} onChange={setOpt('urn')} /> urn:uuid: を付ける
            </label>
          </>
        )}
      </div>

      {!nameBased && (
        <div style={rowStyle}>
          <button type="button" style={buttonStyle(true)} onClick={run}>
            {values.length ? '作り直す' : '作る'}
          </button>
        </div>
      )}

      {error && (
        <div className="note" role="alert">
          {error}
        </div>
      )}

      {values.length > 0 && (
        <div style={{ margin: '12px 0' }}>
          <ol style={{ ...mono, paddingLeft: '2em', margin: '8px 0', fontSize: ID_FONT_SIZE }}>
            {values.slice(0, SHOW_LIMIT).map((v, i) => {
              const shown = formatValue(v, display);
              return (
                <li key={`${i}-${v}`} style={{ margin: '4px 0' }}>
                  <IdLine value={shown} id={`v-${i}`} label={`${i + 1}個目`} copied={copied} onCopy={onCopy} />
                </li>
              );
            })}
          </ol>
          {values.length > SHOW_LIMIT && (
            <p className="hint">画面には先頭の {SHOW_LIMIT} 個だけ並べています。全 {values.length.toLocaleString('ja-JP')} 個は下のコピーで受け取れます。</p>
          )}

          <div className="field">
            <label htmlFor="uuid-format">まとめてコピーする形</label>
            <select id="uuid-format" value={format} onChange={(e) => setFormat(e.target.value as CopyFormat)} style={{ fontSize: FONT_SIZE }}>
              {COPY_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {COPY_FORMAT_LABELS[f]}
                </option>
              ))}
            </select>
          </div>
          {format === 'mysql' && (
            <p className="hint">v1 だけ UUID_TO_BIN(…, 1)（時刻順に並べ替える指定）にしています。v7 は先頭がもともと時刻なので、1 を付けると逆に並びが崩れます。</p>
          )}
          <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
            <strong>{values.length.toLocaleString('ja-JP')} 個（{COPY_FORMAT_LABELS[format]}）</strong>
            <CopyButton value={text} id="all" label="まとめて" copied={copied} onCopy={onCopy} />
          </div>
          <pre
            tabIndex={0}
            style={{
              ...mono,
              ...wrap,
              whiteSpace: 'pre-wrap',
              margin: 0,
              padding: 12,
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              maxHeight: '16em',
              overflow: 'auto',
              fontSize: 'var(--fs-sm)',
            }}
          >
            {text}
          </pre>
          {(kind === 'v7' || kind === 'ulid') && (
            <div className="note" role="note" style={{ marginTop: 8 }}>
              {kind === 'v7' ? 'v7' : 'ULID'} は作成時刻（ミリ秒）が読めます。会員番号・招待 URL など外に見せる ID には v4 を。
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ParsedCard({ p, index, duplicate, nowMs, copied, onCopy }: {
  p: ParsedId;
  index: number;
  duplicate: boolean;
  nowMs: number | null;
  copied: string | null;
  onCopy: (value: string, id: string) => void;
}) {
  const rows: { k: React.ReactNode; v: React.ReactNode }[] = [
    { k: '形式', v: p.format === 'ulid' ? 'ULID（26 文字）' : '正しい UUID' },
    { k: '版', v: versionLabel(p) },
  ];
  if (!p.special) rows.push({ k: '変種（17 文字目）', v: VARIANT_LABELS[p.variant] });
  if (p.timeMs !== null) {
    rows.push({
      k: '作成時刻',
      v: (
        <>
          {formatJst(p.timeMs)}（日本時間）
          {nowMs !== null && <>・{formatAgo(p.timeMs, nowMs)}</>}
          <br />
          <span className="hint">{formatUtc(p.timeMs)}（UTC）</span>
        </>
      ),
    });
  }
  const conv: [string, string][] = [
    ['UUID', p.uuid],
    ['ULID', p.ulid],
    ['ハイフンなし', p.hex],
    ['Base64（base64url・パディングなし）', p.base64url],
    ['Base64（標準・== 付き）', p.base64],
  ];
  if (p.mysqlSwapped) conv.push(['MySQL UUID_TO_BIN(…, 1) の並び', p.mysqlSwapped]);
  if (p.guidSwapped) conv.push(['GUID のバイト順に並べ替えた値', p.guidSwapped]);
  for (const [k, v] of conv) {
    rows.push({
      k,
      v: <IdLine value={v} id={`p-${index}-${k}`} label={k} copied={copied} onCopy={onCopy} />,
    });
  }
  return (
    <div style={{ margin: '12px 0' }}>
      <p style={{ ...mono, ...wrap, fontWeight: 600, margin: '4px 0' }}>
        {index + 1}. {p.input.trim()}
      </p>
      {duplicate && (
        <div className="note" role="note" style={{ background: 'var(--danger-soft)', borderLeft: '4px solid var(--danger-fg)' }}>
          同じ値がほかの行にもあります。UUID の重複は事実上起きないので、コピーの誤りを疑ってください。
        </div>
      )}
      <KV rows={rows} />
      {p.notes.map((n) => (
        <div key={n} className="note" role="note" style={{ marginTop: 8 }}>
          {n}
        </div>
      ))}
    </div>
  );
}

function Parse() {
  const [input, setInput] = useState('');
  const [nowMs, setNowMs] = useState<number | null>(null);
  const { copied, onCopy } = useCopy();
  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const result = useMemo(() => parseMany(input, nowMs), [input, nowMs]);
  const anyOk = result.items.some((it) => it.ok);

  const tracked = useRef(false);
  useEffect(() => {
    if (tracked.current || !anyOk) return;
    tracked.current = true;
    trackToolUse('uuid', 'parse');
  }, [anyOk]);

  return (
    <div>
      <div className="field">
        <label htmlFor="uuid-input">UUID・ULID（複数行可）</label>
        <textarea
          id="uuid-input"
          rows={4}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="017F22E2-79B0-7CC3-98C4-DC0C0C07398F"
          style={{ ...mono, fontSize: FONT_SIZE, width: '100%', ...wrap }}
        />
        <p className="hint">前後の空白・{'{ }'}・urn:uuid:・大文字・ハイフンなしもそのまま読みます。</p>
      </div>
      <div style={rowStyle}>
        <button type="button" style={buttonStyle(true)} onClick={() => setInput('017F22E2-79B0-7CC3-98C4-DC0C0C07398F\n01ARZ3NDEKTSV4RRFFQ69G5FAV\n919108f7-52d1-4320-9bac-f847db4148a8')}>
          例を入れる
        </button>
        {input && (
          <button type="button" style={buttonStyle()} onClick={() => setInput('')}>
            消す
          </button>
        )}
      </div>

      {result.sameOrder !== null && (
        <div className="panel" role="status" style={{ margin: '12px 0' }}>
          {result.sameOrder
            ? '文字列の順に並べると、作成時刻の順にもなっています（主キーにしても挿入順に並びます）。'
            : '文字列の順と作成時刻の順が一致しません（v1 が混ざっているとこうなります。並び順を時刻に頼るなら v7 か ULID にそろえてください）。'}
        </div>
      )}

      {result.items.map((it, i) =>
        it.ok ? (
          <ParsedCard key={i} p={it} index={i} duplicate={result.duplicates.includes(i)} nowMs={nowMs} copied={copied} onCopy={onCopy} />
        ) : (
          <div key={i} style={{ margin: '12px 0' }}>
            <p style={{ ...mono, ...wrap, fontWeight: 600, margin: '4px 0' }}>
              {i + 1}. {it.input.trim()}
            </p>
            <div className="note" role="alert">
              UUID・ULID として読めません：{it.reason}
            </div>
          </div>
        ),
      )}
    </div>
  );
}

export default function Calculator() {
  const [tab, setTab] = useState<Tab>('generate');
  return (
    <div className="card">
      <p className="hint" style={{ marginTop: 0 }}>
        <strong>生成も解析もこのブラウザの中だけで行い、値はどこにも送信・保存しません。</strong>
      </p>
      <div style={rowStyle} role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'generate'} style={buttonStyle(tab === 'generate')} onClick={() => setTab('generate')}>
          作る
        </button>
        <button type="button" role="tab" aria-selected={tab === 'parse'} style={buttonStyle(tab === 'parse')} onClick={() => setTab('parse')}>
          読む（版・作成時刻）
        </button>
      </div>
      {/* 切り替えても入力を消さないよう、両方を置いたまま隠す */}
      <div role="tabpanel" hidden={tab !== 'generate'}>
        <Generate />
      </div>
      <div role="tabpanel" hidden={tab !== 'parse'}>
        <Parse />
      </div>
    </div>
  );
}
