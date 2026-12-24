'use client';

/**
 * 麻雀（4人打ち・CPU対戦）の画面。
 *
 * 仕様: docs/features/game-mahjong-yonin.md
 * 進行は `lib/mahjong.ts`、役・符・点数は `lib/mahjong-yaku.ts`、CPU は `lib/mahjong-cpu.ts`。
 * ここは入力と描画だけ。
 *
 * - 席 0 が自分。上が対面（席2）・右が下家（席1）・左が上家（席3）
 * - 打牌：マウスのクリックとキーボードの Enter は1回で打つ。**タッチは1回目で持ち上げ、
 *   同じ牌をもう1回タップするか「打つ」で打つ**（誤タップ対策。`pointerType` で分ける）
 * - 鳴きの確認は**初心者モードでは時間切れにしない**。初心者モードを切ったときだけ
 *   「ルール」で なし（既定）／10秒／5秒 を選べる（WCAG 2.2.1）
 * - 途中で閉じても**局の始まりから**再開する。保存するのは点数・局・本場・供託と局の種だけで、
 *   同じ種から同じ山を作り直す（再読み込みで配牌を引き直せない）
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TileFace from '@/app/mahjong-solitaire/TileFace';
import {
  awaitingSeats,
  canKyuushu,
  declareKan,
  declareKyuushu,
  declareTsumo,
  DEFAULT_GAME_RULES,
  discard,
  doraIndicatorTiles,
  finalResult,
  handCounts,
  isFuriten,
  isMenzen,
  isRed,
  kanOptions,
  kindOf,
  legalDiscards,
  newGame,
  nextRoundData,
  parseResume,
  remaining,
  respond,
  resumeDataOf,
  riichiDiscards,
  roundLabel,
  ranking,
  ronWin,
  seatWind,
  startRound,
  toGameEnd,
  tsumoWin,
  viewFor,
  visibleCounts,
  WIND_NAMES,
  type CallResponse,
  type GameRules,
  type MahjongState,
  type RiverTile,
} from '@/lib/mahjong';
import { CPU_LEVELS, cpuStep, safety, type CpuLevel } from '@/lib/mahjong-cpu';
import { faceIdOf, kindName, shanten, ukeire, waitingKinds, type Call } from '@/lib/mahjong-yaku';
import { fmt, WAIT_LABELS } from '@/lib/mahjong-tensu';
import { mulberry32 } from '@/lib/daily';
import { trackToolUse } from '@/lib/analytics';
import { RecordStrip, useRecords } from '@/app/_records/Records';
import { CpuSpeedSeg, delayFor, readCpuSpeed, writeCpuSpeed, type CpuSpeed } from '@/app/_cpu/CpuSpeed';
import { StartGate } from '@/app/_cpu/StartGate';

const SLUG = 'mahjong';
const SETTINGS_KEY = 'mahjong:settings';
const RESUME_KEY = 'mahjong:resume';

/** CPU の打牌の間（ms、「ふつう」のとき）。倍率は app/_cpu/CpuSpeed.tsx が掛ける */
const CPU_DELAY = 650;
/** CPU が鳴きに返事をするまでの間（ms、「ふつう」のとき） */
const CALL_DELAY = 250;

type CallTimeout = 0 | 10 | 5;

interface Settings {
  level: CpuLevel;
  beginner: boolean;
  timeout: CallTimeout;
  rules: GameRules;
}

const DEFAULT_SETTINGS: Settings = { level: 'normal', beginner: true, timeout: 0, rules: DEFAULT_GAME_RULES };

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 覚えられなくても、その対局は普通に遊べる
  }
}

function readSettings(): Settings {
  const raw = readJson(SETTINGS_KEY) as Partial<Settings> | null;
  if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS;
  const resume = parseResume({ ...resumeShape, rules: raw.rules });
  return {
    level: raw.level === 'easy' || raw.level === 'hard' ? raw.level : 'normal',
    beginner: typeof raw.beginner === 'boolean' ? raw.beginner : true,
    timeout: raw.timeout === 10 || raw.timeout === 5 ? raw.timeout : 0,
    rules: resume ? resume.rules : DEFAULT_GAME_RULES,
  };
}

/** ルールだけを parseResume で読むための器 */
const resumeShape = { roundIndex: 0, dealer: 0, startDealer: 0, honba: 0, kyotaku: 0, scores: [0, 0, 0, 0], roundSeed: 0 };

function freshSeed(): number {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

function variantOf(rules: GameRules, level: CpuLevel): string {
  return `${rules.length}-${level}`;
}

// ---------------------------------------------------------------------------
// 牌の描画
// ---------------------------------------------------------------------------

function Tile({ tile, rules, size = 'md', sideways = false }: { tile: number; rules: GameRules; size?: 'sm' | 'md'; sideways?: boolean }) {
  const red = isRed(tile, rules);
  return (
    <span
      className={`mjy-tile ${size}${red ? ' red' : ''}${sideways ? ' side' : ''}`}
      role="img"
      aria-label={`${red ? '赤' : ''}${kindName(kindOf(tile))}`}
    >
      <TileFace id={faceIdOf(kindOf(tile))} />
      {red && <span className="mjy-aka" aria-hidden="true">赤</span>}
    </span>
  );
}

function KindTile({ kind }: { kind: number }) {
  return (
    <span className="mjy-tile sm" role="img" aria-label={kindName(kind)}>
      <TileFace id={faceIdOf(kind)} />
    </span>
  );
}

function River({ river, rules }: { river: RiverTile[]; rules: GameRules }) {
  return (
    <div className="mjy-river">
      {river.map((r, i) =>
        r.called ? null : <Tile key={i} tile={r.tile} rules={rules} size="sm" sideways={r.riichi} />,
      )}
    </div>
  );
}

function Calls({ calls, rules }: { calls: Call[]; rules: GameRules }) {
  return (
    <span className="mjy-calls">
      {calls.map((c, i) => (
        <span key={i} className="mjy-call" aria-label={{ chi: 'チー', pon: 'ポン', minkan: '明槓', ankan: '暗槓', kakan: '加槓' }[c.type]}>
          {c.tiles.map((t) => (
            <Tile key={t} tile={t} rules={rules} size="sm" />
          ))}
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// 本体
// ---------------------------------------------------------------------------

export default function Game() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [speed, setSpeed] = useState<CpuSpeed>('normal');
  const [game, setGame] = useState<MahjongState | null>(null);
  const [begun, setBegun] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [riichiMode, setRiichiMode] = useState(false);
  /** 初心者モードで「鳴くと門前の役がなくなります」を確かめている返事 */
  const [confirming, setConfirming] = useState<CallResponse | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const pointerType = useRef<string>('mouse');
  const rngRef = useRef<() => number>(Math.random);
  const records = useRecords(SLUG);
  const variant = variantOf(settings.rules, settings.level);
  const entry = records.entry(variant);
  const counted = useRef(false);

  const levels = useMemo<(CpuLevel | null)[]>(() => [null, settings.level, settings.level, settings.level], [settings.level]);

  /** 局を始め、その場で保存する（再読み込みで引き直せないように） */
  const beginRound = useCallback((s: MahjongState) => {
    rngRef.current = mulberry32(s.roundSeed ^ 0x5bd1e995);
    writeJson(RESUME_KEY, resumeDataOf(s));
    setGame(s);
    setSelected(null);
    setRiichiMode(false);
    setConfirming(null);
  }, []);

  const startNewGame = useCallback(
    (rules: GameRules) => {
      counted.current = false;
      const seed = freshSeed();
      beginRound(newGame(rules, seed, freshSeed()));
      setBegun(false);
    },
    [beginRound],
  );

  useEffect(() => {
    const s = readSettings();
    setSettings(s);
    setSpeed(readCpuSpeed(SLUG));
    const resume = parseResume(readJson(RESUME_KEY));
    if (resume) {
      counted.current = true;
      beginRound(startRound(resume));
    } else {
      counted.current = false;
      beginRound(newGame(s.rules, freshSeed(), freshSeed()));
    }
  }, [beginRound]);

  const saveSettings = (next: Settings) => {
    setSettings(next);
    writeJson(SETTINGS_KEY, next);
  };

  // 1局目のスタートで1対局として数える
  const start = () => {
    setBegun(true);
    if (!counted.current && game) {
      counted.current = true;
      records.start(variant);
      trackToolUse(SLUG, `start-${variant}`);
    }
  };

  const awaiting = game ? awaitingSeats(game) : [];
  const humanOffer = game && game.phase === 'calls' && awaiting.includes(0) ? game.offers.find((o) => o.seat === 0) ?? null : null;
  const myTurn = !!game && game.phase === 'discard' && game.turn === 0;

  // CPU の手番・CPU の鳴きの返事（人の返事が先に要るときは待つ）
  useEffect(() => {
    if (!game || !begun) return;
    let delay: number | null = null;
    if (game.phase === 'discard' && game.turn !== 0) delay = CPU_DELAY;
    if (game.phase === 'calls' && awaiting.some((seat) => seat !== 0) && !awaiting.includes(0)) delay = CALL_DELAY;
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      setGame((g) => (g ? cpuStep(g, levels, rngRef.current) : g));
    }, delayFor(delay, speed));
    return () => window.clearTimeout(timer);
  }, [game, begun, levels, speed, awaiting.join(',')]);

  // 立直後は、和了も槓も無ければツモ切りを自動で
  useEffect(() => {
    if (!game || !begun || !myTurn) return;
    const me = game.players[0];
    if (!me.riichi || game.drawn === null || tsumoWin(game)) return;
    const timer = window.setTimeout(() => {
      setGame((g) => (g && g.phase === 'discard' && g.turn === 0 && g.drawn !== null ? discard(g, g.drawn) : g));
    }, delayFor(500, speed));
    return () => window.clearTimeout(timer);
  }, [game, begun, myTurn, speed]);

  // 鳴きの確認の時間切れ（初心者モードを切って、ルールで選んだときだけ）
  useEffect(() => {
    if (!humanOffer || settings.beginner || settings.timeout === 0 || confirming) {
      setCountdown(null);
      return;
    }
    setCountdown(settings.timeout);
    const started = Date.now();
    const timer = window.setInterval(() => {
      const left = settings.timeout - Math.floor((Date.now() - started) / 1000);
      if (left <= 0) {
        window.clearInterval(timer);
        setGame((g) => (g && g.phase === 'calls' && awaitingSeats(g).includes(0) ? respond(g, 0, { type: 'pass' }) : g));
      } else setCountdown(left);
    }, 250);
    return () => window.clearInterval(timer);
  }, [humanOffer, settings.beginner, settings.timeout, confirming]);

  // 和了・終局の記録
  const lastResultStep = useRef(-1);
  useEffect(() => {
    if (!game || game.phase !== 'roundEnd' || !game.result || lastResultStep.current === game.step) return;
    lastResultStep.current = game.step;
    const mine = game.result.wins.find((w) => w.seat === 0);
    if (mine) {
      trackToolUse(SLUG, mine.win.yakuman.length > 0 ? 'win-yakuman' : 'win');
      const points = mine.win.score.basic;
      records.update(variant, (e) => ({ ...e, bestScore: Math.max(e.bestScore ?? 0, points) }));
    }
  }, [game, records, variant]);

  const goNext = () => {
    if (!game) return;
    const next = nextRoundData(game, freshSeed());
    if (next) {
      beginRound(startRound(next));
      return;
    }
    const end = toGameEnd(game);
    const fin = finalResult(game);
    const rank = fin.rank[0];
    records.update(variant, (e) => ({
      ...e,
      wins: (e.wins ?? 0) + (rank === 0 ? 1 : 0),
      losses: (e.losses ?? 0) + (rank === 0 ? 0 : 1),
      scoreSum: (e.scoreSum ?? 0) + rank + 1,
    }));
    trackToolUse(SLUG, `end-rank${rank + 1}-${variant}`);
    writeJson(RESUME_KEY, null);
    setGame(end);
  };

  // -------------------------------------------------------------------------
  // 自分の操作
  // -------------------------------------------------------------------------

  const legal = game && myTurn ? legalDiscards(game) : [];
  const riichiOk = game && myTurn ? riichiDiscards(game) : [];
  const canTsumo = game && myTurn ? tsumoWin(game) !== null : false;
  const kans = game && myTurn ? kanOptions(game) : { ankan: [], kakan: [] };
  const kyuushu = game && myTurn ? canKyuushu(game) : false;

  const doDiscard = (tile: number) => {
    if (!game || !myTurn) return;
    const allowed = riichiMode ? riichiOk : legal;
    if (!allowed.includes(tile)) return;
    setBegun(true);
    setGame(discard(game, tile, riichiMode));
    setSelected(null);
    setRiichiMode(false);
  };

  const onTileClick = (tile: number) => {
    // タッチは1回目で持ち上げるだけ（誤タップ対策）
    if (pointerType.current === 'touch' && selected !== tile) {
      setSelected(tile);
      return;
    }
    doDiscard(tile);
  };

  const onHandKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button.mjy-hand-tile'));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[(i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
    next?.focus();
    e.preventDefault();
  };

  const answer = (r: CallResponse) => {
    if (!game) return;
    const me = game.players[0];
    if (settings.beginner && r.type !== 'pass' && r.type !== 'ron' && isMenzen(me) && !confirming) {
      setConfirming(r);
      return;
    }
    setConfirming(null);
    setGame(respond(game, 0, r));
  };

  // -------------------------------------------------------------------------
  // 初心者モードの手がかり
  // -------------------------------------------------------------------------

  const hints = useMemo(() => {
    if (!game || !settings.beginner) return null;
    const me = game.players[0];
    const v = viewFor(game, 0);
    const visible = visibleCounts(v);
    const callCount = me.calls.length;
    const counts = handCounts(me.hand);
    const perTile = new Map<number, { sh: number; uk: number }>();
    if (myTurn) {
      for (const k of new Set(me.hand.map(kindOf))) {
        counts[k]--;
        perTile.set(k, { sh: shanten(counts, callCount), uk: ukeire(counts, callCount, visible).total });
        counts[k]++;
      }
    }
    const best = perTile.size > 0 ? Math.min(...[...perTile.values()].map((x) => x.sh)) : null;
    // 待ち：自分の番なら選んだ牌を打ったあと、そうでなければいまの手
    let waitHand: number[] | null = null;
    if (!myTurn && me.hand.length % 3 === 1) waitHand = me.hand;
    else if (myTurn && selected !== null) waitHand = me.hand.filter((t) => t !== selected);
    let waits: { kind: number; left: number }[] = [];
    let noYaku = false;
    if (waitHand && shanten(handCounts(waitHand), callCount) === 0) {
      waits = waitingKinds(handCounts(waitHand), callCount).map((k) => ({ kind: k, left: Math.max(0, 4 - visible[k] + (myTurn && selected !== null && kindOf(selected) === k ? 1 : 0)) }));
      const probe = { ...game, players: game.players.map((p, i) => (i === 0 ? { ...p, hand: waitHand as number[] } : p)) };
      // 立直していなければ、役が無い待ちはロンできない（立直すれば役が付く）
      noYaku = !me.riichi && waits.every((w) => ronWin(probe, 0, w.kind * 4 + 3) === null);
    }
    const anyRiichi = game.players.some((p, i) => i !== 0 && p.riichi);
    const marks = new Map<number, string>();
    if (anyRiichi) {
      for (const t of me.hand) {
        const s = safety(v, kindOf(t));
        if (s === 3) marks.set(t, '現');
        else if (s === 2) marks.set(t, 'スジ');
      }
    }
    const shNow = shanten(counts, callCount);
    return { perTile, best, waits, noYaku, marks, anyRiichi, shNow, furiten: waitHand ? isFuriten({ ...me, hand: waitHand }) : false };
  }, [game, settings.beginner, myTurn, selected]);

  // -------------------------------------------------------------------------
  // 描画
  // -------------------------------------------------------------------------

  if (!game) return <div className="card mjy-card" aria-busy="true" />;

  const rules = game.rules;
  const me = game.players[0];
  const dora = doraIndicatorTiles(game);
  const statusText = (() => {
    if (game.phase === 'gameEnd') return '対局終了';
    if (game.phase === 'roundEnd') return '局の終わり';
    if (!begun) return 'スタート待ち';
    if (humanOffer) return '鳴きますか？';
    if (myTurn) return riichiMode ? '立直する牌を選んでください' : 'あなたの番です（打つ牌を選ぶ）';
    if (game.phase === 'calls') return '確認中…';
    return `${['あなた', '下家', '対面', '上家'][game.turn]}の番`;
  })();

  const seatBox = (seat: number, area: string) => {
    const p = game.players[seat];
    return (
      <div className={`mjy-seat mjy-${area}`}>
        <div className="mjy-seat-head">
          <span className={`mjy-wind${seat === game.dealer ? ' dealer' : ''}`}>{WIND_NAMES[seatWind(game, seat) - 27]}</span>
          <span>{['あなた', '下家', '対面', '上家'][seat]}</span>
          {p.riichi && <span className="mjy-riichi">立直</span>}
          {seat !== 0 && <span className="mjy-count">手牌{p.hand.length}</span>}
          <Calls calls={p.calls} rules={rules} />
        </div>
        <River river={p.river} rules={rules} />
      </div>
    );
  };

  const fmtDelta = (d: number) => (d > 0 ? `+${fmt(d)}` : d < 0 ? `−${fmt(-d)}` : '±0');

  const resultPanel = (() => {
    if (game.phase === 'gameEnd') {
      // 記録に入る順位（同点は起家に近い席が上）と同じ並びにする
      const rank = ranking(game.players.map((p) => p.score), game.startDealer);
      const order = [0, 1, 2, 3].sort((a, b) => rank[a] - rank[b]);
      return (
        <div className="mjy-overlay" role="dialog" aria-label="対局の結果">
          <div className="mjy-overlay-body">
          <h3>対局終了</h3>
          <ol className="mjy-final">
            {order.map((seat) => (
              <li key={seat} className={seat === 0 ? 'me' : ''}>
                {['あなた', '下家', '対面', '上家'][seat]}　{fmt(game.players[seat].score)}点
              </li>
            ))}
          </ol>
          </div>
          <div className="mjy-overlay-foot">
            <button type="button" className="btn btn-primary" onClick={() => startNewGame(settings.rules)}>
              もう1回打つ
            </button>
          </div>
        </div>
      );
    }
    if (game.phase !== 'roundEnd' || !game.result) return null;
    const r = game.result;
    const w = r.wins[0];
    return (
      <div className="mjy-overlay" role="dialog" aria-label="局の結果">
        <div className="mjy-overlay-body">
        {w ? (
          <>
            <h3>
              {['あなた', '下家', '対面', '上家'][w.seat]}の{r.kind === 'tsumo' ? 'ツモ' : `ロン（${['あなた', '下家', '対面', '上家'][w.from as number]}から）`}
            </h3>
            <div className="mjy-win-hand">
              {w.hand.map((t) => (
                <Tile key={t} tile={t} rules={rules} size="sm" />
              ))}
              <Calls calls={w.calls} rules={rules} />
            </div>
            <div className="mjy-win-body">
              <table className="mjy-yaku">
                <tbody>
                  {w.win.yakuman.map((y) => (
                    <tr key={y.name}>
                      <th>{y.name}</th>
                      <td>{y.multiple > 1 ? `${y.multiple}倍役満` : '役満'}</td>
                    </tr>
                  ))}
                  {[...w.win.yaku, ...w.win.dora].map((y) => (
                    <tr key={y.name}>
                      <th>{y.name}</th>
                      <td>{y.han}翻</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {w.win.fuItems.length > 0 && (
                <table className="mjy-fu">
                  <caption>符の内訳{w.win.wait ? `（${WAIT_LABELS[w.win.wait]}待ち）` : ''}</caption>
                  <tbody>
                    {w.win.fuItems.map((it, i) => (
                      <tr key={i}>
                        <th>{it.label}</th>
                        <td>{it.fu}符</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <p className="mjy-points">
              {w.win.yakuman.length > 0 ? '' : `${w.win.fu}符${w.win.han}翻 `}
              {w.win.limit ?? ''} <strong>{fmt(w.win.score.basic)}点</strong>
              {w.win.fuNotes.length > 0 && <span className="mjy-note">{w.win.fuNotes.join('／')}</span>}
            </p>
          </>
        ) : (
          <>
            <h3>{r.kind === 'kyuushu' ? '九種九牌（途中流局）' : '流局'}</h3>
            {r.kind === 'draw' && (
              <p>
                {r.tenpai.map((t, i) => `${['あなた', '下家', '対面', '上家'][i]} ${t ? 'テンパイ' : 'ノーテン'}`).join('・')}
              </p>
            )}
          </>
        )}
        </div>
        {/* 増減と「次の局へ」は常に見える下端に置く（役が多くても本文だけがスクロールする） */}
        <div className="mjy-overlay-foot">
        <p className="mjy-deltas">
          {r.deltas.map((d, i) => (
            <span key={i}>
              {['あなた', '下家', '対面', '上家'][i]} {fmtDelta(d)}
            </span>
          ))}
        </p>
        <button type="button" className="btn btn-primary" onClick={goNext}>
          {nextRoundData(game, 0) ? '次の局へ' : '結果を見る'}
        </button>
        </div>
      </div>
    );
  })();

  const decided = (entry.wins ?? 0) + (entry.losses ?? 0);

  const hintLine = (() => {
    if (!hints) return '';
    if (hints.waits.length > 0) {
      const ws = hints.waits.map((w) => `${kindName(w.kind)}(残${w.left})`).join(' ');
      if (hints.furiten) return `待ち ${ws}｜フリテン（ロンできません。ツモは可）`;
      if (hints.noYaku) return `待ち ${ws}｜役なし（ロンできません）`;
      return `待ち ${ws}`;
    }
    if (myTurn && hints.best !== null) {
      return hints.best <= 0 ? 'テンパイにできる牌があります（数字は受け入れ枚数）' : `あと${hints.best}枚でテンパイ（数字は受け入れ枚数）`;
    }
    return hints.shNow >= 1 ? `あと${hints.shNow}枚でテンパイ` : '';
  })();

  return (
    <div className="card mjy-card">
      <div className="btn-row mjy-controls">
        <div className="seg" role="group" aria-label="CPUの強さ">
          {(Object.keys(CPU_LEVELS) as CpuLevel[]).map((l) => (
            <button
              key={l}
              type="button"
              className={l === settings.level ? 'active' : ''}
              aria-pressed={l === settings.level}
              onClick={() => {
                saveSettings({ ...settings, level: l });
                startNewGame(settings.rules);
              }}
            >
              {CPU_LEVELS[l].label}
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
        <label className="mjy-toggle">
          <input
            type="checkbox"
            checked={settings.beginner}
            onChange={(e) => saveSettings({ ...settings, beginner: e.target.checked })}
          />
          初心者モード
        </label>
        <button type="button" className="btn mjy-restart" onClick={() => startNewGame(settings.rules)}>
          はじめから
        </button>
      </div>

      <details className="mjy-rules">
        <summary>ルール（{settings.rules.length === 'tonpuu' ? '東風戦' : '半荘戦'}・赤ドラ{settings.rules.aka ? 'あり' : 'なし'}・喰いタン{settings.rules.kuitan ? 'あり' : 'なし'}）</summary>
        <div className="btn-row">
          <div className="seg" role="group" aria-label="対局の長さ">
            {(['tonpuu', 'hanchan'] as const).map((len) => (
              <button
                key={len}
                type="button"
                className={settings.rules.length === len ? 'active' : ''}
                aria-pressed={settings.rules.length === len}
                onClick={() => {
                  const rulesNext = { ...settings.rules, length: len };
                  saveSettings({ ...settings, rules: rulesNext });
                  startNewGame(rulesNext);
                }}
              >
                {len === 'tonpuu' ? '東風戦' : '半荘戦'}
              </button>
            ))}
          </div>
          {(
            [
              ['aka', '赤ドラ'],
              ['kuitan', '喰いタン'],
              ['tobi', '飛び'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="mjy-toggle">
              <input
                type="checkbox"
                checked={settings.rules[key]}
                onChange={(e) => {
                  const rulesNext = { ...settings.rules, [key]: e.target.checked };
                  saveSettings({ ...settings, rules: rulesNext });
                  startNewGame(rulesNext);
                }}
              />
              {label}
            </label>
          ))}
          {!settings.beginner && (
            <div className="seg" role="group" aria-label="鳴きの確認の時間切れ">
              {([0, 10, 5] as CallTimeout[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={settings.timeout === t ? 'active' : ''}
                  aria-pressed={settings.timeout === t}
                  onClick={() => saveSettings({ ...settings, timeout: t })}
                >
                  {t === 0 ? '時間切れなし' : `${t}秒`}
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="mjy-note">ルールを変えると新しい対局になります。持ち点25,000点・30,000点返し（順位だけを出します）。</p>
      </details>

      <RecordStrip
        items={[
          { label: '対局数', value: `${entry.plays ?? 0}` },
          { label: '1位率', value: decided === 0 ? '—' : `${Math.round(((entry.wins ?? 0) / decided) * 100)}%` },
          { label: '平均順位', value: decided === 0 ? '—' : ((entry.scoreSum ?? 0) / decided).toFixed(2) },
          { label: '最高の和了', value: entry.bestScore ? `${fmt(entry.bestScore)}点` : '—' },
        ]}
      />

      <div className="status-bar mjy-status">
        <span>
          {roundLabel(game)} {game.honba}本場・供託{game.kyotaku}・残り{remaining(game)}枚
        </span>
        <span className="mjy-dora">
          ドラ表示牌
          {dora.map((t) => (
            <Tile key={t} tile={t} rules={rules} size="sm" />
          ))}
        </span>
        <span aria-live="polite">{statusText}</span>
      </div>

      <StartGate show={!begun && game.phase === 'discard'} onStart={start} note={game.roundIndex > 0 || game.honba > 0 ? `${roundLabel(game)}の始まりから再開します` : undefined}>
        <div className="mjy-table">
          {seatBox(2, 'top')}
          {seatBox(3, 'left')}
          <div className="mjy-center" aria-label="点数">
            {[2, 3, 1, 0].map((seat) => (
              <span key={seat} className={`mjy-score s${seat}${game.turn === seat ? ' turn' : ''}`}>
                {WIND_NAMES[seatWind(game, seat) - 27]} {fmt(game.players[seat].score)}
              </span>
            ))}
          </div>
          {seatBox(1, 'right')}
          {seatBox(0, 'bottom')}
          {resultPanel}
        </div>
      </StartGate>

      <p className="mjy-hint" aria-live="polite">
        {hintLine}
      </p>

      <div className="mjy-hand" role="group" aria-label="自分の手牌" onKeyDown={onHandKey}>
        {/* 局の終わり・終局では手牌の列を空にする（和了の画面と同じ牌を2か所に出さない。列の高さは CSS で固定） */}
        {(game.phase === 'roundEnd' || game.phase === 'gameEnd' ? [] : [...me.hand.filter((t) => t !== game.drawn), ...(game.drawn !== null && myTurn ? [game.drawn] : [])]).map((t) => {
          const isDrawn = t === game.drawn;
          const playable = myTurn && (riichiMode ? riichiOk : legal).includes(t);
          const info = hints?.perTile.get(kindOf(t));
          const good = info && hints && info.sh === hints.best;
          const mark = hints?.marks.get(t);
          return (
            <button
              key={t}
              type="button"
              className={`mjy-hand-tile${isDrawn ? ' drawn' : ''}${selected === t ? ' lifted' : ''}${playable ? '' : ' dim'}`}
              disabled={!playable}
              onPointerDown={(e) => {
                pointerType.current = e.pointerType;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') pointerType.current = 'keyboard';
              }}
              onFocus={() => {
                if (pointerType.current === 'keyboard') setSelected(t);
              }}
              onClick={() => onTileClick(t)}
              aria-label={`${isRed(t, rules) ? '赤' : ''}${kindName(kindOf(t))}${isDrawn ? '（ツモ）' : ''}${mark ? `（${mark}）` : ''}`}
            >
              <Tile tile={t} rules={rules} />
              <span className="mjy-tile-note" aria-hidden="true">
                {mark ?? (info && good ? info.uk : '')}
              </span>
            </button>
          );
        })}
        {game.phase !== 'roundEnd' && game.phase !== 'gameEnd' && <Calls calls={me.calls} rules={rules} />}
      </div>

      <div className="btn-row mjy-actions">
        {humanOffer && !confirming && (
          <>
            {humanOffer.ron && (
              <button type="button" className="btn btn-primary" onClick={() => answer({ type: 'ron' })}>
                ロン
              </button>
            )}
            {humanOffer.pon && (
              <button type="button" className="btn" onClick={() => answer({ type: 'pon' })}>
                ポン
              </button>
            )}
            {humanOffer.minkan && (
              <button type="button" className="btn" onClick={() => answer({ type: 'minkan' })}>
                カン
              </button>
            )}
            {humanOffer.chi.map((pair) => (
              <button key={pair.join('-')} type="button" className="btn" onClick={() => answer({ type: 'chi', tiles: pair })}>
                チー（{kindName(kindOf(pair[0]))}{kindName(kindOf(pair[1]))}）
              </button>
            ))}
            <button type="button" className="btn" onClick={() => answer({ type: 'pass' })}>
              {humanOffer.ron ? '見逃す' : '鳴かない'}
              {countdown !== null ? `（${countdown}）` : ''}
            </button>
          </>
        )}
        {confirming && (
          <>
            <span className="mjy-confirm">鳴くと門前の役（立直・平和・一盃口など）がなくなります。鳴きますか？</span>
            <button type="button" className="btn btn-primary" onClick={() => answer(confirming)}>
              鳴く
            </button>
            <button type="button" className="btn" onClick={() => answer({ type: 'pass' })}>
              やめる
            </button>
          </>
        )}
        {myTurn && begun && (
          <>
            {canTsumo && (
              <button type="button" className="btn btn-primary" onClick={() => setGame(declareTsumo(game))}>
                ツモ
              </button>
            )}
            {riichiOk.length > 0 && !me.riichi && (
              <button type="button" className={`btn${riichiMode ? ' btn-primary' : ''}`} aria-pressed={riichiMode} onClick={() => setRiichiMode((m) => !m)}>
                {riichiMode ? '立直をやめる' : 'リーチ'}
              </button>
            )}
            {[...kans.ankan, ...kans.kakan].map((k) => (
              <button key={k} type="button" className="btn" onClick={() => setGame(declareKan(game, k))}>
                カン（{kindName(k)}）
              </button>
            ))}
            {kyuushu && (
              <button type="button" className="btn" onClick={() => setGame(declareKyuushu(game))}>
                九種九牌で流す
              </button>
            )}
            {selected !== null && legal.includes(selected) && pointerType.current === 'touch' && (
              <button type="button" className="btn" onClick={() => doDiscard(selected)}>
                打つ
              </button>
            )}
          </>
        )}
      </div>

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p>
          下があなたの手牌、上・左・右が CPU の河（捨て牌）です。中央は4人の点数で、「東」の印が親です。
          牌をクリック（キーボードは ← → で選んで Enter）で打ちます。スマホは1回目のタップで持ち上げ、もう1回タップで打ちます。
          初心者モードでは、打つ候補のうち一番テンパイに近づく牌の下に受け入れ枚数を、テンパイすると待ち牌と残り枚数を出します。
          他家が立直すると「現」（現物）・「スジ」の印が付きますが、目安であって安全の保証ではありません。
        </p>
      </details>
    </div>
  );
}
