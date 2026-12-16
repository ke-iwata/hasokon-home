/**
 * PDF 結合・分割・並べ替えの純関数（ページ指定の解釈・上限サイズでの切り分け・出力ファイル名）。
 *
 * - PDF のライブラリにも DOM にも `fetch` にも依存しない（`tests/pdf-pages.test.ts` が字面で見張る）。
 *   PDF そのものを読み書きする部分は `lib/pdf-ops.ts` にあり、画面から動的 import される
 * - ページ番号は画面に出すとおり **1 始まり**、配列の添字は 0 始まり。関数ごとに書いてある
 *
 * 仕様: docs/features/pdf-ketsugo-bunkatsu.md
 */

// ───────────────────────────────────────────────────────────────
// 【データ更新箇所】e-Tax のイメージデータ（PDF）の上限
//
// 出典：国税庁 e-Tax「添付書類のイメージデータによる提出について」
//   https://www.e-tax.nta.go.jp/imagedata/imagedata1.htm （2026-12-16 取得）
//   「１送信当たりのデータ容量はPDFファイル合計で最大14.0MB、ファイル数は最大136ファイルです。」
//   「２つの提出方法を併用することで、最大11回の送信が可能となり、154.0MB、1,496ファイルまで送信可能です。」
//
// 「14.0MB」が 1,000,000 バイト単位か 1,048,576 バイト単位かは、上のページに書かれていない。
// 仕様書の約束どおり**小さいほう（14 × 1,000,000 = 14,000,000 バイト）**に寄せる
// （大きいほうで切ると、e-Tax 側が 10進で数えていた場合に送れないファイルを作ってしまう）。
// 判断は tools/docs/DECISIONS.md の 2026-12-16 の項にも残した。
// ───────────────────────────────────────────────────────────────

/**
 * e-Tax の**1回の送信**で添付できる PDF の**合計**（バイト）。14.0MB を 10進で数えた小さいほう。
 * 1ファイルの上限ではない。分けたファイルは、合計がこれ以下の組ごとに別々の送信で出す（`planEtaxSends`）
 */
export const ETAX_LIMIT_BYTES = 14_000_000;

/** e-Tax の1回の送信で添付できるファイル数 */
export const ETAX_MAX_FILES = 136;

/** 1つの申告等に対して送信できる回数（2つの提出方法の併用で 10＋1 回） */
export const ETAX_MAX_SENDS = 11;

/** 1つの申告等で送れる合計（154.0MB ＝ 14.0MB × 11 回） */
export const ETAX_MAX_TOTAL_BYTES = ETAX_LIMIT_BYTES * ETAX_MAX_SENDS;

/**
 * 読み込める合計サイズとページ数の上限（端末が固まらないための止め札。仕様「脆弱性の観点」）。
 * 2026-12-16 に開発環境の headless Chromium で 200MB・2,000 ページ相当の結合を試し、
 * 固まらずに終わることを確かめた目安。スマホはメモリ次第で、これより手前で落ちることがある
 */
export const MAX_TOTAL_BYTES = 200 * 1_000_000;
export const MAX_TOTAL_PAGES = 2_000;

/**
 * 分けたファイル1つあたりに、ページの中身とは別に掛かるおおよそのバイト数
 * （ヘッダ・カタログ・ページツリー・相互参照表）。見積もりに足す
 */
export const PER_FILE_OVERHEAD_BYTES = 2_000;

// ───────────────────────────────────────────────────────────────
// ページ指定（`1-3, 5, 8-`）
// ───────────────────────────────────────────────────────────────

export interface PageSpecIssue {
  /** 入力の中の、問題のあった1区切り（全角などは正規化する前の字面） */
  token: string;
  reason: string;
}

export interface PageSpecResult {
  /** 指定されたページ（1 始まり）。書かれた順に並べ、2回目以降の重複は落とす */
  pages: number[];
  /** 読めなかった区切り・範囲外の区切り。理由つき */
  issues: PageSpecIssue[];
}

/** 全角数字・全角ハイフン・波ダッシュ・全角カンマ・読点などを半角にそろえる */
export function normalizePageSpec(input: string): string {
  return input
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[‐‑‒–—―ー－−〜～~]/g, '-')
    .replace(/[，、､;；]/g, ',')
    .replace(/[　\s]+/g, ' ');
}

/**
 * ページ指定を解釈する。
 *
 * - `1-3, 5, 8-`：1〜3・5・8〜最後。`-3` は 1〜3。`3-1` のような逆順は 3,2,1 の順に並べる
 * - 全角数字・`〜`・`ー`・全角カンマ・読点・空白も受け付ける
 * - 範囲外（総ページ 10 で `12`）は issues に理由つきで返す。範囲の一部だけはみ出すとき（`8-12`）は、
 *   範囲内のページ（8〜10）を採り、はみ出したことも issues に書く
 *
 * @param input 利用者が入力した文字列
 * @param total 総ページ数
 */
export function parsePageSpec(input: string, total: number): PageSpecResult {
  const pages: number[] = [];
  const seen = new Set<number>();
  const issues: PageSpecIssue[] = [];
  const push = (n: number) => {
    if (seen.has(n)) return;
    seen.add(n);
    pages.push(n);
  };

  const rawTokens = input.split(/[,，、､;；]/);
  for (const raw of rawTokens) {
    const token = normalizePageSpec(raw).replace(/\s+/g, '');
    if (token === '') continue;
    const original = raw.trim();

    const single = token.match(/^(\d+)$/);
    const range = token.match(/^(\d*)-(\d*)$/);
    if (single) {
      const n = Number(single[1]);
      if (n < 1 || n > total) {
        issues.push({ token: original, reason: `${n} ページはありません（全 ${total} ページ）` });
      } else {
        push(n);
      }
      continue;
    }
    if (range && (range[1] !== '' || range[2] !== '')) {
      const from = range[1] === '' ? 1 : Number(range[1]);
      const to = range[2] === '' ? total : Number(range[2]);
      if (from < 1 || to < 1) {
        issues.push({ token: original, reason: 'ページは 1 から数えます' });
        continue;
      }
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      if (lo > total) {
        issues.push({ token: original, reason: `${lo} ページはありません（全 ${total} ページ）` });
        continue;
      }
      if (hi > total) {
        issues.push({
          token: original,
          reason: `${total} ページまでしかないため、${lo}〜${total} ページだけを使います`,
        });
      }
      const clampedFrom = Math.min(from, total);
      const clampedTo = Math.min(to, total);
      const step = clampedFrom <= clampedTo ? 1 : -1;
      for (let n = clampedFrom; step > 0 ? n <= clampedTo : n >= clampedTo; n += step) push(n);
      continue;
    }
    issues.push({ token: original, reason: '読めない書き方です（例：1-3, 5, 8-）' });
  }

  return { pages, issues };
}

// ───────────────────────────────────────────────────────────────
// 「◯ページごと」の分割
// ───────────────────────────────────────────────────────────────

/**
 * 0 始まりの添字を every ページずつの区切りにする（最後の区切りは余り）。
 * every = 1 で「1ページずつ」
 */
export function chunkEvery(total: number, every: number): number[][] {
  const size = Math.max(1, Math.floor(every));
  const groups: number[][] = [];
  for (let start = 0; start < total; start += size) {
    const group: number[] = [];
    for (let i = start; i < Math.min(total, start + size); i++) group.push(i);
    groups.push(group);
  }
  return groups;
}

// ───────────────────────────────────────────────────────────────
// 上限サイズでの切り分け
// ───────────────────────────────────────────────────────────────

export interface SizeSplitPlan {
  /**
   * 区切り。各要素は 0 始まりのページ添字の列で、ページの順序を保つ。
   * `oversizedPage` があるときは空
   */
  groups: number[][];
  /** 1ページだけで上限を超えるページ（0 始まり）。無ければ null */
  oversizedPage: number | null;
}

function finish(groups: number[][], oversizedPage: number | null): SizeSplitPlan {
  if (oversizedPage !== null) return { groups: [], oversizedPage };
  return { groups, oversizedPage: null };
}

/**
 * ページごとのおおよそのサイズから、ページ順を保ったまま「各 limit 以下」の区切りを作る（貪欲に詰める）。
 *
 * 見積もりは共有リソース（フォント・画像）をページで按分した値なので、**実際に書き出すと
 * 見積もりより大きくなりがち**。書き出した後に `refineSizeSplit` で確かめ直すこと。
 *
 * @param pageSizes ページごとの見積もり（バイト）。並びは出力の順
 * @param limit 1ファイルの上限（バイト）。既定は e-Tax の 14,000,000
 * @param overhead ファイル1つあたりに足す固定分
 */
export function planSizeSplit(
  pageSizes: readonly number[],
  limit: number = ETAX_LIMIT_BYTES,
  overhead: number = PER_FILE_OVERHEAD_BYTES,
): SizeSplitPlan {
  const groups: number[][] = [];
  let current: number[] = [];
  let currentSize = overhead;
  for (let i = 0; i < pageSizes.length; i++) {
    const size = pageSizes[i];
    if (size + overhead > limit) return finish([], i);
    if (current.length > 0 && currentSize + size > limit) {
      groups.push(current);
      current = [];
      currentSize = overhead;
    }
    current.push(i);
    currentSize += size;
  }
  if (current.length > 0) groups.push(current);
  return finish(groups, null);
}

/**
 * 書き出した実サイズで区切りを確かめ直す。
 *
 * 上限を超えた区切りだけを、ページ順を保ったまま**前半と後半の2つ**に分ける
 * （上限以下の区切りはそのまま）。1ページの区切りが超えていたら、それ以上は切れないので
 * `oversizedPage` を返す。すべて上限以下なら、渡した区切りをそのまま返す。
 *
 * 呼ぶ側は「書き出す → 測る → これを呼ぶ」を、区切りが変わらなくなるまで繰り返す。
 *
 * @param groups いまの区切り（0 始まりのページ添字）
 * @param actualSizes 区切りごとに書き出した `Blob.size`（groups と同じ並び）
 * @param limit 1ファイルの上限（バイト）
 */
export function refineSizeSplit(
  groups: readonly (readonly number[])[],
  actualSizes: readonly number[],
  limit: number = ETAX_LIMIT_BYTES,
): SizeSplitPlan & { changed: boolean } {
  if (groups.length !== actualSizes.length) {
    throw new Error('区切りの数と実サイズの数が合いません');
  }
  const next: number[][] = [];
  let changed = false;
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g];
    if (actualSizes[g] <= limit) {
      next.push([...group]);
      continue;
    }
    if (group.length <= 1) return { ...finish([], group[0] ?? null), changed: true };
    const half = Math.ceil(group.length / 2);
    next.push(group.slice(0, half), group.slice(half));
    changed = true;
  }
  return { ...finish(next, null), changed };
}

// ───────────────────────────────────────────────────────────────
// e-Tax の送信回数の目安
// ───────────────────────────────────────────────────────────────

export interface EtaxSendPlan {
  /** 送信ごとのファイル（0 始まりの添字。ファイルの順を保つ） */
  sends: number[][];
  /** 1ファイルだけで1回の送信の上限（14.0MB）を超えるファイル。あれば e-Tax には出せない */
  oversizedFiles: number[];
  /** 合計（バイト） */
  totalBytes: number;
  /** 1つの申告等の送信回数（11 回）または合計（154.0MB）を超えるか */
  overSendLimit: boolean;
}

/**
 * 分けたファイルを e-Tax で送るときの、送信回数の目安。
 *
 * e-Tax の上限は「**1回の送信**あたり PDF **合計** 14.0MB・136 ファイル」で、1つの申告等に送信は 11 回まで
 * （国税庁「添付書類のイメージデータによる提出について」）。ファイルの順を保ったまま、
 * 合計 14.0MB・136 ファイルに収まるところまで1回の送信に詰める（貪欲）。
 *
 * @param fileSizes 書き出したファイルの実サイズ（バイト）。並びは添付する順
 */
export function planEtaxSends(
  fileSizes: readonly number[],
  limit: number = ETAX_LIMIT_BYTES,
  maxFiles: number = ETAX_MAX_FILES,
): EtaxSendPlan {
  const sends: number[][] = [];
  const oversizedFiles: number[] = [];
  let current: number[] = [];
  let currentBytes = 0;
  let totalBytes = 0;
  fileSizes.forEach((size, i) => {
    totalBytes += size;
    if (size > limit) {
      oversizedFiles.push(i);
      return;
    }
    if (current.length > 0 && (currentBytes + size > limit || current.length >= maxFiles)) {
      sends.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(i);
    currentBytes += size;
  });
  if (current.length > 0) sends.push(current);
  return {
    sends,
    oversizedFiles,
    totalBytes,
    overSendLimit: sends.length > ETAX_MAX_SENDS || totalBytes > ETAX_MAX_TOTAL_BYTES,
  };
}

// ───────────────────────────────────────────────────────────────
// 並べ替え
// ───────────────────────────────────────────────────────────────

/** 配列の index 番目を delta（-1＝前へ／+1＝後へ）だけ動かした新しい配列。端では動かさない */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = index + delta;
  const copy = [...list];
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return copy;
  const [item] = copy.splice(index, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** 90° ずつの回転を 0・90・180・270 に丸める（負の数・360 以上も） */
export function normalizeRotation(deg: number): number {
  const quarter = Math.round(deg / 90);
  return (((quarter % 4) + 4) % 4) * 90;
}

// ───────────────────────────────────────────────────────────────
// 出力ファイル名・表示
// ───────────────────────────────────────────────────────────────

export type OutputKind = 'merge' | 'extract' | 'split';

const KIND_LABEL: Record<OutputKind, string> = {
  merge: '結合',
  extract: '抜き出し',
  split: '分割',
};

/** Date → '2026-12-12'（端末の現地時刻） */
export function ymd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 出力ファイル名。
 *
 * - 1ファイルにまとめるとき（結合・抜き出し）：`結合_2026-12-12.pdf`
 * - 複数に分けるとき：`分割_2026-12-12_1of3.pdf`（番号は 1 始まり。日付を付けて、2回分けても名前がぶつからないように）
 */
export function outputFileName(
  kind: OutputKind,
  date: Date,
  part?: { index: number; total: number },
): string {
  const label = KIND_LABEL[kind];
  if (part && part.total > 1) return `${label}_${ymd(date)}_${part.index + 1}of${part.total}.pdf`;
  return `${label}_${ymd(date)}.pdf`;
}

/** バイト数を「1.2MB」「340KB」の形に（10進。e-Tax の 14.0MB と同じ数え方） */
export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)}MB`;
  if (bytes >= 1_000) return `${Math.max(1, Math.round(bytes / 1_000))}KB`;
  return `${bytes}B`;
}

/** 「14」「14.0」「１４．５」→ バイト。読めない・0 以下は null */
export function parseLimitMb(input: string): number | null {
  const text = normalizePageSpec(input).replace(/．/g, '.').replace(/\s+/g, '').replace(/MB$/i, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const mb = Number(text);
  if (!(mb > 0)) return null;
  return Math.round(mb * 1_000_000);
}
