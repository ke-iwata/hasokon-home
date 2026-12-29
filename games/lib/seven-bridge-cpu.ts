/**
 * セブンブリッジの CPU（3 段階）。仕様: docs/features/game-seven-bridge.md の「2. CPU」
 *
 * 判断の関数（`chooseClaim` / `chooseMelds` / `chooseLayOff` / `chooseDiscard`）は
 * **`CpuView` しか受け取らない**。他人の手札と山札の並びは見えない（場の組・捨て札・出た札の記録だけ）。
 *
 * - かんたん：組・付けを出せるときは出す。捨てる札はランダム（7 は捨てない）。ポンはするがチーはしない
 * - ふつう：組・付けをできるだけ出し、捨てる札は「組の候補に入っていない札のうち点数の高いもの」。ポンはするがチーはしない
 * - つよい：ふつう＋チーもする・出た札を覚えて待ちの薄い候補を崩す・次の人が直前に取った数字とマークを捨てない・
 *   他人が残り 2 枚以下なら高い札から捨てる
 */

import {
  bestMelds,
  cardPoints,
  canLayOff,
  claimOptions,
  cpuView,
  discardCard,
  drawCard,
  hasClaim,
  HUMAN,
  layOff,
  nextSeat,
  playMeld,
  resolveClaim,
  type ClaimChoice,
  type ClaimOption,
  type CpuView,
  type GameState,
  type Level,
  type NormalCard,
  type SCard,
} from './seven-bridge';

/** ポン・チーをするか */
export function chooseClaim(view: CpuView, option: ClaimOption, level: Level): ClaimChoice {
  if (option.pon) return 'pon';
  if (option.chi && level === 'strong') return 'chi';
  return 'pass';
}

/** 出す組（手札の札の id の並び）。捨てる 1 枚（チーの後は 2 枚）を残す */
export function chooseMelds(view: CpuView): number[][] {
  return bestMelds(view.hand, view.hand.length - view.minKeep).map((m) => m.map((c) => c.id));
}

/**
 * 付ける 1 枚と先の組。付けないなら null。点数の高い札から付ける
 * （かんたんも付ける。付けないと手札が 1 枚になってから上がれず、回戦が流れるまで続いてしまう）
 */
export function chooseLayOff(view: CpuView): { cardId: number; meldId: number } | null {
  if (!view.hasMeld) return null;
  if (view.hand.length - 1 < view.minKeep) return null;
  const cards = [...view.hand].sort((a, b) => cardPoints(b) - cardPoints(a));
  for (const card of cards) {
    const meld = view.melds.find((m) => canLayOff(m, card));
    if (meld) return { cardId: card.id, meldId: meld.id };
  }
  return null;
}

/** 場に見えている札（捨て札・組・記録）。CPU が覚えてよい札 */
function seenCards(view: CpuView): SCard[] {
  return [...view.discard, ...view.melds.flatMap((m) => m.cards), ...view.history.map((h) => h.card)];
}

/** 本物の札がまだ山にあり得るか（見えていない・自分の手札でもない） */
function liveCount(view: CpuView, seen: Set<string>, want: { suit?: NormalCard['suit']; rank: number }[]): number {
  const mine = new Set(view.hand.filter((c): c is NormalCard => !c.joker).map((c) => `${c.suit}${c.rank}`));
  let n = 0;
  const suits: NormalCard['suit'][] = ['spade', 'heart', 'diamond', 'club'];
  for (const w of want) {
    if (w.rank < 1 || w.rank > 13) continue;
    for (const s of w.suit ? [w.suit] : suits) {
      const key = `${s}${w.rank}`;
      if (!mine.has(key) && !seen.has(key)) n += 1;
    }
  }
  return n;
}

/**
 * 組の候補（同じ数字 2 枚・同じマークの 2 枚で間が 1 つまで）に入っている札の id。
 * `memory` のとき、待ちの札がもう全部見えている候補は数えない（待ちの薄い候補を崩す）
 */
export function candidateIds(view: CpuView, memory: boolean): Set<number> {
  const out = new Set<number>();
  const naturals = view.hand.filter((c): c is NormalCard => !c.joker);
  const seen = new Set(
    seenCards(view)
      .filter((c): c is NormalCard => !c.joker)
      .map((c) => `${c.suit}${c.rank}`),
  );
  for (let i = 0; i < naturals.length; i += 1) {
    for (let j = i + 1; j < naturals.length; j += 1) {
      const a = naturals[i];
      const b = naturals[j];
      let wants: { suit?: NormalCard['suit']; rank: number }[] | null = null;
      if (a.rank === b.rank) wants = [{ rank: a.rank }];
      else if (a.suit === b.suit && Math.abs(a.rank - b.rank) <= 2) {
        const lo = Math.min(a.rank, b.rank);
        const hi = Math.max(a.rank, b.rank);
        wants = hi - lo === 1 ? [{ suit: a.suit, rank: lo - 1 }, { suit: a.suit, rank: hi + 1 }] : [{ suit: a.suit, rank: lo + 1 }];
      }
      if (!wants) continue;
      if (memory && liveCount(view, seen, wants) === 0) continue;
      out.add(a.id);
      out.add(b.id);
    }
  }
  return out;
}

function highest(cards: readonly SCard[]): SCard {
  return cards.reduce((a, b) => (cardPoints(b) > cardPoints(a) ? b : a));
}

/** 捨てる 1 枚 */
export function chooseDiscard(view: CpuView, level: Level, rng: () => number = Math.random): SCard {
  const hand = view.hand;
  if (hand.length === 0) throw new Error('手札が無い');
  if (level === 'easy') {
    const pool = hand.filter((c) => !c.joker && c.rank !== 7);
    const from = pool.length > 0 ? pool : hand;
    return from[Math.floor(rng() * from.length)];
  }
  // ジョーカーと 7 は最後まで捨てない（7 は 1 枚で組にできるので、ふつうは残らない）
  const keepers = (c: SCard) => c.joker || c.rank === 7;
  let pool = hand.filter((c) => !keepers(c));
  if (pool.length === 0) return highest(hand);

  if (level === 'strong') {
    // 次の人が直前に取った（ポン・チーした）数字・マークは捨てない
    const next = nextSeat(view.self, view.players);
    const took = [...view.history].reverse().find((h) => h.player === next && h.action !== 'discard');
    if (took && !took.card.joker) {
      const t = took.card;
      const safe = pool.filter((c) => !c.joker && c.rank !== t.rank && c.suit !== t.suit);
      if (safe.length > 0) pool = safe;
    }
    // 他人が残り 2 枚以下なら、上がられたときの失点を減らすため高い札から
    const danger = view.handCounts.some((n, i) => i !== view.self && n <= 2);
    if (danger) return highest(pool);
  }
  const cands = candidateIds(view, level === 'strong');
  const loose = pool.filter((c) => !cands.has(c.id));
  return highest(loose.length > 0 ? loose : pool);
}

/** CPU の手番（`play`）を最後まで進める：組を出す → 付ける → 捨てる */
export function cpuPlay(state: GameState, level: Level, rng: () => number = Math.random): GameState {
  const player = state.turn;
  let s = state;
  for (const ids of chooseMelds(cpuView(s, player))) s = playMeld(s, player, ids);
  for (let guard = 0; guard < 20; guard += 1) {
    const lay = chooseLayOff(cpuView(s, player));
    if (!lay) break;
    s = layOff(s, player, lay.cardId, lay.meldId);
  }
  const card = chooseDiscard(cpuView(s, player), level, rng);
  return discardCard(s, player, card.id);
}

/**
 * 遊ぶ人の操作を待たない 1 歩（画面の時計が 1 回ごとに呼ぶ。シミュレーションも同じ）。
 *
 * **遊ぶ人がポン・チーできる確認のあいだは何もしない**（時間切れで「取らない」にしない。
 * 仕様書：人の確認はボタンを押すまで待つ）。遊ぶ人の番も何もしない
 */
export function cpuStep(state: GameState, level: Level, rng: () => number = Math.random): GameState {
  if (state.phase === 'claim') {
    if (hasClaim(state, HUMAN)) return state;
    return resolveWithChoice(state, 'pass', level);
  }
  if (state.turn === HUMAN) return state;
  if (state.phase === 'draw') return drawCard(state, state.turn, rng);
  if (state.phase === 'play') return cpuPlay(state, level, rng);
  return state;
}

/** ポン・チーの確認を、遊ぶ人の選択と CPU の判断で締める */
export function resolveWithChoice(state: GameState, human: ClaimChoice, level: Level): GameState {
  const opts = claimOptions(state);
  const choices = opts.map((o, p) =>
    p === HUMAN ? human : o.pon || o.chi ? chooseClaim(cpuView(state, p), o, level) : 'pass',
  );
  return resolveClaim(state, choices);
}
