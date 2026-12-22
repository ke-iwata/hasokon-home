/**
 * しりとりのロジック（純関数）。
 *
 * 仕様: docs/features/game-shiritori.md
 *
 * - 入力の正規化（`normalizeKana`：NFKC → カタカナ→ひらがな）
 * - 頭の字（`lastKana`）とルール（「ー」・小さいかな・濁点）
 * - 判定の順番（`judge`。仕様書の「判定の順番」の表をそのまま上から見る）
 * - CPU の3段（よわい・ふつう・つよい）とヒント
 * - 制限時間の時計（`performance.now()` の差で数え、裏のタブでは止める）
 * - 読み上げの声の選び方（端末内の日本語の声だけ）
 *
 * 画面（`app/shiritori/Game.tsx`）は入力と描画だけを持つ。
 * ことばの一覧（`lib/shiritori-words.ts`）はここでは import しない
 * （遅延読み込みにするため。一覧は `buildDictionary` で受け取る）。
 */

// ---------------------------------------------------------------------------
// ルール
// ---------------------------------------------------------------------------

/** のばす音「ー」で終わるとき：とばして前の字／前の字の母音 */
export type LongVowelRule = 'skip' | 'vowel';
/** 小さいかなで終わるとき：大きい字にする／2文字で続ける */
export type SmallKanaRule = 'large' | 'pair';
/** 濁点・半濁点：そのまま／取ってもよい（ば→は） */
export type DakutenRule = 'keep' | 'loose';

export interface Rules {
  longVowel: LongVowelRule;
  smallKana: SmallKanaRule;
  dakuten: DakutenRule;
}

/** 既定のルール（仕様書の表の太字） */
export const DEFAULT_RULES: Rules = { longVowel: 'skip', smallKana: 'large', dakuten: 'keep' };

export const LONG_VOWEL_LABEL: Record<LongVowelRule, string> = {
  skip: '「ー」をとばして前の字',
  vowel: '前の字の母音',
};
export const SMALL_KANA_LABEL: Record<SmallKanaRule, string> = {
  large: '大きい字にする',
  pair: '2文字で続ける',
};
export const DAKUTEN_LABEL: Record<DakutenRule, string> = {
  keep: 'そのまま',
  loose: '取ってもよい',
};

/** 結果の画面に出すルールの1行（家族で揉めないため） */
export function rulesLine(rules: Rules): string {
  const lv = rules.longVowel === 'skip' ? 'とばす' : '母音';
  const sk = rules.smallKana === 'large' ? '大きく' : '2文字';
  const dk = rules.dakuten === 'keep' ? 'そのまま' : '取ってよい';
  return `ー：${lv}・小さい字：${sk}・濁点：${dk}`;
}

// ---------------------------------------------------------------------------
// しばり
// ---------------------------------------------------------------------------

export const THEMES = ['tabemono', 'doubutsu', 'norimono', 'shokubutsu', 'karada', 'ienomono'] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_LABEL: Record<Theme, string> = {
  tabemono: 'たべもの',
  doubutsu: 'どうぶつ',
  norimono: 'のりもの',
  shokubutsu: 'しょくぶつ',
  karada: 'からだ',
  ienomono: 'いえのもの',
};

/** 文字数しばり：なし／3文字だけ／4文字以上 */
export type LengthRule = 'any' | 'three' | 'fourPlus';

export const LENGTH_LABEL: Record<LengthRule, string> = {
  any: 'なし',
  three: '3文字だけ',
  fourPlus: '4文字以上',
};

export interface Shibari {
  theme: Theme | null;
  length: LengthRule;
}

export const NO_SHIBARI: Shibari = { theme: null, length: 'any' };

/** このしばりのことばが少ないと「すぐ終わるかもしれません」と添える境目 */
export const FEW_WORDS = 30;

/** 字数しばりに合うか。字数は打ったかなの数（小さいかな・「ー」も1字） */
export function lengthOk(word: string, rule: LengthRule): boolean {
  const n = [...word].length;
  if (rule === 'three') return n === 3;
  if (rule === 'fourPlus') return n >= 4;
  return true;
}

// ---------------------------------------------------------------------------
// ことばの一覧
// ---------------------------------------------------------------------------

export interface WordEntry {
  /** ひらがな（「ー」を含む） */
  kana: string;
  /** テーマ。無ければ null */
  theme: Theme | null;
  /** 子どもが知っている（CPU「よわい」が選ぶ） */
  easy: boolean;
}

export interface Dictionary {
  words: readonly WordEntry[];
  byKana: ReadonlyMap<string, WordEntry>;
}

export function buildDictionary(words: readonly WordEntry[]): Dictionary {
  const byKana = new Map<string, WordEntry>();
  for (const w of words) byKana.set(w.kana, w);
  return { words, byKana };
}

/** しばりに合うか（テーマ・字数） */
export function shibariOk(entry: WordEntry, shibari: Shibari): boolean {
  if (shibari.theme && entry.theme !== shibari.theme) return false;
  return lengthOk(entry.kana, shibari.length);
}

/** しばりを選ぶ画面に出す「このしばりのことば：約 ◯ 語」 */
export function countForShibari(dict: Dictionary, shibari: Shibari): number {
  let n = 0;
  for (const w of dict.words) if (shibariOk(w, shibari)) n += 1;
  return n;
}

// ---------------------------------------------------------------------------
// かな
// ---------------------------------------------------------------------------

/**
 * 入力の正規化。**順番は NFKC → カタカナ→ひらがな**。
 *
 * 半角の「ｶﾞ」は「ｶ」＋「ﾞ」の2文字で届くので、先に NFKC で「ガ」1文字にまとめる
 * （逆の順だと濁点が浮いて「か」＋「゛」になる）。半角の「ｰ」も「ー」になる。
 * ひらがな・「ー」以外が残っていても、ここでは消さない（`judge` が言い直しにする）。
 */
export function normalizeKana(input: string): string {
  const s = input.normalize('NFKC').trim();
  let out = '';
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    // カタカナ（ァ〜ヶ）→ ひらがな。「ヴ」(30F4) は「ゔ」(3094)。「ー」(30FC) はそのまま
    if (code >= 0x30a1 && code <= 0x30f6) out += String.fromCodePoint(code - 0x60);
    else out += ch;
  }
  return out;
}

/** ひらがなと「ー」だけでできていて、「ー」で始まらないか */
export function isKanaWord(word: string): boolean {
  return /^[ぁ-ゖ][ぁ-ゖー]*$/.test(word);
}

const SMALL_TO_LARGE: Record<string, string> = {
  ぁ: 'あ',
  ぃ: 'い',
  ぅ: 'う',
  ぇ: 'え',
  ぉ: 'お',
  っ: 'つ',
  ゃ: 'や',
  ゅ: 'ゆ',
  ょ: 'よ',
  ゎ: 'わ',
  ゕ: 'か',
  ゖ: 'け',
};

export function isSmallKana(ch: string): boolean {
  return ch in SMALL_TO_LARGE;
}

/** 「ぢ」「づ」は「じ」「ず」と同じにする（ルールで切り替えない） */
function foldDiZu(ch: string): string {
  if (ch === 'ぢ') return 'じ';
  if (ch === 'づ') return 'ず';
  return ch;
}

const VOWEL_ROWS: [string, string][] = [
  ['あかさたなはまやらわがざだばぱぁゃゎゕ', 'あ'],
  ['いきしちにひみりゐぎじぢびぴぃ', 'い'],
  ['うくすつぬふむゆるぐずづぶぷぅゅっゔ', 'う'],
  ['えけせてねへめれゑげぜでべぺぇゖ', 'え'],
  ['おこそとのほもよろをごぞどぼぽぉょ', 'お'],
];

/** 字の母音（「ー」を母音にするルール用）。母音の無い字（ん）は null */
export function vowelOf(ch: string): string | null {
  for (const [row, v] of VOWEL_ROWS) if (row.includes(ch)) return v;
  return null;
}

/** 濁点・半濁点を取った字（ば→は・ぱ→は・ゔ→う）。無い字はそのまま */
export function stripDakuten(ch: string): string {
  const base = ch.normalize('NFD').replace(/[\u3099\u309a]/g, '');
  return base.normalize('NFC');
}

/**
 * 次の人が使う**頭の字**（1字、小さいかなを2文字で続けるルールでは2字のこともある）。
 *
 * - 「ー」をとばす：最後の「ー」を除いた最後の字（コーヒー→ひ）
 * - 「ー」を母音にする：「ー」の前の字の母音（コーヒー→い）
 * - 小さいかなを大きく：ゃ→や（きしゃ→や）
 * - 小さいかなを2文字で：最後の2字（きしゃ→しゃ）。「っ」で終わるときは大きくする
 * - 「ぢ」「づ」は「じ」「ず」
 *
 * 濁点のルールは頭の字そのものは変えない（`headMatches` で「取ってもよい」を見る）。
 */
export function lastKana(word: string, rules: Rules): string {
  const chars = [...word];
  let end = chars.length - 1;
  while (end > 0 && chars[end] === 'ー') end -= 1;
  const endsWithLong = end < chars.length - 1;
  if (endsWithLong && rules.longVowel === 'vowel') {
    const v = vowelOf(chars[end]);
    if (v) return v;
  }
  const last = chars[end];
  if (isSmallKana(last)) {
    if (rules.smallKana === 'pair' && last !== 'っ' && end > 0 && !isSmallKana(chars[end - 1])) {
      return foldDiZu(chars[end - 1]) + last;
    }
    return SMALL_TO_LARGE[last];
  }
  return foldDiZu(last);
}

/** 頭の字として受け付ける字（濁点を取ってよいルールなら清音も） */
export function acceptedHeads(head: string, rules: Rules): string[] {
  const heads = [head];
  if (rules.dakuten === 'loose') {
    const first = [...head][0];
    const plain = stripDakuten(first);
    if (plain !== first) heads.push(plain + head.slice(first.length));
  }
  return heads;
}

/** ことばの頭が、求める頭の字に合うか */
export function headMatches(word: string, head: string, rules: Rules): boolean {
  const chars = [...word];
  const folded = chars.map(foldDiZu).join('');
  return acceptedHeads(head, rules).some((h) => folded.startsWith(h));
}

/** 「ん」で終わるか（「ー」をとばすルールなら「ー」の前の字で見る） */
export function endsWithN(word: string, rules: Rules): boolean {
  const chars = [...word];
  if (rules.longVowel === 'skip') {
    let end = chars.length - 1;
    while (end > 0 && chars[end] === 'ー') end -= 1;
    return chars[end] === 'ん';
  }
  return chars[chars.length - 1] === 'ん';
}

// ---------------------------------------------------------------------------
// 判定（仕様書の「判定の順番」の表）
// ---------------------------------------------------------------------------

export type RetryReason = 'notKana' | 'head' | 'length' | 'notInList' | 'theme';
export type LoseReason = 'used' | 'n' | 'timeout' | 'giveUp';

export type Judgement =
  | { kind: 'retry'; reason: RetryReason; word: string; endsWithN: boolean }
  | { kind: 'lose'; reason: 'used' | 'n'; word: string }
  | { kind: 'ok'; word: string; next: string };

export interface JudgeContext {
  dict: Dictionary;
  rules: Rules;
  shibari: Shibari;
  /** いまの頭の字（`lastKana` の結果） */
  head: string;
  /** この対戦で出たことば（「みんなが OK」で通したことばも含む） */
  used: ReadonlySet<string>;
  /** 「みんなが OK」で一覧・テーマの判定（5）を通すとき true */
  accepted?: boolean;
}

/**
 * 決定したことばを判定する。**上から見て、最初に当たった行で止める**。
 *
 * 1 ひらがな・「ー」だけか → 言い直し
 * 2 頭の字 → 言い直し
 * 3 文字数しばり → 言い直し
 * 4 既に出たか → 負け（一覧より先。出たことは確かなので一覧の穴で負けにならない）
 * 5 一覧・テーマ → 言い直し（「みんなが OK」で通せる）
 * 6 「ん」で終わるか → 負け（一覧の後。一覧に無い打ち間違いで負けにしない）
 * 7 通る
 */
export function judge(input: string, ctx: JudgeContext): Judgement {
  const word = normalizeKana(input);
  const n = isKanaWord(word) && endsWithN(word, ctx.rules);
  if (!isKanaWord(word)) return { kind: 'retry', reason: 'notKana', word, endsWithN: false };
  if (!headMatches(word, ctx.head, ctx.rules)) return { kind: 'retry', reason: 'head', word, endsWithN: n };
  if (!lengthOk(word, ctx.shibari.length)) return { kind: 'retry', reason: 'length', word, endsWithN: n };
  if (ctx.used.has(word)) return { kind: 'lose', reason: 'used', word };
  if (!ctx.accepted) {
    const entry = ctx.dict.byKana.get(word);
    if (!entry) return { kind: 'retry', reason: 'notInList', word, endsWithN: n };
    if (ctx.shibari.theme && entry.theme !== ctx.shibari.theme) {
      return { kind: 'retry', reason: 'theme', word, endsWithN: n };
    }
  }
  if (n) return { kind: 'lose', reason: 'n', word };
  return { kind: 'ok', word, next: lastKana(word, ctx.rules) };
}

/** 言い直しの文言（画面は出すだけ） */
export function retryMessage(j: Extract<Judgement, { kind: 'retry' }>, ctx: Pick<JudgeContext, 'head' | 'shibari'>): string {
  switch (j.reason) {
    case 'notKana':
      return 'ひらがなかカタカナで入れてね';
    case 'head':
      return `「${ctx.head}」ではじまることばを入れてね`;
    case 'length':
      return ctx.shibari.length === 'three' ? '3文字のことばを入れてね' : '4文字以上のことばを入れてね';
    case 'notInList':
      return 'このことばは一覧にありません（負けにはなりません）';
    case 'theme':
      return `「${ctx.shibari.theme ? THEME_LABEL[ctx.shibari.theme] : ''}」の一覧にありません`;
  }
}

/** 負けの文言 */
export function loseMessage(reason: LoseReason, word?: string): string {
  switch (reason) {
    case 'used':
      return `「${word}」はもう出ました`;
    case 'n':
      return '「ん」で終わったので負け';
    case 'timeout':
      return '時間切れ';
    case 'giveUp':
      return 'まいった';
  }
}

// ---------------------------------------------------------------------------
// 候補・CPU・ヒント
// ---------------------------------------------------------------------------

export interface PickContext {
  dict: Dictionary;
  rules: Rules;
  shibari: Shibari;
  head: string;
  used: ReadonlySet<string>;
}

/** 頭の字に合い、まだ出ていない、しばりに合うことば（「ん」で終わるものも含む） */
export function candidates(ctx: PickContext): WordEntry[] {
  return ctx.dict.words.filter(
    (w) => !ctx.used.has(w.kana) && shibariOk(w, ctx.shibari) && headMatches(w.kana, ctx.head, ctx.rules),
  );
}

/** 上のうち「ん」で終わらないもの（続けられることば） */
export function safeCandidates(ctx: PickContext): WordEntry[] {
  return candidates(ctx).filter((w) => !endsWithN(w.kana, ctx.rules));
}

/**
 * その頭の字で続けられる未使用のことばの数（「つよい」が相手に渡す字の重さ）。
 * `exclude` は CPU がいま出そうとしていることば（出したら使用済みになる）。
 */
export function followCount(ctx: PickContext, head: string, exclude?: string): number {
  let n = 0;
  for (const w of ctx.dict.words) {
    if (w.kana === exclude || ctx.used.has(w.kana)) continue;
    if (!shibariOk(w, ctx.shibari) || endsWithN(w.kana, ctx.rules)) continue;
    if (headMatches(w.kana, head, ctx.rules)) n += 1;
  }
  return n;
}

export type CpuLevel = 'weak' | 'normal' | 'strong';
export const CPU_LEVELS: readonly CpuLevel[] = ['weak', 'normal', 'strong'];
export const CPU_LEVEL_LABEL: Record<CpuLevel, string> = { weak: 'よわい', normal: 'ふつう', strong: 'つよい' };

/** よわい CPU がわざと「ん」で終わることばを言う割合（10手に1回くらい） */
export const WEAK_BLUNDER_RATE = 0.1;

export type CpuMove = { kind: 'word'; word: string; blunder: boolean } | { kind: 'giveUp' };

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/**
 * CPU の1手。出せることばが無ければ「まいった」（無限ループ・例外にしない）。
 *
 * - よわい：「やさしい」印のことばから選ぶ（無ければ全体から）。
 *   `WEAK_BLUNDER_RATE` の割合で、わざと「ん」で終わることばを言う
 * - ふつう：続けられることばから無作為に
 * - つよい：相手が続けにくい字（その字ではじまる未使用のことばが少ない字）で終わることばを選ぶ
 */
export function cpuMove(ctx: PickContext, level: CpuLevel, rng: () => number): CpuMove {
  const all = candidates(ctx);
  const safe = all.filter((w) => !endsWithN(w.kana, ctx.rules));
  if (level === 'weak') {
    if (rng() < WEAK_BLUNDER_RATE) {
      const losing = all.filter((w) => endsWithN(w.kana, ctx.rules));
      const easyLosing = losing.filter((w) => w.easy);
      const pool = easyLosing.length > 0 ? easyLosing : losing;
      if (pool.length > 0) return { kind: 'word', word: pick(pool, rng).kana, blunder: true };
    }
    if (safe.length === 0) return { kind: 'giveUp' };
    const easy = safe.filter((w) => w.easy);
    return { kind: 'word', word: pick(easy.length > 0 ? easy : safe, rng).kana, blunder: false };
  }
  if (safe.length === 0) return { kind: 'giveUp' };
  if (level === 'normal') return { kind: 'word', word: pick(safe, rng).kana, blunder: false };
  const best = strongestChoices(ctx, safe);
  return { kind: 'word', word: pick(best, rng).kana, blunder: false };
}

/** 「つよい」の候補：渡す字の続けられる語数が最も少ないことばの集まり */
export function strongestChoices(ctx: PickContext, safe: readonly WordEntry[]): WordEntry[] {
  const memo = new Map<string, number>();
  let min = Infinity;
  let best: WordEntry[] = [];
  for (const w of safe) {
    const next = lastKana(w.kana, ctx.rules);
    // 同じ字の数は1度だけ数える。ただし自分自身が数に入る字は除いて数え直す
    let count = memo.get(next);
    if (count === undefined) {
      count = followCount(ctx, next);
      memo.set(next, count);
    }
    if (headMatches(w.kana, next, ctx.rules)) count -= 1;
    if (count < min) {
      min = count;
      best = [w];
    } else if (count === min) best.push(w);
  }
  return best;
}

/**
 * ヒントのことば（まだ出ていない・「ん」で終わらない・しばりに合う）。
 * `shown` は既にヒントで出したことば（押すたびに次のことばを出す）。無ければ null
 * （画面は「このルール・しばりでは、一覧に見つかりません」と出す）。
 */
export function hintWord(ctx: PickContext, shown: ReadonlySet<string>, rng: () => number): string | null {
  const safe = safeCandidates(ctx);
  const fresh = safe.filter((w) => !shown.has(w.kana));
  const pool = fresh.length > 0 ? fresh : safe;
  if (pool.length === 0) return null;
  const easy = pool.filter((w) => w.easy);
  return pick(easy.length > 0 ? easy : pool, rng).kana;
}

/** 伏せ字のヒント（1文字目と文字数だけ）：「り◯◯」 */
export function maskedHint(word: string): string {
  const chars = [...word];
  return chars[0] + '◯'.repeat(chars.length - 1);
}

export const HINT_NONE = 'このルール・しばりでは、一覧に見つかりません';

// ---------------------------------------------------------------------------
// IME の Enter
// ---------------------------------------------------------------------------

export interface KeyLike {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * Enter で決定してよいか。IME の変換を確定する Enter では決定しない。
 * Safari は `compositionend` の後に `isComposing: false`・`keyCode: 229` の Enter を送るので、
 * `keyCode` も見る。
 */
export function isSubmitKey(e: KeyLike): boolean {
  if (e.key !== 'Enter') return false;
  if (e.isComposing) return false;
  if (e.keyCode === 229) return false;
  return true;
}

// ---------------------------------------------------------------------------
// 制限時間の時計
// ---------------------------------------------------------------------------

export type TimeLimit = 0 | 20 | 10;
export const TIME_LIMITS: readonly TimeLimit[] = [0, 20, 10];

/**
 * 1手ぶんの時計。経過は `now`（`performance.now()`）の差で数える
 * （`setInterval` の回数で数えると、裏のタブで間引かれて狂う）。
 * 止めているあいだ（裏のタブ・OK の確認中・ルールを開いているあいだ・CPU の番）は減らない。
 */
export interface Clock {
  limitMs: number;
  /** 止めるまでに使った時間 */
  usedMs: number;
  /** 動いていれば、動き出した時刻。止まっていれば null */
  since: number | null;
}

export function newClock(limitSec: number): Clock {
  return { limitMs: limitSec * 1000, usedMs: 0, since: null };
}

export function clockRun(c: Clock, now: number): Clock {
  return c.since === null ? { ...c, since: now } : c;
}

export function clockPause(c: Clock, now: number): Clock {
  return c.since === null ? c : { ...c, usedMs: c.usedMs + (now - c.since), since: null };
}

/** 残り時間（ms）。制限なし（limitMs 0）は Infinity */
export function clockRemaining(c: Clock, now: number): number {
  if (c.limitMs <= 0) return Infinity;
  const used = c.usedMs + (c.since === null ? 0 : now - c.since);
  return Math.max(0, c.limitMs - used);
}

export function clockExpired(c: Clock, now: number): boolean {
  return clockRemaining(c, now) <= 0;
}

// ---------------------------------------------------------------------------
// 読み上げ
// ---------------------------------------------------------------------------

export interface VoiceLike {
  lang: string;
  localService: boolean;
  name?: string;
}

/**
 * 読み上げに使う声。**端末内（`localService`）の日本語の声だけ**。
 * ネットの声（Chrome の「Google 日本語」など）は、文字をサーバーへ送って読むので使わない。
 * 無ければ null（読み上げのボタンを出さない）。
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[]): V | null {
  return voices.find((v) => v.localService === true && v.lang.toLowerCase().startsWith('ja')) ?? null;
}

// ---------------------------------------------------------------------------
// 対戦の進行
// ---------------------------------------------------------------------------

/** 最初のことば（ここから「り」ではじめる） */
export const FIRST_WORD = 'しりとり';

/** 往復の数（最初のことばを除いた手数の半分） */
export function roundsOf(chainLength: number): number {
  return Math.floor(Math.max(0, chainLength - 1) / 2);
}

/** 一番長かったことば（最初のことばは除く）。同じ長さなら先に出たほう */
export function longestWord(chain: readonly string[]): string | null {
  let best: string | null = null;
  for (const w of chain.slice(1)) if (best === null || [...w].length > [...best].length) best = w;
  return best;
}

/** 共有文。**出したことばは入れない** */
export function shareText(opts: {
  mode: 'cpu' | 'party';
  level?: CpuLevel;
  won?: boolean;
  rounds: number;
  words: number;
  url: string;
}): string {
  if (opts.mode === 'cpu') {
    const lv = CPU_LEVEL_LABEL[opts.level ?? 'normal'];
    const res = opts.won ? '勝った' : '負けた';
    return `しりとりで CPU（${lv}）に ${opts.rounds} 往復で${res}\n${opts.url}`;
  }
  return `みんなでしりとり、${opts.words} ことば続いた\n${opts.url}`;
}
