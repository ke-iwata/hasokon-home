/**
 * 株・投資信託の損失 繰越控除 計算機（上場株式等の損益通算・繰越控除）— 令和8年分
 *
 * 仕様: docs/features/kabu-sonshitsu-kurikoshi.md
 *
 * 証券口座ごとの譲渡損益（年間取引報告書の「差引金額」）と配当等、前年から繰り越された
 * 譲渡損失（令和5〜7年分）から、確定申告したときの
 * - 確定申告で戻る（または追加で納める）所得税（復興特別所得税を含む 15.315%）
 * - 市区町村から差し引かれる・戻る住民税（5%）
 * - 来年へ繰り越す損失と、それを何年分の申告まで使えるか
 * を出す。税額の計算は上場株式等の部分だけ（給与などほかの所得の税は扱わない）。
 *
 * 考え方（要確認 1〜6 の結論は仕様書に書いてある）：
 * - 申告に含める口座の譲渡損益を合計し、マイナスなら申告分離課税の配当等と損益通算する
 *   （措置法37条の12の2第1項）
 * - 繰越損失は**古い年の分から**、譲渡所得等から先に引き、残りを配当所得等から引く
 *   （措置法37条の12の2第5項・措置法施行令25条の11の2）
 * - 源泉徴収ありの口座は、口座内で配当と譲渡損失が年末に通算済み（措置法37条の11の6）。
 *   入力は**口座内で通算したあと**の年間取引報告書の数字とし、その口座を申告に含めるときは
 *   口座内の配当等も一緒に含める（譲渡損失だけを申告に持ち出さない。二重に数えない）
 * - 合計所得金額（扶養・国保などの判定）は**繰越控除の前**の額（所得税法2条1項30号、国税庁 No.1180）
 * - 申告する口座の組み合わせは、還付見込みが最大 → 合計所得が最小 → 繰り越す損失が最大 →
 *   含める口座が少ない、の順で自動で選ぶ（手で外した・含めた口座はその選択を守る）
 *
 * 扱わないもの：NISA 口座の損益（通算も繰越もできない）、一般株式等（非上場株式など）、
 * FX・先物（先物取引に係る雑所得等）、暗号資産、総合課税を選んだ配当、外国税額控除。
 */

import { RULES_R8 } from '@/lib/nenmatsu-chosei';

// ---------------------------------------------------------------- 定数

/** 申告する年分（令和8年分＝2026年の取引） */
export const TAX_YEAR = 2026;
export const TAX_YEAR_LABEL = '令和8年分';

/** 一次情報の最終確認日 */
export const DATA_CHECKED_AT = '2026-12-16';

/**
 * 【データ更新箇所】税率。
 * 所得税 15%（措置法37条の11）＋復興特別所得税（基準所得税額×2.1%）＝15.315%、住民税 5%。
 * 令和9年分から防衛特別所得税1%が入るが、復興が1.1%に下がるので合計2.1%は変わらない（lib/boei-tokubetsu-shotokuzei.ts）。
 * 源泉徴収の推計は10万分率の整数で持つ（浮動小数の誤差を避ける）。
 */
export const INCOME_TAX_RATE = 0.15;
export const SURTAX_RATE = 0.021;
export const RESIDENT_RATE = 0.05;
export const WITHHOLD_INCOME_TAX_PER_100K = 15_315;
export const WITHHOLD_RESIDENT_PER_100K = 5_000;

/** 繰越控除できる年数（翌年以後3年。措置法37条の12の2第5項） */
export const CARRY_YEARS = 3;

/** 【データ更新箇所】前年から繰り越される損失の欄（古い年から）。年が変わったら1つずらす */
export const CARRY_IN_YEARS: readonly number[] = [2023, 2024, 2025];

/** 口座の行の上限 */
export const MAX_ACCOUNTS = 8;

/** 入力の上限（円）。桁の打ち間違いで画面が崩れないように丸める */
export const MAX_AMOUNT = 10_000_000_000;

/**
 * 【データ更新箇所】令和8年分の申告期限（申告分は 2027-02-16〜03-15。還付だけの申告は 2027-01-01 から出せる）
 */
export const FILING_START = '2027-02-16';
export const FILING_END = '2027-03-15';
export const REFUND_FILING_START = '2027-01-01';

/**
 * 【データ更新箇所】家族の扶養の所得要件（令和8年分の合計所得金額）。
 * 数字を書き写さず、年末調整の計算機と同じ lib/nenmatsu-chosei.ts の RULES_R8 から読む。
 */
export const FAMILY_LIMIT = RULES_R8.spouseLimit;

/** 結果の下に必ず出す免責（税理士法の線。個別の申告方法を指示しない） */
export const DISCLAIMER =
  '一般的な条件での試算です。個別の税務相談は税務署または税理士にお問い合わせください。';

/** 提出する書類のチェックリスト */
export const DOCUMENTS: readonly { label: string; when: 'always' | 'nonGensen' }[] = [
  { label: '確定申告書（第一表・第二表）', when: 'always' },
  { label: '確定申告書 第三表（分離課税用）', when: 'always' },
  { label: '確定申告書付表（上場株式等に係る譲渡損失の損益通算及び繰越控除用）', when: 'always' },
  { label: '株式等に係る譲渡所得等の金額の計算明細書', when: 'nonGensen' },
  { label: '特定口座年間取引報告書（申告に含める特定口座の分）', when: 'always' },
];

// ---------------------------------------------------------------- 入力

/** 口座の種類。gensen＝特定口座（源泉徴収あり）、other＝特定口座（源泉徴収なし）・一般口座 */
export type AccountKind = 'gensen' | 'other';

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  gensen: '特定口座・源泉徴収あり',
  other: '源泉徴収なし・一般口座',
};

export interface Account {
  kind: AccountKind;
  /** 譲渡損益（年間取引報告書の「差引金額」。マイナス可） */
  gain: number;
  /** 源泉徴収ありの口座だけ：口座内の配当等（年間取引報告書の「配当等の額」） */
  dividend: number;
  /** 源泉徴収ありの口座だけ：源泉徴収税額（所得税・住民税）。null なら推計する */
  withheldIncomeTax: number | null;
  withheldResident: number | null;
  /** 源泉徴収ありの口座だけ：申告に含めるか。null なら自動で選ぶ */
  include: boolean | null;
}

export interface KabuInput {
  accounts: Account[];
  /** 口座の外で受け取った上場株式等の配当（申告分離を選ぶ分。源泉徴収 20.315% 済み） */
  outsideDividend: number;
  /** 前年から繰り越された損失（CARRY_IN_YEARS の順。令和5・6・7年分） */
  carryIn: number[];
  /** 合計所得の判定に使う他の所得（給与所得・年金所得など）。null なら扶養の警告を出さない */
  otherIncome: number | null;
}

export const EMPTY_ACCOUNT: Account = {
  kind: 'gensen',
  gain: 0,
  dividend: 0,
  withheldIncomeTax: null,
  withheldResident: null,
  include: null,
};

// ---------------------------------------------------------------- 部品

const clampAmount = (v: number) =>
  Number.isFinite(v) ? Math.min(MAX_AMOUNT, Math.max(0, Math.floor(v))) : 0;
const clampSigned = (v: number) =>
  Number.isFinite(v) ? Math.min(MAX_AMOUNT, Math.max(-MAX_AMOUNT, Math.trunc(v))) : 0;
const floorTo1000 = (v: number) => Math.max(0, Math.floor(v / 1000) * 1000);
/** 納める額の100円未満切り捨て（国税通則法119条・地方税法20条の4の2） */
export const floorTo100 = (v: number) => Math.max(0, Math.floor(v / 100) * 100);

/** 西暦 → 「令和◯年分」 */
export function reiwaLabel(year: number): string {
  return `令和${year - 2018}年分`;
}

/** その年の損失を最後に使える年（翌年以後3年） */
export function lastUsableYear(lossYear: number): number {
  return lossYear + CARRY_YEARS;
}

/**
 * 源泉徴収ありの口座で、源泉徴収税額が空欄のときの推計。
 * **口座内で通算したあとの額**（差引金額＋配当等）に掛ける。マイナスなら 0。
 * 所得税と住民税は別々に円未満切り捨て。
 */
export function estimateWithholding(gain: number, dividend: number): { incomeTax: number; resident: number } {
  const base = Math.max(0, clampSigned(gain) + clampAmount(dividend));
  return {
    incomeTax: Math.floor((base * WITHHOLD_INCOME_TAX_PER_100K) / 100_000),
    resident: Math.floor((base * WITHHOLD_RESIDENT_PER_100K) / 100_000),
  };
}

export function normalizeAccount(a: Account): Account {
  const gensen = a.kind === 'gensen';
  return {
    kind: gensen ? 'gensen' : 'other',
    gain: clampSigned(a.gain),
    dividend: gensen ? clampAmount(a.dividend) : 0,
    withheldIncomeTax: gensen && a.withheldIncomeTax !== null ? clampAmount(a.withheldIncomeTax) : null,
    withheldResident: gensen && a.withheldResident !== null ? clampAmount(a.withheldResident) : null,
    include: gensen ? a.include : true,
  };
}

export function normalizeInput(input: KabuInput): KabuInput {
  return {
    accounts: input.accounts.slice(0, MAX_ACCOUNTS).map(normalizeAccount),
    outsideDividend: clampAmount(input.outsideDividend),
    carryIn: CARRY_IN_YEARS.map((_, i) => clampAmount(input.carryIn[i] ?? 0)),
    otherIncome: input.otherIncome === null ? null : clampAmount(input.otherIncome),
  };
}

/** 口座ごとの源泉徴収税額（入力があればそれ、空欄なら推計）。源泉徴収なしの口座は 0 */
export interface AccountWithholding {
  incomeTax: number;
  resident: number;
  /** 所得税・住民税のどちらかを推計したか */
  estimated: boolean;
}

export function accountWithholding(a: Account): AccountWithholding {
  if (a.kind !== 'gensen') return { incomeTax: 0, resident: 0, estimated: false };
  const est = estimateWithholding(a.gain, a.dividend);
  return {
    incomeTax: a.withheldIncomeTax ?? est.incomeTax,
    resident: a.withheldResident ?? est.resident,
    estimated: a.withheldIncomeTax === null || a.withheldResident === null,
  };
}

// ---------------------------------------------------------------- 計算

/** 繰越損失1年分の使い方 */
export interface CarryUse {
  /** 損失が生じた年（西暦） */
  year: number;
  /** 前年から繰り越されてきた額 */
  amount: number;
  /** 今年、譲渡所得等から引いた額 */
  usedGain: number;
  /** 今年、配当所得等から引いた額 */
  usedDividend: number;
  /** 引ききれずに残った額 */
  remaining: number;
  /** 残りを来年以後へ持ち越せるか（false なら今年で期限切れ） */
  carriesForward: boolean;
}

/** 来年以後へ繰り越す損失1年分 */
export interface CarryOut {
  year: number;
  amount: number;
  /** 最後に使える年分（西暦） */
  lastYear: number;
}

/** 繰越の年表の1行（令和9〜11年分の申告で、どの年の損失がいくら残るか。今後の利益が無いとして） */
export interface TimelineRow {
  /** 申告する年分（西暦） */
  year: number;
  items: { lossYear: number; amount: number }[];
  total: number;
}

export interface Scenario {
  /** 申告に含める口座（入力の並び順の index） */
  included: number[];
  /** 申告に含める口座の譲渡損益の合計 */
  gainTotal: number;
  /** 申告に含める配当等（口座内の配当＋口座外の配当） */
  dividendTotal: number;
  /** 損益通算した額（譲渡損失と配当等を相殺した額） */
  offset: number;
  /** 損益通算のあとの譲渡所得等・配当所得等（繰越控除の前） */
  gainIncome: number;
  dividendIncome: number;
  /** 合計所得金額に入る額（繰越控除の前。扶養・国保などの判定に使う） */
  includedIncome: number;
  /** 今年の譲渡損失のうち、配当等と通算しきれなかった額（翌年以後へ繰り越す） */
  lossThisYear: number;
  /** 繰越損失の使い方（古い年から） */
  carry: CarryUse[];
  /** 課税される額（繰越控除のあと。1,000円未満切り捨ての前） */
  taxable: number;
  /** 課税標準（1,000円未満切り捨て） */
  taxableRounded: number;
  /** 申告分離の所得税（15%）・復興特別所得税・合計 */
  incomeTaxBase: number;
  surtax: number;
  incomeTax: number;
  /** 住民税（5%） */
  resident: number;
  /** すでに源泉徴収された額（申告に含める口座と口座外の配当の分） */
  withheldIncomeTax: number;
  withheldResident: number;
  /** 源泉徴収を推計した口座が申告に含まれるか */
  withheldEstimated: boolean;
  /** 差額（＋は戻る見込み、－は追加で納める見込み。100円未満切り捨ての前） */
  incomeTaxDiff: number;
  residentDiff: number;
  /** 差額（追加で納める額だけ100円未満切り捨て。戻る額は1円単位のまま） */
  incomeTaxDiffRounded: number;
  residentDiffRounded: number;
  /** 戻る見込みの合計（所得税＋住民税。マイナスは追加で納める） */
  refundTotal: number;
  /**
   * 口座の自動選択の比較に使う戻る額。課税額を1,000円未満で切り捨てず、源泉徴収と同じ
   * 「額 × 15.315%・5% の円未満切り捨て」で出した税との差。
   * refundTotal で比べると、利益だけの口座でも切り捨ての端数ぶん（数十〜数百円）「戻る」ことになり、
   * 合計所得を増やす選択が自動で選ばれてしまう（#626 のレビュー）。
   */
  choiceRefund: number;
  /** 来年以後へ繰り越す損失（年ごと・古い年から） */
  carryOut: CarryOut[];
  carryOutTotal: number;
  /** 今年で期限切れになる損失 */
  expired: number;
}

const roundDiff = (d: number) => (d >= 0 ? d : -floorTo100(-d));

/** 申告に含める口座の組み合わせを1つ決めたときの計算 */
export function computeScenario(raw: KabuInput, includedSet: readonly number[]): Scenario {
  const input = normalizeInput(raw);
  const included = [...new Set(includedSet)].filter((i) => i >= 0 && i < input.accounts.length).sort((a, b) => a - b);

  let gainTotal = 0;
  let dividendTotal = input.outsideDividend;
  // 口座外の配当は支払いのときに 20.315% 源泉徴収済み
  const outside = estimateWithholding(0, input.outsideDividend);
  let withheldIncomeTax = outside.incomeTax;
  let withheldResident = outside.resident;
  let withheldEstimated = false;
  for (const i of included) {
    const a = input.accounts[i];
    gainTotal += a.gain;
    dividendTotal += a.dividend;
    const w = accountWithholding(a);
    withheldIncomeTax += w.incomeTax;
    withheldResident += w.resident;
    if (a.kind === 'gensen' && w.estimated) withheldEstimated = true;
  }

  // 1〜2. 損益通算（譲渡損失を申告分離の配当等と相殺）
  let gainIncome = Math.max(0, gainTotal);
  let offset = 0;
  let lossThisYear = 0;
  if (gainTotal < 0) {
    offset = Math.min(-gainTotal, dividendTotal);
    lossThisYear = -gainTotal - offset;
  }
  let dividendIncome = dividendTotal - offset;
  const includedIncome = gainIncome + dividendIncome;

  // 3. 繰越控除（古い年から。譲渡所得等から先に、残りを配当所得等から）
  const carry: CarryUse[] = CARRY_IN_YEARS.map((year, i) => {
    const amount = input.carryIn[i];
    const usedGain = Math.min(amount, gainIncome);
    gainIncome -= usedGain;
    const usedDividend = Math.min(amount - usedGain, dividendIncome);
    dividendIncome -= usedDividend;
    return {
      year,
      amount,
      usedGain,
      usedDividend,
      remaining: amount - usedGain - usedDividend,
      carriesForward: lastUsableYear(year) > TAX_YEAR,
    };
  });

  // 4. 税額と源泉徴収済みとの差
  const taxable = gainIncome + dividendIncome;
  const taxableRounded = floorTo1000(taxable);
  const incomeTaxBase = Math.floor(taxableRounded * INCOME_TAX_RATE);
  const surtax = Math.floor(incomeTaxBase * SURTAX_RATE);
  const incomeTax = incomeTaxBase + surtax;
  const resident = Math.floor(taxableRounded * RESIDENT_RATE);
  const incomeTaxDiff = withheldIncomeTax - incomeTax;
  const residentDiff = withheldResident - resident;
  const incomeTaxDiffRounded = roundDiff(incomeTaxDiff);
  const residentDiffRounded = roundDiff(residentDiff);

  // 5. 控除しきれなかった損失を発生年ごとに残す
  const carryOut: CarryOut[] = carry
    .filter((c) => c.remaining > 0 && c.carriesForward)
    .map((c) => ({ year: c.year, amount: c.remaining, lastYear: lastUsableYear(c.year) }));
  if (lossThisYear > 0) carryOut.push({ year: TAX_YEAR, amount: lossThisYear, lastYear: lastUsableYear(TAX_YEAR) });
  const expired = carry.filter((c) => !c.carriesForward).reduce((s, c) => s + c.remaining, 0);

  return {
    included,
    gainTotal,
    dividendTotal,
    offset,
    gainIncome: Math.max(0, gainTotal),
    dividendIncome: dividendTotal - offset,
    includedIncome,
    lossThisYear,
    carry,
    taxable,
    taxableRounded,
    incomeTaxBase,
    surtax,
    incomeTax,
    resident,
    withheldIncomeTax,
    withheldResident,
    withheldEstimated,
    incomeTaxDiff,
    residentDiff,
    incomeTaxDiffRounded,
    residentDiffRounded,
    refundTotal: incomeTaxDiffRounded + residentDiffRounded,
    choiceRefund:
      withheldIncomeTax -
      Math.floor((taxable * WITHHOLD_INCOME_TAX_PER_100K) / 100_000) +
      withheldResident -
      Math.floor((taxable * WITHHOLD_RESIDENT_PER_100K) / 100_000),
    carryOut,
    carryOutTotal: carryOut.reduce((s, c) => s + c.amount, 0),
    expired,
  };
}

/**
 * a のほうが b より良い組み合わせか（還付最大 → 合計所得最小 → 繰越最大 → 口座が少ない）。
 * 還付は 1,000円未満の切り捨ての端数を含まない choiceRefund で比べる
 */
function better(a: Scenario, b: Scenario): boolean {
  if (a.choiceRefund !== b.choiceRefund) return a.choiceRefund > b.choiceRefund;
  if (a.includedIncome !== b.includedIncome) return a.includedIncome < b.includedIncome;
  if (a.carryOutTotal !== b.carryOutTotal) return a.carryOutTotal > b.carryOutTotal;
  return a.included.length < b.included.length;
}

/**
 * 申告に含める口座を選ぶ。源泉徴収なし・一般口座は必ず含める。
 * 源泉徴収ありの口座は include が true/false ならそのまま、null のものだけ総当たりする（最大 2^8＝256 通り）。
 */
export function chooseAccounts(raw: KabuInput): { included: number[]; scenario: Scenario; combinations: number } {
  const input = normalizeInput(raw);
  const fixed: number[] = [];
  const auto: number[] = [];
  input.accounts.forEach((a, i) => {
    if (a.kind !== 'gensen' || a.include === true) fixed.push(i);
    else if (a.include === null) auto.push(i);
  });
  let best: Scenario | null = null;
  const combinations = 1 << auto.length;
  for (let mask = 0; mask < combinations; mask++) {
    const set = [...fixed, ...auto.filter((_, k) => mask & (1 << k))];
    const s = computeScenario(input, set);
    if (!best || better(s, best)) best = s;
  }
  const scenario = best ?? computeScenario(input, fixed);
  return { included: scenario.included, scenario, combinations };
}

/**
 * 一番上の1行の種類。refund＝所得税が戻る、carry＝戻らないが繰り越すには申告が必要、
 * pay＝追加で納める、file＝納める税は無いが申告が必要（繰越損失を使う・源泉徴収なしの口座の利益を申告する）、none＝申告不要
 */
export type Verdict = 'refund' | 'carry' | 'pay' | 'file' | 'none';

export interface Warnings {
  /** 申告に含める所得がある（合計所得に入る） */
  incomeIncluded: boolean;
  /** 他の所得と合わせた合計所得が扶養の所得要件を超える */
  familyLimitExceeded: boolean;
  /** 他の所得と合わせた合計所得（他の所得が未入力なら null） */
  totalIncome: number | null;
  /** 推計した源泉徴収税額を使っている */
  estimated: boolean;
  /** 今年で期限切れになる損失がある */
  expired: boolean;
}

export interface KabuResult {
  scenario: Scenario;
  /** 自動の選択で調べた組み合わせの数 */
  combinations: number;
  verdict: Verdict;
  warnings: Warnings;
  timeline: TimelineRow[];
  /** 源泉徴収なし・一般口座を申告に含めるか（計算明細書が要る） */
  hasNonGensen: boolean;
}

/** 繰越の年表（令和9〜11年分）。今後の利益が無いとしたときの残り */
export function timelineOf(carryOut: readonly CarryOut[]): TimelineRow[] {
  return Array.from({ length: CARRY_YEARS }, (_, k) => {
    const year = TAX_YEAR + 1 + k;
    const items = carryOut.filter((c) => c.lastYear >= year).map((c) => ({ lossYear: c.year, amount: c.amount }));
    return { year, items, total: items.reduce((s, x) => s + x.amount, 0) };
  });
}

export function calculate(raw: KabuInput): KabuResult {
  const input = normalizeInput(raw);
  const { scenario, combinations } = chooseAccounts(input);

  let verdict: Verdict = 'none';
  if (scenario.incomeTaxDiffRounded > 0) verdict = 'refund';
  else if (scenario.carryOutTotal > 0) verdict = 'carry';
  else if (scenario.incomeTaxDiffRounded < 0) verdict = 'pay';
  else if (
    scenario.carry.some((c) => c.usedGain + c.usedDividend > 0) ||
    scenario.included.some((i) => input.accounts[i].kind !== 'gensen' && input.accounts[i].gain !== 0)
  )
    verdict = 'file';

  const totalIncome = input.otherIncome === null ? null : input.otherIncome + scenario.includedIncome;
  const warnings: Warnings = {
    incomeIncluded: scenario.includedIncome > 0 && verdict !== 'none',
    familyLimitExceeded:
      totalIncome !== null && verdict !== 'none' && scenario.includedIncome > 0 && totalIncome > FAMILY_LIMIT,
    totalIncome,
    estimated: scenario.withheldEstimated,
    expired: scenario.expired > 0,
  };

  return {
    scenario,
    combinations,
    verdict,
    warnings,
    timeline: timelineOf(scenario.carryOut),
    hasNonGensen: scenario.included.some((i) => input.accounts[i].kind !== 'gensen'),
  };
}

/** 計測の action（入力値は送らない。結果の種類だけ） */
export function trackAction(r: KabuResult): string {
  return `result-${r.verdict}`;
}
