/**
 * 賃貸の初期費用 計算機
 *
 * 仕様: docs/features/hikkoshi-shoki-hiyo.md
 *
 * 家賃・共益費・敷金／礼金・入居日などから、契約時に払う額を項目ごとに出す。
 * 仲介手数料は告示（昭和45年建設省告示第1552号 第4）の上限と見積もりを比べる。
 *
 * 計算の約束
 * - 金額はすべて整数の円。割合は整数で掛けてから割り、最後に切り捨てる（小数の倍率を掛けない）
 * - 入居月の日割りは `lib/hiwari-keisan.ts` の `calcRent()`（その月の日数で割る・切り捨て）を使う。
 *   日割りの式をここに書き写さない
 * - 入力の額は税込みとして扱い、課税の項目だけ「うち消費税」を内訳で示す
 * - 違法・不当とは断定しない。見積もりが上限を超えるかどうかの事実だけを返す
 *
 * 純関数のみで DOM/React には依存しない。
 */

import { daysInMonth, type DateParts } from './date-parts';
import { calcRent } from './hiwari-keisan';

// ---------------------------------------------------------------- 【データ更新箇所】

/**
 * 仲介手数料の上限の倍率（百分率の整数）。消費税 10% を含んだ値。
 * 告示第1552号 第4：双方から受ける合計は借賃の1.1か月分以内。
 * 居住用建物で依頼者の一方から受けるのは、承諾を得ている場合を除き 0.55 か月分以内
 */
export const BROKERAGE_CAP_TOTAL_PERCENT = 110;
export const BROKERAGE_CAP_ONE_SIDE_PERCENT = 55;

/** 標準税率（百分率）。課税の項目の「うち消費税」に使う */
export const CONSUMPTION_TAX_PERCENT = 10;

/** 家賃の範囲（円）。仕様書の入力：1〜1,000万円 */
export const RENT_MIN = 1;
export const RENT_MAX = 10_000_000;

/** そのほかの金額の上限（1億円）。打ち間違いと桁あふれを避ける */
export const AMOUNT_MAX = 100_000_000;

/** 敷金・礼金の月数（0〜6、0.5 刻み） */
export const MONTHS_MAX = 6;
export const MONTHS_STEP = 0.5;

/** 保証料の率（0〜150%） */
export const GUARANTEE_RATE_MAX = 150;

// ---------------------------------------------------------------- 型

/** 敷金・礼金：月数か金額 */
export type MonthsOrYen = { kind: 'months'; months: number } | { kind: 'yen'; yen: number };

/** 保証料：率（家賃＋共益費に対する%）か金額 */
export type RateOrYen = { kind: 'rate'; percent: number } | { kind: 'yen'; yen: number };

/** 前家賃の扱い */
export type PrepayMode = 'next-month' | 'prorate-only';

/** 鍵交換・その他：金額と課税かどうか */
export interface ExtraCost {
  yen: number;
  taxable: boolean;
}

export interface ShokiInput {
  /** 家賃（月額・円） */
  rent: number;
  /** 共益費・管理費（月額・円） */
  fee: number;
  /** 入居日（家賃の発生日） */
  moveIn: DateParts;
  deposit: MonthsOrYen;
  keyMoney: MonthsOrYen;
  /** 仲介手数料の見積もりの額（税込み）。未入力は null（合計に入れない） */
  brokerageQuote: number | null;
  prepay: PrepayMode;
  /** 保証会社の初回保証料。未入力は null（合計に入れず、行も出さない） */
  guarantee: RateOrYen | null;
  /** 火災保険（家財）。未入力は null */
  insurance: number | null;
  keyChange: ExtraCost | null;
  other: ExtraCost | null;
}

/** 消費税の区分 */
export type TaxClass = 'taxable' | 'exempt' | 'out-of-scope';

export const TAX_CLASS_LABEL: Record<TaxClass, string> = {
  taxable: '課税（10%）',
  exempt: '非課税',
  'out-of-scope': '不課税',
};

export type RowId =
  | 'deposit'
  | 'key-money'
  | 'prorated'
  | 'next-month'
  | 'brokerage'
  | 'guarantee'
  | 'insurance'
  | 'key-change'
  | 'other';

export interface CostRow {
  id: RowId;
  label: string;
  amount: number;
  /** 計算式（「80,000円 × 1か月」など）。金額をそのまま入れた行は「入力した額」 */
  formula: string;
  tax: TaxClass;
  /** うち消費税（課税の項目だけ。ほかは 0） */
  taxAmount: number;
  /** 戻る見込みのあるお金か（敷金だけ） */
  refundable: boolean;
}

/** 見積もりの仲介手数料と告示の上限の比べ */
export type BrokerageStatus = 'none' | 'within' | 'over-055' | 'over-11';

export interface BrokerageCheck {
  /** 承諾がない場合の上限（借主から）＝ floor(家賃 × 0.55) */
  capOneSide: number;
  /** 承諾がある場合の上限（双方の合計）＝ floor(家賃 × 1.1) */
  capTotal: number;
  /** 共益費も借賃に含めた場合の上限（括弧で併記する参考） */
  capOneSideWithFee: number;
  capTotalWithFee: number;
  quote: number | null;
  status: BrokerageStatus;
}

export interface ShokiResult {
  rows: CostRow[];
  /** 契約時に払う額（敷金を含む） */
  total: number;
  /** そのうち戻る見込みのあるお金（敷金） */
  refundable: number;
  /** そのうち戻らないお金 */
  nonRefundable: number;
  /** うち消費税の合計 */
  taxTotal: number;
  /** 合計が家賃の何か月分か（小数1桁・四捨五入） */
  monthsOfRent: number;
  brokerage: BrokerageCheck;
  /** 入居月の日割りの日数とその月の日数 */
  proratedDays: number;
  monthDays: number;
}

// ---------------------------------------------------------------- 部品

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

function isIntIn(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}

/** 月数として使える値か（0〜6、0.5 刻み） */
export function isValidMonths(m: number): boolean {
  return Number.isFinite(m) && m >= 0 && m <= MONTHS_MAX && Number.isInteger(m / MONTHS_STEP);
}

function isValidMonthsOrYen(v: MonthsOrYen): boolean {
  return v.kind === 'months' ? isValidMonths(v.months) : isIntIn(v.yen, 0, AMOUNT_MAX);
}

function isValidDate(d: DateParts): boolean {
  return (
    Number.isInteger(d.year) &&
    Number.isInteger(d.month) &&
    Number.isInteger(d.day) &&
    d.month >= 1 &&
    d.month <= 12 &&
    d.day >= 1 &&
    d.day <= daysInMonth(d.year, d.month)
  );
}

/** 入力として計算してよいか。範囲の外は計算しない（null を返す） */
export function isValidInput(input: ShokiInput): boolean {
  const { rent, fee, moveIn, deposit, keyMoney, brokerageQuote, guarantee, insurance, keyChange, other } = input;
  if (!isIntIn(rent, RENT_MIN, RENT_MAX)) return false;
  if (!isIntIn(fee, 0, RENT_MAX)) return false;
  if (!isValidDate(moveIn)) return false;
  if (!isValidMonthsOrYen(deposit) || !isValidMonthsOrYen(keyMoney)) return false;
  if (brokerageQuote !== null && !isIntIn(brokerageQuote, 0, AMOUNT_MAX)) return false;
  if (guarantee) {
    if (guarantee.kind === 'rate' && !(Number.isFinite(guarantee.percent) && guarantee.percent >= 0 && guarantee.percent <= GUARANTEE_RATE_MAX)) return false;
    if (guarantee.kind === 'yen' && !isIntIn(guarantee.yen, 0, AMOUNT_MAX)) return false;
  }
  if (insurance !== null && !isIntIn(insurance, 0, AMOUNT_MAX)) return false;
  for (const x of [keyChange, other]) if (x && !isIntIn(x.yen, 0, AMOUNT_MAX)) return false;
  return true;
}

/**
 * 税込みの額のうち消費税（10%）。`floor(額 × 10 ÷ 110)`。
 * 小数で割らない（`88000 / 1.1` は二進小数の誤差が出る）
 */
export function taxIncludedPart(amount: number, percent = CONSUMPTION_TAX_PERCENT): number {
  return Math.floor((amount * percent) / (100 + percent));
}

/** 月数 × 家賃（円未満切り捨て）。0.5 か月は ×5÷10 で整数のまま掛ける */
export function monthsToYen(months: number, rent: number): number {
  return Math.floor((rent * Math.round(months * 10)) / 10);
}

function monthsLabel(m: number): string {
  return `${m.toLocaleString('ja-JP')}か月`;
}

/**
 * 仲介手数料の上限と見積もりの比べ。
 * 上限は家賃（賃料）だけを基準にする。共益費を含めた額は参考として併記する
 */
export function checkBrokerage(rent: number, fee: number, quote: number | null): BrokerageCheck {
  const capOneSide = Math.floor((rent * BROKERAGE_CAP_ONE_SIDE_PERCENT) / 100);
  const capTotal = Math.floor((rent * BROKERAGE_CAP_TOTAL_PERCENT) / 100);
  const capOneSideWithFee = Math.floor(((rent + fee) * BROKERAGE_CAP_ONE_SIDE_PERCENT) / 100);
  const capTotalWithFee = Math.floor(((rent + fee) * BROKERAGE_CAP_TOTAL_PERCENT) / 100);
  let status: BrokerageStatus = 'none';
  if (quote !== null) {
    if (quote > capTotal) status = 'over-11';
    else if (quote > capOneSide) status = 'over-055';
    else status = 'within';
  }
  return { capOneSide, capTotal, capOneSideWithFee, capTotalWithFee, quote, status };
}

/** 比べの結果の文言。違法・不当とは書かない */
export function brokerageMessage(status: BrokerageStatus): string | null {
  switch (status) {
    case 'over-11':
      return '告示の上限を超えています。双方（貸主と借主）から受ける合計でも、家賃の1.1か月分までと決まっています。';
    case 'over-055':
      return '借主の承諾があるときだけ受けられる額です。媒介の依頼の前に承諾したか確かめましょう。';
    case 'within':
      return '承諾がなくても受けられる上限（家賃の0.55か月分）の内です。';
    default:
      return null;
  }
}

// ---------------------------------------------------------------- 計算

/**
 * 契約時に払う額を項目ごとに出す。範囲の外の入力は null。
 *
 * 行の並びは見積書の並びに寄せる：敷金 → 礼金 → 入居月の日割り → 翌月分 → 仲介手数料 → 保証料 → 火災保険 → 鍵交換 → その他。
 * 0 円の敷金・礼金の行は出す（「0か月」と読めるように）。保証料・保険・鍵交換・その他は入れたときだけ出す
 */
export function calcShokiHiyo(input: ShokiInput): ShokiResult | null {
  if (!isValidInput(input)) return null;
  const { rent, fee, moveIn } = input;
  const monthly = rent + fee;
  const rows: CostRow[] = [];

  const push = (row: Omit<CostRow, 'taxAmount' | 'refundable'> & { refundable?: boolean }) => {
    rows.push({
      ...row,
      taxAmount: row.tax === 'taxable' ? taxIncludedPart(row.amount) : 0,
      refundable: row.refundable ?? false,
    });
  };

  // 敷金（不課税・戻る見込み）
  const deposit = input.deposit.kind === 'months' ? monthsToYen(input.deposit.months, rent) : input.deposit.yen;
  push({
    id: 'deposit',
    label: '敷金',
    amount: deposit,
    formula: input.deposit.kind === 'months' ? `家賃 ${yen(rent)} × ${monthsLabel(input.deposit.months)}` : '入力した額',
    tax: 'out-of-scope',
    refundable: true,
  });

  // 礼金（非課税・戻らない）
  const keyMoney = input.keyMoney.kind === 'months' ? monthsToYen(input.keyMoney.months, rent) : input.keyMoney.yen;
  push({
    id: 'key-money',
    label: '礼金',
    amount: keyMoney,
    formula: input.keyMoney.kind === 'months' ? `家賃 ${yen(rent)} × ${monthsLabel(input.keyMoney.months)}` : '入力した額',
    tax: 'exempt',
  });

  // 入居月の日割り（日割り計算の部品。その月の日数で割る・切り捨て。共益費も日割り）
  const r = calcRent({ rent, fee, prorateFee: true, event: 'move-in', date: moveIn, rounding: 'floor' });
  if (!r) return null;
  const prorated = r.rows.find((x) => x.id === 'month-days')!.amount;
  push({
    id: 'prorated',
    label: `${moveIn.month}月分の家賃・共益費（日割り）`,
    amount: prorated,
    formula: `${yen(monthly)} × ${r.days}日 ÷ ${r.monthDays}日（${moveIn.month}/${moveIn.day}〜${moveIn.month}/${r.monthDays}、円未満切り捨て）`,
    tax: 'exempt',
  });

  // 翌月分（前家賃）
  if (input.prepay === 'next-month') {
    const nextMonth = moveIn.month === 12 ? 1 : moveIn.month + 1;
    push({
      id: 'next-month',
      label: `${nextMonth}月分の家賃・共益費（前家賃）`,
      amount: monthly,
      formula: `家賃 ${yen(rent)} ＋ 共益費 ${yen(fee)}`,
      tax: 'exempt',
    });
  }

  // 仲介手数料（課税）
  const brokerage = checkBrokerage(rent, fee, input.brokerageQuote);
  if (input.brokerageQuote !== null) {
    push({ id: 'brokerage', label: '仲介手数料', amount: input.brokerageQuote, formula: '見積もりの額（税込み）', tax: 'taxable' });
  }

  // 保証会社の初回保証料（非課税）。入れたときだけ
  if (input.guarantee) {
    const g = input.guarantee;
    const amount = g.kind === 'rate' ? Math.floor((monthly * Math.round(g.percent * 100)) / 10_000) : g.yen;
    if (amount > 0) {
      push({
        id: 'guarantee',
        label: '保証会社の初回保証料',
        amount,
        formula: g.kind === 'rate' ? `（家賃＋共益費）${yen(monthly)} × ${g.percent}%` : '入力した額',
        tax: 'exempt',
      });
    }
  }

  if (input.insurance) {
    push({ id: 'insurance', label: '火災保険（家財）', amount: input.insurance, formula: '入力した額', tax: 'exempt' });
  }
  if (input.keyChange && input.keyChange.yen > 0) {
    push({ id: 'key-change', label: '鍵交換', amount: input.keyChange.yen, formula: '入力した額（税込み）', tax: input.keyChange.taxable ? 'taxable' : 'exempt' });
  }
  if (input.other && input.other.yen > 0) {
    push({ id: 'other', label: 'その他（クリーニング・消毒など）', amount: input.other.yen, formula: '入力した額（税込み）', tax: input.other.taxable ? 'taxable' : 'exempt' });
  }

  const total = rows.reduce((s, x) => s + x.amount, 0);
  const refundable = rows.filter((x) => x.refundable).reduce((s, x) => s + x.amount, 0);
  const taxTotal = rows.reduce((s, x) => s + x.taxAmount, 0);
  return {
    rows,
    total,
    refundable,
    nonRefundable: total - refundable,
    taxTotal,
    monthsOfRent: Math.round((total * 10) / rent) / 10,
    brokerage,
    proratedDays: r.days,
    monthDays: r.monthDays,
  };
}

/** 入居日をずらしたときの比べの1枚 */
export interface ShiftedTotal {
  id: 'month-end' | 'next-first';
  label: string;
  date: DateParts;
  total: number;
}

/**
 * 入居日を当月末・翌月1日にしたときの合計。前家賃の扱いで合計がどう変わるかを見せるだけで、
 * どちらが得かは判断しない（入れた入居日の結果は含めない）
 */
export function shiftedTotals(input: ShokiInput): ShiftedTotal[] | null {
  if (!isValidInput(input)) return null;
  const { year, month } = input.moveIn;
  const monthEnd: DateParts = { year, month, day: daysInMonth(year, month) };
  const nextFirst: DateParts = month === 12 ? { year: year + 1, month: 1, day: 1 } : { year, month: month + 1, day: 1 };
  const cases: [ShiftedTotal['id'], string, DateParts][] = [
    ['month-end', '当月末に入居', monthEnd],
    ['next-first', '翌月1日に入居', nextFirst],
  ];
  return cases.map(([id, label, date]) => ({ id, label, date, total: calcShokiHiyo({ ...input, moveIn: date })!.total }));
}
