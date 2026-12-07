import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AMOUNT_3_AND_OVER,
  addMonths,
  AMOUNT_THIRD_CHILD,
  AMOUNT_UNDER_3,
  FIRST_REFORM_PAY_MONTH,
  REFORM_START,
  annualTotal,
  childLabels,
  childOrder,
  childStatus,
  clampBaseMonth,
  decodeChildren,
  describeChange,
  encodeChildren,
  fiscalYearEndAfterAge,
  isPayee,
  isUnder3,
  monthBreakdown,
  monthlyAmount,
  nextPayment,
  payMonthFor,
  payments,
  thirdChildDrops,
  timeline,
  timelineEnd,
  type Child,
  type YearMonth,
} from '@/lib/jido-teate';

/** 'YYYY-MM-DD' → Child */
const c = (iso: string, supported = true): Child => {
  const [year, month, day] = iso.split('-').map(Number);
  return { birth: { year, month, day }, supported };
};
const ym = (year: number, month: number): YearMonth => ({ year, month });

describe('児童手当法6条3項の額', () => {
  it('3歳未満15,000円・3歳以上10,000円・第3子以降30,000円', () => {
    expect(AMOUNT_UNDER_3).toBe(15_000);
    expect(AMOUNT_3_AND_OVER).toBe(10_000);
    expect(AMOUNT_THIRD_CHILD).toBe(30_000);
  });
});

describe('fiscalYearEndAfterAge（◯歳に達する日以後の最初の3月31日）', () => {
  it('4月1日生まれは前の年度（誕生日の前日の3/31に達する）', () => {
    expect(fiscalYearEndAfterAge({ year: 2008, month: 4, day: 1 }, 18)).toEqual({ year: 2026, month: 3, day: 31 });
  });
  it('4月2日生まれは次の年度', () => {
    expect(fiscalYearEndAfterAge({ year: 2008, month: 4, day: 2 }, 18)).toEqual({ year: 2027, month: 3, day: 31 });
  });
  it('1〜3月生まれ（早生まれ）は18年後の3/31', () => {
    expect(fiscalYearEndAfterAge({ year: 2009, month: 3, day: 31 }, 18)).toEqual({ year: 2027, month: 3, day: 31 });
    expect(fiscalYearEndAfterAge({ year: 2008, month: 2, day: 29 }, 22)).toEqual({ year: 2030, month: 3, day: 31 });
  });
  it('12月生まれは19年後の3/31', () => {
    expect(fiscalYearEndAfterAge({ year: 2008, month: 12, day: 31 }, 18)).toEqual({ year: 2027, month: 3, day: 31 });
  });
});

describe('支給の始まりと終わり（8条2項）', () => {
  it('生まれた月の翌月分から', () => {
    const baby = c('2026-12-20');
    expect(isPayee(baby, ym(2026, 12))).toBe(false);
    expect(isPayee(baby, ym(2027, 1))).toBe(true);
  });
  it('18歳の年度末の3月分まで（18歳の誕生日では終わらない）', () => {
    const teen = c('2008-06-10');
    expect(isPayee(teen, ym(2026, 6))).toBe(true); // 18歳の誕生日の月
    expect(isPayee(teen, ym(2027, 3))).toBe(true);
    expect(isPayee(teen, ym(2027, 4))).toBe(false);
  });
  it('4/1生まれは4/2生まれより1年早く終わる', () => {
    expect(isPayee(c('2008-04-01'), ym(2026, 4))).toBe(false);
    expect(isPayee(c('2008-04-02'), ym(2026, 4))).toBe(true);
  });
});

describe('3歳の境目（6条2項4号・5号。1日生まれの括弧書き）', () => {
  it.each(['2024-05-01', '2024-05-02', '2024-05-31'])('%s 生まれは、15,000円の最後の月が3歳の誕生日の月（2027年5月）', (iso) => {
    const kid = c(iso);
    expect(isUnder3(kid.birth, ym(2027, 5))).toBe(true);
    expect(isUnder3(kid.birth, ym(2027, 6))).toBe(false);
    expect(monthlyAmount(kid, 1, ym(2027, 5))).toBe(15_000);
    expect(monthlyAmount(kid, 1, ym(2027, 6))).toBe(10_000);
  });
});

describe('第3子の数え方（6条2項2号）', () => {
  it('年上から数える。入力の順に依存しない', () => {
    const kids = [c('2020-01-01'), c('2012-05-05'), c('2016-03-03')];
    expect(childOrder(kids, ym(2026, 12))).toEqual([3, 1, 2]);
  });

  it('18歳の年度末を過ぎた大学生は、確認書（生計費の負担）があれば22歳の年度末まで数える', () => {
    const kids = [c('2006-07-01', true), c('2012-01-01'), c('2018-01-01')];
    const b = monthBreakdown(kids, ym(2026, 12));
    expect(b.children.map((x) => x.order)).toEqual([1, 2, 3]);
    expect(b.children.map((x) => x.amount)).toEqual([0, 10_000, 30_000]);
    expect(b.total).toBe(40_000);
  });

  it('確認書なしの大学生は数えず、第3子にならない', () => {
    const kids = [c('2006-07-01', false), c('2012-01-01'), c('2018-01-01')];
    const b = monthBreakdown(kids, ym(2026, 12));
    expect(b.children[0].status).toBe('not-supported');
    expect(b.children.map((x) => x.order)).toEqual([null, 1, 2]);
    expect(b.total).toBe(20_000);
  });

  it('22歳の年度末の前後: 3月は数え、4月から外れる', () => {
    // 2004-10-10 生まれ → 22歳の年度末 2027-03-31
    const kids = [c('2004-10-10'), c('2010-01-01'), c('2015-01-01')];
    expect(childStatus(kids[0], ym(2027, 3))).toBe('counted-older');
    expect(childStatus(kids[0], ym(2027, 4))).toBe('over-22');
    expect(monthBreakdown(kids, ym(2027, 3)).children[2].amount).toBe(30_000);
    expect(monthBreakdown(kids, ym(2027, 4)).children[2].amount).toBe(10_000);
  });

  it('双子はどちらが先でも合計が同じ', () => {
    const a = [c('2014-04-10'), c('2022-08-08'), c('2022-08-08')];
    const b = [c('2022-08-08'), c('2022-08-08'), c('2014-04-10')];
    const m = ym(2026, 12);
    expect(monthBreakdown(a, m).total).toBe(monthBreakdown(b, m).total);
    // 長子10,000 + 第2子（3歳以上）10,000 + 第3子 30,000
    expect(monthBreakdown(a, m).total).toBe(50_000);
  });

  it('三つ子だけなら 15,000×2 + 30,000', () => {
    const kids = [c('2026-03-03'), c('2026-03-03'), c('2026-03-03')];
    expect(monthBreakdown(kids, ym(2026, 12)).total).toBe(60_000);
  });

  it('生まれた月は数えるが手当は翌月から', () => {
    const kids = [c('2015-01-01'), c('2018-01-01'), c('2026-12-25')];
    const dec = monthBreakdown(kids, ym(2026, 12));
    expect(dec.children[2]).toMatchObject({ status: 'birth-month', order: 3, amount: 0 });
    expect(monthBreakdown(kids, ym(2027, 1)).children[2].amount).toBe(30_000);
  });
});

describe('6条1項の表との突き合わせ（人数の表 ＝ 年上から順位で割り当て）', () => {
  /** 6条1項1号の表をそのまま書いたもの */
  function byStatuteTable(older: number, over3: number, under3: number): number {
    const U = AMOUNT_UNDER_3;
    const O = AMOUNT_3_AND_OVER;
    const T = AMOUNT_THIRD_CHILD;
    if (older === 0) {
      if (over3 === 0) return under3 === 1 ? U : under3 === 0 ? 0 : U * 2 + T * (under3 - 2);
      if (over3 === 1) return under3 === 0 ? O : O + U + T * (under3 - 1);
      return O * 2 + T * (over3 - 2) + T * under3;
    }
    if (older === 1) {
      if (over3 === 0) return under3 === 0 ? 0 : U + T * (under3 - 1);
      return O + T * (over3 - 1) + T * under3;
    }
    return T * (over3 + under3);
  }

  const m = ym(2026, 12);
  // 大学生（確認書あり・22歳の年度末まで）・3歳以上の児童・3歳未満の児童を組み合わせる
  const olderBirths = ['2005-06-01', '2006-06-01', '2007-06-01'];
  const over3Births = ['2010-06-01', '2013-06-01', '2016-06-01', '2019-06-01'];
  const under3Births = ['2024-01-10', '2025-01-10', '2026-01-10'];

  for (let older = 0; older <= 3; older++) {
    for (let over3 = 0; over3 <= 4; over3++) {
      for (let under3 = 0; under3 <= 3; under3++) {
        if (older + over3 + under3 > 8) continue;
        it(`兄姉${older}人・3歳以上${over3}人・3歳未満${under3}人`, () => {
          const kids = [
            ...olderBirths.slice(0, older),
            ...over3Births.slice(0, over3),
            ...under3Births.slice(0, under3),
          ].map((iso) => c(iso));
          expect(monthBreakdown(kids, m).total).toBe(byStatuteTable(older, over3, under3));
        });
      }
    }
  }
});

describe('支給月（8条4項: 偶数月に前月までの分）', () => {
  it('12月・1月分は2月、2月・3月分は4月、10月・11月分は12月', () => {
    expect(payMonthFor(ym(2026, 12))).toEqual(ym(2027, 2));
    expect(payMonthFor(ym(2027, 1))).toEqual(ym(2027, 2));
    expect(payMonthFor(ym(2027, 2))).toEqual(ym(2027, 4));
    expect(payMonthFor(ym(2027, 3))).toEqual(ym(2027, 4));
    expect(payMonthFor(ym(2027, 11))).toEqual(ym(2027, 12));
  });

  it('次の支給: 2026年12月を基準にすると 2027年2月（12月・1月分）', () => {
    const kids = [c('2015-01-01'), c('2018-01-01'), c('2025-06-15')];
    const p = nextPayment(kids, ym(2026, 12));
    expect(p.payMonth).toEqual(ym(2027, 2));
    expect(p.months).toEqual([ym(2026, 12), ym(2027, 1)]);
    // 10,000 + 10,000 + 30,000 を2か月
    expect(p.amount).toBe(100_000);
  });

  it('1月を基準にすると2月（12月・1月分）、2月を基準にすると4月（2月・3月分）', () => {
    expect(nextPayment([c('2020-05-05')], ym(2027, 1)).payMonth).toEqual(ym(2027, 2));
    const p = nextPayment([c('2020-05-05')], ym(2027, 2));
    expect(p.payMonth).toEqual(ym(2027, 4));
    expect(p.months).toEqual([ym(2027, 2), ym(2027, 3)]);
    expect(p.amount).toBe(20_000);
  });

  it('改正前の月を含む回（2024年10月の支給）は返さない', () => {
    expect(FIRST_REFORM_PAY_MONTH).toEqual(ym(2024, 12));
    expect(nextPayment([c('2020-05-05')], ym(2024, 10)).payMonth).toEqual(ym(2024, 12));
  });

  it('12か月の支給月ごとの合計と、年間の合計が一致する', () => {
    const kids = [c('2015-01-01'), c('2018-01-01'), c('2025-06-15')];
    const ps = payments(kids, ym(2026, 12));
    expect(ps.map((p) => `${p.payMonth.year}-${p.payMonth.month}`)).toEqual([
      '2027-2', '2027-4', '2027-6', '2027-8', '2027-10', '2027-12',
    ]);
    expect(ps.reduce((s, p) => s + p.amount, 0)).toBe(annualTotal(kids, ym(2026, 12)));
    expect(annualTotal(kids, ym(2026, 12))).toBe(50_000 * 12);
  });
});

describe('基準の月が奇数月のとき（#600 のレビュー）', () => {
  const kids = [c('2008-06-10'), c('2013-09-01'), c('2018-04-20')];
  const base = ym(2027, 1);
  const ps = payments(kids, base);

  it('先頭の回は基準の月の1か月分だけで、含めた月を持つ', () => {
    expect(ps[0].payMonth).toEqual(ym(2027, 2));
    expect(ps[0].months).toEqual([ym(2027, 1)]);
    expect(ps[0].amount).toBe(50_000);
  });

  it('末尾の回は12か月の最後の月（12月）だけ', () => {
    const last = ps.at(-1)!;
    expect(last.payMonth).toEqual(ym(2028, 2));
    expect(last.months).toEqual([ym(2027, 12)]);
    expect(last.amount).toBe(40_000);
  });

  it('2か月そろった回は nextPayment() と同じ額・同じ月', () => {
    for (const p of ps.filter((x) => x.months.length === 2)) {
      const full = nextPayment(kids, addMonths(p.payMonth, -1));
      expect(full.payMonth).toEqual(p.payMonth);
      expect(p.months).toEqual(full.months);
      expect(p.amount).toBe(full.amount);
    }
  });

  it('次の支給（2月）は2か月分で、内訳の先頭の回より多い', () => {
    const next = nextPayment(kids, base);
    expect(next.payMonth).toEqual(ym(2027, 2));
    expect(next.months).toEqual([ym(2026, 12), ym(2027, 1)]);
    expect(next.amount).toBe(100_000);
  });

  it('内訳の合計は年間の合計と一致する', () => {
    expect(ps.reduce((s, p) => s + p.amount, 0)).toBe(annualTotal(kids, base));
  });
});

describe('基準の月の下限', () => {
  it('2024年9月以前は2024年10月に丸める', () => {
    expect(clampBaseMonth(ym(2024, 9))).toEqual(REFORM_START);
    expect(clampBaseMonth(ym(2020, 1))).toEqual(REFORM_START);
    expect(clampBaseMonth(ym(2025, 1))).toEqual(ym(2025, 1));
  });
});

describe('年表', () => {
  // 長子 2008-06-10（18歳年度末 2027-03・22歳年度末 2031-03）、次子 2013-09-01、三子 2018-04-20
  const kids = [c('2008-06-10'), c('2013-09-01'), c('2018-04-20')];
  const periods = timeline(kids, ym(2026, 12));

  it('末子の18歳の年度末の月で終わる', () => {
    expect(timelineEnd(kids)).toEqual(ym(2037, 3));
    expect(periods.at(-1)!.to).toEqual(ym(2037, 3));
    expect(periods[0].from).toEqual(ym(2026, 12));
  });

  it('期間は途切れずにつながる', () => {
    for (let i = 1; i < periods.length; i++) {
      const prev = periods[i - 1].to;
      const next = periods[i].from;
      expect(next.year * 12 + next.month).toBe(prev.year * 12 + prev.month + 1);
    }
  });

  it('長子が22歳の年度末を迎えた翌月（2031年4月分）に第3子が外れ、最初に減って振り込まれるのは2か月後の6月', () => {
    const drops = thirdChildDrops(periods);
    expect(drops).toHaveLength(1);
    const { period, change } = drops[0];
    expect(period.from).toEqual(ym(2031, 4));
    expect(period.firstPayMonth).toEqual(ym(2031, 6));
    expect(change).toMatchObject({ index: 2, fromOrder: 3, toOrder: 2, fromAmount: 30_000, toAmount: 10_000 });
    expect(period.diff).toBe(-20_000);
    expect(describeChange(change, period, childLabels(kids))).toBe(
      '2031年4月分から、3人目は第2子として月10,000円（月20,000円の減）。最初に減って振り込まれるのは2031年6月',
    );
  });

  it('確認書なしだと、長子の18歳の年度末の翌月（2027年4月分）で第3子が外れる', () => {
    const noCert = [c('2008-06-10', false), c('2013-09-01'), c('2018-04-20')];
    const drops = thirdChildDrops(timeline(noCert, ym(2026, 12)));
    expect(drops[0].period.from).toEqual(ym(2027, 4));
  });

  it('支給の対象の子がいなければ年表は空', () => {
    expect(timeline([c('2000-01-01')], ym(2026, 12))).toEqual([]);
  });
});

describe('入力の保存（端末の中だけ）', () => {
  it('往復できる・壊れた値と9人目以降は捨てる', () => {
    const rows = [
      { birth: '2015-01-01', supported: true },
      { birth: '2018-02-03', supported: false },
    ];
    expect(decodeChildren(encodeChildren(rows))).toEqual(rows);
    expect(decodeChildren('bad,2015-01-01:1')).toEqual([{ birth: '2015-01-01', supported: true }]);
    const many = Array.from({ length: 10 }, () => '2015-01-01:1').join(',');
    expect(decodeChildren(many)).toHaveLength(8);
  });
});

describe('生年月日を外に出さない（URL 共有を作らない・GA に送らない）', () => {
  const calc = readFileSync(
    fileURLToPath(new URL('../app/jido-teate/Calculator.tsx', import.meta.url)),
    'utf8',
  );
  it('URL を書き換えない', () => {
    expect(calc).not.toMatch(/history\.(replaceState|pushState)/);
    expect(calc).not.toMatch(/URLSearchParams/);
  });
  it('trackToolUse の action は文字列の直書き', () => {
    for (const m of calc.matchAll(/trackToolUse\(([^)]*)\)/g)) {
      expect(m[1]).toMatch(/^\s*'jido-teate',\s*'[a-z0-9-]+'\s*$/);
    }
  });
});

describe('年表の切り替わりの説明', () => {
  it('手当の無い兄姉が22歳の年度末で外れたことを、3歳の切り替わりと取り違えない', () => {
    const kids = [c('2008-06-10'), c('2013-09-01'), c('2018-04-20')];
    const p = timeline(kids, ym(2026, 12)).find((x) => x.from.year === 2031 && x.from.month === 4)!;
    const first = p.changes.find((ch) => ch.index === 0)!;
    expect(first.kind).toBe('leave');
    expect(describeChange(first, p, childLabels(kids))).toBe(
      '2031年4月分から、1人目は22歳の年度末を過ぎたため第3子の数え方に入らなくなる',
    );
    expect(p.changes.filter((ch) => ch.kind === 'turn-3')).toHaveLength(0);
  });

  it('3歳の誕生日の翌月に 15,000円 → 10,000円 の切り替わりが出る', () => {
    const kids = [c('2025-05-01')];
    const p = timeline(kids, ym(2027, 1)).find((x) => x.from.year === 2028 && x.from.month === 6)!;
    expect(p.changes[0]).toMatchObject({ kind: 'turn-3', fromAmount: 15_000, toAmount: 10_000 });
    expect(p.firstPayMonth).toEqual(ym(2028, 8));
  });
});
