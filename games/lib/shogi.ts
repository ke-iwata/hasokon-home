/**
 * 将棋（本将棋・CPU 対戦）のロジック
 *
 * 仕様: docs/features/game-shogi.md
 *
 * ## 2 つの盤
 *
 * 1. **画面が使う判定は詰将棋（`lib/tsume-shogi.ts`）のものをそのまま使う。**
 *    `legalMoves` / `illegalReason` / `candidateMoves` / `applyAs` と、反則の説明文 `ILLEGAL_MESSAGE`。
 *    座標（添字 `row * 9 + col`、row 0 が一段目）と手番の名前（`'A'` が先手で上へ進む・`'D'` が後手）も同じ。
 *    詰将棋の `'A'`（攻方）を先手、`'D'`（玉方）を後手として読む。
 * 2. **CPU の探索と perft は、ここに置いた速い盤（`FastPos`）で回す。**
 *    詰将棋の判定は 1 手ごとに盤を写すので、数十万局面を読む探索には遅い。
 *    速い盤は手を指して戻す（make / unmake）形で、同じ規則（行き所の無い駒・二歩・打ち歩詰め・自玉の王手放置）を持つ。
 *    **2 つが同じ手を返すことは `tests/shogi.test.ts` が初期局面と乱数で進めた局面で照らし合わせている。**
 *
 * ## 規則のうち、ここで足したもの
 *
 * - 平手・駒落ち（香・角・飛車・二枚）の初期配置。駒落ちは上手（後手の位置＝CPU）が先に指す
 * - 千日手（同一局面 4 回で引き分け。連続王手の千日手は王手をかけ続けた側の負け）
 * - 持将棋（24 点法。両方の王が敵陣に入り、双方 24 点以上のときだけ引き分けにできる）
 * - 棋譜（▲７六歩 の表示と、KIF 形式の書き出し）
 *
 * 純関数のみ（`FastPos` は探索の中だけで使う可変の作業領域で、外には出さない）。乱数は注入する。
 */

import {
  applyAs,
  baseOf,
  candidateMoves,
  canPromote,
  colOf,
  emptyHand,
  HAND_ORDER,
  ILLEGAL_MESSAGE,
  illegalReason,
  isCheck,
  kingSquare,
  legalMoves,
  PIECE_NAME,
  rowOf,
  sq,
  toLabel,
  type Board,
  type Hand,
  type HandPiece,
  type IllegalReason,
  type Move,
  type Piece,
  type Side,
  type Square,
} from './tsume-shogi';

export {
  applyAs,
  candidateMoves,
  colOf,
  HAND_ORDER,
  illegalReason,
  isCheck,
  kingSquare,
  legalMoves,
  rowOf,
  sq,
  toLabel,
  type Board,
  type Hand,
  type HandPiece,
  type IllegalReason,
  type Move,
  type Piece,
  type Side,
  type Square,
};
export { PIECE_CHAR, PIECE_NAME, sameMove } from './tsume-shogi';

// ---------------------------------------------------------------- 設定

export type Level = 'easy' | 'normal' | 'hard';

export const LEVELS: Record<Level, { label: string }> = {
  easy: { label: 'かんたん' },
  normal: { label: 'ふつう' },
  hard: { label: 'つよい' },
};

export type Handicap = 'hirate' | 'kyo' | 'kaku' | 'hisha' | 'nimai';

/** 駒落ち。`remove` は上手（後手の位置）から外す駒のマス */
export const HANDICAPS: Record<Handicap, { label: string; remove: readonly number[] }> = {
  hirate: { label: '平手', remove: [] },
  kyo: { label: '香落ち', remove: [sq(1, 1)] },
  kaku: { label: '角落ち', remove: [sq(2, 2)] },
  hisha: { label: '飛車落ち', remove: [sq(8, 2)] },
  nimai: { label: '二枚落ち', remove: [sq(2, 2), sq(8, 2)] },
};

export const HANDICAP_ORDER: readonly Handicap[] = ['hirate', 'kyo', 'kaku', 'hisha', 'nimai'];

/** 「つよい」の持ち時間の既定（ms）。速さの切り替えで 1〜4 秒に伸び縮みさせる（画面側の `delayFor`） */
export const HARD_THINK_MS = 2000;

/** 「ふつう」の保険の打ち切り（ms）。3 手読みはふつうこれより十分早く終わる（仕様の「1 手 2 秒以内」） */
export const NORMAL_LIMIT_MS = 1800;

export function opponent(side: Side): Side {
  return side === 'A' ? 'D' : 'A';
}

// ---------------------------------------------------------------- 初期配置

const BACK_RANK: readonly Piece[] = ['L', 'N', 'S', 'G', 'K', 'G', 'S', 'N', 'L'];

/** 平手・駒落ちの初期局面。先手（`'A'`）が下 */
export function initialBoard(handicap: Handicap = 'hirate'): Board {
  const cells: (Square | null)[] = new Array(81).fill(null);
  for (let c = 0; c < 9; c++) {
    cells[c] = { piece: BACK_RANK[c], side: 'D' };
    cells[18 + c] = { piece: 'P', side: 'D' };
    cells[54 + c] = { piece: 'P', side: 'A' };
    cells[72 + c] = { piece: BACK_RANK[c], side: 'A' };
  }
  cells[sq(8, 2)] = { piece: 'R', side: 'D' };
  cells[sq(2, 2)] = { piece: 'B', side: 'D' };
  cells[sq(8, 8)] = { piece: 'B', side: 'A' };
  cells[sq(2, 8)] = { piece: 'R', side: 'A' };
  for (const i of HANDICAPS[handicap].remove) cells[i] = null;
  return { cells, attackerHand: emptyHand(), defenderHand: emptyHand() };
}

/** 最初に指す側。駒落ちは上手（後手の位置）が先に指す */
export function firstTurn(handicap: Handicap): Side {
  return handicap === 'hirate' ? 'A' : 'D';
}

/** 人間が持つ側。**駒落ちでは人間は必ず下手（先手の位置）**で、選んだ先手・後手は使わない */
export function humanSideFor(handicap: Handicap, chosen: Side): Side {
  return handicap === 'hirate' ? chosen : 'A';
}

// ---------------------------------------------------------------- 局面

export function handOf(board: Board, side: Side): Hand {
  return side === 'A' ? board.attackerHand : board.defenderHand;
}

/** 同一局面の判定に使うキー（盤・両者の持ち駒・手番） */
export function positionKey(board: Board, turn: Side): string {
  let s = turn;
  for (const c of board.cells) s += c ? (c.side === 'A' ? c.piece : c.piece.toLowerCase()) + ',' : '.,';
  for (const p of HAND_ORDER) s += board.attackerHand[p];
  s += '/';
  for (const p of HAND_ORDER) s += board.defenderHand[p];
  return s;
}

/** 1 手ぶんの記録。`check` は「この局面で手番側が王手されているか」（＝直前の手が王手だったか） */
export interface Ply {
  board: Board;
  turn: Side;
  move: Move | null;
  /** 盤の外の棋譜に出す字（▲７六歩）。初期局面は空 */
  label: string;
  /** KIF の 1 手（７六歩(77)）。初期局面は空 */
  kif: string;
  key: string;
  check: boolean;
}

export function startPly(board: Board, turn: Side): Ply {
  return { board, turn, move: null, label: '', kif: '', key: positionKey(board, turn), check: isCheck(board, turn) };
}

/** 手を指して次の記録を作る。合法かどうかは見ない（呼ぶ側が `illegalReason` で確かめる） */
export function nextPly(prev: Ply, move: Move): Ply {
  const board = applyAs(prev.board, move, prev.turn);
  const turn = opponent(prev.turn);
  const prevTo = prev.move ? prev.move.to : null;
  const t = moveText(prev.board, move, prev.turn, prevTo);
  return { board, turn, move, label: t.label, kif: t.kif, key: positionKey(board, turn), check: isCheck(board, turn) };
}

// ---------------------------------------------------------------- 終局

export type EndKind = 'mate' | 'sennichite' | 'perpetual-check';

export interface GameEnd {
  kind: EndKind;
  /** 負けた側。千日手（引き分け）は null */
  loser: Side | null;
}

/**
 * 千日手の判定。いまの局面が 4 回目なら、最初に現れてからの手を見る。
 * 片方の手が**すべて王手**なら、その側の負け（連続王手の千日手）。そうでなければ引き分け
 */
export function repetition(history: readonly Ply[]): GameEnd | null {
  const n = history.length - 1;
  const key = history[n].key;
  let count = 0;
  let first = -1;
  for (let i = 0; i <= n; i++) {
    if (history[i].key === key) {
      count++;
      if (first < 0) first = i;
    }
  }
  if (count < 4) return null;
  for (const side of ['A', 'D'] as Side[]) {
    let moves = 0;
    let allChecks = true;
    for (let i = first + 1; i <= n; i++) {
      if (history[i - 1].turn !== side) continue;
      moves++;
      if (!history[i].check) allChecks = false;
    }
    if (moves > 0 && allChecks) return { kind: 'perpetual-check', loser: side };
  }
  return { kind: 'sennichite', loser: null };
}

/** 終局か。詰み（手番側に指せる手が無い）・千日手。投了と持将棋は画面の操作で決まるのでここには無い */
export function gameEnd(history: readonly Ply[]): GameEnd | null {
  const cur = history[history.length - 1];
  if (legalMoves(cur.board, cur.turn).length === 0) return { kind: 'mate', loser: cur.turn };
  return repetition(history);
}

// ---------------------------------------------------------------- 持将棋（24 点法）

/** 大駒（飛・角、成りも含む）5 点、それ以外 1 点。玉は数えない。盤上（敵陣に限らない）と持ち駒の合計 */
export function jishogiPoints(board: Board, side: Side): number {
  let n = 0;
  for (const c of board.cells) {
    if (!c || c.side !== side) continue;
    const b = baseOf(c.piece);
    if (b === 'K') continue;
    n += b === 'R' || b === 'B' ? 5 : 1;
  }
  const h = handOf(board, side);
  for (const p of HAND_ORDER) n += h[p] * (p === 'R' || p === 'B' ? 5 : 1);
  return n;
}

export const JISHOGI_POINTS = 24;

/** 玉が敵陣（相手側の 3 段）に入っているか */
export function kingInEnemyCamp(board: Board, side: Side): boolean {
  const k = kingSquare(board, side);
  if (k < 0) return false;
  const r = rowOf(k);
  return side === 'A' ? r <= 2 : r >= 6;
}

/**
 * 「持将棋（引き分け）にする」ボタンを出せるか。両方の王が敵陣に入っていて、双方 24 点以上のときだけ。
 * 負けそうな局面の逃げ道にしないため、満たさないうちは出さない
 */
export function canClaimJishogi(board: Board): boolean {
  return (
    kingInEnemyCamp(board, 'A') &&
    kingInEnemyCamp(board, 'D') &&
    jishogiPoints(board, 'A') >= JISHOGI_POINTS &&
    jishogiPoints(board, 'D') >= JISHOGI_POINTS
  );
}

// ---------------------------------------------------------------- 反則の説明

/**
 * 反則の説明。詰将棋の `ILLEGAL_MESSAGE` を共通に使い、本将棋で起きる「自玉の王手放置」だけ言い直す
 * （詰将棋では攻方に玉が無いので、この理由はふつう出ない）
 */
export const SHOGI_ILLEGAL_MESSAGE: Record<IllegalReason, string> = {
  ...ILLEGAL_MESSAGE,
  'self-check': '自分の玉が取られる手は指せません（王手を防いでください）。',
};

/** 成るか成らないかを選べる手か（強制で成るときは false） */
export function promotionChoice(board: Board, from: number, to: number, side: Side): 'choose' | 'forced' | 'none' {
  const s = board.cells[from];
  if (!s || !canPromote(s.piece)) return 'none';
  const zone = (i: number) => (side === 'A' ? rowOf(i) <= 2 : rowOf(i) >= 6);
  if (!zone(from) && !zone(to)) return 'none';
  const depth = side === 'A' ? rowOf(to) : 8 - rowOf(to);
  const dead = ((s.piece === 'P' || s.piece === 'L') && depth === 0) || (s.piece === 'N' && depth <= 1);
  return dead ? 'forced' : 'choose';
}

// ---------------------------------------------------------------- 棋譜

/** 1 手の棋譜。`label` は画面用（▲７六歩・△同歩）、`kif` は KIF 形式（７六歩(77)・同　歩(76)） */
export function moveText(board: Board, move: Move, side: Side, prevTo: number | null): { label: string; kif: string } {
  const mark = side === 'A' ? '▲' : '△';
  const same = prevTo === move.to;
  const dest = same ? '同' : toLabel(move.to);
  const name = PIECE_NAME[move.piece];
  if (move.from === null) {
    return { label: `${mark}${dest}${name}打`, kif: `${same ? '同　' : dest}${name}打` };
  }
  const choice = promotionChoice(board, move.from, move.to, side);
  const suffix = move.promote ? '成' : choice === 'choose' ? '不成' : '';
  const origin = `(${9 - colOf(move.from)}${rowOf(move.from) + 1})`;
  return { label: `${mark}${dest}${name}${suffix}`, kif: `${same ? '同　' : dest}${name}${suffix}${origin}` };
}

export type KifEnd = 'resign' | 'mate' | 'sennichite' | 'perpetual-check' | 'jishogi';

const KIF_END_WORD: Record<KifEnd, string> = {
  resign: '投了',
  mate: '詰み',
  sennichite: '千日手',
  'perpetual-check': '反則負け',
  jishogi: '持将棋',
};

/**
 * KIF 形式の棋譜。**駒落ちは「手合割：◯落ち」と上手・下手の名前を付け、上手の初手から書き出す**
 * （他の将棋ソフトに貼ったとき駒落ちとして読まれるように）
 */
export function kifText(opts: {
  handicap: Handicap;
  /** 先手（下手）・後手（上手）の名前 */
  names: Record<Side, string>;
  history: readonly Ply[];
  end?: { kind: KifEnd; loser: Side | null } | null;
}): string {
  const { handicap, names, history, end } = opts;
  const koma = handicap !== 'hirate';
  const sideName: Record<Side, string> = koma ? { A: '下手', D: '上手' } : { A: '先手', D: '後手' };
  const lines = [
    `手合割：${HANDICAPS[handicap].label}`,
    `${sideName.A}：${names.A}`,
    `${sideName.D}：${names.D}`,
    '手数----指手---------消費時間--',
  ];
  let n = 0;
  for (const p of history) {
    if (!p.move) continue;
    n++;
    lines.push(`${String(n).padStart(4)} ${p.kif}`);
  }
  if (end) {
    const last = history[history.length - 1];
    if (end.kind === 'resign' || end.kind === 'perpetual-check' || end.kind === 'jishogi' || end.kind === 'sennichite') {
      lines.push(`${String(n + 1).padStart(4)} ${KIF_END_WORD[end.kind]}`);
    }
    if (end.kind === 'sennichite') lines.push(`まで${n}手で千日手`);
    else if (end.kind === 'jishogi') lines.push(`まで${n}手で持将棋`);
    else if (end.loser) {
      const winner = opponent(end.loser);
      const why = end.kind === 'perpetual-check' ? '（連続王手の千日手）' : end.kind === 'mate' ? '（詰み）' : '';
      lines.push(`まで${n}手で${sideName[winner]}の勝ち${why}`);
    }
    void last;
  }
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------- 記録・計測

export type Outcome = 'win' | 'loss' | 'draw';

export function outcomeFor(loser: Side | null, human: Side): Outcome {
  if (loser === null) return 'draw';
  return loser === human ? 'loss' : 'win';
}

/** 記録の区分。平手は `cpu-${level}`、駒落ちは `cpu-${level}-${handicap}` */
export function recordVariant(level: Level, handicap: Handicap): string {
  return handicap === 'hirate' ? `cpu-${level}` : `cpu-${level}-${handicap}`;
}

/** 計測のイベント名（チェスと同じ命名）。持将棋は `-jishogi` を付けて千日手の引き分けと分ける */
export function endEvent(outcome: Outcome, level: Level, undoUsed: boolean, jishogi = false): string {
  const word = outcome === 'loss' ? 'lose' : outcome;
  return `${word}-${level}${jishogi ? '-jishogi' : ''}${undoUsed ? '-undo' : ''}`;
}

// ================================================================ 速い盤（CPU・perft）

// 駒の番号。先手は正、後手は負
const T_P = 1;
const T_L = 2;
const T_N = 3;
const T_S = 4;
const T_G = 5;
const T_B = 6;
const T_R = 7;
const T_K = 8;

const TYPE_OF: Record<Piece, number> = {
  P: 1,
  L: 2,
  N: 3,
  S: 4,
  G: 5,
  B: 6,
  R: 7,
  K: 8,
  '+P': 9,
  '+L': 10,
  '+N': 11,
  '+S': 12,
  '+B': 13,
  '+R': 14,
};
const PIECE_OF: readonly Piece[] = ['P', 'P', 'L', 'N', 'S', 'G', 'B', 'R', 'K', '+P', '+L', '+N', '+S', '+B', '+R'];
/** 成った先（成れない駒は 0） */
const PROMO_T = [0, 9, 10, 11, 12, 0, 13, 14, 0, 0, 0, 0, 0, 0, 0];
/** 元の駒（持ち駒に戻すとき） */
const BASE_T = [0, 1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 6, 7];

// 8 方向（先手の向き。0 が左前、1 が前、2 が右前 …）。逆向きは 7 - k
const DR = [-1, -1, -1, 0, 0, 1, 1, 1];
const DC = [-1, 0, 1, -1, 1, -1, 0, 1];

/** 隣のマス（盤の外は -1） */
const NB = new Int16Array(81 * 8);
for (let i = 0; i < 81; i++) {
  for (let k = 0; k < 8; k++) {
    const r = Math.floor(i / 9) + DR[k];
    const c = (i % 9) + DC[k];
    NB[i * 8 + k] = r < 0 || r > 8 || c < 0 || c > 8 ? -1 : r * 9 + c;
  }
}

const GOLD_STEP = 0b01011111; // 0,1,2,3,4,6
/** 1 マスずつ動ける向き（自分の向きでのビット） */
const STEP = [0, 0b10, 0, 0, 0b10100111, GOLD_STEP, 0, 0, 0xff, GOLD_STEP, GOLD_STEP, GOLD_STEP, GOLD_STEP, 0b01011010, 0b10100101];
/** 走る向き */
const SLIDE = [0, 0, 0b10, 0, 0, 0, 0b10100101, 0b01011010, 0, 0, 0, 0, 0, 0b10100101, 0b01011010];

/** 駒の価値（評価関数）。仕様：歩 1・香 3・桂 4・銀 5・金 6・角 8・飛 10、成り駒は上乗せ */
const VAL = [0, 100, 300, 400, 500, 600, 800, 1000, 0, 620, 600, 600, 600, 1050, 1250];
/** 持ち駒は盤上より少し高く（打てる自由があるので） */
const HAND_VAL = [0, 110, 330, 440, 550, 660, 880, 1100];

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 局面のハッシュ（置換表のキー）。2 本の 32 ビットで衝突を減らす
const Z_RNG = mulberry(0x5eed5106);
const zrand = () => (Z_RNG() * 0x100000000) | 0;
const ZB1 = Int32Array.from({ length: 81 * 29 }, zrand);
const ZB2 = Int32Array.from({ length: 81 * 29 }, zrand);
const ZH1 = Int32Array.from({ length: 16 * 20 }, zrand);
const ZH2 = Int32Array.from({ length: 16 * 20 }, zrand);
const ZS1 = zrand();
const ZS2 = zrand();

/** 手を 1 つの整数で表す：from（0〜80、打つ手は 80 + 駒の番号）| to << 7 | 成り << 14 */
function mkMove(from: number, to: number, promote: number): number {
  return from | (to << 7) | (promote << 14);
}

/**
 * 探索用の可変の盤。手を指して（make）戻す（unmake）。
 * side は 0 が先手（`'A'`）、1 が後手（`'D'`）
 */
export class FastPos {
  b = new Int8Array(81);
  /** 持ち駒。side * 8 + 駒の番号（1〜7） */
  hand = new Int8Array(16);
  side = 0;
  king = new Int16Array([-1, -1]);
  h1 = 0;
  h2 = 0;
  private caps: number[] = [];

  static from(board: Board, turn: Side): FastPos {
    const p = new FastPos();
    for (let i = 0; i < 81; i++) {
      const c = board.cells[i];
      if (!c) continue;
      const t = TYPE_OF[c.piece];
      p.put(i, c.side === 'A' ? t : -t);
      if (t === T_K) p.king[c.side === 'A' ? 0 : 1] = i;
    }
    for (const hp of HAND_ORDER) {
      const t = TYPE_OF[hp];
      for (let k = 0; k < board.attackerHand[hp]; k++) p.handInc(0, t);
      for (let k = 0; k < board.defenderHand[hp]; k++) p.handInc(1, t);
    }
    p.side = turn === 'A' ? 0 : 1;
    if (p.side === 1) {
      p.h1 ^= ZS1;
      p.h2 ^= ZS2;
    }
    return p;
  }

  toBoard(): Board {
    const cells: (Square | null)[] = new Array(81).fill(null);
    for (let i = 0; i < 81; i++) {
      const v = this.b[i];
      if (v) cells[i] = { piece: PIECE_OF[Math.abs(v)], side: v > 0 ? 'A' : 'D' };
    }
    const a = emptyHand();
    const d = emptyHand();
    for (const hp of HAND_ORDER) {
      a[hp] = this.hand[TYPE_OF[hp]];
      d[hp] = this.hand[8 + TYPE_OF[hp]];
    }
    return { cells, attackerHand: a, defenderHand: d };
  }

  turn(): Side {
    return this.side === 0 ? 'A' : 'D';
  }

  private put(i: number, v: number): void {
    this.b[i] = v;
    const z = i * 29 + v + 14;
    this.h1 ^= ZB1[z];
    this.h2 ^= ZB2[z];
  }

  private remove(i: number): void {
    const v = this.b[i];
    const z = i * 29 + v + 14;
    this.h1 ^= ZB1[z];
    this.h2 ^= ZB2[z];
    this.b[i] = 0;
  }

  private handInc(s: number, t: number): void {
    const k = s * 8 + t;
    const c = this.hand[k];
    this.h1 ^= ZH1[k * 20 + c] ^ ZH1[k * 20 + c + 1];
    this.h2 ^= ZH2[k * 20 + c] ^ ZH2[k * 20 + c + 1];
    this.hand[k] = c + 1;
  }

  private handDec(s: number, t: number): void {
    const k = s * 8 + t;
    const c = this.hand[k];
    this.h1 ^= ZH1[k * 20 + c] ^ ZH1[k * 20 + c - 1];
    this.h2 ^= ZH2[k * 20 + c] ^ ZH2[k * 20 + c - 1];
    this.hand[k] = c - 1;
  }

  make(m: number): void {
    const from = m & 127;
    const to = (m >> 7) & 127;
    const s = this.side;
    const sg = s === 0 ? 1 : -1;
    if (from > 80) {
      const t = from - 80;
      this.handDec(s, t);
      this.put(to, sg * t);
      this.caps.push(0);
    } else {
      const v = this.b[from];
      const t = v * sg;
      const cap = this.b[to];
      if (cap) {
        this.remove(to);
        this.handInc(s, BASE_T[Math.abs(cap)]);
      }
      this.caps.push(cap);
      this.remove(from);
      this.put(to, sg * ((m >> 14) & 1 ? PROMO_T[t] : t));
      if (t === T_K) this.king[s] = to;
    }
    this.side = 1 - s;
    this.h1 ^= ZS1;
    this.h2 ^= ZS2;
  }

  unmake(m: number): void {
    this.side = 1 - this.side;
    this.h1 ^= ZS1;
    this.h2 ^= ZS2;
    const s = this.side;
    const sg = s === 0 ? 1 : -1;
    const from = m & 127;
    const to = (m >> 7) & 127;
    const cap = this.caps.pop() ?? 0;
    if (from > 80) {
      this.remove(to);
      this.handInc(s, from - 80);
      return;
    }
    const t = this.b[to] * sg;
    const orig = (m >> 14) & 1 ? BASE_T[t] : t;
    this.remove(to);
    this.put(from, sg * orig);
    if (cap) {
      this.handDec(s, BASE_T[Math.abs(cap)]);
      this.put(to, cap);
    }
    if (orig === T_K) this.king[s] = from;
  }

  /** `t` に side `by` の駒が利いているか */
  attacked(t: number, by: number): boolean {
    const b = this.b;
    const sg = by === 0 ? 1 : -1;
    for (let k = 0; k < 8; k++) {
      // f から盤の向き k へ 1 歩で t に届く → f は t から逆向き（7 - k）
      const back = 7 - k;
      let f = NB[t * 8 + back];
      if (f < 0) continue;
      const rel = by === 0 ? k : 7 - k;
      const bit = 1 << rel;
      let v = b[f];
      if (v !== 0) {
        if (v * sg > 0) {
          const ty = v * sg;
          if (STEP[ty] & bit || SLIDE[ty] & bit) return true;
        }
        continue;
      }
      f = NB[f * 8 + back];
      while (f >= 0) {
        v = b[f];
        if (v !== 0) {
          if (v * sg > 0 && SLIDE[v * sg] & bit) return true;
          break;
        }
        f = NB[f * 8 + back];
      }
    }
    // 桂：先手の桂は (-2, ±1) へ跳ぶので、t から見て (+2, ∓1) にいる
    const r = Math.floor(t / 9);
    const c = t % 9;
    const nr = by === 0 ? r + 2 : r - 2;
    if (nr >= 0 && nr <= 8) {
      if (c > 0 && b[nr * 9 + c - 1] === sg * T_N) return true;
      if (c < 8 && b[nr * 9 + c + 1] === sg * T_N) return true;
    }
    return false;
  }

  inCheck(s: number = this.side): boolean {
    const k = this.king[s];
    return k >= 0 && this.attacked(k, 1 - s);
  }

  /**
   * 指し手の候補（自玉の王手放置・打ち歩詰めは除いていない）。
   * `prune` のときは探索で意味の無い手（歩・角・飛の不成）を除き、`capturesOnly` は取る手だけ
   */
  gen(out: number[], prune = false, capturesOnly = false): number[] {
    const b = this.b;
    const s = this.side;
    const sg = s === 0 ? 1 : -1;
    for (let from = 0; from < 81; from++) {
      const v = b[from];
      if (v === 0 || v * sg < 0) continue;
      const t = v * sg;
      if (t === T_N) {
        const r = Math.floor(from / 9);
        const c = from % 9;
        const nr = s === 0 ? r - 2 : r + 2;
        if (nr < 0 || nr > 8) continue;
        if (c > 0 && b[nr * 9 + c - 1] * sg <= 0) this.add(out, from, nr * 9 + c - 1, t, s, sg, prune, capturesOnly);
        if (c < 8 && b[nr * 9 + c + 1] * sg <= 0) this.add(out, from, nr * 9 + c + 1, t, s, sg, prune, capturesOnly);
        continue;
      }
      const step = STEP[t];
      const slide = SLIDE[t];
      for (let rel = 0; rel < 8; rel++) {
        const bit = 1 << rel;
        if (!(step & bit) && !(slide & bit)) continue;
        const dir = s === 0 ? rel : 7 - rel;
        let to = NB[from * 8 + dir];
        while (to >= 0) {
          const w = b[to];
          if (w * sg > 0) break;
          this.add(out, from, to, t, s, sg, prune, capturesOnly);
          if (w !== 0 || !(slide & bit)) break;
          to = NB[to * 8 + dir];
        }
      }
    }
    if (capturesOnly) return out;
    // 打つ手
    const base = s * 8;
    let pawnCols = 0;
    if (this.hand[base + T_P] > 0) {
      for (let i = 0; i < 81; i++) if (b[i] === sg * T_P) pawnCols |= 1 << i % 9;
    }
    for (let t = T_R; t >= T_P; t--) {
      if (this.hand[base + t] <= 0) continue;
      for (let to = 0; to < 81; to++) {
        if (b[to] !== 0) continue;
        if (t <= T_N) {
          const r = Math.floor(to / 9);
          const depth = s === 0 ? r : 8 - r;
          if (depth === 0 || (t === T_N && depth === 1)) continue;
          if (t === T_P && pawnCols & (1 << to % 9)) continue;
        }
        out.push(mkMove(80 + t, to, 0));
      }
    }
    return out;
  }

  private add(out: number[], from: number, to: number, t: number, s: number, sg: number, prune: boolean, capturesOnly: boolean): void {
    void sg;
    if (capturesOnly && this.b[to] === 0) {
      // 取らない手でも、成って大きく得をする手（歩・角・飛の成り）は静止探索に入れない（打ち切りを単純にする）
      return;
    }
    const pr = PROMO_T[t];
    if (pr) {
      const rf = Math.floor(from / 9);
      const rt = Math.floor(to / 9);
      const zone = s === 0 ? rf <= 2 || rt <= 2 : rf >= 6 || rt >= 6;
      if (zone) {
        out.push(mkMove(from, to, 1));
        const depth = s === 0 ? rt : 8 - rt;
        const dead = ((t === T_P || t === T_L) && depth === 0) || (t === T_N && depth <= 1);
        if (dead) return;
        if (prune && (t === T_P || t === T_B || t === T_R)) return;
        out.push(mkMove(from, to, 0));
        return;
      }
    }
    out.push(mkMove(from, to, 0));
  }

  /** 指した直後（手番が相手に移った状態）に、指した側の玉が取られないか */
  private leftSafe(): boolean {
    const mover = 1 - this.side;
    const k = this.king[mover];
    return k < 0 || !this.attacked(k, this.side);
  }

  /** 手番側に合法手が 1 つでもあるか（打ち歩詰めの検査はしない。受けの歩打ちが相手を詰ますことは無い） */
  hasLegal(): boolean {
    const ms = this.gen([]);
    for (const m of ms) {
      this.make(m);
      const ok = this.leftSafe();
      this.unmake(m);
      if (ok) return true;
    }
    return false;
  }

  /** 歩を打って王手になる手なら、打ち歩詰めか */
  private isUchifuzume(m: number): boolean {
    const from = m & 127;
    if (from !== 80 + T_P) return false;
    const to = (m >> 7) & 127;
    const s = this.side;
    const ahead = s === 0 ? to - 9 : to + 9;
    if (ahead !== this.king[1 - s]) return false;
    this.make(m);
    const mated = !this.hasLegal();
    this.unmake(m);
    return mated;
  }

  /** 手を指してみて合法なら指したまま true。違法なら戻して false */
  tryMake(m: number): boolean {
    if ((m & 127) === 80 + T_P && this.isUchifuzume(m)) return false;
    this.make(m);
    if (this.leftSafe()) return true;
    this.unmake(m);
    return false;
  }

  legal(prune = false): number[] {
    const out: number[] = [];
    for (const m of this.gen([], prune)) {
      if (this.tryMake(m)) {
        this.unmake(m);
        out.push(m);
      }
    }
    return out;
  }

  toMove(m: number): Move {
    const from = m & 127;
    const to = (m >> 7) & 127;
    if (from > 80) return { from: null, to, piece: PIECE_OF[from - 80], promote: false };
    return { from, to, piece: PIECE_OF[Math.abs(this.b[from])], promote: ((m >> 14) & 1) === 1 };
  }

  fromMove(mv: Move): number {
    if (mv.from === null) return mkMove(80 + TYPE_OF[mv.piece], mv.to, 0);
    return mkMove(mv.from, mv.to, mv.promote ? 1 : 0);
  }

  /** 評価（手番側から見た点。正が手番側の得） */
  evaluate(): number {
    const b = this.b;
    let sc = 0;
    for (let i = 0; i < 81; i++) {
      const v = b[i];
      if (v === 0) continue;
      const t = v > 0 ? v : -v;
      let x = VAL[t];
      // 前に出た歩・銀・桂に少しだけ点（駒を前へ進める動機）
      if (t === T_P || t === T_S || t === T_N) {
        const r = Math.floor(i / 9);
        x += (v > 0 ? 6 - r : r - 2) * 4;
      }
      // 走り駒の働き（動ける先の数）
      if (SLIDE[t]) x += this.mobility(i, t, v > 0 ? 0 : 1) * 3;
      sc += v > 0 ? x : -x;
    }
    for (let t = 1; t <= 7; t++) sc += (this.hand[t] - this.hand[8 + t]) * HAND_VAL[t];
    sc += this.kingSafety(0) - this.kingSafety(1);
    return this.side === 0 ? sc : -sc;
  }

  private mobility(from: number, t: number, s: number): number {
    const slide = SLIDE[t];
    let n = 0;
    for (let rel = 0; rel < 8; rel++) {
      if (!(slide & (1 << rel))) continue;
      const dir = s === 0 ? rel : 7 - rel;
      let to = NB[from * 8 + dir];
      while (to >= 0) {
        n++;
        if (this.b[to] !== 0) break;
        to = NB[to * 8 + dir];
      }
    }
    return n;
  }

  /** 王の周りの守り駒（金・銀・成駒）と、近くに来た相手の駒 */
  private kingSafety(s: number): number {
    const k = this.king[s];
    if (k < 0) return 0;
    const sg = s === 0 ? 1 : -1;
    const kr = Math.floor(k / 9);
    const kc = k % 9;
    let guards = 0;
    let enemies = 0;
    for (let r = Math.max(0, kr - 2); r <= Math.min(8, kr + 2); r++) {
      for (let c = Math.max(0, kc - 2); c <= Math.min(8, kc + 2); c++) {
        const v = this.b[r * 9 + c];
        if (v === 0) continue;
        const near = Math.abs(r - kr) <= 1 && Math.abs(c - kc) <= 1;
        if (v * sg > 0) {
          const t = v * sg;
          if (near && (t === T_G || t === T_S || (t >= 9 && t <= 12))) guards++;
        } else enemies++;
      }
    }
    // 自陣にいる王に少し点（王を無駄に上がらせない）
    const home = s === 0 ? kr >= 6 : kr <= 2;
    return Math.min(guards, 4) * 40 - enemies * 25 + (home ? 30 : 0);
  }
}

// ---------------------------------------------------------------- perft

/** 指定の深さまでの局面の数（合法手の数の検算） */
export function perft(board: Board, turn: Side, depth: number): number {
  const pos = FastPos.from(board, turn);
  const rec = (d: number): number => {
    if (d === 0) return 1;
    const ms = pos.gen([]);
    let n = 0;
    for (const m of ms) {
      if (!pos.tryMake(m)) continue;
      n += d === 1 ? 1 : rec(d - 1);
      pos.unmake(m);
    }
    return n;
  };
  return rec(depth);
}

/** 速い盤の合法手（詰将棋の `legalMoves` と照らし合わせるテスト用） */
export function fastLegalMoves(board: Board, turn: Side): Move[] {
  const pos = FastPos.from(board, turn);
  return pos.legal().map((m) => pos.toMove(m));
}

// ---------------------------------------------------------------- CPU

const MATE = 100000;
const INF = 1 << 30;

const TT_BITS = 19;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const EXACT = 1;
const LOWER = 2;
const UPPER = 3;

class Table {
  key = new Int32Array(TT_SIZE);
  move = new Int32Array(TT_SIZE);
  score = new Int32Array(TT_SIZE);
  depth = new Int8Array(TT_SIZE);
  flag = new Int8Array(TT_SIZE);
}

let sharedTable: Table | null = null;

interface Ctx {
  pos: FastPos;
  deadline: number;
  nodes: number;
  aborted: boolean;
  tt: Table | null;
  now: () => number;
}

function captureScore(pos: FastPos, m: number): number {
  const to = (m >> 7) & 127;
  const from = m & 127;
  const cap = pos.b[to];
  let s = 0;
  if (cap) s += VAL[Math.abs(cap)] * 10 - (from > 80 ? 0 : VAL[Math.abs(pos.b[from])] / 10);
  if ((m >> 14) & 1) s += 300;
  return s;
}

function order(pos: FastPos, ms: number[], first: number): number[] {
  const scored = ms.map((m) => ({ m, s: m === first ? 1e9 : captureScore(pos, m) }));
  scored.sort((a, b) => b.s - a.s);
  return scored.map((x) => x.m);
}

function tick(ctx: Ctx): boolean {
  if ((++ctx.nodes & 1023) === 0 && ctx.now() > ctx.deadline) ctx.aborted = true;
  return ctx.aborted;
}

function qsearch(ctx: Ctx, alpha: number, beta: number, ply: number, qd: number): number {
  if (tick(ctx)) return 0;
  const pos = ctx.pos;
  if (qd < 2 && pos.inCheck()) {
    // 王手を受けている：逃げ方をすべて読む（読みの末端で詰みを見落とさない）
    let best = -INF;
    let any = false;
    for (const m of order(pos, pos.gen([], true), 0)) {
      if (!pos.tryMake(m)) continue;
      any = true;
      const sc = -qsearch(ctx, -beta, -alpha, ply + 1, qd + 1);
      pos.unmake(m);
      if (ctx.aborted) return 0;
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    return any ? best : -MATE + ply;
  }
  const stand = pos.evaluate();
  if (stand >= beta || qd >= 8) return stand;
  if (stand > alpha) alpha = stand;
  let best = stand;
  for (const m of order(pos, pos.gen([], true, true), 0)) {
    if (!pos.tryMake(m)) continue;
    const sc = -qsearch(ctx, -beta, -alpha, ply + 1, qd + 1);
    pos.unmake(m);
    if (ctx.aborted) return 0;
    if (sc > best) best = sc;
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) break;
  }
  return best;
}

function negamax(ctx: Ctx, depth: number, alpha: number, beta: number, ply: number): number {
  if (depth <= 0) return qsearch(ctx, alpha, beta, ply, 0);
  if (tick(ctx)) return 0;
  const pos = ctx.pos;
  const tt = ctx.tt;
  const slot = pos.h1 & TT_MASK;
  let ttMove = 0;
  if (tt && tt.key[slot] === pos.h2 && tt.flag[slot] !== 0) {
    ttMove = tt.move[slot];
    if (tt.depth[slot] >= depth) {
      const s = tt.score[slot];
      const f = tt.flag[slot];
      if (f === EXACT || (f === LOWER && s >= beta) || (f === UPPER && s <= alpha)) return s;
    }
  }
  const alpha0 = alpha;
  let best = -INF;
  let bestMove = 0;
  let any = false;
  for (const m of order(pos, pos.gen([], true), ttMove)) {
    if (!pos.tryMake(m)) continue;
    any = true;
    const sc = -negamax(ctx, depth - 1, -beta, -alpha, ply + 1);
    pos.unmake(m);
    if (ctx.aborted) return 0;
    if (sc > best) {
      best = sc;
      bestMove = m;
    }
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) break;
  }
  if (!any) return -MATE + ply;
  if (tt) {
    tt.key[slot] = pos.h2;
    tt.move[slot] = bestMove;
    tt.score[slot] = best;
    tt.depth[slot] = depth;
    tt.flag[slot] = best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT;
  }
  return best;
}

/** 1 手で詰ます手（無ければ 0） */
function findMateInOne(pos: FastPos, moves: number[]): number {
  for (const m of moves) {
    pos.make(m);
    const mate = pos.inCheck() && !pos.hasLegal();
    pos.unmake(m);
    if (mate) return m;
  }
  return 0;
}

/** CPU の初手の候補（単調さを避けるため、最初の 1 手だけ 4 通りから選ぶ。定跡は持たない） */
const OPENING: Record<Side, readonly [number, number][]> = {
  A: [
    [sq(7, 7), sq(7, 6)],
    [sq(2, 7), sq(2, 6)],
    [sq(5, 7), sq(5, 6)],
    [sq(7, 9), sq(6, 8)],
  ],
  D: [
    [sq(3, 3), sq(3, 4)],
    [sq(8, 3), sq(8, 4)],
    [sq(5, 3), sq(5, 4)],
    [sq(3, 1), sq(4, 2)],
  ],
};

export interface CpuRequest {
  board: Board;
  turn: Side;
  level: Level;
  /** 乱数の種（かんたんのランダム・初手の選択） */
  seed: number;
  /** 「つよい」の持ち時間（ms）。省略すると `HARD_THINK_MS` */
  thinkMs?: number;
  /** CPU のこの対局での初手か（平手のときだけ初手を 4 通りから選ぶ） */
  opening?: boolean;
  /** すでに 3 回現れた局面のキー（ここへ進むと千日手。CPU は避ける） */
  repeatKeys?: readonly string[];
  /** 時計（テスト用に差し替えられる） */
  now?: () => number;
}

export interface CpuResult {
  move: Move | null;
  /** 読んだ深さ（テストと調整用） */
  depth: number;
  nodes: number;
}

/** CPU の手を選ぶ（純関数。Web Worker から呼ぶ） */
export function chooseMove(req: CpuRequest): CpuResult {
  const now = req.now ?? (() => Date.now());
  const start = now();
  const rng = mulberry(req.seed);
  const pos = FastPos.from(req.board, req.turn);
  const legal = pos.legal();
  if (legal.length === 0) return { move: null, depth: 0, nodes: 0 };
  const done = (m: number, depth: number, nodes: number): CpuResult => ({ move: pos.toMove(m), depth, nodes });

  const mate1 = findMateInOne(pos, legal);
  if (mate1) return done(mate1, 1, legal.length);

  if (req.opening) {
    const cands = OPENING[req.turn]
      .map(([f, t]) => legal.find((m) => (m & 127) === f && ((m >> 7) & 127) === t && !((m >> 14) & 1)))
      .filter((m): m is number => m !== undefined);
    if (cands.length > 0) return done(cands[Math.floor(rng() * cands.length)], 0, 0);
  }

  // 千日手になる手は、ほかに手があれば避ける（連続王手なら負け、そうでなくても引き分けに逃げない）
  const repeat = new Set(req.repeatKeys ?? []);
  const leadsToRepeat = (m: number) => {
    if (repeat.size === 0) return false;
    pos.make(m);
    const key = positionKey(pos.toBoard(), pos.turn());
    pos.unmake(m);
    return repeat.has(key);
  };
  let roots = legal.filter((m) => !leadsToRepeat(m));
  if (roots.length === 0) roots = legal;

  if (req.level === 'easy') {
    if (rng() < 0.3) return done(roots[Math.floor(rng() * roots.length)], 0, 0);
    let best = -INF;
    let pick = roots[0];
    for (const m of roots) {
      pos.make(m);
      const sc = -pos.evaluate() + rng() * 20;
      pos.unmake(m);
      if (sc > best) {
        best = sc;
        pick = m;
      }
    }
    return done(pick, 1, roots.length);
  }

  const hard = req.level === 'hard';
  const limit = hard ? (req.thinkMs ?? HARD_THINK_MS) : NORMAL_LIMIT_MS;
  // 締め切りは少し手前に置く（最後の 1 ノードの戻りと、Worker の受け渡しのぶん）
  const ctx: Ctx = {
    pos,
    deadline: start + limit * 0.9,
    nodes: 0,
    aborted: false,
    tt: hard ? (sharedTable ??= new Table()) : null,
    now,
  };
  if (ctx.tt) ctx.tt.flag.fill(0);
  const maxDepth = hard ? 12 : 3;
  let bestMove = order(pos, roots, 0)[0];
  let reached = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    let alpha = -INF;
    let iterBest = 0;
    for (const m of order(pos, roots, bestMove)) {
      pos.make(m);
      const sc = -negamax(ctx, depth - 1, -INF, -alpha, 1);
      pos.unmake(m);
      if (ctx.aborted) break;
      if (sc > alpha) {
        alpha = sc;
        iterBest = m;
      }
    }
    // 打ち切られた深さでも、読み終えた手の中で前の深さの最善より良いものが見つかっていれば使う
    if (iterBest) bestMove = iterBest;
    if (ctx.aborted) break;
    reached = depth;
    // 詰みを読み切ったら、それ以上は読まない
    if (alpha >= MATE - 100) break;
    if (hard && now() - start > limit * 0.45) break; // 次の深さは今の数倍かかるので、半分を過ぎたら止める
  }
  return done(bestMove, reached, ctx.nodes);
}
