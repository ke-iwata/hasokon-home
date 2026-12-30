import { describe, expect, it } from 'vitest';
import {
  DISCLAIMER,
  FUTAN_KAGEN_STATUS,
  KAGEN_PENDING_BAND,
  MAX_PROJECTION_NENDO,
  adjustJutaku,
  adjustShogyo,
  applyRate,
  calcGengaku,
  calcLand,
  calculate,
  cycleEnd,
  defaultNendo,
  gengakuAreaRule,
  gengakuStartNendo,
  installments,
  isKagenPending,
  kagenRate,
  menzeitenHouse,
  parseArea,
  parseYen,
  project,
  type HouseInput,
  type Input,
  type LandInput,
} from '@/lib/kotei-shisanzei';

/**
 * 仕様: docs/features/kotei-shisanzei-keisan.md の「テスト」
 */

const STD = { kotei: 1.4, toshi: 0.3 };

const jutaku = (over: Partial<LandInput> = {}): LandInput => ({
  kind: 'jutaku',
  area: 150,
  units: 1,
  value: 12_000_000,
  floorArea: null,
  prevBaseKotei: 2_000_000,
  prevBaseToshi: 4_000_000,
  ...over,
});

const input = (over: Partial<Input> = {}): Input => ({
  nendo: 2027,
  lands: [jutaku()],
  house: null,
  rates: STD,
  ...over,
});

const house = (over: Partial<HouseInput> = {}): HouseInput => ({
  value: 10_000_000,
  builtDate: '2026-06-10',
  structure: 'ippan',
  totalFloor: 100,
  livingFloor: 100,
  ...over,
});

describe('住宅用地の特例', () => {
  it('150㎡・評価額1,200万円・負担水準100% → 課税標準200万円・固定資産税28,000円・都市計画税12,000円', () => {
    const r = calculate(input());
    expect(r.lands[0].baseKotei).toBe(2_000_000);
    expect(r.lands[0].baseToshi).toBe(4_000_000);
    expect(r.kotei.tax).toBe(28_000);
    expect(r.toshi.tax).toBe(12_000);
    expect(r.total).toBe(40_000);
  });

  it('300㎡（1戸）は200㎡ 部分が1/6、100㎡ 部分が1/3', () => {
    const l = calcLand(jutaku({ area: 300, value: 30_000_000, prevBaseKotei: null, prevBaseToshi: null }), 2027);
    const p = l.parts[0];
    expect(p.shokiboArea).toBe(200);
    expect(p.ippanArea).toBe(100);
    expect(l.honsokuKotei).toBe(Math.floor(20_000_000 / 6) + Math.floor(10_000_000 / 3));
    expect(l.honsokuToshi).toBe(Math.floor(20_000_000 / 3) + Math.floor((10_000_000 * 2) / 3));
  });

  it('戸数を増やすと小規模の上限が200㎡ × 戸数になる', () => {
    const l = calcLand(jutaku({ area: 300, units: 2, value: 30_000_000 }), 2027);
    expect(l.parts[0].shokiboArea).toBe(300);
    expect(l.parts[0].ippanArea).toBe(0);
  });

  it('一般住宅用地の上限：敷地500㎡・延床30㎡ → 住宅用地は300㎡まで（小規模200・一般100）、残り200㎡は非住宅用地', () => {
    const l = calcLand(jutaku({ area: 500, value: 50_000_000, floorArea: 30 }), 2027);
    expect(l.floorCapSkipped).toBe(false);
    expect(l.parts).toHaveLength(2);
    expect(l.parts[0]).toMatchObject({ kind: 'jutaku', area: 300, shokiboArea: 200, ippanArea: 100 });
    expect(l.parts[1]).toMatchObject({ kind: 'hijutaku', area: 200, value: 20_000_000 });
    // 非住宅の部分は商業地等と同じく評価額 × 70% が上限
    expect(l.parts[1].kotei.honsoku).toBe(14_000_000);
  });

  it('延床が空なら10倍の上限を掛けない（小規模200㎡・一般300㎡）', () => {
    const l = calcLand(jutaku({ area: 500, value: 50_000_000, floorArea: null }), 2027);
    expect(l.floorCapSkipped).toBe(true);
    expect(l.parts).toHaveLength(1);
    expect(l.parts[0]).toMatchObject({ shokiboArea: 200, ippanArea: 300 });
  });
});

describe('負担調整', () => {
  it('負担水準80%の住宅用地 → 前年度 ＋ 本則 × 5%', () => {
    const r = adjustJutaku(2_000_000, 1_600_000, 0.2);
    expect(r.level).toBeCloseTo(80);
    expect(r.rule).toBe('step');
    expect(r.base).toBe(1_700_000);
  });

  it('引き上げた額が本則を超えたら本則で止まる', () => {
    const r = adjustJutaku(2_000_000, 1_950_000, 0.2);
    expect(r).toMatchObject({ base: 2_000_000, rule: 'cap' });
  });

  it('下限：令和8年度は本則の20%、令和9年度からは25%（確認待ち）', () => {
    expect(adjustJutaku(2_000_000, 100_000, kagenRate(2026))).toMatchObject({ base: 400_000, rule: 'kagen' });
    expect(adjustJutaku(2_000_000, 100_000, kagenRate(2027))).toMatchObject({ base: 500_000, rule: 'kagen' });
  });

  it('両税目で負担水準が異なる住宅用地は、税目ごとに別の課税標準になる', () => {
    const r = calculate(input({ lands: [jutaku({ prevBaseKotei: 2_000_000, prevBaseToshi: 3_200_000 })] }));
    const p = r.lands[0].parts[0];
    expect(p.kotei).toMatchObject({ rule: 'honsoku', base: 2_000_000 });
    expect(p.toshi).toMatchObject({ rule: 'step', base: 3_400_000 });
    expect(r.toshi.tax).toBe(10_200);
  });

  it('前年度の課税標準額が空の税目だけ、上限で概算する', () => {
    const r = calculate(input({ lands: [jutaku({ prevBaseKotei: 1_600_000, prevBaseToshi: null })] }));
    const p = r.lands[0].parts[0];
    expect(p.kotei.rule).toBe('step');
    expect(p.toshi).toMatchObject({ rule: 'noPrev', base: 4_000_000, level: null });
  });

  describe('商業地等の3区分（評価額1,000万円）', () => {
    const v = 10_000_000;
    it('70%ちょうどは据え置き、70%を超えると評価額 × 70%', () => {
      expect(adjustShogyo(v, 7_000_000, 0.2)).toMatchObject({ rule: 'sueoki', base: 7_000_000 });
      expect(adjustShogyo(v, 7_000_001, 0.2)).toMatchObject({ rule: 'cap70', base: 7_000_000 });
    });
    it('60%ちょうどは据え置き、60%未満は前年度 ＋ 評価額 × 5%（60%が上限）', () => {
      expect(adjustShogyo(v, 6_000_000, 0.2)).toMatchObject({ rule: 'sueoki', base: 6_000_000 });
      expect(adjustShogyo(v, 5_999_999, 0.2)).toMatchObject({ rule: 'cap', base: 6_000_000 });
      expect(adjustShogyo(v, 3_000_000, 0.2)).toMatchObject({ rule: 'step', base: 3_500_000 });
    });
    it('下限は評価額 × 下限率', () => {
      expect(adjustShogyo(v, 1_000_000, 0.2)).toMatchObject({ rule: 'kagen', base: 2_000_000 });
      expect(adjustShogyo(v, 1_000_000, 0.25)).toMatchObject({ rule: 'kagen', base: 2_500_000 });
    });
  });

  it('非住宅の部分には前年度を上限の比で按分する', () => {
    const l = calcLand(
      jutaku({ area: 500, value: 50_000_000, floorArea: 30, prevBaseKotei: 1_000_000, prevBaseToshi: null }),
      2027,
    );
    const [res, non] = l.parts;
    expect((res.kotei.prev ?? 0) + (non.kotei.prev ?? 0)).toBe(1_000_000);
    // 負担水準がそろうように按分している
    expect(res.kotei.prev! / res.kotei.honsoku).toBeCloseTo(non.kotei.prev! / non.kotei.honsoku, 4);
  });
});

describe('新築住宅の減額', () => {
  it('開始年度は新築後に最初に来る1月1日の年度（1月1日ちょうどはその年度）', () => {
    expect(gengakuStartNendo('2026-06-10')).toBe(2027);
    expect(gengakuStartNendo('2027-01-01')).toBe(2027);
    expect(gengakuStartNendo('2026-12-31')).toBe(2027);
    expect(gengakuStartNendo('2027-01-02')).toBe(2028);
    expect(gengakuStartNendo('')).toBeNull();
  });

  it('一般住宅は3年度分。期間の最終年度の翌年度に減額が消える', () => {
    const h = house();
    expect(calcGengaku(h, 2027, 1.4)).toMatchObject({ status: 'active', remaining: 3, amount: 70_000 });
    expect(calcGengaku(h, 2029, 1.4)).toMatchObject({ status: 'active', remaining: 1 });
    expect(calcGengaku(h, 2030, 1.4)).toMatchObject({ status: 'expired-now', amount: 0 });
    expect(calcGengaku(h, 2031, 1.4).status).toBe('expired');
    expect(calcGengaku(h, 2026, 1.4).status).toBe('not-yet');
  });

  it('構造で期間が変わる（3階建以上の耐火5・長期優良 一般5・中高層7）', () => {
    expect(calcGengaku(house({ structure: 'chukoso' }), 2031, 1.4).status).toBe('active');
    expect(calcGengaku(house({ structure: 'chukoso' }), 2032, 1.4).status).toBe('expired-now');
    expect(calcGengaku(house({ structure: 'choki-ippan' }), 2031, 1.4).endNendo).toBe(2031);
    expect(calcGengaku(house({ structure: 'choki-chukoso' }), 2033, 1.4).endNendo).toBe(2033);
  });

  it('120㎡を超える部分は減額しない', () => {
    // 税額140,000円 × 120/150 × 1/2
    expect(calcGengaku(house({ totalFloor: 150, livingFloor: 150 }), 2027, 1.4).amount).toBe(56_000);
  });

  it('床面積が要件外なら減額しない（新築日で要件が変わる）', () => {
    expect(gengakuAreaRule('2025-06-01')).toEqual({ min: 50, max: 280 });
    expect(gengakuAreaRule('2026-04-01')).toEqual({ min: 40, max: 240 });
    expect(calcGengaku(house({ builtDate: '2025-06-01', totalFloor: 45, livingFloor: 45 }), 2027, 1.4).status).toBe(
      'area-out',
    );
    expect(calcGengaku(house({ totalFloor: 45, livingFloor: 45 }), 2027, 1.4).status).toBe('active');
    expect(calcGengaku(house({ totalFloor: 250, livingFloor: 250 }), 2027, 1.4).status).toBe('area-out');
  });

  it('居住部分が床面積の1/2未満なら減額しない', () => {
    expect(calcGengaku(house({ totalFloor: 200, livingFloor: 90 }), 2027, 1.4).status).toBe('not-residential');
  });

  it('減額期間中でも都市計画税は満額', () => {
    const r = calculate(input({ house: house() }));
    expect(r.house?.gengaku.status).toBe('active');
    expect(r.kotei.gengaku).toBe(70_000);
    // 固定資産税：(200万 + 1,000万) × 1.4% − 70,000
    expect(r.kotei.tax).toBe(168_000 - 70_000);
    // 都市計画税：(400万 + 1,000万) × 0.3%（減額なし）
    expect(r.toshi.tax).toBe(42_000);
    expect(r.toshi.gengaku).toBe(0);
  });
});

describe('免税点', () => {
  const land = (value: number): LandInput => ({
    kind: 'shogyo',
    area: 100,
    units: 1,
    value,
    prevBaseKotei: value,
    prevBaseToshi: value,
  });
  it('土地の課税標準 299,999 円は0、300,000 円は課税', () => {
    // 評価額 × 70% が課税標準になるよう、前年度を高めにして 70% に引き下げさせる
    const below = calculate(input({ lands: [land(428_570)] })); // 70% = 299,999
    expect(below.lands[0].baseKotei).toBe(299_999);
    expect(below.kotei.landExempt).toBe(true);
    expect(below.total).toBe(0);
    const at = calculate(input({ lands: [land(428_572)] })); // 70% = 300,000
    expect(at.lands[0].baseKotei).toBe(300_000);
    expect(at.kotei.landExempt).toBe(false);
    expect(at.kotei.tax).toBe(4_200);
  });

  it('家屋の免税点は令和8年度まで20万円、令和9年度から30万円', () => {
    expect(menzeitenHouse(2026)).toBe(200_000);
    expect(menzeitenHouse(2027)).toBe(300_000);
    const h = house({ value: 250_000, builtDate: null });
    expect(calculate(input({ nendo: 2026, lands: [], house: h })).kotei.houseExempt).toBe(false);
    expect(calculate(input({ nendo: 2027, lands: [], house: h })).kotei.houseExempt).toBe(true);
  });
});

describe('端数処理', () => {
  it('課税標準の1,000円未満を切り捨てる', () => {
    const r = calculate(input({ lands: [jutaku({ value: 12_005_994, prevBaseKotei: 9e9, prevBaseToshi: 9e9 })] }));
    expect(r.lands[0].baseKotei).toBe(2_000_999);
    expect(r.kotei.taxableBase).toBe(2_000_000);
    expect(r.kotei.tax).toBe(28_000);
  });

  it('税額の100円未満を切り捨てる', () => {
    const r = calculate(
      input({ lands: [{ kind: 'shogyo', area: 50, units: 1, value: 1_762_858, prevBaseKotei: 1_234_000, prevBaseToshi: 1_234_000 }] }),
    );
    // 1,234,000 × 1.4% = 17,276 → 17,200
    expect(r.kotei.grossTax).toBe(17_276);
    expect(r.kotei.tax).toBe(17_200);
  });

  it('税率を浮動小数の誤差なく掛ける', () => {
    expect(applyRate(2_000_000, 1.4)).toBe(28_000);
    expect(applyRate(1_000, 0.3)).toBe(3);
    expect(applyRate(123_456_789_000, 1.4)).toBe(1_728_395_046);
  });
});

describe('税率の欄', () => {
  it('税率を変えると計算が追従する', () => {
    const r = calculate(input({ rates: { kotei: 1.5, toshi: 0.2 } }));
    expect(r.kotei.tax).toBe(30_000);
    expect(r.toshi.tax).toBe(8_000);
  });
  it('都市計画税の区域外（0%）なら都市計画税は0', () => {
    expect(calculate(input({ rates: { kotei: 1.4, toshi: 0 } })).toshi.tax).toBe(0);
  });
});

describe('納期と見込み', () => {
  it('年4回の納期は第1期に端数を寄せる', () => {
    expect(installments(40_000)).toEqual([10_000, 10_000, 10_000, 10_000]);
    expect(installments(98_700)).toEqual([24_900, 24_600, 24_600, 24_600]);
    expect(installments(0)).toEqual([0, 0, 0, 0]);
  });

  it('見込みは令和11年度で止め、引き上げ中の土地は毎年上がる', () => {
    const inp = input({ lands: [jutaku({ prevBaseKotei: 1_600_000, prevBaseToshi: 3_200_000 })] });
    const p = project(inp);
    expect(p.years.map((y) => y.nendo)).toEqual([2028, 2029]);
    expect(p.stopAt).toBe(2030);
    expect(p.years[0].kotei).toBeGreaterThan(calculate(inp).kotei.tax);
    // 1.7M → 1.8M → 1.9M なので令和11年度でもまだ引き上げ中
    expect(p.settleNendo).toEqual([null]);
    expect(MAX_PROJECTION_NENDO).toBe(2029);
  });

  it('負担水準が本則に届く年度を出す', () => {
    const p = project(input({ lands: [jutaku({ prevBaseKotei: 1_850_000, prevBaseToshi: 4_000_000 })] }));
    // 1.85M → 1.95M（令和9）→ 2.0M（令和10で本則）
    expect(p.settleNendo).toEqual([2028]);
  });

  it('評価替えの直前の年度は見込みを出さない（令和8年度 → 次は令和9年度の評価替え）', () => {
    expect(cycleEnd(2026)).toBe(2026);
    expect(project(input({ nendo: 2026 })).years).toEqual([]);
  });

  it('見込みで新築減額が切れる年度が分かる', () => {
    const p = project(input({ house: house({ builtDate: '2025-06-10' }) }));
    // 2025-06-10 新築 → 令和8〜10年度。令和11年度に切れる
    expect(p.years.find((y) => y.nendo === 2029)?.gengaku).toBe('expired-now');
  });
});

describe('年度と文面', () => {
  it('既定の年度は10〜12月なら翌年度', () => {
    expect(defaultNendo(new Date(2026, 11, 30))).toBe(2027);
    expect(defaultNendo(new Date(2027, 4, 1))).toBe(2027);
    expect(defaultNendo(new Date(2020, 0, 1))).toBe(2026);
    expect(defaultNendo(new Date(2035, 0, 1))).toBe(2029);
  });

  it('令和9〜11年度の下限率は、法の公布までは確認待ち', () => {
    expect(isKagenPending(2026)).toBe(false);
    expect(isKagenPending(2027)).toBe(FUTAN_KAGEN_STATUS === 'pending');
    expect(KAGEN_PENDING_BAND).toContain('改正法の確認待ち（国交省の税制改正概要による）');
  });

  it('結果に出す断り書き', () => {
    expect(DISCLAIMER).toContain('市区町村の通知書の額が正です');
    expect(DISCLAIMER).toContain('検算のための目安');
  });

  it('入力の読み取り', () => {
    expect(parseYen('12,000,000円')).toBe(12_000_000);
    expect(parseYen('１２００')).toBe(1200);
    expect(parseYen('')).toBeUndefined();
    expect(parseYen('abc')).toBeNaN();
    expect(parseArea('150.25')).toBe(150.25);
    expect(parseArea('１５０㎡')).toBe(150);
    expect(parseArea('1.2.3')).toBeNaN();
  });
});

describe('内訳表', () => {
  it('家屋の税額は減額前で出し、減額は別の行にする（二重に引かない）', () => {
    const r = calculate(input({ house: house() }));
    expect(r.kotei.houseTax).toBe(140_000);
    expect(r.kotei.gengaku).toBe(70_000);
    expect(r.kotei.landTax + r.kotei.houseTax - r.kotei.gengaku).toBe(r.kotei.tax);
  });
});

describe('FAQ の文面', () => {
  it('特例が外れたときの上限は 70% ÷ 1/6 ＝ 約4.2倍（都市計画税は 70% ÷ 1/3 ＝ 約2.1倍）で、「6倍」と書かない', async () => {
    const { TOKUREI_HAZURE_FAQ_A, TOKUREI_HAZURE_MULTIPLE } = await import('@/lib/kotei-shisanzei');
    expect(TOKUREI_HAZURE_MULTIPLE).toEqual({ kotei: 4.2, toshi: 2.1 });
    expect(TOKUREI_HAZURE_FAQ_A).toContain('約4.2倍');
    expect(TOKUREI_HAZURE_FAQ_A).toContain('約2.1倍');
    expect(TOKUREI_HAZURE_FAQ_A).not.toMatch(/6倍/);
    const { readFileSync } = await import('node:fs');
    const page = readFileSync(new URL('../app/kotei-shisanzei/page.tsx', import.meta.url), 'utf8');
    expect(page).not.toMatch(/6倍/);
    expect(page).toContain('TOKUREI_HAZURE_FAQ_A');
  });
});
