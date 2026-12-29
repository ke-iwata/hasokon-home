#!/usr/bin/env node
// GA4 のカスタム定義（ディメンション・指標）が、登録する一覧のとおりに登録されているかを見る。
//
// 仕様: docs/features/ga4-custom-definitions.md の B
//
//   node scripts/ga4-custom-definitions.mjs            # メタデータ API と突き合わせる
//   node scripts/ga4-custom-definitions.mjs --dry-run  # API を叩かず一覧だけ出す
//
// 2026-12-29 の時点でカスタム定義は 0 件で、`tool_use` の `action` も `web_vitals` の
// `metric_name` も 3 か月読めていなかった。**カスタム定義は登録した日から先しか溜まらない**ので、
// 登録漏れを毎週の監査（.github/workflows/gsc-audit.yml）で warning に出す。
//
// 登録する一覧は scripts/ga4-custom-definitions.json。運営者はその表を上から GA4 の管理画面で
// 登録する（仕様書の A）。このスクリプトは**読むだけ**で、登録はしない
// （Admin API で登録するにはサービスアカウントの権限を広げる必要があり、仕様書で「やらない」とした）。
//
// 認証は ga4-ai-channel.mjs と同じサービスアカウント・同じ `analytics.readonly`。

import { appendFile, readFile } from 'node:fs/promises';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { compareCustomDefinitions, getMetadata } from './lib/ga4.mjs';
import { ANALYTICS_READONLY_SCOPE, fetchAccessToken, parseServiceAccount } from './lib/google-auth.mjs';

/** 終了コード。--help の説明と揃えてある。 */
export const EXIT_OK = 0;
export const EXIT_MISSING = 1;
export const EXIT_FAILED = 2;

/** GA4 のプロパティ。ga4-ai-channel.mjs と同じ */
export const DEFAULT_PROPERTY_ID = '548154955';

/** 登録する一覧 */
export const DEFINITIONS_PATH = fileURLToPath(new URL('./ga4-custom-definitions.json', import.meta.url));

/** 警告文に添える仕様書の場所 */
export const SPEC = 'docs/features/ga4-custom-definitions.md の A';

export const DEFAULTS = Object.freeze({
  propertyId: DEFAULT_PROPERTY_ID,
  dryRun: false,
  help: false,
});

const USAGE = `使い方: node scripts/ga4-custom-definitions.mjs [オプション]

GA4 Data API のメタデータ（properties.getMetadata）を読み、
scripts/ga4-custom-definitions.json の全項目が customEvent:<パラメータ名> として
登録されているかを見る（ディメンションはディメンション側、指標は指標側にあるときだけ登録済み）。
未登録があれば警告を出す。登録はしない（運営者が GA4 の管理画面で行う）。
仕様: docs/features/ga4-custom-definitions.md

オプション:
  --property <id>   GA4 のプロパティID（既定: ${DEFAULTS.propertyId}）
  --dry-run         APIを叩かず、登録する一覧だけ出す
  --help            この説明を出す

環境変数:
  GOOGLE_SERVICE_ACCOUNT_JSON  サービスアカウントのJSON（生でもbase64でも可）
  GITHUB_STEP_SUMMARY          あれば結果の表を追記する（GitHub Actions が設定する）

終了コード:
  0  全部登録済み／--dry-run が成功
  1  未登録のカスタム定義がある
  2  実行できなかった（認証・APIの失敗など）`;

export function usage() {
  return USAGE;
}

/** @param {string[]} argv 実行ファイル名を除いた引数 */
export function parseArgs(argv) {
  const options = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (arg !== '--property') throw new Error(`知らないオプションです: ${arg}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} には値が必要です`);
    i += 1;
    options.propertyId = value;
  }
  return options;
}

/** 登録する一覧を読む。`definitions` と `ignored` を持つ */
export async function loadDefinitions(path = DEFINITIONS_PATH) {
  return JSON.parse(await readFile(path, 'utf8'));
}

const KIND_LABEL = { dimension: 'ディメンション', metric: '指標' };

/** --dry-run の出力。仕様書 A の表と同じ並び */
export function formatList(list) {
  const lines = [`登録するカスタム定義: ${list.definitions.length} 件（スコープはすべてイベント）`];
  for (const def of list.definitions) {
    const unit = def.measurementUnit ? `・単位 ${def.measurementUnit}` : '';
    lines.push(`  ${KIND_LABEL[def.kind]}  ${def.parameterName}（${def.displayName}${unit}）`);
  }
  lines.push(`登録しないもの: ${list.ignored.map((item) => item.parameterName).join(', ')}`);
  return lines.join('\n');
}

/** Step Summary に出す表（登録済み ✓／未登録 ✗） */
export function formatStepSummary(result, definitions) {
  const byName = new Map(definitions.map((def) => [def.parameterName, def]));
  const lines = [
    '### GA4 のカスタム定義',
    '',
    result.missing.length === 0
      ? `全 ${result.rows.length} 件が登録済み。`
      : `**未登録 ${result.missing.length} 件**／全 ${result.rows.length} 件。登録の手順は ${SPEC}`,
    '',
    '| 状態 | 種類 | パラメータ名 | 表示名 |',
    '|---|---|---|---|',
  ];
  for (const row of result.rows) {
    lines.push(
      `| ${row.registered ? '✓' : '✗'} | ${KIND_LABEL[row.kind]} | \`${row.parameterName}\` | ${byName.get(row.parameterName)?.displayName ?? ''} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/**
 * @param {string[]} argv 実行ファイル名を除いた引数
 * @param {{
 *   env?: Record<string, string|undefined>,
 *   getAccessToken?: (sa: object) => Promise<string>,
 *   metadata?: (params: object) => Promise<{ok: boolean, body?: object, error?: string}>,
 *   definitions?: { definitions: object[], ignored: object[] },
 *   appendSummary?: (path: string, text: string) => Promise<void>,
 *   stdout?: (line: string) => void,
 *   stderr?: (line: string) => void,
 * }} [deps] テストから差し替えるための入り口
 */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const metadata = deps.metadata ?? getMetadata;
  const appendSummary = deps.appendSummary ?? ((path, text) => appendFile(path, text, 'utf8'));
  const out = deps.stdout ?? ((line) => console.log(line));
  const log = deps.stderr ?? ((line) => console.error(line));
  const getAccessToken =
    deps.getAccessToken ??
    (async (sa) => (await fetchAccessToken(sa, { scope: ANALYTICS_READONLY_SCOPE })).accessToken);

  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    log(error.message);
    log('');
    log(usage());
    return EXIT_FAILED;
  }

  if (options.help) {
    out(usage());
    return EXIT_OK;
  }

  let list;
  try {
    list = deps.definitions ?? (await loadDefinitions());
  } catch (error) {
    log(`登録する一覧を読めません: ${error.message}`);
    return EXIT_FAILED;
  }

  if (options.dryRun) {
    out(formatList(list));
    return EXIT_OK;
  }

  let accessToken;
  try {
    const serviceAccount = parseServiceAccount(env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '');
    accessToken = await getAccessToken(serviceAccount);
  } catch (error) {
    log(`認証に失敗: ${error.message}`);
    log('環境変数 GOOGLE_SERVICE_ACCOUNT_JSON に、権限のあるサービスアカウントを設定してください。');
    return EXIT_FAILED;
  }

  const response = await metadata({ propertyId: options.propertyId, accessToken });
  if (!response.ok) {
    log(`GA4 のメタデータを取れません: ${response.error}`);
    log('サービスアカウントが GA4 プロパティの閲覧権限を持っているか確認してください。');
    return EXIT_FAILED;
  }

  const result = compareCustomDefinitions(response.body, list.definitions);
  const registered = result.rows.length - result.missing.length;
  out(`GA4 のカスタム定義: 登録済み ${registered} / ${result.rows.length} 件`);
  for (const row of result.rows) {
    out(`  ${row.registered ? '✓' : '✗'} ${KIND_LABEL[row.kind]} ${row.parameterName}`);
  }

  if (env.GITHUB_STEP_SUMMARY) {
    await appendSummary(env.GITHUB_STEP_SUMMARY, formatStepSummary(result, list.definitions));
  }

  if (result.missing.length > 0) {
    const prefix = env.GITHUB_ACTIONS === 'true' ? '::warning::' : '警告: ';
    log(`${prefix}GA4 にカスタム定義が未登録：${result.missing.join(', ')}（${SPEC}）`);
    return EXIT_MISSING;
  }
  return EXIT_OK;
}

// テストから import しても走らないように、直接実行のときだけ動かす
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error);
      process.exitCode = EXIT_FAILED;
    },
  );
}
