/**
 * 足し算ナンプレの「新しい問題」を画面の外で作る Web Worker。
 * 読み込み方は囲碁（app/igo/cpu.worker.ts）と同じ `new Worker(new URL('./gen.worker.ts', import.meta.url))`。
 * 3秒（GENERATE_TIMEOUT_MS）を超えたら画面側がこの Worker を止め、問題集の問題に切り替える。
 */
import { generateKiller, type Difficulty, type KillerPuzzle } from '@/lib/tashizan-nanpre';

export interface GenRequest {
  id: number;
  difficulty: Difficulty;
}

export interface GenResponse {
  id: number;
  puzzle: KillerPuzzle;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<GenRequest>) => void) | null;
  postMessage(message: GenResponse): void;
};

ctx.onmessage = (e) => {
  const { id, difficulty } = e.data;
  ctx.postMessage({ id, puzzle: generateKiller(difficulty) });
};
