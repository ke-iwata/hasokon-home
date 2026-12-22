import { describe, expect, it } from 'vitest';
import { WORDS } from '@/lib/shiritori-words';
import { buildDictionary, countForShibari, endsWithN, DEFAULT_RULES, THEMES, type Theme } from '@/lib/shiritori';
import { decodeNg } from './fixtures/shiritori-ng';

/**
 * ことばの一覧のテスト（docs/features/game-shiritori.md の「テストで固定すること」）。
 */

/** 20 語を保証する頭の字（67 字）。仕様書の表の並びのまま */
const GUARANTEED_HEADS = [
  ...'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわ',
  ...'がぎぐげござじずぜぞだでどばびぶべぼ',
  ...'ぱぴぷぺぽ',
];

/**
 * 日常のことばで 20 語に届かない字の例外表（字・下限・理由）。
 * いまは無い。足すときは下限 10 語以上・理由を1行で書く（例外を増やすより語を探すのが先）
 */
const HEAD_EXCEPTIONS: Record<string, { min: number; reason: string }> = {};

const THEME_MIN: Record<Theme, number> = {
  tabemono: 300,
  doubutsu: 200,
  ienomono: 200,
  shokubutsu: 120,
  norimono: 60,
  karada: 50,
};

function headOf(word: string): string {
  const c = word[0];
  return c === 'ぢ' ? 'じ' : c === 'づ' ? 'ず' : c;
}

describe('しりとりのことばの一覧', () => {
  it('頭の字は 67 字', () => {
    expect(GUARANTEED_HEADS).toHaveLength(67);
    expect(new Set(GUARANTEED_HEADS).size).toBe(67);
  });

  it('全体で 4,000 語以上', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(4000);
  });

  it('ひらがなと「ー」だけ（「ー」で始まらない）', () => {
    for (const w of WORDS) expect(w.kana, w.kana).toMatch(/^[ぁ-ゖ][ぁ-ゖー]*$/);
  });

  it('入れない字（ゐ・ゑ・ゔ）を含まず、小さいかな・「を」・「ん」で始まらない', () => {
    for (const w of WORDS) {
      expect(w.kana, w.kana).not.toMatch(/[ゐゑゔ]/);
      expect(w.kana, w.kana).not.toMatch(/^[ぁぃぅぇぉっゃゅょゎゕゖをん]/);
    }
  });

  it('重複なし', () => {
    const kana = WORDS.map((w) => w.kana);
    const dups = kana.filter((k, i) => kana.indexOf(k) !== i);
    expect(dups).toEqual([]);
  });

  it('禁止語に当たらない', () => {
    const ng = new Set(decodeNg());
    expect(ng.size).toBeGreaterThan(10);
    const hits = WORDS.filter((w) => ng.has(w.kana)).map((w) => w.kana);
    expect(hits).toEqual([]);
  });

  it('67 字それぞれに、その字ではじまり「ん」で終わらない語が 20 語以上ある（例外表を除く）', () => {
    const short: string[] = [];
    for (const h of GUARANTEED_HEADS) {
      const n = WORDS.filter((w) => headOf(w.kana) === h && !endsWithN(w.kana, DEFAULT_RULES)).length;
      const min = HEAD_EXCEPTIONS[h]?.min ?? 20;
      if (n < min) short.push(`${h}:${n}`);
    }
    expect(short).toEqual([]);
  });

  it('例外表の下限は 10 語以上で、理由がある', () => {
    for (const [h, e] of Object.entries(HEAD_EXCEPTIONS)) {
      expect(e.min, h).toBeGreaterThanOrEqual(10);
      expect(e.reason.trim(), h).not.toBe('');
    }
  });

  it('テーマごとの下限', () => {
    const dict = buildDictionary(WORDS);
    for (const t of THEMES) {
      expect(countForShibari(dict, { theme: t, length: 'any' }), t).toBeGreaterThanOrEqual(THEME_MIN[t]);
    }
  });

  it('「やさしい」印のことばが各テーマにあり、「ん」で終わるやさしい語もある（よわいの「わざと負け」用）', () => {
    for (const t of THEMES) expect(WORDS.some((w) => w.theme === t && w.easy), t).toBe(true);
    expect(WORDS.filter((w) => w.easy && endsWithN(w.kana, DEFAULT_RULES)).length).toBeGreaterThan(20);
  });

  it('最初のことば「しりとり」の「り」で、やさしい語が続けられる', () => {
    expect(WORDS.filter((w) => w.easy && w.kana.startsWith('り') && !w.kana.endsWith('ん')).length).toBeGreaterThan(5);
  });
});
