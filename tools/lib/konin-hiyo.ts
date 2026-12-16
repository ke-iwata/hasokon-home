/**
 * 婚姻費用 計算ロジック（裁判所の標準算定方式・令和元年12月改定）
 *
 * 別居中の夫婦の一方（義務者）が他方（権利者）に支払う生活費（婚姻費用）の
 * 月額の目安を、家庭裁判所が使う**標準算定方式**で計算する。
 * 養育費（`yoikuhi.ts`）と同じく、算定表（表10〜表19）の値を持たずに方式を実装している。
 *
 * ■ 標準算定方式の手順（婚姻費用）
 * 1. 基礎収入：義務者 X ＝ 総収入 × 基礎収入割合、権利者 Y も同じ（`basicIncome()`）
 * 2. 子の生活費指数：0〜14歳 62、15歳以上 85（`LIVING_COST_INDEX`）
 *    - Cr ＝ 権利者と住む子の指数の合計
 *    - Ca ＝ 義務者と住む子の指数の合計
 * 3. 権利者の世帯に割り振る生活費 Z ＝ (X ＋ Y) × (100 ＋ Cr) ÷ (200 ＋ Cr ＋ Ca)
 * 4. 婚姻費用の分担額（年額）＝ Z − Y。月額 ＝ ÷ 12
 *
 * 子なし（Cr ＝ Ca ＝ 0）は表10、子が全員権利者と住む（Ca ＝ 0）は表11〜19と一致する
 * （`tests/konin-hiyo.test.ts` が表10〜14の升目と突き合わせている）。
 * 子が義務者と住む・双方に分かれて住む場合は算定表に無いので、同じ式で出して
 * 「手計算による目安」と明記する。分母に Ca を足す扱いは、双方の世帯の全員の指数で
 * 双方の基礎収入の合計を按分する、という方式の考え方そのもの（判断の記録は
 * `tools/docs/DECISIONS.md` の 2026-12-16）。
 *
 * ■ 一次情報
 * - 裁判所「平成30年度司法研究（養育費，婚姻費用の算定に関する実証的研究）の報告について」
 *   https://www.courts.go.jp/toukei_siryou/siryo/H30shihou_houkoku/index.html
 *   - 婚姻費用の算定表（表10〜表19）と説明書。「婚姻費用の表は，分担額を１万円から
 *     ２万円の幅をもたせてあります」
 * - 裁判所「婚姻費用の分担請求調停」 https://www.courts.go.jp/saiban/syurui/syurui_kazi/kazi_07_03/
 * - 民法760条（婚姻から生ずる費用の分担）
 *
 * 【データ更新箇所】
 * - 基礎収入割合・生活費指数・算定表の上限・子の人数の上限は **`yoikuhi.ts` にだけある**。
 *   方式が改定されたら `yoikuhi.ts` を直せば、このツールにも効く（同じ表を2か所に持たない）
 */

import {
  INCOME_LIMIT,
  LIVING_COST_INDEX,
  MAX_CHILDREN,
  OBLIGEE_TABLE_AXIS_LIMIT,
  basicIncomeRate,
  calcYoikuhi,
  tableRangeFor,
  type ChildAgeBand,
  type IncomeKind,
  type OutOfRangeReason,
  type TableRange,
  type YoikuhiAmount,
} from './yoikuhi';

/** 子がどちらと住んでいるか */
export type LivesWith = 'obligee' | 'obligor';

/** 子の住み方の区分（計測の `mode` にもこの値を使う） */
export type ChildArrangement = 'none' | 'obligee' | 'obligor' | 'split';

export interface KoninChild {
  band: ChildAgeBand;
  /** 既定は権利者（請求する側）と住む */
  livesWith: LivesWith;
}

export interface KoninHiyoInput {
  /** 義務者（支払う側として入力した人）の総収入（年額・円） */
  obligorIncome: number;
  obligorKind: IncomeKind;
  /** 権利者（請求する側として入力した人）の総収入（年額・円） */
  obligeeIncome: number;
  obligeeKind: IncomeKind;
  /** 子（0〜3人） */
  children: KoninChild[];
}

/** 住む側の表示名 */
export const LIVES_WITH_LABELS: Record<LivesWith, string> = {
  obligee: '請求する側と住む',
  obligor: '支払う側と住む',
};

/** 方式の途中の値（1つの向きぶん） */
export interface KoninComputation {
  /** 義務者の基礎収入 X（年額・円） */
  obligorBasicIncome: number;
  /** 権利者の基礎収入 Y（年額・円） */
  obligeeBasicIncome: number;
  obligorRate: number;
  obligeeRate: number;
  /** Cr：権利者と住む子の指数の合計 */
  obligeeChildIndex: number;
  /** Ca：義務者と住む子の指数の合計 */
  obligorChildIndex: number;
  /** Z：権利者の世帯に割り振る生活費（年額・円） */
  obligeeHouseholdCost: number;
  /** Z − Y（年額・円。0以下なら払う側にならない） */
  annual: number;
}

/** 離婚後の養育費の欄（子の住み方ごとに出し分ける） */
export type AfterDivorce =
  /** 子がいない。欄を出さず1行だけ */
  | { kind: 'no-children' }
  /** 子が全員権利者と住む。`calcYoikuhi()` の額を並べる */
  | { kind: 'amount'; yoikuhi: YoikuhiAmount }
  /** 義務者と住む子がいる。初版では出さない（権利者側の子だけで出すと高く出すぎる） */
  | { kind: 'split-unsupported' };

export interface KoninHiyoOutOfRange {
  outOfRange: true;
  reasons: OutOfRangeReason[];
}

export interface KoninHiyoAmount {
  outOfRange: false;
  /** 入力どおりの子の住み方 */
  arrangement: ChildArrangement;
  /**
   * 入力どおりの向きでは払う側にならず、立場を入れ替えて計算し直したか。
   * 入れ替えでは X と Y・収入の種別・子の割り当て（Cr と Ca）がすべて入れ替わる
   */
  swapped: boolean;
  /**
   * 入力どおりの向きの計算。`swapped` のときは Z − Y ≦ 0 になっている
   */
  original: KoninComputation;
  /** 金額に使った向きの計算（`swapped` でなければ `original` と同じ） */
  effective: KoninComputation;
  /** 金額に使った向きの子の住み方（入れ替えたら obligee ⇔ obligor） */
  effectiveArrangement: ChildArrangement;
  /** 婚姻費用の年額（円・端数処理前。どちらの向きでも払う額が無ければ 0） */
  annual: number;
  /** 月額（円・1円未満四捨五入） */
  monthly: number;
  /** 算定表の欄。月額 0 のときは null（「支払う側にならない」を出す） */
  range: TableRange | null;
  /** 表10〜19 のどれに当たるか。算定表に無い組み合わせ・金額が無いときは null */
  tableNumber: number | null;
  /**
   * 金額に使った向きの権利者の年収が、算定表の横軸の上限を超えているか。
   * 方式では計算できるが、印刷された算定表の升目とは突き合わせられない
   */
  beyondObligeeAxis: boolean;
  /** 離婚が成立した後の養育費の欄 */
  afterDivorce: AfterDivorce;
}

export type KoninHiyoResult = KoninHiyoOutOfRange | KoninHiyoAmount;

function nonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 子の住み方の区分 */
export function arrangementOf(children: readonly KoninChild[]): ChildArrangement {
  if (children.length === 0) return 'none';
  const withObligee = children.filter((c) => c.livesWith === 'obligee').length;
  if (withObligee === children.length) return 'obligee';
  if (withObligee === 0) return 'obligor';
  return 'split';
}

/**
 * 婚姻費用の算定表の番号（表10〜19）。子が全員権利者と住む・子なしのときだけ。
 *
 * 表13・14・16〜18 の「第1子」は年長の子なので、15歳以上の人数だけで決まる。
 * 表10 夫婦のみ／表11 子1人0〜14／表12 子1人15〜／表13 子2人とも0〜14／
 * 表14 第1子15〜・第2子0〜14／表15 子2人とも15〜／表16 子3人とも0〜14／
 * 表17 第1子15〜・第2,3子0〜14／表18 第1,2子15〜・第3子0〜14／表19 子3人とも15〜
 */
export function tableNumberFor(children: readonly KoninChild[]): number | null {
  if (arrangementOf(children) === 'obligor' || arrangementOf(children) === 'split') return null;
  const n = children.length;
  const older = children.filter((c) => c.band === '15+').length;
  if (n === 0) return 10;
  if (n === 1) return 11 + older;
  if (n === 2) return 13 + older;
  if (n === 3) return 16 + older;
  return null;
}

function compute(
  obligorIncome: number,
  obligorKind: IncomeKind,
  obligeeIncome: number,
  obligeeKind: IncomeKind,
  children: readonly KoninChild[],
): KoninComputation {
  const obligorRate = basicIncomeRate(obligorIncome, obligorKind);
  const obligeeRate = basicIncomeRate(obligeeIncome, obligeeKind);
  const obligorBasicIncome = obligorIncome * obligorRate;
  const obligeeBasicIncome = obligeeIncome * obligeeRate;
  const sum = (side: LivesWith) =>
    children
      .filter((c) => c.livesWith === side)
      .reduce((s, c) => s + LIVING_COST_INDEX[c.band], 0);
  const cr = sum('obligee');
  const ca = sum('obligor');
  const parent = LIVING_COST_INDEX.parent;
  const obligeeHouseholdCost =
    ((obligorBasicIncome + obligeeBasicIncome) * (parent + cr)) / (parent * 2 + cr + ca);
  return {
    obligorBasicIncome,
    obligeeBasicIncome,
    obligorRate,
    obligeeRate,
    obligeeChildIndex: cr,
    obligorChildIndex: ca,
    obligeeHouseholdCost,
    annual: obligeeHouseholdCost - obligeeBasicIncome,
  };
}

/** 立場を入れ替えたときの子の割り当て（権利者と住む ⇔ 義務者と住む） */
export function swapChildren(children: readonly KoninChild[]): KoninChild[] {
  return children.map((c) => ({
    band: c.band,
    livesWith: c.livesWith === 'obligee' ? 'obligor' : 'obligee',
  }));
}

/**
 * 標準算定方式で婚姻費用の月額の目安を計算する。
 *
 * - 算定表の範囲外（年収が縦軸の上限を超える・子が4人以上）では金額を出さず理由だけ返す
 *   （`calcYoikuhi()` と同じ振る舞い）
 * - 入力どおりの向きで Z − Y ≦ 0 のときは、立場を入れ替えて計算し直す
 *   （X と Y・収入の種別・**子の割り当て**を入れ替える）
 */
export function calcKoninHiyo(input: KoninHiyoInput): KoninHiyoResult {
  const obligorIncome = nonNegative(input.obligorIncome);
  const obligeeIncome = nonNegative(input.obligeeIncome);
  const children = input.children ?? [];

  const reasons: OutOfRangeReason[] = [];
  if (obligorIncome > INCOME_LIMIT[input.obligorKind]) reasons.push('obligor-income');
  if (obligeeIncome > INCOME_LIMIT[input.obligeeKind]) reasons.push('obligee-income');
  if (children.length > MAX_CHILDREN) reasons.push('children-count');
  if (reasons.length > 0) return { outOfRange: true, reasons };

  const arrangement = arrangementOf(children);
  const original = compute(
    obligorIncome,
    input.obligorKind,
    obligeeIncome,
    input.obligeeKind,
    children,
  );

  let swapped = false;
  let effective = original;
  let effChildren: readonly KoninChild[] = children;
  let effObligor = { income: obligorIncome, kind: input.obligorKind };
  let effObligee = { income: obligeeIncome, kind: input.obligeeKind };

  if (original.annual <= 0) {
    const swappedChildren = swapChildren(children);
    const reversed = compute(
      obligeeIncome,
      input.obligeeKind,
      obligorIncome,
      input.obligorKind,
      swappedChildren,
    );
    if (reversed.annual > 0) {
      swapped = true;
      effective = reversed;
      effChildren = swappedChildren;
      effObligor = { income: obligeeIncome, kind: input.obligeeKind };
      effObligee = { income: obligorIncome, kind: input.obligorKind };
    }
  }

  const annual = Math.max(0, effective.annual);
  const monthly = Math.round(annual / 12);
  const effectiveArrangement = arrangementOf(effChildren);

  let afterDivorce: AfterDivorce;
  if (effectiveArrangement === 'none') {
    afterDivorce = { kind: 'no-children' };
  } else if (effectiveArrangement === 'obligee') {
    const y = calcYoikuhi({
      obligorIncome: effObligor.income,
      obligorKind: effObligor.kind,
      obligeeIncome: effObligee.income,
      obligeeKind: effObligee.kind,
      children: effChildren.map((c) => c.band),
    });
    // 範囲の判定は上で済ませているので、ここで outOfRange になることは無い
    afterDivorce = y.outOfRange ? { kind: 'split-unsupported' } : { kind: 'amount', yoikuhi: y };
  } else {
    afterDivorce = { kind: 'split-unsupported' };
  }

  return {
    outOfRange: false,
    arrangement,
    swapped,
    original,
    effective,
    effectiveArrangement,
    annual,
    monthly,
    range: monthly > 0 ? tableRangeFor(monthly) : null,
    tableNumber: monthly > 0 ? tableNumberFor(effChildren) : null,
    beyondObligeeAxis: effObligee.income > OBLIGEE_TABLE_AXIS_LIMIT[effObligee.kind],
    afterDivorce,
  };
}

/**
 * `tool_use` の action。子の住み方の区分と、立場を入れ替えたかだけ（年収・金額は載せない）。
 * 例：`result-obligee`、`result-split-swapped`
 */
export function toolUseAction(result: KoninHiyoResult): string {
  if (result.outOfRange) return 'result-out-of-range';
  return `result-${result.arrangement}${result.swapped ? '-swapped' : ''}`;
}
