'use client';

/**
 * ミニ・クロスワードの画面。
 *
 * 仕様: docs/features/game-mini-crossword.md
 *
 * 盤・カギの番号・入力（ローマ字・かな）・ヒント・判定・日替わりは、すべて
 * `lib/crossword.ts`（純関数）が持つ。ここは**キー操作・タップと描画だけ**。
 *
 * - PC：物理キーボードのローマ字を自前で変換する（IME を通さない。`lib/romaji-input.ts`）。
 *   矢印で移動・Space でヨコ⇔タテ・Backspace で1字消す
 * - スマホ：画面のかなキーボード（`app/KanaKeyboard.tsx`。ことば当てと共有）。
 *   マスを2回タップでヨコ⇔タテ
 * - 印刷用の紙（`data-print="cw-sheet"`）は常に描いておき、画面では隠す（迷路と同じ作り）
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  backspace,
  cellChar,
  clueOf,
  CROSSWORD_EPOCH,
  DIR_LABEL,
  entriesOf,
  entryAt,
  initialState,
  isBlock,
  isSolved,
  LEVEL_LABEL,
  markLast,
  moveCursor,
  puzzleOf,
  recentDates,
  revealCell,
  revealWord,
  selectCell,
  shareText,
  shortDate,
  SIZE,
  streakDateFor,
  toggleDir,
  typeKana,
  typeRomaji,
  wrongCells,
  wrongMessage,
  type Dir,
  type PlayState,
  type Puzzle,
} from '@/lib/crossword';
import { PUZZLES } from '@/lib/crossword-puzzles';
import { currentStreak, localDateKey, nextStreak } from '@/lib/daily';
import { SITE_URL } from '@/lib/registry';
import { trackToolUse } from '@/lib/analytics';
import { formatTime, type Improved } from '@/lib/records';
import { BestBadge, RecordStrip, useRecords, useStopwatch } from '@/app/_records/Records';
import KanaKeyboard, { type FunctionKey } from '@/app/KanaKeyboard';

const GAME_ID = 'mini-crossword';
const URL = `${SITE_URL}/mini-crossword/`;
/** 連続記録を持つ区分（問題ごとの記録とは別に1つ） */
const DAILY_VARIANT = 'daily';
const FUNCTION_KEYS: readonly FunctionKey[] = ['゛', '゜', 'ー', '消す'];

interface Result {
  timeMs: number;
  improved: Improved;
  hinted: boolean;
  /** その日の問題をその日に解いたときだけ入る */
  streak?: number;
}

export default function Game() {
  /** 「今日」は端末のローカル日付。マウント後に決める（静的書き出しのHTMLに焼き付けない） */
  const [today, setToday] = useState('');
  const [playDate, setPlayDate] = useState('');
  const puzzle: Puzzle | null = useMemo(() => (playDate ? puzzleOf(playDate, PUZZLES) : null), [playDate]);
  const entries = useMemo(() => (puzzle ? entriesOf(puzzle.grid) : []), [puzzle]);

  const [play, setPlay] = useState<PlayState | null>(null);
  const [hints, setHints] = useState(0);
  const [wrong, setWrong] = useState<number[]>([]);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);

  const records = useRecords(GAME_ID);
  const timer = useStopwatch();
  const counted = useRef(false);
  const notified = useRef(false);

  useEffect(() => {
    const key = localDateKey();
    setToday(key);
    setPlayDate(key);
  }, []);

  // 問題が変わったら最初から
  useEffect(() => {
    setPlay(puzzle ? initialState(puzzle) : null);
    setHints(0);
    setWrong([]);
    setMessage('');
    setResult(null);
    setCopied(false);
    counted.current = false;
    notified.current = false;
    timer.reset();
    // timer は useMemo で固定されている
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puzzle]);

  const done = puzzle !== null && play !== null && isSolved(puzzle, play.cells);

  /** 盤を変える操作はすべてここを通す（1手目で計測と「プレイ数」を始める） */
  const act = useCallback(
    (fn: (s: PlayState, p: Puzzle) => PlayState, changesCells = true) => {
      if (!puzzle || done) return;
      if (changesCells) {
        if (!counted.current && puzzle) {
          counted.current = true;
          records.start(puzzle.id);
          trackToolUse(GAME_ID, 'start');
        }
        timer.begin();
        setWrong([]);
      }
      setPlay((s) => (s ? fn(s, puzzle) : s));
    },
    [puzzle, done, records, timer],
  );

  // クリアの記録
  useEffect(() => {
    if (!done || notified.current || !puzzle) return;
    notified.current = true;
    const timeMs = timer.stop();
    const hinted = hints > 0;
    const { improved } = records.finish({ outcome: 'win', timeMs, hints }, puzzle.id);
    const streakDate = streakDateFor(playDate, today);
    let streak: number | undefined;
    if (streakDate) {
      const daily = records.entry(DAILY_VARIANT);
      streak = nextStreak(daily.lastClearedOn, streakDate, daily.streak);
      records.finish({ clearedOn: streakDate }, DAILY_VARIANT);
    }
    setResult({ timeMs, improved, hinted, streak });
    setMessage('クリアしました。');
    trackToolUse(GAME_ID, hinted ? 'clear-hint' : 'clear');
  }, [done, puzzle, timer, hints, records, playDate, today]);

  // 物理キーボード（PC）。フォームの部品を触っているときは横取りしない
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
      const k = e.key;
      if (k === 'ArrowLeft') act((s, p) => moveCursor(s, p, 0, -1), false);
      else if (k === 'ArrowRight') act((s, p) => moveCursor(s, p, 0, 1), false);
      else if (k === 'ArrowUp') act((s, p) => moveCursor(s, p, -1, 0), false);
      else if (k === 'ArrowDown') act((s, p) => moveCursor(s, p, 1, 0), false);
      else if (k === ' ') act((s, p) => toggleDir(s, p), false);
      else if (k === 'Backspace' || k === 'Delete') act((s, p) => backspace(s, p));
      else if (/^[a-zA-Z'-]$/.test(k)) act((s, p) => typeRomaji(s, p, k));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act]);

  const onKana = useCallback((kana: string) => act((s, p) => typeKana(s, p, kana)), [act]);
  const onFunction = useCallback(
    (key: FunctionKey) => {
      if (key === '゛' || key === '゜') act((s, p) => markLast(s, p, key));
      else if (key === 'ー') act((s, p) => typeKana(s, p, 'ー'));
      else if (key === '消す') act((s, p) => backspace(s, p));
    },
    [act],
  );

  const applyHint = useCallback(
    (kind: 'cell' | 'check' | 'word') => {
      if (!puzzle || !play || done) return;
      setHints((h) => h + 1);
      trackToolUse(GAME_ID, `hint-${kind}`);
      if (kind === 'check') {
        const w = wrongCells(puzzle, play.cells);
        setWrong(w);
        setMessage(wrongMessage(puzzle, w));
        return;
      }
      act((s, p) => (kind === 'cell' ? revealCell(s, p) : revealWord(s, p)));
      setMessage(kind === 'cell' ? '1マスあけました。' : '1語あけました。');
    },
    [puzzle, play, done, act],
  );

  const restart = useCallback(() => {
    if (!puzzle) return;
    setPlay(initialState(puzzle));
    setHints(0);
    setWrong([]);
    setMessage('');
    setResult(null);
    counted.current = false;
    notified.current = false;
    timer.reset();
  }, [puzzle, timer]);

  const copyResult = useCallback(() => {
    if (!result) return;
    const text = shareText({ dateKey: playDate, timeMs: result.timeMs, hinted: result.hinted, url: URL });
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        trackToolUse(GAME_ID, 'copy-result');
      },
      () => setCopied(false),
    );
  }, [result, playDate]);

  const print = useCallback(() => {
    trackToolUse(GAME_ID, 'print');
    window.setTimeout(() => window.print(), 50);
  }, []);

  const current = play && puzzle ? entryAt(entries, play.cursor, play.dir) : undefined;
  const currentCells = new Set(current?.cells ?? []);
  const numbers = new Map<number, number>();
  for (const e of entries) numbers.set(e.cells[0], e.n);

  const dates = today ? recentDates(today) : [];
  const daily = records.entry(DAILY_VARIANT);
  const streakNow = today ? currentStreak(daily.lastClearedOn, today, daily.streak) : 0;
  const entry = puzzle ? records.entry(puzzle.id) : {};
  const beforeEpoch = today !== '' && today < CROSSWORD_EPOCH;

  const selectClue = (dir: Dir, n: number) => {
    const e = entries.find((x) => x.dir === dir && x.n === n);
    if (!e) return;
    act((s) => ({ ...selectCell(s, puzzle as Puzzle, e.cells[0]), dir }), false);
  };

  return (
    <div className="card cw-game">
      <div className="btn-row cw-top">
        <label className="cw-date">
          <select aria-label="問題の日付" value={playDate} onChange={(e) => setPlayDate(e.target.value)} disabled={!today}>
            {dates.map((d) => (
              <option key={d} value={d}>
                {shortDate(d)}
                {d === today ? '（今日）' : ''}
                {puzzleOf(d, PUZZLES) ? '' : '（準備中）'}
              </option>
            ))}
          </select>
        </label>
        <span className="cw-level">{puzzle ? LEVEL_LABEL[puzzle.level] : ''}</span>
        <span className="cw-time">⏱ {formatTime(result?.timeMs ?? timer.ms)}</span>
      </div>

      <RecordStrip
        items={[
          ...(streakNow > 0 ? [{ label: '連続', value: `${streakNow}日` }] : []),
          ...(entry.bestTimeMs
            ? [{ label: 'この問題のベスト', value: `${formatTime(entry.bestTimeMs)}${entry.hints ? '（ヒントあり）' : ''}` }]
            : []),
        ]}
      />

      {/* 今どのカギを解いているかを盤の上に1行で（高さは固定。画面の約束1） */}
      <p className="cw-current" aria-live="polite">
        {done ? (
          <span className="cw-clear">
            🎉 クリア！ {formatTime(result?.timeMs ?? 0)}
            {result?.hinted ? '（ヒントあり）' : ''}
            {result?.streak ? `　連続${result.streak}日` : ''}
            <BestBadge improved={result?.improved ?? null} />
          </span>
        ) : puzzle && current ? (
          <>
            <strong>
              {DIR_LABEL[current.dir]} {current.n}
            </strong>{' '}
            {clueOf(puzzle, current)}（{current.cells.length}文字）
          </>
        ) : playDate && !puzzle ? (
          '今日の問題は準備中です。過去の問題から遊べます。'
        ) : (
          ''
        )}
      </p>

      {puzzle && play ? (
        <div className="cw-board" role="grid" aria-label="クロスワードの盤">
          {Array.from({ length: SIZE * SIZE }, (_, i) => {
            if (isBlock(puzzle.grid, i)) return <div key={i} className="cw-cell block" aria-hidden="true" />;
            const isCursor = i === play.cursor && !done;
            const ch = play.cells[i];
            const bad = wrong.includes(i);
            const cls = [
              'cw-cell',
              currentCells.has(i) && !done ? 'word' : '',
              isCursor ? 'cursor' : '',
              bad ? 'wrong' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={i}
                type="button"
                className={cls}
                aria-label={`${Math.floor(i / SIZE) + 1}行${(i % SIZE) + 1}列 ${ch || '空'}${bad ? ' 違う' : ''}`}
                onClick={() => act((s, p) => selectCell(s, p, i), false)}
              >
                {numbers.has(i) && <span className="cw-num">{numbers.get(i)}</span>}
                <span className="cw-ch">{ch}</span>
                {isCursor && play.romaji.pending && !play.tentative && (
                  <span className="cw-pending">{play.romaji.pending}</span>
                )}
                {bad && <span className="cw-x" aria-hidden="true">×</span>}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="cw-board cw-empty">{beforeEpoch || !today ? '' : '準備中'}</div>
      )}

      <KanaKeyboard script="katakana" functionKeys={FUNCTION_KEYS} onKana={onKana} onFunction={onFunction} disabled={!puzzle || done} />

      <div className="btn-row cw-actions">
        <button type="button" className="btn" onClick={() => applyHint('cell')} disabled={!puzzle || done}>
          1マスあける
        </button>
        <button type="button" className="btn" onClick={() => applyHint('check')} disabled={!puzzle || done}>
          答え合わせ
        </button>
        <button type="button" className="btn" onClick={() => applyHint('word')} disabled={!puzzle || done}>
          1語あける
        </button>
        <button type="button" className="btn" onClick={restart} disabled={!puzzle}>
          最初から
        </button>
        <button type="button" className="btn" onClick={print} disabled={!puzzle}>
          印刷する
        </button>
      </div>

      {/* 答え合わせ・ヒントの読み上げ。枠は常に置いて高さを固定する */}
      <p className="cw-note" aria-live="polite">
        {message}
        {hints > 0 && !done ? `（ヒント${hints}回）` : ''}
      </p>

      {done && (
        <p className="cw-share">
          <button type="button" className="btn" onClick={copyResult}>
            {copied ? 'コピーしました' : '結果をコピー'}
          </button>
          <span className="cw-share-note">コピーする文面に答えは入りません。</span>
        </p>
      )}

      {puzzle && (
        <div className="cw-clues">
          {(['across', 'down'] as const).map((dir) => (
            <div key={dir}>
              <h3>{DIR_LABEL[dir]}のカギ</h3>
              <ol>
                {(dir === 'across' ? puzzle.across : puzzle.down).map((c) => {
                  const active = current?.dir === dir && current.n === c.n;
                  return (
                    <li key={c.n} className={active ? 'active' : ''}>
                      <button type="button" onClick={() => selectClue(dir, c.n)}>
                        <strong>{c.n}</strong> {c.clue}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      )}

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p>
          PCは<strong>ローマ字</strong>でそのまま打てます（日本語入力はオフのままで大丈夫です）。
          矢印キーで移動、<strong>Space でヨコ⇔タテ</strong>、Backspace で1字消します。
          スマホは下のかなキーボードで、行（あ・か・さ…）を選んでから字を選びます。
          マスを<strong>2回タップ</strong>するとヨコ⇔タテが切り替わります。
          小さい字は大きい字で書きます（キャ → キヤ）。ヒントを使っても連続記録は途切れません。
        </p>
      </details>

      {puzzle && <PrintSheet puzzle={puzzle} dateKey={playDate} />}
    </div>
  );
}

/** 印刷用の紙。A4 1枚に盤（空欄）とカギ、下に小さく天地逆の答え */
function PrintSheet({ puzzle, dateKey }: { puzzle: Puzzle; dateKey: string }) {
  const entries = entriesOf(puzzle.grid);
  const numbers = new Map<number, number>();
  for (const e of entries) numbers.set(e.cells[0], e.n);
  return (
    <div className="cw-sheet" data-print="cw-sheet" aria-hidden="true">
      <p className="cw-sheet-head">
        ミニ・クロスワード　{dateKey ? shortDate(dateKey) : ''}（{LEVEL_LABEL[puzzle.level]}）
        <span>なまえ（　　　　　　　　）</span>
      </p>
      <div className="cw-sheet-board">
        {Array.from({ length: SIZE * SIZE }, (_, i) => (
          <div key={i} className={isBlock(puzzle.grid, i) ? 'block' : ''}>
            {numbers.has(i) && <span>{numbers.get(i)}</span>}
          </div>
        ))}
      </div>
      <div className="cw-sheet-clues">
        {(['across', 'down'] as const).map((dir) => (
          <div key={dir}>
            <p className="cw-sheet-title">{DIR_LABEL[dir]}のカギ</p>
            <ol>
              {(dir === 'across' ? puzzle.across : puzzle.down).map((c) => (
                <li key={c.n}>
                  <strong>{c.n}</strong>　{c.clue}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      <p className="cw-sheet-note">小さい字は大きい字で書きます（キャ → キヤ）。「ー」も1マスです。</p>
      <div className="cw-sheet-answer">
        こたえ：
        {puzzle.grid.map((row, r) => (
          <span key={r}>{Array.from(row, (ch, c) => (ch === '#' ? '■' : cellChar(puzzle.grid, r * SIZE + c))).join('')}</span>
        ))}
      </div>
      <p className="cw-sheet-foot">{URL}</p>
    </div>
  );
}
