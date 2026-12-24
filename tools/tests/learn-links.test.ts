import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  chapterStages,
  LEARN_LINKS,
  learnChapterUrl,
  learnLinksFor,
  type ChapterStages,
} from '@/lib/learn-links';
import { relatedClickParams } from '@/lib/analytics';
import { tools } from '@/lib/registry';

/**
 * ツール → 学ぶの章へのリンク（「くわしく読む（学ぶ）」）。
 * 仕様: docs/features/learn-tools-sogo-link.md の B
 * 逆向き（learn/lib/curriculum.ts）との一致は scripts/test/learn-tools-links.test.mjs が見る。
 */

const stages: ChapterStages = {
  a: { subject: 'toshi', title: '章A', stage: 'public' },
  b: { subject: 'toshi', title: '章B', stage: 'preview' },
};

describe('learnLinksFor', () => {
  it('learn 側で public の章だけを返す', () => {
    expect(learnLinksFor('x', stages, { x: ['b', 'a', 'nai'] })).toEqual([
      { slug: 'a', title: '章A', href: 'https://hasokon.com/learn/toshi/a/' },
    ]);
  });

  it('対応の無いツールは空配列（箱を出さない）', () => {
    expect(learnLinksFor('furusato-nozei')).toEqual([]);
    expect(learnLinksFor('x', stages, {})).toEqual([]);
  });

  it('URL は learn の chapterUrl と同じ /learn/{subject}/{slug}/', () => {
    expect(learnChapterUrl('toshi', 'deguchi')).toBe('https://hasokon.com/learn/toshi/deguchi/');
  });
});

// 初回の8本＋株の損失 繰越控除（docs/features/kabu-sonshitsu-kurikoshi.md の「学ぶの章 zeikin の tools に足す」）
// ＋暗号資産の税金（docs/features/angoshisan-zeikin-keisan.md の「学ぶ第23章と相互リンク」）
describe('実際の対応（初回の8本＋2本）', () => {
  it('対象は仕様書の8本と、あとから足したツール', () => {
    expect(Object.keys(LEARN_LINKS).sort()).toEqual(
      [
        'angoshisan-zeikin',
        'ideco',
        'kabu-sonshitsu-kurikoshi',
        'kakutei-shinkoku-hantei',
        'kyuyo-nenkin-kojo',
        'loan-hensai',
        'seimei-hokenryo-kojo',
        'taishokukin-tedori',
        'tsubo-heibei',
        'zaishoku-rorei-nenkin',
      ].sort(),
    );
  });

  it('すべてに1本以上の章が出る（章はすべて public）', () => {
    for (const slug of Object.keys(LEARN_LINKS)) {
      expect(learnLinksFor(slug).length, slug).toBeGreaterThan(0);
    }
  });

  it('対象のツールはすべて registry に実在する', () => {
    const slugs = new Set(tools.map((t) => t.slug));
    for (const slug of Object.keys(LEARN_LINKS)) expect(slugs.has(slug), slug).toBe(true);
  });

  it('書いた章はすべて生成ファイルにある', () => {
    for (const [tool, chapters] of Object.entries(LEARN_LINKS)) {
      for (const c of chapters) expect(chapterStages[c], `${tool} → ${c}`).toBeDefined();
    }
  });

  it('退職金の手取りから「出口戦略（取り崩し）」へ', () => {
    expect(learnLinksFor('taishokukin-tedori')).toEqual([
      {
        slug: 'deguchi',
        title: '出口戦略（取り崩し）',
        href: 'https://hasokon.com/learn/toshi/deguchi/',
      },
    ]);
  });
});

describe('RelatedTools への差し込み（ツールのページは触らない）', () => {
  const src = readFileSync(
    fileURLToPath(new URL('../app/RelatedTools.tsx', import.meta.url)),
    'utf8',
  );

  it('RelatedTools が learnLinksFor を引いて「くわしく読む（学ぶ）」を出す', () => {
    expect(src).toContain('learnLinksFor(current)');
    expect(src).toContain('くわしく読む（学ぶ）');
  });

  it('「くわしく読む」は関連ツールの一覧より上', () => {
    expect(src.indexOf('くわしく読む（学ぶ）')).toBeLessThan(src.indexOf('relatedHeading(current'));
  });

  it('関連ツールが0件でも、章へのリンクがあれば描画する', () => {
    expect(src).toContain('list.length === 0 && learn.length === 0');
  });
});

describe('計測', () => {
  it('related_click の形は変えていない（既存のイベントを壊さない）', () => {
    expect(relatedClickParams('a', 'b', 'related')).toEqual({
      from_tool: 'a',
      to_tool: 'b',
      link_source: 'related',
      transport_type: 'beacon',
    });
  });
});
