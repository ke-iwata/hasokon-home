/**
 * 犬・猫の年齢 人間換算のロジック
 *
 * 仕様: docs/features/petto-nenrei-keisan.md
 *
 * 根拠は環境省 動物愛護管理室のパンフレット「捨てず 増やさず 飼うなら一生」（平成25年9月）
 * 7ページ「人間の年齢に換算した犬・猫の年齢の目安」（1〜17歳の17行 × 大型犬／小・中型犬、猫の2列）。
 * 表は次の式とすべての行で一致するので、表の値は持たず式で持つ
 * （`tests/petto-nenrei.test.ts` が17行 × 2列を転記して照合している）。
 *
 * - 小・中型犬、猫：1歳＝15、2歳＝24、2歳以降は 24 ＋ 4 ×（年齢 − 2）
 * - 大型犬：12 ＋ 7 ×（年齢 − 1）（1歳以降）
 *
 * 年の途中は表の行の間を直線で補う（表の読み方の範囲として印を付けない）。
 * **1歳未満と17歳超は表に無い**ので、0歳＝0 からの直線・最後の行の傾きで延ばし、
 * 「表の範囲外（当サイトの補い）」の印（`outOfTable`）を付ける。
 *
 * 満年齢・応当日は年齢計算（`lib/nenrei.ts`）の関数を使う（2/29 生まれ・月末生まれの扱いもそろう）。
 * 長寿の祝いの一覧は `lib/toshi-iwai.ts` の `CHOJU` を満年齢（`manAge`）で使う。
 */

import { addDays, compareDate, daysBetween, type DateParts } from './date-parts';
import { ageAt, ageDetail, monthAnniversary } from './nenrei';
import { CHOJU } from './toshi-iwai';

/** 種類。小型・中型犬／大型犬／猫 */
export type PetKind = 'small' | 'large' | 'cat';

export const PET_KINDS: readonly PetKind[] = ['small', 'large', 'cat'];

/** ボタン・結果の名前 */
export const PET_KIND_LABELS: Record<PetKind, string> = {
  small: '小型・中型犬',
  large: '大型犬',
  cat: '猫',
};

/** 早見表の列見出し（360px に収めるため短く） */
export const PET_KIND_SHORT_LABELS: Record<PetKind, string> = {
  small: '小・中型犬',
  large: '大型犬',
  cat: '猫',
};

/** 【データ更新箇所】環境省の換算表が載せている年齢の範囲（1〜17歳） */
export const TABLE_MIN_AGE = 1;
export const TABLE_MAX_AGE = 17;

/** 入力できる犬・猫の年齢の上限 */
export const MAX_PET_AGE = 30;

/** 早見表に載せる年齢（1〜20歳。18〜20歳は表の範囲外） */
export const QUICK_TABLE_MAX_AGE = 20;

/** 表に無い部分の印の文言。出典の名前と取り違えられないよう、この文言だけを使う */
export const OUT_OF_TABLE_LABEL = '表の範囲外（当サイトの補い）';

/**
 * 換算の直線の1区間。`fromPet` 歳（人間 `fromHuman` 歳）から、
 * 犬・猫の1年あたり人間 `slope` 歳ずつ増える。`slope` は整数（節目の日付を整数で計算するため）
 */
interface Segment {
  fromPet: number;
  fromHuman: number;
  slope: number;
}

/**
 * 【データ更新箇所】環境省の換算表を直線に直したもの（年齢の小さい順）。
 * 最初の区間（0歳〜1歳）は表に無い当サイトの補い。
 */
const SEGMENTS: Record<'smallCat' | 'large', readonly Segment[]> = {
  smallCat: [
    { fromPet: 0, fromHuman: 0, slope: 15 },
    { fromPet: 1, fromHuman: 15, slope: 9 },
    { fromPet: 2, fromHuman: 24, slope: 4 },
  ],
  large: [
    { fromPet: 0, fromHuman: 0, slope: 12 },
    { fromPet: 1, fromHuman: 12, slope: 7 },
  ],
};

function segmentsOf(kind: PetKind): readonly Segment[] {
  return kind === 'large' ? SEGMENTS.large : SEGMENTS.smallCat;
}

function assertKind(kind: PetKind): void {
  if (!PET_KINDS.includes(kind)) throw new Error(`知らない種類: ${kind}`);
}

/** 犬・猫の年齢が表の範囲外（1歳未満・17歳超）か */
export function isOutOfTable(petAge: number): boolean {
  return petAge < TABLE_MIN_AGE || petAge > TABLE_MAX_AGE;
}

/** 換算の結果 */
export interface HumanAge {
  /** 人間の年齢（丸める前） */
  value: number;
  /** 画面に出す「約 ◯ 歳」（整数に四捨五入） */
  rounded: number;
  /** 1歳未満・17歳超（環境省の表に無い、当サイトの補い） */
  outOfTable: boolean;
}

/**
 * 犬・猫の年齢（小数可）を、環境省の表で人間の年齢に換算する。
 * @throws 年齢が 0 未満・30 歳超・数でないとき
 */
export function humanAge(kind: PetKind, petAge: number): HumanAge {
  assertKind(kind);
  if (!Number.isFinite(petAge) || petAge < 0 || petAge > MAX_PET_AGE) {
    throw new Error(`犬・猫の年齢は 0〜${MAX_PET_AGE} 歳: ${petAge}`);
  }
  const segs = segmentsOf(kind);
  let seg = segs[0];
  for (const s of segs) if (petAge >= s.fromPet) seg = s;
  const value = seg.fromHuman + seg.slope * (petAge - seg.fromPet);
  return { value, rounded: Math.round(value), outOfTable: isOutOfTable(petAge) };
}

/** 選んだ種類以外も並べるための、3区分すべての換算 */
export function humanAgeAll(petAge: number): Record<PetKind, HumanAge> {
  return {
    small: humanAge('small', petAge),
    large: humanAge('large', petAge),
    cat: humanAge('cat', petAge),
  };
}

/** 犬・猫の年齢を分数で表したもの。年齢 ＝ years ＋ num ÷ den（0 ≦ num ＜ den） */
export interface PetAgeFraction {
  years: number;
  num: number;
  den: number;
}

/**
 * 人間の年齢（整数）になる犬・猫の年齢を、分数のまま求める（節目の日付用）。
 * 分母はその区間の傾き（1歳未満は 15／12、小・中型犬と猫の 1〜2歳は 9、それ以降は 4／7。
 * たとえば成人 20 歳の小型犬は 1〜2歳の区間なので分母 9）。
 */
export function petAgeFractionForHuman(kind: PetKind, human: number): PetAgeFraction {
  assertKind(kind);
  if (!Number.isInteger(human) || human < 0) throw new Error(`人間の年齢は 0 以上の整数: ${human}`);
  const segs = segmentsOf(kind);
  let seg = segs[0];
  for (const s of segs) if (human >= s.fromHuman) seg = s;
  // 年齢 ＝ fromPet ＋ (human − fromHuman) ÷ slope ＝ (fromPet × slope ＋ human − fromHuman) ÷ slope
  const total = seg.fromPet * seg.slope + (human - seg.fromHuman);
  return { years: Math.floor(total / seg.slope), num: total % seg.slope, den: seg.slope };
}

/** 逆引きの結果 */
export interface PetAgeFromHuman {
  /** 犬・猫の年齢（小数） */
  value: number;
  /** 歳＋か月（か月は四捨五入。12 か月になったら繰り上げる） */
  years: number;
  months: number;
  /** 1歳未満・17歳超（環境省の表に無い、当サイトの補い） */
  outOfTable: boolean;
}

/** 逆引きで受け付ける人間の年齢の上限（犬・猫 30 歳の換算に合わせる） */
export function maxHumanAge(kind: PetKind): number {
  return humanAge(kind, MAX_PET_AGE).value;
}

/**
 * 人間の年齢から、犬・猫の何歳にあたるかを出す（`humanAge` の逆）。
 * @throws 0 未満・30 歳の換算を超える・数でないとき
 */
export function petAgeFromHuman(kind: PetKind, human: number): PetAgeFromHuman {
  assertKind(kind);
  if (!Number.isFinite(human) || human < 0 || human > maxHumanAge(kind)) {
    throw new Error(`人間の年齢が範囲外: ${human}`);
  }
  const segs = segmentsOf(kind);
  let seg = segs[0];
  for (const s of segs) if (human >= s.fromHuman) seg = s;
  const value = seg.fromPet + (human - seg.fromHuman) / seg.slope;
  let totalMonths = Math.round(value * 12);
  if (totalMonths < 0) totalMonths = 0;
  return {
    value,
    years: Math.floor(totalMonths / 12),
    months: totalMonths % 12,
    outOfTable: isOutOfTable(value),
  };
}

/**
 * 参考値：DNA メチル化の研究による式（Wang ほか 2020、Cell Systems。ラブラドール・レトリーバー 104 頭）。
 * 人間の年齢 ＝ 16 × ln（犬の年齢）＋ 31。**犬・1歳以上だけ**。猫・1歳未満は null。
 */
export function dnaHumanAge(kind: PetKind, petAge: number): number | null {
  assertKind(kind);
  if (kind === 'cat') return null;
  if (!Number.isFinite(petAge) || petAge < 1 || petAge > MAX_PET_AGE) return null;
  return 16 * Math.log(petAge) + 31;
}

// ---------------------------------------------------------------- 誕生日から

/** 誕生日から見た、基準日時点の犬・猫の年齢 */
export interface PetAgeOnDate {
  /** 満年齢（`ageAt`） */
  years: number;
  /** 年の端数の月数（`ageDetail`） */
  months: number;
  /** 小数の年齢＝満 k 歳 ＋（k 歳の誕生日からの日数 ÷ k 歳と k＋1 歳の誕生日の間の日数） */
  value: number;
}

/**
 * 誕生日から、基準日時点の犬・猫の年齢（小数つき）。
 * @returns 基準日が誕生日より前なら null
 */
export function petAgeOnDate(birth: DateParts, base: DateParts): PetAgeOnDate | null {
  const detail = ageDetail(birth, base);
  if (!detail) return null;
  const k = ageAt(birth, base);
  const bk = monthAnniversary(birth, 12 * k);
  const bk1 = monthAnniversary(birth, 12 * (k + 1));
  const value = k + daysBetween(bk, base) / daysBetween(bk, bk1);
  return { years: k, months: detail.months, value };
}

// ---------------------------------------------------------------- 節目の日

/** 人間換算の節目 1 つ */
export interface Milestone {
  /** 名前（「還暦」「成人」など） */
  name: string;
  /** 読み（成人は null） */
  reading: string | null;
  /** 人間の年齢（満年齢） */
  human: number;
}

/** 成人（20歳）。`CHOJU` に無いので、ここに 1 件だけ持つ */
export const SEIJIN: Milestone = { name: '成人', reading: null, human: 20 };

/**
 * 人間換算の節目の一覧（年齢の小さい順）。
 * 長寿の祝いは `CHOJU` を**満年齢（`manAge`）**で使う（数え年の `age` は使わない。緑寿も出す）
 */
export const MILESTONES: readonly Milestone[] = [
  SEIJIN,
  ...CHOJU.map((c) => ({ name: c.name, reading: c.reading, human: c.manAge })),
];

/**
 * 人間換算で `human` 歳になる日（人間換算が `human` 以上になる最初の日）。
 *
 * 犬・猫の年齢 a ＝ k ＋ num/den として、k 歳の誕生日 B_k と k＋1 歳の誕生日の間の日数 N を直線に割り、
 * B_k ＋ ⌈N × num ÷ den⌉ 日。num ＝ 0 なら B_k。浮動小数の誤差で 1 日ずれないよう整数で計算する。
 */
export function milestoneDate(birth: DateParts, kind: PetKind, human: number): DateParts {
  const { years: k, num, den } = petAgeFractionForHuman(kind, human);
  const bk = monthAnniversary(birth, 12 * k);
  if (num === 0) return bk;
  const n = daysBetween(bk, monthAnniversary(birth, 12 * (k + 1)));
  const offset = Math.floor((n * num + den - 1) / den);
  return addDays(bk, offset);
}

/** 節目とその日付 */
export interface MilestoneDate {
  milestone: Milestone;
  date: DateParts;
  /** その日の犬・猫の満年齢 */
  petYears: number;
}

/** 誕生日からの、すべての節目の日付（犬・猫 30 歳まで） */
export function milestoneDates(birth: DateParts, kind: PetKind): MilestoneDate[] {
  return MILESTONES.filter((m) => m.human <= maxHumanAge(kind)).map((milestone) => {
    const date = milestoneDate(birth, kind, milestone.human);
    return { milestone, date, petYears: ageAt(birth, date) };
  });
}

/**
 * 基準日から見て次に迎える節目（基準日当日も含む）。
 * @returns 30 歳までに残っていなければ null
 */
export function nextMilestone(birth: DateParts, kind: PetKind, base: DateParts): MilestoneDate | null {
  return milestoneDates(birth, kind).find((m) => compareDate(m.date, base) >= 0) ?? null;
}

// ---------------------------------------------------------------- 早見表

/** 早見表の 1 行 */
export interface QuickTableRow {
  petAge: number;
  values: Record<PetKind, number>;
  outOfTable: boolean;
}

/** 早見表（1〜20 歳 × 3 区分） */
export function quickTable(): QuickTableRow[] {
  const rows: QuickTableRow[] = [];
  for (let a = 1; a <= QUICK_TABLE_MAX_AGE; a++) {
    const all = humanAgeAll(a);
    rows.push({
      petAge: a,
      values: { small: all.small.value, large: all.large.value, cat: all.cat.value },
      outOfTable: isOutOfTable(a),
    });
  }
  return rows;
}

/** 歳＋か月の入力を小数の年齢にする（歳 ＋ か月 ÷ 12） */
export function petAgeFromYearsMonths(years: number, months: number): number {
  if (!Number.isInteger(years) || !Number.isInteger(months) || years < 0 || months < 0 || months > 11) {
    throw new Error(`歳は 0 以上の整数、か月は 0〜11: ${years}歳${months}か月`);
  }
  return years + months / 12;
}
