#!/usr/bin/env node
/**
 * 足し算ナンプレの問題集（今日の1問・「新しい問題」の控え）を生成して
 * `lib/tashizan-nanpre/p00.json` 〜 `p12.json`（30問ずつ）と `packs.ts` に書き出す。
 *
 * 仕様: docs/features/game-tashizan-nanpre.md の「問題の作り方」「生成の時間」
 *
 *   cd games && node scripts/gen-tashizan-nanpre.mjs
 *
 * - 番号 i の難易度は i % 3（0 = かんたん、1 = ふつう、2 = むずかしい）
 * - むずかしいは **45 の法則が要る問題だけ** を集める（ブラウザの生成より厳しく探す）
 * - 乱数は種を固定しているので、何度回しても同じ問題が出る。**データを手で直さない**
 *   （tests/tashizan-nanpre.test.ts が全問の唯一解と手筋で解けることを検査する）
 * - **問題集を作り直したら `lib/tashizan-nanpre.ts` の `DAILY_VERSION` を上げる**
 *
 * lib/tashizan-nanpre.ts は `@/` を使わず相対 import なので、vite の runnerImport で読む。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const { module: k } = await runnerImport(`${root}lib/tashizan-nanpre.ts`, {
  root,
  configFile: false,
  logLevel: 'error',
});
const { module: daily } = await runnerImport(`${root}lib/daily.ts`, {
  root,
  configFile: false,
  logLevel: 'error',
});

const ORDER = ['easy', 'normal', 'hard'];
const rng = daily.mulberry32(20261225);
const outDir = `${root}lib/tashizan-nanpre/`;
mkdirSync(outDir, { recursive: true });

const all = [];
for (let i = 0; i < k.PACK_SIZE; i += 1) {
  const d = ORDER[i % 3];
  const p = k.generateKiller(d, rng, d === 'hard' ? 100000 : 8);
  if (k.countKillerSolutions(p.cages, p.givens) !== 1) throw new Error(`唯一解でない: ${i}`);
  all.push(k.packPuzzle(p));
  if (i % 30 === 29) process.stdout.write(`${i + 1} `);
}
process.stdout.write('\n');

const loaders = [];
for (let f = 0; f < k.PACK_FILES; f += 1) {
  const name = `p${String(f).padStart(2, '0')}.json`;
  writeFileSync(`${outDir}${name}`, `${JSON.stringify(all.slice(f * k.PACK_CHUNK, (f + 1) * k.PACK_CHUNK))}\n`);
  loaders.push(`  () => import('./${name}'),`);
}

writeFileSync(
  `${outDir}packs.ts`,
  `/**
 * 足し算ナンプレの問題集の読み込み口（scripts/gen-tashizan-nanpre.mjs が生成。手で直さない）
 *
 * 問題集は ${k.PACK_CHUNK} 問ずつの JSON に分けてあり、**要る1ファイルだけを動的 import する**
 * （ページの初回 JS に問題集を入れない。仕様「読み込みの重さ」）。
 * import のパスは文字列のまま並べる（テンプレート文字列にするとバンドラが全部を1つにまとめることがある）
 */
import { packLocation, unpackPuzzle, type KillerPuzzle, type PackedPuzzle } from '../tashizan-nanpre';

const LOADERS: ReadonlyArray<() => Promise<{ default: unknown }>> = [
${loaders.join('\n')}
];

/** 番号 index の問題を読む */
export async function loadPackPuzzle(index: number): Promise<KillerPuzzle> {
  const { file, offset } = packLocation(index);
  const mod = await LOADERS[file]();
  const list = mod.default as PackedPuzzle[];
  return unpackPuzzle(list[offset]);
}

export const PACK_FILE_COUNT = LOADERS.length;
`,
);
console.log('done');
