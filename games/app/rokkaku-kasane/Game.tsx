'use client';

/**
 * 六角タイル重ねの画面。
 *
 * 仕様: docs/features/game-rokkaku-kasane.md
 *
 * 寄せ・消去・連鎖・山の生成・終わりの判定は、すべて `lib/rokkaku-kasane.ts`（純関数）が持つ。
 * ここは**入力（タップ・ドラッグ・キーボード）と描画だけ**。
 *
 * - `play` は 1 手ぶんのステップの列を返す。ここではそれを**1 段ずつ間を置いて描く**
 *   （1 手あたり 1.5 秒以内。盤をタップすると早送り。`prefers-reduced-motion` ではほぼ間を置かない）
 * - どこが光るか（寄っている山・消えている山）は ref の `Fx` に置き、`lib/` の状態には入れない
 * - 色だけに頼らず、色ごとに模様（無地・縞・点・斜線・格子・波）を重ねる
 */

import { useCallback, useEffect, useReducer, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  CELL_COUNT,
  CELLS,
  dailyGameSeed,
  moveCursor,
  newGame,
  play,
  shareText,
  stackView,
  variantOf,
  type Board,
  type Color,
  type GameState,
  type Mode,
  type Stack,
} from '@/lib/rokkaku-kasane';
import { localDateKey } from '@/lib/daily';
import { SITE_URL } from '@/lib/registry';
import { trackToolUse } from '@/lib/analytics';
import { BestBadge, useRecords } from '@/app/_records/Records';
import { bestScoreOf, type Improved } from '@/lib/records';

/**
 * 6 色。マッチ3・カラーソートと同じく、ここに定数で持つ（`globals.css` にトークンは足さない）。
 * 色だけで見分けさせないよう、`PATTERN_NAMES` の模様を 1 対 1 で重ねる
 */
const COLORS = ['#e5484d', '#2f7ae5', '#1f9d55', '#d4a106', '#9b5de5', '#ef7d22'] as const;
const COLOR_NAMES = ['赤', '青', '緑', '黄', '紫', '橙'] as const;
const PATTERN_NAMES = ['無地', '縞', '点', '斜線', '格子', '波'] as const;

const MODE_LABEL: Record<Mode, string> = { daily: '毎日の盤', anytime: 'いつでも' };

/** 1 手の演出の上限（ms）。ステップが多い手は 1 段を短くする */
const TURN_BUDGET_MS = 1300;
const STEP_MAX_MS = 260;
const REDUCED_STEP_MS = 40;

/** 六角の大きさ（外接円の半径＝1）。pointy-top */
const SQRT3 = Math.sqrt(3);
/** 山 1 枚ぶんの持ち上げ */
const LAYER_DY = 0.055;

const NAME = '六角タイル重ね';

interface Fx {
  /** 寄っている移し元・移し先 */
  from: number | null;
  to: number | null;
  /** 消えている山 */
  clearing: number | null;
  popup: string;
}

interface Result {
  score: number;
  maxChain: number;
  improved: Improved;
  best?: number;
}

function center(i: number): [number, number] {
  const { q, r } = CELLS[i];
  return [SQRT3 * (q + r / 2), 1.5 * r];
}

function hexPoints(cx: number, cy: number, radius: number): string {
  const pts: string[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k - 30);
    pts.push(`${(cx + radius * Math.cos(a)).toFixed(3)},${(cy + radius * Math.sin(a)).toFixed(3)}`);
  }
  return pts.join(' ');
}

/** 色ごとの模様。上の面と側面の層に重ねる（色覚の多様性への配慮） */
function Patterns() {
  const ink = 'rgba(0,0,0,0.38)';
  return (
    <defs>
      {/* 0 無地：模様なし */}
      <pattern id="rk-p1" patternUnits="userSpaceOnUse" width="0.22" height="0.22">
        <rect x="0" y="0" width="0.22" height="0.07" fill={ink} />
      </pattern>
      <pattern id="rk-p2" patternUnits="userSpaceOnUse" width="0.24" height="0.24">
        <circle cx="0.12" cy="0.12" r="0.045" fill={ink} />
      </pattern>
      <pattern id="rk-p3" patternUnits="userSpaceOnUse" width="0.2" height="0.2" patternTransform="rotate(45)">
        <rect x="0" y="0" width="0.065" height="0.2" fill={ink} />
      </pattern>
      <pattern id="rk-p4" patternUnits="userSpaceOnUse" width="0.22" height="0.22">
        <path d="M0 0H0.22M0 0V0.22" stroke={ink} strokeWidth="0.06" fill="none" />
      </pattern>
      <pattern id="rk-p5" patternUnits="userSpaceOnUse" width="0.3" height="0.2">
        <path d="M0 0.1Q0.075 0 0.15 0.1T0.3 0.1" stroke={ink} strokeWidth="0.045" fill="none" />
      </pattern>
    </defs>
  );
}

/** 1 つの山を (cx, cy) を底にして描く。`r` は六角の半径 */
function StackShape({ stack, cx, cy, r, glow }: { stack: Stack; cx: number; cy: number; r: number; glow?: boolean }) {
  const v = stackView(stack);
  if (v.layers.length === 0) return null;
  const top = v.layers.length - 1;
  const topY = cy - top * LAYER_DY;
  return (
    <g className={glow ? 'rk-stack glow' : 'rk-stack'}>
      {v.layers.map((c, j) => {
        const y = cy - j * LAYER_DY;
        const pts = hexPoints(cx, y, r);
        return (
          <g key={j}>
            <polygon points={pts} fill={COLORS[c]} className="rk-tile" />
            {c > 0 ? <polygon points={pts} fill={`url(#rk-p${c})`} className="rk-tile-pattern" /> : null}
          </g>
        );
      })}
      {v.hiddenLabel ? (
        <text x={cx} y={cy + r * 0.78} className="rk-hidden">
          {v.hiddenLabel}
        </text>
      ) : null}
      <text x={cx} y={topY} className="rk-count" dominantBaseline="central">
        {v.topCount}
      </text>
      <title>{`${COLOR_NAMES[v.topColor as Color]}（${PATTERN_NAMES[v.topColor as Color]}）が${v.topCount}枚、全部で${stack.length}枚`}</title>
    </g>
  );
}

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export default function Game() {
  const [mode, setMode] = useState<Mode>('daily');
  const [state, setState] = useState<GameState | null>(null);
  /** 描いている盤（演出の途中の盤もここに入る） */
  const [shown, setShown] = useState<Board | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursor] = useState(Math.floor(CELL_COUNT / 2));
  /** キーボードで動かし始めたらカーソルの枠を出す */
  const [keyboard, setKeyboard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState('');
  /** 「今日」は端末のローカル日付。マウント後に決める */
  const [today, setToday] = useState('');

  const records = useRecords('rokkaku-kasane');
  const variant = variantOf(mode);
  const entry = records.entry(variant);
  const counted = useRef(false);
  const fxRef = useRef<Fx>({ from: null, to: null, clearing: null, popup: '' });
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const generation = useRef(0);
  /** 演出の早送り（盤をタップすると残りの間を飛ばす） */
  const skip = useRef(false);
  const drag = useRef<{ hand: number; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const start = useCallback((next: Mode, dateKey: string) => {
    generation.current++;
    const seed = next === 'daily' ? dailyGameSeed(dateKey) : (Math.random() * 2 ** 32) | 0;
    const g = newGame(next, seed);
    fxRef.current = { from: null, to: null, clearing: null, popup: '' };
    setState(g);
    setShown(g.board);
    setSelected(null);
    setBusy(false);
    setResult(null);
    setCopied(false);
    setNote('');
    counted.current = false;
    skip.current = false;
    trackToolUse('rokkaku-kasane', `new-${next}`);
  }, []);

  // 生成はマウント後（静的書き出しのHTMLに今日の盤を焼き付けない）
  useEffect(() => {
    const key = localDateKey();
    setToday(key);
    start('daily', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = useCallback(
    (g: GameState) => {
      trackToolUse('rokkaku-kasane', 'gameover');
      const daily = g.mode === 'daily';
      const v = variantOf(g.mode);
      const { improved, records: after } = records.finish({ score: g.score, scoredOn: daily ? today : undefined }, v);
      const saved = after[v] ?? {};
      setResult({
        score: g.score,
        maxChain: g.maxChain,
        improved,
        best: daily ? bestScoreOf(saved, today) : saved.bestScore,
      });
    },
    [records, today],
  );

  const stepMs = useCallback((steps: number) => {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return REDUCED_STEP_MS;
    return Math.min(STEP_MAX_MS, Math.floor(TURN_BUDGET_MS / Math.max(1, steps + 1)));
  }, []);

  /** 手元の handIndex 番目を cell に置き、寄せの列を再生する */
  const place = useCallback(
    async (handIndex: number, cell: number) => {
      if (!state || busy || result) return;
      const r = play(state, handIndex, cell);
      if (!r) {
        setNote(state.board[cell]?.length ? 'そのマスは埋まっています' : '');
        return;
      }
      if (!counted.current) {
        counted.current = true;
        records.start(variant);
      }
      const gen = generation.current;
      const alive = () => generation.current === gen;
      setSelected(null);
      setNote('');
      setBusy(true);
      skip.current = false;
      const ms = stepMs(r.steps.length);
      const pause = async (t: number) => {
        if (!skip.current) await wait(t);
      };
      const fx = fxRef.current;
      // 置いた直後の盤（手元からは消す。1つの山は画面の1か所にだけ出す）
      setState({ ...state, hand: state.hand.map((h, i) => (i === handIndex ? null : h)) });
      setShown(r.placedBoard);
      if (r.steps.length > 0) await pause(ms);
      if (!alive()) return;
      for (const step of r.steps) {
        if (step.kind === 'move') {
          fx.from = step.from;
          fx.to = step.to;
          fx.clearing = null;
        } else {
          fx.from = null;
          fx.to = null;
          fx.clearing = step.at;
          fx.popup = step.k >= 2 ? `+${step.points}（連鎖 ${step.k}）` : `+${step.points}`;
          redraw();
          await pause(ms);
          if (!alive()) return;
        }
        setShown(step.board);
        redraw();
        await pause(ms);
        if (!alive()) return;
      }
      fxRef.current = { from: null, to: null, clearing: null, popup: '' };
      setShown(r.state.board);
      setState(r.state);
      setBusy(false);
      // 次の山を選んでおく（片手で続けて置けるように）
      const next = r.state.hand.findIndex((h) => h !== null);
      setSelected(r.state.over || next < 0 ? null : next);
      if (r.state.over) finish(r.state);
    },
    [state, busy, result, records, variant, stepMs, finish],
  );

  const tapCell = useCallback(
    (cell: number) => {
      if (busy) {
        skip.current = true;
        return;
      }
      if (!state || result) return;
      setCursor(cell);
      if (selected === null) {
        setNote('先に手元の山を選んでください');
        return;
      }
      void place(selected, cell);
    },
    [busy, state, result, selected, place],
  );

  const pickHand = useCallback(
    (i: number) => {
      if (!state || busy || result || state.hand[i] === null) return;
      // 手元の山のタップは「選ぶ」だけ（同じ山をもう一度押しても外さない）。
      // 置いたあとは次の山を自動で選んでいるので、トグルにすると選ぼうとしたタップで外れてしまう
      setSelected(i);
      setNote('');
    },
    [state, busy, result],
  );

  // ---- ドラッグで置く ----
  const onHandPointerDown = useCallback(
    (e: PointerEvent<HTMLButtonElement>, i: number) => {
      if (!state || busy || result || state.hand[i] === null) return;
      drag.current = { hand: i, x: e.clientX, y: e.clientY, moved: false };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    [state, busy, result],
  );

  const onHandPointerMove = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.moved) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) {
      d.moved = true;
      setSelected(d.hand);
    }
  }, []);

  const onHandPointerUp = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      drag.current = null;
      if (!d || !d.moved) return;
      suppressClick.current = true;
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-cell]');
      const cell = el ? Number(el.getAttribute('data-cell')) : NaN;
      if (Number.isInteger(cell)) void place(d.hand, cell);
    },
    [place],
  );

  // ---- キーボード ----
  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (!state) return;
      const dirs: Record<string, 'left' | 'right' | 'up' | 'down'> = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowDown: 'down',
      };
      if (e.key in dirs) {
        e.preventDefault();
        setKeyboard(true);
        setCursor((c) => moveCursor(c, dirs[e.key]));
        return;
      }
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        e.preventDefault();
        setKeyboard(true);
        pickHand(Number(e.key) - 1);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        // ボタンの上の Enter / Space はボタン自身に任せる
        if ((e.target as HTMLElement).tagName === 'BUTTON') return;
        e.preventDefault();
        setKeyboard(true);
        if (busy) {
          skip.current = true;
          return;
        }
        const h = selected ?? state.hand.findIndex((x) => x !== null);
        if (h >= 0) void place(h, cursor);
      }
    },
    [state, busy, selected, cursor, pickHand, place],
  );

  const copyResult = useCallback(() => {
    if (!result || !state) return;
    const text = shareText({
      mode: state.mode,
      score: result.score,
      maxChain: result.maxChain,
      dateKey: state.mode === 'daily' ? today : undefined,
      url: `${SITE_URL}/rokkaku-kasane/`,
    });
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        trackToolUse('rokkaku-kasane', 'copy-result');
      },
      () => setCopied(false),
    );
  }, [result, state, today]);

  const fx = fxRef.current;
  const board = shown;
  const best = mode === 'daily' ? bestScoreOf(entry, today) : entry.bestScore;
  const over = state?.over ?? false;

  return (
    // 盤の大きさを決める変数（--chrome / --board-max）はこの入れ物に置く（app/globals.css の .rk-game）
    <div className="card rk-game" onKeyDown={onKeyDown}>
      <div className="btn-row">
        <div className="seg" role="group" aria-label="モード">
          {(['daily', 'anytime'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={m === mode ? 'active' : ''}
              aria-pressed={m === mode}
              onClick={() => {
                setMode(m);
                start(m, today);
              }}
            >
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={() => start(mode, today)}>
          {mode === 'daily' ? 'やり直す' : '作り直す'}
        </button>
      </div>

      {/* 得点 / 連鎖 / ベスト。height で1行ぶん確保する（伸び縮みさせない） */}
      <p className="rk-stats" aria-live="polite">
        <span>
          <strong>{(state?.score ?? 0).toLocaleString('ja-JP')}</strong>点
        </span>
        <span>
          連鎖 <strong>{state?.maxChain ?? 0}</strong>
        </span>
        <span>
          {mode === 'daily' ? '今日のベスト' : 'ベスト'} <strong>{(best ?? 0).toLocaleString('ja-JP')}</strong>
        </span>
      </p>

      {board === null ? (
        <div className="rk-loading">盤を作っています…</div>
      ) : (
        <div className="rk-wrap">
          <svg
            className={`rk-board${over ? ' done' : ''}`}
            viewBox="-4.45 -4.55 8.9 8.75"
            role="grid"
            tabIndex={0}
            aria-label={`${NAME}の盤（六角形の${CELL_COUNT}マス）。手元の山を選んでから空きマスを押すと置けます。キーボードでは 1・2・3 で山を選び、矢印キーでマスを動かして Enter で置きます`}
            onContextMenu={(e) => e.preventDefault()}
          >
            <Patterns />
            {CELLS.map((_, i) => {
              const [cx, cy] = center(i);
              const stack = board[i];
              const empty = stack.length === 0;
              const cls = [
                'rk-cell',
                empty ? 'empty' : '',
                fx.to === i ? 'target' : '',
                fx.clearing === i ? 'clearing' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <g
                  key={i}
                  data-cell={i}
                  className={cls}
                  role="gridcell"
                  aria-label={empty ? `空きマス ${i + 1}` : `マス ${i + 1}`}
                  onClick={() => tapCell(i)}
                >
                  <polygon points={hexPoints(cx, cy, 0.97)} className="rk-slot" />
                  <StackShape stack={stack} cx={cx} cy={cy + 0.12} r={0.78} glow={fx.to === i || fx.clearing === i} />
                  {keyboard && cursor === i ? (
                    <polygon points={hexPoints(cx, cy, 0.93)} className="rk-cursor" />
                  ) : null}
                </g>
              );
            })}
          </svg>
          {fx.popup ? (
            <div className="rk-popup" aria-hidden="true">
              {fx.popup}
            </div>
          ) : null}
        </div>
      )}

      {/* 手元の 3 山。置いた山の枠は空のまま残す（並びを動かさない） */}
      <div className="rk-hand" role="group" aria-label="手元の山">
        {[0, 1, 2].map((i) => {
          const h = state?.hand[i] ?? null;
          const v = h ? stackView(h) : null;
          return (
            <button
              key={i}
              type="button"
              className={`rk-piece${selected === i ? ' selected' : ''}`}
              aria-pressed={selected === i}
              disabled={!h || busy || over}
              aria-label={
                h && v
                  ? `${i + 1}番目の山：上は${COLOR_NAMES[v.topColor as Color]}が${v.topCount}枚、全部で${h.length}枚`
                  : `${i + 1}番目：置いた`
              }
              onClick={() => {
                if (suppressClick.current) {
                  suppressClick.current = false;
                  return;
                }
                pickHand(i);
              }}
              onPointerDown={(e) => onHandPointerDown(e, i)}
              onPointerMove={onHandPointerMove}
              onPointerUp={onHandPointerUp}
              onPointerCancel={() => {
                drag.current = null;
              }}
            >
              <span className="rk-key" aria-hidden="true">
                {i + 1}
              </span>
              {/* 模様（rk-p1〜5）は盤の SVG の defs を参照する（id を重複させない） */}
              <svg viewBox="-1 -1.15 2 2.2" aria-hidden="true">
                {h ? <StackShape stack={h} cx={0} cy={0.35} r={0.8} /> : null}
              </svg>
            </button>
          );
        })}
      </div>

      {/* 案内の1行。空でも枠は置く */}
      <p className="rk-note">
        {note ||
          (busy
            ? '盤を押すと早送り'
            : over
              ? 'どの空きマスにも置けなくなりました'
              : selected === null
                ? '手元の山を選んでください'
                : '空いているマスを押して置きます')}
      </p>

      {result && (
        <div className="rk-result">
          <p className="rk-result-score">
            {state?.mode === 'daily' ? `${today}　` : ''}
            {result.score.toLocaleString('ja-JP')} 点
            <BestBadge improved={result.improved} />
          </p>
          <p className="rk-result-detail">
            連鎖 {result.maxChain}・置いた山 {state?.placed ?? 0}
            {result.best !== undefined
              ? `・${state?.mode === 'daily' ? '今日のベスト' : 'ベスト'} ${result.best.toLocaleString('ja-JP')}`
              : ''}
          </p>
          <p className="rk-share">
            <button type="button" className="btn" onClick={copyResult}>
              {copied ? 'コピーしました' : '結果をコピー'}
            </button>
            <button type="button" className="btn" onClick={() => start(mode, today)}>
              もう一度
            </button>
          </p>
        </div>
      )}

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p>
          山の上の数字は<strong>一番上の色が何枚続いているか</strong>、側面の「＋N」は描ききれない下の層の枚数です。
          色ごとに模様（{PATTERN_NAMES.map((p, i) => `${COLOR_NAMES[i]}＝${p}`).join('・')}）を付けています。
          置いた山の一番上の色が、つながっている同じ色の山と<strong>一番多い山へ1つに寄り</strong>、10 枚以上で消えます。
          取り消しはありません。
          {mode === 'daily' ? '「毎日の盤」は日付から決まる山の出方で、今日のベストはこの端末のブラウザに保存しています。' : ''}
        </p>
      </details>
    </div>
  );
}
