import { describe, expect, it } from 'vitest';
import { activityCount, description, faq, title, walkRows } from '@/app/shohi-calorie/copy';
import { findActivity, METS_ACTIVITIES, METS_CATEGORIES, QUICK_ACTIVITIES } from '@/lib/mets-table';
import { tools } from '@/lib/registry';
import {
  calculate,
  decodeQuery,
  encodeQuery,
  GUIDE_2023,
  kcalOf,
  netKcalOf,
  roundKcal,
  type CalcInput,
} from '@/lib/shohi-calorie';

/**
 * 消費カロリー 計算機のテスト。
 * 仕様: docs/features/shohi-calorie-mets.md の「テスト」
 */

const ok = (input: CalcInput) => {
  const r = calculate(input);
  if (r.kind !== 'ok') throw new Error(`error: ${r.message}`);
  return r;
};

describe('式（改訂第2版の前書きの例）', () => {
  it('3 METs × 50kg × 0.5h ＝ 75 kcal、正味は 50 kcal', () => {
    expect(kcalOf(3, 50, 30)).toBe(75);
    expect(netKcalOf(3, 50, 30)).toBe(50);
  });

  it('1.05 を掛けない', () => {
    // 1.05 を掛ける式なら 78.75 になる
    expect(kcalOf(3, 50, 30)).not.toBeCloseTo(78.75);
  });
});

describe('calculate', () => {
  it('複数行の合計：ジョギング 60kg・20分（150）＋掃除機 60kg・30分（90）＝ 240 kcal', () => {
    const r = ok({
      weightKg: 60,
      ageGroup: 'adult',
      rows: [
        { code: '12020', minutes: 20 },
        { code: '05043', minutes: 30 },
      ],
    });
    expect(roundKcal(r.rows[0].kcal)).toBe(150);
    expect(roundKcal(r.rows[1].kcal)).toBe(90);
    expect(r.totalKcal).toBe(240);
    // 正味：6.5×60×(20/60)=130、2.0×60×0.5=60
    expect(r.totalNetKcal).toBe(190);
  });

  it('丸め：合計は行ごとに丸めず足してから丸める（行の丸めの和と 1 kcal ずれる例）', () => {
    // 3.0 METs × 50.8kg × 10分 ＝ 25.4 kcal が2行。行ごとに丸めると 25＋25＝50、足してから丸めると 50.8 → 51
    const r = ok({
      weightKg: 50.8,
      ageGroup: 'adult',
      rows: [
        { code: '05043', minutes: 10 },
        { code: '05043', minutes: 10 },
      ],
    });
    const sumOfRounded = r.rows.reduce((s, row) => s + roundKcal(row.kcal), 0);
    expect(sumOfRounded).toBe(50);
    expect(r.totalKcal).toBe(51);
  });

  it.each([
    ['体重 19.9kg', { weightKg: 19.9, rows: [{ code: '12020', minutes: 30 }] }],
    ['体重 200.1kg', { weightKg: 200.1, rows: [{ code: '12020', minutes: 30 }] }],
    ['体重が数字でない', { weightKg: NaN, rows: [{ code: '12020', minutes: 30 }] }],
    ['時間 0 分', { weightKg: 60, rows: [{ code: '12020', minutes: 0 }] }],
    ['時間 1441 分', { weightKg: 60, rows: [{ code: '12020', minutes: 1441 }] }],
    ['時間が空', { weightKg: 60, rows: [{ code: '12020', minutes: NaN }] }],
    ['行なし', { weightKg: 60, rows: [] }],
    ['知らないコード', { weightKg: 60, rows: [{ code: '99999', minutes: 30 }] }],
  ])('%s は結果を出さない', (_, input) => {
    expect(calculate({ ageGroup: 'adult', ...input }).kind).toBe('error');
  });

  it('体重の境界 20kg・200kg と時間の境界 1分・1440分は計算する', () => {
    expect(calculate({ weightKg: 20, ageGroup: 'adult', rows: [{ code: '12020', minutes: 1 }] }).kind).toBe('ok');
    expect(calculate({ weightKg: 200, ageGroup: 'adult', rows: [{ code: '12020', minutes: 1440 }] }).kind).toBe('ok');
  });

  it('1日の合計が 24 時間を超えたら結果を出さない', () => {
    const r = calculate({
      weightKg: 60,
      ageGroup: 'adult',
      rows: [
        { code: '11582', minutes: 1000 },
        { code: '17190', minutes: 441 },
      ],
    });
    expect(r).toEqual({ kind: 'error', message: '1日の合計が24時間を超えています' });
    // ちょうど 24 時間は出す
    expect(
      calculate({
        weightKg: 60,
        ageGroup: 'adult',
        rows: [
          { code: '11582', minutes: 1000 },
          { code: '17190', minutes: 440 },
        ],
      }).kind,
    ).toBe('ok');
  });
});

describe('運動と生活活動・週のメッツ・時', () => {
  it('雪かき（08200・6.0 METs）60分は運動に入らず、身体活動には入る', () => {
    const r = ok({ weightKg: 60, ageGroup: 'adult', rows: [{ code: '08200', minutes: 60 }] });
    expect(r.dayActivityMetsHours).toBe(6);
    expect(r.dayExerciseMetsHours).toBe(0);
  });

  it('2.9 METs 以下の行はどちらにも入らない', () => {
    const low = METS_ACTIVITIES.filter((a) => a.mets < 3);
    expect(low.length).toBeGreaterThan(0);
    const r = ok({ weightKg: 60, ageGroup: 'adult', rows: low.slice(0, 10).map((a) => ({ code: a.code, minutes: 60 })) });
    expect(r.dayActivityMetsHours).toBe(0);
    expect(r.dayExerciseMetsHours).toBe(0);
  });

  it('運動の行で 3 METs 以上なら両方に入る（ジョギング 7.5 METs・60分）', () => {
    const r = ok({ weightKg: 60, ageGroup: 'adult', rows: [{ code: '12020', minutes: 60 }] });
    expect(r.dayActivityMetsHours).toBe(7.5);
    expect(r.dayExerciseMetsHours).toBe(7.5);
  });

  it('週への換算は 1 日 × 7', () => {
    const r = ok({ weightKg: 60, ageGroup: 'adult', rows: [{ code: '12020', minutes: 60 }] });
    expect(r.weekActivityMetsHours).toBe(52.5);
    expect(r.weekExerciseMetsHours).toBe(52.5);
  });

  it('60歳以上を選ぶと比べる目安が高齢者の値に変わる', () => {
    // 歩行：ほどほど 3.8 METs × 40分 ＝ 2.533…/日 → 週 17.7。成人の 23 には届かず、高齢者の 15 には届く
    const rows = [{ code: '17190', minutes: 40 }];
    const adult = ok({ weightKg: 60, ageGroup: 'adult', rows });
    const senior = ok({ weightKg: 60, ageGroup: 'senior', rows });
    expect(adult.guide.activity).toBe(23);
    expect(senior.guide.activity).toBe(15);
    expect(adult.meetsActivity).toBe(false);
    expect(senior.meetsActivity).toBe(true);
    // 高齢者の運動の目安はメッツ・時の数値が無い
    expect(senior.meetsExercise).toBeNull();
    expect(adult.meetsExercise).toBe(false);
  });

  it('ガイド2023の値（推奨事項一覧）', () => {
    expect(GUIDE_2023.adult).toMatchObject({ activity: 23, exercise: 4 });
    expect(GUIDE_2023.senior).toMatchObject({ activity: 15, exercise: null });
  });
});

describe('mets-table.ts（転記の約束）', () => {
  it('コードが重複しない・5桁', () => {
    const codes = METS_ACTIVITIES.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^\d{5}$/);
  });

  it('METs が 0.9〜23.0 の範囲で、小数1桁', () => {
    for (const a of METS_ACTIVITIES) {
      expect(a.mets).toBeGreaterThanOrEqual(0.9);
      expect(a.mets).toBeLessThanOrEqual(23.0);
      expect(Math.round(a.mets * 10) / 10).toBe(a.mets);
    }
  });

  it('すべての行に訳語・分類・区分がある', () => {
    const cats = new Set(METS_CATEGORIES.map((c) => c.id));
    for (const a of METS_ACTIVITIES) {
      expect(a.label.length).toBeGreaterThan(0);
      expect(cats.has(a.category)).toBe(true);
      expect(['運動', '生活活動']).toContain(a.kind);
    }
  });

  it('8つの分類にそれぞれ行がある', () => {
    expect(METS_CATEGORIES).toHaveLength(8);
    for (const c of METS_CATEGORIES) expect(METS_ACTIVITIES.some((a) => a.category === c.id)).toBe(true);
  });

  it('起票時に PDF から読めた3行の値が一致する', () => {
    expect(findActivity('05043')).toMatchObject({ mets: 3.0, label: '掃除機掛け：全般、ほどほどの労力' });
    expect(findActivity('08200')).toMatchObject({ mets: 6.0, label: 'シャベルでの雪かき：人力で' });
    expect(findActivity('12020')).toMatchObject({ mets: 7.5, label: 'ジョギング：全般、自分で選んだペースで' });
  });

  it('値の違う行を1行にまとめていない（1行にコードは1つ・言い換えは1つまで）', () => {
    for (const a of METS_ACTIVITIES) {
      expect(a.code).not.toMatch(/[,/・]/);
      if (a.alias) expect(a.alias).not.toMatch(/[（）]/);
    }
  });

  it('区分は大分類から決めた値になっている', () => {
    const exerciseMajors = ['02', '03', '12', '15', '18'];
    const lifeMajors = ['05', '08', '11', '16'];
    for (const a of METS_ACTIVITIES) {
      const major = a.code.slice(0, 2);
      if (exerciseMajors.includes(major)) expect(a.kind, a.code).toBe('運動');
      if (lifeMajors.includes(major)) expect(a.kind, a.code).toBe('生活活動');
    }
    // 歩行は「運動目的で歩く」行だけが運動
    expect(findActivity('17200')?.kind).toBe('運動');
    expect(findActivity('17190')?.kind).toBe('生活活動');
    expect(findActivity('17270')?.kind).toBe('生活活動');
  });

  it('よく使う8個はすべて表にある', () => {
    expect(QUICK_ACTIVITIES).toHaveLength(8);
    for (const q of QUICK_ACTIVITIES) expect(findActivity(q.code), q.code).toBeDefined();
  });

  it('約60行（title の数と揃う）', () => {
    expect(METS_ACTIVITIES.length).toBeGreaterThanOrEqual(55);
    expect(METS_ACTIVITIES.length).toBeLessThanOrEqual(70);
    expect(title).toContain(`主な${activityCount}活動`);
  });
});

describe('URL のクエリ', () => {
  it('往復できる', () => {
    const q = encodeQuery({
      weight: '62.5',
      ageGroup: 'senior',
      rows: [
        { code: '12020', minutes: '20' },
        { code: '05043', minutes: '30' },
      ],
    });
    const s = decodeQuery(`?${q}`);
    expect(s).toEqual({
      weight: '62.5',
      ageGroup: 'senior',
      rows: [
        { code: '12020', minutes: '20', category: 'walk' },
        { code: '05043', minutes: '30', category: 'house' },
      ],
    });
  });

  it('クエリが無ければ null、壊れた行と体重は捨てる', () => {
    expect(decodeQuery('')).toBeNull();
    expect(decodeQuery('?w=abc&a=x&r=99999-10_12020-xx_08200-60')).toEqual({
      weight: '',
      ageGroup: 'adult',
      rows: [{ code: '08200', minutes: '60', category: 'winter' }],
    });
  });
});

describe('ページの文言', () => {
  it('FAQ 3 の早見は「歩行：ほどほどのペース」3.8 METs で 50・60・70kg', () => {
    expect(walkRows).toEqual([
      { weight: 50, kcal: 95 },
      { weight: 60, kcal: 114 },
      { weight: 70, kcal: 133 },
    ]);
  });

  it('体脂肪・食品の換算を約束しない／基礎代謝と足すなら正味', () => {
    const all = [title, description, ...faq.map((f) => f.q + f.a)].join('\n');
    expect(all).not.toMatch(/やせられ|痩せられ|必ず減/);
    const kiso = faq.find((f) => f.q.includes('基礎代謝'));
    expect(kiso?.a).toContain('正味');
    expect(kiso?.a).toContain('二重');
  });

  it('registry は wip・生活・健康で登録されている', () => {
    const t = tools.find((x) => x.slug === 'shohi-calorie');
    expect(t).toMatchObject({ category: '生活・健康', stage: 'wip' });
  });
});
