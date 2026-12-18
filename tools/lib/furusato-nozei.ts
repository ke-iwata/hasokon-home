/**
 * ふるさと納税 控除額計算ロジック（令和8年分＝2026年の寄付・令和9年分＝2027年の寄付）
 *
 * ふるさと納税の控除は3階建てで、寄付額から2,000円を引いた額が
 * 次の3つに分かれて戻ってくる（合計すると寄付額 − 2,000円になる）。
 *
 *   1. 所得税からの控除  =（寄付額 − 2,000円）× 所得税率 × 1.021
 *      ※寄付額は総所得金額等の40%が上限
 *   2. 住民税からの控除（基本分） =（寄付額 − 2,000円）× 10%
 *      ※寄付額は総所得金額等の30%が上限
 *   3. 住民税からの控除（特例分） =（寄付額 − 2,000円）×（90% − 所得税率 × 1.021）
 *      ※住民税所得割額の20%が上限。ここを超えると自己負担が2,000円で済まなくなる
 *
 * 3の上限から逆算したものが「控除上限額」。
 *   控除上限額 = 住民税所得割額 × 20% ÷（90% − 所得税率 × 1.021）+ 2,000円
 *
 * 令和9年分（2027年の寄附＝令和10年度分の住民税）からは、特例分に193万円の定額上限が
 * 加わる（道府県民税・市町村民税の合計。令和8年度地方税制改正）。特例分の上限は
 * min(所得割額 × 20%, 193万円) になり、上の式の「住民税所得割額 × 20%」もこれに置き換わる。
 * 効くのは所得割がおよそ965万円を超える人＝単身の給与収入でおおむね1億円から。
 * 仕様: docs/features/furusato-nozei-r9-kirikae.md
 *
 * 1.021 は所得税に上乗せされる付加税の2.1%（基準所得税額に対して）。2026年分までは
 * 復興特別所得税2.1%、2027年分からは復興特別所得税1.1% + 防衛特別所得税1.0%の合計
 * （令和8年度税制改正。lib/boei-tokubetsu-shotokuzei.ts）。値は改正前後で同じ。
 *
 * ワンストップ特例を使う場合は所得税からの控除がなくなり、その分が
 * 住民税の「申告特例控除額」として住民税から控除される。合計額は変わらない。
 *
 * ■ 制度データの根拠（令和8年分）
 * 令和8年度税制改正（所得税法等の一部を改正する法律・令和8年法律第12号）により
 * 令和8年分から次のとおり。lib/nenshu-kabe.ts と同じ前提。
 * - 給与所得控除の最低保障額 74万円（給与収入220万円以下）
 * - 所得税の基礎控除 本則62万円 + 特例加算（合計所得489万円以下なら42万円）
 * - 住民税の基礎控除は43万円のまま（改正なし）
 *
 * このため令和8年分は、所得税の課税所得が下がって税率区分が1段下がる人がいる。
 * 上の式のとおり所得税率が下がると控除上限額も下がるので、
 * 前年と同じ感覚で寄付すると自己負担が増える場合がある。
 *
 * 令和9年分も上の3点は同じ（基礎控除の特例加算と、給与所得控除の74万円のうち5万円は
 * 令和8・9年分の2年間の時限措置。総務省「令和8年度地方税制改正(案)について」）。
 * 令和9年分で計算が変わるのは特例分の193万円の上限（SPECIAL_CAP_FIXED）だけ。
 * 給与と公的年金の控除の合計280万円の頭打ちも令和9年分からだが、この計算機は
 * 給与収入しか受け取らないので計算には入らない（画面の注記で知らせる）。
 *
 * 【データ更新箇所】税制改正があったら SALARY_DEDUCTION / BASIC_DEDUCTION_INCOME /
 * BASIC_DEDUCTION_RESIDENT / INCOME_TAX_BRACKETS / 各控除額の定数を更新する。
 *
 * ■ 住宅ローン控除との関係
 * よく「住宅ローン控除があると上限額が下がる」と説明されるが正確ではない。
 * 特例分の20%上限の基礎になる所得割額は「調整控除後・住宅ローン控除前」の額なので、
 * 上限額そのものは変わらない（applyHousingLoan のコメント参照）。
 * 変わるのは確定申告をした場合の戻り方で、寄附金控除で課税所得が下がるぶん
 * 住宅ローン控除を引ききれなくなることがある。
 *
 * 注意: 給与収入のみ・所得控除は下記の入力分のみという前提の概算。
 * 配当控除など住宅ローン控除以外の税額控除には対応していない。
 */

import {
  EMPLOYMENT_RATE,
  HEALTH_RATE,
  KAIGO_RATE,
  PENSION_RATE,
  SHIENKIN_RATE,
} from '@/lib/shaho-ryoritsu';
import { BONUS_CAP_YEARLY } from '@/lib/kosodate-shienkin';
import { GRADES, PENSION_BONUS_CAP, PENSION_STANDARD_MAX } from '@/lib/shaho-grades';

/** 自己負担額（制度上、必ず自己負担になる額） */
export const SELF_PAY = 2_000;

/**
 * 付加税を含めた所得税率の倍率（基準所得税額の2.1%）。
 * 2026年分までは復興特別所得税2.1%、2027年分からは復興1.1% + 防衛特別1.0%の合計。
 * 値は改正前後で同じ 1.021。名前は復興特別所得税のときのままにしてある（import 先が多いため。
 * docs/features/kogaku-furusato-saitei-seikaku-2026-10-12.md の C）
 */
export const RECONSTRUCTION_RATE = 1.021;

/** 住民税所得割の税率（市町村民税6% + 道府県民税4%） */
export const RESIDENT_RATE = 0.1;

/** 特例分の上限（住民税所得割額に対する割合） */
export const SPECIAL_CAP_RATE = 0.2;

/**
 * 計算できる年分（寄付した年）。2026 = 令和8年分、2027 = 令和9年分。
 * 【データ更新箇所】年分を足すときは、SPECIAL_CAP_FIXED にも同じ年の行を足す。
 */
export type TaxYear = 2026 | 2027;

/** 画面で選べる年分（古い順） */
export const TAX_YEARS: readonly TaxYear[] = [2026, 2027];

/**
 * 既定の年分。ビルド時に固定する（静的エクスポートなので、開いた日で切り替えない）。
 *
 * 【データ更新箇所】年が明けたら1行上げ、app/furusato-nozei/page.tsx の title・description の
 * 「令和N年分」も直す。直し忘れは tests/furusato-tax-year.test.ts が元日以降の CI で落とす。
 * 切り替えは本番リリース（運営者の承認）で行う。
 */
export const DEFAULT_TAX_YEAR: TaxYear = 2026;

/**
 * 年分の切り替え（画面のラジオ）を出しておく最後の日。1〜3月は前年分を確定申告で
 * 確かめる人がいるので、申告期限まで残す。過ぎたら DEFAULT_TAX_YEAR の年分だけを出す。
 */
export const TAX_YEAR_SELECTOR_UNTIL = '2027-03-15';

/** 年分の切り替えを出すか（基準日 'YYYY-MM-DD' が TAX_YEAR_SELECTOR_UNTIL 以前なら出す） */
export function showTaxYearSelector(asOfYmd: string): boolean {
  return asOfYmd <= TAX_YEAR_SELECTOR_UNTIL;
}

/** 年分の和暦の表記（例: 2027 → 「令和9年分」） */
export function taxYearLabel(year: TaxYear): string {
  return `令和${year - 2018}年分`;
}

/**
 * 特例分の定額上限（道府県民税・市町村民税の合計・円）。null は定額上限なし。
 * 令和9年寄附分（令和10年度分の住民税）から193万円。総務省「令和8年度地方税制改正(案)について」。
 * 【データ更新箇所】上限額が見直されたらここ（指定都市市長会が引き下げを要望している）。
 */
export const SPECIAL_CAP_FIXED: Record<TaxYear, number | null> = {
  2026: null,
  2027: 1_930_000,
};

/** 特例分がどちらの上限で頭打ちになるか */
export type SpecialCapKind = 'rate' | 'fixed';

/**
 * 特例分の上限額と、どちらの上限が効いているか。
 * 所得割額の20%と定額上限（ある年分だけ）の小さいほう。同額なら所得割の20%として扱う。
 */
export function specialCapFor(
  incomeLevy: number,
  taxYear: TaxYear,
): { cap: number; kind: SpecialCapKind } {
  const byRate = Math.floor(Math.max(0, incomeLevy) * SPECIAL_CAP_RATE);
  const fixed = SPECIAL_CAP_FIXED[taxYear];
  if (fixed !== null && fixed < byRate) return { cap: fixed, kind: 'fixed' };
  return { cap: byRate, kind: 'rate' };
}

/** 基本分の対象になる寄付額の上限（総所得金額等に対する割合） */
export const BASIC_LIMIT_RATE = 0.3;

/** 所得税分の対象になる寄付額の上限（総所得金額等に対する割合） */
export const INCOME_TAX_LIMIT_RATE = 0.4;

/**
 * 給与所得控除（令和8年分）。
 * 最低保障額74万円。220万円で「収入×30% + 8万円」とちょうどつながる。
 */
export function salaryDeduction(income: number): number {
  if (income <= 0) return 0;
  if (income <= 2_200_000) return Math.min(income, 740_000);
  if (income <= 3_600_000) return income * 0.3 + 80_000;
  if (income <= 6_600_000) return income * 0.2 + 440_000;
  if (income <= 8_500_000) return income * 0.1 + 1_100_000;
  return 1_950_000;
}

/** 給与所得（給与収入 − 給与所得控除）。給与のみの場合はこれが合計所得金額になる */
export function salaryIncome(income: number): number {
  return Math.max(0, Math.floor(income - salaryDeduction(income)));
}

/** 別表第五（年末調整等のための給与所得控除後の給与等の金額の表）の刻みと、表が終わる給与収入 */
const TABLE5_UNIT = 4_000;
const TABLE5_UPPER = 6_600_000;

/**
 * 別表第五で給与所得を出す（年分ごとの給与所得控除を渡す）。
 * 表は「最低保障額 + 1,000円」未満を0とする（令和8年分なら74.1万円未満。1円〜999円の給与所得は無い）。
 * 給与収入 tableFrom 以上 660万円未満は、収入を4,000円刻みで切り捨てた額に控除の式を当てる
 * （所得税法28条4項）。それ以外は式のまま。
 */
export function salaryIncomeByTableWith(
  income: number,
  deduction: (income: number) => number,
  tableFrom: number,
): number {
  const i = Math.floor(Math.max(0, income));
  if (i < deduction(i) + 1_000) return 0;
  const base =
    i >= tableFrom && i < TABLE5_UPPER ? Math.floor(i / TABLE5_UNIT) * TABLE5_UNIT : i;
  return Math.max(0, Math.floor(base - deduction(base)));
}

/**
 * 【データ更新箇所】令和8・9年分の給与所得の特例（219.1万〜220万円の帯は固定額）。
 * 国税庁「令和8年度税制改正による所得税の源泉徴収事務への主な改正点」1頁 ⑵ハ
 * https://www.nta.go.jp/publication/pamph/gensen/2026kaisei.pdf
 */
const SALARY_INCOME_SPECIAL_R8: { from: number; until: number; amount: number }[] = [
  { from: 2_191_000, until: 2_193_000, amount: 1_451_000 },
  { from: 2_193_000, until: 2_196_000, amount: 1_453_000 },
  { from: 2_196_000, until: 2_200_000, amount: 1_456_000 },
];

/**
 * 給与所得を国税庁の「年末調整等のための給与所得控除後の給与等の金額の表」で出す（令和8・9年分）。
 * 年末調整・住民税非課税の判定が使う。
 *
 * salaryIncome()（式）は変えない。lib/kyuyo-nenkin-kojo.ts が控除額の定義として式を使い、
 * ふるさと納税などの「目安」も式のままにしている（docs/features/kokai-tool-seikaku-2026-10-17.md）
 */
export function salaryIncomeByTable(income: number): number {
  const i = Math.floor(Math.max(0, income));
  const special = SALARY_INCOME_SPECIAL_R8.find((r) => i >= r.from && i < r.until);
  if (special) return special.amount;
  return salaryIncomeByTableWith(i, salaryDeduction, 2_200_000);
}

/**
 * 所得税の基礎控除（令和8年分）。
 * 本則62万円に、合計所得金額に応じた特例加算（令和8・9年分の時限措置）が乗る。
 */
export function basicDeductionIncomeTax(totalIncome: number): number {
  if (totalIncome <= 4_890_000) return 1_040_000; // 62万 + 42万
  if (totalIncome <= 6_550_000) return 670_000; // 62万 + 5万
  if (totalIncome <= 23_500_000) return 620_000; // 本則のみ
  if (totalIncome <= 24_000_000) return 480_000;
  if (totalIncome <= 24_500_000) return 320_000;
  if (totalIncome <= 25_000_000) return 160_000;
  return 0;
}

/** 住民税の基礎控除。令和8年度改正でも43万円のまま据え置かれている */
export function basicDeductionResidentTax(totalIncome: number): number {
  if (totalIncome <= 24_000_000) return 430_000;
  if (totalIncome <= 24_500_000) return 290_000;
  if (totalIncome <= 25_000_000) return 150_000;
  return 0;
}

/** 所得税の速算表（課税総所得金額の上限・税率・控除額） */
const INCOME_TAX_BRACKETS: { upTo: number; rate: number; deduction: number }[] = [
  { upTo: 1_950_000, rate: 0.05, deduction: 0 },
  { upTo: 3_300_000, rate: 0.1, deduction: 97_500 },
  { upTo: 6_950_000, rate: 0.2, deduction: 427_500 },
  { upTo: 9_000_000, rate: 0.23, deduction: 636_000 },
  { upTo: 18_000_000, rate: 0.33, deduction: 1_536_000 },
  { upTo: 40_000_000, rate: 0.4, deduction: 2_796_000 },
  { upTo: Infinity, rate: 0.45, deduction: 4_796_000 },
];

/**
 * 課税総所得金額に対応する所得税率を返す。
 * 課税所得が0以下（所得税がかからない）なら0。
 */
export function incomeTaxRate(taxableIncome: number): number {
  if (taxableIncome <= 0) return 0;
  return INCOME_TAX_BRACKETS.find((b) => taxableIncome < b.upTo)?.rate ?? 0.45;
}

/**
 * 所得税額（復興特別所得税を含まない）を速算表から求める。
 *
 * 住宅ローン控除は税額控除なので、税率だけでなく税額そのものが必要になる。
 * 復興特別所得税は基準所得税額に対してかかるため、住宅ローン控除を引く前の
 * この額をもとに計算する。
 */
export function incomeTaxAmount(taxableIncome: number): number {
  if (taxableIncome <= 0) return 0;
  const b = INCOME_TAX_BRACKETS.find((x) => taxableIncome < x.upTo) ?? INCOME_TAX_BRACKETS[6];
  return Math.max(0, Math.floor(taxableIncome * b.rate - b.deduction));
}

/** 配偶者控除の区分 */
export type SpouseType = 'none' | 'general' | 'elderly';

/**
 * 控除額と「人的控除の差」をまとめたもの。
 * 差は住民税の調整控除に使う（所得税と住民税で控除額が違う分を穴埋めする仕組み）。
 */
export interface PersonalDeduction {
  incomeTax: number;
  residentTax: number;
  /** 調整控除に使う人的控除の差額（実際の差ではなく地方税法が定める固定値） */
  diff: number;
}

/**
 * 配偶者控除。本人の合計所得金額900万円超で段階的に減る。
 * 【データ更新箇所】金額が変わったらここ。
 */
export function spouseDeduction(type: SpouseType, totalIncome: number): PersonalDeduction {
  if (type === 'none' || totalIncome > 10_000_000) {
    return { incomeTax: 0, residentTax: 0, diff: 0 };
  }
  const tier = totalIncome <= 9_000_000 ? 0 : totalIncome <= 9_500_000 ? 1 : 2;
  if (type === 'elderly') {
    return [
      { incomeTax: 480_000, residentTax: 380_000, diff: 100_000 },
      { incomeTax: 320_000, residentTax: 260_000, diff: 60_000 },
      { incomeTax: 160_000, residentTax: 130_000, diff: 30_000 },
    ][tier];
  }
  return [
    { incomeTax: 380_000, residentTax: 330_000, diff: 50_000 },
    { incomeTax: 260_000, residentTax: 220_000, diff: 40_000 },
    { incomeTax: 130_000, residentTax: 110_000, diff: 20_000 },
  ][tier];
}

/**
 * 扶養控除。1人あたりの額。
 * 【データ更新箇所】金額が変わったらここ。
 */
export const DEPENDENT_DEDUCTION: Record<'general' | 'specific' | 'elderly', PersonalDeduction> = {
  /** 一般（16〜18歳・23〜69歳） */
  general: { incomeTax: 380_000, residentTax: 330_000, diff: 50_000 },
  /** 特定扶養親族（19〜22歳） */
  specific: { incomeTax: 630_000, residentTax: 450_000, diff: 180_000 },
  /** 老人扶養親族（70歳以上・同居老親等を除く） */
  elderly: { incomeTax: 480_000, residentTax: 380_000, diff: 100_000 },
};

/** 基礎控除の人的控除の差。地方税法上は5万円で固定（実際の差額とは一致しない） */
export const BASIC_DEDUCTION_DIFF = 50_000;

/*
 * ---- ここから住民税計算機（lib/juminzei-keisan.ts）が使う人的控除 ----
 * 仕様: docs/features/juminzei-keisan.md
 * 住民税の額は地方税法 314条の2（e-Gov 法令API の現行版で確認。2026-12-18）、
 * 人的控除の差（diff）は同 314条の6 第1号イの表、所得税の額は所得税法 79〜82条・84条。
 * 条文の表は**ここだけ**に置く（新しいファイルに写して二重管理にしない）。
 * 【データ更新箇所】金額が変わったらここ。
 */

/**
 * 障害者控除（1人あたり）。本人・同一生計配偶者・扶養親族のどれでも1人につき。
 * - general：障害者（所得税27万・住民税26万。差は1万）
 * - special：特別障害者（40万・30万。差は10万）
 * - specialCohabiting：同居特別障害者（75万・53万。差は22万。314条の2 第3項）
 */
export const DISABILITY_DEDUCTION: Record<'general' | 'special' | 'specialCohabiting', PersonalDeduction> = {
  general: { incomeTax: 270_000, residentTax: 260_000, diff: 10_000 },
  special: { incomeTax: 400_000, residentTax: 300_000, diff: 100_000 },
  specialCohabiting: { incomeTax: 750_000, residentTax: 530_000, diff: 220_000 },
};

/**
 * 寡婦控除・ひとり親控除・勤労学生控除。
 * ひとり親の差は母が5万・父が1万（314条の6 第1号イ（3）（4））
 */
export const STATUS_DEDUCTION: Record<'kafu' | 'hitorioyaMother' | 'hitorioyaFather' | 'student', PersonalDeduction> = {
  kafu: { incomeTax: 270_000, residentTax: 260_000, diff: 10_000 },
  hitorioyaMother: { incomeTax: 350_000, residentTax: 300_000, diff: 50_000 },
  hitorioyaFather: { incomeTax: 350_000, residentTax: 300_000, diff: 10_000 },
  student: { incomeTax: 270_000, residentTax: 260_000, diff: 10_000 },
};

/** 同居老親等（老人扶養親族のうち同居の直系尊属。1人あたり。314条の2 第4項・314条の6 （9）） */
export const DOKYO_ROSHIN_DEDUCTION: PersonalDeduction = {
  incomeTax: 580_000,
  residentTax: 450_000,
  diff: 130_000,
};

/**
 * 住民税の配偶者特別控除（314条の2 第1項10号の2）。
 * 配偶者の合計所得金額が控除対象配偶者の上限（令和8年度 58万円・令和9年度 62万円）を超え133万円以下、
 * 本人の合計所得金額1,000万円以下のとき。
 * - 配偶者100万円以下：33万円
 * - 100万円超130万円以下：38万円 −（配偶者の合計所得のうち 93万1円を超える部分を「5万円の整数倍 − 3万円」に切り下げた額）
 * - 130万円超：3万円
 * 本人が900万円超950万円以下なら 2/3、950万円超なら 1/3（1万円未満切り上げ）。
 *
 * 人的控除の差（調整控除）は 314条の6 （7）で「配偶者の合計所得55万円未満」に限られる。
 * 控除対象配偶者の上限が58万円に上がったので、配偶者特別控除の帯（58万円超）では**差は0**。
 */
export function spouseSpecialDeductionResident(spouseTotal: number, selfTotal: number): number {
  if (selfTotal > 10_000_000 || spouseTotal > 1_330_000) return 0;
  let base: number;
  if (spouseTotal <= 1_000_000) base = 330_000;
  else if (spouseTotal <= 1_300_000) {
    const over = spouseTotal - 930_001;
    // 5万円の整数倍 − 3万円 のうち over 以下で最大のもの
    const step = Math.floor((over + 30_000) / 50_000) * 50_000 - 30_000;
    base = 380_000 - step;
  } else base = 30_000;
  if (selfTotal <= 9_000_000) return base;
  const frac = selfTotal <= 9_500_000 ? 2 / 3 : 1 / 3;
  return Math.ceil((base * frac) / 10_000) * 10_000;
}

/**
 * 住民税の特定親族特別控除（19〜22歳の親族1人分。314条の2 第1項12号。令和8年度から）。
 * lowerLimit（控除対象扶養親族の所得要件。令和8年度 58万円・令和9年度 62万円）以下なら扶養控除のほうなので0。
 * - 95万円以下：45万円
 * - 95万円超115万円以下：63万円 −（84万1円を超える部分 × 2 を「10万円の整数倍 − 8万円」に切り下げた額）
 * - 115万円超120万円以下：6万円
 * - 120万円超123万円以下：3万円
 * 所得税側の表は lib/nenmatsu-chosei.ts の SPECIAL_RELATIVE_TABLE。
 * 人的控除の差（314条の6）には特定親族特別控除の行が無いので、調整控除には効かない（diff 0）。
 */
export function specialRelativeDeductionResident(total: number, lowerLimit: number): number {
  if (total <= lowerLimit || total > 1_230_000) return 0;
  if (total <= 950_000) return 450_000;
  if (total <= 1_150_000) {
    const twice = (total - 840_001) * 2;
    const step = Math.floor((twice + 80_000) / 100_000) * 100_000 - 80_000;
    return 630_000 - step;
  }
  if (total <= 1_200_000) return 60_000;
  return 30_000;
}

/**
 * 住民税の調整控除。
 *
 * 所得税と住民税で人的控除の額が違うため、そのままだと住民税の負担が
 * 増えてしまう。それを打ち消すための控除で、所得割額から直接引かれる。
 * 合計所得金額2,500万円超は適用なし。
 */
export function adjustmentDeduction(
  taxableResident: number,
  humanDiff: number,
  totalIncome: number,
): number {
  if (totalIncome > 25_000_000 || taxableResident <= 0) return 0;
  if (taxableResident <= 2_000_000) {
    return Math.floor(Math.min(humanDiff, taxableResident) * 0.05);
  }
  const value = (humanDiff - (taxableResident - 2_000_000)) * 0.05;
  return Math.max(2_500, Math.floor(value));
}

/**
 * 調整控除の「率を掛ける前の額」（地方税法 314条の6・37条）。
 * adjustmentDeduction() は合計5%を一度に掛けた額だが、実際の税額は市町村分（3%。指定都市は4%）と
 * 道府県分（2%。指定都市は1%）を別々に計算して端数を切り捨てる。住民税計算機（lib/juminzei-keisan.ts）は
 * こちらを使って内訳ごとに率を掛ける。
 */
export function adjustmentBase(taxableResident: number, humanDiff: number, totalIncome: number): number {
  if (totalIncome > 25_000_000 || taxableResident <= 0) return 0;
  if (taxableResident <= 2_000_000) return Math.min(humanDiff, taxableResident);
  return Math.max(50_000, humanDiff - (taxableResident - 2_000_000));
}

/**
 * 社会保険料の年額上限を求めるための、保険料がかかる報酬の上限（年額）。
 *
 * 標準報酬月額と標準賞与額それぞれに上限があるので、年間で見た上限は
 * 「月額の上限×12 + 賞与の上限」になる。
 * - 厚生年金: 標準報酬月額65万円 × 12 + 標準賞与額150万円 × 年3回 = 1,230万円
 * - 健康保険: 標準報酬月額139万円 × 12 + 標準賞与額の年間累計573万円 = 2,241万円
 *
 * 上限の数字は `shaho-grades.ts`（`PENSION_STANDARD_MAX` / `PENSION_BONUS_CAP` / `GRADES`）と
 * `kosodate-shienkin.ts`（`BONUS_CAP_YEARLY`）から組み立てる（ここに数字を持たない）。
 *
 * 年収を12等分して月額の上限だけを見ると、賞与の割合が大きい人で
 * 保険料を大幅に少なく見積もってしまうため、年額で判定している。
 */
const PENSION_CAP = PENSION_STANDARD_MAX * 12 + PENSION_BONUS_CAP * 3;
const HEALTH_CAP = GRADES[GRADES.length - 1][1] * 12 + BONUS_CAP_YEARLY;

/**
 * 社会保険料の概算（会社員・年間）。
 *
 * 「年収の15%」といった一定割合で計算すると、上限がある厚生年金の分だけ
 * 高収入の人ほど過大になる。上限を反映しているので年収2,000万円でも
 * 実態に近い値になる。
 *
 * あくまで目安。実際の保険料は加入している健康保険組合の料率、
 * 月給と賞与の配分、住んでいる都道府県で変わる。
 * 正確に計算したい場合は源泉徴収票の「社会保険料等の金額」を入力すること。
 *
 * 【データ更新箇所】**料率はここに持たない。** lib/shaho-ryoritsu.ts が唯一の定義で、
 * 料率改定はあちらだけを直せばこの概算も追随する。上限額（`HEALTH_CAP` / `PENSION_CAP`）が
 * 変わったら `shaho-grades.ts` / `kosodate-shienkin.ts`（上限の数字はここに持たない）。
 */
export function estimateSocialInsurance(income: number, kaigo = false): number {
  if (income <= 0) return 0;
  // 協会けんぽの全国平均（本人負担分）に子ども・子育て支援金を足す。介護保険は40〜64歳のみ
  const healthRate = HEALTH_RATE + SHIENKIN_RATE + (kaigo ? KAIGO_RATE : 0);
  const health = Math.min(income, HEALTH_CAP) * healthRate;
  const pension = Math.min(income, PENSION_CAP) * PENSION_RATE;
  // 雇用保険（一般の事業・労働者負担）は上限なし
  const employment = income * EMPLOYMENT_RATE;
  return Math.round(health + pension + employment);
}

/**
 * 住宅ローン控除の住民税側の控除限度額の区分。
 * 【データ更新箇所】入居時期の区分が増えたらここ。
 */
export type HousingLoanTier =
  /** 令和4年1月〜令和12年12月入居: 課税総所得金額等 × 5%（上限97,500円） */
  | 'rate5'
  /** 平成28年1月〜令和3年12月入居（消費税8%・10%の取得）: × 7%（上限136,500円） */
  | 'rate7';

/** 住宅ローン控除がどう使われたか */
export interface HousingLoanResult {
  /** 住宅ローン控除額（入力値） */
  credit: number;
  /** 所得税から引かれる額 */
  fromIncomeTax: number;
  /** 住民税から引かれる額 */
  fromResidentTax: number;
  /** 住民税側の控除限度額 */
  residentCap: number;
  /** 実際に使えた合計 */
  used: number;
  /** 引ききれず切り捨てになる額 */
  wasted: number;
}

/**
 * 住宅ローン控除の住民税側の控除限度額。
 *
 * 「前年の所得税の課税総所得金額等 × 5%（上限97,500円）」。
 * 平成28年1月〜令和3年12月入居で消費税8%・10%が課された取得は 7%（上限136,500円）。
 *
 * 【データ更新箇所】率と上限が変わったらここ。
 */
export function housingLoanResidentCap(
  taxableIncomeTax: number,
  tier: HousingLoanTier,
): number {
  const [rate, cap] = tier === 'rate7' ? [0.07, 136_500] : [0.05, 97_500];
  return Math.min(Math.floor(Math.max(0, taxableIncomeTax) * rate), cap);
}

/**
 * 住宅ローン控除を所得税→住民税の順に当てはめる。
 *
 * 住宅ローン控除は税額控除で、まず所得税から引き、引ききれなかった分だけを
 * 住民税から引ける。住民税側には限度額があり、それも超えた分は切り捨てになる。
 *
 * ふるさと納税を確定申告すると寄附金控除で課税所得が下がるため、
 * (1) 所得税額そのものが減って引ける枠が小さくなり、
 * (2) 住民税側の限度額（課税総所得金額等に比例）も小さくなる。
 * この2つが重なって、住宅ローン控除の一部が使えなくなることがある。
 */
export function applyHousingLoan({
  credit,
  incomeTax,
  taxableIncomeTax,
  tier,
}: {
  credit: number;
  /** 所得税額（住宅ローン控除を引く前） */
  incomeTax: number;
  /** 所得税の課税総所得金額等（住民税側の限度額の算定に使う） */
  taxableIncomeTax: number;
  tier: HousingLoanTier;
}): HousingLoanResult {
  const c = Math.max(0, credit);
  const fromIncomeTax = Math.min(c, Math.max(0, incomeTax));
  const remaining = c - fromIncomeTax;
  const residentCap = housingLoanResidentCap(taxableIncomeTax, tier);
  const fromResidentTax = Math.min(remaining, residentCap);
  const used = fromIncomeTax + fromResidentTax;
  return { credit: c, fromIncomeTax, fromResidentTax, residentCap, used, wasted: c - used };
}

export interface FurusatoInput {
  /** 給与収入（額面・年間・円） */
  income: number;
  /** 社会保険料（年間・円）。null なら income から概算する */
  socialInsurance: number | null;
  /** 40〜64歳（介護保険料がかかる）。社会保険料を概算するときだけ使う */
  kaigo: boolean;
  spouse: SpouseType;
  /** 一般の扶養親族の人数（16〜18歳・23〜69歳） */
  dependentsGeneral: number;
  /** 特定扶養親族の人数（19〜22歳） */
  dependentsSpecific: number;
  /** 老人扶養親族の人数（70歳以上） */
  dependentsElderly: number;
  /** その他の所得控除・所得税分（生命保険料控除・医療費控除・iDeCoなど・円） */
  otherDeductionsIncomeTax: number;
  /** その他の所得控除・住民税分（同上。生命保険料控除などは所得税より上限が低い） */
  otherDeductionsResidentTax: number;
  /** 寄付額（円）。0 なら上限額いっぱいで計算する */
  donation: number;
  /** ワンストップ特例を使う（確定申告をしない） */
  onestop: boolean;
  /** 住宅ローン控除額（年間・円）。0 なら利用なし */
  housingLoanCredit: number;
  /** 住宅ローン控除の住民税側の限度額の区分 */
  housingLoanTier: HousingLoanTier;
}

/** 寄付額に対する控除の内訳 */
export interface FurusatoBreakdown {
  donation: number;
  /** 所得税からの控除（還付）。ワンストップ特例のときは0 */
  fromIncomeTax: number;
  /** 住民税からの控除・基本分 */
  residentBasic: number;
  /** 住民税からの控除・特例分 */
  residentSpecial: number;
  /** 住民税からの控除・申告特例控除額（ワンストップ特例のときだけ） */
  residentOnestop: number;
  /** 住民税から控除される合計 */
  residentTotal: number;
  /** 控除の合計 */
  total: number;
  /**
   * 住宅ローン控除が目減りする額。
   * 確定申告すると課税所得が下がり、住宅ローン控除を引ききれなくなることがある。
   * この分は実質的な自己負担の増加になる。
   */
  housingLoanLoss: number;
  /** 自己負担額（2,000円で収まっているかの確認に使う） */
  outOfPocket: number;
  /** 特例分が上限（所得割額の20%、令和9年分からは193万円も）に達したか。達していると自己負担が増える */
  specialCapped: boolean;
  /** 特例分の上限がどちらで決まっているか（specialCapped のときの警告の出し分けに使う） */
  specialCapKind: SpecialCapKind;
}

export interface FurusatoResult {
  /** 計算した年分 */
  taxYear: TaxYear;
  /** 給与所得控除 */
  salaryDeduction: number;
  /** 合計所得金額（給与所得） */
  totalIncome: number;
  /** 社会保険料（入力値、または概算値） */
  socialInsurance: number;
  /** 社会保険料が概算値か */
  socialInsuranceEstimated: boolean;
  incomeTax: {
    basicDeduction: number;
    /** 人的控除（配偶者控除 + 扶養控除） */
    personalDeduction: number;
    /** 所得控除の合計 */
    deductionTotal: number;
    /** 課税総所得金額（1,000円未満切捨て） */
    taxableIncome: number;
    /** 所得税率（0〜0.45） */
    rate: number;
    /** 所得税額（住宅ローン控除を引く前・復興特別所得税を含まない） */
    amount: number;
  };
  residentTax: {
    basicDeduction: number;
    personalDeduction: number;
    deductionTotal: number;
    taxableIncome: number;
    /** 調整控除 */
    adjustment: number;
    /** 所得割額（ふるさと納税の上限を決める額） */
    incomeLevy: number;
  };
  /** 特例分の上限額（所得割額の20%と、定額上限のある年分ではその額の小さいほう） */
  specialCap: number;
  /** 特例分の上限がどちらで決まっているか */
  specialCapKind: SpecialCapKind;
  /** 控除上限額（自己負担が2,000円で収まる寄付額の上限） */
  limit: number;
  /** 寄付額に対する控除の内訳 */
  breakdown: FurusatoBreakdown;
  /** 住宅ローン控除の使われ方（寄付をしなかった場合） */
  housingLoanBase: HousingLoanResult | null;
  /** 住宅ローン控除の使われ方（この寄付額・この申告方法の場合） */
  housingLoan: HousingLoanResult | null;
  /**
   * ワンストップ特例にすると自己負担がいくら軽くなるか。
   * 住宅ローン控除を使っていないときは0。
   */
  onestopAdvantage: number;
}

/** calcFurusato の計算の条件 */
export interface FurusatoOptions {
  /** 年分（寄付した年）。省略時は DEFAULT_TAX_YEAR */
  taxYear?: TaxYear;
}

/** 課税所得は1,000円未満を切り捨てる */
const floorTo1000 = (v: number) => Math.max(0, Math.floor(v / 1000) * 1000);

/**
 * ふるさと納税の控除上限額と、寄付額に対する控除の内訳を計算する。
 *
 * @param input 給与収入・家族構成・寄付額など
 * @param options 年分。省略時は DEFAULT_TAX_YEAR
 * @returns 計算の途中経過を含む結果。UIで内訳を見せるため中間値も返す
 */
export function calcFurusato(
  input: FurusatoInput,
  { taxYear = DEFAULT_TAX_YEAR }: FurusatoOptions = {},
): FurusatoResult {
  const income = Math.max(0, input.income);
  const deduction = salaryDeduction(income);
  const totalIncome = salaryIncome(income);

  const socialInsuranceEstimated = input.socialInsurance === null;
  const socialInsurance = Math.max(
    0,
    socialInsuranceEstimated
      ? estimateSocialInsurance(income, input.kaigo)
      : (input.socialInsurance ?? 0),
  );

  // 人的控除（配偶者控除 + 扶養控除）を所得税・住民税それぞれで積む。
  // あわせて調整控除に使う「人的控除の差」も集計する
  const counts: [keyof typeof DEPENDENT_DEDUCTION, number][] = [
    ['general', Math.max(0, input.dependentsGeneral)],
    ['specific', Math.max(0, input.dependentsSpecific)],
    ['elderly', Math.max(0, input.dependentsElderly)],
  ];
  const spouse = spouseDeduction(input.spouse, totalIncome);
  let personalIncomeTax = spouse.incomeTax;
  let personalResidentTax = spouse.residentTax;
  let humanDiff = BASIC_DEDUCTION_DIFF + spouse.diff;
  for (const [key, n] of counts) {
    const d = DEPENDENT_DEDUCTION[key];
    personalIncomeTax += d.incomeTax * n;
    personalResidentTax += d.residentTax * n;
    humanDiff += d.diff * n;
  }

  const basicIncomeTax = basicDeductionIncomeTax(totalIncome);
  const basicResidentTax = basicDeductionResidentTax(totalIncome);
  const otherIncomeTax = Math.max(0, input.otherDeductionsIncomeTax);
  const otherResidentTax = Math.max(0, input.otherDeductionsResidentTax);

  const deductionTotalIncomeTax =
    socialInsurance + basicIncomeTax + personalIncomeTax + otherIncomeTax;
  const deductionTotalResidentTax =
    socialInsurance + basicResidentTax + personalResidentTax + otherResidentTax;

  const taxableIncomeTax = floorTo1000(totalIncome - deductionTotalIncomeTax);
  const taxableResidentTax = floorTo1000(totalIncome - deductionTotalResidentTax);

  const rate = incomeTaxRate(taxableIncomeTax);
  const adjustment = adjustmentDeduction(taxableResidentTax, humanDiff, totalIncome);
  const incomeLevy = Math.max(
    0,
    Math.floor(taxableResidentTax * RESIDENT_RATE) - adjustment,
  );

  // 控除上限額。特例分の上限（所得割額の20%。令和9年分からは193万円も）から逆算する。
  // 基本分の対象になる寄付額の上限（総所得金額等の30%）も超えられないので、
  // 小さいほうを採用する（通常は特例分のほうが先に効く）
  const special = specialCapFor(incomeLevy, taxYear);
  const denominator = 0.9 - rate * RECONSTRUCTION_RATE;
  const fromSpecial = incomeLevy <= 0 ? 0 : special.cap / denominator + SELF_PAY;
  const fromBasicCap = totalIncome * BASIC_LIMIT_RATE;
  const limit = Math.max(0, Math.floor(Math.min(fromSpecial, fromBasicCap)));

  const donation = input.donation > 0 ? Math.max(0, input.donation) : limit;
  const incomeTaxAmt = incomeTaxAmount(taxableIncomeTax);

  // 住宅ローン控除。寄付をしなかった場合と、この寄付をした場合とを比べて
  // 「使えなくなった額」を出す。それがそのまま自己負担の増加になる
  const credit = Math.max(0, input.housingLoanCredit);
  const tier = input.housingLoanTier;
  const housingLoanBase =
    credit > 0
      ? applyHousingLoan({ credit, incomeTax: incomeTaxAmt, taxableIncomeTax, tier })
      : null;

  /** 指定した申告方法での住宅ローン控除の使われ方を求める */
  const housingLoanFor = (onestop: boolean): HousingLoanResult | null => {
    if (credit <= 0) return null;
    // ワンストップ特例では寄附金控除が使われないので課税所得は下がらない。
    // 確定申告では（寄付額 − 2,000円）だけ課税所得が下がり、
    // 所得税額も住民税側の控除限度額も小さくなる
    const reduced = onestop ? 0 : Math.max(0, donation - SELF_PAY);
    const taxable = floorTo1000(taxableIncomeTax - reduced);
    return applyHousingLoan({
      credit,
      incomeTax: incomeTaxAmount(taxable),
      taxableIncomeTax: taxable,
      tier,
    });
  };

  const housingLoan = housingLoanFor(input.onestop);
  const lossFor = (h: HousingLoanResult | null) =>
    housingLoanBase && h ? Math.max(0, housingLoanBase.used - h.used) : 0;

  const breakdown = calcBreakdown({
    donation,
    rate,
    specialCap: special,
    totalIncome,
    onestop: input.onestop,
    housingLoanLoss: lossFor(housingLoan),
  });

  // ワンストップ特例なら課税所得が下がらないため、住宅ローン控除が目減りしない。
  // その差が「ワンストップにすると得する額」になる
  const onestopAdvantage = credit > 0 ? lossFor(housingLoanFor(false)) - lossFor(housingLoanFor(true)) : 0;

  return {
    taxYear,
    salaryDeduction: Math.floor(deduction),
    totalIncome,
    socialInsurance,
    socialInsuranceEstimated,
    incomeTax: {
      basicDeduction: basicIncomeTax,
      personalDeduction: personalIncomeTax,
      deductionTotal: Math.floor(deductionTotalIncomeTax),
      taxableIncome: taxableIncomeTax,
      rate,
      amount: incomeTaxAmt,
    },
    residentTax: {
      basicDeduction: basicResidentTax,
      personalDeduction: personalResidentTax,
      deductionTotal: Math.floor(deductionTotalResidentTax),
      taxableIncome: taxableResidentTax,
      adjustment,
      incomeLevy,
    },
    specialCap: special.cap,
    specialCapKind: special.kind,
    limit,
    breakdown,
    housingLoanBase,
    housingLoan,
    onestopAdvantage: Math.max(0, onestopAdvantage),
  };
}

/* -------------------------------------------------------------------------
 * 控除上限額の早見表（年収 × 家族構成）
 * 仕様: docs/features/furusato-nozei-hayamihyo.md
 *
 * 表の数値は手書きせず、上の calcFurusato から生成する。世間の早見表の多くは
 * 令和7年以前の前提のままなので、同じロジックから作ることでページ内の
 * 計算機と食い違わず、令和8年分の改正もそのまま反映される。
 * ---------------------------------------------------------------------- */

/**
 * 早見表の年収軸（給与収入・円）。
 * 800万円までは50万円刻み、それ以降は100万円刻み。
 */
export const HAYAMIHYO_INCOMES: readonly number[] = [
  // 300万〜800万（50万円刻み）
  ...Array.from({ length: 11 }, (_, i) => 3_000_000 + i * 500_000),
  // 900万〜1,500万（100万円刻み）
  ...Array.from({ length: 7 }, (_, i) => 9_000_000 + i * 1_000_000),
];

/** 早見表の家族構成（列） */
export interface HayamihyoFamily {
  id: 'single' | 'couple' | 'child1' | 'child2';
  /** 列見出し */
  label: string;
  /** 列見出しに添える年齢の注記。16歳未満は扶養控除の対象外なので明示する */
  note?: string;
  spouse: SpouseType;
  dependentsGeneral: number;
  dependentsSpecific: number;
}

/**
 * 早見表の家族構成の4列。
 * ポータル各社の早見表と同じ軸に揃えてある（比較検索に応えるため）。
 * 「独身・共働き」は配偶者控除を受けない場合、「夫婦」は配偶者控除ありを指す。
 */
export const HAYAMIHYO_FAMILIES: readonly HayamihyoFamily[] = [
  {
    id: 'single',
    label: '独身・共働き',
    note: '配偶者控除なし',
    spouse: 'none',
    dependentsGeneral: 0,
    dependentsSpecific: 0,
  },
  {
    id: 'couple',
    label: '夫婦',
    note: '配偶者控除あり',
    spouse: 'general',
    dependentsGeneral: 0,
    dependentsSpecific: 0,
  },
  {
    id: 'child1',
    label: '夫婦＋子1人',
    note: '子は16〜18歳',
    spouse: 'general',
    dependentsGeneral: 1,
    dependentsSpecific: 0,
  },
  {
    id: 'child2',
    label: '夫婦＋子2人',
    note: '16〜18歳と19〜22歳',
    spouse: 'general',
    dependentsGeneral: 1,
    dependentsSpecific: 1,
  },
];

/**
 * 早見表の表示単位（円）。
 *
 * 丸めは必ず切り捨てにする。早見表はスクリーンショットで持ち帰られるため、
 * 計算機の上限額を1円でも超える数字を載せると、その差がそのまま
 * ユーザーの自己負担増になる。
 */
export const HAYAMIHYO_UNIT = 1_000;

/**
 * 早見表の1セルを計算するときの入力。
 *
 * 【この前提は仕様で確定している】給与収入のみ・社会保険料は概算
 * （介護保険料なし＝40歳未満相当）・その他の所得控除は0・住宅ローン控除なし・
 * ワンストップ特例あり。表の直下に同じ内容を注記として出すこと。
 */
export function hayamihyoInput(income: number, family: HayamihyoFamily): FurusatoInput {
  return {
    income,
    socialInsurance: null,
    kaigo: false,
    spouse: family.spouse,
    dependentsGeneral: family.dependentsGeneral,
    dependentsSpecific: family.dependentsSpecific,
    dependentsElderly: 0,
    otherDeductionsIncomeTax: 0,
    otherDeductionsResidentTax: 0,
    donation: 0,
    onestop: true,
    housingLoanCredit: 0,
    housingLoanTier: 'rate5',
  };
}

/** 早見表に載せる控除上限額（HAYAMIHYO_UNIT 単位に切り捨て） */
export function hayamihyoLimit(
  income: number,
  family: HayamihyoFamily,
  taxYear: TaxYear = DEFAULT_TAX_YEAR,
): number {
  const { limit } = calcFurusato(hayamihyoInput(income, family), { taxYear });
  return Math.floor(limit / HAYAMIHYO_UNIT) * HAYAMIHYO_UNIT;
}

/**
 * そのセルの上限額では、ふるさと納税をしても実質的な恩恵がほとんど残らないか。
 *
 * 控除されるのは寄付額から自己負担の2,000円を引いた額なので、上限額そのものが
 * 2,000円まで下がると戻ってくる額がほぼ残らない（年収が低く扶養が多い場合に起きる）。
 * 表示上は「2,000円まで寄付できる」と読めてしまい、しかも早見表は注記から切り離されて
 * スクリーンショットで持ち帰られるため、セル自身に添える文言の判定に使う。
 */
export function hayamihyoNoBenefit(limit: number): boolean {
  return limit <= SELF_PAY;
}

/** 早見表の1行（1つの年収に対する家族構成別の上限額） */
export interface HayamihyoRow {
  /** 給与収入（額面・年間・円） */
  income: number;
  /** HAYAMIHYO_FAMILIES と同じ順に並んだ控除上限額（円） */
  limits: number[];
}

/** 年収 × 家族構成の控除上限額 早見表（年分ごと）。ビルド時に静的HTMLへ焼き込む */
export function hayamihyo(taxYear: TaxYear = DEFAULT_TAX_YEAR): HayamihyoRow[] {
  return HAYAMIHYO_INCOMES.map((income) => ({
    income,
    limits: HAYAMIHYO_FAMILIES.map((family) => hayamihyoLimit(income, family, taxYear)),
  }));
}

/**
 * 寄付額に対する控除の内訳を計算する。
 *
 * ワンストップ特例では所得税から控除されず、同額が住民税の
 * 「申告特例控除額」として上乗せされる。合計は確定申告の場合と一致する。
 */
function calcBreakdown({
  donation,
  rate,
  specialCap,
  totalIncome,
  onestop,
  housingLoanLoss,
}: {
  donation: number;
  rate: number;
  /** 特例分の上限（specialCapFor の結果） */
  specialCap: { cap: number; kind: SpecialCapKind };
  totalIncome: number;
  onestop: boolean;
  /** 住宅ローン控除が使えなくなった額。そのまま自己負担の増加になる */
  housingLoanLoss: number;
}): FurusatoBreakdown {
  const base = Math.max(0, donation - SELF_PAY);
  if (base === 0) {
    return {
      donation,
      fromIncomeTax: 0,
      residentBasic: 0,
      residentSpecial: 0,
      residentOnestop: 0,
      residentTotal: 0,
      total: 0,
      housingLoanLoss: 0,
      outOfPocket: donation,
      specialCapped: false,
      specialCapKind: specialCap.kind,
    };
  }

  // 所得税分・基本分はそれぞれ対象になる寄付額に上限がある
  const incomeTaxBase = Math.max(0, Math.min(donation, totalIncome * INCOME_TAX_LIMIT_RATE) - SELF_PAY);
  const basicBase = Math.max(0, Math.min(donation, totalIncome * BASIC_LIMIT_RATE) - SELF_PAY);

  const rateWithSurtax = rate * RECONSTRUCTION_RATE;
  const fromIncomeTaxFull = Math.floor(incomeTaxBase * rateWithSurtax);
  const residentBasic = Math.floor(basicBase * RESIDENT_RATE);

  // 特例分。所得割額の20%（令和9年分からは193万円も）が上限で、超えた分は自己負担になる
  const specialRaw = Math.floor(base * (0.9 - rateWithSurtax));
  const specialCapped = specialRaw > specialCap.cap;
  const residentSpecial = specialCapped ? specialCap.cap : specialRaw;

  // ワンストップ特例では所得税から引かれず、同額が住民税に回る
  const fromIncomeTax = onestop ? 0 : fromIncomeTaxFull;
  const residentOnestop = onestop ? fromIncomeTaxFull : 0;

  const residentTotal = residentBasic + residentSpecial + residentOnestop;
  const total = fromIncomeTax + residentTotal;

  return {
    donation,
    fromIncomeTax,
    residentBasic,
    residentSpecial,
    residentOnestop,
    residentTotal,
    total,
    housingLoanLoss,
    // 住宅ローン控除が目減りした分は、戻ってこないお金なので自己負担に足す
    outOfPocket: donation - total + housingLoanLoss,
    specialCapped,
    specialCapKind: specialCap.kind,
  };
}
