import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ALIGNED_TOLERANCE,
  declinationFor,
  defaultEhoYear,
  ehoFor,
  ehoTable,
  etoOf,
  formatDateJa,
  gsiWestDeclination,
  headingDiff,
  headingFromAlpha,
  headingFromWebkit,
  isAligned,
  jikkanOf,
  LAST_SETSUBUN_YEAR,
  magneticToTrue,
  mod360,
  PREF_DECLINATIONS,
  selectableYears,
  sensorToTrue,
  SETSUBUN,
  setsubunFor,
  todayJst,
  trueToMagnetic,
} from '@/lib/eho';
import { PREFECTURE_CAPITALS } from '@/lib/prefecture-capitals';
import { buildCopy } from '@/app/eho/copy';
import { publicTools, tools } from '@/lib/registry';

/**
 * 恵方 計算機のテスト。
 * 仕様: docs/features/eho-setsubun.md の「テスト」
 */

describe('十干・干支', () => {
  it.each([
    [2024, '甲'],
    [2026, '丙'],
    [2027, '丁'],
    [2028, '戊'],
    [2033, '癸'],
  ])('%i 年の十干は %s', (y, j) => {
    expect(jikkanOf(y)).toBe(j);
  });

  it.each([
    [2024, '甲辰'],
    [2026, '丙午'],
    [2027, '丁未'],
    [2022, '壬寅'],
  ])('%i 年の干支は %s', (y, e) => {
    expect(etoOf(y)).toBe(e);
  });

  it('紀元前に寄った年（負の余り）でも落ちない', () => {
    expect(jikkanOf(3)).toBe('癸');
    expect(jikkanOf(4)).toBe('甲');
  });
});

describe('恵方（十干から規則で出す）', () => {
  it.each([
    [2024, '甲', 75, '東北東やや東'],
    [2025, '庚', 255, '西南西やや西'],
    [2026, '丙', 165, '南南東やや南'],
    [2027, '壬', 345, '北北西やや北'],
    [2028, '丙', 165, '南南東やや南'],
    [2029, '甲', 75, '東北東やや東'],
    [2030, '庚', 255, '西南西やや西'],
    [2031, '丙', 165, '南南東やや南'],
    [2032, '壬', 345, '北北西やや北'],
    [2033, '丙', 165, '南南東やや南'],
  ])('%i 年 → %s（%i°・%s）', (y, key, az, label) => {
    const e = ehoFor(y);
    expect(e.key).toBe(key);
    expect(e.azimuth).toBe(az);
    expect(e.label).toBe(label);
  });

  it('過去の実績年と一致する（2022 壬寅＝北北西やや北・2024 甲辰＝東北東やや東・2026 丙午＝南南東やや南）', () => {
    expect(ehoFor(2022).label).toBe('北北西やや北');
    expect(ehoFor(2024).label).toBe('東北東やや東');
    expect(ehoFor(2026).label).toBe('南南東やや南');
  });

  it('10年で一巡する', () => {
    for (let y = 2000; y < 2050; y++) expect(ehoFor(y + 10)).toEqual(ehoFor(y));
  });
});

describe('節分（暦要項の転記）', () => {
  it('2025→2/2・2026→2/3・2027→2/3', () => {
    expect(setsubunFor(2025)?.setsubun).toBe('2025-02-02');
    expect(setsubunFor(2026)?.setsubun).toBe('2026-02-03');
    expect(setsubunFor(2027)?.setsubun).toBe('2027-02-03');
    expect(setsubunFor(2027)?.risshun).toBe('2027-02-04');
    expect(setsubunFor(2027)?.risshunTime).toBe('10:46');
    expect(setsubunFor(2026)?.risshunTime).toBe('5:02');
  });

  it('データに無い年は null（推し量らない）', () => {
    expect(setsubunFor(2028)).toBeNull();
    expect(setsubunFor(LAST_SETSUBUN_YEAR + 1)).toBeNull();
    expect(setsubunFor(1999)).toBeNull();
  });

  it('どの年も節分は立春の前日で、2月2日か3日', () => {
    for (const s of Object.values(SETSUBUN)) {
      expect(['02-02', '02-03']).toContain(s.setsubun.slice(5));
      const next = new Date(`${s.setsubun}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      expect(next.toISOString().slice(0, 10)).toBe(s.risshun);
    }
  });

  it('日付の書式（曜日つき）', () => {
    expect(formatDateJa('2027-02-03')).toBe('2027年2月3日（水）');
    expect(formatDateJa('2025-02-02')).toBe('2025年2月2日（日）');
    expect(formatDateJa('2027-02-04', false)).toBe('2027年2月4日');
  });
});

describe('既定の年（次に来る節分の年）', () => {
  it.each([
    ['2026-12-27', 2027],
    ['2027-01-01', 2027],
    ['2027-02-03', 2027],
    ['2027-02-04', 2028],
    ['2025-02-02', 2025],
    ['2025-02-03', 2026],
    ['2026-02-03', 2026],
    ['2026-02-04', 2027],
  ])('%s → %i', (today, y) => {
    expect(defaultEhoYear(today)).toBe(y);
  });

  it('データに無い年は 2 月4日で切り替える', () => {
    expect(defaultEhoYear('2028-02-03')).toBe(2028);
    expect(defaultEhoYear('2028-02-04')).toBe(2029);
  });

  it('セレクトには暦要項が公表済みの年と、既定の年が並ぶ', () => {
    expect(selectableYears('2026-12-27')).toEqual([2025, 2026, 2027]);
    // 2027 年の節分の翌日は 2028 年（未公表）でも選べる（恵方は出せる）
    expect(selectableYears('2027-02-04')).toEqual([2025, 2026, 2027, 2028]);
  });

  it('日本時間の今日', () => {
    expect(todayJst(new Date('2027-02-03T15:00:00Z'))).toBe('2027-02-04');
    expect(todayJst(new Date('2027-02-03T14:59:59Z'))).toBe('2027-02-03');
  });
});

describe('前後の年の早見表', () => {
  it('中心を含む5年分。未公表の年は節分が null', () => {
    const rows = ehoTable(2027);
    expect(rows.map((r) => r.year)).toEqual([2025, 2026, 2027, 2028, 2029]);
    expect(rows[2]).toMatchObject({ eto: '丁未', setsubun: '2027-02-03' });
    expect(rows[2].eho.azimuth).toBe(345);
    expect(rows[3].setsubun).toBeNull();
  });
});

describe('磁気偏角（国土地理院の近似式 2020.0 年値）', () => {
  it('基準点（北緯37°・東経138°）では 7°57.201′', () => {
    expect(gsiWestDeclination(37, 138)).toBeCloseTo(7 + 57.201 / 60, 6);
  });

  it('東京都の値は 7〜8° 西（東偏を正で持つので負）', () => {
    const t = declinationFor('東京都');
    expect(t.declination).toBeLessThan(-7);
    expect(t.declination).toBeGreaterThan(-8);
  });

  it('47 都道府県すべてに値があり、日本はすべて西偏（5〜10°）', () => {
    expect(PREF_DECLINATIONS).toHaveLength(47);
    expect(PREF_DECLINATIONS.map((p) => p.pref)).toEqual(PREFECTURE_CAPITALS.map((p) => p.pref));
    for (const p of PREF_DECLINATIONS) {
      expect(p.declination).toBeLessThan(-4);
      expect(p.declination).toBeGreaterThan(-11);
    }
  });

  it('北ほど西偏が大きい（札幌 > 那覇）', () => {
    expect(-declinationFor('北海道').declination).toBeGreaterThan(-declinationFor('沖縄県').declination);
  });

  it('知らない都道府県名は東京都で代用する', () => {
    expect(declinationFor('どこか').pref).toBe('東京都');
  });

  it('恵方 345° は東京の方位磁石で約 352〜353°', () => {
    const m = trueToMagnetic(345, declinationFor('東京都').declination);
    expect(m).toBeGreaterThan(352);
    expect(m).toBeLessThan(353.1);
  });
});

describe('方位の換算と差', () => {
  it('差：目標 345°・向き 350° → −5（恵方を向いています）', () => {
    expect(headingDiff(345, 350)).toBe(-5);
    expect(isAligned(headingDiff(345, 350))).toBe(true);
  });

  it('差：目標 345°・向き 10° → −25（0° をまたぐ）', () => {
    expect(headingDiff(345, 10)).toBe(-25);
    expect(isAligned(-25)).toBe(false);
  });

  it('差は −180 超〜180 以下', () => {
    expect(headingDiff(10, 345)).toBe(25);
    expect(headingDiff(180, 0)).toBe(180);
    expect(headingDiff(0, 180)).toBe(180);
  });

  it(`±${ALIGNED_TOLERANCE}° の境目`, () => {
    expect(isAligned(10)).toBe(true);
    expect(isAligned(-10)).toBe(true);
    expect(isAligned(10.1)).toBe(false);
  });

  it('alpha → heading：15 → 345／0 → 0／横向き（angle 90）で 15 → 75', () => {
    expect(headingFromAlpha(15)).toBe(345);
    expect(headingFromAlpha(0)).toBe(0);
    expect(headingFromAlpha(15, 90)).toBe(75);
  });

  it('iOS の webkitCompassHeading は時計回りなのでそのまま（横向きだけ補正）', () => {
    expect(headingFromWebkit(353)).toBe(353);
    expect(headingFromWebkit(300, 90)).toBe(30);
  });

  it('磁北 → 真北：磁北の方位 353°・偏角 −7.5° → 真北 345.5°', () => {
    expect(magneticToTrue(353, -7.5)).toBe(345.5);
  });

  it('真北 → 磁北は magneticToTrue の逆', () => {
    for (const az of [0, 75, 165, 255, 345]) {
      expect(magneticToTrue(trueToMagnetic(az, -7.3), -7.3)).toBeCloseTo(az, 9);
    }
  });

  it('センサーの値を真北に直す（磁北基準なら偏角を足す）', () => {
    expect(sensorToTrue(353, 'ios', -7.5)).toBe(345.5);
  });

  it('mod360', () => {
    expect(mod360(-15)).toBe(345);
    expect(mod360(360)).toBe(0);
    expect(mod360(725)).toBe(5);
  });
});

describe('ページの文面（copy.ts）', () => {
  it('2027 年の title に方角・方位角・節分の日付が入る', () => {
    const { title, description, faq } = buildCopy(2027);
    expect(title).toBe('恵方 2027｜恵方巻の方角は北北西やや北（345°）・節分は2月3日。コンパスで向きを合わせる');
    expect(description).toContain('2027年2月3日（水）');
    expect(faq.map((f) => f.q)).toEqual([
      '2027年の恵方はどっち？',
      '節分は毎年2月3日ではないの？',
      '恵方の方角はどうやって決まる？',
      'スマホのコンパスの方角とずれるのはなぜ？',
    ]);
  });

  it('節分が未公表の年は日付を出さず、発表待ちと書く', () => {
    const { title, description } = buildCopy(2028);
    expect(title).toContain('南南東やや南（165°）');
    expect(title).not.toContain('節分は');
    expect(description).toContain('2027年2月の暦要項の発表後');
  });

  it('効能・ご利益の断定や店の名前を書かない', () => {
    const src = [
      readFileSync(fileURLToPath(new URL('../app/eho/copy.ts', import.meta.url)), 'utf8'),
      readFileSync(fileURLToPath(new URL('../app/eho/page.tsx', import.meta.url)), 'utf8'),
    ].join('\n');
    for (const ng of ['ご利益', '運気が', '願いが叶', '縁起が良く', 'コンビニ', 'セブン', 'ローソン', 'ファミリーマート']) {
      expect(src).not.toContain(ng);
    }
  });

  it('年をページに直書きしない（title・FAQ は buildCopy から）', () => {
    const page = readFileSync(fileURLToPath(new URL('../app/eho/page.tsx', import.meta.url)), 'utf8');
    expect(page).not.toMatch(/恵方 20\d\d/);
  });
});

describe('公開の段階', () => {
  it('registry にあり、wip の間は一覧に出ない', () => {
    const t = tools.find((x) => x.slug === 'eho');
    expect(t).toBeDefined();
    if (t!.stage !== 'public') expect(publicTools.some((x) => x.slug === 'eho')).toBe(false);
  });

  it('page.tsx に robots: robotsFor("eho") がある', () => {
    const page = readFileSync(fileURLToPath(new URL('../app/eho/page.tsx', import.meta.url)), 'utf8');
    expect(page).toContain("robots: robotsFor('eho')");
  });
});
