/**
 * 確定申告の所得税 計算機（令和8年分）
 *
 * 仕様: docs/features/kakutei-shinkoku-shotokuzei-keisan.md
 *
 * 確定申告書 第一表（令和八年分以降用）の欄の順に、給与・公的年金等・雑所得・事業所得と
 * 所得控除・税額控除から、**還付される額か納める額**を出す。
 *
 * ■ このファイルは控除額・税率の表を持たない（年分を切り替える場所を1か所に保つ）
 *   - 給与所得（所得税法 別表第五）・基礎控除 … lib/nenmatsu-chosei.ts の `RULES_R8`
 *   - 税率の速算（所得税法 89条）           … lib/furusato-nozei.ts の `incomeTaxAmount()`
 *   - 所得金額調整控除（措置法41条の3の11 第2項）… lib/juminzei-hikazei.ts の `shotokuChoseiKojo()`
 *   - 公的年金等控除                       … lib/nenkin-kojo.ts の `publicPensionDeduction()`
 *   - 医療費控除・セルフメディケーション税制 … lib/iryohi-kojo.ts
 *   - 青色申告特別控除                     … lib/aoiro-shinkoku-kojo.ts の `DEDUCTION_R8`
 *   - 配偶者・扶養・特定親族特別控除        … lib/nenmatsu-chosei.ts
 *   - 障害者・寡婦・ひとり親・勤労学生・同居老親等 … lib/furusato-nozei.ts
 *
 * `calcYearTax()`（年末調整用。年税額を100円未満で切り捨て、住宅ローン控除を住民税側まで配分する）と
 * lib/kyuyo-nenkin-kojo.ts（令和9年分からの 280万円上限）は**使わない**。
 *
 * ■ 端数処理
 *   - 課税される所得金額 … 1,000円未満切り捨て（国税通則法118条1項）
 *   - 復興特別所得税     … 基準所得税額 × 2.1%、1円未満切り捨て（復興財源確保法13条）
 *   - 申告納税額         … 100円未満切り捨て（国税通則法119条1項）。**還付は切り捨てない**
 *
 * 欄番号は国税庁「令和8年分 所得税及び復興特別所得税の確定申告の手引き」の記載例
 * （第一表 令和八年分以降用）で確かめた（FORM_CHECKED_AT）。
 */

import {
  DISABILITY_DEDUCTION,
  DOKYO_ROSHIN_DEDUCTION,
  INCOME_TAX_LIMIT_RATE,
  SELF_PAY,
  STATUS_DEDUCTION,
  incomeTaxAmount,
} from '@/lib/furusato-nozei';
import {
  DEPENDENT_DEDUCTION,
  RULES_R8,
  specialRelativeDeductionFor,
  spouseDeductionFor,
  type SpouseKind,
} from '@/lib/nenmatsu-chosei';
import { shotokuChoseiKojo } from '@/lib/juminzei-hikazei';
import { pensionIncome, publicPensionDeduction } from '@/lib/nenkin-kojo';
import { medicalDeduction, selfMedicationDeduction } from '@/lib/iryohi-kojo';
import { DEDUCTION_R8, capByIncome } from '@/lib/aoiro-shinkoku-kojo';
import { SHOTOKU_TOTAL_CAP } from '@/lib/seimei-hokenryo-kojo';
import { HITORIOYA_INCOME_MAX, STUDENT_INCOME_MAX, STUDENT_OTHER_INCOME_MAX } from '@/lib/juminzei-keisan';

export type { SpouseKind };

/** この計算機が扱う年分 */
export const TAX_YEAR = 2026;
export const TAX_YEAR_LABEL = '令和8年分';

/** 欄番号を確かめた日（令和8年分の手引きの記載例） */
export const FORM_CHECKED_AT = '2026-12-22';

/** 令和8年分の確定申告の期間（2027-02-16〜03-15）。還付申告は 2027-01-01 から5年間 */
export const FILING_START = '2027-02-16';
export const FILING_END = '2027-03-15';
export const REFUND_FROM = '2027-01-01';
export const REFUND_YEARS = 5;

/**
 * 復興特別所得税の税率（基準所得税額 × 2.1%）。令和8年分まで。
 * 令和9年分からは 1.1% ＋ 防衛特別所得税 1%（docs/features/boei-tokubetsu-shotokuzei.md）。
 * 【データ更新箇所】千分率で持つ（浮動小数の誤差で1円ずれないように）
 */
export const RECONSTRUCTION_PER_MILLE = 21;

/** 地震保険料控除の上限（所得税法77条1項）。【データ更新箇所】 */
export const EARTHQUAKE_CAP = 50_000;

/** 入力の上限（10億円）。これより大きい値は丸める */
export const MAX_YEN = 1_000_000_000;

/** 青色申告特別控除の区分。none は白色 */
export type AoiroKind = 'none' | 'basic' | 'paper' | 'etax';

export const AOIRO_AMOUNT: Record<AoiroKind, number> = {
  none: 0,
  basic: DEDUCTION_R8.basic,
  paper: DEDUCTION_R8.paper,
  etax: DEDUCTION_R8.etax,
};

/** 寡婦・ひとり親の区分 */
export type StatusKind = 'none' | 'kafu' | 'hitorioya';

/** 医療費控除とセルフメディケーション税制は選択（併用できない） */
export type MedicalKind = 'medical' | 'selfMedication';

export interface ShotokuzeiInput {
  // ---- 1. 給与（源泉徴収票の欄名）
  /** 支払金額 */
  salary: number;
  /** 源泉徴収税額 */
  salaryWithheld: number;
  /** 社会保険料等の金額 */
  salarySocialInsurance: number;
  /** 生命保険料の控除額 */
  salaryLifeInsurance: number;
  /** 地震保険料の控除額 */
  salaryEarthquake: number;
  /** 住宅借入金等特別控除可能額（引けた額ではなく「可能額」） */
  housingLoanPossible: number;
  /** 所得金額調整控除額（第1項＝子ども・特別障害者の分。源泉徴収票の欄を写す） */
  adjustmentKodomo: number;

  // ---- 2. 公的年金等
  pension: number;
  /** その年の12月31日に65歳以上 */
  pensionOver65: boolean;
  pensionWithheld: number;

  // ---- 3. 雑所得（業務・その他）
  zatsuGyomuRevenue: number;
  zatsuGyomuExpenses: number;
  zatsuOtherRevenue: number;
  zatsuOtherExpenses: number;
  /** 報酬・料金から源泉徴収された額（10.21%） */
  zatsuWithheld: number;

  // ---- 4. 事業所得（営業等）
  businessRevenue: number;
  businessExpenses: number;
  aoiro: AoiroKind;

  // ---- 5. 所得控除
  /** 給与から引かれた分のほかに払った社会保険料（国民年金・国保など） */
  socialInsuranceExtra: number;
  /** 小規模企業共済等掛金（iDeCo など） */
  smallEnterprise: number;
  /** 年末調整で出していない生命保険料控除の額（給与分と合わせて12万円が上限） */
  lifeInsuranceExtra: number;
  /** 年末調整で出していない地震保険料控除の額（合わせて5万円が上限） */
  earthquakeExtra: number;
  medicalKind: MedicalKind;
  /** 支払った医療費 */
  medicalExpenses: number;
  /** 保険金などで補填される額 */
  medicalCompensation: number;
  /** セルフメディケーション税制の対象医薬品の購入額 */
  otcExpenses: number;
  /** その年に寄附した額の合計（ふるさと納税はワンストップ特例の分も全部） */
  donation: number;
  spouse: SpouseKind;
  /** 配偶者の給与収入 */
  spouseSalary: number;
  dependentsGeneral: number;
  dependentsSpecific: number;
  /** 老人扶養親族（同居老親等を除く） */
  dependentsElderly: number;
  /** 同居老親等 */
  dependentsDokyoRoshin: number;
  /** 19〜22歳で扶養の範囲を超えた親族の給与収入（特定親族特別控除） */
  specialRelativeSalaries: number[];
  /** 障害者（本人・配偶者・扶養親族の人数） */
  disabledGeneral: number;
  disabledSpecial: number;
  disabledSpecialCohabiting: number;
  status: StatusKind;
  student: boolean;
  /**
   * 業務の雑所得・事業所得が自分の勤労によるもの（Webライター・家庭教師など）。
   * 所得税法2条1項32号では、自己の勤労に基づく事業所得・雑所得は「勤労による所得」に入る
   */
  studentWorkBased: boolean;

  // ---- 6. 税額控除
  /** 1年目など、源泉徴収票に可能額が無い人の住宅借入金等特別控除額（計算明細書の額） */
  housingLoanFirstYear: number;

  // ---- 7. 予定納税
  prepaid: number;
}

export const EMPTY_INPUT: ShotokuzeiInput = {
  salary: 0,
  salaryWithheld: 0,
  salarySocialInsurance: 0,
  salaryLifeInsurance: 0,
  salaryEarthquake: 0,
  housingLoanPossible: 0,
  adjustmentKodomo: 0,
  pension: 0,
  pensionOver65: false,
  pensionWithheld: 0,
  zatsuGyomuRevenue: 0,
  zatsuGyomuExpenses: 0,
  zatsuOtherRevenue: 0,
  zatsuOtherExpenses: 0,
  zatsuWithheld: 0,
  businessRevenue: 0,
  businessExpenses: 0,
  aoiro: 'none',
  socialInsuranceExtra: 0,
  smallEnterprise: 0,
  lifeInsuranceExtra: 0,
  earthquakeExtra: 0,
  medicalKind: 'medical',
  medicalExpenses: 0,
  medicalCompensation: 0,
  otcExpenses: 0,
  donation: 0,
  spouse: 'none',
  spouseSalary: 0,
  dependentsGeneral: 0,
  dependentsSpecific: 0,
  dependentsElderly: 0,
  dependentsDokyoRoshin: 0,
  specialRelativeSalaries: [],
  disabledGeneral: 0,
  disabledSpecial: 0,
  disabledSpecialCohabiting: 0,
  status: 'none',
  student: false,
  studentWorkBased: true,
  housingLoanFirstYear: 0,
  prepaid: 0,
};

// ---------------------------------------------------------------- 入力の整え

/** 金額を 0〜MAX_YEN の整数にする（NaN・負数・小数を丸める） */
export function clampYen(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(MAX_YEN, Math.max(0, Math.floor(v)));
}

const clampCount = (v: number) => (Number.isFinite(v) ? Math.min(20, Math.max(0, Math.floor(v))) : 0);

/**
 * 金額の入力欄の文字列を円にする。全角数字・カンマ（全角・半角）・空白・「円」・「万」を受け付ける。
 * 「450万」「12.5万」「1,234,567円」「１２０万円」。空欄は 0、読めないものは null。
 */
export function parseYenInput(raw: string): number | null {
  const s = raw
    .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，、\s円¥￥]/g, '');
  if (s === '') return 0;
  const m = /^(\d+(?:\.\d+)?)(万)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] ? 10_000 : 1);
  if (!Number.isFinite(n)) return null;
  return clampYen(Math.round(n));
}

// ---------------------------------------------------------------- 計算

/** 第一表の欄番号（令和八年分以降用） */
export const FIELD = {
  business: '①',
  salary: '⑥',
  pension: '⑦',
  gyomu: '⑧',
  zatsuOther: '⑨',
  zatsuTotal: '⑩',
  totalIncome: '⑫',
  socialInsurance: '⑬',
  smallEnterprise: '⑭',
  lifeInsurance: '⑮',
  earthquake: '⑯',
  status: '⑰・⑱',
  studentDisabled: '⑲・⑳',
  spouse: '㉑・㉒',
  dependents: '㉓',
  specialRelative: '㉔',
  basic: '㉕',
  subtotal: '㉖',
  medical: '㉘',
  donation: '㉙',
  deductionTotal: '㉚',
  taxable: '㉛',
  tax: '㉜',
  housingLoan: '㉟',
  baseTax: '㊹',
  reconstruction: '㊺',
  totalTax: '㊻',
  withheld: '㊾',
  filingTax: '㊿',
  prepaid: '51',
  pay: '52',
  refund: '53',
} as const;

export type FieldKey = keyof typeof FIELD;

export interface Line {
  key: FieldKey;
  label: string;
  amount: number;
}

export interface ShotokuzeiResult {
  // 所得
  salaryIncomeBeforeAdjustment: number;
  adjustmentKodomo: number;
  adjustmentPension: number;
  salaryIncome: number;
  pensionDeduction: number;
  pensionIncome: number;
  gyomuIncome: number;
  zatsuOtherIncome: number;
  zatsuIncome: number;
  businessBeforeAoiro: number;
  aoiroDeduction: number;
  businessIncome: number;
  /** 合計所得金額（＝総所得金額等。分離課税・繰越控除を扱わないので一致する） */
  totalIncome: number;
  // 所得控除
  socialInsurance: number;
  smallEnterprise: number;
  lifeInsurance: number;
  earthquake: number;
  statusDeduction: number;
  studentDisabledDeduction: number;
  spouseDeduction: number;
  spouseIsSpecial: boolean;
  dependentDeduction: number;
  specialRelativeDeduction: number;
  basicDeduction: number;
  medicalDeduction: number;
  donationDeduction: number;
  deductionTotal: number;
  /** 寡婦・ひとり親を選んだが所得要件で外れた */
  statusExcluded: boolean;
  /** 勤労学生を選んだが所得要件で外れた */
  studentExcluded: boolean;
  // 税額
  taxableIncome: number;
  calculatedTax: number;
  housingLoanCredit: number;
  housingLoanApplied: number;
  /** 所得税から引ききれなかった住宅ローン控除（住民税から引かれることがある） */
  housingLoanLeft: number;
  baseTax: number;
  reconstructionTax: number;
  totalTax: number;
  withheld: number;
  /** 申告納税額（プラスは100円未満切り捨て。マイナスは還付） */
  filingTax: number;
  prepaid: number;
  /** 納める税金（第3期分。100円単位） */
  pay: number;
  /** 還付される税金（1円単位） */
  refund: number;
  /** 第一表の欄の順の表 */
  lines: Line[];
}

const floor1000 = (v: number) => Math.max(0, Math.floor(v / 1000) * 1000);
const floor100 = (v: number) => Math.max(0, Math.floor(v / 100) * 100);

/** 寄附金控除（所得税法78条）：min(寄附額, 総所得金額等 × 40%) − 2,000円 */
export function donationDeduction(donation: number, totalIncome: number): number {
  const capped = Math.min(clampYen(donation), Math.floor(Math.max(0, totalIncome) * INCOME_TAX_LIMIT_RATE));
  return Math.max(0, capped - SELF_PAY);
}

/** 第一表の流れで計算する */
export function calcShotokuzei(raw: ShotokuzeiInput): ShotokuzeiResult {
  const y = (k: keyof ShotokuzeiInput) => clampYen(raw[k] as number);

  // ---- 1. 所得
  const salary = y('salary');
  const salaryIncomeBeforeAdjustment = salary > 0 ? RULES_R8.salaryIncome(salary) : 0;
  // 第1項は源泉徴収票の値を写す（自前では計算しない）。給与所得を超えない
  const adjustmentKodomo = Math.min(y('adjustmentKodomo'), salaryIncomeBeforeAdjustment);

  const gyomuIncome = y('zatsuGyomuRevenue') - y('zatsuGyomuExpenses');
  const zatsuOtherIncome = y('zatsuOtherRevenue') - y('zatsuOtherExpenses');
  const businessBeforeAoiro = y('businessRevenue') - y('businessExpenses');
  const aoiroDeduction = capByIncome(AOIRO_AMOUNT[raw.aoiro] ?? 0, Math.max(0, businessBeforeAoiro));
  const businessIncome = businessBeforeAoiro - aoiroDeduction;

  // 公的年金等控除の段階は「年金以外の合計所得金額」で決まる。給与所得は所得金額調整控除（第1項）を
  // 引いたあとの額で数える（第2項は年金の所得を使うので、ここでは引けない）
  const otherThanPension = Math.max(
    0,
    salaryIncomeBeforeAdjustment - adjustmentKodomo + Math.max(0, gyomuIncome + zatsuOtherIncome) + businessIncome,
  );
  const pension = y('pension');
  const pensionDeduction = publicPensionDeduction(raw.pensionOver65, pension, otherThanPension);
  const pensionInc = pensionIncome(pension, pensionDeduction);

  // 第2項（給与と年金の両方）。第1項を引いたあとの給与所得で計算する
  const adjustmentPension = shotokuChoseiKojo(salaryIncomeBeforeAdjustment - adjustmentKodomo, pensionInc);
  const salaryIncome = Math.max(0, salaryIncomeBeforeAdjustment - adjustmentKodomo - adjustmentPension);

  // 雑所得の中では赤字を通算できるが、ほかの所得とは通算できない（0で止める）
  const zatsuIncome = Math.max(0, pensionInc + gyomuIncome + zatsuOtherIncome);
  // 事業所得の赤字は給与などと損益通算する（翌年への繰越は扱わない）
  const totalIncome = Math.max(0, businessIncome + salaryIncome + zatsuIncome);

  // ---- 2. 所得控除
  const socialInsurance = y('salarySocialInsurance') + y('socialInsuranceExtra');
  const smallEnterprise = y('smallEnterprise');
  const lifeInsurance = Math.min(SHOTOKU_TOTAL_CAP, y('salaryLifeInsurance') + y('lifeInsuranceExtra'));
  const earthquake = Math.min(EARTHQUAKE_CAP, y('salaryEarthquake') + y('earthquakeExtra'));

  const statusOk = raw.status !== 'none' && totalIncome <= HITORIOYA_INCOME_MAX;
  const statusDeduction = !statusOk
    ? 0
    : raw.status === 'kafu'
      ? STATUS_DEDUCTION.kafu.incomeTax
      : STATUS_DEDUCTION.hitorioyaMother.incomeTax;

  // 勤労学生：合計所得 85万円以下で、勤労による所得（給与・自己の勤労に基づく事業／雑所得）以外が10万円以下。
  // 公的年金等・その他の雑所得は常に「勤労による所得以外」。業務の雑所得・事業所得は選択による
  const nonWorkIncome = raw.studentWorkBased
    ? Math.max(0, pensionInc + zatsuOtherIncome)
    : Math.max(0, zatsuIncome + Math.max(0, businessIncome));
  const studentOk = raw.student && totalIncome <= STUDENT_INCOME_MAX && nonWorkIncome <= STUDENT_OTHER_INCOME_MAX;
  const studentDisabledDeduction =
    (studentOk ? STATUS_DEDUCTION.student.incomeTax : 0) +
    clampCount(raw.disabledGeneral) * DISABILITY_DEDUCTION.general.incomeTax +
    clampCount(raw.disabledSpecial) * DISABILITY_DEDUCTION.special.incomeTax +
    clampCount(raw.disabledSpecialCohabiting) * DISABILITY_DEDUCTION.specialCohabiting.incomeTax;

  const spouse = spouseDeductionFor({
    spouse: raw.spouse,
    spouseIncome: y('spouseSalary'),
    totalIncome,
    rules: RULES_R8,
  });
  const dependentDeduction =
    clampCount(raw.dependentsGeneral) * DEPENDENT_DEDUCTION.general +
    clampCount(raw.dependentsSpecific) * DEPENDENT_DEDUCTION.specific +
    clampCount(raw.dependentsElderly) * DEPENDENT_DEDUCTION.elderly +
    clampCount(raw.dependentsDokyoRoshin) * DOKYO_ROSHIN_DEDUCTION.incomeTax;
  const specialRelativeDeduction = raw.specialRelativeSalaries
    .slice(0, 20)
    .reduce((sum, v) => sum + specialRelativeDeductionFor(clampYen(v), RULES_R8), 0);
  const basicDeduction = RULES_R8.basicDeduction(totalIncome);

  // 医療費の足切り・寄附金の上限は総所得金額等で決まる
  const medical =
    raw.medicalKind === 'selfMedication'
      ? selfMedicationDeduction(y('otcExpenses'))
      : medicalDeduction(y('medicalExpenses'), y('medicalCompensation'), totalIncome);
  const donation = donationDeduction(y('donation'), totalIncome);

  const subtotal =
    socialInsurance +
    smallEnterprise +
    lifeInsurance +
    earthquake +
    statusDeduction +
    studentDisabledDeduction +
    spouse.amount +
    dependentDeduction +
    specialRelativeDeduction +
    basicDeduction;
  const deductionTotal = subtotal + medical + donation;

  // ---- 3〜7. 税額
  const taxableIncome = floor1000(totalIncome - deductionTotal);
  const calculatedTax = incomeTaxAmount(taxableIncome);
  const housingLoanCredit = y('housingLoanPossible') + y('housingLoanFirstYear');
  const housingLoanApplied = Math.min(housingLoanCredit, calculatedTax);
  const baseTax = Math.max(0, calculatedTax - housingLoanApplied);
  const reconstructionTax = Math.floor((baseTax * RECONSTRUCTION_PER_MILLE) / 1000);
  const totalTax = baseTax + reconstructionTax;

  // ---- 8〜9. 源泉徴収・予定納税
  const withheld = y('salaryWithheld') + y('pensionWithheld') + y('zatsuWithheld');
  const diff = totalTax - withheld;
  const filingTax = diff > 0 ? floor100(diff) : diff;
  const prepaid = y('prepaid');
  const third = filingTax - prepaid;
  const pay = third > 0 ? floor100(third) : 0;
  const refund = third < 0 ? -third : 0;

  const lines: Line[] = [
    { key: 'business', label: '事業（営業等）', amount: businessIncome },
    { key: 'salary', label: '給与', amount: salaryIncome },
    { key: 'pension', label: '雑（公的年金等）', amount: pensionInc },
    { key: 'gyomu', label: '雑（業務）', amount: gyomuIncome },
    { key: 'zatsuOther', label: '雑（その他）', amount: zatsuOtherIncome },
    { key: 'zatsuTotal', label: '雑の計', amount: zatsuIncome },
    { key: 'totalIncome', label: '所得金額等の合計', amount: totalIncome },
    { key: 'socialInsurance', label: '社会保険料控除', amount: socialInsurance },
    { key: 'smallEnterprise', label: '小規模企業共済等掛金控除', amount: smallEnterprise },
    { key: 'lifeInsurance', label: '生命保険料控除', amount: lifeInsurance },
    { key: 'earthquake', label: '地震保険料控除', amount: earthquake },
    { key: 'status', label: '寡婦・ひとり親控除', amount: statusDeduction },
    { key: 'studentDisabled', label: '勤労学生・障害者控除', amount: studentDisabledDeduction },
    { key: 'spouse', label: spouse.isSpecial ? '配偶者特別控除' : '配偶者控除', amount: spouse.amount },
    { key: 'dependents', label: '扶養控除', amount: dependentDeduction },
    { key: 'specialRelative', label: '特定親族特別控除', amount: specialRelativeDeduction },
    { key: 'basic', label: '基礎控除', amount: basicDeduction },
    { key: 'subtotal', label: '⑬から㉕までの計', amount: subtotal },
    {
      key: 'medical',
      label: raw.medicalKind === 'selfMedication' ? '医療費控除（セルフメディケーション税制）' : '医療費控除',
      amount: medical,
    },
    { key: 'donation', label: '寄附金控除', amount: donation },
    { key: 'deductionTotal', label: '所得から差し引かれる金額の合計', amount: deductionTotal },
    { key: 'taxable', label: '課税される所得金額（1,000円未満切り捨て）', amount: taxableIncome },
    { key: 'tax', label: '上の㉛に対する税額', amount: calculatedTax },
    { key: 'housingLoan', label: '住宅借入金等特別控除', amount: housingLoanApplied },
    { key: 'baseTax', label: '再差引所得税額（基準所得税額）', amount: baseTax },
    { key: 'reconstruction', label: '復興特別所得税額（㊹×2.1%）', amount: reconstructionTax },
    { key: 'totalTax', label: '所得税及び復興特別所得税の額', amount: totalTax },
    { key: 'withheld', label: '源泉徴収税額', amount: withheld },
    { key: 'filingTax', label: '申告納税額', amount: filingTax },
    { key: 'prepaid', label: '予定納税額（第1期分・第2期分）', amount: prepaid },
    { key: 'pay', label: '第3期分の税額：納める税金', amount: pay },
    { key: 'refund', label: '第3期分の税額：還付される税金', amount: refund },
  ];

  return {
    salaryIncomeBeforeAdjustment,
    adjustmentKodomo,
    adjustmentPension,
    salaryIncome,
    pensionDeduction,
    pensionIncome: pensionInc,
    gyomuIncome,
    zatsuOtherIncome,
    zatsuIncome,
    businessBeforeAoiro,
    aoiroDeduction,
    businessIncome,
    totalIncome,
    socialInsurance,
    smallEnterprise,
    lifeInsurance,
    earthquake,
    statusDeduction,
    studentDisabledDeduction,
    spouseDeduction: spouse.amount,
    spouseIsSpecial: spouse.isSpecial,
    dependentDeduction,
    specialRelativeDeduction,
    basicDeduction,
    medicalDeduction: medical,
    donationDeduction: donation,
    deductionTotal,
    statusExcluded: raw.status !== 'none' && !statusOk,
    studentExcluded: raw.student && !studentOk,
    taxableIncome,
    calculatedTax,
    housingLoanCredit,
    housingLoanApplied,
    housingLoanLeft: housingLoanCredit - housingLoanApplied,
    baseTax,
    reconstructionTax,
    totalTax,
    withheld,
    filingTax,
    prepaid,
    pay,
    refund,
    lines,
  };
}

/** 還付はマイナス、納付はプラスで1つの数にする（効き目の差を取るため） */
export function netPayment(r: Pick<ShotokuzeiResult, 'pay' | 'refund'>): number {
  return r.pay - r.refund;
}

export type EffectKey = 'medical' | 'donation' | 'housingLoan';

export interface Effect {
  key: EffectKey;
  label: string;
  /** その控除の額（入れた額ではなく、計算に使われた額） */
  deduction: number;
  /** その控除を外して再計算したときとの差（還付が増える／納付が減る額） */
  effect: number;
}

/**
 * 控除ごとの効き目。**その控除を外して再計算した差**で出す
 * （控除額 × 税率の概算はしない。税率の段をまたぐ控除で過大になるため）。
 */
export function deductionEffects(input: ShotokuzeiInput): Effect[] {
  const base = calcShotokuzei(input);
  const without = (patch: Partial<ShotokuzeiInput>) =>
    netPayment(calcShotokuzei({ ...input, ...patch })) - netPayment(base);
  return [
    {
      key: 'medical',
      label: input.medicalKind === 'selfMedication' ? 'セルフメディケーション税制' : '医療費控除',
      deduction: base.medicalDeduction,
      effect: without({ medicalExpenses: 0, otcExpenses: 0 }),
    },
    {
      key: 'donation',
      label: '寄附金控除（ふるさと納税など）',
      deduction: base.donationDeduction,
      effect: without({ donation: 0 }),
    },
    {
      key: 'housingLoan',
      label: '住宅借入金等特別控除',
      deduction: base.housingLoanApplied,
      effect: without({ housingLoanPossible: 0, housingLoanFirstYear: 0 }),
    },
  ];
}
