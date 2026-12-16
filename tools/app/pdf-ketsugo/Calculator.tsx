'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocument } from '@cantoo/pdf-lib';
import type * as PdfOps from '@/lib/pdf-ops';
import {
  chunkEvery,
  ETAX_LIMIT_BYTES,
  ETAX_MAX_FILES,
  ETAX_MAX_SENDS,
  ETAX_MAX_TOTAL_BYTES,
  formatBytes,
  MAX_TOTAL_BYTES,
  MAX_TOTAL_PAGES,
  moveItem,
  normalizeRotation,
  outputFileName,
  parseLimitMb,
  parsePageSpec,
  planEtaxSends,
  type OutputKind,
  type PageSpecIssue,
} from '@/lib/pdf-pages';
import { trackToolUse } from '@/lib/analytics';

/**
 * PDF 結合・分割・並べ替えの画面。
 *
 * - **ファイルはどこにも送らない。** `<input type="file">` で受け取った PDF をブラウザの中で読み、
 *   組み立て直した `Blob` を保存させるだけ。localStorage にも IndexedDB にも残さない
 * - PDF のライブラリ（`lib/pdf-ops.ts` 経由の @cantoo/pdf-lib）は**このページだけで動的 import** し、
 *   表示直後のアイドル時に先読みする。先読みが終われば通信を切っても動く（FAQ の約束）
 * - ページ指定の解釈・上限サイズの区切り・ファイル名は `lib/pdf-pages.ts` の純関数
 * - tool_use は出力したときに1回。action は merge／extract／split／split-size の4つだけで、
 *   ファイル名・ページ数・サイズは送らない
 *
 * 仕様: docs/features/pdf-ketsugo-bunkatsu.md
 */

const SLUG = 'pdf-ketsugo';

type Ops = typeof PdfOps;
type LibState = 'loading' | 'ready' | 'failed';
type Mode = 'merge' | 'extract' | 'split' | 'split-size';

interface SourceFile {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  doc: PDFDocument;
}

interface PageItem {
  key: string;
  fileId: string;
  /** 元のファイルの中のページ（0 始まり） */
  page: number;
  /** 元のページの向き（/Rotate） */
  baseRotate: number;
  /** この画面で足した回転 */
  rotate: number;
  width: number;
  height: number;
}

interface Output {
  name: string;
  blob: Blob;
  pages: number;
}

interface Rejected {
  name: string;
  message: string;
}

const button = (primary = false, disabled = false): React.CSSProperties => ({
  minHeight: 44,
  minWidth: 44,
  padding: '8px 14px',
  borderRadius: 8,
  border: `1px solid ${primary ? 'var(--accent)' : 'var(--border)'}`,
  background: primary ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 600,
  cursor: disabled ? 'not-allowed' : 'pointer',
  opacity: disabled ? 0.5 : 1,
});

const iconButton = (disabled = false): React.CSSProperties => ({
  ...button(false, disabled),
  padding: 0,
  width: 44,
  height: 44,
  fontSize: 18,
});

const row: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' };

const inputStyle: React.CSSProperties = {
  fontSize: 16, // iOS Safari は 16px 未満の入力欄で拡大する
  minHeight: 44,
  padding: '6px 10px',
  borderRadius: 8,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  color: 'var(--text)',
  boxSizing: 'border-box',
};

/** Blob をファイルとして保存させる。URL は保存が始まった後に解放する */
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // すぐ解放すると Safari が保存を始める前に URL が消えることがあるので、少し待つ
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

let idSeq = 0;
const nextId = () => `f${++idSeq}`;

export default function Calculator() {
  const [libState, setLibState] = useState<LibState>('loading');
  const opsRef = useRef<Promise<Ops> | null>(null);
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [rejected, setRejected] = useState<Rejected[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [spec, setSpec] = useState('');
  const [specIssues, setSpecIssues] = useState<PageSpecIssue[]>([]);
  const [every, setEvery] = useState('1');
  const [limitText, setLimitText] = useState('14.0');
  const [outputs, setOutputs] = useState<Output[]>([]);
  const [outputNote, setOutputNote] = useState<string | null>(null);
  const [finePointer, setFinePointer] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragFrom = useRef<{ list: 'file' | 'page'; index: number } | null>(null);

  /** 部品の読み込みを始める（2回目以降は同じ Promise を返す） */
  const ensureOps = useCallback((): Promise<Ops> => {
    if (!opsRef.current) {
      const p = import('@/lib/pdf-ops');
      opsRef.current = p;
      p.then(
        () => setLibState('ready'),
        () => {
          setLibState('failed');
          opsRef.current = null;
        },
      );
    }
    return opsRef.current;
  }, []);

  // 表示した直後のアイドル時に先読みする（仕様「ライブラリ」。FAQ の「通信を切っても動く」のため）
  useEffect(() => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const start = () => {
      ensureOps().catch(() => undefined);
    };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(start, { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(start, 200);
    return () => window.clearTimeout(id);
  }, [ensureOps]);

  // 「まとめて保存」は PC（ポインタが fine）でだけ出す
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: fine)');
    setFinePointer(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setFinePointer(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

  const clearOutputs = () => {
    setOutputs([]);
    setOutputNote(null);
  };

  const addFiles = async (list: FileList | File[]) => {
    if (libState === 'failed') return;
    setNotice(null);
    setBusy(true);
    clearOutputs();
    let ops: Ops;
    try {
      ops = await ensureOps();
    } catch {
      setBusy(false);
      return;
    }
    const added: SourceFile[] = [];
    const addedPages: PageItem[] = [];
    const bad: Rejected[] = [];
    let bytesSoFar = totalBytes;
    let pagesSoFar = pages.length;
    let stopped = false;
    for (const file of Array.from(list)) {
      if (bytesSoFar + file.size > MAX_TOTAL_BYTES) {
        stopped = true;
        bad.push({ name: file.name, message: `合計が ${formatBytes(MAX_TOTAL_BYTES)} を超えるため読み込みませんでした。` });
        continue;
      }
      let result: PdfOps.LoadResult;
      try {
        result = await ops.loadPdf(new Uint8Array(await file.arrayBuffer()));
      } catch {
        bad.push({ name: file.name, message: 'ファイルを読めませんでした。' });
        continue;
      }
      if (!result.ok) {
        bad.push({ name: file.name, message: result.message });
        continue;
      }
      if (pagesSoFar + result.pageCount > MAX_TOTAL_PAGES) {
        stopped = true;
        bad.push({
          name: file.name,
          message: `合計が ${MAX_TOTAL_PAGES.toLocaleString('ja-JP')} ページを超えるため読み込みませんでした。`,
        });
        continue;
      }
      const id = nextId();
      added.push({ id, name: file.name, size: file.size, pageCount: result.pageCount, doc: result.doc });
      result.doc.getPages().forEach((page, index) => {
        const { width, height } = page.getSize();
        addedPages.push({
          key: `${id}:${index}`,
          fileId: id,
          page: index,
          baseRotate: normalizeRotation(page.getRotation().angle),
          rotate: 0,
          width,
          height,
        });
      });
      bytesSoFar += file.size;
      pagesSoFar += result.pageCount;
    }
    setFiles((prev) => [...prev, ...added]);
    setPages((prev) => [...prev, ...addedPages]);
    setRejected(bad);
    if (stopped) setNotice('端末が固まらないように、読み込める量に上限を置いています（合計 200MB・2,000 ページまで）。');
    if (inputRef.current) inputRef.current.value = '';
    setBusy(false);
  };

  /** ファイルの順番を変えたら、ページの並びもファイル順にそろえ直す（ファイルの中の並びは保つ） */
  const reorderFiles = (next: SourceFile[]) => {
    const order = new Map(next.map((f, i) => [f.id, i]));
    setFiles(next);
    setPages((prev) =>
      prev
        .map((p, i) => ({ p, i }))
        .sort((a, b) => order.get(a.p.fileId)! - order.get(b.p.fileId)! || a.i - b.i)
        .map(({ p }) => p),
    );
    clearOutputs();
  };

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
    setPages((prev) => prev.filter((p) => p.fileId !== id));
    clearOutputs();
  };

  const updatePages = (next: PageItem[]) => {
    setPages(next);
    clearOutputs();
  };

  const clearAll = () => {
    setFiles([]);
    setPages([]);
    setRejected([]);
    setNotice(null);
    setSpec('');
    setSpecIssues([]);
    clearOutputs();
    if (inputRef.current) inputRef.current.value = '';
  };

  const refsOf = (list: PageItem[]): PdfOps.PageRef[] =>
    list.map((p) => ({ source: files.findIndex((f) => f.id === p.fileId), page: p.page, rotate: p.rotate }));

  const toBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'application/pdf' });

  const run = async (mode: Mode) => {
    if (busy || pages.length === 0) return;
    setBusy(true);
    clearOutputs();
    setSpecIssues([]);
    const now = new Date();
    try {
      const ops = await ensureOps();
      const docs = files.map((f) => f.doc);
      const kind: OutputKind = mode === 'merge' ? 'merge' : mode === 'extract' ? 'extract' : 'split';
      if (mode === 'merge') {
        const bytes = await ops.buildPdf(docs, refsOf(pages));
        setOutputs([{ name: outputFileName(kind, now), blob: toBlob(bytes), pages: pages.length }]);
      } else if (mode === 'extract') {
        const parsed = parsePageSpec(spec, pages.length);
        setSpecIssues(parsed.issues);
        if (parsed.pages.length === 0) {
          setOutputNote('抜き出すページを「1-3, 5, 8-」のように指定してください。');
          return;
        }
        const chosen = parsed.pages.map((n) => pages[n - 1]);
        const bytes = await ops.buildPdf(docs, refsOf(chosen));
        setOutputs([{ name: outputFileName(kind, now), blob: toBlob(bytes), pages: chosen.length }]);
      } else if (mode === 'split') {
        const n = Number(every.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
        if (!Number.isInteger(n) || n < 1) {
          setOutputNote('何ページごとに分けるかを、1 以上の整数で入れてください。');
          return;
        }
        const groups = chunkEvery(pages.length, n);
        const result: Output[] = [];
        for (let i = 0; i < groups.length; i++) {
          const bytes = await ops.buildPdf(docs, refsOf(groups[i].map((g) => pages[g])));
          result.push({
            name: outputFileName(kind, now, { index: i, total: groups.length }),
            blob: toBlob(bytes),
            pages: groups[i].length,
          });
        }
        setOutputs(result);
      } else {
        const limit = parseLimitMb(limitText);
        if (limit === null) {
          setOutputNote('上限を MB で入れてください（例：14.0）。');
          return;
        }
        const result = await ops.splitBySize(docs, refsOf(pages), limit);
        if (!result.ok) {
          const p = pages[result.oversizedPage];
          const file = files.find((f) => f.id === p.fileId);
          setOutputNote(
            `${result.oversizedPage + 1} ページ目（${file?.name ?? ''} の ${p.page + 1} ページ）は、1ページだけで上限（${formatBytes(limit)}）を超えるため、これ以上は分けられません。スキャンの解像度やカラーの設定を見直してください。`,
          );
          return;
        }
        setOutputs(
          result.parts.map((part, i) => ({
            name: outputFileName(kind, now, { index: i, total: result.parts.length }),
            blob: toBlob(part.bytes),
            pages: part.pages.length,
          })),
        );
      }
      trackToolUse(SLUG, mode);
    } catch {
      setOutputNote('PDF を書き出せませんでした。ファイルを選び直してもう一度お試しください。');
    } finally {
      setBusy(false);
    }
  };

  const saveAll = async () => {
    for (const out of outputs) {
      download(out.blob, out.name);
      // 連続ダウンロードはブラウザに間引かれることがあるので少し間を空ける（止められた分は個別のボタンで）
      await new Promise((resolve) => window.setTimeout(resolve, 300));
    }
  };

  const onDragStartItem = (list: 'file' | 'page', index: number) => (e: React.DragEvent) => {
    dragFrom.current = { list, index };
    e.dataTransfer.effectAllowed = 'move';
  };
  const onDropItem = (list: 'file' | 'page', index: number) => (e: React.DragEvent) => {
    const from = dragFrom.current;
    dragFrom.current = null;
    if (!from || from.list !== list) return; // ファイルを外から落としたときは外枠の処理に任せる
    e.preventDefault();
    e.stopPropagation();
    if (from.index === index) return;
    if (list === 'file') reorderFiles(moveItem(files, from.index, index - from.index));
    else updatePages(moveItem(pages, from.index, index - from.index));
  };

  const accepting = libState !== 'failed';
  const overEtax = totalBytes > ETAX_LIMIT_BYTES;
  // 分けた結果を e-Tax で送るときの送信回数の目安（14.0MB は1回の送信の合計。1ファイルの上限ではない）
  const sendPlan = outputs.length > 1 ? planEtaxSends(outputs.map((o) => o.blob.size)) : null;
  const rangeLabel = (send: number[]) =>
    send.length === 1 ? `${send[0] + 1}` : `${send[0] + 1}〜${send[send.length - 1] + 1}`;

  return (
    <div className="card">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragFrom.current) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (accepting && e.dataTransfer.files.length > 0) void addFiles(e.dataTransfer.files);
        }}
        style={{
          border: `2px dashed ${dragging ? 'var(--accent)' : 'var(--border)'}`,
          borderRadius: 12,
          padding: '22px 16px',
          textAlign: 'center',
          background: dragging ? 'var(--surface)' : 'transparent',
        }}
      >
        <p style={{ margin: '0 0 10px' }}>
          <strong>PDF をここにドラッグ&ドロップ</strong>（複数可）
        </p>
        <input
          ref={inputRef}
          id="pdf-files"
          aria-label="PDF ファイルを選ぶ"
          type="file"
          accept="application/pdf,.pdf"
          multiple
          disabled={!accepting || busy}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) void addFiles(e.target.files);
          }}
          style={{ width: 'auto', maxWidth: '100%' }}
        />
        <p className="hint" style={{ marginBottom: 0 }} aria-live="polite">
          {libState === 'loading' && '処理の部品を読み込んでいます…（ファイルはもう選べます）'}
          {libState === 'ready' && '準備ができました（この後は通信を切っても動きます）。'}
          {libState === 'failed' && (
            <strong>処理の部品を読み込めませんでした。通信のある状態で開き直してください。</strong>
          )}
          <br />
          選んだ PDF は<strong>どこにも送られません</strong>。この画面の中だけで読み、組み立て直します。
        </p>
      </div>

      {busy && <p className="hint">処理しています…</p>}
      {notice && <div className="note">{notice}</div>}
      {rejected.map((r, i) => (
        <div className="note" key={`${r.name}-${i}`}>
          <strong>{r.name}</strong>：{r.message}
        </div>
      ))}

      {files.length > 0 && (
        <>
          <h3 style={{ marginTop: 20 }}>ファイル（{files.length}）</h3>
          <p className="hint">
            全 {pages.length} ページ・元のファイルの合計 {formatBytes(totalBytes)}
            {totalBytes > ETAX_MAX_TOTAL_BYTES
              ? `。e-Tax の1つの申告等で送れる合計（${formatBytes(ETAX_MAX_TOTAL_BYTES)}・${ETAX_MAX_SENDS} 回）を超えています。スキャンの解像度やカラーの設定を見直してください。`
              : overEtax
                ? `。e-Tax の1回の送信の上限（PDF 合計 ${formatBytes(ETAX_LIMIT_BYTES)}）を超えています。下の「上限サイズで分割」で分けて、送信を分けて添付します。`
                : `（e-Tax の1回の送信の上限 ${formatBytes(ETAX_LIMIT_BYTES)} 以内）`}
          </p>
          <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
            {files.map((f, i) => (
              <li
                key={f.id}
                draggable
                onDragStart={onDragStartItem('file', i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={onDropItem('file', i)}
                style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, background: 'var(--surface)' }}
              >
                <div style={{ overflowWrap: 'anywhere', fontWeight: 600 }}>
                  {i + 1}. {f.name}
                </div>
                <div className="hint" style={{ margin: '2px 0 6px' }}>
                  {f.pageCount} ページ・{formatBytes(f.size)}
                </div>
                <div style={row}>
                  <button
                    type="button"
                    aria-label={`${f.name} を前へ`}
                    disabled={i === 0}
                    onClick={() => reorderFiles(moveItem(files, i, -1))}
                    style={iconButton(i === 0)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`${f.name} を後へ`}
                    disabled={i === files.length - 1}
                    onClick={() => reorderFiles(moveItem(files, i, 1))}
                    style={iconButton(i === files.length - 1)}
                  >
                    ↓
                  </button>
                  <button type="button" onClick={() => removeFile(f.id)} style={button()}>
                    外す
                  </button>
                </div>
              </li>
            ))}
          </ol>

          <h3 style={{ marginTop: 20 }}>ページ（{pages.length}）</h3>
          <p className="hint">番号は、いまの並びの順です（ページ指定もこの番号で数えます）。</p>
          <ol
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
              gap: 8,
            }}
          >
            {pages.map((p, i) => {
              const file = files.find((f) => f.id === p.fileId);
              const angle = normalizeRotation(p.baseRotate + p.rotate);
              const sideways = angle === 90 || angle === 270;
              const w = sideways ? p.height : p.width;
              const h = sideways ? p.width : p.height;
              const scale = 48 / Math.max(w, h, 1);
              return (
                <li
                  key={p.key}
                  draggable
                  onDragStart={onDragStartItem('page', i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={onDropItem('page', i)}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: 8,
                    background: 'var(--surface)',
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <div
                      aria-hidden="true"
                      style={{
                        width: Math.max(8, w * scale),
                        height: Math.max(8, h * scale),
                        border: '1px solid var(--border)',
                        borderTop: `3px solid ${p.rotate ? 'var(--accent)' : 'var(--border)'}`,
                        background: 'var(--bg)',
                        flex: 'none',
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>{i + 1}</div>
                      <div className="hint" style={{ margin: 0, overflowWrap: 'anywhere', fontSize: 'var(--fs-xs, 0.75rem)' }}>
                        {file?.name} の {p.page + 1} ページ
                        {p.rotate ? `・${normalizeRotation(p.rotate)}° 回転` : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ ...row, gap: 4, marginTop: 6 }}>
                    <button
                      type="button"
                      aria-label={`${i + 1} ページを前へ`}
                      disabled={i === 0}
                      onClick={() => updatePages(moveItem(pages, i, -1))}
                      style={iconButton(i === 0)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`${i + 1} ページを後へ`}
                      disabled={i === pages.length - 1}
                      onClick={() => updatePages(moveItem(pages, i, 1))}
                      style={iconButton(i === pages.length - 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      aria-label={`${i + 1} ページを右に90°回す`}
                      onClick={() =>
                        updatePages(pages.map((q, j) => (j === i ? { ...q, rotate: normalizeRotation(q.rotate + 90) } : q)))
                      }
                      style={iconButton()}
                    >
                      ↻
                    </button>
                    <button
                      type="button"
                      aria-label={`${i + 1} ページを消す`}
                      onClick={() => updatePages(pages.filter((_, j) => j !== i))}
                      style={iconButton()}
                    >
                      ✕
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          <h3 style={{ marginTop: 20 }}>書き出す</h3>
          <div style={{ display: 'grid', gap: 14 }}>
            <div>
              <button
                type="button"
                disabled={busy || pages.length === 0}
                onClick={() => void run('merge')}
                style={button(true, busy || pages.length === 0)}
              >
                1つにまとめて保存（結合）
              </button>
            </div>

            <div>
              <label htmlFor="pdf-spec" style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>
                ページ指定で抜き出し
              </label>
              <div style={row}>
                <input
                  id="pdf-spec"
                  type="text"
                  value={spec}
                  onChange={(e) => setSpec(e.target.value)}
                  placeholder="例：1-3, 5, 8-"
                  style={{ ...inputStyle, width: 200, maxWidth: '100%' }}
                />
                <button
                  type="button"
                  disabled={busy || pages.length === 0}
                  onClick={() => void run('extract')}
                  style={button(false, busy || pages.length === 0)}
                >
                  抜き出す
                </button>
              </div>
              {specIssues.map((issue, i) => (
                <p key={i} className="hint" style={{ margin: '4px 0 0' }}>
                  「{issue.token}」：{issue.reason}
                </p>
              ))}
            </div>

            <div>
              <label htmlFor="pdf-every" style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>
                ◯ページごとに分割（1 で1ページずつ）
              </label>
              <div style={row}>
                <input
                  id="pdf-every"
                  type="text"
                  inputMode="numeric"
                  value={every}
                  onChange={(e) => setEvery(e.target.value)}
                  style={{ ...inputStyle, width: 80 }}
                />
                <span>ページごと</span>
                <button
                  type="button"
                  disabled={busy || pages.length === 0}
                  onClick={() => void run('split')}
                  style={button(false, busy || pages.length === 0)}
                >
                  分割する
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="pdf-limit" style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>
                上限サイズで分割（既定は e-Tax の 14.0MB）
              </label>
              <div style={row}>
                <span>各</span>
                <input
                  id="pdf-limit"
                  type="text"
                  inputMode="decimal"
                  value={limitText}
                  onChange={(e) => setLimitText(e.target.value)}
                  style={{ ...inputStyle, width: 90 }}
                />
                <span>MB 以下</span>
                <button
                  type="button"
                  disabled={busy || pages.length === 0}
                  onClick={() => void run('split-size')}
                  style={button(false, busy || pages.length === 0)}
                >
                  分割する
                </button>
              </div>
              <p className="hint" style={{ margin: '4px 0 0' }}>
                ページの順番は保ちます。書き出した実際のサイズを測って確かめます（1MB＝1,000,000 バイトで数えます）。
              </p>
            </div>
          </div>

          <div style={{ marginTop: 16 }}>
            <button type="button" onClick={clearAll} style={button()}>
              すべてクリア
            </button>
          </div>
        </>
      )}

      {outputNote && <div className="note">{outputNote}</div>}

      {outputs.length > 0 && (
        <div style={{ marginTop: 16 }} aria-live="polite">
          <h3>できたファイル（{outputs.length}）</h3>
          {finePointer && outputs.length > 1 && (
            <p>
              <button type="button" onClick={() => void saveAll()} style={button(true)}>
                まとめて保存
              </button>
            </p>
          )}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
            {outputs.map((out) => (
              <li key={out.name}>
                <button
                  type="button"
                  onClick={() => download(out.blob, out.name)}
                  style={{ ...button(true), width: '100%', textAlign: 'left', overflowWrap: 'anywhere' }}
                >
                  保存：{out.name}（{out.pages} ページ・{formatBytes(out.blob.size)}）
                </button>
              </li>
            ))}
          </ul>

          {sendPlan && (
            <div className="note" style={{ marginTop: 12 }}>
              <strong>e-Tax に添付するとき</strong>：1回の送信は PDF 合計 {formatBytes(ETAX_LIMIT_BYTES)}・{ETAX_MAX_FILES}{' '}
              ファイルまでなので、分けたファイルは別々の送信に分けて添付します。目安は
              <strong> {sendPlan.sends.length} 回の送信</strong>
              {sendPlan.sends.length > 1 && (
                <>（{sendPlan.sends.map((send, i) => `${i + 1}回目：${rangeLabel(send)}`).join('、')} 番目のファイル）</>
              )}
              です（1つの申告等への送信は {ETAX_MAX_SENDS} 回・{formatBytes(ETAX_MAX_TOTAL_BYTES)} まで）。
              {sendPlan.oversizedFiles.length > 0 && (
                <>
                  {' '}
                  {sendPlan.oversizedFiles.map((i) => i + 1).join('・')} 番目のファイルは1つで{' '}
                  {formatBytes(ETAX_LIMIT_BYTES)} を超えるため、e-Tax では送れません（上限を 14.0MB 以下にして分け直してください）。
                </>
              )}
              {sendPlan.overSendLimit && (
                <>
                  {' '}
                  <strong>
                    1つの申告等では送れません（{ETAX_MAX_SENDS} 回・{formatBytes(ETAX_MAX_TOTAL_BYTES)} まで）。
                  </strong>
                  スキャンの解像度やカラーの設定を見直してください。
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
