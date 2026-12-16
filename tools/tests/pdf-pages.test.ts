import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  chunkEvery,
  ETAX_LIMIT_BYTES,
  ETAX_MAX_FILES,
  ETAX_MAX_SENDS,
  ETAX_MAX_TOTAL_BYTES,
  formatBytes,
  moveItem,
  normalizeRotation,
  outputFileName,
  parseLimitMb,
  parsePageSpec,
  planEtaxSends,
  planSizeSplit,
  refineSizeSplit,
} from '@/lib/pdf-pages';

/**
 * PDF 結合・分割の純関数（docs/features/pdf-ketsugo-bunkatsu.md の受け入れ条件 1〜3・9）。
 * PDF そのものを使うテストは tests/pdf-ops.test.ts。
 */

describe('parsePageSpec（ページ指定）', () => {
  it('1-3, 5, 8- を総ページ 10 で解釈する', () => {
    expect(parsePageSpec('1-3, 5, 8-', 10)).toEqual({ pages: [1, 2, 3, 5, 8, 9, 10], issues: [] });
  });

  it('全角数字・〜・全角カンマ・読点・空白を受け付ける', () => {
    expect(parsePageSpec('１〜３、５， ７ - ８', 10).pages).toEqual([1, 2, 3, 5, 7, 8]);
    expect(parsePageSpec('　2ー4　', 10).pages).toEqual([2, 3, 4]);
  });

  it('-3 は 1〜3、書いた順に並べる（並べ替えにも使える）', () => {
    expect(parsePageSpec('-3', 10).pages).toEqual([1, 2, 3]);
    expect(parsePageSpec('5, 1-2', 10).pages).toEqual([5, 1, 2]);
    expect(parsePageSpec('3-1', 10).pages).toEqual([3, 2, 1]);
  });

  it('重複は2回目以降を落とす', () => {
    expect(parsePageSpec('1-3, 2, 3, 1', 10)).toEqual({ pages: [1, 2, 3], issues: [] });
  });

  it('範囲外（総ページ 10 で 12）は理由つきで返し、ほかのページは採る', () => {
    const result = parsePageSpec('1, 12', 10);
    expect(result.pages).toEqual([1]);
    expect(result.issues).toEqual([{ token: '12', reason: '12 ページはありません（全 10 ページ）' }]);
  });

  it('一部だけはみ出す範囲は範囲内を採り、はみ出したことを書く', () => {
    const result = parsePageSpec('8-12', 10);
    expect(result.pages).toEqual([8, 9, 10]);
    expect(result.issues[0].reason).toContain('8〜10 ページだけ');
  });

  it('0・読めない書き方は理由つき', () => {
    expect(parsePageSpec('0', 10).issues[0].reason).toContain('ありません');
    expect(parsePageSpec('a', 10).issues[0].reason).toContain('読めない');
    expect(parsePageSpec('1--3', 10).issues[0].reason).toContain('読めない');
    expect(parsePageSpec('-', 10).issues[0].reason).toContain('読めない');
  });

  it('空は空', () => {
    expect(parsePageSpec('  ', 10)).toEqual({ pages: [], issues: [] });
  });
});

describe('chunkEvery（◯ページごと）', () => {
  it('7 ページを 3 ページごと', () => {
    expect(chunkEvery(7, 3)).toEqual([[0, 1, 2], [3, 4, 5], [6]]);
  });
  it('1 ページずつ', () => {
    expect(chunkEvery(3, 1)).toEqual([[0], [1], [2]]);
  });
});

describe('planSizeSplit（上限サイズの切り分け）', () => {
  it('既定の上限は 14,000,000 バイト（国税庁のページに 1,048,576 系の定義が無いので小さいほう）', () => {
    expect(ETAX_LIMIT_BYTES).toBe(14_000_000);
    expect(ETAX_MAX_FILES).toBe(136);
  });

  it('順序を保ったまま各上限以下に分ける', () => {
    const MB = 1_000_000;
    const plan = planSizeSplit([5 * MB, 5 * MB, 5 * MB, 3 * MB, 9 * MB], ETAX_LIMIT_BYTES, 0);
    expect(plan.groups).toEqual([[0, 1], [2, 3], [4]]);
    expect(plan.oversizedPage).toBeNull();
  });

  it('上限を引数で変えられる。ファイルごとの固定分も足す', () => {
    expect(planSizeSplit([40, 40, 40], 100, 0).groups).toEqual([[0, 1], [2]]);
    expect(planSizeSplit([40, 40, 40], 100, 30).groups).toEqual([[0], [1], [2]]);
  });

  it('上限ちょうどは収まる', () => {
    expect(planSizeSplit([50, 50], 100, 0).groups).toEqual([[0, 1]]);
  });

  it('1ページで上限を超えると oversizedPage', () => {
    const plan = planSizeSplit([10, 200, 10], 100, 0);
    expect(plan.oversizedPage).toBe(1);
    expect(plan.groups).toEqual([]);
  });

});

describe('refineSizeSplit（書き出した実サイズで確かめ直す）', () => {
  it('共有リソースの複製で実サイズが見積もりより大きいとき、超えた区切りだけ2つに分ける', () => {
    // 見積もり：各ページ 30（共有フォント 60 を 3 ページで按分した 20 ＋ 自分の 10）→ 3 ページで 90 に収まる見込み
    const plan = planSizeSplit([30, 30, 30, 30, 30, 30], 100, 0);
    expect(plan.groups).toEqual([[0, 1, 2], [3, 4, 5]]);
    // 実際には分けた先それぞれにフォントが丸ごと入る：60 ＋ 10×3 ＝ 90 と、もう一方は画像も重なって 130
    const refined = refineSizeSplit(plan.groups, [90, 130], 100);
    expect(refined.changed).toBe(true);
    expect(refined.groups).toEqual([[0, 1, 2], [3, 4], [5]]);
    expect(refined.oversizedPage).toBeNull();
  });

  it('すべて上限以下ならそのまま（changed: false）', () => {
    const refined = refineSizeSplit([[0, 1], [2]], [100, 50], 100);
    expect(refined.changed).toBe(false);
    expect(refined.groups).toEqual([[0, 1], [2]]);
  });

  it('1ページの区切りが超えていれば oversizedPage', () => {
    const refined = refineSizeSplit([[0, 1], [2]], [50, 101], 100);
    expect(refined.oversizedPage).toBe(2);
  });


  it('区切りと実サイズの数が違えば投げる', () => {
    expect(() => refineSizeSplit([[0]], [], 100)).toThrow();
  });
});

describe('planEtaxSends（e-Tax の送信回数の目安）', () => {
  // 国税庁：「１送信当たりのデータ容量はPDFファイル合計で最大14.0MB、ファイル数は最大136ファイル」
  // 14.0MB は1ファイルの上限ではなく、1回の送信の合計。分けたファイルは別々の送信に分ける
  const MB = 1_000_000;

  it('13MB×3 は 3 回（13＋13 は 14 を超える）', () => {
    const plan = planEtaxSends([13 * MB, 13 * MB, 13 * MB]);
    expect(plan.sends).toEqual([[0], [1], [2]]);
    expect(plan.overSendLimit).toBe(false);
  });

  it('5MB×4 は 2 回（5＋5 で 10、＋5 は 15 で超える）', () => {
    expect(planEtaxSends([5 * MB, 5 * MB, 5 * MB, 5 * MB]).sends).toEqual([[0, 1], [2, 3]]);
  });

  it('ちょうど 14.0MB は1回に入る', () => {
    expect(planEtaxSends([7 * MB, 7 * MB]).sends).toEqual([[0, 1]]);
  });

  it('15 回分は 11 回を超える（1つの申告等では送れない）', () => {
    const plan = planEtaxSends(new Array(15).fill(10 * MB));
    expect(plan.sends.length).toBe(15);
    expect(ETAX_MAX_SENDS).toBe(11);
    expect(plan.overSendLimit).toBe(true);
  });

  it('11 回ちょうどは送れる', () => {
    expect(planEtaxSends(new Array(11).fill(14 * MB)).overSendLimit).toBe(false);
  });

  it('合計が 154.0MB を超えれば回数にかかわらず超え', () => {
    expect(ETAX_MAX_TOTAL_BYTES).toBe(154_000_000);
  });

  it('小さいファイルでも1回に 136 ファイルまで', () => {
    const plan = planEtaxSends(new Array(137).fill(1_000));
    expect(plan.sends.map((s) => s.length)).toEqual([136, 1]);
  });

  it('1ファイルで 14.0MB を超えるものは oversizedFiles（上限を変えて分割したとき）', () => {
    const plan = planEtaxSends([5 * MB, 20 * MB, 5 * MB]);
    expect(plan.oversizedFiles).toEqual([1]);
    expect(plan.sends).toEqual([[0, 2]]);
  });
});

describe('出力ファイル名・表示', () => {
  const date = new Date(2026, 11, 12, 9, 0, 0);
  it('結合・抜き出しは日付つき', () => {
    expect(outputFileName('merge', date)).toBe('結合_2026-12-12.pdf');
    expect(outputFileName('extract', date)).toBe('抜き出し_2026-12-12.pdf');
  });
  it('分割は日付と番号（1 始まり。2回分けても名前がぶつからない）', () => {
    expect(outputFileName('split', date, { index: 0, total: 3 })).toBe('分割_2026-12-12_1of3.pdf');
    expect(outputFileName('split', date, { index: 2, total: 3 })).toBe('分割_2026-12-12_3of3.pdf');
  });
  it('分けた結果が1つだけなら日付', () => {
    expect(outputFileName('split', date, { index: 0, total: 1 })).toBe('分割_2026-12-12.pdf');
  });
  it('formatBytes は 10進（e-Tax の 14.0MB と同じ数え方）', () => {
    expect(formatBytes(14_000_000)).toBe('14.0MB');
    expect(formatBytes(340_000)).toBe('340KB');
    expect(formatBytes(12)).toBe('12B');
  });
  it('parseLimitMb', () => {
    expect(parseLimitMb('14')).toBe(14_000_000);
    expect(parseLimitMb('１４．５')).toBe(14_500_000);
    expect(parseLimitMb('10MB')).toBe(10_000_000);
    expect(parseLimitMb('0')).toBeNull();
    expect(parseLimitMb('abc')).toBeNull();
  });
});

describe('並べ替え・回転', () => {
  it('moveItem は前へ・後へ、端では動かさない', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });
  it('normalizeRotation は 0・90・180・270 に', () => {
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(360)).toBe(0);
  });
});

describe('依存の切り分け（受け入れ条件 9）', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));

  it('lib/pdf-pages.ts は fetch・DOM・PDF ライブラリに依存しない', () => {
    const source = readFileSync(join(root, 'lib/pdf-pages.ts'), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    expect(source).not.toMatch(/\bfetch\(|\bdocument\.|\bwindow\.|from '@cantoo|from 'pdf-lib/);
  });

  it('PDF ライブラリと lib/pdf-ops は app/ から静的 import しない（このページの動的 import だけ）', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(tsx?|mjs)$/.test(name)) files.push(path);
      }
    };
    walk(join(root, 'app'));
    walk(join(root, 'lib'));
    const offenders = files.filter((path) => {
      if (path.endsWith(join('lib', 'pdf-ops.ts'))) return false;
      const text = readFileSync(path, 'utf8');
      return /^\s*import\s+(?!type\b)[^(;]*?from\s+['"](@cantoo\/pdf-lib|pdf-lib|@\/lib\/pdf-ops)['"]/m.test(text);
    });
    expect(offenders).toEqual([]);
    const calculator = readFileSync(join(root, 'app/pdf-ketsugo/Calculator.tsx'), 'utf8');
    expect(calculator).toMatch(/import\(\s*['"]@\/lib\/pdf-ops['"]\s*\)/);
  });
});
