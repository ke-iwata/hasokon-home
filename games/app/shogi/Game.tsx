'use client';

/**
 * 将棋（CPU 対戦）の画面。
 *
 * 仕様: docs/features/game-shogi.md
 *
 * 指し手の判定（二歩・打ち歩詰め・行き所の無い駒・自玉の王手放置）は詰将棋と同じ `lib/tsume-shogi.ts`、
 * 初期配置・千日手・持将棋・棋譜・CPU は `lib/shogi.ts`（純関数）が持つ。ここは**入力と描画だけ**。
 * CPU の探索は Web Worker（./cpu.worker.ts）で回し、画面は固めない（使えない環境ではその場で計算する）。
 *
 * 操作：① 駒をタップ → 動ける先が光る → 先をタップ。持ち駒は駒台のボタンから。
 * ② 盤の駒はドラッグでも動かせる（`ShogiBoard` の `canDrag` / `onDrop`）。
 *
 * 表示の出し分けは局面（`phase`：idle / me / promote / cpu / over）で決める（画面の約束 7）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  candidateMoves,
  canClaimJishogi,
  chooseMove,
  endEvent,
  firstTurn,
  gameEnd,
  HAND_ORDER,
  HANDICAP_ORDER,
  HANDICAPS,
  HARD_THINK_MS,
  humanSideFor,
  illegalReason,
  initialBoard,
  kifText,
  kingSquare,
  LEVELS,
  nextPly,
  opponent,
  outcomeFor,
  PIECE_CHAR,
  PIECE_NAME,
  promotionChoice,
  recordVariant,
  SHOGI_ILLEGAL_MESSAGE,
  startPly,
  toLabel,
  type CpuRequest,
  type CpuResult,
  type GameEnd,
  type Handicap,
  type HandPiece,
  type KifEnd,
  type Level,
  type Move,
  type Outcome,
  type Ply,
  type Side,
} from '@/lib/shogi';
import { winRate } from '@/lib/records';
import { trackToolUse } from '@/lib/analytics';
import { RecordStrip, useRecords } from '@/app/_records/Records';
import { CpuSpeedSeg, delayFor, readCpuSpeed, writeCpuSpeed, type CpuSpeed } from '@/app/_cpu/CpuSpeed';
import { StartGate } from '@/app/_cpu/StartGate';
import { ShogiBoard, type ShogiPiece } from '@/app/_shogi/ShogiBoard';

const SLUG = 'shogi';

/** 設定は覚えておく（遊んだ記録ではないので `lib/records.ts` には入れない。チェスと同じ） */
const LEVEL_KEY = `${SLUG}:level`;
const SIDE_KEY = `${SLUG}:side`;
const HANDICAP_KEY = `${SLUG}:handicap`;

function readSetting(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSetting(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 覚えられなくても、その対局は普通に遊べる
  }
}

/** CPU が考えているように見せる最短の間（ms、「ふつう」のとき）。倍率は app/_cpu/CpuSpeed.tsx */
const THINK_DELAY = 420;

type Phase = 'idle' | 'me' | 'promote' | 'cpu' | 'over';
type Selection = { kind: 'cell'; at: number } | { kind: 'hand'; piece: HandPiece } | null;

const SIDE_LABEL: Record<Side, string> = { A: '先手（▲）', D: '後手（△）' };

function createWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./cpu.worker.ts', import.meta.url));
  } catch {
    return null;
  }
}

function freshHistory(handicap: Handicap): Ply[] {
  return [startPly(initialBoard(handicap), firstTurn(handicap))];
}

export default function Game() {
  const [level, setLevel] = useState<Level>('normal');
  const [chosenSide, setChosenSide] = useState<Side>('A');
  const [handicap, setHandicap] = useState<Handicap>('hirate');
  const [speed, setSpeed] = useState<CpuSpeed>('normal');
  const [ready, setReady] = useState(false);
  const [history, setHistory] = useState<Ply[]>(() => freshHistory('hirate'));
  const [begun, setBegun] = useState(false);
  const [resigned, setResigned] = useState(false);
  const [jishogi, setJishogi] = useState(false);
  const [undoUsed, setUndoUsed] = useState(false);
  const [sel, setSel] = useState<Selection>(null);
  const [promo, setPromo] = useState<{ from: number; to: number; piece: Move['piece'] } | null>(null);
  const [note, setNote] = useState('');
  const [cursor, setCursor] = useState(58);
  const [copied, setCopied] = useState(false);

  const records = useRecords(SLUG);
  const variant = recordVariant(level, handicap);
  const entry = records.entry(variant);
  const settled = useRef(false);
  const startedRec = useRef(false);
  const firstMoveSent = useRef(false);
  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);
  const kifuRef = useRef<HTMLOListElement>(null);

  const human = humanSideFor(handicap, chosenSide);
  const cpuSide = opponent(human);
  const current = history[history.length - 1];
  const board = current.board;
  const end: GameEnd | null = useMemo(() => gameEnd(history), [history]);

  const phase: Phase = !begun
    ? 'idle'
    : resigned || jishogi || end
      ? 'over'
      : promo
        ? 'promote'
        : current.turn === human
          ? 'me'
          : 'cpu';

  // ---------------------------------------------------------------- 始め方

  const newGame = useCallback((nextLevel: Level, nextHandicap: Handicap, side: Side) => {
    reqId.current++;
    setHistory(freshHistory(nextHandicap));
    setBegun(false);
    setResigned(false);
    setJishogi(false);
    setUndoUsed(false);
    setSel(null);
    setPromo(null);
    setNote('');
    setCopied(false);
    settled.current = false;
    startedRec.current = false;
    trackToolUse(SLUG, `new-${nextLevel}-${nextHandicap === 'hirate' ? (side === 'A' ? 'sente' : 'gote') : nextHandicap}`);
  }, []);

  useEffect(() => {
    const l = readSetting(LEVEL_KEY);
    const nextLevel: Level = l === 'easy' || l === 'hard' ? l : 'normal';
    const h = readSetting(HANDICAP_KEY) as Handicap | null;
    const nextHandicap: Handicap = h && HANDICAP_ORDER.includes(h) ? h : 'hirate';
    setLevel(nextLevel);
    setChosenSide(readSetting(SIDE_KEY) === 'D' ? 'D' : 'A');
    setHandicap(nextHandicap);
    setHistory(freshHistory(nextHandicap));
    setSpeed(readCpuSpeed(SLUG));
    setReady(true);
    workerRef.current = createWorker();
    return () => workerRef.current?.terminate();
  }, []);

  const changeLevel = (next: Level) => {
    setLevel(next);
    writeSetting(LEVEL_KEY, next);
    newGame(next, handicap, chosenSide);
  };

  const changeSide = (next: Side) => {
    if (handicap !== 'hirate') return;
    setChosenSide(next);
    writeSetting(SIDE_KEY, next);
    newGame(level, handicap, next);
  };

  const changeHandicap = (next: Handicap) => {
    setHandicap(next);
    writeSetting(HANDICAP_KEY, next);
    newGame(level, next, chosenSide);
  };

  // ---------------------------------------------------------------- 指す

  const push = useCallback((move: Move) => {
    setHistory((h) => [...h, nextPly(h[h.length - 1], move)]);
  }, []);

  const commit = useCallback(
    (move: Move) => {
      setSel(null);
      setPromo(null);
      setNote('');
      if (!firstMoveSent.current) {
        firstMoveSent.current = true;
        trackToolUse(SLUG, 'first-move');
      }
      if (!startedRec.current) {
        startedRec.current = true;
        records.start(variant);
      }
      push(move);
    },
    [push, records, variant],
  );

  // ---------------------------------------------------------------- CPU の手番

  useEffect(() => {
    if (!ready || phase !== 'cpu') return;
    const id = ++reqId.current;
    const counts = new Map<string, number>();
    for (const p of history) counts.set(p.key, (counts.get(p.key) ?? 0) + 1);
    const cpuMoved = history.some((p, i) => i > 0 && history[i - 1].turn === cpuSide);
    const req: CpuRequest = {
      board: current.board,
      turn: current.turn,
      level,
      seed: Math.floor(Math.random() * 0x7fffffff),
      thinkMs: delayFor(HARD_THINK_MS, speed),
      opening: handicap === 'hirate' && !cpuMoved,
      repeatKeys: [...counts].filter(([, n]) => n >= 3).map(([k]) => k),
    };
    const startedAt = Date.now();
    let timer: number | undefined;
    const done = (result: CpuResult) => {
      if (id !== reqId.current) return;
      const wait = Math.max(0, delayFor(THINK_DELAY, speed) - (Date.now() - startedAt));
      timer = window.setTimeout(() => {
        if (id !== reqId.current || !result.move) return;
        push(result.move);
      }, wait);
    };
    const worker = workerRef.current;
    let onMessage: ((e: MessageEvent<{ id: number; result: CpuResult }>) => void) | null = null;
    if (worker) {
      onMessage = (e) => {
        if (e.data.id === id) done(e.data.result);
      };
      worker.addEventListener('message', onMessage);
      worker.postMessage({ id, req });
    } else {
      // Worker が使えない環境：いったん描画させてからその場で計算する
      timer = window.setTimeout(() => done(chooseMove(req)), 30);
    }
    return () => {
      if (worker && onMessage) worker.removeEventListener('message', onMessage);
      if (timer) window.clearTimeout(timer);
    };
    // 局面（current）が変わったら読み直す。history は current と一緒に変わる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, phase, current, level, speed, handicap, cpuSide, push]);

  // ---------------------------------------------------------------- 終局の記録

  const humanMoves = useMemo(
    () => history.filter((p, i) => i > 0 && history[i - 1].turn === human).length,
    [history, human],
  );
  const outcome: Outcome | null =
    phase !== 'over' ? null : resigned ? 'loss' : jishogi ? 'draw' : end ? outcomeFor(end.loser, human) : null;

  useEffect(() => {
    if (outcome === null || settled.current) return;
    settled.current = true;
    trackToolUse(SLUG, endEvent(outcome, level, undoUsed, jishogi));
    // 「1 手もどす」を 1 回でも使った対局は記録に付けない（チェスと同じ約束）
    if (!undoUsed) records.finish(outcome === 'win' ? { outcome, moves: humanMoves } : { outcome }, variant);
  }, [outcome, level, undoUsed, jishogi, humanMoves, records, variant]);

  // ---------------------------------------------------------------- 入力

  const cands = useMemo(() => (phase === 'me' ? candidateMoves(board, human) : []), [phase, board, human]);

  const targetsOf = useCallback(
    (s: Selection): Set<number> => {
      if (!s) return new Set();
      return new Set(
        cands
          .filter((m) => (s.kind === 'cell' ? m.from === s.at : m.from === null && m.piece === s.piece))
          .map((m) => m.to),
      );
    },
    [cands],
  );
  const targets = useMemo(() => targetsOf(sel), [sel, targetsOf]);

  const own = (i: number) => board.cells[i]?.side === human;

  /** 指せるか確かめて指す。指せなければ理由の 1 行を出す（反則は負けにしない） */
  const tryPlay = useCallback(
    (move: Move) => {
      const reason = illegalReason(board, move, human);
      if (reason) {
        setNote(SHOGI_ILLEGAL_MESSAGE[reason]);
        setSel(null);
        return;
      }
      commit(move);
    },
    [board, human, commit],
  );

  /** 選んでいる駒を `to` へ。成れるときは 2 択を出す（強制で成るときは出さずに成る） */
  const act = useCallback(
    (s: Exclude<Selection, null>, to: number) => {
      if (s.kind === 'hand') {
        tryPlay({ from: null, to, piece: s.piece, promote: false });
        return;
      }
      const piece = board.cells[s.at]?.piece;
      if (!piece) return;
      const choice = promotionChoice(board, s.at, to, human);
      if (choice === 'choose') {
        const base = { from: s.at, to, piece };
        const canPromote = illegalReason(board, { ...base, promote: true }, human) === null;
        const canStay = illegalReason(board, { ...base, promote: false }, human) === null;
        if (canPromote && canStay) {
          setPromo(base);
          setSel(s);
          return;
        }
        tryPlay({ ...base, promote: canPromote });
        return;
      }
      tryPlay({ from: s.at, to, piece, promote: choice === 'forced' });
    },
    [board, human, tryPlay],
  );

  const onCell = (i: number) => {
    setCursor(i);
    if (phase !== 'me') return;
    if (sel && targets.has(i)) {
      act(sel, i);
      return;
    }
    if (own(i)) {
      setNote('');
      setSel(sel?.kind === 'cell' && sel.at === i ? null : { kind: 'cell', at: i });
      return;
    }
    // 光っていない先：自玉の王手放置や行き所の無い駒への打ちなら、なぜ指せないかを出す
    if (sel) {
      if (sel.kind === 'hand' && !board.cells[i]) {
        const reason = illegalReason(board, { from: null, to: i, piece: sel.piece, promote: false }, human);
        if (reason && reason !== 'not-a-move') setNote(SHOGI_ILLEGAL_MESSAGE[reason]);
      } else if (sel.kind === 'cell') {
        const piece = board.cells[sel.at]?.piece;
        if (piece) {
          const reasons = [false, true].map((promote) => illegalReason(board, { from: sel.at, to: i, piece, promote }, human));
          if (reasons.includes('self-check')) setNote(SHOGI_ILLEGAL_MESSAGE['self-check']);
        }
      }
    }
    setSel(null);
  };

  const onHand = (p: HandPiece) => {
    if (phase !== 'me') return;
    setNote('');
    setSel(sel?.kind === 'hand' && sel.piece === p ? null : { kind: 'hand', piece: p });
  };

  const onDrop = (from: number, to: number | null) => {
    if (phase !== 'me') return;
    const s: Selection = { kind: 'cell', at: from };
    if (to === null || to === from) {
      setSel(s);
      return;
    }
    if (targetsOf(s).has(to)) act(s, to);
    else setSel(s); // 動ける先以外に落とすと元に戻る（選んだままにして、続けてタップでも指せる）
  };

  // ---------------------------------------------------------------- 1 手もどす・投了・持将棋

  /** 戻り先：いまより前で、自分の番だった最後の局面 */
  const undoTarget = useMemo(() => {
    for (let i = history.length - 2; i >= 0; i--) if (history[i].turn === human) return i;
    return null;
  }, [history, human]);
  // CPU の思考中と成りの選択中は押せない
  const canUndo = (phase === 'me' || phase === 'over') && undoTarget !== null;

  const undo = () => {
    if (!canUndo || undoTarget === null) return;
    reqId.current++;
    setHistory((h) => h.slice(0, undoTarget + 1));
    setUndoUsed(true);
    setResigned(false);
    setJishogi(false);
    setSel(null);
    setNote('');
    settled.current = false;
    trackToolUse(SLUG, 'undo');
  };

  const resign = () => {
    if (phase !== 'me') return;
    setResigned(true);
    setSel(null);
  };

  const jishogiAvailable = phase === 'me' && canClaimJishogi(board);

  // ---------------------------------------------------------------- 棋譜

  const kifEnd: { kind: KifEnd; loser: Side | null } | null =
    phase !== 'over'
      ? null
      : resigned
        ? { kind: 'resign', loser: human }
        : jishogi
          ? { kind: 'jishogi', loser: null }
          : end
            ? { kind: end.kind, loser: end.loser }
            : null;

  const copyKif = async () => {
    const cpuName = `CPU（${LEVELS[level].label}）`;
    const text = kifText({
      handicap,
      names: human === 'A' ? { A: 'あなた', D: cpuName } : { A: cpuName, D: 'あなた' },
      history,
      end: kifEnd,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      trackToolUse(SLUG, 'kif-copy');
    } catch {
      setCopied(false);
    }
  };

  useEffect(() => {
    setCopied(false);
    const el = kifuRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history.length]);

  // ---------------------------------------------------------------- 描画の材料

  const lastMove = current.move;
  const checkSq = current.check ? kingSquare(board, current.turn) : -1;
  const cells: (ShogiPiece | null)[] = board.cells.map((s) =>
    s
      ? {
          char: s.piece === 'K' && s.side === 'D' ? '王' : PIECE_CHAR[s.piece],
          flip: s.side !== human,
          className: s.piece.startsWith('+') ? 'promoted' : undefined,
        }
      : null,
  );

  const handFor = (side: Side) => (side === 'A' ? board.attackerHand : board.defenderHand);
  const myHand = handFor(human);
  const theirHand = handFor(cpuSide);
  const theirText = HAND_ORDER.filter((p) => theirHand[p] > 0)
    .map((p) => `${PIECE_CHAR[p]}${theirHand[p] > 1 ? theirHand[p] : ''}`)
    .join(' ');

  const lastLabel = current.label;
  let message = '';
  if (phase === 'idle') {
    message =
      handicap !== 'hirate'
        ? `スタートを押すと上手（CPU）が${HANDICAPS[handicap].label}で指し始めます`
        : human === 'A'
          ? 'スタートを押すと始まります。駒をタップすると動ける先が光ります'
          : 'スタートを押すと CPU（先手）が指し始めます';
  } else if (phase === 'cpu') {
    message = 'CPUが考えています…';
  } else if (phase === 'promote') {
    message = '成りますか？';
  } else if (phase === 'me') {
    const prefix = lastLabel ? `CPU：${lastLabel}　` : '';
    message = current.check ? `${prefix}王手！ 玉を守ってください` : `${prefix}あなたの番です`;
  } else {
    const undoNote = undoUsed ? '（もどしを使ったので記録には残りません）' : '';
    if (resigned) message = `投了しました。あなたの負けです${undoNote}`;
    else if (jishogi) message = `持将棋で引き分けです${undoNote}`;
    else if (end?.kind === 'mate') {
      message =
        outcome === 'win'
          ? `🎉 詰み！ あなたの勝ちです（${humanMoves}手）${undoNote}`
          : `詰みです（${lastLabel}）。あなたの負けです${undoNote}`;
    } else if (end?.kind === 'perpetual-check') {
      message =
        outcome === 'win'
          ? `連続王手の千日手で、CPUの反則負け。あなたの勝ちです${undoNote}`
          : `連続王手の千日手で、あなたの反則負けです${undoNote}`;
    } else if (end?.kind === 'sennichite') message = `千日手（同じ局面が4回）で引き分けです${undoNote}`;
  }

  const recordItems = [
    {
      label: `${LEVELS[level].label}${handicap === 'hirate' ? '' : `・${HANDICAPS[handicap].label}`}との戦績`,
      value: `${entry.wins ?? 0}勝 ${entry.losses ?? 0}敗 ${entry.draws ?? 0}分`,
    },
    { label: '勝率', value: winRate(entry) === null ? '—' : `${winRate(entry)}%` },
  ];

  const kifu = history.slice(1).map((p) => p.label);

  return (
    <div className="card shg-game">
      <div className="btn-row">
        <div className="seg" role="group" aria-label="CPUの強さ">
          {(Object.keys(LEVELS) as Level[]).map((l) => (
            <button
              key={l}
              type="button"
              className={l === level ? 'active' : ''}
              aria-pressed={l === level}
              onClick={() => changeLevel(l)}
            >
              {LEVELS[l].label}
            </button>
          ))}
        </div>
        {/* 駒落ちを選んだら、プレイヤーは必ず下手。先手・後手はグレーにして押せなくする */}
        <div className="seg" role="group" aria-label="自分の手番">
          {(['A', 'D'] as Side[]).map((s) => (
            <button
              key={s}
              type="button"
              className={handicap === 'hirate' && s === chosenSide ? 'active' : ''}
              aria-pressed={handicap === 'hirate' && s === chosenSide}
              aria-label={SIDE_LABEL[s]}
              disabled={handicap !== 'hirate'}
              onClick={() => changeSide(s)}
            >
              {s === 'A' ? '先手' : '後手'}
            </button>
          ))}
        </div>
        <label className="shg-handicap">
          <span>手合割</span>
          <select value={handicap} onChange={(e) => changeHandicap(e.target.value as Handicap)} aria-label="手合割（駒落ち）">
            {HANDICAP_ORDER.map((h) => (
              <option key={h} value={h}>
                {HANDICAPS[h].label}
                {h === 'hirate' ? '' : '（CPUが上手）'}
              </option>
            ))}
          </select>
        </label>
        <CpuSpeedSeg
          value={speed}
          onChange={(next) => {
            setSpeed(next);
            writeCpuSpeed(SLUG, next);
          }}
        />
      </div>

      <RecordStrip items={recordItems} />

      {/* 相手の駒台（盤の上）。高さは固定 */}
      <p className="shg-stand shg-stand-them" aria-label="CPUの持ち駒">
        <span className="ts-hand-label">CPUの持ち駒</span> {theirText || 'なし'}
      </p>

      <div className="ts-board-wrap">
        <StartGate show={phase === 'idle' && ready} onStart={() => setBegun(true)}>
          <ShogiBoard
            ariaLabel={`将棋の盤面（${human === 'A' ? '先手' : '後手'}が下）。矢印キーでマスを移動、Enterで選択`}
            className="shg-board"
            cells={cells}
            flip={human === 'D'}
            pentagon
            cellClass={(i) =>
              [
                sel?.kind === 'cell' && sel.at === i ? 'selected' : '',
                targets.has(i) && board.cells[i] ? 'target' : '',
                lastMove && (lastMove.to === i || lastMove.from === i) ? 'moved' : '',
                i === checkSq ? 'shg-check' : '',
              ]
                .filter(Boolean)
                .join(' ')
            }
            dots={targets}
            cursor={cursor}
            onCursor={setCursor}
            onCell={onCell}
            onEscape={() => {
              setSel(null);
              setPromo(null);
            }}
            canDrag={(i) => phase === 'me' && own(i)}
            onDrop={onDrop}
          />
        </StartGate>

        {phase === 'promote' && promo ? (
          <div
            className="ts-promote"
            role="dialog"
            aria-label="成りますか（盤の空いた所を押すか Esc で取り消し）"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPromo(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setPromo(null);
            }}
          >
            <button type="button" className="btn btn-primary" onClick={() => tryPlay({ ...promo, promote: true })}>
              成る
            </button>
            <button type="button" className="btn" onClick={() => tryPlay({ ...promo, promote: false })}>
              成らない
            </button>
          </div>
        ) : null}
      </div>

      {/* 自分の駒台（盤の下）。押す先は 44px を割らない。空でも枠は置く（盤の下がずれない） */}
      <div className="ts-hand-a shg-stand-me" role="group" aria-label="あなたの持ち駒">
        <span className="ts-hand-label">持ち駒</span>
        {HAND_ORDER.some((p) => myHand[p] > 0) ? (
          HAND_ORDER.filter((p) => myHand[p] > 0).map((p) => (
            <button
              key={p}
              type="button"
              className={`ts-hand-btn${sel?.kind === 'hand' && sel.piece === p ? ' selected' : ''}`}
              aria-pressed={sel?.kind === 'hand' && sel.piece === p}
              aria-label={`持ち駒の${PIECE_NAME[p]}（${myHand[p]}枚）`}
              disabled={phase !== 'me'}
              onClick={() => onHand(p)}
            >
              {PIECE_CHAR[p]}
              {myHand[p] > 1 ? <small>×{myHand[p]}</small> : null}
            </button>
          ))
        ) : (
          <span className="ts-hand-none">なし</span>
        )}
      </div>

      <p
        className="result-row"
        style={{
          color:
            phase === 'over' && outcome === 'win'
              ? 'var(--ok)'
              : current.check && phase === 'me'
                ? 'var(--danger)'
                : 'var(--text)',
          fontWeight: phase === 'over' || (current.check && phase === 'me') ? 700 : 400,
        }}
        aria-live="polite"
      >
        {message}
      </p>

      {/* 反則の理由の 1 行。空でも枠は置く（画面の約束 1） */}
      <p className={`ts-note${note ? ' wrong' : ''}`} role="status">
        {note}
      </p>

      <div className="btn-row ts-actions">
        <button type="button" className="btn" onClick={undo} disabled={!canUndo}>
          ↩ 1手もどす
        </button>
        <button type="button" className="btn" onClick={resign} disabled={phase !== 'me'}>
          投了
        </button>
        {jishogiAvailable ? (
          <button type="button" className="btn" onClick={() => setJishogi(true)}>
            持将棋（引き分け）にする
          </button>
        ) : null}
        <button type="button" className="btn" onClick={() => newGame(level, handicap, chosenSide)}>
          はじめから
        </button>
      </div>

      <div className="shg-kifu-box">
        <div className="shg-kifu-head">
          <span>棋譜（{HANDICAPS[handicap].label}）</span>
          <button type="button" className="btn" onClick={copyKif} disabled={kifu.length === 0}>
            {copied ? 'コピーしました' : '棋譜をコピー（KIF形式）'}
          </button>
        </div>
        <ol className="shg-kifu" ref={kifuRef} aria-label="棋譜">
          {kifu.length === 0 ? <li className="shg-kifu-empty">まだ指していません</li> : null}
          {kifu.map((k, i) => (
            <li key={i}>
              <span className="shg-kifu-n">{i + 1}</span>
              {k}
            </li>
          ))}
        </ol>
      </div>

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p>
          駒をタップすると、動ける先に点（取れる駒は枠）が出ます。行き先をタップするか、駒をドラッグして動かします。
          持ち駒は盤の下のボタンを押してから、打つマスをタップします。直前の手のマスは色づけし、王手されている玉は赤く縁取ります。
          二歩・打ち歩詰め・行き所の無い駒・自分の玉が取られる手は指せず、盤の下に理由が出ます。
          「1手もどす」は自分の手とCPUの手を1組戻します（何回でも使えますが、使った対局は戦績に残りません）。
          いまのカーソルのマス：{toLabel(cursor)}
        </p>
      </details>
    </div>
  );
}
