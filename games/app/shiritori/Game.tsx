'use client';

/**
 * しりとりの画面。
 *
 * 仕様: docs/features/game-shiritori.md
 *
 * 判定（`judge`）・頭の字（`lastKana`）・CPU・ヒント・時計・声の選び方は、すべて `lib/shiritori.ts`（純関数）。
 * ここは**入力と描画だけ**を持つ。
 *
 * - ことばの一覧（`lib/shiritori-words.ts`）は**遅延読み込み**。ページを開いた時点では読まず、
 *   「はじめる」か、しばりを触ったとき（語数を出すため）に `import()` する
 * - IME の変換を確定する Enter では決定しない（`isSubmitKey`）
 * - スマホでは入力欄に自動でフォーカスしない（キーボードが頭の字を隠すため）
 * - 時計は `performance.now()` の差で数え、裏のタブ・CPU の番・OK の確認中は止める
 * - 打ったことばはどこにも送らない。GA4 にはモード・つよさ・勝敗・往復数だけ
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildDictionary,
  clockExpired,
  clockPause,
  clockRemaining,
  clockRun,
  countForShibari,
  cpuMove,
  CPU_LEVEL_LABEL,
  CPU_LEVELS,
  DAKUTEN_LABEL,
  DEFAULT_RULES,
  endsWithN,
  FEW_WORDS,
  FIRST_WORD,
  HINT_NONE,
  hintWord,
  isSubmitKey,
  judge,
  lastKana,
  LENGTH_LABEL,
  longestWord,
  LONG_VOWEL_LABEL,
  loseMessage,
  maskedHint,
  newClock,
  pickVoice,
  retryMessage,
  roundsOf,
  rulesLine,
  shareText,
  SMALL_KANA_LABEL,
  THEME_LABEL,
  THEMES,
  TIME_LIMITS,
  type Clock,
  type CpuLevel,
  type DakutenRule,
  type Dictionary,
  type LengthRule,
  type LongVowelRule,
  type LoseReason,
  type Rules,
  type Shibari,
  type SmallKanaRule,
  type Theme,
  type TimeLimit,
} from '@/lib/shiritori';
import { SITE_URL } from '@/lib/registry';
import { trackToolUse } from '@/lib/analytics';
import { BestBadge, RecordStrip, useRecords } from '@/app/_records/Records';
import type { Improved } from '@/lib/records';

/** CPU が考える間（ms） */
const CPU_DELAY_MS = 900;

type Mode = 'cpu' | 'party';
/** 局面。表示の出し分けはこれで決める（画面の約束 7） */
type Phase = 'setup' | 'loading' | 'playing' | 'confirm' | 'cpu' | 'over';

interface Move {
  word: string;
  /** 言った人（-1 は最初の「しりとり」。CPU 対戦では 0 があなた、1 が CPU） */
  by: number;
}

interface Result {
  /** 負けた人（CPU 対戦で 1 なら CPU の負け＝あなたの勝ち） */
  loser: number;
  reason: LoseReason;
  word?: string;
  /** よわい CPU がうっかり「ん」で負けたとき */
  blunder?: boolean;
}

let dictPromise: Promise<Dictionary> | null = null;
function loadDictionary(): Promise<Dictionary> {
  if (!dictPromise) {
    dictPromise = import('@/lib/shiritori-words').then((m) => buildDictionary(m.WORDS));
  }
  return dictPromise;
}

function SegRow<T extends string | number>({
  label,
  options,
  value,
  onChange,
  render,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  render: (v: T) => string;
}) {
  return (
    <div className="st-row">
      <span className="st-label">{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o)}
            type="button"
            className={o === value ? 'active' : ''}
            aria-pressed={o === value}
            onClick={() => onChange(o)}
          >
            {render(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Game() {
  // ---- 設定 ----
  const [mode, setMode] = useState<Mode>('cpu');
  const [level, setLevel] = useState<CpuLevel>('weak');
  const [playerCount, setPlayerCount] = useState(2);
  /** 「みんなで」の名前。端末に保存しない（画面を閉じたら消える） */
  const [names, setNames] = useState<string[]>(['', '', '', '']);
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [lengthRule, setLengthRule] = useState<LengthRule>('any');
  const [limit, setLimit] = useState<TimeLimit>(0);
  const [speakOn, setSpeakOn] = useState(false);
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);

  // ---- 対戦 ----
  const [dict, setDict] = useState<Dictionary | null>(null);
  const [phase, setPhase] = useState<Phase>('setup');
  const [chain, setChain] = useState<Move[]>([]);
  const [turn, setTurn] = useState(0);
  const [input, setInput] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<{ word: string; endsWithN: boolean } | null>(null);
  const [hint, setHint] = useState<{ word: string; full: boolean } | null>(null);
  const [hintNone, setHintNone] = useState(false);
  const [shownHints, setShownHints] = useState<Set<string>>(new Set());
  const [hintsUsed, setHintsUsed] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [improved, setImproved] = useState<Improved | null>(null);
  const [copied, setCopied] = useState(false);

  // ---- 時計 ----
  const [clock, setClock] = useState<Clock>(newClock(0));
  const [now, setNow] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const cpuTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const records = useRecords('shiritori');

  const shibari: Shibari = useMemo(() => ({ theme, length: lengthRule }), [theme, lengthRule]);
  const used = useMemo(() => new Set(chain.map((m) => m.word)), [chain]);
  const head = chain.length > 0 ? lastKana(chain[chain.length - 1].word, rules) : 'り';
  const players = mode === 'cpu' ? 2 : playerCount;

  const nameOf = useCallback(
    (i: number): string => {
      if (mode === 'cpu') return i === 0 ? 'あなた' : 'CPU';
      return names[i].trim() || `${i + 1}人目`;
    },
    [mode, names],
  );

  // ---- 読み上げの声（端末内の日本語の声だけ。getVoices は最初は空のことがある） ----
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const update = () => setVoice(pickVoice(synth.getVoices()));
    update();
    synth.addEventListener('voiceschanged', update);
    return () => synth.removeEventListener('voiceschanged', update);
  }, []);

  const speak = useCallback(
    (word: string) => {
      if (!speakOn || !voice) return;
      try {
        const u = new SpeechSynthesisUtterance(word);
        u.voice = voice;
        u.lang = voice.lang;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch {
        // 読み上げはおまけ。失敗してもゲームは続ける
      }
    },
    [speakOn, voice],
  );

  // ---- しばりを触ったら一覧を読む（語数を出すため） ----
  const ensureDict = useCallback(() => {
    if (dict) return Promise.resolve(dict);
    return loadDictionary().then((d) => {
      setDict(d);
      return d;
    });
  }, [dict]);

  const shibariCount = dict ? countForShibari(dict, shibari) : null;
  const shibariActive = theme !== null || lengthRule !== 'any';

  // ---- 時計：裏のタブで止める ----
  const timed = limit > 0;
  const clockLive = timed && phase === 'playing';

  useEffect(() => {
    if (!clockLive) return;
    const onVis = () => {
      const t = performance.now();
      setClock((c) => (document.visibilityState === 'hidden' ? clockPause(c, t) : clockRun(c, t)));
      setNow(t);
    };
    document.addEventListener('visibilitychange', onVis);
    const id = window.setInterval(() => setNow(performance.now()), 200);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.clearInterval(id);
    };
  }, [clockLive]);

  /** 人の番を始める（時計を新しくして動かす） */
  const startHumanTurn = useCallback(() => {
    const t = performance.now();
    const c = newClock(limit);
    setClock(document.visibilityState === 'hidden' ? c : clockRun(c, t));
    setNow(t);
    setHint(null);
    setHintNone(false);
    setPhase('playing');
  }, [limit]);

  // ---- 終局 ----
  const finish = useCallback(
    (res: Result, finalChain: Move[]) => {
      if (cpuTimer.current) clearTimeout(cpuTimer.current);
      setResult(res);
      setPhase('over');
      setPending(null);
      const rounds = roundsOf(finalChain.length);
      if (mode === 'cpu') {
        const won = res.loser === 1;
        const next = records.finish({ outcome: won ? 'win' : 'loss', score: rounds }, level);
        setImproved(next.improved);
        trackToolUse('shiritori', won ? `win_${level}` : `lose_${level}`);
      } else {
        trackToolUse('shiritori', 'party_end');
      }
    },
    [mode, level, records],
  );

  // 時間切れ
  useEffect(() => {
    if (!clockLive) return;
    if (clockExpired(clock, now)) finish({ loser: turn, reason: 'timeout' }, chain);
  }, [clockLive, clock, now, turn, chain, finish]);

  // ---- 進行 ----
  const begin = useCallback(async () => {
    setPhase('loading');
    const d = await ensureDict();
    void d;
    const start: Move[] = [{ word: FIRST_WORD, by: -1 }];
    setChain(start);
    setTurn(0);
    setInput('');
    setMessage('');
    setPending(null);
    setResult(null);
    setImproved(null);
    setCopied(false);
    setShownHints(new Set());
    setHintsUsed(0);
    if (mode === 'cpu') {
      records.start(level);
      trackToolUse('shiritori', `start_cpu_${level}`);
    } else {
      trackToolUse('shiritori', `start_party_${playerCount}`);
    }
    startHumanTurn();
  }, [ensureDict, mode, level, playerCount, records, startHumanTurn]);

  // 人の番になったら、パソコンだけ入力欄にフォーカス（スマホはキーボードが盤を隠すので自動で出さない）
  useEffect(() => {
    if (phase !== 'playing') return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches) {
      inputRef.current?.focus();
    }
  }, [phase, turn]);

  const runCpu = useCallback(
    (afterChain: Move[]) => {
      if (!dict) return;
      setPhase('cpu');
      cpuTimer.current = setTimeout(() => {
        const h = lastKana(afterChain[afterChain.length - 1].word, rules);
        const usedNow = new Set(afterChain.map((m) => m.word));
        const m = cpuMove({ dict, rules, shibari, head: h, used: usedNow }, level, Math.random);
        if (m.kind === 'giveUp') {
          setMessage('CPU「まいった！」');
          finish({ loser: 1, reason: 'giveUp' }, afterChain);
          return;
        }
        const next = [...afterChain, { word: m.word, by: 1 }];
        setChain(next);
        speak(m.word);
        if (endsWithN(m.word, rules)) {
          setMessage(m.blunder ? 'あっ、「ん」がついちゃった！' : loseMessage('n'));
          finish({ loser: 1, reason: 'n', word: m.word, blunder: m.blunder }, next);
          return;
        }
        setMessage('');
        setTurn(0);
        startHumanTurn();
      }, CPU_DELAY_MS);
    },
    [dict, rules, shibari, level, speak, finish, startHumanTurn],
  );

  useEffect(
    () => () => {
      if (cpuTimer.current) clearTimeout(cpuTimer.current);
    },
    [],
  );

  /** ことばが通ったあと */
  const advance = useCallback(
    (word: string) => {
      const next = [...chain, { word, by: turn }];
      setChain(next);
      setInput('');
      setMessage('');
      if (mode === 'cpu') {
        runCpu(next);
      } else {
        setTurn((turn + 1) % players);
        startHumanTurn();
      }
    },
    [chain, turn, mode, players, runCpu, startHumanTurn],
  );

  const submit = useCallback(
    (accepted = false, forced?: string) => {
      if (!dict) return;
      if (phase !== 'playing' && !(accepted && phase === 'confirm')) return;
      const text = forced ?? input;
      const ctx = { dict, rules, shibari, head, used, accepted };
      const j = judge(text, ctx);
      if (j.kind === 'retry') {
        if (mode === 'party' && (j.reason === 'notInList' || j.reason === 'theme')) {
          // 「みんなが OK なら続ける」の確認。確認中は時計を止める
          setClock((c) => clockPause(c, performance.now()));
          setPending({ word: j.word, endsWithN: j.endsWithN });
          setMessage(retryMessage(j, ctx));
          setPhase('confirm');
          return;
        }
        setMessage(retryMessage(j, ctx));
        return;
      }
      if (j.kind === 'lose') {
        const next = [...chain, { word: j.word, by: turn }];
        setMessage(loseMessage(j.reason, j.word));
        if (j.reason === 'n') setChain(next);
        finish({ loser: turn, reason: j.reason, word: j.word }, j.reason === 'n' ? next : chain);
        return;
      }
      setPending(null);
      advance(j.word);
    },
    [dict, phase, input, rules, shibari, head, used, mode, chain, turn, finish, advance],
  );

  const acceptPending = useCallback(() => {
    if (!pending) return;
    submit(true, pending.word);
  }, [pending, submit]);

  const rejectPending = useCallback(() => {
    setPending(null);
    setMessage('言い直してね');
    setClock((c) => clockRun(c, performance.now()));
    setPhase('playing');
  }, []);

  const giveUp = useCallback(() => {
    if (phase !== 'playing' && phase !== 'confirm') return;
    setMessage(`${nameOf(turn)}「まいった」`);
    finish({ loser: turn, reason: 'giveUp' }, chain);
  }, [phase, nameOf, turn, finish, chain]);

  const showHint = useCallback(() => {
    if (!dict || phase !== 'playing') return;
    if (hint && !hint.full) {
      setHint({ ...hint, full: true });
      return;
    }
    const word = hintWord({ dict, rules, shibari, head, used }, shownHints, Math.random);
    if (!word) {
      // 見つからないときは回数に数えない
      setHint(null);
      setHintNone(true);
      return;
    }
    setHintNone(false);
    setShownHints(new Set([...shownHints, word]));
    setHintsUsed((n) => n + 1);
    setHint({ word, full: false });
  }, [dict, phase, hint, rules, shibari, head, used, shownHints]);

  const backToSetup = useCallback(() => {
    if (cpuTimer.current) clearTimeout(cpuTimer.current);
    setPhase('setup');
    setChain([]);
    setResult(null);
    setMessage('');
  }, []);

  // ---- 共有 ----
  const share = useCallback(() => {
    if (!result) return;
    const text = shareText({
      mode,
      level,
      won: result.loser === 1,
      rounds: roundsOf(chain.length),
      words: chain.length - 1,
      url: `${SITE_URL}/shiritori/`,
    });
    navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }, [result, mode, level, chain]);

  // ---- 記録の帯（CPU 対戦だけ。つよさ別） ----
  const entry = records.entry(level);
  const recItems =
    mode === 'cpu' && records.ready && (entry.plays ?? 0) > 0
      ? [
          { label: `${CPU_LEVEL_LABEL[level]}に勝った`, value: `${entry.wins ?? 0}回` },
          { label: '最長', value: `${entry.bestScore ?? 0}往復` },
        ]
      : [];

  const remainingSec = timed ? Math.ceil(clockRemaining(clock, now) / 1000) : null;
  const recent = chain.slice(-3);
  const older = chain.slice(0, -3);
  const accepting = phase === 'playing';
  const longest = longestWord(chain.map((m) => m.word));

  // ======================================================================
  // 設定の画面
  // ======================================================================
  if (phase === 'setup' || phase === 'loading') {
    return (
      <div className="card st-game">
        <RecordStrip items={recItems} />
        <SegRow<Mode>
          label="モード"
          options={['cpu', 'party']}
          value={mode}
          onChange={setMode}
          render={(m) => (m === 'cpu' ? 'CPU と対戦' : 'みんなで')}
        />
        {mode === 'cpu' ? (
          <SegRow<CpuLevel>
            label="つよさ"
            options={CPU_LEVELS}
            value={level}
            onChange={setLevel}
            render={(l) => CPU_LEVEL_LABEL[l]}
          />
        ) : (
          <>
            <SegRow<number>
              label="人数"
              options={[2, 3, 4]}
              value={playerCount}
              onChange={setPlayerCount}
              render={(n) => `${n}人`}
            />
            <div className="st-names">
              {Array.from({ length: playerCount }, (_, i) => (
                <input
                  key={i}
                  type="text"
                  className="st-name"
                  maxLength={8}
                  placeholder={`${i + 1}人目`}
                  aria-label={`${i + 1}人目の名前`}
                  value={names[i]}
                  onChange={(e) => {
                    const v = [...names];
                    v[i] = e.target.value;
                    setNames(v);
                  }}
                />
              ))}
            </div>
          </>
        )}

        <div className="st-row">
          <label className="st-label" htmlFor="st-theme">
            テーマ
          </label>
          <select
            id="st-theme"
            className="st-select"
            value={theme ?? ''}
            onFocus={() => void ensureDict()}
            onChange={(e) => {
              setTheme((e.target.value || null) as Theme | null);
              void ensureDict();
            }}
          >
            <option value="">しばりなし</option>
            {THEMES.map((t) => (
              <option key={t} value={t}>
                {THEME_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <SegRow<LengthRule>
          label="文字数"
          options={['any', 'three', 'fourPlus']}
          value={lengthRule}
          onChange={(v) => {
            setLengthRule(v);
            void ensureDict();
          }}
          render={(v) => LENGTH_LABEL[v]}
        />
        <p className="st-note" aria-live="polite">
          {shibariActive && shibariCount !== null
            ? `このしばりのことば：約 ${shibariCount} 語${shibariCount < FEW_WORDS ? '。すぐ終わるかもしれません' : ''}`
            : '\u00a0'}
        </p>
        <SegRow<TimeLimit>
          label="制限時間"
          options={TIME_LIMITS}
          value={limit}
          onChange={setLimit}
          render={(t) => (t === 0 ? 'なし' : t === 10 ? '10秒（パソコン向け）' : `${t}秒`)}
        />
        {voice && mode === 'cpu' ? (
          <SegRow<'off' | 'on'>
            label="読み上げ"
            options={['off', 'on']}
            value={speakOn ? 'on' : 'off'}
            onChange={(v) => setSpeakOn(v === 'on')}
            render={(v) => (v === 'on' ? 'オン' : 'オフ')}
          />
        ) : null}

        <details className="st-rules">
          <summary>ルール（{rulesLine(rules)}）</summary>
          <SegRow<LongVowelRule>
            label="「ー」で終わるとき"
            options={['skip', 'vowel']}
            value={rules.longVowel}
            onChange={(v) => setRules({ ...rules, longVowel: v })}
            render={(v) => LONG_VOWEL_LABEL[v]}
          />
          <SegRow<SmallKanaRule>
            label="小さいかなで終わるとき"
            options={['large', 'pair']}
            value={rules.smallKana}
            onChange={(v) => setRules({ ...rules, smallKana: v })}
            render={(v) => SMALL_KANA_LABEL[v]}
          />
          <SegRow<DakutenRule>
            label="濁点・半濁点"
            options={['keep', 'loose']}
            value={rules.dakuten}
            onChange={(v) => setRules({ ...rules, dakuten: v })}
            render={(v) => DAKUTEN_LABEL[v]}
          />
          <p className="st-note">「ぢ」「づ」は、いつも「じ」「ず」と同じにします。</p>
        </details>

        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => void begin()} disabled={phase === 'loading'}>
            {phase === 'loading' ? 'ことばを読みこみ中…' : 'はじめる'}
          </button>
        </div>
      </div>
    );
  }

  // ======================================================================
  // 対戦・結果の画面
  // ======================================================================
  const over = phase === 'over' && result;
  const won = over && mode === 'cpu' ? result.loser === 1 : false;
  const turnLabel =
    phase === 'cpu' ? 'CPU が考えています…' : phase === 'over' ? 'おしまい' : `${nameOf(turn)}の番`;

  return (
    <div className="card st-game">
      <RecordStrip items={recItems} />
      <div className="st-status">
        <span>{turnLabel}</span>
        <span>
          {mode === 'cpu' ? `CPU（${CPU_LEVEL_LABEL[level]}）` : `${players}人`}
          {theme ? `・${THEME_LABEL[theme]}` : ''}
          {lengthRule !== 'any' ? `・${LENGTH_LABEL[lengthRule]}` : ''}
          {remainingSec !== null && phase === 'playing' ? (
            <strong className={remainingSec <= 5 ? 'st-time st-time-low' : 'st-time'}>　のこり {remainingSec}秒</strong>
          ) : null}
        </span>
      </div>

      {older.length > 0 ? (
        <details className="st-older">
          <summary>それまでのことば（{older.length}）</summary>
          <p>{older.map((m) => m.word).join(' → ')}</p>
        </details>
      ) : (
        <div className="st-older st-older-empty" aria-hidden="true" />
      )}

      <ol className="st-recent" aria-label="直前のことば">
        {Array.from({ length: 3 }, (_, i) => {
          const m = recent[i - (3 - recent.length)];
          return (
            <li key={i} className={m ? (m.by === 1 && mode === 'cpu' ? 'st-cpu' : '') : 'st-empty'}>
              {m ? (
                <>
                  <span className="st-who">{m.by < 0 ? 'はじめ' : nameOf(m.by)}</span>
                  <span className="st-word">{m.word}</span>
                </>
              ) : (
                '\u00a0'
              )}
            </li>
          );
        })}
      </ol>

      <div className="st-head" aria-live="polite">
        {over ? (
          <span className="st-head-result">
            {mode === 'cpu' ? (won ? 'あなたの勝ち！' : 'CPU の勝ち') : `${nameOf(result.loser)}の負け`}
          </span>
        ) : (
          <>
            <span className="st-head-char">{head}</span>
            <span className="st-head-text">ではじまることば</span>
          </>
        )}
      </div>

      <p className="st-message" role="status">
        {message || '\u00a0'}
      </p>

      {over ? (
        <div className="st-result">
          <p>
            {roundsOf(chain.length)} 往復（{chain.length - 1} ことば）
            {longest ? `・一番長かったことば「${longest}」` : ''}
            {mode === 'cpu' ? `・ヒント ${hintsUsed} 回` : ''}
            {won ? <BestBadge improved={improved} /> : null}
          </p>
          <p className="st-note">{rulesLine(rules)}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={() => void begin()}>
              もう一度
            </button>
            <button type="button" className="btn" onClick={backToSetup}>
              設定にもどる
            </button>
            <button type="button" className="btn" onClick={share}>
              {copied ? 'コピーしました' : '結果をコピー'}
            </button>
          </div>
        </div>
      ) : phase === 'confirm' && pending ? (
        <div className="st-confirm">
          <p>
            「{pending.word}」で続けますか？
            {pending.endsWithN ? <strong>（「ん」で終わっています）</strong> : null}
          </p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={acceptPending}>
              みんなが OK なら続ける
            </button>
            <button type="button" className="btn" onClick={rejectPending}>
              言い直す
            </button>
          </div>
        </div>
      ) : (
        <>
          <form
            className="st-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <input
              ref={inputRef}
              className="st-input"
              type="text"
              lang="ja"
              inputMode="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="done"
              aria-label={`「${head}」ではじまることば`}
              placeholder={`${head}…`}
              value={input}
              disabled={!accepting}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                // IME の変換を確定する Enter では決定しない（フォームの送信も止める）
                e.preventDefault();
                if (isSubmitKey(e.nativeEvent)) submit();
              }}
            />
            <button type="submit" className="btn btn-primary st-submit" disabled={!accepting}>
              決定
            </button>
          </form>
          <div className="st-actions">
            <button type="button" className="btn" onClick={showHint} disabled={!accepting}>
              {hint && !hint.full ? 'ぜんぶ見る' : 'ヒント'}
            </button>
            <button type="button" className="btn" onClick={giveUp} disabled={!accepting}>
              まいった
            </button>
            <span className="st-hint" aria-live="polite">
              {hintNone ? HINT_NONE : hint ? (hint.full ? hint.word : maskedHint(hint.word)) : '\u00a0'}
            </span>
          </div>
        </>
      )}

      <details className="game-tips">
        <summary>この画面の見かた</summary>
        <p>
          大きい字ではじまることばを、ひらがなかカタカナで入れて「決定」。「ん」で終わることば・一度出たことばは負けです。
          一覧に無いことばは負けにならず、言い直せます
          {mode === 'party' ? '（「みんなが OK なら続ける」で通すこともできます）' : ''}。
          「ヒント」は1回目に1文字目と文字数、2回目に全部を出します。
        </p>
      </details>
    </div>
  );
}
