/**
 * 国民年金保険料の前納 計算機の本文の表。
 *
 * 本文に額を手で書くと、`PUBLISHED_ZENNO`（lib/kokunen-zenno.ts）を年1回更新したときに本文だけ古くなるので、
 * ここで lib のデータから組み立てる（docs/features/thin-tool-content.md）。
 */
import { fiscalYearOf } from '@/lib/kokunen-ikuji-menjo';
import { addMonths, PUBLISHED_ZENNO, zennoBlock } from '@/lib/kokunen-zenno';

/** 表に出す年度（公表表のうち最新の年度） */
export const PUBLISHED_FY = Math.max(...PUBLISHED_ZENNO.map((r) => fiscalYearOf(r.start)));

const KIND_LABEL: Record<number, string> = { 24: '2年前納', 12: '1年前納', 6: '6か月前納' };

export const PUBLISHED_ROWS = PUBLISHED_ZENNO.filter((r) => fiscalYearOf(r.start) === PUBLISHED_FY).map((r) => {
  const end = addMonths(r.start, r.months - 1);
  return {
    label: KIND_LABEL[r.months] ?? `${r.months}か月前納`,
    account: r.account,
    cash: r.cash,
    regular: zennoBlock('2y', r.start, end, 'account').regular,
  };
});
