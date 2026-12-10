import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import { DIFFERENT_CAPITAL_CODES, findPrefecture, REGIONS, codesOf } from '@/lib/nihon-chizu';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import GameIcon from '@/app/GameIcon';
import Game from './Game';

/**
 * 日本地図パズル（都道府県）のページ。
 *
 * 仕様: docs/features/game-nihon-chizu-puzzle.md
 *
 * - 本文は**保護者に向けて**書く（子ども単独の利用を前提にしない。迷路の「子ども向けと広告」と同じ）
 * - 印刷物の配布は迷路の決定に従う。いまは案 (b)：**家庭での利用まで**。学校・教室での配布には触れない
 * - 広告は棚と地図のすぐ近くに置かない（Game の下に「はじめから」の行を挟み、そのさらに下）
 * - 出典「国土地理院 地球地図日本（加工して作成）」をページの下に書く
 */

const title = '日本地図パズル｜都道府県をはめて覚える（無料・登録なし）';
const description =
  '無料の日本地図パズル。47都道府県のピースを地図の正しい場所にはめて覚えます。北海道・東北から九州・沖縄まで地方ごとの7面と全国の面、県名を見て地図をタップする「どこ？クイズ」、4択の県庁所在地クイズ、今日の1問、A4の白地図の印刷つき。スマホ・PCで遊べます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/nihon-chizu/` },
  robots: robotsFor('nihon-chizu'),
};

const faq = [
  {
    q: 'スマホで小さい県（東京・大阪・香川など）に置けません',
    a: '地方ごとの面では、その地方を画面いっぱいに描くので、小さい県も大きく表示されます。全国の面では、ピースを選んでから小さい県のあたりをタップすると、近くの県を最大3つ拡大した吹き出しが出るので、その中から選んでください。2本指で地図を拡大することもできます。',
  },
  {
    q: '東京都の県庁所在地は何と答えればよいですか？',
    a: '東京都の県庁所在地（都庁所在地）は、ふつう「東京」と答えます。都庁があるのは新宿区です。東京都は市ではないので「◯◯市」とは書けず、このゲームでは「東京（新宿区）」と表示し、4択では「東京」を正解にしています。',
  },
  {
    q: '印刷した白地図は使ってよいですか？',
    a: 'ご家庭で、お子さんと練習するために印刷してお使いください。「白地図を印刷」で、県境と番号だけの白地図と、番号・都道府県・県庁所在地の答えの表がA4に出ます。広告やボタンは紙に出ず、出典とページの場所（hasokon.com/games/nihon-chizu/）だけが入ります。',
  },
  {
    q: '北方領土・竹島・尖閣諸島はどう描いていますか？',
    a: '国土地理院の地図に合わせて、北方領土（択捉島・国後島・色丹島・歯舞群島）は北海道、竹島は島根県、尖閣諸島は沖縄県に含めて描いています。地図は国土地理院の「地球地図日本」を加工して作っています。',
  },
  {
    q: '離島のピースはどうなっていますか？',
    a: '伊豆諸島・小笠原諸島（東京都）、奄美群島（鹿児島県）、先島諸島（沖縄県）などの離島は地図に描いていますが、ピースの形と置く場所の判定は本土側（沖縄県は沖縄島のあたり）で行います。沖縄県と北緯30度より南の鹿児島県の島は、地図の左下の枠に縮めて描いています。',
  },
  {
    q: '間違えると減点されますか？',
    a: '減点はありません。違う場所に置いたピースは棚に戻り、かかった時間と間違えた回数だけを記録します。記録はこの端末のブラウザの中だけに保存され、送信はしません。',
  },
];

const trail = breadcrumbFor('nihon-chizu');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: '日本地図パズル',
      url: `${SITE_URL}/nihon-chizu/`,
      gamePlatform: 'Web Browser',
      applicationCategory: 'Game',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'JPY' },
      publisher: { '@id': `${SITE_URL}/#publisher` },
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

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>日本地図パズル</h1>
      {/* リード文は1行に収める（2行にすると地図が画面の外へ出る） */}
      <p className="lead">47都道府県のピースを地図にはめて覚える。</p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊びかた</h2>
      <ol>
        <li>
          <strong>パズル</strong>：棚のピース（県の形）を、地図の正しい場所へ置きます。パソコンはドラッグ、
          スマホは<strong>ピースをタップで選んでから、地図をタップ</strong>します
        </li>
        <li>正しい場所に置くと、県名（ふりがな）と県庁所在地が出ます。違う場所では棚に戻ります（減点はありません）</li>
        <li>
          面は地方ごとの7面（{REGIONS.map((r) => `${r.name}${codesOf(r.id).length}`).join('・')}）と、47ピースの全国。
          地方の面をクリアすると、全国の面でその地方のピースに色がつきます
        </li>
        <li>
          <strong>どこ？クイズ</strong>：県名が出たら、地図でその県をタップします。10問と47問の2つ。間違えると正しい県が光ります
        </li>
        <li>
          <strong>県庁所在地クイズ</strong>：光っている県の県庁所在地を4択で選びます。47都道府県すべてと、
          県名と県庁所在地の名前が違う{DIFFERENT_CAPITAL_CODES.length}都道県だけの2つ
        </li>
        <li>
          <strong>今日の1問</strong>：日付で決まる「今日の地方」のパズルと、どこ？クイズ10問。同じ日なら誰が開いても同じ問題です
        </li>
      </ol>
      <p>
        ピースは回しません（向きは地図と同じです）。棚のピースには県名を書いていないので、形で覚えます。
        地図はマウスのホイールや2本指で拡大でき、拡大したらドラッグで動かせます。「全体」で元の大きさに戻ります。
        お子さんと一緒に、地方ごとの面から始めるのがおすすめです。
      </p>

      <h2>覚え方のコツ</h2>
      <ul>
        <li>
          <strong>地方ごとに覚える</strong>：いきなり47を覚えるより、関東の7、四国の4のように地方ごとに区切ると覚えやすくなります。
          地方の面で形と位置に慣れてから全国の面に進みましょう
        </li>
        <li>
          <strong>海に面していない県</strong>：栃木・群馬・埼玉・山梨・長野・岐阜・滋賀・奈良の8県です。まわりの県といっしょに覚えると位置を間違えにくくなります
        </li>
        <li>
          <strong>形の似た県の見分け方</strong>：鳥取（横に細長い）と島根（さらに西へ長く、隠岐の島がある）、
          山形（日本海側）と宮城（太平洋側）、福井（若狭湾を囲む弓の形）と石川（北へのびる能登半島）のように、
          となりの県や海との位置で見分けます
        </li>
        <li>
          <strong>県庁所在地</strong>：名前が県名と違うのは
          {DIFFERENT_CAPITAL_CODES.map((c) => `${findPrefecture(c).name.replace(/[都道府県]$/, '')}（${findPrefecture(c).capital}）`).join('・')}
          の{DIFFERENT_CAPITAL_CODES.length}都道県です。埼玉県の県庁所在地は<strong>ひらがな</strong>の「さいたま市」です
        </li>
        <li>
          <strong>東京都</strong>：東京都の県庁所在地（都庁所在地）は、ふつう「東京」と答えます。都庁があるのは新宿区です
        </li>
      </ul>

      <h2>白地図の印刷</h2>
      <ul>
        <li>「白地図を印刷」を押すと、県境と番号（1〜47）だけの白地図がA4の1枚目に、番号・都道府県・県庁所在地の答えの表が2枚目に出ます</li>
        <li>名前と日づけを書く欄つき。ご家庭での練習用にお使いください。印刷には広告やボタンは入りません</li>
      </ul>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <p className="nc-source">
        出典：国土地理院 地球地図日本（加工して作成）。県名・県庁所在地は総務省・各都道府県の公表どおりです。
      </p>

      <AdUnit position="below-faq" />

      <h2>他のゲーム</h2>
      <div className="game-grid">
        {publicGames
          .filter((g) => g.slug !== 'nihon-chizu')
          .map((g) => (
            <Link key={g.slug} className="game-card" href={`/${g.slug}/`}>
              <div className="icon" aria-hidden="true">
                <GameIcon name={g.icon} />
              </div>
              <div className="name">{g.name}</div>
              <div className="desc">{g.description}</div>
            </Link>
          ))}
      </div>
    </>
  );
}
