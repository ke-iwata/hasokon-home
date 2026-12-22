import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_INPUT,
  MAX_YEN,
  calcShotokuzei,
  deductionEffects,
  donationDeduction,
  netPayment,
  parseYenInput,
  type AoiroKind,
  type ShotokuzeiInput,
} from '@/lib/shotokuzei-keisan';
import { calcIryohiKojo } from '@/lib/iryohi-kojo';
import { RULES_R8, calcYearTax, type NenmatsuInput } from '@/lib/nenmatsu-chosei';
import { incomeTaxAmount } from '@/lib/furusato-nozei';
import { shotokuChoseiKojo } from '@/lib/juminzei-hikazei';
import { publicPensionDeduction } from '@/lib/nenkin-kojo';

/**
 * 確定申告の所得税 計算機（令和8年分）のテスト。
 *
 * 仕様: docs/features/kakutei-shinkoku-shotokuzei-keisan.md の「受け入れ条件・テスト」1〜9
 *
 * 期待値は条文（所得税法 別表第五・89条、措置法41条の3の11、国税通則法118条・119条、
 * 復興財源確保法13条）に沿って手で計算した値。**公開する前に、国税庁の確定申告書等作成コーナーに
 * 同じ値を入れて突き合わせる**（仕様書の「実装の記録」に結果を書く）。
 */

const input = (over: Partial<ShotokuzeiInput> = {}): ShotokuzeiInput => ({ ...EMPTY_INPUT, ...over });

/** 給与500万円・社会保険料75万円の会社員（年末調整済み） */
const SALARY_500: Partial<ShotokuzeiInput> = {
  salary: 5_000_000,
  salarySocialInsurance: 750_000,
};

function nenmatsuInput(income: number, socialInsurance: number): NenmatsuInput {
  return {
    income,
    withheld: null,
    socialInsurance,
    kaigo: false,
    spouse: 'none',
    spouseIncome: 0,
    dependentsGeneral: 0,
    dependentsSpecific: 0,
    dependentsElderly: 0,
    specialRelativeIncomes: [],
    lifeInsurance: 0,
    earthquakeInsurance: 0,
    smallEnterpriseMutualAid: 0,
    housingLoanCredit: 0,
    housingLoanTier: 'rate5',
  };
}

describe('1. 給与のみ（年末調整済み）＋医療費控除', () => {
  // 年末調整の年税額（100円未満切り捨て）がそのまま源泉徴収税額になっている人
  const yearTax = calcYearTax(nenmatsuInput(5_000_000, 750_000), RULES_R8, 750_000).yearTax;

  it('医療費控除が無ければ、年末調整のとおりで還付も納付もほぼ0（差は100円未満）', () => {
    const r = calcShotokuzei(input({ ...SALARY_500, salaryWithheld: yearTax }));
    // 給与所得 356万 − （社保75万 + 基礎104万）＝ 177万 → 税額 88,500 → ×2.1% = 1,858 → 90,358
    expect(r.salaryIncome).toBe(3_560_000);
    expect(r.basicDeduction).toBe(1_040_000);
    expect(r.taxableIncome).toBe(1_770_000);
    expect(r.calculatedTax).toBe(88_500);
    expect(r.reconstructionTax).toBe(1_858);
    expect(r.totalTax).toBe(90_358);
    // 年末調整は年税額を100円未満で切り捨てるので 90,300。確定申告は1円単位なので 58円の納付が出るが、
    // 申告納税額の100円未満切り捨てで0になる
    expect(yearTax).toBe(90_300);
    expect(r.filingTax).toBe(0);
    expect(r.pay).toBe(0);
    expect(r.refund).toBe(0);
  });

  it('医療費30万円 → 還付 10,152円。iryohi-kojo の還付額との差は100円未満', () => {
    const r = calcShotokuzei(input({ ...SALARY_500, salaryWithheld: yearTax, medicalExpenses: 300_000 }));
    // 足切り10万 → 控除20万 → 課税所得157万 → 78,500 + 1,648 = 80,148 → 90,300 − 80,148
    expect(r.medicalDeduction).toBe(200_000);
    expect(r.taxableIncome).toBe(1_570_000);
    expect(r.totalTax).toBe(80_148);
    expect(r.refund).toBe(10_152);

    const iryohi = calcIryohiKojo({
      income: 5_000_000,
      socialInsurance: 750_000,
      kaigo: false,
      medicalExpenses: 300_000,
      compensation: 0,
      otcExpenses: 0,
      healthCheck: false,
    });
    expect(Math.abs(r.refund - iryohi.medical.incomeTaxRefund)).toBeLessThan(100);
  });
});

describe('2. 給与＋雑所得30万円（報酬の源泉 10.21% あり）', () => {
  it('源泉と予定納税を引いて、還付の向きと額が出る', () => {
    const r = calcShotokuzei(
      input({
        ...SALARY_500,
        salaryWithheld: 90_300,
        zatsuGyomuRevenue: 400_000,
        zatsuGyomuExpenses: 100_000,
        zatsuWithheld: 40_840,
      }),
    );
    // 合計所得 356万 + 30万 = 386万 → 課税所得 207万 → 109,500 + 2,299 = 111,799
    expect(r.gyomuIncome).toBe(300_000);
    expect(r.totalIncome).toBe(3_860_000);
    expect(r.taxableIncome).toBe(2_070_000);
    expect(r.calculatedTax).toBe(109_500);
    expect(r.totalTax).toBe(111_799);
    expect(r.withheld).toBe(131_140);
    expect(r.refund).toBe(19_341);
    expect(r.pay).toBe(0);
  });

  it('源泉が無ければ納付になり、100円未満を切り捨てる', () => {
    const r = calcShotokuzei(
      input({ ...SALARY_500, salaryWithheld: 90_300, zatsuGyomuRevenue: 300_000 }),
    );
    // 111,799 − 90,300 = 21,499 → 21,400
    expect(r.filingTax).toBe(21_400);
    expect(r.pay).toBe(21_400);
  });

  it('雑所得の赤字はほかの所得と通算しない', () => {
    const r = calcShotokuzei(input({ ...SALARY_500, zatsuGyomuRevenue: 100_000, zatsuGyomuExpenses: 500_000 }));
    expect(r.zatsuIncome).toBe(0);
    expect(r.totalIncome).toBe(3_560_000);
  });
});

describe('3. ふるさと納税（寄附金控除）の 40% 上限', () => {
  // 給与300万円 → 給与所得 202万円 → 40% は 808,000円
  const base = { salary: 3_000_000 };

  it('寄附額 − 2,000円', () => {
    expect(calcShotokuzei(input({ ...base, donation: 60_000 })).donationDeduction).toBe(58_000);
  });

  it('総所得金額等の40%で止まる境界', () => {
    expect(calcShotokuzei(input(base)).totalIncome).toBe(2_020_000);
    expect(calcShotokuzei(input({ ...base, donation: 807_999 })).donationDeduction).toBe(805_999);
    expect(calcShotokuzei(input({ ...base, donation: 808_000 })).donationDeduction).toBe(806_000);
    expect(calcShotokuzei(input({ ...base, donation: 808_001 })).donationDeduction).toBe(806_000);
    expect(calcShotokuzei(input({ ...base, donation: 5_000_000 })).donationDeduction).toBe(806_000);
  });

  it('2,000円以下は0', () => {
    expect(donationDeduction(2_000, 5_000_000)).toBe(0);
    expect(donationDeduction(1_000, 5_000_000)).toBe(0);
  });
});

describe('4. 公的年金（65歳以上）＋給与', () => {
  it('所得金額調整控除（第2項）が shotokuChoseiKojo() の値で掛かる', () => {
    const r = calcShotokuzei(input({ salary: 1_000_000, pension: 2_000_000, pensionOver65: true }));
    // 給与所得 26万・年金 200万 − 110万 = 90万 → 調整控除 10万
    expect(r.salaryIncomeBeforeAdjustment).toBe(260_000);
    expect(r.pensionIncome).toBe(900_000);
    expect(r.adjustmentPension).toBe(shotokuChoseiKojo(260_000, 900_000));
    expect(r.adjustmentPension).toBe(100_000);
    expect(r.salaryIncome).toBe(160_000);
    expect(r.totalIncome).toBe(1_060_000);
  });

  it('令和9年分からの「給与＋年金の控除 280万円上限」は掛からない', () => {
    // 給与800万（控除190万）＋ 年金300万（65歳以上・控除110万）＝ 300万 ＞ 280万
    const r = calcShotokuzei(input({ salary: 8_000_000, pension: 3_000_000, pensionOver65: true }));
    const salaryIncome = RULES_R8.salaryIncome(8_000_000);
    expect(r.pensionDeduction).toBe(publicPensionDeduction(true, 3_000_000, salaryIncome));
    expect(r.pensionDeduction).toBe(1_100_000);
    expect(r.salaryIncome).toBe(salaryIncome - 100_000);
    expect(r.totalIncome).toBe(salaryIncome - 100_000 + 1_900_000);
  });

  it('第1項（源泉徴収票の所得金額調整控除額）を引いてから第2項を計算する', () => {
    const r = calcShotokuzei(input({ salary: 10_000_000, adjustmentKodomo: 150_000, pension: 1_000_000 }));
    expect(r.adjustmentKodomo).toBe(150_000);
    expect(r.salaryIncome).toBe(RULES_R8.salaryIncome(10_000_000) - 150_000 - r.adjustmentPension);
  });
});

describe('5. 事業所得（青色）＋給与', () => {
  const kinds: AoiroKind[] = ['etax', 'paper', 'basic', 'none'];
  it.each(kinds)('青色申告特別控除（%s）は事業所得の額で頭打ち', (aoiro) => {
    const r = calcShotokuzei(
      input({ ...SALARY_500, businessRevenue: 1_000_000, businessExpenses: 600_000, aoiro }),
    );
    const amount = { etax: 650_000, paper: 550_000, basic: 100_000, none: 0 }[aoiro];
    expect(r.aoiroDeduction).toBe(Math.min(amount, 400_000));
    expect(r.businessIncome).toBe(400_000 - Math.min(amount, 400_000));
  });

  it('事業の赤字では青色の控除は0、赤字は給与と通算する', () => {
    const r = calcShotokuzei(input({ ...SALARY_500, businessRevenue: 100_000, businessExpenses: 300_000, aoiro: 'etax' }));
    expect(r.aoiroDeduction).toBe(0);
    expect(r.businessIncome).toBe(-200_000);
    expect(r.totalIncome).toBe(3_360_000);
  });
});

describe('6. 3つの丸め', () => {
  // 事業所得だけ（給与の表を通さない）。基礎控除104万円
  const biz = (income: number, over: Partial<ShotokuzeiInput> = {}) =>
    calcShotokuzei(input({ businessRevenue: income, ...over }));

  it('課税所得は1,000円未満を切り捨てる', () => {
    expect(biz(2_000_999).taxableIncome).toBe(960_000);
    expect(biz(2_001_000).taxableIncome).toBe(961_000);
  });

  it('納付は100円未満を切り捨てる', () => {
    // 960,000 × 5% = 48,000 → 復興 1,008 → 49,008
    const r = biz(2_000_999);
    expect(r.totalTax).toBe(49_008);
    expect(r.pay).toBe(49_000);
  });

  it('還付は1円単位（切り捨てない）', () => {
    const r = biz(2_000_999, { zatsuWithheld: 50_000 });
    expect(r.refund).toBe(992);
    expect(r.pay).toBe(0);
  });

  it('予定納税を引いた残りで納付・還付が決まる', () => {
    expect(biz(2_000_999, { prepaid: 30_000 }).pay).toBe(19_000);
    expect(biz(2_000_999, { prepaid: 60_000 }).refund).toBe(11_000);
  });

  it('復興特別所得税は1円未満を切り捨てる', () => {
    // 課税所得 1,001,000 → 50,050 → × 2.1% = 1,051.05 → 1,051
    const r = biz(2_041_000);
    expect(r.calculatedTax).toBe(50_050);
    expect(r.reconstructionTax).toBe(1_051);
  });
});

describe('7. 表をこのファイルで持たない', () => {
  const src = readFileSync(new URL('../lib/shotokuzei-keisan.ts', import.meta.url), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('RULES_R8・incomeTaxAmount・shotokuChoseiKojo を既存の部品から import する', () => {
    expect(src).toMatch(/import \{[^}]*RULES_R8[^}]*\} from '@\/lib\/nenmatsu-chosei'/);
    expect(src).toMatch(/import \{[^}]*incomeTaxAmount[^}]*\} from '@\/lib\/furusato-nozei'/);
    expect(src).toMatch(/import \{[^}]*shotokuChoseiKojo[^}]*\} from '@\/lib\/juminzei-hikazei'/);
  });

  it('calcYearTax と kyuyo-nenkin-kojo を import していない', () => {
    expect(code).not.toMatch(/calcYearTax/);
    expect(code).not.toMatch(/kyuyo-nenkin-kojo/);
  });

  it('税率・基礎控除・給与所得控除の数字を書いていない', () => {
    // 速算表の控除額・税率の境目・基礎控除の額
    for (const n of ['97_500', '636_000', '1_536_000', '1_950_000', '3_300_000', '6_950_000', '1_040_000', '0.33', '0.23']) {
      expect(code).not.toContain(n);
    }
  });

  it('税額は incomeTaxAmount() と一致する', () => {
    for (const salary of [2_000_000, 5_000_000, 12_000_000, 30_000_000, 60_000_000]) {
      const r = calcShotokuzei(input({ salary }));
      expect(r.calculatedTax).toBe(incomeTaxAmount(r.taxableIncome));
    }
  });
});

describe('8. どの入力でも NaN や負の「納める額」にならない', () => {
  // 再現できるよう、種つきの乱数（mulberry32）
  function rng(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('0〜10億円のランダム入力 1,000 回', () => {
    const rand = rng(20261222);
    const yen = () => Math.floor(rand() ** 3 * MAX_YEN);
    const keys = Object.keys(EMPTY_INPUT).filter(
      (k) => typeof EMPTY_INPUT[k as keyof ShotokuzeiInput] === 'number',
    ) as (keyof ShotokuzeiInput)[];
    for (let i = 0; i < 1000; i++) {
      const over: Record<string, unknown> = {};
      for (const k of keys) over[k] = rand() < 0.5 ? 0 : k.startsWith('dependents') || k.startsWith('disabled') ? Math.floor(rand() * 4) : yen();
      over.pensionOver65 = rand() < 0.5;
      over.aoiro = (['none', 'basic', 'paper', 'etax'] as const)[Math.floor(rand() * 4)];
      over.spouse = (['none', 'general', 'elderly'] as const)[Math.floor(rand() * 3)];
      over.status = (['none', 'kafu', 'hitorioya'] as const)[Math.floor(rand() * 3)];
      over.medicalKind = rand() < 0.5 ? 'medical' : 'selfMedication';
      over.student = rand() < 0.2;
      over.specialRelativeSalaries = rand() < 0.2 ? [yen() % 2_000_000] : [];
      const r = calcShotokuzei(input(over as Partial<ShotokuzeiInput>));
      for (const line of r.lines) expect(Number.isFinite(line.amount)).toBe(true);
      expect(r.pay).toBeGreaterThanOrEqual(0);
      expect(r.refund).toBeGreaterThanOrEqual(0);
      expect(r.pay === 0 || r.refund === 0).toBe(true);
      expect(r.pay % 100).toBe(0);
      expect(r.taxableIncome % 1000).toBe(0);
      expect(r.baseTax).toBeGreaterThanOrEqual(0);
    }
  });

  it('NaN・負数・Infinity は0として扱う', () => {
    const r = calcShotokuzei(input({ salary: Number.NaN, salaryWithheld: -5, donation: Number.POSITIVE_INFINITY }));
    expect(r.totalIncome).toBe(0);
    expect(r.pay).toBe(0);
    expect(r.refund).toBe(0);
  });
});

describe('9. 住宅ローン控除が所得税より大きいとき', () => {
  it('差引所得税は0で止まり、残りが出る（住民税から引かれることがある）', () => {
    const r = calcShotokuzei(input({ ...SALARY_500, housingLoanPossible: 200_000, salaryWithheld: 0 }));
    expect(r.calculatedTax).toBe(88_500);
    expect(r.housingLoanApplied).toBe(88_500);
    expect(r.baseTax).toBe(0);
    expect(r.reconstructionTax).toBe(0);
    expect(r.housingLoanLeft).toBe(111_500);
  });

  it('可能額は引ききれるところまで使う（副業で税額が増えれば、もっと引ける）', () => {
    const only = calcShotokuzei(input({ ...SALARY_500, housingLoanPossible: 100_000 }));
    const withSide = calcShotokuzei(input({ ...SALARY_500, housingLoanPossible: 100_000, zatsuGyomuRevenue: 500_000 }));
    expect(only.housingLoanApplied).toBe(88_500);
    expect(withSide.housingLoanApplied).toBe(100_000);
  });
});

describe('控除ごとの効き目（外して再計算した差）', () => {
  it('税率の段をまたぐ控除は、控除額 × 限界税率より小さくなる', () => {
    // 課税所得 207万 → 医療費控除 50万（10%と5%の段をまたぐ）
    const over = { ...SALARY_500, zatsuGyomuRevenue: 300_000, medicalExpenses: 600_000 };
    const [medical] = deductionEffects(input(over));
    expect(medical.deduction).toBe(500_000);
    const r = calcShotokuzei(input(over));
    const without = calcShotokuzei(input({ ...over, medicalExpenses: 0 }));
    expect(medical.effect).toBe(netPayment(without) - netPayment(r));
    expect(medical.effect).toBeLessThan(500_000 * 0.1 * 1.021);
  });

  it('入れていない控除の効き目は0', () => {
    const effects = deductionEffects(input(SALARY_500));
    expect(effects.map((e) => e.effect)).toEqual([0, 0, 0]);
  });
});

describe('所得控除のこまかいところ', () => {
  it('生命保険料控除は合わせて12万円、地震保険料控除は5万円が上限', () => {
    const r = calcShotokuzei(
      input({ salaryLifeInsurance: 100_000, lifeInsuranceExtra: 50_000, salaryEarthquake: 40_000, earthquakeExtra: 40_000 }),
    );
    expect(r.lifeInsurance).toBe(120_000);
    expect(r.earthquake).toBe(50_000);
  });

  it('寡婦・ひとり親は合計所得500万円を超えると外れる', () => {
    expect(calcShotokuzei(input({ salary: 5_000_000, status: 'hitorioya' })).statusDeduction).toBe(350_000);
    const r = calcShotokuzei(input({ salary: 8_000_000, status: 'hitorioya' }));
    expect(r.statusDeduction).toBe(0);
    expect(r.statusExcluded).toBe(true);
  });

  it('セルフメディケーション税制は購入額 − 1.2万円（8.8万円まで）', () => {
    const r = calcShotokuzei(input({ ...SALARY_500, medicalKind: 'selfMedication', otcExpenses: 50_000, medicalExpenses: 900_000 }));
    expect(r.medicalDeduction).toBe(38_000);
  });

  it('医療費の足切りは総所得金額等の5%（200万円未満のとき）', () => {
    // 事業所得のみ 150万円 → 足切り 75,000円
    const r = calcShotokuzei(input({ businessRevenue: 1_500_000, medicalExpenses: 100_000 }));
    expect(r.medicalDeduction).toBe(25_000);
  });

  it('配偶者控除（配偶者の給与収入136万円以下）', () => {
    expect(calcShotokuzei(input({ ...SALARY_500, spouse: 'general', spouseSalary: 1_000_000 })).spouseDeduction).toBe(380_000);
  });
});

describe('勤労学生控除（#651 レビュー）', () => {
  // 給与30万 → 給与所得0円。業務の雑所得50万 → 合計所得50万（85万円以下）
  const base = { student: true, salary: 300_000, zatsuGyomuRevenue: 500_000 };

  it('自分の勤労による業務の雑所得は「勤労による所得」に入り、控除27万円が付く', () => {
    const r = calcShotokuzei(input(base));
    expect(r.totalIncome).toBe(500_000);
    expect(r.studentDisabledDeduction).toBe(270_000);
    expect(r.studentExcluded).toBe(false);
  });

  it('勤労によるものでなければ、10万円を超えて外れる', () => {
    const r = calcShotokuzei(input({ ...base, studentWorkBased: false }));
    expect(r.studentDisabledDeduction).toBe(0);
    expect(r.studentExcluded).toBe(true);
  });

  it('その他の雑所得（個人年金など）は常に勤労による所得以外', () => {
    expect(calcShotokuzei(input({ student: true, zatsuOtherRevenue: 100_000 })).studentDisabledDeduction).toBe(270_000);
    expect(calcShotokuzei(input({ student: true, zatsuOtherRevenue: 100_001 })).studentExcluded).toBe(true);
  });

  it('合計所得85万円を超えると外れる', () => {
    expect(calcShotokuzei(input({ student: true, businessRevenue: 850_000 })).studentDisabledDeduction).toBe(270_000);
    expect(calcShotokuzei(input({ student: true, businessRevenue: 850_001 })).studentExcluded).toBe(true);
  });
});

describe('公的年金等控除の段階（年金以外の合計所得 1,000万円の境目・#651 レビュー）', () => {
  // 年金以外の合計所得は、所得金額調整控除（第1項）を引いたあとの給与所得で数える
  const salary = 12_000_000;
  const salaryIncome = RULES_R8.salaryIncome(salary);

  it('第1項を引くと1,000万円以下に入るとき、1,000万円以下の表（定額40万円）を使う', () => {
    const over = salaryIncome - 10_000_000; // 1,000万円を超える分
    expect(over).toBeGreaterThan(0);
    expect(over).toBeLessThanOrEqual(150_000);
    const r = calcShotokuzei(input({ salary, adjustmentKodomo: over, pension: 3_000_000, pensionOver65: true }));
    expect(r.pensionDeduction).toBe(publicPensionDeduction(true, 3_000_000, 10_000_000));
    expect(r.pensionDeduction).toBeGreaterThan(publicPensionDeduction(true, 3_000_000, 10_000_001));
  });

  it('第1項が無ければ1,000万円超の表を使う', () => {
    const r = calcShotokuzei(input({ salary, pension: 3_000_000, pensionOver65: true }));
    expect(r.pensionDeduction).toBe(publicPensionDeduction(true, 3_000_000, salaryIncome));
  });
});

describe('金額の入力', () => {
  it.each([
    ['', 0],
    ['1234567', 1_234_567],
    ['1,234,567', 1_234_567],
    ['１，２３４，５６７円', 1_234_567],
    ['450万', 4_500_000],
    ['12.5万', 125_000],
    ['１２０万円', 1_200_000],
    [' 30000 ', 30_000],
  ])('%s → %d', (raw, expected) => {
    expect(parseYenInput(raw)).toBe(expected);
  });

  it.each(['abc', '-100', '1万2千', '1.2.3'])('%s は読めない（null）', (raw) => {
    expect(parseYenInput(raw)).toBeNull();
  });
});
