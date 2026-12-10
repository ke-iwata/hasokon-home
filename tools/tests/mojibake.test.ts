import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { encodeCandidates, roundtripTable, shiftJisTable } from '@/lib/charset-encode';
import { encodeShiftJis } from '@/lib/csv-json';
import {
  CP1252_FRAGILE_BYTES,
  MAX_INPUT_CHARS,
  MOJIBAKE_CHARSETS,
  MOJIBAKE_TRACK,
  NOT_FOUND_MESSAGE,
  SAMPLE_INPUT,
  UNRECOVERABLE_MESSAGE,
  restoreMojibake,
  restoreWith,
  type MojibakeResult,
} from '@/lib/mojibake';

// 仕様: docs/features/mojibake-fukugen.md「受け入れ条件・テスト」
// 化けた文字列はすべてここで TextDecoder を使って作る（化けた文字を手で書かない）

const enc = new TextEncoder();
const dec = (charset: string, bytes: Uint8Array) => new TextDecoder(charset).decode(bytes);
/** UTF-8 で書いて B で読む */
const u8As = (charset: string, s: string) => dec(charset, enc.encode(s));
const sjisBytes = (s: string) => {
  const r = encodeShiftJis(s);
  if (!r.ok) throw new Error(`Shift_JIS で表せない: ${s}`);
  return r.bytes;
};
const eucBytes = (s: string) => Uint8Array.from([...s].flatMap((ch) => encodeCandidates(ch, 'euc-jp', 'output')![0]));
const FRAGILE = /[\u0081\u008d\u008f\u0090\u009d]/g;

function top(r: MojibakeResult) {
  if (r.kind !== 'restored') throw new Error(`候補がない: ${r.kind}`);
  return r.candidates[0];
}

describe('よくある化けが1位で戻る（受け入れ条件 1）', () => {
  test('UTF-8 を Shift_JIS で読んだ「こんにちは」（サンプル）', () => {
    expect(SAMPLE_INPUT).toBe(u8As('shift_jis', 'こんにちは'));
    const c = top(restoreMojibake(SAMPLE_INPUT));
    expect(c.text).toBe('こんにちは');
    expect([c.from, c.via, c.stages]).toEqual(['utf-8', 'shift_jis', 1]);
    expect(c.lostCount).toBe(0);
    expect(c.explanation).toEqual(['UTF-8 で書かれた文章を Shift_JIS として読んだときの化けです。']);
    expect(c.track).toBe('utf8-sjis');
  });

  test('UTF-8 を Windows-1252 で読んだ「こんにちは」', () => {
    const c = top(restoreMojibake(u8As('windows-1252', 'こんにちは')));
    expect(c.text).toBe('こんにちは');
    expect([c.from, c.via]).toEqual(['utf-8', 'windows-1252']);
    expect(c.track).toBe('utf8-cp1252');
  });

  test('EUC-JP を Shift_JIS で読んだ「ありがとう」', () => {
    const c = top(restoreMojibake(dec('shift_jis', eucBytes('ありがとう'))));
    expect(c.text).toBe('ありがとう');
    expect([c.from, c.via]).toEqual(['euc-jp', 'shift_jis']);
  });

  test('Shift_JIS を EUC-JP で読んだもの・UTF-8 を EUC-JP で読んだもの以外の向きも戻る', () => {
    expect(top(restoreMojibake(dec('windows-1252', sjisBytes('文字化けを直します')))).text).toBe('文字化けを直します');
    expect(top(restoreMojibake(dec('windows-1252', eucBytes('文字化けを直します')))).text).toBe('文字化けを直します');
  });

  test('ISO-2022-JP（JIS）を UTF-8 で読んだもの', () => {
    const jis = Uint8Array.from([0x1b, 0x24, 0x42, 0x24, 0x33, 0x24, 0x73, 0x24, 0x4b, 0x24, 0x41, 0x24, 0x4f, 0x1b, 0x28, 0x42]);
    expect(dec('iso-2022-jp', jis)).toBe('こんにちは');
    const c = top(restoreMojibake(dec('utf-8', jis)));
    expect(c.text).toBe('こんにちは');
    expect(c.from).toBe('iso-2022-jp');
  });
});

describe('U+FFFD を含む実際の化けを部分的に戻す（受け入れ条件 2）', () => {
  const cases = ['テスト', 'ありがとうございます', 'お世話になっております。'];

  test.each(cases)('%s：失われた文字の位置と数が返り、ほかの文字は元と一致する', (s) => {
    const garbled = u8As('shift_jis', s);
    expect(garbled).toContain('�');
    const r = restoreWith(garbled, 'utf-8', 'shift_jis')!;
    const orig = [...s];
    expect(r.total).toBe(orig.length);
    expect(r.lostCount).toBeGreaterThan(0);
    expect(r.lostPositions).toHaveLength(r.lostCount);
    [...r.text].forEach((ch, i) => {
      if (r.lostPositions.includes(i)) expect(ch).toBe('�');
      else expect(ch).toBe(orig[i]);
    });
    // U+FFFD を「・」にした（メモ帳などで貼り直した）文字列でも同じ
    expect(restoreWith(garbled.replaceAll('�', '・'), 'utf-8', 'shift_jis')).toEqual(r);
  });

  test('ありがとうございます・お世話になっております。は自動で1位に出て、失われた所に印が付く', () => {
    const a = top(restoreMojibake(u8As('shift_jis', 'ありがとうございます')));
    expect(a.text).toBe('ありがと��ざいま�');
    expect(a.lostPositions).toEqual([4, 5, 9]);
    expect(a.segments.filter((s) => s.lost).map((s) => s.text)).toEqual(['��', '�']);
    expect(a.lostNote).toBe('一部の文字（3文字）は元の情報が失われています。色の付いた所は、元のファイル・メールを文字コードを指定して開き直すと読めます。');

    const o = top(restoreMojibake(u8As('shift_jis', 'お世話になっております。')));
    expect(o.text).toBe('お世話になっております�');
    expect(o.lostCount).toBe(1);
    expect(top(restoreMojibake(u8As('shift_jis', 'お世話になっております。').replaceAll('�', '・'))).text).toBe(o.text);
  });

  test('「テスト」はすべての文字が失われるので「戻せません」（・にしたものも）', () => {
    for (const s of [u8As('shift_jis', 'テスト'), u8As('shift_jis', 'テスト').replaceAll('�', '・')]) {
      const r = restoreMojibake(s);
      expect(r.kind).toBe('unrecoverable');
    }
  });
});

describe('Windows-1252 で消えたバイトを補う（受け入れ条件 3）', () => {
  test.each(['こんにちは', 'ありがとうございます', 'お世話になっております。', 'テスト'])('%s：U+0081 ほかを取り除いても全部戻る', (s) => {
    const full = u8As('windows-1252', s);
    const stripped = full.replace(FRAGILE, '');
    const c = top(restoreMojibake(stripped));
    expect(c.text).toBe(s);
    expect(c.lostCount).toBe(0);
    expect(c.via).toBe('windows-1252');
  });

  test('取り除いた例に、5バイトのどれかが本当に含まれていた（前提の確認）', () => {
    expect(u8As('windows-1252', 'こんにちは').match(FRAGILE)?.length).toBe(4);
    expect(CP1252_FRAGILE_BYTES.map((b) => dec('windows-1252', Uint8Array.of(b)))).toEqual(['\u0081', '\u008d', '\u008f', '\u0090', '\u009d']);
  });

  test.each(['株式会社', '東京都千代田区', '氏名', '住所'])('漢字だけの「%s」も戻る', (s) => {
    const c = top(restoreMojibake(u8As('windows-1252', s)));
    expect(c.text).toBe(s);
    expect(c.via).toBe('windows-1252');
    expect(c.lostCount).toBe(0);
  });

  test('0x81 ほかを取り除いた漢字だけの化けも、補い方が1通りなら全部戻る', () => {
    for (const s of ['東京都千代田区', '会社']) {
      const c = top(restoreMojibake(u8As('windows-1252', s).replace(FRAGILE, '')));
      expect(c.text).toBe(s);
    }
  });

  test('「式」と「弁」のように消えたバイトだけが違う字は、取り除いた形からは区別できない（前提の確認）', () => {
    // 式＝E5 BC 8F・弁＝E5 BC 81。0x8F も 0x81 も貼るときに消えるので、化けた文字列がまったく同じになる
    expect(u8As('windows-1252', '株式会社').replace(FRAGILE, '')).toBe(u8As('windows-1252', '株弁会社').replace(FRAGILE, ''));
  });

  test('NBSP（U+00A0）が普通の空白になった「ただいま」も戻る', () => {
    const full = u8As('windows-1252', 'ただいま');
    expect(full).toContain(' ');
    const pasted = full.replace(FRAGILE, '').replaceAll(' ', ' ');
    expect(top(restoreMojibake(pasted)).text).toBe('ただいま');
  });
});

describe('機種依存文字と半角カナ（受け入れ条件 4）', () => {
  const s = '①髙㈱ﾊﾝｶｸの株式会社';

  test('UTF-8 を Windows-1252 で読んだもの', () => {
    expect(restoreWith(u8As('windows-1252', s), 'utf-8', 'windows-1252')!.text).toBe(s);
  });

  test('Shift_JIS を Windows-1252 で読んだもの', () => {
    expect(restoreWith(dec('windows-1252', sjisBytes(s)), 'shift_jis', 'windows-1252')!.text).toBe(s);
  });

  test('EUC-JP を Shift_JIS で読んだもの（髙は EUC-JP の IBM 拡張の行が Shift_JIS で読めず失われるので外す）', () => {
    const t = s.replace('髙', '');
    const r = restoreWith(dec('shift_jis', eucBytes(t)), 'euc-jp', 'shift_jis')!;
    expect(r.text).toBe(t);
    expect(r.lostCount).toBe(0);
  });

});

describe('戻せないもの・化けていないもの（受け入れ条件 5・6）', () => {
  test('Shift_JIS を UTF-8 で読んだもの（����ɂ��� 型）は「戻せません」', () => {
    const garbled = dec('utf-8', sjisBytes('こんにちは'));
    expect(garbled).toContain('�');
    const r = restoreMojibake(garbled);
    expect(r).toEqual({ kind: 'unrecoverable', message: UNRECOVERABLE_MESSAGE, truncated: false });
  });

  test.each(['今日はいい天気ですね。', '東京・大阪・名古屋', 'お世話になっております。山田です。', 'hello world', '123-4567', 'Café crème à la française, naïve résumé', 'Ich möchte Grüße schicken'])('化けていない「%s」は候補 0 件', (s) => {
    const r = restoreMojibake(s);
    expect(r.kind).toBe('not-found');
    if (r.kind === 'not-found') expect(r.message).toBe(NOT_FOUND_MESSAGE);
  });

  test('空の入力', () => {
    expect(restoreMojibake('')).toEqual({ kind: 'empty', truncated: false });
    expect(restoreMojibake('  \n')).toEqual({ kind: 'empty', truncated: false });
  });
});

describe('二重の化け（受け入れ条件 7）', () => {
  test('(a) 2段とも U+FFFD が出ない文は、1段目と2段目の説明つきで全部戻る', () => {
    const pool = ['本日', '住所', '日本語', '東京都', '会議室'];
    const clean = pool.filter((s) => {
      const m1 = u8As('shift_jis', s);
      return !m1.includes('�') && !u8As('shift_jis', m1).includes('�');
    });
    // 前提：そういう文が少なくとも1つある
    expect(clean.length).toBeGreaterThan(0);
    for (const s of clean) {
      const twice = u8As('shift_jis', u8As('shift_jis', s));
      const c = top(restoreMojibake(twice));
      expect(c.text).toBe(s);
      expect(c.stages).toBe(2);
      expect(c.explanation).toHaveLength(2);
      expect(c.explanation[0]).toMatch(/^1 段目：UTF-8 で書かれた文章を Shift_JIS として読んで/);
      expect(c.explanation[1]).toMatch(/^2 段目：/);
      expect(c.track).toBe('x2-utf8-sjis');
    }
  });

  test('(b)「こんにちは」の二重の化けは部分的に戻る', () => {
    const twice = u8As('shift_jis', u8As('shift_jis', 'こんにちは'));
    expect(twice).toContain('�');
    const r = restoreWith(twice, 'utf-8', 'shift_jis', 2)!;
    expect(r.total).toBe(5);
    expect(r.text.startsWith('こん')).toBe(true);
    expect(r.lostCount).toBeGreaterThan(0);
    expect(r.lostCount).toBeLessThan(5);
  });
});

describe('逆向きの表（受け入れ条件 8）', () => {
  test.each(['shift_jis', 'euc-jp'] as const)('%s：全 2 バイトについて「読む → 書き戻す」の候補に元のバイト列が含まれる', (cs) => {
    const d = new TextDecoder(cs);
    const table = roundtripTable(cs);
    let checked = 0;
    for (let a = 0x80; a <= 0xff; a++) {
      for (let b = 0x40; b <= 0xff; b++) {
        const ch = d.decode(Uint8Array.of(a, b));
        if (ch === '�' || [...ch].length !== 1) continue;
        const list = table.get(ch);
        expect(list?.some((x) => x.length === 2 && x[0] === a && x[1] === b), `${cs} ${a.toString(16)} ${b.toString(16)} ${ch}`).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(6000);
  });

  test('roundtrip は同じ字の複数のバイト列をすべて返す（∵ は 81E6・879A・FA5B）', () => {
    const list = encodeCandidates('∵', 'shift_jis', 'roundtrip')!;
    expect(list.map((b) => b.map((x) => x.toString(16)).join(''))).toEqual(expect.arrayContaining(['81e6', '879a', 'fa5b']));
    expect(encodeCandidates('∵', 'shift_jis', 'output')).toEqual([[0x81, 0xe6]]);
  });

  test('Windows-1252 は 256 バイトすべてが1文字に読まれ、書き戻せる', () => {
    const d = new TextDecoder('windows-1252');
    for (let b = 0; b <= 0xff; b++) {
      expect(encodeCandidates(d.decode(Uint8Array.of(b)), 'windows-1252', 'roundtrip')).toContainEqual([b]);
    }
  });

  test('output の表は lib/csv-json.ts から移す前と同じ（CSV ⇔ JSON の Shift_JIS 出力が変わらない）', () => {
    // 移す前の shiftJisTable() と同じ作り方
    const before = new Map<number, number>();
    const d = new TextDecoder('shift_jis', { fatal: false });
    for (let lead = 0x81; lead <= 0xfc; lead++) {
      if ((lead >= 0xa0 && lead <= 0xdf) || lead === 0xed || lead === 0xee) continue;
      for (let trail = 0x40; trail <= 0xfc; trail++) {
        if (trail === 0x7f) continue;
        const ch = d.decode(Uint8Array.of(lead, trail));
        if (ch.length !== 1 || ch === '�') continue;
        const cp = ch.charCodeAt(0);
        if (cp >= 0xe000 && cp <= 0xf8ff) continue;
        if (!before.has(cp)) before.set(cp, (lead << 8) | trail);
      }
    }
    before.set(0xa5, 0x5c);
    before.set(0x203e, 0x7e);
    before.set(0x2212, 0x817c);
    expect(shiftJisTable()).toEqual(before);
    const r = encodeShiftJis('名前,髙橋①\r\nﾊﾝｶｸ,¥100');
    expect(r.ok && Array.from(r.bytes)).toEqual([
      0x96, 0xbc, 0x91, 0x4f, 0x2c, 0xfb, 0xfc, 0x8b, 0xb4, 0x87, 0x40, 0x0d, 0x0a, 0xca, 0xdd, 0xb6, 0xb8, 0x2c, 0x5c, 0x31, 0x30, 0x30,
    ]);
  });
});

describe('入力の上限・純関数（受け入れ条件 9・10）', () => {
  test('10 万文字を超える入力は打ち切って truncated: true', () => {
    const long = SAMPLE_INPUT.repeat(Math.ceil((MAX_INPUT_CHARS + 10) / [...SAMPLE_INPUT].length));
    const r = restoreMojibake(long);
    expect(r.truncated).toBe(true);
    expect(top(r).total).toBeLessThanOrEqual(MAX_INPUT_CHARS);
    expect(restoreMojibake(SAMPLE_INPUT).truncated).toBe(false);
  });

  test('上限ちょうどの入力でもメインスレッドを止めない（先頭で組み合わせを絞ってから全文を戻す）', () => {
    const para = 'お世話になっております。本日の会議の資料を送ります。ご確認ください。';
    const garbled = Array.from(u8As('windows-1252', para.repeat(4000))).slice(0, MAX_INPUT_CHARS).join('');
    const normal = para.repeat(4000).slice(0, MAX_INPUT_CHARS);
    restoreMojibake(SAMPLE_INPUT); // 表を作る分（初回だけ）を外す
    for (const s of [garbled, normal]) {
      const t = performance.now();
      restoreMojibake(s);
      // 手元で 50〜130ms。CI のばらつきを見込んだ緩い閾値
      expect(performance.now() - t).toBeLessThan(1500);
    }
    expect(top(restoreMojibake(garbled)).text.startsWith(para)).toBe(true);
    expect(restoreMojibake(normal).kind).toBe('not-found');
  });

  test('長い入力でも、先頭で絞った組み合わせが全文の結果と同じ1位になる', () => {
    const s = 'ありがとう。'.repeat(1000);
    const c = top(restoreMojibake(u8As('windows-1252', s)));
    expect(c.text).toBe(s);
    expect(c.track).toBe('utf8-cp1252');
  });

  test('lib/mojibake.ts・lib/charset-encode.ts は fetch・DOM に依存しない', () => {
    for (const f of ['lib/mojibake.ts', 'lib/charset-encode.ts']) {
      const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      expect(src).not.toMatch(/\bfetch\(|\bdocument\.|\bwindow\.|localStorage|from 'react'/);
    }
  });

  test('charset-guess.ts の Charset 型は広げていない（windows-1252 は mojibake 専用）', () => {
    const src = readFileSync(new URL('../lib/charset-guess.ts', import.meta.url), 'utf8');
    expect(src).toContain("export type Charset = 'utf-8' | 'shift_jis' | 'euc-jp' | 'iso-2022-jp';");
    expect(src).not.toContain('windows-1252');
    expect(MOJIBAKE_CHARSETS).toContain('windows-1252');
    expect(MOJIBAKE_TRACK['windows-1252']).toBe('cp1252');
  });

  test('復元結果にタグが出ても文字列として返すだけ（画面は textContent で描く）', () => {
    const c = top(restoreMojibake(u8As('shift_jis', '<script>alert(1)</script>こんにちは')));
    expect(c.text).toBe('<script>alert(1)</script>こんにちは');
  });
});
