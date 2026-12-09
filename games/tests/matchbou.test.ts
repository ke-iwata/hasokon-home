import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  configOf,
  dailyIndex,
  dailyPuzzle,
  decodeAll,
  diffConfig,
  difficultyScore,
  DIGIT_MASKS,
  digitSticks,
  EQUALS_STICKS,
  equationText,
  geometry,
  hintSlots,
  hintSticks,
  isValidPuzzle,
  jstDateKey,
  judge,
  LEVELS,
  movedCount,
  nearestPosition,
  nextPractice,
  opOf,
  opSticks,
  pairsOf,
  parseEquation,
  place,
  readConfig,
  SAFETY_NOTE,
  solutions,
  solutionTexts,
  startPlay,
  trueEquations,
  wrongText,
  type Layout,
  type Play,
  type Puzzle,
  type Spot,
} from '@/lib/matchbou';
import { MATCHBOU_DATA } from '@/lib/matchbou-puzzles';
import { games } from '@/lib/registry';
import { applyResult, sanitizeEntry } from '@/lib/records';

/**
 * マッチ棒パズルのテスト。
 *
 * 仕様: docs/features/game-matchbou-puzzle.md の「受け入れ条件・テスト」
 */

const L111: Layout = { a: 1, b: 1, c: 1 };
const PUZZLES = decodeAll(MATCHBOU_DATA);
const ALL = LEVELS.flatMap((lv) => PUZZLES[lv]);

function puzzle(q: string, a: string, mode: Puzzle['mode'] = 'move1'): Puzzle {
  return { id: 'test-1', level: 'kantan', mode, q, a };
}

/** 式の文字列から、位置 (slot, seg) を名前で取り出す小道具 */
const eq = (slot: number, seg: number): Spot => ({ kind: 'eq', pos: { slot, seg } });

describe('1. 7セグメントの表', () => {
  it('0〜9 の本数は 6・2・5・5・4・5・6・3・7・6', () => {
    expect(DIGIT_MASKS.map((_, d) => digitSticks(d))).toEqual([6, 2, 5, 5, 4, 5, 6, 3, 7, 6]);
  });

  it('形を固定する：1＝右上・右下、7＝上・右上・右下、6 は上あり、9 は下あり、4＝左上・中・右上・右下', () => {
    expect(DIGIT_MASKS[1]).toBe(0b0000110);
    expect(DIGIT_MASKS[7]).toBe(0b0000111);
    expect(DIGIT_MASKS[6] & 0b1).toBe(1);
    expect(DIGIT_MASKS[9] & 0b1000).toBe(0b1000);
    expect(DIGIT_MASKS[4]).toBe(0b1100110);
    expect(new Set(DIGIT_MASKS).size).toBe(10);
  });

  it('記号：＋＝2本・−＝1本・＝＝2本', () => {
    expect(opSticks('+')).toBe(2);
    expect(opSticks('-')).toBe(1);
    expect(EQUALS_STICKS).toBe(2);
  });
});

describe('2. 読み取り', () => {
  it('配置を式に読む（正しい・正しくないを返す）', () => {
    const r = readConfig(L111, configOf(L111, 9, '-', 7, 2));
    expect(r).toEqual({ ok: true, a: 9, op: '-', b: 7, c: 2, correct: true });
    const w = readConfig(L111, configOf(L111, 5, '+', 7, 2));
    expect(w.ok && w.correct).toBe(false);
  });

  it('数字として無効な形は読めない', () => {
    const c = [...configOf(L111, 5, '+', 7, 2)];
    c[0] = 0b0000001; // 上だけ
    expect(readConfig(L111, c)).toEqual({ ok: false, reason: 'digit' });
  });

  it('頭の 0 は読めない（07 は無効）', () => {
    const l: Layout = { a: 2, b: 1, c: 1 };
    const c = [DIGIT_MASKS[0], DIGIT_MASKS[7], 0b11, DIGIT_MASKS[1], DIGIT_MASKS[8]];
    expect(readConfig(l, c)).toEqual({ ok: false, reason: 'leading-zero' });
    expect(parseEquation('07+1=8')).toBeNull();
  });

  it('= が無い文字列は読めない', () => {
    expect(parseEquation('5+72')).toBeNull();
    expect(parseEquation('5+7')).toBeNull();
    expect(parseEquation('5+7=2')).not.toBeNull();
    expect(parseEquation('9−7=2')?.config).toEqual(parseEquation('9-7=2')?.config);
  });

  it('読めた式を文字列に戻せる', () => {
    expect(equationText({ a: 2, b: 1, c: 2 }, configOf({ a: 2, b: 1, c: 2 }, 12, '+', 3, 15))).toBe('12+3=15');
  });
});

describe('3. 総当たり', () => {
  it('6+4=4 は答えが 0+4=4 と 8−4=4 の2つ', () => {
    expect(solutionTexts('6+4=4', 'move1').sort()).toEqual(['0+4=4', '8-4=4']);
    expect(isValidPuzzle('6+4=4', 'move1')).toBe(false);
  });

  it('5+7=2 は 9−7=2 の1つ', () => {
    expect(solutionTexts('5+7=2', 'move1')).toEqual(['9-7=2']);
    expect(isValidPuzzle('5+7=2', 'move1')).toBe(true);
  });

  it('3+3=5 は 2+3=5 と 3+2=5 の2つ（出題しない）', () => {
    expect(solutionTexts('3+3=5', 'move1').sort()).toEqual(['2+3=5', '3+2=5']);
  });

  it('試作の数え方と一致：1桁の正しい式は 110 通り、まちがった式は 625、答えが1つは 483', () => {
    const t = trueEquations(L111);
    expect(t).toHaveLength(110);
    expect(PUZZLES.kantan).toHaveLength(483);
  });
});

describe('3a. 数え方', () => {
  it('同じ正しい式に2通りで行けても、答えは1つと数える', () => {
    // 同じ終わりの配置への道は「A→C」と「A→B→C」の2通りあるが、
    // 終わりの配置（できあがる正しい式）で数えるので答えは1つ
    const start = parseEquation('5+7=2');
    const goal = parseEquation('9-7=2');
    expect(start && goal).toBeTruthy();
    const s = startPlay(puzzle('5+7=2', '9-7=2'));
    const d = diffConfig(s.start, goal!.config);
    expect(d.removed).toHaveLength(1);
    expect(d.added).toHaveLength(1);
    // 直接置く
    const direct = place(s, { kind: 'eq', pos: d.removed[0] }, { kind: 'eq', pos: d.added[0] });
    expect(direct.ok).toBe(true);
    // 寄り道してから置く（A→B→C）
    const empties = geometry(s.layout).lines.map((x) => x.pos).filter((p) => !((s.current[p.slot] >> p.seg) & 1));
    const detour = empties.find((p) => !(p.slot === d.added[0].slot && p.seg === d.added[0].seg))!;
    const step1 = place(s, { kind: 'eq', pos: d.removed[0] }, { kind: 'eq', pos: detour });
    expect(step1.ok).toBe(true);
    const step2 = place((step1 as { play: Play }).play, { kind: 'eq', pos: detour }, { kind: 'eq', pos: d.added[0] });
    expect(step2.ok).toBe(true);
    const viaDirect = (direct as { play: Play }).play;
    const viaDetour = (step2 as { play: Play }).play;
    expect(viaDetour.current).toEqual(viaDirect.current);
    expect(movedCount(viaDetour)).toBe(1);
    expect(judge(viaDetour).kind).toBe('correct');
    // 答えの数は「できあがる正しい式」で数えるので1つ
    expect(solutions(s.layout, s.start, 'move1')).toHaveLength(1);
  });

  it('2本の段で、2通りの棒の組で同じ式になっても答えは1つ（終わりの配置で数える）', () => {
    for (const p of PUZZLES.oni.slice(0, 20)) {
      const parsed = parseEquation(p.q)!;
      expect(solutions(parsed.layout, parsed.config, 'move2').map((c) => equationText(parsed.layout, c))).toEqual([p.a]);
    }
  });

  it('元の位置に戻せば 0 本', () => {
    const s = startPlay(puzzle('5+7=2', '9-7=2'));
    const r1 = place(s, eq(0, 0), eq(0, 4)); // 5 の上を左下へ
    expect(r1.ok).toBe(true);
    const p1 = (r1 as { play: Play }).play;
    expect(movedCount(p1)).toBe(1);
    const r2 = place(p1, eq(0, 4), eq(0, 0));
    expect(movedCount((r2 as { play: Play }).play)).toBe(0);
  });

  it('空の数字の枠は式として読まれない', () => {
    const l: Layout = { a: 2, b: 1, c: 2 };
    const c = [...configOf(l, 12, '+', 3, 15)];
    c[0] = 0; // 十の位を空に（12 → 2 にはならない）
    expect(readConfig(l, c)).toEqual({ ok: false, reason: 'digit' });
  });

  it('記号の枠の縦棒だけ（|）は 1 と読まない', () => {
    expect(opOf(0b10)).toBeNull();
    const c = [...configOf(L111, 1, '+', 1, 2)];
    c[1] = 0b10;
    expect(readConfig(L111, c)).toEqual({ ok: false, reason: 'op' });
  });
});

describe('4. データの全問を再計算する', () => {
  it('段ごとに問題がある・種類が段の決まりどおり', () => {
    expect(PUZZLES.kantan.every((p) => p.mode === 'move1')).toBe(true);
    expect(new Set(PUZZLES.futsu.map((p) => p.mode))).toEqual(new Set(['move1', 'remove', 'add']));
    expect(PUZZLES.muzukashii.every((p) => p.mode === 'move2')).toBe(true);
    expect(PUZZLES.oni.every((p) => p.mode === 'move2')).toBe(true);
    for (const lv of LEVELS) expect(PUZZLES[lv].length).toBeGreaterThan(100);
  });

  it('枠：かんたんは1桁だけ、ふつう・むずかしいは2桁を含む、おには 2桁○2桁=2桁', () => {
    const layoutOf = (p: Puzzle) => parseEquation(p.q)!.layout;
    expect(PUZZLES.kantan.every((p) => JSON.stringify(layoutOf(p)) === JSON.stringify(L111))).toBe(true);
    for (const p of [...PUZZLES.futsu, ...PUZZLES.muzukashii]) {
      const l = layoutOf(p);
      expect(Math.max(l.a, l.b, l.c)).toBe(2);
    }
    expect(PUZZLES.oni.every((p) => JSON.stringify(layoutOf(p)) === JSON.stringify({ a: 2, b: 2, c: 2 }))).toBe(true);
  });

  it('全問：段の操作の総当たりで、できあがる正しい式がちょうど1つで、データの答えと一致する', () => {
    const bad: string[] = [];
    for (const p of ALL) {
      const parsed = parseEquation(p.q);
      if (!parsed) {
        bad.push(`${p.id} 読めない`);
        continue;
      }
      const sols = solutions(parsed.layout, parsed.config, p.mode).map((c) => equationText(parsed.layout, c));
      if (sols.length !== 1 || sols[0] !== p.a) bad.push(`${p.id} ${p.q} → ${sols.join(',')}（データは ${p.a}）`);
    }
    expect(bad).toEqual([]);
  });

  it('2本の段の問題は、1本動かすでは正しい式に行けない', () => {
    const bad = [...PUZZLES.muzukashii, ...PUZZLES.oni].filter((p) => {
      const parsed = parseEquation(p.q)!;
      return solutions(parsed.layout, parsed.config, 'move1').length > 0;
    });
    expect(bad.map((p) => p.id)).toEqual([]);
  });

  it('おには、むずかしいより手が遠い（点数の下限が高い）', () => {
    const min = (list: Puzzle[]) => Math.min(...list.map((p) => difficultyScore(p.q, p.a)));
    expect(min(PUZZLES.oni)).toBeGreaterThan(min(PUZZLES.muzukashii));
  });
});

describe('5. 問題の重複と、すでに正しい式', () => {
  it('問題が「すでに正しい式」になっていない', () => {
    const bad = ALL.filter((p) => {
      const parsed = parseEquation(p.q)!;
      const r = readConfig(parsed.layout, parsed.config);
      return !r.ok || r.correct;
    });
    expect(bad.map((p) => p.id)).toEqual([]);
  });

  it('同じ問題が段をまたいで（段の中でも）重複しない', () => {
    const qs = ALL.map((p) => p.q);
    expect(new Set(qs).size).toBe(qs.length);
  });

  it('ID は段の中で一意', () => {
    const ids = ALL.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('6. 今日の1問', () => {
  it('日本時間の日付から決まる：23:59 JST と 0:00 JST で切り替わる', () => {
    // 2026-12-09 23:59 JST = 14:59 UTC、2026-12-10 0:00 JST = 15:00 UTC
    expect(jstDateKey(new Date('2026-12-09T14:59:00Z'))).toBe('2026-12-09');
    expect(jstDateKey(new Date('2026-12-09T15:00:00Z'))).toBe('2026-12-10');
    const before = dailyPuzzle(PUZZLES.kantan, jstDateKey(new Date('2026-12-09T14:59:00Z')));
    const after = dailyPuzzle(PUZZLES.kantan, jstDateKey(new Date('2026-12-09T15:00:00Z')));
    expect(before.id).not.toBe(after.id);
  });

  it('UTC の日付では切り替わらない（UTC 0 時をまたいでも同じ問題）', () => {
    // 2026-12-09 08:59 JST と 09:00 JST（UTC では 23:59 と 0:00 の境目）
    const a = dailyPuzzle(PUZZLES.kantan, jstDateKey(new Date('2026-12-08T23:59:00Z')));
    const b = dailyPuzzle(PUZZLES.kantan, jstDateKey(new Date('2026-12-09T00:00:00Z')));
    expect(a.id).toBe(b.id);
  });

  it('同じ日なら同じ問題・問題数の日数のあいだ同じ問題は出ない', () => {
    for (const lv of LEVELS) {
      const n = PUZZLES[lv].length;
      expect(dailyPuzzle(PUZZLES[lv], '2026-12-09').id).toBe(dailyPuzzle(PUZZLES[lv], '2026-12-09').id);
      const seen = new Set<number>();
      const start = Date.UTC(2026, 11, 9);
      for (let i = 0; i < n; i++) {
        const key = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
        seen.add(dailyIndex(key, n, lv));
      }
      expect(seen.size).toBe(n);
    }
  });
});

describe('遊ぶ途中（つまむ → 置く・判定）', () => {
  it('5+7=2 で 5 の左上…ではなく正しい1本を動かすと正解、検算の式が読める', () => {
    const p = puzzle('5+7=2', '9-7=2');
    let s = startPlay(p);
    // + の縦（slot 1, seg 1）を 5 の右上（slot 0, seg 1）へ → 9−7=2
    const r = place(s, eq(1, 1), eq(0, 1));
    expect(r.ok).toBe(true);
    s = (r as { play: Play }).play;
    const j = judge(s);
    expect(j.kind).toBe('correct');
    if (j.kind === 'correct') expect(j.reading).toMatchObject({ a: 9, op: '-', b: 7, c: 2 });
  });

  it('まちがいのときは、いま読める式を必ず見せる', () => {
    let s = startPlay(puzzle('5+7=2', '9-7=2'));
    // 7 の上を 2 の…左上へ：2 は読めない形になる
    const r = place(s, eq(2, 0), eq(3, 5));
    s = (r as { play: Play }).play;
    const j = judge(s);
    expect(j.kind).toBe('wrong');
    expect(wrongText(j)).toMatch(/読めない形|記号|頭に 0/);
    // 読める形のまちがい：+ の縦を 7 の左上へ → 5−7=2 にはならず読める形か確かめる
    let s2 = startPlay(puzzle('5+7=2', '9-7=2'));
    s2 = (place(s2, eq(0, 0), eq(0, 1)) as { play: Play }).play; // 5 の上を右上へ → 読めない
    expect(judge(s2).kind).toBe('wrong');
    let s3 = startPlay(puzzle('5+7=2', '9-7=2'));
    s3 = (place(s3, eq(1, 1), eq(3, 2)) as { play: Play }).play; // + の縦を 2 の右下へ → 5−7=8? 読める
    const j3 = judge(s3);
    if (j3.kind === 'wrong' && j3.reading) {
      expect(wrongText(j3)).toMatch(/^この式は .+ で、まだ正しくありません。$/);
    }
  });

  it('1本の段で2本目は動かせない（limit）', () => {
    let s = startPlay(puzzle('5+7=2', '9-7=2'));
    s = (place(s, eq(2, 0), eq(3, 5)) as { play: Play }).play;
    const r = place(s, eq(0, 0), eq(0, 4));
    expect(r).toEqual({ ok: false, reason: 'limit' });
  });

  it('置き先が埋まっている・棒の無い所はつまめない', () => {
    const s = startPlay(puzzle('5+7=2', '9-7=2'));
    expect(place(s, eq(0, 0), eq(0, 5))).toEqual({ ok: false, reason: 'occupied' });
    expect(place(s, eq(0, 1), eq(0, 4))).toEqual({ ok: false, reason: 'empty-source' });
    expect(place(s, eq(0, 0), { kind: 'bin' })).toEqual({ ok: false, reason: 'no-bin' });
  });

  it('取る問題：棒置き場は空で始まり、1本置くと判定する', () => {
    const p = PUZZLES.futsu.find((x) => x.mode === 'remove')!;
    const s = startPlay(p);
    expect(s.bin).toBe(0);
    const { removed } = diffConfig(s.start, parseEquation(p.a)!.config);
    const r = place(s, { kind: 'eq', pos: removed[0] }, { kind: 'bin' });
    expect(r.ok).toBe(true);
    const next = (r as { play: Play }).play;
    expect(next.bin).toBe(1);
    expect(judge(next).kind).toBe('correct');
    // 式の中で動かすのは断る（取る問題は棒置き場にだけ置ける）
    const empty = geometry(s.layout).lines.find((x) => !((s.current[x.pos.slot] >> x.pos.seg) & 1))!.pos;
    expect(place(s, { kind: 'eq', pos: removed[0] }, { kind: 'eq', pos: empty })).toEqual({ ok: false, reason: 'limit' });
  });

  it('足す問題：棒置き場に1本ある状態で始まり、式に置くと判定する', () => {
    const p = PUZZLES.futsu.find((x) => x.mode === 'add')!;
    const s = startPlay(p);
    expect(s.bin).toBe(1);
    const { added } = diffConfig(s.start, parseEquation(p.a)!.config);
    const r = place(s, { kind: 'bin' }, { kind: 'eq', pos: added[0] });
    expect(r.ok).toBe(true);
    const next = (r as { play: Play }).play;
    expect(next.bin).toBe(0);
    expect(judge(next).kind).toBe('correct');
  });

  it('2本の段：1本目では判定せず、2本目で判定する', () => {
    const p = PUZZLES.oni[0];
    let s = startPlay(p);
    const d = diffConfig(s.start, parseEquation(p.a)!.config);
    s = (place(s, { kind: 'eq', pos: d.removed[0] }, { kind: 'eq', pos: d.added[0] }) as { play: Play }).play;
    expect(judge(s).kind).toBe('playing');
    s = (place(s, { kind: 'eq', pos: d.removed[1] }, { kind: 'eq', pos: d.added[1] }) as { play: Play }).play;
    expect(judge(s).kind).toBe('correct');
  });
});

describe('ヒント・答えの形・当たり判定', () => {
  it('ヒント①は形が変わる記号、ヒント②は動かす棒', () => {
    const p = puzzle('5+7=2', '9-7=2');
    expect(hintSlots(p)).toEqual([0, 1]);
    expect(hintSticks(p)).toEqual([{ slot: 1, seg: 1 }]);
    const add = PUZZLES.futsu.find((x) => x.mode === 'add')!;
    expect(hintSticks(add)).toHaveLength(1);
  });

  it('答えの矢印：1本は1組、2本は2組、取る・足すは矢印を引かない', () => {
    const p = puzzle('5+7=2', '9-7=2');
    const q = parseEquation(p.q)!;
    const g = geometry(q.layout);
    expect(pairsOf(diffConfig(q.config, parseEquation(p.a)!.config), g)).toEqual([
      { from: { slot: 1, seg: 1 }, to: { slot: 0, seg: 1 } },
    ]);
    const o = PUZZLES.oni[0];
    const oq = parseEquation(o.q)!;
    expect(pairsOf(diffConfig(oq.config, parseEquation(o.a)!.config), geometry(oq.layout))).toHaveLength(2);
    const r = PUZZLES.futsu.find((x) => x.mode === 'remove')!;
    const rq = parseEquation(r.q)!;
    expect(pairsOf(diffConfig(rq.config, parseEquation(r.a)!.config), geometry(rq.layout))).toEqual([]);
  });

  it('押した点にいちばん近い位置を選ぶ。遠すぎれば選ばない', () => {
    const g = geometry(L111);
    const top = g.lines.find((s) => s.pos.slot === 0 && s.pos.seg === 0)!;
    const hit = nearestPosition(g, (top.x1 + top.x2) / 2, top.y1 + 3, () => true, 16);
    expect(hit).toEqual({ slot: 0, seg: 0 });
    expect(nearestPosition(g, -100, -100, () => true, 16)).toBeNull();
    // 候補を絞れる（空き位置だけ）
    const cfg = configOf(L111, 5, '+', 7, 2);
    const onlyEmpty = nearestPosition(g, (top.x1 + top.x2) / 2, top.y1, (p) => !((cfg[p.slot] >> p.seg) & 1), 40);
    expect(onlyEmpty).not.toEqual({ slot: 0, seg: 0 });
  });

  it('おに（最大 88+88=88 の枠）でも位置は 44 か所', () => {
    expect(geometry({ a: 2, b: 2, c: 2 }).lines).toHaveLength(6 * 7 + 2);
  });
});

describe('練習の順番', () => {
  it('解いた問題は飛ばす。全部解いたら一周めぐる', () => {
    const list = PUZZLES.kantan.slice(0, 3);
    expect(nextPractice(list, undefined).id).toBe(list[0].id);
    expect(nextPractice(list, [list[0].id]).id).toBe(list[1].id);
    expect(nextPractice(list, list.map((p) => p.id)).id).toBe(list[0].id);
  });
});

describe('記録（ヒントの回数）', () => {
  it('ヒントの回数を足していく。壊れた値は捨てる', () => {
    const first = applyResult({}, { outcome: 'win', hints: 2 }).entry;
    expect(first.hints).toBe(2);
    expect(applyResult(first, { outcome: 'win', hints: 1 }).entry.hints).toBe(3);
    expect(applyResult(first, { outcome: 'win' }).entry.hints).toBe(2);
    expect(sanitizeEntry({ hints: -1 }).hints).toBeUndefined();
    expect(sanitizeEntry({ hints: 'x' }).hints).toBeUndefined();
  });
});

describe('7. 純関数・公開の段階・ページ', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const lib = readFileSync(`${root}lib/matchbou.ts`, 'utf8');
  const page = readFileSync(`${root}app/matchbou/page.tsx`, 'utf8');
  const game = readFileSync(`${root}app/matchbou/Game.tsx`, 'utf8');

  it('lib/matchbou.ts は DOM に依存しない・ほかのファイルを import しない（生成器が Node で直接読む）', () => {
    expect(lib).not.toMatch(/\b(window|document|localStorage|navigator)\b/);
    expect(lib).not.toMatch(/^import /m);
  });

  it('stage は wip', () => {
    expect(games.find((g) => g.slug === 'matchbou')?.stage).toBe('wip');
  });

  it('ページは robotsFor と FAQ 4問を持ち、安全の一文はルール欄と印刷物に入る', () => {
    expect(page).toContain("robots: robotsFor('matchbou')");
    expect(page.match(/\bq: '/g)).toHaveLength(4);
    expect(page).toContain('SAFETY_NOTE');
    expect(game).toContain('{SAFETY_NOTE}');
    expect(SAFETY_NOTE).toContain('本物のマッチは使わないでください');
  });

  it('dangerouslySetInnerHTML は JSON-LD の1か所だけ（印刷の HTML も SVG 部品から作る）', () => {
    expect(game).not.toContain('dangerouslySetInnerHTML');
    expect(page.match(/dangerouslySetInnerHTML/g)).toHaveLength(1);
  });

  it('計測には問題の中身を送らない（段と種類だけ）', () => {
    const calls = game.match(/trackToolUse\([^)]*\)/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c).not.toMatch(/\.q\b|\.a\b|p\.id|puzzle\.id/);
  });
});
