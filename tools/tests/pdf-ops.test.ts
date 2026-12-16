import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, StandardFonts, degrees } from '@cantoo/pdf-lib';
import { buildPdf, estimateRefs, loadPdf, splitBySize, type PageRef } from '@/lib/pdf-ops';
import { planSizeSplit } from '@/lib/pdf-pages';

/**
 * PDF そのものを使うテスト（docs/features/pdf-ketsugo-bunkatsu.md の受け入れ条件 4〜8）。
 * PDF はテストの中で小さく作る（リポジトリにバイナリを置かない）。
 */

/**
 * ページを見分けられる PDF。ページの幅を「ファイルごとの基準＋ページ番号」にしておき、
 * 出力の並びを幅で読む（content stream を読み解かずに済む）
 */
const BASE: Record<string, number> = { A: 100, B: 200 };

async function makePdf(pages: number, label: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([(BASE[label] ?? 300) + i + 1, 200]);
    page.drawText(`${label}-${i + 1}`, { x: 20, y: 100, size: 12, font });
  }
  return doc.save();
}

async function load(bytes: Uint8Array): Promise<PDFDocument> {
  const result = await loadPdf(bytes);
  if (!result.ok) throw new Error(result.message);
  return result.doc;
}

/** 出力の各ページが、どのファイルの何ページ目か（'A-1' など）を幅から読む */
async function pageLabels(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const width = Math.round(page.getWidth());
    const label = width > 200 ? 'B' : 'A';
    return `${label}-${width - BASE[label]}`;
  });
}

/** 決まった種から作る、圧縮の効かないバイト列 */
function noise(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 0xff;
  }
  return out;
}

/**
 * 全ページが1つの大きなリソース（フォントの代わりの Form XObject）を共有する PDF。
 * 各ページは自分だけのリソースも持つ
 */
async function makeSharedResourcePdf(pages: number, sharedBytes: number, ownBytes: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const shared = doc.context.register(
    doc.context.stream(noise(sharedBytes, 7), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] }),
  );
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([200, 200]);
    const own = doc.context.register(
      doc.context.stream(noise(ownBytes, 100 + i), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] }),
    );
    page.node.setXObject(PDFName.of('Shared'), shared);
    page.node.setXObject(PDFName.of(`Own${i}`), own);
  }
  return doc.save();
}

describe('結合（受け入れ条件 4）', () => {
  it('3ページ＋2ページを結合すると 5 ページ、順序が指定どおり', async () => {
    const a = await load(await makePdf(3, 'A'));
    const b = await load(await makePdf(2, 'B'));
    const refs: PageRef[] = [
      { source: 1, page: 0, rotate: 0 },
      { source: 0, page: 0, rotate: 0 },
      { source: 0, page: 2, rotate: 0 },
      { source: 1, page: 1, rotate: 0 },
      { source: 0, page: 1, rotate: 0 },
    ];
    const bytes = await buildPdf([a, b], refs);
    const out = await PDFDocument.load(bytes);
    expect(out.getPageCount()).toBe(5);
    expect(await pageLabels(bytes)).toEqual(['B-1', 'A-1', 'A-3', 'B-2', 'A-2']);
  });

  it('ファイル順のままつなぐ', async () => {
    const a = await load(await makePdf(3, 'A'));
    const b = await load(await makePdf(2, 'B'));
    const refs: PageRef[] = [
      ...[0, 1, 2].map((page) => ({ source: 0, page, rotate: 0 })),
      ...[0, 1].map((page) => ({ source: 1, page, rotate: 0 })),
    ];
    expect(await pageLabels(await buildPdf([a, b], refs))).toEqual(['A-1', 'A-2', 'A-3', 'B-1', 'B-2']);
  });
});

describe('回転（受け入れ条件 5）', () => {
  it('回転を付けたページの /Rotate が 90 の倍数で保存される', async () => {
    const a = await load(await makePdf(3, 'A'));
    const bytes = await buildPdf([a], [
      { source: 0, page: 0, rotate: 90 },
      { source: 0, page: 1, rotate: -90 },
      { source: 0, page: 2, rotate: 450 },
    ]);
    const out = await PDFDocument.load(bytes);
    expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([90, 270, 90]);
  });

  it('元から回っているページに足す（270＋180＝90）', async () => {
    const src = await PDFDocument.create();
    src.addPage().setRotation(degrees(270));
    const a = await load(await src.save());
    const out = await PDFDocument.load(await buildPdf([a], [{ source: 0, page: 0, rotate: 180 }]));
    expect(out.getPage(0).getRotation().angle).toBe(90);
  });
});

describe('暗号化された PDF（受け入れ条件 6）', () => {
  async function encrypted(options: Parameters<PDFDocument['encrypt']>[0]): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.encrypt(options);
    return doc.save();
  }

  it('開くパスワードありの PDF は「保護が付いているため扱えません」になり、例外で止まらない', async () => {
    const result = await loadPdf(await encrypted({ userPassword: 'open', ownerPassword: 'owner' }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('encrypted');
      expect(result.message).toContain('保護（暗号化）が付いているため扱えません');
    }
  });

  it('オーナーパスワードだけ（印刷・編集の制限だけ）の PDF も止める', async () => {
    const result = await loadPdf(
      await encrypted({ ownerPassword: 'owner', permissions: { printing: false, modifying: false, copying: false } }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('encrypted');
      expect(result.message).toContain('印刷や編集の制限');
    }
  });
});

describe('上限サイズでの分割（受け入れ条件 7）', () => {
  // 共有リソース 300KB、各ページ固有 50KB、10 ページ。上限 400KB
  const SHARED = 300_000;
  const OWN = 50_000;
  const LIMIT = 400_000;

  it('見積もりだけでは超える区切りになる（前提の確認）', async () => {
    const doc = await load(await makeSharedResourcePdf(10, SHARED, OWN));
    const refs = Array.from({ length: 10 }, (_, page) => ({ source: 0, page, rotate: 0 }));
    const estimates = estimateRefs([doc], refs);
    // 共有分を按分した見積もりは 1 ページ 80KB 前後
    expect(estimates[0]).toBeGreaterThan(70_000);
    expect(estimates[0]).toBeLessThan(90_000);
    const plan = planSizeSplit(estimates, LIMIT);
    const firstGroupBytes = await buildPdf([doc], plan.groups[0].map((i) => refs[i]));
    expect(plan.groups[0].length).toBeGreaterThan(1);
    expect(firstGroupBytes.byteLength).toBeGreaterThan(LIMIT);
  });

  it('書き出した各ファイルの Blob.size が上限以下になり、ページ順を保つ', async () => {
    const doc = await load(await makeSharedResourcePdf(10, SHARED, OWN));
    const refs = Array.from({ length: 10 }, (_, page) => ({ source: 0, page, rotate: 0 }));
    const result = await splitBySize([doc], refs, LIMIT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const part of result.parts) {
      expect(new Blob([part.bytes as BlobPart]).size).toBeLessThanOrEqual(LIMIT);
    }
    expect(result.parts.flatMap((p) => p.pages)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(result.parts.length).toBeGreaterThan(result.initialGroups.length);
    const total = result.parts.reduce(async (sum, part) => (await sum) + (await PDFDocument.load(part.bytes)).getPageCount(), Promise.resolve(0));
    expect(await total).toBe(10);
  });

  it('1ページで上限を超えると oversizedPage', async () => {
    const doc = await load(await makeSharedResourcePdf(3, SHARED, OWN));
    const refs = Array.from({ length: 3 }, (_, page) => ({ source: 0, page, rotate: 0 }));
    const result = await splitBySize([doc], refs, 320_000);
    // どのページも 1 ページで 350KB 前後。最初に見つかった 1 ページを返す
    expect(result.ok).toBe(false);
    if (!result.ok) expect([0, 1, 2]).toContain(result.oversizedPage);
  });

  it('上限に余裕があれば1つのまま', async () => {
    const doc = await load(await makePdf(5, 'A'));
    const refs = Array.from({ length: 5 }, (_, page) => ({ source: 0, page, rotate: 0 }));
    const result = await splitBySize([doc], refs, 14_000_000);
    expect(result.ok && result.parts.length).toBe(1);
  });
});

describe('読めないファイル（受け入れ条件 8）', () => {
  it('PDF でないファイル（拡張子だけ .pdf）は not-pdf', async () => {
    const result = await loadPdf(new TextEncoder().encode('これは PDF ではありません'));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('not-pdf');
      expect(result.message).toContain('PDF ではない');
    }
  });

  it('空のファイルは not-pdf', async () => {
    const result = await loadPdf(new Uint8Array());
    expect(!result.ok && result.reason).toBe('not-pdf');
  });

  it('壊れた PDF（ヘッダだけ・途中で切れている）は理由つきのエラー', async () => {
    const headerOnly = await loadPdf(new TextEncoder().encode('%PDF-1.7\n%garbage\n'));
    expect(headerOnly.ok).toBe(false);
    if (!headerOnly.ok) expect(['broken', 'empty']).toContain(headerOnly.reason);
    expect(headerOnly.ok || headerOnly.message.length > 0).toBe(true);

    const full = await makePdf(2, 'A');
    const truncated = await loadPdf(full.subarray(0, Math.floor(full.length / 3)));
    // 途中で切れていても読めるところまで読む PDF もある。読めたときはページが揃っていること、読めなければ理由つき
    if (truncated.ok) expect(truncated.pageCount).toBeGreaterThan(0);
    else expect(truncated.message.length).toBeGreaterThan(0);
  });
});
