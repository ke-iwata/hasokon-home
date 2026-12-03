import {
  ML,
  RICE_GO_HIROSHIMA_G,
  US,
  convert,
  convertUs,
  fahrenheitToCelsius,
  formatGrams,
  isConvertError,
  riceGoGrams,
} from '@/lib/ryori-keiryo';

/**
 * 本文の例の数字。本文に値を手で書かないよう、lib の関数と定数から作る
 * （docs/features/thin-tool-content.md）。仕様: docs/features/ryori-keiryo-kansan.md
 */

function grams(...args: Parameters<typeof convert>): string {
  const r = convert(...args);
  if (isConvertError(r)) throw new Error(`本文の例が計算できない: ${r.error}`);
  return formatGrams(r.grams);
}

export const SOY_CUP = grams('soy-sauce', 1, 'cup');
export const FLOUR_CUP = grams('flour', 1, 'cup');
export const RICE_GO_G = formatGrams(riceGoGrams());
export const RICE_GO_HIROSHIMA = RICE_GO_HIROSHIMA_G;

/** バター 1 stick（4 oz）の g（表示は整数） */
export const STICK_G = formatGrams(US.stickG);

/** バター 1 stick は大さじ何杯か（重量目安表のバター大さじ 12g で割る。小数第 1 位） */
const stick = convertUs('butter', 1, 'stick');
if (isConvertError(stick)) throw new Error(stick.error);
export const FAQ_BUTTER_TBSP = (Math.round(stick.tbsp * 10) / 10).toString();

/** US cup の mL（小数第 1 位） */
export const US_CUP_ML = (Math.round(US.cupMl * 10) / 10).toString();

/** US 1 cup の水は日本の大さじ何杯か（小数第 1 位） */
export const US_CUP_WATER_TBSP = (Math.round((US.cupMl / ML.tbsp) * 10) / 10).toString();

/** 350°F の℃ */
export const OVEN_350 = String(fahrenheitToCelsius(350)?.celsius);
