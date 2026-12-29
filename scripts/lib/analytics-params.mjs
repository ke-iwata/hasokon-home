// GA4 に送っているイベントパラメータのキーを、ソースの字面から拾う。
//
// 仕様: docs/features/ga4-custom-definitions.md の C
//
// TypeScript を import できないので、`lib/registry.mjs` と同じく字面で読む。
// **`trackEvent(` の呼び出しのオブジェクトリテラルだけを見ると取りこぼす**
// （`web_vitals`・`related_click` はスプレッドで渡しており、キーは `*Params()` の戻り値にしか無い。
// tools の `trackToolUse` の `extra` のキーは呼び出し元にしか無い）。そこで次を拾う。
//
// 1. analytics のファイル（`{tools,games,learn}/lib/analytics.ts`・`home/analytics.js`）の
//    - `trackEvent(名前, {…})`・`gtag(…)('event', 名前, {…})` の第 2・第 3 引数のキー。
//      スプレッド `...fooParams(x)` は同じファイルの `fooParams` の戻り値のキーに展開する
//    - 名前が `Params` で終わる関数の `return {…}` のキー
//    - 名前が `Params` で終わるインターフェースのプロパティ名
// 2. アプリのソースの `trackToolUse(tool, action, {…})` の第 3 引数のキー
//    （`trackEvent(` もあれば同じく拾う）
//
// 解決できないスプレッド（別ファイルの関数など）は `unresolved` に返し、テストで落とす。
// 黙って読み飛ばすと、それがそのまま登録漏れになる。

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * コメントを空白に置き換える（文字列の中身は残す。位置は変えない）。
 * `// 例: trackEvent('x', { y })` のような説明文を拾わないため。
 */
export function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const stop = skipString(src, i);
      out += src.slice(i, stop);
      i = stop;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** 文字列リテラルの終わりの次の位置。テンプレートの `${…}` の中の入れ子も読み飛ばす */
function skipString(src, start) {
  const quote = src[start];
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (quote === '`' && ch === '$' && src[i + 1] === '{') {
      i = matchBracket(src, i + 1) + 1;
      continue;
    }
    i += 1;
  }
  return i;
}

const OPEN = { '(': ')', '{': '}', '[': ']' };

/** `src[start]` の括弧に対応する閉じ括弧の位置。文字列は読み飛ばす */
export function matchBracket(src, start) {
  const stack = [OPEN[src[start]]];
  let i = start + 1;
  while (i < src.length && stack.length > 0) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipString(src, i);
      continue;
    }
    if (OPEN[ch]) stack.push(OPEN[ch]);
    else if (ch === stack[stack.length - 1]) stack.pop();
    i += 1;
  }
  return i - 1;
}

/** `src[open]` が `(` のとき、トップレベルのカンマで区切った引数（前後の空白は除く） */
export function splitArgs(src, open) {
  const close = matchBracket(src, open);
  const args = [];
  let depth = 0;
  let start = open + 1;
  let i = open + 1;
  while (i < close) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipString(src, i);
      continue;
    }
    if (OPEN[ch]) depth += 1;
    else if (ch === ')' || ch === '}' || ch === ']') depth -= 1;
    else if (ch === ',' && depth === 0) {
      args.push(src.slice(start, i).trim());
      start = i + 1;
    }
    i += 1;
  }
  const last = src.slice(start, close).trim();
  if (last !== '') args.push(last);
  return args;
}

/**
 * `{ … }` の文字列から、トップレベルのキーとスプレッドを拾う。
 * `{ a: 1, 'b': 2, c, ...d, ...e(x) }` → keys: a, b, c / spreads: d, e(x)
 */
export function objectLiteralKeys(text) {
  const body = text.trim();
  if (!body.startsWith('{')) return { keys: [], spreads: [] };
  const inner = splitArgs(`(${body.slice(1, matchBracket(body, 0))})`, 0);
  const keys = [];
  const spreads = [];
  for (const entry of inner) {
    if (entry.startsWith('...')) {
      spreads.push(entry.slice(3).trim());
      continue;
    }
    const m = /^(?:(['"])([^'"]+)\1|([A-Za-z_$][\w$]*))\s*(?::|$|\()/.exec(entry);
    if (m) keys.push(m[2] ?? m[3]);
  }
  return { keys, spreads };
}

/** 名前が `Params` で終わる関数の `return {…}` のキー（関数名 → キー） */
export function paramsFunctionKeys(src) {
  const result = new Map();
  const re = /function\s+([A-Za-z_$][\w$]*Params)\s*\(/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const name = m[1];
    const argsClose = matchBracket(src, m.index + m[0].length - 1);
    const bodyOpen = src.indexOf('{', argsClose);
    // 戻り値の型注釈（`): Foo {`）を読み飛ばし、最初の `{` を本体とする
    if (bodyOpen === -1) continue;
    const bodyClose = matchBracket(src, bodyOpen);
    const body = src.slice(bodyOpen + 1, bodyClose);
    const keys = new Set();
    const retRe = /\breturn\s*\{/g;
    let r;
    while ((r = retRe.exec(body)) !== null) {
      const open = r.index + r[0].length - 1;
      for (const key of objectLiteralKeys(body.slice(open, matchBracket(body, open) + 1)).keys) keys.add(key);
    }
    result.set(name, [...keys]);
  }
  return result;
}

/** 名前が `Params` で終わるインターフェースのプロパティ名（インターフェース名 → キー） */
export function paramsInterfaceKeys(src) {
  const result = new Map();
  const re = /interface\s+([A-Za-z_$][\w$]*Params)\b[^{]*\{/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const open = m.index + m[0].length - 1;
    const body = src.slice(open + 1, matchBracket(src, open));
    const keys = [];
    let depth = 0;
    for (const line of body.split('\n')) {
      if (depth === 0) {
        const p = /^\s*(?:readonly\s+)?(?:(['"])([^'"]+)\1|([A-Za-z_$][\w$]*))\??\s*:/.exec(line);
        if (p) keys.push(p[2] ?? p[3]);
      }
      for (const ch of line) {
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
      }
    }
    result.set(m[1], keys);
  }
  return result;
}

/**
 * 送信の呼び出しから、パラメータのオブジェクトリテラル（の文字列）を拾う。
 * - `trackEvent(名前, {…})` → 第 2 引数
 * - `…('event', 名前, {…})`（gtag の呼び方はどれでも）→ 第 3 引数
 * - `trackToolUse(tool, action, {…})` → 第 3 引数
 * 関数の定義（`function trackEvent(`）は呼び出しではないので除く。
 */
export function sentParamLiterals(src) {
  const literals = [];
  const calls = [
    { re: /(?<!function\s)\btrackEvent\s*\(/g, index: 1 },
    { re: /(?<!function\s)\btrackToolUse\s*\(/g, index: 2 },
    { re: /\(\s*(?=(['"])event\1\s*,)/g, index: 2 },
  ];
  for (const { re, index } of calls) {
    let m;
    while ((m = re.exec(src)) !== null) {
      const open = src.indexOf('(', m.index);
      const arg = splitArgs(src, open)[index];
      if (arg && arg.startsWith('{')) literals.push(arg);
    }
  }
  return literals;
}

/**
 * 1 ファイルぶんの送信パラメータのキー。
 *
 * @param {string} rawSrc ソース
 * @param {{ definitions?: boolean }} [options] `definitions: true` なら `*Params` の関数・インターフェースも拾う
 *   （analytics のファイル用。アプリのソースでは呼び出しだけを見る）
 * @returns {{ keys: Set<string>, unresolved: string[] }}
 */
export function collectFromSource(rawSrc, options = {}) {
  const src = stripComments(rawSrc);
  const fns = paramsFunctionKeys(src);
  const keys = new Set();
  const unresolved = [];

  if (options.definitions) {
    for (const list of fns.values()) for (const key of list) keys.add(key);
    for (const list of paramsInterfaceKeys(src).values()) for (const key of list) keys.add(key);
  }

  for (const literal of sentParamLiterals(src)) {
    const { keys: own, spreads } = objectLiteralKeys(literal);
    for (const key of own) keys.add(key);
    for (const spread of spreads) {
      const call = /^([A-Za-z_$][\w$]*)\s*\(/.exec(spread);
      if (call && fns.has(call[1])) {
        for (const key of fns.get(call[1])) keys.add(key);
      } else if (spread === 'extra') {
        // tools の trackToolUse の `{ ...extra, tool, action }`。キーは呼び出し元の第 3 引数で拾う
      } else {
        unresolved.push(spread);
      }
    }
  }

  return { keys, unresolved };
}

/** analytics の定義ファイル（リポジトリのルートからの相対パス） */
export const ANALYTICS_FILES = Object.freeze([
  'tools/lib/analytics.ts',
  'games/lib/analytics.ts',
  'learn/lib/analytics.ts',
  'home/analytics.js',
]);

/** `trackToolUse(` の呼び出しを探すディレクトリ */
export const APP_DIRS = Object.freeze(['tools/app', 'games/app', 'learn/app']);

function listSources(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...listSources(path));
    else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) out.push(path);
  }
  return out;
}

/**
 * リポジトリ全体の送信パラメータのキー。キー → 見つかったファイルの一覧。
 *
 * @param {string} root リポジトリのルート
 */
export function collectSentParams(root) {
  /** @type {Map<string, Set<string>>} */
  const keys = new Map();
  const unresolved = [];
  const add = (file, result) => {
    for (const key of result.keys) {
      if (!keys.has(key)) keys.set(key, new Set());
      keys.get(key).add(file);
    }
    for (const spread of result.unresolved) unresolved.push(`${file}: ...${spread}`);
  };
  for (const file of ANALYTICS_FILES) {
    add(file, collectFromSource(readFileSync(join(root, file), 'utf8'), { definitions: true }));
  }
  for (const dir of APP_DIRS) {
    for (const path of listSources(join(root, dir))) {
      const src = readFileSync(path, 'utf8');
      if (!/\b(trackToolUse|trackEvent)\s*\(/.test(src)) continue;
      add(relative(root, path).split('\\').join('/'), collectFromSource(src));
    }
  }
  return { keys, unresolved };
}
