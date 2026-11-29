import { describe, expect, it } from 'vitest';
import {
  CARD_FONT_MIN,
  EMPTY_STATE,
  MAX_MISTAKES,
  STARS,
  STAR_COLOR,
  allWords,
  contrastRatio,
  countPartitions,
  coverageWarning,
  fontSizeFor,
  g,
  guessMarks,
  isKanaOnly,
  isLost,
  isOver,
  isWon,
  jstDateKey,
  lengthOf,
  maxLength,
  practiceDays,
  puzzleIndex,
  q,
  sanitizeState,
  shareText,
  shuffle,
  solvedInOrder,
  submit,
  textColorOn,
  totalPartitions,
  unsolvedStars,
  TIER_ORDER,
  type PlayState,
  type Puzzle,
  type Tier,
} from '@/lib/nakama-wake';
import { COVERS_UNTIL, PUZZLES, PUZZLE_DAYS, PUZZLE_EPOCH, coversUntil } from '@/lib/nakama-wake-puzzles';
import { decodeBanned } from './fixtures/nakama-wake-banned';

/**
 * ことばのなかま分けのテスト。
 *
 * 仕様: docs/features/game-nakama-wake.md の「テストで固定すること」
 *
 * 1. 1問ごとの形（なかま4つ・各4語・16語に重複なし・★1〜4が1つずつ）
 * 2. 別解が無い（`alsoFits` を考えても分け方が1通り。全探索）
 * 3. 段ごとの語の長さ
 * 4. 禁止語・固有名詞の印が無い
 * 5. 今日の問題の決め方（日本時間0時で進む。**今日の日付には依存させない**）
 */

const SAMPLE: Puzzle = q(
  g(1, '果物', 'みかん ぶどう バナナ いちご@2'),
  g(2, '赤いもの', 'ポスト 消防車 夕日 金魚'),
  g(3, '楽器', '太鼓 笛 ピアノ ギター'),
  g(4, '天気', '晴れ 雨 雪 くもり'),
);

const each = (fn: (tier: Tier, p: Puzzle, i: number) => void) => {
  for (const tier of TIER_ORDER) PUZZLES[tier].forEach((p, i) => fn(tier, p, i));
};

describe('問題の形', () => {
  it('3段とも同じ数だけある（1段 PUZZLE_DAYS 問）', () => {
    for (const tier of TIER_ORDER) expect(PUZZLES[tier].length, tier).toBe(PUZZLE_DAYS);
    expect(PUZZLE_DAYS).toBeGreaterThanOrEqual(30);
  });

  it('なかまはちょうど4つ・各4語・★1〜★4が1つずつ', () => {
    each((tier, p, i) => {
      expect(p.groups.length, `${tier}#${i}`).toBe(4);
      for (const grp of p.groups) expect(grp.words.length, `${tier}#${i} ${grp.name}`).toBe(4);
      expect(p.groups.map((x) => x.star).sort(), `${tier}#${i}`).toEqual([1, 2, 3, 4]);
    });
  });

  it('16語に重複が無い（表記でもよみでも）', () => {
    each((tier, p, i) => {
      const words = allWords(p);
      expect(new Set(words.map((w) => w.text)).size, `${tier}#${i}`).toBe(16);
      if (tier === 'kodomo') expect(new Set(words.map((w) => w.yomi)).size, `${tier}#${i}`).toBe(16);
    });
  });

  it('なかまの名前は1問の中で重ならず、空でない', () => {
    each((tier, p, i) => {
      const names = p.groups.map((x) => x.name);
      expect(names.every((n) => n.length > 0)).toBe(true);
      expect(new Set(names).size, `${tier}#${i}`).toBe(4);
    });
  });

  it('同じ段に、まったく同じ問題（16語が同じ）が2つ無い', () => {
    for (const tier of TIER_ORDER) {
      const keys = PUZZLES[tier].map((p) => allWords(p).map((w) => w.text).sort().join(','));
      expect(new Set(keys).size, tier).toBe(keys.length);
    }
  });

  it('alsoFits は同じ問題のほかのなかま（自分のなかまは指さない）', () => {
    each((tier, p, i) => {
      for (const grp of p.groups)
        for (const w of grp.words)
          for (const s of w.alsoFits ?? []) {
            expect(STARS, `${tier}#${i} ${w.text}`).toContain(s);
            expect(s, `${tier}#${i} ${w.text}`).not.toBe(grp.star);
          }
    });
  });

  it('ふつうの段には、どの問題にもひっかけ（alsoFits の付いた語）が1つ以上ある', () => {
    PUZZLES.futsu.forEach((p, i) => {
      expect(allWords(p).some((w) => (w.alsoFits ?? []).length > 0), `futsu#${i}`).toBe(true);
    });
  });
});

describe('別解が無い（全探索）', () => {
  it('16語を4つずつに分ける組み合わせは 2,627,625 通り（仕様書の数）', () => {
    expect(totalPartitions()).toBe(2_627_625);
  });

  it('alsoFits の無い問題は1通り', () => {
    const plain = q(...SAMPLE.groups.map((x) => ({ ...x, words: x.words.map(({ text, yomi }) => ({ text, yomi })) })));
    expect(countPartitions(plain)).toBe(1);
  });

  it('ひっかけが1つだけなら1通り（いちごは赤いものにも見えるが、赤いものは4つそろっている）', () => {
    expect(countPartitions(SAMPLE)).toBe(1);
  });

  it('2つのなかまが語を1つずつ取り合えるなら別解あり（2通り）を見つける', () => {
    const bad = q(
      g(1, '果物', 'みかん ぶどう バナナ いちご@2'),
      g(2, '赤いもの', 'ポスト 消防車 夕日 りんご@1'),
      g(3, '楽器', '太鼓 笛 ピアノ ギター'),
      g(4, '天気', '晴れ 雨 雪 くもり'),
    );
    expect(countPartitions(bad)).toBe(2);
  });

  it('全段・全問で分け方が1通りしか無い', () => {
    each((tier, p, i) => {
      expect(countPartitions(p), `${tier}#${i}（${p.groups.map((x) => x.name).join('／')}）`).toBe(1);
    });
  });
});

describe('語の長さ（幅 390px の 4×4 に折り返さず収める）', () => {
  it('こどもはひらがな表示で6文字以内・ふつう／おとなは漢字かな混じり5文字・かなだけ7文字以内', () => {
    each((tier, p, i) => {
      for (const w of allWords(p)) {
        expect(lengthOf(tier, w), `${tier}#${i} ${w.text}`).toBeLessThanOrEqual(maxLength(tier, w));
      }
    });
  });

  it('上限の決め方', () => {
    expect(maxLength('kodomo', { text: 'あ', yomi: 'あ' })).toBe(6);
    expect(maxLength('futsu', { text: 'コケコッコー', yomi: '' })).toBe(7);
    expect(maxLength('otona', { text: '十人十色', yomi: '' })).toBe(5);
    expect(isKanaOnly('ヘリコプター')).toBe(true);
    expect(isKanaOnly('雪だるま')).toBe(false);
  });

  it('こどもの段のよみはひらがな（ふりがなに使う）', () => {
    PUZZLES.kodomo.forEach((p, i) => {
      for (const w of allWords(p)) expect(w.yomi, `kodomo#${i} ${w.text}`).toMatch(/^[ぁ-ゖー]+$/u);
    });
  });

  it('カードの文字は長い語で縮むが、12px を割らない（入れてよい最長の語でも）', () => {
    expect(fontSizeFor(1)).toBeGreaterThan(fontSizeFor(7));
    expect(fontSizeFor(7)).toBeGreaterThanOrEqual(CARD_FONT_MIN);
    expect(CARD_FONT_MIN).toBe(12);
    each((tier, p) => {
      for (const w of allWords(p)) expect(fontSizeFor([...w.text].length)).toBeGreaterThanOrEqual(12);
    });
  });
});

describe('入れないもの', () => {
  const banned = decodeBanned();

  it('フィクスチャが読める（変換が壊れていないこと）', () => {
    expect(banned.length).toBeGreaterThan(10);
    expect(banned.every((w) => w.length >= 1)).toBe(true);
  });

  it('禁止語に当たらない', () => {
    each((tier, p, i) => {
      for (const w of allWords(p)) {
        for (const b of banned) {
          const hit = isKanaOnly(b) ? w.text === b || w.yomi === b : w.text.includes(b);
          expect(hit, `${tier}#${i} ${w.text}`).toBe(false);
        }
      }
    });
  });

  it('固有名詞の印（proper: true）が無い', () => {
    each((tier, p, i) => {
      for (const w of allWords(p)) expect(w.proper, `${tier}#${i} ${w.text}`).not.toBe(true);
    });
  });

  it('名前に使わない語（他社の商標・個人制作の作品名）がページ・問題に出ない', () => {
    const avoid = ['Connections', 'コネクションズ', 'ヨジワケ'];
    each((tier, p) => {
      for (const x of p.groups) for (const a of avoid) expect(x.name.includes(a)).toBe(false);
    });
  });
});

describe('判定', () => {
  const fruit = ['みかん', 'ぶどう', 'バナナ', 'いちご'];

  it('4つが同じなかまなら正解でそのなかまが解ける', () => {
    const r = submit(SAMPLE, EMPTY_STATE, fruit);
    expect(r.verdict).toBe('correct');
    expect(r.star).toBe(1);
    expect(r.state.solved).toEqual([1]);
    expect(r.state.mistakes).toBe(0);
  });

  it('3つが同じなかまなら「おしい」（まちがい1回）', () => {
    const r = submit(SAMPLE, EMPTY_STATE, ['みかん', 'ぶどう', 'バナナ', 'ポスト']);
    expect(r.verdict).toBe('one-away');
    expect(r.state.mistakes).toBe(1);
  });

  it('ひっかけの語を入れた4つは、3つ合っていても「おしい」でまちがい', () => {
    const r = submit(SAMPLE, EMPTY_STATE, ['ポスト', '消防車', '夕日', 'いちご']);
    expect(r.verdict).toBe('one-away');
  });

  it('2つずつならただのまちがい', () => {
    expect(submit(SAMPLE, EMPTY_STATE, ['みかん', 'ぶどう', 'ポスト', '消防車']).verdict).toBe('wrong');
  });

  it('同じ組み合わせ（並びちがいも）をもう一度出しても、まちがいに数えない', () => {
    const first = submit(SAMPLE, EMPTY_STATE, ['みかん', 'ぶどう', 'ポスト', '消防車']).state;
    const again = submit(SAMPLE, first, ['消防車', 'ポスト', 'ぶどう', 'みかん']);
    expect(again.verdict).toBe('repeat');
    expect(again.state).toBe(first);
    expect(again.state.mistakes).toBe(1);
  });

  it('4つでない・同じ語の重複・問題に無い語・解けたなかまの語は受け付けない', () => {
    expect(submit(SAMPLE, EMPTY_STATE, fruit.slice(0, 3)).verdict).toBe('invalid');
    expect(submit(SAMPLE, EMPTY_STATE, ['みかん', 'みかん', 'ぶどう', 'バナナ']).verdict).toBe('invalid');
    expect(submit(SAMPLE, EMPTY_STATE, ['みかん', 'ぶどう', 'バナナ', 'りんご']).verdict).toBe('invalid');
    const solved = submit(SAMPLE, EMPTY_STATE, fruit).state;
    expect(submit(SAMPLE, solved, fruit).verdict).toBe('invalid');
  });

  it(`まちがいは${MAX_MISTAKES}回まで。${MAX_MISTAKES}回目で終わり、残りのなかまが開く`, () => {
    let s: PlayState = EMPTY_STATE;
    const wrongs = [
      ['みかん', 'ぶどう', 'ポスト', '消防車'],
      ['みかん', 'バナナ', 'ポスト', '夕日'],
      ['みかん', 'いちご', 'ポスト', '金魚'],
      ['ぶどう', 'バナナ', '夕日', '金魚'],
    ];
    s = submit(SAMPLE, s, ['太鼓', '笛', 'ピアノ', 'ギター']).state;
    wrongs.forEach((w, i) => {
      expect(isOver(s)).toBe(false);
      s = submit(SAMPLE, s, w).state;
      expect(s.mistakes).toBe(i + 1);
    });
    expect(isLost(s)).toBe(true);
    expect(isOver(s)).toBe(true);
    expect(unsolvedStars(s)).toEqual([1, 2, 4]);
    // 終わったあとは受け付けない
    expect(submit(SAMPLE, s, ['晴れ', '雨', '雪', 'くもり']).verdict).toBe('invalid');
  });

  it('全部解けたら勝ち。易しい順に解けたかを見る', () => {
    let s: PlayState = EMPTY_STATE;
    for (const x of SAMPLE.groups) s = submit(SAMPLE, s, x.words.map((w) => w.text)).state;
    expect(isWon(s)).toBe(true);
    expect(solvedInOrder(s)).toBe(true);

    let t: PlayState = EMPTY_STATE;
    for (const x of [...SAMPLE.groups].reverse()) t = submit(SAMPLE, t, x.words.map((w) => w.text)).state;
    expect(isWon(t)).toBe(true);
    expect(solvedInOrder(t)).toBe(false);
  });

  it('保存から戻すときは決定の履歴から作り直す（solved・mistakes の改ざんを信じない）', () => {
    const tampered = { guesses: [fruit, ['みかん', 'ぶどう', 'ポスト', '消防車'], 'x'], solved: [1, 2, 3, 4], mistakes: 0 };
    const s = sanitizeState(SAMPLE, tampered);
    expect(s.solved).toEqual([1]);
    expect(s.mistakes).toBe(0 + 0); // 2回目は果物が解けた後なので「解けたなかまの語」で無効
    expect(sanitizeState(SAMPLE, null)).toEqual(EMPTY_STATE);
    expect(sanitizeState(SAMPLE, { guesses: 'x' })).toEqual(EMPTY_STATE);
  });
});

describe('色（★ごと）', () => {
  it('Okabe–Ito から決めた並び（空色・青緑・橙・赤紫）', () => {
    expect(STARS.map((s) => STAR_COLOR[s].bg)).toEqual(['#56B4E9', '#009E73', '#E69F00', '#CC79A7']);
  });

  it('文字色は各色の上でコントラスト比 4.5:1 以上になるほう', () => {
    for (const s of STARS) {
      const bg = STAR_COLOR[s].bg;
      const fg = textColorOn(bg);
      expect(contrastRatio(bg, fg), `★${s}`).toBeGreaterThanOrEqual(4.5);
      // 4色とも黒の文字（企画レビューで確かめた値）
      expect(fg).toBe('#000000');
    }
  });

  it('CSS の色の定義が lib と同じ値（画面だけ色がずれない）', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
    for (const s of STARS) expect(css).toContain(`--nw-${s}: ${STAR_COLOR[s].bg.toLowerCase()}`);
  });
});

describe('日替わり（日本時間の0時に替わる）', () => {
  it('日本時間 2027-01-01 00:00 の直前・直後で添字が1つ進む（端末のタイムゾーンによらない）', () => {
    const before = new Date('2026-12-31T23:59:59+09:00');
    const after = new Date('2027-01-01T00:00:00+09:00');
    expect(jstDateKey(before)).toBe('2026-12-31');
    expect(jstDateKey(after)).toBe('2027-01-01');
    const i = puzzleIndex(jstDateKey(before), '2026-12-20', 30);
    const j = puzzleIndex(jstDateKey(after), '2026-12-20', 30);
    expect(i).toBe(11);
    expect(j).toBe(12);
  });

  it('UTC では前日の時刻でも、日本時間の日付で決まる', () => {
    expect(jstDateKey(new Date('2026-12-20T15:30:00Z'))).toBe('2026-12-21');
    expect(jstDateKey(new Date('2026-12-20T14:59:59Z'))).toBe('2026-12-20');
  });

  it('公開開始日が添字0。尽きたら先頭に戻る', () => {
    expect(puzzleIndex('2026-12-20', '2026-12-20', 30)).toBe(0);
    expect(puzzleIndex('2027-01-18', '2026-12-20', 30)).toBe(29);
    expect(puzzleIndex('2027-01-19', '2026-12-20', 30)).toBe(0);
    expect(puzzleIndex('2027-01-20', '2026-12-20', 30)).toBe(1);
    // 開始日より前も配列の中に収まる
    expect(puzzleIndex('2026-12-19', '2026-12-20', 30)).toBe(29);
  });

  it('れんしゅうは過去の日だけ（今日と未来は出さない）・開始日より前は無し・1周ぶんまで', () => {
    expect(practiceDays('2026-12-20', '2026-12-20', 30)).toEqual([]);
    expect(practiceDays('2026-12-10', '2026-12-20', 30)).toEqual([]);
    expect(practiceDays('2026-12-23', '2026-12-20', 30)).toEqual(['2026-12-22', '2026-12-21', '2026-12-20']);
    expect(practiceDays('2027-06-01', '2026-12-20', 30).length).toBe(30);
  });

  it('COVERS_UNTIL は開始日と問題の数から出した日と同じ（足したら直す）', () => {
    expect(COVERS_UNTIL).toBe(coversUntil(PUZZLE_EPOCH, PUZZLE_DAYS));
  });

  it('残り30日を切ったら警告の文を返す（固定した日付で確かめる）', () => {
    expect(coverageWarning('2026-12-01', '2027-01-18')).toBeNull();
    expect(coverageWarning('2026-12-20', '2027-01-18')).toBeNull(); // 残りちょうど30日
    expect(coverageWarning('2026-12-21', '2027-01-18')).toMatch(/残り 29 日/);
    expect(coverageWarning('2027-01-10', '2027-01-18')).toMatch(/残り 9 日/);
    expect(coverageWarning('2027-02-01', '2027-01-18')).toMatch(/残り 0 日/);
  });
});

describe('共有文（ネタバレしない）', () => {
  const play = (): PlayState => {
    let s: PlayState = EMPTY_STATE;
    s = submit(SAMPLE, s, ['みかん', 'ぶどう', 'バナナ', 'いちご']).state;
    s = submit(SAMPLE, s, ['ポスト', '消防車', '太鼓', '夕日']).state;
    for (const x of SAMPLE.groups.slice(1)) s = submit(SAMPLE, s, x.words.map((w) => w.text)).state;
    return s;
  };

  it('★の丸数字の並び・日付・段だけ', () => {
    const s = play();
    const text = shareText({ dateKey: '2026-12-20', tier: 'futsu', puzzle: SAMPLE, state: s, url: 'https://hasokon.com/games/nakama-wake/' });
    const lines = text.split('\n');
    expect(lines[0]).toBe('ことばのなかま分け 12/20 ふつう まちがい1回');
    expect(lines[1]).toBe('①①①① ②②③② ②②②② ③③③③ ④④④④');
    expect(lines[2]).toBe('https://hasokon.com/games/nakama-wake/');
  });

  it('ことばもなかまの名前も入らない・色の四角の絵文字を使わない', () => {
    const text = shareText({ dateKey: '2026-12-20', tier: 'futsu', puzzle: SAMPLE, state: play(), url: 'u' });
    for (const w of allWords(SAMPLE)) expect(text.includes(w.text), w.text).toBe(false);
    for (const x of SAMPLE.groups) expect(text.includes(x.name)).toBe(false);
    expect(text).not.toMatch(/[\u{1F7E5}-\u{1F7EB}⬛⬜]/u);
  });

  it('1回の決定は選んだ4語の★', () => {
    expect(guessMarks(SAMPLE, ['いちご', 'ポスト', '太鼓', '晴れ'])).toBe('①②③④');
  });
});

describe('シャッフル', () => {
  it('同じ乱数なら同じ並び・中身は変わらない', () => {
    const words = allWords(SAMPLE).map((w) => w.text);
    let n = 0;
    const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    const a = shuffle(words, rng);
    n = 0;
    const b = shuffle(words, rng);
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual([...words].sort());
  });
});
