import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  arrangementOf,
  calcKoninHiyo,
  swapChildren,
  tableNumberFor,
  toolUseAction,
  type KoninChild,
  type KoninHiyoAmount,
  type KoninHiyoInput,
} from '@/lib/konin-hiyo';
import { calcYoikuhi, type ChildAgeBand, type IncomeKind } from '@/lib/yoikuhi';
import { robotsFor, tools } from '@/lib/registry';

/**
 * 婚姻費用 計算機のテスト。
 *
 * 仕様: docs/features/konin-hiyo-keisan.md
 *
 * 一次情報：裁判所「平成30年度司法研究（養育費，婚姻費用の算定に関する実証的研究）の報告について」
 * https://www.courts.go.jp/toukei_siryou/siryo/H30shihou_houkoku/index.html
 * の婚姻費用の算定表（表10〜表14 を使う）。
 */

const man = (v: number) => v * 10_000;

function amount(input: KoninHiyoInput): KoninHiyoAmount {
  const r = calcKoninHiyo(input);
  if (r.outOfRange) throw new Error(`範囲外になった: ${r.reasons.join(',')}`);
  return r;
}

function kids(...spec: [ChildAgeBand, 'obligee' | 'obligor'][]): KoninChild[] {
  return spec.map(([band, livesWith]) => ({ band, livesWith }));
}

function rangeLabel(
  obligorMan: number,
  obligeeMan: number,
  children: ChildAgeBand[],
  obligorKind: IncomeKind = 'salary',
): string {
  const r = amount({
    obligorIncome: man(obligorMan),
    obligorKind,
    obligeeIncome: man(obligeeMan),
    obligeeKind: 'salary',
    children: children.map((band) => ({ band, livesWith: 'obligee' as const })),
  });
  return r.range?.label ?? '0円';
}

/**
 * 算定表の升目との突き合わせ（受け入れ条件 1）。
 *
 * 期待値は裁判所の PDF（いずれも1ページ）を 300dpi で画像にして升目を読んだもの
 * （2026-12-16）。縦軸＝義務者、横軸＝権利者（給与）。自営の行は表の左端の
 * 「自営」の列の値（給与 500 万の行 ＝ 自営 373 万、など）。
 * 升の境目から 3,000 円以内の升は、表の行が年収の幅を代表している関係で
 * 1段ずれることがあるので選んでいない（DECISIONS.md の 2026-12-16）。
 */
describe('算定表との突合：表10（夫婦のみ）konpi-10.pdf p.1', () => {
  it.each([
    [500, 0, '8〜10万円'],
    [500, 100, '6〜8万円'],
    [1000, 0, '16〜18万円'],
    [300, 0, '4〜6万円'],
  ])('給与%i万 × 給与%i万 → %s', (x, y, label) => {
    expect(rangeLabel(x, y, [])).toBe(label);
  });

  it('自営373万 × 給与100万 → 6〜8万円', () => {
    expect(rangeLabel(373, 100, [], 'business')).toBe('6〜8万円');
  });

  it('起票時の手計算：給与500万・権利者0 → 月約8.75万', () => {
    const r = amount({
      obligorIncome: man(500),
      obligorKind: 'salary',
      obligeeIncome: 0,
      obligeeKind: 'salary',
      children: [],
    });
    expect(r.monthly).toBe(87_500);
    expect(r.tableNumber).toBe(10);
  });
});

describe('算定表との突合：表11（子1人・0〜14歳）konpi-11.pdf p.1', () => {
  it.each([
    [500, 100, '8〜10万円'],
    [800, 300, '12〜14万円'],
    [700, 250, '10〜12万円'],
    [1000, 400, '14〜16万円'],
  ])('給与%i万 × 給与%i万 → %s', (x, y, label) => {
    expect(rangeLabel(x, y, ['0-14'])).toBe(label);
  });

  it.each([
    [373, 100, '8〜10万円'],
    [601, 300, '12〜14万円'],
  ])('自営%i万 × 給与%i万 → %s', (x, y, label) => {
    expect(rangeLabel(x, y, ['0-14'], 'business')).toBe(label);
  });

  it('起票時の手計算：給与500万・給与100万 → X 210万・Y 50万・Z 約160.8万・月約9.2万', () => {
    const r = amount({
      obligorIncome: man(500),
      obligorKind: 'salary',
      obligeeIncome: man(100),
      obligeeKind: 'salary',
      children: kids(['0-14', 'obligee']),
    });
    expect(r.effective.obligorBasicIncome).toBe(2_100_000);
    expect(r.effective.obligeeBasicIncome).toBe(500_000);
    expect(r.effective.obligeeHouseholdCost).toBeCloseTo(1_607_634, 0);
    expect(r.monthly).toBe(92_303);
    expect(r.tableNumber).toBe(11);
  });
});

describe('算定表との突合：表12（子1人・15歳以上）konpi-12.pdf p.1', () => {
  it.each([
    [500, 0, '10〜12万円'],
    [1000, 400, '16〜18万円'],
  ])('給与%i万 × 給与%i万 → %s', (x, y, label) => {
    expect(rangeLabel(x, y, ['15+'])).toBe(label);
  });

  it('自営527万 × 給与250万 → 12〜14万円', () => {
    expect(rangeLabel(527, 250, ['15+'], 'business')).toBe('12〜14万円');
  });
});

describe('算定表との突合：表13（子2人・いずれも0〜14歳）konpi-13.pdf p.1', () => {
  it.each([
    [500, 100, '10〜12万円'],
    [450, 200, '8〜10万円'],
  ])('給与%i万 × 給与%i万 → %s', (x, y, label) => {
    expect(rangeLabel(x, y, ['0-14', '0-14'])).toBe(label);
  });

  it('自営601万 × 給与300万 → 14〜16万円', () => {
    expect(rangeLabel(601, 300, ['0-14', '0-14'], 'business')).toBe('14〜16万円');
  });
});

describe('算定表との突合：表14（子2人・第1子15歳以上・第2子0〜14歳）konpi-14.pdf p.1', () => {
  it.each([
    [500, 0, '12〜14万円'],
    [1000, 0, '22〜24万円'],
    [1500, 500, '28〜30万円'],
  ])('給与%i万 × 給与%i万 → %s', (x, y, label) => {
    expect(rangeLabel(x, y, ['15+', '0-14'])).toBe(label);
  });

  it('自営373万 × 給与100万 → 10〜12万円', () => {
    expect(rangeLabel(373, 100, ['15+', '0-14'], 'business')).toBe('10〜12万円');
  });
});

describe('表の番号', () => {
  it.each<[KoninChild[], number | null]>([
    [[], 10],
    [kids(['0-14', 'obligee']), 11],
    [kids(['15+', 'obligee']), 12],
    [kids(['0-14', 'obligee'], ['0-14', 'obligee']), 13],
    [kids(['0-14', 'obligee'], ['15+', 'obligee']), 14],
    [kids(['15+', 'obligee'], ['15+', 'obligee']), 15],
    [kids(['0-14', 'obligee'], ['0-14', 'obligee'], ['0-14', 'obligee']), 16],
    [kids(['15+', 'obligee'], ['0-14', 'obligee'], ['0-14', 'obligee']), 17],
    [kids(['15+', 'obligee'], ['15+', 'obligee'], ['0-14', 'obligee']), 18],
    [kids(['15+', 'obligee'], ['15+', 'obligee'], ['15+', 'obligee']), 19],
    [kids(['0-14', 'obligor']), null],
    [kids(['0-14', 'obligee'], ['0-14', 'obligor']), null],
  ])('%j → 表%s', (children, n) => {
    expect(tableNumberFor(children)).toBe(n);
  });
});

describe('養育費より小さくならない（受け入れ条件 2）', () => {
  const incomes = [
    [500, 0],
    [500, 100],
    [800, 300],
    [1200, 600],
    [300, 250],
  ];
  const sets: ChildAgeBand[][] = [['0-14'], ['15+'], ['0-14', '15+'], ['15+', '15+', '0-14']];
  for (const [x, y] of incomes) {
    for (const bands of sets) {
      it(`給与${x}万 × 給与${y}万・子 ${bands.join('/')}`, () => {
        const k = amount({
          obligorIncome: man(x),
          obligorKind: 'salary',
          obligeeIncome: man(y),
          obligeeKind: 'salary',
          children: bands.map((band) => ({ band, livesWith: 'obligee' as const })),
        });
        const yo = calcYoikuhi({
          obligorIncome: man(x),
          obligorKind: 'salary',
          obligeeIncome: man(y),
          obligeeKind: 'salary',
          children: bands,
        });
        if (yo.outOfRange) throw new Error('養育費が範囲外');
        expect(k.monthly).toBeGreaterThanOrEqual(yo.monthly);
      });
    }
  }
});

describe('立場の入れ替え（受け入れ条件 3）', () => {
  // 仕様書の手計算：A（給与200万）が B（給与600万）に請求、子1人（0〜14歳）は A と住む
  const input: KoninHiyoInput = {
    obligorIncome: man(200),
    obligorKind: 'salary',
    obligeeIncome: man(600),
    obligeeKind: 'salary',
    children: kids(['0-14', 'obligor']),
  };

  it('そのままでは A は払う側にならない（Z − Y ≒ −119.3万）', () => {
    const r = amount(input);
    expect(r.original.obligorBasicIncome).toBe(860_000);
    expect(r.original.obligeeBasicIncome).toBe(2_460_000);
    expect(r.original.obligeeChildIndex).toBe(0);
    expect(r.original.obligorChildIndex).toBe(62);
    expect(r.original.obligeeHouseholdCost).toBeCloseTo(1_267_176, 0);
    expect(r.original.annual).toBeLessThan(0);
  });

  it('入れ替えると Cr′ ＝ 62・Ca′ ＝ 0 で月 約9.9万（8〜10万円の欄）', () => {
    const r = amount(input);
    expect(r.swapped).toBe(true);
    expect(r.effective.obligorBasicIncome).toBe(2_460_000);
    expect(r.effective.obligeeBasicIncome).toBe(860_000);
    expect(r.effective.obligeeChildIndex).toBe(62);
    expect(r.effective.obligorChildIndex).toBe(0);
    expect(r.effective.obligeeHouseholdCost).toBeCloseTo(2_052_824, 0);
    expect(r.monthly).toBe(99_402);
    expect(r.range?.label).toBe('8〜10万円');
    expect(r.effectiveArrangement).toBe('obligee');
    expect(r.tableNumber).toBe(11);
  });

  it('Cr／Ca を入れ替え忘れた額（月 約3.4万）にならない', () => {
    const r = amount(input);
    expect(Math.abs(r.monthly - 33_900)).toBeGreaterThan(50_000);
  });

  it('入れ替え後は子が全員権利者と住むので、離婚後の養育費の欄が出る', () => {
    const r = amount(input);
    expect(r.afterDivorce.kind).toBe('amount');
  });

  it('入れ替えでは子の割り当ても入れ替わる', () => {
    expect(swapChildren(kids(['0-14', 'obligee'], ['15+', 'obligor']))).toEqual(
      kids(['0-14', 'obligor'], ['15+', 'obligee']),
    );
  });

  it('双方とも収入0なら、どちらの向きでも0円（欄を出さない）', () => {
    const r = amount({
      obligorIncome: 0,
      obligorKind: 'salary',
      obligeeIncome: 0,
      obligeeKind: 'salary',
      children: [],
    });
    expect(r.swapped).toBe(false);
    expect(r.monthly).toBe(0);
    expect(r.range).toBeNull();
    expect(r.tableNumber).toBeNull();
  });

  it('同じ収入・子なしでは 0円で、入れ替えもしない', () => {
    const r = amount({
      obligorIncome: man(400),
      obligorKind: 'salary',
      obligeeIncome: man(400),
      obligeeKind: 'salary',
      children: [],
    });
    expect(r.monthly).toBe(0);
    expect(r.swapped).toBe(false);
    expect(r.range).toBeNull();
  });
});

describe('範囲外（受け入れ条件 4）', () => {
  const base: KoninHiyoInput = {
    obligorIncome: man(500),
    obligorKind: 'salary',
    obligeeIncome: man(100),
    obligeeKind: 'salary',
    children: [],
  };

  it.each<[Partial<KoninHiyoInput>, string]>([
    [{ obligorIncome: man(2001) }, 'obligor-income'],
    [{ obligorIncome: man(1568), obligorKind: 'business' }, 'obligor-income'],
    [{ obligeeIncome: man(2001) }, 'obligee-income'],
    [{ obligeeIncome: man(1568), obligeeKind: 'business' }, 'obligee-income'],
    [{ children: kids(['0-14', 'obligee'], ['0-14', 'obligee'], ['0-14', 'obligee'], ['0-14', 'obligee']) }, 'children-count'],
  ])('%j → %s で金額を返さない', (patch, reason) => {
    const r = calcKoninHiyo({ ...base, ...patch });
    expect(r.outOfRange).toBe(true);
    if (!r.outOfRange) return;
    expect(r.reasons).toContain(reason);
    expect(r).not.toHaveProperty('monthly');
    expect(r).not.toHaveProperty('range');
    expect(r).not.toHaveProperty('annual');
  });

  it('上限ちょうど（給与2,000万）は範囲内', () => {
    expect(calcKoninHiyo({ ...base, obligorIncome: man(2000) }).outOfRange).toBe(false);
  });

  it('権利者が横軸の上限（給与1,000万）を超えて縦軸以内なら、金額を返して beyondObligeeAxis', () => {
    const r = amount({ ...base, obligorIncome: man(2000), obligeeIncome: man(1100) });
    expect(r.monthly).toBeGreaterThan(0);
    expect(r.beyondObligeeAxis).toBe(true);
  });

  it('自営の横軸の上限は 763万', () => {
    expect(amount({ ...base, obligorIncome: man(1500), obligeeIncome: man(763), obligeeKind: 'business' }).beyondObligeeAxis).toBe(false);
    expect(amount({ ...base, obligorIncome: man(1500), obligeeIncome: man(764), obligeeKind: 'business' }).beyondObligeeAxis).toBe(true);
  });

  it('上限は yoikuhi.ts と同じ値を使っている（calcYoikuhi と同じ境目で範囲外になる）', () => {
    const y = calcYoikuhi({
      obligorIncome: man(2001),
      obligorKind: 'salary',
      obligeeIncome: 0,
      obligeeKind: 'salary',
      children: ['0-14'],
    });
    expect(y.outOfRange).toBe(true);
    expect(calcKoninHiyo({ ...base, obligorIncome: man(2001) }).outOfRange).toBe(true);
  });
});

describe('離婚後の養育費の欄（受け入れ条件 5）', () => {
  const base = {
    obligorIncome: man(500),
    obligorKind: 'salary' as const,
    obligeeIncome: man(100),
    obligeeKind: 'salary' as const,
  };

  it('子なしでは欄が無い', () => {
    expect(amount({ ...base, children: [] }).afterDivorce).toEqual({ kind: 'no-children' });
  });

  it('子が全員権利者と住むときは calcYoikuhi() の額と法定養育費が並ぶ', () => {
    const r = amount({ ...base, children: kids(['0-14', 'obligee'], ['15+', 'obligee']) });
    expect(r.afterDivorce.kind).toBe('amount');
    if (r.afterDivorce.kind !== 'amount') return;
    const y = calcYoikuhi({ ...base, children: ['0-14', '15+'] });
    if (y.outOfRange) throw new Error('範囲外');
    expect(r.afterDivorce.yoikuhi.monthly).toBe(y.monthly);
    expect(r.afterDivorce.yoikuhi.statutoryMonthly).toBe(40_000);
  });

  it.each([
    ['全員義務者と住む', kids(['0-14', 'obligor'])],
    ['分かれて住む', kids(['0-14', 'obligee'], ['15+', 'obligor'])],
  ])('%s（払う向きのまま）では欄が無い', (_name, children) => {
    const r = amount({ ...base, obligorIncome: man(800), children });
    expect(r.swapped).toBe(false);
    expect(r.afterDivorce).toEqual({ kind: 'split-unsupported' });
  });
});

describe('子が分かれて住む場合（受け入れ条件 6）', () => {
  it('手計算の例：給与800万 × 給与200万、15歳以上が義務者・0〜14歳が権利者と住む', () => {
    // X = 800万 × 0.40 = 320万、Y = 200万 × 0.43 = 86万、Cr = 62、Ca = 85
    // Z = 406万 × 162 ÷ 347 ≒ 189.54万 → Z − Y ≒ 103.54万／年 → 月 86,287円
    const r = amount({
      obligorIncome: man(800),
      obligorKind: 'salary',
      obligeeIncome: man(200),
      obligeeKind: 'salary',
      children: kids(['15+', 'obligor'], ['0-14', 'obligee']),
    });
    expect(r.arrangement).toBe('split');
    expect(r.effective.obligeeChildIndex).toBe(62);
    expect(r.effective.obligorChildIndex).toBe(85);
    expect(r.effective.obligeeHouseholdCost).toBeCloseTo((4_060_000 * 162) / 347, 3);
    expect(r.monthly).toBe(Math.round(((4_060_000 * 162) / 347 - 860_000) / 12));
    expect(r.monthly).toBe(86_287);
    expect(r.range?.label).toBe('8〜10万円');
    expect(r.tableNumber).toBeNull();
  });

  it('義務者と住む子が増えるほど、権利者への分担額は下がる', () => {
    const base = { obligorIncome: man(800), obligorKind: 'salary' as const, obligeeIncome: man(200), obligeeKind: 'salary' as const };
    const allObligee = amount({ ...base, children: kids(['0-14', 'obligee'], ['0-14', 'obligee']) }).monthly;
    const split = amount({ ...base, children: kids(['0-14', 'obligee'], ['0-14', 'obligor']) }).monthly;
    const none = amount({ ...base, children: [] }).monthly;
    const allObligor = amount({ ...base, children: kids(['0-14', 'obligor'], ['0-14', 'obligor']) }).monthly;
    expect(allObligee).toBeGreaterThan(split);
    expect(none).toBeGreaterThan(allObligor);
  });
});

describe('子の住み方の区分と計測（tool_use）', () => {
  it.each<[KoninChild[], string]>([
    [[], 'none'],
    [kids(['0-14', 'obligee']), 'obligee'],
    [kids(['0-14', 'obligor'], ['15+', 'obligor']), 'obligor'],
    [kids(['0-14', 'obligee'], ['15+', 'obligor']), 'split'],
  ])('%j → %s', (children, mode) => {
    expect(arrangementOf(children)).toBe(mode);
  });

  it('action は区分と入れ替えの有無だけ（年収・金額を載せない）', () => {
    const swapped = calcKoninHiyo({
      obligorIncome: man(200),
      obligorKind: 'salary',
      obligeeIncome: man(600),
      obligeeKind: 'salary',
      children: kids(['0-14', 'obligor']),
    });
    expect(toolUseAction(swapped)).toBe('result-obligor-swapped');
    const plain = calcKoninHiyo({
      obligorIncome: man(500),
      obligorKind: 'salary',
      obligeeIncome: man(100),
      obligeeKind: 'salary',
      children: [],
    });
    expect(toolUseAction(plain)).toBe('result-none');
    const out = calcKoninHiyo({
      obligorIncome: man(3000),
      obligorKind: 'salary',
      obligeeIncome: 0,
      obligeeKind: 'salary',
      children: [],
    });
    expect(toolUseAction(out)).toBe('result-out-of-range');
    for (const a of ['result-none', 'result-obligor-swapped', 'result-out-of-range']) {
      expect(a).toMatch(/^[a-z-]+$/);
    }
  });

  it('Calculator は toolUseAction() の値だけを送る', () => {
    const src = readFileSync(new URL('../app/konin-hiyo-keisan/Calculator.tsx', import.meta.url), 'utf8');
    const calls = [...src.matchAll(/trackToolUse\(([^)]*)\)/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c).toMatch(/^'konin-hiyo-keisan',\s*toolUseAction\(/);
  });
});

describe('作りの約束（受け入れ条件 7）', () => {
  const lib = readFileSync(new URL('../lib/konin-hiyo.ts', import.meta.url), 'utf8');

  it('fetch・DOM・localStorage に依存しない', () => {
    expect(lib).not.toMatch(/\bfetch\(|\bwindow\.|\bdocument\.|localStorage/);
  });

  it('基礎収入の表・上限・tableRangeFor を自前で持たず yoikuhi.ts から import している', () => {
    expect(lib).toMatch(/from '\.\/yoikuhi'/);
    for (const name of ['INCOME_LIMIT', 'OBLIGEE_TABLE_AXIS_LIMIT', 'MAX_CHILDREN', 'tableRangeFor']) {
      expect(lib).toContain(name);
      expect(lib).not.toMatch(new RegExp(`(const|function)\\s+${name}\\b`));
    }
    expect(lib).not.toMatch(/0\.54|0\.38|20_000_000|15_670_000/);
  });

  it('Calculator は入力を保存しない', () => {
    const src = readFileSync(new URL('../app/konin-hiyo-keisan/Calculator.tsx', import.meta.url), 'utf8');
    expect(src).not.toMatch(/localStorage\.|sessionStorage\.|history\.|dangerouslySetInnerHTML/);
  });

  it('registry の slug は konin-hiyo-keisan・stage は wip・related は両向き', () => {
    const t = tools.find((x) => x.slug === 'konin-hiyo-keisan');
    expect(t?.stage).toBe('wip');
    expect(t?.related).toEqual(['yoikuhi-keisan', 'tedori-keisan', 'juminzei-hikazei']);
    expect(tools.find((x) => x.slug === 'yoikuhi-keisan')?.related).toContain('konin-hiyo-keisan');
    expect(robotsFor('konin-hiyo-keisan')).toEqual(expect.objectContaining({ index: false }));
  });

  it('養育費のページの「婚姻費用は計算しません」が新ツールへのリンクに差し替わっている', () => {
    const page = readFileSync(new URL('../app/yoikuhi-keisan/page.tsx', import.meta.url), 'utf8');
    // 公開前のページへ直にリンクしないよう PublicToolLink を通す（public にした時点で現れる）
    expect(page).toMatch(/<PublicToolLink slug="konin-hiyo-keisan">[\s\S]*<ToolLink slug="konin-hiyo-keisan">婚姻費用 計算機<\/ToolLink>/);
  });
});
