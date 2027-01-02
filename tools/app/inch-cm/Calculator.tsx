'use client';

import { useEffect, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  BEZEL_MAX_CM,
  BEZEL_MIN_CM,
  buildInchQuery,
  compareSentence,
  convertLength,
  dotPitchMm,
  LENGTH_UNITS,
  maxInchFor,
  ppi,
  PRESET_RATIOS,
  PRESET_RESOLUTIONS,
  readInchQuery,
  roundTo,
  sameHeightCounterpart,
  screenSize,
  UNIT_LABEL,
  VIEWING_DISTANCE_H,
  viewingDistance,
  type LengthUnit,
  type ScreenSize,
  type Tab,
} from '@/lib/inch-cm';

const SLUG = 'inch-cm';

const TAB_LABELS: [Tab, string][] = [
  ['length', '長さ'],
  ['screen', '画面サイズ'],
  ['fit', '置けるか'],
];

const tabStyle = (active: boolean): React.CSSProperties => ({
  flex: '1 1 0',
  minHeight: 44,
  padding: '8px 6px',
  borderRadius: 8,
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 700,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
});

const grid: React.CSSProperties = {
  display: 'grid',
  gap: 12,
  gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
};

const answerLabel: React.CSSProperties = { fontSize: 'var(--fs-sm)', color: 'var(--muted)', fontWeight: 600 };
const answerBig: React.CSSProperties = { fontSize: 'var(--fs-xl)', fontWeight: 800, color: 'var(--accent)' };

/** 表示用：小数 digits 桁で揃える（34.0cm のように 0 も出す） */
const fmt = (x: number, digits = 1) =>
  roundTo(x, digits).toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** 表示用：小数 digits 桁まで、末尾の 0 は落とす（長さタブ） */
const fmtTrim = (x: number, digits: number) =>
  roundTo(x, digits).toLocaleString('ja-JP', { maximumFractionDigits: digits });

const CUSTOM = 'custom';

/** 縦横比の選択（プリセット＋自由入力） */
function RatioField({
  value,
  onChange,
  onBlur,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  const isPreset = (PRESET_RATIOS as readonly string[]).includes(value);
  // 自由入力を選んだか。プリセット以外の値（URL の ?ratio=32:9 など）が後から入っても
  // 自由入力として見せる（初回の描画で決め打ちすると選択欄に 16:9 が出たままになる）
  const [custom, setCustom] = useState(false);
  const showCustom = custom || !isPreset;
  return (
    <label>
      縦横比
      <select
        value={showCustom ? CUSTOM : value}
        onChange={(e) => {
          if (e.target.value === CUSTOM) {
            setCustom(true);
          } else {
            setCustom(false);
            onChange(e.target.value);
          }
          onBlur();
        }}
      >
        {PRESET_RATIOS.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
        <option value={CUSTOM}>自由入力</option>
      </select>
      {showCustom && (
        <input
          type="text"
          inputMode="decimal"
          placeholder="例 32:9"
          aria-label="縦横比（自由入力。例 32:9）"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          style={{ marginTop: 6 }}
        />
      )}
    </label>
  );
}

/** 画面の形を縮尺どおりの枠で描く。2 つ目は寸法線を出さず、重ねて破線で描く */
function ScreenDiagram({ a, b }: { a: ScreenSize; b?: ScreenSize | null }) {
  const W = 320;
  const PAD_L = 8;
  const PAD_R = 56;
  const PAD_T = 8;
  const PAD_B = 28;
  const maxW = Math.max(a.widthCm, b?.widthCm ?? 0);
  const maxH = Math.max(a.heightCm, b?.heightCm ?? 0);
  // 横は描ける幅いっぱい、縦は 160px を超えないように縮める
  const scale = Math.min((W - PAD_L - PAD_R) / maxW, 160 / maxH);
  const H = PAD_T + maxH * scale + PAD_B;
  const base = PAD_T + maxH * scale; // 下端を揃える
  const rect = (s: ScreenSize) => ({
    x: PAD_L,
    y: base - s.heightCm * scale,
    w: s.widthCm * scale,
    h: s.heightCm * scale,
  });
  const ra = rect(a);
  const rb = b ? rect(b) : null;
  const right = PAD_L + maxW * scale;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      style={{ maxWidth: 420, display: 'block', margin: '12px auto 0' }}
      role="img"
      aria-label={`画面の形：横${fmt(a.widthCm)}cm・縦${fmt(a.heightCm)}cm${
        b ? `。比べる画面：横${fmt(b.widthCm)}cm・縦${fmt(b.heightCm)}cm` : ''
      }`}
    >
      {rb && (
        <rect
          x={rb.x}
          y={rb.y}
          width={rb.w}
          height={rb.h}
          fill="none"
          stroke="var(--info-fg)"
          strokeWidth={2}
          strokeDasharray="6 4"
        />
      )}
      <rect x={ra.x} y={ra.y} width={ra.w} height={ra.h} fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth={2} />
      {/* 横の寸法線 */}
      <line x1={ra.x} y1={base + 10} x2={ra.x + ra.w} y2={base + 10} stroke="var(--muted)" />
      <line x1={ra.x} y1={base + 5} x2={ra.x} y2={base + 15} stroke="var(--muted)" />
      <line x1={ra.x + ra.w} y1={base + 5} x2={ra.x + ra.w} y2={base + 15} stroke="var(--muted)" />
      <text x={ra.x + ra.w / 2} y={base + 24} textAnchor="middle" fontSize={12} fill="var(--text)">
        横 {fmt(a.widthCm)}cm
      </text>
      {/* 縦の寸法線（2 画面を重ねるときも、両方の右端より外に置いてラベルを重ねない） */}
      <line x1={right + 8} y1={ra.y} x2={right + 8} y2={base} stroke="var(--muted)" />
      {rb && ra.x + ra.w < right && (
        <line x1={ra.x + ra.w} y1={ra.y} x2={right + 8} y2={ra.y} stroke="var(--muted)" strokeDasharray="2 3" />
      )}
      <text x={right + 12} y={ra.y + ra.h / 2 + 4} fontSize={12} fill="var(--text)">
        縦 {fmt(a.heightCm)}
      </text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// タブ：長さ
// ---------------------------------------------------------------------------

function LengthTab({
  value,
  unit,
  setValue,
  setUnit,
}: {
  value: string;
  unit: LengthUnit;
  setValue: (v: string) => void;
  setUnit: (u: LengthUnit) => void;
}) {
  const result = value.trim() === '' ? null : convertLength(Number(value), unit);
  return (
    <>
      <div style={grid}>
        <label>
          長さ
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => trackToolUse(SLUG, 'input-length')}
          />
        </label>
        <label>
          単位
          <select value={unit} onChange={(e) => setUnit(e.target.value as LengthUnit)}>
            {LENGTH_UNITS.map((u) => (
              <option key={u} value={u}>
                {UNIT_LABEL[u]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {result ? (
        <table style={{ marginTop: 14 }}>
          <tbody>
            {LENGTH_UNITS.map((u) => (
              <tr key={u} style={u === unit ? { color: 'var(--muted)' } : undefined}>
                <th style={{ textAlign: 'left' }}>{UNIT_LABEL[u]}</th>
                <td style={{ textAlign: 'right', fontWeight: u === unit ? 400 : 700 }}>
                  {fmtTrim(result[u], u === 'mm' ? 2 : 4)} {UNIT_LABEL[u]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p style={{ marginTop: 14, fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>0以上の数値を入れてください。</p>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// タブ：画面サイズ
// ---------------------------------------------------------------------------

function ScreenInputs({
  idPrefix,
  inch,
  ratio,
  setInch,
  setRatio,
}: {
  idPrefix: 'a' | 'b';
  inch: string;
  ratio: string;
  setInch: (v: string) => void;
  setRatio: (v: string) => void;
}) {
  return (
    <div style={grid}>
      <label>
        {idPrefix === 'a' ? '型（インチ）' : '比べる画面の型（インチ）'}
        <input
          type="number"
          inputMode="decimal"
          min={1}
          step="any"
          value={inch}
          onChange={(e) => setInch(e.target.value)}
          onBlur={() => trackToolUse(SLUG, idPrefix === 'a' ? 'input-inch' : 'input-inch-compare')}
        />
      </label>
      <RatioField
        value={ratio}
        onChange={setRatio}
        onBlur={() => trackToolUse(SLUG, idPrefix === 'a' ? 'input-ratio' : 'input-ratio-compare')}
      />
    </div>
  );
}

function ScreenTab({
  inch,
  ratio,
  setInch,
  setRatio,
}: {
  inch: string;
  ratio: string;
  setInch: (v: string) => void;
  setRatio: (v: string) => void;
}) {
  const [res, setRes] = useState('');
  const [resW, setResW] = useState('');
  const [resH, setResH] = useState('');
  const [comparing, setComparing] = useState(false);
  const [inch2, setInch2] = useState('34');
  const [ratio2, setRatio2] = useState('21:9');

  const a = screenSize(Number(inch), ratio);
  const b = comparing ? screenSize(Number(inch2), ratio2) : null;

  const preset = PRESET_RESOLUTIONS.find((r) => `${r.w}x${r.h}` === res);
  const rw = preset ? preset.w : res === CUSTOM ? Number(resW) : 0;
  const rh = preset ? preset.h : res === CUSTOM ? Number(resH) : 0;
  const p = a ? ppi(a.inch, rw, rh) : null;
  const pitch = a ? dotPitchMm(a.inch, rw, rh) : null;

  return (
    <>
      <ScreenInputs idPrefix="a" inch={inch} ratio={ratio} setInch={setInch} setRatio={setRatio} />
      <div style={{ ...grid, marginTop: 12 }}>
        <label>
          解像度（任意）
          <select
            value={res}
            onChange={(e) => {
              setRes(e.target.value);
              trackToolUse(SLUG, 'input-resolution');
            }}
          >
            <option value="">指定しない</option>
            {PRESET_RESOLUTIONS.map((r) => (
              <option key={r.label} value={`${r.w}x${r.h}`}>
                {r.label}
              </option>
            ))}
            <option value={CUSTOM}>自由入力</option>
          </select>
        </label>
        {res === CUSTOM && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
            <label style={{ flex: 1 }}>
              横(px)
              <input type="number" inputMode="numeric" min={1} value={resW} onChange={(e) => setResW(e.target.value)} />
            </label>
            <label style={{ flex: 1 }}>
              縦(px)
              <input type="number" inputMode="numeric" min={1} value={resH} onChange={(e) => setResH(e.target.value)} />
            </label>
          </div>
        )}
      </div>

      {a ? (
        <div style={{ marginTop: 16 }}>
          <div style={answerLabel}>
            {a.inch}型（{a.ratio.w}:{a.ratio.h}）の画面
          </div>
          <div style={{ ...answerBig, fontSize: 'var(--fs-lg)' }}>
            横 {fmt(a.widthCm)}cm × 縦 {fmt(a.heightCm)}cm
          </div>
          <ScreenDiagram a={a} b={b} />
          <table style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th></th>
                <th>{a.inch}型 {a.ratio.w}:{a.ratio.h}</th>
                {b && (
                  <th>
                    {b.inch}型 {b.ratio.w}:{b.ratio.h}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th style={{ textAlign: 'left' }}>横</th>
                <td>{fmt(a.widthCm)}cm</td>
                {b && <td>{fmt(b.widthCm)}cm</td>}
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>縦</th>
                <td>{fmt(a.heightCm)}cm</td>
                {b && <td>{fmt(b.heightCm)}cm</td>}
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>対角</th>
                <td>{fmt(a.diagonalCm)}cm</td>
                {b && <td>{fmt(b.diagonalCm)}cm</td>}
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>面積</th>
                <td>{fmt(a.areaCm2, 0)}cm²</td>
                {b && <td>{fmt(b.areaCm2, 0)}cm²</td>}
              </tr>
              {p !== null && pitch !== null && (
                <tr>
                  <th style={{ textAlign: 'left' }}>画素密度</th>
                  <td>
                    {fmt(p)}ppi（ドットピッチ {fmt(pitch, 3)}mm）
                  </td>
                  {b && <td>—</td>}
                </tr>
              )}
              <tr>
                <th style={{ textAlign: 'left' }}>視聴距離の目安</th>
                <td>
                  フルHD 約{fmt(viewingDistance(a.inch, a.ratio, 'fhd')! / 100, 1)}m・4K 約
                  {fmt(viewingDistance(a.inch, a.ratio, '4k')! / 100, 1)}m
                </td>
                {b && (
                  <td>
                    フルHD 約{fmt(viewingDistance(b.inch, b.ratio, 'fhd')! / 100, 1)}m・4K 約
                    {fmt(viewingDistance(b.inch, b.ratio, '4k')! / 100, 1)}m
                  </td>
                )}
              </tr>
            </tbody>
          </table>
          {b && (
            <p className="panel" style={{ margin: '12px 0 0', fontSize: 'var(--fs-md)' }}>
              {compareSentence(a, b)}
            </p>
          )}
          <p style={{ margin: '10px 0 0', fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
            型は画面の見える部分の対角です。スタンド・ふちを含む外形は製品の仕様表で確認してください。視聴距離は画面の高さの{VIEWING_DISTANCE_H.fhd}倍（フルHD）・{VIEWING_DISTANCE_H['4k']}倍（4K）の目安です。
          </p>
        </div>
      ) : (
        <p style={{ marginTop: 14, fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
          型に0より大きい数値、縦横比に「16:9」のような2つの正の数を入れてください。
        </p>
      )}

      <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
        {comparing ? (
          <>
            <ScreenInputs idPrefix="b" inch={inch2} ratio={ratio2} setInch={setInch2} setRatio={setRatio2} />
            <button type="button" className="btn btn-outline" style={{ marginTop: 10 }} onClick={() => setComparing(false)}>
              比べる画面を消す
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              // 比べる側は「同じ高さの別の縦横比」で開く（27型 16:9 → 34型 21:9）
              const c = a ? sameHeightCounterpart(a.inch, a.ratio) : null;
              if (c) {
                setInch2(String(c.inch));
                setRatio2(c.ratio);
              }
              setComparing(true);
              trackToolUse(SLUG, 'compare-add');
            }}
          >
            ＋ 2つ目の画面と比べる
          </button>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// タブ：置けるか
// ---------------------------------------------------------------------------

function FitTab({
  width,
  height,
  ratio,
  bezel,
  setWidth,
  setHeight,
  setRatio,
  setBezel,
}: {
  width: string;
  height: string;
  ratio: string;
  bezel: string;
  setWidth: (v: string) => void;
  setHeight: (v: string) => void;
  setRatio: (v: string) => void;
  setBezel: (v: string) => void;
}) {
  const h = height.trim() === '' ? undefined : Number(height);
  const result = maxInchFor(Number(width), h, ratio, bezel.trim() === '' ? Number.NaN : Number(bezel));
  const screen = result && result.maxInch > 0 ? screenSize(result.maxInch, ratio) : null;
  const b = Number(bezel);
  return (
    <>
      <div style={grid}>
        <label>
          置き場所の幅（cm）
          <input
            type="number"
            inputMode="decimal"
            min={1}
            step="any"
            value={width}
            onChange={(e) => setWidth(e.target.value)}
            onBlur={() => trackToolUse(SLUG, 'input-fit-width')}
          />
        </label>
        <label>
          高さ（cm・任意）
          <input
            type="number"
            inputMode="decimal"
            min={1}
            step="any"
            value={height}
            placeholder="例 80"
            onChange={(e) => setHeight(e.target.value)}
            onBlur={() => trackToolUse(SLUG, 'input-fit-height')}
          />
        </label>
        <RatioField value={ratio} onChange={setRatio} onBlur={() => trackToolUse(SLUG, 'input-fit-ratio')} />
        <label>
          ふちの太さ（cm）
          <input
            type="number"
            inputMode="decimal"
            min={BEZEL_MIN_CM}
            max={BEZEL_MAX_CM}
            step="0.1"
            value={bezel}
            onChange={(e) => setBezel(e.target.value)}
            onBlur={() => trackToolUse(SLUG, 'input-fit-bezel')}
          />
        </label>
      </div>

      {result ? (
        <div style={{ marginTop: 16 }}>
          <div style={answerLabel}>画面の外形が収まる最大の型（目安）</div>
          <div style={answerBig}>{result.maxInch > 0 ? `${result.maxInch}型` : '収まる型がありません'}</div>
          {result.maxInch > 0 && (
            <p style={{ margin: '4px 0 0', fontSize: 'var(--fs-md)' }}>
              {result.maxCommonInch !== null ? (
                <>
                  よく売られている型（24・27・32・40・43・50・55・65・75・85）のうちでは <strong>{result.maxCommonInch}型</strong>
                  まで。
                </>
              ) : (
                <>よく売られている型（24型〜）は収まりません。</>
              )}
              {result.limitedBy === 'height' ? '（高さで決まっています）' : ''}
            </p>
          )}
          <p className="panel" style={{ margin: '10px 0 0', fontSize: 'var(--fs-sm)' }}>
            ふち{Number.isFinite(b) ? fmt(b) : ''}cmだけを足した外形で計算しています。スタンド・脚を含む外形と奥行きは製品の仕様表で確認してください。
            {h !== undefined && ' 高さにはスタンドの分が入っていません。置き台に載せる場合は、スタンドの高さを引いた値を入れてください。'}
          </p>
          {screen && <ScreenDiagram a={screen} />}
        </div>
      ) : (
        <p style={{ marginTop: 14, fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
          幅に0より大きい数値、ふちに{BEZEL_MIN_CM}〜{BEZEL_MAX_CM}cmを入れてください。
        </p>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

export default function Calculator() {
  const [tab, setTab] = useState<Tab>('screen');
  const [ready, setReady] = useState(false);
  // 長さ
  const [value, setValue] = useState('1');
  const [unit, setUnit] = useState<LengthUnit>('inch');
  // 画面サイズ
  const [inch, setInch] = useState('55');
  const [ratio, setRatio] = useState('16:9');
  // 置けるか
  const [width, setWidth] = useState('120');
  const [height, setHeight] = useState('');
  const [fitRatio, setFitRatio] = useState('16:9');
  const [bezel, setBezel] = useState('1');

  // URL のクエリを読む（マウント後に1回。useSearchParams は使わない）
  useEffect(() => {
    const q = readInchQuery(window.location.search);
    setTab(q.tab);
    if (q.value !== undefined) setValue(q.value);
    if (q.unit) setUnit(q.unit);
    if (q.tab === 'fit') {
      if (q.ratio) setFitRatio(q.ratio);
    } else if (q.ratio) {
      setRatio(q.ratio);
    }
    if (q.inch !== undefined) setInch(q.inch);
    if (q.width !== undefined) setWidth(q.width);
    if (q.height !== undefined) setHeight(q.height);
    if (q.bezel !== undefined) setBezel(q.bezel);
    setReady(true);
  }, []);

  // 共有用の URL（アドレスバーを書き換えるだけ。値は送らない）
  useEffect(() => {
    if (!ready) return;
    const qs = buildInchQuery({
      tab,
      value,
      unit,
      inch,
      ratio: tab === 'fit' ? fitRatio : ratio,
      width,
      height,
      bezel,
    });
    window.history.replaceState(window.history.state, '', qs + window.location.hash);
  }, [ready, tab, value, unit, inch, ratio, width, height, fitRatio, bezel]);

  return (
    <div className="card">
      <div role="tablist" aria-label="何を変換するか" style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
        {TAB_LABELS.map(([t, text]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            style={tabStyle(tab === t)}
            onClick={() => {
              setTab(t);
              trackToolUse(SLUG, t === 'length' ? 'tab-length' : t === 'screen' ? 'tab-screen' : 'tab-fit');
            }}
          >
            {text}
          </button>
        ))}
      </div>
      {tab === 'length' && <LengthTab value={value} unit={unit} setValue={setValue} setUnit={setUnit} />}
      {tab === 'screen' && <ScreenTab inch={inch} ratio={ratio} setInch={setInch} setRatio={setRatio} />}
      {tab === 'fit' && (
        <FitTab
          width={width}
          height={height}
          ratio={fitRatio}
          bezel={bezel}
          setWidth={setWidth}
          setHeight={setHeight}
          setRatio={setFitRatio}
          setBezel={setBezel}
        />
      )}
    </div>
  );
}
