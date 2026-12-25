'use client';

/**
 * 足し算ナンプレ（キラー型）の画面。
 *
 * 仕様: docs/features/game-tashizan-nanpre.md
 *
 * 生成・判定・組み合わせは `lib/tashizan-nanpre.ts`（純関数）が持つ。ここは入力と描画だけ。
 * - 今日の1問は問題集から `dailyIndex(localDateKey())` 番を読む（日付は lib/daily.ts を通す）
 * - 「新しい問題」は Web Worker で作り、3秒を超えたら問題集の同じ難易度の問題に切り替える
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cageCombinations,
  cageEdges,
  cageIndexMap,
  colOf,
  comboStillPossible,
  dailyIndex,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  findKillerConflicts,
  formatCombo,
  generateKiller,
  GENERATE_TIMEOUT_MS,
  isKillerComplete,
  packIndexFor,
  rowOf,
  type Board,
  type Difficulty,
  type KillerPuzzle,
} from '@/lib/tashizan-nanpre';
import { loadPackPuzzle } from '@/lib/tashizan-nanpre/packs';
import { currentStreak, localDateKey, nextStreak } from '@/lib/daily';
import { trackToolUse } from '@/lib/analytics';
import { BestBadge, RecordStrip, useRecords, useStopwatch } from '@/app/_records/Records';
import { formatTime, type Improved } from '@/lib/records';
import type { GenResponse } from './gen.worker';

type Mode = Difficulty | 'daily';
const MODE_ORDER: readonly Mode[] = [...DIFFICULTY_ORDER, 'daily'];
const MODE_LABEL: Record<Mode, string> = {
  easy: DIFFICULTIES.easy.label,
  normal: DIFFICULTIES.normal.label,
  hard: DIFFICULTIES.hard.label,
  daily: '今日の1問',
};

interface Snapshot {
  board: Board;
  notes: number[];
}

interface Result {
  timeMs: number;
  improved: Improved;
  streak?: number;
}

const PEER_CACHE: number[][] = (() => {
  const out: number[][] = [];
  for (let i = 0; i < 81; i += 1) {
    const s: number[] = [];
    for (let j = 0; j < 81; j += 1) {
      if (i === j) continue;
      const sameBox =
        Math.floor(rowOf(i) / 3) === Math.floor(rowOf(j) / 3) && Math.floor(colOf(i) / 3) === Math.floor(colOf(j) / 3);
      if (rowOf(i) === rowOf(j) || colOf(i) === colOf(j) || sameBox) s.push(j);
    }
    out.push(s);
  }
  return out;
})();

export default function Game() {
  const [mode, setMode] = useState<Mode>('easy');
  const [puzzle, setPuzzle] = useState<KillerPuzzle | null>(null);
  const [board, setBoard] = useState<Board>([]);
  const [notes, setNotes] = useState<number[]>([]);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [memo, setMemo] = useState(false);
  const [showCombos, setShowCombos] = useState(false);
  const [today, setToday] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  const records = useRecords('tashizan-nanpre');
  const entry = records.entry(mode);
  const timer = useStopwatch();
  const counted = useRef(false);
  const notified = useRef(false);
  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);

  /** 3秒で問題集に切り替えるタイマー。Worker と一緒に止める（前の要求のタイマーが新しい Worker を止めないように） */
  const timeoutRef = useRef<number | null>(null);

  const stopWorker = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);
  useEffect(() => stopWorker, [stopWorker]);

  const begin = useCallback(
    (p: KillerPuzzle) => {
      setPuzzle(p);
      setBoard([...p.givens]);
      setNotes(new Array(81).fill(0));
      setHistory([]);
      setSelected(null);
      setResult(null);
      setShowCombos(false);
      counted.current = false;
      notified.current = false;
      timer.reset();
    },
    [timer],
  );

  const newGame = useCallback(
    (next: Mode, dateKey: string) => {
      stopWorker();
      const id = (requestId.current += 1);
      setPuzzle(null);
      const accept = (p: KillerPuzzle) => {
        if (requestId.current === id) begin(p);
      };
      const fromPack = (index: number) => {
        loadPackPuzzle(index).then(accept, () => {
          // 問題集が読めなければ、その場で作る（時間はかかっても遊べなくはしない）
          accept(generateKiller(next === 'daily' ? 'normal' : next));
        });
      };
      if (next === 'daily') {
        trackToolUse('tashizan-nanpre', 'daily');
        fromPack(dailyIndex(dateKey));
        return;
      }
      trackToolUse('tashizan-nanpre', `new-${next}`);
      let worker: Worker;
      try {
        worker = new Worker(new URL('./gen.worker.ts', import.meta.url));
      } catch {
        fromPack(packIndexFor(next));
        return;
      }
      workerRef.current = worker;
      timeoutRef.current = window.setTimeout(() => {
        // 3秒を超えたら問題集の別の問題に切り替える（仕様「生成の時間」）
        timeoutRef.current = null;
        stopWorker();
        fromPack(packIndexFor(next));
      }, GENERATE_TIMEOUT_MS);
      worker.onmessage = (e: MessageEvent<GenResponse>) => {
        stopWorker();
        accept(e.data.puzzle);
      };
      worker.onerror = () => {
        stopWorker();
        fromPack(packIndexFor(next));
      };
      worker.postMessage({ id, difficulty: next });
    },
    [begin, stopWorker],
  );

  // 生成はマウント後（静的書き出しのHTMLとブラウザで盤が食い違わないように）
  useEffect(() => {
    const key = localDateKey();
    setToday(key);
    newGame('easy', key);
    // 初回のみ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cageMap = useMemo(() => (puzzle ? cageIndexMap(puzzle.cages) : []), [puzzle]);
  const conflicts = useMemo(
    () => (puzzle && board.length ? findKillerConflicts(board, puzzle.cages) : null),
    [puzzle, board],
  );
  const done = puzzle !== null && board.length === 81 && isKillerComplete(board, puzzle.cages);

  useEffect(() => {
    if (!done || notified.current) return;
    notified.current = true;
    trackToolUse('tashizan-nanpre', 'clear');
    const timeMs = timer.stop();
    const clearedOn = mode === 'daily' ? today : undefined;
    const streak = mode === 'daily' ? nextStreak(entry.lastClearedOn, today, entry.streak) : undefined;
    const { improved } = records.finish({ outcome: 'win', timeMs, clearedOn }, mode);
    setResult({ timeMs, improved, streak });
  }, [done, mode, today, records, timer, entry]);

  const input = useCallback(
    (value: number) => {
      if (selected === null || !puzzle || done) return;
      if (puzzle.givens[selected] !== 0) return; // 最初から入っている数字は変えられない
      if (memo && value !== 0 && board[selected] !== 0) return; // 数字の入ったマスにはメモを書かない
      if (!counted.current) {
        counted.current = true;
        records.start(mode);
      }
      timer.begin();
      setHistory((h) => [...h, { board, notes }]);
      if (memo && value !== 0) {
        setNotes((n) => n.map((m, i) => (i === selected ? m ^ (1 << value) : m)));
        return;
      }
      setBoard((b) => b.map((v, i) => (i === selected ? value : v)));
      setNotes((n) =>
        n.map((m, i) => {
          if (i === selected) return 0;
          // 置いた数字は、同じ行・列・ブロックのメモから消す
          if (value !== 0 && PEER_CACHE[selected].includes(i)) return m & ~(1 << value);
          return m;
        }),
      );
    },
    [selected, puzzle, done, memo, board, notes, records, mode, timer],
  );

  const undo = useCallback(() => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setBoard(last.board);
    setNotes(last.notes);
    setHistory(history.slice(0, -1));
  }, [history]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'm' || e.key === 'M') {
        setMemo((m) => !m);
        return;
      }
      if (selected === null) return;
      if (e.key >= '1' && e.key <= '9') input(Number(e.key));
      else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') input(0);
      else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const r = rowOf(selected);
        const c = colOf(selected);
        const next =
          e.key === 'ArrowUp'
            ? ((r + 8) % 9) * 9 + c
            : e.key === 'ArrowDown'
              ? ((r + 1) % 9) * 9 + c
              : e.key === 'ArrowLeft'
                ? r * 9 + ((c + 8) % 9)
                : r * 9 + ((c + 1) % 9);
        setSelected(next);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, input]);

  const difficulty: Difficulty = puzzle?.difficulty ?? (mode === 'daily' ? 'normal' : mode);
  const combosAlways = DIFFICULTIES[difficulty].combosAlways;
  const combosVisible = combosAlways || showCombos;

  // 組み合わせの帯（選んだマスのケージ）
  const comboBand = (() => {
    if (!puzzle || selected === null) return <span className="tn-combo-hint">ケージのマスを選ぶと、作れる数字の組み合わせが出ます</span>;
    if (!combosVisible) return <span className="tn-combo-hint">「組み合わせ」を押すと表示します</span>;
    const cage = puzzle.cages[cageMap[selected]];
    const placed = cage.cells.map((c) => board[c]).filter((v) => v !== 0);
    const list = cageCombinations(cage.cells.length, cage.sum);
    return (
      <>
        <span className="tn-combo-head">
          {cage.cells.length}マスで{cage.sum}：
        </span>
        {list.map((combo) => (
          <span
            key={combo.join('')}
            className={comboStillPossible(combo, placed) ? 'tn-combo' : 'tn-combo out'}
          >
            {formatCombo(combo)}
          </span>
        ))}
      </>
    );
  })();

  const streakNow = currentStreak(entry.lastClearedOn, today, entry.streak);
  const selectedValue = selected !== null && board.length ? board[selected] : 0;

  return (
    <div className="card tn-game">
      <div className="btn-row">
        <div className="seg" role="group" aria-label="難易度">
          {MODE_ORDER.map((m) => (
            <button
              key={m}
              type="button"
              className={m === mode ? 'active' : ''}
              aria-pressed={m === mode}
              onClick={() => {
                setMode(m);
                newGame(m, today);
              }}
            >
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={() => newGame(mode, today)}>
          {mode === 'daily' ? 'やり直す' : '新しい問題'}
        </button>
      </div>

      <RecordStrip
        items={[
          ...(entry.bestTimeMs ? [{ label: `${MODE_LABEL[mode]}のベスト`, value: formatTime(entry.bestTimeMs) }] : []),
          ...(entry.wins ? [{ label: 'クリア', value: `${entry.wins}回` }] : []),
          ...(mode === 'daily' && streakNow > 0 ? [{ label: '連続', value: `${streakNow}日` }] : []),
        ]}
      />

      {done ? (
        <p className="status-bar" style={{ color: 'var(--ok)', fontWeight: 700 }}>
          🎉 クリア！タイム: {formatTime(result?.timeMs ?? timer.ms)}
          {mode === 'daily' && result?.streak ? `　連続${result.streak}日` : ''}
          <BestBadge improved={result?.improved ?? null} />
        </p>
      ) : (
        <p className="status-bar">
          <span>
            {mode === 'daily' && today && puzzle ? `${today} の1問（${DIFFICULTIES[puzzle.difficulty].label}）` : ''}
            {mode !== 'daily' ? '点線のケージの合計に合わせて1〜9を入れる' : ''}
          </span>
          <span>⏱ {formatTime(timer.ms)}</span>
        </p>
      )}

      {puzzle === null || board.length !== 81 ? (
        <div className="tn-loading">問題を用意しています…</div>
      ) : (
        <div className="tn-board" role="grid" aria-label="足し算ナンプレの盤面">
          {board.map((v, i) => {
            const k = cageMap[i];
            const cage = puzzle.cages[k];
            const isFirst = cage.cells[0] === i;
            const edge = cageEdges(cageMap, i);
            const given = puzzle.givens[i] !== 0;
            const badCage = conflicts?.cages.has(k) ?? false;
            const inSelectedCage = selected !== null && cageMap[selected] === k;
            const cls = [
              'tn-cell',
              rowOf(i) % 3 === 0 && i >= 9 ? 'row-sep' : '',
              given ? 'given' : '',
              selected === i ? 'selected' : inSelectedCage ? 'in-cage' : '',
              v !== 0 && v === selectedValue && selected !== i ? 'same-number' : '',
              conflicts?.cells.has(i) ? 'conflict' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const cageCls = [
              'tn-cage',
              edge.top ? 'ct' : '',
              edge.right ? 'cr' : '',
              edge.bottom ? 'cb' : '',
              edge.left ? 'cl' : '',
              badCage ? 'bad' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={i}
                type="button"
                className={cls}
                onClick={() => setSelected(i)}
                aria-label={`${rowOf(i) + 1}行${colOf(i) + 1}列 ${v || '空欄'}${isFirst ? `（ケージの合計${cage.sum}・${cage.cells.length}マス）` : ''}`}
              >
                <span className={cageCls} aria-hidden="true" />
                {isFirst && (
                  <span className={badCage ? 'tn-sum bad' : 'tn-sum'} aria-hidden="true">
                    {cage.sum}
                  </span>
                )}
                {v !== 0 ? (
                  <span className="tn-val">{v}</span>
                ) : notes[i] ? (
                  <span className={isFirst ? 'tn-memo has-sum' : 'tn-memo'} aria-hidden="true">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                      <span key={n}>{notes[i] & (1 << n) ? n : ''}</span>
                    ))}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}

      {/* 組み合わせの帯。何も選んでいなくても高さを確保する（盤を動かさない） */}
      <div className="tn-combos" aria-live="polite">
        {comboBand}
      </div>

      <div className="np-pad tn-pad">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <button key={n} type="button" onClick={() => input(n)}>
            {n}
          </button>
        ))}
        <button type="button" onClick={() => input(0)} aria-label="消す">
          ⌫
        </button>
      </div>

      <div className="btn-row tn-actions">
        <button
          type="button"
          className={memo ? 'btn active' : 'btn'}
          aria-pressed={memo}
          onClick={() => setMemo((m) => !m)}
        >
          {memo ? 'メモ中' : 'メモ'}
        </button>
        <button type="button" className="btn" onClick={undo} disabled={history.length === 0}>
          元に戻す
        </button>
        <button
          type="button"
          className={!combosAlways && showCombos ? 'btn active' : 'btn'}
          aria-pressed={combosVisible}
          disabled={combosAlways}
          title={combosAlways ? 'この難易度では常に表示しています' : undefined}
          onClick={() => {
            if (!showCombos) trackToolUse('tashizan-nanpre', 'hint-combo');
            setShowCombos((s) => !s);
          }}
        >
          {/* かんたん・ふつうは常に表示しているので押せない（文言は変えず、幅を揃えて1段に収める） */}
          組み合わせ
        </button>
      </div>
    </div>
  );
}
