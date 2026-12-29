import type { Metadata } from 'next';
import Link from 'next/link';
import { publicGames, robotsFor, SITE_URL } from '@/lib/registry';
import { breadcrumbFor, breadcrumbList } from '@/lib/jsonld';
import Breadcrumb from '@/app/Breadcrumb';
import AdUnit from '@/app/AdUnit';
import Game from './Game';
import GameIcon from '@/app/GameIcon';
import { JOKER_PENALTY, MAX_RESHUFFLES, ROUNDS, SEVEN_PENALTY } from '@/lib/seven-bridge';

// セブンブリッジは日本で古くから遊ばれているラミー系トランプの一般名（docs/features/game-seven-bridge.md）。
// ルールは pagat.com「Seven Bridge」と Wikibooks「トランプ/セブンブリッジ」に沿い、当サイトで選んだ点は
// 「当サイトの決まり」の表に全部並べる。名称の J-PlatPat 確認は `public` にする前の運営者のタスク
const title = 'セブンブリッジ 無料｜CPU対戦のトランプ（ポン・チーあり・2〜4人）';
const description =
  '無料で遊べるトランプの「セブンブリッジ」。7枚の手札で同じ数字3枚・同じマークの連番を作って場に出し、手札をなくした人の上がり。7は1枚でも組。捨て札で「ポン」「チー」もできます。CPUは3段階で2〜4人、5回戦の失点の少なさを競います。インストール不要・登録不要でスマホ対応、成績はこの端末に保存されます。';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/seven-bridge/` },
  robots: robotsFor('seven-bridge'),
};

const faq = [
  {
    q: '7はなぜ1枚で出せるのですか？',
    a: `セブンブリッジは「7」が特別な札のゲームだからです。7を含む組は3枚未満でもよく、7は1枚でも組として場に出せます。7を含む同じマークの2枚の連番（6と7、7と8）や、7の2枚も組です。そのかわり、7を手札に残したまま回戦が終わると1枚${SEVEN_PENALTY}点の重い失点になります。7が来たら早めに出しましょう。`,
  },
  {
    q: 'ポンとチーの違いは？',
    a: 'ポンは、誰かが捨てた札と同じ数字を2枚以上持っているときに、自分の番でなくても取って同じ数字の組を出すことです。取った人の次の人から順番が続くので、間の人は番を飛ばされます。チーは、直前の人（自分のすぐ前の人）の捨て札で同じマークの連番を作れるときに、山札を引く代わりに取って組を出すことです。ポンとチーが重なったらポンが優先です。どちらも、最初の1巡目の捨て札は取れません。',
  },
  {
    q: '上がるとき最後の1枚はどうしますか？',
    a: '手札を組と付けで1枚まで減らし、最後の1枚を捨てたら上がりです。上がりには捨てが必ず要るので、このページでは組や付けで手札を0枚にする操作はできません。ポンで手札が1枚になり、その1枚を捨てて上がるのはかまいません。チーの後の捨てでは上がれないので、チーした手番は手札を2枚以上残します。',
  },
  {
    q: '麻雀とどこが似ていますか？',
    a: '山札から1枚引いて1枚捨てる流れ、同じ数字3枚・同じマークの連番という組の形、捨て札を取る「ポン」「チー」の呼び名が麻雀に似ています。違うのは、組を手札に持ったまま待つのではなく作ったらすぐ場に出すこと、他人の組にも札を付けられること、7が特別なこと、上がった人ではなく残り札の失点で勝ち負けを決めることです。',
  },
  {
    q: 'ローカルルール（得点方式・ジョーカー・Aの点数）の違いは？',
    a: `上がった人がほかの人の残り札の点数をもらう得点方式もありますが、このページは各自の残り札を失点にして${ROUNDS}回戦の合計が少ない人の勝ちです。ジョーカーは設定で1枚だけ入れられ、何の札の代わりにもなります（残すと${JOKER_PENALTY}点）。Aは1点で、連番ではA-2-3のように1としてだけ使います（Q-K-A・K-A-2はつながりません）。一度も組を出さずに全部の札を一度に出して上がると、ほかの人の失点が2倍です（このページでは「一度に全部出して上がり」と呼びます。「一発上がり」と呼ぶ遊び方もありますが、麻雀の「一発」とは意味が違います）。`,
  },
  {
    q: '記録は残りますか？',
    a: `2人・3人・4人のそれぞれで、勝ち（${ROUNDS}回戦の合計で1位）の数と対戦数、1回戦の最少失点、一度に全部出して上がりの回数が残ります。記録はお使いの端末のブラウザにだけ保存され、サーバーには送られません。`,
  },
];

const trail = breadcrumbFor('seven-bridge');

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'VideoGame',
      name: 'セブンブリッジ（トランプ）',
      url: `${SITE_URL}/seven-bridge/`,
      gamePlatform: 'Web Browser',
      applicationCategory: 'Game',
      operatingSystem: 'Web',
      inLanguage: 'ja',
      isAccessibleForFree: true,
      numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 1 },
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

const HOUSE_RULES: { scene: string; ours: string; why: string }[] = [
  {
    scene: '勝ち負けの決め方',
    ours: `各自の残り札を失点にして、${ROUNDS}回戦の合計が少ない人の勝ち`,
    why: '1回戦ごとに自分の成績が分かり、1ゲームの長さ（約10〜15分）が読める',
  },
  {
    scene: '残り札の点数',
    ours: `A＝1、2〜10＝数字どおり、J・Q・K＝10、7＝${SEVEN_PENALTY}`,
    why: '7を持ったまま終わると重いので、7を早く出すこのゲームらしさが残る',
  },
  {
    scene: '一度も組を出さずに全部を一度に出して上がった',
    ours: 'ほかの人の失点を2倍（画面では「一度に全部出して上がり」）',
    why: '「一発上がり」は麻雀の「一発」と意味が違い、取り違えやすいため呼び名を変えた',
  },
  {
    scene: 'ジョーカー',
    ours: `既定はなし。設定で1枚入れられる（何の代わりにもなる・残すと${JOKER_PENALTY}点）`,
    why: '入れると組の読みが複雑になるので、本則どおりなしを既定にした',
  },
  {
    scene: 'ポンで手札から出す枚数',
    ours: '同じ数字の札を全部（捨てる1枚は残す）',
    why: '取った札と同じ数字は、残しておいても付けにしか使えないため',
  },
  {
    scene: '山札が何度も尽きた',
    ours: `捨て札の一番上を残して切り直すのは${MAX_RESHUFFLES}回まで。また尽きたら回戦を流し、全員の残り札を失点にする`,
    why: '誰も上がれない並びになると終わらなくなるため（山札も捨て札も尽きたときも流す）',
  },
];

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Breadcrumb trail={trail} />

      <h1>セブンブリッジ</h1>
      <p className="lead">
        7枚の手札で<strong>同じ数字3枚</strong>・<strong>同じマークの連番</strong>を作って場に出し、手札をなくす日本生まれのトランプ。
        <strong>7は1枚でも組</strong>。捨て札で「ポン」「チー」もできます。CPUと{ROUNDS}回戦、失点の少なさを競います。
      </p>

      <Game />

      <AdUnit position="below-tool" />

      <h2>遊び方</h2>
      <ol>
        <li>52枚（設定でジョーカー1枚を足せます）を使います。1人7枚ずつ配り、1枚めくって捨て札にし、残りを山札にします</li>
        <li>
          自分の番では、<strong>山札から1枚引く</strong> →（できれば）組を場に出す →（できれば）場の組に付ける →{' '}
          <strong>1枚捨てる</strong>、の順に進めます
        </li>
        <li>
          <strong>付ける</strong>のは、自分が一度でも組を出した後です。誰の組にでも、手札から1枚ずつ付けられます
        </li>
        <li>
          誰かの捨て札と同じ数字を2枚以上持っていたら「<strong>ポン</strong>」、直前の人の捨て札で連番を作れたら「
          <strong>チー</strong>」で取れます（最初の1巡目は取れません）
        </li>
        <li>
          手札を1枚まで減らし、<strong>最後の1枚を捨てたら上がり</strong>です。ほかの人は残り札が失点になります
        </li>
        <li>山札が尽きたら、捨て札の一番上を残して切り直します</li>
        <li>{ROUNDS}回戦を遊び、失点の合計が一番少ない人の勝ちです</li>
      </ol>

      <h2>組の作り方</h2>
      <ul>
        <li>
          <strong>同じ数字</strong>：3枚か4枚（例：3♠ 3♥ 3♦）
        </li>
        <li>
          <strong>同じマークの連番</strong>：3枚以上（例：5♥ 6♥ 7♥）。Aは1だけで、Q-K-A・K-A-2はつながりません
        </li>
        <li>
          <strong>7は1枚でも組</strong>。7を含めば2枚でもよく、7♠ 7♥ や 6♥ 7♥・7♥ 8♥ も組です（5♥ 6♥ は組になりません）
        </li>
        <li>
          7の1枚の組には、同じマークの6か8を付けると連番に、別の7を付けると同じ数字の組になります。一度どちらかになったら、その形でしか伸ばせません
        </li>
      </ul>

      <h2>ポンとチーの違い</h2>
      <ul>
        <li>
          <strong>ポン</strong>：誰の捨て札でも、同じ数字を2枚以上持っていれば番でなくても取れます。取った人は山札を引かずに組を出し、1枚捨てます。
          順番は取った人の次から続くので、間の人は番を飛ばされます
        </li>
        <li>
          <strong>チー</strong>：直前の人の捨て札だけ。自分の番に山札を引く代わりに取り、連番を出します。<strong>チーの後の捨てでは上がれません</strong>
        </li>
        <li>ポンとチーが重なったらポンが優先です</li>
        <li>
          このページでは、あなたが取れるときだけ「ポン」「チー」「取らない」のボタンが出ます。<strong>押すまで待つので、時間切れはありません</strong>
        </li>
      </ul>

      <h2>点数の数え方</h2>
      <p>
        上がった人は0点。ほかの人は手札に残った札が失点になります。A＝1点、2〜10＝数字どおり、J・Q・K＝10点、
        <strong>7＝{SEVEN_PENALTY}点</strong>、ジョーカー＝{JOKER_PENALTY}点。たとえば A・7・K が残ったら 1＋{SEVEN_PENALTY}＋10＝
        {1 + SEVEN_PENALTY + 10}点です。一度も組を出さずに全部の札を一度に出して上がると、ほかの人の失点は2倍になります。
      </p>

      <h2>当サイトの決まり</h2>
      <p>
        ルールは pagat.com「Seven Bridge」と Wikibooks「トランプ/セブンブリッジ」に沿っています。遊び方に揺れがある点で、このページが選んだものを並べます。
      </p>
      <table>
        <thead>
          <tr>
            <th>場面</th>
            <th>当サイトの決まり</th>
            <th>理由</th>
          </tr>
        </thead>
        <tbody>
          {HOUSE_RULES.map((r) => (
            <tr key={r.scene}>
              <td>{r.scene}</td>
              <td>{r.ours}</td>
              <td>{r.why}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>コツ</h2>
      <ul>
        <li>
          <strong>7はすぐ出す。</strong>1枚で組になり、残すと{SEVEN_PENALTY}点。出しておけば、ほかの人の6・8・7の付け先にもなります
        </li>
        <li>
          <strong>早めに1組出す。</strong>付けられるのは自分が組を出した後だけ。1組出しておくと、残り札を他人の組に付けて減らせます
        </li>
        <li>
          <strong>捨てるのは組の候補でない高い札から。</strong>同じ数字2枚・連番2枚は残し、10・J・Q・K のはぐれ札から捨てると失点を抑えられます
        </li>
      </ul>

      <h2>よくある質問</h2>
      {faq.map((f) => (
        <div key={f.q}>
          <h3>{f.q}</h3>
          <p>{f.a}</p>
        </div>
      ))}

      <AdUnit position="below-faq" />

      <h2>他のゲーム</h2>
      <div className="game-grid">
        {publicGames
          .filter((g) => g.slug !== 'seven-bridge')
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
