/**
 * 児童手当 計算機のロジック
 *
 * 仕様: docs/features/jido-teate-keisan.md
 *
 * 子どもの生年月日を並べて、月ごとの児童手当（第何子・月額）・支給月（偶数月）の振込額・
 * 年間の合計と、上の子が外れて「第3子」でなくなる月の年表を出す。
 * すべて純関数で、DOM・React・現在時刻に依存しない（基準の月は呼び出し側から渡す）。
 *
 * 条文（e-Gov 法令API で 2026-12-07 に確認。児童手当法 昭和46年法律第73号、2024年10月施行の改正後）:
 * https://laws.e-gov.go.jp/law/346AC0000000073
 * - 3条1項: 「児童」＝18歳に達する日以後の最初の3月31日までの間にある者
 * - 6条1項: 月を単位として支給。額は表（第三子以降算定額算定対象者と支給対象児童の人数）による
 * - 6条2項2号: 第三子以降算定額算定対象者＝22歳に達する日以後の最初の3月31日までの間にある者
 *   （児童を除く）のうち、監護に相当する世話・生計費の相当部分の負担が行われている者
 * - 6条2項4号・5号: 3歳未満・3歳以上の区分。**月の初日に生まれた子は「出生の日から3年を経過したか」**で分ける
 * - 6条3項: 3歳未満児童算定額 15,000円・3歳以上児童算定額 10,000円・第三子以降算定額 30,000円
 * - 8条2項: 支給は認定の請求をした月の翌月から始め、支給すべき事由が消滅した月で終わる
 * - 8条3項: 住所の変更・やむを得ない理由のときは、その日から15日以内に請求すれば、その日の属する月の翌月から
 * - 8条4項: 毎年2・4・6・8・10・12月の6期に、それぞれの前月までの分を支払う
 *
 * 6条1項の表は「人数」で書かれているが、年上から数えた順位で額を割り当てるのと同じになる
 * （3歳以上の子は必ず3歳未満の子より年上なので、表の「3歳以上児童算定額に2を乗じた額」などは
 * 年上の2人に通常の額、3人目以降に3万円を割り当てたものと一致する）。
 * `tests/jido-teate.test.ts` が表の各欄と突き合わせている。
 *
 * 扱わないもの（画面の注意書きで「対象外」と書く）: 別居・離婚・施設入所・海外在住の子、
 * 受給者と生計が別の兄姉、公務員の所属庁からの支給の違い（額は同じ）、改正前（2024年9月分以前）の額・所得制限。
 */

import { isValidDate, type DateParts } from './date-parts';

// ---------------------------------------------------------------- 制度データ

/**
 * 【データ更新箇所】児童手当の月額（児童手当法6条3項。2024年10月分から）。
 * 改正があったら施行月つきの表にする（いまは1組だけ）
 */
export const AMOUNT_UNDER_3 = 15_000;
export const AMOUNT_3_AND_OVER = 10_000;
export const AMOUNT_THIRD_CHILD = 30_000;

/** 【データ更新箇所】この計算機が扱う最初の月（2024年10月分。所得制限撤廃・高校生年代まで・第3子以降3万円） */
export const REFORM_START: YearMonth = { year: 2024, month: 10 };

/** 条文を確かめた日 */
export const DATA_CHECKED_AT = '2026-12-07';

/** 入力できる子どもの最大人数（仕様: 最大8人） */
export const MAX_CHILDREN = 8;

/** 児童手当の支給対象の上限年齢（18歳到達後の最初の3月31日まで） */
export const CHILD_AGE_LIMIT = 18;
/** 第3子の数え方で兄姉を数える上限年齢（22歳到達後の最初の3月31日まで） */
export const COUNT_AGE_LIMIT = 22;

// ---------------------------------------------------------------- 年月

export interface YearMonth {
  year: number;
  /** 1〜12 */
  month: number;
}

/** 年月の通し番号（比較・足し算用） */
export function ymIndex(ym: YearMonth): number {
  return ym.year * 12 + (ym.month - 1);
}

export function ymFromIndex(index: number): YearMonth {
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function addMonths(ym: YearMonth, n: number): YearMonth {
  return ymFromIndex(ymIndex(ym) + n);
}

export function compareYm(a: YearMonth, b: YearMonth): number {
  return ymIndex(a) - ymIndex(b);
}

/** '2027年2月' */
export function formatYm(ym: YearMonth): string {
  return `${ym.year}年${ym.month}月`;
}

/** 'YYYY-MM'（`<input type="month">` の値）→ YearMonth */
export function parseYm(value: string): YearMonth | null {
  const m = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const ym = { year: Number(m[1]), month: Number(m[2]) };
  return ym.month >= 1 && ym.month <= 12 ? ym : null;
}

/** YearMonth → 'YYYY-MM' */
export function formatYmValue(ym: YearMonth): string {
  return `${String(ym.year).padStart(4, '0')}-${String(ym.month).padStart(2, '0')}`;
}

/** 基準の月を下限（2024年10月）に丸める。改正前の額は扱わないので、それより前を選ばせない */
export function clampBaseMonth(ym: YearMonth): YearMonth {
  return compareYm(ym, REFORM_START) < 0 ? REFORM_START : ym;
}

// ---------------------------------------------------------------- 子ども

export interface Child {
  birth: DateParts;
  /**
   * 18歳の年度末を過ぎてから22歳の年度末まで、親が生計費を負担している（確認書を出す）か。
   * チェックが無ければ、18歳の年度末を過ぎた兄姉は第3子の数え方に入れない
   */
  supported: boolean;
}

/**
 * その年齢に達した日以後の最初の3月31日（児童手当法3条1項・6条2項2号の「◯歳に達する日以後の最初の三月三十一日」）。
 *
 * 年齢計算ニ関スル法律により、年齢は**誕生日の前日**に加わる。
 * したがって4月1日生まれは3月31日に◯歳に達し、その日がそのまま「以後の最初の3月31日」になる
 * （学年でいう早生まれ。`lib/nenrei.ts` の `schoolYears()` と同じ流儀）。
 * 4月2日〜12月31日生まれは翌年の3月31日。
 */
export function fiscalYearEndAfterAge(birth: DateParts, age: number): DateParts {
  const early = birth.month < 4 || (birth.month === 4 && birth.day === 1);
  return { year: birth.year + age + (early ? 0 : 1), month: 3, day: 31 };
}

/** その年齢の年度末（3月）の年月。この月までが対象 */
export function fiscalYearEndMonth(birth: DateParts, age: number): YearMonth {
  const end = fiscalYearEndAfterAge(birth, age);
  return { year: end.year, month: end.month };
}

/** 生まれた月 */
function birthMonth(child: Child): YearMonth {
  return { year: child.birth.year, month: child.birth.month };
}

/**
 * その月に児童手当が支給される子か（受給者の子として、この計算機の前提で）。
 *
 * - 始まり: 生まれた月の**翌月**分から（8条2項。出生の翌日から15日以内に請求した前提）
 * - 終わり: 18歳の年度末（3月）分まで（3条1項・8条2項「事由が消滅した日の属する月で終わる」）
 */
export function isPayee(child: Child, ym: YearMonth): boolean {
  if (compareYm(ym, birthMonth(child)) <= 0) return false;
  return compareYm(ym, fiscalYearEndMonth(child.birth, CHILD_AGE_LIMIT)) <= 0;
}

/** 子のその月の状態（数え方の図・年表の説明に使う） */
export type ChildStatus =
  /** まだ生まれていない */
  | 'unborn'
  /** 生まれた月（数えるが、手当はまだ。翌月分から） */
  | 'birth-month'
  /** 18歳の年度末まで（支給の対象） */
  | 'child'
  /** 18歳の年度末を過ぎ、22歳の年度末まで。生計費を負担していて数える */
  | 'counted-older'
  /** 18歳の年度末を過ぎ、22歳の年度末まで。生計費の負担（確認書）が無いので数えない */
  | 'not-supported'
  /** 22歳の年度末を過ぎた（数えない） */
  | 'over-22';

export function childStatus(child: Child, ym: YearMonth): ChildStatus {
  const born = birthMonth(child);
  if (compareYm(ym, born) < 0) return 'unborn';
  if (compareYm(ym, born) === 0) return 'birth-month';
  if (compareYm(ym, fiscalYearEndMonth(child.birth, CHILD_AGE_LIMIT)) <= 0) return 'child';
  if (compareYm(ym, fiscalYearEndMonth(child.birth, COUNT_AGE_LIMIT)) > 0) return 'over-22';
  return child.supported ? 'counted-older' : 'not-supported';
}

/** 第3子の数え方に入るか */
export function isCounted(status: ChildStatus): boolean {
  return status === 'birth-month' || status === 'child' || status === 'counted-older';
}

/** 数えない理由（数え方の図の×に添える） */
export const STATUS_LABELS: Record<ChildStatus, string> = {
  unborn: 'まだ生まれていない',
  'birth-month': '生まれた月（手当は翌月分から）',
  child: '18歳の年度末まで',
  'counted-older': '18歳の年度末を過ぎ、生計費を負担（確認書）',
  'not-supported': '18歳の年度末を過ぎ、確認書なしのため数えない',
  'over-22': '22歳の年度末を過ぎたため数えない',
};

/**
 * 生年月日の早い順の並び（年上から）。同じ生年月日（双子など）は入力の順。
 * 返すのは元の配列の添字
 */
export function ageRank(children: Child[]): number[] {
  return children
    .map((c, i) => ({ c, i }))
    .sort(
      (a, b) =>
        a.c.birth.year - b.c.birth.year ||
        a.c.birth.month - b.c.birth.month ||
        a.c.birth.day - b.c.birth.day ||
        a.i - b.i,
    )
    .map((x) => x.i);
}

/**
 * その月の、各子の「第何子」か（年上から数える。数えない子は null）。
 *
 * その月の末日時点で、22歳の年度末以前かつ（18歳の年度末以前 or 生計費を負担している）子を年上から数える。
 * 年度末はいつも3月31日なので、3月は数え、4月から外れる。
 * 返す配列は入力と同じ並び。
 */
export function childOrder(children: Child[], ym: YearMonth): (number | null)[] {
  const result: (number | null)[] = children.map(() => null);
  let n = 0;
  for (const i of ageRank(children)) {
    if (isCounted(childStatus(children[i], ym))) {
      n += 1;
      result[i] = n;
    }
  }
  return result;
}

/**
 * 3歳未満の額（15,000円）の月か。
 *
 * 6条2項5号: 3歳未満（月の初日に生まれた子は「出生の日から3年を経過しない」もの）。
 * 月の額は月の初日の状態で決まり、誕生日の前日に3歳に達するので、2日〜月末生まれは
 * 3歳の誕生日の月まで3歳未満。1日生まれは括弧書きにより、3年の経過が誕生日の終わりになるので、
 * **どの日に生まれても、15,000円の最後の月は3歳の誕生日の月**になる。
 */
export function isUnder3(birth: DateParts, ym: YearMonth): boolean {
  return compareYm(ym, { year: birth.year + 3, month: birth.month }) <= 0;
}

/** その子のその月の額（第何子かは `childOrder()` で求めて渡す） */
export function monthlyAmount(child: Child, order: number | null, ym: YearMonth): number {
  if (order === null || !isPayee(child, ym)) return 0;
  if (order >= 3) return AMOUNT_THIRD_CHILD;
  return isUnder3(child.birth, ym) ? AMOUNT_UNDER_3 : AMOUNT_3_AND_OVER;
}

export interface ChildMonth {
  /** 入力の添字 */
  index: number;
  status: ChildStatus;
  /** 第何子か（数えない子は null） */
  order: number | null;
  /** その月の額（円） */
  amount: number;
}

export interface MonthBreakdown {
  ym: YearMonth;
  children: ChildMonth[];
  total: number;
}

/** その月の子ごとの第何子・額と合計 */
export function monthBreakdown(children: Child[], ym: YearMonth): MonthBreakdown {
  const orders = childOrder(children, ym);
  const rows = children.map((child, index) => ({
    index,
    status: childStatus(child, ym),
    order: orders[index],
    amount: monthlyAmount(child, orders[index], ym),
  }));
  return { ym, children: rows, total: rows.reduce((s, r) => s + r.amount, 0) };
}

// ---------------------------------------------------------------- 支給月

/**
 * その月の分が振り込まれる月（8条4項: 偶数月に前月までの分）。
 * 12月・1月分 → 2月、2月・3月分 → 4月、…、10月・11月分 → 12月
 */
export function payMonthFor(ym: YearMonth): YearMonth {
  return addMonths(ym, ym.month % 2 === 0 ? 2 : 1);
}

export interface Payment {
  /** 振り込まれる月（偶数月） */
  payMonth: YearMonth;
  /**
   * この額に含めた月。ふつうは前2か月だが、`payments()` の先頭・末尾の回は
   * 基準の月から12か月の外の月を含めないので1か月になることがある（画面で「◯月分のみ」と書く）
   */
  months: YearMonth[];
  amount: number;
}

/** 偶数月 payMonth の回（前2か月分） */
export function paymentAt(children: Child[], payMonth: YearMonth): Payment {
  const m1 = addMonths(payMonth, -2);
  const m2 = addMonths(payMonth, -1);
  return {
    payMonth,
    months: [m1, m2],
    amount: monthBreakdown(children, m1).total + monthBreakdown(children, m2).total,
  };
}

/** 改正後の最初の支給月（2024年10月・11月分 → 12月） */
export const FIRST_REFORM_PAY_MONTH: YearMonth = payMonthFor(REFORM_START);

/**
 * 基準の月から見た次の支給月（基準の月より後の最初の偶数月）と、その回の振込額。
 *
 * 次の偶数月は、基準の月の分が振り込まれる月と同じ（12月なら翌年2月の「12月・1月分」、
 * 2月なら4月の「2月・3月分」）。2月に振り込まれる額を知りたいときは基準の月を12月か1月にする。
 * 改正前の月を含む回（2024年10月の支給＝8・9月分）は返さない。
 */
export function nextPayment(children: Child[], base: YearMonth): Payment {
  let pay = payMonthFor(base);
  if (compareYm(pay, FIRST_REFORM_PAY_MONTH) < 0) pay = FIRST_REFORM_PAY_MONTH;
  return paymentAt(children, pay);
}

/**
 * 基準の月から count か月の分を、支給月ごとにまとめる。
 * 基準の月より前・count か月より後の月の分は含めない（年間の合計と一致させるため）。
 * 基準の月が奇数月なら、先頭の回は基準の月の1か月分だけ（`months` に入れた月だけを持つ）
 */
export function payments(children: Child[], from: YearMonth, count = 12): Payment[] {
  const byPay = new Map<number, Payment>();
  for (let i = 0; i < count; i++) {
    const ym = addMonths(from, i);
    const pay = payMonthFor(ym);
    const key = ymIndex(pay);
    const amount = monthBreakdown(children, ym).total;
    const existing = byPay.get(key);
    if (existing) {
      existing.amount += amount;
      existing.months.push(ym);
    } else byPay.set(key, { payMonth: pay, months: [ym], amount });
  }
  return [...byPay.values()];
}

/** 基準の月から12か月分の合計 */
export function annualTotal(children: Child[], from: YearMonth): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += monthBreakdown(children, addMonths(from, i)).total;
  return sum;
}

// ---------------------------------------------------------------- 年表

/** 年表の最後の月＝支給を受ける子のうち、いちばん遅く18歳の年度末を迎える子の3月。対象の子がいなければ null */
export function timelineEnd(children: Child[]): YearMonth | null {
  let end: YearMonth | null = null;
  for (const c of children) {
    const e = fiscalYearEndMonth(c.birth, CHILD_AGE_LIMIT);
    if (!end || compareYm(e, end) > 0) end = e;
  }
  return end;
}

/** 期間の切り替わりで起きたこと（子ごと） */
export type ChangeKind =
  /** 生まれて支給が始まった */
  | 'start'
  /** 3歳の誕生日の月の翌月から 15,000円 → 10,000円 */
  | 'turn-3'
  /** 18歳の年度末で支給が終わった */
  | 'end'
  /** 兄姉が外れて「第◯子」の順位が上がった（額が下がることがある） */
  | 'order-up'
  /** 下の子が生まれて「第◯子」が増えた */
  | 'order-down'
  /** 22歳の年度末を過ぎた・確認書が無いため、第3子の数え方から外れた（手当はもともと無い兄姉） */
  | 'leave';

export interface ChildChange {
  index: number;
  kind: ChangeKind;
  /** 前の期間の第何子 */
  fromOrder: number | null;
  toOrder: number | null;
  fromAmount: number;
  toAmount: number;
  /** 切り替わった後の状態 */
  toStatus: ChildStatus;
}

export interface Period {
  from: YearMonth;
  to: YearMonth;
  breakdown: MonthBreakdown;
  /** 月の合計の前の期間からの差（最初の期間は 0） */
  diff: number;
  /** この期間の始まりで起きたこと */
  changes: ChildChange[];
  /** この期間の最初の月の分が振り込まれる月 */
  firstPayMonth: YearMonth;
}

function sameBreakdown(a: MonthBreakdown, b: MonthBreakdown): boolean {
  return a.children.every(
    (c, i) =>
      c.order === b.children[i].order &&
      c.amount === b.children[i].amount &&
      isCounted(c.status) === isCounted(b.children[i].status),
  );
}

function changesBetween(children: Child[], prev: MonthBreakdown, next: MonthBreakdown): ChildChange[] {
  const out: ChildChange[] = [];
  for (const i of ageRank(children)) {
    const a = prev.children[i];
    const b = next.children[i];
    if (a.order === b.order && a.amount === b.amount) continue;
    const base = {
      index: i,
      fromOrder: a.order,
      toOrder: b.order,
      fromAmount: a.amount,
      toAmount: b.amount,
      toStatus: b.status,
    };
    let kind: ChangeKind;
    if (a.amount === 0 && b.amount === 0) {
      // 手当の無い兄姉の出入り。数えなくなったときだけ書く（生まれた月→翌月は 'start' 側で出る）
      if (a.order === null || b.order !== null) continue;
      kind = 'leave';
    } else if (a.amount === 0 && b.amount > 0) kind = 'start';
    else if (a.amount > 0 && b.amount === 0) kind = 'end';
    else if (a.order !== null && b.order !== null && b.order < a.order) kind = 'order-up';
    else if (a.order !== null && b.order !== null && b.order > a.order) kind = 'order-down';
    else kind = 'turn-3';
    out.push({ ...base, kind });
  }
  return out;
}

/**
 * 基準の月から、末子が18歳の年度末を迎える月までの年表。
 * 子ごとの第何子・額がすべて同じ月を1つの期間にまとめる
 */
export function timeline(children: Child[], base: YearMonth): Period[] {
  const end = timelineEnd(children);
  if (!end || compareYm(end, base) < 0) return [];
  const periods: Period[] = [];
  let prev: MonthBreakdown | null = null;
  for (let i = ymIndex(base); i <= ymIndex(end); i++) {
    const ym = ymFromIndex(i);
    const b = monthBreakdown(children, ym);
    const last = periods.at(-1);
    if (last && prev && sameBreakdown(prev, b)) {
      last.to = ym;
    } else {
      periods.push({
        from: ym,
        to: ym,
        breakdown: b,
        diff: prev ? b.total - prev.total : 0,
        changes: prev ? changesBetween(children, prev, b) : [],
        firstPayMonth: payMonthFor(ym),
      });
    }
    prev = b;
  }
  return periods;
}

/** 「第3子」が外れて額が下がる切り替わり（兄姉が年度末を迎えて順位が上がり、3万円でなくなる） */
export function thirdChildDrops(periods: Period[]): { period: Period; change: ChildChange }[] {
  return periods.flatMap((period) =>
    period.changes
      .filter((c) => c.kind === 'order-up' && c.fromAmount === AMOUNT_THIRD_CHILD && c.toAmount < c.fromAmount)
      .map((change) => ({ period, change })),
  );
}

// ---------------------------------------------------------------- 表示用の文

/** 年上からの呼び名（「1人目」…）。同じ生年月日は入力の順 */
export function childLabels(children: Child[]): string[] {
  const labels: string[] = children.map(() => '');
  ageRank(children).forEach((idx, rank) => {
    labels[idx] = `${rank + 1}人目`;
  });
  return labels;
}

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

/**
 * 切り替わり1件の説明文。
 * 例:「2028年4月分から、3人目は第2子として月10,000円（月20,000円の減）。最初に減って振り込まれるのは2028年6月」
 */
export function describeChange(change: ChildChange, period: Period, labels: string[]): string {
  const who = labels[change.index];
  const from = formatYm(period.from);
  const pay = formatYm(period.firstPayMonth);
  switch (change.kind) {
    case 'start':
      return `${from}分から、${who}の支給が始まり、第${change.toOrder}子として月${yen(change.toAmount)}。最初に振り込まれるのは${pay}`;
    case 'leave':
      return `${from}分から、${who}は${
        change.toStatus === 'over-22' ? '22歳の年度末を過ぎたため' : '確認書（生計費の負担）が無いため'
      }第3子の数え方に入らなくなる`;
    case 'end':
      return `${who}は18歳の年度末（3月）で支給が終わり、${from}分から月${yen(change.fromAmount)}の減`;
    case 'turn-3':
      return `${from}分から、${who}は3歳になった月の翌月のため月${yen(change.fromAmount)}→${yen(change.toAmount)}（月${yen(change.fromAmount - change.toAmount)}の減）。最初に減って振り込まれるのは${pay}`;
    case 'order-up':
    case 'order-down': {
      const d = change.toAmount - change.fromAmount;
      const tail =
        d < 0
          ? `（月${yen(-d)}の減）。最初に減って振り込まれるのは${pay}`
          : d > 0
            ? `（月${yen(d)}の増）。最初に増えて振り込まれるのは${pay}`
            : '（額は同じ）';
      return `${from}分から、${who}は第${change.toOrder}子として月${yen(change.toAmount)}${tail}`;
    }
  }
}

// ---------------------------------------------------------------- 入力の保存（端末の中だけ）

/**
 * localStorage に残す形（生年月日とチェック）。**URL には載せない**（仕様の「URL での共有は作らない」）
 * 'YYYY-MM-DD:1,YYYY-MM-DD:0'
 */
export function encodeChildren(rows: { birth: string; supported: boolean }[]): string {
  return rows.map((r) => `${r.birth}:${r.supported ? 1 : 0}`).join(',');
}

export function decodeChildren(value: string): { birth: string; supported: boolean }[] {
  return value
    .split(',')
    .map((part) => /^(\d{4}-\d{2}-\d{2}):([01])$/.exec(part.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .slice(0, MAX_CHILDREN)
    .map((m) => ({ birth: m[1], supported: m[2] === '1' }));
}

/** 生年月日として受け付けるか（実在する日・1990年以降） */
export function isAcceptableBirth(birth: DateParts | null): birth is DateParts {
  return birth !== null && isValidDate(birth) && birth.year >= 1990;
}
