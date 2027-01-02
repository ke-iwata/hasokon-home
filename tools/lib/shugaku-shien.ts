/**
 * 大学無償化（高等教育の修学支援新制度）判定
 *
 * 仕様: docs/features/shugaku-shien-hantei.md
 *
 * 住民税の課税証明書の2つの数字（課税標準額・市町村民税の調整控除額）から
 * 支給額算定基準額を出し、支援区分（第I〜第IV区分・多子世帯）と
 * 授業料・入学金の減免の上限額、給付型奨学金の月額を出す。
 * 多子世帯は「12月31日時点の扶養」で翌年10月から1年間効くので、半期（4〜9月／10〜3月）ごとに判定する。
 *
 * 出典
 * - 日本学生支援機構「給付奨学金の家計基準（在学採用）」（区分の線・算定式・資産基準）
 *   https://www.jasso.go.jp/shogakukin/about/kyufu/kakei/zaigaku.html
 * - 日本学生支援機構「給付奨学金の支給額」（月額の表）
 *   https://www.jasso.go.jp/shogakukin/about/kyufu/kingaku.html
 * - 文部科学省「高等教育の修学支援新制度について」（授業料等減免の上限額の表・高専4・5年の給付の年額・
 *   第II〜第IV区分の割合・多子世帯の資産 3億円未満）https://www.mext.go.jp/content/20250620-mxt_gakushi_100001062_01.pdf
 * - 文部科学省「令和7年度からの奨学金制度の改正（多子世帯の大学等の授業料等減免）に係るFAQ」
 *
 * 【データ更新箇所】区分の線（KUBUN_LINES）・減免の上限額（GENMEN_LIMITS）・給付の月額（KYUFU_MONTHLY）・
 * 資産の上限（ASSET_LIMITS）・数字の年度（DATA_NENDO）。毎年 2〜3 月の新年度の公表で見直す。
 */

import { adjustmentBase, BASIC_DEDUCTION_DIFF, DEPENDENT_DEDUCTION } from '@/lib/furusato-nozei';
import { calcJuminzei, DEFAULT_INPUT } from '@/lib/juminzei-keisan';

// ---------------------------------------------------------------- 定数【データ更新箇所】

/** 定数の年度（表示用） */
export const DATA_NENDO = '令和8年度（2026年度）';

/**
 * 一次資料で確かめ終えたか。
 * 高専（4・5年）の給付月額の第II〜第IV区分・私立理工農系の「文系との差額」の上限は、
 * 文科省の年額表（万円単位）から JASSO の端数の付け方（100円未満切り上げ）で出した値。
 * JASSO の表で1円単位まで照合したら true にする（false の間は stage を public にしない。テストが落とす）
 */
export const PRIMARY_SOURCE_CHECKED = false;

/** 支給額算定基準額の区分の線（円。この額「未満」がその区分）。JASSO 家計基準 */
export const KUBUN_LINES = {
  /** 第I区分：100円未満（市町村民税所得割が非課税） */
  k1: 100,
  /** 第II区分：25,600円未満 */
  k2: 25_600,
  /** 第III区分：51,300円未満 */
  k3: 51_300,
  /** 第IV区分：154,500円未満（多子世帯 または 私立理工農系） */
  k4: 154_500,
} as const;

/** 資産の上限（学生本人＋生計維持者の合計。この額「未満」）。不動産は含めない */
export const ASSET_LIMITS = {
  /** 第I〜第IV区分 */
  normal: 50_000_000,
  /** 多子世帯の減免（文科省「高等教育の修学支援新制度について」） */
  tashi: 300_000_000,
} as const;

/** 算定式の率：課税標準額 × 6% */
export const KAZEI_RATE_PERCENT = 6;

export type School = 'daigaku' | 'tandai' | 'kosen' | 'senmon';
export type Setti = 'kokkoritsu' | 'shiritsu';

export const SCHOOL_LABELS: Record<School, string> = {
  daigaku: '大学',
  tandai: '短期大学',
  kosen: '高等専門学校（4・5年）',
  senmon: '専門学校',
};

export const SETTI_LABELS: Record<Setti, string> = {
  kokkoritsu: '国公立',
  shiritsu: '私立',
};

/** 修業年限（4年間の合計の既定。高専は4・5年の2年） */
export const SCHOOL_YEARS: Record<School, number> = {
  daigaku: 4,
  tandai: 2,
  kosen: 2,
  senmon: 2,
};

/**
 * 授業料・入学金の減免の上限額（年額・満額＝第I区分／多子世帯）。
 * 文部科学省「高等教育の修学支援新制度について」の表（大学 国公立 入学金約28万・授業料約54万 ほか）の1円単位の値
 */
export const GENMEN_LIMITS: Record<Setti, Record<School, { nyugaku: number; jugyo: number }>> = {
  kokkoritsu: {
    daigaku: { nyugaku: 282_000, jugyo: 535_800 },
    tandai: { nyugaku: 169_200, jugyo: 390_000 },
    kosen: { nyugaku: 84_600, jugyo: 234_600 },
    senmon: { nyugaku: 70_000, jugyo: 166_800 },
  },
  shiritsu: {
    daigaku: { nyugaku: 260_000, jugyo: 700_000 },
    tandai: { nyugaku: 250_000, jugyo: 620_000 },
    kosen: { nyugaku: 130_000, jugyo: 700_000 },
    senmon: { nyugaku: 160_000, jugyo: 590_000 },
  },
};

/**
 * 私立理工農系（多子世帯でない第IV区分）の授業料減免：文系との授業料の差額を減免する。
 * 差額の上限の目安として、私立の授業料の上限額の 1/4 を使う（文科省の表の「上限額の1/4等（私立理工農系）」）。
 * 入学金は対象外・給付型奨学金はなし。PRIMARY_SOURCE_CHECKED の対象
 */
export const RIKONO_JUGYO_RATIO = { num: 1, den: 4 } as const;

export type Kubun = 'k1' | 'k2' | 'k3' | 'k4' | 'tashiOnly' | 'none';
export type K4Type = 'tashi' | 'rikoNo';

export const KUBUN_LABELS: Record<Kubun, string> = {
  k1: '第I区分',
  k2: '第II区分',
  k3: '第III区分',
  k4: '第IV区分',
  tashiOnly: '多子世帯（授業料・入学金の減免のみ）',
  none: '対象外',
};

/** 多子世帯でないときの減免の割合（第I 満額・第II 2/3・第III 1/3） */
export const GENMEN_RATIO: Record<'k1' | 'k2' | 'k3', { num: number; den: number }> = {
  k1: { num: 1, den: 1 },
  k2: { num: 2, den: 3 },
  k3: { num: 1, den: 3 },
};

type KyufuRow = { k1: number; k2: number; k3: number; k4: number };
type KyufuTable = Record<Setti, { jitaku: KyufuRow; jitakugai: KyufuRow }>;

/**
 * 給付型奨学金の月額（大学・短大・専門学校）。JASSO「給付奨学金の支給額」の表を**そのまま写した**値
 * （第IV区分は多子世帯に限る）。割合の計算では出さない（100円未満の端数の付け方が表と合わない）
 */
export const KYUFU_MONTHLY: KyufuTable = {
  kokkoritsu: {
    jitaku: { k1: 29_200, k2: 19_500, k3: 9_800, k4: 7_300 },
    jitakugai: { k1: 66_700, k2: 44_500, k3: 22_300, k4: 16_700 },
  },
  shiritsu: {
    jitaku: { k1: 38_300, k2: 25_600, k3: 12_800, k4: 9_600 },
    jitakugai: { k1: 75_800, k2: 50_600, k3: 25_300, k4: 19_000 },
  },
};

/**
 * 生活保護世帯と同居・児童養護施設等から通学する自宅通学の月額（大学・短大・専門学校）。JASSO の表をそのまま
 */
export const KYUFU_MONTHLY_SEIHO: Record<Setti, KyufuRow> = {
  kokkoritsu: { k1: 33_300, k2: 22_200, k3: 11_100, k4: 8_400 },
  shiritsu: { k1: 42_500, k2: 28_400, k3: 14_200, k4: 10_700 },
};

/**
 * 高専（4・5年）の月額。第I区分は文科省の年額（国公立 自宅21万・自宅外41万、私立 32万・52万）の月額。
 * 第II〜第IV区分は 2/3・1/3・1/4 を 100円未満切り上げで出した値（PRIMARY_SOURCE_CHECKED の対象）
 */
export const KYUFU_MONTHLY_KOSEN: KyufuTable = {
  kokkoritsu: {
    jitaku: { k1: 17_500, k2: 11_700, k3: 5_900, k4: 4_400 },
    jitakugai: { k1: 34_200, k2: 22_800, k3: 11_400, k4: 8_600 },
  },
  shiritsu: {
    jitaku: { k1: 26_700, k2: 17_800, k3: 8_900, k4: 6_700 },
    jitakugai: { k1: 43_300, k2: 28_900, k3: 14_500, k4: 10_900 },
  },
};

// ---------------------------------------------------------------- 支給額算定基準額

const toYen = (v: number) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const ceilTo100 = (v: number) => Math.ceil(v / 100) * 100;

export interface SanteiInput {
  /** 課税標準額（市町村民税） */
  kazeiHyojun: number;
  /** 市町村民税の調整控除額 */
  chosei: number;
  /** 調整額（あれば。税額調整措置） */
  choseiGaku?: number;
  /** 政令指定都市に市民税を納めている（控除側に 3/4） */
  seireiShitei?: boolean;
  /** 市町村民税の所得割が非課税（式にかかわらず 0 円） */
  hikazei?: boolean;
}

/**
 * 支給額算定基準額 ＝ 課税標準額 × 6% −（調整控除額 ＋ 調整額）。
 * 政令市は（調整控除額＋調整額）× 3/4。100円未満切り捨て、0 未満は 0。
 * ふるさと納税・住宅ローン控除などの税額控除は引かない（JASSO 算定方法）
 */
export function santeiKijungaku({
  kazeiHyojun,
  chosei,
  choseiGaku = 0,
  seireiShitei = false,
  hikazei = false,
}: SanteiInput): number {
  if (hikazei) return 0;
  // 整数のまま計算して小数の誤差を避ける（×100 してから割る）
  const gross100 = toYen(kazeiHyojun) * KAZEI_RATE_PERCENT; // 課税標準額 × 6 ＝ 6% の 100 倍
  const deduct = toYen(chosei) + toYen(choseiGaku);
  const deduct100 = seireiShitei ? deduct * 75 : deduct * 100; // 3/4 ＝ 75/100
  const v = Math.floor((gross100 - deduct100) / 100);
  return Math.max(0, Math.floor(v / 100) * 100);
}

/**
 * 「市町村民税＋道府県民税の合計」でしか書かれていない調整控除額から、市町村民税の分を割り戻す。
 * 調整控除の率は 市町村民税 3%：道府県民税 2%（× 3/5）、政令市は 4%：1%（× 4/5）。地方税法 314条の6・37条
 */
export function choseiCityFromCombined(combined: number, seireiShitei: boolean): number {
  const v = toYen(combined);
  return seireiShitei ? Math.floor((v * 4) / 5) : Math.floor((v * 3) / 5);
}

export interface ChoseiEstimateInput {
  kazeiHyojun: number;
  seireiShitei: boolean;
  /** 控除対象配偶者（配偶者控除）がいる */
  spouse: boolean;
  /** 一般の扶養親族（16〜18歳・23〜69歳）の人数 */
  fuyoGeneral: number;
  /** 特定扶養親族（19〜22歳）の人数 */
  fuyoSpecific: number;
}

/**
 * 調整控除額の欄が無い証明書のときの概算（市町村民税の分）。
 * 人的控除の差は 基礎控除 5万・配偶者 5万・一般扶養 5万・特定扶養 18万（地方税法 314条の6。
 * 表は furusato-nozei.ts の1箇所）。調整控除の式は住民税計算機（juminzei-keisan）と同じ `adjustmentBase`。
 * 合計所得 2,500 万円超（調整控除なし）は課税標準額では判定できないので考えない
 */
export function estimateChoseiCity({
  kazeiHyojun,
  seireiShitei,
  spouse,
  fuyoGeneral,
  fuyoSpecific,
}: ChoseiEstimateInput): number {
  const taxable = toYen(kazeiHyojun);
  const humanDiff =
    BASIC_DEDUCTION_DIFF +
    (spouse ? 50_000 : 0) +
    DEPENDENT_DEDUCTION.general.diff * Math.max(0, Math.floor(fuyoGeneral) || 0) +
    DEPENDENT_DEDUCTION.specific.diff * Math.max(0, Math.floor(fuyoSpecific) || 0);
  const base = adjustmentBase(taxable, humanDiff, 0);
  const rate = seireiShitei ? 4 : 3;
  return Math.floor((base * rate) / 100);
}

export interface NenshuEstimateInput {
  /** 給与収入（年額・額面） */
  salary: number;
  seireiShitei: boolean;
  spouse: boolean;
  fuyoGeneral: number;
  fuyoSpecific: number;
}

export interface NenshuEstimate {
  kazeiHyojun: number;
  chosei: number;
  hikazei: boolean;
  /** 結果に必ず出す注記 */
  note: string;
}

/** 年収の近道の結果に付ける文言（テストが見張る） */
export const NENSHU_ESTIMATE_NOTE = '概算。証明書の数字で確かめてください';

/**
 * 給与収入と扶養から、住民税の課税標準額と市町村民税の調整控除額を概算する（住民税計算機の部品。社会保険料は給与から概算）
 */
export function estimateFromNenshu(input: NenshuEstimateInput): NenshuEstimate {
  const r = calcJuminzei({
    ...DEFAULT_INPUT,
    salary: toYen(input.salary),
    seirei: input.seireiShitei,
    spouse: input.spouse ? 'general' : 'none',
    spouseSalary: 0,
    dependentsGeneral: Math.max(0, Math.floor(input.fuyoGeneral) || 0),
    children1922: Array.from({ length: Math.max(0, Math.floor(input.fuyoSpecific) || 0) }, () => 0),
  });
  return {
    kazeiHyojun: r.taxable,
    chosei: r.city.adjustment,
    hikazei: r.shotokuwari === 0,
    note: NENSHU_ESTIMATE_NOTE,
  };
}

// ---------------------------------------------------------------- 区分

export interface KubunResult {
  kubun: Kubun;
  /** 第IV区分の型（多子世帯／私立理工農系。両方なら多子世帯） */
  k4Type?: K4Type;
}

/**
 * 支給額算定基準額の合計から区分を出す。
 * 51,300円以上154,500円未満は 多子世帯 か 私立理工農系 なら第IV区分、どちらでもなければ対象外。
 * 154,500円以上は多子世帯なら減免のみ、それ以外は対象外
 */
export function kubun(total: number, { tashi, rikoNo }: { tashi: boolean; rikoNo: boolean }): KubunResult {
  const t = Math.max(0, total);
  if (t < KUBUN_LINES.k1) return { kubun: 'k1' };
  if (t < KUBUN_LINES.k2) return { kubun: 'k2' };
  if (t < KUBUN_LINES.k3) return { kubun: 'k3' };
  if (t < KUBUN_LINES.k4) {
    if (tashi) return { kubun: 'k4', k4Type: 'tashi' };
    if (rikoNo) return { kubun: 'k4', k4Type: 'rikoNo' };
    return { kubun: 'none' };
  }
  return tashi ? { kubun: 'tashiOnly' } : { kubun: 'none' };
}

/** 次の区分の線までの余裕（第I〜第III区分だけ。「あと 7,200 円で第III区分」） */
export function marginToNext(total: number): { yen: number; next: Kubun } | null {
  const t = Math.max(0, total);
  if (t < KUBUN_LINES.k1) return { yen: KUBUN_LINES.k1 - t, next: 'k2' };
  if (t < KUBUN_LINES.k2) return { yen: KUBUN_LINES.k2 - t, next: 'k3' };
  if (t < KUBUN_LINES.k3) return { yen: KUBUN_LINES.k3 - t, next: 'k4' };
  return null;
}

// ---------------------------------------------------------------- 減免・給付

export interface GenmenInput extends KubunResult {
  tashi: boolean;
  rikoNo: boolean;
  school: School;
  setti: Setti;
}

export interface Genmen {
  /** 授業料の減免の上限（年額） */
  jugyo: number;
  /** 入学金の減免の上限 */
  nyugaku: number;
}

/**
 * 授業料・入学金の減免の上限額。
 * 多子世帯は**区分にかかわらず満額**（154,500 円以上も満額。第II区分でも 2/3 を掛けない）。
 * 多子世帯でない第II・第III区分は割合（100円未満切り上げ）。私立理工農系の第IV区分は授業料の差額だけ（入学金 0）
 */
export function genmen({ kubun: k, k4Type, tashi, rikoNo, school, setti }: GenmenInput): Genmen {
  const limit = GENMEN_LIMITS[setti][school];
  if (k === 'none') return { jugyo: 0, nyugaku: 0 };
  if (tashi) return { jugyo: limit.jugyo, nyugaku: limit.nyugaku };
  if (k === 'k4') {
    // 多子世帯でない第IV区分＝私立理工農系だけ
    if (k4Type === 'rikoNo' && rikoNo && setti === 'shiritsu') {
      return { jugyo: ceilTo100((limit.jugyo * RIKONO_JUGYO_RATIO.num) / RIKONO_JUGYO_RATIO.den), nyugaku: 0 };
    }
    return { jugyo: 0, nyugaku: 0 };
  }
  if (k === 'tashiOnly') return { jugyo: 0, nyugaku: 0 };
  const r = GENMEN_RATIO[k];
  return {
    jugyo: ceilTo100((limit.jugyo * r.num) / r.den),
    nyugaku: ceilTo100((limit.nyugaku * r.num) / r.den),
  };
}

export interface KyufuInput extends KubunResult {
  school: School;
  setti: Setti;
  jitaku: boolean;
  /** 生活保護世帯と同居・児童養護施設等から通学（自宅通学のときだけ効く） */
  seiho: boolean;
}

/**
 * 給付型奨学金の月額。第IV区分は多子世帯の型だけ（私立理工農系は 0）。多子世帯の 154,500 円以上は 0
 */
export function kyufu({ kubun: k, k4Type, school, setti, jitaku, seiho }: KyufuInput): number {
  if (k === 'none' || k === 'tashiOnly') return 0;
  if (k === 'k4' && k4Type !== 'tashi') return 0;
  if (school === 'kosen') {
    return KYUFU_MONTHLY_KOSEN[setti][jitaku ? 'jitaku' : 'jitakugai'][k];
  }
  if (jitaku && seiho) return KYUFU_MONTHLY_SEIHO[setti][k];
  return KYUFU_MONTHLY[setti][jitaku ? 'jitaku' : 'jitakugai'][k];
}

// ---------------------------------------------------------------- 多子世帯の半期ごとの表

export interface Child {
  /** 表示名（「長子」など） */
  label?: string;
  /** 生まれた年（その年の 12/31 から扶養に数える。未入力なら数える） */
  birthYear?: number;
  /** 扶養を外れる年（その年の 12/31 時点でもう扶養でない最初の年） */
  leaveYear: number;
}

/** 多子世帯の線：扶養する子が 3 人以上 */
export const TASHI_MIN_CHILDREN = 3;

/** その年の 12/31 時点で扶養している子の数 */
export function fuyoCountAt(children: readonly Child[], year: number): number {
  return children.filter((c) => (c.birthYear === undefined || c.birthYear <= year) && c.leaveYear > year).length;
}

/**
 * 学年から、扶養を外れる年の既定値（4年制大学を 3 月に卒業して 4 月に就職する年）。
 * 学年は 0 ＝未就学、1〜6 ＝小1〜小6、7〜9 ＝中1〜中3、10〜12 ＝高1〜高3、13〜16 ＝大1〜大4。
 * 例：2027 年度に大4（16）→ 2028 年 3 月卒業 → 2028 年（その年の 12/31 にはもう扶養でない）。
 * 「22 歳になる年度末」にすると、卒業年の前年の 12/31 で外したことになり 1 年早い
 */
export function defaultLeaveYear(grade: number, schoolYear: number): number {
  const g = Math.min(16, Math.max(0, Math.floor(grade)));
  return schoolYear + (16 - g) + 1;
}

export const GRADE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: '未就学' },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `小${n}` })),
  ...[1, 2, 3].map((n) => ({ value: 6 + n, label: `中${n}` })),
  ...[1, 2, 3].map((n) => ({ value: 9 + n, label: `高${n}` })),
  ...[1, 2, 3, 4].map((n) => ({ value: 12 + n, label: `大${n}` })),
];

export interface HalfYear {
  /** 本人の学年（1〜） */
  grade: number;
  /** 年度（4月始まり） */
  schoolYear: number;
  /** 'first' ＝ 4〜9 月、'second' ＝ 10〜3 月 */
  half: 'first' | 'second';
  /** 判定に使う 12/31 の年 */
  infoYear: number;
  /** その 12/31 時点の扶養する子の数 */
  fuyoCount: number;
  tashi: boolean;
}

/**
 * 半期（4〜9 月／10〜3 月）ごとの多子世帯の判定。
 * 年度 N の 4〜9 月は N−2 年の 12/31、10〜3 月は N−1 年の 12/31 の扶養で決まる
 * （12/31 の扶養が翌年 10 月から 1 年間効く）。
 */
export function tashiTimeline(children: readonly Child[], enrollYear: number, years = 4): HalfYear[] {
  const out: HalfYear[] = [];
  for (let i = 0; i < years; i++) {
    const n = enrollYear + i;
    for (const half of ['first', 'second'] as const) {
      const infoYear = half === 'first' ? n - 2 : n - 1;
      const fuyoCount = fuyoCountAt(children, infoYear);
      out.push({ grade: i + 1, schoolYear: n, half, infoYear, fuyoCount, tashi: fuyoCount >= TASHI_MIN_CHILDREN });
    }
  }
  return out;
}

/**
 * 多子世帯でなくなる最初の半期（その年の 12/31 で扶養が 3 人を割り、翌年 10 月から外れる）。無ければ null
 */
export function firstLostHalf(timeline: readonly HalfYear[]): HalfYear | null {
  for (let i = 1; i < timeline.length; i++) {
    if (timeline[i - 1].tashi && !timeline[i].tashi) return timeline[i];
  }
  return null;
}

// ---------------------------------------------------------------- 全体

export type Asset = 'under5000man' | 'under3oku' | 'over';

export interface HanteiInput {
  /** 学生本人＋生計維持者の支給額算定基準額の合計 */
  total: number;
  school: School;
  setti: Setti;
  jitaku: boolean;
  seiho: boolean;
  /** 私立理工農系の学部・学科（私立のときだけ効く） */
  rikoNo: boolean;
  /** 資産（学生本人＋生計維持者の合計。不動産を除く） */
  asset: Asset;
  enrollYear: number;
  /** 在学年数（既定は学校の修業年限） */
  years?: number;
  /**
   * 多子世帯の指定。子の一覧があれば半期ごとに判定、無ければ boolean（全期間同じ）
   */
  tashi: boolean | readonly Child[];
}

export interface HalfResult extends HalfYear {
  kubun: Kubun;
  k4Type?: K4Type;
  /** この半期の授業料の減免（年額の半分） */
  jugyo: number;
  /** この半期の給付（月額 × 6） */
  kyufu: number;
  kyufuMonthly: number;
}

export interface HanteiResult {
  /** 最初の半期（入学時）の区分 */
  first: HalfResult;
  /** 最初の半期の減免（年額・入学金） */
  genmen: Genmen;
  /** 最初の半期の給付月額 */
  kyufuMonthly: number;
  halves: HalfResult[];
  total: {
    jugyo: number;
    nyugaku: number;
    kyufu: number;
    sum: number;
  };
  /** 多子世帯でなくなる半期（子の一覧を入れたときだけ） */
  lost: HalfYear | null;
  /** 資産で外れたか */
  assetOver: boolean;
  margin: { yen: number; next: Kubun } | null;
}

/** 資産の条件を当てて、区分を補正する */
function withAsset(r: KubunResult, tashi: boolean, asset: Asset): KubunResult {
  if (asset === 'under5000man') return r;
  // 5,000 万円以上：第I〜第IV区分の支援（給付・割合の減免）は外れる。多子世帯は 3 億円未満なら減免だけ残る
  if (tashi && asset === 'under3oku') return { kubun: 'tashiOnly' };
  return { kubun: 'none' };
}

export function hantei(input: HanteiInput): HanteiResult {
  const years = input.years ?? SCHOOL_YEARS[input.school];
  const rikoNo = input.rikoNo && input.setti === 'shiritsu';
  const timeline: HalfYear[] = Array.isArray(input.tashi)
    ? tashiTimeline(input.tashi as readonly Child[], input.enrollYear, years)
    : tashiTimeline([], input.enrollYear, years).map((h) => ({ ...h, tashi: input.tashi as boolean }));

  const halves: HalfResult[] = timeline.map((h) => {
    const k = withAsset(kubun(input.total, { tashi: h.tashi, rikoNo }), h.tashi, input.asset);
    const g = genmen({ ...k, tashi: h.tashi && k.kubun !== 'none', rikoNo, school: input.school, setti: input.setti });
    const m = kyufu({ ...k, school: input.school, setti: input.setti, jitaku: input.jitaku, seiho: input.seiho });
    return { ...h, ...k, jugyo: Math.floor(g.jugyo / 2), kyufu: m * 6, kyufuMonthly: m };
  });

  const first = halves[0];
  const firstGenmen = genmen({
    kubun: first.kubun,
    k4Type: first.k4Type,
    tashi: first.tashi && first.kubun !== 'none',
    rikoNo,
    school: input.school,
    setti: input.setti,
  });
  const jugyo = halves.reduce((s, h) => s + h.jugyo, 0);
  const kyufuSum = halves.reduce((s, h) => s + h.kyufu, 0);
  const nyugaku = firstGenmen.nyugaku;
  return {
    first,
    genmen: firstGenmen,
    kyufuMonthly: first.kyufuMonthly,
    halves,
    total: { jugyo, nyugaku, kyufu: kyufuSum, sum: jugyo + nyugaku + kyufuSum },
    lost: Array.isArray(input.tashi) ? firstLostHalf(timeline) : null,
    assetOver: input.asset !== 'under5000man',
    margin: input.asset === 'under5000man' ? marginToNext(input.total) : null,
  };
}

/** 半期の表記（「2029年10月〜2030年3月」） */
export function halfLabel(h: Pick<HalfYear, 'schoolYear' | 'half'>): string {
  return h.half === 'first' ? `${h.schoolYear}年4月〜9月` : `${h.schoolYear}年10月〜${h.schoolYear + 1}年3月`;
}

/** 入学年度の既定：今日が 4 月以降なら翌年度、1〜3 月なら今年 4 月 */
export function defaultEnrollYear(today: Date): number {
  const y = today.getFullYear();
  return today.getMonth() + 1 >= 4 ? y + 1 : y;
}
