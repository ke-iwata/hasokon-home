/**
 * 住民税 計算機（令和8年度・令和9年度）
 *
 * 仕様: docs/features/juminzei-keisan.md
 *
 * 給与・年金・副業の所得と所得控除・税額控除から、住民税（所得割＋均等割）を
 * 決定通知書の欄と同じ内訳で出す。年度を入れ替えて同じ入力で並べられる。
 *
 * ■ このファイルは部品を持たない（同じ計算を2か所に書かない）
 * - 給与所得（別表第五）・公的年金等控除・所得金額調整控除・非課税の判定・年度の規則
 *   → lib/juminzei-hikazei.ts（NENDO_RULES・nenkinShotoku・shotokuChoseiKojo・statusByTotal）
 * - 住民税の基礎控除・人的控除と「人的控除の差」・調整控除・住宅ローン控除の住民税側の限度額
 *   → lib/furusato-nozei.ts
 * - 所得税の配偶者（特別）控除・特定親族特別控除・年分ごとの控除 → lib/nenmatsu-chosei.ts
 * - 生命保険料控除 → lib/seimei-hokenryo-kojo.ts／社会保険料の概算 → lib/hatarakizon.ts（手取り計算機と同じ）
 *
 * ■ 法的根拠（e-Gov 法令API の現行版で確認。2026-12-18）
 * - 所得割の税率：市町村 6%・道府県 4%（地方税法 314条の3・35条）。
 *   指定都市は 8%・2%（同法 附則・地方税法 37条の2 等の読み替え）。合計はどちらも10%
 * - 均等割：標準 市町村 3,000円・道府県 1,000円（310条・38条）＋ 森林環境税 1,000円
 *   （森林環境税及び森林環境譲与税に関する法律。令和6年度から）
 * - 人的控除：314条の2（基礎控除43万円は同 第2項）
 * - 調整控除：314条の6（市町村 3%・道府県 2%。指定都市は 4%・1%）
 * - 寄附金税額控除：314条の7（基本分 6%・4%。特例分は所得割の20%が上限。
 *   特例分の割合は「課税総所得金額 − 人的控除差調整額」に応じた 90% − 所得税率 × 1.021）。
 *   申告特例控除（ワンストップ）は 附則 5条の7
 * - 住宅借入金等特別税額控除：附則 5条の4の2（所得税で引ききれない分を、課税総所得金額等の5%・上限97,500円まで）
 * - 非課税：295条・附則 3条の3（lib/juminzei-hikazei.ts）
 * - 特別徴収の月割り：321条の5（12分の1の100円未満の端数は6月分に寄せる）
 *
 * ■ 端数
 * - 課税標準額（課税総所得金額）は1,000円未満切り捨て
 * - 所得割は市町村分・道府県分を**別々に**計算して、それぞれ100円未満切り捨て。
 *   10%を一度に掛けた額とは最大200円弱ずれる（テストで固定）
 *
 * ■ 対象外
 * 分離課税（株式の譲渡・申告分離の配当・土地建物の譲渡・退職所得）、配当控除・外国税額控除、
 * 自治体ごとの超過課税（均等割は任意の上乗せ欄だけ）、定額減税（令和6年度で終了）。
 *
 * 【データ更新箇所】このファイルに持つのは均等割の標準額（KINTOWARI）・税率の内訳（RATES）・
 * 令和8年度を選択肢から下ろす日（R8_SELECTABLE_UNTIL）だけ。控除の額は上の各ファイル。
 */

import {
  BASIC_DEDUCTION_DIFF,
  BASIC_LIMIT_RATE,
  DEPENDENT_DEDUCTION,
  DISABILITY_DEDUCTION,
  DOKYO_ROSHIN_DEDUCTION,
  INCOME_TAX_LIMIT_RATE,
  RECONSTRUCTION_RATE,
  SELF_PAY,
  SPECIAL_CAP_FIXED,
  SPECIAL_CAP_RATE,
  STATUS_DEDUCTION,
  adjustmentBase,
  basicDeductionResidentTax,
  housingLoanResidentCap,
  incomeTaxAmount,
  incomeTaxRate,
  specialRelativeDeductionResident,
  spouseDeduction,
  spouseSpecialDeductionResident,
  type HousingLoanTier,
  type PersonalDeduction,
  type TaxYear,
} from '@/lib/furusato-nozei';
import { calcPremiums } from '@/lib/hatarakizon';
import {
  NENDO_RULES,
  incomeYearOfNendo,
  nenkinShotoku,
  shotokuChoseiKojo,
  statusByTotal,
  type Kyuchi,
  type Nendo,
  type Status,
} from '@/lib/juminzei-hikazei';
import {
  RULES_R7,
  RULES_R8,
  specialRelativeDeductionFor,
  spouseDeductionFor,
  type YearRules,
} from '@/lib/nenmatsu-chosei';
import { kojoJuminzei, kojoShotokuzei } from '@/lib/seimei-hokenryo-kojo';

export type { Nendo, HousingLoanTier };

// ---------------------------------------------------------------- 定数

/** 入力の上限（円）。URL のクエリもこれで丸める */
export const MAX_YEN = 100_000_000;

/** 均等割の標準額（円）。【データ更新箇所】 */
export const KINTOWARI = {
  /** 市町村民税（地方税法 310条） */
  city: 3_000,
  /** 道府県民税（同 38条） */
  pref: 1_000,
  /** 森林環境税（令和6年度から。国税だが住民税の均等割と一緒に徴収される） */
  forest: 1_000,
} as const;

/** 税率の内訳（％。整数で持って小数の誤差を避ける） */
export const RATES = {
  normal: { city: 6, pref: 4, adjCity: 3, adjPref: 2, shareCity: 3, sharePref: 2 },
  seirei: { city: 8, pref: 2, adjCity: 4, adjPref: 1, shareCity: 4, sharePref: 1 },
} as const;

/** 画面で選べる年度（新しい順） */
export const NENDOS: readonly Nendo[] = ['R9', 'R8'];

/**
 * 令和8年度を選択肢に残す最後の日。令和9年度の通知書が届き終わる 2027-07-01 に下ろす
 * （仕様書の **状態** 行。過ぎると tests/juminzei-keisan.test.ts が落ちて知らせる）
 */
export const R8_SELECTABLE_UNTIL = '2027-06-30';

/**
 * 寡婦控除・ひとり親控除の所得要件（本人の合計所得金額。地方税法 292条1項11号・12号、所得税法 2条1項30号・31号）
 * 【データ更新箇所】
 */
export const HITORIOYA_INCOME_MAX = 5_000_000;

/**
 * 勤労学生控除の所得要件（合計所得金額 85万円以下〔令和7年分・令和8年度から。それまでは75万円〕、
 * かつ給与所得等〔勤労による所得〕以外の所得が10万円以下。地方税法 292条1項13号、所得税法 2条1項32号）
 * 【データ更新箇所】
 */
export const STUDENT_INCOME_MAX = 850_000;
export const STUDENT_OTHER_INCOME_MAX = 100_000;

/** 所得税の年分ごとの控除（年度 → 所得の年の YearRules） */
const INCOME_TAX_RULES: Record<Nendo, YearRules> = { R8: RULES_R7, R9: RULES_R8 };

// ---------------------------------------------------------------- 入力

export type SpouseKind = 'none' | 'general' | 'elderly';
export type SelfDisability = 'none' | 'general' | 'special';
export type HitorioyaKind = 'none' | 'kafu' | 'hitorioyaMother' | 'hitorioyaFather';

export interface JuminzeiInput {
  nendo: Nendo;
  /** 給与収入（年額・額面） */
  salary: number;
  /** 公的年金等の収入 */
  pension: number;
  /** 所得の年の12月31日時点で65歳以上か（公的年金等控除） */
  over65: boolean;
  /** その他の所得（副業の雑所得・事業所得など。収入ではなく所得＝経費を引いた後） */
  otherIncome: number;
  /** 社会保険料（年額）。null なら給与から概算（手取り計算機と同じ） */
  socialInsurance: number | null;
  /** 40〜64歳（社会保険料の概算に介護保険料を入れる） */
  kaigo: boolean;
  /** 生命保険料の年間の支払額：一般（新・旧）・介護医療・個人年金（新・旧）。旧は2011年までの契約 */
  lifeIppan: number;
  lifeIppanOld: number;
  lifeKaigo: number;
  lifeNenkin: number;
  lifeNenkinOld: number;
  /** 地震保険料の年間の支払額 */
  earthquake: number;
  /** 医療費控除の額（控除額そのもの。所得税と同じ額） */
  medical: number;
  /** iDeCo などの小規模企業共済等掛金 */
  ideco: number;
  spouse: SpouseKind;
  /** 配偶者の給与収入（配偶者控除か配偶者特別控除かを決める） */
  spouseSalary: number;
  /** 一般の扶養親族（16〜18歳・23〜69歳）の人数 */
  dependentsGeneral: number;
  /** 老人扶養親族（70歳以上・同居老親等を除く）の人数 */
  dependentsElderly: number;
  /** 同居老親等の人数 */
  dependentsDokyoRoshin: number;
  /** 16歳未満の子の人数（控除は無いが、非課税の判定の人数に数える） */
  childrenUnder16: number;
  /** 19〜22歳の子（親族）ごとの給与収入 */
  children1922: number[];
  selfDisability: SelfDisability;
  /** 障害者である同一生計配偶者・扶養親族の人数（一般・特別・同居特別） */
  familyDisabled: number;
  familyDisabledSpecial: number;
  familyDisabledSpecialCohabiting: number;
  hitorioya: HitorioyaKind;
  student: boolean;
  /** ふるさと納税の寄附額（年間） */
  donation: number;
  /** ワンストップ特例を使う（確定申告をしない） */
  onestop: boolean;
  /** 住宅ローン控除のうち、所得税で引ききれなかった額 */
  housingLoanRemaining: number;
  housingLoanTier: HousingLoanTier;
  /** お住まいの自治体の均等割の上乗せ（円・任意） */
  kintowariExtra: number;
  /** 指定都市に住んでいる */
  seirei: boolean;
  /** 生活保護の級地（均等割の非課税の線だけに効く） */
  kyuchi: Kyuchi;
}

export const DEFAULT_INPUT: JuminzeiInput = {
  nendo: 'R9',
  salary: 4_000_000,
  pension: 0,
  over65: false,
  otherIncome: 0,
  socialInsurance: null,
  kaigo: false,
  lifeIppan: 0,
  lifeIppanOld: 0,
  lifeKaigo: 0,
  lifeNenkin: 0,
  lifeNenkinOld: 0,
  earthquake: 0,
  medical: 0,
  ideco: 0,
  spouse: 'none',
  spouseSalary: 0,
  dependentsGeneral: 0,
  dependentsElderly: 0,
  dependentsDokyoRoshin: 0,
  childrenUnder16: 0,
  children1922: [],
  selfDisability: 'none',
  familyDisabled: 0,
  familyDisabledSpecial: 0,
  familyDisabledSpecialCohabiting: 0,
  hitorioya: 'none',
  student: false,
  donation: 0,
  onestop: true,
  housingLoanRemaining: 0,
  housingLoanTier: 'rate5',
  kintowariExtra: 0,
  seirei: false,
  kyuchi: 1,
};

/** 金額を 0〜MAX_YEN の整数に丸める（NaN・負数・上限超え） */
export function clampYen(v: number): number {
  return Number.isFinite(v) ? Math.min(MAX_YEN, Math.max(0, Math.floor(v))) : 0;
}

const clampCount = (v: number) => (Number.isFinite(v) ? Math.min(10, Math.max(0, Math.floor(v))) : 0);

const floorTo1000 = (v: number) => Math.max(0, Math.floor(v / 1000) * 1000);
const floorTo100 = (v: number) => Math.max(0, Math.floor(v / 100) * 100);

// ---------------------------------------------------------------- 結果

/** 所得控除の1行（決定通知書の「所得控除額」の内訳） */
export interface DeductionLine {
  key: string;
  label: string;
  /** 住民税の額 */
  resident: number;
  /** 所得税の額（比較用） */
  incomeTax: number;
}

/** 市町村分・道府県分それぞれの計算 */
export interface PartResult {
  /** 税率（％） */
  rate: number;
  /** 算出税額（課税標準額 × 税率。円未満切り捨て） */
  gross: number;
  /** 調整控除 */
  adjustment: number;
  /** 住宅借入金等特別税額控除 */
  housingLoan: number;
  /** 寄附金税額控除（基本分＋特例分＋申告特例控除） */
  donation: number;
  /** 所得割額（100円未満切り捨て） */
  levy: number;
}

export type ChildClass = 'specific' | 'specialRelative' | 'none';

export interface ChildResult {
  salary: number;
  total: number;
  kind: ChildClass;
  resident: number;
  incomeTax: number;
}

export interface JuminzeiResult {
  nendo: Nendo;
  status: Status;
  /** 障害者・ひとり親・寡婦の135万円の基準で非課税になったか */
  bySpecial: boolean;
  /** 非課税の判定に数えた人数（同一生計配偶者・扶養親族。16歳未満を含む） */
  hikazeiDependents: number;
  income: {
    /** 給与所得（所得金額調整控除の後） */
    kyuyo: number;
    /** 給与所得（所得金額調整控除の前） */
    kyuyoRaw: number;
    nenkin: number;
    chosei: number;
    other: number;
    /** 総所得金額（＝合計所得金額） */
    total: number;
  };
  socialInsurance: number;
  socialInsuranceEstimated: boolean;
  deductions: DeductionLine[];
  /** 所得控除額合計（住民税） */
  deductionTotal: number;
  /** 課税標準額（1,000円未満切り捨て） */
  taxable: number;
  /** 調整控除に使う人的控除の差の合計 */
  humanDiff: number;
  city: PartResult;
  pref: PartResult;
  /** 算出税額（市町村分＋道府県分） */
  gross: number;
  adjustment: number;
  /** 税額控除額（住宅ローン＋寄附金） */
  taxCredit: number;
  /** 所得割額 */
  shotokuwari: number;
  /** 10%を一度に掛けて最後に100円未満を切り捨てた場合の所得割（端数のずれの説明用） */
  shotokuwariOneShot: number;
  kintowari: { city: number; pref: number; forest: number; extra: number; total: number };
  /** 年額（所得割＋均等割） */
  annual: number;
  donation: {
    amount: number;
    basic: number;
    special: number;
    onestop: number;
    /** 特例分が所得割の20%で頭打ちになったか */
    specialCapped: boolean;
    /** 特例分の割合（90% − 所得税率 × 1.021） */
    specialRatio: number;
    /** 実際に住民税から引けた額（所得割を超えた分は引けない） */
    applied: number;
  };
  housingLoan: { remaining: number; cap: number; applied: number };
  incomeTax: {
    deductionTotal: number;
    taxable: number;
    basicDeduction: number;
    /** 所得税（復興特別所得税等を含む・住宅ローン控除の前・100円未満切り捨て） */
    amount: number;
  };
  /** 所得税は0円なのに住民税はかかる帯か */
  incomeTaxZeroBand: boolean;
  children: ChildResult[];
  /** 選ばれたが所得要件を満たさず、控除を入れなかったもの */
  ineligible: ('hitorioya' | 'student')[];
  /** 特別徴収：6月分と7月〜翌5月の各月 */
  tokucho: { june: number; monthly: number };
  /** 普通徴収の目安：第1期と第2〜4期の各期 */
  futsu: { first: number; rest: number };
}

// ---------------------------------------------------------------- 計算

/** 特別徴収の月割り（地方税法 321条の5。12分の1の100円未満の端数を6月分に寄せる） */
export function tokuchoSplit(annual: number): { june: number; monthly: number } {
  const a = Math.max(0, Math.floor(annual));
  const monthly = Math.floor(a / 12 / 100) * 100;
  return { june: a - monthly * 11, monthly };
}

/** 普通徴収の4回払いの目安（第2〜4期を千円未満切り捨ての同額にし、端数を第1期に寄せる） */
export function futsuSplit(annual: number): { first: number; rest: number } {
  const a = Math.max(0, Math.floor(annual));
  const rest = Math.floor(a / 4 / 1000) * 1000;
  return { first: a - rest * 3, rest };
}

/** 19〜22歳の子が特定扶養親族か特定親族特別控除か（年度ごと） */
export function classifyChild(salary: number, nendo: Nendo): ChildResult {
  const rule = NENDO_RULES[nendo];
  const s = clampYen(salary);
  const total = s > 0 ? rule.salaryIncome(s) : 0;
  if (total <= rule.dependentIncomeMax) {
    const d = DEPENDENT_DEDUCTION.specific;
    return { salary: s, total, kind: 'specific', resident: d.residentTax, incomeTax: d.incomeTax };
  }
  const resident = specialRelativeDeductionResident(total, rule.dependentIncomeMax);
  const incomeTax = specialRelativeDeductionFor(s, INCOME_TAX_RULES[nendo]);
  return { salary: s, total, kind: resident > 0 || incomeTax > 0 ? 'specialRelative' : 'none', resident, incomeTax };
}

/** 特例分の割合（地方税法 314条の7 第11項。所得税率は「課税総所得金額 − 人的控除差調整額」で決まる） */
export function specialRatio(taxableResident: number, humanDiff: number, basicIncomeTax: number): {
  ratio: number;
  incomeTaxRate: number;
} {
  const adjust = humanDiff + Math.max(0, basicIncomeTax - 480_000);
  const x = taxableResident - adjust;
  // 0円以上なら速算表（195万円以下は5%）、マイナスなら90%（所得税率0として扱う）
  const rate = x < 0 ? 0 : x === 0 ? 0.05 : incomeTaxRate(x);
  return { ratio: 0.9 - rate * RECONSTRUCTION_RATE, incomeTaxRate: rate };
}

function normalize(input: JuminzeiInput): JuminzeiInput {
  return {
    ...input,
    salary: clampYen(input.salary),
    pension: clampYen(input.pension),
    otherIncome: clampYen(input.otherIncome),
    socialInsurance: input.socialInsurance === null ? null : clampYen(input.socialInsurance),
    lifeIppan: clampYen(input.lifeIppan),
    lifeIppanOld: clampYen(input.lifeIppanOld),
    lifeKaigo: clampYen(input.lifeKaigo),
    lifeNenkin: clampYen(input.lifeNenkin),
    lifeNenkinOld: clampYen(input.lifeNenkinOld),
    earthquake: clampYen(input.earthquake),
    medical: clampYen(input.medical),
    ideco: clampYen(input.ideco),
    spouseSalary: clampYen(input.spouseSalary),
    dependentsGeneral: clampCount(input.dependentsGeneral),
    dependentsElderly: clampCount(input.dependentsElderly),
    dependentsDokyoRoshin: clampCount(input.dependentsDokyoRoshin),
    childrenUnder16: clampCount(input.childrenUnder16),
    children1922: input.children1922.slice(0, 10).map(clampYen),
    familyDisabled: clampCount(input.familyDisabled),
    familyDisabledSpecial: clampCount(input.familyDisabledSpecial),
    familyDisabledSpecialCohabiting: clampCount(input.familyDisabledSpecialCohabiting),
    donation: clampYen(input.donation),
    housingLoanRemaining: clampYen(input.housingLoanRemaining),
    kintowariExtra: Math.min(100_000, clampYen(input.kintowariExtra)),
  };
}

/** 住民税を計算する */
export function calcJuminzei(raw: JuminzeiInput): JuminzeiResult {
  const input = normalize(raw);
  const { nendo } = input;
  const rule = NENDO_RULES[nendo];
  const itRules = INCOME_TAX_RULES[nendo];
  const rates = input.seirei ? RATES.seirei : RATES.normal;

  // ---- 所得（給与所得は別表第五。年金は「年金以外の合計所得」で控除が変わる）
  const kyuyoRaw = input.salary > 0 ? rule.salaryIncome(input.salary) : 0;
  const nenkin = nenkinShotoku(input.pension, input.over65, kyuyoRaw + input.otherIncome);
  const chosei = shotokuChoseiKojo(kyuyoRaw, nenkin);
  const kyuyo = kyuyoRaw - chosei;
  const other = input.otherIncome;
  const total = kyuyo + nenkin + other;

  // ---- 家族の区分
  const spouseTotal = input.spouse === 'none' ? 0 : input.spouseSalary > 0 ? rule.salaryIncome(input.spouseSalary) : 0;
  const isDependentSpouse = input.spouse !== 'none' && spouseTotal <= rule.dependentIncomeMax;
  const children = input.children1922.map((s) => classifyChild(s, nendo));
  const specificCount = children.filter((c) => c.kind === 'specific').length;

  // ---- 非課税の判定（juminzei-hikazei と同じ線）
  const hikazeiDependents =
    (isDependentSpouse ? 1 : 0) +
    input.dependentsGeneral +
    input.dependentsElderly +
    input.dependentsDokyoRoshin +
    input.childrenUnder16 +
    specificCount;
  // 寡婦・ひとり親・勤労学生は所得要件を満たさなければ控除も非課税の扱いも無い（#638 レビュー）
  const hitorioyaOk = input.hitorioya !== 'none' && total <= HITORIOYA_INCOME_MAX;
  // 勤労による所得以外（年金・その他の所得）が10万円以下。副業の雑所得も「その他」に入るので保守側に倒す
  const studentOk = input.student && total <= STUDENT_INCOME_MAX && nenkin + other <= STUDENT_OTHER_INCOME_MAX;
  const ineligible: ('hitorioya' | 'student')[] = [];
  if (input.hitorioya !== 'none' && !hitorioyaOk) ineligible.push('hitorioya');
  if (input.student && !studentOk) ineligible.push('student');
  const special = input.selfDisability !== 'none' || hitorioyaOk;
  const st = statusByTotal(total, { dependents: hikazeiDependents, kyuchi: input.kyuchi, special });

  // ---- 所得控除
  const socialInsuranceEstimated = input.socialInsurance === null;
  const socialInsurance = socialInsuranceEstimated
    ? input.salary > 0
      ? calcPremiums(input.salary, input.kaigo).total
      : 0
    : (input.socialInsurance ?? 0);

  const lifePayments = {
    ippanNew: input.lifeIppan,
    ippanOld: input.lifeIppanOld,
    kaigo: input.lifeKaigo,
    nenkinNew: input.lifeNenkin,
    nenkinOld: input.lifeNenkinOld,
  };
  const lifeResident = kojoJuminzei(lifePayments).total;
  const lifeIncomeTax = kojoShotokuzei({
    ...lifePayments,
    year: incomeYearOfNendo(nendo),
    under23: input.childrenUnder16 > 0 || input.children1922.length > 0,
  }).total;

  const lines: DeductionLine[] = [];
  const add = (key: string, label: string, resident: number, incomeTax: number) => {
    if (resident > 0 || incomeTax > 0) lines.push({ key, label, resident, incomeTax });
  };
  let humanDiff = BASIC_DEDUCTION_DIFF;
  const addPersonal = (key: string, label: string, d: PersonalDeduction, n = 1) => {
    if (n <= 0) return;
    add(key, label, d.residentTax * n, d.incomeTax * n);
    humanDiff += d.diff * n;
  };

  add('social', '社会保険料控除', socialInsurance, socialInsurance);
  add('ideco', '小規模企業共済等掛金控除（iDeCo など）', input.ideco, input.ideco);
  add('life', '生命保険料控除', lifeResident, lifeIncomeTax);
  add('earthquake', '地震保険料控除', Math.min(Math.floor(input.earthquake / 2), 25_000), Math.min(input.earthquake, 50_000));
  add('medical', '医療費控除', input.medical, input.medical);

  // 配偶者
  if (input.spouse !== 'none') {
    const it = spouseDeductionFor({ spouse: input.spouse, spouseIncome: input.spouseSalary, totalIncome: total, rules: itRules });
    if (isDependentSpouse) {
      const d = spouseDeduction(input.spouse, total);
      add('spouse', input.spouse === 'elderly' ? '配偶者控除（老人）' : '配偶者控除', d.residentTax, it.amount);
      humanDiff += d.diff;
    } else {
      // 配偶者特別控除。人的控除の差は0（ファイル冒頭・furusato-nozei.ts の注記）
      add('spouseSpecial', '配偶者特別控除', spouseSpecialDeductionResident(spouseTotal, total), it.amount);
    }
  }

  // 扶養
  addPersonal('general', '扶養控除（一般）', DEPENDENT_DEDUCTION.general, input.dependentsGeneral);
  addPersonal('specific', '扶養控除（特定扶養・19〜22歳）', DEPENDENT_DEDUCTION.specific, specificCount);
  addPersonal('elderly', '扶養控除（老人）', DEPENDENT_DEDUCTION.elderly, input.dependentsElderly);
  addPersonal('dokyo', '扶養控除（同居老親等）', DOKYO_ROSHIN_DEDUCTION, input.dependentsDokyoRoshin);
  const sr = children.filter((c) => c.kind === 'specialRelative');
  add(
    'specialRelative',
    '特定親族特別控除',
    sr.reduce((a, c) => a + c.resident, 0),
    sr.reduce((a, c) => a + c.incomeTax, 0),
  );

  // 障害者・寡婦・ひとり親・勤労学生
  const selfDis = input.selfDisability === 'none' ? 0 : 1;
  const disGeneral = input.familyDisabled + (input.selfDisability === 'general' ? selfDis : 0);
  const disSpecial = input.familyDisabledSpecial + (input.selfDisability === 'special' ? selfDis : 0);
  addPersonal('disabled', '障害者控除', DISABILITY_DEDUCTION.general, disGeneral);
  addPersonal('disabledSpecial', '障害者控除（特別障害者）', DISABILITY_DEDUCTION.special, disSpecial);
  addPersonal(
    'disabledCohabiting',
    '障害者控除（同居特別障害者）',
    DISABILITY_DEDUCTION.specialCohabiting,
    input.familyDisabledSpecialCohabiting,
  );
  if (hitorioyaOk && input.hitorioya !== 'none') {
    addPersonal(
      'hitorioya',
      input.hitorioya === 'kafu' ? '寡婦控除' : 'ひとり親控除',
      STATUS_DEDUCTION[input.hitorioya],
    );
  }
  if (studentOk) addPersonal('student', '勤労学生控除', STATUS_DEDUCTION.student);

  const basicResident = basicDeductionResidentTax(total);
  const basicIncomeTax = itRules.basicDeduction(total);
  add('basic', '基礎控除', basicResident, basicIncomeTax);

  // ふるさと納税：確定申告なら所得税は寄附金控除（所得控除）、住民税は税額控除
  const furusatoDeduction = input.onestop ? 0 : Math.max(0, Math.min(input.donation, Math.floor(total * INCOME_TAX_LIMIT_RATE)) - SELF_PAY);

  const deductionTotal = lines.reduce((a, l) => a + l.resident, 0);
  const deductionTotalIT = lines.reduce((a, l) => a + l.incomeTax, 0) + furusatoDeduction;
  const taxable = floorTo1000(total - deductionTotal);
  const taxableIT = floorTo1000(total - deductionTotalIT);

  // ---- 所得税（比較用・住宅ローン控除の前）
  const incomeTaxAmt = floorTo100(Math.floor(incomeTaxAmount(taxableIT) * RECONSTRUCTION_RATE));

  // ---- 所得割（市町村分・道府県分を別々に）
  const adjBase = adjustmentBase(taxable, humanDiff, total);
  const grossCity = Math.floor((taxable * rates.city) / 100);
  const grossPref = Math.floor((taxable * rates.pref) / 100);
  const adjCity = Math.min(grossCity, Math.floor((adjBase * rates.adjCity) / 100));
  const adjPref = Math.min(grossPref, Math.floor((adjBase * rates.adjPref) / 100));
  const afterAdjCity = grossCity - adjCity;
  const afterAdjPref = grossPref - adjPref;

  // 住宅ローン控除（所得税で引ききれない分。課税総所得金額等の5%・上限97,500円）
  const hlCap = housingLoanResidentCap(taxableIT, input.housingLoanTier);
  const hlUsed = Math.min(input.housingLoanRemaining, hlCap);
  const hlShareCity = Math.floor((hlUsed * rates.shareCity) / 5);
  const hlCity = Math.min(afterAdjCity, hlShareCity);
  const hlPref = Math.min(afterAdjPref, hlUsed - hlShareCity);

  // 寄附金税額控除
  const { ratio } = specialRatio(taxable, humanDiff, basicIncomeTax);
  const base = Math.max(0, input.donation - SELF_PAY);
  const basicBase = Math.max(0, Math.min(input.donation, Math.floor(total * BASIC_LIMIT_RATE)) - SELF_PAY);
  // 令和10年度（2027年の寄附）からの特例分の定額上限。この計算機の年度にはまだ無い
  const fixedCap = SPECIAL_CAP_FIXED[incomeYearOfNendo(nendo) as TaxYear] ?? null;
  const donationPart = (share: number, basicRate: number, afterAdj: number) => {
    const basic = Math.floor((basicBase * basicRate) / 100);
    const specialRaw = Math.floor((base * ratio * share) / 5);
    // 所得割（調整控除の後・住宅ローン控除の前）の20%。整数の％で掛けて小数の誤差を避ける
    let cap = Math.floor((afterAdj * Math.round(SPECIAL_CAP_RATE * 100)) / 100);
    if (fixedCap !== null) cap = Math.min(cap, Math.floor((fixedCap * share) / 5));
    const special = Math.min(specialRaw, cap);
    // 申告特例控除（附則 5条の7）：特例分 ×（所得税率 × 1.021）÷（90% − 所得税率 × 1.021）
    const onestop = input.onestop && ratio < 0.9 ? Math.floor((special * (0.9 - ratio)) / ratio) : 0;
    return { basic, special, onestop, capped: specialRaw > cap };
  };
  const dCity = donationPart(rates.shareCity, rates.city, afterAdjCity);
  const dPref = donationPart(rates.sharePref, rates.pref, afterAdjPref);
  const donCity = Math.min(afterAdjCity - hlCity, dCity.basic + dCity.special + dCity.onestop);
  const donPref = Math.min(afterAdjPref - hlPref, dPref.basic + dPref.special + dPref.onestop);

  const taxed = st.status === 'taxed';
  const part = (rate: number, gross: number, adjustment: number, hl: number, don: number): PartResult =>
    taxed
      ? { rate, gross, adjustment, housingLoan: hl, donation: don, levy: floorTo100(gross - adjustment - hl - don) }
      : { rate, gross: 0, adjustment: 0, housingLoan: 0, donation: 0, levy: 0 };
  const city = part(rates.city, grossCity, adjCity, hlCity, donCity);
  const pref = part(rates.pref, grossPref, adjPref, hlPref, donPref);
  const shotokuwari = city.levy + pref.levy;
  const oneShot = taxed
    ? floorTo100(
        Math.floor(taxable / 10) - (adjCity + adjPref) - (hlCity + hlPref) - (donCity + donPref),
      )
    : 0;

  const kin = st.kintowariFree
    ? { city: 0, pref: 0, forest: 0, extra: 0, total: 0 }
    : {
        city: KINTOWARI.city,
        pref: KINTOWARI.pref,
        forest: KINTOWARI.forest,
        extra: input.kintowariExtra,
        total: KINTOWARI.city + KINTOWARI.pref + KINTOWARI.forest + input.kintowariExtra,
      };
  const annual = shotokuwari + kin.total;

  return {
    nendo,
    status: st.status,
    bySpecial: st.bySpecial,
    hikazeiDependents,
    income: { kyuyo, kyuyoRaw, nenkin, chosei, other, total },
    socialInsurance,
    socialInsuranceEstimated,
    deductions: lines,
    deductionTotal,
    taxable,
    humanDiff,
    city,
    pref,
    gross: city.gross + pref.gross,
    adjustment: city.adjustment + pref.adjustment,
    taxCredit: city.housingLoan + pref.housingLoan + city.donation + pref.donation,
    shotokuwari,
    shotokuwariOneShot: oneShot,
    kintowari: kin,
    annual,
    donation: {
      amount: input.donation,
      basic: taxed ? dCity.basic + dPref.basic : 0,
      special: taxed ? dCity.special + dPref.special : 0,
      onestop: taxed ? dCity.onestop + dPref.onestop : 0,
      specialCapped: taxed && (dCity.capped || dPref.capped),
      specialRatio: ratio,
      applied: city.donation + pref.donation,
    },
    housingLoan: { remaining: input.housingLoanRemaining, cap: hlCap, applied: city.housingLoan + pref.housingLoan },
    incomeTax: {
      deductionTotal: deductionTotalIT,
      taxable: taxableIT,
      basicDeduction: basicIncomeTax,
      amount: incomeTaxAmt,
    },
    incomeTaxZeroBand: incomeTaxAmt === 0 && shotokuwari > 0,
    children,
    ineligible,
    tokucho: tokuchoSplit(annual),
    futsu: futsuSplit(annual),
  };
}

// ---------------------------------------------------------------- 年度の比較

export interface NendoComparison {
  current: JuminzeiResult;
  other: JuminzeiResult;
  /** current − other（プラスなら current のほうが高い） */
  diff: number;
  /** 差の理由（1行ずつ） */
  reasons: string[];
}

const man = (yen: number) => `${(yen / 10_000).toLocaleString('ja-JP')}万円`;

/** 同じ入力で、もう片方の年度と並べる */
export function compareNendo(input: JuminzeiInput): NendoComparison {
  const otherNendo: Nendo = input.nendo === 'R9' ? 'R8' : 'R9';
  const current = calcJuminzei(input);
  const other = calcJuminzei({ ...input, nendo: otherNendo });
  const [r8, r9] = input.nendo === 'R8' ? [current, other] : [other, current];
  const reasons: string[] = [];
  if (r8.income.kyuyoRaw !== r9.income.kyuyoRaw) {
    reasons.push(
      `給与所得控除の最低保障が${man(NENDO_RULES.R8.salaryMin)}→${man(NENDO_RULES.R9.salaryMin)}に上がり、給与所得が${(r8.income.kyuyoRaw - r9.income.kyuyoRaw).toLocaleString('ja-JP')}円下がる`,
    );
  }
  const familyKey = (r: JuminzeiResult) =>
    r.deductions
      .filter((d) => ['spouse', 'spouseSpecial', 'specific', 'specialRelative'].includes(d.key))
      .map((d) => `${d.key}:${d.resident}`)
      .join(',');
  if (familyKey(r8) !== familyKey(r9)) {
    reasons.push(
      `配偶者・扶養親族の所得要件が${man(NENDO_RULES.R8.dependentIncomeMax)}→${man(NENDO_RULES.R9.dependentIncomeMax)}（給与なら${man(NENDO_RULES.R8.dependentSalaryMax)}→${man(NENDO_RULES.R9.dependentSalaryMax)}）に上がり、控除の区分が変わる`,
    );
  }
  if (r8.status !== r9.status) reasons.push('非課税の線（合計所得）は同じでも、給与所得が下がって非課税かどうかが変わる');
  if (reasons.length === 0 && current.annual !== other.annual) {
    reasons.push('所得税の基礎控除の違いで、ふるさと納税・住宅ローン控除の住民税からの控除が変わる');
  }
  return { current, other, diff: current.annual - other.annual, reasons };
}

// ---------------------------------------------------------------- URL のクエリ

export interface QueryInput {
  nendo?: Nendo;
  salary?: number;
  pension?: number;
  over65?: boolean;
}

/**
 * juminzei-hikazei から渡される URL のクエリを読む。数値以外・範囲外は捨てる
 * （Number.isFinite と上限 1億円。値を HTML に差し込まない）
 */
export function parseQuery(search: string): QueryInput {
  const q = new URLSearchParams(search);
  const out: QueryInput = {};
  const nendo = q.get('nendo');
  if (nendo === 'R8' || nendo === 'R9') out.nendo = nendo;
  for (const key of ['salary', 'pension'] as const) {
    const raw = q.get(key);
    if (raw === null || raw.trim() === '') continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0 && n <= MAX_YEN) out[key] = Math.floor(n);
  }
  const o = q.get('over65');
  if (o === '1') out.over65 = true;
  if (o === '0') out.over65 = false;
  return out;
}

/** juminzei-hikazei の結果から、この計算機へ渡すクエリ */
export function buildQuery({ nendo, salary, pension, over65 }: Required<QueryInput>): string {
  const q = new URLSearchParams({
    nendo,
    salary: String(clampYen(salary)),
    pension: String(clampYen(pension)),
    over65: over65 ? '1' : '0',
  });
  return `?${q.toString()}`;
}
