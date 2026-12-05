import ChapterToolLink from './ChapterToolLink';
import { toolLinksFor } from '@/lib/tool-links';

/**
 * 章の本文の下に出す「この章に関係するツール」。
 * 仕様: docs/features/learn-tools-sogo-link.md の A
 *
 * - 中身は `lib/curriculum.ts` の章の `tools` のうち、tools 側で `public` のものだけ。
 *   0 本なら箱ごと出さない
 * - 1 行＝ツール名＋説明の1文目。アイコンは出さない（learn に絵の部品を持ち込まない）
 * - 広告より上に置く（Chapter.tsx が本文 → この箱 → 広告の順で並べる）
 *
 * 見出しを「使えるツール」にしないのは、章の内容をそのまま試せるわけではないツールも
 * 並ぶため（「関係する」の幅で読ませる）。
 */
export default function ChapterTools({
  chapter,
  tools,
}: {
  /** 今いる章の slug（計測用） */
  chapter: string;
  tools: readonly string[] | undefined;
}) {
  const links = toolLinksFor(tools);
  if (links.length === 0) return null;

  return (
    <section className="chapter-tools" aria-labelledby="chapter-tools-heading">
      <h2 id="chapter-tools-heading">この章に関係するツール</h2>
      <ul>
        {links.map((t) => (
          <li key={t.slug}>
            <ChapterToolLink from={chapter} to={t.slug} href={t.href}>
              <span className="chapter-tools-name">{t.name}</span>
              <span className="chapter-tools-desc">{t.summary}</span>
            </ChapterToolLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
