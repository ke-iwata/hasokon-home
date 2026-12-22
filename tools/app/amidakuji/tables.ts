import { BIAS_TRIALS, biasTable, type BiasRow } from '@/lib/amidakuji';

/**
 * 本文の「横線の偏り」の表。lib の素朴な作り方を固定の種で回して作る
 * （本文に数字を手で書かないため。docs/features/thin-tool-content.md）。
 * 仕様書の数字（起票時の Python の値）は目安で、食い違ったらこちらを正とする。
 */
export const BIAS_TABLE: BiasRow[] = biasTable();

export { BIAS_TRIALS };

/** 0.4441 → 「44.4%」 */
export function percent(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

export function biasFor(n: number, rows: number): BiasRow {
  const row = BIAS_TABLE.find((r) => r.n === n && r.rows === rows);
  if (!row) throw new Error(`偏りの表に ${n} 人・${rows} 段の行がありません`);
  return row;
}
