#!/usr/bin/env node
// 公開待ちの tools の「公開の期日」を見張る。
//
// 仕様: docs/features/tools-kokai-kijitsu-kire.md の B
//
//   node scripts/stage-deadline.mjs [--today YYYY-MM-DD]
//
// `stage` が `public` 以外のツールごとに、仕様書の `**公開の期日**：YYYY-MM-DD` を読み、
// 期日切れ・14日以内・それより先・行が無い・書式違いに分けて出す。
// 期日切れがあれば `::warning::`。**終了コードは 0 のまま**（期日を過ぎて出さないのは
// 運営の判断でありうる。止めると同じ週次の他の計測まで止まる）。
// **`stage` を自動で上げることはしない。**
//
// GitHub Actions の中では、本文を $GITHUB_STEP_SUMMARY（Job Summary）にも書く。

import { appendFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { classify, formatReport, jstToday, loadDeadlineEntries, warningLine } from './lib/stage-deadline.mjs';

export const EXIT_OK = 0;
export const EXIT_FAILED = 2;

export function parseArgs(argv) {
  const options = { today: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--today') {
      const v = argv[i + 1];
      if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('--today には YYYY-MM-DD を渡す');
      options.today = v;
      i += 1;
    } else throw new Error(`知らないオプション: ${arg}`);
  }
  return options;
}

export function run(argv, { log = console.log, env = process.env, now = new Date(), load = loadDeadlineEntries } = {}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (e) {
    log(e.message);
    return EXIT_FAILED;
  }
  if (options.help) {
    log('使い方: node scripts/stage-deadline.mjs [--today YYYY-MM-DD]\n仕様: docs/features/tools-kokai-kijitsu-kire.md の B');
    return EXIT_OK;
  }
  const today = options.today ?? jstToday(now);
  let result;
  try {
    result = classify(load(), today);
  } catch (e) {
    log(`registry・仕様書を読めませんでした: ${e.message}`);
    return EXIT_FAILED;
  }
  const report = formatReport(result, today);
  log(report);
  const warning = warningLine(result);
  if (warning) log(warning);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${report}\n`);
  return EXIT_OK;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = run(process.argv.slice(2));
}
