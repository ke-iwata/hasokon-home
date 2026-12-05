import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INPUT,
  DISCLAIMER,
  DIVIDEND_CREDIT,
  HAYAMIHYO_DIVIDENDS,
  HAYAMIHYO_TAXABLE,
  compare,
  dividendCredit,
  hayamihyo,
  otherIncomeForTaxable,
  warningVariant,
  withholding,
  type HaitoInput,
} from '@/lib/haito-kazei';
import { basicDeductionIncomeTax } from '@/lib/furusato-nozei';
import { tools } from '@/lib/registry';

// 仕様: docs/features/haito-kazei-hoshiki-hikaku.md

const input = (over: Partial<HaitoInput>): HaitoInput => ({ ...DEFAULT_INPUT, ...over });

describe('源泉徴収（20.315%）', () => {
  it('配当30万円 → 所得税 45,945円・住民税 15,000円', () => {
    expect(withholding(300_000)).toEqual({ incomeTax: 45_945, resident: 15_000 });
  });

  it('円未満は切り捨て。負数・NaNは0', () => {
    expect(withholding(1_001)).toEqual({ incomeTax: 153, resident: 50 });
    expect(withholding(-1)).toEqual({ incomeTax: 0, resident: 0 });
    expect(withholding(Number.NaN)).toEqual({ incomeTax: 0, resident: 0 });
  });
});

describe('配当控除（国税庁 No.1250）', () => {
  const it10 = DIVIDEND_CREDIT.incomeTax;

  it('課税総所得金額等が1,000万円以下なら配当×10%', () => {
    expect(dividendCredit(5_000_000, 300_000, it10)).toBe(30_000);
    expect(dividendCredit(10_000_000, 1_000_000, it10)).toBe(100_000);
  });

  it('配当を除いても1,000万円以上なら配当×5%', () => {
    expect(dividendCredit(12_000_000, 1_000_000, it10)).toBe(50_000);
  });

  it('1,000万円をまたぐときは按分する', () => {
    // 課税総所得金額等 1,050万円・配当 100万円 → 配当以外 950万円
    // （1,000万 − 950万）× 10% ＋（1,050万 − 1,000万）× 5% ＝ 5万 ＋ 2.5万
    expect(dividendCredit(10_500_000, 1_000_000, it10)).toBe(75_000);
  });

  it('住民税は 2.8%／1.4%', () => {
    expect(dividendCredit(5_000_000, 300_000, DIVIDEND_CREDIT.resident)).toBe(8_400);
    expect(dividendCredit(12_000_000, 1_000_000, DIVIDEND_CREDIT.resident)).toBe(14_000);
  });

  it('配当・課税所得が0なら0', () => {
    expect(dividendCredit(0, 300_000, it10)).toBe(0);
    expect(dividendCredit(5_000_000, 0, it10)).toBe(0);
  });
});

describe('仕様書の例', () => {
  it('ほかの課税所得200万円（合計所得304万円）・配当30万円 → 総合課税で所得税45,945円が戻り、住民税は6,600円増える', () => {
    const r = compare(input({ otherIncome: 3_040_000, dividend: 300_000 }));
    const c = r.methods.comprehensive;
    expect(c.refundIncomeTax).toBe(45_945);
    expect(c.refundResident).toBe(-6_600);
    expect(c.refund).toBe(39_345);
    expect(c.dividendCreditIncomeTax).toBe(30_000);
    expect(r.best).toBe('comprehensive');
    expect(r.savingVsNone).toBe(39_345);
    // 申告分離は申告不要と同じ税率なので、精算は0
    expect(r.methods.separate.refund).toBe(0);
    expect(r.methods.separate.totalTax).toBe(r.methods.none.totalTax);
  });

  it('ほかの合計所得470万円・配当30万円 → 489万円を超えて基礎控除が104万→67万円。総合課税の利点が消える', () => {
    const r = compare(input({ otherIncome: 4_700_000, dividend: 300_000 }));
    expect(r.warnings.basicDeductionLoss.comprehensive).toEqual({
      before: 1_040_000,
      after: 670_000,
      threshold: 4_890_000,
    });
    expect(r.warnings.basicDeductionLoss.separate).not.toBeNull();
    expect(r.methods.comprehensive.refund).toBeLessThan(0);
    expect(r.best).toBe('none');
    expect(warningVariant(r)).toBe('basic-step');
  });

  it('課税所得900万円超の帯では申告不要がいちばん少ない', () => {
    const r = compare(input({ otherIncome: otherIncomeForTaxable(12_000_000), dividend: 1_000_000 }));
    expect(r.best).toBe('none');
    expect(r.methods.comprehensive.totalTax).toBeGreaterThan(r.methods.none.totalTax);
  });

  it('65歳以上・年金収入のみ・単身・1級地で非課税ラインのすぐ下 → 申告すると住民税が課税に変わる', () => {
    // 年金150万円 − 公的年金等控除110万円 ＝ 40万円（非課税限度額 45万円の下）
    const r = compare(input({ otherMode: 'salary', pension: 1_500_000, over65: true, dividend: 200_000 }));
    expect(r.otherIncome).toBe(400_000);
    expect(r.methods.none.residentFree).toBe(true);
    // 申告不要：住民税は源泉の1万円だけ
    expect(r.methods.none.resident).toBe(10_000);
    for (const m of ['separate', 'comprehensive'] as const) {
      expect(r.methods[m].residentFree).toBe(false);
      expect(r.methods[m].kintowari).toBe(4_000);
      expect(r.warnings.residentBecomesTaxed[m]).toBe(true);
    }
    // 総合課税：(60万 − 住民税の基礎控除43万) × 10% ＝ 17,000 − 調整控除2,500 − 配当控除5,600 ＝ 8,900円 ＋ 均等割等 4,000円
    expect(r.methods.comprehensive.resident).toBe(12_900);
  });

  it('級地が下がると非課税限度額も下がる（3級地は 35万×0.8＋10万 ＝ 38万円）', () => {
    const r = compare(input({ otherIncome: 400_000, dividend: 0, kyuchi: 3 }));
    expect(r.methods.none.residentFree).toBe(false);
    const r1 = compare(input({ otherIncome: 400_000, dividend: 0, kyuchi: 1 }));
    expect(r1.methods.none.residentFree).toBe(true);
  });

  it('家族の扶養に「はい」・ほかの合計所得40万円・配当30万円 → 申告後70万円で62万円を超え、扶養の警告。申告不要では出ない', () => {
    const r = compare(input({ otherIncome: 400_000, dividend: 300_000, familyDependent: 'yes' }));
    expect(r.methods.comprehensive.totalIncome).toBe(700_000);
    expect(r.warnings.familyThresholds.comprehensive.map((t) => t.limit)).toEqual([620_000]);
    expect(r.warnings.familyThresholds.none).toEqual([]);
  });

  it('家族の扶養に「わからない」でも出す。「いいえ」なら出さない', () => {
    const unknown = compare(input({ otherIncome: 400_000, dividend: 300_000, familyDependent: 'unknown' }));
    expect(unknown.warnings.familyThresholds.comprehensive.length).toBe(1);
    const no = compare(input({ otherIncome: 400_000, dividend: 300_000, familyDependent: 'no' }));
    expect(no.warnings.familyThresholds.comprehensive).toEqual([]);
  });
});

describe('方式ごとの扱い', () => {
  it('戻る額 ＝ 申告不要の税の合計 − その方式の税の合計', () => {
    for (const otherIncome of [0, 1_500_000, 3_040_000, 6_000_000, 12_000_000]) {
      const r = compare(input({ otherIncome, dividend: 500_000, capitalLoss: 100_000 }));
      for (const m of ['separate', 'comprehensive'] as const) {
        expect(r.methods[m].refund).toBe(r.methods.none.totalTax - r.methods[m].totalTax);
      }
    }
  });

  it('外国株・REITの配当は配当控除の対象外', () => {
    const all = compare(input({ dividend: 300_000 }));
    const reit = compare(input({ dividend: 300_000, dividendNonEligible: 300_000 }));
    expect(reit.methods.comprehensive.dividendCreditIncomeTax).toBe(0);
    expect(reit.methods.comprehensive.dividendCreditResident).toBe(0);
    expect(reit.methods.comprehensive.totalTax).toBeGreaterThan(all.methods.comprehensive.totalTax);
    // 対象外の額は配当を超えない
    const over = compare(input({ dividend: 300_000, dividendNonEligible: 900_000 }));
    expect(over.methods.comprehensive.totalTax).toBe(reit.methods.comprehensive.totalTax);
  });

  it('譲渡損失は申告分離でだけ損益通算する。総合課税には警告', () => {
    const r = compare(input({ otherIncome: 3_040_000, dividend: 300_000, capitalLoss: 300_000 }));
    // 申告分離：配当30万 − 損失30万 ＝ 0 → 源泉の60,945円がまるごと戻る
    expect(r.methods.separate.refund).toBe(60_945);
    expect(r.methods.separate.totalIncome).toBe(3_040_000);
    expect(r.methods.comprehensive.totalIncome).toBe(3_340_000);
    expect(r.warnings.lossNotOffsetInComprehensive).toBe(true);
    expect(r.best).toBe('separate');
  });

  it('所得が少なく所得税がかからない人は、総合課税で源泉の所得税がまるごと戻る', () => {
    const r = compare(input({ otherIncome: 0, dividend: 300_000 }));
    expect(r.methods.comprehensive.refundIncomeTax).toBe(45_945);
    expect(r.methods.comprehensive.incomeTax).toBe(0);
  });

  it('申告不要では精算が無く、合計所得金額に配当が入らない', () => {
    const r = compare(input({ otherIncome: 3_040_000, dividend: 300_000 }));
    expect(r.methods.none.refund).toBe(0);
    expect(r.methods.none.totalIncome).toBe(3_040_000);
    expect(r.warnings.incomeIncrease.separate).toBe(300_000);
    expect(r.warnings.incomeIncrease.comprehensive).toBe(300_000);
  });

  it('給与・年金の収入から所得を出す（給与500万円 → 給与所得356万円）', () => {
    const r = compare(input({ otherMode: 'salary', salary: 5_000_000, dividend: 100_000 }));
    expect(r.otherIncome).toBe(3_560_000);
  });

  it('配当0なら3方式とも同じ', () => {
    const r = compare(input({ dividend: 0 }));
    expect(r.methods.comprehensive.totalTax).toBe(r.methods.none.totalTax);
    expect(r.methods.separate.totalTax).toBe(r.methods.none.totalTax);
    expect(r.best).toBe('none');
  });

  it('人的控除が多いと税は減る（配偶者・扶養）', () => {
    const a = compare(input({ otherIncome: 5_000_000, dividend: 300_000 }));
    const b = compare(input({ otherIncome: 5_000_000, dividend: 300_000, spouse: 'general', dependentsGeneral: 1 }));
    expect(b.methods.none.totalTax).toBeLessThan(a.methods.none.totalTax);
  });

  it('異常値（負数・NaN・巨大値）でも落ちない', () => {
    const r = compare(
      input({ dividend: Number.NaN, otherIncome: -1, socialInsurance: 1e15, dependentsGeneral: -3, kyuchi: 9 as never }),
    );
    expect(Number.isFinite(r.methods.comprehensive.totalTax)).toBe(true);
    expect(r.methods.none.withheldIncomeTax).toBe(0);
  });
});

describe('早見表', () => {
  const rows = hayamihyo();

  it('行と列の数が定数どおり', () => {
    expect(rows.map((r) => r.taxable)).toEqual([...HAYAMIHYO_TAXABLE]);
    for (const row of rows) expect(row.diffs).toHaveLength(HAYAMIHYO_DIVIDENDS.length);
  });

  it('otherIncomeForTaxable は基礎控除の段差と辻褄が合う', () => {
    for (const t of HAYAMIHYO_TAXABLE) {
      const income = otherIncomeForTaxable(t);
      expect(income - basicDeductionIncomeTax(income)).toBe(t);
    }
  });

  it('課税所得195万円以下は総合課税のほうが少なく、900万円以上は申告不要のほうが少ない', () => {
    for (const row of rows.filter((r) => r.taxable <= 1_950_000)) {
      for (const d of row.diffs) expect(d).toBeLessThan(0);
    }
    for (const row of rows.filter((r) => r.taxable >= 9_000_000)) {
      for (const d of row.diffs) expect(d).toBeGreaterThan(0);
    }
  });

  it('本文の「課税所得330万円の行で配当100万円だけ逆転」が表と一致する', () => {
    const row = rows.find((r) => r.taxable === 3_300_000)!;
    const last = HAYAMIHYO_DIVIDENDS.indexOf(1_000_000);
    row.diffs.forEach((d, i) => {
      if (i === last) expect(d).toBeGreaterThan(0);
      else expect(d).toBeLessThan(0);
    });
    const src = readFileSync(fileURLToPath(new URL('../app/haito-kazei/page.tsx', import.meta.url)), 'utf8');
    expect(src).toContain('課税所得330万円の行で配当100万円だけ逆転');
  });
});

describe('ページ・登録', () => {
  const page = readFileSync(fileURLToPath(new URL('../app/haito-kazei/page.tsx', import.meta.url)), 'utf8');
  const calc = readFileSync(fileURLToPath(new URL('../app/haito-kazei/Calculator.tsx', import.meta.url)), 'utf8');

  it('registry に wip で登録されている（2027-01-31 までに public）', () => {
    const t = tools.find((x) => x.slug === 'haito-kazei');
    expect(t?.stage).toBe('wip');
    expect(t?.category).toBe('お金・社会保険');
  });

  it('結果の下に税理士法の免責を出す', () => {
    expect(DISCLAIMER).toContain('個別の税務相談は税務署または税理士に');
    expect(calc).toContain('{DISCLAIMER}');
  });

  it('見出しの直下に「保険料・非課税判定への影響は含みません」を出す', () => {
    expect(calc).toMatch(/保険料、医療費の自己負担の区分、住民税非課税の判定への影響は含みません/);
  });

  /**
   * compliance：learn/tests/compliance.test.ts と同じ禁止語を本ツールにも当てる。
   * 「この方式を選ぶべき」と断定せず、税額の比較と影響の有無を並べるだけにする。
   */
  const BANNED = [
    'おすすめ',
    '有利な投資',
    '選ぶべき',
    '必ず儲か',
    '確実に儲か',
    '元本は保証',
    '今が買い時',
    '買い時です',
    '売り時です',
    'eMAXIS',
    'SBI証券',
    '楽天証券',
    'マネックス',
    'auカブコム',
    '松井証券',
    'GMOクリック',
    'ひふみ',
    'セゾン投信',
  ];
  it.each([
    ['page.tsx', page],
    ['Calculator.tsx', calc],
    ['registry の説明', tools.find((x) => x.slug === 'haito-kazei')!.description],
  ])('%s に断定・推奨の語や民間の商品名・証券会社名が無い', (_name, src) => {
    for (const w of BANNED) expect(src.includes(w), `「${w}」がある`).toBe(false);
  });
});
