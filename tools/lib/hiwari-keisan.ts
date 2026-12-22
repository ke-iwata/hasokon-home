/**
 * 日割り計算（家賃・給与・月額料金）
 *
 * 仕様: docs/features/hiwari-keisan.md
 *
 * 月額と期間から、**分母の取り方ごとの金額を並べて**出す。どの方式が正しいかは
 * 賃貸借契約・就業規則（賃金規程）で決まり、法律に一律の決まりは無いので、
 * ここでは1つに断定しない（「一番安い」「正しい」の印も付けない）。
 *
 * 計算の約束
 * - 日付は `DateParts`（年・月・日）。時刻・タイムゾーンを持ち込まない
 * - 金額は整数の円で受け、**割り算は最後の1回だけ**（`月額 × 日数` を先に掛けてから割る）。
 *   途中で丸めない。端数処理は `lib/rounding.ts`
 * - 祝日は `lib/nissu-keisan.ts` の `HOLIDAYS` の1か所だけを使う（表を写さない）。
 *   範囲は `inHolidayRange()` で**計算期間のすべての日**を判定し、一部でも範囲外なら
 *   祝日を使う行はすべて出さない（概算で埋めない）
 *
 * 純関数のみで DOM/React には依存しない。
 */

import {
  addDays,
  compareDate,
  daysBetween,
  daysInMonth,
  dayOfWeek,
  isLeapYear,
  type DateParts,
} from './date-parts';
import { inHolidayRange, isHoliday } from './nissu-keisan';
import { roundBy, type Rounding } from './rounding';

/** 既定の端数処理。契約・規程に定めが無ければ切り捨て（仕様書 FAQ 8） */
export const DEFAULT_ROUNDING: Rounding = 'floor';

/** 入力できる金額の上限（1億円）。桁あふれと打ち間違いを避ける */
export const MAX_AMOUNT = 100_000_000;

/** 方式の行。`amount` は丸めたあとの円 */
export interface MethodRow {
  id: string;
  /** 方式の名前（「その月の日数で割る」など） */
  label: string;
  /** 月額に掛ける倍率（365日割の「× 12」）。無ければ 1 */
  multiplier?: number;
  /** 式の説明（「80,000円 × 22日 ÷ 31日」の形の材料） */
  numeratorDays: number;
  denominator: number;
  /** 分母の単位の説明（「31日」「19日（所定労働日）」など） */
  denominatorLabel: string;
  amount: number;
}

/** 金額として使える値か（0以上の整数・上限以下） */
export function isValidAmount(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= MAX_AMOUNT;
}

/** 期間 from〜to（両端を含む）の日をすべて返す */
export function daysInRange(from: DateParts, to: DateParts): DateParts[] {
  const n = daysBetween(from, to);
  if (n < 0) return [];
  return Array.from({ length: n + 1 }, (_, i) => addDays(from, i));
}

/** 期間の暦日数（両端を含む）。to が前なら 0 */
export function calendarDays(from: DateParts, to: DateParts): number {
  return Math.max(0, daysBetween(from, to) + 1);
}

/** 最大と最小の差（「最大◯円の差」）。行が無ければ 0 */
export function maxSpread(rows: MethodRow[]): number {
  if (rows.length === 0) return 0;
  const amounts = rows.map((r) => r.amount);
  return Math.max(...amounts) - Math.min(...amounts);
}

// ---------------------------------------------------------------- 家賃

export type RentEvent = 'move-in' | 'move-out';

export interface RentInput {
  /** 家賃（月額・円） */
  rent: number;
  /** 管理費・共益費（月額・円） */
  fee: number;
  /** 管理費も日割りするか。false なら管理費は1か月分をそのまま足す */
  prorateFee: boolean;
  event: RentEvent;
  /** 入居日 または 退去日 */
  date: DateParts;
  rounding?: Rounding;
  /** 365日割の分母。うるう年に 366 を選べる */
  yearDays?: 365 | 366;
  /** 入居のとき、翌月分の前払いも足すか */
  prepayNextMonth?: boolean;
}

export interface RentResult {
  /** 日割りの対象の期間（両端を含む） */
  from: DateParts;
  to: DateParts;
  days: number;
  /** その月の日数 */
  monthDays: number;
  rows: MethodRow[];
  /** 管理費を日割りしないとき、各行に足した管理費（1か月分）。日割りするなら 0 */
  fixedFee: number;
  /** 翌月分の前払い（家賃＋管理費の1か月分）。足さないなら 0 */
  nextMonth: number;
  /** 最大と最小の差 */
  spread: number;
}

/**
 * 家賃の日割り。入居は入居日〜その月の末日、退去はその月の1日〜退去日（両端を数える）。
 *
 * 3方式：その月の日数で割る／30日で割る／365日（または366日）で割る。
 * 365日割は `月額 × 12 × 日数 ÷ 365`。
 */
export function calcRent(input: RentInput): RentResult | null {
  const { rent, fee, prorateFee, event, date } = input;
  if (!isValidAmount(rent) || !isValidAmount(fee)) return null;
  const rounding = input.rounding ?? DEFAULT_ROUNDING;
  const yearDays = input.yearDays ?? 365;
  const monthDays = daysInMonth(date.year, date.month);
  const from = event === 'move-in' ? date : { ...date, day: 1 };
  const to = event === 'move-in' ? { ...date, day: monthDays } : date;
  const days = calendarDays(from, to);

  const base = prorateFee ? rent + fee : rent;
  const fixedFee = prorateFee ? 0 : fee;

  const rows: MethodRow[] = [
    {
      id: 'month-days',
      label: 'その月の日数で割る',
      numeratorDays: days,
      denominator: monthDays,
      denominatorLabel: `${monthDays}日`,
      amount: roundBy((base * days) / monthDays, rounding) + fixedFee,
    },
    {
      id: '30-days',
      label: '30日で割る',
      numeratorDays: days,
      denominator: 30,
      denominatorLabel: '30日',
      amount: roundBy((base * days) / 30, rounding) + fixedFee,
    },
    {
      id: 'year-days',
      label: `${yearDays}日で割る（月額×12）`,
      multiplier: 12,
      numeratorDays: days,
      denominator: yearDays,
      denominatorLabel: `${yearDays}日`,
      amount: roundBy((base * 12 * days) / yearDays, rounding) + fixedFee,
    },
  ];

  const nextMonth = event === 'move-in' && input.prepayNextMonth ? rent + fee : 0;
  return { from, to, days, monthDays, rows, fixedFee, nextMonth, spread: maxSpread(rows) };
}

/** 365日割の分母に 366 を選ぶ意味がある年か（その年がうるう年） */
export function canUse366(date: DateParts): boolean {
  return isLeapYear(date.year);
}

// ---------------------------------------------------------------- 給与

/** 締め日。'end' は末日締め、数値は 1〜28 日締め */
export type ClosingDay = 'end' | number;

/** 締め日として受け付ける日（29〜31日は月によって無いので末日締めを選んでもらう） */
export function isValidClosingDay(c: ClosingDay): boolean {
  return c === 'end' || (Number.isInteger(c) && c >= 1 && c <= 28);
}

/** 計算期間（両端を含む） */
export interface PayPeriod {
  from: DateParts;
  to: DateParts;
}

/**
 * 当月（year, month）に締める計算期間。
 * 末日締めならその月の1日〜末日、c日締めなら「前月の c+1 日〜当月の c 日」
 */
export function payPeriodEndingIn(year: number, month: number, closing: ClosingDay): PayPeriod {
  if (closing === 'end') {
    return { from: { year, month, day: 1 }, to: { year, month, day: daysInMonth(year, month) } };
  }
  const to = { year, month, day: closing };
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  return { from: { year: prevYear, month: prevMonth, day: closing + 1 }, to };
}

/** その日を含む計算期間 */
export function payPeriodContaining(date: DateParts, closing: ClosingDay): PayPeriod {
  if (closing === 'end' || date.day <= closing) {
    return payPeriodEndingIn(date.year, date.month, closing);
  }
  const nextMonth = date.month === 12 ? 1 : date.month + 1;
  const nextYear = date.month === 12 ? date.year + 1 : date.year;
  return payPeriodEndingIn(nextYear, nextMonth, closing);
}

/** 休日の設定 */
export interface HolidayRule {
  /** 休みの曜日（0=日〜6=土） */
  weekdays: number[];
  /** 国民の祝日（振替休日・国民の休日を含む）を休みにするか */
  holidays: boolean;
  /** 年末年始（12/29〜1/3）を休みにするか */
  yearEnd: boolean;
}

/** 休日の設定の選択肢（土日祝が既定） */
export const HOLIDAY_PRESETS: { id: string; label: string; rule: Omit<HolidayRule, 'yearEnd'> }[] = [
  { id: 'sat-sun-hol', label: '土日祝', rule: { weekdays: [0, 6], holidays: true } },
  { id: 'sat-sun', label: '土日', rule: { weekdays: [0, 6], holidays: false } },
  { id: 'sun-hol', label: '日曜と祝日', rule: { weekdays: [0], holidays: true } },
];

export const DEFAULT_HOLIDAY_RULE: HolidayRule = { weekdays: [0, 6], holidays: true, yearEnd: false };

/** 年末年始（12/29〜1/3）か */
export function isYearEndBreak(d: DateParts): boolean {
  return (d.month === 12 && d.day >= 29) || (d.month === 1 && d.day <= 3);
}

/** 休みの理由。所定労働日なら null。祝日の表の範囲外の日は祝日として数えない（呼ぶ側で範囲を確かめる） */
export function offReason(d: DateParts, rule: HolidayRule): 'weekday' | 'holiday' | 'year-end' | null {
  if (rule.weekdays.includes(dayOfWeek(d))) return 'weekday';
  if (rule.holidays && isHoliday(d)) return 'holiday';
  if (rule.yearEnd && isYearEndBreak(d)) return 'year-end';
  return null;
}

/** 所定労働日か（`isBusinessDay` の考え方に、曜日・祝日・年末年始の設定を足し引きしたもの） */
export function isWorkDay(d: DateParts, rule: HolidayRule): boolean {
  return offReason(d, rule) === null;
}

/**
 * 期間のすべての日が祝日の表の範囲内か。祝日を休みにしない設定なら表を使わないので true
 */
export function holidaysAvailable(period: PayPeriod, rule: HolidayRule): boolean {
  if (!rule.holidays) return true;
  return daysInRange(period.from, period.to).every(inHolidayRange);
}

/** 期間の所定労働日数 */
export function countWorkDays(from: DateParts, to: DateParts, rule: HolidayRule): number {
  return daysInRange(from, to).filter((d) => isWorkDay(d, rule)).length;
}

/** カレンダーの1日 */
export interface CalendarDay {
  date: DateParts;
  /** 計算期間の中の日か（期間の前後の空きマスは false） */
  inPeriod: boolean;
  /** 在籍している日か（入社日以後・退職日以前） */
  employed: boolean;
  /** 所定労働日か。祝日の表が使えない期間では祝日を休みにしない */
  work: boolean;
  /** 休みの理由（表示用） */
  off: 'weekday' | 'holiday' | 'year-end' | null;
}

export type SalaryEvent = 'join' | 'leave' | 'absence';

export interface SalaryInput {
  /** 月給（日割りの対象になる手当を含めた額） */
  salary: number;
  closing: ClosingDay;
  event: SalaryEvent;
  /** 入社日・退職日。欠勤控除では使わない */
  date?: DateParts;
  /** 欠勤控除のとき、締める月 */
  periodYear?: number;
  periodMonth?: number;
  /** 欠勤日数（欠勤控除のとき） */
  absenceDays?: number;
  rule: HolidayRule;
  /** 年間休日数（方式3の月平均所定労働日数に使う） */
  annualHolidays: number;
  rounding?: Rounding;
}

/** 方式3の年の日数。残業代の計算機（`lib/zangyodai.ts`）と同じく 365 で見る */
export const DAYS_PER_YEAR = 365;

/** 年間休日数の既定値（残業代の計算機と同じ 120 日） */
export const DEFAULT_ANNUAL_HOLIDAYS = 120;

export interface SalaryResult {
  period: PayPeriod;
  /** 計算期間の暦日数 */
  periodDays: number;
  /** 在籍した暦日数（欠勤控除では期間の暦日数） */
  employedDays: number;
  /** 計算期間の所定労働日数。祝日の表が使えないときは null */
  periodWorkDays: number | null;
  /** 在籍中の所定労働日数。祝日の表が使えないときは null */
  employedWorkDays: number | null;
  /** 月平均所定労働日数（(365 − 年間休日) ÷ 12）。年間休日が不正なら null */
  monthlyAverageWorkDays: number | null;
  /** 祝日の表の範囲外の日を含むので、祝日を使う行を出していない */
  holidayOutOfRange: boolean;
  /** 方式の行（入社・退職：支給額、欠勤控除：差し引かれたあとの支給額） */
  rows: MethodRow[];
  /** 欠勤控除のとき、行ごとの控除額（rows と同じ順・同じ id） */
  deductions?: { id: string; amount: number }[];
  calendar: CalendarDay[];
  spread: number;
}

/**
 * 給与の日割り（入社月・退職月・欠勤控除）
 *
 * 1. 暦日割：月給 × 在籍した暦日 ÷ 計算期間の暦日数
 * 2. 所定労働日割：月給 × 在籍中の所定労働日 ÷ 計算期間の所定労働日数（祝日は HOLIDAYS）
 * 3. 平均の所定労働日割：月給 × 在籍中の所定労働日 × 12 ÷ (365 − 年間休日数)
 *
 * 欠勤控除は 2 と 3 だけ（暦日割は欠勤控除には普通使わない）。3 は年間休日数の入力から
 * 月平均を出すので、祝日の表が使えない期間でも出す。
 */
export function calcSalary(input: SalaryInput): SalaryResult | null {
  const { salary, closing, event, rule, annualHolidays } = input;
  if (!isValidAmount(salary) || !isValidClosingDay(closing)) return null;
  const rounding = input.rounding ?? DEFAULT_ROUNDING;

  let period: PayPeriod;
  if (event === 'absence') {
    if (!input.periodYear || !input.periodMonth) return null;
    period = payPeriodEndingIn(input.periodYear, input.periodMonth, closing);
  } else {
    if (!input.date) return null;
    period = payPeriodContaining(input.date, closing);
  }

  const holidayOk = holidaysAvailable(period, rule);
  // 祝日の表が使えないときは、カレンダーでも祝日を休みにしない（日付と曜日だけ）
  const calRule: HolidayRule = holidayOk ? rule : { ...rule, holidays: false };

  const inEmployment = (d: DateParts): boolean => {
    if (event === 'join') return compareDate(d, input.date!) >= 0;
    if (event === 'leave') return compareDate(d, input.date!) <= 0;
    return true;
  };

  const days = daysInRange(period.from, period.to);
  const periodDays = days.length;
  const employedDays = days.filter(inEmployment).length;
  const periodWorkDays = holidayOk ? days.filter((d) => isWorkDay(d, rule)).length : null;
  const employedWorkDays = holidayOk
    ? days.filter((d) => inEmployment(d) && isWorkDay(d, rule)).length
    : null;

  const yearWorkDays = DAYS_PER_YEAR - annualHolidays;
  const avgOk = Number.isInteger(annualHolidays) && annualHolidays >= 0 && yearWorkDays > 0;
  const monthlyAverageWorkDays = avgOk ? yearWorkDays / 12 : null;

  const rows: MethodRow[] = [];
  let deductions: { id: string; amount: number }[] | undefined;

  if (event === 'absence') {
    const absence = input.absenceDays ?? 0;
    if (!Number.isInteger(absence) || absence < 0) return null;
    deductions = [];
    if (periodWorkDays !== null && periodWorkDays > 0) {
      const ded = Math.min(salary, roundBy((salary * absence) / periodWorkDays, rounding));
      deductions.push({ id: 'work-days', amount: ded });
      rows.push({
        id: 'work-days',
        label: '所定労働日割（その期間の所定労働日数で割る）',
        numeratorDays: absence,
        denominator: periodWorkDays,
        denominatorLabel: `${periodWorkDays}日（その期間の所定労働日）`,
        amount: salary - ded,
      });
    }
    if (avgOk) {
      const ded = Math.min(salary, roundBy((salary * absence * 12) / yearWorkDays, rounding));
      deductions.push({ id: 'average', amount: ded });
      rows.push({
        id: 'average',
        label: '平均の所定労働日割（年間の月平均で割る）',
        numeratorDays: absence,
        denominator: yearWorkDays / 12,
        denominatorLabel: `${formatDays(yearWorkDays / 12)}日（月平均）`,
        amount: salary - ded,
      });
    }
  } else {
    rows.push({
      id: 'calendar',
      label: '暦日割（その期間の暦日数で割る）',
      numeratorDays: employedDays,
      denominator: periodDays,
      denominatorLabel: `${periodDays}日（暦日）`,
      amount: roundBy((salary * employedDays) / periodDays, rounding),
    });
    if (periodWorkDays !== null && employedWorkDays !== null && periodWorkDays > 0) {
      rows.push({
        id: 'work-days',
        label: '所定労働日割（その期間の所定労働日数で割る）',
        numeratorDays: employedWorkDays,
        denominator: periodWorkDays,
        denominatorLabel: `${periodWorkDays}日（所定労働日）`,
        amount: roundBy((salary * employedWorkDays) / periodWorkDays, rounding),
      });
    }
    if (avgOk && employedWorkDays !== null) {
      rows.push({
        id: 'average',
        label: '平均の所定労働日割（年間の月平均で割る）',
        numeratorDays: employedWorkDays,
        denominator: yearWorkDays / 12,
        denominatorLabel: `${formatDays(yearWorkDays / 12)}日（月平均）`,
        // 月平均を超える日数を働いた月は月給を超えるので、月給で頭を打つ
        amount: Math.min(salary, roundBy((salary * employedWorkDays * 12) / yearWorkDays, rounding)),
      });
    }
  }

  const calendar: CalendarDay[] = days.map((d) => {
    const off = offReason(d, calRule);
    return { date: d, inPeriod: true, employed: inEmployment(d), work: off === null, off };
  });

  return {
    period,
    periodDays,
    employedDays,
    periodWorkDays,
    employedWorkDays,
    monthlyAverageWorkDays,
    holidayOutOfRange: !holidayOk,
    rows,
    deductions,
    calendar,
    spread: maxSpread(rows),
  };
}

/** 日数の表示（小数は2桁まで。20.416… → '20.42'） */
export function formatDays(n: number): string {
  return Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toFixed(2);
}

// ---------------------------------------------------------------- 月額料金

export type FeeEvent = 'start' | 'end';

export interface MonthlyFeeInput {
  amount: number;
  event: FeeEvent;
  /** 開始日 または 終了日 */
  date: DateParts;
  rounding?: Rounding;
}

export interface MonthlyFeeResult {
  from: DateParts;
  to: DateParts;
  days: number;
  monthDays: number;
  rows: MethodRow[];
  spread: number;
}

/** 月額料金の日割り。開始は開始日〜月末、終了は1日〜終了日。その月の日数割と30日割を並べる */
export function calcMonthlyFee(input: MonthlyFeeInput): MonthlyFeeResult | null {
  const { amount, event, date } = input;
  if (!isValidAmount(amount)) return null;
  const rounding = input.rounding ?? DEFAULT_ROUNDING;
  const monthDays = daysInMonth(date.year, date.month);
  const from = event === 'start' ? date : { ...date, day: 1 };
  const to = event === 'start' ? { ...date, day: monthDays } : date;
  const days = calendarDays(from, to);
  const rows: MethodRow[] = [
    {
      id: 'month-days',
      label: 'その月の日数で割る',
      numeratorDays: days,
      denominator: monthDays,
      denominatorLabel: `${monthDays}日`,
      amount: roundBy((amount * days) / monthDays, rounding),
    },
    {
      id: '30-days',
      label: '30日で割る',
      numeratorDays: days,
      denominator: 30,
      denominatorLabel: '30日',
      amount: roundBy((amount * days) / 30, rounding),
    },
  ];
  return { from, to, days, monthDays, rows, spread: maxSpread(rows) };
}

/** 年払いの日割り（年額 × 日数 ÷ 365）。期間は両端を含む。解約返金の目安 */
export function calcYearlyFee(
  annual: number,
  from: DateParts,
  to: DateParts,
  rounding: Rounding = DEFAULT_ROUNDING
): { days: number; amount: number } | null {
  if (!isValidAmount(annual)) return null;
  const days = calendarDays(from, to);
  if (days === 0) return null;
  return { days, amount: roundBy((annual * days) / 365, rounding) };
}

// ---------------------------------------------------------------- 早見表

export interface MonthSummary {
  year: number;
  month: number;
  /** 暦日数 */
  days: number;
  /** 土日祝を休みにしたときの所定労働日数 */
  workDays: number;
}

/** 早見表：その年の各月の暦日数と所定労働日数（土日祝休み）。祝日の表の範囲外の年は null */
export function monthSummaries(year: number): MonthSummary[] | null {
  if (!inHolidayRange({ year, month: 1, day: 1 })) return null;
  const rule = DEFAULT_HOLIDAY_RULE;
  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const days = daysInMonth(year, month);
    return {
      year,
      month,
      days,
      workDays: countWorkDays({ year, month, day: 1 }, { year, month, day: days }, rule),
    };
  });
}
