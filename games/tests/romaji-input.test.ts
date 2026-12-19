import { describe, expect, it } from 'vitest';
import {
  EMPTY_ROMAJI,
  flushPending,
  romajiToKana,
  tentativeOf,
  toLargeKana,
  typeAll,
} from '@/lib/romaji-input';

/** 打ち切ったあとの確定字（未確定の n も確定させる） */
function conv(text: string): string {
  const r = typeAll(text);
  return [...r.out, ...flushPending(r.state)].join('');
}

describe('ローマ字の自由入力（romaji-input）', () => {
  it('清音・濁音・半濁音', () => {
    expect(conv('ka')).toBe('カ');
    expect(conv('ga')).toBe('ガ');
    expect(conv('pa')).toBe('パ');
    expect(conv('sakura')).toBe('サクラ');
  });

  it('ヘボン式と訓令式の両方', () => {
    expect(conv('shi')).toBe('シ');
    expect(conv('si')).toBe('シ');
    expect(conv('chi')).toBe('チ');
    expect(conv('ti')).toBe('チ');
    expect(conv('tsu')).toBe('ツ');
    expect(conv('tu')).toBe('ツ');
    expect(conv('fu')).toBe('フ');
    expect(conv('hu')).toBe('フ');
    expect(conv('ja')).toBe('ジヤ');
    expect(conv('zya')).toBe('ジヤ');
    expect(conv('jya')).toBe('ジヤ');
  });

  it('拗音は大きい字で2文字（kya → キ・ヤ）', () => {
    expect(typeAll('kya').out).toEqual(['キ', 'ヤ']);
    expect(conv('sha')).toBe('シヤ');
    expect(conv('tyo')).toBe('チヨ');
  });

  it('促音はツ（kitte → キ・ツ・テ）。xtu・ltu もツ', () => {
    expect(typeAll('kitte').out).toEqual(['キ', 'ツ', 'テ']);
    expect(conv('xtu')).toBe('ツ');
    expect(conv('ltu')).toBe('ツ');
    expect(conv('kippu')).toBe('キツプ');
  });

  it('重ね打ちのあとの子音は次へ持ち越す', () => {
    const r = typeAll('kit');
    const r2 = romajiToKana(r.state, 't');
    expect(r2.out).toEqual(['ツ']);
    expect(r2.state.pending).toBe('t');
  });

  it('長音は ー', () => {
    expect(conv('ke-ki')).toBe('ケーキ');
  });

  it('n の確定：nn・子音の前・アポストロフィ', () => {
    expect(conv('nn')).toBe('ン');
    expect(conv('honka')).toBe('ホンカ');
    expect(conv("kan'i")).toBe('カンイ');
    expect(conv('kani')).toBe('カニ');
    expect(conv('nya')).toBe('ニヤ');
  });

  it('未確定の n は移動・語の最後で ン（flushPending・tentativeOf）', () => {
    const r = typeAll('n');
    expect(r.out).toEqual([]);
    expect(r.state.pending).toBe('n');
    expect(flushPending(r.state)).toEqual(['ン']);
    expect(tentativeOf(r.state)).toBe('ン');
    expect(flushPending(typeAll('k').state)).toEqual([]);
    expect(tentativeOf(typeAll('k').state)).toBeNull();
  });

  it('小さい字の打ち方は大きい字（xa → ア）', () => {
    expect(conv('xa')).toBe('ア');
    expect(conv('la')).toBe('ア');
    expect(conv('xyo')).toBe('ヨ');
    expect(toLargeKana('キャッ')).toBe('キヤツ');
  });

  it('表に無い並びは未確定を捨てて打ち直す', () => {
    expect(conv('kqa')).toBe('クア');
    expect(conv('xz')).toBe('');
  });

  it('大文字・記号以外のキーは無視', () => {
    expect(conv('KA')).toBe('カ');
    expect(romajiToKana(EMPTY_ROMAJI, '1')).toEqual({ state: EMPTY_ROMAJI, out: [] });
  });
});
