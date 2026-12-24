/**
 * 麻雀（4人打ち）の CPU
 *
 * 仕様: docs/features/game-mahjong-yonin.md の「CPU」
 *
 * - **見えている情報（`PlayerView`）だけで決める。** 他家の手牌・山は渡さない
 *   （`viewFor()` が作る写しに入っていないことを tests/mahjong-cpu.test.ts が確かめる）
 * - 乱数は注入する（`rng`）。同じ種なら同じ打牌になる
 * - かんたん：シャンテン数を下げる打牌だけ（同じなら乱数）。鳴かない・立直は即
 * - ふつう：シャンテン数が同じなら受け入れ枚数が最大の打牌。役牌の鳴き・
 *   断么九で進む鳴き。他家の立直に対しては、遠い手なら現物→スジの順にオリる
 * - つよい：ふつう＋ドラ・赤ドラ・役牌の対子を残す。押し引きは自分のシャンテン数と
 *   立直者の数・親かどうかで決める
 * - 1打の思考は 50ms 以内（Worker を使わない軽さ）
 * - 段階A の CPU は槓をしない（明槓・暗槓・加槓は人だけ）
 */

import {
  awaitingSeats,
  canKyuushu,
  declareKyuushu,
  declareTsumo,
  discard,
  isRed,
  kindOf,
  legalDiscards,
  respond,
  riichiDiscards,
  tsumoWin,
  viewFor,
  visibleCounts,
  type CallOffer,
  type CallResponse,
  type MahjongState,
  type PlayerView,
} from './mahjong';
import {
  countsOf,
  doraFromIndicator,
  HAKU,
  isOpenCall,
  isYaochu,
  shanten,
  ukeire,
} from './mahjong-yaku';

export type CpuLevel = 'easy' | 'normal' | 'hard';

export const CPU_LEVELS: Record<CpuLevel, { label: string }> = {
  easy: { label: 'かんたん' },
  normal: { label: 'ふつう' },
  hard: { label: 'つよい' },
};

export interface DiscardChoice {
  tile: number;
  riichi: boolean;
}

function kindsOfHand(hand: readonly number[]): number[] {
  return hand.map(kindOf);
}

function isYakuhai(k: number, v: PlayerView): boolean {
  return k >= HAKU || k === v.seatWind || k === v.roundWind;
}

/** 立直者から見た安全度（大きいほど安全）。現物 3・スジ 2・字牌の見え3枚以上 2・その他 0 */
export function safety(v: PlayerView, kind: number): number {
  const riichiSeats = v.riichi.map((r, i) => (r && i !== v.seat ? i : -1)).filter((i) => i >= 0);
  if (riichiSeats.length === 0) return 3;
  const visible = visibleCounts(v);
  let worst = 3;
  for (const seat of riichiSeats) {
    const river = v.rivers[seat].map((r) => kindOf(r.tile));
    let s = 0;
    if (river.includes(kind)) s = 3;
    else if (kind >= 27) s = visible[kind] >= 3 ? 2 : 1;
    else {
      const r = kind % 9;
      const suji = (d: number) => river.includes(kind + d);
      const sujiSafe = r <= 2 ? suji(3) : r >= 6 ? suji(-3) : suji(3) && suji(-3);
      s = sujiSafe ? 2 : 0;
    }
    worst = Math.min(worst, s);
  }
  return worst;
}

function doraValue(v: PlayerView, tile: number): number {
  const k = kindOf(tile);
  let n = isRed(tile, v.rules) ? 1 : 0;
  for (const ind of v.doraIndicators) if (doraFromIndicator(kindOf(ind)) === k) n++;
  return n;
}

/** 打牌を選ぶ。`legal` は打てる牌、`riichiOk` は立直できる打牌（`lib/mahjong.ts` が出す） */
export function chooseDiscard(
  v: PlayerView,
  legal: readonly number[],
  riichiOk: readonly number[],
  level: CpuLevel,
  rng: () => number,
): DiscardChoice {
  if (legal.length === 1) return { tile: legal[0], riichi: riichiOk.includes(legal[0]) };
  const callCount = v.calls[v.seat].length;
  const counts = countsOf(kindsOfHand(v.hand));
  const visible = visibleCounts(v);
  const menzen = v.calls[v.seat].every((c) => !isOpenCall(c));
  const othersRiichi = v.riichi.filter((r, i) => r && i !== v.seat).length;

  // 種類ごとに1回だけ評価する（同じ種類は赤でないほうを打つ）
  const byKind = new Map<number, number>();
  for (const t of legal) {
    const k = kindOf(t);
    const prev = byKind.get(k);
    if (prev === undefined || (isRed(prev, v.rules) && !isRed(t, v.rules))) byKind.set(k, t);
  }

  const scored = [...byKind.entries()].map(([k, tile]) => {
    counts[k]--;
    const sh = shanten(counts, callCount);
    const uk = level === 'easy' ? 0 : ukeire(counts, callCount, visible).total;
    counts[k]++;
    let value = -sh * 1000 + uk * 10;
    if (level !== 'easy') {
      // 孤立した字牌・么九牌から切る（同点の並べ替え）
      if (isYaochu(k)) value += 3;
      if (k >= 27 && counts[k] === 1 && !isYakuhai(k, v)) value += 4;
    }
    if (level === 'hard') {
      value -= doraValue(v, tile) * 6;
      if (isYakuhai(k, v) && counts[k] >= 2) value -= 8;
    }
    return { tile, kind: k, sh, value, safe: safety(v, k) };
  });

  const bestSh = Math.min(...scored.map((x) => x.sh));

  // 押し引き：立直がかかっていて手が遠いならオリる
  if (level !== 'easy' && othersRiichi > 0) {
    const handSh = bestSh;
    const fold =
      level === 'normal'
        ? handSh >= 2
        : handSh >= 2 || (handSh === 1 && (othersRiichi >= 2 || v.riichi[v.dealer]));
    if (fold) {
      const maxSafe = Math.max(...scored.map((x) => x.safe));
      const safest = scored.filter((x) => x.safe === maxSafe).sort((a, b) => b.value - a.value);
      return { tile: safest[0].tile, riichi: false };
    }
  }

  const candidates = scored.filter((x) => x.sh === bestSh);
  let pick;
  if (level === 'easy') {
    pick = candidates[Math.floor(rng() * candidates.length)];
  } else {
    const top = Math.max(...candidates.map((x) => x.value));
    const tops = candidates.filter((x) => x.value === top);
    pick = tops[Math.floor(rng() * tops.length)];
  }
  const riichi = menzen && riichiOk.includes(pick.tile);
  return { tile: pick.tile, riichi };
}

/** ツモ和了するか（できるなら必ずする） */
export function chooseTsumo(): boolean {
  return true;
}

function allSimple(kinds: number[]): boolean {
  return kinds.every((k) => !isYaochu(k));
}

/** 鳴き・ロンの返事 */
export function chooseCall(
  v: PlayerView,
  offer: CallOffer,
  tile: number,
  level: CpuLevel,
): CallResponse {
  if (offer.ron) return { type: 'ron' };
  if (level === 'easy') return { type: 'pass' };
  const k = kindOf(tile);
  const callCount = v.calls[v.seat].length;
  const counts = countsOf(kindsOfHand(v.hand));
  const before = shanten(counts, callCount);
  if (v.riichi.some((r, i) => r && i !== v.seat) && before >= 1) return { type: 'pass' };

  const myCalls = v.calls[v.seat];
  const hasYakuhaiCall = myCalls.some((c) => c.type !== 'chi' && isYakuhai(c.kind, v));
  const handKinds = [...kindsOfHand(v.hand), ...myCalls.flatMap((c) => c.tiles.map(kindOf))];

  if (offer.pon) {
    if (isYakuhai(k, v)) return { type: 'pon' };
    const after = counts.slice();
    after[k] -= 2;
    const sh = afterCallShanten(after, callCount + 1);
    const tanyaoOk = v.rules.kuitan && allSimple([...handKinds, k]) && k < 27;
    if ((hasYakuhaiCall || tanyaoOk) && sh < before) return { type: 'pon' };
  }
  if (offer.chi.length > 0) {
    for (const pair of offer.chi) {
      const after = counts.slice();
      after[kindOf(pair[0])]--;
      after[kindOf(pair[1])]--;
      const sh = afterCallShanten(after, callCount + 1);
      const tanyaoOk = v.rules.kuitan && allSimple([...handKinds, k]);
      if ((hasYakuhaiCall || tanyaoOk) && sh < before) return { type: 'chi', tiles: pair };
    }
  }
  return { type: 'pass' };
}

/** 鳴いたあと1枚打ったときの最善のシャンテン数 */
function afterCallShanten(counts: number[], callCount: number): number {
  let best = 8;
  for (let k = 0; k < counts.length; k++) {
    if (counts[k] === 0) continue;
    counts[k]--;
    best = Math.min(best, shanten(counts, callCount));
    counts[k]++;
  }
  return best;
}

/** 九種九牌を宣言するか（么九牌が10種以上なら国士無双を狙って続ける） */
export function chooseKyuushu(v: PlayerView): boolean {
  const kinds = new Set(kindsOfHand(v.hand).filter(isYaochu));
  return kinds.size < 10;
}

/**
 * CPU の席の1手を進める（打牌の番なら打牌・鳴きの確認中なら返事）。
 * 動く席が CPU でなければそのまま返す。`levels[seat]` が null の席は人
 */
export function cpuStep(
  s: MahjongState,
  levels: readonly (CpuLevel | null)[],
  rng: () => number,
): MahjongState {
  if (s.phase === 'discard') {
    const level = levels[s.turn];
    if (!level) return s;
    if (tsumoWin(s) && chooseTsumo()) return declareTsumo(s);
    const v = viewFor(s, s.turn);
    if (canKyuushu(s) && chooseKyuushu(v)) return declareKyuushu(s);
    const choice = chooseDiscard(v, legalDiscards(s), riichiDiscards(s), level, rng);
    return discard(s, choice.tile, choice.riichi);
  }
  if (s.phase === 'calls' && s.pending) {
    for (const seat of awaitingSeats(s)) {
      const level = levels[seat];
      if (!level) continue;
      const offer = s.offers.find((o) => o.seat === seat) as CallOffer;
      return respond(s, seat, chooseCall(viewFor(s, seat), offer, s.pending.tile, level));
    }
  }
  return s;
}
