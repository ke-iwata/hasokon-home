import {
  declinationFor,
  defaultEhoYear,
  ehoFor,
  etoOf,
  formatDateJa,
  formatMonthDayJa,
  LAST_SETSUBUN_YEAR,
  setsubunFor,
  todayJst,
  trueToMagnetic,
} from '@/lib/eho';

/**
 * 恵方 計算機の title・description・FAQ。
 *
 * **年はビルド日から組み立てる**（`defaultEhoYear(ビルド日)`。文面に年を直書きしない）。
 * 静的エクスポートなので、節分の翌日に title を翌年へ切り替えるにはデプロイが要る
 * （画面の既定の年はクライアントの今日で選び直すので、答えはずれない）。
 * page.tsx は Next.js の都合で metadata 以外を export できないので、テストから読めるようここに置く。
 *
 * 仕様: docs/features/eho-setsubun.md
 */

export function buildCopy(year: number) {
  const eho = ehoFor(year);
  const s = setsubunFor(year);
  const tokyo = declinationFor('東京都');
  const tokyoMag = Math.round(trueToMagnetic(eho.azimuth, tokyo.declination));
  const westDeg = (-tokyo.declination).toFixed(1);

  const setsubunTitle = s ? `・節分は${formatMonthDayJa(s.setsubun)}` : '';
  const title = `恵方 ${year}｜恵方巻の方角は${eho.label}（${eho.azimuth}°）${setsubunTitle}。コンパスで向きを合わせる`;

  const setsubunDesc = s
    ? `節分は${formatDateJa(s.setsubun)}（立春の前日）。`
    : `${year}年の節分の日付は、${year - 1}年2月の暦要項の発表後に載せます。`;
  const description = `${year}年（${etoOf(year)}）の恵方は${eho.label}（真北から時計回りに${eho.azimuth}°）。${setsubunDesc}方位磁石で合わせる角度を都道府県別に出し、スマホでは方位センサーで今の向きと恵方のずれを矢印で示します。`;

  const faq: { q: string; a: string }[] = [
    {
      q: `${year}年の恵方はどっち？`,
      a: `${year}年（${etoOf(year)}）の恵方は${eho.label}です。二十四方位の「${eho.key}」の方角で、真北から時計回りに${eho.azimuth}°にあたります。方位磁石で合わせるときは、東京都なら約${tokyoMag}°（磁北から時計回り）を向きます。`,
    },
    {
      q: '節分は毎年2月3日ではないの？',
      a: `節分は立春の前日です。立春は太陽の黄経が315°になる日で、年によって2月3日か4日になるため、節分も2月2日か3日になります。2025年の節分は2月2日でした${s ? `。${year}年は${formatMonthDayJa(s.setsubun)}です` : ''}。日付は国立天文台が毎年2月に公表する翌年の暦要項で決まります。`,
    },
    {
      q: '恵方の方角はどうやって決まる？',
      a: 'その年の十干（甲・乙・丙…癸）で、4つの方位のどれかに決まります。甲・己の年は東北東やや東（75°）、乙・庚の年は西南西やや西（255°）、丙・辛・戊・癸の年は南南東やや南（165°）、丁・壬の年は北北西やや北（345°）です。年ごとに誰かが決めているわけではなく、規則で決まります。',
    },
    {
      q: 'スマホのコンパスの方角とずれるのはなぜ？',
      a: `恵方の方位角は地図の北（真北）が基準ですが、方位磁石やスマホのコンパスが指す北（磁北）は、日本では西に5〜10°ずれています（磁気偏角）。東京都では約${westDeg}°西にずれるので、方位磁石の目盛りでは恵方より数度大きい角度を向くことになります。偏角は国土地理院の近似式（2020.0年値）による目安です。`,
    },
  ];

  return { title, description, faq };
}

/** ビルド日の「次に来る節分の年」 */
export const COPY_YEAR = defaultEhoYear(todayJst(new Date()));

export const { title, description, faq } = buildCopy(COPY_YEAR);

/** 暦要項が公表済みの最後の年（本文の注記用） */
export { LAST_SETSUBUN_YEAR };
