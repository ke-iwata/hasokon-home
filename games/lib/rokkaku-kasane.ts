/**
 * 六角タイル重ねのロジック（純関数）
 *
 * 仕様: docs/features/game-rokkaku-kasane.md
 *
 * ## ここにあるもの
 *
 * - 半径 2 の六角盤（19 マス）の座標と隣接（axial `(q, r)`）
 * - **寄せの規則**（`resolve`）。仕様書の「寄せの規則を1つに決める」の手順 1〜8 を
 *   **そのまま**コードにしたもの。ステップの列を返し、画面（`Game.tsx`）はそれを再生するだけ。
 *   乱数は使わない（毎日の盤で全員の得点を比べられるように）
 * - 手元の山の生成（`pieceAt`）。**i 山目は種と i だけから作る**ので、置き方を変えても
 *   山の列は変わらない
 * - 1 手の進行（`play`）・終わりの判定・表示用の純関数（`stackView`）・共有テキスト
 *
 * ## 版
 *
 * 規則・得点の式・生成の分布を直したら `DAILY_VERSION` を上げる（上げないと、
 * 過去の「毎日の盤」が黙って別の山の列になる）。
 */

import { dailySeed, mulberry32, type DateKey } from './daily';

/** 毎日の盤の生成の版。規則・得点の式・生成の分布を変えたら上げる */
export const DAILY_VERSION = 1;

/** 盤の半径（中心から外周まで 2 マス → 19 マス） */
export const RADIUS = 2;

/** これ以上そろうと消える枚数 */
export const CLEAR_AT = 10;

/** 側面に描く層の上限。これを超えた分は「＋N」で出す */
export const MAX_VISIBLE_LAYERS = 8;

/** 手元の山の数 */
export const HAND_SIZE = 3;

/** 色の最大数（0〜5） */
export const MAX_COLORS = 6;

/** `resolve` の繰り返しの上限（正しい規則では当たらない。当たったら例外） */
export const MAX_ITERATIONS = 1000;

/** 色の番号（0〜5） */
export type Color = number;

/** 山。**下から上へ**のタイルの列。空のマスは `[]` */
export type Stack = readonly Color[];

/** 盤。添字は `CELLS` の並び（読み順） */
export type Board = readonly Stack[];

/** axial 座標 */
export interface Coord {
  q: number;
  r: number;
}

/** 隣の 6 方向（仕様書の「言葉の約束」の順） */
export const DIRECTIONS: readonly Coord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

function buildCells(): Coord[] {
  const out: Coord[] = [];
  for (let r = -RADIUS; r <= RADIUS; r++) {
    for (let q = -RADIUS; q <= RADIUS; q++) {
      if (Math.abs(q) <= RADIUS && Math.abs(r) <= RADIUS && Math.abs(q + r) <= RADIUS) out.push({ q, r });
    }
  }
  return out;
}

/**
 * 盤のマス。**読み順**（`r` の小さい順、同じ `r` なら `q` の小さい順）に並べてあるので、
 * 添字の小さい順＝読み順になる
 */
export const CELLS: readonly Coord[] = buildCells();

/** マスの数（19） */
export const CELL_COUNT = CELLS.length;

/** 座標 → 添字（盤の外なら -1） */
export function indexOf(q: number, r: number): number {
  return CELLS.findIndex((c) => c.q === q && c.r === r);
}

/** 各マスの隣の添字（読み順） */
export const NEIGHBORS: readonly (readonly number[])[] = CELLS.map(({ q, r }) =>
  DIRECTIONS.map((d) => indexOf(q + d.q, r + d.r))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b),
);

/** 空の盤 */
export function emptyBoard(): Board {
  return CELLS.map(() => []);
}

/** 一番上の色（空なら undefined） */
export function topColor(stack: Stack): Color | undefined {
  return stack.length === 0 ? undefined : stack[stack.length - 1];
}

/** 一番上から同じ色が続く枚数（空なら 0） */
export function topCount(stack: Stack): number {
  if (stack.length === 0) return 0;
  const c = stack[stack.length - 1];
  let n = 0;
  for (let i = stack.length - 1; i >= 0 && stack[i] === c; i--) n++;
  return n;
}

/**
 * つながり：マス `at` から、上の色が同じ空でない山だけを隣づたいにたどって届く山の集まり
 * （`at` を含む。読み順に並べて返す）。`at` が空なら空の配列
 */
export function groupOf(board: Board, at: number): number[] {
  const c = topColor(board[at]);
  if (c === undefined) return [];
  const seen = new Set<number>([at]);
  const todo = [at];
  while (todo.length > 0) {
    const x = todo.pop()!;
    for (const n of NEIGHBORS[x]) {
      if (!seen.has(n) && topColor(board[n]) === c) {
        seen.add(n);
        todo.push(n);
      }
    }
  }
  return [...seen].sort((a, b) => a - b);
}

/** 1 回の移動（移動元の上から同じ色をまとめて移動先の上へ） */
export interface MoveStep {
  kind: 'move';
  from: number;
  to: number;
  color: Color;
  count: number;
  /** この移動を終えたあとの盤 */
  board: Board;
}

/** 1 回の消去 */
export interface ClearStep {
  kind: 'clear';
  at: number;
  color: Color;
  count: number;
  /** その 1 手の中で何回目の消去か（1 から） */
  k: number;
  /** この消去の得点（消えた枚数 × k × 10） */
  points: number;
  /** この消去を終えたあとの盤 */
  board: Board;
}

export type Step = MoveStep | ClearStep;

export interface Resolution {
  board: Board;
  steps: Step[];
  /** この 1 手の得点 */
  score: number;
  /** この 1 手の最大の k（消去が無ければ 0） */
  maxChain: number;
}

/** 1 回の消去の得点 */
export function pointsFor(count: number, k: number): number {
  return count * k * 10;
}

/**
 * 寄せの規則（仕様書の手順 1〜8）。`board` は**置いたあと**の盤、`placedAt` は置いたマス P。
 * 盤は書き換えない（新しい盤を返す）。
 */
export function resolve(board: Board, placedAt: number): Resolution {
  const cur: Color[][] = board.map((s) => [...s]);
  const snapshot = (): Board => cur.map((s) => [...s]);
  const steps: Step[] = [];
  let k = 0;
  let score = 0;
  // 1. 待ち行列を [P] で始める
  const queue: number[] = [placedAt];
  let iterations = 0;
  while (queue.length > 0) {
    // 8. 安全のための上限
    if (++iterations > MAX_ITERATIONS) throw new Error('rokkaku-kasane: resolve が上限を超えた');
    // 2. 先頭を取り出す。空なら次へ
    const x = queue.shift()!;
    if (cur[x].length === 0) continue;
    // 3. つながり。X だけなら次へ
    const c = topColor(cur[x])!;
    const group = groupOf(cur, x);
    if (group.length <= 1) continue;
    // 4. 移し先 T：上の枚数が最大。同数なら X、いなければ読み順で最初
    const max = Math.max(...group.map((i) => topCount(cur[i])));
    const tied = group.filter((i) => topCount(cur[i]) === max);
    const t = tied.includes(x) ? x : tied[0];
    // 5. T 以外を読み順に 1 つずつ移す。空でなければ控える
    const changed: number[] = [];
    for (const y of group) {
      if (y === t) continue;
      const n = topCount(cur[y]);
      const moved = cur[y].splice(cur[y].length - n, n);
      cur[t].push(...moved);
      steps.push({ kind: 'move', from: y, to: t, color: c, count: n, board: snapshot() });
      if (cur[y].length > 0) changed.push(y);
    }
    // 6. 消す（10 枚を超えた分も全部）
    const n = topCount(cur[t]);
    if (n >= CLEAR_AT) {
      cur[t].splice(cur[t].length - n, n);
      k++;
      const points = pointsFor(n, k);
      score += points;
      steps.push({ kind: 'clear', at: t, color: c, count: n, k, points, board: snapshot() });
      if (cur[t].length > 0) changed.push(t);
    }
    // 7. 控えた山を末尾に（移し元（読み順）→ 消去した T）
    queue.push(...changed);
  }
  return { board: snapshot(), steps, score, maxChain: k };
}

/** 空きマスの添字（読み順） */
export function emptyCells(board: Board): number[] {
  const out: number[] = [];
  board.forEach((s, i) => {
    if (s.length === 0) out.push(i);
  });
  return out;
}

/** 盤が満杯か（どこにも置けない＝終わり） */
export function isFull(board: Board): boolean {
  return board.every((s) => s.length > 0);
}

// ---- 山の生成 ----

/** n 山目（0 から数える）で使う色の数。**配った山の数で決める**（得点では決めない） */
export function colorsFor(n: number): number {
  if (n < 30) return 4;
  if (n < 75) return 5;
  return 6;
}

/** n 山目の乱数。種と n だけから作る（置き方に関係なく同じ山が出る） */
function rngFor(seed: number, n: number): () => number {
  return mulberry32((seed ^ Math.imul(n + 1, 0x27d4eb2d)) | 0);
}

/**
 * n 山目（0 から数える）の山。
 *
 * - 枚数は 2〜6 枚を等確率
 * - 何色混ぜるかは 1 色 40%・2 色 45%・3 色 15%（枚数・色の数より多くはしない）
 * - 層ごとに別の色を選ぶ（同じ色の層が隣り合わない）。各色 1 枚以上
 */
export function pieceAt(seed: number, n: number): Color[] {
  const rng = rngFor(seed, n);
  const palette = colorsFor(n);
  const size = 2 + Math.floor(rng() * 5);
  const roll = rng();
  const wanted = roll < 0.4 ? 1 : roll < 0.85 ? 2 : 3;
  const layers = Math.min(wanted, size, palette);
  // 色：重ならないように選ぶ
  const pool = Array.from({ length: palette }, (_, i) => i);
  const colors: Color[] = [];
  for (let i = 0; i < layers; i++) {
    const j = Math.floor(rng() * pool.length);
    colors.push(pool.splice(j, 1)[0]);
  }
  // 枚数：各層 1 枚から始めて、残りを 1 枚ずつ配る
  const counts = colors.map(() => 1);
  for (let left = size - layers; left > 0; left--) counts[Math.floor(rng() * layers)]++;
  const out: Color[] = [];
  colors.forEach((c, i) => {
    for (let j = 0; j < counts[i]; j++) out.push(c);
  });
  return out;
}

/** 山の層（同じ色の続き）の数 */
export function layerCount(stack: Stack): number {
  let n = 0;
  for (let i = 0; i < stack.length; i++) if (i === 0 || stack[i] !== stack[i - 1]) n++;
  return n;
}

/** round 回目（0 から）に配る 3 山 */
export function dealRound(seed: number, round: number): Color[][] {
  return Array.from({ length: HAND_SIZE }, (_, i) => pieceAt(seed, round * HAND_SIZE + i));
}

/** 毎日の盤の種（同じ日付キーなら全員同じ） */
export function dailyGameSeed(key: DateKey, version: number = DAILY_VERSION): number {
  return dailySeed(key, version);
}

// ---- 1 局の進行 ----

export type Mode = 'daily' | 'anytime';

export interface GameState {
  mode: Mode;
  seed: number;
  board: Board;
  /** 手元の 3 山。置いた山は null */
  hand: readonly (Stack | null)[];
  /** 配った山の数 */
  dealt: number;
  score: number;
  /** その回で最も大きかった k */
  maxChain: number;
  /** 置いた山の数 */
  placed: number;
  /** 終わったか（盤が満杯） */
  over: boolean;
}

export function newGame(mode: Mode, seed: number): GameState {
  return {
    mode,
    seed,
    board: emptyBoard(),
    hand: dealRound(seed, 0),
    dealt: HAND_SIZE,
    score: 0,
    maxChain: 0,
    placed: 0,
    over: false,
  };
}

export interface PlayResult {
  /** 置いた直後（寄せの前）の盤 */
  placedBoard: Board;
  steps: Step[];
  /** この手の得点 */
  points: number;
  state: GameState;
}

/** 置けるか（終わっていない・手元に山がある・空きマス） */
export function canPlace(state: GameState, handIndex: number, cell: number): boolean {
  return (
    !state.over &&
    handIndex >= 0 &&
    handIndex < state.hand.length &&
    state.hand[handIndex] !== null &&
    cell >= 0 &&
    cell < CELL_COUNT &&
    state.board[cell].length === 0
  );
}

/**
 * 手元の `handIndex` 番目の山を `cell` に置く。置けなければ null。
 * 3 山を置き切ったら次の 3 山を配る。寄せのあとで盤が満杯なら終わり
 * （**手元に山が残っていても**空きが無ければ終わり）。
 */
export function play(state: GameState, handIndex: number, cell: number): PlayResult | null {
  if (!canPlace(state, handIndex, cell)) return null;
  const placedBoard = state.board.map((s, i) => (i === cell ? [...state.hand[handIndex]!] : s));
  const r = resolve(placedBoard, cell);
  let hand: (Stack | null)[] = state.hand.map((h, i) => (i === handIndex ? null : h));
  let dealt = state.dealt;
  if (hand.every((h) => h === null)) {
    hand = dealRound(state.seed, dealt / HAND_SIZE);
    dealt += HAND_SIZE;
  }
  return {
    placedBoard,
    steps: r.steps,
    points: r.score,
    state: {
      ...state,
      board: r.board,
      hand,
      dealt,
      score: state.score + r.score,
      maxChain: Math.max(state.maxChain, r.maxChain),
      placed: state.placed + 1,
      over: isFull(r.board),
    },
  };
}

// ---- 表示用 ----

export interface StackView {
  /** 側面に描く層（下→上。上 8 枚まで） */
  layers: Color[];
  /** 省いた枚数（9 枚以上の山だけ正） */
  hidden: number;
  /** 「＋N」の札（省いていなければ空文字） */
  hiddenLabel: string;
  /** 上の色の枚数（上の面に数字で出す） */
  topCount: number;
  topColor: Color | undefined;
}

export function stackView(stack: Stack): StackView {
  const hidden = Math.max(0, stack.length - MAX_VISIBLE_LAYERS);
  return {
    layers: stack.slice(hidden),
    hidden,
    hiddenLabel: hidden > 0 ? `＋${hidden}` : '',
    topCount: topCount(stack),
    topColor: topColor(stack),
  };
}

/** マスの中心の x（隣の六角の幅を 1 とする。pointy-top） */
export function cellX(i: number): number {
  const { q, r } = CELLS[i];
  return q + r / 2;
}

export type CursorDir = 'left' | 'right' | 'up' | 'down';

/**
 * キーボードのカーソルを動かす。左右は読み順の前後（端では止まる）、
 * 上下は 1 段上・下の段で横の位置がいちばん近いマス（同じ近さなら読み順で先）
 */
export function moveCursor(i: number, dir: CursorDir): number {
  if (dir === 'left') return Math.max(0, i - 1);
  if (dir === 'right') return Math.min(CELL_COUNT - 1, i + 1);
  const r = CELLS[i].r + (dir === 'up' ? -1 : 1);
  if (Math.abs(r) > RADIUS) return i;
  const x = cellX(i);
  let best = -1;
  let bestD = Infinity;
  CELLS.forEach((c, j) => {
    if (c.r !== r) return;
    const d = Math.abs(cellX(j) - x);
    if (d < bestD - 1e-9) {
      best = j;
      bestD = d;
    }
  });
  return best < 0 ? i : best;
}

/** 記録の区分 */
export function variantOf(mode: Mode): string {
  return mode === 'daily' ? 'daily' : '';
}

/**
 * 共有テキスト。**盤の状態は載せない**（文字列の組み立てだけ）。
 * 例：「六角タイル重ね 12/17 3,240 点 連鎖 5」
 */
export function shareText(params: { mode: Mode; score: number; maxChain: number; dateKey?: DateKey; url: string }): string {
  let label = 'いつでも';
  if (params.mode === 'daily' && params.dateKey) {
    const [, m, d] = params.dateKey.split('-').map(Number);
    label = `${m}/${d}`;
  }
  const score = params.score.toLocaleString('ja-JP');
  return `六角タイル重ね ${label} ${score} 点 連鎖 ${params.maxChain}\n${params.url}`;
}
