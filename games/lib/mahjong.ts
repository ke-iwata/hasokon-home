/**
 * 麻雀（4人打ち・CPU対戦）の卓の進行
 *
 * 仕様: docs/features/game-mahjong-yonin.md
 *
 * 山・配牌・ツモ・打牌・鳴き（チー・ポン・カン）・立直・和了・流局・連荘・終局までを
 * **純関数の状態機械**として持つ。画面（`app/mahjong/Game.tsx`）は入力と描画だけ。
 *
 * - 牌は **ID（0〜135）**で持つ。種類は `id >> 2`（0〜33、`lib/mahjong-yaku.ts`）。
 *   赤ドラありのときは 五萬・五筒・五索 の1枚目（ID 16・52・88）が赤
 * - 山は**局の乱数の種**（`roundSeed`）から作る。同じ種なら同じ山・同じ配牌になる。
 *   途中再開は点数・局・本場・供託と種だけを保存して、ここから作り直す（引き直せない）
 * - 席 0 が自分。CPU の判断は `lib/mahjong-cpu.ts` が `viewFor()`（見えている情報だけ）から行う
 * - 段階A の割り切り：ダブロン・トリロンは頭ハネ（上家優先）、途中流局は九種九牌だけ、
 *   流し満貫・西入は無し。オーラスの親は和了・テンパイで連荘し、トップならそこで終わる
 *
 * 純関数のみ（DOM/React に依存しない）。
 */

import { mulberry32 } from './daily';
import { DEFAULT_RULES, type MahjongRules } from './mahjong-tensu';
import {
  countsOf,
  EAST,
  emptyCounts,
  evaluateWin,
  isAgariShape,
  isOpenCall,
  isYaochu,
  shanten,
  waitingKinds,
  type Call,
  type WinResult,
} from './mahjong-yaku';

// ---------------------------------------------------------------------------
// ルール
// ---------------------------------------------------------------------------

export type GameLength = 'tonpuu' | 'hanchan';

export interface GameRules {
  /** 東風戦（既定）／半荘戦 */
  length: GameLength;
  /** 赤ドラ 各1枚 */
  aka: boolean;
  /** 喰いタン */
  kuitan: boolean;
  /** 飛び（0点未満で終了） */
  tobi: boolean;
  /** 符と点数のルール（tools の `MahjongRules` と同じ選択肢） */
  score: MahjongRules;
}

export const DEFAULT_GAME_RULES: GameRules = {
  length: 'tonpuu',
  aka: true,
  kuitan: true,
  tobi: true,
  score: { ...DEFAULT_RULES },
};

export const START_SCORE = 25000;
/** 30,000点返し（順位だけを出すのでウマ・オカは点数に足さない） */
export const RETURN_SCORE = 30000;
export const TOTAL_TILES = 136;
export const DEAD_WALL = 14;
/** 王牌を除いた山（配牌を含む） */
export const LIVE_WALL = TOTAL_TILES - DEAD_WALL;

export const SEAT_NAMES = ['あなた', '下家', '対面', '上家'] as const;
export const WIND_NAMES = ['東', '南', '西', '北'] as const;

export function kindOf(tile: number): number {
  return tile >> 2;
}

export function isRed(tile: number, rules: GameRules): boolean {
  return rules.aka && (tile === 16 || tile === 52 || tile === 88);
}

// ---------------------------------------------------------------------------
// 状態
// ---------------------------------------------------------------------------

export interface RiverTile {
  tile: number;
  /** 鳴かれて河から無くなった */
  called: boolean;
  /** 立直宣言の牌（横に向ける） */
  riichi: boolean;
}

export interface PlayerState {
  hand: number[];
  calls: Call[];
  river: RiverTile[];
  score: number;
  riichi: boolean;
  doubleRiichi: boolean;
  ippatsu: boolean;
  /** 同巡内のフリテン（自分が次に打つまで） */
  tempFuriten: boolean;
  /** 立直後の見逃し（その局のあいだ続く） */
  riichiFuriten: boolean;
}

export type Phase = 'discard' | 'calls' | 'roundEnd' | 'gameEnd';

export interface CallOffer {
  seat: number;
  ron: boolean;
  pon: boolean;
  minkan: boolean;
  /** チーに使える手牌2枚の組（牌ID） */
  chi: [number, number][];
}

export type CallResponse =
  | { type: 'pass' }
  | { type: 'ron' }
  | { type: 'pon' }
  | { type: 'minkan' }
  | { type: 'chi'; tiles: [number, number] };

export interface Pending {
  seat: number;
  tile: number;
  riichi: boolean;
  /** 加槓の牌（槍槓だけを受け付ける） */
  kakan: boolean;
}

export interface WinRecord {
  seat: number;
  /** ロンされた席（ツモは null） */
  from: number | null;
  win: WinResult;
  /** 和了った手（鳴きを除く手牌・和了牌を含む） */
  hand: number[];
  calls: Call[];
  winTile: number;
}

export interface RoundResult {
  kind: 'ron' | 'tsumo' | 'draw' | 'kyuushu';
  wins: WinRecord[];
  /** 点数の増減（席順） */
  deltas: number[];
  /** 流局のテンパイ */
  tenpai: boolean[];
  doraIndicators: number[];
  uraIndicators: number[];
}

export interface MahjongState {
  rules: GameRules;
  /** 0〜3 東1〜東4、4〜7 南1〜南4 */
  roundIndex: number;
  dealer: number;
  /** 起家（東1局の親） */
  startDealer: number;
  honba: number;
  /** 供託のリーチ棒（本数） */
  kyotaku: number;
  roundSeed: number;
  wall: number[];
  /** 次にツモる山の位置 */
  drawPos: number;
  kanCount: number;
  players: PlayerState[];
  turn: number;
  phase: Phase;
  /** いまの手番の人がツモった牌（鳴いたあとの打牌では null） */
  drawn: number | null;
  /** 嶺上牌をツモった直後 */
  afterKan: boolean;
  /** この局で誰かが鳴いたか・槓をしたか（暗槓を含む。ダブル立直・天和・地和・九種九牌の条件） */
  callMade: boolean;
  /** 鳴いた直後に打てない牌の種類（喰い替え） */
  kuikae: number[];
  pending: Pending | null;
  offers: CallOffer[];
  responses: (CallResponse | null)[];
  result: RoundResult | null;
  /** 何手目か（CPU の乱数・画面の更新の目印） */
  step: number;
}

/** 局の再開に保存する中身（山の中身は保存しない） */
export interface ResumeData {
  rules: GameRules;
  roundIndex: number;
  dealer: number;
  startDealer: number;
  honba: number;
  kyotaku: number;
  scores: number[];
  roundSeed: number;
}

// ---------------------------------------------------------------------------
// 山
// ---------------------------------------------------------------------------

/** 種から136枚の山を作る（Fisher–Yates） */
export function buildWall(seed: number): number[] {
  const rng = mulberry32(seed);
  const wall = Array.from({ length: TOTAL_TILES }, (_, i) => i);
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [wall[i], wall[j]] = [wall[j], wall[i]];
  }
  return wall;
}

/** 残りのツモ（王牌を除く。槓のたびに海底が1枚手前に来る） */
export function remaining(s: MahjongState): number {
  return LIVE_WALL - s.kanCount - s.drawPos;
}

/** 表になっているドラ表示牌（牌ID） */
export function doraIndicatorTiles(s: MahjongState): number[] {
  const out: number[] = [];
  for (let i = 0; i <= s.kanCount && i < 5; i++) out.push(s.wall[LIVE_WALL + 4 + i * 2]);
  return out;
}

export function uraIndicatorTiles(s: MahjongState): number[] {
  const out: number[] = [];
  for (let i = 0; i <= s.kanCount && i < 5; i++) out.push(s.wall[LIVE_WALL + 5 + i * 2]);
  return out;
}

export function seatWind(s: MahjongState, seat: number): number {
  return EAST + ((seat - s.dealer + 4) % 4);
}

export function roundWind(s: MahjongState): number {
  return EAST + Math.floor(s.roundIndex / 4);
}

/** 「東1局」 */
export function roundLabel(s: Pick<MahjongState, 'roundIndex'>): string {
  return `${WIND_NAMES[Math.floor(s.roundIndex / 4)]}${(s.roundIndex % 4) + 1}局`;
}

function sortHand(hand: number[]): number[] {
  return hand.slice().sort((a, b) => a - b);
}

function newPlayer(score: number): PlayerState {
  return {
    hand: [],
    calls: [],
    river: [],
    score,
    riichi: false,
    doubleRiichi: false,
    ippatsu: false,
    tempFuriten: false,
    riichiFuriten: false,
  };
}

// ---------------------------------------------------------------------------
// 対局の始まりと局の始まり
// ---------------------------------------------------------------------------

/** 局を配る。親が1枚ツモって打牌を待つところまで進める */
export function startRound(data: ResumeData): MahjongState {
  const wall = buildWall(data.roundSeed);
  const players = data.scores.map((sc) => newPlayer(sc));
  let pos = 0;
  for (let n = 0; n < 13; n++) {
    for (let i = 0; i < 4; i++) {
      players[(data.dealer + i) % 4].hand.push(wall[pos++]);
    }
  }
  const s: MahjongState = {
    rules: data.rules,
    roundIndex: data.roundIndex,
    dealer: data.dealer,
    startDealer: data.startDealer,
    honba: data.honba,
    kyotaku: data.kyotaku,
    roundSeed: data.roundSeed,
    wall,
    drawPos: pos,
    kanCount: 0,
    players,
    turn: data.dealer,
    phase: 'discard',
    drawn: null,
    afterKan: false,
    callMade: false,
    kuikae: [],
    pending: null,
    offers: [],
    responses: [null, null, null, null],
    result: null,
    step: 0,
  };
  for (const p of players) p.hand = sortHand(p.hand);
  return drawFor(s, data.dealer);
}

/** 新しい対局。起家は種から決める（同じ種なら同じ起家） */
export function newGame(rules: GameRules, seed: number, roundSeed: number = seed): MahjongState {
  const startDealer = Math.floor(mulberry32(seed ^ 0x9e3779b9)() * 4);
  return startRound({
    rules,
    roundIndex: 0,
    dealer: startDealer,
    startDealer,
    honba: 0,
    kyotaku: 0,
    scores: [START_SCORE, START_SCORE, START_SCORE, START_SCORE],
    roundSeed,
  });
}

/** 局の始まりの保存用の中身 */
export function resumeDataOf(s: MahjongState): ResumeData {
  return {
    rules: s.rules,
    roundIndex: s.roundIndex,
    dealer: s.dealer,
    startDealer: s.startDealer,
    honba: s.honba,
    kyotaku: s.kyotaku,
    scores: s.players.map((p) => p.score),
    roundSeed: s.roundSeed,
  };
}

/** 保存された値を読む。壊れていたら null（新しい対局を始める） */
export function parseResume(raw: unknown): ResumeData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const int = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
  if (!int(r.roundIndex, 0, 7) || !int(r.dealer, 0, 3) || !int(r.startDealer, 0, 3)) return null;
  if (!int(r.honba, 0, 99) || !int(r.kyotaku, 0, 99) || !int(r.roundSeed, 0, 0xffffffff)) return null;
  if (!Array.isArray(r.scores) || r.scores.length !== 4 || !r.scores.every((v) => int(v, -1000000, 1000000))) {
    return null;
  }
  const rr = (r.rules ?? {}) as Record<string, unknown>;
  const sc = (rr.score ?? {}) as Record<string, unknown>;
  const rules: GameRules = {
    length: rr.length === 'hanchan' ? 'hanchan' : 'tonpuu',
    aka: typeof rr.aka === 'boolean' ? rr.aka : DEFAULT_GAME_RULES.aka,
    kuitan: typeof rr.kuitan === 'boolean' ? rr.kuitan : DEFAULT_GAME_RULES.kuitan,
    tobi: typeof rr.tobi === 'boolean' ? rr.tobi : DEFAULT_GAME_RULES.tobi,
    score: {
      kiriageMangan: typeof sc.kiriageMangan === 'boolean' ? sc.kiriageMangan : DEFAULT_RULES.kiriageMangan,
      renpuFu: sc.renpuFu === 4 ? 4 : 2,
      kazoeYakuman: typeof sc.kazoeYakuman === 'boolean' ? sc.kazoeYakuman : DEFAULT_RULES.kazoeYakuman,
      doubleYakuman: typeof sc.doubleYakuman === 'boolean' ? sc.doubleYakuman : DEFAULT_RULES.doubleYakuman,
    },
  };
  return {
    rules,
    roundIndex: r.roundIndex as number,
    dealer: r.dealer as number,
    startDealer: r.startDealer as number,
    honba: r.honba as number,
    kyotaku: r.kyotaku as number,
    scores: (r.scores as number[]).slice(),
    roundSeed: r.roundSeed as number,
  };
}

// ---------------------------------------------------------------------------
// 手の判定
// ---------------------------------------------------------------------------

function clone(s: MahjongState): MahjongState {
  return {
    ...s,
    players: s.players.map((p) => ({
      ...p,
      hand: p.hand.slice(),
      calls: p.calls.map((c) => ({ ...c, tiles: c.tiles.slice() })),
      river: p.river.map((r) => ({ ...r })),
    })),
    kuikae: s.kuikae.slice(),
    offers: s.offers.map((o) => ({ ...o, chi: o.chi.map((c) => [c[0], c[1]] as [number, number]) })),
    responses: s.responses.slice(),
    step: s.step + 1,
  };
}

export function handCounts(hand: readonly number[]): number[] {
  return countsOf(hand.map(kindOf));
}

export function isMenzen(p: PlayerState): boolean {
  return p.calls.every((c) => !isOpenCall(c));
}

function akaCountOf(p: PlayerState, extra: number | null, rules: GameRules): number {
  let n = 0;
  for (const t of p.hand) if (isRed(t, rules)) n++;
  for (const c of p.calls) for (const t of c.tiles) if (isRed(t, rules)) n++;
  if (extra !== null && isRed(extra, rules)) n++;
  return n;
}

/** 13枚の手の待ち（種類） */
export function waitsOf(p: PlayerState): number[] {
  return waitingKinds(handCounts(p.hand), p.calls.length);
}

/** フリテンか（自分の河に待ちがある・同巡内・立直後の見逃し） */
export function isFuriten(p: PlayerState): boolean {
  if (p.tempFuriten || p.riichiFuriten) return true;
  const waits = waitsOf(p);
  return p.river.some((r) => waits.includes(kindOf(r.tile)));
}

interface WinFlags {
  tsumo: boolean;
  chankan?: boolean;
}

function winFor(s: MahjongState, seat: number, winTile: number, flags: WinFlags): WinResult | null {
  const p = s.players[seat];
  const handTiles = flags.tsumo ? p.hand : [...p.hand, winTile];
  const last = remaining(s) === 0;
  const firstTurn = !s.callMade && p.river.length === 0;
  return evaluateWin({
    concealed: handCounts(handTiles),
    calls: p.calls,
    winTile: kindOf(winTile),
    tsumo: flags.tsumo,
    seatWind: seatWind(s, seat),
    roundWind: roundWind(s),
    dealer: seat === s.dealer,
    riichi: p.riichi,
    doubleRiichi: p.doubleRiichi,
    ippatsu: p.ippatsu,
    haitei: flags.tsumo && last && !s.afterKan,
    houtei: !flags.tsumo && last && !flags.chankan,
    rinshan: flags.tsumo && s.afterKan,
    chankan: flags.chankan,
    tenhou: flags.tsumo && firstTurn && seat === s.dealer,
    chiihou: flags.tsumo && firstTurn && seat !== s.dealer,
    doraIndicators: doraIndicatorTiles(s).map(kindOf),
    uraIndicators: uraIndicatorTiles(s).map(kindOf),
    akaCount: akaCountOf(p, flags.tsumo ? null : winTile, s.rules),
    honba: s.honba,
    kyotaku: s.kyotaku,
    kuitan: s.rules.kuitan,
    rules: s.rules.score,
  });
}

/** いまの手番でツモ和了できるならその評価（役が無ければ null） */
export function tsumoWin(s: MahjongState): WinResult | null {
  if (s.phase !== 'discard' || s.drawn === null) return null;
  return winFor(s, s.turn, s.drawn, { tsumo: true });
}

/** この牌でロンしたときの評価（フリテンは見ない） */
export function ronWin(s: MahjongState, seat: number, tile: number, chankan = false): WinResult | null {
  return winFor(s, seat, tile, { tsumo: false, chankan });
}

/** 立直できる打牌（牌ID）。立直できないなら空 */
export function riichiDiscards(s: MahjongState): number[] {
  if (s.phase !== 'discard') return [];
  const p = s.players[s.turn];
  if (p.riichi || !isMenzen(p) || p.score < 1000 || remaining(s) < 4) return [];
  const out: number[] = [];
  const counts = handCounts(p.hand);
  for (const t of p.hand) {
    const k = kindOf(t);
    counts[k]--;
    if (shanten(counts, p.calls.length) === 0) out.push(t);
    counts[k]++;
  }
  return out;
}

/** 打てる牌（立直後はツモ牌だけ・鳴いた直後は喰い替えの牌を除く） */
export function legalDiscards(s: MahjongState): number[] {
  if (s.phase !== 'discard') return [];
  const p = s.players[s.turn];
  if (p.riichi && s.drawn !== null) return [s.drawn];
  const ok = p.hand.filter((t) => !s.kuikae.includes(kindOf(t)));
  return ok.length > 0 ? ok : p.hand.slice();
}

/** 暗槓・加槓できる牌の種類 */
export function kanOptions(s: MahjongState): { ankan: number[]; kakan: number[] } {
  if (s.phase !== 'discard' || s.drawn === null || remaining(s) === 0 || s.kanCount >= 4) {
    return { ankan: [], kakan: [] };
  }
  const p = s.players[s.turn];
  if (p.riichi) return { ankan: [], kakan: [] };
  const counts = handCounts(p.hand);
  const ankan: number[] = [];
  counts.forEach((n, k) => {
    if (n === 4) ankan.push(k);
  });
  const kakan = p.calls.filter((c) => c.type === 'pon' && counts[c.kind] > 0).map((c) => c.kind);
  return { ankan, kakan };
}

/** 九種九牌を宣言できるか（最初のツモ・誰も鳴いていない・么九牌が9種以上） */
export function canKyuushu(s: MahjongState): boolean {
  if (s.phase !== 'discard' || s.drawn === null || s.callMade) return false;
  const p = s.players[s.turn];
  if (p.river.length > 0) return false;
  const counts = handCounts(p.hand);
  let kinds = 0;
  counts.forEach((n, k) => {
    if (n > 0 && isYaochu(k)) kinds++;
  });
  return kinds >= 9;
}

// ---------------------------------------------------------------------------
// ツモ
// ---------------------------------------------------------------------------

function drawFor(s: MahjongState, seat: number): MahjongState {
  if (remaining(s) <= 0) return exhaustiveDraw(s);
  const tile = s.wall[s.drawPos];
  s.drawPos++;
  const p = s.players[seat];
  p.hand = sortHand([...p.hand, tile]);
  s.turn = seat;
  s.drawn = tile;
  s.phase = 'discard';
  s.afterKan = false;
  s.kuikae = [];
  return s;
}

function drawRinshan(s: MahjongState, seat: number): MahjongState {
  const tile = s.wall[LIVE_WALL + s.kanCount];
  s.kanCount++;
  const p = s.players[seat];
  p.hand = sortHand([...p.hand, tile]);
  s.turn = seat;
  s.drawn = tile;
  s.phase = 'discard';
  s.afterKan = true;
  s.kuikae = [];
  return s;
}

// ---------------------------------------------------------------------------
// 打牌と鳴き
// ---------------------------------------------------------------------------

function chiOptions(hand: number[], tileKind: number): [number, number][] {
  if (tileKind >= 27) return [];
  const r = tileKind % 9;
  const byKind = new Map<number, number>();
  for (const t of hand) {
    const k = kindOf(t);
    // 同じ種類は1枚目（赤でないほうを優先して残すため、IDの大きいほう）を使う
    const prev = byKind.get(k);
    if (prev === undefined || t > prev) byKind.set(k, t);
  }
  const out: [number, number][] = [];
  const pairs: [number, number][] = [];
  if (r >= 2) pairs.push([tileKind - 2, tileKind - 1]);
  if (r >= 1 && r <= 7) pairs.push([tileKind - 1, tileKind + 1]);
  if (r <= 6) pairs.push([tileKind + 1, tileKind + 2]);
  for (const [a, b] of pairs) {
    const ta = byKind.get(a);
    const tb = byKind.get(b);
    if (ta !== undefined && tb !== undefined) out.push([ta, tb]);
  }
  return out;
}

function computeOffers(s: MahjongState, from: number, tile: number, kakan: boolean): CallOffer[] {
  const offers: CallOffer[] = [];
  const k = kindOf(tile);
  const last = remaining(s) === 0;
  for (let i = 1; i < 4; i++) {
    const seat = (from + i) % 4;
    const p = s.players[seat];
    // 先に「この牌で形になるか」だけを見る（待ちを全部数えるのは重いので、形になるときだけ）
    const counts = handCounts(p.hand);
    counts[k]++;
    const ron = isAgariShape(counts, p.calls.length) && !isFuriten(p) && ronWin(s, seat, tile, kakan) !== null;
    let pon = false;
    let minkan = false;
    let chi: [number, number][] = [];
    if (!kakan && !last && !p.riichi) {
      const n = p.hand.filter((t) => kindOf(t) === k).length;
      pon = n >= 2;
      minkan = n >= 3 && s.kanCount < 4;
      if (i === 1) chi = chiOptions(p.hand, k);
    }
    if (ron || pon || minkan || chi.length > 0) offers.push({ seat, ron, pon, minkan, chi });
  }
  return offers;
}

/** 打牌する。`riichi` は立直の宣言（`riichiDiscards` に入っている牌だけ） */
export function discard(s0: MahjongState, tile: number, riichi = false): MahjongState {
  if (s0.phase !== 'discard') throw new Error('打牌の番ではありません');
  if (!legalDiscards(s0).includes(tile)) throw new Error('その牌は打てません');
  if (riichi && !riichiDiscards(s0).includes(tile)) throw new Error('その牌では立直できません');
  const s = clone(s0);
  const seat = s.turn;
  const p = s.players[seat];
  if (p.riichi) p.ippatsu = false;
  p.tempFuriten = false;
  p.hand = p.hand.filter((t) => t !== tile);
  p.river.push({ tile, called: false, riichi });
  s.drawn = null;
  s.afterKan = false;
  s.kuikae = [];
  return openCallWindow(s, { seat, tile, riichi, kakan: false });
}

function openCallWindow(s: MahjongState, pending: Pending): MahjongState {
  s.pending = pending;
  s.offers = computeOffers(s, pending.seat, pending.tile, pending.kakan);
  s.responses = [null, null, null, null];
  if (s.offers.length === 0) return resolveCalls(s);
  s.phase = 'calls';
  return s;
}

/** 鳴き・ロンの返事。全員が返事をしたら解決する */
export function respond(s0: MahjongState, seat: number, response: CallResponse): MahjongState {
  if (s0.phase !== 'calls') throw new Error('鳴きの確認中ではありません');
  const offer = s0.offers.find((o) => o.seat === seat);
  if (!offer) throw new Error('その席には確認がありません');
  if (response.type === 'ron' && !offer.ron) throw new Error('ロンできません');
  if (response.type === 'pon' && !offer.pon) throw new Error('ポンできません');
  if (response.type === 'minkan' && !offer.minkan) throw new Error('カンできません');
  if (
    response.type === 'chi' &&
    !offer.chi.some((c) => c[0] === response.tiles[0] && c[1] === response.tiles[1])
  ) {
    throw new Error('チーできません');
  }
  const s = clone(s0);
  s.responses[seat] = response;
  if (s.offers.every((o) => s.responses[o.seat] !== null)) return resolveCalls(s);
  return s;
}

/** 返事を待っている席 */
export function awaitingSeats(s: MahjongState): number[] {
  if (s.phase !== 'calls') return [];
  return s.offers.filter((o) => s.responses[o.seat] === null).map((o) => o.seat);
}

function applyRiichiStick(s: MahjongState, pending: Pending): void {
  if (!pending.riichi) return;
  const p = s.players[pending.seat];
  p.riichi = true;
  p.doubleRiichi = !s.callMade && p.river.length === 1;
  p.ippatsu = true;
  p.score -= 1000;
  s.kyotaku++;
}

function resolveCalls(s: MahjongState): MahjongState {
  const pending = s.pending as Pending;
  const order = [1, 2, 3].map((i) => (pending.seat + i) % 4);
  // 見逃しのフリテン
  for (const o of s.offers) {
    const r = s.responses[o.seat];
    if (o.ron && r && r.type !== 'ron') {
      const p = s.players[o.seat];
      if (p.riichi) p.riichiFuriten = true;
      else p.tempFuriten = true;
    }
  }
  // ロン（頭ハネ：打った人の下家から順に、最初の1人だけ）
  const ronSeat = order.find((seat) => s.responses[seat]?.type === 'ron');
  if (ronSeat !== undefined) return finishRon(s, ronSeat, pending);

  if (pending.kakan) {
    // 槍槓が無ければ加槓を成立させて嶺上牌をツモる
    s.pending = null;
    s.offers = [];
    for (const p of s.players) p.ippatsu = false;
    return drawRinshan(s, pending.seat);
  }

  applyRiichiStick(s, pending);
  const caller =
    order.find((seat) => s.responses[seat]?.type === 'pon' || s.responses[seat]?.type === 'minkan') ??
    order.find((seat) => s.responses[seat]?.type === 'chi');
  s.pending = null;
  const responses = s.responses;
  s.offers = [];
  s.responses = [null, null, null, null];
  if (caller === undefined) {
    return drawFor(s, (pending.seat + 1) % 4);
  }
  const r = responses[caller] as CallResponse;
  const discarder = s.players[pending.seat];
  discarder.river[discarder.river.length - 1].called = true;
  for (const p of s.players) p.ippatsu = false;
  s.callMade = true;
  const p = s.players[caller];
  const k = kindOf(pending.tile);
  if (r.type === 'chi') {
    p.hand = p.hand.filter((t) => t !== r.tiles[0] && t !== r.tiles[1]);
    const tiles = [pending.tile, ...r.tiles];
    p.calls.push({ type: 'chi', kind: Math.min(...tiles.map(kindOf)), from: pending.seat, tiles });
    s.turn = caller;
    s.drawn = null;
    s.phase = 'discard';
    // 喰い替え：鳴いた牌と同じ種類は打てない
    s.kuikae = [k];
    return s;
  }
  const need = r.type === 'pon' ? 2 : 3;
  const used = p.hand.filter((t) => kindOf(t) === k).sort((a, b) => b - a).slice(0, need);
  p.hand = p.hand.filter((t) => !used.includes(t));
  p.calls.push({ type: r.type === 'pon' ? 'pon' : 'minkan', kind: k, from: pending.seat, tiles: [pending.tile, ...used] });
  if (r.type === 'minkan') return drawRinshan(s, caller);
  s.turn = caller;
  s.drawn = null;
  s.phase = 'discard';
  s.kuikae = [k];
  return s;
}

/** 暗槓・加槓 */
export function declareKan(s0: MahjongState, kind: number): MahjongState {
  const opts = kanOptions(s0);
  const s = clone(s0);
  const seat = s.turn;
  const p = s.players[seat];
  if (opts.ankan.includes(kind)) {
    const tiles = p.hand.filter((t) => kindOf(t) === kind);
    p.hand = p.hand.filter((t) => kindOf(t) !== kind);
    p.calls.push({ type: 'ankan', kind, from: seat, tiles });
    for (const q of s.players) q.ippatsu = false;
    // 暗槓でも、入ったあとは天和・地和・ダブル立直・九種九牌が成立しない
    s.callMade = true;
    s.drawn = null;
    return drawRinshan(s, seat);
  }
  if (opts.kakan.includes(kind)) {
    const tile = p.hand.find((t) => kindOf(t) === kind) as number;
    p.hand = p.hand.filter((t) => t !== tile);
    const call = p.calls.find((c) => c.type === 'pon' && c.kind === kind) as Call;
    call.type = 'kakan';
    call.tiles.push(tile);
    s.drawn = null;
    return openCallWindow(s, { seat, tile, riichi: false, kakan: true });
  }
  throw new Error('その牌では槓できません');
}

// ---------------------------------------------------------------------------
// 局の終わり
// ---------------------------------------------------------------------------

function roundEnd(s: MahjongState, result: RoundResult): MahjongState {
  result.deltas.forEach((d, i) => {
    s.players[i].score += d;
  });
  s.result = result;
  s.phase = 'roundEnd';
  s.pending = null;
  s.offers = [];
  s.responses = [null, null, null, null];
  return s;
}

function finishRon(s: MahjongState, seat: number, pending: Pending): MahjongState {
  const win = ronWin(s, seat, pending.tile, pending.kakan) as WinResult;
  const p = s.players[seat];
  const deltas = [0, 0, 0, 0];
  const pay = (win.score.ron as number) + win.score.honbaBonus;
  deltas[pending.seat] -= pay;
  deltas[seat] += win.score.total;
  s.kyotaku = 0;
  return roundEnd(s, {
    kind: 'ron',
    wins: [
      {
        seat,
        from: pending.seat,
        win,
        hand: sortHand([...p.hand, pending.tile]),
        calls: p.calls,
        winTile: pending.tile,
      },
    ],
    deltas,
    tenpai: [false, false, false, false],
    doraIndicators: doraIndicatorTiles(s),
    uraIndicators: uraIndicatorTiles(s),
  });
}

/** ツモ和了 */
export function declareTsumo(s0: MahjongState): MahjongState {
  const win = tsumoWin(s0);
  if (!win) throw new Error('ツモ和了できません');
  const s = clone(s0);
  const seat = s.turn;
  const p = s.players[seat];
  const deltas = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    if (i === seat) continue;
    const pays = seat === s.dealer ? win.score.payKo : i === s.dealer ? win.score.payOya : win.score.payKo;
    deltas[i] -= pays as number;
  }
  deltas[seat] += win.score.total;
  s.kyotaku = 0;
  return roundEnd(s, {
    kind: 'tsumo',
    wins: [{ seat, from: null, win, hand: p.hand.slice(), calls: p.calls, winTile: s.drawn as number }],
    deltas,
    tenpai: [false, false, false, false],
    doraIndicators: doraIndicatorTiles(s),
    uraIndicators: uraIndicatorTiles(s),
  });
}

/** 九種九牌（途中流局） */
export function declareKyuushu(s0: MahjongState): MahjongState {
  if (!canKyuushu(s0)) throw new Error('九種九牌ではありません');
  const s = clone(s0);
  return roundEnd(s, {
    kind: 'kyuushu',
    wins: [],
    deltas: [0, 0, 0, 0],
    tenpai: [false, false, false, false],
    doraIndicators: doraIndicatorTiles(s),
    uraIndicators: [],
  });
}

/** 13枚の手がテンパイか（役の有無は問わない・形式テンパイ） */
export function isTenpai(p: PlayerState): boolean {
  return shanten(handCounts(p.hand), p.calls.length) === 0;
}

function exhaustiveDraw(s: MahjongState): MahjongState {
  const tenpai = s.players.map(isTenpai);
  const n = tenpai.filter(Boolean).length;
  const deltas = [0, 0, 0, 0];
  if (n > 0 && n < 4) {
    tenpai.forEach((t, i) => {
      deltas[i] = t ? 3000 / n : -3000 / (4 - n);
    });
  }
  return roundEnd(s, {
    kind: 'draw',
    wins: [],
    deltas,
    tenpai,
    doraIndicators: doraIndicatorTiles(s),
    uraIndicators: [],
  });
}

// ---------------------------------------------------------------------------
// 次の局・終局
// ---------------------------------------------------------------------------

/** 順位（0 が1位）。同点は起家に近い席が上 */
export function ranking(scores: readonly number[], startDealer: number): number[] {
  const seats = [0, 1, 2, 3].sort((a, b) => {
    if (scores[b] !== scores[a]) return scores[b] - scores[a];
    return ((a - startDealer + 4) % 4) - ((b - startDealer + 4) % 4);
  });
  const rank = [0, 0, 0, 0];
  seats.forEach((seat, i) => {
    rank[seat] = i;
  });
  return rank;
}

export function lastRoundIndex(rules: GameRules): number {
  return rules.length === 'hanchan' ? 7 : 3;
}

/**
 * 局の結果から次の局の状態（の保存用の中身）を出す。終局なら null。
 * 新しい局の種は呼ぶ側が決めて渡す（決めたらすぐ保存する）
 */
export function nextRoundData(s: MahjongState, nextSeed: number): ResumeData | null {
  if (s.phase !== 'roundEnd' || !s.result) throw new Error('局が終わっていません');
  const r = s.result;
  const scores = s.players.map((p) => p.score);
  const dealerWon = r.wins.some((w) => w.seat === s.dealer);
  const dealerKeeps = dealerWon || r.kind === 'kyuushu' || (r.kind === 'draw' && r.tenpai[s.dealer]);
  const honba = dealerWon || r.kind === 'draw' || r.kind === 'kyuushu' ? s.honba + 1 : 0;
  if (s.rules.tobi && scores.some((sc) => sc < 0)) return null;
  const last = lastRoundIndex(s.rules);
  if (s.roundIndex >= last) {
    if (!dealerKeeps) return null;
    // オーラスの親が連荘してもトップならそこで終わる（和了止め・テンパイ止め）
    if (r.kind !== 'kyuushu' && ranking(scores, s.startDealer)[s.dealer] === 0) return null;
  }
  return {
    rules: s.rules,
    roundIndex: dealerKeeps ? s.roundIndex : s.roundIndex + 1,
    dealer: dealerKeeps ? s.dealer : (s.dealer + 1) % 4,
    startDealer: s.startDealer,
    honba,
    kyotaku: s.kyotaku,
    scores,
    roundSeed: nextSeed >>> 0,
  };
}

export interface FinalResult {
  scores: number[];
  /** 0 が1位 */
  rank: number[];
}

/** 終局。残った供託は1位が受け取る */
export function finalResult(s: MahjongState): FinalResult {
  const scores = s.players.map((p) => p.score);
  const rank = ranking(scores, s.startDealer);
  const top = rank.indexOf(0);
  scores[top] += s.kyotaku * 1000;
  return { scores, rank };
}

/** 終局の状態にする（画面の出し分け用） */
export function toGameEnd(s0: MahjongState): MahjongState {
  const s = clone(s0);
  const fin = finalResult(s);
  fin.scores.forEach((sc, i) => {
    s.players[i].score = sc;
  });
  s.kyotaku = 0;
  s.phase = 'gameEnd';
  return s;
}

// ---------------------------------------------------------------------------
// 見えている情報
// ---------------------------------------------------------------------------

/** CPU に渡す、その席から見えている情報だけの写し（他家の手牌・山を含まない） */
export interface PlayerView {
  seat: number;
  hand: number[];
  drawn: number | null;
  /** 全員の鳴き（席順） */
  calls: Call[][];
  rivers: RiverTile[][];
  riichi: boolean[];
  scores: number[];
  doraIndicators: number[];
  seatWind: number;
  roundWind: number;
  dealer: number;
  remaining: number;
  rules: GameRules;
}

export function viewFor(s: MahjongState, seat: number): PlayerView {
  return {
    seat,
    hand: s.players[seat].hand.slice(),
    drawn: s.turn === seat ? s.drawn : null,
    calls: s.players.map((p) => p.calls.map((c) => ({ ...c, tiles: c.tiles.slice() }))),
    rivers: s.players.map((p) => p.river.map((r) => ({ ...r }))),
    riichi: s.players.map((p) => p.riichi),
    scores: s.players.map((p) => p.score),
    doraIndicators: doraIndicatorTiles(s),
    seatWind: seatWind(s, seat),
    roundWind: roundWind(s),
    dealer: s.dealer,
    remaining: remaining(s),
    rules: s.rules,
  };
}

/** その席から見えている牌の枚数（種類ごと）。受け入れの残り枚数に使う */
export function visibleCounts(v: PlayerView): number[] {
  const c = emptyCounts();
  for (const t of v.hand) c[kindOf(t)]++;
  for (const river of v.rivers) for (const r of river) if (!r.called) c[kindOf(r.tile)]++;
  for (const calls of v.calls) for (const call of calls) for (const t of call.tiles) c[kindOf(t)]++;
  for (const t of v.doraIndicators) c[kindOf(t)]++;
  return c;
}

/** 点数の合計（供託込み）。不変条件のテストに使う */
export function totalPoints(s: MahjongState): number {
  return s.players.reduce((sum, p) => sum + p.score, 0) + s.kyotaku * 1000;
}
