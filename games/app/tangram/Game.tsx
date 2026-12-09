'use client';

/**
 * タングラムの画面。
 *
 * 仕様: docs/features/game-tangram.md
 *
 * 座標・回転・吸い付き・正解の判定・ヒントはすべて `lib/tangram.ts`（純関数）が持つ。
 * ここは**入力（ドラッグ・タップ＋ボタン・ホイール・キーボード）と描画、印刷**だけ。
 *
 * ## 盤と板置き場は1枚の SVG
 *
 * 上が盤（影）、下が板置き場。板置き場の板は 60% に縮めて並べ、拾うと実寸になる。
 * 1枚の座標系にしておくと、板置き場から盤へのドラッグで座標を付け替えずに済む。
 *
 * ## スクロールを奪わない
 *
 * - `touch-action: none` は**板の上だけ**（`.tg-piece`）。盤の地や板置き場の空きを触れば
 *   ページはふつうにスクロールする
 * - ホイールの回転は、**板の上か、つかんでいる間だけ** `preventDefault` する
 * - 右クリックの回転も盤（SVG）の中だけ `contextmenu` を止める
 *
 * ## 印刷
 *
 * 印刷用の紙（`data-print="tg-sheet"`）は常に描いておき、画面では隠す（迷路と同じ）。
 * 「印刷する」は `trackToolUse` で**押した回数**だけを数える（お題・板の配置は送らない）。
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  answerPolygons,
  answerSnap,
  applyHint,
  CATEGORIES,
  centroidOf,
  clockAt,
  clockElapsed,
  clockStart,
  clockStop,
  dailyIndex,
  floatVertices,
  initialPieces,
  isSolved,
  KINDS,
  kindOf,
  LEVELS,
  levelOf,
  MAX_HINTS,
  pathData,
  PIECE_IDS,
  PIECE_SETS,
  readResume,
  writeResume,
  browserStorage,
  poseVertices,
  rotateAround,
  rotStep,
  silhouetteCorners,
  snapPose,
  snapTargets,
  SOME_LINE_PIECES,
  VERTEX_SNAP_PX,
  xyFloat,
  type Clock,
  type LevelId,
  type PieceId,
  type PieceState,
  type Puzzle,
} from '@/lib/tangram';
import { DAILY_ORDER, findPuzzle, PUZZLES } from '@/lib/tangram-puzzles';
import { currentStreak, localDateKey } from '@/lib/daily';
import { trackToolUse } from '@/lib/analytics';
import { DEFAULT_VARIANT, formatTime, type Improved } from '@/lib/records';
import { BestBadge, RecordStrip, useRecords } from '@/app/_records/Records';

type Mode = 'daily' | 'pick';

/** 印刷物に入れるページの場所 */
const PRINT_URL = 'hasokon.com/games/tangram/';

/** 一度に印刷できるお題の数（A4 1枚に 2×3） */
const PRINT_MAX = 6;

/** 板置き場での縮小率 */
const TRAY_SCALE = 0.6;

/** 板置き場の高さ（盤の単位） */
const TRAY_H = 4.2;

/** 板置き場の並び（上の段に大きい板、下の段に小さい板） */
const TRAY_ROWS: readonly (readonly PieceId[])[] = [
  ['L1', 'L2', 'M'],
  ['S1', 'S2', 'Q', 'P'],
];

/** 指で拾ったとき、板を指の少し上に出す（指で隠れないように。盤の単位） */
const TOUCH_LIFT = 0.9;

/** タップとドラッグの境目（px） */
const TAP_SLOP = 6;

/** キーボードの1回の移動（盤の単位）と、そのあとの吸い付きの半径（移動より小さく） */
const KEY_STEP = 0.25;
const KEY_SNAP = 0.2;

const PIECE_NAMES: Record<PieceId, string> = {
  L1: '大きい三角（1）',
  L2: '大きい三角（2）',
  M: '中の三角',
  S1: '小さい三角（1）',
  S2: '小さい三角（2）',
  Q: '正方形',
  P: '平行四辺形',
};

interface Layout {
  /** 盤の幅・高さ（単位） */
  w: number;
  h: number;
  /** 影の左上の位置 */
  ox: number;
  oy: number;
}

function layoutOf(puzzle: Puzzle): Layout {
  const w = Math.max(10, Math.ceil(puzzle.width) + 2);
  const h = Math.max(7.5, Math.ceil(puzzle.height) + 1.5);
  return { w, h, ox: (w - puzzle.width) / 2, oy: (h - puzzle.height) / 2 };
}

/** 板置き場の各板の中心（盤の単位） */
function traySlot(id: PieceId, lay: Layout): [number, number] {
  for (let r = 0; r < TRAY_ROWS.length; r++) {
    const row = TRAY_ROWS[r];
    const i = row.indexOf(id);
    if (i >= 0) return [((i + 0.5) / row.length) * lay.w, lay.h + 1.05 + r * 2.0];
  }
  return [lay.w / 2, lay.h + TRAY_H / 2];
}

/** 画面に描く頂点（盤の単位・影の左上からではなく SVG 全体の座標） */
function screenVertices(s: PieceState, lay: Layout): [number, number][] {
  if (!s.inTray) return floatVertices(s).map(([x, y]) => [x + lay.ox, y + lay.oy]);
  const raw = floatVertices({ ...s, x: 0, y: 0 });
  const [cx, cy] = centroidOf(raw);
  const [sx, sy] = traySlot(s.id, lay);
  return raw.map(([x, y]) => [sx + (x - cx) * TRAY_SCALE, sy + (y - cy) * TRAY_SCALE]);
}

/** お題の影（境目の線の出し方は段階で変える） */
function Silhouette({
  puzzle,
  lines,
  className = 'tg-shadow',
}: {
  puzzle: Puzzle;
  lines: 'all' | 'some' | 'none' | 'answer';
  className?: string;
}) {
  const polys = answerPolygons(puzzle).map((p) => p.map(xyFloat));
  return (
    <g>
      {polys.map((p, i) => (
        <path key={i} className={className} d={pathData(p)} />
      ))}
      {lines !== 'none' &&
        polys.map((p, i) => {
          const id = puzzle.answer[i].id;
          if (lines === 'some' && !SOME_LINE_PIECES.includes(id)) return null;
          return <path key={`l${i}`} className={lines === 'answer' ? 'tg-answer-line' : 'tg-line'} d={pathData(p)} />;
        })}
    </g>
  );
}

/** 影の大きさに合わせた viewBox（印刷・一覧用） */
function viewBoxOf(puzzle: Puzzle, pad = 0.3): string {
  return `${-pad} ${-pad} ${puzzle.width + pad * 2} ${puzzle.height + pad * 2}`;
}

/**
 * つかんだ点と板の頂点 0 のずれ（盤の単位）。
 * 板置き場の板は、拾ったら実寸にして重心を指の位置（指なら少し上）に出す
 */
function grabOffset(s: PieceState, px: number, py: number, lay: Layout, touch: boolean): [number, number] {
  if (s.inTray) {
    const [cx, cy] = centroidOf(floatVertices({ ...s, x: 0, y: 0 }));
    return [cx, cy + (touch ? TOUCH_LIFT : 0)];
  }
  return [px - lay.ox - s.x, py - lay.oy - s.y];
}

interface Drag {
  id: PieceId;
  pointerId: number;
  /** 押した位置（px）。動いた距離でタップとドラッグを分ける */
  startX: number;
  startY: number;
  moved: boolean;
  /** 頂点 0 からつかんだ点までのずれ（盤の単位） */
  dx: number;
  dy: number;
  /** つかむ前の状態（タップだったら戻す）。つかんだままホイールで回したら、回したあとの状態に置き換える */
  before: PieceState;
  /** 最後にポインタがあった位置（SVG の座標）。回したあとにつかんだ位置のずれを計算し直すのに使う */
  lastX: number;
  lastY: number;
  touch: boolean;
  /** つかんだままホイールで回したか */
  rotated: boolean;
}

export default function Game() {
  const [mode, setMode] = useState<Mode>('daily');
  const [level, setLevel] = useState<LevelId>('futsu');
  const [puzzle, setPuzzle] = useState<Puzzle>(DAILY_ORDER[0]);
  const [today, setToday] = useState<string | null>(null);
  const [pieces, setPieces] = useState<PieceState[]>(() => initialPieces());
  const [selected, setSelected] = useState<PieceId | null>(null);
  const [hints, setHints] = useState(0);
  /** 時計（続きから再開しても進む。lib/tangram.ts の Clock） */
  const [clock, setClock] = useState<Clock>(() => clockAt(0));
  /** 表示用の「いま」。時計が動いている間だけ 0.25 秒ごとに進める */
  const [now, setNow] = useState(0);
  const [result, setResult] = useState<{ timeMs: number; improved: Improved | null } | null>(null);
  const [printIds, setPrintIds] = useState<string[]>([]);
  const [category, setCategory] = useState(CATEGORIES[0].id);
  const [live, setLive] = useState('');
  /** 1プレイとして数えたか（時計が動いているかとは別。再開したお題は数え済み） */
  const [started, setStarted] = useState(false);

  const records = useRecords('tangram');
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const piecesRef = useRef(pieces);
  piecesRef.current = pieces;

  const info = levelOf(level);
  const lay = useMemo(() => layoutOf(puzzle), [puzzle]);
  const corners = useMemo(() => silhouetteCorners(answerPolygons(puzzle)), [puzzle]);
  const solved = useMemo(() => isSolved(pieces, puzzle), [pieces, puzzle]);
  const daily = mode === 'daily';
  const variant = daily ? 'daily' : level;
  const entry = records.entry(variant);
  const cleared = records.entry(DEFAULT_VARIANT).clearedIds ?? [];

  /** お題を始める（続きは捨てる） */
  const begin = useCallback(
    (next: Puzzle, nextMode: Mode, nextLevel: LevelId) => {
      setPuzzle(next);
      setMode(nextMode);
      setLevel(nextLevel);
      setPieces(initialPieces());
      setSelected(null);
      setHints(0);
      setClock(clockAt(0));
      setResult(null);
      setStarted(false);
      writeResume(browserStorage(), null);
    },
    [],
  );

  // マウント時：今日の日付を決め、続きがあれば再開する
  useEffect(() => {
    const key = localDateKey();
    setToday(key);
    const todays = DAILY_ORDER[dailyIndex(key, DAILY_ORDER.length)];
    const saved = readResume(browserStorage());
    const savedPuzzle = saved ? findPuzzle(saved.puzzleId) : undefined;
    if (saved && savedPuzzle && (!saved.daily || saved.date === key)) {
      setPuzzle(savedPuzzle);
      setMode(saved.daily ? 'daily' : 'pick');
      setLevel(saved.level);
      setPieces(saved.pieces);
      setHints(saved.hints);
      // 時計は止めたまま、次の操作で動かす（開いて放っておいた時間は数えない）
      setClock(clockAt(saved.elapsedMs));
      setStarted(saved.pieces.some((p) => !p.inTray));
      setCategory(savedPuzzle.category);
      setLive('続きから再開しました');
      return;
    }
    setPuzzle(todays);
    setCategory(todays.category);
  }, []);

  // 時計が動いている間だけ表示を進める
  useEffect(() => {
    if (clock.since === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [clock.since]);

  // 途中の配置を保存する（解き終えたら消す）。配置が変わったとき・時計の進みに合わせて5秒ごと・
  // ページを離れるとき（再読み込みで最後の数秒が消えないように）
  const saveTick = Math.floor(now / 5000);
  const saveNow = useCallback(() => {
    if (!started) return;
    if (solved) {
      writeResume(browserStorage(), null);
      return;
    }
    writeResume(browserStorage(), {
      puzzleId: puzzle.id,
      level,
      daily,
      date: daily ? (today ?? undefined) : undefined,
      pieces,
      hints,
      elapsedMs: clockElapsed(clockRef.current, Date.now()),
    });
  }, [pieces, hints, started, solved, puzzle.id, level, daily, today]);
  useEffect(() => {
    saveNow();
  }, [saveNow, saveTick]);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') saveNow();
    };
    window.addEventListener('pagehide', saveNow);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', saveNow);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [saveNow]);

  // 解けたら記録する（1回だけ）
  const notified = useRef<string | null>(null);
  useEffect(() => {
    if (!solved || !started) {
      if (!solved) notified.current = null;
      return;
    }
    const key = `${puzzle.id}:${level}:${mode}`;
    if (notified.current === key) return;
    notified.current = key;
    const stopped = clockStop(clockRef.current, Date.now());
    setClock(stopped);
    const timeMs = stopped.offsetMs;
    const counted = hints === 0;
    const next = records.finish(
      {
        outcome: 'win',
        // ヒントを使った回はベストタイムに入れない。使った回数は記録の hints に足す
        timeMs: counted ? timeMs : undefined,
        hints: hints > 0 ? hints : undefined,
        clearedOn: daily && today ? today : undefined,
      },
      variant,
    );
    records.update(DEFAULT_VARIANT, (e) => ({
      ...e,
      clearedIds: [...new Set([...(e.clearedIds ?? []), puzzle.id])],
    }));
    setResult({ timeMs, improved: counted ? next.improved : null });
    setSelected(null);
    setLive(`できました。${puzzle.name}`);
    trackToolUse('tangram', 'solve');
  }, [solved, started, puzzle, level, mode, hints, records, daily, today, variant]);

  /**
   * 操作のたびに呼ぶ。時計が止まっていれば動かし（続きから再開した直後も）、
   * まだ数えていなければ1プレイとして数える
   */
  const touchStart = useCallback(() => {
    setClock((c) => clockStart(c, Date.now()));
    if (started) return;
    setStarted(true);
    records.start(variant);
  }, [started, records, variant]);

  const pxPerUnit = useCallback((): number => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    return m ? Math.hypot(m.a, m.b) : 30;
  }, []);

  /** 画面の点（px）→ SVG の座標（単位） */
  const toSvg = useCallback((clientX: number, clientY: number): [number, number] => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return [0, 0];
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }, []);

  /** 盤の上の浮いた板を、吸い付く所があれば吸い付かせる */
  const settle = useCallback(
    (s: PieceState, all: readonly PieceState[], vertexRadius: number, answerRadius: number): PieceState => {
      if (s.inTray) return s;
      const byAnswer = answerRadius > 0 ? answerSnap(s, puzzle, answerRadius) : null;
      const t = byAnswer ?? snapPose(s, snapTargets(all, s.id, corners), vertexRadius);
      if (!t) return { ...s, snap: null };
      const [x, y] = xyFloat(t);
      return { ...s, x, y, snap: t };
    },
    [puzzle, corners],
  );

  const replace = useCallback((next: PieceState) => {
    setPieces((prev) => prev.map((p) => (p.id === next.id ? next : p)));
  }, []);

  // ---- 回転・裏返し ----

  /** 回す・裏返す。回したあとの状態を返す（回せなければ null） */
  const turn = useCallback(
    (id: PieceId, d: number, flip = false): PieceState | null => {
      if (solved) return null;
      const s = piecesRef.current.find((p) => p.id === id);
      if (!s) return null;
      if (flip && !KINDS[kindOf(id)].chiral) return null;
      touchStart();
      const k = flip ? s.k : rotStep(s.k, d);
      const f = flip ? !s.flip : s.flip;
      let next: PieceState;
      if (s.inTray) {
        next = { ...s, k, flip: f };
      } else {
        const rotated = rotateAround(s, k, f);
        const px = pxPerUnit();
        // つかんでいる最中は吸い付かせない（離したときに吸い付く）
        next = drag.current?.id === id ? rotated : settle(rotated, piecesRef.current, VERTEX_SNAP_PX / px, info.answerSnapPx / px);
      }
      replace(next);
      // replace の反映を待たずに次のホイールが来ても、回したあとの状態から回す
      piecesRef.current = piecesRef.current.map((p) => (p.id === id ? next : p));
      return next;
    },
    [solved, touchStart, replace, settle, pxPerUnit, info.answerSnapPx],
  );

  const toTray = useCallback(
    (id: PieceId) => {
      const s = piecesRef.current.find((p) => p.id === id);
      if (!s || solved) return;
      replace({ ...s, inTray: true, snap: null });
    },
    [replace, solved],
  );

  // ---- ポインター ----

  const onPiecePointerDown = (e: PointerEvent<SVGGElement>, id: PieceId) => {
    if (solved) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const s = piecesRef.current.find((p) => p.id === id);
    if (!s) return;
    setSelected(id);
    const [px, py] = toSvg(e.clientX, e.clientY);
    const touch = e.pointerType !== 'mouse';
    const [dx, dy] = grabOffset(s, px, py, lay, touch);
    drag.current = {
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      dx,
      dy,
      before: s,
      touch,
      lastX: px,
      lastY: py,
      rotated: false,
    };
    svgRef.current?.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < TAP_SLOP) return;
    if (!d.moved) touchStart();
    d.moved = true;
    const [px, py] = toSvg(e.clientX, e.clientY);
    d.lastX = px;
    d.lastY = py;
    const s = piecesRef.current.find((p) => p.id === d.id);
    if (!s) return;
    replace({ ...s, inTray: false, x: px - lay.ox - d.dx, y: py - lay.oy - d.dy, snap: null });
  };

  const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (!d.moved && !d.rotated) {
      // タップは選ぶだけ（板は動かさない）
      replace(d.before);
      return;
    }
    const [, py] = toSvg(e.clientX, e.clientY);
    // 動かさずに回しただけなら、回したあとの状態をその場で置く
    const s = d.moved ? piecesRef.current.find((p) => p.id === d.id) : d.before;
    if (!s) return;
    if (s.inTray) {
      replace(s);
      return;
    }
    if (py > lay.h) {
      replace({ ...s, inTray: true, snap: null });
      return;
    }
    const px = pxPerUnit();
    replace(settle(s, piecesRef.current, VERTEX_SNAP_PX / px, info.answerSnapPx / px));
  };

  const onPointerCancel = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    replace(d.before);
  };

  // ホイールの回転は、板の上（つかんでいる間を含む）だけページのスクロールを止める。
  // React の onWheel は passive なので preventDefault が効かない。素のリスナーで付ける
  const turnRef = useRef(turn);
  turnRef.current = turn;
  const layRef = useRef(lay);
  layRef.current = lay;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      const target = (e.target as Element | null)?.closest?.('[data-piece]');
      const id = (target?.getAttribute('data-piece') ?? drag.current?.id) as PieceId | undefined;
      if (!id) return;
      e.preventDefault();
      const next = turnRef.current(id, e.deltaY > 0 ? 1 : -1);
      const d = drag.current;
      if (next && d && d.id === id) {
        // つかんだまま回した：離したとき（動かしていなくても）回転が残るように、戻し先を回したあとにする。
        // つかんだ位置のずれも計算し直す（古いままだと、次に動かしたとき板がカーソルから離れて跳ぶ）
        d.before = next;
        d.rotated = true;
        const grab = grabOffset(next, d.lastX, d.lastY, layRef.current, d.touch);
        d.dx = grab[0];
        d.dy = grab[1];
      }
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  const onContextMenu = (e: MouseEvent<SVGSVGElement>) => {
    // 盤の中だけ右クリックのメニューを止める
    e.preventDefault();
    const id = (e.target as Element).closest?.('[data-piece]')?.getAttribute('data-piece') as PieceId | null;
    if (id) turn(id, 1);
  };

  // ---- キーボード ----

  const onPieceKeyDown = (e: KeyboardEvent<SVGGElement>, id: PieceId) => {
    if (solved) return;
    const s = piecesRef.current.find((p) => p.id === id);
    if (!s) return;
    const key = e.key;
    if (key === 'r' || key === 'R') {
      e.preventDefault();
      turn(id, e.shiftKey ? -1 : 1);
      return;
    }
    if (key === 'f' || key === 'F') {
      e.preventDefault();
      turn(id, 0, true);
      return;
    }
    if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      toTray(id);
      return;
    }
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (key === 'Enter' || key === ' ' || dirs[key]) {
      e.preventDefault();
      touchStart();
      let base = s;
      if (s.inTray) {
        // 板置き場の板は、まず盤の真ん中に出す
        const [cx, cy] = centroidOf(floatVertices({ ...s, x: 0, y: 0 }));
        base = { ...s, inTray: false, x: lay.w / 2 - lay.ox - cx, y: lay.h / 2 - lay.oy - cy, snap: null };
        if (!dirs[key]) {
          replace(base);
          return;
        }
      }
      if (!dirs[key]) return;
      const step = e.shiftKey ? 1 : KEY_STEP;
      const [mx, my] = dirs[key];
      const moved = { ...base, x: base.x + mx * step, y: base.y + my * step, snap: null };
      replace(settle(moved, piecesRef.current, KEY_SNAP, 0));
    }
  };

  // ---- ボタン ----

  const hint = () => {
    if (solved || hints >= MAX_HINTS) return;
    const next = applyHint(piecesRef.current, puzzle);
    if (!next) return;
    touchStart();
    setPieces(next);
    setHints((h) => h + 1);
    trackToolUse('tangram', 'hint');
  };

  const choose = (p: Puzzle) => {
    begin(p, 'pick', level);
    setCategory(p.category);
  };

  const togglePrint = (id: string) => {
    setPrintIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= PRINT_MAX ? prev : [...prev, id]));
  };

  const print = () => {
    trackToolUse('tangram', 'print');
    window.setTimeout(() => window.print(), 50);
  };

  const sheetPuzzles = (printIds.length > 0 ? printIds.map((id) => findPuzzle(id)).filter((p): p is Puzzle => !!p) : [puzzle]).slice(0, PRINT_MAX);

  // ---- 表示 ----

  const sel = pieces.find((p) => p.id === selected) ?? null;
  const canFlip = sel ? KINDS[kindOf(sel.id)].chiral : false;
  const placedCount = pieces.filter((p) => !p.inTray && p.snap).length;
  const streakNow = today ? currentStreak(entry.lastClearedOn, today, entry.streak) : 0;
  const vbH = lay.h + TRAY_H;
  const selectedPiece = sel && !sel.inTray ? sel : null;

  let message: ReactNode = <span className="tg-note">板をドラッグして影に重ねます。タップで選んで ↺ ↻ で回せます</span>;
  if (solved && result) {
    message = (
      <span className="tg-clear">
        🎉 できた！ {formatTime(result.timeMs)}
        {hints > 0 ? `（ヒント ${hints}回）` : <BestBadge improved={result.improved} />}
      </span>
    );
  } else if (placedCount === 7) {
    message = <span className="tg-note">7まい置きました。まだ影からはみ出しているか、すき間があります</span>;
  } else if (daily && today) {
    message = <span className="tg-note">{today} の1問。同じ日は誰でも同じお題です</span>;
  }

  /** 板1まいの描画（選んでいる板は最後に描いて上に出す） */
  const renderPiece = (s: PieceState, i: number) => {
    const pts = screenVertices(s, lay);
    const floating = !s.inTray && !s.snap;
    const cls = [
      'tg-piece',
      info.mono ? 'tg-mono' : `tg-p${i}`,
      s.id === selected ? 'is-selected' : '',
      floating ? 'is-floating' : '',
      s.inTray ? 'is-tray' : '',
    ].join(' ');
    return (
      <g
        key={s.id}
        className={cls}
        data-piece={s.id}
        tabIndex={solved ? -1 : 0}
        role="button"
        aria-label={`${PIECE_NAMES[s.id]}（${s.inTray ? '板置き場' : s.snap ? '置いた' : '浮いている'}・${s.k * 45}°${s.flip ? '・裏' : ''}）`}
        aria-pressed={s.id === selected}
        onPointerDown={(e) => onPiecePointerDown(e, s.id)}
        onDoubleClick={() => turn(s.id, 0, true)}
        onFocus={() => setSelected(s.id)}
        onKeyDown={(e) => onPieceKeyDown(e, s.id)}
      >
        <path d={pathData(pts)} />
      </g>
    );
  };

  const order = PIECE_IDS.map((id, i) => ({ s: pieces.find((p) => p.id === id)!, i })).filter((x) => x.s);
  const drawOrder = [...order.filter((x) => x.s.id !== selected), ...order.filter((x) => x.s.id === selected)];

  return (
    <div className={`card tg-game tg-${level}`}>
      <div className="tg-screen">
        {/* 遊び方と段階。**畳まない**（画面の約束5） */}
        <div className="tg-modes">
          <div className="seg" role="group" aria-label="お題">
            <button
              type="button"
              className={daily ? 'active' : ''}
              aria-pressed={daily}
              onClick={() => today && begin(DAILY_ORDER[dailyIndex(today, DAILY_ORDER.length)], 'daily', level)}
            >
              今日の1問
            </button>
            <button
              type="button"
              className={!daily ? 'active' : ''}
              aria-pressed={!daily}
              onClick={() => {
                if (daily) begin(puzzle, 'pick', level);
                document.getElementById('tg-picker')?.setAttribute('open', '');
              }}
            >
              えらぶ
            </button>
          </div>
          <div className="seg tg-levels" role="group" aria-label="段階">
            {LEVELS.map((l) => (
              <button
                key={l.id}
                type="button"
                className={l.id === level ? 'active' : ''}
                aria-pressed={l.id === level}
                title={l.target}
                onClick={() => begin(puzzle, mode, l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>

        <RecordStrip
          items={[
            ...(entry.wins ? [{ label: 'できた', value: `${entry.wins}回` }] : []),
            ...(entry.bestTimeMs ? [{ label: 'ベスト', value: formatTime(entry.bestTimeMs) }] : []),
            ...(daily && streakNow > 0 ? [{ label: '連続', value: `${streakNow}日` }] : []),
            ...(cleared.length > 0 ? [{ label: '解いたお題', value: `${cleared.length}/${PUZZLES.length}` }] : []),
          ]}
        />

        {/* 見出しの行：お題の名前・時間（1行で固定。桁が増えても盤を動かさない） */}
        <div className="status-bar tg-status">
          <span className="tg-title">
            {daily ? '今日の1問' : 'お題'}：<strong>{puzzle.name}</strong>
          </span>
          <span className="tg-time">⏱ {formatTime(result?.timeMs ?? clockElapsed(clock, Math.max(now, clock.since ?? 0)))}</span>
        </div>

        <div className="tg-board" style={{ ['--tg-ratio' as string]: String(lay.w / vbH) }}>
          <svg
            ref={svgRef}
            className="tg-svg"
            viewBox={`0 0 ${lay.w} ${vbH}`}
            role="group"
            aria-label={`タングラムの盤（お題：${puzzle.name}）。下が板置き場。Tab で板を選び、矢印キーで動かし、R で回し、F で裏返します`}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onContextMenu={onContextMenu}
            onPointerDown={(e) => {
              // 板の外を押したら選択を外す（ページのスクロールは止めない）
              if (!(e.target as Element).closest?.('[data-piece]')) setSelected(null);
            }}
          >
            <rect className="tg-board-bg" x={0} y={0} width={lay.w} height={lay.h} />
            <rect className="tg-tray-bg" x={0} y={lay.h} width={lay.w} height={TRAY_H} />
            <g transform={`translate(${lay.ox} ${lay.oy})`} className={solved ? 'is-solved' : ''}>
              <Silhouette puzzle={puzzle} lines={info.lines} />
            </g>
            {drawOrder.map(({ s, i }) => renderPiece(s, i))}
          </svg>
        </div>

        {/* ボタンの行：親指の届く下端。何も選んでいないときは無効表示 */}
        <div className="tg-controls" role="group" aria-label="選んだ板の操作">
          <button type="button" className="btn" aria-label="左に45°回す" disabled={!sel || solved} onClick={() => sel && turn(sel.id, -1)}>
            ↺
          </button>
          <button type="button" className="btn" aria-label="右に45°回す" disabled={!sel || solved} onClick={() => sel && turn(sel.id, 1)}>
            ↻
          </button>
          <button
            type="button"
            className="btn"
            aria-label="裏返す（平行四辺形だけ）"
            disabled={!sel || !canFlip || solved}
            onClick={() => sel && turn(sel.id, 0, true)}
          >
            ⇋
          </button>
          <button type="button" className="btn" aria-label="板置き場に戻す" disabled={!selectedPiece || solved} onClick={() => selectedPiece && toTray(selectedPiece.id)}>
            ⤓
          </button>
          <button type="button" className="btn tg-hint" disabled={solved || hints >= MAX_HINTS} onClick={hint}>
            ヒント {MAX_HINTS - hints}
          </button>
        </div>

        {/* 出ても消えても盤が動かないよう、高さは常に確保しておく */}
        <p className="result-row tg-result" aria-live="polite">
          {message}
        </p>
        <p className="tg-visually-hidden" aria-live="polite">
          {live}
        </p>

        <div className="btn-row tg-actions">
          <button type="button" className="btn" onClick={() => begin(puzzle, mode, level)}>
            最初から
          </button>
          {!daily && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                const list = PUZZLES.filter((p) => p.category === puzzle.category);
                const next = list[(list.findIndex((p) => p.id === puzzle.id) + 1) % list.length];
                choose(next);
              }}
            >
              つぎのお題
            </button>
          )}
          <button type="button" className="btn" onClick={print}>
            印刷する{printIds.length > 0 ? `（${printIds.length}問）` : ''}
          </button>
        </div>

        <details className="game-tips tg-picker" id="tg-picker">
          <summary>お題をえらぶ・印刷するお題（{PUZZLES.length}問）</summary>
          <div className="seg tg-cats" role="group" aria-label="分類">
            {CATEGORIES.filter((c) => PUZZLES.some((p) => p.category === c.id)).map((c) => (
              <button key={c.id} type="button" className={c.id === category ? 'active' : ''} aria-pressed={c.id === category} onClick={() => setCategory(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
          <ul className="tg-list">
            {PUZZLES.filter((p) => p.category === category).map((p) => (
              <li key={p.id} className={p.id === puzzle.id ? 'is-current' : ''}>
                <button type="button" className="tg-thumb" onClick={() => choose(p)} aria-label={`${p.name}で遊ぶ`}>
                  <svg viewBox={viewBoxOf(p)} aria-hidden="true">
                    <Silhouette puzzle={p} lines="none" />
                  </svg>
                  <span>
                    {p.name}
                    {cleared.includes(p.id) ? ' ✓' : ''}
                  </span>
                </button>
                <label className="tg-print-check">
                  <input
                    type="checkbox"
                    checked={printIds.includes(p.id)}
                    disabled={!printIds.includes(p.id) && printIds.length >= PRINT_MAX}
                    onChange={() => togglePrint(p.id)}
                  />
                  印刷
                </label>
              </li>
            ))}
          </ul>
          <p className="tg-note">
            印刷に入れたお題（{printIds.length}/{PRINT_MAX}）を「印刷する」で A4 に並べます。選んでいなければ、いま遊んでいるお題を印刷します。
          </p>
        </details>

        <details className="game-tips">
          <summary>操作のしかた</summary>
          <ul>
            <li>パソコン：ドラッグで動かす・ホイールか右クリックで45°回す・ダブルクリックで裏返す（平行四辺形だけ）</li>
            <li>スマホ：板をタップで選んで ↺ ↻ ⇋ のボタン、ドラッグで動かす</li>
            <li>キーボード：Tab で板を選ぶ・矢印キーで動かす（Shift で大きく）・R／Shift+R で回す・F で裏返す・Delete で板置き場へ</li>
            <li>板の角を、影の角かほかの板の角に近づけると、ぴったり吸い付きます。吸い付いていない板（うすい板）は、置いていない扱いです</li>
          </ul>
        </details>
      </div>

      {/* 印刷用の紙。画面では隠し、@media print でこれだけを出す */}
      <div className="tg-sheet" data-print="tg-sheet" aria-hidden="true">
        <section className="tg-page">
          <p className="tg-sheet-head">
            <span>なまえ ＿＿＿＿＿＿＿＿＿＿</span>
            <span>ひづけ ＿＿＿＿＿＿＿＿</span>
          </p>
          <p className="tg-sheet-title">タングラム　7まいの板で、かげの形をつくろう</p>
          <div className={sheetPuzzles.length === 1 ? 'tg-sheet-one' : 'tg-sheet-grid'}>
            {sheetPuzzles.map((p) => (
              <figure key={p.id} className="tg-print-cell">
                <svg viewBox={viewBoxOf(p)} className="tg-print-svg">
                  <Silhouette puzzle={p} lines={info.lines} className="tg-print-shadow" />
                </svg>
                <figcaption>{p.name}</figcaption>
              </figure>
            ))}
          </div>
          <p className="tg-sheet-foot">{PRINT_URL}</p>
        </section>
        <section className="tg-page tg-answers">
          <p className="tg-sheet-title">こたえ（ならべかたの一例）</p>
          <div className="tg-sheet-grid">
            {sheetPuzzles.map((p) => (
              <figure key={p.id} className="tg-print-cell">
                <svg viewBox={viewBoxOf(p)} className="tg-print-svg">
                  <Silhouette puzzle={p} lines="answer" className="tg-print-answer" />
                </svg>
                <figcaption>{p.name}</figcaption>
              </figure>
            ))}
          </div>
          <p className="tg-sheet-foot">{PRINT_URL}</p>
        </section>
        <section className="tg-page tg-template">
          <p className="tg-sheet-title">型紙（線にそって切りぬいて使います）</p>
          <svg viewBox="-0.2 -0.2 4.4 4.4" className="tg-template-svg">
            {PIECE_SETS.tangram.pieces.map((sp) => {
              const pose = TEMPLATE.answer.find((a) => a.id === sp.id)!;
              return <path key={sp.id} className="tg-template-piece" d={pathData(poseVertices(pose).map(xyFloat))} />;
            })}
          </svg>
          <p className="tg-sheet-foot">{PRINT_URL}</p>
        </section>
      </div>
    </div>
  );
}

/** 型紙は 4×4 の正方形に並べた形（`shape-square` のお題の答え） */
const TEMPLATE: Puzzle = findPuzzle('shape-square') ?? PUZZLES[0];
