'use client';

/**
 * マッチ棒パズルの画面。
 *
 * 仕様: docs/features/game-matchbou-puzzle.md
 *
 * 7セグメントの読み取り・置ける場所の判断・判定・ヒントは `lib/matchbou.ts`（純関数）が持つ。
 * ここは**入力（クリック・タップ・ドラッグ・キー）と描画だけ**を持つ。
 *
 * - 操作は「棒をつまむ → 空いている位置に置く」。つまんだ棒をもう一度押すと戻す
 * - 当たり判定は見た目と別に広げ、押した点に**いちばん近い**棒（空き位置）を選ぶ
 *   （`nearestPosition`。最低 32px 四方ぶんの距離まで拾う）
 * - 空き位置の点線は、棒をつまんでいる間だけ出す
 * - 答え・ヒントは**色だけで示さない**：元の位置は点線、動かした先は太線、間を矢印
 *
 * 印刷用の紙（`data-print="mb-sheet"`）は常に描いておき、画面では隠す（迷路と同じ作り）。
 */

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type ReactNode,
} from 'react';
import {
  canPick,
  dailyPuzzle,
  decodeAll,
  diffConfig,
  formatReading,
  geometry,
  hasStick,
  hintSlots,
  hintSticks,
  jstDateKey,
  judge,
  LEVEL_LABEL,
  LEVELS,
  midpoint,
  MODE_PROMPT,
  MODE_RULE,
  MODE_SHORT,
  movedCount,
  nearestPosition,
  nextPractice,
  pairsOf,
  parseEquation,
  place,
  readConfig,
  SAFETY_NOTE,
  samePos,
  startPlay,
  usesBin,
  wrongText,
  type Config,
  type Diff,
  type Geometry,
  type Judgement,
  type Layout,
  type Level,
  type Play,
  type Pos,
  type Puzzle,
  type Spot,
} from '@/lib/matchbou';
import { MATCHBOU_DATA } from '@/lib/matchbou-puzzles';
import { currentStreak } from '@/lib/daily';
import { trackToolUse } from '@/lib/analytics';
import { RecordStrip, useRecords } from '@/app/_records/Records';

const PUZZLES = decodeAll(MATCHBOU_DATA);

type Mode = 'daily' | 'practice';

/** 印刷する問題の数（A4 縦1枚） */
const PRINT_COUNT = 12;
const PRINT_URL = 'hasokon.com/games/matchbou/';

/** 当たり枠の半径（画面の px）。32px 四方より少し広く取る */
const HIT_RADIUS_PX = 20;
/** これより動いたらドラッグとみなす（px） */
const DRAG_PX = 10;

function variantOf(mode: Mode, level: Level): string {
  return mode === 'daily' ? `daily-${level}` : level;
}

function spotKey(s: Spot | null): string {
  if (!s) return '';
  return s.kind === 'bin' ? 'bin' : `${s.pos.slot}-${s.pos.seg}`;
}

// ---------------------------------------------------------------------------
// 式の絵（画面と印刷で共通）
// ---------------------------------------------------------------------------

interface EquationProps {
  layout: Layout;
  config: Config;
  geom: Geometry;
  label: string;
  className?: string;
  /** つまんでいる棒 */
  held?: Pos | null;
  /** 空き位置の点線を出すか（つまんでいる間だけ） */
  showSlots?: boolean;
  /** ヒント①：光らせる枠 */
  hintSlots?: number[];
  /** ヒント②：光らせる棒（足す問題は入れる位置） */
  hintSticks?: Pos[];
  /** 答えの形（元の位置は点線・動かした先は太線・矢印） */
  answer?: Diff | null;
  /** 操作できる絵か（キーボードの当たり枠を出す） */
  interactive?: {
    svgRef: RefObject<SVGSVGElement | null>;
    onActivate: (s: Spot) => void;
    focusable: (p: Pos) => boolean;
    onPointerDown: (e: ReactPointerEvent<SVGSVGElement>) => void;
    onPointerUp: (e: ReactPointerEvent<SVGSVGElement>) => void;
    onPointerCancel: () => void;
  };
}

function Stick({ x1, y1, x2, y2, className }: { x1: number; y1: number; x2: number; y2: number; className?: string }) {
  // 頭は横なら右、縦なら上
  const vertical = x1 === x2;
  const hx = vertical ? x1 : Math.max(x1, x2);
  const hy = vertical ? Math.min(y1, y2) : y1;
  return (
    <g className={`mb-stick${className ? ` ${className}` : ''}`}>
      <line className="mb-shaft" x1={x1} y1={y1} x2={x2} y2={y2} />
      <circle className="mb-head" cx={hx} cy={hy} r={5.5} />
    </g>
  );
}

function Equation({
  layout,
  config,
  geom,
  label,
  className,
  held,
  showSlots,
  hintSlots: hSlots,
  hintSticks: hSticks,
  answer,
  interactive,
}: EquationProps) {
  const markerId = `mb-arrow-${useId().replace(/:/g, '')}`;
  const removedKeys = new Set((answer?.removed ?? []).map((p) => `${p.slot}-${p.seg}`));
  const addedKeys = new Set((answer?.added ?? []).map((p) => `${p.slot}-${p.seg}`));
  const hintKeys = new Set((hSticks ?? []).map((p) => `${p.slot}-${p.seg}`));
  const pairs = answer ? pairsOf(answer, geom) : [];

  return (
    <svg
      className={`mb-eq${className ? ` ${className}` : ''}${geom.width > 400 ? ' is-wide' : ''}`}
      viewBox={`0 0 ${geom.width} ${geom.height}`}
      role={interactive ? 'group' : 'img'}
      aria-label={label}
      ref={interactive?.svgRef}
      onPointerDown={interactive?.onPointerDown}
      onPointerUp={interactive?.onPointerUp}
      onPointerCancel={interactive?.onPointerCancel}
    >
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" className="mb-arrow-head" />
        </marker>
      </defs>

      {hSlots?.map((slot) => {
        const b = geom.boxes.find((x) => x.slot === slot);
        return b ? <rect key={`h${slot}`} className="mb-hint-box" x={b.x} y={b.y} width={b.w} height={b.h} rx={6} /> : null;
      })}

      {geom.equals.map((e, i) => (
        <Stick key={`eq${i}`} {...e} className="mb-fixed" />
      ))}

      {geom.lines.map((s) => {
        const key = `${s.pos.slot}-${s.pos.seg}`;
        const on = hasStick(config, s.pos);
        if (on) {
          const classes = [
            held && samePos(held, s.pos) ? 'is-held' : '',
            hintKeys.has(key) ? 'is-hint' : '',
            addedKeys.has(key) ? 'is-moved' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return <Stick key={key} {...s} className={classes} />;
        }
        if (removedKeys.has(key)) {
          return <line key={key} className="mb-was" x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />;
        }
        if (hintKeys.has(key)) {
          return <line key={key} className="mb-slot is-hint" x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />;
        }
        if (showSlots) {
          return <line key={key} className="mb-slot" x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />;
        }
        return null;
      })}

      {pairs.map(({ from, to }, i) => {
        const a = midpoint(geom, from);
        const b = midpoint(geom, to);
        // 端まで引くと棒に重なるので少し手前で止める
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const k = Math.min(10, len / 4);
        const ax = a.x + ((b.x - a.x) / len) * k;
        const ay = a.y + ((b.y - a.y) / len) * k;
        const bx = b.x - ((b.x - a.x) / len) * k;
        const by = b.y - ((b.y - a.y) / len) * k;
        // 少し反らせて、棒の上をまっすぐ横切らないようにする
        const cx = (ax + bx) / 2 + ((by - ay) / len) * 14;
        const cy = (ay + by) / 2 - ((bx - ax) / len) * 14 - 6;
        return (
          <g key={`p${i}`}>
            <path className="mb-arrow" d={`M${ax},${ay} Q${cx},${cy} ${bx},${by}`} markerEnd={`url(#${markerId})`} />
            {pairs.length > 1 ? (
              <text className="mb-arrow-num" x={cx} y={cy}>
                {i === 0 ? '①' : '②'}
              </text>
            ) : null}
          </g>
        );
      })}

      {/* キーボード・読み上げ用の当たり枠（見た目は出さない。ポインタは svg 全体で受ける） */}
      {interactive
        ? geom.lines
            .filter((s) => interactive.focusable(s.pos))
            .map((s) => {
              const on = hasStick(config, s.pos);
              const vertical = s.x1 === s.x2;
              const w = vertical ? 16 : Math.abs(s.x2 - s.x1) + 8;
              const h = vertical ? Math.abs(s.y2 - s.y1) + 8 : 16;
              return (
                <rect
                  key={`f${s.pos.slot}-${s.pos.seg}`}
                  className="mb-focus"
                  x={Math.min(s.x1, s.x2) - (vertical ? 8 : 4)}
                  y={Math.min(s.y1, s.y2) - (vertical ? 4 : 8)}
                  width={w}
                  height={h}
                  rx={4}
                  tabIndex={0}
                  role="button"
                  aria-label={`${s.label}の${on ? '棒' : '空き位置'}${held && samePos(held, s.pos) ? '（つまんでいます）' : ''}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      interactive.onActivate({ kind: 'eq', pos: s.pos });
                    }
                  }}
                />
              );
            })
        : null}
    </svg>
  );
}

/** 答えの式（`9 − 7 = 2`） */
function answerText(p: Puzzle): string {
  const parsed = parseEquation(p.a);
  if (!parsed) return p.a;
  const r = readConfig(parsed.layout, parsed.config);
  return r.ok ? formatReading(r) : p.a;
}

/** 印刷の1問（問題か答え） */
function PrintItem({ p, n, answer }: { p: Puzzle; n: number; answer: boolean }) {
  const q = parseEquation(p.q);
  const a = parseEquation(p.a);
  if (!q || !a) return null;
  const geom = geometry(q.layout);
  return (
    <div className="mb-print-item">
      <p className="mb-print-q">
        <span className="mb-print-n">{n}</span> {MODE_SHORT[p.mode]}
        {answer ? `　→ ${answerText(p)}` : ''}
      </p>
      <Equation
        layout={q.layout}
        config={answer ? a.config : q.config}
        geom={geom}
        label={answer ? `こたえ ${n}` : `もんだい ${n}`}
        className="mb-print-svg"
        answer={answer ? diffConfig(q.config, a.config) : null}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// ゲーム本体
// ---------------------------------------------------------------------------

export default function Game() {
  const [mode, setMode] = useState<Mode>('daily');
  const [level, setLevel] = useState<Level>('kantan');
  /** 日本時間の今日。マウント後に決める（静的書き出しの HTML に焼き付けない） */
  const [today, setToday] = useState('');
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [play, setPlay] = useState<Play | null>(null);
  const [history, setHistory] = useState<Play[]>([]);
  const [held, setHeld] = useState<Spot | null>(null);
  const [hint, setHint] = useState<0 | 1 | 2>(0);
  const [verdict, setVerdict] = useState<Judgement | null>(null);
  const [note, setNote] = useState('');
  const [moves, setMoves] = useState(0);
  const [printList, setPrintList] = useState<Puzzle[]>([]);

  const records = useRecords('matchbou');
  const variant = variantOf(mode, level);
  const entry = records.entry(variant);
  const counted = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ x: number; y: number; from: Spot; fresh: boolean } | null>(null);

  const solved = verdict?.kind === 'correct';
  /** 局面。表示の出し分けはこれで決める（画面の約束7） */
  const phase: 'loading' | 'playing' | 'solved' = !play || !puzzle ? 'loading' : solved ? 'solved' : 'playing';
  const geom = useMemo(() => (play ? geometry(play.layout) : null), [play?.layout]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback((p: Puzzle) => {
    setPuzzle(p);
    setPlay(startPlay(p));
    setHistory([]);
    setHeld(null);
    setHint(0);
    setVerdict(null);
    setNote('');
    setMoves(0);
    counted.current = false;
  }, []);

  /** 段・モードを選び直したときの問題 */
  const pick = useCallback(
    (m: Mode, lv: Level, key: string, cleared?: readonly string[]) =>
      m === 'daily' ? dailyPuzzle(PUZZLES[lv], key) : nextPractice(PUZZLES[lv], cleared),
    [],
  );

  // 問題はマウント後に決める（日付は日本時間・記録は端末にあるため）
  useEffect(() => {
    const key = jstDateKey();
    setToday(key);
    load(pick('daily', 'kantan', key));
    // 初回のみ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 印刷が終わったら紙を空に戻す
  useEffect(() => {
    const reset = () => setPrintList([]);
    window.addEventListener('afterprint', reset);
    return () => window.removeEventListener('afterprint', reset);
  }, []);

  const choose = (m: Mode, lv: Level) => {
    setMode(m);
    setLevel(lv);
    const key = jstDateKey();
    setToday(key);
    load(pick(m, lv, key, records.entry(variantOf(m, lv)).clearedIds));
  };

  /** 正解のときの記録 */
  const finish = useCallback(
    (p: Puzzle, usedMoves: number) => {
      if (mode === 'daily') {
        // 同じ日に2回目を解いても数えない（連続日数・解いた数が増えないように）
        if (entry.lastClearedOn !== today) {
          records.finish({ outcome: 'win', moves: usedMoves, hints: hint, clearedOn: today }, variant);
        }
      } else {
        records.finish({ outcome: 'win', moves: usedMoves, hints: hint }, variant);
        records.update(variant, (e) => ({
          ...e,
          clearedIds: [...new Set([...(e.clearedIds ?? []), p.id])],
        }));
      }
      // 送るのは段と種類だけ（問題の中身は送らない）
      trackToolUse('matchbou', `clear-${mode}-${level}-${p.mode}`);
    },
    [mode, level, entry.lastClearedOn, today, records, variant, hint],
  );

  /** 棒・空き位置・棒置き場を押した（クリック・タップ・キーボード共通） */
  const activate = useCallback(
    (spot: Spot) => {
      if (!play || !puzzle || solved) return;
      const isStick = spot.kind === 'bin' ? canPick(play, spot) : hasStick(play.current, spot.pos);
      if (held === null) {
        if (canPick(play, spot)) {
          setHeld(spot);
          setNote('');
        } else {
          setNote(spot.kind === 'bin' ? '棒置き場は空です。式の棒をつまんでから押してください。' : '先に、動かす棒をつまんでください。');
        }
        return;
      }
      if (spotKey(held) === spotKey(spot)) {
        setHeld(null);
        setNote('');
        return;
      }
      // 別の棒を押したら、つまむ棒を持ち替える（棒置き場に置くのは除く）
      if (isStick && spot.kind === 'eq') {
        setHeld(spot);
        setNote('');
        return;
      }
      const r = place(play, held, spot);
      if (!r.ok) {
        const rule = MODE_RULE[play.mode];
        setNote(
          r.reason === 'limit'
            ? play.mode === 'remove'
              ? '取るのは1本だけ、置くのは棒置き場だけです。'
              : play.mode === 'add'
                ? '足すのは棒置き場の1本だけです。'
                : `動かせるのは${rule.removed}本までです。「元に戻す」で戻せます。`
            : r.reason === 'no-bin'
              ? 'この問題に棒置き場はありません。'
              : '',
        );
        return;
      }
      if (!counted.current) {
        counted.current = true;
        records.start(variant);
        trackToolUse('matchbou', `start-${mode}-${level}-${play.mode}`);
      }
      const used = moves + 1;
      setHistory((h) => [...h, play]);
      setPlay(r.play);
      setHeld(null);
      setMoves(used);
      setNote('');
      const j = judge(r.play);
      setVerdict(j.kind === 'playing' ? null : j);
      if (j.kind === 'correct') finish(puzzle, used);
    },
    [play, puzzle, solved, held, records, variant, mode, level, moves, finish],
  );

  const undo = () => {
    if (solved || history.length === 0) return;
    setPlay(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setHeld(null);
    setVerdict(null);
    setNote('');
  };

  const restart = () => {
    if (!puzzle || solved) return;
    setPlay(startPlay(puzzle));
    setHistory([]);
    setHeld(null);
    setVerdict(null);
    setNote('');
  };

  const nextPuzzle = () => {
    if (mode === 'daily') {
      // 今日の1問のあとは同じ段の練習へ
      choose('practice', level);
      return;
    }
    load(nextPractice(PUZZLES[level], records.entry(variant).clearedIds));
  };

  const showHint = () => {
    if (solved) return;
    setHint((h) => (h >= 2 ? 2 : ((h + 1) as 1 | 2)));
    trackToolUse('matchbou', `hint-${hint + 1}`);
  };

  const print = () => {
    if (!puzzle) return;
    const list = PUZZLES[level];
    const start = Math.max(0, list.findIndex((p) => p.id === puzzle.id));
    setPrintList(Array.from({ length: Math.min(PRINT_COUNT, list.length) }, (_, i) => list[(start + i) % list.length]));
    trackToolUse('matchbou', `print-${level}`);
    // 紙が描かれてから印刷ダイアログを開く
    window.setTimeout(() => window.print(), 50);
  };

  // --- ポインタ（クリック・タップ・ドラッグ） ---

  /** 画面の点 → SVG の座標と、当たり枠の半径（SVG の単位） */
  const toSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    // viewBox の余白（縦横比を保った寄せ）も含めて変換する
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    const scale = Math.hypot(ctm.a, ctm.b) || 1;
    return { x: pt.x, y: pt.y, r: HIT_RADIUS_PX / scale };
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!play || !geom || solved) return;
    const pt = toSvg(e.clientX, e.clientY);
    if (!pt) return;
    // つまんでいる間は空き位置も候補。いちばん近いものを選ぶ
    const pos = nearestPosition(geom, pt.x, pt.y, (p) => held !== null || hasStick(play.current, p), pt.r);
    if (!pos) return;
    e.preventDefault();
    const spot: Spot = { kind: 'eq', pos };
    const fresh = held === null && hasStick(play.current, pos);
    activate(spot);
    if (fresh) {
      drag.current = { x: e.clientX, y: e.clientY, from: spot, fresh };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !play || !geom) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
    // ドラッグ：離した所の空き位置（か棒置き場）に置く
    const over = document.elementFromPoint?.(e.clientX, e.clientY);
    if (over?.closest('.mb-bin')) {
      activate({ kind: 'bin' });
      return;
    }
    const pt = toSvg(e.clientX, e.clientY);
    if (!pt) return;
    const pos = nearestPosition(geom, pt.x, pt.y, (p) => !hasStick(play.current, p), pt.r * 1.5);
    if (pos) activate({ kind: 'eq', pos });
  };

  // --- 表示 ---

  const heldPos = held?.kind === 'eq' ? held.pos : null;
  const binHeld = held?.kind === 'bin';
  const streakNow = today ? currentStreak(entry.lastClearedOn, today, entry.streak) : 0;
  const dailyDoneBefore = mode === 'daily' && records.ready && entry.lastClearedOn === today && !solved && moves === 0;

  let status: ReactNode;
  if (phase === 'loading') {
    status = '問題を読み込んでいます…';
  } else if (phase === 'solved' && verdict?.kind === 'correct') {
    status = (
      <span className="mb-ok">
        せいかい！ {formatReading(verdict.reading)}
        {mode === 'daily' ? '（今日の1問）' : ''}
      </span>
    );
  } else if (note) {
    status = note;
  } else if (verdict?.kind === 'wrong') {
    status = <span className="mb-ng">{wrongText(verdict)}</span>;
  } else if (held) {
    status = binHeld ? '棒置き場の棒をつまんでいます。式の点線の位置を押して置きます。' : '棒をつまんでいます。点線の位置を押して置きます。';
  } else if (dailyDoneBefore) {
    status = '今日の1問はこの端末で解きました。もう一度遊べます（記録は増えません）。';
  } else if (play && movedCount(play) > 0) {
    const rule = MODE_RULE[play.mode];
    status = `いま ${movedCount(play)}本 動かしています（${rule.removed || rule.added}本まで）。`;
  } else {
    status = '棒を押してつまみ、空いている位置を押して置きます。';
  }

  const promptText = puzzle ? MODE_PROMPT[puzzle.mode] : '　';
  const showBin = play ? usesBin(play.mode) : false;
  const solvedDiff = solved && play ? diffConfig(play.start, play.current) : null;

  return (
    <div className="card mb-game">
      <div className="btn-row mb-modes">
        <div className="seg" role="group" aria-label="モード">
          {(['daily', 'practice'] as const).map((m) => (
            <button key={m} type="button" className={m === mode ? 'active' : ''} aria-pressed={m === mode} onClick={() => choose(m, level)}>
              {m === 'daily' ? '今日の1問' : '練習'}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="段">
          {LEVELS.map((lv) => (
            <button key={lv} type="button" className={lv === level ? 'active' : ''} aria-pressed={lv === level} onClick={() => choose(mode, lv)}>
              {LEVEL_LABEL[lv]}
            </button>
          ))}
        </div>
      </div>

      <RecordStrip
        items={[
          ...(entry.wins ? [{ label: '解いた', value: `${entry.wins}問` }] : []),
          ...(mode === 'daily' && streakNow > 0 ? [{ label: '連続', value: `${streakNow}日` }] : []),
          ...(mode === 'practice' && entry.clearedIds ? [{ label: 'この段', value: `${entry.clearedIds.length}／${PUZZLES[level].length}` }] : []),
        ]}
      />

      <p className="mb-prompt" aria-live="polite">
        {promptText}
      </p>

      <div className={`mb-stage${showBin ? ' has-bin' : ''}`}>
        {play && geom ? (
          <div className="mb-eq-wrap">
            <Equation
              layout={play.layout}
              config={play.current}
              geom={geom}
              label={(() => {
                const r = readConfig(play.layout, play.current);
                return r.ok ? `いまの式：${formatReading(r)}` : 'いまの式：読めない形';
              })()}
              held={heldPos}
              showSlots={held !== null}
              hintSlots={!solved && hint >= 1 && puzzle ? hintSlots(puzzle) : undefined}
              hintSticks={!solved && hint >= 2 && puzzle ? hintSticks(puzzle) : undefined}
              answer={solvedDiff}
              interactive={
                solved
                  ? undefined
                  : {
                      svgRef,
                      onActivate: activate,
                      focusable: (p) => held !== null || hasStick(play.current, p),
                      onPointerDown,
                      onPointerUp,
                      onPointerCancel: () => {
                        drag.current = null;
                      },
                    }
              }
            />
          </div>
        ) : (
          <div className="mb-eq-wrap mb-loading" />
        )}
        {showBin && play ? (
          <button
            type="button"
            className={`mb-bin${binHeld ? ' is-held' : ''}${held?.kind === 'eq' ? ' is-target' : ''}`}
            onClick={() => activate({ kind: 'bin' })}
            disabled={solved}
            aria-label={`棒置き場（${play.bin}本）${binHeld ? '。つまんでいます' : ''}`}
          >
            <span className="mb-bin-label">棒置き場</span>
            <svg viewBox="0 0 60 24" className="mb-bin-svg" aria-hidden="true">
              {play.bin > 0 ? <Stick x1={8} y1={12} x2={48} y2={12} className={binHeld ? 'is-held' : ''} /> : null}
            </svg>
          </button>
        ) : null}
      </div>

      {/* 文言で行数が変わると盤が動くので、枠は常に置いて高さを固定する（画面の約束1） */}
      <p className="mb-status" role="status">
        {status}
      </p>

      <div className="btn-row mb-actions">
        {phase === 'solved' ? (
          <button type="button" className="btn btn-primary" onClick={nextPuzzle}>
            {mode === 'daily' ? 'この段を練習する' : '次の問題'}
          </button>
        ) : (
          <>
            <button type="button" className="btn" onClick={undo} disabled={history.length === 0}>
              元に戻す
            </button>
            <button type="button" className="btn" onClick={restart} disabled={history.length === 0}>
              はじめから
            </button>
            <button type="button" className="btn" onClick={showHint} disabled={phase !== 'playing' || hint >= 2}>
              {hint === 0 ? 'ヒント①' : 'ヒント②'}
            </button>
          </>
        )}
        <button type="button" className="btn" onClick={print} disabled={!puzzle} aria-label={`${LEVEL_LABEL[level]}の問題12問と答えを印刷する`}>
          印刷
        </button>
      </div>

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p>
          棒を押すとつまめます（色が変わって持ち上がります）。点線の位置を押すと置けます。PC ではドラッグでも動かせます。
          キーボードでは Tab で棒と空き位置を順に選び、Enter でつまむ・置くができます。
          ヒント①は形が変わる記号を枠で囲み、ヒント②は動かす棒を光らせます（足す問題は入れる位置）。
          正解すると、元の位置を点線、動かした先を太線にして矢印で結びます。
        </p>
      </details>

      {/* 印刷用の紙。画面では隠し、@media print でこれだけを出す */}
      <div className="mb-sheet" data-print="mb-sheet" aria-hidden="true">
        <section className="mb-page">
          <p className="mb-sheet-head">
            <span>なまえ ＿＿＿＿＿＿＿＿＿＿</span>
            <span>ひづけ ＿＿＿＿＿＿＿＿</span>
          </p>
          <p className="mb-sheet-title">マッチ棒パズル（{LEVEL_LABEL[level]}）　棒を動かして、正しい式にしよう</p>
          <div className="mb-sheet-grid">
            {printList.map((p, i) => (
              <PrintItem key={p.id} p={p} n={i + 1} answer={false} />
            ))}
          </div>
          <p className="mb-sheet-note">{SAFETY_NOTE}</p>
          <p className="mb-sheet-foot">{PRINT_URL}</p>
        </section>
        <section className="mb-page mb-answers">
          <p className="mb-sheet-title">こたえ（点線＝元の位置・太線＝動かした先）</p>
          <div className="mb-sheet-grid">
            {printList.map((p, i) => (
              <PrintItem key={p.id} p={p} n={i + 1} answer />
            ))}
          </div>
          <p className="mb-sheet-foot">{PRINT_URL}</p>
        </section>
      </div>
    </div>
  );
}
