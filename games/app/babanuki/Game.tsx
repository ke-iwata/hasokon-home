'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  activeSeats,
  arrangeSource,
  cpuChooseDraw,
  cpuKnowsPlayerHasJoker,
  deal,
  discardCounts,
  draw,
  drawSource,
  emptyMemory,
  FACE_EMOJI,
  FACE_LABEL,
  handRows,
  HUMAN,
  isJoker,
  LEVELS,
  memoryForNewRound,
  MIN_TAP,
  MODES,
  moveJoker,
  placeOf,
  PLAYER_OPTIONS,
  rememberDraw,
  rollFaces,
  seatNames,
  settle,
  shuffleJoker,
  type BabaState,
  type BCard,
  type CpuMemory,
  type DrawEvent,
  type Face,
  type Level,
  type Mode,
  type Players,
} from '@/lib/babanuki';
import { RANK_LABEL, SUIT_SYMBOL, type Card as CardModel } from '@/lib/cards';
import { CardView, JokerView } from '@/app/_cards/CardView';
import { RecordStrip, useRecords } from '@/app/_records/Records';
import { trackToolUse } from '@/lib/analytics';
import { winRate } from '@/lib/records';
import { CpuSpeedSeg, delayFor, readCpuSpeed, writeCpuSpeed, type CpuSpeed } from '@/app/_cpu/CpuSpeed';

/**
 * ババ抜きの画面。ロジックは `lib/babanuki.ts`（純関数）にあり、ここは入力と描画だけ。
 * 仕様: docs/features/game-babanuki.md
 */

const SLUG = 'babanuki';
const SETTINGS_KEY = 'babanuki:settings';
/** CPU が引くまでの間（ms、「ふつう」のとき） */
const THINK_MS = 800;
/** 組になった 2 枚を光らせておく間 */
const PAIR_MS = 700;

const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const;

interface Settings {
  mode: Mode;
  players: Players;
  level: Level;
}

function readSettings(): Settings {
  const def: Settings = { mode: 'baba', players: 4, level: 'normal' };
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    return {
      mode: raw.mode === 'jiji' ? 'jiji' : 'baba',
      players: raw.players === 3 || raw.players === 5 ? raw.players : 4,
      level: raw.level === 'easy' || raw.level === 'hard' ? raw.level : 'normal',
    };
  } catch {
    return def;
  }
}

function writeSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // 覚えられなくても、その局は普通に遊べる
  }
}

function cardName(c: BCard): string {
  return isJoker(c) ? 'ジョーカー' : `${SUIT_SYMBOL[c.suit!]}${RANK_LABEL[c.rank as keyof typeof RANK_LABEL]}`;
}

function toModel(c: BCard): CardModel {
  return { id: c.id, rank: c.rank as CardModel['rank'], suit: c.suit!, faceUp: true };
}

function Face({ c, onClick, className }: { c: BCard; onClick?: () => void; className?: string }) {
  if (isJoker(c)) return <JokerView onClick={onClick} />;
  return <CardView card={toModel(c)} onClick={onClick} className={className} />;
}

/** 手札の並び（1 段・2 段・2 段の重ね）。`render` は 1 枚ぶんの中身 */
function Fan({
  cards,
  width,
  render,
  liftIndex,
}: {
  cards: readonly BCard[];
  width: number;
  render: (c: BCard, i: number) => React.ReactNode;
  liftIndex?: number | null;
}) {
  const { rows, perRow, visible } = handRows(cards.length, width);
  const lines = rows === 1 ? [cards] : [cards.slice(0, perRow), cards.slice(perRow)];
  let offset = 0;
  return (
    <>
      {lines.map((line, ri) => {
        const start = offset;
        offset += line.length;
        return (
          <div key={ri} className="bb-row">
            {line.map((c, k) => {
              const i = start + k;
              return (
                <span
                  key={c.id}
                  data-idx={i}
                  className={`bb-slot${liftIndex === i ? ' lifted' : ''}`}
                  style={{ width: MIN_TAP, marginLeft: k === 0 ? 0 : visible - MIN_TAP }}
                >
                  {render(c, i)}
                </span>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

export default function Game() {
  const [settings, setSettings] = useState<Settings>({ mode: 'baba', players: 4, level: 'normal' });
  const [speed, setSpeed] = useState<CpuSpeed>('normal');
  const [game, setGame] = useState<BabaState | null>(null);
  /** 遊ぶ人の手番で、引かれる CPU が並べ直し・顔を決めた手番の番号と顔 */
  const [prep, setPrep] = useState<{ turnNo: number; faces: Face[] } | null>(null);
  const [lifted, setLifted] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [drawW, setDrawW] = useState(320);
  const [handW, setHandW] = useState(320);
  const records = useRecords(SLUG);
  const entry = records.entry(settings.mode);
  const memories = useRef<CpuMemory[]>([]);
  const started = useRef(false);
  const recorded = useRef(false);
  const heldJoker = useRef(false);
  /** 次の局を始める人（前の局の負けの人） */
  const nextFirst = useRef(HUMAN);
  const drawRef = useRef<HTMLDivElement | null>(null);
  const handRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  const start = useCallback((s: Settings, first: number) => {
    started.current = false;
    recorded.current = false;
    setPrep(null);
    setLifted(null);
    setNote('');
    const g = deal({ mode: s.mode, players: s.players }, Math.random, first);
    if (memories.current.length !== s.players) {
      memories.current = Array.from({ length: s.players }, () => emptyMemory());
    } else {
      memories.current = memories.current.map(memoryForNewRound);
    }
    heldJoker.current = g.hands[HUMAN].some(isJoker);
    setGame(g);
  }, []);

  useEffect(() => {
    const s = readSettings();
    setSettings(s);
    setSpeed(readCpuSpeed(SLUG));
    start(s, HUMAN);
  }, [start]);

  // 札を並べる幅を測る（1 段・2 段・重ねの切り替えに使う）
  useEffect(() => {
    const measure = () => {
      if (drawRef.current) setDrawW(drawRef.current.clientWidth);
      if (handRef.current) setHandW(handRef.current.clientWidth);
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    if (ro) {
      if (drawRef.current) ro.observe(drawRef.current);
      if (handRef.current) ro.observe(handRef.current);
    }
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []);

  const names = seatNames(settings.players);

  const describe = useCallback(
    (ev: DrawEvent) => {
      const who = ev.drawer === HUMAN ? 'あなた' : names[ev.drawer];
      const from = ev.source === HUMAN ? 'あなた' : names[ev.source];
      // CPU が引いた札は見えない（あなたから引いたときだけ、何を引かれたか分かる）
      const seen = ev.drawer === HUMAN || ev.source === HUMAN;
      const what = seen ? `の${cardName(ev.card)}` : 'から 1 枚';
      return ev.matched ? `${who}が${from}${what}を引いて組！` : `${who}が${from}${what}を引きました`;
    },
    [names],
  );

  const doDraw = useCallback(
    (s: BabaState, index: number) => {
      const r = draw(s, index);
      const ev = r.event;
      memories.current = rememberDraw(memories.current, {
        drawer: ev.drawer,
        source: ev.source,
        index: ev.index,
        count: ev.count,
        joker: isJoker(ev.card),
      });
      if (ev.drawer === HUMAN && isJoker(ev.card)) heldJoker.current = true;
      setNote(describe(ev));
      setGame(r.state);
    },
    [describe],
  );

  // CPU の手番・組を見せる間・遊ぶ人の手番の準備（CPU の並べ直しと顔）
  useEffect(() => {
    if (!game) return;
    if (game.phase === 'pair') {
      const t = window.setTimeout(() => setGame(settle(game)), delayFor(PAIR_MS, speed));
      return () => window.clearTimeout(t);
    }
    if (game.phase !== 'draw') return;
    if (game.turn === HUMAN) {
      if (prep?.turnNo === game.turnNo) return;
      const src = drawSource(game, HUMAN);
      const arranged = arrangeSource(game, settings.level, memories.current[src] ?? emptyMemory(), Math.random);
      setGame(arranged);
      setPrep({ turnNo: game.turnNo, faces: rollFaces(arranged.hands[src], settings.level, Math.random) });
      setLifted(null);
      return;
    }
    const t = window.setTimeout(() => {
      const drawer = game.turn;
      const src = drawSource(game, drawer);
      const mem = memories.current[drawer] ?? emptyMemory();
      const knows = cpuKnowsPlayerHasJoker(mem, game.hands[drawer], activeSeats(game).length, game.options.mode);
      const idx = cpuChooseDraw(game.hands[src].length, settings.level, src === HUMAN, knows, mem, Math.random);
      doDraw(game, idx);
    }, delayFor(THINK_MS, speed));
    return () => window.clearTimeout(t);
  }, [game, prep, settings.level, speed, doDraw]);

  // 終局：記録する
  useEffect(() => {
    if (!game || game.phase !== 'finished' || recorded.current) return;
    recorded.current = true;
    const lost = game.loser === HUMAN;
    nextFirst.current = game.loser ?? HUMAN;
    if (!started.current) records.start(game.options.mode);
    records.finish(
      {
        outcome: lost ? 'loss' : 'win',
        countStreak: true,
        jokerFree: game.options.mode === 'baba' && !heldJoker.current,
      },
      game.options.mode,
    );
    trackToolUse(SLUG, `${lost ? 'lose' : 'win'}-${game.options.mode}`);
  }, [game, records]);

  const humanTurn = !!game && game.phase === 'draw' && game.turn === HUMAN && prep?.turnNo === game.turnNo;
  const source = game ? drawSource(game, HUMAN) : 0;

  const begin = useCallback(() => {
    if (!game || started.current) return;
    started.current = true;
    records.start(game.options.mode);
    trackToolUse(SLUG, `begin-${game.options.mode}`);
  }, [game, records]);

  const pick = useCallback(
    (i: number) => {
      if (!game || !humanTurn) return;
      if (lifted === i) {
        begin();
        setLifted(null);
        doDraw(game, i);
      } else {
        setLifted(i);
      }
    },
    [game, humanTurn, lifted, begin, doDraw],
  );

  // キーボード：←→ で選び Enter で引く
  useEffect(() => {
    if (!humanTurn || !game) return;
    const n = game.hands[source].length;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.key === 'ArrowRight' ? 1 : -1;
        setLifted((prev) => (prev === null ? (step > 0 ? 0 : n - 1) : (prev + step + n) % n));
      } else if (e.key === 'Enter' && lifted !== null) {
        const tagName = (e.target as HTMLElement | null)?.tagName;
        if (tagName === 'BUTTON') return; // フォーカスのあるボタンの標準の動きを優先
        e.preventDefault();
        pick(lifted);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [humanTurn, game, source, lifted, pick]);

  const change = (next: Partial<Settings>) => {
    const s = { ...settings, ...next };
    setSettings(s);
    writeSettings(s);
    nextFirst.current = HUMAN;
    if (next.players !== undefined) memories.current = [];
    start(s, HUMAN);
    trackToolUse(SLUG, `new-${s.mode}`);
  };

  const again = () => {
    start(settings, nextFirst.current);
    trackToolUse(SLUG, `new-${settings.mode}`);
  };

  const setMyHand = (fn: (h: BCard[]) => BCard[], action: 'shuffle' | 'joker-move') => {
    if (!game || game.phase === 'finished') return;
    const hands = game.hands.map((h, i) => (i === HUMAN ? fn(h) : h));
    setGame({ ...game, hands });
    trackToolUse(SLUG, action);
  };

  if (!game) {
    return (
      <div className="card cardgame bb-game">
        <p className="bb-msg">配っています…</p>
      </div>
    );
  }

  const finished = game.phase === 'finished';
  const myHand = game.hands[HUMAN];
  const jokerAt = myHand.findIndex(isJoker);
  const canArrange = !finished && jokerAt >= 0 && myHand.length > 1;
  const counts = discardCounts(game.discards);
  const n = game.hands.length;
  // 席は左から 上家 → … → 下家（画面で「引く相手」を左、「引かれる相手」を右に固定する）
  const seatOrder = Array.from({ length: n - 1 }, (_, k) => n - 1 - k);
  const settingsLocked = started.current && !finished;

  const faceOf = (seat: number): Face => {
    if (finished || seat !== source || !humanTurn || lifted === null || !prep) return 'neutral';
    return prep.faces[lifted] ?? 'neutral';
  };

  const message = (() => {
    if (finished) {
      if (game.loser === HUMAN) return 'あなたの負け…最後まで負けの札が残りました';
      return `あなたは ${placeOf(game, HUMAN) + 1} 位で上がり！ ${names[game.loser ?? 0]}の負けです`;
    }
    if (game.phase === 'pair' && game.pending) {
      const who = game.pending.drawer === HUMAN ? 'あなた' : names[game.pending.drawer];
      return `${who}が組を捨てます`;
    }
    if (game.finished.includes(HUMAN)) return `あなたは ${placeOf(game, HUMAN) + 1} 位で上がりました。続きを見ています`;
    if (humanTurn) {
      return lifted === null
        ? `あなたの番。${names[source]}の札を押して持ち上げ、もう一度押して引きます`
        : `もう一度押すと引きます（別の札を押せば変えられます）`;
    }
    const from = drawSource(game, game.turn);
    return `${names[game.turn]}が${from === HUMAN ? 'あなた' : names[from]}から引いています`;
  })();

  // ジョーカーのドラッグ：離した位置の札の場所へ動かす
  const onJokerPointerDown = (e: React.PointerEvent) => {
    if (!canArrange) return;
    dragging.current = true;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onJokerPointerUp = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-idx]') as HTMLElement | null;
    if (!el || !handRef.current?.contains(el)) return;
    const to = Number(el.dataset.idx);
    if (Number.isFinite(to) && to !== jokerAt) setMyHand((h) => moveJoker(h, to), 'joker-move');
  };

  const rate = winRate(entry);

  return (
    <div className="card cardgame bb-game">
      <div className="btn-row">
        <div className="seg" role="group" aria-label="遊び方">
          {(Object.keys(MODES) as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={m === settings.mode ? 'active' : ''}
              aria-pressed={m === settings.mode}
              disabled={settingsLocked}
              onClick={() => change({ mode: m })}
            >
              {MODES[m].label}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="人数">
          {PLAYER_OPTIONS.map((p) => (
            <button
              key={p}
              type="button"
              className={p === settings.players ? 'active' : ''}
              aria-pressed={p === settings.players}
              disabled={settingsLocked}
              onClick={() => change({ players: p })}
            >
              {p}人
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="CPUの強さ">
          {(Object.keys(LEVELS) as Level[]).map((l) => (
            <button
              key={l}
              type="button"
              className={l === settings.level ? 'active' : ''}
              aria-pressed={l === settings.level}
              disabled={settingsLocked}
              onClick={() => change({ level: l })}
            >
              {LEVELS[l].label}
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
          { label: MODES[settings.mode].label, value: `${entry.plays ?? 0}回` },
          { label: '勝率', value: rate === null ? '—' : `${rate}%` },
          { label: '連勝', value: `${entry.winStreak ?? 0}（最高 ${entry.bestWinStreak ?? 0}）` },
        ]}
      />

      <div className={`bb-seats bb-seats-${n - 1}`}>
        {seatOrder.map((seat) => {
          const out = game.finished.includes(seat);
          const face = faceOf(seat);
          return (
            <div
              key={seat}
              className={`bb-seat${!finished && game.turn === seat ? ' active' : ''}${seat === source && !finished ? ' source' : ''}`}
            >
              <span className="bb-seat-name">
                {names[seat]}
                {seat === source && !finished ? '（引く相手）' : ''}
              </span>
              <span className="bb-face" role="img" aria-label={FACE_LABEL[face]} aria-live="polite">
                {FACE_EMOJI[face]}
              </span>
              <span className="bb-seat-count">
                {out
                  ? `${placeOf(game, seat) + 1}位で上がり`
                  : finished && game.loser === seat
                    ? '負け'
                    : `${game.hands[seat].length}枚`}
              </span>
            </div>
          );
        })}
      </div>

      <div ref={drawRef} className="bb-draw" aria-label={finished ? '結果' : `${names[source]}の手札`}>
        {finished ? (
          <div className="bb-result">
            <ol>
              {Array.from({ length: n }, (_, i) => i)
                .sort((a, b) => placeOf(game, a) - placeOf(game, b))
                .map((p) => (
                  <li key={p} className={p === HUMAN ? 'me' : ''}>
                    {p === game.loser ? '負け' : `${placeOf(game, p) + 1}位`}　{names[p]}
                  </li>
                ))}
            </ol>
            {game.options.mode === 'baba' && (
              <p className="bb-free">
                ジョーカーを最後まで持たなかった局 <strong>{entry.jokerFree ?? 0}</strong>
                {!heldJoker.current ? '（この局も！）' : ''}
              </p>
            )}
            {game.jiji && (
              <div className="bb-jiji">
                <span>抜かれていた札（ジジ）</span>
                <span className="bb-slot">
                  <Face c={game.jiji} />
                </span>
              </div>
            )}
          </div>
        ) : game.phase === 'pair' && game.pending ? (
          <div className="bb-row bb-pair">
            {game.pending.cards.map((c) => (
              <span key={c.id} className="bb-slot glow">
                <Face c={c} />
              </span>
            ))}
          </div>
        ) : (
          <Fan
            cards={game.hands[source]}
            width={drawW}
            liftIndex={humanTurn ? lifted : null}
            render={(c, i) => (
              <CardView
                card={{ id: c.id, rank: 1, suit: 'spade', faceUp: false }}
                className={humanTurn ? 'bb-pickable' : ''}
                onClick={() => pick(i)}
              />
            )}
          />
        )}
      </div>

      <div className="bb-discards" aria-label="捨て札の一覧">
        {RANKS.map((r, i) => (
          <span key={r} className={`bb-dc${counts[i] === 4 ? ' full' : ''}`} aria-label={`${RANK_LABEL[r]}は${counts[i]}枚捨てられた`}>
            <span className="bb-dc-rank">{RANK_LABEL[r]}</span>
            <span className="bb-dc-count">{counts[i]}</span>
          </span>
        ))}
      </div>

      <p className="bb-note">{note}</p>
      <p className="bb-msg" aria-live="polite">
        {message}
      </p>

      <div ref={handRef} className="bb-hand" aria-label="あなたの手札">
        <Fan
          cards={myHand}
          width={handW}
          render={(c) =>
            isJoker(c) ? (
              <span
                className={`bb-joker${canArrange ? ' movable' : ''}`}
                onPointerDown={onJokerPointerDown}
                onPointerUp={onJokerPointerUp}
                onPointerCancel={() => {
                  dragging.current = false;
                }}
              >
                <JokerView />
              </span>
            ) : (
              <Face c={c} />
            )
          }
        />
      </div>

      <div className="bb-actions">
        {finished ? (
          <button type="button" className="btn btn-primary bb-again" onClick={again}>
            もう 1 局
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn"
              disabled={!canArrange || jokerAt <= 0}
              onClick={() => setMyHand((h) => moveJoker(h, jokerAt - 1), 'joker-move')}
            >
              ジョーカーを左へ
            </button>
            <button
              type="button"
              className="btn"
              disabled={!canArrange || jokerAt >= myHand.length - 1}
              onClick={() => setMyHand((h) => moveJoker(h, jokerAt + 1), 'joker-move')}
            >
              右へ
            </button>
            <button
              type="button"
              className="btn"
              disabled={!canArrange}
              onClick={() => setMyHand((h) => shuffleJoker(h, Math.random), 'shuffle')}
            >
              シャッフル
            </button>
          </>
        )}
      </div>

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p className="bb-tip">
          順番は あなた → 下家 → … → 上家 です。あなたは左端の「引く相手」から引き、右端の下家があなたから引きます。
          上の段は引く相手の手札（裏向き）。1 回押すと持ち上がり（CPU の顔が変わることがあります）、もう 1 回押すと引きます。
          真ん中の A〜K は捨て札の一覧で、数字ごとに何枚捨てられたかを出しています。
          ジョーカーを持っているときは、ボタンかドラッグで置き場所を変えられます。
        </p>
      </details>
    </div>
  );
}
