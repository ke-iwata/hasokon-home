'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  canDeclare,
  cardName,
  collectTrick,
  cpuStep,
  DEFAULT_HAND_SIZE,
  drawCard,
  HAND_SIZES,
  LEVELS,
  legalCards,
  MAX_PLAYERS,
  MIN_PLAYERS,
  mustDraw,
  mustPass,
  newGame,
  nextLeader,
  passTurn,
  PENALTY,
  playCard,
  trickWinner,
  type GameState,
  type HandSize,
  type Level,
  type Options,
  type PCard,
} from '@/lib/page-one';
import { SUIT_SYMBOL, isRed, type Suit } from '@/lib/cards';
import { CardView, EmptySlot, JokerView } from '@/app/_cards/CardView';
import { BestBadge, RecordStrip, useRecords } from '@/app/_records/Records';
import { trackToolUse } from '@/lib/analytics';
import type { Improved } from '@/lib/records';
import {
  CpuSpeedSeg,
  delayFor,
  readCpuSpeed,
  writeCpuSpeed,
  type CpuSpeed,
} from '@/app/_cpu/CpuSpeed';

/**
 * ページワンの画面。ロジックは `lib/page-one.ts`（純関数）にあり、ここは入力と描画だけ。
 * 仕様: docs/features/game-page-one.md
 */

/** プレイヤーは常に0番 */
const HUMAN = 0;

/** 人数ごとの席の呼び名（4人のときは大富豪の SEAT_NAMES と同じ） */
const SEAT_NAMES: Record<number, string[]> = {
  2: ['あなた', 'CPU'],
  3: ['あなた', 'CPU 左', 'CPU 右'],
  4: ['あなた', 'CPU 左', 'CPU 正面', 'CPU 右'],
};

const LEVEL_KEY = 'page-one:level';
const PLAYERS_KEY = 'page-one:players';
const HAND_KEY = 'page-one:hand';
const TO_END_KEY = 'page-one:to-end';

/** CPUが1枚出すまでの間（ms、「ふつう」のとき） */
const THINK_MS = 900;
/** CPUが山札から1枚引くごとの間 */
const DRAW_MS = 450;
/** 全員が出してから場を流すまでの間。誰が何を出したかを見せる */
const COLLECT_MS = 1300;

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
    // 覚えられなくても、その局は普通に遊べる
  }
}

function Card({
  card,
  selected = false,
  dim = false,
  onClick,
}: {
  card: PCard;
  selected?: boolean;
  dim?: boolean;
  onClick?: () => void;
}) {
  return (
    <span className={`df-slot${dim ? ' dim' : ''}`}>
      {card.joker ? (
        <JokerView selected={selected} onClick={onClick} />
      ) : (
        <CardView card={{ ...card, faceUp: true }} selected={selected} onClick={onClick} />
      )}
    </span>
  );
}

function SuitMark({ suit }: { suit: Suit | null }) {
  if (!suit) return <span className="po-suit po-suit-any">なんでも</span>;
  return (
    <span className={`po-suit${isRed(suit) ? ' red' : ''}`} aria-label={`いまのマーク ${SUIT_SYMBOL[suit]}`}>
      {SUIT_SYMBOL[suit]}
    </span>
  );
}

export default function Game() {
  const [level, setLevel] = useState<Level>('normal');
  const [options, setOptions] = useState<Options>({ players: 4, handSize: DEFAULT_HAND_SIZE, playToEnd: false });
  const [speed, setSpeed] = useState<CpuSpeed>('normal');
  const [game, setGame] = useState<GameState | null>(null);
  const [declared, setDeclared] = useState(false);
  const [improved, setImproved] = useState<Improved | null>(null);
  const [ready, setReady] = useState(false);
  const records = useRecords('page-one');
  const variant = `${options.players}p`;
  const entry = records.entry(variant);
  // 1局につき1回だけ数える
  const started = useRef(false);
  const recorded = useRef(false);
  const [inPlay, setInPlay] = useState(false);

  const start = useCallback((opts: Options, leader: number) => {
    started.current = false;
    recorded.current = false;
    setInPlay(false);
    setDeclared(false);
    setImproved(null);
    setGame(newGame(opts, leader));
    trackToolUse('page-one', 'new');
  }, []);

  useEffect(() => {
    const lv = readSetting(LEVEL_KEY);
    const pl = Number(readSetting(PLAYERS_KEY));
    const hs = Number(readSetting(HAND_KEY));
    const nextLevel: Level = lv === 'easy' || lv === 'strong' ? lv : 'normal';
    const opts: Options = {
      players: pl >= MIN_PLAYERS && pl <= MAX_PLAYERS ? pl : 4,
      handSize: (HAND_SIZES as readonly number[]).includes(hs) ? (hs as HandSize) : DEFAULT_HAND_SIZE,
      playToEnd: readSetting(TO_END_KEY) === '1',
    };
    setLevel(nextLevel);
    setOptions(opts);
    setSpeed(readCpuSpeed('page-one'));
    // 1局目は遊ぶ人が親（仕様書の「当サイトの決まり」）
    setGame(newGame(opts, HUMAN));
    setReady(true);
  }, []);

  /** あなたが最初に動いた（出す・引く・パス）ところで1プレイと数える */
  const markStarted = useCallback(() => {
    if (started.current) return;
    started.current = true;
    setInPlay(true);
    records.start(variant);
    trackToolUse('page-one', 'first-move');
  }, [records, variant]);

  const phase = game?.phase ?? null;
  const turn = game?.turn ?? -1;

  // CPUの手番と、全員が出した巡を流す間
  useEffect(() => {
    if (!ready || !game) return;
    if (game.phase === 'collect') {
      const timer = window.setTimeout(() => {
        setGame((g) => (g && g.phase === 'collect' ? collectTrick(g) : g));
      }, delayFor(COLLECT_MS, speed));
      return () => window.clearTimeout(timer);
    }
    if (game.phase !== 'playing' || game.turn === HUMAN) return;
    const ms = mustDraw(game, game.turn) ? DRAW_MS : THINK_MS;
    const timer = window.setTimeout(() => {
      setGame((g) => (g && g.phase === 'playing' && g.turn !== HUMAN ? cpuStep(g, level) : g));
    }, delayFor(ms, speed));
    return () => window.clearTimeout(timer);
  }, [ready, game, speed, level]);

  // 終局したら記録する
  useEffect(() => {
    if (!game || game.phase !== 'over' || recorded.current) return;
    recorded.current = true;
    setInPlay(false);
    if (!started.current) return; // 一度も動かずに終わった局は数えない
    const win = game.finished[0] === HUMAN;
    trackToolUse('page-one', win ? 'win' : 'lose');
    const result = records.finish(
      win ? { outcome: 'win', moves: game.turns[HUMAN] } : { outcome: 'loss' },
      `${game.options.players}p`,
    );
    setImproved(result.improved);
  }, [game, records]);

  const playableIds = useMemo(() => {
    if (!game || phase !== 'playing' || turn !== HUMAN) return new Set<number>();
    return new Set(legalCards(game, HUMAN).map((c) => c.id));
  }, [game, phase, turn]);

  if (!game) {
    return (
      <div className="card cardgame">
        <p className="df-msg">配っています…</p>
      </div>
    );
  }

  const names = SEAT_NAMES[game.options.players];
  const humanTurn = game.phase === 'playing' && game.turn === HUMAN;
  const needDraw = humanTurn && mustDraw(game, HUMAN);
  const needPass = humanTurn && mustPass(game, HUMAN);
  const showDeclare = humanTurn && canDeclare(game, HUMAN);
  const hand = game.hands[HUMAN];
  const over = game.phase === 'over';
  const settingsLocked = inPlay && !over;
  const best = game.trick.length > 0 ? trickWinner(game.trick) : -1;
  const cpuSeats = names.map((_, i) => i).filter((i) => i !== HUMAN);

  const onCard = (card: PCard) => {
    if (!humanTurn || !playableIds.has(card.id)) return;
    markStarted();
    const wasDeclare = canDeclare(game, HUMAN);
    const next = playCard(game, HUMAN, card, declared);
    if (wasDeclare && !declared) trackToolUse('page-one', 'pageone-forgot');
    setDeclared(false);
    setGame(next);
  };

  const onDraw = () => {
    if (!needDraw) return;
    markStarted();
    setGame(drawCard(game, HUMAN));
  };

  const onPass = () => {
    if (!needPass) return;
    markStarted();
    setGame(passTurn(game, HUMAN));
  };

  const changeLevel = (next: Level) => {
    setLevel(next);
    writeSetting(LEVEL_KEY, next);
    start(options, HUMAN);
  };

  const changeOptions = (patch: Partial<Options>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    writeSetting(PLAYERS_KEY, String(next.players));
    writeSetting(HAND_KEY, String(next.handSize));
    writeSetting(TO_END_KEY, next.playToEnd ? '1' : '0');
    start(next, HUMAN);
  };

  const message = (() => {
    const last = game.last;
    if (over) {
      const place = game.finished.indexOf(HUMAN);
      if (place === 0) return 'あなたの上がり！ 1位です';
      return `${names[game.finished[0]]}が上がりました。あなたは${place + 1}位です`;
    }
    if (last?.kind === 'forgot') {
      return last.player === HUMAN
        ? `ページワンを言い忘れました：${last.drawn}枚引きます`
        : `${names[last.player]}がページワンを言い忘れました：${last.drawn}枚引きます`;
    }
    if (game.phase === 'collect') {
      const w = trickWinner(game.trick);
      const card = game.trick.find((p) => p.player === w)!.card;
      return `${names[w]}の${cardName(card)}が一番強い。場を流します`;
    }
    if (humanTurn) {
      if (needPass) return '出せる札も山札もありません。「パス」を押してください';
      if (needDraw) {
        return last?.kind === 'draw' && last.player === HUMAN
          ? 'まだ出せる札がありません。もう1枚引きます'
          : '出せる札がありません。「山札から引く」を押してください';
      }
      if (showDeclare && !declared) return '残り2枚です。「ページワン！」を押してから出しましょう';
      if (showDeclare && declared) return 'ページワン！ 持ち上がった札から1枚出します';
      if (game.trick.length === 0) return 'あなたが親です。好きな札を1枚出します';
      if (game.leadSuit === null) return '親がジョーカーで始めました。何でも出せます';
      return `場のマークは${SUIT_SYMBOL[game.leadSuit]}。持ち上がった札から1枚`;
    }
    if (last?.kind === 'draw' && last.player === game.turn) return `${names[game.turn]}が山札から引いています`;
    return `${names[game.turn]}の番です`;
  })();

  const seatState = (seat: number) => {
    const place = game.finished.indexOf(seat);
    if (place >= 0) return `${place + 1}位で上がり`;
    if (game.passed.includes(seat)) return 'パス';
    if (game.leader === seat) return 'この巡の親';
    return '';
  };

  // 8枚までは1行、それより多ければ2行に折り返す。列が狭くなると札が重なる（最後の列だけは札1枚の幅）
  const cols = hand.length <= 8 ? Math.max(1, hand.length) : Math.ceil(hand.length / 2);
  const handColumns =
    cols > 1 ? `repeat(${cols - 1}, minmax(0, var(--po-slot))) var(--po-slot)` : 'var(--po-slot)';

  return (
    <div className="card cardgame df-game po-game">
      <div className="btn-row">
        <div className="seg" role="group" aria-label="人数">
          {[2, 3, 4].map((n) => (
            <button
              key={n}
              type="button"
              className={n === options.players ? 'active' : ''}
              aria-pressed={n === options.players}
              disabled={settingsLocked}
              onClick={() => changeOptions({ players: n })}
            >
              {n}人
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
        <CpuSpeedSeg
          value={speed}
          onChange={(next) => {
            setSpeed(next);
            writeCpuSpeed('page-one', next);
          }}
        />
      </div>

      <details className="df-rules po-rules">
        <summary>ルールの設定（配る枚数・順位）</summary>
        <ul>
          <li>
            <span className="df-rule-name">配る枚数</span>{' '}
            <span className="seg" role="group" aria-label="配る枚数">
              {HAND_SIZES.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={n === options.handSize ? 'active' : ''}
                  aria-pressed={n === options.handSize}
                  disabled={settingsLocked}
                  onClick={() => changeOptions({ handSize: n })}
                >
                  {n}枚
                </button>
              ))}
            </span>
          </li>
          <li>
            <label>
              <input
                type="checkbox"
                checked={options.playToEnd}
                disabled={settingsLocked}
                onChange={(e) => changeOptions({ playToEnd: e.target.checked })}
              />
              <span className="df-rule-name">順位を最後まで決める</span>
              <span className="df-rule-note">切ると1位が決まったところで終わり</span>
            </label>
          </li>
        </ul>
      </details>

      <RecordStrip
        items={[
          {
            label: `${options.players}人戦`,
            value: `${entry.wins ?? 0}勝 / ${(entry.wins ?? 0) + (entry.losses ?? 0)}戦`,
          },
          { label: '最少手番での上がり', value: entry.bestMoves ? `${entry.bestMoves}手番` : '—' },
        ]}
      />

      <div className="df-seats po-seats" style={{ gridTemplateColumns: `repeat(${cpuSeats.length}, 1fr)` }}>
        {cpuSeats.map((i) => (
          <div key={i} className={`df-seat${game.turn === i && game.phase === 'playing' ? ' active' : ''}`}>
            <span className="df-seat-name">{names[i]}</span>
            <span className="df-seat-count">
              {game.hands[i].length}枚
              {game.hands[i].length === 1 && <span className="po-one">ページワン</span>}
            </span>
            <span className="df-seat-state po-seat-state">{seatState(i)}</span>
            <span className="df-seat-cards" aria-hidden>
              {game.hands[i].map((c) => (
                <span key={c.id} className="df-back" />
              ))}
            </span>
          </div>
        ))}
      </div>

      <div className="po-table">
        <div className="po-info">
          <span className="po-info-label">いまのマーク</span>
          {game.trick.length === 0 ? <span className="po-suit po-suit-any">親が決める</span> : <SuitMark suit={game.leadSuit} />}
          <span className="po-stock">山札 {game.stock.length}枚／流した札 {game.discard.length}枚</span>
        </div>
        <div className="ht-trick po-trick" style={{ gridTemplateColumns: `repeat(${names.length}, 1fr)` }} aria-label="場">
          {names.map((name, seat) => {
            const play = game.trick.find((p) => p.player === seat);
            const lead = game.trick[0]?.player === seat;
            return (
              <div key={seat} className={`ht-trick-seat${best === seat ? ' po-best' : ''}`}>
                <span className="ht-trick-name">
                  {name}
                  {lead ? '（親）' : ''}
                </span>
                <span className="df-slot">
                  {play ? (
                    play.card.joker ? (
                      <JokerView />
                    ) : (
                      <CardView card={{ ...play.card, faceUp: true }} />
                    )
                  ) : (
                    <EmptySlot />
                  )}
                </span>
                <span className="po-best-mark">{best === seat ? '★一番強い' : game.passed.includes(seat) ? 'パス' : ''}</span>
              </div>
            );
          })}
        </div>
      </div>

      <p className="df-msg" aria-live="polite">
        {message}
      </p>

      <div className="po-call">
        <span className={`po-me${humanTurn ? ' po-me-turn' : ''}`}>
          あなた {hand.length}枚
          {game.leader === HUMAN && !over ? '（親）' : ''}
        </span>
        {showDeclare ? (
          <button
            type="button"
            className={`btn po-declare${declared ? ' on' : ''}`}
            aria-pressed={declared}
            onClick={() => setDeclared(true)}
          >
            {declared ? 'ページワン！（宣言済み）' : 'ページワン！'}
          </button>
        ) : (
          <span className="po-declare-note">残り2枚で宣言（忘れると{PENALTY}枚）</span>
        )}
      </div>

      <div
        className={`df-hand po-hand${over ? ' po-hand-result' : ''}`}
        style={over ? undefined : { gridTemplateColumns: handColumns }}
        aria-label={over ? '結果' : 'あなたの手札'}
      >
        {over ? (
          <div className="df-result ht-result">
            <h3>
              結果
              <BestBadge improved={improved} />
            </h3>
            <ol>
              {game.finished.map((p, place) => (
                <li key={p} className={p === HUMAN ? 'me' : ''}>
                  <span className="df-result-rank">{place + 1}位</span>
                  <span className="df-result-name">{names[p]}</span>
                  <span className="df-result-score">残り{game.hands[p].length}枚</span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          hand.map((c) => (
            <Card
              key={c.id}
              card={c}
              selected={humanTurn && playableIds.has(c.id)}
              dim={humanTurn && !playableIds.has(c.id)}
              onClick={() => onCard(c)}
            />
          ))
        )}
      </div>

      <div className="btn-row po-actions">
        {over ? (
          <button type="button" className="btn btn-primary po-draw" onClick={() => start(options, nextLeader(game))}>
            もう一度あそぶ
          </button>
        ) : needPass ? (
          <button type="button" className="btn btn-primary po-draw" onClick={onPass}>
            パス
          </button>
        ) : (
          <button type="button" className="btn btn-primary po-draw" onClick={onDraw} disabled={!needDraw}>
            山札から引く
          </button>
        )}
      </div>

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p className="df-note">
          札は あなた → {cpuSeats.map((i) => names[i]).join(' → ')} の順に出します。
          <strong>持ち上がっている札だけが、いま出せる札です。</strong>
          出せる札が無いときは「山札から引く」が光ります。残り2枚になったら、出す前に「ページワン！」を押します。
        </p>
      </details>
    </div>
  );
}
