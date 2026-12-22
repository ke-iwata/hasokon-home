import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BIAS_CASES,
  BIAS_TRIALS,
  BOTTOM_ROWS,
  MAX_PEOPLE,
  MIN_PEOPLE,
  MIN_ROWS,
  STORAGE_KEY,
  biasTable,
  buildLadder,
  canPlaceUserRung,
  circledNumber,
  compose,
  cryptoUint32,
  decompose,
  drawResult,
  fitPrizes,
  inverse,
  isDerangement,
  isPermutation,
  isValidRows,
  ladderRows,
  openLadder,
  padLadder,
  parseLines,
  parseSavedInput,
  presetPrizes,
  randomBelow,
  resultPairs,
  resultText,
  rungCount,
  seededUint32,
  serializeInput,
  shuffle,
  traceRows,
  tracePath,
  userRows,
  visibleTopRows,
  type Rows,
  type Uint32Source,
  type UserRung,
} from '@/lib/amidakuji';
import { tools } from '@/lib/registry';

/**
 * あみだくじのテスト。仕様: docs/features/amidakuji.md の「テスト」1〜8
 */

/** 4σ の検定：各（人, 当たり）のセルが 1/n から 4σ 以内 */
function expectUniformCells(counts: number[][], trials: number, cells = counts.length) {
  const p = 1 / cells;
  const sigma = Math.sqrt(trials * p * (1 - p));
  for (const row of counts) {
    for (const c of row) {
      expect(Math.abs(c - trials * p)).toBeLessThan(4 * sigma);
    }
  }
}

/** ランダムなみんなの線 */
function randomUserRungs(n: number, count: number, random: Uint32Source): UserRung[] {
  const rungs: UserRung[] = [];
  for (let i = 0; i < count * 4 && rungs.length < count; i++) {
    const row = randomBelow(BOTTOM_ROWS, random);
    const col = randomBelow(n - 1, random);
    if (canPlaceUserRung(n, rungs, row, col)) rungs.push({ row, col, by: '' });
  }
  return rungs;
}

/** 極端なみんなの線：左端に寄せた線ばかり */
function leftHeavyRungs(): UserRung[] {
  return Array.from({ length: BOTTOM_ROWS }, (_, row) => ({ row, col: 0, by: 'A' }));
}

/** 極端なみんなの線：全段で (0,1)(2,3)… を全部結ぶ */
function fullRungs(n: number): UserRung[] {
  const out: UserRung[] = [];
  for (let row = 0; row < BOTTOM_ROWS; row++) {
    for (let col = row % 2; col + 1 < n; col += 2) out.push({ row, col, by: '' });
  }
  return out;
}

describe('乱数', () => {
  it('randomBelow は棄却法で剰余の偏りを消す（境界の値を捨てて引き直す）', () => {
    // n=3 のとき 2^32 % 3 = 1 なので、limit = 2^32 - 1。最大値 2^32-1 は捨てる
    const seq = [0xffffffff, 4];
    let i = 0;
    expect(randomBelow(3, () => seq[i++])).toBe(1);
    expect(i).toBe(2);
  });

  it('randomBelow は範囲外を拒む', () => {
    expect(() => randomBelow(0)).toThrow(RangeError);
    expect(() => randomBelow(1.5)).toThrow(RangeError);
  });

  it('既定の乱数源は Web Crypto（Math.random を使わない）', () => {
    const src = readFileSync(fileURLToPath(new URL('../lib/amidakuji.ts', import.meta.url)), 'utf8');
    expect(src).toContain('crypto.getRandomValues');
    expect(src).not.toMatch(/Math\.random\(/);
    const ui = readFileSync(fileURLToPath(new URL('../app/amidakuji/Calculator.tsx', import.meta.url)), 'utf8');
    expect(ui).not.toMatch(/Math\.random\(/);
    expect(cryptoUint32()).toBeGreaterThanOrEqual(0);
  });

  it('shuffle・drawResult は並べ替えを返す', () => {
    const random = seededUint32(7);
    for (let n = MIN_PEOPLE; n <= MAX_PEOPLE; n++) {
      expect(isPermutation(shuffle(n, random), n)).toBe(true);
      expect(isPermutation(drawResult(n, false, random), n)).toBe(true);
    }
  });

  it('drawResult は 2〜30 人の外を拒む', () => {
    expect(() => drawResult(1, false)).toThrow(RangeError);
    expect(() => drawResult(31, false)).toThrow(RangeError);
  });
});

describe('1. 並べ替え → はしご → 辿った結果が元と一致する', () => {
  it('decompose したはしごを辿ると元の並べ替えになる（n=2〜30、ランダム 1,000 通り）', () => {
    const random = seededUint32(11);
    for (let t = 0; t < 1000; t++) {
      const n = MIN_PEOPLE + randomBelow(MAX_PEOPLE - MIN_PEOPLE + 1, random);
      const perm = shuffle(n, random);
      expect(traceRows(n, decompose(perm))).toEqual(perm);
    }
  });

  it('上の帯＋みんなの帯を辿ると σ になる（n=2〜30、ランダム 1,000 通り）', () => {
    const random = seededUint32(12);
    for (let t = 0; t < 1000; t++) {
      const n = MIN_PEOPLE + randomBelow(MAX_PEOPLE - MIN_PEOPLE + 1, random);
      const sigma = shuffle(n, random);
      const bottom = userRows(randomUserRungs(n, randomBelow(12, random), random));
      const ladder = buildLadder(sigma, bottom, random);
      expect(traceRows(n, [...ladder.top, ...ladder.bottom])).toEqual(sigma);
      expect(ladder.result).toEqual(sigma);
    }
  });

  it('画面と同じ経路（ladderRows → tracePath）で辿った終点が結果と一致する', () => {
    const random = seededUint32(14);
    for (let n = MIN_PEOPLE; n <= MAX_PEOPLE; n++) {
      for (const rungs of [[], randomUserRungs(n, 8, random), leftHeavyRungs()]) {
        const ladder = openLadder(n, n > 2 && n % 3 === 0, rungs, random);
        const rows = ladderRows(ladder);
        for (let i = 0; i < n; i++) {
          const path = tracePath(n, rows, i);
          expect(path[path.length - 1][0]).toBe(ladder.result[i]);
        }
      }
    }
  });

  it('画面は「みんなで線を足す」が入っているときだけ線を openLadder に渡し、辿る線は開いた時点のはしごから作る', () => {
    const ui = readFileSync(fileURLToPath(new URL('../app/amidakuji/Calculator.tsx', import.meta.url)), 'utf8');
    expect(ui).toContain('openLadder(n, derangement, together ? userRungs : [])');
    expect(ui).toContain('ladderRows(ladder)');
    expect(ui).not.toContain('shownBottom');
  });

  it('辿る道（tracePath）の終点は結果と一致する', () => {
    const random = seededUint32(13);
    for (const n of [2, 5, 8, 30]) {
      const ladder = openLadder(n, false, randomUserRungs(n, 5, random), random);
      const rows = [...ladder.top, ...ladder.bottom];
      for (let i = 0; i < n; i++) {
        const path = tracePath(n, rows, i);
        expect(path[0]).toEqual([i, 0]);
        expect(path[path.length - 1]).toEqual([ladder.result[i], rows.length]);
      }
    }
  });

  it('並べ替えの合成と逆', () => {
    const p = [2, 0, 1];
    expect(compose(p, inverse(p))).toEqual([0, 1, 2]);
    expect(compose([1, 0, 2], [0, 2, 1])).toEqual([2, 0, 1]);
  });
});

describe('2. 段の形（奇偶転置ソート・最低段数と最低本数）', () => {
  it('decompose は n 段以内で、同じ段の横線が隣り合わない', () => {
    const random = seededUint32(21);
    for (let n = MIN_PEOPLE; n <= MAX_PEOPLE; n++) {
      for (let t = 0; t < 30; t++) {
        const rows = decompose(shuffle(n, random));
        expect(rows.length).toBeLessThanOrEqual(n);
        expect(isValidRows(n, rows)).toBe(true);
      }
      // いちばん遠い並べ替え（逆順）でも n 段以内
      const reversed = Array.from({ length: n }, (_, i) => n - 1 - i);
      expect(decompose(reversed).length).toBeLessThanOrEqual(n);
    }
  });

  it('上の帯は最低 2n 本・最低 8 段・空の段なしで、同じ段の横線が隣り合わない', () => {
    const random = seededUint32(22);
    for (let n = MIN_PEOPLE; n <= MAX_PEOPLE; n++) {
      for (let t = 0; t < 20; t++) {
        const ladder = openLadder(n, false, [], random);
        expect(isValidRows(n, ladder.top)).toBe(true);
        expect(rungCount(ladder.top)).toBeGreaterThanOrEqual(2 * n);
        expect(ladder.top.length).toBeGreaterThanOrEqual(MIN_ROWS);
        expect(ladder.top.every((r) => r.length > 0)).toBe(true);
      }
    }
  });

  it('入れ替えの無い並べ替え（恒等）でも、打ち消しの対で埋まる', () => {
    const random = seededUint32(23);
    for (const n of [2, 3, 4]) {
      const ladder = buildLadder(Array.from({ length: n }, (_, i) => i), userRows([]), random);
      expect(rungCount(ladder.top)).toBeGreaterThanOrEqual(2 * n);
      expect(traceRows(n, ladder.top)).toEqual(Array.from({ length: n }, (_, i) => i));
    }
  });
});

describe('3. 打ち消しの対', () => {
  it('打ち消しの対を足しても結果が変わらない（n=2〜30、各 50 通り）', () => {
    const random = seededUint32(31);
    for (let n = MIN_PEOPLE; n <= MAX_PEOPLE; n++) {
      for (let t = 0; t < 50; t++) {
        const perm = shuffle(n, random);
        const base = decompose(perm);
        const padded = padLadder(n, base, random);
        expect(traceRows(n, padded)).toEqual(perm);
        expect(isValidRows(n, padded)).toBe(true);
      }
    }
  });

  it('padLadder は入力を書き換えない', () => {
    const base: Rows = [[0], [1]];
    const copy = JSON.parse(JSON.stringify(base));
    padLadder(3, base, seededUint32(32));
    expect(base).toEqual(copy);
  });
});

describe('4. 公平さ（固定シード・各 40,000 回）', () => {
  for (const n of [5, 8]) {
    it(`n=${n}：各（人, 当たり）のセルが 1/n から 4σ 以内`, () => {
      const random = seededUint32(40 + n);
      const trials = 40_000;
      const counts = Array.from({ length: n }, () => new Array<number>(n).fill(0));
      for (let t = 0; t < trials; t++) {
        const ladder = openLadder(n, false, [], random);
        const result = traceRows(n, [...ladder.top, ...ladder.bottom]);
        result.forEach((prize, person) => counts[person][prize]++);
      }
      expectUniformCells(counts, trials);
    });
  }
});

describe('5. みんなの線を足しても公平', () => {
  const cases: [string, (n: number) => UserRung[]][] = [
    ['左端に寄せた線ばかり', () => leftHeavyRungs()],
    ['全段を埋めた線', (n) => fullRungs(n)],
    ['ランダムな線（固定）', (n) => randomUserRungs(n, 10, seededUint32(500 + n))],
  ];
  for (const [label, make] of cases) {
    for (const n of [5, 8]) {
      it(`${label}：n=${n} で 4 と同じ検定を通る`, () => {
        const rungs = make(n);
        const random = seededUint32(50 + n + label.length);
        const trials = 40_000;
        const counts = Array.from({ length: n }, () => new Array<number>(n).fill(0));
        for (let t = 0; t < trials; t++) {
          const ladder = openLadder(n, false, rungs, random);
          traceRows(n, [...ladder.top, ...ladder.bottom]).forEach((prize, person) => counts[person][prize]++);
        }
        expectUniformCells(counts, trials);
      });
    }
  }

  it('みんなの線ははしごの形（上の帯）を変えるが、同じ乱数なら結果は変えない', () => {
    const n = 5;
    const sigma = [1, 2, 3, 4, 0];
    const a = buildLadder(sigma, userRows([]), seededUint32(1));
    const b = buildLadder(sigma, userRows(leftHeavyRungs().slice(0, 1)), seededUint32(1));
    expect(traceRows(n, a.top)).not.toEqual(traceRows(n, b.top));
    expect(traceRows(n, [...a.top, ...a.bottom])).toEqual(traceRows(n, [...b.top, ...b.bottom]));
    // 線を足しても足さなくても、同じ種なら同じ σ が引かれる（σ は線と無関係）
    expect(openLadder(n, false, [], seededUint32(9)).result).toEqual(
      openLadder(n, false, leftHeavyRungs(), seededUint32(9)).result,
    );
  });

  it('ページの FAQ は「線を足すと結果が変わる」と書かない（形を変えるだけ）', () => {
    const page = readFileSync(fileURLToPath(new URL('../app/amidakuji/page.tsx', import.meta.url)), 'utf8');
    expect(page).not.toContain('結果に必ず効く');
    expect(page).toContain('はしごの形を変えます');
  });
});

describe('6. プレゼント交換（誰も自分のものに当たらない）', () => {
  it('n=2〜30 で、みんなの線が無い・ランダム・極端なときも誰も自分の番号に当たらない', () => {
    const random = seededUint32(61);
    for (let n = MIN_PEOPLE; n <= MAX_PEOPLE; n++) {
      for (const rungs of [[], randomUserRungs(n, 8, random), leftHeavyRungs(), fullRungs(n)]) {
        for (let t = 0; t < 20; t++) {
          const ladder = openLadder(n, true, rungs, random);
          const result = traceRows(n, [...ladder.top, ...ladder.bottom]);
          expect(isDerangement(result)).toBe(true);
        }
      }
    }
  });

  it('n=2 は入れ替えの 1 通りだけ', () => {
    const random = seededUint32(62);
    for (let t = 0; t < 50; t++) {
      expect(drawResult(2, true, random)).toEqual([1, 0]);
    }
  });

  it('n=4 で完全順列 9 通りがほぼ均等に出る（固定のみんなの線つき、90,000 回）', () => {
    const n = 4;
    const random = seededUint32(63);
    const rungs = leftHeavyRungs();
    const trials = 90_000;
    const counts = new Map<string, number>();
    for (let t = 0; t < trials; t++) {
      const ladder = openLadder(n, true, rungs, random);
      const key = traceRows(n, [...ladder.top, ...ladder.bottom]).join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(9);
    const p = 1 / 9;
    const sigma = Math.sqrt(trials * p * (1 - p));
    for (const c of counts.values()) expect(Math.abs(c - trials * p)).toBeLessThan(4 * sigma);
  });
});

describe('6b. 開く前は上の帯と結果がどこにも無い', () => {
  it('開く前（ladder が null）は描く上の帯が無い', () => {
    expect(visibleTopRows(null)).toBeNull();
    const ladder = openLadder(4, false, [], seededUint32(1));
    expect(visibleTopRows(ladder)).toBe(ladder.top);
  });

  it('保存する文字列は名前・当たり・プリセットだけ（結果・上の帯を持たない）', () => {
    const raw = serializeInput({ preset: 'seat', names: 'A\nB', prizes: '1\n2' });
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['names', 'preset', 'prizes']);
    expect(parseSavedInput(raw)).toEqual({ preset: 'seat', names: 'A\nB', prizes: '1\n2' });
  });

  it('画面は localStorage に serializeInput しか書かず、結果は「開く」を押してから作る', () => {
    const ui = readFileSync(fileURLToPath(new URL('../app/amidakuji/Calculator.tsx', import.meta.url)), 'utf8');
    const writes = [...ui.matchAll(/localStorage\.setItem\(([^)]*)\)/g)].map((m) => m[1]);
    expect(writes.length).toBeGreaterThan(0);
    for (const w of writes) expect(w).toMatch(/^STORAGE_KEY,\s*serializeInput\(/);
    // 結果を作るのは openLadder の呼び出し 1 か所だけ（開く操作の中）
    expect(ui.match(/openLadder\(/g)?.length).toBe(1);
    expect(ui).not.toMatch(/drawResult\(|buildLadder\(/);
    // 上の帯は visibleTopRows を通して描く
    expect(ui).toContain('visibleTopRows(');
  });

  it('壊れた保存値は捨てる', () => {
    expect(parseSavedInput(null)).toBeNull();
    expect(parseSavedInput('{')).toBeNull();
    expect(parseSavedInput('{"names":1}')).toBeNull();
    expect(parseSavedInput('{"names":"a","prizes":"b","preset":"zzz"}')?.preset).toBe('free');
    expect(STORAGE_KEY).toBe('hasokon:amidakuji:v1');
  });
});

describe('7. 横線の偏り（素朴な作り方）', () => {
  const table = biasTable();

  it('仕様書の 6 つの条件を 40,000 回ずつ計算する', () => {
    expect(table.map((r) => [r.n, r.rows])).toEqual(BIAS_CASES.map((c) => [...c]));
    expect(BIAS_TRIALS).toBe(40_000);
  });

  it('起票時の Python の値（目安）とおおむね一致する（±1.5 ポイント）', () => {
    const expected: Record<string, [number, number]> = {
      '5-3': [0.444, 0.0],
      '5-10': [0.29, 0.106],
      '5-40': [0.202, 0.194],
      '8-5': [0.377, 0.0],
      '8-20': [0.208, 0.044],
      '8-40': [0.159, 0.095],
    };
    for (const r of table) {
      const [straight, farEnd] = expected[`${r.n}-${r.rows}`];
      expect(Math.abs(r.straight - straight)).toBeLessThan(0.015);
      expect(Math.abs(r.farEnd - farEnd)).toBeLessThan(0.015);
    }
  });

  it('段が少ないと真下に落ちやすく、反対の端にはまず届かない', () => {
    const few = table.find((r) => r.n === 5 && r.rows === 3)!;
    expect(few.straight).toBeGreaterThan(2 * few.fair);
    expect(few.farEnd).toBe(0);
  });

  it('同じ種なら毎回同じ値（本文の数字が据え置かれる）', () => {
    expect(biasTable()).toEqual(table);
  });

  it('ページの本文は表を biasTable から作っている（数字を手で書かない）', () => {
    const tables = readFileSync(fileURLToPath(new URL('../app/amidakuji/tables.ts', import.meta.url)), 'utf8');
    expect(tables).toContain('biasTable()');
    const page = readFileSync(fileURLToPath(new URL('../app/amidakuji/page.tsx', import.meta.url)), 'utf8');
    expect(page).not.toMatch(/44\.4|37\.7/);
  });
});

describe('8. registry・ページ', () => {
  const page = readFileSync(fileURLToPath(new URL('../app/amidakuji/page.tsx', import.meta.url)), 'utf8');

  it("registry に slug 'amidakuji'・決める・選ぶ・wip で入っている", () => {
    const entry = tools.find((t) => t.slug === 'amidakuji');
    expect(entry?.category).toBe('決める・選ぶ');
    expect(entry?.stage).toBe('wip');
  });

  it("metadata に robots: robotsFor('amidakuji') を書いている", () => {
    expect(page).toContain("robots: robotsFor('amidakuji')");
  });

  it('本文で「公平」と書くときは「1/人数」の根拠を添えている', () => {
    expect(page).toContain('確率も 1/人数');
  });
});

describe('入力・表示の補助', () => {
  it('parseLines は空行と前後の空白を落とす', () => {
    expect(parseLines(' A \n\nB\r\n C')).toEqual(['A', 'B', 'C']);
  });

  it('fitPrizes は人数ぶんにそろえ、空欄は「はずれ」', () => {
    expect(fitPrizes(['1', '', '3', '4'], 3)).toEqual(['1', 'はずれ', '3']);
    expect(fitPrizes(['1'], 3)).toEqual(['1', 'はずれ', 'はずれ']);
  });

  it('プリセットの当たり', () => {
    expect(presetPrizes('seat', ['a', 'b', 'c'])).toEqual(['1番の席', '2番の席', '3番の席']);
    expect(presetPrizes('present', ['A', 'B'])).toEqual(['Aのプレゼント', 'Bのプレゼント']);
    expect(presetPrizes('batsu', ['a', 'b', 'c'])).toEqual(['当たり', 'はずれ', 'はずれ']);
    expect(presetPrizes('role', ['a'])).toEqual([]);
  });

  it('みんなの線は同じ段で隣り合わない・範囲外に置けない', () => {
    const rungs: UserRung[] = [{ row: 0, col: 2, by: '' }];
    expect(canPlaceUserRung(5, rungs, 0, 1)).toBe(false);
    expect(canPlaceUserRung(5, rungs, 0, 3)).toBe(false);
    expect(canPlaceUserRung(5, rungs, 0, 2)).toBe(false);
    expect(canPlaceUserRung(5, rungs, 0, 0)).toBe(true);
    expect(canPlaceUserRung(5, rungs, 1, 2)).toBe(true);
    expect(canPlaceUserRung(5, rungs, 0, 4)).toBe(false);
    expect(canPlaceUserRung(5, rungs, BOTTOM_ROWS, 0)).toBe(false);
  });

  it('結果の一覧とコピー用テキスト', () => {
    const pairs = resultPairs(['A', 'B'], ['1', '2'], [1, 0]);
    expect(pairs).toEqual([
      { name: 'A', prize: '2' },
      { name: 'B', prize: '1' },
    ]);
    expect(resultText(pairs)).toBe('あみだくじの結果\nA → 2\nB → 1');
  });

  it('丸数字 ①〜㉚', () => {
    expect(circledNumber(1)).toBe('①');
    expect(circledNumber(20)).toBe('⑳');
    expect(circledNumber(21)).toBe('㉑');
    expect(circledNumber(30)).toBe('㉚');
  });
});
