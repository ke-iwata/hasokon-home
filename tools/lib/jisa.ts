/**
 * 時差計算（世界の時刻・サマータイム自動）のロジック。純関数のみ（DOM/React に依存しない）。
 *
 * 仕様: docs/features/jisa-keisan.md
 *
 * 約束（仕様書「計算の約束」）:
 * 1. 時刻は**すべて UTC のエポック（ミリ秒）**で持ち、表示のときだけ IANA のタイムゾーン名で現地に直す。
 *    `Date` のローカルのタイムゾーン（利用者の PC の設定）には依存しない
 * 2. オフセットは `formatToParts`（`hourCycle: 'h23'`）で取り出した現地の年月日時分秒を
 *    `Date.UTC` に組み直し、元のエポックとの差から分で求める（本体）。
 *    `timeZoneName: 'shortOffset'` のパースは表示の補助とテストの突き合わせだけ
 * 3. 次の切り替えは 1 日刻みでオフセットの変化を探し、変化した日の中を二分探索して分単位で決める
 * 4. 現地の時刻入力は「存在しない時刻」「2回ある時刻」を見分け、**黙って丸めない**
 * 5. タイムゾーンのデータはブラウザ（`Intl`）が持つ IANA tz データベース。自前では持たない
 */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** 日本の IANA 名。日本時間の列・会議の帯の軸に使う */
export const JAPAN_TZ = 'Asia/Tokyo';

/** 現地の壁時計の値 */
export interface WallClock {
  year: number;
  /** 1〜12 */
  month: number;
  day: number;
  /** 0〜23 */
  hour: number;
  minute: number;
  second: number;
  /** 0=日〜6=土 */
  weekday: number;
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    partsFormatters.set(timeZone, f);
  }
  return f;
}

/** そのタイムゾーン名を `Intl` が扱えるか */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** エポック（ミリ秒）を現地の壁時計に直す */
export function wallClockAt(epochMs: number, timeZone: string): WallClock {
  const parts = partsFormatter(timeZone).formatToParts(new Date(epochMs));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? NaN);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  // h23 でも古い実装は 0 時を "24" と返すことがあるので 24 は 0 に読む
  const hour = get('hour') % 24;
  const minute = get('minute');
  const second = get('second');
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, hour, minute, second, weekday };
}

/**
 * その時点のタイムゾーンの UTC オフセット（分）。東は正（東京 +540、ニューヨークの冬 −300）。
 * formatToParts の現地時刻を Date.UTC に組み直した値と、元のエポックとの差から求める
 */
export function offsetMinutes(epochMs: number, timeZone: string): number {
  // 秒未満は formatToParts に出てこないので、切り捨ててから比べる
  const base = Math.floor(epochMs / 1000) * 1000;
  const w = wallClockAt(base, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((asUtc - base) / MINUTE_MS);
}

/**
 * `timeZoneName: 'shortOffset'` の「GMT-5」「GMT+5:30」「GMT」を分に直す。
 * 表示の補助とテストの突き合わせ用。読めなければ null
 */
export function parseShortOffset(text: string): number | null {
  const m = text.match(/GMT(?:([+\-−])(\d{1,2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  if (!m[1]) return 0;
  const sign = m[1] === '+' ? 1 : -1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

/** shortOffset で読んだオフセット（分）。対応していない環境では null */
export function shortOffsetMinutes(epochMs: number, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(
      new Date(epochMs),
    );
    const name = parts.find((p) => p.type === 'timeZoneName')?.value;
    return name ? parseShortOffset(name) : null;
  } catch {
    return null;
  }
}

/** オフセット（分）を「UTC+9」「UTC−5」「UTC+5:30」「UTC±0」に */
export function formatUtcOffset(minutes: number): string {
  if (minutes === 0) return 'UTC±0';
  const sign = minutes > 0 ? '+' : '−';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

/** 時差（分）を「+1時間」「−14時間」「+5時間30分」「時差なし」に */
export function formatDiff(minutes: number): string {
  if (minutes === 0) return '時差なし';
  const sign = minutes > 0 ? '+' : '−';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return `${sign}${m}分`;
  return `${sign}${h}時間${m ? `${m}分` : ''}`;
}

/** 都市 B の時差（基準の都市 A から見て何分進んでいるか） */
export function diffMinutes(epochMs: number, baseTz: string, cityTz: string): number {
  return offsetMinutes(epochMs, cityTz) - offsetMinutes(epochMs, baseTz);
}

/** その年の 1 月 1 日と 7 月 1 日（UTC 0 時）のオフセットのうち小さいほう＝標準時 */
export function standardOffset(year: number, timeZone: string): number {
  return Math.min(
    offsetMinutes(Date.UTC(year, 0, 1), timeZone),
    offsetMinutes(Date.UTC(year, 6, 1), timeZone),
  );
}

/** サマータイム中か。その年の標準時より進んでいれば夏時間（南半球も同じ判定で済む） */
export function isDst(epochMs: number, timeZone: string): boolean {
  const year = wallClockAt(epochMs, timeZone).year;
  return offsetMinutes(epochMs, timeZone) > standardOffset(year, timeZone);
}

/** その都市にサマータイムがある年か */
export function hasDstInYear(year: number, timeZone: string): boolean {
  return (
    offsetMinutes(Date.UTC(year, 0, 1), timeZone) !== offsetMinutes(Date.UTC(year, 6, 1), timeZone)
  );
}

/** オフセットの切り替え。`at` は新しいオフセットになった最初の瞬間（分単位） */
export interface Transition {
  at: number;
  before: number;
  after: number;
  /** 夏時間へ入る切り替えなら true */
  toDst: boolean;
}

/** 切り替えが [lo, hi] の間（off(lo) ≠ off(hi)）にあるとき、分単位で `at` を求める */
function bisect(lo: number, hi: number, timeZone: string): Transition {
  const before = offsetMinutes(lo, timeZone);
  const after = offsetMinutes(hi, timeZone);
  let a = Math.floor(lo / MINUTE_MS);
  let b = Math.ceil(hi / MINUTE_MS);
  // 不変条件：off(a) = before, off(b) ≠ before
  while (b - a > 1) {
    const mid = Math.floor((a + b) / 2);
    if (offsetMinutes(mid * MINUTE_MS, timeZone) === before) a = mid;
    else b = mid;
  }
  return { at: b * MINUTE_MS, before, after, toDst: after > before };
}

/**
 * from から horizonDays 日先までの切り替えをすべて返す（1 日刻みで探して二分探索）。
 * from ちょうどの切り替えは含まない（from より後のもの）
 */
export function transitionsBetween(from: number, to: number, timeZone: string): Transition[] {
  const out: Transition[] = [];
  let prev = from;
  let prevOff = offsetMinutes(prev, timeZone);
  while (prev < to) {
    const next = Math.min(prev + DAY_MS, to);
    const nextOff = offsetMinutes(next, timeZone);
    if (nextOff !== prevOff) out.push(bisect(prev, next, timeZone));
    prev = next;
    prevOff = nextOff;
  }
  return out;
}

/** 基準から 1 年先までのうち、次の切り替え。無ければ null（サマータイムの無い都市） */
export function nextTransition(epochMs: number, timeZone: string, horizonDays = 366): Transition | null {
  return transitionsBetween(epochMs, epochMs + horizonDays * DAY_MS, timeZone)[0] ?? null;
}

/** その年（UTC の 1/1〜翌 1/1）の切り替え */
export function transitionsInYear(year: number, timeZone: string): Transition[] {
  return transitionsBetween(Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1), timeZone);
}

/** 年のサマータイムの期間（夏時間の始まりと終わりの瞬間）。北半球は start < end、南半球は end < start */
export interface DstPeriod {
  /** 夏時間に入る瞬間。その年に無ければ null */
  start: number | null;
  /** 夏時間が終わる瞬間。その年に無ければ null */
  end: number | null;
}

export function dstPeriodInYear(year: number, timeZone: string): DstPeriod {
  const ts = transitionsInYear(year, timeZone);
  return {
    start: ts.find((t) => t.toDst)?.at ?? null,
    end: ts.find((t) => !t.toDst)?.at ?? null,
  };
}

/** 現地の日時の入力（秒は 0） */
export interface LocalInput {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/**
 * 現地の日時をエポックに直した結果。
 * - ok：ちょうど 1 つ
 * - gap：夏時間に入る切り替えで**存在しない**時刻
 * - ambiguous：夏時間が終わる切り替えで**2回ある**時刻（dst＝夏時間のほう・standard＝標準時のほう）
 */
export type LocalResolution =
  | { kind: 'ok'; epoch: number }
  | { kind: 'gap' }
  | { kind: 'ambiguous'; dst: number; standard: number }
  | { kind: 'invalid' };

export function resolveLocal(input: LocalInput, timeZone: string): LocalResolution {
  const { year, month, day, hour, minute } = input;
  if (![year, month, day, hour, minute].every(Number.isInteger)) return { kind: 'invalid' };
  if (month < 1 || month > 12 || day < 1 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { kind: 'invalid' };
  }
  const u = Date.UTC(year, month - 1, day, hour, minute);
  // 存在しない日付（2/30 など）は Date.UTC が繰り越すので弾く
  const check = new Date(u);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return { kind: 'invalid' };

  const offsets = new Set([
    offsetMinutes(u - DAY_MS, timeZone),
    offsetMinutes(u, timeZone),
    offsetMinutes(u + DAY_MS, timeZone),
  ]);
  const candidates: { epoch: number; offset: number }[] = [];
  for (const o of offsets) {
    const t = u - o * MINUTE_MS;
    if (offsetMinutes(t, timeZone) === o && !candidates.some((c) => c.epoch === t)) {
      candidates.push({ epoch: t, offset: o });
    }
  }
  if (candidates.length === 0) return { kind: 'gap' };
  if (candidates.length === 1) return { kind: 'ok', epoch: candidates[0].epoch };
  candidates.sort((a, b) => b.offset - a.offset);
  return { kind: 'ambiguous', dst: candidates[0].epoch, standard: candidates[candidates.length - 1].epoch };
}

/** 現地の日付を比べる。city が base より前の日なら −1、同じ日なら 0、後の日なら 1 */
export function dayRelation(epochMs: number, baseTz: string, cityTz: string): -1 | 0 | 1 {
  const a = wallClockAt(epochMs, baseTz);
  const b = wallClockAt(epochMs, cityTz);
  const ka = a.year * 10000 + a.month * 100 + a.day;
  const kb = b.year * 10000 + b.month * 100 + b.day;
  return kb < ka ? -1 : kb > ka ? 1 : 0;
}

export const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 「2027-03-14（日）」 */
export function formatDateJa(w: WallClock): string {
  return `${w.year}-${pad2(w.month)}-${pad2(w.day)}（${WEEKDAYS_JA[w.weekday]}）`;
}

/** 「3/14（日）」 */
export function formatShortDateJa(w: WallClock): string {
  return `${w.month}/${w.day}（${WEEKDAYS_JA[w.weekday]}）`;
}

/** 「09:05」 */
export function formatHm(w: Pick<WallClock, 'hour' | 'minute'>): string {
  return `${pad2(w.hour)}:${pad2(w.minute)}`;
}

/** 分（0〜1440）を「9:00」「24:00」に */
export function formatMinuteOfDay(min: number): string {
  return `${Math.floor(min / 60)}:${pad2(min % 60)}`;
}

/** 「午前2時」「午後1時30分」。切り替えの説明に使う */
export function formatJaClock(w: Pick<WallClock, 'hour' | 'minute'>): string {
  const ampm = w.hour < 12 ? '午前' : '午後';
  const h = w.hour % 12;
  return `${ampm}${h}時${w.minute ? `${w.minute}分` : ''}`;
}

/**
 * 切り替えを文で：「2027-03-14（日）午前2時に夏時間へ」。
 * 時刻は切り替え**前**の時計で読む（「午前2時に時計を進める」の慣習どおり）
 */
export function describeTransition(t: Transition, _timeZone?: string): string {
  // 切り替え前の壁時計は「切り替えの瞬間＋切り替え前のオフセット」を UTC として読めば、
  // 日付と時刻の両方が手に入る。切り替え後の時計で日付を読むと、現地 0 時の切り替え
  // （サンティアゴの 4 月：4/4 0:00 に 4/3 23:00 へ戻す）で日付が 1 日ずれる
  const p = new Date(t.at + t.before * MINUTE_MS);
  const w: WallClock = {
    year: p.getUTCFullYear(),
    month: p.getUTCMonth() + 1,
    day: p.getUTCDate(),
    hour: p.getUTCHours(),
    minute: p.getUTCMinutes(),
    second: 0,
    weekday: p.getUTCDay(),
  };
  return `${formatDateJa(w)}${formatJaClock(w)}に${t.toDst ? '夏時間へ' : '標準時へ'}`;
}

/** フライトの到着の瞬間（出発のエポック＋飛行時間） */
export function arrivalEpoch(departureEpoch: number, flightMinutes: number): number {
  return departureEpoch + flightMinutes * MINUTE_MS;
}

/** 出発地と到着地の現地の日付の差（到着の日付 − 出発の日付。日付変更線で −1 になりうる） */
export function localDateDiff(depEpoch: number, depTz: string, arrEpoch: number, arrTz: string): number {
  const a = wallClockAt(depEpoch, depTz);
  const b = wallClockAt(arrEpoch, arrTz);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS);
}

// ─────────────────────────────── 会議の候補帯 ───────────────────────────────

/** 会議の帯の刻み（分）。45 分ずれる地域（カトマンズ）を正しく扱うため 15 分 */
export const SLOT_MINUTES = 15;
export const SLOTS_PER_DAY = (24 * 60) / SLOT_MINUTES;

export interface Participant {
  timeZone: string;
  /** 勤務の始まり（現地の 0 時からの分） */
  startMin: number;
  /** 勤務の終わり（分。start < end。日をまたぐ勤務は扱わない） */
  endMin: number;
}

/** 1 つの刻みでの、1 都市の状態 */
export interface SlotState {
  /** 勤務時間内か（週末は問わない） */
  inHours: boolean;
  /** 現地の曜日（0=日〜6=土） */
  weekday: number;
  /** 現地の 0 時からの分 */
  localMin: number;
}

/**
 * 会議の帯の軸にする日本の日付。基準の瞬間の日本の日付が土日で、週末を含めないときは**次の月曜**にする
 * （日本の日曜を軸にすると東京の行がまるごと休日になり、候補が出ないため）
 */
export function meetingAxisDate(
  epochMs: number,
  includeWeekends: boolean,
): { year: number; month: number; day: number; weekday: number; shifted: boolean } {
  const j = wallClockAt(epochMs, JAPAN_TZ);
  const shift = includeWeekends ? 0 : j.weekday === 6 ? 2 : j.weekday === 0 ? 1 : 0;
  const d = new Date(Date.UTC(j.year, j.month - 1, j.day + shift));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: d.getUTCDay(),
    shifted: shift > 0,
  };
}

export interface MeetingInput {
  /** 日本時間の軸の日付（その日の 0:00〜24:00 を並べる） */
  year: number;
  month: number;
  day: number;
  participants: Participant[];
  /** 週末を候補に含めるか（既定 false：現地の土日にかかる帯は外す） */
  includeWeekends: boolean;
}

export interface MeetingRange {
  /** 日本時間の軸の上での始まり・終わり（その日の 0 時からの分。end は 1440 まで） */
  startMin: number;
  endMin: number;
  /** 始まりのエポック */
  startEpoch: number;
  endEpoch: number;
  /** 帯の中に現地が土日の都市がある（週末を含めたときの注記用）：都市の添字と曜日 */
  weekendNotes: { index: number; weekday: number }[];
}

export interface MeetingResult {
  /** [都市][刻み] の状態 */
  grid: SlotState[][];
  /** 刻みごとに全員が候補内か */
  ok: boolean[];
  /** 全員が勤務時間内（と週末の条件）にある連続した帯 */
  ranges: MeetingRange[];
  /** 重ならないとき、勤務時間外にはみ出す合計が最小の 1 時間。重なるときは null */
  best: (MeetingRange & { outsideMinutes: number }) | null;
  /** 日本時間の 0 時のエポック */
  dayStartEpoch: number;
}

const isWeekend = (weekday: number) => weekday === 0 || weekday === 6;

function slotCandidate(s: SlotState, includeWeekends: boolean): boolean {
  return s.inHours && (includeWeekends || !isWeekend(s.weekday));
}

/**
 * 日本時間のその日の 24 時間を 15 分刻みにし、全員が勤務時間内の帯を求める。
 * 夏時間の切り替えは刻みごとにオフセットを引き直すので自然に反映される
 */
export function meetingSlots(input: MeetingInput): MeetingResult {
  const { year, month, day, participants, includeWeekends } = input;
  const dayStartEpoch = Date.UTC(year, month - 1, day) - 9 * HOUR_MS; // 日本時間の 0 時（日本に夏時間は無い）
  const grid: SlotState[][] = participants.map((p) => {
    const row: SlotState[] = [];
    for (let i = 0; i < SLOTS_PER_DAY; i++) {
      const w = wallClockAt(dayStartEpoch + i * SLOT_MINUTES * MINUTE_MS, p.timeZone);
      const localMin = w.hour * 60 + w.minute;
      row.push({ inHours: localMin >= p.startMin && localMin < p.endMin, weekday: w.weekday, localMin });
    }
    return row;
  });

  const ok: boolean[] = [];
  for (let i = 0; i < SLOTS_PER_DAY; i++) {
    ok.push(participants.length > 0 && grid.every((row) => slotCandidate(row[i], includeWeekends)));
  }

  const makeRange = (from: number, to: number): MeetingRange => {
    const notes: { index: number; weekday: number }[] = [];
    grid.forEach((row, index) => {
      for (let i = from; i < to; i++) {
        if (isWeekend(row[i].weekday)) {
          if (!notes.some((n) => n.index === index && n.weekday === row[i].weekday)) {
            notes.push({ index, weekday: row[i].weekday });
          }
        }
      }
    });
    return {
      startMin: from * SLOT_MINUTES,
      endMin: to * SLOT_MINUTES,
      startEpoch: dayStartEpoch + from * SLOT_MINUTES * MINUTE_MS,
      endEpoch: dayStartEpoch + to * SLOT_MINUTES * MINUTE_MS,
      weekendNotes: notes,
    };
  };

  const ranges: MeetingRange[] = [];
  let i = 0;
  while (i < SLOTS_PER_DAY) {
    if (!ok[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < SLOTS_PER_DAY && ok[j]) j++;
    ranges.push(makeRange(i, j));
    i = j;
  }

  let best: MeetingResult['best'] = null;
  if (ranges.length === 0 && participants.length > 0) {
    const width = 60 / SLOT_MINUTES;
    // 同じ合計なら、先頭の参加者（基準の都市）が勤務時間内に収まるほうを選ぶ
    let bestOutside = Infinity;
    let bestFirst = Infinity;
    let bestStart = 0;
    for (let s = 0; s + width <= SLOTS_PER_DAY; s++) {
      let outside = 0;
      let first = 0;
      grid.forEach((row, idx) => {
        for (let k = s; k < s + width; k++) {
          if (!slotCandidate(row[k], includeWeekends)) {
            outside += SLOT_MINUTES;
            if (idx === 0) first += SLOT_MINUTES;
          }
        }
      });
      if (outside < bestOutside || (outside === bestOutside && first < bestFirst)) {
        bestOutside = outside;
        bestFirst = first;
        bestStart = s;
      }
    }
    best = { ...makeRange(bestStart, bestStart + width), outsideMinutes: bestOutside };
  }

  return { grid, ok, ranges, best, dayStartEpoch };
}

// ─────────────────────────────── 選んだ都市の保存 ───────────────────────────────

/** URL のクエリ `?c=new-york,london` を slug の配列に（知らない slug・重複は落とし、max 件まで） */
export function parseCityQuery(value: string | null | undefined, known: ReadonlySet<string>, max = 8): string[] {
  if (!value) return [];
  const out: string[] = [];
  for (const raw of value.split(',')) {
    const slug = raw.trim().toLowerCase();
    if (known.has(slug) && !out.includes(slug)) out.push(slug);
    if (out.length >= max) break;
  }
  return out;
}

/** slug の配列を `new-york,london` に */
export function formatCityQuery(slugs: readonly string[]): string {
  return slugs.join(',');
}
