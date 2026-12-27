import { findActivity, METS_ACTIVITIES } from '@/lib/mets-table';
import { GUIDE_2023, kcalOf, OLD_FORMULA_FACTOR, roundKcal } from '@/lib/shohi-calorie';

/**
 * 消費カロリー 計算機の title・description・FAQ。
 *
 * 数字（選べる活動の数・早見の kcal）は表と式から組み立てる。直書きすると表を足したときに嘘になる。
 * page.tsx は Next.js の都合で metadata 以外を export できないので、テストから読めるようここに置く。
 *
 * 仕様: docs/features/shohi-calorie-mets.md
 */

/** 画面で選べる活動の数 */
export const activityCount = METS_ACTIVITIES.length;

export const title = `消費カロリー 計算｜運動・家事・通勤を1日分まとめて（2024年版メッツ表（1111活動）の主な${activityCount}活動）`;

export const description = `体重と活動・時間から消費カロリーを計算。改訂第2版『身体活動のメッツ表』（2024年版・1111活動）から選んだ主な${activityCount}活動で、1日の活動を何行でも足して合計し、週のメッツ・時を身体活動・運動ガイド2023の目安と比べます。式は METs×体重×時間。登録不要`;

/** FAQ 3 の早見に使う行：「歩行：ほどほどのペース」 */
export const WALK_CODE = '17190';
export const walkActivity = findActivity(WALK_CODE)!;
export const WALK_WEIGHTS = [50, 60, 70] as const;
export const walkRows = WALK_WEIGHTS.map((w) => ({ weight: w, kcal: roundKcal(kcalOf(walkActivity.mets, w, 30)) }));

/** 3 METs・50kg・30分 */
export const exampleKcal = roundKcal(kcalOf(3, 50, 30));

const adult = GUIDE_2023.adult;
const senior = GUIDE_2023.senior;

export const faq = [
  {
    q: '消費カロリーはどう計算しますか？',
    a: `改訂第2版『身体活動のメッツ(METs)表』の式「消費カロリー（kcal）＝ メッツ値 × 体重（kg）× 活動時間（時間）」で計算します。例えば 3 METs の活動を体重 50kg の人が 30 分（0.5 時間）行うと、3 × 50 × 0.5 ＝ ${exampleKcal} kcal です。複数の活動は、行ごとの値を丸めずに足してから 1 kcal 単位で四捨五入しています。`,
  },
  {
    q: '他のサイトと数字が少し違うのはなぜですか？',
    a: `主な理由は2つです。1つは、「メッツ・時 × 体重 × ${OLD_FORMULA_FACTOR}」の式を使っているサイトがあることです（以前の運動指針で使われていた簡易式）。この計算機は改訂第2版の記載どおり ${OLD_FORMULA_FACTOR} を掛けないので、約 5% 小さく出ます。もう1つは、メッツの値そのものの違いです。2011年版（821活動）の値のままのサイトもあり、2024年版では100以上の活動で値が見直されています。`,
  },
  {
    q: 'ウォーキング 30 分で何 kcal ですか？',
    a: `表の「${walkActivity.label}」（${walkActivity.mets.toFixed(1)} METs）で計算すると、30 分で ${walkRows
      .map((r) => `体重 ${r.weight}kg なら約 ${r.kcal} kcal`)
      .join('、')}です。速歩き（5.7〜6.3km/時）なら METs が上がるので、もっと大きくなります。`,
  },
  {
    q: '体重が何 kg 減るかに直せますか？',
    a: 'この計算機は体脂肪の量やごはん何杯ぶんには直しません。「体脂肪 1kg ＝ 約 7,200 kcal」の換算は目安にすぎず、体重が減ると体の消費も変わるため、計算どおりに減るとは限りません。食品への換算も商品や量で大きく変わります。消費カロリーは kcal のまま見てください。',
  },
  {
    q: '基礎代謝と足してよいですか？',
    a: 'そのまま足すと、安静時の分を二重に数えることになります。METs × 体重 × 時間 は安静にしている分（1 MET）を含んだ総量だからです。基礎代謝に上乗せして考えたいときは、結果の下に出している「正味」（（METs − 1）× 体重 × 時間。その活動で増えた分）のほうを使ってください。',
  },
  {
    q: '60歳以上はどうなりますか？',
    a: `改訂第2版のメッツ表は成人版（19〜59歳）と高齢者版（60歳以上）に分かれていて、この計算機の値は成人版です。高齢者版の値はまだ入れていないので、60歳以上の方は目安として見てください。週のメッツ・時は、身体活動・運動ガイド2023の高齢者の目安（3メッツ以上の身体活動を週${senior.activity}メッツ・時以上）と比べます。成人の目安は身体活動が週${adult.activity}メッツ・時以上、運動が週${adult.exercise}メッツ・時以上です。`,
  },
];
