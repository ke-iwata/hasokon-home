/**
 * 延滞税（国税）・延滞金（地方税）の計算ロジック
 *
 * 仕様: docs/features/entaizei-entaikin-keisan.md
 *
 * 純関数のみ。DOM・React・現在時刻に依存しない（「今日」は呼び出し側から渡す）。
 * 日付は 'YYYY-MM-DD' の文字列で受け、`lib/date-parts.ts` の UTC の通算日数で数える
 * （`Date` のタイムゾーンずれを避ける。nissu-keisan と同じ書き方）。
 *
 * v1 の範囲：
 * - 国税は**期限内に申告し、納付だけが遅れた場合**（法定納期限＝納期限）
 * - 一括納付のみ（一部納付後に残額で計算し直すことはしない）
 * - 猶予・減免・国税通則法61条の除算期間は扱わない
 *
 * 出典：
 * - 国税庁 タックスアンサー No.9205「延滞税について」（令和9年分 3.2%／9.5% を 2026-12-14 に照合）
 * - 財務省「延滞税・利子税・還付加算金について」
 * - 国税通則法60条2項・118条3項・119条4項、租税特別措置法94条1項
 * - 地方税法20条の4の2・附則3条の2（住民税326条・自動車税種別割171条・固定資産税369条 ほか）
 */

import { addDays, compareDate, daysBetween, daysInMonth, formatDate, parseDate, type DateParts } from './date-parts';

export type TaxKind = 'kokuzei' | 'chihozei';

/**
 * 【データ更新箇所】年 → 平均貸付割合（%）。財務大臣の告示。
 *
 * **毎年12月に翌年の1行を足す**（次回は 2027-12 に 2028 年＝令和10年分）。
 * 足し忘れると `tests/entaizei.test.ts` が 12月20日以降に落ちる。
 *
 * 割合は平均貸付割合だけを持ち、+1%（特例基準割合）・+1%／+7.3% と本則（7.3%／14.6%）との
 * 低い方は `ratesFor` で出す（2列を手書きすると片方だけ直し忘れるため）。
 *
 * 国税庁 No.9205 の表（2026-12-14 取得）と照合済み：
 * 令和3年 2.5%／8.8%（0.5）・令和4〜7年 2.4%／8.7%（0.4）・令和8年 2.8%／9.1%（0.8）・
 * 令和9年 3.2%／9.5%（1.2）。令和2年以前は式が違う（特例基準割合）ので持たない。
 */
export const AVERAGE_LENDING_RATE: Record<number, number> = {
  2021: 0.5,
  2022: 0.4,
  2023: 0.4,
  2024: 0.4,
  2025: 0.4,
  2026: 0.8,
  2027: 1.2,
};

/** 本則の割合（%） */
export const BASE_LOW_RATE = 7.3;
export const BASE_HIGH_RATE = 14.6;

/** 低い割合が続く期間（月）。国税は2か月、地方税は1か月 */
export const LOW_PERIOD_MONTHS: Record<TaxKind, number> = { kokuzei: 2, chihozei: 1 };

/** 計算の基になる本税の切り捨て単位と、かからない線（未満） */
export const PRINCIPAL_RULE: Record<TaxKind, { unit: number; min: number }> = {
  /** 1万円未満を切り捨て。1万円未満なら延滞税はかからない（国税通則法118条3項） */
  kokuzei: { unit: 10_000, min: 10_000 },
  /** 1,000円未満を切り捨て。2,000円未満なら延滞金はかからない（地方税法20条の4の2） */
  chihozei: { unit: 1_000, min: 2_000 },
};

/** 延滞税・延滞金の額は100円未満切り捨て、1,000円未満なら全額切り捨て（国税・地方税で共通） */
export const AMOUNT_UNIT = 100;
export const AMOUNT_MIN = 1_000;

export const TAX_KIND_LABEL: Record<TaxKind, string> = {
  kokuzei: '延滞税',
  chihozei: '延滞金',
};

/** 登録済みの最初・最後の年 */
export const FIRST_RATE_YEAR = Math.min(...Object.keys(AVERAGE_LENDING_RATE).map(Number));
export const LAST_RATE_YEAR = Math.max(...Object.keys(AVERAGE_LENDING_RATE).map(Number));

/** 割合を 0.1% 単位の整数で持つ（2.8% → 28）。小数の掛け算の誤差を避ける */
function toTenths(pct: number): number {
  return Math.round(pct * 10);
}

/**
 * その年の割合（%）。未登録の年は null。
 * 低い方 = min(7.3, 平均貸付割合 + 1 + 1)、高い方 = min(14.6, 平均貸付割合 + 1 + 7.3)
 */
export function ratesFor(year: number): { low: number; high: number } | null {
  const avg = AVERAGE_LENDING_RATE[year];
  if (avg === undefined) return null;
  const base = toTenths(avg) + 10; // 特例基準割合
  return {
    low: Math.min(toTenths(BASE_LOW_RATE), base + 10) / 10,
    high: Math.min(toTenths(BASE_HIGH_RATE), base + toTenths(7.3)) / 10,
  };
}

/**
 * 起算日から n か月を経過する日。
 * 起算日の n か月後の応当日の前日。応当日が無い月はその月の末日（民法143条2項）。
 * 土日祝でも繰り下げない（繰り下げるのは納期限だけ）。
 */
export function monthsElapsedDay(start: DateParts, n: number): DateParts {
  const total = start.year * 12 + (start.month - 1) + n;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = daysInMonth(year, month);
  if (start.day > last) return { year, month, day: last };
  return addDays({ year, month, day: start.day }, -1);
}

export interface Segment {
  /** 'YYYY-MM-DD'（両端を含む） */
  from: string;
  to: string;
  days: number;
  /** 'low'＝納期限の翌日から1か月（2か月）まで、'high'＝その後 */
  band: 'low' | 'high';
  year: number;
}

/** 期間を年の切り替わり・1か月／2か月の境目で分ける。納付日 ≦ 納期限なら空 */
export function segments(kind: TaxKind, dueDate: string, payDate: string): Segment[] {
  const due = parseDate(dueDate);
  const pay = parseDate(payDate);
  if (!due || !pay || compareDate(pay, due) <= 0) return [];
  const start = addDays(due, 1);
  const lowEnd = monthsElapsedDay(start, LOW_PERIOD_MONTHS[kind]);
  const bands: { from: DateParts; to: DateParts; band: 'low' | 'high' }[] = [];
  if (compareDate(pay, lowEnd) <= 0) {
    bands.push({ from: start, to: pay, band: 'low' });
  } else {
    bands.push({ from: start, to: lowEnd, band: 'low' });
    bands.push({ from: addDays(lowEnd, 1), to: pay, band: 'high' });
  }
  const out: Segment[] = [];
  for (const b of bands) {
    let from = b.from;
    while (compareDate(from, b.to) <= 0) {
      const yearEnd: DateParts = { year: from.year, month: 12, day: 31 };
      const to = compareDate(b.to, yearEnd) < 0 ? b.to : yearEnd;
      out.push({
        from: formatDate(from),
        to: formatDate(to),
        days: daysBetween(from, to) + 1,
        band: b.band,
        year: from.year,
      });
      from = addDays(to, 1);
    }
  }
  return out;
}

export interface SegmentResult extends Segment {
  /** 割合（%） */
  rate: number;
  /** 本税（切り捨て後） × 割合 × 日数 ÷ 365 の1円未満切り捨て */
  amount: number;
}

export type Result =
  | { status: 'invalid' }
  /** 納付日 ≦ 納期限 */
  | { status: 'notDue' }
  /** 期間に割合が未登録の年がある。計算しない（片方だけ出すと少なく見える） */
  | { status: 'unregistered'; year: number }
  | {
      status: 'ok';
      kind: TaxKind;
      principal: number;
      /** 計算の基になる本税（切り捨て後）。かからない線の未満なら 0 */
      basePrincipal: number;
      /** 本税がかからない線の未満だった */
      belowPrincipalMin: boolean;
      rows: SegmentResult[];
      /** 期間ごとの額の合計（端数処理前） */
      rawTotal: number;
      /** 延滞税・延滞金の見込み額（100円未満切り捨て、1,000円未満は0） */
      total: number;
      /** 合計が1,000円未満で全額切り捨てになった */
      belowAmountMin: boolean;
      /** 低い割合の期間の最後の日（1か月／2か月を経過する日） */
      lowEnd: string;
      /** 納付日が低い割合の期間内なら、高い割合に切り替わるまでの日数（切り替わる日 − 納付日） */
      daysUntilHigh: number | null;
      /** 切り替わったあとの高い割合（%）。未登録の年なら null */
      nextHighRate: number | null;
    };

/** 延滞税（国税）・延滞金（地方税）を計算する */
export function calcEntai(kind: TaxKind, principal: number, dueDate: string, payDate: string): Result {
  const due = parseDate(dueDate);
  const pay = parseDate(payDate);
  if (!due || !pay || !Number.isFinite(principal) || principal < 0) return { status: 'invalid' };
  if (compareDate(pay, due) <= 0) return { status: 'notDue' };

  const segs = segments(kind, dueDate, payDate);
  for (const s of segs) {
    if (!ratesFor(s.year)) return { status: 'unregistered', year: s.year };
  }

  const rule = PRINCIPAL_RULE[kind];
  const p = Math.floor(principal);
  const belowPrincipalMin = p < rule.min;
  const basePrincipal = belowPrincipalMin ? 0 : Math.floor(p / rule.unit) * rule.unit;

  const rows: SegmentResult[] = segs.map((s) => {
    const r = ratesFor(s.year)!;
    const rate = s.band === 'low' ? r.low : r.high;
    // 0.1% 単位の整数で掛けて 1円未満を切り捨てる（basePrincipal は最大でも 1e12 程度の想定）
    const amount = Math.floor((basePrincipal * toTenths(rate) * s.days) / (1000 * 365));
    return { ...s, rate, amount };
  });

  const rawTotal = rows.reduce((a, r) => a + r.amount, 0);
  const belowAmountMin = rawTotal < AMOUNT_MIN;
  const total = belowAmountMin ? 0 : Math.floor(rawTotal / AMOUNT_UNIT) * AMOUNT_UNIT;

  const start = addDays(due, 1);
  const lowEndParts = monthsElapsedDay(start, LOW_PERIOD_MONTHS[kind]);
  const highStart = addDays(lowEndParts, 1);
  const inLow = compareDate(pay, lowEndParts) <= 0;

  return {
    status: 'ok',
    kind,
    principal: p,
    basePrincipal,
    belowPrincipalMin,
    rows,
    rawTotal,
    total,
    belowAmountMin,
    lowEnd: formatDate(lowEndParts),
    daysUntilHigh: inLow ? daysBetween(pay, highStart) : null,
    nextHighRate: inLow ? (ratesFor(highStart.year)?.high ?? null) : null,
  };
}

/** 'YYYY-MM-DD' を n 日後にずらす（不正な日付は null） */
export function shiftDays(date: string, n: number): string | null {
  const d = parseDate(date);
  return d ? formatDate(addDays(d, n)) : null;
}

/** 'YYYY-MM-DD' を nか月後にずらす（応当日が無ければ末日）。不正な日付は null */
export function shiftMonths(date: string, n: number): string | null {
  const d = parseDate(date);
  if (!d) return null;
  const total = d.year * 12 + (d.month - 1) + n;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return formatDate({ year, month, day: Math.min(d.day, daysInMonth(year, month)) });
}

export interface DuePreset {
  label: string;
  /** 休日の繰り下げを済ませた納期限 */
  date: string;
  kind: TaxKind;
  note?: string;
}

/**
 * 【データ更新箇所】「よくある納期限」のボタン。**全国で同じ日のものだけ**。
 * 休日の繰り下げ（国税通則法10条2項・地方税法20条の5第2項）を済ませた日を持つ。
 * 住民税（普通徴収）・固定資産税・軽自動車税は市区町村ごとに期別の納期限が違うので出さない。
 */
export const DUE_PRESETS: DuePreset[] = [
  { label: '所得税の確定申告（2026年3月16日）', date: '2026-03-16', kind: 'kokuzei' },
  { label: '所得税の確定申告（2027年3月15日）', date: '2027-03-15', kind: 'kokuzei' },
  { label: '個人事業者の消費税（2026年3月31日）', date: '2026-03-31', kind: 'kokuzei' },
  { label: '個人事業者の消費税（2027年3月31日）', date: '2027-03-31', kind: 'kokuzei' },
  {
    label: '自動車税（多くの都道府県・2026年6月1日）',
    date: '2026-06-01',
    kind: 'chihozei',
    note: '一部の都道府県は納期限が違います。納税通知書の日付を優先してください',
  },
];

/** 期間の表示（年を省く）：'2026-06-02'〜'2026-07-01' → '6/2〜7/1' */
export function periodLabel(from: string, to: string): string {
  const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
  return from === to ? md(from) : `${md(from)}〜${md(to)}`;
}
