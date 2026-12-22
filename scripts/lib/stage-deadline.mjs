/**
 * 公開待ち（`stage` が `public` 以外）のツールの「公開の期日」を読んで分ける。
 *
 * 仕様: docs/features/tools-kokai-kijitsu-kire.md の B
 *
 * 各仕様書の「いつ `public` にするか」は自由文で機械では読めないので、
 * 次の 1 行を足す約束にしてある（書式はこれだけ。期日が無ければ「なし」）。
 *
 *   **公開の期日**：2027-01-08
 *
 * registry のエントリのコメント `仕様: docs/features/<name>.md` から仕様書を開く。
 * 1 本の仕様書を複数の slug が指していれば、その期日を全部の slug に使う。
 *
 * ここは純関数だけ（ファイルを読むのは `loadDeadlineEntries()` の引数で差し替えられる）。
 */

import { parseRegistry, readRepoFile } from './registry.mjs';

/** `soon` に入れる日数（今日〜今日＋この日数） */
export const SOON_DAYS = 14;

/**
 * registry のコメントに自分の仕様書が無い（または別の仕様書を指している）公開待ちのツール。
 * 新しく `wip` で足すツールはここに入れず、仕様書に `**公開の期日**` を書くこと。
 * ここにある slug が `public` になったり registry から消えたりしたら、テストが知らせる。
 */
export const MISSING_ALLOWLIST = Object.freeze([
  'hoshu-kyugen-tokurei',
  'kosei-nenkin-jogen',
  'jutaku-loan-kojo',
  // コメントは google-index-recovery.md を指していて、ツールの仕様書ではない
  'shussan-yoteibi',
  'hinode-hinoiri',
]);

const SPEC_RE = /仕様:\s*(docs\/features\/[\w.-]+\.md)/;
const DEADLINE_LINE_RE = /^\*\*公開の期日\*\*：\s*(.*)$/m;

/**
 * registry.ts の中身から、slug ごとの stage と仕様書のパスを読む。
 * 件数・項目の検査は `parseRegistry()` に任せ、こちらは仕様書のパスだけを足す。
 */
export function parseToolSpecs(source) {
  const entries = parseRegistry(source, 'tools');
  const open = source.indexOf('export const tools');
  const body = source.slice(open, source.indexOf('\n];', open));
  const blocks = body
    .split(/\n  \{\n/)
    .slice(1)
    .map((chunk) => chunk.split(/\n  \},?/)[0]);
  return entries.map((e, i) => ({
    slug: e.slug,
    name: e.name,
    stage: e.stage,
    spec: (blocks[i].match(SPEC_RE) ?? [])[1] ?? null,
  }));
}

/**
 * 仕様書の本文から `**公開の期日**` を読む。
 *
 * @returns `{ kind: 'date', date }` / `{ kind: 'none' }`（「なし」）/
 *          `{ kind: 'absent' }`（行が無い）/ `{ kind: 'invalid', raw }`（書式違い）
 */
export function parseDeadline(markdown) {
  const m = markdown.match(DEADLINE_LINE_RE);
  if (!m) return { kind: 'absent' };
  // 値のあとに「（理由）」を添えてもよい。値そのものは先頭の語だけ
  const raw = m[1].trim();
  const value = raw.split(/[\s（(]/)[0];
  if (value === 'なし') return { kind: 'none' };
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && isRealDate(value)) {
    return { kind: 'date', date: value };
  }
  return { kind: 'invalid', raw };
}

function isRealDate(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

/** YYYY-MM-DD に日数を足す */
export function addDays(ymd, days) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** a − b の日数 */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

/** JST の今日（YYYY-MM-DD） */
export function jstToday(now = new Date()) {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * 公開待ちのツールを分ける。
 *
 * @param entries `{ slug, stage, spec, deadline }` の配列。`deadline` は `parseDeadline()` の結果
 *                （仕様書が無ければ `{ kind: 'absent' }` を入れておく）
 * @param today YYYY-MM-DD
 * @returns `overdue`（期日 < 今日）・`soon`（今日 ≤ 期日 ≤ 今日＋14日）・
 *          `ok`（それより先・期日なし）・`missing`（仕様書が無い・行が無い）・
 *          `invalid`（行はあるが書式違い）。`public` は対象にしない
 */
export function classify(entries, today, { soonDays = SOON_DAYS } = {}) {
  const out = { overdue: [], soon: [], ok: [], missing: [], invalid: [] };
  const soonLimit = addDays(today, soonDays);
  for (const e of entries) {
    if (e.stage === 'public') continue;
    const d = e.deadline ?? { kind: 'absent' };
    if (!e.spec || d.kind === 'absent') {
      out.missing.push({ ...e });
    } else if (d.kind === 'invalid') {
      out.invalid.push({ ...e });
    } else if (d.kind === 'none') {
      out.ok.push({ ...e, date: null });
    } else if (d.date < today) {
      out.overdue.push({ ...e, date: d.date, days: daysBetween(today, d.date) });
    } else if (d.date <= soonLimit) {
      out.soon.push({ ...e, date: d.date, days: daysBetween(d.date, today) });
    } else {
      out.ok.push({ ...e, date: d.date });
    }
  }
  const byDate = (a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.slug.localeCompare(b.slug);
  for (const list of Object.values(out)) list.sort(byDate);
  return out;
}

/** `missing` のうち、除外の一覧に無いもの（CI で落とす対象。仕様書のテスト 6） */
export function unexpectedMissing(result, allowlist = MISSING_ALLOWLIST) {
  return result.missing.filter((e) => !allowlist.includes(e.slug));
}

/**
 * リポジトリの registry と仕様書を読み、`classify()` に渡せる形にする。
 * `readFile` は差し替えられる（テスト用）。仕様書が読めなければ `absent` 扱い。
 */
export function loadDeadlineEntries(readFile = readRepoFile) {
  return parseToolSpecs(readFile('tools/lib/registry.ts')).map((e) => {
    if (e.stage === 'public' || !e.spec) return { ...e, deadline: { kind: 'absent' } };
    let md;
    try {
      md = readFile(e.spec);
    } catch {
      return { ...e, spec: null, deadline: { kind: 'absent' } };
    }
    return { ...e, deadline: parseDeadline(md) };
  });
}

/** 週次の出力（Markdown。Job Summary にもそのまま書ける） */
export function formatReport(result, today) {
  const lines = [`## 公開の期日（tools・${today} 時点）`, ''];
  lines.push(
    `期日切れ ${result.overdue.length} 本・14日以内 ${result.soon.length} 本・それより先／期日なし ${result.ok.length} 本・` +
      `期日の行が無い ${result.missing.length} 本・書式違い ${result.invalid.length} 本`,
  );
  lines.push('');
  const table = (title, rows, daysLabel) => {
    if (rows.length === 0) return;
    lines.push(`### ${title}`, '', `| slug | stage | 期日 | ${daysLabel} | 仕様書 |`, '|---|---|---|---|---|');
    for (const r of rows) lines.push(`| \`${r.slug}\` | ${r.stage} | ${r.date} | ${r.days}日 | ${r.spec} |`);
    lines.push('');
  };
  table('期日を過ぎた公開待ち', result.overdue, '遅れ');
  table('14日以内に期日が来る公開待ち', result.soon, 'あと');
  if (result.invalid.length > 0) {
    lines.push('### `**公開の期日**` の書式違い（`YYYY-MM-DD` か `なし`）', '');
    for (const r of result.invalid) lines.push(`- \`${r.slug}\`（${r.spec}）`);
    lines.push('');
  }
  if (result.missing.length > 0) {
    lines.push(`期日の行が無い：${result.missing.map((r) => `\`${r.slug}\``).join('・')}`, '');
  }
  lines.push('仕様: docs/features/tools-kokai-kijitsu-kire.md の B');
  return lines.join('\n');
}

/** `overdue` があれば GitHub Actions の warning を 1 行（無ければ null） */
export function warningLine(result) {
  if (result.overdue.length === 0) return null;
  const list = result.overdue.map((r) => `${r.slug}（${r.date}・${r.days}日遅れ）`).join('、');
  return `::warning::公開の期日を過ぎた tools が ${result.overdue.length} 本あります: ${list}。docs/features/tools-kokai-kijitsu-kire.md を参照`;
}
