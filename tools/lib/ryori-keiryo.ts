/**
 * 料理の計量 換算（大さじ・小さじ・カップ ⇔ グラム）の計算（純関数のみ）。
 *
 * 仕様: docs/features/ryori-keiryo-kansan.md
 *
 * 考え方：
 * - **小さじ・大さじ・カップ・合・mL は「かさ（容量）」の単位**なので、どれに直すかは食材に関係しない。
 *   食材が効くのは「かさ ⇔ 重さ（g）」のところだけ
 * - 重さの目安は、出典（重量目安表）の小さじ・大さじ・カップの値を**それぞれ持つ**。
 *   大さじ＝小さじ×3、カップ＝大さじ×200/15 にならない品目があるため（きな粉 2g/5g など）。
 *   任意の量は、そのかさに**いちばん近い出典の値**から比例で出す
 * - 出典に値の無い単位（精白米の小さじ・合など）は、ある単位から容量の比で出して「目安（換算）」と添える
 */

// ───────────────────────── 【データ更新箇所】容量・単位の定数 ─────────────────────────

/** 日本の計量スプーン・カップ（mL）。JIS S 2028 ほかの慣用。米の 1 合は料理では 180mL で扱う */
export const ML = {
  tsp: 5,
  tbsp: 15,
  cup: 200,
  go: 180,
} as const;

/**
 * 米国の慣用単位（NIST Handbook 44 Appendix C / Handbook 133）。
 * **US customary cup = 236.5882365mL を正とする**。240mL は栄養表示用の "legal cup"
 * （21 CFR 101.9(b)(5)(viii)）で、計算には使わない（本文の落とし穴で触れるだけ）
 */
export const US = {
  cupMl: 236.5882365,
  tbspMl: 14.78676478125,
  tspMl: 4.92892159375,
  flOzMl: 29.5735295625,
  ozG: 28.349523125,
  lbG: 453.59237,
  /** バター 1 stick は重さで定義する：4 oz */
  stickG: 4 * 28.349523125,
} as const;

/** 米国の栄養表示用の cup（計算には使わない。本文の説明用） */
export const US_LEGAL_CUP_ML = 240;

/** 上限（業務用の換算はしない） */
export const MAX_GRAMS = 10_000;

// ───────────────────────── 【データ更新箇所】出典と食材の表 ─────────────────────────

export interface Source {
  id: 'nibn-2013' | 'hiroshima';
  name: string;
  edition: string;
  /** 一次資料の URL（無いものは書かない。推測の URL を置かない） */
  url?: string;
}

/** 正（primary）：国立健康・栄養研究所 重量目安表 */
export const PRIMARY_SOURCE: Source = {
  id: 'nibn-2013',
  name: '国立健康・栄養研究所「国民健康・栄養調査『栄養摂取状況調査のための標準的図版ツール（2009年版）』に基づく重量目安表」',
  edition: '2009年版（2013年改訂版）',
  url: 'https://www.nibn.go.jp/eiken/chosa/pdf/jyuryomeyasuhyo2009_2013ver.pdf',
};

/** 突き合わせ用（米 1 合の 150g だけを本文で引く） */
export const HIROSHIMA_SOURCE: Source = {
  id: 'hiroshima',
  name: '広島市「調味料 計量カップ・計量スプーンの重量換算表」',
  edition: '突き合わせ用',
};

/** 広島市の表の米 1 合（本文で重量目安表の値と並べて書く） */
export const RICE_GO_HIROSHIMA_G = 150;

/** 量の単位（日本のタブ） */
export type JpUnit = 'tsp' | 'tbsp' | 'cup' | 'go' | 'ml' | 'g';
/** 出典が値を持つかさの単位 */
export type SpoonUnit = 'tsp' | 'tbsp' | 'cup';

export const JP_UNIT_LABEL: Record<JpUnit, string> = {
  tsp: '小さじ',
  tbsp: '大さじ',
  cup: 'カップ',
  go: '合',
  ml: 'mL',
  g: 'g',
};

export interface Food {
  id: string;
  name: string;
  /** 検索用の読み（漢字の名前の品目だけ。ひらがな。空白区切りで別名も） */
  kana?: string;
  /** 重量目安表の食品番号。表で「－」の品目は '－' */
  code: string;
  /** 小さじ 1（5mL）・大さじ 1（15mL）・カップ 1（200mL）の重さ（g）。出典に無いものは書かない */
  g: Partial<Record<SpoonUnit, number>>;
  /** 詰め方で重さが変わるもの（粉・砂糖・粒） */
  packed?: boolean;
  /** 液体（水と同じ扱いでよいもの） */
  liquid?: boolean;
  /** 米（「合」を選べる） */
  rice?: boolean;
  source: Source['id'];
}

/**
 * 食材の表。値はすべて重量目安表（2013年改訂版）の MC2（200ml）・MS3（5ml）・MS4（15ml）の欄から写した
 * （2026-12-03 に PDF の本文で確認）。出典の無い品目は載せない（tests/ryori-keiryo.test.ts が見る）
 */
export const FOODS: readonly Food[] = [
  { id: 'water', name: '水', kana: 'みず', code: '－', g: { tsp: 5, tbsp: 15, cup: 200 }, liquid: true, source: 'nibn-2013' },
  { id: 'soy-sauce', name: 'しょうゆ', kana: 'しょうゆ', code: '17007', g: { tsp: 6, tbsp: 18, cup: 236 }, liquid: true, source: 'nibn-2013' },
  { id: 'sugar', name: '砂糖（上白糖）', kana: 'さとう じょうはくとう', code: '03003', g: { tsp: 3, tbsp: 9, cup: 130 }, packed: true, source: 'nibn-2013' },
  { id: 'salt', name: '塩（食塩）', kana: 'しお しょくえん', code: '17012', g: { tsp: 6, tbsp: 18, cup: 240 }, packed: true, source: 'nibn-2013' },
  { id: 'flour', name: '小麦粉（薄力粉）', kana: 'こむぎこ はくりきこ', code: '01015', g: { tsp: 3, tbsp: 9, cup: 110 }, packed: true, source: 'nibn-2013' },
  { id: 'oil', name: '油', kana: 'あぶら さらだあぶら', code: '－', g: { tsp: 4, tbsp: 12, cup: 180 }, liquid: true, source: 'nibn-2013' },
  { id: 'butter', name: 'バター', code: '14017', g: { tsp: 4, tbsp: 12, cup: 180 }, source: 'nibn-2013' },
  { id: 'rice', name: '米（精白米）', kana: 'こめ せいはくまい ごはん', code: '01083', g: { tbsp: 13, cup: 160 }, packed: true, rice: true, source: 'nibn-2013' },
  { id: 'sake', name: '酒', kana: 'さけ りょうりしゅ', code: '－', g: { tsp: 5, tbsp: 15, cup: 200 }, liquid: true, source: 'nibn-2013' },
  { id: 'vinegar', name: '酢', kana: 'す', code: '－', g: { tsp: 5, tbsp: 15, cup: 200 }, liquid: true, source: 'nibn-2013' },
  { id: 'mirin', name: 'みりん', code: '16025', g: { tsp: 6, tbsp: 18, cup: 230 }, liquid: true, source: 'nibn-2013' },
  { id: 'miso', name: 'みそ', kana: 'みそ', code: '－', g: { tsp: 6, tbsp: 18, cup: 230 }, source: 'nibn-2013' },
  { id: 'refined-salt', name: '精製塩', kana: 'せいせいえん しお', code: '17014', g: { tsp: 6, tbsp: 18, cup: 180 }, packed: true, source: 'nibn-2013' },
  { id: 'coarse-salt', name: '天然塩・並塩（粗塩）', kana: 'てんねんえん なみしお あらじお しお', code: '17013', g: { tsp: 5, tbsp: 15, cup: 180 }, packed: true, source: 'nibn-2013' },
  { id: 'granulated-sugar', name: 'グラニュー糖', kana: 'ぐらにゅーとう さとう', code: '03005', g: { tsp: 4, tbsp: 12, cup: 180 }, packed: true, source: 'nibn-2013' },
  { id: 'honey', name: 'はちみつ', code: '03022', g: { tsp: 7, tbsp: 21, cup: 280 }, source: 'nibn-2013' },
  { id: 'katakuriko', name: 'かたくり粉', kana: 'かたくりこ', code: '02034', g: { tsp: 3, tbsp: 9, cup: 130 }, packed: true, source: 'nibn-2013' },
  { id: 'cornstarch', name: 'コーンスターチ', code: '02035', g: { tsp: 2, tbsp: 6, cup: 100 }, packed: true, source: 'nibn-2013' },
  { id: 'joshinko', name: '上新粉', kana: 'じょうしんこ', code: '01114', g: { tsp: 3, tbsp: 9, cup: 130 }, packed: true, source: 'nibn-2013' },
  { id: 'baking-powder', name: 'ベーキングパウダー', code: '17084', g: { tsp: 4, tbsp: 12, cup: 150 }, packed: true, source: 'nibn-2013' },
  { id: 'mayonnaise', name: 'マヨネーズ', code: '－', g: { tsp: 4, tbsp: 12, cup: 190 }, source: 'nibn-2013' },
  { id: 'ketchup', name: 'トマトケチャップ', code: '17036', g: { tsp: 5, tbsp: 15, cup: 230 }, source: 'nibn-2013' },
  { id: 'worcester', name: 'ウスターソース', code: '17001', g: { tsp: 6, tbsp: 17, cup: 240 }, liquid: true, source: 'nibn-2013' },
  { id: 'chuno', name: '中濃ソース', code: '17002', g: { tsp: 6, tbsp: 17, cup: 240 }, source: 'nibn-2013' },
  { id: 'milk', name: '牛乳（普通牛乳）', kana: 'ぎゅうにゅう みるく', code: '13003', g: { tsp: 5, tbsp: 15, cup: 206 }, liquid: true, source: 'nibn-2013' },
  { id: 'cream', name: '生クリーム', kana: 'なまくりーむ', code: '－', g: { tsp: 5, tbsp: 15, cup: 210 }, liquid: true, source: 'nibn-2013' },
  { id: 'skim-milk', name: '脱脂粉乳（スキムミルク）', kana: 'だっしふんにゅう', code: '13010', g: { tsp: 2, tbsp: 6, cup: 90 }, packed: true, source: 'nibn-2013' },
  { id: 'parmesan', name: '粉チーズ', kana: 'こなちーず', code: '13038', g: { cup: 90 }, packed: true, source: 'nibn-2013' },
  { id: 'sesame', name: 'ごま', code: '05018', g: { tsp: 3, tbsp: 9, cup: 130 }, packed: true, source: 'nibn-2013' },
  { id: 'kinako', name: 'きな粉', kana: 'きなこ', code: '04029', g: { tsp: 2, tbsp: 5 }, packed: true, source: 'nibn-2013' },
  { id: 'peanut-butter', name: 'ピーナッツバター', code: '05037', g: { tsp: 6, tbsp: 17 }, source: 'nibn-2013' },
  { id: 'panko', name: 'パン粉（乾燥）', kana: 'ぱんこ', code: '01079', g: { tsp: 1, tbsp: 3, cup: 40 }, packed: true, source: 'nibn-2013' },
  { id: 'gelatin', name: '粉ゼラチン', kana: 'こなぜらちん', code: '11198', g: { tsp: 3, tbsp: 9, cup: 130 }, packed: true, source: 'nibn-2013' },
  { id: 'cocoa', name: 'ココア（粉末）', code: '16048', g: { tsp: 2, tbsp: 6, cup: 90 }, packed: true, source: 'nibn-2013' },
  { id: 'lemon-juice', name: 'レモン汁', kana: 'れもんじる', code: '07156', g: { tsp: 5, tbsp: 15 }, liquid: true, source: 'nibn-2013' },
  { id: 'brown-rice', name: '玄米', kana: 'げんまい こめ', code: '01080', g: { tbsp: 13, cup: 150 }, packed: true, rice: true, source: 'nibn-2013' },
  { id: 'germ-rice', name: '胚芽精米', kana: 'はいがせいまい こめ', code: '01084', g: { tbsp: 13, cup: 165 }, packed: true, rice: true, source: 'nibn-2013' },
];

/** よく使う品目のチップ（1 行に並べる） */
export const QUICK_FOOD_IDS = ['water', 'soy-sauce', 'sugar', 'salt', 'flour', 'oil', 'butter', 'rice'] as const;

export const DEFAULT_FOOD_ID = 'water';

export function findFood(id: string): Food | undefined {
  return FOODS.find((f) => f.id === id);
}

/** 食材の検索（名前の部分一致。ひらがな・カタカナの違いは吸収する） */
export function searchFoods(query: string, foods: readonly Food[] = FOODS): Food[] {
  const q = toHiragana(query.trim());
  if (!q) return [...foods];
  return foods.filter((f) => toHiragana(f.name).includes(q) || (f.kana ?? '').includes(q));
}

function toHiragana(s: string): string {
  return s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

// ───────────────────────── 単位の選択肢 ─────────────────────────

/** 食材で選べる単位。「合」は米だけ。カップの値が出典に無い食材はカップを出さない */
export function unitsFor(food: Food): JpUnit[] {
  const list: JpUnit[] = ['tsp', 'tbsp'];
  if (food.g.cup !== undefined) list.push('cup');
  if (food.rice) list.push('go');
  list.push('ml', 'g');
  return list;
}

/**
 * 食材を切り替えたときの単位。選べなくなった単位（米以外の「合」・カップの無い食材のカップ）は
 * カップ（無ければ大さじ）に戻す
 */
export function unitAfterFoodChange(unit: JpUnit, food: Food): JpUnit {
  const units = unitsFor(food);
  if (units.includes(unit)) return unit;
  return units.includes('cup') ? 'cup' : 'tbsp';
}

// ───────────────────────── 量の入力 ─────────────────────────

export type FractionId = 'none' | '1/4' | '1/3' | '1/2' | '2/3' | '3/4';
export const FRACTIONS: readonly FractionId[] = ['none', '1/4', '1/3', '1/2', '2/3', '3/4'];
const FRACTION_VALUE: Record<FractionId, number> = {
  none: 0,
  '1/4': 1 / 4,
  '1/3': 1 / 3,
  '1/2': 1 / 2,
  '2/3': 2 / 3,
  '3/4': 3 / 4,
};

/** 分数ボタン：押すたびに切り替わり、同じボタンをもう一度押すと「なし」に戻る */
export function toggleFraction(current: FractionId, pressed: FractionId): FractionId {
  return current === pressed ? 'none' : pressed;
}

function normalizeDigits(s: string): string {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, '.')
    .replace(/[／]/g, '/')
    .replace(/[　]/g, ' ')
    .trim();
}

/** 整数の欄＋分数ボタン → 数。整数の欄が空なら 0 と読む（「1/2」だけのとき）。読めなければ null */
export function combineAmount(whole: string, fraction: FractionId): number | null {
  const w = normalizeDigits(whole);
  let n = 0;
  if (w !== '') {
    if (!/^\d+$/.test(w)) return null;
    n = Number(w);
  }
  const total = n + FRACTION_VALUE[fraction];
  return total > 0 ? total : null;
}

/**
 * テキスト欄の量の解析。`1 1/2`・`1と1/2`・`1/2`・`2.5` を受ける。
 * 0・負・分母 0・数字以外・空欄は null
 */
export function parseAmountText(text: string): number | null {
  const s = normalizeDigits(text).replace(/\s*と\s*/g, ' ');
  if (s === '') return null;
  let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) {
    const den = Number(m[3]);
    if (den === 0) return null;
    return positive(Number(m[1]) + Number(m[2]) / den);
  }
  m = s.match(/^(\d+)\/(\d+)$/);
  if (m) {
    const den = Number(m[2]);
    if (den === 0) return null;
    return positive(Number(m[1]) / den);
  }
  if (/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return positive(Number(s));
  return null;
}

function positive(n: number): number | null {
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ───────────────────────── 人数の変換 ─────────────────────────

export const SERVINGS_MAX = 20;

/** レシピの人数 → 作る人数の倍率。1〜20 人の整数以外は null */
export function servingsFactor(from: number, to: number): number | null {
  const ok = (n: number) => Number.isInteger(n) && n >= 1 && n <= SERVINGS_MAX;
  if (!ok(from) || !ok(to)) return null;
  return to / from;
}

// ───────────────────────── かさ ⇔ 重さ ─────────────────────────

const SPOON_UNITS: readonly SpoonUnit[] = ['tsp', 'tbsp', 'cup'];

export interface Reference {
  /** 比例のもとにした出典の単位 */
  unit: SpoonUnit;
  /** 1mL あたりの g */
  gPerMl: number;
  /** 出典の値そのものではなく、容量の比で出した目安か */
  derived: boolean;
}

/** かさ（mL）がいちばん近い出典の単位（対数で比べる。ちょうど中間なら大きいほう） */
function nearestUnit(ml: number, candidates: readonly SpoonUnit[]): SpoonUnit {
  let best = candidates[0];
  let bestD = Infinity;
  for (const u of candidates) {
    const d = Math.abs(Math.log(ml / ML[u]));
    if (d < bestD - 1e-12 || (Math.abs(d - bestD) <= 1e-12 && ML[u] > ML[best])) {
      best = u;
      bestD = d;
    }
  }
  return best;
}

/** かさ ml に使う出典の値。いちばん近い単位に値が無ければ、値のある単位のうち近いものから容量の比で出す */
export function referenceForVolume(food: Food, ml: number): Reference {
  const ideal = nearestUnit(ml, SPOON_UNITS);
  const available = SPOON_UNITS.filter((u) => food.g[u] !== undefined);
  const unit = food.g[ideal] !== undefined ? ideal : nearestUnit(ml, available);
  return { unit, gPerMl: (food.g[unit] as number) / ML[unit], derived: unit !== ideal };
}

/** 重さ g をかさに直すときの出典の値。それぞれの単位で出したかさが、その単位にいちばん近いものを選ぶ */
export function referenceForGrams(food: Food, grams: number): Reference {
  const available = SPOON_UNITS.filter((u) => food.g[u] !== undefined);
  let best: SpoonUnit = available[0];
  let bestD = Infinity;
  for (const u of available) {
    const ml = grams / ((food.g[u] as number) / ML[u]);
    const d = Math.abs(Math.log(ml / ML[u]));
    if (d < bestD - 1e-12 || (Math.abs(d - bestD) <= 1e-12 && ML[u] > ML[best])) {
      best = u;
      bestD = d;
    }
  }
  const ml = grams / ((food.g[best] as number) / ML[best]);
  const ideal = nearestUnit(ml, SPOON_UNITS);
  return { unit: best, gPerMl: (food.g[best] as number) / ML[best], derived: best !== ideal };
}

// ───────────────────────── 丸めと表示 ─────────────────────────

/** 1/4 刻みに丸める。ちょうど中間は大きいほうへ（偶数丸めにしない） */
export function roundQuarter(x: number): number {
  return Math.floor(x * 4 + 0.5 + 1e-9) / 4;
}

/** 1/2 刻みに丸める。ちょうど中間は大きいほうへ */
export function roundHalf(x: number): number {
  return Math.floor(x * 2 + 0.5 + 1e-9) / 2;
}

/** 0.25 刻みの数を「2 と 1/2」「3/4」「1」の形に */
export function formatQuarter(x: number): string {
  const whole = Math.floor(x + 1e-9);
  const frac = Math.round((x - whole) * 4);
  const f = ['', '1/4', '1/2', '3/4'][frac];
  if (whole === 0) return f || '0';
  return f ? `${whole} と ${f}` : String(whole);
}

/** g の表示：1g 未満は 0.1g、1g 以上は整数 */
export function formatGrams(g: number): string {
  if (g < 1) return (Math.round(g * 10) / 10).toFixed(1);
  return Math.round(g).toLocaleString('ja-JP');
}

/** mL の表示：100mL 未満は 0.1mL、以上は整数 */
export function formatMl(ml: number): string {
  if (ml < 100) {
    const r = Math.round(ml * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }
  return Math.round(ml).toLocaleString('ja-JP');
}

/** カップ・合の表示：小数第2位まで（不要な 0 は付けない） */
export function formatCups(x: number): string {
  return String(Math.round(x * 100) / 100);
}

export interface SpoonForms {
  /** レシピ表記（大さじの 1/2 を使う。大さじ 1/2 未満は小さじ） */
  recipe: string;
  /** 量れる形（大さじ・小さじ・小さじ 1/2・小さじ 1/4 だけ） */
  measurable: string;
  /** 量れる形のかさ（mL） */
  measurableMl: number;
  /** 丸めの誤差が 10% を超えるか（超えたら g を併記する） */
  roughlyRounded: boolean;
}

/** 少々のしきい値（小さじ 1/4 未満） */
const PINCH_ML = ML.tsp / 4;

/** かさ（mL）を大さじ・小さじの 2 つの形にする */
export function spoonForms(ml: number): SpoonForms {
  // 量れる形
  let measurable: string;
  let measurableMl: number;
  if (ml < PINCH_ML - 1e-9) {
    measurable = '少々（小さじ 1/4 未満）';
    measurableMl = 0;
  } else {
    let tbsp = Math.floor(ml / ML.tbsp + 1e-9);
    let tsp = roundQuarter((ml - tbsp * ML.tbsp) / ML.tsp);
    if (tsp >= 3) {
      tbsp += 1;
      tsp -= 3;
    }
    const parts: string[] = [];
    if (tbsp > 0) parts.push(`大さじ ${tbsp}`);
    if (tsp > 0) parts.push(`小さじ ${formatQuarter(tsp)}`);
    measurable = parts.join(' と ');
    measurableMl = tbsp * ML.tbsp + tsp * ML.tsp;
  }

  // レシピ表記
  let recipe: string;
  let recipeMl: number;
  if (ml >= ML.tbsp / 2 - 1e-9) {
    const t = roundHalf(ml / ML.tbsp);
    recipe = `大さじ ${formatQuarter(t)}`;
    recipeMl = t * ML.tbsp;
  } else if (ml < PINCH_ML - 1e-9) {
    recipe = '少々';
    recipeMl = 0;
  } else {
    const t = roundQuarter(ml / ML.tsp);
    recipe = `小さじ ${formatQuarter(t)}`;
    recipeMl = t * ML.tsp;
  }

  const err = Math.max(Math.abs(measurableMl - ml), Math.abs(recipeMl - ml)) / ml;
  return { recipe, measurable, measurableMl, roughlyRounded: err > 0.1 + 1e-9 };
}

// ───────────────────────── 換算（日本の計量） ─────────────────────────

export interface ConvertResult {
  food: Food;
  grams: number;
  ml: number;
  tsp: number;
  tbsp: number;
  /** カップの値が出典に無い食材は null（カップで量る食材ではないため出さない） */
  cup: number | null;
  /** 米だけ */
  go: number | null;
  /** g とかさを結ぶのに使った出典の値 */
  reference: Reference;
  /** g が「目安（換算）」か（出典の値そのものからではない、または「合」） */
  gramsDerived: boolean;
  spoons: SpoonForms;
  /** 「すりきりで量った目安です」の注記を出すか */
  packedNote: boolean;
}

export type ConvertError = { error: string };

export const ERROR_AMOUNT = '量を入れてください';
export const ERROR_TOO_LARGE = '10kg までの量にしてください（業務用の換算はしていません）';

export function isConvertError(r: ConvertResult | ConvertError): r is ConvertError {
  return 'error' in r;
}

/** かさ（mL）か重さ（g）から全部の単位を出す */
function fromVolumeOrGrams(food: Food, input: { ml: number } | { grams: number }, viaGo = false): ConvertResult | ConvertError {
  let ml: number;
  let grams: number;
  let reference: Reference;
  if ('ml' in input) {
    ml = input.ml;
    reference = referenceForVolume(food, ml);
    grams = ml * reference.gPerMl;
  } else {
    grams = input.grams;
    reference = referenceForGrams(food, grams);
    ml = grams / reference.gPerMl;
  }
  if (!(ml > 0) || !(grams > 0)) return { error: ERROR_AMOUNT };
  if (grams > MAX_GRAMS + 1e-9) return { error: ERROR_TOO_LARGE };
  return {
    food,
    grams,
    ml,
    tsp: ml / ML.tsp,
    tbsp: ml / ML.tbsp,
    cup: food.g.cup !== undefined ? ml / ML.cup : null,
    go: food.rice ? ml / ML.go : null,
    reference,
    gramsDerived: reference.derived || viaGo,
    spoons: spoonForms(ml),
    packedNote: Boolean(food.packed),
  };
}

/** 日本の計量の換算 */
export function convert(foodId: string, amount: number | null, unit: JpUnit, factor = 1): ConvertResult | ConvertError {
  const food = findFood(foodId);
  if (!food || amount === null || !(amount > 0) || !Number.isFinite(amount)) return { error: ERROR_AMOUNT };
  if (!(factor > 0) || !Number.isFinite(factor)) return { error: ERROR_AMOUNT };
  if (!unitsFor(food).includes(unit)) return { error: ERROR_AMOUNT };
  const n = amount * factor;
  if (unit === 'g') return fromVolumeOrGrams(food, { grams: n });
  const ml = unit === 'ml' ? n : n * ML[unit];
  return fromVolumeOrGrams(food, { ml }, unit === 'go');
}

/** 米 1 合（180mL）の g の目安：重量目安表のカップ（200mL）の値から容量の比で出す */
export function riceGoGrams(foodId = 'rice'): number {
  const food = findFood(foodId);
  if (!food?.g.cup) throw new Error(`カップの値が無い: ${foodId}`);
  return (food.g.cup * ML.go) / ML.cup;
}

// ───────────────────────── 海外レシピ ─────────────────────────

export type UsUnit = 'cup' | 'tbsp' | 'tsp' | 'floz' | 'oz' | 'lb' | 'stick';

export const US_UNIT_LABEL: Record<UsUnit, string> = {
  cup: 'cup（US カップ・約 237mL）',
  tbsp: 'tbsp（テーブルスプーン）',
  tsp: 'tsp（ティースプーン）',
  floz: 'fl oz（液量オンス）',
  oz: 'oz（オンス・重さ）',
  lb: 'lb（ポンド）',
  stick: 'stick（バター 1 本・113g）',
};

const US_VOLUME_ML: Partial<Record<UsUnit, number>> = {
  cup: US.cupMl,
  tbsp: US.tbspMl,
  tsp: US.tspMl,
  floz: US.flOzMl,
};
const US_WEIGHT_G: Partial<Record<UsUnit, number>> = {
  oz: US.ozG,
  lb: US.lbG,
  stick: US.stickG,
};

/** 海外レシピの換算。stick はバターの重さ（4 oz）で、食材はバターに固定する */
export function convertUs(foodId: string, amount: number | null, unit: UsUnit, factor = 1): ConvertResult | ConvertError {
  const food = findFood(unit === 'stick' ? 'butter' : foodId);
  if (!food || amount === null || !(amount > 0) || !Number.isFinite(amount)) return { error: ERROR_AMOUNT };
  if (!(factor > 0) || !Number.isFinite(factor)) return { error: ERROR_AMOUNT };
  const n = amount * factor;
  const v = US_VOLUME_ML[unit];
  if (v !== undefined) return fromVolumeOrGrams(food, { ml: n * v });
  return fromVolumeOrGrams(food, { grams: n * (US_WEIGHT_G[unit] as number) });
}

// ───────────────────────── 温度 ─────────────────────────

export interface Celsius {
  celsius: number;
  /** オーブンの目安（5℃ 単位）。ちょうど 5 の倍数なら low === high */
  ovenLow: number;
  ovenHigh: number;
}

/** ℃ = (°F − 32) × 5/9。オーブンの目安として 5℃ 単位の幅も添える */
export function fahrenheitToCelsius(f: number): Celsius | null {
  if (!Number.isFinite(f)) return null;
  const c = ((f - 32) * 5) / 9;
  const r = Math.round(c * 10) / 10;
  return { celsius: r, ovenLow: Math.floor(r / 5 + 1e-9) * 5, ovenHigh: Math.ceil(r / 5 - 1e-9) * 5 };
}

export function formatOven(c: Celsius): string {
  return c.ovenLow === c.ovenHigh ? `約 ${c.ovenLow}℃` : `約 ${c.ovenLow}〜${c.ovenHigh}℃`;
}

// ───────────────────────── 早見表 ─────────────────────────

export interface QuickRow {
  food: Food;
  tsp: number | null;
  tbsp: number | null;
  cup: number | null;
}

/** 早見表の行（出典の値そのもの。換算はしない） */
export function quickTable(foods: readonly Food[] = FOODS): QuickRow[] {
  return foods.map((food) => ({
    food,
    tsp: food.g.tsp ?? null,
    tbsp: food.g.tbsp ?? null,
    cup: food.g.cup ?? null,
  }));
}
