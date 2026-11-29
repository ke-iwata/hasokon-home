import { CITY_BY_SLUG } from '@/lib/jisa-cities';
import { JAPAN_TZ, diffMinutes, formatDiff, formatHm, resolveLocal, wallClockAt } from '@/lib/jisa';

/**
 * 時差計算の本文・FAQ に差し込む値。**手で書かず、都市データと `Intl` から作る**。
 *
 * 仕様: docs/features/jisa-keisan.md「ページの構成」
 *
 * FAQ と JSON-LD はビルド時に描くので、**特定の年の日付を入れない**（規則で書く）。
 * 時差の数字は「冬の代表日」「夏の代表日」で引く。代表日は夏時間の規則がどの年でも
 * 確実に冬・夏に入る 1 月 15 日・7 月 15 日。値は tests/jisa.test.ts で固定している。
 */

/** 冬・夏の代表日（UTC の正午。どの都市でもその日の昼〜夜に当たる） */
export const WINTER_REF = Date.UTC(2027, 0, 15, 3);
export const SUMMER_REF = Date.UTC(2027, 6, 15, 3);

function tzOf(slug: string): string {
  const city = CITY_BY_SLUG.get(slug);
  if (!city) throw new Error(`unknown city: ${slug}`);
  return city.tz;
}

export interface SeasonalDiff {
  /** 日本から見た冬の時差（分） */
  winter: number;
  /** 日本から見た夏の時差（分） */
  summer: number;
  winterText: string;
  summerText: string;
  /** 日本時間の朝 9 時（冬の代表日）の、その都市の現地時刻 */
  jst9Winter: string;
  /** 日本時間の朝 9 時（夏の代表日）の、その都市の現地時刻 */
  jst9Summer: string;
}

/** 日本時間のその日 9:00 のエポック */
function jst9(ref: number): number {
  const w = wallClockAt(ref, JAPAN_TZ);
  const r = resolveLocal({ year: w.year, month: w.month, day: w.day, hour: 9, minute: 0 }, JAPAN_TZ);
  if (r.kind !== 'ok') throw new Error('日本時間の 9:00 が引けない');
  return r.epoch;
}

/** 「前日の19:00」「同じ日の9:00」 */
function localAt(epoch: number, tz: string): string {
  const j = wallClockAt(epoch, JAPAN_TZ);
  const c = wallClockAt(epoch, tz);
  const kj = Date.UTC(j.year, j.month - 1, j.day);
  const kc = Date.UTC(c.year, c.month - 1, c.day);
  const rel = kc < kj ? '前日の' : kc > kj ? '翌日の' : '同じ日の';
  return `${rel}${formatHm(c)}`;
}

export function seasonalDiff(slug: string): SeasonalDiff {
  const tz = tzOf(slug);
  const winter = diffMinutes(WINTER_REF, JAPAN_TZ, tz);
  const summer = diffMinutes(SUMMER_REF, JAPAN_TZ, tz);
  return {
    winter,
    summer,
    winterText: formatDiff(winter),
    summerText: formatDiff(summer),
    jst9Winter: localAt(jst9(WINTER_REF), tz),
    jst9Summer: localAt(jst9(SUMMER_REF), tz),
  };
}

/** FAQ に使う3都市 */
export const FAQ_NEW_YORK = seasonalDiff('new-york');
export const FAQ_LONDON = seasonalDiff('london');
export const FAQ_HONOLULU = seasonalDiff('honolulu');

/**
 * サマータイムの期間の表。サーバーで描く HTML には**年に依存しない規則だけ**を書き、
 * 年ごとの日付はクライアント（Calculator の DstTable）が `Intl` から計算して描く
 */
export interface DstRegion {
  id: string;
  label: string;
  /** 日付を計算するときの代表の都市 */
  city: string;
  /** 規則（年に依存しない書き方） */
  rule: string;
}

export const DST_REGIONS: readonly DstRegion[] = [
  {
    id: 'us',
    label: 'アメリカ（ハワイ・アリゾナ州の大半を除く）',
    city: 'new-york',
    rule: '3月第2日曜の午前2時 〜 11月第1日曜の午前2時（現地時刻）',
  },
  {
    id: 'ca',
    label: 'カナダ（大半の州）',
    city: 'toronto',
    rule: '3月第2日曜の午前2時 〜 11月第1日曜の午前2時（現地時刻）',
  },
  {
    id: 'eu',
    label: 'ヨーロッパ（EU・イギリスなど）',
    city: 'london',
    rule: '3月最終日曜 〜 10月最終日曜（どちらも UTC 1:00。全域で同じ瞬間に切り替わる）',
  },
  {
    id: 'au',
    label: 'オーストラリア南東部（シドニー・メルボルン）',
    city: 'sydney',
    rule: '10月第1日曜の午前2時 〜 4月第1日曜の午前3時（現地時刻。南半球なので年をまたぐ）',
  },
  {
    id: 'nz',
    label: 'ニュージーランド',
    city: 'auckland',
    rule: '9月最終日曜の午前2時 〜 4月第1日曜の午前3時（現地時刻。南半球なので年をまたぐ）',
  },
];
