import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  JAPAN_TZ,
  MINUTE_MS,
  SLOTS_PER_DAY,
  arrivalEpoch,
  dayRelation,
  describeTransition,
  diffMinutes,
  dstPeriodInYear,
  formatCityQuery,
  formatDiff,
  formatUtcOffset,
  hasDstInYear,
  isDst,
  localDateDiff,
  meetingAxisDate,
  meetingSlots,
  nextTransition,
  offsetMinutes,
  parseCityQuery,
  parseShortOffset,
  resolveLocal,
  shortOffsetMinutes,
  transitionsInYear,
  wallClockAt,
} from '@/lib/jisa';
import {
  CITIES,
  CITY_BY_SLUG,
  CITY_SLUGS,
  DEFAULT_CITIES,
  MAX_CITIES,
  normalizeQuery,
  searchCities,
} from '@/lib/jisa-cities';
import { robotsFor, tools } from '@/lib/registry';
import { DST_REGIONS, FAQ_HONOLULU, FAQ_LONDON, FAQ_NEW_YORK, seasonalDiff } from '@/app/jisa/tables';

/**
 * 時差計算のテスト。仕様: docs/features/jisa-keisan.md「確かめること」
 *
 * 期待値は Node 22 の `Intl`（IANA tz データベース）で確かめた 2027 年の値。
 * 2027 年の切り替え：米国 3/14・11/7、欧州 3/28・10/31、豪州 4/4・10/3。
 */

const NY = 'America/New_York';
const LONDON = 'Europe/London';
const SYDNEY = 'Australia/Sydney';

const utc = (iso: string) => Date.parse(iso);
const hm = (epoch: number, tz: string) => {
  const w = wallClockAt(epoch, tz);
  return `${String(w.hour).padStart(2, '0')}:${String(w.minute).padStart(2, '0')}`;
};

describe('offsetMinutes（formatToParts と Date.UTC の差）', () => {
  it('ニューヨークの夏時間入り 2027-03-14：06:59Z は GMT-5 01:59、07:01Z は GMT-4 03:01', () => {
    expect(offsetMinutes(utc('2027-03-14T06:59:00Z'), NY)).toBe(-300);
    expect(hm(utc('2027-03-14T06:59:00Z'), NY)).toBe('01:59');
    expect(offsetMinutes(utc('2027-03-14T07:01:00Z'), NY)).toBe(-240);
    expect(hm(utc('2027-03-14T07:01:00Z'), NY)).toBe('03:01');
  });

  it('ニューヨークの夏時間明け 2027-11-07：05:59Z は GMT-4 01:59、06:01Z は GMT-5 01:01', () => {
    expect(offsetMinutes(utc('2027-11-07T05:59:00Z'), NY)).toBe(-240);
    expect(hm(utc('2027-11-07T05:59:00Z'), NY)).toBe('01:59');
    expect(offsetMinutes(utc('2027-11-07T06:01:00Z'), NY)).toBe(-300);
    expect(hm(utc('2027-11-07T06:01:00Z'), NY)).toBe('01:01');
  });

  it('ロンドン 2027-03-28：00:59Z は GMT+0 00:59、01:01Z は GMT+1 02:01', () => {
    expect(offsetMinutes(utc('2027-03-28T00:59:00Z'), LONDON)).toBe(0);
    expect(hm(utc('2027-03-28T00:59:00Z'), LONDON)).toBe('00:59');
    expect(offsetMinutes(utc('2027-03-28T01:01:00Z'), LONDON)).toBe(60);
    expect(hm(utc('2027-03-28T01:01:00Z'), LONDON)).toBe('02:01');
  });

  it('ロンドン 2027-10-31：00:59Z は GMT+1 01:59、01:01Z は GMT+0 01:01', () => {
    expect(offsetMinutes(utc('2027-10-31T00:59:00Z'), LONDON)).toBe(60);
    expect(hm(utc('2027-10-31T00:59:00Z'), LONDON)).toBe('01:59');
    expect(offsetMinutes(utc('2027-10-31T01:01:00Z'), LONDON)).toBe(0);
    expect(hm(utc('2027-10-31T01:01:00Z'), LONDON)).toBe('01:01');
  });

  it('2027-01-01 00:00Z：シドニー +11・デリー +5:30・カトマンズ +5:45', () => {
    const t = utc('2027-01-01T00:00:00Z');
    expect(offsetMinutes(t, SYDNEY)).toBe(660);
    expect(offsetMinutes(t, 'Asia/Kolkata')).toBe(330);
    expect(offsetMinutes(t, 'Asia/Kathmandu')).toBe(345);
  });

  it('東京は一年中 +540（0 時をまたぐ境界でも）', () => {
    expect(offsetMinutes(utc('2027-01-01T14:59:59Z'), JAPAN_TZ)).toBe(540);
    expect(offsetMinutes(utc('2027-01-01T15:00:00Z'), JAPAN_TZ)).toBe(540);
    expect(offsetMinutes(utc('2027-07-01T15:00:00Z'), JAPAN_TZ)).toBe(540);
  });

  it('ミリ秒がついていても同じオフセット', () => {
    expect(offsetMinutes(utc('2027-03-14T07:01:00.999Z'), NY)).toBe(-240);
  });

  it('shortOffset（補助）と全都市で一致する', () => {
    for (const t of [utc('2027-01-15T03:00:00Z'), utc('2027-07-15T03:00:00Z')]) {
      for (const c of CITIES) {
        const short = shortOffsetMinutes(t, c.tz);
        if (short === null) continue;
        expect(offsetMinutes(t, c.tz), `${c.slug} ${new Date(t).toISOString()}`).toBe(short);
      }
    }
  });
});

describe('parseShortOffset', () => {
  it('GMT-5・GMT+5:30・GMT+5:45・GMT を読む', () => {
    expect(parseShortOffset('GMT-5')).toBe(-300);
    expect(parseShortOffset('GMT+5:30')).toBe(330);
    expect(parseShortOffset('GMT+5:45')).toBe(345);
    expect(parseShortOffset('GMT')).toBe(0);
    expect(parseShortOffset('EST')).toBeNull();
  });
});

describe('表示の整形', () => {
  it('formatDiff', () => {
    expect(formatDiff(-840)).toBe('−14時間');
    expect(formatDiff(60)).toBe('+1時間');
    expect(formatDiff(-210)).toBe('−3時間30分');
    expect(formatDiff(-195)).toBe('−3時間15分');
    expect(formatDiff(30)).toBe('+30分');
    expect(formatDiff(0)).toBe('時差なし');
  });

  it('formatUtcOffset', () => {
    expect(formatUtcOffset(540)).toBe('UTC+9');
    expect(formatUtcOffset(-300)).toBe('UTC−5');
    expect(formatUtcOffset(345)).toBe('UTC+5:45');
    expect(formatUtcOffset(-150)).toBe('UTC−2:30');
    expect(formatUtcOffset(0)).toBe('UTC±0');
  });
});

describe('時差・夏時間の判定', () => {
  it('東京から見たニューヨーク：冬 −14 時間・夏 −13 時間', () => {
    expect(diffMinutes(utc('2027-01-15T03:00:00Z'), JAPAN_TZ, NY)).toBe(-840);
    expect(diffMinutes(utc('2027-07-15T03:00:00Z'), JAPAN_TZ, NY)).toBe(-780);
  });

  it('基準の都市がロンドンならニューヨークは −5 時間', () => {
    expect(diffMinutes(utc('2027-01-15T03:00:00Z'), LONDON, NY)).toBe(-300);
  });

  it('isDst：北半球の夏・南半球の冬（1月）が夏時間', () => {
    expect(isDst(utc('2027-07-15T03:00:00Z'), NY)).toBe(true);
    expect(isDst(utc('2027-01-15T03:00:00Z'), NY)).toBe(false);
    expect(isDst(utc('2027-01-15T03:00:00Z'), SYDNEY)).toBe(true);
    expect(isDst(utc('2027-07-15T03:00:00Z'), SYDNEY)).toBe(false);
    expect(isDst(utc('2027-07-15T03:00:00Z'), JAPAN_TZ)).toBe(false);
    expect(isDst(utc('2027-07-15T03:00:00Z'), 'Pacific/Honolulu')).toBe(false);
  });

  it('hasDstInYear：ホノルル・東京・フェニックスは無し、ニューヨークは有り', () => {
    expect(hasDstInYear(2027, 'Pacific/Honolulu')).toBe(false);
    expect(hasDstInYear(2027, JAPAN_TZ)).toBe(false);
    expect(hasDstInYear(2027, 'America/Phoenix')).toBe(false);
    expect(hasDstInYear(2027, NY)).toBe(true);
  });

  it('前日・翌日の印', () => {
    // 2027-01-15 09:00 JST = 01-14 19:00 NY
    const t = utc('2027-01-15T00:00:00Z');
    expect(dayRelation(t, JAPAN_TZ, NY)).toBe(-1);
    expect(dayRelation(t, NY, JAPAN_TZ)).toBe(1);
    expect(dayRelation(t, JAPAN_TZ, 'Asia/Seoul')).toBe(0);
  });
});

describe('次の切り替え（1 日刻み＋二分探索）', () => {
  it('ニューヨーク：2027-01-15 からの次は 2027-03-14 07:00Z に夏時間へ', () => {
    const t = nextTransition(utc('2027-01-15T00:00:00Z'), NY);
    expect(t).not.toBeNull();
    expect(new Date(t!.at).toISOString()).toBe('2027-03-14T07:00:00.000Z');
    expect(t!.before).toBe(-300);
    expect(t!.after).toBe(-240);
    expect(t!.toDst).toBe(true);
    expect(describeTransition(t!, NY)).toBe('2027-03-14（日）午前2時に夏時間へ');
  });

  it('ニューヨーク：夏の次は 2027-11-07 06:00Z に標準時へ（午前2時）', () => {
    const t = nextTransition(utc('2027-07-15T00:00:00Z'), NY)!;
    expect(new Date(t.at).toISOString()).toBe('2027-11-07T06:00:00.000Z');
    expect(t.toDst).toBe(false);
    expect(describeTransition(t, NY)).toBe('2027-11-07（日）午前2時に標準時へ');
  });

  it('ロンドン：2027-03-28 01:00Z（現地 午前1時）', () => {
    const t = nextTransition(utc('2027-02-01T00:00:00Z'), LONDON)!;
    expect(new Date(t.at).toISOString()).toBe('2027-03-28T01:00:00.000Z');
    expect(describeTransition(t, LONDON)).toBe('2027-03-28（日）午前1時に夏時間へ');
  });

  it('東京・ホノルルは次の切り替えが無い', () => {
    expect(nextTransition(utc('2027-01-15T00:00:00Z'), JAPAN_TZ)).toBeNull();
    expect(nextTransition(utc('2027-01-15T00:00:00Z'), 'Pacific/Honolulu')).toBeNull();
  });

  it('切り替えの瞬間ちょうどからは、その次（1 年以内）を返す', () => {
    const t = nextTransition(utc('2027-03-14T07:00:00Z'), NY)!;
    expect(new Date(t.at).toISOString()).toBe('2027-11-07T06:00:00.000Z');
  });
});

describe('年ごとのサマータイムの期間（夏時間の表）', () => {
  const localYmd = (epoch: number | null, tz: string) => {
    if (epoch === null) return null;
    const w = wallClockAt(epoch, tz);
    return `${w.month}/${w.day}`;
  };

  it('2027 年：米国 3/14〜11/7、欧州 3/28〜10/31', () => {
    const us = dstPeriodInYear(2027, NY);
    expect(localYmd(us.start, NY)).toBe('3/14');
    expect(localYmd(us.end, NY)).toBe('11/7');
    const eu = dstPeriodInYear(2027, LONDON);
    expect(localYmd(eu.start, LONDON)).toBe('3/28');
    expect(localYmd(eu.end, LONDON)).toBe('10/31');
    const paris = dstPeriodInYear(2027, 'Europe/Paris');
    // 欧州は全域で同じ瞬間（UTC 1:00）
    expect(paris.start).toBe(eu.start);
    expect(paris.end).toBe(eu.end);
  });

  it('2027 年：豪州南東部は 4/4 に終わり 10/3 に始まる（南半球）', () => {
    const au = dstPeriodInYear(2027, SYDNEY);
    expect(localYmd(au.end, SYDNEY)).toBe('4/4');
    expect(localYmd(au.start, SYDNEY)).toBe('10/3');
    const ts = transitionsInYear(2027, SYDNEY);
    expect(ts.map((t) => t.toDst)).toEqual([false, true]);
  });

  it('夏時間の表の地域はどれも 2027・2028 年に 2 回ずつ切り替わる', () => {
    for (const r of DST_REGIONS) {
      const tz = CITY_BY_SLUG.get(r.city)!.tz;
      for (const y of [2027, 2028]) expect(transitionsInYear(y, tz), `${r.id} ${y}`).toHaveLength(2);
    }
  });
});

describe('現地の時刻入力（存在しない時刻・2回ある時刻を丸めない）', () => {
  it('2027-03-14 2:30 ニューヨークは存在しない', () => {
    expect(resolveLocal({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 }, NY)).toEqual({ kind: 'gap' });
  });

  it('2027-11-07 1:30 ニューヨークは 2 回ある（夏時間 05:30Z・標準時 06:30Z）', () => {
    const r = resolveLocal({ year: 2027, month: 11, day: 7, hour: 1, minute: 30 }, NY);
    expect(r.kind).toBe('ambiguous');
    if (r.kind !== 'ambiguous') return;
    expect(new Date(r.dst).toISOString()).toBe('2027-11-07T05:30:00.000Z');
    expect(new Date(r.standard).toISOString()).toBe('2027-11-07T06:30:00.000Z');
  });

  it('ふつうの時刻はちょうど 1 つ', () => {
    const r = resolveLocal({ year: 2027, month: 1, day: 15, hour: 9, minute: 0 }, JAPAN_TZ);
    expect(r).toEqual({ kind: 'ok', epoch: utc('2027-01-15T00:00:00Z') });
    const k = resolveLocal({ year: 2027, month: 1, day: 1, hour: 5, minute: 45 }, 'Asia/Kathmandu');
    expect(k).toEqual({ kind: 'ok', epoch: utc('2027-01-01T00:00:00Z') });
  });

  it('ロンドンの 2027-03-28 1:30 は存在しない・10-31 1:30 は 2 回ある', () => {
    expect(resolveLocal({ year: 2027, month: 3, day: 28, hour: 1, minute: 30 }, LONDON).kind).toBe('gap');
    expect(resolveLocal({ year: 2027, month: 10, day: 31, hour: 1, minute: 30 }, LONDON).kind).toBe('ambiguous');
  });

  it('ありえない日付は invalid', () => {
    expect(resolveLocal({ year: 2027, month: 2, day: 30, hour: 9, minute: 0 }, NY).kind).toBe('invalid');
    expect(resolveLocal({ year: 2027, month: 13, day: 1, hour: 9, minute: 0 }, NY).kind).toBe('invalid');
    expect(resolveLocal({ year: 2027, month: 1, day: 1, hour: 24, minute: 0 }, NY).kind).toBe('invalid');
  });
});

describe('フライトの到着時刻', () => {
  it('羽田 2027-12-28 21:00 発・7 時間 → ホノルル 12-28 09:00（前日の日付に着く）', () => {
    const dep = resolveLocal({ year: 2027, month: 12, day: 28, hour: 21, minute: 0 }, JAPAN_TZ);
    expect(dep.kind).toBe('ok');
    if (dep.kind !== 'ok') return;
    const arr = arrivalEpoch(dep.epoch, 7 * 60);
    const w = wallClockAt(arr, 'Pacific/Honolulu');
    expect([w.month, w.day, w.hour, w.minute]).toEqual([12, 28, 9, 0]);
    // 出発（日本）の日付は 12/28、到着（ホノルル）も 12/28。21 時発でも同じ日の朝に着く
    expect(localDateDiff(dep.epoch, JAPAN_TZ, arr, 'Pacific/Honolulu')).toBe(0);
  });

  it('成田 2027-12-29 01:00 発・7 時間 → ホノルル 12-28（出発日の前日）', () => {
    const dep = resolveLocal({ year: 2027, month: 12, day: 29, hour: 1, minute: 0 }, JAPAN_TZ);
    if (dep.kind !== 'ok') throw new Error('dep');
    const arr = arrivalEpoch(dep.epoch, 7 * 60);
    expect(localDateDiff(dep.epoch, JAPAN_TZ, arr, 'Pacific/Honolulu')).toBe(-1);
  });

  it('ニューヨーク 2027-07-15 12:00 発・14 時間 → 東京 7-16 15:00（翌日）', () => {
    const dep = resolveLocal({ year: 2027, month: 7, day: 15, hour: 12, minute: 0 }, NY);
    if (dep.kind !== 'ok') throw new Error('dep');
    const arr = arrivalEpoch(dep.epoch, 14 * 60);
    const w = wallClockAt(arr, JAPAN_TZ);
    expect([w.month, w.day, w.hour]).toEqual([7, 16, 15]);
    expect(localDateDiff(dep.epoch, NY, arr, JAPAN_TZ)).toBe(1);
  });

  it('飛行中に夏時間が始まっても、エポックで足すのでずれない', () => {
    // ロンドン 2027-03-27 23:00（GMT）発・4 時間 → 03:00Z = 現地 04:00（BST）
    const dep = resolveLocal({ year: 2027, month: 3, day: 27, hour: 23, minute: 0 }, LONDON);
    if (dep.kind !== 'ok') throw new Error('dep');
    expect(hm(arrivalEpoch(dep.epoch, 240), LONDON)).toBe('04:00');
  });
});

describe('会議の候補帯', () => {
  const wh = (timeZone: string, start = 9, end = 18) => ({ timeZone, startMin: start * 60, endMin: end * 60 });

  it('東京とシンガポール（平日）：日本時間 10:00〜18:00 が重なる', () => {
    const r = meetingSlots({
      year: 2027,
      month: 1,
      day: 13, // 水曜
      participants: [wh(JAPAN_TZ), wh('Asia/Singapore')],
      includeWeekends: false,
    });
    expect(r.grid[0]).toHaveLength(SLOTS_PER_DAY);
    expect(r.ranges.map((x) => [x.startMin, x.endMin])).toEqual([[10 * 60, 18 * 60]]);
    expect(r.best).toBeNull();
  });

  it('東京とカトマンズ：45 分ずれを 15 分刻みで正しく出す（日本時間 12:15〜18:00）', () => {
    const r = meetingSlots({
      year: 2027,
      month: 1,
      day: 13,
      participants: [wh(JAPAN_TZ), wh('Asia/Kathmandu')],
      includeWeekends: false,
    });
    expect(r.ranges.map((x) => [x.startMin, x.endMin])).toEqual([[12 * 60 + 15, 18 * 60]]);
  });

  it('東京とニューヨーク（冬・9〜18 時同士）は重ならず、負担が最小の 1 時間を出す', () => {
    const r = meetingSlots({
      year: 2027,
      month: 1,
      day: 13,
      participants: [wh(JAPAN_TZ), wh(NY)],
      includeWeekends: false,
    });
    expect(r.ranges).toEqual([]);
    expect(r.best).not.toBeNull();
    // 日本の 8:00〜9:00 = NY 18:00〜19:00（前日・火曜）か、日本 18:00〜19:00 = NY 4:00〜5:00 など。
    // 合計のはみ出しは 60 分が最小（どちらか一方だけが勤務時間外）
    expect(r.best!.outsideMinutes).toBe(60);
    expect(r.best!.endMin - r.best!.startMin).toBe(60);
    // 同点なら基準の都市（先頭＝東京）が勤務時間内のほう：日本 9:00〜10:00（NY 前日 19:00〜20:00）
    expect([r.best!.startMin, r.best!.endMin]).toEqual([9 * 60, 10 * 60]);
  });

  it('現地の土日にかかる帯は既定で外す：日本の月曜朝はニューヨークの日曜', () => {
    // 2027-01-18（月）日本時間。NY は 1/17（日）の夕方〜1/18（月）
    const base = {
      year: 2027,
      month: 1,
      day: 18,
      participants: [wh(JAPAN_TZ, 6, 12), wh(NY, 12, 24)],
    };
    const excl = meetingSlots({ ...base, includeWeekends: false });
    // 日本 6:00〜12:00 は NY 日曜 16:00〜22:00。勤務時間は重なるが日曜なので候補にしない
    expect(excl.ranges).toEqual([]);
    const incl = meetingSlots({ ...base, includeWeekends: true });
    expect(incl.ranges.map((x) => [x.startMin, x.endMin])).toEqual([[6 * 60, 12 * 60]]);
    // 週末を含めたときは「現地は日曜」の注記の材料を返す
    expect(incl.ranges[0].weekendNotes).toEqual([{ index: 1, weekday: 0 }]);
  });

  it('夏時間の切り替えの日も刻みごとにオフセットを引き直す', () => {
    // 2027-03-14 日本時間。NY は 07:00Z（JST 16:00）に夏時間へ
    const r = meetingSlots({
      year: 2027,
      month: 3,
      day: 14,
      participants: [wh(NY, 0, 24)],
      includeWeekends: true,
    });
    const at = (jstHour: number) => r.grid[0][(jstHour * 60) / 15].localMin;
    expect(at(15)).toBe(1 * 60); // NY 01:00 EST
    expect(at(16)).toBe(3 * 60); // NY 03:00 EDT
  });
});

describe('都市の一覧（lib/jisa-cities.ts）', () => {
  it('約 80 都市以上ある', () => {
    expect(CITIES.length).toBeGreaterThanOrEqual(80);
  });

  it('IANA 名が Intl.supportedValuesOf に含まれる（正規化した名前で突き合わせる）', () => {
    const supported = new Set(Intl.supportedValuesOf('timeZone'));
    for (const c of CITIES) {
      const resolved = new Intl.DateTimeFormat('en-US', { timeZone: c.tz }).resolvedOptions().timeZone;
      expect(supported.has(c.tz) || supported.has(resolved), `${c.slug}: ${c.tz}`).toBe(true);
    }
  });

  it('slug・日本語名に重複が無い', () => {
    expect(new Set(CITIES.map((c) => c.slug)).size).toBe(CITIES.length);
    expect(new Set(CITIES.map((c) => c.name)).size).toBe(CITIES.length);
  });

  it('slug は英小文字とハイフンだけ（URL のクエリに入れる）', () => {
    for (const c of CITIES) expect(c.slug).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
  });

  it('よみはひらがな（と空白）だけ', () => {
    for (const c of CITIES) expect(c.yomi, c.slug).toMatch(/^[ぁ-ゖー ]+$/);
  });

  it('年末年始の旅行先と 30 分・45 分の地域を含む', () => {
    for (const s of ['honolulu', 'guam', 'saipan', 'delhi', 'kathmandu', 'adelaide']) expect(CITY_SLUGS.has(s)).toBe(true);
  });

  it('既定の都市はどれも一覧にあり、上限以内', () => {
    for (const s of DEFAULT_CITIES) expect(CITY_SLUGS.has(s)).toBe(true);
    expect(DEFAULT_CITIES.length).toBeLessThanOrEqual(MAX_CITIES);
    expect(MAX_CITIES).toBe(8);
  });
});

describe('都市の検索', () => {
  it('日本語・カタカナ／ひらがな・英語・国名で引ける', () => {
    expect(searchCities('ニューヨーク')[0].slug).toBe('new-york');
    expect(searchCities('にゅーよーく')[0].slug).toBe('new-york');
    expect(searchCities('london')[0].slug).toBe('london');
    expect(searchCities('LONDON')[0].slug).toBe('london');
    expect(searchCities('インド').map((c) => c.slug)).toEqual(expect.arrayContaining(['delhi', 'mumbai']));
    expect(searchCities('ハワイ')[0].slug).toBe('honolulu');
    expect(searchCities('sao paulo')[0].slug).toBe('sao-paulo');
  });

  it('選んだ都市は候補から外し、空の検索は何も返さない', () => {
    expect(searchCities('ロンドン', ['london'])).toEqual([]);
    expect(searchCities('  ')).toEqual([]);
  });

  it('normalizeQuery は全角英数を半角・小文字にする', () => {
    expect(normalizeQuery('ＬＯＮＤＯＮ')).toBe('london');
  });
});

describe('選んだ都市の URL クエリ（?c=）', () => {
  it('知らない slug・重複を落とし、上限で切る', () => {
    expect(parseCityQuery('new-york,london,unknown,london', CITY_SLUGS)).toEqual(['new-york', 'london']);
    const many = CITIES.slice(0, 12).map((c) => c.slug).join(',');
    expect(parseCityQuery(many, CITY_SLUGS, 8)).toHaveLength(8);
    expect(parseCityQuery(null, CITY_SLUGS)).toEqual([]);
  });

  it('formatCityQuery と往復する', () => {
    const slugs = ['new-york', 'london'];
    expect(parseCityQuery(formatCityQuery(slugs), CITY_SLUGS)).toEqual(slugs);
  });
});

describe('FAQ の時差（都市データと Intl から生成。2027-01-15 と 2027-07-15 で固定）', () => {
  it('ニューヨーク：冬 −14 時間・夏 −13 時間', () => {
    expect(FAQ_NEW_YORK.winterText).toBe('−14時間');
    expect(FAQ_NEW_YORK.summerText).toBe('−13時間');
    expect(FAQ_NEW_YORK.jst9Winter).toBe('前日の19:00');
    expect(FAQ_NEW_YORK.jst9Summer).toBe('前日の20:00');
  });

  it('ロンドン：冬 −9 時間・夏 −8 時間', () => {
    expect(FAQ_LONDON.winterText).toBe('−9時間');
    expect(FAQ_LONDON.summerText).toBe('−8時間');
    expect(FAQ_LONDON.jst9Winter).toBe('同じ日の00:00');
  });

  it('ホノルル：一年中 −19 時間', () => {
    expect(FAQ_HONOLULU.winter).toBe(-19 * 60);
    expect(FAQ_HONOLULU.summer).toBe(-19 * 60);
    expect(FAQ_HONOLULU.jst9Winter).toBe('前日の14:00');
  });

  it('知らない都市は例外', () => {
    expect(() => seasonalDiff('atlantis')).toThrow();
  });
});

describe('利用者の PC のタイムゾーンに依存しない', () => {
  it('Date のローカル時刻（getHours など）を lib で使っていない', () => {
    const src = readFileSync(fileURLToPath(new URL('../lib/jisa.ts', import.meta.url)), 'utf8');
    expect(src).not.toMatch(/\.get(FullYear|Month|Date|Day|Hours|Minutes|Seconds)\(/);
    expect(src).not.toMatch(/getTimezoneOffset/);
  });
});

describe('ページ（app/jisa/page.tsx）', () => {
  const page = readFileSync(fileURLToPath(new URL('../app/jisa/page.tsx', import.meta.url)), 'utf8');
  const tables = readFileSync(fileURLToPath(new URL('../app/jisa/tables.ts', import.meta.url)), 'utf8');
  const calc = readFileSync(fileURLToPath(new URL('../app/jisa/Calculator.tsx', import.meta.url)), 'utf8');

  it('registry に載っていて、まだ公開しない（wip / preview は noindex）', () => {
    const entry = tools.find((t) => t.slug === 'jisa');
    expect(entry).toBeDefined();
    expect(entry!.category).toBe('生活・健康');
    if (entry!.stage !== 'public') expect(robotsFor('jisa')).toEqual({ index: false, follow: false });
    expect(page).toMatch(/robots:\s*robotsFor\('jisa'\)/);
  });

  it('FAQ は6問（JSON-LD は WebApplication と FAQPage）', () => {
    expect(page.match(/\bq: '/g)).toHaveLength(6);
    expect(page).toContain("'@type': 'FAQPage'");
    expect(page).toContain('webApplication(');
  });

  it('サーバーで描く本文・FAQ に西暦の年（20xx年）を手で書かない', () => {
    expect(page).not.toMatch(/20\d\d年/);
    expect(page).not.toMatch(/20\d\d-\d\d-\d\d/);
  });

  it('サーバーで描くファイルで Date.now() / new Date() を使わない（ビルドの時刻を焼き込まない）', () => {
    for (const src of [page, tables]) {
      expect(src).not.toMatch(/Date\.now\(\)/);
      expect(src).not.toMatch(/new Date\(\s*\)/);
    }
  });

  it('画面の Date.now() はマウント後（useEffect の中）だけ', () => {
    const uses = [...calc.matchAll(/Date\.now\(\)/g)];
    expect(uses.length).toBeGreaterThan(0);
    // useNowMinute の中にだけある
    const hook = calc.slice(calc.indexOf('function useNowMinute'), calc.indexOf('function useWidth'));
    expect(hook).toContain('useEffect');
    expect(hook.match(/Date\.now\(\)/g)?.length).toBe(uses.length);
  });

  it('競合サイトの名前を本文・FAQ・メタデータに出さない', () => {
    for (const name of ['bloomeria', 'miniwebtool', 'zeitverschiebung']) {
      expect(page.toLowerCase()).not.toContain(name);
      expect(calc.toLowerCase()).not.toContain(name);
    }
  });

  it('localStorage は try/catch で包む', () => {
    for (const m of calc.matchAll(/localStorage\.(getItem|setItem)/g)) {
      const before = calc.slice(Math.max(0, m.index! - 200), m.index);
      expect(before).toContain('try {');
    }
  });

  it('時刻は URL に入れない（?c= だけ）', () => {
    expect(calc).toMatch(/searchParams\.set\('c'/);
    expect(calc).not.toMatch(/searchParams\.set\('(t|time|date|d)'/);
  });

  it('フライトの例のプリセット（便ごとの飛行時間）を置かない', () => {
    expect(calc).not.toMatch(/羽田.{0,10}ホノルル/);
  });
});

describe('MINUTE_MS', () => {
  it('60000', () => {
    expect(MINUTE_MS).toBe(60_000);
  });
});

describe('レビュー #571 必須1：現地 0 時の切り替えでも日付がずれない（describeTransition）', () => {
  const SANTIAGO = 'America/Santiago';

  it('サンティアゴ 2027-04：4/4（日）0:00（夏時間）に 4/3 23:00 へ戻す → 「2027-04-04（日）午前0時に標準時へ」', () => {
    const t = nextTransition(utc('2027-03-01T00:00:00Z'), SANTIAGO)!;
    expect(new Date(t.at).toISOString()).toBe('2027-04-04T03:00:00.000Z');
    expect(t.toDst).toBe(false);
    expect(describeTransition(t, SANTIAGO)).toBe('2027-04-04（日）午前0時に標準時へ');
  });

  it('サンティアゴ 2027-09：9/5（日）0:00 に 1:00 へ進める → 「2027-09-05（日）午前0時に夏時間へ」', () => {
    const t = nextTransition(utc('2027-08-01T00:00:00Z'), SANTIAGO)!;
    expect(new Date(t.at).toISOString()).toBe('2027-09-05T04:00:00.000Z');
    expect(t.toDst).toBe(true);
    expect(describeTransition(t, SANTIAGO)).toBe('2027-09-05（日）午前0時に夏時間へ');
  });

  it('シドニーの 4 月（午前3時に戻す）・10 月（午前2時に進める）も切り替え前の時計で読む', () => {
    const [end, start] = transitionsInYear(2027, SYDNEY);
    expect(describeTransition(end, SYDNEY)).toBe('2027-04-04（日）午前3時に標準時へ');
    expect(describeTransition(start, SYDNEY)).toBe('2027-10-03（日）午前2時に夏時間へ');
  });
});

describe('レビュー #571 必須2：日本の土日を軸にしない（meetingAxisDate）', () => {
  it('日本の日曜（2027-01-17）は次の月曜 1/18 を軸にする', () => {
    const a = meetingAxisDate(utc('2027-01-17T03:00:00Z'), false);
    expect([a.year, a.month, a.day, a.weekday, a.shifted]).toEqual([2027, 1, 18, 1, true]);
  });

  it('日本の土曜（2027-01-16）も次の月曜 1/18、月末をまたいでも繰り上がる', () => {
    const a = meetingAxisDate(utc('2027-01-16T03:00:00Z'), false);
    expect([a.month, a.day, a.shifted]).toEqual([1, 18, true]);
    const b = meetingAxisDate(utc('2027-07-31T03:00:00Z'), false); // 土曜
    expect([b.month, b.day, b.weekday]).toEqual([8, 2, 1]);
  });

  it('平日はそのまま。週末を含めるときは土日でも動かさない', () => {
    const a = meetingAxisDate(utc('2027-01-13T03:00:00Z'), false);
    expect([a.day, a.shifted]).toEqual([13, false]);
    const b = meetingAxisDate(utc('2027-01-17T03:00:00Z'), true);
    expect([b.day, b.weekday, b.shifted]).toEqual([17, 0, false]);
  });

  it('日本の日曜をそのまま軸にすると候補が出ない（だから月曜へ動かす）。月曜の軸なら東京とシンガポールが重なる', () => {
    const participants = [
      { timeZone: JAPAN_TZ, startMin: 540, endMin: 1080 },
      { timeZone: 'Asia/Singapore', startMin: 540, endMin: 1080 },
    ];
    const sunday = meetingSlots({ year: 2027, month: 1, day: 17, participants, includeWeekends: false });
    expect(sunday.ranges).toEqual([]);
    const axis = meetingAxisDate(utc('2027-01-17T03:00:00Z'), false);
    const monday = meetingSlots({ ...axis, participants, includeWeekends: false });
    expect(monday.ranges.map((x) => [x.startMin, x.endMin])).toEqual([[600, 1080]]);
  });
});
