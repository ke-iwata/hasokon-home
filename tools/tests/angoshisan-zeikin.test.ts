import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OTHER,
  MAX_ROWS,
  SEPARATE_TAX_CHECKED_AT,
  SEPARATE_TAX_STATUS,
  SEPARATE_TAX_STATUS_DEADLINE,
  cryptoIncome,
  extraTax,
  formatQty,
  parseQty,
  separateTaxEstimate,
  type CoinInput,
  type Method,
  type OtherIncomeInput,
  type Trade,
} from '@/lib/angoshisan-zeikin';
import { EMPTY_INPUT, calcShotokuzei } from '@/lib/shotokuzei-keisan';
import { DEFAULT_INPUT, calcJuminzei } from '@/lib/juminzei-keisan';
import { calcPremiums } from '@/lib/hatarakizon';
import { pickRelatedTools } from '@/lib/related';
import { tools } from '@/lib/registry';

/**
 * 仕様: docs/features/angoshisan-zeikin-keisan.md の「受け入れ条件・テスト」1〜9。
 * 国税庁の計算例は「暗号資産等に関する税務上の取扱い及び計算書について（FAQ）」（令和8年12月更新版）から写した。
 */

const t = (date: string, kind: Trade['kind'], qty: string, yen: number, fee = 0, extra: Partial<Trade> = {}): Trade => ({
  date,
  kind,
  qty,
  yen,
  fee,
  ...extra,
});
const coin = (name: string, trades: Trade[], openingQty = '', openingCost = 0): CoinInput => ({ name, openingQty, openingCost, trades });

describe('数量の固定小数点', () => {
  it('小数8桁まで読み、9桁目以降・負数・文字は読まない', () => {
    expect(parseQty('1.5')).toBe(150_000_000n);
    expect(parseQty('0.00000001')).toBe(1n);
    expect(parseQty('１，０００．２５')).toBe(100_025_000_000n);
    expect(parseQty('')).toBe(0n);
    expect(parseQty('.5')).toBe(50_000_000n);
    expect(parseQty('0.000000001')).toBeNull();
    expect(parseQty('-1')).toBeNull();
    expect(parseQty('abc')).toBeNull();
    expect(parseQty('.')).toBeNull();
  });
  it('表示は末尾の0を落とす', () => {
    expect(formatQty(150_000_000n)).toBe('1.5');
    expect(formatQty(1n)).toBe('0.00000001');
    expect(formatQty(400_000_000n)).toBe('4');
  });
});

describe('1. 国税庁FAQ・計算書の計算例と1円単位で一致する', () => {
  // FAQ 2-4「暗号資産の譲渡原価」：3/1 4BTC 1,845,000円購入 → 6/20 2BTC 1,650,000円購入 → 7/10 2BTC 2,400,000円売却
  // → 9/15 0.5BTC 542,800円購入 → 11/30 3BTC 2,895,000円売却
  const faq24 = [
    coin('ビットコイン', [
      t('2026-03-01', 'buy', '4', 1_845_000),
      t('2026-06-20', 'buy', '2', 1_650_000),
      t('2026-07-10', 'sell', '2', 2_400_000),
      t('2026-09-15', 'buy', '0.5', 542_800),
      t('2026-11-30', 'sell', '3', 2_895_000),
    ]),
  ];

  it('FAQ 2-4 総平均法：譲渡原価 3,106,000円・年末の評価額 931,800円', () => {
    const r = cryptoIncome(faq24, 'total');
    const c = r.coins[0];
    expect(c.cost).toBe(3_106_000);
    expect(c.closingQty).toBe(150_000_000n);
    expect(c.closingCost).toBe(931_800);
    expect(c.closingUnitPrice).toBe(621_200);
    // 計算書（総平均法用）の入力例：所得金額 2,189,000円
    expect(r.income).toBe(2_189_000);
    expect(r.hasError).toBe(false);
  });

  it('FAQ 2-4 移動平均法：譲渡原価 3,080,200円・年末の単価 638,400円・評価額 957,600円', () => {
    const r = cryptoIncome(faq24, 'moving');
    const c = r.coins[0];
    expect(c.cost).toBe(3_080_200);
    expect(c.closingCost).toBe(957_600);
    expect(c.closingUnitPrice).toBe(638_400);
    expect(c.lines.map((l) => l.cost)).toEqual([1_165_000, 1_915_200]);
  });

  it('FAQ 1-1 売却：4BTC を 4,000,000円で買い、0.2BTC を 210,000円で売る → 10,000円', () => {
    for (const m of ['total', 'moving'] as Method[]) {
      const r = cryptoIncome([coin('BTC', [t('2026-04-02', 'buy', '4', 4_000_000), t('2026-04-20', 'sell', '0.2', 210_000)])], m);
      expect(r.income).toBe(10_000);
    }
  });

  it('FAQ 1-2 支払い：403,000円の商品に 0.3BTC → 103,000円（商品の価額が収入）', () => {
    const r = cryptoIncome([coin('BTC', [t('2026-04-02', 'buy', '4', 4_000_000), t('2026-10-05', 'pay', '0.3', 403_000)])], 'total');
    expect(r.income).toBe(103_000);
    expect(r.coins[0].lines[0].kind).toBe('pay');
  });

  it('FAQ 1-5 取得価額：2BTC 2,000,000円＋手数料550円 → 取得価額 2,000,550円', () => {
    const r = cryptoIncome([coin('BTC', [t('2026-10-02', 'buy', '2', 2_000_000, 550)])], 'total');
    expect(r.coins[0].acquiredCost).toBe(2_000_550);
    expect(r.coins[0].closingCost).toBe(2_000_550);
  });

  it('年初の残高（前年からの持ち越し）を総平均法の分母・分子に足す', () => {
    // 年初 1BTC 簿価 500,000円、年中 1BTC 1,500,000円購入 → 単価 1,000,000円。1BTC 売却 1,200,000円 → 200,000円
    const r = cryptoIncome([coin('BTC', [t('2026-05-01', 'buy', '1', 1_500_000), t('2026-06-01', 'sell', '1', 1_200_000)], '1', 500_000)], 'total');
    expect(r.coins[0].cost).toBe(1_000_000);
    expect(r.income).toBe(200_000);
    expect(r.coins[0].closingCost).toBe(1_000_000);
  });
});

describe('2. 交換（BTC→ETH）', () => {
  // FAQ 1-3 と同じ形：4BTC を 4,000,000円で買い、1BTC で 40単位を受け取る（受け取った時価 1,200,000円）→ 200,000円
  const coins = [
    coin('BTC', [
      t('2026-04-02', 'buy', '4', 4_000_000),
      t('2026-11-02', 'exchange', '1', 1_200_000, 0, { receiveCoin: 'ETH', receiveQty: '40' }),
    ]),
  ];

  it('受け取った暗号資産の時価が収入になる（FAQ 1-3 の 200,000円）', () => {
    const r = cryptoIncome(coins, 'total');
    expect(r.coins[0].income).toBe(200_000);
  });

  it('受け取った ETH の取得価額にも同じ額が入る', () => {
    for (const m of ['total', 'moving'] as Method[]) {
      const r = cryptoIncome(coins, m);
      const eth = r.coins.find((c) => c.name === 'ETH')!;
      expect(eth.acquiredQty).toBe(4_000_000_000n);
      expect(eth.acquiredCost).toBe(1_200_000);
      expect(eth.closingCost).toBe(1_200_000);
      expect(eth.income).toBe(0);
    }
  });

  it('受け取った ETH をあとで売ると、交換の時価が原価になる', () => {
    const more = [...coins, coin('ETH', [t('2026-12-01', 'sell', '10', 400_000)])];
    const r = cryptoIncome(more, 'moving');
    const eth = r.coins.find((c) => c.name === 'ETH')!;
    expect(eth.cost).toBe(300_000);
    expect(eth.income).toBe(100_000);
    expect(r.income).toBe(300_000);
  });

  it('受け取り先の名前が無い・同じ銘柄への交換は誤りとして返す', () => {
    const r = cryptoIncome([coin('BTC', [t('2026-01-01', 'buy', '1', 100), t('2026-01-02', 'exchange', '1', 100)])], 'total');
    expect(r.hasError).toBe(true);
    expect(r.coins[0].errors[0].kind).toBe('noReceiveCoin');
    const r2 = cryptoIncome(
      [coin('BTC', [t('2026-01-01', 'buy', '1', 100), t('2026-01-02', 'exchange', '1', 100, 0, { receiveCoin: 'BTC', receiveQty: '1' })])],
      'total',
    );
    expect(r2.coins[0].errors[0].kind).toBe('selfExchange');
  });
});

/** 給与 salary 円の人の所得税・住民税を、各 lib で直接2回計算した差（テスト側の独立した計算） */
function directDiff(salary: number, crypto: number) {
  const si = calcPremiums(salary, false).total;
  const s = (z: number) => calcShotokuzei({ ...EMPTY_INPUT, salary, salarySocialInsurance: si, zatsuOtherRevenue: z });
  const j = (z: number) => calcJuminzei({ ...DEFAULT_INPUT, nendo: 'R9', salary, otherIncome: z, socialInsurance: si });
  return {
    incomeTax: s(crypto).baseTax - s(0).baseTax,
    reconstruction: s(crypto).reconstructionTax - s(0).reconstructionTax,
    resident: j(crypto).annual - j(0).annual,
  };
}

const salaryOnly = (salary: number): OtherIncomeInput => ({ ...DEFAULT_OTHER, salary });

describe('3・4d. 給与500万円＋暗号資産30万円：増加額が lib で総額を2回計算した差と一致する', () => {
  const r = extraTax(salaryOnly(5_000_000), 300_000);
  const d = directDiff(5_000_000, 300_000);

  it('所得税・復興特別所得税（shotokuzei-keisan）', () => {
    expect(r.incomeTax).toBe(d.incomeTax);
    expect(r.reconstruction).toBe(d.reconstruction);
    // 課税所得 1,795,000円 → 2,095,000円で 5% と 10% の境（195万円）をまたぐ：
    // 155,000円 × 5% ＋ 145,000円 × 10% ＝ 22,250円。復興は 2,352円 − 1,884円 ＝ 468円
    expect(r.with.taxable - r.without.taxable).toBe(300_000);
    expect(r.incomeTax).toBe(22_250);
    expect(r.reconstruction).toBe(468);
  });

  it('住民税（juminzei-keisan。令和9年度）', () => {
    expect(r.resident).toBe(d.resident);
    expect(r.resident).toBe(30_000);
  });

  it('合計と実効の上乗せ率', () => {
    expect(r.total).toBe(52_718);
    expect(r.effectiveRate).toBeCloseTo(52_718 / 300_000, 10);
    expect(r.socialInsuranceEstimated).toBe(true);
  });

  it('累進の段差をまたぐ所得でも差は lib の2回計算と一致する', () => {
    for (const [salary, crypto] of [
      [8_000_000, 2_500_000],
      [3_000_000, 1_000_000],
      [12_000_000, 30_000_000],
    ]) {
      const x = extraTax(salaryOnly(salary), crypto);
      const y = directDiff(salary, crypto);
      expect([x.incomeTax, x.reconstruction, x.resident]).toEqual([y.incomeTax, y.reconstruction, y.resident]);
    }
  });
});

describe('4・4b. 確定申告が要るか（kakutei-shinkoku-hantei の判定をそのまま使う）', () => {
  it('給与のみ（1か所・年末調整済み）で雑所得15万円 → 所得税の申告は不要・住民税の申告は必要', () => {
    const r = extraTax(salaryOnly(5_000_000), 150_000);
    expect(r.hantei.incomeTax).toBe('notRequired');
    expect(r.hantei.reasons).toContain('salary-other-income-under-200k');
    expect(r.hantei.residentTax).toBe('required');
  });

  it('医療費控除などで確定申告をするなら、20万円以下でも含める旨の注記が出る', () => {
    const r = extraTax({ ...salaryOnly(5_000_000), filingForRefund: true }, 150_000);
    expect(r.hantei.incomeTax).toBe('notRequiredButRefund');
    expect(r.hantei.notes).toContain('refund-include-other-income');
  });

  it('雑所得が20万円を超えると所得税の確定申告が必要', () => {
    const r = extraTax(salaryOnly(5_000_000), 200_001);
    expect(r.hantei.incomeTax).toBe('required');
    expect(r.hantei.reasons).toContain('salary-other-income-over-200k');
  });

  it('ほかの雑所得と合わせて20万円を超えると必要（同じ雑所得の中で合計する）', () => {
    const r = extraTax({ ...salaryOnly(5_000_000), otherZatsu: 100_000 }, 150_000);
    expect(r.hantei.incomeTax).toBe('required');
  });

  it('公的年金等のみ（収入300万円・65歳以上）で雑所得15万円 → 121条3項で不要・住民税の申告は必要', () => {
    const r = extraTax({ ...DEFAULT_OTHER, salary: 0, pension: 3_000_000, age: 'over65' }, 150_000);
    expect(r.hantei.incomeTax).toBe('notRequired');
    expect(r.hantei.reasons).toContain('pension-under-4m');
    expect(r.hantei.residentTax).toBe('required');
  });
});

describe('4c. 手数料は1回ずつしか引かれない', () => {
  it('購入手数料1,000円は取得価額に、売却手数料1,000円は必要経費に', () => {
    // 2BTC を 2,000,000円（手数料1,000円）で買い、2BTC を 2,500,000円（手数料1,000円）で売る
    for (const m of ['total', 'moving'] as Method[]) {
      const r = cryptoIncome([coin('BTC', [t('2026-02-01', 'buy', '2', 2_000_000, 1_000), t('2026-08-01', 'sell', '2', 2_500_000, 1_000)])], m);
      expect(r.cost).toBe(2_001_000);
      expect(r.fees).toBe(1_000);
      expect(r.income).toBe(498_000);
    }
  });
});

describe('5. 雑所得が赤字', () => {
  it('税額の増加は0で、繰り越せない旨の印が立つ', () => {
    const c = cryptoIncome([coin('BTC', [t('2026-01-10', 'buy', '1', 5_000_000), t('2026-12-10', 'sell', '1', 3_000_000)])], 'total');
    expect(c.income).toBe(-2_000_000);
    const r = extraTax(salaryOnly(5_000_000), c.income);
    expect(r.total).toBe(0);
    expect(r.loss).toBe(true);
    expect(r.zatsuWith).toBe(0);
  });

  it('ほかの雑所得とは相殺されて、税が減る（雑所得の中の通算）', () => {
    const r = extraTax({ ...salaryOnly(5_000_000), otherZatsu: 300_000 }, -100_000);
    expect(r.zatsuWith).toBe(200_000);
    expect(r.total).toBeLessThan(0);
  });

  it('給与など、ほかの所得とは相殺しない', () => {
    const r = extraTax(salaryOnly(5_000_000), -3_000_000);
    expect(r.with).toEqual(r.without);
  });

  it('年金と相殺される分を入れていないときは印が立つ', () => {
    const r = extraTax({ ...DEFAULT_OTHER, salary: 0, pension: 3_000_000, age: 'over65' }, -100_000);
    expect(r.pensionOffsetIgnored).toBe(true);
  });

  it('分離課税（見込み）の比較では赤字を3年繰り越せる額として返す', () => {
    expect(separateTaxEstimate(-2_000_000)).toMatchObject({ total: 0, loss: 2_000_000 });
  });
});

describe('6. 申告分離課税（見込み）', () => {
  it('20.315%：所得税15%・復興0.315%・住民税5%', () => {
    const s = separateTaxEstimate(300_000);
    expect(s).toMatchObject({ taxable: 300_000, incomeTax: 45_000, reconstruction: 945, resident: 15_000, total: 60_945 });
    // 1,000円未満は切り捨ててから掛ける
    expect(separateTaxEstimate(1_234_567).taxable).toBe(1_234_000);
  });

  it('見出しに「見込み」と確認日が出る', () => {
    const calc = readFileSync(fileURLToPath(new URL('../app/angoshisan-zeikin/Calculator.tsx', import.meta.url)), 'utf8');
    expect(calc).toContain('見込み');
    expect(calc).toContain('SEPARATE_TAX_CHECKED_AT');
    expect(SEPARATE_TAX_CHECKED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it(`SEPARATE_TAX_STATUS が「見込み」のまま ${SEPARATE_TAX_STATUS_DEADLINE} を過ぎたら落ちる（施行日の政令を確かめて直す）`, () => {
    const today = new Date().toISOString().slice(0, 10);
    if (SEPARATE_TAX_STATUS === '見込み') expect(today < SEPARATE_TAX_STATUS_DEADLINE).toBe(true);
  });
});

describe('7. 0.00000001 単位の売買を100行入れても原価は整数の円で決まる', () => {
  const trades = [t('2026-01-05', 'buy', '1', 3_333_333), ...Array.from({ length: 100 }, (_, i) => t(`2026-02-${String((i % 28) + 1).padStart(2, '0')}`, 'sell', '0.00000001', 1))];

  it.each(['total', 'moving'] as Method[])('%s：行の原価の合計＝銘柄の原価、原価＋年末の簿価＝取得価額の総額', (m) => {
    const r = cryptoIncome([coin('BTC', trades)], m);
    const c = r.coins[0];
    for (const l of c.lines) expect(Number.isInteger(l.cost)).toBe(true);
    expect(c.lines.reduce((s, l) => s + l.cost, 0)).toBe(c.cost);
    expect(c.cost + c.closingCost).toBe(3_333_333);
    expect(c.closingQty).toBe(100_000_000n - 100n);
  });

  it('総平均法は年の合計で1回だけ切り上げる（3,333,333円 × 0.000001 ＝ 3.33…円 → 4円）', () => {
    expect(cryptoIncome([coin('BTC', trades)], 'total').cost).toBe(4);
  });

  it(`1銘柄 ${MAX_ROWS} 行を超えたら誤りを返し、超えた分は計算しない`, () => {
    const many = Array.from({ length: MAX_ROWS + 1 }, () => t('2026-01-01', 'buy', '1', 1));
    const r = cryptoIncome([coin('BTC', many)], 'total');
    expect(r.coins[0].errors[0].kind).toBe('tooManyRows');
    expect(r.coins[0].acquiredQty).toBe(BigInt(MAX_ROWS) * 100_000_000n);
  });

  it('持っている以上に売ると誤りを返す', () => {
    const r = cryptoIncome([coin('BTC', [t('2026-01-01', 'buy', '1', 100), t('2026-01-02', 'sell', '2', 300)])], 'moving');
    expect(r.coins[0].errors[0]).toMatchObject({ kind: 'oversell', row: 1 });
  });

  it('数量の打ち間違い（1 買って 1.5 売る）は hasError が立つ（画面は結果を言い切らず「入力を確かめて」にする。#663 のレビュー）', () => {
    const r = cryptoIncome([coin('BTC', [t('2026-01-01', 'buy', '1', 2_000_000), t('2026-02-01', 'sell', '1.5', 1_500_000)])], 'total');
    expect(r.hasError).toBe(true);
    expect(r.coins[0].errors[0]).toMatchObject({ kind: 'oversell', row: 1 });
  });

  it('同じ名前の銘柄が2つあると、後ろの銘柄に誤りを返す（空欄どうしも同じ名前として扱う）', () => {
    const r = cryptoIncome([coin('BTC', [t('2026-01-01', 'buy', '1', 100)]), coin(' BTC ', [t('2026-01-01', 'buy', '1', 100)])], 'total');
    expect(r.hasError).toBe(true);
    expect(r.coins[0].errors).toEqual([]);
    expect(r.coins[1].errors[0].kind).toBe('duplicateName');
    expect(cryptoIncome([coin('BTC', []), coin('ETH', [])], 'total').hasError).toBe(false);
  });

  it('日付の順に並べ替えてから計算する（入力の順ではない）', () => {
    const r = cryptoIncome([coin('BTC', [t('2026-06-01', 'sell', '1', 1_500_000), t('2026-01-01', 'buy', '1', 1_000_000)])], 'moving');
    expect(r.hasError).toBe(false);
    expect(r.income).toBe(500_000);
  });
});

const page = readFileSync(fileURLToPath(new URL('../app/angoshisan-zeikin/page.tsx', import.meta.url)), 'utf8');
const calc = readFileSync(fileURLToPath(new URL('../app/angoshisan-zeikin/Calculator.tsx', import.meta.url)), 'utf8');

describe('8. 本文に民間の業者名・推奨・売買時期の助言が無い（learn/tests/compliance.test.ts と同じ語）', () => {
  const BANNED = [
    // 断定（learn の BANNED_ASSERTIONS）
    '必ず儲か',
    '確実に儲か',
    '絶対に儲か',
    '損はしません',
    '元本は保証',
    '元本保証です',
    '必ず値上がり',
    '確実に増えます',
    '間違いなく上がり',
    // 売買時期（learn の BANNED_TIMING）
    'いま買うべき',
    '今が買い時',
    '買い時です',
    '売り時です',
    '狙い目です',
    'おすすめ',
    // 民間の証券会社・暗号資産交換業者・銘柄の推奨
    'SBI',
    '楽天',
    'マネックス',
    'auカブコム',
    '松井証券',
    'GMO',
    'bitFlyer',
    'ビットフライヤー',
    'コインチェック',
    'Coincheck',
    'bitbank',
    'ビットバンク',
    'バイナンス',
    'Binance',
  ];
  it.each([
    ['page.tsx', page],
    ['Calculator.tsx', calc],
    ['registry の説明', tools.find((x) => x.slug === 'angoshisan-zeikin')!.description],
  ])('%s に禁止語が無い', (_name, src) => {
    for (const w of BANNED) expect(src.includes(w), `「${w}」がある`).toBe(false);
  });

  it('分離課税との比較の節に「得」「有利」「待つ」の語を使わない', () => {
    for (const src of [page, calc]) {
      const blocks = src.split('{/* separate-tax:start */}').slice(1).map((s) => s.split('{/* separate-tax:end */}')[0]);
      expect(blocks.length, '比較の節の目印が無い').toBeGreaterThan(0);
      for (const b of blocks) {
        const prose = b.replace(/<[^>]+>/g, ' ').replace(/所得|取得|納得/g, '');
        for (const w of ['得', '有利', '待つ', '待ち']) expect(prose.includes(w), `比較の節に「${w}」がある`).toBe(false);
      }
    }
  });
});

describe('9. related に wip / preview のツールが出ない', () => {
  it('registry の related には wip の shotokuzei-keisan を書いてあるが、出すときは公開済みだけ', () => {
    const self = tools.find((x) => x.slug === 'angoshisan-zeikin')!;
    expect(self.related).toContain('shotokuzei-keisan');
    const picked = pickRelatedTools('angoshisan-zeikin');
    expect(picked.length).toBeGreaterThan(0);
    for (const e of picked) expect(e.tool.stage).toBe('public');
    expect(picked.some((e) => e.tool.slug === 'shotokuzei-keisan')).toBe(tools.find((x) => x.slug === 'shotokuzei-keisan')!.stage === 'public');
  });

  it('入力は送信しない：ページにクエリの共有・fetch を持たない', () => {
    expect(calc).not.toMatch(/fetch\(|useSearchParams|location\.search/);
  });
});
