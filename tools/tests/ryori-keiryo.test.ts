import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ERROR_AMOUNT,
  ERROR_TOO_LARGE,
  FOODS,
  ML,
  PRIMARY_SOURCE,
  QUICK_FOOD_IDS,
  US,
  US_LEGAL_CUP_ML,
  combineAmount,
  convert,
  convertUs,
  fahrenheitToCelsius,
  findFood,
  formatGrams,
  formatOven,
  formatQuarter,
  isConvertError,
  parseAmountText,
  quickTable,
  riceGoGrams,
  roundQuarter,
  searchFoods,
  servingsFactor,
  spoonForms,
  toggleFraction,
  unitAfterFoodChange,
  unitsFor,
  type ConvertError,
  type ConvertResult,
} from '@/lib/ryori-keiryo';
import { robotsFor, tools } from '@/lib/registry';

/** 仕様: docs/features/ryori-keiryo-kansan.md の「確かめること」 */

function ok(r: ConvertResult | ConvertError): ConvertResult {
  if (isConvertError(r)) throw new Error(r.error);
  return r;
}

describe('出典の値どおりの 1 杯', () => {
  it('大さじ 1 の水 = 15g', () => {
    expect(ok(convert('water', 1, 'tbsp')).grams).toBe(15);
  });
  it('小さじ 1 の上白糖 = 3g', () => {
    expect(ok(convert('sugar', 1, 'tsp')).grams).toBe(3);
  });
  it('カップ 1 の小麦粉 = 110g', () => {
    expect(ok(convert('flour', 1, 'cup')).grams).toBeCloseTo(110, 9);
  });
  it('カップ 1 のしょうゆ = 236g（240g・230g ではない）', () => {
    expect(ok(convert('soy-sauce', 1, 'cup')).grams).toBeCloseTo(236, 9);
  });
  it('大さじ＝小さじ×3 にならない品目は、それぞれの出典の値を使う（きな粉 2g/5g）', () => {
    expect(ok(convert('kinako', 1, 'tsp')).grams).toBeCloseTo(2, 9);
    expect(ok(convert('kinako', 1, 'tbsp')).grams).toBeCloseTo(5, 9);
  });
  it('任意の量はいちばん近い出典の値から比例で出す（大さじ 2 の砂糖＝大さじの値×2）', () => {
    expect(ok(convert('sugar', 2, 'tbsp')).grams).toBeCloseTo(18, 9);
    expect(ok(convert('sugar', 2.5, 'tbsp')).grams).toBeCloseTo(22.5, 9);
  });
  it('かさの単位どうしは食材に関係しない（大さじ 1 ＝ 小さじ 3 ＝ 15mL）', () => {
    const r = ok(convert('honey', 1, 'tbsp'));
    expect(r.ml).toBe(15);
    expect(r.tsp).toBe(3);
    expect(r.cup).toBeCloseTo(15 / 200, 12);
  });
});

describe('g から大さじ・小さじへ', () => {
  it('しょうゆ 50g = 量れる形で大さじ 2 と 小さじ 2 と 1/4', () => {
    const r = ok(convert('soy-sauce', 50, 'g'));
    expect(r.ml).toBeCloseTo(41.667, 3);
    expect(r.spoons.measurable).toBe('大さじ 2 と 小さじ 2 と 1/4');
    expect(r.reference.unit).toBe('tbsp');
  });
  it('液体以外の mL ⇔ g は食材の目安量を使う（水と同じ扱いにしない）', () => {
    expect(ok(convert('flour', 100, 'g')).ml).not.toBeCloseTo(100, 0);
    expect(ok(convert('flour', 200, 'ml')).grams).toBeCloseTo(110, 9);
  });
});

describe('レシピ表記と量れる形', () => {
  it('大さじ 1.5 → 「大さじ 1 と 1/2」／「大さじ 1 と 小さじ 1 と 1/2」', () => {
    const s = spoonForms(1.5 * 15);
    expect(s.recipe).toBe('大さじ 1 と 1/2');
    expect(s.measurable).toBe('大さじ 1 と 小さじ 1 と 1/2');
  });
  it('大さじ 0.5 → 「大さじ 1/2」／「小さじ 1 と 1/2」', () => {
    const s = spoonForms(0.5 * 15);
    expect(s.recipe).toBe('大さじ 1/2');
    expect(s.measurable).toBe('小さじ 1 と 1/2');
  });
  it('大さじ 1/2 未満のレシピ表記は小さじ（小さじ 1）', () => {
    expect(spoonForms(5).recipe).toBe('小さじ 1');
  });
  it('小さじ 3 にくり上がったら大さじ 1 にする', () => {
    expect(spoonForms(14.9).measurable).toBe('大さじ 1');
  });
  it('小さじ 1/4 未満は「少々（小さじ 1/4 未満）」で、g を併記する', () => {
    const s = spoonForms(0.1 * 5);
    expect(s.measurable).toBe('少々（小さじ 1/4 未満）');
    expect(s.roughlyRounded).toBe(true);
    const r = ok(convert('salt', 0.1, 'tsp'));
    expect(r.spoons.roughlyRounded).toBe(true);
    expect(formatGrams(r.grams)).toBe('0.6');
  });
  it('丸めの誤差が小さいときは併記しない', () => {
    expect(spoonForms(15).roughlyRounded).toBe(false);
  });
  it('formatQuarter', () => {
    expect(formatQuarter(0.25)).toBe('1/4');
    expect(formatQuarter(2.75)).toBe('2 と 3/4');
    expect(formatQuarter(3)).toBe('3');
  });
});

describe('量の入力', () => {
  it('整数＋分数ボタン：2 と 1/2 → 2.5、0 と 1/3 → 0.333…', () => {
    expect(combineAmount('2', '1/2')).toBe(2.5);
    expect(combineAmount('0', '1/3')).toBeCloseTo(1 / 3, 12);
    expect(combineAmount('', '1/3')).toBeCloseTo(1 / 3, 12);
    expect(combineAmount('3', 'none')).toBe(3);
  });
  it('整数の欄に 0・数字以外・空欄（分数なし）は null', () => {
    expect(combineAmount('0', 'none')).toBeNull();
    expect(combineAmount('', 'none')).toBeNull();
    expect(combineAmount('a', '1/2')).toBeNull();
    expect(combineAmount('-1', 'none')).toBeNull();
  });
  it('全角数字も受ける', () => {
    expect(combineAmount('２', '1/4')).toBe(2.25);
  });
  it('分数ボタンの 2 度押しで「なし」に戻る', () => {
    expect(toggleFraction('none', '1/2')).toBe('1/2');
    expect(toggleFraction('1/2', '1/2')).toBe('none');
    expect(toggleFraction('1/2', '1/4')).toBe('1/4');
  });
  it('テキスト欄の 1 1/2・1/2・2.5 の解析', () => {
    expect(parseAmountText('1 1/2')).toBe(1.5);
    expect(parseAmountText('1と1/2')).toBe(1.5);
    expect(parseAmountText('1/2')).toBe(0.5);
    expect(parseAmountText('2.5')).toBe(2.5);
    expect(parseAmountText('１／２')).toBe(0.5);
  });
  it('1/0・-1・空欄・0・文字は拒否', () => {
    for (const s of ['1/0', '1 1/0', '-1', '', '  ', '0', 'abc', '1..2']) {
      expect(parseAmountText(s), s).toBeNull();
    }
  });
  it('量が無い・0 は「量を入れてください」', () => {
    expect(convert('water', null, 'tbsp')).toEqual({ error: ERROR_AMOUNT });
    expect(convert('water', 0, 'tbsp')).toEqual({ error: ERROR_AMOUNT });
    expect(convert('water', -1, 'tbsp')).toEqual({ error: ERROR_AMOUNT });
  });
  it('上限は 10kg', () => {
    expect(isConvertError(convert('water', 10000, 'g'))).toBe(false);
    expect(convert('water', 10001, 'g')).toEqual({ error: ERROR_TOO_LARGE });
    expect(convert('water', 51, 'cup')).toEqual({ error: ERROR_TOO_LARGE });
  });
});

describe('「合」は米だけ', () => {
  it('米を選んだときだけ単位に出る', () => {
    expect(unitsFor(findFood('rice')!)).toContain('go');
    expect(unitsFor(findFood('brown-rice')!)).toContain('go');
    expect(unitsFor(findFood('germ-rice')!)).toContain('go');
    expect(unitsFor(findFood('water')!)).not.toContain('go');
    expect(unitsFor(findFood('sugar')!)).not.toContain('go');
  });
  it('米から水に切り替えると単位がカップに戻る', () => {
    expect(unitAfterFoodChange('go', findFood('water')!)).toBe('cup');
    expect(unitAfterFoodChange('tbsp', findFood('water')!)).toBe('tbsp');
  });
  it('米以外で「合」を渡しても換算しない', () => {
    expect(isConvertError(convert('water', 1, 'go'))).toBe(true);
  });
  it('1 合 = 160g × 180/200 = 144g を「目安（換算）」として出す', () => {
    const r = ok(convert('rice', 1, 'go'));
    expect(r.grams).toBeCloseTo(144, 9);
    expect(r.gramsDerived).toBe(true);
    expect(riceGoGrams()).toBeCloseTo(144, 9);
    expect(r.go).toBeCloseTo(1, 12);
  });
  it('出典に無い単位（精白米の小さじ）は容量の比で出して「目安（換算）」', () => {
    const r = ok(convert('rice', 1, 'tsp'));
    expect(r.grams).toBeCloseTo(13 / 3, 9);
    expect(r.gramsDerived).toBe(true);
    expect(ok(convert('rice', 1, 'tbsp')).gramsDerived).toBe(false);
  });
});

describe('カップの値が出典に無い食材', () => {
  it('カップを単位に出さず、結果のカップは null', () => {
    const kinako = findFood('kinako')!;
    expect(unitsFor(kinako)).not.toContain('cup');
    expect(unitAfterFoodChange('cup', kinako)).toBe('tbsp');
    expect(ok(convert('kinako', 3, 'tbsp')).cup).toBeNull();
  });
});

describe('人数の変換', () => {
  it('4 人分の大さじ 1.5 → 3 人分は大さじ 1.125（＝大さじ 1 と小さじ 0.375）', () => {
    const f = servingsFactor(4, 3)!;
    const r = ok(convert('soy-sauce', 1.5, 'tbsp', f));
    expect(r.tbsp).toBeCloseTo(1.125, 12);
  });
  it('小さじ 0.375 は 1/4 と 1/2 のちょうど中間 → 大きいほう（1/2）へ丸める', () => {
    expect(roundQuarter(0.375)).toBe(0.5);
    expect(roundQuarter(0.125)).toBe(0.25);
    expect(spoonForms(1.125 * 15).measurable).toBe('大さじ 1 と 小さじ 1/2');
  });
  it('人数は 1〜20 の整数', () => {
    expect(servingsFactor(2, 4)).toBe(2);
    expect(servingsFactor(0, 4)).toBeNull();
    expect(servingsFactor(4, 21)).toBeNull();
    expect(servingsFactor(1.5, 2)).toBeNull();
  });
  it('倍率を直接入れてもよい（0.5 倍・1.5 倍）', () => {
    expect(ok(convert('water', 2, 'tbsp', 0.5)).grams).toBe(15);
    expect(ok(convert('water', 2, 'tbsp', 1.5)).grams).toBe(45);
  });
});

describe('海外レシピ', () => {
  it('US cup は 236.5882365mL を正とする（240 ではない）', () => {
    expect(US.cupMl).toBe(236.5882365);
    expect(US_LEGAL_CUP_ML).toBe(240);
    const r = ok(convertUs('water', 1, 'cup'));
    expect(r.ml).toBeCloseTo(236.6, 1);
    expect(r.ml).not.toBe(240);
  });
  it('US tbsp・tsp・fl oz は cup から導ける', () => {
    expect(US.tbspMl * 16).toBeCloseTo(US.cupMl, 9);
    expect(US.tspMl * 3).toBeCloseTo(US.tbspMl, 9);
    expect(US.flOzMl * 8).toBeCloseTo(US.cupMl, 9);
  });
  it('1 stick のバター = 113.4g（表示 113g）。食材を選び間違えてもバターで出す', () => {
    const r = ok(convertUs('water', 1, 'stick'));
    expect(r.food.id).toBe('butter');
    expect(r.grams).toBeCloseTo(113.4, 1);
    expect(formatGrams(r.grams)).toBe('113');
  });
  it('oz・lb は重さ', () => {
    expect(ok(convertUs('flour', 1, 'lb')).grams).toBeCloseTo(453.59237, 9);
    expect(ok(convertUs('flour', 1, 'oz')).grams).toBeCloseTo(28.349523125, 9);
  });
  it('350°F = 176.7℃（オーブンの目安 約 175〜180℃）', () => {
    const c = fahrenheitToCelsius(350)!;
    expect(c.celsius).toBe(176.7);
    expect(formatOven(c)).toBe('約 175〜180℃');
    expect(fahrenheitToCelsius(212)!.celsius).toBe(100);
    expect(formatOven(fahrenheitToCelsius(212)!)).toBe('約 100℃');
    expect(fahrenheitToCelsius(Number.NaN)).toBeNull();
  });
});

/**
 * 重量目安表（2013年改訂版）の値。仕様書の表と、PDF の本文（2026-12-03 に確認）から写した。
 * [小さじ, 大さじ, カップ]（出典に無いものは null）
 */
const PRIMARY_VALUES: Record<string, [string, number | null, number | null, number | null]> = {
  water: ['－', 5, 15, 200],
  sake: ['－', 5, 15, 200],
  vinegar: ['－', 5, 15, 200],
  'soy-sauce': ['17007', 6, 18, 236],
  mirin: ['16025', 6, 18, 230],
  miso: ['－', 6, 18, 230],
  salt: ['17012', 6, 18, 240],
  'refined-salt': ['17014', 6, 18, 180],
  'coarse-salt': ['17013', 5, 15, 180],
  sugar: ['03003', 3, 9, 130],
  'granulated-sugar': ['03005', 4, 12, 180],
  flour: ['01015', 3, 9, 110],
  katakuriko: ['02034', 3, 9, 130],
  oil: ['－', 4, 12, 180],
  butter: ['14017', 4, 12, 180],
  honey: ['03022', 7, 21, 280],
  mayonnaise: ['－', 4, 12, 190],
  ketchup: ['17036', 5, 15, 230],
  'baking-powder': ['17084', 4, 12, 150],
  milk: ['13003', 5, 15, 206],
  rice: ['01083', null, 13, 160],
  'brown-rice': ['01080', null, 13, 150],
  'germ-rice': ['01084', null, 13, 165],
  cornstarch: ['02035', 2, 6, 100],
  joshinko: ['01114', 3, 9, 130],
  worcester: ['17001', 6, 17, 240],
  chuno: ['17002', 6, 17, 240],
  cream: ['－', 5, 15, 210],
  'skim-milk': ['13010', 2, 6, 90],
  parmesan: ['13038', null, null, 90],
  sesame: ['05018', 3, 9, 130],
  kinako: ['04029', 2, 5, null],
  'peanut-butter': ['05037', 6, 17, null],
  panko: ['01079', 1, 3, 40],
  gelatin: ['11198', 3, 9, 130],
  cocoa: ['16048', 2, 6, 90],
  'lemon-juice': ['07156', 5, 15, null],
};

describe('食材の表と出典', () => {
  it('全品目に出典（資料名・版・食品番号か「－」）がある', () => {
    expect(PRIMARY_SOURCE.name).toContain('重量目安表');
    expect(PRIMARY_SOURCE.edition).toContain('2013');
    expect(PRIMARY_SOURCE.url).toMatch(/^https:\/\//);
    for (const f of FOODS) {
      expect(f.source, f.name).toBe('nibn-2013');
      expect(f.code, f.name).toMatch(/^(\d{5}|－)$/);
    }
  });
  it('値が重量目安表と一致する（表に無い品目は載せない）', () => {
    expect(FOODS.map((f) => f.id).sort()).toEqual(Object.keys(PRIMARY_VALUES).sort());
    for (const f of FOODS) {
      const [code, tsp, tbsp, cup] = PRIMARY_VALUES[f.id];
      expect(f.code, f.name).toBe(code);
      expect(f.g.tsp ?? null, `${f.name} 小さじ`).toBe(tsp);
      expect(f.g.tbsp ?? null, `${f.name} 大さじ`).toBe(tbsp);
      expect(f.g.cup ?? null, `${f.name} カップ`).toBe(cup);
    }
  });
  it('どの品目も少なくとも 1 つのかさの値を持つ', () => {
    for (const f of FOODS) expect(Object.keys(f.g).length, f.name).toBeGreaterThan(0);
  });
  it('id が重複しない・よく使う品目がすべて表にある・既定は水', () => {
    expect(new Set(FOODS.map((f) => f.id)).size).toBe(FOODS.length);
    for (const id of QUICK_FOOD_IDS) expect(findFood(id), id).toBeDefined();
    expect(QUICK_FOOD_IDS[0]).toBe('water');
  });
  it('早見表は出典の値をそのまま出す', () => {
    const row = quickTable().find((r) => r.food.id === 'soy-sauce')!;
    expect([row.tsp, row.tbsp, row.cup]).toEqual([6, 18, 236]);
  });
  it('検索はひらがな・カタカナを吸収する', () => {
    expect(searchFoods('ばたー').map((f) => f.id)).toContain('butter');
    expect(searchFoods('こむぎ').map((f) => f.id)).toEqual(['flour']);
    expect(searchFoods('さとう').map((f) => f.id)).toEqual(['sugar', 'granulated-sugar']);
    expect(searchFoods('').length).toBe(FOODS.length);
  });
  it('容量の定数', () => {
    expect(ML).toEqual({ tsp: 5, tbsp: 15, cup: 200, go: 180 });
  });
});

describe('ページ・registry', () => {
  const pageSrc = readFileSync(fileURLToPath(new URL('../app/ryori-keiryo/page.tsx', import.meta.url)), 'utf8');
  const calcSrc = readFileSync(fileURLToPath(new URL('../app/ryori-keiryo/Calculator.tsx', import.meta.url)), 'utf8');

  it('registry に生活・健康で載っていて、metadata に robotsFor がある', () => {
    const t = tools.find((x) => x.slug === 'ryori-keiryo');
    expect(t?.category).toBe('生活・健康');
    expect(pageSrc).toContain("robots: robotsFor('ryori-keiryo')");
    if (t?.stage !== 'public') expect(robotsFor('ryori-keiryo')).toEqual({ index: false, follow: false });
  });

  it('入力を URL に載せない（クエリ・履歴を触らない）', () => {
    for (const s of ['useSearchParams', 'history.', 'location.', 'useRouter', 'URLSearchParams']) {
      expect(calcSrc, s).not.toContain(s);
    }
  });

  it('GA4 には項目名だけを送る（tool_use の action は直書きの tab-jp / tab-us / convert）', () => {
    const calls = [...calcSrc.matchAll(/trackToolUse\(([^)]*)\)/g)].map((m) => m[1].trim());
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c, c).toMatch(/^SLUG,\s*'(tab-jp|tab-us|convert)'$/);
    }
    expect(calcSrc).toContain("const SLUG = 'ryori-keiryo'");
  });

  it('FAQ は 5 問', () => {
    expect([...pageSrc.matchAll(/\bq: '/g)].length).toBe(5);
  });
});
