'use client';

/**
 * ジグソーパズルの画面。
 *
 * 仕様: docs/features/game-jigsaw.md
 *
 * ピースの形・落とし先の判定・山の並び・ヒント・今日の1枚・保存の形は `lib/jigsaw.ts`（純関数）。
 * ここは**入力（ドラッグ・タップ・キーボード・写真の読み込み）と canvas への描画だけ**。
 *
 * ## 描画
 *
 * canvas 1 枚に盤・置きっぱなしのピース・山を描く（150 ピースでも DOM を増やさない）。
 * 絵は盤の大きさの offscreen canvas（`pic`）に1回だけ描き、ピースはそこから切り抜いた
 * スプライトをキャッシュする（盤の大きさが変わったら作り直す）。輪郭は `Path2D` をキャッシュ。
 *
 * ## ドラッグの部品
 *
 * `lib/card-drag.ts` から使うのは `isDragDistance`（タップかドラッグかの閾値）と
 * `createClickGuard`（ドラッグのあとの click を捨てる）だけ。落とし先の判定は
 * `lib/jigsaw.ts` の `resolveDrop`。`DropTarget`・`pickDrop` は使わない（ソリティア3本の部品なので広げない）。
 *
 * ## 写真
 *
 * 選んだ写真は**端末の中だけ**で扱う。読み込みに使う URL はその場で `revokeObjectURL` し、
 * 縮めた写真は canvas に持つだけ。送信も保存もしない（途中の状態の保存にも写真は入れない）。
 * 計測（`trackToolUse`）には出どころとピース数だけを載せ、画像の情報は一切載せない。
 *
 * ## キーボードと読み上げ
 *
 * canvas の中は読み上げソフトから見えないので、canvas の外に視覚的に隠したピースの一覧
 * （`role="listbox"`）を置く。上下で選んで Enter で持ち上げ、矢印でマスを動かして Enter で置く。
 * Esc で取り消し、回転ありのときは R で右に回す。結果は `aria-live="polite"` で読む。
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type WheelEvent,
} from 'react';
import { createClickGuard, isDragDistance } from '@/lib/card-drag';
import {
  applyDrop,
  canResume,
  cellName,
  clampCount,
  clearAction,
  cropRect,
  DAILY_COUNT,
  dailyPick,
  gatherAll,
  gridFor,
  hintPiece,
  homeOf,
  isComplete,
  isSelectable,
  loosePieces,
  makeCut,
  moveCursor,
  newPuzzle,
  newSeed,
  orientationOf,
  PIECE_COUNTS,
  pieceName,
  piecePath,
  remaining,
  resolveDrop,
  rotatePiece,
  TAB_HEIGHT,
  takeHint,
  trayPieces,
  variantOf,
  browserStorage,
  clampPoint,
  photoTargetWidth,
  workBounds,
  readResume,
  writeResume,
  WIDE_MIN_PX,
  type Bounds,
  type Cut,
  type Drop,
  type Grid,
  type Orientation,
  type PieceCount,
  type Puzzle,
  type SaveData,
  type Source,
  type TrayFilter,
} from '@/lib/jigsaw';
import { ART_CATEGORIES, ARTS, artById, artSvg, type JigsawArt } from '@/lib/jigsaw-art';
import { currentStreak, localDateKey, mulberry32 } from '@/lib/daily';
import { trackToolUse } from '@/lib/analytics';
import { BestBadge, RecordStrip, useRecords, useStopwatch } from '@/app/_records/Records';
import { formatTime, type Improved } from '@/lib/records';

type Phase = 'idle' | 'playing' | 'preview' | 'need-photo' | 'done';

const SOURCES: { id: Source; label: string }[] = [
  { id: 'art', label: '絵を選ぶ' },
  { id: 'daily', label: '今日の1枚' },
  { id: 'photo', label: '写真' },
];

const FILTERS: { id: TrayFilter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'edge', label: 'ふち' },
  { id: 'inner', label: 'なか' },
];

/** 写真を縮める先の長い辺（px） */
const PHOTO_MAX_PX = 1600;
/** 山のピースの最小の大きさ（マスの一辺。指で持つので 44px を割らない） */
const TRAY_MIN = 44;
/** スマホの山の段の高さ（px） */
const TRAY_ROW = 72;
/** スマホの山の段の両端に描く ‹ › の幅（px。押す先なので 44px） */
const ARROW_W = 44;
/** 凸のぶんの余白（1マスに対する比率） */
const PAD = TAB_HEIGHT;
/** ヒントの光りを出しておく時間（ms） */
const HINT_MS = 2600;

interface Layout {
  width: number;
  height: number;
  wide: boolean;
  cell: number;
  /** 盤の左上（canvas の px） */
  bx: number;
  by: number;
  /** 置きっぱなしにできる範囲（canvas の px） */
  work: { x: number; y: number; w: number; h: number };
  /** 山の範囲（canvas の px） */
  tray: { x: number; y: number; w: number; h: number };
  /** 山のピースのマスの一辺と、並べる間隔 */
  tcell: number;
  pitch: number;
  perPage: number;
}

function computeLayout(width: number, height: number, grid: Grid): Layout {
  const wide = width >= 520;
  if (wide) {
    const tw = Math.min(220, Math.max(132, Math.round(width * 0.26)));
    const workW = width - tw - 10;
    const cell = Math.max(8, Math.floor(Math.min(workW / (grid.cols + 0.7), height / (grid.rows + 0.7))));
    const bx = Math.round((workW - cell * grid.cols) / 2);
    const by = Math.round((height - cell * grid.rows) / 2);
    const tcell = Math.min(60, Math.max(TRAY_MIN, cell));
    const pitch = Math.ceil(tcell * (1 + 2 * PAD));
    const cols = Math.max(1, Math.floor((tw - 4) / pitch));
    const rows = Math.max(1, Math.floor((height - 4) / pitch));
    return {
      width,
      height,
      wide,
      cell,
      bx,
      by,
      work: { x: 0, y: 0, w: workW, h: height },
      tray: { x: width - tw, y: 0, w: tw, h: height },
      tcell,
      pitch,
      perPage: cols * rows,
    };
  }
  const boardH = height - TRAY_ROW - 8;
  const cell = Math.max(8, Math.floor(Math.min(width / grid.cols, boardH / grid.rows)));
  const usedH = cell * grid.rows + 8 + TRAY_ROW;
  const tcell = Math.floor((TRAY_ROW - 4) / (1 + 2 * PAD));
  const pitch = Math.ceil(tcell * (1 + 2 * PAD));
  return {
    width,
    height: usedH,
    wide,
    cell,
    bx: Math.round((width - cell * grid.cols) / 2),
    by: 0,
    work: { x: 0, y: 0, w: width, h: cell * grid.rows },
    tray: { x: 0, y: usedH - TRAY_ROW, w: width, h: TRAY_ROW },
    tcell,
    pitch,
    // 両端の 44px は山のページをめくる ‹ › （canvas に描く）
    perPage: Math.max(1, Math.floor((width - 2 * ARROW_W) / pitch)),
  };
}

/** 置きっぱなしにできる範囲を盤に対する比率に直す */
function boundsOf(l: Layout, grid: Grid): Bounds {
  return workBounds(l, grid);
}

/** 山の i 番目（ページ内）の枠の中心 */
function slotCenter(l: Layout, k: number): { x: number; y: number } {
  if (l.wide) {
    const cols = Math.max(1, Math.floor((l.tray.w - 4) / l.pitch));
    const offX = l.tray.x + (l.tray.w - cols * l.pitch) / 2;
    return { x: offX + (k % cols) * l.pitch + l.pitch / 2, y: l.tray.y + 2 + Math.floor(k / cols) * l.pitch + l.pitch / 2 };
  }
  const offX = ARROW_W + (l.tray.w - 2 * ARROW_W - l.perPage * l.pitch) / 2;
  return { x: offX + k * l.pitch + l.pitch / 2, y: l.tray.y + l.tray.h / 2 };
}

function inRect(p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/**
 * 写真を読み込み、向き（EXIF）を反映して長い辺 PHOTO_MAX_PX までに縮めた canvas にする。
 *
 * まず `<img>` で大きさだけを知り、`createImageBitmap` に縮めた幅（`resizeWidth`）を渡して
 * 原寸のビットマップを作らずにデコードする。`createImageBitmap` が無い・`imageOrientation` や
 * `resizeWidth` を知らずに reject するブラウザ（古めの Safari / Firefox）では、`<img>` を描く経路へ移る
 * （`<img>` も既定で EXIF の向きを反映する）。読み込みに使った URL は最後に必ず捨てる
 */
async function loadPhoto(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image'));
      img.src = url;
    });
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    const tw = photoTargetWidth(w0, h0, PHOTO_MAX_PX);
    const draw = (source: CanvasImageSource, w: number, h: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w));
      canvas.height = Math.max(1, Math.round(h));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      return canvas;
    };
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, {
          imageOrientation: 'from-image',
          resizeWidth: tw,
          resizeQuality: 'high',
        });
        try {
          return draw(bitmap, bitmap.width, bitmap.height);
        } finally {
          bitmap.close();
        }
      } catch {
        // 下の <img> の経路へ
      }
    }
    return draw(img, tw, (h0 * tw) / w0);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 自前の絵を盤の大きさの canvas に描く（SVG は Blob の URL で読み、すぐ捨てる） */
function renderArt(art: JigsawArt, w: number, h: number): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([artSvg(art, w, h)], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (ctx) ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('svg'));
    };
    img.src = url;
  });
}

function cssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

interface DragState {
  index: number;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  /** つかんだ点からピースのマスの左上までのずれ（マウス） */
  offX: number;
  offY: number;
  x: number;
  y: number;
  dragging: boolean;
}

export default function Game() {
  const [source, setSource] = useState<Source>('art');
  const [artId, setArtId] = useState<string>(ARTS[0].id);
  const [count, setCount] = useState<PieceCount>(24);
  const [rotateOpt, setRotateOpt] = useState(false);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [filter, setFilter] = useState<TrayFilter>('all');
  const [page, setPage] = useState(0);
  const [ghost, setGhost] = useState(false);
  const [peek, setPeek] = useState(false);
  const [hinted, setHinted] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursor] = useState<{ col: number; row: number } | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [live, setLive] = useState('');
  const [today, setToday] = useState<string | null>(null);
  const [vw, setVw] = useState(1024);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [picVersion, setPicVersion] = useState(0);
  const [photoError, setPhotoError] = useState(false);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [result, setResult] = useState<{ timeMs: number; hints: number; improved: Improved; streak?: number } | null>(null);
  const [frame, setFrame] = useState(0);
  const [setupOpen, setSetupOpen] = useState(false);

  const records = useRecords('jigsaw');
  const timer = useStopwatch();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const picRef = useRef<HTMLCanvasElement | null>(null);
  const spritesRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const pathsRef = useRef<Map<number, Path2D>>(new Map());
  const photoRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const guard = useRef(createClickGuard());
  const offsetMs = useRef(0);
  const counted = useRef(false);
  const notified = useRef(false);
  const pendingResume = useRef<SaveData | null>(null);
  const hintTimer = useRef<number | null>(null);
  const meta = useRef<{ source: Source; artId?: string; date?: string; count: PieceCount }>({ source: 'art', count: 24 });

  const grid: Grid | null = puzzle ? { cols: puzzle.cols, rows: puzzle.rows } : null;
  const cut: Cut | null = useMemo(() => (puzzle ? makeCut({ cols: puzzle.cols, rows: puzzle.rows }, puzzle.seed) : null), [puzzle?.cols, puzzle?.rows, puzzle?.seed]); // eslint-disable-line react-hooks/exhaustive-deps
  const layout = useMemo(() => (grid && size.w > 0 ? computeLayout(size.w, size.h, grid) : null), [grid?.cols, grid?.rows, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const playSource = meta.current.source;
  const playCount = meta.current.count;
  const variant = variantOf(playSource, playCount);
  const entry = records.entry(variant);
  const art = artById(artId) ?? ARTS[0];
  const artMax = source === 'photo' ? undefined : source === 'daily' ? DAILY_COUNT : art.maxPieces;

  const tray = useMemo(() => (puzzle ? trayPieces(puzzle, filter) : []), [puzzle, filter]);
  const pages = layout ? Math.max(1, Math.ceil(tray.length / layout.perPage)) : 1;
  const pageNow = Math.min(page, pages - 1);
  const trayShown = layout ? tray.slice(pageNow * layout.perPage, (pageNow + 1) * layout.perPage) : [];
  /** 読み上げ用の一覧：山（絞り込みに関係なく全部）→ 置きっぱなし */
  const listItems = useMemo(() => (puzzle ? [...trayPieces(puzzle, 'all'), ...loosePieces(puzzle)] : []), [puzzle]);

  // ---- 大きさ ----

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      setVw(window.innerWidth);
      setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // ---- 保存 ----

  const save = useCallback(
    (p: Puzzle | null) => {
      if (!p) return;
      const m = meta.current;
      writeResume(browserStorage(), { source: m.source, artId: m.artId, date: m.date, count: m.count, puzzle: p, elapsedMs: offsetMs.current + timer.ms });
    },
    [timer.ms],
  );

  // ---- 始める ----

  const resetPlay = useCallback(() => {
    timer.reset();
    offsetMs.current = 0;
    counted.current = false;
    notified.current = false;
    setResult(null);
    setSelected(null);
    setCursor(null);
    setActive(null);
    setHinted(null);
    setPage(0);
    setFilter('all');
    dragRef.current = null;
  }, [timer]);

  /** 自前の絵・今日の1枚で始める */
  const beginArt = useCallback(
    (nextSource: 'art' | 'daily', nextArtId: string, nextCount: PieceCount, rotate: boolean) => {
      const key = localDateKey();
      setToday(key);
      resetPlay();
      // 新しい盤にしたら前の続きは捨てる（最初の操作の前に再読み込みすると前の盤が戻っていた）
      writeResume(browserStorage(), null);
      const portrait = window.innerWidth < WIDE_MIN_PX;
      const orientation: Orientation = portrait ? 'portrait' : 'landscape';
      if (nextSource === 'daily') {
        const pick = dailyPick(key);
        const g = gridFor(DAILY_COUNT, orientation);
        meta.current = { source: 'daily', artId: pick.art.id, date: key, count: DAILY_COUNT };
        setArtId(pick.art.id);
        setPuzzle(newPuzzle({ ...g, seed: pick.seed, rotate: false }, mulberry32(pick.seed)));
      } else {
        const g = gridFor(nextCount, orientation);
        const seed = newSeed(Math.random);
        meta.current = { source: 'art', artId: nextArtId, count: nextCount };
        setPuzzle(newPuzzle({ ...g, seed, rotate }, Math.random));
      }
      setPhase('playing');
      setSetupOpen(false);
      setLive('');
    },
    [resetPlay],
  );

  /** 写真で始める（切り抜きのプレビューから「始める」） */
  const beginPhoto = useCallback(
    (nextCount: PieceCount, rotate: boolean) => {
      const photo = photoRef.current;
      if (!photo) return;
      resetPlay();
      setToday(localDateKey());
      writeResume(browserStorage(), null);
      const g = gridFor(nextCount, orientationOf(photo.width, photo.height));
      const seed = newSeed(Math.random);
      meta.current = { source: 'photo', count: nextCount };
      setPuzzle(newPuzzle({ ...g, seed, rotate }, Math.random));
      setSetupOpen(false);
      setPhase('playing');
      setLive('');
    },
    [resetPlay],
  );

  /** 写真を選んだ直後：並びを向きに合わせて、切り抜く範囲を盤に見せる */
  const previewPhoto = useCallback(
    (nextCount: PieceCount) => {
      const photo = photoRef.current;
      if (!photo) return;
      resetPlay();
      const g = gridFor(nextCount, orientationOf(photo.width, photo.height));
      meta.current = { source: 'photo', count: nextCount };
      // 盤の形を決めるためだけの盤（まだ始めていない。保存もしない）
      setPuzzle(newPuzzle({ ...g, seed: 1, rotate: false }, mulberry32(1)));
      setPhase('preview');
    },
    [resetPlay],
  );

  const resumeFrom = useCallback(
    (data: SaveData) => {
      resetPlay();
      setToday(localDateKey());
      meta.current = { source: data.source, artId: data.artId, date: data.date, count: data.count };
      offsetMs.current = data.elapsedMs;
      counted.current = true;
      setSource(data.source);
      setCount(data.count);
      if (data.artId) setArtId(data.artId);
      setRotateOpt(data.puzzle.rotate);
      setPuzzle(data.puzzle);
      setPhase('playing');
      setLive('続きから再開しました');
    },
    [resetPlay],
  );

  // マウント時：続きがあれば再開、なければ最初の絵で始める
  useEffect(() => {
    const saved = readResume(browserStorage());
    const key = localDateKey();
    setToday(key);
    if (canResume(saved, key)) {
      if (saved.source === 'photo') {
        pendingResume.current = saved;
        meta.current = { source: 'photo', count: saved.count };
        setSource('photo');
        setCount(saved.count);
        setPhase('need-photo');
        return;
      }
      resumeFrom(saved);
      return;
    }
    beginArt('art', ARTS[0].id, clampCount(24, window.innerWidth), false);
    // マウント時に一度だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 閉じる・隠れるときに経過時間ごと保存する
  useEffect(() => {
    const onHide = () => {
      if (phase === 'playing' && counted.current) save(puzzle);
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [phase, puzzle, save]);

  // ---- 絵（pic）とスプライト ----

  const picKey = phase === 'need-photo' || !puzzle || !layout ? null : `${meta.current.source}|${meta.current.artId}|${puzzle.cols}x${puzzle.rows}|${layout.cell}|${hasPhoto}`;

  useEffect(() => {
    if (!picKey || !puzzle || !layout) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(layout.cell * puzzle.cols * dpr);
    const h = Math.round(layout.cell * puzzle.rows * dpr);
    let cancelled = false;
    const done = (c: HTMLCanvasElement) => {
      if (cancelled) return;
      picRef.current = c;
      spritesRef.current = new Map();
      setPicVersion((v) => v + 1);
    };
    const m = meta.current;
    if (m.source === 'photo') {
      const photo = photoRef.current;
      if (!photo) return;
      const r = cropRect(photo.width, photo.height, puzzle);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d')?.drawImage(photo, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
      done(c);
    } else {
      const a = artById(m.artId ?? '') ?? ARTS[0];
      renderArt(a, w, h).then(done, () => {});
    }
    return () => {
      cancelled = true;
    };
    // picKey が絵・並び・大きさをまとめて表している
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picKey]);

  // 輪郭は切り方が変わったときだけ作り直す
  useEffect(() => {
    pathsRef.current = new Map();
    spritesRef.current = new Map();
  }, [cut]);

  const pathOf = useCallback(
    (i: number): Path2D | null => {
      if (!cut || typeof Path2D === 'undefined') return null;
      let p = pathsRef.current.get(i);
      if (!p) {
        p = new Path2D(piecePath(cut, i));
        pathsRef.current.set(i, p);
      }
      return p;
    },
    [cut],
  );

  const spriteOf = useCallback(
    (i: number): HTMLCanvasElement | null => {
      const pic = picRef.current;
      if (!pic || !puzzle) return null;
      let s = spritesRef.current.get(i);
      if (s) return s;
      const path = pathOf(i);
      if (!path) return null;
      const cellPx = pic.width / puzzle.cols;
      const side = Math.ceil(cellPx * (1 + 2 * PAD));
      s = document.createElement('canvas');
      s.width = side;
      s.height = side;
      const ctx = s.getContext('2d');
      if (!ctx) return null;
      const col = i % puzzle.cols;
      const row = Math.floor(i / puzzle.cols);
      ctx.translate(PAD * cellPx, PAD * cellPx);
      ctx.scale(cellPx, cellPx);
      ctx.save();
      ctx.clip(path);
      ctx.drawImage(pic, -col, -row, puzzle.cols, puzzle.rows);
      ctx.restore();
      ctx.lineWidth = 2 / cellPx;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.stroke(path);
      ctx.lineWidth = 1 / cellPx;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.stroke(path);
      spritesRef.current.set(i, s);
      return s;
    },
    [pathOf, puzzle],
  );

  // ---- 位置 ----

  /** 置きっぱなしのピースの左上（canvas の px） */
  const loosePx = useCallback(
    (x: number, y: number) => {
      if (!layout || !puzzle) return { x: 0, y: 0 };
      return { x: layout.bx + x * layout.cell * puzzle.cols, y: layout.by + y * layout.cell * puzzle.rows };
    },
    [layout, puzzle],
  );

  /**
   * 置きっぱなしのピースの左上（canvas の px）。**いまの置ける範囲に収めてから**描く・当てる
   * （窓を狭めた・端末を回した・別の大きさの窓で再開したときに、canvas の外へ出て掴めなくなるのを防ぐ）
   */
  const looseTopLeft = useCallback(
    (x: number, y: number) => {
      if (!layout || !puzzle) return { x: 0, y: 0 };
      const c = clampPoint(x, y, boundsOf(layout, puzzle));
      return loosePx(c.x, c.y);
    },
    [layout, puzzle, loosePx],
  );

  /** canvas の px の左上を盤に対する比率に直す */
  const toRatio = useCallback(
    (px: number, py: number) => {
      if (!layout || !puzzle) return { x: 0, y: 0 };
      return { x: (px - layout.bx) / (layout.cell * puzzle.cols), y: (py - layout.by) / (layout.cell * puzzle.rows) };
    },
    [layout, puzzle],
  );

  /** ドラッグ中のピースの左上（指のときは左上にずらして指に隠れないようにする） */
  const dragTopLeft = useCallback(
    (d: DragState) => {
      if (!layout) return { x: d.x, y: d.y };
      if (d.pointerType === 'mouse') return { x: d.x - d.offX, y: d.y - d.offY };
      const shift = Math.max(28, layout.cell * 0.7);
      return { x: d.x - shift - layout.cell / 2, y: d.y - shift - layout.cell / 2 };
    },
    [layout],
  );

  // ---- 描画 ----

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = layout.width;
    const H = layout.height;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx || !puzzle) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const surface2 = cssVar('--surface-2', '#f3f1ed');
    const border = cssVar('--border', '#e5e2dd');
    const accent = cssVar('--accent', '#15803d');
    const muted = cssVar('--muted', '#6f6a65');
    const cell = layout.cell;
    const bw = cell * puzzle.cols;
    const bh = cell * puzzle.rows;
    const pic = picRef.current;

    // 盤
    ctx.fillStyle = surface2;
    ctx.fillRect(layout.bx, layout.by, bw, bh);
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    for (let c = 1; c < puzzle.cols; c++) {
      ctx.beginPath();
      ctx.moveTo(layout.bx + c * cell + 0.5, layout.by);
      ctx.lineTo(layout.bx + c * cell + 0.5, layout.by + bh);
      ctx.stroke();
    }
    for (let r = 1; r < puzzle.rows; r++) {
      ctx.beginPath();
      ctx.moveTo(layout.bx, layout.by + r * cell + 0.5);
      ctx.lineTo(layout.bx + bw, layout.by + r * cell + 0.5);
      ctx.stroke();
    }
    if (pic && (ghost || phase === 'preview' || phase === 'done')) {
      ctx.globalAlpha = phase === 'preview' || phase === 'done' ? 1 : 0.25;
      ctx.drawImage(pic, layout.bx, layout.by, bw, bh);
      ctx.globalAlpha = 1;
    }

    const drawPiece = (i: number, x: number, y: number, c: number, rot: number, alpha = 1) => {
      const s = spriteOf(i);
      if (!s) return;
      const side = c * (1 + 2 * PAD);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x + c / 2, y + c / 2);
      if (rot) ctx.rotate((rot * Math.PI) / 2);
      ctx.drawImage(s, -side / 2, -side / 2, side, side);
      ctx.restore();
    };
    const ring = (x: number, y: number, c: number, color: string, w = 3) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.strokeRect(x - 2, y - 2, c + 4, c + 4);
      ctx.restore();
    };

    if (phase !== 'preview' && phase !== 'done') {
      // 固定済み
      puzzle.pieces.forEach((s, i) => {
        if (s.at !== 'placed') return;
        const h = homeOf(puzzle, i);
        const p = loosePx(h.x, h.y);
        drawPiece(i, p.x, p.y, cell, 0);
      });
    }
    ctx.strokeStyle = muted;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(layout.bx - 0.75, layout.by - 0.75, bw + 1.5, bh + 1.5);

    // 完成図（押しているあいだだけ）
    if (pic && peek) {
      ctx.globalAlpha = 0.85;
      ctx.drawImage(pic, layout.bx, layout.by, bw, bh);
      ctx.globalAlpha = 1;
    }

    const drag = dragRef.current?.dragging ? dragRef.current : null;

    // 山
    ctx.fillStyle = surface2;
    ctx.fillRect(layout.tray.x, layout.tray.y, layout.tray.w, layout.tray.h);
    if (phase === 'playing') {
      trayShown.forEach((i, k) => {
        if (drag?.index === i) return;
        const s = puzzle.pieces[i];
        const center = slotCenter(layout, k);
        const tc = layout.tcell;
        drawPiece(i, center.x - tc / 2, center.y - tc / 2, tc, s.at === 'tray' ? s.rot : 0);
        if (selected === i || active === i) ring(center.x - tc / 2, center.y - tc / 2, tc, accent);
        if (hinted === i) ring(center.x - tc / 2, center.y - tc / 2, tc, '#f59e0b', 4);
      });
      if (!layout.wide) {
        ctx.save();
        ctx.font = 'bold 26px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const cy = layout.tray.y + layout.tray.h / 2;
        ctx.fillStyle = pageNow > 0 ? accent : border;
        ctx.fillText('‹', ARROW_W / 2, cy);
        ctx.fillStyle = pageNow < pages - 1 ? accent : border;
        ctx.fillText('›', layout.width - ARROW_W / 2, cy);
        ctx.restore();
      }
      if (tray.length === 0) {
        ctx.fillStyle = muted;
        ctx.font = '13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(filter === 'all' ? '山は空です' : '絞り込みに合うピースはありません', layout.tray.x + layout.tray.w / 2, layout.tray.y + layout.tray.h / 2);
      }

      // 置きっぱなし
      for (const i of loosePieces(puzzle)) {
        if (drag?.index === i) continue;
        const s = puzzle.pieces[i];
        if (s.at !== 'loose') continue;
        const p = looseTopLeft(s.x, s.y);
        drawPiece(i, p.x, p.y, cell, s.rot);
        if (selected === i || active === i) ring(p.x, p.y, cell, accent);
        if (hinted === i) ring(p.x, p.y, cell, '#f59e0b', 4);
      }

      // ヒントの正しい位置
      if (hinted !== null) {
        const h = homeOf(puzzle, hinted);
        const p = loosePx(h.x, h.y);
        ctx.save();
        ctx.setLineDash([6, 4]);
        ring(p.x, p.y, cell, '#f59e0b', 3);
        ctx.restore();
      }

      // キーボードで運んでいるピース（置き場所に薄く重ねる）
      if (cursor && active !== null) {
        const s = puzzle.pieces[active];
        const p = loosePx(cursor.col / puzzle.cols, cursor.row / puzzle.rows);
        drawPiece(active, p.x, p.y, cell, s.at === 'placed' ? 0 : s.rot, 0.75);
        ring(p.x, p.y, cell, accent);
      }

      // ドラッグ中（いちばん上）
      if (drag) {
        const s = puzzle.pieces[drag.index];
        const tl = dragTopLeft(drag);
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.35)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        drawPiece(drag.index, tl.x, tl.y, cell, s.at === 'placed' ? 0 : s.rot);
        ctx.restore();
      }
    }
  }, [layout, puzzle, picVersion, ghost, peek, phase, trayShown, tray.length, filter, selected, active, hinted, cursor, frame, spriteOf, loosePx, looseTopLeft, dragTopLeft, pageNow, pages]);

  // ---- 進行 ----

  const showHintFor = useCallback((i: number | null) => {
    if (hintTimer.current !== null) window.clearTimeout(hintTimer.current);
    setHinted(i);
    if (i !== null) hintTimer.current = window.setTimeout(() => setHinted(null), HINT_MS);
  }, []);

  useEffect(() => () => {
    if (hintTimer.current !== null) window.clearTimeout(hintTimer.current);
  }, []);

  /** 1手目で記録と時計を始める */
  const touch = useCallback(() => {
    if (!counted.current) {
      counted.current = true;
      records.start(variant);
      trackToolUse('jigsaw', `start-${meta.current.source}-${meta.current.count}`);
    }
    timer.begin();
  }, [records, timer, variant]);

  /** 落とし先を反映して、結果を読み上げる */
  const commit = useCallback(
    (i: number, drop: Drop) => {
      if (!puzzle || phase !== 'playing') return;
      touch();
      const next = applyDrop(puzzle, i, drop);
      setPuzzle(next);
      setSelected(null);
      // キーボードで選んでいたピースを固定したら、選択を外す（固定済みのピースで Enter が効かないように）
      if (drop.kind === 'placed' && active === i) setActive(null);
      if (hinted === i) showHintFor(null);
      const left = remaining(next);
      if (drop.kind === 'placed') setLive(`固定しました。残り${left}枚`);
      else if (drop.kind === 'tray') setLive('山へ戻しました');
      else setLive('ここではありません。置いておきました');
      if (!isComplete(next)) save(next);
    },
    [puzzle, phase, touch, hinted, showHintFor, save, active],
  );

  // 完成の判定。時間は止めた瞬間の値で固定する
  useEffect(() => {
    if (!puzzle || phase !== 'playing' || notified.current || !isComplete(puzzle)) return;
    notified.current = true;
    const timeMs = offsetMs.current + timer.stop();
    const m = meta.current;
    const v = variantOf(m.source, m.count);
    trackToolUse('jigsaw', clearAction(m.source, m.count));
    const { entry: after, improved } = records.finish(
      { outcome: 'win', timeMs, ...(m.source === 'daily' && m.date ? { clearedOn: m.date } : {}) },
      v,
    );
    writeResume(browserStorage(), null);
    setResult({ timeMs, hints: puzzle.hints, improved, streak: m.source === 'daily' ? after.streak : undefined });
    setPhase('done');
    setLive(`完成しました。${formatTime(timeMs)}`);
  }, [puzzle, phase, records, timer]);

  // ---- ポインタ ----

  const localPoint = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** 点の下のピース（置きっぱなしの上から → 山） */
  const hitPiece = useCallback(
    (pt: { x: number; y: number }): { index: number; x: number; y: number; c: number } | null => {
      if (!puzzle || !layout) return null;
      const order = loosePieces(puzzle).reverse();
      for (const i of order) {
        const s = puzzle.pieces[i];
        if (s.at !== 'loose') continue;
        const p = looseTopLeft(s.x, s.y);
        const m = layout.cell * 0.1;
        if (pt.x >= p.x - m && pt.x <= p.x + layout.cell + m && pt.y >= p.y - m && pt.y <= p.y + layout.cell + m) {
          return { index: i, x: p.x, y: p.y, c: layout.cell };
        }
      }
      if (inRect(pt, layout.tray)) {
        for (let k = 0; k < trayShown.length; k++) {
          const c = slotCenter(layout, k);
          if (Math.abs(pt.x - c.x) <= layout.pitch / 2 && Math.abs(pt.y - c.y) <= layout.pitch / 2) {
            const tc = layout.tcell;
            return { index: trayShown[k], x: c.x - tc / 2, y: c.y - tc / 2, c: tc };
          }
        }
      }
      return null;
    },
    [puzzle, layout, looseTopLeft, trayShown],
  );

  /** 点にピースを置く（タップで置くとき・指を離したとき）。点はピースの中心 */
  const dropAtCenter = useCallback(
    (i: number, cx: number, cy: number, overTray: boolean) => {
      if (!puzzle || !layout) return;
      const r = toRatio(cx - layout.cell / 2, cy - layout.cell / 2);
      commit(i, resolveDrop(puzzle, i, { ...r, overTray }, boundsOf(layout, puzzle)));
    },
    [puzzle, layout, toRatio, commit],
  );

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (phase !== 'playing' || !layout) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const pt = localPoint(e);
    const hit = hitPiece(pt);
    if (!hit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // つかんだ点のずれは、盤の大きさのピースに直して持つ（山のピースは小さく描いているため）
    const k = layout.cell / hit.c;
    dragRef.current = {
      index: hit.index,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX: pt.x,
      startY: pt.y,
      offX: (pt.x - hit.x) * k,
      offY: (pt.y - hit.y) * k,
      x: pt.x,
      y: pt.y,
      dragging: false,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const pt = localPoint(e);
    d.x = pt.x;
    d.y = pt.y;
    if (!d.dragging && isDragDistance(pt.x - d.startX, pt.y - d.startY)) {
      d.dragging = true;
      setSelected(null);
      setCursor(null);
    }
    if (d.dragging) setFrame((f) => f + 1);
  };

  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!d.dragging || !layout) return;
    // ドラッグのあとに来る click を、タップの経路に流さない
    guard.current.arm();
    requestAnimationFrame(() => guard.current.disarm());
    const tl = dragTopLeft(d);
    const pt = localPoint(e);
    // 山の上で離したら山へ戻す（判定は指・カーソルの位置で）
    dropAtCenter(d.index, tl.x + layout.cell / 2, tl.y + layout.cell / 2, inRect(pt, layout.tray));
    setFrame((f) => f + 1);
  };

  const onPointerCancel = (e: PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      setFrame((f) => f + 1);
    }
  };

  /** タップ：ピースを持ち上げる → 盤をタップして置く */
  const onClick = (e: MouseEvent<HTMLCanvasElement>) => {
    if (guard.current.swallow()) return;
    if (phase !== 'playing' || !layout || !puzzle) return;
    const pt = localPoint(e);
    if (!layout.wide && inRect(pt, layout.tray) && (pt.x < ARROW_W || pt.x > layout.width - ARROW_W)) {
      // スマホの山の段の両端：ページをめくる（持ち上げているピースはそのまま）
      const dir = pt.x < ARROW_W ? -1 : 1;
      setPage(Math.min(pages - 1, Math.max(0, pageNow + dir)));
      return;
    }
    const hit = hitPiece(pt);
    if (selected === null) {
      if (hit) {
        setSelected(hit.index);
        setCursor(null);
        setLive(`${pieceName(puzzle, hit.index)}を持ち上げました。置きたい場所をタップします`);
      }
      return;
    }
    if (hit && hit.index === selected) {
      setSelected(null);
      return;
    }
    if (hit && !inRect(pt, layout.tray)) {
      // 置きっぱなしのピースの上をタップしたら、そこへ重ねて置く（持ち替えは山から）
      dropAtCenter(selected, pt.x, pt.y, false);
      return;
    }
    if (hit) {
      setSelected(hit.index);
      return;
    }
    dropAtCenter(selected, pt.x, pt.y, inRect(pt, layout.tray));
  };

  const onWheel = (e: WheelEvent<HTMLCanvasElement>) => {
    if (!layout || pages <= 1) return;
    const pt = localPoint(e);
    if (!inRect(pt, layout.tray)) return;
    const dir = Math.sign(e.deltaY || e.deltaX);
    if (dir) setPage((p) => Math.min(pages - 1, Math.max(0, Math.min(p, pages - 1) + dir)));
  };

  // ---- キーボード（読み上げ用の一覧） ----

  const onListKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    if (!puzzle || phase !== 'playing') return;
    const idx = active === null ? -1 : listItems.indexOf(active);
    if (cursor !== null && active !== null) {
      // 運んでいる途中
      const moved = moveCursor(puzzle, cursor, e.key);
      if (moved) {
        e.preventDefault();
        setCursor(moved);
        setLive(cellName(moved.col, moved.row));
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const i = active;
        setCursor(null);
        commit(i, resolveDrop(puzzle, i, { x: cursor.col / puzzle.cols, y: cursor.row / puzzle.rows, overTray: false }, layout ? boundsOf(layout, puzzle) : { minX: 0, minY: 0, maxX: 1, maxY: 1 }));
        setActive(null);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setCursor(null);
        setLive('取り消しました');
        return;
      }
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (listItems.length === 0) return;
      const next = e.key === 'ArrowDown' ? Math.min(listItems.length - 1, idx + 1) : Math.max(0, idx - 1);
      const i = listItems[next];
      setActive(i);
      // 山のピースなら、そのピースが見えるページへ
      const t = trayPieces(puzzle, filter).indexOf(i);
      if (t >= 0 && layout) setPage(Math.floor(t / layout.perPage));
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && active !== null) {
      e.preventDefault();
      setCursor({ col: 0, row: 0 });
      setLive(`${pieceName(puzzle, active)}を持ち上げました。矢印でマスを選んで Enter で置きます。${cellName(0, 0)}`);
      return;
    }
    if ((e.key === 'r' || e.key === 'R') && active !== null && puzzle.rotate) {
      e.preventDefault();
      const next = rotatePiece(puzzle, active);
      setPuzzle(next);
      save(next);
      setLive('右に回しました');
      return;
    }
    if (e.key === 'Escape') {
      setActive(null);
    }
  };

  // 回転ありのときは、マウス・指で持ち上げたピースも R で回せる
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'r' && e.key !== 'R') return;
      // タップで持ち上げたピースか、ドラッグ中のピース
      const target = selected ?? (dragRef.current?.dragging ? dragRef.current.index : null);
      if (!puzzle?.rotate || target === null || phase !== 'playing') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.getAttribute('role') === 'listbox')) return;
      const next = rotatePiece(puzzle, target);
      setPuzzle(next);
      save(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [puzzle, selected, phase, save]);

  // ---- 操作 ----

  /** 押して始めたときだけ、カードの下が隠れていればカードの上端まで送る（収まっていれば動かさない） */
  const ensureVisible = () => {
    window.setTimeout(() => {
      const card = stageRef.current?.closest('.card');
      if (!card) return;
      const r = card.getBoundingClientRect();
      if (r.bottom > window.innerHeight + 1) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 60);
  };

  const chooseSource = (next: Source) => {
    ensureVisible();
    setSource(next);
    setPhotoError(false);
    if (next === 'photo') {
      if (photoRef.current) previewPhoto(count);
      else {
        resetPlay();
        meta.current = { source: 'photo', count };
        setPuzzle(null);
        setPhase('idle');
      }
      return;
    }
    const c = next === 'daily' ? DAILY_COUNT : clampCount(count, window.innerWidth, art.maxPieces);
    if (next === 'art') setCount(c);
    beginArt(next, artId, c, rotateOpt);
  };

  const chooseArt = (id: string) => {
    ensureVisible();
    const a = artById(id) ?? ARTS[0];
    setArtId(id);
    const c = clampCount(count, window.innerWidth, a.maxPieces);
    setCount(c);
    beginArt('art', id, c, rotateOpt);
  };

  const chooseCount = (c: PieceCount) => {
    ensureVisible();
    setCount(c);
    if (source === 'photo') {
      if (photoRef.current) previewPhoto(c);
      return;
    }
    beginArt('art', artId, c, rotateOpt);
  };

  const newBoard = () => {
    ensureVisible();
    if (source === 'photo') {
      if (photoRef.current) beginPhoto(count, rotateOpt);
      return;
    }
    beginArt(source === 'daily' ? 'daily' : 'art', artId, count, rotateOpt);
  };

  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 同じ写真を選び直しても change が起きるように空にしておく
    e.target.value = '';
    if (!file) return;
    try {
      const canvas = await loadPhoto(file);
      photoRef.current = canvas;
      setHasPhoto((v) => !v);
      setPhotoError(false);
      // 画像の情報（大きさ・名前など）は送らない
      trackToolUse('jigsaw', 'photo');
      const pending = pendingResume.current;
      if (pending && phase === 'need-photo') {
        pendingResume.current = null;
        const g = gridFor(pending.count, orientationOf(canvas.width, canvas.height));
        if (g.cols === pending.puzzle.cols && g.rows === pending.puzzle.rows) {
          resumeFrom(pending);
          return;
        }
      }
      previewPhoto(count);
    } catch {
      setPhotoError(true);
    }
  };

  const showHint = () => {
    if (!puzzle || phase !== 'playing') return;
    const i = hintPiece(puzzle);
    if (i === null) return;
    touch();
    const next = takeHint(puzzle);
    setPuzzle(next);
    save(next);
    showHintFor(i);
    // 山のピースなら、そのピースが見えるように絞り込みを外してページを合わせる
    const t = trayPieces(next, 'all').indexOf(i);
    if (t >= 0 && layout) {
      setFilter('all');
      setPage(Math.floor(t / layout.perPage));
    }
    setLive(`ヒント：${pieceName(puzzle, i)}が光っています`);
  };

  const gather = () => {
    if (!puzzle || phase !== 'playing') return;
    const next = gatherAll(puzzle, Math.random);
    setPuzzle(next);
    setSelected(null);
    setPage(0);
    save(next);
    setLive('置いておいたピースを山へ戻して並べ直しました');
  };

  const rotateSelected = () => {
    if (!puzzle || selected === null) return;
    const next = rotatePiece(puzzle, selected);
    setPuzzle(next);
    save(next);
  };

  const nextBigger = () => {
    ensureVisible();
    const i = PIECE_COUNTS.indexOf(playCount);
    const bigger = PIECE_COUNTS.slice(i + 1).find((c) => isSelectable(c, vw, source === 'photo' ? undefined : art.maxPieces));
    if (!bigger) return;
    setCount(bigger);
    if (source === 'photo') {
      if (photoRef.current) beginPhoto(bigger, rotateOpt);
      return;
    }
    setSource('art');
    beginArt('art', artId, bigger, rotateOpt);
  };

  // ---- 表示 ----

  const streakNow = today ? currentStreak(entry.lastClearedOn, today, entry.streak) : 0;
  const left = puzzle ? remaining(puzzle) : 0;
  const biggerExists = PIECE_COUNTS.slice(PIECE_COUNTS.indexOf(playCount) + 1).some((c) =>
    isSelectable(c, vw, source === 'photo' ? undefined : art.maxPieces),
  );
  const elapsed = result?.timeMs ?? offsetMs.current + timer.ms;

  let message: ReactNode = <span>&nbsp;</span>;
  if (phase === 'done' && result) {
    message = (
      <span className="jg-clear">
        <span style={{ color: 'var(--ok)' }}>
          🎉 完成！ {formatTime(result.timeMs)}・ヒント{result.hints}回
          <BestBadge improved={result.improved} />
        </span>
        {biggerExists && (
          <button type="button" className="btn" onClick={nextBigger}>
            次の大きさに挑戦
          </button>
        )}
      </span>
    );
  } else if (photoError) {
    message = <span>写真を読み込めませんでした。別の写真を選んでください</span>;
  } else if (phase === 'need-photo') {
    message = <span>写真の盤の続きがあります。同じ写真をもう一度選ぶと、置いた場所のまま再開します</span>;
  } else if (phase === 'preview') {
    message = (
      <span className="jg-clear">
        <span>この範囲で {playCount} ピースに切ります</span>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            ensureVisible();
            beginPhoto(count, rotateOpt);
          }}
        >
          始める
        </button>
      </span>
    );
  } else if (source === 'photo' && !hasPhotoSelected(photoRef.current)) {
    message = <span className="jg-note">「写真を選ぶ」で自分の写真がジグソーパズルになります</span>;
  } else if (selected !== null && puzzle) {
    message = <span className="jg-note">置きたい場所をタップ（山をタップで戻す）{puzzle.rotate ? '・「回す」で右に90°' : ''}</span>;
  } else if (playSource === 'daily' && today) {
    message = <span className="jg-note">{today} の1枚（{art.name}・48ピース）。同じ日は誰でも同じ絵です</span>;
  }

  return (
    <div className={`card jg-game${phase === 'playing' && !setupOpen ? ' is-playing' : ''}`}>
      <div className="jg-modes">
        {/* スマホで遊んでいる最中は、1行の要約（.jg-bar）と「変える」に畳む。PC は常に出す */}
        <div className="seg" role="group" aria-label="絵の出どころ">
          {SOURCES.map((s) => (
            <button key={s.id} type="button" className={s.id === source ? 'active' : ''} aria-pressed={s.id === source} onClick={() => chooseSource(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="jg-pick">
          {source === 'photo' ? (
            <>
              <label className="btn jg-file">
                写真を選ぶ
                <input type="file" accept="image/*" onChange={onPhoto} />
              </label>
              <span className="jg-privacy">写真はこの端末の中だけで使い、サーバーには送りません</span>
            </>
          ) : (
            <label className="jg-art">
              <span className="jg-label">絵</span>
              <select value={source === 'daily' ? '' : artId} onChange={(e) => chooseArt(e.target.value)} disabled={source === 'daily'} aria-label="絵を選ぶ">
                {source === 'daily' && <option value="">今日の1枚</option>}
                {ART_CATEGORIES.map((c) => (
                  <optgroup key={c.id} label={c.label}>
                    {ARTS.filter((a) => a.category === c.id).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}（〜{a.maxPieces}）
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="seg jg-counts" role="group" aria-label="ピース数">
          {PIECE_COUNTS.map((c) => {
            const ok = source !== 'daily' && isSelectable(c, vw, artMax);
            const narrowOut = c === 150 && vw < WIDE_MIN_PX;
            return (
              <button
                key={c}
                type="button"
                className={c === (source === 'daily' ? DAILY_COUNT : count) ? 'active' : ''}
                aria-pressed={c === (source === 'daily' ? DAILY_COUNT : count)}
                disabled={!ok}
                title={narrowOut ? '大きい画面で遊べます' : undefined}
                aria-label={narrowOut ? `${c}ピース（大きい画面で遊べます）` : `${c}ピース`}
                onClick={() => chooseCount(c)}
              >
                {c}
              </button>
            );
          })}
        </div>
      </div>

      <div className="jg-bar">
        <span className="jg-summary">
          {/* 狭い画面では名前だけを省略し、ピース数はいつも見せる */}
          <span className="jg-summary-name">{playSource === 'photo' ? '写真' : playSource === 'daily' ? '今日の1枚' : art.name}</span>
          <span>・{playCount}</span>
        </span>
        <span>
          残り {left}/{puzzle ? puzzle.cols * puzzle.rows : playCount}・ヒント{puzzle?.hints ?? 0}
        </span>
        <span>⏱ {formatTime(elapsed)}</span>
        <button type="button" className="btn jg-change" aria-expanded={setupOpen} onClick={() => setSetupOpen((v) => !v)}>
          {setupOpen ? '閉じる' : '変える'}
        </button>
      </div>

      <div className="jg-stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          className="jg-canvas"
          aria-hidden="true"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onClick={onClick}
          onWheel={onWheel}
        />
        {/* 読み上げ・キーボード用のピースの一覧（canvas の中は読み上げソフトから見えない） */}
        <ul
          className="jg-sr"
          role="listbox"
          tabIndex={0}
          aria-label={`まだ置いていないピース（${listItems.length}枚）。上下で選び Enter で持ち上げ、矢印でマスを選んで Enter で置く。Esc で取り消し${puzzle?.rotate ? '、R で右に回す' : ''}`}
          aria-activedescendant={active !== null ? `jg-opt-${active}` : undefined}
          onKeyDown={onListKeyDown}
        >
          {puzzle &&
            listItems.map((i) => (
              <li key={i} id={`jg-opt-${i}`} role="option" aria-selected={active === i}>
                {pieceName(puzzle, i)}
                {puzzle.pieces[i].at === 'loose' ? '（置いてある）' : ''}
              </li>
            ))}
        </ul>
      </div>

      <div className="btn-row jg-actions">
        <button type="button" className="btn" onClick={newBoard} disabled={source === 'photo' && !hasPhotoSelected(photoRef.current)}>
          {source === 'daily' ? '最初から' : '新しい盤'}
        </button>
        <button type="button" className="btn" onClick={showHint} disabled={phase !== 'playing'}>
          ヒント
        </button>
        <button
          type="button"
          className="btn"
          aria-pressed={peek}
          aria-label="完成図を見る（押しているあいだ）"
          disabled={phase !== 'playing'}
          onPointerDown={() => setPeek(true)}
          onPointerUp={() => setPeek(false)}
          onPointerLeave={() => setPeek(false)}
          onPointerCancel={() => setPeek(false)}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') setPeek(true);
          }}
          onKeyUp={() => setPeek(false)}
          onBlur={() => setPeek(false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          完成図
        </button>
        <button type="button" className="btn" onClick={gather} disabled={phase !== 'playing'}>
          並べ直す
        </button>
        <button
          type="button"
          className="btn jg-filter"
          onClick={() => {
            const k = FILTERS.findIndex((f) => f.id === filter);
            setFilter(FILTERS[(k + 1) % FILTERS.length].id);
            setPage(0);
          }}
          disabled={phase !== 'playing'}
          aria-label={`山の絞り込み：${FILTERS.find((f) => f.id === filter)?.label}（押すと切り替え）`}
        >
          <span className="jg-filter-pre">山：</span>
          {FILTERS.find((f) => f.id === filter)?.label}
        </button>
        <button type="button" className="btn jg-page" aria-label="山の前のページ" disabled={pageNow <= 0} onClick={() => setPage(Math.max(0, pageNow - 1))}>
          ‹
        </button>
        <button type="button" className="btn jg-page" aria-label="山の次のページ" disabled={pageNow >= pages - 1} onClick={() => setPage(Math.min(pages - 1, pageNow + 1))}>
          ›
        </button>
        {puzzle?.rotate && (
          <button type="button" className="btn" onClick={rotateSelected} disabled={selected === null}>
            回す
          </button>
        )}
      </div>

      <RecordStrip
        items={[
          ...(entry.wins ? [{ label: 'クリア', value: `${entry.wins}回` }] : []),
          ...(entry.bestTimeMs ? [{ label: 'ベスト', value: formatTime(entry.bestTimeMs) }] : []),
          ...(playSource === 'daily' && today && entry.lastClearedOn === today ? [{ label: '今日の1枚', value: '解いた' }] : []),
          ...(playSource === 'daily' && streakNow > 0 ? [{ label: '連続', value: `${streakNow}日` }] : []),
        ]}
      />

      {/* 出ても消えても盤が動かないよう、高さは常に確保しておく */}
      <p className="result-row jg-result">{message}</p>
      <p className="jg-sr" aria-live="polite">
        {live}
      </p>

      <details className="game-tips">
        <summary>画面の見かた</summary>
        <p>
          {layout?.wide === false ? '下' : '右'}の山からピースを盤へ運びます。<strong>正しい位置の近くで離すと吸い付いて固定</strong>され、
          もう動きません。違う場所で離したピースはそこに置いたままになります（山の上で離すと山へ戻ります）。
          ピースはドラッグでも、タップで持ち上げてから置きたい場所をタップしても動かせます。
          「ふち」で外側のピースだけを山に出せます。山のページは ‹ ›（スマホは山の段の両端）かホイールでめくります。スマホで遊んでいる最中は、絵とピース数を「変える」から選び直せます。
        </p>
        <p>
          <label className="jg-check">
            <input type="checkbox" checked={ghost} onChange={(e) => setGhost(e.target.checked)} />
            盤に薄い下絵を出す
          </label>{' '}
          <label className="jg-check">
            <input type="checkbox" checked={rotateOpt} onChange={(e) => setRotateOpt(e.target.checked)} />
            上級：90°回転あり（次の「新しい盤」から）
          </label>
        </p>
        <p>
          キーボードでは、Tab でピースの一覧に入り、上下で選んで Enter で持ち上げ、矢印でマスを動かして Enter で置きます。
          Esc で取り消し、回転ありのときは R で右に回します。
        </p>
      </details>
    </div>
  );
}

function hasPhotoSelected(c: HTMLCanvasElement | null): boolean {
  return c !== null;
}
