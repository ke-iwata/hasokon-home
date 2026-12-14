// 「直したのに本番が古い」を数えるための純粋関数と、git の読み取り。
//
// 仕様: docs/features/honban-release-gap-2026-11-16.md の B
//       docs/features/honban-release-gap-2026-11-30.md の B（仕様書の優先度で「誤りの修正」を見分ける）
//       docs/features/honban-release-gap-2026-12-11.md の B（本番のタグで施行日の検査を回す・public の slug を添える）
//
// 最後の `v*` タグ以降に main に入った `feat:` のコミットを、
// 本番で見えるものに効くかどうかで 4 区分（＋どれにも効かない other）に分ける。
// **git の履歴と registry の字面だけから数える**（ラベル運用はしない。仕様書の C）。
// 依存パッケージは増やさない（scripts/ の約束）。

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** `public-fix` が本番に届かないまま、これを超えたら warning にする（日） */
export const DEFAULT_MAX_DAYS = 3;

/** 件名にこれを含む `feat:` は「公開中ページの誤りの修正」とみなす */
export const FIX_KEYWORDS = Object.freeze(['正確さ', '誤り', 'ずれ', '条文']);

/** 区分。並びは Job Summary に出す順 */
export const CATEGORIES = Object.freeze(['public-fix', 'public-update', 'deps', 'unlisted', 'other']);

export const CATEGORY_LABELS = Object.freeze({
  'public-fix': '本番に届いていない公開中ページの修正（public-fix）',
  'public-update': '公開中ページの更新（public-update）',
  deps: '依存の更新（deps）',
  unlisted: '公開前のもの（unlisted）',
  other: '本番のページに効かないもの（other）',
});

export const SHALLOW_WARNING =
  '::warning::履歴が shallow のため、リリースの遅れを数えられません（checkout の fetch-depth を確認）';

const PACKAGE_FILES = new Set(['package.json', 'package-lock.json']);

/**
 * registry の読み取り結果から、アプリごとの slug → stage の表を作る。
 *
 * @param {{kind: string, slug: string, stage: string}[]} entries
 *   `loadRegistries()` と `loadChapters()` の結果を並べたもの
 */
export function buildStageIndex(entries) {
  /** @type {Record<string, Map<string, string>>} */
  const slugs = {};
  /** @type {Record<string, boolean>} */
  const hasPublic = {};
  for (const e of entries) {
    slugs[e.kind] ??= new Map();
    slugs[e.kind].set(e.slug, e.stage);
    if (e.stage === 'public') hasPublic[e.kind] = true;
  }
  return { slugs, hasPublic };
}

/**
 * 新しいツール・ゲームを足すたびに 1〜2 行ずつ増えるだけの「台帳」のファイル。
 *
 * 公開前のものを足す PR はほぼ必ずここを触るので、`lib/` を一律に安全側へ倒すと
 * 公開前の追加がすべて `public-update` に化ける（表が読めなくなる）。
 * そのため**このファイルだけでは区分を決めない**：同じコミットが slug のファイルを
 * 触っていればそちらに従い、台帳だけを触ったとき（`stage` を上げた など）は公開中扱い。
 */
export const LEDGER_FILES = Object.freeze([
  'tools/lib/registry.ts',
  'games/lib/registry.ts',
  'learn/lib/curriculum.ts',
  'tools/app/ToolIcon.tsx',
  'games/app/GameIcon.tsx',
  'tools/app/globals.css',
  'games/app/globals.css',
]);

/** `lib/` のファイル名（拡張子を除く）・ディレクトリ名に一致する slug。いちばん長いもの */
function slugOfLibName(name, slugs) {
  let best;
  for (const slug of slugs.keys()) {
    if ((name === slug || name.startsWith(`${slug}-`)) && (!best || slug.length > best.length)) {
      best = slug;
    }
  }
  return best;
}

/**
 * 1 ファイルの変更が、本番で見えるものにどう効くか。
 *
 * @returns {'public' | 'unlisted' | 'deps' | 'ledger' | 'none'}
 */
export function fileEffect(path, index, { added = false } = {}) {
  if (path.startsWith('home/')) return 'public';
  if (LEDGER_FILES.includes(path)) return 'ledger';

  const parts = path.split('/');
  const [app, dir, seg] = parts;
  if (!['tools', 'games', 'learn'].includes(app)) return 'none';
  if (parts.length === 2 && PACKAGE_FILES.has(dir)) return 'deps';

  // ビルドに入らないもの（テスト・docs・各アプリのスクリプト・README など）
  if (!['app', 'lib', 'public'].includes(dir) || !seg) return 'none';

  const shared = () => (index.hasPublic[app] ? 'public' : 'unlisted');
  const byStage = (stage) => (stage === 'public' ? 'public' : 'unlisted');
  // learn の章は `app/<slug>/` ではなく curriculum のデータで持っているので、
  // learn の app / lib / public はまとめて「learn の本文」として扱う
  if (app === 'learn') return shared();

  const slugs = index.slugs[app] ?? new Map();
  if (dir === 'app' && slugs.has(seg)) return byStage(slugs.get(seg));
  if (dir === 'lib') {
    // `lib/yukyu-fuyo.ts`・`lib/chess-puzzles.ts`・`lib/nonogram/` のように
    // 名前が slug で始まるものは、その slug の段階に従う（名前の字面だけ。import はたどらない）
    const name = seg.replace(/\.[^.]+$/, '');
    const slug = slugOfLibName(name, slugs);
    if (slug) return byStage(slugs.get(slug));
  }
  // `app/layout.tsx`・`app/_cards/`・`lib/rounding.ts` など、slug に結びつかない共通のもの。
  // import はたどらない（仕様書 B-1）。安全側で公開中扱いにする。
  // ただし**そのコミットで新しく足したファイル**は、まだ誰も import していないので
  // 公開中のページを変えられない（変えるなら公開中のファイルも同じコミットで触る）。台帳と同じ扱い
  if (added) return 'ledger';
  return shared();
}

/**
 * そのコミットが触った **`public` の**ツール・ゲームの slug（重複なし・出てきた順）。
 * `app/<slug>/` と、名前が slug で始まる `lib/` のファイル（`fileEffect` と同じ字面の判定）だけを見る。
 * 共通のファイル・台帳・learn の本文は slug に結びつかないので数えない。
 *
 * 件名が「公開前のものの追加」でも、中で公開中のページを直している（相乗り）のを見えるようにする。
 * 仕様: docs/features/honban-release-gap-2026-12-11.md の B-5
 */
export function publicSlugsOf(files, index) {
  const found = [];
  for (const path of files) {
    const [app, dir, seg] = path.split('/');
    if (!['tools', 'games'].includes(app) || !seg) continue;
    const slugs = index.slugs[app] ?? new Map();
    let slug;
    if (dir === 'app' && slugs.has(seg)) slug = seg;
    else if (dir === 'lib') slug = slugOfLibName(seg.replace(/\.[^.]+$/, ''), slugs);
    if (slug && slugs.get(slug) === 'public' && !found.includes(slug)) found.push(slug);
  }
  return found;
}

/** 件名が「誤りの修正」を名乗っているか */
export function isFixSubject(subject) {
  return FIX_KEYWORDS.some((k) => subject.includes(k));
}

/**
 * コミット本文の行頭の `仕様: docs/features/<name>.md` から、最初の 1 本の仕様書のパスを取る。
 * 無ければ null。行の途中の `仕様:`・全角コロン（`仕様：`）は拾わない。
 * `（#565）` のように後ろに注記が続いても、`.md` までを取る。
 *
 * 仕様: docs/features/honban-release-gap-2026-11-30.md の B-1
 */
export function specPathOf(body) {
  if (!body) return null;
  const m = body.match(/^仕様:[ \t]*(docs\/features\/[^\s（(、。]+?\.md)/mu);
  return m ? m[1] : null;
}

/**
 * 仕様書の本文から、最初の `**優先度：` 行の太字の中（`**優先度：` の直後から次の `**` まで）を取る。
 * 無ければ null。
 */
export function specPriorityOf(markdown) {
  if (!markdown) return null;
  const m = markdown.match(/\*\*優先度：([^\n]*?)\*\*/u);
  return m ? m[1].trim() : null;
}

/**
 * 仕様書の優先度（太字の中）が「公開中ページの誤りの修正」を示しているか。
 *
 * - 先頭が `高` か `最優先`
 * - かつ、語幹 `誤`（誤り・誤った・誤答）か `正確`（正確さ・正確な）を含む
 * - `A は高、B は中` のように区分ごとに分けた行（`は高`・`は中`・`は低` のうち 2 つ以上）は判定しない
 *
 * 仕様: docs/features/honban-release-gap-2026-11-30.md の B-2
 */
export function isFixPriority(priority) {
  if (!priority) return false;
  const p = priority.trim();
  const perSection = ['は高', 'は中', 'は低'].filter((k) => p.includes(k)).length;
  if (perSection >= 2) return false;
  if (!(p.startsWith('高') || p.startsWith('最優先'))) return false;
  return p.includes('誤') || p.includes('正確');
}

/**
 * 「誤りの修正」とみなす根拠。件名と仕様書の優先度の OR（仕様書の判定は足すだけ）。
 *
 * @returns {'件名' | '仕様書の優先度' | null}
 */
export function fixReason(subject, specPriority = null) {
  if (isFixSubject(subject)) return '件名';
  if (isFixPriority(specPriority)) return '仕様書の優先度';
  return null;
}

/**
 * コミット 1 本の区分を決める。
 *
 * - 公開中のものに 1 ファイルでも効けば `public-*`（`wip` と両方触っていても安全側で public）
 * - そうでなく、公開前のものだけに効けば `unlisted`（台帳のファイルはそちらに従う）
 * - 台帳のファイルだけなら `public-*`
 * - package.json / package-lock.json だけなら `deps`
 * - どれにも効かない（scripts/・docs/・テストだけ など）なら `other`
 *
 * `public-fix` と `public-update` の分け方は `fixReason`（件名か、仕様書の優先度か）。
 *
 * @param {{subject: string, files: string[], added?: string[], specPriority?: string | null}} commit
 *   `added` はそのコミットで新しく足したファイル（`git show --name-status` の `A`）。
 *   `specPriority` はコミットした時点の仕様書の `**優先度：` 行の太字の中（無ければ null）
 */
export function classifyCommit({ subject, files, added = [], specPriority = null }, index) {
  const addedSet = new Set(added);
  const effects = new Set(files.map((f) => fileEffect(f, index, { added: addedSet.has(f) })));
  const pub = () => (fixReason(subject, specPriority) ? 'public-fix' : 'public-update');
  if (effects.has('public')) return pub();
  if (effects.has('unlisted')) return 'unlisted';
  // 台帳だけを触った（`stage` を上げた・アイコンを描き直した など）。安全側で公開中扱い
  if (effects.has('ledger')) return pub();
  if (effects.has('deps')) return 'deps';
  return 'other';
}

/** squash の件名末尾の `(#NNN)` から PR 番号を取る。無ければ null */
export function prNumberOf(subject) {
  const m = subject.match(/\(#(\d+)\)\s*$/);
  return m ? Number(m[1]) : null;
}

/** 表に出す識別子。PR 番号があれば `#NNN`、無ければ短い SHA */
export function refLabel({ subject, sha }) {
  const pr = prNumberOf(subject);
  return pr === null ? sha.slice(0, 7) : `#${pr}`;
}

/** 日時を JST の暦日（YYYY-MM-DD）にする */
export function jstDate(iso) {
  const ms = new Date(iso).getTime() + 9 * 60 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** JST の暦日で数えた日数（`2026-11-05` に入って `2026-11-08` に数えたら 3） */
export function jstDaysBetween(fromIso, toIso) {
  const day = (iso) => Date.parse(`${jstDate(iso)}T00:00:00Z`);
  return Math.round((day(toIso) - day(fromIso)) / 86_400_000);
}

/** 表に出す件名。`feat:` と末尾の `(#NNN)` は ref と重なるので外す */
export function displaySubject(subject) {
  return subject.replace(/^feat:\s*/, '').replace(/\s*\(#\d+\)\s*$/, '');
}

/** `feat:` で始まるか（PR タイトルの約束。CLAUDE.md） */
export function isFeat(subject) {
  return /^feat:/.test(subject);
}

/**
 * 集計する。
 *
 * @param {object} input
 * @param {{name: string, date: string} | null} input.tag 最新の `v*` タグ。無ければ null
 * @param {{sha: string, date: string, subject: string, files: string[]}[]} input.commits
 *   タグ以降のコミット（新しい順でも古い順でもよい）
 * @param {ReturnType<typeof buildStageIndex>} input.index
 * @param {string} input.now 数えた日時（ISO）
 * @param {number} [input.maxDays]
 */
export function summarize({ tag, commits, index, now, maxDays = DEFAULT_MAX_DAYS }) {
  const feats = commits
    .filter((c) => isFeat(c.subject))
    .map((c) => ({
      ...c,
      ref: refLabel(c),
      day: jstDate(c.date),
      category: classifyCommit(c, index),
      fixReason: fixReason(c.subject, c.specPriority ?? null),
      publicSlugs: publicSlugsOf(c.files ?? [], index),
      ageDays: jstDaysBetween(c.date, now),
    }))
    // 古い順に並べる（いちばん長く止まっているものが上）
    .sort((a, b) => a.date.localeCompare(b.date));

  /** @type {Record<string, typeof feats>} */
  const groups = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
  for (const f of feats) groups[f.category].push(f);

  const fixes = groups['public-fix'];
  const oldestFixDays = fixes.length ? Math.max(...fixes.map((f) => f.ageDays)) : null;
  const overdue = fixes.filter((f) => f.ageDays > maxDays);

  return {
    tag: tag ? { ...tag, day: jstDate(tag.date), ageDays: jstDaysBetween(tag.date, now) } : null,
    featCount: feats.length,
    groups,
    oldestFixDays,
    maxDays,
    overdue,
    warn: overdue.length > 0,
  };
}

/** 本文（コンソールと Job Summary の両方に出す） */
export function formatReport(summary) {
  const lines = [];
  if (summary.tag) {
    lines.push(
      `本番の最終リリース: ${summary.tag.name}（${summary.tag.day}、${summary.tag.ageDays} 日前）`,
    );
  } else {
    lines.push('本番の最終リリース: なし（リリース前。v* タグが 1 本もありません）');
  }
  lines.push(`main との差: feat ${summary.featCount} 本`);
  lines.push('');

  // 一覧を出すのは public-*。deps / unlisted / other は本数だけ
  const listed = new Set(['public-fix', 'public-update']);
  for (const cat of CATEGORIES) {
    const items = summary.groups[cat];
    if (cat === 'other' && items.length === 0) continue;
    let head = `${CATEGORY_LABELS[cat]}: ${items.length} 本`;
    if (cat === 'public-fix' && summary.oldestFixDays !== null) {
      head += ` ← 最長 ${summary.oldestFixDays} 日`;
    }
    if (cat === 'unlisted') head += '（本番に出しても一覧には出ない）';
    lines.push(head);
    if (listed.has(cat)) {
      for (const f of items) {
        // public-fix には根拠（件名か仕様書の優先度か）を添える（2026-11-30 仕様書の B-5）
        const why = cat === 'public-fix' && f.fixReason ? `（根拠: ${f.fixReason}）` : '';
        // public-fix には触った公開中の slug も添える（相乗りした修正を見えるように。2026-12-11 仕様書の B-5）
        const slugs = cat === 'public-fix' && f.publicSlugs?.length ? ` → 公開中: ${f.publicSlugs.join('・')}` : '';
        lines.push(`  ${f.ref} ${f.day}  ${displaySubject(f.subject)}${why}${slugs}`);
      }
    }
  }
  return lines.join('\n');
}

/** warning の 1 行。出さないときは null */
export function warningLine(summary) {
  if (!summary.warn) return null;
  const refs = summary.overdue.map((f) => f.ref).join('・');
  return `::warning::公開中ページの修正 ${summary.overdue.length} 本（${refs}）が ${summary.maxDays} 日を超えて本番に届いていません（最長 ${summary.oldestFixDays} 日）。テスト環境で確かめてリリースを検討してください。docs/features/honban-release-gap-2026-11-16.md`;
}

/** 実際に git を叩く。テストでは差し替える */
export function runGit(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * git から、最新タグとそれ以降のコミットを読む。
 *
 * @param {(args: string[]) => string} git
 * @param {string} ref 数える先（既定は origin/main）
 * @returns {{shallow: true} | {shallow: false, tag: {name: string, date: string} | null, commits: object[]}}
 */
export function readHistory(git, ref) {
  // **shallow のときは「リリース前」と言わない**（仕様書 B-1 の 0）。
  // タグが取れないのは checkout の fetch-depth のせいで、リリースが無いからではない
  if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') return { shallow: true };

  let tag = null;
  try {
    const name = git(['describe', '--tags', '--abbrev=0', '--match', 'v*', ref]).trim();
    const date = git(['for-each-ref', '--format=%(creatordate:iso-strict)', `refs/tags/${name}`]).trim();
    tag = { name, date };
  } catch {
    // shallow でないのに描けない＝タグが 1 本も無い（リリース前）
  }

  const range = tag ? `${tag.name}..${ref}` : ref;
  const log = git(['log', range, '--format=%H%x09%cI%x09%s']).trim();
  const commits = log
    ? log.split('\n').map((line) => {
        const [sha, date, ...rest] = line.split('\t');
        return { sha, date, subject: rest.join('\t') };
      })
    : [];

  for (const c of commits) {
    c.files = [];
    c.added = [];
    c.specPriority = null;
    if (!isFeat(c.subject)) continue;
    c.specPriority = readSpecPriority(git, c.sha);
    const rows = git(['show', '--name-status', '--no-renames', '--format=', c.sha])
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((row) => row.split('\t'));
    for (const [status, path] of rows) {
      c.files.push(path);
      if (status === 'A') c.added.push(path);
    }
  }
  return { shallow: false, tag, commits };
}

/**
 * コミット本文の `仕様:` 行から仕様書を引き、**コミットした時点の**優先度の行を読む。
 * 本文に行が無い・仕様書が読めないときは null（件名の判定だけになる）。
 *
 * 仕様: docs/features/honban-release-gap-2026-11-30.md の B-1・B-4
 */
export function readSpecPriority(git, sha) {
  let body;
  try {
    body = git(['show', '-s', '--format=%B', sha]);
  } catch {
    return null;
  }
  const path = specPathOf(body);
  if (!path) return null;
  try {
    return specPriorityOf(git(['show', `${sha}:${path}`]));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 本番のタグで施行日の検査（tools/tests/post-effective-copy.test.ts）を回す
//
// 仕様: docs/features/honban-release-gap-2026-12-11.md の B-1〜B-4
//
// 件名・仕様書の優先度は「どのコミットか」しか見えない。こちらは**本番のソースそのもの**で、
// 施行日を過ぎたのに「これから」の文面が残っているページを数える（相乗り・件名の書き方に左右されない）。
// ---------------------------------------------------------------------------

/** 見張りが先回りする日数（今日と、今日＋この日数の 2 回回す） */
export const EFFECTIVE_LOOKAHEAD_DAYS = 7;

export const EFFECTIVE_TEST_FILE = 'tests/post-effective-copy.test.ts';

/** `YYYY-MM-DD` に日数を足す（暦日。タイムゾーンに依らない） */
export function addDaysYmd(ymd, days) {
  const t = Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * 検査の「今日」を外から渡せるようにする。
 *
 * 環境変数 `POST_EFFECTIVE_TODAY` を読む検査（2026-12-14 以降の main）はそのまま。
 * それより前のタグの検査は読まないので、`const today = todayYmd();` の 1 行だけを
 * 環境変数を読む形に差し替える（**worktree の中だけ**。リポジトリは変えない）。
 * どちらにも当てはまらなければ null（＝数えられない）。
 */
export function patchTodayOverride(source) {
  if (source.includes('POST_EFFECTIVE_TODAY')) return source;
  const line = 'const today = todayYmd();';
  if (!source.includes(line)) return null;
  return source.replace(line, 'const today = process.env.POST_EFFECTIVE_TODAY || todayYmd();');
}

/**
 * vitest の JSON レポート（`--reporter=json`）から、落ちた施行日の項目を取り出す。
 * 項目の名前は `<slug>（<YYYY-MM-DD> 施行）`。
 *
 * @returns {{total: number, failed: {slug: string, effectiveOn: string}[], otherFailures: string[]}}
 */
export function parseEffectiveFailures(report) {
  const failed = [];
  const otherFailures = [];
  let total = 0;
  for (const file of report?.testResults ?? []) {
    // ファイル自体が読めなかった（import の失敗など）
    if (file.status === 'failed' && (file.assertionResults ?? []).length === 0) {
      otherFailures.push(file.message || file.name || '（読めないテストファイル）');
    }
    for (const a of file.assertionResults ?? []) {
      total += 1;
      if (a.status !== 'failed') continue;
      const m = String(a.title).match(/^(.+)（(\d{4}-\d{2}-\d{2}) 施行）$/u);
      if (m) failed.push({ slug: m[1], effectiveOn: m[2] });
      else otherFailures.push(String(a.title));
    }
  }
  return { total, failed, otherFailures };
}

/**
 * 今日と、今日＋N 日の結果を並べる。7 日以内の欄には今日すでに落ちているものを重ねて出さない。
 *
 * @param {{tag: string, today: string, lookahead?: number,
 *          todayFailed: {slug: string, effectiveOn: string}[],
 *          soonFailed: {slug: string, effectiveOn: string}[]}} input
 */
export function summarizeEffective({ tag, today, lookahead = EFFECTIVE_LOOKAHEAD_DAYS, todayFailed, soonFailed }) {
  const now = new Set(todayFailed.map((f) => f.slug));
  const soon = soonFailed.filter((f) => !now.has(f.slug));
  return { tag, today, lookahead, todayFailed, soon, warn: todayFailed.length > 0 };
}

/** 出力の節（本文）。数えられなかったときは理由を 1 行で */
export function formatEffectiveSection(result) {
  if (!result) return null;
  if (result.error) {
    return `本番で施行日を過ぎた文面: 数えられませんでした（${result.error}）`;
  }
  const lines = [`本番で施行日を過ぎた文面（post-effective-copy をタグ ${result.tag} で実行）:`];
  const fmt = (items) => items.map((f) => `${f.slug}（${f.effectiveOn} 施行）`).join('・');
  lines.push(`  今日       ${result.todayFailed.length ? fmt(result.todayFailed) : 'なし'}`);
  lines.push(`  ${result.lookahead}日以内    ${result.soon.length ? fmt(result.soon) : 'なし'}`);
  return lines.join('\n');
}

/** 今日の時点で 1 件でも落ちたら warning（public-fix の日数とは別の条件。日数を待たない） */
export function effectiveWarningLine(result) {
  if (!result || result.error || !result.warn) return null;
  const slugs = result.todayFailed.map((f) => f.slug).join('・');
  return `::warning::本番（${result.tag}）で施行日を過ぎた「これから」の文面が残っています：${slugs}。main で直っていればリリースを、直っていなければ文面の PR を。docs/features/honban-release-gap-2026-12-11.md`;
}

/** 実際にコマンドを叩く。失敗（終了コード 0 以外）でも投げずに返す */
function runCommand(cmd, args, options) {
  try {
    execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
    return 0;
  } catch (error) {
    if (typeof error.status === 'number') return error.status;
    throw error;
  }
}

/**
 * タグのソースを worktree に取り出し、`tools/` で施行日の検査を「今日」と「今日＋N 日」の 2 回回す。
 * 依存は main の `tools/node_modules` を使う（シンボリックリンク）。`gen-link-data.mjs` を先に回す
 * （回さないと `generated/*.json` が無くて 0 件で通ってしまう）。
 *
 * 失敗しても投げない：`{error}` を返し、他の節（public-fix ほか）はいつもどおり出す。
 *
 * @param {object} input
 * @param {string} input.tag 本番の最終リリースのタグ
 * @param {string} input.today JST の今日（YYYY-MM-DD）
 * @param {object} [deps] テストで差し替える
 */
export function runEffectiveAtTag({ tag, today, lookahead = EFFECTIVE_LOOKAHEAD_DAYS }, deps = {}) {
  const {
    repoRoot = process.cwd(),
    git = runGit,
    exec = runCommand,
    fs = { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync },
  } = deps;

  const nodeModules = join(repoRoot, 'tools', 'node_modules');
  if (!fs.existsSync(join(nodeModules, '.bin', 'vitest'))) {
    return { error: 'tools/node_modules がありません（tools で npm ci を先に）' };
  }

  const tmp = fs.mkdtempSync(join(tmpdir(), 'release-gap-'));
  const wt = join(tmp, 'wt');
  let added = false;
  try {
    git(['worktree', 'add', '--detach', wt, tag]);
    added = true;
    const testPath = join(wt, 'tools', EFFECTIVE_TEST_FILE);
    if (!fs.existsSync(testPath)) return { error: `タグ ${tag} に ${EFFECTIVE_TEST_FILE} がありません` };
    const patched = patchTodayOverride(fs.readFileSync(testPath, 'utf8'));
    if (patched === null) return { error: `タグ ${tag} の検査に「今日」を渡せません` };
    fs.writeFileSync(testPath, patched);
    fs.symlinkSync(nodeModules, join(wt, 'tools', 'node_modules'), 'dir');
    if (exec('node', ['scripts/gen-link-data.mjs', 'tools'], { cwd: wt }) !== 0) {
      return { error: 'gen-link-data.mjs が失敗しました' };
    }

    const runAt = (day, name) => {
      const out = join(tmp, `${name}.json`);
      exec(join('node_modules', '.bin', 'vitest'), ['run', EFFECTIVE_TEST_FILE, '--reporter=json', `--outputFile=${out}`], {
        cwd: join(wt, 'tools'),
        env: { ...process.env, POST_EFFECTIVE_TODAY: day },
      });
      if (!fs.existsSync(out)) throw new Error('vitest の結果が出ませんでした');
      const parsed = parseEffectiveFailures(JSON.parse(fs.readFileSync(out, 'utf8')));
      if (parsed.total === 0) throw new Error('検査が 0 件でした');
      if (parsed.otherFailures.length) throw new Error(`施行日以外の検査が落ちました: ${parsed.otherFailures[0]}`);
      return parsed.failed;
    };
    const todayFailed = runAt(today, 'today');
    const soonFailed = runAt(addDaysYmd(today, lookahead), 'soon');
    return summarizeEffective({ tag, today, lookahead, todayFailed, soonFailed });
  } catch (error) {
    return { error: error.message.split('\n')[0] };
  } finally {
    if (added) {
      try {
        git(['worktree', 'remove', '--force', wt]);
      } catch {
        // 消せなくても数えた結果は返す（tmp は下で消す）
      }
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    if (added) {
      try {
        git(['worktree', 'prune']);
      } catch {
        // 同上
      }
    }
  }
}
