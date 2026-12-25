/**
 * 足し算ナンプレの問題集の読み込み口（scripts/gen-tashizan-nanpre.mjs が生成。手で直さない）
 *
 * 問題集は 30 問ずつの JSON に分けてあり、**要る1ファイルだけを動的 import する**
 * （ページの初回 JS に問題集を入れない。仕様「読み込みの重さ」）。
 * import のパスは文字列のまま並べる（テンプレート文字列にするとバンドラが全部を1つにまとめることがある）
 */
import { packLocation, unpackPuzzle, type KillerPuzzle, type PackedPuzzle } from '../tashizan-nanpre';

const LOADERS: ReadonlyArray<() => Promise<{ default: unknown }>> = [
  () => import('./p00.json'),
  () => import('./p01.json'),
  () => import('./p02.json'),
  () => import('./p03.json'),
  () => import('./p04.json'),
  () => import('./p05.json'),
  () => import('./p06.json'),
  () => import('./p07.json'),
  () => import('./p08.json'),
  () => import('./p09.json'),
  () => import('./p10.json'),
  () => import('./p11.json'),
  () => import('./p12.json'),
];

/** 番号 index の問題を読む */
export async function loadPackPuzzle(index: number): Promise<KillerPuzzle> {
  const { file, offset } = packLocation(index);
  const mod = await LOADERS[file]();
  const list = mod.default as PackedPuzzle[];
  return unpackPuzzle(list[offset]);
}

export const PACK_FILE_COUNT = LOADERS.length;
