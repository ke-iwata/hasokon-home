'use client';

import type { ReactNode } from 'react';
import { trackLearnToolClick } from '@/lib/analytics';

/**
 * 「この章に関係するツール」の1行分のリンク。押されたら learn_tool_click を送る。
 *
 * ChapterTools はサーバーコンポーネントなので onClick だけをこの部品に分けている。
 * tools は別アプリ（basePath が違う）なので next/link ではなく素の `<a>`。
 */
export default function ChapterToolLink({
  from,
  to,
  href,
  children,
}: {
  from: string;
  to: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <a className="chapter-tools-link" href={href} onClick={() => trackLearnToolClick(from, to)}>
      {children}
    </a>
  );
}
