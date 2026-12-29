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

describe('CloudFront ログの集計（相乗り）', () => {
  // 仕様: docs/features/crawler-log-weekly-report.md の A〜C
  const checkStart = yaml.indexOf('- name: CloudFront ログの読み取りロールを確かめる');
  const authStart = yaml.indexOf('- name: CloudFront ログ用の AWS 認証');
  const countStart = yaml.indexOf('- name: CloudFront ログを数える');
  const end = yaml.indexOf('- name: 本番のタグで施行日の検査を回す準備');
  const check = yaml.slice(checkStart, authStart);
  const auth = yaml.slice(authStart, countStart);
  const count = yaml.slice(countStart, end);

  it('Bing の後ろ・結果の artifact の前に、確認→認証→集計の順で並ぶ', () => {
    assert.ok(checkStart > yaml.indexOf('- name: Bing の検索パフォーマンスを取る'));
    assert.ok(checkStart > 0 && authStart > checkStart && countStart > authStart && end > countStart);
    assert.ok(countStart < yaml.indexOf('- name: 結果を artifact'));
  });

  it('permissions に id-token: write がある（OIDC でロールを引き受ける）', () => {
    assert.match(yaml, /^permissions:\n\s+contents: read\n(\s+#.*\n)*\s+id-token: write$/m);
  });

  it('AWS_LOGS_READER_ROLE_ARN が空なら警告を出して exit 0 で飛ばす', () => {
    assert.match(check, /AWS_LOGS_READER_ROLE_ARN: \$\{\{ secrets\.AWS_LOGS_READER_ROLE_ARN \}\}/);
    assert.match(check, /if \[ -z "\$AWS_LOGS_READER_ROLE_ARN" \]; then\n\s+echo "::warning::[^\n]*\n\s+echo "enabled=false"[^\n]*\n\s+exit 0/);
    // GSC が飛ばされた週でも動く
    assert.match(check, /if: \$\{\{ !cancelled\(\) \}\}/);
    assert.doesNotMatch(check, /steps\.audit\.outputs\.skipped/);
  });

  it('認証と集計は Secret があるときだけ動き、認証の失敗でジョブを落とさない', () => {
    assert.match(auth, /aws-actions\/configure-aws-credentials@v\d/);
    assert.match(auth, /role-to-assume: \$\{\{ secrets\.AWS_LOGS_READER_ROLE_ARN \}\}/);
    assert.match(auth, /aws-region: us-east-1/);
    assert.match(auth, /continue-on-error: true/);
    // デプロイ用のロールは流用しない（仕様書の「やらないこと」）
    assert.doesNotMatch(yaml, /AWS_DEPLOY_ROLE_ARN/);
    for (const step of [auth, count]) {
      assert.match(step, /steps\.cflogs\.outputs\.enabled == 'true'/);
    }
  });

  it('デプロイと同じ configure-aws-credentials のバージョンを使う', () => {
    const deploy = readFileSync(
      fileURLToPath(new URL('../../.github/workflows/deploy.yml', import.meta.url)),
      'utf8',
    );
    const version = (s) => s.match(/aws-actions\/configure-aws-credentials@(v\d+)/)?.[1];
    assert.equal(version(auth), version(deploy));
  });

  it('aws s3 cp のパスが AWSLogs/ 配下に限られている（ロールの権限範囲と揃える）', () => {
    const paths = [...yaml.matchAll(/"s3:\/\/[^"]*"/g)].map((m) => m[0]);
    assert.ok(paths.length > 0);
    for (const p of paths) {
      assert.match(p, /^"s3:\/\/hasokon-cloudfront-logs\/AWSLogs\/\$ACCOUNT\/CloudFront\/\$face\/\$d\/"$/);
    }
    // 面の名前は hasokon-infra の logs.tf の log_prefix
    assert.match(count, /for face in hasokon-com tool-hasokon-com game-hasokon-com; do/);
    // 全期間を毎週 sync しない
    assert.doesNotMatch(yaml, /aws s3 sync/);
  });

  it('アカウント ID（12 桁の数字）を直書きしない', () => {
    assert.doesNotMatch(yaml, /(?<!\d)\d{12}(?!\d)/);
    assert.match(count, /ACCOUNT=\$\(aws sts get-caller-identity --query Account --output text\)/);
  });

  it('DAYS+1 日ぶん（0..DAYS）を落とし、schedule では 7 日', () => {
    assert.match(count, /seq 0 "\$DAYS"/);
    assert.match(count, /if \[ -z "\$CF_LOG_DAYS" \]; then\n\s+DAYS=7/);
  });

  it('workflow_dispatch に cf_log_days の入力があり、all は 2026-09-29 から数える', () => {
    const dispatch = yaml.slice(yaml.indexOf('workflow_dispatch:'), yaml.indexOf('\npermissions:'));
    assert.match(dispatch, /inputs:\n\s+cf_log_days:/);
    assert.match(count, /CF_LOG_DAYS: \$\{\{ inputs\.cf_log_days \}\}/);
    assert.match(count, /"\$CF_LOG_DAYS" = "all"/);
    assert.match(count, /date -u -d 2026-09-29 \+%s/);
  });

  it('落としたファイルが 0 件なら ::warning:: を出す', () => {
    assert.match(count, /if \[ "\$n" -eq 0 \]; then\n\s+echo "::warning::CloudFront のログを1件も落とせませんでした/);
  });

  it('--out は .json、stdout は .md に受けて Step Summary に貼る', () => {
    assert.match(
      count,
      /node scripts\/cf-logs-crawlers\.mjs --dir cflogs --days "\$DAYS" \\\n\s+--out "audit-out\/cf-logs-\$day\.json" > "audit-out\/cf-logs-\$day\.md" \|\| code=\$\?/,
    );
    assert.match(count, /cat "audit-out\/cf-logs-\$day\.md" >> "\$GITHUB_STEP_SUMMARY"/);
  });

  it('失敗しても他の計測を落とさない（警告どまり）', () => {
    assert.match(count, /::warning::CloudFront ログの集計に失敗しました/);
    assert.doesNotMatch(count, /exit "\$code"/);
    assert.doesNotMatch(count, /exit [1-9]/);
  });

  it('落としたログそのものは artifact に入れない', () => {
    const artifact = yaml.slice(yaml.indexOf('- name: 結果を artifact'));
    assert.match(artifact, /path: audit-out\/$/m);
    assert.doesNotMatch(artifact, /cflogs/);
  });
});

describe('GA4 のカスタム定義の登録漏れ（相乗り）', () => {
  // 仕様: docs/features/ga4-custom-definitions.md の B
  const start = yaml.indexOf('- name: GA4 のカスタム定義の登録漏れを見る');
  const step = yaml.slice(start, yaml.indexOf('- name:', start + 1));

  it('AIチャネルのステップの後ろ・結果の artifact の前にある', () => {
    assert.ok(start > yaml.indexOf('AIアシスタント経由の流入を数える'));
    assert.ok(start < yaml.indexOf('- name: 結果を artifact'));
  });

  it('ga4-custom-definitions.mjs を同じサービスアカウントで呼ぶ', () => {
    assert.match(step, /node scripts\/ga4-custom-definitions\.mjs/);
    assert.match(step, /GOOGLE_SERVICE_ACCOUNT_JSON: \$\{\{ secrets\.GOOGLE_SERVICE_ACCOUNT_JSON \}\}/);
  });

  it('Secret が未設定なら警告を出して exit 0 で飛ばす', () => {
    assert.match(
      step,
      /if \[ -z "\$GOOGLE_SERVICE_ACCOUNT_JSON" \]; then\n\s+echo "::warning::[^\n]*\n\s+exit 0/,
    );
    assert.match(step, /if: \$\{\{ !cancelled\(\) \}\}/);
  });

  it('終了コード 1（未登録あり）・2（失敗）でもジョブを落とさない', () => {
    assert.match(step, /\|\| code=\$\?/);
    assert.match(step, /::warning::/);
    assert.doesNotMatch(step, /exit "\$code"/);
  });
});
