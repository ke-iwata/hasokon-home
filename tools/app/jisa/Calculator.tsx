'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CITIES,
  CITY_BY_SLUG,
  CITY_SLUGS,
  DEFAULT_BASE,
  DEFAULT_CITIES,
  MAX_CITIES,
  searchCities,
  type City,
  type Region,
} from '@/lib/jisa-cities';
import {
  JAPAN_TZ,
  MINUTE_MS,
  SLOTS_PER_DAY,
  SLOT_MINUTES,
  WEEKDAYS_JA,
  arrivalEpoch,
  dayRelation,
  describeTransition,
  diffMinutes,
  formatCityQuery,
  formatDateJa,
  formatDiff,
  formatHm,
  formatMinuteOfDay,
  formatUtcOffset,
  isDst,
  localDateDiff,
  meetingAxisDate,
  meetingSlots,
  nextTransition,
  offsetMinutes,
  parseCityQuery,
  resolveLocal,
  transitionsInYear,
  wallClockAt,
  type LocalResolution,
} from '@/lib/jisa';
import { trackToolUse } from '@/lib/analytics';
import { DST_REGIONS } from './tables';

/**
 * 時差計算の画面。ロジックは lib/jisa.ts、都市は lib/jisa-cities.ts。
 *
 * 仕様: docs/features/jisa-keisan.md
 *
 * - **時刻はマウントしてから描く。** 静的書き出しなので、描画中に現在時刻を読むと
 *   ビルドの時刻が HTML に焼き付き、ハイドレーションもずれる。マウント前は同じ高さの空欄
 * - **通信しない。** 選んだ都市だけ URL（`?c=`）と端末（localStorage）に残す。時刻は URL に入れない
 * - 「いまの時刻」は 1 分ごとに進める。毎分変わる表示に aria-live は付けない
 */

const SLUG = 'jisa';
const STORAGE_KEY = 'hasokon-jisa-v1';

const REGIONS: Region[] = ['アジア', 'オセアニア・太平洋', '北米', '中南米', 'ヨーロッパ', '中東', 'アフリカ'];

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

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymd = (w: { year: number; month: number; day: number }) => `${w.year}-${pad2(w.month)}-${pad2(w.day)}`;

function parseDateInput(s: string): { year: number; month: number; day: number } | null {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
}

function parseTimeInput(s: string): { hour: number; minute: number } | null {
  const m = s.match(/^(\d{2}):(\d{2})/);
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : null;
}

function resolveInput(date: string, time: string, tz: string): LocalResolution {
  const d = parseDateInput(date);
  const t = parseTimeInput(time);
  if (!d || !t) return { kind: 'invalid' };
  return resolveLocal({ ...d, ...t }, tz);
}

/** マウント後だけ現在時刻を持つ。分の変わり目ごとに進める */
function useNowMinute(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      timer = window.setTimeout(tick, MINUTE_MS - (t % MINUTE_MS) + 50);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

/** 入れ物の幅（px）。会議の帯の目盛りを 390px で 3 時間刻みに間引くため */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function cityLabel(c: City): string {
  return `${c.name}（${c.country}）`;
}

function CitySelect({ id, value, onChange }: { id: string; value: string; onChange: (slug: string) => void }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {REGIONS.map((r) => (
        <optgroup key={r} label={r}>
          {CITIES.filter((c) => c.region === r).map((c) => (
            <option key={c.slug} value={c.slug}>
              {cityLabel(c)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

interface Stored {
  base?: string;
  cities?: string[];
}

function readStored(): Stored {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Stored) : {};
  } catch {
    return {};
  }
}

function writeStored(value: Stored) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // プライベートモードなどで保存できなくても動く
  }
}

type Feature = 'list' | 'meeting' | 'flight';

export default function Calculator() {
  const now = useNowMinute();
  const [baseSlug, setBaseSlug] = useState<string>(DEFAULT_BASE);
  const [citySlugs, setCitySlugs] = useState<string[]>([...DEFAULT_CITIES]);
  const [loaded, setLoaded] = useState(false);

  // 基準の日時（既定はいま）。入力は基準の都市の現地時刻
  const [useCustom, setUseCustom] = useState(false);
  const [customDate, setCustomDate] = useState('');
  const [customTime, setCustomTime] = useState('');
  const [customFold, setCustomFold] = useState<'dst' | 'standard'>('dst');

  const [query, setQuery] = useState('');

  // 会議
  const [hours, setHours] = useState<Record<string, { start: number; end: number }>>({});
  const [includeWeekends, setIncludeWeekends] = useState(false);

  // フライト
  const [depSlug, setDepSlug] = useState('tokyo');
  const [arrSlug, setArrSlug] = useState('honolulu');
  const [depDate, setDepDate] = useState('');
  const [depTime, setDepTime] = useState('10:00');
  const [flightH, setFlightH] = useState('7');
  const [flightM, setFlightM] = useState('0');
  const [depFold, setDepFold] = useState<'dst' | 'standard'>('dst');

  const tracked = useRef(new Set<Feature>());
  const track = useCallback(
    (feature: Feature) => {
      if (tracked.current.has(feature)) return;
      tracked.current.add(feature);
      // 送るのは使った機能と都市の数だけ（都市名の組み合わせは送らない）
      trackToolUse(SLUG, `${feature}-cities-${Math.min(citySlugs.length, MAX_CITIES)}`);
    },
    [citySlugs.length],
  );

  // マウント時：URL → 端末の保存 → 既定の順に読む
  useEffect(() => {
    const stored = readStored();
    const fromUrl = parseCityQuery(new URLSearchParams(window.location.search).get('c'), CITY_SLUGS, MAX_CITIES);
    const fromStore = Array.isArray(stored.cities) ? parseCityQuery(stored.cities.join(','), CITY_SLUGS, MAX_CITIES) : [];
    if (fromUrl.length) setCitySlugs(fromUrl);
    else if (fromStore.length) setCitySlugs(fromStore);
    if (stored.base && CITY_SLUGS.has(stored.base)) setBaseSlug(stored.base);
    setLoaded(true);
  }, []);

  // 選んだ都市を残す（時刻は残さない）
  useEffect(() => {
    if (!loaded) return;
    writeStored({ base: baseSlug, cities: citySlugs });
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('c', formatCityQuery(citySlugs));
      window.history.replaceState(null, '', url.toString());
    } catch {
      // 失敗しても表示には関係ない
    }
  }, [loaded, baseSlug, citySlugs]);

  const base = CITY_BY_SLUG.get(baseSlug) ?? CITY_BY_SLUG.get(DEFAULT_BASE)!;

  // マウント後、日付の入力欄の既定値を「いま」の日付に
  useEffect(() => {
    if (now === null) return;
    if (!customDate) {
      const w = wallClockAt(now, base.tz);
      setCustomDate(ymd(w));
      setCustomTime(formatHm(w));
    }
    if (!depDate) {
      const dep = CITY_BY_SLUG.get(depSlug);
      if (dep) setDepDate(ymd(wallClockAt(now, dep.tz)));
    }
  }, [now, base.tz, customDate, depDate, depSlug]);

  const customResolution = useMemo(
    () => (useCustom ? resolveInput(customDate, customTime, base.tz) : null),
    [useCustom, customDate, customTime, base.tz],
  );

  /** 基準の瞬間。マウント前・入力が読めないときは null */
  const ref: number | null = useMemo(() => {
    if (now === null) return null;
    if (!useCustom || !customResolution) return now;
    if (customResolution.kind === 'ok') return customResolution.epoch;
    if (customResolution.kind === 'ambiguous') {
      return customFold === 'dst' ? customResolution.dst : customResolution.standard;
    }
    return null;
  }, [now, useCustom, customResolution, customFold]);

  const cities = citySlugs.map((s) => CITY_BY_SLUG.get(s)).filter((c): c is City => !!c);

  const addCity = (slug: string) => {
    if (citySlugs.includes(slug) || citySlugs.length >= MAX_CITIES) return;
    setCitySlugs([...citySlugs, slug]);
    setQuery('');
    track('list');
  };
  const removeCity = (slug: string) => {
    setCitySlugs(citySlugs.filter((s) => s !== slug));
    track('list');
  };

  const suggestions = useMemo(() => searchCities(query, citySlugs, 8), [query, citySlugs]);

  // 会議の参加者：基準の都市＋比べる都市（重複なし）
  // 検索欄の入力のたびに会議の帯（96 刻み×都市数）を計算し直さないよう、参加者は memo する
  const citiesKey = citySlugs.join(',');
  const meetingCities = useMemo(
    () => [base, ...citiesKey.split(',').map((s) => CITY_BY_SLUG.get(s)).filter((c): c is City => !!c && c.slug !== base.slug)],
    [base, citiesKey],
  );
  const hoursOf = useCallback((slug: string) => hours[slug] ?? { start: 9 * 60, end: 18 * 60 }, [hours]);

  return (
    <div className="card">
      {/* ─── 基準 ─── */}
      <div className="field-row">
        <div className="field">
          <label htmlFor="jisa-base">基準の都市</label>
          <CitySelect
            id="jisa-base"
            value={base.slug}
            onChange={(s) => {
              setBaseSlug(s);
              track('list');
            }}
          />
        </div>
        <div className="field">
          <span className="field-label" style={{ display: 'block', marginBottom: 6, fontWeight: 600, fontSize: 'var(--fs-sm)' }}>
            基準の日時
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={buttonStyle(!useCustom)} aria-pressed={!useCustom} onClick={() => setUseCustom(false)}>
              いま
            </button>
            <button
              type="button"
              style={buttonStyle(useCustom)}
              aria-pressed={useCustom}
              onClick={() => {
                setUseCustom(true);
                track('list');
              }}
            >
              日時を指定
            </button>
          </div>
        </div>
      </div>

      {useCustom && (
        <div className="field-row">
          <div className="field">
            <label htmlFor="jisa-date">日付（{base.name}の現地）</label>
            <input id="jisa-date" type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="jisa-time">時刻（{base.name}の現地）</label>
            <input id="jisa-time" type="time" value={customTime} onChange={(e) => setCustomTime(e.target.value)} />
          </div>
        </div>
      )}
      {useCustom && customResolution && (
        <FoldNotice resolution={customResolution} fold={customFold} onFold={setCustomFold} name="jisa-custom-fold" />
      )}

      {/* ─── 一覧 ─── */}
      <h2 style={{ fontSize: '1.05rem', marginTop: 20 }}>世界の時刻</h2>
      <div>
        <CityRow city={base} isBase baseTz={base.tz} at={ref} />
        {base.slug !== 'tokyo' && !citySlugs.includes('tokyo') && (
          <CityRow city={CITY_BY_SLUG.get('tokyo')!} baseTz={base.tz} at={ref} japanColumn />
        )}
        {cities
          .filter((c) => c.slug !== base.slug)
          .map((c) => (
            <CityRow key={c.slug} city={c} baseTz={base.tz} at={ref} onRemove={() => removeCity(c.slug)} />
          ))}
      </div>

      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="jisa-search">
          都市を足す（{cities.length}/{MAX_CITIES}）
        </label>
        <input
          id="jisa-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="例：ニューヨーク／london／インド"
          disabled={cities.length >= MAX_CITIES}
          autoComplete="off"
          aria-describedby="jisa-search-hint"
        />
        <p className="hint" id="jisa-search-hint" style={{ margin: '4px 0 0' }}>
          日本語・英語・国名で探せます。比べる都市は {MAX_CITIES} つまでです。
        </p>
        {suggestions.length > 0 && (
          <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0', border: '1px solid var(--border)', borderRadius: 8 }}>
            {suggestions.map((c) => (
              <li key={c.slug}>
                <button
                  type="button"
                  onClick={() => addCity(c.slug)}
                  style={{
                    display: 'block',
                    width: '100%',
                    minHeight: 44,
                    textAlign: 'left',
                    padding: '8px 12px',
                    background: 'var(--surface)',
                    border: 'none',
                    borderBottom: '1px solid var(--border)',
                    color: 'var(--text)',
                    fontSize: 'var(--fs-sm)',
                    cursor: 'pointer',
                  }}
                >
                  {cityLabel(c)}
                  <span className="hint" style={{ marginLeft: 8 }}>
                    {c.en}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ─── 会議の候補帯 ─── */}
      <h2 style={{ fontSize: '1.05rem', marginTop: 28 }}>会議の候補時間</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        日本時間のその日の 24 時間に、各都市の勤務時間を並べます。全員が勤務時間内の帯が候補です。
        {includeWeekends ? '' : '現地が土曜・日曜の時間は候補から外しています。'}祝日は扱いません。
      </p>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
        <input
          type="checkbox"
          checked={includeWeekends}
          onChange={(e) => {
            setIncludeWeekends(e.target.checked);
            track('meeting');
          }}
          style={{ width: 20, height: 20 }}
        />
        週末も含める
      </label>
      <details style={{ margin: '8px 0' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700, minHeight: 44, display: 'flex', alignItems: 'center' }}>
          勤務時間を変える（既定 9:00〜18:00）
        </summary>
        {meetingCities.map((c) => {
          const h = hoursOf(c.slug);
          const set = (patch: Partial<{ start: number; end: number }>) => {
            const next = { ...h, ...patch };
            if (next.end <= next.start) return;
            setHours({ ...hours, [c.slug]: next });
            track('meeting');
          };
          return (
            <div key={c.slug} className="field-row" style={{ alignItems: 'end', marginTop: 8 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor={`jisa-h-start-${c.slug}`}>{c.name}：始まり</label>
                <select id={`jisa-h-start-${c.slug}`} value={h.start} onChange={(e) => set({ start: Number(e.target.value) })}>
                  {Array.from({ length: 48 }, (_, i) => i * 30).map((m) => (
                    <option key={m} value={m} disabled={m >= h.end}>
                      {formatMinuteOfDay(m)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor={`jisa-h-end-${c.slug}`}>終わり</label>
                <select id={`jisa-h-end-${c.slug}`} value={h.end} onChange={(e) => set({ end: Number(e.target.value) })}>
                  {Array.from({ length: 48 }, (_, i) => (i + 1) * 30).map((m) => (
                    <option key={m} value={m} disabled={m <= h.start}>
                      {formatMinuteOfDay(m)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          );
        })}
      </details>
      <MeetingBand at={ref} cities={meetingCities} hoursOf={hoursOf} includeWeekends={includeWeekends} />

      {/* ─── フライト ─── */}
      <h2 style={{ fontSize: '1.05rem', marginTop: 28 }}>フライトの到着時刻</h2>
      <div className="field-row">
        <div className="field">
          <label htmlFor="jisa-dep">出発地</label>
          <CitySelect
            id="jisa-dep"
            value={depSlug}
            onChange={(s) => {
              setDepSlug(s);
              track('flight');
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="jisa-arr">到着地</label>
          <CitySelect
            id="jisa-arr"
            value={arrSlug}
            onChange={(s) => {
              setArrSlug(s);
              track('flight');
            }}
          />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="jisa-dep-date">出発の日付（現地）</label>
          <input
            id="jisa-dep-date"
            type="date"
            value={depDate}
            onChange={(e) => setDepDate(e.target.value)}
            onBlur={() => track('flight')}
          />
        </div>
        <div className="field">
          <label htmlFor="jisa-dep-time">出発の時刻（現地）</label>
          <input
            id="jisa-dep-time"
            type="time"
            value={depTime}
            onChange={(e) => setDepTime(e.target.value)}
            onBlur={() => track('flight')}
          />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="jisa-fh">飛行時間（時間）</label>
          <input
            id="jisa-fh"
            type="number"
            inputMode="numeric"
            min={0}
            max={30}
            value={flightH}
            onChange={(e) => setFlightH(e.target.value)}
            onBlur={() => track('flight')}
            placeholder="例：7"
          />
        </div>
        <div className="field">
          <label htmlFor="jisa-fm">（分）</label>
          <input
            id="jisa-fm"
            type="number"
            inputMode="numeric"
            min={0}
            max={59}
            value={flightM}
            onChange={(e) => setFlightM(e.target.value)}
            onBlur={() => track('flight')}
            placeholder="例：30"
          />
        </div>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        飛行時間は航空券・時刻表に書かれた時間を入れてください（便ごとに違うので、このツールには例の値を置いていません）。
      </p>
      <FlightResult
        depSlug={depSlug}
        arrSlug={arrSlug}
        depDate={depDate}
        depTime={depTime}
        flightH={flightH}
        flightM={flightM}
        fold={depFold}
        onFold={setDepFold}
      />

      {/* ─── 夏時間の表（年ごとの日付） ─── */}
      <DstTable at={ref} />

      <p className="hint" style={{ marginTop: 16 }}>
        計算はすべてこの端末の中（ブラウザ）で行い、どこにも送信しません。選んだ都市だけを、次に開いたときのためにこの端末と URL に残します。
        各国の制度変更はブラウザのデータに依存します。航空券・会議の確定は相手先の案内で確かめてください。
      </p>
    </div>
  );
}

/** 存在しない時刻・2回ある時刻の注記と選択 */
function FoldNotice({
  resolution,
  fold,
  onFold,
  name,
}: {
  resolution: LocalResolution;
  fold: 'dst' | 'standard';
  onFold: (f: 'dst' | 'standard') => void;
  name: string;
}) {
  if (resolution.kind === 'gap') {
    return <div className="note">この時刻はサマータイムの切り替えで存在しません（時計が1時間進められて飛ばされる時刻です）。前後の時刻を入れてください。</div>;
  }
  if (resolution.kind === 'invalid') {
    return <div className="note">日付と時刻を入れてください。</div>;
  }
  if (resolution.kind === 'ambiguous') {
    return (
      <div className="note">
        この時刻はサマータイムの終わりの切り替えで<strong>2回あります</strong>。どちらの時刻か選んでください。
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          {(
            [
              ['dst', '1回目（夏時間）'],
              ['standard', '2回目（標準時）'],
            ] as const
          ).map(([f, label]) => (
            <label key={f} style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 44 }}>
              <input type="radio" name={name} checked={fold === f} onChange={() => onFold(f)} />
              {label}
            </label>
          ))}
        </div>
      </div>
    );
  }
  return null;
}

const TIME_HEIGHT = 32;

function CityRow({
  city,
  baseTz,
  at,
  isBase = false,
  japanColumn = false,
  onRemove,
}: {
  city: City;
  baseTz: string;
  at: number | null;
  isBase?: boolean;
  japanColumn?: boolean;
  onRemove?: () => void;
}) {
  const showJapanDiff = baseTz !== JAPAN_TZ && city.tz !== JAPAN_TZ && !isBase;
  let body: React.ReactNode = (
    <>
      <div style={{ height: TIME_HEIGHT }} aria-hidden="true" />
      <div className="hint" style={{ minHeight: '1.7em' }}>&nbsp;</div>
    </>
  );
  if (at !== null) {
    const w = wallClockAt(at, city.tz);
    const rel = dayRelation(at, baseTz, city.tz);
    const diff = diffMinutes(at, baseTz, city.tz);
    const jpDiff = diffMinutes(at, JAPAN_TZ, city.tz);
    const offset = offsetMinutes(at, city.tz);
    const dst = isDst(at, city.tz);
    const next = nextTransition(at, city.tz);
    let nextText: string | null = null;
    if (next) {
      const beforeDiff = diffMinutes(next.at - MINUTE_MS, isBase ? JAPAN_TZ : baseTz, city.tz);
      const afterDiff = diffMinutes(next.at, isBase ? JAPAN_TZ : baseTz, city.tz);
      const who = isBase || baseTz === JAPAN_TZ ? '日本' : '基準の都市';
      nextText =
        `次の切り替え：${describeTransition(next, city.tz)}。` +
        (beforeDiff !== afterDiff && !(isBase && city.tz === JAPAN_TZ)
          ? `${who}との時差は ${formatDiff(beforeDiff)} → ${formatDiff(afterDiff)}`
          : '');
    }
    body = (
      <>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', minHeight: TIME_HEIGHT }}>
          <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{formatHm(w)}</span>
          <span>{formatDateJa(w)}</span>
          {rel !== 0 && <span className="chip">{rel < 0 ? '前日' : '翌日'}</span>}
          {dst && <span className="chip">サマータイム中</span>}
        </div>
        <div className="hint">
          {isBase ? '基準' : `基準の都市との時差 ${formatDiff(diff)}`}
          {showJapanDiff && `・日本との時差 ${formatDiff(jpDiff)}`}
          {`・${formatUtcOffset(offset)}`}
          {nextText && (
            <>
              <br />
              {nextText}
            </>
          )}
        </div>
      </>
    );
  }
  return (
    <div style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong>
          {city.name}
          <span className="hint" style={{ marginLeft: 6, fontWeight: 400 }}>
            {city.country}
            {isBase && '・基準の都市'}
            {japanColumn && '・日本時間'}
          </span>
        </strong>
        {onRemove && (
          <button type="button" onClick={onRemove} style={{ ...buttonStyle(), padding: '4px 12px' }} aria-label={`${city.name}を外す`}>
            外す
          </button>
        )}
      </div>
      {body}
    </div>
  );
}

function MeetingBand({
  at,
  cities,
  hoursOf,
  includeWeekends,
}: {
  at: number | null;
  cities: City[];
  hoursOf: (slug: string) => { start: number; end: number };
  includeWeekends: boolean;
}) {
  const [boxRef, width] = useWidth<HTMLDivElement>();
  const result = useMemo(() => {
    if (at === null) return null;
    // 日本の土日なら次の月曜を軸にする（週末を含めるときを除く）
    const axis = meetingAxisDate(at, includeWeekends);
    return {
      day: axis,
      ...meetingSlots({
        year: axis.year,
        month: axis.month,
        day: axis.day,
        participants: cities.map((c) => ({ timeZone: c.tz, startMin: hoursOf(c.slug).start, endMin: hoursOf(c.slug).end })),
        includeWeekends,
      }),
    };
  }, [at, cities, hoursOf, includeWeekends]);

  // 390px では 3 時間刻み、それより広ければ 1 時間刻み
  const tickStep = width > 0 && width < 560 ? 3 : 1;
  const ticks = Array.from({ length: 24 / tickStep }, (_, i) => i * tickStep);

  const localRange = (c: City, from: number, to: number) => {
    const a = wallClockAt(from, c.tz);
    const b = wallClockAt(to, c.tz);
    return `${c.name} ${formatHm(a)}〜${formatHm(b)}`;
  };

  return (
    <div ref={boxRef}>
      {result === null ? (
        <div style={{ minHeight: 120 }} aria-hidden="true" />
      ) : (
        <>
          <p style={{ margin: '4px 0 8px' }}>
            日本時間 <strong>{formatDateJa({ ...result.day, hour: 0, minute: 0, second: 0 })}</strong> の 24 時間
            {result.day.shifted && (
              <span className="hint" style={{ display: 'block' }}>
                基準の日が日本の土日なので、次の月曜で出しています。土日で見るときは「週末も含める」を選んでください。
              </span>
            )}
          </p>
          {cities.map((c, idx) => {
            const row = result.grid[idx];
            const weekendDays = [...new Set(row.filter((s) => s.weekday === 0 || s.weekday === 6).map((s) => s.weekday))];
            return (
              <div key={c.slug} style={{ marginBottom: 6 }}>
                <div style={{ fontSize: 'var(--fs-sm)' }}>
                  {c.name}
                  {weekendDays.length > 0 && (
                    <span className="hint" style={{ marginLeft: 6 }}>
                      {weekendDays.map((d) => `現地は${WEEKDAYS_JA[d]}曜`).join('・')}の時間あり
                      {includeWeekends ? '' : '（候補から外しています）'}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', height: 18, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--border)' }}>
                  {row.map((s, i) => {
                    const weekend = s.weekday === 0 || s.weekday === 6;
                    const on = s.inHours && (includeWeekends || !weekend);
                    return (
                      <div
                        key={i}
                        style={{
                          flex: 1,
                          background: on ? 'var(--accent)' : weekend ? 'var(--surface-2)' : 'var(--surface)',
                          opacity: on && weekend ? 0.55 : 1,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div style={{ marginBottom: 6 }}>
            <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 700 }}>全員が勤務時間内</div>
            <div style={{ display: 'flex', height: 26, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--border)' }}>
              {result.ok.map((v, i) => (
                <div key={i} style={{ flex: 1, background: v ? 'var(--accent-strong)' : 'var(--surface)' }} />
              ))}
            </div>
          </div>
          <div style={{ position: 'relative', height: 18, fontSize: 'var(--fs-xs)', color: 'var(--muted)' }} aria-hidden="true">
            {ticks.map((h) => (
              <span
                key={h}
                style={{
                  position: 'absolute',
                  left: `${((h * 60) / SLOT_MINUTES / SLOTS_PER_DAY) * 100}%`,
                  transform: h === 0 ? 'none' : 'translateX(-50%)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {h}
              </span>
            ))}
          </div>

          <div className="panel" aria-live="polite">
            {result.ranges.length > 0 ? (
              <>
                <strong>候補の時間</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                  {result.ranges.map((r) => (
                    <li key={r.startMin}>
                      日本時間 {formatMinuteOfDay(r.startMin)}〜{formatMinuteOfDay(r.endMin)}
                      {cities.some((c) => c.tz !== JAPAN_TZ) && (
                        <>
                          （
                          {cities
                            .filter((c) => c.tz !== JAPAN_TZ)
                            .map((c) => localRange(c, r.startEpoch, r.endEpoch))
                            .join('・')}
                          ）
                        </>
                      )}
                      {r.weekendNotes.length > 0 &&
                        `　${r.weekendNotes.map((n) => `${cities[n.index].name}は現地が${WEEKDAYS_JA[n.weekday]}曜`).join('・')}`}
                    </li>
                  ))}
                </ul>
              </>
            ) : result.best ? (
              <>
                <strong>重なる時間はありません。</strong>
                いちばん負担が少ないのは 日本時間 {formatMinuteOfDay(result.best.startMin)}〜{formatMinuteOfDay(result.best.endMin)}
                {cities.some((c) => c.tz !== JAPAN_TZ) &&
                  `（${cities
                    .filter((c) => c.tz !== JAPAN_TZ)
                    .map((c) => localRange(c, result.best!.startEpoch, result.best!.endEpoch))
                    .join('・')}）`}
                です。勤務時間外にはみ出すのは全員で合計 {result.best.outsideMinutes} 分です。
              </>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

function FlightResult({
  depSlug,
  arrSlug,
  depDate,
  depTime,
  flightH,
  flightM,
  fold,
  onFold,
}: {
  depSlug: string;
  arrSlug: string;
  depDate: string;
  depTime: string;
  flightH: string;
  flightM: string;
  fold: 'dst' | 'standard';
  onFold: (f: 'dst' | 'standard') => void;
}) {
  const dep = CITY_BY_SLUG.get(depSlug);
  const arr = CITY_BY_SLUG.get(arrSlug);
  if (!dep || !arr) return null;
  if (!depDate) return <div style={{ minHeight: 80 }} aria-hidden="true" />;
  const resolution = resolveInput(depDate, depTime, dep.tz);
  const h = Number(flightH || 0);
  const m = Number(flightM || 0);
  // 7.5 のような小数を黙って丸めない（7時間30分のつもりなら「分」の欄に入れてもらう）
  const notInteger = !Number.isInteger(h) || !Number.isInteger(m);
  const badDuration =
    notInteger || !Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0 || m > 59 || h > 30 || (h === 0 && m === 0);
  const depEpoch =
    resolution.kind === 'ok' ? resolution.epoch : resolution.kind === 'ambiguous' ? (fold === 'dst' ? resolution.dst : resolution.standard) : null;
  return (
    <>
      <FoldNotice resolution={resolution} fold={fold} onFold={onFold} name="jisa-dep-fold" />
      {notInteger ? (
        <div className="note">飛行時間は整数で入れてください。7時間30分なら「7」時間と「30」分です（小数は丸めずに止めています）。</div>
      ) : (
        badDuration && <div className="note">飛行時間を入れてください（30時間まで、分は 0〜59）。</div>
      )}
      {depEpoch !== null && !badDuration && (
        <FlightArrival dep={dep} arr={arr} depEpoch={depEpoch} minutes={h * 60 + m} />
      )}
    </>
  );
}

function FlightArrival({ dep, arr, depEpoch, minutes }: { dep: City; arr: City; depEpoch: number; minutes: number }) {
  const arrEpoch = arrivalEpoch(depEpoch, minutes);
  const a = wallClockAt(arrEpoch, arr.tz);
  const jp = wallClockAt(arrEpoch, JAPAN_TZ);
  const dd = localDateDiff(depEpoch, dep.tz, arrEpoch, arr.tz);
  const ddText =
    dd === 0 ? '出発と同じ日付に着きます' : dd < 0 ? `出発日の${dd === -1 ? '前日' : `${-dd}日前`}に着きます（日付変更線を東へ越えるため）` : `出発日の${dd === 1 ? '翌日' : `${dd}日後`}に着きます`;
  return (
    <div className="panel" aria-live="polite">
      <div className="metric">
        <span className="label">{arr.name}に着くのは現地の</span>
        <span className="value">
          {formatDateJa(a)} {formatHm(a)}
        </span>
      </div>
      <p style={{ margin: '6px 0 0', fontWeight: 700 }}>{ddText}</p>
      <dl className="kv" style={{ marginTop: 8 }}>
        <div>
          <dt>そのとき日本時間</dt>
          <dd>
            {formatDateJa(jp)} {formatHm(jp)}
          </dd>
        </div>
        <div>
          <dt>到着地の UTC オフセット</dt>
          <dd>
            {formatUtcOffset(offsetMinutes(arrEpoch, arr.tz))}
            {isDst(arrEpoch, arr.tz) && '（サマータイム中）'}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** サマータイムの期間の表（年ごとの日付）。基準の日付の年と翌年をクライアントで計算する */
function DstTable({ at }: { at: number | null }) {
  const year = at === null ? null : wallClockAt(at, JAPAN_TZ).year;
  const years = year === null ? [] : [year, year + 1];
  return (
    <div style={{ marginTop: 28 }}>
      <h2 style={{ fontSize: '1.05rem' }}>
        {year === null ? 'サマータイムの日付' : `${years[0]}年・${years[1]}年のサマータイム`}
      </h2>
      {year === null ? (
        <div style={{ minHeight: 200 }} aria-hidden="true" />
      ) : (
        <div className="stack-wrap">
          <table className="stack-table">
            <thead>
              <tr>
                <th>地域</th>
                {years.map((y) => (
                  <th key={y}>{y}年</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DST_REGIONS.map((r) => {
                const tz = CITY_BY_SLUG.get(r.city)!.tz;
                return (
                  <tr key={r.id}>
                    <td style={{ textAlign: 'left' }} data-label="地域">
                      {r.label}
                    </td>
                    {years.map((y) => {
                      const items = transitionsInYear(y, tz).map((t) => ({
                        key: t.at,
                        label: t.toDst ? '始まり' : '終わり',
                        text: describeTransition(t, tz).replace(/に(夏時間|標準時)へ$/, ''),
                      }));
                      return (
                        <td key={y} style={{ textAlign: 'left' }} data-label={`${y}年`}>
                          {items.length === 0
                            ? 'なし'
                            : items.map((x) => (
                                <div key={x.key}>
                                  {x.label}：{x.text}
                                </div>
                              ))}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">日付と時刻は現地の時計（切り替える前の時刻）です。この表はお使いのブラウザのタイムゾーンのデータから計算しています。</p>
    </div>
  );
}
