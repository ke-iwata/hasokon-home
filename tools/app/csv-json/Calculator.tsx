'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DELIMITERS,
  DELIMITER_LABELS,
  INPUT_CHARSETS,
  JSON_FORMAT_LABELS,
  MAX_INPUT_BYTES,
  MAX_ROWS,
  OUTPUT_ENCODING_LABELS,
  PREVIEW_ROWS,
  defaultFormulaGuard,
  describeUnencodable,
  type CsvWriteOptions,
  type Delimiter,
  type InputCharset,
  type JsonFormat,
  type OutputEncoding,
} from '@/lib/csv-json';
import { CHARSET_LABELS } from '@/lib/charset-guess';
import { trackToolUse } from '@/lib/analytics';
import { runRequest, type WorkerRequest, type WorkerResponse } from './run';

/**
 * CSV ⇔ JSON 変換の画面。ロジックは lib/csv-json.ts、変換は csv-json.worker.ts（Web Worker）。
 *
 * - **通信しない。** 入力はこのコンポーネントの state にだけあり、保存もしない。
 *   ファイルは FileReader でバイト列として読むだけ
 * - プレビューの表は React のテキストとして描く（HTML として解釈しない）
 * - 表は枠の中だけ横スクロール（ページ全体を横にはみ出させない）
 */

const SLUG = 'csv-json';

type Mode = 'csv2json' | 'json2csv';

/** 開いた瞬間に結果が見えるように入れておく例（先頭 0・セル内のカンマと改行） */
const SAMPLE_CSV = `郵便番号,氏名,住所,メモ
0600001,山田 太郎,"北海道札幌市中央区北一条西, 1-2",
1000001,佐藤 花子,東京都千代田区千代田,"1行目
2行目"
`;

const SAMPLE_JSON = `[
  { "id": "001", "氏名": "山田 太郎", "住所": { "都道府県": "北海道", "市区町村": "札幌市" }, "金額": 1200 },
  { "id": "002", "氏名": "佐藤 花子", "住所": { "都道府県": "東京都", "市区町村": "千代田区" }, "メモ": "=1+1" }
]
`;

/** 入力が止まってから変換するまで */
const DEBOUNCE_MS = 300;
/** 出力欄に出す文字数の上限（大きい出力でブラウザが固まらないように。コピー・保存は全体） */
const OUTPUT_DISPLAY_MAX = 200_000;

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
  minHeight: 220,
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
/** 選択欄の見出し。狭い画面で「文字コード」が途中で折れないように */
const labelStyle: React.CSSProperties = { display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-sm)', whiteSpace: 'nowrap', maxWidth: '100%' };
/** チェックボックスの見出し（長いので折り返してよい） */
const checkStyle: React.CSSProperties = { display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-sm)' };
const selectStyle: React.CSSProperties = { minHeight: 40, fontSize: 16, minWidth: 0, maxWidth: '100%' };

function formatBytes(n: number): string {
  if (n < 1024) return `${n} バイト`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}

function download(data: Uint8Array | string, name: string, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./csv-json.worker.ts', import.meta.url));
  } catch {
    return null;
  }
}

type CsvSource = { kind: 'text' } | { kind: 'file'; name: string; bytes: Uint8Array };

export default function Calculator() {
  const [mode, setMode] = useState<Mode>('csv2json');

  // CSV → JSON
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [source, setSource] = useState<CsvSource>({ kind: 'text' });
  const [charset, setCharset] = useState<InputCharset | 'auto'>('auto');
  const [delimiter, setDelimiter] = useState<Delimiter | 'auto'>('auto');
  const [header, setHeader] = useState(true);
  const [typed, setTyped] = useState(false);
  const [format, setFormat] = useState<JsonFormat>('pretty');
  const [allowTruncate, setAllowTruncate] = useState(false);

  // JSON → CSV
  const [jsonText, setJsonText] = useState(SAMPLE_JSON);
  const [encoding, setEncoding] = useState<OutputEncoding>('utf8-bom');
  const [guard, setGuard] = useState(true);
  const [csvDelimiter, setCsvDelimiter] = useState<CsvWriteOptions['delimiter']>(',');
  const [newline, setNewline] = useState<CsvWriteOptions['newline']>('crlf');

  const [response, setResponse] = useState<WorkerResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [copied, setCopied] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);
  /** サンプルのまま変換した結果では tool_use を送らない（開いただけで数えないため） */
  const touched = useRef<Record<Mode, boolean>>({ csv2json: false, json2csv: false });
  const sent = useRef(new Set<string>());

  const finish = useCallback((res: WorkerResponse) => {
    if (res.type === 'progress') {
      setProgress(res.fraction);
      return;
    }
    setBusy(false);
    setProgress(0);
    setResponse(res);
    const ok = res.type === 'csv2json' ? res.result.ok : res.result.ok && res.encoded?.ok;
    // 変換が初めて成功したときに1回（方向を action に入れる。入力値は送らない）
    if (ok && touched.current[res.type] && !sent.current.has(res.type)) {
      sent.current.add(res.type);
      trackToolUse(SLUG, res.type === 'csv2json' ? 'convert-csv2json' : 'convert-json2csv');
    }
  }, []);

  const attachWorker = useCallback(() => {
    const w = createWorker();
    if (w) {
      w.onmessage = (e: MessageEvent<WorkerResponse>) => {
        if (e.data.id === reqId.current) finish(e.data);
      };
    }
    workerRef.current = w;
  }, [finish]);

  useEffect(() => {
    attachWorker();
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [attachWorker]);

  const run = useCallback(
    (req: WorkerRequest) => {
      const w = workerRef.current;
      if (!w) {
        finish(runRequest(req));
        return;
      }
      setBusy(true);
      w.postMessage(req);
    },
    [finish],
  );

  // 入力・設定が変わったら、止まってから DEBOUNCE_MS 後に変換する
  useEffect(() => {
    const t = setTimeout(() => {
      const id = ++reqId.current;
      if (mode === 'csv2json') {
        run({
          id,
          kind: 'csv2json',
          ...(source.kind === 'file' ? { bytes: source.bytes } : { text: csvText }),
          charset: charset === 'auto' ? undefined : charset,
          opts: { delimiter, header, typed, allowTruncate },
          format,
        });
      } else {
        run({ id, kind: 'json2csv', text: jsonText, write: { delimiter: csvDelimiter, newline, formulaGuard: guard }, encoding });
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [mode, csvText, source, charset, delimiter, header, typed, format, allowTruncate, jsonText, encoding, guard, csvDelimiter, newline, run]);

  const cancel = () => {
    reqId.current++;
    workerRef.current?.terminate();
    attachWorker();
    setBusy(false);
    setProgress(0);
  };

  function switchMode(next: Mode) {
    setMode(next);
    setResponse(null);
    setCopied(false);
    setFileError(null);
  }

  function changeCsv(next: string) {
    touched.current.csv2json = true;
    setCsvText(next);
    setSource({ kind: 'text' });
    setCharset('auto');
    setAllowTruncate(false);
    setCopied(false);
    setFileError(null);
  }

  function changeJson(next: string) {
    touched.current.json2csv = true;
    setJsonText(next);
    setCopied(false);
    setFileError(null);
  }

  function changeEncoding(next: OutputEncoding) {
    setEncoding(next);
    // Excel で開く前提（BOM 付き・Shift_JIS）ならオン、プログラム向け（BOM なし）ならオフ。手で戻せる
    setGuard(defaultFormulaGuard(next));
  }

  function readFile(file: File) {
    setFileError(null);
    if (file.size > MAX_INPUT_BYTES) {
      setFileError(
        `${formatBytes(file.size)} のファイルです（${formatBytes(MAX_INPUT_BYTES)} までは固まらずに処理できます）。大きいので時間がかかることがあります。`,
      );
    }
    const reader = new FileReader();
    reader.onload = () => {
      const buf = reader.result;
      if (!(buf instanceof ArrayBuffer)) return;
      const bytes = new Uint8Array(buf);
      setCopied(false);
      setAllowTruncate(false);
      if (mode === 'csv2json') {
        touched.current.csv2json = true;
        setCharset('auto');
        setSource({ kind: 'file', name: file.name, bytes });
      } else {
        touched.current.json2csv = true;
        setJsonText(new TextDecoder('utf-8').decode(bytes));
      }
      trackToolUse(SLUG, 'file');
    };
    reader.onerror = () => setFileError('ファイルを読み込めませんでした');
    reader.readAsArrayBuffer(file);
  }

  const fileInput = (
    <label style={{ ...buttonStyle(), position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      ファイルを選ぶ
      <input
        type="file"
        accept={mode === 'csv2json' ? '.csv,.tsv,.txt,text/csv,text/plain' : '.json,.jsonl,.ndjson,.txt,application/json'}
        style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) readFile(f);
          e.target.value = '';
        }}
      />
    </label>
  );

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const f = e.dataTransfer.files?.[0];
      if (f) readFile(f);
    },
  };

  // ---------------------------------------------------------------------------
  // 結果
  // ---------------------------------------------------------------------------

  const csvRes = response?.type === 'csv2json' && mode === 'csv2json' ? response : null;
  const jsonRes = response?.type === 'json2csv' && mode === 'json2csv' ? response : null;

  const outputText = csvRes?.result.ok ? csvRes.result.output : jsonRes?.result.ok ? jsonRes.result.text : '';
  const shownOutput = outputText.length > OUTPUT_DISPLAY_MAX ? outputText.slice(0, OUTPUT_DISPLAY_MAX) : outputText;

  async function copy() {
    if (!outputText) return;
    try {
      await navigator.clipboard.writeText(outputText);
      setCopied(true);
      trackToolUse(SLUG, mode === 'csv2json' ? 'copy-json' : 'copy-csv');
    } catch {
      setCopied(false);
    }
  }

  function save() {
    if (csvRes?.result.ok) {
      const ext = format === 'jsonl' ? 'jsonl' : 'json';
      download(csvRes.result.output, `converted.${ext}`, 'application/json');
      trackToolUse(SLUG, 'save-json');
    } else if (jsonRes?.result.ok && jsonRes.encoded?.ok) {
      download(jsonRes.encoded.bytes, 'converted.csv', encoding === 'sjis' ? 'text/csv;charset=shift_jis' : 'text/csv;charset=utf-8');
      trackToolUse(SLUG, 'save-csv');
    }
  }

  const detectedCharset = csvRes?.decoded?.charset;

  return (
    <div className="card">
      <div role="tablist" aria-label="変換の向き" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" role="tab" aria-selected={mode === 'csv2json'} style={buttonStyle(mode === 'csv2json')} onClick={() => switchMode('csv2json')}>
          CSV → JSON
        </button>
        <button type="button" role="tab" aria-selected={mode === 'json2csv'} style={buttonStyle(mode === 'json2csv')} onClick={() => switchMode('json2csv')}>
          JSON → CSV
        </button>
      </div>

      {mode === 'csv2json' ? (
        <>
          <div style={rowStyle}>
            {fileInput}
            <label style={labelStyle}>
              区切り
              <select style={selectStyle} value={delimiter} onChange={(e) => setDelimiter(e.target.value as Delimiter | 'auto')}>
                <option value="auto">
                  自動{csvRes?.result.ok && delimiter === 'auto' ? `（${DELIMITER_LABELS[csvRes.result.delimiter]}）` : ''}
                </option>
                {DELIMITERS.map((d) => (
                  <option key={d} value={d}>
                    {DELIMITER_LABELS[d]}
                  </option>
                ))}
              </select>
            </label>
            <label style={checkStyle}>
              <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />
              1 行目は見出し
            </label>
            <label style={labelStyle}>
              値
              <select style={selectStyle} value={typed ? 'typed' : 'string'} onChange={(e) => setTyped(e.target.value === 'typed')}>
                <option value="string">すべて文字列</option>
                <option value="typed">数値・真偽・空を変換</option>
              </select>
            </label>
          </div>

          {source.kind === 'file' ? (
            <div style={bandStyle('ok')}>
              <div>
                ファイル「{source.name}」（{formatBytes(source.bytes.length)}）を読み込みました。
                {csvRes?.decoded?.bom ? '先頭に BOM があるので UTF-8 として読みました。' : ''}
              </div>
              <div style={{ ...rowStyle, margin: '6px 0 0' }}>
                <label style={labelStyle}>
                  文字コード
                  <select style={selectStyle} value={charset} onChange={(e) => setCharset(e.target.value as InputCharset | 'auto')}>
                    <option value="auto">自動{detectedCharset && charset === 'auto' ? `（${CHARSET_LABELS[detectedCharset]}）` : ''}</option>
                    {INPUT_CHARSETS.map((c) => (
                      <option key={c} value={c}>
                        {CHARSET_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" style={buttonStyle()} onClick={() => changeCsv('')}>
                  貼り付けに戻す
                </button>
              </div>
            </div>
          ) : (
            <textarea
              aria-label="CSV の入力"
              value={csvText}
              onChange={(e) => changeCsv(e.target.value)}
              spellCheck={false}
              placeholder="CSV を貼り付けるか、ファイルをここにドロップ"
              style={{ ...areaStyle, outline: dragging ? '2px dashed var(--accent)' : undefined }}
              {...dropProps}
            />
          )}
        </>
      ) : (
        <>
          <div style={rowStyle}>
            {fileInput}
            <label style={labelStyle}>
              文字コード
              <select style={selectStyle} value={encoding} onChange={(e) => changeEncoding(e.target.value as OutputEncoding)}>
                {(Object.keys(OUTPUT_ENCODING_LABELS) as OutputEncoding[]).map((k) => (
                  <option key={k} value={k}>
                    {OUTPUT_ENCODING_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label style={labelStyle}>
              区切り
              <select style={selectStyle} value={csvDelimiter} onChange={(e) => setCsvDelimiter(e.target.value as ',' | '\t')}>
                <option value=",">カンマ（,）</option>
                <option value={'\t'}>タブ</option>
              </select>
            </label>
            <label style={labelStyle}>
              改行
              <select style={selectStyle} value={newline} onChange={(e) => setNewline(e.target.value as 'crlf' | 'lf')}>
                <option value="crlf">CRLF（Excel）</option>
                <option value="lf">LF</option>
              </select>
            </label>
            <label style={checkStyle}>
              <input type="checkbox" checked={guard} onChange={(e) => setGuard(e.target.checked)} />
              数式インジェクション対策（= + - @ で始まるセルの先頭に &apos;）
            </label>
          </div>
          <textarea
            aria-label="JSON の入力"
            value={jsonText}
            onChange={(e) => changeJson(e.target.value)}
            spellCheck={false}
            placeholder="JSON（オブジェクトの配列・配列の配列・JSON Lines）を貼り付けるか、ファイルをここにドロップ"
            style={{ ...areaStyle, outline: dragging ? '2px dashed var(--accent)' : undefined }}
            {...dropProps}
          />
        </>
      )}

      {fileError && <div style={bandStyle('warn')}>{fileError}</div>}

      {busy && (
        <div style={bandStyle('warn')} aria-live="polite">
          変換しています…{progress > 0 ? `（${Math.round(progress * 100)}%）` : ''}{' '}
          <button type="button" style={{ ...buttonStyle(), minHeight: 32, padding: '4px 10px' }} onClick={cancel}>
            中止
          </button>
        </div>
      )}

      {/* CSV → JSON の知らせ */}
      {csvRes && !csvRes.result.ok && (
        <div style={bandStyle(csvRes.result.reason === 'empty' ? 'warn' : 'error')}>
          {csvRes.result.message}
          {csvRes.result.reason === 'too-many-rows' && (
            <>
              {' '}
              <button type="button" style={{ ...buttonStyle(), minHeight: 32, padding: '4px 10px' }} onClick={() => setAllowTruncate(true)}>
                先頭 {MAX_ROWS.toLocaleString('ja-JP')} 行だけ変換する
              </button>
            </>
          )}
        </div>
      )}
      {csvRes?.result.ok && (
        <>
          <div style={bandStyle(csvRes.result.issueCount ? 'warn' : 'ok')}>
            {csvRes.result.rowCount.toLocaleString('ja-JP')} 行を変換しました
            {csvRes.result.truncated ? `（先頭 ${MAX_ROWS.toLocaleString('ja-JP')} 行だけ）` : ''}。
            {csvRes.result.renamed.length > 0 &&
              ` 見出しを付け直しました：${csvRes.result.renamed
                .slice(0, 5)
                .map((r) => `${r.column} 列目「${r.from || '（空）'}」→「${r.to}」`)
                .join('、')}${csvRes.result.renamed.length > 5 ? ' ほか' : ''}。`}
            {typed && csvRes.result.keptAsString > 0 && ` 数に見えるが元の書き方に戻せない ${csvRes.result.keptAsString.toLocaleString('ja-JP')} セル（先頭の 0・桁区切りなど）は文字列のままにしました。`}
          </div>
          {csvRes.result.issueCount > 0 && (
            <div style={bandStyle('error')}>
              <strong>確かめてほしい行（{csvRes.result.issueCount.toLocaleString('ja-JP')} 件）</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: '1.2em' }}>
                {csvRes.result.issues.map((x, i) => (
                  <li key={i}>{x.message}</li>
                ))}
              </ul>
              {csvRes.result.issueCount > csvRes.result.issues.length && (
                <div>ほか {(csvRes.result.issueCount - csvRes.result.issues.length).toLocaleString('ja-JP')} 件</div>
              )}
            </div>
          )}
        </>
      )}

      {/* JSON → CSV の知らせ */}
      {jsonRes && !jsonRes.result.ok && (
        <div style={bandStyle('error')}>
          {jsonRes.result.line ? `${jsonRes.result.line} 行目 ${jsonRes.result.column} 文字目：` : ''}
          {jsonRes.result.message}
          {jsonRes.result.hint && <div>{jsonRes.result.hint}</div>}
        </div>
      )}
      {jsonRes?.result.ok && (
        <>
          {jsonRes.encoded && !jsonRes.encoded.ok ? (
            <div style={bandStyle('error')}>{describeUnencodable(jsonRes.encoded)}</div>
          ) : (
            <div style={bandStyle('ok')}>
              {jsonRes.result.rowCount.toLocaleString('ja-JP')} 行 × {jsonRes.result.columnCount} 列の CSV にしました
              {jsonRes.result.jsonLines ? '（JSON Lines として読みました）' : ''}。
              {jsonRes.result.guarded > 0 && ` ${jsonRes.result.guarded.toLocaleString('ja-JP')} セルの先頭に ' を付けました。`}
              {jsonRes.result.jsonCells > 0 && ` 配列や深い入れ子の ${jsonRes.result.jsonCells.toLocaleString('ja-JP')} セルは JSON の文字列のまま入れました。`}
              {jsonRes.result.renamed.length > 0 &&
                ` 列名がぶつかったので付け直しました：${jsonRes.result.renamed
                  .slice(0, 5)
                  .map((r) => `「${r.from}」→「${r.to}」`)
                  .join('、')}。`}
            </div>
          )}
          {jsonRes.result.preview.length > 0 && (
            <>
              <p style={{ margin: '12px 0 4px', fontSize: 'var(--fs-sm)' }}>
                プレビュー（先頭 {Math.min(PREVIEW_ROWS, jsonRes.result.rowCount)} 行）
              </p>
              <div style={{ overflowX: 'auto', maxWidth: '100%', border: '1px solid var(--border)', borderRadius: 8 }}>
                <table style={{ margin: 0, fontSize: 'var(--fs-sm)', whiteSpace: 'pre' }}>
                  <tbody>
                    {jsonRes.result.preview.map((row, r) => (
                      <tr key={r}>
                        {row.map((c, i) =>
                          r === 0 && jsonRes.result.ok && jsonRes.result.kind === 'objects' ? (
                            <th key={i}>{c}</th>
                          ) : (
                            <td key={i} style={{ textAlign: 'left' }}>
                              {c}
                            </td>
                          ),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      {outputText && (
        <>
          <div style={{ ...rowStyle, marginTop: 16 }}>
            {mode === 'csv2json' && (
              <label style={labelStyle}>
                出力
                <select style={selectStyle} value={format} onChange={(e) => setFormat(e.target.value as JsonFormat)}>
                  {(Object.keys(JSON_FORMAT_LABELS) as JsonFormat[]).map((k) => (
                    <option key={k} value={k}>
                      {JSON_FORMAT_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" style={buttonStyle()} onClick={copy}>
              {copied ? 'コピーしました' : 'コピー'}
            </button>
            <button
              type="button"
              style={buttonStyle()}
              onClick={save}
              disabled={mode === 'json2csv' && !(jsonRes?.encoded?.ok ?? false)}
            >
              {mode === 'csv2json' ? '.json で保存' : '.csv で保存'}
            </button>
          </div>
          <textarea aria-label="変換結果" readOnly value={shownOutput} style={areaStyle} spellCheck={false} />
          {shownOutput.length < outputText.length && (
            <p style={{ fontSize: 'var(--fs-sm)', margin: '4px 0 0' }}>
              表示は先頭 {OUTPUT_DISPLAY_MAX.toLocaleString('ja-JP')} 文字だけです。コピー・保存は全体です。
            </p>
          )}
          {mode === 'json2csv' && (
            <p style={{ fontSize: 'var(--fs-sm)', margin: '4px 0 0' }}>
              「コピー」は文字だけを写します。Excel で開くなら「.csv で保存」（{OUTPUT_ENCODING_LABELS[encoding]}）を使ってください。
            </p>
          )}
        </>
      )}
    </div>
  );
}
