/**
 * ナポレオン（5 人・CPU 4 人のトリックテイキング）のロジック。純関数だけで、画面は `app/napoleon/Game.tsx`。
 * CPU の判断は `lib/napoleon-cpu.ts`。
 *
 * 仕様: docs/features/game-napoleon.md
 *
 * - 席は 0（あなた）→ 1 → 2 → 3 → 4（CPU 1〜4）の順に回る
 * - 局面は 宣言（bidding）→ 副官の指定（calling）→ 伏せ札と捨て札（discard）→ 出す（playing）→ 局の終わり。
 *   副官の指定で伏せ札 2 枚がナポレオンの手に入るので、「伏せ札を見てから指定」はできない
 * - 1 トリックは「出す（`playCard`）」と「取る（`collectTrick`）」の 2 手に割ってある。
 *   5 枚そろったところを画面に見せてから取るため（games/CLAUDE.md 8）
 * - 副官が誰か（`adjutant`）は状態に持つが、画面に出すのは `revealed` が立ってから
 */

import { makeDeck, shuffle, type Card, type Rank, type Suit } from './cards';

export const PLAYER_COUNT = 5;
export const HAND_SIZE = 10;
export const KITTY_SIZE = 2;
export const TRICKS = HAND_SIZE;
/** 5 回戦 */
export const ROUNDS = 5;
export const MIN_BID = 12;
/** 得点札（10・J・Q・K・A）の総数 */
export const MAX_BID = 20;

/** 宣言のマークの強さ（大きいほど強い）。♠＞♥＞♦＞♣ */
export const SUIT_RANK: Record<Suit, number> = { club: 0, diamond: 1, heart: 2, spade: 3 };
/** 宣言の画面に並べる順（強い順） */
export const BID_SUITS: readonly Suit[] = ['spade', 'heart', 'diamond', 'club'];

export interface Bid {
  count: number;
  suit: Suit;
}

export interface Rules {
  /** よろめき：♥Q とオールマイティが同じトリックに出たら ♥Q が勝つ */
  yoromeki: boolean;
  /** セイム2：5 枚とも台札のマーク（特殊札なし）なら、そのマークの 2 が勝つ。最初のトリックは除く */
  same2: boolean;
}

export const DEFAULT_RULES: Rules = { yoromeki: true, same2: true };

export type Phase = 'bidding' | 'redeal' | 'calling' | 'discard' | 'playing' | 'roundEnd' | 'matchEnd';

export interface Play {
  player: number;
  card: Card;
}

/** 取り終えたトリックの記録（画面の「直前 3 件」と CPU の推定に使う） */
export interface TrickRecord {
  plays: Play[];
  winner: number;
}

export interface GameState {
  phase: Phase;
  rules: Rules;
  /** 何回戦目か（0 始まり） */
  roundIndex: number;
  dealer: number;
  hands: Card[][];
  /** 伏せ札。副官の指定でナポレオンの手に入ったら空 */
  kitty: Card[];
  /** 宣言の記録（席ごとの最後の宣言。パスは 'pass'、まだは null） */
  bids: (Bid | 'pass' | null)[];
  /** いちばん強い宣言 */
  high: { player: number; bid: Bid } | null;
  /** 宣言・副官の指定・捨て札・出す手番。トリックが 5 枚そろって取る前は -1 */
  turn: number;
  napoleon: number;
  /** 指定カード（suit と rank だけを見る） */
  called: { suit: Suit; rank: Rank } | null;
  /** 副官の席。単独なら null。**`revealed` が立つまで画面に出さない** */
  adjutant: number | null;
  /** 指定カードが場に出たか */
  revealed: boolean;
  /** ナポレオンが受け取った伏せ札（表示用） */
  received: Card[];
  /** ナポレオンが捨てた 2 枚。得点札でも誰の取り分にも数えない */
  discards: Card[];
  trick: Play[];
  tricksPlayed: number;
  /** 各人が取った札 */
  taken: Card[][];
  history: TrickRecord[];
  /** 累計点 */
  totals: number[];
  /** 直前に終わった局の点 */
  lastScores: number[];
  /** 直前に終わった局の結果（局の途中は null） */
  lastResult: RoundResult | null;
}

export interface RoundResult {
  napoleon: number;
  adjutant: number | null;
  bid: Bid;
  /** ナポレオン軍（ナポレオン＋副官）の得点札 */
  napoleonPoints: number;
  won: boolean;
  scores: number[];
}

// ---- 札 ----

/** A を最強（14）にした強さ */
export function strength(rank: Rank): number {
  return rank === 1 ? 14 : rank;
}

export function isPointCard(card: { rank: Rank }): boolean {
  return card.rank === 1 || card.rank >= 10;
}

export function sameCard(a: { suit: Suit; rank: Rank }, b: { suit: Suit; rank: Rank }): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export function isMighty(card: { suit: Suit; rank: Rank }): boolean {
  return card.suit === 'spade' && card.rank === 1;
}

export function isYoromeki(card: { suit: Suit; rank: Rank }): boolean {
  return card.suit === 'heart' && card.rank === 12;
}

/** 切り札と同じ色のもう 1 つのマーク（裏ジャックのマーク） */
export function sameColorSuit(suit: Suit): Suit {
  return ({ spade: 'club', club: 'spade', heart: 'diamond', diamond: 'heart' } as const)[suit];
}

export function isRightJack(card: { suit: Suit; rank: Rank }, trump: Suit): boolean {
  return card.rank === 11 && card.suit === trump;
}

export function isLeftJack(card: { suit: Suit; rank: Rank }, trump: Suit): boolean {
  return card.rank === 11 && card.suit === sameColorSuit(trump);
}

/** オールマイティ・正ジャック・裏ジャックのどれか */
export function isSpecial(card: { suit: Suit; rank: Rank }, trump: Suit): boolean {
  return isMighty(card) || isRightJack(card, trump) || isLeftJack(card, trump);
}

/** 宣言の画面の並べ方：♠ ♥ ♦ ♣、同じマークは弱い順 */
export function sortHand(hand: readonly Card[]): Card[] {
  return [...hand].sort(
    (a, b) => SUIT_RANK[b.suit] - SUIT_RANK[a.suit] || strength(a.rank) - strength(b.rank),
  );
}

/** 札の読み上げ用の名前（♠A など） */
export function cardName(card: { suit: Suit; rank: Rank }): string {
  return `${SUIT_MARK[card.suit]}${RANK_NAME[card.rank] ?? String(card.rank)}`;
}

export const SUIT_MARK: Record<Suit, string> = { spade: '♠', heart: '♥', diamond: '♦', club: '♣' };
const RANK_NAME: Partial<Record<Rank, string>> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };

export function bidName(bid: Bid): string {
  return `${bid.count}枚・${SUIT_MARK[bid.suit]}`;
}

// ---- 配り ----

/** 52 枚を切って 10 枚ずつ配り、残り 2 枚を伏せ札にする */
export function deal(rng: () => number = Math.random): { hands: Card[][]; kitty: Card[] } {
  const deck = shuffle(makeDeck(), rng).map((c) => ({ ...c, faceUp: true }));
  const hands = Array.from({ length: PLAYER_COUNT }, (_, i) =>
    sortHand(deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE)),
  );
  return { hands, kitty: deck.slice(PLAYER_COUNT * HAND_SIZE) };
}

const zeros = () => Array.from({ length: PLAYER_COUNT }, () => 0);

/** 配られた手札から局を始める（テストで固定の配りを渡せるよう分けてある） */
export function startRound(
  base: Pick<GameState, 'rules' | 'roundIndex' | 'totals' | 'lastScores' | 'lastResult'>,
  dealt: { hands: Card[][]; kitty: Card[] },
): GameState {
  const dealer = (base.roundIndex + PLAYER_COUNT - 1) % PLAYER_COUNT;
  return {
    ...base,
    phase: 'bidding',
    dealer,
    hands: dealt.hands,
    kitty: dealt.kitty,
    bids: Array.from({ length: PLAYER_COUNT }, () => null),
    high: null,
    turn: (dealer + 1) % PLAYER_COUNT,
    napoleon: -1,
    called: null,
    adjutant: null,
    revealed: false,
    received: [],
    discards: [],
    trick: [],
    tricksPlayed: 0,
    taken: Array.from({ length: PLAYER_COUNT }, () => []),
    history: [],
  };
}

export function newMatch(rules: Rules = DEFAULT_RULES, rng: () => number = Math.random): GameState {
  return startRound({ rules, roundIndex: 0, totals: zeros(), lastScores: zeros(), lastResult: null }, deal(rng));
}

// ---- 宣言 ----

/** `bid` が `prev` より強いか。枚数が多いか、同じ枚数でマークが強いとき */
export function bidBeats(bid: Bid, prev: Bid | null): boolean {
  if (!Number.isInteger(bid.count) || bid.count < MIN_BID || bid.count > MAX_BID) return false;
  if (!prev) return true;
  return bid.count > prev.count || (bid.count === prev.count && SUIT_RANK[bid.suit] > SUIT_RANK[prev.suit]);
}

/** そのマークで宣言できる最小の枚数（宣言できなければ null） */
export function minBidFor(suit: Suit, prev: Bid | null): number | null {
  for (let n = MIN_BID; n <= MAX_BID; n += 1) if (bidBeats({ count: n, suit }, prev)) return n;
  return null;
}

/**
 * 宣言する（`bid`）かパスする（null）。パスした人はその局の宣言に戻れない。
 * 4 人がパスして残りの 1 人が宣言していればナポレオンが決まる。5 人ともパスなら配り直し（'redeal'）
 */
export function placeBid(state: GameState, player: number, bid: Bid | null): GameState {
  if (state.phase !== 'bidding') throw new Error('宣言の局面ではない');
  if (state.turn !== player) throw new Error('宣言の番ではない');
  if (bid && !bidBeats(bid, state.high?.bid ?? null)) throw new Error('その宣言はできない');
  const bids = state.bids.map((b, i) => (i === player ? (bid ?? 'pass') : b));
  const high = bid ? { player, bid } : state.high;
  const passed = bids.filter((b) => b === 'pass').length;
  if (passed === PLAYER_COUNT) return { ...state, bids, high: null, phase: 'redeal', turn: -1 };
  if (passed === PLAYER_COUNT - 1 && high) {
    return { ...state, bids, high, phase: 'calling', napoleon: high.player, turn: high.player };
  }
  // 次にまだパスしていない人
  let next = (player + 1) % PLAYER_COUNT;
  while (bids[next] === 'pass') next = (next + 1) % PLAYER_COUNT;
  return { ...state, bids, high, turn: next };
}

/** 5 人ともパスしたあと、同じ配り手で配り直す */
export function redeal(state: GameState, rng: () => number = Math.random): GameState {
  if (state.phase !== 'redeal') throw new Error('配り直しの局面ではない');
  return startRound(state, deal(rng));
}

export function trumpOf(state: GameState): Suit | null {
  return state.high && state.napoleon >= 0 ? state.high.bid.suit : null;
}

// ---- 副官・伏せ札 ----

/**
 * 副官の札を指定する。その札を持つほかの人が副官。伏せ札にあるか、自分の手札にあれば単独。
 * 指定のあと、伏せ札 2 枚がナポレオンの手に入る（「①指定 → ②伏せ札」の順）
 */
export function callAdjutant(state: GameState, card: { suit: Suit; rank: Rank }): GameState {
  if (state.phase !== 'calling') throw new Error('副官を指定する局面ではない');
  const nap = state.napoleon;
  const holder = state.hands.findIndex((h) => h.some((c) => sameCard(c, card)));
  const adjutant = holder >= 0 && holder !== nap ? holder : null;
  const hands = state.hands.map((h, i) => (i === nap ? sortHand([...h, ...state.kitty]) : h));
  return {
    ...state,
    phase: 'discard',
    called: { suit: card.suit, rank: card.rank },
    adjutant,
    hands,
    received: state.kitty,
    kitty: [],
  };
}

/** 手札から 2 枚を捨てて、最初のトリックに入る（ナポレオンが最初に出す） */
export function discardCards(state: GameState, cards: readonly Card[]): GameState {
  if (state.phase !== 'discard') throw new Error('捨てる局面ではない');
  if (cards.length !== KITTY_SIZE || cards[0].id === cards[1].id) throw new Error('2 枚を選んでいない');
  const nap = state.napoleon;
  for (const c of cards) {
    if (!state.hands[nap].some((h) => h.id === c.id)) throw new Error('手札に無い札を捨てようとした');
  }
  const hands = state.hands.map((h, i) => (i === nap ? h.filter((c) => !cards.some((d) => d.id === c.id)) : h));
  return { ...state, phase: 'playing', hands, discards: [...cards], turn: nap };
}

// ---- トリック ----

/** いま `player` が出せる札。台札のマークがあれば、そのマークだけ（特殊札も自分のマークのまま） */
export function legalCards(state: GameState, player: number): Card[] {
  if (state.phase !== 'playing' || state.turn !== player || state.trick.length >= PLAYER_COUNT) return [];
  const hand = state.hands[player];
  if (state.trick.length === 0) return [...hand];
  const led = state.trick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length > 0 ? follow : [...hand];
}

export function isLegal(state: GameState, player: number, card: Card): boolean {
  return legalCards(state, player).some((c) => c.id === card.id);
}

/**
 * トリックの中の札の強さ（大きいほど強い。勝てない札は 0）。
 * オールマイティ ＞ 正J ＞ 裏J ＞ 切り札 ＞ 台札のマーク
 */
function power(card: Card, led: Suit, trump: Suit): number {
  if (isMighty(card)) return 1000;
  if (isRightJack(card, trump)) return 900;
  if (isLeftJack(card, trump)) return 800;
  if (card.suit === trump) return 200 + strength(card.rank);
  if (card.suit === led) return 100 + strength(card.rank);
  return 0;
}

/**
 * トリックの勝者。`firstTrick` はセイム2を外すため。
 * 出そろう前のトリックにも使える（「いま勝っている人」）
 */
export function trickWinner(trick: readonly Play[], trump: Suit, rules: Rules, firstTrick: boolean): number {
  const led = trick[0].card.suit;
  if (rules.yoromeki) {
    const q = trick.find((p) => isYoromeki(p.card));
    if (q && trick.some((p) => isMighty(p.card))) return q.player;
  }
  if (
    rules.same2 &&
    !firstTrick &&
    trick.length === PLAYER_COUNT &&
    trick.every((p) => p.card.suit === led && !isSpecial(p.card, trump))
  ) {
    const two = trick.find((p) => p.card.rank === 2);
    if (two) return two.player;
  }
  let best = trick[0];
  for (const p of trick) if (power(p.card, led, trump) > power(best.card, led, trump)) best = p;
  return best.player;
}

/** いまのトリックで勝っている人（まだ 1 枚も出ていなければ -1） */
export function currentWinner(state: GameState): number {
  const trump = trumpOf(state);
  if (!trump || state.trick.length === 0) return -1;
  return trickWinner(state.trick, trump, state.rules, state.tricksPlayed === 0);
}

/**
 * 「いま出すと勝つ札」：出した時点でそのトリックの勝者になる出せる札。
 * あとの人の札は分からないので「確実に取れる札」ではない（画面では小さな印だけ）
 */
export function winningNow(state: GameState, player: number): Card[] {
  const trump = trumpOf(state);
  if (!trump) return [];
  const legal = legalCards(state, player);
  if (state.trick.length === 0) return [];
  return legal.filter(
    (card) =>
      trickWinner([...state.trick, { player, card }], trump, state.rules, state.tricksPlayed === 0) === player,
  );
}

/** 札を 1 枚出す。指定カードなら副官が判明する。5 枚目なら `turn` を -1 にして取るのを待つ */
export function playCard(state: GameState, player: number, card: Card): GameState {
  if (!isLegal(state, player, card)) throw new Error('出せない札を出そうとした');
  const hands = state.hands.map((h, i) => (i === player ? h.filter((c) => c.id !== card.id) : h));
  const trick = [...state.trick, { player, card }];
  const revealed = state.revealed || (!!state.called && sameCard(card, state.called));
  return {
    ...state,
    hands,
    trick,
    revealed,
    turn: trick.length === PLAYER_COUNT ? -1 : (player + 1) % PLAYER_COUNT,
  };
}

/** 5 枚そろったトリックを勝った人が取る。10 トリック目なら局の点を出す */
export function collectTrick(state: GameState): GameState {
  if (state.phase !== 'playing' || state.trick.length !== PLAYER_COUNT) throw new Error('トリックがそろっていない');
  const trump = trumpOf(state)!;
  const winner = trickWinner(state.trick, trump, state.rules, state.tricksPlayed === 0);
  const taken = state.taken.map((t, i) => (i === winner ? [...t, ...state.trick.map((p) => p.card)] : t));
  const next: GameState = {
    ...state,
    trick: [],
    turn: winner,
    tricksPlayed: state.tricksPlayed + 1,
    taken,
    history: [...state.history, { plays: state.trick, winner }],
  };
  if (next.tricksPlayed < TRICKS) return next;
  const result = roundResult(next);
  const totals = state.totals.map((t, i) => t + result.scores[i]);
  return {
    ...next,
    turn: -1,
    totals,
    lastScores: result.scores,
    lastResult: result,
    phase: state.roundIndex + 1 >= ROUNDS ? 'matchEnd' : 'roundEnd',
  };
}

/** 次の回戦を配る */
export function nextRound(state: GameState, rng: () => number = Math.random): GameState {
  if (state.phase !== 'roundEnd') throw new Error('回戦の終わりではない');
  return startRound({ ...state, roundIndex: state.roundIndex + 1 }, deal(rng));
}

// ---- 得点 ----

/** 取った札の中の得点札の枚数（席ごと） */
export function pointCounts(taken: readonly Card[][]): number[] {
  return taken.map((cards) => cards.filter(isPointCard).length);
}

/**
 * 局の点。x ＝ 宣言枚数 − 11。
 * 副官あり：ナポレオン ±2x・副官 ±x・連合軍 ∓x（3 人）。単独：ナポレオン ±4x・連合軍 ∓x（4 人）。合計は毎回 0
 */
export function scoreRound(bidCount: number, napoleon: number, adjutant: number | null, won: boolean): number[] {
  const x = bidCount - (MIN_BID - 1);
  const sign = won ? 1 : -1;
  return Array.from({ length: PLAYER_COUNT }, (_, i) => {
    if (i === napoleon) return sign * (adjutant === null ? 4 : 2) * x;
    if (i === adjutant) return sign * x;
    return -sign * x;
  });
}

export function roundResult(state: GameState): RoundResult {
  if (!state.high) throw new Error('宣言が無い');
  const pts = pointCounts(state.taken);
  const napoleonPoints = pts[state.napoleon] + (state.adjutant === null ? 0 : pts[state.adjutant]);
  const won = napoleonPoints >= state.high.bid.count;
  return {
    napoleon: state.napoleon,
    adjutant: state.adjutant,
    bid: state.high.bid,
    napoleonPoints,
    won,
    scores: scoreRound(state.high.bid.count, state.napoleon, state.adjutant, won),
  };
}

/** 席ごとの順位（0 が 1 位）。点の多いほうが上で、同点は同順位 */
export function ranking(totals: readonly number[]): number[] {
  return totals.map((t) => totals.filter((u) => u > t).length);
}

// ---- 補助 ----

/** 宣言の画面の数え上げ：手札の得点札の枚数とマークごとの枚数（何枚宣言すべきかは出さない） */
export function handSummary(hand: readonly Card[]): { points: number; bySuit: Record<Suit, number> } {
  const bySuit: Record<Suit, number> = { spade: 0, heart: 0, diamond: 0, club: 0 };
  for (const c of hand) bySuit[c.suit] += 1;
  return { points: hand.filter(isPointCard).length, bySuit };
}

/** 強さの順の帯に並べる札（切り札が決まる前は ♥ を例にする） */
export function strengthLadder(trump: Suit | null): { label: string; card: { suit: Suit; rank: Rank } | null }[] {
  const t = trump ?? 'heart';
  return [
    { label: 'オールマイティ', card: { suit: 'spade', rank: 1 } },
    { label: '正J', card: { suit: t, rank: 11 } },
    { label: '裏J', card: { suit: sameColorSuit(t), rank: 11 } },
    // 切り札が♠なら♠Aはオールマイティなので、切り札の見本は♠K にする
    { label: '切り札', card: { suit: t, rank: t === 'spade' ? 13 : 1 } },
    { label: '台札', card: null },
  ];
}

/** 副官の指定の候補に並べる数 */
export const CALL_SUGGESTIONS = 5;

/**
 * 副官の指定のよく使う候補：♠A・正ジャック・切り札の A・K・裏ジャック…の順に、
 * **自分の手札に無い札だけ**を 5 枚まで（自分の札を指定すると単独になるので、候補には出さない。
 * 単独を選ぶときは「ほかの札」から選ぶ）
 */
export function callSuggestions(hand: readonly Card[], trump: Suit): { suit: Suit; rank: Rank }[] {
  const order: { suit: Suit; rank: Rank }[] = [
    { suit: 'spade', rank: 1 },
    { suit: trump, rank: 11 },
    { suit: trump, rank: 1 },
    { suit: trump, rank: 13 },
    { suit: sameColorSuit(trump), rank: 11 },
    { suit: trump, rank: 12 },
    ...(['spade', 'heart', 'diamond', 'club'] as const).map((suit) => ({ suit, rank: 1 as Rank })),
    { suit: trump, rank: 10 },
  ];
  const out: { suit: Suit; rank: Rank }[] = [];
  for (const c of order) {
    if (out.length >= CALL_SUGGESTIONS) break;
    if (hand.some((h) => sameCard(h, c)) || out.some((o) => sameCard(o, c))) continue;
    out.push(c);
  }
  return out;
}
