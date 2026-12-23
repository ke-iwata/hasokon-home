/**
 * 国民健康保険料 計算機の本文の早見表（行データ）。
 *
 * 仕様: docs/features/kokuho-hokenryo-keisan.md（出し方：見出しの柱）
 *
 * 本文に額を手で書くと料率を更新したときに本文だけ古くなるので、必ず lib/kokuho.ts から作る
 * （docs/features/thin-tool-content.md）。
 */

import { KOKUHO_TABLES, keigenLines, kokuhoHousehold, type MemberInput } from '@/lib/kokuho';

export const T = KOKUHO_TABLES[KOKUHO_TABLES.length - 1];

/** 軽減の線の早見表：世帯の加入者の人数 × 7/5/2割（給与所得者等が1人以下の世帯） */
export const KEIGEN_ROWS = [1, 2, 3, 4, 5].map((members) => ({ members, lines: keigenLines(T, members, 1) }));

const single = (over: Partial<MemberInput>): MemberInput => ({
  ageBand: 'adult',
  salary: 0,
  pension: 0,
  other: 0,
  involuntary: false,
  ...over,
});

/** 年収別の年額：単身・給与収入だけ（令和8年度・前年＝令和7年分の給与） */
export const SALARY_ROWS = [1_000_000, 2_000_000, 3_000_000, 4_000_000, 5_000_000, 7_000_000, 10_000_000].map(
  (salary) => {
    const young = kokuhoHousehold({ fiscalYear: T.fiscalYear, table: T, members: [single({ salary })] });
    const kaigo = kokuhoHousehold({
      fiscalYear: T.fiscalYear,
      table: T,
      members: [single({ salary, ageBand: 'kaigo' })],
    });
    return { salary, young: young.total, kaigo: kaigo.total, tenths: young.keigen.tenths };
  },
);
