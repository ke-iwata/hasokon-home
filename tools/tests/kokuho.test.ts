import { describe, expect, it } from 'vitest';
import {
  customTable,
  fiscalYearMonths,
  incomeDetailOf,
  installmentsOf,
  KOKUHO_TABLES,
  kokuhoHousehold,
  kokuhoTableFor,
  maternityMonths,
  parseAmount,
  type HouseholdInput,
  type MemberInput,
  type PartInput,
  type PartKey,
} from '@/lib/kokuho';

/**
 * 国民健康保険料 計算機の計算部品のテスト。
 * 仕様: docs/features/kokuho-hokenryo-keisan.md（受け入れ条件・テスト）
 *
 * 退職後の健康保険 比較が使う kokuhoAnnual() は tests/taishokugo-kenko-hoken.test.ts が見張る
 * （部品を lib/kokuho.ts へ移したあともそのまま通ること＝受け入れ条件7）。
 */

const R8 = KOKUHO_TABLES[0];
const FY = 2026;

const m = (over: Partial<MemberInput> = {}): MemberInput => ({
  ageBand: 'adult',
  salary: 0,
  pension: 0,
  other: 0,
  involuntary: false,
  ...over,
});

const calc = (members: MemberInput[], over: Partial<HouseholdInput> = {}) =>
  kokuhoHousehold({ fiscalYear: FY, table: R8, members, ...over });

const part = (r: ReturnType<typeof calc>, key: PartKey) => r.parts.find((p) => p.key === key)!;

describe('新宿区の令和8年度の計算例と1円単位で一致する', () => {
  // 出典：新宿区「保険料の計算例について」（令和8年度）2026-12-23 確認
  // https://www.city.shinjuku.lg.jp/hoken/hoken01_002029.html

  it('例1：単身・20歳・給与収入240万円（給与所得160万円）→ 190,859円', () => {
    const r = calc([m({ salary: 2_400_000 })]);
    expect(r.members[0].salaryIncome).toBe(1_600_000);
    expect(r.members[0].base).toBe(1_170_000);
    expect(part(r, 'iryo').shotokuwari).toBe(87_867);
    expect(part(r, 'shien').shotokuwari).toBe(32_760);
    expect(part(r, 'kodomo').shotokuwari).toBe(3_159);
    expect(r.parts.reduce((s, p) => s + p.kintou, 0)).toBe(67_073);
    expect(r.total).toBe(190_859);
    // 6月 19,139円・7月〜3月 19,080円
    expect(r.installments).toEqual({ first: 19_139, rest: 19_080 });
    expect(r.keigen.tenths).toBe(0);
  });

  it('例2：4人世帯（所得500万円の世帯主・配偶者・18歳（年度中に19歳）・17歳 所得50万円）→ 757,331円', () => {
    const r = calc([
      m({ other: 5_000_000 }),
      m(),
      // 18歳で年度中に19歳になる子は子ども分の均等割がかかる（18歳の年度末を過ぎている）
      m(),
      m({ ageBand: 'minor', other: 500_000 }),
    ]);
    expect(part(r, 'iryo').kintou).toBe(190_400);
    expect(part(r, 'shien').kintou).toBe(70_400);
    expect(part(r, 'kodomo').kintou).toBe(5_619);
    expect(part(r, 'iryo').shotokuwari).toBe(348_464);
    expect(part(r, 'shien').shotokuwari).toBe(129_920);
    expect(part(r, 'kodomo').shotokuwari).toBe(12_528);
    expect(r.total).toBe(757_331);
    expect(r.installments).toEqual({ first: 75_761, rest: 75_730 });
  });

  it('例3：年金だけの夫婦（71歳 年金310万円・68歳 年金260万円）→ 413,458円', () => {
    const r = calc([m({ ageBand: 'senior', pension: 3_100_000 }), m({ ageBand: 'senior', pension: 2_600_000 })]);
    expect(r.members.map((d) => d.pensionIncome)).toEqual([2_000_000, 1_500_000]);
    expect(r.members.map((d) => d.base)).toEqual([1_570_000, 1_070_000]);
    expect(r.total).toBe(413_458);
    expect(r.installments).toEqual({ first: 41_398, rest: 41_340 });
  });

  it('40〜64歳の介護分あり：単身・45歳・給与収入600万円 → 596,166円（退職後の比較と同じ額）', () => {
    const r = calc([m({ ageBand: 'kaigo', salary: 6_000_000 })]);
    expect(r.members[0].salaryIncome).toBe(4_360_000);
    expect(part(r, 'kaigo')).toMatchObject({ applies: true, shotokuwari: 95_499, kintou: 17_800, amount: 113_299 });
    expect(r.total).toBe(596_166);
  });

  it('40〜64歳がいない世帯は介護分が0円', () => {
    const r = calc([m({ salary: 6_000_000 })]);
    expect(part(r, 'kaigo')).toMatchObject({ applies: false, amount: 0 });
  });
});

describe('軽減の境目', () => {
  it('単身：判定所得43万円ちょうど→7割、1円超→5割、5割の線（74万円）まで5割、超えると2割', () => {
    expect(calc([m({ other: 430_000 })]).keigen.tenths).toBe(7);
    expect(calc([m({ other: 430_001 })]).keigen.tenths).toBe(5);
    expect(calc([m({ other: 740_000 })]).keigen.tenths).toBe(5);
    expect(calc([m({ other: 740_001 })]).keigen.tenths).toBe(2);
    expect(calc([m({ other: 1_000_000 })]).keigen.tenths).toBe(2);
    expect(calc([m({ other: 1_000_001 })]).keigen.tenths).toBe(0);
  });

  it('給与所得者等が2人の世帯は7割の線が10万円上がる', () => {
    // 給与収入60万円（55万円超）は給与所得者等。給与所得は0円
    const two = (other: number) => calc([m({ salary: 600_000, other }), m({ salary: 600_000 })]);
    expect(two(530_000).keigen).toMatchObject({ earners: 2, tenths: 7 });
    expect(two(530_001).keigen.tenths).toBe(5);
    // 給与収入55万円ちょうどは給与所得者等に数えない
    const notEarner = calc([m({ salary: 600_000, other: 530_000 }), m({ salary: 550_000 })]);
    expect(notEarner.keigen).toMatchObject({ earners: 1, tenths: 5 });
  });

  it('7割の世帯の均等割は 47,600円 → 14,280円', () => {
    const r = calc([m()]);
    expect(part(r, 'iryo')).toMatchObject({ kintouGross: 47_600, kintou: 14_280 });
  });

  it('65歳以上の年金所得は軽減の判定のときだけ15万円を引く', () => {
    // 年金165万円 → 年金所得55万円。判定は40万円で7割、所得割の基礎は12万円のまま
    const r = calc([m({ ageBand: 'senior', pension: 1_650_000 })]);
    expect(r.members[0]).toMatchObject({ pensionIncome: 550_000, judge: 400_000, base: 120_000, earner: true });
    expect(r.keigen.tenths).toBe(7);
  });

  it('国保に入っていない世帯主の所得も判定に数える（保険料の所得割には入らない）', () => {
    const r = calc([m()], { outsideHead: { salary: 0, pension: 0, other: 1_000_000, age65: false } });
    expect(r.keigen).toMatchObject({ judgeIncome: 1_000_000, members: 1, tenths: 2 });
    expect(part(r, 'iryo').shotokuwari).toBe(0);
    const over = calc([m()], { outsideHead: { salary: 0, pension: 0, other: 1_000_001, age65: false } });
    expect(over.keigen.tenths).toBe(0);
  });

  it('非自発的失業者は給与所得を30/100とみなす（所得割と判定の両方）', () => {
    const r = calc([m({ salary: 6_000_000, involuntary: true })]);
    expect(r.members[0]).toMatchObject({ salaryIncome: 1_308_000, judge: 1_308_000, base: 878_000 });
  });

  it('「あと◯円」は線の上10万円以内の世帯だけに出す', () => {
    expect(calc([m({ other: 1_050_000 })]).keigen.near).toEqual({ tenths: 2, gap: 50_000 });
    expect(calc([m({ other: 780_000 })]).keigen.near).toEqual({ tenths: 5, gap: 40_000 });
    expect(calc([m({ other: 1_200_000 })]).keigen.near).toBeNull();
    expect(calc([m({ other: 430_000 })]).keigen.near).toBeNull();
  });
});

describe('未就学児・18歳未満', () => {
  it('7割軽減の世帯の未就学児は「軽減後の均等割の5割」（医療 7,140円・後期 2,640円）', () => {
    const r = calc([m(), m({ ageBand: 'preschool' })]);
    expect(r.keigen.tenths).toBe(7);
    expect(part(r, 'iryo').kintou).toBe(14_280 + 7_140);
    expect(part(r, 'shien').kintou).toBe(5_280 + 2_640);
  });

  it('軽減の無い世帯の未就学児は 23,800円・8,800円', () => {
    const r = calc([m({ other: 5_000_000 }), m({ ageBand: 'preschool' })]);
    expect(part(r, 'iryo').kintou).toBe(47_600 + 23_800);
    expect(part(r, 'shien').kintou).toBe(17_600 + 8_800);
  });

  it('子ども分：18歳の年度末までの加入者の均等割は0円、18歳以上は1,873円（加算73円込み）', () => {
    const r = calc([m({ other: 5_000_000 }), m({ ageBand: 'minor' }), m({ ageBand: 'preschool' })]);
    expect(part(r, 'kodomo')).toMatchObject({ kintouGross: 1_873, kintou: 1_873, heads: 3 });
  });
});

describe('限度額と平等割', () => {
  it('令和8年度の23区の限度額で頭打ち（医療67万・後期26万・介護17万・子ども3万）', () => {
    const r = calc([m({ ageBand: 'kaigo', other: 30_000_000 })]);
    expect(r.parts.map((p) => [p.key, p.amount, p.capped])).toEqual([
      ['iryo', 670_000, true],
      ['shien', 260_000, true],
      ['kaigo', 170_000, true],
      ['kodomo', 30_000, true],
    ]);
    expect(r.total).toBe(1_130_000);
  });

  it('合計所得2,500万円超は所得割の基礎控除が0円', () => {
    expect(calc([m({ other: 26_000_000 })]).members[0].base).toBe(26_000_000);
    expect(calc([m({ other: 24_000_000 })]).members[0].base).toBe(23_570_000);
  });

  it('料率を手で入れて平等割を置いた世帯で、軽減が平等割にもかかる', () => {
    const t = { ...R8, iryo: { ...R8.iryo, perHousehold: 30_000 } };
    const low = calc([m()], { table: t });
    expect(part(low, 'iryo')).toMatchObject({ byodoGross: 30_000, byodo: 9_000 });
    const high = calc([m({ other: 5_000_000 })], { table: t });
    expect(part(high, 'iryo').byodo).toBe(30_000);
    // 平等割は世帯に1つ（人数で増えない）
    const two = calc([m({ other: 5_000_000 }), m()], { table: t });
    expect(part(two, 'iryo').byodo).toBe(30_000);
  });
});

describe('月割りと産前産後の免除', () => {
  it('加入月数で月割り（区分ごとに 年額 × 月数 ÷ 12 を切り捨て）', () => {
    const full = calc([m({ salary: 2_400_000 })]);
    const half = calc([m({ salary: 2_400_000 })], { months: 6 });
    expect(half.total).toBe(full.parts.reduce((s, p) => s + Math.floor((p.annual * 6) / 12), 0));
    expect(half.annualFull).toBe(full.total);
    expect(half.installments).toBeNull();
  });

  it('免除の月：予定月の前月から4か月、多胎は3か月前から6か月。年度の外は数えない', () => {
    expect(maternityMonths('2026-08', false)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10']);
    expect(maternityMonths('2026-08', true)).toEqual(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']);
    expect(maternityMonths('2026-13', false)).toEqual([]);
    expect(fiscalYearMonths(2026)[0]).toBe('2026-04');
    expect(fiscalYearMonths(2026)[11]).toBe('2027-03');
    const r = calc([m()], { maternity: { memberIndex: 0, dueYm: '2026-04', multiple: false } });
    expect(r.exemptMonths).toEqual(['2026-04', '2026-05', '2026-06']);
  });

  it('出産する人の所得割・均等割が免除の月だけ0円になる', () => {
    // 所得0円の単身（7割）：医療の均等割 14,280円 × 8/12
    const r = calc([m()], { maternity: { memberIndex: 0, dueYm: '2026-08', multiple: false } });
    expect(part(r, 'iryo').amount).toBe(9_520);
    // 夫婦：夫の分は残る
    const two = calc([m({ other: 5_000_000 }), m()], {
      maternity: { memberIndex: 1, dueYm: '2026-08', multiple: false },
    });
    const noEx = calc([m({ other: 5_000_000 }), m()]);
    // 妻の均等割（医療 47,600＋後期 17,600＋子ども 1,873 = 67,073円）の4か月分。区分ごとの切り捨てで数円ずれる
    const diff = noEx.total - two.total;
    expect(Math.abs(diff - 67_073 / 3)).toBeLessThan(3);
  });
});

describe('所得の数え方', () => {
  it('給与と年金の両方がある人は所得金額調整控除（最大10万円）を給与所得から引く', () => {
    // 給与200万円（令和7年分の給与所得132万円）・年金100万円（65歳未満：所得40万円）
    const d = incomeDetailOf({ salary: 2_000_000, pension: 1_000_000, other: 0 }, false, 2025, 430_000);
    expect(d).toMatchObject({ salaryIncome: 1_220_000, pensionIncome: 400_000, total: 1_620_000 });
  });

  it('令和9年度（令和8年分の所得）は令和8年分の給与所得控除（最低74万円）で数える', () => {
    const d = incomeDetailOf({ salary: 1_000_000, pension: 0, other: 0 }, false, 2026, 430_000);
    expect(d.salaryIncome).toBe(260_000);
  });
});

describe('年度の表と料率の手入力', () => {
  it('表の無い年度（令和9年度）は令和8年度で代用し proxy を立てる', () => {
    expect(kokuhoTableFor(2026)).toEqual({ table: R8, proxy: false });
    expect(kokuhoTableFor(2027)).toEqual({ table: R8, proxy: true });
  });

  it('負数・NaN・1e9 超・空欄は弾く', () => {
    expect(parseAmount('47600')).toBe(47_600);
    expect(parseAmount('-1')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('1e10')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });

  const row = (over: Partial<PartInput> = {}): PartInput => ({
    ratePercent: '7.51',
    perCapita: '47600',
    perHousehold: '',
    cap: '670000',
    ...over,
  });
  const all = (iryo: PartInput) => ({ iryo, shien: row(), kaigo: row(), kodomo: row() });

  it('手入力の表：率は%→万分率、平等割の空欄は0円、軽減と基礎控除は既定の表のもの', () => {
    const { table, invalid } = customTable(all(row({ ratePercent: '8.03', perHousehold: '911' })), 2026, R8);
    expect(invalid).toEqual([]);
    expect(table!.iryo).toEqual({ rate: 803, perCapita: 47_600, perHousehold: 911, cap: 670_000 });
    expect(table!.shien.perHousehold).toBe(0);
    expect(table!.keigen).toEqual(R8.keigen);
  });

  it('読めない欄があれば表を作らず、欄の名前を返す', () => {
    const { table, invalid } = customTable(all(row({ ratePercent: '751', cap: '-5' })), 2026, R8);
    expect(table).toBeNull();
    expect(invalid).toEqual(['医療分の所得割率', '医療分の限度額']);
  });
});

describe('普通徴収の10期', () => {
  it('各期は10円未満を切り捨て、端数は6月にまとめる', () => {
    expect(installmentsOf(190_859)).toEqual({ first: 19_139, rest: 19_080 });
    expect(installmentsOf(105)).toEqual({ first: 15, rest: 10 });
    const { first, rest } = installmentsOf(757_331);
    expect(first + rest * 9).toBe(757_331);
  });
});
