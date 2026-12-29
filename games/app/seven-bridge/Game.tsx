'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  bestMelds,
  byRank,
  bySuit,
  cardName,
  cardPoints,
  claimOptions,
  DEFAULT_PLAYERS,
  discardCard,
  drawCard,
  drawWashes,
  hasClaim,
  hasMeld,
  HUMAN,
  layOff,
  layOffTargets,
  LEVELS,
  MAX_PLAYERS,
  meldError,
  MIN_PLAYERS,
  newGame,
  nextRound,
  placeOf,
  playMeld,
  ROUNDS,
  runningTotals,
  totals,
  type GameState,
  type Level,
  type Meld,
  type Options,
  type SCard,
} from '@/lib/seven-bridge';
import { cpuStep, resolveWithChoice } from '@/lib/seven-bridge-cpu';
import { CardFace, CardView, JokerView } from '@/app/_cards/CardView';
import { RecordStrip, useRecords } from '@/app/_records/Records';
import { trackToolUse } from '@/lib/analytics';
import { CpuSpeedSeg, delayFor, readCpuSpeed, writeCpuSpeed, type CpuSpeed } from '@/app/_cpu/CpuSpeed';

/**
 * セブンブリッジの画面。ロジックは `lib/seven-bridge.ts`（純関数）と `lib/seven-bridge-cpu.ts` にあり、
 * ここは入力と描画だけ。仕様: docs/features/game-seven-bridge.md
 *
 * - ポン・チーの確認は**ボタンを押すまで待つ**（時間切れで「取らない」にしない）。
 *   CPU の速さの設定が効くのは CPU の手番の演出だけ
 * - 付ける先は組ごとに 44px 以上のボタン。候補が 2 つ以上なら「付ける」で一覧から選べる
 */

/**
 * 場の組の行の見出し。行の見出しは幅が狭い（4.2em）ので「CPU」を省く
 * （「CPU 正面」が「CPU …」に切れて誰の組か読めなかった。#690 のレビュー）
 */
const ROW_NAMES: Record<number, string[]> = {
  2: ['あなた', 'CPU'],
  3: ['あなた', '左', '右'],
  4: ['あなた', '左', '正面', '右'],
};

const SEAT_NAMES: Record<number, string[]> = {
  2: ['あなた', 'CPU'],
  3: ['あなた', 'CPU 左', 'CPU 右'],
  4: ['あなた', 'CPU 左', 'CPU 正面', 'CPU 右'],
};

const LEVEL_KEY = 'seven-bridge:level';
const PLAYERS_KEY = 'seven-bridge:players';
const JOKER_KEY = 'seven-bridge:joker';

/** CPU が 1 手進めるまでの間（ms、「ふつう」のとき） */
const THINK_MS = 900;
/** CPU が山札から引くまでの間 */
const DRAW_MS = 500;
/** CPU どうしのポン・チーの確認を締めるまでの間（遊ぶ人の確認には時間を設けない） */
const CLAIM_MS = 600;

type SortMode = 'rank' | 'suit';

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

function Face({ card, className }: { card: SCard; className?: string }) {
  return <CardFace card={card.joker ? null : { ...card, faceUp: true }} className={className} />;
}

function meldLabel(meld: Meld): string {
  return meld.cards.map(cardName).join(' ');
}

export default function Game() {
  const [level, setLevel] = useState<Level>('normal');
  const [options, setOptions] = useState<Options>({ players: DEFAULT_PLAYERS, joker: false });
  const [speed, setSpeed] = useState<CpuSpeed>('normal');
  const [game, setGame] = useState<GameState | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [sortMode, setSortMode] = useState<SortMode>('rank');
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState('');
  const [hint, setHint] = useState('');
  const [ready, setReady] = useState(false);
  const [inPlay, setInPlay] = useState(false);
  const records = useRecords('seven-bridge');
  const variant = `${options.players}p`;
  const entry = records.entry(variant);
  const started = useRef(false);
  const recordedRounds = useRef(0);
  const recordedOver = useRef(false);

  const start = useCallback((opts: Options) => {
    started.current = false;
    recordedRounds.current = 0;
    recordedOver.current = false;
    setInPlay(false);
    setSelected([]);
    setPicking(false);
    setNotice('');
    setHint('');
    setGame(newGame(opts));
    trackToolUse('seven-bridge', 'new');
  }, []);

  useEffect(() => {
    const lv = readSetting(LEVEL_KEY);
    const pl = Number(readSetting(PLAYERS_KEY));
    const opts: Options = {
      players: pl >= MIN_PLAYERS && pl <= MAX_PLAYERS ? pl : DEFAULT_PLAYERS,
      joker: readSetting(JOKER_KEY) === '1',
    };
    setLevel(lv === 'easy' || lv === 'strong' ? lv : 'normal');
    setOptions(opts);
    setSpeed(readCpuSpeed('seven-bridge'));
    setGame(newGame(opts));
    setReady(true);
  }, []);

  /** あなたが最初に捨てたところで 1 プレイと数える */
  const markStarted = useCallback(() => {
    if (started.current) return;
    started.current = true;
    setInPlay(true);
    records.start(variant);
    trackToolUse('seven-bridge', 'first-move');
  }, [records, variant]);

  // CPU の手番・CPU どうしのポン・チーの確認。遊ぶ人が取れる確認のあいだは時計を回さない
  useEffect(() => {
    if (!ready || !game) return;
    if (game.phase === 'roundOver' || game.phase === 'over') return;
    if (game.phase === 'claim') {
      if (hasClaim(game, HUMAN)) return;
    } else if (game.turn === HUMAN) return;
    const ms = game.phase === 'claim' ? CLAIM_MS : game.phase === 'draw' ? DRAW_MS : THINK_MS;
    const timer = window.setTimeout(() => {
      setGame((g) => (g ? cpuStep(g, level) : g));
    }, delayFor(ms, speed));
    return () => window.clearTimeout(timer);
  }, [ready, game, speed, level]);

  // CPU のポンで自分の番が飛ばされたら、次に自分が動くまで知らせる
  useEffect(() => {
    const last = game?.last;
    if (last?.kind === 'pon' && last.player !== HUMAN && last.skipped.includes(HUMAN)) {
      setNotice(`${SEAT_NAMES[game!.options.players][last.player]}がポン（あなたの番は飛ばされました）`);
    }
  }, [game]);

  // 回戦の終わり・5 回戦の終わりを記録する
  useEffect(() => {
    if (!game) return;
    const v = `${game.options.players}p`;
    while (recordedRounds.current < game.results.length) {
      const r = game.results[recordedRounds.current];
      recordedRounds.current += 1;
      if (!started.current) continue;
      const mine = r.penalties[HUMAN];
      records.update(v, (e) => ({
        ...e,
        lowScore: e.lowScore === undefined ? mine : Math.min(e.lowScore, mine),
        specials: r.allAtOnce && r.winner === HUMAN ? (e.specials ?? 0) + 1 : e.specials,
      }));
      if (r.allAtOnce && r.winner === HUMAN) trackToolUse('seven-bridge', 'all-at-once');
    }
    if (game.phase === 'over' && !recordedOver.current) {
      recordedOver.current = true;
      setInPlay(false);
      if (!started.current) return;
      const win = placeOf(game, HUMAN) === 1;
      trackToolUse('seven-bridge', win ? 'win' : 'lose');
      records.finish({ outcome: win ? 'win' : 'loss' }, v);
    }
  }, [game, records]);

  const hand = useMemo(() => game?.hands[HUMAN] ?? [], [game]);

  // 組にできる札を寄せて並べる（枠で囲む）。残りは数字順かマーク順
  const layout = useMemo(() => {
    const groups = bestMelds(hand);
    const inGroup = new Set(groups.flat().map((c) => c.id));
    const rest = hand.filter((c) => !inGroup.has(c.id)).sort(sortMode === 'rank' ? byRank : bySuit);
    return { groups, rest };
  }, [hand, sortMode]);

  if (!game) {
    return (
      <div className="card cardgame">
        <p className="df-msg">配っています…</p>
      </div>
    );
  }

  const names = SEAT_NAMES[game.options.players];
  const rowNames = ROW_NAMES[game.options.players];
  const humanPlay = game.phase === 'play' && game.turn === HUMAN;
  const humanDraw = game.phase === 'draw' && game.turn === HUMAN;
  const myClaim = game.phase === 'claim' ? claimOptions(game)[HUMAN] : { pon: false, chi: false };
  const claimWait = myClaim.pon || myClaim.chi;
  const sel = selected.filter((id) => hand.some((c) => c.id === id));
  const roundEnd = game.phase === 'roundOver' || game.phase === 'over';
  const settingsLocked = inPlay && game.phase !== 'over';
  const sum = totals(game);
  const targets = humanPlay && sel.length === 1 ? layOffTargets(game, HUMAN, sel[0]) : [];
  const targetIds = new Set(targets.map((m) => m.id));
  const meldErr = humanPlay ? meldError(game, HUMAN, sel) : 'いまは出せません';
  const top = game.discard[game.discard.length - 1];
  const under = game.discard.slice(-4, -1);
  const cpuSeats = names.map((_, i) => i).filter((i) => i !== HUMAN);

  const act = (next: GameState) => {
    setSelected([]);
    setPicking(false);
    setNotice('');
    setHint('');
    setGame(next);
  };

  const toggle = (card: SCard) => {
    if (!humanPlay) return;
    setPicking(false);
    setHint('');
    setSelected((s) => (s.includes(card.id) ? s.filter((id) => id !== card.id) : [...s, card.id]));
  };

  const onDraw = () => {
    if (!humanDraw) return;
    act(drawCard(game, HUMAN));
  };

  const onMeld = () => {
    if (!humanPlay) return;
    if (meldErr) {
      setHint(meldErr);
      return;
    }
    const next = playMeld(game, HUMAN, sel);
    setSelected([]);
    setHint('');
    setGame(next);
  };

  const doLayOff = (meldId: number) => {
    if (!humanPlay || sel.length !== 1 || !targetIds.has(meldId)) return;
    const next = layOff(game, HUMAN, sel[0], meldId);
    setSelected([]);
    setPicking(false);
    setHint('');
    setGame(next);
  };

  const onLayOff = () => {
    if (!humanPlay) return;
    if (sel.length !== 1) {
      setHint('付ける札を1枚だけ選んでください');
      return;
    }
    if (!hasMeld(game, HUMAN)) {
      setHint('自分の組を一度出してから付けられます');
      return;
    }
    if (targets.length === 0) {
      setHint('その札を付けられる組はありません');
      return;
    }
    if (targets.length === 1) doLayOff(targets[0].id);
    else setPicking(true);
  };

  const onDiscard = () => {
    if (!humanPlay) return;
    if (sel.length !== 1) {
      setHint('捨てる札を1枚だけ選んでください');
      return;
    }
    markStarted();
    act(discardCard(game, HUMAN, sel[0]));
  };

  const onClaim = (choice: 'pon' | 'chi' | 'pass') => {
    if (!claimWait) return;
    if (choice === 'pon') trackToolUse('seven-bridge', 'pon');
    if (choice === 'chi') trackToolUse('seven-bridge', 'chi');
    act(resolveWithChoice(game, choice, level));
  };

  const changeLevel = (next: Level) => {
    setLevel(next);
    writeSetting(LEVEL_KEY, next);
    start(options);
  };

  const changeOptions = (patch: Partial<Options>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    writeSetting(PLAYERS_KEY, String(next.players));
    writeSetting(JOKER_KEY, next.joker ? '1' : '0');
    start(next);
  };

  const message = (() => {
    const last = game.last;
    if (game.phase === 'over') {
      const place = placeOf(game, HUMAN);
      return place === 1 ? `${ROUNDS}回戦が終わりました。あなたの勝ち！` : `${ROUNDS}回戦が終わりました。あなたは${place}位です`;
    }
    if (game.phase === 'roundOver') {
      if (last?.kind === 'wash') return '山札が尽きて、この回戦は流れました（全員の残り札を数えます）';
      if (last?.kind === 'out') {
        const who = last.player === HUMAN ? 'あなた' : names[last.player];
        return last.allAtOnce ? `${who}が一度に全部出して上がり！ ほかの人の失点は2倍` : `${who}の上がりです`;
      }
    }
    if (hint) return hint;
    if (claimWait) {
      const who = names[game.lastDiscarder];
      const what = myClaim.pon && myClaim.chi ? 'ポンかチー' : myClaim.pon ? 'ポン' : 'チー';
      return `${who}が${cardName(top)}を捨てました。${what}できます`;
    }
    if (humanDraw) {
      const pre = notice ? `${notice}。` : '';
      if (game.stock.length === 0) {
        return drawWashes(game)
          ? `${pre}山札が尽きました。「山札から引く」を押すと、この回戦は流れます`
          : `${pre}山札を切り直して引きます。「山札から引く」を押してください`;
      }
      return `${pre}あなたの番です。「山札から引く」を押してください`;
    }
    if (humanPlay) {
      const pre = notice ? `${notice}。` : '';
      if (game.took === 'pon' || game.took === 'chi') {
        return `${pre}${game.took === 'pon' ? 'ポン' : 'チー'}しました。組・付けをしてから1枚捨てます${game.took === 'chi' ? '（チーの後は上がれません）' : ''}`;
      }
      if (sel.length === 1 && targets.length > 0) return '光っている組を押すと付けられます。「捨てる」で捨てます';
      return `${pre}札を選んで「組を出す」「付ける」、最後に1枚「捨てる」`;
    }
    if (notice) return notice;
    if (last?.kind === 'discard') return `${last.player === HUMAN ? 'あなた' : names[last.player]}が${cardName(last.card)}を捨てました`;
    if (last?.kind === 'pon') return `${names[last.player]}がポン（${cardName(last.card)}）`;
    if (last?.kind === 'chi') return `${names[last.player]}がチー（${cardName(last.card)}）`;
    if (last?.kind === 'draw' && last.reshuffled) return '山札が尽きたので、捨て札を切り直しました';
    return `${names[game.turn]}の番です`;
  })();

  const meldsOf = (seat: number) => game.melds.filter((m) => m.owner === seat);

  const renderMeld = (m: Meld, listed = false) => {
    const target = targetIds.has(m.id);
    return (
      <button
        key={m.id}
        type="button"
        className={`sb-meld${target ? ' sb-target' : ''}${listed ? ' sb-meld-listed' : ''}`}
        disabled={!target}
        onClick={() => doLayOff(m.id)}
        aria-label={`${names[m.owner]}の組 ${meldLabel(m)}${target ? '（ここに付ける）' : ''}`}
      >
        {m.cards.map((c) => (
          <Face key={c.id} card={c} className="sb-mini" />
        ))}
      </button>
    );
  };

  const running = runningTotals(game);

  return (
    <div className="card cardgame df-game sb-game">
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
        <button
          type="button"
          className={`btn sb-joker${options.joker ? ' on' : ''}`}
          aria-pressed={options.joker}
          disabled={settingsLocked}
          onClick={() => changeOptions({ joker: !options.joker })}
        >
          {options.joker ? 'ジョーカーあり' : 'ジョーカーなし'}
        </button>
        <CpuSpeedSeg
          value={speed}
          onChange={(next) => {
            setSpeed(next);
            writeCpuSpeed('seven-bridge', next);
          }}
        />
      </div>

      <RecordStrip
        items={[
          {
            label: `${options.players}人戦`,
            value: `${entry.wins ?? 0}勝 / ${(entry.wins ?? 0) + (entry.losses ?? 0)}戦`,
          },
          { label: '1回戦の最少失点', value: entry.lowScore === undefined ? '—' : `${entry.lowScore}点` },
        ]}
      />

      <div className="df-seats sb-seats" style={{ gridTemplateColumns: `repeat(${cpuSeats.length}, 1fr)` }}>
        {cpuSeats.map((i) => (
          <div key={i} className={`df-seat${game.turn === i && (game.phase === 'draw' || game.phase === 'play') ? ' active' : ''}`}>
            <span className="df-seat-name">{names[i]}</span>
            <span className="df-seat-count">
              {game.hands[i].length}枚
              {game.hands[i].length === 1 && <span className="sb-one">残り1</span>}
            </span>
            <span className="df-seat-state sb-seat-state">失点 {sum[i]}</span>
          </div>
        ))}
      </div>

      <div className="sb-info">
        <span>
          第{game.round}回戦 / {ROUNDS}
        </span>
        <span>山札 {game.stock.length}枚</span>
        <span>あなたの失点 {sum[HUMAN]}</span>
      </div>

      <div
        className="sb-board"
        style={{ '--sb-rows': game.options.players } as React.CSSProperties}
        aria-label={roundEnd ? '回戦の結果' : picking ? '付けられる組の一覧' : '場の組'}>
        {roundEnd ? (
          <div className="sb-result">
            <p className="sb-result-note">一度に全部出して上がり（通算）：{entry.specials ?? 0}回</p>
            <table>
              <thead>
                <tr>
                  <th>席</th>
                  <th>残り札</th>
                  <th>失点</th>
                  {running.map((_, r) => (
                    <th key={r}>{r + 1}回戦後</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {names.map((name, p) => {
                  const r = game.results[game.results.length - 1];
                  return (
                    <tr key={p} className={p === HUMAN ? 'me' : ''}>
                      <td>{name}</td>
                      <td className="sb-left">
                        {r.leftovers[p].length === 0
                          ? '上がり'
                          : r.leftovers[p]
                              .map((c) => `${cardName(c)}${!c.joker && c.rank === 7 ? '(20)' : ''}`)
                              .join(' ')}
                      </td>
                      <td>
                        {r.penalties[p]}
                        {r.allAtOnce && r.winner !== p ? '（2倍）' : ''}
                      </td>
                      {running.map((t, k) => (
                        <td key={k}>{t[p]}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : picking ? (
          <div className="sb-pick">
            {/* 「やめる」は見出しの行に置く。一覧の下に置くと、候補が 2 つで枠の高さからはみ出して隠れた（#690 のレビュー） */}
            <div className="sb-pick-head">
              <p className="sb-pick-title">付ける組を選んでください</p>
              <button type="button" className="btn sb-pick-cancel" onClick={() => setPicking(false)}>
                やめる
              </button>
            </div>
            {targets.map((m) => (
              <div key={m.id} className="sb-pick-row">
                <span className="sb-row-name">{rowNames[m.owner]}</span>
                {renderMeld(m, true)}
              </div>
            ))}
          </div>
        ) : (
          rowNames.map((name, seat) => (
            <div key={seat} className="sb-row">
              <span className="sb-row-name">{name}</span>
              <span className="sb-row-melds">
                {meldsOf(seat).length === 0 ? <span className="sb-row-empty">まだ組なし</span> : meldsOf(seat).map((m) => renderMeld(m))}
              </span>
            </div>
          ))
        )}
      </div>

      <div className="sb-piles">
        <span className="sb-stock" aria-label={`山札 ${game.stock.length}枚`}>
          <span className="df-back" />
          <span className="sb-stock-count">{game.stock.length}</span>
        </span>
        <span className="sb-under" aria-hidden="true">
          {under.map((c) => (
            <Face key={c.id} card={c} className="sb-mini" />
          ))}
        </span>
        <span className="sb-top" aria-label={top ? `捨て札の一番上 ${cardName(top)}` : '捨て札なし'}>
          {top ? <Face card={top} /> : <span className="playing-card empty" />}
        </span>
      </div>

      <p className="df-msg" aria-live="polite">
        {message}
      </p>

      <div className="btn-row sb-actions">
        {game.phase === 'over' ? (
          <button type="button" className="btn btn-primary" onClick={() => start(options)}>
            もう一度あそぶ
          </button>
        ) : game.phase === 'roundOver' ? (
          <button type="button" className="btn btn-primary" onClick={() => act(nextRound(game))}>
            第{game.round + 1}回戦へ
          </button>
        ) : claimWait ? (
          <>
            {myClaim.pon && (
              <button type="button" className="btn btn-primary" onClick={() => onClaim('pon')}>
                ポン
              </button>
            )}
            {myClaim.chi && (
              <button type="button" className="btn btn-primary" onClick={() => onClaim('chi')}>
                チー
              </button>
            )}
            <button type="button" className="btn" onClick={() => onClaim('pass')}>
              取らない
            </button>
          </>
        ) : humanPlay ? (
          <>
            <button type="button" className="btn" onClick={onMeld} disabled={sel.length === 0}>
              組を出す
            </button>
            <button type="button" className="btn" onClick={onLayOff} disabled={sel.length !== 1}>
              付ける
            </button>
            <button type="button" className="btn btn-primary" onClick={onDiscard} disabled={sel.length !== 1}>
              捨てる
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onDraw} disabled={!humanDraw}>
            山札から引く
          </button>
        )}
      </div>

      <div className="sb-me">
        <span className={humanDraw || humanPlay ? 'sb-me-turn' : ''}>あなた {hand.length}枚</span>
        <span className="seg" role="group" aria-label="手札の並べ方">
          {(['rank', 'suit'] as SortMode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={m === sortMode ? 'active' : ''}
              aria-pressed={m === sortMode}
              onClick={() => setSortMode(m)}
            >
              {m === 'rank' ? '数字順' : 'マーク順'}
            </button>
          ))}
        </span>
      </div>

      <div className="sb-hand" aria-label="あなたの手札">
        {layout.groups.map((g, gi) => (
          <span key={`g${gi}`} className="sb-group" title="組にできる札">
            {g.map((c) => (
              <HandCard key={c.id} card={c} selected={sel.includes(c.id)} onClick={() => toggle(c)} />
            ))}
          </span>
        ))}
        {layout.rest.map((c) => (
          <HandCard key={c.id} card={c} selected={sel.includes(c.id)} onClick={() => toggle(c)} />
        ))}
      </div>

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p className="df-note">
          札は あなた → {cpuSeats.map((i) => names[i]).join(' → ')} の順に回ります。
          <strong>枠で囲まれた札は、そのまま組にできる組み合わせです。</strong>
          札を押して選び、「組を出す」「付ける」、最後に1枚「捨てる」。札を1枚選ぶと、付けられる組が光ります。
          7 は1枚でも組です（失点は{cardPoints({ id: -1, joker: false, suit: 'spade', rank: 7 })}点と重いので早めに出しましょう）。
        </p>
      </details>
    </div>
  );
}

function HandCard({ card, selected, onClick }: { card: SCard; selected: boolean; onClick: () => void }) {
  return (
    <span className="df-slot sb-slot">
      {card.joker ? (
        <JokerView selected={selected} onClick={onClick} />
      ) : (
        <CardView card={{ ...card, faceUp: true }} selected={selected} pressed={selected} onClick={onClick} />
      )}
    </span>
  );
}
