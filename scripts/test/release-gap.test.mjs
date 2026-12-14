// 「直したのに本番が古い」を数える（scripts/release-gap.mjs）。
//
// 仕様: docs/features/honban-release-gap-2026-11-16.md の B-4
//       docs/features/honban-release-gap-2026-11-30.md の「確かめること」
//       docs/features/honban-release-gap-2026-12-11.md の B-6

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { join } from 'node:path';

import {
  addDaysYmd,
  buildStageIndex,
  classifyCommit,
  DEFAULT_MAX_DAYS,
  displaySubject,
  EFFECTIVE_TEST_FILE,
  effectiveWarningLine,
  fileEffect,
  formatEffectiveSection,
  fixReason,
  formatReport,
  isFixPriority,
  jstDate,
  jstDaysBetween,
  parseEffectiveFailures,
  patchTodayOverride,
  prNumberOf,
  publicSlugsOf,
  readHistory,
  readSpecPriority,
  refLabel,
  runEffectiveAtTag,
  SHALLOW_WARNING,
  specPathOf,
  specPriorityOf,
  summarize,
  summarizeEffective,
  warningLine,
} from '../lib/release-gap.mjs';
import { DEFAULTS, parseArgs, run } from '../release-gap.mjs';

const ENTRIES = [
  { kind: 'tools', slug: 'sozoku-toki-kigen', stage: 'public' },
  { kind: 'tools', slug: 'aircon-denkidai', stage: 'public' },
  { kind: 'tools', slug: 'bmi', stage: 'wip' },
  { kind: 'tools', slug: 'menkyo-koshin', stage: 'wip' },
  { kind: 'tools', slug: 'shitsugyo-hoken', stage: 'public' },
  { kind: 'games', slug: 'daifugo', stage: 'public' },
  { kind: 'games', slug: 'chess', stage: 'wip' },
  { kind: 'learn', slug: 'nisa', stage: 'public' },
  { kind: 'tools', slug: 'ideco', stage: 'public' },
  { kind: 'tools', slug: 'komuin-bonus', stage: 'wip' },
];
const index = buildStageIndex(ENTRIES);

describe('classifyCommit（仕様書 B-1 の 4 区分）', () => {
  it('public-fix：件名が「正確さ」で、public の slug の app/ を触る', () => {
    assert.equal(
      classifyCommit(
        {
          subject: 'feat: 公開中ツールの正確さの点検（2026-11-04）の実装 (#458)',
          files: ['tools/app/sozoku-toki-kigen/page.tsx', 'docs/features/x.md'],
        },
        index,
      ),
      'public-fix',
    );
  });

  it('public-fix：件名のキーワードは「誤り」「ずれ」「条文」でも当たる', () => {
    for (const word of ['誤り', 'ずれ', '条文']) {
      const commit = { subject: `feat: 割引の1円の${word}を直す`, files: ['tools/lib/rounding.ts'] };
      assert.equal(classifyCommit(commit, index), 'public-fix', word);
    }
  });

  it('public-update：件名は当たらないが public の slug を触る', () => {
    assert.equal(
      classifyCommit(
        {
          subject: 'feat: エアコン電気代を冬向けに (#499)',
          files: ['tools/app/aircon-denkidai/Calculator.tsx', 'tools/lib/aircon-denkidai.ts'],
        },
        index,
      ),
      'public-update',
    );
  });

  it('public-update：home/ と learn/ の本文', () => {
    assert.equal(classifyCommit({ subject: 'feat: x', files: ['home/index.html'] }, index), 'public-update');
    assert.equal(classifyCommit({ subject: 'feat: x', files: ['learn/lib/curriculum.ts'] }, index), 'public-update');
    assert.equal(classifyCommit({ subject: 'feat: x', files: ['learn/app/_chapter/Body.tsx'] }, index), 'public-update');
  });

  it('deps：package.json / package-lock.json だけ', () => {
    assert.equal(
      classifyCommit(
        {
          subject: 'feat: next を 16.4.5 に上げる (#484)',
          files: ['tools/package.json', 'tools/package-lock.json', 'games/package-lock.json'],
        },
        index,
      ),
      'deps',
    );
  });

  it('unlisted：wip / preview の slug だけ（台帳と新しい共通ファイルは引きずられない）', () => {
    assert.equal(
      classifyCommit(
        {
          subject: 'feat: tools に「運転免許の更新期間 計算機」を wip で追加',
          files: [
            'tools/app/menkyo-koshin/page.tsx',
            'tools/lib/menkyo-koshin.ts',
            'tools/lib/registry.ts',
            'tools/app/ToolIcon.tsx',
            'tools/app/globals.css',
            'tools/lib/prefecture-capitals.ts',
            'tools/tests/menkyo-koshin.test.ts',
          ],
          added: ['tools/lib/prefecture-capitals.ts'],
        },
        index,
      ),
      'unlisted',
    );
  });

  it('public と wip の両方を触ったコミットは public-*（安全側）', () => {
    const commit = {
      subject: 'feat: BMI を wip で追加し、大富豪にイベントを足す',
      files: ['tools/app/bmi/page.tsx', 'games/app/daifugo/Game.tsx'],
    };
    assert.equal(classifyCommit(commit, index), 'public-update');
    assert.equal(classifyCommit({ ...commit, subject: 'feat: 大富豪の点数のずれ' }, index), 'public-fix');
  });

  it('lib/ の slug に結びつかない既存ファイルは、公開中の slug を持つアプリなら public-*（import はたどらない）', () => {
    const commit = { subject: 'feat: BMI を wip で追加', files: ['tools/app/bmi/page.tsx', 'tools/lib/rounding.ts'] };
    assert.equal(classifyCommit(commit, index), 'public-update');
  });

  it('台帳だけを触ったとき（stage を上げた など）は public-*', () => {
    assert.equal(classifyCommit({ subject: 'feat: BMI を public に', files: ['tools/lib/registry.ts'] }, index), 'public-update');
  });

  it('どれにも効かない（scripts/・docs/・テストだけ）は other', () => {
    assert.equal(
      classifyCommit(
        { subject: 'feat: 監査', files: ['scripts/release-gap.mjs', 'tools/tests/x.test.ts', 'CLAUDE.md', 'tools/CLAUDE.md'] },
        index,
      ),
      'other',
    );
  });
});

describe('仕様書の優先度で「誤りの修正」を見分ける（2026-11-30 仕様書の B）', () => {
  const S539 = {
    subject:
      'feat: 失業保険 計算機で65歳以上を高年齢求職者給付金として計算する — 66歳の例で939,600円ではなく372,500円（30歳未満の上限7,450円×50日／30日の一時金、認定日から受給期限までで日数を減らす） (#539)',
    files: [
      'tools/app/shitsugyo-hoken/Calculator.tsx',
      'tools/lib/shitsugyo-hoken.ts',
      'tools/tests/shitsugyo-hoken.test.ts',
      'docs/features/kourei-kyushokusha-kyufukin.md',
    ],
  };
  const S527 = {
    subject: 'feat: 大富豪の最初の画面で「考え中…」を出さない (#527)',
    files: ['games/app/daifugo/Game.tsx'],
  };

  it('#539：件名は当たらないが、優先度「高（公開中のツールの誤り）。」なら public-fix', () => {
    assert.equal(classifyCommit({ ...S539, specPriority: null }, index), 'public-update');
    assert.equal(classifyCommit({ ...S539, specPriority: '高（公開中のツールの誤り）。' }, index), 'public-fix');
    assert.equal(fixReason(S539.subject, '高（公開中のツールの誤り）。'), '仕様書の優先度');
  });

  it('#527：優先度「中。」なら public-update', () => {
    assert.equal(classifyCommit({ ...S527, specPriority: '中。' }, index), 'public-update');
  });

  it('優先度「高（公開中ページの正確さ・リリースが止まる）。」→ public-fix', () => {
    assert.equal(
      classifyCommit({ ...S527, specPriority: '高（公開中ページの正確さ・リリースが止まる）。' }, index),
      'public-fix',
    );
  });

  it('高でも誤り・正確さを含まない → public-update', () => {
    assert.equal(classifyCommit({ ...S527, specPriority: '高（年末の需要）。' }, index), 'public-update');
  });

  it('仕様書が null で件名に「誤り」→ いまどおり public-fix', () => {
    const c = { subject: 'feat: 大富豪の点数の誤り', files: S527.files, specPriority: null };
    assert.equal(classifyCommit(c, index), 'public-fix');
    assert.equal(fixReason(c.subject, null), '件名');
  });

  it('優先度「中。」＋件名に「誤り」→ public-fix（OR。仕様書の判定で落とさない）', () => {
    const c = { subject: 'feat: 大富豪の点数の誤り', files: S527.files, specPriority: '中。' };
    assert.equal(classifyCommit(c, index), 'public-fix');
  });

  it('優先度「最優先（1 は法対応・いま誤った答えを出している）。」→ public-fix', () => {
    assert.equal(
      classifyCommit({ ...S527, specPriority: '最優先（1 は法対応・いま誤った答えを出している）。' }, index),
      'public-fix',
    );
  });

  it('区分ごとに分けた「A は高、B は中、C は低。」は判定しない（件名に任せる）', () => {
    assert.equal(classifyCommit({ ...S527, specPriority: 'A は高、B は中、C は低。' }, index), 'public-update');
    assert.equal(isFixPriority('A は高（誤り）、B は中。'), false);
  });

  it('「いまは低（実装しない）。…高に上げる。」→ public-update（「高」の字を拾わない）', () => {
    assert.equal(
      classifyCommit(
        { ...S527, specPriority: 'いまは低（実装しない）。来訪が増えたら誤りの点検とあわせて高に上げる。' },
        index,
      ),
      'public-update',
    );
  });

  it('wip だけを触ったコミットは優先度が高でも unlisted（区分の順序を変えない）', () => {
    assert.equal(
      classifyCommit(
        { subject: 'feat: BMI を wip で', files: ['tools/app/bmi/page.tsx'], specPriority: '高（公開中のツールの誤り）。' },
        index,
      ),
      'unlisted',
    );
  });

  it('specPathOf：行頭の「仕様:」だけ・全角コロンは拾わない・複数行なら最初の 1 本', () => {
    assert.equal(specPathOf('本文\n\n仕様: docs/features/kourei-kyushokusha-kyufukin.md\n'), 'docs/features/kourei-kyushokusha-kyufukin.md');
    assert.equal(specPathOf('仕様: docs/features/jisa-keisan.md（#565）'), 'docs/features/jisa-keisan.md');
    assert.equal(specPathOf('注記。仕様: docs/features/chmod-permission.md'), null);
    assert.equal(specPathOf('仕様：docs/features/a.md'), null);
    assert.equal(specPathOf('仕様: docs/features/a.md\n仕様: docs/features/b.md'), 'docs/features/a.md');
    assert.equal(specPathOf(''), null);
    assert.equal(specPathOf(null), null);
  });

  it('specPriorityOf：最初の **優先度： 行の太字の中', () => {
    const md = '# x\n\n**状態**：提案\n**優先度：高（公開中のツールの誤り）。** 理由は…\n**優先度：中。**\n';
    assert.equal(specPriorityOf(md), '高（公開中のツールの誤り）。');
    assert.equal(specPriorityOf('# 優先度の行なし'), null);
  });

  it('readSpecPriority：コミットした時点の仕様書（sha:path）を読む。読めなければ null', () => {
    const sha = 'c'.repeat(40);
    const calls = [];
    const git = (args) => {
      calls.push(args.join(' '));
      if (args[0] === 'show' && args[1] === '-s') return '件名\n\n仕様: docs/features/kourei-kyushokusha-kyufukin.md\n';
      if (args[1] === `${sha}:docs/features/kourei-kyushokusha-kyufukin.md`) {
        return '**優先度：高（公開中のツールの誤り）。** 本文\n';
      }
      throw new Error('fatal: path does not exist');
    };
    assert.equal(readSpecPriority(git, sha), '高（公開中のツールの誤り）。');
    assert.ok(calls.includes(`show ${sha}:docs/features/kourei-kyushokusha-kyufukin.md`));

    const missing = (args) => {
      if (args[1] === '-s') return '仕様: docs/features/nai.md\n';
      throw new Error('fatal: path does not exist');
    };
    assert.equal(readSpecPriority(missing, sha), null);
  });

  it('readHistory → run：#539 の形が public-fix になり、根拠つきで warning が出る', () => {
    const sha = 'd'.repeat(40);
    const git = (args) => {
      const [cmd] = args;
      if (cmd === 'rev-parse') return 'false\n';
      if (cmd === 'describe') return 'v1.31.0\n';
      if (cmd === 'for-each-ref') return '2026-11-18T12:00:00+09:00\n';
      if (cmd === 'log') return `${sha}\t2026-11-22T12:00:00+09:00\t${S539.subject}\n`;
      if (cmd === 'show' && args[1] === '-s') return `${S539.subject}\n\n仕様: docs/features/kourei-kyushokusha-kyufukin.md\n`;
      if (cmd === 'show' && args[1] === `${sha}:docs/features/kourei-kyushokusha-kyufukin.md`) {
        return '**優先度：高（公開中のツールの誤り）。**\n';
      }
      if (cmd === 'show' && args[1] === '--name-status') return S539.files.map((f) => `M\t${f}`).join('\n');
      throw new Error(`想定外の git ${args.join(' ')}`);
    };
    const result = run(DEFAULTS, {
      git,
      entries: () => ENTRIES,
      now: '2026-11-30T09:00:00+09:00',
      effective: () => null,
    });
    assert.deepEqual(result.summary.groups['public-fix'].map((f) => f.ref), ['#539']);
    assert.match(result.lines[0], /#539 2026-11-22 {2}失業保険.*（根拠: 仕様書の優先度） → 公開中: shitsugyo-hoken$/m);
    assert.match(result.lines[1], /^::warning::公開中ページの修正 1 本（#539）/);
  });
});

describe('fileEffect', () => {
  it('lib/ のファイル名が slug で始まれば、その slug の段階に従う', () => {
    assert.equal(fileEffect('games/lib/chess-puzzles.ts', index), 'unlisted');
    assert.equal(fileEffect('tools/lib/bmi.ts', index), 'unlisted');
    assert.equal(fileEffect('tools/lib/sozoku-toki-kigen.ts', index), 'public');
  });

  it('tools/app/<slug> の slug は registry の段階で決まる', () => {
    assert.equal(fileEffect('tools/app/bmi/page.tsx', index), 'unlisted');
    assert.equal(fileEffect('games/app/daifugo/Game.tsx', index), 'public');
  });

  it('アプリの外・ビルドに入らないものは none', () => {
    assert.equal(fileEffect('docs/features/a.md', index), 'none');
    assert.equal(fileEffect('.github/workflows/deploy.yml', index), 'none');
    assert.equal(fileEffect('tools/tests/a.test.ts', index), 'none');
    assert.equal(fileEffect('tools/CLAUDE.md', index), 'none');
  });
});

describe('PR 番号', () => {
  it('件名末尾の (#NNN) から取る', () => {
    assert.equal(prNumberOf('feat: 何か (#458)'), 458);
    assert.equal(refLabel({ subject: 'feat: 何か (#458)', sha: 'abcdef0123456789' }), '#458');
  });

  it('無ければ短い SHA', () => {
    assert.equal(prNumberOf('feat: 直 push'), null);
    assert.equal(refLabel({ subject: 'feat: 直 push', sha: 'abcdef0123456789' }), 'abcdef0');
  });

  it('途中の (#NNN) は PR 番号にしない', () => {
    assert.equal(prNumberOf('feat: #458 (#12) の続き と書いた'), null);
  });

  it('表に出す件名からは feat: と末尾の (#NNN) を外す', () => {
    assert.equal(displaySubject('feat: 年齢計算の年またぎ (#477)'), '年齢計算の年またぎ');
  });
});

describe('日数は JST の暦日で数える', () => {
  it('2026-11-05 に入って 2026-11-08 に数えたら 3 日', () => {
    assert.equal(jstDaysBetween('2026-11-05T10:00:00+09:00', '2026-11-08T09:00:00+09:00'), 3);
  });

  it('UTC では前日でも JST で日付が変わっていれば翌日', () => {
    // 2026-11-04T15:30Z は JST 2026-11-05 00:30
    assert.equal(jstDate('2026-11-04T15:30:00Z'), '2026-11-05');
    assert.equal(jstDaysBetween('2026-11-04T15:30:00Z', '2026-11-08T00:00:00Z'), 3);
  });

  it('同じ暦日なら 0 日', () => {
    assert.equal(jstDaysBetween('2026-11-05T00:01:00+09:00', '2026-11-05T23:59:00+09:00'), 0);
  });
});

const NOW = '2026-11-16T09:00:00+09:00';
const COMMITS = [
  {
    sha: '1'.repeat(40),
    date: '2026-11-05T12:00:00+09:00',
    subject: 'feat: 公開中ツールの正確さの点検（2026-11-04）の実装 (#458)',
    files: ['tools/app/sozoku-toki-kigen/page.tsx'],
  },
  {
    sha: '2'.repeat(40),
    date: '2026-11-14T12:00:00+09:00',
    subject: 'feat: 割引の1円のずれ (#505)',
    files: ['tools/lib/rounding.ts'],
  },
  {
    sha: '3'.repeat(40),
    date: '2026-11-13T12:00:00+09:00',
    subject: 'feat: エアコン電気代を冬向けに (#499)',
    files: ['tools/app/aircon-denkidai/page.tsx'],
  },
  { sha: '4'.repeat(40), date: '2026-11-09T12:00:00+09:00', subject: 'feat: next (#484)', files: ['tools/package.json'] },
  { sha: '5'.repeat(40), date: '2026-11-10T12:00:00+09:00', subject: 'feat: BMI を wip で (#489)', files: ['tools/app/bmi/page.tsx'] },
  { sha: '6'.repeat(40), date: '2026-11-10T12:00:00+09:00', subject: 'docs: 仕様書 (#490)', files: ['docs/features/a.md'] },
];
const TAG = { name: 'v1.30.0', date: '2026-11-03T12:39:00+09:00' };

describe('summarize / formatReport（仕様書 B-2）', () => {
  const summary = summarize({ tag: TAG, commits: COMMITS, index, now: NOW });

  it('feat: だけを数え、区分ごとに分ける', () => {
    assert.equal(summary.featCount, 5);
    assert.deepEqual(summary.groups['public-fix'].map((f) => f.ref), ['#458', '#505']);
    assert.deepEqual(summary.groups['public-update'].map((f) => f.ref), ['#499']);
    assert.equal(summary.groups.deps.length, 1);
    assert.equal(summary.groups.unlisted.length, 1);
  });

  it('最長の日数と、しきい値を超えたものだけを warning の対象にする', () => {
    assert.equal(summary.oldestFixDays, 11);
    assert.equal(summary.maxDays, DEFAULT_MAX_DAYS);
    assert.deepEqual(summary.overdue.map((f) => f.ref), ['#458']);
    assert.equal(summary.warn, true);
    assert.match(warningLine(summary), /^::warning::公開中ページの修正 1 本（#458）が 3 日を超えて/);
  });

  it('本文に最終リリース・差・各区分の本数が出る', () => {
    const text = formatReport(summary);
    assert.match(text, /^本番の最終リリース: v1\.30\.0（2026-11-03、13 日前）$/m);
    assert.match(text, /^main との差: feat 5 本$/m);
    assert.match(text, /^本番に届いていない公開中ページの修正（public-fix）: 2 本 ← 最長 11 日$/m);
    assert.match(
      text,
      /^ {2}#458 2026-11-05 {2}公開中ツールの正確さの点検（2026-11-04）の実装（根拠: 件名） → 公開中: sozoku-toki-kigen$/m,
    );
    // 共通のファイル（lib/rounding.ts）だけなら slug は添えない
    assert.match(text, /^ {2}#505 2026-11-14 {2}割引の1円のずれ（根拠: 件名）$/m);
    assert.match(text, /^公開中ページの更新（public-update）: 1 本$/m);
    assert.match(text, /^依存の更新（deps）: 1 本$/m);
    assert.match(text, /^公開前のもの（unlisted）: 1 本（本番に出しても一覧には出ない）$/m);
    // other が 0 本なら行を出さない
    assert.doesNotMatch(text, /other/);
  });

  it('3 日以内なら warning を出さない', () => {
    const fresh = summarize({ tag: TAG, commits: COMMITS.slice(1), index, now: NOW });
    assert.equal(fresh.oldestFixDays, 2);
    assert.equal(fresh.warn, false);
    assert.equal(warningLine(fresh), null);
  });

  it('しきい値は maxDays で変えられる', () => {
    assert.equal(summarize({ tag: TAG, commits: COMMITS, index, now: NOW, maxDays: 11 }).warn, false);
    assert.equal(summarize({ tag: TAG, commits: COMMITS, index, now: NOW, maxDays: 1 }).overdue.length, 2);
  });
});

/** 固定の応答を返す git の替え玉 */
function fakeGit({ shallow = 'false', tags = true, log = '', show = {} }) {
  return (args) => {
    const [cmd] = args;
    if (cmd === 'rev-parse') return `${shallow}\n`;
    if (cmd === 'describe') {
      if (!tags) throw new Error('fatal: No names found, cannot describe anything.');
      return `${TAG.name}\n`;
    }
    if (cmd === 'for-each-ref') return `${TAG.date}\n`;
    if (cmd === 'log') return log;
    if (cmd === 'show') return show[args.at(-1)] ?? '';
    throw new Error(`想定外の git ${args.join(' ')}`);
  };
}

describe('readHistory / run', () => {
  it('履歴が shallow のときは「リリース前」と言わず、warning を出して数えない', () => {
    const git = fakeGit({ shallow: 'true' });
    assert.deepEqual(readHistory(git, 'origin/main'), { shallow: true });
    const result = run(DEFAULTS, { git, entries: () => ENTRIES, now: NOW });
    assert.equal(result.code, 0);
    assert.deepEqual(result.lines, [SHALLOW_WARNING]);
    assert.ok(!result.lines.join('\n').includes('リリース前'));
  });

  it('タグが 1 本も無いとき（shallow でない）は「リリース前」と出して落ちない', () => {
    const git = fakeGit({ tags: false, log: '' });
    const result = run(DEFAULTS, { git, entries: () => ENTRIES, now: NOW });
    assert.equal(result.code, 0);
    assert.match(result.lines[0], /リリース前/);
  });

  it('タグ以降の log と変更ファイルを読み、追加ファイルを区別する', () => {
    const sha = 'a'.repeat(40);
    const git = fakeGit({
      log: `${sha}\t2026-11-10T12:00:00+09:00\tfeat: 新ツール (#1)\n${'b'.repeat(40)}\t2026-11-10T12:00:00+09:00\tdocs: x (#2)\n`,
      show: { [sha]: 'A\ttools/lib/new-shared.ts\nM\ttools/app/bmi/page.tsx\n' },
    });
    const history = readHistory(git, 'origin/main');
    assert.equal(history.tag.name, 'v1.30.0');
    assert.deepEqual(history.commits[0].files, ['tools/lib/new-shared.ts', 'tools/app/bmi/page.tsx']);
    assert.deepEqual(history.commits[0].added, ['tools/lib/new-shared.ts']);
    // docs: のコミットの変更ファイルは読まない
    assert.deepEqual(history.commits[1].files, []);

    const result = run(DEFAULTS, { git, entries: () => ENTRIES, now: NOW, effective: () => null });
    assert.equal(result.summary.groups.unlisted.length, 1);
    assert.equal(result.lines.length, 1); // public-fix が無いので warning なし
  });
});

describe('parseArgs', () => {
  it('既定は origin/main・3 日・施行日の検査を回す', () => {
    assert.deepEqual(parseArgs([]), DEFAULTS);
    assert.equal(DEFAULTS.ref, 'origin/main');
    assert.equal(DEFAULTS.maxDays, 3);
    assert.equal(DEFAULTS.effective, true);
  });

  it('--no-effective で施行日の検査を止める', () => {
    assert.equal(parseArgs(['--no-effective']).effective, false);
  });

  it('--max-days と --ref を読む', () => {
    assert.equal(parseArgs(['--max-days', '7']).maxDays, 7);
    assert.equal(parseArgs(['--ref', 'HEAD']).ref, 'HEAD');
  });

  it('変な値は落とす', () => {
    assert.throws(() => parseArgs(['--max-days', '-1']));
    assert.throws(() => parseArgs(['--max-days']));
    assert.throws(() => parseArgs(['--unknown']));
  });
});

describe('publicSlugsOf（public-fix に触った公開中の slug を添える。2026-12-11 仕様書の B-5）', () => {
  it('#590 の形：件名は wip の追加でも、相乗りした ideco（public）を名指しする', () => {
    const files = [
      'tools/app/komuin-bonus/page.tsx',
      'tools/lib/komuin-bonus.ts',
      'tools/app/ideco/page.tsx',
      'tools/app/ideco/Calculator.tsx',
      'tools/lib/registry.ts',
      'docs/features/komuin-bonus.md',
    ];
    assert.deepEqual(publicSlugsOf(files, index), ['ideco']);
  });

  it('lib/ の名前が slug で始まるものも数え、games も見る。共通ファイル・learn・home は数えない', () => {
    assert.deepEqual(
      publicSlugsOf(
        [
          'tools/lib/aircon-denkidai.ts',
          'games/app/daifugo/Game.tsx',
          'tools/lib/rounding.ts',
          'learn/lib/curriculum.ts',
          'home/index.html',
          'tools/app/aircon-denkidai/page.tsx',
        ],
        index,
      ),
      ['aircon-denkidai', 'daifugo'],
    );
  });

  it('wip だけなら空', () => {
    assert.deepEqual(publicSlugsOf(['tools/app/bmi/page.tsx', 'games/lib/chess-puzzles.ts'], index), []);
  });
});

describe('本番のタグで施行日の検査（2026-12-11 仕様書の B-1〜B-4）', () => {
  it('addDaysYmd：月・年をまたいで暦日で足す', () => {
    assert.equal(addDaysYmd('2026-12-11', 7), '2026-12-18');
    assert.equal(addDaysYmd('2026-12-28', 7), '2027-01-04');
    assert.equal(addDaysYmd('2028-02-25', 7), '2028-03-03');
  });

  it('patchTodayOverride：古いタグの検査は 1 行だけ差し替え、新しい検査はそのまま、どちらでもなければ null', () => {
    const old = "describe('x', () => {\n  const today = todayYmd();\n});\n";
    assert.equal(
      patchTodayOverride(old),
      "describe('x', () => {\n  const today = process.env.POST_EFFECTIVE_TODAY || todayYmd();\n});\n",
    );
    const fresh = 'const today = todayYmd(new Date(), process.env.POST_EFFECTIVE_TODAY);';
    assert.equal(patchTodayOverride(fresh), fresh);
    assert.equal(patchTodayOverride('const today = "2026-01-01";'), null);
  });

  const report = (assertions, extra = {}) => ({
    testResults: [{ name: 'post-effective-copy.test.ts', status: 'failed', assertionResults: assertions, ...extra }],
  });

  it('parseEffectiveFailures：落ちた「<slug>（<日付> 施行）」だけを拾い、他の失敗は別にする', () => {
    const parsed = parseEffectiveFailures(
      report([
        { title: '表の施行日は YYYY-MM-DD で、対象のツールが registry にある', status: 'passed' },
        { title: 'ideco（2026-12-01 施行）', status: 'failed' },
        { title: 'nenkin-gensen（2026-12-15 施行）', status: 'skipped' },
        { title: 'kokunen-ikuji-menjo（2026-10-01 施行）', status: 'passed' },
        { title: 'stripLinks', status: 'failed' },
      ]),
    );
    assert.equal(parsed.total, 5);
    assert.deepEqual(parsed.failed, [{ slug: 'ideco', effectiveOn: '2026-12-01' }]);
    assert.deepEqual(parsed.otherFailures, ['stripLinks']);
  });

  it('parseEffectiveFailures：ファイルごと読めなかったら otherFailures', () => {
    const parsed = parseEffectiveFailures(report([], { message: 'Cannot find module' }));
    assert.equal(parsed.total, 0);
    assert.deepEqual(parsed.otherFailures, ['Cannot find module']);
  });

  const IDECO = { slug: 'ideco', effectiveOn: '2026-12-01' };
  const NENKIN = { slug: 'nenkin-gensen', effectiveOn: '2026-12-15' };

  it('落ちた slug の一覧 → 出力の節（7 日以内の欄には今日のぶんを重ねない）', () => {
    const r = summarizeEffective({
      tag: 'v1.31.0',
      today: '2026-12-11',
      todayFailed: [IDECO],
      soonFailed: [IDECO, NENKIN],
    });
    assert.equal(
      formatEffectiveSection(r),
      [
        '本番で施行日を過ぎた文面（post-effective-copy をタグ v1.31.0 で実行）:',
        '  今日       ideco（2026-12-01 施行）',
        '  7日以内    nenkin-gensen（2026-12-15 施行）',
      ].join('\n'),
    );
  });

  it('今日で 1 件でも落ちたら warning', () => {
    const r = summarizeEffective({ tag: 'v1.31.0', today: '2026-12-11', todayFailed: [IDECO], soonFailed: [IDECO] });
    assert.equal(r.warn, true);
    assert.match(effectiveWarningLine(r), /^::warning::本番（v1\.31\.0）で施行日を過ぎた「これから」の文面が残っています：ideco。/);
  });

  it('7 日以内だけなら warning なし（一覧だけ）', () => {
    const r = summarizeEffective({ tag: 'v1.33.0', today: '2026-12-14', todayFailed: [], soonFailed: [NENKIN] });
    assert.equal(r.warn, false);
    assert.equal(effectiveWarningLine(r), null);
    assert.match(formatEffectiveSection(r), /^ {2}今日 {7}なし$/m);
    assert.match(formatEffectiveSection(r), /^ {2}7日以内 {4}nenkin-gensen（2026-12-15 施行）$/m);
  });

  it('数えられなかったときは理由を 1 行で出し、warning は出さない', () => {
    const r = { error: 'tools/node_modules がありません（tools で npm ci を先に）' };
    assert.equal(
      formatEffectiveSection(r),
      '本番で施行日を過ぎた文面: 数えられませんでした（tools/node_modules がありません（tools で npm ci を先に））',
    );
    assert.equal(effectiveWarningLine(r), null);
    assert.equal(formatEffectiveSection(null), null);
  });

  const runGitFor = (show = {}) =>
    (args) => {
      const [cmd] = args;
      if (cmd === 'rev-parse') return 'false\n';
      if (cmd === 'describe') return 'v1.31.0\n';
      if (cmd === 'for-each-ref') return '2026-11-18T12:00:00+09:00\n';
      if (cmd === 'log') return '';
      if (cmd === 'show') return show[args[1]] ?? '';
      throw new Error(`想定外の git ${args.join(' ')}`);
    };

  it('run：タグと JST の今日を渡し、節を本文に、今日で落ちたら warning を最後に足す', () => {
    const calls = [];
    const result = run(DEFAULTS, {
      git: runGitFor(),
      entries: () => ENTRIES,
      // UTC では 12-10 でも JST では 12-11
      now: '2026-12-10T16:00:00Z',
      effective: (input) => {
        calls.push(input);
        return summarizeEffective({ ...input, todayFailed: [IDECO], soonFailed: [IDECO, NENKIN] });
      },
    });
    assert.deepEqual(calls, [{ tag: 'v1.31.0', today: '2026-12-11' }]);
    assert.match(result.lines[0], /^main との差: feat 0 本$/m);
    assert.match(result.lines[0], /^本番で施行日を過ぎた文面（post-effective-copy をタグ v1\.31\.0 で実行）:$/m);
    assert.equal(result.lines.length, 2);
    assert.match(result.lines[1], /^::warning::本番（v1\.31\.0）で施行日を過ぎた/);
  });

  it('run：数えられなくても他の節はいつもどおり。--no-effective なら回さない。タグが無ければ回さない', () => {
    const failed = run(DEFAULTS, {
      git: runGitFor(),
      entries: () => ENTRIES,
      now: NOW,
      effective: () => ({ error: 'gen-link-data.mjs が失敗しました' }),
    });
    assert.match(failed.lines[0], /^本番の最終リリース: v1\.31\.0/m);
    assert.match(failed.lines[0], /^本番で施行日を過ぎた文面: 数えられませんでした（gen-link-data\.mjs が失敗しました）$/m);
    assert.equal(failed.lines.length, 1);

    let called = false;
    const skipped = run({ ...DEFAULTS, effective: false }, {
      git: runGitFor(),
      entries: () => ENTRIES,
      now: NOW,
      effective: () => {
        called = true;
        return null;
      },
    });
    assert.equal(called, false);
    assert.doesNotMatch(skipped.lines[0], /施行日/);

    const noTag = run(DEFAULTS, {
      git: fakeGit({ tags: false, log: '' }),
      entries: () => ENTRIES,
      now: NOW,
      effective: () => {
        called = true;
        return null;
      },
    });
    assert.equal(called, false);
    assert.match(noTag.lines[0], /リリース前/);
  });
});

describe('runEffectiveAtTag（worktree の部分を差し替えて）', () => {
  /** メモリ上のファイルと、git・exec の呼び出しを記録する偽物 */
  function fakeEnv({ hasNodeModules = true, testSource = 'const today = todayYmd();', reports = {}, genExit = 0 } = {}) {
    const files = new Map();
    const log = [];
    const repoRoot = '/repo';
    if (hasNodeModules) files.set(join(repoRoot, 'tools', 'node_modules', '.bin', 'vitest'), '');
    let wt;
    const git = (args) => {
      log.push(['git', ...args]);
      if (args[0] === 'worktree' && args[1] === 'add') {
        wt = args[3];
        if (testSource !== null) files.set(join(wt, 'tools', EFFECTIVE_TEST_FILE), testSource);
      }
      return '';
    };
    const exec = (cmd, args, options) => {
      log.push([cmd, ...args, options.env?.POST_EFFECTIVE_TODAY ?? '']);
      if (cmd === 'node') return genExit;
      const day = options.env.POST_EFFECTIVE_TODAY;
      const out = args.find((a) => a.startsWith('--outputFile=')).slice('--outputFile='.length);
      if (reports[day]) files.set(out, JSON.stringify(reports[day]));
      return 1;
    };
    const fs = {
      existsSync: (p) => files.has(p),
      mkdtempSync: () => '/tmp/rg',
      readFileSync: (p) => files.get(p),
      writeFileSync: (p, v) => files.set(p, v),
      symlinkSync: (target, p) => log.push(['symlink', target, p]),
      rmSync: (p) => log.push(['rm', p]),
    };
    return { deps: { repoRoot, git, exec, fs }, files, log, wtTest: () => files.get(join(wt, 'tools', EFFECTIVE_TEST_FILE)) };
  }

  const vitestReport = (failedSlugs) => ({
    testResults: [
      {
        status: failedSlugs.length ? 'failed' : 'passed',
        assertionResults: [
          { title: '表の施行日は YYYY-MM-DD で、対象のツールが registry にある', status: 'passed' },
          ...['ideco（2026-12-01 施行）', 'nenkin-gensen（2026-12-15 施行）'].map((title) => ({
            title,
            status: failedSlugs.some((s) => title.startsWith(`${s}（`)) ? 'failed' : 'passed',
          })),
        ],
      },
    ],
  });

  it('今日と今日＋7日で回し、worktree を片づける（検査は worktree の中だけ差し替える）', () => {
    const env = fakeEnv({
      reports: { '2026-12-11': vitestReport(['ideco']), '2026-12-18': vitestReport(['ideco', 'nenkin-gensen']) },
    });
    const r = runEffectiveAtTag({ tag: 'v1.31.0', today: '2026-12-11' }, env.deps);
    assert.deepEqual(r.todayFailed, [IDECO_]);
    assert.deepEqual(r.soon, [{ slug: 'nenkin-gensen', effectiveOn: '2026-12-15' }]);
    assert.equal(r.warn, true);
    assert.equal(env.wtTest(), 'const today = process.env.POST_EFFECTIVE_TODAY || todayYmd();');
    const cmds = env.log.map((l) => l.slice(0, 3).join(' '));
    assert.ok(cmds[0].startsWith('git worktree add'));
    assert.ok(env.log.some((l) => l[0] === 'symlink' && l[1] === '/repo/tools/node_modules'));
    assert.ok(env.log.some((l) => l[0] === 'node' && l[1] === 'scripts/gen-link-data.mjs'));
    assert.deepEqual(
      env.log.filter((l) => l[0].endsWith('vitest')).map((l) => l.at(-1)),
      ['2026-12-11', '2026-12-18'],
    );
    assert.ok(env.log.some((l) => l[0] === 'git' && l[1] === 'worktree' && l[2] === 'remove'));
  });

  it('tools/node_modules が無ければ worktree を作らずに「数えられませんでした」', () => {
    const env = fakeEnv({ hasNodeModules: false });
    const r = runEffectiveAtTag({ tag: 'v1.31.0', today: '2026-12-11' }, env.deps);
    assert.match(r.error, /tools\/node_modules がありません/);
    assert.equal(env.log.length, 0);
  });

  it('gen-link-data が落ちた・結果が 0 件・検査が無い・「今日」を渡せない は error（worktree は片づける）', () => {
    const cases = [
      [{ genExit: 1 }, /gen-link-data/],
      [{ reports: { '2026-12-11': { testResults: [] } } }, /0 件/],
      [{ testSource: null }, /post-effective-copy\.test\.ts がありません/],
      [{ testSource: 'const today = "x";' }, /「今日」を渡せません/],
      [{ reports: {} }, /vitest の結果が出ませんでした/],
    ];
    for (const [opts, re] of cases) {
      const env = fakeEnv(opts);
      const r = runEffectiveAtTag({ tag: 'v1.31.0', today: '2026-12-11' }, env.deps);
      assert.match(r.error, re);
      assert.ok(env.log.some((l) => l[0] === 'git' && l[2] === 'remove'), String(re));
    }
  });
});

const IDECO_ = { slug: 'ideco', effectiveOn: '2026-12-01' };
