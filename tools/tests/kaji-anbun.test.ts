import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROW_LABELS,
  GENKA_SHOKYAKU_LINK,
  SHOHIZEI_NOTE,
  calcRow,
  copyText,
  emptyRow,
  halfLineNote,
  summarize,
  toSqm,
  type RowInput,
} from '@/lib/kaji-anbun';
import { HYOJI_SQM_PER_JO } from '@/lib/tsubo-heibei';

/** 6畳 ÷ 55㎡、家賃 月9万円（仕様書の例） */
const rent: RowInput = { ...emptyRow('家賃'), amount: 90_000, workArea: 6, totalArea: 55 };
const areaTime = (dayHours?: number): RowInput => ({
  ...rent,
  label: '電気代',
  basis: 'menseki-jikan',
  workHours: 8,
  ...(dayHours === undefined ? {} : { dayHoursMode: 'custom' as const, dayHours }),
});

function ok(row: RowInput) {
  const r = calcRow(row);
  if (r.kind !== 'ok') throw new Error(`ok ではない: ${JSON.stringify(r)}`);
  return r;
}

describe('面積', () => {
  it('6畳は tsubo-heibei の 1.62㎡/畳 で 9.72㎡', () => {
    expect(HYOJI_SQM_PER_JO).toBe(1.62);
    expect(toSqm(6, 'jo')).toBeCloseTo(9.72, 10);
  });

  it('6畳 ÷ 55㎡ ＝ 17.67…%（表示は 17.7%）、家賃 月9万円で経費 190,865円・事業主貸 889,135円', () => {
    const r = ok(rent);
    expect(r.ratio).toBeCloseTo(9.72 / 55, 12);
    expect(r.ratio * 100).toBeGreaterThan(17.67);
    expect(r.ratio * 100).toBeLessThan(17.68);
    expect(r.percentText).toBe('17.7');
    expect(r.annual).toBe(1_080_000);
    expect(r.expense).toBe(190_865);
    expect(r.kashi).toBe(889_135);
    expect(r.expense + r.kashi).toBe(r.annual);
    expect(r.memo).toBe('6畳（9.72㎡） ÷ 55㎡ ＝ 17.7%');
  });

  it('㎡ どうしでも同じ割合', () => {
    const r = ok({ ...rent, workArea: 9.72, workAreaUnit: 'sqm' });
    expect(r.expense).toBe(190_865);
    expect(r.memo).toBe('9.72㎡ ÷ 55㎡ ＝ 17.7%');
  });

  it('年額で入れたら × 12 しない', () => {
    const r = ok({ ...rent, amountMode: 'year', amount: 1_080_000 });
    expect(r.expense).toBe(190_865);
  });
});

describe('面積 × 時間', () => {
  it('既定の分母は 24 時間：× 8h ÷ 24h ＝ 5.89…%（表示 5.9%）', () => {
    const r = ok(areaTime());
    expect(r.ratio * 100).toBeCloseTo(5.8909, 3);
    expect(r.percentText).toBe('5.9');
    expect(r.memo).toBe('6畳（9.72㎡） ÷ 55㎡ × 8h ÷ 24h ＝ 5.9%');
  });

  it('分母を 16h にすると 8.84…%（表示 8.8%）になり、メモも「× 8h ÷ 16h」に変わる', () => {
    const r = ok(areaTime(16));
    expect(r.ratio * 100).toBeCloseTo(8.8364, 3);
    expect(r.percentText).toBe('8.8');
    expect(r.memo).toContain('× 8h ÷ 16h');
    expect(r.memo).not.toContain('24h');
  });

  it('分母が 24 時間を超える・仕事の時間が分母より長いのは止める', () => {
    expect(calcRow(areaTime(25)).kind).toBe('error');
    expect(calcRow({ ...areaTime(6) }).kind).toBe('error');
  });
});

describe('時間・日数・使用量・直接入力', () => {
  it('時間：週 40h ÷ 週 80h ＝ 50%', () => {
    const r = ok({ ...emptyRow('通信費'), basis: 'jikan', amount: 10_000, weekWorkHours: 40, weekTotalHours: 80 });
    expect(r.percentText).toBe('50.0');
    expect(r.expense).toBe(60_000);
    expect(r.memo).toBe('40h ÷ 80h ＝ 50.0%');
  });

  it('日数：月 20 日 ÷ 30 日', () => {
    const r = ok({ ...emptyRow('駐車場'), basis: 'nissu', amount: 15_000, workDays: 20, monthDays: 30 });
    expect(r.percentText).toBe('66.7');
    expect(r.expense).toBe(120_000);
    expect(r.memo).toBe('20日 ÷ 30日 ＝ 66.7%');
  });

  it('使用量・距離：単位をメモに出す', () => {
    const r = ok({
      ...emptyRow('ガソリン'),
      basis: 'shiyoryo',
      amountMode: 'year',
      amount: 120_000,
      usageWork: 3000,
      usageTotal: 8000,
    });
    expect(r.expense).toBe(45_000);
    expect(r.memo).toBe('3000km ÷ 8000km ＝ 37.5%');
  });

  it('直接入力', () => {
    const r = ok({ ...emptyRow('その他'), basis: 'chokusetsu', amountMode: 'year', amount: 100_001, percent: 30 });
    expect(r.expense).toBe(30_000);
    expect(r.kashi).toBe(70_001);
  });
});

describe('異常値', () => {
  it('0 除算（全体 0・分母の時間 0・週の使用時間 0）はエラーで、NaN を出さない', () => {
    const cases: RowInput[] = [
      { ...rent, totalArea: 0 },
      areaTime(0),
      { ...emptyRow('x'), basis: 'jikan', amount: 1000, weekWorkHours: 0, weekTotalHours: 0 },
      { ...emptyRow('x'), basis: 'nissu', amount: 1000, workDays: 0, monthDays: 0 },
      { ...emptyRow('x'), basis: 'shiyoryo', amount: 1000, usageWork: 0, usageTotal: 0 },
    ];
    for (const c of cases) {
      const r = calcRow(c);
      expect(r.kind).toBe('error');
      expect(JSON.stringify(r)).not.toContain('NaN');
    }
  });

  it('事業割合が 100% を超えるのは止める（仕事に使う面積が全体より大きい）', () => {
    const r = calcRow({ ...rent, workArea: 60, workAreaUnit: 'sqm' });
    expect(r.kind).toBe('error');
    if (r.kind === 'error') expect(r.message).toContain('仕事に使う面積が全体より大きく');
    expect(calcRow({ ...emptyRow('x'), basis: 'chokusetsu', amount: 1, percent: 101 }).kind).toBe('error');
  });

  it('未入力はエラーではなく incomplete', () => {
    expect(calcRow(emptyRow('家賃')).kind).toBe('incomplete');
    expect(calcRow({ ...rent, amount: undefined }).kind).toBe('incomplete');
  });

  it('マイナスは止める', () => {
    expect(calcRow({ ...rent, amount: -1 }).kind).toBe('error');
    expect(calcRow({ ...rent, workArea: -1 }).kind).toBe('error');
  });
});

describe('50% の注記', () => {
  it('50% 以下の行に注記が付き、51% の行には付かない', () => {
    const at = (percent: number) =>
      ok({ ...emptyRow('x'), basis: 'chokusetsu', amount: 1000, percent }).belowHalf;
    expect(at(17.7)).toBe(true);
    expect(at(50)).toBe(true);
    expect(at(51)).toBe(false);
    expect(ok(rent).belowHalf).toBe(true);
  });

  it('文面に「明らかに区分できれば」と記録が前提であることが入り、「経費にできません」が無い', () => {
    const note = halfLineNote();
    expect(note).toContain('明らかに区分できれば');
    expect(note).toContain('記録');
    expect(note).toContain('45-2');
    expect(note).not.toContain('経費にできません');
  });
});

describe('合計表とコピー', () => {
  const rows: RowInput[] = [
    rent,
    areaTime(),
    { ...emptyRow('インターネット・スマホ'), basis: 'jikan', amount: 8_000, weekWorkHours: 30, weekTotalHours: 70 },
    emptyRow('未入力の行'),
  ];

  it('初期の費目は 家賃・電気代・インターネット・スマホ の3行', () => {
    expect([...DEFAULT_ROW_LABELS]).toEqual(['家賃', '電気代', 'インターネット・スマホ']);
  });

  it('計算できた行だけが載り、合計は各行の和。経費 ＋ 事業主貸 ＝ 年額', () => {
    const s = summarize(rows);
    expect(s.lines.map((l) => l.label)).toEqual(['家賃', '電気代', 'インターネット・スマホ']);
    expect(s.totalAnnual).toBe(s.lines.reduce((a, l) => a + l.annual, 0));
    expect(s.totalExpense).toBe(s.lines.reduce((a, l) => a + l.expense, 0));
    expect(s.totalExpense + s.totalKashi).toBe(s.totalAnnual);
  });

  it('コピーする文は合計表と同じ数字と根拠のメモを持つ', () => {
    const s = summarize(rows);
    const text = copyText(s);
    for (const l of s.lines) {
      expect(text).toContain(`${l.label}｜${l.basisLabel}｜事業割合 ${l.percentText}%`);
      expect(text).toContain(`経費 ${l.expense.toLocaleString('ja-JP')}円`);
      expect(text).toContain(`${l.label}：${l.memo}`);
    }
    expect(text).toContain(`経費 ${s.totalExpense.toLocaleString('ja-JP')}円｜事業主貸`);
    expect(text).toContain('家賃：6畳（9.72㎡） ÷ 55㎡ ＝ 17.7%');
  });
});

describe('減価償却へのリンク', () => {
  const calc = readFileSync(fileURLToPath(new URL('../app/kaji-anbun/Calculator.tsx', import.meta.url)), 'utf-8');

  it('URL に割合・金額のクエリを付けない', () => {
    expect(GENKA_SHOKYAKU_LINK.slug).toBe('genka-shokyaku');
    expect(GENKA_SHOKYAKU_LINK.slug).not.toMatch(/[?#&=]/);
    expect(calc).not.toMatch(/genka-shokyaku[^'"`]*\?/);
    expect(calc).not.toMatch(/GENKA_SHOKYAKU_LINK\.slug\}\/\?/);
  });

  it('画面には1か所だけ（行の繰り返しの外）', () => {
    expect(calc.match(/GENKA_SHOKYAKU_LINK\.text/g)).toHaveLength(1);
    const linkAt = calc.indexOf('GENKA_SHOKYAKU_LINK.text');
    const rowsEnd = calc.indexOf('＋ 費目を足す');
    expect(rowsEnd).toBeGreaterThan(0);
    expect(linkAt).toBeGreaterThan(rowsEnd);
  });

  it('金額の線（10万円・20万円など）を書かない', () => {
    const all = Object.values(GENKA_SHOKYAKU_LINK).join('');
    expect(all).not.toMatch(/万円/);
  });
});

describe('作らないもの・書かないもの', () => {
  it('消費税の按分は計算しない（結果に消費税の項目が無く、注記の文字列だけ）', () => {
    const r = ok(rent);
    expect(Object.keys(r).join(',')).not.toMatch(/shohizei|tax|consumption/i);
    expect(SHOHIZEI_NOTE).toContain('計算しません');
  });

  it('ページ・画面に「必ず認められる」「否認されない」と書かない。根拠のメモを dangerouslySetInnerHTML で出さない', () => {
    const page = readFileSync(fileURLToPath(new URL('../app/kaji-anbun/page.tsx', import.meta.url)), 'utf-8');
    const calc = readFileSync(fileURLToPath(new URL('../app/kaji-anbun/Calculator.tsx', import.meta.url)), 'utf-8');
    for (const src of [page, calc]) {
      expect(src).not.toMatch(/必ず認められ|否認されない|否認されません/);
    }
    expect(calc).not.toContain('dangerouslySetInnerHTML');
    // 根拠のメモ・金額を URL に載せない
    expect(calc).not.toMatch(/searchParams|history\.(push|replace)State|location\.search/);
  });

  it('割合の目安（相場）を出さない', () => {
    const page = readFileSync(fileURLToPath(new URL('../app/kaji-anbun/page.tsx', import.meta.url)), 'utf-8');
    // FAQ で「目安を出さない」理由として引く1か所だけ
    expect(page.match(/30〜50%/g) ?? []).toHaveLength(1);
  });
});
