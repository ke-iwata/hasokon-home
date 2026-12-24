/**
 * 麻雀（4人打ち）の和了の形・役・符・点数
 *
 * 仕様: docs/features/game-mahjong-yonin.md の「役（段階A）」「符と点数」
 *
 * - 牌は**種類（0〜33）**で数える。0〜8 萬子・9〜17 筒子・18〜26 索子・
 *   27〜30 東南西北・31〜33 白發中。赤ドラかどうかは種類と別に数える（`akaCount`）
 * - 符と点数は `lib/mahjong-tensu.ts`（tools の点数計算の写し）の `calcFu`・`calcScore` に
 *   **形を渡して出す**。符の数え方を二重に持たないため
 * - 和了の分け方が複数あるときは、**点数が最も高くなる分け方**を採る（高点法）
 * - 役の範囲は一般にリーチ麻雀の標準とされるものだけ（ローカル役は持たない）。
 *   符・役の扱いは、競技団体が公開している標準的な競技規定（喰い下がり・平和ツモ20符・
 *   連風牌の雀頭は既定2符・双碰ロンの刻子は明刻）に合わせている
 *
 * 純関数のみ（DOM/React に依存しない）。
 */

import {
  calcFu,
  calcScore,
  DEFAULT_RULES,
  type FuInput,
  type FuItem,
  type LimitName,
  type MahjongRules,
  type Meld,
  type PairKind,
  type ScoreResult,
  type WaitKind,
} from './mahjong-tensu';

// ---------------------------------------------------------------------------
// 牌
// ---------------------------------------------------------------------------

export const KINDS = 34;
export const EAST = 27;
export const SOUTH = 28;
export const WEST = 29;
export const NORTH = 30;
export const HAKU = 31;
export const HATSU = 32;
export const CHUN = 33;

export function isHonor(k: number): boolean {
  return k >= 27;
}

export function isTerminal(k: number): boolean {
  return k < 27 && (k % 9 === 0 || k % 9 === 8);
}

/** 么九牌（1・9・字牌） */
export function isYaochu(k: number): boolean {
  return isHonor(k) || isTerminal(k);
}

/** 0 萬子・1 筒子・2 索子・3 字牌 */
export function suitOf(k: number): number {
  return Math.min(3, Math.floor(k / 9));
}

const SUIT_IDS = ['m', 'p', 's'] as const;
const HONOR_IDS = ['we', 'ws', 'ww', 'wn', 'dh', 'dg', 'dc'] as const;
const HONOR_NAMES = ['東', '南', '西', '北', '白', '發', '中'] as const;
const KANJI = '一二三四五六七八九';

/** `lib/mahjong-tiles.ts`（牌の絵）の ID に直す */
export function faceIdOf(k: number): string {
  return k < 27 ? `${SUIT_IDS[Math.floor(k / 9)]}${(k % 9) + 1}` : HONOR_IDS[k - 27];
}

/** 読み上げ・文章に使う名前（「五萬」「東」） */
export function kindName(k: number): string {
  if (k >= 27) return HONOR_NAMES[k - 27];
  return `${KANJI[k % 9]}${['萬', '筒', '索'][Math.floor(k / 9)]}`;
}

/** ドラ表示牌の次の牌（9→1、北→東、中→白） */
export function doraFromIndicator(k: number): number {
  if (k < 27) return Math.floor(k / 9) * 9 + ((k % 9) + 1) % 9;
  if (k <= NORTH) return EAST + ((k - EAST + 1) % 4);
  return HAKU + ((k - HAKU + 1) % 3);
}

export function emptyCounts(): number[] {
  return new Array<number>(KINDS).fill(0);
}

export function countsOf(kinds: readonly number[]): number[] {
  const c = emptyCounts();
  for (const k of kinds) c[k]++;
  return c;
}

// ---------------------------------------------------------------------------
// 鳴き
// ---------------------------------------------------------------------------

export type CallType = 'chi' | 'pon' | 'minkan' | 'ankan' | 'kakan';

export interface Call {
  type: CallType;
  /** 面子の先頭の種類（チーは一番小さい牌） */
  kind: number;
  /** 鳴いた相手の席（暗槓は自分） */
  from: number;
  /** 面子を作る牌のID（赤ドラを数えるため） */
  tiles: number[];
}

export function isOpenCall(c: Call): boolean {
  return c.type !== 'ankan';
}

export function isKanCall(c: Call): boolean {
  return c.type === 'minkan' || c.type === 'ankan' || c.type === 'kakan';
}

// ---------------------------------------------------------------------------
// 和了の形の分解
// ---------------------------------------------------------------------------

export interface Group {
  type: 'shuntsu' | 'koutsu' | 'kantsu';
  kind: number;
  open: boolean;
}

export interface Decomposition {
  pair: number;
  /** 手の中で作った面子（鳴きは含まない） */
  groups: Group[];
}

function extractGroups(c: number[], need: number, from: number, acc: Group[], out: Group[][]): void {
  if (need === 0) {
    out.push(acc.slice());
    return;
  }
  let i = from;
  while (i < KINDS && c[i] === 0) i++;
  if (i >= KINDS) return;
  if (c[i] >= 3) {
    c[i] -= 3;
    acc.push({ type: 'koutsu', kind: i, open: false });
    extractGroups(c, need - 1, i, acc, out);
    acc.pop();
    c[i] += 3;
  }
  if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--;
    c[i + 1]--;
    c[i + 2]--;
    acc.push({ type: 'shuntsu', kind: i, open: false });
    extractGroups(c, need - 1, i, acc, out);
    acc.pop();
    c[i]++;
    c[i + 1]++;
    c[i + 2]++;
  }
}

/** 一般形（4面子1雀頭）の分け方をすべて出す。`counts` は手の中の牌（鳴きを除く） */
export function decompose(counts: readonly number[], callCount: number): Decomposition[] {
  const need = 4 - callCount;
  const total = counts.reduce((s, n) => s + n, 0);
  if (total !== need * 3 + 2) return [];
  const c = counts.slice();
  const out: Decomposition[] = [];
  for (let p = 0; p < KINDS; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    const found: Group[][] = [];
    extractGroups(c, need, 0, [], found);
    for (const g of found) out.push({ pair: p, groups: g });
    c[p] += 2;
  }
  return out;
}

export function isChiitoi(counts: readonly number[], callCount: number): boolean {
  if (callCount > 0) return false;
  let pairs = 0;
  for (const n of counts) {
    if (n === 2) pairs++;
    else if (n !== 0) return false;
  }
  return pairs === 7;
}

const YAOCHU_KINDS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

export function isKokushi(counts: readonly number[], callCount: number): boolean {
  if (callCount > 0) return false;
  let pair = false;
  for (let k = 0; k < KINDS; k++) {
    const yao = isYaochu(k);
    if (!yao && counts[k] > 0) return false;
    if (yao) {
      if (counts[k] === 0) return false;
      if (counts[k] === 2) pair = true;
      if (counts[k] > 2) return false;
    }
  }
  return pair;
}

/** 形として和了っているか（役の有無は見ない）。`counts` は14枚相当 */
export function isAgariShape(counts: readonly number[], callCount: number): boolean {
  return isChiitoi(counts, callCount) || isKokushi(counts, callCount) || decompose(counts, callCount).length > 0;
}

/** 13枚相当の手で、和了になる牌の種類（形だけ。4枚使い切りの牌も含む） */
export function waitingKinds(counts: readonly number[], callCount: number): number[] {
  const out: number[] = [];
  const c = counts.slice();
  for (let k = 0; k < KINDS; k++) {
    if (c[k] >= 4) continue;
    c[k]++;
    if (isAgariShape(c, callCount)) out.push(k);
    c[k]--;
  }
  return out;
}

// ---------------------------------------------------------------------------
// シャンテン数
// ---------------------------------------------------------------------------

/**
 * 1色ぶんの「面子・塔子・雀頭」の取り方（[面子, 塔子, 雀頭]）をすべて出し、
 * 他に負けない組だけを残す。同じ並びは何度も出るので覚えておく。
 * 4色を組み合わせて全体のシャンテン数を出す（CPU は1打で数百回呼ぶので、ここは速さが要る）
 */
const suitMemo = new Map<number, [number, number, number][]>();

function suitOptions(c: number[], honors: boolean): [number, number, number][] {
  let key = honors ? 1 : 0;
  for (const n of c) key = key * 5 + n;
  const hit = suitMemo.get(key);
  if (hit) return hit;
  const found: [number, number, number][] = [];
  const len = c.length;
  const scan = (i: number, m: number, t: number, h: number) => {
    while (i < len && c[i] === 0) i++;
    if (i >= len) {
      found.push([m, t, h]);
      return;
    }
    if (c[i] >= 3) {
      c[i] -= 3;
      scan(i, m + 1, t, h);
      c[i] += 3;
    }
    if (!honors && i <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--;
      c[i + 1]--;
      c[i + 2]--;
      scan(i, m + 1, t, h);
      c[i]++;
      c[i + 1]++;
      c[i + 2]++;
    }
    if (c[i] >= 2) {
      c[i] -= 2;
      if (h === 0) scan(i, m, t, 1);
      scan(i, m, t + 1, h);
      c[i] += 2;
    }
    if (!honors) {
      if (i <= 7 && c[i + 1] > 0) {
        c[i]--;
        c[i + 1]--;
        scan(i, m, t + 1, h);
        c[i]++;
        c[i + 1]++;
      }
      if (i <= 6 && c[i + 2] > 0) {
        c[i]--;
        c[i + 2]--;
        scan(i, m, t + 1, h);
        c[i]++;
        c[i + 2]++;
      }
    }
    const keep = c[i];
    c[i] = 0;
    scan(i + 1, m, t, h);
    c[i] = keep;
  };
  scan(0, 0, 0, 0);
  const front = found.filter(
    (a, idx) =>
      !found.some(
        (b, j) =>
          j !== idx &&
          b[0] >= a[0] &&
          b[1] >= a[1] &&
          b[2] >= a[2] &&
          (b[0] > a[0] || b[1] > a[1] || b[2] > a[2] || j < idx),
      ),
  );
  suitMemo.set(key, front);
  return front;
}

function standardShanten(counts: readonly number[], callCount: number): number {
  const parts = [
    suitOptions(counts.slice(0, 9), false),
    suitOptions(counts.slice(9, 18), false),
    suitOptions(counts.slice(18, 27), false),
    suitOptions(counts.slice(27, 34), true),
  ];
  const maxBlocks = 4 - callCount;
  let best = 8;
  for (const a of parts[0]) {
    for (const b of parts[1]) {
      if (a[2] + b[2] > 1) continue;
      for (const c of parts[2]) {
        if (a[2] + b[2] + c[2] > 1) continue;
        for (const d of parts[3]) {
          const h = a[2] + b[2] + c[2] + d[2];
          if (h > 1) continue;
          const m = Math.min(a[0] + b[0] + c[0] + d[0], maxBlocks);
          const t = Math.min(a[1] + b[1] + c[1] + d[1], maxBlocks - m);
          const sh = 8 - 2 * (m + callCount) - t - h;
          if (sh < best) best = sh;
        }
      }
    }
  }
  return best;
}

function chiitoiShanten(counts: readonly number[]): number {
  let pairs = 0;
  let kinds = 0;
  for (const n of counts) {
    if (n >= 1) kinds++;
    if (n >= 2) pairs++;
  }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

function kokushiShanten(counts: readonly number[]): number {
  let kinds = 0;
  let pair = 0;
  for (const k of YAOCHU_KINDS) {
    if (counts[k] > 0) kinds++;
    if (counts[k] > 1) pair = 1;
  }
  return 13 - kinds - pair;
}

/**
 * シャンテン数（-1 は和了、0 はテンパイ）。
 * 13枚相当でも14枚相当でも使える（14枚なら「1枚切ったあと」ではなく、その14枚の形）
 */
export function shanten(counts: readonly number[], callCount: number): number {
  let s = standardShanten(counts, callCount);
  if (callCount === 0) {
    s = Math.min(s, chiitoiShanten(counts), kokushiShanten(counts));
  }
  return s;
}

/**
 * 受け入れ（シャンテン数を下げる牌の種類と、見えていない残り枚数）。
 * `visible` は自分から見えている枚数（自分の手・全員の河と鳴き・ドラ表示牌）
 */
export function ukeire(
  counts: readonly number[],
  callCount: number,
  visible: readonly number[],
): { kinds: number[]; total: number } {
  const base = shanten(counts, callCount);
  const c = counts.slice();
  const kinds: number[] = [];
  let total = 0;
  for (let k = 0; k < KINDS; k++) {
    if (c[k] >= 4) continue;
    c[k]++;
    if (shanten(c, callCount) < base) {
      kinds.push(k);
      total += Math.max(0, 4 - visible[k]);
    }
    c[k]--;
  }
  return { kinds, total };
}

// ---------------------------------------------------------------------------
// 役
// ---------------------------------------------------------------------------

export interface WinContext {
  /** 手の中の牌（和了牌を含む）の種類ごとの枚数 */
  concealed: readonly number[];
  calls: readonly Call[];
  winTile: number;
  tsumo: boolean;
  /** 自風・場風（27〜30） */
  seatWind: number;
  roundWind: number;
  dealer: boolean;
  riichi?: boolean;
  doubleRiichi?: boolean;
  ippatsu?: boolean;
  /** 海底（最後のツモで和了） */
  haitei?: boolean;
  /** 河底（最後の打牌でロン） */
  houtei?: boolean;
  rinshan?: boolean;
  chankan?: boolean;
  /** 天和・地和（最初のツモで、誰も鳴いていない） */
  tenhou?: boolean;
  chiihou?: boolean;
  /** ドラ表示牌・裏ドラ表示牌（種類） */
  doraIndicators?: readonly number[];
  uraIndicators?: readonly number[];
  /** 和了した手（鳴きを含む）にある赤ドラの枚数 */
  akaCount?: number;
  honba?: number;
  kyotaku?: number;
  /** 喰いタン（鳴いた断么九を認める）。既定あり */
  kuitan?: boolean;
  rules?: MahjongRules;
}

export interface YakuItem {
  name: string;
  han: number;
}

export interface YakumanItem {
  name: string;
  /** 倍数（ダブル役満は2） */
  multiple: number;
}

export interface WinResult {
  yaku: YakuItem[];
  yakuman: YakumanItem[];
  /** ドラ・赤ドラ・裏ドラ（翻つき。0枚なら入らない） */
  dora: YakuItem[];
  /** 合計の翻（役満では 0） */
  han: number;
  fu: number;
  fuItems: FuItem[];
  fuNotes: string[];
  limit: LimitName | null;
  score: ScoreResult;
  /** 採った分け方（七対子・国士無双は null） */
  decomposition: Decomposition | null;
  wait: WaitKind | null;
}

function isYakuhaiKind(k: number, seatWind: number, roundWind: number): boolean {
  return k >= HAKU || k === seatWind || k === roundWind;
}

function pairKindOf(k: number, seatWind: number, roundWind: number): PairKind {
  if (k >= HAKU) return 'yakuhai';
  if (k === seatWind && k === roundWind) return 'renpu';
  if (k === seatWind || k === roundWind) return 'yakuhai';
  return 'plain';
}

/** 面子の牌（種類）を並べる */
function groupKinds(g: Group): number[] {
  if (g.type === 'shuntsu') return [g.kind, g.kind + 1, g.kind + 2];
  return [g.kind, g.kind, g.kind];
}

function callToGroup(c: Call): Group {
  if (c.type === 'chi') return { type: 'shuntsu', kind: c.kind, open: true };
  if (c.type === 'pon') return { type: 'koutsu', kind: c.kind, open: true };
  return { type: 'kantsu', kind: c.kind, open: c.type !== 'ankan' };
}

/** 和了牌がどの面子・雀頭に入ったか（同じ分け方でも待ちの取り方で役と符が変わる） */
interface WaitChoice {
  /** -1 は雀頭（単騎） */
  group: number;
  wait: WaitKind;
}

function waitChoices(d: Decomposition, winTile: number): WaitChoice[] {
  const out: WaitChoice[] = [];
  if (d.pair === winTile) out.push({ group: -1, wait: 'tanki' });
  d.groups.forEach((g, i) => {
    if (g.type === 'koutsu' && g.kind === winTile) out.push({ group: i, wait: 'shanpon' });
    if (g.type === 'shuntsu' && winTile >= g.kind && winTile <= g.kind + 2) {
      const pos = winTile - g.kind;
      const r = g.kind % 9;
      let wait: WaitKind = 'ryanmen';
      if (pos === 1) wait = 'kanchan';
      else if ((pos === 2 && r === 0) || (pos === 0 && r === 6)) wait = 'penchan';
      out.push({ group: i, wait });
    }
  });
  return out;
}

function allKindsOfHand(ctx: WinContext): number[] {
  const kinds: number[] = [];
  ctx.concealed.forEach((n, k) => {
    for (let i = 0; i < n; i++) kinds.push(k);
  });
  for (const c of ctx.calls) {
    const g = callToGroup(c);
    kinds.push(...groupKinds(g));
    if (g.type === 'kantsu') kinds.push(g.kind);
  }
  return kinds;
}

function flushInfo(kinds: number[]): { suits: Set<number>; honors: boolean } {
  const suits = new Set<number>();
  let honors = false;
  for (const k of kinds) {
    if (k >= 27) honors = true;
    else suits.add(Math.floor(k / 9));
  }
  return { suits, honors };
}

function countDora(ctx: WinContext, kinds: number[]): YakuItem[] {
  const items: YakuItem[] = [];
  const count = (indicators: readonly number[] | undefined) => {
    let n = 0;
    for (const ind of indicators ?? []) {
      const d = doraFromIndicator(ind);
      for (const k of kinds) if (k === d) n++;
    }
    return n;
  };
  const dora = count(ctx.doraIndicators);
  if (dora > 0) items.push({ name: 'ドラ', han: dora });
  if (ctx.akaCount && ctx.akaCount > 0) items.push({ name: '赤ドラ', han: ctx.akaCount });
  if (ctx.riichi || ctx.doubleRiichi) {
    const ura = count(ctx.uraIndicators);
    if (ura > 0) items.push({ name: '裏ドラ', han: ura });
  }
  return items;
}

/** 状況だけで決まる役（形に依らない） */
function situationalYaku(ctx: WinContext, menzen: boolean): YakuItem[] {
  const y: YakuItem[] = [];
  if (ctx.doubleRiichi) y.push({ name: 'ダブル立直', han: 2 });
  else if (ctx.riichi) y.push({ name: '立直', han: 1 });
  if ((ctx.riichi || ctx.doubleRiichi) && ctx.ippatsu) y.push({ name: '一発', han: 1 });
  if (menzen && ctx.tsumo) y.push({ name: '門前清自摸和', han: 1 });
  if (ctx.rinshan) y.push({ name: '嶺上開花', han: 1 });
  if (ctx.chankan) y.push({ name: '槍槓', han: 1 });
  if (ctx.haitei && ctx.tsumo && !ctx.rinshan) y.push({ name: '海底摸月', han: 1 });
  if (ctx.houtei && !ctx.tsumo) y.push({ name: '河底撈魚', han: 1 });
  return y;
}

function situationalYakuman(ctx: WinContext): YakumanItem[] {
  const y: YakumanItem[] = [];
  if (ctx.tenhou) y.push({ name: '天和', multiple: 1 });
  if (ctx.chiihou) y.push({ name: '地和', multiple: 1 });
  return y;
}

const GREEN_KINDS = new Set([19, 20, 21, 23, 25, HATSU]);

function commonYakuman(ctx: WinContext, kinds: number[]): YakumanItem[] {
  const y: YakumanItem[] = [];
  if (kinds.every((k) => k >= 27)) y.push({ name: '字一色', multiple: 1 });
  if (kinds.every((k) => GREEN_KINDS.has(k))) y.push({ name: '緑一色', multiple: 1 });
  if (kinds.every((k) => isTerminal(k))) y.push({ name: '清老頭', multiple: 1 });
  return y;
}

interface Evaluated {
  yaku: YakuItem[];
  yakuman: YakumanItem[];
  fuInput: FuInput | null;
  special: 'chiitoi' | 'kokushi' | null;
  decomposition: Decomposition | null;
  wait: WaitKind | null;
}

function evalStandard(ctx: WinContext, d: Decomposition, choice: WaitChoice, rules: MahjongRules): Evaluated {
  const menzen = ctx.calls.every((c) => !isOpenCall(c));
  const { seatWind, roundWind } = ctx;
  const handGroups = d.groups.map((g, i) =>
    i === choice.group && g.type === 'koutsu' && !ctx.tsumo ? { ...g, open: true } : g,
  );
  // 符の「ロンで完成した刻子」は calcFu が明刻に直すので、渡す形は暗のまま
  const allGroups: Group[] = [...d.groups, ...ctx.calls.map(callToGroup)];
  const scored: Group[] = [...handGroups, ...ctx.calls.map(callToGroup)];
  const kinds = allKindsOfHand(ctx);
  const yaku: YakuItem[] = situationalYaku(ctx, menzen);
  const yakuman: YakumanItem[] = [...situationalYakuman(ctx), ...commonYakuman(ctx, kinds)];

  const triplets = scored.filter((g) => g.type !== 'shuntsu');
  const sequences = scored.filter((g) => g.type === 'shuntsu');
  const concealedTriplets = triplets.filter((g) => !g.open).length;
  const kans = scored.filter((g) => g.type === 'kantsu').length;
  const dragonTriplets = triplets.filter((g) => g.kind >= HAKU).length;
  const windTriplets = triplets.filter((g) => g.kind >= EAST && g.kind <= NORTH).length;
  const pairIsDragon = d.pair >= HAKU;
  const pairIsWind = d.pair >= EAST && d.pair <= NORTH;

  // 役満
  if (concealedTriplets === 4) {
    yakuman.push(
      choice.wait === 'tanki'
        ? { name: '四暗刻単騎', multiple: 2 }
        : { name: '四暗刻', multiple: 1 },
    );
  }
  if (dragonTriplets === 3) yakuman.push({ name: '大三元', multiple: 1 });
  if (windTriplets === 4) yakuman.push({ name: '大四喜', multiple: 2 });
  else if (windTriplets === 3 && pairIsWind) yakuman.push({ name: '小四喜', multiple: 1 });
  if (kans === 4) yakuman.push({ name: '四槓子', multiple: 1 });
  if (menzen) {
    const fi = flushInfo(kinds);
    if (fi.suits.size === 1 && !fi.honors) {
      const s = [...fi.suits][0] * 9;
      const c = ctx.concealed.slice(s, s + 9);
      const base = [3, 1, 1, 1, 1, 1, 1, 1, 3];
      if (c.every((n, i) => n >= base[i])) {
        const before = c.slice();
        before[ctx.winTile - s]--;
        const junsei = before.every((n, i) => n === base[i]);
        yakuman.push(junsei ? { name: '純正九蓮宝燈', multiple: 2 } : { name: '九蓮宝燈', multiple: 1 });
      }
    }
  }

  // 1翻〜
  const allSimple = kinds.every((k) => !isYaochu(k));
  if (allSimple && (menzen || ctx.kuitan !== false)) yaku.push({ name: '断么九', han: 1 });

  const pinfu =
    menzen &&
    sequences.length === 4 &&
    !isYakuhaiKind(d.pair, seatWind, roundWind) &&
    choice.wait === 'ryanmen';
  if (pinfu) yaku.push({ name: '平和', han: 1 });

  if (menzen) {
    const seqKeys = d.groups.filter((g) => g.type === 'shuntsu').map((g) => g.kind).sort((a, b) => a - b);
    const tally = new Map<number, number>();
    for (const k of seqKeys) tally.set(k, (tally.get(k) ?? 0) + 1);
    let peiko = 0;
    for (const n of tally.values()) peiko += Math.floor(n / 2);
    if (peiko === 2) yaku.push({ name: '二盃口', han: 3 });
    else if (peiko === 1) yaku.push({ name: '一盃口', han: 1 });
  }

  for (const g of triplets) {
    if (g.kind === HAKU) yaku.push({ name: '役牌 白', han: 1 });
    if (g.kind === HATSU) yaku.push({ name: '役牌 發', han: 1 });
    if (g.kind === CHUN) yaku.push({ name: '役牌 中', han: 1 });
    if (g.kind === roundWind) yaku.push({ name: `場風 ${HONOR_NAMES[g.kind - 27]}`, han: 1 });
    if (g.kind === seatWind) yaku.push({ name: `自風 ${HONOR_NAMES[g.kind - 27]}`, han: 1 });
  }

  const kui = (closed: number) => (menzen ? closed : closed - 1);

  for (let s = 0; s < 7; s++) {
    const has = (suit: number) => sequences.some((g) => g.kind === suit * 9 + s);
    if (has(0) && has(1) && has(2)) {
      yaku.push({ name: '三色同順', han: kui(2) });
      break;
    }
  }
  for (let suit = 0; suit < 3; suit++) {
    const has = (n: number) => sequences.some((g) => g.kind === suit * 9 + n);
    if (has(0) && has(3) && has(6)) {
      yaku.push({ name: '一気通貫', han: kui(2) });
      break;
    }
  }

  const groupHasYaochu = (g: Group) => groupKinds(g).some(isYaochu);
  const groupHasTerminal = (g: Group) => groupKinds(g).some(isTerminal);
  const allYaochuTiles = kinds.every(isYaochu);
  if (!allYaochuTiles && sequences.length > 0) {
    if (scored.every(groupHasTerminal) && isTerminal(d.pair)) {
      yaku.push({ name: '純全帯么九', han: kui(3) });
    } else if (scored.every(groupHasYaochu) && isYaochu(d.pair)) {
      yaku.push({ name: '混全帯么九', han: kui(2) });
    }
  }

  if (triplets.length === 4) yaku.push({ name: '対々和', han: 2 });
  if (concealedTriplets === 3) yaku.push({ name: '三暗刻', han: 2 });
  for (let n = 0; n < 9; n++) {
    const has = (suit: number) => triplets.some((g) => g.kind === suit * 9 + n);
    if (has(0) && has(1) && has(2)) yaku.push({ name: '三色同刻', han: 2 });
  }
  if (kans === 3) yaku.push({ name: '三槓子', han: 2 });
  if (dragonTriplets === 2 && pairIsDragon) yaku.push({ name: '小三元', han: 2 });
  if (allYaochuTiles && kinds.some((k) => k >= 27) && kinds.some((k) => k < 27)) {
    yaku.push({ name: '混老頭', han: 2 });
  }

  const fi = flushInfo(kinds);
  if (fi.suits.size === 1) {
    if (fi.honors) yaku.push({ name: '混一色', han: kui(3) });
    else yaku.push({ name: '清一色', han: kui(6) });
  }

  // 符の入力（calcFu に渡す）
  const melds = allGroups.map(
    (g): Meld => ({
      kind: g.type,
      open: g.open,
      yaochu: isYaochu(g.kind) && g.type !== 'shuntsu',
    }),
  ) as [Meld, Meld, Meld, Meld];
  const fuInput: FuInput = {
    win: ctx.tsumo ? 'tsumo' : 'ron',
    menzen,
    special: pinfu ? 'pinfu' : 'none',
    melds,
    pair: pairKindOf(d.pair, seatWind, roundWind),
    wait: choice.wait,
    ronCompleted: choice.wait === 'shanpon' && !ctx.tsumo ? choice.group : null,
  };
  void rules;
  return { yaku, yakuman, fuInput, special: null, decomposition: d, wait: choice.wait };
}

function evalChiitoi(ctx: WinContext): Evaluated {
  const kinds = allKindsOfHand(ctx);
  const yaku: YakuItem[] = situationalYaku(ctx, true);
  const yakuman: YakumanItem[] = [...situationalYakuman(ctx), ...commonYakuman(ctx, kinds)];
  yaku.push({ name: '七対子', han: 2 });
  if (kinds.every((k) => !isYaochu(k))) yaku.push({ name: '断么九', han: 1 });
  if (kinds.every(isYaochu) && kinds.some((k) => k >= 27) && kinds.some((k) => k < 27)) {
    yaku.push({ name: '混老頭', han: 2 });
  }
  const fi = flushInfo(kinds);
  if (fi.suits.size === 1) yaku.push(fi.honors ? { name: '混一色', han: 3 } : { name: '清一色', han: 6 });
  const melds: [Meld, Meld, Meld, Meld] = [0, 1, 2, 3].map(() => ({
    kind: 'shuntsu',
    open: false,
    yaochu: false,
  })) as [Meld, Meld, Meld, Meld];
  return {
    yaku,
    yakuman,
    fuInput: {
      win: ctx.tsumo ? 'tsumo' : 'ron',
      menzen: true,
      special: 'chiitoi',
      melds,
      pair: 'plain',
      wait: 'tanki',
      ronCompleted: null,
    },
    special: 'chiitoi',
    decomposition: null,
    wait: 'tanki',
  };
}

function evalKokushi(ctx: WinContext): Evaluated {
  const before = ctx.concealed.slice();
  before[ctx.winTile]--;
  const thirteen = YAOCHU_KINDS.every((k) => before[k] === 1);
  return {
    yaku: [],
    yakuman: [
      ...situationalYakuman(ctx),
      thirteen ? { name: '国士無双十三面待ち', multiple: 2 } : { name: '国士無双', multiple: 1 },
    ],
    fuInput: null,
    special: 'kokushi',
    decomposition: null,
    wait: thirteen ? null : 'tanki',
  };
}

function finish(ctx: WinContext, ev: Evaluated, rules: MahjongRules): WinResult | null {
  const kinds = allKindsOfHand(ctx);
  const honba = ctx.honba ?? 0;
  const kyotaku = ctx.kyotaku ?? 0;
  const win = ctx.tsumo ? 'tsumo' : 'ron';
  if (ev.yakuman.length > 0) {
    let multiple = ev.yakuman.reduce((s, y) => s + y.multiple, 0);
    if (!rules.doubleYakuman) multiple = 1;
    const score = calcScore({ dealer: ctx.dealer, win, fu: 0, han: { yakuman: multiple }, honba, kyotaku }, rules);
    if (!score.ok) return null;
    const yakuman = rules.doubleYakuman ? ev.yakuman : ev.yakuman.map((y) => ({ ...y, multiple: 1 }));
    return {
      yaku: [],
      yakuman,
      dora: [],
      han: 0,
      fu: 0,
      fuItems: [],
      fuNotes: [],
      limit: score.limit,
      score,
      decomposition: ev.decomposition,
      wait: ev.wait,
    };
  }
  if (ev.yaku.length === 0 || !ev.fuInput) return null;
  const fu = calcFu(ev.fuInput, rules);
  if (!fu.ok) return null;
  const dora = countDora(ctx, kinds);
  const han = ev.yaku.reduce((s, y) => s + y.han, 0) + dora.reduce((s, y) => s + y.han, 0);
  const score = calcScore({ dealer: ctx.dealer, win, fu: fu.fu, han: Math.min(han, 13), honba, kyotaku }, rules);
  if (!score.ok) return null;
  return {
    yaku: ev.yaku,
    yakuman: [],
    dora,
    han,
    fu: fu.fu,
    fuItems: fu.items,
    fuNotes: fu.notes,
    limit: score.limit,
    score,
    decomposition: ev.decomposition,
    wait: ev.wait,
  };
}

function better(a: WinResult, b: WinResult | null): boolean {
  if (!b) return true;
  if (a.score.basic !== b.score.basic) return a.score.basic > b.score.basic;
  if (a.han !== b.han) return a.han > b.han;
  return a.fu > b.fu;
}

/**
 * 和了を評価する。役が無い（ドラだけ）・形になっていないときは null。
 * 分け方・待ちの取り方が複数あるときは、点数が最も高いものを返す（高点法）
 */
export function evaluateWin(ctx: WinContext): WinResult | null {
  const rules = ctx.rules ?? DEFAULT_RULES;
  const callCount = ctx.calls.length;
  let best: WinResult | null = null;
  const consider = (ev: Evaluated) => {
    const r = finish(ctx, ev, rules);
    if (r && better(r, best)) best = r;
  };
  if (isKokushi(ctx.concealed, callCount)) consider(evalKokushi(ctx));
  if (isChiitoi(ctx.concealed, callCount)) consider(evalChiitoi(ctx));
  for (const d of decompose(ctx.concealed, callCount)) {
    for (const choice of waitChoices(d, ctx.winTile)) consider(evalStandard(ctx, d, choice, rules));
  }
  return best;
}

/** 役の名前の合計（画面の一覧・記録の「最高の和了」に使う） */
export function winTitle(r: WinResult): string {
  if (r.yakuman.length > 0) return r.yakuman.map((y) => y.name).join('・');
  return r.yaku.map((y) => y.name).join('・');
}

/** 役の一覧（ページ本文の表）。喰い下がりは鳴いたときの翻 */
export const YAKU_TABLE: { name: string; han: string; note: string }[] = [
  { name: '立直', han: '1', note: '門前でテンパイを宣言する（1,000点を供託）' },
  { name: '一発', han: '1', note: '立直から1巡以内に和了る（鳴きが入ると消える）' },
  { name: '門前清自摸和', han: '1', note: '門前でツモ和了' },
  { name: '断么九', han: '1', note: '2〜8の数牌だけ（鳴いてもよい）' },
  { name: '平和', han: '1', note: '門前・4面子とも順子・雀頭が役牌でない・両面待ち' },
  { name: '一盃口', han: '1', note: '門前で同じ順子を2組' },
  { name: '役牌', han: '1', note: '白・發・中・場風・自風の刻子（1組ごとに1翻）' },
  { name: '嶺上開花・槍槓・海底摸月・河底撈魚', han: '1', note: '槓のあとのツモ・加槓の牌でロン・最後のツモ・最後の打牌でロン' },
  { name: 'ダブル立直', han: '2', note: '最初の打牌で立直（誰も鳴いていない）' },
  { name: '三色同順', han: '2（鳴き1）', note: '萬子・筒子・索子で同じ数の順子' },
  { name: '一気通貫', han: '2（鳴き1）', note: '同じ色で123・456・789' },
  { name: '混全帯么九', han: '2（鳴き1）', note: 'すべての面子と雀頭に1・9・字牌' },
  { name: '七対子', han: '2', note: '7種類の対子（25符）' },
  { name: '対々和', han: '2', note: '4面子とも刻子' },
  { name: '三暗刻', han: '2', note: '暗刻が3組' },
  { name: '三色同刻', han: '2', note: '萬子・筒子・索子で同じ数の刻子' },
  { name: '三槓子', han: '2', note: '槓子が3組' },
  { name: '小三元', han: '2', note: '三元牌の刻子2組と雀頭' },
  { name: '混老頭', han: '2', note: '1・9・字牌だけ' },
  { name: '二盃口', han: '3', note: '門前で一盃口を2組' },
  { name: '純全帯么九', han: '3（鳴き2）', note: 'すべての面子と雀頭に1・9（字牌なし）' },
  { name: '混一色', han: '3（鳴き2）', note: '1種類の数牌と字牌だけ' },
  { name: '清一色', han: '6（鳴き5）', note: '1種類の数牌だけ' },
  { name: '役満', han: '役満', note: '国士無双・四暗刻・大三元・小四喜・大四喜・字一色・緑一色・清老頭・九蓮宝燈・四槓子・天和・地和' },
];
