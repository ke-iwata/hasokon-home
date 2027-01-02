import { describe, expect, it } from 'vitest';
import {
  buildInchQuery,
  compare,
  compareSentence,
  convertLength,
  dotPitchMm,
  fromCm,
  lookupRows,
  maxInchFor,
  parseRatio,
  ppi,
  readInchQuery,
  roundTo,
  sameHeightCounterpart,
  screenSize,
  toCm,
  viewingDistance,
} from '@/lib/inch-cm';
import { tools } from '@/lib/registry';

// 仕様: docs/features/inch-cm-henkan.md の「テスト」

describe('長さの変換（1 インチ = 25.4mm ちょうど）', () => {
  it('1 インチ = 2.54cm、浮動小数の誤差を出さない', () => {
    expect(toCm(1, 'inch')).toBe(2.54);
    expect(toCm(100, 'cm')).toBe(100);
    expect(fromCm(2.54, 'inch')).toBe(1);
    expect(toCm(55, 'inch')).toBe(139.7);
    expect(fromCm(1, 'mm')).toBe(10);
  });

  it('1 フィート = 12 インチ = 30.48cm', () => {
    expect(toCm(1, 'ft')).toBe(30.48);
    expect(fromCm(30.48, 'inch')).toBe(12);
  });

  it('どれかを入れると残りが全部出る', () => {
    expect(convertLength(1, 'inch')).toEqual({ inch: 1, cm: 2.54, mm: 25.4, ft: roundTo(1 / 12, 9) });
    expect(convertLength(100, 'cm')?.inch).toBeCloseTo(39.3700787, 6);
    expect(convertLength(-1, 'cm')).toBeNull();
    expect(convertLength(Number.NaN, 'cm')).toBeNull();
  });
});

describe('縦横比の読み取り', () => {
  it('プリセットと自由入力', () => {
    expect(parseRatio('16:9')).toEqual({ w: 16, h: 9 });
    expect(parseRatio('21：9')).toEqual({ w: 21, h: 9 });
    expect(parseRatio('2.39:1')).toEqual({ w: 2.39, h: 1 });
  });

  it('0・負数・空は答えを出さない', () => {
    expect(parseRatio('0:9')).toBeNull();
    expect(parseRatio('16:0')).toBeNull();
    expect(parseRatio('-16:9')).toBeNull();
    expect(parseRatio('')).toBeNull();
    expect(parseRatio('abc')).toBeNull();
    expect(screenSize(55, '0:9')).toBeNull();
    expect(screenSize(55, '')).toBeNull();
    expect(maxInchFor(120, undefined, '-1:1', 1)).toBeNull();
  });
});

describe('画面サイズ', () => {
  it('55 型 16:9 → 横 121.8cm・縦 68.5cm', () => {
    const s = screenSize(55, '16:9')!;
    expect(roundTo(s.widthCm, 1)).toBe(121.8);
    expect(roundTo(s.heightCm, 1)).toBe(68.5);
    expect(s.diagonalCm).toBe(139.7);
  });

  it('32 型 16:9 → 横 70.8cm・縦 39.8cm', () => {
    const s = screenSize(32, '16:9')!;
    expect(roundTo(s.widthCm, 1)).toBe(70.8);
    expect(roundTo(s.heightCm, 1)).toBe(39.8);
  });

  it('43・65 型 16:9（運営者の確認に使う代表値）', () => {
    const s43 = screenSize(43, '16:9')!;
    expect(roundTo(s43.widthCm, 1)).toBe(95.2);
    expect(roundTo(s43.heightCm, 1)).toBe(53.5);
    const s65 = screenSize(65, '16:9')!;
    expect(roundTo(s65.widthCm, 1)).toBe(143.9);
    expect(roundTo(s65.heightCm, 1)).toBe(80.9);
  });

  it('同じ 27 型なら 21:9 のほうが面積が小さい', () => {
    const wide = screenSize(27, '21:9')!;
    const std = screenSize(27, '16:9')!;
    expect(wide.areaCm2).toBeLessThan(std.areaCm2);
    expect(wide.widthCm).toBeGreaterThan(std.widthCm);
    expect(roundTo(wide.widthCm, 1)).toBe(63.0);
    expect(roundTo(wide.heightCm, 1)).toBe(27.0);
  });

  it('型が 0・負数なら答えを出さない', () => {
    expect(screenSize(0, '16:9')).toBeNull();
    expect(screenSize(-5, '16:9')).toBeNull();
  });
});

describe('2 画面の比べ', () => {
  it('34 型 21:9 は 27 型 16:9 の約 1.3 倍の広さ、高さはほぼ同じ', () => {
    const a = screenSize(27, '16:9')!;
    const b = screenSize(34, '21:9')!;
    const c = compare(a, b);
    expect(roundTo(c.areaRatio, 1)).toBe(1.3);
    expect(Math.abs(c.heightDiffCm)).toBeLessThan(1);
    const text = compareSentence(a, b);
    expect(text).toContain('約1.3倍の広さ');
    expect(text).toContain('高さはほぼ同じ');
  });

  it('比べる側の既定は同じ高さの別の縦横比（27型 16:9 → 34型 21:9）', () => {
    expect(sameHeightCounterpart(27, '16:9')).toEqual({ inch: 34, ratio: '21:9' });
    expect(sameHeightCounterpart(34, '21:9')).toEqual({ inch: 27, ratio: '16:9' });
    expect(sameHeightCounterpart(55, '16:9')).toEqual({ inch: 68, ratio: '21:9' });
    expect(sameHeightCounterpart(0, '16:9')).toBeNull();
  });

  it('同じ画面ならほぼ同じ広さ', () => {
    const a = screenSize(55, '16:9')!;
    expect(compareSentence(a, a)).toContain('ほぼ同じ広さ');
  });
});

describe('画素密度', () => {
  it('27 型 2560×1440 ≒ 108.8ppi、24 型 1920×1080 ≒ 91.8ppi', () => {
    expect(roundTo(ppi(27, 2560, 1440)!, 1)).toBe(108.8);
    expect(roundTo(ppi(24, 1920, 1080)!, 1)).toBe(91.8);
  });

  it('ドットピッチ（mm）', () => {
    expect(roundTo(dotPitchMm(27, 2560, 1440)!, 3)).toBe(0.233);
  });

  it('不正な入力は null', () => {
    expect(ppi(0, 1920, 1080)).toBeNull();
    expect(ppi(27, 0, 1080)).toBeNull();
  });
});

describe('置けるか（逆引き）', () => {
  it('幅 120cm・ふち 1cm・16:9 → 最大 53 型、並びのうち 50 型', () => {
    const r = maxInchFor(120, undefined, '16:9', 1)!;
    expect(r.maxInch).toBe(53);
    expect(r.maxCommonInch).toBe(50);
    expect(r.limitedBy).toBe('width');
    // 53 型の外形幅は 120cm 以下、54 型は超える
    expect(screenSize(53, '16:9')!.widthCm + 2).toBeLessThanOrEqual(120);
    expect(screenSize(54, '16:9')!.widthCm + 2).toBeGreaterThan(120);
  });

  it('高さも入れると低いほうで決まる', () => {
    const r = maxInchFor(120, 50, '16:9', 1)!;
    expect(r.limitedBy).toBe('height');
    expect(r.maxInch).toBe(38);
    expect(r.maxCommonInch).toBe(32);
  });

  it('ふち 0cm なら外形 = 画面', () => {
    expect(maxInchFor(121.8, undefined, '16:9', 0)!.maxInch).toBe(55);
    expect(maxInchFor(121.7, undefined, '16:9', 0)!.maxInch).toBe(54);
  });

  it('狭すぎれば 0 型・並びは無し', () => {
    const r = maxInchFor(10, undefined, '16:9', 1)!;
    expect(r.maxInch).toBe(3);
    expect(r.maxCommonInch).toBeNull();
    expect(maxInchFor(2, undefined, '16:9', 1)!.maxInch).toBe(0);
  });

  it('ふちが 0〜5cm の外・幅が不正なら答えを出さない', () => {
    expect(maxInchFor(120, undefined, '16:9', 6)).toBeNull();
    expect(maxInchFor(120, undefined, '16:9', -1)).toBeNull();
    expect(maxInchFor(0, undefined, '16:9', 1)).toBeNull();
  });
});

describe('視聴距離の目安（Rep. ITU-R BT.2246-9 Table 1）', () => {
  it('フル HD は画面の高さ × 3.1、4K は × 1.5', () => {
    const h = screenSize(55, '16:9')!.heightCm;
    expect(viewingDistance(55, '16:9', 'fhd')).toBeCloseTo(h * 3.1, 9);
    expect(viewingDistance(55, '16:9', '4k')).toBeCloseTo(h * 1.5, 9);
    expect(Math.round(viewingDistance(55, '16:9', '4k')!)).toBe(103);
  });
});

describe('早見表', () => {
  it('24〜85 型の 10 行で、55 型は 121.8×68.5', () => {
    const rows = lookupRows();
    expect(rows.map((r) => r.inch)).toEqual([24, 27, 32, 40, 43, 50, 55, 65, 75, 85]);
    expect(rows.find((r) => r.inch === 55)).toMatchObject({ widthCm: 121.8, heightCm: 68.5 });
  });
});

describe('URL クエリ', () => {
  it('読む・書く', () => {
    expect(readInchQuery('?tab=screen&inch=55&ratio=16:9')).toMatchObject({
      tab: 'screen',
      inch: '55',
      ratio: '16:9',
    });
    expect(buildInchQuery({ tab: 'screen', inch: '55', ratio: '16:9' })).toBe('?tab=screen&inch=55&ratio=16:9');
    expect(buildInchQuery({ tab: 'fit', width: '120', ratio: '16:9', bezel: '1' })).toBe(
      '?tab=fit&width=120&ratio=16:9&bezel=1',
    );
  });

  it('知らない値は捨てる（既定のタブは画面サイズ）', () => {
    const q = readInchQuery('?tab=evil&inch=-3&ratio=0:9&unit=km');
    expect(q.tab).toBe('screen');
    expect(q.inch).toBeUndefined();
    expect(q.ratio).toBeUndefined();
    expect(q.unit).toBeUndefined();
  });
});

describe('registry', () => {
  it('wip で「計算・変換」、related は aspect-ratio・tsubo-heibei ・ryori-keiryo', () => {
    const t = tools.find((x) => x.slug === 'inch-cm');
    expect(t?.stage).toBe('wip');
    expect(t?.category).toBe('計算・変換');
    expect(t?.related).toEqual(['aspect-ratio', 'tsubo-heibei', 'ryori-keiryo']);
  });
});
