/**
 * 基礎代謝・1日の必要カロリー 計算機のロジック（純関数のみ）。
 *
 * 仕様: docs/features/kiso-taisha-calorie.md
 *
 * ## 2つの方法を並べる
 *
 * 1. **食事摂取基準の方法**：基礎代謝量 ＝ 基礎代謝基準値（kcal/kg/日）× 体重（kg）。
 *    体重しか使わないので、参照体重から離れた人ほどずれる（報告書もそう注意している）
 * 2. **国立健康・栄養研究所の式**（Ganpule ほか 2007）：身長・体重・年齢・性別を使う
 *
 * 推定エネルギー必要量（EER）＝ 基礎代謝量 × 身体活動レベル（PAL）。
 *
 * ## 下限を守る
 *
 * 目標体重までの1日の目安は、摂取が基礎代謝量（2つのうち低いほう）を下回る計画なら
 * 数字を出さず、最短の期間だけ返す。目標体重が年代別の目標 BMI の下限未満なら、
 * 減量の計算をしない（表は lib/bmi.ts と共有）。
 */

import {
  bmiAtLeast,
  bmiTenths,
  minWeightTenthsForBmi,
  targetBandFor,
  toTenths,
  type Sex,
  type TargetBand,
} from './bmi';

export type { Sex } from './bmi';

// ─────────────────────────────────────────────
// 【データ更新箇所】（食事摂取基準は5年ごとに改定。次は 2030年版の予定）
// ─────────────────────────────────────────────

/** 一次情報を最後に突き合わせた日 */
export const DATA_CHECKED_AT = '2026-12-08';

/** 入力の範囲 */
export const AGE_MIN = 18;
export const AGE_MAX = 100;
export const HEIGHT_MIN_CM = 120;
export const HEIGHT_MAX_CM = 220;
export const WEIGHT_MIN_KG = 25;
export const WEIGHT_MAX_KG = 200;
export const WEEKS_MAX = 260;

/** 成人の年齢区分（食事摂取基準 2025年版） */
export type AgeGroup = '18-29' | '30-49' | '50-64' | '65-74' | '75+';

export const AGE_GROUPS: { id: AgeGroup; label: string; minAge: number; maxAge: number }[] = [
  { id: '18-29', label: '18〜29歳', minAge: 18, maxAge: 29 },
  { id: '30-49', label: '30〜49歳', minAge: 30, maxAge: 49 },
  { id: '50-64', label: '50〜64歳', minAge: 50, maxAge: 64 },
  { id: '65-74', label: '65〜74歳', minAge: 65, maxAge: 74 },
  { id: '75+', label: '75歳以上', minAge: 75, maxAge: AGE_MAX },
];

/**
 * 基礎代謝基準値と参照体位（成人）。
 *
 * 出典：厚生労働省「日本人の食事摂取基準（2025年版）」策定検討会報告書
 * - 基礎代謝基準値（体重1kg当たりの基礎代謝量基準値）と参照体重：「エネルギー」の章
 *   （https://www.mhlw.go.jp/content/10904750/001316461.pdf）表3「参照体重における基礎代謝量」
 *   （報告書 p.66。正誤表（2025-03-25）で見出しの語が直ったが数値は同じ）
 * - 参照身長：「総論」（https://www.mhlw.go.jp/content/10904750/001316460.pdf）表3「参照体位」
 * 2026-12-08 に PDF 本体から写した。写し間違いは tests/kiso-taisha.test.ts が
 * 参考表2 との突き合わせで落とす。
 */
export const BMR_STANDARDS: Record<
  Sex,
  Record<AgeGroup, { perKg: number; refWeightKg: number; refHeightCm: number }>
> = {
  male: {
    '18-29': { perKg: 23.7, refWeightKg: 63.0, refHeightCm: 172.0 },
    '30-49': { perKg: 22.5, refWeightKg: 70.0, refHeightCm: 171.8 },
    '50-64': { perKg: 21.8, refWeightKg: 69.1, refHeightCm: 169.7 },
    '65-74': { perKg: 21.6, refWeightKg: 64.4, refHeightCm: 165.3 },
    '75+': { perKg: 21.5, refWeightKg: 61.0, refHeightCm: 162.0 },
  },
  female: {
    '18-29': { perKg: 22.1, refWeightKg: 51.0, refHeightCm: 158.0 },
    '30-49': { perKg: 21.9, refWeightKg: 53.3, refHeightCm: 158.5 },
    '50-64': { perKg: 20.7, refWeightKg: 54.0, refHeightCm: 156.4 },
    '65-74': { perKg: 20.7, refWeightKg: 52.6, refHeightCm: 152.2 },
    '75+': { perKg: 20.7, refWeightKg: 49.3, refHeightCm: 148.3 },
  },
};

export type PalLevel = 'low' | 'normal' | 'high';

export const PAL_LEVELS: PalLevel[] = ['low', 'normal', 'high'];

export const PAL_LABELS: Record<PalLevel, string> = {
  low: '低い',
  normal: 'ふつう',
  high: '高い',
};

/**
 * 身体活動レベル（成人）。
 *
 * 出典：同報告書「エネルギー」の章 表4「年齢階級別に見た身体活動レベルの群分け（男女共通）」。
 * **2025年版で 65〜74歳が 1.50／1.70／1.90、75歳以上が 1.40／1.70 に見直された**
 * （2020年版は 1.45／1.70／1.95、1.40／1.65）。75歳以上は「高い」を設けていない。
 */
export const PAL_VALUES: Record<AgeGroup, Record<PalLevel, number | null>> = {
  '18-29': { low: 1.5, normal: 1.75, high: 2.0 },
  '30-49': { low: 1.5, normal: 1.75, high: 2.0 },
  '50-64': { low: 1.5, normal: 1.75, high: 2.0 },
  '65-74': { low: 1.5, normal: 1.7, high: 1.9 },
  '75+': { low: 1.4, normal: 1.7, high: null },
};

/**
 * 身体活動レベルの選び方の説明。
 * 成人は報告書 表5「身体活動レベル別に見た活動内容」に沿った生活の例、
 * 75歳以上は参考表2 の脚注2 の言い方に合わせる（成人向けの説明は出さない）。
 */
export const PAL_DESCRIPTIONS: Record<'adult' | 'elderly75', Partial<Record<PalLevel, string>>> = {
  adult: {
    low: '生活の大部分が座位で、静的な活動が中心',
    normal: '座位中心の仕事だが、通勤・買い物・家事・軽いスポーツなどを含む',
    high: '移動や立位の多い仕事、または余暇に活発な運動習慣がある',
  },
  elderly75: {
    low: '自宅にいてほとんど外出しない（高齢者施設で自立に近い状態で過ごしている場合も）',
    normal: '自立している',
  },
};

/**
 * 参考表2「推定エネルギー必要量（kcal/日）」。
 *
 * 出典：厚生労働省「日本人の食事摂取基準（2025年版）」策定のポイント
 * （https://www.mhlw.go.jp/content/10904750/001734207.pdf）p.44（報告書 p.78 の参考表2）。
 * 「平均的な体格（参照体位）の人なら」の値として並べる。null は設定なし。
 */
export const EER_TABLE: Record<Sex, Record<AgeGroup, Record<PalLevel, number | null>>> = {
  male: {
    '18-29': { low: 2250, normal: 2600, high: 3000 },
    '30-49': { low: 2350, normal: 2750, high: 3150 },
    '50-64': { low: 2250, normal: 2650, high: 3000 },
    '65-74': { low: 2100, normal: 2350, high: 2650 },
    '75+': { low: 1850, normal: 2250, high: null },
  },
  female: {
    '18-29': { low: 1700, normal: 1950, high: 2250 },
    '30-49': { low: 1750, normal: 2050, high: 2350 },
    '50-64': { low: 1700, normal: 1950, high: 2250 },
    '65-74': { low: 1650, normal: 1850, high: 2050 },
    '75+': { low: 1450, normal: 1750, high: null },
  },
};

/**
 * 参考表2 の小児（1〜17歳）の行。**計算はせず、本文に表として出すだけ**（仕様「入力」2）。
 * 乳児（0〜11か月）は載せない。
 */
export const CHILD_EER_TABLE: {
  label: string;
  male: Record<PalLevel, number | null>;
  female: Record<PalLevel, number | null>;
}[] = [
  { label: '1〜2歳', male: { low: null, normal: 950, high: null }, female: { low: null, normal: 900, high: null } },
  { label: '3〜5歳', male: { low: null, normal: 1300, high: null }, female: { low: null, normal: 1250, high: null } },
  { label: '6〜7歳', male: { low: 1350, normal: 1550, high: 1750 }, female: { low: 1250, normal: 1450, high: 1650 } },
  { label: '8〜9歳', male: { low: 1600, normal: 1850, high: 2100 }, female: { low: 1500, normal: 1700, high: 1900 } },
  { label: '10〜11歳', male: { low: 1950, normal: 2250, high: 2500 }, female: { low: 1850, normal: 2100, high: 2350 } },
  { label: '12〜14歳', male: { low: 2300, normal: 2600, high: 2900 }, female: { low: 2150, normal: 2400, high: 2700 } },
  { label: '15〜17歳', male: { low: 2500, normal: 2850, high: 3150 }, female: { low: 2050, normal: 2300, high: 2550 } },
];

/** 妊婦・授乳婦の付加量（kcal/日。参考表2） */
export type Maternity = 'none' | 'early' | 'mid' | 'late' | 'lactating';

export const MATERNITY_ADDITION: Record<Maternity, number> = {
  none: 0,
  early: 50,
  mid: 250,
  late: 450,
  lactating: 350,
};

export const MATERNITY_LABELS: Record<Maternity, string> = {
  none: 'なし',
  early: '妊娠初期（〜13週6日）',
  mid: '妊娠中期（14週0日〜27週6日）',
  late: '妊娠後期（28週0日〜）',
  lactating: '授乳中',
};

/**
 * 国立健康・栄養研究所の式（Ganpule AA, Tanaka S, Ishikawa-Takata K, Tabata I.
 * Interindividual variability in sleeping metabolic rate in Japanese subjects.
 * Eur J Clin Nutr 2007;61:1256-1261. doi:10.1038/sj.ejcn.1602645）。
 *
 * 基礎代謝量（kcal/日）＝ (0.1238 ＋ 0.0481×体重 ＋ 0.0234×身長 − 0.0138×年齢 − 0.5473×性別) × 1000 ÷ 4.186
 * 性別：男性 1／女性 2。
 *
 * 係数は食事摂取基準（2025年版）「エネルギー」の章 表2（報告書 p.65。この論文を文献66として引く）の
 * まとめた形（男性 −0.4235／女性 −0.9708）と突き合わせた。論文の本文は購読制で開けていない。
 * 表2 の注では、妥当性が確かめられた年齢は 18〜79 歳。
 */
export const NIHN = {
  intercept: 0.1238,
  weight: 0.0481,
  height: 0.0234,
  age: 0.0138,
  sex: 0.5473,
  /** MJ → kcal（式どおり 4.186。食事摂取基準本文の 4.184 とは別） */
  kcalPerMj: 1000 / 4.186,
  validAgeMax: 79,
} as const;

/** 体脂肪 1kg ≒ 7,000 kcal（減量の目安。体は減量とともに消費が落ちるので目安にとどまる） */
export const KCAL_PER_KG_FAT = 7000;

/** 2つの基礎代謝量の差がこれを超えたら理由の1行を出す（低いほうに対する割合） */
export const DIFF_NOTE_RATIO = 0.1;

/** 減量の欄で「フレイル」の注意を出す年齢 */
export const FRAILTY_NOTE_AGE = 65;

// ─────────────────────────────────────────────
// 計算
// ─────────────────────────────────────────────

export function ageGroupFor(age: number): AgeGroup | null {
  return AGE_GROUPS.find((g) => age >= g.minAge && age <= g.maxAge)?.id ?? null;
}

/** その年代で選べる身体活動レベル（75歳以上は「高い」が無い） */
export function availablePalLevels(group: AgeGroup): PalLevel[] {
  return PAL_LEVELS.filter((l) => PAL_VALUES[group][l] !== null);
}

/** 食事摂取基準の方法：基礎代謝基準値 × 体重 */
export function dietaryBmr(sex: Sex, group: AgeGroup, weightKg: number): number {
  return BMR_STANDARDS[sex][group].perKg * weightKg;
}

/** 国立健康・栄養研究所の式（原式。性別 男性1／女性2） */
export function nihnBmr(sex: Sex, age: number, heightCm: number, weightKg: number): number {
  const sexCode = sex === 'male' ? 1 : 2;
  return (
    (NIHN.intercept +
      NIHN.weight * weightKg +
      NIHN.height * heightCm -
      NIHN.age * age -
      NIHN.sex * sexCode) *
    NIHN.kcalPerMj
  );
}

/** 50 kcal 単位に四捨五入（参考表2 の丸め） */
export function round50(kcal: number): number {
  return Math.floor(kcal / 50 + 0.5) * 50;
}

/** 10 kcal 単位に四捨五入（表示用） */
export function round10(kcal: number): number {
  return Math.floor(kcal / 10 + 0.5) * 10;
}

/**
 * 参照体位の人の推定エネルギー必要量を、写した基準値・参照体重・PAL から組み立てる。
 * 参考表2 と 50 kcal 丸めで一致することをテストで確かめる（写し間違いの検出）。
 */
export function referenceEer(sex: Sex, group: AgeGroup, level: PalLevel): number | null {
  const pal = PAL_VALUES[group][level];
  if (pal === null) return null;
  const s = BMR_STANDARDS[sex][group];
  return round50(s.perKg * s.refWeightKg * pal);
}

export interface KisoInput {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  pal: PalLevel;
  /** 女性のみ。男性で渡されても無視する */
  maternity?: Maternity;
  /** 目標体重（任意） */
  targetWeightKg?: number | null;
  /** 期間（週・任意） */
  weeks?: number | null;
}

export interface EerRow {
  level: PalLevel;
  pal: number;
  /** 食事摂取基準の方法の基礎代謝 × PAL（付加量込み） */
  dietary: number;
  /** 研究所の式の基礎代謝 × PAL（付加量込み） */
  nihn: number;
  /** 参考表2（付加量込み） */
  reference: number;
}

/** 目標体重を入れたときの結果 */
export type PlanResult =
  /** 目標体重が年代別の目標 BMI の下限を下回る。減量の計算はしない */
  | {
      kind: 'belowTargetBmi';
      band: TargetBand;
      targetBmiTenths: number;
      /** 目標 BMI の下限ちょうどになる体重×10（切り上げ） */
      minWeightTenths: number;
    }
  /** 目標が今の体重以上。減らす計算は無い */
  | { kind: 'notLoss'; band: TargetBand; targetBmiTenths: number }
  /** 期間を入れていない：最短期間だけ示す */
  | {
      kind: 'noPeriod';
      band: TargetBand;
      targetBmiTenths: number;
      lossKg: number;
      totalKcal: number;
      minWeeks: number;
      frailtyNote: boolean;
    }
  /** 期間が短すぎ、摂取が基礎代謝を下回る：数字を出さず最短期間を示す */
  | {
      kind: 'tooFast';
      band: TargetBand;
      targetBmiTenths: number;
      lossKg: number;
      totalKcal: number;
      minWeeks: number;
      frailtyNote: boolean;
    }
  /** 1日の目安を出せる */
  | {
      kind: 'ok';
      band: TargetBand;
      targetBmiTenths: number;
      lossKg: number;
      totalKcal: number;
      weeks: number;
      /** 1日あたり減らす kcal */
      dailyDeficit: number;
      /** 1日の摂取の目安（低いほうの EER − 減らす分） */
      dailyIntake: number;
      /** 下限（2つの基礎代謝のうち低いほう） */
      floor: number;
      minWeeks: number;
      frailtyNote: boolean;
    };

export type KisoResult =
  | { kind: 'invalid' }
  | { kind: 'minor'; age: number }
  | {
      kind: 'ok';
      group: AgeGroup;
      groupLabel: string;
      pal: PalLevel;
      palValue: number;
      bmr: { dietary: number; nihn: number };
      /** 2つの差（低いほうに対する割合） */
      diffRatio: number;
      /** 差が 10% を超えたか */
      diffNote: boolean;
      /** 研究所の式の妥当性が確かめられた年齢（79歳）を超えている */
      nihnAgeNote: boolean;
      /** 選んだ PAL の EER */
      eer: EerRow;
      /** 選べる PAL ぜんぶの EER（選んだものを含む） */
      eerRows: EerRow[];
      maternity: Maternity;
      maternityAddition: number;
      bmiTenths: number;
      /** 妊娠・授乳中は null（減量の欄を出さない） */
      plan: PlanResult | null;
    };

export const MINOR_MESSAGE =
  '18歳未満は計算しません。成長期は体重を減らす計算をしないでください。食事の量が気になるときは、学校（養護教諭・栄養教諭）や小児科に相談してください。';

export function isValidAge(age: number): boolean {
  return Number.isInteger(age) && age >= 0 && age <= AGE_MAX;
}
export function isValidHeight(cm: number): boolean {
  return Number.isFinite(cm) && cm >= HEIGHT_MIN_CM && cm <= HEIGHT_MAX_CM;
}
export function isValidWeight(kg: number): boolean {
  return Number.isFinite(kg) && kg >= WEIGHT_MIN_KG && kg <= WEIGHT_MAX_KG;
}
export function isValidWeeks(w: number): boolean {
  return Number.isInteger(w) && w >= 1 && w <= WEEKS_MAX;
}

/**
 * 減量で1日に減らしてよい最大の kcal。
 * 摂取 ＝ EER − 減らす分 が基礎代謝を下回らない範囲＝ 低いほうの基礎代謝 × (PAL − 1)。
 * EER も「低いほうの基礎代謝 × PAL」を使う（高いほうで見積もると摂取を多く見積もり、
 * 実際には基礎代謝を割りやすくなるため、控えめな側に倒す）。
 */
export function maxDailyDeficit(floorBmr: number, pal: number): number {
  return floorBmr * (pal - 1);
}

/** 総 kcal を1日の上限で割った最短の週数（切り上げ） */
export function minWeeksFor(totalKcal: number, maxDeficit: number): number {
  if (maxDeficit <= 0) return Infinity;
  return Math.ceil(totalKcal / maxDeficit / 7);
}

export function calcKiso(input: KisoInput): KisoResult {
  const { sex, age, heightCm, weightKg } = input;
  if (!isValidAge(age)) return { kind: 'invalid' };
  if (age < AGE_MIN) return { kind: 'minor', age };
  if (!isValidHeight(heightCm) || !isValidWeight(weightKg)) return { kind: 'invalid' };
  const group = ageGroupFor(age);
  if (!group) return { kind: 'invalid' };

  // 75歳以上で「高い」は選べない。渡されたら「ふつう」に寄せる
  const levels = availablePalLevels(group);
  const pal = levels.includes(input.pal) ? input.pal : 'normal';
  const palValue = PAL_VALUES[group][pal] as number;

  const maternity: Maternity = sex === 'female' ? (input.maternity ?? 'none') : 'none';
  const add = MATERNITY_ADDITION[maternity];

  const dietary = dietaryBmr(sex, group, weightKg);
  const nihn = nihnBmr(sex, age, heightCm, weightKg);
  const floor = Math.min(dietary, nihn);
  const diffRatio = Math.abs(dietary - nihn) / floor;

  const row = (level: PalLevel): EerRow => {
    const p = PAL_VALUES[group][level] as number;
    return {
      level,
      pal: p,
      dietary: dietary * p + add,
      nihn: nihn * p + add,
      reference: (EER_TABLE[sex][group][level] as number) + add,
    };
  };
  const eerRows = levels.map(row);
  const eer = row(pal);

  const h10 = toTenths(heightCm);
  const w10 = toTenths(weightKg);

  let plan: PlanResult | null = null;
  const t = input.targetWeightKg;
  if (maternity === 'none' && t !== null && t !== undefined && isValidWeight(t)) {
    const band = targetBandFor(age) as TargetBand;
    const t10 = toTenths(t);
    const targetBmiTenths = bmiTenths(h10, t10);
    const frailtyNote = age >= FRAILTY_NOTE_AGE;
    if (!bmiAtLeast(h10, t10, band.lowerTenths)) {
      plan = {
        kind: 'belowTargetBmi',
        band,
        targetBmiTenths,
        minWeightTenths: minWeightTenthsForBmi(h10, band.lowerTenths),
      };
    } else if (t10 >= w10) {
      plan = { kind: 'notLoss', band, targetBmiTenths };
    } else {
      const lossKg = (w10 - t10) / 10;
      const totalKcal = ((w10 - t10) * KCAL_PER_KG_FAT) / 10;
      const maxDeficit = maxDailyDeficit(floor, palValue);
      const minWeeks = minWeeksFor(totalKcal, maxDeficit);
      const weeks = input.weeks;
      const common = { band, targetBmiTenths, lossKg, totalKcal, minWeeks, frailtyNote };
      if (weeks === null || weeks === undefined || !isValidWeeks(weeks)) {
        plan = { kind: 'noPeriod', ...common };
      } else {
        const dailyDeficit = totalKcal / (weeks * 7);
        const dailyIntake = floor * palValue - dailyDeficit;
        if (dailyIntake < floor) {
          plan = { kind: 'tooFast', ...common };
        } else {
          plan = { kind: 'ok', ...common, weeks, dailyDeficit, dailyIntake, floor };
        }
      }
    }
  }

  return {
    kind: 'ok',
    group,
    groupLabel: AGE_GROUPS.find((g) => g.id === group)!.label,
    pal,
    palValue,
    bmr: { dietary, nihn },
    diffRatio,
    diffNote: diffRatio > DIFF_NOTE_RATIO,
    nihnAgeNote: age > NIHN.validAgeMax,
    eer,
    eerRows,
    maternity,
    maternityAddition: add,
    bmiTenths: bmiTenths(h10, w10),
    plan,
  };
}

/** 'kcal' の3桁区切り（整数に四捨五入） */
export function formatKcal(kcal: number): string {
  return Math.round(kcal).toLocaleString('ja-JP');
}
