/**
 * 計算結果の直下の「この条件で次を計算する」の引き継ぎ（クエリの名前・読み書き・対応表）。
 *
 * 仕様: docs/features/result-handoff-next-step.md
 *
 * - 送る側は `nextStepLinks(from, values)` で、結果の直下に置くリンク（1〜2本）を作る
 * - 受ける側はマウント後に `window.location.search` を `parseNextStepQuery(search, slug)` で読む
 *   （`useSearchParams` は静的エクスポートで CSR 化を招くので使わない）
 * - 計測（`lib/analytics.ts` の `PRIVATE_QUERY_PARAMS`）は `privateQueryParamsForHandoff()` から
 *   作るので、ここに受け側を1行足せば GA4 の `page_location` からも自動で外れる
 *
 * 単位はすべて円。画面が万円のツールは受け側で換算する。
 * 行き先を受け取るパラメータ（`next`・`url` など）は作らない。行き先はこの表の slug だけ
 * （オープンリダイレクトにしないため）。
 *
 * 既存の引き継ぎ（`?due=&babies=`・`?life=`・`juminzei-keisan` の `parseQuery()`）は書き換えない。
 * `juminzei-keisan` は同じ名前・同じ意味（円・`R8`/`R9`・`1`/`0`）なので、ここからも渡せる。
 * 関数名は `lib/shussan-yoteibi.ts` の `parseHandoffQuery()` と重ねない。
 *
 * このファイルは registry を import しない（`lib/analytics.ts` から読まれるため軽く保つ）。
 * 公開中かどうかの判定は呼び出し側から `isPublic` で渡す。
 */

/** 引き継ぎで使うクエリの名前 */
export const HANDOFF_KEYS = ['salary', 'pension', 'income', 'over65', 'nendo'] as const;
export type HandoffKey = (typeof HANDOFF_KEYS)[number];

/** 年度（住民税）。`juminzei-hikazei` / `juminzei-keisan` と同じ表記 */
export type HandoffNendo = 'R8' | 'R9';

/** 引き継ぐ値。金額は円の整数 */
export interface HandoffValues {
  /** 給与収入（年額・円） */
  salary?: number;
  /** 公的年金等の収入（年額・円） */
  pension?: number;
  /** 給与以外の所得（円） */
  income?: number;
  /** 65歳以上か */
  over65?: boolean;
  /** 年度 */
  nendo?: HandoffNendo;
}

/** 受け付ける金額の上限（1億円）。`juminzei-keisan` の `MAX_YEN` と同じ */
export const HANDOFF_MAX_YEN = 100_000_000;

/**
 * 受け側の slug → 受け取るキー。
 *
 * `juminzei-keisan` は既存の `parseQuery()` で読む（ここでは計測から外すためだけに載せる）。
 * `nenkin-shien-kyufukin` は65歳かどうかを生年月日から出すので `over65` は受け取らない。
 */
export const HANDOFF_RECEIVERS: Readonly<Record<string, readonly HandoffKey[]>> = {
  'tedori-keisan': ['salary'],
  'furusato-nozei': ['salary'],
  'nenshu-kabe': ['salary'],
  'juminzei-hikazei': ['nendo', 'salary', 'pension', 'over65'],
  'nenkin-shien-kyufukin': ['pension'],
  'juminzei-keisan': ['nendo', 'salary', 'pension', 'over65'],
};

/** 送る側から次のツールへの1本 */
export interface NextStepRoute {
  /** 次のツールの slug */
  to: string;
  /** 渡すキー（すべてそろったときだけリンクを出す） */
  keys: readonly HandoffKey[];
  /** カードの文言。誰の・どの数字かを名指しする */
  label: (v: Required<HandoffValues>) => string;
}

/** 円 → 「600万円」「612.5万円」（カードの文言用） */
export function formatMan(yen: number): string {
  const man = Math.round(yen / 1_000) / 10;
  return `${man.toLocaleString('ja-JP')}万円`;
}

/**
 * 送る側の slug → 次のツール（第1陣。1〜2本まで）。
 * 次のツールが `public` でないものは `nextStepLinks()` が落とす。
 */
export const NEXT_STEP_ROUTES: Readonly<Record<string, readonly NextStepRoute[]>> = {
  'yoikuhi-keisan': [
    {
      to: 'tedori-keisan',
      keys: ['salary'],
      label: (v) => `義務者（支払う側）の年収 ${formatMan(v.salary)} で手取りを見る`,
    },
  ],
  'juminzei-hikazei': [
    {
      to: 'nenkin-shien-kyufukin',
      keys: ['pension'],
      label: (v) => `年金 ${formatMan(v.pension)} で年金生活者支援給付金を見る`,
    },
    {
      to: 'juminzei-keisan',
      keys: ['nendo', 'salary', 'pension', 'over65'],
      label: () => 'この収入で住民税がいくらかかるか見る',
    },
  ],
  'nenkin-gensen': [
    {
      to: 'juminzei-hikazei',
      keys: ['pension', 'over65'],
      label: (v) => `年金 ${formatMan(v.pension)} で住民税が非課税か見る`,
    },
  ],
  'kosodate-shienkin': [
    {
      to: 'tedori-keisan',
      keys: ['salary'],
      label: (v) => `年収 ${formatMan(v.salary)} で手取りを見る`,
    },
    {
      to: 'furusato-nozei',
      keys: ['salary'],
      label: (v) => `年収 ${formatMan(v.salary)} でふるさと納税の上限を見る`,
    },
  ],
  'furusato-nozei': [
    {
      to: 'tedori-keisan',
      keys: ['salary'],
      label: (v) => `年収 ${formatMan(v.salary)} で手取りを見る`,
    },
    {
      to: 'nenshu-kabe',
      keys: ['salary'],
      label: (v) => `年収 ${formatMan(v.salary)} で年収の壁を見る`,
    },
  ],
};

/** 1本あたりの上限。下部の関連ツールと役割を分けるため3本以上にしない */
export const NEXT_STEP_MAX = 2;

/** 結果の直下に出すリンク1本 */
export interface NextStepLink {
  to: string;
  label: string;
  /** `/{to}/?salary=…`（basePath なし。next/link にそのまま渡す） */
  href: string;
}

/** 金額を円の整数に丸める（0〜1億円） */
function clampYen(n: number): number {
  return Math.min(HANDOFF_MAX_YEN, Math.max(0, Math.floor(n)));
}

/**
 * 値をクエリにする。`keys` に挙げたものだけを載せる（先頭の `?` つき。何も無ければ空文字）。
 * 金額は円の整数、`over65` は `1`/`0`。
 */
export function buildNextStepQuery(values: HandoffValues, keys: readonly HandoffKey[]): string {
  const q = new URLSearchParams();
  for (const key of keys) {
    const v = values[key];
    if (v === undefined) continue;
    if (key === 'over65') q.set(key, v ? '1' : '0');
    else if (key === 'nendo') q.set(key, String(v));
    else if (typeof v === 'number' && Number.isFinite(v)) q.set(key, String(clampYen(v)));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

/**
 * クエリを読む。**読めない値は黙って捨てる**（受け側は既定値のまま動く）。
 * 規則は `juminzei-keisan` の `parseQuery()` と同じ：有限・0以上1億円以下・整数に切り捨て。
 *
 * @param search `window.location.search`（先頭の `?` はあってもなくてもよい）
 * @param receiver 受け側の slug。その受け側が受け取るキーだけを読む
 */
export function parseNextStepQuery(search: string, receiver: string): HandoffValues {
  const keys = HANDOFF_RECEIVERS[receiver] ?? [];
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const out: HandoffValues = {};
  for (const key of keys) {
    const raw = q.get(key);
    if (raw === null || raw.trim() === '') continue;
    if (key === 'nendo') {
      if (raw === 'R8' || raw === 'R9') out.nendo = raw;
    } else if (key === 'over65') {
      if (raw === '1') out.over65 = true;
      if (raw === '0') out.over65 = false;
    } else {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0 && n <= HANDOFF_MAX_YEN) out[key] = Math.floor(n);
    }
  }
  return out;
}

/** 読めた値が1つでもあるか（受け側が `handoff_open` を送るかどうか） */
export function hasHandoffValues(values: HandoffValues): boolean {
  return Object.values(values).some((v) => v !== undefined);
}

/** 円 → 万円の入力欄の文字列（`6000000` → `'600'`、`6125000` → `'612.5'`） */
export function yenToManInput(yen: number): string {
  return String(yen / 10_000);
}

/**
 * 結果の直下に出すリンクを作る。
 *
 * @param from 送る側の slug
 * @param values 引き継ぐ値。**結果がまだ出ていないときは null**（何も出さない）
 * @param isPublic 次のツールが公開中か（`publicTools` を通す。`lib/registry.ts` の `isPublicTool`）
 * @param only 送る側の状態で出す先を絞るとき（例：年金だけの人にだけ支援給付金を出す）
 */
export function nextStepLinks(
  from: string,
  values: HandoffValues | null,
  isPublic: (slug: string) => boolean,
  only?: readonly string[],
): NextStepLink[] {
  if (!values) return [];
  const routes = NEXT_STEP_ROUTES[from] ?? [];
  const out: NextStepLink[] = [];
  for (const r of routes) {
    if (only && !only.includes(r.to)) continue;
    if (r.to === from || !isPublic(r.to)) continue;
    if (!r.keys.every((k) => values[k] !== undefined)) continue;
    const query = buildNextStepQuery(values, r.keys);
    out.push({ to: r.to, label: r.label(values as Required<HandoffValues>), href: `/${r.to}/${query}` });
    if (out.length >= NEXT_STEP_MAX) break;
  }
  return out;
}

/**
 * GA4 の `page_location` から外すクエリ（パス → 名前）。受け側ごとに3通りの書き方を作る。
 * `lib/analytics.ts` の `PRIVATE_QUERY_PARAMS` に混ぜる。
 */
export function privateQueryParamsForHandoff(): Record<string, readonly string[]> {
  const out: Record<string, readonly string[]> = {};
  for (const slug of Object.keys(HANDOFF_RECEIVERS)) {
    for (const path of [`/tools/${slug}/`, `/tools/${slug}`, `/tools/${slug}/index.html`]) {
      out[path] = HANDOFF_KEYS;
    }
  }
  return out;
}

/** 養育費 → 手取り：義務者が給与所得者で、年収が入っているときだけ（事業所得は手取り計算機の前提外） */
export function yoikuhiNextStepValues(
  obligorKind: 'salary' | 'business',
  obligorIncomeYen: number,
): HandoffValues | null {
  if (obligorKind !== 'salary' || !(obligorIncomeYen > 0)) return null;
  return { salary: obligorIncomeYen };
}

/** 子ども・子育て支援金 → 年収（月収×12＋年間賞与）。月収が無ければ出さない */
export function shienkinNextStepValues(monthlyYen: number, bonusYen: number): HandoffValues | null {
  if (!(monthlyYen > 0)) return null;
  return { salary: monthlyYen * 12 + Math.max(0, bonusYen) };
}

/**
 * 住民税非課税 → 次のツールのうち、いまの結果で出してよいもの。
 * 支援給付金は65歳以上・給与なし・年金ありの人だけ、住民税の計算は課税になる人だけ。
 */
export function juminzeiHikazeiNextTargets(
  v: { salary: number; pension: number; over65: boolean },
  taxed: boolean,
): string[] {
  const out: string[] = [];
  if (v.over65 && v.salary === 0 && v.pension > 0) out.push('nenkin-shien-kyufukin');
  if (taxed) out.push('juminzei-keisan');
  return out;
}
