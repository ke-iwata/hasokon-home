import { describe, expect, it } from 'vitest';
import {
  ELECTRONIC_THRESHOLD,
  FUDOSAN_THRESHOLDS,
  HOSHU_CATEGORIES,
  MINASHI_PAPER_OK,
  PRIMARY_SOURCE_CHECKED,
  SUBMISSION_YEARS,
  baseCountHint,
  baseCountLabel,
  docAppliesTo,
  isOverThreshold,
  judge,
  methodFromBase,
  submissionFor,
  usualDeadline,
  type DocInput,
  type HoteiInput,
} from '@/lib/hotei-chosho';
import { tools } from '@/lib/registry';

/**
 * 法定調書の提出 判定のテスト。
 * 仕様: docs/features/hotei-chosho-teishutsu-hantei.md
 */

const CTX = submissionFor('2026-12-10');
const count = (n: number) => ({ kind: 'count', n }) as const;

describe('今回の提出（提出年・基準年・期限）', () => {
  it('2026-12-10 は 2027年提出（令和8年分）・基準年 2025年・期限 2027-02-01', () => {
    expect(CTX).toMatchObject({
      submitYear: 2027,
      baseYear: 2025,
      bunLabel: '令和8年分',
      baseBunLabel: '令和6年分',
      deadline: '2027-02-01',
      confirmed: true,
    });
    expect(CTX.daysLeft).toBe(53);
  });

  it('期限の当日は 0日、まだ 2027年提出', () => {
    const c = submissionFor('2027-02-01');
    expect(c.submitYear).toBe(2027);
    expect(c.daysLeft).toBe(0);
  });

  it('期限を過ぎたら 2028年提出（令和9年分・基準年 2026年）に切り替わり、旧年の期限も日数も出さない', () => {
    for (const today of ['2027-02-02', '2027-06-30', '2027-12-31', '2028-01-20']) {
      const c = submissionFor(today);
      expect(c.submitYear).toBe(2028);
      expect(c.baseYear).toBe(2026);
      expect(c.bunLabel).toBe('令和9年分');
      expect(c.baseBunLabel).toBe('令和7年分');
      expect(c.deadline).toBeNull();
      expect(c.daysLeft).toBeNull();
      expect(c.confirmed).toBe(false);
    }
  });

  it('更新を2年忘れても、古い年を「今回」として出さない', () => {
    expect(submissionFor('2028-03-01').submitYear).toBe(2029);
    expect(submissionFor('2028-03-01').deadline).toBeNull();
  });

  it('定数の期限は「1/31。土日なら翌月曜」に合っている（2027-01-31 は日曜）', () => {
    for (const s of SUBMISSION_YEARS) expect(s.deadline).toBe(usualDeadline(s.submitYear));
    expect(usualDeadline(2027)).toBe('2027-02-01');
    expect(usualDeadline(2026)).toBe('2026-02-02'); // 2026-01-31 は土曜
    expect(usualDeadline(2028)).toBe('2028-01-31'); // 月曜
  });

  it('基準年の欄のラベルは仕様書の文言どおり（令和7年分ではないと書く）', () => {
    expect(baseCountLabel(CTX)).toBe('2025年（令和7年）1〜12月に税務署へ提出すべきだった枚数');
    expect(baseCountHint(CTX)).toBe(
      '主に令和6年分として2025年1月に出したもの。2026年1月に出した令和7年分ではありません',
    );
  });
});

describe('電子提出の判定（基準年の枚数・種類ごと）', () => {
  it('しきい値は 30枚以上', () => {
    expect(ELECTRONIC_THRESHOLD).toBe(30);
    expect(methodFromBase(count(29))).toBe('paper');
    expect(methodFromBase(count(30))).toBe('electronic');
    expect(methodFromBase(count(31))).toBe('electronic');
    expect(methodFromBase(count(1))).toBe('paper');
  });

  it('0枚・提出が無かった → 義務なし／わからない → 保留', () => {
    expect(methodFromBase({ kind: 'none' })).toBe('paper');
    expect(methodFromBase({ kind: 'unknown' })).toBe('pending');
  });

  it('手引の例：源泉徴収票 40枚・報酬の支払調書 15枚 → 給与支払報告書は電子、報酬の支払調書は紙でもよい', () => {
    const r = judge(
      {
        payer: 'corporation',
        docs: {
          kyuyo: { base: count(40), count: 0, reportMethod: 'electronic' },
          hoshu: { base: count(15), count: 12 },
        },
      },
      CTX,
    );
    const kyuyo = r.docs.find((d) => d.doc === 'kyuyo');
    const hoshu = r.docs.find((d) => d.doc === 'hoshu');
    expect(kyuyo?.submit).toBe(false);
    expect(kyuyo?.localReport?.method).toBe('electronic');
    expect(hoshu).toMatchObject({ submit: true, count: 12, method: 'paper' });
    expect(hoshu?.reason).toContain('15枚 < 30枚');
    expect(r.summaryTableNeeded).toBe(true);
  });

  it('合計の枚数ではなく種類ごと（20枚＋20枚でもどちらも紙でもよい）', () => {
    const r = judge(
      {
        payer: 'corporation',
        docs: { taishoku: { base: count(20), count: 3 }, hoshu: { base: count(20), count: 25 } },
      },
      CTX,
    );
    expect(r.docs.map((d) => d.method)).toEqual(['paper', 'paper']);
  });

  it('今回の枚数が30枚以上でも、基準年の枚数で決まる（基準年に提出が無ければ義務なし）', () => {
    const r = judge({ payer: 'corporation', docs: { hoshu: { base: { kind: 'none' }, count: 45 } } }, CTX);
    expect(r.docs[0]).toMatchObject({ submit: true, count: 45, method: 'paper' });
    expect(r.notes).toContain('baseNone');
  });

  it('基準年 0枚の入力は「提出が無かった」と同じに扱う', () => {
    const r = judge({ payer: 'corporation', docs: { hoshu: { base: count(0), count: 3 } } }, CTX);
    expect(r.docs[0].method).toBe('paper');
    expect(r.notes).toContain('baseNone');
  });

  it('わからない → 保留にして数え方を案内する', () => {
    const r = judge({ payer: 'corporation', docs: { hoshu: { base: { kind: 'unknown' }, count: 3 } } }, CTX);
    expect(r.docs[0].method).toBe('pending');
    expect(r.notes).toContain('baseUnknown');
  });

  it('FAQ の例：2025年に紙で28枚 → 2027年提出は紙でもよい（2026年1月の35枚は使わない）', () => {
    const r = judge({ payer: 'corporation', docs: { kyuyo: { base: count(28), count: 0, reportMethod: 'paper' } } }, CTX);
    expect(r.docs[0].localReport).toMatchObject({ method: 'paper', paperConflict: false });
  });
});

describe('給与所得の源泉徴収票（みなし提出）', () => {
  it('一次資料の照合結果：紙で出してもみなし提出が効く', () => {
    expect(MINASHI_PAPER_OK).toBe(true);
  });

  for (const reportMethod of ['electronic', 'paper', 'undecided'] as const) {
    it(`給与支払報告書を ${reportMethod} で出す → 税務署には出さなくてよい`, () => {
      const r = judge({ payer: 'corporation', docs: { kyuyo: { base: count(10), count: 0, reportMethod } } }, CTX);
      expect(r.docs[0]).toMatchObject({ submit: false, count: 0, conclusion: '税務署には出さなくてよい' });
      expect(r.docs[0].reason).toContain('みなし');
    });
  }

  it('出すものが給与所得の源泉徴収票だけ → 合計表も要らない', () => {
    const r = judge({ payer: 'individual', docs: { kyuyo: { base: count(5), count: 0, reportMethod: 'electronic' } } }, CTX);
    expect(r.summaryTableNeeded).toBe(false);
    expect(r.summaryTableReason).toContain('給与所得の源泉徴収票だけ');
  });

  it('紙で出すつもりでも、基準年が30枚以上なら給与支払報告書は電子が必要（食い違いを知らせる）', () => {
    const r = judge({ payer: 'corporation', docs: { kyuyo: { base: count(30), count: 0, reportMethod: 'paper' } } }, CTX);
    expect(r.docs[0].localReport).toMatchObject({ method: 'electronic', paperConflict: true });
    expect(r.notes).toContain('paperInvalid');
    expect(r.notes).not.toContain('eltaxError');
  });

  it('給与があれば一元化機能の終了を、eLTAX で出すなら送信エラーの注意を出す', () => {
    const r = judge({ payer: 'corporation', docs: { kyuyo: { base: count(5), count: 0, reportMethod: 'electronic' } } }, CTX);
    expect(r.notes).toEqual(expect.arrayContaining(['ichigenka', 'eltaxError', 'myNumber']));
    expect(r.notes).not.toContain('paperInvalid');
  });
});

describe('退職所得・報酬・不動産', () => {
  it('退職所得の源泉徴収票は令和8年分から居住者分をすべて出す', () => {
    const r = judge({ payer: 'corporation', docs: { taishoku: { base: count(2), count: 1 } } }, CTX);
    expect(r.docs[0]).toMatchObject({ submit: true, count: 1, method: 'paper' });
    expect(r.docs[0].reason).toContain('令和8年分から、居住者の分はすべて');
  });

  it('基準を超える支払先が0人なら出さなくてよい・合計表も要らない', () => {
    const r = judge({ payer: 'corporation', docs: { hoshu: { base: count(40), count: 0 } } }, CTX);
    expect(r.docs[0]).toMatchObject({ submit: false, method: null, conclusion: '出さなくてよい' });
    expect(r.summaryTableNeeded).toBe(false);
    expect(r.notes).not.toContain('paperInvalid');
  });

  it('30枚以上の種類を出す → e-Tax 等が必要・紙は提出にならない注意', () => {
    const r = judge({ payer: 'corporation', docs: { hoshu: { base: count(31), count: 33 } } }, CTX);
    expect(r.docs[0]).toMatchObject({ method: 'electronic', conclusion: '33枚・e-Tax 等が必要' });
    expect(r.notes).toContain('paperInvalid');
  });

  it('不動産の3種は法人と不動産業者である個人だけ', () => {
    for (const doc of ['fudosanShiyo', 'fudosanJoto', 'fudosanAssen'] as const) {
      expect(docAppliesTo(doc, 'corporation')).toBe(true);
      expect(docAppliesTo(doc, 'realEstateDealer')).toBe(true);
      expect(docAppliesTo(doc, 'individual')).toBe(false);
    }
    expect(docAppliesTo('hoshu', 'individual')).toBe(true);
    const r = judge({ payer: 'individual', docs: { fudosanShiyo: { base: count(3), count: 2 } } }, CTX);
    expect(r.docs[0].submit).toBe(false);
  });

  it('金額基準は「超」：15万円ちょうどは入らず、15万1円は入る', () => {
    expect(FUDOSAN_THRESHOLDS.fudosanShiyo).toBe(150_000);
    expect(FUDOSAN_THRESHOLDS.fudosanAssen).toBe(150_000);
    expect(FUDOSAN_THRESHOLDS.fudosanJoto).toBe(1_000_000);
    expect(isOverThreshold(150_000, FUDOSAN_THRESHOLDS.fudosanShiyo)).toBe(false);
    expect(isOverThreshold(150_001, FUDOSAN_THRESHOLDS.fudosanShiyo)).toBe(true);
    expect(isOverThreshold(1_000_000, FUDOSAN_THRESHOLDS.fudosanJoto)).toBe(false);
    expect(isOverThreshold(1_000_001, FUDOSAN_THRESHOLDS.fudosanJoto)).toBe(true);
  });

  it('報酬の区分：原稿料・弁護士等は5万円超、外交員・ホステス等は50万円超、馬主の賞金は75万円超', () => {
    const t = Object.fromEntries(HOSHU_CATEGORIES.map((c) => [c.id, c.threshold]));
    expect(t).toMatchObject({ general: 50_000, gaiko: 500_000, hostess: 500_000, koukoku: 500_000, keiba: 750_000 });
    expect(isOverThreshold(50_000, t.general)).toBe(false);
    expect(isOverThreshold(50_001, t.general)).toBe(true);
  });

  it('負の数・小数・NaN は 0 以上の整数に丸める', () => {
    const bad: DocInput = { base: count(Number.NaN), count: -3 };
    const r = judge({ payer: 'corporation', docs: { hoshu: bad, taishoku: { base: count(29.9), count: 2.7 } } }, CTX);
    expect(r.docs.find((d) => d.doc === 'hoshu')?.submit).toBe(false);
    expect(r.docs.find((d) => d.doc === 'taishoku')).toMatchObject({ count: 2, method: 'paper' });
  });

  it('結果は DOC_KINDS の順（入れた順ではない）で、チェックした種類だけ', () => {
    const input: HoteiInput = {
      payer: 'corporation',
      docs: { sonota: { base: count(1), count: 1 }, kyuyo: { base: count(1), count: 0 } },
    };
    expect(judge(input, CTX).docs.map((d) => d.doc)).toEqual(['kyuyo', 'sonota']);
  });
});

describe('公開の前提', () => {
  it('一次資料で照合するまで public にしない', () => {
    const stage = tools.find((t) => t.slug === 'hotei-chosho')?.stage;
    expect(stage).toBeDefined();
    if (stage === 'public') expect(PRIMARY_SOURCE_CHECKED).toBe(true);
  });
});
