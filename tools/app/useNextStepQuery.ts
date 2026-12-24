'use client';

import { useEffect, useRef } from 'react';
import { trackToolUse } from '@/lib/analytics';
import { hasHandoffValues, parseNextStepQuery, type HandoffValues } from '@/lib/handoff';

/**
 * 「この条件で次を計算する」で渡された値を、受け側がマウント後に1回だけ読む。
 *
 * `useSearchParams` は使わない（静的エクスポートでページが CSR 化するため。
 * shussan-teate・nenmatsu-chosei と同じく `window.location.search` を読む）。
 * 読めた値が1つでもあれば `apply` を呼び、`tool_use` の `handoff_open` を1回送る
 * （値そのものは送らない）。読めない値は黙って捨て、既定値のまま動く。
 * 仕様: docs/features/result-handoff-next-step.md の 3・4
 *
 * @param slug 受け側の slug（lib/handoff.ts の HANDOFF_RECEIVERS のキー）
 * @param apply 読めた値を入力欄に入れる
 */
export function useNextStepQuery(slug: string, apply: (v: HandoffValues) => void): void {
  const done = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const v = parseNextStepQuery(window.location.search, slug);
    if (!hasHandoffValues(v)) return;
    applyRef.current(v);
    trackToolUse(slug, 'handoff_open');
  }, [slug]);
}
