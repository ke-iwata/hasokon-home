/**
 * ドミノ（ドロー／ブロック）のルール。純関数だけを置き、画面は `app/domino/Game.tsx`。
 *
 * 仕様: docs/features/game-domino.md
 *
 * ## 決まり（仕様書の「ルール」をそのまま）
 *
 * - 牌はダブルシックス 28 枚（0-0〜6-6）。2 人なら 7 枚、3〜4 人なら 5 枚ずつ配り、残りは山
 * - 1 回目は、いちばん大きいゾロ目を持つ人がその牌から出す。誰も持っていなければ
 *   目の合計が最大の牌を持つ人がその牌を出す
 * - 2 回目以降は、前の回に上がった人（手詰まりの回はその勝者。同点で勝者が
 *   いなければ前の回の最初の人の次の人）が好きな牌から出す
 * - 場の両端どちらかの目と同じ目の牌を 1 枚つなぐ。分岐（スピナー）は使わない
 * - **ドロー**：出せなければ山から 1 枚ずつ引く（山が尽きたらパス）。
 *   引いた牌が出せても**自動では出さない**（手番のまま）
 * - **ブロック**：出せなければ引かずにパス
 * - 誰かが出し切ったら上がり。相手全員の残り牌の目の合計が得点
 * - 全員が続けてパスしたら「手詰まり」。残り牌の目の合計がいちばん少ない人の勝ちで、
 *   その差の合計が得点（同点ならその回の得点なし）
 *
 * 用語：終わり方は「手詰まり」、遊び方は「ドロー／ブロック」と呼び分ける
 * （仕様書の約束。コードでも `stuck` と `block` を混ぜない）。
 *
 * ## 乱数
 *
 * 配りと CPU の「かんたん」の無作為は、状態に持たせた種（`rng`）から引く。
 * 同じ種なら同じ局面になるので、テストで再現できる。
 */

/** 牌。`a <= b` に正規化してある。`id` は 0〜27 で一意 */
export interface Tile {
  id: number;
  a: number;
  b: number;
}

/** 場に置いた牌。`left` / `right` は場の列の向き（左端→右端）での目 */
export interface Placed {
  tile: Tile;
  left: number;
  right: number;
}

export type End = 'left' | 'right';
export type Mode = 'draw' | 'block';
export type Level = 'easy' | 'normal' | 'strong';
export type Target = 50 | 100 | 150;

export interface Options {
  players: number;
  mode: Mode;
  target: Target;
}

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const TARGETS: readonly Target[] = [50, 100, 150];
export const DEFAULT_TARGET: Target = 100;
export const MAX_PIP = 6;
export const TILE_COUNT = 28;

export const MODES: Record<Mode, { label: string; note: string }> = {
  draw: { label: 'ドロー', note: '出せなければ山から引く' },
  block: { label: 'ブロック', note: '出せなければ引かずにパス' },
};

export const LEVELS: Record<Level, { label: string }> = {
  easy: { label: 'かんたん' },
  normal: { label: 'ふつう' },
  strong: { label: 'つよい' },
};

/** 回の終わり方。`domino` は出し切り（上がり）、`stuck` は手詰まり */
export interface RoundResult {
  kind: 'domino' | 'stuck';
  /** 勝った人。手詰まりで同点なら null（その回の得点なし） */
  winner: number | null;
  /** 勝った人に入る点 */
  points: number;
  /** 回の終わりの、各人の残り牌の目の合計 */
  pips: number[];
}

export type Phase = 'playing' | 'round-over' | 'game-over';

/** 直前の出来事（メッセージ用） */
export type LastAction =
  | { kind: 'play'; player: number; tile: Tile; end: End | null }
  | { kind: 'draw'; player: number }
  | { kind: 'pass'; player: number };

export interface GameState {
  options: Options;
  hands: Tile[][];
  stock: Tile[];
  line: Placed[];
  turn: number;
  phase: Phase;
  /** ゲーム全体の得点 */
  scores: number[];
  /** 何回目か（1 から） */
  round: number;
  /** この回の最初の人 */
  starter: number;
  /** 1 回目の最初の 1 枚（その牌しか出せない）。出したら null */
  opening: number | null;
  /** 続けてパスした人数。人数に達したら手詰まり */
  passes: number;
  /**
   * 各人が「持っていない」と推定される目（ビットの集まり。bit i が目 i）。
   * パス・ドローした時点の両端の目を記録する。誰でも見える情報なので状態に置く
   * （「つよい」CPU が使う）
   */
  lacks: number[];
  result: RoundResult | null;
  last: LastAction | null;
  /** 乱数の種（次に使う値） */
  rng: number;
}

// ---------------------------------------------------------------- 乱数

/** mulberry32 の 1 歩。[0,1) の値と次の種を返す */
export function nextRandom(seed: number): [number, number] {
  const s = (seed + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}

function shuffle<T>(items: readonly T[], seed: number): [T[], number] {
  const out = items.slice();
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    const [r, ns] = nextRandom(s);
    s = ns;
    const j = Math.floor(r * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return [out, s];
}

// ---------------------------------------------------------------- 牌

/** 28 枚の牌（0-0, 0-1, …, 6-6） */
export function fullSet(): Tile[] {
  const tiles: Tile[] = [];
  for (let a = 0; a <= MAX_PIP; a++) {
    for (let b = a; b <= MAX_PIP; b++) tiles.push({ id: tiles.length, a, b });
  }
  return tiles;
}

export const isDouble = (t: Tile): boolean => t.a === t.b;
export const pipsOf = (t: Tile): number => t.a + t.b;
export const handPips = (hand: readonly Tile[]): number => hand.reduce((s, t) => s + pipsOf(t), 0);
export const tileName = (t: Tile): string => `${t.b}-${t.a}`;

/** 人数ごとの配る枚数 */
export function handSize(players: number): number {
  return players === 2 ? 7 : 5;
}

// ---------------------------------------------------------------- 配り・最初の人

/**
 * 1 回目の最初の 1 枚と、その持ち主。
 * いちばん大きいゾロ目 → 無ければ目の合計が最大の牌（同じ合計なら大きい目を含むほう）
 */
export function openingTile(hands: readonly (readonly Tile[])[]): {
  player: number;
  tile: Tile;
} {
  let best: { player: number; tile: Tile } | null = null;
  const rank = (t: Tile) => (isDouble(t) ? 1000 : 0) + pipsOf(t) * 10 + t.b;
  hands.forEach((hand, player) => {
    for (const tile of hand) {
      if (!best || rank(tile) > rank(best.tile)) best = { player, tile };
    }
  });
  if (!best) throw new Error('no tiles dealt');
  return best;
}

/**
 * 2 回目以降の最初の人。前の回の勝者（上がり・手詰まりの勝者）。
 * 手詰まりで同点（勝者なし）なら前の回の最初の人の次の人
 */
export function nextStarter(prev: { result: RoundResult | null; starter: number; options: Options }): number {
  if (prev.result && prev.result.winner !== null) return prev.result.winner;
  return (prev.starter + 1) % prev.options.players;
}

function deal(
  options: Options,
  rng: number,
  round: number,
  starter: number | null,
  scores: number[],
): GameState {
  const [tiles, seed] = shuffle(fullSet(), rng);
  const n = options.players;
  const size = handSize(n);
  const hands = Array.from({ length: n }, (_, i) => tiles.slice(i * size, (i + 1) * size));
  const stock = tiles.slice(n * size);
  let turn: number;
  let opening: number | null = null;
  if (starter === null) {
    const first = openingTile(hands);
    turn = first.player;
    opening = first.tile.id;
  } else {
    turn = starter;
  }
  return {
    options,
    hands,
    stock,
    line: [],
    turn,
    phase: 'playing',
    scores,
    round,
    starter: turn,
    opening,
    passes: 0,
    lacks: new Array(n).fill(0),
    result: null,
    last: null,
    rng: seed,
  };
}

function normalize(options: Options): Options {
  const players = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.floor(options.players)));
  const target = TARGETS.includes(options.target) ? options.target : DEFAULT_TARGET;
  const mode: Mode = options.mode === 'block' ? 'block' : 'draw';
  return { players, mode, target };
}

/** 新しいゲーム（1 回目を配ったところ） */
export function newGame(options: Options, seed: number): GameState {
  const opts = normalize(options);
  return deal(opts, seed >>> 0, 1, null, new Array(opts.players).fill(0));
}

/** 次の回を配る（`round-over` のときだけ） */
export function nextRound(state: GameState): GameState {
  if (state.phase !== 'round-over') return state;
  return deal(state.options, state.rng, state.round + 1, nextStarter(state), state.scores.slice());
}

// ---------------------------------------------------------------- 置ける判定

/** 場の両端の目。場が空なら null */
export function endValues(line: readonly Placed[]): { left: number; right: number } | null {
  if (line.length === 0) return null;
  return { left: line[0].left, right: line[line.length - 1].right };
}

/**
 * その牌を置ける端。場が空なら `[null]`（どこにでも置ける＝最初の 1 枚）。
 * 両端の目が同じなら、どちらに置いても同じ目が外に出るので 1 つにまとめる（右端）
 */
export function endsFor(line: readonly Placed[], tile: Tile): (End | null)[] {
  const ends = endValues(line);
  if (!ends) return [null];
  const out: End[] = [];
  const fits = (v: number) => tile.a === v || tile.b === v;
  if (fits(ends.left) && ends.left !== ends.right) out.push('left');
  if (fits(ends.right)) out.push('right');
  return out;
}

/** 置いたときの向き。外側に出る目が `left`（左端に置くとき）／`right`（右端に置くとき） */
export function orient(line: readonly Placed[], tile: Tile, end: End | null): Placed {
  const ends = endValues(line);
  if (!ends || end === null) return { tile, left: tile.b, right: tile.a };
  if (end === 'right') {
    const v = ends.right;
    if (tile.a === v) return { tile, left: tile.a, right: tile.b };
    if (tile.b === v) return { tile, left: tile.b, right: tile.a };
  } else {
    const v = ends.left;
    if (tile.b === v) return { tile, left: tile.a, right: tile.b };
    if (tile.a === v) return { tile, left: tile.b, right: tile.a };
  }
  throw new Error(`tile ${tileName(tile)} does not fit the ${end} end`);
}

export interface Move {
  tile: Tile;
  end: End | null;
}

/** その人がいま出せる手（牌と端の組）。手番でなくても計算はする */
export function legalMoves(state: GameState, player: number): Move[] {
  const hand = state.hands[player];
  const moves: Move[] = [];
  for (const tile of hand) {
    if (state.opening !== null && tile.id !== state.opening) continue;
    for (const end of endsFor(state.line, tile)) moves.push({ tile, end });
  }
  return moves;
}

/** 出せる牌の id */
export function playableIds(state: GameState, player: number): Set<number> {
  return new Set(legalMoves(state, player).map((m) => m.tile.id));
}

const isTurn = (state: GameState, player: number) => state.phase === 'playing' && state.turn === player;

/** 山から引かなければならないか（ドローで、出せる牌が無く、山が残っている） */
export function mustDraw(state: GameState, player: number): boolean {
  return (
    isTurn(state, player) &&
    state.options.mode === 'draw' &&
    state.stock.length > 0 &&
    legalMoves(state, player).length === 0
  );
}

/** パスしかできないか（出せる牌が無く、ブロックか山が尽きている） */
export function mustPass(state: GameState, player: number): boolean {
  return (
    isTurn(state, player) &&
    legalMoves(state, player).length === 0 &&
    (state.options.mode === 'block' || state.stock.length === 0)
  );
}

// ---------------------------------------------------------------- 手を進める

const endBits = (line: readonly Placed[]): number => {
  const ends = endValues(line);
  return ends ? (1 << ends.left) | (1 << ends.right) : 0;
};

/** 牌を 1 枚つなぐ。置けない手は状態をそのまま返す */
export function playTile(
  state: GameState,
  player: number,
  tileId: number,
  end: End | null = null,
): GameState {
  if (!isTurn(state, player)) return state;
  const move = legalMoves(state, player).find(
    (m) => m.tile.id === tileId && (end === null || m.end === end || m.end === null),
  );
  if (!move) return state;
  // 端を指定していない手は、置ける端が 1 つのときだけ通す
  if (end === null) {
    const ends = endsFor(state.line, move.tile);
    if (ends.length !== 1) return state;
  }
  const placed = orient(state.line, move.tile, move.end);
  const line = move.end === 'left' ? [placed, ...state.line] : [...state.line, placed];
  const hands = state.hands.map((h, i) => (i === player ? h.filter((t) => t.id !== tileId) : h));
  const next: GameState = {
    ...state,
    hands,
    line,
    opening: null,
    passes: 0,
    last: { kind: 'play', player, tile: move.tile, end: move.end },
  };
  if (hands[player].length === 0) return endRound(next, 'domino', player);
  return { ...next, turn: (player + 1) % state.options.players };
}

/** 山から 1 枚引く（ドローで出せる牌が無いときだけ）。手番は変わらない */
export function drawTile(state: GameState, player: number): GameState {
  if (!mustDraw(state, player)) return state;
  const [drawn, ...stock] = state.stock;
  return {
    ...state,
    stock,
    hands: state.hands.map((h, i) => (i === player ? [...h, drawn] : h)),
    lacks: state.lacks.map((b, i) => (i === player ? b | endBits(state.line) : b)),
    last: { kind: 'draw', player },
  };
}

/** パス（出せる牌が無く、引けないときだけ）。全員が続けてパスしたら手詰まり */
export function passTurn(state: GameState, player: number): GameState {
  if (!mustPass(state, player)) return state;
  const passes = state.passes + 1;
  const next: GameState = {
    ...state,
    passes,
    lacks: state.lacks.map((b, i) => (i === player ? b | endBits(state.line) : b)),
    last: { kind: 'pass', player },
  };
  if (passes >= state.options.players) return endRound(next, 'stuck', null);
  return { ...next, turn: (player + 1) % state.options.players };
}

// ---------------------------------------------------------------- 得点

/**
 * 回の得点。
 * - 上がり：相手全員の残り牌の目の合計
 * - 手詰まり：残りの目がいちばん少ない人の勝ち。その人との差の合計（同点なら勝者なし・0 点）
 */
export function scoreRound(
  hands: readonly (readonly Tile[])[],
  kind: 'domino' | 'stuck',
  dominoPlayer: number | null,
): RoundResult {
  const pips = hands.map(handPips);
  if (kind === 'domino' && dominoPlayer !== null) {
    const points = pips.reduce((s, p, i) => (i === dominoPlayer ? s : s + p), 0);
    return { kind, winner: dominoPlayer, points, pips };
  }
  const min = Math.min(...pips);
  const lows = pips.map((p, i) => (p === min ? i : -1)).filter((i) => i >= 0);
  if (lows.length !== 1) return { kind: 'stuck', winner: null, points: 0, pips };
  const winner = lows[0];
  const points = pips.reduce((s, p, i) => (i === winner ? s : s + (p - min)), 0);
  return { kind: 'stuck', winner, points, pips };
}

function endRound(state: GameState, kind: 'domino' | 'stuck', player: number | null): GameState {
  const result = scoreRound(state.hands, kind, player);
  const scores = state.scores.slice();
  if (result.winner !== null) scores[result.winner] += result.points;
  const over = result.winner !== null && scores[result.winner] >= state.options.target;
  return { ...state, scores, result, phase: over ? 'game-over' : 'round-over' };
}

/** ゲームの勝者（`game-over` のときだけ。得点が最大の人） */
export function gameWinner(state: GameState): number | null {
  if (state.phase !== 'game-over') return null;
  return state.result?.winner ?? null;
}

/** すべての牌の数（手札・山・場）。不変条件のテスト用 */
export function allTileIds(state: GameState): number[] {
  return [...state.hands.flat(), ...state.stock, ...state.line.map((p) => p.tile)].map((t) => t.id);
}
