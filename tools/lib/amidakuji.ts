/**
 * あみだくじのロジック（純関数のみ。DOM・React に依存しない）。
 *
 * 仕様: docs/features/amidakuji.md
 *
 * はしごは**上下 2 つの帯**でできている。
 *
 * - 上の帯（隠れた帯）：「開く」を押した瞬間に決める。開く前は幕で覆い、横線は DOM にも描かない
 * - 下の帯（みんなの帯）：参加者が足した横線。足さないモードでは空
 *
 * 1. **最終結果 σ（誰がどの当たりか）を先に一様な乱数で引く**（`drawResult`）。
 *    `crypto.getRandomValues` を使った Fisher–Yates（剰余の偏りは棄却法で消す）。`Math.random` は使わない。
 *    プレゼント交換では σ を完全順列（誰も自分の番号に当たらない）の中から一様に引く（棄却法）
 * 2. 下の帯が作る並べ替えを U とし、**上の帯は H ＝ U⁻¹ ∘ σ** にする（`buildLadder`）。
 *    上の帯→下の帯の順に辿ると σ になる。σ が一様なら、U が何であっても最終結果は一様のまま
 * 3. H は**奇偶転置ソートの順**で横線に分解する（`decompose`）。段数は最大 n、同じ段の横線は隣り合わない
 * 4. 横線が少なすぎるときは**打ち消し合う横線の対**を足す（`padLadder`。結果は変わらない）
 *
 * 並べ替えの表し方：`perm[i]` は「上で i 番目の縦線から入ると、下で何番目の縦線に出るか」。
 * 結果 σ なら「i 番目の人が、i 番目でなく σ[i] 番目の当たりに着く」。
 */

/** 0 以上 2³² 未満の整数を1つ返す乱数源 */
export type Uint32Source = () => number;

/** 既定の乱数源。Web Crypto（ブラウザにも Node.js 19+ にもある） */
export const cryptoUint32: Uint32Source = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0];

/**
 * テスト・本文の表に使う、種から決まる乱数源（sfc32）。
 * 公平さの検定と「横線の偏り」の表を毎回同じ値にするためのもの。抽選そのものには使わない
 */
export function seededUint32(seed: number): Uint32Source {
  let a = 0x9e3779b9;
  let b = 0x243f6a88;
  let c = 0xb7e15162;
  let d = seed >>> 0;
  const next = () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 15; i++) next();
  return next;
}

const TWO_32 = 2 ** 32;

/** 0 以上 `n` 未満の整数を偏りなく返す（棄却法） */
export function randomBelow(n: number, random: Uint32Source = cryptoUint32): number {
  if (!Number.isInteger(n) || n < 1 || n > TWO_32) {
    throw new RangeError(`乱数の範囲が不正です: ${n}`);
  }
  const limit = TWO_32 - (TWO_32 % n);
  for (;;) {
    const x = random() >>> 0;
    if (x < limit) return x % n;
  }
}

// ------------------------------------------------------------------
// 人数・入力
// ------------------------------------------------------------------

export const MIN_PEOPLE = 2;
export const MAX_PEOPLE = 30;

/** 空欄の当たりに入れる言葉 */
export const BLANK_PRIZE = 'はずれ';

/** 打ち消しの対を足したあとの最低段数（上の帯） */
export const MIN_ROWS = 8;

/** みんなの帯の段数 */
export const BOTTOM_ROWS = 6;

export type PresetId = 'free' | 'seat' | 'present' | 'role' | 'batsu';

export interface Preset {
  id: PresetId;
  label: string;
  /** 誰も自分の番号に当たらない（プレゼント交換） */
  derangement: boolean;
}

export const PRESETS: readonly Preset[] = [
  { id: 'free', label: '自由に入力', derangement: false },
  { id: 'seat', label: '席替え', derangement: false },
  { id: 'present', label: 'プレゼント交換', derangement: true },
  { id: 'role', label: '係・当番決め', derangement: false },
  { id: 'batsu', label: '罰ゲーム・当たり1本', derangement: false },
];

export function presetById(id: PresetId): Preset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

/** 1行に1つの入力を、空行を除いた配列にする（前後の空白は落とす） */
export function parseLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

/**
 * 当たりの列を人数ぶんにそろえる。足りないぶんと空欄は「はずれ」、多いぶんは捨てる
 */
export function fitPrizes(prizes: readonly string[], n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const p = (prizes[i] ?? '').trim();
    out.push(p === '' ? BLANK_PRIZE : p);
  }
  return out;
}

/**
 * プリセットの当たりを人数ぶん作る。
 * - 席替え：席番号 1〜n
 * - プレゼント交換：「◯◯さんのプレゼント」（i 番目の当たりは i 番目の人が持ってきたもの）
 * - 罰ゲーム：1 本だけ「当たり」、残りは「はずれ」
 * - 係・当番決め・自由：空（自分で書く）
 */
export function presetPrizes(id: PresetId, names: readonly string[]): string[] {
  const n = names.length;
  switch (id) {
    case 'seat':
      return Array.from({ length: n }, (_, i) => `${i + 1}番の席`);
    case 'present':
      return names.map((name) => `${name}のプレゼント`);
    case 'batsu':
      return Array.from({ length: n }, (_, i) => (i === 0 ? '当たり' : BLANK_PRIZE));
    default:
      return [];
  }
}

/** ①〜㉚（回した形で行が狭いときの番号） */
export function circledNumber(i: number): string {
  // ①〜⑳ は U+2460〜、㉑〜㉟ は U+3251〜
  if (i >= 1 && i <= 20) return String.fromCodePoint(0x2460 + i - 1);
  if (i >= 21 && i <= 35) return String.fromCodePoint(0x3251 + i - 21);
  return String(i);
}

// ------------------------------------------------------------------
// 並べ替え
// ------------------------------------------------------------------

export type Perm = number[];

export function identity(n: number): Perm {
  return Array.from({ length: n }, (_, i) => i);
}

export function inverse(p: readonly number[]): Perm {
  const out = new Array<number>(p.length);
  p.forEach((v, i) => {
    out[v] = i;
  });
  return out;
}

/** 先に `first`、次に `then` を辿った並べ替え（i → then[first[i]]） */
export function compose(first: readonly number[], then: readonly number[]): Perm {
  return first.map((v) => then[v]);
}

export function isPermutation(p: readonly number[], n: number): boolean {
  if (p.length !== n) return false;
  const seen = new Array<boolean>(n).fill(false);
  for (const v of p) {
    if (!Number.isInteger(v) || v < 0 || v >= n || seen[v]) return false;
    seen[v] = true;
  }
  return true;
}

export function isDerangement(p: readonly number[]): boolean {
  return p.every((v, i) => v !== i);
}

/** 一様な並べ替え（Fisher–Yates） */
export function shuffle(n: number, random: Uint32Source = cryptoUint32): Perm {
  const p = identity(n);
  for (let i = n - 1; i > 0; i--) {
    const j = randomBelow(i + 1, random);
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  return p;
}

/**
 * 最終結果 σ を引く。`derangement` なら完全順列の中から一様に（引いて外れたら引き直す）。
 * 完全順列の割合は n≥2 で約 1/e 以上なので、引き直しは平均 3 回足らずで済む
 */
export function drawResult(n: number, derangement: boolean, random: Uint32Source = cryptoUint32): Perm {
  if (!Number.isInteger(n) || n < MIN_PEOPLE || n > MAX_PEOPLE) {
    throw new RangeError(`人数は${MIN_PEOPLE}〜${MAX_PEOPLE}人です: ${n}`);
  }
  for (;;) {
    const p = shuffle(n, random);
    if (!derangement || isDerangement(p)) return p;
  }
}

// ------------------------------------------------------------------
// はしご
// ------------------------------------------------------------------

/**
 * はしごの段。`rows[k]` は k 段目の横線の位置の列で、値 c は「c 番目と c+1 番目の縦線を結ぶ」。
 * 同じ段の横線は隣り合わない（c と c+1 が同じ段に無い）
 */
export type Rows = number[][];

/** はしごを上から辿った並べ替え */
export function traceRows(n: number, rows: Rows): Perm {
  // at[col] = その縦線に今いる人
  const at = identity(n);
  for (const row of rows) {
    for (const c of row) {
      const t = at[c];
      at[c] = at[c + 1];
      at[c + 1] = t;
    }
  }
  return inverse(at);
}

/** 同じ段で横線が隣り合わない・重ならない・範囲内か */
export function isValidRows(n: number, rows: Rows): boolean {
  return rows.every((row) => {
    const set = new Set(row);
    if (set.size !== row.length) return false;
    return row.every((c) => Number.isInteger(c) && c >= 0 && c <= n - 2 && !set.has(c + 1));
  });
}

export function rungCount(rows: Rows): number {
  return rows.reduce((s, r) => s + r.length, 0);
}

/**
 * 並べ替え `perm` を、奇偶転置ソートの順で横線に分解する。
 * k 段目は k が偶数なら (0,1)(2,3)…、奇数なら (1,2)(3,4)… の組だけを見て、入れ替えが要る組に横線を引く。
 * 段数は最大 n。横線の無い段は詰める（同じ段の横線は隣り合わないまま）
 */
export function decompose(perm: readonly number[]): Rows {
  const n = perm.length;
  // at[col] = その縦線に今いる人。並べ替えの行き先 perm[人] の小さい順にそろえる
  const at = identity(n);
  const rows: Rows = [];
  for (let k = 0; k < n; k++) {
    const row: number[] = [];
    for (let c = k % 2; c + 1 < n; c += 2) {
      if (perm[at[c]] > perm[at[c + 1]]) {
        const t = at[c];
        at[c] = at[c + 1];
        at[c + 1] = t;
        row.push(c);
      }
    }
    if (row.length > 0) rows.push(row);
  }
  return rows;
}

/** 段 `row` に c の横線を置けるか（c-1・c・c+1 に横線が無い） */
function freeFor(row: readonly number[], c: number): boolean {
  return !row.includes(c - 1) && !row.includes(c) && !row.includes(c + 1);
}

/**
 * 打ち消し合う横線の対を足して、最低 `2n` 本・最低 `MIN_ROWS` 段・空の段なしにする。
 *
 * 対は「同じ 2 本の縦線を結ぶ横線を 2 本」。あいだに挟む段は、その 2 本の縦線に触れない
 * （c-1・c・c+1 に横線が無い）段だけにする。触れる横線を挟むと打ち消しにならない。
 * 入力は書き換えず、新しい段の列を返す
 */
export function padLadder(n: number, input: Rows, random: Uint32Source = cryptoUint32): Rows {
  const rows: Rows = input.map((r) => [...r]);
  const minRungs = 2 * n;
  // 段数が足りなければ空の段を好きな位置に差し込む（あとで対で埋める）
  while (rows.length < MIN_ROWS) {
    rows.splice(randomBelow(rows.length + 1, random), 0, []);
  }
  const hasEmpty = () => rows.some((r) => r.length === 0);
  let guard = 0;
  while (rungCount(rows) < minRungs || hasEmpty()) {
    if (++guard > 10_000) throw new Error('はしごを埋められませんでした');
    // 1 本目の段と位置を選ぶ。空の段があればそこを先に埋める
    let r1: number;
    let c: number;
    const empty = rows.findIndex((r) => r.length === 0);
    if (empty >= 0) {
      r1 = empty;
      c = randomBelow(n - 1, random);
    } else {
      const slots: [number, number][] = [];
      rows.forEach((row, r) => {
        for (let cc = 0; cc <= n - 2; cc++) if (freeFor(row, cc)) slots.push([r, cc]);
      });
      if (slots.length === 0) {
        rows.splice(randomBelow(rows.length + 1, random), 0, []);
        continue;
      }
      [r1, c] = slots[randomBelow(slots.length, random)];
    }
    // 2 本目は、1 本目から続く「c の縦線に触れない段」のどれか（上下どちらでも）
    const run: number[] = [];
    for (let r = r1 + 1; r < rows.length && freeFor(rows[r], c); r++) run.push(r);
    for (let r = r1 - 1; r >= 0 && freeFor(rows[r], c); r--) run.push(r);
    rows[r1].push(c);
    if (run.length > 0) {
      rows[run[randomBelow(run.length, random)]].push(c);
    } else {
      // 続く段が無ければ、すぐ下に新しい段を差し込む
      rows.splice(r1 + 1, 0, [c]);
    }
  }
  for (const r of rows) r.sort((a, b) => a - b);
  return rows;
}

/** みんなの帯に足した横線 */
export interface UserRung {
  row: number;
  col: number;
  /** 足した人の名前の先頭 1 文字（空なら無し） */
  by: string;
}

/** みんなの線を段の列にする（`BOTTOM_ROWS` 段） */
export function userRows(rungs: readonly UserRung[], rowCount = BOTTOM_ROWS): Rows {
  const rows: Rows = Array.from({ length: rowCount }, () => []);
  for (const r of rungs) rows[r.row]?.push(r.col);
  for (const r of rows) r.sort((a, b) => a - b);
  return rows;
}

/** みんなの帯の (row, col) に横線を置けるか */
export function canPlaceUserRung(n: number, rungs: readonly UserRung[], row: number, col: number): boolean {
  if (!Number.isInteger(row) || row < 0 || row >= BOTTOM_ROWS) return false;
  if (!Number.isInteger(col) || col < 0 || col > n - 2) return false;
  return !rungs.some((r) => r.row === row && Math.abs(r.col - col) <= 1);
}

export interface Ladder {
  n: number;
  /** 最終結果：i 番目の人が着く当たりの番号 */
  result: Perm;
  /** 上の帯（隠れた帯） */
  top: Rows;
  /** 下の帯（みんなの帯） */
  bottom: Rows;
}

/**
 * 最終結果 σ と下の帯から、上の帯を作る。上の帯→下の帯の順に辿ると σ になる
 */
export function buildLadder(
  sigma: readonly number[],
  bottom: Rows,
  random: Uint32Source = cryptoUint32,
): Ladder {
  const n = sigma.length;
  const u = traceRows(n, bottom);
  // H ＝ U⁻¹ ∘ σ：人 i は上の帯で U⁻¹[σ[i]] へ行き、下の帯で σ[i] に着く
  const h = compose(sigma, inverse(u));
  const top = padLadder(n, decompose(h), random);
  return { n, result: [...sigma], top, bottom: bottom.map((r) => [...r]) };
}

/**
 * 「開く」を押したときの手順をまとめたもの。ここで初めて結果が決まる
 */
export function openLadder(
  n: number,
  derangement: boolean,
  userRungs: readonly UserRung[],
  random: Uint32Source = cryptoUint32,
): Ladder {
  const sigma = drawResult(n, derangement, random);
  return buildLadder(sigma, userRows(userRungs), random);
}

/** 開いた時点のはしごの全段（上の帯→下の帯）。画面の辿る線はここから作る */
export function ladderRows(ladder: Ladder): Rows {
  return [...ladder.top, ...ladder.bottom];
}

/**
 * 画面に描く上の帯。**開く前は空**（幕で覆い、横線は DOM にも描かない）
 */
export function visibleTopRows(ladder: Ladder | null): Rows | null {
  return ladder ? ladder.top : null;
}

/**
 * 1 人ぶんの辿る道。`[縦線の番号, 段の位置]` の列で、段の位置は上の帯の 0 段目を 0 として、
 * 0.5 刻みの横線の位置（k 段目の横線は k + 0.5）。終点は `total`（＝段数の合計）
 */
export function tracePath(n: number, rows: Rows, start: number): [number, number][] {
  const points: [number, number][] = [[start, 0]];
  let col = start;
  rows.forEach((row, k) => {
    const y = k + 0.5;
    if (row.includes(col)) {
      points.push([col, y], [col + 1, y]);
      col += 1;
    } else if (row.includes(col - 1)) {
      points.push([col, y], [col - 1, y]);
      col -= 1;
    }
  });
  points.push([col, rows.length]);
  return points;
}

// ------------------------------------------------------------------
// 結果の文字
// ------------------------------------------------------------------

/** 「名前 → 当たり」の行 */
export function resultPairs(
  names: readonly string[],
  prizes: readonly string[],
  result: readonly number[],
): { name: string; prize: string }[] {
  return names.map((name, i) => ({ name, prize: prizes[result[i]] ?? BLANK_PRIZE }));
}

/** コピー用のテキスト */
export function resultText(pairs: readonly { name: string; prize: string }[]): string {
  return ['あみだくじの結果', ...pairs.map((p) => `${p.name} → ${p.prize}`)].join('\n');
}

// ------------------------------------------------------------------
// 保存（名前と当たりだけ。結果は保存しない）
// ------------------------------------------------------------------

export const STORAGE_KEY = 'hasokon:amidakuji:v1';

export interface SavedInput {
  preset: PresetId;
  names: string;
  prizes: string;
}

/**
 * 保存する文字列。**結果・上の帯は持たない**（リロードで引き直しを狙えないよう、開く前の結果は捨てる）
 */
export function serializeInput(input: SavedInput): string {
  return JSON.stringify({ preset: input.preset, names: input.names, prizes: input.prizes });
}

export function parseSavedInput(raw: string | null): SavedInput | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SavedInput>;
    if (typeof v !== 'object' || v === null) return null;
    if (typeof v.names !== 'string' || typeof v.prizes !== 'string') return null;
    const preset = PRESETS.some((p) => p.id === v.preset) ? (v.preset as PresetId) : 'free';
    return { preset, names: v.names, prizes: v.prizes };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------
// 横線の偏り（素朴な作り方）
// ------------------------------------------------------------------

/**
 * 素朴な作り方：各段で左から順に、隣と横線を確率 1/2 で結ぶ（同じ段で横線は隣り合わない）
 */
export function naiveRows(n: number, rowCount: number, random: Uint32Source): Rows {
  const rows: Rows = [];
  for (let k = 0; k < rowCount; k++) {
    const row: number[] = [];
    for (let c = 0; c + 1 < n; c++) {
      if (row.includes(c - 1)) continue;
      if ((random() & 1) === 1) row.push(c);
    }
    rows.push(row);
  }
  return rows;
}

export interface BiasRow {
  n: number;
  rows: number;
  /** 1 番が 1 番の下に落ちる確率 */
  straight: number;
  /** 1 番が反対の端に落ちる確率 */
  farEnd: number;
  /** 公平なら（1/n） */
  fair: number;
}

/** 素朴な作り方で `trials` 回引いたときの偏り */
export function naiveBias(n: number, rowCount: number, trials: number, random: Uint32Source): BiasRow {
  let straight = 0;
  let farEnd = 0;
  for (let t = 0; t < trials; t++) {
    const end = traceRows(n, naiveRows(n, rowCount, random))[0];
    if (end === 0) straight++;
    if (end === n - 1) farEnd++;
  }
  return { n, rows: rowCount, straight: straight / trials, farEnd: farEnd / trials, fair: 1 / n };
}

/** 本文の表の条件（仕様書「横線の偏り」） */
export const BIAS_CASES: readonly [number, number][] = [
  [5, 3],
  [5, 10],
  [5, 40],
  [8, 5],
  [8, 20],
  [8, 40],
];
export const BIAS_TRIALS = 40_000;
export const BIAS_SEED = 1;

/** 本文の「横線の偏り」の表。種を固定して計算する（テストと同じ値） */
export function biasTable(): BiasRow[] {
  const random = seededUint32(BIAS_SEED);
  return BIAS_CASES.map(([n, rows]) => naiveBias(n, rows, BIAS_TRIALS, random));
}
