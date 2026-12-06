/**
 * 家電の電気代 計算機の計算ロジック（純関数のみ）
 *
 * 仕様: docs/features/kaden-denkidai-keisan.md
 *
 * 電気代（円） = 消費電力(W) ÷ 1000 × 使用時間(h) × 電気料金単価(円/kWh)
 * 年間消費電力量（kWh/年。省エネラベルの数字）の家電は、kWh/年 × 単価 を 12 か月で割る。
 *
 * 単価と補助は持ち直さない：
 * - 単価の既定は lib/aircon-denkidai.ts の DEFAULT_UNIT_PRICE（目安単価 31 円/kWh）
 * - 補助（電気・ガス料金支援）の表・使用月・請求月は lib/denki-gas-shien.ts
 *
 * **家電の W はこのファイルの PRESETS の1か所に持つ。** 暖房費比較（danbohi-hikaku）の
 * こたつ・電気ストーブの入力例は heaterExampleWatt() でここから引く（同じサイトで同じ家電の W がずれないため）。
 *
 * 【データ更新箇所】PRESETS（値・出典・確認日）。出典が①資源エネルギー庁 ②業界団体の値は
 * source.kind = 'official' と URL、それ以外は 'typical'（一般的な定格の範囲）。
 * 'typical' の値を確かめた機種（メーカー・型番）は、画面に出さずこのファイルのコメントにだけ残す
 */

import { DEFAULT_UNIT_PRICE } from './aircon-denkidai';
import { electricityDiscountYen } from './denki-gas-shien';

export { DEFAULT_UNIT_PRICE };

// ============================================================
// 【データ更新箇所】プリセット
// ============================================================

export type Level = 'high' | 'mid' | 'low';

export const LEVEL_LABELS: Record<Level, string> = { high: '強', mid: '中', low: '弱' };

/** 出典。official は画面に出す（公的機関・業界団体だけ）。typical は「一般的な定格の範囲」とだけ書く */
export type PresetSource =
  | { kind: 'official'; label: string; url: string; checkedOn: string }
  | { kind: 'typical'; checkedOn: string };

/** 使い方の単位。hour＝1日に何時間、use＝1回に何分 × 1日に何回 */
export type TimeUnit = 'hour' | 'use';

interface PresetBase {
  id: string;
  label: string;
  source: PresetSource;
}

export interface WattPreset extends PresetBase {
  mode: 'watt';
  /** 強弱のない家電の W */
  watt?: number;
  /** 強弱で W が変わる家電（こたつ・電気毛布・ヒーター類） */
  levels?: Partial<Record<Level, number>>;
  /** 入力の既定 */
  timeUnit: TimeUnit;
  /** hour のとき 1日の時間、use のとき 1回の分 */
  time: number;
  /** use のとき 1日の回数 */
  usesPerDay?: number;
  daysPerMonth: number;
}

export interface KwhYearPreset extends PresetBase {
  mode: 'kwhYear';
  kwhPerYear: number;
}

export type Preset = WattPreset | KwhYearPreset;

/** 確認日（このPRで値を決めた日） */
export const PRESETS_CHECKED_ON = '2026-12-06';

const typical: PresetSource = { kind: 'typical', checkedOn: PRESETS_CHECKED_ON };

/**
 * 家全体の待機時消費電力量（kWh/年・1世帯あたり）。
 * 資源エネルギー庁「省エネ性能カタログ 2012年夏版」の図（出典：省エネルギーセンター
 * 「平成20年度 待機時消費電力調査報告書」）の 285 kWh/年。同じ図の全消費電力量は 4,734 kWh/年（約6%）
 */
export const STANDBY_KWH_PER_YEAR = 285;
export const STANDBY_SOURCE: PresetSource = {
  kind: 'official',
  label: '資源エネルギー庁「省エネ性能カタログ 2012年夏版」（省エネルギーセンター「平成20年度 待機時消費電力調査報告書」）',
  url: 'https://seihinjyoho.go.jp/frontguide/pdf/catalog/2012/seinoucatalog_2012summer.pdf',
  checkedOn: PRESETS_CHECKED_ON,
};

/** 待機電力の行の id（「行として足す」の切り替えで使う） */
export const STANDBY_ID = 'standby';

/** 手入力の行の id */
export const CUSTOM_ID = 'custom';

/**
 * プリセット。並びは画面の選択肢の順（冬の暖房 → 台所・家事 → 通年）。
 * W は「一般的な定格の範囲」の中ほど。強弱のある暖房器具は、サーモスタットで入り切りする分を見込まない定格の目安。
 * TODO（public にする PR まで）：typical の値を複数機種の取扱説明書で確かめ、確かめた機種をここに書き、
 * sourceText() の文言を「複数機種の取扱説明書を確認」に改める（仕様「プリセット」）
 */
export const PRESETS: readonly Preset[] = [
  { id: 'kotatsu', label: 'こたつ', mode: 'watt', levels: { high: 300, mid: 200, low: 100 }, timeUnit: 'hour', time: 5, daysPerMonth: 30, source: typical },
  { id: 'denki-mofu', label: '電気毛布', mode: 'watt', levels: { high: 55, mid: 30, low: 15 }, timeUnit: 'hour', time: 8, daysPerMonth: 30, source: typical },
  { id: 'carpet-2jo', label: '電気カーペット（2畳）', mode: 'watt', levels: { high: 500, mid: 300, low: 150 }, timeUnit: 'hour', time: 5, daysPerMonth: 30, source: typical },
  { id: 'carpet-3jo', label: '電気カーペット（3畳）', mode: 'watt', levels: { high: 750, mid: 450, low: 220 }, timeUnit: 'hour', time: 5, daysPerMonth: 30, source: typical },
  { id: 'ceramic-heater', label: 'セラミックファンヒーター', mode: 'watt', levels: { high: 1200, low: 600 }, timeUnit: 'hour', time: 3, daysPerMonth: 30, source: typical },
  { id: 'oil-heater', label: 'オイルヒーター', mode: 'watt', levels: { high: 1200, mid: 700, low: 500 }, timeUnit: 'hour', time: 8, daysPerMonth: 30, source: typical },
  { id: 'denki-stove', label: '電気ストーブ', mode: 'watt', levels: { high: 800, low: 400 }, timeUnit: 'hour', time: 3, daysPerMonth: 30, source: typical },
  { id: 'dryer', label: 'ドライヤー', mode: 'watt', watt: 1200, timeUnit: 'use', time: 10, usesPerDay: 1, daysPerMonth: 30, source: typical },
  { id: 'microwave', label: '電子レンジ', mode: 'watt', watt: 1300, timeUnit: 'use', time: 3, usesPerDay: 2, daysPerMonth: 30, source: typical },
  { id: 'kettle', label: '電気ケトル', mode: 'watt', watt: 1250, timeUnit: 'use', time: 3, usesPerDay: 2, daysPerMonth: 30, source: typical },
  { id: 'rice-cook', label: '炊飯器（炊飯）', mode: 'watt', watt: 1000, timeUnit: 'use', time: 30, usesPerDay: 1, daysPerMonth: 30, source: typical },
  { id: 'rice-warm', label: '炊飯器（保温）', mode: 'watt', watt: 20, timeUnit: 'hour', time: 6, daysPerMonth: 30, source: typical },
  { id: 'fridge', label: '冷蔵庫', mode: 'kwhYear', kwhPerYear: 300, source: typical },
  { id: 'washer-dryer', label: '洗濯乾燥機（乾燥）', mode: 'watt', watt: 1200, timeUnit: 'use', time: 120, usesPerDay: 1, daysPerMonth: 8, source: typical },
  { id: 'dishwasher', label: '食器洗い乾燥機', mode: 'watt', watt: 1200, timeUnit: 'use', time: 60, usesPerDay: 1, daysPerMonth: 30, source: typical },
  { id: 'vacuum', label: '掃除機', mode: 'watt', watt: 1000, timeUnit: 'use', time: 15, usesPerDay: 1, daysPerMonth: 20, source: typical },
  { id: 'tv', label: 'テレビ', mode: 'kwhYear', kwhPerYear: 100, source: typical },
  { id: 'desktop-pc', label: 'デスクトップPC', mode: 'watt', watt: 150, timeUnit: 'hour', time: 4, daysPerMonth: 30, source: typical },
  { id: 'note-pc', label: 'ノートPC', mode: 'watt', watt: 30, timeUnit: 'hour', time: 4, daysPerMonth: 30, source: typical },
  { id: 'game', label: '据え置きゲーム機', mode: 'watt', watt: 150, timeUnit: 'hour', time: 2, daysPerMonth: 30, source: typical },
  { id: 'phone-charge', label: 'スマホの充電', mode: 'watt', watt: 10, timeUnit: 'hour', time: 2, daysPerMonth: 30, source: typical },
  { id: 'led-light', label: 'LED照明（シーリングライト）', mode: 'watt', watt: 40, timeUnit: 'hour', time: 6, daysPerMonth: 30, source: typical },
  { id: 'toilet-seat', label: '温水洗浄便座', mode: 'kwhYear', kwhPerYear: 150, source: typical },
  { id: 'fan', label: '扇風機', mode: 'watt', watt: 30, timeUnit: 'hour', time: 8, daysPerMonth: 30, source: typical },
  { id: 'dehumidifier', label: '除湿機', mode: 'watt', watt: 250, timeUnit: 'hour', time: 6, daysPerMonth: 30, source: typical },
  { id: 'wifi-router', label: 'Wi-Fiルーター（24時間）', mode: 'watt', watt: 10, timeUnit: 'hour', time: 24, daysPerMonth: 30, source: typical },
  { id: STANDBY_ID, label: '待機電力（家全体）', mode: 'kwhYear', kwhPerYear: STANDBY_KWH_PER_YEAR, source: STANDBY_SOURCE },
];

/** 画面向けの出典の文（official は出典名、typical は「一般的な定格の範囲」） */
export function sourceText(p: Preset): string {
  return p.source.kind === 'official'
    ? `${p.source.label}（${p.source.checkedOn}確認）`
    : `一般的な定格の範囲の目安（${p.source.checkedOn}時点。お使いの機種の取扱説明書・銘板の値に置き換えてください）`;
}

export function findPreset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** 強弱のある家電の、使える強弱（強 → 弱の順） */
export function levelsOf(p: Preset): Level[] {
  if (p.mode !== 'watt' || !p.levels) return [];
  return (['high', 'mid', 'low'] as const).filter((l) => p.levels![l] !== undefined);
}

/** プリセットの W（強弱があればその段。無い段なら強） */
export function presetWatt(p: WattPreset, level?: Level): number {
  if (p.levels) {
    const ls = levelsOf(p);
    const l = level && ls.includes(level) ? level : ls[0];
    return p.levels[l] ?? 0;
  }
  return p.watt ?? 0;
}

/**
 * 暖房費比較（danbohi-hikaku）の入力例の W。暖房費比較の「電気ストーブ・セラミックヒーター」は
 * 電気ストーブの強、「こたつ」はこたつの強
 */
export function heaterExampleWatt(kind: 'kotatsu' | 'electric'): number {
  const p = findPreset(kind === 'kotatsu' ? 'kotatsu' : 'denki-stove') as WattPreset;
  return presetWatt(p, 'high');
}

// ============================================================
// 計算
// ============================================================

/** 1行の入力。空欄・不正は 0 として扱う */
export type ApplianceRow =
  | {
      mode: 'watt';
      watt: number;
      timeUnit: TimeUnit;
      /** hour：1日の時間 / use：1回の分 */
      time: number;
      /** use のときの 1日の回数 */
      usesPerDay: number;
      daysPerMonth: number;
      count: number;
    }
  | { mode: 'kwhYear'; kwhPerYear: number; count: number };

export interface RowCost {
  /** 1回（use）または1時間（hour）の電気代（円・丸める前）。kWh/年の行は null */
  perUnit: number | null;
  perDay: number;
  perMonth: number;
  perYear: number;
  kwhMonth: number;
  kwhYear: number;
}

const nn = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/** 1行の電気代（丸める前。台数を掛けた値） */
export function calcRow(row: ApplianceRow, unitPrice: number): RowCost {
  const price = nn(unitPrice);
  const count = nn(row.count);
  if (row.mode === 'kwhYear') {
    const kwhYear = nn(row.kwhPerYear) * count;
    return {
      perUnit: null,
      perDay: (kwhYear / 365) * price,
      perMonth: (kwhYear / 12) * price,
      perYear: kwhYear * price,
      kwhMonth: kwhYear / 12,
      kwhYear,
    };
  }
  const kw = (nn(row.watt) / 1000) * count;
  const hoursPerUnit = row.timeUnit === 'use' ? nn(row.time) / 60 : 1;
  const hoursPerDay = row.timeUnit === 'use' ? (nn(row.time) / 60) * nn(row.usesPerDay) : nn(row.time);
  const days = nn(row.daysPerMonth);
  const kwhMonth = kw * hoursPerDay * days;
  return {
    perUnit: kw * hoursPerUnit * price,
    perDay: kw * hoursPerDay * price,
    perMonth: kwhMonth * price,
    perYear: kwhMonth * price * 12,
    kwhMonth,
    kwhYear: kwhMonth * 12,
  };
}

export interface BreakdownItem {
  index: number;
  perMonth: number;
  /** 月の合計に占める割合（0〜1） */
  share: number;
}

export interface Totals {
  /** 丸める前の値を足してから四捨五入 */
  perMonth: number;
  perYear: number;
  kwhMonth: number;
  /** 行ごとに四捨五入した額の合計（perMonth とずれたら注記を出す） */
  rowsRoundedSum: number;
  /** 内訳（割合の大きい順。0 円の行は出さない） */
  breakdown: BreakdownItem[];
}

export function calcTotals(rows: readonly RowCost[]): Totals {
  const rawMonth = rows.reduce((s, r) => s + r.perMonth, 0);
  const rawYear = rows.reduce((s, r) => s + r.perYear, 0);
  const kwhMonth = rows.reduce((s, r) => s + r.kwhMonth, 0);
  const breakdown = rows
    .map((r, index) => ({ index, perMonth: r.perMonth, share: rawMonth > 0 ? r.perMonth / rawMonth : 0 }))
    .filter((b) => b.perMonth > 0)
    .sort((a, b) => b.perMonth - a.perMonth || a.index - b.index);
  return {
    perMonth: Math.round(rawMonth),
    perYear: Math.round(rawYear),
    kwhMonth,
    rowsRoundedSum: rows.reduce((s, r) => s + Math.round(r.perMonth), 0),
    breakdown,
  };
}

export interface ShienResult {
  /** 値引き前の月の合計（円） */
  before: number;
  /** 値引き額（円）＝ 月の kWh × 値引き単価 */
  discount: number;
  /** 値引き後の月の合計（円） */
  after: number;
}

/**
 * 月の合計から、その使用月の補助（低圧）を引く。支援の月でなければ discount 0。
 * 単価は値引き前の電力量料金単価を入れてもらう前提（請求額 ÷ 使用量の単価は値引き後なので二重に引く）
 */
export function applyShien(rows: readonly RowCost[], usageMonth: string): ShienResult {
  const rawMonth = rows.reduce((s, r) => s + r.perMonth, 0);
  const kwhMonth = rows.reduce((s, r) => s + r.kwhMonth, 0);
  const discount = electricityDiscountYen(kwhMonth, usageMonth);
  return {
    before: Math.round(rawMonth),
    discount: Math.round(discount),
    after: Math.max(0, Math.round(rawMonth - discount)),
  };
}

// ============================================================
// URL 共有（家電の行と単価だけ）
// ============================================================

/** 画面の1行（共有・保存の単位） */
export interface RowSpec {
  presetId: string;
  level?: Level;
  row: ApplianceRow;
}

export const MAX_ROWS = 20;

const num = (s: string | undefined) => {
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/**
 * 行を URL のクエリ（r=）の文字列に。
 * - W の行：`id[@level]:W:h時間` または `id[@level]:W:m分x回:日数:台数`
 * - kWh/年の行：`id:yKWh:台数`
 */
export function encodeRows(rows: readonly RowSpec[]): string {
  return rows
    .slice(0, MAX_ROWS)
    .map(({ presetId, level, row }) => {
      const id = level ? `${presetId}@${level}` : presetId;
      if (row.mode === 'kwhYear') return `${id}:y${row.kwhPerYear}:${row.count}`;
      const t = row.timeUnit === 'use' ? `m${row.time}x${row.usesPerDay}` : `h${row.time}`;
      return `${id}:${row.watt}:${t}:${row.daysPerMonth}:${row.count}`;
    })
    .join(',');
}

/** encodeRows の逆。読めない行は捨てる（知らない id は手入力の行として受ける） */
export function decodeRows(text: string): RowSpec[] {
  const out: RowSpec[] = [];
  for (const part of text.split(',')) {
    if (out.length >= MAX_ROWS) break;
    const f = part.split(':');
    if (f.length < 3) continue;
    const [idPart, levelPart] = f[0].split('@');
    const presetId = /^[a-z0-9-]{1,30}$/.test(idPart) && findPreset(idPart) ? idPart : CUSTOM_ID;
    const level = levelPart === 'high' || levelPart === 'mid' || levelPart === 'low' ? levelPart : undefined;
    if (f[1].startsWith('y')) {
      out.push({ presetId, level, row: { mode: 'kwhYear', kwhPerYear: num(f[1].slice(1)), count: num(f[2]) || 1 } });
      continue;
    }
    if (f.length < 5) continue;
    const t = f[2];
    let timeUnit: TimeUnit = 'hour';
    let time = 0;
    let usesPerDay = 1;
    if (t.startsWith('m')) {
      timeUnit = 'use';
      const [mins, uses] = t.slice(1).split('x');
      time = num(mins);
      usesPerDay = num(uses);
    } else if (t.startsWith('h')) {
      time = num(t.slice(1));
    } else continue;
    out.push({
      presetId,
      level,
      row: { mode: 'watt', watt: num(f[1]), timeUnit, time, usesPerDay, daysPerMonth: Math.min(31, num(f[3])), count: num(f[4]) || 1 },
    });
  }
  return out;
}

/** プリセットから既定の行を作る */
export function rowFromPreset(p: Preset, level?: Level): RowSpec {
  if (p.mode === 'kwhYear') return { presetId: p.id, row: { mode: 'kwhYear', kwhPerYear: p.kwhPerYear, count: 1 } };
  const l = levelsOf(p).length > 0 ? (level && levelsOf(p).includes(level) ? level : levelsOf(p)[0]) : undefined;
  return {
    presetId: p.id,
    level: l,
    row: {
      mode: 'watt',
      watt: presetWatt(p, l),
      timeUnit: p.timeUnit,
      time: p.time,
      usesPerDay: p.usesPerDay ?? 1,
      daysPerMonth: p.daysPerMonth,
      count: 1,
    },
  };
}

/** 最初に出す行（ドライヤー・冷蔵庫・こたつ） */
export function defaultRows(): RowSpec[] {
  return ['dryer', 'fridge', 'kotatsu'].map((id) => rowFromPreset(findPreset(id)!));
}

// ============================================================
// 表示
// ============================================================

export function formatYen(n: number): string {
  return Math.round(n).toLocaleString('ja-JP');
}

/** 1円未満の額は小数第1位まで（「1回 0.3円」が「0円」にならないように） */
export function formatSmallYen(n: number): string {
  if (n > 0 && n < 10) return (Math.round(n * 10) / 10).toLocaleString('ja-JP', { maximumFractionDigits: 1 });
  return formatYen(n);
}

export function formatKwh(n: number): string {
  return (Math.round(n * 10) / 10).toLocaleString('ja-JP', { maximumFractionDigits: 1 });
}
