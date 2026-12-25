import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  cageCombinations,
  cageEdges,
  cageIndexMap,
  comboStillPossible,
  countKillerSolutions,
  DAILY_VERSION,
  dailyIndex,
  DIFFICULTIES,
  EASY_MIN_GIVENS,
  findKillerConflicts,
  formatCombo,
  generateKiller,
  isConnected,
  isKillerComplete,
  MEMO_TOP_RATIO,
  memoRects,
  PACK_CHUNK,
  PACK_FILES,
  PACK_SIZE,
  packDifficulty,
  packIndexFor,
  packLocation,
  packPuzzle,
  partitionCages,
  rectsOverlap,
  solveLogically,
  SUM_FONT_MIN_PX,
  VALUE_TOP_RATIO,
  valueRect,
  sumLabelRect,
  unpackPuzzle,
  UNITS,
  type Cage,
  type KillerPuzzle,
  type PackedPuzzle,
} from '@/lib/tashizan-nanpre';
import { generateSolved } from '@/lib/nanpre';
import { localDateKey, mulberry32 } from '@/lib/daily';

/** 仕様: docs/features/game-tashizan-nanpre.md の「テスト」 */

const libDir = fileURLToPath(new URL('../lib/', import.meta.url));
const packDir = `${libDir}tashizan-nanpre/`;
const appDir = fileURLToPath(new URL('../app/', import.meta.url));

const packFiles = readdirSync(packDir)
  .filter((f) => f.endsWith('.json'))
  .sort();
const pack: KillerPuzzle[] = packFiles.flatMap((f) =>
  (JSON.parse(readFileSync(`${packDir}${f}`, 'utf8')) as PackedPuzzle[]).map(unpackPuzzle),
);

/** 盤とケージの条件（行・列・ブロック・ケージ）をすべて見る */
function assertValidSolution(p: KillerPuzzle) {
  for (const unit of UNITS) {
    expect(new Set(unit.map((i) => p.solution[i])).size).toBe(9);
  }
  for (const cage of p.cages) {
    const vals = cage.cells.map((c) => p.solution[c]);
    expect(new Set(vals).size).toBe(vals.length);
    expect(vals.reduce((a, b) => a + b, 0)).toBe(cage.sum);
  }
  expect(isKillerComplete(p.solution, p.cages)).toBe(true);
}

/** ケージは2〜5マス・つながっている・数字の重複なし・全81マスがちょうど1つのケージに属する */
function assertValidCages(cages: readonly Cage[], solution: number[], maxSize = 5) {
  const owner = new Array(81).fill(0);
  for (const cage of cages) {
    expect(cage.cells.length).toBeGreaterThanOrEqual(2);
    expect(cage.cells.length).toBeLessThanOrEqual(maxSize);
    expect(isConnected(cage.cells)).toBe(true);
    const vals = cage.cells.map((c) => solution[c]);
    expect(new Set(vals).size).toBe(vals.length);
    for (const c of cage.cells) owner[c] += 1;
  }
  expect(owner.every((n) => n === 1)).toBe(true);
}

describe('合計の組み合わせ', () => {
  it('3マスで7 → {1,2,4} の1通り', () => {
    expect(cageCombinations(3, 7)).toEqual([[1, 2, 4]]);
  });
  it('2マスで10 → 4通り（5,5 は重複なので出さない）', () => {
    expect(cageCombinations(2, 10)).toEqual([
      [1, 9],
      [2, 8],
      [3, 7],
      [4, 6],
    ]);
  });
  it('9マスで45 → 1〜9', () => {
    expect(cageCombinations(9, 45)).toEqual([[1, 2, 3, 4, 5, 6, 7, 8, 9]]);
  });
  it('作れない合計は空', () => {
    expect(cageCombinations(2, 2)).toEqual([]);
    expect(cageCombinations(2, 18)).toEqual([]);
    expect(cageCombinations(3, 5)).toEqual([]);
  });
  it('4マスで20 は12通り（帯を横スクロールにする例）', () => {
    expect(cageCombinations(4, 20)).toHaveLength(12);
  });
  it('返した配列を書き換えても次の呼び出しに影響しない', () => {
    cageCombinations(3, 7)[0].push(99);
    expect(cageCombinations(3, 7)).toEqual([[1, 2, 4]]);
  });
  it('文字にすると {1,2,4}、入れた数字と合わない組み合わせは「あり得ない」', () => {
    expect(formatCombo([1, 2, 4])).toBe('{1,2,4}');
    expect(comboStillPossible([1, 9], [9])).toBe(true);
    expect(comboStillPossible([2, 8], [9])).toBe(false);
    expect(comboStillPossible([2, 8], [])).toBe(true);
  });
});

describe('ケージ分割', () => {
  it('2〜maxマス・つながり・重複なし・全マスを覆う', () => {
    const rng = mulberry32(11);
    let made = 0;
    for (let k = 0; k < 20; k += 1) {
      const solution = generateSolved(rng);
      const cages = partitionCages(solution, 4, rng);
      if (!cages) continue;
      made += 1;
      assertValidCages(cages, solution, 4);
    }
    expect(made).toBeGreaterThan(10);
  });

  it('ケージの境界：同じケージの隣は境界なし、盤の端は境界あり', () => {
    const cages: Cage[] = [{ cells: [0, 1], sum: 3 }];
    const map = cageIndexMap(cages);
    expect(cageEdges(map, 0)).toEqual({ top: true, right: false, bottom: true, left: true });
    expect(cageEdges(map, 1)).toEqual({ top: true, right: true, bottom: true, left: false });
  });
});

describe('生成（その場で作る問題）', () => {
  for (const d of ['easy', 'normal', 'hard'] as const) {
    it(`${DIFFICULTIES[d].label}：唯一解で、手筋だけで解ける`, () => {
      const rng = mulberry32(100 + d.length);
      for (let k = 0; k < 3; k += 1) {
        const p = generateKiller(d, rng);
        expect(p.difficulty).toBe(d);
        assertValidSolution(p);
        assertValidCages(p.cages, p.solution, DIFFICULTIES[d].maxCage);
        expect(countKillerSolutions(p.cages, p.givens)).toBe(1);
        const res = solveLogically(p.cages, p.givens, d === 'hard' ? 3 : 2);
        expect(res.solved).toBe(true);
        expect(res.board).toEqual(p.solution);
        const givens = p.givens.filter((v) => v !== 0).length;
        if (d === 'easy') expect(givens).toBeGreaterThanOrEqual(EASY_MIN_GIVENS);
        else expect(givens).toBe(0);
        // 与えた数字は答えと一致する
        p.givens.forEach((v, i) => {
          if (v) expect(v).toBe(p.solution[i]);
        });
      }
    }, 60000);
  }

  it('同じ種なら同じ問題', () => {
    const a = generateKiller('normal', mulberry32(5));
    const b = generateKiller('normal', mulberry32(5));
    expect(packPuzzle(a)).toEqual(packPuzzle(b));
  });
});

describe('解の数え方と手筋の判定器', () => {
  it('入れ替えられる長方形（x,y / y,x）が残ると複数解になり、手筋でも解けない', () => {
    // 隣り合う2行×（別のブロックの）2列の長方形で、ケージを縦に2マスずつ取ると、
    // x と y を入れ替えても合計も行・列・ブロックの条件も変わらない
    for (let seed = 1; seed < 50; seed += 1) {
      const sol = generateSolved(mulberry32(seed));
      for (let r1 = 0; r1 < 9; r1 += 1) {
        for (const r2 of [r1 + 1]) {
          if (r2 > 8 || Math.floor(r1 / 3) !== Math.floor(r2 / 3)) continue;
          for (let c1 = 0; c1 < 9; c1 += 1) for (let c2 = c1 + 1; c2 < 9; c2 += 1) {
            if (Math.floor(c1 / 3) === Math.floor(c2 / 3)) continue;
            const a = r1 * 9 + c1;
            const b = r1 * 9 + c2;
            const c = r2 * 9 + c1;
            const d = r2 * 9 + c2;
            if (sol[a] !== sol[d] || sol[b] !== sol[c]) continue;
            const cages: Cage[] = [
              { cells: [a, c], sum: sol[a] + sol[c] },
              { cells: [b, d], sum: sol[b] + sol[d] },
            ];
            const givens = sol.map((v, i) => ([a, b, c, d].includes(i) ? 0 : v));
            expect(countKillerSolutions(cages, givens)).toBe(2);
            expect(solveLogically(cages, givens).solved).toBe(false);
            // 1マス与えれば1通り
            givens[a] = sol[a];
            expect(countKillerSolutions(cages, givens)).toBe(1);
            return;
          }
        }
      }
    }
    throw new Error('長方形が見つからない');
  });

  it('矛盾する数字を与えると解なし', () => {
    const p = generateKiller('easy', mulberry32(4));
    const givens = [...p.givens];
    givens[0] = 5;
    givens[1] = 5;
    expect(countKillerSolutions(p.cages, givens)).toBe(0);
  });

  it('合計が合わない（作れない）ケージがあると解なし', () => {
    const p = generateKiller('easy', mulberry32(9));
    const broken = p.cages.map((c, k) => (k === 0 ? { ...c, sum: c.sum + 50 } : c));
    expect(countKillerSolutions(broken, p.givens)).toBe(0);
  });
});

describe('入力中の判定', () => {
  const p = generateKiller('easy', mulberry32(21));

  it('答えどおりなら矛盾なし・完成', () => {
    const c = findKillerConflicts(p.solution, p.cages);
    expect(c.cells.size).toBe(0);
    expect(c.cages.size).toBe(0);
    expect(isKillerComplete(p.solution, p.cages)).toBe(true);
  });

  it('ケージの中の重複は、そのマスとケージを赤くする', () => {
    const cage = p.cages.find((c) => c.cells.length >= 2)!;
    const board = new Array(81).fill(0);
    board[cage.cells[0]] = 1;
    board[cage.cells[1]] = 1;
    const k = p.cages.indexOf(cage);
    const c = findKillerConflicts(board, p.cages);
    expect(c.cells.has(cage.cells[0])).toBe(true);
    expect(c.cells.has(cage.cells[1])).toBe(true);
    expect(c.cages.has(k)).toBe(true);
  });

  it('全部入って合計が違えばケージを赤く、途中で合計に届いたら赤く', () => {
    const board = [...p.solution];
    const cage = p.cages[0];
    const k = 0;
    // 1マスだけ別の数字に（行の重複も出るが、ケージの合計違いを見る）
    board[cage.cells[0]] = (board[cage.cells[0]] % 9) + 1;
    expect(findKillerConflicts(board, p.cages).cages.has(k)).toBe(true);
    expect(isKillerComplete(board, p.cages)).toBe(false);

    const partial = new Array(81).fill(0);
    partial[cage.cells[0]] = Math.min(9, cage.sum);
    if (cage.sum <= 9) expect(findKillerConflicts(partial, p.cages).cages.has(k)).toBe(true);
  });

  it('空きがあれば完成ではない', () => {
    const board = [...p.solution];
    board[40] = 0;
    expect(isKillerComplete(board, p.cages)).toBe(false);
  });
});

describe('問題集（今日の1問）', () => {
  it(`${PACK_SIZE}問ある（${PACK_CHUNK}問ずつ ${PACK_FILES} ファイル）`, () => {
    expect(packFiles).toHaveLength(PACK_FILES);
    expect(pack).toHaveLength(PACK_SIZE);
  });

  it('すべて唯一解で、完成盤が行・列・ブロック・ケージの条件を満たす', () => {
    pack.forEach((p, i) => {
      assertValidSolution(p);
      assertValidCages(p.cages, p.solution);
      expect(p.difficulty, `${i}`).toBe(packDifficulty(i));
      expect(countKillerSolutions(p.cages, p.givens), `問題 ${i}`).toBe(1);
    });
  }, 300000);

  it('手筋の判定器が全問を当て推量なしで解く（むずかしいは45の法則まで、ほかは組み合わせまで）', () => {
    pack.forEach((p, i) => {
      const res = solveLogically(p.cages, p.givens, p.difficulty === 'hard' ? 3 : 2);
      expect(res.solved, `問題 ${i}`).toBe(true);
      expect(res.board).toEqual(p.solution);
    });
  }, 300000);

  it('むずかしいの全問は 45 の法則が要る（組み合わせまででは解けない）', () => {
    const hard = pack.filter((p) => p.difficulty === 'hard');
    expect(hard.length).toBeGreaterThan(100);
    for (const p of hard) {
      expect(solveLogically(p.cages, p.givens, 2).solved).toBe(false);
      expect(p.givens.every((v) => v === 0)).toBe(true);
    }
  }, 300000);

  it('保存形を往復しても同じ問題', () => {
    for (const p of pack.slice(0, 30)) expect(unpackPuzzle(packPuzzle(p))).toEqual(p);
  });

  it('分割ファイル1本は 16KB 以下', () => {
    for (const f of packFiles) {
      expect(statSync(`${packDir}${f}`).size, f).toBeLessThanOrEqual(16 * 1024);
    }
  });

  it('packs.ts は全ファイルを文字列のパスで動的 import する', () => {
    const src = readFileSync(`${packDir}packs.ts`, 'utf8');
    for (const f of packFiles) expect(src).toContain(`import('./${f}')`);
  });

  it('ページの初回 JS に問題集が入らない（JSON を静的に import しない）', () => {
    const sources = [
      `${libDir}tashizan-nanpre.ts`,
      `${packDir}packs.ts`,
      `${appDir}tashizan-nanpre/Game.tsx`,
      `${appDir}tashizan-nanpre/page.tsx`,
      `${appDir}tashizan-nanpre/gen.worker.ts`,
    ];
    for (const file of sources) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/^import[^;]*\.json['"]/m);
    }
  });

  it('同じ DateKey → 同じ問題。日付は localDateKey で作る', () => {
    const key = localDateKey(new Date(2026, 11, 25, 0, 30));
    expect(key).toBe('2026-12-25');
    expect(dailyIndex(key)).toBe(dailyIndex('2026-12-25'));
    expect(dailyIndex(key)).toBeGreaterThanOrEqual(0);
    expect(dailyIndex(key)).toBeLessThan(PACK_SIZE);
    const Game = readFileSync(`${appDir}tashizan-nanpre/Game.tsx`, 'utf8');
    expect(Game).toContain('localDateKey()');
    expect(Game).not.toContain('toISOString');
  });

  it('DAILY_VERSION を上げると番号が変わる', () => {
    const keys = ['2026-12-25', '2026-12-26', '2027-01-01', '2027-02-15'];
    const changed = keys.filter((k) => dailyIndex(k, DAILY_VERSION) !== dailyIndex(k, DAILY_VERSION + 1));
    expect(changed.length).toBeGreaterThan(0);
  });

  it('1年を過ぎても番号は範囲内（日付の連番にしない）', () => {
    const seen = new Set<number>();
    for (let d = 0; d < 800; d += 1) {
      const idx = dailyIndex(localDateKey(new Date(2027, 0, 1 + d)));
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(PACK_SIZE);
      seen.add(idx);
    }
    expect(seen.size).toBeGreaterThan(200);
  });

  it('控えの番号は指定した難易度の問題を指す', () => {
    const rng = mulberry32(1);
    for (const d of ['easy', 'normal', 'hard'] as const) {
      for (let k = 0; k < 50; k += 1) {
        const idx = packIndexFor(d, rng);
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(PACK_SIZE);
        expect(packDifficulty(idx)).toBe(d);
      }
    }
    expect(packIndexFor('hard', () => 0.999999)).toBeLessThan(PACK_SIZE);
  });

  it('番号 → ファイルと位置', () => {
    expect(packLocation(0)).toEqual({ file: 0, offset: 0 });
    expect(packLocation(29)).toEqual({ file: 0, offset: 29 });
    expect(packLocation(30)).toEqual({ file: 1, offset: 0 });
    expect(packLocation(PACK_SIZE - 1).file).toBe(PACK_FILES - 1);
  });
});

describe('マスの中の描き分け（390 幅でマスは約 40px）', () => {
  it('合計の文字（2桁）とメモの1段目の矩形が重ならない', () => {
    for (const cell of [36, 40, 44, 50]) {
      // マスの数字は clamp(0.95rem, 4vw, 1.35rem)。390 幅で 15.6px
      const label = sumLabelRect(cell, 15.6, 2);
      expect(label.h).toBeGreaterThanOrEqual(SUM_FONT_MIN_PX);
      const memo = memoRects(cell, true);
      for (const r of memo.slice(0, 3)) expect(rectsOverlap(label, r), `${cell}px`).toBe(false);
    }
  });

  it('合計の文字（2桁）とマスの数字が重ならず、数字はマスに収まる（iPhone SE 29px 〜 PC 51px）', () => {
    // [マスの大きさ, マスの数字の font-size]。数字は clamp(0.95rem, 4vw, 1.35rem)
    const cases: Array<[number, number]> = [
      [29, 15.2], // iPhone SE（320 幅）で横幅いっぱい
      [37, 15.6], // iPhone 13（390 幅）
      [39, 16.5], // Pixel 7（412 幅）
      [40, 21.6], // 1366×768
      [51, 21.6], // 1440×900
    ];
    for (const [cell, font] of cases) {
      const label = sumLabelRect(cell, font, 2);
      // 実測では 2桁の合計の箱は右端 15px・下端 11px（左右の余白 1px を含む）
      const measured = { x: 2, y: 1, w: 13, h: 10 };
      const value = valueRect(cell, font);
      expect(rectsOverlap(label, value), `${cell}px`).toBe(false);
      expect(rectsOverlap(measured, value), `${cell}px 実測の箱`).toBe(false);
      expect(value.y + value.h, `${cell}px`).toBeLessThanOrEqual(cell);
    }
  });

  it('合計の無いマスはメモを上から並べる（重なる相手がいない）', () => {
    expect(memoRects(40, false)[0].y).toBe(0);
    expect(memoRects(40, true)[0].y).toBeCloseTo(40 * MEMO_TOP_RATIO);
  });

  it('CSS が同じ値を使う（合計は max(9px, 0.24em)、メモは上 30% を空ける、点線は内側 3px）', () => {
    const css = readFileSync(`${appDir}globals.css`, 'utf8');
    const block = (sel: string) => {
      const at = css.indexOf(`${sel} {`);
      expect(at, sel).toBeGreaterThan(-1);
      return css.slice(at, css.indexOf('}', at));
    };
    expect(block('.tn-sum')).toContain('font-size: max(9px, 0.24em)');
    expect(block('.tn-sum')).toContain('top: 1px');
    expect(block('.tn-memo.has-sum')).toContain(`top: ${MEMO_TOP_RATIO * 100}%`);
    expect(block('.tn-cell')).toContain(`padding: ${VALUE_TOP_RATIO * 100}% 0 0`);
    expect(block('.tn-cage')).toContain('1px dotted');
    expect(css).toContain('.tn-cage.ct { top: 3px;');
    // 組み合わせの帯は固定の高さで横スクロール（盤を動かさない）
    const combos = block('.tn-combos');
    expect(combos).toContain('height: 28px');
    expect(combos).toContain('overflow-x: auto');
    expect(combos).not.toContain('min-height');
  });

  it('狭い画面（600px 以下）では盤を高さに合わせず横幅いっぱいにする（#670 のレビュー指摘）', () => {
    // 高さに合わせると、ブラウザのバーがある iPhone 13（表示 390×664）で盤 224px・マス約24px になり、
    // 合計の文字と数字が重なった。`--chrome: 0px` で幅だけで決まるようにする
    const css = readFileSync(`${appDir}globals.css`, 'utf8');
    const at = css.indexOf('/* 足し算ナンプレの狭い画面。');
    expect(at).toBeGreaterThan(-1);
    const media = css.slice(css.indexOf('@media (max-width: 600px)', at));
    const rule = media.slice(media.indexOf('.tn-game {'), media.indexOf('}', media.indexOf('.tn-game {')));
    expect(rule).toContain('--chrome: 0px');
    // 盤の規則で max-width を書き直していない（共通の式が効く）
    const board = css.slice(css.indexOf('.tn-board {\n  display: grid'));
    expect(board.slice(0, board.indexOf('}'))).not.toContain('max-width');
  });
});
