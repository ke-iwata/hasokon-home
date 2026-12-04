import toolStagesJson from './generated/tool-stages.json';

/**
 * 章 → ツールのリンク（「この章に関係するツール」の箱）の中身を決める。
 * 仕様: docs/features/learn-tools-sogo-link.md の A
 *
 * learn は tools の `lib/registry.ts` を import しない（アプリ間の依存を作らない）。
 * ツールの名前・説明・`stage` は、`scripts/gen-link-data.mjs` が
 * `pretest`・`prebuild`・`predev` で書き出す `lib/generated/tool-stages.json` から読む。
 */

/** tools の registry から写した1ツール分 */
export interface ToolStage {
  name: string;
  description: string;
  stage: string;
}

export type ToolStages = Record<string, ToolStage>;

/** 箱の1行 */
export interface ToolLink {
  slug: string;
  name: string;
  /** registry の説明の1文目 */
  summary: string;
  /** 別アプリなので絶対URL（basePath を跨ぐため next/link は使えない） */
  href: string;
}

export const toolStages: ToolStages = toolStagesJson;

/** ツールのURL。tools の SITE_URL と同じ形 */
export function toolUrl(slug: string): string {
  return `https://hasokon.com/tools/${slug}/`;
}

/**
 * 説明文の1文目。鉤括弧の中の「。」では切らない。
 * 句点が無ければ全文を返す。
 */
export function firstSentence(text: string): string {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '「' || ch === '（' || ch === '(') depth++;
    else if ((ch === '」' || ch === '）' || ch === ')') && depth > 0) depth--;
    else if (ch === '。' && depth === 0) return text.slice(0, i + 1);
  }
  return text;
}

/**
 * 章の `tools` から、画面に出すリンクを作る。
 *
 * **tools 側で `public` のものだけ。** preview・wip のツールは URL を叩けば見えるが
 * `noindex` で、本番の章からリンクしない（本番のトップから noindex へリンクしないのと同じ約束）。
 * registry に無い slug も出さない（`scripts/test/learn-tools-links.test.mjs` が別に落とす）。
 */
export function toolLinksFor(
  slugs: readonly string[] | undefined,
  stages: ToolStages = toolStages,
): ToolLink[] {
  return (slugs ?? []).flatMap((slug) => {
    const t = stages[slug];
    if (!t || t.stage !== 'public') return [];
    return [{ slug, name: t.name, summary: firstSentence(t.description), href: toolUrl(slug) }];
  });
}
