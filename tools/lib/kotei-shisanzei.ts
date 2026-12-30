/**
 * 固定資産税・都市計画税 計算機（土地・家屋）
 *
 * 仕様: docs/features/kotei-shisanzei-keisan.md
 *
 * 納税通知書（課税明細書）の評価額・前年度の課税標準額・地積・床面積から、
 * 土地（住宅用地の特例・負担調整）と家屋（新築住宅の減額）を分けて今年度の税額を出す。
 *
 * - 住宅用地の特例（地方税法 349 条の 3 の 2・702 条の 3）：小規模（200㎡ × 戸数まで）は
 *   固定資産税 1/6・都市計画税 1/3、一般（家屋の床面積の 10 倍まで）は 1/3・2/3
 * - 負担調整（附則 18 条・25 条ほか）：**固定資産税と都市計画税で別々に**、前年度の課税標準額から
 * - 新築住宅の減額（附則 15 条の 6・15 条の 7）：**固定資産税だけ**。120㎡ までの部分の税額を 1/2
 * - 免税点（351 条）：土地 30 万円・家屋 20 万円（令和9年度から 30 万円。令和8年法律第2号）
 * - 端数（20 条の 4 の 2）：課税標準の 1,000 円未満・税額の 100 円未満を切り捨て
 *
 * 純関数のみ（DOM / React に依存しない）。年度は西暦の数（2027 = 令和9年度）で持つ。
 */

// ─────────────────────────────────────────────────────────────
// 【データ更新箇所】制度の定数
// ─────────────────────────────────────────────────────────────

/** 標準税率（固定資産税・地方税法 350 条）。単位は % */
export const KOTEI_STANDARD_RATE = 1.4;
/** 制限税率（都市計画税・702 条の 4）。単位は % */
export const TOSHI_MAX_RATE = 0.3;

/** 小規模住宅用地の上限（1 戸あたり㎡） */
export const SHOKIBO_AREA_PER_UNIT = 200;
/** 一般住宅用地の上限（家屋の床面積の何倍まで） */
export const FLOOR_AREA_MULTIPLE = 10;

/** 評価替えの年度（基準年度）。3 年ごと（341 条 6 号）。前回 2024＝令和6、今回 2027＝令和9 */
export const BASE_YEARS = [2024, 2027, 2030] as const;

/**
 * 見込みを出す最後の年度。負担調整の延長期限（令和12年3月31日）と、
 * 次の評価替え（令和12年度）に合わせて令和11年度で止める
 */
export const MAX_PROJECTION_NENDO = 2029;

/** 計算機で選べる年度 */
export const NENDO_MIN = 2026;
export const NENDO_MAX = 2029;

/**
 * 負担調整の下限率（本則課税標準・評価額に対する割合）。
 *
 * - 令和8年度まで：20%
 * - 令和9〜11年度：国交省「令和9年度税制改正概要」が「税負担が生じない形で 25% まで引き上げ」とする。
 *   **改正地方税法の公布（例年 3 月末）までは国交省資料による仮の値**。`FUTAN_KAGEN_STATUS` が
 *   'pending' の間は画面に「改正法の確認待ち」の帯を出す。公布後に条文の値に直し、'enacted' にする
 */
export const FUTAN_KAGEN_RATE: { from: number; rate: number }[] = [
  { from: 0, rate: 0.2 },
  { from: 2027, rate: 0.25 },
];
export const FUTAN_KAGEN_STATUS: 'pending' | 'enacted' = 'pending';
/** 下限率が「確認待ち」になる最初の年度 */
export const FUTAN_KAGEN_PENDING_FROM = 2027;

/** 負担調整で 1 年に引き上げる割合（5%） */
export const STEP_PERCENT = 5;

/** 商業地等の負担水準の区切り（評価額に対する%） */
export const SHOGYO_UPPER_PERCENT = 70;
export const SHOGYO_LOWER_PERCENT = 60;

/** 免税点（351 条）。家屋は令和9年度から 30 万円（令和8年法律第2号） */
export const MENZEITEN_LAND = 300_000;
export function menzeitenHouse(nendo: number): number {
  return nendo >= 2027 ? 300_000 : 200_000;
}

/** 新築住宅の減額で、税額を 1/2 にする床面積の上限（㎡） */
export const GENGAKU_AREA_CAP = 120;

/**
 * 新築住宅の減額の床面積要件（居住部分の床面積）。
 *
 * - 2026-03-31 までの新築：50㎡以上 280㎡以下
 * - 2026-04-01 以後の新築：40㎡以上 240㎡以下（令和8年度税制改正の大綱。5 年延長＝2031-03-31 まで）
 *
 * 見直し後の要件がいつの新築から効くかは改正後の附則の条文で確かめること（大綱による仮の区切り）
 */
export const GENGAKU_AREA_RULES: { builtFrom: string; builtTo: string; min: number; max: number }[] = [
  { builtFrom: '0000-01-01', builtTo: '2026-03-31', min: 50, max: 280 },
  { builtFrom: '2026-04-01', builtTo: '2031-03-31', min: 40, max: 240 },
];

// ─────────────────────────────────────────────────────────────
// 型
// ─────────────────────────────────────────────────────────────

/** 地目の区分。住宅用地（専用住宅の敷地）／商業地等（非住宅用地） */
export type LandKind = 'jutaku' | 'shogyo';

export interface LandInput {
  kind: LandKind;
  /** 地積（㎡） */
  area: number;
  /** 住宅の戸数（小規模住宅用地の上限 200㎡ × 戸数） */
  units: number;
  /** 今年度の評価額（円） */
  value: number;
  /** 住宅の延床面積（㎡）。空なら 10 倍の上限を掛けない */
  floorArea?: number | null;
  /** 前年度の課税標準額（固定資産税）。空なら負担調整を省く */
  prevBaseKotei?: number | null;
  /** 前年度の課税標準額（都市計画税）。空なら負担調整を省く */
  prevBaseToshi?: number | null;
}

/** 家屋の構造。新築減額の期間（3・5・5・7 年度分）が変わる */
export type HouseStructure = 'ippan' | 'chukoso' | 'choki-ippan' | 'choki-chukoso';

export const STRUCTURE_LABEL: Record<HouseStructure, string> = {
  ippan: '一般の住宅',
  chukoso: '3階建以上の耐火・準耐火',
  'choki-ippan': '認定長期優良住宅（一般）',
  'choki-chukoso': '認定長期優良住宅（3階建以上の耐火・準耐火）',
};

/** 新築減額を受けられる年度の数 */
export const GENGAKU_YEARS: Record<HouseStructure, number> = {
  ippan: 3,
  chukoso: 5,
  'choki-ippan': 5,
  'choki-chukoso': 7,
};

export interface HouseInput {
  /** 評価額（円）。家屋は評価額がそのまま課税標準 */
  value: number;
  /** 新築年月日 'YYYY-MM-DD'。空なら減額を判定しない */
  builtDate?: string | null;
  structure: HouseStructure;
  /** 延床面積（㎡） */
  totalFloor?: number | null;
  /** 居住部分の床面積（㎡） */
  livingFloor?: number | null;
}

export interface Rates {
  /** 固定資産税（%） */
  kotei: number;
  /** 都市計画税（%）。区域外なら 0 */
  toshi: number;
}

export interface Input {
  /** 年度（西暦。2027 = 令和9年度） */
  nendo: number;
  lands: LandInput[];
  house?: HouseInput | null;
  rates: Rates;
}

export type Tax = 'kotei' | 'toshi';

/**
 * 課税標準がどの決まりで決まったか。
 * - honsoku：本則（住宅用地で負担水準 100% 以上）
 * - step：前年度 ＋ 5%（引き上げ）
 * - kagen：下限まで引き上げ
 * - sueoki：据え置き（商業地等の 60〜70%）
 * - cap70：評価額 × 70% に引き下げ（商業地等の 70% 超）
 * - cap：引き上げた額が上限（本則・評価額 × 60%）に当たった
 * - noPrev：前年度の課税標準額が空なので、上限で概算
 */
export type Rule = 'honsoku' | 'step' | 'kagen' | 'sueoki' | 'cap70' | 'cap' | 'noPrev';

export interface PartResult {
  /** 住宅用地の部分／住宅用地にならない部分（商業地等として計算） */
  kind: 'jutaku' | 'hijutaku';
  /** この部分の地積 */
  area: number;
  /** 住宅用地のうち小規模（200㎡ × 戸数まで）・一般の地積 */
  shokiboArea: number;
  ippanArea: number;
  /** この部分の評価額（地積で按分） */
  value: number;
  kotei: TaxPartResult;
  toshi: TaxPartResult;
}

export interface TaxPartResult {
  /** 本則課税標準額（住宅用地＝評価額 × 特例率、商業地等＝評価額 × 70%） */
  honsoku: number;
  /** 前年度の課税標準額（この部分への按分後。空なら null） */
  prev: number | null;
  /** 負担水準（%）。前年度が空なら null */
  level: number | null;
  /** 今年度の課税標準額（1 円未満切り捨て） */
  base: number;
  rule: Rule;
}

export interface LandResult {
  parts: PartResult[];
  /** 筆の合計（課税標準額） */
  baseKotei: number;
  baseToshi: number;
  /** 筆の合計（本則課税標準額） */
  honsokuKotei: number;
  honsokuToshi: number;
  /** 住宅用地で、延床面積が空のため 10 倍の上限を掛けなかった */
  floorCapSkipped: boolean;
}

export type GengakuStatus =
  /** 減額の期間中 */
  | 'active'
  /** 今年度から減額が無くなった（期間の最終年度の翌年度） */
  | 'expired-now'
  /** 期間は過ぎている（前年度より前に終わった） */
  | 'expired'
  /** まだ始まっていない（今年度の賦課期日より後の新築） */
  | 'not-yet'
  /** 床面積の要件を満たさない */
  | 'area-out'
  /** 居住部分が床面積の 1/2 未満 */
  | 'not-residential'
  /** 新築日・床面積が空で判定できない */
  | 'unknown'
  /** 減額の制度の期間外の新築 */
  | 'out-of-period';

export interface Gengaku {
  status: GengakuStatus;
  /** 減額が始まる年度（賦課期日で数える） */
  startNendo: number | null;
  /** 減額の最終年度 */
  endNendo: number | null;
  /** 今年度を含めた残りの年度数（期間中のみ） */
  remaining: number;
  /** 減額する固定資産税（円） */
  amount: number;
  /** 床面積の要件（新築日で決まる） */
  areaRule: { min: number; max: number } | null;
}

export interface HouseResult {
  base: number;
  gengaku: Gengaku;
}

export interface TaxTotal {
  /** 土地の課税標準額の合計（免税点の判定前） */
  landBase: number;
  /** 家屋の課税標準額 */
  houseBase: number;
  /** 免税点未満で 0 にしたか */
  landExempt: boolean;
  houseExempt: boolean;
  /** 課税標準額（土地＋家屋。1,000 円未満切り捨て） */
  taxableBase: number;
  /** 減額前の税額（課税標準 × 税率。1 円未満切り捨て） */
  grossTax: number;
  /** 新築住宅の減額（固定資産税だけ） */
  gengaku: number;
  /** 税額（100 円未満切り捨て） */
  tax: number;
  /** 内訳表の目安（土地・家屋の別。減額前。合計は tax と端数で合わないことがある） */
  landTax: number;
  houseTax: number;
}

export interface Result {
  nendo: number;
  lands: LandResult[];
  house: HouseResult | null;
  kotei: TaxTotal;
  toshi: TaxTotal;
  /** 固定資産税＋都市計画税 */
  total: number;
  /** 年 4 回の納期の目安（第 1 期に端数を寄せる） */
  installments: number[];
  /** この年度の負担調整の下限率 */
  kagenRate: number;
  /** 下限率が国交省資料による仮の値か */
  kagenPending: boolean;
}

// ─────────────────────────────────────────────────────────────
// 小さな道具
// ─────────────────────────────────────────────────────────────

/** 年度 → 令和の年 */
export function reiwa(nendo: number): number {
  return nendo - 2018;
}

/** 年度の表示（令和9年度） */
export function nendoLabel(nendo: number): string {
  return `令和${reiwa(nendo)}年度`;
}

/** この年度の負担調整の下限率 */
export function kagenRate(nendo: number): number {
  let rate = FUTAN_KAGEN_RATE[0].rate;
  for (const r of FUTAN_KAGEN_RATE) if (nendo >= r.from) rate = r.rate;
  return rate;
}

/** 下限率が「改正法の確認待ち」か */
export function isKagenPending(nendo: number): boolean {
  return FUTAN_KAGEN_STATUS === 'pending' && nendo >= FUTAN_KAGEN_PENDING_FROM;
}

/** 年度が属する評価替えの周期の最後の年度（次の基準年度の前年度） */
export function cycleEnd(nendo: number): number {
  for (const b of BASE_YEARS) if (b > nendo) return b - 1;
  return nendo;
}

/** 開いた日の既定の年度。10〜12 月は翌年度の通知書に備えて翌年度。選べる範囲に丸める */
export function defaultNendo(today: Date): number {
  const y = today.getFullYear();
  const n = today.getMonth() + 1 >= 10 ? y + 1 : y;
  return Math.min(NENDO_MAX, Math.max(NENDO_MIN, n));
}

/** 税率（%）→ 10 万分の 1 単位の整数（1.4% → 1400）。浮動小数の誤差を避ける */
function rateUnit(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round(percent * 1000);
}

/** 課税標準 × 税率（1 円未満切り捨て）。base は整数円 */
export function applyRate(base: number, percent: number): number {
  const r = rateUnit(percent);
  // base × r / 100000 を整数で（base が大きくても桁あふれしないよう 1,000 円単位と端数に分ける）
  const k = Math.floor(base / 1000);
  const rest = base - k * 1000;
  return Math.floor((k * r) / 100 + (rest * r) / 100000);
}

const floor1000 = (n: number) => Math.floor(n / 1000) * 1000;
const floor100 = (n: number) => Math.floor(n / 100) * 100;

/** 'YYYY-MM-DD' を検める */
function parseDate(s: string | null | undefined): { y: number; m: number; d: number } | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
}

/** 円の入力（カンマ・全角・「円」を許す）。空は undefined、数でなければ NaN */
export function parseYen(text: string): number | undefined {
  const s = text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，、\s円]/g, '');
  if (s === '') return undefined;
  if (!/^\d+$/.test(s)) return Number.NaN;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : Number.NaN;
}

/** ㎡ の入力（小数 2 桁まで）。空は undefined、数でなければ NaN */
export function parseArea(text: string): number | undefined {
  const s = text
    .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，\s㎡]/g, '');
  if (s === '') return undefined;
  if (!/^\d+(\.\d+)?$/.test(s)) return Number.NaN;
  return Number(s);
}

export function formatYen(n: number): string {
  return `${n.toLocaleString('ja-JP')}円`;
}

// ─────────────────────────────────────────────────────────────
// 負担調整
// ─────────────────────────────────────────────────────────────

/**
 * 住宅用地の負担調整。
 * 負担水準（前年度 ÷ 本則）が 100% 以上なら本則。未満なら「前年度 ＋ 本則 × 5%」
 * （本則が上限、本則 × 下限率が下限）
 */
export function adjustJutaku(honsoku: number, prev: number | null, kagen: number): TaxPartResult {
  if (prev === null) return { honsoku, prev, level: null, base: honsoku, rule: 'noPrev' };
  const level = honsoku > 0 ? (prev / honsoku) * 100 : null;
  if (prev >= honsoku) return { honsoku, prev, level, base: honsoku, rule: 'honsoku' };
  const stepped = Math.floor(prev + (honsoku * STEP_PERCENT) / 100);
  const floorBase = Math.floor(honsoku * kagen);
  if (stepped >= honsoku) return { honsoku, prev, level, base: honsoku, rule: 'cap' };
  if (stepped < floorBase) return { honsoku, prev, level, base: floorBase, rule: 'kagen' };
  return { honsoku, prev, level, base: stepped, rule: 'step' };
}

/**
 * 商業地等（非住宅用地）の負担調整。負担水準は前年度 ÷ 評価額。
 * 70% 超は評価額 × 70%、60% 以上 70% 以下は据え置き、60% 未満は「前年度 ＋ 評価額 × 5%」
 * （評価額 × 60% が上限、評価額 × 下限率が下限）
 *
 * 都市計画税も同じ区切り（特例率が無いので評価額で比べる）
 */
export function adjustShogyo(value: number, prev: number | null, kagen: number): TaxPartResult {
  const honsoku = Math.floor((value * SHOGYO_UPPER_PERCENT) / 100);
  if (prev === null) return { honsoku, prev, level: null, base: honsoku, rule: 'noPrev' };
  const level = value > 0 ? (prev / value) * 100 : null;
  // 境目は整数の掛け算で比べる（60%・70% ちょうどを据え置きにする）
  if (prev * 100 > value * SHOGYO_UPPER_PERCENT) return { honsoku, prev, level, base: honsoku, rule: 'cap70' };
  if (prev * 100 >= value * SHOGYO_LOWER_PERCENT) return { honsoku, prev, level, base: prev, rule: 'sueoki' };
  const upper = Math.floor((value * SHOGYO_LOWER_PERCENT) / 100);
  const stepped = Math.floor(prev + (value * STEP_PERCENT) / 100);
  const floorBase = Math.floor(value * kagen);
  if (stepped >= upper) return { honsoku, prev, level, base: upper, rule: 'cap' };
  if (stepped < floorBase) return { honsoku, prev, level, base: floorBase, rule: 'kagen' };
  return { honsoku, prev, level, base: stepped, rule: 'step' };
}

// ─────────────────────────────────────────────────────────────
// 土地
// ─────────────────────────────────────────────────────────────

/** 前年度の課税標準額を、各部分の上限（本則）の比で按分する（負担水準がそろっていると見なす） */
function allocate(prev: number | null, weights: number[]): (number | null)[] {
  if (prev === null) return weights.map(() => null);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? prev : 0));
  const out: number[] = [];
  let used = 0;
  weights.forEach((w, i) => {
    if (i === weights.length - 1) out.push(prev - used);
    else {
      const v = Math.floor((prev * w) / sum);
      out.push(v);
      used += v;
    }
  });
  return out;
}

/** 1 筆の土地を計算する */
export function calcLand(land: LandInput, nendo: number): LandResult {
  const kagen = kagenRate(nendo);
  const area = Math.max(0, land.area);
  const value = Math.max(0, Math.floor(land.value));
  const prevK = land.prevBaseKotei ?? null;
  const prevT = land.prevBaseToshi ?? null;

  if (land.kind === 'shogyo' || area <= 0) {
    const k = adjustShogyo(value, prevK, kagen);
    const t = adjustShogyo(value, prevT, kagen);
    const part: PartResult = { kind: 'hijutaku', area, shokiboArea: 0, ippanArea: 0, value, kotei: k, toshi: t };
    return {
      parts: [part],
      baseKotei: k.base,
      baseToshi: t.base,
      honsokuKotei: k.honsoku,
      honsokuToshi: t.honsoku,
      floorCapSkipped: false,
    };
  }

  const floor = land.floorArea ?? null;
  const floorCapSkipped = !(floor !== null && floor > 0);
  const resArea = floorCapSkipped ? area : Math.min(area, floor * FLOOR_AREA_MULTIPLE);
  const units = Math.max(1, Math.floor(land.units || 1));
  const shokiboArea = Math.min(resArea, SHOKIBO_AREA_PER_UNIT * units);
  const ippanArea = resArea - shokiboArea;
  const nonResArea = area - resArea;

  // 評価額は地積で按分（1 円未満切り捨て、端数は最後の区分に寄せる）
  const vShokibo = Math.floor((value * shokiboArea) / area);
  const vIppan = nonResArea > 0 ? Math.floor((value * ippanArea) / area) : value - vShokibo;
  const vNonRes = value - vShokibo - vIppan;

  const honK = Math.floor(vShokibo / 6) + Math.floor(vIppan / 3);
  const honT = Math.floor(vShokibo / 3) + Math.floor((vIppan * 2) / 3);
  const nonResCap = Math.floor((vNonRes * SHOGYO_UPPER_PERCENT) / 100);

  const parts: PartResult[] = [];
  if (nonResArea > 0) {
    const [pk1, pk2] = allocate(prevK, [honK, nonResCap]);
    const [pt1, pt2] = allocate(prevT, [honT, nonResCap]);
    parts.push({
      kind: 'jutaku',
      area: resArea,
      shokiboArea,
      ippanArea,
      value: vShokibo + vIppan,
      kotei: adjustJutaku(honK, pk1, kagen),
      toshi: adjustJutaku(honT, pt1, kagen),
    });
    parts.push({
      kind: 'hijutaku',
      area: nonResArea,
      shokiboArea: 0,
      ippanArea: 0,
      value: vNonRes,
      kotei: adjustShogyo(vNonRes, pk2, kagen),
      toshi: adjustShogyo(vNonRes, pt2, kagen),
    });
  } else {
    parts.push({
      kind: 'jutaku',
      area: resArea,
      shokiboArea,
      ippanArea,
      value,
      kotei: adjustJutaku(honK, prevK, kagen),
      toshi: adjustJutaku(honT, prevT, kagen),
    });
  }

  const sum = (f: (p: PartResult) => number) => parts.reduce((a, p) => a + f(p), 0);
  return {
    parts,
    baseKotei: sum((p) => p.kotei.base),
    baseToshi: sum((p) => p.toshi.base),
    honsokuKotei: sum((p) => p.kotei.honsoku),
    honsokuToshi: sum((p) => p.toshi.honsoku),
    floorCapSkipped,
  };
}

// ─────────────────────────────────────────────────────────────
// 家屋（新築住宅の減額）
// ─────────────────────────────────────────────────────────────

/**
 * 新築減額が始まる年度。新築後に最初に来る 1 月 1 日（賦課期日）の年度。
 * 1 月 1 日ちょうどの新築は、その日を賦課期日とする年度から
 */
export function gengakuStartNendo(builtDate: string): number | null {
  const d = parseDate(builtDate);
  if (!d) return null;
  return d.m === 1 && d.d === 1 ? d.y : d.y + 1;
}

/** 新築日に効く床面積の要件。制度の期間外なら null */
export function gengakuAreaRule(builtDate: string): { min: number; max: number } | null {
  if (!parseDate(builtDate)) return null;
  const r = GENGAKU_AREA_RULES.find((x) => builtDate >= x.builtFrom && builtDate <= x.builtTo);
  return r ? { min: r.min, max: r.max } : null;
}

export function calcGengaku(house: HouseInput, nendo: number, rate: number): Gengaku {
  const none = (status: GengakuStatus, extra: Partial<Gengaku> = {}): Gengaku => ({
    status,
    startNendo: null,
    endNendo: null,
    remaining: 0,
    amount: 0,
    areaRule: null,
    ...extra,
  });
  const built = house.builtDate ?? '';
  const start = gengakuStartNendo(built);
  const living = house.livingFloor ?? null;
  if (start === null || living === null || !(living > 0)) return none('unknown');
  const areaRule = gengakuAreaRule(built);
  if (!areaRule) return none('out-of-period', { startNendo: start });
  const end = start + GENGAKU_YEARS[house.structure] - 1;
  const span = { startNendo: start, endNendo: end, areaRule };
  const total = house.totalFloor && house.totalFloor > 0 ? house.totalFloor : living;
  if (living * 2 < total) return none('not-residential', span);
  if (living < areaRule.min || living > areaRule.max) return none('area-out', span);
  if (nendo < start) return none('not-yet', span);
  if (nendo === end + 1) return none('expired-now', span);
  if (nendo > end) return none('expired', span);
  const houseTax = applyRate(Math.floor(house.value), rate);
  const covered = Math.min(living, GENGAKU_AREA_CAP);
  const amount = Math.floor((houseTax * covered) / total / 2);
  return { status: 'active', ...span, remaining: end - nendo + 1, amount };
}

// ─────────────────────────────────────────────────────────────
// 全体
// ─────────────────────────────────────────────────────────────

function total(
  landBase: number,
  houseBase: number,
  landExempt: boolean,
  houseExempt: boolean,
  rate: number,
  gengaku: number,
): TaxTotal {
  const landTaxable = landExempt ? 0 : landBase;
  const houseTaxable = houseExempt ? 0 : houseBase;
  const taxableBase = floor1000(landTaxable + houseTaxable);
  const grossTax = applyRate(taxableBase, rate);
  const g = houseExempt ? 0 : Math.min(gengaku, grossTax);
  return {
    landBase,
    houseBase,
    landExempt,
    houseExempt,
    taxableBase,
    grossTax,
    gengaku: g,
    tax: floor100(grossTax - g),
    landTax: applyRate(landTaxable, rate),
    houseTax: applyRate(houseTaxable, rate),
  };
}

/** 年 4 回の納期に割り振る（2〜4 期を 100 円単位でそろえ、端数を第 1 期に寄せる） */
export function installments(totalTax: number): number[] {
  const unit = floor100(totalTax / 4);
  return [totalTax - unit * 3, unit, unit, unit];
}

export function calculate(input: Input): Result {
  const { nendo, rates } = input;
  const lands = input.lands.map((l) => calcLand(l, nendo));
  const landBaseK = lands.reduce((a, l) => a + l.baseKotei, 0);
  const landBaseT = lands.reduce((a, l) => a + l.baseToshi, 0);

  const h = input.house && input.house.value > 0 ? input.house : null;
  const house: HouseResult | null = h
    ? { base: Math.floor(h.value), gengaku: calcGengaku(h, nendo, rates.kotei) }
    : null;
  const houseBase = house?.base ?? 0;

  // 免税点は固定資産税の課税標準で判定し、都市計画税にも同じく効かせる
  const landExempt = landBaseK < MENZEITEN_LAND;
  const houseExempt = houseBase < menzeitenHouse(nendo);

  const kotei = total(landBaseK, houseBase, landExempt, houseExempt, rates.kotei, house?.gengaku.amount ?? 0);
  const toshi = total(landBaseT, houseBase, landExempt, houseExempt, rates.toshi, 0);
  const sum = kotei.tax + toshi.tax;

  return {
    nendo,
    lands,
    house,
    kotei,
    toshi,
    total: sum,
    installments: installments(sum),
    kagenRate: kagenRate(nendo),
    kagenPending: isKagenPending(nendo),
  };
}

// ─────────────────────────────────────────────────────────────
// 来年度以降の見込み
// ─────────────────────────────────────────────────────────────

export interface ProjectionYear {
  nendo: number;
  kotei: number;
  toshi: number;
  total: number;
  /** その年度で負担調整の引き上げ（step・kagen）が残っている筆があるか */
  rising: boolean;
  /** 新築減額の状態 */
  gengaku: GengakuStatus | null;
}

export interface Projection {
  years: ProjectionYear[];
  /** 見込みを止めた次の年度（評価替え）。今年度が周期の最後なら今年度＋1 */
  stopAt: number;
  /** 筆ごとに、上がり続けるのが止まる年度（今年度で止まっていれば今年度。見込みの範囲で止まらなければ null） */
  settleNendo: (number | null)[];
}

const isRising = (l: LandResult) =>
  l.parts.some((p) => ['step', 'kagen'].includes(p.kotei.rule) || ['step', 'kagen'].includes(p.toshi.rule));

/**
 * 評価額が据え置かれた場合の来年度以降の見込み。評価替えの周期の中（中間の年度は原則据え置き）で、
 * 令和11年度（`MAX_PROJECTION_NENDO`）まで
 */
export function project(input: Input, current: Result = calculate(input)): Projection {
  const end = Math.min(cycleEnd(input.nendo), MAX_PROJECTION_NENDO);
  const years: ProjectionYear[] = [];
  const settle: (number | null)[] = current.lands.map((l) => (isRising(l) ? null : input.nendo));
  let prev = current;
  for (let n = input.nendo + 1; n <= end; n++) {
    const next = calculate({
      ...input,
      nendo: n,
      lands: input.lands.map((l, i) => ({
        ...l,
        prevBaseKotei: prev.lands[i].baseKotei,
        prevBaseToshi: prev.lands[i].baseToshi,
      })),
    });
    next.lands.forEach((l, i) => {
      if (settle[i] === null && !isRising(l)) settle[i] = n;
    });
    years.push({
      nendo: n,
      kotei: next.kotei.tax,
      toshi: next.toshi.tax,
      total: next.total,
      rising: next.lands.some(isRising),
      gengaku: next.house?.gengaku.status ?? null,
    });
    prev = next;
  }
  return { years, stopAt: end + 1, settleNendo: settle };
}

// ─────────────────────────────────────────────────────────────
// 文面
// ─────────────────────────────────────────────────────────────

export const RULE_LABEL: Record<Rule, string> = {
  honsoku: '本則どおり',
  step: '前年度＋5%（引き上げ中）',
  kagen: '下限まで引き上げ',
  sueoki: '据え置き',
  cap70: '評価額×70%に引き下げ',
  cap: '上限に到達',
  noPrev: '前年度が空なので上限で概算',
};

/**
 * 住宅用地の特例が外れたときに課税標準額の上限が何倍になるか（小数1桁）。
 * 小規模住宅用地（固定資産税 1/6・都市計画税 1/3）→ 商業地等の上限（評価額 × 70%）。
 * 「6倍」は特例率の分母だけを見た誤解（tests が FAQ を検査する）
 */
export const TOKUREI_HAZURE_MULTIPLE = {
  kotei: Math.round(((SHOGYO_UPPER_PERCENT / 100) * 6) * 10) / 10,
  toshi: Math.round(((SHOGYO_UPPER_PERCENT / 100) * 3) * 10) / 10,
};

/** FAQ「住宅用地の特例が外れるのはどんなとき？」の答え */
export const TOKUREI_HAZURE_FAQ_A = `家を取り壊して更地にした場合（1月1日時点で住宅が無ければその年度から外れます）、空家等対策特別措置法で「特定空家等」や2023年の改正でできた「管理不全空家等」として市区町村から勧告を受けた場合などです。外れると商業地等と同じ扱いになり、小規模住宅用地なら固定資産税の課税標準額は最大で約${TOKUREI_HAZURE_MULTIPLE.kotei}倍（都市計画税は約${TOKUREI_HAZURE_MULTIPLE.toshi}倍）になります。負担調整があるので、多くは数年かけて上がります。`;

/** 結果に必ず出す断り書き（tests が検査する） */
export const DISCLAIMER = '市区町村の通知書の額が正です。この計算は検算のための目安です。';

/** 下限率の「確認待ち」の帯（法の公布まで） */
export const KAGEN_PENDING_BAND =
  '令和9〜11年度の負担調整の下限（25%）は改正法の確認待ち（国交省の税制改正概要による）です。改正地方税法の公布後に条文の値で確かめます。';

export interface Source {
  label: string;
  url: string;
  /** このURLで内容を確認した日 'YYYY-MM-DD' */
  checkedAt: string;
}

export const SOURCES: Source[] = [
  {
    label: '総務省「固定資産税の概要」',
    url: 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/149767_08.html',
    checkedAt: '2026-12-30',
  },
  {
    label:
      'e-Gov法令検索「地方税法」（20条の4の2・341条・349条・349条の3の2・350条・351条・432条・702条の3・702条の4・附則15条の6・18条・25条）',
    url: 'https://laws.e-gov.go.jp/law/325AC0000000226',
    checkedAt: '2026-12-30',
  },
  {
    label: '国土交通省「令和9年度税制改正概要」（負担調整措置の延長・下限の引き上げ）',
    url: 'https://www.mlit.go.jp/page/content/002052635.pdf',
    checkedAt: '2026-12-30',
  },
  {
    label: '財務省「令和8年度税制改正の大綱」地方税（新築住宅の減額の延長・床面積要件）',
    url: 'https://www.mof.go.jp/tax_policy/tax_reform/outline/fy2026/08taikou_02.htm',
    checkedAt: '2026-12-30',
  },
  {
    label: '総務省「地方税法等の一部を改正する法律（令和8年法律第2号）」法律本文（家屋の免税点）',
    url: 'https://www.soumu.go.jp/main_content/001066241.pdf',
    checkedAt: '2026-12-30',
  },
];
