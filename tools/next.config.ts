import type { NextConfig } from 'next';

/**
 * ビルド日（日本時間 'YYYY-MM-DD'）。クライアントのバンドルにも文字列として焼き込まれるので、
 * プリレンダーの HTML とブラウザで読み込んだあとの値が同じになる（ハイドレーションの不一致を起こさない）。
 * 子ども・子育て支援金の「今日を含む年度」の率は、この日付で選ぶ（lib/kosodate-shienkin.ts の buildDateInJapan）。
 * docs/features/kosodate-shienkin-r9-rate.md
 */
const BUILD_DATE = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_DATE: BUILD_DATE },
  // S3 + CloudFront で配信するため完全静的エクスポート
  // hasokon.com/tools/ 配下で配信する（ドメイン統合。旧 tool.hasokon.com は301）
  basePath: '/tools',
  output: 'export',
  // /tool-name/ 形式のURLで index.html を出力（S3配信と相性が良い）
  trailingSlash: true,
  // 静的エクスポートでは next/image の最適化サーバーが使えないため無効化
  images: { unoptimized: true },
};

export default nextConfig;
