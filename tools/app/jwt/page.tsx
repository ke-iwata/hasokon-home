import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { SAMPLE_TOKEN, analyzeJwt, type JwsAnalysis } from '@/lib/jwt';
import Calculator from './Calculator';

// 仕様: docs/features/jwt-decode.md

const title = 'JWT デコード・検証｜exp を日本時間で、署名も確認（トークンは送信しません）';
const description =
  'JWT を貼るとヘッダー・ペイロード・署名に分けて JSON を整形し、exp・iat・nbf を日本時間と「あと何分で切れるか」で表示。HS256 の共有鍵や RS256・ES256 の公開鍵（PEM・JWK）を入れれば署名も検証し、alg: none やアルゴリズムの取り違えを警告します。トークンも鍵も送信・保存しません。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/jwt/` },
  robots: robotsFor('jwt'),
};

// 本文の例は lib の関数で作る（手で書いた値が間違っていないように）
const SAMPLE = analyzeJwt(SAMPLE_TOKEN) as JwsAnalysis;
const [SAMPLE_H, SAMPLE_P] = SAMPLE.parts;

const faq = [
  {
    q: 'JWT は暗号化されていますか？',
    a: 'ふつうの JWT（署名つきの JWS）は暗号化されていません。ヘッダーとペイロードは base64url という書き方で文字に置き換えてあるだけなので、誰でも元に戻して読めます。署名は「書き換えられていないか」を確かめるためのもので、中身を隠すものではありません。パスワードや個人情報をペイロードに入れないでください。中身を隠したいときは、暗号化された JWT（JWE）を使います。',
  },
  {
    q: 'exp を日本時間にするには？',
    a: 'exp・iat・nbf は、1970年1月1日0時（UTC）からの秒数（UNIX 時間）です。日本時間はそこから9時間進んでいます。上にトークンを貼ると、日本時間の日時と「あと14分」「期限切れ（3時間前）」のような残り時間を並べます。13桁の値はミリ秒で入っている可能性があるので、その旨も出します。',
  },
  {
    q: '署名の検証には何が要りますか？',
    a: 'ヘッダーの alg によって違います。HS256・HS384・HS512 は、発行した側と同じ共有鍵（文字列）が要ります。RS256・PS256・ES256・EdDSA などは、発行した側の公開鍵（PEM の -----BEGIN PUBLIC KEY----- か JWK）が要ります。秘密鍵は要りません。証明書しか無いときは、openssl x509 -pubkey -noout で公開鍵を取り出してから貼ってください。',
  },
  {
    q: '本物のトークンを貼っても大丈夫ですか？',
    a: 'このページはトークンや鍵を送信も保存もしません。ただし、ブラウザの拡張機能などは画面の内容を読めることがあります。期限切れのトークンやテスト用の鍵で試すのが確実です。',
  },
];

const trail = breadcrumbFor('jwt');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: 'JWT デコード・検証', slug: 'jwt', description }),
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

const codeStyle: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  overflowWrap: 'anywhere',
  wordBreak: 'break-all',
  fontSize: '0.85rem',
};

const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>JWT デコード・検証</h1>
      {/* 日本語の文中で改行すると半角スペースが入ってしまうため、1文を1行に収めている */}
      <p className="lead">
        <strong>この画面の中だけで解読し、トークンも鍵もどこにも送りません。</strong>
        JWT を貼るとヘッダー・ペイロード・署名に分けて JSON を整形し、有効期限（exp）を日本時間と「あと何分」で出します。鍵を入れれば署名も検証します。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>JWT の 3 つの部分</h2>
      <p>
        JWT（JSON Web Token、RFC 7519）は、「.」で区切った 3 つの部分でできています。1 つ目がヘッダー（署名の方式など）、2 つ目がペイロード（ユーザーの ID や有効期限など、トークンの中身）、3 つ目が署名です。ヘッダーとペイロードは JSON を base64url で文字にしたもので、どちらも「eyJ」で始まります（{'「{"」'} を base64url にするとこの形になるため）。
      </p>
      <p>
        たとえば上の「サンプルを入れる」のトークンは、ヘッダーが <code style={codeStyle}>{SAMPLE_H}</code>、ペイロードが <code style={codeStyle}>{SAMPLE_P.slice(0, 40)}…</code> で始まります。
      </p>

      <h2>ペイロードは暗号化ではない</h2>
      <p>
        ペイロードは誰でも読めます。署名があっても、中身は隠れていません。メールアドレスや電話番号のような値がペイロードに入っていると、このページでも警告を出します。ブラウザに保存されたトークンやログに残ったトークンから、中身がそのまま読めてしまうからです。
      </p>
      <PublicToolLink slug="base64">
        <p>
          base64url そのものの仕組みは <ToolLink slug="base64">Base64 エンコード・デコード</ToolLink> で見られます。
        </p>
      </PublicToolLink>

      <h2>exp・iat・nbf の読み方</h2>
      <ul>
        <li>
          <strong>exp</strong>（有効期限）：この時刻<strong>ちょうど以後</strong>は受け付けません（RFC 7519 4.1.4）。
        </li>
        <li>
          <strong>iat</strong>（発行した時刻）：トークンを作った時刻です。
        </li>
        <li>
          <strong>nbf</strong>（使い始め）：この時刻より前は受け付けません。
        </li>
        <li>
          <strong>auth_time</strong>：OpenID Connect の ID トークンで、ユーザーがログインした時刻です。
        </li>
      </ul>
      <p>
        どれも 1970年1月1日0時（UTC）からの<strong>秒数</strong>です。JavaScript の Date.now() はミリ秒なので、1000 で割らずに入れると 13 桁になり、遠い未来の日付になります。受け取る側はサーバーどうしの時計のずれに備えて数十秒〜数分の猶予を持たせることが多いので、期限の直前・直後は判定が分かれることがあります。
      </p>
      <PublicToolLink slug="unix-jikan">
        <p>
          UNIX 時間そのものの変換は <ToolLink slug="unix-jikan">UNIX時間 変換</ToolLink> でもできます。
        </p>
      </PublicToolLink>

      <h2>署名の検証で何が分かるか</h2>
      <p>
        署名が正しければ、「その鍵を持っている人が作ったトークンで、作ったあと 1 文字も書き換えられていない」ことが分かります。逆に、期限が切れていないか・自分宛て（aud）か・発行者（iss）が正しいかは、署名とは別に確かめる必要があります。
      </p>
      <p>
        HS256 などの HMAC は、発行する側と受け取る側が同じ共有鍵を持ちます。共有鍵を知っていればトークンを作れてしまうので、<strong>共有鍵そのものが秘密</strong>です。RS256・ES256・EdDSA などは、秘密鍵で署名し、公開鍵で検証します。検証に秘密鍵は要りません。このページは秘密鍵が貼られたら検証せずに知らせます。
      </p>

      <h2>alg: none とアルゴリズムの取り違え</h2>
      <p>
        ヘッダーの alg が <code style={codeStyle}>none</code> のトークンには署名がありません。受け取る側が alg: none を受け付けてしまうと、誰でも好きな中身のトークンを作れます。受け取る側で拒否する設定にしてください。
      </p>
      <p>
        もう 1 つ有名なのが「アルゴリズムの取り違え」です（RFC 8725 3.1）。RS256 の公開鍵で検証しているサーバーに、alg を HS256 に書き換えたトークンを送ると、ライブラリによっては<strong>公開鍵の文字列を共有鍵として</strong>HMAC を計算してしまいます。公開鍵は誰でも手に入るので、署名を偽造できます。受け取る側は alg をトークンから信じず、鍵ごとに使う方式を決めておくのが安全です。このページでは、HS256 のトークンに公開鍵を入れたときに警告します。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="jwt" />

      <ToolMeta slug="jwt">
        JWT は{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc7519" {...ext}>
          RFC 7519
        </a>
        、署名（JWS）は{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc7515" {...ext}>
          RFC 7515
        </a>
        、鍵の形式（JWK）は{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc7517" {...ext}>
          RFC 7517
        </a>
        、アルゴリズムは{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc7518" {...ext}>
          RFC 7518
        </a>
        ・{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc8037" {...ext}>
          RFC 8037
        </a>
        、注意点は{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc8725" {...ext}>
          RFC 8725（JWT のベストプラクティス）
        </a>
        にもとづいて当サイトが実装しました（署名の検証はブラウザの Web Crypto だけを使い、外部のサービスやライブラリは使っていません）。
      </ToolMeta>
    </>
  );
}
