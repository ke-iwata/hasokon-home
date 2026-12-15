import { describe, expect, it } from 'vitest';
import {
  AVERAGE_LENDING_RATE,
  DUE_PRESETS,
  calcEntai,
  monthsElapsedDay,
  periodLabel,
  ratesFor,
  segments,
  shiftMonths,
} from '@/lib/entaizei';
import { dayOfWeek, formatDate, parseDate } from '@/lib/date-parts';

const okOf = (r: ReturnType<typeof calcEntai>) => {
  if (r.status !== 'ok') throw new Error(`status ${r.status}`);
  return r;
};

describe('ratesFor（国税庁 No.9205 の表と照合）', () => {
  it.each([
    [2021, 2.5, 8.8],
    [2022, 2.4, 8.7],
    [2025, 2.4, 8.7],
    [2026, 2.8, 9.1],
    [2027, 3.2, 9.5],
  ])('%i 年は %f%%／%f%%', (y, low, high) => {
    expect(ratesFor(y)).toEqual({ low, high });
  });

  it('未登録の年は null', () => {
    expect(ratesFor(2020)).toBeNull();
    expect(ratesFor(2099)).toBeNull();
  });
});

describe('仕様書の計算例', () => {
  it('例1：自動車税（地方税）43,500円・納期限 2026-06-01・納付 2027-01-15 → 2,200円', () => {
    const r = okOf(calcEntai('chihozei', 43_500, '2026-06-01', '2027-01-15'));
    expect(r.basePrincipal).toBe(43_000);
    expect(r.rows.map((x) => [x.from, x.to, x.days, x.rate, x.amount])).toEqual([
      ['2026-06-02', '2026-07-01', 30, 2.8, 98],
      ['2026-07-02', '2026-12-31', 183, 9.1, 1961],
      ['2027-01-01', '2027-01-15', 15, 9.5, 167],
    ]);
    expect(r.rawTotal).toBe(2226);
    expect(r.total).toBe(2200);
    expect(r.daysUntilHigh).toBeNull();
  });

  it('例2：所得税（国税）123,456円・納期限 2026-03-16・納付 2027-01-29 → 8,300円', () => {
    const r = okOf(calcEntai('kokuzei', 123_456, '2026-03-16', '2027-01-29'));
    expect(r.basePrincipal).toBe(120_000);
    expect(r.rows.map((x) => [x.from, x.to, x.days, x.rate, x.amount])).toEqual([
      ['2026-03-17', '2026-05-16', 61, 2.8, 561],
      ['2026-05-17', '2026-12-31', 229, 9.1, 6851],
      ['2027-01-01', '2027-01-29', 29, 9.5, 905],
    ]);
    expect(r.rawTotal).toBe(8317);
    expect(r.total).toBe(8300);
  });

  it('例3：本税の境目（地方税 1,999円・国税 9,999円）は 0円', () => {
    const a = okOf(calcEntai('chihozei', 1_999, '2026-06-01', '2027-06-01'));
    expect(a.belowPrincipalMin).toBe(true);
    expect(a.total).toBe(0);
    const b = okOf(calcEntai('kokuzei', 9_999, '2026-03-16', '2027-03-16'));
    expect(b.belowPrincipalMin).toBe(true);
    expect(b.total).toBe(0);
    // ちょうどの額はかかる側
    expect(okOf(calcEntai('chihozei', 2_000, '2026-06-01', '2026-06-02')).belowPrincipalMin).toBe(false);
    expect(okOf(calcEntai('kokuzei', 10_000, '2026-03-16', '2026-03-17')).belowPrincipalMin).toBe(false);
  });

  it('例3：地方税 50,000円を納期限の10日後に納付 → 38円 → 1,000円未満で 0円', () => {
    const r = okOf(calcEntai('chihozei', 50_000, '2026-06-01', '2026-06-11'));
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].days).toBe(10);
    expect(r.rawTotal).toBe(38);
    expect(r.belowAmountMin).toBe(true);
    expect(r.total).toBe(0);
  });
});

describe('1か月／2か月を経過する日', () => {
  // 2028 年以降は割合が未登録なので、境目は割合を使わない segments で見る
  const end = (kind: 'kokuzei' | 'chihozei', due: string, pay: string) =>
    segments(kind, due, pay).filter((s) => s.band === 'low').at(-1)!.to;

  it('地方税：納期限 1/30（起算日 1/31）→ 2/28、うるう年は 2/29', () => {
    expect(end('chihozei', '2027-01-30', '2027-12-31')).toBe('2027-02-28');
    expect(end('chihozei', '2028-01-30', '2028-12-31')).toBe('2028-02-29');
  });
  it('地方税：納期限 1/31（起算日 2/1）→ 2/28、うるう年は 2/29', () => {
    expect(end('chihozei', '2027-01-31', '2027-12-31')).toBe('2027-02-28');
    expect(end('chihozei', '2028-01-31', '2028-12-31')).toBe('2028-02-29');
  });
  it('地方税：納期限 2/28（起算日 3/1）→ 3/31', () => {
    expect(end('chihozei', '2027-02-28', '2027-12-31')).toBe('2027-03-31');
  });
  it('地方税：納期限 12/31（起算日 1/1）→ 1/31。低い割合の期間も翌年の割合', () => {
    const r = okOf(calcEntai('chihozei', 100_000, '2026-12-31', '2027-03-01'));
    expect(r.lowEnd).toBe('2027-01-31');
    expect(r.rows[0]).toMatchObject({ from: '2027-01-01', to: '2027-01-31', rate: 3.2, band: 'low' });
    expect(r.rows[1]).toMatchObject({ from: '2027-02-01', rate: 9.5, band: 'high' });
  });

  it('国税：納期限 1/30 → 3/30（応当日 3/31 の前日）', () => {
    expect(end('kokuzei', '2027-01-30', '2027-12-31')).toBe('2027-03-30');
  });
  it('国税：納期限 12/30（起算日 12/31）→ 応当日 2/31 が無いので 2/28、うるう年は 2/29', () => {
    expect(end('kokuzei', '2026-12-30', '2027-12-31')).toBe('2027-02-28');
    expect(end('kokuzei', '2027-12-30', '2028-12-31')).toBe('2028-02-29');
  });
  it('国税：納期限 1/31（起算日 2/1）→ 3/31', () => {
    expect(end('kokuzei', '2027-01-31', '2027-12-31')).toBe('2027-03-31');
  });
  it('国税：納期限 2/28（起算日 3/1）→ 4/30', () => {
    expect(end('kokuzei', '2027-02-28', '2027-12-31')).toBe('2027-04-30');
  });
  it('国税：納期限 12/31（起算日 1/1）→ 2/28（うるう年は 2/29）で翌年の割合', () => {
    const r = okOf(calcEntai('kokuzei', 100_000, '2026-12-31', '2027-04-01'));
    expect(r.lowEnd).toBe('2027-02-28');
    expect(r.rows[0]).toMatchObject({ from: '2027-01-01', to: '2027-02-28', rate: 3.2 });
    expect(end('kokuzei', '2027-12-31', '2028-12-31')).toBe('2028-02-29');
  });

  it('monthsElapsedDay：起算日 1/31 の1か月後は 2/28', () => {
    expect(formatDate(monthsElapsedDay(parseDate('2027-01-31')!, 1))).toBe('2027-02-28');
  });

  it('経過する日が日曜でも繰り下げず、翌月曜から高い割合', () => {
    // 納期限 2027-01-31 → 起算日 2/1 → 1か月を経過する日 2/28（日曜）
    expect(dayOfWeek(parseDate('2027-02-28')!)).toBe(0);
    const r = okOf(calcEntai('chihozei', 100_000, '2027-01-31', '2027-03-10'));
    expect(r.lowEnd).toBe('2027-02-28');
    expect(r.rows[1]).toMatchObject({ from: '2027-03-01', band: 'high', rate: 9.5 });
  });
});

describe('分岐', () => {
  it('納付日 ≦ 納期限はかからない', () => {
    expect(calcEntai('chihozei', 50_000, '2026-06-01', '2026-06-01').status).toBe('notDue');
    expect(calcEntai('kokuzei', 50_000, '2026-06-01', '2026-05-01').status).toBe('notDue');
    expect(segments('kokuzei', '2026-06-01', '2026-06-01')).toEqual([]);
  });

  it('不正な入力は invalid', () => {
    expect(calcEntai('chihozei', 50_000, '', '2026-06-01').status).toBe('invalid');
    expect(calcEntai('chihozei', -1, '2026-06-01', '2026-07-01').status).toBe('invalid');
    expect(calcEntai('chihozei', Number.NaN, '2026-06-01', '2026-07-01').status).toBe('invalid');
  });

  it('納付日の年の割合が未登録なら計算しない（例外ではなく未登録を返す）', () => {
    const last = Math.max(...Object.keys(AVERAGE_LENDING_RATE).map(Number));
    const r = calcEntai('chihozei', 100_000, `${last}-06-01`, `${last + 1}-01-10`);
    expect(r).toEqual({ status: 'unregistered', year: last + 1 });
  });

  it('期間の頭が登録より前の年でも未登録', () => {
    expect(calcEntai('kokuzei', 100_000, '2020-03-16', '2021-03-16')).toEqual({ status: 'unregistered', year: 2020 });
  });

  it('低い割合の期間内なら、高い割合に切り替わるまでの日数を返す', () => {
    // 地方税 納期限 2026-06-01 → 1か月を経過する日 2026-07-01、切り替わりは 07-02
    const r = okOf(calcEntai('chihozei', 100_000, '2026-06-01', '2026-06-20'));
    expect(r.daysUntilHigh).toBe(12);
    expect(r.nextHighRate).toBe(9.1);
    const edge = okOf(calcEntai('chihozei', 100_000, '2026-06-01', '2026-07-01'));
    expect(edge.daysUntilHigh).toBe(1);
  });
});

describe('うるう年', () => {
  it('2028-02-29 を含む期間も 365 で割る', () => {
    const avg = AVERAGE_LENDING_RATE as Record<number, number>;
    const had = 2028 in avg;
    if (!had) avg[2028] = 1.2; // 仮の割合（3.2%／9.5%）
    try {
      const r = okOf(calcEntai('chihozei', 365_000, '2028-02-01', '2028-03-01'));
      // 起算日 2/2〜3/1（経過する日 3/1）= 29 日。365,000 × 3.2% × 29 / 365 = 928
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0].days).toBe(29);
      expect(r.rows[0].amount).toBe(Math.floor((365_000 * 32 * 29) / 365_000));
      expect(r.rows[0].amount).toBe(928);
    } finally {
      if (!had) delete avg[2028];
    }
  });
});

describe('毎年12月の更新忘れ', () => {
  const today = new Date();
  // CI は UTC。JST の日付に直して見る
  const jst = new Date(today.getTime() + 9 * 3600_000);
  const year = jst.getUTCFullYear();
  const mmdd = `${String(jst.getUTCMonth() + 1).padStart(2, '0')}-${String(jst.getUTCDate()).padStart(2, '0')}`;

  it('今年の割合は登録されている', () => {
    expect(ratesFor(year), `${year}年の平均貸付割合を AVERAGE_LENDING_RATE に足してください`).not.toBeNull();
  });

  // 12-01 ではなく 12-20 から：告示は 11月末〜12月中旬に出ることがあり、
  // それより前に落とすと直す手段が無いまま無関係な PR が全部止まる（仕様書「テスト」）
  it.runIf(mmdd >= '12-20')('12月20日以降は翌年の割合も登録されている', () => {
    expect(
      ratesFor(year + 1),
      `${year + 1}年の平均貸付割合（財務大臣の告示）を lib/entaizei.ts の AVERAGE_LENDING_RATE に足してください`,
    ).not.toBeNull();
  });
});

describe('よくある納期限', () => {
  it('休日の繰り下げを済ませた日（土日でない）', () => {
    for (const p of DUE_PRESETS) {
      const w = dayOfWeek(parseDate(p.date)!);
      expect(w, p.label).not.toBe(0);
      expect(w, p.label).not.toBe(6);
    }
  });
  it('住民税・固定資産税・軽自動車税のボタンは出さない', () => {
    expect(DUE_PRESETS.some((p) => /住民税|固定資産税|軽自動車税/.test(p.label))).toBe(false);
  });
});

describe('表示の部品', () => {
  it('periodLabel は年を省く', () => {
    expect(periodLabel('2026-06-02', '2026-07-01')).toBe('6/2〜7/1');
    expect(periodLabel('2027-01-15', '2027-01-15')).toBe('1/15');
  });
  it('shiftMonths は応当日が無ければ末日', () => {
    expect(shiftMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(shiftMonths('2026-12-15', 1)).toBe('2027-01-15');
  });
});
