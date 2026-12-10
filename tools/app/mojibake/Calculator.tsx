'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  MAX_INPUT_CHARS,
  MOJIBAKE_CHARSETS,
  MOJIBAKE_LABELS,
  SAMPLE_INPUT,
  explain,
  lostNote,
  restoreMojibake,
  restoreWith,
  truncateInput,
  type MojibakeCharset,
  type Segment,
} from '@/lib/mojibake';
import { trackToolUse } from '@/lib/analytics';

/**
 * 文字化け 復元の画面。ロジックは lib/mojibake.ts。
 *
 * - **送信しない・保存しない。** 入力はこのコンポーネントの state にだけある（localStorage にも残さない）
 * - 結果は React のテキストとして描くだけ（dangerouslySetInnerHTML を使わない）
 * - tool_use には1位の組み合わせの短い名前だけを送る（入力・結果の文字列は送らない）
 *
 * 仕様: docs/features/mojibake-fukugen.md
 */

/** iOS Safari は 16px 未満の入力欄で拡大するので 16px */
const FONT_SIZE = 16;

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

const outputBox: React.CSSProperties = {
  margin: 0,
  padding: 12,
  borderRadius: 8,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  maxHeight: '24em',
  overflow: 'auto',
};

/** 失われた文字の印 */
const lostStyle: React.CSSProperties = {
  background: 'var(--accent-soft)',
  color: 'var(--accent)',
  borderRadius: 3,
  padding: '0 1px',
};

function Marked({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((s, i) =>
        s.lost ? (
          <mark key={i} style={lostStyle} title="元の情報が失われた文字" aria-label={`失われた文字 ${[...s.text].length} 文字`}>
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

function ResultBox({ title, text, segments, id, copied, onCopy, big }: {
  title: string;
  text: string;
  segments: Segment[];
  id: string;
  copied: string | null;
  onCopy: (value: string, id: string) => void;
  big?: boolean;
}) {
  return (
    <div style={{ margin: '12px 0' }}>
      <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
        <strong>{title}</strong>
        <button type="button" onClick={() => onCopy(text, id)} style={{ ...buttonStyle(), flexShrink: 0 }} aria-label={`${title}をコピー`}>
          {copied === id ? 'コピーしました' : 'コピー'}
        </button>
      </div>
      <pre style={{ ...outputBox, fontSize: big ? '1.25rem' : undefined, fontWeight: big ? 700 : undefined }}>
        <Marked segments={segments} />
      </pre>
    </div>
  );
}

function CharsetSelect({ label, value, onChange }: { label: string; value: MojibakeCharset; onChange: (v: MojibakeCharset) => void }) {
  return (
    <label style={{ display: 'grid', gap: 4 }}>
      <span className="hint" style={{ margin: 0 }}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as MojibakeCharset)} style={{ minHeight: 44, fontSize: FONT_SIZE }}>
        {MOJIBAKE_CHARSETS.map((c) => (
          <option key={c} value={c}>
            {MOJIBAKE_LABELS[c]}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function Calculator() {
  const [input, setInput] = useState(SAMPLE_INPUT);
  const [copied, setCopied] = useState<string | null>(null);
  const [from, setFrom] = useState<MojibakeCharset>('utf-8');
  const [via, setVia] = useState<MojibakeCharset>('shift_jis');
  const [stages, setStages] = useState<1 | 2>(1);
  /** 手動モードは開いているときだけ計算する（閉じているのに全文をもう一度戻さない） */
  const [manualOpen, setManualOpen] = useState(false);
  const deferred = useDeferredValue(input);
  const result = useMemo(() => restoreMojibake(deferred), [deferred]);

  // 候補が初めて出たときに1回だけ送る（サンプルのままのときは送らない）
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || deferred === SAMPLE_INPUT || result.kind === 'empty') return;
    sent.current = true;
    if (result.kind === 'restored') trackToolUse('mojibake', `restore-${result.candidates[0].track}`);
    else trackToolUse('mojibake', result.kind);
  }, [deferred, result]);

  const manual = useMemo(() => {
    if (!manualOpen) return { kind: 'closed' as const };
    if (from === via) return { kind: 'same' as const };
    const r = restoreWith(truncateInput(deferred).text, from, via, stages);
    return r ? { kind: 'ok' as const, r } : { kind: 'unencodable' as const };
  }, [deferred, from, via, stages, manualOpen]);

  const onCopy = async (value: string, id: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
      trackToolUse('mojibake', 'copy');
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // クリップボードが使えない環境では何もしない（結果を手で選んでコピーできる）
    }
  };

  return (
    <section className="card">
      <label htmlFor="mojibake-input" style={{ display: 'block', fontWeight: 700, marginBottom: 6 }}>
        化けた文字を貼ってください
      </label>
      <textarea
        id="mojibake-input"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        rows={5}
        spellCheck={false}
        autoComplete="off"
        style={{ width: '100%', boxSizing: 'border-box', fontSize: FONT_SIZE, padding: 10, borderRadius: 8, border: '1px solid var(--border)' }}
      />
      <div style={rowStyle}>
        <button type="button" style={buttonStyle()} onClick={() => setInput('')}>
          クリア
        </button>
        <button type="button" style={buttonStyle()} onClick={() => setInput(SAMPLE_INPUT)}>
          サンプル
        </button>
      </div>

      {result.truncated && (
        <p className="note" role="status">
          入力が {MAX_INPUT_CHARS.toLocaleString('ja-JP')} 文字を超えたので、先頭の {MAX_INPUT_CHARS.toLocaleString('ja-JP')} 文字だけを戻しています。
        </p>
      )}

      <div aria-live="polite">
        {result.kind === 'restored' && (
          <>
            {/* なぜ化けたかは候補のすぐ上（スマホでも結果より先に目に入るように） */}
            <p style={{ margin: '12px 0 0', fontWeight: 700 }}>
              {result.candidates[0].explanation.map((line) => (
                <span key={line} style={{ display: 'block' }}>
                  {line}
                </span>
              ))}
            </p>
            {result.candidates[0].lostNote && <p className="note">{result.candidates[0].lostNote}</p>}
            <ResultBox title="1位の候補" text={result.candidates[0].text} segments={result.candidates[0].segments} id="c0" copied={copied} onCopy={onCopy} big />
            {result.candidates.slice(1).map((c, i) => (
              <div key={c.track}>
                <ResultBox title={`${i + 2}位の候補`} text={c.text} segments={c.segments} id={`c${i + 1}`} copied={copied} onCopy={onCopy} />
                <p className="hint" style={{ marginTop: -4 }}>
                  {c.explanation.join(' ')}
                  {c.lostNote && ` ${c.lostNote}`}
                </p>
              </div>
            ))}
          </>
        )}
        {result.kind === 'unrecoverable' && (
          <p className="note">
            <strong>戻せません。</strong>
            {result.message}（下の「よくある質問」の「�や?になった文字は戻せる？」も見てください）
          </p>
        )}
        {result.kind === 'not-found' && <p className="note">{result.message}</p>}
      </div>

      <details style={{ marginTop: 16 }} onToggle={(e) => setManualOpen(e.currentTarget.open)}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 44, display: 'flex', alignItems: 'center' }}>手動で試す（文字コードがわかっているとき）</summary>
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(12em, 1fr))', marginTop: 8 }}>
          <CharsetSelect label="元の書き方" value={from} onChange={setFrom} />
          <CharsetSelect label="誤って読んだ文字コード" value={via} onChange={setVia} />
        </div>
        <div role="group" aria-label="化けた回数" style={rowStyle}>
          {([1, 2] as const).map((n) => (
            <button key={n} type="button" style={buttonStyle(stages === n)} aria-pressed={stages === n} onClick={() => setStages(n)}>
              {n === 1 ? '1回化けた' : '2回化けた'}
            </button>
          ))}
        </div>
        {manual.kind === 'same' && <p className="hint">別々の文字コードを選んでください。</p>}
        {manual.kind === 'unencodable' && <p className="hint">この文字列には {MOJIBAKE_LABELS[via]} で書き戻せない文字があるので、この組み合わせの化けではありません。</p>}
        {manual.kind === 'ok' && (
          <>
            <p className="hint">{explain(from, via, stages).join(' ')}</p>
            {lostNote(manual.r.lostCount) && <p className="hint">{lostNote(manual.r.lostCount)}</p>}
            <ResultBox
              title="手動の結果"
              text={manual.r.text}
              segments={manual.r.segments}
              id="manual"
              copied={copied}
              onCopy={onCopy}
            />
          </>
        )}
      </details>
    </section>
  );
}
