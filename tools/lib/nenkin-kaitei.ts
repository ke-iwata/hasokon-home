/**
 * 年金額 改定 計算機の計算ロジック（純関数）。
 *
 * 仕様: docs/features/nenkin-kaitei-keisan.md
 *
 * いまの年金額（基礎年金・厚生年金の報酬比例・その他）と生年月日から、
 * 次の年度の改定後の年額・2か月ごとの振込額・増える額を出す。
 *
 * ## 約束
 *
 * - **公表値だけを使う。** `REVISIONS` には厚生労働省が発表した年度の行（`status: '確定'`）だけを入れる。
 *   公表前に「◯% 上がる見込み」で計算しない（見込みの行は `tests/nenkin-kaitei.test.ts` が落とす）
 * - **率は千分率の整数で持つ**（1.9% → 19）。小数で掛けると二進小数の誤差で1円ずれる
 * - **改定率は公表値をそのまま写す。** 物価・賃金・スライドから組み立てない（名目下限措置・
 *   キャリーオーバーで組み立てた値とずれうるため。組み立てた値との一致はテストで見る）
 * - **新規裁定者／既裁定者の境目は、年度ごとの行に生年月日で持つ**（`existingFromBirthOnOrBefore`）。
 *   「その年度中に68歳に到達する人以降が既裁定者」。年齢到達日は誕生日の前日（年齢計算に関する法律）
 *   なので、4月1日生まれは前の年度に到達する。4月1日時点の年齢で判定すると誤る
 *
 * ## 出典
 *
 * - 厚生労働省「令和8年度の年金額改定について」（2026-01-23 報道発表）
 *   https://www.mhlw.go.jp/stf/houdou/0000191631_00020.html
 * - 日本年金機構「令和8年4月分からの年金額等について」（満額の月額 70,608円／70,408円・6月15日の振込）
 *   https://www.nenkin.go.jp/oshirase/taisetu/kojin/2026/202604/0401.html
 * - 根拠条文：国民年金法27条〜27条の5（改定率の改定）・厚生年金保険法43条の2〜43条の5（再評価率の改定）
 */

// ─────────────────────────────────────────────
// 【データ更新箇所】毎年1月下旬（厚生労働省の年金額改定の発表日）に1行足す
// ─────────────────────────────────────────────

export type FiscalYearRevision = {
  /** 年度（2026 = 令和8年度） */
  fiscalYear: number;
  era: string;
  /** 公表値だけを入れる。見込みの行は作らない */
  status: '確定';
  /** 物価変動率（千分率の整数。3.2% → 32） */
  priceRate: number;
  /** 名目手取り賃金変動率（千分率の整数） */
  wageRate: number;
  /** マクロ経済スライドによる調整（基礎年金。千分率の整数。▲0.2% → -2） */
  slideBasic: number;
  /** マクロ経済スライドによる調整（厚生年金の報酬比例。千分率の整数） */
  slideEarnings: number;
  /** 改定率（基礎・新規裁定者。千分率の整数） */
  revisionBasicNew: number;
  /** 改定率（基礎・既裁定者） */
  revisionBasicExisting: number;
  /** 改定率（報酬比例・新規裁定者） */
  revisionEarningsNew: number;
  /** 改定率（報酬比例・既裁定者） */
  revisionEarningsExisting: number;
  /** この日以前の生まれが既裁定者（その年度中に68歳に到達する人以降）。'YYYY-MM-DD' */
  existingFromBirthOnOrBefore: string;
  /** 国民年金法27条の「改定率」（千分率の整数。1.085 → 1085）。昭和31年4月2日以後生まれ */
  basicIndex: number;
  /** 同（昭和31年4月1日以前生まれ） */
  basicIndexOlder: number;
  /** 老齢基礎年金の満額（年額。昭和31年4月2日以後生まれ） */
  basicFullYearly: number;
  /** 老齢基礎年金の満額（年額。昭和31年4月1日以前生まれ） */
  basicFullYearlyOlder: number;
  /** 改定後の額が最初に振り込まれる日（4・5月分） */
  firstPaymentOn: string;
  /** 厚生労働省の発表日 */
  announcedOn: string;
  /** 厚生労働省の報道発表の URL */
  source: string;
  checkedAt: string;
};

export const REVISIONS: readonly FiscalYearRevision[] = [
  {
    fiscalYear: 2026,
    era: '令和8年度',
    status: '確定',
    priceRate: 32,
    wageRate: 21,
    slideBasic: -2,
    slideEarnings: -1,
    // 物価（3.2%）が賃金（2.1%）を上回るので、既裁定者も賃金変動率で改定（新規裁定者と同じ率）
    revisionBasicNew: 19,
    revisionBasicExisting: 19,
    revisionEarningsNew: 20,
    revisionEarningsExisting: 20,
    // 令和8年度中に68歳に到達する人（1958-04-02〜1959-04-01 生まれ）以降が既裁定者
    existingFromBirthOnOrBefore: '1959-04-01',
    basicIndex: 1085,
    basicIndexOlder: 1082,
    basicFullYearly: 847_300,
    basicFullYearlyOlder: 844_900,
    firstPaymentOn: '2026-06-15',
    announcedOn: '2026-01-23',
    source: 'https://www.mhlw.go.jp/stf/houdou/0000191631_00020.html',
    checkedAt: '2027-01-01',
  },
];

/** 老齢基礎年金の満額のもとになる額（国民年金法27条。平成16年改正時の額） */
export const BASIC_FULL_BASE = 780_900;

/** このツールが目指す年度（令和9年度）。この年度の行が入るまでは「例」として出す */
export const TARGET_FISCAL_YEAR = 2027;

// ─────────────────────────────────────────────
// 計算
// ─────────────────────────────────────────────

/** 最新の年度の行 */
export function latestRevision(rows: readonly FiscalYearRevision[] = REVISIONS): FiscalYearRevision {
  return rows.reduce((a, b) => (b.fiscalYear > a.fiscalYear ? b : a));
}

/** 年度の行を引く（無ければ undefined） */
export function revisionFor(
  fiscalYear: number,
  rows: readonly FiscalYearRevision[] = REVISIONS,
): FiscalYearRevision | undefined {
  return rows.find((r) => r.fiscalYear === fiscalYear);
}

/**
 * 満額 ＝ 780,900円 × 改定率 を100円単位に（50円未満切り捨て・50円以上切り上げ）。
 * 改定率は千分率の整数なので、整数のまま計算する
 */
export function basicFullFromIndex(indexPermille: number): number {
  const x10 = BASIC_FULL_BASE * indexPermille; // 円 × 1000
  return Math.floor((x10 + 50_000) / 100_000) * 100;
}

/** 額 × (1 + 率) を1円単位に（50銭未満切り捨て・50銭以上切り上げ）。率は千分率の整数 */
export function applyRate(yearly: number, ratePermille: number): number {
  const y = Math.max(0, Math.round(yearly));
  return Math.floor((y * (1000 + ratePermille) + 500) / 1000);
}

export type Rule = '賃金' | '物価';
export type Cohort = '新規裁定者' | '既裁定者';

/** 生年月日から新規裁定者／既裁定者を判定する（年度の行の境目だけを見る） */
export function cohortFor(birthDate: string, row: FiscalYearRevision): Cohort {
  return birthDate <= row.existingFromBirthOnOrBefore ? '既裁定者' : '新規裁定者';
}

/**
 * どちらの変動率が基準になったか。
 * 新規裁定者はいつも賃金。既裁定者は物価だが、物価が賃金を上回る年は賃金
 */
export function ruleFor(cohort: Cohort, row: FiscalYearRevision): Rule {
  if (cohort === '新規裁定者') return '賃金';
  return row.priceRate < row.wageRate ? '物価' : '賃金';
}

/** その人に当たる改定率（千分率の整数） */
export function ratesFor(cohort: Cohort, row: FiscalYearRevision): { basic: number; earnings: number } {
  return cohort === '既裁定者'
    ? { basic: row.revisionBasicExisting, earnings: row.revisionEarningsExisting }
    : { basic: row.revisionBasicNew, earnings: row.revisionEarningsNew };
}

/**
 * 物価・賃金・スライドから組み立てた改定率（テストで公表値と突き合わせるためのもの。画面の額には使わない）。
 * 名目下限措置（前年度を下回らない）まではここで見るが、キャリーオーバーは見ない
 */
export function composedRates(cohort: Cohort, row: FiscalYearRevision): { basic: number; earnings: number } {
  const base = ruleFor(cohort, row) === '賃金' ? row.wageRate : row.priceRate;
  const floor0 = (slide: number) => (base <= 0 ? base : Math.max(0, base + slide));
  return { basic: floor0(row.slideBasic), earnings: floor0(row.slideEarnings) };
}

/**
 * 年額から各支払期（2か月ごと・年6回）の振込額。
 * 年金給付ごとに 年額÷6 の1円未満を切り捨て、切り捨てた分は2月の支払期にまとめて払う
 * （基礎年金と厚生年金は別の給付なので、それぞれで切り捨てる）
 */
export function perPayment(yearlyByBenefit: readonly number[]): { june: number; february: number } {
  const june = yearlyByBenefit.reduce((s, y) => s + Math.floor(Math.max(0, y) / 6), 0);
  const total = yearlyByBenefit.reduce((s, y) => s + Math.max(0, y), 0);
  return { june, february: total - june * 5 };
}

export type ReviseInput = {
  /** 老齢基礎年金（年額） */
  basicYearly: number;
  /** 老齢厚生年金の報酬比例部分（年額） */
  earningsYearly: number;
  /** 加給年金・振替加算など（改定率を掛けない） */
  otherYearly: number;
  /** 'YYYY-MM-DD' */
  birthDate: string;
  /** 省略すると最新の年度 */
  fiscalYear?: number;
};

export type ReviseResult = {
  row: FiscalYearRevision;
  cohort: Cohort;
  rule: Rule;
  rates: { basic: number; earnings: number };
  basicNext: number;
  earningsNext: number;
  otherNext: number;
  totalNow: number;
  totalNext: number;
  diffYearly: number;
  perPaymentNow: number;
  perPaymentNext: number;
  /** 2月の支払期の額（端数がまとまる） */
  februaryNext: number;
  diffPerPayment: number;
  /** 改定率 − 物価変動率（千分率の整数。マイナスは「物価ほどは増えていない」） */
  realChange: { basic: number; earnings: number };
};

export function revise(input: ReviseInput, rows: readonly FiscalYearRevision[] = REVISIONS): ReviseResult | null {
  const row = input.fiscalYear === undefined ? latestRevision(rows) : revisionFor(input.fiscalYear, rows);
  if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate)) return null;
  const basic = Math.max(0, Math.round(input.basicYearly || 0));
  const earnings = Math.max(0, Math.round(input.earningsYearly || 0));
  const other = Math.max(0, Math.round(input.otherYearly || 0));
  if (basic + earnings + other <= 0) return null;

  const cohort = cohortFor(input.birthDate, row);
  const rates = ratesFor(cohort, row);
  const basicNext = applyRate(basic, rates.basic);
  const earningsNext = applyRate(earnings, rates.earnings);
  const otherNext = other;
  const totalNow = basic + earnings + other;
  const totalNext = basicNext + earningsNext + otherNext;
  const now = perPayment([basic, earnings + other]);
  const next = perPayment([basicNext, earningsNext + otherNext]);
  return {
    row,
    cohort,
    rule: ruleFor(cohort, row),
    rates,
    basicNext,
    earningsNext,
    otherNext,
    totalNow,
    totalNext,
    diffYearly: totalNext - totalNow,
    perPaymentNow: now.june,
    perPaymentNext: next.june,
    februaryNext: next.february,
    diffPerPayment: next.june - now.june,
    realChange: { basic: rates.basic - row.priceRate, earnings: rates.earnings - row.priceRate },
  };
}

// ─────────────────────────────────────────────
// 表示の部品
// ─────────────────────────────────────────────

/** 千分率の整数を「+1.9%」「▲0.2%」に */
export function pctLabel(permille: number, { sign = true } = {}): string {
  const abs = `${Math.floor(Math.abs(permille) / 10)}.${Math.abs(permille) % 10}%`;
  if (permille < 0) return `▲${abs}`;
  return sign && permille > 0 ? `+${abs}` : abs;
}

/** '2026-06-15' → '2026年6月15日' */
export function dateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${y}年${m}月${d}日`;
}

/** '1959-04-01' → '1959年（昭和34年）4月1日' */
export function birthBoundaryLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const showa = y - 1925;
  return `${y}年（昭和${showa}年）${m}月${d}日`;
}

/** 翌日（'YYYY-MM-DD'）。境目の「以後生まれ」の表示用 */
export function nextDay(ymd: string): string {
  const t = Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)) + 1);
  return new Date(t).toISOString().slice(0, 10);
}

/** その行が目指す年度（令和9年度）に届いているか。届いていなければ画面は「例」として出す */
export function isTargetYear(row: FiscalYearRevision): boolean {
  return row.fiscalYear >= TARGET_FISCAL_YEAR;
}

/**
 * 結果の見出し。目指す年度の行があれば「2027年6月15日の振込（4・5月分）から」、
 * 無い間は「令和8年度の改定（2026年4月分から）」と、例であることが分かる形にする
 */
export function resultHeading(row: FiscalYearRevision): string {
  return isTargetYear(row)
    ? `${dateLabel(row.firstPaymentOn)}の振込（4・5月分）から`
    : `${row.era}の改定（${row.fiscalYear}年4月分から）`;
}
