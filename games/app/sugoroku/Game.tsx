'use client';

/**
 * すごろくの画面。
 *
 * 仕様: docs/features/game-sugoroku.md
 *
 * 盤の生成・サイコロ・手番・効果マスはすべて `lib/sugoroku.ts`（純関数）が持つ。
 * ここは**入力と描画（コマを1マスずつ動かす演出・吹き出し・読み上げ）、CPU の番、印刷**だけ。
 *
 * ## 1手の流れ
 *
 * `applyRoll` で次の状態と道すじ（`Move`）を先に出し、コマの見た目の位置（`shown`）だけを
 * 1マスずつ動かしてから、状態を確定して `nextPlayer` で番を回す。
 * 演出の途中でやり直したときに古い演出が続かないよう、`runId` で打ち切る。
 *
 * ## 印刷
 *
 * 印刷用の紙（`data-print="sg-sheet"`）は常に描いておき、画面では隠す。
 * 迷路（`mz-sheet`）とは別のセレクタで、`@page` は書かない（A4 縦の既定のまま）。
 * 「印刷する」は `trackToolUse` で**押した回数**だけを数える。
 *
 * ## 名前の保存
 *
 * 名前は端末の中だけ（`localStorage`。送信しない）。記録ではなく設定なので、
 * `lib/records.ts` ではなくこのゲームのキー（`sugoroku:names`）で持つ。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  applyRoll,
  cryptoUint32,
  dailyBoard,
  DEFAULT_RULES,
  EFFECT_TEXT,
  focusBox,
  generateBoard,
  layoutBoard,
  LENGTHS,
  lengthOf,
  newGame,
  nextPlayer,
  normalizeRules,
  remaining,
  rollDice,
  THEMES,
  type Board,
  type EffectKind,
  type LengthId,
  type Rules,
  type State,
  type ThemeId,
} from '@/lib/sugoroku';
import { localDateKey } from '@/lib/daily';
import { trackToolUse } from '@/lib/analytics';
import { RecordStrip, useRecords } from '@/app/_records/Records';

type BoardMode = 'daily' | 'free';
type Phase = 'setup' | 'play' | 'over';

const SHAPES = ['circle', 'triangle', 'square', 'star'] as const;
type Shape = (typeof SHAPES)[number];
const SHAPE_LABEL: Record<Shape, string> = { circle: 'まる', triangle: 'さんかく', square: 'しかく', star: 'ほし' };

const COLORS = ['red', 'blue', 'green', 'orange'] as const;
type Color = (typeof COLORS)[number];
const COLOR_LABEL: Record<Color, string> = { red: 'あか', blue: 'あお', green: 'みどり', orange: 'オレンジ' };

interface Seat {
  name: string;
  color: Color;
  shape: Shape;
  cpu: boolean;
}

/** 印刷物に入れるページの場所（配られた紙から人が来る入口） */
const PRINT_URL = 'hasokon.com/games/sugoroku/';

const NAMES_KEY = 'sugoroku:names';

/** 演出の間（ms）。「アニメを短く」のときは右の値 */
const ROLL_MS = [650, 120] as const;
const STEP_MS = [260, 70] as const;
const BUBBLE_MS = [800, 300] as const;
/** CPU がふるまでの間（ms）。「はやく」で短くする */
const CPU_MS = [900, 350] as const;

/** 効果マスの2行の文言（マスの中に出す） */
const EFFECT_LINES: Record<EffectKind, [string, string]> = {
  forward2: ['2つ', 'すすむ'],
  forward3: ['3つ', 'すすむ'],
  rest: ['1回', 'やすみ'],
  again: ['もう', '1回'],
  back2: ['2つ', 'もどる'],
  start: ['ふりだし', 'へ'],
};

const defaultName = (i: number) => `${i + 1}ばん`;

/**
 * i 人目の色（形）を v にする。ほかの人がもう使っていたら、その人と入れ替える
 * （同じ色・同じ形のコマが2つできて見分けがつかなくなるのを防ぐ）
 */
function swapPick<T>(prev: T[], i: number, v: T): T[] {
  const next = [...prev];
  const j = prev.indexOf(v);
  if (j >= 0 && j !== i) next[j] = prev[i];
  next[i] = v;
  return next;
}

function readNames(): string[] {
  try {
    const raw = localStorage.getItem(NAMES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((v) => (typeof v === 'string' ? v.slice(0, 8) : '')) : [];
  } catch {
    return [];
  }
}

function writeNames(names: string[]): void {
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(names));
  } catch {
    // 覚えられなくても、その回は普通に遊べる
  }
}

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

// ---------------------------------------------------------------- 絵（すべて自前の線画。1マス = 1 の単位）

/** マスの絵。原点はマスの中心、半径 0.3 くらいに収める */
function Picture({ name }: { name: string }) {
  switch (name) {
    case 'kadomatsu':
      return (
        <g>
          <path d="M-0.16 0.18 V-0.14 L-0.08 -0.2 V0.18 M-0.04 0.18 V-0.26 L0.04 -0.32 V0.18 M0.08 0.18 V-0.1 L0.16 -0.16 V0.18" />
          <path d="M-0.24 0.18 H0.24 L0.2 0.32 H-0.2 Z" />
        </g>
      );
    case 'kagamimochi':
      return (
        <g>
          <ellipse cx={0} cy={0.12} rx={0.26} ry={0.1} />
          <ellipse cx={0} cy={-0.03} rx={0.19} ry={0.08} />
          <circle cx={0} cy={-0.17} r={0.06} />
          <path d="M-0.24 0.22 H0.24 L0.2 0.32 H-0.2 Z" />
        </g>
      );
    case 'koma':
      return (
        <g>
          <path d="M-0.26 -0.02 L0 -0.16 L0.26 -0.02 L0 0.24 Z" />
          <path d="M0 -0.16 V-0.3 M0 0.24 V0.32 M-0.26 -0.02 H0.26" />
        </g>
      );
    case 'tako':
      return (
        <g>
          <path d="M-0.18 -0.28 H0.18 V0.12 H-0.18 Z M-0.18 -0.28 L0.18 0.12 M0.18 -0.28 L-0.18 0.12" />
          <path d="M0 0.12 C-0.06 0.2 0.06 0.24 0 0.32" />
        </g>
      );
    case 'hagoita':
      return (
        <g>
          <path d="M-0.14 -0.3 H0.14 Q0.18 -0.3 0.18 -0.24 V0.08 L0.05 0.14 V0.32 H-0.05 V0.14 L-0.18 0.08 V-0.24 Q-0.18 -0.3 -0.14 -0.3 Z" />
          <circle cx={0} cy={-0.1} r={0.06} />
        </g>
      );
    case 'hinode':
      return (
        <g>
          <path d="M-0.18 0.12 A0.18 0.18 0 0 1 0.18 0.12" />
          <path d="M-0.3 0.12 H0.3 M-0.22 0.22 H0.22 M0 -0.14 V-0.26 M-0.2 -0.04 L-0.28 -0.12 M0.2 -0.04 L0.28 -0.12" />
        </g>
      );
    case 'neko':
      return (
        <g>
          <circle cx={0} cy={0.04} r={0.2} />
          <path d="M-0.18 -0.06 L-0.16 -0.28 L-0.04 -0.16 M0.18 -0.06 L0.16 -0.28 L0.04 -0.16" />
          <path d="M-0.3 0.06 H-0.12 M-0.3 0.14 L-0.12 0.1 M0.3 0.06 H0.12 M0.3 0.14 L0.12 0.1" />
        </g>
      );
    case 'inu':
      return (
        <g>
          <circle cx={0} cy={0.02} r={0.19} />
          <ellipse cx={-0.2} cy={0} rx={0.07} ry={0.14} />
          <ellipse cx={0.2} cy={0} rx={0.07} ry={0.14} />
          <ellipse cx={0} cy={0.1} rx={0.06} ry={0.04} />
        </g>
      );
    case 'usagi':
      return (
        <g>
          <circle cx={0} cy={0.12} r={0.17} />
          <ellipse cx={-0.07} cy={-0.16} rx={0.05} ry={0.15} />
          <ellipse cx={0.07} cy={-0.16} rx={0.05} ry={0.15} />
        </g>
      );
    case 'kuma':
      return (
        <g>
          <circle cx={-0.15} cy={-0.15} r={0.07} />
          <circle cx={0.15} cy={-0.15} r={0.07} />
          <circle cx={0} cy={0.04} r={0.2} />
          <ellipse cx={0} cy={0.11} rx={0.08} ry={0.06} />
        </g>
      );
    case 'kaeru':
      return (
        <g>
          <ellipse cx={0} cy={0.1} rx={0.26} ry={0.15} />
          <circle cx={-0.12} cy={-0.08} r={0.07} />
          <circle cx={0.12} cy={-0.08} r={0.07} />
          <path d="M-0.1 0.14 Q0 0.2 0.1 0.14" />
        </g>
      );
    case 'tori':
      return (
        <g>
          <circle cx={-0.02} cy={0.04} r={0.18} />
          <path d="M0.15 -0.02 L0.3 0.04 L0.15 0.1" />
          <path d="M-0.12 0.04 Q-0.04 0.16 0.06 0.06" />
        </g>
      );
    default:
      return null;
  }
}

/** コマの形。色だけに頼らず形でも見分ける */
function PieceShape({ shape, x, y, r }: { shape: Shape; x: number; y: number; r: number }) {
  switch (shape) {
    case 'circle':
      return <circle cx={x} cy={y} r={r} />;
    case 'triangle':
      return <polygon points={`${x},${y - r * 1.1} ${x + r * 1.05},${y + r * 0.75} ${x - r * 1.05},${y + r * 0.75}`} />;
    case 'square':
      return <rect x={x - r * 0.88} y={y - r * 0.88} width={r * 1.76} height={r * 1.76} />;
    case 'star': {
      const pts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r * 1.15 : r * 0.5;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push(`${(x + rad * Math.cos(a)).toFixed(3)},${(y + rad * Math.sin(a)).toFixed(3)}`);
      }
      return <polygon points={pts.join(' ')} />;
    }
  }
}

/** サイコロの目（1〜6）の点の位置 */
const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.27, 0.27],
    [0.5, 0.5],
    [0.73, 0.73],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.5, 0.5],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  6: [
    [0.27, 0.25],
    [0.73, 0.25],
    [0.27, 0.5],
    [0.73, 0.5],
    [0.27, 0.75],
    [0.73, 0.75],
  ],
};

function DieFace({
  face,
  x = 0,
  y = 0,
  s = 1,
  bare = false,
}: {
  face: number;
  x?: number;
  y?: number;
  s?: number;
  /** 目だけ描く（展開図。面の枠は切る線・折る線で描く） */
  bare?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {!bare && <rect className="sg-die-body" x={0.03} y={0.03} width={0.94} height={0.94} rx={0.16} />}
      {PIPS[face].map(([px, py], i) => (
        <circle key={i} className="sg-die-pip" cx={px} cy={py} r={face === 1 ? 0.12 : 0.085} />
      ))}
    </g>
  );
}

/** 同じマスに何人いても重ならないよう、席ごとにずらす */
const PIECE_OFFSET: [number, number][] = [
  [-0.2, -0.16],
  [0.2, -0.16],
  [-0.2, 0.2],
  [0.2, 0.2],
];

/** 盤の SVG。画面と印刷で同じものを使う */
function BoardSvg({
  board,
  seats,
  shown,
  current,
  view,
  className,
  label,
}: {
  board: Board;
  seats?: Seat[];
  shown?: number[];
  current?: number;
  view?: { x: number; y: number; w: number; h: number };
  className: string;
  label: string;
}) {
  const { cols } = lengthOf(board.length);
  const { cells, rows } = layoutBoard(board.size, cols);
  const road = cells.map((c) => `${c.col + 0.5},${c.row + 0.5}`).join(' ');
  const box = view ?? { x: 0, y: 0, w: cols, h: rows };
  return (
    <svg className={className} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img" aria-label={label}>
      <polyline className="sg-road" points={road} />
      {board.squares.map((sq, i) => {
        const c = cells[i];
        const x = c.col;
        const y = c.row;
        const kind = i === 0 ? 'start' : i === board.size ? 'goal' : sq.effect ? `effect sg-e-${sq.effect}` : 'plain';
        return (
          <g key={i}>
            <rect
              className={`sg-cell sg-cell-${kind}`}
              x={x + 0.06}
              y={y + 0.06}
              width={0.88}
              height={0.88}
              rx={0.14}
            />
            {i === 0 || i === board.size ? (
              <text className="sg-cell-big" x={x + 0.5} y={y + 0.22}>
                {i === 0 ? 'ふりだし' : 'ゴール'}
              </text>
            ) : sq.effect ? (
              <text className="sg-cell-text" x={x + 0.5} y={y + 0.5}>
                <tspan x={x + 0.5} dy={-0.06}>
                  {EFFECT_LINES[sq.effect][0]}
                </tspan>
                <tspan x={x + 0.5} dy={0.24}>
                  {EFFECT_LINES[sq.effect][1]}
                </tspan>
              </text>
            ) : (
              <g className="sg-pic" transform={`translate(${x + 0.5} ${y + 0.56}) scale(0.9)`}>
                {sq.picture && <Picture name={sq.picture} />}
              </g>
            )}
            {i > 0 && i < board.size && (
              <text className="sg-cell-no" x={x + 0.14} y={y + 0.2}>
                {i}
              </text>
            )}
          </g>
        );
      })}
      {seats &&
        shown &&
        seats.map((seat, p) => {
          const c = cells[Math.min(board.size, Math.max(0, shown[p]))];
          const [dx, dy0] = PIECE_OFFSET[p];
          // ふりだし・ゴールは上に字があるので、コマを下へ寄せる（字に重ねない）
          const pos = Math.min(board.size, Math.max(0, shown[p]));
          const dy = pos === 0 || pos === board.size ? dy0 * 0.6 + 0.18 : dy0;
          return (
            <g key={p} className={`sg-piece sg-c-${seat.color}${p === current ? ' sg-piece-now' : ''}`}>
              <PieceShape shape={seat.shape} x={c.col + 0.5 + dx} y={c.row + 0.5 + dy} r={0.14} />
            </g>
          );
        })}
    </svg>
  );
}

/**
 * サイコロの展開図（1面 = 1 の単位）。面はたての列 (1,0)(1,1)(1,2)(1,3) と、(1,1) の左右 (0,1)(2,1)。
 * のりしろは、組み立てたときに貼り合わせる辺7組に1枚ずつ
 */
const NET_OUTLINE = [
  'M1 0 H2 V1',
  'L2.15 0.75 H2.85 L3 1 V2 L2.85 2.25 H2.15 L2 2',
  'V3 L2.25 3.15 V3.85 L2 4 L1.85 4.25 H1.15 L1 4 L0.75 3.85 V3.15 L1 3',
  'V2 L0.85 2.25 H0.15 L0 2 V1 L0.15 0.75 H0.85 L1 1 Z',
].join(' ');

const NET_FOLDS = [
  'M1 1 H2 M1 1 V2 M2 1 V2 M1 2 H2 M1 3 H2',
  'M0 1 H1 M0 2 H1 M2 1 H3 M2 2 H3 M1 3 V4 M2 3 V4 M1 4 H2',
].join(' ');

// ---------------------------------------------------------------- 画面

export default function Game() {
  const [boardMode, setBoardMode] = useState<BoardMode>('daily');
  const [length, setLength] = useState<LengthId>('normal');
  const [theme, setTheme] = useState<ThemeId>('shogatsu');
  const [mean, setMean] = useState(false);
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);
  const [humans, setHumans] = useState(2);
  const [cpus, setCpus] = useState(1);
  const [names, setNames] = useState<string[]>(['', '', '', '']);
  const [colors, setColors] = useState<Color[]>([...COLORS]);
  const [shapes, setShapes] = useState<Shape[]>([...SHAPES]);
  const [shortAnim, setShortAnim] = useState(false);
  const [fastCpu, setFastCpu] = useState(false);

  // 盤はマウント後に作る（静的書き出しのHTMLとブラウザで乱数・日付が食い違わないように）
  const [board, setBoard] = useState<Board | null>(null);
  const [phase, setPhase] = useState<Phase>('setup');
  const [game, setGame] = useState<State | null>(null);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [shown, setShown] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [dice, setDice] = useState<number[]>([1]);
  const [bubble, setBubble] = useState<string | null>(null);
  const [say, setSay] = useState('');
  const [zoom, setZoom] = useState(false);

  const records = useRecords('sugoroku');
  const gameRef = useRef<State | null>(null);
  const runId = useRef(0);
  const started = useRef(false);

  const def = lengthOf(length);
  const fast = shortAnim ? 1 : 0;

  // 端末の「視差効果を減らす」がオンなら、アニメを短くするのを既定にする
  useEffect(() => {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShortAnim(true);
    }
    const saved = readNames();
    setNames((prev) => prev.map((n, i) => saved[i] ?? n));
  }, []);

  const makeBoard = useCallback(
    (mode: BoardMode, len: LengthId, th: ThemeId, m: boolean): Board =>
      mode === 'daily'
        ? dailyBoard(len, th, { mean: m }, localDateKey())
        : generateBoard(Math.random, len, th, { mean: m }),
    [],
  );

  // 設定（盤の種類・長さ・絵柄・いじわるマス）が変わったら盤を作り直す（設定の画面のときだけ）
  useEffect(() => {
    if (phase !== 'setup') return;
    setBoard(makeBoard(boardMode, length, theme, mean));
  }, [boardMode, length, theme, mean, phase, makeBoard]);

  const playerSeats = useMemo((): Seat[] => {
    const list: Seat[] = Array.from({ length: humans }, (_, i) => ({
      name: names[i].trim() || defaultName(i),
      color: colors[i],
      shape: shapes[i],
      cpu: false,
    }));
    if (humans === 1) {
      for (let k = 0; k < cpus; k++) {
        const i = list.length;
        const color = COLORS.find((c) => !list.some((s) => s.color === c)) ?? COLORS[i];
        const shape = SHAPES.find((s) => !list.some((x) => x.shape === s)) ?? SHAPES[i];
        list.push({ name: `CPU${k + 1}`, color, shape, cpu: true });
      }
    }
    return list;
  }, [humans, cpus, names, colors, shapes]);

  const commit = (s: State | null) => {
    gameRef.current = s;
    setGame(s);
  };

  const start = (b: Board) => {
    runId.current++;
    const ss = playerSeats;
    const g = newGame(b, ss.length, normalizeRules(rules));
    setSeats(ss);
    commit(g);
    setShown(Array(ss.length).fill(0));
    setBusy(false);
    setBubble(null);
    setDice(Array(g.rules.dice).fill(1));
    setPhase('play');
    started.current = false;
    setSay(`はじめ！ ${ss[0].name}さんの番です`);
    writeNames(names);
  };

  const backToSetup = () => {
    runId.current++;
    commit(null);
    setBusy(false);
    setBubble(null);
    setZoom(false);
    setPhase('setup');
    setSay('');
  };

  /** サイコロをふって、コマを動かし、番を回す */
  const roll = useCallback(async () => {
    const g = gameRef.current;
    if (!g || g.over || busy) return;
    const id = ++runId.current;
    const alive = () => runId.current === id;
    setBusy(true);
    setBubble(null);
    if (!started.current) {
      // 毎ゲームの最初のサイコロで1回（「もう1回あそぶ」のあとも）
      started.current = true;
      trackToolUse('sugoroku', `start-${length}`);
      records.start(length);
    }

    // 転がる演出：目を何回か入れ替えてから止める
    const faces = rollDice(g.rules, cryptoUint32);
    const spins = shortAnim ? 2 : 6;
    for (let i = 0; i < spins; i++) {
      setDice(faces.map(() => 1 + Math.floor(Math.random() * 6)));
      await wait(ROLL_MS[fast] / spins);
      if (!alive()) return;
    }
    setDice(faces);
    const sum = faces.reduce((s, v) => s + v, 0);
    const { state: next, move } = applyRoll(g, sum);
    const p = move.player;
    const name = seats[p].name;

    const moveTo = async (steps: number[]) => {
      for (const pos of steps) {
        setShown((prev) => prev.map((v, i) => (i === p ? pos : v)));
        await wait(STEP_MS[fast]);
        if (!alive()) return false;
      }
      return true;
    };

    if (!(await moveTo(move.steps))) return;
    if (move.effect) {
      setBubble(EFFECT_TEXT[move.effect].say);
      await wait(BUBBLE_MS[fast]);
      if (!alive()) return;
      if (!(await moveTo(move.effectSteps))) return;
    }

    const parts = [`${name}さん：${faces.length > 1 ? `${faces.join('と')}で${sum}` : sum}。`];
    if (move.bounced) parts.push('ゴールでおりかえし。');
    if (move.effect) parts.push(`${EFFECT_TEXT[move.effect].say}。`);
    if (move.goal) parts.push(`ゴール！ ${next.ranking.indexOf(p) + 1}い。`);
    else parts.push(`ゴールまであと${remaining(next, p)}マス。`);

    if (next.over) {
      commit(next);
      setShown(next.positions);
      setPhase('over');
      setBusy(false);
      setBubble(null);
      trackToolUse('sugoroku', 'finish');
      // CPU と遊んだときだけ勝ち負けを数える（家族で回したときは遊んだ回数だけ）
      const vsCpu = seats.some((s) => s.cpu);
      records.finish(vsCpu ? { outcome: next.ranking[0] === 0 ? 'win' : 'loss' } : {}, length);
      parts.push(`おしまい。1いは ${seats[next.ranking[0]].name}さん`);
      setSay(parts.join(''));
      return;
    }

    const { state: after, skipped } = nextPlayer(next);
    for (const s of skipped) parts.push(`${seats[s].name}さんは1回やすみ。`);
    parts.push(after.current === p ? 'もう1回ふれます' : `つぎは ${seats[after.current].name}さん`);
    commit(after);
    setSay(parts.join(''));
    if (!move.effect) setBubble(null);
    setBusy(false);
  }, [busy, fast, length, records, seats, shortAnim]);

  const current = game?.current ?? 0;
  const isCpu = phase === 'play' && seats[current]?.cpu === true;

  // CPU の番は自動でふる
  useEffect(() => {
    if (phase !== 'play' || busy || !isCpu) return;
    const t = window.setTimeout(() => void roll(), CPU_MS[fastCpu ? 1 : 0] * (shortAnim ? 0.6 : 1));
    return () => window.clearTimeout(t);
  }, [phase, busy, isCpu, roll, fastCpu, shortAnim, game]);

  // 自動で寄る（60マスだけ）。寄るのは人の番だけで、CPU の番は盤全体のまま（勝手に動き続ける画面は酔う）。
  // 「アニメを短く」（`prefers-reduced-motion` のときは既定でオン）のときは自動で寄らず、ボタンで寄る
  useEffect(() => {
    if (length !== 'long' || phase !== 'play' || shortAnim) return;
    setZoom(!isCpu);
  }, [length, phase, isCpu, shortAnim, current]);

  // スペースキー・Enter でもふれる（入力欄・ボタンの上では、その部品の操作を優先する）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'SUMMARY', 'A'].includes(tag)) return;
      if (phase !== 'play' || isCpu) return;
      e.preventDefault();
      void roll();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, isCpu, roll]);

  const print = () => {
    trackToolUse('sugoroku', 'print');
    window.print();
  };

  const variant = length;
  const entry = records.entry(variant);
  const { cells, rows } = layoutBoard(def.size, def.cols);
  const zoomable = length === 'long';
  const view =
    zoom && zoomable && phase !== 'setup' && shown.length > 0
      ? focusBox(cells[Math.min(def.size, shown[current] ?? 0)], def.cols, rows)
      : undefined;
  const exact = rules.finish === 'exact';

  const seg = <T extends string | number>(
    label: string,
    value: T,
    options: readonly (readonly [T, string])[],
    onChange: (v: T) => void,
    disabled = false,
  ) => (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button
          key={String(id)}
          type="button"
          className={id === value ? 'active' : ''}
          aria-pressed={id === value}
          disabled={disabled}
          onClick={() => onChange(id)}
        >
          {text}
        </button>
      ))}
    </div>
  );

  let status: ReactNode;
  if (phase === 'over' && game) {
    status = (
      <>
        <span className="sg-line sg-goal-msg">ゴール！</span>
        <span className="sg-line">
          1いは<strong className="sg-name">{seats[game.ranking[0]].name}</strong>さん
        </span>
      </>
    );
  } else if (phase === 'play' && game) {
    status = (
      <>
        <span className="sg-line">
          <svg className={`sg-turn-piece sg-c-${seats[current].color}`} viewBox="-0.5 -0.5 1 1" aria-hidden="true">
            <PieceShape shape={seats[current].shape} x={0} y={0} r={0.32} />
          </svg>
          <strong className="sg-name sg-name-now">{seats[current].name}</strong>さんの番
        </span>
        <span className="sg-line sg-sub">ゴールまで あと{remaining(game, current)}マス</span>
      </>
    );
  } else {
    status = <span className="sg-note">人数と長さを選んで「はじめる」</span>;
  }

  return (
    <div className={`card sg-game sg-${length}`}>
      <div className="sg-screen">
        {/* 盤の選び方は始める前だけ出す（遊んでいるあいだは変えられないので、盤を1画面に収めるために畳む） */}
        {phase === 'setup' && (
          <div className="sg-modes">
            {seg(
              '盤',
              boardMode,
              [
                ['daily', '今日の盤'],
                ['free', '新しい盤'],
              ] as const,
              (v) => {
                setBoardMode(v);
                if (v === 'free' && boardMode === 'free' && phase === 'setup')
                  setBoard(makeBoard('free', length, theme, mean));
              },
            )}
            {seg(
              '長さ',
              length,
              LENGTHS.map((l) => [l.id, l.label] as const),
              setLength,
            )}
            {seg(
              '絵柄',
              theme,
              THEMES.map((t) => [t.id, t.label] as const),
              setTheme,
            )}
          </div>
        )}

        {phase === 'setup' ? (
          <div className="sg-setup">
            <div className="sg-setup-row">
              <span className="sg-setup-label">あそぶ人</span>
              {seg(
                'あそぶ人の数',
                humans,
                [
                  [1, '1人'],
                  [2, '2人'],
                  [3, '3人'],
                  [4, '4人'],
                ] as const,
                setHumans,
              )}
              {humans === 1 &&
                seg(
                  'CPUの数',
                  cpus,
                  [
                    [1, 'CPU 1'],
                    [2, 'CPU 2'],
                    [3, 'CPU 3'],
                  ] as const,
                  setCpus,
                )}
            </div>
            <div className="sg-seats">
              {Array.from({ length: humans }, (_, i) => (
                <div key={i} className="sg-seat">
                  <svg className={`sg-turn-piece sg-c-${colors[i]}`} viewBox="-0.5 -0.5 1 1" aria-hidden="true">
                    <PieceShape shape={shapes[i]} x={0} y={0} r={0.32} />
                  </svg>
                  <input
                    type="text"
                    value={names[i]}
                    maxLength={8}
                    placeholder={defaultName(i)}
                    aria-label={`${i + 1}人目の名前`}
                    onChange={(e) => setNames((prev) => prev.map((n, k) => (k === i ? e.target.value : n)))}
                  />
                  <select
                    aria-label={`${i + 1}人目のコマの色`}
                    value={colors[i]}
                    onChange={(e) => setColors((prev) => swapPick(prev, i, e.target.value as Color))}
                  >
                    {COLORS.map((c) => (
                      <option key={c} value={c}>
                        {COLOR_LABEL[c]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`${i + 1}人目のコマの形`}
                    value={shapes[i]}
                    onChange={(e) => setShapes((prev) => swapPick(prev, i, e.target.value as Shape))}
                  >
                    {SHAPES.map((s) => (
                      <option key={s} value={s}>
                        {SHAPE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <details className="sg-rules">
              <summary>
                ルール（{exact ? 'ぴったり' : 'こえてもOK'}・サイコロ{normalizeRules(rules).dice}個
                {mean ? '・いじわるマスあり' : ''}）
              </summary>
              <div className="sg-setup-row">
                <span className="sg-setup-label">ゴール</span>
                {seg(
                  'ゴールの止まり方',
                  rules.finish,
                  [
                    ['over', 'こえてもOK'],
                    ['exact', 'ぴったり'],
                  ] as const,
                  (v) => setRules((r) => normalizeRules({ ...r, finish: v })),
                )}
              </div>
              <div className="sg-setup-row">
                <span className="sg-setup-label">サイコロ</span>
                {seg(
                  'サイコロの数',
                  normalizeRules(rules).dice,
                  [
                    [1, '1個'],
                    [2, '2個（はやい）'],
                  ] as const,
                  (v) => setRules((r) => ({ ...r, dice: v })),
                  exact,
                )}
                {exact && <span className="sg-note">「ぴったり」は1個だけ（2個だとなかなか終わりません）</span>}
              </div>
              <div className="sg-setup-row">
                <span className="sg-setup-label">おわり</span>
                {seg(
                  'おわり方',
                  rules.end,
                  [
                    ['all', '全員ゴールまで'],
                    ['first', '1いが出たら'],
                  ] as const,
                  (v) => setRules((r) => ({ ...r, end: v })),
                )}
              </div>
              <label className="sg-check">
                <input type="checkbox" checked={mean} onChange={(e) => setMean(e.target.checked)} />
                いじわるマスあり（「ふりだしにもどる」が入ります）
              </label>
            </details>
          </div>
        ) : null}

        <div className="sg-bar">
          <p className="sg-status">{status}</p>
          {phase === 'setup' ? (
            <button
              type="button"
              className="btn btn-primary sg-roll"
              disabled={!board}
              onClick={() => board && start(board)}
            >
              はじめる
            </button>
          ) : phase === 'over' ? (
            <button type="button" className="btn btn-primary sg-roll" onClick={() => board && start(board)}>
              もう1回<span className="sg-roll-long">あそぶ</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary sg-roll"
              disabled={busy || isCpu}
              onClick={() => void roll()}
              aria-label={isCpu ? 'CPUの番です' : 'サイコロをふる'}
            >
              <svg className="sg-dice" viewBox={`0 0 ${dice.length * 1.15 - 0.15} 1`} aria-hidden="true">
                {dice.map((f, i) => (
                  <DieFace key={i} face={f} x={i * 1.15} />
                ))}
              </svg>
              {isCpu ? (
                'CPUの番'
              ) : (
                <span>
                  <span className="sg-roll-long">サイコロを</span>ふる
                </span>
              )}
            </button>
          )}
        </div>

        {/* 出目と効果は文字でも出す（読み上げ）。高さは常に確保して盤を動かさない */}
        <p className="sg-say" aria-live="polite">
          {bubble ? <strong className="sg-bubble">{bubble}</strong> : null}
          <span>{say || ' '}</span>
        </p>

        <div className="sg-board" style={{ '--sg-ratio': def.cols / rows } as CSSProperties}>
          {board && (
            <BoardSvg
              board={board}
              seats={phase === 'setup' ? undefined : seats}
              shown={phase === 'setup' ? undefined : shown}
              current={phase === 'play' ? current : undefined}
              view={view}
              className="sg-svg"
              label={`すごろくの盤（${def.size}マス）`}
            />
          )}
        </div>

        {phase === 'over' && game && (
          <ol className="sg-ranking">
            {game.ranking.map((p) => (
              <li key={p}>
                {seats[p].name}さん（{game.turns[p]}回）
              </li>
            ))}
          </ol>
        )}

        <div className="btn-row sg-actions">
          <button
            type="button"
            className="btn"
            disabled={!zoomable || phase === 'setup'}
            aria-pressed={zoom && zoomable}
            onClick={() => setZoom((z) => !z)}
          >
            {zoom && zoomable ? '盤ぜんたい' : 'コマに寄る'}
          </button>
          <button type="button" className="btn" disabled={phase === 'setup'} onClick={backToSetup}>
            せっていにもどる
          </button>
          <button type="button" className="btn" disabled={!board} onClick={print}>
            印刷する
          </button>
        </div>

        <div className="sg-options">
          <label className="sg-check">
            <input type="checkbox" checked={shortAnim} onChange={(e) => setShortAnim(e.target.checked)} />
            アニメを短く
          </label>
          <label className="sg-check">
            <input type="checkbox" checked={fastCpu} onChange={(e) => setFastCpu(e.target.checked)} />
            CPUをはやく
          </label>
        </div>

        <RecordStrip
          items={[
            ...(entry.plays ? [{ label: `${def.label}であそんだ`, value: `${entry.plays}回` }] : []),
            ...(entry.wins ? [{ label: 'CPUに1い', value: `${entry.wins}回` }] : []),
          ]}
        />
      </div>

      {/* 印刷用の紙。画面では隠し、@media print でこれだけを出す */}
      <div className="sg-sheet" data-print="sg-sheet" aria-hidden="true">
        {board && (
          <section className="sg-page">
            <p className="sg-sheet-title">
              すごろく（{def.label}・{def.size}マス・{THEMES.find((t) => t.id === theme)?.label}）　サイコロをふって
              ゴールへ
            </p>
            <BoardSvg board={board} className="sg-print-board" label="すごろくの盤" />
            <p className="sg-sheet-foot">{PRINT_URL}</p>
          </section>
        )}
        <section className="sg-page sg-page-parts">
          <p className="sg-sheet-title">コマ（4人ぶん）　線にそって切りとって、名前を書こう</p>
          <svg className="sg-print-pieces" viewBox="0 0 4 1.4" role="img" aria-label="コマ">
            {SHAPES.map((shape, i) => (
              <g key={shape}>
                <rect className="sg-cut" x={i + 0.05} y={0.05} width={0.9} height={1.3} />
                <g className="sg-print-piece">
                  <PieceShape shape={shape} x={i + 0.5} y={0.5} r={0.25} />
                </g>
                <line className="sg-write" x1={i + 0.15} y1={1.15} x2={i + 0.85} y2={1.15} />
              </g>
            ))}
          </svg>
          <p className="sg-sheet-title">サイコロの展開図　外の実線で切り、点線で山おりにして、のりしろをはろう</p>
          <svg className="sg-print-net" viewBox="-0.4 -0.4 3.8 4.8" role="img" aria-label="サイコロの展開図">
            {/* 切る線（実線）：6面とのりしろ7枚の外形を1本で */}
            <path className="sg-cut" d={NET_OUTLINE} />
            {/* 折る線（点線）：面と面の境・のりしろの付け根 */}
            <path className="sg-fold" d={NET_FOLDS} />
            {/* たての列が 1・2・6・5、2 の左右が 3 と 4（向かいあう目の和が 7） */}
            {(
              [
                [1, 0, 1],
                [1, 1, 2],
                [0, 1, 3],
                [2, 1, 4],
                [1, 2, 6],
                [1, 3, 5],
              ] as const
            ).map(([x, y, f]) => (
              <DieFace key={f} face={f} x={x} y={y} bare />
            ))}
          </svg>
          <p className="sg-sheet-foot">{PRINT_URL}</p>
        </section>
      </div>
    </div>
  );
}
