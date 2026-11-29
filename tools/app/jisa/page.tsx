import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import Calculator from './Calculator';
import { DST_REGIONS, FAQ_HONOLULU, FAQ_LONDON, FAQ_NEW_YORK } from './tables';

// 仕様: docs/features/jisa-keisan.md
//
// FAQ・JSON-LD・本文はビルド時に描くので、特定の年の日付と「いま」の時刻を入れない。
// 時差の数字は tables.ts が都市データと Intl から作る（手で書かない）。
// 年ごとの夏時間の日付・いまの時刻は Calculator がマウントしてから描く。

const title = '時差計算｜日本時間と世界の時刻・サマータイム自動（会議の候補時間・フライトの到着時刻も）';
const description =
  '日本時間と世界の都市（最大8つ）の時刻・時差を並べます。サマータイムは日付から自動で反映し、次の切り替え日も表示。相手の勤務時間と重なる会議の候補時間、フライトの現地の到着時刻も。入力は送信しません。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/jisa/` },
  robots: robotsFor('jisa'),
};

/** 「−14時間」→「14時間」（日本より遅れている時間の大きさ） */
const lag = (text: string) => text.replace(/^[−+]/, '');

const faq = [
  {
    q: 'ニューヨークとの時差は何時間ですか？',
    a: `ニューヨークは日本より、サマータイム（3月第2日曜〜11月第1日曜）の間は${lag(FAQ_NEW_YORK.summerText)}、それ以外の時期は${lag(FAQ_NEW_YORK.winterText)}遅れています。日本の朝9時は、夏はニューヨークの${FAQ_NEW_YORK.jst9Summer}、冬は${FAQ_NEW_YORK.jst9Winter}です。日本にはサマータイムが無いので、時差が変わるのはアメリカ側が時計を切り替える日だけです。`,
  },
  {
    q: 'ロンドンとの時差は何時間ですか？',
    a: `ロンドンは日本より、サマータイム（3月最終日曜〜10月最終日曜）の間は${lag(FAQ_LONDON.summerText)}、それ以外の時期は${lag(FAQ_LONDON.winterText)}遅れています。日本の朝9時は、夏はロンドンの${FAQ_LONDON.jst9Summer}、冬は${FAQ_LONDON.jst9Winter}です。冬のロンドンの時刻は UTC（協定世界時）と同じです。`,
  },
  {
    q: 'ハワイにサマータイムはありますか？',
    a: `ありません。ハワイ（ホノルル）は一年中同じ時刻で、日本より${lag(FAQ_HONOLULU.winterText)}遅れています。日本の朝9時はハワイの${FAQ_HONOLULU.jst9Winter}です。同じアメリカでも本土は夏時間を使うので、本土との時差は季節で変わります。アリゾナ州の大半もサマータイムを使いません。`,
  },
  {
    q: 'サマータイムはいつからいつまでですか？',
    a: `国によって違います。${DST_REGIONS.filter((r) => ['us', 'eu', 'au'].includes(r.id))
      .map((r) => `${r.label}は${r.rule}`)
      .join('、')}です。毎年の正確な日付は、上の「サマータイム」の表に、お使いのブラウザのデータから計算して出しています。`,
  },
  {
    q: '海外の相手に会議の時刻を伝えるときのこつは？',
    a: 'UTC（協定世界時）か相手の現地時刻を併記するのが確実です。「日本時間 22:00（ニューヨーク 9:00）」のように両方を書けば、どちらかの計算が間違っていても気づけます。サマータイムの切り替えの前後は、カレンダーの招待の時刻が1時間ずれて見えることがあるので、切り替えの週の会議は前日に時刻を確かめ直してください。',
  },
  {
    q: '日本にサマータイムはありますか？',
    a: 'いまはありません。戦後の1948年（昭和23年）から1951年（昭和26年）まで実施されたことがありますが、その後は廃止されています。そのため日本時間はいつも UTC+9 で、海外との時差が変わるのは相手の国が時計を切り替えたときだけです。',
  },
];

const trail = breadcrumbFor('jisa');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: '時差計算（世界の時刻・サマータイム自動）', slug: 'jisa', description }),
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

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>時差計算（世界の時刻・サマータイム自動）</h1>
      {/* 日本語の文中で改行すると半角スペースが入ってしまうため、1文を1行に収めている */}
      <p className="lead">
        日本時間と世界の都市の時刻を並べます。<strong>サマータイムは日付から自動で反映</strong>し、次に切り替わる日も出します。相手の勤務時間と重なる会議の候補時間と、フライトが現地に何時に着くかも計算できます。計算はこのブラウザの中だけで行い、どこにも送りません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>使い方</h2>
      <ol>
        <li>開いた時点の時刻で、基準の都市（既定は東京）と比べる都市の時刻・時差が並びます。都市は名前（日本語・英語・国名）で探して、8つまで足せます。</li>
        <li>旅行や会議の日が決まっているときは「日時を指定」でその日の時刻を入れます。サマータイムの判定は日付で変わるので、当日の日付で見るのが確実です。</li>
        <li>会議の候補時間は、各都市の勤務時間（既定は 9:00〜18:00）が全員重なる帯を日本時間で出します。フライトは出発地の現地の出発時刻と飛行時間から、到着地の現地の時刻を出します。</li>
      </ol>

      <h2>時差の読み方</h2>
      <p>
        日本時間は<strong>UTC+9</strong>（協定世界時より9時間進んでいる）で、サマータイムがありません。相手の都市の UTC オフセットとの差が時差です。たとえば冬のニューヨークは UTC−5 なので、9−(−5) で日本より14時間遅れ、夏は UTC−4 になって13時間遅れになります。インド（UTC+5:30）やネパール（UTC+5:45）のように、30分・45分ずれる地域もあります。
      </p>

      <h2>日付変更線と「前日に着く」</h2>
      <p>
        日本から東へ太平洋を渡ると、日付変更線を越えるので日付が1日戻ります。夜に羽田を出てハワイやアメリカ本土に向かう便は、出発した日の<strong>朝（前日の日付）</strong>に着くことがあります。上の「フライトの到着時刻」は出発地と到着地の現地の日付を比べて「前日に着きます」と出します。帰りの便は逆に、日付が1日進みます。
      </p>

      <h2>サマータイムの切り替え日の注意</h2>
      <p>夏時間に入る日は、現地の時計が午前2時から3時へ1時間進められるので、<strong>2:00〜2:59 の時刻が存在しません</strong>。終わる日は1時台が2回あります。このツールはこうした時刻を入れられたとき、黙ってどちらかに丸めず、存在しないことを知らせるか、どちらの時刻かを選んでもらいます。</p>
      <p>会議の招待をカレンダーで送ると、切り替えの前後の週だけ相手の時刻が1時間ずれることがあります。アメリカとヨーロッパは切り替え日が2〜3週間違うので、その間だけアメリカとヨーロッパの時差も1時間縮みます。</p>

      <h2>サマータイムの規則</h2>
      <table>
        <thead>
          <tr>
            <th>地域</th>
            <th>期間（年に依存しない決まり）</th>
          </tr>
        </thead>
        <tbody>
          {DST_REGIONS.map((r) => (
            <tr key={r.id}>
              <td style={{ textAlign: 'left' }}>{r.label}</td>
              <td style={{ textAlign: 'left' }}>{r.rule}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        年ごとの日付は、上のツールの「サマータイム」の表に出しています。各国の制度変更（夏時間の廃止など）は、お使いのブラウザが持つタイムゾーンのデータ（IANA tz データベース）の更新で反映されます。<strong>航空券・会議の確定は、相手先や航空会社の案内で確かめてください。</strong>
      </p>
      <p>
        日本時間と UTC の変換やログの時刻を読むなら<Link href="/unix-jikan/">UNIX時間 変換</Link>、旅行の日数を数えるなら<Link href="/nissu-keisan/">日数計算</Link>も使えます。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="jisa" />

      <ToolMeta slug="jisa">
        時刻とサマータイムの判定は、お使いのブラウザの国際化 API（
        <a href="https://tc39.es/ecma402/" target="_blank" rel="nofollow noopener noreferrer">
          ECMA-402
        </a>
        ）が持つ{' '}
        <a href="https://www.iana.org/time-zones" target="_blank" rel="nofollow noopener noreferrer">
          IANA タイムゾーンデータベース
        </a>
        にもとづいて当サイトが実装しました（外部のサービスやライブラリは使っていません）。
      </ToolMeta>
    </>
  );
}
