/**
 * 消費カロリー 計算機（運動・家事・通勤）の計算。
 *
 * 仕様: docs/features/shohi-calorie-mets.md
 *
 * 式は改訂第2版『身体活動のメッツ(METs)表』の前書き（産業技術総合研究所 中江悟司）のとおり：
 *   消費カロリー（kcal）＝ メッツ値 × 体重（kg）× 活動実施時間（時間）
 *   例：3 METs × 50 kg × 0.5 時間 ＝ 75 kcal
 *
 * - **「× 1.05」は掛けない。** 「メッツ・時 × 体重 × 1.05」は運動指針2006 系の簡易式で、約 5% 大きく出る
 * - 正味（安静時の分を引いた、その活動で増えた分）は（METs − 1）× 体重 × 時間
 * - 合計は**行ごとに丸めず足してから**1 kcal 単位で四捨五入する
 * - 週のメッツ・時は「この1日を毎日続けた場合」（1日分 × 7）。3 METs 以上の行だけを数える
 *
 * 純関数のみ（DOM / React に依存しない）。
 */
import { findActivity, type MetsActivity, type MetsCategory } from './mets-table';

/** 体重の範囲（kg） */
export const WEIGHT_MIN = 20;
export const WEIGHT_MAX = 200;
/** 1行の時間の範囲（分） */
export const MINUTES_MIN = 1;
export const MINUTES_MAX = 1440;
/** 1日の合計の上限（分） */
export const DAY_MINUTES = 1440;
/** 行の上限（URL が長くなりすぎないように） */
export const MAX_ROWS = 30;

/** ガイドの「中強度以上」の下限 */
export const MODERATE_METS = 3;

/** 1.05 を掛ける式との差の説明に使う係数（計算には使わない） */
export const OLD_FORMULA_FACTOR = 1.05;

export type AgeGroup = 'adult' | 'senior';

export const AGE_GROUP_LABELS: Record<AgeGroup, string> = {
  adult: '19〜59歳',
  senior: '60歳以上',
};

/**
 * 「健康づくりのための身体活動・運動ガイド2023」（厚生労働省）の推奨事項一覧の値（週あたりのメッツ・時）。
 *
 * 【データ更新箇所】ガイドが改定されたら差し替える（2026-12-27 に概要 PDF の推奨事項一覧と突き合わせ）
 * - 成人：3メッツ以上の身体活動を1日60分以上（＝週23メッツ・時以上）、息が弾み汗をかく程度以上の運動を週60分以上（＝週4メッツ・時以上）
 * - 高齢者：3メッツ以上の身体活動を1日40分以上（＝週15メッツ・時以上）。運動は「多要素な運動を週3日以上」で、メッツ・時の数値は無い
 */
export const GUIDE_2023: Record<AgeGroup, { activity: number; exercise: number | null; exerciseNote?: string }> = {
  adult: { activity: 23, exercise: 4 },
  senior: {
    activity: 15,
    exercise: null,
    exerciseNote: '高齢者の運動の目安はメッツ・時ではなく「有酸素運動・筋力トレーニング・バランス運動・柔軟運動など多要素な運動を週3日以上」です',
  },
};

export const GUIDE_URL = 'https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/kenkou_iryou/kenkou/undou/index.html';
export const GUIDE_SUMMARY_PDF_URL = 'https://www.mhlw.go.jp/content/001204942.pdf';

/** 消費カロリー（kcal、丸めない）＝ METs × 体重 × 時間 */
export function kcalOf(mets: number, weightKg: number, minutes: number): number {
  return (mets * weightKg * minutes) / 60;
}

/** 正味の消費カロリー（kcal、丸めない）＝（METs − 1）× 体重 × 時間 */
export function netKcalOf(mets: number, weightKg: number, minutes: number): number {
  return ((mets - 1) * weightKg * minutes) / 60;
}

/** メッツ・時（丸めない） */
export function metsHoursOf(mets: number, minutes: number): number {
  return (mets * minutes) / 60;
}

/** 表示の丸め（1 kcal 単位の四捨五入） */
export function roundKcal(kcal: number): number {
  return Math.round(kcal);
}

export interface RowInput {
  code: string;
  minutes: number;
}

export interface CalcInput {
  weightKg: number;
  ageGroup: AgeGroup;
  rows: RowInput[];
}

export interface RowResult {
  activity: MetsActivity;
  minutes: number;
  /** 丸めない */
  kcal: number;
  netKcal: number;
  metsHours: number;
  /** 身体活動のメッツ・時に入るか（3 METs 以上） */
  countsAsActivity: boolean;
  /** 運動のメッツ・時に入るか（kind が運動かつ 3 METs 以上） */
  countsAsExercise: boolean;
}

export type CalcResult =
  | { kind: 'error'; message: string }
  | {
      kind: 'ok';
      rows: RowResult[];
      /** 合計（足してから丸めた値） */
      totalKcal: number;
      /** 正味の合計（足してから丸めた値） */
      totalNetKcal: number;
      totalMinutes: number;
      /** 1日の身体活動のメッツ・時（3 METs 以上の行） */
      dayActivityMetsHours: number;
      /** 1日の運動のメッツ・時（運動かつ 3 METs 以上の行） */
      dayExerciseMetsHours: number;
      /** この1日を毎日続けた場合の1週間（1日分 × 7） */
      weekActivityMetsHours: number;
      weekExerciseMetsHours: number;
      guide: (typeof GUIDE_2023)[AgeGroup];
      meetsActivity: boolean;
      /** 目安に数値が無い（60歳以上の運動）ときは null */
      meetsExercise: boolean | null;
    };

export function calculate(input: CalcInput): CalcResult {
  const { weightKg, ageGroup, rows } = input;
  if (!Number.isFinite(weightKg) || weightKg < WEIGHT_MIN || weightKg > WEIGHT_MAX) {
    return { kind: 'error', message: `体重は ${WEIGHT_MIN}〜${WEIGHT_MAX} kg で入れてください` };
  }
  if (rows.length === 0) return { kind: 'error', message: '活動を1つ以上足してください' };
  if (rows.length > MAX_ROWS) return { kind: 'error', message: `活動は ${MAX_ROWS} 行までです` };

  const results: RowResult[] = [];
  for (const r of rows) {
    const activity = findActivity(r.code);
    if (!activity) return { kind: 'error', message: '活動を選んでください' };
    if (!Number.isFinite(r.minutes) || r.minutes < MINUTES_MIN || r.minutes > MINUTES_MAX) {
      return { kind: 'error', message: `時間は ${MINUTES_MIN}〜${MINUTES_MAX} 分で入れてください` };
    }
    const countsAsActivity = activity.mets >= MODERATE_METS;
    results.push({
      activity,
      minutes: r.minutes,
      kcal: kcalOf(activity.mets, weightKg, r.minutes),
      netKcal: netKcalOf(activity.mets, weightKg, r.minutes),
      metsHours: metsHoursOf(activity.mets, r.minutes),
      countsAsActivity,
      countsAsExercise: countsAsActivity && activity.kind === '運動',
    });
  }

  const totalMinutes = results.reduce((s, r) => s + r.minutes, 0);
  if (totalMinutes > DAY_MINUTES) return { kind: 'error', message: '1日の合計が24時間を超えています' };

  const sum = (f: (r: RowResult) => number) => results.reduce((s, r) => s + f(r), 0);
  const dayActivityMetsHours = sum((r) => (r.countsAsActivity ? r.metsHours : 0));
  const dayExerciseMetsHours = sum((r) => (r.countsAsExercise ? r.metsHours : 0));
  const weekActivityMetsHours = dayActivityMetsHours * 7;
  const weekExerciseMetsHours = dayExerciseMetsHours * 7;
  const guide = GUIDE_2023[ageGroup];

  return {
    kind: 'ok',
    rows: results,
    totalKcal: roundKcal(sum((r) => r.kcal)),
    totalNetKcal: roundKcal(sum((r) => r.netKcal)),
    totalMinutes,
    dayActivityMetsHours,
    dayExerciseMetsHours,
    weekActivityMetsHours,
    weekExerciseMetsHours,
    guide,
    meetsActivity: weekActivityMetsHours >= guide.activity,
    meetsExercise: guide.exercise === null ? null : weekExerciseMetsHours >= guide.exercise,
  };
}

/** メッツ・時の表示（小数1桁） */
export function formatMetsHours(v: number): string {
  return (Math.round(v * 10) / 10).toFixed(1);
}

/* ───────── URL のクエリ（共有用。localStorage には残さない） ───────── */

export interface UrlState {
  weight: string;
  ageGroup: AgeGroup;
  rows: { code: string; minutes: string; category?: MetsCategory }[];
}

/** `?w=60&a=adult&r=12020-20_05043-30` */
export function encodeQuery(s: { weight: string; ageGroup: AgeGroup; rows: { code: string; minutes: string }[] }): string {
  const q = new URLSearchParams();
  q.set('w', s.weight);
  q.set('a', s.ageGroup);
  q.set(
    'r',
    s.rows
      .filter((r) => findActivity(r.code))
      .map((r) => `${r.code}-${r.minutes}`)
      .join('_'),
  );
  return q.toString();
}

/** 壊れた値は捨てる（知らないコード・数字でない時間の行は落とす） */
export function decodeQuery(search: string): UrlState | null {
  const q = new URLSearchParams(search);
  const r = q.get('r');
  if (r === null) return null;
  const rows = r
    .split('_')
    .map((part) => part.split('-'))
    .filter(([code, min]) => findActivity(code ?? '') && /^\d{1,4}(\.\d+)?$/.test(min ?? ''))
    .slice(0, MAX_ROWS)
    .map(([code, minutes]) => ({ code, minutes, category: findActivity(code)!.category }));
  const w = q.get('w') ?? '';
  return {
    weight: /^\d{1,3}(\.\d+)?$/.test(w) ? w : '',
    ageGroup: q.get('a') === 'senior' ? 'senior' : 'adult',
    rows,
  };
}
