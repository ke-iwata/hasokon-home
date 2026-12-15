import type { CSSProperties, ReactNode } from 'react';
import ToolIcon from '@/app/ToolIcon';
import type { ToolCategory } from '@/lib/registry';

/**
 * 一覧カードの絵（60px のタイルに 44px で描く）。
 *
 * **描くのは道具ではなく「使うと出てくるもの」。** 電卓ではなく戻ってくる硬貨、
 * 書類ではなく内訳のドーナツ図。Phosphor の線画は概念を描くので、
 * お金の計算機が24本並ぶと全部「書類と丸」に見えて区別がつかなかった
 * （docs/features/card-illustrations.md）。
 *
 * 色は3つだけ使う。
 * - 線と塗り：`currentColor`（タイルの --tile-ink）
 * - 淡い面：`currentColor` を薄く
 * - 抜き：タイルの地色（--tile-bg）。塗りの上に線を「抜いて」描くときに使う
 *
 * **色は分類を示すだけで、見分けは形が担う。** 色を外しても何のツールか分かる形にする
 * （learn/CLAUDE.md「色だけで区別しない」と同じ約束）。
 *
 * 絵の無い slug は ToolIcon（Phosphor）にフォールバックする。公開前のツールは
 * `public` にするPRで描く（tests/tool-art.test.ts が「公開中は必ず絵がある」を見張る）。
 */

const S = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 3,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;
const F = { fill: 'currentColor', fillOpacity: 0.2 } as const;
const SOLID = { fill: 'currentColor' } as const;
/** 抜き（面）。地色の変数が無い所で使われても真っ黒にならないよう、緑の地に落とす */
const CUT = { style: { fill: 'var(--tile-bg, var(--accent-soft))' } } as const;
/** 抜き（線） */
const CUT_S = {
  fill: 'none',
  strokeWidth: 3,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  style: { stroke: 'var(--tile-bg, var(--accent-soft))' },
} as const;

/** 硬貨に「¥」を抜いたもの。お金が手元に来る・戻ることを示す印として共通で使う */
function YenCoin({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const k = r / 11;
  return (
    <>
      <circle cx={cx} cy={cy} r={r} {...SOLID} />
      <path
        d={`M${cx - 4 * k} ${cy - 5 * k}l${4 * k} ${5 * k} ${4 * k} ${-5 * k}M${cx} ${cy}v${6 * k}M${cx - 4 * k} ${cy + 3 * k}h${8 * k}`}
        {...CUT_S}
        strokeWidth={2.6}
      />
    </>
  );
}

const ART: Record<string, ReactNode> = {
  // ---- 決める・選ぶ ----
  roulette: (
    <>
      <circle cx="32" cy="35" r="21" {...F} />
      <path d="M32 35 L32 14 A21 21 0 0 1 50.19 24.5 Z" {...SOLID} />
      <circle cx="32" cy="35" r="21" {...S} />
      <path d="M32 35 L50.19 45.5 M32 35 L13.81 45.5" {...S} />
      <circle cx="32" cy="35" r="3.5" {...SOLID} />
      <path d="M32 4 l5 8 h-10 z" {...SOLID} />
    </>
  ),
  group: (
    <>
      <circle cx="24" cy="12" r="4.5" {...SOLID} />
      <circle cx="32" cy="9" r="4.5" {...SOLID} />
      <circle cx="40" cy="12" r="4.5" {...SOLID} />
      <path d="M32 18v6 M32 24 L18 34 M32 24 L46 34" {...S} />
      <rect x="5" y="36" width="24" height="20" rx="5" {...F} />
      <rect x="5" y="36" width="24" height="20" rx="5" {...S} />
      <rect x="35" y="36" width="24" height="20" rx="5" {...SOLID} />
      <circle cx="13" cy="46" r="3" {...SOLID} />
      <circle cx="21" cy="46" r="3" {...SOLID} />
      <circle cx="43" cy="46" r="3" {...CUT} />
      <circle cx="51" cy="46" r="3" {...CUT} />
    </>
  ),
  dice: (
    <>
      <rect x="7" y="7" width="32" height="32" rx="7" {...F} />
      <rect x="7" y="7" width="32" height="32" rx="7" {...S} />
      <circle cx="16" cy="16" r="3.2" {...SOLID} />
      <circle cx="23" cy="23" r="3.2" {...SOLID} />
      <rect x="29" y="29" width="28" height="28" rx="6" {...SOLID} />
      <circle cx="37" cy="37" r="3" {...CUT} />
      <circle cx="49" cy="37" r="3" {...CUT} />
      <circle cx="37" cy="49" r="3" {...CUT} />
      <circle cx="49" cy="49" r="3" {...CUT} />
    </>
  ),

  // ---- お金・社会保険 ----
  // 給与明細から天引きされる子育ての支援金
  'kosodate-shienkin': (
    <>
      <rect x="8" y="7" width="32" height="42" rx="4" {...F} />
      <rect x="8" y="7" width="32" height="42" rx="4" {...S} />
      <path d="M15 18h18 M15 26h18 M15 34h9" {...S} />
      <circle cx="45" cy="44" r="13" {...SOLID} />
      <circle cx="45" cy="39" r="3.4" {...CUT} />
      <path d="M38.5 52 a6.5 6 0 0 1 13 0 z" {...CUT} />
    </>
  ),
  // 返礼品の箱
  'furusato-nozei': (
    <>
      <path d="M12 26h40v24a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V26z" {...F} />
      <path d="M12 26h40v24a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V26z" {...S} />
      <rect x="8" y="18" width="48" height="10" rx="3" {...SOLID} />
      <path d="M32 18v36" {...CUT_S} />
      <path d="M32 18c-6-9-15-5-12 1 2 4 8 3 12-1zm0 0c6-9 15-5 12 1-2 4-8 3-12-1z" {...SOLID} />
    </>
  ),
  // 給与明細と、戻ってくる硬貨
  'nenmatsu-chosei': (
    <>
      <rect x="8" y="7" width="30" height="42" rx="4" {...F} />
      <rect x="8" y="7" width="30" height="42" rx="4" {...S} />
      <path d="M15 18h16 M15 26h16 M15 34h10" {...S} />
      <path d="M40 16a14 14 0 0 1 12 10" {...S} />
      <path d="M53 20v7h-7" {...S} />
      <YenCoin cx={45} cy={44} r={12} />
    </>
  ),
  // 積み上がった年金が、途中で止まる
  'zaishoku-rorei-nenkin': (
    <>
      <rect x="7" y="44" width="30" height="9" rx="4.5" {...F} />
      <rect x="7" y="44" width="30" height="9" rx="4.5" {...S} />
      <rect x="7" y="33" width="30" height="9" rx="4.5" {...F} />
      <rect x="7" y="33" width="30" height="9" rx="4.5" {...S} />
      <rect x="7" y="22" width="30" height="9" rx="4.5" {...SOLID} />
      <circle cx="47" cy="17" r="12" {...SOLID} />
      <rect x="41.5" y="11" width="4" height="12" rx="1.2" {...CUT} />
      <rect x="48.5" y="11" width="4" height="12" rx="1.2" {...CUT} />
    </>
  ),
  // 積み立ての瓶から芽が出る
  ideco: (
    <>
      <path d="M16 28h32v22a5 5 0 0 1-5 5H21a5 5 0 0 1-5-5V28z" {...F} />
      <path d="M16 28h32v22a5 5 0 0 1-5 5H21a5 5 0 0 1-5-5V28z" {...S} />
      <path d="M12 28h40" {...S} />
      <rect x="22" y="40" width="20" height="6" rx="3" {...SOLID} />
      <path d="M32 28V15" {...S} />
      <path d="M32 16c0-6 6-9 11-7-2 6-6 7-11 7zm0 0c0-6-6-9-11-7 2 6 6 7 11 7z" {...SOLID} />
    </>
  ),
  // 高校の角帽
  'koko-jugyoryo': (
    <>
      <path d="M16 29v11c0 5 7 8 16 8s16-3 16-8V29" {...F} />
      <path d="M16 29v11c0 5 7 8 16 8s16-3 16-8V29" {...S} />
      <path d="M32 11 L58 23 L32 35 L6 23 Z" {...SOLID} />
      <path d="M52 26v15" {...S} />
      <circle cx="52" cy="44" r="3.4" {...SOLID} />
    </>
  ),
  // 親から子へ、毎月の額
  'yoikuhi-keisan': (
    <>
      <circle cx="18" cy="16" r="6" {...SOLID} />
      <path d="M7 46c0-11 5-18 11-18s11 7 11 18z" {...F} />
      <path d="M7 46c0-11 5-18 11-18s11 7 11 18" {...S} />
      <circle cx="42" cy="31" r="4.5" {...SOLID} />
      <path d="M33 52c0-8 4-13 9-13s9 5 9 13z" {...F} />
      <path d="M33 52c0-8 4-13 9-13s9 5 9 13" {...S} />
      <YenCoin cx={46} cy={13} r={9} />
    </>
  ),
  // たばこと、3回の値上げ
  'tabako-zei-neage': (
    <>
      <rect x="5" y="42" width="34" height="10" rx="2.5" {...F} />
      <rect x="5" y="42" width="34" height="10" rx="2.5" {...S} />
      <rect x="5" y="42" width="11" height="10" rx="2.5" {...SOLID} />
      <path d="M36 36c0-4 4-4 4-8s-4-4-4-8" {...S} strokeOpacity={0.5} />
      <rect x="44" y="40" width="4.5" height="12" rx="1.2" {...SOLID} />
      <rect x="50" y="32" width="4.5" height="20" rx="1.2" {...SOLID} />
      <rect x="56" y="24" width="4.5" height="28" rx="1.2" {...SOLID} />
      <path d="M44 22 L54 12 M48 11h7v7" {...S} />
    </>
  ),
  // 買い物かご
  'shohizei-keisan': (
    <>
      <path d="M16 20h38l-6 18H20z" {...F} />
      <path d="M5 11h7l7 27h29l6-18H16" {...S} />
      <circle cx="23" cy="48" r="4.5" {...SOLID} />
      <circle cx="44" cy="48" r="4.5" {...SOLID} />
      <path d="M27 29h16" {...S} />
    </>
  ),
  // ビールのジョッキ
  'shuzei-kaisei': (
    <>
      <rect x="12" y="20" width="28" height="34" rx="4" {...F} />
      <rect x="12" y="20" width="28" height="34" rx="4" {...S} />
      <path d="M40 27h6a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5h-6" {...S} />
      <path d="M10 22c0-5 4-8 8-7 2-4 8-5 11-1 3-3 9-1 10 4 3 0 5 2 5 4z" {...SOLID} />
      <path d="M21 31v15 M31 31v15" {...S} strokeOpacity={0.5} />
    </>
  ),
  // 超えると手取りが変わる壁
  'nenshu-kabe': (
    <>
      <rect x="8" y="18" width="48" height="36" rx="2" {...F} />
      <path
        d="M8 30h48 M8 42h48 M22 18v12 M42 18v12 M32 30v12 M16 30v12 M48 30v12 M22 42v12 M42 42v12"
        {...S}
        strokeWidth={2.4}
        strokeOpacity={0.55}
      />
      <rect x="8" y="18" width="48" height="36" rx="2" {...S} />
      <rect x="5" y="11" width="54" height="7" rx="2.5" {...SOLID} />
    </>
  ),
  // 3つの方式を並べて、いちばん安い1本
  'invoice-nozeigaku': (
    <>
      <rect x="7" y="7" width="28" height="38" rx="4" {...F} />
      <rect x="7" y="7" width="28" height="38" rx="4" {...S} />
      <path d="M13 17h16 M13 25h11" {...S} />
      <rect x="36" y="34" width="6" height="20" rx="1.5" {...F} />
      <rect x="36" y="34" width="6" height="20" rx="1.5" {...S} strokeWidth={2.4} />
      <rect x="45" y="44" width="6" height="10" rx="1.5" {...SOLID} />
      <rect x="54" y="28" width="6" height="26" rx="1.5" {...F} />
      <rect x="54" y="28" width="6" height="26" rx="1.5" {...S} strokeWidth={2.4} />
    </>
  ),
  // 手取りと天引きの内訳（ドーナツ）
  'tedori-keisan': (
    <>
      <circle cx="32" cy="32" r="20" fill="none" stroke="currentColor" strokeOpacity={0.24} strokeWidth={12} />
      <path d="M32 12 A20 20 0 1 1 12.98 38.18" fill="none" stroke="currentColor" strokeWidth={12} />
      <circle cx="32" cy="32" r="4" {...SOLID} />
    </>
  ),
  // 損と得の天秤
  hatarakizon: (
    <>
      <path d="M32 12v38 M20 54h24" {...S} />
      <path d="M11 25 L53 15" {...S} />
      <circle cx="32" cy="12" r="3.4" {...SOLID} />
      <path d="M11 25 L5 39 M11 25 L17 39" {...S} strokeWidth={2.4} />
      <path d="M3 39h16a8 6 0 0 1-16 0z" {...SOLID} />
      <path d="M53 15 L47 29 M53 15 L59 29" {...S} strokeWidth={2.4} />
      <path d="M45 29h16a8 6 0 0 1-16 0z" {...F} />
      <path d="M45 29h16a8 6 0 0 1-16 0z" {...S} strokeWidth={2.4} />
    </>
  ),
  // 雨の日の傘（失業のときの保険）
  'shitsugyo-hoken': (
    <>
      <path d="M6 30a26 22 0 0 1 52 0z" {...F} />
      <path d="M6 30a26 22 0 0 1 52 0" {...S} />
      <path d="M6 30c4.3-4 8.7-4 13 0 4.3-4 8.7-4 13 0 4.3-4 8.7-4 13 0 4.3-4 8.7-4 13 0" {...S} />
      <path d="M32 8v-3" {...S} />
      <path d="M32 30v17a5 5 0 0 1-10 0" {...S} />
      <YenCoin cx={48} cy={48} r={9} />
    </>
  ),
  // ベビーカー
  'ikuji-kyugyo-kyufu': (
    <>
      <path d="M13 28a19 19 0 0 1 19-19v19z" {...SOLID} />
      <path d="M13 28h33c0 9-7 15-16.5 15S13 37 13 28z" {...F} />
      <path d="M13 28h33c0 9-7 15-16.5 15S13 37 13 28z" {...S} />
      <path d="M46 28l6-13h5" {...S} />
      <circle cx="20" cy="51" r="5" {...S} />
      <circle cx="41" cy="51" r="5" {...S} />
    </>
  ),
  // 退職の日の鞄と、手元に残る額
  'taishokukin-tedori': (
    <>
      <rect x="6" y="20" width="38" height="30" rx="5" {...F} />
      <rect x="6" y="20" width="38" height="30" rx="5" {...S} />
      <path d="M18 20v-5a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5 M6 32h38" {...S} />
      <YenCoin cx={47} cy={46} r={11} />
    </>
  ),
  // 休んでいるベッドと、医療の十字
  'shobyo-teate': (
    <>
      <rect x="6" y="34" width="52" height="10" rx="3" {...F} />
      <path d="M6 20v34 M58 36v18 M6 44h52" {...S} />
      <rect x="6" y="34" width="52" height="10" rx="3" {...S} />
      <rect x="10" y="26" width="15" height="9" rx="3.5" {...SOLID} />
      <path d="M46 8v18 M37 17h18" {...S} strokeWidth={5.5} />
    </>
  ),
  // 予定日から日付で出る
  'shussan-teate': (
    <>
      <rect x="7" y="12" width="42" height="38" rx="5" {...F} />
      <path d="M7 22v-5a5 5 0 0 1 5-5h32a5 5 0 0 1 5 5v5z" {...SOLID} />
      <rect x="7" y="12" width="42" height="38" rx="5" {...S} />
      <path d="M17 7v9 M39 7v9" {...S} />
      <path d="M47 59 l-11-10.5 a6.5 6.5 0 0 1 11-7 a6.5 6.5 0 0 1 11 7z" {...SOLID} />
    </>
  ),
  // 上限で頭打ちになる医療費
  'kogaku-ryoyohi': (
    <>
      <rect x="5" y="15" width="40" height="5" rx="2" {...SOLID} />
      <rect x="7" y="38" width="8" height="16" rx="1.5" {...F} />
      <rect x="7" y="38" width="8" height="16" rx="1.5" {...S} strokeWidth={2.4} />
      <rect x="19" y="28" width="8" height="26" rx="1.5" {...F} />
      <rect x="19" y="28" width="8" height="26" rx="1.5" {...S} strokeWidth={2.4} />
      <rect x="31" y="23" width="8" height="31" rx="1.5" {...F} />
      <rect x="31" y="23" width="8" height="31" rx="1.5" {...S} strokeWidth={2.4} />
      <circle cx="49" cy="44" r="11" {...SOLID} />
      <path d="M49 38v12 M43 44h12" {...CUT_S} strokeWidth={3.4} />
    </>
  ),
  // 薬と、戻ってくる硬貨
  'iryohi-kojo': (
    <>
      <g transform="rotate(-35 25 26)">
        <rect x="9" y="18" width="32" height="16" rx="8" {...F} />
        <path d="M25 18h-8a8 8 0 0 0 0 16h8z" {...SOLID} />
        <rect x="9" y="18" width="32" height="16" rx="8" {...S} />
      </g>
      <YenCoin cx={46} cy={46} r={12} />
    </>
  ),
  // 都道府県ごとの額（地図のピン）
  'saitei-chingin': (
    <>
      <path d="M32 58s-18-16-18-30a18 18 0 0 1 36 0c0 14-18 30-18 30z" {...F} />
      <path d="M32 58s-18-16-18-30a18 18 0 0 1 36 0c0 14-18 30-18 30z" {...S} />
      <YenCoin cx={32} cy={28} r={11} />
    </>
  ),
  // 時計と、割増の「＋」
  'zangyodai-keisan': (
    <>
      <circle cx="28" cy="35" r="21" {...F} />
      <circle cx="28" cy="35" r="21" {...S} />
      <path d="M28 23v12l8 5" {...S} strokeWidth={3.4} />
      <circle cx="48" cy="15" r="11" {...SOLID} />
      <path d="M48 9v12 M42 15h12" {...CUT_S} strokeWidth={3.4} />
    </>
  ),
  // 自転車と青切符
  'jitensha-hansokukin': (
    <>
      <circle cx="15" cy="44" r="10" {...F} />
      <circle cx="15" cy="44" r="10" {...S} />
      <circle cx="49" cy="44" r="10" {...F} />
      <circle cx="49" cy="44" r="10" {...S} />
      <path d="M15 44 L25 28 L30 44 Z M25 28 H43 L30 44 M43 28 L49 44 M43 28 l-2-6 h6 M22 28 h7" {...S} />
      <rect x="5" y="5" width="24" height="14" rx="2.5" {...SOLID} />
      <path d="M10 12h14" {...CUT_S} strokeWidth={2.6} />
    </>
  ),

  // 賞与の袋（縦の封筒からお札がのぞく）と、手元に残る額
  'shoyo-tedori': (
    <>
      <rect x="15" y="4" width="22" height="16" rx="2" {...F} />
      <rect x="15" y="4" width="22" height="16" rx="2" {...S} strokeWidth={2.4} />
      <circle cx="26" cy="11" r="3" {...S} strokeWidth={2} />
      <rect x="9" y="12" width="34" height="46" rx="3" {...SOLID} />
      <path d="M9 21 H43" {...CUT_S} strokeWidth={2.6} />
      <path d="M17 31 h18 M17 38 h12" {...CUT_S} strokeWidth={2.6} />
      <circle cx="47" cy="47" r="13" {...CUT} />
      <YenCoin cx={47} cy={47} r={10} />
    </>
  ),
  // 国民年金：12か月のうち免除になる月と、払わずに済む保険料（斜線の硬貨）
  'kokunen-ikuji-menjo': (
    <>
      {[0, 1, 2].map((row) =>
        [0, 1, 2, 3].map((col) => {
          const i = row * 4 + col;
          const x = 6 + col * 12;
          const y = 6 + row * 12;
          return i >= 3 && i <= 6 ? (
            <rect key={i} x={x} y={y} width="9" height="9" rx="2" {...SOLID} />
          ) : (
            <rect key={i} x={x} y={y} width="9" height="9" rx="2" {...F} />
          );
        }),
      )}
      <circle cx="46" cy="46" r="15" {...CUT} />
      <YenCoin cx={46} cy={46} r={11} />
      <path d="M34 58 L58 34" {...CUT_S} strokeWidth={7} />
      <path d="M34 58 L58 34" {...S} />
    </>
  ),
  // 時短で減った分に、給付が上乗せされる
  'ikuji-jitan-kyufu': (
    <>
      <circle cx="13" cy="15" r="8" {...S} strokeWidth={2.6} />
      <path d="M13 10.5 V15 L16 17" {...S} strokeWidth={2.4} />
      <rect x="25" y="9" width="33" height="12" rx="3" {...S} />
      <rect x="6" y="34" width="34" height="12" rx="3" {...SOLID} />
      <rect x="42" y="34" width="12" height="12" rx="3" {...F} />
      <rect x="42" y="34" width="12" height="12" rx="3" {...S} strokeWidth={2.4} />
      <path d="M48 52 v8 M44 56 h8" {...S} strokeWidth={2.6} />
    </>
  ),
  // 贈与の年を並べ、相続の前の年だけが足し戻される
  'zoyozei-keisan': (
    <>
      <path d="M4 46 H54" {...S} />
      <path d="M58 20 V52" {...S} />
      {[8, 17, 26].map((x) => (
        <g key={x}>
          <rect x={x - 3.5} y="35" width="7" height="7" rx="1.5" {...F} />
          <rect x={x - 3.5} y="35" width="7" height="7" rx="1.5" {...S} strokeWidth={2} />
        </g>
      ))}
      {[35, 44, 53].map((x) => (
        <rect key={x} x={x - 3.5} y="35" width="7" height="7" rx="1.5" {...SOLID} />
      ))}
      <path d="M31 30 V25 H57 V30" {...S} strokeWidth={2.6} />
      <path d="M44 25 V14 M38 18 L44 12 L50 18" {...S} strokeWidth={2.6} />
    </>
  ),
  // 住宅を買うお金の贈与（リボンをかけた家）
  'jutaku-shutoku-shikin': (
    <>
      <path d="M8 31 L32 12 L56 31 V56 H8 Z" {...SOLID} />
      <path d="M32 21 V56 M8 42 H56" {...CUT_S} strokeWidth={3.4} />
      <path d="M32 12 C24 2 18 8 32 12 C46 8 40 2 32 12" {...S} strokeWidth={2.6} />
    </>
  ),
  // 登記の書類と、期限の砂時計
  'sozoku-toki-kigen': (
    <>
      <rect x="8" y="5" width="32" height="44" rx="3" {...F} />
      <rect x="8" y="5" width="32" height="44" rx="3" {...S} />
      <path d="M15 22 L24 14 L33 22 V29 H15 Z" {...SOLID} />
      <path d="M15 36 h18 M15 42 h11" {...S} strokeWidth={2.4} />
      <rect x="35" y="30" width="24" height="31" rx="4" {...CUT} />
      <path d="M40 34 H54 L47 45.5 L54 57 H40 L47 45.5 Z" {...F} />
      <path d="M38 34 H56 M38 57 H56 M40 34 L47 45.5 L40 57 M54 34 L47 45.5 L54 57" {...S} strokeWidth={2.6} />
      <path d="M42.5 55 H51.5 L47 48.5 Z" {...SOLID} />
    </>
  ),
  // 引っ越し：前の家から次の家へ
  'jusho-henko-toki': (
    <>
      <path d="M5 42 L15 33 L25 42 V56 H5 Z" {...F} />
      <path d="M5 42 L15 33 L25 42 V56 H5 Z" {...S} />
      <path d="M37 40 L48 30 L59 40 V56 H37 Z" {...SOLID} />
      <rect x="45" y="46" width="6" height="10" rx="1" {...CUT} />
      <path d="M15 26 C20 10 42 8 47 22" {...S} />
      <path d="M41 19 L47 23 L50 16" {...S} />
    </>
  ),
  // 通勤の車と、距離の標識
  'tsukin-teate-hikazei': (
    <>
      <path d="M52 52 V24" {...S} />
      <rect x="40" y="10" width="22" height="14" rx="2.5" {...SOLID} />
      <path d="M45 17 h12" {...CUT_S} strokeWidth={2.6} />
      <path d="M4 53 H60" {...S} />
      <path d="M5 46 V39 L12 31 H30 L37 39 H44 V46 Z" {...SOLID} />
      <path d="M14 34 H20 V38 H11 Z M23 34 H29 L32 38 H23 Z" {...CUT} />
      <circle cx="13" cy="47" r="5" {...SOLID} />
      <circle cx="35" cy="47" r="5" {...SOLID} />
      <circle cx="13" cy="47" r="2" {...CUT} />
      <circle cx="35" cy="47" r="2" {...CUT} />
    </>
  ),
  // 保険の盾と、3つの枠
  'seimei-hokenryo-kojo': (
    <>
      <path d="M32 6 L54 14 V30 C54 44 44 53 32 58 C20 53 10 44 10 30 V14 Z" {...F} />
      <path d="M32 6 L54 14 V30 C54 44 44 53 32 58 C20 53 10 44 10 30 V14 Z" {...S} />
      <path d="M32 44 C22 37 19 32 19 27 a6.5 6.5 0 0 1 13-1 a6.5 6.5 0 0 1 13 1 c0 5-3 10-13 17z" {...SOLID} />
    </>
  ),
  // はがきの請求書と、届く硬貨
  'nenkin-shien-kyufukin': (
    <>
      <rect x="6" y="6" width="34" height="46" rx="3" {...F} />
      <rect x="6" y="6" width="34" height="46" rx="3" {...S} />
      <rect x="26" y="11" width="9" height="11" rx="1.5" {...SOLID} />
      <path d="M12 32h20 M12 40h14" {...S} strokeOpacity={0.55} />
      <circle cx="45" cy="45" r="15" {...CUT} />
      <YenCoin cx={45} cy={45} r={12} />
    </>
  ),
  // 高さの同じ2本の柱。中身の内訳だけが入れ替わる
  'boei-tokubetsu-shotokuzei': (
    <>
      <path d="M4 14 H60" {...S} strokeWidth={2} strokeDasharray="4 4" />
      <rect x="10" y="14" width="18" height="42" rx="3" {...F} />
      <rect x="10" y="14" width="18" height="42" rx="3" {...S} />
      <rect x="36" y="35" width="18" height="21" rx="3" {...F} />
      <rect x="36" y="35" width="18" height="21" rx="3" {...S} />
      <rect x="36" y="14" width="18" height="21" rx="3" {...SOLID} />
      <path d="M4 56 H60" {...S} />
    </>
  ),
  // 2か月ごとの支給から引かれる分と、12月に戻る分
  'nenkin-gensen': (
    <>
      {[6, 21, 36].map((x) => (
        <g key={x}>
          <rect x={x} y="24" width="11" height="32" rx="2.5" {...F} />
          <rect x={x} y="24" width="11" height="9" rx="2.5" {...SOLID} />
        </g>
      ))}
      <rect x="51" y="24" width="11" height="32" rx="2.5" {...F} />
      <rect x="51" y="24" width="11" height="32" rx="2.5" {...S} />
      <path d="M56.5 18 V6 M51 11 L56.5 5 L62 11" {...S} />
    </>
  ),
  // 申告の方法で上がっていく3段
  'aoiro-shinkoku-kojo': (
    <>
      <rect x="6" y="42" width="14" height="14" rx="2.5" {...F} />
      <rect x="6" y="42" width="14" height="14" rx="2.5" {...S} />
      <rect x="25" y="24" width="14" height="32" rx="2.5" {...F} />
      <rect x="25" y="24" width="14" height="32" rx="2.5" {...S} />
      <rect x="44" y="8" width="14" height="48" rx="2.5" {...SOLID} />
      <path d="M47 30 l4 4 l6 -8" {...CUT_S} strokeWidth={2.6} />
    </>
  ),
  // 住まいの印と、かからないの判定
  'juminzei-hikazei': (
    <>
      <path d="M8 30 L32 9 L56 30 V56 H8 Z" {...F} />
      <path d="M8 30 L32 9 L56 30 V56 H8 Z" {...S} />
      <circle cx="32" cy="38" r="12" {...SOLID} />
      <path d="M26 38 l4.5 4.5 l8 -9" {...CUT_S} />
    </>
  ),
  // 遺産から3人へ分かれる線
  'sozokuzei-keisan': (
    <>
      <rect x="22" y="5" width="20" height="16" rx="3" {...SOLID} />
      <path d="M32 21 V30 M11 30 H53 M11 30 V38 M32 30 V38 M53 30 V38" {...S} />
      <rect x="3" y="40" width="16" height="16" rx="3" {...SOLID} />
      <rect x="24" y="40" width="16" height="16" rx="3" {...F} />
      <rect x="24" y="40" width="16" height="16" rx="3" {...S} />
      <rect x="45" y="40" width="16" height="16" rx="3" {...F} />
      <rect x="45" y="40" width="16" height="16" rx="3" {...S} />
    </>
  ),
  // 申告書と、印のついた欄
  'kakutei-shinkoku-hantei': (
    <>
      <path d="M12 5 H40 L52 17 V59 H12 Z" {...F} />
      <path d="M12 5 H40 L52 17 V59 H12 Z" {...S} />
      <path d="M40 5 V17 H52" {...S} />
      <rect x="18" y="25" width="10" height="10" rx="2" {...SOLID} />
      <path d="M20 30 l2.5 2.5 l4 -5" {...CUT_S} strokeWidth={2.2} />
      <path d="M33 30 H45" {...S} />
      <rect x="18" y="42" width="10" height="10" rx="2" {...S} />
      <path d="M33 47 H45" {...S} strokeOpacity={0.55} />
    </>
  ),
  // 上限の線を越えた分が削られる帯
  'kyuyo-nenkin-kojo': (
    <>
      <rect x="4" y="22" width="22" height="20" rx="3" {...F} />
      <rect x="4" y="22" width="22" height="20" rx="3" {...S} />
      <rect x="28" y="22" width="16" height="20" rx="3" {...SOLID} />
      <rect x="48" y="22" width="12" height="20" rx="3" {...S} strokeDasharray="3 3" />
      <path d="M46 10 V54" {...S} />
      <path d="M50 28 l6 8 M56 28 l-6 8" {...S} strokeWidth={2.4} />
    </>
  ),
  // 家と、減っていく残高
  'loan-hensai': (
    <>
      <path d="M6 12 C20 16 36 30 54 56 H6 Z" {...F} />
      <path d="M6 12 C20 16 36 30 54 56" {...S} />
      <path d="M6 56 H58" {...S} />
      <path d="M36 18 L47 8 L58 18 V30 H36 Z" {...SOLID} />
      <rect x="44" y="22" width="6" height="8" {...CUT} />
    </>
  ),
  // 年ごとに減っていく帳簿の価額
  'genka-shokyaku': (
    <>
      <rect x="6" y="10" width="11" height="44" rx="2.5" {...SOLID} />
      <rect x="20" y="21" width="11" height="33" rx="2.5" {...F} />
      <rect x="20" y="21" width="11" height="33" rx="2.5" {...S} />
      <rect x="34" y="32" width="11" height="22" rx="2.5" {...F} />
      <rect x="34" y="32" width="11" height="22" rx="2.5" {...S} />
      <rect x="48" y="43" width="11" height="11" rx="2.5" {...F} />
      <rect x="48" y="43" width="11" height="11" rx="2.5" {...S} />
      <path d="M4 58 H60" {...S} />
    </>
  ),
  // 制限速度の標識
  'sokudo-ihan-hansokukin': (
    <>
      <circle cx="32" cy="32" r="25" {...F} />
      <circle cx="32" cy="32" r="25" {...S} strokeWidth={7} />
      <text x="32" y="40.5" fontSize="23" fontFamily="system-ui, sans-serif" fontWeight={800} textAnchor="middle" fill="currentColor">30</text>
    </>
  ),
  // 保険証と、乗り換えの矢印
  'taishokugo-kenko-hoken': (
    <>
      <rect x="5" y="9" width="44" height="30" rx="4" {...F} />
      <rect x="5" y="9" width="44" height="30" rx="4" {...S} />
      <rect x="13" y="16" width="5" height="14" rx="1" {...SOLID} />
      <rect x="8.5" y="20.5" width="14" height="5" rx="1" {...SOLID} />
      <path d="M28 18 h14 M28 26 h10" {...S} strokeOpacity={0.55} />
      <path d="M22 50 H52 M46 44 L52 50 L46 56" {...S} />
    </>
  ),
  // 仕切りのある弁当箱（おにぎりと、おかずの区画）
  'shokuji-hojo-hikazei': (
    <>
      <rect x="5" y="12" width="54" height="42" rx="6" {...F} />
      <rect x="5" y="12" width="54" height="42" rx="6" {...S} />
      <path d="M33 12 V54 M33 33 H59" {...S} />
      <path d="M19 19 C22 19 30 33 30 38 C30 45 8 45 8 38 C8 33 16 19 19 19 Z" {...SOLID} />
      <rect x="13" y="37" width="12" height="7" rx="1" {...CUT} />
      <circle cx="46" cy="22.5" r="4" {...SOLID} />
      <circle cx="46" cy="44" r="4" {...SOLID} fillOpacity={0.55} />
    </>
  ),
  // 欄に区切った源泉徴収票と、検算の印
  'gensen-choshuhyo': (
    <>
      <rect x="5" y="10" width="54" height="40" rx="3" {...F} />
      <rect x="5" y="10" width="54" height="40" rx="3" {...S} />
      <path d="M5 23 H59 M5 37 H59 M32 10 V50" {...S} strokeWidth={2.2} />
      <circle cx="46" cy="48" r="11" {...CUT} />
      <circle cx="46" cy="48" r="9" {...SOLID} />
      <path d="M41.5 48 l3 3 l6 -7" {...CUT_S} strokeWidth={2.6} />
    </>
  ),
  // 休みの旅行かばん
  'yukyu-fuyo': (
    <>
      <path d="M24 18 V12 a4 4 0 0 1 4 -4 h8 a4 4 0 0 1 4 4 V18" {...S} />
      <rect x="8" y="18" width="48" height="36" rx="6" {...F} />
      <rect x="8" y="18" width="48" height="36" rx="6" {...S} />
      <rect x="18" y="18" width="7" height="36" {...SOLID} />
      <rect x="39" y="18" width="7" height="36" {...SOLID} />
      <circle cx="16" cy="58" r="3" {...SOLID} />
      <circle cx="48" cy="58" r="3" {...SOLID} />
    </>
  ),
  // のこぎり屋根の工場（事業用の資産）
  'shokyaku-shisanzei': (
    <>
      <path d="M6 56 V30 L20 20 V30 L34 20 V30 L48 20 V30 H58 V56 Z" {...SOLID} />
      <rect x="48" y="8" width="7" height="18" {...SOLID} />
      <rect x="12" y="38" width="9" height="8" rx="1" {...CUT} />
      <rect x="27" y="38" width="9" height="8" rx="1" {...CUT} />
      <rect x="42" y="38" width="9" height="18" rx="1" {...CUT} />
    </>
  ),
  // ---- 生活・健康 ----
  // 水と缶詰
  'bosai-bichiku-keisan': (
    <>
      <path d="M23 11h9v6l4 5v31a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4V22l4-5z" {...F} />
      <path d="M23 11h9v6l4 5v31a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4V22l4-5z" {...S} />
      <rect x="22" y="5" width="11" height="6" rx="1.8" {...SOLID} />
      <rect x="19" y="31" width="17" height="10" {...SOLID} />
      <rect x="41" y="29" width="17" height="28" rx="3" {...F} />
      <rect x="41" y="29" width="17" height="28" rx="3" {...S} />
      <path d="M41 35h17 M41 51h17" {...S} />
    </>
  ),
  'interval-timer': (
    <>
      <circle cx="32" cy="37" r="20" {...F} />
      <circle cx="32" cy="37" r="20" {...S} />
      <path d="M32 37 L32 17 A20 20 0 0 1 49.3 27 Z" {...SOLID} />
      <path d="M32 26v11h9" {...S} strokeWidth={3.4} />
      <rect x="26" y="5" width="12" height="7" rx="2.5" {...SOLID} />
      <path d="M32 12v5 M49 20l4-4" {...S} strokeWidth={3.4} />
    </>
  ),
  'sleep-cycle': (
    <>
      <path d="M42 8a22 22 0 1 0 14 34A24 24 0 0 1 42 8z" {...SOLID} />
      <path d="M6 54c4.5-5 8.5-5 13 0s8.5 5 13 0 8.5-5 13 0 8.5 5 13 0" {...S} strokeOpacity={0.55} />
      <circle cx="16" cy="14" r="2.6" {...SOLID} fillOpacity={0.6} />
      <circle cx="24" cy="24" r="1.8" {...SOLID} fillOpacity={0.45} />
    </>
  ),
  // エアコンと電気
  'aircon-denkidai': (
    <>
      <rect x="6" y="10" width="52" height="22" rx="5" {...F} />
      <rect x="6" y="10" width="52" height="22" rx="5" {...S} />
      <path d="M13 25h38" {...S} />
      <path d="M35 36l-9 12h10l-5 12 13-15h-10l6-9z" {...SOLID} />
      <path d="M15 38c0 4 2 7 2 7 M23 38c0 4 2 7 2 7" {...S} strokeOpacity={0.5} />
    </>
  ),
  // 1つを3人で分ける（1切れを取り出した円）。
  // 伝票を縦に3分割した初版は、そろばんに見えた（実測のスクリーンショットで判断）
  warikan: (
    <>
      <path d="M30 35 L47.32 45 A20 20 0 0 1 12.68 45 Z" {...F} />
      <path d="M30 35 L47.32 45 A20 20 0 0 1 12.68 45 Z" {...S} />
      <path d="M30 35 L12.68 45 A20 20 0 0 1 30 15 Z" {...F} />
      <path d="M30 35 L12.68 45 A20 20 0 0 1 30 15 Z" {...S} />
      <path d="M35 30 L35 10 A20 20 0 0 1 52.32 40 Z" {...SOLID} />
    </>
  ),

  // 日付の並びと、行ける最初の日
  'shusseki-teishi': (
    <>
      <rect x="6" y="10" width="52" height="46" rx="5" {...F} />
      <rect x="6" y="10" width="52" height="46" rx="5" {...S} />
      <path d="M6 22 H58" {...S} />
      <path d="M18 5 v9 M46 5 v9" {...S} />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={11 + i * 11.5} y="28" width="8" height="8" rx="1.5" {...SOLID} fillOpacity={0.45} />
      ))}
      {[0, 1].map((i) => (
        <rect key={i} x={11 + i * 11.5} y="41" width="8" height="8" rx="1.5" {...SOLID} fillOpacity={0.45} />
      ))}
      <rect x="32.5" y="39" width="12" height="12" rx="2.5" {...SOLID} />
    </>
  ),
  // 写真のあるカードと、期限の時計
  'mynumber-kigen': (
    <>
      <rect x="4" y="10" width="46" height="32" rx="4" {...F} />
      <rect x="4" y="10" width="46" height="32" rx="4" {...S} />
      <rect x="10" y="16" width="12" height="15" rx="2" {...SOLID} />
      <path d="M28 19 h15 M28 27 h10" {...S} strokeOpacity={0.6} />
      <circle cx="46" cy="44" r="16" {...CUT} />
      <circle cx="46" cy="44" r="13" {...SOLID} />
      <path d="M46 36 V44 H52" {...CUT_S} />
    </>
  ),

  // 切手を貼った封筒
  'yubin-ryokin': (
    <>
      <rect x="5" y="14" width="54" height="38" rx="4" {...F} />
      <rect x="5" y="14" width="54" height="38" rx="4" {...S} />
      <rect x="42" y="19" width="12" height="14" rx="1.5" {...SOLID} />
      <path d="M12 38 h20 M12 45 h14" {...S} strokeOpacity={0.55} />
    </>
  ),

  // 黒い縁取りのはがき（喪中はがき）に蓮の花
  'mochu-kibiki': (
    <>
      <rect x="12" y="6" width="40" height="52" rx="3" {...F} />
      <rect x="12" y="6" width="40" height="52" rx="3" {...S} />
      <rect x="17" y="11" width="30" height="42" rx="1.5" {...S} strokeWidth={1.6} />
      <path d="M32 22 C27 28 27 34 32 40 C37 34 37 28 32 22 Z" {...SOLID} />
      <path d="M32 40 C26 39 22 35 21 30 C26 30 30 34 32 40 Z M32 40 C38 39 42 35 43 30 C38 30 34 34 32 40 Z" {...SOLID} fillOpacity={0.6} />
      <path d="M22 46 h20" {...S} strokeOpacity={0.55} />
    </>
  ),

  // 大小の計量スプーン
  'ryori-keiryo': (
    <>
      <ellipse cx="20" cy="22" rx="13" ry="10" {...SOLID} />
      <path d="M31 28 L58 44" {...S} strokeWidth={4} />
      <ellipse cx="18" cy="48" rx="8" ry="6" {...F} />
      <ellipse cx="18" cy="48" rx="8" ry="6" {...S} strokeWidth={2.4} />
      <path d="M25 51 L46 60" {...S} strokeWidth={2.6} />
    </>
  ),

  // ---- 計算・変換 ----
  // 値札と割合
  'waribiki-percent': (
    <>
      <path d="M34 9H14a5 5 0 0 0-5 5v20l23 23 23-23z" {...F} />
      <path d="M34 9H14a5 5 0 0 0-5 5v20l23 23 23-23z" {...S} />
      <circle cx="21" cy="21" r="4" {...SOLID} />
      <path d="M28 41 L43 26" {...S} strokeWidth={3.4} />
      <circle cx="29" cy="28" r="3.6" {...S} strokeWidth={2.6} />
      <circle cx="42" cy="40" r="3.6" {...S} strokeWidth={2.6} />
    </>
  ),
  // 誕生日のケーキ
  'nenrei-keisan': (
    <>
      <rect x="10" y="32" width="44" height="20" rx="4" {...F} />
      <rect x="10" y="32" width="44" height="20" rx="4" {...S} />
      <path d="M10 39c3.7 4 7.3 4 11 0s7.3-4 11 0 7.3 4 11 0 7.3-4 11 0" {...S} />
      <path d="M6 57h52" {...S} />
      <rect x="20" y="20" width="4.5" height="12" rx="1.2" {...SOLID} />
      <rect x="30" y="20" width="4.5" height="12" rx="1.2" {...SOLID} />
      <rect x="40" y="20" width="4.5" height="12" rx="1.2" {...SOLID} />
      <ellipse cx="22.2" cy="14" rx="2.4" ry="3.6" {...SOLID} />
      <ellipse cx="32.2" cy="14" rx="2.4" ry="3.6" {...SOLID} />
      <ellipse cx="42.2" cy="14" rx="2.4" ry="3.6" {...SOLID} />
    </>
  ),
  // 2つの日付のあいだ
  'nissu-keisan': (
    <>
      <rect x="7" y="12" width="50" height="44" rx="5" {...F} />
      <path d="M7 23v-6a5 5 0 0 1 5-5h40a5 5 0 0 1 5 5v6z" {...SOLID} />
      <rect x="7" y="12" width="50" height="44" rx="5" {...S} />
      <path d="M19 7v9 M45 7v9" {...S} />
      <path d="M18 34 L46 46" {...S} strokeDasharray="3 4" />
      <circle cx="18" cy="34" r="5.5" {...SOLID} />
      <circle cx="46" cy="46" r="5.5" {...SOLID} />
      <circle cx="32" cy="34" r="2" {...SOLID} fillOpacity={0.45} />
      <circle cx="18" cy="46" r="2" {...SOLID} fillOpacity={0.45} />
      <circle cx="46" cy="34" r="2" {...SOLID} fillOpacity={0.45} />
    </>
  ),
  // 文章と、数えた結果
  'mojisu-count': (
    <>
      <rect x="7" y="9" width="34" height="42" rx="4" {...F} />
      <rect x="7" y="9" width="34" height="42" rx="4" {...S} />
      <path d="M14 20h20 M14 28h20 M14 36h12" {...S} />
      <rect x="32" y="36" width="26" height="18" rx="6" {...SOLID} />
      <path d="M38 45h14" {...CUT_S} />
    </>
  ),
  'qr-code': (
    <>
      <rect x="8" y="8" width="19" height="19" rx="3" {...S} strokeWidth={3.4} />
      <rect x="37" y="8" width="19" height="19" rx="3" {...S} strokeWidth={3.4} />
      <rect x="8" y="37" width="19" height="19" rx="3" {...S} strokeWidth={3.4} />
      <rect x="14" y="14" width="7" height="7" {...SOLID} />
      <rect x="43" y="14" width="7" height="7" {...SOLID} />
      <rect x="14" y="43" width="7" height="7" {...SOLID} />
      <rect x="37" y="37" width="7" height="7" {...SOLID} />
      <rect x="49" y="49" width="7" height="7" {...SOLID} />
      <rect x="37" y="49" width="7" height="7" {...SOLID} fillOpacity={0.45} />
      <rect x="49" y="37" width="7" height="7" {...SOLID} fillOpacity={0.45} />
    </>
  ),
  // 鍵と伏せ字
  password: (
    <>
      <path d="M20 29v-8a12 12 0 0 1 24 0v8" {...S} strokeWidth={4} />
      <rect x="10" y="29" width="44" height="28" rx="6" {...SOLID} />
      <path
        d="M22 38v8 M18.5 40l7 4 M25.5 40l-7 4 M32 38v8 M28.5 40l7 4 M35.5 40l-7 4 M42 38v8 M38.5 40l7 4 M45.5 40l-7 4"
        {...CUT_S}
        strokeWidth={2.4}
      />
    </>
  ),
  // パスポート
  'hebon-romaji': (
    <>
      <rect x="12" y="6" width="40" height="52" rx="4" {...SOLID} />
      <circle cx="32" cy="27" r="10.5" {...CUT_S} strokeWidth={2.6} />
      <path d="M21.5 27h21 M32 16.5c-4.5 5-4.5 16 0 21 M32 16.5c4.5 5 4.5 16 0 21" {...CUT_S} strokeWidth={2.2} />
      <path d="M22 47h20" {...CUT_S} />
    </>
  ),
  // 細い A と、幅のある Ａ
  'hankaku-zenkaku': (
    <>
      <path d="M6 44 L12 22 L18 44 M8.5 36h7" {...S} strokeWidth={3.2} />
      <rect x="27" y="14" width="32" height="38" rx="6" {...SOLID} />
      <path d="M32 44 L43 20 L54 44 M36 36h14" {...CUT_S} strokeWidth={3.4} />
      <path d="M20 54 h8 M25 51 l3 3 -3 3" {...S} />
    </>
  ),
  // 写真の大きさを変える
  'gazo-resize': (
    <>
      <rect x="6" y="6" width="52" height="52" rx="5" {...S} strokeDasharray="4 4" strokeOpacity={0.6} />
      <rect x="11" y="25" width="30" height="28" rx="3" {...F} />
      <rect x="11" y="25" width="30" height="28" rx="3" {...S} />
      <path d="M14 49l7-8 5 5 4-4 8 7" {...S} strokeWidth={2.6} />
      <circle cx="33" cy="33" r="2.8" {...SOLID} />
      <path d="M44 22 L54 12 M46 12h8v8" {...S} strokeWidth={3.4} />
    </>
  ),
  // 四畳半の敷き方（4枚が半畳を囲む）。
  // 縁のある1枚だけの初版は、ノートに見えた（実測のスクリーンショットで判断）
  'tsubo-heibei': (
    <>
      <rect x="8" y="8" width="32" height="16" rx="1.5" {...F} />
      <rect x="40" y="8" width="16" height="32" rx="1.5" {...F} />
      <rect x="24" y="40" width="32" height="16" rx="1.5" {...F} />
      <rect x="8" y="24" width="16" height="32" rx="1.5" {...F} />
      <rect x="24" y="24" width="16" height="16" {...SOLID} />
      {/* 外枠と、畳どうしの境目 */}
      <path d="M8 8h48v48H8z M40 8v32 M8 24h32 M24 24v32 M24 40h32" {...S} strokeWidth={2.6} />
    </>
  ),
  // 縦横の寸法
  'aspect-ratio': (
    <>
      <rect x="7" y="12" width="40" height="24" rx="3" {...F} />
      <rect x="7" y="12" width="40" height="24" rx="3" {...S} />
      <rect x="7" y="12" width="18" height="24" rx="3" {...SOLID} fillOpacity={0.55} />
      <path d="M7 46h40 M7 43v6 M47 43v6" {...S} />
      <path d="M56 12v24 M53 12h6 M53 36h6" {...S} />
    </>
  ),
  // 千歳飴の袋
  shichigosan: (
    <>
      <path d="M22 6 L28 30 M42 6 L36 30" {...S} strokeWidth={5} />
      <path d="M14 28 H50 L46 58 H18 Z" {...F} />
      <path d="M14 28 H50 L46 58 H18 Z" {...S} />
      <rect x="14" y="36" width="36" height="8" {...SOLID} />
    </>
  ),
  // 鳥居（厄払い）
  yakudoshi: (
    <>
      <path d="M4 12 C20 16 44 16 60 12 L58 20 C44 22 20 22 6 20 Z" {...SOLID} />
      <path d="M10 30 H54" {...S} strokeWidth={4} />
      <path d="M18 20 L16 58 M46 20 L48 58" {...S} strokeWidth={5} />
      <path d="M32 21 V30" {...S} />
    </>
  ),
  // つながった休みの並びと、有給の1日
  'renkyu-keisan': (
    <>
      <path d="M5 22 V14 H59 V22" {...S} />
      <path d="M5 14 l5 -5 M5 14 l5 5 M59 14 l-5 -5 M59 14 l-5 5" {...S} />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={4 + i * 14.5} y="30" width="12" height="22" rx="3" {...(i === 1 ? F : SOLID)} />
      ))}
      <rect x="18.5" y="30" width="12" height="22" rx="3" {...S} strokeWidth={2.4} />
    </>
  ),
};

/** 絵のある slug（tests/tool-art.test.ts が、公開中のツールがすべて含まれるかを見る） */
export const TOOL_ART_SLUGS: readonly string[] = Object.keys(ART);

/** 分類ごとの色の名前。globals.css の --cat-{name} / --cat-{name}-bg を指す */
const CATEGORY_TOKEN: Record<ToolCategory, string> = {
  'お金・社会保険': 'money',
  '生活・健康': 'life',
  '計算・変換': 'calc',
  '決める・選ぶ': 'pick',
};

/** 分類の色の名前（tests/tool-art.test.ts が globals.css との対応を見る） */
export function categoryToken(category: ToolCategory): string {
  return CATEGORY_TOKEN[category];
}

/**
 * カードに渡すインラインの style。タイルの地色と線の色が決まる。
 * **クラスではなく変数で渡す**のは、tools/CLAUDE.md の「新しいCSSクラスを増やさない」に合わせるため。
 * 色の値そのものは globals.css のトークンにあり、明暗テーマで切り替わる
 */
export function categoryStyle(category: ToolCategory): CSSProperties {
  const t = CATEGORY_TOKEN[category];
  return { '--tile-ink': `var(--cat-${t})`, '--tile-bg': `var(--cat-${t}-bg)` } as CSSProperties;
}

export default function ToolArt({ slug, icon }: { slug: string; icon: string }) {
  const art = ART[slug];
  // 絵がまだ無いもの（公開前のツール）は、これまでの線画を大きめに出す
  if (!art) return <ToolIcon name={icon} size={34} />;
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {art}
    </svg>
  );
}
