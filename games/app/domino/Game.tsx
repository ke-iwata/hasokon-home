'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_TARGET,
  drawTile,
  endsFor,
  endValues,
  gameWinner,
  isDouble,
  LEVELS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  MODES,
  mustDraw,
  mustPass,
  newGame,
  nextRound,
  passTurn,
  pipsOf,
  playableIds,
  playTile,
  TARGETS,
  tileName,
  type End,
  type GameState,
  type Level,
  type Mode,
  type Options,
  type Placed,
  type Target,
  type Tile,
} from '@/lib/domino';
import { cpuStep } from '@/lib/domino-cpu';
import { isDragDistance } from '@/lib/card-drag';
import { BestBadge, RecordStrip, useRecords } from '@/app/_records/Records';
import { StartGate } from '@/app/_cpu/StartGate';
import { trackToolUse } from '@/lib/analytics';
import type { Improved } from '@/lib/records';
import { CpuSpeedSeg, delayFor, readCpuSpeed, writeCpuSpeed, type CpuSpeed } from '@/app/_cpu/CpuSpeed';

/**
 * ドミノの画面。ロジックは `lib/domino.ts`・`lib/domino-cpu.ts`（純関数）にあり、ここは入力と描画だけ。
 * 仕様: docs/features/game-domino.md
 *
 * - 人の手番は時間切れにしない（WCAG 2.2.1）。CPU の速さが効くのは CPU の手番の間だけ
 * - 場の列は行ごとに向きを返して（蛇行させて）折り返す。牌の大きさは場の枠（高さ固定）に
 *   収まるように、列の長さから決める。場の牌は押さないので 44px を割ってよい
 * - 押すもの（手札・「ここ」・ボタン）は 44px 以上
 */

const SLUG = 'domino';
/** 遊ぶ人は常に 0 番 */
const HUMAN = 0;

const SEAT_NAMES: Record<number, string[]> = {
  2: ['あなた', 'CPU'],
  3: ['あなた', 'CPU 左', 'CPU 右'],
  4: ['あなた', 'CPU 左', 'CPU 正面', 'CPU 右'],
};

const LEVEL_KEY = 'domino:level';
const PLAYERS_KEY = 'domino:players';
const MODE_KEY = 'domino:mode';
const TARGET_KEY = 'domino:target';

/** CPU が 1 枚出すまでの間（ms、「ふつう」のとき） */
const THINK_MS = 900;
/** CPU が山から 1 枚引くごとの間 */
const DRAW_MS = 450;
/** CPU がパスするまでの間 */
const PASS_MS = 800;

/** 場の牌の大きさ（半面の一辺 px）の候補。大きいほうから試す */
const UNIT_SIZES = [30, 27, 24, 21, 18, 16, 14, 12, 10];
const ROW_GAP = 4;
const TILE_GAP = 2;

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
    // 覚えられなくても、その回は普通に遊べる
  }
}

function newSeed(): number {
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}

// ---------------------------------------------------------------- 牌の絵

/** 3×3 のどこに点を打つか（サイコロと同じ並び）。0 は点なし */
const PIP_SPOTS: Record<number, [number, number][]> = {
  0: [],
  1: [[1, 1]],
  2: [
    [0, 0],
    [2, 2],
  ],
  3: [
    [0, 0],
    [1, 1],
    [2, 2],
  ],
  4: [
    [0, 0],
    [2, 0],
    [0, 2],
    [2, 2],
  ],
  5: [
    [0, 0],
    [2, 0],
    [1, 1],
    [0, 2],
    [2, 2],
  ],
  6: [
    [0, 0],
    [0, 1],
    [0, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ],
};

/** 半面（100×100）の点 */
function Pips({ value, x, y }: { value: number; x: number; y: number }) {
  return (
    <>
      {PIP_SPOTS[value].map(([cx, cy], i) => (
        <circle key={i} className="dm-pip" cx={x + 22 + cx * 28} cy={y + 22 + cy * 28} r={9.5} />
      ))}
    </>
  );
}

/**
 * 牌の絵。`first` が左（縦なら上）、`second` が右（下）。
 * 色だけで目を区別しない（点の数で読める）
 */
function TileFace({ first, second, vertical }: { first: number; second: number; vertical: boolean }) {
  const w = vertical ? 100 : 200;
  const h = vertical ? 200 : 100;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="dm-face" aria-hidden="true" focusable="false">
      <rect className="dm-body" x={3} y={3} width={w - 6} height={h - 6} rx={14} />
      {vertical ? (
        <line className="dm-split" x1={14} y1={100} x2={86} y2={100} />
      ) : (
        <line className="dm-split" x1={100} y1={14} x2={100} y2={86} />
      )}
      <Pips value={first} x={0} y={0} />
      <Pips value={second} x={vertical ? 0 : 100} y={vertical ? 100 : 0} />
    </svg>
  );
}

// ---------------------------------------------------------------- 場の折り返し

interface Layout {
  unit: number;
  rows: Placed[][];
}

/** 牌の行方向の幅 */
const tileWidth = (p: Placed, unit: number) => (isDouble(p.tile) ? unit : unit * 2);

function packRows(line: readonly Placed[], unit: number, width: number): Placed[][] {
  const rows: Placed[][] = [];
  let row: Placed[] = [];
  let used = 0;
  for (const p of line) {
    const w = tileWidth(p, unit);
    if (row.length > 0 && used + TILE_GAP + w > width) {
      rows.push(row);
      row = [];
      used = 0;
    }
    used += (row.length > 0 ? TILE_GAP : 0) + w;
    row.push(p);
  }
  if (row.length > 0) rows.push(row);
  return rows;
}

/** 場の枠に収まるいちばん大きい牌の大きさと、その折り返し */
function layoutLine(line: readonly Placed[], width: number, height: number): Layout {
  for (const unit of UNIT_SIZES) {
    const rows = packRows(line, unit, width);
    const h = rows.length * (unit * 2) + Math.max(0, rows.length - 1) * ROW_GAP;
    if (h <= height) return { unit, rows };
  }
  const unit = UNIT_SIZES[UNIT_SIZES.length - 1];
  return { unit, rows: packRows(line, unit, width) };
}

// ---------------------------------------------------------------- 画面

interface Drag {
  id: number;
  x: number;
  y: number;
}

export default function Game() {
  const [level, setLevel] = useState<Level>('normal');
  const [options, setOptions] = useState<Options>({
    players: 2,
    mode: 'draw',
    target: DEFAULT_TARGET,
  });
  const [speed, setSpeed] = useState<CpuSpeed>('normal');
  const [game, setGame] = useState<GameState | null>(null);
  const [waiting, setWaiting] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [improved, setImproved] = useState<Improved | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [boardSize, setBoardSize] = useState({ w: 320, h: 180 });
  const boardRef = useRef<HTMLDivElement>(null);
  const press = useRef<{
    id: number;
    x: number;
    y: number;
    dragging: boolean;
  } | null>(null);
  const records = useRecords(SLUG);
  const variant = `${level}-${options.mode}`;
  const entry = records.entry(variant);
  const recordedRound = useRef(-1);
  const recordedGame = useRef(false);
  const started = useRef(false);

  const start = useCallback((opts: Options) => {
    started.current = false;
    recordedGame.current = false;
    recordedRound.current = -1;
    setSelected(null);
    setImproved(null);
    setWaiting(true);
    setGame(newGame(opts, newSeed()));
    trackToolUse(SLUG, 'new');
  }, []);

  // 設定を読んで最初のゲームを配る（静的書き出しの HTML と食い違わないようにマウント後）
  useEffect(() => {
    const lv = readSetting(LEVEL_KEY);
    const pl = Number(readSetting(PLAYERS_KEY));
    const md = readSetting(MODE_KEY);
    const tg = Number(readSetting(TARGET_KEY));
    const nextLevel: Level = lv === 'easy' || lv === 'strong' ? lv : 'normal';
    const opts: Options = {
      players: pl >= MIN_PLAYERS && pl <= MAX_PLAYERS ? pl : 2,
      mode: md === 'block' ? 'block' : 'draw',
      target: (TARGETS as readonly number[]).includes(tg) ? (tg as Target) : DEFAULT_TARGET,
    };
    setLevel(nextLevel);
    setOptions(opts);
    setSpeed(readCpuSpeed(SLUG));
    setGame(newGame(opts, newSeed()));
  }, []);

  // 場の枠の大きさを測る（牌の大きさを決めるため）
  useLayoutEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const measure = () => setBoardSize({ w: el.clientWidth - 8, h: el.clientHeight - 8 });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [game === null]);

  // CPU の手番（1 手ずつ間を置く）
  useEffect(() => {
    if (!game || waiting || game.phase !== 'playing' || game.turn === HUMAN) return;
    const ms = mustDraw(game, game.turn) ? DRAW_MS : mustPass(game, game.turn) ? PASS_MS : THINK_MS;
    const timer = window.setTimeout(
      () => {
        setGame((g) => (g && g.phase === 'playing' && g.turn !== HUMAN ? cpuStep(g, level) : g));
      },
      delayFor(ms, speed),
    );
    return () => window.clearTimeout(timer);
  }, [game, waiting, speed, level]);

  // 回の終わり・ゲームの終わりを記録する
  useEffect(() => {
    if (!game || game.phase === 'playing') return;
    if (recordedRound.current !== game.round) {
      recordedRound.current = game.round;
      trackToolUse(SLUG, 'round-end');
    }
    if (game.phase !== 'game-over' || recordedGame.current) return;
    recordedGame.current = true;
    if (!started.current) return;
    const win = gameWinner(game) === HUMAN;
    trackToolUse(SLUG, win ? 'win' : 'lose');
    const result = records.finish(
      win
        ? {
            outcome: 'win',
            score: game.scores[HUMAN],
            scoreTarget: game.options.target,
            countStreak: true,
          }
        : { outcome: 'loss', countStreak: true },
      `${level}-${game.options.mode}`,
    );
    setImproved(result.improved);
  }, [game, records, level]);

  const humanTurn = !!game && !waiting && game.phase === 'playing' && game.turn === HUMAN;
  const playable = useMemo(
    () => (game && humanTurn ? playableIds(game, HUMAN) : new Set<number>()),
    [game, humanTurn],
  );

  const layout = useMemo(
    () => layoutLine(game?.line ?? [], Math.max(80, boardSize.w), Math.max(60, boardSize.h)),
    [game?.line, boardSize],
  );

  if (!game) {
    return (
      <div className="card dm-game">
        <p className="df-msg">牌を混ぜています…</p>
      </div>
    );
  }

  const n = game.options.players;
  const names = SEAT_NAMES[n];
  const cpuSeats = names.map((_, i) => i).filter((i) => i !== HUMAN);
  const hand = game.hands[HUMAN];
  const ends = endValues(game.line);
  const playing = game.phase === 'playing';
  const needDraw = humanTurn && mustDraw(game, HUMAN);
  const needPass = humanTurn && mustPass(game, HUMAN);
  const selectedTile = selected !== null ? (hand.find((t) => t.id === selected) ?? null) : null;
  const choosing = humanTurn && selectedTile !== null && playable.has(selectedTile.id);
  const choiceEnds: End[] = choosing ? (endsFor(game.line, selectedTile!).filter(Boolean) as End[]) : [];
  const settingsLocked = started.current && game.phase !== 'game-over';

  const markStarted = () => {
    if (started.current) return;
    started.current = true;
    records.start(variant);
    trackToolUse(SLUG, 'first-move');
  };

  const play = (tile: Tile, end: End | null) => {
    if (!humanTurn) return;
    const next = playTile(game, HUMAN, tile.id, end);
    if (next === game) return;
    markStarted();
    setSelected(null);
    setGame(next);
  };

  /** 手札の牌を選ぶ。置ける端が 1 つなら置き、2 つなら「ここ」を出す */
  const onTile = (tile: Tile) => {
    if (!humanTurn || !playable.has(tile.id)) return;
    const options = endsFor(game.line, tile);
    if (options.length === 1) {
      play(tile, options[0]);
      return;
    }
    setSelected((s) => (s === tile.id ? null : tile.id));
  };

  const onDraw = () => {
    if (!needDraw) return;
    markStarted();
    setGame(drawTile(game, HUMAN));
  };

  const onPass = () => {
    if (!needPass) return;
    markStarted();
    setSelected(null);
    setGame(passTurn(game, HUMAN));
  };

  // ---- ドラッグ（押して動かしたらドラッグ、動かさずに離したらタップ）
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>, tile: Tile) => {
    if (!humanTurn || !playable.has(tile.id) || e.button !== 0) return;
    press.current = {
      id: tile.id,
      x: e.clientX,
      y: e.clientY,
      dragging: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p) return;
    if (!p.dragging && isDragDistance(e.clientX - p.x, e.clientY - p.y)) {
      p.dragging = true;
      setSelected(p.id);
    }
    if (p.dragging) setDrag({ id: p.id, x: e.clientX, y: e.clientY });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>, tile: Tile) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (!p.dragging) {
      onTile(tile);
      return;
    }
    setDrag(null);
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-end]');
    const options = endsFor(game.line, tile);
    const want = target?.dataset.end;
    if (want === 'left' || want === 'right') {
      if (options.includes(want)) play(tile, want);
    } else if (want === 'any' && options.length === 1) {
      play(tile, options[0]);
    }
  };

  const onPointerCancel = () => {
    press.current = null;
    setDrag(null);
  };

  // ---- 設定（ゲームの始めにだけ変えられる）
  const changeOptions = (patch: Partial<Options>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    writeSetting(PLAYERS_KEY, String(next.players));
    writeSetting(MODE_KEY, next.mode);
    writeSetting(TARGET_KEY, String(next.target));
    start(next);
  };

  const changeLevel = (next: Level) => {
    setLevel(next);
    writeSetting(LEVEL_KEY, next);
    start(options);
  };

  const message = (() => {
    const last = game.last;
    if (game.phase !== 'playing' && game.result) {
      const r = game.result;
      const head = r.kind === 'stuck' ? '手詰まり。' : '';
      if (r.winner === null) return `${head}残りの目が同点なので、この回は得点なしです`;
      const who = r.winner === HUMAN ? 'あなた' : names[r.winner];
      const how = r.kind === 'domino' ? 'の上がり' : 'の勝ち';
      const tail =
        game.phase === 'game-over'
          ? `。${game.options.target}点に届いて${r.winner === HUMAN ? 'あなたの勝ちです！' : `${who}の勝ちです`}`
          : '';
      return `${head}${who}${how}（+${r.points}点）${tail}`;
    }
    if (waiting) return '「スタート」で始めます';
    if (humanTurn) {
      if (game.opening !== null) return '最初の 1 枚です。光っている牌から始めます';
      if (game.line.length === 0) return 'あなたから始めます。好きな牌を 1 枚出します';
      if (needPass) {
        return game.options.mode === 'block'
          ? '出せる牌がありません（ブロック）。「パス」を押してください'
          : '出せる牌がなく、山も尽きました。「パス」を押してください';
      }
      if (needDraw) {
        return last?.kind === 'draw' && last.player === HUMAN
          ? 'まだ出せる牌がありません。もう 1 枚引きます'
          : '出せる牌がありません。「山から引く」を押してください';
      }
      if (choosing) return '置く端を選びます。「ここ」を押してください';
      if (last?.kind === 'draw' && last.player === HUMAN)
        return '出せる牌を引きました。光っている牌を選んで出します';
      return '光っている牌から 1 枚選んで、場の端につなぎます';
    }
    const who = names[game.turn];
    if (last?.kind === 'draw' && last.player === game.turn) return `${who}が山から引いています`;
    if (last?.kind === 'pass') return `${names[last.player]}はパス。${who}の番です`;
    return `${who}の番です`;
  })();

  const seatNote = (seat: number) => {
    const last = game.last;
    if (!playing) return `残り ${game.result?.pips[seat] ?? 0} 目`;
    if (last && last.player === seat) {
      if (last.kind === 'pass') return 'パス';
      if (last.kind === 'draw') return '引いた';
      if (last.kind === 'play') return `${tileName(last.tile)} を出した`;
    }
    return '';
  };

  const endLabel = (end: End) => (end === 'left' ? '左端' : '右端');
  const lastRow = layout.rows.length - 1;
  // 右端の開いている向き。偶数行は左→右、奇数行は右→左
  const rightArrow = lastRow % 2 === 0 ? '▶' : '◀';

  const renderPlaced = (p: Placed, rowIndex: number, isLeftEnd: boolean, isRightEnd: boolean) => {
    const reversed = rowIndex % 2 === 1;
    const dbl = isDouble(p.tile);
    const unit = layout.unit;
    const w = dbl ? unit : unit * 2;
    const h = dbl ? unit * 2 : unit;
    const first = reversed ? p.right : p.left;
    const second = reversed ? p.left : p.right;
    const marks: End[] = [];
    if (isLeftEnd) marks.push('left');
    if (isRightEnd) marks.push('right');
    return (
      <span
        key={p.tile.id}
        className={`dm-placed${marks.length ? ' dm-end' : ''}`}
        style={{ width: w, height: h }}
        data-end={marks.length === 1 ? marks[0] : undefined}
        aria-label={`${p.left}-${p.right}`}
      >
        <TileFace first={first} second={second} vertical={dbl} />
        {marks.map((m) => (
          <span key={m} className={`dm-end-tag dm-end-tag-${m}`} aria-hidden="true">
            {m === 'left' ? '◀左端' : `右端${rightArrow}`}
          </span>
        ))}
        {marks
          .filter((m) => choiceEnds.includes(m))
          .map((m) => (
            <button
              key={`here-${m}`}
              type="button"
              className={`dm-here dm-here-${m}`}
              data-end={m}
              onClick={() => selectedTile && play(selectedTile, m)}
              aria-label={`${endLabel(m)}に置く`}
            >
              ここ
            </button>
          ))}
      </span>
    );
  };

  const over = game.phase === 'game-over';
  const dragTile = drag ? hand.find((t) => t.id === drag.id) : null;

  return (
    <div className="card dm-game">
      <div className="btn-row dm-settings">
        <div className="seg" role="group" aria-label="人数">
          {[2, 3, 4].map((k) => (
            <button
              key={k}
              type="button"
              className={k === options.players ? 'active' : ''}
              aria-pressed={k === options.players}
              disabled={settingsLocked}
              onClick={() => changeOptions({ players: k })}
            >
              {k}人
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="CPUの強さ">
          {(Object.keys(LEVELS) as Level[]).map((l) => (
            <button
              key={l}
              type="button"
              className={l === level ? 'active' : ''}
              aria-pressed={l === level}
              disabled={settingsLocked}
              onClick={() => changeLevel(l)}
            >
              {LEVELS[l].label}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="遊び方">
          {(Object.keys(MODES) as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={m === options.mode ? 'active' : ''}
              aria-pressed={m === options.mode}
              disabled={settingsLocked}
              title={MODES[m].note}
              onClick={() => changeOptions({ mode: m })}
            >
              {MODES[m].label}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="目標点">
          {TARGETS.map((t) => (
            <button
              key={t}
              type="button"
              className={t === options.target ? 'active' : ''}
              aria-pressed={t === options.target}
              disabled={settingsLocked}
              onClick={() => changeOptions({ target: t })}
            >
              {t}点
            </button>
          ))}
        </div>
        <CpuSpeedSeg
          value={speed}
          onChange={(next) => {
            setSpeed(next);
            writeCpuSpeed(SLUG, next);
          }}
        />
      </div>

      <RecordStrip
        items={[
          {
            // どの強さ・遊び方の成績かは、すぐ上の切り替えが示している（帯を 1 行に収める）
            label: '成績',
            value: `${entry.wins ?? 0}勝/${(entry.wins ?? 0) + (entry.losses ?? 0)}戦`,
          },
          {
            label: '連勝',
            value: `${entry.winStreak ?? 0}（最高${entry.bestWinStreak ?? 0}）`,
          },
          {
            label: '最高',
            value: entry.bestScore
              ? `${entry.bestScore}点${entry.bestScoreTarget ? `（${entry.bestScoreTarget}点先取）` : ''}`
              : '—',
          },
        ]}
      />

      <div className="dm-seats" style={{ gridTemplateColumns: `repeat(${cpuSeats.length}, 1fr)` }}>
        {cpuSeats.map((i) => (
          <div key={i} className={`dm-seat${playing && !waiting && game.turn === i ? ' active' : ''}`}>
            <span className="dm-seat-name">{names[i]}</span>
            <span className="dm-seat-score">{game.scores[i]}点</span>
            <span className="dm-seat-count" aria-label={`残り${game.hands[i].length}枚`}>
              {game.hands[i].length}枚
            </span>
            <span className="dm-seat-note">{seatNote(i)}</span>
          </div>
        ))}
      </div>

      <div className="dm-info">
        {(['left', 'right'] as End[]).map((end) => {
          const value = ends ? (end === 'left' ? ends.left : ends.right) : null;
          const can = choiceEnds.includes(end);
          return can ? (
            <button
              key={end}
              type="button"
              className={`dm-end-box dm-end-box-${end} dm-end-box-choose`}
              data-end={end}
              onClick={() => selectedTile && play(selectedTile, end)}
            >
              {endLabel(end)} <strong>{value}</strong> に置く
            </button>
          ) : (
            <span key={end} className={`dm-end-box dm-end-box-${end}`}>
              {endLabel(end)} <strong>{value ?? '—'}</strong>
            </span>
          );
        })}
        <span className="dm-stock">
          {game.options.mode === 'draw' ? `山 ${game.stock.length}枚` : 'ブロック'}
          <br />
          {game.round}回目
        </span>
      </div>

      <StartGate
        show={waiting && playing}
        onStart={() => {
          setWaiting(false);
          markStarted();
        }}
      >
        <div className="dm-board" ref={boardRef} data-end="any" aria-label="場">
          {!playing && game.result ? (
            <div className="dm-result">
              <h3>
                {game.round}回目の結果
                {over && <BestBadge improved={improved} />}
              </h3>
              <ul>
                {names.map((name, seat) => (
                  <li key={seat} className={seat === game.result!.winner ? 'win' : ''}>
                    <span className="dm-result-name">{name}</span>
                    <span className="dm-result-tiles">
                      {game.hands[seat].length === 0
                        ? '上がり'
                        : game.hands[seat].map((t) => (
                            <span key={t.id} className="dm-result-tile">
                              <span className="dm-mini">
                                <TileFace first={t.b} second={t.a} vertical={false} />
                              </span>
                              {pipsOf(t)}
                            </span>
                          ))}
                    </span>
                    <span className="dm-result-sum">{game.result!.pips[seat]}目</span>
                    <span className="dm-result-score">計 {game.scores[seat]}点</span>
                  </li>
                ))}
              </ul>
              <p className="dm-result-note">
                {game.result.winner === null
                  ? '残りの目がいちばん少ない人が 2 人以上いるので、得点なし'
                  : game.result.kind === 'domino'
                    ? `相手の残りの目の合計 ${game.result.points}点が${names[game.result.winner]}に入ります`
                    : `いちばん少ない ${game.result.pips[game.result.winner]}目との差の合計 ${game.result.points}点が${names[game.result.winner]}に入ります`}
              </p>
            </div>
          ) : (
            <div className="dm-line">
              {game.line.length === 0 && <span className="dm-line-empty">場はまだ空です</span>}
              {/* 行の幅をいちばん長い行にそろえ、折り返した行が前の行の終わりの真下から始まるようにする */}
              <div className="dm-snake" style={{ gap: ROW_GAP }}>
                {layout.rows.map((row, r) => {
                  const offset = layout.rows.slice(0, r).reduce((s, x) => s + x.length, 0);
                  return (
                    <div
                      key={r}
                      className="dm-row"
                      style={{
                        flexDirection: r % 2 === 1 ? 'row-reverse' : 'row',
                        height: layout.unit * 2,
                        gap: TILE_GAP,
                      }}
                    >
                      {row.map((p, k) => {
                        const idx = offset + k;
                        return renderPlaced(p, r, idx === 0, idx === game.line.length - 1);
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </StartGate>

      <p className="df-msg dm-msg" aria-live="polite">
        {message}
      </p>

      <div className="dm-me">
        <span className={`dm-me-name${humanTurn ? ' dm-me-turn' : ''}`}>あなた {game.scores[HUMAN]}点</span>
        <span className="dm-me-count">手札 {hand.length}枚</span>
      </div>

      <div className="dm-hand" aria-label="あなたの手札">
        {playing ? (
          hand.map((t) => {
            const can = humanTurn && playable.has(t.id);
            return (
              <button
                key={t.id}
                type="button"
                className={`dm-hand-tile${can ? ' can' : ''}${humanTurn && !can ? ' dim' : ''}${selected === t.id ? ' sel' : ''}${drag?.id === t.id ? ' dragging' : ''}`}
                aria-label={`${tileName(t)} の牌${can ? '（出せる）' : ''}`}
                aria-pressed={selected === t.id}
                disabled={!can}
                onPointerDown={(e) => onPointerDown(e, t)}
                onPointerMove={onPointerMove}
                onPointerUp={(e) => onPointerUp(e, t)}
                onPointerCancel={onPointerCancel}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onTile(t);
                  }
                }}
              >
                <TileFace first={t.b} second={t.a} vertical />
              </button>
            );
          })
        ) : (
          <span className="dm-hand-note">残り牌は上の結果に表向きで並べています</span>
        )}
      </div>

      <div className="btn-row dm-actions">
        {over ? (
          <button type="button" className="btn btn-primary" onClick={() => start(options)}>
            新しいゲーム
          </button>
        ) : game.phase === 'round-over' ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setSelected(null);
              setGame(nextRound(game));
            }}
          >
            次の回へ
          </button>
        ) : (
          <>
            <button
              type="button"
              className={`btn${needDraw ? ' btn-primary' : ''}`}
              onClick={onDraw}
              disabled={!needDraw}
            >
              山から引く
            </button>
            <button
              type="button"
              className={`btn${needPass ? ' btn-primary' : ''}`}
              onClick={onPass}
              disabled={!needPass}
            >
              パス
            </button>
          </>
        )}
        {!over && (
          <button type="button" className="btn dm-new" onClick={() => start(options)}>
            新しいゲーム
          </button>
        )}
      </div>

      {drag && dragTile && (
        <span className="dm-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <TileFace first={dragTile.b} second={dragTile.a} vertical />
        </span>
      )}

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p className="df-note">
          牌は あなた → {cpuSeats.map((i) => names[i]).join(' → ')} の順に出します。
          <strong>浮き上がって光っている牌だけが、いま出せる牌です。</strong>
          置ける端が 2
          つあるときは、場の両端に「ここ」が出ます。場の上の「左端／右端」の数字が、いまつなげる目です。
          あなたの手番は時間切れになりません。
        </p>
      </details>
    </div>
  );
}
