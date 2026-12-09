import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  MAX_ROWS,
  convertCell,
  csvToJson,
  decodeCsvBytes,
  defaultFormulaGuard,
  detectDelimiter,
  encodeOutput,
  encodeShiftJis,
  jsonToCsv,
  needsFormulaGuard,
  normalizeHeaders,
  parseCsv,
  readJsonInput,
  renderJson,
  type CsvWriteOptions,
} from '@/lib/csv-json';
import { checkJson } from '@/lib/json-seikei';
import { tools } from '@/lib/registry';

// 仕様: docs/features/csv-json-henkan.md「受け入れ条件・テスト」

const OFF: CsvWriteOptions = { delimiter: ',', newline: 'crlf', formulaGuard: false };
const ON: CsvWriteOptions = { ...OFF, formulaGuard: true };

const objects = (text: string, typed = false) => {
  const r = csvToJson(text, { delimiter: 'auto', header: true, typed });
  if (!r.ok) throw new Error(r.message);
  return r;
};

describe('1. RFC 4180 の読み取り', () => {
  it('" 囲み・"" ・セル内の CRLF / LF・空のフィールド', () => {
    const csv = 'a,b,c\r\n"x,1","say ""hi""",\r\n"line1\r\nline2","l1\nl2",z\r\n';
    const { rows } = parseCsv(csv, ',');
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['x,1', 'say "hi"', ''],
      ['line1\r\nline2', 'l1\nl2', 'z'],
    ]);
  });

  it('末尾の改行のあり・なしで同じ結果', () => {
    expect(parseCsv('a,b\n1,2', ',').rows).toEqual(parseCsv('a,b\n1,2\n', ',').rows);
    expect(parseCsv('a,b\r\n1,2\r\n', ',').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('末尾の空のフィールド（区切りで終わる行）を落とさない', () => {
    expect(parseCsv('a,b,\n1,,', ',').rows).toEqual([
      ['a', 'b', ''],
      ['1', '', ''],
    ]);
  });

  it('行番号はセル内の改行も数えた物理行', () => {
    const { rowLines } = parseCsv('h\n"a\nb"\nc\n', ',');
    expect(rowLines).toEqual([1, 2, 4]);
  });

  it('空の行は飛ばす', () => {
    expect(parseCsv('a\n\n1\n\n', ',').rows).toEqual([['a'], ['1']]);
  });
});

describe('2. 文字コード', () => {
  // ①・髙・半角カナを含む。Shift_JIS のバイト列は TextDecoder で確かめた値
  const text = '名前,記号\r\n髙橋,①\r\nｶﾅ,ｱｲｳ\r\n';
  const expected = [
    { 名前: '髙橋', 記号: '①' },
    { 名前: 'ｶﾅ', 記号: 'ｱｲｳ' },
  ];

  it('Shift_JIS のバイト列を判別して読み、UTF-8 と同じ JSON になる', () => {
    const enc = encodeShiftJis(text);
    if (!enc.ok) throw new Error('encode');
    // 髙（IBM 拡張）は 0xFB 0xFC、① は 0x87 0x40
    expect(Array.from(enc.bytes.slice(11, 13))).toEqual([0xfb, 0xfc]);
    const decoded = decodeCsvBytes(enc.bytes);
    expect(decoded.charset).toBe('shift_jis');
    expect(decoded.text).toBe(text);
    const fromSjis = objects(decoded.text).records;
    const fromUtf8 = objects(decodeCsvBytes(new TextEncoder().encode(text)).text).records;
    expect(fromSjis).toEqual(expected);
    expect(fromUtf8).toEqual(expected);
  });

  it('BOM 付き UTF-8 は UTF-8 と確定し、BOM を値に混ぜない', () => {
    const enc = encodeOutput(text, 'utf8-bom');
    if (!enc.ok) throw new Error('encode');
    expect(Array.from(enc.bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const decoded = decodeCsvBytes(enc.bytes);
    expect(decoded).toMatchObject({ charset: 'utf-8', bom: true });
    expect(decoded.text.charCodeAt(0)).not.toBe(0xfeff);
    const r = objects(decoded.text);
    expect(r.headers).toEqual(['名前', '記号']);
    expect(r.records).toEqual(expected);
  });

  it('文字列の先頭に BOM が残っていても見出しに混ぜない', () => {
    expect(objects('﻿id,name\n1,a').headers).toEqual(['id', 'name']);
  });

  it('手で文字コードを指定して読み直せる', () => {
    const enc = encodeShiftJis(text);
    if (!enc.ok) throw new Error('encode');
    expect(decodeCsvBytes(enc.bytes, 'utf-8').text).not.toBe(text);
    expect(decodeCsvBytes(enc.bytes, 'shift_jis').text).toBe(text);
  });
});

describe('3. 区切り文字の自動判定', () => {
  it('カンマ・タブ・セミコロン', () => {
    expect(detectDelimiter('a,b,c\n1,2,3\n4,5,6')).toBe(',');
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t');
    expect(detectDelimiter('a;b;c\n1,5;2,5;3\n4;5;6')).toBe(';');
    expect(detectDelimiter('a|b\n1|2')).toBe('|');
  });

  it('" 囲みのセル内にカンマが多くても誤判定しない', () => {
    const tsv = 'name\tmemo\n"x"\t"a,b,c,d,e,f"\ny\t"1,2,3,4"\n';
    expect(detectDelimiter(tsv)).toBe('\t');
    const csv = 'name,memo\n"山田","東京都,港区,1-2-3; 4F"\n"佐藤","a,b,c"\n';
    expect(detectDelimiter(csv)).toBe(',');
  });

  it('1 列だけならカンマ', () => {
    expect(detectDelimiter('a\nb\nc')).toBe(',');
  });
});

describe('4. 「数値・真偽・空を変換」の規則', () => {
  it.each(['0123', '12345678901234567', '1e5', '1.50', '+1', '.5', '１２３', '1,000', 'NaN', 'Infinity', '-0'])(
    '%s は文字列のまま',
    (s) => {
      expect(convertCell(s)).toBe(s);
    },
  );

  it.each([
    ['-5', -5],
    ['1.5', 1.5],
    ['0', 0],
    ['123', 123],
  ])('%s は数値', (s, n) => {
    expect(convertCell(s)).toBe(n);
  });

  it('真偽は小文字ちょうど、空は null', () => {
    expect(convertCell('true')).toBe(true);
    expect(convertCell('false')).toBe(false);
    expect(convertCell('TRUE')).toBe('TRUE');
    expect(convertCell('')).toBe(null);
    expect(convertCell(' ')).toBe(' ');
  });

  it('既定（すべて文字列）では先頭 0 を消さない。変換したときは残した件数を返す', () => {
    const csv = '郵便番号,金額,名前\n0123456,1000,a\n1500001,1.50,b\n';
    expect(objects(csv).records[0]).toEqual({ 郵便番号: '0123456', 金額: '1000', 名前: 'a' });
    const typed = objects(csv, true);
    expect(typed.records).toEqual([
      { 郵便番号: '0123456', 金額: 1000, 名前: 'a' },
      { 郵便番号: 1500001, 金額: '1.50', 名前: 'b' },
    ]);
    expect(typed.keptAsString).toBe(2);
  });
});

describe('見出し', () => {
  it('重複・空を付け直す', () => {
    expect(normalizeHeaders(['氏名', '', '氏名', '氏名'])).toEqual({
      headers: ['氏名', '列2', '氏名_2', '氏名_3'],
      renamed: [
        { column: 2, from: '', to: '列2' },
        { column: 3, from: '氏名', to: '氏名_2' },
        { column: 4, from: '氏名', to: '氏名_3' },
      ],
    });
  });

  it('付け直した名前が元の見出しとぶつからない', () => {
    expect(normalizeHeaders(['a', 'a', 'a_2']).headers).toEqual(['a', 'a_3', 'a_2']);
    expect(normalizeHeaders(['', '列1']).headers).toEqual(['列1_2', '列1']);
  });

  it('見出しなしは配列の配列', () => {
    const r = csvToJson('1,2\n3,4', { delimiter: ',', header: false, typed: true });
    expect(r.ok && r.records).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });
});

describe('出力の形', () => {
  it('整形・1 行・JSON Lines', () => {
    const recs = [{ a: '1' }, { a: '2' }];
    expect(renderJson(recs, 'minify')).toBe('[{"a":"1"},{"a":"2"}]');
    expect(renderJson(recs, 'jsonl')).toBe('{"a":"1"}\n{"a":"2"}\n');
    expect(renderJson(recs, 'pretty')).toContain('\n  {\n    "a": "1"');
  });
});

describe('5. JSON → CSV → JSON の往復', () => {
  it('平らなオブジェクト配列は値が一致する（文字列モード・対策オフ）', () => {
    const data = [
      { id: '001', name: '山田, 太郎', memo: '1行目\n2行目', quote: 'say "hi"', n: '-5', tel: '+81-90-0000-0000' },
      { id: '002', name: '佐藤', memo: '', quote: '=1+1', n: '-1.5', tel: '@SUM(A1)' },
    ];
    const csv = jsonToCsv(JSON.stringify(data), OFF);
    if (!csv.ok) throw new Error(csv.message);
    expect(csv.guarded).toBe(0);
    expect(objects(csv.text).records).toEqual(data);
  });

  it('キーの欠けた行は空セル。列はキーの和集合を最初に現れた順', () => {
    const csv = jsonToCsv('[{"a":1,"b":2},{"c":3,"a":4}]', OFF);
    expect(csv.ok && csv.text).toBe('a,b,c\r\n1,2,\r\n4,,3\r\n');
  });

  it('数値は元の書き方のまま（大きい整数・1.50 を丸めない）、null は空、真偽は true/false', () => {
    const csv = jsonToCsv('[{"id":12345678901234567890,"p":1.50,"x":null,"f":false}]', OFF);
    expect(csv.ok && csv.text).toBe('id,p,x,f\r\n12345678901234567890,1.50,,false\r\n');
  });

  it('LF・タブ区切りも選べる', () => {
    const csv = jsonToCsv('[{"a":"x\\ty","b":2}]', { delimiter: '\t', newline: 'lf', formulaGuard: false });
    expect(csv.ok && csv.text).toBe('a\tb\n"x\ty"\t2\n');
  });
});

describe('JSON → CSV の入力', () => {
  it('配列の配列はそのまま', () => {
    const csv = jsonToCsv('[["a","b"],[1,"x,y"]]', OFF);
    expect(csv.ok && csv.text).toBe('a,b\r\n1,"x,y"\r\n');
    expect(csv.ok && csv.kind).toBe('arrays');
  });

  it('JSON Lines を受け付ける', () => {
    const r = readJsonInput('{"a":1}\n{"a":2}\n\n{"a":3}\n');
    expect(r.ok && r.jsonLines).toBe(true);
    expect(r.ok && r.items.length).toBe(3);
  });

  it('JSON の誤りは json-seikei と同じ言い回し', () => {
    const bad = '[{"a": 1,}]';
    const r = readJsonInput(bad);
    const c = checkJson(bad);
    expect(r.ok).toBe(false);
    expect(c.ok).toBe(false);
    if (!r.ok && !c.ok) {
      expect(r.message).toBe(c.message);
      expect(r.hint).toBe(c.hint);
      expect(r.line).toBe(c.line);
    }
  });

  it('JSON Lines の途中の誤りは行番号を出す', () => {
    const r = readJsonInput('{"a":1}\n{"a":2}\n{"a":}\n');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/^JSON Lines の 3 行目/);
  });

  it('オブジェクト・配列以外は日本語のエラー', () => {
    expect(readJsonInput('123').ok).toBe(false);
    expect(readJsonInput('[1,2]').ok).toBe(false);
    expect(readJsonInput('[[1],{"a":1}]').ok).toBe(false);
  });

  it('オブジェクト1つは 1 行の表', () => {
    const csv = jsonToCsv('{"a":1}', OFF);
    expect(csv.ok && csv.text).toBe('a\r\n1\r\n');
  });
});

describe('入れ子を平らにする', () => {
  it('ドットでつなぐ。深さ 3 を超えた・配列の値は JSON の文字列にして数える', () => {
    const json = JSON.stringify([
      { 名前: 'a', 住所: { 都道府県: '東京都', 市区町村: '港区' }, タグ: ['x', 'y'], d: { e: { f: { g: 1 } } } },
    ]);
    const csv = jsonToCsv(json, OFF);
    if (!csv.ok) throw new Error(csv.message);
    expect(csv.preview[0]).toEqual(['名前', '住所.都道府県', '住所.市区町村', 'タグ', 'd.e.f']);
    expect(csv.preview[1]).toEqual(['a', '東京都', '港区', '["x","y"]', '{"g":1}']);
    expect(csv.jsonCells).toBe(2);
  });

  it('10. 列名の衝突は後から現れたほうに _2', () => {
    const json = JSON.stringify([{ '住所.市区町村': '元のキー' }, { 住所: { 市区町村: '入れ子' } }]);
    const csv = jsonToCsv(json, OFF);
    if (!csv.ok) throw new Error(csv.message);
    expect(csv.preview[0]).toEqual(['住所.市区町村', '住所.市区町村_2']);
    expect(csv.preview.slice(1)).toEqual([
      ['元のキー', ''],
      ['', '入れ子'],
    ]);
    expect(csv.renamed).toEqual([{ path: ['住所', '市区町村'], from: '住所.市区町村', to: '住所.市区町村_2' }]);
  });

  it('CSV → JSON はドット付きの見出しを入れ子に戻さない', () => {
    expect(objects('住所.市区町村\n港区').records).toEqual([{ '住所.市区町村': '港区' }]);
  });
});

describe('6. Shift_JIS 出力', () => {
  it('絵文字を含むと位置つきのエラーで止まる（黙って ? にしない）', () => {
    const r = encodeOutput('a,b\r\n1,晴れ😀\r\n', 'sjis');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r).toMatchObject({ char: '😀', line: 2, column: 5, count: 1 });
  });

  it('機種依存文字・半角カナ・¥ を書き出せ、読み戻すと同じ', () => {
    const text = '①㈱髙ｱ¥～－\r\n';
    const r = encodeShiftJis(text);
    if (!r.ok) throw new Error('encode');
    expect(new TextDecoder('shift_jis').decode(r.bytes)).toBe(text.replace('¥', '\\'));
  });
});

describe('7. 数式インジェクション対策', () => {
  it('=・@・+81-…・- だけには付け、-5・-1.5・+3 には付けない', () => {
    for (const s of ['=1+1', '@SUM(A1)', '+81-90-0000-0000', '-', '\tx', '\rx']) expect(needsFormulaGuard(s)).toBe(true);
    for (const s of ['-5', '-1.5', '+3', '.5', 'abc', '']) expect(needsFormulaGuard(s)).toBe(false);
  });

  it("オンなら先頭に ' を付けて件数を返す。オフなら付けない", () => {
    const json = JSON.stringify([{ a: '=1+1', b: '-5', c: '@SUM(A1)', d: '+81-90-0000-0000', e: '-', f: '-1.5' }]);
    const on = jsonToCsv(json, ON);
    expect(on.ok && on.text).toBe("a,b,c,d,e,f\r\n'=1+1,-5,'@SUM(A1),'+81-90-0000-0000,'-,-1.5\r\n");
    expect(on.ok && on.guarded).toBe(4);
    const off = jsonToCsv(json, OFF);
    expect(off.ok && off.text).toBe('a,b,c,d,e,f\r\n=1+1,-5,@SUM(A1),+81-90-0000-0000,-,-1.5\r\n');
  });

  it("JSON で数値だったセルには付けない（指数表記の -1.5e-7 も数値のまま）。文字列の '-1.5e-7' には付ける", () => {
    const on = jsonToCsv('[{"v":-1.5e-7,"s":"-1.5e-7","w":-5}]', ON);
    expect(on.ok && on.text).toBe("v,s,w\r\n-1.5e-7,'-1.5e-7,-5\r\n");
    expect(on.ok && on.guarded).toBe(1);
    const arrays = jsonToCsv('[["v"],[-2E+3],["=1"]]', ON);
    expect(arrays.ok && arrays.text).toBe("v\r\n-2E+3\r\n'=1\r\n");
  });

  it('BOM なし UTF-8 を選ぶと既定がオフ、Excel 向けはオン', () => {
    expect(defaultFormulaGuard('utf8')).toBe(false);
    expect(defaultFormulaGuard('utf8-bom')).toBe(true);
    expect(defaultFormulaGuard('sjis')).toBe(true);
  });
});

describe('8. 壊れた行の指摘', () => {
  it('閉じていない " を行番号つきで報告する', () => {
    const r = objects('a,b\n1,2\n3,"oops\n4,5\n');
    expect(r.issues.some((x) => x.kind === 'quote' && x.line === 3)).toBe(true);
    expect(r.issues.find((x) => x.kind === 'quote')!.message).toContain('この行から最後まで1つのセルとして読まれています');
  });

  it('列数が見出しと違う行を行番号つきで。最大 20 件＋件数', () => {
    const lines = ['a,b'];
    for (let i = 0; i < 25; i++) lines.push('1,2,3');
    const r = objects(lines.join('\n'));
    expect(r.issueCount).toBe(25);
    expect(r.issues).toHaveLength(20);
    expect(r.issues[0]).toMatchObject({ line: 2, kind: 'columns' });
    expect(r.records[0]).toEqual({ a: '1', b: '2' });
  });

  it('見出しなしで列が多い行は、全セルを残し「捨てました」と書かない', () => {
    const r = csvToJson('a,b\n1,2,3\n', { delimiter: ',', header: false, typed: false });
    if (!r.ok) throw new Error(r.message);
    expect(r.records).toEqual([
      ['a', 'b'],
      ['1', '2', '3'],
    ]);
    expect(r.issues[0].message).toBe('2 行目は 3 列あります（1 行目は 2 列）。');
  });

  it('見出しが __proto__ の列も黙って消さない', () => {
    const r = objects('__proto__,name\nx,y\n');
    expect(r.records).toHaveLength(1);
    expect(Object.keys(r.records[0])).toEqual(['__proto__', 'name']);
    expect(renderJson(r.records, 'minify')).toBe('[{"__proto__":"x","name":"y"}]');
    expect(Object.getPrototypeOf(r.records[0])).toBe(Object.prototype);
  });

  it('列が足りない行は空で埋める', () => {
    const r = objects('a,b,c\n1\n');
    expect(r.records).toEqual([{ a: '1', b: '', c: '' }]);
    expect(r.issues[0].message).toContain('2 行目は 1 列');
  });
});

describe('大きさの上限', () => {
  it(`${MAX_ROWS} 行を超えたら止め、先頭だけを選べる`, () => {
    const big = 'a\n' + '1\n'.repeat(MAX_ROWS + 5);
    const stop = csvToJson(big, { delimiter: ',', header: true, typed: false });
    expect(stop.ok).toBe(false);
    if (!stop.ok) expect(stop.reason).toBe('too-many-rows');
    const head = csvToJson(big, { delimiter: ',', header: true, typed: false, allowTruncate: true });
    expect(head.ok && head.rowCount).toBe(MAX_ROWS);
    expect(head.ok && head.truncated).toBe(true);
  });
});

describe('9. 純関数・registry', () => {
  const src = readFileSync(fileURLToPath(new URL('../lib/csv-json.ts', import.meta.url)), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('lib/csv-json.ts は fetch・DOM に依存しない', () => {
    expect(code).not.toMatch(/\bfetch\s*\(/);
    expect(code).not.toMatch(/\b(document|window|XMLHttpRequest|navigator|localStorage)\b/);
    expect(code).not.toMatch(/from ['"]react/);
  });

  it('画面も通信しない', () => {
    for (const f of ['Calculator.tsx', 'csv-json.worker.ts']) {
      const ui = readFileSync(fileURLToPath(new URL(`../app/csv-json/${f}`, import.meta.url)), 'utf8');
      expect(ui).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|dangerouslySetInnerHTML/);
    }
  });

  it('stage は wip、json-seikei と両向きの関連', () => {
    const t = tools.find((x) => x.slug === 'csv-json')!;
    expect(t.stage).toBe('wip');
    expect(t.category).toBe('計算・変換');
    expect(t.related).toEqual(['json-seikei', 'text-hikaku', 'base64', 'mojibake']);
    expect(tools.find((x) => x.slug === 'json-seikei')!.related).toContain('csv-json');
  });
});
