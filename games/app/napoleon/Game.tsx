'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BID_SUITS,
  bidBeats,
  bidName,
  callAdjutant,
  callSuggestions,
  cardName,
  collectTrick,
  currentWinner,
  DEFAULT_RULES,
  discardCards,
  handSummary,
  isPointCard,
  KITTY_SIZE,
  legalCards,
  MAX_BID,
  MIN_BID,
  minBidFor,
  newMatch,
  nextRound,
  placeBid,
  playCard,
  PLAYER_COUNT,
  pointCounts,
  ranking,
  redeal,
  ROUNDS,
  sameCard,
  strengthLadder,
  SUIT_MARK,
  trickWinner,
  trumpOf,
  winningNow,
  type Bid,
  type GameState,
  type Rules,
} from '@/lib/napoleon';
import { chooseBid, chooseCall, chooseCard, chooseDiscards, LEVELS, type Level } from '@/lib/napoleon-cpu';
import { makeDeck, type Card as CardModel, type Rank, type Suit } from '@/lib/cards';
import { CardFace, CardView, EmptySlot } from '@/app/_cards/CardView';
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
 * ナポレオンの画面。ロジックは `lib/napoleon.ts`・CPU は `lib/napoleon-cpu.ts`（純関数）にあり、
 * ここは入力と描画だけ。
 * 仕様: docs/features/game-napoleon.md
 */

const SLUG = 'napoleon';
/** プレイヤーは常に0番。CPU は席順に1〜4 */
const HUMAN = 0;
const SEAT_NAMES = ['あなた', 'CPU 1', 'CPU 2', 'CPU 3', 'CPU 4'];
const CPU_SEATS = [1, 2, 3, 4];

const LEVEL_KEY = 'napoleon:level';
const RULES_KEY = 'napoleon:rules';
const AID_KEY = 'napoleon:aid';

/** CPU が 1 枚出す・宣言するまでの間（ms、「ふつう」のとき） */
const THINK_MS = 900;
/** 5 枚そろってから取るまでの間。誰が何を出したかを見せる */
const COLLECT_MS = 1400;
/** 配り直しを見せる間 */
const REDEAL_MS = 1200;

/** 副官の指定の「ほかの札」に並べる 52 枚（♠A〜♣K） */
const ALL_CARDS = makeDeck();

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
    // 覚えられなくても、その試合は普通に遊べる
  }
}

function isRedSuit(suit: Suit): boolean {
  return suit === 'heart' || suit === 'diamond';
}

function SuitText({ suit }: { suit: Suit }) {
  return <span className={isRedSuit(suit) ? 'np-red' : ''}>{SUIT_MARK[suit]}</span>;
}

function faceOf(c: { suit: Suit; rank: Rank }): CardModel {
  return { suit: c.suit, rank: c.rank, faceUp: true, id: -1 };
}

export default function Game() {
  const [level, setLevel] = useState<Level>('normal');
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);
  const [aid, setAid] = useState(true);
  const [speed, setSpeed] = useState<CpuSpeed>('normal');
  const [game, setGame] = useState<GameState | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [bidCount, setBidCount] = useState(MIN_BID);
  const [bidSuit, setBidSuit] = useState<Suit>('spade');
  const [callPick, setCallPick] = useState('');
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [improved, setImproved] = useState<Improved | null>(null);
  const [ready, setReady] = useState(false);
  const [inPlay, setInPlay] = useState(false);
  const records = useRecords(SLUG);
  const entry = records.entry(level);
  const recorded = useRef(false);
  /** この試合でナポレオンとして勝った最高の宣言・勝った回数 */
  const napWins = useRef({ best: 0, count: 0 });
  /** 1 回戦につき 1 回だけ数える（begin-round / adjutant-revealed） */
  const counted = useRef({ begin: -1, reveal: -1, scored: -1 });
  /** 席〜手札を画面に入れるスクロールを、回戦ごとに 1 回だけ */
  const seatsRef = useRef<HTMLDivElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const broughtIn = useRef(-1);
  /** 一度でも操作したか（読み込んだだけで画面を動かさない） */
  const started = useRef(false);

  const start = useCallback((nextRules: Rules) => {
    started.current = true;
    broughtIn.current = -1;
    recorded.current = false;
    napWins.current = { best: 0, count: 0 };
    counted.current = { begin: -1, reveal: -1, scored: -1 };
    setInPlay(false);
    setSelected([]);
    setImproved(null);
    setCallPick('');
    setGame(newMatch(nextRules));
  }, []);

  useEffect(() => {
    const savedLevel = readSetting(LEVEL_KEY);
    const lv: Level = savedLevel === 'weak' || savedLevel === 'strong' ? savedLevel : 'normal';
    const savedRules = readSetting(RULES_KEY);
    const r: Rules = {
      yoromeki: !(savedRules ?? '').includes('y0'),
      same2: !(savedRules ?? '').includes('s0'),
    };
    setLevel(lv);
    setRules(r);
    setAid(readSetting(AID_KEY) !== '0');
    setSpeed(readCpuSpeed(SLUG));
    setGame(newMatch(r));
    setReady(true);
  }, []);

  const phase = game?.phase ?? null;
  const trickFull = !!game && game.trick.length === PLAYER_COUNT;

  // CPU の手番（宣言・副官の指定・捨て札・出す）と、5 枚そろったトリックを取る間
  useEffect(() => {
    if (!ready || !game) return;
    const later = (ms: number, fn: (g: GameState) => GameState) => {
      const timer = window.setTimeout(() => setGame((g) => (g === game ? fn(g) : g)), delayFor(ms, speed));
      return () => window.clearTimeout(timer);
    };
    if (game.phase === 'redeal') return later(REDEAL_MS, (g) => redeal(g));
    if (game.phase === 'playing' && trickFull) return later(COLLECT_MS, collectTrick);
    if (game.turn === HUMAN || game.turn < 0) return;
    if (game.phase === 'bidding') {
      return later(THINK_MS, (g) => placeBid(g, g.turn, chooseBid(g, g.turn, level)));
    }
    if (game.phase === 'calling') return later(THINK_MS, (g) => callAdjutant(g, chooseCall(g, level)));
    if (game.phase === 'discard') return later(THINK_MS, (g) => discardCards(g, chooseDiscards(g)));
    if (game.phase === 'playing') {
      return later(THINK_MS, (g) => playCard(g, g.turn, chooseCard(g, g.turn, level)));
    }
  }, [ready, game, trickFull, speed, level]);

  // 計測：1 トリック目に入った・副官が判明した・回戦が終わった
  useEffect(() => {
    if (!game) return;
    if (game.phase === 'playing' && counted.current.begin !== game.roundIndex) {
      counted.current.begin = game.roundIndex;
      trackToolUse(SLUG, 'begin-round');
      if (!inPlay) {
        setInPlay(true);
        records.start(level);
      }
    }
    if (game.revealed && counted.current.reveal !== game.roundIndex) {
      counted.current.reveal = game.roundIndex;
      trackToolUse(SLUG, 'adjutant-revealed');
    }
    const res = game.lastResult;
    if ((game.phase === 'roundEnd' || game.phase === 'matchEnd') && res && counted.current.scored !== game.roundIndex) {
      counted.current.scored = game.roundIndex;
      if (res.napoleon === HUMAN && res.won) {
        napWins.current = {
          best: Math.max(napWins.current.best, res.bid.count),
          count: napWins.current.count + 1,
        };
      }
    }
  }, [game, inPlay, records, level]);

  // あなたが最初に操作する瞬間（宣言の番か 1 トリック目）に、手札が画面の外なら席〜手札を画面に入れる。
  // 収まっているときは動かさない（docs/features/desktop-one-screen-card-games.md の 1.）
  useEffect(() => {
    if (!game || broughtIn.current === game.roundIndex) return;
    const myMove = (game.phase === 'bidding' && game.turn === HUMAN) || game.phase === 'playing';
    if (!myMove || !started.current) return;
    broughtIn.current = game.roundIndex;
    const hand = handRef.current?.getBoundingClientRect();
    const seats = seatsRef.current?.getBoundingClientRect();
    if (!hand || !seats || hand.bottom <= window.innerHeight) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: seats.top + window.scrollY - 8, behavior: reduce ? 'auto' : 'smooth' });
  }, [game]);

  // 試合が終わったら記録する
  useEffect(() => {
    if (!game || game.phase !== 'matchEnd' || recorded.current) return;
    recorded.current = true;
    setInPlay(false);
    const first = ranking(game.totals)[HUMAN] === 0;
    trackToolUse(SLUG, first ? 'win' : 'lose');
    const { best, count } = napWins.current;
    const result = records.finish(
      best > 0 ? { outcome: first ? 'win' : 'loss', score: best } : { outcome: first ? 'win' : 'loss' },
      level,
    );
    if (count > 0) records.update(level, (e) => ({ ...e, specials: (e.specials ?? 0) + count }));
    setImproved(result.improved);
  }, [game, records, level]);

  const playableIds = useMemo(() => {
    if (!game || phase !== 'playing') return new Set<number>();
    return new Set(legalCards(game, HUMAN).map((c) => c.id));
  }, [game, phase]);

  const winningIds = useMemo(() => {
    if (!game || phase !== 'playing' || !aid) return new Set<number>();
    return new Set(winningNow(game, HUMAN).map((c) => c.id));
  }, [game, phase, aid]);

  if (!game) {
    return (
      <div className="card cardgame">
        <p className="df-msg">配っています…</p>
      </div>
    );
  }

  const trump = trumpOf(game);
  const hand = game.hands[HUMAN];
  const humanTurn = game.turn === HUMAN;
  const roundOver = game.phase === 'roundEnd' || game.phase === 'matchEnd';
  const settingsLocked = inPlay && !roundOver;
  const places = ranking(game.totals);
  const pts = pointCounts(game.taken);
  const iAmNapoleon = game.napoleon === HUMAN;
  const iAmAdjutant = game.adjutant === HUMAN;
  const discarding = game.phase === 'discard' && iAmNapoleon;
  const prevBid = game.high?.bid ?? null;
  // 宣言の枚数は、選んだマークで宣言できる最小の枚数より下げない
  const lowestBid = minBidFor(bidSuit, prevBid);
  const shownCount = lowestBid === null ? bidCount : Math.max(bidCount, lowestBid);
  const canBid = bidBeats({ count: shownCount, suit: bidSuit }, prevBid);
  const napName = game.napoleon >= 0 ? SEAT_NAMES[game.napoleon] : '';
  const calledName = game.called ? cardName(game.called) : '';

  /** 副官を画面に出してよいか（判明した後・局の終わり。自分が副官なら自分には分かる） */
  const adjutantShown = (seat: number) =>
    game.adjutant === seat && (game.revealed || roundOver || seat === HUMAN);

  const onCard = (card: CardModel) => {
    started.current = true;
    if (discarding) {
      setSelected((prev) =>
        prev.includes(card.id)
          ? prev.filter((x) => x !== card.id)
          : prev.length < KITTY_SIZE
            ? [...prev, card.id]
            : prev,
      );
      return;
    }
    if (game.phase === 'playing' && humanTurn && playableIds.has(card.id)) {
      setGame(playCard(game, HUMAN, card));
    }
  };

  const submitBid = (bid: Bid | null) => {
    started.current = true;
    if (game.phase !== 'bidding' || !humanTurn) return;
    if (bid) trackToolUse(SLUG, 'bid');
    setGame(placeBid(game, HUMAN, bid));
  };

  const submitCall = (c: { suit: Suit; rank: Rank }) => {
    started.current = true;
    if (game.phase !== 'calling' || !iAmNapoleon) return;
    setCallPick('');
    setGame(callAdjutant(game, c));
  };

  const submitDiscard = () => {
    started.current = true;
    if (!discarding || selected.length !== KITTY_SIZE) return;
    const drop = hand.filter((c) => selected.includes(c.id));
    setSelected([]);
    setGame(discardCards(game, drop));
  };

  const changeLevel = (next: Level) => {
    setLevel(next);
    writeSetting(LEVEL_KEY, next);
    start(rules);
  };

  const changeRule = (key: keyof Rules, value: boolean) => {
    const next = { ...rules, [key]: value };
    setRules(next);
    writeSetting(RULES_KEY, `${next.yoromeki ? 'y1' : 'y0'}${next.same2 ? 's1' : 's0'}`);
    if (!value) trackToolUse(SLUG, key === 'yoromeki' ? 'rule-yoromeki-off' : 'rule-same2-off');
    start(next);
  };

  const changeAid = (next: boolean) => {
    setAid(next);
    writeSetting(AID_KEY, next ? '1' : '0');
  };

  /** 札の並びの上の 1 行：宣言・切り札・副官の札（決まる前も枠は置く） */
  const infoLine = (() => {
    if (game.phase === 'bidding' || game.phase === 'redeal') {
      return prevBid ? `いまの宣言：${SEAT_NAMES[game.high!.player]} ${bidName(prevBid)}` : `第${game.roundIndex + 1}回戦の宣言`;
    }
    if (!game.high) return '';
    const base = `ナポレオン ${napName}（${bidName(game.high.bid)}）`;
    return game.called ? `${base}・副官の札 ${calledName}` : base;
  })();

  const revealText = (() => {
    if (!game.called || !game.revealed) return '';
    if (game.adjutant === null) return `${calledName}はナポレオンの札でした。単独です`;
    return `${calledName}が出ました。副官は${SEAT_NAMES[game.adjutant]}`;
  })();

  const message = (() => {
    if (game.phase === 'matchEnd') {
      const place = places[HUMAN];
      return `${ROUNDS}回戦が終わりました。あなたは${place + 1}位${place === 0 ? '（勝ち）' : ''}です`;
    }
    if (game.phase === 'roundEnd' && game.lastResult) {
      const r = game.lastResult;
      const who = r.adjutant === null ? `${SEAT_NAMES[r.napoleon]}（単独）` : `${SEAT_NAMES[r.napoleon]}と副官${SEAT_NAMES[r.adjutant]}`;
      return `${who}は得点札${r.napoleonPoints}枚（宣言${r.bid.count}枚）で${r.won ? 'ナポレオン軍の勝ち' : '連合軍の勝ち'}`;
    }
    if (game.phase === 'redeal') return '5人ともパスしました。配り直します';
    if (game.phase === 'bidding') {
      return humanTurn
        ? '何枚取るかと切り札を宣言するか、パスします'
        : `${SEAT_NAMES[game.turn]}が宣言を考えています`;
    }
    if (game.phase === 'calling') {
      return iAmNapoleon
        ? 'あなたがナポレオンです。副官にする札を1枚指定します（伏せ札はこの後）'
        : `${napName}がナポレオン。副官の札を選んでいます`;
    }
    if (game.phase === 'discard') {
      return iAmNapoleon
        ? `伏せ札 ${game.received.map(cardName).join('・')} が入りました。捨てる${KITTY_SIZE}枚を選びます（あと${KITTY_SIZE - selected.length}枚）`
        : `${napName}が伏せ札を受け取り、2枚捨てています`;
    }
    if (trickFull) {
      const w = trickWinner(game.trick, trump!, game.rules, game.tricksPlayed === 0);
      const card = game.trick.find((p) => p.player === w)!.card;
      return `${SEAT_NAMES[w]}が${cardName(card)}で取ります`;
    }
    // 指定カードが出たトリックのあいだは、副官の判明を実況に出す
    if (revealText && game.trick.some((p) => sameCard(p.card, game.called!))) return revealText;
    if (humanTurn) {
      if (game.trick.length === 0) return 'あなたが出す番です。好きな札を1枚';
      return aid
        ? 'あなたの番です。持ち上がった札から1枚（「勝」はいま出すと勝つ札）'
        : 'あなたの番です。台札のマークがあれば、そのマークから1枚';
    }
    return `${SEAT_NAMES[game.turn]}の番です`;
  })();

  /** トリックの記録の 1 行 */
  const historyLine = (i: number) => {
    const h = game.history[game.history.length - 1 - i];
    if (!h) return '';
    const card = h.plays.find((p) => p.player === h.winner)!.card;
    const tag = trump && card.suit === trump ? '（切り札）' : '';
    const n = h.plays.filter((p) => isPointCard(p.card)).length;
    return `${game.history.length - i}：${SEAT_NAMES[h.winner]}が${cardName(card)}${tag}で取りました（得点札${n}枚）`;
  };

  const seatBadge = (seat: number) => {
    if (seat === game.napoleon) return <span className="np-badge np-badge-nap">ナポレオン</span>;
    if (adjutantShown(seat)) return <span className="np-badge np-badge-adj">副官</span>;
    return null;
  };

  const seatState = (seat: number) => {
    if (game.phase === 'bidding' || game.phase === 'redeal') {
      const b = game.bids[seat];
      return b === null ? '' : b === 'pass' ? 'パス' : bidName(b);
    }
    return `得点札 ${pts[seat]}`;
  };

  const leading = game.phase === 'playing' ? currentWinner(game) : -1;
  const ladder = strengthLadder(trump);
  const summary = handSummary(hand);

  /** 手札の上の操作の枠。局面ごとに中身を替え、高さは同じ */
  const panel = (() => {
    if (game.phase === 'bidding' && humanTurn) {
      return (
        <div className="np-panel np-bid">
          <div className="np-rows">
            <div className="np-bid-row">
              <div className="np-stepper" role="group" aria-label="宣言の枚数">
                <button
                  type="button"
                  className="btn"
                  aria-label="1枚減らす"
                  disabled={shownCount <= (lowestBid ?? MAX_BID)}
                  onClick={() => setBidCount(Math.max(MIN_BID, shownCount - 1))}
                >
                  −
                </button>
                <span className="np-count">{shownCount}枚</span>
                <button
                  type="button"
                  className="btn"
                  aria-label="1枚増やす"
                  disabled={shownCount >= MAX_BID}
                  onClick={() => setBidCount(Math.min(MAX_BID, shownCount + 1))}
                >
                  ＋
                </button>
              </div>
              <div className="seg np-suits" role="group" aria-label="切り札のマーク">
                {BID_SUITS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={s === bidSuit ? 'active' : ''}
                    aria-pressed={s === bidSuit}
                    onClick={() => setBidSuit(s)}
                  >
                    <SuitText suit={s} />
                  </button>
                ))}
              </div>
          </div>
          <div className="np-bid-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canBid}
              onClick={() => submitBid({ count: shownCount, suit: bidSuit })}
            >
              {shownCount}枚・{SUIT_MARK[bidSuit]}で宣言
            </button>
            <button type="button" className="btn" onClick={() => submitBid(null)}>
              パス
            </button>
          </div>
          </div>
          <p className="np-aid-line">
            {aid
              ? `手札の得点札 ${summary.points}枚／${BID_SUITS.map((s) => `${SUIT_MARK[s]}${summary.bySuit[s]}`).join(' ')}`
              : ''}
          </p>
        </div>
      );
    }
    if (game.phase === 'calling' && iAmNapoleon && trump) {
      const sugg = callSuggestions(hand, trump);
      return (
        <div className="np-panel np-call">
          <div className="np-rows">
            <div className="np-call-row">
              {sugg.map((c) => (
                <button key={`${c.suit}${c.rank}`} type="button" className="btn np-call-btn" onClick={() => submitCall(c)}>
                  {cardName(c)}
                </button>
              ))}
          </div>
          <div className="np-call-row">
            <label className="np-call-label">
              ほかの札
              <select value={callPick} onChange={(e) => setCallPick(e.target.value)}>
                <option value="">選ぶ</option>
                {ALL_CARDS.map((c) => (
                  <option key={c.id} value={`${c.suit}:${c.rank}`}>
                    {cardName(c)}
                    {hand.some((h) => sameCard(h, c)) ? '（自分の札・単独）' : ''}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!callPick}
              onClick={() => {
                const [s, r] = callPick.split(':');
                submitCall({ suit: s as Suit, rank: Number(r) as Rank });
              }}
            >
              指定する
            </button>
          </div>
          </div>
          <p className="np-aid-line">切り札 {trump ? SUIT_MARK[trump] : ''}。自分の手札の札を指定すると単独で戦います</p>
        </div>
      );
    }
    if (discarding) {
      return (
        <div className="np-panel np-discard">
          <button
            type="button"
            className="btn btn-primary"
            disabled={selected.length !== KITTY_SIZE}
            onClick={submitDiscard}
          >
            選んだ{KITTY_SIZE}枚を捨てる
          </button>
          <p className="np-aid-line">捨てた札の得点札は、どちらの軍の取り分にも数えません</p>
        </div>
      );
    }
    if (roundOver) {
      return (
        <div className="np-panel np-next">
          {game.phase === 'matchEnd' ? (
            <button type="button" className="btn btn-primary" onClick={() => start(rules)}>
              もう一度あそぶ
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => setGame(nextRound(game))}>
              第{game.roundIndex + 2}回戦へ
            </button>
          )}
        </div>
      );
    }
    return (
      <div className="np-panel np-me">
        <p className="np-me-line">
          <span className={humanTurn && game.phase === 'playing' ? 'np-me-turn' : ''}>あなた</span>
          {seatBadge(HUMAN)}
          得点札 <strong>{pts[HUMAN]}</strong>／累計 <strong>{game.totals[HUMAN]}</strong>
        </p>
        <p className="np-aid-line">
          {iAmAdjutant && !game.revealed
            ? `あなたが副官です（${calledName}を持っています。まだ誰も知りません）`
            : revealText}
        </p>
      </div>
    );
  })();

  return (
    <div className="card cardgame df-game np-game">
      <div className="btn-row np-settings">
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
            writeCpuSpeed(SLUG, next);
          }}
        />
        <div className="seg" role="group" aria-label="ルール">
          <button
            type="button"
            className={rules.yoromeki ? 'active' : ''}
            aria-pressed={rules.yoromeki}
            disabled={settingsLocked}
            onClick={() => changeRule('yoromeki', !rules.yoromeki)}
          >
            よろめき
          </button>
          <button
            type="button"
            className={rules.same2 ? 'active' : ''}
            aria-pressed={rules.same2}
            disabled={settingsLocked}
            onClick={() => changeRule('same2', !rules.same2)}
          >
            セイム2
          </button>
          <button type="button" className={aid ? 'active' : ''} aria-pressed={aid} onClick={() => changeAid(!aid)}>
            補助
          </button>
        </div>
      </div>

      <RecordStrip
        items={[
          {
            label: `${LEVELS[level].label}・1位`,
            value: `${entry.wins ?? 0}回 / ${(entry.wins ?? 0) + (entry.losses ?? 0)}試合`,
          },
          { label: 'ナポレオンで勝ち', value: `${entry.specials ?? 0}回` },
          { label: '最高宣言の勝ち', value: entry.bestScore ? `${entry.bestScore}枚` : '―' },
        ]}
      />

      <div className="df-seats np-seats" ref={seatsRef}>
        {CPU_SEATS.map((i) => (
          <div key={i} className={`df-seat${game.turn === i && !roundOver ? ' active' : ''}`}>
            <span className="df-seat-name">
              {SEAT_NAMES[i]}
              {seatBadge(i)}
            </span>
            <span className="np-seat-state">{seatState(i)}</span>
            <span className="np-seat-sub">
              {game.hands[i].length}枚／累計 {game.totals[i]}
            </span>
          </div>
        ))}
      </div>

      <p className="np-info">{infoLine}</p>

      <div className="np-table">
        <ol className="np-ladder" aria-label="強さの順">
          {ladder.map((step, i) => (
            <li key={step.label} className={!trump && i > 0 && i < 4 ? 'np-ladder-tbd' : ''}>
              <span className="np-ladder-card">
                {step.card ? <CardFace card={faceOf(step.card)} /> : <span className="np-ladder-led">台</span>}
              </span>
              <span className="np-ladder-label">{step.label}</span>
            </li>
          ))}
        </ol>

        <div className="np-trick" aria-label="場">
          {[0, 1, 2, 3, 4].map((seat) => {
            const card = game.trick.find((p) => p.player === seat)?.card;
            const lead = game.trick[0]?.player === seat;
            return (
              <div key={seat} className={`np-trick-seat${leading === seat ? ' np-leading' : ''}`}>
                <span className="np-trick-name">
                  {SEAT_NAMES[seat]}
                  {lead ? '・台' : ''}
                </span>
                <span className="df-slot">{card ? <CardView card={card} /> : <EmptySlot />}</span>
              </div>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        className={`np-history${showAllHistory ? ' open' : ''}`}
        onClick={() => setShowAllHistory((v) => !v)}
        aria-expanded={showAllHistory}
        aria-label={showAllHistory ? 'トリックの記録（押すと閉じる）' : 'トリックの記録（押すと3件に広がる）'}
      >
        <span className="np-history-lines">
          {[0, 1, 2].map((i) => (
            <span key={i} className="np-history-line">
              {aid ? historyLine(i) : ''}
            </span>
          ))}
        </span>
        <span className="np-history-more" aria-hidden="true">
          {aid && game.history.length > 1 ? (showAllHistory ? '▲ 閉じる' : '▼ 直前3件') : ''}
        </span>
      </button>

      <p className="df-msg np-msg" aria-live="polite">
        {message}
      </p>

      {panel}

      <div
        ref={handRef}
        className={`df-hand np-hand${roundOver ? ' np-hand-result' : ''}`}
        aria-label={roundOver ? '回戦の点' : 'あなたの手札'}
      >
        {roundOver ? (
          <div className="df-result np-result">
            <h3>
              {game.phase === 'matchEnd' ? '最終結果' : `第${game.roundIndex + 1}回戦の点`}
              {game.phase === 'matchEnd' && <BestBadge improved={improved} />}
            </h3>
            <ol>
              {Array.from({ length: PLAYER_COUNT }, (_, i) => i)
                .sort((a, b) => places[a] - places[b] || a - b)
                .map((p) => (
                  <li key={p} className={p === HUMAN ? 'me' : ''}>
                    <span className="df-result-rank">{places[p] + 1}位</span>
                    <span className="df-result-name">
                      {SEAT_NAMES[p]}
                      {game.lastResult?.napoleon === p ? '（ナ）' : game.lastResult?.adjutant === p ? '（副）' : ''}
                    </span>
                    <span className="df-result-score">
                      {game.lastScores[p] > 0 ? '+' : ''}
                      {game.lastScores[p]}／{game.totals[p]}点
                    </span>
                  </li>
                ))}
            </ol>
          </div>
        ) : (
          hand.map((c) => {
            const playable = game.phase === 'playing' && humanTurn && playableIds.has(c.id);
            const dim = game.phase === 'playing' && humanTurn && !playable && aid;
            const win = winningIds.has(c.id);
            return (
              <span key={c.id} className={`df-slot${dim ? ' dim' : ''}${win ? ' np-win' : ''}`}>
                <CardView
                  card={c}
                  selected={discarding ? selected.includes(c.id) : playable && aid}
                  onClick={() => onCard(c)}
                  labelSuffix={win ? '（いま出すと勝つ札）' : ''}
                />
              </span>
            );
          })
        )}
      </div>

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p className="df-note">
          札は あなた → CPU 1 → CPU 2 → CPU 3 → CPU 4 の順に出します。
          <strong>持ち上がっている札だけが、いま出せる札です。</strong>「勝」の印は、いま出すとこのトリックで一番強くなる札です
          （あとの人がもっと強い札を出せば負けます）。「補助」を切ると、光と記録の行が消えます。
          副官は、指定された札が場に出るまで印が付きません。
        </p>
      </details>
    </div>
  );
}
