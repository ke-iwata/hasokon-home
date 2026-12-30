import { describe, expect, it } from 'vitest';
import {
  allTileIds,
  drawTile,
  endsFor,
  endValues,
  fullSet,
  handSize,
  legalMoves,
  mustDraw,
  mustPass,
  newGame,
  nextRound,
  nextStarter,
  openingTile,
  orient,
  passTurn,
  playTile,
  scoreRound,
  TILE_COUNT,
  type GameState,
  type Level,
  type Options,
  type Placed,
  type Tile,
} from '@/lib/domino';
import { chooseMove, cpuStep } from '@/lib/domino-cpu';

/** a-b の牌（id は fullSet と同じ番号） */
const T = (x: number, y: number): Tile => {
  const a = Math.min(x, y);
  const b = Math.max(x, y);
  const tile = fullSet().find((t) => t.a === a && t.b === b);
  if (!tile) throw new Error('bad tile');
  return tile;
};

const P = (left: number, right: number): Placed => ({
  tile: T(left, right),
  left,
  right,
});

const opts = (players: number, mode: 'draw' | 'block' = 'draw'): Options => ({
  players,
  mode,
  target: 100,
});

/** 手で組んだ局面 */
function state(partial: Partial<GameState> & { hands: Tile[][] }): GameState {
  const n = partial.hands.length;
  return {
    options: opts(n),
    stock: [],
    line: [],
    turn: 0,
    phase: 'playing',
    scores: new Array(n).fill(0),
    round: 2,
    starter: 0,
    opening: null,
    passes: 0,
    lacks: new Array(n).fill(0),
    result: null,
    last: null,
    rng: 1,
    ...partial,
  };
}

describe('牌と配り', () => {
  it('28 枚がちょうど 1 枚ずつ（重複・欠けなし）', () => {
    const set = fullSet();
    expect(set).toHaveLength(TILE_COUNT);
    const keys = new Set(set.map((t) => `${t.a}-${t.b}`));
    expect(keys.size).toBe(28);
    expect(new Set(set.map((t) => t.id)).size).toBe(28);
    for (const t of set) expect(t.a).toBeLessThanOrEqual(t.b);
  });

  it.each([
    [2, 7],
    [3, 5],
    [4, 5],
  ])('%i 人なら %i 枚ずつ配り、残りは山', (players, size) => {
    expect(handSize(players)).toBe(size);
    const g = newGame(opts(players), 42);
    for (const h of g.hands) expect(h).toHaveLength(size);
    expect(g.stock).toHaveLength(28 - players * size);
    expect(new Set(allTileIds(g)).size).toBe(28);
  });

  it('乱数は種つきで再現できる', () => {
    expect(newGame(opts(4), 7)).toEqual(newGame(opts(4), 7));
    expect(newGame(opts(4), 7).hands).not.toEqual(newGame(opts(4), 8).hands);
  });
});

describe('最初の手番', () => {
  it('いちばん大きいゾロ目を持つ人が出す', () => {
    const hands = [[T(5, 5), T(6, 4)], [T(6, 6), T(0, 1)], [T(3, 3)]];
    expect(openingTile(hands)).toEqual({ player: 1, tile: T(6, 6) });
  });

  it('ゾロ目が無ければ目の合計が最大の牌（同じ合計なら大きい目を含むほう）', () => {
    const hands = [
      [T(5, 4), T(0, 1)],
      [T(6, 3), T(2, 1)],
    ];
    expect(openingTile(hands)).toEqual({ player: 1, tile: T(6, 3) });
  });

  it('1 回目はその牌しか出せない', () => {
    const g = newGame(opts(4), 3);
    const moves = legalMoves(g, g.turn);
    expect(moves).toHaveLength(1);
    expect(moves[0].tile.id).toBe(g.opening);
    expect(g.starter).toBe(g.turn);
    // ほかの人は自分の手番ではない
    const next = playTile(g, g.turn, g.opening!);
    expect(next.opening).toBeNull();
    expect(next.line).toHaveLength(1);
  });

  it('2 回目以降：前の回に上がった人・手詰まりの勝者・同点なら最初の人の次', () => {
    const base = { starter: 2, options: opts(4) };
    expect(
      nextStarter({
        ...base,
        result: { kind: 'domino', winner: 1, points: 10, pips: [] },
      }),
    ).toBe(1);
    expect(
      nextStarter({
        ...base,
        result: { kind: 'stuck', winner: 3, points: 5, pips: [] },
      }),
    ).toBe(3);
    expect(
      nextStarter({
        ...base,
        result: { kind: 'stuck', winner: null, points: 0, pips: [] },
      }),
    ).toBe(3);
    expect(
      nextStarter({
        starter: 3,
        options: opts(4),
        result: { kind: 'stuck', winner: null, points: 0, pips: [] },
      }),
    ).toBe(0);
  });

  it('2 回目以降は最初の人が好きな牌から出せる', () => {
    let g = state({
      hands: [[T(0, 0)], [T(1, 1), T(2, 2)]],
      phase: 'playing',
      turn: 0,
    });
    g = playTile(g, 0, T(0, 0).id); // 0 番が出し切って上がり
    expect(g.phase).toBe('round-over');
    const r2 = nextRound(g);
    expect(r2.round).toBe(3);
    expect(r2.turn).toBe(0);
    expect(r2.opening).toBeNull();
    expect(legalMoves(r2, 0)).toHaveLength(r2.hands[0].length);
  });
});

describe('置ける判定', () => {
  const line = [P(4, 3), P(3, 2)];

  it('両端の目と同じ目の牌だけ置ける', () => {
    expect(endValues(line)).toEqual({ left: 4, right: 2 });
    expect(endsFor(line, T(4, 6))).toEqual(['left']);
    expect(endsFor(line, T(2, 5))).toEqual(['right']);
    expect(endsFor(line, T(4, 2))).toEqual(['left', 'right']);
    expect(endsFor(line, T(1, 5))).toEqual([]);
  });

  it('ゾロ目もその目の端につながる', () => {
    expect(endsFor(line, T(2, 2))).toEqual(['right']);
    const placed = orient(line, T(2, 2), 'right');
    expect(placed).toMatchObject({ left: 2, right: 2 });
  });

  it('向きの反転：4-2 を 2 の端に置くと外側が 4', () => {
    expect(orient(line, T(4, 2), 'right')).toMatchObject({ left: 2, right: 4 });
    expect(orient(line, T(4, 2), 'left')).toMatchObject({ left: 2, right: 4 });
    const g = state({ hands: [[T(4, 2), T(0, 0)], [T(6, 6)]], line });
    const next = playTile(g, 0, T(4, 2).id, 'right');
    expect(endValues(next.line)).toEqual({ left: 4, right: 4 });
  });

  it('両端の目が同じなら置ける端は 1 つにまとめる', () => {
    expect(endsFor([P(5, 5)], T(5, 1))).toEqual(['right']);
  });

  it('置ける端が 2 つの牌は、端を指定しないと置けない', () => {
    const g = state({ hands: [[T(4, 2), T(0, 0)], [T(6, 6)]], line });
    expect(playTile(g, 0, T(4, 2).id)).toBe(g);
    expect(playTile(g, 0, T(4, 2).id, 'left').line).toHaveLength(3);
  });

  it('つながらない牌・手番でない人の手は無視する', () => {
    const g = state({ hands: [[T(1, 5), T(0, 0)], [T(4, 6)]], line });
    expect(playTile(g, 0, T(1, 5).id, 'left')).toBe(g);
    expect(playTile(g, 1, T(4, 6).id, 'left')).toBe(g);
  });
});

describe('ドロー／ブロックと手詰まり', () => {
  const line = [P(4, 3), P(3, 2)];

  it('ドロー：「山から引く」1 回で山が 1 枚だけ減り、手番はそのまま', () => {
    const g = state({
      hands: [[T(0, 0), T(1, 1)], [T(6, 6)]],
      line,
      stock: [T(5, 5), T(4, 6), T(0, 1)],
    });
    expect(mustDraw(g, 0)).toBe(true);
    const a = drawTile(g, 0);
    expect(a.stock).toHaveLength(2);
    expect(a.hands[0]).toHaveLength(3);
    expect(a.turn).toBe(0);
    // まだ出せないので、もう 1 枚
    expect(mustDraw(a, 0)).toBe(true);
    const b = drawTile(a, 0);
    expect(b.stock).toHaveLength(1);
  });

  it('引いた牌が出せても自動では出ない（状態は人の手番のまま）', () => {
    const g = state({
      hands: [[T(0, 0)], [T(6, 6)]],
      line,
      stock: [T(4, 6), T(5, 5)],
    });
    const a = drawTile(g, 0);
    expect(a.turn).toBe(0);
    expect(a.phase).toBe('playing');
    expect(a.line).toHaveLength(2);
    expect(legalMoves(a, 0).map((m) => m.tile.id)).toEqual([T(4, 6).id]);
    // 出せる牌があるのでもう引けない
    expect(mustDraw(a, 0)).toBe(false);
    expect(drawTile(a, 0)).toBe(a);
  });

  it('ドローで山が尽きたらパス', () => {
    const g = state({
      hands: [[T(0, 0)], [T(6, 6), T(2, 5)]],
      line,
      stock: [],
    });
    expect(mustDraw(g, 0)).toBe(false);
    expect(mustPass(g, 0)).toBe(true);
    const a = passTurn(g, 0);
    expect(a.turn).toBe(1);
    expect(a.passes).toBe(1);
  });

  it('ブロック：山があっても引かずにパス', () => {
    const g = state({
      hands: [[T(0, 0)], [T(6, 6)]],
      line,
      stock: [T(4, 6)],
      options: opts(2, 'block'),
    });
    expect(mustDraw(g, 0)).toBe(false);
    expect(drawTile(g, 0)).toBe(g);
    expect(mustPass(g, 0)).toBe(true);
  });

  it('ブロックで全員パスなら手詰まり（回の終わり）', () => {
    let g = state({
      hands: [[T(0, 0), T(1, 1)], [T(6, 6)], [T(5, 5), T(0, 1)]],
      line,
      options: opts(3, 'block'),
    });
    g = passTurn(g, 0);
    g = passTurn(g, 1);
    expect(g.phase).toBe('playing');
    g = passTurn(g, 2);
    expect(g.phase).toBe('round-over');
    expect(g.result?.kind).toBe('stuck');
    // 残り：0+2=2、12、10+1=11 → 0 番の勝ち、(12-2)+(11-2)=19 点
    expect(g.result).toMatchObject({
      winner: 0,
      points: 19,
      pips: [2, 12, 11],
    });
    expect(g.scores).toEqual([19, 0, 0]);
  });

  it('出せる人がいるとパスの連続は切れる', () => {
    let g = state({
      hands: [
        [T(0, 0), T(1, 1)],
        [T(2, 6), T(5, 5)],
      ],
      line,
      options: opts(2, 'block'),
    });
    g = passTurn(g, 0);
    g = playTile(g, 1, T(2, 6).id);
    expect(g.passes).toBe(0);
    expect(g.phase).toBe('playing');
  });

  it('出せる牌があるときはパスできない', () => {
    const g = state({ hands: [[T(4, 0)], [T(6, 6)]], line });
    expect(mustPass(g, 0)).toBe(false);
    expect(passTurn(g, 0)).toBe(g);
  });
});

describe('得点', () => {
  it('上がり：相手全員の残り牌の目の合計', () => {
    const r = scoreRound([[], [T(6, 6)], [T(1, 2), T(0, 0)]], 'domino', 0);
    expect(r).toMatchObject({ kind: 'domino', winner: 0, points: 15 });
  });

  it('手詰まり：最少の人に差の合計', () => {
    const r = scoreRound([[T(1, 1)], [T(3, 4)], [T(6, 6)]], 'stuck', null);
    expect(r).toMatchObject({ winner: 0, points: 5 + 10 });
  });

  it('手詰まりで最少が同点なら得点なし', () => {
    const r = scoreRound([[T(1, 2)], [T(0, 3)], [T(6, 6)]], 'stuck', null);
    expect(r).toMatchObject({ kind: 'stuck', winner: null, points: 0 });
  });

  it('目標点に届いたらゲームの終わり', () => {
    let g = state({
      hands: [[T(2, 3)], [T(6, 6), T(5, 5)]],
      line: [P(4, 3)],
      scores: [80, 50],
    });
    g = playTile(g, 0, T(2, 3).id);
    expect(g.result?.points).toBe(22);
    expect(g.scores).toEqual([102, 50]);
    expect(g.phase).toBe('game-over');
    expect(nextRound(g)).toBe(g);
  });

  it('目標点の手前なら次の回へ', () => {
    let g = state({ hands: [[T(2, 3)], [T(0, 1)]], line: [P(4, 3)] });
    g = playTile(g, 0, T(2, 3).id);
    expect(g.phase).toBe('round-over');
    expect(nextRound(g).phase).toBe('playing');
  });
});

describe('CPU', () => {
  const levels: Level[] = ['easy', 'normal', 'strong'];

  it.each(levels)('%s：出せる手があるときは必ず合法手を返す', (level) => {
    for (let seed = 1; seed <= 30; seed++) {
      let g = newGame(opts(3), seed);
      for (let step = 0; step < 200 && g.phase === 'playing'; step++) {
        const moves = legalMoves(g, g.turn);
        if (moves.length > 0) {
          const { move } = chooseMove(g, g.turn, level);
          expect(moves.some((m) => m.tile.id === move!.tile.id && m.end === move!.end)).toBe(true);
        }
        const next = cpuStep(g, level);
        expect(next).not.toBe(g); // 必ず何かが進む
        g = next;
        expect(new Set(allTileIds(g)).size).toBe(28);
        expect(allTileIds(g)).toHaveLength(28);
      }
      expect(g.phase).not.toBe('playing');
    }
  });

  it('ふつう：目の合計が大きい牌から出す', () => {
    const g = state({
      hands: [[T(4, 1), T(4, 6), T(2, 0)], [T(0, 0)]],
      line: [P(4, 3), P(3, 2)],
    });
    expect(chooseMove(g, 0, 'normal').move?.tile.id).toBe(T(4, 6).id);
  });

  it('つよい：相手がパスした目を端に残す手を選ぶ', () => {
    // 場 4…2。相手（1 番）は 5 の端でパスしたことがある＝5 を持っていないと推定
    const g = state({
      hands: [
        [T(4, 5), T(4, 6), T(1, 1)],
        [T(0, 0), T(0, 1)],
      ],
      line: [P(4, 3), P(3, 2)],
      lacks: [0, 1 << 5],
    });
    // ふつうは目の大きい 4-6、つよいは 5 を端に残す 4-5
    expect(chooseMove(g, 0, 'normal').move?.tile.id).toBe(T(4, 6).id);
    expect(chooseMove(g, 0, 'strong').move?.tile.id).toBe(T(4, 5).id);
  });

  it('つよい：自分の手札に多い目を端に残す', () => {
    const g = state({
      hands: [[T(2, 1), T(2, 3), T(1, 5), T(1, 6)], [T(0, 0)]],
      line: [P(4, 2)],
    });
    // 2-1 なら端に 1 が残り、手元の 1-5・1-6 が続けて出せる
    expect(chooseMove(g, 0, 'strong').move?.tile.id).toBe(T(2, 1).id);
  });

  it('パス・ドローした人の「持っていない目」を記録する', () => {
    const line = [P(4, 3), P(3, 2)];
    const g = state({ hands: [[T(0, 0)], [T(6, 6)]], line, stock: [T(5, 5)] });
    const a = drawTile(g, 0);
    expect(a.lacks[0]).toBe((1 << 4) | (1 << 2));
  });

  it('かんたん：種が同じなら同じ手', () => {
    const g = newGame(opts(2), 11);
    const g2 = playTile(g, g.turn, g.opening!);
    expect(chooseMove(g2, g2.turn, 'easy')).toEqual(chooseMove(g2, g2.turn, 'easy'));
  });
});

describe('記録（連勝・最高得点の目標点）', () => {
  it('勝ちで連勝が伸び、負けで 0 に戻る。最高の連勝は残る', async () => {
    const { applyResult } = await import('@/lib/records');
    let e = applyResult({}, { outcome: 'win', score: 104, scoreTarget: 100, countStreak: true }).entry;
    e = applyResult(e, {
      outcome: 'win',
      score: 120,
      scoreTarget: 100,
      countStreak: true,
    }).entry;
    expect(e).toMatchObject({
      wins: 2,
      winStreak: 2,
      bestWinStreak: 2,
      bestScore: 120,
      bestScoreTarget: 100,
    });
    e = applyResult(e, { outcome: 'loss', countStreak: true }).entry;
    expect(e).toMatchObject({ losses: 1, winStreak: 0, bestWinStreak: 2 });
  });

  it('最高得点を更新したときだけ目標点を書き換える', async () => {
    const { applyResult } = await import('@/lib/records');
    let e = applyResult({}, { outcome: 'win', score: 160, scoreTarget: 150, countStreak: true }).entry;
    e = applyResult(e, {
      outcome: 'win',
      score: 60,
      scoreTarget: 50,
      countStreak: true,
    }).entry;
    expect(e).toMatchObject({ bestScore: 160, bestScoreTarget: 150 });
  });

  it('連勝を渡さないゲームの記録には項目が増えない', async () => {
    const { applyResult, sanitizeEntry } = await import('@/lib/records');
    const e = applyResult({}, { outcome: 'win' }).entry;
    expect(e.winStreak).toBeUndefined();
    expect(sanitizeEntry({ winStreak: 3, bestWinStreak: 5, bestScoreTarget: 100 })).toEqual({
      winStreak: 3,
      bestWinStreak: 5,
      bestScoreTarget: 100,
    });
  });
});
