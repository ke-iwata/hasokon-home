import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  applyDrop,
  canResume,
  clampPoint,
  photoTargetWidth,
  workBounds,
  clampCount,
  clearAction,
  cropRect,
  DAILY_COUNT,
  dailyCandidates,
  dailyPick,
  deserialize,
  edgeCurve,
  gatherAll,
  GRID_SIZES,
  gridFor,
  hintPiece,
  homeOf,
  isComplete,
  isEdgePiece,
  isSelectable,
  loosePieces,
  makeCut,
  moveCursor,
  newPuzzle,
  orientationOf,
  PIECE_COUNTS,
  pieceName,
  piecePath,
  readResume,
  writeResume,
  remaining,
  resolveDrop,
  rotatePiece,
  SAVE_KEY,
  serialize,
  SNAP_RATIO,
  TAB_HEIGHT,
  takeHint,
  trayPieces,
  variantOf,
  type Bounds,
  type Puzzle,
} from '@/lib/jigsaw';
import { ART_CATEGORIES, ARTS, artSvg } from '@/lib/jigsaw-art';
import { mulberry32 } from '@/lib/daily';
import { games } from '@/lib/registry';

/**
 * ジグソーパズルのテスト。仕様: docs/features/game-jigsaw.md
 */

const BOUNDS: Bounds = { minX: -0.2, minY: -0.2, maxX: 1.1, maxY: 1.1 };

function puzzle(count: 12 | 24 | 48 | 96 | 150 = 12, rotate = false, seed = 7): Puzzle {
  const grid = gridFor(count, 'landscape');
  return newPuzzle({ ...grid, seed, rotate }, mulberry32(seed));
}

describe('ピース数と並び', () => {
  it('12・24・48・96・150 の5段階で、並びの積がピース数', () => {
    expect([...PIECE_COUNTS]).toEqual([12, 24, 48, 96, 150]);
    for (const c of PIECE_COUNTS) {
      const g = GRID_SIZES[c];
      expect(g.short * g.long).toBe(c);
    }
  });

  it('縦長は行と列を入れ替える（ピース数は同じ）', () => {
    expect(gridFor(48, 'landscape')).toEqual({ cols: 8, rows: 6 });
    expect(gridFor(48, 'portrait')).toEqual({ cols: 6, rows: 8 });
    expect(gridFor(150, 'portrait')).toEqual({ cols: 10, rows: 15 });
  });

  it('幅 600px 未満では 150 を選べない（96 までは選べる）', () => {
    expect(isSelectable(150, 390)).toBe(false);
    expect(isSelectable(150, 599)).toBe(false);
    expect(isSelectable(150, 600)).toBe(true);
    expect(isSelectable(96, 375)).toBe(true);
  });

  it('自前の絵は maxPieces まで', () => {
    expect(isSelectable(96, 1200, 48)).toBe(false);
    expect(isSelectable(48, 1200, 48)).toBe(true);
    expect(clampCount(150, 390)).toBe(96);
    expect(clampCount(96, 1200, 48)).toBe(48);
    expect(clampCount(24, 1200, 48)).toBe(24);
  });
});

describe('写真の向きと切り抜き', () => {
  it('縦長の写真は縦の並び、正方形と横長は横の並び', () => {
    expect(orientationOf(3000, 4000)).toBe('portrait');
    expect(orientationOf(4000, 3000)).toBe('landscape');
    expect(orientationOf(1000, 1000)).toBe('landscape');
  });

  it('並びの縦横比に合わせて中央で切り抜く（余白を足さない）', () => {
    // 横長 16:9 を 8×6（4:3）に → 左右を切る
    const a = cropRect(1600, 900, { cols: 8, rows: 6 });
    expect(a.sh).toBe(900);
    expect(a.sw).toBeCloseTo(1200);
    expect(a.sx).toBeCloseTo(200);
    expect(a.sy).toBe(0);
    // 縦長 3:4 の写真を 4×6（2:3）の縦の並びに → 写真のほうが太いので左右を切る
    const b = cropRect(3000, 4000, gridFor(24, 'portrait'));
    expect(b.sh).toBe(4000);
    expect(b.sw).toBeCloseTo(8000 / 3);
    // 縦長 9:16 の写真を 6×8（3:4）に → 写真のほうが細いので上下を切る
    const c = cropRect(900, 1600, gridFor(48, 'portrait'));
    expect(c.sw).toBe(900);
    expect(c.sh).toBeCloseTo(1200);
    expect(c.sy).toBeCloseTo(200);
    // どちらの場合も切り抜いた範囲は元の画像の中に収まり、中央にある
    for (const r of [a, b, c]) {
      expect(r.sx).toBeGreaterThanOrEqual(0);
      expect(r.sy).toBeGreaterThanOrEqual(0);
    }
  });

  it('切り抜いた範囲は並びと同じ縦横比', () => {
    for (const [w, h] of [[4000, 3000], [3000, 4000], [1000, 1000], [5000, 1000]]) {
      for (const c of PIECE_COUNTS) {
        const grid = gridFor(c, orientationOf(w, h));
        const r = cropRect(w, h, grid);
        expect(r.sw / r.sh).toBeCloseTo(grid.cols / grid.rows, 6);
        expect(r.sx + r.sw).toBeLessThanOrEqual(w + 1e-6);
        expect(r.sy + r.sh).toBeLessThanOrEqual(h + 1e-6);
        expect(r.sx).toBeCloseTo(w - r.sx - r.sw, 6);
        expect(r.sy).toBeCloseTo(h - r.sy - r.sh, 6);
      }
    }
  });
});

describe('ピースの形', () => {
  it('ふちのピースは外側が平ら、内側の辺は凸か凹', () => {
    const cut = makeCut({ cols: 4, rows: 3 }, 1);
    expect(cut.h).toHaveLength(2);
    expect(cut.h[0]).toHaveLength(4);
    expect(cut.v).toHaveLength(3);
    expect(cut.v[0]).toHaveLength(3);
    expect(edgeCurve(null).every(([, h]) => h === 0)).toBe(true);
    const tab = edgeCurve(cut.h[0][0]);
    expect(Math.max(...tab.map(([, h]) => Math.abs(h)))).toBeGreaterThan(0.15);
  });

  it('凸は TAB_HEIGHT を越えない（描く余白が足りる）', () => {
    const cut = makeCut({ cols: 15, rows: 10 }, 99);
    for (const row of [...cut.h, ...cut.v]) {
      for (const e of row) {
        for (const [t, h] of edgeCurve(e)) {
          expect(Math.abs(h)).toBeLessThanOrEqual(TAB_HEIGHT);
          expect(t).toBeGreaterThanOrEqual(0);
          expect(t).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('同じ種なら同じ切り方、違う種なら違う切り方', () => {
    expect(makeCut({ cols: 8, rows: 6 }, 5)).toEqual(makeCut({ cols: 8, rows: 6 }, 5));
    expect(makeCut({ cols: 8, rows: 6 }, 5)).not.toEqual(makeCut({ cols: 8, rows: 6 }, 6));
  });

  it('縦長の切り方は横長の切り方の転置（端末の向きが違っても同じ形）', () => {
    const land = makeCut({ cols: 8, rows: 6 }, 42);
    const port = makeCut({ cols: 6, rows: 8 }, 42);
    // 縦長の (c, r) の下の辺 ＝ 横長の (r, c) の右の辺
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 6; c++) expect(port.h[r][c]).toEqual(land.v[c][r]);
    }
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 5; c++) expect(port.v[r][c]).toEqual(land.h[c][r]);
    }
  });

  it('隣り合うピースの凸と凹がかみ合う（同じ辺を逆向きにたどる）', () => {
    const cut = makeCut({ cols: 4, rows: 3 }, 3);
    const pts = (s: string) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    // 左上 (0) の右の辺の中央の点と、右隣 (1) の左の辺の中央の点が同じ場所
    const a = pts(piecePath(cut, 0));
    const b = pts(piecePath(cut, 1));
    expect(a.length).toBeGreaterThan(20);
    expect(b.length).toBeGreaterThan(20);
    const e = cut.v[0][0];
    const mid = edgeCurve(e)[9];
    // ピース0から見た凸の先端（x = 1 + h）
    const xs0 = [];
    for (let i = 0; i < a.length; i += 2) xs0.push(a[i]);
    const xs1 = [];
    for (let i = 0; i < b.length; i += 2) xs1.push(b[i] + 1);
    expect(xs0.some((x) => Math.abs(x - (1 + mid[1])) < 1e-3)).toBe(true);
    expect(xs1.some((x) => Math.abs(x - (1 + mid[1])) < 1e-3)).toBe(true);
  });

  it('輪郭は閉じた path（M で始まり Z で終わる）', () => {
    const cut = makeCut({ cols: 4, rows: 3 }, 3);
    for (let i = 0; i < 12; i++) expect(piecePath(cut, i)).toMatch(/^M[^M]+Z$/);
  });
});

describe('落とし先の判定', () => {
  it('正しい位置から 1/4 マス以内なら吸い付いて固定', () => {
    const p = puzzle(12);
    const home = homeOf(p, 5);
    const near = { x: home.x + (SNAP_RATIO * 0.9) / p.cols, y: home.y - (SNAP_RATIO * 0.9) / p.rows, overTray: false };
    expect(resolveDrop(p, 5, near, BOUNDS)).toEqual({ kind: 'placed' });
  });

  it('1/4 マスより遠ければ離した場所に置きっぱなし', () => {
    const p = puzzle(12);
    const home = homeOf(p, 5);
    const far = { x: home.x + (SNAP_RATIO * 1.2) / p.cols, y: home.y, overTray: false };
    expect(resolveDrop(p, 5, far, BOUNDS)).toEqual({ kind: 'loose', x: far.x, y: far.y });
  });

  it('置きっぱなしは置ける範囲に収める（盤の外の作業台も可）', () => {
    const p = puzzle(12);
    expect(resolveDrop(p, 0, { x: 5, y: -3, overTray: false }, BOUNDS)).toEqual({ kind: 'loose', x: 1.1, y: -0.2 });
  });

  it('山の上で離したら山へ戻す', () => {
    const p = puzzle(12);
    const home = homeOf(p, 0);
    expect(resolveDrop(p, 0, { ...home, overTray: true }, BOUNDS)).toEqual({ kind: 'tray' });
  });

  it('向きが正しくなければ吸い付かない（回転あり）', () => {
    let p = puzzle(12, true);
    const i = p.pieces.findIndex((s) => s.at === 'tray' && s.rot !== 0);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(resolveDrop(p, i, { ...homeOf(p, i), overTray: false }, BOUNDS).kind).toBe('loose');
    while (p.pieces[i].at === 'tray' && (p.pieces[i] as { rot: number }).rot !== 0) p = rotatePiece(p, i);
    expect(resolveDrop(p, i, { ...homeOf(p, i), overTray: false }, BOUNDS)).toEqual({ kind: 'placed' });
  });

  it('固定したピースは以後動かせない', () => {
    let p = puzzle(12);
    p = applyDrop(p, 3, { kind: 'placed' });
    expect(p.pieces[3]).toEqual({ at: 'placed' });
    expect(applyDrop(p, 3, { kind: 'tray' })).toBe(p);
    expect(rotatePiece({ ...p, rotate: true }, 3).pieces[3]).toEqual({ at: 'placed' });
  });

  it('置きっぱなしは後から置いたものが上に重なる', () => {
    let p = puzzle(12);
    p = applyDrop(p, 1, { kind: 'loose', x: 0.5, y: 0.5 });
    p = applyDrop(p, 2, { kind: 'loose', x: 0.5, y: 0.5 });
    p = applyDrop(p, 1, { kind: 'loose', x: 0.6, y: 0.5 });
    expect(loosePieces(p)).toEqual([2, 1]);
  });

  it('山へ戻したピースは山の先頭に出る', () => {
    let p = puzzle(12);
    p = applyDrop(p, 4, { kind: 'loose', x: 0.1, y: 0.1 });
    expect(trayPieces(p)).not.toContain(4);
    p = applyDrop(p, 4, { kind: 'tray' });
    expect(trayPieces(p)[0]).toBe(4);
  });
});

describe('画面の大きさが変わったとき（置きっぱなしを収め直す）', () => {
  // 1920 幅の配置：盤の左に作業台がある。狭めると作業台が無くなる
  const grid = { cols: 8, rows: 6 };
  const wide = { cell: 60, bx: 120, by: 20, work: { x: 0, y: 0, w: 720, h: 400 } };
  const narrow = { cell: 40, bx: 10, by: 10, work: { x: 0, y: 0, w: 340, h: 260 } };

  it('作業台の左端に置いたピースは、狭めたあとの範囲に収まる（canvas の外に出ない）', () => {
    const before = workBounds(wide, grid);
    const left = { x: before.minX, y: 0.5 };
    expect(left.x).toBeLessThan(-0.2);
    const after = workBounds(narrow, grid);
    const c = clampPoint(left.x, left.y, after);
    const px = narrow.bx + c.x * narrow.cell * grid.cols;
    const py = narrow.by + c.y * narrow.cell * grid.rows;
    expect(px).toBeGreaterThanOrEqual(narrow.work.x - 1e-9);
    expect(px + narrow.cell).toBeLessThanOrEqual(narrow.work.x + narrow.work.w + 1e-9);
    expect(py).toBeGreaterThanOrEqual(narrow.work.y - 1e-9);
    expect(py + narrow.cell).toBeLessThanOrEqual(narrow.work.y + narrow.work.h + 1e-9);
  });

  it('範囲の中ならそのまま。壊れた保存の極端な値も収める', () => {
    const b = workBounds(wide, grid);
    expect(clampPoint(0.3, 0.4, b)).toEqual({ x: 0.3, y: 0.4 });
    const c = clampPoint(1e9, -1e9, b);
    expect(c).toEqual({ x: b.maxX, y: b.minY });
  });

  it('作業台の範囲はピース1枚ぶん内側（右端・下端でもピース全体が見える）', () => {
    const b = workBounds(wide, grid);
    expect(wide.bx + b.maxX * wide.cell * grid.cols + wide.cell).toBeCloseTo(wide.work.w);
    expect(wide.by + b.maxY * wide.cell * grid.rows + wide.cell).toBeCloseTo(wide.work.h);
  });
});

describe('写真を読み込む幅', () => {
  it('長い辺を上限までに縮め、拡大はしない', () => {
    expect(photoTargetWidth(8000, 6000, 1600)).toBe(1600);
    expect(photoTargetWidth(6000, 8000, 1600)).toBe(1200);
    expect(photoTargetWidth(800, 600, 1600)).toBe(800);
    expect(photoTargetWidth(1, 100000, 1600)).toBe(1);
  });
});

describe('進行と終わり', () => {
  it('全部を正しい位置に置くと完成し、残りが 0 になる', () => {
    let p = puzzle(24);
    expect(remaining(p)).toBe(24);
    expect(isComplete(p)).toBe(false);
    for (let i = 0; i < 24; i++) {
      const d = resolveDrop(p, i, { ...homeOf(p, i), overTray: false }, BOUNDS);
      p = applyDrop(p, i, d);
    }
    expect(remaining(p)).toBe(0);
    expect(isComplete(p)).toBe(true);
    expect(hintPiece(p)).toBeNull();
  });

  it('ふちの判定と「ふちだけ」「なか」の絞り込み', () => {
    const p = puzzle(48);
    const edges = trayPieces(p, 'edge');
    const inner = trayPieces(p, 'inner');
    // 8×6 のふちは 2×8 + 2×4 = 24 枚
    expect(edges).toHaveLength(24);
    expect(inner).toHaveLength(24);
    expect(edges.every((i) => isEdgePiece(p, i))).toBe(true);
    expect(inner.some((i) => isEdgePiece(p, i))).toBe(false);
  });

  it('並べ直すと置きっぱなしが山へ戻り、固定済みはそのまま', () => {
    let p = puzzle(12);
    p = applyDrop(p, 0, { kind: 'placed' });
    p = applyDrop(p, 1, { kind: 'loose', x: 0.3, y: 0.3 });
    p = gatherAll(p, mulberry32(1));
    expect(p.pieces[0]).toEqual({ at: 'placed' });
    expect(p.pieces[1].at).toBe('tray');
    expect(trayPieces(p)).toHaveLength(11);
    expect([...p.trayOrder].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i));
  });

  it('ヒントはふちから、固定していないピースを選ぶ。回数を数える', () => {
    let p = puzzle(48);
    const h = hintPiece(p)!;
    expect(isEdgePiece(p, h)).toBe(true);
    // ふちを全部置いたら、なかのピースを指す
    for (let i = 0; i < 48; i++) if (isEdgePiece(p, i)) p = applyDrop(p, i, { kind: 'placed' });
    const h2 = hintPiece(p)!;
    expect(isEdgePiece(p, h2)).toBe(false);
    expect(p.pieces[h2].at).not.toBe('placed');
    expect(takeHint(takeHint(p)).hints).toBe(2);
  });

  it('回転なしの盤は全部の向きが 0、回転ありでは回せる', () => {
    const p = puzzle(48);
    expect(p.pieces.every((s) => s.at === 'tray' && s.rot === 0)).toBe(true);
    expect(rotatePiece(p, 0)).toBe(p);
    const q = puzzle(48, true);
    const before = (q.pieces[0] as { rot: number }).rot;
    expect((rotatePiece(q, 0).pieces[0] as { rot: number }).rot).toBe((before + 1) % 4);
  });

  it('同じ種なら同じ山の並び', () => {
    expect(puzzle(96, false, 11).trayOrder).toEqual(puzzle(96, false, 11).trayOrder);
  });
});

describe('キーボードと読み上げ', () => {
  it('角・辺・なかの名前', () => {
    const g = { cols: 4, rows: 3 };
    expect(pieceName(g, 0)).toBe('ふち・左上の角');
    expect(pieceName(g, 3)).toBe('ふち・右上の角');
    expect(pieceName(g, 8)).toBe('ふち・左下の角');
    expect(pieceName(g, 11)).toBe('ふち・右下の角');
    expect(pieceName(g, 1)).toBe('ふち・上の辺・2列目');
    expect(pieceName(g, 4)).toBe('ふち・左の辺・2行目');
    expect(pieceName(g, 6)).toBe('3列目・2行目の候補');
  });

  it('矢印で置き場所のマスを動かす（盤の外へは出ない）', () => {
    const g = { cols: 4, rows: 3 };
    expect(moveCursor(g, { col: 0, row: 0 }, 'ArrowLeft')).toEqual({ col: 0, row: 0 });
    expect(moveCursor(g, { col: 0, row: 0 }, 'ArrowRight')).toEqual({ col: 1, row: 0 });
    expect(moveCursor(g, { col: 3, row: 2 }, 'ArrowDown')).toEqual({ col: 3, row: 2 });
    expect(moveCursor(g, { col: 1, row: 1 }, 'Enter')).toBeNull();
  });
});

describe('今日の1枚', () => {
  it('同じ日は同じ絵・同じ切り方、日が変わると変わる', () => {
    const a = dailyPick('2026-12-24');
    expect(dailyPick('2026-12-24')).toEqual(a);
    const days = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'];
    expect(days.some((d) => dailyPick(d).art.id !== a.art.id || dailyPick(d).seed !== a.seed)).toBe(true);
    expect(days.every((d) => dailyPick(d).seed !== a.seed)).toBe(true);
  });

  it('候補は 48 ピース以上に耐える絵だけ', () => {
    expect(DAILY_COUNT).toBe(48);
    expect(dailyCandidates().length).toBeGreaterThan(10);
    for (let d = 1; d <= 31; d++) {
      const key = `2027-01-${String(d).padStart(2, '0')}`;
      expect(dailyPick(key).art.maxPieces).toBeGreaterThanOrEqual(48);
    }
  });
});

describe('自前の絵', () => {
  it('4 系統 × 6 枚以上', () => {
    expect(ART_CATEGORIES.map((c) => c.id)).toEqual(['season', 'animal', 'vehicle', 'pattern']);
    for (const c of ART_CATEGORIES) {
      expect(ARTS.filter((a) => a.category === c.id).length, c.label).toBeGreaterThanOrEqual(6);
    }
  });

  it('id は重ならない', () => {
    const ids = ARTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('各絵の maxPieces は 12〜150 の選べる数', () => {
    for (const a of ARTS) {
      expect((PIECE_COUNTS as readonly number[]).includes(a.maxPieces), a.id).toBe(true);
      expect(a.maxPieces).toBeGreaterThanOrEqual(12);
      expect(a.maxPieces).toBeLessThanOrEqual(150);
    }
  });

  it('どのマスにも模様が入る：地模様は maxPieces の並びの短い辺の 2 倍以上くり返す', () => {
    // 絵は 1000×1000 を盤の縦横比に中央で切り抜く。盤の短い辺は絵の 1000px の辺と同じ長さなので、
    // 短い辺のマス数の 2 倍以上くり返せば、どのマスにも地模様が 1 本以上入る（長い辺はマスがもっと大きい）
    for (const a of ARTS) {
      const g = GRID_SIZES[a.maxPieces];
      expect(a.texture.repeats, a.id).toBeGreaterThanOrEqual(g.short * 2);
      // 長い辺側も：切り抜いた絵の長い辺は 1000px、マスの数は long
      expect(a.texture.repeats * (g.short / g.long), a.id).toBeGreaterThanOrEqual(g.short);
      expect(a.texture.opacity).toBeGreaterThan(0);
    }
  });

  it('SVG は外部の画像を読まず、同じ絵は毎回同じ文字列', () => {
    for (const a of ARTS) {
      const svg = artSvg(a, 800, 600);
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
      expect(svg).not.toMatch(/<image|href="http|url\(http/);
      expect(artSvg(a, 800, 600)).toBe(svg);
    }
  });
});

describe('途中の状態の保存', () => {
  it('置きっぱなしの座標・回転・固定済み・経過時間・ヒント回数が戻る', () => {
    let p = puzzle(24, true, 3);
    p = applyDrop(p, 0, { kind: 'placed' });
    p = applyDrop(p, 1, { kind: 'loose', x: 0.42, y: -0.1 });
    p = takeHint(p);
    const text = serialize({ source: 'art', artId: ARTS[0].id, count: 24, puzzle: p, elapsedMs: 61_500 });
    const back = deserialize(text)!;
    expect(back.source).toBe('art');
    expect(back.count).toBe(24);
    expect(back.elapsedMs).toBe(61_500);
    expect(back.puzzle).toEqual(p);
  });

  it('写真の盤は写真そのものを保存しない', () => {
    const p = puzzle(12);
    const text = serialize({ source: 'photo', count: 12, puzzle: p, elapsedMs: 0 });
    expect(text).not.toMatch(/data:|blob:|base64/);
    expect(deserialize(text)?.source).toBe('photo');
  });

  it('壊れた保存・知らない形は読まない', () => {
    expect(deserialize(null)).toBeNull();
    expect(deserialize('{')).toBeNull();
    expect(deserialize('{"v":2}')).toBeNull();
    const ok = JSON.parse(serialize({ source: 'art', artId: ARTS[0].id, count: 12, puzzle: puzzle(12), elapsedMs: 0 }));
    expect(deserialize(JSON.stringify({ ...ok, count: 13 }))).toBeNull();
    expect(deserialize(JSON.stringify({ ...ok, cols: 5 }))).toBeNull();
    expect(deserialize(JSON.stringify({ ...ok, artId: 'nai' }))).toBeNull();
    expect(deserialize(JSON.stringify({ ...ok, tray: [0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }))).toBeNull();
    expect(deserialize(JSON.stringify({ ...ok, pieces: ok.pieces.slice(1) }))).toBeNull();
    // 回転なしの盤なのに向きのずれたピース（完成できなくなる）
    expect(deserialize(JSON.stringify({ ...ok, rotate: false, pieces: [[0, 1], ...ok.pieces.slice(1)] }))).toBeNull();
  });

  it('今日の1枚の続きは同じ日だけ。完成済みは続きにしない', () => {
    const p = puzzle(48);
    const daily = { source: 'daily' as const, artId: ARTS[0].id, date: '2026-12-24', count: 48 as const, puzzle: p, elapsedMs: 0 };
    expect(canResume(daily, '2026-12-24')).toBe(true);
    expect(canResume(daily, '2026-12-25')).toBe(false);
    let done = p;
    for (let i = 0; i < 48; i++) done = applyDrop(done, i, { kind: 'placed' });
    expect(canResume({ ...daily, puzzle: done }, '2026-12-24')).toBe(false);
    expect(canResume(null, '2026-12-24')).toBe(false);
  });

  it('読み書きはストレージが投げても落ちない。完成済みは消す', () => {
    const map = new Map<string, string>();
    const mem = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
    const p = puzzle(12);
    writeResume(mem, { source: 'art', artId: ARTS[0].id, count: 12, puzzle: p, elapsedMs: 5 });
    expect(readResume(mem)?.puzzle).toEqual(p);
    let done = p;
    for (let i = 0; i < 12; i++) done = applyDrop(done, i, { kind: 'placed' });
    writeResume(mem, { source: 'art', artId: ARTS[0].id, count: 12, puzzle: done, elapsedMs: 5 });
    expect(readResume(mem)).toBeNull();
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(readResume(broken)).toBeNull();
    expect(() => writeResume(broken, { source: 'art', artId: ARTS[0].id, count: 12, puzzle: p, elapsedMs: 0 })).not.toThrow();
    expect(readResume(null)).toBeNull();
  });

  it('キーはバージョンつき', () => {
    expect(SAVE_KEY).toMatch(/^jigsaw:v\d+:/);
  });
});

describe('記録と計測', () => {
  it('記録はピース数ごと、今日の1枚は別の区分', () => {
    expect(variantOf('art', 48)).toBe('48');
    expect(variantOf('photo', 48)).toBe('48');
    expect(variantOf('daily', 48)).toBe('daily');
  });

  it('計測は出どころとピース数だけ', () => {
    expect(clearAction('photo', 48)).toBe('clear-photo-48');
    expect(clearAction('art', 96)).toBe('clear-art-96');
    expect(clearAction('daily', 48)).toBe('clear-daily-48');
  });
});

describe('画面（Game.tsx）の約束', () => {
  const src = readFileSync(fileURLToPath(new URL('../app/jigsaw/Game.tsx', import.meta.url)), 'utf8');
  const page = readFileSync(fileURLToPath(new URL('../app/jigsaw/page.tsx', import.meta.url)), 'utf8');

  it('ドラッグの部品は isDragDistance と createClickGuard だけを使う（DropTarget・pickDrop は広げない）', () => {
    const m = src.match(/import \{([^}]*)\} from '@\/lib\/card-drag'/);
    expect(m).not.toBeNull();
    const names = m![1].split(',').map((s) => s.trim()).filter(Boolean).sort();
    expect(names).toEqual(['createClickGuard', 'isDragDistance']);
  });

  it('写真は端末の中だけ：送信しない・前の URL を捨てる・注記を出す', () => {
    expect(src).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon/);
    expect(src).toContain('revokeObjectURL');
    expect(src).toContain('写真はこの端末の中だけで使い、サーバーには送りません');
  });

  it('canvas の外に読み上げ用の一覧と aria-live を置く。回転は R', () => {
    expect(src).toContain('role="listbox"');
    expect(src).toContain('aria-live="polite"');
    expect(src).toMatch(/'r'|"r"/);
  });

  it('保存は lib の readResume / writeResume を通す（localStorage を直に触らない）', () => {
    expect(src).not.toMatch(/localStorage\.(get|set|remove)Item/);
    expect(src).toContain('writeResume(');
    expect(src).toContain('readResume(');
  });

  it('page.tsx は robotsFor と 15パズルへのリンクを持つ', () => {
    expect(page).toContain("robots: robotsFor('jigsaw')");
    expect(page).toContain('/15-puzzle/');
  });

  it('公開前は、公開中の 15パズルからリンクしない（相互リンクは public にするPRで足す）', () => {
    const fifteen = readFileSync(fileURLToPath(new URL('../app/15-puzzle/page.tsx', import.meta.url)), 'utf8');
    const g = games.find((x) => x.slug === 'jigsaw');
    if (g?.stage !== 'public') expect(fifteen).not.toContain('/jigsaw/');
  });

  it('写真の読み込みは createImageBitmap が失敗したら <img> の経路へ移り、縮めてからデコードする', () => {
    expect(src).toMatch(/createImageBitmap\(file, \{[^}]*resizeWidth/s);
    expect(src).toMatch(/catch \{\s*\/\/ 下の <img> の経路へ/);
  });

  it('置きっぱなしのピースは描画・当たり判定でいまの範囲に収める', () => {
    expect(src).toContain('clampPoint(');
    expect(src).not.toMatch(/loosePx\(s\.x, s\.y\)/);
  });

  it('registry に preview 以下で登録されている（公開は仕様書の日付で上げる）', () => {
    const g = games.find((x) => x.slug === 'jigsaw');
    expect(g?.genre).toBe('puzzle');
    expect(g?.stage).not.toBe('public');
  });
});
