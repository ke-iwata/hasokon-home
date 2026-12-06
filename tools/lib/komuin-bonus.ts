/**
 * 公務員のボーナス（期末手当・勤勉手当）計算機
 *
 * 仕様: docs/features/komuin-bonus-keisan.md
 *
 * ■ 計算の骨組み（国家公務員・一般の職員。地方は条例で国に準じることが多い）
 * - 期末手当 = 期末手当基礎額 × 期末の月数 × 在職期間別割合（給与法 19条の4）
 *   - 期末手当基礎額 = 俸給 + 扶養手当 + それらに対する地域手当 + 役職段階別加算額（同 第4項・第5項）
 * - 勤勉手当 = 勤勉手当基礎額 × 成績率 × 期間率（給与法 19条の7、人事院規則9-40 第10条・第13条）
 *   - 勤勉手当基礎額 = 俸給 + 俸給に対する地域手当 + 役職段階別加算額（**扶養手当は入らない**。同 第3項・第4項）
 *   - 給与法 19条の7 第2項の月数（例：12月期 1.0875）は**支給総額の枠（平均の月数）**で、
 *     しかも枠の計算には扶養手当も入る。個人に当てるのは人事院規則9-40 第13条の成績率で、
 *     「良好（標準）」は枠より低い（上位の成績区分に配る原資を残すため）
 * - 役職段階別加算額 =（俸給 + 俸給に対する地域手当）× 加算割合（人事院規則9-40 別表第一。扶養手当は入らない）
 *
 * ■ 一次情報（2026-12-05 に e-Gov 法令API v2 の改正後の本文で確認した）
 * - 一般職の職員の給与に関する法律（昭和25年法律第95号）
 *   令和8年法律第79号（2026-11-18 公布）による改正後。19条の4 第2項・19条の7 第2項第1号イ
 *   https://laws.e-gov.go.jp/law/325AC1000000095
 * - 人事院規則9-40（期末手当及び勤勉手当）第10条・第13条第1項第1号ハ・別表第一・別表第二・別表第三
 *   2026-11-18 公布の改正後。https://laws.e-gov.go.jp/law/338RJNJ09040000
 * - 地域手当の級地の率：給与法 11条の3 第2項（1級地20%〜5級地4%）
 * - 賞与の源泉徴収の算出率の表：lib/shoyo-gensen-table.ts を共用
 *
 * 【データ更新箇所】
 * - `TERMS`：給与法の改正（例年11〜12月に公布）のたびに次の期の行を足す。
 *   期末の月数は給与法 19条の4 第2項、勤勉の枠は 19条の7 第2項第1号イ、
 *   標準の成績率は人事院規則9-40 第13条第1項第1号ハ。`basis` に公布日を書く
 * - `PRE_REVISION`：「改正前との差」の比較相手。次の改正のときは、それまでの月数に差し替える
 * - `PENSION_RATE_BP` ほか共済の掛金の率・上限
 */

import { lookupRate, type RateRow } from '@/lib/shoyo-gensen-table';
import { withholdingTax } from '@/lib/shoyo-tedori';

/** 月数・成績率は 1万分の1 単位の整数で持つ（1.2875 → 12875）。二進小数の誤差で1円ずれないように */
export const MONTH_UNIT = 10_000;

export interface BonusTerm {
  /** 'YYYY-06' / 'YYYY-12' */
  id: string;
  /** 画面の表示（「2026年12月期」） */
  label: string;
  /** 基準日（6/1・12/1） */
  baseDate: string;
  /** 支給日（6/30・12/10。人事院規則9-40 別表第三） */
  payDate: string;
  /** 期末手当の月数（給与法 19条の4 第2項・一般の職員） */
  kimatsu: number;
  /** 勤勉手当の平均の月数＝支給総額の枠（給与法 19条の7 第2項第1号イ）。参考の行に出すだけ */
  kinbenAverage: number;
  /** 勤勉手当の「良好（標準）」の成績率（人事院規則9-40 第13条第1項第1号ハ）。計算の既定値 */
  kinbenStandard: number;
  /** 根拠の法令（画面に出す） */
  basis: string;
  /** 2026年の改正（年4.70月）で月数が変わった期。「改正前との差」を出す */
  revised: boolean;
  /** 表の最後の期を過ぎたために、前の期と同じと仮定して作った期 */
  assumed?: boolean;
}

const BASIS_R7 = '令和7年12月24日公布の改正給与法・人事院規則9-40（年4.65月）';
const BASIS_R8_DEC = '令和8年11月18日公布の改正給与法・人事院規則9-40（年4.70月。12月期に年間の増分をまとめて支給）';
const BASIS_R8_2027 = '令和8年11月18日公布の改正給与法・人事院規則9-40（2027年4月1日施行。6月期・12月期とも同じ月数）';

/**
 * 支給月数の表（国家公務員・一般の職員・定年前）。【データ更新箇所】
 *
 * | 期 | 期末 | 勤勉（枠） | 勤勉（標準の成績率） |
 * |---|---|---|---|
 * | 2026年6月期 | 1.2625 | 1.0625 | 1.0225 |
 * | 2026年12月期 | 1.2875 | 1.0875 | 1.0475 |
 * | 2027年6月期〜 | 1.275 | 1.075 | 1.035 |
 */
export const TERMS: readonly BonusTerm[] = [
  {
    id: '2026-06',
    label: '2026年6月期',
    baseDate: '2026-06-01',
    payDate: '2026-06-30',
    kimatsu: 12625,
    kinbenAverage: 10625,
    kinbenStandard: 10225,
    basis: BASIS_R7,
    revised: false,
  },
  {
    id: '2026-12',
    label: '2026年12月期',
    baseDate: '2026-12-01',
    payDate: '2026-12-10',
    kimatsu: 12875,
    kinbenAverage: 10875,
    kinbenStandard: 10475,
    basis: BASIS_R8_DEC,
    revised: true,
  },
  {
    id: '2027-06',
    label: '2027年6月期',
    baseDate: '2027-06-01',
    payDate: '2027-06-30',
    kimatsu: 12750,
    kinbenAverage: 10750,
    kinbenStandard: 10350,
    basis: BASIS_R8_2027,
    revised: true,
  },
];

/** 改正前（年4.65月）の各期の月数。「改正前との差」（地方の差額支給の目安）の比較相手。【データ更新箇所】 */
export const PRE_REVISION = {
  kimatsu: 12625,
  kinbenAverage: 10625,
  kinbenStandard: 10225,
  basis: BASIS_R7,
} as const;

function nextTermId(id: string): { id: string; label: string; baseDate: string; payDate: string } {
  const [y, m] = id.split('-').map(Number);
  const ny = m === 6 ? y : y + 1;
  const nm = m === 6 ? 12 : 6;
  const mm = String(nm).padStart(2, '0');
  return {
    id: `${ny}-${mm}`,
    label: `${ny}年${nm}月期`,
    baseDate: `${ny}-${mm}-01`,
    payDate: nm === 6 ? `${ny}-06-30` : `${ny}-12-10`,
  };
}

/**
 * 期の選択肢。今日が表の最後の期の支給日を過ぎていたら、
 * 最後の期と同じ月数で「次の期（未確定）」を1つ足す。
 * @param today 'YYYY-MM-DD'
 */
export function termsFor(today: string): BonusTerm[] {
  const last = TERMS[TERMS.length - 1];
  if (today <= last.payDate) return [...TERMS];
  return [...TERMS, { ...last, ...nextTermId(last.id), assumed: true }];
}

/** 既定の期：今日から見て次に支給される期（表を過ぎたら「未確定」の期） */
export function defaultTerm(today: string): BonusTerm {
  const list = termsFor(today);
  return list.find((t) => today <= t.payDate) ?? list[list.length - 1];
}

/**
 * 在職期間（基準日以前6か月）の区分。人事院規則9-40 別表第二の勤務期間の行と同じ刻み。
 * `kikanritsu` は勤勉手当の期間率（%）、期末の在職期間別割合は `kimatsuRatio()` で月数から出す。
 */
export const SERVICE_PERIODS = [
  { id: '6m', label: '6か月', days: 180, kikanritsu: 100 },
  { id: '5m15', label: '5か月15日以上6か月未満', days: 165, kikanritsu: 95 },
  { id: '5m', label: '5か月以上5か月15日未満', days: 150, kikanritsu: 90 },
  { id: '4m15', label: '4か月15日以上5か月未満', days: 135, kikanritsu: 80 },
  { id: '4m', label: '4か月以上4か月15日未満', days: 120, kikanritsu: 70 },
  { id: '3m15', label: '3か月15日以上4か月未満', days: 105, kikanritsu: 60 },
  { id: '3m', label: '3か月以上3か月15日未満', days: 90, kikanritsu: 50 },
  { id: '2m15', label: '2か月15日以上3か月未満', days: 75, kikanritsu: 40 },
  { id: '2m', label: '2か月以上2か月15日未満', days: 60, kikanritsu: 30 },
  { id: '1m15', label: '1か月15日以上2か月未満', days: 45, kikanritsu: 20 },
  { id: '1m', label: '1か月以上1か月15日未満', days: 30, kikanritsu: 15 },
  { id: '15d', label: '15日以上1か月未満', days: 15, kikanritsu: 10 },
  { id: 'lt15d', label: '15日未満', days: 0, kikanritsu: 5 },
] as const;

export type ServicePeriodId = (typeof SERVICE_PERIODS)[number]['id'];

/** 期末手当の在職期間別割合（%。給与法 19条の4 第2項） */
export function kimatsuRatio(period: ServicePeriodId): number {
  const days = SERVICE_PERIODS.find((p) => p.id === period)?.days ?? 180;
  if (days >= 180) return 100;
  if (days >= 150) return 80;
  if (days >= 90) return 60;
  return 30;
}

/** 勤勉手当の期間率（%。人事院規則9-40 別表第二） */
export function kikanritsu(period: ServicePeriodId): number {
  return SERVICE_PERIODS.find((p) => p.id === period)?.kikanritsu ?? 100;
}

/**
 * 役職段階別加算の割合（行政職俸給表（一）。人事院規則9-40 別表第一）。
 * 7級以上は多くが特定管理職員（月数が違う）なので v1 の選択肢に出さない。
 */
export const KASAN_BY_GRADE: readonly { grade: number; percent: number }[] = [
  { grade: 1, percent: 0 },
  { grade: 2, percent: 0 },
  { grade: 3, percent: 5 },
  { grade: 4, percent: 10 },
  { grade: 5, percent: 10 },
  { grade: 6, percent: 15 },
];

/** 役職段階別加算の割合の上限（給与法 19条の4 第5項「百分の二十を超えない範囲内」） */
export const KASAN_MAX_PERCENT = 20;

/** 地域手当の級地の率（%。給与法 11条の3 第2項）。経過措置があるので画面では自由入力も残す */
export const CHIIKI_RATES: readonly { label: string; percent: number }[] = [
  { label: 'なし', percent: 0 },
  { label: '5級地 4%', percent: 4 },
  { label: '4級地 8%', percent: 8 },
  { label: '3級地 12%', percent: 12 },
  { label: '2級地 16%', percent: 16 },
  { label: '1級地 20%', percent: 20 },
];

// ─── 共済の掛金 ────────────────────────────────────────────────
// 【データ更新箇所】率は 1万分の1（basis point）。

/** 厚生年金保険の掛金（本人）。保険料率18.3%の折半（厚生年金保険法 81条4項） */
export const PENSION_RATE_BP = 915;
/** 退職等年金給付の掛金（本人）。国家公務員共済組合の率。組合の規定で確認する目安 */
export const TAISHOKU_RATE_BP = 75;
/** 短期（＋介護・子ども・子育て支援金）の掛金率の既定値。組合ごとに違うので目安 */
export const DEFAULT_SHORT_RATE_PERCENT = 4.5;
/** 標準期末手当等の額の上限（厚生年金・退職等年金給付）：1回150万円 */
export const PENSION_BONUS_CAP = 1_500_000;
/** 標準期末手当等の額の上限（短期）：年度の累計573万円 */
export const SHORT_BONUS_CAP_YEARLY = 5_730_000;

// ─── 計算 ──────────────────────────────────────────────────────

export interface KomuinBonusInput {
  /** 俸給月額（給料月額）（円） */
  salary: number;
  /** 扶養手当の月額（円） */
  fuyo: number;
  /** 地域手当の率（%。小数可） */
  chiikiPercent: number;
  /** 役職段階別加算の割合（%。0〜20） */
  kasanPercent?: number;
  /** 在職期間の区分（既定 6か月） */
  period?: ServicePeriodId;
  /** 期末手当の月数（1万分の1単位）。地方の条例で差し替えるとき */
  kimatsuMonths: number;
  /** 勤勉手当の成績率（1万分の1単位） */
  kinbenRate: number;
}

export interface KomuinBonusResult {
  /** 俸給に対する地域手当 */
  chiikiOnSalary: number;
  /** 俸給・扶養手当に対する地域手当（期末の基礎額に入る） */
  chiikiOnSalaryAndFuyo: number;
  /** 役職段階別加算額 */
  kasan: number;
  /** 期末手当基礎額 */
  kimatsuBase: number;
  /** 勤勉手当基礎額（扶養手当を含まない） */
  kinbenBase: number;
  /** 期末の在職期間別割合（%） */
  kimatsuRatio: number;
  /** 勤勉の期間率（%） */
  kikanritsu: number;
  kimatsu: number;
  kinben: number;
  total: number;
}

const toBp = (percent: number) => Math.round(Math.max(0, percent) * 100);
const floorBp = (amount: number, bp: number) => Math.floor((amount * bp) / 10_000);

/** 期末手当・勤勉手当を別々に計算する（1円未満切り捨て） */
export function calcKomuinBonus(input: KomuinBonusInput): KomuinBonusResult {
  const salary = Math.max(0, Math.floor(input.salary));
  const fuyo = Math.max(0, Math.floor(input.fuyo));
  const chiikiBp = toBp(input.chiikiPercent);
  const kasanBp = Math.min(toBp(input.kasanPercent ?? 0), KASAN_MAX_PERCENT * 100);
  const period = input.period ?? '6m';

  const chiikiOnSalary = floorBp(salary, chiikiBp);
  const chiikiOnSalaryAndFuyo = floorBp(salary + fuyo, chiikiBp);
  // 加算額の基になるのは俸給と俸給に対する地域手当だけ（扶養手当は入らない）
  const kasan = floorBp(salary + chiikiOnSalary, kasanBp);

  const kimatsuBase = salary + fuyo + chiikiOnSalaryAndFuyo + kasan;
  const kinbenBase = salary + chiikiOnSalary + kasan;

  const ratio = kimatsuRatio(period);
  const kr = kikanritsu(period);
  const kimatsuMonths = Math.max(0, Math.round(input.kimatsuMonths));
  const kinbenRate = Math.max(0, Math.round(input.kinbenRate));

  const kimatsu = Math.floor((kimatsuBase * kimatsuMonths * ratio) / (MONTH_UNIT * 100));
  const kinben = Math.floor((kinbenBase * kinbenRate * kr) / (MONTH_UNIT * 100));

  return {
    chiikiOnSalary,
    chiikiOnSalaryAndFuyo,
    kasan,
    kimatsuBase,
    kinbenBase,
    kimatsuRatio: ratio,
    kikanritsu: kr,
    kimatsu,
    kinben,
    total: kimatsu + kinben,
  };
}

/** 国の月数でそのまま計算するときの入力を作る */
export function nationalMonths(term: Pick<BonusTerm, 'kimatsu' | 'kinbenStandard'>) {
  return { kimatsuMonths: term.kimatsu, kinbenRate: term.kinbenStandard };
}

export interface KyosaiPremiums {
  /** 標準期末手当等の額（1,000円未満切り捨て・上限前） */
  standardBonus: number;
  /** 厚生年金・退職等年金給付の計算に使った額（150万円で頭打ち） */
  pensionStandardBonus: number;
  /** 短期の計算に使った額（年度累計573万円で頭打ち） */
  shortStandardBonus: number;
  pension: number;
  taishoku: number;
  short: number;
  /** 雇用保険料。常勤の国家・地方公務員は適用除外なので常に0 */
  employment: 0;
  total: number;
  pensionCapped: boolean;
}

/**
 * 共済の掛金（本人負担）。1円未満切り捨て。
 * @param shortRatePercent 短期・介護（・子ども・子育て支援金）の掛金率の合計（%）
 * @param priorThisFiscalYear 今年度に既に受け取った期末・勤勉手当の合計（短期の上限の判定用）
 */
export function kyosaiPremiums(
  bonus: number,
  shortRatePercent: number,
  priorThisFiscalYear = 0,
): KyosaiPremiums {
  const standardBonus = Math.floor(Math.max(0, bonus) / 1000) * 1000;
  const pensionStandardBonus = Math.min(standardBonus, PENSION_BONUS_CAP);
  const priorStd = Math.floor(Math.max(0, priorThisFiscalYear) / 1000) * 1000;
  const shortStandardBonus = Math.min(standardBonus, Math.max(0, SHORT_BONUS_CAP_YEARLY - priorStd));
  const pension = floorBp(pensionStandardBonus, PENSION_RATE_BP);
  const taishoku = floorBp(pensionStandardBonus, TAISHOKU_RATE_BP);
  const short = floorBp(shortStandardBonus, toBp(shortRatePercent));
  return {
    standardBonus,
    pensionStandardBonus,
    shortStandardBonus,
    pension,
    taishoku,
    short,
    employment: 0,
    total: pension + taishoku + short,
    pensionCapped: pensionStandardBonus < standardBonus,
  };
}

export interface TedoriInput {
  /** 期末手当＋勤勉手当 */
  bonus: number;
  /** 前月の給与（社会保険料等控除後）。0以下は「前月に給与が無い」 */
  prevAfterSocial: number;
  /** 扶養親族等の数（甲欄） */
  dependents: number;
  /** 短期＋介護の掛金率（%） */
  shortRatePercent: number;
}

export interface TedoriResult {
  premiums: KyosaiPremiums;
  /** 月額表で計算する特例に当たるとき（金額は出さない） */
  special: 'no-prev-salary' | 'over-10x' | null;
  rate: RateRow | null;
  incomeTax: number | null;
  net: number | null;
}

/** 手取りの概算：共済の掛金と源泉所得税を引く（住民税は賞与から引かれない） */
export function calcTedori(input: TedoriInput): TedoriResult {
  const bonus = Math.max(0, input.bonus);
  const premiums = kyosaiPremiums(bonus, input.shortRatePercent);
  const afterSocial = bonus - premiums.total;
  const prev = Math.max(0, input.prevAfterSocial);
  let special: TedoriResult['special'] = null;
  if (prev <= 0) special = 'no-prev-salary';
  else if (afterSocial > prev * 10) special = 'over-10x';
  if (special) return { premiums, special, rate: null, incomeTax: null, net: null };
  const rate = lookupRate(prev, input.dependents, false);
  const incomeTax = withholdingTax(afterSocial, rate.rateMilli);
  return { premiums, special: null, rate, incomeTax, net: bonus - premiums.total - incomeTax };
}

/** 月数（1万分の1単位）を画面の文字列に（12875 → '1.2875'、12750 → '1.275'） */
export function monthsLabel(units: number): string {
  return (units / MONTH_UNIT).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

/** 画面の入力（'1.2875'）を 1万分の1単位に。読めなければ null */
export function parseMonths(text: string): number | null {
  const v = Number(text);
  if (!Number.isFinite(v) || v < 0 || text.trim() === '') return null;
  return Math.round(v * MONTH_UNIT);
}

// ─── 早見表 ───────────────────────────────────────────────────

/** 早見表の俸給月額（20万〜50万円の7行） */
export const TABLE_SALARIES: readonly number[] = [
  200_000, 250_000, 300_000, 350_000, 400_000, 450_000, 500_000,
];

export interface QuickRow {
  salary: number;
  kimatsu: number;
  kinben: number;
  total: number;
}

/** 早見表：扶養なし・地域手当0%・加算0%・在職6か月・標準の成績率 */
export function quickTable(term: BonusTerm): QuickRow[] {
  return TABLE_SALARIES.map((salary) => {
    const r = calcKomuinBonus({ salary, fuyo: 0, chiikiPercent: 0, ...nationalMonths(term) });
    return { salary, kimatsu: r.kimatsu, kinben: r.kinben, total: r.total };
  });
}
