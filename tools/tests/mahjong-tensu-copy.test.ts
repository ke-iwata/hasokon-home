import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basePoints, calcFu, calcScore, defaultFuInput } from '@/lib/mahjong-tensu';

/**
 * games/lib/mahjong-tensu.ts は、この lib/mahjong-tensu.ts の写し
 * （games の麻雀〈4人打ち〉が符と点数に使う。docs/features/game-mahjong-yonin.md の「符と点数」）。
 * **片方だけ直さない**ための見張り。同じテストが games/tests/mahjong-tensu-copy.test.ts にもある。
 * ここを直したら games の写しも同じに直すこと。
 */

/** 先頭の見出しコメント（`/** … *\/`）を除いた本文 */
function body(path: string): string {
  const src = readFileSync(path, 'utf8');
  const end = src.indexOf('\n */\n');
  return src.slice(end + 5);
}

describe('games の麻雀に写した点数計算', () => {
  it('見出しのコメントより下は games の写しと同じ', () => {
    const original = body(fileURLToPath(new URL('../lib/mahjong-tensu.ts', import.meta.url)));
    const copy = body(fileURLToPath(new URL('../../games/lib/mahjong-tensu.ts', import.meta.url)));
    expect(copy).toBe(original);
  });

  // games/tests/mahjong-tensu-copy.test.ts と同じ表
  const table: [number, number, boolean, 'ron' | 'tsumo', number | string][] = [
    [30, 1, false, 'ron', 1000],
    [40, 2, false, 'ron', 2600],
    [30, 4, false, 'ron', 7700],
    [30, 4, true, 'ron', 11600],
    [20, 2, false, 'tsumo', '400・700'],
    [25, 2, false, 'ron', 1600],
    [110, 1, false, 'ron', 3600],
  ];
  for (const [fu, han, dealer, win, expected] of table) {
    it(`${dealer ? '親' : '子'} ${fu}符${han}翻 ${win === 'ron' ? 'ロン' : 'ツモ'}`, () => {
      const r = calcScore({ dealer, win, fu, han });
      if (!r.ok) throw new Error(r.error);
      const got = win === 'ron' ? r.ron : `${r.tsumoKo}・${r.tsumoOya}`;
      expect(got).toBe(expected);
    });
  }

  it('満貫以上の名前と符の組み立て', () => {
    expect(basePoints(30, 5).limit).toBe('満貫');
    expect(basePoints(30, 13).limit).toBe('数え役満');
    const fu = calcFu({ ...defaultFuInput(), wait: 'kanchan' });
    expect(fu.ok && fu.fu).toBe(40);
  });
});
