import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import PublicToolLink, { ToolLink } from '@/app/PublicToolLink';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import { VERSIONS, formatJst, parse, v4CollisionProbability, type ParsedId } from '@/lib/uuid';
import Calculator from './Calculator';

// 仕様: docs/features/uuid-seisei.md

const title = 'UUID 生成・解析（v4・v7・ULID）｜作成時刻を日本時間で';
const description =
  'UUID v4・v7・ULID をまとめて生成。貼った UUID の版を判定し、v7・ULID・v1 の作成時刻を日本時間で表示。SQL の IN 句・JSON 配列でコピーでき、ブラウザの外には送信しません。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/uuid/` },
  robots: robotsFor('uuid'),
};

// 本文の例は lib の関数で作る（手で書いた値が間違っていないように）
const EXAMPLE_V7 = '017F22E2-79B0-7CC3-98C4-DC0C0C07398F';
const EXAMPLE = parse(EXAMPLE_V7) as ParsedId;
const EXAMPLE_JST = formatJst(EXAMPLE.timeMs as number);

/** 10 億個で衝突する確率の桁（10 の何乗か） */
const COLLISION_EXP = Math.round(Math.log10(v4CollisionProbability(1e9)));

const faq = [
  {
    q: 'UUID は本当に重複しないの？',
    a: `v4 は 128 ビットのうち 122 ビットが乱数です。n 個作ったときに 1 組でも重なる確率は、およそ n² ÷ 2¹²³ です。10 億個（10⁹）作っても約 10 の ${-COLLISION_EXP} 乗分の 1 で、事実上は重なりません。重複が見つかったときは、乱数の偏り（壊れた乱数の実装）か、同じ値をコピーした誤りを疑います。`,
  },
  {
    q: 'v7 の時刻はどこまで正確？',
    a: `v7 の先頭 48 ビットは UNIX 時間のミリ秒です。たとえば ${EXAMPLE_V7} は ${EXAMPLE_JST}（日本時間）に作られた値です。ただし、作った機械の時計がずれていればその分ずれます。また、同じミリ秒にたくさん作ると、順番を保つために時刻を数ミリ秒先に進めることがあります。`,
  },
  {
    q: 'ULID と UUID の違いは？',
    a: 'どちらも 128 ビットです。ULID は先頭 48 ビットがミリ秒の時刻、残り 80 ビットが乱数で、Crockford Base32 という 32 種類の文字で 26 文字に書きます。UUID は 16 進で 36 文字（ハイフンつき）に書き、版と変種のビットを持ちます。同じ 128 ビットなので相互に変換でき、このページの「読む」で両方の形を並べます。ULID には版のビットが無いので、UUID の列に入れても v7 にはなりません。',
  },
  {
    q: 'GUID と UUID は同じ？',
    a: 'GUID は Microsoft の呼び方で、中身はふつうの UUID と同じです。ただし Windows の内部ではバイト順が異なる表記（先頭 3 区切りをリトルエンディアンで並べる）を使うことがあり、同じ ID が別の 16 進に見えることがあります。変種が Microsoft の値を貼ると、並べ替えた値も出します。',
  },
  {
    q: 'PostgreSQL・MySQL で v7 を使うには？',
    a: 'PostgreSQL は 18 から uuidv7() で v7 を作れ、uuid_extract_timestamp() で時刻を取り出せます。MySQL は UUID_TO_BIN(\'…\') で BINARY(16) に入れます。UUID_TO_BIN の第 2 引数（swap_flag）に 1 を渡すのは v1 を時刻順に並べ替えるための指定で、v7 には付けません。v7 は先頭がもともと時刻なので、1 を付けると逆に並びが崩れます。',
  },
  {
    q: 'ここで作った UUID は記録される？',
    a: '記録されません。生成も解析もブラウザの中だけで行い、値を送信・保存することはありません。アクセス解析には「作った」「読んだ」という操作の種類だけを送り、値そのものは送りません。',
  },
];

const trail = breadcrumbFor('uuid');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: 'UUID 生成・解析（v4・v7・ULID）', slug: 'uuid', description }),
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

const CHOOSE: { use: string; pick: string; why: string }[] = [
  { use: 'データベースの主キー', pick: 'v7（か ULID）', why: '作った順に並ぶので、B-tree のインデックスが散らばらない' },
  { use: '会員番号・招待 URL など外に見せる ID', pick: 'v4', why: 'v7・ULID は作成時刻が読める。v4 には何も入っていない' },
  { use: '同じ入力から毎回同じ ID がほしい', pick: 'v5', why: '名前空間＋名前から決まる。v3（MD5）より v5（SHA-1）' },
  { use: '既存のシステムに合わせる', pick: 'いま使っている版のまま', why: '混ぜると並び順や桁の扱いがそろわない' },
];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>UUID 生成・解析（v4・v7・ULID）</h1>
      {/* 日本語の文中で改行すると半角スペースが入ってしまうため、1文を1行に収めている */}
      <p className="lead">
        UUID v4・v7・ULID を 1〜1,000 個まとめて作り、SQL の IN 句や JSON 配列の形でコピーできます。貼った UUID の版（v1〜v8）を見分け、v7・ULID・v1 に入っている<strong>作成時刻を日本時間で</strong>出します。<strong>値はどこにも送信しません。</strong>
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>v4 と v7、どちらを使う？</h2>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th scope="col">使いみち</th>
              <th scope="col">おすすめ</th>
              <th scope="col">理由</th>
            </tr>
          </thead>
          <tbody>
            {CHOOSE.map((r) => (
              <tr key={r.use}>
                <td>{r.use}</td>
                <td>
                  <strong>{r.pick}</strong>
                </td>
                <td>{r.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        v4 は全部が乱数なので、主キーにすると新しい行がインデックスのあちこちに入り、データが増えるほど書き込みが遅くなります。v7 は先頭がミリ秒の時刻なので、新しい行は常に末尾に入ります。そのかわり、<strong>v7 の ID を見れば作成時刻が分かります</strong>。登録日を知られたくない ID を外に出すときは v4 を使います。
      </p>

      <h2>版の早見表（13 文字目）</h2>
      <p>
        UUID の 13 文字目（2 つ目のハイフンの直後）が版です。たとえば <code style={codeStyle}>{EXAMPLE_V7}</code> は 13 文字目が「{EXAMPLE_V7[14]}」なので v{EXAMPLE.version} です。17 文字目（3 つ目のハイフンの直後）が 8・9・a・b なら、ふつうの UUID（RFC 9562 の変種）です。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th scope="col">版</th>
              <th scope="col">中身</th>
              <th scope="col">メモ</th>
            </tr>
          </thead>
          <tbody>
            {VERSIONS.map((v) => (
              <tr key={v.version}>
                <td>
                  <strong>v{v.version}</strong>
                </td>
                <td>{v.name}</td>
                <td>{v.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        全部が 0 の <code style={codeStyle}>00000000-0000-0000-0000-000000000000</code> は Nil、全部が f の値は Max という特別な UUID で、「まだ決まっていない」「上限」を表すのに使います。
      </p>

      <h2>作成時刻の読み方</h2>
      <ul>
        <li>
          <strong>v7・ULID</strong>：先頭 48 ビットが 1970-01-01（UTC）からのミリ秒です。
        </li>
        <li>
          <strong>v1・v6</strong>：1582-10-15 からの 100 ナノ秒の数です（グレゴリオ暦が始まった日）。v1 は下位から並べているので、文字列の順が時刻の順になりません。v6 は同じ時刻を上位から並べ直した版です。
        </li>
        <li>
          <strong>v4・v5・v3・v8</strong>：時刻は入っていません（v8 は作る側が自由に決める形で、時刻とは限りません）。
        </li>
      </ul>
      <PublicToolLink slug="unix-jikan">
        <p>
          ミリ秒の数字そのものは <ToolLink slug="unix-jikan">UNIX時間 変換</ToolLink> でも日本時間にできます。
        </p>
      </PublicToolLink>
      <PublicToolLink slug="jwt">
        <p>
          JWT の jti（トークンの ID）に UUID が入っていることがあります。トークンの中身は <ToolLink slug="jwt">JWT デコード・検証</ToolLink> で読めます。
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

      <RelatedTools current="uuid" />

      <ToolMeta slug="uuid">
        UUID の版・変種・v7 の構造と単調増加の方法は{' '}
        <a href="https://www.rfc-editor.org/rfc/rfc9562" {...ext}>
          RFC 9562
        </a>
        、ULID は{' '}
        <a href="https://github.com/ulid/spec" {...ext}>
          ULID Spec
        </a>
        、MySQL の UUID_TO_BIN は{' '}
        <a href="https://dev.mysql.com/doc/refman/8.0/en/miscellaneous-functions.html#function_uuid-to-bin" {...ext}>
          MySQL 8.0 Reference Manual
        </a>
        、PostgreSQL の uuidv7() は{' '}
        <a href="https://www.postgresql.org/docs/18/functions-uuid.html" {...ext}>
          PostgreSQL 18 のドキュメント
        </a>
        にもとづいて当サイトが実装しました（RFC 9562 付録のテストベクタで検証しています。乱数はブラウザの crypto.getRandomValues だけを使い、外部のサービスやライブラリは使っていません）。
      </ToolMeta>
    </>
  );
}
