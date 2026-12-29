/**
 * ババ抜き（ジジ抜きも）のロジック。純関数だけで、画面は `app/babanuki/Game.tsx`。
 *
 * 仕様: docs/features/game-babanuki.md
 *
 * - 席は 0（あなた）→ 1（下家）→ … → 最後（上家）→ 0 の順に回る（画面では 下 → 右 → 上 → 左）。
 *   **各自、1 つ前の人（上家）から 1 枚引く**。あなたは上家から引き、下家があなたから引く
 * - 1 手は「引く（`draw`）」→「組を見せたあと捨て札へ（`settle`）」に割ってある。
 *   組ができた 2 枚を光らせてから捨てるため（games/CLAUDE.md 8）。組ができなければ `draw` の中で進める
 * - **CPU は他人の手札を見ない。** CPU の関数（`rollFaces`・`cpuArrange`・`cpuChooseDraw`）に渡すのは
 *   自分の手札・引く相手の**枚数**・`CpuMemory`（自分で観測した事実）だけ
 */

import { shuffle, type Rank, type Suit } from './cards';

/** 札 1 枚。`rank: 0` がジョーカー（`suit: null`） */
export interface BCard {
  id: number;
  rank: Rank | 0;
  suit: Suit | null;
}

export type Mode = 'baba' | 'jiji';
export type Level = 'easy' | 'normal' | 'hard';
export type Players = 3 | 4 | 5;
export type Phase = 'draw' | 'pair' | 'finished';
/** 遊ぶ人の席 */
export const HUMAN = 0;

export const MODES: Record<Mode, { label: string }> = {
  baba: { label: 'ババ抜き' },
  jiji: { label: 'ジジ抜き' },
};

export const LEVELS: Record<Level, { label: string }> = {
  easy: { label: 'やさしい' },
  normal: { label: 'ふつう' },
  hard: { label: 'つよい' },
};

export const PLAYER_OPTIONS: readonly Players[] = [3, 4, 5];

/** 大富豪・麻雀と同じ呼び名（4 人のとき）。3・5 人だけここで持つ（仕様書「席の呼び名」） */
export const SEAT_NAMES_4 = ['あなた', '下家', '対面', '上家'] as const;

export function seatNames(players: Players): readonly string[] {
  if (players === 3) return ['あなた', '下家', '上家'];
  if (players === 5) return ['あなた', '下家', '対面右', '対面左', '上家'];
  return SEAT_NAMES_4;
}

export const JOKER_RANK = 0;
export function isJoker(c: BCard): boolean {
  return c.rank === JOKER_RANK;
}

/** 52 枚（ババ抜きはジョーカーを足して 53 枚） */
export function makeBabaDeck(mode: Mode): BCard[] {
  const suits: Suit[] = ['spade', 'heart', 'diamond', 'club'];
  const deck: BCard[] = [];
  let id = 0;
  for (const suit of suits) {
    for (let r = 1; r <= 13; r += 1) deck.push({ id: id++, rank: r as Rank, suit });
  }
  if (mode === 'baba') deck.push({ id: id++, rank: JOKER_RANK, suit: null });
  return deck;
}

/** 札の総数（手札＋捨て札＋組の途中＋ジジ）。ババ抜き 53・ジジ抜き 52 */
export function totalCards(mode: Mode): number {
  return mode === 'baba' ? 53 : 52;
}

/**
 * 同じ数字の 2 枚組を全部捨てる。3 枚なら 2 枚だけ捨てて 1 枚残す。ジョーカーは組にならない。
 * 残す札の並びは元の並びのまま
 */
export function discardPairs(hand: readonly BCard[]): { hand: BCard[]; discarded: BCard[] } {
  const byRank = new Map<number, BCard[]>();
  for (const c of hand) {
    if (isJoker(c)) continue;
    const list = byRank.get(c.rank) ?? [];
    list.push(c);
    byRank.set(c.rank, list);
  }
  const drop = new Set<number>();
  const discarded: BCard[] = [];
  for (const list of byRank.values()) {
    const n = Math.floor(list.length / 2) * 2;
    for (let i = 0; i < n; i += 1) {
      drop.add(list[i].id);
      discarded.push(list[i]);
    }
  }
  return { hand: hand.filter((c) => !drop.has(c.id)), discarded };
}

/** 自分の手札の見せ方：数字順。ジョーカーは今の位置（`index`）のまま残す */
export function sortHuman(hand: readonly BCard[]): BCard[] {
  const j = hand.findIndex(isJoker);
  const rest = hand
    .filter((c) => !isJoker(c))
    .sort((a, b) => a.rank - b.rank || (a.suit ?? '').localeCompare(b.suit ?? ''));
  if (j < 0) return rest;
  const out = [...rest];
  out.splice(Math.min(j, out.length), 0, hand[j]);
  return out;
}

/** ジョーカーを `to` 番目へ動かす（ほかの札は数字順のまま） */
export function moveJoker(hand: readonly BCard[], to: number): BCard[] {
  const j = hand.findIndex(isJoker);
  if (j < 0) return [...hand];
  const rest = hand.filter((c) => !isJoker(c));
  const out = [...rest];
  out.splice(Math.max(0, Math.min(to, out.length)), 0, hand[j]);
  return out;
}

/**
 * 「シャッフル」。CPU が見るのは裏の並びだけで、意味を持つのはジョーカーの位置なので、
 * **数字の札は見やすい数字順のまま、ジョーカーを無作為の位置へ混ぜる**
 */
export function shuffleJoker(hand: readonly BCard[], rng: () => number): BCard[] {
  return moveJoker(hand, Math.floor(rng() * hand.length));
}

/** 位置を 3 つに分ける（端から 1/3 ずつ） */
export type Pos = 'left' | 'middle' | 'right';
export function posOf(index: number, length: number): Pos {
  if (length <= 0) return 'middle';
  const k = Math.min(2, Math.floor((index * 3) / length));
  return k === 0 ? 'left' : k === 1 ? 'middle' : 'right';
}

/** その区分に入る位置の一覧 */
export function indicesAt(pos: Pos, length: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < length; i += 1) if (posOf(i, length) === pos) out.push(i);
  return out;
}

/** 局をまたいで覚える件数の上限 */
export const MEMORY_LIMIT = 20;

/** 「つよい」の記憶。**CPU が自分で観測できた事実だけ**（仕様書「つよいの記憶」） */
export interface CpuMemory {
  /** この CPU が遊ぶ人から引いた札がジョーカーだったときの、引いた位置 */
  jokerDrawnFrom: Pos[];
  /** 遊ぶ人がこの CPU から引いた位置 */
  playerDrewAt: Pos[];
  /** いま遊ぶ人がジョーカーを持っていると、この CPU が知っているか */
  knowsPlayerHasJoker: boolean;
}

export function emptyMemory(): CpuMemory {
  return { jokerDrawnFrom: [], playerDrewAt: [], knowsPlayerHasJoker: false };
}

function pushCapped(list: readonly Pos[], p: Pos): Pos[] {
  return [...list, p].slice(-MEMORY_LIMIT);
}

/** 新しい局を始めるとき。位置の記録は残し、その局だけの知識は消す */
export function memoryForNewRound(m: CpuMemory): CpuMemory {
  return { ...m, knowsPlayerHasJoker: false };
}

/** 引いた 1 枚を、引かれた CPU・引いた CPU が覚える */
export function rememberDraw(
  memories: readonly CpuMemory[],
  ev: { drawer: number; source: number; index: number; count: number; joker: boolean },
): CpuMemory[] {
  const out = memories.map((m) => ({ ...m }));
  const pos = posOf(ev.index, ev.count);
  if (ev.drawer === HUMAN && ev.source !== HUMAN) {
    const m = out[ev.source];
    m.playerDrewAt = pushCapped(m.playerDrewAt, pos);
    // 自分のジョーカーを遊ぶ人に引かれた：遊ぶ人がジョーカーを持っていると知る
    if (ev.joker) m.knowsPlayerHasJoker = true;
  }
  if (ev.source === HUMAN && ev.drawer !== HUMAN) {
    const m = out[ev.drawer];
    if (ev.joker) {
      m.jokerDrawnFrom = pushCapped(m.jokerDrawnFrom, pos);
      m.knowsPlayerHasJoker = false;
    }
  }
  return out;
}

/** 記録のうちいちばん多い位置（同数なら左・真ん中・右の順で先のもの）。記録が無ければ null */
export function mostCommon(list: readonly Pos[]): Pos | null {
  if (list.length === 0) return null;
  const order: Pos[] = ['left', 'middle', 'right'];
  let best: Pos = 'left';
  let bestN = -1;
  for (const p of order) {
    const n = list.filter((x) => x === p).length;
    if (n > bestN) {
      best = p;
      bestN = n;
    }
  }
  return best;
}

// ------------------------------------------------------------------ 顔のくせ

export type Face = 'neutral' | 'grimace' | 'smirk';
export const FACE_EMOJI: Record<Face, string> = { neutral: '😐', grimace: '😬', smirk: '😏' };
export const FACE_LABEL: Record<Face, string> = { neutral: 'ふつうの顔', grimace: 'しまった顔', smirk: 'にやり顔' };

/**
 * 持ち上げられたときに 😬・😏 が出る確率（仕様書「顔のくせ」の表）。
 * つよい はジョーカーと普通の札で同じ確率（顔は手がかりにならない）
 */
export const FACE_RATES: Record<Level, Record<'joker' | 'plain', { grimace: number; smirk: number }>> = {
  easy: { joker: { grimace: 0.7, smirk: 0 }, plain: { grimace: 0.1, smirk: 0 } },
  normal: { joker: { grimace: 0.4, smirk: 0.2 }, plain: { grimace: 0.15, smirk: 0.15 } },
  hard: { joker: { grimace: 0.2, smirk: 0.2 }, plain: { grimace: 0.2, smirk: 0.2 } },
};

export function rollFace(joker: boolean, level: Level, rng: () => number): Face {
  const r = FACE_RATES[level][joker ? 'joker' : 'plain'];
  const x = rng();
  if (x < r.grimace) return 'grimace';
  if (x < r.grimace + r.smirk) return 'smirk';
  return 'neutral';
}

/**
 * 手番の始めに、引かれる CPU の手札の位置ごとに反応をまとめて決める。
 * **同じ手番で持ち上げ直しても同じ顔**にするため（振り直しをさせない）。引数は CPU 自身の手札だけ
 */
export function rollFaces(ownHand: readonly BCard[], level: Level, rng: () => number): Face[] {
  return ownHand.map((c) => rollFace(isJoker(c), level, rng));
}

// ------------------------------------------------------------------ CPU

/** ふつう：ジョーカーを端に置く確率 */
export const NORMAL_EDGE_RATE = 0.3;
/** つよい：遊ぶ人がジョーカーを持っていると知っているとき、よく引く位置を避ける確率 */
export const HARD_AVOID_RATE = 0.75;

/**
 * 遊ぶ人に引かれる前に、CPU が自分の手札を並べ直す（裏の並び）。引数は自分の手札と自分の記憶だけ
 *
 * - やさしい：毎回ランダム
 * - ふつう：ランダム＋たまに（30%）ジョーカーを端に置く
 * - つよい：遊ぶ人が自分から引いた位置の記録のうち、多い位置を避けてジョーカーを置く
 */
export function cpuArrange(
  ownHand: readonly BCard[],
  level: Level,
  memory: CpuMemory,
  rng: () => number,
): BCard[] {
  const mixed = shuffle(ownHand, rng);
  const j = mixed.findIndex(isJoker);
  if (j < 0 || mixed.length < 2) return mixed;
  if (level === 'normal' && rng() < NORMAL_EDGE_RATE) {
    return moveJoker(mixed, rng() < 0.5 ? 0 : mixed.length - 1);
  }
  if (level === 'hard') {
    const avoid = mostCommon(memory.playerDrewAt);
    if (avoid) {
      const ok = Array.from({ length: mixed.length }, (_, i) => i).filter(
        (i) => posOf(i, mixed.length) !== avoid,
      );
      if (ok.length > 0) return moveJoker(mixed, ok[Math.floor(rng() * ok.length)]);
    }
  }
  return mixed;
}

/**
 * CPU が遊ぶ人のジョーカーを知っているか。自分で観測できた事実だけを使う：
 * 記憶の印か、ババ抜きで残りが自分と遊ぶ人の 2 人だけで、自分の手札にジョーカーが無いとき
 */
export function cpuKnowsPlayerHasJoker(
  memory: CpuMemory,
  ownHand: readonly BCard[],
  activeCount: number,
  mode: Mode,
): boolean {
  if (mode !== 'baba') return false;
  if (memory.knowsPlayerHasJoker) return true;
  return activeCount === 2 && !ownHand.some(isJoker);
}

/**
 * CPU が引く位置を選ぶ。引数は引く相手の**枚数**と自分の記憶だけ（中身・並びは渡さない）。
 *
 * - やさしい・ふつう：ランダム
 * - つよい：相手が遊ぶ人で、ジョーカーを持っていると知っている間は、
 *   自分が遊ぶ人からジョーカーを引いた位置の記録で多い位置を避けやすくする
 */
export function cpuChooseDraw(
  count: number,
  level: Level,
  fromHuman: boolean,
  knowsJoker: boolean,
  memory: CpuMemory,
  rng: () => number,
): number {
  const any = Math.floor(rng() * count);
  if (level !== 'hard' || !fromHuman || !knowsJoker) return any;
  const avoid = mostCommon(memory.jokerDrawnFrom);
  if (!avoid || rng() >= HARD_AVOID_RATE) return any;
  const ok = Array.from({ length: count }, (_, i) => i).filter((i) => posOf(i, count) !== avoid);
  return ok.length > 0 ? ok[Math.floor(rng() * ok.length)] : any;
}

// ------------------------------------------------------------------ 進行

export interface Options {
  mode: Mode;
  players: Players;
}

/** 組ができて光らせている 2 枚（`settle` で捨て札へ） */
export interface Pending {
  drawer: number;
  source: number;
  cards: BCard[];
}

export interface BabaState {
  options: Options;
  hands: BCard[][];
  /** 捨て札（2 枚ずつ） */
  discards: BCard[];
  /** ジジ抜きで抜いた 1 枚（ババ抜きは null） */
  jiji: BCard | null;
  /** 次に引く人 */
  turn: number;
  /** 上がった順 */
  finished: number[];
  loser: number | null;
  phase: Phase;
  pending: Pending | null;
  /** 何回目の引きか（手番ごとに 1 つ進む。顔の反応を手番ごとに引き直す目印） */
  turnNo: number;
}

/** 札が 1 枚以上残っていて、まだ上がっていない人 */
export function isActive(s: BabaState, seat: number): boolean {
  return !s.finished.includes(seat) && s.loser !== seat;
}

export function activeSeats(s: BabaState): number[] {
  return s.hands.map((_, i) => i).filter((i) => isActive(s, i));
}

/** 順番で次の人（上がった人を飛ばす） */
export function nextActive(s: BabaState, seat: number): number {
  const n = s.hands.length;
  for (let k = 1; k <= n; k += 1) {
    const q = (seat + k) % n;
    if (isActive(s, q)) return q;
  }
  return seat;
}

/** `seat` が引く相手＝1 つ前の人（上がった人を飛ばす） */
export function drawSource(s: BabaState, seat: number): number {
  const n = s.hands.length;
  for (let k = 1; k <= n; k += 1) {
    const q = (seat - k + n * 2) % n;
    if (isActive(s, q)) return q;
  }
  return seat;
}

/** 負けの札（ババ抜きはジョーカー、ジジ抜きはジジと同じ数字）か */
export function isLosingCard(s: BabaState, c: BCard): boolean {
  if (s.options.mode === 'baba') return isJoker(c);
  return s.jiji !== null && c.rank === s.jiji.rank;
}

/** 上がった人を決め、残り 1 人なら負けを決めて終える */
function checkOuts(s: BabaState, seats: number[]): BabaState {
  const finished = [...s.finished];
  for (const q of seats) {
    if (s.hands[q].length === 0 && !finished.includes(q)) finished.push(q);
  }
  const next = { ...s, finished };
  const active = activeSeats(next);
  if (active.length <= 1) {
    return { ...next, loser: active[0] ?? null, phase: 'finished', pending: null };
  }
  return next;
}

/**
 * 配る。ジジ抜きは先に 1 枚を抜く。人数で配って枚数の差は 1 枚まで。
 * 配ったら全員が 2 枚組を捨てる（0 枚になった人はその場で上がり）。
 * 自分の手札は数字順（ジョーカーは右端）。`first` が最初に引く人
 */
export function deal(options: Options, rng: () => number = Math.random, first = HUMAN): BabaState {
  let deck = shuffle(makeBabaDeck(options.mode), rng);
  let jiji: BCard | null = null;
  if (options.mode === 'jiji') {
    jiji = deck[0];
    deck = deck.slice(1);
  }
  const n = options.players;
  const raw: BCard[][] = Array.from({ length: n }, () => []);
  deck.forEach((c, i) => raw[i % n].push(c));
  const discards: BCard[] = [];
  const hands = raw.map((h, seat) => {
    const r = discardPairs(h);
    discards.push(...r.discarded);
    if (seat !== HUMAN) return r.hand;
    // 自分の手札は数字順。ジョーカーは右端から
    return moveJoker(sortHuman(r.hand), r.hand.length);
  });
  let s: BabaState = {
    options,
    hands,
    discards,
    jiji,
    turn: first,
    finished: [],
    loser: null,
    phase: 'draw',
    pending: null,
    turnNo: 0,
  };
  s = checkOuts(
    s,
    hands.map((_, i) => i),
  );
  if (s.phase === 'draw' && !isActive(s, s.turn)) s = { ...s, turn: nextActive(s, s.turn) };
  return s;
}

/** 引いた結果（画面の文言と CPU の記憶に使う） */
export interface DrawEvent {
  drawer: number;
  source: number;
  /** 引く前の相手の手札での位置と枚数 */
  index: number;
  count: number;
  card: BCard;
  /** 組になった相手の札（組にならなければ null） */
  matched: BCard | null;
}

/**
 * 手番の人（`turn`）が、1 つ前の人の `index` 番目の札を引く。
 * 組ができたら 2 枚を `pending` に移して `pair` の局面にする（光らせてから `settle`）。
 * できなければ手札に入れて、その場で次の人へ進める
 */
export function draw(s: BabaState, index: number): { state: BabaState; event: DrawEvent } {
  if (s.phase !== 'draw') throw new Error('いまは引けません');
  const drawer = s.turn;
  const source = drawSource(s, drawer);
  const from = s.hands[source];
  if (index < 0 || index >= from.length) throw new Error('その位置に札はありません');
  const card = from[index];
  const hands = s.hands.map((h) => [...h]);
  hands[source].splice(index, 1);
  const mine = hands[drawer];
  const mi = isJoker(card) ? -1 : mine.findIndex((c) => c.rank === card.rank);
  const matched = mi >= 0 ? mine[mi] : null;
  if (matched) {
    mine.splice(mi, 1);
  } else if (drawer === HUMAN) {
    // 数字順に入れる。ジョーカーは今の位置のまま（引いたジョーカーは右端に入る）
    mine.push(card);
    hands[drawer] = sortHuman(mine);
  } else {
    mine.push(card);
  }
  const event: DrawEvent = { drawer, source, index, count: from.length, card, matched };
  const pending: Pending = { drawer, source, cards: matched ? [card, matched] : [] };
  const next: BabaState = { ...s, hands, pending, phase: 'pair' };
  return { state: matched ? next : settle(next), event };
}

/** 組を捨て札へ移し、上がりと終局を確かめて次の人へ */
export function settle(s: BabaState): BabaState {
  if (s.phase !== 'pair' || !s.pending) return s;
  const { drawer, source, cards } = s.pending;
  let next: BabaState = {
    ...s,
    discards: [...s.discards, ...cards],
    pending: null,
    phase: 'draw',
    turnNo: s.turnNo + 1,
  };
  // 引かれて 0 枚になった人が先に上がる
  next = checkOuts(next, [source, drawer]);
  if (next.phase === 'finished') return next;
  return { ...next, turn: nextActive(next, drawer) };
}

/** 引かれる側の CPU が遊ぶ人の手番の前に並べ直す（`cpuArrange` を通す） */
export function arrangeSource(
  s: BabaState,
  level: Level,
  memory: CpuMemory,
  rng: () => number,
): BabaState {
  const src = drawSource(s, s.turn);
  if (src === HUMAN) return s;
  const hands = s.hands.map((h, i) => (i === src ? cpuArrange(h, level, memory, rng) : h));
  return { ...s, hands };
}

/** 順位（0 始まり）。上がった順、負けは最下位 */
export function placeOf(s: BabaState, seat: number): number {
  const i = s.finished.indexOf(seat);
  if (i >= 0) return i;
  return s.hands.length - 1;
}

/** 捨て札の一覧：A〜K の 13 マスに捨てられた枚数（`counts[0]` が A） */
export function discardCounts(discards: readonly BCard[]): number[] {
  const out = Array.from({ length: 13 }, () => 0);
  for (const c of discards) if (!isJoker(c)) out[c.rank - 1] += 1;
  return out;
}

/** 札の総数（手札＋捨て札＋組の途中＋ジジ） */
export function countAll(s: BabaState): number {
  return (
    s.hands.reduce((a, h) => a + h.length, 0) +
    s.discards.length +
    (s.pending?.cards.length ?? 0) +
    (s.jiji ? 1 : 0)
  );
}

/** 全員 CPU（同じ強さ）で 1 局を最後まで回す（テスト用・シード固定で再現できる） */
export function simulate(options: Options, level: Level, rng: () => number, maxSteps = 5000): BabaState {
  let s = deal(options, rng);
  let memories = s.hands.map(() => emptyMemory());
  for (let step = 0; step < maxSteps && s.phase !== 'finished'; step += 1) {
    if (s.phase === 'pair') {
      s = settle(s);
      continue;
    }
    const drawer = s.turn;
    const source = drawSource(s, drawer);
    if (source === HUMAN) {
      s = { ...s, hands: s.hands.map((h, i) => (i === HUMAN ? shuffleJoker(h, rng) : h)) };
    } else {
      s = { ...s, hands: s.hands.map((h, i) => (i === source ? cpuArrange(h, level, memories[source], rng) : h)) };
    }
    const knows = cpuKnowsPlayerHasJoker(memories[drawer], s.hands[drawer], activeSeats(s).length, options.mode);
    const idx = cpuChooseDraw(s.hands[source].length, level, source === HUMAN, knows, memories[drawer], rng);
    const r = draw(s, idx);
    memories = rememberDraw(memories, {
      drawer,
      source,
      index: r.event.index,
      count: r.event.count,
      joker: isJoker(r.event.card),
    });
    s = r.state;
  }
  return s;
}

// ------------------------------------------------------------------ 手札の並べ方

/** 1 枚の押す先の下限（games/CLAUDE.md 4） */
export const MIN_TAP = 44;
/** 重ねて表示するときの、1 枚の見える幅の下限 */
export const MIN_VISIBLE = 28;

/**
 * 手札を何段で・1 枚何 px ずつ見せて並べるか（仕様書「手札が横 1 列に収まらないとき」）。
 * 1 列に 44px で入る → 1 段。2 段にすれば入る → 2 段。それでも入らない → 2 段のまま重ねる（28px が下限）
 */
export function handRows(count: number, widthPx: number): { rows: number; perRow: number; visible: number } {
  const fit = Math.max(1, Math.floor(widthPx / MIN_TAP));
  if (count <= fit) return { rows: 1, perRow: count, visible: MIN_TAP };
  const perRow = Math.ceil(count / 2);
  if (perRow <= fit) return { rows: 2, perRow, visible: MIN_TAP };
  // 最後の 1 枚は全体（札の幅）を見せ、残りを重ねる
  const visible = Math.max(MIN_VISIBLE, Math.floor((widthPx - MIN_TAP) / Math.max(1, perRow - 1)));
  return { rows: 2, perRow, visible: Math.min(MIN_TAP, visible) };
}
