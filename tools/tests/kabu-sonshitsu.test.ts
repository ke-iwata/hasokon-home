import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CARRY_IN_YEARS,
  DISCLAIMER,
  DOCUMENTS,
  EMPTY_ACCOUNT,
  FAMILY_LIMIT,
  MAX_ACCOUNTS,
  calculate,
  chooseAccounts,
  computeScenario,
  estimateWithholding,
  floorTo100,
  lastUsableYear,
  reiwaLabel,
  timelineOf,
  type Account,
  type KabuInput,
} from '@/lib/kabu-sonshitsu';
import { RULES_R8 } from '@/lib/nenmatsu-chosei';

/** 仕様: docs/features/kabu-sonshitsu-kurikoshi.md の「テスト」の表 */

const gensen = (gain: number, it?: number | null, rt?: number | null, dividend = 0, include: boolean | null = null): Account => ({
  ...EMPTY_ACCOUNT,
  kind: 'gensen',
  gain,
  dividend,
  withheldIncomeTax: it ?? null,
  withheldResident: rt ?? null,
  include,
});
const other = (gain: number): Account => ({ ...EMPTY_ACCOUNT, kind: 'other', gain });

const input = (accounts: Account[], extra: Partial<KabuInput> = {}): KabuInput => ({
  accounts,
  outsideDividend: 0,
  carryIn: [0, 0, 0],
  otherIncome: null,
  ...extra,
});

describe('部品', () => {
  it('令和の年分と、損失を使える最後の年（翌年以後3年）', () => {
    expect(reiwaLabel(2026)).toBe('令和8年分');
    expect(CARRY_IN_YEARS.map(reiwaLabel)).toEqual(['令和5年分', '令和6年分', '令和7年分']);
    expect(lastUsableYear(2023)).toBe(2026);
    expect(lastUsableYear(2026)).toBe(2029);
  });

  it('扶養の所得要件は年末調整の RULES_R8 から読む（数字を書き写さない）', () => {
    expect(FAMILY_LIMIT).toBe(RULES_R8.spouseLimit);
    expect(FAMILY_LIMIT).toBe(620_000);
  });

  it('100円未満の切り捨て', () => {
    expect(floorTo100(12_399)).toBe(12_300);
    expect(floorTo100(-5)).toBe(0);
  });

  it('書類のチェックリストに付表がある', () => {
    expect(DOCUMENTS.map((d) => d.label).join()).toContain('確定申告書付表');
  });
});

describe('仕様書のテスト表', () => {
  it('1: A −50万・B +30万（源泉 45,945／15,000）→ 両方申告し、20万を繰越、源泉の全額が戻る', () => {
    const r = calculate(input([gensen(-500_000, 0, 0), gensen(300_000, 45_945, 15_000)]));
    expect(r.scenario.included).toEqual([0, 1]);
    expect(r.scenario.gainTotal).toBe(-200_000);
    expect(r.scenario.incomeTax).toBe(0);
    expect(r.scenario.incomeTaxDiff).toBe(45_945);
    expect(r.scenario.residentDiff).toBe(15_000);
    expect(r.scenario.carryOut).toEqual([{ year: 2026, amount: 200_000, lastYear: 2029 }]);
    expect(r.verdict).toBe('refund');
  });

  it('2: A −30万だけ・繰越なし → 戻る税金 0、30万を令和9〜11年分へ繰越、申告が必要', () => {
    const r = calculate(input([gensen(-300_000, 0, 0)]));
    expect(r.scenario.included).toEqual([0]);
    expect(r.scenario.refundTotal).toBe(0);
    expect(r.scenario.carryOutTotal).toBe(300_000);
    expect(r.verdict).toBe('carry');
    expect(r.timeline.map((t) => [t.year, t.total])).toEqual([
      [2027, 300_000],
      [2028, 300_000],
      [2029, 300_000],
    ]);
  });

  it('3: A +100万・繰越 令和5年分 40万・令和7年分 30万 → 令和5年分から先に控除、課税 30万', () => {
    const s = computeScenario(input([other(1_000_000)], { carryIn: [400_000, 0, 300_000] }), [0]);
    expect(s.carry.map((c) => [c.year, c.usedGain, c.remaining])).toEqual([
      [2023, 400_000, 0],
      [2024, 0, 0],
      [2025, 300_000, 0],
    ]);
    expect(s.taxable).toBe(300_000);
    // 所得税 300,000×15% ＝45,000、復興 945、合計 45,945 を追加で納める
    expect(s.incomeTax).toBe(45_945);
    expect(s.resident).toBe(15_000);
    expect(s.incomeTaxDiff).toBe(-45_945);
    // 納める額は100円未満切り捨て
    expect(s.incomeTaxDiffRounded).toBe(-45_900);
    expect(s.residentDiffRounded).toBe(-15_000);
  });

  it('3b: 繰越損失が古い年から使われ、新しい年の分が残る', () => {
    const s = computeScenario(input([other(500_000)], { carryIn: [300_000, 400_000, 100_000] }), [0]);
    expect(s.carry.map((c) => c.remaining)).toEqual([0, 200_000, 100_000]);
    expect(s.carryOut).toEqual([
      { year: 2024, amount: 200_000, lastYear: 2027 },
      { year: 2025, amount: 100_000, lastYear: 2028 },
    ]);
  });

  it('4: 繰越 令和5年分 50万・今年 +20万 → 残り 30万は期限切れ（令和9年分へ持ち越せない）', () => {
    const r = calculate(input([other(200_000)], { carryIn: [500_000, 0, 0] }));
    expect(r.scenario.expired).toBe(300_000);
    expect(r.scenario.carryOut).toEqual([]);
    expect(r.warnings.expired).toBe(true);
    expect(r.scenario.incomeTax).toBe(0);
    expect(r.timeline.every((t) => t.total === 0)).toBe(true);
  });

  it('5: 利益の口座を含めると扶養の境目を超える → 自動の選択は還付最大のまま警告を出す', () => {
    const r = calculate(input([gensen(-100_000, 0, 0), gensen(300_000, 45_945, 15_000)], { otherIncome: 500_000 }));
    expect(r.scenario.included).toEqual([0, 1]);
    expect(r.scenario.includedIncome).toBe(200_000);
    expect(r.warnings.totalIncome).toBe(700_000);
    expect(r.warnings.familyLimitExceeded).toBe(true);
    expect(r.warnings.incomeIncluded).toBe(true);
    // 境目の内側なら出さない
    const ok = calculate(input([gensen(-100_000, 0, 0), gensen(300_000, 45_945, 15_000)], { otherIncome: 420_000 }));
    expect(ok.warnings.familyLimitExceeded).toBe(false);
    // 他の所得が未入力なら判定しない
    expect(calculate(input([gensen(-100_000, 0, 0), gensen(300_000)])).warnings.familyLimitExceeded).toBe(false);
  });

  it('5b: 合計所得は繰越控除の前の額（繰越で税がゼロでも所得に入る）', () => {
    const r = calculate(input([other(300_000)], { carryIn: [0, 0, 300_000], otherIncome: 400_000 }));
    expect(r.scenario.incomeTax).toBe(0);
    expect(r.scenario.includedIncome).toBe(300_000);
    expect(r.verdict).toBe('file');
    expect(r.warnings.familyLimitExceeded).toBe(true);
  });

  it('6: 源泉税額が空欄 → 口座内で通算したあとの額で推計（所得税 49,008・住民税 16,000）', () => {
    expect(estimateWithholding(300_000, 20_000)).toEqual({ incomeTax: 49_008, resident: 16_000 });
    const r = calculate(input([gensen(-500_000, 0, 0), gensen(300_000, null, null, 20_000)]));
    expect(r.scenario.withheldIncomeTax).toBe(49_008);
    expect(r.scenario.withheldResident).toBe(16_000);
    expect(r.warnings.estimated).toBe(true);
  });

  it('6b: 差引金額 −50万・配当等 10万で空欄 → 推計は 0（マイナスで数えない）', () => {
    expect(estimateWithholding(-500_000, 100_000)).toEqual({ incomeTax: 0, resident: 0 });
  });

  it('6c: 口座内の配当は口座を申告に含めるときだけ数える（二重に数えない）', () => {
    const acc = gensen(-500_000, 0, 0, 100_000);
    const s = computeScenario(input([acc]), [0]);
    // 口座内で通算済みの −40万 相当：配当 10万 と通算し、40万を繰越
    expect(s.dividendTotal).toBe(100_000);
    expect(s.offset).toBe(100_000);
    expect(s.lossThisYear).toBe(400_000);
    expect(s.withheldIncomeTax).toBe(0);
    const none = computeScenario(input([acc]), []);
    expect(none.dividendTotal).toBe(0);
  });

  it('7: 口座 8 行の全組み合わせ（256 通り）を 50ms 以内で調べる', () => {
    const accounts = Array.from({ length: MAX_ACCOUNTS }, (_, i) =>
      gensen((i % 2 === 0 ? -1 : 1) * (100_000 + i * 37_000), null, null, i * 5_000),
    );
    const t0 = performance.now();
    const c = chooseAccounts(input(accounts, { carryIn: [100_000, 200_000, 50_000] }));
    const elapsed = performance.now() - t0;
    expect(c.combinations).toBe(256);
    expect(elapsed).toBeLessThan(50);
    // 選ばれた組み合わせより戻る額が多い組み合わせは無い
    for (let mask = 0; mask < 256; mask++) {
      const set = [...Array(8).keys()].filter((k) => mask & (1 << k));
      expect(computeScenario(input(accounts, { carryIn: [100_000, 200_000, 50_000] }), set).refundTotal).toBeLessThanOrEqual(
        c.scenario.refundTotal,
      );
    }
  });

  it('8: 戻る額が同じなら合計所得が小さいほう（A・B だけ。C は外す）', () => {
    const r = calculate(
      input([gensen(-300_000, 0, 0), gensen(300_000, 45_945, 15_000), gensen(500_000, 76_575, 25_000)]),
    );
    expect(r.scenario.included).toEqual([0, 1]);
    expect(r.scenario.includedIncome).toBe(0);
    expect(r.scenario.incomeTaxDiff).toBe(45_945);
    expect(r.scenario.residentDiff).toBe(15_000);
    // C を足しても戻る額は同じ
    const withC = computeScenario(
      input([gensen(-300_000, 0, 0), gensen(300_000, 45_945, 15_000), gensen(500_000, 76_575, 25_000)]),
      [0, 1, 2],
    );
    expect(withC.refundTotal).toBe(r.scenario.refundTotal);
    expect(withC.includedIncome).toBe(500_000);
  });
});

describe('口座の選択と判定', () => {
  it('源泉徴収なし・一般口座は必ず申告に含める', () => {
    const r = calculate(input([other(-200_000), gensen(100_000, 15_315, 5_000)]));
    expect(r.scenario.included).toContain(0);
    expect(r.hasNonGensen).toBe(true);
  });

  it('手で外した口座は自動の選択でも含めない', () => {
    const r = calculate(input([gensen(-500_000, 0, 0), gensen(300_000, 45_945, 15_000, 0, false)]));
    expect(r.scenario.included).toEqual([0]);
    expect(r.verdict).toBe('carry');
  });

  it('手で含めた口座は戻る額が増えなくても含める', () => {
    const r = calculate(input([gensen(300_000, 45_945, 15_000, 0, true)]));
    expect(r.scenario.included).toEqual([0]);
    expect(r.scenario.refundTotal).toBe(0);
  });

  it('利益だけの源泉徴収あり口座（1,000円未満の端数あり）→ 端数の「還付」で含めない・申告不要（#626 のレビュー）', () => {
    const acc = gensen(300_999);
    // 含めたときの申告の計算では、1,000円未満の切り捨てで端数ぶん戻ることになる
    const withIt = computeScenario(input([acc]), [0]);
    expect(withIt.refundTotal).toBeGreaterThan(0);
    expect(withIt.choiceRefund).toBe(0);
    const r = calculate(input([acc], { otherIncome: 480_000 }));
    expect(r.scenario.included).toEqual([]);
    expect(r.verdict).toBe('none');
    expect(r.warnings.familyLimitExceeded).toBe(false);
    // 利益だけの口座が複数でも含めない
    const many = calculate(input([gensen(300_999), gensen(123_456, null, null, 7_890), gensen(55_555)]));
    expect(many.scenario.included).toEqual([]);
    expect(many.verdict).toBe('none');
    // 損の口座と組み合わせたとき（テスト1）は変わらない
    const t1 = calculate(input([gensen(-500_000, 0, 0), gensen(300_999)]));
    expect(t1.scenario.included).toEqual([0, 1]);
    expect(t1.verdict).toBe('refund');
  });

  it('利益の口座だけ（源泉徴収あり）→ 申告不要', () => {
    const r = calculate(input([gensen(300_000, 45_945, 15_000)]));
    expect(r.scenario.included).toEqual([]);
    expect(r.verdict).toBe('none');
    expect(r.warnings.incomeIncluded).toBe(false);
  });

  it('源泉徴収なしの口座の利益 → 追加で納める見込み', () => {
    const r = calculate(input([other(1_000_000)]));
    expect(r.verdict).toBe('pay');
    expect(r.scenario.incomeTaxDiffRounded).toBe(-153_100);
  });

  it('取引が無くても繰越損失が残っていれば申告が必要（連続申告）', () => {
    const r = calculate(input([], { carryIn: [0, 200_000, 0] }));
    expect(r.verdict).toBe('carry');
    expect(r.timeline.map((t) => t.total)).toEqual([200_000, 0, 0]);
  });

  it('口座外の配当と損益通算すると、その源泉徴収が戻る', () => {
    const r = calculate(input([gensen(-200_000, 0, 0)], { outsideDividend: 100_000 }));
    expect(r.scenario.offset).toBe(100_000);
    expect(r.scenario.incomeTaxDiff).toBe(15_315);
    expect(r.scenario.residentDiff).toBe(5_000);
    expect(r.scenario.carryOutTotal).toBe(100_000);
  });

  it('繰越損失は譲渡所得等から先に、残りを配当所得等から引く', () => {
    const s = computeScenario(input([other(100_000)], { outsideDividend: 200_000, carryIn: [250_000, 0, 0] }), [0]);
    expect(s.carry[0].usedGain).toBe(100_000);
    expect(s.carry[0].usedDividend).toBe(150_000);
    expect(s.taxable).toBe(50_000);
  });

  it('入力の上限と異常値（NaN・負の配当・9行目以降）', () => {
    const accounts = Array.from({ length: 10 }, () => gensen(-100_000, 0, 0));
    const r = calculate(input(accounts, { outsideDividend: -5, carryIn: [Number.NaN, 0, 0] }));
    expect(r.scenario.included.length).toBeLessThanOrEqual(MAX_ACCOUNTS);
    expect(r.scenario.carryOutTotal).toBe(800_000);
  });

  it('年表は損失の発生年ごとに、使える最後の年まで並ぶ', () => {
    const t = timelineOf([
      { year: 2024, amount: 10, lastYear: 2027 },
      { year: 2025, amount: 20, lastYear: 2028 },
      { year: 2026, amount: 30, lastYear: 2029 },
    ]);
    expect(t.map((x) => x.total)).toEqual([60, 50, 30]);
  });
});

describe('9: 売る時期の助言にあたる語が無い', () => {
  const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
  const sources = [
    ['page.tsx', read('../app/kabu-sonshitsu-kurikoshi/page.tsx')],
    ['Calculator.tsx', read('../app/kabu-sonshitsu-kurikoshi/Calculator.tsx')],
    ['lib', read('../lib/kabu-sonshitsu.ts')],
  ] as const;
  const BANNED = ['損出し', '今のうちに売', '年内に売', '売り時', '買い時', '売るべき', '狙い目'];

  it.each(sources)('%s', (_name, src) => {
    for (const w of BANNED) expect(src.includes(w), `「${w}」がある`).toBe(false);
  });

  it('免責の文がある', () => {
    expect(sources[0][1]).toContain('DISCLAIMER');
    expect(DISCLAIMER).toContain('税理士');
  });
});
