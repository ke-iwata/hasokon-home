/**
 * ジグソーパズルのロジック（純関数）。
 *
 * 仕様: docs/features/game-jigsaw.md
 *
 * ここが持つもの：ピース数と並び・ピースの形（凸凹）・落とし先の判定（吸着／置きっぱなし／山へ戻す）・
 * 山の並びと絞り込み・ヒント・今日の1枚・途中の状態の保存と読み込み・写真の切り抜き範囲。
 * 描画（canvas）と入力（ドラッグ・タップ・キーボード）は `app/jigsaw/Game.tsx`。
 *
 * ## 座標
 *
 * - ピースの番号は `row * cols + col`（左上から右へ）。番号が正しい位置そのもの
 * - 置きっぱなしのピースの位置は、**ピースのマス（凸凹を除いた四角）の左上**を
 *   **盤の幅・高さに対する比率**で持つ（盤の大きさが変わっても同じ場所に戻る）
 * - ピースの形の座標は「1マス＝1」の単位（マスの左上が原点）。凸は外へ最大 `TAB_HEIGHT` 出る
 *
 * ## つながったピースの塊は作らない
 *
 * 仕様書の「やらないこと」。正しい位置の近くで離したら固定するだけで、
 * 盤の外で2つをくっつけてまとめて動かすことはしない。
 */

import { ARTS, artById, type JigsawArt } from './jigsaw-art';
import { dailySeed, mulberry32, type DateKey } from './daily';

// ---- ピース数と並び ----

export const PIECE_COUNTS = [12, 24, 48, 96, 150] as const;
export type PieceCount = (typeof PIECE_COUNTS)[number];

/** 並びの短い辺と長い辺（12＝3×4 … 150＝10×15） */
export const GRID_SIZES: Record<PieceCount, { short: number; long: number }> = {
  12: { short: 3, long: 4 },
  24: { short: 4, long: 6 },
  48: { short: 6, long: 8 },
  96: { short: 8, long: 12 },
  150: { short: 10, long: 15 },
};

export type Orientation = 'landscape' | 'portrait';

export interface Grid {
  cols: number;
  rows: number;
}

/** ピース数と向きから並び。横長は列が多く、縦長は行が多い */
export function gridFor(count: PieceCount, orientation: Orientation): Grid {
  const g = GRID_SIZES[count];
  return orientation === 'landscape' ? { cols: g.long, rows: g.short } : { cols: g.short, rows: g.long };
}

export function isPieceCount(n: unknown): n is PieceCount {
  return typeof n === 'number' && (PIECE_COUNTS as readonly number[]).includes(n);
}

/** 表示領域の幅がこれ未満なら 150 ピースは選べない（スマホでは1マスが約36pxになる） */
export const WIDE_MIN_PX = 600;

/**
 * 選べるピース数。150 は幅 600px 以上だけ、自前の絵は `maxPieces` まで。
 * 写真は絵の上限を持たない（`artMax` を渡さない）
 */
export function isSelectable(count: PieceCount, viewportWidth: number, artMax?: number): boolean {
  if (count === 150 && viewportWidth < WIDE_MIN_PX) return false;
  if (artMax !== undefined && count > artMax) return false;
  return true;
}

/** 選べないときに選び直す先（選べる中で、元の数以下でいちばん大きいもの） */
export function clampCount(count: PieceCount, viewportWidth: number, artMax?: number): PieceCount {
  let best: PieceCount = 12;
  for (const c of PIECE_COUNTS) {
    if (c <= count && isSelectable(c, viewportWidth, artMax)) best = c;
  }
  return best;
}

/**
 * 写真を読み込むときの幅（px）。長い辺を `maxPx` までに縮める（拡大はしない）。
 * `createImageBitmap` の `resizeWidth` に渡し、原寸のビットマップを作らない
 * （24〜48MP の写真を原寸でデコードすると 100MB を超え、iOS でメモリが足りなくなる）。
 * 高さは渡さない（幅だけ渡せば縦横比が保たれ、向きの読み違いがあっても絵がゆがまない）
 */
export function photoTargetWidth(width: number, height: number, maxPx: number): number {
  const k = Math.min(1, maxPx / Math.max(width, height));
  return Math.max(1, Math.round(width * k));
}

/** 写真の向き。縦長なら行と列を入れ替える（ピース数は同じ） */
export function orientationOf(width: number, height: number): Orientation {
  return height > width ? 'portrait' : 'landscape';
}

/**
 * 写真を並びの縦横比に合わせて**中央で切り抜く**範囲（余白は足さない）。
 * 返す値は元の画像の px
 */
export function cropRect(srcW: number, srcH: number, grid: Grid): { sx: number; sy: number; sw: number; sh: number } {
  const target = grid.cols / grid.rows;
  if (srcW / srcH > target) {
    const sw = srcH * target;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH };
  }
  const sh = srcW / target;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
}

// ---- ピースの形 ----

/** 凸が外へ出る高さの上限（1マスに対する比率）。描くときはこのぶん余白を取る */
export const TAB_HEIGHT = 0.27;

/** 内側の辺1本ぶんの凸凹。`dir` が +1 なら右（縦の辺）／下（横の辺）へ凸 */
export interface Edge {
  dir: 1 | -1;
  /** 凸の中心のずれ（-0.06〜0.06） */
  shift: number;
  /** 凸の大きさ（0.9〜1.1） */
  size: number;
}

export interface Cut extends Grid {
  /** `h[r][c]`：マス (c, r) の下の辺（r は 0〜rows-2） */
  h: Edge[][];
  /** `v[r][c]`：マス (c, r) の右の辺（c は 0〜cols-2） */
  v: Edge[][];
}

function hash3(seed: number, a: number, b: number, axis: number): number {
  let h = seed ^ Math.imul(a + 1, 0x27d4eb2d) ^ Math.imul(b + 1, 0x165667b1) ^ Math.imul(axis + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) | 0;
}

function edgeFrom(seed: number, a: number, b: number, axis: number): Edge {
  const r = mulberry32(hash3(seed, a, b, axis));
  return { dir: r() < 0.5 ? 1 : -1, shift: (r() - 0.5) * 0.12, size: 0.9 + r() * 0.2 };
}

/**
 * 盤の切り方。**横長の並びで決めた切り方を、縦長では転置して使う**
 * （同じ種なら、端末の向きが違っても同じピースの形になる）
 */
export function makeCut(grid: Grid, seed: number): Cut {
  const { cols, rows } = grid;
  const portrait = rows > cols;
  const h: Edge[][] = [];
  const v: Edge[][] = [];
  for (let r = 0; r < rows - 1; r++) {
    h.push([]);
    for (let c = 0; c < cols; c++) {
      // 横長の座標 (col=r', row=c') に直すと、縦長の「横の辺」は横長の「縦の辺」
      h[r].push(portrait ? edgeFrom(seed, c, r, 1) : edgeFrom(seed, r, c, 0));
    }
  }
  for (let r = 0; r < rows; r++) {
    v.push([]);
    for (let c = 0; c < cols - 1; c++) {
      v[r].push(portrait ? edgeFrom(seed, c, r, 0) : edgeFrom(seed, r, c, 1));
    }
  }
  return { cols, rows, h, v };
}

type Pt = [number, number];

/**
 * 1本の辺の形。辺の方向に t（0→1）、法線方向に h（+ が右／下）。
 * 3次ベジェの点を [始点, 制御1, 制御2, 終点, 制御1, 制御2, 終点 …] で返す
 */
export function edgeCurve(edge: Edge | null): Pt[] {
  if (!edge) return [[0, 0], [1 / 3, 0], [2 / 3, 0], [1, 0]];
  const s = edge.size;
  const c = 0.5 + edge.shift;
  const d = edge.dir;
  // 中心 c・大きさ s の凸。首を細くして、はまったときに抜けない形にする
  const T = (t: number) => c + (t - 0.5) * s;
  const H = (h: number) => h * s * d;
  const base: Pt[] = [
    [0, 0],
    [T(0.2), 0],
    [T(0.32), 0],
    [T(0.38), 0],
    [T(0.44), 0],
    [T(0.42), H(0.05)],
    [T(0.39), H(0.1)],
    [T(0.35), H(0.17)],
    [T(0.42), H(0.235)],
    [T(0.5), H(0.235)],
    [T(0.58), H(0.235)],
    [T(0.65), H(0.17)],
    [T(0.61), H(0.1)],
    [T(0.58), H(0.05)],
    [T(0.56), 0],
    [T(0.62), 0],
    [T(0.68), 0],
    [T(0.8), 0],
    [1, 0],
  ];
  return base;
}

function edgeAt(cut: Cut, index: number, side: 'top' | 'right' | 'bottom' | 'left'): Edge | null {
  const c = index % cut.cols;
  const r = Math.floor(index / cut.cols);
  switch (side) {
    case 'top':
      return r > 0 ? cut.h[r - 1][c] : null;
    case 'bottom':
      return r < cut.rows - 1 ? cut.h[r][c] : null;
    case 'left':
      return c > 0 ? cut.v[r][c - 1] : null;
    case 'right':
      return c < cut.cols - 1 ? cut.v[r][c] : null;
  }
}

/**
 * ピースの輪郭（SVG の path 文字列。canvas では `new Path2D(…)` にそのまま渡せる）。
 * 単位は1マス＝1、原点はマスの左上。時計回り（上→右→下→左）
 */
export function piecePath(cut: Cut, index: number): string {
  const n = (v: number) => Math.round(v * 10000) / 10000;
  const segs: string[] = [];
  const emit = (pts: Pt[], map: (p: Pt) => Pt, reverse: boolean) => {
    const list = reverse ? [...pts].reverse() : pts;
    const m = list.map(map);
    if (segs.length === 0) segs.push(`M${n(m[0][0])},${n(m[0][1])}`);
    for (let i = 1; i + 2 < m.length; i += 3) {
      segs.push(`C${n(m[i][0])},${n(m[i][1])} ${n(m[i + 1][0])},${n(m[i + 1][1])} ${n(m[i + 2][0])},${n(m[i + 2][1])}`);
    }
  };
  emit(edgeCurve(edgeAt(cut, index, 'top')), ([t, h]) => [t, h], false);
  emit(edgeCurve(edgeAt(cut, index, 'right')), ([t, h]) => [1 + h, t], false);
  emit(edgeCurve(edgeAt(cut, index, 'bottom')), ([t, h]) => [t, 1 + h], true);
  emit(edgeCurve(edgeAt(cut, index, 'left')), ([t, h]) => [h, t], true);
  return `${segs.join('')}Z`;
}

// ---- ピースの状態 ----

/** 回転（0〜3、90°ずつ右回り） */
export type Rot = 0 | 1 | 2 | 3;

export type PieceState =
  | { at: 'tray'; rot: Rot }
  | { at: 'loose'; x: number; y: number; rot: Rot; z: number }
  | { at: 'placed' };

export interface Puzzle extends Grid {
  seed: number;
  /** 上級の「90°回転あり」 */
  rotate: boolean;
  pieces: PieceState[];
  /** 山の並び（ピースの番号）。山にあるピースはこの順に出す */
  trayOrder: number[];
  /** 置きっぱなしの重なり順の次の値 */
  nextZ: number;
  hints: number;
}

export interface NewPuzzleOptions extends Grid {
  seed: number;
  rotate: boolean;
}

function shuffled(n: number, rnd: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * 新しい盤。山の並びと（回転ありなら）向きは `rnd` で決める。
 * 今日の1枚は種から作った `rnd` を渡すので、全員が同じ山になる
 */
export function newPuzzle(opts: NewPuzzleOptions, rnd: () => number): Puzzle {
  const n = opts.cols * opts.rows;
  const trayOrder = shuffled(n, rnd);
  const pieces: PieceState[] = Array.from({ length: n }, () => ({
    at: 'tray' as const,
    rot: (opts.rotate ? Math.floor(rnd() * 4) : 0) as Rot,
  }));
  return { cols: opts.cols, rows: opts.rows, seed: opts.seed, rotate: opts.rotate, pieces, trayOrder, nextZ: 1, hints: 0 };
}

export function pieceCount(p: Grid): number {
  return p.cols * p.rows;
}

export function isEdgePiece(grid: Grid, index: number): boolean {
  const c = index % grid.cols;
  const r = Math.floor(index / grid.cols);
  return r === 0 || c === 0 || r === grid.rows - 1 || c === grid.cols - 1;
}

export function remaining(p: Puzzle): number {
  return p.pieces.filter((s) => s.at !== 'placed').length;
}

export function isComplete(p: Puzzle): boolean {
  return p.pieces.every((s) => s.at === 'placed');
}

export type TrayFilter = 'all' | 'edge' | 'inner';

/** 山に出すピース（山の並び順。絞り込みつき） */
export function trayPieces(p: Puzzle, filter: TrayFilter = 'all'): number[] {
  return p.trayOrder.filter((i) => {
    if (p.pieces[i].at !== 'tray') return false;
    if (filter === 'edge') return isEdgePiece(p, i);
    if (filter === 'inner') return !isEdgePiece(p, i);
    return true;
  });
}

/** 置きっぱなしのピース（重なりの下から順） */
export function loosePieces(p: Puzzle): number[] {
  const list: { i: number; z: number }[] = [];
  p.pieces.forEach((s, i) => {
    if (s.at === 'loose') list.push({ i, z: s.z });
  });
  return list.sort((a, b) => a.z - b.z).map((e) => e.i);
}

/** 正しい位置（マスの左上。盤に対する比率） */
export function homeOf(grid: Grid, index: number): { x: number; y: number } {
  return { x: (index % grid.cols) / grid.cols, y: Math.floor(index / grid.cols) / grid.rows };
}

/** 吸い付く範囲（1マスに対する比率） */
export const SNAP_RATIO = 0.25;

/** 置きっぱなしにできる範囲（ピースの左上。盤に対する比率） */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** 置きっぱなしの位置を、いまの置ける範囲に収める（画面の大きさが変わったあと・再開したときに使う） */
export function clampPoint(x: number, y: number, bounds: Bounds): { x: number; y: number } {
  return {
    x: Math.min(bounds.maxX, Math.max(bounds.minX, x)),
    y: Math.min(bounds.maxY, Math.max(bounds.minY, y)),
  };
}

/** 画面の配置（canvas の px）。`workBounds` が使う分だけ */
export interface WorkArea {
  cell: number;
  /** 盤の左上 */
  bx: number;
  by: number;
  /** 置きっぱなしにできる範囲 */
  work: { x: number; y: number; w: number; h: number };
}

/** 置きっぱなしにできる範囲（canvas の px）を、ピースの左上の盤に対する比率に直す */
export function workBounds(l: WorkArea, grid: Grid): Bounds {
  const bw = l.cell * grid.cols;
  const bh = l.cell * grid.rows;
  return {
    minX: (l.work.x - l.bx) / bw,
    minY: (l.work.y - l.by) / bh,
    maxX: (l.work.x + l.work.w - l.cell - l.bx) / bw,
    maxY: (l.work.y + l.work.h - l.cell - l.by) / bh,
  };
}

export type Drop = { kind: 'placed' } | { kind: 'loose'; x: number; y: number } | { kind: 'tray' };

/**
 * 離したときにどうなるか。
 *
 * - 山の上で離した → 山へ戻す
 * - 向きが正しく、正しい位置から縦横とも 1/4 マス以内 → 吸い付いて固定
 * - それ以外 → 離した場所に置きっぱなし（置ける範囲に収める）
 *
 * `x` / `y` はピースのマスの左上（盤に対する比率）
 */
export function resolveDrop(
  p: Puzzle,
  index: number,
  at: { x: number; y: number; overTray: boolean },
  bounds: Bounds,
): Drop {
  if (at.overTray) return { kind: 'tray' };
  const state = p.pieces[index];
  const rot = state.at === 'placed' ? 0 : state.rot;
  const home = homeOf(p, index);
  const dx = Math.abs(at.x - home.x) * p.cols;
  const dy = Math.abs(at.y - home.y) * p.rows;
  if (rot === 0 && dx <= SNAP_RATIO + 1e-9 && dy <= SNAP_RATIO + 1e-9) return { kind: 'placed' };
  return {
    kind: 'loose',
    x: Math.min(bounds.maxX, Math.max(bounds.minX, at.x)),
    y: Math.min(bounds.maxY, Math.max(bounds.minY, at.y)),
  };
}

/** 落とし先を反映する。固定済みのピースは動かさない */
export function applyDrop(p: Puzzle, index: number, drop: Drop): Puzzle {
  const state = p.pieces[index];
  if (!state || state.at === 'placed') return p;
  const pieces = p.pieces.slice();
  let { trayOrder, nextZ } = p;
  if (drop.kind === 'placed') {
    pieces[index] = { at: 'placed' };
  } else if (drop.kind === 'tray') {
    pieces[index] = { at: 'tray', rot: state.rot };
    // 山へ戻したピースは山の先頭に出す（いま手放したものを見失わない）
    trayOrder = [index, ...trayOrder.filter((i) => i !== index)];
  } else {
    pieces[index] = { at: 'loose', x: drop.x, y: drop.y, rot: state.rot, z: nextZ };
    nextZ += 1;
  }
  return { ...p, pieces, trayOrder, nextZ };
}

/** 90°右に回す（回転ありのときだけ。固定済みは回らない） */
export function rotatePiece(p: Puzzle, index: number): Puzzle {
  const state = p.pieces[index];
  if (!p.rotate || !state || state.at === 'placed') return p;
  const pieces = p.pieces.slice();
  pieces[index] = { ...state, rot: ((state.rot + 1) % 4) as Rot };
  return { ...p, pieces };
}

/** 「並べ直す」：固定していないピースをすべて山へ戻し、山の並びを混ぜ直す */
export function gatherAll(p: Puzzle, rnd: () => number): Puzzle {
  const pieces = p.pieces.map((s): PieceState => (s.at === 'loose' ? { at: 'tray', rot: s.rot } : s));
  return { ...p, pieces, trayOrder: shuffled(pieceCount(p), rnd) };
}

/**
 * ヒントで光らせるピース。ふちが残っていればふちから（ふちから組むのが定石）、
 * 置きっぱなしより山のピースを先に。残りが無ければ null
 */
export function hintPiece(p: Puzzle): number | null {
  const left = p.pieces.map((s, i) => ({ s, i })).filter((e) => e.s.at !== 'placed');
  if (left.length === 0) return null;
  const order = new Map(p.trayOrder.map((i, k) => [i, k]));
  left.sort((a, b) => {
    const ea = isEdgePiece(p, a.i) ? 0 : 1;
    const eb = isEdgePiece(p, b.i) ? 0 : 1;
    if (ea !== eb) return ea - eb;
    const ta = a.s.at === 'tray' ? 0 : 1;
    const tb = b.s.at === 'tray' ? 0 : 1;
    if (ta !== tb) return ta - tb;
    return (order.get(a.i) ?? 0) - (order.get(b.i) ?? 0);
  });
  return left[0].i;
}

/** ヒントを1回使う */
export function takeHint(p: Puzzle): Puzzle {
  return { ...p, hints: p.hints + 1 };
}

// ---- 読み上げの名前 ----

/**
 * ピースの名前（canvas の外に置く読み上げ用の一覧で使う）。
 * 角は「ふち・左上の角」、辺は「ふち・上の辺・3列目」、なかは「3列目・2行目の候補」
 */
export function pieceName(grid: Grid, index: number): string {
  const c = index % grid.cols;
  const r = Math.floor(index / grid.cols);
  const top = r === 0;
  const bottom = r === grid.rows - 1;
  const left = c === 0;
  const right = c === grid.cols - 1;
  if ((top || bottom) && (left || right)) {
    const corner = top ? (left ? '左上' : '右上') : left ? '左下' : '右下';
    return `ふち・${corner}の角`;
  }
  if (top) return `ふち・上の辺・${c + 1}列目`;
  if (bottom) return `ふち・下の辺・${c + 1}列目`;
  if (left) return `ふち・左の辺・${r + 1}行目`;
  if (right) return `ふち・右の辺・${r + 1}行目`;
  return `${c + 1}列目・${r + 1}行目の候補`;
}

/** マスの名前（キーボードで置き場所を動かすときに読む） */
export function cellName(col: number, row: number): string {
  return `${col + 1}列目・${row + 1}行目`;
}

/** 矢印キーで置き場所のマスを動かす。盤の外へは出ない */
export function moveCursor(grid: Grid, cell: { col: number; row: number }, key: string): { col: number; row: number } | null {
  const d: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  const m = d[key];
  if (!m) return null;
  return {
    col: Math.min(grid.cols - 1, Math.max(0, cell.col + m[0])),
    row: Math.min(grid.rows - 1, Math.max(0, cell.row + m[1])),
  };
}

// ---- 今日の1枚 ----

/**
 * 今日の1枚の生成手順の版。
 * **絵の一覧（`ARTS`）を増減・並べ替えたら、または選び方を変えたら上げる**
 * （上げないと、同じ日に端末ごとに絵が変わる）
 */
export const JIGSAW_DAILY_VERSION = 1;

/** 今日の1枚のピース数 */
export const DAILY_COUNT: PieceCount = 48;

/** 今日の1枚の候補（48 ピース以上に耐える絵だけ） */
export function dailyCandidates(): JigsawArt[] {
  return ARTS.filter((a) => a.maxPieces >= DAILY_COUNT);
}

/** 日付から今日の1枚（絵・ピースの切り方の種） */
export function dailyPick(key: DateKey): { art: JigsawArt; seed: number } {
  const seed = dailySeed(key, JIGSAW_DAILY_VERSION);
  const rnd = mulberry32(seed);
  const list = dailyCandidates();
  const art = list[Math.floor(rnd() * list.length)];
  return { art, seed: Math.floor(rnd() * 0x7fffffff) };
}

// ---- 記録と計測 ----

export type Source = 'art' | 'daily' | 'photo';

/** 記録の区分。ピース数ごとのベスト。今日の1枚は別の区分（連続日数を持つ） */
export function variantOf(source: Source, count: PieceCount): string {
  return source === 'daily' ? 'daily' : String(count);
}

/** 計測の action。出どころとピース数だけ（画像の情報は載せない） */
export function clearAction(source: Source, count: number): string {
  return `clear-${source}-${count}`;
}

// ---- 途中の状態の保存 ----

/** 保存のキー。中身の形を壊す変更をしたら v を上げる */
export const SAVE_KEY = 'jigsaw:v1:resume';

export interface SaveData {
  source: Source;
  /** 自前の絵・今日の1枚の絵 */
  artId?: string;
  /** 今日の1枚の日付（日付が変わったら続きは出さない） */
  date?: DateKey;
  count: PieceCount;
  puzzle: Puzzle;
  elapsedMs: number;
}

type Encoded = [0, Rot] | [1, number, number, Rot, number] | [2];

function encodePiece(s: PieceState): Encoded {
  if (s.at === 'tray') return [0, s.rot];
  if (s.at === 'loose') return [1, Math.round(s.x * 10000) / 10000, Math.round(s.y * 10000) / 10000, s.rot, s.z];
  return [2];
}

function isRot(v: unknown): v is Rot {
  return v === 0 || v === 1 || v === 2 || v === 3;
}

function decodePiece(v: unknown): PieceState | null {
  if (!Array.isArray(v)) return null;
  if (v[0] === 0 && isRot(v[1])) return { at: 'tray', rot: v[1] };
  if (v[0] === 1 && Number.isFinite(v[1]) && Number.isFinite(v[2]) && isRot(v[3]) && Number.isFinite(v[4])) {
    return { at: 'loose', x: v[1], y: v[2], rot: v[3], z: v[4] };
  }
  if (v[0] === 2) return { at: 'placed' };
  return null;
}

/** 保存する文字列。写真そのものは入れない（写真の盤は「写真をもう一度選ぶ」） */
export function serialize(data: SaveData): string {
  const p = data.puzzle;
  return JSON.stringify({
    v: 1,
    source: data.source,
    artId: data.artId,
    date: data.date,
    count: data.count,
    cols: p.cols,
    rows: p.rows,
    seed: p.seed,
    rotate: p.rotate,
    pieces: p.pieces.map(encodePiece),
    tray: p.trayOrder,
    nextZ: p.nextZ,
    hints: p.hints,
    ms: Math.max(0, Math.round(data.elapsedMs)),
  });
}

/** 保存を読む。形が崩れていれば null（続きは出さず、新しく始める） */
export function deserialize(text: string | null): SaveData | null {
  if (!text) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object' || o.v !== 1) return null;
  const source = o.source;
  if (source !== 'art' && source !== 'daily' && source !== 'photo') return null;
  if (!isPieceCount(o.count)) return null;
  const count = o.count;
  const cols = o.cols;
  const rows = o.rows;
  if (typeof cols !== 'number' || typeof rows !== 'number') return null;
  const g = GRID_SIZES[count];
  const fits = (cols === g.long && rows === g.short) || (cols === g.short && rows === g.long);
  if (!fits) return null;
  if (source !== 'photo' && (typeof o.artId !== 'string' || !artById(o.artId))) return null;
  if (source === 'daily' && typeof o.date !== 'string') return null;
  if (!Array.isArray(o.pieces) || o.pieces.length !== count) return null;
  const pieces: PieceState[] = [];
  for (const e of o.pieces) {
    const s = decodePiece(e);
    if (!s) return null;
    pieces.push(s);
  }
  const tray = o.tray;
  if (!Array.isArray(tray) || tray.length !== count) return null;
  const seen = new Set<number>();
  for (const i of tray) {
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= count || seen.has(i)) return null;
    seen.add(i);
  }
  if (typeof o.seed !== 'number' || typeof o.rotate !== 'boolean') return null;
  // 回転なしの盤に向きのずれたピースがあると、吸い付かず完成できなくなる（壊れたデータのときだけ）
  if (!o.rotate && pieces.some((p) => p.at !== 'placed' && p.rot !== 0)) return null;
  const nextZ = typeof o.nextZ === 'number' ? o.nextZ : 1;
  const hints = typeof o.hints === 'number' && o.hints >= 0 ? Math.floor(o.hints) : 0;
  const ms = typeof o.ms === 'number' && o.ms >= 0 ? o.ms : 0;
  return {
    source,
    artId: typeof o.artId === 'string' ? o.artId : undefined,
    date: typeof o.date === 'string' ? o.date : undefined,
    count,
    puzzle: { cols, rows, seed: o.seed | 0, rotate: o.rotate, pieces, trayOrder: tray as number[], nextZ, hints },
    elapsedMs: ms,
  };
}

/**
 * 保存した続きを今の状況で使えるか。
 * 今日の1枚は日付が変わったら使わない。完成済みも使わない
 */
export function canResume(data: SaveData | null, today: DateKey): data is SaveData {
  if (!data) return false;
  if (isComplete(data.puzzle)) return false;
  if (data.source === 'daily' && data.date !== today) return false;
  return true;
}

/** 新しい盤の種 */
export function newSeed(rnd: () => number): number {
  return Math.floor(rnd() * 0x7fffffff);
}

/** `localStorage` のうち、ここで使う部分だけ（テストでは差し替える） */
export interface ResumeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 保存してある続きを読む。読めない・壊れているときは null */
export function readResume(storage: ResumeStorage | null): SaveData | null {
  try {
    return deserialize(storage?.getItem(SAVE_KEY) ?? null);
  } catch {
    return null;
  }
}

/**
 * 続きを書く（`null` か完成済みなら消す）。
 * 書けなくても遊べる（プライベートブラウズ・容量超過では、続きを持たないだけ）
 */
export function writeResume(storage: ResumeStorage | null, data: SaveData | null): void {
  try {
    if (!storage) return;
    if (!data || isComplete(data.puzzle)) storage.removeItem(SAVE_KEY);
    else storage.setItem(SAVE_KEY, serialize(data));
  } catch {
    // 何もしない
  }
}

/** ブラウザの `localStorage`。触るだけで投げる環境があるので try で包む */
export function browserStorage(): ResumeStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
