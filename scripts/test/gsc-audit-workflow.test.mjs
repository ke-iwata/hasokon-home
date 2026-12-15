// 週1回の計測ワークフロー（.github/workflows/gsc-audit.yml）の配線。
//
// 仕様: docs/features/google-index-recovery.md の「A. 監査スクリプトの内訳出力」
// 「週1回・結果は artifact・commitはしない」が守られているかを見張る。
// YAMLパーサは入れられない（scripts/ は依存パッケージゼロ）ので字面で見ている。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const WORKFLOW = fileURLToPath(new URL('../../.github/workflows/gsc-audit.yml', import.meta.url));
const yaml = readFileSync(WORKFLOW, 'utf8');

describe('gsc-audit.yml', () => {
  it('週1回のスケジュールで回る', () => {
    assert.match(yaml, /^\s+schedule:$/m);
    // 曜日指定（cron の5番目）があること。毎日回すとURL検査APIの上限に近づく
    assert.match(yaml, /cron: '[^']*\s[0-7]'/);
  });

  it('手でも回せる', () => {
    assert.match(yaml, /^\s+workflow_dispatch:$/m);
  });

  it('監査スクリプトを --out つきで呼ぶ', () => {
    assert.match(yaml, /node scripts\/gsc-canonical-audit\.mjs .*--out /);
  });

  it('サービスアカウントを Secret から渡す', () => {
    assert.match(yaml, /GOOGLE_SERVICE_ACCOUNT_JSON: \$\{\{ secrets\.GOOGLE_SERVICE_ACCOUNT_JSON \}\}/);
  });

  it('結果を artifact に残す', () => {
    assert.match(yaml, /actions\/upload-artifact@v\d/);
  });

  it('結果をリポジトリにcommitしない', () => {
    // 計測のたびにコミットが増えると履歴が読めなくなる。仕様書の「コミットはしない」
    assert.doesNotMatch(yaml, /git (commit|push)/);
  });

  it('書き込み権限を持たない', () => {
    assert.match(yaml, /^permissions:\n\s+contents: read$/m);
  });

  it('終了コード1（統合が未完了）ではジョブを落とさない', () => {
    // 1 は「旧サブドメインが残っている／検査に失敗したURLがある」で、いまはこれがふつう。
    // bash -e に素で書くとここで落ちるので、`|| code=$?` で受けているか見る
    assert.match(yaml, /\|\| code=\$\?/);
    assert.match(yaml, /if \[ "\$code" -ge 2 \]/);
  });
});

describe('AIチャネルの計測（相乗り）', () => {
  // 仕様: docs/features/ai-assistant-channel.md の A。
  // ジョブもSecretも増やさず、同じサービスアカウントで GA4 を引く
  it('同じジョブで ga4-ai-channel.mjs を --out つきで呼ぶ', () => {
    assert.match(yaml, /node scripts\/ga4-ai-channel\.mjs .*--out /);
  });

  it('GA4 の失敗で GSC の結果まで落とさない（警告どまり）', () => {
    const step = yaml.slice(yaml.indexOf('AIアシスタント経由の流入を数える'));
    assert.match(step, /\|\| code=\$\?/);
    assert.match(step, /::warning::/);
    // exit を書くと、権限待ちのあいだ毎週ジョブが赤くなる
    assert.doesNotMatch(step.slice(0, step.indexOf('- name: 結果を artifact')), /exit "\$code"/);
  });

  it('Secret が未設定のときは飛ばす（GSC 側と同じ判定に乗る）', () => {
    const step = yaml.slice(yaml.indexOf('AIアシスタント経由の流入を数える'));
    assert.match(step, /if: steps\.audit\.outputs\.skipped == 'false'/);
  });
});

describe('Bing の検索パフォーマンス（相乗り）', () => {
  // 仕様: docs/features/bing-search-performance-audit.md の C。
  // **Bing の失敗でその週の GSC・GA4 の結果を失わない**
  const start = yaml.indexOf('- name: Bing の検索パフォーマンスを取る');
  const step = yaml.slice(start, yaml.indexOf('- name: 結果を artifact'));

  it('GA4 のステップの直後にある', () => {
    assert.ok(start > yaml.indexOf('AIアシスタント経由の流入を数える'));
    assert.ok(start < yaml.indexOf('- name: 結果を artifact'));
  });

  it('bing-search-stats.mjs を hasokon.com・--out つきで呼び、キーは Secret から渡す', () => {
    assert.match(step, /node scripts\/bing-search-stats\.mjs --site https:\/\/hasokon\.com\/ .*--out "audit-out\/bing-/);
    assert.match(step, /BING_WEBMASTER_API_KEY: \$\{\{ secrets\.BING_WEBMASTER_API_KEY \}\}/);
  });

  it('終了コードで落とさない（警告どまり）', () => {
    assert.match(step, /\|\| code=\$\?/);
    assert.match(step, /::warning::/);
    assert.doesNotMatch(step, /exit "\$code"/);
  });

  it('GSC の skipped では止めず、キーが空なら自前で飛ばす', () => {
    assert.doesNotMatch(step, /steps\.audit\.outputs\.skipped/);
    assert.match(step, /if \[ -z "\$BING_WEBMASTER_API_KEY" \]/);
    // GSC のステップが飛ばされていると audit-out\/ が無い
    assert.match(step, /mkdir -p audit-out/);
  });

  it('artifact は Bing だけが動いた週も残す', () => {
    const artifact = yaml.slice(yaml.indexOf('- name: 結果を artifact'));
    assert.match(artifact, /if: always\(\) && hashFiles\('audit-out\/\*\*'\) != ''/);
    assert.match(artifact, /name: gsc-audit-\$\{\{ github\.run_id \}\}/);
  });
});

describe('リリースの遅れ（相乗り）', () => {
  // 仕様: docs/features/honban-release-gap-2026-11-16.md の B
  const start = yaml.indexOf('- name: リリースの遅れを数える');
  const step = yaml.slice(start, yaml.indexOf('- name: 結果を artifact'));

  it('チェックアウトを fetch-depth: 0 にする（shallow だとタグが取れない）', () => {
    const checkout = yaml.slice(yaml.indexOf('actions/checkout@'), yaml.indexOf('actions/setup-node@'));
    assert.match(checkout, /fetch-depth: 0/);
  });

  it('release-gap.mjs を呼び、Secret には頼らない', () => {
    assert.ok(start > 0);
    assert.match(step, /node scripts\/release-gap\.mjs/);
    assert.doesNotMatch(step, /secrets\./);
    assert.match(step, /if: \$\{\{ !cancelled\(\) \}\}/);
  });

  it('失敗にはしない（警告どまり）', () => {
    assert.match(step, /\|\| code=\$\?/);
    assert.match(step, /::warning::/);
    assert.doesNotMatch(step, /exit "\$code"/);
  });

  it('自動リリースはしない', () => {
    assert.doesNotMatch(yaml, /release\.yml|git tag|gh release/);
  });
});

describe('本番のタグで施行日の検査（相乗り）', () => {
  // 仕様: docs/features/honban-release-gap-2026-12-11.md の B-0
  const start = yaml.indexOf('- name: 本番のタグで施行日の検査を回す準備');
  const step = yaml.slice(start, yaml.indexOf('- name: リリースの遅れを数える'));

  it('リリースの遅れを数える直前に、tools の依存と gen-link-data を入れる（この順で）', () => {
    assert.ok(start > 0);
    assert.ok(start < yaml.indexOf('- name: リリースの遅れを数える'));
    const ci = step.indexOf('cd tools && npm ci');
    const gen = step.indexOf('node scripts/gen-link-data.mjs tools');
    assert.ok(ci > 0 && gen > ci);
  });

  it('失敗しても他の計測・artifact を落とさない（警告どまり・!cancelled）', () => {
    assert.match(step, /if: \$\{\{ !cancelled\(\) \}\}/);
    assert.match(step, /\|\| code=\$\?/);
    assert.match(step, /::warning::/);
    assert.doesNotMatch(step, /exit "\$code"/);
    assert.doesNotMatch(step, /secrets\./);
  });
});
