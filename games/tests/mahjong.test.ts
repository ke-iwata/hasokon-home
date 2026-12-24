import { describe, expect, it } from 'vitest';
import { seededRng } from '@/lib/cards';
import {
  buildWall,
  canKyuushu,
  declareKan,
  LIVE_WALL,
  DEFAULT_GAME_RULES,
  declareTsumo,
  discard,
  doraIndicatorTiles,
  finalResult,
  isFuriten,
  isRed,
  kindOf,
  legalDiscards,
  newGame,
  nextRoundData,
  parseResume,
  remaining,
  respond,
  resumeDataOf,
  riichiDiscards,
  roundLabel,
  startRound,
  totalPoints,
  tsumoWin,
  type MahjongState,
} from '@/lib/mahjong';
import { cpuStep, type CpuLevel } from '@/lib/mahjong-cpu';

/**
 * lib/mahjong.ts（卓の進行）のテスト。
 * 仕様: docs/features/game-mahjong-yonin.md の「確かめること」5・6・8・9
 */

/** 「123m」の書き方から、種類の合う牌IDを作る（同じ種類は ID を1つずつずらす） */
function tiles(text: string): number[] {
  const out: number[] = [];
  const used = new Map<number, number>();
  let digits: number[] = [];
  for (const ch of text) {
    if (/[0-9]/.test(ch)) digits.push(Number(ch));
    else {
      const base = { m: 0, p: 9, s: 18, z: 27 }[ch as 'm' | 'p' | 's' | 'z'] as number;
      for (const d of digits) {
        const k = base + d - 1;
        const n = used.get(k) ?? 0;
        used.set(k, n + 1);
        // 赤ドラ（各5の1枚目）を避けて 3,2,1,0 の順に使う
        out.push(k * 4 + (3 - n));
      }
      digits = [];
    }
  }
  return out.sort((a, b) => a - b);
}

/** 席 seat の手を差し替えた局面（打牌待ち・ツモ牌つき） */
function withHand(s: MahjongState, seat: number, hand: number[], drawn: number | null): MahjongState {
  const players = s.players.map((p, i) => (i === seat ? { ...p, hand: hand.slice() } : p));
  return { ...s, players, turn: seat, drawn, phase: 'discard' };
}

function playGame(seed: number, levels: CpuLevel[], onStep?: (s: MahjongState) => void): MahjongState {
  const rng = seededRng(seed);
  let s = newGame(DEFAULT_GAME_RULES, seed);
  let rounds = 0;
  for (;;) {
    let guard = 0;
    while (s.phase === 'discard' || s.phase === 'calls') {
      s = cpuStep(s, levels, rng);
      onStep?.(s);
      if (++guard > 2000) throw new Error('局が終わらない');
    }
    rounds++;
    if (rounds > 60) throw new Error('対局が終わらない');
    const next = nextRoundData(s, Math.floor(rng() * 0xffffffff));
    if (!next) return s;
    s = startRound(next);
  }
}

describe('山と配牌', () => {
  it('136枚・重複なし（赤ドラありでも枚数は同じ）', () => {
    const wall = buildWall(1);
    expect(wall).toHaveLength(136);
    expect(new Set(wall).size).toBe(136);
    expect(wall.filter((t) => isRed(t, DEFAULT_GAME_RULES))).toHaveLength(3);
    expect(wall.filter((t) => isRed(t, { ...DEFAULT_GAME_RULES, aka: false }))).toHaveLength(0);
  });

  it('同じ種なら同じ山、違う種なら違う山', () => {
    expect(buildWall(42)).toEqual(buildWall(42));
    expect(buildWall(42)).not.toEqual(buildWall(43));
  });

  it('配牌は13枚ずつ、親は14枚。王牌14枚を残して残りツモは69枚', () => {
    const s = newGame(DEFAULT_GAME_RULES, 7);
    s.players.forEach((p, i) => expect(p.hand).toHaveLength(i === s.dealer ? 14 : 13));
    expect(s.turn).toBe(s.dealer);
    expect(remaining(s)).toBe(136 - 14 - 53);
    expect(doraIndicatorTiles(s)).toHaveLength(1);
    expect(roundLabel(s)).toBe('東1局');
  });
});

describe('再開（同じ種から同じ山。引き直せない）', () => {
  it('同じ保存から2回再開しても、配牌とツモ順が同じ', () => {
    const s = newGame(DEFAULT_GAME_RULES, 123, 999);
    const saved = JSON.parse(JSON.stringify(resumeDataOf(s)));
    const a = startRound(parseResume(saved)!);
    const b = startRound(parseResume(saved)!);
    expect(a.players.map((p) => p.hand)).toEqual(b.players.map((p) => p.hand));
    expect(a.wall).toEqual(b.wall);
    expect(a.wall).toEqual(s.wall);
  });

  it('壊れた保存は読まない', () => {
    expect(parseResume(null)).toBeNull();
    expect(parseResume({ roundIndex: 9 })).toBeNull();
    expect(parseResume({ ...resumeDataOf(newGame(DEFAULT_GAME_RULES, 1)), scores: [1, 2] })).toBeNull();
  });
});

describe('ツモ・ロン・フリテン', () => {
  it('ツモ和了の点数の受け渡しは合計0（供託は和了者へ）', () => {
    const base = newGame(DEFAULT_GAME_RULES, 5);
    const seat = (base.dealer + 1) % 4;
    const hand = tiles('234m456p789s23455s');
    const s = withHand(base, seat, hand, hand.find((t) => kindOf(t) === 18 + 1)!);
    const w = tsumoWin(s);
    expect(w).not.toBeNull();
    const after = declareTsumo(s);
    expect(after.phase).toBe('roundEnd');
    expect(after.result!.deltas.reduce((a, b) => a + b, 0)).toBe(0);
    expect(totalPoints(after)).toBe(100000);
  });

  it('自分の河に待ちがあるとフリテンでロンできない', () => {
    const base = newGame(DEFAULT_GAME_RULES, 11);
    const discarder = base.dealer;
    const target = (discarder + 1) % 4;
    // target は 2・5萬 待ちのテンパイ（立直）。河に5萬がある
    let s = withHand(base, discarder, base.players[discarder].hand, base.players[discarder].hand[0]);
    s.players[target] = {
      ...s.players[target],
      hand: tiles('34m456p789s11z222z'),
      riichi: true,
      river: [{ tile: tiles('5m')[0], called: false, riichi: false }],
    };
    expect(isFuriten(s.players[target])).toBe(true);
    const twoMan = tiles('2m')[0];
    s.players[discarder].hand = [...s.players[discarder].hand.slice(1), twoMan].sort((a, b) => a - b);
    s.drawn = twoMan;
    s = discard(s, twoMan);
    expect(s.offers.find((o) => o.seat === target)?.ron ?? false).toBe(false);
  });

  it('役が無いとロンできない（ポンした手で役なし）', () => {
    const base = newGame(DEFAULT_GAME_RULES, 12);
    const discarder = base.dealer;
    const target = (discarder + 1) % 4;
    const s0 = withHand(base, discarder, base.players[discarder].hand, null);
    s0.players[target] = {
      ...s0.players[target],
      hand: tiles('34m456p789s11z'),
      calls: [{ type: 'pon', kind: 18 + 8, from: discarder, tiles: tiles('999s') }],
    };
    const twoMan = tiles('2m')[0];
    s0.players[discarder].hand = [...s0.players[discarder].hand.slice(1), twoMan].sort((a, b) => a - b);
    const s = discard(s0, twoMan);
    expect(s.offers.find((o) => o.seat === target)?.ron ?? false).toBe(false);
  });

  it('立直後にロンを見逃すと、その局はフリテンのまま', () => {
    const base = newGame(DEFAULT_GAME_RULES, 13);
    const discarder = base.dealer;
    const target = (discarder + 1) % 4;
    const s0 = withHand(base, discarder, base.players[discarder].hand, null);
    s0.players[target] = { ...s0.players[target], hand: tiles('34m456p789s11z222z'), riichi: true };
    const twoMan = tiles('2m')[0];
    s0.players[discarder].hand = [...s0.players[discarder].hand.slice(1), twoMan].sort((a, b) => a - b);
    let s = discard(s0, twoMan);
    expect(s.offers.find((o) => o.seat === target)?.ron).toBe(true);
    for (const o of s.offers) if (s.phase === 'calls') s = respond(s, o.seat, { type: 'pass' });
    expect(s.players[target].riichiFuriten).toBe(true);
    expect(isFuriten(s.players[target])).toBe(true);
  });

  it('立直できる打牌はテンパイが残る牌だけ・立直後はツモ牌しか打てない', () => {
    const base = newGame(DEFAULT_GAME_RULES, 14);
    const seat = base.dealer;
    const hand = tiles('234m456p789s2345s9p');
    const drawn = tiles('9p')[0];
    const s = withHand(base, seat, hand, drawn);
    const ok = riichiDiscards(s).map(kindOf);
    expect(ok).toContain(9 + 8);
    const after = discard(s, drawn, true);
    // 誰も鳴かなければ供託1本・1,000点減
    if (after.phase !== 'calls') {
      expect(after.kyotaku).toBe(1);
      expect(after.players[seat].riichi).toBe(true);
      expect(after.players[seat].score).toBe(24000);
    }
    const locked = { ...s, players: s.players.map((p, i) => (i === seat ? { ...p, riichi: true } : p)) };
    expect(legalDiscards(locked)).toEqual([drawn]);
  });
});

describe('槓のあと', () => {
  it('第1ツモで暗槓して嶺上牌でツモっても天和にならない（嶺上開花は付く）', () => {
    const base = newGame(DEFAULT_GAME_RULES, 21);
    const seat = base.dealer;
    const hand = tiles('1111m234p567s678s9s');
    const s0 = withHand(base, seat, hand, hand[hand.length - 1]);
    const nineSou = tiles('9s')[0] - 1;
    s0.wall = s0.wall.slice();
    s0.wall[LIVE_WALL] = nineSou;
    const s = declareKan(s0, 0);
    expect(s.drawn).toBe(nineSou);
    expect(s.callMade).toBe(true);
    const w = tsumoWin(s);
    expect(w).not.toBeNull();
    expect(w!.yakuman.map((y) => y.name)).not.toContain('天和');
    expect(w!.yaku.map((y) => y.name)).toContain('嶺上開花');
    expect(canKyuushu(s)).toBe(false);
  });
});

describe('CPU 4人の自動対局', () => {
  it('1,000局（かんたん）を最後まで打って、点数の合計が常に100,000点', { timeout: 300_000 }, () => {
    let games = 0;
    let rounds = 0;
    let wins = 0;
    for (let seed = 1; games < 1000; seed++) {
      const end = playGame(seed, ['easy', 'easy', 'easy', 'easy'], (s) => {
        if (s.phase === 'roundEnd') {
          rounds++;
          if (s.result!.wins.length > 0) wins++;
          expect(totalPoints(s)).toBe(100000);
        }
      });
      const fin = finalResult(end);
      expect(fin.scores.reduce((a, b) => a + b, 0)).toBe(100000);
      expect([...fin.rank].sort()).toEqual([0, 1, 2, 3]);
      games++;
    }
    expect(rounds).toBeGreaterThanOrEqual(4000);
    // 和了が1度も無いような壊れ方をしていない
    expect(wins).toBeGreaterThan(rounds * 0.3);
  });

  it('ふつう・つよいの混ざった対局も止まらない', { timeout: 120_000 }, () => {
    for (let seed = 1; seed <= 20; seed++) {
      const end = playGame(seed, ['normal', 'hard', 'normal', 'hard'], (s) => {
        if (s.phase === 'roundEnd') expect(totalPoints(s)).toBe(100000);
      });
      expect(finalResult(end).scores.reduce((a, b) => a + b, 0)).toBe(100000);
    }
  });

  it('同じ種なら同じ対局になる（CPU の打牌も再現できる）', () => {
    const a = playGame(77, ['normal', 'normal', 'normal', 'normal']);
    const b = playGame(77, ['normal', 'normal', 'normal', 'normal']);
    expect(a.players.map((p) => p.score)).toEqual(b.players.map((p) => p.score));
  });
});
