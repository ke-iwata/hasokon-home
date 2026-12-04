import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { chapterStages, toolStages } from '../gen-link-data.mjs';
import { loadChapters, parseRegistry, readRepoFile } from '../lib/registry.mjs';

/**
 * 学ぶ ⇔ ツールの相互リンクの両向きが一致しているか。
 * 仕様: docs/features/learn-tools-sogo-link.md の C
 *
 * - 章 → ツール：`learn/lib/curriculum.ts` の章の `tools`
 * - ツール → 章：`tools/lib/learn-links.ts` の `LEARN_LINKS`
 *
 * 2つは**互いの逆**でなければならない。片方だけ足すと、
 * 章からはツールへ行けるのにツールからは戻れない（あるいはその逆）になる。
 * slug のタイプミスは 404 のリンクになるので、registry に実在するかも見る。
 *
 * どちらのアプリも TypeScript なので、`scripts/lib/registry.mjs` と同じく字面で読む。
 * 読み取りが壊れて0件になったときに「何も見ていないのに通る」状態にならないよう、
 * 件数の下限も確かめる。
 */

/** curriculum.ts の章ごとの `tools`（章の slug → ツールの slug） */
function chapterTools() {
  const src = readRepoFile('learn/lib/curriculum.ts');
  const body = src.slice(src.indexOf('export const chapters'));
  const out = new Map();
  for (const chunk of body.split(/\n  \{\n/).slice(1)) {
    const block = chunk.split(/\n  \},?/)[0];
    const slug = (block.match(/slug:\s*'([^']+)'/) ?? [])[1];
    const tools = block.match(/tools:\s*\[([^\]]*)\]/);
    if (!slug || !tools) continue;
    out.set(slug, [...tools[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
  }
  return out;
}

/** learn-links.ts の `LEARN_LINKS`（ツールの slug → 章の slug） */
function toolLearnLinks() {
  const src = readRepoFile('tools/lib/learn-links.ts');
  const open = src.indexOf('export const LEARN_LINKS');
  assert.ok(open >= 0, 'LEARN_LINKS の定義が見つからない');
  const body = src.slice(open, src.indexOf('\n};', open));
  const out = new Map();
  for (const m of body.matchAll(/^\s+'?([a-z0-9-]+)'?:\s*\[([^\]]*)\]/gm)) {
    out.set(m[1], [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]));
  }
  return out;
}

/** Map<a, b[]> を「a→b」の組の集合にする */
function pairs(map, flip = false) {
  const out = new Set();
  for (const [k, vs] of map) for (const v of vs) out.add(flip ? `${v}→${k}` : `${k}→${v}`);
  return out;
}

const fromLearn = chapterTools();
const fromTools = toolLearnLinks();

describe('学ぶ ⇔ ツールの相互リンク', () => {
  it('両方の対応を読めている（読み取りが壊れて0件になっていない）', () => {
    // 初回の対応は章7本・ツール8本（仕様書 A-4・B-3）
    assert.ok(fromLearn.size >= 7, `章の tools を ${fromLearn.size} 件しか読めない`);
    assert.ok(fromTools.size >= 8, `LEARN_LINKS を ${fromTools.size} 件しか読めない`);
  });

  it('章の tools と LEARN_LINKS が互いの逆になっている', () => {
    const a = pairs(fromLearn); // 章→ツール
    const b = pairs(fromTools, true); // ツール→章 を 章→ツール に直したもの
    const onlyLearn = [...a].filter((p) => !b.has(p));
    const onlyTools = [...b].filter((p) => !a.has(p));
    assert.deepEqual(
      onlyLearn,
      [],
      `curriculum.ts にだけある（tools/lib/learn-links.ts に逆向きを足す）: ${onlyLearn.join(', ')}`,
    );
    assert.deepEqual(
      onlyTools,
      [],
      `learn-links.ts にだけある（learn/lib/curriculum.ts の章の tools に足す）: ${onlyTools.join(', ')}`,
    );
  });

  it('章の tools に書いたツールが tools/lib/registry.ts に実在する', () => {
    const slugs = new Set(
      parseRegistry(readRepoFile('tools/lib/registry.ts'), 'tools').map((t) => t.slug),
    );
    for (const [chapter, tools] of fromLearn) {
      for (const t of tools) assert.ok(slugs.has(t), `${chapter} の tools「${t}」が registry に無い`);
    }
  });

  it('LEARN_LINKS に書いた章が learn/lib/curriculum.ts に実在する', () => {
    const slugs = new Set(loadChapters().map((c) => c.slug));
    for (const [tool, chapters] of fromTools) {
      for (const c of chapters) assert.ok(slugs.has(c), `${tool} の章「${c}」が curriculum に無い`);
    }
  });

  it('関連の薄い章（複利・口座開設）には初回から付けない', () => {
    // 仕様書 A-4「初回から外す」。章の内容をそのまま試せるツールではない
    assert.equal(fromLearn.has('fukuri'), false);
    assert.equal(fromLearn.has('koza-kaisetsu'), false);
  });
});

describe('gen-link-data.mjs（相手アプリの stage を JSON にする）', () => {
  it('ツールは全件、name・description・stage つきで書き出す', () => {
    const stages = toolStages();
    const registry = parseRegistry(readRepoFile('tools/lib/registry.ts'), 'tools');
    assert.equal(Object.keys(stages).length, registry.length);
    for (const t of registry) {
      assert.equal(stages[t.slug].stage, t.stage);
      assert.ok(stages[t.slug].name.length > 0);
      assert.ok(stages[t.slug].description.length > 0, `${t.slug} の説明が読めない`);
    }
    // preview のツールも stage ごと渡す（出すかどうかは learn 側が決める）
    assert.equal(stages['kodomo-nisa'].stage, 'preview');
  });

  it('章は全件、subject・title・stage つきで書き出す', () => {
    const stages = chapterStages();
    assert.equal(Object.keys(stages).length, loadChapters().length);
    assert.deepEqual(stages.fudosan, {
      subject: 'toshi',
      title: '不動産（現物）',
      stage: 'public',
    });
  });

  it('learn・tools の pretest・prebuild・predev がすべて生成を回す', () => {
    // CI は npm ci → npm test → npm run build の順。prebuild だけだと vitest が JSON を見つけられない
    for (const app of ['learn', 'tools']) {
      const { scripts } = JSON.parse(readRepoFile(`${app}/package.json`));
      for (const hook of ['pretest', 'prebuild', 'predev']) {
        assert.match(
          scripts[hook] ?? '',
          new RegExp(`gen-link-data\\.mjs ${app}\\b`),
          `${app}/package.json の ${hook}`,
        );
      }
    }
  });

  it('生成物は commit しない（.gitignore に入っている）', () => {
    for (const app of ['learn', 'tools']) {
      assert.match(readRepoFile(`${app}/.gitignore`), /^lib\/generated\/$/m);
    }
  });
});
