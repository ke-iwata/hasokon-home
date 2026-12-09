/**
 * タングラム（7まいの板のシルエットパズル）のロジック。純関数だけ。
 *
 * 仕様: docs/features/game-tangram.md
 *
 * ## 座標は (a + b√2)/2 の整数の組で持つ
 *
 * 板は 45° 刻みで回るので、頂点の座標に √2 が入る。浮動小数で持つと「ぴったり重なった」
 * かどうかが誤差で揺れるので、**座標の各成分を `[a, b]`（＝ (a + b√2)/2。a, b は整数）**で持つ。
 *
 * - 板の基準の頂点は整数（小さい三角の短い辺が √2、斜辺が 2）。45° 回すと (x − y)/√2 が
 *   出るが、これは (0 + (x − y)√2)/2 なので、**分母 2 で閉じる**
 * - 回転は**毎回、基準の向きから k×45°（k = 0〜7）で計算し直す**（回転を積み重ねない）。
 *   積み重ねると 1/√2 が掛かるたびに分母が増える
 * - 置ける位置は**頂点どうしの吸い付き**でしか決まらない（`snapPose`）。吸い付いた板の
 *   平行移動は「相手の頂点 − 自分の頂点」なので、必ずこの形に乗る
 *
 * 比べるのはすべて整数。a + b√2 の正負は a² と 2b² の比較で決める（`sign2`）。
 * 重なりの面積だけは割り算が要るので、√2 の体 Q(√2) の分数を BigInt で持つ（`F`）。
 *
 * ## 画面の向き
 *
 * y は下向き（SVG と同じ）。角度の向きは数式どおり（x から y へ）で、画面では時計回りに見える。
 */

/** 実数 (a + b√2)/2。a, b は整数 */
export type R = readonly [number, number];

/** 平面の点（各成分が (a + b√2)/2） */
export interface XY {
  readonly x: R;
  readonly y: R;
}

export const SQRT2 = Math.SQRT2;

/** 回転の段（k×45°） */
export type Rot = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

// ---------------------------------------------------------------- 実数 (a + b√2)/2

export const r = (a: number, b = 0): R => [a, b];
/** 整数 n を (a + b√2)/2 の形に */
export const rInt = (n: number): R => [2 * n, 0];
export const rAdd = (p: R, q: R): R => [p[0] + q[0], p[1] + q[1]];
export const rSub = (p: R, q: R): R => [p[0] - q[0], p[1] - q[1]];
export const rNeg = (p: R): R => [-p[0], -p[1]];
export const rEq = (p: R, q: R): boolean => p[0] === q[0] && p[1] === q[1];
export const rFloat = (p: R): number => (p[0] + p[1] * SQRT2) / 2;

/** a + b√2 の符号（-1 / 0 / 1）。浮動小数を使わない */
export function sign2(a: number, b: number): -1 | 0 | 1 {
  if (a >= 0 && b >= 0) return a === 0 && b === 0 ? 0 : 1;
  if (a <= 0 && b <= 0) return -1;
  // 符号が違う：|a| と |b|√2 を比べる（2乗どうし）
  const aa = a * a;
  const bb = 2 * b * b;
  if (a > 0) return aa > bb ? 1 : aa < bb ? -1 : 0;
  return bb > aa ? 1 : bb < aa ? -1 : 0;
}

/** 積 p·q の 4 倍を [a, b]（＝ a + b√2）で返す。符号の比較にだけ使う */
function rMul4(p: R, q: R): [number, number] {
  return [p[0] * q[0] + 2 * p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
}

export const xyEq = (p: XY, q: XY): boolean => rEq(p.x, q.x) && rEq(p.y, q.y);
export const xyAdd = (p: XY, q: XY): XY => ({ x: rAdd(p.x, q.x), y: rAdd(p.y, q.y) });
export const xySub = (p: XY, q: XY): XY => ({ x: rSub(p.x, q.x), y: rSub(p.y, q.y) });
export const xyFloat = (p: XY): [number, number] => [rFloat(p.x), rFloat(p.y)];
export const xyKey = (p: XY): string => `${p.x[0]},${p.x[1]},${p.y[0]},${p.y[1]}`;

/** (q − p) × (s − p) の 4 倍の符号 */
function crossSign(p: XY, q: XY, s: XY): -1 | 0 | 1 {
  const u = xySub(q, p);
  const v = xySub(s, p);
  const a = rMul4(u.x, v.y);
  const b = rMul4(u.y, v.x);
  return sign2(a[0] - b[0], a[1] - b[1]);
}

// ---------------------------------------------------------------- 板

export type PieceKind = 'L' | 'M' | 'S' | 'Q' | 'P';

export interface KindDef {
  /** 基準の向きの頂点（整数）。頂点 0 が原点 */
  base: readonly (readonly [number, number])[];
  /** 面積（小さい三角 = 1） */
  area: number;
  /** 裏返すと形が変わるか（裏返しのボタンはこれが true の板だけに効く） */
  chiral: boolean;
  /** 画面の名前 */
  name: string;
}

/**
 * 七巧板の5種類の形。小さい三角の短い辺を √2 とする（斜辺 2・面積 1）。
 * 合わせると 4×4 の正方形（面積 16）になる。
 */
export const KINDS: Readonly<Record<PieceKind, KindDef>> = {
  L: { base: [[0, 0], [4, 0], [2, 2]], area: 4, chiral: false, name: '大きい三角' },
  M: { base: [[0, 0], [2, 0], [0, 2]], area: 2, chiral: false, name: '中の三角' },
  S: { base: [[0, 0], [2, 0], [1, 1]], area: 1, chiral: false, name: '小さい三角' },
  Q: { base: [[0, 0], [1, 1], [0, 2], [-1, 1]], area: 2, chiral: false, name: '正方形' },
  P: { base: [[0, 0], [1, -1], [1, 1], [0, 2]], area: 2, chiral: true, name: '平行四辺形' },
};

export type PieceId = 'L1' | 'L2' | 'M' | 'S1' | 'S2' | 'Q' | 'P';

export interface PieceSet {
  id: string;
  name: string;
  pieces: readonly { id: PieceId; kind: PieceKind }[];
  /** 7まいの面積の合計（影の面積の検査はセットごとのこの値で行う） */
  totalArea: number;
}

/**
 * 板のセット。**セットごとに面積の合計を持つ**（「16」は七巧板の値）。
 *
 * 「清少納言知恵の板」（1742年）は、板の形を公的機関の資料で確かめられるまで入れない
 * （仕様書の「知恵の板の板の形の出典」。確かめられなければ最初のリリースから外す）。
 */
export const PIECE_SETS = {
  tangram: {
    id: 'tangram',
    name: '七巧板',
    pieces: [
      { id: 'L1', kind: 'L' },
      { id: 'L2', kind: 'L' },
      { id: 'M', kind: 'M' },
      { id: 'S1', kind: 'S' },
      { id: 'S2', kind: 'S' },
      { id: 'Q', kind: 'Q' },
      { id: 'P', kind: 'P' },
    ],
    totalArea: 16,
  },
} as const satisfies Record<string, PieceSet>;

export type PieceSetId = keyof typeof PIECE_SETS;

export const PIECE_IDS: readonly PieceId[] = PIECE_SETS.tangram.pieces.map((p) => p.id);

export function kindOf(id: PieceId, set: PieceSet = PIECE_SETS.tangram): PieceKind {
  const found = set.pieces.find((p) => p.id === id);
  if (!found) throw new Error(`unknown piece ${id}`);
  return found.kind;
}

export function setArea(set: PieceSet): number {
  return set.pieces.reduce((sum, p) => sum + KINDS[p.kind].area, 0);
}

/** 板の置き方。平行移動 t は頂点 0 の行き先 */
export interface Pose {
  id: PieceId;
  k: Rot;
  flip: boolean;
  t: XY;
}

/**
 * 基準の頂点 (x, y)（整数）を、裏返し → k×45° 回した点。
 * **毎回基準から計算し直す**ので、分母は 2 を超えない。
 */
export function rotatePoint(x: number, y: number, k: Rot, flip: boolean): XY {
  const fx = flip ? -x : x;
  // 90° の倍数ぶんは整数のまま回す
  let px = fx;
  let py = y;
  for (let i = 0; i < k >> 1; i++) [px, py] = [-py, px];
  if (k % 2 === 0) return { x: rInt(px), y: rInt(py) };
  // 45°：(x − y)/√2, (x + y)/√2 ＝ (0 + (x − y)√2)/2, (0 + (x + y)√2)/2
  return { x: [0, px - py], y: [0, px + py] };
}

/** 板の形（回転・裏返しのあと、頂点 0 が原点） */
export function shapeOf(kind: PieceKind, k: Rot, flip: boolean): XY[] {
  const pts = KINDS[kind].base.map(([x, y]) => rotatePoint(x, y, k, flip));
  // 裏返すと頂点の並びの向きが逆になるので、並べ直して向きをそろえる
  return flip ? [pts[0], ...pts.slice(1).reverse()] : pts;
}

export function poseVertices(pose: Pose, set: PieceSet = PIECE_SETS.tangram): XY[] {
  return shapeOf(kindOf(pose.id, set), pose.k, pose.flip).map((p) => xyAdd(p, pose.t));
}

/** 多角形の符号つき面積の 2 倍を [a, b]（＝ (a + b√2)/4 … を 4 倍した a + b√2）で */
function area4(pts: readonly XY[]): [number, number] {
  let a = 0;
  let b = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const m1 = rMul4(p.x, q.y);
    const m2 = rMul4(q.x, p.y);
    a += m1[0] - m2[0];
    b += m1[1] - m2[1];
  }
  return [a, b];
}

/** 多角形の面積（ちょうど (a + b√2)/8 の形。板の面積の検査は整数になる） */
export function polygonAreaExact(pts: readonly XY[]): { a: number; b: number } {
  // 面積 = |Σ| / 2、Σ = (a + b√2)/4 → 面積 = (a + b√2)/8
  const [a, b] = area4(pts);
  return sign2(a, b) < 0 ? { a: -a, b: -b } : { a, b };
}

// ---------------------------------------------------------------- 重なり（分離軸）

/**
 * 2つの凸多角形の**内部**が重なるか。辺どうしが接するだけなら重ならない。
 * 分離軸（各辺の法線への射影）で判定する。掛け算と符号だけなので厳密。
 */
export function interiorsOverlap(a: readonly XY[], b: readonly XY[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const n: XY = { x: rNeg(rSub(q.y, p.y)), y: rSub(q.x, p.x) };
      const proj = (s: XY): [number, number] => {
        const m1 = rMul4(s.x, n.x);
        const m2 = rMul4(s.y, n.y);
        return [m1[0] + m2[0], m1[1] + m2[1]];
      };
      const pa = a.map(proj);
      const pb = b.map(proj);
      const cmp = (u: [number, number], v: [number, number]) => sign2(u[0] - v[0], u[1] - v[1]);
      const max = (xs: [number, number][]) => xs.reduce((m, x) => (cmp(x, m) > 0 ? x : m));
      const min = (xs: [number, number][]) => xs.reduce((m, x) => (cmp(x, m) < 0 ? x : m));
      if (cmp(max(pa), min(pb)) <= 0 || cmp(max(pb), min(pa)) <= 0) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------- Q(√2) の分数（重なりの面積）

/** (p + q√2)/d。d > 0。BigInt で持つ（掛け算で桁が増えるため） */
type F = readonly [bigint, bigint, bigint];

function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
}

function fNorm(p: bigint, q: bigint, d: bigint): F {
  if (d < 0n) [p, q, d] = [-p, -q, -d];
  const g = gcd(gcd(p, q), d) || 1n;
  return [p / g, q / g, d / g];
}

const fOf = (v: R): F => fNorm(BigInt(v[0]), BigInt(v[1]), 2n);
const fAdd = (x: F, y: F): F => fNorm(x[0] * y[2] + y[0] * x[2], x[1] * y[2] + y[1] * x[2], x[2] * y[2]);
const fSub = (x: F, y: F): F => fAdd(x, [-y[0], -y[1], y[2]]);
const fMul = (x: F, y: F): F => fNorm(x[0] * y[0] + 2n * x[1] * y[1], x[0] * y[1] + x[1] * y[0], x[2] * y[2]);
function fDiv(x: F, y: F): F {
  // 1/(p + q√2) = (p − q√2)/(p² − 2q²)
  const den = y[0] * y[0] - 2n * y[1] * y[1];
  if (den === 0n) throw new Error('division by zero');
  const inv: F = fNorm(y[0] * y[2], -y[1] * y[2], den);
  return fMul(x, inv);
}
function fSign(x: F): -1 | 0 | 1 {
  const [p, q] = x;
  if (p >= 0n && q >= 0n) return p === 0n && q === 0n ? 0 : 1;
  if (p <= 0n && q <= 0n) return -1;
  const pp = p * p;
  const qq = 2n * q * q;
  if (p > 0n) return pp > qq ? 1 : pp < qq ? -1 : 0;
  return qq > pp ? 1 : qq < pp ? -1 : 0;
}

type FP = readonly [F, F];

function fCross(o: FP, a: FP, b: FP): F {
  return fSub(fMul(fSub(a[0], o[0]), fSub(b[1], o[1])), fMul(fSub(a[1], o[1]), fSub(b[0], o[0])));
}

function fArea2(pts: readonly FP[]): F {
  let s: F = [0n, 0n, 1n];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    s = fAdd(s, fSub(fMul(p[0], q[1]), fMul(q[0], p[1])));
  }
  return s;
}

/** 凸多角形どうしの共通部分の面積（厳密。Sutherland–Hodgman） */
function intersectionArea(subject: readonly XY[], clip: readonly XY[]): F {
  let out: FP[] = subject.map((p) => [fOf(p.x), fOf(p.y)]);
  const c: FP[] = clip.map((p) => [fOf(p.x), fOf(p.y)]);
  const orient = fSign(fArea2(c));
  for (let i = 0; i < c.length && out.length > 0; i++) {
    const e0 = c[i];
    const e1 = c[(i + 1) % c.length];
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j];
      const q = input[(j + 1) % input.length];
      const cp = fCross(e0, e1, p);
      const cq = fCross(e0, e1, q);
      const inP = fSign(cp) * orient >= 0;
      const inQ = fSign(cq) * orient >= 0;
      if (inP) out.push(p);
      if (inP !== inQ) {
        const t = fDiv(cp, fSub(cp, cq));
        out.push([fAdd(p[0], fMul(t, fSub(q[0], p[0]))), fAdd(p[1], fMul(t, fSub(q[1], p[1])))]);
      }
    }
  }
  if (out.length < 3) return [0n, 0n, 1n];
  const a2 = fArea2(out);
  const abs = fSign(a2) < 0 ? fNorm(-a2[0], -a2[1], a2[2]) : a2;
  return fNorm(abs[0], abs[1], abs[2] * 2n);
}

// ---------------------------------------------------------------- 影（お題）

/** 方向（8方位）の番号。0 = +x、2 = +y（画面の下）。辺は必ずこのどれか */
export function directionOf(v: XY): number {
  const sx = sign2(v.x[0], v.x[1]);
  const sy = sign2(v.y[0], v.y[1]);
  if (sx === 0 && sy === 0) throw new Error('zero vector');
  if (sx !== 0 && sy !== 0) {
    const ax = sx < 0 ? rNeg(v.x) : v.x;
    const ay = sy < 0 ? rNeg(v.y) : v.y;
    if (!rEq(ax, ay)) throw new Error('not a 45° direction');
  }
  const table: Record<string, number> = {
    '1,0': 0, '1,1': 1, '0,1': 2, '-1,1': 3, '-1,0': 4, '-1,-1': 5, '0,-1': 6, '1,-1': 7,
  };
  return table[`${sx},${sy}`];
}

/** 点 s が線分 p–q の途中（端を除く）にあるか */
function onSegmentInterior(s: XY, p: XY, q: XY): boolean {
  if (xyEq(s, p) || xyEq(s, q)) return false;
  if (crossSign(p, q, s) !== 0) return false;
  const u = xySub(s, p);
  const w = xySub(q, p);
  const d1 = rMul4(u.x, w.x);
  const d2 = rMul4(u.y, w.y);
  const dot = [d1[0] + d2[0], d1[1] + d2[1]] as const;
  const l1 = rMul4(w.x, w.x);
  const l2 = rMul4(w.y, w.y);
  const len = [l1[0] + l2[0], l1[1] + l2[1]] as const;
  return sign2(dot[0], dot[1]) > 0 && sign2(len[0] - dot[0], len[1] - dot[1]) > 0;
}

/**
 * 点 v のまわり 8 つの扇（45°ずつ）のうち、多角形が覆う扇のビット。
 * v が頂点なら内角ぶん、辺の途中なら半分（4つ）、外なら 0。
 */
function sectorsAt(v: XY, poly: readonly XY[]): number {
  const orient = sign2(...area4(poly));
  for (let i = 0; i < poly.length; i++) {
    if (!xyEq(poly[i], v)) continue;
    const prev = poly[(i + poly.length - 1) % poly.length];
    const next = poly[(i + 1) % poly.length];
    const a = directionOf(xySub(next, v));
    const b = directionOf(xySub(prev, v));
    // 凸なので内角は 180° 未満。短いほうの弧が内側
    const len = (b - a + 8) % 8;
    let mask = 0;
    if (len < 4) for (let s = 0; s < len; s++) mask |= 1 << ((a + s) % 8);
    else for (let s = 0; s < 8 - len; s++) mask |= 1 << ((b + s) % 8);
    return mask;
  }
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (!onSegmentInterior(v, p, q)) continue;
    const d = directionOf(xySub(q, p));
    // 内側は進む向きの左右どちらか（多角形の向きで決まる）
    const start = orient > 0 ? d : (d + 4) % 8;
    let mask = 0;
    for (let s = 0; s < 4; s++) mask |= 1 << ((start + s) % 8);
    return mask;
  }
  // 内側（重なった答えの検査でだけ起きる）はまわりがすべて覆われている
  const inside = poly.every((p, i) => crossSign(p, poly[(i + 1) % poly.length], v) === orient);
  return inside ? 0xff : 0;
}

function isHalfPlane(mask: number): boolean {
  for (let s = 0; s < 8; s++) {
    let m = 0;
    for (let j = 0; j < 4; j++) m |= 1 << ((s + j) % 8);
    if (mask === m) return true;
  }
  return false;
}

/** 頂点を重複なく集める */
export function uniquePoints(points: readonly XY[]): XY[] {
  const seen = new Map<string, XY>();
  for (const p of points) seen.set(xyKey(p), p);
  return [...seen.values()];
}

/**
 * 影の角（かど）。答えの板の頂点のうち、影の輪郭が折れ曲がる点。
 * 影の内側の点（まわりがすべて覆われている）と、まっすぐな輪郭の途中の点は含めない。
 * **吸い付き先に答えの内側の頂点を混ぜない**（混ぜると影だけの段で答えが漏れる）。
 */
export function silhouetteCorners(polys: readonly (readonly XY[])[]): XY[] {
  const candidates = uniquePoints(polys.flat());
  return candidates.filter((v) => {
    let mask = 0;
    for (const poly of polys) mask |= sectorsAt(v, poly);
    return mask !== 0xff && !isHalfPlane(mask);
  });
}

// ---------------------------------------------------------------- お題

export type Category = 'animal' | 'vehicle' | 'person' | 'thing' | 'letter' | 'number' | 'shape';

export const CATEGORIES: readonly { id: Category; label: string }[] = [
  { id: 'animal', label: 'どうぶつ' },
  { id: 'vehicle', label: 'のりもの' },
  { id: 'person', label: 'ひと・うごき' },
  { id: 'thing', label: 'もの' },
  { id: 'letter', label: 'もじ' },
  { id: 'number', label: 'すうじ' },
  { id: 'shape', label: 'かたち' },
];

/**
 * お題のデータ。**答えの置き方を、頂点どうしをくっつける手順で書く**。
 *
 * 1行が板1まい：`'<板> <k>[f] [v<自分の頂点>=<相手の板>.<相手の頂点>]'`
 *
 * - `<k>` は 0〜7（×45°）。`f` を付けると裏返し（平行四辺形だけ）
 * - 1行目は相手を書かない（頂点 0 が原点）
 * - `v<i>=<板>.<j>`：自分の頂点 i を、すでに置いた板の頂点 j に重ねる
 * - `v<i>@<x>,<y>`：自分の頂点 i を座標 (x, y) に置く（`parseCoord` の式。`2r` は 2√2）
 *
 * 影はこの答えから生成する（影を手で描かない＝必ず解ける）。
 */
export interface PuzzleDef {
  id: string;
  name: string;
  category: Category;
  set?: PieceSetId;
  steps: readonly string[];
}

export interface Puzzle {
  id: string;
  name: string;
  category: Category;
  set: PieceSetId;
  /** 答えの置き方（原点は影の左上に寄せてある） */
  answer: Pose[];
  /** 影の幅・高さ（浮動小数。画面の大きさを決めるだけ） */
  width: number;
  height: number;
}

const STEP_RE =
  /^(L1|L2|M|S1|S2|Q|P) ([0-7])(f?)(?: v(\d)(?:=(L1|L2|M|S1|S2|Q|P)\.(\d)|@([-+.\dr]+),([-+.\dr]+)))?$/;

/**
 * 座標の式（`2`・`1.5`・`2r`（＝2√2）・`1+1r`・`-0.5r`）を (a + b√2)/2 に。
 * 半整数まで（分母 2 を超える値は (a + b√2)/2 に乗らないので投げる）
 */
export function parseCoord(text: string): R {
  const m = /^(?:([-+]?\d+(?:\.5)?)(?=[-+]|$))?(?:([-+]?(?:\d+(?:\.5)?|\.5)?)r)?$/.exec(text);
  if (!m || text === '' || (m[1] === undefined && m[2] === undefined)) throw new Error(`bad coord: ${text}`);
  const a = m[1] === undefined ? 0 : Number(m[1]);
  const bText = m[2];
  const b = bText === undefined ? 0 : bText === '' || bText === '+' ? 1 : bText === '-' ? -1 : Number(bText);
  return [a * 2, b * 2];
}

/** 手順から答えの置き方を作る（並びは手順のとおり） */
export function resolveSteps(steps: readonly string[], set: PieceSet = PIECE_SETS.tangram): Pose[] {
  const poses: Pose[] = [];
  const origin: XY = { x: rInt(0), y: rInt(0) };
  for (const step of steps) {
    const m = STEP_RE.exec(step);
    if (!m) throw new Error(`bad step: ${step}`);
    const id = m[1] as PieceId;
    const k = Number(m[2]) as Rot;
    const flip = m[3] === 'f';
    if (poses.some((p) => p.id === id)) throw new Error(`duplicate piece: ${step}`);
    const shape = shapeOf(kindOf(id, set), k, flip);
    let t = origin;
    if (m[4] !== undefined && m[7] !== undefined) {
      const own = shape[Number(m[4])];
      if (!own) throw new Error(`bad vertex: ${step}`);
      t = xySub({ x: parseCoord(m[7]), y: parseCoord(m[8]) }, own);
    } else if (m[4] !== undefined) {
      const own = shape[Number(m[4])];
      const target = poses.find((p) => p.id === m[5]);
      if (!own || !target) throw new Error(`bad reference: ${step}`);
      const tv = poseVertices(target, set)[Number(m[6])];
      if (!tv) throw new Error(`bad vertex: ${step}`);
      t = xySub(tv, own);
    } else if (poses.length > 0) {
      throw new Error(`step without anchor: ${step}`);
    }
    poses.push({ id, k, flip, t });
  }
  return poses;
}

/** 左上を原点に寄せる。左上の点は答えの頂点なので (a + b√2)/2 の形のまま */
function normalize(poses: Pose[], set: PieceSet): { poses: Pose[]; width: number; height: number } {
  const pts = poses.flatMap((p) => poseVertices(p, set));
  const minBy = (sel: (p: XY) => R) =>
    pts.map(sel).reduce((m, v) => (sign2(v[0] - m[0], v[1] - m[1]) < 0 ? v : m));
  const maxF = (sel: (p: XY) => R) => Math.max(...pts.map((p) => rFloat(sel(p))));
  const mx = minBy((p) => p.x);
  const my = minBy((p) => p.y);
  const shift: XY = { x: mx, y: my };
  return {
    poses: poses.map((p) => ({ ...p, t: xySub(p.t, shift) })),
    width: maxF((p) => p.x) - rFloat(mx),
    height: maxF((p) => p.y) - rFloat(my),
  };
}

export function buildPuzzle(def: PuzzleDef): Puzzle {
  const setId = def.set ?? 'tangram';
  const set = PIECE_SETS[setId];
  const raw = resolveSteps(def.steps, set);
  const { poses, width, height } = normalize(raw, set);
  return { id: def.id, name: def.name, category: def.category, set: setId, answer: poses, width, height };
}

export function answerPolygons(puzzle: Puzzle): XY[][] {
  const set = PIECE_SETS[puzzle.set];
  return puzzle.answer.map((p) => poseVertices(p, set));
}

/**
 * 答えの検査。テストとお題づくりの検算に使う。問題が無ければ空の配列
 * （7まいそろっている・裏返しは chiral の板だけ・板どうしが重ならない・面積の合計がセットの値）
 */
export function validateAnswer(puzzle: Puzzle): string[] {
  const set = PIECE_SETS[puzzle.set];
  const errors: string[] = [];
  const ids = puzzle.answer.map((p) => p.id).sort();
  const expected = set.pieces.map((p) => p.id).sort();
  if (ids.join() !== expected.join()) errors.push(`pieces: ${ids.join()}`);
  for (const p of puzzle.answer) {
    if (p.flip && !KINDS[kindOf(p.id, set)].chiral) errors.push(`${p.id} is flipped but not chiral`);
  }
  const polys = answerPolygons(puzzle);
  for (let i = 0; i < polys.length; i++) {
    for (let j = i + 1; j < polys.length; j++) {
      if (interiorsOverlap(polys[i], polys[j])) {
        errors.push(`${puzzle.answer[i].id} overlaps ${puzzle.answer[j].id}`);
      }
    }
  }
  let a = 0;
  let b = 0;
  for (const poly of polys) {
    const area = polygonAreaExact(poly);
    a += area.a;
    b += area.b;
  }
  if (b !== 0 || a !== set.totalArea * 8) errors.push(`area ${a / 8} + ${b / 8}√2`);
  return errors;
}

/**
 * 頂点どうしの吸い付きだけで置けるか（「必ず解ける」）。
 *
 * 影の角から始めて、「自分の頂点のどれかが、影の角か置き済みの板の頂点に重なる」板を
 * 置いていく。置いた板が増えるほど吸い付き先は増える一方なので、**置ける板から順に置く
 * だけで、全順列（5,040 通り）を調べたのと同じ答えになる**。置けた順を返し、
 * 置けない板が残れば null。
 */
export function snapOrder(puzzle: Puzzle): PieceId[] | null {
  const polys = answerPolygons(puzzle);
  const targets = new Set(silhouetteCorners(polys).map(xyKey));
  const left = puzzle.answer.map((p, i) => ({ id: p.id, poly: polys[i] }));
  const order: PieceId[] = [];
  while (left.length > 0) {
    const idx = left.findIndex((p) => p.poly.some((v) => targets.has(xyKey(v))));
    if (idx < 0) return null;
    const [next] = left.splice(idx, 1);
    order.push(next.id);
    for (const v of next.poly) targets.add(xyKey(v));
  }
  return order;
}

// ---------------------------------------------------------------- 盤の上の板

/**
 * 盤の上の板1まいの状態。
 *
 * - `tray`：板置き場（まだ置いていない）
 * - 盤の上で `snap` があれば**置いた**板（頂点が (a + b√2)/2 の位置に乗っている）
 * - 盤の上で `snap` が無ければ**浮いている**板（判定では覆っていない扱い）
 */
export interface PieceState {
  id: PieceId;
  k: Rot;
  flip: boolean;
  inTray: boolean;
  /** 頂点 0 の位置（画面の単位。浮動小数） */
  x: number;
  y: number;
  /** 吸い付いた位置（厳密）。浮いている・板置き場なら null */
  snap: XY | null;
}

export function initialPieces(set: PieceSet = PIECE_SETS.tangram): PieceState[] {
  return set.pieces.map((p) => ({ id: p.id, k: 0, flip: false, inTray: true, x: 0, y: 0, snap: null }));
}

export function placedPose(s: PieceState): Pose | null {
  return !s.inTray && s.snap ? { id: s.id, k: s.k, flip: s.flip, t: s.snap } : null;
}

/** 板の頂点（浮動小数。描画用） */
export function floatVertices(s: Pick<PieceState, 'id' | 'k' | 'flip' | 'x' | 'y'>, set: PieceSet = PIECE_SETS.tangram): [number, number][] {
  return shapeOf(kindOf(s.id, set), s.k, s.flip).map((p) => {
    const [x, y] = xyFloat(p);
    return [x + s.x, y + s.y];
  });
}

export function centroidOf(pts: readonly (readonly [number, number])[]): [number, number] {
  const n = pts.length;
  return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
}

/**
 * 正解か。**置いた板（吸い付いた板）だけ**で、
 * (1) 7まいとも置いてある、(2) 板どうしの内部が重ならない、
 * (3) 影の中に収まる面積の合計 ＝ セットの面積（＝影がすべて覆われ、はみ出しも無い）。
 * 答えと違う並べ方でも、形が合えば正解。
 */
export function isSolved(pieces: readonly PieceState[], puzzle: Puzzle): boolean {
  const set = PIECE_SETS[puzzle.set];
  const poses = pieces.map(placedPose);
  if (poses.length !== set.pieces.length || poses.some((p) => p === null)) return false;
  const placed = (poses as Pose[]).map((p) => poseVertices(p, set));
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      if (interiorsOverlap(placed[i], placed[j])) return false;
    }
  }
  const answer = answerPolygons(puzzle);
  let inside: F = [0n, 0n, 1n];
  for (const p of placed) {
    for (const a of answer) {
      if (interiorsOverlap(p, a)) inside = fAdd(inside, intersectionArea(p, a));
    }
  }
  return inside[0] === BigInt(set.totalArea) && inside[1] === 0n && inside[2] === 1n;
}

/** 吸い付き先の頂点：影の角と、ほかの置いた板の頂点 */
export function snapTargets(pieces: readonly PieceState[], self: PieceId, corners: readonly XY[], set: PieceSet = PIECE_SETS.tangram): XY[] {
  const others = pieces
    .filter((p) => p.id !== self)
    .map(placedPose)
    .filter((p): p is Pose => p !== null)
    .flatMap((p) => poseVertices(p, set));
  return uniquePoints([...corners, ...others]);
}

/**
 * 頂点どうしの吸い付き。自分の頂点のどれかが、吸い付き先の頂点から `radius` 以内なら、
 * その頂点どうしが重なる平行移動（厳密）を返す。いちばん近い組を選ぶ。無ければ null。
 */
export function snapPose(
  s: Pick<PieceState, 'id' | 'k' | 'flip' | 'x' | 'y'>,
  targets: readonly XY[],
  radius: number,
  set: PieceSet = PIECE_SETS.tangram,
): XY | null {
  const shape = shapeOf(kindOf(s.id, set), s.k, s.flip);
  let best: XY | null = null;
  let bestD = radius;
  for (const own of shape) {
    const [ox, oy] = xyFloat(own);
    for (const tv of targets) {
      const [tx, ty] = xyFloat(tv);
      const d = Math.hypot(ox + s.x - tx, oy + s.y - ty);
      if (d <= bestD) {
        bestD = d;
        best = xySub(tv, own);
      }
    }
  }
  return best;
}

/** 頂点の集合が同じか（並びは問わない） */
export function sameVertexSet(a: readonly XY[], b: readonly XY[]): boolean {
  if (a.length !== b.length) return false;
  const keys = new Set(a.map(xyKey));
  return b.every((p) => keys.has(xyKey(p)));
}

/**
 * 答えの位置・向きへの吸い付き（ようじ・かんたん・ふつう）。
 * 同じ形の答えの板のうち、いまの向きで頂点の集合が一致するもの（正方形の 90° などの
 * 対称も含む）があり、重心が `radius` 以内なら、その位置を返す。
 */
export function answerSnap(
  s: Pick<PieceState, 'id' | 'k' | 'flip' | 'x' | 'y'>,
  puzzle: Puzzle,
  radius: number,
): XY | null {
  const set = PIECE_SETS[puzzle.set];
  const kind = kindOf(s.id, set);
  const shape = shapeOf(kind, s.k, s.flip);
  const [cx, cy] = centroidOf(floatVertices(s, set));
  let best: XY | null = null;
  let bestD = radius;
  for (const a of puzzle.answer) {
    if (kindOf(a.id, set) !== kind) continue;
    const target = poseVertices(a, set);
    // 自分の頂点 0 を答えのどの頂点に重ねれば頂点の集合が一致するか
    for (const tv of target) {
      const t = xySub(tv, shape[0]);
      const moved = shape.map((p) => xyAdd(p, t));
      if (!sameVertexSet(moved, target)) continue;
      const [ax, ay] = centroidOf(target.map(xyFloat));
      const d = Math.hypot(ax - cx, ay - cy);
      if (d <= bestD) {
        bestD = d;
        best = t;
      }
    }
  }
  return best;
}

/** 置いた板が答えのどれかの位置にぴったり乗っているか（ヒントで使う） */
export function matchesAnswerSlot(s: PieceState, slot: Pose, set: PieceSet = PIECE_SETS.tangram): boolean {
  const pose = placedPose(s);
  if (!pose || kindOf(s.id, set) !== kindOf(slot.id, set)) return false;
  return sameVertexSet(poseVertices(pose, set), poseVertices(slot, set));
}

/**
 * ヒント：答えの位置のうち、まだ正しく埋まっていない所に、同じ形の板を1まい置く。
 * そこに重なっていた（正しくない）板は板置き場に戻す。置く所が無ければ null。
 */
export function applyHint(pieces: readonly PieceState[], puzzle: Puzzle): PieceState[] | null {
  const set = PIECE_SETS[puzzle.set];
  const used = new Set<PieceId>();
  const freeSlots: Pose[] = [];
  for (const slot of puzzle.answer) {
    const ok = pieces.find((p) => !used.has(p.id) && matchesAnswerSlot(p, slot, set));
    if (ok) used.add(ok.id);
    else freeSlots.push(slot);
  }
  for (const slot of freeSlots) {
    const kind = kindOf(slot.id, set);
    // 板置き場の板を先に使う
    const candidates = pieces
      .filter((p) => !used.has(p.id) && kindOf(p.id, set) === kind)
      .sort((a, b) => Number(b.inTray) - Number(a.inTray));
    const mover = candidates[0];
    if (!mover) continue;
    const slotPoly = poseVertices(slot, set);
    const shape = shapeOf(kind, slot.k, slot.flip);
    const t = xySub(slotPoly[0], shape[0]);
    const [x, y] = xyFloat(t);
    return pieces.map((p) => {
      if (p.id === mover.id) return { ...p, k: slot.k, flip: slot.flip, inTray: false, x, y, snap: t };
      if (used.has(p.id) || p.inTray) return p;
      const pose = placedPose(p);
      const poly = pose ? poseVertices(pose, set) : null;
      const overlaps = poly ? interiorsOverlap(poly, slotPoly) : overlapsFloat(floatVertices(p, set), slotPoly.map(xyFloat));
      return overlaps ? { ...p, inTray: true, snap: null } : p;
    });
  }
  return null;
}

/** 浮いている板の重なり（浮動小数。ヒントで押しのけるかどうかだけに使う） */
function overlapsFloat(a: [number, number][], b: [number, number][]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const nx = -(q[1] - p[1]);
      const ny = q[0] - p[0];
      const pa = a.map(([x, y]) => x * nx + y * ny);
      const pb = b.map(([x, y]) => x * nx + y * ny);
      const eps = 1e-6;
      if (Math.max(...pa) <= Math.min(...pb) + eps || Math.max(...pb) <= Math.min(...pa) + eps) return false;
    }
  }
  return true;
}

/** 回転：重心を中心に回したときの頂点 0 の位置（浮動小数）。吸い付きはそのあと別に行う */
export function rotateAround(s: PieceState, k: Rot, flip: boolean, set: PieceSet = PIECE_SETS.tangram): PieceState {
  const [cx, cy] = centroidOf(floatVertices(s, set));
  const next = { ...s, k, flip, x: 0, y: 0 };
  const [nx, ny] = centroidOf(floatVertices(next, set));
  return { ...next, x: cx - nx, y: cy - ny, snap: null };
}

export const rotStep = (k: Rot, d: number): Rot => (((k + d) % 8) + 8) % 8 as Rot;

// ---------------------------------------------------------------- 段階・今日の1問

export type LevelId = 'youji' | 'kantan' | 'futsu' | 'muzukashii';

export interface LevelDef {
  id: LevelId;
  label: string;
  target: string;
  /** 影に描く境目の線（all：7まいすべて／some：大きい板の輪郭だけ／none） */
  lines: 'all' | 'some' | 'none';
  /** 答えの位置への吸い付きの半径（画面の px）。0 なら無し */
  answerSnapPx: number;
  /** 板の色を全部同じにする */
  mono: boolean;
}

export const LEVELS: readonly LevelDef[] = [
  { id: 'youji', label: 'ようじ', target: '3〜5歳', lines: 'all', answerSnapPx: 40, mono: false },
  { id: 'kantan', label: 'かんたん', target: '小学校低学年', lines: 'some', answerSnapPx: 24, mono: false },
  { id: 'futsu', label: 'ふつう', target: '小学生〜大人', lines: 'none', answerSnapPx: 16, mono: false },
  { id: 'muzukashii', label: 'むずかしい', target: '大人', lines: 'none', answerSnapPx: 0, mono: true },
];

/** 頂点どうしの吸い付きの半径（画面の px）。全段で同じ */
export const VERTEX_SNAP_PX = 12;

export function levelOf(id: string): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[2];
}

/** 「一部の境目の線」に使う板（大きい三角2まい） */
export const SOME_LINE_PIECES: readonly PieceId[] = ['L1', 'L2'];

/**
 * 今日の1問の番号。2026-12-01 を 0 番目として日付の数だけ進め、全問を一巡したら
 * **同じ順で繰り返す**。日付は `localDateKey`（端末のローカル日付）で作ったものを渡す。
 */
export const DAILY_EPOCH = '2026-12-01';

export function dailyIndex(dateKey: string, count: number): number {
  const toDays = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  };
  const n = toDays(dateKey) - toDays(DAILY_EPOCH);
  return ((n % count) + count) % count;
}

// ---------------------------------------------------------------- 途中の保存

/** 保存のキー。中身の形を壊す変更をしたら v を上げる */
export const SAVE_KEY = 'tangram:v1:resume';

export interface SaveData {
  puzzleId: string;
  level: LevelId;
  daily: boolean;
  /** 今日の1問の日付（日付が変わったら続きは出さない） */
  date?: string;
  pieces: PieceState[];
  hints: number;
  elapsedMs: number;
}

function isR(v: unknown): v is R {
  return Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n));
}

function isRot(v: unknown): v is Rot {
  return Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 7;
}

export function serializeSave(data: SaveData): string {
  return JSON.stringify({ v: 1, ...data });
}

/** 壊れた保存・形の違う保存は null（続きを出さない） */
export function parseSave(raw: string | null): SaveData | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (o.v !== 1 || typeof o.puzzleId !== 'string' || !LEVELS.some((l) => l.id === o.level)) return null;
    if (!Array.isArray(o.pieces) || o.pieces.length !== PIECE_IDS.length) return null;
    const pieces: PieceState[] = [];
    for (const raw of o.pieces as Record<string, unknown>[]) {
      if (!raw || !PIECE_IDS.includes(raw.id as PieceId) || !isRot(raw.k)) return null;
      if (typeof raw.flip !== 'boolean' || typeof raw.inTray !== 'boolean') return null;
      if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null;
      const snap = raw.snap as { x?: unknown; y?: unknown } | null;
      if (snap !== null && !(snap && isR(snap.x) && isR(snap.y))) return null;
      pieces.push({
        id: raw.id as PieceId,
        k: raw.k,
        flip: raw.flip,
        inTray: raw.inTray,
        x: raw.x as number,
        y: raw.y as number,
        snap: snap ? { x: snap.x as R, y: snap.y as R } : null,
      });
    }
    if (new Set(pieces.map((p) => p.id)).size !== pieces.length) return null;
    return {
      puzzleId: o.puzzleId,
      level: o.level as LevelId,
      daily: o.daily === true,
      date: typeof o.date === 'string' ? o.date : undefined,
      pieces,
      hints: Number.isInteger(o.hints) ? Math.min(3, Math.max(0, o.hints as number)) : 0,
      elapsedMs: Number.isFinite(o.elapsedMs) ? Math.max(0, o.elapsedMs as number) : 0,
    };
  } catch {
    return null;
  }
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
    return parseSave(storage?.getItem(SAVE_KEY) ?? null);
  } catch {
    return null;
  }
}

/** 続きを書く（`null` なら消す）。書けなくても遊べる（続きを持たないだけ） */
export function writeResume(storage: ResumeStorage | null, data: SaveData | null): void {
  try {
    if (!storage) return;
    if (!data) storage.removeItem(SAVE_KEY);
    else storage.setItem(SAVE_KEY, serializeSave(data));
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

// ---------------------------------------------------------------- 時計

/**
 * クリアタイムの時計。**続きから再開しても進む**ように、保存してあった時間（`offsetMs`）と
 * 動き出した時刻（`since`）を別に持つ。
 *
 * 「1プレイとして数えたか」とは別のもの。以前は1つのフラグで兼ねていたので、
 * 再開すると数え済み＝時計も動いている扱いになり、時計が止まったまま
 * 保存してあった時間だけがベストに入っていた（#603 のレビュー）。
 */
export interface Clock {
  offsetMs: number;
  /** 動き出した時刻（ms）。止まっていれば null */
  since: number | null;
}

export const clockAt = (offsetMs = 0): Clock => ({ offsetMs: Math.max(0, offsetMs), since: null });

/** 動かす（動いていれば何もしない） */
export const clockStart = (c: Clock, now: number): Clock => (c.since === null ? { ...c, since: now } : c);

/** いまの経過時間 */
export const clockElapsed = (c: Clock, now: number): number =>
  c.offsetMs + (c.since === null ? 0 : Math.max(0, now - c.since));

/** 止める（経過時間はそのまま残す） */
export const clockStop = (c: Clock, now: number): Clock => ({ offsetMs: clockElapsed(c, now), since: null });

/** ヒントの上限（使った回数は記録に残る） */
export const MAX_HINTS = 3;

/** SVG の path（浮動小数の頂点から） */
export function pathData(pts: readonly (readonly [number, number])[]): string {
  return `M${pts.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z`;
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
