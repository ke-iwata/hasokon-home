/**
 * ことばのなかま分けの禁止語（テスト用のフィクスチャ）
 *
 * 仕様: docs/features/game-nakama-wake.md の「入れないもの」
 *
 * **禁止語の一覧は平文でリポジトリに並べない**ため、各字の符号位置に 7 を足して
 * 36進で書き、`.` でつないである（`decodeBanned` で元に戻せる可逆の変換）。
 * 足すときは `[...w].map((c) => (c.codePointAt(0) + 7).toString(36)).join('.')` で作る。
 *
 * - かなの語は**表記・よみと完全に一致**したら落とす（「おしり」のような普通の語を巻き込まないため）
 * - 漢字を含む語は**表記に含まれて**いたら落とす
 */
export const BANNED_ENCODED: readonly string[] = [
  '9kn.9jm', '9jd.9ky', '9jy.9kk', '9ju.9lg.9k0', '9jo.9k8.9jn.9jf', '9l4.9jq.9lc', '9kb.9lm.9kz',
  '9jm.9k6.9li', '9k8.9lm.9kn', '9k2.9ka.9jq.9k0', '9jl.9ka.9ko.9jf', '9k8.9lm.9ju', '9l1.9lm.9ju',
  '9jh.9lm.9ju', 'l8i.9kk', 'la9.9k0', 'ucz.vba', 'tom.gnh', 'lcu.sik.9jf', 'ni1', 'tr7.i4a.pak',
  'fhh.u7a', 'smn.q4k', 'h7q.fk1', 'jzq.skq', 'hkp.k6k', 'ita.hrh', 'po1.la9',
];

export function decodeBanned(encoded: readonly string[] = BANNED_ENCODED): string[] {
  return encoded.map((e) =>
    e
      .split('.')
      .map((n) => String.fromCodePoint(parseInt(n, 36) - 7))
      .join(''),
  );
}
