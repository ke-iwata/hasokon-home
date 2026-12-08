/**
 * CSV ⇔ JSON 変換を画面の外で回す Web Worker（仕様「共通」：10MB / 10 万行まで固まらない）。
 * 受け取ったデータはこの中で変換して返すだけで、どこにも送らない。
 */
import { runRequest, type WorkerRequest } from '@/app/csv-json/run';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: unknown): void;
};

ctx.onmessage = (e) => {
  const req = e.data;
  ctx.postMessage(runRequest(req, (fraction) => ctx.postMessage({ id: req.id, type: 'progress', fraction })));
};
