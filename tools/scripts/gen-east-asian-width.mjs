#!/usr/bin/env node
/**
 * Markdown の表 作成・変換（lib/markdown-table.ts）が使う East Asian Width の範囲表を作る。
 *
 * 仕様: docs/features/markdown-table.md「幅の数え方」
 *
 * 使い方（tools/ で）:
 *   node scripts/gen-east-asian-width.mjs            # unicode.org の latest を取りにいく
 *   node scripts/gen-east-asian-width.mjs ./EastAsianWidth.txt   # 手元のファイルから
 *
 * 出力: lib/east-asian-width-data.ts（手で直さない。Unicode の版を上げるときはこれを回し直す）
 *
 * 持つのは F・W（幅 2）と A（Ambiguous。既定 1・切り替えで 2）の範囲だけ。
 * それ以外（Na・H・N）は 1 として扱うので表に要らない。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const URL_LATEST = 'https://www.unicode.org/Public/UCD/latest/ucd/EastAsianWidth.txt';
const OUT = fileURLToPath(new URL('../lib/east-asian-width-data.ts', import.meta.url));

const src = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : await (await fetch(URL_LATEST)).text();

const version = src.match(/^# EastAsianWidth-(\d+\.\d+\.\d+)\.txt/m)?.[1];
if (!version) throw new Error('EastAsianWidth.txt の版が読めません');

/** @type {{ wide: [number, number][], ambiguous: [number, number][] }} */
const ranges = { wide: [], ambiguous: [] };

for (const line of src.split('\n')) {
  const m = line.match(/^([0-9A-F]{4,6})(?:\.\.([0-9A-F]{4,6}))?\s*;\s*(\w+)/);
  if (!m) continue;
  const from = parseInt(m[1], 16);
  const to = m[2] ? parseInt(m[2], 16) : from;
  const kind = m[3] === 'F' || m[3] === 'W' ? 'wide' : m[3] === 'A' ? 'ambiguous' : null;
  if (!kind) continue;
  const list = ranges[kind];
  const last = list[list.length - 1];
  if (last && last[1] + 1 === from) last[1] = to;
  else list.push([from, to]);
}

for (const list of Object.values(ranges)) list.sort((a, b) => a[0] - b[0]);

const fmt = (list) =>
  list.map(([a, b]) => `0x${a.toString(16)},0x${b.toString(16)}`).join(',\n  ');

const body = `// このファイルは scripts/gen-east-asian-width.mjs が作った。手で直さない。
// 元データ: Unicode Character Database「EastAsianWidth.txt」${version}
// 仕様: docs/features/markdown-table.md「幅の数え方」

/** 範囲表の元にした Unicode の版 */
export const EAW_UNICODE_VERSION = '${version}';

/** East Asian Width が F・W の範囲（[始まり, 終わり] を平らに並べたもの。昇順） */
export const EAW_WIDE: readonly number[] = [
  ${fmt(ranges.wide)},
];

/** East Asian Width が A（Ambiguous）の範囲（同上） */
export const EAW_AMBIGUOUS: readonly number[] = [
  ${fmt(ranges.ambiguous)},
];
`;

writeFileSync(OUT, body);
console.log(`wrote ${OUT}: Unicode ${version}, wide ${ranges.wide.length} ranges, ambiguous ${ranges.ambiguous.length} ranges`);
