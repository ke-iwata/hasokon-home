import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { games } from '@/lib/registry';
import {
  applyResult,
  applyStart,
  averageScore,
  bestScoreOf,
  browserStorage,
  decidedGames,
  DEFAULT_VARIANT,
  entryOf,
  formatTime,
  loadRecords,
  mergeEntry,
  parseRecords,
  recordResult,
  recordStart,
  sanitizeEntry,
  saveRecords,
  storageKey,
  updateEntry,
  winRate,
  type RecordStorage,
} from '@/lib/records';

/** テスト用のストレージ。`localStorage` と同じ振る舞いをMapで代用する */
function fakeStorage(initial: Record<string, string> = {}): RecordStorage & { map: Map<string, string> } {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

/** 何をしても例外を投げるストレージ（プライベートブラウズ・容量超過の再現） */
const throwingStorage: RecordStorage = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

describe('storageKey', () => {
  it('ゲームごとに1本のキーになる', () => {
    expect(storageKey('freecell')).toBe('hasokon-games:records:freecell:v1');
    expect(storageKey('2048')).toBe('hasokon-games:records:2048:v1');
  });
});

describe('sanitizeEntry', () => {
  it('使える値だけを残す', () => {
    expect(sanitizeEntry({ plays: 3, wins: 1, bestTimeMs: 1500 })).toEqual({
      plays: 3,
      wins: 1,
      bestTimeMs: 1500,
    });
  });

  it('負数・NaN・文字列・0のベストは捨てる', () => {
    expect(
      sanitizeEntry({
        plays: -1,
        wins: Number.NaN,
        bestTimeMs: '12',
        bestScore: 0,
        bestMoves: Number.POSITIVE_INFINITY,
      }),
    ).toEqual({});
  });

  it('知らない項目は持ち込まない', () => {
    expect(sanitizeEntry({ plays: 1, evil: 'x' })).toEqual({ plays: 1 });
  });

  it('オブジェクト以外は空の記録になる', () => {
    expect(sanitizeEntry(null)).toEqual({});
    expect(sanitizeEntry([1, 2])).toEqual({});
    expect(sanitizeEntry('best')).toEqual({});
  });

  it('clearedIds は文字列だけを残し、空なら持たない', () => {
    expect(sanitizeEntry({ clearedIds: ['a', 5, 'b', null] })).toEqual({ clearedIds: ['a', 'b'] });
    expect(sanitizeEntry({ clearedIds: [] })).toEqual({});
    expect(sanitizeEntry({ clearedIds: 'a' })).toEqual({});
  });

  it('lowScore は 0 も記録として残す（セブンブリッジの最少失点）。負数は捨てる', () => {
    expect(sanitizeEntry({ lowScore: 0, specials: 2 })).toEqual({ lowScore: 0, specials: 2 });
    expect(sanitizeEntry({ lowScore: -1, specials: 'x' })).toEqual({});
  });
});

describe('parseRecords', () => {
  it('区分ごとに読み分ける', () => {
    const raw = JSON.stringify({ easy: { bestTimeMs: 9000 }, hard: { bestTimeMs: 60000 } });
    expect(parseRecords(raw)).toEqual({ easy: { bestTimeMs: 9000 }, hard: { bestTimeMs: 60000 } });
  });

  it('壊れたJSONは空の記録として扱う（遊べなくならない）', () => {
    expect(parseRecords('{ぐちゃぐちゃ')).toEqual({});
    expect(parseRecords('')).toEqual({});
    expect(parseRecords(null)).toEqual({});
  });

  it('JSONとして読めても形が違えば空の記録', () => {
    expect(parseRecords('[1,2,3]')).toEqual({});
    expect(parseRecords('"best"')).toEqual({});
    expect(parseRecords('{"easy":"12"}')).toEqual({});
  });
});

describe('applyStart / applyResult', () => {
  it('1手目でプレイ数が増える', () => {
    expect(applyStart({})).toEqual({ plays: 1 });
    expect(applyStart({ plays: 4, wins: 2 })).toEqual({ plays: 5, wins: 2 });
  });

  it('はじめての記録はベスト更新として扱う', () => {
    const { entry, improved } = applyResult({ plays: 1 }, { outcome: 'win', timeMs: 90_000, moves: 120 });
    expect(entry).toEqual({ plays: 1, wins: 1, bestTimeMs: 90_000, bestMoves: 120 });
    expect(improved).toEqual({ time: true, score: false, moves: true });
  });

  it('タイムと手数は小さいほうが、スコアは大きいほうが残る', () => {
    const base = { bestTimeMs: 90_000, bestMoves: 120, bestScore: 2048 };
    const better = applyResult(base, { outcome: 'win', timeMs: 61_000, moves: 118, score: 4096 });
    expect(better.entry).toMatchObject({ bestTimeMs: 61_000, bestMoves: 118, bestScore: 4096, wins: 1 });
    expect(better.improved).toEqual({ time: true, score: true, moves: true });

    const worse = applyResult(base, { outcome: 'win', timeMs: 120_000, moves: 130, score: 512 });
    expect(worse.entry).toMatchObject({ bestTimeMs: 90_000, bestMoves: 120, bestScore: 2048 });
    expect(worse.improved).toEqual({ time: false, score: false, moves: false });
  });

  /**
   * **途中でベストを保存したゲームは、終わったときに `improved.score` が false になる。**
   *
   * トライピークスとゴルフソリティアは、最長連鎖をクリアを待たずに
   * `records.update` で保存している（クリアが珍しいゲームなので、詰んだ配りで
   * 出した連鎖を捨てると記録が育たない）。その結果、終局時には
   * `score === bestScore` になっていて、`score > bestScore` が成り立たない。
   *
   * これは `applyResult` の不具合ではなく**仕様**。この性質を知らずに
   * `improved.score` だけで🎉のバッジを出すと一度も光らないので、
   * ここに固定して次に触る人へ伝える（画面側は「更新した瞬間」を自分で覚えておく）。
   */
  it('先にベストを保存してあると、同じ値で終えても「更新」にならない', () => {
    // 遊んでいる途中で 7連鎖 を保存した状態
    const midPlay = { plays: 1, bestScore: 7 };
    const { improved } = applyResult(midPlay, { outcome: 'win', score: 7 });
    expect(improved.score).toBe(false);

    // 先に保存していなければ、同じ入力でも「更新」になる
    expect(applyResult({ plays: 1 }, { outcome: 'win', score: 7 }).improved.score).toBe(true);
  });

  it('勝ち・負け・引き分けを数え分ける', () => {
    let entry = applyResult({}, { outcome: 'win' }).entry;
    entry = applyResult(entry, { outcome: 'loss' }).entry;
    entry = applyResult(entry, { outcome: 'draw' }).entry;
    entry = applyResult(entry, { outcome: 'loss' }).entry;
    expect(entry).toEqual({ wins: 1, losses: 2, draws: 1 });
  });

  it('負けたときのタイムは記録しない側の判断に委ねる（渡さなければ残らない）', () => {
    const { entry, improved } = applyResult({ bestTimeMs: 5000 }, { outcome: 'loss' });
    expect(entry).toEqual({ bestTimeMs: 5000, losses: 1 });
    expect(improved.time).toBe(false);
  });
});

describe('mergeEntry', () => {
  it('良いほうの値を残す', () => {
    expect(
      mergeEntry(
        { plays: 5, bestTimeMs: 90_000, bestScore: 1024 },
        { plays: 2, bestTimeMs: 61_000, bestScore: 4096, bestMoves: 100 },
      ),
    ).toEqual({ plays: 5, bestTimeMs: 61_000, bestScore: 4096, bestMoves: 100 });
  });

  it('lowScore は小さいほう、specials は大きいほうを残す', () => {
    expect(mergeEntry({ lowScore: 12, specials: 1 }, { lowScore: 0, specials: 3 })).toEqual({
      lowScore: 0,
      specials: 3,
    });
  });

  it('解いた問題IDは重複を除いて足し合わせる', () => {
    expect(mergeEntry({ clearedIds: ['a', 'b'] }, { clearedIds: ['b', 'c'] })).toEqual({
      clearedIds: ['a', 'b', 'c'],
    });
  });
});

describe('保存と読み出し', () => {
  it('保存した記録を読み戻せる', () => {
    const storage = fakeStorage();
    saveRecords('freecell', { [DEFAULT_VARIANT]: { wins: 1, bestTimeMs: 61_000 } }, storage);
    expect(loadRecords('freecell', storage)).toEqual({ '': { wins: 1, bestTimeMs: 61_000 } });
    // 無い区分を引いても落ちず、空の記録になる
    expect(entryOf(loadRecords('freecell', storage), 'hard')).toEqual({});
  });

  it('recordStart / recordResult が積み上がる', () => {
    const storage = fakeStorage();
    recordStart('solitaire', DEFAULT_VARIANT, storage);
    recordStart('solitaire', DEFAULT_VARIANT, storage);
    const { entry, improved } = recordResult(
      'solitaire',
      { outcome: 'win', timeMs: 200_000, moves: 150 },
      DEFAULT_VARIANT,
      storage,
    );
    expect(entry).toEqual({ plays: 2, wins: 1, bestTimeMs: 200_000, bestMoves: 150 });
    expect(improved.time).toBe(true);
    expect(entryOf(loadRecords('solitaire', storage))).toEqual(entry);
  });

  it('区分（難易度）ごとに別々に貯まる', () => {
    const storage = fakeStorage();
    recordResult('minesweeper', { outcome: 'win', timeMs: 30_000 }, 'easy', storage);
    recordResult('minesweeper', { outcome: 'loss' }, 'hard', storage);
    const records = loadRecords('minesweeper', storage);
    expect(entryOf(records, 'easy')).toEqual({ wins: 1, bestTimeMs: 30_000 });
    expect(entryOf(records, 'hard')).toEqual({ losses: 1 });
  });

  it('updateEntry で任意の書き換えができる', () => {
    const storage = fakeStorage();
    updateEntry('nonogram', DEFAULT_VARIANT, (e) => ({ ...e, clearedIds: ['e1'] }), storage);
    updateEntry(
      'nonogram',
      DEFAULT_VARIANT,
      (e) => ({ ...e, clearedIds: [...(e.clearedIds ?? []), 'e2'] }),
      storage,
    );
    expect(entryOf(loadRecords('nonogram', storage)).clearedIds).toEqual(['e1', 'e2']);
  });

  it('壊れた値が入っていても、そこから書き直せる', () => {
    const storage = fakeStorage({ [storageKey('2048')]: 'not json' });
    expect(loadRecords('2048', storage)).toEqual({});
    const { entry } = recordResult('2048', { score: 12_345 }, DEFAULT_VARIANT, storage);
    // スコアを渡すと、ベストと平均のもとになる合計の両方が入る
    expect(entry).toEqual({ bestScore: 12_345, scoreSum: 12_345 });
  });
});

describe('ストレージが使えないとき', () => {
  it('読み書きが例外を投げても落ちず、記録なしとして動く', () => {
    expect(loadRecords('freecell', throwingStorage)).toEqual({});
    expect(saveRecords('freecell', { '': { wins: 1 } }, throwingStorage)).toBe(false);
    const { entry } = recordResult('freecell', { outcome: 'win', timeMs: 1000 }, DEFAULT_VARIANT, throwingStorage);
    // 保存できなくても、その場の画面表示のために更新後の値は返す
    expect(entry).toEqual({ wins: 1, bestTimeMs: 1000 });
  });

  it('ストレージそのものが無くても（SSR）落ちない', () => {
    expect(loadRecords('freecell', null)).toEqual({});
    expect(saveRecords('freecell', { '': { wins: 1 } }, null)).toBe(false);
    expect(recordStart('freecell', DEFAULT_VARIANT, null)).toEqual({ '': { plays: 1 } });
  });

  it('browserStorage は window が無ければ null を返す', () => {
    expect(browserStorage()).toBeNull();
  });
});

describe('旧キーの移行', () => {
  it('2048 のベストスコアを移して旧キーを消す', () => {
    const storage = fakeStorage({ 'g2048:best': '13500' });
    expect(entryOf(loadRecords('2048', storage))).toEqual({ bestScore: 13_500 });
    expect(storage.map.has('g2048:best')).toBe(false);
    // 2回目以降は素通りする
    expect(entryOf(loadRecords('2048', storage))).toEqual({ bestScore: 13_500 });
  });

  it('フリーセルの旧ベスト（秒）をミリ秒に直す', () => {
    const storage = fakeStorage({ 'freecell:best': '181' });
    expect(entryOf(loadRecords('freecell', storage))).toEqual({ bestTimeMs: 181_000 });
    expect(storage.map.has('freecell:best')).toBe(false);
  });

  it('ノノグラムの解いた問題を引き継ぐ', () => {
    const storage = fakeStorage({ 'nonogram:solved': '["e1","n3"]' });
    expect(entryOf(loadRecords('nonogram', storage))).toEqual({ clearedIds: ['e1', 'n3'] });
    expect(storage.map.has('nonogram:solved')).toBe(false);
  });

  it('旧キーが壊れていても落ちず、そのキーを片付ける', () => {
    const storage = fakeStorage({ 'nonogram:solved': '{壊れた', 'g2048:best': 'abc' });
    expect(loadRecords('nonogram', storage)).toEqual({});
    expect(loadRecords('2048', storage)).toEqual({});
    expect(storage.map.has('nonogram:solved')).toBe(false);
    expect(storage.map.has('g2048:best')).toBe(false);
  });

  it('新しい記録が既にあるときは、良いほうを残して統合する', () => {
    const storage = fakeStorage({
      'freecell:best': '181',
      [storageKey('freecell')]: JSON.stringify({ '': { wins: 3, bestTimeMs: 240_000 } }),
    });
    expect(entryOf(loadRecords('freecell', storage))).toEqual({ wins: 3, bestTimeMs: 181_000 });
  });

  it('保存できないストレージでは旧キーを消さない（記録を失わないため）', () => {
    const map = new Map([['g2048:best', '13500']]);
    const readOnly: RecordStorage = {
      getItem: (k) => map.get(k) ?? null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: (k) => {
        map.delete(k);
      },
    };
    expect(entryOf(loadRecords('2048', readOnly))).toEqual({ bestScore: 13_500 });
    expect(map.has('g2048:best')).toBe(true);
  });

  it('旧キーを持たないゲームには何も起きない', () => {
    const storage = fakeStorage({ 'reversi:level': 'hard', 'reversi:color': 'white' });
    expect(loadRecords('reversi', storage)).toEqual({});
    // 強さ・手番は「設定」なので記録には移さず、そのまま残す
    expect(storage.map.get('reversi:level')).toBe('hard');
  });
});

describe('表示用のヘルパー', () => {
  it('タイムを m:ss で出す', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(9_400)).toBe('0:09');
    expect(formatTime(61_000)).toBe('1:01');
    expect(formatTime(161_000)).toBe('2:41');
    expect(formatTime(3_723_000)).toBe('1:02:03');
  });

  it('勝率は決着した対局だけで出し、0局なら null', () => {
    expect(winRate({})).toBeNull();
    expect(winRate({ plays: 5 })).toBeNull();
    expect(winRate({ wins: 3, losses: 1 })).toBe(75);
    expect(winRate({ wins: 1, losses: 1, draws: 2 })).toBe(25);
  });

  it('決着した数は勝ち＋負け＋引き分け（始めただけの回は数えない）', () => {
    expect(decidedGames({})).toBe(0);
    expect(decidedGames({ plays: 9 })).toBe(0);
    expect(decidedGames({ wins: 2, losses: 1, draws: 1 })).toBe(4);
  });

  it('平均スコアは合計を決着した数で割る。記録が無ければ null', () => {
    expect(averageScore({})).toBeNull();
    // 合計はあるが、まだ1ゲームも決着していない
    expect(averageScore({ scoreSum: 100 })).toBeNull();
    // スコアを持たないゲーム（勝敗だけ）は平均を出さない
    expect(averageScore({ wins: 2, losses: 1 })).toBeNull();
    expect(averageScore({ wins: 1, losses: 1, scoreSum: 300 })).toBe(150);
    expect(averageScore({ wins: 1, losses: 2, scoreSum: 100 })).toBe(33);
  });

  it('スコアを渡すと合計が積み上がる（平均のもと）', () => {
    const first = applyResult({}, { outcome: 'win', score: 180 });
    expect(first.entry.scoreSum).toBe(180);
    expect(first.entry.bestScore).toBe(180);

    // ベストを更新しなくても合計には足す
    const second = applyResult(first.entry, { outcome: 'loss', score: 120 });
    expect(second.entry.scoreSum).toBe(300);
    expect(second.entry.bestScore).toBe(180);
    expect(averageScore(second.entry)).toBe(150);

    // スコアを渡さないゲームでは増えない
    expect(applyResult(second.entry, { outcome: 'win' }).entry.scoreSum).toBe(300);
  });

  it('記録を2つまとめるときは合計を足さない（同じゲームの二重計上を防ぐ）', () => {
    expect(mergeEntry({ scoreSum: 300 }, { scoreSum: 180 }).scoreSum).toBe(300);
    expect(mergeEntry({}, { scoreSum: 180 }).scoreSum).toBe(180);
  });

  it('壊れた合計は捨てる', () => {
    expect(sanitizeEntry({ scoreSum: -5 }).scoreSum).toBeUndefined();
    expect(sanitizeEntry({ scoreSum: 'あ' }).scoreSum).toBeUndefined();
    expect(sanitizeEntry({ scoreSum: 240 }).scoreSum).toBe(240);
  });
});

/**
 * 記録の実装が各ゲームでばらけないための見張り。
 * 以前はゲームごとに `Game.tsx` へ直接キーを書いていて、キー名も保存形式も
 * バラバラだった（docs/features/game-records.md の「現状」）。
 */
describe('各ゲームの組み込み', () => {
  const appDir = fileURLToPath(new URL('../app', import.meta.url));
  const gameFiles = readdirSync(appDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ slug: e.name, path: join(appDir, e.name, 'Game.tsx') }))
    .filter((g) => {
      try {
        readFileSync(g.path);
        return true;
      } catch {
        return false;
      }
    })
    .map((g) => ({ ...g, source: readFileSync(g.path, 'utf8') }));

  it('registry の全ゲームぶんの Game.tsx を見ている', () => {
    expect(gameFiles.map((g) => g.slug).sort()).toEqual(games.map((g) => g.slug).sort());
  });

  it('すべてのゲームが記録の共通モジュールを使う', () => {
    for (const g of gameFiles) {
      expect(g.source, `${g.slug} が useRecords を使っていない`).toContain('useRecords');
    }
  });

  it('記録のために localStorage を直接さわらない（キーはモジュールが一元管理する）', () => {
    // リバーシ・五目並べの「強さ・手番」、大富豪の「強さ・ローカルルール」、
    // 七並べの「ローカルルール・CPUの速さ」、神経衰弱の「遊び方・枚数・強さ」、
    // スピードの「強さ」、花札こいこいの「強さ・月数・役の設定・月数の併記」、
    // ヨットの「強さ」、タイピング練習の「難易度」、ブラックジャックの「ソフト17」、
    // ハーツの「強さ・試合の長さ」、はさみ将棋の「強さ・手番・隅取り・勝ちの枚数」、
    // ダウトの「強さ・終わり方」、チェスの「強さ・手番」、将棋の「強さ・手番・手合割」、
    // 囲碁の「モード・盤・強さ・色・置き石・アタリの表示・打ち方」、
    // バックギャモンの「相手（強さ・2人）・手番の渡し方」、フリーセルの「自動でホームへ」、
    // すごろくの「遊ぶ人の名前」、麻雀（4人打ち）の「強さ・初心者モード・ルール」と
    // 局の再開（点数・局・本場・供託と局の種。遊んだ記録ではなく、続きから打つための状態）、
    // ページワンの「強さ・人数・配る枚数・順位を最後まで」、セブンブリッジの「強さ・人数・ジョーカー」、
    // ドミノの「強さ・人数・ドロー／ブロック・目標点」、ナポレオンの「強さ・よろめき／セイム2・補助」、
    // ババ抜きの「遊び方・人数・強さ」は、
    // 遊んだ記録ではなく設定なので例外
    // （lib/records.ts の LEGACY_KEYS のコメントも参照）
    const allowed = new Set([
      'reversi',
      'gomoku',
      'daifugo',
      'shichinarabe',
      'shinkei-suijaku',
      'speed',
      'hanafuda-koikoi',
      'yacht',
      'typing',
      'blackjack',
      'hearts',
      'hasami-shogi',
      'doubt',
      'chess',
      'igo',
      'backgammon',
      'freecell',
      'sugoroku',
      'shogi',
      'mahjong',
      'page-one',
      'babanuki',
      'seven-bridge',
      'domino',
      'napoleon',
    ]);
    for (const g of gameFiles) {
      if (allowed.has(g.slug)) continue;
      expect(g.source, `${g.slug} が localStorage を直接使っている`).not.toMatch(
        /localStorage\.(get|set|remove)Item/,
      );
    }
  });
});

/**
 * 連続日数（`lastClearedOn` / `streak`）。
 *
 * 仕様: docs/features/game-hoshioki-puzzle.md「連続日数を入れる器」・
 * docs/features/game-records.md
 *
 * **全ゲーム共有の型に足した項目**なので、いちばん大事なのは
 * 「この項目を持たない既存の記録を読んでも落ちない」こと。
 */
describe('連続日数', () => {
  it('クリア日を渡すと連続日数が増える', () => {
    const before = { wins: 2, lastClearedOn: '2026-09-18', streak: 3 };
    const { entry } = applyResult(before, { outcome: 'win', timeMs: 1000, clearedOn: '2026-09-19' });
    expect(entry.streak).toBe(4);
    expect(entry.lastClearedOn).toBe('2026-09-19');
    expect(entry.wins).toBe(3);
  });

  it('ローカル日付で1日空くと1に戻る', () => {
    const before = { lastClearedOn: '2026-09-17', streak: 9 };
    const { entry } = applyResult(before, { outcome: 'win', clearedOn: '2026-09-19' });
    expect(entry.streak).toBe(1);
  });

  it('同じ日に2回クリアしても増えない', () => {
    const before = { lastClearedOn: '2026-09-19', streak: 3 };
    const { entry } = applyResult(before, { outcome: 'win', clearedOn: '2026-09-19' });
    expect(entry.streak).toBe(3);
  });

  it('クリア日を渡さないゲームでは連続日数に触れない', () => {
    const before = { lastClearedOn: '2026-09-18', streak: 3 };
    const { entry } = applyResult(before, { outcome: 'win', timeMs: 5000 });
    expect(entry.streak).toBe(3);
    expect(entry.lastClearedOn).toBe('2026-09-18');
  });

  it('連続日数を持たない古い記録を読んでも落ちない（0とみなして数え直す）', () => {
    // この項目より前に保存された記録（`streak` も `lastClearedOn` も無い）
    const old = parseRecords(JSON.stringify({ daily: { plays: 12, wins: 5, bestTimeMs: 61000 } }));
    const entry = entryOf(old, 'daily');
    expect(entry.streak).toBeUndefined();
    expect(entry.lastClearedOn).toBeUndefined();
    expect(entry.wins).toBe(5);

    const { entry: next } = applyResult(entry, { outcome: 'win', clearedOn: '2026-09-19' });
    expect(next.streak).toBe(1);
    expect(next.bestTimeMs).toBe(61000);
  });

  it('壊れた日付・負の連続日数は黙って捨てる', () => {
    expect(sanitizeEntry({ lastClearedOn: '2026/09/19', streak: 3 }).lastClearedOn).toBeUndefined();
    expect(sanitizeEntry({ lastClearedOn: 20260919 }).lastClearedOn).toBeUndefined();
    expect(sanitizeEntry({ streak: -1 }).streak).toBeUndefined();
    expect(sanitizeEntry({ streak: 'many' }).streak).toBeUndefined();
    expect(sanitizeEntry({ lastClearedOn: '2026-09-19', streak: 4 })).toEqual({
      lastClearedOn: '2026-09-19',
      streak: 4,
    });
  });

  it('まとめるときは日付と連続日数をセットで選ぶ（新しい日付のほうを残す）', () => {
    const merged = mergeEntry(
      { lastClearedOn: '2026-09-19', streak: 2 },
      { lastClearedOn: '2026-09-12', streak: 8 },
    );
    // 別々に「大きいほう」を取ると、古い日付に新しい連続日数が付いてしまう
    expect(merged.lastClearedOn).toBe('2026-09-19');
    expect(merged.streak).toBe(2);
    // 片方しか持っていなければ、持っているほうを使う
    expect(mergeEntry({ wins: 1 }, { lastClearedOn: '2026-09-19', streak: 3 })).toMatchObject({
      lastClearedOn: '2026-09-19',
      streak: 3,
    });
    // 同じ日付なら大きいほう
    expect(
      mergeEntry({ lastClearedOn: '2026-09-19', streak: 2 }, { lastClearedOn: '2026-09-19', streak: 5 })
        .streak,
    ).toBe(5);
  });

  it('保存して読み直しても連続日数が残る', () => {
    const storage = fakeStorage();
    recordResult('hoshioki-puzzle', { outcome: 'win', timeMs: 90000, clearedOn: '2026-09-18' }, 'daily-v1', storage);
    const second = recordResult(
      'hoshioki-puzzle',
      { outcome: 'win', timeMs: 80000, clearedOn: '2026-09-19' },
      'daily-v1',
      storage,
    );
    expect(second.entry.streak).toBe(2);
    expect(entryOf(loadRecords('hoshioki-puzzle', storage), 'daily-v1')).toMatchObject({
      streak: 2,
      lastClearedOn: '2026-09-19',
      wins: 2,
      bestTimeMs: 80000,
    });
    // 難易度側の記録は連続日数を持たない（区分が分かれている）
    expect(entryOf(loadRecords('hoshioki-puzzle', storage), 'easy')).toEqual({});
  });
});

/**
 * 「今日のベスト」（`bestScoreOn`）。マッチ3パズルの日替わりが使う。
 *
 * 仕様: docs/features/game-match3.md「記録・共有」。
 * `bestScore` は既存の項目なので、**日付を渡さないゲームのふるまいが変わらない**ことも確かめる。
 */
describe('今日のベスト（bestScoreOn）', () => {
  it('日付を渡すと、ベストとその日付が入る', () => {
    const { entry, improved } = applyResult({}, { score: 1240, scoredOn: '2026-09-29' });
    expect(entry.bestScore).toBe(1240);
    expect(entry.bestScoreOn).toBe('2026-09-29');
    expect(improved.score).toBe(true);
  });

  it('同じ日は大きいほうだけがベストになる', () => {
    const before = { bestScore: 900, bestScoreOn: '2026-09-29' };
    const lower = applyResult(before, { score: 600, scoredOn: '2026-09-29' });
    expect(lower.entry.bestScore).toBe(900);
    expect(lower.improved.score).toBe(false);
    const higher = applyResult(before, { score: 1000, scoredOn: '2026-09-29' });
    expect(higher.entry.bestScore).toBe(1000);
    expect(higher.improved.score).toBe(true);
  });

  it('日が変わったら 0 から数え直す（前日のベストより低くても更新）', () => {
    const before = { bestScore: 2000, bestScoreOn: '2026-09-28' };
    const { entry, improved } = applyResult(before, { score: 300, scoredOn: '2026-09-29' });
    expect(entry.bestScore).toBe(300);
    expect(entry.bestScoreOn).toBe('2026-09-29');
    expect(improved.score).toBe(true);
  });

  it('bestScoreOf は今日の分だけを返す', () => {
    const entry = { bestScore: 2000, bestScoreOn: '2026-09-28' };
    expect(bestScoreOf(entry, '2026-09-28')).toBe(2000);
    expect(bestScoreOf(entry, '2026-09-29')).toBeUndefined();
    // 日付を持たない記録（ほかのゲーム）は通算のベストのまま
    expect(bestScoreOf({ bestScore: 50 }, '2026-09-29')).toBe(50);
  });

  it('日付を渡さないゲームは、これまでどおり通算のベストと比べる', () => {
    const { entry, improved } = applyResult({ bestScore: 500 }, { score: 300 });
    expect(entry.bestScore).toBe(500);
    expect(entry.bestScoreOn).toBeUndefined();
    expect(improved.score).toBe(false);
  });

  it('壊れた日付は読み捨てる', () => {
    expect(sanitizeEntry({ bestScore: 10, bestScoreOn: '2026-13-40' })).toEqual({ bestScore: 10 });
    expect(sanitizeEntry({ bestScore: 10, bestScoreOn: '2026-09-29' })).toEqual({
      bestScore: 10,
      bestScoreOn: '2026-09-29',
    });
  });

  it('まとめるときは日付とセットで選ぶ（新しい日のほう、同じ日なら大きいほう）', () => {
    const older = { bestScore: 5000, bestScoreOn: '2026-09-28' };
    const newer = { bestScore: 100, bestScoreOn: '2026-09-29' };
    expect(mergeEntry(older, newer)).toMatchObject({ bestScore: 100, bestScoreOn: '2026-09-29' });
    expect(mergeEntry(newer, older)).toMatchObject({ bestScore: 100, bestScoreOn: '2026-09-29' });
    expect(mergeEntry(newer, { bestScore: 400, bestScoreOn: '2026-09-29' })).toMatchObject({
      bestScore: 400,
      bestScoreOn: '2026-09-29',
    });
    // 日付を持たないもの同士は、これまでどおり大きいほう
    expect(mergeEntry({ bestScore: 10 }, { bestScore: 20 }).bestScore).toBe(20);
  });
});
