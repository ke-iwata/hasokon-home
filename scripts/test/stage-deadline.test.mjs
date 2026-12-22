// 公開待ちの tools の「公開の期日」の見張り（scripts/stage-deadline.mjs）。
//
// 仕様: docs/features/tools-kokai-kijitsu-kire.md の B と「テスト」1〜6
//
// CI で落ちるのは「新しく足した wip / preview の仕様書に `**公開の期日**` の行が無い」とき
// （テスト 6）だけ。期日を過ぎたもの（overdue）は週次の gsc-audit の warning に出すだけで、
// ここでは落とさない。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  classify,
  formatReport,
  loadDeadlineEntries,
  MISSING_ALLOWLIST,
  parseDeadline,
  parseToolSpecs,
  unexpectedMissing,
  warningLine,
} from '../lib/stage-deadline.mjs';
import { parseArgs, run } from '../stage-deadline.mjs';

const TODAY = '2026-12-22';
const date = (d) => ({ kind: 'date', date: d });
const entry = (slug, stage, deadline, spec = `docs/features/${slug}.md`) => ({ slug, stage, spec, deadline });
const slugs = (list) => list.map((e) => e.slug);

describe('classify（テスト 1：境界日）', () => {
  const result = classify(
    [
      entry('yesterday', 'wip', date('2026-12-21')),
      entry('today', 'wip', date('2026-12-22')),
      entry('plus14', 'preview', date('2027-01-05')),
      entry('plus15', 'wip', date('2027-01-06')),
    ],
    TODAY,
  );

  it('期日 < 今日は overdue（遅れの日数つき）', () => {
    assert.deepEqual(slugs(result.overdue), ['yesterday']);
    assert.equal(result.overdue[0].days, 1);
  });

  it('期日＝今日と期日＝今日＋14日は soon', () => {
    assert.deepEqual(slugs(result.soon), ['today', 'plus14']);
    assert.deepEqual(
      result.soon.map((e) => e.days),
      [0, 14],
    );
  });

  it('期日＝今日＋15日は ok', () => {
    assert.deepEqual(slugs(result.ok), ['plus15']);
  });

  it('年をまたいでも日数を正しく数える', () => {
    const r = classify([entry('a', 'wip', date('2026-12-02'))], '2027-01-01');
    assert.equal(r.overdue[0].days, 30);
  });
});

describe('classify（テスト 2〜4）', () => {
  it('public の slug は対象にしない（期日を過ぎていても・行が無くても）', () => {
    const r = classify(
      [entry('p1', 'public', date('2026-01-01')), entry('p2', 'public', { kind: 'absent' }, null)],
      TODAY,
    );
    for (const list of Object.values(r)) assert.equal(list.length, 0);
  });

  it('registry のコメントに仕様書のパスが無い slug は missing', () => {
    const r = classify([entry('nospec', 'wip', { kind: 'absent' }, null)], TODAY);
    assert.deepEqual(slugs(r.missing), ['nospec']);
  });

  it('仕様書に行が無ければ missing', () => {
    const r = classify([entry('noline', 'wip', { kind: 'absent' })], TODAY);
    assert.deepEqual(slugs(r.missing), ['noline']);
  });

  it('「なし」は ok（期日なし）で、warning にしない', () => {
    const r = classify([entry('none', 'wip', { kind: 'none' })], TODAY);
    assert.deepEqual(slugs(r.ok), ['none']);
    assert.equal(r.ok[0].date, null);
    assert.equal(warningLine(r), null);
  });
});

describe('parseDeadline（テスト 5：書式）', () => {
  it('YYYY-MM-DD を読む', () => {
    assert.deepEqual(parseDeadline('# t\n\n**公開の期日**：2027-01-08\n\n**状態**：x'), date('2027-01-08'));
  });

  it('値のあとに括弧で理由を添えてもよい', () => {
    assert.deepEqual(parseDeadline('**公開の期日**：2027-01-08（共通テストの前）'), date('2027-01-08'));
  });

  it('「なし」を読む', () => {
    assert.deepEqual(parseDeadline('**公開の期日**：なし'), { kind: 'none' });
  });

  it('行が無ければ absent', () => {
    assert.deepEqual(parseDeadline('# t\n\n**いつ `public` にするか**：2027-01-08 まで'), { kind: 'absent' });
  });

  it('書式違いは missing ではなく invalid', () => {
    for (const bad of ['2027/1/8', '2027-1-8', '1月8日', '2027-02-30', '']) {
      const d = parseDeadline(`**公開の期日**：${bad}`);
      assert.equal(d.kind, 'invalid', bad);
      const r = classify([entry('bad', 'wip', d)], TODAY);
      assert.deepEqual(slugs(r.invalid), ['bad']);
      assert.equal(r.missing.length, 0);
    }
  });
});

describe('parseToolSpecs', () => {
  const source = [
    'export const tools: ToolDef[] = [',
    ...Array.from({ length: 10 }, (_, i) =>
      [
        '  {',
        i === 0 ? '    // 仕様: docs/features/first-spec.md（2026-12-20 までに public）' : '',
        `    slug: 's${i}',`,
        `    name: 'n${i}',`,
        `    stage: '${i === 0 ? 'wip' : 'public'}',`,
        '  },',
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    '];',
  ].join('\n');

  it('エントリのコメントから仕様書のパスを拾う（無ければ null）', () => {
    const specs = parseToolSpecs(source);
    assert.equal(specs.length, 10);
    assert.deepEqual(specs[0], { slug: 's0', name: 'n0', stage: 'wip', spec: 'docs/features/first-spec.md' });
    assert.equal(specs[1].spec, null);
  });

  it('1 本の仕様書を複数の slug が指していれば、同じ期日を全部に使う', () => {
    const shared = source.replace("    slug: 's1',", "    // 仕様: docs/features/first-spec.md\n    slug: 's1',").replace(
      "slug: 's1',\n    name: 'n1',\n    stage: 'public'",
      "slug: 's1',\n    name: 'n1',\n    stage: 'wip'",
    );
    const files = {
      'tools/lib/registry.ts': shared,
      'docs/features/first-spec.md': '# x\n\n**公開の期日**：2026-12-20\n',
    };
    const entries = loadDeadlineEntries((p) => {
      if (!(p in files)) throw new Error(`no ${p}`);
      return files[p];
    });
    const r = classify(entries, TODAY);
    assert.deepEqual(slugs(r.overdue), ['s0', 's1']);
  });

  it('仕様書のファイルが無ければ missing', () => {
    const entries = loadDeadlineEntries((p) => {
      if (p === 'tools/lib/registry.ts') return source;
      throw new Error('ENOENT');
    });
    const r = classify(entries, TODAY);
    assert.deepEqual(slugs(r.missing), ['s0']);
  });
});

describe('出力', () => {
  const r = classify(
    [
      entry('late', 'wip', date('2026-12-02')),
      entry('near', 'preview', date('2027-01-05')),
      entry('bad', 'wip', { kind: 'invalid', raw: '1/8' }),
      entry('gone', 'wip', { kind: 'absent' }, null),
    ],
    TODAY,
  );

  it('overdue があれば ::warning:: を 1 行（slug・期日・遅れ）', () => {
    const w = warningLine(r);
    assert.match(w, /^::warning::/);
    assert.match(w, /late（2026-12-02・20日遅れ）/);
    assert.doesNotMatch(w, /near/);
  });

  it('レポートに 期日切れ・14日以内・書式違い・行が無い が出る', () => {
    const md = formatReport(r, TODAY);
    assert.match(md, /期日切れ 1 本・14日以内 1 本/);
    assert.match(md, /\| `late` \| wip \| 2026-12-02 \| 20日 \|/);
    assert.match(md, /\| `near` \| preview \| 2027-01-05 \| 14日 \|/);
    assert.match(md, /`bad`/);
    assert.match(md, /期日の行が無い：`gone`/);
  });

  it('run は warning を出しても終了コード 0、--today で日付を差し替えられる', () => {
    const logs = [];
    const code = run(['--today', TODAY], { log: (s) => logs.push(s), env: {}, load: () => [entry('late', 'wip', date('2026-12-02'))] });
    assert.equal(code, 0);
    assert.ok(logs.some((l) => l.startsWith('::warning::')));
  });

  it('読めなければ終了コード 2・不正な引数も 2', () => {
    const quiet = { log: () => {}, env: {} };
    assert.equal(run([], { ...quiet, load: () => { throw new Error('x'); } }), 2);
    assert.equal(run(['--today', '2027/1/8'], quiet), 2);
    assert.throws(() => parseArgs(['--nope']));
  });
});

describe('リポジトリの registry と仕様書（テスト 6：CI で落ちるのはここだけ）', () => {
  const entries = loadDeadlineEntries();
  const result = classify(entries, TODAY);

  it('除外の一覧に無い公開待ちは、仕様書に `**公開の期日**` の行がある', () => {
    const bad = unexpectedMissing(result).map((e) => `${e.slug}（${e.spec ?? '仕様書のコメントなし'}）`);
    assert.deepEqual(
      bad,
      [],
      '新しい wip / preview の仕様書に `**公開の期日**：YYYY-MM-DD`（期日が無ければ「なし」）を書く。docs/features/tools-kokai-kijitsu-kire.md の B',
    );
  });

  it('`**公開の期日**` の書式が正しい（YYYY-MM-DD か なし）', () => {
    assert.deepEqual(slugs(result.invalid), []);
  });

  it('除外の一覧は、registry にある公開待ちの slug だけ（public にしたら一覧から外す）', () => {
    const waiting = new Set(entries.filter((e) => e.stage !== 'public').map((e) => e.slug));
    assert.deepEqual(
      MISSING_ALLOWLIST.filter((s) => !waiting.has(s)),
      [],
    );
  });

  it('公開待ちを数え切れている（読み取りが壊れて 0 件にならない）', () => {
    assert.ok(entries.filter((e) => e.stage !== 'public').length >= 10);
  });

  it('gsc-audit.yml の週次で、落とさずに回す', () => {
    const yaml = readFileSync(new URL('../../.github/workflows/gsc-audit.yml', import.meta.url), 'utf8');
    const start = yaml.indexOf('- name: 公開待ちの tools の期日を見る');
    assert.ok(start > 0);
    const step = yaml.slice(start, yaml.indexOf('- name: 結果を artifact'));
    assert.match(step, /node scripts\/stage-deadline\.mjs \|\| code=\$\?/);
    assert.match(step, /!cancelled\(\)/);
    assert.doesNotMatch(step, /exit "\$code"/);
    assert.doesNotMatch(step, /secrets\./);
  });
});
