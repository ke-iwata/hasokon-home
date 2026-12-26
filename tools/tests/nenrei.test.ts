import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { metadata } from '@/app/nenrei-keisan/page';
import {
  baseYearWarekiLabel,
  buildDay,
  faq,
  hatachi,
  hatachiFaq,
  hatachiFirstYear,
} from '@/app/nenrei-keisan/copy';
import { HOLIDAYS } from '@/lib/nissu-keisan';
import {
  ageAt,
  ageDetail,
  ageForBirthYear,
  calcNenrei,
  compareDate,
  daysBetween,
  daysInMonth,
  ERAS,
  eraYearLabel,
  formatDate,
  formatJa,
  fromWareki,
  GYAKUBIKI_MAX_AGE,
  gyakubikiTable,
  gradeRangeLabel,
  gradeTurningAge,
  HAYAMIHYO_BASE_YEAR,
  hatachiRows,
  SEIJINSHIKI_HINT,
  SEIJINSHIKI_LABEL,
  seijinNoHi,
  isLeapYear,
  isValidDate,
  isWarekiError,
  maxEraYear,
  monthAnniversary,
  nextBirthday,
  parseDate,
  schoolYears,
  sexagenary,
  TABLE_END_YEAR,
  toWareki,
  warekiTable,
  warekiYearLabelAt,
  warekiYearLabels,
  zodiac,
  type DateParts,
} from '@/lib/nenrei';

/**
 * 年齢計算・西暦⇔和暦変換のテスト（仕様: docs/features/nenrei-keisan.md）。
 *
 * 仕様書が「境界ケースを厚くする」と定めているところを重点的に見ている。
 * 誕生日当日／前日・2月29日生まれ・改元日・4月1日生まれの学年・過去の基準日。
 */

const d = (iso: string): DateParts => parseDate(iso) as DateParts;

/** base から days 日後の日付。通し検証で1日ずつ進めるために使う */
const fromDayOffset = (base: DateParts, days: number): DateParts => {
  const ms = Date.UTC(base.year, base.month - 1, base.day) + days * 86_400_000;
  const dt = new Date(ms);
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
};

describe('日付の基本', () => {
  it('うるう年を判定する（100年・400年の例外を含む）', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2025)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });

  it('月の日数を返す（2月はうるう年で変わる）', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(daysInMonth(2025, 4)).toBe(30);
    expect(daysInMonth(2025, 12)).toBe(31);
  });

  it('存在しない日付を弾く', () => {
    expect(isValidDate({ year: 2025, month: 2, day: 29 })).toBe(false);
    expect(isValidDate({ year: 2024, month: 2, day: 29 })).toBe(true);
    expect(isValidDate({ year: 2025, month: 13, day: 1 })).toBe(false);
    expect(isValidDate({ year: 2025, month: 4, day: 31 })).toBe(false);
  });

  it('parseDate は形式・実在の両方を見る', () => {
    expect(parseDate('2026-08-14')).toEqual({ year: 2026, month: 8, day: 14 });
    expect(parseDate('2026-8-14')).toBeNull();
    expect(parseDate('2025-02-29')).toBeNull();
    expect(parseDate('')).toBeNull();
  });

  it('formatDate は input[type=date] に渡せる形にする', () => {
    expect(formatDate({ year: 2026, month: 8, day: 4 })).toBe('2026-08-04');
    expect(formatJa({ year: 2026, month: 8, day: 4 })).toBe('2026年8月4日');
  });

  it('日数の差を出す（うるう日・年またぎを含む）', () => {
    expect(daysBetween(d('2026-01-01'), d('2026-01-02'))).toBe(1);
    expect(daysBetween(d('2024-02-28'), d('2024-03-01'))).toBe(2);
    expect(daysBetween(d('2025-02-28'), d('2025-03-01'))).toBe(1);
    expect(daysBetween(d('2025-12-31'), d('2026-01-01'))).toBe(1);
    // 逆向きは負になる
    expect(daysBetween(d('2026-01-02'), d('2026-01-01'))).toBe(-1);
  });

  it('日付を比較する', () => {
    expect(compareDate(d('2026-01-01'), d('2026-01-02'))).toBeLessThan(0);
    expect(compareDate(d('2026-01-02'), d('2026-01-02'))).toBe(0);
    expect(compareDate(d('2027-01-01'), d('2026-12-31'))).toBeGreaterThan(0);
  });
});

describe('西暦 → 和暦', () => {
  it('現行元号に変換する', () => {
    expect(toWareki(d('2026-08-14'))?.label).toBe('令和8年8月14日');
    expect(toWareki(d('2026-08-14'))?.short).toBe('R8.8.14');
  });

  it('元年は「元年」と書く', () => {
    expect(toWareki(d('2019-05-01'))?.label).toBe('令和元年5月1日');
    expect(toWareki(d('1989-01-08'))?.label).toBe('平成元年1月8日');
  });

  it('昭和から平成への改元日をまたぐ（1989-01-07 / 01-08）', () => {
    expect(toWareki(d('1989-01-07'))?.label).toBe('昭和64年1月7日');
    expect(toWareki(d('1989-01-08'))?.label).toBe('平成元年1月8日');
  });

  it('平成から令和への改元日をまたぐ（2019-04-30 / 05-01）', () => {
    expect(toWareki(d('2019-04-30'))?.label).toBe('平成31年4月30日');
    expect(toWareki(d('2019-05-01'))?.label).toBe('令和元年5月1日');
  });

  it('明治・大正・昭和の改元日をまたぐ', () => {
    expect(toWareki(d('1912-07-29'))?.label).toBe('明治45年7月29日');
    expect(toWareki(d('1912-07-30'))?.label).toBe('大正元年7月30日');
    expect(toWareki(d('1926-12-24'))?.label).toBe('大正15年12月24日');
    expect(toWareki(d('1926-12-25'))?.label).toBe('昭和元年12月25日');
  });

  it('明治より前は変換しない（旧暦のため）', () => {
    expect(toWareki(d('1868-01-24'))).toBeNull();
    expect(toWareki(d('1868-01-25'))?.label).toBe('明治元年1月25日');
  });

  it('新暦採用（1873-01-01）より前は lunisolar を立てる', () => {
    expect(toWareki(d('1872-12-31'))?.lunisolar).toBe(true);
    expect(toWareki(d('1873-01-01'))?.lunisolar).toBe(false);
  });
});

describe('和暦 → 西暦', () => {
  it('通常の和暦を西暦に直す', () => {
    expect(fromWareki('昭和', 45, 6, 1)).toEqual({ year: 1970, month: 6, day: 1 });
    expect(fromWareki('平成', 10, 5, 3)).toEqual({ year: 1998, month: 5, day: 3 });
    expect(fromWareki('令和', 1, 5, 1)).toEqual({ year: 2019, month: 5, day: 1 });
  });

  it('改元日の前後を取り違えない', () => {
    expect(fromWareki('昭和', 64, 1, 7)).toEqual({ year: 1989, month: 1, day: 7 });
    expect(fromWareki('平成', 31, 4, 30)).toEqual({ year: 2019, month: 4, day: 30 });
  });

  it('存在しない和暦は理由つきで返す（昭和64年1月8日）', () => {
    const result = fromWareki('昭和', 64, 1, 8);
    expect(isWarekiError(result)).toBe(true);
    if (isWarekiError(result)) {
      expect(result.error).toContain('存在しません');
      expect(result.error).toContain('平成');
    }
  });

  it('元号の開始前も弾く（明治元年1月1日）', () => {
    const result = fromWareki('明治', 1, 1, 1);
    expect(isWarekiError(result)).toBe(true);
    if (isWarekiError(result)) expect(result.error).toContain('1月25日');
  });

  it('平成32年のように改元後の年も弾く', () => {
    expect(isWarekiError(fromWareki('平成', 32, 1, 1))).toBe(true);
  });

  it('実在しない日付・扱えない元号・0年を弾く', () => {
    expect(isWarekiError(fromWareki('平成', 30, 2, 30))).toBe(true);
    expect(isWarekiError(fromWareki('慶応', 3, 1, 1))).toBe(true);
    expect(isWarekiError(fromWareki('令和', 0, 1, 1))).toBe(true);
  });

  it('往復しても元に戻る', () => {
    for (const iso of ['1912-07-30', '1926-12-25', '1989-01-08', '2019-05-01', '2026-08-14']) {
      const w = toWareki(d(iso));
      expect(w).not.toBeNull();
      expect(fromWareki(w!.era, w!.eraYear, w!.month, w!.day)).toEqual(d(iso));
    }
  });
});

describe('元号データと早見表', () => {
  it('元号は隙間なく連続する（前の元号の翌日が次の元号の初日）', () => {
    for (let i = 0; i < ERAS.length - 1; i++) {
      const end = d(ERAS[i].end as string);
      const nextStart = d(ERAS[i + 1].start);
      expect(daysBetween(end, nextStart)).toBe(1);
    }
  });

  it('現行元号だけが end を持たない', () => {
    expect(ERAS.filter((e) => !e.end)).toHaveLength(1);
    expect(ERAS[ERAS.length - 1].name).toBe('令和');
  });

  it('元号ごとの最終年が実際の年数と合う', () => {
    expect(maxEraYear(ERAS[0])).toBe(45); // 明治45年まで
    expect(maxEraYear(ERAS[1])).toBe(15); // 大正15年まで
    expect(maxEraYear(ERAS[2])).toBe(64); // 昭和64年まで
    expect(maxEraYear(ERAS[3])).toBe(31); // 平成31年まで
    expect(maxEraYear(ERAS[4])).toBe(TABLE_END_YEAR - 2019 + 1);
  });

  it('早見表は元年から最終年まで並ぶ', () => {
    const showa = warekiTable('昭和');
    expect(showa).toHaveLength(64);
    expect(showa[0]).toMatchObject({ label: '昭和元年', year: 1926 });
    expect(showa[44]).toMatchObject({ label: '昭和45年', year: 1970 });
    expect(showa[63]).toMatchObject({ label: '昭和64年', year: 1989 });
  });

  it('改元した年に「◯月◯日まで／から」の注記が付く', () => {
    expect(warekiTable('昭和')[63].note).toBe('1月7日まで');
    expect(warekiTable('平成')[0].note).toBe('1月8日から');
    expect(warekiTable('平成')[30].note).toBe('4月30日まで');
    expect(warekiTable('令和')[0].note).toBe('5月1日から');
    expect(warekiTable('明治')[44].note).toBe('7月29日まで');
  });

  it('新暦より前の年には旧暦の注記が付く', () => {
    const meiji = warekiTable('明治');
    expect(meiji[0].note).toContain('月日は旧暦'); // 明治元年
    expect(meiji[4].note).toContain('月日は旧暦'); // 明治5年
    expect(meiji[5].note ?? '').not.toContain('旧暦'); // 明治6年（1873年）から新暦
  });

  it('干支の欄が入る', () => {
    expect(warekiTable('令和')[7]).toMatchObject({ year: 2026, eto: '丙午', zodiac: '午' });
  });

  it('扱えない元号は空配列', () => {
    expect(warekiTable('慶応')).toEqual([]);
  });

  it('改元した西暦年は2つの和暦を返す', () => {
    expect(warekiYearLabels(1989)).toEqual(['昭和64年', '平成元年']);
    expect(warekiYearLabels(2019)).toEqual(['平成31年', '令和元年']);
    expect(warekiYearLabels(2026)).toEqual(['令和8年']);
    expect(warekiYearLabels(1800)).toEqual([]);
  });

  it('月まで見れば改元年でも和暦は1つに決まる', () => {
    expect(warekiYearLabelAt(1989, 1)).toBe('昭和64年');
    expect(warekiYearLabelAt(1989, 4)).toBe('平成元年');
    expect(warekiYearLabelAt(2019, 4)).toBe('平成31年');
    expect(warekiYearLabelAt(2019, 5)).toBe('令和元年');
    expect(warekiYearLabelAt(1800, 4)).toBeNull();
  });

  it('元年の表記だけ「元」にする', () => {
    expect(eraYearLabel('令和', 1)).toBe('令和元年');
    expect(eraYearLabel('令和', 2)).toBe('令和2年');
  });
});

describe('干支', () => {
  it('十二支は西暦年で決まる', () => {
    expect(zodiac(2024)).toBe('辰');
    expect(zodiac(2025)).toBe('巳');
    expect(zodiac(2026)).toBe('午');
    expect(zodiac(1988)).toBe('辰');
  });

  it('十干十二支は60年で一巡する', () => {
    expect(sexagenary(2026)).toBe('丙午');
    expect(sexagenary(1966)).toBe('丙午');
    expect(sexagenary(1989)).toBe('己巳');
    expect(sexagenary(1980)).toBe('庚申');
    for (const year of [1901, 1955, 2003, 2026]) {
      expect(sexagenary(year)).toBe(sexagenary(year + 60));
    }
  });
});

describe('満年齢', () => {
  it('誕生日の当日に1つ増える（前日はまだ増えない）', () => {
    const birth = d('1990-08-14');
    expect(ageAt(birth, d('2026-08-13'))).toBe(35);
    expect(ageAt(birth, d('2026-08-14'))).toBe(36);
    expect(ageAt(birth, d('2026-08-15'))).toBe(36);
  });

  it('生まれた日は0歳', () => {
    expect(ageAt(d('2026-08-14'), d('2026-08-14'))).toBe(0);
  });

  it('月をまたぐ前は増えない', () => {
    expect(ageAt(d('2000-12-31'), d('2026-01-01'))).toBe(25);
    expect(ageAt(d('2000-01-01'), d('2025-12-31'))).toBe(25);
  });

  it('2月29日生まれは、平年は3月1日に増える（2月28日はまだ増えない）', () => {
    const birth = d('2000-02-29');
    expect(ageAt(birth, d('2025-02-28'))).toBe(24);
    expect(ageAt(birth, d('2025-03-01'))).toBe(25);
    // うるう年は2月29日に増える
    expect(ageAt(birth, d('2024-02-28'))).toBe(23);
    expect(ageAt(birth, d('2024-02-29'))).toBe(24);
  });

  it('基準日を過去にすると、その時点の年齢になる', () => {
    const birth = d('1990-08-14');
    expect(ageAt(birth, d('2000-01-01'))).toBe(9);
    expect(ageAt(birth, d('1991-08-14'))).toBe(1);
  });
});

describe('次の誕生日', () => {
  it('誕生日までの日数を出す', () => {
    const next = nextBirthday(d('1990-08-20'), d('2026-08-14'));
    expect(next.days).toBe(6);
    expect(next.isToday).toBe(false);
    expect(next.age).toBe(36);
    expect(formatDate(next.date)).toBe('2026-08-20');
  });

  it('誕生日を過ぎていれば翌年になる', () => {
    const next = nextBirthday(d('1990-08-10'), d('2026-08-14'));
    expect(formatDate(next.date)).toBe('2027-08-10');
    expect(next.days).toBe(361);
    expect(next.age).toBe(37);
  });

  it('当日は0日で isToday が立つ', () => {
    const next = nextBirthday(d('1990-08-14'), d('2026-08-14'));
    expect(next.days).toBe(0);
    expect(next.isToday).toBe(true);
    expect(next.age).toBe(36);
  });

  it('2月29日生まれは、平年には3月1日へ繰り下がる', () => {
    const common = nextBirthday(d('2000-02-29'), d('2025-02-20'));
    expect(formatDate(common.date)).toBe('2025-03-01');
    expect(common.shifted).toBe(true);

    const leap = nextBirthday(d('2000-02-29'), d('2024-02-20'));
    expect(formatDate(leap.date)).toBe('2024-02-29');
    expect(leap.shifted).toBe(false);
  });

  it('年をまたぐ場合も正しく日数を出す', () => {
    const next = nextBirthday(d('1990-01-05'), d('2025-12-31'));
    expect(formatDate(next.date)).toBe('2026-01-05');
    expect(next.days).toBe(5);
  });
});

describe('学年の目安', () => {
  it('4月2日生まれと4月1日生まれで学年が1つずれる', () => {
    const later = schoolYears(d('2018-04-02'));
    const earlier = schoolYears(d('2019-04-01'));
    // 同じ学年（2018年度）に入る
    expect(later.cohortYear).toBe(2018);
    expect(earlier.cohortYear).toBe(2018);
    expect(later.milestones[0].year).toBe(2025);
    expect(earlier.milestones[0].year).toBe(2025);

    // 1日違いの4月2日生まれは次の学年
    const nextGrade = schoolYears(d('2019-04-02'));
    expect(nextGrade.cohortYear).toBe(2019);
    expect(nextGrade.milestones[0].year).toBe(2026);
  });

  it('1月1日〜4月1日生まれを早生まれとする', () => {
    expect(schoolYears(d('2019-01-01')).hayaumare).toBe(true);
    expect(schoolYears(d('2019-03-31')).hayaumare).toBe(true);
    expect(schoolYears(d('2019-04-01')).hayaumare).toBe(true);
    expect(schoolYears(d('2019-04-02')).hayaumare).toBe(false);
    expect(schoolYears(d('2019-12-31')).hayaumare).toBe(false);
  });

  it('入学・卒業の節目が学校教育法の年限どおりに並ぶ', () => {
    const s = schoolYears(d('2018-04-02'));
    expect(s.milestones.map((m) => [m.label, m.year, m.month])).toEqual([
      ['小学校 入学', 2025, 4],
      ['小学校 卒業', 2031, 3],
      ['中学校 入学', 2031, 4],
      ['中学校 卒業', 2034, 3],
      ['高校 入学', 2034, 4],
      ['高校 卒業', 2037, 3],
      ['大学 入学（現役）', 2037, 4],
      ['二十歳のつどい（成人式）', 2039, 1],
      ['大学 卒業（4年制）', 2041, 3],
    ]);
  });

  it('表示は西暦と和暦を併記する', () => {
    expect(schoolYears(d('2018-04-02')).milestones[0].text).toBe('2025年（令和7年）4月');
  });

  it('改元をまたぐ年でも和暦が正しく付く', () => {
    // 2012年4月2日生まれ → 2019年4月に小学校入学（平成31年4月。令和は5月から）
    expect(schoolYears(d('2012-04-02')).milestones[0].text).toBe('2019年（平成31年）4月');
  });

  it('2月29日生まれは早生まれとして扱う', () => {
    const s = schoolYears(d('2020-02-29'));
    expect(s.hayaumare).toBe(true);
    expect(s.cohortYear).toBe(2019);
  });
});

describe('calcNenrei（まとめ）', () => {
  it('生年月日と基準日から一式を返す', () => {
    const result = calcNenrei(d('1990-08-20'), d('2026-08-14'));
    expect(result).not.toBeNull();
    expect(result?.age).toBe(35);
    expect(result?.birthWareki?.label).toBe('平成2年8月20日');
    expect(result?.zodiac).toBe('午');
    expect(result?.eto).toBe('庚午');
    expect(result?.nextBirthday.days).toBe(6);
    expect(result?.livedDays).toBe(13143);
    expect(result?.school.cohortYear).toBe(1990);
  });

  it('生まれた日の曜日を返す', () => {
    // 2026年8月14日は金曜日
    expect(calcNenrei(d('2026-08-14'), d('2026-08-14'))?.birthWeekday).toBe('金');
  });

  it('基準日が生年月日より前なら null（未来の生年月日は計算しない）', () => {
    expect(calcNenrei(d('2030-01-01'), d('2026-08-14'))).toBeNull();
  });

  it('生年月日と基準日が同じ日なら0歳・0日', () => {
    const result = calcNenrei(d('2026-08-14'), d('2026-08-14'));
    expect(result?.age).toBe(0);
    expect(result?.livedDays).toBe(0);
    expect(result?.nextBirthday.isToday).toBe(true);
  });

  it('明治より前の生年月日は和暦を出さない（旧暦のため）', () => {
    const result = calcNenrei(d('1860-01-01'), d('1900-01-01'));
    expect(result?.birthWareki).toBeNull();
    expect(result?.age).toBe(40);
  });
});

/**
 * ここから下は年齢早見表まわり（仕様: docs/features/nenrei-hayamihyo-seo.md）。
 *
 * 満◯歳◯ヶ月の境界（誕生日当日・月末生まれ・うるう年2/29）と、
 * 早見表の基準年が古びていないかを見張る。
 */

describe('月の応当日（monthAnniversary）', () => {
  it('0ヶ月後は生年月日そのもの', () => {
    expect(monthAnniversary(d('1990-05-15'), 0)).toEqual(d('1990-05-15'));
  });

  it('同じ日を応当日にして月をまたぐ', () => {
    expect(monthAnniversary(d('1990-05-15'), 1)).toEqual(d('1990-06-15'));
    expect(monthAnniversary(d('1990-05-15'), 12)).toEqual(d('1991-05-15'));
    expect(monthAnniversary(d('1990-05-15'), 19)).toEqual(d('1991-12-15'));
  });

  it('31日生まれで応当日が無い月は、翌月1日に繰り下がる（民法143条2項ただし書き）', () => {
    // 1月31日の1ヶ月後は2月31日＝存在しない。2月28日の終了時に満了するので3月1日から1ヶ月
    expect(monthAnniversary(d('2026-01-31'), 1)).toEqual(d('2026-03-01'));
    expect(monthAnniversary(d('2026-01-31'), 2)).toEqual(d('2026-03-31'));
    // 4月・6月・9月・11月は30日までなので同じ繰り下がりが起きる
    expect(monthAnniversary(d('2026-03-31'), 1)).toEqual(d('2026-05-01'));
    expect(monthAnniversary(d('2026-08-31'), 1)).toEqual(d('2026-10-01'));
  });

  it('うるう年の2月29日には応当日がある（平年は3月1日）', () => {
    expect(monthAnniversary(d('2024-01-31'), 1)).toEqual(d('2024-03-01'));
    expect(monthAnniversary(d('2024-02-29'), 12)).toEqual(d('2025-03-01'));
    expect(monthAnniversary(d('2024-02-29'), 48)).toEqual(d('2028-02-29'));
  });

  it('12月をまたいで年が繰り上がる', () => {
    expect(monthAnniversary(d('2026-12-15'), 1)).toEqual(d('2027-01-15'));
    expect(monthAnniversary(d('2026-11-30'), 1)).toEqual(d('2026-12-30'));
  });
});

describe('満◯歳◯ヶ月（ageDetail）', () => {
  it('誕生日当日は◯歳0ヶ月0日', () => {
    expect(ageDetail(d('1990-05-15'), d('2026-05-15'))).toEqual({
      years: 36,
      months: 0,
      days: 0,
      totalMonths: 432,
    });
  });

  it('誕生日の前日はまだ増えない（11ヶ月と数日）', () => {
    const detail = ageDetail(d('1990-05-15'), d('2026-05-14'));
    expect(detail?.years).toBe(35);
    expect(detail?.months).toBe(11);
    expect(detail?.days).toBe(29);
  });

  it('応当日の前日と当日で月数が変わる', () => {
    expect(ageDetail(d('1990-05-15'), d('2026-08-14'))?.months).toBe(2);
    expect(ageDetail(d('1990-05-15'), d('2026-08-14'))?.days).toBe(30);
    expect(ageDetail(d('1990-05-15'), d('2026-08-15'))?.months).toBe(3);
    expect(ageDetail(d('1990-05-15'), d('2026-08-15'))?.days).toBe(0);
  });

  it('生まれた日そのものは0歳0ヶ月0日', () => {
    expect(ageDetail(d('2026-08-18'), d('2026-08-18'))).toEqual({
      years: 0,
      months: 0,
      days: 0,
      totalMonths: 0,
    });
  });

  it('乳児は通算月数（生後◯ヶ月）で引ける', () => {
    expect(ageDetail(d('2026-01-10'), d('2026-08-09'))?.totalMonths).toBe(6);
    expect(ageDetail(d('2026-01-10'), d('2026-08-10'))?.totalMonths).toBe(7);
  });

  it('31日生まれは翌月1日に月数が増える（2月28日はまだ0ヶ月）', () => {
    expect(ageDetail(d('2026-01-31'), d('2026-02-28'))?.totalMonths).toBe(0);
    expect(ageDetail(d('2026-01-31'), d('2026-02-28'))?.days).toBe(28);
    expect(ageDetail(d('2026-01-31'), d('2026-03-01'))?.totalMonths).toBe(1);
    expect(ageDetail(d('2026-01-31'), d('2026-03-01'))?.days).toBe(0);
  });

  it('2月29日生まれは平年の3月1日に年齢と月数が増える', () => {
    expect(ageDetail(d('2024-02-29'), d('2025-02-28'))).toEqual({
      years: 0,
      months: 11,
      days: 30,
      totalMonths: 11,
    });
    expect(ageDetail(d('2024-02-29'), d('2025-03-01'))).toEqual({
      years: 1,
      months: 0,
      days: 0,
      totalMonths: 12,
    });
    // うるう年は応当日そのもので増える
    expect(ageDetail(d('2024-02-29'), d('2028-02-29'))?.years).toBe(4);
  });

  it('基準日が生年月日より前なら null', () => {
    expect(ageDetail(d('2026-08-18'), d('2026-08-17'))).toBeNull();
  });

  it('years は ageAt と必ず一致し、端数は応当日の区間に収まる（通し検証）', () => {
    // 月末生まれ・うるう日生まれ・改元日生まれを含む生年月日で、
    // 生後 12000 日ぶん（約33年）を1日ずつ確かめる。
    // expect をループの中で回すと1万件単位で遅くなるので、破れた条件だけを集めて最後に見る
    const births = ['1990-05-15', '2024-02-29', '2026-01-31', '1926-12-25', '2000-06-30'];
    const broken: string[] = [];

    for (const iso of births) {
      const birth = d(iso);
      for (let offset = 0; offset <= 12_000; offset += 1) {
        const base = fromDayOffset(birth, offset);
        const detail = ageDetail(birth, base);
        const at = `${iso} + ${offset}日（${formatDate(base)}）`;
        if (detail === null) {
          broken.push(`${at}: null が返った`);
          continue;
        }
        if (detail.years !== ageAt(birth, base)) broken.push(`${at}: years が ageAt と違う`);
        if (detail.months < 0 || detail.months > 11) broken.push(`${at}: months が 0〜11 の外`);
        if (detail.totalMonths !== detail.years * 12 + detail.months) {
          broken.push(`${at}: totalMonths が years/months と合わない`);
        }
        if (detail.days < 0) broken.push(`${at}: days が負`);
        // 端数の日数は「直前の応当日から基準日まで」で、次の応当日には届かない
        if (compareDate(monthAnniversary(birth, detail.totalMonths), base) > 0) {
          broken.push(`${at}: 応当日を先取りしている`);
        }
        if (compareDate(monthAnniversary(birth, detail.totalMonths + 1), base) <= 0) {
          broken.push(`${at}: 次の応当日を過ぎているのに数えていない`);
        }
      }
    }

    expect(broken.slice(0, 5)).toEqual([]);
  });
});

/** 実行環境のローカル日付 'YYYY-MM-DD'（furusato-tax-year.test.ts・post-effective-copy.test.ts と同じ判定） */
function todayYmd(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * その日に `HAYAMIHYO_BASE_YEAR` として許す年。ふだんは今年だけで、
 * 12-20〜12-31 は翌年も許す（年末に来年版の早見表を前倒しで出せるように）。
 * ふるさと納税の `DEFAULT_TAX_YEAR` は 12/31 まで今年分が正しいので、この幅を使わない。
 *
 * 仕様: docs/features/nenmatagi-2027-rollover.md の A
 */
function allowedHayamihyoBaseYears(ymd: string): number[] {
  const year = Number(ymd.slice(0, 4));
  return ymd.slice(5) >= '12-20' ? [year, year + 1] : [year];
}

describe('年齢早見表の基準年', () => {
  /**
   * 【このテストが落ちたら】`lib/nenrei.ts` の `HAYAMIHYO_BASE_YEAR` を今年に直す。
   * title の「【◯年版】」も本文も表も FAQ も、この定数から作られるのでここだけで済む。
   */
  it('HAYAMIHYO_BASE_YEAR が今年と一致する（12-20〜12-31 は翌年も可）', () => {
    const today = todayYmd();
    expect(
      allowedHayamihyoBaseYears(today),
      `${today} です。tools/lib/nenrei.ts の HAYAMIHYO_BASE_YEAR（いま ${HAYAMIHYO_BASE_YEAR}）を上げてください` +
        '（docs/features/nenmatagi-2027-rollover.md。本番への反映はリリースで行う）',
    ).toContain(HAYAMIHYO_BASE_YEAR);
  });

  it('許す年の境界：12-19 は今年のみ、12-20 と 12-31 は今年か翌年、1-01 は今年のみ', () => {
    expect(allowedHayamihyoBaseYears('2026-12-19')).toEqual([2026]);
    expect(allowedHayamihyoBaseYears('2026-12-20')).toEqual([2026, 2027]);
    expect(allowedHayamihyoBaseYears('2026-12-31')).toEqual([2026, 2027]);
    expect(allowedHayamihyoBaseYears('2027-01-01')).toEqual([2027]);
    // 元日に去年のままなら落ちる、は変えない
    expect(allowedHayamihyoBaseYears('2027-01-01')).not.toContain(2026);
  });

  it('todayYmd はローカル日付で数える（UTC の CI では 09:00 JST から翌日になる）', () => {
    expect(todayYmd(new Date(2026, 11, 20, 0, 0, 0))).toBe('2026-12-20');
    expect(todayYmd(new Date(2027, 0, 1, 0, 0, 0))).toBe('2027-01-01');
  });

  it('早見表の掲載上限は基準年より先まである（表の末尾に達したら TABLE_END_YEAR を伸ばす）', () => {
    expect(TABLE_END_YEAR).toBeGreaterThan(HAYAMIHYO_BASE_YEAR);
  });
});

describe('生まれ年→年齢（ageForBirthYear）', () => {
  it('誕生日を迎えた人と、まだの人の2つを返す', () => {
    expect(ageForBirthYear(1990, 2026)).toEqual({ after: 36, before: 35 });
    expect(ageForBirthYear(2008, 2026)).toEqual({ after: 18, before: 17 });
  });

  it('基準年生まれは0歳のみ（誕生日前の年齢は無い）', () => {
    expect(ageForBirthYear(2026, 2026)).toEqual({ after: 0, before: null });
  });

  it('基準年より後に生まれる年は null（早見表では「—」にする）', () => {
    expect(ageForBirthYear(2027, 2026)).toBeNull();
    expect(ageForBirthYear(2040, 2026)).toBeNull();
  });

  it('和暦の早見表の行と突き合わせても合う（昭和45年生まれは56歳）', () => {
    const showa45 = warekiTable('昭和').find((row) => row.eraYear === 45);
    expect(showa45?.year).toBe(1970);
    expect(ageForBirthYear(showa45?.year as number, 2026)?.after).toBe(56);
  });
});

describe('逆引き早見表（gyakubikiTable）', () => {
  const rows = gyakubikiTable(2026);

  it('0歳から100歳まで載る', () => {
    expect(rows).toHaveLength(GYAKUBIKI_MAX_AGE + 1);
    expect(rows[0].age).toBe(0);
    expect(rows[rows.length - 1].age).toBe(GYAKUBIKI_MAX_AGE);
  });

  it('18歳は2008年生まれ（誕生日後）と2007年生まれ（誕生日前）', () => {
    const row = rows.find((r) => r.age === 18);
    expect(row?.bornAfter).toBe(2008);
    expect(row?.bornAfterWareki).toBe('平成20年');
    expect(row?.bornBefore).toBe(2007);
    expect(row?.bornBeforeWareki).toBe('平成19年');
  });

  it('20歳は2006年・2005年生まれ', () => {
    const row = rows.find((r) => r.age === 20);
    expect(row?.bornAfter).toBe(2006);
    expect(row?.bornBefore).toBe(2005);
  });

  it('0歳は基準年生まれと前年生まれ', () => {
    expect(rows[0].bornAfter).toBe(2026);
    expect(rows[0].bornAfterWareki).toBe('令和8年');
    expect(rows[0].bornBefore).toBe(2025);
  });

  it('改元のあった年は和暦を2つ並べる（隠さない）', () => {
    const heisei1 = rows.find((r) => r.bornAfter === 1989);
    expect(heisei1?.bornAfterWareki).toBe('昭和64年・平成元年');
    const reiwa1 = rows.find((r) => r.bornAfter === 2019);
    expect(reiwa1?.bornAfterWareki).toBe('平成31年・令和元年');
  });

  it('年齢と生まれ年の関係が全行で保たれる（ageForBirthYear と往復する）', () => {
    for (const row of rows) {
      expect(row.bornAfter).toBe(2026 - row.age);
      expect(row.bornBefore).toBe(row.bornAfter - 1);
      expect(ageForBirthYear(row.bornAfter, 2026)?.after).toBe(row.age);
      expect(ageForBirthYear(row.bornBefore, 2026)?.before).toBe(row.age);
    }
  });

  it('明治より前まで遡る年は和暦が空になる（旧暦なので出さない）', () => {
    const old = gyakubikiTable(2026, 200);
    expect(old.find((r) => r.bornAfter === 1867)?.bornAfterWareki).toBe('');
    expect(old.find((r) => r.bornAfter === 1868)?.bornAfterWareki).toBe('明治元年');
  });
});

describe('calcNenrei に満◯歳◯ヶ月が入る', () => {
  it('age と detail.years が一致し、月・日の端数も返る', () => {
    const result = calcNenrei(d('1990-05-15'), d('2026-08-18'));
    expect(result?.age).toBe(36);
    expect(result?.detail).toEqual({ years: 36, months: 3, days: 3, totalMonths: 435 });
  });
});

/**
 * 「◯年度に18歳になる学年」は年齢の計算から組み立てる（式を文字列に直書きしていて1年ずれた）。
 *
 * 年齢は誕生日の前日の終了時に増える。`ageAt()` は誕生日の当日から1つ増やす数え方なので、
 * 「年度の初めの時点」＝3月31日の終了時は `ageAt(birth, 4月1日)`、
 * 「年度末の終了時」は `ageAt(birth, 翌年4月1日)` で見る（4月1日生まれが前の学年に入る理由）。
 *
 * 仕様: docs/features/kokai-tool-seikaku-2026-10.md の 3
 */
describe('その年度に18歳になる学年（gradeTurningAge）', () => {
  const baseYear = HAYAMIHYO_BASE_YEAR;
  const grade = gradeTurningAge(18, baseYear);
  const startOfFy = { year: baseYear, month: 4, day: 1 };
  const endOfFy = { year: baseYear + 1, month: 4, day: 1 };

  it('2026年度は 2008年4月2日〜2009年4月1日生まれ（2008年度生まれ）', () => {
    const g = gradeTurningAge(18, 2026);
    expect(g.from).toEqual({ year: 2008, month: 4, day: 2 });
    expect(g.to).toEqual({ year: 2009, month: 4, day: 1 });
    expect(g.cohortYear).toBe(2008);
    expect(gradeRangeLabel(g)).toBe('2008年4月2日〜2009年4月1日生まれ');
  });

  it('学年の両端は、年度の初めに17歳・年度末の終了時に18歳', () => {
    for (const birth of [grade.from, grade.to]) {
      expect(ageAt(birth, startOfFy), formatJa(birth)).toBe(17);
      expect(ageAt(birth, endOfFy), formatJa(birth)).toBe(18);
    }
  });

  it('学年の外側（1日前・1日後の生まれ）は入らない', () => {
    // 1日早い生まれは年度の初めにもう18歳
    expect(ageAt({ year: grade.from.year, month: 4, day: 1 }, startOfFy)).toBe(18);
    // 1日遅い生まれは年度末の終了時にまだ17歳
    expect(ageAt({ year: grade.to.year, month: 4, day: 2 }, endOfFy)).toBe(17);
  });

  it('学年の数え方は schoolYears と同じ', () => {
    expect(schoolYears(grade.from).cohortYear).toBe(grade.cohortYear);
    expect(schoolYears(grade.to).cohortYear).toBe(grade.cohortYear);
  });
});

describe('年齢計算ページの年の直書き（基準年に追随する文言）', () => {
  /**
   * 【このテストが落ちたら】app/nenrei-keisan/ の文言に基準年の値が直書きされている。
   * `baseYear`・`baseYearWarekiLabel`・`zodiac(baseYear)`・`sexagenary(baseYear)` から組み立てる。
   * 改元の年（2019年・1989年など）のように年が変わっても正しい年はここでは見ない。
   *
   * 仕様: docs/features/nenmatagi-2027-rollover.md の B
   */
  const dir = resolve(__dirname, '../app/nenrei-keisan');
  const sources = ['page.tsx', 'copy.ts'].map((f) => ({
    file: f,
    text: readFileSync(resolve(dir, f), 'utf8'),
  }));

  /** 基準年に追随すべき値（定数から組み立てていればソースには出てこない） */
  function followingValues(year: number): string[] {
    return [
      `${year}年は`,
      `${year}年なら`,
      `${year}年です`,
      ...warekiYearLabels(year),
      sexagenary(year),
      `${zodiac(year)}年です`,
    ];
  }

  it('page.tsx・copy.ts のソースに基準年の値が直書きされていない', () => {
    const found: string[] = [];
    for (const { file, text } of sources) {
      for (const v of followingValues(HAYAMIHYO_BASE_YEAR)) {
        if (text.includes(v)) found.push(`${file}: 「${v}」`);
      }
    }
    expect(found).toEqual([]);
  });

  it('組み立てた description と FAQ に基準年の値が入っている', () => {
    const y = HAYAMIHYO_BASE_YEAR;
    const wareki = warekiYearLabels(y).at(-1) as string;
    expect(baseYearWarekiLabel).toBe(wareki);
    expect(metadata.description).toContain(`「${wareki}は西暦何年」`);

    const seireki = faq.find((f) => f.q.endsWith('は西暦何年ですか？'));
    expect(seireki?.q).toBe(`${wareki}は西暦何年ですか？`);
    expect(seireki?.a.startsWith(`${y}年です。`)).toBe(true);

    const eto = faq.find((f) => f.q.startsWith('干支（えと）'));
    expect(eto?.a).toContain(`${y}年は${zodiac(y)}年です`);
    expect(eto?.a).toContain(`${y}年なら${sexagenary(y)}`);
  });

  it('JSON-LD の FAQPage も同じ配列から作られる（page.tsx で faq を作り直していない）', () => {
    const page = sources.find((s) => s.file === 'page.tsx')!.text;
    expect(page).toMatch(/import \{[^}]*\bfaq\b[^}]*\} from '\.\/copy'/);
    expect(page).not.toMatch(/const faq\s*=/);
  });

  it('2027 年に上げると「令和9年は西暦何年」「2027年は未年」「丁未」になる', () => {
    expect(warekiYearLabels(2027).at(-1)).toBe('令和9年');
    expect(zodiac(2027)).toBe('未');
    expect(sexagenary(2027)).toBe('丁未');
    // 2026 年（いまの値）の組み合わせも確かめておく
    expect(warekiYearLabels(2026).at(-1)).toBe('令和8年');
    expect(sexagenary(2026)).toBe('丙午');
  });
});

/**
 * 二十歳のつどい（成人式）。仕様: docs/features/nenrei-hatachi-no-tsudoi.md
 * 期待値は仕様書の表（2026-12-26 に手で検算したもの）。
 */
describe('成人の日（seijinNoHi）', () => {
  it('2000年以降は1月の第2月曜日', () => {
    expect(seijinNoHi(2026)).toEqual(d('2026-01-12'));
    expect(seijinNoHi(2027)).toEqual(d('2027-01-11'));
    expect(seijinNoHi(2028)).toEqual(d('2028-01-10'));
    expect(seijinNoHi(2029)).toEqual(d('2029-01-08'));
    expect(seijinNoHi(2030)).toEqual(d('2030-01-14'));
    expect(seijinNoHi(2000)).toEqual(d('2000-01-10'));
  });

  it('祝日の表（nissu-keisan の HOLIDAYS）の成人の日と一致する', () => {
    const listed = HOLIDAYS.filter((h) => h.name === '成人の日');
    expect(listed.length).toBeGreaterThanOrEqual(4);
    for (const h of listed) {
      const y = Number(h.date.slice(0, 4));
      expect(formatDate(seijinNoHi(y) as DateParts), h.date).toBe(h.date);
    }
  });

  it('どの年も月曜日で、8日〜14日に入る（2000年以降）', () => {
    for (let y = 2000; y <= 2100; y++) {
      const day = seijinNoHi(y) as DateParts;
      expect(day.month).toBe(1);
      expect(day.day).toBeGreaterThanOrEqual(8);
      expect(day.day).toBeLessThanOrEqual(14);
      expect(new Date(Date.UTC(y, 0, day.day)).getUTCDay(), String(y)).toBe(1);
    }
  });

  it('1949〜1999年は1月15日、1948年以前は null（例外を投げない）', () => {
    expect(seijinNoHi(1999)).toEqual(d('1999-01-15'));
    expect(seijinNoHi(1949)).toEqual(d('1949-01-15'));
    expect(seijinNoHi(1948)).toBeNull();
    expect(seijinNoHi(1900)).toBeNull();
  });
});

describe('学年の目安の「二十歳のつどい（成人式）」の行', () => {
  const seijin = (iso: string) =>
    schoolYears(d(iso)).milestones.find((m) => m.label === SEIJINSHIKI_LABEL);
  const ymd = (m: ReturnType<typeof seijin>) =>
    m ? formatDate({ year: m.year, month: m.month, day: m.day as number }) : null;

  it('4/1 と 4/2 の境目で1年ずれる', () => {
    expect(ymd(seijin('2006-04-02'))).toBe('2027-01-11');
    expect(ymd(seijin('2007-04-01'))).toBe('2027-01-11');
    expect(ymd(seijin('2007-04-02'))).toBe('2028-01-10');
  });

  it('早生まれの多くは式の時点で19歳。成人の日までに誕生日を迎える1月上旬生まれは20歳', () => {
    const shiki = d('2027-01-11');
    expect(ageAt(d('2007-01-01'), shiki)).toBe(20);
    expect(ageAt(d('2007-01-10'), shiki)).toBe(20);
    expect(ageAt(d('2007-01-11'), shiki)).toBe(20); // 成人の日が誕生日
    expect(ageAt(d('2007-01-12'), shiki)).toBe(19);
    expect(ageAt(d('2007-04-01'), shiki)).toBe(19);
  });

  it('「早生まれは全員19歳」と書かない（1月上旬生まれの例外を書く）', () => {
    const texts = [SEIJINSHIKI_HINT, hatachiFaq()[0].a];
    for (const f of ['page.tsx', 'copy.ts']) {
      texts.push(readFileSync(resolve(__dirname, '../app/nenrei-keisan', f), 'utf8'));
    }
    for (const text of texts) {
      expect(text).toContain('早生まれ');
      expect(text).toMatch(/早生まれ[^。]*の多くは/);
      expect(text).toContain('1月上旬生まれ');
      expect(text).not.toMatch(/早生まれ[^。]*の人は、?式の時点/);
    }
  });

  it('text は「2027年（令和9年）1月11日（月・祝）」の形', () => {
    expect(seijin('2006-04-02')?.text).toBe('2027年（令和9年）1月11日（月・祝）');
    expect(seijin('2006-04-02')?.day).toBe(11);
  });

  it('入学・卒業の行は day を持たない（今のまま）', () => {
    const others = schoolYears(d('2006-04-02')).milestones.filter(
      (m) => m.label !== SEIJINSHIKI_LABEL,
    );
    expect(others).toHaveLength(8);
    for (const m of others) expect(m.day).toBeUndefined();
  });

  it('古い生まれは1月15日・第2月曜日の境目どおり', () => {
    expect(ymd(seijin('1970-05-01'))).toBe('1991-01-15');
    expect(ymd(seijin('1978-04-02'))).toBe('1999-01-15');
    expect(ymd(seijin('1979-04-02'))).toBe('2000-01-10');
  });

  it('1989年1月15日は平成元年（改元の年も日まで見て和暦を決める）', () => {
    expect(seijin('1968-05-01')?.text).toBe('1989年（平成元年）1月15日（日・祝）');
  });

  it('1927年度以前の生まれは成人式の行が無く、ほかの8行は今のまま', () => {
    const s = schoolYears(d('1927-05-01'));
    expect(s.milestones.find((m) => m.label === SEIJINSHIKI_LABEL)).toBeUndefined();
    expect(s.milestones).toHaveLength(8);
    // 1928年度の生まれ（1949年の成人の日）からは出る
    expect(ymd(seijin('1928-05-01'))).toBe('1949-01-15');
  });
});

describe('成人式の早見表（hatachiRows）', () => {
  it('2026-12-26 のビルドなら 2027〜2030 の4行（仕様書の表）', () => {
    const rows = hatachiRows(d('2026-12-26'));
    expect(rows.map((r) => [r.dayLabel, r.rangeLabel, r.warekiRangeLabel])).toEqual([
      ['2027年1月11日（月）', '2006年4月2日〜2007年4月1日', '平成18年4月2日〜平成19年4月1日'],
      ['2028年1月10日（月）', '2007年4月2日〜2008年4月1日', '平成19年4月2日〜平成20年4月1日'],
      ['2029年1月8日（月）', '2008年4月2日〜2009年4月1日', '平成20年4月2日〜平成21年4月1日'],
      ['2030年1月14日（月）', '2009年4月2日〜2010年4月1日', '平成21年4月2日〜平成22年4月1日'],
    ]);
  });

  it('成人の日の当日は含み、翌日からは翌年が先頭', () => {
    expect(formatDate(hatachiRows(d('2027-01-11'))[0].day)).toBe('2027-01-11');
    expect(formatDate(hatachiRows(d('2027-01-12'))[0].day)).toBe('2028-01-10');
    expect(formatDate(hatachiRows(d('2027-01-01'))[0].day)).toBe('2027-01-11');
    for (const iso of ['2026-12-26', '2027-01-11', '2027-01-12']) {
      expect(hatachiRows(d(iso))).toHaveLength(4);
    }
  });
});

describe('年齢計算ページの成人式の節・FAQ（ビルド日から組み立てる）', () => {
  it('先頭の行の成人の日はビルド日以後', () => {
    expect(compareDate(hatachi[0].day, buildDay)).toBeGreaterThanOrEqual(0);
    expect(hatachi).toHaveLength(4);
    expect(hatachiFirstYear).toBe(hatachi[0].day.year);
  });

  it('FAQ 1 の年と範囲は早見表の先頭と一致し、2問とも faq（＝FAQPage）に入っている', () => {
    const [q1, q2] = hatachiFaq();
    expect(q1.q).toBe(`${hatachiFirstYear}年の成人式（二十歳のつどい）は何年生まれ？`);
    expect(q1.a.startsWith(`${hatachi[0].rangeLabel}生まれの人です`)).toBe(true);
    expect(q1.a).toContain(hatachi[0].dayLabel);
    expect(q1.a).toContain('19歳');
    expect(faq).toContainEqual(q1);
    expect(faq).toContainEqual(q2);
  });

  it('2026-12-26 の行で組むと仕様書の文になる', () => {
    const [q1] = hatachiFaq(hatachiRows(d('2026-12-26')));
    expect(q1.q).toBe('2027年の成人式（二十歳のつどい）は何年生まれ？');
    expect(q1.a).toContain('2006年4月2日〜2007年4月1日生まれの人です');
    expect(q1.a).toContain('2027年の成人の日は2027年1月11日（月）です');
  });

  it('page.tsx・copy.ts に成人式の年・日付を直書きしていない', () => {
    const dir = resolve(__dirname, '../app/nenrei-keisan');
    for (const f of ['page.tsx', 'copy.ts']) {
      const text = readFileSync(resolve(dir, f), 'utf8');
      for (const row of hatachiRows(d('2026-12-26'))) {
        expect(text, f).not.toContain(row.dayLabel);
        expect(text, f).not.toContain(row.rangeLabel);
        expect(text, f).not.toContain(`${row.day.year}年の成人式`);
      }
    }
  });

  it('description に成人式の年が入り、title は変わらない', () => {
    expect(metadata.description).toContain('成人式（二十歳のつどい）の年');
    expect(String(metadata.title)).not.toContain('成人式');
  });
});
