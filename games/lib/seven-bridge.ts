/**
 * セブンブリッジ（日本生まれのラミー系トランプ）のロジック。純関数だけで、画面は `app/seven-bridge/Game.tsx`。
 *
 * 仕様: docs/features/game-seven-bridge.md
 * ルールの本則は pagat.com「Seven Bridge」と Wikibooks「トランプ/セブンブリッジ」。
 * 当サイトで選んだ点（失点方式・5回戦・7は20点・一度に全部出して上がりは2倍・ジョーカーは設定）は
 * 仕様書の「当サイトの決まり」の表のとおり。
 *
 * - 組（メルド）：同じ数字 3〜4 枚／同じマークの連番 3 枚以上（A は 1 だけ）。
 *   **7 を含む組は 3 枚未満でもよい**（7 1枚・7 2枚・7 を含む同じマークの 2 枚の連番）
 * - 手番：山札から 1 枚引く →（任意）組を出す・付ける → 1 枚捨てる
 * - ポン：捨て札と同じ数字を 2 枚以上持つ人が、番でなくても取って組を出す（間の人は飛ばされる）
 * - チー：直前の人の捨て札で連番を作れる次の人が、山札を引く代わりに取る（チーの後の捨てでは上がれない）
 */

import { RANK_LABEL, shuffle, SUIT_SYMBOL, type Rank, type Suit } from './cards';

/** 遊ぶ人は常に 0 番の席 */
export const HUMAN = 0;
export const ROUNDS = 5;
export const HAND_SIZE = 7;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const DEFAULT_PLAYERS = 3;
export const SEVEN_PENALTY = 20;
export const JOKER_PENALTY = 50;
/**
 * 山札を切り直してよい回数（当サイトの決まり）。これを使い切って山札がまた尽きたら回戦を流す。
 * 本則には上限が無いが、誰も上がれない並びになると終わらなくなるため
 */
export const MAX_RESHUFFLES = 2;

export type Level = 'easy' | 'normal' | 'strong';

/** CPU の強さの呼び名（リバーシ・大富豪・麻雀 4 人打ちにそろえる） */
export const LEVELS: Record<Level, { label: string }> = {
  easy: { label: 'かんたん' },
  normal: { label: 'ふつう' },
  strong: { label: 'つよい' },
};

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

export type SCard = NormalCard | JokerCard;

export interface Options {
  /** 2〜4 人（自分＋CPU） */
  players: number;
  /** ジョーカーを 1 枚入れるか（既定はなし） */
  joker: boolean;
}

export const DEFAULT_OPTIONS: Options = { players: DEFAULT_PLAYERS, joker: false };

export function isNatural(card: SCard): card is NormalCard {
  return !card.joker;
}

/** 52 枚（＋ジョーカー 1 枚）。ジョーカーの id は 52 */
export function makeDeck(joker: boolean): SCard[] {
  const suits: Suit[] = ['spade', 'heart', 'diamond', 'club'];
  const cards: SCard[] = [];
  let id = 0;
  for (const suit of suits) {
    for (let r = 1; r <= 13; r += 1) cards.push({ id: id++, joker: false, suit, rank: r as Rank });
  }
  if (joker) cards.push({ id: id++, joker: true });
  return cards;
}

/** 残り札の失点：A＝1、2〜10＝数字どおり、J・Q・K＝10、7＝20、ジョーカー＝50 */
export function cardPoints(card: SCard): number {
  if (card.joker) return JOKER_PENALTY;
  if (card.rank === 7) return SEVEN_PENALTY;
  if (card.rank >= 11) return 10;
  return card.rank;
}

export function handPoints(cards: readonly SCard[]): number {
  return cards.reduce((sum, c) => sum + cardPoints(c), 0);
}

export function cardName(card: SCard): string {
  if (card.joker) return 'ジョーカー';
  return `${SUIT_SYMBOL[card.suit]}${RANK_LABEL[card.rank]}`;
}

const SUIT_ORDER: Record<Suit, number> = { spade: 0, heart: 1, diamond: 2, club: 3 };

/** 数字順（同じ数字はマーク順）。ジョーカーは右端 */
export function byRank(a: SCard, b: SCard): number {
  if (a.joker || b.joker) return (a.joker ? 1 : 0) - (b.joker ? 1 : 0);
  return a.rank - b.rank || SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
}

/** マーク順（同じマークは数字順）。ジョーカーは右端 */
export function bySuit(a: SCard, b: SCard): number {
  if (a.joker || b.joker) return (a.joker ? 1 : 0) - (b.joker ? 1 : 0);
  return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || a.rank - b.rank;
}

// ---------------------------------------------------------------- 組（メルド）

/**
 * 組の形。`seven` は 7 が 1 枚だけの組で、まだ同じ数字にも連番にもなっていない
 * （6 か 8 を付けると連番、別の 7 を付けると同じ数字になり、以後はその形でしか伸ばせない）
 */
export type MeldKind = 'seven' | 'set' | 'run';

export interface Meld {
  id: number;
  /** 出した人 */
  owner: number;
  kind: MeldKind;
  /** 連番は小さい順（ジョーカーは埋めた位置）。同じ数字はマーク順 */
  cards: SCard[];
}

/** 同じマークの札（とジョーカー）を連番に並べる。並べられなければ null */
function placeRun(naturals: NormalCard[], jokers: JokerCard[]): SCard[] | null {
  const sorted = [...naturals].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < sorted.length; i += 1) if (sorted[i].rank === sorted[i - 1].rank) return null;
  const min = sorted[0].rank;
  const max = sorted[sorted.length - 1].rank;
  const gaps = max - min + 1 - sorted.length;
  if (gaps > jokers.length) return null;
  let extra = jokers.length - gaps;
  let low = min;
  let high = max;
  // 余ったジョーカーは上に伸ばし、K に当たったら下へ（A は 1 だけ。K-A はつながらない）
  while (extra > 0) {
    if (high < 13) high += 1;
    else if (low > 1) low -= 1;
    else return null;
    extra -= 1;
  }
  const pool = [...jokers];
  const out: SCard[] = [];
  for (let r = low; r <= high; r += 1) {
    const n = sorted.find((c) => c.rank === r);
    if (n) out.push(n);
    else out.push(pool.shift() as JokerCard);
  }
  return out;
}

/**
 * 札の並びが組になるか。なるなら形と並べ直した札を返す。
 *
 * - 3 枚未満は **7 を含み、ジョーカーを含まないとき**だけ組（7 1枚・7 2枚・7 を含む同じマークの 2 枚の連番）
 * - 同じ数字は 4 枚まで（ジョーカー込み）。連番は同じマークで、ジョーカーが穴か端を埋める
 */
export function classifyMeld(cards: readonly SCard[]): { kind: MeldKind; cards: SCard[] } | null {
  if (cards.length === 0) return null;
  const naturals = cards.filter(isNatural);
  const jokers = cards.filter((c): c is JokerCard => c.joker);
  if (naturals.length === 0) return null;
  const hasSeven = naturals.some((c) => c.rank === 7);
  if (cards.length < 3 && (!hasSeven || jokers.length > 0)) return null;
  if (cards.length === 1) return { kind: 'seven', cards: [...cards] };
  // 3 枚以上の組は、本物の札を 2 枚以上含む（ジョーカー 1 枚＋1 枚では組にしない）
  if (naturals.length < 2) return null;

  const sameRank = naturals.every((c) => c.rank === naturals[0].rank);
  if (sameRank) {
    if (cards.length > 4) return null;
    return { kind: 'set', cards: [...([...naturals].sort(bySuit) as SCard[]), ...jokers] };
  }
  const sameSuit = naturals.every((c) => c.suit === naturals[0].suit);
  if (!sameSuit) return null;
  const run = placeRun(naturals, jokers);
  if (!run) return null;
  return { kind: 'run', cards: run };
}

export function isMeld(cards: readonly SCard[]): boolean {
  return classifyMeld(cards) !== null;
}

/**
 * 組に 1 枚付けた結果。付けられなければ null。
 *
 * - 7 1 枚の組：同じマークの 6・8 で連番、別の 7 で同じ数字になる（ジョーカーは付けられない）
 * - 同じ数字：4 枚まで。連番：同じマークで端に続く札（ジョーカーは端を伸ばす）
 * - 形は変わらない（同じ数字は同じ数字のまま、連番は連番のまま）
 */
export function layOffResult(meld: Meld, card: SCard): Meld | null {
  if (meld.kind === 'seven' && card.joker) return null;
  const c = classifyMeld([...meld.cards, card]);
  if (!c) return null;
  if (meld.kind !== 'seven' && c.kind !== meld.kind) return null;
  return { ...meld, kind: c.kind, cards: c.cards };
}

export function canLayOff(meld: Meld, card: SCard): boolean {
  return layOffResult(meld, card) !== null;
}

/** 手札から作れる組の候補（重なりあり）。CPU の判断と、画面で組にできる札を枠で囲むのに使う */
export function meldCandidates(hand: readonly SCard[]): SCard[][] {
  const naturals = hand.filter(isNatural);
  const jokers = hand.filter((c): c is JokerCard => c.joker);
  const out: SCard[][] = [];

  // 同じ数字
  const byR = new Map<number, NormalCard[]>();
  for (const c of naturals) byR.set(c.rank, [...(byR.get(c.rank) ?? []), c]);
  for (const [rank, group] of byR) {
    const n = group.length;
    for (let mask = 1; mask < 1 << n; mask += 1) {
      const pick = group.filter((_, i) => mask & (1 << i));
      if (rank === 7 || pick.length >= 3) out.push(pick);
      if (jokers.length > 0 && pick.length >= 2 && pick.length <= 3) out.push([...pick, jokers[0]]);
    }
  }

  // 連番（同じマークの連続する窓。ジョーカーは穴を 1 つまで埋める）
  const suits: Suit[] = ['spade', 'heart', 'diamond', 'club'];
  for (const suit of suits) {
    const have = new Map<number, NormalCard>();
    for (const c of naturals) if (c.suit === suit) have.set(c.rank, c);
    if (have.size === 0) continue;
    for (let lo = 1; lo <= 13; lo += 1) {
      for (let hi = lo + 1; hi <= 13; hi += 1) {
        const len = hi - lo + 1;
        const present: NormalCard[] = [];
        let missing = 0;
        for (let r = lo; r <= hi; r += 1) {
          const c = have.get(r);
          if (c) present.push(c);
          else missing += 1;
        }
        if (missing > jokers.length) break;
        if (missing === 0 && (len >= 3 || (len === 2 && lo <= 7 && 7 <= hi))) out.push(present);
        if (missing === 1 && len >= 3 && present.length >= 2) out.push([...present, jokers[0]]);
      }
    }
  }
  return out.filter((cards) => classifyMeld(cards) !== null);
}

/**
 * 手札から重ならない組をいくつか選ぶ。**減らせる失点が一番大きい**組み合わせ（同じなら枚数の多いほう）。
 * `maxCards` を超えて組に使わない（捨てる 1 枚を残すため）
 */
export function bestMelds(hand: readonly SCard[], maxCards: number = hand.length): SCard[][] {
  const cands = meldCandidates(hand);
  const index = new Map(hand.map((c, i) => [c.id, i]));
  const byFirst: SCard[][][] = hand.map(() => []);
  for (const cand of cands) {
    const first = Math.min(...cand.map((c) => index.get(c.id) as number));
    byFirst[first].push(cand);
  }
  let best: SCard[][] = [];
  let bestPts = 0;
  let bestCount = 0;
  const used = new Set<number>();
  const chosen: SCard[][] = [];
  const walk = (i: number, pts: number, count: number) => {
    if (i === hand.length) {
      if (pts > bestPts || (pts === bestPts && count > bestCount)) {
        best = chosen.map((m) => [...m]);
        bestPts = pts;
        bestCount = count;
      }
      return;
    }
    if (used.has(hand[i].id)) return walk(i + 1, pts, count);
    walk(i + 1, pts, count);
    for (const cand of byFirst[i]) {
      if (count + cand.length > maxCards) continue;
      if (cand.some((c) => used.has(c.id))) continue;
      for (const c of cand) used.add(c.id);
      chosen.push(cand);
      walk(i + 1, pts + handPoints(cand), count + cand.length);
      chosen.pop();
      for (const c of cand) used.delete(c.id);
    }
  };
  walk(0, 0, 0);
  return best;
}

// ---------------------------------------------------------------- 局面

export type TakeKind = 'draw' | 'pon' | 'chi';

/**
 * 局面。
 * - `draw`：手番の人が山札から引く
 * - `play`：手番の人が組を出す・付ける・捨てる
 * - `claim`：捨て札が出て、誰かがポン・チーできる（人の確認は**ボタンを押すまで待つ**）
 * - `roundOver`：回戦の終わり（失点の表）。`over`：5 回戦が終わった
 */
export type Phase = 'draw' | 'play' | 'claim' | 'roundOver' | 'over';

export type GameEvent =
  | { kind: 'deal' }
  | { kind: 'draw'; player: number; reshuffled: boolean }
  | { kind: 'meld'; player: number }
  | { kind: 'layoff'; player: number }
  | { kind: 'discard'; player: number; card: SCard }
  | { kind: 'pon'; player: number; card: SCard; skipped: number[] }
  | { kind: 'chi'; player: number; card: SCard }
  | { kind: 'out'; player: number; allAtOnce: boolean }
  | { kind: 'wash' };

/** 場に出た札の記録（CPU が覚えてよいのはこれと場の組だけ） */
export interface HistoryEntry {
  player: number;
  card: SCard;
  action: 'discard' | 'pon' | 'chi';
}

export interface RoundResult {
  /** 上がった人。山札も捨て札も尽きて流れたら null */
  winner: number | null;
  /** 一度も組を出さずに一度に全部出して上がった（他の人の失点が 2 倍） */
  allAtOnce: boolean;
  /** その回戦の失点 */
  penalties: number[];
  /** 回戦の終わりに残っていた札 */
  leftovers: SCard[][];
}

export interface GameState {
  options: Options;
  /** 1〜5 回戦 */
  round: number;
  phase: Phase;
  hands: SCard[][];
  stock: SCard[];
  /** 捨て札。末尾が一番上 */
  discard: SCard[];
  melds: Meld[];
  nextMeldId: number;
  /** 回戦の最初に引く人 */
  starter: number;
  turn: number;
  /** 手番の人がどうやって札を取ったか（`play` のときだけ意味がある） */
  took: TakeKind | null;
  /** 手番の始めに、もう自分の組を出していたか（一度に全部出して上がりの判定） */
  meldedBeforeTurn: boolean;
  /** この回戦で捨てた回数（最初の 1 巡目は捨て札を取れない） */
  discards: number;
  /** この回戦で山札を切り直した回数 */
  reshuffles: number;
  /** 直前に捨てた人 */
  lastDiscarder: number;
  history: HistoryEntry[];
  results: RoundResult[];
  last: GameEvent | null;
}

export function nextSeat(seat: number, players: number): number {
  return (seat + 1) % players;
}

function deal(options: Options, round: number, results: RoundResult[], rng: () => number): GameState {
  const n = options.players;
  const deck = shuffle(makeDeck(options.joker), rng);
  const hands: SCard[][] = Array.from({ length: n }, () => []);
  for (let k = 0; k < HAND_SIZE; k += 1) for (let p = 0; p < n; p += 1) hands[p].push(deck.pop() as SCard);
  const discard = [deck.pop() as SCard];
  const starter = (round - 1) % n;
  return {
    options: { ...options },
    round,
    phase: 'draw',
    hands,
    stock: deck,
    discard,
    melds: [],
    nextMeldId: 1,
    starter,
    turn: starter,
    took: null,
    meldedBeforeTurn: false,
    discards: 0,
    reshuffles: 0,
    lastDiscarder: -1,
    history: [],
    results,
    last: { kind: 'deal' },
  };
}

/** 1 回戦目を配る（最初に引くのは遊ぶ人。以降は回戦ごとに 1 つずつずれる） */
export function newGame(options: Options = DEFAULT_OPTIONS, rng: () => number = Math.random): GameState {
  if (options.players < MIN_PLAYERS || options.players > MAX_PLAYERS) throw new Error('人数は 2〜4 人');
  return deal(options, 1, [], rng);
}

/** 次の回戦を配る */
export function nextRound(state: GameState, rng: () => number = Math.random): GameState {
  if (state.phase !== 'roundOver') throw new Error('回戦の途中');
  return deal(state.options, state.round + 1, state.results, rng);
}

/** 場・手札・山札・捨て札の札をすべて（不変条件のテスト用） */
export function allCards(state: GameState): SCard[] {
  return [...state.hands.flat(), ...state.stock, ...state.discard, ...state.melds.flatMap((m) => m.cards)];
}

export function hasMeld(state: Pick<GameState, 'melds'>, player: number): boolean {
  return state.melds.some((m) => m.owner === player);
}

/** 組・付けのあとに手札に残さなければならない枚数（捨てる 1 枚。チーの後は上がれないので 2 枚） */
export function minKeep(state: Pick<GameState, 'took'>): number {
  return state.took === 'chi' ? 2 : 1;
}

function assertPlay(state: GameState, player: number): void {
  if (state.phase !== 'play' || state.turn !== player) throw new Error('その人の番ではない');
}

function takeFromHand(hand: readonly SCard[], ids: readonly number[]): { taken: SCard[]; rest: SCard[] } {
  const set = new Set(ids);
  if (set.size !== ids.length) throw new Error('同じ札を 2 回選んだ');
  const taken = hand.filter((c) => set.has(c.id));
  if (taken.length !== ids.length) throw new Error('手札に無い札');
  return { taken, rest: hand.filter((c) => !set.has(c.id)) };
}

function replaceHand(hands: SCard[][], player: number, hand: SCard[]): SCard[][] {
  return hands.map((h, i) => (i === player ? hand : h));
}

/** 回戦を締める。上がった人は 0 点、ほかは残り札の点数（一度に全部出して上がりなら 2 倍） */
function finishRound(state: GameState, winner: number | null, allAtOnce: boolean): GameState {
  const penalties = state.hands.map((h, i) => (i === winner ? 0 : handPoints(h) * (allAtOnce ? 2 : 1)));
  const result: RoundResult = { winner, allAtOnce, penalties, leftovers: state.hands.map((h) => [...h]) };
  return {
    ...state,
    phase: state.round >= ROUNDS ? 'over' : 'roundOver',
    took: null,
    results: [...state.results, result],
    last: winner === null ? { kind: 'wash' } : { kind: 'out', player: winner, allAtOnce },
  };
}

/** いま山札から引こうとすると回戦が流れるか（山札が空で、切り直せない）。画面の文言を分けるのに使う */
export function drawWashes(state: Pick<GameState, 'stock' | 'discard' | 'reshuffles'>): boolean {
  return state.stock.length === 0 && (state.discard.length <= 1 || state.reshuffles >= MAX_RESHUFFLES);
}

/**
 * 山札から 1 枚引く。山札が尽きていたら捨て札の一番上を残して切り直す。
 * 山札も捨て札も尽きたら（または切り直しを `MAX_RESHUFFLES` 回使い切ったら）回戦を流す
 * （全員の残り札を失点にして次へ）
 */
export function drawCard(state: GameState, player: number, rng: () => number = Math.random): GameState {
  if (state.phase !== 'draw' || state.turn !== player) throw new Error('その人の番ではない');
  let stock = state.stock;
  let discard = state.discard;
  let reshuffled = false;
  if (stock.length === 0) {
    if (drawWashes(state)) return finishRound(state, null, false);
    stock = shuffle(discard.slice(0, -1), rng);
    discard = discard.slice(-1);
    reshuffled = true;
  }
  const card = stock[stock.length - 1];
  return {
    ...state,
    stock: stock.slice(0, -1),
    discard,
    reshuffles: state.reshuffles + (reshuffled ? 1 : 0),
    hands: replaceHand(state.hands, player, [...state.hands[player], card]),
    phase: 'play',
    took: 'draw',
    meldedBeforeTurn: hasMeld(state, player),
    last: { kind: 'draw', player, reshuffled },
  };
}

/** 選んだ札を組として出せるか（理由つき。画面のボタンの可否にも使う） */
export function meldError(state: GameState, player: number, ids: readonly number[]): string | null {
  if (state.phase !== 'play' || state.turn !== player) return 'いまは出せません';
  if (ids.length === 0) return '札を選んでください';
  const hand = state.hands[player];
  const cards = hand.filter((c) => ids.includes(c.id));
  if (cards.length !== ids.length) return '手札に無い札です';
  if (!isMeld(cards)) return '組になっていません';
  if (hand.length - cards.length < minKeep(state)) {
    return state.took === 'chi' ? 'チーの後は上がれないので、2枚残します' : '捨てる1枚を残します';
  }
  return null;
}

/** 手札の札を組として場に出す */
export function playMeld(state: GameState, player: number, ids: readonly number[]): GameState {
  assertPlay(state, player);
  const err = meldError(state, player, ids);
  if (err) throw new Error(err);
  const { taken, rest } = takeFromHand(state.hands[player], ids);
  const c = classifyMeld(taken) as { kind: MeldKind; cards: SCard[] };
  return {
    ...state,
    hands: replaceHand(state.hands, player, rest),
    melds: [...state.melds, { id: state.nextMeldId, owner: player, kind: c.kind, cards: c.cards }],
    nextMeldId: state.nextMeldId + 1,
    last: { kind: 'meld', player },
  };
}

/** 手札の 1 枚をその組に付けられるか（理由つき） */
export function layOffError(state: GameState, player: number, cardId: number, meldId: number): string | null {
  if (state.phase !== 'play' || state.turn !== player) return 'いまは付けられません';
  if (!hasMeld(state, player)) return '自分の組を一度出してから付けられます';
  const card = state.hands[player].find((c) => c.id === cardId);
  if (!card) return '手札に無い札です';
  const meld = state.melds.find((m) => m.id === meldId);
  if (!meld || !canLayOff(meld, card)) return 'その組には付けられません';
  if (state.hands[player].length - 1 < minKeep(state)) {
    return state.took === 'chi' ? 'チーの後は上がれないので、2枚残します' : '捨てる1枚を残します';
  }
  return null;
}

/** 手札の 1 枚を誰かの組に付ける */
export function layOff(state: GameState, player: number, cardId: number, meldId: number): GameState {
  assertPlay(state, player);
  const err = layOffError(state, player, cardId, meldId);
  if (err) throw new Error(err);
  const { taken, rest } = takeFromHand(state.hands[player], [cardId]);
  return {
    ...state,
    hands: replaceHand(state.hands, player, rest),
    melds: state.melds.map((m) => (m.id === meldId ? (layOffResult(m, taken[0]) as Meld) : m)),
    last: { kind: 'layoff', player },
  };
}

/** その札を付けられる組（画面で光らせる） */
export function layOffTargets(state: GameState, player: number, cardId: number): Meld[] {
  return state.melds.filter((m) => layOffError(state, player, cardId, m.id) === null);
}

/** 捨て札を取ってよいか（最初の 1 巡目は取れない） */
export function claimsOpen(state: Pick<GameState, 'discards' | 'options'>): boolean {
  return state.discards > state.options.players;
}

/** ポンで手札から出す札（取った札と同じ数字の札。捨てる 1 枚を残す）。ポンできなければ null */
export function ponCards(hand: readonly SCard[], card: SCard): SCard[] | null {
  if (card.joker) return null;
  const same = hand.filter((c): c is NormalCard => !c.joker && c.rank === card.rank);
  const use = Math.min(same.length, hand.length - 1);
  if (use < 2) return null;
  return same.slice(0, use);
}

/**
 * チーで手札から出す札（取った札を含む同じマークの連番。**チーの後に 2 枚残す**）。
 * 一番長く作れる並びを選ぶ。チーできなければ null
 */
export function chiCards(hand: readonly SCard[], card: SCard): SCard[] | null {
  if (card.joker) return null;
  const have = new Map<number, NormalCard>();
  for (const c of hand) if (!c.joker && c.suit === card.suit) have.set(c.rank, c);
  let best: SCard[] | null = null;
  for (let lo = 1; lo <= card.rank; lo += 1) {
    for (let hi = card.rank; hi <= 13; hi += 1) {
      const len = hi - lo + 1;
      if (len < 2) continue;
      if (len === 2 && !(lo <= 7 && 7 <= hi)) continue;
      const pick: SCard[] = [];
      let ok = true;
      for (let r = lo; r <= hi; r += 1) {
        if (r === card.rank) continue;
        const c = have.get(r);
        if (!c) {
          ok = false;
          break;
        }
        pick.push(c);
      }
      if (!ok) continue;
      if (hand.length - pick.length < 2) continue;
      if (!best || pick.length > best.length) best = pick;
    }
  }
  return best;
}

export interface ClaimOption {
  pon: boolean;
  chi: boolean;
}

/** いまの捨て札を、誰がポン・チーできるか（席ごと） */
export function claimOptions(state: GameState): ClaimOption[] {
  const none = state.hands.map(() => ({ pon: false, chi: false }));
  if (state.phase !== 'claim') return none;
  const top = state.discard[state.discard.length - 1];
  if (!top) return none;
  const next = nextSeat(state.lastDiscarder, state.options.players);
  return state.hands.map((hand, p) => ({
    pon: p !== state.lastDiscarder && ponCards(hand, top) !== null,
    chi: p === next && chiCards(hand, top) !== null,
  }));
}

export function hasClaim(state: GameState, player: number): boolean {
  const o = claimOptions(state)[player];
  return !!o && (o.pon || o.chi);
}

/** 1 枚捨てる。手札が無くなったら上がり。誰かが取れるならポン・チーの確認へ */
export function discardCard(state: GameState, player: number, cardId: number): GameState {
  assertPlay(state, player);
  const { taken, rest } = takeFromHand(state.hands[player], [cardId]);
  const card = taken[0];
  const after: GameState = {
    ...state,
    hands: replaceHand(state.hands, player, rest),
    discard: [...state.discard, card],
    discards: state.discards + 1,
    lastDiscarder: player,
    history: [...state.history, { player, card, action: 'discard' }],
    last: { kind: 'discard', player, card },
  };
  if (rest.length === 0) {
    if (state.took === 'chi') throw new Error('チーの後は上がれない');
    const allAtOnce = !state.meldedBeforeTurn && state.took === 'draw';
    return finishRound(after, player, allAtOnce);
  }
  const claim: GameState = { ...after, phase: 'claim', took: null };
  if (claimsOpen(after) && claimOptions(claim).some((o) => o.pon || o.chi)) return claim;
  return { ...after, phase: 'draw', turn: nextSeat(player, state.options.players), took: null };
}

export type ClaimChoice = 'pon' | 'chi' | 'pass';

/** 捨てた人の次から、取った人の手前までの席（ポンで番を飛ばされた人） */
export function skippedSeats(from: number, to: number, players: number): number[] {
  const out: number[] = [];
  for (let s = nextSeat(from, players); s !== to; s = nextSeat(s, players)) out.push(s);
  return out;
}

/**
 * ポン・チーの確認を締める。`choices` は席ごとの選択（できない選択は「取らない」とみなす）。
 * ポンとチーが重なったらポンが優先。誰も取らなければ捨てた人の次の人が山札を引く
 */
export function resolveClaim(state: GameState, choices: readonly ClaimChoice[]): GameState {
  if (state.phase !== 'claim') throw new Error('ポン・チーの確認中ではない');
  const opts = claimOptions(state);
  const n = state.options.players;
  const top = state.discard[state.discard.length - 1];
  const rest = state.discard.slice(0, -1);
  const ponner = opts.findIndex((o, p) => o.pon && choices[p] === 'pon');
  if (ponner >= 0) {
    const use = ponCards(state.hands[ponner], top) as SCard[];
    const { rest: hand } = takeFromHand(state.hands[ponner], use.map((c) => c.id));
    const c = classifyMeld([top, ...use]) as { kind: MeldKind; cards: SCard[] };
    return {
      ...state,
      phase: 'play',
      turn: ponner,
      took: 'pon',
      meldedBeforeTurn: hasMeld(state, ponner),
      discard: rest,
      hands: replaceHand(state.hands, ponner, hand),
      melds: [...state.melds, { id: state.nextMeldId, owner: ponner, kind: c.kind, cards: c.cards }],
      nextMeldId: state.nextMeldId + 1,
      history: [...state.history, { player: ponner, card: top, action: 'pon' }],
      last: { kind: 'pon', player: ponner, card: top, skipped: skippedSeats(state.lastDiscarder, ponner, n) },
    };
  }
  const next = nextSeat(state.lastDiscarder, n);
  if (opts[next]?.chi && choices[next] === 'chi') {
    const use = chiCards(state.hands[next], top) as SCard[];
    const { rest: hand } = takeFromHand(state.hands[next], use.map((c) => c.id));
    const c = classifyMeld([top, ...use]) as { kind: MeldKind; cards: SCard[] };
    return {
      ...state,
      phase: 'play',
      turn: next,
      took: 'chi',
      meldedBeforeTurn: hasMeld(state, next),
      discard: rest,
      hands: replaceHand(state.hands, next, hand),
      melds: [...state.melds, { id: state.nextMeldId, owner: next, kind: c.kind, cards: c.cards }],
      nextMeldId: state.nextMeldId + 1,
      history: [...state.history, { player: next, card: top, action: 'chi' }],
      last: { kind: 'chi', player: next, card: top },
    };
  }
  return { ...state, phase: 'draw', turn: next, took: null };
}

// ---------------------------------------------------------------- 成績

/** 席ごとの失点の合計 */
export function totals(state: Pick<GameState, 'results' | 'options'>): number[] {
  const sum = Array.from({ length: state.options.players }, () => 0);
  for (const r of state.results) r.penalties.forEach((p, i) => (sum[i] += p));
  return sum;
}

/** 順位（1 始まり。失点の合計が同じなら同じ順位） */
export function placeOf(state: Pick<GameState, 'results' | 'options'>, player: number): number {
  const t = totals(state);
  return 1 + t.filter((v) => v < t[player]).length;
}

/** 失点の合計の推移（回戦ごとの累計） */
export function runningTotals(state: Pick<GameState, 'results' | 'options'>): number[][] {
  const sum = Array.from({ length: state.options.players }, () => 0);
  return state.results.map((r) => r.penalties.map((p, i) => (sum[i] += p)));
}

// ---------------------------------------------------------------- CPU に渡す局面

/**
 * CPU に渡す局面。**他人の手札と山札の並びは入れない**（場の組・捨て札・出た札の記録・残り枚数だけ）。
 * CPU の判断の関数（`lib/seven-bridge-cpu.ts`）はこれしか受け取らない
 */
export interface CpuView {
  self: number;
  players: number;
  hand: SCard[];
  melds: Meld[];
  discard: SCard[];
  history: HistoryEntry[];
  handCounts: number[];
  stockCount: number;
  took: TakeKind | null;
  hasMeld: boolean;
  minKeep: number;
  lastDiscarder: number;
  jokerInDeck: boolean;
}

export function cpuView(state: GameState, player: number): CpuView {
  return {
    self: player,
    players: state.options.players,
    hand: [...state.hands[player]],
    melds: state.melds.map((m) => ({ ...m, cards: [...m.cards] })),
    discard: [...state.discard],
    history: state.history.map((h) => ({ ...h })),
    handCounts: state.hands.map((h) => h.length),
    stockCount: state.stock.length,
    took: state.took,
    hasMeld: hasMeld(state, player),
    minKeep: minKeep(state),
    lastDiscarder: state.lastDiscarder,
    jokerInDeck: state.options.joker,
  };
}
