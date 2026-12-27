'use client';

import { useEffect, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  declinationFor,
  DEFAULT_DECLINATION_PREF,
  defaultEhoYear,
  ehoFor,
  ehoTable,
  etoOf,
  formatDateJa,
  formatMonthDayJa,
  headingDiff,
  headingFromAlpha,
  headingFromWebkit,
  isAligned,
  PREF_DECLINATIONS,
  selectableYears,
  sensorToTrue,
  setsubunFor,
  todayJst,
  trueToMagnetic,
} from '@/lib/eho';

const SLUG = 'eho';

/** センサーの値がこの時間内に1つも来なければ「使えない端末」とみなす */
const SENSOR_TIMEOUT_MS = 3000;

type CompassState = 'idle' | 'running' | 'denied' | 'unsupported';

/** iOS Safari の DeviceOrientationEvent（requestPermission と webkitCompassHeading を持つ） */
interface IosOrientationEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}
type OrientationCtor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

function screenAngle(): number {
  if (typeof window === 'undefined') return 0;
  return window.screen?.orientation?.angle ?? 0;
}

/** 方位の円（N を上に固定）。恵方の方位角に矢印 */
function Dial({ azimuth }: { azimuth: number }) {
  const size = 104;
  const c = size / 2;
  const r = 40;
  const label = (text: string, deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return (
      <text
        key={text}
        x={c + (r + 10) * Math.sin(rad)}
        y={c - (r + 10) * Math.cos(rad)}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={13}
        fontWeight={text === 'N' ? 700 : 400}
        fill={text === 'N' ? 'var(--danger-fg)' : 'var(--muted)'}
      >
        {text}
      </text>
    );
  };
  return (
    <svg style={{ flex: 'none' }} width={size + 24} height={size + 24} viewBox={`-12 -12 ${size + 24} ${size + 24}`} role="img" aria-label={`真北から時計回りに${azimuth}°の方向`}>
      <circle cx={c} cy={c} r={r} fill="var(--surface)" stroke="var(--border)" strokeWidth={2} />
      {Array.from({ length: 24 }, (_, i) => {
        const rad = (i * 15 * Math.PI) / 180;
        const inner = i % 6 === 0 ? r - 10 : r - 5;
        return (
          <line
            key={i}
            x1={c + inner * Math.sin(rad)}
            y1={c - inner * Math.cos(rad)}
            x2={c + r * Math.sin(rad)}
            y2={c - r * Math.cos(rad)}
            stroke="var(--line)"
            strokeWidth={i % 6 === 0 ? 2 : 1}
          />
        );
      })}
      {label('N', 0)}
      {label('E', 90)}
      {label('S', 180)}
      {label('W', 270)}
      <g transform={`rotate(${azimuth} ${c} ${c})`}>
        <line x1={c} y1={c} x2={c} y2={c - r + 16} stroke="var(--accent)" strokeWidth={4} strokeLinecap="round" />
        <polygon points={`${c},${c - r + 4} ${c - 9},${c - r + 20} ${c + 9},${c - r + 20}`} fill="var(--accent)" />
      </g>
      <circle cx={c} cy={c} r={5} fill="var(--accent)" />
    </svg>
  );
}

/** 「いまの向き」から見た恵方（上＝正面）。diff は正なら右回り */
function TurnArrow({ diff, aligned }: { diff: number; aligned: boolean }) {
  const color = aligned ? 'var(--ok-fg)' : 'var(--accent)';
  return (
    <svg width={96} height={96} viewBox="0 0 96 96" aria-hidden="true">
      <circle cx={48} cy={48} r={44} fill="none" stroke="var(--border)" strokeWidth={2} />
      <g transform={`rotate(${diff} 48 48)`}>
        <line x1={48} y1={64} x2={48} y2={20} stroke={color} strokeWidth={6} strokeLinecap="round" />
        <polygon points="48,8 36,26 60,26" fill={color} />
      </g>
    </svg>
  );
}

export default function Calculator({ initialYear }: { initialYear: number }) {
  // 既定の年はビルド時の値で描き、マウント後にクライアントの今日で選び直す（仕様書「入力」1）
  const [today, setToday] = useState<string | null>(null);
  const [year, setYear] = useState(initialYear);
  const [pref, setPref] = useState(DEFAULT_DECLINATION_PREF);
  const [compassAvailable, setCompassAvailable] = useState(false);
  const [compass, setCompass] = useState<CompassState>('idle');
  const [heading, setHeading] = useState<number | null>(null);
  const alignedSent = useRef(false);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const t = todayJst(new Date());
    setToday(t);
    setYear(defaultEhoYear(t));
    // 方位センサーが取れそうな端末だけボタンを出す（PC では隠す）
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const ctor = (window as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
    const hasSensorApi =
      'ondeviceorientationabsolute' in window || (ctor !== undefined && typeof ctor.requestPermission === 'function');
    setCompassAvailable(coarse && hasSensorApi);
    return () => stopRef.current?.();
  }, []);

  const years = selectableYears(today ?? `${initialYear - 1}-12-31`);
  if (!years.includes(year)) years.push(year);
  years.sort((a, b) => a - b);

  const eho = ehoFor(year);
  const s = setsubunFor(year);
  const decl = declinationFor(pref);
  const magnetic = Math.round(trueToMagnetic(eho.azimuth, decl.declination));
  const diff = heading === null ? null : headingDiff(eho.azimuth, heading);
  const aligned = diff !== null && isAligned(diff);
  // センサーの換算に使う偏角。都道府県を変えたら次の値から効く（リスナーを付け直さない）
  const declRef = useRef(decl.declination);
  declRef.current = decl.declination;

  useEffect(() => {
    if (aligned && !alignedSent.current) {
      alignedSent.current = true;
      trackToolUse(SLUG, 'compass-aligned');
    }
  }, [aligned]);

  async function startCompass() {
    trackToolUse(SLUG, 'compass-start');
    const ctor = (window as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
    if (ctor && typeof ctor.requestPermission === 'function') {
      // iOS：ボタン押下の中で権限を求める（押さないとセンサーを読まない）
      try {
        const res = await ctor.requestPermission();
        if (res !== 'granted') {
          setCompass('denied');
          return;
        }
      } catch {
        setCompass('denied');
        return;
      }
    }

    let received = false;
    const onIos = (e: Event) => {
      const ev = e as IosOrientationEvent;
      if (typeof ev.webkitCompassHeading !== 'number') return;
      received = true;
      setHeading(sensorToTrue(headingFromWebkit(ev.webkitCompassHeading, screenAngle()), 'ios', declRef.current));
    };
    const onAbsolute = (e: Event) => {
      const ev = e as DeviceOrientationEvent;
      if (ev.alpha === null || ev.alpha === undefined) return;
      received = true;
      setHeading(sensorToTrue(headingFromAlpha(ev.alpha, screenAngle()), 'android', declRef.current));
    };
    const useAbsolute = 'ondeviceorientationabsolute' in window;
    if (useAbsolute) window.addEventListener('deviceorientationabsolute', onAbsolute);
    else window.addEventListener('deviceorientation', onIos);
    const stop = () => {
      window.removeEventListener('deviceorientationabsolute', onAbsolute);
      window.removeEventListener('deviceorientation', onIos);
    };
    stopRef.current?.();
    stopRef.current = stop;
    setCompass('running');
    alignedSent.current = false;

    window.setTimeout(() => {
      if (!received) {
        stop();
        setCompass('unsupported');
        setCompassAvailable(false);
        trackToolUse(SLUG, 'compass-unsupported');
      }
    }, SENSOR_TIMEOUT_MS);
  }

  const table = ehoTable(year);

  return (
    <div className="card">
      <div className="field-row">
        <div className="field">
          <label htmlFor="eho-year">年</label>
          <select
            id="eho-year"
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
              trackToolUse(SLUG, 'year-change');
            }}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}年
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="eho-pref">都道府県</label>
          <select id="eho-pref" value={pref} onChange={(e) => setPref(e.target.value)}>
            {PREF_DECLINATIONS.map((p) => (
              <option key={p.pref} value={p.pref}>
                {p.pref}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="panel" aria-live="polite">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Dial azimuth={eho.azimuth} />
          <div style={{ flex: '1 1 0', minWidth: 0 }}>
            <p style={{ margin: 0 }}>{year}年の恵方は</p>
            <p style={{ margin: '0 0 2px' }}>
              <strong style={{ fontSize: 'var(--fs-lg)' }}>{eho.label}</strong>
            </p>
            <p className="hint" style={{ margin: 0 }}>
              「{eho.key}」の方角・真北から時計回りに {eho.azimuth}°
            </p>
            {compassAvailable && compass !== 'running' && (
              <button
                type="button"
                onClick={startCompass}
                style={{
                  width: 'auto',
                  marginTop: 8,
                  padding: '8px 14px',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--accent)',
                  color: 'var(--on-accent)',
                  fontWeight: 700,
                }}
              >
                コンパスで向く
              </button>
            )}
          </div>
        </div>
        {compass === 'running' && (
          <div style={{ textAlign: 'center', marginTop: 8 }}>
            {diff === null ? (
              <p className="hint">センサーの値を待っています…</p>
            ) : (
              <>
                <TurnArrow diff={diff} aligned={aligned} />
                <p style={{ margin: '4px 0 0', fontWeight: 700 }}>
                  {aligned
                    ? '恵方を向いています'
                    : diff > 0
                      ? `右へ ${Math.round(diff)}°`
                      : `左へ ${Math.round(-diff)}°`}
                </p>
              </>
            )}
          </div>
        )}
        {compass === 'denied' && (
          <p className="hint" role="alert">
            方位センサーの利用が許可されませんでした。方位磁石の角度で合わせてください。
          </p>
        )}
        {compass === 'unsupported' && (
          <p className="hint" role="alert">
            この端末では方位センサーの値が取れませんでした。方位磁石の角度で合わせてください。
          </p>
        )}

        <dl className="kv" style={{ marginTop: 8 }}>
          <dt>節分</dt>
          <dd>
            {s ? (
              <>
                <strong>{formatDateJa(s.setsubun)}</strong>（立春の前日。立春は{formatMonthDayJa(s.risshun)}）
              </>
            ) : (
              <>{year}年の節分の日付は、{year - 1}年2月の暦要項の発表後に載せます</>
            )}
          </dd>
          <dt>方位磁石で合わせるなら</dt>
          <dd>
            {decl.pref}では方位磁石の <strong>約 {magnetic}°</strong>（磁北から時計回り）
          </dd>
        </dl>
        <p className="hint" style={{ margin: '6px 0 0' }}>
          偏角は国土地理院の近似式（2020.0年値）による目安です。センサーの値は送信も保存もしません。
        </p>
      </div>

      <h3 style={{ marginTop: 16 }}>前後の年の恵方と節分</h3>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>年</th>
              <th>干支</th>
              <th>恵方</th>
              <th>方位角</th>
              <th>節分</th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.year} style={r.year === year ? { fontWeight: 700 } : undefined}>
                <td>{r.year}年</td>
                <td>{r.eto}</td>
                <td>{r.eho.label}</td>
                <td>{r.eho.azimuth}°</td>
                <td>{r.setsubun ? formatDateJa(r.setsubun) : '暦要項の発表待ち'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
