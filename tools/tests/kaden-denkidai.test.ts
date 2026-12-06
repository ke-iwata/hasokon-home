import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CUSTOM_ID,
  DEFAULT_UNIT_PRICE,
  MAX_ROWS,
  PRESETS,
  STANDBY_ID,
  STANDBY_KWH_PER_YEAR,
  applyShien,
  calcRow,
  calcTotals,
  decodeRows,
  defaultRows,
  encodeRows,
  findPreset,
  formatSmallYen,
  heaterExampleWatt,
  levelsOf,
  presetWatt,
  rowFromPreset,
  sourceText,
  type ApplianceRow,
  type RowSpec,
  type WattPreset,
} from '@/lib/kaden-denkidai';
import { DEFAULT_UNIT_PRICE as AIRCON_UNIT_PRICE } from '@/lib/aircon-denkidai';
import { billingMonthFor, formatYearMonth, shienEndedNotice, shienPhase } from '@/lib/denki-gas-shien';
import { tools } from '@/lib/registry';

// 仕様: docs/features/kaden-denkidai-keisan.md の「確認のチェックリスト」

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const watt = (w: number, minutes: number, uses: number, days: number, count = 1): ApplianceRow => ({
  mode: 'watt',
  watt: w,
  timeUnit: 'use',
  time: minutes,
  usesPerDay: uses,
  daysPerMonth: days,
  count,
});

describe('1行の計算', () => {
  it('1,200W のドライヤーを 1 日 10 分・30 日、31円/kWh で月 186 円', () => {
    const c = calcRow(watt(1200, 10, 1, 30), 31);
    expect(Math.round(c.perMonth)).toBe(186);
    expect(c.perUnit).toBeCloseTo(6.2, 10); // 1回 1.2kW × 1/6h × 31円
    expect(c.kwhMonth).toBeCloseTo(6, 10);
    expect(Math.round(c.perYear)).toBe(2232);
  });

  it('冷蔵庫 300kWh/年で年 9,300 円・月 775 円', () => {
    const c = calcRow({ mode: 'kwhYear', kwhPerYear: 300, count: 1 }, 31);
    expect(Math.round(c.perYear)).toBe(9300);
    expect(Math.round(c.perMonth)).toBe(775);
    expect(c.kwhMonth).toBe(25);
    expect(c.perUnit).toBeNull();
  });

  it('1日◯時間の行は 1時間の額を出す', () => {
    const c = calcRow({ mode: 'watt', watt: 300, timeUnit: 'hour', time: 5, usesPerDay: 1, daysPerMonth: 30, count: 1 }, 31);
    expect(c.perUnit).toBeCloseTo(9.3, 10);
    expect(c.perDay).toBeCloseTo(46.5, 10);
    expect(Math.round(c.perMonth)).toBe(1395);
  });

  it('台数を掛ける', () => {
    expect(calcRow(watt(1200, 10, 1, 30, 2), 31).perMonth).toBeCloseTo(372, 10);
    expect(calcRow({ mode: 'kwhYear', kwhPerYear: 300, count: 2 }, 31).perYear).toBeCloseTo(18600, 10);
  });

  it('負・空（NaN）は 0 として扱う', () => {
    const c = calcRow(watt(-100, Number.NaN, 1, 30), -5);
    expect(c.perMonth).toBe(0);
    expect(c.perYear).toBe(0);
  });
});

describe('合計と内訳', () => {
  const rows = [calcRow(watt(1200, 10, 1, 30), 31), calcRow({ mode: 'kwhYear', kwhPerYear: 300, count: 1 }, 31)];

  it('月の合計・年の合計', () => {
    const t = calcTotals(rows);
    expect(t.perMonth).toBe(961);
    expect(t.perYear).toBe(11532);
    expect(t.kwhMonth).toBeCloseTo(31, 10);
  });

  it('内訳は割合の大きい順で、割合の合計は 1', () => {
    const t = calcTotals(rows);
    expect(t.breakdown.map((b) => b.index)).toEqual([1, 0]);
    expect(t.breakdown.reduce((s, b) => s + b.share, 0)).toBeCloseTo(1, 10);
  });

  it('0 円の行は内訳に出さない', () => {
    const t = calcTotals([...rows, calcRow(watt(0, 10, 1, 30), 31)]);
    expect(t.breakdown).toHaveLength(2);
  });

  it('合計は丸める前の値を足してから四捨五入（行ごとの丸めの合計とずれることがある）', () => {
    // 0.4円 × 3 行：行ごとに丸めると 0 円、合計は 1 円
    const r = calcRow({ mode: 'watt', watt: 400, timeUnit: 'hour', time: 1, usesPerDay: 1, daysPerMonth: 1, count: 1 }, 1);
    const t = calcTotals([r, r, r]);
    expect(t.perMonth).toBe(1);
    expect(t.rowsRoundedSum).toBe(0);
  });
});

describe('補助（電気・ガス料金支援）', () => {
  // 月 100kWh になる行（1,000W × 1時間 × 100日 は日数の上限を超えるので、kWh/年 1,200）
  const month100 = [calcRow({ mode: 'kwhYear', kwhPerYear: 1200, count: 1 }, 31)];

  it('2027-01 使用分を選ぶと、月 100kWh から 450 円引かれ、請求は 2027 年 2 月', () => {
    const s = applyShien(month100, '2027-01');
    expect(s.before).toBe(3100);
    expect(s.discount).toBe(450);
    expect(s.after).toBe(2650);
    expect(formatYearMonth(billingMonthFor('2027-01'))).toBe('2027年2月');
  });

  it('2026-12 使用分は 1.0円/kWh', () => {
    expect(applyShien(month100, '2026-12').discount).toBe(100);
  });

  it('支援の月でなければ値引きなし（値引き前と後が同じ）', () => {
    const s = applyShien(month100, '2027-03');
    expect(s.discount).toBe(0);
    expect(s.after).toBe(s.before);
  });

  it('段階：期間中・終了（2027-03-15）・畳む（2027-05-01）', () => {
    expect(shienPhase('2027-01-20')).toBe('active');
    expect(shienPhase('2027-03-15')).toBe('ended');
    expect(shienPhase('2027-05-01')).toBe('archived');
  });

  it('終了の1行はエアコンの電気代と同じ文（共有の関数）', () => {
    expect(shienEndedNotice()).toBe(
      '政府の電気・ガス料金支援は2027年2月使用分で終了しました。最後の使用月の値引きは、検針日によって2027年3月〜2027年4月の請求書まで載ることがあります。',
    );
    expect(read('../app/aircon-denkidai/ShienSection.tsx')).toContain('shienEndedNotice()');
    expect(read('../app/kaden-denkidai/Calculator.tsx')).toContain('shienEndedNotice()');
  });

  it('画面：使用月の選択は active のときだけ、値引き後の額は支援の月だけ', () => {
    const src = read('../app/kaden-denkidai/Calculator.tsx');
    expect(src).toContain("phase === 'active' && (");
    expect(src).toContain("phase === 'active' ? discountFor(usageMonth) : null");
    expect(src).toContain("phase === 'ended' && (");
  });
});

describe('プリセット', () => {
  it('id が重ならない', () => {
    const ids = PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(CUSTOM_ID);
  });

  it('公的機関・業界団体のプリセットは出典の URL と確認日の両方がある', () => {
    const official = PRESETS.filter((p) => p.source.kind === 'official');
    expect(official.length).toBeGreaterThan(0);
    for (const p of official) {
      if (p.source.kind !== 'official') continue;
      expect(p.source.url, p.id).toMatch(/^https:\/\/[^/]*\.go\.jp\//);
      expect(p.source.checkedOn, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.source.label, p.id).not.toBe('');
    }
  });

  it('一般的な定格の範囲のプリセットは確認日があり、画面向けの文字列にメーカー名・型番が無い', () => {
    const MAKERS = /パナソニック|Panasonic|シャープ|SHARP|日立|HITACHI|東芝|TOSHIBA|三菱|MITSUBISHI|ダイキン|DAIKIN|ソニー|SONY|アイリスオーヤマ|山善|コイズミ|デロンギ|ダイソン|dyson|象印|タイガー|ティファール|任天堂|Nintendo|PlayStation|アップル|Apple|iPhone|バッファロー|BUFFALO|NEC/i;
    const MODEL = /[A-Z]{2,}-?\d{2,}/; // 型番らしい英大文字＋数字
    for (const p of PRESETS) {
      expect(p.source.checkedOn, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const s of [p.label, sourceText(p)]) {
        expect(s, p.id).not.toMatch(MAKERS);
        if (p.source.kind === 'typical') expect(s, p.id).not.toMatch(MODEL);
      }
    }
  });

  it('W の行は W と時間が正、kWh/年の行は kWh が正', () => {
    for (const p of PRESETS) {
      if (p.mode === 'kwhYear') expect(p.kwhPerYear, p.id).toBeGreaterThan(0);
      else {
        expect(presetWatt(p), p.id).toBeGreaterThan(0);
        expect(p.time, p.id).toBeGreaterThan(0);
        expect(p.daysPerMonth, p.id).toBeLessThanOrEqual(31);
      }
    }
  });

  it('強弱は 強 ≥ 中 ≥ 弱', () => {
    for (const p of PRESETS) {
      if (p.mode !== 'watt' || !p.levels) continue;
      const ws = levelsOf(p).map((l) => p.levels![l]!);
      expect(ws, p.id).toEqual([...ws].sort((a, b) => b - a));
    }
  });

  it('こたつ・電気毛布・ヒーター類は強弱を持つ', () => {
    for (const id of ['kotatsu', 'denki-mofu', 'ceramic-heater', 'oil-heater', 'denki-stove']) {
      expect(levelsOf(findPreset(id)!).length, id).toBeGreaterThanOrEqual(2);
    }
  });

  it('待機電力は資源エネルギー庁の調査値の行', () => {
    const s = findPreset(STANDBY_ID)!;
    expect(s.mode).toBe('kwhYear');
    expect(s.mode === 'kwhYear' && s.kwhPerYear).toBe(STANDBY_KWH_PER_YEAR);
    expect(s.source.kind).toBe('official');
  });

  it('単価の既定はエアコンの電気代と同じ 31円/kWh', () => {
    expect(DEFAULT_UNIT_PRICE).toBe(AIRCON_UNIT_PRICE);
    expect(DEFAULT_UNIT_PRICE).toBe(31);
  });
});

describe('暖房費比較と W をそろえる', () => {
  it('こたつ・電気ストーブの W は kaden-denkidai.ts の値', () => {
    expect(heaterExampleWatt('kotatsu')).toBe(presetWatt(findPreset('kotatsu') as WattPreset, 'high'));
    expect(heaterExampleWatt('electric')).toBe(presetWatt(findPreset('denki-stove') as WattPreset, 'high'));
  });

  it('暖房費比較の入力例はここから引いている（数字を直書きしない）', () => {
    const src = read('../app/danbohi-hikaku/Calculator.tsx');
    expect(src).toContain("heaterExampleWatt('kotatsu')");
    expect(src).toContain("heaterExampleWatt('electric')");
    expect(src).not.toMatch(/case 'kotatsu':\s*return \{ \.\.\.base, watt: '\d+'/);
    expect(src).not.toMatch(/case 'electric':\s*return \{ \.\.\.base, watt: '\d+'/);
  });
});

describe('URL 共有', () => {
  it('encode → decode で戻る', () => {
    const rows: RowSpec[] = [
      ...defaultRows(),
      { presetId: CUSTOM_ID, row: { mode: 'watt', watt: 45.5, timeUnit: 'hour', time: 2.5, usesPerDay: 1, daysPerMonth: 20, count: 3 } },
      rowFromPreset(findPreset('tv')!),
    ];
    expect(decodeRows(encodeRows(rows))).toEqual(rows);
  });

  it('こたつの強弱を保つ', () => {
    const r = rowFromPreset(findPreset('kotatsu')!, 'low');
    const [back] = decodeRows(encodeRows([r]));
    expect(back.level).toBe('low');
    expect(back.row.mode === 'watt' && back.row.watt).toBe(100);
  });

  it('読めない行は捨て、知らない id は手入力の行として受ける', () => {
    const out = decodeRows('garbage,unknown-id:500:h2:30:1,dryer:1200:z9:30:1');
    expect(out).toHaveLength(1);
    expect(out[0].presetId).toBe(CUSTOM_ID);
  });

  it(`行は ${MAX_ROWS} 行まで`, () => {
    const many = Array.from({ length: MAX_ROWS + 5 }, () => rowFromPreset(findPreset('dryer')!));
    expect(decodeRows(encodeRows(many))).toHaveLength(MAX_ROWS);
  });

  it('既定の行はドライヤー・冷蔵庫・こたつ', () => {
    expect(defaultRows().map((r) => r.presetId)).toEqual(['dryer', 'fridge', 'kotatsu']);
  });
});

describe('表示', () => {
  it('10円未満は小数第1位まで', () => {
    expect(formatSmallYen(0.31)).toBe('0.3');
    expect(formatSmallYen(6.2)).toBe('6.2');
    expect(formatSmallYen(186.4)).toBe('186');
  });
});

describe('registry とページ', () => {
  const page = read('../app/kaden-denkidai/page.tsx');
  const calc = read('../app/kaden-denkidai/Calculator.tsx');

  it('registry に wip で載っている', () => {
    const t = tools.find((x) => x.slug === 'kaden-denkidai');
    expect(t?.stage).toBe('wip');
    expect(t?.category).toBe('生活・健康');
    expect(t?.related).toContain('aircon-denkidai');
  });

  it('robots: robotsFor を書いている', () => {
    expect(page).toContain("robots: robotsFor('kaden-denkidai')");
  });

  it('FAQ は 4 問', () => {
    expect((page.match(/\bq:\s/g) ?? []).length).toBe(4);
  });

  it('useSearchParams を使わず、マウント後に window.location.search を読む', () => {
    expect(calc).not.toContain('useSearchParams');
    expect(calc).toContain('window.location.search');
  });

  it('localStorage は try/catch で囲む', () => {
    for (const m of calc.matchAll(/localStorage\.(get|set)Item/g)) {
      const before = calc.slice(Math.max(0, m.index! - 120), m.index);
      expect(before).toContain('try {');
    }
  });

  it('グラフのライブラリを足さない', () => {
    expect(calc).not.toMatch(/from ['"](recharts|chart\.js|d3)/);
  });

  it('エアコンの電気代から相互リンクがある', () => {
    expect(read('../app/aircon-denkidai/page.tsx')).toContain('slug="kaden-denkidai"');
    expect(page).toContain('slug="aircon-denkidai"');
  });
});
