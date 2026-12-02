/**
 * すごろくのロジック。純関数だけ。
 *
 * 仕様: docs/features/game-sugoroku.md
 *
 * ## 盤の持ち方
 *
 * マスは `0`（ふりだし）〜 `size`（ゴール）の `size + 1` 個。「20マス」の盤は
 * ふりだしからゴールまでの距離が 20 で、1〜19 のマスに効果が付くことがある。
 *
 * ## 手番の進め方
 *
 * 1. `applyRoll(state, roll)` … 今の番の人のコマを動かし、止まったマスの効果を**1回だけ**当てる。
 *    番はまだ回さない（`state.current` はそのまま。`again` が立てばもう1回）
 * 2. `nextPlayer(state)` … 次の番の人を決める。ゴール済みの人を飛ばし、
 *    「1回やすみ」の人はやすみを解いて飛ばす
 *
 * 画面（`Game.tsx`）は 1 と 2 のあいだにコマを1マスずつ動かす演出を挟む。
 * 演出に使う道すじ（`Move.steps` / `Move.effectSteps`）は `applyRoll` が返す。
 *
 * 乱数は注入する。盤の生成は `mulberry32`（今日の盤は `dailySeed`）、
 * サイコロは 32 ビットの整数を返す関数（ブラウザでは `crypto.getRandomValues`）。
 */

import { dailySeed, mulberry32, type DateKey } from './daily';

export type LengthId = 'short' | 'normal' | 'long';

export interface LengthDef {
  id: LengthId;
  label: string;
  /** ふりだしからゴールまでのマス数 */
  size: number;
  /** 盤の列数（くねくね道の1段のマス数） */
  cols: number;
  /** 1人あたりの平均手番数の目安（既定の遊び方。画面と本文に出す） */
  turns: string;
  /** 2人で遊んだときの時間の目安 */
  minutes: string;
}

/** 3段階。並び順は画面のボタンの順 */
export const LENGTHS: readonly LengthDef[] = [
  { id: 'short', label: 'みじかい', size: 20, cols: 5, turns: '5〜8', minutes: '1〜2分' },
  { id: 'normal', label: 'ふつう', size: 40, cols: 6, turns: '10〜14', minutes: '3分前後' },
  { id: 'long', label: 'ながい', size: 60, cols: 7, turns: '15〜20', minutes: '4〜5分' },
];

export function lengthOf(id: LengthId): LengthDef {
  const def = LENGTHS.find((l) => l.id === id);
  if (!def) throw new Error(`unknown length: ${id}`);
  return def;
}

export type ThemeId = 'shogatsu' | 'doubutsu';

/** マスの絵（`app/sugoroku/Game.tsx` の線画と1対1） */
export const THEME_PICTURES: Record<ThemeId, readonly string[]> = {
  shogatsu: ['kadomatsu', 'kagamimochi', 'koma', 'tako', 'hagoita', 'hinode'],
  doubutsu: ['neko', 'inu', 'usagi', 'kuma', 'kaeru', 'tori'],
};

export const THEMES: readonly { id: ThemeId; label: string }[] = [
  { id: 'shogatsu', label: 'お正月' },
  { id: 'doubutsu', label: 'どうぶつ' },
];

export type EffectKind = 'forward2' | 'forward3' | 'rest' | 'again' | 'back2' | 'start';

/** 効果マスの文言（画面・読み上げ・印刷で同じものを使う） */
export const EFFECT_TEXT: Record<EffectKind, { short: string; say: string }> = {
  forward2: { short: '2つすすむ', say: '2つすすむ！' },
  forward3: { short: '3つすすむ', say: '3つすすむ！' },
  rest: { short: '1回やすみ', say: '1回やすみ' },
  again: { short: 'もう1回', say: 'もう1回ふれる！' },
  back2: { short: '2つもどる', say: '2つもどる' },
  start: { short: 'ふりだしへ', say: 'ふりだしにもどる' },
};

/** 効果がコマを動かすなら、その行き先 */
export function effectTarget(kind: EffectKind, at: number): number | null {
  switch (kind) {
    case 'forward2':
      return at + 2;
    case 'forward3':
      return at + 3;
    case 'back2':
      return at - 2;
    case 'start':
      return 0;
    default:
      return null;
  }
}

/** 「もどる」の効果（ゴールの直前に置かない） */
export function isBackward(kind: EffectKind): boolean {
  return kind === 'back2' || kind === 'start';
}

export interface Square {
  /** 効果（無ければ null） */
  effect: EffectKind | null;
  /** マスの絵（`THEME_PICTURES[theme]` の1つ。ふりだし・ゴール・効果マスは null） */
  picture: string | null;
}

export interface Board {
  length: LengthId;
  theme: ThemeId;
  /** ふりだしからゴールまでのマス数 */
  size: number;
  /** `0`〜`size` の `size + 1` 個 */
  squares: Square[];
}

export interface BoardOptions {
  /** 「いじわるマスあり」：「ふりだしにもどる」を入れる */
  mean: boolean;
}

/** 効果マスの割合（ふりだしとゴールを除いたマスに対して） */
export const EFFECT_RATIO = 0.3;

/** ゴールの直前の何マスに「もどる」を置かないか */
export const NO_BACK_NEAR_GOAL = 3;

/** 効果の出やすさ。前へ進むものを多めにして、子どもが止まりにくくする */
const EFFECT_WEIGHTS: readonly [EffectKind, number][] = [
  ['forward2', 26],
  ['forward3', 18],
  ['again', 20],
  ['rest', 18],
  ['back2', 18],
];

/** 「いじわるマスあり」のとき、「ふりだしにもどる」を何マス置くか（長さごと） */
const START_COUNT: Record<LengthId, number> = { short: 1, normal: 1, long: 1 };

/**
 * 今日の盤の生成手順の版。**盤の作り方・マス数・効果の割合を変えたら、同じPRで上げる**
 * （上げないと、変えた日に端末ごとに違う盤が出る。迷路と同じ約束）
 */
export const BOARD_VERSION = 1;

function pickWeighted(rand: () => number, weights: readonly [EffectKind, number][]): EffectKind {
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [kind, w] of weights) {
    r -= w;
    if (r < 0) return kind;
  }
  return weights[weights.length - 1][0];
}

function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * 効果マスをそこに置いてよいか。
 *
 * - 動かす効果の行き先は盤の中（ふりだし〜ゴールの手前）で、**効果マスでない**
 * - そのマスを行き先にしている効果マスがすでにあれば置かない（行き先が効果マスになってしまう）
 * - ゴールの直前 `NO_BACK_NEAR_GOAL` マスに「もどる」を置かない
 */
function canPlace(squares: Square[], size: number, at: number, kind: EffectKind): boolean {
  if (at <= 0 || at >= size || squares[at].effect !== null) return false;
  if (isBackward(kind) && at >= size - NO_BACK_NEAR_GOAL) return false;
  const target = effectTarget(kind, at);
  if (target !== null) {
    if (target < 0 || target >= size) return false;
    if (target !== 0 && squares[target].effect !== null) return false;
  }
  for (let i = 1; i < size; i++) {
    const e = squares[i].effect;
    if (e !== null && effectTarget(e, i) === at) return false;
  }
  return true;
}

/**
 * 盤を作る。同じ `rand`（同じシードの `mulberry32`）からは同じ盤ができる。
 *
 * 効果マスはおよそ3割。置けない場所に当たったら別の場所を試す。
 */
export function generateBoard(
  rand: () => number,
  length: LengthId,
  theme: ThemeId,
  options: BoardOptions = { mean: false },
): Board {
  const { size } = lengthOf(length);
  const squares: Square[] = Array.from({ length: size + 1 }, () => ({ effect: null, picture: null }));
  const want = Math.round((size - 1) * EFFECT_RATIO);
  const inner = Array.from({ length: size - 1 }, (_, i) => i + 1);

  let placed = 0;
  // 「ふりだしにもどる」を先に置く（後から置くと置き場所が残っていないことがある）
  if (options.mean) {
    let left = START_COUNT[length];
    for (const at of shuffled(inner, rand)) {
      if (left === 0) break;
      // 前半には置かない（ふりだしの近くで戻ってもほとんど意味が無い）
      if (at < size / 2) continue;
      if (canPlace(squares, size, at, 'start')) {
        squares[at].effect = 'start';
        placed++;
        left--;
      }
    }
  }
  for (const at of shuffled(inner, rand)) {
    if (placed >= want) break;
    // 1マス目は効果なし（最初の1回で何も起きないほうが分かりやすい）
    if (at === 1) continue;
    const first = pickWeighted(rand, EFFECT_WEIGHTS);
    const order = [first, ...EFFECT_WEIGHTS.map(([k]) => k).filter((k) => k !== first)];
    const kind = order.find((k) => canPlace(squares, size, at, k));
    if (kind) {
      squares[at].effect = kind;
      placed++;
    }
  }

  const pictures = THEME_PICTURES[theme];
  for (let i = 1; i < size; i++) {
    if (squares[i].effect === null) squares[i].picture = pictures[Math.floor(rand() * pictures.length)];
  }
  return { length, theme, size, squares };
}

/** 今日の盤（長さ・絵柄・いじわるマスの有無ごとに、日付で決まる） */
export function dailyBoard(length: LengthId, theme: ThemeId, options: BoardOptions, key: DateKey): Board {
  const salt = LENGTHS.findIndex((l) => l.id === length) * 4 + (theme === 'doubutsu' ? 2 : 0) + (options.mean ? 1 : 0);
  return generateBoard(mulberry32(dailySeed(key, BOARD_VERSION) ^ Math.imul(salt + 1, 0x27d4eb2d)), length, theme, options);
}

// ---------------------------------------------------------------- サイコロ

/** 32 ビットの符号なし整数（0〜2³²−1）を返す関数 */
export type Uint32Source = () => number;

const UINT32 = 2 ** 32;
/** 6 で割り切れる最大の範囲。これ以上の値は捨てる（`% 6` の偏りを作らない） */
const DIE_LIMIT = UINT32 - (UINT32 % 6);

/**
 * サイコロ1個（1〜6）。**棄却法**：6 で割り切れない端数の範囲に入った値は捨てて引き直す。
 */
export function rollDie(next: Uint32Source): number {
  for (;;) {
    const v = next() >>> 0;
    if (v < DIE_LIMIT) return (v % 6) + 1;
  }
}

/** `[0, 1)` の乱数（`mulberry32` など）を 32 ビット整数の元にする（テスト・シミュレーション用） */
export function uint32From(rand: () => number): Uint32Source {
  return () => Math.floor(rand() * UINT32) >>> 0;
}

/** ブラウザの暗号論的乱数（サイコロの本番の元） */
export function cryptoUint32(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0];
}

// ---------------------------------------------------------------- 手番

export type FinishRule = 'over' | 'exact';
export type EndRule = 'all' | 'first';

export interface Rules {
  /** ゴールの止まり方：こえてもOK／ぴったり */
  finish: FinishRule;
  /** サイコロの数 */
  dice: 1 | 2;
  /** 全員ゴールまで／1位が出たら終わり */
  end: EndRule;
}

export const DEFAULT_RULES: Rules = { finish: 'over', dice: 1, end: 'all' };

/** 「ぴったり」のときはサイコロを1個に固定する（2個だとゴールの手前で戻り続けて長引く） */
export function normalizeRules(rules: Rules): Rules {
  return rules.finish === 'exact' && rules.dice !== 1 ? { ...rules, dice: 1 } : rules;
}

/** 「もう1回」を続けて当てられる回数（3回目の「もう1回」マスは効果なしで番を回す） */
export const MAX_AGAIN = 2;

export interface State {
  board: Board;
  rules: Rules;
  /** 人数 */
  players: number;
  /** 各人のコマの位置 */
  positions: number[];
  /** 次の番が来たら1回飛ばす人 */
  resting: boolean[];
  /** ゴールした順（人の番号） */
  ranking: number[];
  /** 今の番の人 */
  current: number;
  /** 今の番の人がもう1回ふれる */
  again: boolean;
  /** 今の番の人が「もう1回」を続けて当てた回数 */
  againStreak: number;
  /** 各人の手番の数（ふった回数＋やすみで飛ばされた回数） */
  turns: number[];
  /** 終わったか */
  over: boolean;
}

export function newGame(board: Board, players: number, rules: Rules = DEFAULT_RULES): State {
  if (players < 1 || players > 4) throw new Error(`players must be 1..4: ${players}`);
  return {
    board,
    rules: normalizeRules(rules),
    players,
    positions: Array(players).fill(0),
    resting: Array(players).fill(false),
    ranking: [],
    current: 0,
    again: false,
    againStreak: 0,
    turns: Array(players).fill(0),
    over: false,
  };
}

export interface Move {
  player: number;
  roll: number;
  from: number;
  /** 出目で動いた道すじ（1マスずつ。「ぴったり」の折り返しも含む） */
  steps: number[];
  /** 出目で止まったマス */
  landed: number;
  /** ゴールで折り返したか */
  bounced: boolean;
  /** 当たった効果（「もう1回」の打ち切りで効かなかったときは null） */
  effect: EffectKind | null;
  /** 効果で動いた道すじ（「ふりだしにもどる」は [0] だけ） */
  effectSteps: number[];
  /** 最後に止まったマス */
  to: number;
  /** ゴールしたか */
  goal: boolean;
}

/** 出目で進む道すじ */
function walk(from: number, roll: number, size: number, finish: FinishRule): { steps: number[]; bounced: boolean } {
  const steps: number[] = [];
  let pos = from;
  let dir = 1;
  let bounced = false;
  for (let i = 0; i < roll; i++) {
    if (pos === size) {
      if (finish === 'over') break;
      dir = -1;
      bounced = true;
    }
    pos += dir;
    steps.push(pos);
  }
  return { steps, bounced };
}

/** 終わったかどうか（全員ゴール、または1人を残して全員ゴール。「1位で終了」は1人目で） */
function isOver(state: State): boolean {
  if (state.rules.end === 'first') return state.ranking.length >= 1;
  if (state.players === 1) return state.ranking.length === 1;
  return state.ranking.length >= state.players - 1;
}

/**
 * 今の番の人が `roll` を出したときの次の状態。
 *
 * 効果マスは**止まったときに1回だけ**当てる（効果で動いた先では当てない。
 * 盤の生成が「行き先は効果マスでない」を守っているので、連鎖は起きない）。
 */
export function applyRoll(state: State, roll: number): { state: State; move: Move } {
  if (state.over) throw new Error('game is over');
  const p = state.current;
  const { size, squares } = state.board;
  const from = state.positions[p];
  const { steps, bounced } = walk(from, roll, size, state.rules.finish);
  const landed = steps.length > 0 ? steps[steps.length - 1] : from;

  let effect: EffectKind | null = landed > 0 && landed < size ? squares[landed].effect : null;
  let againStreak = state.againStreak;
  if (effect === 'again') {
    if (againStreak >= MAX_AGAIN) effect = null;
    else againStreak++;
  }

  const effectSteps: number[] = [];
  if (effect === 'start') effectSteps.push(0);
  else if (effect !== null) {
    const target = effectTarget(effect, landed);
    if (target !== null) {
      const dir = target > landed ? 1 : -1;
      for (let pos = landed + dir; dir > 0 ? pos <= target : pos >= target; pos += dir) effectSteps.push(pos);
    }
  }
  const to = effectSteps.length > 0 ? effectSteps[effectSteps.length - 1] : landed;
  const goal = to === size;

  const positions = [...state.positions];
  positions[p] = to;
  const resting = [...state.resting];
  if (effect === 'rest') resting[p] = true;
  const turns = [...state.turns];
  turns[p]++;
  const ranking = goal ? [...state.ranking, p] : state.ranking;

  const next: State = {
    ...state,
    positions,
    resting,
    turns,
    ranking,
    again: effect === 'again' && !goal,
    againStreak: effect === 'again' ? againStreak : 0,
  };
  next.over = isOver(next);
  if (next.over && state.rules.end === 'all') {
    // 残った1人はそのまま最下位にする
    const rest = Array.from({ length: state.players }, (_, i) => i).filter((i) => !next.ranking.includes(i));
    next.ranking = [...next.ranking, ...rest];
  }
  return {
    state: next,
    move: { player: p, roll, from, steps, landed, bounced, effect, effectSteps, to, goal },
  };
}

/**
 * 次の番の人。`again` なら同じ人（`againStreak` はそのまま）。
 *
 * ゴール済みの人は飛ばす。「1回やすみ」の人は**やすみを解いて**飛ばし（手番は1つ数える）、
 * 飛ばした人を `skipped` で返す（画面で「◯◯さんはやすみ」と出すため）。
 */
export function nextPlayer(state: State): { state: State; skipped: number[] } {
  if (state.over) return { state, skipped: [] };
  if (state.again && !state.ranking.includes(state.current)) {
    return { state: { ...state, again: false }, skipped: [] };
  }
  const resting = [...state.resting];
  const turns = [...state.turns];
  const skipped: number[] = [];
  let p = state.current;
  // やすみは飛ばすたびに解けるので、多くても人数の2倍で決まる
  for (let i = 0; i < state.players * 2 + 1; i++) {
    p = (p + 1) % state.players;
    if (state.ranking.includes(p)) continue;
    if (resting[p]) {
      resting[p] = false;
      turns[p]++;
      skipped.push(p);
      continue;
    }
    break;
  }
  return {
    state: { ...state, current: p, resting, turns, again: false, againStreak: 0 },
    skipped,
  };
}

/** 次にふるサイコロの合計（`rules.dice` 個） */
export function rollDice(rules: Rules, next: Uint32Source): number[] {
  return Array.from({ length: rules.dice }, () => rollDie(next));
}

/** ゴールまであと何マス */
export function remaining(state: State, player: number): number {
  return state.board.size - state.positions[player];
}

/**
 * 1ゲームを最後まで回す（シミュレーション・テスト用）。
 * `limit` は1人あたりの手番の上限。超えたら打ち切って `finished: false` を返す
 */
export function simulate(
  board: Board,
  players: number,
  rules: Rules,
  next: Uint32Source,
  limit = 200,
): { finished: boolean; state: State } {
  let state = newGame(board, players, rules);
  while (!state.over) {
    if (state.turns.some((t) => t > limit)) return { finished: false, state };
    const sum = rollDice(state.rules, next).reduce((s, v) => s + v, 0);
    state = applyRoll(state, sum).state;
    state = nextPlayer(state).state;
  }
  return { finished: true, state };
}

// ---------------------------------------------------------------- 盤の配置

export interface Cell {
  /** 列（0 始まり） */
  col: number;
  /** 段（0 始まり、上から） */
  row: number;
}

/**
 * マスを盤の上に並べる。**くねくね道（蛇行）**：1段目は左から右、2段目は右から左…
 * 縦長に並ぶので A4 縦にも収まる。
 */
export function layoutBoard(size: number, cols: number): { cells: Cell[]; rows: number } {
  const cells: Cell[] = [];
  for (let i = 0; i <= size; i++) {
    const row = Math.floor(i / cols);
    const k = i % cols;
    cells.push({ row, col: row % 2 === 0 ? k : cols - 1 - k });
  }
  return { cells, rows: Math.floor(size / cols) + 1 };
}

/**
 * 「コマに寄る」ときの見える範囲（盤の単位）。コマのマスを真ん中に、横 `span` マスを切り出す。
 * 縦は盤全体と同じ縦横比にする（寄っても盤の枠の大きさが変わらず、下の段が動かない）。
 * 盤の端では盤の外を見せないよう寄せる
 */
export function focusBox(
  cell: Cell,
  cols: number,
  rows: number,
  span = 4,
): { x: number; y: number; w: number; h: number } {
  const w = Math.min(span, cols);
  const h = (w * rows) / cols;
  const x = Math.max(0, Math.min(cols - w, cell.col + 0.5 - w / 2));
  const y = Math.max(0, Math.min(rows - h, cell.row + 0.5 - h / 2));
  return { x, y, w, h };
}
