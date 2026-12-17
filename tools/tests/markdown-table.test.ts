import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TO_MARKDOWN,
  EAW_UNICODE_VERSION,
  MAX_INPUT_BYTES,
  MAX_ROWS,
  defaultGuardFor,
  escapeMarkdownCell,
  isNumericCell,
  parseMarkdownTable,
  previewLines,
  readTable,
  splitMarkdownRow,
  stringWidth,
  tableToMarkdown,
  toDelimited,
  type ToMarkdownOptions,
} from '@/lib/markdown-table';
import { writeCsv } from '@/lib/csv-json';

// 仕様: docs/features/markdown-table.md「受け入れ条件・テスト」

const plain: ToMarkdownOptions = { ...DEFAULT_TO_MARKDOWN, pretty: false };

function md(text: string, options: ToMarkdownOptions = plain): string {
  const t = readTable(text);
  if (!t.ok) throw new Error(t.message);
  return tableToMarkdown(t.rows, options).text;
}

describe('表 → Markdown', () => {
  it('タブ区切り 2×3（見た目をそろえるオフ）', () => {
    expect(md('a\tb\nx\ty\nz\tw')).toBe('| a | b |\n| --- | --- |\n| x | y |\n| z | w |\n');
  });

  it('区切りはカンマ・タブを自動で判定し、手でも選べる', () => {
    expect(readTable('a,b\n1,2').ok && readTable('a,b\n1,2')).toMatchObject({ delimiter: ',' });
    expect(readTable('a\tb\n1\t2')).toMatchObject({ delimiter: '\t' });
    const manual = readTable('a,b\tc', '\t');
    expect(manual).toMatchObject({ ok: true, rows: [['a,b', 'c']] });
  });

  it('数値だけの列は右寄せ（---:）', () => {
    expect(md('品目\t金額\nりんご\t1,234\nみかん\t-5\nぶどう\t3.14')).toBe(
      '| 品目 | 金額 |\n| --- | ---: |\n| りんご | 1,234 |\n| みかん | -5 |\n| ぶどう | 3.14 |\n',
    );
  });

  it('数値とみなすもの・みなさないもの', () => {
    for (const s of ['1,234', '-5', '3.14', '+1', '0', '12%', '1,000円', '¥1,000', '.5']) expect(isNumericCell(s), s).toBe(true);
    for (const s of ['１２３', '1,23', 'abc', '', '1-2', '2026/12/17', '１２３円']) expect(isNumericCell(s), s).toBe(false);
  });

  it('全角数字の列は右寄せにしない', () => {
    expect(md('a\n１２３\n４５６')).toBe('| a |\n| --- |\n| １２３ |\n| ４５６ |\n');
  });

  it('空のセルは数値の判定で見ない。全部空の列は右寄せにしない', () => {
    const t = tableToMarkdown([['a', 'b'], ['1', ''], ['', '']], plain);
    expect(t.aligns).toEqual(['right', 'none']);
  });

  it('列の寄せを手で選べる（左・中央・右・指定なし）', () => {
    const t = tableToMarkdown([['a', 'b', 'c', 'd'], ['1', '2', '3', '4']], { ...plain, align: ['left', 'center', 'none', 'auto'] });
    expect(t.text.split('\n')[1]).toBe('| :--- | :---: | --- | ---: |');
  });

  it('見た目をそろえるオン：全角＝2 で幅がそろう', () => {
    const t = tableToMarkdown(
      [
        ['名前', '金額'],
        ['東京', '100'],
        ['a', '20000'],
      ],
      DEFAULT_TO_MARKDOWN,
    );
    expect(t.text).toBe(
      ['| 名前 |  金額 |', '| ---- | ----: |', '| 東京 |   100 |', '| a    | 20000 |', ''].join('\n'),
    );
    // どの行も見た目の幅が同じ
    const widths = t.text.trim().split('\n').map((l) => stringWidth(l));
    expect(new Set(widths).size).toBe(1);
  });

  it('見た目をそろえるオン：中央寄せは左右に振り分ける', () => {
    const t = tableToMarkdown([['見出し'], ['a']], { ...DEFAULT_TO_MARKDOWN, align: ['center'] });
    expect(t.text).toBe('| 見出し |\n| :----: |\n|   a    |\n');
  });

  it('`|` は `\\|`、セル内の改行は `<br>`（選べば半角空白）', () => {
    expect(escapeMarkdownCell('a|b')).toBe('a\\|b');
    expect(escapeMarkdownCell('1行目\n2行目\r\n3行目')).toBe('1行目<br>2行目<br>3行目');
    expect(escapeMarkdownCell('1行目\n2行目', 'space')).toBe('1行目 2行目');
  });

  it('`<b>` や `*a*` はエスケープしない', () => {
    expect(md('x\n<b>太字</b>\n*a*\n_b_\n`c`')).toBe('| x |\n| --- |\n| <b>太字</b> |\n| *a* |\n| _b_ |\n| `c` |\n');
  });

  it('Excel からの貼り付け：末尾の改行で空の行が増えない', () => {
    expect(readTable('a\tb\r\n1\t2\r\n')).toMatchObject({ ok: true, rows: [['a', 'b'], ['1', '2']] });
    // 空のセルだけの行が最後に続いても捨てる
    expect(readTable('a\tb\n1\t2\n\t\n')).toMatchObject({ ok: true, rows: [['a', 'b'], ['1', '2']] });
  });

  it('Excel からの貼り付け：セル内改行（" で囲まれて届く）は <br>', () => {
    expect(md('メモ\t数\n"1行目\n2行目"\t1\n')).toBe('| メモ | 数 |\n| --- | ---: |\n| 1行目<br>2行目 | 1 |\n');
  });

  it('列数がそろわない行：足りない列は空で埋め、多い列は捨てずに見出しを足す', () => {
    const t = tableToMarkdown([['a', 'b'], ['1'], ['x', 'y', 'z']], plain);
    expect(t.text).toBe('| a | b |  |\n| --- | --- | --- |\n| 1 |  |  |\n| x | y | z |\n');
    expect(t.wideRows).toEqual([3]);
    expect(t.columnCount).toBe(3);
  });

  it('見出し行なし：空の見出し行を足す', () => {
    const t = tableToMarkdown([['a', 'b'], ['c', 'd']], { ...plain, header: false });
    expect(t.text).toBe('|  |  |\n| --- | --- |\n| a | b |\n| c | d |\n');
    expect(t.rowCount).toBe(2);
  });

  it('空入力・1 列だけの表', () => {
    const empty = readTable('');
    expect(empty).toMatchObject({ ok: true, rows: [] });
    expect(tableToMarkdown([], plain).text).toBe('');
    expect(md('a\nb\nc')).toBe('| a |\n| --- |\n| b |\n| c |\n');
  });

  it('上限：MAX_INPUT_BYTES・MAX_ROWS を超えたら止める', () => {
    const big = readTable('a'.repeat(MAX_INPUT_BYTES + 1));
    expect(big.ok).toBe(false);
    const many = readTable('a\n'.repeat(MAX_ROWS + 1));
    expect(many.ok).toBe(false);
    if (!many.ok) expect(many.message).toContain('100,000');
    expect(readTable('a\n'.repeat(MAX_ROWS)).ok).toBe(true);
  });
});

describe('幅の数え方（East Asian Width）', () => {
  it('Unicode の版を持つ', () => {
    expect(EAW_UNICODE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('ASCII・全角・半角カナ', () => {
    expect(stringWidth('abc')).toBe(3);
    expect(stringWidth('東京')).toBe(4);
    expect(stringWidth('ｶ')).toBe(1);
    expect(stringWidth('ア')).toBe(2);
    expect(stringWidth('Ａ')).toBe(2);
  });

  it('é＝1', () => {
    expect(stringWidth('é')).toBe(1);
    // e + 結合アクセント
    expect(stringWidth('e\u0301')).toBe(1);
  });

  it('Ambiguous（① ※ × “”）は既定 1、切り替えで 2', () => {
    for (const c of ['①', '※', '×', '“', '”']) {
      expect(stringWidth(c), c).toBe(1);
      expect(stringWidth(c, true), c).toBe(2);
    }
  });

  it('絵文字は 2、ZWJ でつながった列も 1 つで 2', () => {
    expect(stringWidth('😀')).toBe(2);
    expect(stringWidth('👨‍👩‍👧')).toBe(2);
    expect(stringWidth('👍🏽')).toBe(2);
    expect(stringWidth('❤️')).toBe(2);
    expect(stringWidth('🇯🇵')).toBe(2);
  });

  it('結合文字（濁点 U+3099）と異体字セレクタは 0', () => {
    expect(stringWidth('か\u3099')).toBe(2);
    expect(stringWidth('葛\u{E0100}')).toBe(2);
    expect(stringWidth('\u200D')).toBe(0);
  });

  it('Ambiguous を全角にすると、表の幅も 2 で数える', () => {
    const narrow = tableToMarkdown([['①'], ['a']], DEFAULT_TO_MARKDOWN).text;
    const wide = tableToMarkdown([['①'], ['a']], { ...DEFAULT_TO_MARKDOWN, ambiguousWide: true }).text;
    expect(narrow).toBe('| ①   |\n| --- |\n| a   |\n');
    expect(wide).toBe('| ①  |\n| --- |\n| a   |\n');
  });
});

describe('Markdown → 表', () => {
  it('区切り行から寄せを読み取り、`\\|` を戻す', () => {
    const r = parseMarkdownTable('| 品目 | 金額 | 中 | 無 |\n|:---|---:|:-:|---|\n| a\\|b | 1,234 | x | y |\n');
    expect(r).toMatchObject({
      ok: true,
      header: ['品目', '金額', '中', '無'],
      aligns: ['left', 'right', 'center', 'none'],
      rows: [['a|b', '1,234', 'x', 'y']],
    });
  });

  it('前後の文章は読み飛ばし、表のあとの行は数える', () => {
    const r = parseMarkdownTable('# 見出し\n\n説明\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nあとの文\n');
    expect(r).toMatchObject({ ok: true, header: ['a', 'b'], rows: [['1', '2']], ignoredAfter: 1 });
  });

  it('外側の縦線なし・1 列の表も読む', () => {
    expect(parseMarkdownTable('a | b\n--- | ---\n1 | 2')).toMatchObject({ ok: true, rows: [['1', '2']] });
    expect(parseMarkdownTable('| a |\n| --- |\n| 1 |')).toMatchObject({ ok: true, header: ['a'], rows: [['1']] });
  });

  it('見出しと区切り行のセル数が違えば表ではない', () => {
    expect(parseMarkdownTable('| a | b |\n| --- |\n| 1 | 2 |').ok).toBe(false);
    expect(parseMarkdownTable('').ok).toBe(false);
    expect(parseMarkdownTable('ただの文章').ok).toBe(false);
  });

  it('足りないセルは空で埋め、多いセルは GFM どおり読み捨てて知らせる', () => {
    const r = parseMarkdownTable('| a | b |\n| --- | --- |\n| 1 |\n| 1 | 2 | 3 |');
    expect(r).toMatchObject({ ok: true, rows: [['1', ''], ['1', '2']], droppedCellLines: [4] });
  });

  it('`<br>` は改行に戻す（オフならそのまま）', () => {
    const t = '| a |\n| --- |\n| 1<br>2<BR/>3 |';
    expect(parseMarkdownTable(t)).toMatchObject({ ok: true, rows: [['1\n2\n3']] });
    expect(parseMarkdownTable(t, { brToNewline: false })).toMatchObject({ ok: true, rows: [['1<br>2<BR/>3']] });
  });

  it('splitMarkdownRow', () => {
    expect(splitMarkdownRow('| a | b\\|c |')).toEqual(['a', 'b|c']);
    expect(splitMarkdownRow('|a\\||')).toEqual(['a|']);
  });
});

describe('往復と CSV・TSV の書き出し', () => {
  it('表 → Markdown → CSV で元の CSV に戻る（<br> 戻しオン・数式対策オフ）', () => {
    const original = writeCsv(
      [
        ['品目', '金額', 'メモ'],
        ['りんご', '1,234', 'a|b'],
        ['東京 タワー', '3.14', '1行目\n2行目'],
        ['"引用"', '', '<b>太字</b>'],
      ],
      { delimiter: ',', newline: 'crlf', formulaGuard: false },
    ).text;
    for (const pretty of [true, false]) {
      const t = readTable(original);
      if (!t.ok) throw new Error(t.message);
      const m = tableToMarkdown(t.rows, { ...DEFAULT_TO_MARKDOWN, pretty }).text;
      const back = parseMarkdownTable(m, { brToNewline: true });
      if (!back.ok) throw new Error(back.message);
      const csv = toDelimited([back.header, ...back.rows], { format: 'csv', formulaGuard: false }).text;
      expect(csv).toBe(original);
    }
  });

  it('数式対策オンなら = + - @ 始まりのセルに \' が付く（-5 には付けない）', () => {
    const r = toDelimited([['=1+1', '+a', '-b', '@c', '-5', 'ok']], { format: 'csv', formulaGuard: true });
    expect(r.text).toBe("'=1+1,'+a,'-b,'@c,-5,ok\r\n");
    expect(r.guarded).toBe(4);
  });

  it('TSV はタブ区切り・LF', () => {
    expect(toDelimited([['a', 'b'], ['1', '2']], { format: 'tsv', formulaGuard: true }).text).toBe('a\tb\n1\t2\n');
  });

  it('数式対策の既定：TSV のコピーと CSV のコピーはオン、ダウンロードは文字コードごと', () => {
    expect(defaultGuardFor({ kind: 'tsv-copy' })).toBe(true);
    expect(defaultGuardFor({ kind: 'csv-copy' })).toBe(true);
    expect(defaultGuardFor({ kind: 'csv-download', encoding: 'utf8-bom' })).toBe(true);
    expect(defaultGuardFor({ kind: 'csv-download', encoding: 'sjis' })).toBe(true);
    expect(defaultGuardFor({ kind: 'csv-download', encoding: 'utf8' })).toBe(false);
  });
});

describe('プレビューの安全性', () => {
  it('<br> と改行だけで分け、ほかの HTML は文字のまま', () => {
    expect(previewLines('a<br>b\nc')).toEqual(['a', 'b', 'c']);
    expect(previewLines('<script>alert(1)</script>')).toEqual(['<script>alert(1)</script>']);
    expect(previewLines('<img src=x onerror=alert(1)>')).toEqual(['<img src=x onerror=alert(1)>']);
  });

  it('画面は dangerouslySetInnerHTML を使わない', () => {
    const src = readFileSync(fileURLToPath(new URL('../app/markdown-table/Calculator.tsx', import.meta.url)), 'utf8');
    expect(src).not.toContain('dangerouslySetInnerHTML');
    expect(src).not.toContain('innerHTML');
  });

  it('入力を URL のクエリに載せない・送信しない', () => {
    const src = readFileSync(fileURLToPath(new URL('../app/markdown-table/Calculator.tsx', import.meta.url)), 'utf8');
    expect(src).not.toMatch(/\bfetch\(|history\.(push|replace)State|URLSearchParams/);
  });
});
