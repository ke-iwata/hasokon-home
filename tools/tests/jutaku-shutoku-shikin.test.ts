import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  FILING_NOTE,
  FIRST_SETTLEMENT_NOTE,
  INCOME_LIMITS,
  LATE_MOVE_IN_NOTE,
  LIMITS,
  LIMITS_R9_SPECIFIED,
  MEASURE,
  PERIODS,
  NEW_BUILD_NOTE,
  SETTLEMENT_AGE_NOTE,
  SETTLEMENT_IRREVOCABLE_NOTE,
  adultBirthCutoff,
  deadlines,
  eligibility,
  failureMessage,
  incomeLimitFor,
  isAdultOnJan1,
  lastGiftDay,
  limitFor,
  ruleFor,
  periodMessage,
  periodStatus,
  rekinenAfterExclusion,
  settlementAfterExclusion,
  taxAfterExclusion,
  type EligibilityInput,
} from '@/lib/jutaku-shutoku-shikin';

/**
 * 住宅取得等資金の贈与税 非課税 判定・計算機のテスト。
 *
 * 仕様: docs/features/jutaku-shutoku-shikin-hikazei.md（「テスト」の節の期待値をそのまま置いている）
 *       docs/features/jutaku-shutoku-shikin-r9-taiko.md（令和9年度大綱の延長と特定受贈者の上乗せ）
 */

const base: EligibilityInput = {
  giftYear: 2026,
  amount: 15_000_000,
  houseKind: 'new',
  energy: 'yes',
  floorArea: 100,
  adultOnJan1: true,
  income: 6_000_000,
  lineal: true,
  acquireAndMoveInByMar15: true,
  mostlyResidential: true,
  quakeOk: true,
  notUsedBefore: true,
  notFromRelated: true,
  domicileInJapan: true,
};
const judge = (patch: Partial<EligibilityInput>) => eligibility({ ...base, ...patch }, 'outline');

describe('制度データ（No.4508）', () => {
  it('限度額と適用期間', () => {
    expect(LIMITS.energySaving).toBe(10_000_000);
    expect(LIMITS.other).toBe(5_000_000);
    expect(PERIODS).toEqual([
      { from: '2024-01-01', to: '2026-12-31', rule: 'r6' },
      { from: '2027-01-01', to: '2029-12-31', rule: 'r9' },
    ]);
    expect(MEASURE.extension).toBe('outline');
    expect(lastGiftDay()).toBe('2029-12-31');
    expect(lastGiftDay('undecided')).toBe('2026-12-31');
  });
});

describe('eligibility：限度額', () => {
  it('省エネ等住宅は 1,000 万円、それ以外は 500 万円', () => {
    expect(judge({}).limit).toBe(10_000_000);
    expect(judge({ energy: 'no' }).limit).toBe(5_000_000);
  });

  it('「わからない」は 500 万円で計算し、性能証明書があれば +500 万円を添える', () => {
    const r = judge({ energy: 'unknown' });
    expect(r.limit).toBe(5_000_000);
    expect(r.certificateBonus).toBe(5_000_000);
    expect(judge({ energy: 'yes' }).certificateBonus).toBe(0);
  });

  it('要件を満たさないときは限度額 0', () => {
    expect(judge({ lineal: false }).limit).toBe(0);
  });
});

describe('eligibility：床面積の境界（40㎡・50㎡・240㎡）', () => {
  it('40㎡は可、39.99㎡は不可', () => {
    expect(judge({ floorArea: 40 }).ok).toBe(true);
    expect(judge({ floorArea: 39.99 }).failures).toEqual(['area-small']);
  });

  it('240㎡は可、240.01㎡は不可', () => {
    expect(judge({ floorArea: 240 }).ok).toBe(true);
    expect(judge({ floorArea: 240.01 }).failures).toEqual(['area-large']);
  });

  it('40 以上 50 未満は所得の閾値が 1,000 万円、50㎡からは 2,000 万円', () => {
    expect(incomeLimitFor(40)).toBe(INCOME_LIMITS.small);
    expect(incomeLimitFor(49.99)).toBe(10_000_000);
    expect(incomeLimitFor(50)).toBe(20_000_000);
    expect(incomeLimitFor(240)).toBe(20_000_000);
  });
});

describe('eligibility：所得の境界（2,000 万・1,000 万）', () => {
  it('50㎡以上は 2,000 万円以下で可', () => {
    expect(judge({ income: 20_000_000 }).ok).toBe(true);
    expect(judge({ income: 20_000_001 }).failures).toEqual(['income']);
  });

  it('40 以上 50 未満は 1,000 万円以下で可', () => {
    expect(judge({ floorArea: 45, income: 10_000_000 }).ok).toBe(true);
    expect(judge({ floorArea: 45, income: 10_000_001 }).failures).toEqual(['income']);
    expect(judge({ floorArea: 50, income: 10_000_001 }).ok).toBe(true);
  });
});

describe('受贈者の年齢（贈与の年の 1 月 1 日に 18 歳以上）', () => {
  it('2026 年の贈与は 2008-01-02 以前生まれまで（1 月 2 日生まれは前日の 1 月 1 日に 18 歳）', () => {
    expect(adultBirthCutoff(2026)).toEqual({ year: 2008, month: 1, day: 2 });
    expect(isAdultOnJan1('2008-01-01', 2026)).toBe(true);
    expect(isAdultOnJan1('2008-01-02', 2026)).toBe(true);
    expect(isAdultOnJan1('2008-01-03', 2026)).toBe(false);
  });

  it('18 歳未満は名指しで落とす', () => {
    const r = judge({ adultOnJan1: false });
    expect(r.failures).toEqual(['age']);
    expect(failureMessage('age', { giftYear: 2026, incomeLimit: r.incomeLimit })).toBe('受贈者が2026年1月1日に18歳未満です');
  });
});

describe('eligibility：その他の要件を名指しで返す', () => {
  it('満たさない要件をすべて並べる', () => {
    const r = judge({ lineal: false, floorArea: 300, acquireAndMoveInByMar15: false });
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(['lineal', 'area-large', 'move-in']);
  });

  it('翌年 3 月 15 日までの取得・居住は、取得（引渡し）も含めて書く', () => {
    expect(failureMessage('move-in', { giftYear: 2026, incomeLimit: 0 })).toBe(
      '2027年3月15日までに取得・増改築を済ませ（建売・分譲・中古は引渡し、注文住宅の新築は上棟まで）、住むことができません',
    );
  });

  it('床面積 240㎡超の文言', () => {
    expect(failureMessage('area-large', { giftYear: 2026, incomeLimit: 0 })).toBe('床面積が240㎡を超えています');
  });

  it('耐震の要件は既存住宅だけに効く', () => {
    expect(judge({ houseKind: 'new', quakeOk: false }).ok).toBe(true);
    expect(judge({ houseKind: 'existing', quakeOk: false }).failures).toEqual(['quake']);
  });

  it('過去（2009〜2023年分）に適用を受けた・親族などから取得・国内に住所が無い は名指しで落とす（#311 レビュー）', () => {
    expect(judge({ notUsedBefore: false }).failures).toEqual(['used-before']);
    expect(judge({ notFromRelated: false }).failures).toEqual(['related-party']);
    expect(judge({ domicileInJapan: false }).failures).toEqual(['domicile']);
    const r = judge({ notUsedBefore: false, notFromRelated: false, domicileInJapan: false });
    expect(r.ok).toBe(false);
    expect(r.limit).toBe(0);
    const ctx = { giftYear: 2026, incomeLimit: r.incomeLimit };
    expect(failureMessage('used-before', ctx)).toContain('2009〜2023年分');
    expect(failureMessage('related-party', ctx)).toContain('親族など特別の関係がある人');
    expect(failureMessage('domicile', ctx)).toContain('日本国内に住所がありません');
  });

  it('居住用が 2 分の 1 未満', () => {
    expect(judge({ mostlyResidential: false }).failures).toEqual(['residential']);
  });
});

describe('計算例（仕様書「テスト」）', () => {
  it('1,500 万円・省エネ等住宅・暦年 → 課税対象 390 万円・特例税率 15%−10 万円で 48.5 万円', () => {
    const r = rekinenAfterExclusion(15_000_000, judge({}).limit);
    expect(r.exclusion).toBe(10_000_000);
    expect(r.afterExclusion).toBe(5_000_000);
    expect(r.basicDeduction).toBe(1_100_000);
    expect(r.taxable).toBe(3_900_000);
    expect(r.bracket).toEqual({ upTo: 4_000_000, rate: 0.15, deduction: 100_000 });
    expect(r.tax).toBe(485_000);
    expect(taxAfterExclusion(15_000_000, 10_000_000, 'rekinen')).toBe(485_000);
  });

  it('同じ 1,500 万円を相続時精算課税・初めて → 税額 0・残りの特別控除 2,110 万円', () => {
    const r = settlementAfterExclusion(15_000_000, 10_000_000);
    expect(r.settlement.afterBasic).toBe(3_900_000);
    expect(r.tax).toBe(0);
    expect(r.settlement.specialDeductionLeft).toBe(21_100_000);
  });

  it('前年までに特別控除を 2,400 万円使っていれば、残り 100 万円で (390 − 100) × 20% = 58 万円', () => {
    const r = settlementAfterExclusion(15_000_000, 10_000_000, 24_000_000);
    expect(r.settlement.specialDeductionUsed).toBe(1_000_000);
    expect(r.settlement.taxable).toBe(2_900_000);
    expect(r.tax).toBe(580_000);
    expect(taxAfterExclusion(15_000_000, 10_000_000, 'seisan', 24_000_000)).toBe(580_000);
  });

  it('贈与額が限度額以下なら非課税分は贈与額まで、税額 0', () => {
    const r = rekinenAfterExclusion(8_000_000, 10_000_000);
    expect(r.exclusion).toBe(8_000_000);
    expect(r.tax).toBe(0);
  });

  it('要件を満たさない（限度額 0）・一般税率のときは非課税分なしで一般税率', () => {
    // 500 万円 − 110 万円 = 390 万円 → 一般税率 20%−25 万円 = 53 万円（No.4408）
    expect(rekinenAfterExclusion(5_000_000, 0, { special: false }).tax).toBe(530_000);
    // 特例税率なら 15%−10 万円 = 48.5 万円
    expect(rekinenAfterExclusion(5_000_000, 0).tax).toBe(485_000);
  });
});

describe('適用期間と extension', () => {
  it('2024〜2026 年は期間内（r6）、2023 年以前は対象外', () => {
    expect(periodStatus(2024, 'outline')).toBe('in');
    expect(periodStatus(2026, 'outline')).toBe('in');
    expect(periodStatus(2023, 'outline')).toBe('before');
    expect(periodMessage('in')).toBeNull();
    expect(ruleFor(2026)).toBe('r6');
    expect(failureMessage('period', { giftYear: 2023, incomeLimit: 0 })).toContain('2023年以前');
  });

  it('outline：2027 年の贈与は計算を続け、「大綱どおりに成立した場合」と添える', () => {
    expect(periodStatus(2027, 'outline')).toBe('outline');
    expect(ruleFor(2027, 'outline')).toBe('r9');
    expect(periodMessage('outline')).toBe(
      '令和9年度税制改正大綱（2026年12月18日）どおりに改正法が成立した場合の計算です。改正法の成立は例年3月末ですが、国会の情勢で遅れることもあります。',
    );
    const r = eligibility({ ...base, giftYear: 2027 }, 'outline');
    expect(r.ok).toBe(true);
    expect(r.rule).toBe('r9');
  });

  it('既定（いまの MEASURE）で 2027 年の贈与日が「期間外」にならない（2027-01-01 の事故の回帰）', () => {
    const r = eligibility({ ...base, giftYear: 2027 });
    expect(r.ok).toBe(true);
    expect(r.failures).not.toContain('period');
  });

  it('enacted：2027 年は注記なしで計算する', () => {
    expect(periodStatus(2027, 'enacted')).toBe('enacted');
    expect(periodMessage('enacted')).toBeNull();
    expect(eligibility({ ...base, giftYear: 2027 }, 'enacted').ok).toBe(true);
  });

  it('2028・2029 年は「未対応」で結論を出さない（使える／使えないのどちらも言わない）', () => {
    for (const y of [2028, 2029]) {
      expect(periodStatus(y, 'outline')).toBe('unsupported');
      const r = eligibility({ ...base, giftYear: y }, 'outline');
      expect(r.undetermined).toBe(true);
      expect(r.ok).toBe(false);
      expect(r.limit).toBe(0);
      expect(r.failures).toEqual([]);
    }
    expect(periodMessage('unsupported')).toContain('この計算機は未対応です');
  });

  it('2030 年以後は after-undecided（次の延長は未定）', () => {
    expect(periodStatus(2030)).toBe('after-undecided');
    expect(periodStatus(2030, 'enacted')).toBe('after-undecided');
    expect(periodMessage('after-undecided')).toContain('2029年12月31日までの贈与が対象です。その後の延長は決まっていません');
    const r = eligibility({ ...base, giftYear: 2030 });
    expect(r.failures).toEqual(['period']);
    expect(failureMessage('period', { giftYear: 2030, incomeLimit: 0 })).toBe('2030年の贈与は、非課税の特例の適用期間の外です');
  });

  it('undecided：2027 年は期間外（大綱より前の状態）', () => {
    expect(periodStatus(2027, 'undecided')).toBe('after-undecided');
    expect(ruleFor(2027, 'undecided')).toBeNull();
    expect(periodMessage('after-undecided', 'undecided')).toContain('2026年12月31日までの贈与が対象です');
    expect(eligibility({ ...base, giftYear: 2027 }, 'undecided').failures).toEqual(['period']);
  });

  it('ended：2026 年中の贈与で終了したと出す', () => {
    expect(periodStatus(2027, 'ended')).toBe('after-ended');
    expect(periodMessage('after-ended', 'ended')).toContain('2026年12月31日までの贈与で終了しました');
    expect(eligibility({ ...base, giftYear: 2027 }, 'ended').ok).toBe(false);
  });

  it('延長の予測を書かない', () => {
    for (const s of ['outline', 'unsupported', 'after-undecided', 'after-ended'] as const) {
      expect(periodMessage(s)).not.toMatch(/延長される見通し|延長されるでしょう|終了する見通し/);
    }
  });
});

describe('限度額の表（令和9年度大綱 ②）', () => {
  const lim = (rule: 'r6' | 'r9', specified: boolean, floorArea: number, houseKind: 'new' | 'existing' | 'renovation', quality: boolean) =>
    limitFor({ rule, specified, floorArea, houseKind, quality });

  it('定数', () => {
    expect(LIMITS_R9_SPECIFIED).toEqual({
      new: { energySaving: 15_000_000, other: 7_000_000 },
      existing: { energySaving: 12_000_000, other: 7_000_000 },
      renovation: { energySaving: 12_000_000, other: 7_000_000 },
    });
  });

  it('r9・特定受贈者・50㎡以上：3 区分 × 良質／一般 の 6 通り', () => {
    expect(lim('r9', true, 50, 'new', true)).toBe(15_000_000);
    expect(lim('r9', true, 50, 'new', false)).toBe(7_000_000);
    expect(lim('r9', true, 50, 'existing', true)).toBe(12_000_000);
    expect(lim('r9', true, 50, 'existing', false)).toBe(7_000_000);
    expect(lim('r9', true, 50, 'renovation', true)).toBe(12_000_000);
    expect(lim('r9', true, 50, 'renovation', false)).toBe(7_000_000);
  });

  it('r9・特定受贈者でない：1,000 万／500 万', () => {
    expect(lim('r9', false, 100, 'new', true)).toBe(10_000_000);
    expect(lim('r9', false, 100, 'new', false)).toBe(5_000_000);
  });

  it('r9・特定受贈者だが 45㎡：上乗せなしで 1,000 万／500 万', () => {
    expect(lim('r9', true, 45, 'new', true)).toBe(10_000_000);
    expect(lim('r9', true, 45, 'new', false)).toBe(5_000_000);
    expect(lim('r9', true, 49.99, 'existing', true)).toBe(10_000_000);
  });

  it('r6（2026 年まで）は特定受贈者・区分によらず 1,000 万／500 万', () => {
    for (const k of ['new', 'existing', 'renovation'] as const) {
      expect(lim('r6', true, 100, k, true)).toBe(10_000_000);
      expect(lim('r6', true, 100, k, false)).toBe(5_000_000);
    }
  });
});

describe('eligibility：2026 年の贈与は段階 1 の前後で変わらない（回帰）', () => {
  it('特定受贈者「はい」・増改築等でも 2026 年は 1,000 万／500 万で、上乗せの印も出ない', () => {
    for (const houseKind of ['new', 'existing', 'renovation'] as const) {
      const r = judge({ houseKind, specified: 'yes' });
      expect(r.limit).toBe(10_000_000);
      expect(r.specifiedApplied).toBe(false);
      expect(r.specifiedBonus).toBe(0);
      expect(r.specifiedAreaTooSmall).toBe(false);
      expect(judge({ houseKind, specified: 'yes', energy: 'no' }).limit).toBe(5_000_000);
    }
  });

  it('増改築等は耐震の要件を聞かない（既存住宅だけ）', () => {
    expect(judge({ houseKind: 'renovation', quakeOk: false }).ok).toBe(true);
  });
});

describe('eligibility：2027 年の贈与と特定受贈者', () => {
  const j27 = (patch: Partial<EligibilityInput>) => judge({ giftYear: 2027, ...patch });

  it('「はい」なら上乗せの額、「いいえ」ならこれまでの額', () => {
    expect(j27({ specified: 'yes' }).limit).toBe(15_000_000);
    expect(j27({ specified: 'yes' }).specifiedApplied).toBe(true);
    expect(j27({ specified: 'yes', houseKind: 'renovation' }).limit).toBe(12_000_000);
    expect(j27({ specified: 'yes', houseKind: 'existing', energy: 'no' }).limit).toBe(7_000_000);
    expect(j27({ specified: 'no' }).limit).toBe(10_000_000);
    expect(j27({}).limit).toBe(10_000_000);
  });

  it('「わからない」は上乗せなしで計算し、当たれば増える差額を出す（良質な新築なら +500 万円）', () => {
    const r = j27({ specified: 'unknown' });
    expect(r.limit).toBe(10_000_000);
    expect(r.specifiedBonus).toBe(5_000_000);
    expect(j27({ specified: 'unknown', houseKind: 'existing' }).specifiedBonus).toBe(2_000_000);
    expect(j27({ specified: 'unknown', energy: 'no' }).specifiedBonus).toBe(2_000_000);
    expect(judge({ specified: 'unknown' }).specifiedBonus).toBe(0);
  });

  it('省エネ等住宅「わからない」の差額も表から出す（特定受贈者の新築なら 800 万円）', () => {
    const r = j27({ specified: 'yes', energy: 'unknown' });
    expect(r.limit).toBe(7_000_000);
    expect(r.certificateBonus).toBe(8_000_000);
    expect(j27({ specified: 'yes', energy: 'unknown', houseKind: 'existing' }).certificateBonus).toBe(5_000_000);
    expect(j27({ energy: 'unknown' }).certificateBonus).toBe(5_000_000);
  });

  it('特定受贈者でも 50㎡未満なら上乗せなし、と理由の印を立てる', () => {
    const r = j27({ specified: 'yes', floorArea: 45, income: 5_000_000 });
    expect(r.ok).toBe(true);
    expect(r.limit).toBe(10_000_000);
    expect(r.specifiedApplied).toBe(false);
    expect(r.specifiedAreaTooSmall).toBe(true);
    expect(j27({ specified: 'unknown', floorArea: 45, income: 5_000_000 }).specifiedBonus).toBe(0);
  });

  it('要件を満たさなければ上乗せの差額も出さない', () => {
    const r = j27({ specified: 'unknown', lineal: false });
    expect(r.limit).toBe(0);
    expect(r.specifiedBonus).toBe(0);
  });

  it('大綱の計算例：特定受贈者が良質な新築に 2,000 万円（暦年）→ 非課税 1,500 万・課税価格 390 万で 48.5 万円', () => {
    const limit = j27({ specified: 'yes', amount: 20_000_000 }).limit;
    expect(limit).toBe(15_000_000);
    const r = rekinenAfterExclusion(20_000_000, limit);
    expect(r.exclusion).toBe(15_000_000);
    expect(r.taxable).toBe(3_900_000);
    expect(r.tax).toBe(485_000);
  });
});

describe('deadlines', () => {
  it('2026 年の贈与：取得・居住は 2027-03-15、申告は 2027-02-01〜03-15（月曜なので繰り下げなし）', () => {
    const d = deadlines(2026);
    expect(d.moveIn).toBe('2027-03-15');
    expect(d.filingFrom).toBe('2027-02-01');
    expect(d.filingTo.due).toBe('2027-03-15');
    expect(d.filingTo.shiftedBecause).toBeNull();
  });

  it('2025 年の贈与：申告期限の 2026-03-15 は日曜なので 03-16 に繰り下がる（国税通則法 10 条 2 項）', () => {
    const d = deadlines(2025);
    expect(d.moveIn).toBe('2026-03-15');
    expect(d.filingTo.due).toBe('2026-03-16');
  });
});

describe('画面の文言', () => {
  const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
  const page = read('../app/jutaku-shutoku-shikin/page.tsx');
  const calc = read('../app/jutaku-shutoku-shikin/Calculator.tsx');

  it('70 条の 3：贈与者が 60 歳未満でも相続時精算課税の列を出す旨を脚注に書く（年齢は入力に無い）', () => {
    expect(SETTLEMENT_AGE_NOTE).toContain('60歳未満でも相続時精算課税を選べます');
    expect(SETTLEMENT_AGE_NOTE).toContain('70条の3');
    expect(calc).toContain('SETTLEMENT_AGE_NOTE');
    expect(calc).not.toMatch(/贈与者の年齢/);
  });

  it('相続時精算課税の 20%・撤回不可の注記を出す', () => {
    expect(SETTLEMENT_IRREVOCABLE_NOTE).toContain('一律20%');
    expect(SETTLEMENT_IRREVOCABLE_NOTE).toContain('暦年課税に戻せません');
    expect(calc).toContain('SETTLEMENT_IRREVOCABLE_NOTE');
  });

  it('注文住宅は上棟まで・翌年12月31日までに住まないと修正申告、の注記を出す', () => {
    expect(NEW_BUILD_NOTE).toContain('上棟');
    expect(LATE_MOVE_IN_NOTE).toContain('翌年12月31日');
    expect(LATE_MOVE_IN_NOTE).toContain('修正申告');
    expect(calc).toContain('NEW_BUILD_NOTE');
    expect(calc).toContain('LATE_MOVE_IN_NOTE');
  });

  it('要件の表に、使えない 3 つ（過去の適用・親族などからの取得・国内の住所）を書く', () => {
    expect(page).toContain('2009〜2023年分');
    expect(page).toMatch(/親族など特別の関係がある人/);
    expect(page).toContain('日本国内に住所');
  });

  it('特別控除を初めて使う前提のときの 1 行と、税額 0 でも申告が要る 1 行を出す', () => {
    expect(FIRST_SETTLEMENT_NOTE).toContain('初めて相続時精算課税を使う前提');
    expect(FILING_NOTE).toContain('税額が0円でも');
    expect(calc).toContain('FIRST_SETTLEMENT_NOTE');
    expect(calc).toContain('FILING_NOTE');
  });

  it('タイトル・説明に「延長は未定」「2026年12月31日まで」が残っていない', () => {
    const meta = page.slice(page.indexOf('const title'), page.indexOf('export const metadata'));
    expect(meta).toContain('令和9年度大綱で2029年まで延長へ');
    expect(meta).toContain('改正法が成立すれば');
    expect(meta).not.toMatch(/延長は未定|2026年12月31日まで/);
    expect(page).not.toContain("'2026年12月31日'");
    expect(SETTLEMENT_AGE_NOTE).toContain('2029年12月31日までの贈与（令和9年度大綱どおりに改正法が成立した場合）');
  });

  it('上乗せの質問は日常の言葉の見出しで、はい／いいえ／わからない の 3 択', () => {
    expect(calc).toContain('子育て世帯・若い夫婦世帯の上乗せ（特定受贈者）に当たりますか？');
    expect(calc).toMatch(/\['unknown', 'わからない'\]/);
    expect(calc).toContain("['renovation', '増改築等（リフォーム）']");
  });

  it('どちらの方式が有利かを断定しない・延長を予測しない', () => {
    for (const src of [page, calc]) {
      expect(src).not.toMatch(/が有利です|がお得です|必ず|確実に|すべき|延長される見通し/);
    }
  });

  it('出典に No.4508・No.4408・No.4103・措法 70 条の 2 がある', () => {
    expect(page).toContain('taxanswer/sozoku/4508.htm');
    expect(page).toContain('taxanswer/zoyo/4408.htm');
    expect(page).toContain('taxanswer/sozoku/4103.htm');
    expect(page).toContain('70条の2');
  });

  it('税率表を二重に持たない（zoyozei-keisan から import する）', () => {
    const lib = read('../lib/jutaku-shutoku-shikin.ts');
    expect(lib).toContain("from '@/lib/zoyozei-keisan'");
    expect(lib).not.toMatch(/rate:\s*0\.\d+,\s*deduction/);
  });
});
