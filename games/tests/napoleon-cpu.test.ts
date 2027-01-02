import { describe, expect, it } from 'vitest';
import { seededRng, type Card, type Rank, type Suit } from '@/lib/cards';
import {
  callAdjutant,
  collectTrick,
  DEFAULT_RULES,
  discardCards,
  isLegal,
  newMatch,
  nextRound,
  placeBid,
  playCard,
  redeal,
  startRound,
  type GameState,
} from '@/lib/napoleon';
import {
  adjutantCandidates,
  chooseBid,
  chooseCall,
  chooseCard,
  chooseDiscards,
  handValue,
  sideOf,
  type Level,
} from '@/lib/napoleon-cpu';

let nextId = 20000;
function c(suit: Suit, rank: Rank): Card {
  nextId += 1;
  return { suit, rank, faceUp: true, id: nextId };
}
const S = (r: Rank) => c('spade', r);
const H = (r: Rank) => c('heart', r);
const D = (r: Rank) => c('diamond', r);
const C = (r: Rank) => c('club', r);

function biddingWith(hand: Card[]): GameState {
  const filler = Array.from({ length: 10 }, () => C(2));
  return startRound(
    { rules: DEFAULT_RULES, roundIndex: 0, totals: [0, 0, 0, 0, 0], lastScores: [0, 0, 0, 0, 0], lastResult: null },
    { hands: [hand, filler, filler, filler, filler], kitty: [] },
  );
}

describe('宣言', () => {
  it('「よわい」は届かない宣言をしない（特殊札0枚・どのマークも2〜3枚の手）', () => {
    // ♠は A を含まない・J は 1 枚も無い・各マーク 2〜3 枚
    const hand = [S(2), S(5), H(1), H(13), D(3), D(9), D(12), C(4), C(6), C(8)];
    expect(chooseBid(biddingWith(hand), 0, 'weak')).toBeNull();
  });

  it('特殊札と長い切り札がそろった手は宣言する（どの段階でも）', () => {
    const hand = [S(1), H(11), D(11), H(1), H(13), H(12), H(10), H(9), H(8), C(1)];
    for (const lv of ['weak', 'normal', 'strong'] as Level[]) {
      const bid = chooseBid(biddingWith(hand), 0, lv);
      expect(bid, lv).not.toBeNull();
      expect(bid!.suit).toBe('heart');
    }
  });

  it('「つよい」は伏せ札を見込むぶん、「よわい」より上まで競る', () => {
    const hand = [S(1), H(11), H(1), H(13), H(9), H(4), D(1), C(5), C(7), D(6)];
    const v = handValue(hand, 'heart');
    const s = biddingWith(hand);
    const withHigh = (count: number): GameState => ({ ...s, high: { player: 4, bid: { count, suit: 'heart' } } });
    const maxFor = (lv: Level) => {
      let n = 11;
      while (n < 20 && chooseBid(withHigh(n), 0, lv)) n += 1;
      return n;
    };
    expect(maxFor('strong')).toBeGreaterThan(maxFor('weak'));
    expect(v).toBeGreaterThan(12);
  });
});

describe('副官の指定と捨て札', () => {
  function napoleonState(hand: Card[], trump: Suit): GameState {
    const s = biddingWith(hand);
    return { ...s, phase: 'calling', napoleon: 0, turn: 0, high: { player: 0, bid: { count: 13, suit: trump } } };
  }
  it('「ふつう」は自分に無い強い札を呼ぶ（♠Aを持っていれば正J）', () => {
    const s = napoleonState([S(1), H(1), H(13), H(2), C(3), C(4), D(5), D(6), D(7), D(8)], 'heart');
    expect(chooseCall(s, 'normal')).toEqual({ suit: 'heart', rank: 11 });
    const s2 = napoleonState([H(11), H(1), H(13), H(2), C(3), C(4), D(5), D(6), D(7), D(8)], 'heart');
    expect(chooseCall(s2, 'normal')).toEqual({ suit: 'spade', rank: 1 });
  });
  it('捨てるのは切り札・特殊札以外の弱い札', () => {
    const hand = [S(1), H(11), H(1), H(13), H(2), C(3), C(4), D(5), D(6), D(7), D(8), D(1)];
    const s = { ...napoleonState(hand, 'heart'), phase: 'discard' as const };
    const drop = chooseDiscards(s);
    expect(drop).toHaveLength(2);
    for (const d of drop) {
      expect(d.suit === 'heart' || d.rank === 1 || d.rank === 11).toBe(false);
    }
  });
});

describe('副官の推定', () => {
  it('「つよい」：指定カードのマークが台札のとき、従わなかった人は候補から外れる', () => {
    const base = biddingWith([]);
    const s: GameState = {
      ...base,
      phase: 'playing',
      napoleon: 0,
      high: { player: 0, bid: { count: 13, suit: 'spade' } },
      called: { suit: 'heart', rank: 1 },
      adjutant: 3,
      revealed: false,
      history: [
        {
          plays: [
            { player: 0, card: H(5) },
            { player: 1, card: H(7) },
            { player: 2, card: C(3) }, // ♥が無い → ♥A も持っていない
            { player: 3, card: H(9) },
            { player: 4, card: H(2) },
          ],
          winner: 3,
        },
      ],
      tricksPlayed: 1,
    };
    expect(adjutantCandidates(s, 1)).toEqual([3, 4]);
    // 席2は副官でありえないので、連合軍の席1から見て味方
    expect(sideOf(s, 1, 2, 'strong')).toBe('ally');
    // 「ふつう」は推定しない
    expect(sideOf(s, 1, 2, 'normal')).toBe('unknown');
    // 候補が1人に絞れたら敵
    const s2: GameState = {
      ...s,
      history: [
        ...s.history,
        {
          plays: [
            { player: 3, card: H(10) },
            { player: 4, card: D(3) },
            { player: 0, card: H(3) },
            { player: 1, card: H(4) },
            { player: 2, card: C(4) },
          ],
          winner: 3,
        },
      ],
    };
    expect(adjutantCandidates(s2, 1)).toEqual([3]);
    expect(sideOf(s2, 1, 3, 'strong')).toBe('enemy');
  });

  it('副官は自分が副官だと分かり、ナポレオンを味方と見る', () => {
    const base = biddingWith([]);
    const s: GameState = { ...base, napoleon: 0, adjutant: 2, called: { suit: 'heart', rank: 1 } };
    expect(sideOf(s, 2, 0, 'normal')).toBe('ally');
    expect(sideOf(s, 2, 1, 'normal')).toBe('enemy');
  });
});

describe('出す札', () => {
  function trickState(hands: Card[][], trick: { player: number; card: Card }[], turn: number, extra: Partial<GameState> = {}): GameState {
    const base = biddingWith([]);
    return {
      ...base,
      phase: 'playing',
      hands,
      trick,
      turn,
      napoleon: 0,
      adjutant: 1,
      called: { suit: 'club', rank: 1 },
      high: { player: 0, bid: { count: 13, suit: 'spade' } },
      tricksPlayed: 2,
      ...extra,
    };
  }
  it('「ふつう」は相手が取るトリックに得点札を出さない', () => {
    // 席4（連合軍）の番。ナポレオン（席0）が♠Aで勝っている。♦が無いので何でも出せる
    const hand = [H(1), H(13), H(3)];
    const s = trickState(
      [[], [], [], [], hand],
      [
        { player: 0, card: D(4) },
        { player: 1, card: S(1) },
        { player: 2, card: D(5) },
        { player: 3, card: D(6) },
      ],
      4,
      { adjutant: 1, revealed: true },
    );
    expect(chooseCard(s, 4, 'normal').id).toBe(hand[2].id);
  });
  it('「ふつう」は味方が最後に取るトリックに得点札を乗せる', () => {
    const hand = [H(1), H(13), H(3)];
    // 連合軍の席3が勝っていて、席4は最後
    const s = trickState(
      [[], [], [], [], hand],
      [
        { player: 0, card: D(4) },
        { player: 1, card: D(2) },
        { player: 2, card: D(5) },
        { player: 3, card: D(13) },
      ],
      4,
      { revealed: true },
    );
    expect(hand.slice(0, 2).map((x) => x.id)).toContain(chooseCard(s, 4, 'normal').id);
  });
  it('正体を隠している副官は、ナポレオンのトリックに得点札を乗せない', () => {
    const hand = [H(1), H(13), H(3)];
    const s = trickState(
      [[], hand, [], [], []],
      [{ player: 0, card: D(13) }],
      1,
      { revealed: false, tricksPlayed: 3 },
    );
    const sLast: GameState = {
      ...s,
      trick: [
        { player: 2, card: D(2) },
        { player: 3, card: D(3) },
        { player: 4, card: D(4) },
        { player: 0, card: D(13) },
      ],
    };
    expect(chooseCard(sLast, 1, 'normal').id).toBe(hand[2].id);
  });
});

describe('CPUはいつも出せる札の中から選ぶ', () => {
  it('1,000局の乱数の配りで違反0（3段階を交互に）', () => {
    const levels: Level[] = ['weak', 'normal', 'strong'];
    let violations = 0;
    let rounds = 0;
    for (let seed = 1; rounds < 1000; seed += 1) {
      const rng = seededRng(seed);
      const lv = levels[seed % 3];
      let s = newMatch({ yoromeki: seed % 2 === 0, same2: seed % 3 !== 0 }, rng);
      let guard = 0;
      while (s.phase !== 'roundEnd' && s.phase !== 'matchEnd' && guard < 500) {
        guard += 1;
        if (s.phase === 'bidding') s = placeBid(s, s.turn, chooseBid(s, s.turn, lv));
        else if (s.phase === 'redeal') s = redeal(s, rng);
        else if (s.phase === 'calling') s = callAdjutant(s, chooseCall(s, lv));
        else if (s.phase === 'discard') s = discardCards(s, chooseDiscards(s));
        else if (s.turn === -1) s = collectTrick(s);
        else {
          const card = chooseCard(s, s.turn, lv);
          if (!isLegal(s, s.turn, card)) violations += 1;
          s = playCard(s, s.turn, card);
        }
      }
      expect(s.phase === 'roundEnd' || s.phase === 'matchEnd').toBe(true);
      if (s.phase === 'roundEnd') nextRound(s, rng);
      rounds += 1;
    }
    expect(violations).toBe(0);
  });
});
