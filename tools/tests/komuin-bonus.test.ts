import { describe, expect, it } from 'vitest';
import {
  calcKomuinBonus,
  calcTedori,
  defaultTerm,
  kikanritsu,
  kimatsuRatio,
  kyosaiPremiums,
  monthsLabel,
  nationalMonths,
  parseMonths,
  PRE_REVISION,
  quickTable,
  SERVICE_PERIODS,
  TERMS,
  termsFor,
  type BonusTerm,
} from '@/lib/komuin-bonus';

/**
 * 仕様: docs/features/komuin-bonus-keisan.md
 * 月数・成績率は e-Gov 法令API v2 の改正後の本文（2026-12-05 取得）と突き合わせた値。
 */
const term = (id: string) => TERMS.find((t) => t.id === id) as BonusTerm;
const DEC = term('2026-12');

describe('支給月数の表（給与法 19条の4・19条の7、人事院規則9-40 第13条）', () => {
  it('2026年12月期：期末1.2875・勤勉の枠1.0875（計2.375月）・標準の成績率1.0475', () => {
    expect(DEC.kimatsu).toBe(12875);
    expect(DEC.kinbenAverage).toBe(10875);
    expect(DEC.kimatsu + DEC.kinbenAverage).toBe(23750);
    expect(DEC.kinbenStandard).toBe(10475);
  });

  it('2027年6月期以降：期末1.275・勤勉の枠1.075（計2.35月）・標準1.035', () => {
    const t = term('2027-06');
    expect([t.kimatsu, t.kinbenAverage, t.kinbenStandard]).toEqual([12750, 10750, 10350]);
  });

  it('2026年度の年間は4.70月（6月期は改正前の2.325月）', () => {
    const jun = term('2026-06');
    expect(jun.kimatsu + jun.kinbenAverage).toBe(23250);
    expect(jun.kimatsu + jun.kinbenAverage + DEC.kimatsu + DEC.kinbenAverage).toBe(47000);
  });

  it('改正前（年4.65月）の比較相手は6月期と同じ月数', () => {
    const jun = term('2026-06');
    expect(PRE_REVISION.kimatsu).toBe(jun.kimatsu);
    expect(PRE_REVISION.kinbenStandard).toBe(jun.kinbenStandard);
    expect((PRE_REVISION.kimatsu + PRE_REVISION.kinbenAverage) * 2).toBe(46500);
  });

  it('標準の成績率は平均の月数（枠）より低い', () => {
    for (const t of TERMS) expect(t.kinbenStandard).toBeLessThan(t.kinbenAverage);
  });

  it('全行に根拠の法令がある', () => {
    for (const t of TERMS) expect(t.basis).toMatch(/公布の改正給与法/);
  });
});

describe('期末手当・勤勉手当の計算', () => {
  it('月額30万円・扶養なし・地域手当0・加算0・在職6か月の2026年12月期', () => {
    const r = calcKomuinBonus({ salary: 300_000, fuyo: 0, chiikiPercent: 0, ...nationalMonths(DEC) });
    expect(r.kimatsu).toBe(386_250); // 300,000 × 1.2875
    expect(r.kinben).toBe(314_250); // 300,000 × 1.0475（標準の成績率）
    expect(r.total).toBe(700_500);
    // 平均の月数（枠）で当てると 326,250 円で、標準の成績率とは違う
    const avg = calcKomuinBonus({
      salary: 300_000,
      fuyo: 0,
      chiikiPercent: 0,
      kimatsuMonths: DEC.kimatsu,
      kinbenRate: DEC.kinbenAverage,
    });
    expect(avg.kinben).toBe(326_250);
  });

  it('扶養手当は勤勉手当の基礎額に入らない', () => {
    const a = calcKomuinBonus({ salary: 300_000, fuyo: 0, chiikiPercent: 0, ...nationalMonths(DEC) });
    const b = calcKomuinBonus({ salary: 300_000, fuyo: 13_000, chiikiPercent: 0, ...nationalMonths(DEC) });
    expect(b.kinbenBase).toBe(a.kinbenBase);
    expect(b.kinben).toBe(a.kinben);
    expect(b.kimatsuBase).toBe(313_000);
    expect(b.kimatsu).toBe(Math.floor(313_000 * 1.2875));
  });

  it('地域手当20%：期末の基礎額は（俸給＋扶養）×1.2、勤勉の基礎額は俸給×1.2', () => {
    const r = calcKomuinBonus({ salary: 300_000, fuyo: 10_000, chiikiPercent: 20, ...nationalMonths(DEC) });
    expect(r.kimatsuBase).toBe(372_000);
    expect(r.kinbenBase).toBe(360_000);
    expect(r.kimatsu).toBe(478_950); // 372,000 × 1.2875
    expect(r.kinben).toBe(377_100); // 360,000 × 1.0475
  });

  it('役職段階別加算10%は（俸給＋俸給の地域手当）にだけ掛かり、両方の基礎額に入る', () => {
    const r = calcKomuinBonus({
      salary: 300_000,
      fuyo: 10_000,
      chiikiPercent: 20,
      kasanPercent: 10,
      ...nationalMonths(DEC),
    });
    expect(r.kasan).toBe(36_000);
    expect(r.kimatsuBase).toBe(408_000);
    expect(r.kinbenBase).toBe(396_000);
  });

  it('加算割合は20%で頭打ち', () => {
    const r = calcKomuinBonus({ salary: 300_000, fuyo: 0, chiikiPercent: 0, kasanPercent: 35, ...nationalMonths(DEC) });
    expect(r.kasan).toBe(60_000);
  });

  it('在職5か月：期末は80%、勤勉は期間率90%で別に下がる', () => {
    const r = calcKomuinBonus({ salary: 300_000, fuyo: 0, chiikiPercent: 0, period: '5m', ...nationalMonths(DEC) });
    expect(r.kimatsuRatio).toBe(80);
    expect(r.kikanritsu).toBe(90);
    expect(r.kimatsu).toBe(309_000); // 386,250 × 0.8
    expect(r.kinben).toBe(282_825); // 314,250 × 0.9
  });

  it('在職期間別割合（給与法 19条の4 第2項）と期間率（規則9-40 別表第二）', () => {
    expect(kimatsuRatio('6m')).toBe(100);
    expect(kimatsuRatio('5m15')).toBe(80);
    expect(kimatsuRatio('3m')).toBe(60);
    expect(kimatsuRatio('2m15')).toBe(30);
    expect(kimatsuRatio('lt15d')).toBe(30);
    expect(SERVICE_PERIODS.map((p) => kikanritsu(p.id))).toEqual([
      100, 95, 90, 80, 70, 60, 50, 40, 30, 20, 15, 10, 5,
    ]);
  });

  it('地方：月数を書き換えたらその月数で計算される', () => {
    const r = calcKomuinBonus({
      salary: 300_000,
      fuyo: 0,
      chiikiPercent: 0,
      kimatsuMonths: parseMonths('1.3') as number,
      kinbenRate: parseMonths('1.05') as number,
    });
    expect(r.kimatsu).toBe(390_000);
    expect(r.kinben).toBe(315_000);
  });

  it('改正前との差：月額30万円なら期末 +7,500円・勤勉 +7,500円', () => {
    const now = calcKomuinBonus({ salary: 300_000, fuyo: 0, chiikiPercent: 0, ...nationalMonths(DEC) });
    const before = calcKomuinBonus({ salary: 300_000, fuyo: 0, chiikiPercent: 0, ...nationalMonths(PRE_REVISION) });
    expect(now.kimatsu - before.kimatsu).toBe(7_500);
    expect(now.kinben - before.kinben).toBe(7_500);
  });

  it('負の値や0は0円', () => {
    const r = calcKomuinBonus({ salary: -1, fuyo: -1, chiikiPercent: -5, ...nationalMonths(DEC) });
    expect(r.total).toBe(0);
  });
});

describe('期の選択', () => {
  it('次に支給される期を既定にする', () => {
    expect(defaultTerm('2026-12-05').id).toBe('2026-12');
    expect(defaultTerm('2026-12-10').id).toBe('2026-12');
    expect(defaultTerm('2026-12-11').id).toBe('2027-06');
    expect(termsFor('2027-06-30').some((t) => t.assumed)).toBe(false);
  });

  it('表の最後の期を過ぎたら、最後の期の月数で「未確定」の期を既定にする', () => {
    const t = defaultTerm('2027-07-01');
    expect(t.id).toBe('2027-12');
    expect(t.label).toBe('2027年12月期');
    expect(t.payDate).toBe('2027-12-10');
    expect(t.assumed).toBe(true);
    expect(t.kimatsu).toBe(term('2027-06').kimatsu);
    expect(termsFor('2027-07-01')).toHaveLength(TERMS.length + 1);
  });
});

describe('共済の掛金と手取り', () => {
  it('雇用保険料は0円', () => {
    expect(kyosaiPremiums(700_500, 4.5).employment).toBe(0);
  });

  it('標準期末手当等の額は1,000円未満切り捨て、厚生年金9.15%・退職等年金給付0.75%', () => {
    const p = kyosaiPremiums(700_500, 4.5);
    expect(p.standardBonus).toBe(700_000);
    expect(p.pension).toBe(64_050);
    expect(p.taishoku).toBe(5_250);
    expect(p.short).toBe(31_500);
    expect(p.total).toBe(100_800);
  });

  it('150万円を超えたら厚生年金・退職等年金給付の掛金は上限で止まる', () => {
    const p = kyosaiPremiums(2_000_000, 4.5);
    expect(p.pensionCapped).toBe(true);
    expect(p.pension).toBe(137_250);
    expect(p.taishoku).toBe(11_250);
    expect(p.short).toBe(90_000); // 短期は年度累計573万円までなので止まらない
  });

  it('源泉所得税は算出率の表（甲欄）で引く', () => {
    // 前月の社保控除後25万円・扶養0人 → 4.084%（令和8年分 甲欄 94千円以上260千円未満）
    const t = calcTedori({ bonus: 700_500, prevAfterSocial: 250_000, dependents: 0, shortRatePercent: 4.5 });
    expect(t.rate?.rateMilli).toBe(4084);
    expect(t.incomeTax).toBe(Math.floor(((700_500 - 100_800) * 4084) / 100_000));
    expect(t.net).toBe(700_500 - 100_800 - (t.incomeTax as number));
  });

  it('前月に給与が無い・10倍を超えるときは月額表の特例として金額を出さない', () => {
    expect(calcTedori({ bonus: 700_500, prevAfterSocial: 0, dependents: 0, shortRatePercent: 4.5 }).special).toBe(
      'no-prev-salary',
    );
    const t = calcTedori({ bonus: 700_500, prevAfterSocial: 50_000, dependents: 0, shortRatePercent: 4.5 });
    expect(t.special).toBe('over-10x');
    expect(t.net).toBeNull();
  });
});

describe('表示と早見表', () => {
  it('月数の表示と読み取り', () => {
    expect(monthsLabel(12875)).toBe('1.2875');
    expect(monthsLabel(12750)).toBe('1.275');
    expect(parseMonths('1.2875')).toBe(12875);
    expect(parseMonths('')).toBeNull();
    expect(parseMonths('abc')).toBeNull();
  });

  it('早見表は月額20万〜50万円の7行で、30万円の行は計算機と一致', () => {
    const rows = quickTable(DEC);
    expect(rows).toHaveLength(7);
    expect(rows.find((r) => r.salary === 300_000)?.total).toBe(700_500);
  });
});
