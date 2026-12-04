'use client';

import type { CSSProperties, ReactNode } from 'react';
import { trackToolLearnClick } from '@/lib/analytics';

/**
 * 「くわしく読む（学ぶ）」の1行分のリンク。押されたら tool_learn_click を送る。
 *
 * RelatedTools はサーバーコンポーネントなので onClick だけをこの部品に分けている。
 * learn は別アプリ（basePath が違う）なので next/link ではなく素の `<a>`。
 */
export default function LearnLink({
  from,
  to,
  href,
  className,
  style,
  children,
}: {
  from: string;
  to: string;
  href: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <a className={className} style={style} href={href} onClick={() => trackToolLearnClick(from, to)}>
      {children}
    </a>
  );
}
