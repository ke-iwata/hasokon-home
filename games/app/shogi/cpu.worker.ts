/**
 * 将棋の CPU の探索を画面の外で回す Web Worker（docs/features/game-shogi.md「CPU」：画面は固めない）。
 * 読み込み方は囲碁（app/igo/cpu.worker.ts）と同じ `new Worker(new URL('./cpu.worker.ts', import.meta.url))`。
 * 評価と探索は `lib/shogi.ts` の純関数 `chooseMove`。
 */
import { chooseMove, type CpuRequest } from '@/lib/shogi';

export interface WorkerRequest {
  id: number;
  req: CpuRequest;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: unknown): void;
};

ctx.onmessage = (e) => {
  const { id, req } = e.data;
  ctx.postMessage({ id, result: chooseMove(req) });
};
