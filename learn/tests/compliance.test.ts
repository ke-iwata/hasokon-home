import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chapters, subjects, writtenChapters } from '@/lib/curriculum';
import { toolLinksFor } from '@/lib/tool-links';

/**
 * 編集方針を機械で見張るテスト。
 *
 * このサイトは**投資助言・代理業の登録をしていない**ので、
 * 個別銘柄の推奨も売買時期の助言もできない。断定的判断の提供も禁止されている
 * （金商法38条2号）。仕様は docs/features/learn-toshi.md の「守ること」。
 *
 * 章が増えるほど書き手（人でもAIでも）が線を越えやすくなるので、
 * **文章そのものを検査する**。文言の目視確認に頼らない。
 */

const appDir = fileURLToPath(new URL('../app/', import.meta.url));

/**
 * **`lib/curriculum.ts` の地の文も検査に入れる。**
 *
 * 仕様: docs/features/ai-assistant-channel.md の B-4。
 * ここに書いた `description` は一覧カード・meta description に出るだけだったが、
 * `/learn/llms.txt` で**AIに引用させるために**配るようになった。
 * 本文（page.tsx）だけ見ていると、37章ぶんの description が
 * 一度も検査を通らないまま公開される。
 *
 * 分野の `lead` も目次の冒頭に出る地の文なので同じ扱いにする。
 */
const curriculumTexts = [
  ...chapters.map((c) => ({ name: `curriculum: ${c.slug} の説明`, src: c.description })),
  ...subjects.flatMap((s) => [
    { name: `curriculum: ${s.slug} の説明`, src: s.description },
    { name: `curriculum: ${s.slug} の導入文`, src: s.lead },
  ]),
];

const pages = [
  ...writtenChapters.map((c) => ({
    name: c.slug,
    src: readFileSync(`${appDir}${c.subject}/${c.slug}/page.tsx`, 'utf8'),
  })),
  { name: '学ぶトップ', src: readFileSync(`${appDir}page.tsx`, 'utf8') },
  { name: '投資の目次', src: readFileSync(`${appDir}toshi/page.tsx`, 'utf8') },
];

/**
 * JSXのタグと属性を落として、読者が読む地の文だけにする。
 *
 * **鉤括弧の中は落とす。** 詐欺の手口を説明する章では
 * 「必ず儲かる」「元本保証」といった**勧誘文句を引用する必要がある**。
 * 引用と主張を区別しないと、注意喚起の章が書けなくなる。
 * 自分の主張としてこれらを書くときは鉤括弧に入れないので、この線引きで足りる。
 */
function proseOf(src: string): string {
  const body = src.replace(/^[\s\S]*?export default function/, '');
  return body
    .replace(/className="[^"]*"/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ')
    .replace(/「[^」]*」/g, ' ')
    .replace(/\s+/g, ' ');
}

/** 「必ず儲かる」の類。将来の成果を約束する言い回しを置かない */
const BANNED_ASSERTIONS = [
  '必ず儲か',
  '確実に儲か',
  '絶対に儲か',
  '損はしません',
  '元本は保証',
  '元本保証です',
  '必ず値上がり',
  '確実に増えます',
  '間違いなく上がり',
];

/** 買い時・売り時の助言に読める言い回し */
const BANNED_TIMING = ['いま買うべき', '今が買い時', '買い時です', '売り時です', '狙い目です'];

/**
 * 運営者の判断で、公的なもの・指数は実名、民間の個別商品は出さない。
 * 実在の商品名・金融機関名が入り込んだら落とす
 */
const BANNED_PRODUCTS = [
  'eMAXIS',
  'ニッセイ',
  'たわらノーロード',
  'SBI証券',
  'SBI・',
  '楽天証券',
  '楽天・',
  'マネックス',
  'auカブコム',
  '松井証券',
  'GMOクリック',
  'ひふみ',
  'セゾン投信',
];

describe('断定的判断を提供しない（金商法38条2号）', () => {
  it.each(pages)('$name に断定的な言い回しが無い', ({ src }) => {
    const prose = proseOf(src);
    for (const phrase of BANNED_ASSERTIONS) {
      expect(prose.includes(phrase), `「${phrase}」が本文にある`).toBe(false);
    }
  });
});

describe('個別の推奨をしない', () => {
  it.each(pages)('$name に売買時期の助言が無い', ({ src }) => {
    const prose = proseOf(src);
    for (const phrase of BANNED_TIMING) {
      expect(prose.includes(phrase), `「${phrase}」が本文にある`).toBe(false);
    }
  });

  it.each(pages)('$name に民間の個別商品名・証券会社名が無い', ({ src }) => {
    const prose = proseOf(src);
    for (const phrase of BANNED_PRODUCTS) {
      expect(prose.includes(phrase), `「${phrase}」が本文にある`).toBe(false);
    }
  });
});

describe('制度の数字には確かめる導線を添える', () => {
  it('制度の章には一次資料を見るよう促す但し書きがある', () => {
    // 改正で古びる章は、書いてある数字をそのまま信じさせない
    for (const c of writtenChapters.filter((c) => c.volatility === 'annual')) {
      const prose = proseOf(readFileSync(`${appDir}${c.subject}/${c.slug}/page.tsx`, 'utf8'));
      const hasCaveat =
        prose.includes('改正で変わ') || prose.includes('最新の数字') || prose.includes('確かめて');
      expect(hasCaveat, `${c.slug} に確認を促す記述が無い`).toBe(true);
    }
  });
});

describe('免責が全ページに出る', () => {
  it('Chapter は引数なしの Disclaimer を必ず描画する', () => {
    const src = readFileSync(`${appDir}_chapter/Chapter.tsx`, 'utf8');
    // 条件つきで出す形にすると、いつか false が渡って消える
    expect(src).toMatch(/<Disclaimer\s*\/>/);
    expect(src).not.toMatch(/\{[^}]*&&\s*<Disclaimer/);
  });

  it('Disclaimer は章ごとに文言を変えられない（引数を取らない）', () => {
    const src = readFileSync(`${appDir}_chapter/Chapter.tsx`, 'utf8');
    expect(src).toMatch(/export function Disclaimer\(\)/);
  });

  it('免責に、助言をしないことと成果を約束しないことが書いてある', () => {
    const src = readFileSync(`${appDir}_chapter/Chapter.tsx`, 'utf8');
    expect(src).toContain('助言は行いません');
    expect(src).toContain('約束するものでもありません');
  });

  it('目次ページにも免責が出る（章を開かずに離脱する人がいる）', () => {
    const src = readFileSync(`${appDir}toshi/page.tsx`, 'utf8');
    expect(src).toMatch(/<Disclaimer\s*\/>/);
  });
});

describe('本文の体裁', () => {
  it.each(pages)('$name にハングル・キリル文字が混ざっていない', ({ src }) => {
    // 生成時のタイプミスで別の文字体系が紛れ込むことがある
    expect(src).not.toMatch(/[가-힯ᄀ-ᇿЀ-ӿ]/);
  });

  it.each(pages)('$name に書きかけの目印が残っていない', ({ src }) => {
    for (const marker of ['TODO', 'FIXME', 'あとで書く', 'XXX']) {
      expect(src.includes(marker), `「${marker}」が残っている`).toBe(false);
    }
  });
});

describe('curriculum.ts の地の文（llms.txt でAIに配る）', () => {
  it('検査対象が章の数だけある（走査そのものが壊れていないこと）', () => {
    expect(curriculumTexts.length).toBeGreaterThanOrEqual(chapters.length);
    for (const { name, src } of curriculumTexts) {
      expect(src.length, `${name} が空`).toBeGreaterThan(0);
    }
  });

  it.each(curriculumTexts)('$name に禁じた言い回しが無い', ({ src }) => {
    const prose = proseOf(src);
    for (const phrase of [...BANNED_ASSERTIONS, ...BANNED_TIMING, ...BANNED_PRODUCTS]) {
      expect(prose.includes(phrase), `「${phrase}」が説明文にある`).toBe(false);
    }
  });

  it.each(curriculumTexts)('$name にハングル・キリル文字や書きかけの目印が無い', ({ src }) => {
    expect(src).not.toMatch(/[가-힯ᄀ-ᇿЀ-ӿ]/);
    for (const marker of ['TODO', 'FIXME', 'あとで書く', 'XXX']) {
      expect(src.includes(marker), `「${marker}」が残っている`).toBe(false);
    }
  });
});

/**
 * 「この章に関係するツール」の箱に出る、ツールの名前と説明。
 *
 * 仕様: docs/features/learn-tools-sogo-link.md の A-4・C。
 * これは tools の registry から JSON 経由で入るので、上の本文検査（page.tsx）にも
 * curriculum.ts の検査にも掛からない。章のページに出る地の文なので同じ禁止語で見る。
 */
const toolBoxTexts = chapters.flatMap((c) =>
  toolLinksFor(c.tools).map((t) => ({
    name: `${c.slug} の箱: ${t.slug}`,
    src: `${t.name} ${t.summary}`,
  })),
);

describe('章の「関係するツール」の箱（tools の registry から入る文）', () => {
  it('検査対象がある（走査そのものが壊れていないこと）', () => {
    expect(toolBoxTexts.length).toBeGreaterThanOrEqual(7);
  });

  it.each(toolBoxTexts)('$name に禁じた言い回し・商品名が無い', ({ src }) => {
    const prose = proseOf(src);
    for (const phrase of [...BANNED_ASSERTIONS, ...BANNED_TIMING, ...BANNED_PRODUCTS]) {
      expect(prose.includes(phrase), `「${phrase}」が箱の説明にある`).toBe(false);
    }
  });
});
