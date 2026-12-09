#!/usr/bin/env node
/**
 * マッチ棒パズルの問題を生成して `lib/matchbou-puzzles.ts` に書き出す。
 *
 * 仕様: docs/features/game-matchbou-puzzle.md の「生成器と検算」
 *
 *   cd games && node scripts/gen-matchbou.mjs
 *
 * 1. 段ごとの枠（桁数）で正しい式をすべて並べる
 * 2. 各式から操作（1本動かす／取る／足す／ちょうど2本動かす）を試し、読めて正しくない式を集める
 * 3. 集めた式から同じ操作の総当たりで正しい式に戻る道を数え、ちょうど1つのものだけ残す
 *    （2本動かすは「1本動かすで正しい式に行けない」も条件）
 * 4. 難しさの点数（lib/matchbou.ts の difficultyScore）で並べて段に振り分ける
 *
 * 乱数は種を固定しているので、何度回しても同じ問題が出る。**データを手で直さない**
 * （tests/matchbou.test.ts が全問を再計算して落とす）。
 *
 * lib/matchbou.ts を Node の型の取り除き（Node 22.18 以降は既定で有効）で直接読む。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as m from '../lib/matchbou.ts';

/** 種を固定した乱数（lib/daily.ts の mulberry32 と同じ式） */
function mulberry32(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261209);

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 使った問題（段をまたいで同じ式を出さない） */
const used = new Set();

function present(layout, config) {
  return m.allPositions(layout).filter((p) => m.hasStick(config, p));
}
function absent(layout, config) {
  return m.allPositions(layout).filter((p) => !m.hasStick(config, p));
}
function apply(config, removed, added) {
  const c = [...config];
  for (const p of removed) c[p.slot] &= ~(1 << p.seg);
  for (const p of added) c[p.slot] |= 1 << p.seg;
  return c;
}

/**
 * 正しい式 t から、操作で行ける「読めて正しくない式」を返す（答え t からの逆向き）。
 * 問題 → 答えが「R を取って A に置く」なら、答え → 問題は「A を取って R に置く」。
 */
function wrongNeighbors(layout, t, mode, limit) {
  const out = [];
  const pres = present(layout, t);
  const abs = absent(layout, t);
  const push = (c) => {
    const r = m.readConfig(layout, c);
    if (r.ok && !r.correct) out.push(m.equationText(layout, c));
  };
  if (mode === 'move1') {
    for (const r of pres) for (const a of abs) push(apply(t, [r], [a]));
  } else if (mode === 'remove') {
    // 問題は1本多い（答えに1本足した形）
    for (const a of abs) push(apply(t, [], [a]));
  } else if (mode === 'add') {
    // 問題は1本少ない
    for (const r of pres) push(apply(t, [r], []));
  } else {
    // 2本：全部は多すぎるので無作為に試す
    for (let k = 0; k < limit; k++) {
      const r = shuffle(pres).slice(0, 2);
      const a = shuffle(abs).slice(0, 2);
      push(apply(t, r, a));
    }
  }
  return out;
}

/**
 * 段の候補を集める。layouts の正しい式を混ぜて回り、出題できる問題を cap 件まで。
 */
function collect(layouts, mode, cap, tries = 6) {
  const pool = [];
  const seen = new Set();
  const answers = shuffle(layouts.flatMap((l) => m.trueEquations(l).map((c) => ({ l, c }))));
  for (const { l, c } of answers) {
    if (pool.length >= cap) break;
    const a = m.equationText(l, c);
    for (const q of shuffle(wrongNeighbors(l, c, mode, tries))) {
      if (seen.has(q) || used.has(q)) continue;
      seen.add(q);
      if (!m.isValidPuzzle(q, mode)) continue;
      const [only] = m.solutionTexts(q, mode);
      if (only !== a) continue;
      pool.push({ mode, q, a, score: m.difficultyScore(q, a) });
      break; // 1つの答えから1問（似た問題が並ばないように）
    }
  }
  return pool;
}

/** 点数の低い順（同点は式の文字列順）に並べる */
function byScore(list) {
  return [...list].sort((x, y) => x.score - y.score || x.q.localeCompare(y.q));
}

/** 一覧から等間隔に n 件取る */
function spread(list, n) {
  if (list.length <= n) return list;
  return Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]);
}

function take(list) {
  for (const p of list) used.add(p.q);
  return list;
}

const L = (a, b, c) => ({ a, b, c });
/** 2桁を含む枠（1桁だけの枠を除く） */
const TWO_DIGIT = [L(2, 1, 2), L(1, 2, 2), L(1, 1, 2), L(2, 1, 1), L(2, 2, 1), L(2, 2, 2)];
/** むずかしいの枠（おにの 2桁○2桁=2桁 は除く） */
const HARD = TWO_DIGIT.filter((l) => !(l.a === 2 && l.b === 2 && l.c === 2));

// かんたん：1桁○1桁=1桁、1本動かす。答えが1つのものを全部（仕様書の試作では 483 問）
const kantanAll = [];
for (const t of m.trueEquations(L(1, 1, 1))) {
  const a = m.equationText(L(1, 1, 1), t);
  for (const q of new Set(wrongNeighbors(L(1, 1, 1), t, 'move1'))) {
    if (kantanAll.some((p) => p.q === q)) continue;
    if (!m.isValidPuzzle(q, 'move1')) continue;
    if (m.solutionTexts(q, 'move1')[0] !== a) continue;
    kantanAll.push({ mode: 'move1', q, a, score: m.difficultyScore(q, a) });
  }
}
const kantan = take(byScore(kantanAll));

// おに：2桁○2桁=2桁、ちょうど2本。点数の高い（手が遠い）ほうから
const oniPool = collect([L(2, 2, 2)], 'move2', 1500, 40);
const oni = take(byScore(byScore(oniPool).slice(-200)));

// むずかしい：2桁を含む、ちょうど2本。候補を点数で並べて等間隔に
const hardPool = collect(HARD, 'move2', 1200, 150);
const muzukashii = take(spread(byScore(hardPool), 365));

// ふつう：2桁を含む、1本動かす／取る／足す。種類ごとに候補を集め、点数で等間隔に
const futsuParts = ['move1', 'remove', 'add'].map((mode) => spread(byScore(collect(TWO_DIGIT, mode, 600)), 122));
// 種類が交互に出るように並べ替える（練習で同じ種類が続きすぎないように）
const futsu = [];
for (let i = 0; i < 122; i++) for (const part of futsuParts) if (part[i]) futsu.push(part[i]);
take(futsu);

const levels = { kantan, futsu, muzukashii, oni };

const lines = [];
lines.push('/**');
lines.push(' * マッチ棒パズルの問題（生成済み）。**手で直さない。**');
lines.push(' *');
lines.push(' * 生成: `cd games && node scripts/gen-matchbou.mjs`（種は固定。何度回しても同じ）');
lines.push(' * 仕様: docs/features/game-matchbou-puzzle.md の「生成器と検算」');
lines.push(' *');
lines.push(' * 1行は `{種類}{問題}>{答え}`。種類は M=1本動かす・W=2本動かす・R=1本取る・A=1本足す。');
lines.push(' * 問題の ID は段の中の通し番号（`kantan-1` から）なので、**並びを変えると「解いた問題」の記録がずれる**。');
lines.push(' * 足すときは末尾に足す。tests/matchbou.test.ts が全問の「答えがちょうど1つ」を再計算する。');
lines.push(' */');
lines.push("import type { Level } from './matchbou';");
lines.push('');
lines.push('export const MATCHBOU_DATA: Readonly<Record<Level, readonly string[]>> = {');
for (const [lv, list] of Object.entries(levels)) {
  lines.push(`  // ${list.length} 問`);
  lines.push(`  ${lv}: [`);
  const encoded = list.map((p) => `'${m.encodePuzzle(p.mode, p.q, p.a)}'`);
  for (let i = 0; i < encoded.length; i += 6) lines.push(`    ${encoded.slice(i, i + 6).join(', ')},`);
  lines.push('  ],');
}
lines.push('};');
lines.push('');

const out = fileURLToPath(new URL('../lib/matchbou-puzzles.ts', import.meta.url));
writeFileSync(out, lines.join('\n'));
for (const [lv, list] of Object.entries(levels)) {
  const scores = list.map((p) => p.score);
  console.log(`${lv}: ${list.length} 問（点数 ${Math.min(...scores)}〜${Math.max(...scores)}）`);
}
console.log(`候補: おに ${oniPool.length}・むずかしい ${hardPool.length}`);
