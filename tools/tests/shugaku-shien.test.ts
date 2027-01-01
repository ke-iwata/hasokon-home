import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  choseiCityFromCombined,
  defaultEnrollYear,
  defaultLeaveYear,
  estimateChoseiCity,
  estimateFromNenshu,
  firstLostHalf,
  fuyoCountAt,
  genmen,
  GENMEN_LIMITS,
  halfLabel,
  hantei,
  kubun,
  kyufu,
  KYUFU_MONTHLY,
  KYUFU_MONTHLY_SEIHO,
  marginToNext,
  NENSHU_ESTIMATE_NOTE,
  PRIMARY_SOURCE_CHECKED,
  santeiKijungaku,
  tashiTimeline,
  type Child,
} from '@/lib/shugaku-shien';
import { tools } from '@/lib/registry';

describe('santeiKijungaku（支給額算定基準額）', () => {
  it('課税標準額 3,000,000・調整控除額 2,500 → 177,500', () => {
    expect(santeiKijungaku({ kazeiHyojun: 3_000_000, chosei: 2_500 })).toBe(177_500);
  });

  it('政令市は控除側に 3/4：1,000,000・2,500 → 58,125 → 58,100', () => {
    expect(santeiKijungaku({ kazeiHyojun: 1_000_000, chosei: 2_500, seireiShitei: true })).toBe(58_100);
  });

  it('調整額も控除側に足す', () => {
    expect(santeiKijungaku({ kazeiHyojun: 1_000_000, chosei: 2_500, choseiGaku: 1_000 })).toBe(56_500);
  });

  it('所得割が非課税なら 0、0 未満は 0、異常値は 0', () => {
    expect(santeiKijungaku({ kazeiHyojun: 3_000_000, chosei: 2_500, hikazei: true })).toBe(0);
    expect(santeiKijungaku({ kazeiHyojun: 10_000, chosei: 2_500 })).toBe(0);
    expect(santeiKijungaku({ kazeiHyojun: NaN, chosei: -1 })).toBe(0);
  });

  it('100 円未満は切り捨て', () => {
    expect(santeiKijungaku({ kazeiHyojun: 1_001_000, chosei: 2_500 })).toBe(57_500);
  });
});

describe('調整控除額の割り戻し・概算', () => {
  it('合計 2,500 → 市町村民税分 1,500（× 3/5）、政令市は 2,000（× 4/5）', () => {
    expect(choseiCityFromCombined(2_500, false)).toBe(1_500);
    expect(choseiCityFromCombined(2_500, true)).toBe(2_000);
  });

  it('欄が無いときの概算：課税標準額 200 万円超で人的控除の差が小さければ最低 5 万円 × 3% = 1,500', () => {
    expect(
      estimateChoseiCity({ kazeiHyojun: 3_000_000, seireiShitei: false, spouse: false, fuyoGeneral: 0, fuyoSpecific: 0 }),
    ).toBe(1_500);
  });

  it('課税標準額 200 万円以下：人的控除の差（基礎5万＋配偶者5万＋特定扶養18万＝28万）× 3%', () => {
    expect(
      estimateChoseiCity({ kazeiHyojun: 1_500_000, seireiShitei: false, spouse: true, fuyoGeneral: 0, fuyoSpecific: 1 }),
    ).toBe(8_400);
    // 政令市は 4%
    expect(
      estimateChoseiCity({ kazeiHyojun: 1_500_000, seireiShitei: true, spouse: true, fuyoGeneral: 0, fuyoSpecific: 1 }),
    ).toBe(11_200);
  });
});

describe('年収から目安（近道）', () => {
  it('結果に「概算」の文言が必ず付く', () => {
    const r = estimateFromNenshu({ salary: 5_000_000, seireiShitei: false, spouse: true, fuyoGeneral: 0, fuyoSpecific: 1 });
    expect(r.note).toBe(NENSHU_ESTIMATE_NOTE);
    expect(r.note).toContain('概算');
    expect(r.kazeiHyojun).toBeGreaterThan(0);
    expect(r.chosei).toBeGreaterThan(0);
  });

  it('年収 100 万円は所得割が非課税', () => {
    const r = estimateFromNenshu({ salary: 1_000_000, seireiShitei: false, spouse: false, fuyoGeneral: 0, fuyoSpecific: 0 });
    expect(r.hikazei).toBe(true);
    expect(r.note).toContain('概算');
  });
});

describe('kubun（区分の境目）', () => {
  const none = { tashi: false, rikoNo: false };
  it('99 → 第I、100 → 第II、25,599 → 第II、25,600 → 第III、51,299 → 第III', () => {
    expect(kubun(99, none).kubun).toBe('k1');
    expect(kubun(100, none).kubun).toBe('k2');
    expect(kubun(25_599, none).kubun).toBe('k2');
    expect(kubun(25_600, none).kubun).toBe('k3');
    expect(kubun(51_299, none).kubun).toBe('k3');
  });

  it('51,300 → 多子世帯 または 私立理工農系なら第IV、どちらでもなければ対象外', () => {
    expect(kubun(51_300, { tashi: true, rikoNo: false })).toEqual({ kubun: 'k4', k4Type: 'tashi' });
    expect(kubun(51_300, { tashi: false, rikoNo: true })).toEqual({ kubun: 'k4', k4Type: 'rikoNo' });
    expect(kubun(51_300, { tashi: true, rikoNo: true })).toEqual({ kubun: 'k4', k4Type: 'tashi' });
    expect(kubun(51_300, none).kubun).toBe('none');
    expect(kubun(154_499, { tashi: false, rikoNo: true }).kubun).toBe('k4');
  });

  it('154,500 → 多子なら減免のみ、理工農系だけなら対象外', () => {
    expect(kubun(154_500, { tashi: true, rikoNo: false }).kubun).toBe('tashiOnly');
    expect(kubun(154_500, { tashi: false, rikoNo: true }).kubun).toBe('none');
  });

  it('境目までの余裕：18,400 → あと 7,200 円で第III区分', () => {
    expect(marginToNext(18_400)).toEqual({ yen: 7_200, next: 'k3' });
    expect(marginToNext(60_000)).toBeNull();
  });
});

describe('genmen（授業料・入学金の減免）', () => {
  const daigaku = { school: 'daigaku' as const };
  it('多子世帯の第II区分でも満額（2/3 を掛けない）', () => {
    const g = genmen({ kubun: 'k2', tashi: true, rikoNo: false, ...daigaku, setti: 'shiritsu' });
    expect(g).toEqual({ jugyo: 700_000, nyugaku: 260_000 });
  });

  it('多子世帯の 154,500 円以上も満額', () => {
    const g = genmen({ kubun: 'tashiOnly', tashi: true, rikoNo: false, ...daigaku, setti: 'kokkoritsu' });
    expect(g).toEqual({ jugyo: 535_800, nyugaku: 282_000 });
  });

  it('多子でない第II区分は 2/3・第III区分は 1/3（100円未満切り上げ）', () => {
    expect(genmen({ kubun: 'k2', tashi: false, rikoNo: false, ...daigaku, setti: 'kokkoritsu' })).toEqual({
      jugyo: 357_200,
      nyugaku: 188_000,
    });
    expect(genmen({ kubun: 'k3', tashi: false, rikoNo: false, ...daigaku, setti: 'shiritsu' })).toEqual({
      jugyo: 233_400,
      nyugaku: 86_700,
    });
  });

  it('私立理工農系の第IV区分は授業料の差額だけで入学金 0・給付 0', () => {
    const g = genmen({ kubun: 'k4', k4Type: 'rikoNo', tashi: false, rikoNo: true, ...daigaku, setti: 'shiritsu' });
    expect(g.nyugaku).toBe(0);
    expect(g.jugyo).toBeGreaterThan(0);
    expect(g.jugyo).toBeLessThan(GENMEN_LIMITS.shiritsu.daigaku.jugyo);
    expect(
      kyufu({ kubun: 'k4', k4Type: 'rikoNo', school: 'daigaku', setti: 'shiritsu', jitaku: false, seiho: false }),
    ).toBe(0);
  });

  it('対象外は 0', () => {
    expect(genmen({ kubun: 'none', tashi: false, rikoNo: false, ...daigaku, setti: 'shiritsu' })).toEqual({
      jugyo: 0,
      nyugaku: 0,
    });
  });

  it('上限額の表（文科省の表の万円単位の値と一致）', () => {
    const man = (v: number) => Math.round(v / 10_000);
    expect(man(GENMEN_LIMITS.kokkoritsu.daigaku.nyugaku)).toBe(28);
    expect(man(GENMEN_LIMITS.kokkoritsu.daigaku.jugyo)).toBe(54);
    expect(man(GENMEN_LIMITS.kokkoritsu.tandai.jugyo)).toBe(39);
    expect(man(GENMEN_LIMITS.kokkoritsu.kosen.jugyo)).toBe(23);
    expect(man(GENMEN_LIMITS.kokkoritsu.senmon.jugyo)).toBe(17);
    expect(man(GENMEN_LIMITS.shiritsu.tandai.jugyo)).toBe(62);
    expect(man(GENMEN_LIMITS.shiritsu.kosen.nyugaku)).toBe(13);
    expect(man(GENMEN_LIMITS.shiritsu.senmon.jugyo)).toBe(59);
  });
});

describe('kyufu（給付型奨学金の月額）', () => {
  // JASSO「給付奨学金の支給額」の表をそのまま写した値（割合の計算で出さない）
  const JASSO = {
    kokkoritsu: { jitaku: [29_200, 19_500, 9_800, 7_300], jitakugai: [66_700, 44_500, 22_300, 16_700] },
    shiritsu: { jitaku: [38_300, 25_600, 12_800, 9_600], jitakugai: [75_800, 50_600, 25_300, 19_000] },
  } as const;
  const JASSO_SEIHO = {
    kokkoritsu: [33_300, 22_200, 11_100, 8_400],
    shiritsu: [42_500, 28_400, 14_200, 10_700],
  } as const;
  const ks = ['k1', 'k2', 'k3', 'k4'] as const;

  it('16 マスが JASSO の表と一致', () => {
    for (const setti of ['kokkoritsu', 'shiritsu'] as const) {
      for (const j of ['jitaku', 'jitakugai'] as const) {
        ks.forEach((k, i) => {
          expect(KYUFU_MONTHLY[setti][j][k]).toBe(JASSO[setti][j][i]);
          const m = kyufu({
            kubun: k,
            k4Type: k === 'k4' ? 'tashi' : undefined,
            school: 'daigaku',
            setti,
            jitaku: j === 'jitaku',
            seiho: false,
          });
          expect(m).toBe(JASSO[setti][j][i]);
        });
      }
    }
  });

  it('生活保護等の 8 マス（第IV区分 8,400／10,700 を含む）が JASSO の表と一致', () => {
    for (const setti of ['kokkoritsu', 'shiritsu'] as const) {
      ks.forEach((k, i) => {
        expect(KYUFU_MONTHLY_SEIHO[setti][k]).toBe(JASSO_SEIHO[setti][i]);
        expect(
          kyufu({ kubun: k, k4Type: 'tashi', school: 'senmon', setti, jitaku: true, seiho: true }),
        ).toBe(JASSO_SEIHO[setti][i]);
      });
    }
  });

  it('生活保護等のチェックは自宅外では効かない', () => {
    expect(kyufu({ kubun: 'k1', school: 'daigaku', setti: 'shiritsu', jitaku: false, seiho: true })).toBe(75_800);
  });

  it('多子世帯の 154,500 円以上・対象外は 0', () => {
    expect(kyufu({ kubun: 'tashiOnly', school: 'daigaku', setti: 'shiritsu', jitaku: true, seiho: false })).toBe(0);
    expect(kyufu({ kubun: 'none', school: 'daigaku', setti: 'shiritsu', jitaku: true, seiho: false })).toBe(0);
  });

  it('高専（4・5年）の第I区分は文科省の年額（国公立 21万・41万、私立 32万・52万）の月額', () => {
    const y = (jitaku: boolean, setti: 'kokkoritsu' | 'shiritsu') =>
      Math.round((kyufu({ kubun: 'k1', school: 'kosen', setti, jitaku, seiho: false }) * 12) / 10_000);
    expect(y(true, 'kokkoritsu')).toBe(21);
    expect(y(false, 'kokkoritsu')).toBe(41);
    expect(y(true, 'shiritsu')).toBe(32);
    expect(y(false, 'shiritsu')).toBe(52);
  });
});

describe('多子世帯の半期ごとの表', () => {
  // 2027 年度に 大4（長子）・大1（本人。2027-04 入学）・高1
  const children: Child[] = [
    { label: '長子', leaveYear: 2028 },
    { label: '本人', leaveYear: 2031 },
    { label: '第3子', leaveYear: 2034 },
  ];

  it('既定の扶養を外れる年：2027 年度に大4 → 2028（3 月卒業・4 月就職の年）', () => {
    expect(defaultLeaveYear(16, 2027)).toBe(2028);
    expect(defaultLeaveYear(13, 2027)).toBe(2031);
    expect(defaultLeaveYear(10, 2027)).toBe(2034);
  });

  it('12/31 の扶養：2025・2026・2027 年は 3 人、2028 年は 2 人', () => {
    expect(fuyoCountAt(children, 2025)).toBe(3);
    expect(fuyoCountAt(children, 2026)).toBe(3);
    expect(fuyoCountAt(children, 2027)).toBe(3);
    expect(fuyoCountAt(children, 2028)).toBe(2);
  });

  it('まだ生まれていない子は数えない', () => {
    expect(fuyoCountAt([{ birthYear: 2027, leaveYear: 2050 }], 2026)).toBe(0);
    expect(fuyoCountAt([{ birthYear: 2027, leaveYear: 2050 }], 2027)).toBe(1);
  });

  it('3 年の 10〜3 月（2028 年 12/31 の情報）から対象外。年度単位で 2 年から外す実装はここで落ちる', () => {
    const t = tashiTimeline(children, 2027, 4);
    expect(t).toHaveLength(8);
    expect(t.map((h) => h.infoYear)).toEqual([2025, 2026, 2026, 2027, 2027, 2028, 2028, 2029]);
    expect(t.map((h) => h.tashi)).toEqual([true, true, true, true, true, false, false, false]);
    const lost = firstLostHalf(t);
    expect(lost).not.toBeNull();
    expect(lost!.grade).toBe(3);
    expect(lost!.half).toBe('second');
    expect(lost!.infoYear).toBe(2028);
    expect(lost!.fuyoCount).toBe(2);
    expect(halfLabel(lost!)).toBe('2029年10月〜2030年3月');
  });

  it('4 年間の合計：多子世帯の第IV区分（私立・自宅外）→ 外れた半期から減免も給付も 0', () => {
    const r = hantei({
      total: 100_000,
      school: 'daigaku',
      setti: 'shiritsu',
      jitaku: false,
      seiho: false,
      rikoNo: false,
      asset: 'under5000man',
      enrollYear: 2027,
      tashi: children,
    });
    expect(r.first.kubun).toBe('k4');
    expect(r.genmen).toEqual({ jugyo: 700_000, nyugaku: 260_000 });
    expect(r.kyufuMonthly).toBe(19_000);
    // 対象の半期は 5 つ：授業料 35 万 × 5・給付 19,000 × 6 × 5
    expect(r.total.jugyo).toBe(350_000 * 5);
    expect(r.total.kyufu).toBe(19_000 * 6 * 5);
    expect(r.total.nyugaku).toBe(260_000);
    expect(r.halves[5].kubun).toBe('none');
    expect(r.halves[5].jugyo).toBe(0);
    expect(r.lost?.infoYear).toBe(2028);
  });

  it('第II区分なら多子世帯を外れても第II区分の割合で残る', () => {
    const r = hantei({
      total: 20_000,
      school: 'daigaku',
      setti: 'kokkoritsu',
      jitaku: true,
      seiho: false,
      rikoNo: false,
      asset: 'under5000man',
      enrollYear: 2027,
      tashi: children,
    });
    expect(r.halves[0].jugyo).toBe(Math.floor(535_800 / 2));
    expect(r.halves[5].jugyo).toBe(Math.floor(357_200 / 2));
    expect(r.halves[5].kyufuMonthly).toBe(19_500);
  });
});

describe('hantei（資産・多子の boolean）', () => {
  const base = {
    school: 'daigaku' as const,
    setti: 'shiritsu' as const,
    jitaku: true,
    seiho: false,
    rikoNo: false,
    enrollYear: 2027,
  };

  it('資産 5,000 万円以上は第I区分でも対象外、多子世帯なら 3 億円未満で減免だけ', () => {
    expect(hantei({ ...base, total: 0, asset: 'under3oku', tashi: false }).first.kubun).toBe('none');
    const r = hantei({ ...base, total: 0, asset: 'under3oku', tashi: true });
    expect(r.first.kubun).toBe('tashiOnly');
    expect(r.genmen.jugyo).toBe(700_000);
    expect(r.kyufuMonthly).toBe(0);
    expect(hantei({ ...base, total: 0, asset: 'over', tashi: true }).first.kubun).toBe('none');
  });

  it('boolean の多子世帯は全期間同じ。短大は 2 年（4 半期）', () => {
    const r = hantei({ ...base, school: 'tandai', total: 200_000, asset: 'under5000man', tashi: true });
    expect(r.halves).toHaveLength(4);
    expect(r.total.jugyo).toBe(620_000 * 2);
    expect(r.total.nyugaku).toBe(250_000);
    expect(r.lost).toBeNull();
  });

  it('国公立で理工農系にチェックしても第IV区分にならない（私立だけの制度）', () => {
    const r = hantei({ ...base, setti: 'kokkoritsu', rikoNo: true, total: 60_000, asset: 'under5000man', tashi: false });
    expect(r.first.kubun).toBe('none');
  });
});

describe('入学年度の既定', () => {
  it('1〜3 月は今年、4 月以降は翌年', () => {
    expect(defaultEnrollYear(new Date(2027, 0, 1))).toBe(2027);
    expect(defaultEnrollYear(new Date(2027, 3, 1))).toBe(2028);
  });
});

describe('公開の段階', () => {
  const entry = tools.find((t) => t.slug === 'shugaku-shien');

  it('registry に wip 以上で載っている', () => {
    expect(entry).toBeDefined();
    expect(entry!.category).toBe('お金・社会保険');
  });

  it('一次資料の照合前は public にしない', () => {
    if (!PRIMARY_SOURCE_CHECKED) expect(entry!.stage).not.toBe('public');
  });

  it("page.tsx に robots: robotsFor('shugaku-shien')", () => {
    const src = readFileSync(new URL('../app/shugaku-shien/page.tsx', import.meta.url), 'utf8');
    expect(src).toContain("robots: robotsFor('shugaku-shien')");
  });
});
