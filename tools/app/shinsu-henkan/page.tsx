import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, webApplication } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import {
  decomposeFloat,
  negationSteps,
  numberBits,
  stepsDivide,
  stepsFraction,
  stepsHex,
  stepsWeights,
  toBase,
  toFloatBits,
} from '@/lib/shinsu';
import Calculator from './Calculator';

// 仕様: docs/features/shinsu-henkan.md

const title = '進数変換｜2進数・16進数・10進数の変換と2の補数・ビット演算・IEEE 754（途中式つき）';
const description =
  '2・8・10・16進数を同時に変換します。8/16/32/64ビットの2の補数（符号つき）の読み方、AND・OR・XOR・シフトを桁をそろえた筆算で、0.1 が2進数で割り切れない理由と IEEE 754 の単精度・倍精度の内訳（格納値と誤差）まで。手で解く途中式つきで、基本情報技術者試験や共通テスト「情報Ⅰ」の勉強にも。入力はブラウザの外に送りません。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/shinsu-henkan/` },
  robots: robotsFor('shinsu-henkan'),
};

// 本文の例は lib から作る（手で書いた数字が計算とずれないように）
const DIV_13 = stepsDivide(13n);
const WEIGHTS_10 = stepsWeights(0b1010n);
const HEX_1FB = stepsHex(0x1fbn);
const FRAC_0625 = stepsFraction(5n, 8n);
const NEG_5 = negationSteps(-5n, 8)!;
const F01 = toFloatBits('0.1', 64)!;
const F02 = toFloatBits('0.2', 64)!;
const F03 = toFloatBits('0.3', 64)!;
const SUM = decomposeFloat(numberBits(0.1 + 0.2), 64);
const F01_32 = toFloatBits('0.1', 32)!;

const g4 = (s: string) => s.replace(/(.{4})(?=.)/g, '$1 ');

const faq = [
  {
    q: '先頭が 0 の数（017 など）は 8 進数ですか？',
    a: '書く場所によって違います。C 言語や古い JavaScript では先頭の 0 が 8 進数の印でしたが、いまの JavaScript（厳格モード）や Python 3 では 0o17 のように 0o を付けるのが決まりで、017 は使えないかエラーになります。表計算ソフトや日常の数では 017 は 10 進数の 17 です。このツールは先頭の 0 を 8 進数とは読まず、10 進数の 17 として読み、8 進数のつもりなら 0o を付けるよう添えます。',
  },
  {
    q: '16 進数の A〜F はいくつですか？',
    a: 'A＝10、B＝11、C＝12、D＝13、E＝14、F＝15 です。16 進数の1桁は 0〜15 の16通りなので、10 以上を1文字で書くためにアルファベットを使います。1桁がちょうど2進数の4ビット（0000〜1111）にあたるので、2進数を4桁ずつ区切って置き換えると16進数になります。大文字・小文字は同じ意味です。',
  },
  {
    q: '2の補数と1の補数の違いは？',
    a: '1の補数は「全ビットを反転」しただけのもの、2の補数は「反転して1を足した」ものです。1の補数では 0000 0000（＋0）と 1111 1111（−0）の2つのゼロができてしまい、足し算のときに繰り上がりを1の位に戻す手間が要ります。2の補数ならゼロが1つで、符号を気にせずそのまま足し算・引き算ができるので、いまのコンピュータの整数はほぼすべて2の補数を使っています。',
  },
  {
    q: '単精度と倍精度の違いは？',
    a: `単精度（32 ビット）は符号1・指数8・仮数23 ビット、倍精度（64 ビット）は符号1・指数11・仮数52 ビットです。10 進数でおよそ7桁と16桁の精度の違いがあり、扱える大きさも単精度は約 3.4×10³⁸、倍精度は約 1.8×10³⁰⁸ までです。0.1 を格納すると、単精度では ${F01_32.stored}、倍精度では ${F01.stored} になります。JavaScript の数（Number）は倍精度です。`,
  },
  {
    q: 'chmod 755 の 755 は何進数ですか？',
    a: '8 進数です。1桁が3ビット（読み r＝4・書き w＝2・実行 x＝1）にあたり、7＝111（rwx）、5＝101（r-x）なので、755 は「所有者は読み書き実行、グループとその他は読みと実行」という意味になります。2進数にすると 111 101 101 です。上の欄に 0o755 と入れると、2進数・10進数（493）・16進数（1ED）で確かめられます。',
  },
];

const trail = breadcrumbFor('shinsu-henkan');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    webApplication({ name: '進数変換（2進数・16進数・2の補数・ビット演算）', slug: 'shinsu-henkan', description }),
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

const mono: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  overflowWrap: 'anywhere',
};

const th: React.CSSProperties = { textAlign: 'left', padding: '4px 6px' };
const td: React.CSSProperties = { padding: '4px 6px', borderTop: '1px solid var(--border)', verticalAlign: 'top', ...mono };
const table: React.CSSProperties = { borderCollapse: 'collapse', width: '100%', fontSize: 'var(--fs-sm)' };

const ext = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

/** 8 ビットの2の補数を時計の文字盤にした図（自前の SVG） */
function TwosClock() {
  const cx = 180;
  const cy = 150;
  const r = 110;
  // 時計の位置（0 が真上）と、そこに書くビット列・符号なし・符号つき
  const marks = [
    { u: 0, bits: '0000 0000', s: '0' },
    { u: 1, bits: '0000 0001', s: '1' },
    { u: 64, bits: '0100 0000', s: '64' },
    { u: 127, bits: '0111 1111', s: '127' },
    { u: 128, bits: '1000 0000', s: '−128' },
    { u: 192, bits: '1100 0000', s: '−64' },
    { u: 255, bits: '1111 1111', s: '−1' },
  ];
  const pos = (u: number, rr: number) => {
    const a = (u / 256) * 2 * Math.PI - Math.PI / 2;
    return { x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) };
  };
  return (
    <svg viewBox="0 0 360 300" role="img" aria-labelledby="twos-clock-title" style={{ width: '100%', maxWidth: 420, display: 'block', margin: '8px auto' }}>
      <title id="twos-clock-title">8 ビットの数を時計の文字盤に並べた図。0 から右回りに 127 まで進み、その次の 1000 0000 から −128 になって、1111 1111 の −1 で 0 に戻る</title>
      {/* 0〜127（正）と 128〜255（負）で弧の色を変える */}
      <path d={`M ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r}`} fill="none" stroke="var(--accent)" strokeWidth={10} opacity={0.35} />
      <path d={`M ${cx} ${cy + r} A ${r} ${r} 0 0 1 ${cx} ${cy - r}`} fill="none" stroke="var(--muted)" strokeWidth={10} opacity={0.35} />
      {marks.map((m) => {
        const p = pos(m.u, r);
        const t = pos(m.u, r + (m.u === 1 || m.u === 255 ? 30 : 24));
        const anchor = Math.abs(t.x - cx) < 8 ? 'middle' : t.x > cx ? 'start' : 'end';
        const dy = m.u === 0 ? -14 : m.u === 1 || m.u === 255 ? -6 : 0;
        return (
          <g key={m.u}>
            <circle cx={p.x} cy={p.y} r={4} fill="var(--text)" />
            <text x={t.x} y={t.y + dy} textAnchor={anchor} fontSize={10} fill="var(--text)" style={mono}>
              {m.bits}
            </text>
            <text x={t.x} y={t.y + dy + 13} textAnchor={anchor} fontSize={11} fontWeight={700} fill="var(--text)">
              {m.s}
            </text>
          </g>
        );
      })}
      <text x={cx} y={cy - 8} textAnchor="middle" fontSize={12} fill="var(--text)">右回りに＋1</text>
      <text x={cx} y={cy + 10} textAnchor="middle" fontSize={11} fill="var(--muted)">右半分：0〜127（先頭 0）</text>
      <text x={cx} y={cy + 26} textAnchor="middle" fontSize={11} fill="var(--muted)">左半分：−128〜−1（先頭 1）</text>
    </svg>
  );
}

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>進数変換（2進数・16進数・2の補数・ビット演算）</h1>
      {/* 日本語の文中で改行すると半角スペースが入ってしまうため、1文を1行に収めている */}
      <p className="lead">
        <code style={mono}>255</code>・<code style={mono}>0xFF</code>・<code style={mono}>0b1010</code>・<code style={mono}>-5</code>・<code style={mono}>0.1</code> などを入れると、<strong>2・8・10・16 進数を同時に</strong>出します。ビット幅を選べば<strong>2の補数（符号つき）</strong>の読み方、AND・OR・XOR・シフトは<strong>桁をそろえた筆算</strong>で、小数は2進数の循環と <strong>IEEE 754</strong> の内訳まで。手で解く途中式つきです。入力はどこにも送りません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>進数の変換のしかた（途中式の読み方）</h2>
      <p>上の「途中式」の表は、試験で手で解くときと同じ手順です。4つの表を、小さな数の例で1つずつ見ます。</p>

      <h3>10 進数 → 2 進数：2 で割った余りを下から読む</h3>
      <p>13 を 2 で割り続け、商が 0 になるまで余りを書きます。余りを<strong>下から上へ</strong>読むと2進数です。</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead><tr><th style={th}>割られる数</th><th style={th}>÷2 の商</th><th style={th}>余り</th></tr></thead>
          <tbody>
            {DIV_13.map((r) => (
              <tr key={String(r.dividend)}>
                <td style={td}>{String(r.dividend)}</td>
                <td style={td}>{String(r.quotient)}</td>
                <td style={{ ...td, fontWeight: 700 }}>{r.remainder}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>下から読んで <code style={mono}>{DIV_13.map((r) => r.remainder).reverse().join('')}</code>（＝13）です。</p>

      <h3>2 進数 → 10 進数：重みをかけて足す</h3>
      <p>右端から 2⁰＝1、2¹＝2、2²＝4、2³＝8 … と重みが倍になります。1 の桁の重みだけを足します。</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead><tr><th style={th}>ビット</th><th style={th}>重み</th><th style={th}>ビット×重み</th></tr></thead>
          <tbody>
            {WEIGHTS_10.rows.map((r) => (
              <tr key={r.power}>
                <td style={{ ...td, fontWeight: r.bit ? 700 : 400 }}>{r.bit}</td>
                <td style={td}>2<sup>{r.power}</sup>＝{String(r.weight)}</td>
                <td style={td}>{String(r.term)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p><code style={mono}>1010</code> は {WEIGHTS_10.rows.map((r) => String(r.term)).join('＋')}＝<strong>{String(WEIGHTS_10.total)}</strong> です。</p>

      <h3>2 進数 ⇔ 16 進数：4 ビットずつ区切って読む</h3>
      <p>2進数を<strong>右から4ビットずつ</strong>区切り（足りない左端は 0 で埋める）、それぞれを 0〜F の1文字に置き換えます。逆向きも同じ表で戻せます。</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead><tr><th style={th}>4 ビット</th><th style={th}>10 進</th><th style={th}>16 進</th></tr></thead>
          <tbody>
            {HEX_1FB.map((r, i) => (
              <tr key={i}>
                <td style={td}>{r.bits}</td>
                <td style={td}>{r.value}</td>
                <td style={{ ...td, fontWeight: 700 }}>{r.hex}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p><code style={mono}>{HEX_1FB.map((r) => r.bits).join(' ')}</code> は 16 進数で <code style={mono}>{HEX_1FB.map((r) => r.hex).join('')}</code>（10 進数で {String(0x1fbn)}）です。</p>

      <h3>小数 → 2 進数：2 をかけて整数部を上から読む</h3>
      <p>小数部に 2 をかけ、出てきた整数部（0 か 1）を取り出して、残りの小数部にまた 2 をかけます。取り出した数字を<strong>上から下へ</strong>読みます。</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead><tr><th style={th}>小数部</th><th style={th}>×2</th><th style={th}>整数部</th></tr></thead>
          <tbody>
            {FRAC_0625.rows.map((r, i) => (
              <tr key={i}>
                <td style={td}>{r.value}</td>
                <td style={td}>{r.doubled}</td>
                <td style={{ ...td, fontWeight: 700 }}>{r.digit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        0.625 は <code style={mono}>0.{FRAC_0625.rows.map((r) => r.digit).join('')}</code> で、小数部が 0 になったところで終わります。0.1 のように分母が 2 のべき乗でない小数は、いくらかけても 0 にならず、同じ小数部が戻ってきて<strong>循環</strong>します（0.1 は 0.0 0011 0011 …）。
      </p>

      <h2>2の補数とは（反転して1を足す理由）</h2>
      <p>
        8 ビットで表せるのは 0000 0000〜1111 1111 の 256 通りです。これを時計の文字盤のように輪に並べると、1111 1111 に 1 を足したところで（はみ出した9ビット目を捨てて）0000 0000 に戻ります。つまり <strong>1111 1111 は「あと 1 で 0 になる数」＝ −1</strong> と読めます。同じように、0 から左回りに数えた位置を負の数にしたものが2の補数です。
      </p>
      <TwosClock />
      <p>
        −5 は「足すと 0（＝256）になる数」なので、256−5＝251＝<code style={mono}>{g4(NEG_5.result)}</code> です。手で求めるときは、5（<code style={mono}>{g4(NEG_5.absolute)}</code>）を<strong>反転</strong>すると 255−5＝<code style={mono}>{g4(NEG_5.inverted)}</code>、<strong>1を足す</strong>と 256−5 になる、というのが「反転して1を足す」の理由です。先頭のビットが 1 なら負の数なので、符号つき 8 ビットの範囲は −128〜127 になります。
      </p>

      <h2>0.1 + 0.2 が 0.30000000000000004 になる理由</h2>
      <p>
        JavaScript や Python で <code style={mono}>0.1 + 0.2</code> を計算すると <code style={mono}>{String(0.1 + 0.2)}</code> と出ます。0.1・0.2・0.3 はどれも2進数で割り切れないので、倍精度（64 ビット）に入れた時点でいちばん近い値に丸められているからです。
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={table}>
          <thead><tr><th style={th}>入れた数</th><th style={th}>実際に格納される値（倍精度）</th></tr></thead>
          <tbody>
            <tr><td style={td}>0.1</td><td style={td}>{F01.stored}</td></tr>
            <tr><td style={td}>0.2</td><td style={td}>{F02.stored}</td></tr>
            <tr><td style={td}>0.1 + 0.2 の結果</td><td style={{ ...td, fontWeight: 700 }}>{SUM.stored}</td></tr>
            <tr><td style={td}>0.3</td><td style={td}>{F03.stored}</td></tr>
          </tbody>
        </table>
      </div>
      <p>
        0.1 と 0.2 はどちらも少し大きめに格納され、足した結果をさらに丸めると、0.3 の格納値（少し小さめ）より1つ上の値（16 進で <code style={mono}>{SUM.hex}</code>、0.3 は <code style={mono}>{F03.hex}</code>）になります。表示するときは「その値を区別できる最短の10進数」で書くので、0.3 とは別の数として <code style={mono}>{String(0.1 + 0.2)}</code> と出ます。お金の計算では、円や銭の整数にしてから計算すると避けられます。
      </p>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          {/* 格納値の長い数字が 360px で横にはみ出さないように */}
          <p style={{ overflowWrap: 'anywhere' }}>{f.a}</p>
        </div>
      ))}

      <h3>入力した数は送信されますか？</h3>
      <p>
        送信されません。計算はすべてお使いのブラウザの中で行い、共有用の URL も作りません。アクセス解析には「変換した」「ビット演算をした」といった操作の種類だけを送り、入れた数は送りません。
      </p>

      <AdUnit position="below-faq" />

      <RelatedTools current="shinsu-henkan" />

      <ToolMeta slug="shinsu-henkan">
        浮動小数点数は{' '}
        <a href="https://standards.ieee.org/ieee/754/6210/" {...ext}>IEEE 754-2019</a>
        （binary32・binary64、最近接偶数丸め）、整数と数の扱いは{' '}
        <a href="https://tc39.es/ecma262/#sec-ecmascript-language-types-number-type" {...ext}>ECMAScript 仕様の Number 型</a>
        ・
        <a href="https://tc39.es/ecma262/#sec-ecmascript-language-types-bigint-type" {...ext}>BigInt 型</a>
        にもとづいて当サイトが実装しました（外部のライブラリは使っていません）。出題範囲は{' '}
        <a href="https://www.ipa.go.jp/shiken/syllabus/gaiyou.html" {...ext}>IPA「試験要綱・シラバスについて」</a>
        と{' '}
        <a href="https://www.mext.go.jp/a_menu/shotou/new-cs/1384661.htm" {...ext}>文部科学省「平成29・30・31年改訂学習指導要領」</a>
        （高等学校 情報）を参照しました。例題は当サイトで作ったもので、試験の問題文は載せていません。このページは試験の実施団体とは関係ありません。
      </ToolMeta>
    </>
  );
}
