import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INPUT,
  KINTOWARI,
  MAX_YEN,
  NENDOS,
  R8_SELECTABLE_UNTIL,
  buildQuery,
  calcJuminzei,
  classifyChild,
  compareNendo,
  futsuSplit,
  parseQuery,
  tokuchoSplit,
  type JuminzeiInput,
} from '@/lib/juminzei-keisan';
import { calcResidentTax, TAX_RULES_R8 } from '@/lib/hatarakizon';
import { TAX_RULES_R7 } from '@/lib/tedori-keisan';
import { incomeYearOfNendo, judge, nendoOfIncomeYear } from '@/lib/juminzei-hikazei';
import { specialRelativeDeductionResident, spouseSpecialDeductionResident } from '@/lib/furusato-nozei';

/**
 * 仕様: docs/features/juminzei-keisan.md
 *
 * 条文は e-Gov 法令API（地方税法 325AC0000000226 の現行版。2026-12-18 取得）で確認：
 * - 314条の2（人的控除。配偶者特別控除は 1項10号の2、特定親族特別控除は 1項12号、基礎控除は 2項）
 * - 314条の3（税率）・314条の6（調整控除。市町村 3%／指定都市 4%）・314条の7（寄附金税額控除）
 * - 321条の5（特別徴収の月割り）
 */

const base = (patch: Partial<JuminzeiInput>): JuminzeiInput => ({ ...DEFAULT_INPUT, ...patch });

describe('自治体の計算例と一致する', () => {
  // 港区「特別区民税・都民税の計算」令和8年度の例（標準税率 6%・4%、均等割の上乗せなし）
  // https://www.city.minato.tokyo.jp/kazei/keisan.html
  it('港区：給与652.1万円・配偶者（パート90万円）・21歳と17歳と10歳の子・旧生命保険 → 255,800円', () => {
    const r = calcJuminzei(
      base({
        nendo: 'R8',
        salary: 6_521_000,
        socialInsurance: 632_000,
        lifeIppanOld: 135_000,
        lifeNenkinOld: 120_000,
        spouse: 'general',
        spouseSalary: 900_000,
        dependentsGeneral: 1,
        childrenUnder16: 1,
        children1922: [0],
      }),
    );
    expect(r.income.total).toBe(4_776_000);
    expect(r.deductionTotal).toBe(2_242_000);
    expect(r.taxable).toBe(2_534_000);
    expect([r.city.gross, r.pref.gross]).toEqual([152_040, 101_360]);
    expect([r.city.adjustment, r.pref.adjustment]).toEqual([1_500, 1_000]);
    expect([r.city.levy, r.pref.levy]).toEqual([150_500, 100_300]);
    expect(r.annual).toBe(255_800);
  });

  // 長野市「個人市民税・県民税の計算例」令和8年度（6%・4%。長野県の森林づくり県民税 500円が均等割に上乗せ）
  // https://www.city.nagano.nagano.jp/n062000/contents/p000368.html
  it('長野市：給与400万円・配偶者・16歳と13歳の子・旧生命保険12万円 → 111,500円', () => {
    const r = calcJuminzei(
      base({
        nendo: 'R8',
        salary: 4_000_000,
        socialInsurance: 500_000,
        lifeIppanOld: 120_000,
        spouse: 'general',
        dependentsGeneral: 1,
        childrenUnder16: 1,
        kintowariExtra: 500,
      }),
    );
    expect(r.income.total).toBe(2_760_000);
    expect(r.deductionTotal).toBe(1_625_000);
    expect(r.taxable).toBe(1_135_000);
    expect(r.humanDiff).toBe(150_000);
    expect([r.city.gross, r.pref.gross]).toEqual([68_100, 45_400]);
    expect([r.city.adjustment, r.pref.adjustment]).toEqual([4_500, 3_000]);
    expect([r.city.levy, r.pref.levy]).toEqual([63_600, 42_400]);
    expect(r.annual).toBe(111_500);
  });

  // 長崎市「個人市・県民税の計算例」（6%・4%）。均等割は令和5年度までの額（3,500円・2,000円）で載っているので、
  // **所得割だけ**を期待値にする。所得の帯は令和8年度と同じ（給与所得 4,769,600円）
  // https://www.city.nagasaki.lg.jp/uploaded/attachment/26702.pdf
  it('長崎市：給与651.2万円・配偶者・18歳と9歳の子・旧生命保険・介護医療・地震保険 → 所得割 302,500円', () => {
    const r = calcJuminzei(
      base({
        nendo: 'R8',
        salary: 6_512_254,
        socialInsurance: 564_386,
        lifeIppanOld: 120_000,
        lifeKaigo: 60_000,
        earthquake: 4_000,
        spouse: 'general',
        dependentsGeneral: 1,
        childrenUnder16: 1,
      }),
    );
    expect(r.income.total).toBe(4_769_600);
    expect(r.deductionTotal).toBe(1_719_386);
    expect(r.taxable).toBe(3_050_000);
    expect([r.city.gross, r.pref.gross]).toEqual([183_000, 122_000]);
    expect([r.city.adjustment, r.pref.adjustment]).toEqual([1_500, 1_000]);
    expect(r.shotokuwari).toBe(302_500);
  });

  // 指定都市（8%・2%。調整控除は 4%・1%）。広島市「個人市民税・県民税の計算例（給与所得者の場合）」
  // 広島県は県民税の均等割が 1,500円（超過課税 500円）
  // https://www.city.hiroshima.lg.jp/living/zei/1006016/1025578/1025579/1019104.html
  it('広島市（指定都市）：給与500万円・配偶者・17歳と13歳の子・旧生命保険10万円・地震保険2万円 → 192,500円', () => {
    const r = calcJuminzei(
      base({
        nendo: 'R8',
        salary: 5_000_000,
        socialInsurance: 480_000,
        lifeIppanOld: 100_000,
        earthquake: 20_000,
        spouse: 'general',
        dependentsGeneral: 1,
        childrenUnder16: 1,
        seirei: true,
        kintowariExtra: 500,
      }),
    );
    expect(r.taxable).toBe(1_945_000);
    expect([r.city.gross, r.pref.gross]).toEqual([155_600, 38_900]);
    expect([r.city.adjustment, r.pref.adjustment]).toEqual([6_000, 1_500]);
    expect([r.city.levy, r.pref.levy]).toEqual([149_600, 37_400]);
    expect(r.annual).toBe(192_500);
  });

  // 仙台市「税額の計算例（夫婦・こども3人の場合）」（指定都市。宮城県の均等割は 2,200円＝超過課税 1,200円）
  // https://www.city.sendai.jp/shiminze-kikaku/kurashi/tetsuzuki/zekin/kojin/documents/zei_keisanrei.pdf
  it('仙台市（指定都市）：給与500万円・配偶者・20歳と17歳と14歳の子 → 141,700円', () => {
    const r = calcJuminzei(
      base({
        nendo: 'R8',
        salary: 5_000_000,
        socialInsurance: 500_000,
        spouse: 'general',
        dependentsGeneral: 1,
        childrenUnder16: 1,
        children1922: [0],
        seirei: true,
        kintowariExtra: 1_200,
      }),
    );
    expect(r.deductionTotal).toBe(2_040_000);
    expect(r.taxable).toBe(1_520_000);
    expect([r.city.gross, r.pref.gross]).toEqual([121_600, 30_400]);
    expect([r.city.adjustment, r.pref.adjustment]).toEqual([13_200, 3_300]);
    expect(r.shotokuwari).toBe(135_500);
    expect(r.annual).toBe(141_700);
  });
});

describe('hatarakizon.ts（手取り計算機の住民税）との突き合わせ', () => {
  // 単身・給与のみ・社会保険料のみ。hatarakizon は給与所得を式で出す（別表第五の4,000円刻みを使わない）ので、
  // 4,000円の倍数の年収で比べる。所得割の端数処理（市町村分・道府県分を別々に100円未満切り捨て）は
  // hatarakizon も同じにした（#638 レビュー後の修正）ので、ぴったり一致する
  const grosses = Array.from({ length: 70 }, (_, i) => 1_300_000 + i * 100_000);
  it.each([
    ['R9', TAX_RULES_R8],
    ['R8', TAX_RULES_R7],
  ] as const)('%s 年度', (nendo, rules) => {
    for (const gross of grosses) {
      const si = Math.round(gross * 0.15);
      const ours = calcJuminzei(base({ nendo, salary: gross, socialInsurance: si })).annual;
      const theirs = calcResidentTax(gross, si, rules);
      expect(theirs, `年収 ${gross}`).toBe(ours);
    }
  });
  it('年収300万・400万・500万円ではぴったり一致する', () => {
    for (const gross of [3_000_000, 4_000_000, 5_000_000]) {
      const si = gross * 0.15;
      expect(calcJuminzei(base({ nendo: 'R9', salary: gross, socialInsurance: si })).annual).toBe(
        calcResidentTax(gross, si, TAX_RULES_R8),
      );
    }
  });
});

describe('特定親族特別控除（19〜22歳の子の給与収入で切り替わる）', () => {
  it('令和9年度：136万円までは特定扶養、136.4万円で特定親族特別控除（住民税45万円・所得税63万円）', () => {
    expect(classifyChild(1_360_000, 'R9')).toMatchObject({ kind: 'specific', resident: 450_000, incomeTax: 630_000 });
    expect(classifyChild(1_364_000, 'R9')).toMatchObject({ kind: 'specialRelative', resident: 450_000, incomeTax: 630_000 });
  });
  it('合計所得95万円を超えると段階的に下がる（境目2点目）', () => {
    // 給与169万円 → 合計所得95万円（45万円）、169.4万円 → 95.4万円（41万円）
    expect(classifyChild(1_690_000, 'R9').resident).toBe(450_000);
    expect(classifyChild(1_694_000, 'R9').resident).toBe(410_000);
  });
  it('令和8年度は123万円・188万円が境目、令和9年度は136万円・197万円', () => {
    expect(classifyChild(1_230_000, 'R8').kind).toBe('specific');
    expect(classifyChild(1_234_000, 'R8').kind).toBe('specialRelative');
    expect(classifyChild(1_880_000, 'R8').kind).toBe('specialRelative');
    expect(classifyChild(1_884_000, 'R8').kind).toBe('none');
    expect(classifyChild(1_970_000, 'R9').kind).toBe('specialRelative');
    expect(classifyChild(1_974_000, 'R9').kind).toBe('none');
  });
  it('住民税の表（地方税法 314条の2 第1項12号）', () => {
    const lower = 620_000;
    expect(specialRelativeDeductionResident(620_000, lower)).toBe(0);
    expect(specialRelativeDeductionResident(950_000, lower)).toBe(450_000);
    expect(specialRelativeDeductionResident(1_000_000, lower)).toBe(410_000);
    expect(specialRelativeDeductionResident(1_050_000, lower)).toBe(310_000);
    expect(specialRelativeDeductionResident(1_100_000, lower)).toBe(210_000);
    expect(specialRelativeDeductionResident(1_150_000, lower)).toBe(110_000);
    expect(specialRelativeDeductionResident(1_200_000, lower)).toBe(60_000);
    expect(specialRelativeDeductionResident(1_230_000, lower)).toBe(30_000);
    expect(specialRelativeDeductionResident(1_230_001, lower)).toBe(0);
  });
  it('人的控除の差は無い（調整控除に効かない）', () => {
    const a = calcJuminzei(base({ salary: 3_000_000, socialInsurance: 450_000, children1922: [1_500_000] }));
    expect(a.humanDiff).toBe(50_000);
  });
});

describe('住民税の配偶者特別控除（314条の2 第1項10号の2）', () => {
  it('配偶者の合計所得ごとの額', () => {
    expect(spouseSpecialDeductionResident(1_000_000, 5_000_000)).toBe(330_000);
    expect(spouseSpecialDeductionResident(1_050_000, 5_000_000)).toBe(310_000);
    expect(spouseSpecialDeductionResident(1_100_000, 5_000_000)).toBe(260_000);
    expect(spouseSpecialDeductionResident(1_250_000, 5_000_000)).toBe(110_000);
    expect(spouseSpecialDeductionResident(1_300_000, 5_000_000)).toBe(60_000);
    expect(spouseSpecialDeductionResident(1_330_000, 5_000_000)).toBe(30_000);
    expect(spouseSpecialDeductionResident(1_330_001, 5_000_000)).toBe(0);
  });
  it('本人の所得 900万円超は 2/3・950万円超は 1/3（1万円未満切り上げ）', () => {
    expect(spouseSpecialDeductionResident(900_000, 9_200_000)).toBe(220_000);
    expect(spouseSpecialDeductionResident(900_000, 9_800_000)).toBe(110_000);
    expect(spouseSpecialDeductionResident(900_000, 10_000_001)).toBe(0);
  });
});

describe('非課税の境目（juminzei-hikazei と一致）', () => {
  it('令和9年度・単身：給与119万円は非課税、120万円は均等割と所得割がかかる', () => {
    const a = calcJuminzei(base({ salary: 1_190_000, socialInsurance: 0 }));
    expect(a.status).toBe('none');
    expect(a.annual).toBe(0);
    const b = calcJuminzei(base({ salary: 1_200_000, socialInsurance: 0 }));
    expect(b.status).toBe('taxed');
    expect(b.shotokuwari).toBeGreaterThan(0);
    expect(b.kintowari.total).toBe(KINTOWARI.city + KINTOWARI.pref + KINTOWARI.forest);
    for (const salary of [1_190_000, 1_200_000]) {
      const j = judge({ nendo: 'R9', kyuchi: 1, salary, pension: 0, over65: false, dependents: 0, special: false });
      expect(calcJuminzei(base({ salary, socialInsurance: 0 })).status).toBe(j.status);
    }
  });
  it('均等割の上乗せは課税のときだけ足す', () => {
    expect(calcJuminzei(base({ salary: 1_000_000, kintowariExtra: 500 })).annual).toBe(0);
    expect(calcJuminzei(base({ salary: 3_000_000, kintowariExtra: 500 })).kintowari.extra).toBe(500);
  });
});

describe('所得税0円・住民税ありの帯', () => {
  it('給与150万円・単身：所得税は0円、住民税は所得割＋均等割', () => {
    const r = calcJuminzei(base({ salary: 1_500_000 }));
    expect(r.incomeTax.amount).toBe(0);
    expect(r.shotokuwari).toBeGreaterThan(0);
    expect(r.kintowari.total).toBe(5_000);
    expect(r.incomeTaxZeroBand).toBe(true);
    expect(r.incomeTax.basicDeduction).toBe(1_040_000);
  });
});

describe('調整控除', () => {
  it('課税標準額200万円以下：人的控除の差（配偶者5万・扶養5万・基礎5万）と課税標準額の小さいほう', () => {
    const r = calcJuminzei(
      base({ salary: 4_000_000, socialInsurance: 600_000, spouse: 'general', dependentsGeneral: 1 }),
    );
    expect(r.taxable).toBeLessThanOrEqual(2_000_000);
    expect(r.humanDiff).toBe(150_000);
    expect(r.adjustment).toBe(150_000 * 0.05);
  });
  it('200万円超：差 −（課税標準額 − 200万円）、下限は5万円 × 5% = 2,500円', () => {
    const r = calcJuminzei(base({ salary: 8_000_000, socialInsurance: 1_200_000 }));
    expect(r.taxable).toBeGreaterThan(2_000_000);
    expect(r.adjustment).toBe(2_500);
  });
  it('特定扶養・老人扶養・同居老親・障害者の差', () => {
    const r = calcJuminzei(
      base({
        salary: 3_000_000,
        socialInsurance: 450_000,
        children1922: [0],
        dependentsElderly: 1,
        dependentsDokyoRoshin: 1,
        familyDisabledSpecialCohabiting: 1,
      }),
    );
    // 基礎5万 + 特定18万 + 老人10万 + 同居老親13万 + 同居特別障害者22万
    expect(r.humanDiff).toBe(680_000);
  });
});

describe('ふるさと納税', () => {
  const input = base({ salary: 5_000_000, socialInsurance: 750_000 });
  it('特例分は所得割（調整控除後）の20%で頭打ちになる', () => {
    const small = calcJuminzei({ ...input, donation: 30_000 });
    expect(small.donation.specialCapped).toBe(false);
    const big = calcJuminzei({ ...input, donation: 500_000 });
    expect(big.donation.specialCapped).toBe(true);
    const cap = Math.floor((big.city.gross - big.city.adjustment) * 0.2) + Math.floor((big.pref.gross - big.pref.adjustment) * 0.2);
    expect(big.donation.special).toBe(cap);
    // 境目：頭打ちになる最小の寄附額を探し、その1,000円手前は頭打ちでない
    let d = 30_000;
    while (!calcJuminzei({ ...input, donation: d }).donation.specialCapped) d += 1_000;
    expect(calcJuminzei({ ...input, donation: d - 1_000 }).donation.specialCapped).toBe(false);
    expect(d).toBeGreaterThan(50_000);
    expect(d).toBeLessThan(100_000);
  });
  it('ワンストップ特例：同じ寄附額で、確定申告より住民税が申告特例控除の分だけ少ない', () => {
    const one = calcJuminzei({ ...input, donation: 50_000, onestop: true });
    const shinkoku = calcJuminzei({ ...input, donation: 50_000, onestop: false });
    expect(one.donation.onestop).toBeGreaterThan(0);
    expect(shinkoku.donation.onestop).toBe(0);
    // 市町村分・道府県分それぞれ100円未満を切り捨てるので、最大200円弱ずれる
    expect(Math.abs(shinkoku.annual - one.annual - one.donation.onestop)).toBeLessThan(200);
    // 確定申告なら所得税が寄附金控除で下がる
    expect(shinkoku.incomeTax.amount).toBeLessThan(one.incomeTax.amount);
  });
});

describe('住宅ローン控除（所得税で引ききれない分）', () => {
  it('課税総所得金額等の5%・上限97,500円まで住民税から引く', () => {
    const r = calcJuminzei(base({ salary: 6_000_000, housingLoanRemaining: 200_000 }));
    expect(r.housingLoan.cap).toBe(Math.min(97_500, Math.floor(r.incomeTax.taxable * 0.05)));
    expect(r.housingLoan.applied).toBe(r.housingLoan.cap);
    const none = calcJuminzei(base({ salary: 6_000_000 }));
    expect(none.annual - r.annual).toBeGreaterThan(r.housingLoan.applied - 200);
  });
});

describe('年度の切り替え', () => {
  it('給与所得控除が変わり、住民税の基礎控除（43万円）は変わらない', () => {
    const c = compareNendo(base({ nendo: 'R9', salary: 1_800_000, socialInsurance: 270_000 }));
    expect(c.other.nendo).toBe('R8');
    expect(c.current.income.kyuyoRaw).toBe(1_060_000);
    expect(c.other.income.kyuyoRaw).toBe(1_150_000);
    const basic = (r: typeof c.current) => r.deductions.find((d) => d.key === 'basic')?.resident;
    expect(basic(c.current)).toBe(430_000);
    expect(basic(c.other)).toBe(430_000);
    expect(c.diff).toBeLessThan(0);
    expect(c.reasons[0]).toContain('給与所得控除の最低保障');
  });
  it('配偶者の所得要件 58万円 → 62万円（給与130万円の配偶者は令和8年度は配偶者特別控除、令和9年度は配偶者控除）', () => {
    const c = compareNendo(base({ nendo: 'R9', salary: 5_000_000, spouse: 'general', spouseSalary: 1_300_000 }));
    expect(c.current.deductions.some((d) => d.key === 'spouse')).toBe(true);
    expect(c.other.deductions.some((d) => d.key === 'spouseSpecial')).toBe(true);
    expect(c.reasons.join()).toContain('所得要件');
  });
  it('年度 ⇔ 所得の年の変換は juminzei-hikazei の1か所', () => {
    expect(incomeYearOfNendo('R9')).toBe(2026);
    expect(incomeYearOfNendo('R8')).toBe(2025);
    expect(nendoOfIncomeYear(2026)).toBe('R9');
    expect(nendoOfIncomeYear(2027)).toBeNull();
  });
  it(`令和8年度は ${R8_SELECTABLE_UNTIL} を過ぎたら選択肢から下ろす（過ぎたら落ちる）`, () => {
    const today = new Date().toISOString().slice(0, 10);
    if (today > R8_SELECTABLE_UNTIL) expect(NENDOS).not.toContain('R8');
  });
});

describe('端数', () => {
  it('市町村分・道府県分を別々に100円未満切り捨て（10%を一度に掛けた額と最大200円弱ずれる）', () => {
    let found = false;
    for (let s = 2_000_000; s < 6_000_000; s += 4_000) {
      const r = calcJuminzei(base({ salary: s, socialInsurance: 300_000 }));
      expect(r.city.levy % 100).toBe(0);
      expect(r.pref.levy % 100).toBe(0);
      const d = r.shotokuwariOneShot - r.shotokuwari;
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThan(200);
      if (d > 0) found = true;
    }
    expect(found).toBe(true);
  });
});

describe('月割り', () => {
  it('特別徴収：年額100,000円 → 7月〜翌5月は8,300円 × 11、6月は8,700円', () => {
    expect(tokuchoSplit(100_000)).toEqual({ june: 8_700, monthly: 8_300 });
    const { june, monthly } = tokuchoSplit(141_700);
    expect(june + monthly * 11).toBe(141_700);
  });
  it('普通徴収の目安：第2〜4期は千円未満切り捨ての同額、端数は第1期', () => {
    expect(futsuSplit(100_000)).toEqual({ first: 25_000, rest: 25_000 });
    expect(futsuSplit(101_500)).toEqual({ first: 26_500, rest: 25_000 });
  });
});

describe('寡婦・ひとり親・勤労学生の所得要件（#638 レビュー）', () => {
  it('合計所得500万円を超えると寡婦控除・ひとり親控除は入らない', () => {
    const ok = calcJuminzei(base({ salary: 6_000_000, hitorioya: 'hitorioyaMother' }));
    expect(ok.income.total).toBeLessThanOrEqual(5_000_000);
    expect(ok.deductions.some((d) => d.key === 'hitorioya')).toBe(true);
    const ng = calcJuminzei(base({ salary: 7_500_000, hitorioya: 'hitorioyaMother' }));
    expect(ng.income.total).toBeGreaterThan(5_000_000);
    expect(ng.deductions.some((d) => d.key === 'hitorioya')).toBe(false);
    expect(ng.ineligible).toContain('hitorioya');
    expect(ng.annual).toBe(calcJuminzei(base({ salary: 7_500_000 })).annual);
  });
  it('勤労学生は合計所得85万円以下・勤労による所得以外10万円以下のときだけ', () => {
    // 令和9年度：給与159万円 → 合計所得85万円
    const ok = calcJuminzei(base({ salary: 1_590_000, student: true }));
    expect(ok.income.total).toBe(850_000);
    expect(ok.deductions.some((d) => d.key === 'student')).toBe(true);
    const over = calcJuminzei(base({ salary: 1_600_000, student: true }));
    expect(over.deductions.some((d) => d.key === 'student')).toBe(false);
    expect(over.ineligible).toContain('student');
    const side = calcJuminzei(base({ salary: 1_200_000, otherIncome: 150_000, student: true }));
    expect(side.ineligible).toContain('student');
  });
});

describe('入力の丸めと URL のクエリ', () => {
  it('負数・NaN・上限超えを丸める', () => {
    const r = calcJuminzei(base({ salary: Number.NaN, pension: -5, otherIncome: 1e12 }));
    expect(r.income.kyuyo).toBe(0);
    expect(r.income.nenkin).toBe(0);
    expect(r.income.other).toBe(MAX_YEN);
  });
  it('数値以外は捨てる', () => {
    expect(parseQuery('?nendo=R8&salary=1500000&pension=abc&over65=1')).toEqual({
      nendo: 'R8',
      salary: 1_500_000,
      over65: true,
    });
    expect(parseQuery('?nendo=R7&salary=-1&pension=1e20&over65=x')).toEqual({});
    expect(parseQuery('?salary=<script>')).toEqual({});
  });
  it('buildQuery と parseQuery は往復する', () => {
    const q = { nendo: 'R9' as const, salary: 1_300_000, pension: 0, over65: false };
    expect(parseQuery(buildQuery(q))).toEqual(q);
  });
  it('副業の所得も非課税の判定に入る（給与だけなら非課税でも、所得を足すと課税）', () => {
    expect(calcJuminzei(base({ salary: 1_100_000 })).status).toBe('none');
    expect(calcJuminzei(base({ salary: 1_100_000, otherIncome: 200_000 })).status).toBe('taxed');
  });
});
