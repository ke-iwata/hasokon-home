/**
 * 国民年金保険料の前納 計算ロジック
 *
 * 仕様: docs/features/kokunen-zenno-keisan.md
 *
 * 一次情報:
 * - 日本年金機構「国民年金保険料の前納」（前納額・割引額の表）
 *   https://www.nenkin.go.jp/service/kokunen/hokenryo/zenno.html
 * - 日本年金機構「国民年金保険料の『2年前納』制度」
 *   https://www.nenkin.go.jp/service/kokunen/hokenryo/20150313-02.html
 * - 国民年金法 93条（保険料の前納）・同法施行令 7条〜9条（前納額＝年4分の利率による複利現価法）
 * - 所得税法 74条（社会保険料控除）・国税庁タックスアンサー No.1130
 *
 * 月額保険料は `lib/kokunen-ikuji-menjo.ts` の `MONTHLY_PREMIUM` から読む（二重に持たない）。
 * 「月」は `YYYY-MM` の文字列で受け渡し、内部では通し月番号（年 × 12 + 月 − 1）で数える。
 * すべて純関数で、DOM・React・現在時刻に依存しない。
 */

import {
  fiscalYearOf,
  formatMonth,
  parseMonth,
  premiumFor,
  reiwaFiscalYear,
} from './kokunen-ikuji-menjo';
import { incomeTaxAmount, RECONSTRUCTION_RATE } from './furusato-nozei';
import type { DateParts } from './date-parts';

// ------------------------------------------------------------ 制度データ

/** 前納の割引に使う利率（年4分。国民年金法施行令の複利現価法） */
export const ZENNO_INTEREST = 0.04;

/** 早割（当月末振替）の割引額（円／月）。口座振替だけ */
export const HAYAWARI_DISCOUNT = 60;

/** 住民税（所得割）の税率。市町村民税6%＋道府県民税4% */
export const RESIDENT_TAX_RATE = 0.1;

/** 納付の方法 */
export type Method = 'account' | 'cash' | 'credit';

export const METHOD_LABELS: Record<Method, string> = {
  account: '口座振替',
  cash: '現金（納付書）',
  credit: 'クレジットカード',
};

/** 前納の種類 */
export type ZennoKind = '6m' | '1y' | '2y';

/**
 * 【データ更新箇所】日本年金機構の公表した前納額（円）。
 *
 * 毎年1月下旬に翌年度の表が出るので、1年度分（6行）を足して `DATA_CHECKED_AT` を直す。
 * `start` は前納期間の最初の月、`months` は月数。現金とクレジットは同額（`cash` に持つ）。
 * 全行を `tests/kokunen-zenno.test.ts` が式（`zennoAmount`）と突き合わせる（10円を超えるずれで落ちる）。
 */
export const PUBLISHED_ZENNO: readonly {
  start: string;
  months: number;
  account: number;
  cash: number;
}[] = [
  // 令和8年度（2026-12-25 取得）。2年前納は令和8〜9年度
  { start: '2026-04', months: 24, account: 417_150, cash: 418_510 },
  { start: '2026-04', months: 12, account: 210_530, cash: 211_220 },
  { start: '2026-04', months: 6, account: 106_300, cash: 106_650 },
];

/** 前納額の表を最後に年金機構のページと突き合わせた日 */
export const DATA_CHECKED_AT = '2026-12-25';

// ------------------------------------------------------------ 前納額の式

/**
 * 前納額の式。各月の保険料を年4%で複利現価に割り戻して合計し、10円単位に四捨五入する。
 *
 *   前納額 = Σ（月額_i × 1.04 ^ (−(i + d) / 12)）
 *   i = 前納期間の何か月目か（0 始まり）、d = 口座振替は 1・現金／クレジットは 0
 *
 * 令和8年度の公表値6つ（2年・1年・6か月 × 口座／現金）をすべて円単位で再現する。
 * 端数処理の条文は仕様書の「要確認1」
 */
export function zennoAmount(months: readonly number[], method: Method): number {
  const d = method === 'account' ? 1 : 0;
  const pv = months.reduce((s, p, i) => s + p * Math.pow(1 + ZENNO_INTEREST, -(i + d) / 12), 0);
  return Math.round(pv / 10) * 10;
}

/** 公表値があればそれを返す。無ければ null */
export function publishedAmount(start: string, months: number, method: Method): number | null {
  const row = PUBLISHED_ZENNO.find((r) => r.start === start && r.months === months);
  if (!row) return null;
  return method === 'account' ? row.account : row.cash;
}

/** 'from' から 'to' まで（両端を含む）の 'YYYY-MM' の配列 */
export function monthRange(from: string, to: string): string[] {
  const a = parseMonth(from);
  const b = parseMonth(to);
  if (a === null || b === null || b < a) return [];
  const out: string[] = [];
  for (let i = a; i <= b; i++) out.push(formatMonth(i));
  return out;
}

/** 'YYYY-MM' に n か月を足す */
export function addMonths(ym: string, n: number): string {
  const i = parseMonth(ym);
  if (i === null) return ym;
  return formatMonth(i + n);
}

/** 1つの前納（ある期間をまとめて払う）の額。公表値があれば公表値、無ければ式 */
export interface ZennoBlock {
  kind: ZennoKind | 'partial';
  /** 期間の最初と最後の月 */
  from: string;
  to: string;
  months: number;
  /** 毎月払いなら払う合計 */
  regular: number;
  /** 前納額 */
  amount: number;
  /** 公表値を使ったか */
  published: boolean;
  /** 未公表の年度の月額で概算したか */
  estimated: boolean;
}

export function zennoBlock(kind: ZennoBlock['kind'], from: string, to: string, method: Method): ZennoBlock {
  const ms = monthRange(from, to);
  const premiums = ms.map((m) => premiumFor(m));
  const regular = premiums.reduce((s, p) => s + p.amount, 0);
  const estimated = premiums.some((p) => p.estimated);
  const pub = estimated ? null : publishedAmount(from, ms.length, method);
  return {
    kind,
    from,
    to,
    months: ms.length,
    regular,
    amount: pub ?? zennoAmount(
      premiums.map((p) => p.amount),
      method,
    ),
    published: pub !== null,
    estimated,
  };
}

// ------------------------------------------------------------ 加入の終わり

/**
 * 60歳到達で最後に納める月。
 *
 * 60歳に達した日（誕生日の前日）に資格を失い（国民年金法9条3号）、
 * 被保険者期間は資格を失った月の前月まで（法11条）。
 * つまり「誕生日の前日の属する月」の前月が最後。
 * 1967-05-01 生 → 到達日 2027-04-30 → 2027-03 ／ 1967-05-02 生 → 到達日 2027-05-01 → 2027-04
 */
export function lastMonthBy60(birth: DateParts): string {
  // 誕生日の前日の属する月：1日生まれなら前月、それ以外は誕生月
  let idx = (birth.year + 60) * 12 + birth.month - 1;
  if (birth.day === 1) idx -= 1;
  return formatMonth(idx - 1);
}

/**
 * 就職（厚生年金に入る）月から、第1号として最後に納める月。
 * 月の途中で第2号になっても、その月は第2号の月になる（月末の種別で決まる）ので、前月が最後
 */
export function lastMonthByJob(jobMonth: string): string {
  return addMonths(jobMonth, -1);
}

// ------------------------------------------------------------ 比較

export type PlanId = 'monthly' | 'hayawari' | '6m' | '1y' | '2y';

export const PLAN_LABELS: Record<PlanId, string> = {
  monthly: '毎月払い',
  hayawari: '早割（当月末振替）',
  '6m': '6か月前納',
  '1y': '1年前納',
  '2y': '2年前納',
};

/** いつ・いくら出ていくか */
export interface Payment {
  /** 支払う（引き落とされる）月 'YYYY-MM' */
  month: string;
  amount: number;
  /** 何の分か（'2027年4月〜2029年3月の2年前納' など） */
  label: string;
}

export interface PlanResult {
  id: PlanId;
  /** この方法で選べるか（早割は口座振替だけ、など） */
  available: boolean;
  /** 選べない理由 */
  unavailableReason?: string;
  /** 比較期間の合計（前納で払う額＋前納にならない月の毎月払い） */
  total: number;
  /** 毎月払いとの差（割引額） */
  discount: number;
  /** 前納のまとまり */
  blocks: ZennoBlock[];
  /** 前納にならず毎月払いになる月数 */
  monthlyMonths: number;
  payments: Payment[];
  /** 加入の終わりで戻る（還付される）見込み額。終わりが比較期間内に無ければ 0 */
  refund: number;
  /** この払い方の申出（現金は納付）の期限。前納が無い払い方は null */
  deadline: Deadline | null;
  /** 還付を引いた実質の負担 */
  net: number;
  /** 毎月払い（実際に納める月だけ）との差。プラスなら得 */
  netSaving: number;
  estimated: boolean;
}

export interface ZennoInput {
  /** 納め始める月 */
  start: string;
  method: Method;
  /** 最後に納める見込みの月（60歳・就職など）。無ければ比較期間の終わりまで */
  lastMonth?: string;
  /** 免除・猶予を受けている */
  exempt?: boolean;
}

export interface ZennoResult {
  /** 免除・猶予中なので比較を出さない */
  exempt: boolean;
  /** 入力が不正 */
  invalid: boolean;
  /** 比較する期間（納め始める月 〜 翌年度末） */
  horizonFrom: string;
  horizonTo: string;
  /** 実際に納める最後の月（加入の終わりと比較期間の終わりの早いほう） */
  payTo: string;
  /** 実際に納める月数 */
  payMonths: number;
  plans: PlanResult[];
  /** 選べるなかで実質の負担が最も少ない方法 */
  best: PlanResult | null;
  /** 申出の期限（口座振替・クレジットの前納の申出）。前納が無いなら null */
  deadline: Deadline | null;
  estimated: boolean;
}

export interface Deadline {
  /** 何の申出か */
  label: string;
  /** 期限の日 'YYYY-MM-DD' */
  date: string;
  /** 期限の注記 */
  note: string;
}

/** 'YYYY-MM' の月末の日付 'YYYY-MM-DD' */
export function endOfMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(last).padStart(2, '0')}`;
}

/** 'YYYY-MM' の月（4月始まりの半期）の終わりの月。4〜9月 → 9月、10〜3月 → 3月 */
function halfEnd(ym: string): string {
  const fy = fiscalYearOf(ym);
  const m = Number(ym.slice(5));
  return m >= 4 && m <= 9 ? `${fy}-09` : `${fy + 1}-03`;
}

/** 年度末の月 */
function fyEnd(ym: string): string {
  return `${fiscalYearOf(ym) + 1}-03`;
}

/** 'YYYY-MM' → '2027年4月' */
export function monthJa(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${y}年${m}月`;
}

function periodJa(from: string, to: string): string {
  return from === to ? monthJa(from) : `${monthJa(from)}〜${monthJa(to)}`;
}

const BLOCK_LABELS: Record<ZennoBlock['kind'], string> = {
  '6m': '6か月前納',
  '1y': '1年前納',
  '2y': '2年前納',
  partial: '前納',
};

/**
 * 1つの方法の前納のまとまりを、比較期間（start〜horizonTo）に敷き詰める。
 *
 * - 口座振替・クレジット：前納の期間は決まっている（6か月＝4〜9月・10〜3月、1年・2年＝4月から）。
 *   期間の途中から納め始めるときは、最初の期間が始まるまでの月を毎月払いにする
 * - 現金（納付書）：任意の月から当年度末（6か月前納なら9月または3月）までをまとめて前納できる
 *   （年金機構「任意の月分から当年度末または翌年度末まで」）
 *
 * 返すのは前納にする区間の配列。区間に入らない月は毎月払い
 */
function tile(kind: ZennoKind, start: string, horizonTo: string, method: Method): { kind: ZennoBlock['kind']; from: string; to: string }[] {
  const out: { kind: ZennoBlock['kind']; from: string; to: string }[] = [];
  const end = parseMonth(horizonTo)!;
  let cur = start;
  const flexible = method === 'cash';
  const len = kind === '6m' ? 6 : kind === '1y' ? 12 : 24;
  while (parseMonth(cur)! <= end) {
    const m = Number(cur.slice(5));
    const aligned = kind === '6m' ? m === 4 || m === 10 : m === 4;
    if (aligned) {
      const to = addMonths(cur, len - 1);
      if (parseMonth(to)! > end) break;
      out.push({ kind, from: cur, to });
      cur = addMonths(to, 1);
    } else if (flexible) {
      // 現金：途中の月から、その期間の終わり（2年前納なら翌年度末）まで
      const to = kind === '6m' ? halfEnd(cur) : kind === '1y' ? fyEnd(cur) : addMonths(fyEnd(cur), 12);
      if (parseMonth(to)! > end) break;
      out.push({ kind: 'partial', from: cur, to });
      cur = addMonths(to, 1);
    } else {
      cur = addMonths(cur, 1);
    }
  }
  return out;
}

/**
 * 前納後に加入をやめたときの還付見込み。
 * 資格を失った月以降の分が還付される（仕様書の要確認2）。額は
 * 「前納額 −（納めるはずだった月だけを同じ式で前納したときの額）」で見積もる
 */
export function refundOnLeave(block: ZennoBlock, lastMonth: string, method: Method): number {
  const last = parseMonth(lastMonth);
  const to = parseMonth(block.to);
  const from = parseMonth(block.from);
  if (last === null || to === null || from === null || last >= to) return 0;
  if (last < from) return block.amount;
  const kept = monthRange(block.from, lastMonth).map((m) => premiumFor(m).amount);
  return Math.max(0, block.amount - zennoAmount(kept, method));
}

/**
 * 1つの払い方の申出（現金は納付）の期限。その払い方の最初の前納のまとまりで決まる。
 * - 口座振替・クレジット：4月始まりは2月末、10月始まりは8月末までに申出書が必着
 * - 現金：期間の最初の月の末日までに前納用の納付書で納める
 */
export function deadlineFor(blocks: readonly ZennoBlock[], method: Method): Deadline | null {
  const first = [...blocks].sort((a, b) => parseMonth(a.from)! - parseMonth(b.from)!)[0];
  if (!first) return null;
  if (method === 'cash') {
    return {
      label: `${monthJa(first.from)}からの前納の納付期限`,
      date: endOfMonth(first.from),
      note: '納付書（前納用）で、期間の最初の月の末日までに納めます。手元に納付書が無ければ年金事務所に請求します',
    };
  }
  const applyMonth = addMonths(first.from, -2);
  return {
    label: `${monthJa(first.from)}からの前納（${METHOD_LABELS[method]}）の申出`,
    date: endOfMonth(applyMonth),
    note: `申出書は${monthJa(applyMonth)}末までに必着。土日にかかる年の扱いは年金事務所で確かめてください`,
  };
}

export function compareZenno(input: ZennoInput): ZennoResult {
  const startIdx = parseMonth(input.start);
  const horizonFrom = input.start;
  const horizonTo = startIdx === null ? input.start : addMonths(fyEnd(input.start), 12);
  const lastIdx = input.lastMonth ? parseMonth(input.lastMonth) : null;
  const horizonEndIdx = parseMonth(horizonTo) ?? 0;
  const payToIdx = lastIdx !== null && lastIdx < horizonEndIdx ? lastIdx : horizonEndIdx;
  const payTo = formatMonth(payToIdx);
  const invalid = startIdx === null || payToIdx < startIdx;
  const empty: ZennoResult = {
    exempt: !!input.exempt,
    invalid,
    horizonFrom,
    horizonTo,
    payTo,
    payMonths: 0,
    plans: [],
    best: null,
    deadline: null,
    estimated: false,
  };
  if (input.exempt || invalid) return empty;

  const method = input.method;
  const payMonths = monthRange(horizonFrom, payTo);
  const premiumsPay = payMonths.map((m) => premiumFor(m));
  const regularPay = premiumsPay.reduce((s, p) => s + p.amount, 0);
  const anyEstimated = premiumsPay.some((p) => p.estimated);

  const monthlyPayments = (months: string[], hayawari: boolean): Payment[] =>
    months.map((m) => ({
      month: hayawari ? m : addMonths(m, 1),
      amount: premiumFor(m).amount - (hayawari ? HAYAWARI_DISCOUNT : 0),
      label: `${monthJa(m)}分`,
    }));

  const plans: PlanResult[] = [];

  // 毎月払い
  plans.push({
    id: 'monthly',
    available: true,
    total: regularPay,
    discount: 0,
    blocks: [],
    monthlyMonths: payMonths.length,
    payments: monthlyPayments(payMonths, false),
    refund: 0,
    deadline: null,
    net: regularPay,
    netSaving: 0,
    estimated: anyEstimated,
  });

  // 早割
  const hayawariOk = method === 'account';
  const hayawariTotal = regularPay - HAYAWARI_DISCOUNT * payMonths.length;
  plans.push({
    id: 'hayawari',
    available: hayawariOk,
    unavailableReason: hayawariOk ? undefined : '早割（当月末振替）は口座振替だけです',
    total: hayawariTotal,
    discount: regularPay - hayawariTotal,
    blocks: [],
    monthlyMonths: payMonths.length,
    payments: monthlyPayments(payMonths, true),
    refund: 0,
    deadline: null,
    net: hayawariTotal,
    netSaving: regularPay - hayawariTotal,
    estimated: anyEstimated,
  });

  // 前納（6か月・1年・2年）。比較期間はすべて同じ（start〜horizonTo）で敷き、
  // 加入の終わり（payTo）より後の月は還付で戻す
  for (const kind of ['6m', '1y', '2y'] as const) {
    const spans = tile(kind, horizonFrom, horizonTo, method);
    // 加入の終わりより後に始まる前納は申し込まない
    const used = spans.filter((s) => parseMonth(s.from)! <= payToIdx);
    const blocks = used.map((s) => zennoBlock(s.kind, s.from, s.to, method));
    const covered = new Set(blocks.flatMap((b) => monthRange(b.from, b.to)));
    const rest = payMonths.filter((m) => !covered.has(m));
    const restTotal = rest.reduce((s, m) => s + premiumFor(m).amount, 0);
    const blockTotal = blocks.reduce((s, b) => s + b.amount, 0);
    const refund = blocks.reduce((s, b) => s + refundOnLeave(b, payTo, method), 0);
    const total = blockTotal + restTotal;
    const net = total - refund;
    const payments: Payment[] = [
      ...blocks.map((b) => ({
        // 前納はその期間の最初の月の末日に振替（現金は最初の月の末日が期限）
        month: b.from,
        amount: b.amount,
        label: `${periodJa(b.from, b.to)}の${BLOCK_LABELS[b.kind]}`,
      })),
      ...monthlyPayments(rest, false),
    ].sort((a, b) => (parseMonth(a.month)! - parseMonth(b.month)!));
    const available = blocks.length > 0;
    plans.push({
      id: kind,
      available,
      unavailableReason: available
        ? undefined
        : kind === '2y'
          ? '2年前納は4月から翌々年3月までの24か月をまとめて納めます。この開始月・加入期間では使えません'
          : method === 'cash'
            ? 'この期間では前納のまとまりが作れません'
            : `${METHOD_LABELS[method]}の${PLAN_LABELS[kind]}は${kind === '6m' ? '4月か10月' : '4月'}から始まる期間だけです`,
      total,
      discount: available ? blocks.reduce((s, b) => s + b.regular, 0) + restTotal - total : 0,
      blocks,
      monthlyMonths: rest.length,
      payments,
      refund,
      deadline: deadlineFor(blocks, method),
      net,
      netSaving: regularPay - net,
      estimated: blocks.some((b) => b.estimated) || anyEstimated,
    });
  }

  const candidates = plans.filter((p) => p.available);
  const best = candidates.reduce((a, b) => (b.net < a.net ? b : a), candidates[0]);

  // 結論の下に出す期限は、最も安い払い方のもの（#669 レビュー1）
  const deadline = best?.deadline ?? null;

  return {
    exempt: false,
    invalid: false,
    horizonFrom,
    horizonTo,
    payTo,
    payMonths: payMonths.length,
    plans,
    best,
    deadline,
    estimated: anyEstimated,
  };
}

// ------------------------------------------------------------ 社会保険料控除

/**
 * 課税所得に対する所得税（復興特別所得税・防衛特別所得税の 2.1% を含む）＋住民税（10%）の合計。
 * 所得税の速算表は `lib/furusato-nozei.ts` のものを使う（新しく持たない）。
 * 住民税の課税所得は所得税と同じとみなす目安（人的控除の差・調整控除は見ない）
 */
export function taxOn(taxable: number): number {
  const t = Math.max(0, taxable);
  const income = Math.floor(incomeTaxAmount(t) * RECONSTRUCTION_RATE);
  const resident = Math.floor(t * RESIDENT_TAX_RATE);
  return income + resident;
}

/** 控除 d が課税所得 taxable の税を減らす額 */
export function taxSaving(taxable: number, d: number): number {
  return taxOn(taxable) - taxOn(taxable - d);
}

/** 全額／按分の差がこれ未満なら「同じ」とみなす（円。税の端数の切り捨てで数円ずれるため） */
export const SAME_THRESHOLD = 100;

export interface DeductionSplitResult {
  /** 暦年ごとに按分した控除額（年 → 円） */
  byYear: { year: number; months: number; amount: number }[];
  /** 全額を納めた年に入れたときの税の軽減 */
  lumpSaving: number;
  /** 各年に按分したときの税の軽減の合計 */
  splitSaving: number;
  /** 全額のほうが得なら 'lump'、按分なら 'split'、差が100円未満なら 'same' */
  better: 'lump' | 'split' | 'same';
}

/**
 * 2年前納の社会保険料控除を「全額を納めた年」に入れるか「各年に按分」するかの税の差。
 *
 * 按分は前納期間の各月が属する暦年の月数の割合で割る（最後の年に端数を寄せる）。
 * 按分の方法の通達番号は仕様書の要確認3。
 *
 * @param amount 2年前納で納めた額
 * @param from 前納期間の最初の月（納めた年はこの月の年とする）
 * @param months 前納期間の月数
 * @param taxableByYear 年 → この保険料を引く前の課税所得。無い年は最後に入れた年の額を使う
 */
export function deductionSplit(
  amount: number,
  from: string,
  months: number,
  taxableByYear: Readonly<Record<number, number>>,
): DeductionSplitResult {
  const ms = monthRange(from, addMonths(from, months - 1));
  const counts = new Map<number, number>();
  for (const m of ms) {
    const y = Number(m.slice(0, 4));
    counts.set(y, (counts.get(y) ?? 0) + 1);
  }
  const years = [...counts.keys()].sort((a, b) => a - b);
  let allocated = 0;
  const byYear = years.map((year, i) => {
    const n = counts.get(year)!;
    const a = i === years.length - 1 ? amount - allocated : Math.floor((amount * n) / ms.length);
    allocated += a;
    return { year, months: n, amount: a };
  });
  const knownYears = Object.keys(taxableByYear).map(Number).sort((a, b) => a - b);
  const taxableFor = (y: number) => {
    if (taxableByYear[y] !== undefined) return taxableByYear[y];
    const prior = knownYears.filter((k) => k <= y);
    return taxableByYear[prior.length ? prior[prior.length - 1] : knownYears[0]] ?? 0;
  };
  const lumpSaving = taxSaving(taxableFor(years[0]), amount);
  const splitSaving = byYear.reduce((s, r) => s + taxSaving(taxableFor(r.year), r.amount), 0);
  return {
    byYear,
    lumpSaving,
    splitSaving,
    // 端数の切り捨てで数円ずれるだけなら「同じ」
    better:
      Math.abs(lumpSaving - splitSaving) < SAME_THRESHOLD ? 'same' : lumpSaving > splitSaving ? 'lump' : 'split',
  };
}

/** '2027-04' 始まりの2年前納の年度の表記（'令和9〜10年度'） */
export function twoYearLabel(from: string): string {
  const fy = fiscalYearOf(from);
  return `${reiwaFiscalYear(fy).replace('年度', '')}〜${fy + 1 - 2018}年度`;
}
