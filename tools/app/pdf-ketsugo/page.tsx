import type { Metadata } from 'next';
import Link from 'next/link';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import {
  ETAX_LIMIT_BYTES,
  ETAX_MAX_FILES,
  ETAX_MAX_SENDS,
  formatBytes,
  MAX_TOTAL_BYTES,
  MAX_TOTAL_PAGES,
} from '@/lib/pdf-pages';
import Calculator from './Calculator';

// 仕様: docs/features/pdf-ketsugo-bunkatsu.md

const title = 'PDF 結合・分割（送信なし）｜並べ替え・ページ削除・回転、e-Tax の14MBで分割';
const description =
  '複数の PDF を1つにまとめる、ページを抜き出す・消す・回す・並べ替える。処理はブラウザの中だけで、ファイルはどこにも送りません。e-Tax の添付（1回 14MB まで）に合わせた自動分割にも対応。登録不要';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/pdf-ketsugo/` },
  robots: robotsFor('pdf-ketsugo'),
};

const ETAX_URL = 'https://www.e-tax.nta.go.jp/imagedata/imagedata1.htm';
const LIMIT = formatBytes(ETAX_LIMIT_BYTES);

const faq = [
  {
    q: 'ファイルはどこかに送られますか？',
    a: '送りません。PDF の読み込み・結合・分割・書き出しは、お使いのブラウザの中だけで行います。このサイトは静的なファイルだけで動いていて、ファイルを受け取る仕組みを持っていません。処理の部品はページを開いた直後に先読みしているので、画面に「準備ができました」と出た後なら、通信を切っても最後まで動きます。結果はブラウザのメモリにあるだけで、ページを閉じると消えます。',
  },
  {
    q: 'e-Tax に PDF を添付するときの上限は？',
    a: `国税庁の案内では、1回の送信で PDF の合計 14.0MB・${ETAX_MAX_FILES} ファイルまで、1つの申告等に対して送信は ${ETAX_MAX_SENDS} 回までです。ほかに解像度（200dpi 相当以上）・階調・パスワードを付けないことなどの決まりがあります。このツールが合わせるのは容量とファイル数の上限だけで、解像度などの要件は判定しません。要件は国税庁の「添付書類のイメージデータによる提出について」で確かめてください。`,
  },
  {
    q: 'パスワード付きの PDF を結合できますか？',
    a: 'できません。開くのにパスワードが要る PDF に加えて、開くのにパスワードが要らなくても印刷や編集の制限（保護）が付いている PDF も、このツールでは扱えません。保護が付いたまま中身を組み替えると、壊れたファイルになることがあるためです。作成元のソフトで保護を外して保存し直してから選んでください。なお、e-Tax にはパスワードを付けた PDF は添付できません。',
  },
  {
    q: '結合すると画質は落ちますか？',
    a: '落ちません。ページの中身（文字・画像）はそのままコピーしてつなぐだけで、画像を圧縮し直すことはしません。そのぶん、ファイルを小さくする機能もありません。上限を超えるときは、ページの途中で切らずに複数のファイルへ分ける「上限サイズで分割」を使うか、スキャンするときの設定（解像度・カラー）を見直してください。',
  },
  {
    q: 'スマホでも使えますか？',
    a: '使えます。ファイルを選んで、各ページの ↑↓ のボタンで並べ替え、保存ボタンで1つずつ保存します。分割した結果も、ファイルごとに保存ボタンを並べます（スマホのブラウザは、続けて自動で保存すると2本目以降を止めることがあるため）。数十MBを超える大きなファイルは、端末のメモリによっては途中で止まることがあります。',
  },
  {
    q: '何ファイル・何ページまで扱えますか？',
    a: `合計 ${formatBytes(MAX_TOTAL_BYTES)}・${MAX_TOTAL_PAGES.toLocaleString('ja-JP')} ページまでを目安にしています。それを超えるファイルを選ぶと、端末が固まらないように読み込みを止めて、その旨を表示します。複数のファイルに分けたときは、e-Tax で送るなら何回の送信に分けることになるか（1回の送信は合計 14.0MB・${ETAX_MAX_FILES} ファイルまで）の目安と、1つの申告等の上限（${ETAX_MAX_SENDS} 回・154.0MB）を超えるかどうかも表示します。`,
  },
];

const trail = breadcrumbFor('pdf-ketsugo');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: 'PDF 結合・分割（送信なし）', slug: 'pdf-ketsugo', description }),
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

const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>PDF 結合・分割（送信なし）</h1>
      {/* 日本語の文中で改行すると半角スペースが入ってしまうため、1文を1行に収めている */}
      <p className="lead">
        <strong>処理はこの画面の中だけで、ファイルはどこにも送りません。</strong>
        複数の PDF を1つにまとめる、ページを抜き出す・消す・回す・並べ替える、決まったサイズ（e-Tax の添付は1回 {LIMIT} まで）に収まるように分ける、ができます。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>使い方</h2>
      <ol>
        <li>PDF をドラッグ&ドロップするか、「ファイルを選ぶ」で選びます（複数可）。</li>
        <li>ファイルの順番は ↑↓ で入れ替えます。ページごとの ↑↓・回転・削除で、1ページ単位でも整えられます。</li>
        <li>「1つにまとめて保存」で結合、「ページ指定で抜き出し」で選んだページだけ、「◯ページごとに分割」「上限サイズで分割」で複数のファイルにします。</li>
        <li>できたファイルは、ファイルごとの保存ボタンで保存します。</li>
      </ol>
      <p>
        ページ指定は「1-3, 5, 8-」のように書きます（8- は 8 ページから最後まで）。数字は、いまの並び（ページの一覧の番号）で数えます。全角の数字や「〜」でも読めます。
      </p>

      <h2>e-Tax の「1回 14MB」に合わせて分ける</h2>
      <p>
        医療費の領収書・寄附金の受領証明書・源泉徴収票などを PDF にして e-Tax に添付するとき、<strong>1回の送信で PDF の合計 14.0MB・{ETAX_MAX_FILES} ファイルまで</strong>、1つの申告等に対して送信は {ETAX_MAX_SENDS} 回（合計 154.0MB）までという上限があります。14.0MB は1ファイルの上限ではなく、1回の送信に添付するファイルの合計です。
      </p>
      <p>
        「上限サイズで分割」は、ページの順番を保ったまま、各ファイルが上限（既定は {LIMIT}＝14,000,000 バイト。ほかの手続きに合わせて変えられます）以下になるように分けます。分けたファイルは、合計が 14.0MB 以内になる組ごとに別々の送信で添付します。たとえば 30MB の書類を 13MB・13MB・4MB に分けたら、13＋13 は 14.0MB を超えるので、送信は3回に分かれます。分けた結果の下に、何回の送信になるかの目安と、どのファイルをどの回に入れるかを表示します。
      </p>
      <p>
        分けるとき、フォントや画像などページ同士で共有している部品は、分けた先のファイルそれぞれに入ります。そのため、ページのおおよその大きさで区切りを決めたあと、実際に書き出したサイズを測り、超えていればその区切りをさらに分けます。1ページだけで上限を超えるときは、それ以上は分けられないので、そのページを表示します（スキャンの解像度やカラーの設定を見直してください）。
      </p>
      <p>
        このツールは解像度（200dpi 相当以上）や階調の要件を判定しません。e-Tax に出す前に、国税庁の案内で要件を確かめてください。確定申告が要るかどうかは <Link href="/kakutei-shinkoku-hantei/">確定申告が必要か 判定</Link>、医療費控除の額は <Link href="/iryohi-kojo/">医療費控除 計算機</Link> で確かめられます。
      </p>

      <h2>写真やスキャンの画像は</h2>
      <p>
        このツールが扱うのは PDF だけです。写真（JPEG・PNG）を小さくしたいときは <Link href="/gazo-resize/">画像リサイズ・圧縮</Link> を使ってください。こちらも画像をどこにも送りません。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="pdf-ketsugo" />

      <ToolMeta slug="pdf-ketsugo">
        e-Tax の上限は国税庁{' '}
        <a href={ETAX_URL} {...ext}>
          「添付書類のイメージデータによる提出について」
        </a>
        （2026年12月16日に確認）にもとづいています。PDF の読み書きには、オープンソースのライブラリ @cantoo/pdf-lib（MIT ライセンス）をこのページの中で読み込んで使っています（ファイルはサーバーに送信されません）。
      </ToolMeta>
    </>
  );
}
