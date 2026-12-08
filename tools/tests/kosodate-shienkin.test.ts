import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDateInJapan,
  isStartedButUnpublished,
  confirmedShienkinRateOn,
  expectConfirmedBy,
  EXPECT_CONFIRMED_BY,
  FISCAL_YEARS,
  fiscalYearOf,
  noteFor,
  todayInJapan,
  type FiscalYearRate,
} from '@/lib/kosodate-shienkin';
import { SHIENKIN_RATE } from '@/lib/shaho-ryoritsu';
import {
  CONFIRMED_ROWS,
  CONFIRMED_YEAR,
  HAS_UNCONFIRMED_TREND,
  TABLE_MONTHLY_INCOMES,
  TOP_STANDARD_MONTHLY,
  TREND_MONTHLY_INCOME,
  TREND_ROWS,
  UNPUBLISHED_TREND_ROWS,
} from '@/app/kosodate-shienkin/tables';
import {
  BONUS_CAP_YEARLY,
  GRADES,
  calcShienkin,
  roundPremium,
  standardMonthly,
} from '@/lib/kosodate-shienkin';

describe('standardMonthly（標準報酬月額の等級判定）', () => {
  it('等級表の境界値を正しく判定する', () => {
    expect(standardMonthly(0)).toBe(58_000); // 1等級
    expect(standardMonthly(62_999)).toBe(58_000);
    expect(standardMonthly(63_000)).toBe(68_000); // 2等級（下限は「以上」）
    expect(standardMonthly(194_999)).toBe(190_000); // 16等級
    expect(standardMonthly(195_000)).toBe(200_000); // 17等級
    expect(standardMonthly(300_000)).toBe(300_000); // 22等級
    expect(standardMonthly(310_000)).toBe(320_000); // 23等級
    expect(standardMonthly(1_354_999)).toBe(1_330_000); // 49等級
    expect(standardMonthly(1_355_000)).toBe(1_390_000); // 50等級（上限なし）
    expect(standardMonthly(10_000_000)).toBe(1_390_000);
  });

  it('等級表が連続している（隙間・重複がない）', () => {
    for (let i = 1; i < GRADES.length; i++) {
      expect(GRADES[i][2]).toBe(GRADES[i - 1][3]); // 前の上限 = 次の下限
    }
  });
});

describe('roundPremium（50銭以下切り捨て・50銭超切り上げ）', () => {
  it('端数処理のルールに従う', () => {
    expect(roundPremium(471.5)).toBe(471); // ちょうど50銭 → 切り捨て
    expect(roundPremium(471.51)).toBe(472); // 50銭超 → 切り上げ
    expect(roundPremium(471.49)).toBe(471);
    expect(roundPremium(345)).toBe(345);
  });
});

describe('calcShienkin（本人負担額）', () => {
  it('一次資料の例と一致する: 標準報酬月額30万円 → 2026年度 月345円', () => {
    // 300,000 × 0.23% ÷ 2 = 345円（こども家庭庁・給与計算各社の解説例と一致）
    const r = calcShienkin(300_000)[0];
    expect(r.fiscalYear).toBe(2026);
    expect(r.standardMonthly).toBe(300_000);
    expect(r.monthly).toBe(345);
    expect(r.bonus).toBe(0);
    expect(r.yearly).toBe(345 * 12);
  });

  it('一次資料の例と一致する: 標準報酬月額50万円 → 2026年度 月575円', () => {
    expect(calcShienkin(500_000)[0].monthly).toBe(575);
  });

  it('2028年度は0.4%（本人0.2%）で計算される: 標準報酬30万円 → 月600円', () => {
    const r = calcShienkin(300_000)[2];
    expect(r.fiscalYear).toBe(2028);
    expect(r.monthly).toBe(600);
  });

  it('賞与からも徴収される: 年間賞与100万円 → 2026年度 1,150円', () => {
    // 1,000,000 × 0.23% ÷ 2 = 1,150円
    const r = calcShienkin(300_000, 1_000_000)[0];
    expect(r.bonus).toBe(1_150);
    expect(r.yearly).toBe(345 * 12 + 1_150);
  });

  it('賞与は1,000円未満切り捨てで計算される', () => {
    const withFraction = calcShienkin(300_000, 1_000_999)[0];
    const without = calcShienkin(300_000, 1_000_000)[0];
    expect(withFraction.bonus).toBe(without.bonus);
  });

  it('賞与は年度上限573万円でキャップされる', () => {
    const capped = calcShienkin(300_000, 10_000_000)[0];
    const atCap = calcShienkin(300_000, BONUS_CAP_YEARLY)[0];
    expect(capped.bonus).toBe(atCap.bonus);
    // 5,730,000 × 0.23% ÷ 2 = 6,589.5 → 50銭ちょうど → 6,589円
    expect(capped.bonus).toBe(6_589);
  });

  it('負の入力は0として扱う', () => {
    const r = calcShienkin(-100, -100)[0];
    expect(r.standardMonthly).toBe(58_000); // 最低等級
    expect(r.bonus).toBe(0);
  });

  it('3年度分の結果を返し、負担は年々増える', () => {
    const rs = calcShienkin(400_000);
    expect(rs).toHaveLength(3);
    expect(rs[0].monthly).toBeLessThan(rs[1].monthly);
    expect(rs[1].monthly).toBeLessThan(rs[2].monthly);
  });
});

/**
 * 「年収別の負担額の早見表」「年度ごとの負担額の推移」
 * （docs/features/thin-tool-content.md）のテスト。
 *
 * 料率が未確定の年度を含むので、表の額が calcShienkin() の結果と一致すること、
 * 確定・未確定の区別が表に出ること、page.tsx が額を持たないことを見る。
 */
describe('負担額の早見表（本文）', () => {
  it('表Aは確定した年度を使う', () => {
    expect(CONFIRMED_YEAR.status).toBe('確定');
    // 確定年度が複数あるときは、最も新しいものを使う
    const confirmed = FISCAL_YEARS.filter((y) => y.status === '確定');
    expect(CONFIRMED_YEAR.fiscalYear).toBe(confirmed[confirmed.length - 1].fiscalYear);
  });

  it('表Aは4列に収まる行数（8行前後）', () => {
    expect(CONFIRMED_ROWS.length).toBeGreaterThanOrEqual(6);
    expect(CONFIRMED_ROWS.length).toBeLessThanOrEqual(10);
  });

  it('表Aの各行が calcShienkin() の結果と一致する', () => {
    expect(CONFIRMED_ROWS).toHaveLength(TABLE_MONTHLY_INCOMES.length);
    CONFIRMED_ROWS.forEach((row, i) => {
      const income = TABLE_MONTHLY_INCOMES[i];
      const expected = calcShienkin(income).find(
        (r) => r.fiscalYear === CONFIRMED_YEAR.fiscalYear,
      );
      expect(expected).toBeDefined();
      expect(row.yearlyIncome).toBe(income * 12);
      expect(row.standardMonthly).toBe(standardMonthly(income));
      expect(row.monthly).toBe(expected!.monthly);
      // 賞与なしなので年額は月額×12
      expect(row.yearly).toBe(expected!.monthly * 12);
    });
  });

  it('最高等級は GRADES から出す（表の最後の行を上限と書かないため）', () => {
    expect(TOP_STANDARD_MONTHLY).toBe(GRADES[GRADES.length - 1][1]);
    // 表は代表的な等級に絞っているので、最後の行は最高等級ではない
    const last = CONFIRMED_ROWS[CONFIRMED_ROWS.length - 1];
    expect(last.standardMonthly).toBeLessThan(TOP_STANDARD_MONTHLY);
  });

  it('表Bは年度の数だけ行があり、額は calcShienkin() と一致する', () => {
    expect(TREND_ROWS).toHaveLength(FISCAL_YEARS.length);
    const expected = calcShienkin(TREND_MONTHLY_INCOME);
    TREND_ROWS.forEach((row, i) => {
      expect(row.fiscalYear).toBe(expected[i].fiscalYear);
      expect(row.ratePercent).toBe(expected[i].ratePercent);
      expect(row.status).toBe(expected[i].status);
      expect(row.monthly).toBe(expected[i].monthly);
    });
  });

  it('未確定の年度があれば、表Bのセルに「見込み」「政府試算」が出て注記も出る', () => {
    const unconfirmed = TREND_ROWS.filter((r) => r.status !== '確定');
    expect(HAS_UNCONFIRMED_TREND).toBe(unconfirmed.length > 0);
    for (const row of unconfirmed) {
      expect(['見込み', '政府試算']).toContain(row.status);
    }
  });

  it('page.tsx は早見表の額を手で書いていない', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../app/kosodate-shienkin/page.tsx', import.meta.url)),
      'utf8',
    );
    expect(source).toContain("from './tables'");
    // 行は map で描く（行を手で並べ直したら落ちる）
    expect(source).toContain('CONFIRMED_ROWS.map(');
    expect(source).toContain('TREND_ROWS.map(');
    // 3桁区切りになる額（誤検知しにくい形）が本文に書かれていないこと
    for (const n of [
      ...CONFIRMED_ROWS.map((r) => r.monthly),
      ...CONFIRMED_ROWS.map((r) => r.yearly),
      ...TREND_ROWS.map((r) => r.monthly),
    ]) {
      const formatted = n.toLocaleString('ja-JP');
      if (formatted.includes(',')) expect(source).not.toContain(formatted);
    }
    // 料率も FISCAL_YEARS から描画する（0.23% などを書かない）
    for (const row of TREND_ROWS) {
      expect(source).not.toContain(`${row.ratePercent.toFixed(2)}%`);
    }
  });
});

/**
 * 令和9年度の率の差し替えと、年度の切り替えの見張り。
 * 仕様: docs/features/kosodate-shienkin-r9-rate.md（A・D）
 */
const r8 = FISCAL_YEARS.find((y) => y.fiscalYear === 2026)!;
/** 令和9年度が確定した形の仮の表（率は仮の値。日付で年度を選ぶ仕組みだけを見る） */
const confirmedR9: FiscalYearRate[] = FISCAL_YEARS.map((y) =>
  y.fiscalYear === 2027
    ? { ...y, rate: 0.0029, status: '確定', source: 'https://www.cfa.go.jp/', checkedAt: '2027-02-01' }
    : y,
);

describe('confirmedShienkinRateOn（今日を含む年度の確定値）', () => {
  it('年度は4月始まり', () => {
    expect(fiscalYearOf('2027-03-31')).toBe(2026);
    expect(fiscalYearOf('2027-04-01')).toBe(2027);
    expect(fiscalYearOf('2026-12-07')).toBe(2026);
  });

  it('令和9年度が確定していても、2027-03-31 までは令和8年度の率（3月分の保険料までは0.23%）', () => {
    expect(confirmedShienkinRateOn('2027-01-15', confirmedR9) / 2).toBe(r8.rate / 2);
    expect(confirmedShienkinRateOn('2027-03-31', confirmedR9) / 2).toBe(0.0023 / 2);
  });

  it('2027-04-01 以降は令和9年度の確定値', () => {
    expect(confirmedShienkinRateOn('2027-04-01', confirmedR9) / 2).toBe(0.0029 / 2);
    expect(confirmedShienkinRateOn('2028-03-31', confirmedR9)).toBe(0.0029);
  });

  it('その年度が確定していなければ、直前の確定値（見込み・政府試算は使わない）', () => {
    expect(confirmedShienkinRateOn('2027-04-01')).toBe(r8.rate);
    expect(confirmedShienkinRateOn('2028-06-01')).toBe(r8.rate);
  });

  it('制度が始まる前の年度は0、確定値が1つも無ければ落とす', () => {
    expect(confirmedShienkinRateOn('2026-03-31')).toBe(0);
    expect(() =>
      confirmedShienkinRateOn('2026-12-07', FISCAL_YEARS.map((y) => ({ ...y, status: '見込み' as const }))),
    ).toThrow();
  });

  it('SHIENKIN_RATE（働き損・ふるさと納税・賞与の手取り）は今日の年度の確定値の半分', () => {
    expect(SHIENKIN_RATE).toBe(confirmedShienkinRateOn(buildDateInJapan()) / 2);
  });
});

describe('年度の切り替えの見張り（CI）', () => {
  it('年度が始まったら（期日を過ぎたら）その年度を確定値に差し替える', () => {
    const today = todayInJapan();
    for (const y of FISCAL_YEARS) {
      const due = expectConfirmedBy(y.fiscalYear);
      expect(
        today < due || y.status === '確定',
        `${y.era}（${y.fiscalYear}年度）が始まりましたが、支援金率がまだ「${y.status}」です。` +
          'こども家庭庁・厚生労働省の公表値で tools/lib/kosodate-shienkin.ts の FISCAL_YEARS の該当年度を「確定」に差し替え、' +
          '出典の URL と確認日を source・checkedAt に入れてください。' +
          `まだ公表されていなければ、EXPECT_CONFIRMED_BY の ${y.fiscalYear} の期日を1か月まで延ばし、理由と確認日をコメントに書いてください` +
          '（docs/features/kosodate-shienkin-r9-rate.md の D）',
      ).toBe(true);
    }
  });

  it('期日の既定はその年度の4月1日で、延ばすのは1か月まで', () => {
    expect(expectConfirmedBy(2099)).toBe('2099-04-01');
    for (const [fy, due] of Object.entries(EXPECT_CONFIRMED_BY)) {
      expect(due >= `${fy}-04-01`).toBe(true);
      expect(due <= `${fy}-05-01`, `${fy}年度の期日 ${due} が1か月を超えて延びている`).toBe(true);
    }
  });

  it('「確定」の年度は一次情報（公的機関の URL）と確認日を持つ', () => {
    for (const y of FISCAL_YEARS.filter((f) => f.status === '確定')) {
      expect(y.source, `${y.era} に source が無い`).toBeTruthy();
      expect(y.checkedAt, `${y.era} に checkedAt が無い`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const host = new URL(y.source!).hostname;
      expect(
        /(^|\.)(cfa\.go\.jp|mhlw\.go\.jp|e-gov\.go\.jp|kyoukaikenpo\.or\.jp)$/.test(host),
        `${y.era} の source（${host}）が公的機関のドメインではない`,
      ).toBe(true);
    }
  });

  it('見込みの年度が始まっていたら、note の頭に「率はまだ公表されていません」を出す', () => {
    const r9 = FISCAL_YEARS.find((y) => y.fiscalYear === 2027)!;
    expect(r9.status).not.toBe('確定'); // 確定したらこのテストは r9 の仮の形に書き換える
    expect(noteFor(r9, '2027-03-31')).toBe(r9.note);
    const after = noteFor(r9, '2027-04-01');
    expect(after.startsWith('年度は始まっていますが、率はまだ公表されていません')).toBe(true);
    expect(after).toContain('（2026年12月7日確認）');
    expect(after.endsWith(r9.note)).toBe(true);
    // 確定・政府試算の年度には付けない
    expect(noteFor(r8, '2027-04-01')).toBe(r8.note);
    expect(calcShienkin(300_000, 0, '2027-04-01')[1].note).toBe(after);
  });
});

describe('国民健康保険・後期高齢者医療の本文（B・C）', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../app/kosodate-shienkin/page.tsx', import.meta.url)),
    'utf8',
  );

  it('国保の支援金分は18歳年度末までの子の均等割が全額軽減と書いてある', () => {
    expect(source).toContain('18歳に達する日以後の最初の3月31日');
    expect(source).toContain('全額軽減');
    expect(source).toContain('所得割には軽減がありません');
  });

  it('未就学児の5割軽減と混同しないよう、違いを書いてある', () => {
    expect(source).toContain('未就学児の均等割の5割軽減');
  });

  it('後期高齢者医療は額を計算せず、年金からの天引きと広域連合の通知を案内する', () => {
    expect(source).toContain('年金からの天引き');
    expect(source).toContain('広域連合');
  });

  it('自治体の例の額を書くときは自治体名と年度を添える（国保の均等割の額を裸で書かない）', () => {
    // 均等割の額（1,873円など）を書くなら同じ文に「区」「市」と「年度」が要る
    for (const m of source.matchAll(/[^。]*均等割[^。]*\d[\d,]*円[^。]*。/g)) {
      expect(m[0]).toMatch(/[区市町村]/);
      expect(m[0]).toContain('年度');
    }
  });
});

describe('「今日」はビルド日（ブラウザの時計で切り替えない）', () => {
  const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

  it('NEXT_PUBLIC_BUILD_DATE があればそれを使い、無い・壊れていれば実行日', () => {
    expect(buildDateInJapan('2027-03-31')).toBe('2027-03-31');
    expect(buildDateInJapan(undefined)).toBe(todayInJapan());
    expect(buildDateInJapan('')).toBe(todayInJapan());
    expect(buildDateInJapan('2027/04/01')).toBe(todayInJapan());
  });

  it('next.config.ts がビルド日を NEXT_PUBLIC_BUILD_DATE としてバンドルに焼き込む', () => {
    const config = read('../next.config.ts');
    expect(config).toMatch(/env:\s*\{\s*NEXT_PUBLIC_BUILD_DATE:/);
  });

  it('SHIENKIN_RATE と calcShienkin の既定の日付は buildDateInJapan（new Date() を直に使わない）', () => {
    expect(read('../lib/shaho-ryoritsu.ts')).toContain('confirmedShienkinRateOn(buildDateInJapan())');
    const lib = read('../lib/kosodate-shienkin.ts');
    expect(lib).toContain('today: string = buildDateInJapan()');
    expect(lib).not.toMatch(/today: string = todayInJapan\(\)/);
  });
});

describe('「率はまだ公表されていません」を画面に出す', () => {
  const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
  const r9 = FISCAL_YEARS.find((y) => y.fiscalYear === 2027)!;

  it('見込みの年度が始まったら unpublished が立つ（確定・政府試算・始まる前は立たない）', () => {
    expect(isStartedButUnpublished(r9, '2027-03-31')).toBe(false);
    expect(isStartedButUnpublished(r9, '2027-04-01')).toBe(r9.status === '見込み');
    expect(isStartedButUnpublished(r8, '2027-04-01')).toBe(false);
    const rows = calcShienkin(300_000, 0, '2027-04-01');
    expect(rows.find((r) => r.fiscalYear === 2027)!.unpublished).toBe(r9.status === '見込み');
    expect(rows.find((r) => r.fiscalYear === 2028)!.unpublished).toBe(false);
  });

  it('表Bの下に出す行は、ビルド日で未公表の年度だけ', () => {
    expect(UNPUBLISHED_TREND_ROWS).toEqual(TREND_ROWS.filter((r) => r.unpublished));
    for (const row of UNPUBLISHED_TREND_ROWS) {
      expect(row.note.startsWith('年度は始まっていますが、率はまだ公表されていません')).toBe(true);
    }
  });

  it('page.tsx と Calculator.tsx が unpublished の行の note を描画する', () => {
    const page = read('../app/kosodate-shienkin/page.tsx');
    expect(page).toContain('UNPUBLISHED_TREND_ROWS.map(');
    expect(page).toContain('{r.note}');
    const calc = read('../app/kosodate-shienkin/Calculator.tsx');
    expect(calc).toContain('r.unpublished');
    expect(calc).toContain('{r.note}');
  });
});
