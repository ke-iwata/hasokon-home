import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AGE_GROUPS,
  availablePalLevels,
  BMR_STANDARDS,
  calcKiso,
  EER_TABLE,
  KCAL_PER_KG_FAT,
  nihnBmr,
  PAL_LEVELS,
  PAL_VALUES,
  referenceEer,
  type KisoInput,
  type Sex,
} from '@/lib/kiso-taisha';
import { TARGET_BMI_BANDS } from '@/lib/bmi';
import { tools } from '@/lib/registry';

/**
 * 基礎代謝・1日の必要カロリー 計算機のテスト。
 * 仕様: docs/features/kiso-taisha-calorie.md の「受け入れ条件・テスト」
 */

const base: KisoInput = {
  sex: 'female',
  age: 35,
  heightCm: 158,
  weightKg: 53,
  pal: 'normal',
};

function ok(input: KisoInput) {
  const r = calcKiso(input);
  if (r.kind !== 'ok') throw new Error(`expected ok, got ${r.kind}`);
  return r;
}

describe('1. 参考表2 と突き合わせる（写し間違いの検出）', () => {
  const sexes: Sex[] = ['male', 'female'];
  for (const sex of sexes) {
    for (const g of AGE_GROUPS) {
      for (const level of PAL_LEVELS) {
        it(`${sex} ${g.label} ${level}：参照体重 × 基礎代謝基準値 × PAL が参考表2 と 50kcal 丸めで一致`, () => {
          expect(referenceEer(sex, g.id, level)).toBe(EER_TABLE[sex][g.id][level]);
        });
      }
    }
  }

  it('成人 10 区分すべてを見ている（走査が壊れていない）', () => {
    expect(AGE_GROUPS).toHaveLength(5);
    const cells = sexes.flatMap((s) =>
      AGE_GROUPS.flatMap((g) => PAL_LEVELS.map((l) => EER_TABLE[s][g.id][l])),
    );
    expect(cells.filter((c) => c !== null)).toHaveLength(28);
  });

  it('2025年版の高齢者の PAL（2020年版から見直された値）', () => {
    expect(PAL_VALUES['65-74']).toEqual({ low: 1.5, normal: 1.7, high: 1.9 });
    expect(PAL_VALUES['75+']).toEqual({ low: 1.4, normal: 1.7, high: null });
  });

  // 30〜49歳男性は 22.5 × 70.0 ＝ 1,575 で、報告書は 1,570 と書いている（ちょうど半分の丸め）。
  // 丸め方に依存しないよう「差が 5kcal 以内」で見る
  it('参照体重の基礎代謝量（報告書 表3 の右列）と 5kcal 以内で一致', () => {
    const expected: Record<Sex, number[]> = {
      male: [1490, 1570, 1510, 1390, 1310],
      female: [1130, 1170, 1120, 1090, 1020],
    };
    for (const sex of sexes) {
      AGE_GROUPS.forEach((g, i) => {
        const s = BMR_STANDARDS[sex][g.id];
        expect(Math.abs(s.perKg * s.refWeightKg - expected[sex][i])).toBeLessThanOrEqual(5);
      });
    }
  });
});

describe('2. 国立健康・栄養研究所の式', () => {
  it('原式（性別 1／2）と、まとめた定数（男性 −0.4235／女性 −0.9708）が一致する', () => {
    for (const [W, H, A] of [
      [63, 172, 25],
      [53.3, 158.5, 40],
      [80, 180, 60],
      [45, 150, 78],
    ]) {
      const m = ((0.0481 * W + 0.0234 * H - 0.0138 * A - 0.4235) * 1000) / 4.186;
      const f = ((0.0481 * W + 0.0234 * H - 0.0138 * A - 0.9708) * 1000) / 4.186;
      expect(nihnBmr('male', A, H, W)).toBeCloseTo(m, 6);
      expect(nihnBmr('female', A, H, W)).toBeCloseTo(f, 6);
    }
  });

  it('手計算の例と 1kcal 以内：男性 30歳・170cm・65kg ≒ 1,497 kcal', () => {
    // 0.1238 + 3.1265 + 3.978 − 0.414 − 0.5473 = 6.2670 MJ → × 1000 ÷ 4.186 = 1497.13 kcal
    const mj = 0.1238 + 0.0481 * 65 + 0.0234 * 170 - 0.0138 * 30 - 0.5473;
    expect(mj).toBeCloseTo(6.267, 4);
    expect(Math.abs(nihnBmr('male', 30, 170, 65) - 1497.13)).toBeLessThan(1);
  });

  it('手計算の例と 1kcal 以内：女性 35歳・158cm・53kg', () => {
    // 0.1238 + 2.5493 + 3.6972 − 0.483 − 1.0946 = 4.7927 MJ → 1144.94 kcal
    expect(Math.abs(nihnBmr('female', 35, 158, 53) - 1144.94)).toBeLessThan(1);
  });

  it('身長が高いほど・年齢が若いほど大きい', () => {
    expect(nihnBmr('male', 30, 180, 70)).toBeGreaterThan(nihnBmr('male', 30, 170, 70));
    expect(nihnBmr('male', 30, 170, 70)).toBeGreaterThan(nihnBmr('male', 60, 170, 70));
  });

  it('80歳以上は式の妥当性の範囲（〜79歳）を超えた注意を出す', () => {
    expect(ok({ ...base, age: 79 }).nihnAgeNote).toBe(false);
    expect(ok({ ...base, age: 80 }).nihnAgeNote).toBe(true);
  });
});

describe('基礎代謝と推定エネルギー必要量', () => {
  it('食事摂取基準の方法は 基礎代謝基準値 × 体重', () => {
    const r = ok(base);
    expect(r.bmr.dietary).toBeCloseTo(21.9 * 53, 6);
    expect(r.group).toBe('30-49');
  });

  it('EER は 基礎代謝 × PAL。選んだ PAL と残りの区分も並ぶ', () => {
    const r = ok(base);
    expect(r.eer.dietary).toBeCloseTo(21.9 * 53 * 1.75, 6);
    expect(r.eerRows.map((x) => x.level)).toEqual(['low', 'normal', 'high']);
    expect(r.eer.reference).toBe(2050);
  });

  it('参照体位ちょうどなら、食事摂取基準の方法の EER は参考表2 と 50kcal 丸めで一致', () => {
    const r = ok({ sex: 'male', age: 40, heightCm: 171.8, weightKg: 70, pal: 'normal' });
    expect(Math.floor(r.eer.dietary / 50 + 0.5) * 50).toBe(r.eer.reference);
  });

  it('2つの差が 10% を超えたときだけ理由の1行を出す', () => {
    expect(ok(base).diffNote).toBe(false);
    // 参照体重から大きく離れた体重（体重だけの方法がずれる）
    const heavy = ok({ ...base, weightKg: 95 });
    expect(heavy.diffRatio).toBeGreaterThan(0.1);
    expect(heavy.diffNote).toBe(true);
  });
});

describe('3. 年齢の境目', () => {
  it('75歳以上は「高い」を選べない', () => {
    expect(availablePalLevels('75+')).toEqual(['low', 'normal']);
    const r = ok({ ...base, age: 75, pal: 'high' });
    expect(r.pal).toBe('normal');
    expect(r.eerRows.map((x) => x.level)).toEqual(['low', 'normal']);
  });

  it('74歳は「高い」を選べる', () => {
    expect(ok({ ...base, age: 74, pal: 'high' }).pal).toBe('high');
  });

  it('18歳未満は数字を出さない', () => {
    expect(calcKiso({ ...base, age: 17 })).toEqual({ kind: 'minor', age: 17 });
    expect(calcKiso({ ...base, age: 18 }).kind).toBe('ok');
  });

  it('範囲外の入力は invalid', () => {
    expect(calcKiso({ ...base, age: 101 }).kind).toBe('invalid');
    expect(calcKiso({ ...base, age: 30.5 }).kind).toBe('invalid');
    expect(calcKiso({ ...base, heightCm: 50 }).kind).toBe('invalid');
    expect(calcKiso({ ...base, weightKg: NaN }).kind).toBe('invalid');
  });
});

describe('4. 減量の下限（基礎代謝を下回らない）', () => {
  const man = { sex: 'male' as const, age: 40, heightCm: 172, weightKg: 80, pal: 'normal' as const };

  it('期間が短すぎて摂取が基礎代謝（低いほう）を下回るなら、数字を出さず最短期間を返す', () => {
    const r = ok({ ...man, targetWeightKg: 70, weeks: 2 });
    expect(r.plan?.kind).toBe('tooFast');
    if (r.plan?.kind !== 'tooFast') return;
    expect(r.plan).not.toHaveProperty('dailyIntake');
    expect(r.plan).not.toHaveProperty('dailyDeficit');
    expect(r.plan.minWeeks).toBeGreaterThan(2);
  });

  it('最短期間ちょうどなら計算し、1週短いと計算しない', () => {
    const r = ok({ ...man, targetWeightKg: 70, weeks: 2 });
    if (r.plan?.kind !== 'tooFast') throw new Error();
    const minWeeks = r.plan.minWeeks;
    const atMin = ok({ ...man, targetWeightKg: 70, weeks: minWeeks });
    expect(atMin.plan?.kind).toBe('ok');
    if (atMin.plan?.kind === 'ok') {
      expect(atMin.plan.dailyIntake).toBeGreaterThanOrEqual(atMin.plan.floor);
      expect(atMin.plan.floor).toBe(Math.min(atMin.bmr.dietary, atMin.bmr.nihn));
    }
    expect(ok({ ...man, targetWeightKg: 70, weeks: minWeeks - 1 }).plan?.kind).toBe('tooFast');
  });

  it('1日の差は 7,000kcal/kg の目安で出す', () => {
    const r = ok({ ...man, targetWeightKg: 75, weeks: 20 });
    if (r.plan?.kind !== 'ok') throw new Error(r.plan?.kind);
    expect(r.plan.totalKcal).toBe(5 * KCAL_PER_KG_FAT);
    expect(r.plan.dailyDeficit).toBeCloseTo(35000 / 140, 6);
    expect(r.plan.dailyIntake).toBeCloseTo(r.plan.floor * 1.75 - 250, 6);
  });

  it('期間を入れなければ最短期間だけ示す', () => {
    const r = ok({ ...man, targetWeightKg: 75 });
    expect(r.plan?.kind).toBe('noPeriod');
  });

  it('目標が今の体重以上なら減量の計算はしない', () => {
    expect(ok({ ...man, targetWeightKg: 80, weeks: 10 }).plan?.kind).toBe('notLoss');
  });

  it('65歳以上で減量の数字を出すときはフレイルの注意を付ける', () => {
    const young = ok({ ...man, age: 64, targetWeightKg: 75, weeks: 30 });
    const old = ok({ ...man, age: 65, targetWeightKg: 75, weeks: 30 });
    if (young.plan?.kind !== 'ok' || old.plan?.kind !== 'ok') throw new Error();
    expect(young.plan.frailtyNote).toBe(false);
    expect(old.plan.frailtyNote).toBe(true);
  });
});

describe('5. 目標 BMI の下限（年代別・lib/bmi.ts と共有）', () => {
  // 身長 160cm（h10=1600）。BMI ≥ t ⇔ W×10⁶ ≥ t×10×1600² ＝ t×10×2,560,000
  // BMI 18.5 → 47.36kg、20.0 → 51.2kg、21.5 → 55.04kg（いずれも小数1桁に切り上げた体重がちょうど）
  const h = 160;
  const cases: [number, number][] = [
    [30, 185],
    [49, 185],
    [50, 200],
    [64, 200],
    [65, 215],
    [80, 215],
  ];

  it('目標 BMI の表は lib/bmi.ts のもの（二重に持たない）', () => {
    const r = ok({ ...base, heightCm: h, weightKg: 70, targetWeightKg: 60 });
    expect(TARGET_BMI_BANDS).toContain(r.plan && 'band' in r.plan ? r.plan.band : null);
  });

  for (const [age, lowerTenths] of cases) {
    it(`${age}歳：BMI ${lowerTenths / 10} ちょうどは計算し、0.1 下回ると計算しない`, () => {
      // BMI がちょうど下限になる体重（身長 160cm なら 2.56 × t）を小数1桁に切り上げ
      const atLower = Math.ceil(2.56 * lowerTenths) / 10;
      const r1 = ok({ ...base, age, heightCm: h, weightKg: 80, targetWeightKg: atLower });
      expect(r1.plan?.kind).not.toBe('belowTargetBmi');
      // BMI が 0.1 下回る体重
      const below = Math.floor(2.56 * (lowerTenths - 1)) / 10;
      const r2 = ok({ ...base, age, heightCm: h, weightKg: 80, targetWeightKg: below });
      expect(r2.plan?.kind).toBe('belowTargetBmi');
      if (r2.plan?.kind === 'belowTargetBmi') {
        expect(r2.plan.band.lowerTenths).toBe(lowerTenths);
        expect(r2.plan.minWeightTenths).toBe(Math.round(atLower * 10));
      }
    });
  }

  it('年齢の境目（49→50歳、64→65歳）で下限が切り替わる', () => {
    // 身長 160cm・目標 50kg は BMI 19.5：49歳は計算する／50歳は下限 20.0 を下回る
    const t = { ...base, heightCm: h, weightKg: 70, targetWeightKg: 50, weeks: 100 };
    expect(ok({ ...t, age: 49 }).plan?.kind).toBe('ok');
    expect(ok({ ...t, age: 50 }).plan?.kind).toBe('belowTargetBmi');
    // 目標 54kg は BMI 21.0：64歳は計算する／65歳は下限 21.5 を下回る
    const u = { ...t, targetWeightKg: 54 };
    expect(ok({ ...u, age: 64 }).plan?.kind).toBe('ok');
    expect(ok({ ...u, age: 65 }).plan?.kind).toBe('belowTargetBmi');
  });
});

describe('6. 妊娠・授乳', () => {
  it('付加量が足される（初期 +50・中期 +250・後期 +450・授乳 +350）', () => {
    const plain = ok(base);
    for (const [m, add] of [
      ['early', 50],
      ['mid', 250],
      ['late', 450],
      ['lactating', 350],
    ] as const) {
      const r = ok({ ...base, maternity: m });
      expect(r.maternityAddition).toBe(add);
      expect(r.eer.dietary).toBeCloseTo(plain.eer.dietary + add, 6);
      expect(r.eer.nihn).toBeCloseTo(plain.eer.nihn + add, 6);
      expect(r.eer.reference).toBe(plain.eer.reference + add);
    }
  });

  it('妊娠・授乳中は減量の欄が出ない', () => {
    const r = ok({ ...base, weightKg: 60, maternity: 'mid', targetWeightKg: 55, weeks: 20 });
    expect(r.plan).toBeNull();
  });

  it('男性に付加量は足さない', () => {
    expect(ok({ ...base, sex: 'male', maternity: 'late' }).maternityAddition).toBe(0);
  });
});

describe('7. 公開の段階', () => {
  it('registry に wip で入っている', () => {
    const t = tools.find((x) => x.slug === 'kiso-taisha');
    expect(t?.stage).toBe('wip');
    expect(t?.category).toBe('生活・健康');
    expect(t?.related).toEqual(['bmi', 'ryori-keiryo', 'sleep-cycle']);
  });

  it('bmi 側の related にも kiso-taisha が入っている（両向き）', () => {
    expect(tools.find((x) => x.slug === 'bmi')?.related).toContain('kiso-taisha');
  });
});

describe('8. 文言の検査（誇大表現・商品名を書かない）', () => {
  const dir = fileURLToPath(new URL('../app/kiso-taisha/', import.meta.url));
  const sources = readdirSync(dir)
    .filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
    .map((f) => readFileSync(join(dir, f), 'utf8'));
  const text = sources.join('\n');

  it('ページのファイルを読めている', () => {
    expect(sources.length).toBeGreaterThanOrEqual(2);
  });

  it('「〇日で〇kg」「〇週間で〇kg」型の表現が無い', () => {
    expect(text).not.toMatch(/[0-9０-９一二三四五六七八九十]+\s*(日|週|週間|か月|ヶ月|カ月)で\s*[0-9０-９一二三四五六七八九十]+\s*(kg|キロ)/);
  });

  it('誇大な言い回し・サプリ・特定商品の名前が無い', () => {
    for (const w of ['必ずやせ', '確実にやせ', '簡単にやせ', 'みるみる', 'ビフォーアフター', 'サプリ', '脂肪燃焼', '痩せる薬']) {
      expect(text).not.toContain(w);
    }
  });

  it('医療の判断はしないと書いている', () => {
    expect(text).toMatch(/医療の判断/);
  });
});
