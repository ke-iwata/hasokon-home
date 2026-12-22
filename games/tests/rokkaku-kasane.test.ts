import { describe, expect, it } from 'vitest';
import {
  CELL_COUNT,
  CELLS,
  CLEAR_AT,
  DAILY_VERSION,
  MAX_ITERATIONS,
  NEIGHBORS,
  RADIUS,
  canPlace,
  colorsFor,
  dailyGameSeed,
  dealRound,
  emptyBoard,
  groupOf,
  indexOf,
  isFull,
  layerCount,
  moveCursor,
  newGame,
  pieceAt,
  play,
  pointsFor,
  resolve,
  shareText,
  stackView,
  topColor,
  topCount,
  variantOf,
  type Board,
  type Color,
  type GameState,
  type Stack,
} from '@/lib/rokkaku-kasane';
import { games, robotsFor } from '@/lib/registry';

/**
 * 仕様: docs/features/game-rokkaku-kasane.md「受け入れ条件・テスト」
 */

// 色：赤・青・緑・黄
const R = 0;
const B = 1;
const G = 2;
const Y = 3;

const rep = (c: Color, n: number): Color[] => Array.from({ length: n }, () => c);

/** `{ "q,r": stack }` から盤を作る */
function boardOf(stacks: Record<string, Stack>): Color[][] {
  const b = emptyBoard().map((s) => [...s]);
  for (const [key, stack] of Object.entries(stacks)) {
    const [q, r] = key.split(',').map(Number);
    const i = indexOf(q, r);
    if (i < 0) throw new Error(`盤の外: ${key}`);
    b[i] = [...stack];
  }
  return b;
}

const at = (q: number, r: number) => indexOf(q, r);

/** 置いてから寄せる */
function placeAndResolve(stacks: Record<string, Stack>, p: [number, number], stack: Stack) {
  const board = boardOf({ ...stacks, [`${p[0]},${p[1]}`]: stack });
  return resolve(board, at(p[0], p[1]));
}

/** ステップの列を比べやすい形に */
function summarize(steps: ReturnType<typeof resolve>['steps']) {
  return steps.map((s) =>
    s.kind === 'move'
      ? { kind: 'move', from: s.from, to: s.to, count: s.count }
      : { kind: 'clear', at: s.at, count: s.count, k: s.k, points: s.points },
  );
}

describe('六角座標（axial）', () => {
  it('半径 2 の六角盤は 19 マス', () => {
    expect(CELL_COUNT).toBe(19);
    for (const { q, r } of CELLS) expect(Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r))).toBeLessThanOrEqual(RADIUS);
  });

  it('マスは読み順（r の小さい順、同じ r なら q の小さい順）に並ぶ', () => {
    for (let i = 1; i < CELL_COUNT; i++) {
      const a = CELLS[i - 1];
      const b = CELLS[i];
      expect(a.r < b.r || (a.r === b.r && a.q < b.q)).toBe(true);
    }
  });

  it('隣の数：中心と内周 6 マスは 6、外周の角 6 マスは 3、外周の辺 6 マスは 4', () => {
    const tally: Record<string, number> = {};
    CELLS.forEach(({ q, r }, i) => {
      const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
      const n = NEIGHBORS[i].length;
      if (ring < 2) expect(n, `${q},${r}`).toBe(6);
      const key = `${ring}:${n}`;
      tally[key] = (tally[key] ?? 0) + 1;
    });
    expect(tally).toEqual({ '0:6': 1, '1:6': 6, '2:3': 6, '2:4': 6 });
  });

  it('隣接は対称で、6 方向の差のどれか', () => {
    NEIGHBORS.forEach((ns, i) => {
      for (const n of ns) {
        expect(NEIGHBORS[n]).toContain(i);
        const dq = CELLS[n].q - CELLS[i].q;
        const dr = CELLS[n].r - CELLS[i].r;
        expect(Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr))).toBe(1);
      }
    });
  });
});

describe('山の数え方', () => {
  it('上の色・上の枚数', () => {
    expect(topColor([])).toBeUndefined();
    expect(topCount([])).toBe(0);
    expect(topColor([B, R, R, R])).toBe(R);
    expect(topCount([B, R, R, R])).toBe(3);
    expect(topCount([R, B, R])).toBe(1);
  });

  it('つながりは置いた山の隣だけでなく、全体をたどる', () => {
    const b = boardOf({ '-1,0': [R, R], '0,0': [R], '1,0': [B, R], '2,0': [R], '0,1': [B] });
    expect(groupOf(b, at(0, 0))).toEqual([at(-1, 0), at(0, 0), at(1, 0), at(2, 0)]);
    expect(groupOf(b, at(0, 1))).toEqual([at(0, 1)]);
    expect(groupOf(b, at(-2, 0))).toEqual([]);
  });
});

describe('寄せの規則：仕様書の盤面の例', () => {
  it('例 1（寄るだけ）', () => {
    const r = placeAndResolve({ '1,0': [B, R, R, R] }, [0, 0], [G, R, R]);
    expect(summarize(r.steps)).toEqual([{ kind: 'move', from: at(0, 0), to: at(1, 0), count: 2 }]);
    expect(r.board[at(1, 0)]).toEqual([B, ...rep(R, 5)]);
    expect(r.board[at(0, 0)]).toEqual([G]);
    expect(r.score).toBe(0);
    expect(r.maxChain).toBe(0);
  });

  it('例 2（2 段の連鎖で 300 点、盤はすべて空）', () => {
    const r = placeAndResolve({ '1,0': [Y, ...rep(R, 6)], '1,-1': rep(Y, 9) }, [0, 0], rep(R, 4));
    expect(summarize(r.steps)).toEqual([
      { kind: 'move', from: at(0, 0), to: at(1, 0), count: 4 },
      { kind: 'clear', at: at(1, 0), count: 10, k: 1, points: 100 },
      { kind: 'move', from: at(1, 0), to: at(1, -1), count: 1 },
      { kind: 'clear', at: at(1, -1), count: 10, k: 2, points: 200 },
    ]);
    expect(r.score).toBe(300);
    expect(r.maxChain).toBe(2);
    expect(r.board.every((s) => s.length === 0)).toBe(true);
  });

  it('例 3（つながり全体・同数のタイブレーク・読み順）', () => {
    const r = placeAndResolve({ '-1,0': rep(R, 2), '1,0': [B, R, R], '2,0': [R] }, [0, 0], rep(R, 2));
    expect(summarize(r.steps)).toEqual([
      { kind: 'move', from: at(-1, 0), to: at(0, 0), count: 2 },
      { kind: 'move', from: at(1, 0), to: at(0, 0), count: 2 },
      { kind: 'move', from: at(2, 0), to: at(0, 0), count: 1 },
    ]);
    expect(r.board[at(0, 0)]).toEqual(rep(R, 7));
    expect(r.board[at(1, 0)]).toEqual([B]);
    expect(r.board[at(-1, 0)]).toEqual([]);
    expect(r.board[at(2, 0)]).toEqual([]);
    expect(r.score).toBe(0);
  });

  it('ステップごとの盤は、その時点の盤（あとから書き換わらない）', () => {
    const r = placeAndResolve({ '1,0': [Y, ...rep(R, 6)], '1,-1': rep(Y, 9) }, [0, 0], rep(R, 4));
    expect(r.steps[0].board[at(1, 0)]).toEqual([Y, ...rep(R, 10)]);
    expect(r.steps[1].board[at(1, 0)]).toEqual([Y]);
  });

  it('渡した盤は書き換えない', () => {
    const board = boardOf({ '1,0': [B, R, R, R], '0,0': [G, R, R] });
    const copy = JSON.stringify(board);
    resolve(board, at(0, 0));
    expect(JSON.stringify(board)).toBe(copy);
  });
});

describe('消去と得点', () => {
  it('10 枚で消える・9 枚では消えない', () => {
    const ten = placeAndResolve({ '1,0': rep(R, 7) }, [0, 0], rep(R, 3));
    expect(ten.steps.at(-1)).toMatchObject({ kind: 'clear', count: 10, k: 1, points: 100 });
    expect(ten.board.every((s) => s.length === 0)).toBe(true);

    const nine = placeAndResolve({ '1,0': rep(R, 6) }, [0, 0], rep(R, 3));
    expect(nine.steps.some((s) => s.kind === 'clear')).toBe(false);
    expect(nine.board[at(1, 0)]).toEqual(rep(R, 9));
    expect(nine.score).toBe(0);
  });

  it('10 枚を超えた分も全部消える（11 枚 → 110 点）', () => {
    const r = placeAndResolve({ '1,0': [B, ...rep(R, 8)] }, [0, 0], rep(R, 3));
    expect(r.steps.at(-1)).toMatchObject({ kind: 'clear', at: at(1, 0), count: 11, points: 110 });
    expect(r.board[at(1, 0)]).toEqual([B]);
  });

  it('得点の式は 消えた枚数 × k × 10', () => {
    expect(pointsFor(10, 1)).toBe(100);
    expect(pointsFor(11, 2)).toBe(220);
    expect(pointsFor(10, 3)).toBe(300);
    expect(CLEAR_AT).toBe(10);
  });

  it('3 段の連鎖（10 → 11 → 10 枚で 620 点）', () => {
    // 赤 10 が (1,0) で消えて青 1 が出る → 青 1 を (1,-1) の青 10 へ寄せて 11 枚 → 消えて黄 1 が出る
    // → 黄 1 を (2,-1) の黄 9 へ寄せて 10 枚 → 消える
    const r = placeAndResolve(
      {
        '1,0': [B, ...rep(R, 6)],
        '1,-1': [Y, ...rep(B, 10)],
        '2,-1': rep(Y, 9),
      },
      [0, 0],
      rep(R, 4),
    );
    // (1,-1) の青 10 枚は、この手の寄せで起点になるまで消えない（消去は移し先 T でだけ起きる）
    const clears = r.steps.filter((s) => s.kind === 'clear');
    expect(clears.map((s) => [s.count, s.k, s.points])).toEqual([
      [10, 1, 100],
      [11, 2, 220],
      [10, 3, 300],
    ]);
    expect(r.score).toBe(620);
    expect(r.maxChain).toBe(3);
  });
});

describe('タイブレークと待ち行列の順', () => {
  it('X が最大と同数のときは T＝X', () => {
    const r = placeAndResolve({ '1,0': rep(R, 3) }, [0, 0], rep(R, 3));
    expect(r.steps[0]).toMatchObject({ kind: 'move', from: at(1, 0), to: at(0, 0), count: 3 });
  });

  it('X が最大でなく、最大が複数なら読み順で最初', () => {
    // P は赤 1、(1,0) と (-1,0) が赤 3 で同数 → 読み順で先の (-1,0)
    const r = placeAndResolve({ '-1,0': rep(R, 3), '1,0': rep(R, 3) }, [0, 0], [R]);
    expect(r.steps.every((s) => s.kind !== 'move' || s.to === at(-1, 0))).toBe(true);
    expect(r.board[at(-1, 0)]).toEqual(rep(R, 7));
  });

  it('移し元（読み順）→ 消去した T の順に起点になる', () => {
    // 置いた P＝(0,0) に [黄, 赤]。赤のつながり {(0,-1)赤9, P赤1} → T＝(0,-1)、P を控える
    // T の赤 10 が消えて [緑] が残り、T も控える。待ち行列は [P, T]。
    // P（黄）を先に起点にするので、黄の寄せ（(-1,0) へ）が緑の寄せより先に起きる
    const r = placeAndResolve(
      {
        '0,-1': [G, ...rep(R, 9)],
        '-1,0': rep(Y, 2),
        '1,-1': rep(G, 2),
      },
      [0, 0],
      [Y, R],
    );
    expect(summarize(r.steps)).toEqual([
      { kind: 'move', from: at(0, 0), to: at(0, -1), count: 1 },
      { kind: 'clear', at: at(0, -1), count: 10, k: 1, points: 100 },
      { kind: 'move', from: at(0, 0), to: at(-1, 0), count: 1 },
      { kind: 'move', from: at(0, -1), to: at(1, -1), count: 1 },
    ]);
  });
});

describe('決定性と停止', () => {
  it('同じ盤・同じ手 → 同じステップ列', () => {
    const a = placeAndResolve({ '1,0': [Y, ...rep(R, 6)], '1,-1': rep(Y, 9) }, [0, 0], rep(R, 4));
    const b = placeAndResolve({ '1,0': [Y, ...rep(R, 6)], '1,-1': rep(Y, 9) }, [0, 0], rep(R, 4));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('無限ループしない：乱数の局を最後まで遊んでも上限に当たらない', () => {
    for (let seed = 1; seed <= 40; seed++) {
      let s: GameState = newGame('anytime', seed);
      let turns = 0;
      while (!s.over && turns < 2000) {
        const h = s.hand.findIndex((x) => x !== null);
        const empties = s.board.map((x, i) => (x.length === 0 ? i : -1)).filter((i) => i >= 0);
        const cell = empties[(seed * 7 + turns * 3) % empties.length];
        const r = play(s, h, cell);
        expect(r).not.toBeNull();
        expect(r!.steps.length).toBeLessThan(MAX_ITERATIONS);
        s = r!.state;
        turns++;
      }
      expect(s.over, `seed ${seed}`).toBe(true);
    }
  });

  it('タイルの枚数は、置いた分から消えた分を引いた数になる', () => {
    let s = newGame('anytime', 12345);
    let placedTiles = 0;
    let cleared = 0;
    for (let t = 0; t < 200 && !s.over; t++) {
      const h = s.hand.findIndex((x) => x !== null);
      placedTiles += s.hand[h]!.length;
      const cell = s.board.findIndex((x) => x.length === 0);
      const r = play(s, h, cell)!;
      for (const step of r.steps) if (step.kind === 'clear') cleared += step.count;
      s = r.state;
      const onBoard = s.board.reduce((n, x) => n + x.length, 0);
      expect(onBoard).toBe(placedTiles - cleared);
    }
  });
});

describe('山の生成', () => {
  it('色の数：1〜30 山目は 4 色、31〜75 山目は 5 色、76 山目から 6 色', () => {
    expect(colorsFor(0)).toBe(4);
    expect(colorsFor(29)).toBe(4);
    expect(colorsFor(30)).toBe(5);
    expect(colorsFor(74)).toBe(5);
    expect(colorsFor(75)).toBe(6);
    expect(colorsFor(500)).toBe(6);
  });

  it('各山は 2〜6 枚、色はその時点の色の数の中、同じ色の層が隣り合わない、層は 1〜3', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (let n = 0; n < 120; n++) {
        const p = pieceAt(seed, n);
        expect(p.length).toBeGreaterThanOrEqual(2);
        expect(p.length).toBeLessThanOrEqual(6);
        for (const c of p) expect(c).toBeLessThan(colorsFor(n));
        const layers = layerCount(p);
        expect(layers).toBeGreaterThanOrEqual(1);
        expect(layers).toBeLessThanOrEqual(3);
        // 層の色はすべて別（同じ色の層が隣り合わない＝層の数と色の数が一致する）
        expect(new Set(p).size).toBe(layers);
      }
    }
  });

  it('枚数と色の数の分布はおおむね仕様どおり', () => {
    const sizes = [0, 0, 0, 0, 0, 0, 0];
    const layers = [0, 0, 0, 0];
    const total = 6000;
    for (let n = 0; n < total; n++) {
      const p = pieceAt(777, n);
      sizes[p.length]++;
      layers[layerCount(p)]++;
    }
    for (let s = 2; s <= 6; s++) expect(sizes[s] / total).toBeCloseTo(0.2, 1);
    // 2 枚の山は 3 色にならないので 3 色はやや少なく、そのぶん 2 色が増える
    expect(layers[1] / total).toBeCloseTo(0.4, 1);
    expect(layers[2] / total).toBeGreaterThan(0.4);
    expect(layers[3] / total).toBeGreaterThan(0.08);
    expect(layers[3] / total).toBeLessThan(0.15);
  });

  it('同じ種・同じ番号なら同じ山', () => {
    expect(pieceAt(42, 7)).toEqual(pieceAt(42, 7));
    expect(dealRound(42, 3)).toEqual([pieceAt(42, 9), pieceAt(42, 10), pieceAt(42, 11)]);
  });
});

describe('1 局の進行', () => {
  it('はじめは空の盤・手元に 3 山', () => {
    const s = newGame('daily', 1);
    expect(s.board.every((x) => x.length === 0)).toBe(true);
    expect(s.hand).toHaveLength(3);
    expect(s.hand.every((h) => h !== null)).toBe(true);
    expect(s.dealt).toBe(3);
  });

  it('埋まったマス・置いた山・範囲外には置けない', () => {
    const s = newGame('anytime', 1);
    const r = play(s, 0, 0)!;
    expect(canPlace(r.state, 0, 5)).toBe(false); // 置いた山
    expect(canPlace(r.state, 1, 0)).toBe(false); // 埋まったマス
    expect(play(r.state, 1, 0)).toBeNull();
    expect(canPlace(r.state, 1, 5)).toBe(true);
    expect(canPlace(s, 0, -1)).toBe(false);
    expect(canPlace(s, 0, CELL_COUNT)).toBe(false);
    expect(canPlace(s, 3, 0)).toBe(false);
  });

  it('3 山を置き切ったら次の 3 山が来る（種と番号だけで決まる）', () => {
    let s = newGame('anytime', 99);
    s = play(s, 0, 0)!.state;
    s = play(s, 1, 4)!.state;
    expect(s.hand.filter((h) => h !== null)).toHaveLength(1);
    s = play(s, 2, 9)!.state;
    expect(s.dealt).toBe(6);
    expect(s.hand).toEqual(dealRound(99, 1));
  });

  it('空きマスが 0 になったら終わり（手元に山が残っていても）', () => {
    // 寄らない盤：隣どうしの上の色が必ず違う 3 色の塗り分け（(q − r) mod 3）＋ 角の 1 マスだけ空き
    const color = (i: number) => (((CELLS[i].q - CELLS[i].r) % 3) + 3) % 3;
    for (let i = 0; i < CELL_COUNT; i++) for (const n of NEIGHBORS[i]) expect(color(n)).not.toBe(color(i));
    const board: Board = CELLS.map((_, i) => (i === 0 ? [] : [Y, color(i)]));
    const s: GameState = { ...newGame('anytime', 5), board, hand: [[Y], [R, R], [B, B]] };
    const r = play(s, 0, 0)!;
    expect(r.steps).toEqual([]);
    expect(isFull(r.state.board)).toBe(true);
    expect(r.state.over).toBe(true);
    expect(r.state.hand.filter((h) => h !== null)).toHaveLength(2);
  });

  it('終わった局には置けない', () => {
    const s: GameState = { ...newGame('anytime', 5), over: true };
    expect(play(s, 0, 0)).toBeNull();
  });

  it('連鎖 N は、その回で最も大きかった k', () => {
    const board = boardOf({ '1,0': [Y, ...rep(R, 6)], '1,-1': rep(Y, 9) });
    const s: GameState = { ...newGame('anytime', 5), board, hand: [rep(R, 4), [G, G], [B, B]] };
    const r = play(s, 0, at(0, 0))!;
    expect(r.points).toBe(300);
    expect(r.state.score).toBe(300);
    expect(r.state.maxChain).toBe(2);
    const r2 = play(r.state, 1, at(-2, 2))!;
    expect(r2.state.maxChain).toBe(2);
  });
});

describe('毎日の盤', () => {
  const firstPieces = (seed: number, n = 30) => Array.from({ length: n }, (_, i) => pieceAt(seed, i));

  it('同じ日付キーなら同じ山の列、日付が変われば別の列', () => {
    expect(firstPieces(dailyGameSeed('2026-12-17'))).toEqual(firstPieces(dailyGameSeed('2026-12-17')));
    expect(firstPieces(dailyGameSeed('2026-12-17'))).not.toEqual(firstPieces(dailyGameSeed('2026-12-18')));
  });

  it('置き方を変えても山の列は変わらない', () => {
    const seed = dailyGameSeed('2026-12-17');
    const handsAfter = (cells: number[]) => {
      let s = newGame('daily', seed);
      const seen: (Stack | null)[][] = [];
      for (let t = 0; t < 9; t++) {
        const h = s.hand.findIndex((x) => x !== null);
        let cell = cells[t % cells.length];
        while (s.board[cell].length > 0) cell = (cell + 1) % CELL_COUNT;
        s = play(s, h, cell)!.state;
        if (s.hand.every((x) => x !== null)) seen.push([...s.hand]);
      }
      return seen;
    };
    expect(handsAfter([0, 1, 2, 3])).toEqual(handsAfter([18, 9, 4, 12]));
  });

  it('DAILY_VERSION を変えると列が変わる', () => {
    expect(firstPieces(dailyGameSeed('2026-12-17', DAILY_VERSION))).not.toEqual(
      firstPieces(dailyGameSeed('2026-12-17', DAILY_VERSION + 1)),
    );
  });
});

describe('山の高さの表示', () => {
  it('8 枚までは全部の層を描き、「＋N」は出さない', () => {
    const v = stackView([B, ...rep(R, 7)]);
    expect(v.layers).toHaveLength(8);
    expect(v.hidden).toBe(0);
    expect(v.hiddenLabel).toBe('');
    expect(v.topCount).toBe(7);
  });

  it('9 枚以上は上 8 枚を描き、側面に「＋N」', () => {
    const v = stackView([G, G, B, ...rep(R, 9)]);
    expect(v.layers).toEqual(rep(R, 8));
    expect(v.hidden).toBe(4);
    expect(v.hiddenLabel).toBe('＋4');
    expect(v.topCount).toBe(9);
    expect(v.topColor).toBe(R);
  });

  it('空の山', () => {
    expect(stackView([])).toMatchObject({ layers: [], hidden: 0, topCount: 0, topColor: undefined });
  });
});

describe('キーボードのカーソル', () => {
  it('左右は読み順の前後で、端では止まる', () => {
    expect(moveCursor(0, 'left')).toBe(0);
    expect(moveCursor(0, 'right')).toBe(1);
    expect(moveCursor(CELL_COUNT - 1, 'right')).toBe(CELL_COUNT - 1);
  });

  it('上下は 1 段上・下で横がいちばん近いマス', () => {
    const center = at(0, 0);
    const up = moveCursor(center, 'up');
    expect(CELLS[up].r).toBe(-1);
    expect(NEIGHBORS[center]).toContain(up);
    const down = moveCursor(center, 'down');
    expect(CELLS[down].r).toBe(1);
    expect(NEIGHBORS[center]).toContain(down);
    // 一番上・一番下の段では動かない
    expect(moveCursor(at(0, -2), 'up')).toBe(at(0, -2));
    expect(moveCursor(at(0, 2), 'down')).toBe(at(0, 2));
  });

  it('どのマスからでも全部のマスに届く', () => {
    const seen = new Set<number>([0]);
    const todo = [0];
    while (todo.length) {
      const i = todo.pop()!;
      for (const d of ['left', 'right', 'up', 'down'] as const) {
        const j = moveCursor(i, d);
        if (!seen.has(j)) {
          seen.add(j);
          todo.push(j);
        }
      }
    }
    expect(seen.size).toBe(CELL_COUNT);
  });
});

describe('共有・記録・登録', () => {
  it('共有テキスト（毎日の盤）は日付・点数・連鎖、盤の状態は載せない', () => {
    const t = shareText({ mode: 'daily', score: 3240, maxChain: 5, dateKey: '2026-12-17', url: 'https://hasokon.com/games/rokkaku-kasane/' });
    expect(t).toBe('六角タイル重ね 12/17 3,240 点 連鎖 5\nhttps://hasokon.com/games/rokkaku-kasane/');
    expect(t).not.toContain('?');
  });

  it('共有テキスト（いつでも）', () => {
    const t = shareText({ mode: 'anytime', score: 0, maxChain: 0, url: 'u' });
    expect(t).toBe('六角タイル重ね いつでも 0 点 連鎖 0\nu');
  });

  it('記録の区分はモードごと', () => {
    expect(variantOf('daily')).toBe('daily');
    expect(variantOf('anytime')).toBe('');
  });

  it('registry にあり、まだ公開していない（名称の J-PlatPat 確認待ち）', () => {
    const g = games.find((x) => x.slug === 'rokkaku-kasane');
    expect(g).toBeDefined();
    expect(g!.genre).toBe('puzzle');
    expect(g!.stage).not.toBe('public');
    expect(robotsFor('rokkaku-kasane')).toMatchObject({ index: false });
  });
});
