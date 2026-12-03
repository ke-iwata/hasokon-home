/**
 * 年金の繰上げ・繰下げ 損益分岐 計算機の計算ロジック（純関数）。
 *
 * 仕様: docs/features/nenkin-kuriage-kurisage.md
 *
 * 出典（2026-12-03 確認。両ページの更新日 2026-12-01）:
 * - 日本年金機構「年金の繰下げ受給」
 *   https://www.nenkin.go.jp/service/jukyu/seido/roureinenkin/kuriage-kurisage/20140421-02.html
 * - 日本年金機構「年金の繰上げ受給」
 *   https://www.nenkin.go.jp/service/jukyu/seido/roureinenkin/kuriage-kurisage/20140421-01.html
 * - 根拠条文：国民年金法28条（繰下げ）・附則9条の2（繰上げ）、厚生年金保険法44条の3（繰下げ）・
 *   附則7条の3（繰上げ）、国民年金法施行令4条の5・12条（率）
 *
 * ## 年齢の数え方（「年齢月」）
 * 年齢は**月の通し番号**で持つ（65歳0か月 = 780）。「◯歳に達した月」は誕生日の**前日**が属する月
 * （年齢計算ニ関スル法律）なので、1日生まれは誕生月の前月になる。
 * 受け取りは「受給権・申出の月」S の**翌月分から**なので、支払いの流れは年齢月 S+1, S+2, … に置く。
 * 損益分岐の年齢は「その月の分まで受け取ると超える」年齢月で、暦の「◯年◯月分」もその月をそのまま出す
 * （仕様書の例：1966-08-15 生まれ・70歳開始 → 81歳11か月（2048年7月分））。
 *
 * ## 計算の単位
 * 同額で並ぶ月（0.4%×60か月で190か月目）を浮動小数の誤差で取り違えないよう、
 * 累計は「年額 × 千分率」の**整数**で持つ（1か月分の額 × 12000）。
 */

// 【データ更新箇所】率・上限（2022-04 施行の改正から変わっていない）
/** 繰下げの増額率（千分率／月）。0.7% */
export const KURISAGE_PERMILLE_PER_MONTH = 7;
/** 繰上げの減額率（千分率／月）。昭和37年4月2日以後生まれは 0.4% */
export const KURIAGE_PERMILLE_NEW = 4;
/** 同。昭和37年4月1日以前生まれは 0.5% */
export const KURIAGE_PERMILLE_OLD = 5;
/** 繰上げ 0.5% になる生年月日の最後の日（昭和37年4月1日） */
export const KURIAGE_OLD_RATE_LAST_BIRTH = '1962-04-01';
/** 繰下げの上限が70歳になる生年月日の最後の日（昭和27年4月1日） */
export const KURISAGE_70_LAST_BIRTH = '1952-04-01';

// 【データ更新箇所】満額の目安（年度で変わる。4月の改定時に見直す）
/**
 * 老齢基礎年金の満額（令和8年度・昭和31年4月2日以後生まれ、年額）。
 * 年額は100円単位の公表値で、月額70,608円（年金生活者支援給付金の免除単価 11,768円 × 6 と一致。
 * lib/nenkin-shien-kyufukin.ts）。4月の改定時に日本年金機構の公表値で見直す
 */
export const BASIC_FULL_AMOUNT = { fiscalYear: '令和8年度', yearly: 847_300, monthly: 70_608 } as const;

/** 年齢月。65歳0か月 = 780 */
export const AGE65 = 65 * 12;
/** 繰下げの申出ができる最初の年齢月（66歳0か月）。65歳1〜11か月は選べない */
export const KURISAGE_MIN = 66 * 12;
/** 繰上げの最初の年齢月（60歳0か月） */
export const KURIAGE_MIN = 60 * 12;
/** みなし増額の対象になる請求時の年齢月の範囲（70歳0か月〜80歳になる前） */
export const MINASHI_FROM = 70 * 12;
export const MINASHI_UNTIL = 80 * 12;
/** みなし増額で一括で受け取る月数（5年） */
export const MINASHI_MONTHS = 60;
/** 累計を追いかける上限（120歳0か月） */
export const HORIZON = 120 * 12;

/** 開始年齢ごとの表に並べる年齢（上限を超える行は出さない） */
export const TABLE_AGES = [60, 62, 63, 64, 65, 66, 67, 68, 70, 72, 75] as const;

// ---- 日付 ----

export interface Ymd {
  y: number;
  m: number; // 1-12
  d: number;
}

/** 'YYYY-MM-DD' を読む。暦に無い日は null */
export function parseYmd(s: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  if (d > last) return null;
  return { y, m: mo, d };
}

/** 年月の通し番号（西暦年 × 12 + 月 − 1） */
export function monthIndex(y: number, m: number): number {
  return y * 12 + (m - 1);
}

/** 通し番号 → 「2048年7月」 */
export function monthLabel(index: number): string {
  return `${Math.floor(index / 12)}年${(index % 12) + 1}月`;
}

/** 年齢月 → 「81歳11か月」 */
export function ageLabel(ageMonth: number): string {
  const y = Math.floor(ageMonth / 12);
  const mo = ageMonth % 12;
  return `${y}歳${mo}か月`;
}

function cmpYmd(a: Ymd, b: string): number {
  const s = `${String(a.y).padStart(4, '0')}-${String(a.m).padStart(2, '0')}-${String(a.d).padStart(2, '0')}`;
  return s < b ? -1 : s > b ? 1 : 0;
}

/**
 * 年齢月0の暦の通し番号。これに年齢月を足すと「その年齢に達した月」になる。
 * 1日生まれは前日（前月末）に年をとるので1か月前にずれる
 */
export function ageOrigin(birth: Ymd): number {
  return monthIndex(birth.y, birth.m) - (birth.d === 1 ? 1 : 0);
}

/** 65歳に達した月（暦の通し番号） */
export function reach65Month(birth: Ymd): number {
  return ageOrigin(birth) + AGE65;
}

/** 65歳に達する日（誕生日の前日）。'YYYY-MM-DD' */
export function reach65Date(birth: Ymd): string {
  const t = new Date(Date.UTC(birth.y + 65, birth.m - 1, birth.d - 1));
  return t.toISOString().slice(0, 10);
}

/** 計算基準日の時点の年齢月 */
export function ageMonthAt(birth: Ymd, base: Ymd): number {
  return monthIndex(base.y, base.m) - ageOrigin(birth);
}

/** 繰上げの減額率（千分率／月）。昭和37年4月1日以前生まれは 5、それ以後は 4 */
export function kuriagePermillePerMonth(birth: Ymd): number {
  return cmpYmd(birth, KURIAGE_OLD_RATE_LAST_BIRTH) <= 0 ? KURIAGE_PERMILLE_OLD : KURIAGE_PERMILLE_NEW;
}

/**
 * 繰下げの上限（年齢月）。昭和27年4月1日以前生まれは70歳、それ以後は75歳。
 * （平成29年3月31日以前に受給権が発生した人も70歳だが、昭和27年4月2日以後生まれの
 * 65歳到達は平成29年4月1日以後なので、生年月日だけで決まる）
 */
export function kurisageMaxAge(birth: Ymd): number {
  return (cmpYmd(birth, KURISAGE_70_LAST_BIRTH) <= 0 ? 70 : 75) * 12;
}

/**
 * 開始年齢月 S の増減率（千分率）。65歳0か月は0、繰上げは負、繰下げは正。
 * 上限を過ぎて請求しても率は上限のまま（75歳なら +840‰）
 */
export function ratePermille(birth: Ymd, start: number): number {
  if (start < AGE65) return -kuriagePermillePerMonth(birth) * (AGE65 - Math.max(start, KURIAGE_MIN));
  const n = Math.min(start, kurisageMaxAge(birth)) - AGE65;
  return KURISAGE_PERMILLE_PER_MONTH * n;
}

/** 千分率 → 「+42.0%」「−24.0%」「0.0%」 */
export function rateLabel(permille: number): string {
  const sign = permille > 0 ? '+' : permille < 0 ? '−' : '';
  return `${sign}${(Math.abs(permille) / 10).toFixed(1)}%`;
}

export type SelectBlock =
  | 'ok'
  | 'before-60' // 60歳より前
  | 'gap-65' // 65歳1〜11か月（66歳になる前は繰下げできない）
  | 'over-max' // 上限（75歳／70歳）を超える
  | 'past' // 計算基準日より前（いまからは選べない）
  | 'already-receiving'; // すでに受け取り始めている人の繰下げ

export interface SelectContext {
  birth: Ymd;
  /** 計算基準日 */
  base: Ymd;
  /** すでに（65歳から）受け取り始めている */
  alreadyReceiving?: boolean;
}

/**
 * 開始年齢月を選べるか。制度上ありえない（60歳前・65歳1〜11か月・上限超え）ものと、
 * 計算基準日から見て選べないもの（過ぎた月・受け取り始めた後の繰下げ）を分ける。
 * 65歳0か月（本来の受け取り）は、過ぎていてもさかのぼって請求できるので常に選べる
 */
export function selectBlock(start: number, ctx: SelectContext): SelectBlock {
  if (start < KURIAGE_MIN) return 'before-60';
  if (start > AGE65 && start < KURISAGE_MIN) return 'gap-65';
  if (start > kurisageMaxAge(ctx.birth)) return 'over-max';
  if (start === AGE65) return 'ok';
  if (start > AGE65 && ctx.alreadyReceiving) return 'already-receiving';
  if (start < ageMonthAt(ctx.birth, ctx.base)) return 'past';
  return 'ok';
}

/** 制度上ありうる開始年齢月か（計算基準日を問わない） */
export function isStructurallyValid(start: number, birth: Ymd): boolean {
  const b = selectBlock(start, { birth, base: { y: 0, m: 1, d: 1 } });
  return b === 'ok' || b === 'past';
}

/** 選べる「年」の一覧（60〜上限） */
export function selectableYears(birth: Ymd): number[] {
  const out: number[] = [];
  for (let y = 60; y * 12 <= kurisageMaxAge(birth); y++) out.push(y);
  return out;
}

/** その「年」で選べる「月」の一覧。65歳は0か月だけ、上限の年も0か月だけ */
export function selectableMonths(birth: Ymd, year: number): number[] {
  const out: number[] = [];
  for (let m = 0; m < 12; m++) if (isStructurallyValid(year * 12 + m, birth)) out.push(m);
  return out;
}

// ---- 累計の計算 ----

export interface PensionInput {
  birth: Ymd;
  /** 65歳時点の老齢基礎年金（年額・円） */
  basicYearly: number;
  /** 65歳時点の老齢厚生年金（年額・円）。加給年金は含めない */
  koseiYearly: number;
  /** 加給年金（年額・円）。0 ならなし */
  kakyuYearly?: number;
  /** 配偶者の生年月日。あれば配偶者が65歳に達した月の分まで加給年金を出す */
  spouseBirth?: Ymd | null;
  /** 在職で止まる老齢厚生年金の月額（円）。65歳以後に働いている間 */
  stoppedMonthly?: number;
  /** 退職する年齢（歳）。その年齢0か月の翌月分から停止をやめる。null なら働き続ける */
  retireAge?: number | null;
}

export interface StartChoice {
  /** 老齢基礎年金の開始年齢月 */
  basic: number;
  /** 老齢厚生年金の開始年齢月 */
  kosei: number;
}

/**
 * 繰上げは基礎と厚生を**同時に**請求する決まり（どちらか一方だけは繰り上げられない）。
 * 別々に選べるのは繰下げ（と65歳）だけ
 */
export function choiceError(c: StartChoice): string | null {
  if ((c.basic < AGE65 || c.kosei < AGE65) && c.basic !== c.kosei) {
    return '繰上げは老齢基礎年金と老齢厚生年金を同時に請求します。繰り上げるときは基礎と厚生を同じ開始年齢にしてください';
  }
  return null;
}

interface Flows {
  /** その年齢月の分の受取額（1か月分 × 12000） */
  at: (t: number) => number;
  /** 最初に支払いがある年齢月（最も早い開始 + 1） */
  firstPaid: number;
  /** 両方の受け取りが始まって以降の年齢月 */
  allStarted: number;
}

function retireMonth(input: PensionInput): number {
  return input.retireAge == null ? Number.POSITIVE_INFINITY : input.retireAge * 12;
}

/** 在職停止の月額 s（円）を、その月に止まっているか（65歳以後・退職月まで） */
function isWorking(t: number, input: PensionInput): boolean {
  return (input.stoppedMonthly ?? 0) > 0 && t > AGE65 && t <= retireMonth(input);
}

/**
 * 厚生年金の繰下げ加算額（年額 × 1000）。もとは「65歳時点の老齢厚生年金 × 平均支給率」。
 * 待機期間（65歳に達した月から申出月の前月まで）のうち働いていた月は、
 * 在職停止の分を差し引いて数える。停止の月額は待機期間中ずっと同じとみなす
 */
export function koseiKurisageAddition(input: PensionInput, start: number): number {
  const birth = input.birth;
  const capped = Math.min(start, kurisageMaxAge(birth));
  const n = capped - AGE65;
  if (n <= 0) return 0;
  const ky = Math.max(0, input.koseiYearly);
  const s = Math.min(Math.max(0, input.stoppedMonthly ?? 0) * 12, ky);
  // 待機期間の各月 t（780..capped-1）について、その月の分（t+1 の流れ）が止まっていたか
  let stoppedMonths = 0;
  for (let t = AGE65; t < capped; t++) if (isWorking(t + 1, input)) stoppedMonths++;
  return KURISAGE_PERMILLE_PER_MONTH * (n * ky - stoppedMonths * s);
}

/** 平均支給率（0〜1）。表示用 */
export function averagePayoutRatio(input: PensionInput, start: number): number {
  const n = Math.min(start, kurisageMaxAge(input.birth)) - AGE65;
  if (n <= 0 || input.koseiYearly <= 0) return 1;
  return koseiKurisageAddition(input, start) / (KURISAGE_PERMILLE_PER_MONTH * n * input.koseiYearly);
}

function spouseEndAgeMonth(input: PensionInput): number {
  if (!input.spouseBirth) return Number.POSITIVE_INFINITY;
  return reach65Month(input.spouseBirth) - ageOrigin(input.birth);
}

function flowsFor(input: PensionInput, c: StartChoice, opts: { kakyu: boolean }): Flows {
  const birth = input.birth;
  const by = Math.max(0, input.basicYearly);
  const ky = Math.max(0, input.koseiYearly);
  const basicMonthly = by * (1000 + ratePermille(birth, c.basic)); // × 12000
  const koseiRate = ratePermille(birth, c.kosei);
  // 「本来の額」の部分（在職停止がかかる）と、繰下げ加算額（止まらない）を分ける
  const koseiBase = c.kosei < AGE65 ? ky * (1000 + koseiRate) : ky * 1000;
  const koseiAdd = c.kosei > AGE65 ? koseiKurisageAddition(input, c.kosei) : 0;
  const stopped = Math.min(Math.max(0, input.stoppedMonthly ?? 0) * 12000, koseiBase);
  const kakyu = opts.kakyu ? Math.max(0, input.kakyuYearly ?? 0) * 1000 : 0;
  const spouseEnd = spouseEndAgeMonth(input);
  return {
    at(t) {
      let v = 0;
      if (t > c.basic) v += basicMonthly;
      if (t > c.kosei) {
        const working = isWorking(t, input);
        v += koseiBase + koseiAdd - (working ? stopped : 0);
        // 加給年金：65歳以後・厚生年金を受け取っている月・配偶者が65歳の月まで。
        // 老齢厚生年金が全額止まる月は加給年金も止まる
        const fullyStopped = working && koseiBase > 0 && stopped >= koseiBase;
        if (kakyu > 0 && t > AGE65 && t <= spouseEnd && !fullyStopped) v += kakyu;
      }
      return v;
    },
    firstPaid: Math.min(c.basic, c.kosei) + 1,
    allStarted: Math.max(c.basic, c.kosei, AGE65),
  };
}

export interface BreakEven {
  /** 超える側の累計が初めて上回る年齢月 */
  ageMonth: number;
  /** その月の暦（通し番号） */
  calendarMonth: number;
  /** 超えるのは選んだ開始（'choice'）か、65歳受給（'base'）か */
  overtaker: 'choice' | 'base';
}

/**
 * 損益分岐：後から受け取り始める側の累計が、先に受け取り始めた側の累計を
 * **「超える」最初の月**（同額で並んだだけの月は数えない）。
 * 65歳受給（基礎・厚生とも65歳0か月）と比べる。差が出ない・120歳までに超えないときは null
 */
export function breakEven(
  input: PensionInput,
  c: StartChoice,
  opts: { kakyu?: boolean } = {},
): BreakEven | null {
  const withKakyu = opts.kakyu ?? true;
  const o = flowsFor(input, c, { kakyu: withKakyu });
  const b = flowsFor(input, { basic: AGE65, kosei: AGE65 }, { kakyu: withKakyu });
  const from = Math.min(o.firstPaid, AGE65 + 1);
  let diff = 0;
  let leader = 0;
  for (let t = from; t <= HORIZON; t++) {
    diff += o.at(t) - b.at(t);
    // 両方の受け取りが出そろうまでは、先に受け取り始めた側が前に出ているだけ
    if (t < o.allStarted) continue;
    const s = Math.sign(diff);
    // 先に前に出た側（leader）を決め、反対側が「超えた」最初の月を探す。同額（0）は超えていない
    if (leader === 0) {
      leader = s;
      continue;
    }
    if (s === -leader) return found(t, s);
  }
  return null;

  function found(t: number, sign: number): BreakEven {
    return {
      ageMonth: t,
      calendarMonth: ageOrigin(input.birth) + t,
      overtaker: sign > 0 ? 'choice' : 'base',
    };
  }
}

/** ある年齢月までの累計（円）。グラフ用 */
export function cumulativeAt(input: PensionInput, c: StartChoice, ageMonth: number): number {
  const f = flowsFor(input, c, { kakyu: true });
  let sum = 0;
  for (let t = f.firstPaid; t <= ageMonth; t++) sum += f.at(t);
  return sum / 12000;
}

/** 累計の折れ線（年齢月ごと。step か月おき） */
export function cumulativeSeries(
  input: PensionInput,
  c: StartChoice,
  fromAge: number,
  toAge: number,
  step = 6,
): { ageMonth: number; total: number }[] {
  const f = flowsFor(input, c, { kakyu: true });
  const out: { ageMonth: number; total: number }[] = [];
  let sum = 0;
  for (let t = Math.min(f.firstPaid, fromAge); t <= toAge; t++) {
    if (t >= f.firstPaid) sum += f.at(t);
    if (t >= fromAge && (t - fromAge) % step === 0) out.push({ ageMonth: t, total: sum / 12000 });
  }
  return out;
}

export interface Amounts {
  basicRate: number;
  koseiRate: number;
  /** 受け取り開始後の年額（円。在職停止・加給年金を含めない） */
  basicYearly: number;
  koseiYearly: number;
  totalYearly: number;
  totalMonthly: number;
  /** 65歳受給の年額との比（千分率。基礎と厚生の加重） */
  totalRatePermille: number;
}

/** 開始年齢ごとの年金額（在職停止・加給年金を含めない、制度上の額） */
export function amountsFor(input: PensionInput, c: StartChoice): Amounts {
  const by = Math.max(0, input.basicYearly);
  const ky = Math.max(0, input.koseiYearly);
  const basicRate = ratePermille(input.birth, c.basic);
  const koseiRate = ratePermille(input.birth, c.kosei);
  const basicYearly = Math.round((by * (1000 + basicRate)) / 1000);
  const koseiYearly = Math.round((ky * (1000 + koseiRate)) / 1000);
  const totalYearly = basicYearly + koseiYearly;
  const base = by + ky;
  return {
    basicRate,
    koseiRate,
    basicYearly,
    koseiYearly,
    totalYearly,
    totalMonthly: Math.round(totalYearly / 12),
    totalRatePermille: base > 0 ? Math.round(((totalYearly - base) * 1000) / base) : 0,
  };
}

/** 厚生年金を繰り下げて待っている間に受け取れない加給年金（円）と、その月数 */
export function kakyuLost(input: PensionInput, c: StartChoice): { months: number; amount: number } {
  const kk = Math.max(0, input.kakyuYearly ?? 0);
  if (kk <= 0 || c.kosei <= AGE65) return { months: 0, amount: 0 };
  const end = Math.min(c.kosei, spouseEndAgeMonth(input));
  let months = 0;
  for (let t = AGE65 + 1; t <= end; t++) months++;
  return { months, amount: Math.round((kk * months) / 12) };
}

export interface TableRow {
  age: number;
  start: number;
  block: SelectBlock;
  amounts: Amounts;
  breakEven: BreakEven | null;
}

/** 開始年齢ごとの表（基礎・厚生とも同じ年齢で始める）。上限を超える行は出さない */
export function startTable(input: PensionInput, ctx: SelectContext): TableRow[] {
  return TABLE_AGES.filter((a) => a * 12 <= kurisageMaxAge(input.birth)).map((age) => {
    const start = age * 12;
    const c = { basic: start, kosei: start };
    return {
      age,
      start,
      block: selectBlock(start, ctx),
      amounts: amountsFor(input, c),
      breakEven: start === AGE65 ? null : breakEven(input, c),
    };
  });
}

// ---- 特例的な繰下げみなし増額 ----

export interface Minashi {
  eligible: boolean;
  /** 対象外の理由 */
  reason?: string;
  /** 申出があったとみなす年齢月（請求の5年前） */
  deemedAgeMonth?: number;
  ratePermille?: number;
  /** 一括で受け取る5年分（円） */
  lumpSum?: number;
  /** その後の年額（円） */
  yearlyAfter?: number;
}

/**
 * 70歳以後に、繰下げをやめて65歳からの本来の年金をさかのぼって請求したとき。
 * 請求の5年前に繰下げの申出があったとみなして増額し、5年分を一括で受け取る。
 * 昭和27年4月2日以後生まれが対象。80歳以後の請求は対象外
 * （5年前より前から障害・遺族年金の受給権がある場合も対象外。画面で注記する）
 */
export function minashiZougaku(input: PensionInput, claimAgeMonth: number): Minashi {
  if (kurisageMaxAge(input.birth) < 75 * 12) {
    return { eligible: false, reason: '昭和27年4月1日以前生まれの方は、特例的な繰下げみなし増額の対象外です' };
  }
  if (claimAgeMonth < MINASHI_FROM) {
    return { eligible: false, reason: '70歳になる前の請求は、5年分をさかのぼって受け取る本来の請求になります（増額なし）' };
  }
  if (claimAgeMonth >= MINASHI_UNTIL) {
    return { eligible: false, reason: '80歳以後の請求は対象外です（5年より前の分は時効で受け取れません）' };
  }
  const deemed = claimAgeMonth - MINASHI_MONTHS;
  const rate = ratePermille(input.birth, deemed);
  const yearly = Math.round(((Math.max(0, input.basicYearly) + Math.max(0, input.koseiYearly)) * (1000 + rate)) / 1000);
  return {
    eligible: true,
    deemedAgeMonth: deemed,
    ratePermille: rate,
    lumpSum: Math.round((yearly * MINASHI_MONTHS) / 12),
    yearlyAfter: yearly,
  };
}

// ---- グラフ ----

/**
 * グラフの viewBox の幅（＝表示幅の px）。文字を実寸で描くため、表示幅をそのまま使う。
 * 測れないとき（0）は 640。極端に狭い・広いときは 200〜720 に収める
 */
export function chartWidth(clientWidth: number): number {
  if (!Number.isFinite(clientWidth) || clientWidth <= 0) return 640;
  return Math.round(Math.min(720, Math.max(200, clientWidth)));
}

/** x 軸の目盛りの間隔（歳）。狭い画面では10歳おきに間引く */
export function xTickStep(width: number): number {
  return width < 480 ? 10 : 5;
}

// ---- 計測 ----

/** GA4 の tool_use に送る区分（金額・生年月日は送らない） */
export function startCategory(c: StartChoice): 'kuriage' | 'age65' | 'kurisage' {
  if (c.basic < AGE65 || c.kosei < AGE65) return 'kuriage';
  if (c.basic > AGE65 || c.kosei > AGE65) return 'kurisage';
  return 'age65';
}

// ---- 在職老齢年金 計算機からの受け渡し ----

/** 受け渡しに使う sessionStorage のキー。URL のクエリには載せない（GA4 の page_location に流れるため） */
export const HANDOFF_KEY = 'hasokon:nenkin-kurisage:handoff';
/** 受け渡し先のパス（クエリなし） */
export const HANDOFF_PATH = '/nenkin-kurisage/';

export interface Handoff {
  /** 在職で止まる老齢厚生年金の月額（円） */
  stoppedMonthly: number;
  /** 老齢厚生年金（報酬比例部分）の年額（円） */
  koseiYearly?: number;
  /** 老齢基礎年金の年額（円） */
  basicYearly?: number;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function writeHandoff(storage: StorageLike, data: Handoff): void {
  try {
    storage.setItem(HANDOFF_KEY, JSON.stringify(data));
  } catch {
    // 保存できない環境（プライベートモード等）では受け渡さない
  }
}

/** 読んだら即削除する。壊れた値は捨てて null */
export function readHandoff(storage: StorageLike): Handoff | null {
  let raw: string | null = null;
  try {
    raw = storage.getItem(HANDOFF_KEY);
    storage.removeItem(HANDOFF_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.round(x) : undefined);
    const stoppedMonthly = num(v.stoppedMonthly);
    if (stoppedMonthly === undefined) return null;
    return { stoppedMonthly, koseiYearly: num(v.koseiYearly), basicYearly: num(v.basicYearly) };
  } catch {
    return null;
  }
}
