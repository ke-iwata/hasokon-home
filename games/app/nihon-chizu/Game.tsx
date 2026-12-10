'use client';

/**
 * 日本地図パズル（都道府県）の画面。
 *
 * 仕様: docs/features/game-nihon-chizu-puzzle.md
 *
 * 判定・出題・地図の計算はすべて `lib/nihon-chizu.ts`（純関数）が持つ。
 * ここは**入力（ドラッグ・2タップ・ホイール・2本指）と描画、印刷**だけ。
 *
 * ## 操作
 *
 * - PC（マウス）：棚のピースをドラッグして地図へ。**置いた点はピースの重心**（重心をポインタに合わせて描く）。
 *   クリックで選んでから地図をクリックしてもよい
 * - スマホ：ピースをタップで選ぶ → 地図をタップで置く（タングラムと同じ2タップ）。
 *   タップの円（直径 44px）に小さい県が重なるときは、最大3県を拡大した吹き出しから選ぶ
 * - 地図はホイール・2本指で拡大、ドラッグで移動。「全体」で元に戻す
 *
 * ## 印刷
 *
 * 白地図（県境と番号）と答えの表（`data-print="nc-sheet"`）を常に描いておき、画面では隠す（迷路・タングラムと同じ）。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import {
  boundsOf,
  capitalChoiceLabel,
  capitalVariant,
  codesOf,
  DAILY_VARIANT,
  dailyChallenge,
  findPrefecture,
  INSET,
  isCleared,
  isCorrectPlacement,
  isRightAnswer,
  mainRings,
  makeCapitalQuiz,
  makeWhereQuiz,
  MAP_H,
  MAP_W,
  newPuzzle,
  placePiece,
  prefAt,
  prefCentroid,
  PREFECTURES,
  puzzleVariant,
  REGIONS,
  regionName,
  resolveTap,
  stageView,
  whereVariant,
  type Box,
  type CapitalMode,
  type CapitalQuestion,
  type Point,
  type PuzzleState,
  type RegionId,
  type Stage,
  type WhereCount,
} from '@/lib/nihon-chizu';
import { localDateKey, currentStreak } from '@/lib/daily';
import { formatTime } from '@/lib/records';
import { trackToolUse } from '@/lib/analytics';
import { BestBadge, RecordStrip, useRecords, useStopwatch } from '@/app/_records/Records';
import type { Improved } from '@/lib/records';

const SLUG = 'nihon-chizu';
const REGION_INDEX = new Map(REGIONS.map((r, i) => [r.id, i]));
const ALL_CODES = codesOf('all');

type Mode = 'puzzle' | 'where' | 'capital' | 'daily';

/** 今日の1問の中の段階：地方のパズル → どこ？クイズ10問 */
type DailyPart = 'puzzle' | 'where';

interface QuizState {
  /** 出題（どこ？は県コードの並び、県庁所在地は4択つき） */
  where: number[];
  capital: CapitalQuestion[];
  index: number;
  right: number;
  /** いまの問題に答えた結果（null はまだ） */
  answered: { answer: number; ok: boolean } | null;
}

interface Bubble {
  codes: number[];
  /** 地図の枠の中の位置（px） */
  left: number;
  top: number;
}

interface Drag {
  code: number;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
}

function pieceViewBox(code: number): string {
  const b = boundsOf(mainRings(code));
  const s = Math.max(b.w, b.h) + 6;
  return `${b.x + b.w / 2 - s / 2} ${b.y + b.h / 2 - s / 2} ${s} ${s}`;
}

function PrefName({ code }: { code: number }) {
  const p = findPrefecture(code);
  return (
    <ruby>
      {p.name}
      <rt>{p.kana}</rt>
    </ruby>
  );
}

function Capital({ code }: { code: number }) {
  const p = findPrefecture(code);
  return (
    <ruby>
      {p.capital}
      <rt>{p.capitalKana}</rt>
    </ruby>
  );
}

function rand() {
  return Math.random();
}

export default function Game() {
  const records = useRecords(SLUG);
  const watch = useStopwatch();

  const [mode, setMode] = useState<Mode>('puzzle');
  const [stage, setStage] = useState<Stage>('kanto');
  const [whereCount, setWhereCount] = useState<WhereCount>(10);
  const [capitalMode, setCapitalMode] = useState<CapitalMode>('all');
  const [dailyPart, setDailyPart] = useState<DailyPart>('puzzle');
  const [today, setToday] = useState<string | null>(null);

  const [puzzle, setPuzzle] = useState<PuzzleState>(() => ({ stage: 'kanto', remaining: codesOf('kanto'), placed: [], misses: 0 }));
  const [quiz, setQuiz] = useState<QuizState>({ where: [], capital: [], index: 0, right: 0, answered: null });
  const [selected, setSelected] = useState<number | null>(null);
  const [message, setMessage] = useState<{ code: number; ok: boolean } | null>(null);
  const [done, setDone] = useState<{ timeMs: number; misses?: number; right?: number; total?: number; improved: Improved | null } | null>(null);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [view, setView] = useState<Box>(() => stageView('kanto'));
  const [flash, setFlash] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pan = useRef<{ x: number; y: number; view: Box; moved: boolean; pinch?: { d: number; cx: number; cy: number } } | null>(null);

  // --------------------------------------------------------------- 始め方

  const startPuzzle = useCallback(
    (s: Stage) => {
      setPuzzle(newPuzzle(s, rand));
      setQuiz({ where: [], capital: [], index: 0, right: 0, answered: null });
      setView(stageView(s));
      setSelected(null);
      setMessage(null);
      setDone(null);
      setBubble(null);
      watch.reset();
    },
    [watch],
  );

  const startWhere = useCallback(
    (list: number[]) => {
      setQuiz({ where: list, capital: [], index: 0, right: 0, answered: null });
      setView(stageView('all'));
      setMessage(null);
      setDone(null);
      setBubble(null);
      setSelected(null);
      setFlash(null);
      watch.reset();
    },
    [watch],
  );

  const startCapital = useCallback(
    (m: CapitalMode) => {
      const capital = makeCapitalQuiz(m, rand);
      setQuiz({ where: [], capital, index: 0, right: 0, answered: null });
      setView(stageView(findPrefecture(capital[0].code).region));
      setMessage(null);
      setDone(null);
      setBubble(null);
      setSelected(null);
      setFlash(null);
      watch.reset();
    },
    [watch],
  );

  useEffect(() => {
    setToday(localDateKey());
    startPuzzle('kanto');
    // 初回だけ。棚の並びを混ぜるのはマウント後（静的書き出しのHTMLと食い違わないように）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chooseMode = (m: Mode) => {
    setMode(m);
    if (m === 'puzzle') startPuzzle(stage);
    else if (m === 'where') startWhere(makeWhereQuiz(whereCount, rand));
    else if (m === 'capital') startCapital(capitalMode);
    else if (today) {
      setDailyPart('puzzle');
      startPuzzle(dailyChallenge(today).region);
    }
  };

  // --------------------------------------------------------------- 地図の座標

  const toMap = useCallback((clientX: number, clientY: number): Point | null => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const inv = ctm.inverse();
    return [inv.a * clientX + inv.c * clientY + inv.e, inv.b * clientX + inv.d * clientY + inv.f];
  }, []);

  const pxPerUnit = useCallback((): number => svgRef.current?.getScreenCTM()?.a ?? 1, []);

  const overMap = (clientX: number, clientY: number) => {
    const r = boxRef.current?.getBoundingClientRect();
    return !!r && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  };

  // --------------------------------------------------------------- パズル

  const regionCleared = (r: RegionId) => (records.entry(puzzleVariant(r)).wins ?? 0) > 0;

  const tryPlace = useCallback(
    (code: number, ok: boolean) => {
      watch.begin();
      if (puzzle.placed.length === 0 && puzzle.misses === 0) records.start(puzzleVariant(puzzle.stage));
      const r = placePiece(puzzle, code, ok);
      setPuzzle(r.state);
      setMessage({ code, ok: r.ok });
      setSelected(null);
      setBubble(null);
      if (r.ok && isCleared(r.state)) {
        const timeMs = watch.stop();
        const res = records.finish({ outcome: 'win', timeMs, moves: r.state.misses }, puzzleVariant(r.state.stage));
        const region = REGIONS.find((x) => x.id === r.state.stage);
        trackToolUse(SLUG, region ? region.action : 'clear-all');
        if (mode === 'daily' && today) {
          setDailyPart('where');
          startWhere(dailyChallenge(today).where);
          return;
        }
        setDone({ timeMs, misses: r.state.misses, improved: res.improved });
      }
    },
    [puzzle, records, watch, mode, today, startWhere],
  );

  // --------------------------------------------------------------- クイズ

  const inWhere = mode === 'where' || (mode === 'daily' && dailyPart === 'where');
  const inCapital = mode === 'capital';
  const inPuzzle = !inWhere && !inCapital;

  const finishQuiz = useCallback(
    (right: number, total: number) => {
      const timeMs = watch.stop();
      if (mode === 'daily' && today) {
        const res = records.finish({ outcome: 'win', timeMs, score: right, clearedOn: today }, DAILY_VARIANT);
        trackToolUse(SLUG, 'daily');
        setDone({ timeMs, right, total, improved: res.improved });
        return;
      }
      const variant = mode === 'where' ? whereVariant(whereCount) : capitalVariant(capitalMode);
      const res = records.finish({ outcome: 'win', timeMs, score: right }, variant);
      trackToolUse(SLUG, mode === 'where' ? 'quiz-where' : 'quiz-capital');
      setDone({ timeMs, right, total, improved: res.improved });
    },
    [watch, mode, today, records, whereCount, capitalMode],
  );

  const answer = useCallback(
    (code: number) => {
      if (quiz.answered || done) return;
      const q = inWhere ? quiz.where[quiz.index] : quiz.capital[quiz.index]?.code;
      if (q === undefined) return;
      if (quiz.index === 0) {
        watch.begin();
        records.start(mode === 'daily' ? DAILY_VARIANT : mode === 'where' ? whereVariant(whereCount) : capitalVariant(capitalMode));
      }
      const ok = isRightAnswer(q, code);
      setBubble(null);
      setFlash(ok ? null : q);
      const right = quiz.right + (ok ? 1 : 0);
      // 最後の問題の終了処理も、次へ進むのと同じ effect が張る（ここで素の setTimeout を張ると、
      // 直後に「はじめから」やモード切替をしても取り消されず、新しいクイズに「おわり！」が被さる）
      setQuiz({ ...quiz, right, answered: { answer: code, ok } });
    },
    [quiz, done, inWhere, watch, records, mode, whereCount, capitalMode],
  );

  const nextQuestion = useCallback(() => {
    setFlash(null);
    setQuiz((q) => {
      // 県庁所在地クイズは、光らせる県の地方を画面いっぱいに描く（全国だと沖縄・香川などが小さすぎて見えない）
      const next = q.capital[q.index + 1];
      if (next) setView(stageView(findPrefecture(next.code).region));
      return { ...q, index: q.index + 1, answered: null };
    });
  }, []);

  // finishQuiz は記録が変わるたびに作り直されるので、タイマーは ref 越しに呼ぶ（張り直しで遅れないように）
  const finishRef = useRef(finishQuiz);
  useEffect(() => {
    finishRef.current = finishQuiz;
  }, [finishQuiz]);

  // 答えたら少し待って次へ（間違いは正しい県を光らせてから）。最後の問題なら終了処理。
  // **どちらのタイマーもクリーンアップで消す**：「はじめから」・モード切替で quiz が作り直されると取り消される
  useEffect(() => {
    if (!quiz.answered || inPuzzle) return;
    const total = inWhere ? quiz.where.length : quiz.capital.length;
    const last = quiz.index + 1 >= total;
    const right = quiz.right;
    const t = window.setTimeout(
      () => (last ? finishRef.current(right, total) : nextQuestion()),
      quiz.answered.ok ? 500 : 1300,
    );
    return () => window.clearTimeout(t);
  }, [quiz.answered, quiz.index, quiz.right, quiz.where.length, quiz.capital.length, inWhere, inPuzzle, nextQuestion]);

  // --------------------------------------------------------------- 地図の入力

  /** 地図を押した（ドラッグでも拡大でもない1回の押下） */
  const tapMap = (clientX: number, clientY: number, pointerType: string) => {
    const pt = toMap(clientX, clientY);
    if (!pt || done) return;
    const ppu = pxPerUnit();
    if (inPuzzle) {
      if (selected === null) return;
      const targets = codesOf(puzzle.stage);
      if (pointerType === 'mouse') {
        tryPlace(selected, isCorrectPlacement(selected, pt, ppu));
        return;
      }
      const res = resolveTap(pt, targets, ppu);
      if (res.kind === 'none') tryPlace(selected, isCorrectPlacement(selected, pt, ppu));
      else if (res.kind === 'pref') tryPlace(selected, res.code === selected);
      else openBubble(res.codes, clientX, clientY);
      return;
    }
    if (inWhere) {
      if (quiz.answered) return;
      if (pointerType === 'mouse') {
        const code = prefAt(pt, ALL_CODES);
        if (code !== null) answer(code);
        return;
      }
      const res = resolveTap(pt, ALL_CODES, ppu);
      if (res.kind === 'pref') answer(res.code);
      else if (res.kind === 'bubble') openBubble(res.codes, clientX, clientY);
    }
  };

  const openBubble = (codes: number[], clientX: number, clientY: number) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r) return;
    const w = codes.length * 64 + 8;
    setBubble({
      codes,
      left: Math.max(4, Math.min(r.width - w - 4, clientX - r.left - w / 2)),
      top: Math.max(4, clientY - r.top - 84),
    });
  };

  const chooseFromBubble = (code: number) => {
    setBubble(null);
    if (inPuzzle && selected !== null) tryPlace(selected, code === selected);
    else if (inWhere) answer(code);
  };

  const onMapPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (drag) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pan.current = { x: 0, y: 0, view, moved: true, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 } };
    } else {
      pan.current = { x: e.clientX, y: e.clientY, view, moved: false };
    }
  };

  const onMapPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId) || !pan.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ppu = pxPerUnit();
    const start = pan.current;
    if (start.pinch && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const scale = start.pinch.d / Math.max(10, d);
      zoomTo(start.view, scale, start.pinch.cx, start.pinch.cy, (cx - start.pinch.cx) / ppu, (cy - start.pinch.cy) / ppu);
      return;
    }
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 8) return;
    start.moved = true;
    const v = start.view;
    // 拡大していないときは動かさない（ページのスクロールを妨げない面積を減らすため、全体表示では動かしても意味がない）
    const full = stageView(inPuzzle ? puzzle.stage : 'all');
    if (v.w >= full.w - 0.5 && v.h >= full.h - 0.5) return;
    setView(clampView({ ...v, x: v.x - dx / ppu, y: v.y - dy / ppu }));
  };

  const onMapPointerUp = (e: RPointerEvent<SVGSVGElement>) => {
    const start = pan.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) pan.current = null;
    if (start && !start.moved && !start.pinch) tapMap(e.clientX, e.clientY, e.pointerType);
  };

  const clampView = (v: Box): Box => {
    const full = stageView(inPuzzle ? puzzle.stage : 'all');
    const w = Math.min(Math.max(v.w, full.w / 12), full.w);
    const h = (w / v.w) * v.h;
    return {
      w,
      h,
      x: Math.min(Math.max(v.x, full.x - w * 0.25), full.x + full.w - w * 0.75),
      y: Math.min(Math.max(v.y, full.y - h * 0.25), full.y + full.h - h * 0.75),
    };
  };

  /** `base` の表示を、画面の点（clientX/Y）を中心に `scale` 倍の範囲にする（scale<1 で拡大） */
  const zoomTo = (base: Box, scale: number, clientX: number, clientY: number, shiftX = 0, shiftY = 0) => {
    const p = toMap(clientX, clientY);
    if (!p) return;
    const fx = (p[0] - base.x) / base.w;
    const fy = (p[1] - base.y) / base.h;
    const w = base.w * scale;
    const h = base.h * scale;
    setView(clampView({ w, h, x: p[0] - fx * w - shiftX * scale, y: p[1] - fy * h - shiftY * scale }));
  };

  // ホイールで拡大（地図の上だけ。ページのスクロールは地図の外で）
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => {
        const p = toMap(e.clientX, e.clientY);
        if (!p) return v;
        const scale = e.deltaY > 0 ? 1.2 : 1 / 1.2;
        const fx = (p[0] - v.x) / v.w;
        const fy = (p[1] - v.y) / v.h;
        const w = v.w * scale;
        const h = v.h * scale;
        return clampView({ w, h, x: p[0] - fx * w, y: p[1] - fy * h });
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  });

  // --------------------------------------------------------------- 棚のピース（ドラッグ・タップ）

  const onPiecePointerDown = (e: RPointerEvent<HTMLButtonElement>, code: number) => {
    if (done) return;
    if (e.pointerType !== 'mouse') return; // タッチはクリック（タップ）で選ぶだけ
    e.preventDefault();
    setDrag({ code, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, moved: false });
  };

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return;
      const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6;
      setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return;
      setDrag(null);
      if (!drag.moved) {
        setSelected((s) => (s === drag.code ? null : drag.code));
        return;
      }
      if (!overMap(e.clientX, e.clientY)) return; // 地図の外で放したら、棚に戻すだけ（ミスにしない）
      const pt = toMap(e.clientX, e.clientY);
      if (pt) tryPlace(drag.code, isCorrectPlacement(drag.code, pt, pxPerUnit()));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [drag, toMap, pxPerUnit, tryPlace]);

  // --------------------------------------------------------------- 記録の帯

  const recordItems = (() => {
    if (!records.ready) return [];
    if (mode === 'daily') {
      const e = records.entry(DAILY_VARIANT);
      const s = today ? currentStreak(e.lastClearedOn, today, e.streak) : 0;
      return [...(e.wins ? [{ label: 'できた', value: `${e.wins}回` }] : []), ...(s > 0 ? [{ label: '連続', value: `${s}日` }] : [])];
    }
    if (inPuzzle) {
      const e = records.entry(puzzleVariant(puzzle.stage));
      return [
        ...(e.bestTimeMs ? [{ label: 'ベスト', value: formatTime(e.bestTimeMs) }] : []),
        ...(e.bestMoves !== undefined ? [{ label: 'ミス最少', value: `${e.bestMoves}回` }] : []),
      ];
    }
    const e = records.entry(inWhere ? whereVariant(whereCount) : capitalVariant(capitalMode));
    return [
      ...(e.bestScore !== undefined ? [{ label: '最高', value: `${e.bestScore}問` }] : []),
      ...(e.bestTimeMs ? [{ label: 'ベスト', value: formatTime(e.bestTimeMs) }] : []),
    ];
  })();

  // --------------------------------------------------------------- 描画

  const targets = useMemo(() => new Set(inPuzzle ? codesOf(puzzle.stage) : ALL_CODES), [inPuzzle, puzzle.stage]);
  const placed = useMemo(() => new Set(puzzle.placed), [puzzle.placed]);
  const capitalQ = inCapital ? quiz.capital[quiz.index] : undefined;
  const whereQ = inWhere ? quiz.where[quiz.index] : undefined;
  const total = inWhere ? quiz.where.length : quiz.capital.length;

  const fillOf = (code: number): string => {
    const p = findPrefecture(code);
    const regionColor = `var(--nc-r${REGION_INDEX.get(p.region)})`;
    if (inPuzzle) {
      if (!targets.has(code)) return 'var(--nc-context)';
      if (!placed.has(code)) return 'var(--nc-blank)';
      // 全国の面では、地方の面をクリアした地方から色がつく
      if (puzzle.stage === 'all' && !regionCleared(p.region)) return 'var(--nc-placed)';
      return regionColor;
    }
    if (flash === code) return 'var(--nc-flash)';
    if (capitalQ?.code === code) return 'var(--nc-flash)';
    if (inWhere && quiz.answered?.ok && whereQ === code) return 'var(--nc-right)';
    return 'var(--nc-blank)';
  };

  const dragPpu = drag?.moved ? pxPerUnit() : 1;
  const dragGhost = drag?.moved
    ? (() => {
        const b = boundsOf(mainRings(drag.code));
        const c = prefCentroid(drag.code);
        return {
          left: drag.x - (c[0] - b.x) * dragPpu,
          top: drag.y - (c[1] - b.y) * dragPpu,
          w: Math.max(1, b.w * dragPpu),
          h: Math.max(1, b.h * dragPpu),
          vb: `${b.x} ${b.y} ${b.w || 1} ${b.h || 1}`,
        };
      })()
    : null;

  const remainingLabel = inPuzzle
    ? `のこり ${puzzle.remaining.length}／${codesOf(puzzle.stage).length}`
    : `${Math.min(quiz.index + 1, total)}／${total}問・正解 ${quiz.right}`;

  const title = inPuzzle
    ? `${mode === 'daily' ? '今日の1問：' : ''}${regionName(puzzle.stage)}`
    : inWhere
      ? `${mode === 'daily' ? '今日の1問：' : ''}どこ？`
      : '県庁所在地';

  const restart = () => {
    if (mode === 'daily') chooseMode('daily');
    else if (inPuzzle) startPuzzle(puzzle.stage);
    else if (inWhere) startWhere(makeWhereQuiz(whereCount, rand));
    else startCapital(capitalMode);
  };

  const print = () => {
    trackToolUse(SLUG, 'print');
    window.setTimeout(() => window.print(), 50);
  };

  const fullView = stageView(inPuzzle ? puzzle.stage : 'all');
  const zoomed = view.w < fullView.w - 0.5;

  return (
    <div className="card nc-game">
      {/* 遊び方と面。**畳まない**（画面の約束5） */}
      <div className="seg nc-modes" role="group" aria-label="あそびかた">
        {(
          [
            ['puzzle', 'パズル'],
            ['where', 'どこ？'],
            ['capital', '県庁所在地'],
            ['daily', '今日の1問'],
          ] as const
        ).map(([m, label]) => (
          <button key={m} type="button" className={mode === m ? 'active' : ''} aria-pressed={mode === m} onClick={() => chooseMode(m)}>
            {label}
          </button>
        ))}
      </div>

      <div className="nc-options">
        {mode === 'puzzle' && (
          <label className="nc-select">
            面
            <select
              value={stage}
              onChange={(e) => {
                const s = e.target.value as Stage;
                setStage(s);
                startPuzzle(s);
              }}
            >
              {REGIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {regionCleared(r.id) ? '✓ ' : ''}
                  {r.name}（{codesOf(r.id).length}）
                </option>
              ))}
              <option value="all">{(records.entry(puzzleVariant('all')).wins ?? 0) > 0 ? '✓ ' : ''}全国（47）</option>
            </select>
          </label>
        )}
        {mode === 'where' && (
          <div className="seg" role="group" aria-label="問題数">
            {([10, 47] as const).map((n) => (
              <button
                key={n}
                type="button"
                className={whereCount === n ? 'active' : ''}
                aria-pressed={whereCount === n}
                onClick={() => {
                  setWhereCount(n);
                  startWhere(makeWhereQuiz(n, rand));
                }}
              >
                {n}問
              </button>
            ))}
          </div>
        )}
        {mode === 'capital' && (
          <div className="seg" role="group" aria-label="出題の範囲">
            {(
              [
                ['all', '47都道府県'],
                ['different', '名前が違う18'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                className={capitalMode === m ? 'active' : ''}
                aria-pressed={capitalMode === m}
                onClick={() => {
                  setCapitalMode(m);
                  startCapital(m);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {mode === 'daily' && today && (
          <span className="nc-daily-note">
            {dailyPart === 'puzzle' ? `① ${regionName(dailyChallenge(today).region)}のパズル → ② どこ？10問` : '① パズル ✓ → ② どこ？10問'}
          </span>
        )}
        <span className="nc-buttons">
          <button type="button" className="btn" onClick={restart}>
            はじめから
          </button>
          <button type="button" className="btn" onClick={print} aria-label="白地図を印刷">
            <span className="nc-wide-only">白地図を</span>印刷
          </button>
        </span>
      </div>

      <RecordStrip items={recordItems} />

      {/* 見出しの行（1行で固定） */}
      <div className="status-bar nc-status">
        <span className="nc-title">
          <strong>{title}</strong>
        </span>
        <span className="nc-count">{remainingLabel}</span>
        <span className="nc-time">⏱ {formatTime(done?.timeMs ?? watch.ms)}</span>
      </div>

      {/* 問題の行（1行で固定。出し入れしない） */}
      <div className="nc-prompt" aria-live="polite">
        {done ? (
          <span>
            {inPuzzle
              ? `できた！ ${formatTime(done.timeMs)}・ミス ${done.misses}回`
              : `おわり！ ${done.right}／${done.total}問 正解・${formatTime(done.timeMs)}`}{' '}
            <BestBadge improved={done.improved} />
          </span>
        ) : inWhere && whereQ !== undefined ? (
          <span>
            <PrefName code={whereQ} /> はどこ？
            {quiz.answered && (quiz.answered.ok ? <span className="nc-ok"> ○ 正解</span> : <span className="nc-ng"> × 光っているところ</span>)}
          </span>
        ) : inCapital && capitalQ ? (
          <span>
            光っている <PrefName code={capitalQ.code} /> の県庁所在地は？
          </span>
        ) : message ? (
          message.ok ? (
            <span>
              <span className="nc-ok">○</span> <PrefName code={message.code} />　県庁所在地：<Capital code={message.code} />
            </span>
          ) : (
            <span>
              <span className="nc-ng">×</span> そこではありません。棚に戻しました
            </span>
          )
        ) : selected !== null ? (
          <span>地図の上の、置く場所をタップ</span>
        ) : (
          <span>ピースを地図へ（タップで選んで置く）</span>
        )}
      </div>

      <div className={`nc-play${inPuzzle ? '' : ' nc-play-quiz'}`}>
        <div className="nc-map" ref={boxRef}>
          <svg
            ref={svgRef}
            className="nc-svg"
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={`日本地図（${inPuzzle ? regionName(puzzle.stage) : '全国'}）`}
            onPointerDown={onMapPointerDown}
            onPointerMove={onMapPointerMove}
            onPointerUp={onMapPointerUp}
            onPointerCancel={(e) => {
              pointers.current.delete(e.pointerId);
              pan.current = null;
            }}
          >
            <rect x={INSET.x} y={INSET.y} width={INSET.w} height={INSET.h} className="nc-inset" />
            {PREFECTURES.map((p) => (
              <g key={p.code} className={targets.has(p.code) ? 'nc-pref' : 'nc-pref nc-ctx'}>
                <path d={p.main} fill={fillOf(p.code)} fillRule="evenodd" />
                {p.far && <path d={p.far} fill={fillOf(p.code)} fillRule="evenodd" />}
              </g>
            ))}
          </svg>
          {zoomed && (
            <button type="button" className="btn nc-reset" onClick={() => setView(fullView)}>
              全体
            </button>
          )}
          {bubble && (
            <div className="nc-bubble" style={{ left: bubble.left, top: bubble.top }} role="dialog" aria-label="どの県？">
              {bubble.codes.map((c) => (
                <button key={c} type="button" className="nc-bubble-btn" aria-label={`候補${bubble.codes.indexOf(c) + 1}`} onClick={() => chooseFromBubble(c)}>
                  <svg viewBox={pieceViewBox(c)} aria-hidden="true">
                    <path d={findPrefecture(c).main} fillRule="evenodd" />
                  </svg>
                </button>
              ))}
              <button type="button" className="nc-bubble-x" aria-label="やめる" onClick={() => setBubble(null)}>
                ×
              </button>
            </div>
          )}
        </div>

        {inPuzzle ? (
          <div className="nc-shelf">
            <span className="nc-shelf-count" aria-hidden="true">
              のこり
              <br />
              {puzzle.remaining.length}
            </span>
            <div className="nc-shelf-list" aria-label="ピースの棚">
            {puzzle.remaining.map((code) => (
              <button
                key={code}
                type="button"
                className={`nc-piece${selected === code ? ' is-selected' : ''}${drag?.code === code && drag.moved ? ' is-dragging' : ''}`}
                aria-pressed={selected === code}
                aria-label={`ピース（${puzzle.remaining.indexOf(code) + 1}）`}
                onPointerDown={(e) => onPiecePointerDown(e, code)}
                onClick={(e) => {
                  // マウスはドラッグの処理（pointerup）で選ぶ。タッチ・キーボードはここ
                  if ((e.nativeEvent as PointerEvent).pointerType === 'mouse') return;
                  setSelected((s) => (s === code ? null : code));
                }}
              >
                <svg viewBox={pieceViewBox(code)} aria-hidden="true">
                  <path d={findPrefecture(code).main} fillRule="evenodd" />
                </svg>
              </button>
            ))}
            </div>
          </div>
        ) : inCapital ? (
          <div className="nc-choices" role="group" aria-label="県庁所在地をえらぶ">
            {capitalQ?.choices.map((c) => {
              const state = quiz.answered ? (c === capitalQ.code ? ' is-right' : c === quiz.answered.answer ? ' is-wrong' : '') : '';
              return (
                <button key={c} type="button" className={`btn nc-choice${state}`} disabled={!!quiz.answered || !!done} onClick={() => answer(c)}>
                  {capitalChoiceLabel(c)}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="nc-choices nc-choices-empty" aria-hidden="true" />
        )}
      </div>

      {dragGhost && drag && (
        <svg
          className="nc-ghost"
          style={{ left: dragGhost.left, top: dragGhost.top, width: dragGhost.w, height: dragGhost.h }}
          viewBox={dragGhost.vb}
          aria-hidden="true"
        >
          <path d={findPrefecture(drag.code).main} fillRule="evenodd" />
        </svg>
      )}

      {/* 印刷用の紙。画面では隠し、@media print でこれだけを出す */}
      <div className="nc-sheet" data-print="nc-sheet" aria-hidden="true">
        <section className="nc-page">
          <h2>日本の白地図（都道府県）</h2>
          <p className="nc-print-name">なまえ（　　　　　　　　　）　日づけ（　　　　　）</p>
          <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="nc-print-map">
            <rect x={INSET.x} y={INSET.y} width={INSET.w} height={INSET.h} fill="none" stroke="#000" strokeWidth={1} />
            {PREFECTURES.map((p) => (
              <g key={p.code}>
                <path d={p.main} fill="none" stroke="#000" strokeWidth={0.8} fillRule="evenodd" />
                {p.far && <path d={p.far} fill="none" stroke="#000" strokeWidth={0.8} />}
              </g>
            ))}
            {PREFECTURES.map((p) => {
              const c = prefCentroid(p.code);
              return (
                <text key={p.code} x={c[0]} y={c[1] + 4} textAnchor="middle" fontSize={12} fontWeight={700}>
                  {p.code}
                </text>
              );
            })}
          </svg>
          <p className="nc-print-src">出典：国土地理院 地球地図日本（加工して作成）　hasokon.com/games/nihon-chizu/</p>
        </section>
        <section className="nc-page nc-answers">
          <h2>こたえ（番号・都道府県・県庁所在地）</h2>
          <div className="nc-print-tables">
            {[PREFECTURES.slice(0, 24), PREFECTURES.slice(24)].map((half, k) => (
              <table key={k}>
                <tbody>
                  {half.map((p) => (
                    <tr key={p.code}>
                      <td>{p.code}</td>
                      <td>{p.name}</td>
                      <td>{p.capital}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
          <p className="nc-print-src">出典：国土地理院 地球地図日本（加工して作成）　hasokon.com/games/nihon-chizu/</p>
        </section>
      </div>
    </div>
  );
}
