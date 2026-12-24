'use client';

import Link from 'next/link';
import { trackRelatedClick } from '@/lib/analytics';
import { nextStepLinks, type HandoffValues } from '@/lib/handoff';
import { isPublicTool } from '@/lib/registry';

/**
 * 計算結果の直下に置く「この条件で次を計算する」（1〜2本）。
 *
 * 入れた年収・年金額を引き継いだリンクで次のツールへ渡す。並びと文言は lib/handoff.ts の対応表。
 * 次のツールが `public` でなければ出さない。結果が出ていない（values が null）ときも出さない。
 * 仕様: docs/features/result-handoff-next-step.md
 *
 * 置き場所は各 Calculator の `.card` の直後（ページの `<AdUnit position="below-tool" />` より上）。
 * 広告と紛れないよう、見出しを付け、見た目は関連ツールと同じ `tool-card` にし、
 * 下端に 24px 以上の余白を自分で持つ（広告側の余白に頼らない）。
 * 幅が狭い（スマホ）と1列になり、カードの高さは 44px 以上。
 *
 * 押されたら `related_click`（`link_source: 'handoff'`）を送る。送るのは slug だけで、
 * 入力値・計算結果は含まない。
 *
 * @param from 今いるツールの slug
 * @param values 引き継ぐ値（円）。結果がまだ出ていなければ null
 * @param only 送る側の状態で出す先を絞るとき
 */
export default function NextStep({
  from,
  values,
  only,
}: {
  from: string;
  values: HandoffValues | null;
  only?: readonly string[];
}) {
  const links = nextStepLinks(from, values, isPublicTool, only);
  if (links.length === 0) return null;

  return (
    // 新しいCSSクラスを増やさない約束（tools/CLAUDE.md）なので、tool-card＋インラインstyleで組む
    <section
      data-next-step
      style={{ margin: '20px 0 32px' }}
      aria-labelledby={`next-step-heading-${from}`}
    >
      <h2 id={`next-step-heading-${from}`} style={{ fontSize: '1.05rem', margin: '0 0 10px' }}>
        この条件で次を計算する
      </h2>
      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gap: 8,
          // .card の中に置くので、幅320pxの端末では内側が260pxより狭い。min() で枠からはみ出さないようにする
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))',
        }}
      >
        {links.map((l) => (
          <li key={l.to}>
            <Link
              className="tool-card"
              style={{ padding: '12px 16px', minHeight: 44, display: 'flex', alignItems: 'center' }}
              href={l.href}
              onClick={() => trackRelatedClick(from, l.to, 'handoff')}
            >
              <span className="name">{l.label} →</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
