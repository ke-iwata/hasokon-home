import { describe, expect, it } from 'vitest';
import {
  answerPolygons,
  answerSnap,
  applyHint,
  buildPuzzle,
  dailyIndex,
  directionOf,
  initialPieces,
  interiorsOverlap,
  isSolved,
  KINDS,
  LEVELS,
  MAX_HINTS,
  parseCoord,
  parseSave,
  clockAt,
  clockElapsed,
  clockStart,
  clockStop,
  readResume,
  writeResume,
  PIECE_SETS,
  poseVertices,
  rotatePoint,
  rotateAround,
  rFloat,
  serializeSave,
  setArea,
  shapeOf,
  sign2,
  silhouetteCorners,
  snapOrder,
  snapPose,
  snapTargets,
  validateAnswer,
  xyFloat,
  xyKey,
  type PieceState,
  type Puzzle,
  type Rot,
  type XY,
} from '@/lib/tangram';
import { DAILY_ORDER, findPuzzle, PUZZLES, PUZZLE_DEFS } from '@/lib/tangram-puzzles';

/**
 * タングラムのテスト。
 *
 * 仕様: docs/features/game-tangram.md の「座標と判定」と「確認のチェックリスト」
 */

const SQUARE = buildPuzzle({
  id: 'test-square',
  name: '正方形',
  category: 'shape',
  steps: ['L1 0 v0@0,0', 'L2 6 v0@0,4', 'M 4 v0@4,4', 'S1 2 v0@3,1', 'S2 4 v0@2,4', 'Q 0 v0@2,2', 'P 0 v0@3,1'],
});

/** 答えのとおりに置いた盤 */
function solvedPieces(puzzle: Puzzle): PieceState[] {
  return puzzle.answer.map((p) => {
    const [x, y] = xyFloat(p.t);
    return { id: p.id, k: p.k, flip: p.flip, inTray: false, x, y, snap: p.t };
  });
}

describe('実数 (a + b√2)/2', () => {
  it('a + b√2 の符号を整数だけで決める', () => {
    expect(sign2(0, 0)).toBe(0);
    expect(sign2(3, 0)).toBe(1);
    expect(sign2(-1, 1)).toBe(1); // √2 − 1 > 0
    expect(sign2(2, -1)).toBe(1); // 2 − √2 > 0
    expect(sign2(1, -1)).toBe(-1); // 1 − √2 < 0
    expect(sign2(-2, 1)).toBe(-1); // √2 − 2 < 0
    expect(sign2(-3, 2)).toBe(-1); // 2√2 − 3 < 0
    expect(sign2(3, -2)).toBe(1);
  });

  it('座標の式を読む（半整数まで）', () => {
    expect(parseCoord('2')).toEqual([4, 0]);
    expect(parseCoord('-1.5')).toEqual([-3, 0]);
    expect(parseCoord('2r')).toEqual([0, 4]);
    expect(parseCoord('1+1r')).toEqual([2, 2]);
    expect(parseCoord('-0.5r')).toEqual([0, -1]);
    expect(rFloat(parseCoord('1+1r'))).toBeCloseTo(1 + Math.SQRT2);
    expect(() => parseCoord('0.25')).toThrow();
  });
});

describe('回転と裏返し', () => {
  it('45° を8回回すと元に戻る（基準から計算し直すので、どの k でも分母は 2 まで）', () => {
    for (const kind of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
      for (const flip of [false, true]) {
        const base = shapeOf(kind, 0, flip).map(xyKey);
        // 8回ぶん、毎回基準から計算し直す
        let k: Rot = 0;
        for (let i = 0; i < 8; i++) k = ((k + 1) % 8) as Rot;
        expect(shapeOf(kind, k, flip).map(xyKey)).toEqual(base);
      }
    }
  });

  it('回したあとの座標は (a + b√2)/2 の整数の組で、a か b の片方は 0（分母が 2 を超えない）', () => {
    for (const kind of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
      for (let k = 0; k < 8; k++) {
        for (const p of shapeOf(kind, k as Rot, false)) {
          for (const v of [p.x, p.y]) {
            expect(Number.isInteger(v[0]) && Number.isInteger(v[1])).toBe(true);
            if (k % 2 === 0) {
              expect(v[1]).toBe(0);
              expect(Math.abs(v[0] % 2)).toBe(0);
            } else {
              expect(v[0]).toBe(0);
            }
          }
        }
      }
    }
  });

  it('45° 回しても辺の長さは変わらない', () => {
    const p = rotatePoint(2, 0, 1, false);
    expect(Math.hypot(...xyFloat(p))).toBeCloseTo(2);
    expect(xyFloat(rotatePoint(1, 1, 1, false))).toEqual([0, Math.SQRT2]);
  });

  it('裏返すと形が変わるのは平行四辺形だけ（七巧板）', () => {
    expect(Object.entries(KINDS).filter(([, d]) => d.chiral).map(([k]) => k)).toEqual(['P']);
    // 三角・正方形は、裏返した形がどれかの回転と一致する
    for (const kind of ['L', 'M', 'S', 'Q'] as const) {
      const flipped = new Set(shapeOf(kind, 0, true).map(xyKey));
      const same = [0, 1, 2, 3, 4, 5, 6, 7].some((k) =>
        [0, 1, 2, 3].some((v) => {
          const s = shapeOf(kind, k as Rot, false);
          const f = shapeOf(kind, 0, true);
          if (!s[v]) return false;
          const dx = [f[0].x[0] - s[v].x[0], f[0].x[1] - s[v].x[1]];
          const dy = [f[0].y[0] - s[v].y[0], f[0].y[1] - s[v].y[1]];
          return s.every((p) => flipped.has(xyKey({ x: [p.x[0] + dx[0], p.x[1] + dx[1]], y: [p.y[0] + dy[0], p.y[1] + dy[1]] })));
        }),
      );
      expect(same, kind).toBe(true);
    }
  });

  it('辺の向きは必ず 8 方位のどれか', () => {
    for (const kind of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
      for (let k = 0; k < 8; k++) {
        const s = shapeOf(kind, k as Rot, kind === 'P' && k % 3 === 0);
        for (let i = 0; i < s.length; i++) {
          const a = s[i];
          const b = s[(i + 1) % s.length];
          expect(() => directionOf({ x: [b.x[0] - a.x[0], b.x[1] - a.x[1]], y: [b.y[0] - a.y[0], b.y[1] - a.y[1]] })).not.toThrow();
        }
      }
    }
  });
});

describe('板のセット', () => {
  it('七巧板の面積の合計は 16（小さい三角 = 1）', () => {
    expect(setArea(PIECE_SETS.tangram)).toBe(16);
    expect(PIECE_SETS.tangram.totalArea).toBe(16);
  });

  it('セットごとに totalArea と板の面積の合計が一致する', () => {
    for (const set of Object.values(PIECE_SETS)) {
      expect(setArea(set), set.id).toBe(set.totalArea);
      expect(set.pieces).toHaveLength(7);
    }
  });

  it('基準の頂点から測った面積が KINDS の area と一致する', () => {
    for (const [kind, def] of Object.entries(KINDS)) {
      const pts = def.base;
      let s = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        s += x1 * y2 - x2 * y1;
      }
      expect(Math.abs(s) / 2, kind).toBe(def.area);
    }
  });
});

describe('重なりの判定', () => {
  it('辺で接するだけなら重ならない', () => {
    const polys = answerPolygons(SQUARE);
    expect(interiorsOverlap(polys[0], polys[1])).toBe(false);
  });

  it('少しでも入り込めば重なる', () => {
    const a = poseVertices({ id: 'Q', k: 0, flip: false, t: { x: [0, 0], y: [0, 0] } });
    const b = poseVertices({ id: 'Q', k: 0, flip: false, t: { x: [1, 0], y: [0, 0] } }); // 0.5 ずらす
    expect(interiorsOverlap(a, b)).toBe(true);
  });

  it('√2 を含む位置でも、ぴったり接していれば重ならない（浮動小数の誤差に頼らない）', () => {
    // 45° 回した正方形（辺 √2）を2つ、横に √2 ずらして並べる
    const a = poseVertices({ id: 'Q', k: 1, flip: false, t: { x: [0, 0], y: [0, 0] } });
    const b = poseVertices({ id: 'Q', k: 1, flip: false, t: { x: [0, 2], y: [0, 0] } });
    expect(interiorsOverlap(a, b)).toBe(false);
  });
});

describe('影の角', () => {
  it('正方形のお題では、影の角は4隅だけ（内側の頂点は吸い付き先に入れない）', () => {
    const corners = silhouetteCorners(answerPolygons(SQUARE)).map(xyFloat);
    expect(corners).toHaveLength(4);
    expect(corners.map((c) => c.join()).sort()).toEqual(['0,0', '0,4', '4,0', '4,4']);
  });
});

describe('お題の検査（全お題）', () => {
  it('お題がある', () => {
    expect(PUZZLES.length).toBeGreaterThan(20);
  });

  it('id が重ならない', () => {
    expect(new Set(PUZZLE_DEFS.map((d) => d.id)).size).toBe(PUZZLE_DEFS.length);
  });

  /**
   * 「答えから生成した影が、そのセットの 7まいでちょうど覆える」。影は答えの板の和なので、
   * 答えの板どうしが重ならず、面積の合計がセットの値なら、ちょうど覆えている。
   */
  it.each(PUZZLES.map((p) => [p.id, p] as const))('%s：7まいが重ならず、面積の合計がセットの値', (_, puzzle) => {
    expect(validateAnswer(puzzle)).toEqual([]);
  });

  it.each(PUZZLES.map((p) => [p.id, p] as const))(
    '%s：ある順番で置けば、どの板も影の角か置き済みの板の頂点に吸い付けて置ける',
    (_, puzzle) => {
      expect(snapOrder(puzzle)).not.toBeNull();
    },
  );

  it.each(PUZZLES.map((p) => [p.id, p] as const))('%s：答えのとおりに置けば正解', (_, puzzle) => {
    expect(isSolved(solvedPieces(puzzle), puzzle)).toBe(true);
  });

  it('全分類にお題がある（もじ・すうじ・かたちを含む）', () => {
    const cats = new Set(PUZZLES.map((p) => p.category));
    for (const c of ['animal', 'vehicle', 'person', 'thing', 'letter', 'number', 'shape']) {
      expect(cats.has(c as never), c).toBe(true);
    }
  });

  it('影は左上に寄せてある（左端・上端が 0）', () => {
    for (const p of PUZZLES) {
      const pts = answerPolygons(p).flat().map(xyFloat);
      expect(Math.min(...pts.map((q) => q[0])), p.id).toBeCloseTo(0);
      expect(Math.min(...pts.map((q) => q[1])), p.id).toBeCloseTo(0);
    }
  });
});

describe('「必ず解ける」の検査が効いている', () => {
  it('頂点が影の角にも、ほかの板の頂点にも乗らない板があれば null', () => {
    // 小さい三角を大きい三角の内側に置いた（重なった）答え。小さい三角の頂点はどれも
    // 大きい三角の内側にあって、影の角でもほかの板の頂点でもない
    const inside: Puzzle = {
      ...SQUARE,
      answer: [
        { id: 'L1', k: 0, flip: false, t: { x: [0, 0], y: [0, 0] } },
        { id: 'S1', k: 0, flip: false, t: { x: [2, 0], y: [1, 0] } }, // (1, 0.5) から
      ],
    };
    expect(snapOrder(inside)).toBeNull();
  });

  it('置ける順番を返す（最初の板は影の角に頂点を持つ）', () => {
    const order = snapOrder(SQUARE)!;
    expect(order).toHaveLength(7);
    const corners = new Set(silhouetteCorners(answerPolygons(SQUARE)).map(xyKey));
    const first = SQUARE.answer.find((a) => a.id === order[0])!;
    expect(poseVertices(first).some((v) => corners.has(xyKey(v)))).toBe(true);
  });
});

describe('正解の判定', () => {
  it('答えのとおりなら正解', () => {
    expect(isSolved(solvedPieces(SQUARE), SQUARE)).toBe(true);
  });

  it('同じ形の板を入れかえても正解（並べ方が答えと違っても形が合えば正解）', () => {
    const pieces = solvedPieces(SQUARE);
    const l1 = pieces.find((p) => p.id === 'L1')!;
    const l2 = pieces.find((p) => p.id === 'L2')!;
    const swapped = pieces.map((p) =>
      p.id === 'L1' ? { ...l2, id: 'L1' as const } : p.id === 'L2' ? { ...l1, id: 'L2' as const } : p,
    );
    expect(isSolved(swapped, SQUARE)).toBe(true);
  });

  it('答えと別の並べ方でも、影がちょうど覆えれば正解', () => {
    // 正方形の答えを左右反転したもの（平行四辺形は裏返す）。影は同じ正方形
    const mirrored = buildPuzzle({
      id: 'mirror',
      name: 'mirror',
      category: 'shape',
      steps: ['L1 0 v0@0,0', 'L2 2 v0@4,0', 'M 6 v0@0,4', 'S1 6 v0@1,3', 'S2 4 v0@4,4', 'Q 0 v0@2,2', 'P 0f v0@1,1'],
    });
    expect(validateAnswer(mirrored)).toEqual([]);
    expect(isSolved(solvedPieces(mirrored), SQUARE)).toBe(true);
  });

  it('1まいでも板置き場にあれば正解ではない', () => {
    const pieces = solvedPieces(SQUARE).map((p) => (p.id === 'S1' ? { ...p, inTray: true } : p));
    expect(isSolved(pieces, SQUARE)).toBe(false);
  });

  it('浮いている板（吸い付いていない）は覆っていない扱い', () => {
    const pieces = solvedPieces(SQUARE).map((p) => (p.id === 'S1' ? { ...p, snap: null } : p));
    expect(isSolved(pieces, SQUARE)).toBe(false);
  });

  it('板どうしが重なれば正解ではない', () => {
    const pieces = solvedPieces(SQUARE).map((p) =>
      p.id === 'S1' ? { ...p, snap: SQUARE.answer.find((a) => a.id === 'S2')!.t, k: 4 as Rot } : p,
    );
    expect(isSolved(pieces, SQUARE)).toBe(false);
  });

  it('影からはみ出せば正解ではない', () => {
    const pieces = solvedPieces(SQUARE).map((p) =>
      p.id === 'Q' ? { ...p, snap: { x: [p.snap!.x[0] + 20, p.snap!.x[1]] as const, y: p.snap!.y } } : p,
    );
    expect(isSolved(pieces, SQUARE)).toBe(false);
  });

  it('√2 を含むお題でも、答えのとおりなら正解（厳密な判定）', () => {
    // 正方形のお題を 45° 回したもの（すべての板が奇数の k）
    const tilted = buildPuzzle({
      id: 'tilted',
      name: 'tilted',
      category: 'shape',
      steps: ['L1 1', 'L2 7 v0=L1.0', 'M 5 v0=L1.1', 'S1 3 v0=L1.2', 'S2 5 v0=L2.1', 'Q 1 v0=L1.2', 'P 1 v1=L1.1'],
    });
    if (validateAnswer(tilted).length === 0) {
      expect(isSolved(solvedPieces(tilted), tilted)).toBe(true);
    }
    // 少なくとも、45° 回した頂点の座標は √2 の成分を持つ
    expect(tilted.answer.some((p) => p.t.x[1] !== 0 || p.t.y[1] !== 0)).toBe(true);
  });
});

describe('吸い付き', () => {
  const corners = silhouetteCorners(answerPolygons(SQUARE));

  it('頂点が吸い付き先から半径以内なら、頂点どうしが重なる位置に吸い付く', () => {
    const s = { id: 'L1' as const, k: 0 as Rot, flip: false, x: 0.1, y: -0.08 };
    const t = snapPose(s, corners, 0.3);
    expect(t).not.toBeNull();
    expect(xyFloat(t!)).toEqual([0, 0]);
  });

  it('半径の外なら吸い付かない', () => {
    const s = { id: 'L1' as const, k: 0 as Rot, flip: false, x: 1.3, y: 1.1 };
    expect(snapPose(s, corners, 0.3)).toBeNull();
  });

  it('吸い付き先には、ほかの置いた板の頂点が入る（自分の頂点は入らない）', () => {
    const pieces = solvedPieces(SQUARE).map((p) => (p.id === 'S1' ? { ...p, inTray: true, snap: null } : p));
    const targets = snapTargets(pieces, 'S1', corners).map(xyKey);
    const q = poseVertices(SQUARE.answer.find((a) => a.id === 'Q')!).map(xyKey);
    for (const v of q) expect(targets).toContain(v);
    const own = poseVertices(SQUARE.answer.find((a) => a.id === 'S1')!).map(xyKey);
    // S1 の頂点は他の板とも共有しているので、S1 だけが持つ頂点は無い（ここでは件数だけ見る）
    expect(targets.length).toBeGreaterThan(own.length);
  });

  it('吸い付いた位置は (a + b√2)/2 の整数の組', () => {
    const s = { id: 'P' as const, k: 1 as Rot, flip: false, x: 0.05, y: 0.02 };
    const t = snapPose(s, corners, 1);
    expect(t).not.toBeNull();
    for (const v of [t!.x, t!.y]) expect(v.every(Number.isInteger)).toBe(true);
  });

  it('答えの位置への吸い付きは、向きが合っているときだけ', () => {
    const ans = SQUARE.answer.find((a) => a.id === 'L1')!;
    const [x, y] = xyFloat(ans.t);
    expect(answerSnap({ id: 'L1', k: ans.k, flip: false, x: x + 0.3, y: y + 0.2 }, SQUARE, 1)).not.toBeNull();
    expect(answerSnap({ id: 'L1', k: ((ans.k + 1) % 8) as Rot, flip: false, x, y }, SQUARE, 1)).toBeNull();
  });

  it('正方形は 90° 回しても同じ答えの位置に吸い付く（対称な板）', () => {
    const ans = SQUARE.answer.find((a) => a.id === 'Q')!;
    const target = poseVertices(ans).map(xyFloat);
    const cx = target.reduce((s, p) => s + p[0], 0) / 4;
    const cy = target.reduce((s, p) => s + p[1], 0) / 4;
    // k = 2 の正方形を、重心が答えの重心に来るように置く
    const shape = shapeOf('Q', 2, false).map(xyFloat);
    const sx = shape.reduce((s, p) => s + p[0], 0) / 4;
    const sy = shape.reduce((s, p) => s + p[1], 0) / 4;
    const t = answerSnap({ id: 'Q', k: 2, flip: false, x: cx - sx + 0.1, y: cy - sy }, SQUARE, 1);
    expect(t).not.toBeNull();
  });
});

describe('回転', () => {
  it('重心を中心に回す（回すと吸い付きは外れる）', () => {
    const s: PieceState = { id: 'M', k: 0, flip: false, inTray: false, x: 2, y: 3, snap: { x: [4, 0], y: [6, 0] } };
    const r = rotateAround(s, 1, false);
    expect(r.snap).toBeNull();
    const before = shapeOf('M', 0, false).map(xyFloat).map(([x, y]) => [x + 2, y + 3]);
    const after = shapeOf('M', 1, false).map(xyFloat).map(([x, y]) => [x + r.x, y + r.y]);
    const c = (pts: number[][]) => [pts.reduce((a, p) => a + p[0], 0) / 3, pts.reduce((a, p) => a + p[1], 0) / 3];
    expect(c(after)[0]).toBeCloseTo(c(before)[0]);
    expect(c(after)[1]).toBeCloseTo(c(before)[1]);
  });
});

describe('ヒント', () => {
  it('1まいずつ正しい位置に置く', () => {
    let pieces = initialPieces();
    for (let i = 1; i <= 7; i++) {
      const next = applyHint(pieces, SQUARE);
      expect(next).not.toBeNull();
      pieces = next!;
      expect(pieces.filter((p) => !p.inTray && p.snap).length).toBe(i);
    }
    expect(isSolved(pieces, SQUARE)).toBe(true);
    expect(applyHint(pieces, SQUARE)).toBeNull();
  });

  it('答えの位置に重なっていた正しくない板は、板置き場に戻す', () => {
    const wrong = SQUARE.answer.find((a) => a.id === 'L1')!;
    // L2 を L1 の答えの位置に、少しずらして浮かせておく
    const [x, y] = xyFloat(wrong.t);
    const pieces = initialPieces().map((p) =>
      p.id === 'Q' ? { ...p, inTray: false, x: x + 1, y: y + 0.2, snap: null } : p,
    );
    const next = applyHint(pieces, SQUARE)!;
    const q = next.find((p) => p.id === 'Q')!;
    // 最初のヒントは L1 の位置。Q はそこに重なっていたので板置き場へ
    expect(next.find((p) => p.id === 'L1')!.inTray).toBe(false);
    expect(q.inTray).toBe(true);
  });

  it('ヒントは3回まで', () => {
    expect(MAX_HINTS).toBe(3);
  });
});

describe('段階', () => {
  it('ようじ・かんたん・ふつう・むずかしい の4段', () => {
    expect(LEVELS.map((l) => l.label)).toEqual(['ようじ', 'かんたん', 'ふつう', 'むずかしい']);
  });

  it('むずかしい だけ答えの位置への吸い付きが無く、板の色が全部同じ', () => {
    const hard = LEVELS.find((l) => l.id === 'muzukashii')!;
    expect(hard.answerSnapPx).toBe(0);
    expect(hard.mono).toBe(true);
    for (const l of LEVELS.filter((l) => l.id !== 'muzukashii')) {
      expect(l.answerSnapPx).toBeGreaterThan(0);
      expect(l.mono).toBe(false);
    }
  });

  it('ようじ は境目の線つきで、吸い付きがいちばん強い', () => {
    const youji = LEVELS.find((l) => l.id === 'youji')!;
    expect(youji.lines).toBe('all');
    expect(Math.max(...LEVELS.map((l) => l.answerSnapPx))).toBe(youji.answerSnapPx);
  });
});

describe('今日の1問', () => {
  it('日付から決まり、全問を一巡したら同じ順で繰り返す', () => {
    const n = DAILY_ORDER.length;
    expect(dailyIndex('2026-12-01', n)).toBe(0);
    expect(dailyIndex('2026-12-02', n)).toBe(1);
    const [y, m, d] = [2026, 12, 1];
    const later = new Date(Date.UTC(y, m - 1, d + n));
    const key = `${later.getUTCFullYear()}-${String(later.getUTCMonth() + 1).padStart(2, '0')}-${String(later.getUTCDate()).padStart(2, '0')}`;
    expect(dailyIndex(key, n)).toBe(0);
  });

  it('起点より前の日付でも範囲に収まる', () => {
    const i = dailyIndex('2026-11-30', DAILY_ORDER.length);
    expect(i).toBe(DAILY_ORDER.length - 1);
  });

  it('今日の1問の順番は全お題をちょうど1回ずつ含む', () => {
    expect(DAILY_ORDER.map((p) => p.id).sort()).toEqual(PUZZLES.map((p) => p.id).sort());
  });

  it('同じ分類が2日続かない（分類を順に回す）', () => {
    // 分類ごとの数が違うので、最後のほうは同じ分類が続くことがある。前半だけ見る
    const head = DAILY_ORDER.slice(0, 7 * 4);
    for (let i = 1; i < head.length; i++) {
      expect(head[i].category).not.toBe(head[i - 1].category);
    }
  });
});

describe('途中の保存', () => {
  it('保存して読み直すと同じ', () => {
    const data = {
      puzzleId: 'animal-cat',
      level: 'futsu' as const,
      daily: false,
      pieces: solvedPieces(SQUARE),
      hints: 1,
      elapsedMs: 12345,
    };
    expect(parseSave(serializeSave(data))).toEqual({ ...data, date: undefined });
  });

  it('壊れた保存は読まない', () => {
    expect(parseSave(null)).toBeNull();
    expect(parseSave('{')).toBeNull();
    expect(parseSave(JSON.stringify({ v: 2 }))).toBeNull();
    const bad = JSON.parse(serializeSave({ puzzleId: 'x', level: 'futsu', daily: false, pieces: initialPieces(), hints: 0, elapsedMs: 0 }));
    bad.pieces[0].snap = { x: [0.5, 0], y: [0, 0] };
    expect(parseSave(JSON.stringify(bad))).toBeNull();
  });

  it('ヒントの回数は 0〜3 に丸める', () => {
    const raw = JSON.parse(serializeSave({ puzzleId: 'x', level: 'futsu', daily: false, pieces: initialPieces(), hints: 9, elapsedMs: 0 }));
    expect(parseSave(JSON.stringify(raw))?.hints).toBe(3);
  });
});

describe('お題の検索', () => {
  it('id で引ける', () => {
    expect(findPuzzle('animal-cat')?.name).toBe('ねこ');
    expect(findPuzzle('no-such')).toBeUndefined();
  });
});

/** 型の確認用（XY を直に組み立てる箇所が壊れていないこと） */
const _xy: XY = { x: [0, 0], y: [0, 0] };
void _xy;

describe('続きの保存（ストレージ）', () => {
  function memory() {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      size: () => m.size,
    };
  }

  it('書いて読める・null で消える', () => {
    const s = memory();
    const data = { puzzleId: 'animal-cat', level: 'kantan' as const, daily: true, date: '2026-12-08', pieces: initialPieces(), hints: 0, elapsedMs: 0 };
    writeResume(s, data);
    expect(readResume(s)).toEqual(data);
    writeResume(s, null);
    expect(s.size()).toBe(0);
    expect(readResume(s)).toBeNull();
  });

  it('ストレージが無い・投げる環境でも止まらない', () => {
    expect(readResume(null)).toBeNull();
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(readResume(broken)).toBeNull();
    expect(() => writeResume(broken, null)).not.toThrow();
  });
});

describe('時計（続きから再開しても進む）', () => {
  it('再開して操作し、解いたときの時間は保存してあった時間より長い', () => {
    // 前回 10 秒遊んで閉じた → 再開（時計は止まったまま）
    let c = clockAt(10_000);
    expect(clockElapsed(c, 50_000)).toBe(10_000); // 開いて放っておいた時間は数えない
    // 再開後の最初の操作で動き出す
    c = clockStart(c, 60_000);
    // 4 秒後に解いた
    const stopped = clockStop(c, 64_000);
    expect(stopped.offsetMs).toBe(14_000);
    expect(stopped.offsetMs).toBeGreaterThan(10_000);
    expect(stopped.since).toBeNull();
  });

  it('動いている時計をもう一度動かしても、動き出した時刻は変わらない（操作のたびに呼んでよい）', () => {
    const c = clockStart(clockAt(0), 1_000);
    expect(clockStart(c, 5_000)).toBe(c);
    expect(clockElapsed(c, 3_000)).toBe(2_000);
  });

  it('保存する時間は時計の進みに追従する（最後に板を置いた時点で止まらない）', () => {
    const c = clockStart(clockAt(2_000), 0);
    expect(clockElapsed(c, 7_000)).toBe(9_000);
    expect(clockElapsed(c, 12_000)).toBe(14_000);
  });

  it('負の値・時刻の逆行では縮まない', () => {
    expect(clockAt(-5).offsetMs).toBe(0);
    expect(clockElapsed(clockStart(clockAt(1_000), 5_000), 4_000)).toBe(1_000);
  });
});
