#!/usr/bin/env node
/**
 * 学ぶ ⇔ ツールの相互リンクに使う、相手アプリの `stage` を JSON に書き出す。
 * 仕様: docs/features/learn-tools-sogo-link.md の A-3・B-4
 *
 * learn と tools は別アプリで、互いの `lib/registry.ts`・`lib/curriculum.ts` を
 * import しない（アプリ間の依存を作らない）。代わりに、ビルド・テスト・開発サーバーの
 * 前にこのスクリプトが相手の registry を字面で読み（`scripts/lib/registry.mjs`）、
 * 必要な項目だけを JSON にする。
 *
 * - `learn/lib/generated/tool-stages.json`：ツールの slug → name・description・stage
 * - `tools/lib/generated/chapter-stages.json`：章の slug → subject・title・stage
 *
 * 生成物は commit しない（各アプリの .gitignore）。`pretest`・`prebuild`・`predev` の
 * すべてで回す。CI は `npm ci → npm test → npm run build` の順なので、
 * `prebuild` だけだと新しく checkout した環境で vitest が JSON を見つけられずに落ちる。
 *
 * 使い方: node scripts/gen-link-data.mjs [learn|tools ...]（省略時は両方）
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadChapters, parseRegistry, readRepoFile } from './lib/registry.mjs';

const repoRoot = new URL('../', import.meta.url);

/** learn の章の箱に出すためのツール情報 */
export function toolStages() {
  const out = {};
  for (const t of parseRegistry(readRepoFile('tools/lib/registry.ts'), 'tools')) {
    out[t.slug] = { name: t.name, description: t.description ?? '', stage: t.stage };
  }
  return out;
}

/** tools の「くわしく読む」に出すための章の情報 */
export function chapterStages() {
  const out = {};
  for (const c of loadChapters()) {
    out[c.slug] = { subject: c.subject, title: c.title, stage: c.stage };
  }
  return out;
}

function write(relPath, data) {
  const file = fileURLToPath(new URL(relPath, repoRoot));
  mkdirSync(fileURLToPath(new URL('.', new URL(relPath, repoRoot))), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`gen-link-data: ${relPath}（${Object.keys(data).length} 件）`);
}

const TARGETS = {
  learn: () => write('learn/lib/generated/tool-stages.json', toolStages()),
  tools: () => write('tools/lib/generated/chapter-stages.json', chapterStages()),
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const names = args.length > 0 ? args : Object.keys(TARGETS);
  for (const n of names) {
    if (!TARGETS[n]) throw new Error(`知らない出力先: ${n}（learn か tools）`);
    TARGETS[n]();
  }
}
