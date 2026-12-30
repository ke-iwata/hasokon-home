/**
 * ゲームの記録（ベスト・勝敗・クリアタイム）を1か所で扱うモジュール
 *
 * 仕様: docs/features/game-records.md
 *
 * ## 方針
 *
 * - **キーはゲームごとに1本**（`hasokon-games:records:<gameId>:v1`）。
 *   値はJSONで、難易度・レベルなどの「区分（variant）」ごとに記録を持つ。
 *   区分を使わないゲームは `DEFAULT_VARIANT`（空文字）に入れる
 * - **落ちないこと。** SSR・プライベートブラウズ・容量超過など `localStorage` が
 *   使えない場面は普通にあるので、読み書きはすべて try/catch で包み、
 *   読めなければ「記録なし」として静かに動く（エラー表示はしない）
 * - **純関数とストレージ層を分ける。** 集計の判断（ベスト更新かどうか等）は
 *   すべて純関数側に置き、`tests/records.test.ts` から検証できるようにする
 *
 * ## 「プレイ数」の数え方
 *
 * `plays` は**実際に1手でも動かしたゲームの数**を数える（開いただけでは増えない）。
 * 勝敗が必ず決まるゲーム（マインスイーパー・リバーシ）は `wins` / `losses` /
 * `draws` も持ち、勝率はそこから出す。ソリティア系は途中でやめるのが普通なので、
 * 勝率ではなく「プレイ数とクリア数」を並べて出す。
 */

import { isDateKey, nextStreak, type DateKey } from './daily';

/** 保存形式のバージョン。壊す変更をするときだけ上げる（旧キーは移行して捨てる） */
export const RECORDS_VERSION = 1;

/** 区分を持たないゲーム（ソリティア・2048 など）が使う既定の区分 */
export const DEFAULT_VARIANT = '';

/** 1区分ぶんの記録。ゲームが使う項目だけを持つ（未使用の項目は持たない） */
export interface RecordEntry {
  /** 1手でも動かしたゲームの数 */
  plays?: number;
  /** 勝った（クリアした）数 */
  wins?: number;
  /** 負けた数（負けが明示されるゲームだけ） */
  losses?: number;
  /** 引き分けた数（リバーシだけ） */
  draws?: number;
  /** クリアタイムのベスト（ミリ秒。小さいほうが良い） */
  bestTimeMs?: number;
  /** スコアのベスト（大きいほうが良い） */
  bestScore?: number;
  /**
   * `bestScore` を出した日（**端末のローカル日付**。`lib/daily.ts` の `localDateKey`）。
   *
   * 「今日のベスト」を持つ日替わりのスコア制（マッチ3パズル）だけが使う。
   * この日付が今日でなければ、ベストは 0 から数え直す（`bestScoreOf` を通して読む）。
   * 日付を持たない記録（ほかのゲーム）は、これまでどおり通算のベスト。
   */
  bestScoreOn?: string;
  /**
   * 正確率のベスト（%。大きいほうが良い）。タイピング練習が使う。
   *
   * スコア（KPM）と別に持つのは、**速さと正確さがトレードオフだから**。
   * 1つの数にまとめると「速いが荒い記録」と「遅いが正確な記録」の
   * どちらかが消えてしまい、練習の手がかりにならない。
   *
   * **`Improved` には入れていない。** 「ベスト更新！」で祝うのは速さのほうで、
   * 正確率まで祝うと、1語だけ打って100%のまま終えた回まで光ってしまう。
   */
  bestAccuracy?: number;
  /**
   * スコアの合計。**平均を出すためだけに持つ**（ヨット）。
   *
   * 平均そのものを持たないのは、記録を足すたびに丸め誤差が乗るため。
   * 割る数は決着したゲームの数（`wins + losses + draws`）を使う
   * （`plays` は始めただけで増えるので、途中でやめた回まで数に入ってしまう）。
   */
  scoreSum?: number;
  /** 最少手数（小さいほうが良い） */
  bestMoves?: number;
  /**
   * 解き終えた問題のID。
   * ノノグラムが「一度解いた絵を出し直さない」ために使う
   * （出題の制御に使う値だが、実質「解いた問題の記録」なので同じキーに同居させる）
   */
  clearedIds?: string[];
  /**
   * 日替わり（今日の1問）を最後にクリアした**端末のローカル日付**（`'2026-09-18'`）。
   *
   * 連続日数の判定に使う。日付の作り方は `lib/daily.ts` の `localDateKey` に
   * そろえること（UTCを経由すると日本時間の0〜9時に前日として数えてしまう）。
   */
  lastClearedOn?: string;
  /**
   * 連続日数（`lastClearedOn` の時点の値）。
   *
   * **`clearedIds` に日付を積む案を採らなかったのは、配列が無限に伸びるため。**
   * 日替わりはこの先ナンプレ・ノノグラムにも足したくなる仕組みなので、
   * 共有の型のほうに器を置いてある
   * （docs/features/game-hoshioki-puzzle.md「連続日数を入れる器」）。
   *
   * **無い記録（この項目より前の保存）は 0 として扱う。**
   * 2日以上空いた `streak` は「切れている」ので、表示は
   * `lib/daily.ts` の `currentStreak` を通すこと。
   */
  streak?: number;
  /**
   * ヒントを使った回数の合計（マッチ棒パズル）。**成績の表示で責めない**ための記録で、
   * ベストの比較にも「ベスト更新！」にも使わない（docs/features/game-matchbou-puzzle.md）
   */
  hints?: number;
  /**
   * いまの連勝数（ババ抜き・ドミノ）。`PlayResult.countStreak` を渡したゲームだけが使う。
   * 勝ちで 1 増え、負けで 0 に戻る（日替わりの連続日数 `streak` とは別物）
   */
  winStreak?: number;
  /** 最高の連勝数（`winStreak` の最大値） */
  bestWinStreak?: number;
  /** ジョーカーを一度も持たずに終えた局の数（ババ抜き。docs/features/game-babanuki.md） */
  jokerFree?: number;
  /**
   * `bestScore` を出したときの目標点（ドミノの 50・100・150 点先取）。
   * 目標点で最終得点の大きさが変わるので、区分を分けずに最高得点へ添える
   * （docs/features/game-domino.md の「記録」）
   */
  bestScoreTarget?: number;
  /**
   * 小さいほうが良い点数のベスト（**0 も記録になる**）。セブンブリッジの「1 回戦の最少失点」。
   * `bestMoves` は 0 を記録にしない（手数 0 は無意味）ので別に持つ。
   * 書くのは `useRecords().update` から（`PlayResult` には載せない）
   */
  lowScore?: number;
  /**
   * ゲーム固有の「決め技」の回数（セブンブリッジの「一度に全部出して上がり」）。
   * 成績の表示にだけ使い、ベストの比較にも「ベスト更新！」にも使わない
   */
  specials?: number;
}

/** ゲーム1本ぶんの記録。キーは区分（難易度・レベル）、区分なしは `DEFAULT_VARIANT` */
export type GameRecords = Record<string, RecordEntry>;

/** 1ゲームの結果。渡された項目だけが記録に反映される */
export interface PlayResult {
  /** 勝ち・負け・引き分け。省略すると勝敗は数えない */
  outcome?: 'win' | 'loss' | 'draw';
  /** かかった時間（ミリ秒）。勝ったときだけ渡す */
  timeMs?: number;
  /** スコア */
  score?: number;
  /** 正確率（%）。タイピング練習が使う */
  accuracy?: number;
  /** 手数。勝ったときだけ渡す */
  moves?: number;
  /**
   * 日替わり（今日の1問）をクリアした**ローカル日付**（`lib/daily.ts` の `localDateKey`）。
   * 渡すと連続日数（`streak` / `lastClearedOn`）が更新される。
   * 日替わり以外のゲームは渡さない（渡さなければ連続日数には触れない）。
   */
  clearedOn?: DateKey;
  /**
   * スコアを「その日のベスト」として比べる日付（`localDateKey`）。
   * 渡すと、記録の `bestScoreOn` がこの日でなければベストを 0 から数え直し、
   * 更新したら `bestScoreOn` をこの日にする。渡さなければ通算のベストと比べる。
   */
  scoredOn?: DateKey;
  /** そのゲームで使ったヒントの回数。渡すと `hints` に足す（マッチ棒パズル） */
  hints?: number;
  /** 連勝を数えるか。true なら `outcome` で `winStreak` / `bestWinStreak` を更新する */
  countStreak?: boolean;
  /** その局でジョーカーを一度も持たなかったか。true なら `jokerFree` を 1 増やす */
  jokerFree?: boolean;
  /** スコアの目標点。ベストを更新したら `bestScoreTarget` に残す（ドミノ） */
  scoreTarget?: number;
}

/** どのベストが更新されたか（クリア画面で「ベスト更新！」を出すのに使う） */
export interface Improved {
  time: boolean;
  score: boolean;
  moves: boolean;
}

/** `localStorage` のうち、このモジュールが使う部分だけ。テストでは差し替える */
export interface RecordStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** ゲームIDから保存キーを作る */
export function storageKey(gameId: string): string {
  return `hasokon-games:records:${gameId}:v${RECORDS_VERSION}`;
}

/**
 * ブラウザの `localStorage`。使えなければ null。
 *
 * SSR（`window` が無い）だけでなく、Safari のプライベートブラウズや
 * サイトデータをブロックする設定では、**参照しただけで例外が飛ぶ**。
 */
export function browserStorage(): RecordStorage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 0以上の整数として読めるなら返す。それ以外（負数・NaN・文字列）は undefined */
function count(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.floor(value);
}

/** `YYYY-MM-DD` として読めるなら返す。それ以外（別形式・数値・壊れた値）は undefined */
function dateKey(value: unknown): string | undefined {
  return isDateKey(value) ? value : undefined;
}

/** 正の数として読めるなら返す（タイム・スコアなど、0や負数は記録として無意味） */
function positive(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value);
}

/** undefined の項目を落とす（JSONに `null` や余計なキーを残さないため） */
function compact(entry: RecordEntry): RecordEntry {
  const out: RecordEntry = {};
  for (const [k, v] of Object.entries(entry)) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/**
 * 読み込んだ値を記録として使える形にそろえる。
 * 知らない項目・壊れた値は黙って捨てる（他のブラウザ拡張や旧版が書いた値の混入対策）。
 */
export function sanitizeEntry(value: unknown): RecordEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  const ids = Array.isArray(v.clearedIds)
    ? v.clearedIds.filter((id): id is string => typeof id === 'string')
    : undefined;
  return compact({
    plays: count(v.plays),
    wins: count(v.wins),
    losses: count(v.losses),
    draws: count(v.draws),
    bestTimeMs: positive(v.bestTimeMs),
    bestScore: positive(v.bestScore),
    bestScoreOn: dateKey(v.bestScoreOn),
    bestAccuracy: positive(v.bestAccuracy),
    bestMoves: positive(v.bestMoves),
    scoreSum: count(v.scoreSum),
    clearedIds: ids && ids.length > 0 ? ids : undefined,
    lastClearedOn: dateKey(v.lastClearedOn),
    streak: count(v.streak),
    hints: count(v.hints),
    winStreak: count(v.winStreak),
    bestWinStreak: count(v.bestWinStreak),
    jokerFree: count(v.jokerFree),
    bestScoreTarget: positive(v.bestScoreTarget),
    lowScore: count(v.lowScore),
    specials: count(v.specials),
  });
}

/**
 * 保存された文字列を記録に戻す。
 * JSONとして壊れていても、中身が期待と違っても、例外を投げず空の記録を返す。
 */
export function parseRecords(raw: string | null): GameRecords {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  const out: GameRecords = {};
  for (const [variant, value] of Object.entries(parsed as Record<string, unknown>)) {
    const entry = sanitizeEntry(value);
    if (Object.keys(entry).length > 0) out[variant] = entry;
  }
  return out;
}

/** 記録を保存用の文字列にする */
export function serializeRecords(records: GameRecords): string {
  return JSON.stringify(records);
}

/** 区分の記録を取り出す（無ければ空の記録） */
export function entryOf(records: GameRecords, variant: string = DEFAULT_VARIANT): RecordEntry {
  return records[variant] ?? {};
}

/**
 * 連続日数を2つの記録からまとめる。
 *
 * **日付と連続日数はセットで選ぶ。** 別々に「大きいほう」を取ると、
 * 古い日付に新しい連続日数が付いた、ありえない組み合わせができてしまう。
 * 同じ日付なら大きいほうを残す。
 */
function mergeStreak(base: RecordEntry, extra: RecordEntry): Pick<RecordEntry, 'lastClearedOn' | 'streak'> {
  if (base.lastClearedOn === undefined) return { lastClearedOn: extra.lastClearedOn, streak: extra.streak };
  if (extra.lastClearedOn === undefined) return { lastClearedOn: base.lastClearedOn, streak: base.streak };
  if (base.lastClearedOn === extra.lastClearedOn) {
    return {
      lastClearedOn: base.lastClearedOn,
      streak: Math.max(base.streak ?? 0, extra.streak ?? 0) || undefined,
    };
  }
  const newer = base.lastClearedOn > extra.lastClearedOn ? base : extra;
  return { lastClearedOn: newer.lastClearedOn, streak: newer.streak };
}

/**
 * スコアのベストを2つの記録からまとめる。
 *
 * **日付つきのベストは日付とセットで選ぶ**（連続日数と同じ理由）。
 * 新しい日のほうを残し、同じ日なら大きいほう。どちらも日付を持たなければ大きいほう。
 */
function mergeBestScore(base: RecordEntry, extra: RecordEntry): Pick<RecordEntry, 'bestScore' | 'bestScoreOn'> {
  if (base.bestScoreOn === undefined && extra.bestScoreOn === undefined) {
    const a = base.bestScore;
    const b = extra.bestScore;
    return { bestScore: a === undefined ? b : b === undefined ? a : Math.max(a, b) };
  }
  if (base.bestScoreOn === undefined) return { bestScore: extra.bestScore, bestScoreOn: extra.bestScoreOn };
  if (extra.bestScoreOn === undefined) return { bestScore: base.bestScore, bestScoreOn: base.bestScoreOn };
  if (base.bestScoreOn === extra.bestScoreOn) {
    return {
      bestScore: Math.max(base.bestScore ?? 0, extra.bestScore ?? 0) || undefined,
      bestScoreOn: base.bestScoreOn,
    };
  }
  const newer = base.bestScoreOn > extra.bestScoreOn ? base : extra;
  return { bestScore: newer.bestScore, bestScoreOn: newer.bestScoreOn };
}

/**
 * 「その日のベスト」を読む。`bestScoreOn` が `today` でなければ undefined（まだ遊んでいない）。
 * 日付を持たない記録は通算のベストをそのまま返す。
 */
export function bestScoreOf(entry: RecordEntry, today: DateKey): number | undefined {
  if (entry.bestScoreOn === undefined) return entry.bestScore;
  return entry.bestScoreOn === today ? entry.bestScore : undefined;
}

/** 2つの記録を「良いほうを残して」まとめる（旧キーの移行と、同時更新の取りこぼし対策） */
export function mergeEntry(base: RecordEntry, extra: RecordEntry): RecordEntry {
  const best = (
    a: number | undefined,
    b: number | undefined,
    pick: (x: number, y: number) => number,
  ) => (a === undefined ? b : b === undefined ? a : pick(a, b));
  const ids =
    base.clearedIds || extra.clearedIds
      ? [...new Set([...(base.clearedIds ?? []), ...(extra.clearedIds ?? [])])]
      : undefined;
  return compact({
    plays: best(base.plays, extra.plays, Math.max),
    wins: best(base.wins, extra.wins, Math.max),
    losses: best(base.losses, extra.losses, Math.max),
    draws: best(base.draws, extra.draws, Math.max),
    bestTimeMs: best(base.bestTimeMs, extra.bestTimeMs, Math.min),
    ...mergeBestScore(base, extra),
    bestAccuracy: best(base.bestAccuracy, extra.bestAccuracy, Math.max),
    bestMoves: best(base.bestMoves, extra.bestMoves, Math.min),
    // **足さずに大きいほうを残す。** ここが呼ばれるのは旧キーの取り込みと
    // 同じ記録を2つ読んだときで、足すと同じゲームを二重に数えてしまう
    scoreSum: best(base.scoreSum, extra.scoreSum, Math.max),
    hints: best(base.hints, extra.hints, Math.max),
    winStreak: best(base.winStreak, extra.winStreak, Math.max),
    bestWinStreak: best(base.bestWinStreak, extra.bestWinStreak, Math.max),
    jokerFree: best(base.jokerFree, extra.jokerFree, Math.max),
    // 目標点は残したほうの最高得点に付いていたものを使う
    bestScoreTarget:
      (base.bestScore ?? 0) >= (extra.bestScore ?? 0)
        ? (base.bestScoreTarget ?? extra.bestScoreTarget)
        : (extra.bestScoreTarget ?? base.bestScoreTarget),
    lowScore: best(base.lowScore, extra.lowScore, Math.min),
    specials: best(base.specials, extra.specials, Math.max),
    clearedIds: ids,
    // **連続日数は「日付とセット」で選ぶ。** 別々に大きいほうを取ると、
    // 古い日付に新しい連続日数が付いた、ありえない組み合わせができる
    ...mergeStreak(base, extra),
  });
}

/** ゲームを始めた（1手目を指した）ことを記録に反映する */
export function applyStart(entry: RecordEntry): RecordEntry {
  return compact({ ...entry, plays: (entry.plays ?? 0) + 1 });
}

/**
 * 1ゲームの結果を記録に反映する。
 * 返り値の `improved` は、そのゲームでベストが更新されたかどうか
 * （はじめての記録も「更新」として扱う。クリア画面で祝うため）。
 */
export function applyResult(
  entry: RecordEntry,
  result: PlayResult,
): { entry: RecordEntry; improved: Improved } {
  const timeMs = positive(result.timeMs);
  const score = positive(result.score);
  const moves = positive(result.moves);
  const rate = positive(result.accuracy);
  // 日付つきのスコアは、その日のベストとだけ比べる（別の日のベストは 0 から数え直す）
  const scoredOn = isDateKey(result.scoredOn) ? result.scoredOn : undefined;
  const prevScore = scoredOn === undefined ? entry.bestScore : bestScoreOf(entry, scoredOn);
  const improved: Improved = {
    time: timeMs !== undefined && (entry.bestTimeMs === undefined || timeMs < entry.bestTimeMs),
    score: score !== undefined && (prevScore === undefined || score > prevScore),
    moves: moves !== undefined && (entry.bestMoves === undefined || moves < entry.bestMoves),
  };
  // 日替わりのクリア日を渡されたときだけ連続日数を数え直す。
  // 渡されなければ（＝日替わり以外のゲーム）既存の値に触れない
  const clearedOn = isDateKey(result.clearedOn) ? result.clearedOn : undefined;
  const streak =
    clearedOn === undefined
      ? entry.streak
      : nextStreak(entry.lastClearedOn, clearedOn, entry.streak);

  // 連勝：渡されたゲームだけ。勝ちで 1 増え、負け・引き分けで 0 に戻る
  const winStreak =
    result.countStreak && result.outcome
      ? result.outcome === 'win'
        ? (entry.winStreak ?? 0) + 1
        : 0
      : entry.winStreak;
  const target = positive(result.scoreTarget);

  return {
    entry: compact({
      ...entry,
      wins: result.outcome === 'win' ? (entry.wins ?? 0) + 1 : entry.wins,
      losses: result.outcome === 'loss' ? (entry.losses ?? 0) + 1 : entry.losses,
      draws: result.outcome === 'draw' ? (entry.draws ?? 0) + 1 : entry.draws,
      bestTimeMs: improved.time ? timeMs : entry.bestTimeMs,
      bestScore: improved.score ? score : entry.bestScore,
      bestScoreOn: improved.score && scoredOn !== undefined ? scoredOn : entry.bestScoreOn,
      bestMoves: improved.moves ? moves : entry.bestMoves,
      // 正確率は `Improved` に載せない（祝うのは速さのほうだけ）
      bestAccuracy:
        rate !== undefined && (entry.bestAccuracy === undefined || rate > entry.bestAccuracy)
          ? rate
          : entry.bestAccuracy,
      // 平均を出すための合計。スコアを渡さないゲームでは増えない
      scoreSum: score === undefined ? entry.scoreSum : (entry.scoreSum ?? 0) + score,
      lastClearedOn: clearedOn ?? entry.lastClearedOn,
      streak,
      // ヒントは合計だけ持つ（0 回のゲームでは項目を増やさない）
      hints: count(result.hints) ? (entry.hints ?? 0) + (count(result.hints) as number) : entry.hints,
      winStreak,
      bestWinStreak:
        winStreak !== undefined && winStreak > (entry.bestWinStreak ?? 0) ? winStreak : entry.bestWinStreak,
      jokerFree: result.jokerFree ? (entry.jokerFree ?? 0) + 1 : entry.jokerFree,
      bestScoreTarget: improved.score && target !== undefined ? target : entry.bestScoreTarget,
    }),
    improved,
  };
}

/**
 * 旧キー（各ゲームが個別に持っていた記録）の移行表。
 *
 * 読めたら新形式へ移し、旧キーは消す。保存に失敗したときは消さない
 * （読み取り専用のストレージで記録を失わないため）。
 *
 * リバーシの `reversi:level` / `reversi:color`、五目並べの `gomoku:level` /
 * `gomoku:first` はここに入れない。あれは「強さ・手番の設定」で、
 * 遊んだ記録ではないため各ゲーム側に残す。
 */
const LEGACY_KEYS: Record<string, { key: string; read: (raw: string) => RecordEntry }[]> = {
  '2048': [{ key: 'g2048:best', read: (raw) => compact({ bestScore: positive(Number(raw)) }) }],
  freecell: [
    // 旧形式は「秒」で持っていた
    { key: 'freecell:best', read: (raw) => compact({ bestTimeMs: positive(Number(raw) * 1000) }) },
  ],
  nonogram: [
    {
      key: 'nonogram:solved',
      read: (raw) => sanitizeEntry({ clearedIds: JSON.parse(raw) as unknown }),
    },
  ],
};

/**
 * 旧キーがあれば新形式に取り込む。取り込めた旧キーは消す。
 * 旧キーが無ければ何もしない（＝2回目以降は素通りする）。
 */
function migrateLegacy(gameId: string, records: GameRecords, storage: RecordStorage): GameRecords {
  const rules = LEGACY_KEYS[gameId];
  if (!rules) return records;

  let next = records;
  const done: string[] = [];
  for (const rule of rules) {
    let raw: string | null = null;
    try {
      raw = storage.getItem(rule.key);
    } catch {
      continue;
    }
    if (raw === null) continue;
    let entry: RecordEntry = {};
    try {
      entry = rule.read(raw);
    } catch {
      // 壊れた旧データ。取り込めるものが無いだけなので、キーは消して先へ進む
      entry = {};
    }
    if (Object.keys(entry).length > 0) {
      next = {
        ...next,
        [DEFAULT_VARIANT]: mergeEntry(entryOf(next, DEFAULT_VARIANT), entry),
      };
    }
    done.push(rule.key);
  }
  if (done.length === 0) return records;
  // 保存できたときだけ旧キーを消す（消してから保存に失敗すると記録が消えてしまう）
  if (!saveRecords(gameId, next, storage)) return next;
  for (const key of done) {
    try {
      storage.removeItem(key);
    } catch {
      // 消せなくても実害はない（次回また同じ値を取り込むだけ）
    }
  }
  return next;
}

/** 記録を読む。読めない・壊れている・ストレージが無いときは空の記録 */
export function loadRecords(
  gameId: string,
  storage: RecordStorage | null = browserStorage(),
): GameRecords {
  if (!storage) return {};
  let raw: string | null = null;
  try {
    raw = storage.getItem(storageKey(gameId));
  } catch {
    return {};
  }
  return migrateLegacy(gameId, parseRecords(raw), storage);
}

/** 記録を保存する。保存できたら true（容量超過・保存禁止でも落ちない） */
export function saveRecords(
  gameId: string,
  records: GameRecords,
  storage: RecordStorage | null = browserStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(storageKey(gameId), serializeRecords(records));
    return true;
  } catch {
    return false;
  }
}

/**
 * 区分の記録を書き換えて保存する。
 * 保存に失敗しても更新後の記録を返す（保存できないブラウザでも、
 * そのセッションのあいだは画面上の記録が正しく動く）。
 */
export function updateEntry(
  gameId: string,
  variant: string,
  update: (entry: RecordEntry) => RecordEntry,
  storage: RecordStorage | null = browserStorage(),
): GameRecords {
  const records = loadRecords(gameId, storage);
  const next: GameRecords = { ...records, [variant]: update(entryOf(records, variant)) };
  saveRecords(gameId, next, storage);
  return next;
}

/** ゲームを始めた（1手目を指した）ことを記録する */
export function recordStart(
  gameId: string,
  variant: string = DEFAULT_VARIANT,
  storage: RecordStorage | null = browserStorage(),
): GameRecords {
  return updateEntry(gameId, variant, applyStart, storage);
}

/** 1ゲームの結果を記録する。ベスト更新かどうかも返す */
export function recordResult(
  gameId: string,
  result: PlayResult,
  variant: string = DEFAULT_VARIANT,
  storage: RecordStorage | null = browserStorage(),
): { records: GameRecords; entry: RecordEntry; improved: Improved } {
  const records = loadRecords(gameId, storage);
  const { entry, improved } = applyResult(entryOf(records, variant), result);
  const next: GameRecords = { ...records, [variant]: entry };
  saveRecords(gameId, next, storage);
  return { records: next, entry, improved };
}

/** タイムの表示（`2:41`）。1時間を超えたら `1:02:03` */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/**
 * 記録の保存先についての注記。
 *
 * 「急に消えた」と感じさせないため、**消える前に知らせておく**（仕様の対策1）。
 * Safari（iPhone / iPad / Mac）は ITP により、7日間そのサイトを訪れないと
 * スクリプトが書いた localStorage を削除する。`navigator.storage.persist()` は
 * これには効かないので、注記で先に伝えるのが唯一の手立てになる。
 */
export const RECORDS_NOTE =
  '記録はこの端末のブラウザに保存されます。ブラウザのデータ削除や、' +
  'iPhone / Mac の Safari では7日間訪問がない場合に消えることがあります。';

/**
 * 勝率（%）。勝ちと負けが決まった対局だけで計算する。
 * まだ1局も決着していなければ null（「勝率0%」と出さないため）。
 */
export function winRate(entry: RecordEntry): number | null {
  const decided = decidedGames(entry);
  if (decided === 0) return null;
  return Math.round(((entry.wins ?? 0) / decided) * 100);
}

/** 決着したゲームの数（勝ち＋負け＋引き分け）。勝率と平均スコアの割る数になる */
export function decidedGames(entry: RecordEntry): number {
  return (entry.wins ?? 0) + (entry.losses ?? 0) + (entry.draws ?? 0);
}

/**
 * 平均スコア。合計（`scoreSum`）を決着したゲームの数で割る。
 * まだ1ゲームも終えていない、または合計が無ければ null（「平均0点」と出さないため）。
 *
 * **`scoreSum` を持ち始める前から遊ばれているゲームには使わないこと。**
 * `scoreSum` はこの項目を足した2026-08-21以降のゲームぶんしか積まれていないのに、
 * 割る数（`decidedGames`）にはそれ以前に遊んだ回も入っている。
 * 2048やスネークのように以前からスコアを記録しているゲームでこれを出すと、
 * 平均が実際よりはるかに低く見える（既に50回遊んだ人が10回足すと6分の1になる）。
 * 古いゲームで平均を出したくなったら、`scoreSum` を積み始めた時点からの
 * ゲーム数を別に持つ（`plays` も同じ理由で割る数には使えない）。
 */
export function averageScore(entry: RecordEntry): number | null {
  const decided = decidedGames(entry);
  if (decided === 0 || entry.scoreSum === undefined) return null;
  return Math.round(entry.scoreSum / decided);
}
