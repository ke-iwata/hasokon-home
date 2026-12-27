/**
 * ページワン（2〜4人・あなた＋CPU）のロジック。純関数だけで、画面は `app/page-one/Game.tsx`。
 *
 * 仕様: docs/features/game-page-one.md
 *
 * 「ページワン」は日本で古くから遊ばれているトランプ遊びの一般名で、ルールも公有
 * （名称の J-PlatPat 確認は `public` にする前に運営者が行う。仕様書の「公開条件」）。
 *
 * ## ルール（Wikibooks「トランプ/ページワン」に沿う。違う点は仕様書の「当サイトの決まり」）
 *
 * - 52 枚＋ジョーカー 2 枚。5 枚か 7 枚ずつ配り、残りを山札にする
 * - 強さはジョーカー ＞ A ＞ K ＞ … ＞ 2。ジョーカーが 2 枚出た巡は先に出したほうが強い
 * - 親は好きな札を 1 枚。次の人からは場のマークの札かジョーカーを 1 枚
 *   （親がジョーカーで始めたら、次の人は何でも出せて、その札のマークが場のマークになる）
 * - 出せる札が無ければ、出せる札が来るまで山札から 1 枚ずつ引く。山札が尽きたら流した札を混ぜて作り直す。
 *   山札も流した札も空なら**パス**
 * - 全員が出す（かパスする）と場を流し、一番強い札を出した人が次の親
 * - 残り 1 枚になる札を出すときは「ページワン」を宣言する。忘れたら山札から 5 枚（足りなければある分だけ）
 * - 手札が無くなった人が上がり。既定は 1 位が決まったら終わり。設定で最後の 1 人まで続けられる
 *
 * ## 設計
 *
 * - 札は大富豪（`lib/daifugo.ts`）と同じ形の判別ユニオン（`joker` で見分ける）。
 *   画面の `CardView` / `JokerView` をそのまま使えるようにするため
 * - 1 巡は「出す・引く・パス（`playCard` / `drawCard` / `passTurn`）」と
 *   「流す（`collectTrick`）」に割ってある。全員の札がそろったところを見せてから流すため（games/CLAUDE.md 8）
 * - 乱数（山札の作り直し・配り）は注入する。テストはシードで固定する
 * - CPU は `cpuView` で作った「自分の手札＋出た札＋他人の枚数」だけを見る。他人の手札は渡さない
 */

import { RANK_LABEL, shuffle, SUIT_SYMBOL, SUITS, type Rank, type Suit } from './cards';

// ---------------------------------------------------------------- 札

export interface NormalCard {
  id: number;
  joker: false;
  suit: Suit;
  rank: Rank;
}

export interface JokerCard {
  id: number;
  joker: true;
}

export type PCard = NormalCard | JokerCard;

/** 札の総数（52 枚＋ジョーカー 2 枚）。どの局面でもこの枚数が保存される */
export const TOTAL_CARDS = 54;
export const JOKER_COUNT = 2;
/** 言い忘れの罰で引く枚数 */
export const PENALTY = 5;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
/** 配る枚数の選択肢 */
export const HAND_SIZES = [5, 7] as const;
export type HandSize = (typeof HAND_SIZES)[number];
export const DEFAULT_HAND_SIZE: HandSize = 7;

export type Level = 'easy' | 'normal' | 'strong';

export const LEVELS: Record<Level, { label: string }> = {
  easy: { label: 'やさしい' },
  normal: { label: 'ふつう' },
  strong: { label: 'つよい' },
};

/** CPU がページワンを言い忘れる確率（仕様書の「画面」） */
export const FORGET_RATE: Record<Level, number> = { easy: 1 / 4, normal: 1 / 10, strong: 0 };

/** ジョーカーの強さ。数札の最大（A＝14）より上 */
export const JOKER_STRENGTH = 15;

/** A を 14 にした強さ（2 が最弱）。ジョーカーは 15 */
export function cardStrength(card: PCard): number {
  if (card.joker) return JOKER_STRENGTH;
  return card.rank === 1 ? 14 : card.rank;
}

export function makeDeck(): PCard[] {
  const cards: PCard[] = [];
  let id = 0;
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank += 1) {
      cards.push({ id: id++, joker: false, suit, rank: rank as Rank });
    }
  }
  for (let i = 0; i < JOKER_COUNT; i += 1) cards.push({ id: id++, joker: true });
  return cards;
}

/** 札の名前（♠A・ジョーカー） */
export function cardName(card: PCard): string {
  return card.joker ? 'ジョーカー' : `${SUIT_SYMBOL[card.suit]}${RANK_LABEL[card.rank]}`;
}

const SUIT_ORDER: Record<Suit, number> = { spade: 0, heart: 1, diamond: 2, club: 3 };

/** 手札の並べ方：♠ ♥ ♦ ♣ の順に同じマークを固め、マークの中は強い順。ジョーカーは右端 */
export function sortHand(hand: readonly PCard[]): PCard[] {
  const key = (c: PCard) => (c.joker ? 9 : SUIT_ORDER[c.suit]);
  return [...hand].sort((a, b) => key(a) - key(b) || cardStrength(b) - cardStrength(a) || a.id - b.id);
}

// ---------------------------------------------------------------- 局面

export interface Play {
  player: number;
  card: PCard;
}

export interface Options {
  players: number;
  handSize: HandSize;
  /** 順位を最後の 1 人まで決めるか（既定は 1 位が決まったら終わり） */
  playToEnd: boolean;
}

export const DEFAULT_OPTIONS: Options = { players: 4, handSize: DEFAULT_HAND_SIZE, playToEnd: false };

/** 直前に起きたこと。実況の 1 行に使う（表示の出し分けには使わない） */
export type GameEvent =
  | { kind: 'play'; player: number; card: PCard; declared: boolean }
  | { kind: 'forgot'; player: number; card: PCard; drawn: number }
  | { kind: 'draw'; player: number; reshuffled: boolean }
  | { kind: 'pass'; player: number }
  | { kind: 'out'; player: number; place: number }
  | { kind: 'collect'; winner: number; leader: number };

export type Phase =
  /** 誰かの番 */
  | 'playing'
  /** 全員が出し終えて、場を流すのを待っている（`turn` は -1） */
  | 'collect'
  /** 終局 */
  | 'over';

export interface GameState {
  options: Options;
  phase: Phase;
  hands: PCard[][];
  /** 山札（末尾から引く） */
  stock: PCard[];
  /** 流した札（山札が尽きたら混ぜて山札にする） */
  discard: PCard[];
  /** この巡に出た札（出した順） */
  trick: Play[];
  /** この巡の親 */
  leader: number;
  /** 場のマーク。親がまだ出していない・親がジョーカーで始めて次の人がまだ数札を出していないときは null */
  leadSuit: Suit | null;
  /** この巡に参加する席（巡のはじめに上がっていない人） */
  seats: number[];
  /** この巡でもう出した（かパスした）席 */
  acted: number[];
  /** この巡でパスした席 */
  passed: number[];
  /** 次に動く人。`collect` と `over` では -1 */
  turn: number;
  /** 上がった順の席 */
  finished: number[];
  /** 手番の数（出すかパスで 1 手番）。記録の「最少手番での上がり」に使う */
  turns: number[];
  last: GameEvent | null;
}

/** まだ上がっていない席 */
export function activeSeats(state: Pick<GameState, 'hands' | 'finished'>): number[] {
  return state.hands.map((_, i) => i).filter((i) => !state.finished.includes(i));
}

/** 札を切って配る。親は `leader`（1 局目は遊ぶ人＝0） */
export function newGame(
  options: Options = DEFAULT_OPTIONS,
  leader = 0,
  rng: () => number = Math.random,
): GameState {
  const players = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.floor(options.players)));
  const opts = { ...options, players };
  const deck = shuffle(makeDeck(), rng);
  const hands = Array.from({ length: players }, (_, i) =>
    sortHand(deck.slice(i * opts.handSize, (i + 1) * opts.handSize)),
  );
  const stock = deck.slice(players * opts.handSize);
  const seats = hands.map((_, i) => i);
  const first = ((leader % players) + players) % players;
  return {
    options: opts,
    phase: 'playing',
    hands,
    stock,
    discard: [],
    trick: [],
    leader: first,
    leadSuit: null,
    seats,
    acted: [],
    passed: [],
    turn: first,
    finished: [],
    turns: hands.map(() => 0),
    last: null,
  };
}

/** 局面にある札をすべて集める（テストで 54 枚の保存を確かめるため） */
export function allCards(state: GameState): PCard[] {
  return [...state.hands.flat(), ...state.stock, ...state.discard, ...state.trick.map((p) => p.card)];
}

/**
 * いまの場に `card` を出せるか（番かどうかは見ない）。
 * 親は何でも、ジョーカーはいつでも、場のマークが決まっていなければ何でも、それ以外は場のマークだけ
 */
export function canFollow(trickEmpty: boolean, leadSuit: Suit | null, card: PCard): boolean {
  if (trickEmpty || card.joker || leadSuit === null) return true;
  return card.suit === leadSuit;
}

/** いま `player` が出せる札。番でなければ空 */
export function legalCards(state: GameState, player: number): PCard[] {
  if (state.phase !== 'playing' || state.turn !== player) return [];
  const empty = state.trick.length === 0;
  return state.hands[player].filter((c) => canFollow(empty, state.leadSuit, c));
}

/** 出せる札が無く、引ける札（山札か流した札）があるか */
export function mustDraw(state: GameState, player: number): boolean {
  return (
    state.phase === 'playing' &&
    state.turn === player &&
    legalCards(state, player).length === 0 &&
    state.stock.length + state.discard.length > 0
  );
}

/** 出せる札が無く、山札も流した札も空（詰み）で、パスするしかないか */
export function mustPass(state: GameState, player: number): boolean {
  return (
    state.phase === 'playing' &&
    state.turn === player &&
    legalCards(state, player).length === 0 &&
    state.stock.length + state.discard.length === 0
  );
}

/**
 * 「ページワン！」のボタンを出すか。残り 2 枚で自分の番、かつ出せる札があるときだけ
 * （出せずに引く場面・パスする場面では出さない）
 */
export function canDeclare(state: GameState, player: number): boolean {
  return state.hands[player]?.length === 2 && legalCards(state, player).length > 0;
}

/** この巡でいちばん強い札を出した人。同じ強さ（ジョーカー 2 枚）は先に出したほう */
export function trickWinner(trick: readonly Play[]): number {
  let best = trick[0];
  for (const p of trick) {
    if (cardStrength(p.card) > cardStrength(best.card)) best = p;
  }
  return best.player;
}

/** 山札から 1 枚。尽きていたら流した札を混ぜて山札にしてから引く。どちらも空なら null */
function takeOne(
  stock: PCard[],
  discard: PCard[],
  rng: () => number,
): { card: PCard | null; stock: PCard[]; discard: PCard[]; reshuffled: boolean } {
  let s = stock;
  let d = discard;
  let reshuffled = false;
  if (s.length === 0 && d.length > 0) {
    s = shuffle(d, rng);
    d = [];
    reshuffled = true;
  }
  if (s.length === 0) return { card: null, stock: s, discard: d, reshuffled };
  return { card: s[s.length - 1], stock: s.slice(0, -1), discard: d, reshuffled };
}

/** この巡で、`from` の次に動く人（まだ出しておらず、上がっていない参加者）。いなければ -1 */
function nextActor(state: Pick<GameState, 'seats' | 'acted' | 'finished' | 'hands'>, from: number): number {
  const n = state.hands.length;
  for (let k = 1; k <= n; k += 1) {
    const seat = (from + k) % n;
    if (state.seats.includes(seat) && !state.acted.includes(seat) && !state.finished.includes(seat)) {
      return seat;
    }
  }
  return -1;
}

/** 動いたあとの番を決める。参加者が全員動いたら `collect` にする */
function advance(state: GameState, from: number): GameState {
  const next = nextActor(state, from);
  if (next === -1) return { ...state, phase: 'collect', turn: -1 };
  return { ...state, turn: next };
}

/**
 * 上がっていない人の順位の並び：**残り枚数の少ない順**、同じ枚数なら最後に上がった人の次の席から順。
 * 1 位で終わる設定（既定）の 2 位以下はこれで決める（席の順にすると、席 0 のあなたが
 * 手札の多さに関係なく 2 位になってしまう。#681 のレビュー）
 */
export function rankRemaining(state: Pick<GameState, 'hands' | 'finished'>): number[] {
  const n = state.hands.length;
  const from = state.finished.length > 0 ? state.finished[state.finished.length - 1] : 0;
  const distance = (seat: number) => (seat - from + n) % n;
  return activeSeats(state).sort(
    (a, b) => state.hands[a].length - state.hands[b].length || distance(a) - distance(b),
  );
}

/** 終局の判定。上がりが出たら（最後まで続けるなら残り 1 人になったら）終わり */
function settle(state: GameState): GameState {
  const remaining = activeSeats(state);
  if (state.finished.length === 0) return state;
  if (!state.options.playToEnd || remaining.length <= 1) {
    const finished = [...state.finished, ...rankRemaining(state)];
    return { ...state, finished, phase: 'over', turn: -1 };
  }
  return state;
}

/**
 * 札を 1 枚出す。`declared` は「ページワン！」を押してから出したか。
 * 残り 2 枚から宣言せずに出すと、その場で山札から 5 枚引く（足りなければある分だけ）
 */
export function playCard(
  state: GameState,
  player: number,
  card: PCard,
  declared = false,
  rng: () => number = Math.random,
): GameState {
  if (!legalCards(state, player).some((c) => c.id === card.id)) throw new Error('出せない札を出そうとした');
  const before = state.hands[player].length;
  let hand = state.hands[player].filter((c) => c.id !== card.id);
  let { stock, discard } = state;
  let last: GameEvent = { kind: 'play', player, card, declared: declared && before === 2 };

  if (before === 2 && !declared) {
    let drawn = 0;
    for (let i = 0; i < PENALTY; i += 1) {
      const t = takeOne(stock, discard, rng);
      stock = t.stock;
      discard = t.discard;
      if (!t.card) break;
      hand = [...hand, t.card];
      drawn += 1;
    }
    hand = sortHand(hand);
    last = { kind: 'forgot', player, card, drawn };
  }

  const leadSuit = state.leadSuit ?? (card.joker ? null : card.suit);
  const hands = state.hands.map((h, i) => (i === player ? hand : h));
  const finished = hand.length === 0 ? [...state.finished, player] : state.finished;
  if (hand.length === 0) last = { kind: 'out', player, place: finished.length };

  const next: GameState = {
    ...state,
    hands,
    stock,
    discard,
    trick: [...state.trick, { player, card }],
    leadSuit,
    acted: [...state.acted, player],
    finished,
    turns: state.turns.map((t, i) => (i === player ? t + 1 : t)),
    last,
  };
  const settled = settle(next);
  if (settled.phase === 'over') return settled;
  return advance(settled, player);
}

/**
 * 出せる札が無いとき、山札から 1 枚引く（引く操作は 1 回ずつ。出せる札が来たら `mustDraw` が false になる）。
 * 山札が尽きていたら流した札を混ぜて山札にする
 */
export function drawCard(state: GameState, player: number, rng: () => number = Math.random): GameState {
  if (!mustDraw(state, player)) throw new Error('いまは引けない');
  const t = takeOne(state.stock, state.discard, rng);
  if (!t.card) throw new Error('引ける札が無い');
  const drawnCard = t.card;
  return {
    ...state,
    hands: state.hands.map((h, i) => (i === player ? sortHand([...h, drawnCard]) : h)),
    stock: t.stock,
    discard: t.discard,
    last: { kind: 'draw', player, reshuffled: t.reshuffled },
  };
}

/** 詰み（出せる札が無く、山札も流した札も空）のときだけ、パスして次の人へ */
export function passTurn(state: GameState, player: number): GameState {
  if (!mustPass(state, player)) throw new Error('いまはパスできない');
  return advance(
    {
      ...state,
      acted: [...state.acted, player],
      passed: [...state.passed, player],
      turns: state.turns.map((t, i) => (i === player ? t + 1 : t)),
      last: { kind: 'pass', player },
    },
    player,
  );
}

/** 全員が出し終えた巡を流す。一番強い札の人が次の親（上がっていたら、その次の人） */
export function collectTrick(state: GameState): GameState {
  if (state.phase !== 'collect') throw new Error('流す局面ではない');
  const winner = trickWinner(state.trick);
  const active = activeSeats(state);
  const n = state.hands.length;
  let leader = winner;
  for (let k = 0; k < n && !active.includes(leader); k += 1) leader = (leader + 1) % n;
  return {
    ...state,
    phase: 'playing',
    discard: [...state.discard, ...state.trick.map((p) => p.card)],
    trick: [],
    leader,
    leadSuit: null,
    seats: active,
    acted: [],
    passed: [],
    turn: leader,
    last: { kind: 'collect', winner, leader },
  };
}

/** 席ごとの順位（0 が 1 位）。終局していなければ上がった人だけ数字が入り、ほかは -1 */
export function placeOf(state: GameState, player: number): number {
  return state.finished.indexOf(player);
}

/** 次の局の親：前の局の上がり（1 位）の次の人 */
export function nextLeader(state: GameState): number {
  const n = state.hands.length;
  const first = state.finished[0] ?? state.leader;
  return (first + 1) % n;
}

// ---------------------------------------------------------------- CPU

/**
 * CPU に渡す局面。**他人の手札は入れない**（出た札の記録と残り枚数だけ）。
 * `chooseCpuCard` はこれしか受け取らないので、他人の手札を覗くことができない
 */
export interface CpuView {
  self: number;
  hand: PCard[];
  trick: Play[];
  leadSuit: Suit | null;
  /** 各席の残り枚数 */
  handCounts: number[];
  /** 流した札（もう出た札の記録） */
  seen: PCard[];
  finished: number[];
}

export function cpuView(state: GameState, player: number): CpuView {
  return {
    self: player,
    hand: [...state.hands[player]],
    trick: state.trick.map((p) => ({ ...p })),
    leadSuit: state.leadSuit,
    handCounts: state.hands.map((h) => h.length),
    seen: [...state.discard],
    finished: [...state.finished],
  };
}

function weakest(cards: readonly PCard[]): PCard {
  return cards.reduce((a, b) => (cardStrength(b) < cardStrength(a) ? b : a));
}

/**
 * CPU が出す 1 枚。必ず出せる札の中から選ぶ（出せる札が無いときは呼ばない）。
 *
 * - やさしい：出せる札からランダム
 * - ふつう：その巡で勝てるなら一番弱い勝てる札、勝てないなら一番弱い札（強い札とジョーカーは温存）
 * - つよい：ふつう＋親のときは一番多く持つマークの弱い札から。ジョーカーは残り 2 枚以下か、
 *   他の人が残り 1 枚のときに勝ちに使う
 */
export function chooseCpuCard(view: CpuView, level: Level, rng: () => number = Math.random): PCard {
  const empty = view.trick.length === 0;
  const legal = view.hand.filter((c) => canFollow(empty, view.leadSuit, c));
  if (legal.length === 0) throw new Error('出せる札が無い');
  if (legal.length === 1) return legal[0];
  if (level === 'easy') return legal[Math.floor(rng() * legal.length)];

  const naturals = legal.filter((c) => !c.joker);
  const jokers = legal.filter((c) => c.joker);

  if (empty) {
    if (naturals.length === 0) return jokers[0];
    if (level === 'strong') {
      // 一番多く持つマーク（同数なら弱い札を持つほう）の、一番弱い札から出す
      const count = (s: Suit) => view.hand.filter((c) => !c.joker && c.suit === s).length;
      const best = Math.max(...naturals.map((c) => count((c as NormalCard).suit)));
      const pool = naturals.filter((c) => count((c as NormalCard).suit) === best);
      return weakest(pool);
    }
    return weakest(naturals);
  }

  const top = Math.max(...view.trick.map((p) => cardStrength(p.card)));
  const winners = naturals.filter((c) => cardStrength(c) > top);
  if (winners.length > 0) return weakest(winners);

  if (level === 'strong' && jokers.length > 0 && top < JOKER_STRENGTH) {
    const someoneOnOne = view.handCounts.some(
      (n, i) => i !== view.self && n === 1 && !view.finished.includes(i),
    );
    if (view.hand.length <= 2 || someoneOnOne) return jokers[0];
  }
  if (naturals.length > 0) return weakest(naturals);
  return jokers[0];
}

/** CPU が「ページワン」を宣言するか（強さごとにときどき言い忘れる） */
export function cpuDeclares(level: Level, rng: () => number = Math.random): boolean {
  return rng() >= FORGET_RATE[level];
}

/**
 * CPU の 1 手（出す・引く・パス）を進める。シミュレーションと画面の両方が使う。
 * 引くのは 1 枚ずつ（画面は 1 枚ごとに間を置く）
 */
export function cpuStep(state: GameState, level: Level, rng: () => number = Math.random): GameState {
  const player = state.turn;
  if (state.phase !== 'playing' || player < 0) throw new Error('CPU の番ではない');
  if (mustPass(state, player)) return passTurn(state, player);
  if (mustDraw(state, player)) return drawCard(state, player, rng);
  const card = chooseCpuCard(cpuView(state, player), level, rng);
  const declared = state.hands[player].length === 2 ? cpuDeclares(level, rng) : false;
  return playCard(state, player, card, declared, rng);
}
