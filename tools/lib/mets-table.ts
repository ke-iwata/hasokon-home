/**
 * 改訂第2版『身体活動のメッツ(METs)表』成人版から写した活動の表（消費カロリー 計算機）。
 *
 * 仕様: docs/features/shohi-calorie-mets.md
 *
 * 出典：中江悟司・吉村英一・小野玲『改訂第2版 身体活動のメッツ(METs)表 成人版』
 * （産業技術総合研究所・医薬基盤・健康・栄養研究所）。2024 Adult Compendium of Physical Activities
 * （Herrmann SD et al. J Sport Health Sci 2024;13(1)）の日本語版で、成人版は 19〜59 歳が対象・1111 活動。
 *
 * 【データ更新箇所】この表・`METS_DATA_CHECKED_AT`
 *
 * **転記の約束（Compendium の利用条件。pacompendium.com のトップの案内）**
 * - METs の値を変えない。値の違う行を1つにまとめない・平均しない（表の1行＝画面の1行）
 * - `label` は表の訳語をそのまま写す。言い換え（`alias`）は1行に1つだけ
 * - `code` は表のコード（どの行を写したかを後から追うため。`tests/shohi-calorie.test.ts` が重複を見る）
 * - 表の中でコードが2行に使われているもの（03050・12355・15450・17350・18202）は、どちらの行か
 *   コードで追えないので採らない
 * - 仕様書が挙げた「Corrected METs – Adults」（pacompendium.com/corrected-mets/）は訂正の一覧ではなく、
 *   年齢・体格で METs を補正する方法の解説だった（2026-12-27 確認）。標準の METs をそのまま使う
 *
 * `kind` は「健康づくりのための身体活動・運動ガイド2023」の区分（身体活動＝生活活動＋運動）。
 * 表の大分類から決める（02 コンディショニング運動・03 ダンス・12 ランニング・15 スポーツ・18 水上活動・
 * 19 冬季のスポーツは運動、05 家での活動・08 庭の手入れ（雪かきを含む）・11 職業・16 移動は生活活動）。
 * 歩行（17）と自転車（01）は行ごとに分ける：「運動目的で」「自分で選んだペースで」などの行は運動、
 * 散歩・通勤・階段・買い物・街乗りの行は生活活動。
 */

export type MetsKind = '運動' | '生活活動';

export type MetsCategory = 'walk' | 'bike' | 'house' | 'work' | 'muscle' | 'ball' | 'winter' | 'hobby';

/** 絞り込みの見出し（行を束ねるものではない）。並びは画面の順 */
export const METS_CATEGORIES: readonly { id: MetsCategory; label: string }[] = [
  { id: 'walk', label: '歩く・走る' },
  { id: 'bike', label: '自転車' },
  { id: 'house', label: '家事' },
  { id: 'work', label: '通勤・仕事' },
  { id: 'muscle', label: '筋トレ・体操' },
  { id: 'ball', label: '球技・水泳' },
  { id: 'winter', label: '冬の作業（雪かき）' },
  { id: 'hobby', label: '趣味（ダンス・ビデオゲーム）' },
];

export interface MetsActivity {
  /** 表のコード（5桁） */
  code: string;
  /** 表の METs（変えない） */
  mets: number;
  /** 表の訳語のまま */
  label: string;
  /** 括弧書きの言い換え（1行に1つまで） */
  alias?: string;
  category: MetsCategory;
  kind: MetsKind;
}

/** 表を最後に PDF と突き合わせた日 */
export const METS_DATA_CHECKED_AT = '2026-12-27';

export const METS_TABLE_PDF_URL =
  'https://pacompendium.com/wp-content/uploads/2024/11/2024compendium_adult_japanese-2.pdf';
export const COMPENDIUM_URL = 'https://pacompendium.com/';

export const METS_ACTIVITIES: readonly MetsActivity[] = [
  // 歩く・走る（17 歩行・12 ランニング）
  { code: '17152', mets: 2.8, label: '歩行：3.2 - 3.9 km/時、ゆっくりなペース、平らで固い地面', alias: 'ゆっくり歩く', category: 'walk', kind: '生活活動' },
  { code: '17170', mets: 3.0, label: '歩行：4.0 km/時、平らで固い地面', category: 'walk', kind: '生活活動' },
  { code: '17190', mets: 3.8, label: '歩行：4.5 - 5.5 km/時、ほどほどのペース、平らで固い地面', alias: 'ふつうの速さで歩く', category: 'walk', kind: '生活活動' },
  { code: '17200', mets: 4.8, label: '歩行：5.7 - 6.3 km/時、平らで固い地面、速い、運動目的で歩く', alias: 'ウォーキング・速歩き', category: 'walk', kind: '運動' },
  { code: '17160', mets: 3.5, label: '散歩', category: 'walk', kind: '生活活動' },
  { code: '17165', mets: 3.0, label: '犬の散歩', category: 'walk', kind: '生活活動' },
  { code: '17131', mets: 6.8, label: '階段を上る：全般', category: 'walk', kind: '生活活動' },
  { code: '17070', mets: 3.5, label: '階段を降りる', category: 'walk', kind: '生活活動' },
  { code: '12020', mets: 7.5, label: 'ジョギング：全般、自分で選んだペースで', category: 'walk', kind: '運動' },
  { code: '12030', mets: 8.5, label: 'ランニング：8.1-8.4km/時 (134-139m/分)', category: 'walk', kind: '運動' },
  { code: '12050', mets: 9.3, label: 'ランニング：9.7-10.2km/時 (161-169m/分)', category: 'walk', kind: '運動' },
  { code: '12200', mets: 13.3, label: 'ランニング：マラソン', category: 'walk', kind: '運動' },
  // 自転車（01）
  { code: '01010', mets: 4.0, label: '自転車をこぐ：16.2km/時未満、レジャー、通勤、娯楽', alias: '買い物・街乗り', category: 'bike', kind: '生活活動' },
  { code: '01016', mets: 7.0, label: '自転車をこぐ：自分で選んだほどほどのペースで', category: 'bike', kind: '運動' },
  { code: '01200', mets: 6.8, label: '自転車をこぐ：自転車エルゴメータ、全般', alias: '室内で自転車をこぐ', category: 'bike', kind: '運動' },
  // 家事（05 家での活動・08 庭の手入れ）
  { code: '05043', mets: 3.0, label: '掃除機掛け：全般、ほどほどの労力', category: 'house', kind: '生活活動' },
  { code: '05010', mets: 3.3, label: '掃除：カーペットやフロアの掃き掃除、全般', category: 'house', kind: '生活活動' },
  { code: '05021', mets: 3.5, label: '掃除：モップがけ、立位、ほどほどの労力', category: 'house', kind: '生活活動' },
  { code: '05130', mets: 3.5, label: '床磨き：手や膝をついて、浴室や浴槽磨き、ほどほどの労力', alias: 'お風呂掃除', category: 'house', kind: '生活活動' },
  { code: '05035', mets: 3.3, label: '台所での活動：全般(例：調理、皿洗い、掃除)、ほどほどの労力', category: 'house', kind: '生活活動' },
  { code: '05049', mets: 3.5, label: '調理や食事の準備：ほどほどの労力', category: 'house', kind: '生活活動' },
  { code: '05041', mets: 2.0, label: '皿洗い：立位または全般(立位と歩行に分類しない場合)', category: 'house', kind: '生活活動' },
  { code: '05070', mets: 1.8, label: 'アイロンがけ', category: 'house', kind: '生活活動' },
  { code: '05100', mets: 3.0, label: 'ベッドメイク：リネンを交換する', category: 'house', kind: '生活活動' },
  { code: '05060', mets: 3.3, label: '食料品の買い物（カート使用の有無を問わない）：4.5kg程度のバッグを運ぶ、立位や歩行を伴う', category: 'house', kind: '生活活動' },
  { code: '08240', mets: 4.5, label: '除草をする：耕す、ほどほどの労力', alias: '草むしり', category: 'house', kind: '生活活動' },
  // 通勤・仕事（16 移動・17 歩行・01 自転車・11 職業）
  { code: '16060', mets: 3.5, label: '移動のために歩く：4.5-5.2km/時、ほどほどのペース、平らで固い地面', category: 'work', kind: '生活活動' },
  { code: '17270', mets: 4.0, label: '歩行：通勤や通学', category: 'work', kind: '生活活動' },
  { code: '17161', mets: 2.5, label: '家から車やバスまで歩く、車やバスから職場や目的地まで歩く', alias: '駅やバス停まで歩く', category: 'work', kind: '生活活動' },
  { code: '01011', mets: 6.8, label: '自転車をこぐ：通勤、自分で選んだペースで', alias: '自転車通勤', category: 'work', kind: '生活活動' },
  { code: '16005', mets: 6.8, label: '電動アシスト付自転車による移動', category: 'work', kind: '生活活動' },
  { code: '16016', mets: 1.3, label: 'バスや電車に乗車', category: 'work', kind: '生活活動' },
  { code: '11582', mets: 1.3, label: '座位：パソコン作業', alias: 'デスクワーク', category: 'work', kind: '生活活動' },
  { code: '11792', mets: 3.8, label: '仕事中の歩行：4.5 - 5.5km/時、オフィス内、ほどほどの速さ、何も持たずに', category: 'work', kind: '生活活動' },
  // 筋トレ・体操（02 コンディショニング運動）
  { code: '02056', mets: 3.0, label: '自重トレーニング：スクワット、ランジ、腕立て伏せ、クランチなど、全般', category: 'muscle', kind: '運動' },
  { code: '02022', mets: 3.8, label: '健康体操(例：腕立て伏せ、腹筋運動、懸垂、ランジ)：ほどほどの労力', category: 'muscle', kind: '運動' },
  { code: '02101', mets: 2.3, label: 'ストレッチ：ゆったり', category: 'muscle', kind: '運動' },
  { code: '02175', mets: 2.3, label: 'ヨガ：全般', category: 'muscle', kind: '運動' },
  { code: '02005', mets: 4.8, label: 'エアロビックダンス：弱い衝撃、ほどほどの労力', category: 'muscle', kind: '運動' },
  { code: '02068', mets: 11.0, label: 'なわとび：全般', category: 'muscle', kind: '運動' },
  { code: '02210', mets: 7.0, label: '高強度インターバルトレーニング：ほどほどの労力', alias: 'HIIT', category: 'muscle', kind: '運動' },
  // 球技・水泳（18 水上活動・15 スポーツ）
  { code: '18240', mets: 5.8, label: '往復水泳：自由形、ゆっくり、レクリエーション', category: 'ball', kind: '運動' },
  { code: '18265', mets: 5.3, label: '水泳：平泳ぎ、レクリエーション', category: 'ball', kind: '運動' },
  { code: '18368', mets: 4.8, label: '水中歩行：ほどほどの労力、ほどほどのペース', category: 'ball', kind: '運動' },
  { code: '15255', mets: 4.5, label: 'ゴルフ：全般', category: 'ball', kind: '運動' },
  { code: '15675', mets: 6.8, label: 'テニス：全般、ほどほどの労力', category: 'ball', kind: '運動' },
  { code: '15660', mets: 4.0, label: '卓球', category: 'ball', kind: '運動' },
  { code: '15030', mets: 5.5, label: 'バドミントン：試合以外でのシングルとダブルス、全般', category: 'ball', kind: '運動' },
  { code: '15710', mets: 4.0, label: 'バレーボール', category: 'ball', kind: '運動' },
  { code: '15610', mets: 7.0, label: 'サッカー：形式ばらない、全般', category: 'ball', kind: '運動' },
  { code: '15055', mets: 7.5, label: 'バスケットボール：全般', category: 'ball', kind: '運動' },
  // 冬の作業（08 雪かき・19 冬季活動）
  { code: '08200', mets: 6.0, label: 'シャベルでの雪かき：人力で', category: 'winter', kind: '生活活動' },
  { code: '08170', mets: 4.0, label: '屋根の雪下ろし', category: 'winter', kind: '生活活動' },
  { code: '19075', mets: 7.0, label: 'スキー：全般', category: 'winter', kind: '運動' },
  { code: '19030', mets: 7.0, label: 'スケート：氷上、全般', category: 'winter', kind: '運動' },
  // 趣味（03 ダンス・22 ビデオゲーム）
  { code: '03070', mets: 3.8, label: 'コンテンポラリーダンス：全般', category: 'hobby', kind: '運動' },
  { code: '03040', mets: 3.0, label: '社交ダンス：ゆっくり(例：ワルツ、フォックストロット、スローダンス、サンバ、タンゴ、ルンバ、19世紀ダンス、マンボ、チャチャ)', category: 'hobby', kind: '運動' },
  { code: '03078', mets: 4.5, label: 'ジャズダンス：全般', category: 'hobby', kind: '運動' },
  { code: '22120', mets: 1.5, label: 'ビデオゲーム：手に持つタイプのコントローラ（楽な労力）', category: 'hobby', kind: '生活活動' },
  { code: '22280', mets: 5.0, label: 'アクティブビデオゲーム：モーションコントローラを使ったゲーム、全身を使う（ほどほどからきつい労力）', category: 'hobby', kind: '運動' },
];

/** 1押しで足せる活動（仕様書の「よく使う 8 個」）。ふつうの速さで歩く・ジョギング・自転車・掃除機・階段を上る・筋トレ・水泳・雪かき */
export const QUICK_ACTIVITIES: readonly { code: string; short: string }[] = [
  { code: '17190', short: 'ふつうの速さで歩く' },
  { code: '12020', short: 'ジョギング' },
  { code: '01010', short: '自転車' },
  { code: '05043', short: '掃除機' },
  { code: '17131', short: '階段を上る' },
  { code: '02056', short: '筋トレ（自重）' },
  { code: '18240', short: '水泳' },
  { code: '08200', short: '雪かき' },
];

const BY_CODE = new Map(METS_ACTIVITIES.map((a) => [a.code, a]));

export function findActivity(code: string): MetsActivity | undefined {
  return BY_CODE.get(code);
}

export function activitiesIn(category: MetsCategory): MetsActivity[] {
  return METS_ACTIVITIES.filter((a) => a.category === category);
}

/** 画面の表示名：「表の訳語（言い換え）」 */
export function activityLabel(a: MetsActivity): string {
  return a.alias ? `${a.label}（${a.alias}）` : a.label;
}

export function categoryLabel(id: MetsCategory): string {
  return METS_CATEGORIES.find((c) => c.id === id)?.label ?? id;
}
