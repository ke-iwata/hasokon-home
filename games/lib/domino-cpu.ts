/**
 * ドミノの CPU（3 段階）。仕様: docs/features/game-domino.md の「CPU」
 *
 * - かんたん：出せる牌から無作為
 * - ふつう：目の合計が大きい牌から出す（負けたときの失点を減らす）
 * - つよい：ふつう＋相手がパス・ドローした時の両端の目（`lacks`）を「持っていない」と推定し、
 *   その目を場の端に残す手を優先。自分の手札に多い目を端に残す（出し続けられる）
 *
 * CPU は人と同じ手しか打たない（`legalMoves` から選ぶ）。相手の手札は見ない。
 */

import {
  drawTile,
  endValues,
  legalMoves,
  mustDraw,
  mustPass,
  nextRandom,
  orient,
  passTurn,
  pipsOf,
  playTile,
  isDouble,
  type GameState,
  type Level,
  type Move,
} from './domino';

/** 置いたあとの両端の目 */
function endsAfter(state: GameState, move: Move): { left: number; right: number } {
  const placed = orient(state.line, move.tile, move.end);
  const ends = endValues(state.line);
  if (!ends || move.end === null) return { left: placed.left, right: placed.right };
  return move.end === 'left'
    ? { left: placed.left, right: ends.right }
    : { left: ends.left, right: placed.right };
}

/** 「ふつう」の評価：目の合計。同じならゾロ目（つなぎにくいので先に手放す） */
function normalScore(move: Move): number {
  return pipsOf(move.tile) * 10 + (isDouble(move.tile) ? 5 : 0);
}

/**
 * 「つよい」の評価。
 * - 相手が持っていないと推定される目が端に残る：相手 1 人・端 1 つごとに大きく加点
 * - 自分の残りの手札でつなげる目が端に残る：1 枚ごとに加点
 * - 最後に「ふつう」の評価（目の合計）を足す
 */
export function strongScore(state: GameState, player: number, move: Move): number {
  const { left, right } = endsAfter(state, move);
  const n = state.options.players;
  let lack = 0;
  for (let p = 0; p < n; p++) {
    if (p === player) continue;
    const bits = state.lacks[p];
    if (bits & (1 << left)) lack++;
    if (left !== right && bits & (1 << right)) lack++;
  }
  const rest = state.hands[player].filter((t) => t.id !== move.tile.id);
  const own = rest.filter((t) => t.a === left || t.b === left || t.a === right || t.b === right).length;
  return lack * 1000 + own * 100 + normalScore(move);
}

/**
 * 出す手を選ぶ。出せる手が無ければ null。
 * 「かんたん」の無作為は状態の種から引き、使った種を返す
 */
export function chooseMove(
  state: GameState,
  player: number,
  level: Level,
): { move: Move | null; rng: number } {
  const moves = legalMoves(state, player);
  if (moves.length === 0) return { move: null, rng: state.rng };
  if (level === 'easy') {
    const [r, rng] = nextRandom(state.rng);
    return { move: moves[Math.floor(r * moves.length)], rng };
  }
  const score = level === 'strong' ? (m: Move) => strongScore(state, player, m) : normalScore;
  let best = moves[0];
  for (const m of moves) if (score(m) > score(best)) best = m;
  return { move: best, rng: state.rng };
}

/**
 * CPU の 1 手（出す・1 枚引く・パスのどれか 1 つ）。
 * ドローで出せないときは 1 枚だけ引いて返すので、画面は 1 枚ずつ間を置いて見せられる
 */
export function cpuStep(state: GameState, level: Level): GameState {
  if (state.phase !== 'playing') return state;
  const player = state.turn;
  if (mustDraw(state, player)) return drawTile(state, player);
  if (mustPass(state, player)) return passTurn(state, player);
  const { move, rng } = chooseMove(state, player, level);
  if (!move) return state;
  return playTile({ ...state, rng }, player, move.tile.id, move.end);
}
