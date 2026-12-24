/**
 * 暗号資産の税金 計算機（令和8年分）
 *
 * 仕様: docs/features/angoshisan-zeikin-keisan.md
 *
 * 1. 取引（購入・売却・交換・支払いに使用）から、総平均法／移動平均法で売った分の取得価額を出し、
 *    暗号資産の雑所得を計算する（`cryptoIncome()`）
 * 2. 給与・年金などのほかの所得に暗号資産の雑所得を足したとき、所得税・復興特別所得税・住民税が
 *    **いくら増えるか**を、ある場合と無い場合の差で出す（`extraTax()`）
 * 3. 2028年分から適用見込みの申告分離課税（20.315%）なら、同じ所得でいくらかを並べる（`separateTaxEstimate()`）
 *
 * ■ このファイルは税率・控除の表を持たない（年分を切り替える場所を1か所に保つ）
 *   - 所得税・復興特別所得税（給与所得控除・公的年金等控除・基礎控除・速算表）… lib/shotokuzei-keisan.ts の `calcShotokuzei()`
 *   - 住民税（所得割・均等割・住民税の基礎控除・調整控除）… lib/juminzei-keisan.ts の `calcJuminzei()`（令和9年度＝2026年の所得）
 *   - 確定申告が要るか（所得税法121条1項・3項、住民税の申告）… lib/kakutei-shinkoku-hantei.ts の `judge()`
 *   - 社会保険料の概算 … lib/hatarakizon.ts の `calcPremiums()`（住民税 計算機の概算と同じ）
 *
 * ■ 取得価額の計算（所得税法48条の2、同施行令119条の2〜119条の5。国税庁「暗号資産等に関する税務上の
 *   取扱い及び計算書について（FAQ）」2-4・1-5・2-3、「暗号資産の計算書（総平均法用・移動平均法用）」）
 *   - 総平均法：（年初の取得価額＋年中の購入額）÷（年初の数量＋年中の購入数量）を単価とし、
 *     売却原価＝単価×売った数量。計算書（総平均法用）と同じく単価は丸めず、売却原価の1円未満は切り上げ
 *     （計算書の「必要経費計」が ROUNDUP。所得が小さくなる側に丸める）
 *   - 移動平均法：取得のたびに平均単価＝簿価÷数量を出し直す。売ったあとの簿価＝平均単価×残る数量で、
 *     1円未満は切り上げ（計算書〔移動平均法用〕の ROUNDUP と同じ）。売却原価＝売る前の簿価−売ったあとの簿価
 *   - 購入時の手数料は取得価額に含める（FAQ 1-5）。売却・交換・支払い時の手数料は必要経費として別に引く（FAQ 2-3）。
 *     原価に混ぜないので二重には引かない
 *   - 交換は「受け取った暗号資産の時価」が手放した側の収入で、同じ額が受け取った側の取得価額になる（FAQ 1-3）。
 *     支払いは「商品の価額」が収入（FAQ 1-2）
 *   - 数量は小数8桁の固定小数点（BigInt）で持ち、円は整数。浮動小数の誤差で原価が1円ずれないようにする
 *
 * ■ 申告分離課税（見込み）の根拠（2026-12-24 確認）
 *   - 財務省「所得税法等の一部を改正する法律案要綱」（第221回国会）第3の（16）：特定暗号資産の譲渡等による
 *     譲渡所得等は他の所得と分離して15%、損失は翌年以後3年内の繰越控除
 *   - 財務省「令和8年度 税制改正の解説」所得税法等の改正：金融商品取引法等改正法の**施行の日の属する年の翌年以後の
 *     各年分**に適用（改正法附則4・6①・7）。金商法等改正法は公布の日から1年を超えない範囲で政令で定める日から施行
 *     （同法附則1）。施行日の政令は確認日時点で未確認なので、「2028年1月から」と断定しない
 *   - 住民税5%・復興特別所得税（15%×2.1%＝0.315%）を足した 20.315% は解説記事の整理による。地方税法側の条文は
 *     未確認のため、比較の節は「見込み」として出す
 *
 * 【データ更新箇所】SEPARATE_TAX_*（施行日の政令が出たら STATUS と START_YEAR を直す）と DATA_CHECKED_AT。
 */

import { EMPTY_INPUT as SHOTOKU_EMPTY, calcShotokuzei } from '@/lib/shotokuzei-keisan';
import { DEFAULT_INPUT as JUMIN_DEFAULT, MAX_YEN as JUMIN_MAX_YEN, calcJuminzei } from '@/lib/juminzei-keisan';
import { EMPTY_REFUND, NO_KINDS, judge, type HanteiResult } from '@/lib/kakutei-shinkoku-hantei';
import { calcPremiums } from '@/lib/hatarakizon';

// ---------------------------------------------------------------- 制度データ

/** この計算機が扱う年分（2026年の取引） */
export const TAX_YEAR = 2026;
export const TAX_YEAR_LABEL = '令和8年分';

/** 一次情報（国税庁FAQ・計算書、財務省の要綱・解説）を最後に確かめた日 */
export const DATA_CHECKED_AT = '2026-12-24';

/**
 * 申告分離課税の状態。施行日の政令が出て適用開始の年が決まったら '確定' にする。
 * '見込み' のまま SEPARATE_TAX_STATUS_DEADLINE を過ぎると tests/angoshisan-zeikin.test.ts が落ちる。
 * 【データ更新箇所】
 */
export type SeparateTaxStatus = '見込み' | '確定';
export const SEPARATE_TAX_STATUS = '見込み' as SeparateTaxStatus;
/** 分離課税の状態を確かめた日 */
export const SEPARATE_TAX_CHECKED_AT = '2026-12-24';
/** 適用開始の見込みの年（金商法等改正法の施行が2027年中なら、その翌年の2028年分から） */
export const SEPARATE_TAX_START_YEAR = 2028;
/** この日を過ぎても '見込み' のままならテストが落ちる（フラグが腐らないように） */
export const SEPARATE_TAX_STATUS_DEADLINE = '2028-01-01';

/** 分離課税の税率（万分率の整数。所得税15%・住民税5%。復興特別所得税は所得税額×2.1%で 0.315%） */
export const SEPARATE_RATES = { incomeTax: 1500, resident: 500 } as const;

/** 1銘柄あたりの取引の行の上限（極端な入力でタブが固まらないように） */
export const MAX_ROWS = 500;
/** 銘柄の数の上限 */
export const MAX_COINS = 10;
/** 1行の円の上限（100億円） */
export const MAX_YEN = 10_000_000_000;
/** 数量の小数の桁数 */
export const QTY_DECIMALS = 8;
const QTY_SCALE = 10n ** BigInt(QTY_DECIMALS);
/** 数量の上限（整数部15桁まで） */
const QTY_MAX = 10n ** 15n * QTY_SCALE;

// ---------------------------------------------------------------- 数量（固定小数点）

/**
 * 数量の文字列を 1e-8 単位の整数にする。全角数字・カンマ・空白を受け付ける。
 * 空欄は 0n、読めないもの・小数9桁以上・負数は null。
 */
export function parseQty(raw: string): bigint | null {
  const s = raw
    .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，\s]/g, '');
  if (s === '') return 0n;
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[1] === '' && (m[2] ?? '') === '')) return null;
  const frac = m[2] ?? '';
  if (frac.length > QTY_DECIMALS) return null;
  const v = BigInt(m[1] || '0') * QTY_SCALE + BigInt(frac.padEnd(QTY_DECIMALS, '0') || '0');
  return v > QTY_MAX ? null : v;
}

/** 1e-8 単位の整数を「1.5」「0.00000001」の形にする（末尾の0は落とす） */
export function formatQty(q: bigint): string {
  const neg = q < 0n;
  const a = neg ? -q : q;
  const int = a / QTY_SCALE;
  const frac = (a % QTY_SCALE).toString().padStart(QTY_DECIMALS, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${int.toLocaleString('en-US')}${frac ? `.${frac}` : ''}`;
}

/** 正の数の割り算の切り上げ */
function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** 円を 0〜MAX_YEN の整数にする */
export function clampYen(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(MAX_YEN, Math.max(0, Math.floor(v)));
}

// ---------------------------------------------------------------- 取引

export type TradeKind = 'buy' | 'sell' | 'exchange' | 'pay';
export type Method = 'total' | 'moving';

export const TRADE_KIND_LABEL: Record<TradeKind, string> = {
  buy: '購入',
  sell: '売却',
  exchange: '交換（ほかの暗号資産を受け取った）',
  pay: '支払いに使用',
};

export const METHOD_LABEL: Record<Method, string> = {
  total: '総平均法',
  moving: '移動平均法',
};

export interface Trade {
  /** 'YYYY-MM-DD'（並べ替えに使う。空欄は入力の順のまま） */
  date: string;
  kind: TradeKind;
  /** 数量（文字列。小数8桁まで） */
  qty: string;
  /**
   * 円換算額。購入＝支払った代価、売却＝受け取った代金、
   * 交換＝受け取った暗号資産の時価、支払い＝商品・サービスの価額
   */
  yen: number;
  /** 手数料（円）。購入は取得価額に含め、それ以外は必要経費 */
  fee: number;
  /** 交換で受け取った暗号資産の名前 */
  receiveCoin?: string;
  /** 交換で受け取った数量 */
  receiveQty?: string;
}

export interface CoinInput {
  /** 銘柄の名前（利用者が入れる。画面の見出しと交換の受け取り先に使う） */
  name: string;
  /** 年初（1月1日）の数量＝前年の計算書の「年末残高」 */
  openingQty: string;
  /** 年初の取得価額（簿価） */
  openingCost: number;
  trades: Trade[];
}

/** 売却・交換・支払いの1行 */
export interface DisposalLine {
  coin: string;
  date: string;
  kind: Exclude<TradeKind, 'buy'>;
  qty: bigint;
  /** 収入金額 */
  proceeds: number;
  /** 売った分の取得価額（譲渡原価） */
  cost: number;
  /** 売却時の手数料（必要経費） */
  fee: number;
  /** proceeds − cost − fee */
  income: number;
}

export type CoinError =
  | { kind: 'badQty'; row: number }
  | { kind: 'oversell'; row: number; date: string }
  | { kind: 'tooManyRows' }
  | { kind: 'noReceiveCoin'; row: number }
  | { kind: 'selfExchange'; row: number }
  /** 同じ名前の銘柄が前にもある（交換の受け取り先が先の銘柄に寄るので、誤りとして出す） */
  | { kind: 'duplicateName' };

export interface CoinResult {
  name: string;
  method: Method;
  openingQty: bigint;
  openingCost: number;
  /** 年中に取得した数量・取得価額（購入手数料を含む。交換で受け取った分も） */
  acquiredQty: bigint;
  acquiredCost: number;
  disposedQty: bigint;
  proceeds: number;
  cost: number;
  fees: number;
  income: number;
  /** 年末に残る数量と取得価額（翌年の年初残高） */
  closingQty: bigint;
  closingCost: number;
  /** 年末の1単位あたりの取得価額（表示用。円未満は四捨五入した近似） */
  closingUnitPrice: number;
  lines: DisposalLine[];
  errors: CoinError[];
}

export interface CryptoIncomeResult {
  coins: CoinResult[];
  proceeds: number;
  cost: number;
  fees: number;
  /** 暗号資産の雑所得（銘柄の合計。赤字もそのまま） */
  income: number;
  /** どれかの銘柄に入力の誤りがある */
  hasError: boolean;
}

/** 取得価額の計算に渡す1件（交換で受け取った分は受け取り側の取得として入る） */
export interface CostEvent {
  date: string;
  seq: number;
  row: number;
  acquire: boolean;
  kind: TradeKind;
  qty: bigint;
  yen: number;
  fee: number;
}

const sameName = (a: string, b: string) => a.trim() === b.trim();

/** 銘柄ごとの出来事の列（交換で受け取った分を受け取り側の購入として足す） */
function buildEvents(coins: CoinInput[]): { names: string[]; events: CostEvent[][]; errors: CoinError[][] } {
  const names = coins.slice(0, MAX_COINS).map((c) => c.name.trim());
  const events: CostEvent[][] = names.map(() => []);
  const errors: CoinError[][] = names.map(() => []);
  let seq = 0;

  const indexOf = (name: string) => {
    let i = names.findIndex((n) => sameName(n, name));
    if (i < 0 && names.length < MAX_COINS) {
      names.push(name.trim());
      events.push([]);
      errors.push([]);
      i = names.length - 1;
    }
    return i;
  };

  coins.slice(0, MAX_COINS).forEach((c, ci) => {
    if (names.findIndex((n) => sameName(n, c.name)) < ci) errors[ci].push({ kind: 'duplicateName' });
    if (c.trades.length > MAX_ROWS) errors[ci].push({ kind: 'tooManyRows' });
    c.trades.slice(0, MAX_ROWS).forEach((t, row) => {
      const qty = parseQty(t.qty);
      if (qty === null) {
        errors[ci].push({ kind: 'badQty', row });
        return;
      }
      if (qty === 0n && clampYen(t.yen) === 0 && clampYen(t.fee) === 0) return; // 空の行
      const base = { date: t.date, seq: seq++, row, kind: t.kind, qty, yen: clampYen(t.yen), fee: clampYen(t.fee) };
      events[ci].push({ ...base, acquire: t.kind === 'buy' });
      if (t.kind === 'exchange') {
        const to = (t.receiveCoin ?? '').trim();
        const rq = parseQty(t.receiveQty ?? '');
        if (!to) {
          errors[ci].push({ kind: 'noReceiveCoin', row });
          return;
        }
        if (sameName(to, c.name)) {
          errors[ci].push({ kind: 'selfExchange', row });
          return;
        }
        if (rq === null) {
          errors[ci].push({ kind: 'badQty', row });
          return;
        }
        const ti = indexOf(to);
        if (ti >= 0) {
          // 受け取った暗号資産の取得価額＝交換で手放した側の収入（受け取った時価）
          events[ti].push({ date: t.date, seq: seq++, row: -1, kind: 'buy', qty: rq, yen: base.yen, fee: 0, acquire: true });
        }
      }
    });
  });

  // 日付順（同じ日・日付なしは入力の順）。日付の無い行は先頭へ寄せず、入力の順を保つ
  for (const list of events) {
    list.sort((a, b) => (a.date && b.date && a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.seq - b.seq));
  }
  return { names, events, errors };
}

function emptyResult(name: string, method: Method, openingQty: bigint, openingCost: number): CoinResult {
  return {
    name,
    method,
    openingQty,
    openingCost,
    acquiredQty: 0n,
    acquiredCost: 0,
    disposedQty: 0n,
    proceeds: 0,
    cost: 0,
    fees: 0,
    income: 0,
    closingQty: openingQty,
    closingCost: openingCost,
    closingUnitPrice: 0,
    lines: [],
    errors: [],
  };
}

const unitPrice = (cost: number, qty: bigint) => (qty > 0n ? Math.round((cost * Number(QTY_SCALE)) / Number(qty)) : 0);

/** 1銘柄を総平均法で計算する */
export function totalAverageCost(name: string, openingQty: bigint, openingCost: number, events: CostEvent[]): CoinResult {
  const r = emptyResult(name, 'total', openingQty, openingCost);
  let balance = openingQty;
  const disposals: CostEvent[] = [];
  for (const e of events) {
    if (e.acquire) {
      r.acquiredQty += e.qty;
      r.acquiredCost += e.yen + e.fee; // 購入手数料は取得価額に含める
      balance += e.qty;
    } else {
      if (e.qty > balance) r.errors.push({ kind: 'oversell', row: e.row, date: e.date });
      balance -= e.qty;
      r.disposedQty += e.qty;
      disposals.push(e);
    }
  }
  const totalQty = openingQty + r.acquiredQty;
  const totalCost = BigInt(openingCost + r.acquiredCost);
  // 売却原価は年の合計で1回だけ切り上げる。行ごとの原価は累計の切り上げの差（合計が年の原価と一致する）
  let cum = 0n;
  let prevCost = 0n;
  for (const e of disposals) {
    cum += e.qty;
    const c = totalQty > 0n ? ceilDiv(totalCost * (cum > totalQty ? totalQty : cum), totalQty) : 0n;
    const cost = Number(c - prevCost);
    prevCost = c;
    r.lines.push(line(name, e, cost));
  }
  r.cost = Number(prevCost);
  r.closingQty = totalQty - r.disposedQty;
  r.closingCost = Number(totalCost) - r.cost;
  r.closingUnitPrice = totalQty > 0n ? unitPrice(Number(totalCost), totalQty) : 0;
  return finish(r);
}

/** 1銘柄を移動平均法で計算する */
export function movingAverageCost(name: string, openingQty: bigint, openingCost: number, events: CostEvent[]): CoinResult {
  const r = emptyResult(name, 'moving', openingQty, openingCost);
  let qty = openingQty;
  let book = BigInt(openingCost);
  for (const e of events) {
    if (e.acquire) {
      r.acquiredQty += e.qty;
      r.acquiredCost += e.yen + e.fee;
      qty += e.qty;
      book += BigInt(e.yen + e.fee);
    } else {
      let sold = e.qty;
      if (sold > qty) {
        r.errors.push({ kind: 'oversell', row: e.row, date: e.date });
        sold = qty; // 持っている分だけ原価を出す（誤りは画面に出す）
      }
      const rest = qty - sold;
      // 売ったあとの簿価＝平均単価 × 残る数量（1円未満切り上げ。計算書〔移動平均法用〕と同じ）
      const newBook = rest === 0n || qty === 0n ? 0n : ceilDiv(book * rest, qty);
      const cost = Number(book - newBook);
      book = newBook;
      qty = rest;
      r.disposedQty += e.qty;
      r.lines.push(line(name, e, cost));
    }
  }
  r.cost = r.lines.reduce((s, l) => s + l.cost, 0);
  r.closingQty = qty;
  r.closingCost = Number(book);
  r.closingUnitPrice = unitPrice(Number(book), qty);
  return finish(r);
}

function line(coin: string, e: CostEvent, cost: number): DisposalLine {
  return {
    coin,
    date: e.date,
    kind: e.kind as DisposalLine['kind'],
    qty: e.qty,
    proceeds: e.yen,
    cost,
    fee: e.fee,
    income: e.yen - cost - e.fee,
  };
}

function finish(r: CoinResult): CoinResult {
  r.proceeds = r.lines.reduce((s, l) => s + l.proceeds, 0);
  r.fees = r.lines.reduce((s, l) => s + l.fee, 0);
  r.income = r.proceeds - r.cost - r.fees;
  return r;
}

/** 銘柄ごとに取得価額と雑所得を出し、合計する */
export function cryptoIncome(coins: CoinInput[], method: Method): CryptoIncomeResult {
  const { names, events, errors } = buildEvents(coins);
  const results = names.map((name, i) => {
    const c = coins[i];
    const openingQty = c ? (parseQty(c.openingQty) ?? 0n) : 0n;
    const openingCost = c && openingQty > 0n ? clampYen(c.openingCost) : 0;
    const r =
      method === 'total'
        ? totalAverageCost(name, openingQty, openingCost, events[i])
        : movingAverageCost(name, openingQty, openingCost, events[i]);
    if (c && parseQty(c.openingQty) === null) r.errors.unshift({ kind: 'badQty', row: -1 });
    r.errors.unshift(...errors[i]);
    return r;
  });
  return {
    coins: results,
    proceeds: results.reduce((s, r) => s + r.proceeds, 0),
    cost: results.reduce((s, r) => s + r.cost, 0),
    fees: results.reduce((s, r) => s + r.fees, 0),
    income: results.reduce((s, r) => s + r.income, 0),
    hasError: results.some((r) => r.errors.length > 0),
  };
}

// ---------------------------------------------------------------- 税金の増え方

export type AgeBand = 'under40' | '40to64' | 'over65';

export interface OtherIncomeInput {
  /** 給与収入（年額・額面） */
  salary: number;
  /** 公的年金等の収入（年額） */
  pension: number;
  /** 12月31日時点の年齢の区分（公的年金等控除・社会保険料の概算の介護保険料） */
  age: AgeBand;
  /** その他の所得（事業所得・不動産所得など。収入ではなく所得） */
  otherIncome: number;
  /** ほかの雑所得（副業の原稿料など。暗号資産と同じ雑所得の中で通算される）。所得の額 */
  otherZatsu: number;
  /** 社会保険料（年額）。null なら給与から概算 */
  socialInsurance: number | null;
  /** 基礎控除・社会保険料控除以外の所得控除の合計（所得税・住民税の両方から同じ額を引く近似） */
  otherDeductions: number;
  /** 給与は1か所からで、年末調整を受けた */
  yearEndAdjusted: boolean;
  /** 医療費控除・ふるさと納税などで確定申告（還付申告）をする */
  filingForRefund: boolean;
}

export const DEFAULT_OTHER: OtherIncomeInput = {
  salary: 5_000_000,
  pension: 0,
  age: 'under40',
  otherIncome: 0,
  otherZatsu: 0,
  socialInsurance: null,
  otherDeductions: 0,
  yearEndAdjusted: true,
  filingForRefund: false,
};

export interface ExtraTaxResult {
  cryptoIncome: number;
  /** 雑所得の合計（暗号資産＋ほかの雑所得。0未満は0。公的年金等の雑所得は含まない） */
  zatsuWith: number;
  zatsuWithout: number;
  socialInsurance: number;
  socialInsuranceEstimated: boolean;
  /** 所得税（基準所得税額）の増加 */
  incomeTax: number;
  /** 復興特別所得税の増加 */
  reconstruction: number;
  /** 住民税（令和9年度。所得割＋均等割）の増加 */
  resident: number;
  total: number;
  /** total ÷ 暗号資産の所得（所得が0以下なら null） */
  effectiveRate: number | null;
  /** 暗号資産がある場合・無い場合のそれぞれの税額 */
  with: { incomeTax: number; reconstruction: number; resident: number; taxable: number };
  without: { incomeTax: number; reconstruction: number; resident: number; taxable: number };
  /** 暗号資産が赤字（令和8年分は雑所得の中でしか相殺できず、繰り越せない） */
  loss: boolean;
  /** 赤字を公的年金等の雑所得と差し引く分を計算に入れていない */
  pensionOffsetIgnored: boolean;
  /** 住民税の計算の上限（1億円）で丸めた */
  residentCapped: boolean;
  /** 確定申告が要るか（kakutei-shinkoku-hantei の判定そのもの） */
  hantei: HanteiResult;
}

function taxesFor(o: OtherIncomeInput, si: number, zatsu: number) {
  const over65 = o.age === 'over65';
  const s = calcShotokuzei({
    ...SHOTOKU_EMPTY,
    salary: clampYen(o.salary),
    salarySocialInsurance: si,
    pension: clampYen(o.pension),
    pensionOver65: over65,
    businessRevenue: clampYen(o.otherIncome),
    smallEnterprise: clampYen(o.otherDeductions),
    zatsuOtherRevenue: zatsu,
  });
  const otherForResident = clampYen(o.otherIncome) + zatsu;
  const j = calcJuminzei({
    ...JUMIN_DEFAULT,
    nendo: 'R9',
    salary: clampYen(o.salary),
    pension: clampYen(o.pension),
    over65,
    otherIncome: otherForResident,
    socialInsurance: si,
    kaigo: o.age === '40to64',
    ideco: clampYen(o.otherDeductions),
  });
  return {
    incomeTax: s.baseTax,
    reconstruction: s.reconstructionTax,
    resident: j.annual,
    taxable: s.taxableIncome,
    capped: otherForResident > JUMIN_MAX_YEN,
  };
}

/** 暗号資産がある場合と無い場合の差で、税金の増え方を出す */
export function extraTax(o: OtherIncomeInput, crypto: number): ExtraTaxResult {
  const c = Number.isFinite(crypto) ? Math.trunc(Math.max(-MAX_YEN, Math.min(MAX_YEN, crypto))) : 0;
  const estimated = o.socialInsurance === null;
  const si = estimated
    ? o.salary > 0
      ? calcPremiums(clampYen(o.salary), o.age === '40to64').total
      : 0
    : clampYen(o.socialInsurance ?? 0);

  const otherZatsu = clampYen(o.otherZatsu);
  const zatsuWithout = otherZatsu;
  // 雑所得の中では赤字を通算できる。ほかの所得（給与など）とは通算できない（0で止める）
  const zatsuWith = Math.max(0, otherZatsu + c);
  const w = taxesFor(o, si, zatsuWith);
  const wo = taxesFor(o, si, zatsuWithout);

  const incomeTax = w.incomeTax - wo.incomeTax;
  const reconstruction = w.reconstruction - wo.reconstruction;
  const resident = w.resident - wo.resident;
  const total = incomeTax + reconstruction + resident;

  const hasSalary = clampYen(o.salary) > 0;
  const hasPension = clampYen(o.pension) > 0;
  const nonPensionOther = clampYen(o.otherIncome) + zatsuWith;
  const hantei = judge({
    kinds: { ...NO_KINDS, salary: hasSalary, pension: hasPension, side: nonPensionOther > 0 },
    salaryTwoOrMore: false,
    yearEndAdjusted: o.yearEndAdjusted,
    salaryMain: clampYen(o.salary),
    salarySub: 0,
    pensionAnnual: clampYen(o.pension),
    over65: o.age === 'over65',
    unwithheldPension: false,
    otherIncome: nonPensionOther,
    refund: { ...EMPTY_REFUND, medical: o.filingForRefund },
  });

  return {
    cryptoIncome: c,
    zatsuWith,
    zatsuWithout,
    socialInsurance: si,
    socialInsuranceEstimated: estimated,
    incomeTax,
    reconstruction,
    resident,
    total,
    effectiveRate: c > 0 ? total / c : null,
    with: { incomeTax: w.incomeTax, reconstruction: w.reconstruction, resident: w.resident, taxable: w.taxable },
    without: { incomeTax: wo.incomeTax, reconstruction: wo.reconstruction, resident: wo.resident, taxable: wo.taxable },
    loss: c < 0,
    pensionOffsetIgnored: c < 0 && otherZatsu + c < 0 && hasPension,
    residentCapped: w.capped,
    hantei,
  };
}

// ---------------------------------------------------------------- 申告分離課税（見込み）

export interface SeparateTaxResult {
  status: SeparateTaxStatus;
  checkedAt: string;
  startYear: number;
  /** 課税される所得（1,000円未満切り捨て） */
  taxable: number;
  incomeTax: number;
  reconstruction: number;
  resident: number;
  total: number;
  /** 赤字（翌年以後3年内の繰越控除ができる見込み） */
  loss: number;
}

/**
 * 同じ所得に申告分離課税（所得税15%・復興特別所得税0.315%・住民税5%）を当てた額。
 * 特定暗号資産（登録業者を通じた取引など）だけが対象になる見込みで、ここでは全額が対象として計算する
 */
export function separateTaxEstimate(income: number): SeparateTaxResult {
  const i = Number.isFinite(income) ? Math.trunc(income) : 0;
  const taxable = i > 0 ? Math.floor(i / 1000) * 1000 : 0;
  const incomeTax = Math.floor((taxable * SEPARATE_RATES.incomeTax) / 10_000);
  // 復興特別所得税は基準所得税額 × 2.1%（1円未満切り捨て）。15% × 2.1% = 0.315%
  const reconstruction = Math.floor((incomeTax * 21) / 1000);
  const resident = Math.floor((taxable * SEPARATE_RATES.resident) / 10_000);
  return {
    status: SEPARATE_TAX_STATUS,
    checkedAt: SEPARATE_TAX_CHECKED_AT,
    startYear: SEPARATE_TAX_START_YEAR,
    taxable,
    incomeTax,
    reconstruction,
    resident,
    total: incomeTax + reconstruction + resident,
    loss: i < 0 ? -i : 0,
  };
}
