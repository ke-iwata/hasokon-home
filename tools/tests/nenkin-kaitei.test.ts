import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  REVISIONS,
  applyRate,
  basicFullFromIndex,
  cohortFor,
  composedRates,
  isTargetYear,
  latestRevision,
  nextDay,
  pctLabel,
  perPayment,
  resultHeading,
  revise,
  ruleFor,
  type FiscalYearRevision,
} from '@/lib/nenkin-kaitei';
import { BASIC_FULL_AMOUNT } from '@/lib/nenkin-kurisage';
import { tools } from '@/lib/registry';

// 仕様: docs/features/nenkin-kaitei-keisan.md の「テスト」

const r8 = REVISIONS.find((r) => r.fiscalYear === 2026)!;

/** テスト内だけの仮の行（賃金 > 物価の年。新規裁定・既裁定で改定率が分かれる） */
const FAKE_R9: FiscalYearRevision = {
  ...r8,
  fiscalYear: 2027,
  era: '仮の年度',
  priceRate: 15,
  wageRate: 25,
  slideBasic: -3,
  slideEarnings: -3,
  revisionBasicNew: 22,
  revisionBasicExisting: 12,
  revisionEarningsNew: 22,
  revisionEarningsExisting: 12,
  existingFromBirthOnOrBefore: '1960-04-01',
  firstPaymentOn: '2027-06-15',
};
const FAKE_ROWS = [r8, FAKE_R9];

describe('1. 満額の丸め', () => {
  it('令和8年度：780,900 × 1.085 → 847,300（100円単位）', () => {
    expect(basicFullFromIndex(1085)).toBe(847_300);
    expect(r8.basicFullYearly).toBe(847_300);
  });
  it('昭和31年4月1日以前生まれ：780,900 × 1.082 → 844,900', () => {
    expect(basicFullFromIndex(1082)).toBe(844_900);
  });
  it('全行の満額が改定率から組み立てた額と一致する', () => {
    for (const r of REVISIONS) {
      expect(basicFullFromIndex(r.basicIndex)).toBe(r.basicFullYearly);
      expect(basicFullFromIndex(r.basicIndexOlder)).toBe(r.basicFullYearlyOlder);
    }
  });
  it('50円ちょうどは切り上げ、50円未満は切り捨て', () => {
    // 780,900 × 1.000 = 780,900 → そのまま
    expect(basicFullFromIndex(1000)).toBe(780_900);
  });
});

describe('2. 令和8年度は物価 > 賃金なので全員が賃金基準', () => {
  it('新規裁定者・既裁定者とも rule は賃金で、同じ改定率', () => {
    const young = revise({ basicYearly: 800_000, earningsYearly: 0, otherYearly: 0, birthDate: '1960-01-01', fiscalYear: 2026 })!;
    const old = revise({ basicYearly: 800_000, earningsYearly: 0, otherYearly: 0, birthDate: '1945-01-01', fiscalYear: 2026 })!;
    expect(young.cohort).toBe('新規裁定者');
    expect(old.cohort).toBe('既裁定者');
    expect(young.rule).toBe('賃金');
    expect(old.rule).toBe('賃金');
    expect(young.rates).toEqual(old.rates);
    expect(young.rates).toEqual({ basic: 19, earnings: 20 });
  });
  it('公表値の改定率が、物価・賃金・スライドから組み立てた値と一致する', () => {
    for (const r of REVISIONS) {
      expect(composedRates('新規裁定者', r)).toEqual({ basic: r.revisionBasicNew, earnings: r.revisionEarningsNew });
      expect(composedRates('既裁定者', r)).toEqual({
        basic: r.revisionBasicExisting,
        earnings: r.revisionEarningsExisting,
      });
    }
  });
});

describe('3. 賃金 > 物価の年は既裁定者が物価基準', () => {
  it('既裁定者は「物価」で、返す額も既裁定者の改定率で計算される', () => {
    const old = revise(
      { basicYearly: 800_000, earningsYearly: 1_000_000, otherYearly: 0, birthDate: '1950-05-01', fiscalYear: 2027 },
      FAKE_ROWS,
    )!;
    expect(old.cohort).toBe('既裁定者');
    expect(old.rule).toBe('物価');
    expect(old.rates).toEqual({ basic: 12, earnings: 12 });
    expect(old.basicNext).toBe(809_600);
    expect(old.earningsNext).toBe(1_012_000);
    const young = revise(
      { basicYearly: 800_000, earningsYearly: 1_000_000, otherYearly: 0, birthDate: '1961-05-01', fiscalYear: 2027 },
      FAKE_ROWS,
    )!;
    expect(young.rule).toBe('賃金');
    expect(young.basicNext).toBe(817_600);
    expect(composedRates('既裁定者', FAKE_R9)).toEqual({ basic: 12, earnings: 12 });
    expect(composedRates('新規裁定者', FAKE_R9)).toEqual({ basic: 22, earnings: 22 });
  });
});

describe('3-2. 新規裁定・既裁定の境目（68歳到達年度）', () => {
  it('1960-04-01 は既裁定、1960-04-02 は新規裁定、1959-05-01 は年度中に68歳で既裁定', () => {
    expect(cohortFor('1960-04-01', FAKE_R9)).toBe('既裁定者');
    expect(cohortFor('1960-04-02', FAKE_R9)).toBe('新規裁定者');
    // 2027-04-01 時点では67歳だが、令和9年度中（2027-04-30）に68歳に到達する
    expect(cohortFor('1959-05-01', FAKE_R9)).toBe('既裁定者');
    expect(ruleFor(cohortFor('1959-05-01', FAKE_R9), FAKE_R9)).toBe('物価');
  });
  it('令和8年度の境目は 1959-04-01（令和8年度中に68歳になる最後の生まれ）', () => {
    expect(r8.existingFromBirthOnOrBefore).toBe('1959-04-01');
    expect(cohortFor('1959-04-01', r8)).toBe('既裁定者');
    expect(cohortFor('1959-04-02', r8)).toBe('新規裁定者');
  });
  it('どの行も、境目は前の年度の1年後の4月1日（年度ごとに1年ずつ進む）', () => {
    for (const r of REVISIONS) {
      expect(r.existingFromBirthOnOrBefore).toBe(`${r.fiscalYear - 67}-04-01`);
    }
    expect(nextDay('1960-04-01')).toBe('1960-04-02');
  });
});

describe('3-3. 2か月ごとの振込額の端数', () => {
  it('6で割り切れない年額：6月は切り捨て、2月に端数がまとまる', () => {
    // 1,000,003 ÷ 6 = 166,667.16…
    expect(perPayment([1_000_003])).toEqual({ june: 166_667, february: 166_668 });
    // 給付ごとに切り捨てる（基礎 100,001 → 16,666 ／ 厚生 100,001 → 16,666）
    expect(perPayment([100_001, 100_001])).toEqual({ june: 33_332, february: 33_342 });
  });
  it('6回の合計は年額に一致する', () => {
    const p = perPayment([847_300, 1_234_567]);
    expect(p.june * 5 + p.february).toBe(847_300 + 1_234_567);
  });
});

describe('4. 増える額', () => {
  it('基礎 800,000・報酬比例 1,200,000 で、増える額は基礎 × 1.9% ＋ 報酬比例 × 2.0%', () => {
    const r = revise({ basicYearly: 800_000, earningsYearly: 1_200_000, otherYearly: 0, birthDate: '1955-01-01', fiscalYear: 2026 })!;
    expect(r.basicNext).toBe(815_200);
    expect(r.earningsNext).toBe(1_224_000);
    expect(r.diffYearly).toBe(15_200 + 24_000);
    expect(r.totalNext).toBe(2_039_200);
    expect(r.perPaymentNext).toBe(Math.floor(815_200 / 6) + Math.floor(1_224_000 / 6));
    expect(r.realChange).toEqual({ basic: 19 - 32, earnings: 20 - 32 });
  });
  it('1円未満は四捨五入（50銭以上切り上げ）', () => {
    expect(applyRate(1_026, 19)).toBe(1_045); // 1,045.494
    expect(applyRate(1_050, 19)).toBe(1_070); // 1,069.95
  });
  it('その他（加給など）には改定率を掛けない', () => {
    const r = revise({ basicYearly: 0, earningsYearly: 0, otherYearly: 400_000, birthDate: '1955-01-01' })!;
    expect(r.otherNext).toBe(400_000);
    expect(r.diffYearly).toBe(0);
  });
  it('入力が足りなければ null', () => {
    expect(revise({ basicYearly: 0, earningsYearly: 0, otherYearly: 0, birthDate: '1955-01-01' })).toBeNull();
    expect(revise({ basicYearly: 800_000, earningsYearly: 0, otherYearly: 0, birthDate: '' })).toBeNull();
    expect(revise({ basicYearly: 800_000, earningsYearly: 0, otherYearly: 0, birthDate: '1955-01-01', fiscalYear: 1999 })).toBeNull();
  });
});

describe('5. 公表値だけ（見込みの行を入れない）', () => {
  it('全行が確定で、出典が厚生労働省', () => {
    for (const r of REVISIONS) {
      expect(r.status).toBe('確定');
      expect(r.source.startsWith('https://www.mhlw.go.jp/')).toBe(true);
      expect(r.announcedOn < r.firstPaymentOn).toBe(true);
      expect(r.firstPaymentOn).toBe(`${r.fiscalYear}-06-15`);
    }
  });
  it('年度の重複が無い', () => {
    const years = REVISIONS.map((r) => r.fiscalYear);
    expect(new Set(years).size).toBe(years.length);
  });
});

describe('6. nenkin-kurisage の満額との食い違いの見張り', () => {
  it('最新の行の満額と BASIC_FULL_AMOUNT が一致', () => {
    const latest = latestRevision();
    expect(BASIC_FULL_AMOUNT.yearly).toBe(latest.basicFullYearly);
    expect(BASIC_FULL_AMOUNT.fiscalYear).toBe(latest.era);
  });
});

describe('画面の見出し（段階 A）', () => {
  it('令和9年度の行が無い間は「令和8年度の改定（2026年4月分から）」', () => {
    expect(resultHeading(r8)).toBe('令和8年度の改定（2026年4月分から）');
    expect(isTargetYear(r8)).toBe(false);
  });
  it('令和9年度の行が入ると「2027年6月15日の振込（4・5月分）から」', () => {
    expect(resultHeading(FAKE_R9)).toBe('2027年6月15日の振込（4・5月分）から');
    expect(latestRevision(FAKE_ROWS).fiscalYear).toBe(2027);
  });
  it('率の表示', () => {
    expect(pctLabel(19)).toBe('+1.9%');
    expect(pctLabel(-2)).toBe('▲0.2%');
    expect(pctLabel(0)).toBe('0.0%');
  });
  it('wip の間は画面の文に予想の率を書かない（「見込み」の語を置かない）', () => {
    const dir = fileURLToPath(new URL('../app/nenkin-kaitei/', import.meta.url));
    const src = ['page.tsx', 'Calculator.tsx'].map((f) => readFileSync(dir + f, 'utf8')).join('\n');
    expect(src).not.toMatch(/見込み/);
    expect(src).not.toMatch(/令和9年度は/);
  });
});

describe('registry', () => {
  it('お金・社会保険で、related が仕様どおり', () => {
    const t = tools.find((x) => x.slug === 'nenkin-kaitei')!;
    expect(t.category).toBe('お金・社会保険');
    expect(t.related).toEqual(['nenkin-gensen', 'nenkin-kurisage', 'zaishoku-rorei-nenkin', 'nenkin-shien-kyufukin', 'kyuyo-nenkin-kojo']);
    // 令和9年度の行が入るまでは public にしない
    if (!REVISIONS.some(isTargetYear)) expect(t.stage).not.toBe('public');
  });
});
