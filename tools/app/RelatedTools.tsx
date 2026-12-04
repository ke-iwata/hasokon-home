import Link from 'next/link';
import ToolArt, { categoryStyle } from '@/app/ToolArt';
import RelatedToolLink from '@/app/RelatedToolLink';
import LearnLink from '@/app/LearnLink';
import { learnLinksFor } from '@/lib/learn-links';
import { pickRelatedTools, relatedHeading } from '@/lib/related';

/**
 * ページ下部に置く関連ツールの一覧。
 *
 * 各ツールページの内部リンクがヘッダーとフッターだけだと、トップから1階層下りた
 * ところで行き止まりになる。クロールもされにくく、ページ同士で評価を渡し合えない。
 *
 * 並びは lib/related.ts が決める。registry の `related`（手書きの「次に使うもの」）を先頭に、
 * 足りないぶんを同じカテゴリ → 他のカテゴリで埋める。`related` の無いツールの見え方は
 * 以前（同カテゴリを registry の並びで先頭から）と同じ。
 * 仕様: docs/features/related-tools-topical.md
 *
 * `related` 由来のカードと埋め草のカードの見た目は変えない（区別は related_click の
 * link_source で付ける）。
 *
 * 先頭に、学ぶ（投資の教科書）の関係する章への「くわしく読む（学ぶ）」を出す。
 * 対応は lib/learn-links.ts の1か所にあり、ツールのページには何も書かない
 * （どのツールも FAQ の下にこの部品を置いているので、ここで描けば全ページに効く）。
 * 仕様: docs/features/learn-tools-sogo-link.md の B
 *
 * @param current 今いるページのslug（自分自身へのリンクは出さない）
 * @param limit 並べる最大件数
 */
export default function RelatedTools({
  current,
  limit = 6,
}: {
  current: string;
  limit?: number;
}) {
  const list = pickRelatedTools(current, limit);
  const learn = learnLinksFor(current);
  if (list.length === 0 && learn.length === 0) return null;

  return (
    <>
      {learn.length > 0 && (
        // 新しいCSSクラスを増やさない約束（tools/CLAUDE.md）なので、tool-card＋インラインstyleで組む
        <section style={{ marginTop: 36 }} aria-labelledby="learn-links-heading">
          <h2 id="learn-links-heading" style={{ fontSize: '1.1rem' }}>
            くわしく読む（学ぶ）
          </h2>
          <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'grid', gap: 8 }}>
            {learn.map((c) => (
              <li key={c.slug}>
                <LearnLink
                  className="tool-card"
                  style={{ padding: '12px 16px', minHeight: 44 }}
                  from={current}
                  to={c.slug}
                  href={c.href}
                >
                  <div className="name">{c.title}</div>
                  <div className="desc">投資の教科書の章</div>
                </LearnLink>
              </li>
            ))}
          </ul>
        </section>
      )}
      {list.length > 0 && (
        <section style={{ marginTop: 36 }}>
          <h2 style={{ fontSize: '1.1rem' }}>{relatedHeading(current, list)}</h2>
          <div className="tool-grid">
            {list.map(({ tool: t, source }) => (
              <RelatedToolLink
                key={t.slug}
                className="tool-card"
                style={categoryStyle(t.category)}
                from={current}
                to={t.slug}
                source={source}
              >
                <div className="icon">
                  <ToolArt slug={t.slug} icon={t.icon} />
                </div>
                <div className="name">{t.name}</div>
                <div className="desc">{t.description}</div>
              </RelatedToolLink>
            ))}
          </div>
          <p style={{ fontSize: '0.9rem' }}>
            <Link href="/">すべてのツールを見る →</Link>
          </p>
        </section>
      )}
    </>
  );
}
