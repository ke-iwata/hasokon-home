'use client';

/**
 * ことばのなかま分けの画面。
 *
 * 仕様: docs/features/game-nakama-wake.md
 *
 * 判定（正解・おしい・同じ組み合わせ）・日替わり・共有文は `lib/nakama-wake.ts`（純関数）が持つ。
 * ここは**入力と描画だけ**。
 *
 * ## 高さを動かさない
 *
 * 盤は常に「4行」。解けたなかまは色の帯（1行）になり、残りのカードの行がそのぶん減るので、
 * 解いても盤の高さは変わらない。状態の行（`.nw-status`）は `height` で1行ぶんを確保する（画面の約束 1）。
 *
 * ## 「今日」は日本時間
 *
 * `jstDateKey()` を通す（端末のタイムゾーンによらず、日本時間の0時に替わる）。
 * 今日の問題はマウント後に決める（静的書き出しの HTML に焼き付けない）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EMPTY_STATE,
  MAX_MISTAKES,
  PICK,
  STAR_MARK,
  TIER_LABEL,
  TIER_ORDER,
  allWords,
  groupOf,
  isLost,
  isOver,
  isWon,
  jstDateKey,
  practiceDays,
  puzzleIndex,
  sanitizeState,
  shareText,
  shuffle,
  solvedInOrder,
  starOf,
  submit,
  unsolvedStars,
  type Group,
  type PlayState,
  type Puzzle,
  type Star,
  type Tier,
  type Word,
} from '@/lib/nakama-wake';
import { PUZZLES, PUZZLE_DAYS, PUZZLE_EPOCH } from '@/lib/nakama-wake-puzzles';
import { currentStreak } from '@/lib/daily';
import { browserStorage } from '@/lib/records';
import { SITE_URL } from '@/lib/registry';
import { trackToolUse } from '@/lib/analytics';
import { RecordStrip, useRecords } from '@/app/_records/Records';

const SLUG = 'nakama-wake';

type Mode = 'daily' | 'practice';
const MODE_LABEL: Record<Mode, string> = { daily: 'きょうの1問', practice: 'れんしゅう' };

/** きょうの1問の途中経過を置くキー（途中経過なので `lib/records.ts` とは別に持つ。答えは保存しない） */
const PROGRESS_KEY = 'nakama-wake:daily';

function readProgress(today: string, tier: Tier, p: Puzzle): PlayState {
  try {
    const raw = browserStorage()?.getItem(PROGRESS_KEY);
    if (!raw) return EMPTY_STATE;
    const data = JSON.parse(raw) as { dateKey?: string; tiers?: Partial<Record<Tier, unknown>> };
    if (data.dateKey !== today || !data.tiers) return EMPTY_STATE;
    return sanitizeState(p, data.tiers[tier]);
  } catch {
    return EMPTY_STATE;
  }
}

function writeProgress(today: string, tier: Tier, s: PlayState): void {
  try {
    const storage = browserStorage();
    if (!storage) return;
    let tiers: Partial<Record<Tier, unknown>> = {};
    const raw = storage.getItem(PROGRESS_KEY);
    if (raw) {
      const data = JSON.parse(raw) as { dateKey?: string; tiers?: Partial<Record<Tier, unknown>> };
      if (data.dateKey === today && data.tiers) tiers = data.tiers;
    }
    tiers[tier] = { guesses: s.guesses };
    storage.setItem(PROGRESS_KEY, JSON.stringify({ dateKey: today, tiers }));
  } catch {
    // 保存できない環境（プライベートブラウズなど）でも遊べる
  }
}

function puzzleFor(tier: Tier, dateKey: string): Puzzle {
  return PUZZLES[tier][puzzleIndex(dateKey, PUZZLE_EPOCH, PUZZLE_DAYS)];
}

function shortDate(key: string): string {
  return `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
}

/** カードの中身。こどもの段は漢字の語によみを添える */
function Label({ word, tier }: { word: Word; tier: Tier }) {
  // 文字の大きさは CSS が カードの幅 ÷ 字数 で決める（12〜18px。`.nw-label`）。
  // 390px 幅では lib の fontSizeFor と同じ値になる
  const chars = [...word.text].length;
  const style = { '--nw-chars': chars } as React.CSSProperties;
  if (tier === 'kodomo' && word.yomi !== word.text && /[一-鿿]/u.test(word.text)) {
    return (
      <ruby className="nw-label" style={style}>
        {word.text}
        <rt>{word.yomi}</rt>
      </ruby>
    );
  }
  return (
    <span className="nw-label" style={style}>
      {word.text}
    </span>
  );
}

function Band({ group, opened }: { group: Group; opened?: boolean }) {
  return (
    <div className={`nw-band nw-s${group.star}${opened ? ' nw-band-opened' : ''}`}>
      <span className="nw-band-name">
        <span className="nw-band-star">★{group.star}</span> {group.name}
      </span>
      <span className="nw-band-words">{group.words.map((w) => w.text).join('・')}</span>
    </div>
  );
}

export default function Game() {
  const [mode, setMode] = useState<Mode>('daily');
  const [tier, setTier] = useState<Tier>('kodomo');
  const [today, setToday] = useState('');
  const [day, setDay] = useState('');
  const [state, setState] = useState<PlayState>(EMPTY_STATE);
  const [order, setOrder] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [focus, setFocus] = useState(0);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const records = useRecords(SLUG);
  const variant = `${mode}-${tier}`;
  const entry = records.entry(variant);
  const perfect = records.entry(`${variant}-perfect`);

  const puzzle = useMemo(() => (day ? puzzleFor(tier, day) : null), [tier, day]);
  const pastDays = useMemo(() => (today ? practiceDays(today, PUZZLE_EPOCH, PUZZLE_DAYS) : []), [today]);

  /** 問題を出す。きょうの1問は保存してある途中経過から戻す */
  const load = useCallback((nextMode: Mode, nextTier: Tier, dateKey: string, todayKey: string) => {
    setNote('');
    setCopied(false);
    setSelected([]);
    setFocus(0);
    setDay(dateKey);
    if (!dateKey) {
      setState(EMPTY_STATE);
      setOrder([]);
      return;
    }
    const p = puzzleFor(nextTier, dateKey);
    setState(nextMode === 'daily' ? readProgress(todayKey, nextTier, p) : EMPTY_STATE);
    setOrder(shuffle(allWords(p).map((w) => w.text), Math.random));
  }, []);

  useEffect(() => {
    const key = jstDateKey();
    setToday(key);
    load('daily', 'kodomo', key, key);
  }, [load]);

  const over = isOver(state);
  const won = isWon(state);
  const remaining = puzzle ? order.filter((t) => !state.solved.includes(starOf(puzzle, t) as Star)) : [];
  const wordOf = (t: string) => (puzzle ? allWords(puzzle).find((w) => w.text === t) : undefined);

  const toggle = (t: string) => {
    if (over) return;
    setNote('');
    setSelected((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length >= PICK ? cur : [...cur, t]));
  };

  const decide = () => {
    if (!puzzle || over || selected.length !== PICK) return;
    const first = state.guesses.length === 0;
    const r = submit(puzzle, state, selected);
    if (r.verdict === 'invalid') return;
    if (r.verdict === 'repeat') {
      setNote('さっきと同じ組み合わせです（まちがいには数えません）');
      return;
    }
    if (first) {
      records.start(variant);
      trackToolUse(SLUG, `start-${mode}-${tier}`);
    }
    setState(r.state);
    if (mode === 'daily') writeProgress(today, tier, r.state);
    if (r.verdict === 'correct' && r.star) {
      setSelected([]);
      setFocus(0);
      setNote(`正解！ ★${r.star}「${groupOf(puzzle, r.star).name}」`);
    } else if (r.verdict === 'one-away') setNote('おしい！ 3つは同じなかまです');
    else setNote('ちがいます');

    if (isOver(r.state)) {
      const ok = isWon(r.state);
      setSelected([]);
      setNote(ok ? (r.state.mistakes === 0 ? 'ぜんぶ正解！ まちがい0回' : `ぜんぶ正解！ まちがい${r.state.mistakes}回`) : 'ここまで。残りのなかまを開きました');
      records.finish(ok ? { outcome: 'win', ...(mode === 'daily' ? { clearedOn: today } : {}) } : { outcome: 'loss' }, variant);
      if (ok && r.state.mistakes === 0) records.finish({ outcome: 'win' }, `${variant}-perfect`);
      trackToolUse(SLUG, `end-${mode}-${tier}-${ok ? 'clear' : 'over'}-m${r.state.mistakes}`);
    }
  };

  const reshuffle = () => {
    setOrder((cur) => shuffle(cur, Math.random));
    setFocus(0);
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    if (m === 'daily') load(m, tier, today, today);
    else load(m, tier, pastDays[0] ?? '', today);
  };

  const switchTier = (t: Tier) => {
    setTier(t);
    load(mode, t, mode === 'daily' ? today : (pastDays[0] ?? ''), today);
  };

  const pickDay = (key: string) => load('practice', tier, key, today);

  const copyResult = () => {
    if (!puzzle) return;
    const text = shareText({ dateKey: today, tier, puzzle, state, url: `${SITE_URL}/${SLUG}/` });
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        trackToolUse(SLUG, 'copy-result');
      },
      () => setCopied(false),
    );
  };

  /** キーボード：矢印で移動・スペースで選ぶ・Enter で決定 */
  const onKey = (e: React.KeyboardEvent) => {
    const n = remaining.length;
    if (n === 0) return;
    const cols = 4;
    let next = focus;
    if (e.key === 'ArrowRight') next = Math.min(n - 1, focus + 1);
    else if (e.key === 'ArrowLeft') next = Math.max(0, focus - 1);
    else if (e.key === 'ArrowDown') next = Math.min(n - 1, focus + cols);
    else if (e.key === 'ArrowUp') next = Math.max(0, focus - cols);
    else if (e.key === 'Enter') {
      e.preventDefault();
      decide();
      return;
    } else return;
    e.preventDefault();
    setFocus(next);
    cardRefs.current[next]?.focus();
  };

  const streakNow = mode === 'daily' ? currentStreak(entry.lastClearedOn, today, entry.streak) : 0;
  const recordItems = [
    ...(streakNow > 0 ? [{ label: '連続', value: `${streakNow}日` }] : []),
    ...(entry.wins ? [{ label: '全問正解', value: `${entry.wins}回` }] : []),
    ...(perfect.wins ? [{ label: 'まちがい0', value: `${perfect.wins}回` }] : []),
  ];

  const solvedGroups = puzzle ? state.solved.map((s) => groupOf(puzzle, s)) : [];
  const openedGroups = puzzle && isLost(state) ? unsolvedStars(state).map((s) => groupOf(puzzle, s)) : [];

  let status: React.ReactNode = note;
  if (!note) {
    if (!puzzle) status = mode === 'practice' && today ? 'れんしゅうの問題は、きょうの1問が始まった次の日から遊べます' : '準備しています…';
    else status = `4つ選んで「これで決定」（${selected.length}/${PICK}）`;
  }

  return (
    <div className="card nw-game">
      <div className="btn-row nw-modes">
        <div className="seg" role="group" aria-label="モード">
          {(['daily', 'practice'] as const).map((m) => (
            <button key={m} type="button" className={m === mode ? 'active' : ''} aria-pressed={m === mode} onClick={() => switchMode(m)}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="段">
          {TIER_ORDER.map((t) => (
            <button key={t} type="button" className={t === tier ? 'active' : ''} aria-pressed={t === tier} onClick={() => switchTier(t)}>
              {TIER_LABEL[t]}
            </button>
          ))}
        </div>
        {mode === 'practice' && (
          <select className="nw-day" aria-label="遊ぶ日" value={day} disabled={pastDays.length === 0} onChange={(e) => pickDay(e.target.value)}>
            {pastDays.length === 0 && <option value="">まだありません</option>}
            {pastDays.map((k) => (
              <option key={k} value={k}>
                {shortDate(k)} の問題
              </option>
            ))}
          </select>
        )}
      </div>

      <RecordStrip items={recordItems} />

      <div className="nw-board" role="group" aria-label="なかま分けの盤" onKeyDown={onKey}>
        {solvedGroups.map((grp) => (
          <Band key={grp.star} group={grp} />
        ))}
        {openedGroups.map((grp) => (
          <Band key={grp.star} group={grp} opened />
        ))}
        {!over && (
          <div className="nw-cards" role="group" aria-label="ことばのカード（矢印で移動・スペースで選ぶ・Enter で決定）">
            {(remaining.length ? remaining : Array.from({ length: 16 }, (_, i) => `__${i}`)).map((t, i) => {
              const w = wordOf(t);
              const on = selected.includes(t);
              return (
                <button
                  key={t}
                  ref={(el) => {
                    cardRefs.current[i] = el;
                  }}
                  type="button"
                  className={`nw-card${on ? ' nw-card-on' : ''}`}
                  aria-pressed={on}
                  tabIndex={i === focus ? 0 : -1}
                  disabled={!w}
                  onFocus={() => setFocus(i)}
                  onClick={() => w && toggle(t)}
                >
                  {w ? <Label word={w} tier={tier} /> : ''}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="nw-status" aria-live="polite">
        {status}
      </div>

      <div className="nw-life" aria-label={`まちがえてよい残り ${MAX_MISTAKES - state.mistakes} 回`}>
        まちがい残り{' '}
        <span aria-hidden="true">{'●'.repeat(MAX_MISTAKES - state.mistakes)}{'○'.repeat(state.mistakes)}</span>
      </div>

      <div className="btn-row nw-actions">
        {over ? (
          <>
            {mode === 'daily' ? (
              <>
                <button type="button" className="btn btn-primary" onClick={copyResult}>
                  {copied ? 'コピーしました' : '結果をコピー'}
                </button>
                <button type="button" className="btn" onClick={() => switchMode('practice')}>
                  れんしゅうへ
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => day && pickDay(day)}>
                もう一度
              </button>
            )}
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={reshuffle} disabled={!puzzle}>
              シャッフル
            </button>
            <button type="button" className="btn" onClick={() => setSelected([])} disabled={selected.length === 0}>
              選択を外す
            </button>
            <button type="button" className="btn btn-primary" onClick={decide} disabled={selected.length !== PICK}>
              これで決定
            </button>
          </>
        )}
      </div>

      <div className="nw-result" aria-live="polite">
        {puzzle && over ? (
          <p>
            {won ? `まちがい${state.mistakes}回でクリア。` : `${state.solved.length}つのなかまを見つけました。`}
            解いた順：{state.solved.length ? state.solved.map((s) => `★${s}`).join('→') : 'なし'}
            {won && solvedInOrder(state) ? '（易しい順にそろいました）' : ''}
          </p>
        ) : (
          <p className="nw-result-empty">なかまは易しい順に ★1（{STAR_MARK[1]}）〜★4（{STAR_MARK[4]}）です。</p>
        )}
      </div>

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p>
          16個のことばから、同じなかまだと思う4つを選んで「これで決定」を押します。合っていれば、そのなかまが色の帯にまとまり、
          なかまの名前が出ます。4つのうち3つが同じなかまなら「おしい！」と出ます。まちがいは4回まで。
          同じ組み合わせをもう一度出しても、まちがいには数えません。キーボードでは矢印で移動、スペースで選ぶ、Enter で決定です。
        </p>
      </details>
    </div>
  );
}
