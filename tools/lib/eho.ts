import { PREFECTURE_CAPITALS } from './prefecture-capitals';

/**
 * 恵方 計算機（恵方巻の方角と節分の日）の計算。純関数だけ（DOM / React に依存しない）。
 *
 * - 恵方はその年の十干から**規則で**出す（年ごとの表は持たない）
 * - 節分の日付は国立天文台の暦要項から**転記**する（黄経を自前で計算して推し量らない）
 * - 方位磁石との差（磁気偏角）は国土地理院の近似式（2020.0 年値）で都道府県庁の位置について出す
 * - スマホの方位センサーの値を「真北から時計回りの方位」に直す換算式
 *
 * 仕様: docs/features/eho-setsubun.md
 */

// ───────────────────────── 十干・十二支 ─────────────────────────

export const JIKKAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
export const JUNISHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;

export type Jikkan = (typeof JIKKAN)[number];

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** 0〜360 未満に丸める */
export function mod360(deg: number): number {
  const r = mod(deg, 360);
  // -0 や 360 - ε の丸めで 360 が返らないようにする
  return r === 360 ? 0 : r + 0;
}

/** その年の十干（`(西暦 − 4) mod 10`。0=甲 … 9=癸） */
export function jikkanOf(year: number): Jikkan {
  return JIKKAN[mod(year - 4, 10)];
}

/** その年の干支（十干十二支。2027 → 丁未） */
export function etoOf(year: number): string {
  return `${jikkanOf(year)}${JUNISHI[mod(year - 4, 12)]}`;
}

// ───────────────────────── 恵方 ─────────────────────────

export interface EhoDirection {
  /** 二十四方位の名前（甲・庚・丙・壬） */
  key: '甲' | '庚' | '丙' | '壬';
  /** 方位角（真北から時計回り・度） */
  azimuth: number;
  /** ふだんの言い方 */
  label: string;
}

/** 恵方になる4方位（歳徳神の方位）。二十四方位の甲・庚・丙・壬 */
export const EHO_DIRECTIONS: Record<EhoDirection['key'], EhoDirection> = {
  甲: { key: '甲', azimuth: 75, label: '東北東やや東' },
  庚: { key: '庚', azimuth: 255, label: '西南西やや西' },
  丙: { key: '丙', azimuth: 165, label: '南南東やや南' },
  壬: { key: '壬', azimuth: 345, label: '北北西やや北' },
};

/** 十干 → 恵方（仕様書「恵方の決まり方」の4行の表） */
export const EHO_BY_JIKKAN: Record<Jikkan, EhoDirection['key']> = {
  甲: '甲',
  己: '甲',
  乙: '庚',
  庚: '庚',
  丙: '丙',
  辛: '丙',
  戊: '丙',
  癸: '丙',
  丁: '壬',
  壬: '壬',
};

/**
 * その年の恵方。干支の年は立春で切り替わり、節分の夜に向くのは翌日の立春から始まる年の恵方
 * ＝**同じ西暦の恵方**（2027-02-03 の節分 → 2027 年の恵方）。
 */
export function ehoFor(year: number): EhoDirection {
  return EHO_DIRECTIONS[EHO_BY_JIKKAN[jikkanOf(year)]];
}

// ───────────────────────── 節分（暦要項の転記） ─────────────────────────

export interface SetsubunEntry {
  /** 節分の日付（YYYY-MM-DD） */
  setsubun: string;
  /** 立春の日付（YYYY-MM-DD） */
  risshun: string;
  /** 立春の時刻（H:MM。暦要項に載っている分だけ。無ければ null） */
  risshunTime: string | null;
}

/**
 * 【データ更新箇所】節分の日付（国立天文台 暦要項の二十四節気・雑節から転記）。
 *
 * 国立天文台は毎年 2 月の第1開庁日ごろに翌年の暦要項を官報で公表する。
 * **毎年 2 月上旬に翌年分を1行足す PR を出す**（2028 年分は 2027-02 上旬）。
 * その PR で registry.ts の `updatedAt` を上げ、title・FAQ の年をデプロイで翌年に切り替える。
 * 公表前の年は足さない（日付を推し量らない。境目の年に1日ずれると致命的なため）。
 *
 * 出典：
 * - 令和 9年（2027）暦要項 https://eco.mtk.nao.ac.jp/koyomi/yoko/2027/rekiyou272.html
 * - 令和 8年（2026）暦要項 https://eco.mtk.nao.ac.jp/koyomi/yoko/2026/rekiyou262.html
 * - 令和 7年（2025）暦要項 https://eco.mtk.nao.ac.jp/koyomi/yoko/2025/rekiyou252.html
 */
export const SETSUBUN: Readonly<Record<number, SetsubunEntry>> = {
  2025: { setsubun: '2025-02-02', risshun: '2025-02-03', risshunTime: null },
  2026: { setsubun: '2026-02-03', risshun: '2026-02-04', risshunTime: '5:02' },
  2027: { setsubun: '2027-02-03', risshun: '2027-02-04', risshunTime: '10:46' },
};

/** 節分の日付がデータにある年（昇順） */
export const SETSUBUN_YEARS: readonly number[] = Object.keys(SETSUBUN)
  .map(Number)
  .sort((a, b) => a - b);

/** 暦要項が公表済みの最後の年 */
export const LAST_SETSUBUN_YEAR = SETSUBUN_YEARS[SETSUBUN_YEARS.length - 1];

/** その年の節分（暦要項の転記）。データに無い年は `null`（推し量らない） */
export function setsubunFor(year: number): SetsubunEntry | null {
  return SETSUBUN[year] ?? null;
}

/** 'YYYY-MM-DD' の翌日 */
function nextDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * 画面の既定の年＝「次に来る節分の年」。その年の節分の翌日以降は翌年。
 * 節分の日付がデータに無い年は 2 月4日で切り替える。
 *
 * @param today 'YYYY-MM-DD'（日本時間の今日）
 */
export function defaultEhoYear(today: string): number {
  const y = Number(today.slice(0, 4));
  const s = setsubunFor(y);
  const switchOn = s ? nextDay(s.setsubun) : `${y}-02-04`;
  return today >= switchOn ? y + 1 : y;
}

/** 年のセレクトに出す年。暦要項が公表済みの年と、既定の年（公表前でも恵方は出す） */
export function selectableYears(today: string): number[] {
  const set = new Set<number>(SETSUBUN_YEARS);
  set.add(defaultEhoYear(today));
  return [...set].sort((a, b) => a - b);
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** '2027-02-03' → '2027年2月3日（水）' */
export function formatDateJa(ymd: string, withWeekday = true): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const base = `${y}年${m}月${d}日`;
  if (!withWeekday) return base;
  return `${base}（${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
}

/** '2027-02-03' → '2月3日' */
export function formatMonthDayJa(ymd: string): string {
  const [, m, d] = ymd.split('-').map(Number);
  return `${m}月${d}日`;
}

export interface EhoYearRow {
  year: number;
  eto: string;
  eho: EhoDirection;
  /** 節分の日付。暦要項の公表前なら null */
  setsubun: string | null;
}

/** 前後の年の早見表（中心の年を含む5年分） */
export function ehoTable(center: number, span = 2): EhoYearRow[] {
  const rows: EhoYearRow[] = [];
  for (let y = center - span; y <= center + span; y++) {
    rows.push({ year: y, eto: etoOf(y), eho: ehoFor(y), setsubun: setsubunFor(y)?.setsubun ?? null });
  }
  return rows;
}

// ───────────────────────── 磁気偏角 ─────────────────────────

/**
 * 国土地理院「地磁気値（偏角）の近似式」（2020.0 年値）による**西偏**の角度（度。西が正）。
 *
 * D = 7°57.201′ + 18.750′Δφ − 6.761′Δλ − 0.059′Δφ² − 0.014′ΔφΔλ − 0.579′Δλ²
 * （Δφ = 緯度 − 37°、Δλ = 経度 − 138°。単位は度）
 *
 * https://www.gsi.go.jp/buturisokuchi/menu03_magnetic_chart.html
 */
export function gsiWestDeclination(lat: number, lon: number): number {
  const dp = lat - 37;
  const dl = lon - 138;
  const minutes =
    7 * 60 + 57.201 + 18.75 * dp - 6.761 * dl - 0.059 * dp * dp - 0.014 * dp * dl - 0.579 * dl * dl;
  return minutes / 60;
}

export interface PrefDeclination {
  pref: string;
  city: string;
  /** 偏角（度）。**東偏を正・西偏を負**で持つ（日本はすべて負） */
  declination: number;
}

/** 都道府県庁所在地（47地点）の偏角。モジュールの読み込み時（＝ビルド時）に計算した表 */
export const PREF_DECLINATIONS: readonly PrefDeclination[] = PREFECTURE_CAPITALS.map((p) => ({
  pref: p.pref,
  city: p.city,
  declination: -gsiWestDeclination(p.lat, p.lon),
}));

export const DEFAULT_DECLINATION_PREF = '東京都';

export function declinationFor(pref: string): PrefDeclination {
  return (
    PREF_DECLINATIONS.find((p) => p.pref === pref) ??
    PREF_DECLINATIONS.find((p) => p.pref === DEFAULT_DECLINATION_PREF)!
  );
}

/** 真北基準の方位 → 方位磁石の目盛り（磁北から時計回り）。`(真北の方位 − 偏角) mod 360` */
export function trueToMagnetic(trueAzimuth: number, declination: number): number {
  return mod360(trueAzimuth - declination);
}

/** 磁北基準の方位 → 真北基準の方位。`(磁北の方位 + 偏角) mod 360` */
export function magneticToTrue(magneticHeading: number, declination: number): number {
  return mod360(magneticHeading + declination);
}

// ───────────────────────── 方位センサー ─────────────────────────

/**
 * Android の `deviceorientationabsolute` の `alpha`（反時計回り）を、時計回りの方位に直す。
 * 画面が横向きのときは `screen.orientation.angle` を足す。
 *
 * heading = (360 − alpha + 画面の角度) mod 360
 */
export function headingFromAlpha(alpha: number, screenAngle = 0): number {
  return mod360(360 - alpha + screenAngle);
}

/** iOS の `webkitCompassHeading`（時計回り・磁北基準）。横向きの補正だけ足す */
export function headingFromWebkit(compassHeading: number, screenAngle = 0): number {
  return mod360(compassHeading + screenAngle);
}

/**
 * 【実機で確かめる箇所】センサーの北が磁北か真北か。
 *
 * iOS の `webkitCompassHeading` は Apple の文書上は磁北。Android Chrome の absolute は
 * 実機では磁北基準のことが多い。テスト環境で iOS／Android の実機を方位磁石アプリと並べ、
 * ±5° に収まらない方式はここを切り替える（公開条件の確認項目。仕様書「スマホで向きを合わせる」）。
 */
export const SENSOR_NORTH: Record<'ios' | 'android', 'magnetic' | 'true'> = {
  ios: 'magnetic',
  android: 'magnetic',
};

/** センサーの方位を真北基準に直す */
export function sensorToTrue(heading: number, source: 'ios' | 'android', declination: number): number {
  return SENSOR_NORTH[source] === 'magnetic' ? magneticToTrue(heading, declination) : mod360(heading);
}

/**
 * 恵方と端末の向きの差（度。−180 超〜180 以下）。正なら右（時計回り）に、負なら左に回る。
 * 目標 345°・向き 350° → −5、目標 345°・向き 10° → −25（0° をまたぐ）。
 */
export function headingDiff(target: number, heading: number): number {
  const d = mod360(target - heading);
  return d > 180 ? d - 360 : d;
}

/** 「恵方を向いています」と出す幅（±度） */
export const ALIGNED_TOLERANCE = 10;

export function isAligned(diff: number): boolean {
  return Math.abs(diff) <= ALIGNED_TOLERANCE;
}

/** 日本時間の今日（'YYYY-MM-DD'） */
export function todayJst(now: Date): string {
  return new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
