import chapterStagesJson from './generated/chapter-stages.json';

/**
 * ツール → 学ぶ（投資の教科書）の章へのリンク。「くわしく読む（学ぶ）」の中身。
 * 仕様: docs/features/learn-tools-sogo-link.md の B
 *
 * **`learn/lib/curriculum.ts` の章の `tools` の逆**をここに持つ。片方だけ足すと
 * `scripts/test/learn-tools-links.test.mjs` が落ちるので、対応を足すときは両方を同じPRで直す。
 *
 * tools は learn の `lib/curriculum.ts` を import しない（アプリ間の依存を作らない）。
 * 章の題・`stage` は `scripts/gen-link-data.mjs` が `pretest`・`prebuild`・`predev` で
 * 書き出す `lib/generated/chapter-stages.json` から読む。
 */

/** ツールの slug → 章の slug（並びは表示順） */
export const LEARN_LINKS: Record<string, readonly string[]> = {
  ideco: ['ideco', 'hoken-nenkin'],
  'kakutei-shinkoku-hantei': ['tokutei-koza', 'zeikin', 'ango-zeikin'],
  'kabu-sonshitsu-kurikoshi': ['zeikin'],
  'angoshisan-zeikin': ['ango-zeikin'],
  'loan-hensai': ['fudosan'],
  'tsubo-heibei': ['fudosan'],
  'seimei-hokenryo-kojo': ['hoken-nenkin'],
  'taishokukin-tedori': ['deguchi'],
  'kyuyo-nenkin-kojo': ['deguchi'],
  'zaishoku-rorei-nenkin': ['deguchi'],
};

/** learn の curriculum から写した1章分 */
export interface ChapterStage {
  subject: string;
  title: string;
  stage: string;
}

export type ChapterStages = Record<string, ChapterStage>;

/** 「くわしく読む」の1行 */
export interface LearnLink {
  slug: string;
  title: string;
  /** 別アプリなので絶対URL（basePath を跨ぐため next/link は使えない） */
  href: string;
}

export const chapterStages: ChapterStages = chapterStagesJson;

/** 章のURL。learn の `chapterUrl()` と同じ `/learn/{subject}/{slug}/` の形 */
export function learnChapterUrl(subject: string, slug: string): string {
  return `https://hasokon.com/learn/${subject}/${slug}/`;
}

/**
 * ツールのページに出す章へのリンク。learn 側で `public` の章だけを返す。
 * 対応が無いツールは空配列（箱ごと出さない）。
 */
export function learnLinksFor(
  toolSlug: string,
  stages: ChapterStages = chapterStages,
  links: Record<string, readonly string[]> = LEARN_LINKS,
): LearnLink[] {
  return (links[toolSlug] ?? []).flatMap((slug) => {
    const c = stages[slug];
    if (!c || c.stage !== 'public') return [];
    return [{ slug, title: c.title, href: learnChapterUrl(c.subject, slug) }];
  });
}
