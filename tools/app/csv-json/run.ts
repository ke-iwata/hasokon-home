/**
 * CSV ⇔ JSON 変換の1回分（Web Worker と、Worker が使えないときの画面側から呼ぶ）。
 * 受け取ったデータを変換して返すだけで、どこにも送らない。DOM に依存しない
 */
import {
  csvToJson,
  decodeCsvBytes,
  encodeOutput,
  jsonToCsv,
  renderJson,
  type CsvToJsonOptions,
  type CsvToJsonResult,
  type CsvWriteOptions,
  type EncodeResult,
  type InputCharset,
  type JsonFormat,
  type JsonToCsvResult,
  type OutputEncoding,
} from '@/lib/csv-json';

export type WorkerRequest =
  | {
      id: number;
      kind: 'csv2json';
      /** ファイルから読んだバイト列（貼り付けなら text） */
      bytes?: Uint8Array;
      text?: string;
      /** 省くと自動判別 */
      charset?: InputCharset;
      opts: CsvToJsonOptions;
      format: JsonFormat;
    }
  | {
      id: number;
      kind: 'json2csv';
      text: string;
      write: CsvWriteOptions;
      encoding: OutputEncoding;
    };

export type Csv2JsonSummary = Exclude<CsvToJsonResult, { ok: true }> | (Omit<Extract<CsvToJsonResult, { ok: true }>, 'records'> & { output: string });

export type WorkerResponse =
  | { id: number; type: 'progress'; fraction: number }
  | {
      id: number;
      type: 'csv2json';
      decoded: { charset: InputCharset; bom: boolean } | null;
      result: Csv2JsonSummary;
    }
  | { id: number; type: 'json2csv'; result: JsonToCsvResult; encoded: EncodeResult | null };

export function runRequest(req: WorkerRequest, progress?: (fraction: number) => void): WorkerResponse {
  if (req.kind === 'csv2json') {
    let text = req.text ?? '';
    let decoded: { charset: InputCharset; bom: boolean } | null = null;
    if (req.bytes) {
      const d = decodeCsvBytes(req.bytes, req.charset);
      text = d.text;
      decoded = { charset: d.charset, bom: d.bom };
    }
    const r = csvToJson(text, req.opts, progress);
    if (!r.ok) return { id: req.id, type: 'csv2json', decoded, result: r };
    const { records, ...rest } = r;
    return { id: req.id, type: 'csv2json', decoded, result: { ...rest, output: renderJson(records, req.format) } };
  }
  const result = jsonToCsv(req.text, req.write);
  const encoded = result.ok ? encodeOutput(result.text, req.encoding) : null;
  return { id: req.id, type: 'json2csv', result, encoded };
}
