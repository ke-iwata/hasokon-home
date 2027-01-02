/**
 * インチ・cm 変換（テレビ・モニターの縦横サイズも）の計算ロジック（純関数のみ）。
 *
 * 仕様: docs/features/inch-cm-henkan.md
 *
 * 根拠とする定義（保守するデータは無い）:
 * - **1 インチ = 25.4mm（ちょうど）**。1959 年の国際ヤード・ポンド協定で
 *   1 フィート = 0.3048m（ちょうど）と定められ、1 インチ = 1/12 フィート
 *   （NIST「U.S. Survey Foot」https://www.nist.gov/pml/us-surveyfoot）
 * - テレビの「型（V 型）」は画面の見える部分の対角線の長さをインチで表した数。
 *   本ツールでは「型」と「インチ」を同じ数として扱う
 * - 縦横比 a:b・対角 d のとき、横 = d × a / √(a² + b²)、縦 = d × b / √(a² + b²)
 * - 画素密度 ppi = √(横の画素² + 縦の画素²) ÷ 対角インチ
 * - 視聴距離の目安：フル HD（1920×1080）は画面の高さの 3.1 倍、4K（3840×2160）は 1.5 倍
 *   （Rep. ITU-R BT.2246-9 (09/2025) Table 1。Rec. ITU-R BT.1845 の
 *   「1 画素が視角 1 分になる距離」を画面の高さの倍数で表したもの）
 *
 * 長さは 0.1mm を 1 とする整数の係数で持ち、掛け算のあと表示の直前だけ丸める
 * （`1 / 2.54` のような小数の割り算を避け、2.54 を 254 / 100 として扱う）。
 */

/** 長さの単位 */
export type LengthUnit = 'inch' | 'cm' | 'mm' | 'ft';

/** 1 単位あたりの長さ（0.1mm 単位の整数） */
export const UNIT_TENTH_MM: Record<LengthUnit, number> = {
  inch: 254,
  cm: 100,
  mm: 10,
  ft: 3048,
};

export const UNIT_LABEL: Record<LengthUnit, string> = {
  inch: 'インチ',
  cm: 'cm',
  mm: 'mm',
  ft: 'フィート',
};

export const LENGTH_UNITS: LengthUnit[] = ['inch', 'cm', 'mm', 'ft'];

/** 浮動小数の誤差（2.5400000000000005 など）を落とす。表示用の丸めとは別 */
function clean(x: number): number {
  return Math.round(x * 1e9) / 1e9;
}

/** 小数 digits 桁に四捨五入する */
export function roundTo(x: number, digits: number): number {
  const p = 10 ** digits;
  return Math.round(clean(x) * p) / p;
}

/** value（unit）を cm に直す。数でなければ NaN */
export function toCm(value: number, unit: LengthUnit): number {
  return clean((value * UNIT_TENTH_MM[unit]) / UNIT_TENTH_MM.cm);
}

/** cm を unit に直す */
export function fromCm(cm: number, unit: LengthUnit): number {
  return clean((cm * UNIT_TENTH_MM.cm) / UNIT_TENTH_MM[unit]);
}

/** value（unit）を全単位に直す。0 未満・数でないときは null */
export function convertLength(value: number, unit: LengthUnit): Record<LengthUnit, number> | null {
  if (!Number.isFinite(value) || value < 0) return null;
  const cm = toCm(value, unit);
  return {
    inch: fromCm(cm, 'inch'),
    cm,
    mm: fromCm(cm, 'mm'),
    ft: fromCm(cm, 'ft'),
  };
}

// ---------------------------------------------------------------------------
// 縦横比
// ---------------------------------------------------------------------------

export interface Ratio {
  w: number;
  h: number;
}

/** 選択肢に出す縦横比（並び順どおり） */
export const PRESET_RATIOS = ['16:9', '21:9', '16:10', '3:2', '4:3'] as const;

/**
 * "16:9" のような文字列を縦横比にする。区切りは「:」「：」「x」「×」「/」。
 * 0・負数・空・数でないものは null（答えを出さない）
 */
export function parseRatio(text: string): Ratio | null {
  const m = String(text ?? '')
    .trim()
    .match(/^([0-9]+(?:\.[0-9]+)?)\s*[:：xX×/]\s*([0-9]+(?:\.[0-9]+)?)$/);
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (!(w > 0) || !(h > 0)) return null;
  return { w, h };
}

function asRatio(ratio: Ratio | string): Ratio | null {
  if (typeof ratio === 'string') return parseRatio(ratio);
  if (!ratio || !(ratio.w > 0) || !(ratio.h > 0)) return null;
  return ratio;
}

// ---------------------------------------------------------------------------
// 画面サイズ
// ---------------------------------------------------------------------------

export interface ScreenSize {
  /** 型（対角インチ） */
  inch: number;
  ratio: Ratio;
  /** 横（cm・丸める前） */
  widthCm: number;
  /** 縦（cm・丸める前） */
  heightCm: number;
  /** 対角（cm） */
  diagonalCm: number;
  /** 面積（cm²・丸める前） */
  areaCm2: number;
}

/**
 * 型（対角インチ）と縦横比から画面の横・縦・対角・面積を出す。
 * 表示は cm 小数 1 桁（`roundTo(x, 1)`）。入力が不正なら null
 */
export function screenSize(inch: number, ratio: Ratio | string): ScreenSize | null {
  const r = asRatio(ratio);
  if (!r || !Number.isFinite(inch) || !(inch > 0)) return null;
  const diagonalCm = toCm(inch, 'inch');
  const hyp = Math.hypot(r.w, r.h);
  const widthCm = (diagonalCm * r.w) / hyp;
  const heightCm = (diagonalCm * r.h) / hyp;
  return { inch, ratio: r, widthCm, heightCm, diagonalCm, areaCm2: widthCm * heightCm };
}

export interface Comparison {
  /** b の面積 ÷ a の面積 */
  areaRatio: number;
  /** b の横 − a の横（cm） */
  widthDiffCm: number;
  /** b の縦 − a の縦（cm） */
  heightDiffCm: number;
}

/** 2 つの画面の比べ（b が a の何倍の広さか、横・縦の差） */
export function compare(a: ScreenSize, b: ScreenSize): Comparison {
  return {
    areaRatio: b.areaCm2 / a.areaCm2,
    widthDiffCm: b.widthCm - a.widthCm,
    heightDiffCm: b.heightCm - a.heightCm,
  };
}

/**
 * 2 つの画面の比べを一文にする。
 * 「34型 21:9 は 27型 16:9 の約1.3倍の広さで、高さはほぼ同じ（+0.8cm）」
 */
export function compareSentence(a: ScreenSize, b: ScreenSize): string {
  const c = compare(a, b);
  const name = (s: ScreenSize) => `${s.inch}型 ${s.ratio.w}:${s.ratio.h}`;
  const area =
    Math.abs(c.areaRatio - 1) < 0.05
      ? 'とほぼ同じ広さ'
      : `の約${roundTo(c.areaRatio, c.areaRatio < 1 ? 2 : 1)}倍の広さ`;
  const signed = (x: number) => `${x >= 0 ? '+' : '−'}${roundTo(Math.abs(x), 1)}cm`;
  const dim = (label: string, diff: number) => {
    if (Math.abs(diff) < 1) return `${label}はほぼ同じ（${signed(diff)}）`;
    return `${label}は${signed(diff)}`;
  };
  return `${name(b)} は ${name(a)} ${area}。${dim('横幅', c.widthDiffCm)}、${dim('高さ', c.heightDiffCm)}。`;
}

/**
 * 比べる画面の既定値：同じ高さで縦横比だけ違う画面（整数の型に四捨五入）。
 * 16:9 以外なら 16:9、16:9 なら 21:9 を相手にする（27型 16:9 → 34型 21:9）
 */
export function sameHeightCounterpart(inch: number, ratio: Ratio | string): { inch: number; ratio: string } | null {
  const s = screenSize(inch, ratio);
  if (!s) return null;
  const isStd = s.ratio.w * 9 === s.ratio.h * 16;
  const other = parseRatio(isStd ? '21:9' : '16:9')!;
  const d = (s.heightCm * Math.hypot(other.w, other.h)) / other.h / toCm(1, 'inch');
  const n = Math.max(1, Math.round(d));
  return { inch: n, ratio: `${other.w}:${other.h}` };
}

// ---------------------------------------------------------------------------
// 画素密度
// ---------------------------------------------------------------------------

/** 画素密度（ppi）。入力が不正なら null */
export function ppi(inch: number, w: number, h: number): number | null {
  if (!(inch > 0) || !(w > 0) || !(h > 0)) return null;
  return Math.hypot(w, h) / inch;
}

/** ドットピッチ（mm。1 画素の一辺の長さ）。入力が不正なら null */
export function dotPitchMm(inch: number, w: number, h: number): number | null {
  const p = ppi(inch, w, h);
  return p === null ? null : UNIT_TENTH_MM.inch / 10 / p;
}

/** 選択肢に出す解像度 */
export const PRESET_RESOLUTIONS: { label: string; w: number; h: number }[] = [
  { label: 'フルHD 1920×1080', w: 1920, h: 1080 },
  { label: 'WQHD 2560×1440', w: 2560, h: 1440 },
  { label: 'UWQHD 3440×1440', w: 3440, h: 1440 },
  { label: 'WUXGA 1920×1200', w: 1920, h: 1200 },
  { label: '4K 3840×2160', w: 3840, h: 2160 },
];

// ---------------------------------------------------------------------------
// 置けるか（逆引き）
// ---------------------------------------------------------------------------

/** 市販の多い型の並び（逆引きの「並びのうち収まる最大」に使う） */
export const COMMON_INCHES = [24, 27, 32, 40, 43, 50, 55, 65, 75, 85] as const;

/** ふちの太さの範囲（cm） */
export const BEZEL_MIN_CM = 0;
export const BEZEL_MAX_CM = 5;

export interface FitResult {
  /** 外形が収まる最大の型（整数に切り捨て）。1 型も収まらなければ 0 */
  maxInch: number;
  /** COMMON_INCHES のうち収まる最大。無ければ null */
  maxCommonInch: number | null;
  /** 幅と高さのどちらで決まったか */
  limitedBy: 'width' | 'height';
}

/**
 * 置き場所の幅（と高さ）に、ふちを左右・上下に足した外形が収まる最大の型。
 * スタンドの脚の幅・奥行き・高さは含まない（答えは目安）。入力が不正なら null
 */
export function maxInchFor(
  widthCm: number,
  heightCm: number | undefined,
  ratio: Ratio | string,
  bezelCm: number,
): FitResult | null {
  const r = asRatio(ratio);
  if (!r || !Number.isFinite(widthCm) || !(widthCm > 0)) return null;
  if (!Number.isFinite(bezelCm) || bezelCm < BEZEL_MIN_CM || bezelCm > BEZEL_MAX_CM) return null;
  const hasHeight = heightCm !== undefined && Number.isFinite(heightCm) && heightCm > 0;
  const hyp = Math.hypot(r.w, r.h);
  const inchCm = toCm(1, 'inch');
  // 画面（見える部分）に使える横・縦 → 対角（インチ）
  const byWidth = ((widthCm - 2 * bezelCm) * hyp) / r.w / inchCm;
  const byHeight = hasHeight ? ((heightCm! - 2 * bezelCm) * hyp) / r.h / inchCm : Infinity;
  const limit = Math.min(byWidth, byHeight);
  const maxInch = Math.max(0, Math.floor(clean(limit)));
  const fits = COMMON_INCHES.filter((i) => i <= maxInch);
  return {
    maxInch,
    maxCommonInch: fits.length ? fits[fits.length - 1] : null,
    limitedBy: byHeight < byWidth ? 'height' : 'width',
  };
}

// ---------------------------------------------------------------------------
// 視聴距離の目安
// ---------------------------------------------------------------------------

/**
 * 画面の高さに対する視聴距離の倍数（Rep. ITU-R BT.2246-9 Table 1）。
 * 「最適」の断定ではなく目安として出す
 */
export const VIEWING_DISTANCE_H = { fhd: 3.1, '4k': 1.5 } as const;

export type ViewingKind = keyof typeof VIEWING_DISTANCE_H;

/** 視聴距離の目安（cm）。入力が不正なら null */
export function viewingDistance(inch: number, ratio: Ratio | string, kind: ViewingKind): number | null {
  const s = screenSize(inch, ratio);
  return s ? s.heightCm * VIEWING_DISTANCE_H[kind] : null;
}

// ---------------------------------------------------------------------------
// 早見表・URL クエリ
// ---------------------------------------------------------------------------

/** 型ごとの早見表（24〜85 型 × 16:9）の行 */
export interface LookupRow {
  inch: number;
  widthCm: number;
  heightCm: number;
  /** フル HD・4K の視聴距離の目安（cm） */
  fhdCm: number;
  uhdCm: number;
}

export function lookupRows(ratio: Ratio | string = '16:9'): LookupRow[] {
  return COMMON_INCHES.map((inch) => {
    const s = screenSize(inch, ratio)!;
    return {
      inch,
      widthCm: roundTo(s.widthCm, 1),
      heightCm: roundTo(s.heightCm, 1),
      fhdCm: Math.round(s.heightCm * VIEWING_DISTANCE_H.fhd),
      uhdCm: Math.round(s.heightCm * VIEWING_DISTANCE_H['4k']),
    };
  });
}

export type Tab = 'length' | 'screen' | 'fit';
export const TABS: Tab[] = ['length', 'screen', 'fit'];

export interface InchQuery {
  tab: Tab;
  /** 長さタブ */
  value?: string;
  unit?: LengthUnit;
  /** 画面サイズ・置けるか */
  inch?: string;
  ratio?: string;
  width?: string;
  height?: string;
  bezel?: string;
}

/** URL のクエリ（`?tab=screen&inch=55&ratio=16:9`）を読む。知らない値は捨てる */
export function readInchQuery(search: string): InchQuery {
  const p = new URLSearchParams(search);
  const tabRaw = p.get('tab');
  const tab: Tab = TABS.includes(tabRaw as Tab) ? (tabRaw as Tab) : 'screen';
  const num = (key: string) => {
    const v = p.get(key);
    return v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? v : undefined;
  };
  const unitRaw = p.get('unit');
  const ratioRaw = p.get('ratio');
  return {
    tab,
    value: num('value'),
    unit: LENGTH_UNITS.includes(unitRaw as LengthUnit) ? (unitRaw as LengthUnit) : undefined,
    inch: num('inch'),
    ratio: ratioRaw && parseRatio(ratioRaw) ? ratioRaw : undefined,
    width: num('width'),
    height: num('height'),
    bezel: num('bezel'),
  };
}

/** クエリ文字列（先頭の ? を含む）を作る。空の値は載せない */
export function buildInchQuery(q: InchQuery): string {
  const p = new URLSearchParams();
  p.set('tab', q.tab);
  const keys: (keyof InchQuery)[] =
    q.tab === 'length'
      ? ['value', 'unit']
      : q.tab === 'screen'
        ? ['inch', 'ratio']
        : ['width', 'height', 'ratio', 'bezel'];
  for (const k of keys) {
    const v = q[k];
    if (v !== undefined && v !== '') p.set(k, String(v));
  }
  return `?${p.toString().replace(/%3A/gi, ':')}`;
}
