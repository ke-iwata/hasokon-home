import { describe, expect, test } from 'vitest';
import {
  compareZenno,
  deductionSplit,
  HAYAWARI_DISCOUNT,
  lastMonthBy60,
  lastMonthByJob,
  monthRange,
  PUBLISHED_ZENNO,
  refundOnLeave,
  taxOn,
  zennoAmount,
  zennoBlock,
} from '@/lib/kokunen-zenno';
import { premiumFor } from '@/lib/kokunen-ikuji-menjo';

const premiums = (from: string, months: number) => {
  const [y, m] = from.split('-').map(Number);
  const to = new Date(Date.UTC(y, m - 1 + months - 1, 1));
  const toYm = `${to.getUTCFullYear()}-${String(to.getUTCMonth() + 1).padStart(2, '0')}`;
  return monthRange(from, toYm).map((x) => premiumFor(x).amount);
};

describe('前納額の式（年4%の複利現価・10円単位）', () => {
  test('令和8年度の公表値（仕様書の4行）を10円以内で再現する', () => {
    expect(Math.abs(zennoAmount(premiums('2026-04', 24), 'account') - 417_150)).toBeLessThanOrEqual(10);
    expect(Math.abs(zennoAmount(premiums('2026-04', 24), 'cash') - 418_510)).toBeLessThanOrEqual(10);
    expect(Math.abs(zennoAmount(premiums('2026-04', 12), 'account') - 210_530)).toBeLessThanOrEqual(10);
    expect(Math.abs(zennoAmount(premiums('2026-04', 6), 'account') - 106_300)).toBeLessThanOrEqual(10);
  });

  test('公表表（PUBLISHED_ZENNO）の全行を式と突き合わせる', () => {
    expect(PUBLISHED_ZENNO.length).toBeGreaterThan(0);
    for (const row of PUBLISHED_ZENNO) {
      const ps = premiums(row.start, row.months);
      expect(Math.abs(zennoAmount(ps, 'account') - row.account), `${row.start} ${row.months}か月 口座`).toBeLessThanOrEqual(10);
      expect(Math.abs(zennoAmount(ps, 'cash') - row.cash), `${row.start} ${row.months}か月 現金`).toBeLessThanOrEqual(10);
    }
  });

  test('現金とクレジットは同額', () => {
    const ps = premiums('2026-04', 12);
    expect(zennoAmount(ps, 'credit')).toBe(zennoAmount(ps, 'cash'));
  });

  test('公表値がある期間は公表値を使い、未公表の年度を含むと概算の印が付く', () => {
    const b = zennoBlock('2y', '2026-04', '2028-03', 'account');
    expect(b).toMatchObject({ amount: 417_150, published: true, estimated: false, regular: 434_520 });
    const est = zennoBlock('2y', '2027-04', '2029-03', 'account');
    expect(est.published).toBe(false);
    expect(est.estimated).toBe(true); // 令和10年度の月額は未公表
  });

  test('途中開始（2027-07から年度末まで）の現金の前納は、その9か月を式で割り戻した額', () => {
    const b = zennoBlock('partial', '2027-07', '2028-03', 'cash');
    expect(b.months).toBe(9);
    expect(b.amount).toBe(zennoAmount(Array(9).fill(18_290), 'cash'));
    expect(b.amount).toBeLessThan(18_290 * 9);
  });
});

describe('60歳到達・就職で最後に納める月', () => {
  test('1967-05-01 生 → 到達日 2027-04-30 → 最後は 2027-03', () => {
    expect(lastMonthBy60({ year: 1967, month: 5, day: 1 })).toBe('2027-03');
  });
  test('1967-05-02 生 → 到達日 2027-05-01 → 最後は 2027-04', () => {
    expect(lastMonthBy60({ year: 1967, month: 5, day: 2 })).toBe('2027-04');
  });
  test('1月1日生まれは前年12月が到達月なので、最後は前年11月', () => {
    expect(lastMonthBy60({ year: 1968, month: 1, day: 1 })).toBe('2027-11');
  });
  test('就職する月の前月が最後', () => {
    expect(lastMonthByJob('2028-01')).toBe('2027-12');
  });
});

describe('比較（compareZenno）', () => {
  test('2026-04 から口座振替：2年前納が最も安く、毎月払いより 17,370円 少ない', () => {
    const r = compareZenno({ start: '2026-04', method: 'account' });
    expect(r.payMonths).toBe(24);
    expect(r.horizonTo).toBe('2028-03');
    const two = r.plans.find((p) => p.id === '2y')!;
    expect(two.total).toBe(417_150);
    expect(two.discount).toBe(17_370);
    expect(r.best?.id).toBe('2y');
    const monthly = r.plans.find((p) => p.id === 'monthly')!;
    expect(monthly.total).toBe(434_520);
  });

  test('現金の2年前納は 16,010円 引き', () => {
    const r = compareZenno({ start: '2026-04', method: 'cash' });
    expect(r.plans.find((p) => p.id === '2y')!.discount).toBe(16_010);
  });

  test('1年前納を2回・6か月前納を4回で並べる', () => {
    const r = compareZenno({ start: '2026-04', method: 'account' });
    const one = r.plans.find((p) => p.id === '1y')!;
    expect(one.blocks).toHaveLength(2);
    expect(one.blocks[0].amount).toBe(210_530);
    const six = r.plans.find((p) => p.id === '6m')!;
    expect(six.blocks).toHaveLength(4);
    expect(six.blocks[0].amount).toBe(106_300);
  });

  test('早割は月60円×月数。口座振替以外では選べない', () => {
    const r = compareZenno({ start: '2026-04', method: 'account' });
    expect(r.plans.find((p) => p.id === 'hayawari')!.discount).toBe(HAYAWARI_DISCOUNT * 24);
    const cash = compareZenno({ start: '2026-04', method: 'cash' });
    expect(cash.plans.find((p) => p.id === 'hayawari')!.available).toBe(false);
  });

  test('口座振替で7月から始めると、6か月前納は10月から・その前の3か月は毎月払い。2年前納は選べない', () => {
    const r = compareZenno({ start: '2027-07', method: 'account' });
    const six = r.plans.find((p) => p.id === '6m')!;
    expect(six.blocks[0].from).toBe('2027-10');
    expect(six.monthlyMonths).toBe(3);
    expect(r.plans.find((p) => p.id === '2y')!.available).toBe(false);
  });

  test('現金なら7月から年度末（9月）までの途中からの前納ができる', () => {
    const r = compareZenno({ start: '2027-07', method: 'cash' });
    const six = r.plans.find((p) => p.id === '6m')!;
    expect(six.blocks[0]).toMatchObject({ kind: 'partial', from: '2027-07', to: '2027-09' });
    expect(six.monthlyMonths).toBe(0);
  });

  test('途中で就職すると、その後の分が還付され、実質の負担は還付を引いた額', () => {
    const r = compareZenno({ start: '2026-04', method: 'account', lastMonth: lastMonthByJob('2027-01') });
    expect(r.payTo).toBe('2026-12');
    expect(r.payMonths).toBe(9);
    const two = r.plans.find((p) => p.id === '2y')!;
    expect(two.refund).toBeGreaterThan(0);
    expect(two.net).toBe(two.total - two.refund);
    // 9か月分を前納したのと同じ額が実質の負担
    expect(two.net).toBe(zennoAmount(Array(9).fill(17_920), 'account'));
    // それでも毎月払いの9か月分より安い
    expect(two.netSaving).toBeGreaterThan(0);
  });

  test('加入の終わりより後に始まる前納は申し込まない', () => {
    const r = compareZenno({ start: '2026-04', method: 'account', lastMonth: '2026-08' });
    const six = r.plans.find((p) => p.id === '6m')!;
    expect(six.blocks).toHaveLength(1);
  });

  test('申出の期限：4月始まりの口座振替は2月末', () => {
    const r = compareZenno({ start: '2027-04', method: 'account' });
    expect(r.deadline?.date).toBe('2027-02-28');
    const credit = compareZenno({ start: '2027-04', method: 'credit' });
    expect(credit.deadline?.date).toBe('2027-02-28');
  });

  test('start 2027-07・口座振替：6か月前納の期限は 2027-08-31（10月始まり）', () => {
    const r = compareZenno({ start: '2027-07', method: 'account' });
    expect(r.plans.find((p) => p.id === '6m')!.deadline?.date).toBe('2027-08-31');
  });

  test('start 2027-07・口座振替：結論の期限は最も安い払い方（1年前納・2028-04始まり）の 2028-02-29', () => {
    const r = compareZenno({ start: '2027-07', method: 'account' });
    expect(r.best?.id).toBe('1y');
    expect(r.best?.deadline?.date).toBe('2028-02-29');
    expect(r.deadline?.date).toBe('2028-02-29');
  });

  test('前納の無い払い方（毎月払い・早割）には期限が無い', () => {
    const r = compareZenno({ start: '2027-04', method: 'account' });
    expect(r.plans.find((p) => p.id === 'monthly')!.deadline).toBeNull();
    expect(r.plans.find((p) => p.id === 'hayawari')!.deadline).toBeNull();
  });

  test('現金の期限は最初の前納の月の末日', () => {
    const r = compareZenno({ start: '2027-07', method: 'cash' });
    expect(r.plans.find((p) => p.id === '6m')!.deadline?.date).toBe('2027-07-31');
  });

  test('免除・猶予を選ぶと比較を出さない', () => {
    const r = compareZenno({ start: '2027-04', method: 'account', exempt: true });
    expect(r.exempt).toBe(true);
    expect(r.plans).toHaveLength(0);
    expect(r.best).toBeNull();
  });

  test('不正な月や、終わりが始まりより前なら比較しない', () => {
    expect(compareZenno({ start: '2027-13', method: 'account' }).invalid).toBe(true);
    expect(compareZenno({ start: '2027-04', method: 'account', lastMonth: '2027-03' }).invalid).toBe(true);
  });

  test('2027-04開始（既定）は令和10年度が未公表なので概算の印が付く', () => {
    const r = compareZenno({ start: '2027-04', method: 'account' });
    expect(r.estimated).toBe(true);
    expect(r.best?.id).toBe('2y');
  });
});

describe('還付（refundOnLeave）', () => {
  test('期間の最後まで納めるなら還付は0', () => {
    const b = zennoBlock('1y', '2026-04', '2027-03', 'account');
    expect(refundOnLeave(b, '2027-03', 'account')).toBe(0);
  });
  test('期間が始まる前にやめたら全額', () => {
    const b = zennoBlock('1y', '2026-04', '2027-03', 'account');
    expect(refundOnLeave(b, '2026-03', 'account')).toBe(b.amount);
  });
});

describe('社会保険料控除の全額／按分（deductionSplit）', () => {
  test('2027-04開始の2年前納は 2027年9か月・2028年12か月・2029年3か月で按分し、合計は前納額', () => {
    const r = deductionSplit(417_150, '2027-04', 24, { 2027: 3_000_000, 2028: 3_000_000 });
    expect(r.byYear.map((x) => [x.year, x.months])).toEqual([
      [2027, 9],
      [2028, 12],
      [2029, 3],
    ]);
    expect(r.byYear.reduce((s, x) => s + x.amount, 0)).toBe(417_150);
    expect(r.byYear[0].amount).toBe(Math.floor((417_150 * 9) / 24));
  });

  test('今年だけ税率が高い（所得が多い）なら全額を今年に入れるほうが軽い', () => {
    const r = deductionSplit(417_150, '2027-04', 24, { 2027: 8_000_000, 2028: 1_500_000 });
    expect(r.better).toBe('lump');
    expect(r.lumpSaving).toBeGreaterThan(r.splitSaving);
  });

  test('今年の課税所得が少なく控除を使い切れないなら按分のほうが軽い', () => {
    const r = deductionSplit(417_150, '2027-04', 24, { 2027: 200_000, 2028: 3_000_000 });
    expect(r.better).toBe('split');
  });

  test('税率の段差が無ければ同じ', () => {
    const r = deductionSplit(417_150, '2027-04', 24, { 2027: 3_000_000, 2028: 3_000_000 });
    expect(Math.abs(r.lumpSaving - r.splitSaving)).toBeLessThan(100);
    expect(r.better).toBe('same');
  });

  test('税額は所得税×1.021（復興特別所得税等）＋住民税10%', () => {
    // 課税所得300万円：所得税 300万×10%−97,500 = 202,500 → ×1.021 = 206,752、住民税 300,000
    expect(taxOn(3_000_000)).toBe(206_752 + 300_000);
    expect(taxOn(-1)).toBe(0);
  });
});
