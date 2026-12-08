/**
 * 子ども・子育て支援金 計算ロジック
 *
 * 一次情報:
 * - こども家庭庁「子ども・子育て支援金制度について」
 *   https://www.cfa.go.jp/policies/kodomokosodateshienkinseido
 * - 2026年度（令和8年度）の支援金率は全国一律 0.23%（被用者保険）・労使折半
 * - 2027年度は総額8,000億円計画にもとづく見込み値、2028年度は政府試算 0.4%
 *
 * 標準報酬月額の等級表は lib/shaho-grades.ts に移した（支援金・傷病手当金・働き損の
 * 3つのツールが同じ表を使うため）。ここからの再エクスポートは残してあるので、
 * `@/lib/kosodate-shienkin` から GRADES / standardMonthly を import しても従来どおり動く。
 *
 * 【データ更新箇所】料率が確定・変更されたら FISCAL_YEARS を更新する。
 * 等級表は lib/shaho-grades.ts の GRADES
 *
 * **FISCAL_YEARS は lib/shaho-ryoritsu.ts の SHIENKIN_RATE（働き損・ふるさと納税・賞与の手取り）も参照している。**
 * あちらは手取りを出すので、`confirmedShienkinRateOn()` で**今日を含む年度**（4/1〜3/31）の
 * `確定` の率（無ければ直前の `確定` の率）を拾う。年度が始まる前に `確定` にしても、
 * 1〜3月の手取りは前の年度の率のまま（3月分の保険料までは前の年度の率で引かれるため）。
 * 「今日」は**ビルド日**（`buildDateInJapan()`。next.config.ts が `NEXT_PUBLIC_BUILD_DATE` として
 * クライアントのバンドルにも焼き込む）。ブラウザの時計では切り替わらないので、
 * プリレンダーの HTML と読み込み後の表示が食い違わない。4/1 以降にビルド・リリースして初めて切り替わる。
 *
 * ■ 年度の切り替え（docs/features/kosodate-shienkin-r9-rate.md）
 * - `確定` にするときは一次情報（こども家庭庁・厚生労働省など公的機関）の URL を `source` に、
 *   確認日を `checkedAt` に入れる。**`status` だけ書き換えない**（tests/kosodate-shienkin.test.ts が落とす）
 * - 年度が始まっても（`EXPECT_CONFIRMED_BY` の期日を過ぎても）`確定` でない年度があると
 *   tests/kosodate-shienkin.test.ts が落ちる。率が未公表なら期日を1か月まで延ばし、理由と確認日をコメントに書く
 */

import { GRADES, roundPremium, standardMonthly } from '@/lib/shaho-grades';

export { GRADES, roundPremium, standardMonthly };

export interface FiscalYearRate {
  fiscalYear: number;
  era: string;
  /** 支援金率（労使折半前）例: 0.0023 = 0.23% */
  rate: number;
  status: '確定' | '見込み' | '政府試算';
  note: string;
  /** 率の一次情報の URL（`確定` の年度は必須。公的機関のドメインに限る） */
  source?: string;
  /** source（または未公表であること）を確かめた日 'YYYY-MM-DD'（`確定` の年度は必須） */
  checkedAt?: string;
}

export const FISCAL_YEARS: FiscalYearRate[] = [
  {
    fiscalYear: 2026,
    era: '令和8年度',
    rate: 0.0023,
    status: '確定',
    note: '全国一律0.23%（被用者保険）。労使折半のため本人負担は0.115%。',
    source: 'https://www.cfa.go.jp/policies/kodomokosodateshienkinseido',
    checkedAt: '2026-12-07',
  },
  {
    fiscalYear: 2027,
    era: '令和9年度',
    rate: 0.003,
    status: '見込み',
    note: '支援金総額8,000億円（政府計画）にもとづく推計値。料率は未確定。',
    // 2026-12-07 時点で令和9年度の率は未公表（こども家庭庁の上の source のページに率の記載なし）
    source: 'https://www.cfa.go.jp/policies/kodomokosodateshienkinseido',
    checkedAt: '2026-12-07',
  },
  {
    fiscalYear: 2028,
    era: '令和10年度',
    rate: 0.004,
    status: '政府試算',
    note: 'こども家庭庁の試算資料にもとづく想定値（0.4%・本人負担0.2%）。',
  },
];

/**
 * 【データ更新箇所】その年度が `確定` になっているべき期日（'YYYY-MM-DD'）。
 * 書いていない年度は、その年度の4月1日（`${fiscalYear}-04-01`）。
 *
 * 4/1 になっても率が公表されていないときだけ、ここで期日を延ばす。
 * **1回につき1か月まで**で、同じ行のコメントに理由（「2027-04-01 時点で未公表。◯◯の資料を確認」）と確認日を書く。
 */
export const EXPECT_CONFIRMED_BY: Readonly<Record<number, string>> = {};

/** その年度が `確定` になっているべき期日 */
export function expectConfirmedBy(fiscalYear: number): string {
  return EXPECT_CONFIRMED_BY[fiscalYear] ?? `${fiscalYear}-04-01`;
}

/** 'YYYY-MM-DD' の属する年度（4月始まり） */
export function fiscalYearOf(ymd: string): number {
  const [y, m] = ymd.split('-').map(Number);
  return m >= 4 ? y : y - 1;
}

/** 日本時間の今日（'YYYY-MM-DD'） */
export function todayInJapan(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * ビルド日（日本時間 'YYYY-MM-DD'）。next.config.ts が `NEXT_PUBLIC_BUILD_DATE` に入れ、
 * Next.js がクライアントのバンドルにも文字列として埋め込む。サーバー（プリレンダー）と
 * ブラウザで同じ値になるので、年度の選び方がブラウザの時計に左右されない。
 * テストなど Next.js を通らないときは、実行した日の日付。
 */
export function buildDateInJapan(env: string | undefined = process.env.NEXT_PUBLIC_BUILD_DATE): string {
  return env && /^\d{4}-\d{2}-\d{2}$/.test(env) ? env : todayInJapan();
}

/**
 * `date` を含む年度（4/1〜3/31）の `確定` の支援金率（労使折半前）。
 * その年度が `確定` でなければ、直前の `確定` の年度の率。
 * 制度が始まる前（FISCAL_YEARS の最初の年度より前）は0。
 */
export function confirmedShienkinRateOn(
  date: string,
  years: readonly FiscalYearRate[] = FISCAL_YEARS,
): number {
  const confirmed = years.filter((y) => y.status === '確定');
  if (confirmed.length === 0) {
    // 確定値が1つも無い形に FISCAL_YEARS が変わったら、黙って0にせず気づけるようにする
    throw new Error('kosodate-shienkin の FISCAL_YEARS に確定した支援金率がありません');
  }
  const fy = fiscalYearOf(date);
  const upTo = confirmed.filter((y) => y.fiscalYear <= fy);
  if (upTo.length === 0) return 0;
  return upTo.reduce((a, b) => (b.fiscalYear > a.fiscalYear ? b : a)).rate;
}

/** '2026-12-07' → '2026年12月7日' */
function ymdJa(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${y}年${m}月${d}日`;
}

/** `見込み` の年度が始まっているのに、率がまだ公表されていない（確定していない）か */
export function isStartedButUnpublished(y: FiscalYearRate, today: string = buildDateInJapan()): boolean {
  return y.status === '見込み' && today >= `${y.fiscalYear}-04-01`;
}

/**
 * 画面に出す note。`見込み` の年度が始まっているのに率が未公表なら、
 * 頭に「年度は始まっていますが、率はまだ公表されていません（◯月◯日確認）」を付ける。
 */
export function noteFor(y: FiscalYearRate, today: string = buildDateInJapan()): string {
  if (isStartedButUnpublished(y, today)) {
    const checked = y.checkedAt ? `（${ymdJa(y.checkedAt)}確認）` : '';
    return `年度は始まっていますが、率はまだ公表されていません${checked}。${y.note}`;
  }
  return y.note;
}

/** 標準賞与額の年度上限（健康保険と同じ573万円） */
export const BONUS_CAP_YEARLY = 5_730_000;

export interface ShienkinResult {
  fiscalYear: number;
  era: string;
  status: FiscalYearRate['status'];
  note: string;
  /** 見込みの年度が始まっているのに率が未公表か（true なら note を画面に出す） */
  unpublished: boolean;
  /** 支援金率（%表記の数値 例: 0.23） */
  ratePercent: number;
  /** 算定に使った標準報酬月額 */
  standardMonthly: number;
  /** 毎月の本人負担額（円） */
  monthly: number;
  /** 年間賞与からの本人負担額（円） */
  bonus: number;
  /** 年間合計（円） */
  yearly: number;
}

/**
 * 本人負担額を年度ごとに計算する
 * @param monthlyIncome 月収（額面・円）
 * @param bonusYearly   年間賞与（額面・円）
 * @param today         note の組み立てに使う日付（'YYYY-MM-DD'。既定はビルド日）
 */
export function calcShienkin(
  monthlyIncome: number,
  bonusYearly = 0,
  today: string = buildDateInJapan(),
): ShienkinResult[] {
  const std = standardMonthly(Math.max(0, monthlyIncome));
  // 標準賞与額: 1,000円未満切り捨て・年度累計573万円上限
  const stdBonus = Math.min(
    Math.floor(Math.max(0, bonusYearly) / 1000) * 1000,
    BONUS_CAP_YEARLY
  );
  return FISCAL_YEARS.map((y) => {
    const monthly = roundPremium((std * y.rate) / 2);
    const bonus = roundPremium((stdBonus * y.rate) / 2);
    return {
      fiscalYear: y.fiscalYear,
      era: y.era,
      status: y.status,
      note: noteFor(y, today),
      unpublished: isStartedButUnpublished(y, today),
      ratePercent: y.rate * 100,
      standardMonthly: std,
      monthly,
      bonus,
      yearly: monthly * 12 + bonus,
    };
  });
}
