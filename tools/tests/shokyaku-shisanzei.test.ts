import { describe, expect, it } from 'vitest';
import { formatDate } from '@/lib/date-parts';
import {
  COMPARE_UNTIL,
  MENZEITEN,
  SOURCES,
  STANDARD_RATE_PERMIL,
  TAIKO_R9_FAQ,
  TAIKO_R9_NOTICE,
  TITLE_NENDO,
  ZANZON_RITSU,
  assess,
  compareKaisei,
  defaultNendo,
  excluded,
  filingDeadline,
  menzeiten,
  schedule,
  selectableNendos,
  showCompareOpen,
  solarLikelyTaxable,
  taikoR9NoticeRows,
  taxAcquired,
  tokureiLimitFor,
  treatmentFits,
  valuation,
  type AssetRow,
} from '@/lib/shokyaku-shisanzei';

/** 課税標準がちょうど base になる1行（前年中取得・耐用年数2年で base / 0.658 を逆算せず、5%の下限で作る） */
function rowsWithBase(base: number, nendo: number): AssetRow[] {
  // 取得価額の5%が評価額になる（耐用年数2年を十分前に取得）。base は 1,000 円単位
  return [{ cost: base * 20, acquired: { year: nendo - 15, month: 6 }, life: 2, treatment: 'normal' }];
}

describe('減価残存率（固定資産評価基準 別表第15）', () => {
  it('2〜50年がすべてある', () => {
    for (let y = 2; y <= 50; y++) expect(ZANZON_RITSU[y], `${y}年`).toBeDefined();
    expect(ZANZON_RITSU[1]).toBeUndefined();
    expect(ZANZON_RITSU[51]).toBeUndefined();
  });

  it('表の値を使い、式（1 − r/2）で作らない（5年は 0.815、11年は 0.905、17年は 0.936）', () => {
    expect(ZANZON_RITSU[5].firstYear).toBe(0.815);
    expect(ZANZON_RITSU[11].firstYear).toBe(0.905);
    expect(ZANZON_RITSU[17].firstYear).toBe(0.936);
  });

  it('耐用年数 2 年・50 年の両端', () => {
    expect(ZANZON_RITSU[2]).toEqual({ r: 0.684, firstYear: 0.658, later: 0.316 });
    expect(ZANZON_RITSU[50]).toEqual({ r: 0.045, firstYear: 0.977, later: 0.955 });
    expect(valuation(1_000_000, { year: 2025, month: 4 }, 2, 2026)).toBe(658_000);
    expect(valuation(1_000_000, { year: 2025, month: 4 }, 2, 2027)).toBe(207_928);
    expect(valuation(1_000_000, { year: 2025, month: 4 }, 50, 2026)).toBe(977_000);
    expect(valuation(1_000_000, { year: 2025, month: 4 }, 50, 2027)).toBe(933_035);
  });

  it('B（前年前取得）は 1 − r と一致する', () => {
    for (let y = 2; y <= 50; y++) {
      const z = ZANZON_RITSU[y];
      expect(Math.round((1 - z.r) * 1000), `${y}年`).toBe(Math.round(z.later * 1000));
    }
  });
});

describe('柏市の例：30万円・耐用年数4年', () => {
  const rows = schedule(300_000, { year: 2020, month: 5 }, 4, 9);

  it('6年分の系列', () => {
    expect(rows.slice(0, 6).map((r) => r.value)).toEqual([234_300, 131_676, 74_001, 41_588, 23_372, 15_000]);
  });

  it('6年目で5%の下限に達し、以後 15,000 円で止まる', () => {
    expect(rows.slice(0, 5).every((r) => !r.atFloor)).toBe(true);
    expect(rows.slice(5).every((r) => r.value === 15_000 && r.atFloor)).toBe(true);
  });

  it('年度は取得の翌年から', () => {
    expect(rows[0].nendo).toBe(2021);
  });
});

describe('東京都主税局の例（令和8年度）', () => {
  const hoso: AssetRow = { name: '舗装路面', cost: 2_700_000, acquired: { year: 2025, month: 9 }, life: 15, treatment: 'normal' };
  const osetsu: AssetRow = { name: '応接セット', cost: 500_000, acquired: { year: 2024, month: 11 }, life: 8, treatment: 'normal' };
  const kanban: AssetRow = { name: '看板', cost: 1_655_300, acquired: { year: 2024, month: 2 }, life: 3, treatment: 'normal' };

  it('舗装路面は前年中取得の1年目', () => {
    expect(valuation(hoso.cost, hoso.acquired, hoso.life, 2026)).toBe(2_508_300);
    expect(valuation(hoso.cost, hoso.acquired, hoso.life, 2025)).toBe(0);
  });

  it('応接セット・看板は前年度の評価額 ×（1 − r）の経路（令和7年度 → 令和8年度）', () => {
    expect(valuation(osetsu.cost, osetsu.acquired, osetsu.life, 2025)).toBe(437_500);
    expect(valuation(osetsu.cost, osetsu.acquired, osetsu.life, 2026)).toBe(328_125);
    expect(valuation(kanban.cost, kanban.acquired, kanban.life, 2025)).toBe(1_211_679);
    expect(valuation(kanban.cost, kanban.acquired, kanban.life, 2026)).toBe(562_219);
  });

  it('評価額の合計 3,398,644 円・課税標準 3,398,000 円・税額 47,500 円（計算上 47,572 円）', () => {
    const a = assess([hoso, osetsu, kanban], 2026);
    expect(a.totalValue).toBe(3_398_644);
    expect(a.taxBase).toBe(3_398_000);
    expect(a.taxBeforeRounding).toBe(47_572);
    expect(a.tax).toBe(47_500);
    expect(a.taxable).toBe(true);
  });
});

describe('神戸市の例：70万円・5年（前年中取得）', () => {
  it('570,500 円（表の 0.815。0.8155 なら 570,850 円になる）', () => {
    expect(valuation(700_000, { year: 2025, month: 7 }, 5, 2026)).toBe(570_500);
  });
});

describe('免税点（地方税法351条・令和8年法律第2号）', () => {
  it('令和8年度までは150万円、令和9年度から180万円', () => {
    expect(menzeiten(2025)).toBe(1_500_000);
    expect(menzeiten(2026)).toBe(1_500_000);
    expect(menzeiten(2027)).toBe(1_800_000);
    expect(menzeiten(2030)).toBe(1_800_000);
    expect(MENZEITEN[0]).toEqual({ fromNendo: 2027, yen: 1_800_000 });
  });

  it('課税標準 1,799,000 円 → 令和9年度は非課税', () => {
    const a = assess(rowsWithBase(1_799_000, 2027), 2027);
    expect(a.taxBase).toBe(1_799_000);
    expect(a.taxable).toBe(false);
    expect(a.tax).toBe(0);
  });

  it('課税標準 1,800,000 円 → 令和9年度は課税で 25,200 円（ちょうどは課税）', () => {
    const a = assess(rowsWithBase(1_800_000, 2027), 2027);
    expect(a.taxBase).toBe(1_800_000);
    expect(a.taxable).toBe(true);
    expect(a.tax).toBe(25_200);
  });

  it('課税標準 1,500,000 円 → 令和8年度は課税で 21,000 円、令和9年度は非課税', () => {
    const b = assess(rowsWithBase(1_500_000, 2026), 2026);
    expect(b.taxBase).toBe(1_500_000);
    expect(b.taxable).toBe(true);
    expect(b.tax).toBe(21_000);
    const a = assess(rowsWithBase(1_500_000, 2027), 2027);
    expect(a.taxBase).toBe(1_500_000);
    expect(a.taxable).toBe(false);
  });

  it('課税標準 1,499,000 円 → 令和8年度も非課税', () => {
    const b = assess(rowsWithBase(1_499_000, 2026), 2026);
    expect(b.taxBase).toBe(1_499_000);
    expect(b.taxable).toBe(false);
  });

  it('改正で「かからない」に変わる人を拾う', () => {
    // 2016年取得の 2 年資産は 2026・2027 年度とも 5% の下限 → 課税標準 1,600,000 円
    const c = compareKaisei(rowsWithBase(1_600_000, 2027));
    expect(c.before.taxBase).toBe(1_600_000);
    expect(c.after.taxBase).toBe(1_600_000);
    expect(c.before.tax).toBe(22_400);
    expect(c.after.tax).toBe(0);
    expect(c.becomesExempt).toBe(true);
    expect(compareKaisei(rowsWithBase(2_000_000, 2027)).becomesExempt).toBe(false);
  });

  it('評価額が下がっただけで旧免税点も割った人は「改正で変わる人」に含めない', () => {
    // パソコン4年・2025年6月取得・260万円：令和8年度 2,030,600 → 令和9年度 1,141,197
    const c = compareKaisei([{ cost: 2_600_000, acquired: { year: 2025, month: 6 }, life: 4, treatment: 'normal' }]);
    expect(c.before.taxBase).toBe(2_030_000);
    expect(c.before.tax).toBe(28_400);
    expect(c.after.taxBase).toBe(1_141_000);
    expect(c.after.taxable).toBe(false);
    expect(c.becomesExempt).toBe(false);
  });
});

describe('少額資産（地方税法施行令49条）', () => {
  it('10万円未満の全額経費・一括償却は外れ、40万円未満の特例は外れない', () => {
    expect(excluded('shogaku')).toBe(true);
    expect(excluded('ikkatsu')).toBe(true);
    expect(excluded('tokurei')).toBe(false);
    expect(excluded('normal')).toBe(false);
  });

  it('99,999 円の全額経費・199,999 円の一括償却は外し、399,999 円の特例は含める', () => {
    const acquired = { year: 2026, month: 5 };
    const a = assess(
      [
        { cost: 99_999, acquired, life: 4, treatment: 'shogaku' },
        { cost: 199_999, acquired, life: 4, treatment: 'ikkatsu' },
        { cost: 399_999, acquired, life: 4, treatment: 'tokurei' },
      ],
      2027,
    );
    expect(a.rows.map((r) => r.status)).toEqual(['excluded', 'excluded', 'included']);
    expect(a.totalValue).toBe(Math.floor((399_999 * 781) / 1000));
  });

  it('上限を超える額で全額経費を選んでも申告に載せ、食い違いを知らせる', () => {
    const a = assess([{ cost: 150_000, acquired: { year: 2026, month: 5 }, life: 4, treatment: 'shogaku' }], 2027);
    expect(a.rows[0].status).toBe('included');
    expect(a.rows[0].treatmentMismatch).toBe(true);
  });

  it('その年度の1月1日にまだ持っていない物（取得がその年以後。1月2日以後の1月の取得を含む）は数えない', () => {
    const a = assess([{ cost: 500_000, acquired: { year: 2027, month: 1 }, life: 4, treatment: 'normal' }], 2027);
    expect(a.rows[0].status).toBe('notYet');
    expect(a.totalValue).toBe(0);
  });

  it('入力が足りない行は invalid', () => {
    const a = assess([{ cost: 0, acquired: { year: 2026, month: 5 }, life: 4, treatment: 'normal' }], 2027);
    expect(a.rows[0].status).toBe('invalid');
    expect(assess([{ cost: 1000, acquired: { year: 2026, month: 5 }, life: 1, treatment: 'normal' }], 2027).rows[0].status).toBe(
      'invalid',
    );
  });
});

describe('税率と端数（千分率の整数・100円未満切捨て）', () => {
  it('1.4% と 2.1%', () => {
    const rows = rowsWithBase(3_398_000, 2027);
    expect(assess(rows, 2027, STANDARD_RATE_PERMIL).tax).toBe(47_500);
    const a = assess(rows, 2027, 21);
    expect(a.taxBeforeRounding).toBe(71_358);
    expect(a.tax).toBe(71_300);
  });
});

describe('申告期限（地方税法383条・20条の5第2項）', () => {
  it('令和9年度は 2027-02-01（2027-01-31 が日曜）', () => {
    expect(formatDate(filingDeadline(2027))).toBe('2027-02-01');
  });
  it('令和8年度は 2026-02-02（2026-01-31 が土曜）', () => {
    expect(formatDate(filingDeadline(2026))).toBe('2026-02-02');
  });
  it('平日ならそのまま（令和10年度 2028-01-31 は月曜）', () => {
    expect(formatDate(filingDeadline(2028))).toBe('2028-01-31');
  });
});

describe('年度の決め方', () => {
  it('defaultNendo：申告期限までその暦年、過ぎたら翌暦年', () => {
    expect(defaultNendo('2026-10-20')).toBe(2027);
    expect(defaultNendo('2027-01-15')).toBe(2027);
    expect(defaultNendo('2027-02-01')).toBe(2027);
    expect(defaultNendo('2027-02-02')).toBe(2028);
  });

  it('selectableNendos：令和8年度〜既定の年度', () => {
    expect(selectableNendos('2026-10-20')).toEqual([2026, 2027]);
    expect(selectableNendos('2027-02-02')).toEqual([2026, 2027, 2028]);
  });

  it('比較を開いて出すのは COMPARE_UNTIL まで', () => {
    expect(COMPARE_UNTIL).toBe('2027-06-30');
    expect(showCompareOpen('2027-06-30')).toBe(true);
    expect(showCompareOpen('2027-07-01')).toBe(false);
  });

  it('TITLE_NENDO が今日の既定の年度と一致する（申告期限の翌日以降に落ちて知らせる）', () => {
    const now = defaultNendo(new Date());
    expect(
      now,
      `既定の年度が令和${now - 2018}年度になりました。tools/lib/shokyaku-shisanzei.ts の TITLE_NENDO を ${now} に上げ、` +
        'registry の updatedAt と DATA_CHECKED_AT を直してください。免税点・税率の改正がないかも確かめること',
    ).toBe(TITLE_NENDO);
  });
});

describe('太陽光の案内（断定しない）', () => {
  it('住宅用 10kW 未満は対象外の場合が多く、10kW 以上・事業用は対象の場合が多い', () => {
    expect(solarLikelyTaxable(5, 'jutaku')).toBe(false);
    expect(solarLikelyTaxable(10, 'jutaku')).toBe(true);
    expect(solarLikelyTaxable(5, 'jigyo')).toBe(true);
  });
});

describe('1月1日に取得した物（東京都主税局「その前年の12月を取得年月とします」）', () => {
  const base = { cost: 1_000_000, life: 5, treatment: 'normal' as const };

  it('2026-01-01 取得・100万円・5年 → 令和8年度の対象、前年中取得の率 0.815 で 815,000 円', () => {
    const a = assess([{ ...base, acquired: { year: 2026, month: 1 }, jan1: true }], 2026);
    expect(a.rows[0].status).toBe('included');
    expect(a.rows[0].value).toBe(815_000);
    expect(a.rows[0].taxAcquired).toEqual({ year: 2025, month: 12 });
  });

  it('2026-01-02 取得（1月1日でない）なら令和8年度は対象外で、令和9年度が1年目', () => {
    const rows = [{ ...base, acquired: { year: 2026, month: 1 }, jan1: false }];
    expect(assess(rows, 2026).rows[0].status).toBe('notYet');
    expect(assess(rows, 2027).rows[0].value).toBe(815_000);
  });

  it('1月1日の取得は令和9年度が2年目（815,000 × 0.631）', () => {
    const a = assess([{ ...base, acquired: { year: 2026, month: 1 }, jan1: true }], 2027);
    expect(a.rows[0].value).toBe(Math.floor((815_000 * 631) / 1000));
  });

  it('taxAcquired は1月のときだけ前年12月にする（ほかの月の jan1 は無視）', () => {
    expect(taxAcquired({ year: 2026, month: 1 }, true)).toEqual({ year: 2025, month: 12 });
    expect(taxAcquired({ year: 2026, month: 1 }, false)).toEqual({ year: 2026, month: 1 });
    expect(taxAcquired({ year: 2026, month: 1 })).toEqual({ year: 2026, month: 1 });
    expect(taxAcquired({ year: 2026, month: 2 }, true)).toEqual({ year: 2026, month: 2 });
  });
});

describe('少額減価償却資産の特例の上限は取得年月で分ける（2026-04-01 から40万円）', () => {
  it('2026年3月以前は30万円未満、4月以後は40万円未満', () => {
    expect(tokureiLimitFor({ year: 2026, month: 3 })).toBe(300_000);
    expect(tokureiLimitFor({ year: 2026, month: 4 })).toBe(400_000);
    expect(tokureiLimitFor({ year: 2020, month: 6 })).toBe(300_000);
    expect(tokureiLimitFor({ year: 2029, month: 3 })).toBe(400_000);
  });

  it('2026年3月取得の35万円は特例の上限を超える（注意を出す）。4月取得なら収まる', () => {
    expect(treatmentFits('tokurei', 350_000, { year: 2026, month: 3 })).toBe(false);
    expect(treatmentFits('tokurei', 350_000, { year: 2026, month: 4 })).toBe(true);
    expect(treatmentFits('tokurei', 299_999, { year: 2026, month: 3 })).toBe(true);
  });

  it('上限を超えても申告に載る（税額は変わらない）。食い違いだけを知らせる', () => {
    const march = assess([{ cost: 350_000, acquired: { year: 2026, month: 3 }, life: 4, treatment: 'tokurei' }], 2027);
    const normal = assess([{ cost: 350_000, acquired: { year: 2026, month: 3 }, life: 4, treatment: 'normal' }], 2027);
    expect(march.rows[0].status).toBe('included');
    expect(march.rows[0].treatmentMismatch).toBe(true);
    expect(march.tax).toBe(normal.tax);
    expect(march.totalValue).toBe(normal.totalValue);
  });
});

// docs/features/genka-shokyaku-r9-13man.md 段階1
describe('令和9年度税制改正大綱（償却資産から外れる範囲 13万円・26万円）の帯', () => {
  const row = (cost: number, treatment: AssetRow['treatment'] = 'normal'): AssetRow => ({
    cost,
    acquired: { year: 2026, month: 6 },
    life: 4,
    treatment,
  });

  it.each([
    [99_999, false],
    [100_000, true],
    [129_999, true],
    [130_000, false],
    [199_999, false],
    [200_000, true],
    [259_999, true],
    [260_000, false],
  ])('%i円の1行 → 帯 %s', (cost, shown) => {
    expect(taikoR9NoticeRows([row(cost)])).toBe(shown);
    expect(assess([row(cost)], 2027).taikoR9Notice).toBe(shown);
  });

  it('範囲内の行が1行でもあれば出す（行の数によらず1つの判定）', () => {
    expect(taikoR9NoticeRows([row(50_000), row(500_000), row(120_000)])).toBe(true);
    expect(taikoR9NoticeRows([row(50_000), row(500_000)])).toBe(false);
  });

  it('入力が足りない行は数えない', () => {
    expect(taikoR9NoticeRows([{ ...row(120_000), life: 999 }])).toBe(false);
  });

  it('帯が出ても計算は変わらない（12万円で全額経費にした物は扱いの上限超えとして申告に載る）', () => {
    const a = assess([row(120_000, 'shogaku')], 2027);
    expect(a.taikoR9Notice).toBe(true);
    expect(a.rows[0].status).toBe('included');
    expect(a.rows[0].treatmentMismatch).toBe(true);
    // 25万円の一括償却も現行の20万円で判定
    expect(assess([row(250_000, 'ikkatsu')], 2027).rows[0].status).toBe('included');
  });

  it('帯は大綱の内容・未定であること・現行基準での計算を言い、断定しない', () => {
    expect(TAIKO_R9_NOTICE).toContain('令和9年度税制改正大綱');
    expect(TAIKO_R9_NOTICE).toContain('13万円未満');
    expect(TAIKO_R9_NOTICE).toContain('26万円未満');
    expect(TAIKO_R9_NOTICE).toContain('未定');
    expect(TAIKO_R9_NOTICE).toContain('現行の10万円・20万円で計算');
    for (const text of [TAIKO_R9_NOTICE, TAIKO_R9_FAQ.q, TAIKO_R9_FAQ.a]) {
      for (const ng of ['待てば', '4月から', '4月以後', '唯一', '他にない']) {
        expect(text).not.toContain(ng);
      }
    }
  });

  it('FAQ は「いまは外れない」「年度は未定」「特例の物は対象のまま」を言う', () => {
    expect(TAIKO_R9_FAQ.q).toBe('13万円未満の物は償却資産の申告から外れる？');
    expect(TAIKO_R9_FAQ.a).toContain('いまは外れません');
    expect(TAIKO_R9_FAQ.a).toContain('未定');
    expect(TAIKO_R9_FAQ.a).toContain('40万円未満');
  });

  it('出典に大綱の原文がある', () => {
    expect(SOURCES.some((s) => s.label.includes('令和9年度税制改正大綱'))).toBe(true);
  });
});
