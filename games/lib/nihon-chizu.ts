/**
 * 日本地図パズル（都道府県）のロジック。判定・出題・地図の計算をすべて純関数で持つ。
 *
 * 仕様: docs/features/game-nihon-chizu-puzzle.md
 *
 * - 地図の座標は `lib/nihon-chizu-data.ts` の単位（全国を約1000の幅で描く）。
 *   画面の px との換算は呼び出し側が `pxPerUnit`（1単位が何 px か）で渡す
 * - 判定に使うのは本土側の形（`main`）だけ。離島（`far`）は描くだけ
 * - 乱数は `() => number`（[0,1)）を注入する。今日の1問は `lib/daily.ts` の種から作る
 */
import { dailySeed, mulberry32, type DateKey } from './daily';
import { PREFECTURES, type Prefecture, type RegionId } from './nihon-chizu-data';

export { PREFECTURES, MAP_W, MAP_H, INSET, PROJECTION } from './nihon-chizu-data';
export type { Prefecture, RegionId } from './nihon-chizu-data';

export type Point = readonly [number, number];
export type Ring = Point[];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------------------
// 地方（面）
// ---------------------------------------------------------------------------

/**
 * 地方ごとの面。**7面**（北海道は1県だけの面になるので東北と同じ面にする）。
 * `action` は計測（`trackToolUse`）に送る名前
 */
export const REGIONS: readonly { id: RegionId; name: string; action: string }[] = [
  { id: 'hokkaido-tohoku', name: '北海道・東北', action: 'clear-hokkaido-tohoku' },
  { id: 'kanto', name: '関東', action: 'clear-kanto' },
  { id: 'chubu', name: '中部', action: 'clear-chubu' },
  { id: 'kinki', name: '近畿', action: 'clear-kinki' },
  { id: 'chugoku', name: '中国', action: 'clear-chugoku' },
  { id: 'shikoku', name: '四国', action: 'clear-shikoku' },
  { id: 'kyushu-okinawa', name: '九州・沖縄', action: 'clear-kyushu-okinawa' },
];

/** パズルの面。地方の7面と全国 */
export type Stage = RegionId | 'all';

export function regionName(stage: Stage): string {
  return stage === 'all' ? '全国' : REGIONS.find((r) => r.id === stage)!.name;
}

export function findPrefecture(code: number): Prefecture {
  const p = PREFECTURES.find((x) => x.code === code);
  if (!p) throw new Error(`no prefecture ${code}`);
  return p;
}

/** その面でピースになる県（コードの昇順） */
export function codesOf(stage: Stage): number[] {
  return PREFECTURES.filter((p) => stage === 'all' || p.region === stage).map((p) => p.code);
}

// ---------------------------------------------------------------------------
// 県庁所在地
// ---------------------------------------------------------------------------

/**
 * 県名と県庁所在地の名前が違う18都道県（「違うものだけ」の段の出題範囲）。
 *
 * **埼玉県（さいたま市）は入れない**（表記がひらがなになっただけで、読みは同じ）。
 * 東京都は「東京（新宿区）」と書く（都は市ではないので「◯◯市」と書けない）
 */
export const DIFFERENT_CAPITAL_CODES: readonly number[] = [
  1, 3, 4, 8, 9, 10, 13, 14, 17, 19, 23, 24, 25, 28, 32, 37, 38, 47,
];

/**
 * 4択に出す県庁所在地の書き方。東京都は「東京」（本文で「都庁があるのは新宿区」と説明する）。
 * 「新宿区」は誤答の選択肢に使わない
 */
export function capitalChoiceLabel(code: number): string {
  return code === 13 ? '東京' : findPrefecture(code).capital;
}

// ---------------------------------------------------------------------------
// 形（パスの読み取り・面積・重心・内外判定）
// ---------------------------------------------------------------------------

/**
 * 生成器が書いたパス（`M x y l dx dy ... z` の繰り返し）を点の並びに戻す。
 * 整数と M / l / z しか使っていない前提
 */
export function parsePath(d: string): Ring[] {
  const rings: Ring[] = [];
  const re = /([Mlz])([^Mlz]*)/g;
  let cur: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (let m = re.exec(d); m; m = re.exec(d)) {
    const nums = (m[2].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (m[1] === 'M') {
      x = nums[0];
      y = nums[1];
      cur = [[x, y]];
    } else if (m[1] === 'l') {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        x += nums[i];
        y += nums[i + 1];
        cur.push([x, y]);
      }
    } else {
      if (cur.length > 0) rings.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) rings.push(cur);
  return rings;
}

const mainCache = new Map<number, Ring[]>();
const farCache = new Map<number, Ring[]>();

/** 本土側の形（判定に使う） */
export function mainRings(code: number): Ring[] {
  let r = mainCache.get(code);
  if (!r) mainCache.set(code, (r = parsePath(findPrefecture(code).main)));
  return r;
}

/** 離島の形（描くだけ） */
export function farRings(code: number): Ring[] {
  let r = farCache.get(code);
  if (!r) farCache.set(code, (r = parsePath(findPrefecture(code).far)));
  return r;
}

export function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

/** 点が多角形（輪の集まり。偶奇規則）の中にあるか。辺の上は「中」として数える */
export function pointInRings(p: Point, rings: Ring[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (distToSegment(p, ring[j], ring[i]) < 1e-9) return true;
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** 多角形の縁までの最短距離 */
export function distToRings(p: Point, rings: Ring[]): number {
  let best = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      best = Math.min(best, distToSegment(p, ring[j], ring[i]));
    }
  }
  return best;
}

export function boundsOf(rings: Ring[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rings) {
    for (const [x, y] of r) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 面積で重みをつけた重心（多角形の重心。輪の向きがばらばらでも、輪ごとの絶対値で足す） */
export function centroidOf(rings: Ring[]): Point {
  let ax = 0;
  let ay = 0;
  let area = 0;
  for (const ring of rings) {
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      const c = x1 * y2 - x2 * y1;
      a += c;
      cx += (x1 + x2) * c;
      cy += (y1 + y2) * c;
    }
    if (a === 0) continue;
    const s = Math.sign(a);
    ax += (cx / 3) * s;
    ay += (cy / 3) * s;
    area += a * s;
  }
  if (area === 0) {
    const b = boundsOf(rings);
    return [b.x + b.w / 2, b.y + b.h / 2];
  }
  return [ax / area, ay / area];
}

const centroidCache = new Map<number, Point>();
const boundsCache = new Map<number, Box>();

/** 県（本土側）の重心 */
export function prefCentroid(code: number): Point {
  let c = centroidCache.get(code);
  if (!c) centroidCache.set(code, (c = centroidOf(mainRings(code))));
  return c;
}

/** 県（本土側）の外接矩形 */
export function prefBounds(code: number): Box {
  let b = boundsCache.get(code);
  if (!b) boundsCache.set(code, (b = boundsOf(mainRings(code))));
  return b;
}

/**
 * 面の表示範囲（その面の県の本土側を囲む矩形に、少し余白をつける）。
 * 離島は入れない（小笠原まで入れると関東の面が海ばかりになる）。全国の面だけは離島も含めた地図全体
 */
export function stageView(stage: Stage, pad = 12): Box {
  const rings: Ring[] = [];
  for (const code of codesOf(stage)) rings.push(...mainRings(code), ...(stage === 'all' ? farRings(code) : []));
  const b = boundsOf(rings);
  return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
}

// ---------------------------------------------------------------------------
// 置いた場所の判定
// ---------------------------------------------------------------------------

/** 一定距離（画面の px）：`max(24px, 県の外接矩形の短辺 × 0.6)` */
export function snapRadiusPx(code: number, pxPerUnit: number): number {
  const b = prefBounds(code);
  return Math.max(24, Math.min(b.w, b.h) * pxPerUnit * 0.6);
}

/**
 * 置いた点（地図の座標）がその県の正しい場所か。
 * 「県の多角形の中」または「県の重心から一定距離以内（ちょうども含む）」なら正しい
 */
export function isCorrectPlacement(code: number, point: Point, pxPerUnit: number): boolean {
  if (pointInRings(point, mainRings(code))) return true;
  const c = prefCentroid(code);
  const distPx = Math.hypot(point[0] - c[0], point[1] - c[1]) * pxPerUnit;
  return distPx <= snapRadiusPx(code, pxPerUnit) + 1e-9;
}

/** 点を含む県（候補の中から。無ければ null） */
export function prefAt(point: Point, codes: readonly number[]): number | null {
  for (const code of codes) {
    if (pointInRings(point, mainRings(code))) return code;
  }
  return null;
}

/**
 * タップした点から半径 `radiusUnits` の円にかかる県を、押した点を含む県を先頭に、かかった面積の大きい順に並べる。
 * 面積は円の中の格子点（17×17）を数えて見積もる。縁が少しだけかかる県は、格子点に当たらなくても
 * 最後に足す（面積0として）
 */
export function prefsNear(point: Point, radiusUnits: number, codes: readonly number[]): number[] {
  const N = 17;
  const hits: { code: number; n: number }[] = [];
  for (const code of codes) {
    const rings = mainRings(code);
    const b = prefBounds(code);
    if (
      point[0] + radiusUnits < b.x ||
      point[0] - radiusUnits > b.x + b.w ||
      point[1] + radiusUnits < b.y ||
      point[1] - radiusUnits > b.y + b.h
    ) {
      continue;
    }
    let n = 0;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const dx = ((i + 0.5) / N) * 2 - 1;
        const dy = ((j + 0.5) / N) * 2 - 1;
        if (dx * dx + dy * dy > 1) continue;
        if (pointInRings([point[0] + dx * radiusUnits, point[1] + dy * radiusUnits], rings)) n++;
      }
    }
    if (n > 0 || pointInRings(point, rings) || distToRings(point, rings) <= radiusUnits) {
      hits.push({ code, n });
    }
  }
  // 押した点を含む県は必ず先頭に（全国を小さく描くと、東京は円の中で面積が小さく3位に入らないため）
  const at = prefAt(point, hits.map((h) => h.code));
  hits.sort((a, b) => Number(b.code === at) - Number(a.code === at) || b.n - a.n || a.code - b.code);
  return hits.map((h) => h.code);
}

/** 押す先の下限（px）。mobile-one-screen.md の約束 */
export const MIN_TARGET_PX = 44;
/** タップの円の半径（px）。直径が 44px */
export const TAP_RADIUS_PX = MIN_TARGET_PX / 2;
/** 吹き出しに出す県の数の上限 */
export const BUBBLE_MAX = 3;

/** 県が画面で何 px の大きさに見えるか（外接矩形の短辺） */
export function prefShortSidePx(code: number, pxPerUnit: number): number {
  const b = prefBounds(code);
  return Math.min(b.w, b.h) * pxPerUnit;
}

/**
 * スマホで地図をタップしたときに、どの県を押したことにするか。
 *
 * - 円（直径 44px）に県が1つだけかかる → その県
 * - 2つ以上かかり、そのどれかが 44px を割る小さい県 → 吹き出し（最大3県。押した点を含む県を先頭に、かかった面積の大きい順）
 * - 2つ以上でも、どれも 44px 以上あるなら、点を含む県（境目の近くを押すたびに吹き出しが出ないように）
 * - どの県にもかからない → 何もしない（海）
 */
export type TapResolution =
  | { kind: 'none' }
  | { kind: 'pref'; code: number }
  | { kind: 'bubble'; codes: number[] };

export function resolveTap(point: Point, codes: readonly number[], pxPerUnit: number): TapResolution {
  const near = prefsNear(point, TAP_RADIUS_PX / pxPerUnit, codes);
  if (near.length === 0) return { kind: 'none' };
  if (near.length === 1) return { kind: 'pref', code: near[0] };
  const small = near.some((c) => prefShortSidePx(c, pxPerUnit) < MIN_TARGET_PX);
  if (small) return { kind: 'bubble', codes: near.slice(0, BUBBLE_MAX) };
  return { kind: 'pref', code: prefAt(point, near) ?? near[0] };
}

// ---------------------------------------------------------------------------
// パズルの進行
// ---------------------------------------------------------------------------

export interface PuzzleState {
  stage: Stage;
  /** まだ置いていない県（棚の並び順） */
  remaining: number[];
  /** 置いた県（置いた順） */
  placed: number[];
  /** 間違った場所に置いた回数（減点はしない。記録に残すだけ） */
  misses: number;
}

/** 棚の並びを混ぜて面を始める */
export function newPuzzle(stage: Stage, rand: () => number): PuzzleState {
  return { stage, remaining: shuffle(codesOf(stage), rand), placed: [], misses: 0 };
}

/**
 * ピースを置く。`ok` は正しい場所だったか。間違いは棚に戻す（`remaining` はそのまま）
 */
export function placePiece(
  state: PuzzleState,
  code: number,
  ok: boolean,
): { state: PuzzleState; ok: boolean } {
  if (!state.remaining.includes(code)) return { state, ok: false };
  if (!ok) return { state: { ...state, misses: state.misses + 1 }, ok: false };
  return {
    state: {
      ...state,
      remaining: state.remaining.filter((c) => c !== code),
      placed: [...state.placed, code],
    },
    ok: true,
  };
}

export function isCleared(state: PuzzleState): boolean {
  return state.remaining.length === 0;
}

// ---------------------------------------------------------------------------
// クイズ
// ---------------------------------------------------------------------------

export function shuffle<T>(list: readonly T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export type WhereCount = 10 | 47;

/** どこ？クイズの出題（県コードの並び。同じ県は2度出ない） */
export function makeWhereQuiz(count: WhereCount, rand: () => number): number[] {
  return shuffle(
    PREFECTURES.map((p) => p.code),
    rand,
  ).slice(0, count);
}

export type CapitalMode = 'all' | 'different';

export interface CapitalQuestion {
  code: number;
  /** 4択（県コードで持つ。表示は `capitalChoiceLabel`） */
  choices: number[];
}

/**
 * 県庁所在地クイズ。`all` は47問、`different` は名前の違う18都道県だけ。
 * 誤答の3つは、なるべく同じ地方から選ぶ（遠い県の所在地はすぐ消せてしまうため）
 */
export function makeCapitalQuiz(mode: CapitalMode, rand: () => number): CapitalQuestion[] {
  const pool = mode === 'all' ? PREFECTURES.map((p) => p.code) : [...DIFFERENT_CAPITAL_CODES];
  return shuffle(pool, rand).map((code) => {
    const region = findPrefecture(code).region;
    const same = shuffle(
      PREFECTURES.filter((p) => p.region === region && p.code !== code).map((p) => p.code),
      rand,
    );
    const other = shuffle(
      PREFECTURES.filter((p) => p.region !== region).map((p) => p.code),
      rand,
    );
    const wrong = [...same.slice(0, 2), ...other].slice(0, 3);
    return { code, choices: shuffle([code, ...wrong], rand) };
  });
}

/** クイズの答え合わせ（どこ？・県庁所在地とも、県コードを比べるだけ） */
export function isRightAnswer(question: number, answer: number): boolean {
  return question === answer;
}

// ---------------------------------------------------------------------------
// 今日の1問
// ---------------------------------------------------------------------------

/** 今日の1問の生成手順の版。**手順を変えたら上げる** */
export const DAILY_VERSION = 1;

/** 日付から決まる「今日の地方」と「どこ？クイズ 10問」 */
export function dailyChallenge(key: DateKey): { region: RegionId; where: number[] } {
  const rand = mulberry32(dailySeed(key, DAILY_VERSION));
  const region = REGIONS[Math.floor(rand() * REGIONS.length)].id;
  return { region, where: makeWhereQuiz(10, rand) };
}

// ---------------------------------------------------------------------------
// 記録の区分
// ---------------------------------------------------------------------------

export function puzzleVariant(stage: Stage): string {
  return `puzzle-${stage}`;
}
export function whereVariant(count: WhereCount): string {
  return `where-${count}`;
}
export function capitalVariant(mode: CapitalMode): string {
  return `capital-${mode}`;
}
export const DAILY_VARIANT = 'daily';
