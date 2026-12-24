import { describe, expect, it } from 'vitest';
import { seededRng } from '@/lib/cards';
import {
  DEFAULT_GAME_RULES,
  legalDiscards,
  newGame,
  riichiDiscards,
  viewFor,
  type MahjongState,
} from '@/lib/mahjong';
import { chooseCall, chooseDiscard, cpuStep, safety, type CpuLevel } from '@/lib/mahjong-cpu';

/**
 * lib/mahjong-cpu.ts（CPU）のテスト。
 * 仕様: docs/features/game-mahjong-yonin.md の「CPU」と「確かめること」7
 */

describe('CPU に渡す状態', () => {
  it('他家の手牌・山を含まない', () => {
    const s = newGame(DEFAULT_GAME_RULES, 3);
    for (let seat = 0; seat < 4; seat++) {
      const v = viewFor(s, seat);
      const keys = Object.keys(v);
      expect(keys).not.toContain('wall');
      expect(keys).not.toContain('players');
      expect(v.hand).toEqual(s.players[seat].hand);
      // 他家の手牌の牌IDが、見えている場所（河・鳴き・ドラ表示牌）以外から漏れていない
      const json = JSON.stringify({ ...v, hand: [] });
      for (let other = 0; other < 4; other++) {
        if (other === seat) continue;
        expect(json).not.toContain(JSON.stringify(s.players[other].hand));
      }
      const visible = new Set([...v.doraIndicators, ...v.hand]);
      for (const t of s.wall.slice(s.drawPos)) {
        if (!visible.has(t)) expect(JSON.stringify(v.hand)).not.toContain(`,${t},`);
      }
    }
  });
});

describe('打牌', () => {
  it('同じ種と同じ状態なら同じ打牌', () => {
    const s = newGame(DEFAULT_GAME_RULES, 21);
    const v = viewFor(s, s.dealer);
    for (const level of ['easy', 'normal', 'hard'] as CpuLevel[]) {
      const a = chooseDiscard(v, legalDiscards(s), riichiDiscards(s), level, seededRng(5));
      const b = chooseDiscard(v, legalDiscards(s), riichiDiscards(s), level, seededRng(5));
      expect(a).toEqual(b);
    }
  });

  it('1打 50ms 以内（つよい・100局ぶんの打牌の平均）', () => {
    let total = 0;
    let n = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const s = newGame(DEFAULT_GAME_RULES, seed);
      const v = viewFor(s, s.dealer);
      const t0 = performance.now();
      chooseDiscard(v, legalDiscards(s), riichiDiscards(s), 'hard', seededRng(seed));
      total += performance.now() - t0;
      n++;
    }
    expect(total / n).toBeLessThan(50);
  });

  it('立直者がいて手が遠いとき、ふつうは現物を打つ', () => {
    let s: MahjongState = newGame(DEFAULT_GAME_RULES, 31);
    const me = s.dealer;
    const riichiSeat = (me + 2) % 4;
    // 自分の手の1枚を立直者の河に置き、それが現物になるようにする
    const genbutsu = s.players[me].hand[5];
    s = {
      ...s,
      players: s.players.map((p, i) =>
        i === riichiSeat ? { ...p, riichi: true, river: [{ tile: genbutsu ^ 1, called: false, riichi: true }] } : p,
      ),
    };
    const v = viewFor(s, me);
    const choice = chooseDiscard(v, legalDiscards(s), [], 'normal', seededRng(1));
    expect(safety(v, choice.tile >> 2)).toBe(3);
  });
});

describe('鳴き', () => {
  it('ロンできるなら必ずロン・かんたんは鳴かない', () => {
    const s = newGame(DEFAULT_GAME_RULES, 41);
    const v = viewFor(s, 1);
    expect(chooseCall(v, { seat: 1, ron: true, pon: true, minkan: false, chi: [] }, 0, 'easy')).toEqual({ type: 'ron' });
    expect(chooseCall(v, { seat: 1, ron: false, pon: true, minkan: false, chi: [] }, 0, 'easy')).toEqual({ type: 'pass' });
  });

  it('ふつうは役牌をポンする', () => {
    const s = newGame(DEFAULT_GAME_RULES, 42);
    const v = viewFor(s, 1);
    const chun = 33 * 4;
    expect(chooseCall(v, { seat: 1, ron: false, pon: true, minkan: false, chi: [] }, chun, 'normal')).toEqual({ type: 'pon' });
  });

  it('cpuStep は人の席を動かさない', () => {
    const s = newGame(DEFAULT_GAME_RULES, 43);
    const levels: (CpuLevel | null)[] = [null, 'easy', 'easy', 'easy'];
    levels[s.dealer] = null;
    expect(cpuStep(s, levels, seededRng(1))).toBe(s);
  });
});
