import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { seededRng } from '@/lib/cards';
import {
  activeSeats,
  allCards,
  canDeclare,
  cardStrength,
  chooseCpuCard,
  collectTrick,
  cpuStep,
  cpuView,
  drawCard,
  legalCards,
  makeDeck,
  mustDraw,
  mustPass,
  newGame,
  nextLeader,
  passTurn,
  PENALTY,
  playCard,
  TOTAL_CARDS,
  trickWinner,
  type GameState,
  type Level,
  type NormalCard,
  type PCard,
} from '@/lib/page-one';
import { games, publicGames, robotsFor } from '@/lib/registry';

/** 仕様: docs/features/game-page-one.md の「テスト」 */

let nextId = 1000;
const c = (suit: NormalCard['suit'], rank: number): PCard => ({
  id: nextId++,
  joker: false,
  suit,
  rank: rank as NormalCard['rank'],
});
const joker = (): PCard => ({ id: nextId++, joker: true });

/** 手札・山札などを直に指定した局面（4 人・親は 0） */
function state(partial: Partial<GameState> & { hands: PCard[][] }): GameState {
  const base = newGame({ players: partial.hands.length, handSize: 7, playToEnd: false }, 0, seededRng(1));
  return {
    ...base,
    stock: [],
    discard: [],
    seats: partial.hands.map((_, i) => i),
    turns: partial.hands.map(() => 0),
    ...partial,
  };
}

const ids = (cards: readonly PCard[]) => cards.map((x) => x.id).sort((a, b) => a - b);

describe('札', () => {
  it('52 枚＋ジョーカー 2 枚で 54 枚、id はすべて別', () => {
    const deck = makeDeck();
    expect(deck).toHaveLength(TOTAL_CARDS);
    expect(deck.filter((x) => x.joker)).toHaveLength(2);
    expect(new Set(deck.map((x) => x.id)).size).toBe(TOTAL_CARDS);
  });

  it('強さ：JOKER > A > K > Q > J > 10 > … > 2', () => {
    const order = [joker(), c('spade', 1), c('spade', 13), c('spade', 12), c('spade', 11), c('spade', 10), c('spade', 3), c('spade', 2)];
    for (let i = 1; i < order.length; i += 1) {
      expect(cardStrength(order[i - 1])).toBeGreaterThan(cardStrength(order[i]));
    }
  });

  it('ジョーカー 2 枚の巡は、先に出したほうが勝つ', () => {
    expect(
      trickWinner([
        { player: 2, card: c('heart', 5) },
        { player: 3, card: joker() },
        { player: 0, card: joker() },
        { player: 1, card: c('heart', 1) },
      ]),
    ).toBe(3);
  });

  it('いちばん強い札を出した人が巡の勝者', () => {
    expect(
      trickWinner([
        { player: 1, card: c('club', 9) },
        { player: 2, card: c('club', 1) },
        { player: 3, card: c('club', 13) },
      ]),
    ).toBe(2);
  });
});

describe('配る', () => {
  it('7 枚ずつ配り、残りが山札。札の総数は 54 枚', () => {
    const g = newGame({ players: 4, handSize: 7, playToEnd: false }, 0, seededRng(3));
    expect(g.hands.map((h) => h.length)).toEqual([7, 7, 7, 7]);
    expect(g.stock).toHaveLength(TOTAL_CARDS - 28);
    expect(new Set(allCards(g).map((x) => x.id)).size).toBe(TOTAL_CARDS);
    expect(g.turn).toBe(0);
  });

  it('5 枚・2 人も選べる。親を指定できる', () => {
    const g = newGame({ players: 2, handSize: 5, playToEnd: false }, 1, seededRng(3));
    expect(g.hands.map((h) => h.length)).toEqual([5, 5]);
    expect(g.turn).toBe(1);
    expect(g.leader).toBe(1);
  });
});

describe('出せる札', () => {
  it('親は何でも出せる', () => {
    const hand = [c('spade', 3), c('heart', 9), joker()];
    const g = state({ hands: [hand, [c('club', 2)], [c('club', 3)], [c('club', 4)]] });
    expect(ids(legalCards(g, 0))).toEqual(ids(hand));
  });

  it('場のマークと同じ札とジョーカーだけ', () => {
    const lead = c('heart', 5);
    const h1 = [c('heart', 2), c('spade', 1), joker(), c('heart', 13)];
    let g = state({ hands: [[lead, c('club', 9)], h1, [c('club', 3)], [c('club', 4)]] });
    g = playCard(g, 0, lead, true);
    expect(g.leadSuit).toBe('heart');
    expect(ids(legalCards(g, 1))).toEqual(ids([h1[0], h1[2], h1[3]]));
    expect(legalCards(g, 2)).toEqual([]); // 番でない人は空
  });

  it('親がジョーカーで始めた巡は次の人が何でも出せ、その札のマークが場のマークになる', () => {
    const j = joker();
    const any = [c('diamond', 4), c('spade', 9)];
    let g = state({ hands: [[j, c('club', 9)], any, [c('spade', 2), c('heart', 3)], [c('club', 4)]] });
    g = playCard(g, 0, j, true);
    expect(g.leadSuit).toBeNull();
    expect(ids(legalCards(g, 1))).toEqual(ids(any));
    g = playCard(g, 1, any[0]);
    expect(g.leadSuit).toBe('diamond');
    // 次の人は♦が無い（ジョーカーも無い）ので出せない
    expect(legalCards(g, 2)).toEqual([]);
  });

  it('親のジョーカーが一番強い（次の人の A より強い）', () => {
    const j = joker();
    const a = c('spade', 1);
    let g = state({ hands: [[j, c('club', 9)], [a, c('club', 2)]], stock: [c('club', 5)] });
    g = playCard(g, 0, j, true);
    g = playCard(g, 1, a);
    expect(g.phase).toBe('collect');
    expect(trickWinner(g.trick)).toBe(0);
  });
});

describe('引く・パス', () => {
  it('出せる札が来た時点で止まる（それ以上は引けない）', () => {
    const lead = c('heart', 5);
    const stock = [c('heart', 9), c('club', 2), c('spade', 3)]; // 末尾から引く：♠3 → ♣2 → ♥9
    let g = state({ hands: [[lead, c('club', 9)], [c('diamond', 4)]], stock });
    g = playCard(g, 0, lead, true);
    expect(mustDraw(g, 1)).toBe(true);
    g = drawCard(g, 1);
    expect(mustDraw(g, 1)).toBe(true);
    g = drawCard(g, 1);
    expect(mustDraw(g, 1)).toBe(true);
    g = drawCard(g, 1);
    expect(g.hands[1]).toHaveLength(4);
    expect(mustDraw(g, 1)).toBe(false);
    expect(() => drawCard(g, 1)).toThrow();
    expect(legalCards(g, 1).map((x) => x.id)).toEqual([stock[0].id]);
  });

  it('山札が尽きたら流した札で山札を作り直し、札の総数が保存される', () => {
    const lead = c('heart', 5);
    const discard = [c('spade', 2), c('heart', 9), c('club', 3), c('diamond', 8)];
    let g = state({ hands: [[lead, c('club', 9)], [c('diamond', 4)]], discard });
    const total = allCards(g).length;
    g = playCard(g, 0, lead, true);
    expect(g.stock).toHaveLength(0);
    g = drawCard(g, 1, seededRng(5));
    expect(g.last).toMatchObject({ kind: 'draw', reshuffled: true });
    expect(g.discard).toHaveLength(0);
    expect(g.stock).toHaveLength(discard.length - 1);
    while (mustDraw(g, 1)) g = drawCard(g, 1, seededRng(5));
    expect(allCards(g)).toHaveLength(total);
    expect(new Set(allCards(g).map((x) => x.id)).size).toBe(total);
    expect(legalCards(g, 1).length).toBeGreaterThan(0);
  });

  it('山札も流した札も空で出せる札が無ければパス。引くことはできない', () => {
    const lead = c('heart', 5);
    let g = state({ hands: [[lead, c('club', 9)], [c('diamond', 4)], [c('spade', 4)], [c('heart', 2), c('club', 3)]] });
    g = playCard(g, 0, lead, true);
    expect(mustDraw(g, 1)).toBe(false);
    expect(mustPass(g, 1)).toBe(true);
    expect(() => drawCard(g, 1)).toThrow();
    g = passTurn(g, 1);
    expect(g.turn).toBe(2);
    g = passTurn(g, 2);
    expect(g.turn).toBe(3);
    expect(() => passTurn(g, 3)).toThrow(); // 出せる札があればパスできない
  });

  it('全員パスなら、その巡の一番強い札（親）の人が次の親', () => {
    const lead = c('heart', 5);
    let g = state({ hands: [[lead, c('club', 9)], [c('diamond', 4)], [c('spade', 4)], [c('club', 3)]] });
    g = playCard(g, 0, lead, true);
    g = passTurn(g, 1);
    g = passTurn(g, 2);
    g = passTurn(g, 3);
    expect(g.phase).toBe('collect');
    g = collectTrick(g);
    expect(g.turn).toBe(0);
    expect(g.leader).toBe(0);
    expect(g.trick).toEqual([]);
    expect(g.discard.map((x) => x.id)).toEqual([lead.id]);
  });
});

describe('巡', () => {
  it('巡の勝者が次の親になり、場のマークは空に戻る', () => {
    const cards = [c('club', 5), c('club', 1), c('club', 9), c('club', 2)];
    let g = state({
      hands: cards.map((x, i) => [x, c('diamond', i + 3), c('diamond', i + 8)]),
    });
    for (let p = 0; p < 4; p += 1) g = playCard(g, p, cards[p]);
    expect(g.phase).toBe('collect');
    expect(g.turn).toBe(-1);
    g = collectTrick(g);
    expect(g.turn).toBe(1);
    expect(g.leadSuit).toBeNull();
    expect(g.phase).toBe('playing');
  });
});

describe('ページワン', () => {
  const setup = () => {
    const lead = c('heart', 5);
    const keep = c('spade', 9);
    const stock = Array.from({ length: 8 }, (_, i) => c('diamond', i + 2));
    const g = state({ hands: [[lead, keep], [c('heart', 2), c('club', 4), c('club', 5)]], stock });
    return { g, lead, stock };
  };

  it('宣言して出したら引かない', () => {
    const { g, lead } = setup();
    const next = playCard(g, 0, lead, true);
    expect(next.hands[0]).toHaveLength(1);
    expect(next.last).toMatchObject({ kind: 'play', declared: true });
  });

  it(`宣言なしで残り 1 枚になったら ${PENALTY} 枚引く`, () => {
    const { g, lead } = setup();
    const next = playCard(g, 0, lead, false);
    expect(next.hands[0]).toHaveLength(1 + PENALTY);
    expect(next.stock).toHaveLength(8 - PENALTY);
    expect(next.last).toMatchObject({ kind: 'forgot', player: 0, drawn: PENALTY });
  });

  it('山札が足りなければ、ある分だけ引く（流した札も使い、それも尽きたらそこまで）', () => {
    const lead = c('heart', 5);
    const g = state({
      hands: [[lead, c('spade', 9)], [c('heart', 2), c('club', 4)]],
      stock: [c('diamond', 2)],
      discard: [c('diamond', 3)],
    });
    const next = playCard(g, 0, lead, false, seededRng(4));
    expect(next.hands[0]).toHaveLength(3);
    expect(next.stock).toHaveLength(0);
    expect(next.discard).toHaveLength(0);
    expect(next.last).toMatchObject({ kind: 'forgot', drawn: 2 });
  });

  it('宣言ボタンは残り 2 枚かつ出せる札がある番だけ', () => {
    const { g } = setup();
    expect(canDeclare(g, 0)).toBe(true);
    expect(canDeclare(g, 1)).toBe(false); // 番でない（3 枚でもある）
    // 3 枚の番
    const three = state({ hands: [[c('heart', 3), c('heart', 4), c('heart', 5)], [c('club', 2)]] });
    expect(canDeclare(three, 0)).toBe(false);
    // 1 枚の番
    const one = state({ hands: [[c('heart', 3)], [c('club', 2)]] });
    expect(canDeclare(one, 0)).toBe(false);
    // 2 枚だが出せる札が無い番（引く場面）
    const lead = c('heart', 6);
    let noPlay = state({ hands: [[lead, c('club', 8)], [c('spade', 2), c('club', 4)]], stock: [c('club', 9)] });
    noPlay = playCard(noPlay, 0, lead, true);
    expect(noPlay.turn).toBe(1);
    expect(mustDraw(noPlay, 1)).toBe(true);
    expect(canDeclare(noPlay, 1)).toBe(false);
  });

  it('3 枚以上から出すときは宣言しなくても引かない', () => {
    const lead = c('heart', 5);
    const g = state({ hands: [[lead, c('spade', 9), c('spade', 3)], [c('heart', 2)]], stock: [c('club', 2)] });
    const next = playCard(g, 0, lead, false);
    expect(next.hands[0]).toHaveLength(2);
    expect(next.stock).toHaveLength(1);
  });
});

describe('終局', () => {
  it('手札 0 で上がり。既定は 1 位が決まったら終わり', () => {
    const last = c('heart', 5);
    const g = state({ hands: [[last], [c('heart', 2)], [c('club', 3)]] });
    const next = playCard(g, 0, last);
    expect(next.phase).toBe('over');
    expect(next.finished[0]).toBe(0);
    expect(next.finished).toHaveLength(3);
    expect(nextLeader(next)).toBe(1);
  });

  it('1 位で終わるとき、2 位以下は残り枚数の少ない順（同数は 1 位の次の席から）で、席の順ではない', () => {
    const last = c('heart', 5);
    // 席 3 が上がる。あなた（席 0）は 4 枚、席 1 は 3 枚、席 2 は 11 枚 → 1 位 3・2 位 1・3 位 0・4 位 2
    const g = state({
      hands: [
        Array.from({ length: 4 }, (_, i) => c('club', i + 2)),
        Array.from({ length: 3 }, (_, i) => c('spade', i + 2)),
        Array.from({ length: 11 }, (_, i) => c('diamond', i + 2)),
        [last],
      ],
      turn: 3,
      leader: 3,
    });
    const next = playCard(g, 3, last);
    expect(next.phase).toBe('over');
    expect(next.finished).toEqual([3, 1, 0, 2]);

    // 同じ枚数なら、1 位（席 1）の次の席から順：席 2 → 席 3 → 席 0
    const tie = state({
      hands: [[c('club', 2), c('club', 3)], [last], [c('spade', 2), c('spade', 3)], [c('diamond', 2), c('diamond', 3)]],
      turn: 1,
      leader: 1,
    });
    expect(playCard(tie, 1, last).finished).toEqual([1, 2, 3, 0]);
  });

  it('「順位を最後まで」では最後の 1 人まで続く。上がった人は番を飛ばされる', () => {
    const last = c('heart', 5);
    let g = state({
      hands: [[last], [c('heart', 2), c('club', 7)], [c('heart', 3), c('club', 8)]],
      options: { players: 3, handSize: 7, playToEnd: true },
    });
    g = playCard(g, 0, last);
    expect(g.phase).toBe('playing');
    expect(g.finished).toEqual([0]);
    expect(activeSeats(g)).toEqual([1, 2]);
    g = playCard(g, 1, g.hands[1][0], true);
    g = playCard(g, 2, g.hands[2][0], true);
    expect(g.phase).toBe('collect');
    g = collectTrick(g);
    // ♥5 の 0 が勝ったが上がっているので、次の 1 が親
    expect(g.turn).toBe(1);
    g = playCard(g, 1, g.hands[1][0]);
    expect(g.phase).toBe('over');
    expect(g.finished).toEqual([0, 1, 2]);
  });
});

describe('CPU', () => {
  it('CPU の関数に渡す状態に、他人の手札が入っていない', () => {
    const g = newGame({ players: 4, handSize: 7, playToEnd: false }, 0, seededRng(11));
    const view = cpuView(g, 2);
    const own = new Set(g.hands[2].map((x) => x.id));
    const others = new Set(g.hands.filter((_, i) => i !== 2).flat().map((x) => x.id));
    const json = JSON.stringify(view);
    const found = [...json.matchAll(/"id":(\d+)/g)].map((m) => Number(m[1]));
    for (const id of found) {
      expect(others.has(id), `他人の札 ${id} が見えている`).toBe(false);
    }
    expect(view.hand.every((x) => own.has(x.id))).toBe(true);
    expect(view.handCounts).toEqual([7, 7, 7, 7]);
  });

  it('chooseCpuCard は他人の手札を変えても同じ札を選ぶ', () => {
    const g = newGame({ players: 4, handSize: 7, playToEnd: false }, 1, seededRng(12));
    const swapped: GameState = { ...g, hands: g.hands.map((h, i) => (i === 1 ? h : [...h].reverse())) };
    for (const level of ['easy', 'normal', 'strong'] as Level[]) {
      expect(chooseCpuCard(cpuView(g, 1), level, seededRng(1)).id).toBe(
        chooseCpuCard(cpuView(swapped, 1), level, seededRng(1)).id,
      );
    }
  });

  it('ふつう：勝てるなら一番弱い勝てる札、勝てないなら一番弱い札（ジョーカーは温存）', () => {
    const lead = c('club', 9);
    const h1 = [c('club', 3), c('club', 10), c('club', 1), joker()];
    let g = state({ hands: [[lead, c('heart', 2)], h1] });
    g = playCard(g, 0, lead, true);
    expect(chooseCpuCard(cpuView(g, 1), 'normal').id).toBe(h1[1].id);
    const h2 = [c('club', 3), c('club', 5), joker()];
    let g2 = state({ hands: [[lead, c('heart', 2)], h2] });
    g2 = playCard(g2, 0, lead, true);
    expect(chooseCpuCard(cpuView(g2, 1), 'normal').id).toBe(h2[0].id);
  });

  it('つよい：親なら一番多く持つマークの弱い札。他の人が残り 1 枚ならジョーカーで勝ちに行く', () => {
    const h = [c('spade', 13), c('heart', 4), c('heart', 9), c('heart', 12), c('club', 2)];
    const g = state({ hands: [[c('diamond', 2)], h], turn: 1, leader: 1 });
    expect(chooseCpuCard(cpuView(g, 1), 'strong').id).toBe(h[1].id);
    expect(chooseCpuCard(cpuView(g, 1), 'normal').id).toBe(h[4].id);

    const lead = c('club', 9);
    const j = joker();
    const h2 = [c('club', 3), j, c('heart', 4), c('heart', 5)];
    let g2 = state({ hands: [[lead, c('heart', 2)], h2, [c('spade', 2)]] });
    g2 = playCard(g2, 0, lead, true);
    // 0 は残り 1 枚
    expect(chooseCpuCard(cpuView(g2, 1), 'strong').id).toBe(j.id);
    expect(chooseCpuCard(cpuView(g2, 1), 'normal').id).toBe(h2[0].id);
  });

  it('CPU は出せる札の中からしか選ばない', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      let g = newGame({ players: 4, handSize: 7, playToEnd: false }, seed % 4, seededRng(seed));
      g = playCard(g, g.turn, g.hands[g.turn][0], false, seededRng(seed));
      const p = g.turn;
      if (legalCards(g, p).length === 0) continue;
      for (const level of ['easy', 'normal', 'strong'] as Level[]) {
        const card = chooseCpuCard(cpuView(g, p), level, seededRng(seed));
        expect(legalCards(g, p).some((x) => x.id === card.id)).toBe(true);
      }
    }
  });
});

describe('自動で 1,000 局', () => {
  /** 1 局を最後まで回す。終わらなければ例外 */
  function playOut(seed: number, opts: { players: number; handSize: 5 | 7; playToEnd: boolean }, level: Level) {
    const rng = seededRng(seed);
    let g = newGame(opts, seed % opts.players, rng);
    let stuck = false;
    for (let step = 0; step < 20000; step += 1) {
      expect(allCards(g)).toHaveLength(TOTAL_CARDS);
      if (g.phase === 'over') return { g, stuck };
      if (g.phase === 'collect') {
        g = collectTrick(g);
        continue;
      }
      if (mustPass(g, g.turn)) stuck = true;
      g = cpuStep(g, level, rng);
    }
    throw new Error(`seed ${seed} が終わらない`);
  }

  it('無限ループにならず必ず終わり、札の総数は常に 54 枚', () => {
    const levels: Level[] = ['easy', 'normal', 'strong'];
    let stuckGames = 0;
    for (let seed = 1; seed <= 1000; seed += 1) {
      const players = 2 + (seed % 3);
      const opts = { players, handSize: (seed % 2 ? 7 : 5) as 5 | 7, playToEnd: seed % 5 === 0 };
      const { g, stuck } = playOut(seed, opts, levels[seed % 3]);
      expect(g.finished).toHaveLength(players);
      expect(new Set(g.finished).size).toBe(players);
      expect(g.hands[g.finished[0]]).toHaveLength(0);
      if (stuck) stuckGames += 1;
    }
    // 山札と流した札が空になる局面（詰み・パス）を含む局が入っていること
    expect(stuckGames).toBeGreaterThan(0);
    // 1,000 局を回すので既定の 5 秒では足りない（main の CI で 4,986ms と境目にあり、
    // テストファイルが 1 本増えただけで 5,558ms になって落ちた。ほかの重いシミュレーションと同じく明示する）
  }, 60_000);
});

describe('公開の段階', () => {
  const page = readFileSync(fileURLToPath(new URL('../app/page-one/page.tsx', import.meta.url)), 'utf8');

  it('ページに robots: robotsFor("page-one") がある', () => {
    expect(page).toContain("robots: robotsFor('page-one')");
  });

  it('公開前は noindex で、一覧（publicGames）に出ない', () => {
    const entry = games.find((g) => g.slug === 'page-one');
    expect(entry).toBeDefined();
    if (entry!.stage !== 'public') {
      expect(robotsFor('page-one')).toEqual({ index: false, follow: false });
      expect(publicGames.some((g) => g.slug === 'page-one')).toBe(false);
    }
  });
});
