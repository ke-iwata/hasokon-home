import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chapterBySlug, chapters } from '@/lib/curriculum';
import { firstSentence, toolLinksFor, toolStages, toolUrl, type ToolStages } from '@/lib/tool-links';

/**
 * 章 → ツールのリンク（「この章に関係するツール」）。
 * 仕様: docs/features/learn-tools-sogo-link.md の A
 */

const stages: ToolStages = {
  a: { name: 'ツールA', description: '一文目です。二文目です。', stage: 'public' },
  b: { name: 'ツールB', description: '公開前のツール。', stage: 'preview' },
  c: { name: 'ツールC', description: '作りかけ。', stage: 'wip' },
  d: { name: 'ツールD', description: '句点なし', stage: 'public' },
};

describe('toolLinksFor', () => {
  it('public のツールだけを、書いた順に返す', () => {
    expect(toolLinksFor(['b', 'a', 'c', 'd'], stages).map((t) => t.slug)).toEqual(['a', 'd']);
  });

  it('registry に無い slug は出さない（404 のリンクを作らない）', () => {
    expect(toolLinksFor(['nai', 'a'], stages).map((t) => t.slug)).toEqual(['a']);
  });

  it('tools が無い・空なら空配列（箱ごと出さない）', () => {
    expect(toolLinksFor(undefined, stages)).toEqual([]);
    expect(toolLinksFor([], stages)).toEqual([]);
  });

  it('1行＝名前・説明の1文目・tools の絶対URL', () => {
    expect(toolLinksFor(['a'], stages)).toEqual([
      { slug: 'a', name: 'ツールA', summary: '一文目です。', href: 'https://hasokon.com/tools/a/' },
    ]);
  });
});

describe('firstSentence', () => {
  it('最初の「。」で切る', () => {
    expect(firstSentence('あ。い。')).toBe('あ。');
  });

  it('鉤括弧・丸括弧の中の「。」では切らない', () => {
    expect(firstSentence('「上限です。」と書く。次。')).toBe('「上限です。」と書く。');
    expect(firstSentence('基準（月額。税込）を出す。次。')).toBe('基準（月額。税込）を出す。');
  });

  it('句点が無ければ全文', () => {
    expect(firstSentence('句点なし')).toBe('句点なし');
  });
});

describe('実際の対応（初回は public のツールだけ）', () => {
  it('toolUrl は /tools/{slug}/', () => {
    expect(toolUrl('ideco')).toBe('https://hasokon.com/tools/ideco/');
  });

  it('対応のある7章すべてに箱が出る', () => {
    const shown = chapters.filter((c) => toolLinksFor(c.tools).length > 0).map((c) => c.slug);
    expect(shown.sort()).toEqual(
      ['ango-zeikin', 'deguchi', 'fudosan', 'hoken-nenkin', 'ideco', 'tokutei-koza', 'zeikin'].sort(),
    );
  });

  it('不動産の章は ローン返済・坪平米 の2本', () => {
    expect(toolLinksFor(chapterBySlug('fudosan').tools).map((t) => t.slug)).toEqual([
      'loan-hensai',
      'tsubo-heibei',
    ]);
  });

  it('複利・口座開設の章には出ない（関連の薄いリンクは置かない）', () => {
    expect(toolLinksFor(chapterBySlug('fukuri').tools)).toEqual([]);
    expect(toolLinksFor(chapterBySlug('koza-kaisetsu').tools)).toEqual([]);
  });

  it('public でないツール（こどもNISAなど）は、書いてあっても出ない', () => {
    expect(toolStages['kodomo-nisa']?.stage).not.toBe('public');
    expect(toolLinksFor(['kodomo-nisa', 'ideco']).map((t) => t.slug)).toEqual(['ideco']);
  });

  it('章の tools に書いた slug はすべて生成ファイルにある（タイプミスで消えない）', () => {
    for (const c of chapters) {
      for (const slug of c.tools ?? []) {
        expect(toolStages[slug], `${c.slug} の「${slug}」`).toBeDefined();
      }
    }
  });
});

describe('章ページへの差し込み', () => {
  const src = readFileSync(
    fileURLToPath(new URL('../app/_chapter/Chapter.tsx', import.meta.url)),
    'utf8',
  );

  it('Chapter が ChapterTools を章の tools つきで描く', () => {
    expect(src).toMatch(/<ChapterTools chapter=\{chapter\.slug\} tools=\{chapter\.tools\} \/>/);
  });

  it('箱は本文の下・広告より上', () => {
    const body = src.indexOf('chapter-body');
    const box = src.indexOf('<ChapterTools');
    const ad = src.indexOf('<AdUnit');
    expect(body).toBeLessThan(box);
    expect(box).toBeLessThan(ad);
  });
});
