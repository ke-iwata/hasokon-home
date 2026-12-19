/**
 * ミニ・クロスワード（5×5・毎日1問）のロジック
 *
 * 仕様: docs/features/game-mini-crossword.md
 *
 * 盤・カギの番号・入力（カーソルの移動・ローマ字・かな）・ヒント・判定・日替わり・共有文を
 * すべて純関数で持つ。`app/mini-crossword/Game.tsx` は入力と描画だけ。
 *
 * ## 日替わり＝並びそのものが予定表
 *
 * `PUZZLES[EPOCH からの日数]` がその日の問題。**問題は末尾に足すだけ**
 * （並べ替えない・消さない）。`mod` で周回しないので、足しても過去の日の問題は変わらない。
 * 問題数を超えた日は「準備中」（`null`）。
 */

import { previousDateKey, type DateKey } from './daily';
import { EMPTY_ROMAJI, flushPending, romajiToKana, tentativeOf, toLargeKana, type RomajiState } from './romaji-input';

export const SIZE = 5;
export const CELLS = SIZE * SIZE;
/** 黒マス */
export const BLOCK = '#';
/** 黒マスの上限（#641 レビュー：4個までだと日本語では盤が詰まりすぎるので8個まで） */
export const MAX_BLOCKS = 8;

/**
 * 日替わりの起点（公開日）。`EPOCH` の日が `PUZZLES[0]`。
 *
 * **`public` にする PR で公開日に直す**（それまでは wip / preview で、遊んだ人がいないので動かしてよい）。
 * 公開後は**絶対に動かさない**（動かすと過去の日の問題がすべてずれる）。
 */
export const CROSSWORD_EPOCH: DateKey = '2026-12-19';

export type Level = 'easy' | 'normal' | 'hard';
export const LEVEL_LABEL: Record<Level, string> = {
  easy: 'やさしい',
  normal: 'ふつう',
  hard: 'むずかしい',
};

export type Dir = 'across' | 'down';
export const DIR_LABEL: Record<Dir, string> = { across: 'ヨコ', down: 'タテ' };

export interface Clue {
  n: number;
  clue: string;
}

export interface Puzzle {
  id: string;
  level: Level;
  /** 5行。各行5文字で、答えの文字か黒マス（`#`） */
  grid: readonly string[];
  across: readonly Clue[];
  down: readonly Clue[];
}

/** 盤から機械的に取り出した1語 */
export interface Entry {
  n: number;
  dir: Dir;
  /** 盤のマス番号（0〜24）を語の頭から順に */
  cells: number[];
  answer: string;
}

/** 盤の1文字（`grid` の行は1文字1マス） */
export function cellChar(grid: readonly string[], i: number): string {
  return Array.from(grid[Math.floor(i / SIZE)])[i % SIZE];
}

export function isBlock(grid: readonly string[], i: number): boolean {
  return cellChar(grid, i) === BLOCK;
}

export const rowOf = (i: number) => Math.floor(i / SIZE);
export const colOf = (i: number) => i % SIZE;

/**
 * カギの番号を振る（左上から右へ、下へ。ヨコかタテの語の頭になるマスに番号）。
 * 1文字だけの並び（黒マスに挟まれた1マス）は語にしない。
 */
export function entriesOf(grid: readonly string[]): Entry[] {
  const white = (r: number, c: number) =>
    r >= 0 && r < SIZE && c >= 0 && c < SIZE && !isBlock(grid, r * SIZE + c);
  const out: Entry[] = [];
  let n = 0;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (!white(r, c)) continue;
      const startsAcross = !white(r, c - 1) && white(r, c + 1);
      const startsDown = !white(r - 1, c) && white(r + 1, c);
      if (!startsAcross && !startsDown) continue;
      n++;
      if (startsAcross) {
        const cells: number[] = [];
        for (let cc = c; white(r, cc); cc++) cells.push(r * SIZE + cc);
        out.push({ n, dir: 'across', cells, answer: cells.map((i) => cellChar(grid, i)).join('') });
      }
      if (startsDown) {
        const cells: number[] = [];
        for (let rr = r; white(rr, c); rr++) cells.push(rr * SIZE + c);
        out.push({ n, dir: 'down', cells, answer: cells.map((i) => cellChar(grid, i)).join('') });
      }
    }
  }
  return out;
}

/** そのマスを含む、その向きの語（無ければ undefined） */
export function entryAt(entries: readonly Entry[], cell: number, dir: Dir): Entry | undefined {
  return entries.find((e) => e.dir === dir && e.cells.includes(cell));
}

/** カギの文章 */
export function clueOf(puzzle: Puzzle, entry: Entry): string {
  const list = entry.dir === 'across' ? puzzle.across : puzzle.down;
  return list.find((c) => c.n === entry.n)?.clue ?? '';
}

// ---- 入力の状態 ----

export interface PlayState {
  /** 各マスの字（空は ''、黒マスも ''） */
  cells: string[];
  cursor: number;
  dir: Dir;
  /** ローマ字の未確定 */
  romaji: RomajiState;
  /**
   * 語の最後のマスに、未確定の n を「ン」として仮に入れたか。
   * 続けて母音を打つと ナ行 に置き換わり、Backspace で消える。
   */
  tentative: boolean;
  /** 直前に字を入れたマス（画面のかなキーボードの「゛」「゜」が変える先） */
  lastTyped: number | null;
}

export function firstWhite(grid: readonly string[]): number {
  for (let i = 0; i < CELLS; i++) if (!isBlock(grid, i)) return i;
  return 0;
}

export function initialState(puzzle: Puzzle): PlayState {
  const entries = entriesOf(puzzle.grid);
  const cursor = firstWhite(puzzle.grid);
  return {
    cells: Array(CELLS).fill(''),
    cursor,
    dir: entryAt(entries, cursor, 'across') ? 'across' : 'down',
    romaji: EMPTY_ROMAJI,
    tentative: false,
    lastTyped: null,
  };
}

/** 未確定のローマ字を確定して捨てる（移動の前に呼ぶ）。仮のンはそのまま確定する */
function settle(state: PlayState, entries: readonly Entry[]): PlayState {
  if (state.romaji.pending === '') return { ...state, tentative: false };
  if (state.tentative) return { ...state, romaji: EMPTY_ROMAJI, tentative: false };
  const flushed = flushPending(state.romaji);
  const base = { ...state, romaji: EMPTY_ROMAJI, tentative: false };
  return flushed.length > 0 ? place(base, entries, flushed) : base;
}

/** 今の向きに語が無いマスなら、向きを変える（どのマスもヨコ・タテの両方に属するので保険） */
function fixDir(state: PlayState, entries: readonly Entry[]): PlayState {
  if (entryAt(entries, state.cursor, state.dir)) return state;
  return { ...state, dir: state.dir === 'across' ? 'down' : 'across' };
}

/** マスを選ぶ。同じマスなら向きを切り替える（スマホの2回タップ） */
export function selectCell(state: PlayState, puzzle: Puzzle, cell: number): PlayState {
  if (cell < 0 || cell >= CELLS || isBlock(puzzle.grid, cell)) return state;
  const entries = entriesOf(puzzle.grid);
  const settled = settle(state, entries);
  if (cell === state.cursor) return toggleDir(settled, puzzle);
  return fixDir({ ...settled, cursor: cell, lastTyped: null }, entries);
}

/** ヨコ ⇔ タテ（Space） */
export function toggleDir(state: PlayState, puzzle: Puzzle): PlayState {
  const entries = entriesOf(puzzle.grid);
  const next: Dir = state.dir === 'across' ? 'down' : 'across';
  if (!entryAt(entries, state.cursor, next)) return state;
  return { ...settle(state, entries), dir: next };
}

/**
 * 矢印キー。黒マスは飛ばして、その方向の次の白マスへ。
 * 移動した軸に語があれば、向きもその軸にそろえる。
 */
export function moveCursor(state: PlayState, puzzle: Puzzle, dr: number, dc: number): PlayState {
  const entries = entriesOf(puzzle.grid);
  const settled = settle(state, entries);
  const axis: Dir = dr === 0 ? 'across' : 'down';
  // 向きが違う矢印は、まず向きだけ変える（ほかのクロスワードと同じ操作感）
  if (axis !== settled.dir && entryAt(entries, settled.cursor, axis)) {
    return { ...settled, dir: axis };
  }
  let r = rowOf(settled.cursor) + dr;
  let c = colOf(settled.cursor) + dc;
  while (r >= 0 && r < SIZE && c >= 0 && c < SIZE) {
    const i = r * SIZE + c;
    if (!isBlock(puzzle.grid, i)) return fixDir({ ...settled, cursor: i, lastTyped: null }, entries);
    r += dr;
    c += dc;
  }
  return settled;
}

/**
 * 字を今の語に順に入れる。語の終わりを超えたぶんは捨てる（`kya` を最後のマスで打つ → キだけ）。
 * 入れたあとは語の次のマスへ進む（最後のマスならそこに留まる）。
 */
function place(state: PlayState, entries: readonly Entry[], chars: readonly string[]): PlayState {
  if (chars.length === 0) return state;
  const entry = entryAt(entries, state.cursor, state.dir);
  if (!entry) return state;
  const cells = [...state.cells];
  let pos = entry.cells.indexOf(state.cursor);
  let lastTyped = state.lastTyped;
  for (const ch of chars) {
    if (pos >= entry.cells.length) break;
    cells[entry.cells[pos]] = ch;
    lastTyped = entry.cells[pos];
    pos++;
  }
  const cursor = entry.cells[Math.min(pos, entry.cells.length - 1)];
  return { ...state, cells, cursor, lastTyped };
}

/** 今のマスが語の最後のマスか */
function atWordEnd(state: PlayState, entries: readonly Entry[]): boolean {
  const entry = entryAt(entries, state.cursor, state.dir);
  return entry !== undefined && entry.cells[entry.cells.length - 1] === state.cursor;
}

/** 物理キーボードの1打（英字・`-`・`'`） */
export function typeRomaji(state: PlayState, puzzle: Puzzle, key: string): PlayState {
  const entries = entriesOf(puzzle.grid);
  // 仮のンを打ち消してから続きを打つ（母音ならナ行に置き換わる）
  let base = state;
  if (state.tentative) {
    const cells = [...state.cells];
    cells[state.cursor] = '';
    base = { ...state, cells, tentative: false };
  }
  const { state: romaji, out } = romajiToKana(base.romaji, key);
  // 最後のマスで「ン」を確定したあとに子音が残ったときは、もう入れる先が無い
  let next = place({ ...base, romaji }, entries, out);
  const wroteLast = out.length > 0 && state.cursor === next.cursor && atWordEnd(next, entries);
  if (wroteLast && romaji.pending !== '') next = { ...next, romaji: EMPTY_ROMAJI };
  // 語の最後のマスで n のまま止まったら、ン を仮に入れておく
  const tentative = tentativeOf(next.romaji);
  if (tentative && atWordEnd(next, entries) && !(out.length > 0 && wroteLast)) {
    const cells = [...next.cells];
    cells[next.cursor] = tentative;
    return { ...next, cells, tentative: true, lastTyped: next.cursor };
  }
  return next;
}

/** 画面のかなキーボードの1字（カタカナ・ー。小さい字は大きい字に直す） */
export function typeKana(state: PlayState, puzzle: Puzzle, kana: string): PlayState {
  const entries = entriesOf(puzzle.grid);
  const settled = settle(state, entries);
  return place(settled, entries, Array.from(toLargeKana(kana)));
}

const DAKUTEN: Record<string, string> = {
  カ: 'ガ', キ: 'ギ', ク: 'グ', ケ: 'ゲ', コ: 'ゴ',
  サ: 'ザ', シ: 'ジ', ス: 'ズ', セ: 'ゼ', ソ: 'ゾ',
  タ: 'ダ', チ: 'ヂ', ツ: 'ヅ', テ: 'デ', ト: 'ド',
  ハ: 'バ', ヒ: 'ビ', フ: 'ブ', ヘ: 'ベ', ホ: 'ボ',
  ウ: 'ヴ',
};
const HANDAKUTEN: Record<string, string> = { ハ: 'パ', ヒ: 'ピ', フ: 'プ', ヘ: 'ペ', ホ: 'ポ' };

/** 濁点・半濁点を付ける（付いていれば外す。バ に ゜ なら パ） */
export function applyMark(ch: string, mark: '゛' | '゜'): string {
  const table = mark === '゛' ? DAKUTEN : HANDAKUTEN;
  const other = mark === '゛' ? HANDAKUTEN : DAKUTEN;
  for (const [plain, marked] of Object.entries(table)) {
    if (ch === marked) return plain;
  }
  if (table[ch]) return table[ch];
  for (const [plain, marked] of Object.entries(other)) {
    if (ch === marked && table[plain]) return table[plain];
  }
  return ch;
}

/** 「゛」「゜」キー：直前に入れたマス（無ければ今のマス）の字を変える */
export function markLast(state: PlayState, puzzle: Puzzle, mark: '゛' | '゜'): PlayState {
  const target = state.lastTyped ?? state.cursor;
  if (isBlock(puzzle.grid, target) || state.cells[target] === '') return state;
  const cells = [...state.cells];
  cells[target] = applyMark(cells[target], mark);
  return { ...state, cells };
}

/**
 * 1字消す（Backspace・「消す」）。
 * - 未確定のローマ字があれば、それを捨てる（未確定の n で Backspace → 何も入らない）
 * - 今のマスに字があれば消す
 * - 空なら語の1つ前のマスへ戻って消す
 */
export function backspace(state: PlayState, puzzle: Puzzle): PlayState {
  if (state.romaji.pending !== '') {
    const cells = [...state.cells];
    if (state.tentative) cells[state.cursor] = '';
    return { ...state, cells, romaji: EMPTY_ROMAJI, tentative: false };
  }
  const entries = entriesOf(puzzle.grid);
  const cells = [...state.cells];
  if (cells[state.cursor] !== '') {
    cells[state.cursor] = '';
    return { ...state, cells, lastTyped: null };
  }
  const entry = entryAt(entries, state.cursor, state.dir);
  const pos = entry ? entry.cells.indexOf(state.cursor) : -1;
  if (!entry || pos <= 0) return state;
  const prev = entry.cells[pos - 1];
  cells[prev] = '';
  return { ...state, cells, cursor: prev, lastTyped: null };
}

// ---- 判定・ヒント ----

/** 全マスが正解と一致したか */
export function isSolved(puzzle: Puzzle, cells: readonly string[]): boolean {
  for (let i = 0; i < CELLS; i++) {
    if (isBlock(puzzle.grid, i)) continue;
    if (cells[i] !== cellChar(puzzle.grid, i)) return false;
  }
  return true;
}

/** 答え合わせ：入っている字のうち、正解と違うマス（空のマスは含めない。正解は出さない） */
export function wrongCells(puzzle: Puzzle, cells: readonly string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < CELLS; i++) {
    if (isBlock(puzzle.grid, i) || cells[i] === '') continue;
    if (cells[i] !== cellChar(puzzle.grid, i)) out.push(i);
  }
  return out;
}

/**
 * 答え合わせの読み上げ文。「ヨコの3、2文字目が違います」。
 * 違うマスがヨコ・タテの両方に属するので、**ヨコの語で数える**（重ねて読まない）。
 */
export function wrongMessage(puzzle: Puzzle, wrong: readonly number[]): string {
  if (wrong.length === 0) return '入っている字に、違うものはありません。';
  const entries = entriesOf(puzzle.grid);
  const parts = wrong.map((cell) => {
    const entry = entryAt(entries, cell, 'across') ?? (entryAt(entries, cell, 'down') as Entry);
    return `${DIR_LABEL[entry.dir]}の${entry.n}、${entry.cells.indexOf(cell) + 1}文字目`;
  });
  return `${parts.join('・')}が違います。`;
}

/** ヒント「1マスあける」 */
export function revealCell(state: PlayState, puzzle: Puzzle): PlayState {
  if (isBlock(puzzle.grid, state.cursor)) return state;
  const cells = [...state.cells];
  cells[state.cursor] = cellChar(puzzle.grid, state.cursor);
  return { ...state, cells, romaji: EMPTY_ROMAJI, tentative: false };
}

/** ヒント「1語あける」 */
export function revealWord(state: PlayState, puzzle: Puzzle): PlayState {
  const entry = entryAt(entriesOf(puzzle.grid), state.cursor, state.dir);
  if (!entry) return state;
  const cells = [...state.cells];
  for (const i of entry.cells) cells[i] = cellChar(puzzle.grid, i);
  return { ...state, cells, romaji: EMPTY_ROMAJI, tentative: false };
}

// ---- 日替わり ----

function dayNumber(key: DateKey): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** EPOCH から何日目か（EPOCH の日が 0。前は負） */
export function daysSinceEpoch(key: DateKey, epoch: DateKey = CROSSWORD_EPOCH): number {
  return dayNumber(key) - dayNumber(epoch);
}

/**
 * その日の問題の番号。
 * - EPOCH より前（公開前のテスト環境）は 0（1問目）
 * - 問題数を超えた日は null（準備中）。**周回しない**
 */
export function puzzleIndexOf(key: DateKey, count: number, epoch: DateKey = CROSSWORD_EPOCH): number | null {
  const days = daysSinceEpoch(key, epoch);
  if (days < 0) return 0;
  return days < count ? days : null;
}

/** その日の問題（準備中なら null） */
export function puzzleOf(key: DateKey, puzzles: readonly Puzzle[], epoch: DateKey = CROSSWORD_EPOCH): Puzzle | null {
  const index = puzzleIndexOf(key, puzzles.length, epoch);
  return index === null ? null : puzzles[index];
}

/** 過去の問題の一覧に出す日付（今日を含めて `days` 日。EPOCH より前の日は出さない） */
export function recentDates(today: DateKey, days = 8, epoch: DateKey = CROSSWORD_EPOCH): DateKey[] {
  const out: DateKey[] = [];
  let key = today;
  for (let i = 0; i < days; i++) {
    if (i > 0 && daysSinceEpoch(key, epoch) < 0) break;
    out.push(key);
    key = previousDateKey(key);
  }
  return out;
}

/**
 * 連続記録に数える日。**その日の問題をその日に解いたときだけ**（過去の問題は数えない）。
 * 数えないときは undefined（`records` の `clearedOn` に渡さない）。
 */
export function streakDateFor(playDate: DateKey, today: DateKey): DateKey | undefined {
  return playDate === today ? today : undefined;
}

/** `12/19` の形 */
export function shortDate(key: DateKey): string {
  const [, m, d] = key.split('-').map(Number);
  return `${m}/${d}`;
}

/** 「4:12」の形（分:秒） */
export function clockOf(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * 共有文。**答えの文字は入れない**（ネタバレ防止）。
 * 「ミニ・クロスワード 12/19 クリア 4:12（ヒントなし）」＋URL
 */
export function shareText(params: { dateKey: DateKey; timeMs: number; hinted: boolean; url: string }): string {
  return `ミニ・クロスワード ${shortDate(params.dateKey)} クリア ${clockOf(params.timeMs)}（${
    params.hinted ? 'ヒントあり' : 'ヒントなし'
  }）\n${params.url}`;
}
