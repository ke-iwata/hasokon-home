/**
 * 配当金の課税方式 比較（総合課税・申告分離課税・申告不要）— 令和8年分の所得税・令和9年度の住民税
 *
 * 仕様: docs/features/haito-kazei-hoshiki-hikaku.md
 *
 * 上場株式等の配当（大口株主等を除く）について、3つの方式ごとの
 * 所得税（復興特別所得税を含む）・住民税（所得割＋均等割＋森林環境税）と、
 * 源泉徴収された 20.315% から「戻る額（－は追加で払う額）」を出す。
 *
 * 考え方：
 * - 申告不要は「ほかの所得だけで計算した税」＋「源泉徴収された額」で確定する
 * - 申告する方式（総合・申告分離）は、配当を足して計算し直した税との差を源泉徴収額と精算する。
 *   戻る額 ＝ 源泉徴収額 −（申告した場合の税 − ほかの所得だけの税）
 *   ＝ 申告不要の税の合計 − その方式の税の合計
 * - 配当を申告すると合計所得金額に入る（申告分離でも入る。所得税法2条1項30号・措置法8条の4第3項）。
 *   令和8年分の所得税の基礎控除の段差（489万円・655万円）・配偶者控除の本人の所得区分・
 *   住民税の非課税判定はすべてこの合計所得金額で決まるので、方式ごとに計算し直す
 * - 令和6年度分から、住民税も所得税と同じ方式になる（令和4年度税制改正）。方式は1つだけ選ぶ
 *
 * 所得税の速算表・基礎控除・人的控除・調整控除は lib/furusato-nozei.ts、
 * 非課税限度額は lib/juminzei-hikazei.ts、公的年金等控除は lib/nenkin-kojo.ts を共用する（ここに表を持たない）。
 *
 * 扱わないもの（画面でも注記する）：外国税額控除、非上場株式・大口株主の配当、
 * 上場株式等の譲渡損失の繰越控除（今年の譲渡損失との損益通算だけ）、障害者・ひとり親などの控除と
 * 135万円の非課税基準、給与850万円超の所得金額調整控除（子・特別障害者がいる場合）、
 * 住民税の生命保険料控除などが所得税より小さい分（同額として概算）、均等割の超過課税。
 */

import {
  BASIC_DEDUCTION_DIFF,
  DEPENDENT_DEDUCTION,
  adjustmentDeduction,
  basicDeductionIncomeTax,
  basicDeductionResidentTax,
  incomeTaxAmount,
  salaryIncomeByTable,
  spouseDeduction,
  type SpouseType,
} from '@/lib/furusato-nozei';
import { limits, shotokuChoseiKojo, type Kyuchi } from '@/lib/juminzei-hikazei';
import { pensionIncome, publicPensionDeduction } from '@/lib/nenkin-kojo';
import { RULES_R8 } from '@/lib/nenmatsu-chosei';

// ---------------------------------------------------------------- 定数

/** 所得税の年分（住民税は翌年度＝令和9年度） */
export const TAX_YEAR = 2026;
export const TAX_YEAR_LABEL = '令和8年分';
export const RESIDENT_NENDO_LABEL = '令和9年度';

/** 一次情報の最終確認日 */
export const DATA_CHECKED_AT = '2026-12-05';

/**
 * 【データ更新箇所】源泉徴収・申告分離の税率。
 * 所得税 15%（措置法9条の3・8条の4）＋復興特別所得税（基準所得税額×2.1%）＝15.315%、住民税 5%（地方税法71条の28ほか）。
 * 令和9年分から防衛特別所得税1%が入るが、復興が1.1%に下がるので合計2.1%は変わらない（lib/boei-tokubetsu-shotokuzei.ts）。
 * 率は誤差を避けるため10万分率の整数で持つ。
 */
export const WITHHOLD_INCOME_TAX_PER_100K = 15_315;
export const WITHHOLD_RESIDENT_PER_100K = 5_000;
/** 申告分離の所得税率（復興特別所得税を含まない） */
export const SEPARATE_INCOME_TAX_RATE = 0.15;
/** 申告分離の住民税率 */
export const SEPARATE_RESIDENT_RATE = 0.05;
/** 復興特別所得税（基準所得税額に対する率） */
export const SURTAX_RATE = 0.021;
/** 住民税の所得割の税率（総合課税分） */
export const RESIDENT_RATE = 0.1;

/**
 * 【データ更新箇所】配当控除の率（所得税法92条・地方税法 附則5条）。
 * 課税総所得金額等が1,000万円以下の部分に当たる配当は low、超える部分は high。
 * 住民税は道府県民税と市町村民税の合計（1.2%＋1.6%＝2.8%／0.6%＋0.8%＝1.4%）。
 */
export const DIVIDEND_CREDIT = {
  incomeTax: { low: 0.1, high: 0.05 },
  resident: { low: 0.028, high: 0.014 },
} as const;
/** 配当控除の率が切り替わる課税総所得金額等 */
export const DIVIDEND_CREDIT_THRESHOLD = 10_000_000;

/** 【データ更新箇所】均等割の標準税率（道府県1,000円＋市町村3,000円の合計は令和6年度から3,000円）と森林環境税（国税・1,000円） */
export const KINTOWARI_STANDARD = 3_000;
export const SHINRIN_KANKYO_ZEI = 1_000;

/**
 * 【データ更新箇所】家族の扶養の所得要件（令和8年分の合計所得金額）。
 * 同一生計配偶者・扶養親族は62万円以下（令和8年度改正で58万円→62万円。lib/nenmatsu-chosei.ts の RULES_R8）、
 * 特定親族特別控除（19〜22歳）は123万円以下、配偶者特別控除は133万円以下。
 */
export const FAMILY_THRESHOLDS: readonly { limit: number; label: string }[] = [
  { limit: RULES_R8.spouseLimit, label: '配偶者控除・扶養控除' },
  { limit: 1_230_000, label: '特定親族特別控除（19〜22歳）' },
  { limit: 1_330_000, label: '配偶者特別控除' },
];

/** 結果の下に必ず出す免責（税理士法の線。個別の申告方法を指示しない） */
export const DISCLAIMER =
  '一般的な条件での試算です。個別の税務相談は税務署または税理士にお問い合わせください。';

/** 入力の上限（円）。桁の打ち間違いで画面が崩れないように丸める */
export const MAX_AMOUNT = 1_000_000_000;

// ---------------------------------------------------------------- 入力

export type Method = 'none' | 'separate' | 'comprehensive';

export const METHODS: readonly Method[] = ['none', 'separate', 'comprehensive'];

export const METHOD_LABEL: Record<Method, string> = {
  none: '申告不要',
  separate: '申告分離課税',
  comprehensive: '総合課税',
};

export type FamilyDependent = 'yes' | 'no' | 'unknown';

export interface HaitoInput {
  /** 上場株式等の配当（税引前・年額・円） */
  dividend: number;
  /** うち配当控除の対象外（外国株・REIT・外国籍ETF） */
  dividendNonEligible: number;
  /** ほかの所得の入れ方 */
  otherMode: 'income' | 'salary';
  /** otherMode='income'：ほかの所得の合計（合計所得金額・円） */
  otherIncome: number;
  /** otherMode='salary'：給与収入・公的年金等の収入・65歳以上か */
  salary: number;
  pension: number;
  over65: boolean;
  /** 社会保険料控除（所得税・住民税で同じ額） */
  socialInsurance: number;
  /** 配偶者控除の区分（配偶者特別控除は扱わない） */
  spouse: SpouseType;
  /** 扶養親族（16歳以上）の人数：一般・特定（19〜22歳）・老人（70歳以上） */
  dependentsGeneral: number;
  dependentsSpecific: number;
  dependentsElderly: number;
  /** 16歳未満の子（扶養控除は無いが、住民税の非課税限度額の人数に数える） */
  under16: number;
  /** その他の所得控除（所得税の額。住民税も同額で概算） */
  otherDeductions: number;
  /** 今年の上場株式等の譲渡損失（申告分離のときだけ損益通算する） */
  capitalLoss: number;
  /** 住民税の非課税判定の級地 */
  kyuchi: Kyuchi;
  /** 家族の扶養に入っているか */
  familyDependent: FamilyDependent;
}

export const DEFAULT_INPUT: HaitoInput = {
  dividend: 300_000,
  dividendNonEligible: 0,
  otherMode: 'income',
  otherIncome: 3_040_000,
  salary: 0,
  pension: 0,
  over65: false,
  socialInsurance: 0,
  spouse: 'none',
  dependentsGeneral: 0,
  dependentsSpecific: 0,
  dependentsElderly: 0,
  under16: 0,
  otherDeductions: 0,
  capitalLoss: 0,
  kyuchi: 1,
  familyDependent: 'no',
};

// ---------------------------------------------------------------- 部品

const amount = (v: number) =>
  Number.isFinite(v) ? Math.min(MAX_AMOUNT, Math.max(0, Math.floor(v))) : 0;
const count = (v: number) => (Number.isFinite(v) ? Math.min(20, Math.max(0, Math.floor(v))) : 0);
const floorTo1000 = (v: number) => Math.max(0, Math.floor(v / 1000) * 1000);

/** 源泉徴収される所得税（復興特別所得税を含む）と住民税 */
export function withholding(dividend: number): { incomeTax: number; resident: number } {
  const d = amount(dividend);
  return {
    incomeTax: Math.floor((d * WITHHOLD_INCOME_TAX_PER_100K) / 100_000),
    resident: Math.floor((d * WITHHOLD_RESIDENT_PER_100K) / 100_000),
  };
}

/**
 * 配当控除の額（所得税法92条1項・国税庁 No.1250）。
 * taxable は課税総所得金額等、eligible は配当控除の対象になる配当所得の金額。
 * - 課税総所得金額等が1,000万円以下：配当 × low
 * - 1,000万円超で、配当を除いた額が1,000万円以上：配当 × high
 * - 1,000万円超で、配当を除いた額が1,000万円未満：
 *   （1,000万円 − 配当を除いた額）× low ＋（課税総所得金額等 − 1,000万円）× high
 */
export function dividendCredit(
  taxable: number,
  eligible: number,
  rates: { low: number; high: number },
): number {
  if (eligible <= 0 || taxable <= 0) return 0;
  if (taxable <= DIVIDEND_CREDIT_THRESHOLD) return Math.floor(eligible * rates.low);
  const withoutDividend = taxable - eligible;
  if (withoutDividend >= DIVIDEND_CREDIT_THRESHOLD) return Math.floor(eligible * rates.high);
  const lowPart = DIVIDEND_CREDIT_THRESHOLD - Math.max(0, withoutDividend);
  const highPart = taxable - DIVIDEND_CREDIT_THRESHOLD;
  return Math.floor(lowPart * rates.low + highPart * rates.high);
}

/**
 * ほかの所得の合計所得金額。給与・年金から出すときは、公的年金等控除の
 * 「年金以外の合計所得金額」に申告した配当も入る（1,000万円超で控除が減る）ので、extra に渡す。
 */
export function otherIncomeOf(input: HaitoInput, extra = 0): number {
  if (input.otherMode === 'income') return amount(input.otherIncome);
  const salary = amount(input.salary);
  const pension = amount(input.pension);
  const kyuyoRaw = salary > 0 ? salaryIncomeByTable(salary) : 0;
  const nenkin = pensionIncome(pension, publicPensionDeduction(input.over65, pension, kyuyoRaw + extra));
  return kyuyoRaw - shotokuChoseiKojo(kyuyoRaw, nenkin) + nenkin;
}

// ---------------------------------------------------------------- 計算

interface Deductions {
  incomeTax: number;
  resident: number;
  humanDiff: number;
  basicIncomeTax: number;
}

function deductionsFor(input: HaitoInput, totalIncome: number): Deductions {
  const spouse = spouseDeduction(input.spouse, totalIncome);
  let personalIT = spouse.incomeTax;
  let personalRT = spouse.residentTax;
  let humanDiff = BASIC_DEDUCTION_DIFF + spouse.diff;
  const counts: [keyof typeof DEPENDENT_DEDUCTION, number][] = [
    ['general', count(input.dependentsGeneral)],
    ['specific', count(input.dependentsSpecific)],
    ['elderly', count(input.dependentsElderly)],
  ];
  for (const [key, n] of counts) {
    const d = DEPENDENT_DEDUCTION[key];
    personalIT += d.incomeTax * n;
    personalRT += d.residentTax * n;
    humanDiff += d.diff * n;
  }
  const common = amount(input.socialInsurance) + amount(input.otherDeductions);
  const basicIncomeTax = basicDeductionIncomeTax(totalIncome);
  return {
    incomeTax: common + basicIncomeTax + personalIT,
    resident: common + basicDeductionResidentTax(totalIncome) + personalRT,
    humanDiff,
    basicIncomeTax,
  };
}

/** 住民税の非課税判定の人数（同一生計配偶者＋扶養親族＋16歳未満の子） */
export function dependentsForHikazei(input: HaitoInput): number {
  return (
    (input.spouse === 'none' ? 0 : 1) +
    count(input.dependentsGeneral) +
    count(input.dependentsSpecific) +
    count(input.dependentsElderly) +
    count(input.under16)
  );
}

/** 1つの「所得の並び」に対する税額（申告不要の基準計算と、申告する2方式で共用） */
interface TaxCalc {
  totalIncome: number;
  basicIncomeTax: number;
  taxableIncomeTax: number;
  taxableResident: number;
  incomeTax: number;
  dividendCreditIncomeTax: number;
  shotokuwari: number;
  dividendCreditResident: number;
  kintowari: number;
  resident: number;
  kintowariFree: boolean;
  shotokuwariFree: boolean;
}

function computeTaxes(
  input: HaitoInput,
  general: number,
  separate: number,
  eligible: number,
): TaxCalc {
  const totalIncome = general + separate;
  const ded = deductionsFor(input, totalIncome);

  // 所得控除は総所得金額から先に引き、残りを分離課税の配当所得から引く（所得税法87条・措置法8条の4第3項）
  const tgIT = floorTo1000(general - ded.incomeTax);
  const tsIT = floorTo1000(separate - Math.max(0, ded.incomeTax - general));
  const grossIT = incomeTaxAmount(tgIT) + Math.floor(tsIT * SEPARATE_INCOME_TAX_RATE);
  const creditIT = Math.min(grossIT, dividendCredit(tgIT + tsIT, eligible, DIVIDEND_CREDIT.incomeTax));
  const baseIT = grossIT - creditIT;
  const incomeTax = baseIT + Math.floor(baseIT * SURTAX_RATE);

  const tgRT = floorTo1000(general - ded.resident);
  const tsRT = floorTo1000(separate - Math.max(0, ded.resident - general));
  const lim = limits({ dependents: dependentsForHikazei(input), kyuchi: input.kyuchi });
  const kintowariFree = totalIncome <= lim.kintowari;
  // 本ツールの入力では合計所得金額＝総所得金額等（繰越控除を扱わないため）
  const shotokuwariFree = totalIncome <= lim.shotokuwari;
  let shotokuwari = 0;
  let creditRT = 0;
  if (!shotokuwariFree) {
    const grossRT = Math.floor(tgRT * RESIDENT_RATE) + Math.floor(tsRT * SEPARATE_RESIDENT_RATE);
    const adj = Math.min(grossRT, adjustmentDeduction(tgRT, ded.humanDiff, totalIncome));
    creditRT = Math.min(grossRT - adj, dividendCredit(tgRT + tsRT, eligible, DIVIDEND_CREDIT.resident));
    shotokuwari = grossRT - adj - creditRT;
  }
  const kintowari = kintowariFree ? 0 : KINTOWARI_STANDARD + SHINRIN_KANKYO_ZEI;

  return {
    totalIncome,
    basicIncomeTax: ded.basicIncomeTax,
    taxableIncomeTax: tgIT + tsIT,
    taxableResident: tgRT + tsRT,
    incomeTax,
    dividendCreditIncomeTax: creditIT,
    shotokuwari,
    dividendCreditResident: creditRT,
    kintowari,
    resident: shotokuwari + kintowari,
    kintowariFree,
    shotokuwariFree,
  };
}

export interface MethodResult {
  method: Method;
  /** 合計所得金額（配当を申告すれば配当所得も入る） */
  totalIncome: number;
  /** 所得税の基礎控除 */
  basicDeductionIncomeTax: number;
  /** 所得税（復興特別所得税を含む。ほかの所得の分も含む。申告不要は源泉徴収分を足した額） */
  incomeTax: number;
  /** 住民税（所得割＋均等割＋森林環境税。ほかの所得の分も含む。申告不要は源泉徴収分を足した額） */
  resident: number;
  /** うち均等割＋森林環境税 */
  kintowari: number;
  /** 配当控除（所得税・住民税） */
  dividendCreditIncomeTax: number;
  dividendCreditResident: number;
  /** 配当から源泉徴収された額（所得税・住民税） */
  withheldIncomeTax: number;
  withheldResident: number;
  /** 戻る額（－は追加で払う額）。所得税・住民税・合計 */
  refundIncomeTax: number;
  refundResident: number;
  refund: number;
  /** 税の合計（所得税＋住民税） */
  totalTax: number;
  /** 住民税が非課税（均等割もかからない）か */
  residentFree: boolean;
}

export interface HaitoWarnings {
  /** 方式ごとの所得税の基礎控除の減少（減らないなら null） */
  basicDeductionLoss: Record<Method, { before: number; after: number; threshold: number } | null>;
  /** 方式ごとの合計所得金額の増加 */
  incomeIncrease: Record<Method, number>;
  /** 申告すると住民税が非課税から課税に変わる方式 */
  residentBecomesTaxed: Record<Method, boolean>;
  /** 申告すると家族の扶養の所得要件を超える方式と、超える要件 */
  familyThresholds: Record<Method, { limit: number; label: string }[]>;
  /** 譲渡損失を入れた（総合課税では損益通算できない） */
  lossNotOffsetInComprehensive: boolean;
}

export interface HaitoResult {
  methods: Record<Method, MethodResult>;
  /** いちばん税の合計が少ない方式（同額なら 申告不要 → 申告分離 → 総合 の順で先のもの） */
  best: Method;
  /** best が申告不要より少ない額（0 なら申告不要と同じ） */
  savingVsNone: number;
  /** ほかの所得だけの合計所得金額 */
  otherIncome: number;
  warnings: HaitoWarnings;
}

/** 合計所得金額 489万円・655万円 などの段差のうち、before → after でまたいだもの */
function crossedBasicStep(before: number, after: number): number {
  for (const t of [4_890_000, 6_550_000, 23_500_000, 24_000_000, 24_500_000, 25_000_000]) {
    if (before <= t && after > t) return t;
  }
  return 0;
}

export function normalizeInput(input: HaitoInput): HaitoInput {
  const dividend = amount(input.dividend);
  return {
    ...input,
    dividend,
    dividendNonEligible: Math.min(dividend, amount(input.dividendNonEligible)),
    otherIncome: amount(input.otherIncome),
    salary: amount(input.salary),
    pension: amount(input.pension),
    socialInsurance: amount(input.socialInsurance),
    otherDeductions: amount(input.otherDeductions),
    capitalLoss: amount(input.capitalLoss),
    dependentsGeneral: count(input.dependentsGeneral),
    dependentsSpecific: count(input.dependentsSpecific),
    dependentsElderly: count(input.dependentsElderly),
    under16: count(input.under16),
    kyuchi: ([1, 2, 3] as const).includes(input.kyuchi) ? input.kyuchi : 1,
  };
}

export function compare(raw: HaitoInput): HaitoResult {
  const input = normalizeInput(raw);
  const d = input.dividend;
  const eligible = d - input.dividendNonEligible;
  const separateDividend = Math.max(0, d - input.capitalLoss);
  const w = withholding(d);

  const otherBase = otherIncomeOf(input);
  const base = computeTaxes(input, otherBase, 0, 0);
  const sep = computeTaxes(input, otherIncomeOf(input, separateDividend), separateDividend, 0);
  const comp = computeTaxes(input, otherIncomeOf(input, d) + d, 0, eligible);

  const filed = (method: Method, c: TaxCalc): MethodResult => {
    const refundIncomeTax = w.incomeTax - (c.incomeTax - base.incomeTax);
    const refundResident = w.resident - (c.resident - base.resident);
    return {
      method,
      totalIncome: c.totalIncome,
      basicDeductionIncomeTax: c.basicIncomeTax,
      incomeTax: c.incomeTax,
      resident: c.resident,
      kintowari: c.kintowari,
      dividendCreditIncomeTax: c.dividendCreditIncomeTax,
      dividendCreditResident: c.dividendCreditResident,
      withheldIncomeTax: w.incomeTax,
      withheldResident: w.resident,
      refundIncomeTax,
      refundResident,
      refund: refundIncomeTax + refundResident,
      totalTax: c.incomeTax + c.resident,
      residentFree: c.kintowariFree,
    };
  };

  const methods: Record<Method, MethodResult> = {
    none: {
      method: 'none',
      totalIncome: base.totalIncome,
      basicDeductionIncomeTax: base.basicIncomeTax,
      incomeTax: base.incomeTax + w.incomeTax,
      resident: base.resident + w.resident,
      kintowari: base.kintowari,
      dividendCreditIncomeTax: 0,
      dividendCreditResident: 0,
      withheldIncomeTax: w.incomeTax,
      withheldResident: w.resident,
      refundIncomeTax: 0,
      refundResident: 0,
      refund: 0,
      totalTax: base.incomeTax + base.resident + w.incomeTax + w.resident,
      residentFree: base.kintowariFree,
    },
    separate: filed('separate', sep),
    comprehensive: filed('comprehensive', comp),
  };

  let best: Method = 'none';
  for (const m of METHODS) {
    if (methods[m].totalTax < methods[best].totalTax) best = m;
  }

  const warnings: HaitoWarnings = {
    basicDeductionLoss: { none: null, separate: null, comprehensive: null },
    incomeIncrease: { none: 0, separate: 0, comprehensive: 0 },
    residentBecomesTaxed: { none: false, separate: false, comprehensive: false },
    familyThresholds: { none: [], separate: [], comprehensive: [] },
    lossNotOffsetInComprehensive: input.capitalLoss > 0 && d > 0,
  };
  const family = input.familyDependent !== 'no';
  for (const m of ['separate', 'comprehensive'] as const) {
    const r = methods[m];
    const before = base.basicIncomeTax;
    const after = r.basicDeductionIncomeTax;
    warnings.basicDeductionLoss[m] =
      after < before ? { before, after, threshold: crossedBasicStep(base.totalIncome, r.totalIncome) } : null;
    warnings.incomeIncrease[m] = Math.max(0, r.totalIncome - base.totalIncome);
    warnings.residentBecomesTaxed[m] = base.kintowariFree && !r.residentFree;
    warnings.familyThresholds[m] = family
      ? FAMILY_THRESHOLDS.filter((t) => base.totalIncome <= t.limit && r.totalIncome > t.limit)
      : [];
  }

  return {
    methods,
    best,
    savingVsNone: methods.none.totalTax - methods[best].totalTax,
    otherIncome: otherBase,
    warnings,
  };
}

/** 警告の帯が出るか（計測の variant に使う。入力値は送らない） */
export function warningVariant(r: HaitoResult): 'basic-step' | 'income-up' | 'none' {
  if (r.warnings.basicDeductionLoss.comprehensive || r.warnings.basicDeductionLoss.separate) return 'basic-step';
  if (r.warnings.incomeIncrease.comprehensive > 0) return 'income-up';
  return 'none';
}

// ---------------------------------------------------------------- 早見表

/** 早見表の配当（年額・円） */
export const HAYAMIHYO_DIVIDENDS: readonly number[] = [100_000, 300_000, 500_000, 1_000_000];

/** 早見表のほかの課税所得（所得税の課税総所得金額・円） */
export const HAYAMIHYO_TAXABLE: readonly number[] = [
  1_000_000, 1_950_000, 3_300_000, 5_000_000, 6_950_000, 9_000_000, 12_000_000,
];

/**
 * ほかの課税所得（所得税）が taxable になる合計所得金額。所得控除は基礎控除だけとする。
 * 基礎控除が合計所得で段差になるので、段ごとに試して辻褄の合うものを選ぶ。
 */
export function otherIncomeForTaxable(taxable: number): number {
  for (const b of [1_040_000, 670_000, 620_000]) {
    const income = taxable + b;
    if (basicDeductionIncomeTax(income) === b) return income;
  }
  return taxable + 620_000;
}

export interface HayamihyoRow {
  taxable: number;
  /** 配当ごとの「総合課税 − 申告不要」の税の合計の差（マイナスなら総合課税のほうが少ない） */
  diffs: number[];
}

export function hayamihyo(): HayamihyoRow[] {
  return HAYAMIHYO_TAXABLE.map((taxable) => ({
    taxable,
    diffs: HAYAMIHYO_DIVIDENDS.map((dividend) => {
      const r = compare({ ...DEFAULT_INPUT, dividend, otherIncome: otherIncomeForTaxable(taxable) });
      return r.methods.comprehensive.totalTax - r.methods.none.totalTax;
    }),
  }));
}
