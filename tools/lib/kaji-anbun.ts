/**
 * 家事按分 計算機のロジック
 *
 * 仕様: docs/features/kaji-anbun-keisan.md
 *
 * 自宅兼事務所の家賃・電気代・通信費などを、費目ごとに「按分の基準」
 * （面積・面積×時間・時間・日数・使用量・直接入力）で事業割合を出し、
 * 経費にする額（円未満切り捨て）と事業主貸に回る額を並べる。
 *
 * - **割合の「相場」は持たない。** 根拠のない目安はそのまま使われ、調査で否認される原因になる
 * - **割合は丸めずに持つ。** 丸めるのは表示（小数1桁）だけ。経費額は丸めない割合で計算する
 * - **消費税の按分は計算しない**（課税事業者だけの話なので注記のみ。`SHOHIZEI_NOTE`）
 * - 「50% 以下は経費にできない」とは書かない（所得税基本通達 45-2 のただし書き）
 *
 * すべて純関数で、DOM・React には依存しない。
 */

import { HYOJI_SQM_PER_JO } from '@/lib/tsubo-heibei';

/* ===================================================================
   【データ更新箇所】
   通達の要件と、改正の適用年分。年ごとに変わる税率表は持たない。
   =================================================================== */

/** 根拠を確かめた日（出典の checkedAt） */
export const DATA_CHECKED_AT = '2026-12-17';

/**
 * 令和4年の所得税基本通達 45-2 の改正（50% 以下でも明らかに区分できれば、
 * 青色・白色を問わずその部分を算入できる扱い）が**適用される年分**。
 *
 * 2026-12-17 の実装時点で、国税庁の改正通達（前文・経過的取扱い）を原文で確かめられていない
 * （この環境から nta.go.jp が 503）。確かめられたら `'令和4年分'` のように入れる。
 * `null` の間は、画面に年分を書かない（推測で年分を断定しないため）。
 * **public にする前に埋めること**（仕様書の「確認項目 1」）。
 */
export const KAISEI_TEKIYO_NENBUN: string | null = null;

/** 「面積 × 時間」の分母の既定（1日 24 時間） */
export const DEFAULT_DAY_HOURS = 24;

/** 50% の線（これ以下の行に注記を出す） */
export const HALF_LINE = 0.5;

/** 初期状態の費目 */
export const DEFAULT_ROW_LABELS = ['家賃', '電気代', 'インターネット・スマホ'] as const;

/* ===================================================================
   型
   =================================================================== */

export type Basis = 'menseki' | 'menseki-jikan' | 'jikan' | 'nissu' | 'shiyoryo' | 'chokusetsu';

export const BASES: Basis[] = ['menseki', 'menseki-jikan', 'jikan', 'nissu', 'shiyoryo', 'chokusetsu'];

export const BASIS_LABEL: Record<Basis, string> = {
  menseki: '面積',
  'menseki-jikan': '面積 × 時間',
  jikan: '時間',
  nissu: '日数',
  shiyoryo: '使用量・距離',
  chokusetsu: '直接入力',
};

export type AreaUnit = 'sqm' | 'jo';

/** 「面積 × 時間」の分母。初版は 24 時間か自分で入力の2択 */
export type DayHoursMode = 'default' | 'custom';

/** 年額で入れるか、月額 × 12 で入れるか */
export type AmountMode = 'year' | 'month';

/**
 * 1行（1費目）の入力。数値は未入力なら undefined。
 * 基準ごとに使う項目だけを見る（ほかの基準の値は残っていても無視する）。
 */
export interface RowInput {
  label: string;
  basis: Basis;
  amountMode: AmountMode;
  amount?: number;
  /** 面積：仕事に使う部屋 */
  workArea?: number;
  workAreaUnit: AreaUnit;
  /** 面積：住まい全体 */
  totalArea?: number;
  totalAreaUnit: AreaUnit;
  /** 面積 × 時間：1日に仕事で使う時間 */
  workHours?: number;
  dayHoursMode: DayHoursMode;
  /** 面積 × 時間：自分で入れた分母（時間） */
  dayHours?: number;
  /** 時間：週の仕事の時間 */
  weekWorkHours?: number;
  /** 時間：週の使用時間 */
  weekTotalHours?: number;
  /** 日数：月の稼働日 */
  workDays?: number;
  /** 日数：月の日数 */
  monthDays?: number;
  /** 使用量・距離：仕事の分 */
  usageWork?: number;
  /** 使用量・距離：全体 */
  usageTotal?: number;
  /** 使用量・距離の単位（km・kWh など。根拠のメモに出すだけ） */
  usageUnit: string;
  /** 直接入力（%） */
  percent?: number;
}

/** 新しい行の既定値 */
export function emptyRow(label = ''): RowInput {
  return {
    label,
    basis: 'menseki',
    amountMode: 'month',
    workAreaUnit: 'jo',
    totalAreaUnit: 'sqm',
    dayHoursMode: 'default',
    usageUnit: 'km',
  };
}

export type RowResult =
  /** 入力が足りない（エラーではない。まだ数字を入れていないだけ） */
  | { kind: 'incomplete' }
  | { kind: 'error'; message: string }
  | {
      kind: 'ok';
      /** 事業割合（0〜1。丸めない） */
      ratio: number;
      /** 表示用の割合（小数1桁の文字列。例 "17.7"） */
      percentText: string;
      /** 年額（円） */
      annual: number;
      /** 経費にする額（円未満切り捨て） */
      expense: number;
      /** 事業主貸に回る額（年額 − 経費） */
      kashi: number;
      /** 根拠のメモ（例「6畳（9.72㎡）÷ 55㎡ ＝ 17.7%」） */
      memo: string;
      /** 50% 以下の行か（注記を出す） */
      belowHalf: boolean;
    };

/* ===================================================================
   計算
   =================================================================== */

const isNum = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** 二進小数の誤差で 190865.99999… が 190865 に落ちないように、ごく小さい幅を足してから切り捨てる */
const floorYen = (v: number) => Math.floor(v + 1e-7);

/** 割合（0〜1）を小数1桁の % の文字列に */
export function formatPercent(ratio: number): string {
  return (Math.round(ratio * 1000 + 1e-9) / 10).toFixed(1);
}

/** 円の表示（3桁区切り） */
export function formatYen(v: number): string {
  return `${v.toLocaleString('ja-JP')}円`;
}

/** 数字の表示（小数2桁まで。末尾の0は落とす） */
function num(v: number): string {
  return String(Math.round(v * 100) / 100);
}

/** 面積を㎡に（畳は不動産表示の 1畳＝1.62㎡。`tsubo-heibei` と同じ換算） */
export function toSqm(value: number, unit: AreaUnit): number {
  return unit === 'jo' ? value * HYOJI_SQM_PER_JO : value;
}

/** 面積のメモ用の書き方。畳なら「6畳（9.72㎡）」 */
function areaText(value: number, unit: AreaUnit): string {
  return unit === 'jo' ? `${num(value)}畳（${num(toSqm(value, unit))}㎡）` : `${num(value)}㎡`;
}

/** 年額（月額なら × 12） */
export function annualAmount(row: Pick<RowInput, 'amount' | 'amountMode'>): number | undefined {
  if (!isNum(row.amount)) return undefined;
  return row.amountMode === 'month' ? row.amount * 12 : row.amount;
}

type RatioResult = { kind: 'incomplete' } | { kind: 'error'; message: string } | { kind: 'ok'; ratio: number; formula: string };

/** 面積比（面積・面積×時間の共通部分） */
function areaRatio(row: RowInput): RatioResult {
  if (!isNum(row.workArea) || !isNum(row.totalArea)) return { kind: 'incomplete' };
  if (row.workArea < 0 || row.totalArea < 0) return { kind: 'error', message: '面積はマイナスにできません' };
  if (row.totalArea === 0) return { kind: 'error', message: '住まい全体の面積を入れてください（0 では割れません）' };
  const work = toSqm(row.workArea, row.workAreaUnit);
  const total = toSqm(row.totalArea, row.totalAreaUnit);
  if (work > total + 1e-9) return { kind: 'error', message: '仕事に使う面積が全体より大きくなっています' };
  return {
    kind: 'ok',
    ratio: work / total,
    formula: `${areaText(row.workArea, row.workAreaUnit)} ÷ ${areaText(row.totalArea, row.totalAreaUnit)}`,
  };
}

/** 「仕事 ÷ 全体」の比。名前は error の文言に使う */
function simpleRatio(
  work: number | undefined,
  total: number | undefined,
  names: { work: string; total: string; unit: string },
): RatioResult {
  if (!isNum(work) || !isNum(total)) return { kind: 'incomplete' };
  if (work < 0 || total < 0) return { kind: 'error', message: `${names.work}・${names.total}はマイナスにできません` };
  if (total === 0) return { kind: 'error', message: `${names.total}を入れてください（0 では割れません）` };
  if (work > total) return { kind: 'error', message: `${names.work}が${names.total}より大きくなっています` };
  return { kind: 'ok', ratio: work / total, formula: `${num(work)}${names.unit} ÷ ${num(total)}${names.unit}` };
}

/** 「面積 × 時間」の分母（時間） */
export function dayHoursOf(row: Pick<RowInput, 'dayHoursMode' | 'dayHours'>): number | undefined {
  return row.dayHoursMode === 'default' ? DEFAULT_DAY_HOURS : row.dayHours;
}

/** 事業割合と、割合の式（メモの「＝」の左側） */
export function businessRatio(row: RowInput): RatioResult {
  switch (row.basis) {
    case 'menseki':
      return areaRatio(row);
    case 'menseki-jikan': {
      const area = areaRatio(row);
      if (area.kind !== 'ok') return area;
      const day = dayHoursOf(row);
      if (!isNum(row.workHours) || !isNum(day)) return { kind: 'incomplete' };
      if (row.workHours < 0 || day < 0) return { kind: 'error', message: '時間はマイナスにできません' };
      if (day === 0) return { kind: 'error', message: '1日の時間（分母）を入れてください（0 では割れません）' };
      if (day > 24) return { kind: 'error', message: '1日の時間（分母）は 24 時間までです' };
      if (row.workHours > day) return { kind: 'error', message: '仕事に使う時間が分母の時間より長くなっています' };
      return {
        kind: 'ok',
        ratio: (area.ratio * row.workHours) / day,
        formula: `${area.formula} × ${num(row.workHours)}h ÷ ${num(day)}h`,
      };
    }
    case 'jikan':
      return simpleRatio(row.weekWorkHours, row.weekTotalHours, {
        work: '週の仕事の時間',
        total: '週の使用時間',
        unit: 'h',
      });
    case 'nissu':
      return simpleRatio(row.workDays, row.monthDays, { work: '月の稼働日', total: '月の日数', unit: '日' });
    case 'shiyoryo':
      return simpleRatio(row.usageWork, row.usageTotal, {
        work: '仕事の分',
        total: '全体',
        unit: row.usageUnit.trim(),
      });
    case 'chokusetsu': {
      if (!isNum(row.percent)) return { kind: 'incomplete' };
      if (row.percent < 0) return { kind: 'error', message: '割合はマイナスにできません' };
      if (row.percent > 100) return { kind: 'error', message: '割合は 100% までです' };
      return { kind: 'ok', ratio: row.percent / 100, formula: '直接入力' };
    }
  }
}

/** 1行を計算する */
export function calcRow(row: RowInput): RowResult {
  const r = businessRatio(row);
  if (r.kind !== 'ok') return r;
  const annual = annualAmount(row);
  if (annual === undefined) return { kind: 'incomplete' };
  if (annual < 0) return { kind: 'error', message: '金額はマイナスにできません' };
  const percentText = formatPercent(r.ratio);
  // 割合は丸めずに掛ける（表示の 17.7% で掛けると 1 円ずれる）
  const expense = floorYen(annual * r.ratio);
  return {
    kind: 'ok',
    ratio: r.ratio,
    percentText,
    annual,
    expense,
    kashi: annual - expense,
    memo: r.formula === '直接入力' ? `直接入力 ${percentText}%` : `${r.formula} ＝ ${percentText}%`,
    belowHalf: r.ratio <= HALF_LINE,
  };
}

/* ===================================================================
   合計表とコピーする文
   =================================================================== */

export interface SummaryLine {
  label: string;
  basisLabel: string;
  percentText: string;
  annual: number;
  expense: number;
  kashi: number;
  memo: string;
  belowHalf: boolean;
}

export interface Summary {
  lines: SummaryLine[];
  totalAnnual: number;
  totalExpense: number;
  totalKashi: number;
}

/** 計算できた行だけを合計表にする（未入力・エラーの行は載せない） */
export function summarize(rows: RowInput[]): Summary {
  const lines: SummaryLine[] = [];
  for (const row of rows) {
    const r = calcRow(row);
    if (r.kind !== 'ok') continue;
    lines.push({
      label: row.label.trim() || '（費目なし）',
      basisLabel: BASIS_LABEL[row.basis],
      percentText: r.percentText,
      annual: r.annual,
      expense: r.expense,
      kashi: r.kashi,
      memo: r.memo,
      belowHalf: r.belowHalf,
    });
  }
  return {
    lines,
    totalAnnual: lines.reduce((s, l) => s + l.annual, 0),
    totalExpense: lines.reduce((s, l) => s + l.expense, 0),
    totalKashi: lines.reduce((s, l) => s + l.kashi, 0),
  };
}

/**
 * コピーする文（合計表＋根拠のメモ）。帳簿の摘要や、税務調査で聞かれたときの控えに使う。
 * 画面の合計表と同じ `Summary` から作るので、数字は必ず一致する。
 */
export function copyText(summary: Summary): string {
  const out: string[] = ['家事按分の計算'];
  for (const l of summary.lines) {
    out.push(
      `${l.label}｜${l.basisLabel}｜事業割合 ${l.percentText}%｜年額 ${formatYen(l.annual)}｜経費 ${formatYen(l.expense)}｜事業主貸 ${formatYen(l.kashi)}`,
    );
  }
  out.push(
    `合計｜年額 ${formatYen(summary.totalAnnual)}｜経費 ${formatYen(summary.totalExpense)}｜事業主貸 ${formatYen(summary.totalKashi)}`,
  );
  out.push('', '根拠のメモ');
  for (const l of summary.lines) out.push(`${l.label}：${l.memo}`);
  return out.join('\n');
}

/* ===================================================================
   注記とリンク
   =================================================================== */

/** 改正の書き方（適用年分が確かめられたら添える） */
export function kaiseiText(): string {
  return KAISEI_TEKIYO_NENBUN
    ? `令和4年の改正で青色・白色を問わない扱い。${KAISEI_TEKIYO_NENBUN}から`
    : '令和4年の改正で青色・白色を問わない扱い';
}

/**
 * 50% 以下の行に出す注記。「経費にできません」とは書かない。
 * 「50% 以下でも OK」だけが一人歩きしないよう、明らかに区分できることが前提だと必ず添える
 */
export function halfLineNote(): string {
  return `50% 以下でも、業務に使った部分を取引の記録などで明らかに区分できれば、その部分は経費にできます（所得税基本通達 45-2。${kaiseiText()}）。区分の根拠（下の根拠のメモ）を残しておいてください。`;
}

/** 消費税の注記（計算はしない） */
export const SHOHIZEI_NOTE =
  '消費税の課税事業者で原則課税の人は、仕入税額控除も同じ割合で按分します（この計算機では消費税の按分は計算しません）。';

/** 持ち家の注記（初版は賃貸の家賃に絞っている） */
export const MOCHIIE_NOTE =
  '持ち家の住宅ローンの利子・固定資産税・建物の減価償却の按分は、住宅ローン控除との関係で判断が分かれるため、この計算機では扱いません。税理士か税務署に相談してください。';

/**
 * 減価償却の計算機へのリンク。**値は渡さない**（URL に割合・金額を載せない）。
 * 行の外に1か所だけ置く。金額の線（10万円など）は書かない
 */
export const GENKA_SHOKYAKU_LINK = {
  slug: 'genka-shokyaku',
  before: '減価償却する資産（パソコン・車など）は、',
  text: '減価償却の計算機',
  after: 'へ。事業で使う割合は、ここで出した割合を手で入れてください。',
} as const;

/** 出典 */
export interface Source {
  label: string;
  url: string;
  checkedAt: string;
}

export const SOURCES: Source[] = [
  {
    label: '所得税法 45条（e-Gov）',
    url: 'https://laws.e-gov.go.jp/law/340AC0000000033',
    checkedAt: DATA_CHECKED_AT,
  },
  {
    label: '所得税法施行令 96条（e-Gov）',
    url: 'https://laws.e-gov.go.jp/law/340CO0000000096',
    checkedAt: DATA_CHECKED_AT,
  },
  {
    label: '国税庁 所得税基本通達 45-1・45-2',
    url: 'https://www.nta.go.jp/law/tsutatsu/kihon/shotoku/07/01.htm',
    checkedAt: DATA_CHECKED_AT,
  },
  {
    label: '国税庁 所得税基本通達の一部改正について（令和4年）',
    url: 'https://www.nta.go.jp/law/tsutatsu/kihon/shotoku/kaisei/220701/pdf/01.pdf',
    checkedAt: DATA_CHECKED_AT,
  },
  {
    label: '国税庁 タックスアンサー No.2210「家事関連費」',
    url: 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/2210.htm',
    checkedAt: DATA_CHECKED_AT,
  },
];
