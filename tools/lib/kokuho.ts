/**
 * 国民健康保険料の計算の部品（料率の表・軽減の判定・世帯の年額）。
 *
 * 仕様: docs/features/kokuho-hokenryo-keisan.md
 *
 * 国民健康保険料 計算機（app/kokuho-hokenryo/）と、退職後の健康保険 比較
 * （lib/taishokugo-kenko-hoken.ts）の両方がここを使う。**料率の表を2か所に置かない。**
 * もともと taishokugo-kenko-hoken.ts にあった `KOKUHO_TABLES`・`kokuhoAnnual()` を移したもの。
 *
 * ■ 2つの入口
 * - `kokuhoAnnual()`：退職後の比較用。本人の所得だけを数え、家族は人数だけ（所得0円）
 * - `kokuhoHousehold()`：国保料の計算機用。加入者ごとの給与・年金・その他の所得を足し、
 *   国保に入っていない世帯主（擬制世帯主）の所得を軽減の判定にだけ数え、平等割・月割り・
 *   産前産後の免除まで見る
 *
 * ■ 端数の約束
 * 所得割（世帯の基礎の合計 × 率）・軽減後の均等割・平等割は区分ごとに円未満切り捨て。
 * 年額の合計は丸めない（新宿区の計算例の年額 190,859円などが1円単位）。
 * 普通徴収の各期（6月〜翌3月の10期）は10円未満を切り捨て、端数は第1期（6月）にまとめる
 * （新宿区の計算例：190,859円 → 6月 19,139円・7月〜3月 19,080円）。
 *
 * ■ 一次情報（2026-12-23 に確認）
 * - e-Gov 法令検索「国民健康保険法」（76条）・同施行令（29条の7・29条の7の2）
 *   https://laws.e-gov.go.jp/law/333AC0000000192
 * - 東京都 保健医療局「令和8年度 特別区国民健康保険料一覧表」（令和8年4月1日現在）
 *   https://www.hokeniryo.metro.tokyo.lg.jp/documents/d/hokeniryo/tokubetuku202605-pdf
 * - 大田区「保険料の計算方法」 https://www.city.ota.tokyo.jp/seikatsu/kokunen/kokuho/hokenryou/keisan.html
 * - 新宿区「保険料の計算例について」（令和8年度の計算例3つ。tests/kokuho.test.ts）
 *   https://www.city.shinjuku.lg.jp/hoken/hoken01_002029.html
 * - 目黒区「保険料の計算方法」（基礎控除の段階：合計所得2,400万円超で縮む）
 *   https://www.city.meguro.tokyo.jp/kokuho/kurashi/kokuho/keisan.html
 * - 名古屋市「所得基準による減額制度の対象となる基準所得額」（給与所得者等の定義・65歳以上の15万円）
 *   https://www.city.nagoya.jp/kurashi/hoken/1011736/1011793/1011807/1011809.html
 * - 中央区「未就学児の均等割額の減額」（低所得の軽減後の額の2分の1）
 *   https://www.city.chuo.lg.jp/kurasi/kokuminkenko/kokuminkenko1/fhonen_20100326151515959.html
 */

import { salaryIncomeByTable } from '@/lib/furusato-nozei';
import { salaryIncomeByTableR7 } from '@/lib/nenmatsu-chosei';
import { pensionIncome, publicPensionDeduction } from '@/lib/nenkin-kojo';

/** 制度データを最後に一次情報と突き合わせた日 */
export const KOKUHO_DATA_CHECKED_AT = '2026-12-23';

/** 非自発的失業者の軽減：給与所得を 30/100 とみなす */
export const INVOLUNTARY_RATIO_PERCENT = 30;

// ------------------------------------------------------------ 国保の料率

/** 国保の 1 区分の料率。率は「万分率」（7.51% → 751）で持つ（小数の誤差を避けるため） */
export interface KokuhoPart {
  /** 所得割率（万分率） */
  rate: number;
  /** 均等割額（1人。未就学児・18歳未満の扱いは区分ごと） */
  perCapita: number;
  /** 平等割額（1世帯）。特別区は平等割が無いので省略（0円）。政令市の多くにはある */
  perHousehold?: number;
  /** 賦課限度額 */
  cap: number;
}

export interface KokuhoTable {
  /** 年度（4月始まり） */
  fiscalYear: number;
  /** 表の名前（画面の注記に出す） */
  label: string;
  /** 医療（基礎）分。未就学児の均等割は5割 */
  iryo: KokuhoPart;
  /** 後期高齢者支援金分。未就学児の均等割は5割 */
  shien: KokuhoPart;
  /** 介護納付金分（40〜64歳だけ） */
  kaigo: KokuhoPart;
  /** 子ども・子育て支援納付金分。perCapita は18歳以上の額（18歳未満は0円） */
  kodomo: KokuhoPart;
  /** 所得割の基礎の控除（旧ただし書き所得＝総所得金額等 − これ） */
  baseDeduction: number;
  /** 均等割の軽減の基準額 */
  keigen: { base: number; perMember5: number; perMember2: number; perEarner: number };
}

/**
 * 【データ更新箇所】特別区（東京23区）の共通基準の国保の料率（年度つき）。
 *
 * 令和8年度の値は大田区「保険料の計算方法」（確定した料率）で 2026-10-31 に確認し、
 * 豊島区の国保運営協議会資料（改正案の表1・表2）と一致した。
 * 子ども・子育て支援納付金分の均等割 1,873円は 1,800円＋18歳未満の10割軽減分の加算73円。
 * 令和9年度の数字（2027年1〜3月に各区が決める）が出たら、表を1つ足すだけで
 * 2027-04 以降の月（退職後の比較）・令和9年度（国保料の計算機）がそちらで計算される。
 *
 * **23区すべてがこの料率ではない**（2026-12-23 に東京都「令和8年度 特別区国民健康保険料一覧表」
 * （令和8年4月1日現在）で確認）。限度額と軽減は全区共通だが、料率は
 * - 中野区：医療 8.03%・47,100円／後期 2.94%・17,400円／介護 2.53%・17,700円
 * - 江戸川区：医療 7.83%・48,900円／後期 2.84%・17,400円／介護 2.45%・17,400円／子ども 1,780円＋90円
 * - 目黒区：介護分の所得割だけ 2.35%
 * が違い、残る20区がこの表と同じ。画面（UNIFIED_WARDS_NOTE）でそう書き、3区の人には料率を入れてもらう。
 * https://www.hokeniryo.metro.tokyo.lg.jp/documents/d/hokeniryo/tokubetuku202605-pdf
 *
 * **被用者保険の支援金率（lib/kosodate-shienkin.ts の FISCAL_YEARS）と国保の子ども分の率は別物**なので、ここで持つ。
 */
export const KOKUHO_TABLES: readonly KokuhoTable[] = [
  {
    fiscalYear: 2026,
    label: '特別区（東京23区）令和8年度',
    iryo: { rate: 751, perCapita: 47_600, cap: 670_000 },
    shien: { rate: 280, perCapita: 17_600, cap: 260_000 },
    kaigo: { rate: 243, perCapita: 17_800, cap: 170_000 },
    kodomo: { rate: 27, perCapita: 1_873, cap: 30_000 },
    baseDeduction: 430_000,
    keigen: { base: 430_000, perMember5: 310_000, perMember2: 570_000, perEarner: 100_000 },
  },
];

/** 特別区の共通基準と料率が違う区（東京都の一覧表。2026-12-23 確認）。画面の選択肢の下に出す */
export const UNIFIED_WARDS_NOTE =
  '中野区・江戸川区は料率が違い、目黒区は介護分の所得割率だけが違います（2.35%）。この3区の人は「自分で入れる」で区の料率を入れてください';

/** 年度の表を引く。無い年度は直前（なければ最初）の年度で代用し、proxy を立てる */
export function kokuhoTableFor(
  fy: number,
  tables: readonly KokuhoTable[] = KOKUHO_TABLES,
): { table: KokuhoTable; proxy: boolean } {
  const exact = tables.find((t) => t.fiscalYear === fy);
  if (exact) return { table: exact, proxy: false };
  const before = tables.filter((t) => t.fiscalYear < fy);
  const table = before.length > 0 ? before[before.length - 1] : tables[0];
  return { table, proxy: true };
}

// ================================================================ 退職後の比較用（本人の所得だけ）

/** 一緒に国保に入る家族（本人を除く）。所得は無いものとして扱う */
export interface Family {
  /** 未就学児 */
  preschool: number;
  /** 18歳未満（未就学児を除く） */
  minor: number;
  /** 40〜64歳 */
  kaigo: number;
  /** それ以外の18歳以上 */
  adult: number;
}

export const NO_FAMILY: Family = { preschool: 0, minor: 0, kaigo: 0, adult: 0 };

export const familyCount = (f: Family) => f.preschool + f.minor + f.kaigo + f.adult;

export interface KokuhoIncome {
  /** 本人の給与所得（給与収入 − 給与所得控除） */
  salaryIncome: number;
  /** 本人の給与以外の所得 */
  otherIncome: number;
  /** 給与所得者等か（給与収入があるか）。軽減の基準額の「給与所得者等の数」に使う */
  hasSalary: boolean;
  /** 非自発的失業者の軽減（給与所得を 30/100 とみなす）をかけるか */
  involuntary: boolean;
}

export interface KokuhoBreakdown {
  iryo: number;
  shien: number;
  kaigo: number;
  kodomo: number;
  total: number;
  /** 均等割の軽減割合（0・2・5・7割） */
  keigenTenths: KeigenTenths;
  /** 所得割の基礎（旧ただし書き所得） */
  base: number;
}

/** 均等割・平等割の軽減割合 */
export type KeigenTenths = 0 | 2 | 5 | 7;

/** 軽減の3本の線（世帯の軽減判定所得がこれ以下ならその割合） */
export interface KeigenLines {
  7: number;
  5: number;
  2: number;
}

/**
 * 軽減の線（国民健康保険法施行令29条の7 5項）。
 * 7割：基準額＋10万円×(給与所得者等の数−1)。5割・2割はそれに 1人あたりの加算 × 加入者数 を足す
 */
export function keigenLines(table: KokuhoTable, members: number, earners: number): KeigenLines {
  const k = table.keigen;
  const line7 = k.base + k.perEarner * Math.max(0, earners - 1);
  return { 7: line7, 5: line7 + k.perMember5 * members, 2: line7 + k.perMember2 * members };
}

/** 判定所得と線から軽減割合 */
export function keigenOf(judgeIncome: number, lines: KeigenLines): KeigenTenths {
  if (judgeIncome <= lines[7]) return 7;
  if (judgeIncome <= lines[5]) return 5;
  if (judgeIncome <= lines[2]) return 2;
  return 0;
}

/** 軽減後の額（円未満切り捨て） */
const reduceBy = (raw: number, tenths: KeigenTenths) => Math.floor((raw * (10 - tenths)) / 10);

/**
 * 国保の年額（その年度に12か月入っていた場合）。退職後の比較用。
 * 区分ごとに min(所得割 + 均等割（軽減後）+ 平等割（軽減後）, 限度額)。
 */
export function kokuhoAnnual(input: {
  income: KokuhoIncome;
  family: Family;
  /** 本人が介護分の対象（40〜64歳）か */
  selfKaigo: boolean;
  table: KokuhoTable;
}): KokuhoBreakdown {
  const { income, family, selfKaigo, table } = input;
  const salary = income.involuntary
    ? Math.floor((income.salaryIncome * INVOLUNTARY_RATIO_PERCENT) / 100)
    : income.salaryIncome;
  const total = Math.max(0, salary + Math.max(0, income.otherIncome));
  const base = Math.max(0, total - table.baseDeduction);

  const members = 1 + familyCount(family);
  const earners = income.hasSalary ? 1 : 0;
  const keigenTenths = keigenOf(total, keigenLines(table, members, earners));

  const shotokuwari = (part: KokuhoPart) => Math.floor((base * part.rate) / 10_000);
  const reduce = (raw: number) => reduceBy(raw, keigenTenths);

  // 医療・後期：未就学児は均等割5割
  const fullHeads = 1 + family.minor + family.kaigo + family.adult;
  const capitaIryoShien = (p: KokuhoPart) =>
    p.perCapita * fullHeads + (p.perCapita / 2) * family.preschool;

  const part = (p: KokuhoPart, kintouRaw: number, hasShotoku: boolean) =>
    Math.min(
      p.cap,
      (hasShotoku ? shotokuwari(p) : 0) + reduce(kintouRaw) + reduce(p.perHousehold ?? 0),
    );

  const iryo = part(table.iryo, capitaIryoShien(table.iryo), true);
  const shien = part(table.shien, capitaIryoShien(table.shien), true);

  const kaigoHeads = (selfKaigo ? 1 : 0) + family.kaigo;
  const kaigo = kaigoHeads === 0 ? 0 : part(table.kaigo, table.kaigo.perCapita * kaigoHeads, selfKaigo);

  // 子ども分：18歳未満は均等割0円
  const adults = 1 + family.kaigo + family.adult;
  const kodomo = part(table.kodomo, table.kodomo.perCapita * adults, true);

  return { iryo, shien, kaigo, kodomo, total: iryo + shien + kaigo + kodomo, keigenTenths, base };
}

/**
 * 給与収入 → 給与所得（その所得の年の給与所得控除。別表第五）。
 * 令和7年分以前は最低保障65万円、令和8年分以後は74万円の表を使う
 */
export function salaryIncomeOf(salary: number, incomeYear: number): number {
  const s = Math.floor(Math.max(0, salary));
  if (s <= 0) return 0;
  return incomeYear <= 2025 ? salaryIncomeByTableR7(s) : salaryIncomeByTable(s);
}

// ================================================================ 世帯の国保料（国保料の計算機）

/**
 * 加入者の年齢の区分。**75歳以上は後期高齢者医療制度に移るので国保の区分に無い**。
 * - preschool：未就学児（医療・後期の均等割5割、子ども分の均等割0円）
 * - minor：18歳に達する日以後の最初の3月31日まで（子ども分の均等割0円）
 * - adult：19〜39歳
 * - kaigo：40〜64歳（介護分あり）
 * - senior：65〜74歳（介護分は介護保険料として別に払う。年金は65歳以上の控除）
 */
export type AgeBand = 'preschool' | 'minor' | 'adult' | 'kaigo' | 'senior';

export const AGE_BANDS: readonly { value: AgeBand; label: string }[] = [
  { value: 'preschool', label: '未就学児' },
  { value: 'minor', label: '18歳の年度末まで' },
  { value: 'adult', label: '19〜39歳' },
  { value: 'kaigo', label: '40〜64歳（介護分あり）' },
  { value: 'senior', label: '65〜74歳' },
];

/** 加入者の上限（画面の行の数） */
export const MAX_MEMBERS = 8;

/** 給与所得者等の線（施行令29条の7 5項1号。名古屋市の案内） */
export const EARNER_SALARY_OVER = 550_000;
export const EARNER_PENSION_OVER_UNDER65 = 600_000;
export const EARNER_PENSION_OVER_65 = 1_250_000;

/** 65歳以上の公的年金等の所得から、軽減の判定のときだけ引く額 */
export const SENIOR_PENSION_JUDGE_DEDUCTION = 150_000;

/** 所得金額調整控除（給与と年金の両方がある人。租税特別措置法41条の3の3第2項）の各10万円 */
const ADJUST_EACH = 100_000;

/** 「あと◯円で◯割軽減」を出す幅（線の上この額までの世帯だけに出す） */
export const NEAR_LINE_GAP = 100_000;

export interface MemberInput {
  ageBand: AgeBand;
  /** 前年の給与収入 */
  salary: number;
  /** 前年の公的年金等の収入（遺族・障害年金は非課税なので入れない） */
  pension: number;
  /** その他の所得（事業・不動産・雑。所得で入れる。赤字は0として扱う） */
  other: number;
  /** 非自発的失業者の軽減（給与所得を 30/100 とみなす）の対象か */
  involuntary: boolean;
}

/** 国保に入っていない世帯主（擬制世帯主）。所得は軽減の判定にだけ数える */
export interface OutsideHeadInput {
  salary: number;
  pension: number;
  other: number;
  /** 前年の12月31日に65歳以上か */
  age65: boolean;
}

export interface MaternityInput {
  /** 出産する加入者（members の添字） */
  memberIndex: number;
  /** 出産予定月 'YYYY-MM' */
  dueYm: string;
  /** 多胎妊娠か */
  multiple: boolean;
}

export interface HouseholdInput {
  /** 年度（4月始まり）。前年（fiscalYear − 1 年）の所得で計算する */
  fiscalYear: number;
  table: KokuhoTable;
  members: readonly MemberInput[];
  outsideHead?: OutsideHeadInput | null;
  /** その年度に国保に入っている月数（1〜12）。既定 12 */
  months?: number;
  maternity?: MaternityInput | null;
}

/** 1人の所得の内訳 */
export interface IncomeDetail {
  salaryIncome: number;
  pensionIncome: number;
  otherIncome: number;
  /** 総所得金額等 */
  total: number;
  /** 所得割の基礎（旧ただし書き所得） */
  base: number;
  /** 軽減の判定に数える所得（65歳以上は年金所得から15万円を引く） */
  judge: number;
  /** 給与所得者等か */
  earner: boolean;
}

export type PartKey = 'iryo' | 'shien' | 'kaigo' | 'kodomo';

export const PART_LABELS: Readonly<Record<PartKey, string>> = {
  iryo: '医療分',
  shien: '後期高齢者支援金分',
  kaigo: '介護分',
  kodomo: '子ども・子育て支援納付金分',
};

export interface PartDetail {
  key: PartKey;
  /** この世帯にかかる区分か（介護分は40〜64歳がいるときだけ） */
  applies: boolean;
  /** 所得割（基礎の合計 × 率） */
  shotokuwari: number;
  /** 均等割の対象の人数（未就学児は医療・後期で0.5人分と数えない。人数のまま） */
  heads: number;
  /** 均等割（軽減前。未就学児の5割・18歳未満の子ども分0円は反映ずみ） */
  kintouGross: number;
  /** 均等割（7/5/2割の軽減と未就学児の5割の後） */
  kintou: number;
  /** 平等割（軽減前） */
  byodoGross: number;
  /** 平等割（軽減後） */
  byodo: number;
  /** 所得割＋均等割＋平等割（限度額の前） */
  raw: number;
  /** 限度額で頭打ちしたか */
  capped: boolean;
  /** 12か月の年額（限度額の後） */
  annual: number;
  /** その年度に払う額（月割り・産前産後の免除の後） */
  amount: number;
}

export interface HouseholdResult {
  members: IncomeDetail[];
  outsideHead: IncomeDetail | null;
  parts: PartDetail[];
  /** 12か月入っていた場合の年額 */
  annualFull: number;
  /** その年度に払う額 */
  total: number;
  months: number;
  /** 12か月で割った額（円未満切り捨て） */
  perMonth: number;
  /** 普通徴収の10期（6月〜翌3月）。12か月加入のときだけ */
  installments: { first: number; rest: number } | null;
  keigen: {
    tenths: KeigenTenths;
    /** 世帯の軽減判定所得（擬制世帯主を含む） */
    judgeIncome: number;
    lines: KeigenLines;
    members: number;
    earners: number;
    /** 次の線までの額（線の上 NEAR_LINE_GAP 以内のときだけ） */
    near: { tenths: Exclude<KeigenTenths, 0>; gap: number } | null;
  };
  /** 産前産後の免除がかかる月（その年度の中だけ。'YYYY-MM'） */
  exemptMonths: string[];
}

/** 所得割の基礎控除（合計所得2,400万円超で段階的に縮む。目黒区の案内） */
export function baseDeductionFor(total: number, full: number): number {
  if (total <= 24_000_000) return full;
  if (total <= 24_500_000) return Math.min(full, 290_000);
  if (total <= 25_000_000) return Math.min(full, 150_000);
  return 0;
}

/**
 * 1人の前年の所得。
 * 給与所得は salaryIncomeOf()、年金は lib/nenkin-kojo.ts の公的年金等控除（**表をここに持たない**）。
 * 給与と年金の両方があれば所得金額調整控除（最大10万円）を給与所得から引き、
 * 非自発的失業者は給与所得を 30/100 にする（所得割と軽減判定の両方）。
 */
export function incomeDetailOf(
  person: { salary: number; pension: number; other: number; involuntary?: boolean },
  age65: boolean,
  incomeYear: number,
  baseDeduction: number,
): IncomeDetail {
  const salary = Math.max(0, person.salary);
  const pension = Math.max(0, person.pension);
  const otherIncome = Math.max(0, Math.floor(person.other));
  const salaryRaw = salaryIncomeOf(salary, incomeYear);
  const pensionDed = publicPensionDeduction(age65, pension, salaryRaw + otherIncome);
  const pensionInc = pensionIncome(pension, pensionDed);
  const adjust =
    salaryRaw > 0 && pensionInc > 0
      ? Math.max(0, Math.min(salaryRaw, ADJUST_EACH) + Math.min(pensionInc, ADJUST_EACH) - ADJUST_EACH)
      : 0;
  let salaryInc = salaryRaw - adjust;
  if (person.involuntary) salaryInc = Math.floor((salaryInc * INVOLUNTARY_RATIO_PERCENT) / 100);
  const total = salaryInc + pensionInc + otherIncome;
  const base = Math.max(0, total - baseDeductionFor(total, baseDeduction));
  const judgePension = age65 ? Math.max(0, pensionInc - SENIOR_PENSION_JUDGE_DEDUCTION) : pensionInc;
  const earner =
    salary > EARNER_SALARY_OVER ||
    pension > (age65 ? EARNER_PENSION_OVER_65 : EARNER_PENSION_OVER_UNDER65);
  return {
    salaryIncome: salaryInc,
    pensionIncome: pensionInc,
    otherIncome,
    total,
    base,
    judge: salaryInc + judgePension + otherIncome,
    earner,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
}

/** 'YYYY-MM' として読めるか */
export function isYm(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

/**
 * 産前産後の免除の月（国民健康保険法76条の2。令和6年1月〜）。
 * 出産予定月の前月から4か月、多胎は3か月前から6か月。
 */
export function maternityMonths(dueYm: string, multiple: boolean): string[] {
  if (!isYm(dueYm)) return [];
  const from = multiple ? -3 : -1;
  const out: string[] = [];
  for (let i = from; i <= 2; i += 1) out.push(addMonths(dueYm, i));
  return out;
}

/** 年度の月（4月〜翌3月） */
export function fiscalYearMonths(fy: number): string[] {
  return Array.from({ length: 12 }, (_, i) => addMonths(`${fy}-04`, i));
}

/**
 * 世帯の国保料（その年度）。
 *
 * - 所得割：区分ごとに、加入者の基礎の合計 × 率（介護分は40〜64歳の人の基礎だけ）
 * - 均等割：加入者ごと。未就学児は医療・後期で**軽減後の額の5割**、子ども分は18歳の年度末まで0円
 * - 平等割：1世帯。軽減は平等割にもかかる
 * - 軽減の判定は世帯主（国保に入っていない世帯主も）と加入者全員の所得の合計で、
 *   65歳以上の年金所得は15万円を引く
 * - 月割り：区分ごとに 年額 × 月数 ÷ 12。産前産後の免除の月は、出産する人の所得割・均等割を除いた額
 */
export function kokuhoHousehold(input: HouseholdInput): HouseholdResult {
  const { table, fiscalYear } = input;
  const incomeYear = fiscalYear - 1;
  const months = Math.min(12, Math.max(1, Math.floor(input.months ?? 12)));
  const members = input.members.slice(0, MAX_MEMBERS);

  const details = members.map((m) =>
    incomeDetailOf(m, m.ageBand === 'senior', incomeYear, table.baseDeduction),
  );
  const head = input.outsideHead
    ? incomeDetailOf({ ...input.outsideHead }, input.outsideHead.age65, incomeYear, table.baseDeduction)
    : null;

  const judgeIncome = details.reduce((s, d) => s + d.judge, 0) + (head?.judge ?? 0);
  const earners = details.filter((d) => d.earner).length + (head?.earner ? 1 : 0);
  const lines = keigenLines(table, members.length, earners);
  const tenths = keigenOf(judgeIncome, lines);
  let near: HouseholdResult['keigen']['near'] = null;
  if (tenths !== 7) {
    const next: Exclude<KeigenTenths, 0> = tenths === 0 ? 2 : tenths === 2 ? 5 : 7;
    const gap = judgeIncome - lines[next];
    if (gap > 0 && gap <= NEAR_LINE_GAP) near = { tenths: next, gap };
  }

  // 産前産後の免除
  const mat = input.maternity;
  const motherIdx =
    mat && mat.memberIndex >= 0 && mat.memberIndex < members.length ? mat.memberIndex : -1;
  const fyMonths = new Set(fiscalYearMonths(fiscalYear));
  const exemptMonths =
    motherIdx >= 0 && mat ? maternityMonths(mat.dueYm, mat.multiple).filter((ym) => fyMonths.has(ym)) : [];
  const exemptCount = Math.min(months, exemptMonths.length);

  const isKaigo = (b: AgeBand) => b === 'kaigo';
  const isChild = (b: AgeBand) => b === 'preschool' || b === 'minor';

  const partOf = (key: PartKey): PartDetail => {
    const p = table[key];
    const inPart = members.map((m) => (key === 'kaigo' ? isKaigo(m.ageBand) : true));
    const applies = inPart.some(Boolean);
    const baseSum = details.reduce((s, d, i) => s + (inPart[i] ? d.base : 0), 0);
    const shotokuwari = applies ? Math.floor((baseSum * p.rate) / 10_000) : 0;

    // 1人ごとの均等割（軽減前・軽減後）
    const capita = members.map((m, i) => {
      if (!inPart[i]) return { gross: 0, net: 0, counted: false };
      if (key === 'kodomo' && isChild(m.ageBand)) return { gross: 0, net: 0, counted: true };
      const reduced = reduceBy(p.perCapita, tenths);
      if ((key === 'iryo' || key === 'shien') && m.ageBand === 'preschool') {
        return { gross: Math.floor(p.perCapita / 2), net: Math.floor(reduced / 2), counted: true };
      }
      return { gross: p.perCapita, net: reduced, counted: true };
    });
    const kintouGross = capita.reduce((s, c) => s + c.gross, 0);
    const kintou = capita.reduce((s, c) => s + c.net, 0);
    const byodoGross = applies ? (p.perHousehold ?? 0) : 0;
    const byodo = reduceBy(byodoGross, tenths);
    const raw = shotokuwari + kintou + byodo;
    const annual = Math.min(p.cap, raw);

    // 出産する人の分（所得割・均等割）を除いた月の額
    let exemptRaw = raw;
    if (motherIdx >= 0 && inPart[motherIdx]) {
      const baseWithout = baseSum - details[motherIdx].base;
      const shotokuWithout = Math.floor((baseWithout * p.rate) / 10_000);
      exemptRaw = shotokuWithout + (kintou - capita[motherIdx].net) + byodo;
    }
    const exemptAnnual = Math.min(p.cap, exemptRaw);
    const amount = applies
      ? Math.floor(((months - exemptCount) * annual + exemptCount * exemptAnnual) / 12)
      : 0;

    return {
      key,
      applies,
      shotokuwari,
      heads: capita.filter((c) => c.counted).length,
      kintouGross,
      kintou,
      byodoGross,
      byodo,
      raw: applies ? raw : 0,
      capped: applies && raw > p.cap,
      annual: applies ? annual : 0,
      amount,
    };
  };

  const parts = (['iryo', 'shien', 'kaigo', 'kodomo'] as const).map(partOf);
  const annualFull = parts.reduce((s, p) => s + p.annual, 0);
  const total = parts.reduce((s, p) => s + p.amount, 0);

  return {
    members: details,
    outsideHead: head,
    parts,
    annualFull,
    total,
    months,
    perMonth: Math.floor(total / 12),
    installments: months === 12 ? installmentsOf(total) : null,
    keigen: { tenths, judgeIncome, lines, members: members.length, earners, near },
    exemptMonths,
  };
}

/**
 * 普通徴収の10期（6月〜翌3月）。各期は10円未満を切り捨て、端数は第1期（6月）に足す。
 * 新宿区の計算例（190,859円 → 6月 19,139円・7月〜3月 19,080円）と同じ
 */
export function installmentsOf(total: number): { first: number; rest: number } {
  const rest = Math.floor(total / 10 / 10) * 10;
  return { first: total - rest * 9, rest };
}

// ------------------------------------------------------------ 料率の手入力

/** 手で入れる料率の上限（これを超える・負数・数でないものは弾く） */
export const INPUT_MAX = 1e9;

/** 手入力の文字列を数に。空欄・負数・NaN・1e9 超は null */
export function parseAmount(s: string): number | null {
  if (s.trim() === '') return null;
  const v = Number(s);
  if (!Number.isFinite(v) || v < 0 || v > INPUT_MAX) return null;
  return v;
}

export interface PartInput {
  /** 所得割率（%） */
  ratePercent: string;
  perCapita: string;
  perHousehold: string;
  cap: string;
}

/**
 * 手で入れた4区分×4項目から表を作る。1つでも読めない欄があれば null と、読めない欄の名前を返す。
 * 平等割は空欄なら0円。軽減の基準額と基礎控除は全国共通（施行令）なので、既定の表のものを使う。
 * 所得割率が100%を超えるものは弾く（率の欄に額を入れた入力の取り違え）
 */
export function customTable(
  input: Readonly<Record<PartKey, PartInput>>,
  fiscalYear: number,
  baseOf: KokuhoTable,
): { table: KokuhoTable | null; invalid: string[] } {
  const invalid: string[] = [];
  const part = (key: PartKey): KokuhoPart => {
    const v = input[key];
    const rate = parseAmount(v.ratePercent);
    const perCapita = parseAmount(v.perCapita);
    const perHousehold = v.perHousehold.trim() === '' ? 0 : parseAmount(v.perHousehold);
    const cap = parseAmount(v.cap);
    const label = PART_LABELS[key];
    if (rate === null || rate > 100) invalid.push(`${label}の所得割率`);
    if (perCapita === null) invalid.push(`${label}の均等割`);
    if (perHousehold === null) invalid.push(`${label}の平等割`);
    if (cap === null) invalid.push(`${label}の限度額`);
    return {
      rate: Math.round((rate ?? 0) * 100),
      perCapita: Math.floor(perCapita ?? 0),
      perHousehold: Math.floor(perHousehold ?? 0),
      cap: Math.floor(cap ?? 0),
    };
  };
  const table: KokuhoTable = {
    fiscalYear,
    label: '入力した料率',
    iryo: part('iryo'),
    shien: part('shien'),
    kaigo: part('kaigo'),
    kodomo: part('kodomo'),
    baseDeduction: baseOf.baseDeduction,
    keigen: baseOf.keigen,
  };
  return { table: invalid.length === 0 ? table : null, invalid };
}
