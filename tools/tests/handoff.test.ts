import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  HANDOFF_KEYS,
  HANDOFF_RECEIVERS,
  NEXT_STEP_MAX,
  NEXT_STEP_ROUTES,
  buildNextStepQuery,
  formatMan,
  hasHandoffValues,
  juminzeiHikazeiNextTargets,
  nextStepLinks,
  parseNextStepQuery,
  privateQueryParamsForHandoff,
  shienkinNextStepValues,
  yenToManInput,
  yoikuhiNextStepValues,
  type HandoffValues,
} from '@/lib/handoff';
import { PRIVATE_QUERY_PARAMS, pageLocationForAnalytics, relatedClickParams } from '@/lib/analytics';
import { isPublicTool, tools } from '@/lib/registry';
import { parseQuery as parseJuminzeiKeisanQuery } from '@/lib/juminzei-keisan';
import { parseHandoffQuery } from '@/lib/shussan-yoteibi';

/**
 * 「この条件で次を計算する」の引き継ぎのテスト。
 * 仕様: docs/features/result-handoff-next-step.md の「受け入れ条件・テスト」
 */

const allPublic = () => true;
const appDir = fileURLToPath(new URL('../app/', import.meta.url));
const read = (rel: string) => readFileSync(`${appDir}${rel}`, 'utf8');

/** 送る側が渡しうる値（どの組でも全キーがそろう） */
const SAMPLE: Required<HandoffValues> = {
  salary: 6_000_000,
  pension: 2_400_000,
  income: 300_000,
  over65: true,
  nendo: 'R9',
};

const allRoutes = Object.entries(NEXT_STEP_ROUTES).flatMap(([from, routes]) =>
  routes.map((r) => ({ from, ...r })),
);

describe('対応表', () => {
  it('送る側・次のツールはどれも registry にある', () => {
    const slugs = new Set(tools.map((t) => t.slug));
    for (const r of allRoutes) {
      expect(slugs.has(r.from), r.from).toBe(true);
      expect(slugs.has(r.to), r.to).toBe(true);
    }
    for (const slug of Object.keys(HANDOFF_RECEIVERS)) expect(slugs.has(slug), slug).toBe(true);
  });

  it('送る側1本あたり2本まで（3本以上にしない）', () => {
    expect(NEXT_STEP_MAX).toBe(2);
    for (const routes of Object.values(NEXT_STEP_ROUTES)) expect(routes.length).toBeLessThanOrEqual(2);
  });

  it('渡すキーは、受け側が受け取るキーに含まれる', () => {
    for (const r of allRoutes) {
      const accepts = HANDOFF_RECEIVERS[r.to];
      expect(accepts, `${r.to} が HANDOFF_RECEIVERS に無い`).toBeDefined();
      for (const k of r.keys) expect(accepts, `${r.from} → ${r.to} の ${k}`).toContain(k);
    }
  });

  it('受け側（juminzei-keisan 以外）は Calculator で useNextStepQuery を呼んでいる', () => {
    for (const slug of Object.keys(HANDOFF_RECEIVERS)) {
      if (slug === 'juminzei-keisan') continue; // 既存の parseQuery() で読む
      expect(read(`${slug}/Calculator.tsx`), slug).toContain(`useNextStepQuery('${slug}'`);
    }
  });

  it('送る側5本は Calculator に NextStep を置いている', () => {
    for (const from of Object.keys(NEXT_STEP_ROUTES)) {
      expect(read(`${from}/Calculator.tsx`), from).toContain(`<NextStep\n`.trim());
      expect(read(`${from}/Calculator.tsx`), from).toContain(`from="${from}"`);
    }
  });
});

describe('受け入れ条件1：往復で同じ値に戻る', () => {
  it.each(allRoutes.map((r) => [`${r.from} → ${r.to}`, r] as const))('%s', (_, r) => {
    const query = buildNextStepQuery(SAMPLE, r.keys);
    const back = parseNextStepQuery(query, r.to);
    for (const k of r.keys) expect(back[k], k).toEqual(SAMPLE[k]);
  });

  it('juminzei-keisan は既存の parseQuery() でも同じ値に戻る（名前が同じ意味で重なる）', () => {
    const query = buildNextStepQuery(SAMPLE, ['nendo', 'salary', 'pension', 'over65']);
    expect(parseJuminzeiKeisanQuery(query)).toEqual({
      nendo: 'R9',
      salary: 6_000_000,
      pension: 2_400_000,
      over65: true,
    });
  });

  it('円 → 万円の入力欄への換算（受け側の tedori・furusato・nenshu-kabe）', () => {
    expect(yenToManInput(6_000_000)).toBe('600');
    expect(yenToManInput(6_125_000)).toBe('612.5');
    expect(Number(yenToManInput(4_567_890)) * 10_000).toBe(4_567_890);
    // 送る側が万円で持っている（養育費・ふるさと納税）→ 円 → 万円 で元に戻る
    const fromYoikuhi = yoikuhiNextStepValues('salary', 600 * 10_000)!;
    const back = parseNextStepQuery(buildNextStepQuery(fromYoikuhi, ['salary']), 'tedori-keisan');
    expect(yenToManInput(back.salary!)).toBe('600');
  });

  it('over65 は 1/0、false も往復する', () => {
    const q = buildNextStepQuery({ pension: 1_000_000, over65: false }, ['pension', 'over65']);
    expect(q).toBe('?pension=1000000&over65=0');
    expect(parseNextStepQuery(q, 'juminzei-hikazei')).toEqual({ pension: 1_000_000, over65: false });
  });

  it('金額は円の整数に丸め、1億円で頭打ちにして送る', () => {
    expect(buildNextStepQuery({ salary: 1234.9 }, ['salary'])).toBe('?salary=1234');
    expect(buildNextStepQuery({ salary: 5e9 }, ['salary'])).toBe('?salary=100000000');
    expect(buildNextStepQuery({ salary: -5 }, ['salary'])).toBe('?salary=0');
    expect(buildNextStepQuery({}, ['salary'])).toBe('');
  });
});

describe('受け入れ条件2：不正な値は捨てる', () => {
  it.each(['abc', '-1', '1e12', 'Infinity', '', ' ', 'NaN', '100000001'])('salary=%s', (raw) => {
    const v = parseNextStepQuery(`?salary=${encodeURIComponent(raw)}`, 'tedori-keisan');
    expect(v).toEqual({});
    expect(hasHandoffValues(v)).toBe(false);
  });

  it('小数は整数に切り捨て、上限ちょうどは受け付ける', () => {
    expect(parseNextStepQuery('?salary=1234.9', 'tedori-keisan')).toEqual({ salary: 1234 });
    expect(parseNextStepQuery('salary=100000000', 'tedori-keisan')).toEqual({ salary: 100_000_000 });
  });

  it('nendo・over65 は決まった値だけ', () => {
    expect(parseNextStepQuery('?nendo=R10&over65=yes', 'juminzei-hikazei')).toEqual({});
    expect(parseNextStepQuery('?nendo=R8&over65=1', 'juminzei-hikazei')).toEqual({ nendo: 'R8', over65: true });
  });

  it('受け側が受け取らないキーは読まない', () => {
    expect(parseNextStepQuery('?pension=1000000&salary=5000000', 'tedori-keisan')).toEqual({ salary: 5_000_000 });
    expect(parseNextStepQuery('?over65=1&pension=780000', 'nenkin-shien-kyufukin')).toEqual({ pension: 780_000 });
    expect(parseNextStepQuery('?salary=1', 'no-such-tool')).toEqual({});
  });

  it('行き先を受け取るパラメータは無い（オープンリダイレクトにしない）', () => {
    for (const k of HANDOFF_KEYS) expect(['next', 'url', 'to', 'redirect']).not.toContain(k);
    const links = nextStepLinks('furusato-nozei', { salary: 5_000_000 }, allPublic);
    for (const l of links) expect(l.href).toMatch(/^\/[a-z0-9-]+\/\?[a-z0-9=&]+$/);
  });
});

describe('受け入れ条件3：公開中の次のツールだけ出る', () => {
  it('isPublic が false の相手は出ない', () => {
    const hidden = (slug: string) => slug !== 'tedori-keisan';
    const links = nextStepLinks('kosodate-shienkin', { salary: 5_000_000 }, hidden);
    expect(links.map((l) => l.to)).toEqual(['furusato-nozei']);
  });

  it('registry の公開状態で：住民税 計算機（preview の間）は出ない', () => {
    const links = nextStepLinks('juminzei-hikazei', SAMPLE, isPublicTool);
    expect(links.map((l) => l.to).includes('juminzei-keisan')).toBe(isPublicTool('juminzei-keisan'));
  });

  it('いまの第1陣の受け側はどれも公開中で、registry の判定でもリンクが出る', () => {
    for (const r of allRoutes) {
      if (r.to === 'juminzei-keisan') continue;
      expect(isPublicTool(r.to), r.to).toBe(true);
    }
    expect(nextStepLinks('furusato-nozei', { salary: 5_000_000 }, isPublicTool)).toHaveLength(2);
  });
});

describe('受け入れ条件4：既存の引き継ぎと名前が重ならない', () => {
  it('?due=&babies=（出産予定日）・?life=（生命保険料控除）と重ならない', () => {
    for (const k of HANDOFF_KEYS) expect(['due', 'babies', 'life']).not.toContain(k);
    // 引き継ぎのクエリを出産手当金の読み込みに渡しても何も拾わない
    expect(parseHandoffQuery('?salary=5000000&pension=1&over65=1&nendo=R9')).toEqual({});
    // 逆も同じ
    expect(parseNextStepQuery('?due=2027-03-01&babies=2&life=80000', 'juminzei-hikazei')).toEqual({});
  });
});

describe('受け入れ条件5：related_click の link_source', () => {
  it("'handoff' を返し、入力値を含まない", () => {
    const p = relatedClickParams('furusato-nozei', 'tedori-keisan', 'handoff');
    expect(p).toEqual({
      from_tool: 'furusato-nozei',
      to_tool: 'tedori-keisan',
      link_source: 'handoff',
      transport_type: 'beacon',
    });
    for (const k of HANDOFF_KEYS) expect(p).not.toHaveProperty(k);
  });
});

describe('受け入れ条件6・8：結果が出ていなければ出さない／事業所得では出さない', () => {
  it('values が null なら何も出さない', () => {
    for (const from of Object.keys(NEXT_STEP_ROUTES)) expect(nextStepLinks(from, null, allPublic)).toEqual([]);
  });

  it('渡すキーが欠けていれば、その1本は出さない', () => {
    expect(nextStepLinks('nenkin-gensen', { pension: 2_400_000 }, allPublic)).toEqual([]);
  });

  it('養育費：事業所得・年収0では出さず、給与なら義務者と名指しして出す', () => {
    expect(yoikuhiNextStepValues('business', 6_000_000)).toBeNull();
    expect(yoikuhiNextStepValues('salary', 0)).toBeNull();
    const links = nextStepLinks('yoikuhi-keisan', yoikuhiNextStepValues('salary', 6_000_000), allPublic);
    expect(links).toEqual([
      {
        to: 'tedori-keisan',
        label: '義務者（支払う側）の年収 600万円 で手取りを見る',
        href: '/tedori-keisan/?salary=6000000',
      },
    ]);
  });

  it('子ども・子育て支援金：月収が無ければ出さず、年収＝月収×12＋賞与', () => {
    expect(shienkinNextStepValues(0, 500_000)).toBeNull();
    expect(shienkinNextStepValues(300_000, 600_000)).toEqual({ salary: 4_200_000 });
  });

  it('住民税非課税：支援給付金は65歳以上・給与0・年金ありだけ、住民税の計算は課税のときだけ', () => {
    expect(juminzeiHikazeiNextTargets({ salary: 0, pension: 1_500_000, over65: true }, false)).toEqual([
      'nenkin-shien-kyufukin',
    ]);
    expect(juminzeiHikazeiNextTargets({ salary: 1, pension: 1_500_000, over65: true }, false)).toEqual([]);
    expect(juminzeiHikazeiNextTargets({ salary: 0, pension: 1_500_000, over65: false }, true)).toEqual([
      'juminzei-keisan',
    ]);
    const only = juminzeiHikazeiNextTargets({ salary: 0, pension: 1_500_000, over65: true }, false);
    expect(nextStepLinks('juminzei-hikazei', { ...SAMPLE, salary: 0 }, allPublic, only).map((l) => l.to)).toEqual([
      'nenkin-shien-kyufukin',
    ]);
  });

  it('文言は引き継ぐ数字を名指しする', () => {
    expect(formatMan(6_000_000)).toBe('600万円');
    expect(formatMan(2_345_000)).toBe('234.5万円');
    const [l] = nextStepLinks('nenkin-gensen', { pension: 2_400_000, over65: true }, allPublic);
    expect(l.label).toBe('年金 240万円 で住民税が非課税か見る');
    expect(l.href).toBe('/juminzei-hikazei/?pension=2400000&over65=1');
  });

  it('NextStep は見出しつき・下端の余白24px以上・タップ領域44px以上（ソースで見る）', () => {
    const src = read('NextStep.tsx');
    expect(src).toContain('この条件で次を計算する');
    const margin = src.match(/margin: '(\d+)px 0 (\d+)px'/);
    expect(margin, 'section の margin が見つからない').not.toBeNull();
    expect(Number(margin![2])).toBeGreaterThanOrEqual(24);
    expect(src).toContain('minHeight: 44');
    // .card の中なので最小幅は min(260px, 100%)（幅320pxでカードの枠からはみ出さない）
    expect(src).toContain('minmax(min(260px, 100%), 1fr)');
    expect(src).toContain("trackRelatedClick(from, l.to, 'handoff')");
  });
});

describe('受け入れ条件7：年収・年金額のクエリを GA4 に送らない', () => {
  const receivers = Object.keys(HANDOFF_RECEIVERS);

  it('受け側に juminzei-keisan を含む', () => {
    expect(receivers).toContain('juminzei-keisan');
  });

  it('対応表から作った行が PRIVATE_QUERY_PARAMS に入っている', () => {
    for (const [path, names] of Object.entries(privateQueryParamsForHandoff())) {
      expect(PRIVATE_QUERY_PARAMS[path], path).toEqual(names);
    }
    // 既存のサブネットの行は残る
    expect(PRIVATE_QUERY_PARAMS['/tools/subnet/']).toEqual(['q']);
  });

  it.each(receivers.flatMap((s) => [`/tools/${s}/`, `/tools/${s}`, `/tools/${s}/index.html`]))(
    '%s から 5つのキーを外し、utm_* などは残す',
    (path) => {
      const href = `https://hasokon.com${path}?salary=6000000&pension=2400000&income=1&over65=1&nendo=R9&utm_source=bing&x=1`;
      const out = new URL(pageLocationForAnalytics(href));
      for (const k of HANDOFF_KEYS) expect(out.searchParams.has(k), k).toBe(false);
      expect(out.searchParams.get('utm_source')).toBe('bing');
      expect(out.searchParams.get('x')).toBe('1');
      expect(out.pathname).toBe(path);
    },
  );

  it('受け側でないページのクエリはそのまま', () => {
    const href = 'https://hasokon.com/tools/bmi/?salary=1';
    expect(pageLocationForAnalytics(href)).toBe(href);
  });
});
