/**
 * マッチ棒パズル（1本動かして式を正しく）のロジック。
 *
 * 仕様: docs/features/game-matchbou-puzzle.md
 *
 * ## 決まり（仕様書の「数字と記号」「答えが1つの数え方」）
 *
 * - 数字は 7 本の位置（7セグメント）。形は `DIGIT_MASKS` で固定し、ローカルな揺れを出さない
 * - 記号の枠は `+`（横＋縦）か `−`（横だけ）としてしか読まない。縦だけ（`|`）は `1` と読まない
 * - `=` は動かせない。**枠（スロット）は問題ごとに固定**で、空の数字の枠は無効
 * - 数字の頭に 0 は付けない（`07` は無効）。`−` を負の符号として読まない
 * - **答えは、できあがる正しい式で数える。** 操作は始めと終わりの配置の差で数える
 *   （取りのぞかれた位置の集合 R・新しく入った位置の集合 A）
 *
 * ## このファイルは DOM に依存しない（純関数）
 *
 * 生成器 `scripts/gen-matchbou.mjs` も Node からこのファイルを直接読み込むので、
 * **ほかのファイルを import しない**（Node の型の取り除きは `@/` の別名を解決できない）。
 */

// ---------------------------------------------------------------------------
// 7セグメントと記号
// ---------------------------------------------------------------------------

/** 数字の枠の 7 か所。添字がビットの位置 */
export const SEGMENTS = ['top', 'upperRight', 'lowerRight', 'bottom', 'lowerLeft', 'upperLeft', 'middle'] as const;
export type Segment = (typeof SEGMENTS)[number];

/** 読み上げ・aria-label 用の位置の名前 */
export const SEGMENT_LABEL: readonly string[] = ['上', '右上', '右下', '下', '左下', '左上', '中'];

/**
 * 0〜9 の形（ビット 0=上 1=右上 2=右下 3=下 4=左下 5=左上 6=中）。
 * `1`＝右上・右下、`4`＝左上・中・右上・右下、`6` は上あり、`7`＝上・右上・右下、`9` は下あり。
 */
export const DIGIT_MASKS: readonly number[] = [
  0b0111111, // 0
  0b0000110, // 1
  0b1011011, // 2
  0b1001111, // 3
  0b1100110, // 4
  0b1101101, // 5
  0b1111101, // 6
  0b0000111, // 7
  0b1111111, // 8
  0b1101111, // 9
];

/** 記号の枠の 2 か所（ビット 0=横 1=縦） */
export const OP_SEGMENT_LABEL: readonly string[] = ['横', '縦'];

export type Op = '+' | '-';

/** 記号の形。`+`＝横＋縦、`−`＝横だけ */
export const OP_MASKS: Readonly<Record<Op, number>> = { '+': 0b11, '-': 0b01 };

/** `=` の本数（動かせない） */
export const EQUALS_STICKS = 2;

/** マスク → 数字（読めない形は -1） */
const DIGIT_OF: number[] = Array.from({ length: 128 }, () => -1);
DIGIT_MASKS.forEach((m, d) => {
  DIGIT_OF[m] = d;
});

/** 立っているビットの数 */
export function popcount(n: number): number {
  let c = 0;
  let x = n;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

/** 数字の本数（0〜9 → 6・2・5・5・4・5・6・3・7・6） */
export function digitSticks(d: number): number {
  return popcount(DIGIT_MASKS[d]);
}

/** 記号の本数（`+`=2・`−`=1） */
export function opSticks(op: Op): number {
  return popcount(OP_MASKS[op]);
}

/** マスクを数字として読む（読めなければ -1） */
export function digitOf(mask: number): number {
  return DIGIT_OF[mask & 0x7f] ?? -1;
}

/** マスクを記号として読む（読めなければ null。縦だけ・空は読まない） */
export function opOf(mask: number): Op | null {
  if (mask === OP_MASKS['+']) return '+';
  if (mask === OP_MASKS['-']) return '-';
  return null;
}

// ---------------------------------------------------------------------------
// 式の枠（レイアウト）と配置
// ---------------------------------------------------------------------------

/** 式 `a ○ b = c` の各項の桁数（1 か 2） */
export interface Layout {
  a: number;
  b: number;
  c: number;
}

export type SlotKind = 'digit' | 'op';

/**
 * 配置。枠ごとのマスクを左から並べる：`a` の各桁、記号、`b` の各桁、`c` の各桁。
 * `=` は動かせないので配置に持たない（`b` と `c` のあいだに描くだけ）。
 */
export type Config = readonly number[];

export function layoutKey(l: Layout): string {
  return `${l.a}${l.b}${l.c}`;
}

/** 枠の種類を左から */
export function slotKinds(l: Layout): SlotKind[] {
  return [
    ...Array<SlotKind>(l.a).fill('digit'),
    'op',
    ...Array<SlotKind>(l.b).fill('digit'),
    ...Array<SlotKind>(l.c).fill('digit'),
  ];
}

/** 記号の枠の添字 */
export function opSlot(l: Layout): number {
  return l.a;
}

/** `=` の直前の枠の添字（`b` の最後の桁） */
export function equalsAfter(l: Layout): number {
  return l.a + l.b;
}

/** 枠が持つ位置の数（数字 7・記号 2） */
export function positionsOf(kind: SlotKind): number {
  return kind === 'digit' ? 7 : 2;
}

/** 棒の位置 */
export interface Pos {
  slot: number;
  seg: number;
}

export function samePos(p: Pos, q: Pos): boolean {
  return p.slot === q.slot && p.seg === q.seg;
}

export function hasStick(config: Config, p: Pos): boolean {
  return ((config[p.slot] >> p.seg) & 1) === 1;
}

/** 配置の棒の本数（`=` を除く） */
export function stickCount(config: Config): number {
  return config.reduce((s, m) => s + popcount(m), 0);
}

/** 枠の中の全位置（棒の有無を問わない） */
export function allPositions(l: Layout): Pos[] {
  return slotKinds(l).flatMap((kind, slot) =>
    Array.from({ length: positionsOf(kind) }, (_, seg) => ({ slot, seg })),
  );
}

function digitsOf(n: number, width: number): number[] {
  const s = String(n);
  if (s.length !== width) throw new Error(`${n} は ${width} 桁ではない`);
  return [...s].map(Number);
}

/** 数から配置を作る（桁数が枠と合わなければ投げる） */
export function configOf(l: Layout, a: number, op: Op, b: number, c: number): number[] {
  return [
    ...digitsOf(a, l.a).map((d) => DIGIT_MASKS[d]),
    OP_MASKS[op],
    ...digitsOf(b, l.b).map((d) => DIGIT_MASKS[d]),
    ...digitsOf(c, l.c).map((d) => DIGIT_MASKS[d]),
  ];
}

/**
 * 式の文字列（`'5+7=2'`・`'12-3=9'`。`−` も受ける）を枠と配置にする。
 * 読めない文字列（`=` が無い・記号が無い・3桁以上・頭の 0）は null。
 */
export function parseEquation(text: string): { layout: Layout; config: number[] } | null {
  const m = /^(\d{1,2})([+\-−])(\d{1,2})=(\d{1,2})$/.exec(text.trim());
  if (!m) return null;
  const [, sa, so, sb, sc] = m;
  if ([sa, sb, sc].some((s) => s.length > 1 && s[0] === '0')) return null;
  const layout = { a: sa.length, b: sb.length, c: sc.length };
  const op: Op = so === '+' ? '+' : '-';
  return { layout, config: configOf(layout, Number(sa), op, Number(sb), Number(sc)) };
}

/** 読めた式 */
export interface Reading {
  a: number;
  op: Op;
  b: number;
  c: number;
  /** 式として正しいか */
  correct: boolean;
}

/** 読めない理由 */
export type Unreadable = 'digit' | 'op' | 'leading-zero';

export type ReadResult = ({ ok: true } & Reading) | { ok: false; reason: Unreadable };

function readNumber(config: Config, from: number, width: number): number | Unreadable {
  let n = 0;
  for (let i = 0; i < width; i++) {
    const d = digitOf(config[from + i]);
    if (d < 0) return 'digit';
    if (i === 0 && width > 1 && d === 0) return 'leading-zero';
    n = n * 10 + d;
  }
  return n;
}

/** 配置を式として読む */
export function readConfig(l: Layout, config: Config): ReadResult {
  const a = readNumber(config, 0, l.a);
  const b = readNumber(config, l.a + 1, l.b);
  const c = readNumber(config, l.a + 1 + l.b, l.c);
  // 数字として無効を先に（頭の 0 よりも「形が読めない」を優先して伝える）
  for (const v of [a, b, c]) if (v === 'digit') return { ok: false, reason: 'digit' };
  const op = opOf(config[l.a]);
  if (op === null) return { ok: false, reason: 'op' };
  for (const v of [a, b, c]) if (v === 'leading-zero') return { ok: false, reason: 'leading-zero' };
  const na = a as number;
  const nb = b as number;
  const nc = c as number;
  const correct = op === '+' ? na + nb === nc : na - nb === nc;
  return { ok: true, a: na, op, b: nb, c: nc, correct };
}

/** 画面に出す記号（`-` は全角のマイナスに） */
export function opLabel(op: Op): string {
  return op === '+' ? '+' : '−';
}

/** 読めた式を画面の文字列にする（`9 − 7 = 2`） */
export function formatReading(r: Reading, spaced = true): string {
  const s = spaced ? ' ' : '';
  return `${r.a}${s}${opLabel(r.op)}${s}${r.b}${s}=${s}${r.c}`;
}

/** 配置をデータの文字列にする（`9-7=2`）。読めなければ null */
export function equationText(l: Layout, config: Config): string | null {
  const r = readConfig(l, config);
  return r.ok ? `${r.a}${r.op}${r.b}=${r.c}` : null;
}

/** 読めないときの文言 */
export const UNREADABLE_TEXT: Readonly<Record<Unreadable, string>> = {
  digit: '数字として読めない形です',
  op: '記号（＋か−）として読めない形です',
  'leading-zero': '数字の頭に 0 は付けられません',
};

// ---------------------------------------------------------------------------
// 操作と差
// ---------------------------------------------------------------------------

/** 問題の種類 */
export type Mode = 'move1' | 'move2' | 'remove' | 'add';

/** 種類ごとの差の決まり（R＝取りのぞかれた位置の数・A＝新しく入った位置の数） */
export const MODE_RULE: Readonly<Record<Mode, { removed: number; added: number }>> = {
  move1: { removed: 1, added: 1 },
  move2: { removed: 2, added: 2 },
  remove: { removed: 1, added: 0 },
  add: { removed: 0, added: 1 },
};

/** ルール欄と印刷物に入れる安全の一文（仕様書の「安全の一文」） */
export const SAFETY_NOTE = '紙の上で遊ぶときは、つまようじや綿棒を使いましょう（本物のマッチは使わないでください）。';

/** 上に出す問いの文言 */
export const MODE_PROMPT: Readonly<Record<Mode, string>> = {
  move1: '1本うごかして、正しい式にしよう',
  move2: '2本うごかして、正しい式にしよう',
  remove: '1本とって、正しい式にしよう',
  add: '1本たして、正しい式にしよう',
};

/** 短い名前（印刷・記録） */
export const MODE_SHORT: Readonly<Record<Mode, string>> = {
  move1: '1本動かす',
  move2: '2本動かす',
  remove: '1本取る',
  add: '1本足す',
};

/** 棒置き場を出す種類か（取る・足す） */
export function usesBin(mode: Mode): boolean {
  return mode === 'remove' || mode === 'add';
}

/** 始めの棒置き場の本数（足す＝1本） */
export function initialBin(mode: Mode): number {
  return mode === 'add' ? 1 : 0;
}

/** 始めと終わりの配置の差 */
export interface Diff {
  removed: Pos[];
  added: Pos[];
}

export function diffConfig(from: Config, to: Config): Diff {
  const removed: Pos[] = [];
  const added: Pos[] = [];
  for (let slot = 0; slot < from.length; slot++) {
    const r = from[slot] & ~to[slot];
    const a = to[slot] & ~from[slot];
    for (let seg = 0; seg < 7; seg++) {
      if ((r >> seg) & 1) removed.push({ slot, seg });
      if ((a >> seg) & 1) added.push({ slot, seg });
    }
  }
  return { removed, added };
}

/** 差の本数だけを数える（総当たり用に速く） */
export function diffCounts(from: Config, to: Config): { removed: number; added: number } {
  let removed = 0;
  let added = 0;
  for (let slot = 0; slot < from.length; slot++) {
    removed += popcount(from[slot] & ~to[slot]);
    added += popcount(to[slot] & ~from[slot]);
  }
  return { removed, added };
}

// ---------------------------------------------------------------------------
// 総当たり（答えの数え方）
// ---------------------------------------------------------------------------

function rangeOf(width: number): [number, number] {
  return width === 1 ? [0, 9] : [10, 99];
}

const trueCache = new Map<string, number[][]>();

/**
 * 枠に収まる**正しい式**をすべて返す（`a + b = c` と `a − b = c`。c は 0 以上）。
 *
 * 「1本動かして行ける正しい式」を手の総当たりで探す代わりに、正しい式を全部並べて
 * 差の本数を見る。どちらも「できあがる正しい式」を数えるので答えは同じで、
 * 2本動かす（手の組み合わせが数万通り）でも速い。
 */
export function trueEquations(l: Layout): number[][] {
  const key = layoutKey(l);
  const hit = trueCache.get(key);
  if (hit) return hit;
  const [aMin, aMax] = rangeOf(l.a);
  const [bMin, bMax] = rangeOf(l.b);
  const [cMin, cMax] = rangeOf(l.c);
  const out: number[][] = [];
  for (let a = aMin; a <= aMax; a++) {
    for (let b = bMin; b <= bMax; b++) {
      for (const op of ['+', '-'] as const) {
        const c = op === '+' ? a + b : a - b;
        if (c < cMin || c > cMax) continue;
        out.push(configOf(l, a, op, b, c));
      }
    }
  }
  trueCache.set(key, out);
  return out;
}

/**
 * 配置から、種類の決まり（差の本数がちょうど決まりどおり）で行ける**正しい式**をすべて返す。
 * 同じ正しい式に2通りの動かし方で行けても、1つと数える。
 */
export function solutions(l: Layout, config: Config, mode: Mode): number[][] {
  const rule = MODE_RULE[mode];
  return trueEquations(l).filter((t) => {
    const d = diffCounts(config, t);
    return d.removed === rule.removed && d.added === rule.added;
  });
}

/** 総当たりの答えを式の文字列で返す（テスト・生成器用） */
export function solutionTexts(text: string, mode: Mode): string[] {
  const p = parseEquation(text);
  if (!p) throw new Error(`式として読めない: ${text}`);
  return solutions(p.layout, p.config, mode).map((c) => equationText(p.layout, c) as string);
}

/**
 * 出題してよいか。読める・正しくない・答えがちょうど1つ。
 * 2本動かす問題は、1本動かすだけで正しい式に行けるものを出さない。
 */
export function isValidPuzzle(text: string, mode: Mode): boolean {
  const p = parseEquation(text);
  if (!p) return false;
  const r = readConfig(p.layout, p.config);
  if (!r.ok || r.correct) return false;
  if (mode === 'move2' && solutions(p.layout, p.config, 'move1').length > 0) return false;
  return solutions(p.layout, p.config, mode).length === 1;
}

// ---------------------------------------------------------------------------
// 難しさの点数（段の振り分け。重みは仕様書の「実装の記録」に残す）
// ---------------------------------------------------------------------------

/** 点数の重み。変えたら仕様書の「実装の記録」も直す */
export const SCORE_WEIGHTS = {
  /** 形が変わる記号 1 つあたり */
  changedSymbol: 2,
  /** 自分の記号から出ていく棒 1 本あたり（別の数字へ動く・取る・足す） */
  crossStick: 1,
  /** `+`⇔`−` を使わない（記号の枠を見ても答えが見えない） */
  noOpChange: 1,
} as const;

/** 問題 → 答えの難しさの点数（大きいほど難しい） */
export function difficultyScore(q: string, a: string): number {
  const p = parseEquation(q);
  const t = parseEquation(a);
  if (!p || !t || layoutKey(p.layout) !== layoutKey(t.layout)) throw new Error(`枠が合わない: ${q} → ${a}`);
  let changed = 0;
  let within = 0;
  let removed = 0;
  let added = 0;
  for (let s = 0; s < p.config.length; s++) {
    if (p.config[s] === t.config[s]) continue;
    changed++;
    const r = popcount(p.config[s] & ~t.config[s]);
    const ad = popcount(t.config[s] & ~p.config[s]);
    removed += r;
    added += ad;
    within += Math.min(r, ad);
  }
  const cross = removed + added - 2 * within;
  const opChanged = p.config[opSlot(p.layout)] !== t.config[opSlot(t.layout)];
  return (
    changed * SCORE_WEIGHTS.changedSymbol +
    cross * SCORE_WEIGHTS.crossStick +
    (opChanged ? 0 : SCORE_WEIGHTS.noOpChange)
  );
}

// ---------------------------------------------------------------------------
// 問題と段
// ---------------------------------------------------------------------------

export type Level = 'kantan' | 'futsu' | 'muzukashii' | 'oni';

export const LEVELS: readonly Level[] = ['kantan', 'futsu', 'muzukashii', 'oni'];

export const LEVEL_LABEL: Readonly<Record<Level, string>> = {
  kantan: 'かんたん',
  futsu: 'ふつう',
  muzukashii: 'むずかしい',
  oni: 'おに',
};

export interface Puzzle {
  /** 段の中の通し番号つきの ID（`kantan-12`）。記録の「解いた問題」に使う */
  id: string;
  level: Level;
  mode: Mode;
  /** まちがった式（`5+7=2`） */
  q: string;
  /** 答えの正しい式（`9-7=2`） */
  a: string;
}

const MODE_CODE: Readonly<Record<string, Mode>> = { M: 'move1', W: 'move2', R: 'remove', A: 'add' };
const CODE_OF_MODE: Readonly<Record<Mode, string>> = { move1: 'M', move2: 'W', remove: 'R', add: 'A' };

/** データの1行（`M5+7=2>9-7=2`）を問題にする */
export function decodePuzzle(level: Level, index: number, line: string): Puzzle {
  const mode = MODE_CODE[line[0]];
  const [q, a] = line.slice(1).split('>');
  if (!mode || !q || !a) throw new Error(`問題のデータが壊れている: ${line}`);
  return { id: `${level}-${index + 1}`, level, mode, q, a };
}

/** 問題をデータの1行にする（生成器用） */
export function encodePuzzle(mode: Mode, q: string, a: string): string {
  return `${CODE_OF_MODE[mode]}${q}>${a}`;
}

/** 段ごとの問題の一覧を作る */
export function decodeAll(data: Readonly<Record<Level, readonly string[]>>): Record<Level, Puzzle[]> {
  return Object.fromEntries(
    LEVELS.map((lv) => [lv, data[lv].map((line, i) => decodePuzzle(lv, i, line))]),
  ) as Record<Level, Puzzle[]>;
}

/** 練習：解いていない最初の問題（全部解いていたら、解いた数で一周めぐる） */
export function nextPractice(list: readonly Puzzle[], clearedIds: readonly string[] | undefined): Puzzle {
  const cleared = new Set(clearedIds ?? []);
  const fresh = list.find((p) => !cleared.has(p.id));
  if (fresh) return fresh;
  return list[cleared.size % list.length];
}

// ---------------------------------------------------------------------------
// 今日の1問（日本時間の 0 時で切り替える）
// ---------------------------------------------------------------------------

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 日本時間の日付キー（`YYYY-MM-DD`）。端末のタイムゾーンに依存しない */
export function jstDateKey(date: Date = new Date()): string {
  const d = new Date(date.getTime() + JST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** 日付キー → 1970-01-01 からの日数 */
export function dayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * 日付から問題の添字を決める。1日ずつ「歩幅」ぶん進めるので、
 * 歩幅が問題数と互いに素なら、問題数の日数のあいだ同じ問題は出ない。
 */
export function dailyIndex(key: string, count: number, level: Level): number {
  let stride = Math.floor(count * 0.618) + 1;
  while (gcd(stride, count) !== 1) stride++;
  const offset = LEVELS.indexOf(level) * 97;
  return (((dayNumber(key) * stride + offset) % count) + count) % count;
}

/** 段の今日の1問 */
export function dailyPuzzle(list: readonly Puzzle[], key: string): Puzzle {
  return list[dailyIndex(key, list.length, list[0].level)];
}

// ---------------------------------------------------------------------------
// 遊んでいる途中の状態（つまむ → 置く）
// ---------------------------------------------------------------------------

export interface Play {
  layout: Layout;
  mode: Mode;
  /** 問題の配置 */
  start: Config;
  /** いまの配置 */
  current: Config;
  /** 棒置き場の本数 */
  bin: number;
}

/** つまむ元・置く先。式の位置か棒置き場 */
export type Spot = { kind: 'eq'; pos: Pos } | { kind: 'bin' };

export function startPlay(p: Puzzle): Play {
  const parsed = parseEquation(p.q);
  if (!parsed) throw new Error(`式として読めない: ${p.q}`);
  return { layout: parsed.layout, mode: p.mode, start: parsed.config, current: parsed.config, bin: initialBin(p.mode) };
}

/** つまめるか（棒がある位置・棒置き場に棒がある） */
export function canPick(play: Play, from: Spot): boolean {
  return from.kind === 'bin' ? usesBin(play.mode) && play.bin > 0 : hasStick(play.current, from.pos);
}

export type PlaceResult =
  | { ok: true; play: Play }
  | { ok: false; reason: 'empty-source' | 'occupied' | 'no-bin' | 'same' | 'limit' };

/**
 * つまんだ棒を置く。差（R・A）が種類の決まりを超える置き方は断る
 * （`reason: 'limit'`。「2本まで」を超えて動かせないようにする）。
 */
export function place(play: Play, from: Spot, to: Spot): PlaceResult {
  if (from.kind === 'bin' && to.kind === 'bin') return { ok: false, reason: 'same' };
  if (from.kind === 'eq' && to.kind === 'eq' && samePos(from.pos, to.pos)) return { ok: false, reason: 'same' };
  if (!canPick(play, from)) return { ok: false, reason: 'empty-source' };
  if (to.kind === 'bin' && !usesBin(play.mode)) return { ok: false, reason: 'no-bin' };
  if (to.kind === 'eq' && hasStick(play.current, to.pos)) return { ok: false, reason: 'occupied' };
  const next = [...play.current];
  let bin = play.bin;
  if (from.kind === 'eq') next[from.pos.slot] &= ~(1 << from.pos.seg);
  else bin--;
  if (to.kind === 'eq') next[to.pos.slot] |= 1 << to.pos.seg;
  else bin++;
  const d = diffCounts(play.start, next);
  const rule = MODE_RULE[play.mode];
  if (d.removed > rule.removed || d.added > rule.added) return { ok: false, reason: 'limit' };
  return { ok: true, play: { ...play, current: next, bin } };
}

/** 動かした本数（差で数える。元の位置に戻せば 0） */
export function movedCount(play: Play): number {
  const d = diffCounts(play.start, play.current);
  return Math.max(d.removed, d.added);
}

export type Judgement =
  /** まだ途中（差が決まりの本数に届いていない） */
  | { kind: 'playing' }
  | { kind: 'correct'; reading: Reading }
  /** 決まりの本数に達したが正しくない。読めない形なら reading は null */
  | { kind: 'wrong'; reading: Reading | null; reason?: Unreadable };

/**
 * 判定。式が正しければ、本数が上限より少なくても正解にする。
 * 正しくなく、差が決まりの本数に達していれば「まちがい」。
 */
export function judge(play: Play): Judgement {
  const r = readConfig(play.layout, play.current);
  if (r.ok && r.correct) {
    const { ok: _ok, ...reading } = r;
    return { kind: 'correct', reading };
  }
  const d = diffCounts(play.start, play.current);
  const rule = MODE_RULE[play.mode];
  if (d.removed !== rule.removed || d.added !== rule.added) return { kind: 'playing' };
  if (r.ok) {
    const { ok: _ok, ...reading } = r;
    return { kind: 'wrong', reading };
  }
  return { kind: 'wrong', reading: null, reason: r.reason };
}

/** まちがいのときの文言（いま読める式を必ず見せる） */
export function wrongText(j: Judgement): string {
  if (j.kind !== 'wrong') return '';
  if (!j.reading) return `${UNREADABLE_TEXT[j.reason ?? 'digit']}。`;
  return `この式は ${formatReading(j.reading)} で、まだ正しくありません。`;
}

// ---------------------------------------------------------------------------
// ヒントと答えの形
// ---------------------------------------------------------------------------

/** 問題と答えの差（答えの表示・ヒント②） */
export function answerDiff(p: Puzzle): Diff & { layout: Layout } {
  const q = parseEquation(p.q);
  const a = parseEquation(p.a);
  if (!q || !a) throw new Error(`式として読めない: ${p.q} / ${p.a}`);
  return { layout: q.layout, ...diffConfig(q.config, a.config) };
}

/** ヒント①：形が変わる記号の枠 */
export function hintSlots(p: Puzzle): number[] {
  const { removed, added } = answerDiff(p);
  return [...new Set([...removed, ...added].map((x) => x.slot))].sort((x, y) => x - y);
}

/** ヒント②：動かす（取る）棒。足す問題は棒を入れる位置 */
export function hintSticks(p: Puzzle): Pos[] {
  const { removed, added } = answerDiff(p);
  return removed.length > 0 ? removed : added;
}

/**
 * 差の矢印の組（元の位置 → 動かした先）。2本のときは近いものどうしを組にする。
 * 取る・足すは組を作らない（片方だけなので矢印は引かない）。
 */
export function pairsOf(diff: Diff, geom: Geometry): { from: Pos; to: Pos }[] {
  const { removed, added } = diff;
  if (removed.length !== added.length || removed.length === 0) return [];
  if (removed.length === 1) return [{ from: removed[0], to: added[0] }];
  const mid = (q: Pos) => midpoint(geom, q);
  const dist = (x: Pos, y: Pos) => Math.hypot(mid(x).x - mid(y).x, mid(x).y - mid(y).y);
  const straight = dist(removed[0], added[0]) + dist(removed[1], added[1]);
  const crossed = dist(removed[0], added[1]) + dist(removed[1], added[0]);
  return straight <= crossed
    ? [
        { from: removed[0], to: added[0] },
        { from: removed[1], to: added[1] },
      ]
    : [
        { from: removed[0], to: added[1] },
        { from: removed[1], to: added[0] },
      ];
}

// ---------------------------------------------------------------------------
// 描く位置（SVG の座標。画面と印刷で同じものを使う）
// ---------------------------------------------------------------------------

export interface StickLine {
  pos: Pos;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
}

export interface Geometry {
  width: number;
  height: number;
  /** 動かせる位置すべて（棒の有無を問わない） */
  lines: StickLine[];
  /** `=` の 2 本（動かせない） */
  equals: { x1: number; y1: number; x2: number; y2: number }[];
  /** 枠ごとの囲み（ヒント①の光らせる範囲） */
  boxes: { slot: number; x: number; y: number; w: number; h: number }[];
}

/** 数字の枠の大きさ（座標の単位） */
export const DIGIT_W = 40;
export const DIGIT_H = 76;
const SYMBOL_W = 36;
const DIGIT_GAP = 16;
const GROUP_GAP = 18;
const PAD = 14;

/** 数字の 7 か所の線（枠の左上を原点に） */
export const DIGIT_LINES: readonly [number, number, number, number][] = [
  [5, 0, 35, 0], // 上
  [40, 5, 40, 33], // 右上
  [40, 43, 40, 71], // 右下
  [5, 76, 35, 76], // 下
  [0, 43, 0, 71], // 左下
  [0, 5, 0, 33], // 左上
  [5, 38, 35, 38], // 中
];

/** 記号の 2 か所（横・縦） */
const OP_LINES: readonly [number, number, number, number][] = [
  [3, 38, 33, 38],
  [18, 23, 18, 53],
];

/** 項の名前（aria-label 用） */
function termName(l: Layout, slot: number): string {
  if (slot === opSlot(l)) return '記号';
  const [name, start, width] =
    slot < l.a ? ['左の数', 0, l.a] : slot <= l.a + l.b ? ['まん中の数', l.a + 1, l.b] : ['右の数', l.a + 1 + l.b, l.c];
  if (width === 1) return name;
  return `${name}の${slot === start ? '十の位' : '一の位'}`;
}

/** 位置の読み上げ（「左の数の右上の棒」） */
export function positionLabel(l: Layout, p: Pos): string {
  const where = p.slot === opSlot(l) ? OP_SEGMENT_LABEL[p.seg] : SEGMENT_LABEL[p.seg];
  return `${termName(l, p.slot)}の${where}`;
}

export function geometry(l: Layout): Geometry {
  const kinds = slotKinds(l);
  const lines: StickLine[] = [];
  const boxes: Geometry['boxes'] = [];
  const equals: Geometry['equals'] = [];
  let x = PAD;
  const y = PAD;
  kinds.forEach((kind, slot) => {
    if (slot > 0) {
      const prevKind = kinds[slot - 1];
      x += prevKind === 'digit' && kind === 'digit' ? DIGIT_GAP : GROUP_GAP;
    }
    const w = kind === 'digit' ? DIGIT_W : SYMBOL_W;
    const src = kind === 'digit' ? DIGIT_LINES : OP_LINES;
    src.forEach(([x1, y1, x2, y2], seg) => {
      const pos = { slot, seg };
      lines.push({ pos, x1: x + x1, y1: y + y1, x2: x + x2, y2: y + y2, label: positionLabel(l, pos) });
    });
    boxes.push({ slot, x: x - 6, y: y - 6, w: w + 12, h: DIGIT_H + 12 });
    x += w;
    // `=` は b の最後の桁のあと
    if (slot === equalsAfter(l)) {
      x += GROUP_GAP;
      equals.push({ x1: x + 3, y1: y + 30, x2: x + 33, y2: y + 30 });
      equals.push({ x1: x + 3, y1: y + 46, x2: x + 33, y2: y + 46 });
      x += SYMBOL_W;
    }
  });
  return { width: x + PAD, height: DIGIT_H + PAD * 2, lines, equals, boxes };
}

export function lineAt(geom: Geometry, p: Pos): StickLine {
  const line = geom.lines.find((s) => samePos(s.pos, p));
  if (!line) throw new Error(`位置が無い: ${p.slot}/${p.seg}`);
  return line;
}

export function midpoint(geom: Geometry, p: Pos): { x: number; y: number } {
  const s = lineAt(geom, p);
  return { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
}

/** 点と線分の距離 */
function distanceToLine(px: number, py: number, s: StickLine): number {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / len2));
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
}

/**
 * 押した点にいちばん近い位置。候補を `accept` で絞り、`maxDistance` より遠ければ null。
 * 当たり枠が重なる所でも「いちばん近いもの」を選ぶ（仕様書の「当たり判定」）。
 */
export function nearestPosition(
  geom: Geometry,
  px: number,
  py: number,
  accept: (p: Pos) => boolean,
  maxDistance: number,
): Pos | null {
  let best: Pos | null = null;
  let bestD = Infinity;
  for (const s of geom.lines) {
    if (!accept(s.pos)) continue;
    const d = distanceToLine(px, py, s);
    if (d < bestD) {
      bestD = d;
      best = s.pos;
    }
  }
  return bestD <= maxDistance ? best : null;
}
