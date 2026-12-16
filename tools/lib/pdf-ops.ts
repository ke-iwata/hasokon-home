/**
 * PDF の読み込み・組み立て・上限サイズでの切り分け（PDF ライブラリを使う部分）。
 *
 * - **このファイルは画面（app/pdf-ketsugo/Calculator.tsx）から動的 import だけで読む。**
 *   静的に import するとほかのツールのバンドルに PDF ライブラリが入るので、
 *   `tests/pdf-pages.test.ts` が import 元を見張っている
 * - DOM には依存しない（Blob は Node にもある）。テストは Node の vitest でそのまま回る
 * - PDF は信頼できない入力。ライブラリはページの構造をコピーするだけで、
 *   中の JavaScript・フォーム・埋め込みファイルを実行も描画もしない
 *
 * ライブラリは `@cantoo/pdf-lib`（pdf-lib の保守フォーク。MIT）。選んだ理由は tools/docs/DECISIONS.md。
 *
 * 仕様: docs/features/pdf-ketsugo-bunkatsu.md
 */
import {
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  PDFStream,
  type PDFObject,
} from '@cantoo/pdf-lib';
import { normalizeRotation, planSizeSplit, refineSizeSplit, type SizeSplitPlan } from './pdf-pages';

export type LoadFailure = 'encrypted' | 'not-pdf' | 'broken' | 'empty';

export const LOAD_FAILURE_MESSAGE: Record<LoadFailure, string> = {
  encrypted:
    'この PDF には保護（暗号化）が付いているため扱えません。開くのにパスワードが要らない PDF でも、印刷や編集の制限が付いていると扱えません。作成元のソフトで保護を外してから選んでください（パスワード付きの PDF は e-Tax にも添付できません）。',
  'not-pdf': 'PDF ではないファイルです（拡張子が .pdf でも、中身が PDF の形になっていません）。',
  broken: 'PDF が壊れているため読めませんでした。作成元のソフトで保存し直してから選んでください。',
  empty: 'ページが1枚も無い PDF です。',
};

export type LoadResult =
  | { ok: true; doc: PDFDocument; pageCount: number }
  | { ok: false; reason: LoadFailure; message: string };

function fail(reason: LoadFailure): LoadResult {
  return { ok: false, reason, message: LOAD_FAILURE_MESSAGE[reason] };
}

/** 先頭 1024 バイトに `%PDF-` があるか（PDF の仕様では先頭に置くが、前にゴミの付いたファイルも多い） */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i + 4 < head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) {
      return true;
    }
  }
  return false;
}

/**
 * PDF を読む。失敗しても例外は投げず、理由つきの結果を返す（画面を止めない）。
 *
 * **暗号化の辞書（`/Encrypt`）があれば、開くパスワードの有無を問わず止める。**
 * オーナーパスワードだけ（印刷・編集の制限だけ）の PDF も、`ignoreEncryption` で読めはするが
 * 中の文字列・ストリームが暗号化されたままコピーされ、壊れた出力になることがあるため。
 */
export async function loadPdf(bytes: Uint8Array): Promise<LoadResult> {
  if (bytes.length === 0 || !looksLikePdf(bytes)) return fail('not-pdf');
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  } catch (error) {
    if (error instanceof Error && /encrypt/i.test(`${error.name} ${error.message}`)) return fail('encrypted');
    return fail('broken');
  }
  if (doc.isEncrypted) return fail('encrypted');
  let pageCount: number;
  try {
    pageCount = doc.getPageCount();
  } catch {
    return fail('broken');
  }
  if (pageCount === 0) return fail('empty');
  return { ok: true, doc, pageCount };
}

/** 出力する1ページ。どのファイルの何ページ目を、何度回して置くか */
export interface PageRef {
  /** `sources` の添字 */
  source: number;
  /** 元のファイルの中のページ（0 始まり） */
  page: number;
  /** 元の向きに足す回転（90 の倍数。時計回り） */
  rotate: number;
}

/**
 * ページの列から新しい PDF を組み立てて、書き出したバイト列を返す。
 *
 * 同じファイルのページは1回の `copyPages` でまとめてコピーする（フォント・画像などの共有リソースを
 * 1つの出力の中で重複させないため）。並びは `refs` のとおり。
 */
export async function buildPdf(sources: readonly PDFDocument[], refs: readonly PageRef[]): Promise<Uint8Array> {
  const out = await PDFDocument.create({ updateMetadata: false });
  const bySource = new Map<number, number[]>();
  refs.forEach((ref) => {
    const list = bySource.get(ref.source) ?? [];
    if (!list.includes(ref.page)) list.push(ref.page);
    bySource.set(ref.source, list);
  });
  const copied = new Map<string, Awaited<ReturnType<PDFDocument['copyPages']>>[number]>();
  for (const [source, pages] of bySource) {
    const doc = sources[source];
    if (!doc) throw new Error(`ファイル ${source} がありません`);
    const result = await out.copyPages(doc, pages);
    pages.forEach((page, i) => copied.set(`${source}:${page}`, result[i]));
  }
  for (const ref of refs) {
    const page = copied.get(`${ref.source}:${ref.page}`);
    if (!page) throw new Error('ページのコピーに失敗しました');
    // 同じページを2回置くことはない（ページ指定の解釈で重複を落としている）
    const base = page.getRotation().angle;
    page.setRotation(degrees(normalizeRotation(base + ref.rotate)));
    out.addPage(page);
  }
  return out.save({ useObjectStreams: true });
}

// ───────────────────────────────────────────────────────────────
// ページごとのサイズの見積もり
// ───────────────────────────────────────────────────────────────

function objectBytes(obj: PDFObject | undefined): number {
  if (!obj) return 0;
  try {
    return obj.sizeInBytes();
  } catch {
    return 0;
  }
}

/**
 * ページから辿れる間接オブジェクトの集合（`/Parent` は辿らない。ページツリー全体に広がるため）
 */
function reachableRefs(doc: PDFDocument, pageIndex: number): Set<string> {
  const context = doc.context;
  const seen = new Set<string>();
  const stack: PDFObject[] = [doc.getPage(pageIndex).ref];
  while (stack.length > 0) {
    const obj = stack.pop()!;
    if (obj instanceof PDFRef) {
      const key = obj.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      const target = context.lookup(obj);
      // リンクの飛び先などから別のページへ辿らない（そのページの中身はそのページの分）
      if (target instanceof PDFDict && seen.size > 1 && target.get(PDFName.of('Type')) === PDFName.of('Page')) continue;
      if (target) stack.push(target);
      continue;
    }
    if (obj instanceof PDFDict || obj instanceof PDFStream) {
      const dict = obj instanceof PDFDict ? obj : obj.dict;
      for (const [key, value] of dict.entries()) {
        if (key === PDFName.of('Parent') || key === PDFName.of('P')) continue;
        stack.push(value);
      }
      continue;
    }
    if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) stack.push(obj.get(i));
    }
  }
  return seen;
}

/**
 * ページごとのおおよそのサイズ（バイト）。
 *
 * ページから辿れるオブジェクトの大きさを足す。**複数のページが共有するもの（フォント・画像）は
 * 共有しているページの数で割って按分する。** 分けた先のファイルにはそれぞれ丸ごと入るので、
 * この見積もりは実際より小さく出がち。`splitBySize` が書き出した実サイズで確かめ直す。
 */
export function estimatePageSizes(doc: PDFDocument, pageIndexes: readonly number[]): number[] {
  const perPage = pageIndexes.map((i) => reachableRefs(doc, i));
  const shareCount = new Map<string, number>();
  for (const refs of perPage) for (const key of refs) shareCount.set(key, (shareCount.get(key) ?? 0) + 1);
  const sizeOf = new Map<string, number>();
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) sizeOf.set(ref.toString(), objectBytes(obj) + 20);
  return perPage.map((refs) => {
    let total = 0;
    for (const key of refs) total += (sizeOf.get(key) ?? 0) / (shareCount.get(key) ?? 1);
    return Math.ceil(total);
  });
}

/** 出力のページ列全体のページごとの見積もり（ファイルをまたいで並べ替えていてもよい） */
export function estimateRefs(sources: readonly PDFDocument[], refs: readonly PageRef[]): number[] {
  const bySource = new Map<number, number[]>();
  refs.forEach((ref) => {
    const list = bySource.get(ref.source) ?? [];
    list.push(ref.page);
    bySource.set(ref.source, list);
  });
  const estimates = new Map<string, number>();
  for (const [source, pages] of bySource) {
    const sizes = estimatePageSizes(sources[source], pages);
    pages.forEach((page, i) => estimates.set(`${source}:${page}`, sizes[i]));
  }
  return refs.map((ref) => estimates.get(`${ref.source}:${ref.page}`) ?? 0);
}

// ───────────────────────────────────────────────────────────────
// 上限サイズでの切り分け（見積もり → 書き出し → 実サイズで確かめ直し）
// ───────────────────────────────────────────────────────────────

export interface SizedPart {
  /** このファイルに入るページ（出力のページ列の 0 始まりの添字） */
  pages: number[];
  bytes: Uint8Array;
}

export type SplitBySizeResult =
  | { ok: true; parts: SizedPart[]; overFileLimit: boolean; initialGroups: number[][] }
  | { ok: false; oversizedPage: number };

/**
 * 出力のページ列を、各ファイルが limit バイト以下になるように分けて書き出す。
 *
 * 1. ページごとの見積もりで最初の区切りを作る（`planSizeSplit`）
 * 2. 区切りごとに書き出して実サイズを測る
 * 3. 超えた区切りだけ2つに分けて書き出し直す（`refineSizeSplit`）。変わらなくなるまで
 *
 * 書き出した結果は区切りが変わらなかった分を使い回す。
 */
export async function splitBySize(
  sources: readonly PDFDocument[],
  refs: readonly PageRef[],
  limit: number,
): Promise<SplitBySizeResult> {
  const estimates = estimateRefs(sources, refs);
  let plan: SizeSplitPlan = planSizeSplit(estimates, limit);
  if (plan.oversizedPage !== null) return { ok: false, oversizedPage: plan.oversizedPage };
  const initialGroups = plan.groups.map((g) => [...g]);
  const cache = new Map<string, Uint8Array>();
  const write = async (group: number[]) => {
    const key = group.join(',');
    let bytes = cache.get(key);
    if (!bytes) {
      bytes = await buildPdf(
        sources,
        group.map((i) => refs[i]),
      );
      cache.set(key, bytes);
    }
    return bytes;
  };

  // 区切りは分けるたびに増えるだけなので、最大でもページ数の回数で止まる
  for (let round = 0; round <= refs.length; round++) {
    const written: Uint8Array[] = [];
    for (const group of plan.groups) written.push(await write(group));
    const refined = refineSizeSplit(
      plan.groups,
      written.map((b) => b.byteLength),
      limit,
    );
    if (refined.oversizedPage !== null) return { ok: false, oversizedPage: refined.oversizedPage };
    if (!refined.changed) {
      return {
        ok: true,
        parts: plan.groups.map((pages, i) => ({ pages, bytes: written[i] })),
        overFileLimit: refined.overFileLimit,
        initialGroups,
      };
    }
    plan = refined;
  }
  throw new Error('分割が終わりませんでした');
}
