/**
 * タングラムのお題（自前）。
 *
 * 仕様: docs/features/game-tangram.md の「お題」
 *
 * - **答えの置き方だけを持ち、影は答えから作る**（影を手で描かない＝必ず解ける）。
 *   書き方は `lib/tangram.ts` の `PuzzleDef`（`v0@x,y` は頂点 0 を座標 (x, y) に置く）
 * - お題は市販の問題集・他サイトのお題をなぞらず、ここで自分で並べて作った
 * - **数は目標にしない。** 影を見て何の形か分からないものは入れない（質が足りなければ減らす）。
 *   「解ける」ことは `tests/tangram.test.ts` が全お題で確かめるが、「それに見える」かは
 *   人の目で見る（実装 PR に全お題の影の一覧を貼る）
 * - 問題数を本文・タイトルに書くときは、手で「◯問」と書かず `PUZZLES.length` から組み立てる
 */

import { buildPuzzle, CATEGORIES, type Puzzle, type PuzzleDef } from './tangram';

export const PUZZLE_DEFS: readonly PuzzleDef[] = [
  { id: 'animal-cat', name: 'ねこ', category: 'animal', steps: ['L1 6 v0@2,6', 'L2 4 v0@6,6', 'P 0 v0@1,3', 'Q 0 v0@1,1', 'S1 2 v0@2,0', 'S2 6 v0@0,2', 'M 4 v0@2,6'] },
  { id: 'animal-rabbit', name: 'うさぎ', category: 'animal', steps: ['L1 0 v0@0,3', 'L2 4 v0@3,6', 'M 6 v0@0,3', 'Q 0 v0@3,4', 'S1 4 v0@4,3', 'P 0 v0@2,1', 'S2 2 v0@1,0'] },
  { id: 'animal-fish', name: 'さかな', category: 'animal', steps: ['L1 0 v0@2,3', 'L2 4 v0@7,3', 'Q 0 v0@4,0', 'M 6 v0@1,3', 'P 0 v0@0,2', 'S1 4 v0@4,2', 'S2 6 v0@0,2'] },
  { id: 'animal-fox', name: 'きつね', category: 'animal', steps: ['L1 0 v0@1,4', 'L2 4 v0@5,4', 'M 0 v0@1,2', 'Q 0 v0@5,2', 'P 0f v0@1,1', 'S1 0 v0@3,2', 'S2 2 v0@6,1'] },
  { id: 'animal-swan', name: 'はくちょう', category: 'animal', steps: ['L1 0 v0@1,4', 'L2 4 v0@7,6', 'Q 0 v0@7,4', 'M 6 v0@1,4', 'P 0f v0@2,1', 'S1 0 v0@5,4', 'S2 2 v0@1,0'] },
  { id: 'animal-bird', name: 'とり', category: 'animal', steps: ['L1 0 v0@2,3', 'P 2 v0@3,2', 'L2 4 v0@4,2', 'M 4 v0@6,5', 'S1 6 v0@6,5', 'Q 0 v0@7,2', 'S2 4 v0@9,4'] },
  { id: 'vehicle-rocket', name: 'ロケット', category: 'vehicle', steps: ['L1 2 v0@3,2', 'M 0 v0@1,2', 'L2 4 v0@4,2', 'Q 0 v0@1,4', 'P 0f v0@4,5', 'S1 4 v0@3,6', 'S2 6 v0@0,7'] },
  { id: 'vehicle-plane', name: 'ひこうき', category: 'vehicle', steps: ['L1 0 v0@1,2', 'L2 4 v0@7,4', 'M 0 v0@3,4', 'Q 0 v0@1,2', 'P 2 v0@7,2', 'S1 0 v0@6,3', 'S2 4 v0@3,4'] },
  { id: 'vehicle-yacht', name: 'ヨット', category: 'vehicle', steps: ['L1 0 v0@0,4', 'L2 4 v0@5,4', 'M 0 v0@4,4', 'Q 0 v0@4,1', 'P 2 v0@6,3', 'S1 2 v0@4,4', 'S2 4 v0@4,6'] },
  { id: 'vehicle-ship', name: 'ふね', category: 'vehicle', steps: ['L1 0 v0@1,3', 'L2 4 v0@7,5', 'M 2 v0@7,3', 'Q 0 v0@1,3', 'P 2 v0@5,2', 'S1 4 v0@3,5', 'S2 4 v0@5,2'] },
  { id: 'person-stand', name: 'たっているひと', category: 'person', steps: ['L1 2 v0@3,2', 'L2 6 v0@1,8', 'M 4 v0@3,8', 'Q 0 v0@1,2', 'P 0 v0@3,3', 'S1 0 v0@1,2', 'S2 6 v0@0,5'] },
  { id: 'person-banzai', name: 'ばんざい', category: 'person', steps: ['L1 0 v0@0,3', 'M 4 v0@3,6', 'L2 4 v0@5,3', 'Q 0 v0@2,0', 'S1 2 v0@5,1', 'P 0 v0@5,1', 'S2 6 v0@1,6'] },
  { id: 'person-dance', name: 'おどるひと', category: 'person', steps: ['L1 4 v0@5,5', 'L2 0 v0@0,2', 'M 6 v0@0,2', 'S1 2 v0@4,2', 'P 2 v0@5,5', 'S2 6 v0@4,3', 'Q 0 v0@5,2'] },
  { id: 'person-run', name: 'はしるひと', category: 'person', steps: ['L1 0 v0@2,3', 'L2 6 v0@2,7', 'M 4 v0@2,4', 'P 2 v0@4,2', 'S1 2 v0@2,5', 'S2 4 v0@2,7', 'Q 0 v0@4,5'] },
  { id: 'thing-house', name: 'いえ', category: 'thing', steps: ['L1 0 v0@0,2', 'L2 4 v0@4,2', 'M 4 v0@3,5', 'Q 0 v0@1,3', 'P 0 v0@3,3', 'S1 6 v0@0,4', 'S2 2 v0@4,4'] },
  { id: 'thing-candle', name: 'ろうそく', category: 'thing', steps: ['L1 2 v0@2,3', 'L2 6 v0@0,5', 'M 6 v0@0,7', 'Q 0 v0@1,0', 'P 2 v0@1,7', 'S1 0 v0@1,2', 'S2 0 v0@1,7'] },
  { id: 'thing-cup', name: 'コップ', category: 'thing', steps: ['L1 0 v0@0,0', 'L2 2 v0@4,0', 'M 0 v0@4,0', 'Q 0 v0@2,2', 'P 0 v0@4,2', 'S1 4 v0@4,4', 'S2 6 v0@1,3'] },
  { id: 'thing-arrow', name: 'やじるし', category: 'thing', steps: ['L1 0 v0@0,2', 'L2 4 v0@6,4', 'M 0 v0@4,4', 'Q 0 v0@5,1', 'S1 2 v0@6,2', 'S2 6 v0@4,2', 'P 2 v0@1,3'] },
  { id: 'thing-hammer', name: 'かなづち', category: 'thing', steps: ['L1 0 v0@1,0', 'L2 2 v0@4,1', 'M 6 v0@2,5', 'Q 0 v0@5,0', 'P 2 v0@2,1', 'S1 4 v0@2,1', 'S2 0 v0@-1,0'] },
  { id: 'letter-L', name: 'L', category: 'letter', steps: ['L1 2 v0@2,0', 'L2 6 v0@0,6', 'M 0 v0@0,0', 'Q 0 v0@2,4', 'P 2 v0@4,4', 'S1 0 v0@3,5', 'S2 4 v0@2,6'] },
  { id: 'letter-T', name: 'T', category: 'letter', steps: ['L1 0 v0@1,0', 'L2 2 v0@4,1', 'M 6 v0@1,2', 'Q 0 v0@5,0', 'P 0f v0@3,4', 'S1 2 v0@1,0', 'S2 6 v0@3,6'] },
  { id: 'letter-Z', name: 'Z', category: 'letter', steps: ['L1 4 v0@4,5', 'Q 0 v0@3,2', 'S1 0 v0@3,2', 'M 4 v0@6,2', 'L2 0 v0@2,0', 'P 2 v0@2,0', 'S2 0 v0@3,4'] },
  { id: 'letter-F', name: 'F', category: 'letter', steps: ['L1 6 v0@0,4', 'L2 0 v0@0,0', 'Q 0 v0@1,3', 'M 4 v0@2,6', 'P 2f v0@3,3', 'S1 4 v0@5,1', 'S2 6 v0@0,6'] },
  { id: 'letter-H', name: 'H', category: 'letter', steps: ['L1 2 v0@6,0', 'P 2 v0@4,2', 'S1 4 v0@3,3', 'L2 6 v0@0,4', 'M 0 v0@4,0', 'Q 0 v0@1,3', 'S2 0 v0@0,0'] },
  { id: 'letter-N', name: 'N', category: 'letter', steps: ['L1 2 v0@2,0', 'M 0 v0@0,0', 'P 0f v0@3,1', 'S1 6 v0@3,3', 'Q 0 v0@4,2', 'L2 2 v0@6,0', 'S2 0 v0@4,0'] },
  { id: 'letter-to', name: 'ト', category: 'letter', steps: ['L1 2 v0@2,0', 'L2 6 v0@0,6', 'M 0 v0@0,0', 'Q 0 v0@1,5', 'P 0f v0@3,3', 'S1 2 v0@2,4', 'S2 6 v0@3,5'] },
  { id: 'letter-hi', name: 'へ', category: 'letter', steps: ['L1 4 v0@5,2', 'M 2 v0@5,2', 'P 0f v0@6,3', 'S1 0 v0@1,2', 'Q 0 v0@1,2', 'L2 6 v0@6,7', 'S2 4 v0@1,4'] },
  { id: 'letter-ku', name: 'く', category: 'letter', steps: ['L1 2 v0@2,2', 'M 0 v0@2,2', 'P 0f v0@3,5', 'S1 4 v0@4,2', 'Q 0 v0@4,0', 'L2 6 v0@3,9', 'S2 0 v0@4,0'] },
  { id: 'number-1', name: '1', category: 'number', steps: ['L1 2 v0@3,2', 'M 0 v0@1,2', 'L2 4 v0@4,2', 'Q 0 v0@2,5', 'S1 4 v0@2,7', 'S2 6 v0@1,6', 'P 2f v0@4,7'] },
  { id: 'number-2', name: '2', category: 'number', steps: ['L1 2 v0@3,2', 'L2 4 v0@3,6', 'P 0 v0@3,2', 'Q 0 v0@3,0', 'M 0 v0@1,0', 'S1 2 v0@1,0', 'S2 6 v0@3,6'] },
  { id: 'number-3', name: '3', category: 'number', steps: ['M 2 v0@4,3', 'S1 4 v0@3,3', 'L1 4 v0@5,6', 'P 2f v0@1,6', 'Q 0 v0@3,1', 'S2 2 v0@4,0', 'L2 0 v0@0,0'] },
  { id: 'number-4', name: '4', category: 'number', steps: ['L1 0 v0@2,3', 'L2 4 v0@5,3', 'M 4 v0@5,6', 'Q 0 v0@4,0', 'P 2 v0@2,3', 'S1 2 v0@5,1', 'S2 6 v0@3,6'] },
  { id: 'number-5', name: '5', category: 'number', steps: ['P 2 v0@3,0', 'L1 6 v0@0,3', 'S1 4 v0@2,3', 'S2 0 v0@1,2', 'Q 0 v0@3,2', 'M 4 v0@4,5', 'L2 0 v0@0,5'] },
  { id: 'shape-square', name: '正方形', category: 'shape', steps: ['L1 0 v0@0,0', 'L2 2 v0@4,0', 'Q 0 v0@1,1', 'M 6 v0@0,4', 'P 2 v0@3,3', 'S1 4 v0@3,3', 'S2 6 v0@0,2'] },
  { id: 'shape-triangle', name: '三角形', category: 'shape', steps: ['L1 2 v0@4,0', 'L2 4 v0@4,4', 'M 6 v0@4,4', 'Q 0 v0@5,1', 'P 2 v0@7,3', 'S1 4 v0@7,3', 'S2 6 v0@4,2'] },
  { id: 'shape-rect', name: 'ながしかく', category: 'shape', steps: ['L1 0 v0@0,2', 'L2 4 v0@4,2', 'M 4 v0@4,4', 'P 2 v0@4,4', 'Q 0 v0@5,3', 'S1 0 v0@3,5', 'S2 6 v0@4,4'] },
  { id: 'shape-parallelogram', name: '平行四辺形', category: 'shape', steps: ['L1 0 v0@0,0', 'L2 2 v0@4,0', 'M 6 v0@4,4', 'Q 0 v0@5,1', 'P 2 v0@7,3', 'S1 4 v0@7,3', 'S2 6 v0@4,2'] },
  { id: 'shape-trapezoid', name: '台形', category: 'shape', steps: ['L1 4 v0@4,4', 'L2 6 v0@0,4', 'M 2 v0@2,0', 'Q 0 v0@3,1', 'P 2 v0@5,3', 'S1 4 v0@5,3', 'S2 6 v0@2,2'] },
  { id: 'shape-hexagon', name: '六角形', category: 'shape', steps: ['L1 0 v0@0,2', 'L2 4 v0@4,2', 'M 2 v0@4,0', 'Q 0 v0@4,2', 'P 0f v0@5,1', 'S1 4 v0@4,4', 'S2 6 v0@5,3'] },
];

export const PUZZLES: readonly Puzzle[] = PUZZLE_DEFS.map(buildPuzzle);

export function findPuzzle(id: string): Puzzle | undefined {
  return PUZZLES.find((p) => p.id === id);
}

/**
 * 今日の1問の順番。分類を1つずつ順に回す（同じ分類が何日も続かないように）。
 * **お題を足すと以後の今日の1問がずれる**ので、足すときは末尾の分類の後ろに足してよい
 * （全員が同じ日に同じお題を見る、という約束は崩れない）。
 */
export const DAILY_ORDER: readonly Puzzle[] = (() => {
  const queues = CATEGORIES.map((c) => PUZZLES.filter((p) => p.category === c.id));
  const order: Puzzle[] = [];
  for (let i = 0; order.length < PUZZLES.length; i++) {
    for (const q of queues) if (q[i]) order.push(q[i]);
  }
  return order;
})();
