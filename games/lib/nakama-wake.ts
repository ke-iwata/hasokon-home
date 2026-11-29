/**
 * ことばのなかま分け — 16個のことばを、4つずつ4つの「なかま」に分ける日替わりパズル
 *
 * 仕様: docs/features/game-nakama-wake.md
 *
 * ここにあるのは**純関数だけ**（判定・おしい・同じ組み合わせ・別解の全探索・日替わり・共有文）。
 * 画面（`app/nakama-wake/Game.tsx`）は入力と描画だけを持つ。問題そのものは
 * `lib/nakama-wake-puzzles.ts`。
 *
 * - 「今日」は**日本時間**の日付（端末のタイムゾーンに依存しない）。`jstDateKey` を通す
 * - 問題の割り当ては「問題の配列の添字 = 公開開始日からの日数」。尽きたら先頭から回す
 * - 共有文には**ことばもなかまの名前も入れない**（★の数の丸数字だけ）
 */

import type { DateKey } from '@/lib/daily';

/** 段。こども（小学生）・ふつう・おとな */
export type Tier = 'kodomo' | 'futsu' | 'otona';
export const TIER_ORDER: readonly Tier[] = ['kodomo', 'futsu', 'otona'];
export const TIER_LABEL: Record<Tier, string> = { kodomo: 'こども', futsu: 'ふつう', otona: 'おとな' };

/** なかまの易しさ（★1 がいちばん易しい） */
export type Star = 1 | 2 | 3 | 4;
export const STARS: readonly Star[] = [1, 2, 3, 4];

/** ことば1つ */
export interface Word {
  /** 画面に出す表記 */
  text: string;
  /** ひらがなのよみ（こどもの段のふりがなに使う） */
  yomi: string;
  /** その語が当てはまる可能性のある、ほかのなかま（同じ問題の★）。ひっかけの印 */
  alsoFits?: Star[];
  /** 固有名詞の印。**付いた語は問題に入れない**（テストが落とす） */
  proper?: boolean;
}

/** なかま1つ（ことば4つ） */
export interface Group {
  name: string;
  star: Star;
  words: Word[];
}

/** 1問（なかま4つ） */
export interface Puzzle {
  groups: Group[];
}

// ---------------------------------------------------------------------------
// 色（★ごと）。Okabe–Ito の配色から当サイトで決めた並び。黄・緑・青・紫の並びは使わない
// ---------------------------------------------------------------------------

export const STAR_COLOR: Record<Star, { name: string; bg: string }> = {
  1: { name: '空色', bg: '#56B4E9' },
  2: { name: '青緑', bg: '#009E73' },
  3: { name: '橙', bg: '#E69F00' },
  4: { name: '赤紫', bg: '#CC79A7' },
};

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** WCAG のコントラスト比 */
export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** その色の上に載せる文字の色（黒と白のうち、コントラストが高いほう） */
export function textColorOn(bg: string): '#000000' | '#FFFFFF' {
  return contrastRatio(bg, '#000000') >= contrastRatio(bg, '#FFFFFF') ? '#000000' : '#FFFFFF';
}

/** ★の丸数字（共有文と画面の印） */
export const STAR_MARK: Record<Star, string> = { 1: '①', 2: '②', 3: '③', 4: '④' };

// ---------------------------------------------------------------------------
// 判定
// ---------------------------------------------------------------------------

/** まちがえてよい回数 */
export const MAX_MISTAKES = 4;

/** 1回の決定で選ぶ数 */
export const PICK = 4;

/** ことばの表記からなかまの★を引く（表記は1問の中で重複しない） */
export function starOf(p: Puzzle, text: string): Star | undefined {
  for (const g of p.groups) if (g.words.some((w) => w.text === text)) return g.star;
  return undefined;
}

export function groupOf(p: Puzzle, star: Star): Group {
  const g = p.groups.find((x) => x.star === star);
  if (!g) throw new Error(`★${star} のなかまがありません`);
  return g;
}

/** 16語（なかまの★の順に並んだまま）。画面では `shuffleWords` で混ぜる */
export function allWords(p: Puzzle): Word[] {
  return [...p.groups].sort((a, b) => a.star - b.star).flatMap((g) => g.words);
}

/** 1問の途中経過。**答えは持たない**（日付と段から作り直せる） */
export interface PlayState {
  /** 決定した組み合わせ（表記の並び。順番どおり） */
  guesses: string[][];
  /** 解けたなかまの★（解いた順） */
  solved: Star[];
  /** まちがえた回数 */
  mistakes: number;
}

export const EMPTY_STATE: PlayState = { guesses: [], solved: [], mistakes: 0 };

export type Verdict = 'correct' | 'one-away' | 'wrong' | 'repeat' | 'invalid';

/** 同じ組み合わせかを見るためのキー（並び順によらない） */
export function guessKey(texts: readonly string[]): string {
  return [...texts].sort().join('\u0000');
}

export function isWon(s: PlayState): boolean {
  return s.solved.length === 4;
}

export function isLost(s: PlayState): boolean {
  return s.mistakes >= MAX_MISTAKES;
}

export function isOver(s: PlayState): boolean {
  return isWon(s) || isLost(s);
}

/**
 * 4つ選んで「これで決定」。
 *
 * - 4つが同じなかま → `correct`（そのなかまが解ける）
 * - 4つのうち3つが同じなかま → `one-away`（「おしい！」。まちがい1回）
 * - それ以外 → `wrong`（まちがい1回）
 * - 前と同じ組み合わせ → `repeat`（**まちがいに数えない**）
 * - 4つでない・解けたなかまの語・問題にない語・終わった後 → `invalid`（何もしない）
 */
export function submit(p: Puzzle, s: PlayState, picked: readonly string[]): { state: PlayState; verdict: Verdict; star?: Star } {
  if (isOver(s) || picked.length !== PICK || new Set(picked).size !== PICK) return { state: s, verdict: 'invalid' };
  const stars = picked.map((t) => starOf(p, t));
  if (stars.some((x) => x === undefined || s.solved.includes(x))) return { state: s, verdict: 'invalid' };
  const key = guessKey(picked);
  if (s.guesses.some((g) => guessKey(g) === key)) return { state: s, verdict: 'repeat' };

  const guesses = [...s.guesses, [...picked]];
  const counts = new Map<Star, number>();
  for (const x of stars as Star[]) counts.set(x, (counts.get(x) ?? 0) + 1);
  const top = Math.max(...counts.values());
  if (top === PICK) {
    const star = (stars as Star[])[0];
    return { state: { ...s, guesses, solved: [...s.solved, star] }, verdict: 'correct', star };
  }
  return { state: { ...s, guesses, mistakes: s.mistakes + 1 }, verdict: top === PICK - 1 ? 'one-away' : 'wrong' };
}

/** 終わったあとに開く、解けなかったなかま（易しい順） */
export function unsolvedStars(s: PlayState): Star[] {
  return STARS.filter((x) => !s.solved.includes(x));
}

/** ★の易しい順に解けたか（全部解けたときだけ true になりうる） */
export function solvedInOrder(s: PlayState): boolean {
  return isWon(s) && s.solved.every((x, i) => x === i + 1);
}

/** 保存から戻した途中経過を、その問題で筋の通る形にそろえる（壊れた値は捨てる） */
export function sanitizeState(p: Puzzle, value: unknown): PlayState {
  if (!value || typeof value !== 'object') return EMPTY_STATE;
  const raw = (value as Partial<PlayState>).guesses;
  if (!Array.isArray(raw)) return EMPTY_STATE;
  // 決定の履歴から作り直す（solved・mistakes を保存値のまま信じない）
  let s = EMPTY_STATE;
  for (const g of raw.slice(0, 16)) {
    if (!Array.isArray(g) || !g.every((t) => typeof t === 'string')) continue;
    s = submit(p, s, g as string[]).state;
  }
  return s;
}

// ---------------------------------------------------------------------------
// 別解の全探索
// ---------------------------------------------------------------------------

/**
 * 16語を、各語の候補（自分のなかま＋`alsoFits`）の中から4つずつのなかまに割り当てる
 * 分け方が何通りあるか（`limit` で打ち切る）。**1 でなければ別解がある**。
 *
 * 16語を4つずつに分ける組み合わせは 2,627,625 通りだが、候補で枝を刈るので一瞬で終わる。
 */
export function countPartitions(p: Puzzle, limit = 2): number {
  const words = p.groups.flatMap((g) => g.words.map((w) => [g.star, ...(w.alsoFits ?? [])].filter((x, i, a) => a.indexOf(x) === i)));
  const room = new Map<Star, number>(STARS.map((x) => [x, PICK]));
  let found = 0;
  const walk = (i: number) => {
    if (found >= limit) return;
    if (i === words.length) {
      found++;
      return;
    }
    for (const x of words[i]) {
      const left = room.get(x) ?? 0;
      if (left === 0) continue;
      room.set(x, left - 1);
      walk(i + 1);
      room.set(x, left);
    }
  };
  walk(0);
  return found;
}

/** 16語を4つずつに分ける組み合わせの総数（16!/(4!^4·4!)）。仕様書の数の確かめに使う */
export function totalPartitions(): number {
  const fact = (n: number): number => (n <= 1 ? 1 : n * fact(n - 1));
  return fact(16) / (fact(4) ** 4 * fact(4));
}

// ---------------------------------------------------------------------------
// 語の長さ（幅 390px の 4×4 で1枚およそ 85px に、折り返さず収める）
// ---------------------------------------------------------------------------

const KANA_ONLY = /^[ぁ-ゖァ-ヺー・]+$/u;

/** ひらがな・カタカナ（長音を含む）だけの語か */
export function isKanaOnly(text: string): boolean {
  return KANA_ONLY.test(text);
}

/** 段ごとの、表記の文字数の上限 */
export function maxLength(tier: Tier, word: Word): number {
  if (tier === 'kodomo') return 6;
  return isKanaOnly(word.text) ? 7 : 5;
}

/** 長さの判定に使う文字数（こどもはひらがな表示＝よみ、ほかは表記） */
export function lengthOf(tier: Tier, word: Word): number {
  return [...(tier === 'kodomo' ? word.yomi : word.text)].length;
}

/** カードの文字の大きさ（px）。長い語は縮める。**12px を割らない** */
export const CARD_FONT_MAX = 18;
export const CARD_FONT_MIN = 12;
/**
 * 1枚のカードで字を並べられる幅（px）。390px 幅で1枚 86px から枠 1px×2 を引いた値。
 * 7文字 × 12px = 84px がちょうど入る（Playwright で実測。`app/globals.css` の `.nw-card`）
 */
export const CARD_TEXT_WIDTH = 84;

/**
 * 字数からカードの文字の大きさ（px）。画面では CSS（`.nw-label` の clamp）が同じ計算を
 * カードの実際の幅で行う。ここは仕様の 390px 幅での値で、テストが「12px を割らない」を確かめる
 */
export function fontSizeFor(chars: number): number {
  if (chars <= 0) return CARD_FONT_MAX;
  return Math.max(CARD_FONT_MIN, Math.min(CARD_FONT_MAX, Math.floor(CARD_TEXT_WIDTH / chars)));
}

// ---------------------------------------------------------------------------
// 日替わり（日本時間の0時に替わる）
// ---------------------------------------------------------------------------

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 日本時間の日付キー（端末のタイムゾーンに依存しない） */
export function jstDateKey(date: Date = new Date()): DateKey {
  const d = new Date(date.getTime() + JST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function toDays(key: DateKey): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** `from` から `key` まで何日か（前の日は負） */
export function daysBetween(from: DateKey, key: DateKey): number {
  return Math.round(toDays(key) - toDays(from));
}

/** 日付キーに日数を足す */
export function addDays(key: DateKey, days: number): DateKey {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** その日の問題の添字（公開開始日からの日数。尽きたら先頭から回す） */
export function puzzleIndex(key: DateKey, epoch: DateKey, length: number): number {
  const n = daysBetween(epoch, key);
  return ((n % length) + length) % length;
}

/**
 * れんしゅうで遊べる過去の日（新しい順）。**今日と未来は出さない**。
 * 公開開始日より前は1日も無い。尽きて回った日は同じ問題になるので、
 * 1周ぶん（`length` 日）までにとどめる。
 */
export function practiceDays(today: DateKey, epoch: DateKey, length: number): DateKey[] {
  const past = Math.min(Math.max(daysBetween(epoch, today), 0), length);
  return Array.from({ length: past }, (_, i) => addDays(today, -(i + 1)));
}

/** 問題が尽きるまで残り何日か（`coversUntil` の日を含めて数える。過ぎていれば 0 以下） */
export function daysLeft(today: DateKey, coversUntil: DateKey): number {
  return daysBetween(today, coversUntil) + 1;
}

/** 残りがこの日数を切ったら、ビルドで警告のログを出す（失敗にはしない） */
export const WARN_DAYS = 30;

export function coverageWarning(today: DateKey, coversUntil: DateKey): string | null {
  const left = daysLeft(today, coversUntil);
  if (left >= WARN_DAYS) return null;
  return `[nakama-wake] 日替わりの問題が残り ${Math.max(left, 0)} 日です（${coversUntil} まで）。lib/nakama-wake-puzzles.ts に問題を足してください`;
}

// ---------------------------------------------------------------------------
// 共有文（ネタバレしない）
// ---------------------------------------------------------------------------

/** 1回の決定を、選んだ4語の★の丸数字で表す（例：`②②③②`） */
export function guessMarks(p: Puzzle, guess: readonly string[]): string {
  return guess.map((t) => STAR_MARK[starOf(p, t) ?? 1]).join('');
}

/**
 * 共有文。**ことばもなかまの名前も入れない**。色の四角の絵文字も使わない。
 *
 * 1行目「ことばのなかま分け 12/20 ふつう まちがい1回」、2行目に決定の並び、3行目に URL。
 */
export function shareText(params: { dateKey: DateKey; tier: Tier; puzzle: Puzzle; state: PlayState; url: string }): string {
  const { dateKey, tier, puzzle, state, url } = params;
  const label = `${dateKey.slice(5, 7)}/${dateKey.slice(8, 10)}`;
  const result = isWon(state) ? (state.mistakes === 0 ? 'まちがい0回' : `まちがい${state.mistakes}回`) : 'おしくも終了';
  const head = `ことばのなかま分け ${label} ${TIER_LABEL[tier]} ${result}`;
  return [head, state.guesses.map((g) => guessMarks(puzzle, g)).join(' '), url].join('\n');
}

// ---------------------------------------------------------------------------
// 並べ替え（シャッフル）
// ---------------------------------------------------------------------------

/** Fisher–Yates。乱数は注入する（テストで固定できるように） */
export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------------------
// 問題の書き方（`lib/nakama-wake-puzzles.ts` を読みやすく書くための小さな記法）
// ---------------------------------------------------------------------------

/**
 * `g(★, 'なかまの名前', 'ことば ことば/よみ ことば@2 …')`
 *
 * - ことばは空白で区切る。よみは `/` の後（ひらがな・カタカナだけの語は省略できる。カタカナはひらがなに直す）
 * - `@2` のように★を付けると `alsoFits`（そのなかまにも当てはまりそうな語＝ひっかけ）
 */
export function g(star: Star, name: string, spec: string): Group {
  const words = spec
    .trim()
    .split(/\s+/)
    .map((token): Word => {
      const [body, ...fits] = token.split('@');
      const [text, yomi] = body.split('/');
      const alsoFits = fits.map((f) => Number(f) as Star);
      return {
        text,
        yomi: yomi ?? toHiragana(text),
        ...(alsoFits.length ? { alsoFits } : {}),
      };
    });
  return { name, star, words };
}

/** カタカナをひらがなに（長音はそのまま） */
export function toHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** なかま4つで1問 */
export function q(...groups: Group[]): Puzzle {
  return { groups };
}
