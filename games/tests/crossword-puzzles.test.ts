import { describe, expect, it } from 'vitest';
import {
  BLOCK,
  CROSSWORD_EPOCH,
  cellChar,
  CELLS,
  daysSinceEpoch,
  entriesOf,
  isBlock,
  MAX_BLOCKS,
  puzzleIndexOf,
  puzzleOf,
  SIZE,
} from '@/lib/crossword';
import { PUZZLES } from '@/lib/crossword-puzzles';
import { WORDS } from '@/lib/crossword-words';
import { localDateKey } from '@/lib/daily';
import { games } from '@/lib/registry';
import { toLargeKana } from '@/lib/romaji-input';

/**
 * ミニ・クロスワードの問題データの検査（**全問に対して**）。
 *
 * 仕様: docs/features/game-mini-crossword.md の「受け入れ条件・テスト」1〜11。
 * 問題を足したときに、形の崩れ・カギの番号のずれ・答えの書き込み・語の一覧に無い語を落とす。
 */

/** ひらがな → カタカナ */
function katakana(text: string): string {
  return Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return code >= 0x3041 && code <= 0x3096 ? String.fromCharCode(code + 0x60) : ch;
  }).join('');
}

/**
 * カギに書いてはいけない語（実在の人物・会社・商品・作品の名前）。
 * learn の compliance テストと同じ考え方で、**出してしまいやすいものを並べておく**
 * （ここに無いから書いてよい、ではない。カギは一般の語だけで書く）。
 */
const FORBIDDEN = [
  // 会社・商品・サービス
  'トヨタ', 'ソニー', 'ホンダ', 'ニンテンドー', '任天堂', 'パナソニック', 'セブン', 'ローソン', 'ファミマ',
  'マクドナルド', 'スタバ', 'スターバックス', 'ユニクロ', 'コカ', 'ペプシ', 'カップヌードル', 'ポッキー',
  'グーグル', 'アップル', 'アイフォーン', 'iPhone', 'アマゾン', 'ヤフー', 'ライン', 'LINE', 'ツイッター',
  'ディズニー', 'ジブリ', 'サンリオ', 'キティ', 'ドラえもん', 'ポケモン', 'ピカチュウ', 'アンパンマン',
  'マリオ', 'ガンダム', 'テトリス', 'オセロ', '数独',
  // 実在の人物（歴史上の人物を含む）
  '信長', '秀吉', '家康', '聖徳太子', '紫式部', '清少納言', '芭蕉', '漱石', '龍馬', '卑弥呼',
  'エジソン', 'アインシュタイン', 'ナポレオン', 'ベートーベン', 'モーツァルト',
  // 作品
  '源氏物語', '枕草子', 'サザエ', 'ちびまる子',
];

const wordSet = new Map(WORDS.map((w) => [w.kana, w]));
const LARGE_KATAKANA = /^[ア-ヴー]+$/u;
const SMALL = /[ァィゥェォッャュョヮヵヶ]/u;

describe('ミニ・クロスワードの問題データ', () => {
  it('問題が60問以上ある（初版60問）', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(60);
  });

  it('id は重ならない', () => {
    const ids = PUZZLES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const p of PUZZLES) {
    describe(p.id, () => {
      const entries = entriesOf(p.grid);

      it('1. 盤が5×5・黒マスが点対称で8個まで・黒マスで盤が分断されない', () => {
        expect(p.grid).toHaveLength(SIZE);
        for (const row of p.grid) expect(Array.from(row)).toHaveLength(SIZE);
        const blocks = Array.from({ length: CELLS }, (_, i) => isBlock(p.grid, i));
        expect(blocks.filter(Boolean).length).toBeLessThanOrEqual(MAX_BLOCKS);
        for (let i = 0; i < CELLS; i++) expect(blocks[i], `マス${i}の点対称`).toBe(blocks[CELLS - 1 - i]);
        // 白マスがすべてつながっているか（塗りつぶしで数える）
        const start = blocks.indexOf(false);
        const seen = new Set([start]);
        const stack = [start];
        while (stack.length > 0) {
          const i = stack.pop() as number;
          const r = Math.floor(i / SIZE);
          const c = i % SIZE;
          for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr < 0 || rr >= SIZE || cc < 0 || cc >= SIZE) continue;
            const j = rr * SIZE + cc;
            if (!blocks[j] && !seen.has(j)) {
              seen.add(j);
              stack.push(j);
            }
          }
        }
        expect(seen.size).toBe(blocks.filter((b) => !b).length);
      });

      it('2. 白マスはすべてヨコとタテの両方の語に属し、各語は2文字以上', () => {
        for (let i = 0; i < CELLS; i++) {
          if (isBlock(p.grid, i)) continue;
          const across = entries.filter((e) => e.dir === 'across' && e.cells.includes(i));
          const down = entries.filter((e) => e.dir === 'down' && e.cells.includes(i));
          expect(across, `マス${i}のヨコ`).toHaveLength(1);
          expect(down, `マス${i}のタテ`).toHaveLength(1);
        }
        for (const e of entries) expect(e.cells.length).toBeGreaterThanOrEqual(2);
      });

      it('3. 文字はカタカナの大きい字と「ー」だけ', () => {
        for (let i = 0; i < CELLS; i++) {
          const ch = cellChar(p.grid, i);
          if (ch === BLOCK) continue;
          expect(ch, `マス${i}`).toMatch(LARGE_KATAKANA);
          expect(ch, `マス${i}`).not.toMatch(SMALL);
        }
      });

      it('4. カギの番号が盤から振った番号と一致し、過不足が無い', () => {
        const nums = (dir: 'across' | 'down') => entries.filter((e) => e.dir === dir).map((e) => e.n);
        expect(p.across.map((c) => c.n)).toEqual(nums('across'));
        expect(p.down.map((c) => c.n)).toEqual(nums('down'));
        for (const c of [...p.across, ...p.down]) expect(c.clue.trim(), `${c.n}のカギ`).not.toBe('');
      });

      it('5. カギの文章に、その答えの語が入っていない（カタカナ・ひらがな・小さい字に戻した読みでも）', () => {
        for (const e of entries) {
          const list = e.dir === 'across' ? p.across : p.down;
          const clue = list.find((c) => c.n === e.n)?.clue ?? '';
          const asKana = katakana(clue);
          const label = `${e.dir} ${e.n}（${e.answer}）: ${clue}`;
          expect(asKana, label).not.toContain(e.answer);
          expect(toLargeKana(asKana), label).not.toContain(e.answer);
          const reading = wordSet.get(e.answer)?.reading;
          if (reading) expect(asKana, label).not.toContain(katakana(reading));
        }
      });

      it('6. 盤の中の語に重複が無い', () => {
        const answers = entries.map((e) => e.answer);
        expect(new Set(answers).size).toBe(answers.length);
      });

      it('7. カギに禁止語（実在の人物・会社・商品・作品名）が無い', () => {
        for (const c of [...p.across, ...p.down]) {
          for (const word of FORBIDDEN) expect(c.clue, `${c.n}: ${c.clue}`).not.toContain(word);
        }
      });

      it('9. 盤の語はすべて crossword-words.ts にある', () => {
        for (const e of entries) expect(wordSet.has(e.answer), `${e.dir} ${e.n}「${e.answer}」`).toBe(true);
      });
    });
  }

  it('6. 問題同士で同じ grid が無い', () => {
    const grids = PUZZLES.map((p) => p.grid.join('/'));
    expect(new Set(grids).size).toBe(grids.length);
  });

  it('9. 語の一覧：読み・意味が空でなく、kana は読みを大きい字のカタカナにしたもの', () => {
    for (const w of WORDS) {
      expect(w.reading.trim(), w.kana).not.toBe('');
      expect(w.meaning.trim(), w.kana).not.toBe('');
      expect(w.kana).toMatch(LARGE_KATAKANA);
      expect(toLargeKana(katakana(w.reading)), w.kana).toBe(w.kana);
    }
    expect(new Set(WORDS.map((w) => w.kana)).size).toBe(WORDS.length);
  });
});

describe('日替わりの予定表', () => {
  it('8. 同じ日付は常に同じ問題。EPOCH の日が1問目、N日目は PUZZLES[N]', () => {
    expect(puzzleOf(CROSSWORD_EPOCH, PUZZLES)).toBe(PUZZLES[0]);
    expect(puzzleOf(CROSSWORD_EPOCH, PUZZLES)).toBe(puzzleOf(CROSSWORD_EPOCH, PUZZLES));
    const [y, m, d] = CROSSWORD_EPOCH.split('-').map(Number);
    const tenth = new Date(Date.UTC(y, m - 1, d + 10)).toISOString().slice(0, 10);
    expect(puzzleOf(tenth, PUZZLES)).toBe(PUZZLES[10]);
  });

  it('8. EPOCH より前の日付は1問目、問題数を超えた日は準備中（null）で周回しない', () => {
    expect(puzzleIndexOf('2000-01-01', PUZZLES.length)).toBe(0);
    const [y, m, d] = CROSSWORD_EPOCH.split('-').map(Number);
    const after = new Date(Date.UTC(y, m - 1, d + PUZZLES.length)).toISOString().slice(0, 10);
    expect(puzzleIndexOf(after, PUZZLES.length)).toBeNull();
    expect(puzzleOf(after, PUZZLES)).toBeNull();
  });

  /**
   * 10. 予定表の残り。**`public` にした後**、テストを回した日から30日先まで問題があること。
   * 落ちたら問題を末尾に足す（ほかの PR を止めるので、30日を切る前に足す運用を守る）。
   * wip / preview のあいだは EPOCH が仮の日付なので見ない。
   */
  it('10. 公開中は、今日から30日先まで問題がある', () => {
    const stage = games.find((g) => g.slug === 'mini-crossword')?.stage;
    if (stage !== 'public') return;
    const days = daysSinceEpoch(localDateKey());
    expect(PUZZLES.length - Math.max(days, 0), '問題の残りが30日を切った。末尾に足すこと').toBeGreaterThanOrEqual(31);
  });

  /**
   * 11. 過去の問題の並びを守る。いまある `id` の順を固定し、並べ替え・削除を落とす
   * （**足すのは末尾だけ**。ここに足すのは自由だが、並べ替えたり消したりしない）。
   */
  it('11. 先頭からの id の並びが変わっていない', () => {
    const fixed = Array.from({ length: 60 }, (_, i) => `cw${String(i + 1).padStart(3, '0')}`);
    expect(PUZZLES.slice(0, fixed.length).map((p) => p.id)).toEqual(fixed);
  });
});
