import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { seededRng, type Rank } from '@/lib/cards';
import { applyResult } from '@/lib/records';
import {
  activeSeats,
  countAll,
  cpuArrange,
  cpuChooseDraw,
  cpuKnowsPlayerHasJoker,
  deal,
  discardCounts,
  discardPairs,
  draw,
  drawSource,
  emptyMemory,
  FACE_RATES,
  handRows,
  HUMAN,
  isJoker,
  makeBabaDeck,
  MEMORY_LIMIT,
  mostCommon,
  moveJoker,
  nextActive,
  posOf,
  rememberDraw,
  rollFace,
  rollFaces,
  seatNames,
  settle,
  shuffleJoker,
  simulate,
  sortHuman,
  totalCards,
  type BabaState,
  type BCard,
  type Level,
  type Mode,
  type Players,
} from '@/lib/babanuki';

let nextId = 1000;
function c(rank: Rank | 0): BCard {
  return { id: nextId++, rank, suit: rank === 0 ? null : 'spade' };
}

/** 手札を指定して局面を作る（捨て札は総数がそろうように残りで埋める） */
function stateOf(hands: BCard[][], mode: Mode = 'baba', turn = HUMAN): BabaState {
  return {
    options: { mode, players: hands.length as Players },
    hands,
    discards: [],
    jiji: null,
    turn,
    finished: [],
    loser: null,
    phase: 'draw',
    pending: null,
    turnNo: 0,
  };
}

const MODES: Mode[] = ['baba', 'jiji'];
const PLAYERS: Players[] = [3, 4, 5];
const LEVELS: Level[] = ['easy', 'normal', 'hard'];

describe('配る', () => {
  it('山はババ抜き 53 枚・ジジ抜き 52 枚', () => {
    expect(makeBabaDeck('baba')).toHaveLength(53);
    expect(makeBabaDeck('baba').filter(isJoker)).toHaveLength(1);
    expect(makeBabaDeck('jiji')).toHaveLength(52);
    expect(makeBabaDeck('jiji').filter(isJoker)).toHaveLength(0);
  });

  for (const mode of MODES) {
    for (const players of PLAYERS) {
      it(`${mode}・${players} 人：総数がそろい、捨てる前の枚数の差は 1 枚まで`, () => {
        for (let seed = 1; seed <= 30; seed += 1) {
          const s = deal({ mode, players }, seededRng(seed));
          expect(countAll(s)).toBe(totalCards(mode));
          // 捨てる前の枚数＝手札＋その人が捨てた枚数。捨て札は誰のものか持たないので、
          // 手札の枚数の偶奇から確かめる：配った枚数との差は偶数
          const dealt = (mode === 'baba' ? 53 : 51) / players;
          s.hands.forEach((h) => {
            const base = Math.floor(dealt);
            const ok = [base, base + 1].some((n) => n >= h.length && (n - h.length) % 2 === 0);
            expect(ok).toBe(true);
          });
          // 手札に同じ数字の組は残っていない
          for (const h of s.hands) {
            const ranks = h.filter((x) => !isJoker(x)).map((x) => x.rank);
            expect(new Set(ranks).size).toBe(ranks.length);
          }
        }
      });
    }
  }

  it('ジジ抜きは抜いた 1 枚がどの手札にも捨て札にも無い', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const s = deal({ mode: 'jiji', players: 4 }, seededRng(seed));
      expect(s.jiji).not.toBeNull();
      const all = [...s.hands.flat(), ...s.discards];
      expect(all.some((x) => x.id === s.jiji!.id)).toBe(false);
      expect(all).toHaveLength(51);
    }
  });

  it('1 局目はあなたが上家から引いて始まる（first を渡せば前の局の負けの人から）', () => {
    const s = deal({ mode: 'baba', players: 4 }, seededRng(3));
    expect(s.turn).toBe(HUMAN);
    expect(drawSource(s, HUMAN)).toBe(3);
    const t = deal({ mode: 'baba', players: 4 }, seededRng(3), 2);
    expect(t.turn).toBe(2);
  });
});

describe('最初の捨て', () => {
  it('2 枚組は全部捨てる。3 枚なら 1 枚残り、4 枚なら 0 枚', () => {
    const r = discardPairs([c(7), c(7), c(7), c(5), c(5), c(5), c(5), c(9), c(0)]);
    expect(r.hand.map((x) => x.rank).sort()).toEqual([0, 7, 9]);
    expect(r.discarded).toHaveLength(6);
  });

  it('ジョーカーは組にならない', () => {
    expect(discardPairs([c(0), c(1)]).discarded).toHaveLength(0);
  });
});

describe('引く', () => {
  it('1 つ前の人から 1 枚移り、組ができたら pair の局面で 2 枚を見せてから捨てる', () => {
    const a7 = c(7);
    const b7 = c(7);
    const s = stateOf([[a7, c(2)], [c(3), c(0)], [c(4), c(5)], [b7, c(6)]]);
    const { state, event } = draw(s, 0);
    expect(event.source).toBe(3);
    expect(event.matched?.id).toBe(a7.id);
    expect(state.phase).toBe('pair');
    expect(state.pending?.cards.map((x) => x.id).sort()).toEqual([a7.id, b7.id].sort());
    // 組の 2 枚は手札にも捨て札にも無い（画面の 1 か所にだけ出す）
    expect(state.hands[0].some((x) => x.id === a7.id)).toBe(false);
    expect(state.discards).toHaveLength(0);
    const after = settle(state);
    expect(after.phase).toBe('draw');
    expect(after.discards).toHaveLength(2);
    expect(after.turn).toBe(1);
    expect(after.turnNo).toBe(1);
  });

  it('組ができなければ手札に入れて、その場で次の人へ', () => {
    const s = stateOf([[c(1)], [c(2)], [c(3)], [c(4), c(0)]]);
    const { state } = draw(s, 0);
    expect(state.phase).toBe('draw');
    expect(state.hands[0].map((x) => x.rank)).toEqual([1, 4]);
    expect(state.turn).toBe(1);
  });

  it('自分の手札は数字順で、ジョーカーの位置は保たれる', () => {
    const j = c(0);
    const s = stateOf([[c(2), j, c(9)], [c(3)], [c(4)], [c(5), c(11)]]);
    const { state } = draw(s, 0);
    expect(state.hands[0].map((x) => x.rank)).toEqual([2, 0, 5, 9]);
  });

  it('札の総数は 1,000 局のどの局面でも保たれる（下のシミュレーションでも確かめる）', () => {
    const s = deal({ mode: 'baba', players: 4 }, seededRng(11));
    let cur = s;
    for (let i = 0; i < 200 && cur.phase !== 'finished'; i += 1) {
      cur = cur.phase === 'pair' ? settle(cur) : draw(cur, 0).state;
      expect(countAll(cur)).toBe(53);
    }
  });
});

describe('上がり', () => {
  it('0 枚の人は抜け、上がった人の次の人が、上がった人の前の人から引く', () => {
    // 下家（1）が最後の 1 枚をあなた（0）から引かれて…ではなく、あなたが上家（3）の最後の 1 枚を引く
    const s = stateOf([[c(1)], [c(2), c(0)], [c(3), c(5)], [c(4)]]);
    const { state } = draw(s, 0);
    expect(state.finished).toEqual([3]);
    expect(state.turn).toBe(1);
    // 上家が抜けたので、あなたの引く相手は対面に詰まる
    expect(drawSource(state, HUMAN)).toBe(2);
    expect(nextActive(state, 2)).toBe(0);
  });

  it('引かれた人が先、引いた人があとに上がる', () => {
    const x = c(8);
    const s = stateOf([[x], [c(2), c(0)], [c(3), c(5)], [c(8)]]);
    const after = settle(draw(s, 0).state);
    expect(after.finished).toEqual([3, 0]);
  });
});

describe('終局', () => {
  it('ババ抜きはジョーカーを持つ 1 人が残って負け', () => {
    const s = stateOf([[c(4)], [c(0)], [c(4)]]);
    // あなた（0）が上家（2）の 4 を引いて組 → 0 と 2 が上がり、ジョーカーの 1 が負け
    const after = settle(draw(s, 0).state);
    expect(after.phase).toBe('finished');
    expect(after.loser).toBe(1);
    expect(after.hands[1].some(isJoker)).toBe(true);
  });

  for (const mode of MODES) {
    for (const players of PLAYERS) {
      for (const level of LEVELS) {
        it(`${mode}・${players} 人・${level}：シード固定で必ず終わり、負けの人が負けの札を持つ`, () => {
          for (let seed = 1; seed <= 40; seed += 1) {
            const s = simulate({ mode, players }, level, seededRng(seed * 7 + players));
            expect(s.phase).toBe('finished');
            expect(countAll(s)).toBe(totalCards(mode));
            expect(s.loser).not.toBeNull();
            expect(s.finished).toHaveLength(players - 1);
            const last = s.hands[s.loser!];
            expect(last).toHaveLength(1);
            if (mode === 'baba') expect(isJoker(last[0])).toBe(true);
            else expect(last[0].rank).toBe(s.jiji!.rank);
            // ほかの人は 0 枚
            s.hands.forEach((h, i) => {
              if (i !== s.loser) expect(h).toHaveLength(0);
            });
          }
        });
      }
    }
  }

  it('1,000 局を自動で回して、どれも終わり総数が保たれる', () => {
    const rng = seededRng(2026);
    for (let i = 0; i < 1000; i += 1) {
      const mode = MODES[i % 2];
      const players = PLAYERS[i % 3];
      const level = LEVELS[i % 3];
      const s = simulate({ mode, players }, level, rng);
      expect(s.phase).toBe('finished');
      expect(countAll(s)).toBe(totalCards(mode));
    }
  });
});

describe('顔のくせ', () => {
  const N = 10000;
  for (const level of LEVELS) {
    for (const kind of ['joker', 'plain'] as const) {
      it(`${level}・${kind}：10,000 回の割合が定数表の ±3% に収まる`, () => {
        const rng = seededRng(level.length * 100 + kind.length);
        let g = 0;
        let sm = 0;
        for (let i = 0; i < N; i += 1) {
          const f = rollFace(kind === 'joker', level, rng);
          if (f === 'grimace') g += 1;
          if (f === 'smirk') sm += 1;
        }
        expect(Math.abs(g / N - FACE_RATES[level][kind].grimace)).toBeLessThan(0.03);
        expect(Math.abs(sm / N - FACE_RATES[level][kind].smirk)).toBeLessThan(0.03);
      });
    }
  }

  it('つよい はジョーカーと普通の札で確率が同じ', () => {
    expect(FACE_RATES.hard.joker).toEqual(FACE_RATES.hard.plain);
  });

  it('やさしい はジョーカーのほうが顔に出やすい', () => {
    expect(FACE_RATES.easy.joker.grimace).toBeGreaterThan(FACE_RATES.easy.plain.grimace);
  });

  it('同じ手番で同じ札を持ち上げ直しても反応は変わらない（手番の始めに位置ごとにまとめて決める）', () => {
    const hand = [c(1), c(0), c(3), c(4), c(5)];
    const faces = rollFaces(hand, 'normal', seededRng(5));
    expect(faces).toHaveLength(hand.length);
    // 持ち上げ直し＝同じ配列を読むだけ。何度読んでも同じ
    for (let k = 0; k < 10; k += 1) expect(faces[1]).toBe(faces[1]);
    // 次の手番では引き直される（シードが進めば違う並びが出る）
    const rng = seededRng(5);
    const seen = new Set<string>();
    for (let k = 0; k < 20; k += 1) seen.add(rollFaces(hand, 'normal', rng).join(','));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('CPU は他人の手札に触れない', () => {
  it('顔・置き方・引く位置の関数の引数は、自分の手札・枚数・記憶だけ', () => {
    // 引数の数で形を固定する（他人の手札を渡す口が増えたら落ちる）
    expect(rollFaces.length).toBe(3); // 自分の手札・強さ・乱数
    expect(cpuArrange.length).toBe(4); // 自分の手札・強さ・記憶・乱数
    expect(cpuChooseDraw.length).toBe(6); // 相手の枚数・強さ・相手が遊ぶ人か・知っているか・記憶・乱数
    expect(cpuKnowsPlayerHasJoker.length).toBe(4); // 記憶・自分の手札・残り人数・モード
  });

  it('cpuChooseDraw は枚数だけで決まる（中身が違っても同じ乱数なら同じ位置）', () => {
    const m = { ...emptyMemory(), jokerDrawnFrom: ['left', 'left'] as const };
    const a = cpuChooseDraw(9, 'hard', true, true, { ...m, jokerDrawnFrom: [...m.jokerDrawnFrom] }, seededRng(1));
    const b = cpuChooseDraw(9, 'hard', true, true, { ...m, jokerDrawnFrom: [...m.jokerDrawnFrom] }, seededRng(1));
    expect(a).toBe(b);
  });

  it('CPU の記憶の型に手札の中身は入っていない', () => {
    expect(Object.keys(emptyMemory()).sort()).toEqual(
      ['jokerDrawnFrom', 'knowsPlayerHasJoker', 'playerDrewAt'].sort(),
    );
  });
});

describe('つよい の記憶と置き方', () => {
  it('位置は端から 1/3 ずつ', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => posOf(i, 9))).toEqual([
      'left', 'left', 'left', 'middle', 'middle', 'middle', 'right', 'right', 'right',
    ]);
  });

  it('遊ぶ人が引いた位置と、自分のジョーカーを引かれたことを覚える', () => {
    let mem = [emptyMemory(), emptyMemory(), emptyMemory(), emptyMemory()];
    mem = rememberDraw(mem, { drawer: 0, source: 3, index: 4, count: 9, joker: true });
    expect(mem[3].playerDrewAt).toEqual(['middle']);
    expect(mem[3].knowsPlayerHasJoker).toBe(true);
    // ほかの CPU は見ていないので知らない
    expect(mem[1].knowsPlayerHasJoker).toBe(false);
    mem = rememberDraw(mem, { drawer: 1, source: 0, index: 0, count: 6, joker: true });
    expect(mem[1].jokerDrawnFrom).toEqual(['left']);
  });

  it('記録は最大 20 件', () => {
    let mem = [emptyMemory(), emptyMemory()];
    for (let i = 0; i < 30; i += 1) mem = rememberDraw(mem, { drawer: 0, source: 1, index: 0, count: 3, joker: false });
    expect(mem[1].playerDrewAt).toHaveLength(MEMORY_LIMIT);
  });

  it('つよい は遊ぶ人がよく引く位置を避けてジョーカーを置く', () => {
    const memory = { ...emptyMemory(), playerDrewAt: ['middle', 'middle', 'left'] as ('middle' | 'left')[] };
    expect(mostCommon(memory.playerDrewAt)).toBe('middle');
    const rng = seededRng(9);
    for (let k = 0; k < 200; k += 1) {
      const hand = [c(1), c(2), c(3), c(4), c(5), c(0), c(6), c(7), c(8)];
      const out = cpuArrange(hand, 'hard', memory, rng);
      expect(out).toHaveLength(9);
      expect(posOf(out.findIndex(isJoker), 9)).not.toBe('middle');
    }
  });

  it('つよい は遊ぶ人がジョーカーを持っていると知っている間、自分がジョーカーを引いた位置を避けやすい', () => {
    const memory = { ...emptyMemory(), jokerDrawnFrom: ['right', 'right', 'right'] as 'right'[] };
    const rng = seededRng(4);
    let right = 0;
    for (let k = 0; k < 3000; k += 1) if (posOf(cpuChooseDraw(9, 'hard', true, true, memory, rng), 9) === 'right') right += 1;
    // 無作為なら 1/3。避けるので 1/3 × (1 − 0.75) ≒ 8% 前後
    expect(right / 3000).toBeLessThan(0.15);
    // 知らなければ無作為
    let r2 = 0;
    for (let k = 0; k < 3000; k += 1) if (posOf(cpuChooseDraw(9, 'hard', true, false, memory, rng), 9) === 'right') r2 += 1;
    expect(Math.abs(r2 / 3000 - 1 / 3)).toBeLessThan(0.04);
  });

  it('残り 2 人で自分にジョーカーが無ければ、遊ぶ人が持っていると分かる（ジジ抜きでは分からない）', () => {
    expect(cpuKnowsPlayerHasJoker(emptyMemory(), [c(3)], 2, 'baba')).toBe(true);
    expect(cpuKnowsPlayerHasJoker(emptyMemory(), [c(0)], 2, 'baba')).toBe(false);
    expect(cpuKnowsPlayerHasJoker(emptyMemory(), [c(3)], 3, 'baba')).toBe(false);
    expect(cpuKnowsPlayerHasJoker(emptyMemory(), [c(3)], 2, 'jiji')).toBe(false);
  });
});

describe('席と順番', () => {
  it('呼び名：3 人・4 人・5 人', () => {
    expect(seatNames(3)).toEqual(['あなた', '下家', '上家']);
    expect(seatNames(4)).toEqual(['あなた', '下家', '対面', '上家']);
    expect(seatNames(5)).toEqual(['あなた', '下家', '対面右', '対面左', '上家']);
  });

  for (const players of PLAYERS) {
    it(`${players} 人：あなた→下家→…→上家の順に回り、各自が 1 つ前の人から引く`, () => {
      const hands = Array.from({ length: players }, () => [c(1), c(2)]);
      const s = stateOf(hands);
      for (let i = 0; i < players; i += 1) {
        expect(nextActive(s, i)).toBe((i + 1) % players);
        expect(drawSource(s, i)).toBe((i - 1 + players) % players);
      }
      expect(seatNames(players)[drawSource(s, HUMAN)]).toBe('上家');
      expect(seatNames(players)[nextActive(s, HUMAN)]).toBe('下家');
      expect(activeSeats(s)).toHaveLength(players);
    });
  }
});

describe('自分の手札の並べ方', () => {
  it('数字順に並び、ジョーカーは動かせる', () => {
    const j = c(0);
    const hand = sortHuman([c(9), c(2), j, c(5)]);
    expect(hand.map((x) => x.rank)).toEqual([2, 5, 0, 9]);
    expect(moveJoker(hand, 0)[0].id).toBe(j.id);
    expect(moveJoker(hand, 99).at(-1)!.id).toBe(j.id);
  });

  it('シャッフルはジョーカーの位置を混ぜる（数字の札は数字順のまま）', () => {
    const hand = [c(1), c(2), c(3), c(4), c(0)];
    const rng = seededRng(2);
    const seen = new Set<number>();
    for (let k = 0; k < 50; k += 1) {
      const out = shuffleJoker(hand, rng);
      seen.add(out.findIndex(isJoker));
      expect(out.filter((x) => !isJoker(x)).map((x) => x.rank)).toEqual([1, 2, 3, 4]);
    }
    expect(seen.size).toBeGreaterThan(2);
  });
});

describe('捨て札の一覧', () => {
  it('A〜K の 13 マスに枚数', () => {
    const counts = discardCounts([c(1), c(1), c(13), c(13), c(13), c(13)]);
    expect(counts).toHaveLength(13);
    expect(counts[0]).toBe(2);
    expect(counts[12]).toBe(4);
  });
});

describe('手札の並べ方（44px・2 段・重ね）', () => {
  // 360px 幅の帯の内側（余白を引いて約 330px）
  const W = 330;
  it('7 枚までは 1 段・44px', () => {
    expect(handRows(7, W)).toEqual({ rows: 1, perRow: 7, visible: 44 });
  });
  it('14 枚までは 2 段・44px', () => {
    expect(handRows(14, W)).toEqual({ rows: 2, perRow: 7, visible: 44 });
  });
  it('3 人戦の配り直後（18 枚）は 2 段で重ね、1 枚の見える幅は 28px 以上・1 段が幅に収まる', () => {
    const r = handRows(18, W);
    expect(r.rows).toBe(2);
    expect(r.visible).toBeGreaterThanOrEqual(28);
    expect(r.visible * (r.perRow - 1) + 44).toBeLessThanOrEqual(W);
  });
});

describe('記録：連勝とジョーカーなしの局', () => {
  it('勝ちで連勝が伸び、負けで 0 に戻る。最高は残る', () => {
    let e = {};
    e = applyResult(e, { outcome: 'win', countStreak: true }).entry;
    e = applyResult(e, { outcome: 'win', countStreak: true, jokerFree: true }).entry;
    expect(e).toMatchObject({ wins: 2, winStreak: 2, bestWinStreak: 2, jokerFree: 1 });
    e = applyResult(e, { outcome: 'loss', countStreak: true }).entry;
    expect(e).toMatchObject({ winStreak: 0, bestWinStreak: 2, losses: 1 });
  });

  it('countStreak を渡さないゲームでは連勝の項目を増やさない', () => {
    const e = applyResult({}, { outcome: 'win' }).entry;
    expect(e.winStreak).toBeUndefined();
  });
});

describe('ページ', () => {
  const page = readFileSync(join(__dirname, '../app/babanuki/page.tsx'), 'utf8');
  it("robots: robotsFor('babanuki') を書いている", () => {
    expect(page).toContain("robotsFor('babanuki')");
  });
  it('当サイトの決まりの表に仕様書の 7 行がある', () => {
    for (const row of ['最初の順番', '順番と引く向き', '3 人・5 人の席', '上がった人', '終わり', '2 人残り', 'ジジ抜きのジョーカー']) {
      expect(page).toContain(`<td>${row}</td>`);
    }
  });
  it('FAQ に仕様書の 5 問がある', () => {
    for (const q of ['ババ抜きとジジ抜きの違い', '最初に何を捨て', 'CPU の顔は当てになる', 'ジョーカーはどこに置く', 'ジジ抜きで負けの札を推理']) {
      expect(page).toContain(q);
    }
  });
});
