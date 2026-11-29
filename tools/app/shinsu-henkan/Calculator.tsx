'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BIT_OPS,
  FLOAT_FORMATS,
  FLOAT_KIND_LABEL,
  WIDTHS,
  autoWidth,
  bitLength,
  bitOp,
  bitsToFloat,
  byteOrder,
  columnBlocks,
  foldRows,
  formatBinaryFraction,
  fourBases,
  fractionToBinary,
  isShift,
  negationSteps,
  parseInput,
  parseShiftAmount,
  powerOfTwoNote,
  stepsDivide,
  stepsFraction,
  stepsHex,
  stepsWeights,
  toBase,
  toFloatBits,
  widthView,
  type BaseChoice,
  type BitOp,
  type FloatBits,
  type FloatWidth,
  type ParsedInput,
  type Width,
} from '@/lib/shinsu';
import { trackToolUse } from '@/lib/analytics';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';

/**
 * 進数変換の画面。ロジックは lib/shinsu.ts。
 *
 * 入力した数は**どこにも送らない**（docs/features/shinsu-henkan.md「共有 URL と計測」）。
 * - 共有 URL は作らない（入力値が GA4 の page_location に載らないように）
 * - tool_use の action は操作の種類だけを文字列で直書きする。既定の例のまま開いただけでは送らない
 */

const SLUG = 'shinsu-henkan';
const DEFAULT_INPUT = '0xFF';

const mono: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  overflowWrap: 'anywhere',
};

const buttonStyle = (active = false): React.CSSProperties => ({
  minHeight: 44,
  padding: '8px 12px',
  borderRadius: 8,
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 600,
  cursor: 'pointer',
});

const smallButton: React.CSSProperties = { ...buttonStyle(), minHeight: 36, padding: '4px 10px', flexShrink: 0 };
const summaryStyle: React.CSSProperties = { cursor: 'pointer', fontWeight: 700, padding: '10px 0', minHeight: 44, fontSize: 'var(--fs-md)' };
const sectionStyle: React.CSSProperties = { borderTop: '1px solid var(--border)', marginTop: 16 };
const th: React.CSSProperties = { textAlign: 'left', padding: '4px 6px', fontWeight: 600, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '4px 6px', borderTop: '1px solid var(--border)', ...mono };

/** ビット演算の action（入力値を含めない。文字列の直書き） */
const BITOP_ACTION: Record<BitOp, string> = {
  and: 'bitop-and',
  or: 'bitop-or',
  xor: 'bitop-xor',
  not: 'bitop-not',
  shl: 'bitop-shl',
  shr: 'bitop-shr',
  ushr: 'bitop-ushr',
};
const FLOAT_ACTION: Record<FloatWidth, string> = { 32: 'float-32', 64: 'float-64' };

const BASE_OPTIONS: { value: string; label: string }[] = [
  { value: 'auto', label: '自動' },
  { value: '2', label: '2 進' },
  { value: '8', label: '8 進' },
  { value: '10', label: '10 進' },
  { value: '16', label: '16 進' },
  ...Array.from({ length: 35 }, (_, i) => i + 2)
    .filter((b) => ![2, 8, 10, 16].includes(b))
    .map((b) => ({ value: String(b), label: `${b} 進` })),
];

/** 同じ action は1回の表示につき1度だけ送る */
function useTrack() {
  const sent = useRef(new Set<string>());
  return useCallback((action: string) => {
    if (sent.current.has(action)) return;
    sent.current.add(action);
    trackToolUse(SLUG, action);
  }, []);
}

/** 広い画面かどうか（筆算の段を 32 ビットごとにする） */
function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/** 2 進のビット列を、バイトごとに折り返せる形で出す。1 の桁は色＋太字 */
function Bits({ bits, highlight = true, dim = false }: { bits: string; highlight?: boolean; dim?: boolean }) {
  const bytes: string[] = [];
  const head = bits.length % 8;
  if (head) bytes.push(bits.slice(0, head));
  for (let i = head; i < bits.length; i += 8) bytes.push(bits.slice(i, i + 8));
  return (
    <span style={{ ...mono, display: 'inline-flex', flexWrap: 'wrap', columnGap: 10, color: dim ? 'var(--muted)' : undefined }}>
      {bytes.map((b, i) => (
        <span key={i} style={{ whiteSpace: 'pre' }}>
          {b.split('').map((c, j) => (
            <span key={j} style={highlight && c === '1' && !dim ? { color: 'var(--accent)', fontWeight: 700 } : undefined}>
              {c}
              {(b.length - j - 1) % 4 === 0 && j < b.length - 1 ? ' ' : ''}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

function CopyButton({ value, id, label, copied, onCopy }: { value: string; id: string; label: string; copied: string | null; onCopy: (v: string, id: string) => void }) {
  return (
    <button type="button" style={smallButton} onClick={() => onCopy(value, id)} aria-label={`${label}をコピー`}>
      {copied === id ? 'コピーしました' : 'コピー'}
    </button>
  );
}

/** 12 行を超える表は先頭 8 行と末尾 2 行だけ出し、間を折りたたむ */
function FoldedRows<T>({ rows, render, cols }: { rows: T[]; render: (r: T, i: number) => React.ReactNode; cols: number }) {
  const [open, setOpen] = useState(false);
  const f = foldRows(rows);
  if (open || f.hidden.length === 0) return <>{rows.map(render)}</>;
  return (
    <>
      {f.head.map((r, i) => render(r, i))}
      <tr>
        <td colSpan={cols} style={{ padding: '4px 6px', borderTop: '1px solid var(--border)' }}>
          <button type="button" style={smallButton} onClick={() => setOpen(true)}>
            {f.hidden.length} 行を省略（ひらく）
          </button>
        </td>
      </tr>
      {f.tail.map((r, i) => render(r, rows.length - f.tail.length + i))}
    </>
  );
}

/** 浮動小数点の内訳（符号・指数・仮数を色分け） */
function FloatView({ f, input }: { f: FloatBits & { error?: string | null; exact?: boolean }; input?: string }) {
  const fmt = FLOAT_FORMATS[f.width];
  return (
    <div style={{ fontSize: 'var(--fs-sm)' }}>
      <div style={{ ...mono, display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
        <span title="符号部">
          <span className="hint" style={{ display: 'block', margin: 0 }}>符号 1</span>
          <span style={{ color: 'var(--danger)', fontWeight: 700 }}>{f.sign}</span>
        </span>
        <span title="指数部">
          <span className="hint" style={{ display: 'block', margin: 0 }}>指数 {fmt.exp}</span>
          <span style={{ color: 'var(--info-fg)', fontWeight: 700 }}>{f.exponentBits}</span>
        </span>
        <span title="仮数部" style={{ minWidth: 0 }}>
          <span className="hint" style={{ display: 'block', margin: 0 }}>仮数 {fmt.mant}</span>
          <span style={{ color: 'var(--accent)', fontWeight: 700, overflowWrap: 'anywhere' }}>{f.mantissaBits.replace(/(.{4})(?=.)/g, '$1 ')}</span>
        </span>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          <tr><th style={th}>16 進</th><td style={{ ...td, fontWeight: 700 }}>0x{f.hex}</td></tr>
          <tr><th style={th}>種類</th><td style={{ ...td, fontFamily: 'inherit' }}>{f.name ? `${f.name}（${FLOAT_KIND_LABEL[f.kind]}）` : FLOAT_KIND_LABEL[f.kind]}</td></tr>
          {f.exponent !== null && (
            <tr>
              <th style={th}>指数</th>
              <td style={td}>
                {f.biasedExponent} − {fmt.bias} ＝ {String(f.exponent).replace('-', '−')}
                {f.kind === 'subnormal' ? '（非正規化数は指数部 0 を 1−バイアスとして読み、先頭の 1 を補わない）' : ''}
              </td>
            </tr>
          )}
          <tr><th style={th}>格納される値</th><td style={{ ...td, fontWeight: 700 }}>{f.stored}</td></tr>
          {input !== undefined && f.error !== undefined && f.error !== null && (
            <tr>
              <th style={th}>誤差</th>
              <td style={td}>{f.exact ? '0（ぴったり表せます）' : `${f.error}（格納値 − 入力）`}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function errorOf(p: ParsedInput): string | null {
  return p.kind === 'error' ? p.message : null;
}

export default function Calculator() {
  const [text, setText] = useState(DEFAULT_INPUT);
  const [base, setBase] = useState<BaseChoice>('auto');
  const [grouped, setGrouped] = useState(true);
  const [widthChoice, setWidthChoice] = useState<Width | 'auto'>('auto');
  const [aText, setAText] = useState('12');
  const [bText, setBText] = useState('10');
  const [op, setOp] = useState<BitOp>('and');
  const [floatWidth, setFloatWidth] = useState<FloatWidth>(32);
  const [hexBack, setHexBack] = useState('0x3DCCCCCD');
  const [stepsOpen, setStepsOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const track = useTrack();
  const wide = useWide();
  const lastConverted = useRef(DEFAULT_INPUT);

  const parsed = useMemo(() => parseInput(text, base), [text, base]);
  const integer = parsed.kind === 'integer' ? parsed : null;

  const onCopy = useCallback(
    (value: string, id: string) => {
      navigator.clipboard?.writeText(value).then(
        () => {
          setCopied(id);
          window.setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
        },
        () => undefined,
      );
      track('copy');
    },
    [track],
  );

  // ---- ビット幅 ----
  const view = useMemo(() => {
    if (!integer) return null;
    const w = widthChoice === 'auto' ? autoWidth(integer.value) : widthChoice;
    if (w === null) return { tooBig: true as const };
    return { tooBig: false as const, width: w, v: widthView(integer.value, w), neg: negationSteps(integer.value, w) };
  }, [integer, widthChoice]);

  // ---- ビット演算 ----
  const bitop = useMemo(() => {
    const a = parseInput(aText);
    if (a.kind !== 'integer') return { error: `A：${errorOf(a) ?? '整数を入れてください'}` };
    let b = 0n;
    if (isShift(op)) {
      const s = parseShiftAmount(bText);
      if (!s.ok) return { error: `B：${s.message}` };
      b = BigInt(s.value);
    } else if (op !== 'not') {
      const pb = parseInput(bText);
      if (pb.kind !== 'integer') return { error: `B：${errorOf(pb) ?? '整数を入れてください'}` };
      b = pb.value;
    }
    const w = widthChoice === 'auto' ? (op === 'not' || isShift(op) ? autoWidth(a.value) : autoWidth(a.value, b)) : widthChoice;
    if (w === null) return { error: '64 ビットに入らない数はビット演算できません' };
    return { result: bitOp(a.value, b, op, w) };
  }, [aText, bText, op, widthChoice]);

  // ---- 小数・IEEE 754 ----
  const decimalString = useMemo(() => {
    if (parsed.kind === 'fraction') return parsed.decimal;
    if (parsed.kind === 'special') return parsed.name;
    if (parsed.kind === 'integer') return parsed.negativeZero ? '-0' : toBase(parsed.value, 10);
    return null;
  }, [parsed]);
  const binFrac = useMemo(() => (parsed.kind === 'fraction' ? fractionToBinary(parsed.numerator, parsed.denominator) : null), [parsed]);
  const floatConv = useMemo(() => (decimalString === null ? null : toFloatBits(decimalString, floatWidth)), [decimalString, floatWidth]);
  const back = useMemo(() => bitsToFloat(hexBack, floatWidth), [hexBack, floatWidth]);

  const bases = integer ? fourBases(integer.value, grouped) : null;
  const perRow = wide ? 32 : 16;

  const print = () => {
    setStepsOpen(true);
    track('print');
    // 折りたたみを開いてから印刷する（閉じた details の中身は紙に出ない）
    window.setTimeout(() => window.print(), 50);
  };

  const applyExample = (a: string, o: BitOp, b: string) => {
    setAText(a);
    setOp(o);
    setBText(b);
    track(BITOP_ACTION[o]);
  };

  return (
    <div className="card">
      <div className="field">
        <label htmlFor="shinsu-input">数（2・8・10・16 進、負の数・小数も）</label>
        <input
          id="shinsu-input"
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (text !== lastConverted.current) {
              lastConverted.current = text;
              track('convert');
            }
          }}
          placeholder="255・0xFF・0b1010・-5・0.1"
          style={{ ...mono, fontSize: 16 }}
          aria-describedby="shinsu-input-hint"
        />
        <p className="hint" id="shinsu-input-hint">
          0b（2進）・0o（8進）・0x（16進）、末尾の h・b、先頭の # を見て読み分けます。空白・_・, は区切りとして無視します。入力はこの画面の中だけで計算し、どこにも送りません。
        </p>
      </div>

      <div className="field">
        <label htmlFor="shinsu-base">何進数として読むか</label>
        <select id="shinsu-base" value={String(base)} onChange={(e) => setBase(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}>
          {BASE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>

      {parsed.kind === 'error' && <div className="note" role="alert">{parsed.message}</div>}

      {(parsed.kind === 'integer' || parsed.kind === 'fraction') && parsed.warnings.length > 0 && (
        <div className="note" style={{ marginTop: 12 }}>
          {parsed.warnings.map((w) => <div key={w}>{w}</div>)}
        </div>
      )}
      {integer && integer.alternatives.length > 0 && base === 'auto' && (
        <div className="note" style={{ marginTop: 12 }}>
          0 と 1 だけ（または先頭が 0）の数なので、10 進数として読みました。
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {integer.alternatives.map((b) => (
              <button key={b} type="button" style={buttonStyle()} onClick={() => setBase(b)}>
                {b} 進数のつもりなら
              </button>
            ))}
          </div>
        </div>
      )}
      {integer?.colorLike && (
        <p className="hint" style={{ marginTop: 8 }}>
          # は 16 進数として読みました。
          <PublicToolLink slug="color-code">
            色のコードなら <ToolLink slug="color-code">カラーコード変換</ToolLink> へ。
          </PublicToolLink>
        </p>
      )}
      {base !== 'auto' && parsed.kind === 'integer' && (
        <p className="hint" style={{ marginTop: 8 }}>
          {base} 進数として読みました。<button type="button" style={{ ...smallButton, marginLeft: 6 }} onClick={() => setBase('auto')}>自動に戻す</button>
        </p>
      )}

      {/* 4 つの進数 */}
      {integer && bases && (
        <div style={{ marginTop: 12 }}>
          {([
            [2, '2 進数', '0b'],
            [8, '8 進数', '0o'],
            [10, '10 進数', ''],
            [16, '16 進数', '0x'],
          ] as const).map(([b, label, prefix]) => (
            <div key={b} style={{ borderTop: '1px solid var(--border)', padding: '6px 0' }}>
              <div className="hint" style={{ margin: 0, fontWeight: 600 }}>{label}{prefix && <span style={mono}>（{prefix}）</span>}</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0, fontWeight: 700, fontSize: b === 2 ? 'var(--fs-md)' : 'var(--fs-lg)' }}>
                  {b === 2 && grouped && integer.value >= 0n ? <Bits bits={bases[2].replace(/ /g, '')} highlight={false} /> : <span style={mono}>{bases[b]}</span>}
                </div>
                <CopyButton value={bases[b]} id={`base-${b}`} label={label} copied={copied} onCopy={onCopy} />
              </div>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
            <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-sm)' }}>
              <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
              区切って表示する（2 進は 4 ビット、16 進は 1 バイトごと）
            </label>
          </div>
          <p className="hint" style={{ marginTop: 6 }}>
            {bitLength(integer.value)} ビット・{Math.max(1, Math.ceil(bitLength(integer.value) / 8))} バイト。{integer.value < 0n ? '絶対値は ' : ''}{powerOfTwoNote(integer.value)}
          </p>
        </div>
      )}

      {/* ビット幅と2の補数 */}
      {integer && view && (
        <section style={sectionStyle}>
          <h3 style={{ margin: '12px 0 6px', fontSize: 'var(--fs-md)' }}>ビット幅と2の補数</h3>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="ビット幅">
            {(['auto', ...WIDTHS] as const).map((w) => (
              <button key={w} type="button" style={buttonStyle(widthChoice === w)} aria-pressed={widthChoice === w} onClick={() => {
                setWidthChoice(w);
                track('select-width');
              }}>
                {w === 'auto' ? '自動' : `${w} ビット`}
              </button>
            ))}
          </div>
          {view.tooBig ? (
            <p className="note" style={{ marginTop: 8 }}>64 ビットに入らない大きさです。2の補数・ビット演算は 64 ビットまでです（上の 4 つの進数は桁数の上限なしで出しています）。</p>
          ) : view.v.fits ? (
            <div style={{ marginTop: 8, fontSize: 'var(--fs-sm)' }}>
              <div className="hint" style={{ margin: 0 }}>{view.width} ビットのビット列{widthChoice === 'auto' ? '（自動：入るいちばん小さい幅）' : ''}</div>
              <div style={{ fontSize: 'var(--fs-md)', fontWeight: 700 }}><Bits bits={view.v.bits} /></div>
              <table style={{ borderCollapse: 'collapse', marginTop: 6 }}>
                <tbody>
                  <tr><th style={th}>符号なしで読むと</th><td style={{ ...td, fontWeight: 700 }}>{toBase(view.v.unsigned, 10)}</td></tr>
                  <tr><th style={th}>符号つき（2の補数）で読むと</th><td style={{ ...td, fontWeight: 700 }}>{toBase(view.v.signed, 10).replace('-', '−')}</td></tr>
                </tbody>
              </table>
              {view.neg && (
                <div style={{ marginTop: 8 }}>
                  <div className="hint" style={{ margin: 0, fontWeight: 600 }}>途中式（反転して 1 を足す）</div>
                  <div style={{ ...mono, lineHeight: 1.9 }}>
                    <div>{toBase(-integer.value, 10)} → <Bits bits={view.neg.absolute} highlight={false} /></div>
                    <div>反転 → <Bits bits={view.neg.inverted} highlight={false} /></div>
                    <div>＋1 → <Bits bits={view.neg.result} /></div>
                  </div>
                </div>
              )}
              {view.width >= 16 && (() => {
                const o = byteOrder(view.v.bits);
                return (
                  <table style={{ borderCollapse: 'collapse', marginTop: 8 }}>
                    <tbody>
                      <tr><th style={th}>ビッグエンディアン</th><td style={td}>{o.big.join(' ')}</td></tr>
                      <tr><th style={th}>リトルエンディアン</th><td style={td}>{o.little.join(' ')}</td></tr>
                    </tbody>
                  </table>
                );
              })()}
              {integer.value < 0n && (
                <p className="hint" style={{ marginTop: 6 }}>
                  −0x80 のように符号を付けると「その数の負」として読みます。2の補数のビット列として読みたいときは、符号を付けずに入れて「符号つきで読むと」を見てください。
                </p>
              )}
            </div>
          ) : (
            <div className="note" style={{ marginTop: 8 }}>
              {view.v.message}
              {view.v.suggestion && (
                <div style={{ marginTop: 4 }}>
                  {view.v.suggestion.width} ビットなら <Bits bits={view.v.suggestion.bits} />
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ビット演算 */}
      <details style={sectionStyle}>
        <summary style={summaryStyle}>ビット演算（AND・OR・XOR・NOT・シフト）</summary>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 120px', margin: 0 }}>
            <label htmlFor="shinsu-a">A</label>
            <input id="shinsu-a" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} value={aText} onChange={(e) => setAText(e.target.value)} onBlur={() => track(BITOP_ACTION[op])} style={{ ...mono, fontSize: 16 }} />
          </div>
          <div className="field" style={{ flex: '1 1 160px', margin: 0 }}>
            <label htmlFor="shinsu-op">演算</label>
            <select id="shinsu-op" value={op} onChange={(e) => {
              const o = e.target.value as BitOp;
              setOp(o);
              track(BITOP_ACTION[o]);
            }}>
              {BIT_OPS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>
          {op !== 'not' && (
            <div className="field" style={{ flex: '1 1 120px', margin: 0 }}>
              <label htmlFor="shinsu-b">{isShift(op) ? 'B（シフト量・10 進）' : 'B'}</label>
              <input id="shinsu-b" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} value={bText} onChange={(e) => setBText(e.target.value)} onBlur={() => track(BITOP_ACTION[op])} style={{ ...mono, fontSize: 16 }} />
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          <button type="button" style={buttonStyle()} onClick={() => applyExample('0b1011_0110', 'and', '0x0F')}>下位 4 ビットを取り出す（AND 0x0F）</button>
          <button type="button" style={buttonStyle()} onClick={() => applyExample('0b0000_0001', 'or', '0b0000_0100')}>フラグを立てる（OR）</button>
          <button type="button" style={buttonStyle()} onClick={() => applyExample('0b1010_0101', 'xor', '0xFF')}>反転（XOR 0xFF）</button>
        </div>
        <p className="hint" style={{ marginTop: 6 }}>
          ビット幅は上の「ビット幅」に従います。「自動」のときは A・B が入るいちばん小さい幅（最小 8 ビット）。負の数は幅の中の2の補数として計算します。
        </p>
        {'error' in bitop ? (
          <div className="note" role="alert">{bitop.error}</div>
        ) : bitop.result && (() => {
          const r = bitop.result;
          const sym = BIT_OPS.find((o) => o.id === r.op)!.symbol;
          const rows: { label: string; bits: string; strong?: boolean }[] = [
            { label: 'A', bits: r.a },
            ...(r.b !== null ? [{ label: sym, bits: r.b }] : []),
            ...(isShift(r.op) ? [{ label: `${sym} ${r.shift}`, bits: '' }] : r.op === 'not' ? [{ label: 'NOT', bits: '' }] : []),
            { label: '＝', bits: r.result, strong: true },
          ];
          return (
            <div style={{ marginTop: 8 }}>
              <div className="hint" style={{ margin: '0 0 4px' }}>{r.width} ビットで計算</div>
              {columnBlocks(r.width, perRow).map((blk) => (
                <div key={blk.hi} style={{ marginBottom: 10 }}>
                  <div className="hint" style={{ margin: 0, ...mono }}>ビット {blk.hi}–{blk.lo}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 10, alignItems: 'baseline' }}>
                    {rows.map((row) => (
                      <div key={row.label} style={{ display: 'contents' }}>
                        <span style={{ ...mono, fontSize: 'var(--fs-sm)', color: 'var(--muted)', textAlign: 'right' }}>{row.label}</span>
                        <span style={{ ...mono, whiteSpace: 'pre', overflowWrap: 'normal', borderTop: row.strong ? '1px solid var(--text)' : undefined }}>
                          {row.bits.slice(blk.start, blk.end).split('').map((c, i) => (
                            <span key={i} style={c === '1' ? { color: 'var(--accent)', fontWeight: 700 } : undefined}>
                              {c}
                              {(i + 1) % 4 === 0 && i < blk.end - blk.start - 1 ? ' ' : ''}
                            </span>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {r.overflow && (
                <p className="hint" style={{ margin: '0 0 6px' }}>
                  {r.overflow.side === 'left' ? '左に' : '右に'}はみ出たビット：<Bits bits={r.overflow.bits} dim />
                </p>
              )}
              <table style={{ borderCollapse: 'collapse' }}>
                <tbody>
                  <tr><th style={th}>結果（2 進）</th><td style={{ ...td, fontWeight: 700 }}>{toBase(r.unsigned, 2, { group: 4, pad: true })}</td></tr>
                  <tr><th style={th}>10 進（符号なし）</th><td style={{ ...td, fontWeight: 700 }}>{toBase(r.unsigned, 10)}</td></tr>
                  <tr><th style={th}>10 進（符号つき）</th><td style={td}>{toBase(r.signed, 10).replace('-', '−')}</td></tr>
                  <tr><th style={th}>16 進</th><td style={{ ...td, fontWeight: 700 }}>0x{toBase(r.unsigned, 16, { minDigits: r.width / 4 })}</td></tr>
                </tbody>
              </table>
              {r.notes.map((n) => <p key={n} className="hint" style={{ marginTop: 6 }}>{n}</p>)}
            </div>
          );
        })()}
      </details>

      {/* 小数・IEEE 754 */}
      <details style={sectionStyle}>
        <summary style={summaryStyle}>小数の2進数と IEEE 754（浮動小数点）</summary>
        {binFrac && parsed.kind === 'fraction' && (() => {
          const fb = formatBinaryFraction(binFrac, parsed.negative);
          return (
            <div style={{ marginBottom: 12 }}>
              <div className="hint" style={{ margin: 0, fontWeight: 600 }}>{parsed.decimal} を 2 進数にすると</div>
              <div style={{ ...mono, fontWeight: 700, fontSize: 'var(--fs-md)' }}>{fb.text}</div>
              <p className="hint" style={{ marginTop: 4 }}>{fb.note}</p>
            </div>
          );
        })()}
        {!binFrac && <p className="hint">上の欄に 0.1・-12.375 のような 10 進の小数を入れると、2 進数の循環も出します。</p>}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="精度">
          {([32, 64] as const).map((w) => (
            <button key={w} type="button" style={buttonStyle(floatWidth === w)} aria-pressed={floatWidth === w} onClick={() => {
              setFloatWidth(w);
              track(FLOAT_ACTION[w]);
            }}>
              {FLOAT_FORMATS[w].label}
            </button>
          ))}
        </div>
        {floatConv ? (
          <>
            <div className="hint" style={{ margin: '8px 0 0', fontWeight: 600 }}>{decimalString} を{FLOAT_FORMATS[floatWidth].label}に入れると</div>
            <FloatView f={floatConv} input={decimalString ?? undefined} />
          </>
        ) : (
          <p className="hint">10 進の数として読めるときに IEEE 754 の内訳を出します。</p>
        )}
        <div className="field" style={{ marginTop: 12 }}>
          <label htmlFor="shinsu-hex-back">16 進のビット列から値に戻す（{FLOAT_FORMATS[floatWidth].label}）</label>
          <input id="shinsu-hex-back" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} value={hexBack} onChange={(e) => setHexBack(e.target.value)} onBlur={() => track(FLOAT_ACTION[floatWidth])} style={{ ...mono, fontSize: 16 }} />
        </div>
        {back ? <FloatView f={back} /> : <div className="note">{floatWidth / 4} 桁までの 16 進数を入れてください（例：0x3DCCCCCD）</div>}
      </details>

      {/* 途中式 */}
      <details style={sectionStyle} open={stepsOpen} onToggle={(e) => setStepsOpen((e.target as HTMLDetailsElement).open)}>
        <summary style={summaryStyle}>途中式（手で解く手順）</summary>
        <div data-print="sheet" style={{ overflowWrap: 'anywhere' }}>
          <h3 style={{ fontSize: 'var(--fs-md)', margin: '4px 0' }}>途中式：{text}</h3>
          {integer && (() => {
            const div = stepsDivide(integer.value);
            const w = stepsWeights(integer.value);
            const hx = stepsHex(integer.value);
            const absText = toBase(integer.value < 0n ? -integer.value : integer.value, 10);
            return (
              <>
                {integer.value < 0n && <p className="hint">負の数は絶対値（{absText}）で計算しています。2の補数は上の「ビット幅と2の補数」の途中式を見てください。</p>}
                <section>
                  <h4 style={{ margin: '8px 0 4px' }}>10 進 → 2 進（2 で割った余りを下から読む）</h4>
                  <table style={{ borderCollapse: 'collapse', fontSize: 'var(--fs-sm)' }}>
                    <thead><tr><th style={th}>割られる数</th><th style={th}>商</th><th style={th}>余り</th></tr></thead>
                    <tbody>
                      <FoldedRows rows={div} cols={3} render={(r, i) => (
                        <tr key={i}><td style={td}>{String(r.dividend)}</td><td style={td}>{String(r.quotient)}</td><td style={{ ...td, fontWeight: 700 }}>{r.remainder}</td></tr>
                      )} />
                    </tbody>
                  </table>
                  <p className="hint">余りを下から読んで {toBase(BigInt(absText), 2)}</p>
                </section>
                <section>
                  <h4 style={{ margin: '8px 0 4px' }}>2 進 → 10 進（重みをかけて足す）</h4>
                  <table style={{ borderCollapse: 'collapse', fontSize: 'var(--fs-sm)' }}>
                    <thead><tr><th style={th}>ビット</th><th style={th}>重み</th><th style={th}>ビット×重み</th></tr></thead>
                    <tbody>
                      <FoldedRows rows={w.rows} cols={3} render={(r) => (
                        <tr key={r.power}><td style={{ ...td, fontWeight: r.bit ? 700 : 400 }}>{r.bit}</td><td style={td}>2^{r.power}＝{String(r.weight)}</td><td style={td}>{String(r.term)}</td></tr>
                      )} />
                    </tbody>
                  </table>
                  <p className="hint">1 の桁の重みを足して {String(w.total)}</p>
                </section>
                <section>
                  <h4 style={{ margin: '8px 0 4px' }}>2 進 ⇔ 16 進（4 ビットずつ区切って読む）</h4>
                  <table style={{ borderCollapse: 'collapse', fontSize: 'var(--fs-sm)' }}>
                    <thead><tr><th style={th}>4 ビット</th><th style={th}>10 進</th><th style={th}>16 進</th></tr></thead>
                    <tbody>
                      <FoldedRows rows={hx} cols={3} render={(r, i) => (
                        <tr key={i}><td style={td}>{r.bits}</td><td style={td}>{r.value}</td><td style={{ ...td, fontWeight: 700 }}>{r.hex}</td></tr>
                      )} />
                    </tbody>
                  </table>
                  <p className="hint">つなげて 0x{hx.map((r) => r.hex).join('')}</p>
                </section>
              </>
            );
          })()}
          {parsed.kind === 'fraction' && (() => {
            const s = stepsFraction(parsed.numerator, parsed.denominator);
            const ip = (parsed.negative ? -parsed.numerator : parsed.numerator) / parsed.denominator;
            return (
              <section>
                <h4 style={{ margin: '8px 0 4px' }}>小数 → 2 進（2 をかけて整数部を上から読む）</h4>
                {ip > 0n && <p className="hint">整数部の {String(ip)} は 2 進で {toBase(ip, 2)}。下の表は小数部だけです。</p>}
                <table style={{ borderCollapse: 'collapse', fontSize: 'var(--fs-sm)' }}>
                  <thead><tr><th style={th}>小数部</th><th style={th}>×2</th><th style={th}>整数部</th></tr></thead>
                  <tbody>
                    <FoldedRows rows={s.rows} cols={3} render={(r, i) => (
                      <tr key={i}>
                        <td style={td}>{r.value}{r.cycleStart ? '（ここから循環）' : ''}</td>
                        <td style={td}>{r.doubled}</td>
                        <td style={{ ...td, fontWeight: 700 }}>{r.digit}</td>
                      </tr>
                    )} />
                  </tbody>
                </table>
                <p className="hint">
                  {s.repeated ? '次の行で「ここから循環」の小数部に戻るので、そこから先は同じ並びのくり返しです。' : s.truncated ? '循環節が長いので、先頭 64 桁で打ち切っています。' : '小数部が 0 になったので終わりです。'}
                </p>
              </section>
            );
          })()}
          {!integer && parsed.kind !== 'fraction' && <p className="hint">整数か 10 進の小数を入れると、途中式の表を出します。</p>}
        </div>
        <button type="button" style={{ ...buttonStyle(), marginTop: 8 }} onClick={print}>途中式を印刷</button>
      </details>
    </div>
  );
}
