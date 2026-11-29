import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@/lib/daily';
import { games } from '@/lib/registry';
import {
  applyRoll,
  BOARD_VERSION,
  dailyBoard,
  DEFAULT_RULES,
  effectTarget,
  focusBox,
  generateBoard,
  isBackward,
  layoutBoard,
  LENGTHS,
  MAX_AGAIN,
  newGame,
  nextPlayer,
  NO_BACK_NEAR_GOAL,
  normalizeRules,
  rollDie,
  simulate,
  uint32From,
  type Board,
  type EffectKind,
  type LengthId,
  type State,
} from '@/lib/sugoroku';

/**
 * すごろく（docs/features/game-sugoroku.md の「テスト」）
 */

/** 効果を手で置いた盤（テストの局面づくり用） */
function boardWith(size: number, effects: Record<number, EffectKind> = {}): Board {
  const squares = Array.from({ length: size + 1 }, (_, i) => ({ effect: effects[i] ?? null, picture: null }));
  return { length: 'short', theme: 'shogatsu', size, squares };
}

function at(state: State, positions: number[]): State {
  return { ...state, positions };
}

describe('盤の生成', () => {
  for (const len of LENGTHS) {
    it(`${len.label}（${len.size}マス）：シード100個で、効果マスの行き先が盤の中で効果マスでない`, () => {
      for (let seed = 0; seed < 100; seed++) {
        for (const mean of [false, true]) {
          const board = generateBoard(mulberry32(seed), len.id, seed % 2 ? 'doubutsu' : 'shogatsu', { mean });
          expect(board.squares).toHaveLength(len.size + 1);
          expect(board.squares[0].effect).toBeNull();
          expect(board.squares[len.size].effect).toBeNull();
          let count = 0;
          board.squares.forEach((sq, i) => {
            if (!sq.effect) return;
            count++;
            const target = effectTarget(sq.effect, i);
            if (target === null) return;
            expect(target).toBeGreaterThanOrEqual(0);
            expect(target).toBeLessThan(len.size);
            expect(board.squares[target].effect, `seed ${seed} ${i}→${target}`).toBeNull();
          });
          // 効果マスはおよそ3割
          expect(count / (len.size - 1)).toBeGreaterThan(0.2);
          expect(count / (len.size - 1)).toBeLessThan(0.36);
        }
      }
    });

    it(`${len.label}：ゴールの直前${NO_BACK_NEAR_GOAL}マスに「もどる」が無い`, () => {
      for (let seed = 0; seed < 100; seed++) {
        const board = generateBoard(mulberry32(seed), len.id, 'shogatsu', { mean: true });
        for (let i = len.size - NO_BACK_NEAR_GOAL; i < len.size; i++) {
          const e = board.squares[i].effect;
          expect(e !== null && isBackward(e), `seed ${seed} square ${i}`).toBe(false);
        }
      }
    });
  }

  it('「ふりだしにもどる」は「いじわるマスあり」のときだけ', () => {
    for (let seed = 0; seed < 50; seed++) {
      const kind = generateBoard(mulberry32(seed), 'normal', 'shogatsu', { mean: false }).squares.map((s) => s.effect);
      expect(kind).not.toContain('start');
      const mean = generateBoard(mulberry32(seed), 'normal', 'shogatsu', { mean: true }).squares.map((s) => s.effect);
      expect(mean).toContain('start');
    }
  });

  it('効果マスでないマスには、その絵柄の絵がある', () => {
    const board = generateBoard(mulberry32(3), 'normal', 'doubutsu');
    for (let i = 1; i < board.size; i++) {
      const sq = board.squares[i];
      if (sq.effect) expect(sq.picture).toBeNull();
      else expect(['neko', 'inu', 'usagi', 'kuma', 'kaeru', 'tori']).toContain(sq.picture);
    }
  });

  it('同じシードで同じ盤', () => {
    expect(generateBoard(mulberry32(9), 'long', 'shogatsu')).toEqual(generateBoard(mulberry32(9), 'long', 'shogatsu'));
  });

  it('今日の盤：同じ日付で同じ盤、違う日付で違う盤', () => {
    const opts = { mean: false };
    expect(dailyBoard('normal', 'shogatsu', opts, '2026-12-25')).toEqual(dailyBoard('normal', 'shogatsu', opts, '2026-12-25'));
    expect(dailyBoard('normal', 'shogatsu', opts, '2026-12-25')).not.toEqual(dailyBoard('normal', 'shogatsu', opts, '2026-12-26'));
  });

  it('今日の盤の版は定数（盤の作り方を変えたら上げる）', () => {
    expect(BOARD_VERSION).toBe(1);
  });
});

describe('サイコロ', () => {
  it('60,000回ふって、各目が 10,000 ± 4% に入る（固定シード）', () => {
    const next = uint32From(mulberry32(2026));
    const counts = Array(7).fill(0);
    for (let i = 0; i < 60000; i++) counts[rollDie(next)]++;
    expect(counts[0]).toBe(0);
    for (let face = 1; face <= 6; face++) {
      expect(counts[face]).toBeGreaterThanOrEqual(9600);
      expect(counts[face]).toBeLessThanOrEqual(10400);
    }
  });

  it('棄却法：6で割り切れない端数の範囲の値は捨てて引き直す', () => {
    const values = [2 ** 32 - 1, 2 ** 32 - 2, 7];
    const next = () => values.shift() as number;
    expect(rollDie(next)).toBe((7 % 6) + 1);
    expect(values).toHaveLength(0);
  });

  it('0 は 1、5 は 6', () => {
    expect(rollDie(() => 0)).toBe(1);
    expect(rollDie(() => 5)).toBe(6);
  });
});

describe('ルール', () => {
  it('「ぴったり」を選ぶとサイコロは1個に固定される', () => {
    expect(normalizeRules({ finish: 'exact', dice: 2, end: 'all' }).dice).toBe(1);
    expect(normalizeRules({ finish: 'over', dice: 2, end: 'all' }).dice).toBe(2);
    expect(newGame(boardWith(20), 2, { finish: 'exact', dice: 2, end: 'all' }).rules.dice).toBe(1);
  });

  it('既定は サイコロ1個・こえてもOK・全員ゴールまで', () => {
    expect(DEFAULT_RULES).toEqual({ finish: 'over', dice: 1, end: 'all' });
  });
});

describe('applyRoll', () => {
  it('ふつうに進む（1マスずつの道すじつき）', () => {
    const { state, move } = applyRoll(newGame(boardWith(20), 2), 4);
    expect(state.positions).toEqual([4, 0]);
    expect(move.steps).toEqual([1, 2, 3, 4]);
    expect(state.current).toBe(0);
  });

  it('「こえてもOK」はゴールを越えたらゴールで止まる', () => {
    const s = at(newGame(boardWith(20), 2), [18, 0]);
    const { state, move } = applyRoll(s, 6);
    expect(state.positions[0]).toBe(20);
    expect(move.steps).toEqual([19, 20]);
    expect(move.goal).toBe(true);
    expect(state.ranking[0]).toBe(0);
  });

  it('「ぴったり」は余った目だけ戻る（3マス手前から5 → ゴールで折り返して2マス戻る）', () => {
    const s = at(newGame(boardWith(20), 2, { ...DEFAULT_RULES, finish: 'exact' }), [17, 0]);
    const { state, move } = applyRoll(s, 5);
    expect(move.steps).toEqual([18, 19, 20, 19, 18]);
    expect(move.bounced).toBe(true);
    expect(state.positions[0]).toBe(18);
    expect(move.goal).toBe(false);
  });

  it('「ぴったり」でちょうどならゴール', () => {
    const s = at(newGame(boardWith(20), 2, { ...DEFAULT_RULES, finish: 'exact' }), [17, 0]);
    expect(applyRoll(s, 3).move.goal).toBe(true);
  });

  it('効果は止まったときに1回だけ（すすむ・もどる・ふりだし）', () => {
    const board = boardWith(20, { 3: 'forward2', 8: 'back2', 12: 'start', 15: 'forward3' });
    const g = newGame(board, 2);
    expect(applyRoll(g, 3).move).toMatchObject({ effect: 'forward2', effectSteps: [4, 5], to: 5 });
    expect(applyRoll(at(g, [5, 0]), 3).move).toMatchObject({ effect: 'back2', effectSteps: [7, 6], to: 6 });
    expect(applyRoll(at(g, [10, 0]), 2).move).toMatchObject({ effect: 'start', effectSteps: [0], to: 0 });
    expect(applyRoll(at(g, [14, 0]), 1).move).toMatchObject({ effect: 'forward3', to: 18 });
    // 通り過ぎただけでは効かない
    expect(applyRoll(g, 4).move).toMatchObject({ effect: null, to: 4 });
  });

  it('「1回やすみ」は1回だけ番が飛び、やすみが解ける', () => {
    const board = boardWith(20, { 2: 'rest' });
    let s = applyRoll(newGame(board, 2), 2).state;
    expect(s.resting).toEqual([true, false]);
    s = nextPlayer(s).state;
    expect(s.current).toBe(1);
    s = applyRoll(s, 1).state;
    const n = nextPlayer(s);
    expect(n.skipped).toEqual([0]);
    expect(n.state.current).toBe(1);
    expect(n.state.resting).toEqual([false, false]);
    // 次は0番に戻る
    s = nextPlayer(applyRoll(n.state, 1).state).state;
    expect(s.current).toBe(0);
  });

  it('「もう1回」は同じ人がもう1回ふる。連続2回まで（3回目は効果なしで番を回す）', () => {
    const board = boardWith(20, { 1: 'again', 2: 'again', 3: 'again' });
    let s = newGame(board, 2);
    for (let i = 1; i <= MAX_AGAIN; i++) {
      const r = applyRoll(s, 1);
      expect(r.move.effect).toBe('again');
      s = nextPlayer(r.state).state;
      expect(s.current).toBe(0);
    }
    const third = applyRoll(s, 1);
    expect(third.move.effect).toBeNull();
    s = nextPlayer(third.state).state;
    expect(s.current).toBe(1);
    expect(s.againStreak).toBe(0);
  });

  it('ゴールした人は飛ばす。1人を残して全員ゴールで終わり、残った人が最下位', () => {
    let s = at(newGame(boardWith(20), 3), [19, 0, 19]);
    s = nextPlayer(applyRoll(s, 1).state).state; // 0番ゴール
    expect(s.current).toBe(1);
    s = nextPlayer(applyRoll(s, 1).state).state;
    expect(s.current).toBe(2);
    const r = applyRoll(s, 1).state; // 2番ゴール → 残り1人
    expect(r.over).toBe(true);
    expect(r.ranking).toEqual([0, 2, 1]);
  });

  it('「1位で終了」は最初の1人がゴールしたら終わる', () => {
    const s = at(newGame(boardWith(20), 3, { ...DEFAULT_RULES, end: 'first' }), [0, 19, 0]);
    const r = applyRoll({ ...s, current: 1 }, 2).state;
    expect(r.over).toBe(true);
    expect(r.ranking).toEqual([1]);
  });

  it('終わったあとはふれない', () => {
    const s = at(newGame(boardWith(20), 1), [19]);
    const r = applyRoll(s, 1).state;
    expect(r.over).toBe(true);
    expect(() => applyRoll(r, 1)).toThrow();
  });
});

describe('シミュレーション（各長さ 1,000 ゲーム・固定シード）', () => {
  const targets: Record<LengthId, [number, number]> = { short: [5, 8], normal: [10, 14], long: [15, 20] };

  for (const len of LENGTHS) {
    it(`${len.label}：既定の遊び方で1人あたりの平均手番数が ${targets[len.id].join('〜')} に入る`, () => {
      const rand = mulberry32(100 + len.size);
      const next = uint32From(mulberry32(len.size));
      let sum = 0;
      for (let g = 0; g < 1000; g++) {
        const board = generateBoard(rand, len.id, 'shogatsu');
        const { finished, state } = simulate(board, 1, DEFAULT_RULES, next, 200);
        expect(finished).toBe(true);
        sum += state.turns[0];
      }
      const avg = sum / 1000;
      expect(avg).toBeGreaterThanOrEqual(targets[len.id][0]);
      expect(avg).toBeLessThanOrEqual(targets[len.id][1]);
    });

    it(`${len.label}：どの遊び方でも、1人 200 手番の上限までに全員がゴールする`, () => {
      const rand = mulberry32(7 + len.size);
      const next = uint32From(mulberry32(31 + len.size));
      const variants = [
        { finish: 'over', dice: 2 },
        { finish: 'exact', dice: 1 },
      ] as const;
      for (let g = 0; g < 1000; g++) {
        const v = variants[g % 2];
        const board = generateBoard(rand, len.id, 'doubutsu', { mean: g % 4 < 2 });
        const { finished } = simulate(board, 4, { ...v, end: 'all' }, next, 200);
        expect(finished).toBe(true);
      }
    });
  }

  it('サイコロ2個なら手番はほぼ半分', () => {
    const rand = mulberry32(5);
    const next = uint32From(mulberry32(6));
    let one = 0;
    let two = 0;
    for (let g = 0; g < 500; g++) {
      const board = generateBoard(rand, 'normal', 'shogatsu');
      one += simulate(board, 1, DEFAULT_RULES, next).state.turns[0];
      two += simulate(board, 1, { ...DEFAULT_RULES, dice: 2 }, next).state.turns[0];
    }
    expect(two / one).toBeGreaterThan(0.4);
    expect(two / one).toBeLessThan(0.65);
  });
});

describe('盤の配置', () => {
  it('くねくね道：隣り合うマスはいつも上下左右に1つずれ', () => {
    for (const len of LENGTHS) {
      const { cells, rows } = layoutBoard(len.size, len.cols);
      expect(cells).toHaveLength(len.size + 1);
      for (let i = 1; i < cells.length; i++) {
        const d = Math.abs(cells[i].col - cells[i - 1].col) + Math.abs(cells[i].row - cells[i - 1].row);
        expect(d).toBe(1);
      }
      for (const c of cells) {
        expect(c.row).toBeLessThan(rows);
        expect(c.col).toBeLessThan(len.cols);
      }
      // 縦長（A4 縦に収める）
      expect(rows).toBeGreaterThanOrEqual(len.cols - 1);
    }
  });

  it('「コマに寄る」の範囲は盤からはみ出さない', () => {
    const { rows } = layoutBoard(60, 7);
    for (const cell of [{ col: 0, row: 0 }, { col: 6, row: 8 }, { col: 3, row: 4 }]) {
      const box = focusBox(cell, 7, rows);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(7);
      expect(box.y + box.h).toBeLessThanOrEqual(rows);
      expect(cell.col).toBeGreaterThanOrEqual(box.x);
      expect(cell.row).toBeGreaterThanOrEqual(box.y);
    }
  });
});

describe('ページ', () => {
  const page = readFileSync(new URL('../app/sugoroku/page.tsx', import.meta.url), 'utf8');
  const gameSrc = readFileSync(new URL('../app/sugoroku/Game.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

  it('registry に wip・genre board で載っている（公開は別PR）', () => {
    const entry = games.find((g) => g.slug === 'sugoroku');
    expect(entry?.genre).toBe('board');
    expect(entry?.stage).not.toBe('public');
  });

  it("metadata に robots: robotsFor('sugoroku')", () => {
    expect(page).toContain("robots: robotsFor('sugoroku')");
  });

  it('計測は既存の trackToolUse（start-{長さ}・finish・print）。名前・出目は送らない', () => {
    expect(gameSrc).toContain("trackToolUse('sugoroku', `start-${length}`)");
    expect(gameSrc).toContain("trackToolUse('sugoroku', 'finish')");
    expect(gameSrc).toContain("trackToolUse('sugoroku', 'print')");
    expect(gameSrc).not.toMatch(/gtag\(/);
    const calls = [...gameSrc.matchAll(/trackToolUse\(([^)]*)\)/g)].map((m) => m[1]);
    for (const c of calls) expect(c).not.toMatch(/name|roll/i);
  });

  it('サイコロは crypto.getRandomValues から（Math.random を使わない）', () => {
    expect(gameSrc).toContain('cryptoUint32');
    expect(gameSrc).not.toMatch(/rollDie\(\s*uint32From\(Math\.random/);
  });

  it('出目と残りマスを aria-live で読み上げる', () => {
    expect(gameSrc).toContain('aria-live="polite"');
    expect(gameSrc).toContain('ゴールまであと');
  });

  it('印刷物に hasokon.com/games/sugoroku/ を入れる', () => {
    expect(gameSrc).toContain('hasokon.com/games/sugoroku/');
  });

  it('印刷：@page を書かない・すごろく専用のセレクタ・2枚目は改ページ・迷路のルールは別のまま', () => {
    expect(css).not.toMatch(/@page\s*\{/);
    expect(gameSrc).toContain('data-print="sg-sheet"');
    const start = css.indexOf("body:has([data-print='sg-sheet'])");
    expect(start).toBeGreaterThan(0);
    const block = css.slice(start, css.indexOf('/* 狭い画面（すごろく）'));
    expect(block).not.toContain('mz-');
    expect(block).toMatch(/\.sg-page-parts[^{]*\{[^}]*break-before:\s*page/);
    // 迷路の印刷のルールはそのまま残っている
    expect(css).toContain("body:has([data-print='mz-sheet'])");
  });

  it('60マスで自動で寄るのは人の番だけ・動きを減らす設定では寄らない', () => {
    const effect = gameSrc.slice(gameSrc.indexOf('// 自動で寄る'));
    expect(effect).toContain('isCpu');
    expect(effect).toContain('shortAnim');
  });

  it('番の表示は2行で固定し、「あと◯マス」を名前と別の行に置く（2行目が半分で切れた回帰。#570 のレビュー）', () => {
    expect(gameSrc).toContain('<span className="sg-line sg-sub">ゴールまで あと');
    const rule = css.slice(css.indexOf('.sg-status {'), css.indexOf('}', css.indexOf('.sg-status {')));
    expect(rule).not.toContain('max-height');
    expect(rule).toMatch(/height:\s*56px/);
    // 名前だけを … で切る（「あと◯マス」は切らない）
    expect(css).toMatch(/\.sg-name \{[^}]*text-overflow:\s*ellipsis/);
  });

  it('狭い画面では、名前の行を2段に分ける（360px で色・形の選択が枠からはみ出した回帰）', () => {
    const narrow = css.slice(css.indexOf('/* 狭い画面（すごろく）'));
    expect(narrow).toMatch(/\.sg-seat \{[^}]*flex-wrap:\s*wrap/);
  });

  it('同じ色・同じ形は2人で選べない（選ぶと持っていた人と入れ替わる）', () => {
    expect(gameSrc).toContain('swapPick(prev, i, e.target.value as Color)');
    expect(gameSrc).toContain('swapPick(prev, i, e.target.value as Shape)');
  });

  it('展開図：切る線は実線（外形1本）、折る線は点線', () => {
    expect(gameSrc).toContain('className="sg-cut" d={NET_OUTLINE}');
    expect(gameSrc).toContain('className="sg-fold" d={NET_FOLDS}');
    const cut = css.slice(css.indexOf("[data-print='sg-sheet'] .sg-cut {"));
    expect(cut.slice(0, cut.indexOf('}'))).not.toContain('dasharray');
    const fold = css.slice(css.indexOf("[data-print='sg-sheet'] .sg-fold {"));
    expect(fold.slice(0, fold.indexOf('}'))).toContain('dasharray');
  });
});
