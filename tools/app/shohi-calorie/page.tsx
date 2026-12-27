import type { Metadata } from 'next';
import { robotsFor, SITE_URL } from '@/lib/registry';
import AdUnit from '@/app/AdUnit';
import { breadcrumbFor, breadcrumbList, PUBLISHER_REF, toolUpdatedAt } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import RelatedTools from '@/app/RelatedTools';
import ToolMeta from '@/app/ToolMeta';
import {
  activitiesIn,
  activityLabel,
  COMPENDIUM_URL,
  METS_CATEGORIES,
  METS_DATA_CHECKED_AT,
  METS_TABLE_PDF_URL,
} from '@/lib/mets-table';
import { GUIDE_2023, GUIDE_SUMMARY_PDF_URL, GUIDE_URL, kcalOf, OLD_FORMULA_FACTOR, roundKcal } from '@/lib/shohi-calorie';
import { activityCount, description, exampleKcal, faq, title } from './copy';
import Calculator from './Calculator';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/shohi-calorie/` },
  robots: robotsFor('shohi-calorie'),
};

/** '2026-12-27' → '2026年12月27日' */
const ja = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

/** 本文の表の条件（体重60kg・30分） */
const TABLE_WEIGHT = 60;
const TABLE_MINUTES = 30;

const trail = breadcrumbFor('shohi-calorie');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: '消費カロリー 計算機（運動・家事・通勤）',
      url: `${SITE_URL}/shohi-calorie/`,
      applicationCategory: 'HealthApplication',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      dateModified: toolUpdatedAt('shohi-calorie'),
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

const left = { textAlign: 'left' } as const;
const link = { target: '_blank', rel: 'nofollow noopener noreferrer' } as const;

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>消費カロリー 計算機（運動・家事・通勤）</h1>
      <p className="lead">
        体重と、その日にした活動・時間を入れると、消費カロリーを出します。改訂第2版『身体活動のメッツ(METs)表』（2024年版）から選んだ主な{activityCount}
        活動を何行でも足せて、1日分の合計と週のメッツ・時が分かります。入力した値は送信しません。
      </p>

      <Calculator />

      <AdUnit position="below-tool" />

      <h2>メッツ（METs）とは</h2>
      <p>
        メッツは、その活動が安静にしているときの何倍のエネルギーを使うかを表す数字です。座って安静にしている状態が 1 メッツ、ふつうの速さで歩くのが
        約 3〜4 メッツ、ジョギングが約 7.5 メッツです。「メッツ × 時間」をメッツ・時と呼び、身体活動の量の目安に使います。
      </p>
      <p>
        この計算機の値は、米国の研究者がまとめた Compendium of Physical Activities の2024年版を、産業技術総合研究所・医薬基盤・健康・栄養研究所が日本語にした
        改訂第2版『身体活動のメッツ(METs)表』成人版（1111活動）から写しています。値は表のまま変えておらず、表の1行を画面の1行にしています。
      </p>

      <h2>式と「×{OLD_FORMULA_FACTOR}」の違い</h2>
      <p>
        改訂第2版の式は「消費カロリー（kcal）＝ メッツ値 × 体重（kg）× 活動時間（時間）」です。3 METs の活動を体重 50kg の人が 30 分すると {exampleKcal} kcal
        になります。
      </p>
      <p>
        自治体のページなどには「メッツ・時 × 体重 × {OLD_FORMULA_FACTOR}」の式も多く残っています。以前の運動指針で使われていた簡易式で、この計算機より約 5%
        大きく出ます。この計算機は改訂第2版の記載に合わせて {OLD_FORMULA_FACTOR} を掛けていません。
      </p>

      <h2>正味の消費カロリー</h2>
      <p>
        上の式の値は、安静にしていても使う分（1 メッツ）を含んだ総量です。「その活動をしたせいで増えた分」を知りたいときは、（メッツ − 1）× 体重 × 時間 の
        「正味」を見てください。基礎代謝や1日の必要カロリーに上乗せして考えるときは、総量ではなく正味のほうを使います（総量どうしを足すと安静時の分を
        二重に数えます）。
      </p>

      <h2>週のメッツ・時とガイドの目安</h2>
      <p>
        厚生労働省「健康づくりのための身体活動・運動ガイド2023」は、3メッツ以上の身体活動を成人で週{GUIDE_2023.adult.activity}メッツ・時以上
        （1日60分以上）、高齢者で週{GUIDE_2023.senior.activity}メッツ・時以上（1日40分以上）、成人の運動（息が弾み汗をかく程度以上）を週
        {GUIDE_2023.adult.exercise}メッツ・時以上としています。高齢者の運動は「多要素な運動を週3日以上」で、メッツ・時の数値はありません。
      </p>
      <ul>
        <li>入力は1日分なので、「この1日を毎日続けた場合の1週間」（1日分 × 7）として比べます</li>
        <li>身体活動には、3メッツ以上の行だけを（運動・生活活動を問わず）数えます</li>
        <li>運動には、表の「運動」の行で3メッツ以上のものだけを数えます。雪かき・掃除機・通勤の歩行などの生活活動は、3メッツ以上でも運動に入れません</li>
      </ul>

      <h2>60歳以上の扱い</h2>
      <p>
        改訂第2版のメッツ表は、成人版（19〜59歳）・高齢者版（60歳以上）・車いす利用者版に分かれています。この計算機の値は成人版です。60歳以上を選ぶと、
        週のメッツ・時を高齢者の目安と比べますが、メッツの値は成人版のままなので目安として見てください。
      </p>

      <h2>
        主な活動のメッツと{TABLE_MINUTES}分の消費カロリー（体重{TABLE_WEIGHT}kg）
      </h2>
      <p>
        表の訳語のまま載せ、言い換えを括弧書きにしています。消費カロリーは体重に比例するので、体重 {TABLE_WEIGHT / 2}kg なら半分、{TABLE_WEIGHT * 1.5}kg なら
        1.5 倍です。
      </p>
      {METS_CATEGORIES.map((c) => (
        <div key={c.id}>
          <h3>{c.label}</h3>
          <div className="stack-wrap">
            <table className="stack-table">
              <thead>
                <tr>
                  <th style={left}>活動</th>
                  <th>メッツ</th>
                  <th>区分</th>
                  <th>
                    {TABLE_MINUTES}分（{TABLE_WEIGHT}kg）
                  </th>
                </tr>
              </thead>
              <tbody>
                {activitiesIn(c.id).map((a) => (
                  <tr key={a.code}>
                    <td style={left} data-label="活動">
                      {activityLabel(a)}
                    </td>
                    <td data-label="メッツ">{a.mets.toFixed(1)}</td>
                    <td data-label="区分">{a.kind}</td>
                    <td data-label={`${TABLE_MINUTES}分`}>{roundKcal(kcalOf(a.mets, TABLE_WEIGHT, TABLE_MINUTES))} kcal</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <RelatedTools current="shohi-calorie" />

      <ToolMeta slug="shohi-calorie">
        出典：中江悟司・吉村英一・小野玲「
        <a href={METS_TABLE_PDF_URL} {...link}>
          改訂第2版『身体活動のメッツ(METs)表』成人版
        </a>
        」（産業技術総合研究所・医薬基盤・健康・栄養研究所）／原典：
        <a href={COMPENDIUM_URL} {...link}>
          Compendium of Physical Activities
        </a>
        （Herrmann SD et al. 2024 Adult Compendium of Physical Activities. J Sport Health Sci 2024;13(1)）／厚生労働省「
        <a href={GUIDE_URL} {...link}>
          健康づくりのための身体活動・運動ガイド2023
        </a>
        」（
        <a href={GUIDE_SUMMARY_PDF_URL} {...link}>
          概要
        </a>
        の推奨事項一覧）にもとづき作成。メッツ表の値の最終確認日は{ja(METS_DATA_CHECKED_AT)}です。
        <strong>このページの数字は目安で、医療の判断をするものではありません。持病のある方・運動の制限を受けている方は、医師にご相談ください。</strong>
      </ToolMeta>
    </>
  );
}
