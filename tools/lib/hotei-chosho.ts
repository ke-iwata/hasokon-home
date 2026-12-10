/**
 * 法定調書の提出 判定（源泉徴収票・支払調書・e-Tax 30枚基準）
 *
 * 仕様: docs/features/hotei-chosho-teishutsu-hantei.md
 *
 * 種類ごとの枚数と支払額（しきい値を超える人数）から、
 * 「どの調書を・何枚・紙でよいか電子か・期限はいつか」を返す。
 * DOM / React に依存しない純関数だけを置く。
 *
 * 【データ更新箇所】毎年11月に、翌年1月提出分の手引で
 *   SUBMISSION_YEARS（提出年・期限）・HOSHU_CATEGORIES・FUDOSAN_THRESHOLDS を見直す。
 *   次回は 2027-11（令和9年分・2028年提出）。
 *
 * 出典（一次資料）:
 * - 国税庁「令和8年分 給与所得の源泉徴収票等の法定調書の作成と提出の手引」
 *   https://www.nta.go.jp/publication/pamph/hotei/tebiki2026/PDF/02.pdf （給与－3「源泉徴収票のみなし提出の特例」）
 *   https://www.nta.go.jp/publication/pamph/hotei/tebiki2026/PDF/14.pdf （e-Tax 等による提出義務）
 * - 国税庁 特設ページ「源泉徴収票のみなし提出の特例」
 *   https://www.nta.go.jp/users/gensen/hotei/index/minashi.htm
 * - 国税庁 タックスアンサー No.7455「法定調書の光ディスク等又はe-Taxによる提出義務基準」
 *   https://www.nta.go.jp/taxes/shiraberu/taxanswer/hotei/7455.htm
 *
 * 照合の記録（2026-12-10 実装時）:
 * - 国税庁サイトは起票時に続いて実装時も 503 で、本文を直接開けなかった。
 *   国税庁ページ（特設ページ・手引 給与－3）の検索要約と税理士事務所の解説で次を確かめた
 *   1. みなし提出は、給与支払報告書を eLTAX・光ディスク等・**書面のどれで出しても**効く
 *      → 仕様書の (a)。紙で出す場合も「税務署には出さなくてよい」と返す（MINASHI_PAPER_OK）
 *   2. 税務署提出用の源泉徴収票の提出範囲は、給与支払報告書の提出範囲と同じに揃えられた
 *      （給与支払報告書を出す人の分が、そのまま税務署にも出したものとみなされる）
 *   3. 出すものが給与所得の源泉徴収票だけなら、法定調書合計表も要らない
 *   4. 給与支払報告書の電子提出の義務は、基準年（前々年）に税務署へ出すべきだった
 *      源泉徴収票の枚数（改正前の提出範囲で数える）が 30枚以上かで判定する
 * - **公開（stage: public）の前に、国税庁の手引で金額基準とみなし提出を一次資料で照合し、
 *   PRIMARY_SOURCE_CHECKED を true にすること**（tests/hotei-chosho.test.ts が落とす）
 */

/** 一次資料（国税庁の手引の本文）で照合済みか。public にする前に true にする */
export const PRIMARY_SOURCE_CHECKED = false;

/**
 * 給与支払報告書を紙（書面）で出しても、みなし提出が効くか。
 * 2026-12-10 時点の確認では「eLTAX・光ディスク等・書面のいずれでも」（仕様書の着手条件 2. の (a)）
 */
export const MINASHI_PAPER_OK = true;

/** 電子提出（e-Tax・クラウド等・光ディスク等）が義務になる、基準年の枚数（以上） */
export const ELECTRONIC_THRESHOLD = 30;

// ---------------------------------------------------------------------------
// 提出年ごとの定数
// ---------------------------------------------------------------------------

/** 1回分の提出（毎年1月）の定数。年が変わったらここに1組足す */
export interface SubmissionYear {
  /** 提出する年（暦年）。2027 なら 2027年1月に出す */
  submitYear: number;
  /** 提出期限（YYYY-MM-DD）。1/31 が土日なら翌月曜 */
  deadline: string;
}

/**
 * 【データ更新箇所】確かめた提出年だけを並べる。
 * 2027年提出（令和8年分）：1/31 が日曜なので 2027-02-01（月）
 */
export const SUBMISSION_YEARS: readonly SubmissionYear[] = [{ submitYear: 2027, deadline: '2027-02-01' }];

/** 西暦 → 令和の年 */
export function reiwa(year: number): number {
  return year - 2018;
}

/** 「2025年（令和7年）」 */
export function yearLabel(year: number): string {
  return `${year}年（令和${reiwa(year)}年）`;
}

/** 「令和8年分」 */
export function bunLabel(year: number): string {
  return `令和${reiwa(year)}年分`;
}

/** 'YYYY-MM-DD' の曜日（0=日） */
function weekday(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** 'YYYY-MM-DD' どうしの日数差（b − a） */
export function daysBetween(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/**
 * 例年の期限（1月31日。土日なら翌月曜）。祝日は見ない。
 * SUBMISSION_YEARS の期限がこの決まりに合っているかをテストで確かめるためのもの。
 * **画面には、確かめていない年の期限としてこの値を出さない**
 */
export function usualDeadline(submitYear: number): string {
  const jan31 = `${submitYear}-01-31`;
  const w = weekday(jan31);
  if (w === 6) return `${submitYear}-02-02`;
  if (w === 0) return `${submitYear}-02-01`;
  return jan31;
}

/** 今日の日付から見た「今回の提出」 */
export interface SubmissionContext {
  /** 提出する年 */
  submitYear: number;
  /** 基準年（提出する年の前々年） */
  baseYear: number;
  /** 出す年分（提出する年の前年分）。「令和8年分」 */
  bunLabel: string;
  /** 基準年に出したものの中心となる年分（基準年の前年分）。「令和6年分」 */
  baseBunLabel: string;
  /** 期限。手引で確かめていない年は null */
  deadline: string | null;
  /** 期限まで何日か（当日は 0）。期限が null のときは null。マイナスは返さない */
  daysLeft: number | null;
  /** SUBMISSION_YEARS で確かめた年か。false なら「国税庁の公表待ち」と出す */
  confirmed: boolean;
}

/**
 * 今日の日付から、今回の提出（期限がまだ来ていない最初の提出）を返す。
 * 期限を過ぎたら次の年に切り替える。次の年の定数がまだ無ければ confirmed: false・期限 null
 */
export function submissionFor(today: string): SubmissionContext {
  const sorted = [...SUBMISSION_YEARS].sort((a, b) => a.submitYear - b.submitYear);
  const current = sorted.find((s) => today <= s.deadline);
  if (current) {
    return makeContext(current.submitYear, current.deadline, today);
  }
  // 確かめた年はすべて期限後（定数の更新を忘れている）。最後に確かめた年の次か、
  // 今日から見た次の1月提出（2/2 までは今年、それより後は来年）の遅いほう
  const last = sorted[sorted.length - 1];
  const todayYear = Number(today.slice(0, 4));
  const guess = today.slice(5) <= '02-02' ? todayYear : todayYear + 1;
  const submitYear = Math.max(last ? last.submitYear + 1 : guess, guess);
  return makeContext(submitYear, null, today);
}

function makeContext(submitYear: number, deadline: string | null, today: string): SubmissionContext {
  return {
    submitYear,
    baseYear: submitYear - 2,
    bunLabel: bunLabel(submitYear - 1),
    baseBunLabel: bunLabel(submitYear - 3),
    deadline,
    daysLeft: deadline === null ? null : Math.max(0, daysBetween(today, deadline)),
    confirmed: deadline !== null,
  };
}

/**
 * 基準年の枚数の欄のラベル（仕様書で文言を固定している）。
 * 2027年提出なら「2025年（令和7年）1〜12月に税務署へ提出すべきだった枚数」
 */
export function baseCountLabel(ctx: SubmissionContext): string {
  return `${yearLabel(ctx.baseYear)}1〜12月に税務署へ提出すべきだった枚数`;
}

/** ラベルの下の補足。「令和7年分ではない」を必ず書く */
export function baseCountHint(ctx: SubmissionContext): string {
  return `主に${ctx.baseBunLabel}として${ctx.baseYear}年1月に出したもの。${ctx.baseYear + 1}年1月に出した${bunLabel(ctx.baseYear)}ではありません`;
}

// ---------------------------------------------------------------------------
// 調書の種類と金額基準
// ---------------------------------------------------------------------------

export type PayerKind = 'corporation' | 'realEstateDealer' | 'individual';

export const PAYER_LABEL: Record<PayerKind, string> = {
  corporation: '法人',
  realEstateDealer: '個人事業主（不動産業者）',
  individual: '個人事業主（それ以外）',
};

export type DocKind =
  | 'kyuyo'
  | 'taishoku'
  | 'hoshu'
  | 'fudosanShiyo'
  | 'fudosanJoto'
  | 'fudosanAssen'
  | 'sonota';

export const DOC_KINDS: readonly DocKind[] = [
  'kyuyo',
  'taishoku',
  'hoshu',
  'fudosanShiyo',
  'fudosanJoto',
  'fudosanAssen',
  'sonota',
];

/** チェック欄に出す短い名前 */
export const DOC_SHORT: Record<DocKind, string> = {
  kyuyo: '給与',
  taishoku: '退職手当',
  hoshu: '報酬・料金',
  fudosanShiyo: '不動産の使用料等',
  fudosanJoto: '不動産の譲渡の対価',
  fudosanAssen: '不動産等のあっせん手数料',
  sonota: 'その他',
};

/** 結果に出す調書の名前 */
export const DOC_NAME: Record<DocKind, string> = {
  kyuyo: '給与所得の源泉徴収票',
  taishoku: '退職所得の源泉徴収票',
  hoshu: '報酬、料金、契約金及び賞金の支払調書',
  fudosanShiyo: '不動産の使用料等の支払調書',
  fudosanJoto: '不動産等の譲受けの対価の支払調書',
  fudosanAssen: '不動産等の売買又は貸付けのあっせん手数料の支払調書',
  sonota: 'その他の法定調書',
};

/** 不動産の3種。法人と不動産業者である個人だけが対象 */
export const FUDOSAN_KINDS: readonly DocKind[] = ['fudosanShiyo', 'fudosanJoto', 'fudosanAssen'];

/** その支払者に、その種類の提出義務がありうるか */
export function docAppliesTo(doc: DocKind, payer: PayerKind): boolean {
  if (FUDOSAN_KINDS.includes(doc)) return payer !== 'individual';
  return true;
}

/**
 * 【データ更新箇所】不動産の3種の提出範囲（同じ人へのその年の支払の合計が、この額を**超える**もの）。
 * 手引「不動産の使用料等の支払調書」「不動産等の譲受けの対価の支払調書」「あっせん手数料の支払調書」
 */
export const FUDOSAN_THRESHOLDS: Record<'fudosanShiyo' | 'fudosanJoto' | 'fudosanAssen', number> = {
  fudosanShiyo: 150_000,
  fudosanJoto: 1_000_000,
  fudosanAssen: 150_000,
};

/** 報酬・料金等の支払調書の区分 */
export interface HoshuCategory {
  id: string;
  label: string;
  /** 同じ人へのその年の支払の合計が、この額を**超える**と提出 */
  threshold: number;
}

/**
 * 【データ更新箇所】報酬・料金等の支払調書の提出範囲。手引「報酬、料金、契約金及び賞金の支払調書」
 */
export const HOSHU_CATEGORIES: readonly HoshuCategory[] = [
  {
    id: 'general',
    label: '弁護士・税理士・司法書士等の報酬、原稿料・講演料・デザイン料、芸能人・スポーツ選手等への報酬 ほか',
    threshold: 50_000,
  },
  { id: 'gaiko', label: '外交員・集金人・電力量計の検針人・プロボクサーの報酬', threshold: 500_000 },
  { id: 'hostess', label: 'バー・キャバレー等のホステス等の報酬', threshold: 500_000 },
  { id: 'koukoku', label: '広告宣伝のための賞金', threshold: 500_000 },
  { id: 'shinryo', label: '社会保険診療報酬支払基金が支払う診療報酬', threshold: 500_000 },
  { id: 'keiba', label: '馬主に支払う競馬の賞金', threshold: 750_000 },
];

/** 年間の支払額が提出範囲に入るか（しきい値「超」。ちょうどは入らない） */
export function isOverThreshold(annualAmount: number, threshold: number): boolean {
  return annualAmount > threshold;
}

/** 金額を「15万円」のように */
export function manYen(v: number): string {
  return `${(v / 10_000).toLocaleString('ja-JP')}万円`;
}

// ---------------------------------------------------------------------------
// 判定
// ---------------------------------------------------------------------------

/** 基準年の枚数 */
export type BaseCount =
  | { kind: 'count'; n: number }
  /** 0枚・その年は提出が無かった（開業・設立前など） */
  | { kind: 'none' }
  /** わからない */
  | { kind: 'unknown' };

/** 給与支払報告書を市区町村へどう出すか */
export type ReportMethod = 'electronic' | 'paper' | 'undecided';

export interface DocInput {
  base: BaseCount;
  /**
   * 今回（令和8年分など）税務署へ出す枚数。
   * 報酬・不動産はしきい値を超える人数、退職手当は支払が確定した人数（居住者）。
   * 給与は使わない（みなし提出で税務署へは出さない）
   */
  count: number;
  /** 給与だけ：給与支払報告書を市区町村へどう出すか */
  reportMethod?: ReportMethod;
}

export interface HoteiInput {
  payer: PayerKind;
  /** チェックした種類だけを入れる */
  docs: Partial<Record<DocKind, DocInput>>;
}

/** 提出方法の判定 */
export type Method =
  /** e-Tax・クラウド等・光ディスク等が必要 */
  | 'electronic'
  /** 紙でもよい */
  | 'paper'
  /** 基準年の枚数がわからないので保留 */
  | 'pending';

/** 基準年の枚数から、電子提出が要るか */
export function methodFromBase(base: BaseCount): Method {
  if (base.kind === 'unknown') return 'pending';
  if (base.kind === 'none') return 'paper';
  return base.n >= ELECTRONIC_THRESHOLD ? 'electronic' : 'paper';
}

export interface DocResult {
  doc: DocKind;
  name: string;
  /** 税務署へ出すか */
  submit: boolean;
  /** 税務署へ出す枚数 */
  count: number;
  /** 税務署への提出方法。submit が false なら null */
  method: Method | null;
  /** 結論の1文（断定しない書き方） */
  conclusion: string;
  /** 理由の1文 */
  reason: string;
  /** 給与だけ：市区町村への給与支払報告書の提出方法 */
  localReport?: {
    method: Method;
    text: string;
    /** 紙で出すつもりだが、電子が必要な枚数 */
    paperConflict: boolean;
  };
}

export type NoteKey = 'eltaxError' | 'ichigenka' | 'paperInvalid' | 'myNumber' | 'baseNone' | 'baseUnknown';

export const NOTE_TEXT: Record<NoteKey, string> = {
  eltaxError:
    'eLTAX の送信がエラーで終わると、提出していない扱いになります。送信したら受付結果（受付完了の通知）まで確かめてください。',
  ichigenka:
    '源泉徴収票と給与支払報告書を一度に作って出せた eLTAX の「一元化」機能は、2026年9月で終わりました。古い記事の手順に注意してください。',
  paperInvalid:
    'e-Tax 等が必要な種類を紙で出しても、提出したことになりません（e-Tax・クラウド等・光ディスク等のどれかで出します）。',
  myNumber:
    '個人番号（マイナンバー）は、税務署・市区町村に出すものには書き、本人に渡す源泉徴収票には書きません。',
  baseNone:
    '基準年に提出が無かった種類は、今回の枚数が30枚以上でも電子の義務はかかりません。今回の枚数は2年後の提出の判定に使います。',
  baseUnknown:
    '基準年の枚数がわからない種類は、提出方法の判定を保留にしています。基準年に税務署へ出した控え（e-Tax の送信履歴・法定調書合計表の控え）の枚数を数えてください。',
};

export interface HoteiResult {
  docs: DocResult[];
  /** 法定調書合計表が要るか */
  summaryTableNeeded: boolean;
  summaryTableReason: string;
  notes: NoteKey[];
}

function baseText(base: BaseCount, ctx: SubmissionContext): string {
  if (base.kind === 'none') return `${ctx.baseYear}年に提出が無かった`;
  if (base.kind === 'unknown') return `${ctx.baseYear}年の枚数がわからない`;
  const cmp = base.n >= ELECTRONIC_THRESHOLD ? '≧' : '<';
  return `${ctx.baseYear}年に提出すべきだった枚数 ${base.n}枚 ${cmp} ${ELECTRONIC_THRESHOLD}枚`;
}

const METHOD_TEXT: Record<Method, string> = {
  electronic: 'e-Tax 等が必要',
  paper: '紙でもよい',
  pending: '提出方法は保留',
};

function sanitizeBase(base: BaseCount): BaseCount {
  if (base.kind !== 'count') return base;
  const n = Number.isFinite(base.n) ? Math.max(0, Math.floor(base.n)) : 0;
  return n === 0 ? { kind: 'none' } : { kind: 'count', n };
}

function judgeKyuyo(input: DocInput, ctx: SubmissionContext): DocResult {
  const base = sanitizeBase(input.base);
  const method = methodFromBase(base);
  const reportMethod = input.reportMethod ?? 'undecided';
  const paperConflict = reportMethod === 'paper' && method === 'electronic';
  const localText =
    method === 'electronic'
      ? `市区町村への給与支払報告書は eLTAX 等（電子）で出すものにあたります（${baseText(base, ctx)}）`
      : method === 'paper'
        ? `市区町村への給与支払報告書は紙でもよいにあたります（${baseText(base, ctx)}）`
        : `市区町村への給与支払報告書を紙で出せるかは保留です（${baseText(base, ctx)}）`;

  // MINASHI_PAPER_OK が true なので、出し方を問わずみなし提出が効く。
  // false に変わったら、紙のときに「税務署へ提出範囲の人数分を出す」分岐（仕様書の (b)）を足すこと
  return {
    doc: 'kyuyo',
    name: DOC_NAME.kyuyo,
    submit: false,
    count: 0,
    method: null,
    conclusion: '税務署には出さなくてよい',
    reason:
      reportMethod === 'paper'
        ? '給与支払報告書を市区町村へ出せば、紙で出しても税務署へ出したものとみなされます（みなし提出）'
        : '給与支払報告書を市区町村へ出せば、税務署へ出したものとみなされます（みなし提出）',
    localReport: { method, text: localText, paperConflict },
  };
}

function judgeOther(doc: DocKind, input: DocInput, payer: PayerKind, ctx: SubmissionContext): DocResult {
  const name = DOC_NAME[doc];
  if (!docAppliesTo(doc, payer)) {
    return {
      doc,
      name,
      submit: false,
      count: 0,
      method: null,
      conclusion: '出さなくてよい',
      reason: '不動産の支払調書は、法人と不動産業者である個人が出すものです',
    };
  }
  const count = Number.isFinite(input.count) ? Math.max(0, Math.floor(input.count)) : 0;
  if (count === 0) {
    return {
      doc,
      name,
      submit: false,
      count: 0,
      method: null,
      conclusion: '出さなくてよい',
      reason:
        doc === 'taishoku'
          ? `${ctx.bunLabel}として支払が確定した退職手当がありません`
          : '提出範囲（支払額の基準）を超える支払先がありません',
    };
  }
  const base = sanitizeBase(input.base);
  const method = methodFromBase(base);
  return {
    doc,
    name,
    submit: true,
    count,
    method,
    conclusion: `${count}枚・${METHOD_TEXT[method]}`,
    reason:
      doc === 'taishoku'
        ? `${ctx.bunLabel}から、居住者の分はすべて出します（${baseText(base, ctx)}）`
        : baseText(base, ctx),
  };
}

/**
 * 判定の本体。チェックした種類ごとに1行を返す（DOC_KINDS の順）
 */
export function judge(input: HoteiInput, ctx: SubmissionContext): HoteiResult {
  const docs: DocResult[] = [];
  for (const doc of DOC_KINDS) {
    const d = input.docs[doc];
    if (!d) continue;
    docs.push(doc === 'kyuyo' ? judgeKyuyo(d, ctx) : judgeOther(doc, d, input.payer, ctx));
  }

  const others = docs.filter((r) => r.doc !== 'kyuyo' && r.submit);
  const kyuyo = docs.find((r) => r.doc === 'kyuyo');
  const summaryTableNeeded = others.length > 0 || (kyuyo?.submit ?? false);
  const summaryTableReason = summaryTableNeeded
    ? `税務署へ出す法定調書（${[...(kyuyo?.submit ? [kyuyo] : []), ...others].map((r) => DOC_SHORT[r.doc]).join('・')}）があるため、合計表も出します。合計表には実際に出すものだけを書きます`
    : kyuyo
      ? '税務署へ出すものが給与所得の源泉徴収票だけで、みなし提出を使うため、合計表も要りません'
      : '税務署へ出す法定調書が無いため、合計表も要りません';

  const notes: NoteKey[] = [];
  const checkedBases = DOC_KINDS.flatMap((k) => {
    const d = input.docs[k];
    if (!d) return [];
    const r = docs.find((x) => x.doc === k);
    // 給与は市区町村への提出方法に効くので常に見る。ほかは税務署へ出すときだけ
    if (k !== 'kyuyo' && !r?.submit) return [];
    return [sanitizeBase(d.base)];
  });
  if (kyuyo && (input.docs.kyuyo?.reportMethod ?? 'undecided') !== 'paper') notes.push('eltaxError');
  if (kyuyo) notes.push('ichigenka');
  const needsElectronic =
    docs.some((r) => r.submit && r.method === 'electronic') || kyuyo?.localReport?.method === 'electronic';
  if (needsElectronic) notes.push('paperInvalid');
  if (checkedBases.some((b) => b.kind === 'none')) notes.push('baseNone');
  if (checkedBases.some((b) => b.kind === 'unknown')) notes.push('baseUnknown');
  if (kyuyo || docs.some((r) => r.submit)) notes.push('myNumber');

  return { docs, summaryTableNeeded, summaryTableReason, notes };
}
