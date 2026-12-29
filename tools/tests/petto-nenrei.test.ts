import { describe, expect, it } from 'vitest';
import {
  MILESTONES,
  OUT_OF_TABLE_LABEL,
  dnaHumanAge,
  humanAge,
  humanAgeAll,
  milestoneDate,
  milestoneDates,
  nextMilestone,
  petAgeFractionForHuman,
  petAgeFromHuman,
  petAgeFromYearsMonths,
  petAgeOnDate,
  quickTable,
  type PetKind,
} from '@/lib/petto-nenrei';
import { formatDate, parseDate, type DateParts } from '@/lib/date-parts';
import { CHOJU } from '@/lib/toshi-iwai';

const d = (iso: string): DateParts => parseDate(iso)!;

/**
 * 環境省「捨てず 増やさず 飼うなら一生」（平成25年9月）7ページ
 * 「人間の年齢に換算した犬・猫の年齢の目安」の 17 行を転記したもの。
 * [犬・猫の年齢, 大型犬, 小・中型犬、猫]
 */
const KANKYOSHO_TABLE: [number, number, number][] = [
  [1, 12, 15],
  [2, 19, 24],
  [3, 26, 28],
  [4, 33, 32],
  [5, 40, 36],
  [6, 47, 40],
  [7, 54, 44],
  [8, 61, 48],
  [9, 68, 52],
  [10, 75, 56],
  [11, 82, 60],
  [12, 89, 64],
  [13, 96, 68],
  [14, 103, 72],
  [15, 110, 76],
  [16, 117, 80],
  [17, 124, 84],
];

describe('環境省の換算表', () => {
  it('17 行 × 2 列をすべて式で再現する', () => {
    expect(KANKYOSHO_TABLE).toHaveLength(17);
    for (const [age, large, smallCat] of KANKYOSHO_TABLE) {
      expect(humanAge('large', age).value).toBe(large);
      expect(humanAge('small', age).value).toBe(smallCat);
      expect(humanAge('cat', age).value).toBe(smallCat);
      expect(humanAge('small', age).outOfTable).toBe(false);
      expect(humanAge('large', age).outOfTable).toBe(false);
    }
  });

  it('早見表は 1〜20 歳で、18〜20 歳だけ表の範囲外', () => {
    const rows = quickTable();
    expect(rows.map((r) => r.petAge)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (const r of rows) expect(r.outOfTable).toBe(r.petAge > 17);
    expect(rows[9].values).toEqual({ small: 56, large: 75, cat: 56 });
  });
});

describe('年の途中・表の範囲外', () => {
  it('年の途中は行の間を直線で補う', () => {
    expect(humanAge('small', petAgeFromYearsMonths(3, 6)).value).toBe(30);
    const large = humanAge('large', petAgeFromYearsMonths(1, 6));
    expect(large.value).toBe(15.5);
    expect(large.rounded).toBe(16);
    expect(large.outOfTable).toBe(false);
  });

  it('1 歳未満は 0 歳＝0 からの直線で、表の範囲外の印', () => {
    expect(humanAge('small', 0).value).toBe(0);
    expect(humanAge('large', 0).value).toBe(0);
    expect(humanAge('small', 0.5).value).toBe(7.5);
    expect(humanAge('cat', 0.5).value).toBe(7.5);
    expect(humanAge('large', 0.5).value).toBe(6);
    expect(humanAge('small', 0.5).outOfTable).toBe(true);
    expect(humanAge('large', petAgeFromYearsMonths(0, 11)).outOfTable).toBe(true);
  });

  it('17 歳超は最後の行の傾きで延ばし、表の範囲外の印', () => {
    expect(humanAge('small', 18).value).toBe(88);
    expect(humanAge('large', 18).value).toBe(131);
    expect(humanAge('small', 18).outOfTable).toBe(true);
    expect(humanAge('large', 30).value).toBe(215);
  });

  it('入力の範囲外は投げる', () => {
    expect(() => humanAge('small', -0.1)).toThrow();
    expect(() => humanAge('small', 30.1)).toThrow();
    expect(() => humanAge('small', Number.NaN)).toThrow();
    expect(() => petAgeFromYearsMonths(3, 12)).toThrow();
  });

  it('印の文言は 1 つだけ', () => {
    expect(OUT_OF_TABLE_LABEL).toBe('表の範囲外（当サイトの補い）');
  });

  it('3 区分を並べて出せる', () => {
    expect(humanAgeAll(10)).toMatchObject({ small: { value: 56 }, large: { value: 75 }, cat: { value: 56 } });
  });
});

describe('DNA の研究の式（参考値）', () => {
  it('1 歳 → 31、2 歳 → 約 42', () => {
    expect(dnaHumanAge('small', 1)).toBe(31);
    expect(dnaHumanAge('large', 2)!).toBeCloseTo(42.09, 2);
  });
  it('猫・1 歳未満では出ない', () => {
    expect(dnaHumanAge('cat', 5)).toBeNull();
    expect(dnaHumanAge('small', 0.5)).toBeNull();
  });
});

describe('逆引き', () => {
  it('小・中型 人間 60 → 11 歳、大型 人間 75 → 10 歳', () => {
    expect(petAgeFromHuman('small', 60)).toMatchObject({ value: 11, years: 11, months: 0, outOfTable: false });
    expect(petAgeFromHuman('cat', 60).value).toBe(11);
    expect(petAgeFromHuman('large', 75)).toMatchObject({ value: 10, years: 10, months: 0 });
  });

  it('小・中型で人間 15 歳未満、大型で 12 歳未満は 1 歳未満の直線で、印つき', () => {
    expect(petAgeFromHuman('small', 7.5)).toMatchObject({ value: 0.5, years: 0, months: 6, outOfTable: true });
    expect(petAgeFromHuman('large', 6)).toMatchObject({ value: 0.5, outOfTable: true });
    expect(petAgeFromHuman('large', 12).outOfTable).toBe(false);
  });

  it('順算と逆算が往復で一致する', () => {
    for (const kind of ['small', 'large', 'cat'] as PetKind[]) {
      for (let a = 0; a <= 30; a += 0.25) {
        expect(petAgeFromHuman(kind, humanAge(kind, a).value).value).toBeCloseTo(a, 10);
      }
    }
  });

  it('分数のまま：小型の喜寿は 15 と 1/4 歳、大型の還暦は 7 と 6/7 歳', () => {
    expect(petAgeFractionForHuman('small', 77)).toEqual({ years: 15, num: 1, den: 4 });
    expect(petAgeFractionForHuman('large', 60)).toEqual({ years: 7, num: 6, den: 7 });
    expect(petAgeFractionForHuman('small', 60)).toEqual({ years: 11, num: 0, den: 4 });
  });

  it('範囲外は投げる', () => {
    expect(() => petAgeFromHuman('small', -1)).toThrow();
    expect(() => petAgeFromHuman('small', 200)).toThrow();
  });
});

describe('誕生日から', () => {
  it('満年齢と小数の年齢', () => {
    const r = petAgeOnDate(d('2015-04-01'), d('2026-10-01'))!;
    expect(r.years).toBe(11);
    expect(r.months).toBe(6);
    expect(r.value).toBeCloseTo(11 + 183 / 365, 10);
    expect(humanAge('small', r.value).rounded).toBe(62);
  });
  it('誕生日より前は null', () => {
    expect(petAgeOnDate(d('2026-01-01'), d('2025-12-31'))).toBeNull();
  });
  it('2/29 生まれは平年の 3/1 に年をとる（年齢計算と同じ）', () => {
    expect(petAgeOnDate(d('2016-02-29'), d('2027-02-28'))!.years).toBe(10);
    expect(petAgeOnDate(d('2016-02-29'), d('2027-03-01'))).toMatchObject({ years: 11, value: 11 });
  });
});

describe('節目の日', () => {
  it('2015-04-01 生まれの小型犬の還暦は 11 歳の誕生日', () => {
    expect(formatDate(milestoneDate(d('2015-04-01'), 'small', 60))).toBe('2026-04-01');
  });

  it('2015-04-01 生まれの大型犬の還暦は 2023-02-08（前日はまだ 59.98）', () => {
    const birth = d('2015-04-01');
    expect(formatDate(milestoneDate(birth, 'large', 60))).toBe('2023-02-08');
    const before = petAgeOnDate(birth, d('2023-02-07'))!;
    expect(humanAge('large', before.value).value).toBeLessThan(60);
    expect(humanAge('large', before.value).value).toBeCloseTo(59.98, 2);
    expect(humanAge('large', petAgeOnDate(birth, d('2023-02-08'))!.value).value).toBeGreaterThanOrEqual(60);
  });

  it('2015-04-01 生まれの小型犬の喜寿は 2030-07-02', () => {
    expect(formatDate(milestoneDate(d('2015-04-01'), 'small', 77))).toBe('2030-07-02');
  });

  it('2016-02-29 生まれの小型犬の還暦は 2027-03-01', () => {
    expect(formatDate(milestoneDate(d('2016-02-29'), 'small', 60))).toBe('2027-03-01');
  });

  it('節目は成人 ＋ CHOJU の満年齢（緑寿を含み、数え年は使わない）', () => {
    expect(MILESTONES.map((m) => m.human)).toEqual([20, 60, 66, 70, 77, 80, 88, 90, 99, 100]);
    expect(MILESTONES.map((m) => m.human)).toEqual([20, ...CHOJU.map((c) => c.manAge)]);
    expect(MILESTONES.find((m) => m.name === '緑寿')?.human).toBe(66);
    expect(MILESTONES.find((m) => m.name === '還暦')?.human).toBe(60);
    expect(MILESTONES.some((m) => m.human === 61)).toBe(false);
  });

  it('すべての節目の日で、人間換算がちょうどその年齢以上になり、前日は下回る', () => {
    for (const kind of ['small', 'large', 'cat'] as PetKind[]) {
      for (const iso of ['2015-04-01', '2016-02-29', '2020-01-31', '2010-12-31']) {
        const birth = d(iso);
        for (const m of milestoneDates(birth, kind)) {
          const on = humanAge(kind, petAgeOnDate(birth, m.date)!.value).value;
          expect(on).toBeGreaterThanOrEqual(m.milestone.human - 1e-9);
          const prev = new Date(Date.UTC(m.date.year, m.date.month - 1, m.date.day - 1));
          const prevParts = { year: prev.getUTCFullYear(), month: prev.getUTCMonth() + 1, day: prev.getUTCDate() };
          const before = humanAge(kind, petAgeOnDate(birth, prevParts)!.value).value;
          expect(before).toBeLessThan(m.milestone.human);
        }
      }
    }
  });

  it('次の節目：当日を含み、過ぎたら次', () => {
    const birth = d('2015-04-01');
    expect(nextMilestone(birth, 'small', d('2026-04-01'))?.milestone.name).toBe('還暦');
    expect(nextMilestone(birth, 'small', d('2026-04-02'))?.milestone.name).toBe('緑寿');
    expect(nextMilestone(birth, 'small', d('2016-01-01'))?.milestone.name).toBe('成人');
    expect(nextMilestone(d('1990-01-01'), 'large', d('2026-12-28'))).toBeNull();
  });
});
