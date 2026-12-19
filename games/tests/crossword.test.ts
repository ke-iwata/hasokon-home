import { describe, expect, it } from 'vitest';
import {
  applyMark,
  backspace,
  clockOf,
  CROSSWORD_EPOCH,
  daysSinceEpoch,
  entriesOf,
  initialState,
  isSolved,
  markLast,
  moveCursor,
  puzzleIndexOf,
  puzzleOf,
  recentDates,
  revealCell,
  revealWord,
  selectCell,
  shareText,
  streakDateFor,
  toggleDir,
  typeKana,
  typeRomaji,
  wrongCells,
  wrongMessage,
  type PlayState,
  type Puzzle,
} from '@/lib/crossword';

/**
 * テスト用の盤（データの問題とは別に、ここで固定する。語が実在するかはここでは見ない。
 * 盤の形・番号・入力の動きだけを確かめる）。
 *
 *   ス イ カ # #
 *   ナ ン ツ ー #
 *   オ ガ # ア イ
 *   # ク ン ニ ヤ
 *   # # ガ ン ガ
 */
const P: Puzzle = {
  id: 'test',
  level: 'easy',
  grid: ['スイカ##', 'ナンツー#', 'オガ#アイ', '#クンニヤ', '##ガンガ'],
  across: [],
  down: [],
};

const idx = (r: number, c: number) => r * 5 + c;

function typeText(state: PlayState, text: string): PlayState {
  return Array.from(text).reduce((s, key) => typeRomaji(s, P, key), state);
}

/** カーソルを置いて向きを決めた状態 */
function at(r: number, c: number, dir: 'across' | 'down'): PlayState {
  const s = initialState(P);
  return { ...s, cursor: idx(r, c), dir };
}

describe('カギの番号（entriesOf）', () => {
  const entries = entriesOf(P.grid);
  it('左上から右へ・下へ番号を振る（ヨコ・タテの頭になるマスに1つ）', () => {
    expect(entries.filter((e) => e.dir === 'across').map((e) => [e.n, e.answer])).toEqual([
      [1, 'スイカ'],
      [4, 'ナンツー'],
      [6, 'オガ'],
      [7, 'アイ'],
      [9, 'クンニヤ'],
      [11, 'ガンガ'],
    ]);
    expect(entries.filter((e) => e.dir === 'down').map((e) => [e.n, e.answer])).toEqual([
      [1, 'スナオ'],
      [2, 'インガク'],
      [3, 'カツ'],
      [5, 'ーアニン'],
      [8, 'イヤガ'],
      [10, 'ンガ'],
    ]);
  });
});

describe('カーソルの移動', () => {
  it('はじめは左上の白マス・ヨコ', () => {
    const s = initialState(P);
    expect(s.cursor).toBe(0);
    expect(s.dir).toBe('across');
  });

  it('矢印は黒マスを飛ばす', () => {
    const s = at(2, 1, 'across');
    expect(moveCursor(s, P, 0, 1).cursor).toBe(idx(2, 3));
  });

  it('向きの違う矢印は、まず向きだけ変える', () => {
    const s = at(0, 0, 'across');
    const t = moveCursor(s, P, 1, 0);
    expect(t.cursor).toBe(0);
    expect(t.dir).toBe('down');
    expect(moveCursor(t, P, 1, 0).cursor).toBe(idx(1, 0));
  });

  it('盤の外へは出ない', () => {
    const s = at(0, 0, 'across');
    expect(moveCursor(s, P, 0, -1).cursor).toBe(0);
  });

  it('Space（toggleDir）でヨコ ⇔ タテ', () => {
    const s = at(1, 1, 'across');
    expect(toggleDir(s, P).dir).toBe('down');
    expect(toggleDir(toggleDir(s, P), P).dir).toBe('across');
  });

  it('同じマスを2回選ぶと向きが変わる・黒マスは選べない', () => {
    const s = at(1, 1, 'across');
    expect(selectCell(s, P, idx(1, 1)).dir).toBe('down');
    expect(selectCell(s, P, idx(0, 3))).toBe(s);
    expect(selectCell(s, P, idx(2, 0)).cursor).toBe(idx(2, 0));
  });
});

describe('ローマ字の入力（マスへの入れ方）', () => {
  it('1字ずつ語に沿って入れ、次のマスへ進む', () => {
    const s = typeText(at(0, 0, 'across'), 'suika');
    expect(s.cells.slice(0, 3)).toEqual(['ス', 'イ', 'カ']);
    // 最後のマスに留まる
    expect(s.cursor).toBe(idx(0, 2));
    expect(isSolved(P, s.cells)).toBe(false);
  });

  it('ga → ガ（濁音は1マス）', () => {
    const s = typeText(at(2, 0, 'across'), 'oga');
    expect([s.cells[idx(2, 0)], s.cells[idx(2, 1)]]).toEqual(['オ', 'ガ']);
  });

  it('kya → キ・ヤ（2マス進む）', () => {
    const s = typeText(at(3, 1, 'across'), 'kya');
    expect([s.cells[idx(3, 1)], s.cells[idx(3, 2)]]).toEqual(['キ', 'ヤ']);
    expect(s.cursor).toBe(idx(3, 3));
  });

  it('kya を語の最後のマスで打つ → キだけ', () => {
    const s = typeText(at(2, 4, 'down'), 'iyakya');
    // イヤガ の最後のマスに キ（ヤ は入る先が無いので捨てる）
    expect([s.cells[idx(2, 4)], s.cells[idx(3, 4)], s.cells[idx(4, 4)]]).toEqual(['イ', 'ヤ', 'キ']);
    expect(s.romaji.pending).toBe('');
  });

  it('kitte → キ・ツ・テ', () => {
    const s = typeText(at(3, 1, 'across'), 'kitte');
    expect([idx(3, 1), idx(3, 2), idx(3, 3)].map((i) => s.cells[i])).toEqual(['キ', 'ツ', 'テ']);
  });

  it('nn → ン、- → ー', () => {
    const s = typeText(at(1, 0, 'across'), 'nanntu-');
    expect([0, 1, 2, 3].map((c) => s.cells[idx(1, c)])).toEqual(['ナ', 'ン', 'ツ', 'ー']);
  });

  it('語の最後のマスで n のまま止まる → ン', () => {
    const s = typeText(at(3, 2, 'down'), 'n');
    // ンガ の頭（最後ではない）では n は未確定のまま
    expect(s.cells[idx(3, 2)]).toBe('');
    const end = typeText(at(4, 2, 'across'), 'gan');
    // ガンガ の2マス目に ン が入るのは子音を打ったとき。ここでは n が2マス目の未確定
    expect(end.cells[idx(4, 3)]).toBe('');
    const last = typeText(at(1, 3, 'down'), '-anin');
    // ーアニン の最後のマスで n → ン が入っている
    expect([1, 2, 3, 4].map((r) => last.cells[idx(r, 3)])).toEqual(['ー', 'ア', 'ニ', 'ン']);
    expect(isSolved(P, last.cells)).toBe(false);
  });

  it('最後のマスの仮のンは、続けて母音を打つとナ行に置き換わる', () => {
    const s = typeText(at(1, 3, 'down'), '-anina');
    expect(s.cells[idx(4, 3)]).toBe('ナ');
    expect(s.romaji.pending).toBe('');
  });

  it('未確定の n で Backspace → 何も入らない', () => {
    const mid = backspace(typeText(at(3, 1, 'across'), 'n'), P);
    expect(mid.cells[idx(3, 1)]).toBe('');
    expect(mid.romaji.pending).toBe('');
    const last = backspace(typeText(at(1, 3, 'down'), '-anin'), P);
    expect(last.cells[idx(4, 3)]).toBe('');
    expect(last.romaji.pending).toBe('');
  });

  it('未確定の n のまま矢印・マスの選択で移動すると ン として確定する', () => {
    const s = typeText(at(3, 1, 'across'), 'n');
    const moved = moveCursor(s, P, 0, -1);
    expect(moved.cells[idx(3, 1)]).toBe('ン');
    const clicked = selectCell(typeText(at(3, 1, 'across'), 'n'), P, idx(0, 0));
    expect(clicked.cells[idx(3, 1)]).toBe('ン');
  });
});

describe('Backspace', () => {
  it('今のマスに字があれば消す。空なら1つ前へ戻って消す', () => {
    const s = typeText(at(1, 0, 'across'), 'nana');
    expect(s.cursor).toBe(idx(1, 2));
    const b1 = backspace(s, P);
    expect(b1.cursor).toBe(idx(1, 1));
    expect(b1.cells[idx(1, 1)]).toBe('');
    // 今のマスが空なので、1つ前（語の頭）へ戻って消す
    const b2 = backspace(b1, P);
    expect(b2.cursor).toBe(idx(1, 0));
    expect(b2.cells[idx(1, 0)]).toBe('');
    // 語の頭より前へは戻らない
    expect(backspace(b2, P)).toBe(b2);
  });
});

describe('画面のかなキーボード', () => {
  it('小さい字は大きい字で入る', () => {
    const s = typeKana(at(3, 1, 'across'), P, 'ャ');
    expect(s.cells[idx(3, 1)]).toBe('ヤ');
  });

  it('「゛」「゜」は直前に入れた字を変える', () => {
    let s = typeKana(at(2, 0, 'across'), P, 'オ');
    s = typeKana(s, P, 'カ');
    s = markLast(s, P, '゛');
    expect(s.cells[idx(2, 1)]).toBe('ガ');
    s = typeKana(at(0, 0, 'across'), P, 'ハ');
    expect(markLast(s, P, '゜').cells[0]).toBe('パ');
  });

  it('applyMark：付ける・外す・濁点と半濁点の入れ替え', () => {
    expect(applyMark('カ', '゛')).toBe('ガ');
    expect(applyMark('ガ', '゛')).toBe('カ');
    expect(applyMark('ハ', '゜')).toBe('パ');
    expect(applyMark('バ', '゜')).toBe('パ');
    expect(applyMark('パ', '゛')).toBe('バ');
    expect(applyMark('ア', '゛')).toBe('ア');
  });
});

describe('ヒントとクリア判定', () => {
  it('1マスあける', () => {
    const s = revealCell(at(2, 1, 'across'), P);
    expect(s.cells[idx(2, 1)]).toBe('ガ');
  });

  it('1語あける', () => {
    const s = revealWord(at(1, 1, 'down'), P);
    expect([0, 1, 2, 3].map((r) => s.cells[idx(r, 1)])).toEqual(['イ', 'ン', 'ガ', 'ク']);
  });

  it('答え合わせ：違う字だけを返し、空のマスは含めない', () => {
    let s = typeKana(at(0, 0, 'across'), P, 'ス');
    s = typeKana(s, P, 'ア');
    expect(wrongCells(P, s.cells)).toEqual([idx(0, 1)]);
    expect(wrongMessage(P, [idx(0, 1)])).toBe('ヨコの1、2文字目が違います。');
    expect(wrongMessage(P, [])).toContain('ありません');
  });

  it('全マスを正解で埋めるとクリア', () => {
    const cells = P.grid.join('').split('').map((ch) => (ch === '#' ? '' : ch));
    expect(isSolved(P, cells)).toBe(true);
    cells[0] = 'ズ';
    expect(isSolved(P, cells)).toBe(false);
  });
});

describe('日替わり', () => {
  const list = [P, { ...P, id: 'b' }, { ...P, id: 'c' }];

  it('EPOCH の日が1問目、N日目は N+1 問目', () => {
    expect(daysSinceEpoch(CROSSWORD_EPOCH)).toBe(0);
    expect(puzzleIndexOf('2026-12-20', 3, '2026-12-19')).toBe(1);
    expect(puzzleOf('2026-12-21', list, '2026-12-19')?.id).toBe('c');
  });

  it('EPOCH より前は1問目', () => {
    expect(puzzleIndexOf('2026-01-01', 3, '2026-12-19')).toBe(0);
  });

  it('問題数を超えた日は準備中（null）で、周回しない', () => {
    expect(puzzleIndexOf('2026-12-22', 3, '2026-12-19')).toBeNull();
    expect(puzzleOf('2027-12-22', list, '2026-12-19')).toBeNull();
  });

  it('月・年をまたいでも日数を数え違えない', () => {
    expect(daysSinceEpoch('2027-03-01', '2027-02-28')).toBe(1);
    expect(daysSinceEpoch('2028-03-01', '2028-02-28')).toBe(2);
    expect(daysSinceEpoch('2027-01-01', '2026-12-31')).toBe(1);
  });

  it('過去の問題の一覧は今日から8日ぶん。EPOCH より前の日は出さない', () => {
    expect(recentDates('2027-01-10', 8, '2026-12-19')).toHaveLength(8);
    expect(recentDates('2026-12-21', 8, '2026-12-19')).toEqual(['2026-12-21', '2026-12-20', '2026-12-19']);
  });

  it('連続記録はその日の問題をその日に解いたときだけ', () => {
    expect(streakDateFor('2026-12-19', '2026-12-19')).toBe('2026-12-19');
    expect(streakDateFor('2026-12-18', '2026-12-19')).toBeUndefined();
  });
});

describe('共有文', () => {
  it('日付・タイム・ヒントの有無・URL。答えの文字は入れない', () => {
    const text = shareText({ dateKey: '2026-12-19', timeMs: 252_000, hinted: false, url: 'https://hasokon.com/games/mini-crossword/' });
    expect(text).toBe('ミニ・クロスワード 12/19 クリア 4:12（ヒントなし）\nhttps://hasokon.com/games/mini-crossword/');
    expect(shareText({ dateKey: '2026-12-19', timeMs: 1000, hinted: true, url: 'u' })).toContain('ヒントあり');
    for (const entry of entriesOf(P.grid)) expect(text).not.toContain(entry.answer);
  });

  it('clockOf は 分:秒', () => {
    expect(clockOf(0)).toBe('0:00');
    expect(clockOf(65_400)).toBe('1:05');
  });
});
