'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ALIGN_LABELS,
  DEFAULT_DOWNLOAD_ENCODING,
  DELIMITERS,
  defaultGuardFor,
  parseMarkdownTable,
  previewLines,
  readTable,
  tableToMarkdown,
  toDelimited,
  type Align,
  type AlignChoice,
  type DelimitedFormat,
  type Delimiter,
  type NewlineMode,
  type OutputEncoding,
} from '@/lib/markdown-table';
import { DELIMITER_LABELS, OUTPUT_ENCODING_LABELS, describeUnencodable, encodeOutput } from '@/lib/csv-json';
import { trackToolUse } from '@/lib/analytics';

/**
 * Markdown の表 作成・変換の画面。ロジックは lib/markdown-table.ts。
 *
 * - **通信しない。** 入力はこのコンポーネントの state にだけあり、保存も URL への載せもしない
 * - プレビューの表は React の要素として組む（HTML として差し込まない）。`<br>` だけを改行にする
 * - Markdown の出力欄は折り返さず横スクロール（折り返すと整形がくずれて見える）
 */

const SLUG = 'markdown-table';

type Mode = 'to-md' | 'from-md';

/** 開いた瞬間に結果が見えるように入れておく例（Excel のコピーと同じタブ区切り） */
const SAMPLE_TSV = '品目\t数量\t金額\tメモ\nりんご\t3\t450\t青森産\nみかん（箱）\t1\t2,980\t"贈答用\n12/20 着"\nバナナ\t12\t1,200\tA|B 品\n';

const SAMPLE_MD = `| 品目         | 金額 |
| :----------- | ---: |
| りんご       |  450 |
| みかん（箱） | 2,980 |
| =SUM(B2:B3)  |      |
`;

/** 列ごとの寄せの選択を出す列数の上限（それより多い列は自動のまま） */
const ALIGN_UI_MAX = 20;
/** プレビューに出す行数 */
const PREVIEW_ROWS = 50;
/** 出力欄に出す文字数の上限（コピー・保存は全体） */
const OUTPUT_DISPLAY_MAX = 200_000;
const DEBOUNCE_MS = 200;

const mono: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  // iOS Safari は 16px 未満の入力欄で拡大する
  fontSize: 16,
  lineHeight: 1.5,
  tabSize: 4,
};

const areaStyle: React.CSSProperties = {
  ...mono,
  width: '100%',
  boxSizing: 'border-box',
  minHeight: 200,
  padding: 10,
  borderRadius: 8,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  color: 'var(--text)',
  resize: 'vertical',
  whiteSpace: 'pre',
  overflowWrap: 'normal',
  overflowX: 'auto',
};

const buttonStyle = (active = false): React.CSSProperties => ({
  minHeight: 44,
  padding: '8px 14px',
  borderRadius: 8,
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface)',
  color: 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
});

const bandStyle = (tone: 'ok' | 'error' | 'warn'): React.CSSProperties => ({
  padding: '10px 14px',
  borderRadius: 8,
  margin: '12px 0 0',
  background: tone === 'ok' ? 'var(--ok-soft)' : tone === 'error' ? 'var(--danger-soft)' : 'var(--warn-bg)',
  color: tone === 'ok' ? 'var(--ok-fg)' : tone === 'error' ? 'var(--danger-fg)' : 'var(--text)',
  border: tone === 'warn' ? '1px solid var(--warn-border)' : '1px solid transparent',
  fontSize: 'var(--fs-sm)',
});

const rowStyle: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', margin: '10px 0' };
const labelStyle: React.CSSProperties = { display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-sm)', whiteSpace: 'nowrap', maxWidth: '100%' };
const checkStyle: React.CSSProperties = { display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-sm)' };
const selectStyle: React.CSSProperties = { minHeight: 40, fontSize: 16, minWidth: 0, maxWidth: '100%' };

function download(data: Uint8Array | string, name: string, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const CSS_ALIGN: Record<Align, React.CSSProperties['textAlign']> = { none: 'left', left: 'left', center: 'center', right: 'right' };

/** プレビューの表。セルは React のテキストとして描き、`<br>` と改行だけを改行にする */
function Preview({ header, rows, aligns, emptyHeader }: { header: string[]; rows: string[][]; aligns: Align[]; emptyHeader?: boolean }) {
  const shown = rows.slice(0, PREVIEW_ROWS);
  const cell = (c: string) =>
    previewLines(c).map((line, i) => (
      <span key={i}>
        {i > 0 && <br />}
        {line}
      </span>
    ));
  return (
    <div style={{ overflowX: 'auto', margin: '8px 0' }}>
      <table style={{ margin: 0 }}>
        {!emptyHeader && (
          <thead>
            <tr>
              {header.map((h, i) => (
                <th key={i} style={{ textAlign: CSS_ALIGN[aligns[i] ?? 'none'] }}>
                  {cell(h)}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {shown.map((r, ri) => (
            <tr key={ri}>
              {r.map((c, ci) => (
                <td key={ci} style={{ textAlign: CSS_ALIGN[aligns[ci] ?? 'none'] }}>
                  {cell(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > PREVIEW_ROWS && (
        <p style={{ fontSize: 'var(--fs-sm)', margin: '4px 0 0' }}>
          プレビューは先頭 {PREVIEW_ROWS} 行だけです（全 {rows.length.toLocaleString('ja-JP')} 行。コピー・保存は全体）。
        </p>
      )}
    </div>
  );
}

function OutputArea({ value, label }: { value: string; label: string }) {
  const shown = value.length > OUTPUT_DISPLAY_MAX ? value.slice(0, OUTPUT_DISPLAY_MAX) : value;
  return (
    <>
      <textarea aria-label={label} readOnly value={shown} style={{ ...areaStyle, minHeight: 160 }} spellCheck={false} />
      {value.length > OUTPUT_DISPLAY_MAX && (
        <p style={{ fontSize: 'var(--fs-sm)', margin: '4px 0 0' }}>長いので途中まで表示しています。コピー・保存は全体です。</p>
      )}
    </>
  );
}

export default function Calculator() {
  const [mode, setMode] = useState<Mode>('to-md');
  const [copied, setCopied] = useState<string | null>(null);

  // 表 → Markdown
  const [tableText, setTableText] = useState(SAMPLE_TSV);
  const [delimiter, setDelimiter] = useState<Delimiter | 'auto'>('auto');
  const [header, setHeader] = useState(true);
  const [pretty, setPretty] = useState(true);
  const [newline, setNewline] = useState<NewlineMode>('br');
  const [ambiguousWide, setAmbiguousWide] = useState(false);
  const [aligns, setAligns] = useState<AlignChoice[]>([]);

  // Markdown → CSV・TSV
  const [mdText, setMdText] = useState(SAMPLE_MD);
  const [brToNewline, setBrToNewline] = useState(true);
  const [format, setFormat] = useState<DelimitedFormat>('tsv');
  const [encoding, setEncoding] = useState<OutputEncoding>(DEFAULT_DOWNLOAD_ENCODING);
  const [copyGuard, setCopyGuard] = useState(true);
  const [downloadGuard, setDownloadGuard] = useState(defaultGuardFor({ kind: 'csv-download', encoding: DEFAULT_DOWNLOAD_ENCODING }));
  const [encodeError, setEncodeError] = useState<string | null>(null);

  const tableInput = useDebounced(tableText, DEBOUNCE_MS);
  const mdInput = useDebounced(mdText, DEBOUNCE_MS);

  const read = useMemo(() => readTable(tableInput, delimiter), [tableInput, delimiter]);
  const markdown = useMemo(
    () => (read.ok ? tableToMarkdown(read.rows, { header, pretty, newline, ambiguousWide, align: aligns }) : null),
    [read, header, pretty, newline, ambiguousWide, aligns],
  );

  const parsed = useMemo(() => parseMarkdownTable(mdInput, { brToNewline }), [mdInput, brToNewline]);
  const table = useMemo(() => (parsed.ok ? [parsed.header, ...parsed.rows] : []), [parsed]);
  const copyOut = useMemo(() => (parsed.ok ? toDelimited(table, { format, formulaGuard: copyGuard }) : null), [parsed, table, format, copyGuard]);

  async function copy(text: string, action: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(action);
      setTimeout(() => setCopied((c) => (c === action ? null : c)), 1500);
    } catch {
      setCopied(null);
    }
    trackToolUse(SLUG, action);
  }

  function saveCsv() {
    if (!parsed.ok) return;
    const { text } = toDelimited(table, { format: 'csv', formulaGuard: downloadGuard });
    const enc = encodeOutput(text, encoding);
    if (!enc.ok) {
      setEncodeError(describeUnencodable(enc));
      return;
    }
    setEncodeError(null);
    download(enc.bytes, 'table.csv', encoding === 'sjis' ? 'text/csv;charset=shift_jis' : 'text/csv;charset=utf-8');
    trackToolUse(SLUG, 'download-csv');
  }

  const columnCount = markdown?.columnCount ?? 0;

  return (
    <div className="card">
      <div role="tablist" aria-label="変換の向き" style={{ ...rowStyle, marginTop: 0 }}>
        <button type="button" role="tab" aria-selected={mode === 'to-md'} style={buttonStyle(mode === 'to-md')} onClick={() => setMode('to-md')}>
          Excel・CSV → Markdown
        </button>
        <button type="button" role="tab" aria-selected={mode === 'from-md'} style={buttonStyle(mode === 'from-md')} onClick={() => setMode('from-md')}>
          Markdown → CSV・TSV
        </button>
      </div>

      {mode === 'to-md' ? (
        <>
          <label htmlFor="mt-input" style={{ fontWeight: 600 }}>
            表を貼り付け（Excel・スプレッドシートのコピー／CSV／TSV）
          </label>
          <textarea
            id="mt-input"
            value={tableText}
            onChange={(e) => setTableText(e.target.value)}
            onBlur={() => trackToolUse(SLUG, 'input-table')}
            style={areaStyle}
            spellCheck={false}
          />
          <div style={rowStyle}>
            <label style={labelStyle}>
              区切り
              <select value={delimiter} onChange={(e) => setDelimiter(e.target.value as Delimiter | 'auto')} style={selectStyle}>
                <option value="auto">自動{read.ok && delimiter === 'auto' ? `（${DELIMITER_LABELS[read.delimiter]}）` : ''}</option>
                {DELIMITERS.map((d) => (
                  <option key={d} value={d}>
                    {DELIMITER_LABELS[d]}
                  </option>
                ))}
              </select>
            </label>
            <label style={labelStyle}>
              セル内の改行
              <select value={newline} onChange={(e) => setNewline(e.target.value as NewlineMode)} style={selectStyle}>
                <option value="br">&lt;br&gt; にする</option>
                <option value="space">半角空白にする</option>
              </select>
            </label>
          </div>
          <div style={rowStyle}>
            <label style={checkStyle}>
              <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />1 行目を見出しにする
            </label>
            <label style={checkStyle}>
              <input type="checkbox" checked={pretty} onChange={(e) => setPretty(e.target.checked)} />
              見た目をそろえる（全角＝2 文字ぶん）
            </label>
            {pretty && (
              <label style={checkStyle}>
                <input type="checkbox" checked={ambiguousWide} onChange={(e) => setAmbiguousWide(e.target.checked)} />
                ①・※・× なども全角で数える
              </label>
            )}
          </div>
          {columnCount > 0 && columnCount <= ALIGN_UI_MAX && (
            <div style={rowStyle}>
              <span style={{ fontSize: 'var(--fs-sm)' }}>列の寄せ</span>
              {Array.from({ length: columnCount }, (_, i) => (
                <label key={i} style={labelStyle}>
                  {i + 1}
                  <select
                    value={aligns[i] ?? 'auto'}
                    onChange={(e) => {
                      const next = [...aligns];
                      next[i] = e.target.value as AlignChoice;
                      setAligns(next);
                    }}
                    style={selectStyle}
                  >
                    {(Object.keys(ALIGN_LABELS) as AlignChoice[]).map((a) => (
                      <option key={a} value={a}>
                        {a === 'auto' && markdown ? `自動（${ALIGN_LABELS[markdown.aligns[i]]}）` : ALIGN_LABELS[a]}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}

          {!read.ok && <p style={bandStyle('error')}>{read.message}</p>}
          {read.ok && read.unclosedQuoteLine !== null && (
            <p style={bandStyle('warn')}>{read.unclosedQuoteLine} 行目の「&quot;」が閉じていません。そこから最後までを 1 つのセルとして読みました。</p>
          )}
          {markdown && markdown.wideRows.length > 0 && (
            <p style={bandStyle('warn')}>
              見出しより列の多い行がありました（{markdown.wideRows.slice(0, 10).join('・')} 行目
              {markdown.wideRows.length > 10 ? ` ほか ${markdown.wideRows.length - 10} 行` : ''}）。セルは捨てずに、空の見出しの列を足しています。
            </p>
          )}

          {markdown && markdown.text !== '' && (
            <>
              <h3 style={{ marginBottom: 4 }}>Markdown</h3>
              <OutputArea value={markdown.text} label="Markdown の表" />
              <div style={rowStyle}>
                <button type="button" style={buttonStyle()} onClick={() => copy(markdown.text, 'copy-markdown')}>
                  {copied === 'copy-markdown' ? 'コピーしました' : 'コピー'}
                </button>
                <button
                  type="button"
                  style={buttonStyle()}
                  onClick={() => {
                    download(markdown.text, 'table.md', 'text/markdown;charset=utf-8');
                    trackToolUse(SLUG, 'download-md');
                  }}
                >
                  .md で保存
                </button>
                <span style={{ fontSize: 'var(--fs-sm)' }}>
                  {markdown.rowCount.toLocaleString('ja-JP')} 行 × {markdown.columnCount} 列
                </span>
              </div>
              <h3 style={{ marginBottom: 4 }}>プレビュー</h3>
              <Preview
                header={header && read.ok ? Array.from({ length: markdown.columnCount }, (_, i) => read.rows[0]?.[i] ?? '') : []}
                rows={(read.ok ? (header ? read.rows.slice(1) : read.rows) : []).map((r) =>
                  Array.from({ length: markdown.columnCount }, (_, i) => r[i] ?? ''),
                )}
                aligns={markdown.aligns}
                emptyHeader={!header}
              />
            </>
          )}
        </>
      ) : (
        <>
          <label htmlFor="mt-md" style={{ fontWeight: 600 }}>
            Markdown の表を貼り付け
          </label>
          <textarea
            id="mt-md"
            value={mdText}
            onChange={(e) => setMdText(e.target.value)}
            onBlur={() => trackToolUse(SLUG, 'input-markdown')}
            style={areaStyle}
            spellCheck={false}
          />
          <div style={rowStyle}>
            <label style={checkStyle}>
              <input type="checkbox" checked={brToNewline} onChange={(e) => setBrToNewline(e.target.checked)} />
              &lt;br&gt; をセル内の改行に戻す
            </label>
          </div>

          {!parsed.ok && <p style={bandStyle('error')}>{parsed.message}</p>}
          {parsed.ok && parsed.droppedCellLines.length > 0 && (
            <p style={bandStyle('warn')}>
              見出しよりセルの多い行がありました（{parsed.droppedCellLines.slice(0, 10).join('・')} 行目）。GitHub と同じく、はみ出したセルは読みません。
            </p>
          )}
          {parsed.ok && parsed.ignoredAfter > 0 && (
            <p style={bandStyle('warn')}>最初の表だけを読みました。表のあとの {parsed.ignoredAfter} 行は読んでいません。</p>
          )}

          {parsed.ok && copyOut && (
            <>
              <div style={rowStyle}>
                <span style={{ fontSize: 'var(--fs-sm)' }}>出力</span>
                <button type="button" style={buttonStyle(format === 'tsv')} aria-pressed={format === 'tsv'} onClick={() => setFormat('tsv')}>
                  TSV（Excel に貼る）
                </button>
                <button type="button" style={buttonStyle(format === 'csv')} aria-pressed={format === 'csv'} onClick={() => setFormat('csv')}>
                  CSV
                </button>
              </div>
              <OutputArea value={copyOut.text} label={format === 'tsv' ? 'TSV' : 'CSV'} />
              <div style={rowStyle}>
                <button type="button" style={buttonStyle()} onClick={() => copy(copyOut.text, format === 'tsv' ? 'copy-tsv' : 'copy-csv')}>
                  {copied === 'copy-tsv' || copied === 'copy-csv' ? 'コピーしました' : 'コピー'}
                </button>
                <label style={checkStyle}>
                  <input type="checkbox" checked={copyGuard} onChange={(e) => setCopyGuard(e.target.checked)} />
                  コピーするとき = + - @ 始まりのセルに &apos; を付ける
                </label>
              </div>
              {!copyGuard && <p style={bandStyle('warn')}>Excel に貼ると、= などで始まるセルが数式として動くことがあります。</p>}
              {copyGuard && copyOut.guarded > 0 && (
                <p style={{ fontSize: 'var(--fs-sm)', margin: '4px 0' }}>{copyOut.guarded} 個のセルの先頭に &apos; を付けました（数式として動かないように）。</p>
              )}

              <div style={rowStyle}>
                <label style={labelStyle}>
                  CSV の文字コード
                  <select
                    value={encoding}
                    onChange={(e) => {
                      const enc = e.target.value as OutputEncoding;
                      setEncoding(enc);
                      setDownloadGuard(defaultGuardFor({ kind: 'csv-download', encoding: enc }));
                      setEncodeError(null);
                    }}
                    style={selectStyle}
                  >
                    {(Object.keys(OUTPUT_ENCODING_LABELS) as OutputEncoding[]).map((e) => (
                      <option key={e} value={e}>
                        {OUTPUT_ENCODING_LABELS[e]}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" style={buttonStyle()} onClick={saveCsv}>
                  .csv で保存
                </button>
                <label style={checkStyle}>
                  <input type="checkbox" checked={downloadGuard} onChange={(e) => setDownloadGuard(e.target.checked)} />
                  保存するとき = + - @ 始まりのセルに &apos; を付ける
                </label>
              </div>
              {!downloadGuard && <p style={bandStyle('warn')}>Excel で開くと、= などで始まるセルが数式として動くことがあります。</p>}
              {encodeError && <p style={bandStyle('error')}>{encodeError}</p>}

              <h3 style={{ marginBottom: 4 }}>プレビュー</h3>
              <Preview header={parsed.header} rows={parsed.rows} aligns={parsed.aligns} />
            </>
          )}
        </>
      )}
    </div>
  );
}
