/**
 * 足し算ナンプレ（キラー型）の生成・判定・手筋ロジック
 *
 * 仕様: docs/features/game-tashizan-nanpre.md
 *
 * 盤はナンプレと同じ長さ81の配列（0 = 空き、index = row * 9 + col）。
 * 盤・ピア・完成盤の作り方は `lib/nanpre.ts` を借りる。
 *
 * ## 問題の作り方
 *
 * 1. `generateSolved` で完成盤を作る
 * 2. 完成盤をケージ（2〜5マスのつながった領域。ケージ内で数字が重ならない）に分ける
 * 3. **手筋の判定器**（単一候補・ケージの組み合わせ・45 の法則）だけで解けるか試す。
 *    手筋は正しい推論だけなので、解き切れたら答えは1通り（唯一解）
 * 4. 解けなければ、解けなかったマスを含むケージを分割する（「かんたん」は数字を1つ与える）。
 *    それでも駄目なら作り直す（**当て推量が要る問題は出さない**）
 *
 * 唯一解はテストで `countKillerSolutions`（ケージの残り合計で枝刈りする総当たり）でも確かめる。
 *
 * ※「数独」は登録商標のため使わない。「ナンプレ」「足し算ナンプレ」で統一する。
 *
 * **このファイルは問題集（JSON）を静的に import しない。** 今日の分の1ファイルだけを
 * `lib/tashizan-nanpre/packs.ts` の `loadPack` が動的に読む（ページの初回 JS を軽く保つ）。
 */

import { canPlace, generateSolved, type Board, type Rng } from './nanpre';
import { dailySeed, type DateKey } from './daily';

export type { Board, Rng };

/** 難易度 */
export const DIFFICULTIES = {
  easy: { label: 'かんたん', maxCage: 3, givens: true, combosAlways: true },
  normal: { label: 'ふつう', maxCage: 4, givens: false, combosAlways: true },
  hard: { label: 'むずかしい', maxCage: 5, givens: false, combosAlways: false },
} as const;

export type Difficulty = keyof typeof DIFFICULTIES;
export const DIFFICULTY_ORDER: readonly Difficulty[] = ['easy', 'normal', 'hard'];

export interface Cage {
  /** マスの index（昇順。先頭が左上＝合計を書くマス） */
  cells: number[];
  sum: number;
}

export interface KillerPuzzle {
  /** 答え */
  solution: Board;
  cages: Cage[];
  /** 最初から入っている数字（0 = 空き）。「かんたん」以外はすべて 0 */
  givens: Board;
  difficulty: Difficulty;
}

export const rowOf = (i: number) => Math.floor(i / 9);
export const colOf = (i: number) => i % 9;
export const boxOf = (i: number) => Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);

const ALL = 0b1111111110;

function bitCount(n: number): number {
  let c = 0;
  while (n) {
    n &= n - 1;
    c += 1;
  }
  return c;
}

function digitsOf(mask: number): number[] {
  const out: number[] = [];
  for (let v = 1; v <= 9; v += 1) if (mask & (1 << v)) out.push(v);
  return out;
}

function shuffled<T>(arr: readonly T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 行・列・ブロックの27単位 */
export const UNITS: number[][] = (() => {
  const units: number[][] = [];
  for (let r = 0; r < 9; r += 1) units.push([...Array(9).keys()].map((c) => r * 9 + c));
  for (let c = 0; c < 9; c += 1) units.push([...Array(9).keys()].map((r) => r * 9 + c));
  for (let b = 0; b < 9; b += 1) {
    const cells: number[] = [];
    for (let i = 0; i < 81; i += 1) if (boxOf(i) === b) cells.push(i);
    units.push(cells);
  }
  return units;
})();

const PEERS: number[][] = (() => {
  const peers: number[][] = [];
  for (let i = 0; i < 81; i += 1) {
    const s: number[] = [];
    for (let j = 0; j < 81; j += 1) {
      if (i !== j && (rowOf(i) === rowOf(j) || colOf(i) === colOf(j) || boxOf(i) === boxOf(j))) s.push(j);
    }
    peers.push(s);
  }
  return peers;
})();

function isPeer(a: number, b: number): boolean {
  return a !== b && (rowOf(a) === rowOf(b) || colOf(a) === colOf(b) || boxOf(a) === boxOf(b));
}

function neighbors(i: number): number[] {
  const out: number[] = [];
  const r = rowOf(i);
  const c = colOf(i);
  if (r > 0) out.push(i - 9);
  if (r < 8) out.push(i + 9);
  if (c > 0) out.push(i - 1);
  if (c < 8) out.push(i + 1);
  return out;
}

// ---- 合計の組み合わせ ----

const comboCache = new Map<string, number[][]>();

/**
 * 「マス数 size・合計 sum」になる、重複しない 1〜9 の組み合わせ（昇順・辞書順）。
 * 例：3マスで 7 → [[1,2,4]]、2マスで 10 → [[1,9],[2,8],[3,7],[4,6]]（5,5 は重複なので出さない）
 */
export function cageCombinations(size: number, sum: number): number[][] {
  const key = `${size}:${sum}`;
  const hit = comboCache.get(key);
  if (hit) return hit.map((c) => [...c]);
  const out: number[][] = [];
  const pick = (start: number, left: number, rest: number, acc: number[]) => {
    if (left === 0) {
      if (rest === 0) out.push([...acc]);
      return;
    }
    for (let v = start; v <= 9; v += 1) {
      if (v > rest) break;
      acc.push(v);
      pick(v + 1, left - 1, rest - v, acc);
      acc.pop();
    }
  };
  if (size >= 1 && size <= 9) pick(1, size, sum, []);
  comboCache.set(key, out);
  return out.map((c) => [...c]);
}

/** 組み合わせを文字にする（`{1,2,4}`） */
export function formatCombo(combo: readonly number[]): string {
  return `{${combo.join(',')}}`;
}

// ---- ケージの補助 ----

/** マス → ケージ番号（-1 = どこにも属さない） */
export function cageIndexMap(cages: readonly Cage[]): number[] {
  const map = new Array(81).fill(-1);
  cages.forEach((cage, k) => {
    for (const i of cage.cells) map[i] = k;
  });
  return map;
}

/** ケージのマスがつながっているか（上下左右） */
export function isConnected(cells: readonly number[]): boolean {
  if (cells.length === 0) return false;
  const set = new Set(cells);
  const seen = new Set<number>([cells[0]]);
  const stack = [cells[0]];
  while (stack.length) {
    const i = stack.pop()!;
    for (const n of neighbors(i)) {
      if (set.has(n) && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return seen.size === set.size;
}

/** 各マスのケージ境界（そのマスの上・右・下・左がケージの外か） */
export function cageEdges(map: readonly number[], i: number) {
  const k = map[i];
  const r = rowOf(i);
  const c = colOf(i);
  return {
    top: r === 0 || map[i - 9] !== k,
    right: c === 8 || map[i + 1] !== k,
    bottom: r === 8 || map[i + 9] !== k,
    left: c === 0 || map[i - 1] !== k,
  };
}

// ---- ケージ分割 ----

/**
 * 完成盤をケージに分ける。2〜maxSize マス・つながっている・数字が重ならない。
 * うまく分けられなければ null（呼び出し側で引き直す）。
 */
export function partitionCages(solution: Board, maxSize: number, rng: Rng): Cage[] | null {
  const owner = new Array(81).fill(-1);
  const groups: number[][] = [];
  const freeNeighbors = (i: number) => neighbors(i).filter((n) => owner[n] === -1);

  while (true) {
    // 空いている隣が最も少ないマスから始める（取り残された1マスを作りにくい）
    let start = -1;
    let best = 9;
    for (const i of shuffled([...Array(81).keys()], rng)) {
      if (owner[i] !== -1) continue;
      const f = freeNeighbors(i).length;
      if (f < best) {
        best = f;
        start = i;
      }
    }
    if (start === -1) break;
    const target = 2 + Math.floor(rng() * (maxSize - 1));
    const k = groups.length;
    const cells = [start];
    owner[start] = k;
    const used = new Set([solution[start]]);
    while (cells.length < target) {
      const options: number[] = [];
      for (const c of cells) {
        for (const n of freeNeighbors(c)) {
          if (!used.has(solution[n]) && !options.includes(n)) options.push(n);
        }
      }
      if (options.length === 0) break;
      const n = options[Math.floor(rng() * options.length)];
      cells.push(n);
      owner[n] = k;
      used.add(solution[n]);
    }
    groups.push(cells);
  }

  // 1マスのケージは隣のケージに合流させる
  for (let k = 0; k < groups.length; k += 1) {
    if (groups[k].length !== 1) continue;
    const i = groups[k][0];
    const targets = shuffled(neighbors(i), rng)
      .map((n) => owner[n])
      .filter((t) => t !== k && groups[t].length >= 1 && groups[t].length < maxSize)
      .filter((t) => !groups[t].some((c) => solution[c] === solution[i]));
    if (targets.length === 0) return null;
    const t = targets[0];
    groups[t].push(i);
    owner[i] = t;
    groups[k] = [];
  }

  return groups
    .filter((g) => g.length > 0)
    .map((g) => {
      const cells = [...g].sort((a, b) => a - b);
      return { cells, sum: cells.reduce((s, c) => s + solution[c], 0) };
    });
}

// ---- 解の数え方 ----

/**
 * ケージ制約つきで解の個数を数える（最大 limit まで）。
 *
 * ナンプレの `countSolutions` と同じ「候補の少ないマスから試す」総当たりに、
 * 各節で**単一候補とケージの組み合わせ（残り合計で置ける数字）の枝刈り**を足したもの。
 * 枝刈りをしないと、ケージだけの盤では1問に数十秒かかる。
 */
export function countKillerSolutions(cages: readonly Cage[], givens: Board, limit = 2): number {
  const cageMap = cageIndexMap(cages);
  for (let i = 0; i < 81; i += 1) {
    if (givens[i] !== 0 && !canPlace(givens, i, givens[i])) return 0;
  }
  let count = 0;
  const rec = (board: number[], cand: number[], pending: ReadonlyArray<readonly [number, number]>) => {
    const r = propagate(cages, cageMap, board, cand, 2, pending);
    if (r.broken) return;
    let target = -1;
    let min = 10;
    for (let i = 0; i < 81; i += 1) {
      if (board[i] !== 0) continue;
      const n = bitCount(cand[i]);
      if (n < min) {
        min = n;
        target = i;
      }
    }
    if (target === -1) {
      if (isKillerComplete(board, cages)) count += 1;
      return;
    }
    for (const v of digitsOf(cand[target])) {
      rec([...board], [...cand], [[target, v]]);
      if (count >= limit) return;
    }
  };
  const pending = [...Array(81).keys()].filter((i) => givens[i]).map((i) => [i, givens[i]] as const);
  rec(new Array(81).fill(0), new Array(81).fill(ALL), pending);
  return count;
}

// ---- 手筋の判定器 ----

/** 手筋の段。1 = 単一候補、2 = ケージの組み合わせ、3 = 45 の法則 */
export type TechniqueLevel = 1 | 2 | 3;

export const TECHNIQUE_LABELS: Record<TechniqueLevel, string> = {
  1: '単一候補',
  2: 'ケージの組み合わせ',
  3: '45 の法則',
};

export interface LogicResult {
  solved: boolean;
  /** 最終の盤（解けなかったマスは 0） */
  board: Board;
  /** 使った手筋の最高段（何も要らなければ 0） */
  maxLevel: TechniqueLevel | 0;
  /** 45 の法則を使った回数 */
  ruleOf45: number;
}

/** 合計の制約（実ケージ、または45の法則で見つけた仮想ケージ） */
interface SumGroup {
  cells: number[];
  sum: number;
}

/**
 * cells に候補から数字を割り当て、合計 sum にできる割り当てを全部たどり、
 * 各マスで実際に使われうる数字のマスクを返す。割り当てが無ければ null。
 * 互いにピアのマス（同じ行・列・ブロック）と、実ケージの同士は重複不可。
 */
function feasibleMasks(
  cells: readonly number[],
  sum: number,
  cand: readonly number[],
  distinctAll: boolean,
): { masks: number[]; required: number } | null {
  const n = cells.length;
  const out = new Array(n).fill(0);
  let required = ALL;
  const vals = new Array(n).fill(0);
  const order = [...Array(n).keys()].sort((a, b) => bitCount(cand[cells[a]]) - bitCount(cand[cells[b]]));
  let found = false;
  const conflict = (pos: number, v: number) => {
    for (let q = 0; q < n; q += 1) {
      if (vals[q] !== v || q === pos) continue;
      if (distinctAll || isPeer(cells[pos], cells[q])) return true;
    }
    return false;
  };
  const rec = (t: number, rest: number) => {
    if (t === n) {
      if (rest === 0) {
        found = true;
        let m = 0;
        for (let q = 0; q < n; q += 1) {
          out[q] |= 1 << vals[q];
          m |= 1 << vals[q];
        }
        required &= m;
      }
      return;
    }
    const pos = order[t];
    const remaining = n - t - 1;
    for (const v of digitsOf(cand[cells[pos]])) {
      const r = rest - v;
      if (r < remaining || r > remaining * 9) continue;
      if (conflict(pos, v)) continue;
      vals[pos] = v;
      rec(t + 1, r);
      vals[pos] = 0;
    }
  };
  rec(0, sum);
  return found ? { masks: out, required } : null;
}

/** 45 の法則を当てる範囲：行・列・ブロックと、隣り合う2〜3行・2〜3列 */
const REGIONS_45: number[][] = (() => {
  const out: number[][] = [...UNITS];
  for (const span of [2, 3]) {
    for (let s = 0; s + span <= 9; s += 1) {
      const rows: number[] = [];
      const cols: number[] = [];
      for (let r = s; r < s + span; r += 1) for (let c = 0; c < 9; c += 1) rows.push(r * 9 + c);
      for (let c = s; c < s + span; c += 1) for (let r = 0; r < 9; r += 1) cols.push(r * 9 + c);
      out.push(rows, cols);
    }
  }
  return out;
})();

interface Propagation {
  broken: boolean;
  used: TechniqueLevel | 0;
  ruleOf45: number;
}

/**
 * 手筋を当てられるだけ当てる（board と cand を書き換える）。
 * `pending` の数字を先に置いてから始める。手筋の判定器と解の数え方の両方が使う
 */
function propagate(
  cages: readonly Cage[],
  cageMap: readonly number[],
  board: number[],
  cand: number[],
  maxLevel: TechniqueLevel,
  pending: ReadonlyArray<readonly [number, number]>,
): Propagation {
  let used: TechniqueLevel | 0 = 0;
  let ruleOf45 = 0;
  let broken = false;

  const place = (i: number, v: number) => {
    if (!(cand[i] & (1 << v))) broken = true;
    board[i] = v;
    cand[i] = 1 << v;
    for (const p of PEERS[i]) {
      if (cand[p] & (1 << v)) {
        cand[p] &= ~(1 << v);
        if (cand[p] === 0) broken = true;
      }
    }
  };
  for (const [i, v] of pending) place(i, v);

  const restrict = (i: number, mask: number): boolean => {
    const next = cand[i] & mask;
    if (next === cand[i]) return false;
    cand[i] = next;
    if (next === 0) broken = true;
    return true;
  };

  // 単一候補（マスに1つ・単位に1か所）。何か置けたら true
  const singles = (): boolean => {
    for (let i = 0; i < 81; i += 1) {
      if (board[i] === 0 && bitCount(cand[i]) === 1) {
        place(i, digitsOf(cand[i])[0]);
        return true;
      }
    }
    for (const unit of UNITS) {
      for (let v = 1; v <= 9; v += 1) {
        if (unit.some((i) => board[i] === v)) continue;
        const spots = unit.filter((i) => cand[i] & (1 << v));
        if (spots.length === 1) {
          place(spots[0], v);
          return true;
        }
        if (spots.length === 0) broken = true;
      }
    }
    return false;
  };

  // 合計の制約を候補に当てる
  /** 候補を絞る。必ず入る数字（全部の割り当てに出る数字）のマスクも返す */
  const applyGroup = (g: SumGroup, distinctAll: boolean): { changed: boolean; required: number } => {
    const res = feasibleMasks(g.cells, g.sum, cand, distinctAll);
    if (!res) {
      broken = true;
      return { changed: false, required: 0 };
    }
    let changed = false;
    g.cells.forEach((c, q) => {
      if (restrict(c, res.masks[q])) changed = true;
    });
    return { changed, required: res.required };
  };

  // ケージの組み合わせ：ケージの候補を絞り、ケージに必ず入る数字が1つの単位に収まれば、その単位の他のマスから消す
  const combos = (): boolean => {
    let changed = false;
    for (const cage of cages) {
      if (cage.cells.every((c) => board[c] !== 0)) continue;
      const res = applyGroup(cage, true);
      if (res.changed) changed = true;
      if (broken) return false;
      // ケージに必ず入る数字が1つの単位に収まれば、その単位の他のマスから消す
      for (const v of digitsOf(res.required)) {
        const spots = cage.cells.filter((c) => cand[c] & (1 << v));
        for (const unit of UNITS) {
          if (!spots.every((s) => unit.includes(s))) continue;
          for (const u of unit) {
            if (!spots.includes(u) && restrict(u, ~(1 << v))) changed = true;
          }
        }
      }
    }
    return changed;
  };

  // 45 の法則：行・列・ブロック（と隣り合う2〜3行・2〜3列）の合計は 45 の倍数。
  // 中に収まるケージの合計を引いた残り（はみ出し・はみ込み）を仮想ケージとして当てる
  const rule45 = (): boolean => {
    let changed = false;
    for (const region of REGIONS_45) {
      const inRegion = new Set(region);
      const total = (region.length / 9) * 45;
      const touched = new Set<number>();
      for (const i of region) if (cageMap[i] >= 0) touched.add(cageMap[i]);
      let insideSum = 0;
      const innies: number[] = [];
      let touchedSum = 0;
      const outies: number[] = [];
      for (const k of touched) {
        const cage = cages[k];
        touchedSum += cage.sum;
        const inside = cage.cells.every((c) => inRegion.has(c));
        if (inside) insideSum += cage.sum;
        else {
          for (const c of cage.cells) {
            if (inRegion.has(c)) innies.push(c);
            else outies.push(c);
          }
        }
      }
      const groups: SumGroup[] = [];
      if (innies.length > 0 && innies.length <= 4) groups.push({ cells: innies, sum: total - insideSum });
      if (outies.length > 0 && outies.length <= 4) groups.push({ cells: outies, sum: touchedSum - total });
      for (const g of groups) {
        // すでに全部置いてあるなら新しいことは分からない
        if (g.cells.every((c) => board[c] !== 0)) continue;
        if (applyGroup(g, false).changed) changed = true;
        if (broken) return false;
      }
    }
    return changed;
  };

  for (let guard = 0; guard < 2000 && !broken; guard += 1) {
    if (board.every((v) => v !== 0)) break;
    if (singles()) {
      used = Math.max(used, 1) as TechniqueLevel;
      continue;
    }
    if (broken) break;
    if (maxLevel >= 2 && combos()) {
      used = Math.max(used, 2) as TechniqueLevel;
      continue;
    }
    if (broken) break;
    if (maxLevel >= 3 && rule45()) {
      used = 3;
      ruleOf45 += 1;
      continue;
    }
    break;
  }

  return { broken, used, ruleOf45 };
}

/**
 * 手筋だけで解く。maxLevel より上の手筋は使わない。
 * 盤の候補は「行・列・ブロックの置いた数字」で消し、そこから手筋を順に当てる。
 */
export function solveLogically(
  cages: readonly Cage[],
  givens: Board,
  maxLevel: TechniqueLevel = 3,
): LogicResult {
  const board = new Array(81).fill(0);
  const cand = new Array(81).fill(ALL);
  const pending = [...Array(81).keys()].filter((i) => givens[i]).map((i) => [i, givens[i]] as const);
  const r = propagate(cages, cageIndexMap(cages), board, cand, maxLevel, pending);
  const solved = !r.broken && board.every((v) => v !== 0) && isKillerComplete(board, cages);
  return { solved, board, maxLevel: r.used, ruleOf45: r.ruleOf45 };
}

// ---- 生成 ----

/** かんたんで最初から入れておく数字の最小数 */
export const EASY_MIN_GIVENS = 4;

/** ケージを2つのつながった部分（どちらも2マス以上）に分ける。分けられなければ null */
function splitCage(cage: Cage, solution: Board, rng: Rng): Cage[] | null {
  if (cage.cells.length < 4) return null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const size = 2 + Math.floor(rng() * (cage.cells.length - 3));
    const set = new Set(cage.cells);
    const start = cage.cells[Math.floor(rng() * cage.cells.length)];
    const part = [start];
    while (part.length < size) {
      const opts = part.flatMap((c) => neighbors(c)).filter((n) => set.has(n) && !part.includes(n));
      if (opts.length === 0) break;
      part.push(opts[Math.floor(rng() * opts.length)]);
    }
    const rest = cage.cells.filter((c) => !part.includes(c));
    if (part.length < 2 || rest.length < 2 || !isConnected(part) || !isConnected(rest)) continue;
    const mk = (cells: number[]) => {
      const sorted = [...cells].sort((a, b) => a - b);
      return { cells: sorted, sum: sorted.reduce((s, c) => s + solution[c], 0) };
    };
    return [mk(part), mk(rest)];
  }
  return null;
}

/**
 * 手筋だけで解ける問題を作る。
 *
 * - かんたん：ケージ 2〜3マス。単一候補とケージの組み合わせで解けるまで数字を与える
 * - ふつう：ケージ 2〜4マス。数字なし。単一候補とケージの組み合わせだけで解ける
 * - むずかしい：ケージ 2〜5マス。数字なし。45 の法則まで使って解ける（45 の法則が要る問題を優先）
 */
export function generateKiller(
  difficulty: Difficulty,
  rng: Rng = Math.random,
  /**
   * むずかしいで「45 の法則が要る問題」を探し続ける回数。超えたら、45 の法則が要らなくても
   * 5マスのケージを含む解ける問題で手を打つ（ブラウザで待たせないため）。
   * 事前生成の問題集は大きくして、45 の法則が要る問題だけを集める
   */
  strictAttempts = 8,
): KillerPuzzle {
  const spec = DIFFICULTIES[difficulty];
  const level: TechniqueLevel = difficulty === 'hard' ? 3 : 2;
  let fallback: KillerPuzzle | null = null;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const solution = generateSolved(rng);
    let cages = partitionCages(solution, spec.maxCage, rng);
    if (!cages) continue;
    const givens: Board = new Array(81).fill(0);
    for (let fix = 0; fix < 12; fix += 1) {
      const res = solveLogically(cages, givens, level);
      if (res.solved) {
        const puzzle: KillerPuzzle = { solution, cages, givens: [...givens], difficulty };
        if (difficulty === 'easy') {
          // かんたんは最初から数字が数個（4個以上）入っている（解き始めの足がかり）
          for (const i of shuffled([...Array(81).keys()], rng)) {
            if (givens.filter((v) => v !== 0).length >= EASY_MIN_GIVENS) break;
            givens[i] = solution[i];
          }
          puzzle.givens = [...givens];
          return puzzle;
        }
        if (difficulty === 'hard' && res.ruleOf45 === 0) {
          fallback ??= puzzle;
          break;
        }
        return puzzle;
      }
      const stuck = [...Array(81).keys()].filter((i) => res.board[i] === 0);
      if (difficulty === 'easy') {
        const i = stuck[Math.floor(rng() * stuck.length)];
        givens[i] = solution[i];
        continue;
      }
      // 解けなかったマスを含む大きいケージを分割する
      const map = cageIndexMap(cages);
      const candidates = shuffled([...new Set(stuck.map((i) => map[i]))], rng).filter(
        (k) => cages![k].cells.length >= 4,
      );
      let split: Cage[] | null = null;
      let at = -1;
      for (const k of candidates) {
        split = splitCage(cages[k], solution, rng);
        if (split) {
          at = k;
          break;
        }
      }
      if (!split) break;
      cages = [...cages.slice(0, at), ...split, ...cages.slice(at + 1)];
    }
    if (fallback && attempt >= strictAttempts) return fallback;
  }
  if (fallback) return fallback;
  throw new Error('足し算ナンプレの問題を作れませんでした');
}

// ---- 判定 ----

export interface Conflicts {
  /** 行・列・ブロック・ケージで重複しているマス */
  cells: Set<number>;
  /** 合計が合わない（全部入って違う／入れた分だけで超える）・重複のあるケージ */
  cages: Set<number>;
}

/** 入力中の盤の矛盾（ナンプレの重複＋ケージの重複・合計違い） */
export function findKillerConflicts(board: Board, cages: readonly Cage[]): Conflicts {
  const cells = new Set<number>();
  const bad = new Set<number>();
  for (let i = 0; i < 81; i += 1) {
    if (board[i] !== 0 && !canPlace(board, i, board[i])) cells.add(i);
  }
  cages.forEach((cage, k) => {
    const seen = new Map<number, number>();
    let sum = 0;
    let filled = 0;
    for (const c of cage.cells) {
      const v = board[c];
      if (v === 0) continue;
      filled += 1;
      sum += v;
      if (seen.has(v)) {
        cells.add(c);
        cells.add(seen.get(v)!);
        bad.add(k);
      }
      seen.set(v, c);
    }
    if (filled === cage.cells.length ? sum !== cage.sum : sum >= cage.sum && filled > 0) bad.add(k);
  });
  return { cells, cages: bad };
}

/** すべて埋まっていて、行・列・ブロック・ケージの条件を満たすか */
export function isKillerComplete(board: Board, cages: readonly Cage[]): boolean {
  if (!board.every((v) => v >= 1 && v <= 9)) return false;
  const c = findKillerConflicts(board, cages);
  return c.cells.size === 0 && c.cages.size === 0;
}

/**
 * ケージに入っている数字と矛盾しない組み合わせか（画面で薄く出し分けるのに使う）。
 * 入れた数字をすべて含む組み合わせだけが「まだあり得る」。
 */
export function comboStillPossible(combo: readonly number[], placed: readonly number[]): boolean {
  return placed.every((v) => combo.includes(v));
}

// ---- 問題集（今日の1問） ----

/** 問題集の版。**問題集を作り直したら（数や中身を変えたら）上げる** */
export const DAILY_VERSION = 1;
/** 問題集の問題数 */
export const PACK_SIZE = 365;
/** 1ファイルに入れる問題数 */
export const PACK_CHUNK = 30;
export const PACK_FILES = Math.ceil(PACK_SIZE / PACK_CHUNK);

/** 今日の1問の番号。日付は `localDateKey()` で作ったものを渡す（独自に作らない） */
export function dailyIndex(key: DateKey, version: number = DAILY_VERSION): number {
  return (dailySeed(key, version) >>> 0) % PACK_SIZE;
}

/** 問題の番号 → 何番目のファイルの何番目か */
export function packLocation(index: number): { file: number; offset: number } {
  return { file: Math.floor(index / PACK_CHUNK), offset: index % PACK_CHUNK };
}

/**
 * 問題集の1問の保存形。1問 約 0.3KB。
 * - `d`：難易度の頭文字（e / n / h）
 * - `s`：答え 81 桁
 * - `m`：81 文字のケージ番号（0-9a-zA-Z…の 1 文字）
 * - `u`：ケージの合計（ケージ番号の順）
 * - `g`：最初から入っている数字のマス（かんたんだけ）
 */
export interface PackedPuzzle {
  d: 'e' | 'n' | 'h';
  s: string;
  m: string;
  u: number[];
  g?: number[];
}

const CAGE_CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-./:;<=>?@[]^_{|}~';
const D_CODE: Record<Difficulty, PackedPuzzle['d']> = { easy: 'e', normal: 'n', hard: 'h' };
const D_FROM: Record<PackedPuzzle['d'], Difficulty> = { e: 'easy', n: 'normal', h: 'hard' };

export function packPuzzle(p: KillerPuzzle): PackedPuzzle {
  const map = cageIndexMap(p.cages);
  if (p.cages.length > CAGE_CHARS.length) throw new Error('ケージが多すぎます');
  const out: PackedPuzzle = {
    d: D_CODE[p.difficulty],
    s: p.solution.join(''),
    m: map.map((k) => CAGE_CHARS[k]).join(''),
    u: p.cages.map((c) => c.sum),
  };
  const g = [...Array(81).keys()].filter((i) => p.givens[i] !== 0);
  if (g.length) out.g = g;
  return out;
}

export function unpackPuzzle(packed: PackedPuzzle): KillerPuzzle {
  const solution = [...packed.s].map(Number);
  const cages: Cage[] = packed.u.map((sum) => ({ cells: [], sum }));
  [...packed.m].forEach((ch, i) => {
    cages[CAGE_CHARS.indexOf(ch)].cells.push(i);
  });
  const givens: Board = new Array(81).fill(0);
  for (const i of packed.g ?? []) givens[i] = solution[i];
  return { solution, cages, givens, difficulty: D_FROM[packed.d] };
}

// ---- 画面の描き分け（390 幅でマスは約 40px） ----

/** ケージの合計の文字：最小 9px、マスの文字の 0.24em */
export const SUM_FONT_MIN_PX = 9;
export const SUM_FONT_EM = 0.24;
/** 合計の文字の上端（マスの上からの px）と行の高さ（line-height: 1） */
export const SUM_TOP_PX = 1;
/** 合計のあるマスで、メモの領域を上から空ける割合 */
export const MEMO_TOP_RATIO = 0.3;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 合計の文字の矩形（マスの左上を原点。`digits` は合計の桁数） */
export function sumLabelRect(cellPx: number, cellFontPx: number, digits: number): Rect {
  const font = Math.max(SUM_FONT_MIN_PX, SUM_FONT_EM * cellFontPx);
  // 数字の幅はおよそ 0.6em
  return { x: 2, y: SUM_TOP_PX, w: digits * font * 0.6, h: font };
}

/** メモの候補 1〜9 の矩形（3×3）。合計のあるマスは上 30% を空ける */
export function memoRects(cellPx: number, hasSum: boolean): Rect[] {
  const top = hasSum ? cellPx * MEMO_TOP_RATIO : 0;
  const h = (cellPx - top) / 3;
  const w = cellPx / 3;
  return [...Array(9).keys()].map((k) => ({ x: (k % 3) * w, y: top + Math.floor(k / 3) * h, w, h }));
}

/** マスの数字の上に空ける割合（CSS の `.tn-cell { padding-top: 32% }`）。合計の文字の下に数字を置く */
export const VALUE_TOP_RATIO = 0.32;

/** マスの数字の矩形（幅はおよそ 0.56em、高さは line-height: 1）。上 32% を空けた残りの中央 */
export function valueRect(cellPx: number, cellFontPx: number): Rect {
  const top = cellPx * VALUE_TOP_RATIO;
  const w = cellFontPx * 0.56;
  return { x: (cellPx - w) / 2, y: top + (cellPx - top - cellFontPx) / 2, w, h: cellFontPx };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** 問題集の番号 i の難易度（生成スクリプトと同じ i % 3） */
export function packDifficulty(index: number): Difficulty {
  return DIFFICULTY_ORDER[index % 3];
}

/** 問題集から、その難易度の問題の番号を1つ選ぶ（「新しい問題」が間に合わないときの控え） */
export function packIndexFor(difficulty: Difficulty, rng: Rng = Math.random): number {
  const slot = DIFFICULTY_ORDER.indexOf(difficulty);
  const count = Math.floor((PACK_SIZE - 1 - slot) / 3) + 1;
  return slot + 3 * Math.floor(rng() * count);
}

/** 盤の生成を Web Worker で待つ上限（ms）。超えたら問題集の問題に切り替える */
export const GENERATE_TIMEOUT_MS = 3000;
