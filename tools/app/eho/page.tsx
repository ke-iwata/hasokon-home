import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import { EHO_BY_JIKKAN, EHO_DIRECTIONS, JIKKAN, SETSUBUN, SETSUBUN_YEARS, formatDateJa, PREF_DECLINATIONS } from '@/lib/eho';
import Calculator from './Calculator';
import { COPY_YEAR, description, faq, LAST_SETSUBUN_YEAR, title } from './copy';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/eho/` },
  robots: robotsFor('eho'),
};

const trail = breadcrumbFor('eho');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '恵方 計算機（恵方巻の方角と節分の日）',
      url: `${SITE_URL}/eho/`,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('eho'),
      publisher: PUBLISHER_REF,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'JPY' },
      description,
    },
    {
      '@type': 'FAQPage',
      mainEntity: faq.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    },
    breadcrumbList(trail),
  ],
};

/** 恵方の4行の表（どの十干がどの方位か）。EHO_BY_JIKKAN から組み立てる */
const RULE_ROWS = (Object.keys(EHO_DIRECTIONS) as (keyof typeof EHO_DIRECTIONS)[]).map((key) => ({
  dir: EHO_DIRECTIONS[key],
  jikkan: JIKKAN.filter((j) => EHO_BY_JIKKAN[j] === key),
}));

/** 西偏の小さい順・大きい順の端（本文の例） */
const sortedDecl = [...PREF_DECLINATIONS].sort((a, b) => b.declination - a.declination);
const minWest = sortedDecl[0];
const maxWest = sortedDecl[sortedDecl.length - 1];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>恵方 計算機（恵方巻の方角と節分の日）</h1>
      <p className="lead">
        年を選ぶと、その年の恵方（方角と方位角）と節分の日付を出します。方位磁石で合わせる角度を都道府県別に添え、スマホでは方位センサーで「いまの向き」と恵方のずれを矢印で示します。
      </p>

      <Calculator initialYear={COPY_YEAR} />

      <AdUnit position="below-tool" />

      <h2>恵方の決まり方</h2>
      <p>
        恵方（歳徳神のいる方角）は、その年の<strong>十干</strong>で4つの方位のどれかに決まります。
        方位は二十四方位の「甲・庚・丙・壬」で、方位角は真北から時計回りの角度です。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>その年の十干</th>
              <th>恵方</th>
              <th>方位角</th>
              <th>ふだんの言い方</th>
            </tr>
          </thead>
          <tbody>
            {RULE_ROWS.map((r) => (
              <tr key={r.dir.key}>
                <td>{r.jikkan.join('・')}</td>
                <td>{r.dir.key}</td>
                <td>{r.dir.azimuth}°</td>
                <td>{r.dir.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        十干は西暦から「（西暦 − 4）を10で割った余り」で決まり、0が甲、1が乙…9が癸です。干支の年は立春で切り替わり、
        節分の夜に向くのは翌日の立春から始まる年の恵方、つまり<strong>その節分と同じ西暦の年の恵方</strong>です。
      </p>

      <h2>節分が2月2日になる年がある理由</h2>
      <p>
        節分は<strong>立春の前日</strong>です。立春は太陽の黄経が315°になる日で、地球の公転の周期が365日ちょうどではないため、
        年によって2月3日か4日になります。そのため節分も2月2日か3日に動きます（2025年は2月2日でした）。
      </p>
      <ul>
        {SETSUBUN_YEARS.map((y) => {
          const s = SETSUBUN[y];
          return (
            <li key={y}>
              {y}年：節分 {formatDateJa(s.setsubun)}（立春 {formatDateJa(s.risshun, false)}
              {s.risshunTime ? ` ${s.risshunTime}` : ''}）
            </li>
          );
        })}
      </ul>
      <p>
        このツールは日付を自前で計算せず、国立天文台の暦要項から転記しています。暦要項は毎年2月に翌年分が公表されるので、
        {LAST_SETSUBUN_YEAR + 1}年の節分は{LAST_SETSUBUN_YEAR}年2月の発表後に載せます（恵方は規則で決まるので先の年でも出せます）。
      </p>

      <h2>方位磁石と真北のずれ</h2>
      <p>
        恵方の方位角は地図の北（真北）が基準です。方位磁石やスマホのコンパスが指す北（磁北）は、日本では真北より西にずれていて（磁気偏角）、
        都道府県庁の位置で見ると{minWest.pref}の約{(-minWest.declination).toFixed(1)}°から{maxWest.pref}の約
        {(-maxWest.declination).toFixed(1)}°まであります。方位磁石の目盛りで合わせるときは、恵方の方位角に偏角のぶんを足した角度を向きます。
      </p>
      <p>
        偏角は国土地理院の「地磁気値（偏角）の近似式」（2020.0年値）で計算した目安で、年に少しずつ動きます。数度の差なので、
        恵方巻を食べる向きとしては「だいたいその方角」で十分です。
      </p>
      <PublicToolLink slug="hinode-hinoiri">
        <p>
          立春のころの日の出・日の入りの時刻は<ToolLink slug="hinode-hinoiri">日の出・日の入り 計算機</ToolLink>で出せます。
        </p>
      </PublicToolLink>
      <PublicToolLink slug="yakudoshi">
        <p>
          節分は厄払いの時期でもあります。厄年は<ToolLink slug="yakudoshi">厄年・長寿祝い 早見表</ToolLink>で確かめられます。
        </p>
      </PublicToolLink>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="eho" />

      <ToolMeta slug="eho">
        出典：
        <a
          href="https://eco.mtk.nao.ac.jp/koyomi/yoko/2027/rekiyou272.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国立天文台 暦計算室「令和9年（2027）暦要項」
        </a>
        ／
        <a
          href="https://eco.mtk.nao.ac.jp/koyomi/yoko/2026/rekiyou262.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国立天文台 暦計算室「令和8年（2026）暦要項」
        </a>
        （立春・節分の日付）／
        <a
          href="https://www.gsi.go.jp/buturisokuchi/menu03_magnetic_chart.html"
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          国土地理院「地磁気値（偏角）の近似式」
        </a>
        （2020.0年値。都道府県庁の位置で計算した目安）。恵方の方角には諸説ある地域・慣習もあります。
      </ToolMeta>
    </>
  );
}
