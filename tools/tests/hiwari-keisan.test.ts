import { describe, expect, it } from 'vitest';
import {
  calcMonthlyFee,
  calcRent,
  calcSalary,
  calcYearlyFee,
  countWorkDays,
  DEFAULT_ANNUAL_HOLIDAYS,
  DEFAULT_HOLIDAY_RULE,
  monthSummaries,
  payPeriodContaining,
  payPeriodEndingIn,
  type HolidayRule,
  type SalaryInput,
} from '@/lib/hiwari-keisan';
import { HOLIDAY_FIRST_YEAR, HOLIDAY_LAST_YEAR } from '@/lib/nissu-keisan';

/**
 * 日割り計算のテスト。仕様: docs/features/hiwari-keisan.md の「確かめること」
 */

const d = (year: number, month: number, day: number) => ({ year, month, day });
const amounts = (rows: { id: string; amount: number }[]) =>
  Object.fromEntries(rows.map((r) => [r.id, r.amount]));
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

const salaryBase: Omit<SalaryInput, 'event'> = {
  salary: 300_000,
  closing: 'end',
  rule: DEFAULT_HOLIDAY_RULE,
  annualHolidays: DEFAULT_ANNUAL_HOLIDAYS,
};

describe('家賃', () => {
  it('仕様書の例：月8万円・2026-12-10 入居・22日分 → 56,774／58,666／57,863円（最大1,892円の差）', () => {
    const r = calcRent({ rent: 80_000, fee: 0, prorateFee: true, event: 'move-in', date: d(2026, 12, 10) })!;
    expect(r.days).toBe(22);
    expect(r.from).toEqual(d(2026, 12, 10));
    expect(r.to).toEqual(d(2026, 12, 31));
    expect(amounts(r.rows)).toEqual({ 'month-days': 56_774, '30-days': 58_666, 'year-days': 57_863 });
    expect(r.spread).toBe(1_892);
  });

  it('退去は1日〜退去日を両端とも数える', () => {
    const r = calcRent({ rent: 60_000, fee: 0, prorateFee: true, event: 'move-out', date: d(2027, 4, 15) })!;
    expect(r.days).toBe(15);
    expect(r.from).toEqual(d(2027, 4, 1));
    // 4月は30日なので、月の日数割と30日割が一致する
    expect(amounts(r.rows)['month-days']).toBe(30_000);
    expect(amounts(r.rows)['30-days']).toBe(30_000);
  });

  it('2月（2027年は28日）は分母が28になる', () => {
    const r = calcRent({ rent: 70_000, fee: 0, prorateFee: true, event: 'move-in', date: d(2027, 2, 15) })!;
    expect(r.monthDays).toBe(28);
    expect(r.days).toBe(14);
    expect(amounts(r.rows)['month-days']).toBe(35_000);
  });

  it('2028年2月（29日）は月の日数割の分母が29になる', () => {
    const r = calcRent({ rent: 58_000, fee: 0, prorateFee: true, event: 'move-out', date: d(2028, 2, 10) })!;
    expect(r.monthDays).toBe(29);
    expect(r.rows[0].denominator).toBe(29);
    expect(amounts(r.rows)['month-days']).toBe(20_000);
  });

  it('管理費を日割りしないときは1か月分をそのまま足す', () => {
    const r = calcRent({ rent: 80_000, fee: 5_000, prorateFee: false, event: 'move-in', date: d(2026, 12, 10) })!;
    expect(r.fixedFee).toBe(5_000);
    expect(amounts(r.rows)['month-days']).toBe(56_774 + 5_000);
  });

  it('管理費も日割りするときは合計してから1回だけ割る', () => {
    const r = calcRent({ rent: 80_000, fee: 5_000, prorateFee: true, event: 'move-in', date: d(2026, 12, 10) })!;
    // 85,000 × 22 ÷ 31 = 60,322.58…
    expect(amounts(r.rows)['month-days']).toBe(60_322);
  });

  it('端数の四捨五入・切り上げ', () => {
    const round = calcRent({ rent: 80_000, fee: 0, prorateFee: true, event: 'move-in', date: d(2026, 12, 10), rounding: 'round' })!;
    expect(amounts(round.rows)['30-days']).toBe(58_667);
    const ceil = calcRent({ rent: 80_000, fee: 0, prorateFee: true, event: 'move-in', date: d(2026, 12, 10), rounding: 'ceil' })!;
    expect(amounts(ceil.rows)['month-days']).toBe(56_775);
  });

  it('366日割を選べる', () => {
    const r = calcRent({ rent: 80_000, fee: 0, prorateFee: true, event: 'move-in', date: d(2028, 1, 10), yearDays: 366 })!;
    // 80,000 × 12 × 22 ÷ 366 = 57,704.9…
    expect(amounts(r.rows)['year-days']).toBe(57_704);
  });

  it('翌月分の前払いは入居のときだけ足す', () => {
    const inn = calcRent({ rent: 80_000, fee: 5_000, prorateFee: true, event: 'move-in', date: d(2026, 12, 20), prepayNextMonth: true })!;
    expect(inn.nextMonth).toBe(85_000);
    const out = calcRent({ rent: 80_000, fee: 5_000, prorateFee: true, event: 'move-out', date: d(2026, 12, 20), prepayNextMonth: true })!;
    expect(out.nextMonth).toBe(0);
  });

  it('不正な金額は null', () => {
    expect(calcRent({ rent: -1, fee: 0, prorateFee: true, event: 'move-in', date: d(2026, 12, 1) })).toBeNull();
    expect(calcRent({ rent: 1.5, fee: 0, prorateFee: true, event: 'move-in', date: d(2026, 12, 1) })).toBeNull();
  });
});

describe('計算期間（締め日）', () => {
  it('末日締めはその月の1日〜末日', () => {
    expect(payPeriodEndingIn(2027, 2, 'end')).toEqual({ from: d(2027, 2, 1), to: d(2027, 2, 28) });
  });

  it('25日締めで2月をまたぐ：2027-01-26〜2027-02-25（31日）', () => {
    const p = payPeriodEndingIn(2027, 2, 25);
    expect(p).toEqual({ from: d(2027, 1, 26), to: d(2027, 2, 25) });
    const r = calcSalary({ ...salaryBase, closing: 25, event: 'join', date: d(2027, 2, 1) })!;
    expect(r.periodDays).toBe(31);
    // 2/1〜2/25 の25日
    expect(r.employedDays).toBe(25);
  });

  it('締め日の翌日以降の日は翌月に締める期間に入る', () => {
    expect(payPeriodContaining(d(2027, 12, 26), 25)).toEqual({ from: d(2027, 12, 26), to: d(2028, 1, 25) });
    expect(payPeriodContaining(d(2027, 12, 25), 25)).toEqual({ from: d(2027, 11, 26), to: d(2027, 12, 25) });
  });
});

describe('給与（入社・退職）', () => {
  it('仕様書の例：月給30万円・末締め・2027-01-12 入社・土日祝休み', () => {
    const r = calcSalary({ ...salaryBase, event: 'join', date: d(2027, 1, 12) })!;
    expect(r.periodWorkDays).toBe(19);
    expect(r.employedWorkDays).toBe(14);
    expect(r.periodDays).toBe(31);
    expect(r.employedDays).toBe(20);
    const a = amounts(r.rows);
    expect(a['work-days']).toBe(221_052);
    expect(a['calendar']).toBe(193_548);
  });

  it('1日入社は満額（暦日割・所定労働日割）', () => {
    const r = calcSalary({ ...salaryBase, event: 'join', date: d(2027, 3, 1) })!;
    expect(amounts(r.rows)['calendar']).toBe(300_000);
    expect(amounts(r.rows)['work-days']).toBe(300_000);
  });

  it('月末退職は満額', () => {
    const r = calcSalary({ ...salaryBase, event: 'leave', date: d(2027, 3, 31) })!;
    expect(amounts(r.rows)['calendar']).toBe(300_000);
    expect(amounts(r.rows)['work-days']).toBe(300_000);
  });

  it('31日の月の退職：2027-03-15 退職', () => {
    const r = calcSalary({ ...salaryBase, event: 'leave', date: d(2027, 3, 15) })!;
    expect(r.periodDays).toBe(31);
    expect(r.employedDays).toBe(15);
    expect(amounts(r.rows)['calendar']).toBe(145_161);
  });

  it('入社日が休日：2027-05-01（土）入社は、5/1〜5/5 の所定労働日が0日', () => {
    const r = calcSalary({ ...salaryBase, event: 'join', date: d(2027, 5, 1) })!;
    // 5/1 土・5/2 日・5/3〜5/5 祝日なので、5/1 入社でも 5/6 入社でも所定労働日の数は同じ
    const r6 = calcSalary({ ...salaryBase, event: 'join', date: d(2027, 5, 6) })!;
    expect(r.employedWorkDays).toBe(r6.employedWorkDays);
    expect(amounts(r.rows)['work-days']).toBe(300_000);
    expect(countWorkDays(d(2027, 5, 1), d(2027, 5, 5), DEFAULT_HOLIDAY_RULE)).toBe(0);
  });

  it('方式3：平均の所定労働日割は (365 − 年間休日) ÷ 12 で割る', () => {
    const r = calcSalary({ ...salaryBase, event: 'join', date: d(2027, 1, 12) })!;
    expect(r.monthlyAverageWorkDays).toBeCloseTo(245 / 12);
    // 300,000 × 14 × 12 ÷ 245 = 205,714.2…
    expect(amounts(r.rows)['average']).toBe(205_714);
  });

  it('カレンダーは計算期間の全日を持ち、在籍外・休みの理由が付く', () => {
    const r = calcSalary({ ...salaryBase, event: 'join', date: d(2027, 1, 12) })!;
    expect(r.calendar).toHaveLength(31);
    expect(r.calendar[0]).toMatchObject({ employed: false, off: 'holiday' });
    expect(r.calendar[10]).toMatchObject({ date: d(2027, 1, 11), employed: false, off: 'holiday' });
    expect(r.calendar[11]).toMatchObject({ date: d(2027, 1, 12), employed: true, work: true });
  });
});

describe('祝日の表の範囲', () => {
  it('2028年2月（29日）：所定労働日の行が消え、暦日割の分母は29', () => {
    const r = calcSalary({ ...salaryBase, event: 'join', date: d(2028, 2, 10) })!;
    expect(r.holidayOutOfRange).toBe(true);
    expect(ids(r.rows)).toEqual(['calendar']);
    expect(r.rows[0].denominator).toBe(29);
    expect(r.periodWorkDays).toBeNull();
  });

  it('期間の一部だけが範囲外（2027-12-26〜2028-01-25）でも、祝日を使う行はすべて消える', () => {
    const r = calcSalary({ ...salaryBase, closing: 25, event: 'leave', date: d(2028, 1, 10) })!;
    expect(r.period).toEqual({ from: d(2027, 12, 26), to: d(2028, 1, 25) });
    expect(r.holidayOutOfRange).toBe(true);
    expect(ids(r.rows)).toEqual(['calendar']);
    // カレンダーは祝日の「休」を付けない（1/1 も祝日扱いしない）
    const jan1 = r.calendar.find((c) => c.date.month === 1 && c.date.day === 1)!;
    expect(jan1.off).not.toBe('holiday');
  });

  it(`${HOLIDAY_FIRST_YEAR}年より前の年も所定労働日の行が消える`, () => {
    const r = calcSalary({ ...salaryBase, event: 'join', date: d(HOLIDAY_FIRST_YEAR - 1, 6, 10) })!;
    expect(r.holidayOutOfRange).toBe(true);
    expect(ids(r.rows)).toEqual(['calendar']);
  });

  it(`${HOLIDAY_LAST_YEAR + 1}年は所定労働日の行が消える`, () => {
    const r = calcSalary({ ...salaryBase, event: 'leave', date: d(HOLIDAY_LAST_YEAR + 1, 6, 10) })!;
    expect(r.holidayOutOfRange).toBe(true);
  });

  it('祝日を休みにしない設定なら、範囲外の年でも所定労働日の行を出す', () => {
    const rule: HolidayRule = { weekdays: [0, 6], holidays: false, yearEnd: false };
    const r = calcSalary({ ...salaryBase, rule, event: 'join', date: d(2028, 2, 10) })!;
    expect(r.holidayOutOfRange).toBe(false);
    expect(ids(r.rows)).toEqual(['calendar', 'work-days', 'average']);
  });

  it('欠勤控除は範囲外でも方式3（年間休日から月平均）を出す', () => {
    const r = calcSalary({ ...salaryBase, event: 'absence', periodYear: 2028, periodMonth: 3, absenceDays: 2 })!;
    expect(r.holidayOutOfRange).toBe(true);
    expect(ids(r.rows)).toEqual(['average']);
  });
});

describe('年末年始の休み', () => {
  const withYearEnd: HolidayRule = { ...DEFAULT_HOLIDAY_RULE, yearEnd: true };

  it('2027年1月は変わらない（1/1〜1/3 が土日祝と重なる）', () => {
    expect(countWorkDays(d(2027, 1, 1), d(2027, 1, 31), DEFAULT_HOLIDAY_RULE)).toBe(19);
    expect(countWorkDays(d(2027, 1, 1), d(2027, 1, 31), withYearEnd)).toBe(19);
  });

  it('2027年12月は 12/29〜12/31（水〜金）の3日減る', () => {
    const base = countWorkDays(d(2027, 12, 1), d(2027, 12, 31), DEFAULT_HOLIDAY_RULE);
    expect(countWorkDays(d(2027, 12, 1), d(2027, 12, 31), withYearEnd)).toBe(base - 3);
  });
});

describe('欠勤控除', () => {
  it('2027年1月（所定19日）に2日欠勤：所定労働日割と平均の所定労働日割', () => {
    const r = calcSalary({ ...salaryBase, event: 'absence', periodYear: 2027, periodMonth: 1, absenceDays: 2 })!;
    expect(ids(r.rows)).toEqual(['work-days', 'average']);
    // 300,000 × 2 ÷ 19 = 31,578.9… → 31,578
    expect(amounts(r.deductions!)['work-days']).toBe(31_578);
    expect(amounts(r.rows)['work-days']).toBe(300_000 - 31_578);
    // 300,000 × 2 × 12 ÷ 245 = 29,387.7… → 29,387
    expect(amounts(r.deductions!)['average']).toBe(29_387);
  });

  it('暦日割の行は出さない', () => {
    const r = calcSalary({ ...salaryBase, event: 'absence', periodYear: 2027, periodMonth: 6, absenceDays: 1 })!;
    expect(ids(r.rows)).not.toContain('calendar');
  });

  it('控除額は月給を超えない', () => {
    const r = calcSalary({ ...salaryBase, event: 'absence', periodYear: 2027, periodMonth: 1, absenceDays: 40 })!;
    for (const row of r.rows) expect(row.amount).toBe(0);
  });

  it('不正な欠勤日数は null', () => {
    expect(calcSalary({ ...salaryBase, event: 'absence', periodYear: 2027, periodMonth: 1, absenceDays: -1 })).toBeNull();
  });
});

describe('休日の設定', () => {
  it('土日だけ休み（祝日は出勤）にすると 2027年1月は21日', () => {
    expect(countWorkDays(d(2027, 1, 1), d(2027, 1, 31), { weekdays: [0, 6], holidays: false, yearEnd: false })).toBe(21);
  });

  it('日曜と祝日休みにすると土曜も数える', () => {
    // 2027年1月：土曜5日（2・9・16・23・30）を足して 19 + 5 = 24
    expect(countWorkDays(d(2027, 1, 1), d(2027, 1, 31), { weekdays: [0], holidays: true, yearEnd: false })).toBe(24);
  });
});

describe('月額料金', () => {
  it('月の途中で始めた：開始日〜月末', () => {
    const r = calcMonthlyFee({ amount: 1_490, event: 'start', date: d(2027, 1, 20) })!;
    expect(r.days).toBe(12);
    // 1,490 × 12 ÷ 31 = 576.7… → 576、÷30 = 596
    expect(amounts(r.rows)).toEqual({ 'month-days': 576, '30-days': 596 });
  });

  it('月の途中でやめた：1日〜終了日', () => {
    const r = calcMonthlyFee({ amount: 15_000, event: 'end', date: d(2027, 2, 14) })!;
    expect(r.days).toBe(14);
    expect(amounts(r.rows)['month-days']).toBe(7_500);
  });

  it('年払い：年額 × 日数 ÷ 365', () => {
    expect(calcYearlyFee(36_500, d(2027, 4, 1), d(2027, 4, 30))).toEqual({ days: 30, amount: 3_000 });
    expect(calcYearlyFee(36_500, d(2027, 4, 30), d(2027, 4, 1))).toBeNull();
  });
});

describe('早見表', () => {
  it('2027年の各月の暦日数と所定労働日数（土日祝休み）', () => {
    const rows = monthSummaries(2027)!;
    expect(rows).toHaveLength(12);
    expect(rows[0]).toEqual({ year: 2027, month: 1, days: 31, workDays: 19 });
    expect(rows[1].days).toBe(28);
    const total = rows.reduce((s, r) => s + r.workDays, 0);
    // 2027年：平日261日 − 平日の祝日
    expect(total).toBeGreaterThan(235);
    expect(total).toBeLessThan(250);
  });

  it('祝日の表の範囲外の年は null', () => {
    expect(monthSummaries(HOLIDAY_LAST_YEAR + 1)).toBeNull();
  });
});
