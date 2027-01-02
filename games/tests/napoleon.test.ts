import { describe, expect, it } from 'vitest';
import { seededRng, type Card, type Rank, type Suit } from '@/lib/cards';
import {
  bidBeats,
  callAdjutant,
  callSuggestions,
  CALL_SUGGESTIONS,
  collectTrick,
  deal,
  DEFAULT_RULES,
  discardCards,
  handSummary,
  legalCards,
  MAX_BID,
  MIN_BID,
  newMatch,
  nextRound,
  placeBid,
  playCard,
  PLAYER_COUNT,
  pointCounts,
  ranking,
  redeal,
  roundResult,
  scoreRound,
  startRound,
  strengthLadder,
  trickWinner,
  winningNow,
  type GameState,
  type Play,
  type Rules,
} from '@/lib/napoleon';

let nextId = 9000;
function c(suit: Suit, rank: Rank): Card {
  nextId += 1;
  return { suit, rank, faceUp: true, id: nextId };
}
const S = (r: Rank) => c('spade', r);
const H = (r: Rank) => c('heart', r);
const D = (r: Rank) => c('diamond', r);
const C = (r: Rank) => c('club', r);

const plays = (...cards: Card[]): Play[] => cards.map((card, player) => ({ player, card }));
const ids = (cards: readonly Card[]) => cards.map((x) => x.id).sort((a, b) => a - b);
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** 52 枚を決まった順で配る（席 i に 10 枚・残り 2 枚が伏せ札） */
function fixedDeal(): { hands: Card[][]; kitty: Card[] } {
  const all: Card[] = [];
  for (const s of ['spade', 'heart', 'diamond', 'club'] as Suit[]) {
    for (let r = 1; r <= 13; r += 1) all.push(c(s, r as Rank));
  }
  return {
    hands: Array.from({ length: PLAYER_COUNT }, (_, i) => all.slice(i * 10, i * 10 + 10)),
    kitty: all.slice(50),
  };
}

function freshRound(dealt = fixedDeal(), rules: Rules = DEFAULT_RULES): GameState {
  return startRound({ rules, roundIndex: 0, totals: [0, 0, 0, 0, 0], lastScores: [0, 0, 0, 0, 0], lastResult: null }, dealt);
}

/** 席 0 がナポレオン（12・♥）になるまで宣言を進める */
function bidTo(state: GameState, count = 12, suit: Suit = 'heart'): GameState {
  let s = state;
  // 配り手は席 4 なので、宣言は席 0 から
  expect(s.turn).toBe(0);
  s = placeBid(s, 0, { count, suit });
  for (const p of [1, 2, 3, 4]) s = placeBid(s, p, null);
  return s;
}

describe('配る', () => {
  it('52枚が5人×10枚＋伏せ札2枚に重複なく分かれる', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const { hands, kitty } = deal(seededRng(seed));
      expect(hands).toHaveLength(5);
      for (const h of hands) expect(h).toHaveLength(10);
      expect(kitty).toHaveLength(2);
      const all = [...hands.flat(), ...kitty];
      expect(new Set(all.map((x) => x.id)).size).toBe(52);
      expect(new Set(all.map((x) => `${x.suit}${x.rank}`)).size).toBe(52);
    }
  });

  it('1回戦目は席0から宣言する（配り手は席4）', () => {
    const s = newMatch(DEFAULT_RULES, seededRng(1));
    expect(s.phase).toBe('bidding');
    expect(s.dealer).toBe(4);
    expect(s.turn).toBe(0);
  });
});

describe('宣言', () => {
  it('12♣の後に12♦は可・12♣は不可・11は不可', () => {
    const prev = { count: 12, suit: 'club' as Suit };
    expect(bidBeats({ count: 12, suit: 'diamond' }, prev)).toBe(true);
    expect(bidBeats({ count: 12, suit: 'club' }, prev)).toBe(false);
    expect(bidBeats({ count: 11, suit: 'spade' }, null)).toBe(false);
    expect(bidBeats({ count: MIN_BID, suit: 'club' }, null)).toBe(true);
    expect(bidBeats({ count: 13, suit: 'club' }, { count: 12, suit: 'spade' })).toBe(true);
  });

  it('20♠の後はどの宣言もできない', () => {
    const top = { count: MAX_BID, suit: 'spade' as Suit };
    for (const suit of ['spade', 'heart', 'diamond', 'club'] as Suit[]) {
      for (let n = MIN_BID; n <= MAX_BID + 1; n += 1) expect(bidBeats({ count: n, suit }, top)).toBe(false);
    }
  });

  it('できない宣言・番でない宣言は弾く', () => {
    let s = freshRound();
    s = placeBid(s, 0, { count: 13, suit: 'club' });
    expect(() => placeBid(s, 1, { count: 12, suit: 'spade' })).toThrow();
    expect(() => placeBid(s, 2, null)).toThrow();
  });

  it('4人パスでナポレオンが決まる', () => {
    let s = freshRound();
    s = placeBid(s, 0, null);
    s = placeBid(s, 1, { count: 13, suit: 'diamond' });
    s = placeBid(s, 2, null);
    s = placeBid(s, 3, { count: 14, suit: 'club' });
    s = placeBid(s, 4, null);
    // 席0はパス済みなので飛ばして席1
    expect(s.turn).toBe(1);
    s = placeBid(s, 1, null);
    expect(s.phase).toBe('calling');
    expect(s.napoleon).toBe(3);
    expect(s.turn).toBe(3);
    expect(s.high?.bid).toEqual({ count: 14, suit: 'club' });
  });

  it('5人パスで配り直し', () => {
    let s = freshRound();
    for (const p of [0, 1, 2, 3, 4]) s = placeBid(s, p, null);
    expect(s.phase).toBe('redeal');
    const again = redeal(s, seededRng(3));
    expect(again.phase).toBe('bidding');
    expect(again.dealer).toBe(s.dealer);
    expect(again.bids.every((b) => b === null)).toBe(true);
  });
});

describe('強さ', () => {
  const rules = DEFAULT_RULES;
  it('切り札♥：♠A ＞ ♥J ＞ ♦J ＞ ♥A ＞ ♥2 ＞ 台札♣A', () => {
    const order = [S(1), H(11), D(11), H(1), H(2), C(1)];
    for (let i = 0; i < order.length; i += 1) {
      for (let j = i + 1; j < order.length; j += 1) {
        // 台札は♣A（強いほうを後ろに出しても勝つ）
        const t: Play[] = [
          { player: 0, card: C(5) },
          { player: 1, card: order[j] },
          { player: 2, card: order[i] },
        ];
        expect(trickWinner(t, 'heart', rules, false), `${i} vs ${j}`).toBe(2);
      }
    }
  });

  it('切り札♠のとき裏ジャックは♣J（♦J・♥Jはただの札）', () => {
    const t = plays(D(5), D(11), C(11), S(13), H(11));
    expect(trickWinner(t, 'spade', rules, false)).toBe(2);
  });

  it('台札でも切り札でもないマークは勝てない', () => {
    expect(trickWinner(plays(C(3), D(1), H(1), C(4), D(13)), 'spade', rules, false)).toBe(3);
  });
});

describe('よろめき', () => {
  it('♠Aと♥Qが同じトリックなら♥Qの人が勝つ', () => {
    const t = plays(S(3), H(12), S(1), S(4), S(5));
    expect(trickWinner(t, 'diamond', DEFAULT_RULES, false)).toBe(1);
  });
  it('設定オフなら♠A', () => {
    const t = plays(S(3), H(12), S(1), S(4), S(5));
    expect(trickWinner(t, 'diamond', { ...DEFAULT_RULES, yoromeki: false }, false)).toBe(2);
  });
  it('♠Aが出ていなければ♥Qはただの札', () => {
    const t = plays(S(3), H(12), S(13), S(4), S(5));
    expect(trickWinner(t, 'diamond', DEFAULT_RULES, false)).toBe(2);
  });
});

describe('セイム2', () => {
  it('5枚とも♦（特殊札なし）で2が勝つ', () => {
    const t = plays(D(1), D(13), D(2), D(12), D(5));
    expect(trickWinner(t, 'spade', DEFAULT_RULES, false)).toBe(2);
  });
  it('最初のトリックでは適用しない', () => {
    const t = plays(D(1), D(13), D(2), D(12), D(5));
    expect(trickWinner(t, 'spade', DEFAULT_RULES, true)).toBe(0);
  });
  it('♦Jが裏ジャックとして混ざっていれば適用しない', () => {
    const t = plays(D(1), D(11), D(2), D(12), D(5));
    expect(trickWinner(t, 'heart', DEFAULT_RULES, false)).toBe(1);
  });
  it('切り札が台札でも、5枚とも切り札（特殊札なし）なら切り札の2が勝つ', () => {
    const t = plays(H(1), H(13), H(2), H(12), H(5));
    expect(trickWinner(t, 'heart', DEFAULT_RULES, false)).toBe(2);
  });
  it('設定オフなら適用しない', () => {
    const t = plays(D(1), D(13), D(2), D(12), D(5));
    expect(trickWinner(t, 'spade', { ...DEFAULT_RULES, same2: false }, false)).toBe(0);
  });
});

describe('出せる札', () => {
  function playing(hands: Card[][], trick: Play[], turn: number): GameState {
    const s = freshRound();
    return {
      ...s,
      phase: 'playing',
      hands,
      trick,
      turn,
      napoleon: 0,
      high: { player: 0, bid: { count: 13, suit: 'heart' } },
      tricksPlayed: 1,
    };
  }
  it('台札のマークを持っていれば、それ以外は出せない（♠Aも♠として扱う）', () => {
    const hand = [S(1), H(11), C(3), C(9)];
    const s = playing([[], hand, [], [], []], [{ player: 0, card: C(5) }], 1);
    expect(ids(legalCards(s, 1))).toEqual(ids(hand.slice(2)));
    // ♠が台札なら♠Aは出せる
    const s2 = playing([[], hand, [], [], []], [{ player: 0, card: S(5) }], 1);
    expect(legalCards(s2, 1).map((x) => x.id)).toEqual([hand[0].id]);
  });
  it('台札のマークが無ければ何でも出せる', () => {
    const hand = [S(1), H(11), C(3)];
    const s = playing([[], hand, [], [], []], [{ player: 0, card: D(5) }], 1);
    expect(legalCards(s, 1)).toHaveLength(3);
  });
  it('番でなければ空', () => {
    const s = playing([[C(2)], [C(3)], [], [], []], [], 0);
    expect(legalCards(s, 1)).toEqual([]);
  });
  it('「いま出すと勝つ札」は、出した時点で勝者になる札だけ', () => {
    const hand = [C(13), C(2), H(3)];
    const s = playing([[], [], hand, [], []], [{ player: 0, card: C(10) }, { player: 1, card: C(12) }], 2);
    expect(winningNow(s, 2).map((x) => x.id)).toEqual([hand[0].id]);
    const s2 = playing([[], [], [D(3), H(3), S(1)], [], []], [{ player: 0, card: C(10) }, { player: 1, card: C(12) }], 2);
    // ♣が無いので切り札♥3と♠Aが勝つ
    expect(winningNow(s2, 2).map((x) => x.suit).sort()).toEqual(['heart', 'spade']);
  });
});

describe('副官', () => {
  it('指定カードを持つ人が副官。伏せ札はナポレオンの手に入り12枚になる', () => {
    let s = bidTo(freshRound());
    // 席1は♠J〜♥7（fixedDeal）。♥3は席1が持つ
    s = callAdjutant(s, { suit: 'heart', rank: 3 });
    expect(s.phase).toBe('discard');
    expect(s.adjutant).toBe(1);
    expect(s.revealed).toBe(false);
    expect(s.hands[0]).toHaveLength(12);
    expect(s.kitty).toHaveLength(0);
    expect(s.received).toHaveLength(2);
  });

  it('指定カードが伏せ札にあれば単独', () => {
    const d = fixedDeal();
    let s = bidTo(freshRound(d));
    s = callAdjutant(s, d.kitty[0]);
    expect(s.adjutant).toBeNull();
  });

  it('自分の手札の札を指定したら単独', () => {
    const d = fixedDeal();
    let s = bidTo(freshRound(d));
    s = callAdjutant(s, d.hands[0][3]);
    expect(s.adjutant).toBeNull();
  });

  it('①指定 → ②伏せ札 → ③捨てる の順でしか進まない', () => {
    const d = fixedDeal();
    let s = bidTo(freshRound(d));
    // 指定の前は捨てられない（伏せ札を見てから指定はできない）
    expect(s.hands[0]).toHaveLength(10);
    expect(() => discardCards(s, s.hands[0].slice(0, 2))).toThrow();
    s = callAdjutant(s, { suit: 'heart', rank: 3 });
    expect(() => callAdjutant(s, { suit: 'spade', rank: 1 })).toThrow();
    expect(() => discardCards(s, s.hands[0].slice(0, 1))).toThrow();
    const drop = s.hands[0].slice(0, 2);
    s = discardCards(s, drop);
    expect(s.phase).toBe('playing');
    expect(s.hands[0]).toHaveLength(10);
    expect(ids(s.discards)).toEqual(ids(drop));
    expect(s.turn).toBe(0);
  });

  it('指定した札を捨ててもよい（単独のまま）', () => {
    const d = fixedDeal();
    let s = bidTo(freshRound(d));
    s = callAdjutant(s, d.kitty[0]);
    const k = s.hands[0].find((x) => x.id === d.kitty[0].id)!;
    s = discardCards(s, [k, s.hands[0].find((x) => x.id !== k.id)!]);
    expect(s.adjutant).toBeNull();
  });

  it('指定カードが出たトリックで判明する', () => {
    const d = fixedDeal();
    let s = bidTo(freshRound(d), 12, 'spade');
    // 席2（♥8〜♦4）の♥8を指定
    const target = d.hands[2][0];
    s = callAdjutant(s, target);
    expect(s.adjutant).toBe(2);
    s = discardCards(s, s.hands[0].slice(0, 2));
    let guard = 0;
    while (!s.revealed && guard < 60) {
      guard += 1;
      if (s.turn === -1) {
        s = collectTrick(s);
        continue;
      }
      const legal = legalCards(s, s.turn);
      const pick = legal.find((x) => x.id === target.id) ?? legal[0];
      s = playCard(s, s.turn, pick);
      if (pick.id === target.id) expect(s.revealed).toBe(true);
      else expect(s.revealed).toBe(false);
    }
    expect(s.revealed).toBe(true);
  });
});

describe('勝敗と得点', () => {
  it('宣言14でナポレオン軍の得点札14枚なら勝ち（+6／+3／各−3）', () => {
    const sc = scoreRound(14, 0, 1, true);
    expect(sc).toEqual([6, 3, -3, -3, -3]);
    expect(sum(sc)).toBe(0);
  });
  it('13枚なら負け（−6／−3／各+3）', () => {
    const sc = scoreRound(14, 0, 1, false);
    expect(sc).toEqual([-6, -3, 3, 3, 3]);
    expect(sum(sc)).toBe(0);
  });
  it('単独：宣言14で勝てば+12／各−3、負ければ−12／各+3（どちらも合計0）', () => {
    expect(scoreRound(14, 2, null, true)).toEqual([-3, -3, 12, -3, -3]);
    expect(scoreRound(14, 2, null, false)).toEqual([3, 3, -12, 3, 3]);
  });
  it('どの組み合わせでも5人の得点の合計が0', () => {
    for (let bid = MIN_BID; bid <= MAX_BID; bid += 1) {
      for (const adj of [null, 0, 1, 2, 3, 4]) {
        for (const won of [true, false]) {
          for (let nap = 0; nap < 5; nap += 1) {
            if (adj === nap) continue;
            expect(sum(scoreRound(bid, nap, adj, won))).toBe(0);
          }
        }
      }
    }
  });

  it('roundResult：ナポレオン＋副官の得点札が宣言以上で勝ち。ちょうど届かなければ負け', () => {
    const s = freshRound();
    const pts = (n: number) => Array.from({ length: n }, (_, i) => c('club', ([1, 10, 11, 12, 13] as Rank[])[i % 5]));
    const base: GameState = {
      ...s,
      napoleon: 0,
      adjutant: 1,
      high: { player: 0, bid: { count: 14, suit: 'heart' } },
    };
    const win = roundResult({ ...base, taken: [pts(9), pts(5), pts(3), pts(2), pts(1)] });
    expect(win.napoleonPoints).toBe(14);
    expect(win.won).toBe(true);
    expect(win.scores).toEqual([6, 3, -3, -3, -3]);
    const lose = roundResult({ ...base, taken: [pts(9), pts(4), pts(3), pts(2), pts(2)] });
    expect(lose.won).toBe(false);
    expect(lose.scores).toEqual([-6, -3, 3, 3, 3]);
  });

  it('得点札は10・J・Q・K・A（計20枚）', () => {
    const { hands, kitty } = deal(seededRng(9));
    expect(sum(pointCounts([...hands, kitty]))).toBe(20);
  });

  it('順位は点の多いほうが上で、同点は同順位', () => {
    expect(ranking([6, 3, -3, -3, -3])).toEqual([0, 1, 2, 2, 2]);
  });
});

describe('通しで1試合', () => {
  it('5回戦を最後まで進められ、累計の合計は0。取った札＋捨て札で52枚', () => {
    const rng = seededRng(42);
    let s = newMatch(DEFAULT_RULES, rng);
    let rounds = 0;
    let guard = 0;
    while (s.phase !== 'matchEnd' && guard < 5000) {
      guard += 1;
      if (s.phase === 'bidding') {
        // 手番の人は最初だけ 12♣ を宣言、あとは全員パス
        s = placeBid(s, s.turn, s.high ? null : { count: 12, suit: 'club' });
      } else if (s.phase === 'redeal') s = redeal(s, rng);
      else if (s.phase === 'calling') s = callAdjutant(s, { suit: 'spade', rank: 1 });
      else if (s.phase === 'discard') s = discardCards(s, s.hands[s.napoleon].slice(0, 2));
      else if (s.phase === 'playing') {
        s = s.turn === -1 ? collectTrick(s) : playCard(s, s.turn, legalCards(s, s.turn)[0]);
        if (s.phase === 'roundEnd' || s.phase === 'matchEnd') {
          rounds += 1;
          expect(s.taken.flat().length + s.discards.length).toBe(52);
          expect(sum(s.lastScores)).toBe(0);
        }
      } else if (s.phase === 'roundEnd') s = nextRound(s, rng);
    }
    expect(s.phase).toBe('matchEnd');
    expect(rounds).toBe(5);
    expect(sum(s.totals)).toBe(0);
  });
});

describe('副官の指定の候補', () => {
  it('手札にある札は候補に出ない（押すと知らせずに単独になるのを防ぐ）', () => {
    // 切り札♠で、手札に♠J（正J）と♠A（オールマイティ）・♠K がある
    const hand = [S(1), S(11), S(13), H(2), D(3), C(4), C(5), D(6), H(7), S(9)];
    const list = callSuggestions(hand, 'spade');
    expect(list).toHaveLength(CALL_SUGGESTIONS);
    for (const c of list) expect(hand.some((h) => h.suit === c.suit && h.rank === c.rank), `${c.suit}${c.rank}`).toBe(false);
    // 空いた分は次の候補（裏J＝♣J・♠Q・ほかのマークの A）で埋める
    expect(list[0]).toEqual({ suit: 'club', rank: 11 });
  });

  it('自分に無ければ ♠A・正J・切り札の A が先頭に並ぶ', () => {
    const list = callSuggestions([C(2), C(3)], 'heart');
    expect(list.slice(0, 3)).toEqual([
      { suit: 'spade', rank: 1 },
      { suit: 'heart', rank: 11 },
      { suit: 'heart', rank: 1 },
    ]);
    expect(new Set(list.map((c) => `${c.suit}${c.rank}`)).size).toBe(list.length);
  });
});

describe('強さの順の帯', () => {
  it('切り札が♠のとき、切り札の見本は♠K（♠Aはオールマイティなので2回出さない）', () => {
    const cards = strengthLadder('spade').flatMap((s) => (s.card ? [`${s.card.suit}${s.card.rank}`] : []));
    expect(new Set(cards).size).toBe(cards.length);
    expect(strengthLadder('spade')[3].card).toEqual({ suit: 'spade', rank: 13 });
    expect(strengthLadder('heart')[3].card).toEqual({ suit: 'heart', rank: 1 });
  });
});

describe('補助', () => {
  it('手札の得点札の枚数とマークごとの枚数を数える', () => {
    const sm = handSummary([S(1), S(10), H(2), D(13), C(4)]);
    expect(sm.points).toBe(3);
    expect(sm.bySuit).toEqual({ spade: 2, heart: 1, diamond: 1, club: 1 });
  });
});
