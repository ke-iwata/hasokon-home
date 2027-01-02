/**
 * ナポレオンの CPU（3 段階）。純関数で、乱数は使わない（配りの乱数だけで局が決まる）。
 *
 * 仕様: docs/features/game-napoleon.md の「3. CPU」
 *
 * - よわい：届かない宣言はしない。出せる札から、得点札を取れるなら取る・取れないなら一番弱い札
 * - ふつう：副官の指定で自分に無い強い札を呼ぶ。味方が取っているトリックに得点札を乗せ、
 *   相手が取るトリックには得点札を出さない
 * - つよい：伏せ札の期待値を見込んで宣言し、出た札から副官の候補を絞り込む
 * - CPU の副官は、正体が分かるまで露骨に味方しない（ふつう以上）
 */

import type { Card, Rank, Suit } from './cards';
import {
  BID_SUITS,
  currentWinner,
  isLeftJack,
  isMighty,
  isPointCard,
  isRightJack,
  isSpecial,
  legalCards,
  minBidFor,
  MAX_BID,
  PLAYER_COUNT,
  sameCard,
  sameColorSuit,
  strength,
  trickWinner,
  trumpOf,
  type Bid,
  type GameState,
} from './napoleon';

export type Level = 'weak' | 'normal' | 'strong';

export const LEVELS: Record<Level, { label: string }> = {
  weak: { label: 'よわい' },
  normal: { label: 'ふつう' },
  strong: { label: 'つよい' },
};

/**
 * 手札を切り札 `trump` で戦ったときに、ナポレオン軍が取れそうな得点札の枚数の目安。
 * 強い札 1 枚でだいたい 1 トリック（得点札 2 枚前後）を取れると見て、
 * 副官の取り分などの下駄（`BASE_VALUE`）を足す
 */
export function handValue(hand: readonly Card[], trump: Suit): number {
  let v = 0;
  let trumps = 0;
  for (const c of hand) {
    if (isMighty(c)) v += 2.5;
    else if (isRightJack(c, trump)) v += 2.5;
    else if (isLeftJack(c, trump)) v += 2;
    else if (c.suit === trump) {
      trumps += 1;
      if (c.rank === 1) v += 2;
      else if (c.rank === 13) v += 1.5;
      else if (c.rank === 12) v += 1;
      else v += 0.5;
    } else if (c.rank === 1) v += 1;
  }
  // 切り札が長いと、ほかのマークが切れたところで切れる
  if (trumps >= 5) v += trumps - 4;
  return BASE_VALUE + v;
}

/** 強い札が無くても、副官の取り分と流れで取れる得点札の目安（1,000 局の自己対戦で合わせた） */
const BASE_VALUE = 6;

/** 伏せ札 2 枚の期待値（つよいだけが見込む） */
const KITTY_BONUS = 0.8;
/** よわいは目安より 1 枚控えめに宣言する */
const WEAK_MARGIN = 1;

/** 宣言してよい上限（宣言しないなら 0） */
function bidLimit(hand: readonly Card[], suit: Suit, level: Level): number {
  const v = handValue(hand, suit);
  const limit = level === 'weak' ? v - WEAK_MARGIN : level === 'strong' ? v + KITTY_BONUS : v;
  return Math.min(MAX_BID, Math.floor(limit));
}

/**
 * CPU の宣言。出せる最小の宣言が上限以内なら宣言し、届かないならパス（null）。
 * マークは上限がいちばん高いもの
 */
export function chooseBid(state: GameState, player: number, level: Level): Bid | null {
  const hand = state.hands[player];
  const prev = state.high?.bid ?? null;
  let best: Bid | null = null;
  let bestRoom = -Infinity;
  for (const suit of BID_SUITS) {
    const need = minBidFor(suit, prev);
    if (need === null) continue;
    const limit = bidLimit(hand, suit, level);
    if (need > limit) continue;
    const room = limit - need + handValue(hand, suit) / 100;
    if (room > bestRoom) {
      bestRoom = room;
      best = { count: need, suit };
    }
  }
  return best;
}

/** CPU のナポレオンが指定する札 */
export function chooseCall(state: GameState, level: Level): { suit: Suit; rank: Rank } {
  const trump = trumpOf(state)!;
  const hand = state.hands[state.napoleon];
  const has = (s: Suit, r: Rank) => hand.some((c) => c.suit === s && c.rank === r);
  if (level === 'weak') {
    // よわいはジャックまで考えず、オールマイティ → 切り札の A → K の順に呼ぶ
    const simple: { suit: Suit; rank: Rank }[] = [
      { suit: 'spade', rank: 1 },
      { suit: trump, rank: 1 },
      { suit: trump, rank: 13 },
    ];
    return simple.find((c) => !has(c.suit, c.rank)) ?? { suit: trump, rank: 12 };
  }
  const order: { suit: Suit; rank: Rank }[] = [
    { suit: 'spade', rank: 1 },
    { suit: trump, rank: 11 },
    { suit: sameColorSuit(trump), rank: 11 },
    { suit: trump, rank: 1 },
    { suit: trump, rank: 13 },
    { suit: trump, rank: 12 },
    ...(['spade', 'heart', 'diamond', 'club'] as const).map((s) => ({ suit: s, rank: 1 as Rank })),
  ];
  return order.find((c) => !has(c.suit, c.rank)) ?? { suit: trump, rank: 10 };
}

/** 手札に残しておきたさ（小さいほど先に捨てる） */
function keepValue(card: Card, trump: Suit, hand: readonly Card[]): number {
  if (isSpecial(card, trump)) return 1000;
  if (card.suit === trump) return 500 + strength(card.rank);
  if (card.rank === 1) return 300;
  const suitCount = hand.filter((c) => c.suit === card.suit).length;
  // 短いマークから捨てて、早く切らす（切らせば切り札で取れる）
  return (isPointCard(card) ? 100 : 0) + strength(card.rank) + suitCount * 3;
}

/** CPU のナポレオンが捨てる 2 枚 */
export function chooseDiscards(state: GameState): Card[] {
  const trump = trumpOf(state)!;
  const hand = state.hands[state.napoleon];
  return [...hand]
    .sort((a, b) => keepValue(a, trump, hand) - keepValue(b, trump, hand) || a.id - b.id)
    .slice(0, 2);
}

// ---- 陣営の推定 ----

export type Side = 'ally' | 'enemy' | 'unknown';

/**
 * 副官の候補（`viewer` の目から。連合軍の人が使う）。
 * 指定カードのマークが台札のトリックで、そのマークを出さなかった人は持っていないので外す
 */
export function adjutantCandidates(state: GameState, viewer: number): number[] {
  if (state.revealed) return state.adjutant === null ? [] : [state.adjutant];
  const called = state.called;
  if (!called) return [];
  let list = Array.from({ length: PLAYER_COUNT }, (_, i) => i).filter(
    (i) => i !== viewer && i !== state.napoleon,
  );
  const tricks = [...state.history.map((h) => h.plays), state.trick];
  for (const plays of tricks) {
    if (plays.length === 0 || plays[0].card.suit !== called.suit) continue;
    list = list.filter((i) => {
      const p = plays.find((q) => q.player === i);
      return !p || p.card.suit === called.suit;
    });
  }
  return list;
}

/** ナポレオンが勝っていたトリックに得点札を乗せた人（つよいが「副官らしい」と疑う） */
function suspects(state: GameState): number[] {
  const trump = trumpOf(state)!;
  const out = new Set<number>();
  for (const h of state.history) {
    const plays = h.plays;
    for (let k = 1; k < plays.length; k += 1) {
      const before = plays.slice(0, k);
      const winning = trickWinner(before, trump, state.rules, false);
      const p = plays[k];
      if (winning === state.napoleon && p.player !== state.napoleon && isPointCard(p.card)) out.add(p.player);
    }
  }
  return [...out];
}

/** `viewer` から見た `seat` の陣営 */
export function sideOf(state: GameState, viewer: number, seat: number, level: Level): Side {
  if (seat === viewer) return 'ally';
  const nap = state.napoleon;
  const adj = state.adjutant;
  const iAmAdjutant = viewer === adj;
  // ナポレオン
  if (viewer === nap) {
    if (adj === null) return 'enemy'; // 単独なのは自分で分かる
    if (state.revealed) return seat === adj ? 'ally' : 'enemy';
    return 'unknown';
  }
  // 副官（自分が副官なのは自分で分かる）
  if (iAmAdjutant) return seat === nap ? 'ally' : 'enemy';
  // 連合軍
  if (seat === nap) return 'enemy';
  if (state.revealed) return seat === adj ? 'enemy' : 'ally';
  if (level !== 'strong') return 'unknown';
  const cands = adjutantCandidates(state, viewer);
  if (!cands.includes(seat)) return 'ally';
  if (cands.length === 1) return 'enemy';
  return suspects(state).includes(seat) ? 'enemy' : 'unknown';
}

// ---- 出す札 ----

function weakest(cards: readonly Card[], trump: Suit): Card {
  return cards.reduce((a, b) => (cardPower(b, trump) < cardPower(a, trump) ? b : a));
}

function strongest(cards: readonly Card[], trump: Suit): Card {
  return cards.reduce((a, b) => (cardPower(b, trump) > cardPower(a, trump) ? b : a));
}

/** 札そのものの強さ（台札に関係ない目安）。得点札は少しだけ重く見て、捨てるときに残す */
function cardPower(card: Card, trump: Suit): number {
  if (isMighty(card)) return 1000;
  if (isRightJack(card, trump)) return 900;
  if (isLeftJack(card, trump)) return 800;
  return (card.suit === trump ? 200 : 0) + strength(card.rank) + (isPointCard(card) ? 20 : 0);
}

/** 出すと今のトリックで勝つ札（`winningNow` と同じ。player の番が前提） */
function winners(state: GameState, player: number, legal: readonly Card[]): Card[] {
  const trump = trumpOf(state)!;
  return legal.filter(
    (card) =>
      trickWinner([...state.trick, { player, card }], trump, state.rules, state.tricksPlayed === 0) === player,
  );
}

/** CPU が出す 1 枚。必ず `legalCards` の中から選ぶ */
export function chooseCard(state: GameState, player: number, level: Level): Card {
  const legal = legalCards(state, player);
  if (legal.length === 0) throw new Error('出せる札が無い');
  if (legal.length === 1) return legal[0];
  const trump = trumpOf(state)!;
  const nonPoint = legal.filter((c) => !isPointCard(c));
  const safeLow = () => weakest(nonPoint.length > 0 ? nonPoint : legal, trump);

  // リード
  if (state.trick.length === 0) {
    if (level === 'weak') return weakest(legal, trump);
    const napSide = player === state.napoleon || (player === state.adjutant && state.revealed);
    if (napSide) {
      // 切り札を引き出す：特殊札から
      const top = legal.filter((c) => isSpecial(c, trump));
      if (top.length > 0) return strongest(top, trump);
    }
    // 切り札以外の A で得点札を集める
    const aces = legal.filter((c) => c.rank === 1 && c.suit !== trump && !isMighty(c));
    if (aces.length > 0) return aces[0];
    // 切り札以外の、得点札でない低い札で様子を見る
    const plain = legal.filter((c) => c.suit !== trump && !isSpecial(c, trump));
    const plainLow = plain.filter((c) => !isPointCard(c));
    return weakest(plainLow.length > 0 ? plainLow : plain.length > 0 ? plain : legal, trump);
  }

  const win = winners(state, player, legal);
  const trickHasPoints = state.trick.some((p) => isPointCard(p.card));
  const last = state.trick.length === PLAYER_COUNT - 1;

  if (level === 'weak') {
    if (win.length > 0 && trickHasPoints) return weakest(win, trump);
    return weakest(legal, trump);
  }

  const leader = currentWinner(state);
  const side = sideOf(state, player, leader, level);
  // 副官は正体が分かるまで、ナポレオンのトリックに得点札を乗せない（露骨に味方しない）
  const hiding = player === state.adjutant && !state.revealed;

  if (side === 'ally' && !hiding) {
    // 味方が取っている。最後の手番か、味方の札が強ければ得点札を乗せる
    const leaderCard = state.trick.find((p) => p.player === leader)!.card;
    const safe = last || cardPower(leaderCard, trump) >= 200 + 13;
    const points = legal.filter((c) => isPointCard(c) && !isSpecial(c, trump) && !(c.suit === trump && c.rank === 1));
    if (safe && points.length > 0) return weakest(points, trump);
    return safeLow();
  }
  if (side === 'ally' && hiding) return safeLow();

  // 相手か、分からない人が取っている
  if (win.length > 0 && (trickHasPoints || last || side === 'enemy')) {
    // 最後の手番なら、得点札で勝てるならそれで（自分の得点札を自分で取る）
    if (last) {
      const pointWin = win.filter((c) => isPointCard(c));
      if (pointWin.length > 0) return weakest(pointWin, trump);
    }
    return weakest(win, trump);
  }
  return safeLow();
}

/** 指定カードを持っているか（副官が自分で分かるための判定。テストでも使う） */
export function holdsCalled(state: GameState, player: number): boolean {
  return !!state.called && state.hands[player].some((c) => sameCard(c, state.called!));
}
