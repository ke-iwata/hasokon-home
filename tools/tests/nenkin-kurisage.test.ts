import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AGE65,
  HANDOFF_KEY,
  HANDOFF_PATH,
  ageLabel,
  ageMonthAt,
  amountsFor,
  averagePayoutRatio,
  breakEven,
  choiceError,
  kakyuLost,
  kuriagePermillePerMonth,
  kurisageMaxAge,
  minashiZougaku,
  monthLabel,
  parseYmd,
  ratePermille,
  rateLabel,
  reach65Date,
  reach65Month,
  readHandoff,
  selectBlock,
  selectableMonths,
  selectableYears,
  startCategory,
  startTable,
  writeHandoff,
  type PensionInput,
  type Ymd,
} from '@/lib/nenkin-kurisage';
import { pageLocationForAnalytics } from '@/lib/analytics';

/**
 * 仕様: docs/features/nenkin-kuriage-kurisage.md「テスト」
 * 例はすべて生年月日と計算基準日の組で固定する（テストが日付で落ちないように）
 */

const ymd = (s: string): Ymd => {
  const v = parseYmd(s);
  if (!v) throw new Error(s);
  return v;
};
const age = (y: number, m = 0) => y * 12 + m;
const same = (start: number) => ({ basic: start, kosei: start });

/** 額面・加給なし・在職停止なしの入力 */
function plain(birth: string, over: Partial<PensionInput> = {}): PensionInput {
  return { birth: ymd(birth), basicYearly: 800_000, koseiYearly: 1_000_000, ...over };
}

describe('テストで固定する例（仕様書の表）', () => {
  it('1966-08-15・70歳0か月：+42.0%、81歳11か月（2048年7月分）に超える', () => {
    const input = plain('1966-08-15');
    const ctx = { birth: input.birth, base: ymd('2026-04-01') };
    expect(selectBlock(age(70), ctx)).toBe('ok');
    expect(rateLabel(ratePermille(input.birth, age(70)))).toBe('+42.0%');
    const be = breakEven(input, same(age(70)));
    expect(be && ageLabel(be.ageMonth)).toBe('81歳11か月');
    expect(be && monthLabel(be.calendarMonth)).toBe('2048年7月');
    expect(be?.overtaker).toBe('choice');
    // 開始から143か月目
    expect(be && be.ageMonth - age(70)).toBe(143);
  });

  it('1966-08-15・75歳0か月：+84.0%、86歳11か月', () => {
    const input = plain('1966-08-15');
    expect(rateLabel(ratePermille(input.birth, age(75)))).toBe('+84.0%');
    expect(ageLabel(breakEven(input, same(age(75)))!.ageMonth)).toBe('86歳11か月');
  });

  it('1966-08-15・60歳0か月：−24.0%、80歳11か月（190か月目で同額、191か月目に65歳受給が超える）', () => {
    const input = plain('1966-08-15');
    expect(rateLabel(ratePermille(input.birth, age(60)))).toBe('−24.0%');
    const be = breakEven(input, same(age(60)))!;
    expect(ageLabel(be.ageMonth)).toBe('80歳11か月');
    expect(be.overtaker).toBe('base');
    expect(be.ageMonth - AGE65).toBe(191);
  });

  it('1962-04-01（昭和37年4月1日・0.5%の最後）・60歳0か月：−30.0%、76歳9か月', () => {
    const input = plain('1962-04-01');
    expect(selectBlock(age(60), { birth: input.birth, base: ymd('2021-12-01') })).toBe('ok');
    expect(rateLabel(ratePermille(input.birth, age(60)))).toBe('−30.0%');
    const be = breakEven(input, same(age(60)))!;
    expect(ageLabel(be.ageMonth)).toBe('76歳9か月');
    expect(be.ageMonth - AGE65).toBe(141);
  });

  it('1962-04-02（境目の翌日）・60歳0か月：−24.0%、80歳11か月', () => {
    const input = plain('1962-04-02');
    expect(rateLabel(ratePermille(input.birth, age(60)))).toBe('−24.0%');
    expect(ageLabel(breakEven(input, same(age(60)))!.ageMonth)).toBe('80歳11か月');
  });

  it('1966-08-15・65歳6か月：選べない（66歳になる前は繰下げできない）', () => {
    const ctx = { birth: ymd('1966-08-15'), base: ymd('2026-04-01') };
    expect(selectBlock(age(65, 6), ctx)).toBe('gap-65');
  });

  it('1952-04-01・75歳を選ぶ：選べない（上限70歳・最大42%）', () => {
    const birth = ymd('1952-04-01');
    const ctx = { birth, base: ymd('2017-01-01') };
    expect(selectBlock(age(75), ctx)).toBe('over-max');
    expect(kurisageMaxAge(birth)).toBe(age(70));
    expect(rateLabel(ratePermille(birth, age(70)))).toBe('+42.0%');
  });

  it('1966-08-15・計算基準日 2026-12-03・60歳0か月：表には出すが「いまからは選べません」', () => {
    const input = plain('1966-08-15');
    const ctx = { birth: input.birth, base: ymd('2026-12-03') };
    expect(ageLabel(ageMonthAt(input.birth, ctx.base))).toBe('60歳4か月');
    const row = startTable(input, ctx).find((r) => r.age === 60)!;
    expect(row.block).toBe('past');
    expect(rateLabel(row.amounts.totalRatePermille)).toBe('−24.0%');
    expect(ageLabel(row.breakEven!.ageMonth)).toBe('80歳11か月');
  });

  it('1961-04-01：65歳に達する日は 2026-03-31、達した月は 2026-03（1日生まれの境目）', () => {
    const birth = ymd('1961-04-01');
    expect(reach65Date(birth)).toBe('2026-03-31');
    expect(monthLabel(reach65Month(birth))).toBe('2026年3月');
    // 2日生まれは誕生月のまま
    expect(monthLabel(reach65Month(ymd('1961-04-02')))).toBe('2026年4月');
  });
});

describe('率の境目', () => {
  it('昭和37年4月1日／4月2日生まれで 0.5% と 0.4% が切り替わる', () => {
    expect(kuriagePermillePerMonth(ymd('1962-04-01'))).toBe(5);
    expect(kuriagePermillePerMonth(ymd('1962-04-02'))).toBe(4);
  });
  it('昭和27年4月1日／4月2日生まれで上限が70歳と75歳に切り替わる', () => {
    expect(kurisageMaxAge(ymd('1952-04-01'))).toBe(age(70));
    expect(kurisageMaxAge(ymd('1952-04-02'))).toBe(age(75));
  });
  it('1日生まれは65歳に達した月が前月になり、年齢月もそれに合わせて数える', () => {
    const birth = ymd('1966-08-01');
    expect(monthLabel(reach65Month(birth))).toBe('2031年7月');
    expect(ageLabel(ageMonthAt(birth, ymd('2026-07-31')))).toBe('60歳0か月');
  });
});

describe('上限と66歳前', () => {
  const birth = ymd('1966-08-15');
  const ctx = { birth, base: ymd('2026-04-01') };
  it('75歳0か月を超える月を選べない', () => {
    expect(selectBlock(age(75), ctx)).toBe('ok');
    expect(selectBlock(age(75, 1), ctx)).toBe('over-max');
    expect(selectableYears(birth).at(-1)).toBe(75);
    expect(selectableMonths(birth, 75)).toEqual([0]);
  });
  it('70歳上限の人に 70歳1か月以降を出さない（表にも72・75の行が無い）', () => {
    const old = ymd('1952-04-01');
    expect(selectableYears(old).at(-1)).toBe(70);
    expect(selectableMonths(old, 70)).toEqual([0]);
    const ages = startTable(plain('1952-04-01'), { birth: old, base: ymd('2017-01-01') }).map((r) => r.age);
    expect(ages).not.toContain(72);
    expect(ages.at(-1)).toBe(70);
  });
  it('75歳を過ぎて請求しても率は増えない（+84%のまま）', () => {
    expect(ratePermille(birth, age(76))).toBe(840);
    expect(ratePermille(birth, age(80))).toBe(840);
  });
  it('65歳1か月〜11か月は選べない。66歳0か月は +8.4%', () => {
    for (let m = 1; m < 12; m++) expect(selectBlock(age(65, m), ctx)).toBe('gap-65');
    expect(selectableMonths(birth, 65)).toEqual([0]);
    expect(selectBlock(age(66), ctx)).toBe('ok');
    expect(rateLabel(ratePermille(birth, age(66)))).toBe('+8.4%');
  });
  it('60歳より前は選べない', () => {
    expect(selectBlock(age(59, 11), ctx)).toBe('before-60');
  });
});

describe('損益分岐の定義（「超える最初の月」）', () => {
  it('割り切れる場合（0.4%×60か月＝190か月で同額）はその翌月', () => {
    const input = plain('1970-06-10');
    expect(breakEven(input, same(age(60)))!.ageMonth).toBe(AGE65 + 191);
  });
  it('割り切れない場合（1000÷7＝142.857…）は切り上げて143か月目。繰下げの月数によらず一定', () => {
    const input = plain('1970-06-10');
    for (const n of [12, 24, 60, 84, 120]) {
      expect(breakEven(input, same(AGE65 + n))!.ageMonth - (AGE65 + n)).toBe(143);
    }
  });
  it('65歳0か月どうしは差が出ないので損益分岐は無い', () => {
    expect(breakEven(plain('1970-06-10'), same(AGE65))).toBeNull();
  });
  it('基礎だけ繰下げ・厚生は65歳：基礎の分だけで143か月目に超える', () => {
    const input = plain('1966-08-15');
    const be = breakEven(input, { basic: age(70), kosei: AGE65 })!;
    expect(be.ageMonth).toBe(age(70) + 143);
  });
});

describe('繰上げは基礎と厚生を同時に', () => {
  it('どちらか一方だけの繰上げはエラー。繰下げは別々でよい', () => {
    expect(choiceError({ basic: age(62), kosei: AGE65 })).not.toBeNull();
    expect(choiceError({ basic: AGE65, kosei: age(62) })).not.toBeNull();
    expect(choiceError({ basic: age(62), kosei: age(62) })).toBeNull();
    expect(choiceError({ basic: age(70), kosei: AGE65 })).toBeNull();
  });
});

describe('在職停止（止まっている分は増えない）', () => {
  const birth = '1966-08-15';
  it('基礎年金の額は変わらない（停止は老齢厚生年金だけ）', () => {
    const a = plain(birth);
    const b = plain(birth, { stoppedMonthly: 30_000 });
    // 基礎だけ繰り下げ、厚生は65歳：基礎の損益分岐は停止の有無で変わらない
    expect(breakEven(b, { basic: age(70), kosei: AGE65 })!.ageMonth).toBe(
      breakEven(a, { basic: age(70), kosei: AGE65 })!.ageMonth,
    );
    expect(amountsFor(b, same(age(70))).basicYearly).toBe(amountsFor(a, same(age(70))).basicYearly);
  });

  it('平均支給率で増額する：月3万円止まる（厚生 年120万円＝月10万円）なら支給率0.7', () => {
    const input: PensionInput = { birth: ymd(birth), basicYearly: 0, koseiYearly: 1_200_000, stoppedMonthly: 30_000 };
    expect(averagePayoutRatio(input, age(70))).toBeCloseTo(0.7, 10);
    // 70歳で退職すると、待機期間（65〜69歳）の全部が停止の月
    expect(averagePayoutRatio({ ...input, retireAge: 70 }, age(70))).toBeCloseTo(0.7, 10);
    // 67歳で退職すると、待機60か月のうち24か月だけ止まっていた → 1 − 0.3 × 24/60 = 0.88
    expect(averagePayoutRatio({ ...input, retireAge: 67 }, age(70))).toBeCloseTo(0.88, 10);
  });

  it('全部止まっている人は、繰り下げても繰下げ加算額が0（損益分岐が来ない）', () => {
    const input: PensionInput = {
      birth: ymd(birth),
      basicYearly: 0,
      koseiYearly: 1_200_000,
      stoppedMonthly: 100_000,
    };
    expect(averagePayoutRatio(input, age(70))).toBe(0);
    expect(breakEven(input, same(age(70)))).toBeNull();
  });

  it('受け取り開始後も働き続ければ本来の額の部分は止まり続け、退職月の翌月から止まらない', () => {
    const base: PensionInput = { birth: ymd(birth), basicYearly: 0, koseiYearly: 1_200_000, stoppedMonthly: 30_000 };
    const c = same(age(70));
    // 働き続ける：本来の部分 70,000 ＋ 加算（120万×0.7×42%÷12＝29,400）
    const keep = breakEven(base, c);
    // 72歳で退職：72歳0か月の分までは止まり、翌月から本来の額が全部出る
    const retire = breakEven({ ...base, retireAge: 72 }, c);
    expect(keep).not.toBeNull();
    expect(retire).not.toBeNull();
    // 働き続ける場合、停止は65歳受給にも同じだけかかるので、損益分岐は「加算額で取り返す」形
    // 取り返す額 = 60か月 × 70,000 = 4,200,000、毎月 29,400 → 142.857… → 143か月目
    expect(keep!.ageMonth - age(70)).toBe(143);
    // 退職後は両方とも本来の額が出る。差は加算額 29,400 のまま → 同じく143か月目
    expect(retire!.ageMonth - age(70)).toBe(143);
  });

  it('停止で老齢厚生年金が全部止まる月は加給年金も止まる', () => {
    const input: PensionInput = {
      birth: ymd(birth),
      basicYearly: 800_000,
      koseiYearly: 600_000,
      kakyuYearly: 400_000,
      stoppedMonthly: 50_000,
    };
    // 65歳受給（全部停止・加給も停止）と繰上げなしの比較で、加給の有無が結果に効かない
    const a = breakEven(input, { basic: age(70), kosei: AGE65 });
    const b = breakEven({ ...input, kakyuYearly: 0 }, { basic: age(70), kosei: AGE65 });
    expect(a!.ageMonth).toBe(b!.ageMonth);
  });
});

describe('加給年金', () => {
  const birth = '1966-08-15';
  it('厚生を繰り下げると待機中は受け取れず、損益分岐が遅れる', () => {
    const input = plain(birth, { kakyuYearly: 415_900 });
    const without = breakEven(input, same(age(70)), { kakyu: false })!;
    const withK = breakEven(input, same(age(70)))!;
    expect(withK.ageMonth).toBeGreaterThan(without.ageMonth);
    expect(kakyuLost(input, same(age(70)))).toEqual({ months: 60, amount: 415_900 * 5 });
  });
  it('配偶者が65歳になる月で打ち切る', () => {
    // 配偶者 1969-08-20 生まれ → 65歳に達するのは 2034-08（本人の 68歳0か月）
    const input = plain(birth, { kakyuYearly: 415_900, spouseBirth: ymd('1969-08-20') });
    expect(kakyuLost(input, same(age(70)))).toEqual({ months: 36, amount: Math.round((415_900 * 36) / 12) });
    // 配偶者が65歳になってから厚生を受け取り始めるなら、待機で失う加給は打ち切りまでの分だけ。
    // 受け取り始めた後はどちらも加給が無いので、差は待機中の分だけ
  });
  it('厚生だけ65歳受給なら加給年金は減らない（損益分岐は加給の有無で変わらない）', () => {
    const input = plain(birth, { kakyuYearly: 415_900 });
    const c = { basic: age(70), kosei: AGE65 };
    expect(kakyuLost(input, c)).toEqual({ months: 0, amount: 0 });
    expect(breakEven(input, c)!.ageMonth).toBe(breakEven(input, c, { kakyu: false })!.ageMonth);
  });
});

describe('特例的な繰下げみなし増額', () => {
  it('72歳で請求 → 67歳での申出とみなして +16.8%・5年分を一括', () => {
    const input = plain('1966-08-15');
    const r = minashiZougaku(input, age(72));
    expect(r.eligible).toBe(true);
    expect(r.deemedAgeMonth).toBe(age(67));
    expect(rateLabel(r.ratePermille!)).toBe('+16.8%');
    const yearly = Math.round(1_800_000 * 1.168);
    expect(r.yearlyAfter).toBe(yearly);
    expect(r.lumpSum).toBe(yearly * 5);
  });
  it('80歳0か月で請求 → 対象外。79歳11か月は対象', () => {
    const input = plain('1966-08-15');
    expect(minashiZougaku(input, age(80)).eligible).toBe(false);
    expect(minashiZougaku(input, age(79, 11)).eligible).toBe(true);
  });
  it('昭和27年4月1日以前生まれは対象外', () => {
    expect(minashiZougaku(plain('1952-04-01'), age(72)).eligible).toBe(false);
  });
});

describe('計算基準日', () => {
  const input = plain('1966-08-15');
  it('過ぎた開始年齢に「いまからは選べません」の印。65歳はさかのぼって請求できるので選べる', () => {
    const ctx = { birth: input.birth, base: ymd('2033-01-10') }; // 66歳5か月
    expect(selectBlock(age(64), ctx)).toBe('past');
    expect(selectBlock(AGE65, ctx)).toBe('ok');
    expect(selectBlock(age(66), ctx)).toBe('past');
    expect(selectBlock(age(67), ctx)).toBe('ok');
  });
  it('「すでに受け取り始めている」で繰下げの行がすべて選べない', () => {
    const ctx = { birth: input.birth, base: ymd('2026-04-01'), alreadyReceiving: true };
    const rows = startTable(input, ctx);
    for (const r of rows.filter((x) => x.age > 65)) expect(r.block).toBe('already-receiving');
    expect(rows.find((x) => x.age === 65)!.block).toBe('ok');
  });
});

describe('表と額', () => {
  it('表は 60〜75 の11行。65歳の行には損益分岐が無い', () => {
    const rows = startTable(plain('1966-08-15'), { birth: ymd('1966-08-15'), base: ymd('2026-04-01') });
    expect(rows.map((r) => r.age)).toEqual([60, 62, 63, 64, 65, 66, 67, 68, 70, 72, 75]);
    expect(rows.find((r) => r.age === 65)!.breakEven).toBeNull();
  });
  it('年額・月額は率を掛けて円に丸める', () => {
    const a = amountsFor(plain('1966-08-15'), same(age(70)));
    expect(a.basicYearly).toBe(1_136_000);
    expect(a.koseiYearly).toBe(1_420_000);
    expect(a.totalMonthly).toBe(Math.round(2_556_000 / 12));
  });
});

describe('受け渡し（在職老齢年金 計算機から）', () => {
  function memoryStorage() {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      map: m,
    };
  }
  it('sessionStorage を読んだら消える', () => {
    const s = memoryStorage();
    writeHandoff(s, { stoppedMonthly: 25_000, koseiYearly: 1_200_000 });
    expect(s.map.has(HANDOFF_KEY)).toBe(true);
    expect(readHandoff(s)).toEqual({ stoppedMonthly: 25_000, koseiYearly: 1_200_000, basicYearly: undefined });
    expect(s.map.has(HANDOFF_KEY)).toBe(false);
    expect(readHandoff(s)).toBeNull();
  });
  it('壊れた値は捨てる', () => {
    const s = memoryStorage();
    s.setItem(HANDOFF_KEY, '{bad');
    expect(readHandoff(s)).toBeNull();
    expect(s.map.has(HANDOFF_KEY)).toBe(false);
    s.setItem(HANDOFF_KEY, JSON.stringify({ stoppedMonthly: -1 }));
    expect(readHandoff(s)).toBeNull();
  });
  it('URL にクエリが付かない（page_location に金額が渡らない）', () => {
    expect(HANDOFF_PATH).not.toContain('?');
    const href = `https://hasokon.com/tools${HANDOFF_PATH}`;
    expect(pageLocationForAnalytics(href)).toBe(href);
    const src = readFileSync(fileURLToPath(new URL('../app/zaishoku-rorei-nenkin/Calculator.tsx', import.meta.url)), 'utf8');
    expect(src).toContain('writeHandoff(');
    expect(src).not.toMatch(/nenkin-kurisage\/\?/);
  });
});

describe('計測は区分だけ', () => {
  it('startCategory は繰上げ／65歳／繰下げの3つ', () => {
    expect(startCategory(same(age(60)))).toBe('kuriage');
    expect(startCategory(same(AGE65))).toBe('age65');
    expect(startCategory({ basic: age(70), kosei: AGE65 })).toBe('kurisage');
  });
  it('trackToolUse に金額・生年月日を渡していない', () => {
    const src = readFileSync(fileURLToPath(new URL('../app/nenkin-kurisage/Calculator.tsx', import.meta.url)), 'utf8');
    const calls = [...src.matchAll(/trackToolUse\(([^)]*)\)/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c).not.toMatch(/birth|Yearly|Monthly|stopped|\$\{/);
  });
});

describe('文言（結論を出さない）', () => {
  /**
   * 検査の対象：ページの本文（JSX のテキスト）と FAQ の回答・画面の Calculator。
   * 除外：metadata の title・description（「得？」は問いかけで、結論の誘導ではない）
   */
  const FORBIDDEN = ['すべき', 'おすすめ', 'お得です', '繰り下げましょう', '繰り上げましょう'];
  const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
  function bodyOf(src: string): string {
    // title / description の宣言を外す
    return src.replace(/const title =[\s\S]*?;\n/, '').replace(/const description =[\s\S]*?;\n/, '');
  }
  it('本文と FAQ の回答に「すべき」「おすすめ」「お得です」を書かない', () => {
    const page = bodyOf(read('../app/nenkin-kurisage/page.tsx'));
    const calc = read('../app/nenkin-kurisage/Calculator.tsx');
    for (const w of FORBIDDEN) {
      expect(page, w).not.toContain(w);
      expect(calc, w).not.toContain(w);
    }
  });
  it('title の「得？」は対象外（問いかけ）だが、本文の検査からは外れていることを確かめる', () => {
    const src = read('../app/nenkin-kurisage/page.tsx');
    expect(src).toMatch(/const title =[^;]*得？/);
    expect(bodyOf(src)).not.toMatch(/得？/);
  });
});

describe('グラフの大きさ（#582 レビュー：375px 幅で目盛りが読めること）', () => {
  it('viewBox の幅は表示幅そのもの（文字を実寸で描く）。測れないときは 640', async () => {
    const { chartWidth, xTickStep } = await import('@/lib/nenkin-kurisage');
    // 375px 幅の端末のカード内（約230px）でも縮めない＝目盛り 12px が実寸のまま（11px 以上）
    expect(chartWidth(230)).toBe(230);
    expect((12 * 230) / chartWidth(230)).toBeGreaterThanOrEqual(11);
    expect(chartWidth(343)).toBe(343);
    expect(chartWidth(0)).toBe(640);
    expect(chartWidth(1200)).toBe(720);
    expect(xTickStep(300)).toBe(10);
    expect(xTickStep(640)).toBe(5);
  });
});
