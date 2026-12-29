import { describe, expect, it } from 'vitest';
import { calcRent } from '@/lib/hiwari-keisan';
import {
  brokerageMessage,
  calcShokiHiyo,
  checkBrokerage,
  isValidMonths,
  monthsToYen,
  shiftedTotals,
  taxIncludedPart,
  type ShokiInput,
} from '@/lib/shoki-hiyo';

/** 仕様書 docs/features/hikkoshi-shoki-hiyo.md の「テスト」の節 */

const base: ShokiInput = {
  rent: 80_000,
  fee: 5_000,
  moveIn: { year: 2027, month: 3, day: 20 },
  deposit: { kind: 'months', months: 1 },
  keyMoney: { kind: 'months', months: 1 },
  brokerageQuote: null,
  prepay: 'next-month',
  guarantee: null,
  insurance: null,
  keyChange: null,
  other: null,
};

const row = (r: ReturnType<typeof calcShokiHiyo>, id: string) => r!.rows.find((x) => x.id === id);

describe('仲介手数料の上限（告示第1552号 第4）', () => {
  it('家賃 80,000 円 → 承諾なし 44,000 円・双方合計 88,000 円', () => {
    const c = checkBrokerage(80_000, 0, null);
    expect(c.capOneSide).toBe(44_000);
    expect(c.capTotal).toBe(88_000);
    expect(c.status).toBe('none');
  });

  it('家賃 75,500 円 → 0.55 倍 41,525 円（端数なし）', () => {
    expect(checkBrokerage(75_500, 0, null).capOneSide).toBe(41_525);
  });

  it('家賃 73,333 円 → 40,333 円（切り捨て）', () => {
    expect(checkBrokerage(73_333, 0, null).capOneSide).toBe(40_333);
  });

  it('共益費を含めた場合の上限も参考として出す', () => {
    const c = checkBrokerage(80_000, 5_000, null);
    expect(c.capOneSideWithFee).toBe(46_750);
    expect(c.capTotalWithFee).toBe(93_500);
    // 判定は家賃だけを基準にする
    expect(c.capOneSide).toBe(44_000);
  });

  it('見積もり 80,000 円・家賃 80,000 円 → 0.55 倍超（承諾があるときだけ）', () => {
    const c = checkBrokerage(80_000, 0, 80_000);
    expect(c.status).toBe('over-055');
    expect(brokerageMessage(c.status)).toContain('借主の承諾があるときだけ受けられる額です');
  });

  it('見積もり 88,001 円 → 上限を超えています', () => {
    const c = checkBrokerage(80_000, 0, 88_001);
    expect(c.status).toBe('over-11');
    expect(brokerageMessage(c.status)).toContain('上限を超えています');
  });

  it('ちょうど 88,000 円は 1.1 倍超ではない／44,000 円は内', () => {
    expect(checkBrokerage(80_000, 0, 88_000).status).toBe('over-055');
    expect(checkBrokerage(80_000, 0, 44_000).status).toBe('within');
  });

  it('文言は違法・不当と断定しない', () => {
    for (const s of ['within', 'over-055', 'over-11'] as const) {
      const m = brokerageMessage(s)!;
      expect(m).not.toMatch(/違法|不当|違反/);
    }
  });
});

describe('前家賃と日割り', () => {
  it('入居 2027-03-20、家賃 80,000・共益費 5,000、翌月分まで → 12 日分の日割り＋4月分', () => {
    const r = calcShokiHiyo(base)!;
    const expected = calcRent({ rent: 80_000, fee: 5_000, prorateFee: true, event: 'move-in', date: base.moveIn, rounding: 'floor' })!;
    const prorated = row(r, 'prorated')!;
    expect(r.proratedDays).toBe(12);
    expect(r.monthDays).toBe(31);
    expect(prorated.amount).toBe(expected.rows.find((x) => x.id === 'month-days')!.amount);
    expect(prorated.amount).toBe(Math.floor((85_000 * 12) / 31)); // 32,903
    expect(row(r, 'next-month')!.amount).toBe(85_000);
    expect(row(r, 'next-month')!.label).toContain('4月分');
  });

  it('「入居月の日割りだけ」なら翌月分の行が無い', () => {
    const r = calcShokiHiyo({ ...base, prepay: 'prorate-only' })!;
    expect(row(r, 'next-month')).toBeUndefined();
  });

  it('12月入居の翌月分は1月分', () => {
    const r = calcShokiHiyo({ ...base, moveIn: { year: 2027, month: 12, day: 15 } })!;
    expect(row(r, 'next-month')!.label).toContain('1月分');
  });
});

describe('合計と戻る見込みのお金', () => {
  it('敷金1・礼金1・翌月分まで：合計と内訳', () => {
    const r = calcShokiHiyo(base)!;
    const prorated = Math.floor((85_000 * 12) / 31);
    expect(r.total).toBe(80_000 + 80_000 + prorated + 85_000);
    expect(r.refundable).toBe(80_000);
    expect(r.nonRefundable).toBe(r.total - 80_000);
    expect(r.monthsOfRent).toBe(Math.round((r.total * 10) / 80_000) / 10);
  });

  it('並びは見積書の順（敷金→礼金→日割り→翌月分→仲介→保証→保険→鍵→その他）', () => {
    const r = calcShokiHiyo({
      ...base,
      brokerageQuote: 44_000,
      guarantee: { kind: 'rate', percent: 50 },
      insurance: 20_000,
      keyChange: { yen: 22_000, taxable: true },
      other: { yen: 33_000, taxable: true },
    })!;
    expect(r.rows.map((x) => x.id)).toEqual([
      'deposit',
      'key-money',
      'prorated',
      'next-month',
      'brokerage',
      'guarantee',
      'insurance',
      'key-change',
      'other',
    ]);
  });

  it('敷金・礼金は月数×家賃（共益費は含めない）。0.5 か月も整数で', () => {
    expect(monthsToYen(1.5, 80_000)).toBe(120_000);
    expect(monthsToYen(0.5, 73_333)).toBe(36_666);
    const r = calcShokiHiyo({ ...base, deposit: { kind: 'months', months: 2 }, keyMoney: { kind: 'yen', yen: 50_000 } })!;
    expect(row(r, 'deposit')!.amount).toBe(160_000);
    expect(row(r, 'key-money')!.amount).toBe(50_000);
  });

  it('月数は 0〜6 の 0.5 刻みだけ', () => {
    expect(isValidMonths(0)).toBe(true);
    expect(isValidMonths(6)).toBe(true);
    expect(isValidMonths(2.5)).toBe(true);
    expect(isValidMonths(0.3)).toBe(false);
    expect(isValidMonths(6.5)).toBe(false);
    expect(isValidMonths(-1)).toBe(false);
    expect(calcShokiHiyo({ ...base, deposit: { kind: 'months', months: 7 } })).toBeNull();
  });
});

describe('保証料（既定は空）', () => {
  it('保証料を空のままにすると合計に保証料の行が入らない（0 円の行も出さない）', () => {
    const r = calcShokiHiyo(base)!;
    expect(row(r, 'guarantee')).toBeUndefined();
    const zero = calcShokiHiyo({ ...base, guarantee: { kind: 'yen', yen: 0 } })!;
    expect(row(zero, 'guarantee')).toBeUndefined();
    expect(zero.total).toBe(r.total);
  });

  it('率 50% を入れたときだけ（家賃＋共益費）×0.5 が足される', () => {
    const without = calcShokiHiyo(base)!;
    const r = calcShokiHiyo({ ...base, guarantee: { kind: 'rate', percent: 50 } })!;
    expect(row(r, 'guarantee')!.amount).toBe(42_500);
    expect(r.total - without.total).toBe(42_500);
  });

  it('率は 0〜150%', () => {
    expect(calcShokiHiyo({ ...base, guarantee: { kind: 'rate', percent: 151 } })).toBeNull();
    expect(calcShokiHiyo({ ...base, guarantee: { kind: 'rate', percent: 150 } })).not.toBeNull();
  });
});

describe('ゼロ・異常値', () => {
  it('敷金 0・礼金 0・仲介手数料 0 でも計算できる', () => {
    const r = calcShokiHiyo({
      ...base,
      deposit: { kind: 'months', months: 0 },
      keyMoney: { kind: 'months', months: 0 },
      brokerageQuote: 0,
    })!;
    expect(r).not.toBeNull();
    expect(r.refundable).toBe(0);
    expect(row(r, 'brokerage')!.amount).toBe(0);
    expect(r.brokerage.status).toBe('within');
  });

  it('家賃 0・負数・上限超・小数は計算しない', () => {
    for (const rent of [0, -1, 10_000_001, 80_000.5]) {
      expect(calcShokiHiyo({ ...base, rent })).toBeNull();
    }
    expect(calcShokiHiyo({ ...base, rent: 10_000_000 })).not.toBeNull();
  });

  it('無い日付は計算しない', () => {
    expect(calcShokiHiyo({ ...base, moveIn: { year: 2027, month: 2, day: 29 } })).toBeNull();
    expect(calcShokiHiyo({ ...base, moveIn: { year: 2027, month: 13, day: 1 } })).toBeNull();
  });
});

describe('消費税の区分', () => {
  it('仲介手数料 88,000 円（税込み）のうち消費税 8,000 円', () => {
    expect(taxIncludedPart(88_000)).toBe(8_000);
    const r = calcShokiHiyo({ ...base, brokerageQuote: 88_000 })!;
    expect(row(r, 'brokerage')!.tax).toBe('taxable');
    expect(row(r, 'brokerage')!.taxAmount).toBe(8_000);
  });

  it('家賃・礼金・敷金・保証料・保険料の消費税は 0', () => {
    const r = calcShokiHiyo({
      ...base,
      guarantee: { kind: 'yen', yen: 40_000 },
      insurance: 20_000,
    })!;
    for (const id of ['deposit', 'key-money', 'prorated', 'next-month', 'guarantee', 'insurance']) {
      expect(row(r, id)!.taxAmount, id).toBe(0);
    }
    expect(row(r, 'deposit')!.tax).toBe('out-of-scope');
    expect(row(r, 'key-money')!.tax).toBe('exempt');
    expect(row(r, 'guarantee')!.tax).toBe('exempt');
    expect(row(r, 'insurance')!.tax).toBe('exempt');
    expect(r.taxTotal).toBe(0);
  });

  it('鍵交換・その他は課税／非課税を選べる', () => {
    const r = calcShokiHiyo({
      ...base,
      keyChange: { yen: 22_000, taxable: true },
      other: { yen: 11_000, taxable: false },
    })!;
    expect(row(r, 'key-change')!.taxAmount).toBe(2_000);
    expect(row(r, 'other')!.taxAmount).toBe(0);
    expect(r.taxTotal).toBe(2_000);
  });
});

describe('入居日をずらすと', () => {
  it('当月末・翌月1日の合計を並べる', () => {
    const s = shiftedTotals(base)!;
    expect(s.map((x) => x.id)).toEqual(['month-end', 'next-first']);
    expect(s[0].date).toEqual({ year: 2027, month: 3, day: 31 });
    expect(s[1].date).toEqual({ year: 2027, month: 4, day: 1 });
    // 当月末：1日分の日割り＋4月分
    expect(s[0].total).toBe(160_000 + Math.floor(85_000 / 31) + 85_000);
    // 翌月1日：4月まるごと＋5月分
    expect(s[1].total).toBe(160_000 + 85_000 + 85_000);
  });

  it('12月の翌月1日は翌年1月1日', () => {
    const s = shiftedTotals({ ...base, moveIn: { year: 2027, month: 12, day: 10 } })!;
    expect(s[1].date).toEqual({ year: 2028, month: 1, day: 1 });
  });
});
