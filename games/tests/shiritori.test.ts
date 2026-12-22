import { describe, expect, it } from 'vitest';
import {
  buildDictionary,
  candidates,
  clockExpired,
  clockPause,
  clockRemaining,
  clockRun,
  countForShibari,
  cpuMove,
  DEFAULT_RULES,
  endsWithN,
  followCount,
  headMatches,
  HINT_NONE,
  hintWord,
  isSubmitKey,
  judge,
  lastKana,
  lengthOk,
  longestWord,
  loseMessage,
  maskedHint,
  newClock,
  normalizeKana,
  pickVoice,
  retryMessage,
  roundsOf,
  rulesLine,
  shareText,
  stripDakuten,
  type JudgeContext,
  type Rules,
  type WordEntry,
} from '@/lib/shiritori';

function w(kana: string, opts: Partial<WordEntry> = {}): WordEntry {
  return { kana, theme: null, easy: false, ...opts };
}

/** 小さな一覧のフィクスチャ */
const SMALL = buildDictionary([
  w('りんご', { theme: 'tabemono', easy: true }),
  w('ごりら', { theme: 'doubutsu', easy: true }),
  w('らっぱ', { easy: true }),
  w('ぱんだ', { theme: 'doubutsu', easy: true }),
  w('みかん', { theme: 'tabemono', easy: true }),
  w('ぺんぎん', { theme: 'doubutsu', easy: true }),
  w('りす', { theme: 'doubutsu' }),
  w('すいか', { theme: 'tabemono' }),
  w('からす', { theme: 'doubutsu' }),
  w('こーひー', { theme: 'tabemono' }),
  w('きしゃ', { theme: 'norimono' }),
  w('しゃしん'),
  w('やま'),
  w('かば', { theme: 'doubutsu' }),
  w('ばす', { theme: 'norimono' }),
  w('はさみ', { theme: 'ienomono' }),
  w('ばれえ'),
]);

const R = DEFAULT_RULES;
const VOWEL: Rules = { ...R, longVowel: 'vowel' };
const PAIR: Rules = { ...R, smallKana: 'pair' };
const LOOSE: Rules = { ...R, dakuten: 'loose' };

function ctx(over: Partial<JudgeContext> = {}): JudgeContext {
  return {
    dict: SMALL,
    rules: R,
    shibari: { theme: null, length: 'any' },
    head: 'り',
    used: new Set(['しりとり']),
    ...over,
  };
}

describe('normalizeKana（NFKC → カタカナ→ひらがな）', () => {
  it.each([
    ['ｶﾞｯｺｳ', 'がっこう'],
    ['コーヒー', 'こーひー'],
    ['ﾗｰﾒﾝ', 'らーめん'],
    ['　りんご　', 'りんご'],
    ['ヴァイオリン', 'ゔぁいおりん'],
    ['りんご', 'りんご'],
  ])('%s → %s', (input, out) => {
    expect(normalizeKana(input)).toBe(out);
  });

  it('漢字・英字は残す（判定で言い直し）', () => {
    expect(judge('林檎', ctx())).toMatchObject({ kind: 'retry', reason: 'notKana' });
    expect(judge('ringo', ctx())).toMatchObject({ kind: 'retry', reason: 'notKana' });
    expect(judge('', ctx())).toMatchObject({ kind: 'retry', reason: 'notKana' });
    expect(judge('ーりんご', ctx())).toMatchObject({ kind: 'retry', reason: 'notKana' });
  });
});

describe('lastKana（ルールの組み合わせごとの頭の字）', () => {
  it.each<[string, Rules, string]>([
    ['こーひー', R, 'ひ'],
    ['こーひー', VOWEL, 'い'],
    ['きしゃ', R, 'や'],
    ['きしゃ', PAIR, 'しゃ'],
    ['きんぎょ', PAIR, 'ぎょ'],
    ['かば', R, 'ば'],
    ['かば', LOOSE, 'ば'],
    ['はなぢ', R, 'じ'],
    ['こづつみ', R, 'み'],
    ['みかづき', R, 'き'],
    ['ばれえ', R, 'え'],
    ['ちゃーはん', R, 'ん'],
    ['しゃー', VOWEL, 'あ'],
    ['しゃー', R, 'や'],
    ['しゃー', PAIR, 'しゃ'],
    ['きって', R, 'て'],
    ['あっ', PAIR, 'つ'],
  ])('%s（%o）→ %s', (word, rules, head) => {
    expect(lastKana(word, rules)).toBe(head);
  });

  it('「ぢ」で終わったら「じ」ではじめてよい（ぢ・づ ではじまることばも「じ」「ず」扱い）', () => {
    expect(headMatches('じかん', lastKana('はなぢ', R), R)).toBe(true);
    expect(headMatches('づかん', 'ず', R)).toBe(true);
  });

  it('濁点を取ってよいルールなら清音でも可（ば→は）。逆（は→ば）は不可', () => {
    expect(headMatches('はさみ', 'ば', R)).toBe(false);
    expect(headMatches('はさみ', 'ば', LOOSE)).toBe(true);
    expect(headMatches('ばす', 'ば', LOOSE)).toBe(true);
    expect(headMatches('ばす', 'は', LOOSE)).toBe(false);
    expect(headMatches('ひよこ', 'ぴ', LOOSE)).toBe(true);
    expect(stripDakuten('ぱ')).toBe('は');
    expect(stripDakuten('ゔ')).toBe('う');
  });

  it('2文字で続けるなら頭の2字が合う', () => {
    expect(headMatches('しゃしん', 'しゃ', PAIR)).toBe(true);
    expect(headMatches('しまうま', 'しゃ', PAIR)).toBe(false);
  });

  it('「ん」の判定は「ー」をとばすルールなら「ー」の前の字で見る', () => {
    expect(endsWithN('みかん', R)).toBe(true);
    expect(endsWithN('らーめんー', R)).toBe(true);
    expect(endsWithN('らーめんー', VOWEL)).toBe(false);
    expect(endsWithN('りんご', R)).toBe(false);
  });

  it('文字数は打ったかなの数（小さいかな・「ー」も1字）', () => {
    expect(lengthOk('きしゃ', 'three')).toBe(true);
    expect(lengthOk('こーひー', 'fourPlus')).toBe(true);
    expect(lengthOk('りす', 'three')).toBe(false);
    expect(lengthOk('りす', 'any')).toBe(true);
  });
});

describe('judge（判定の順番）', () => {
  it('一覧にあることば → 通る（次の頭の字つき）', () => {
    expect(judge('りんご', ctx({ head: 'り' }))).toEqual({ kind: 'ok', word: 'りんご', next: 'ご' });
  });

  it('通る：りす → 次は「す」', () => {
    expect(judge('リス', ctx())).toEqual({ kind: 'ok', word: 'りす', next: 'す' });
  });

  it('一覧に無い「ん」で終わることば → 言い直し（負けにしない）', () => {
    expect(judge('りあいうん', ctx())).toMatchObject({ kind: 'retry', reason: 'notInList', endsWithN: true });
  });

  it('一覧にある「ん」で終わることば → 負け', () => {
    expect(judge('みかん', ctx({ head: 'み' }))).toEqual({ kind: 'lose', reason: 'n', word: 'みかん' });
  });

  it('既に出たことば → 負け（一覧の有無によらない）', () => {
    expect(judge('りす', ctx({ used: new Set(['しりとり', 'りす']) }))).toMatchObject({ kind: 'lose', reason: 'used' });
    expect(judge('りゅうぐう', ctx({ used: new Set(['しりとり', 'りゅうぐう']) }))).toMatchObject({ kind: 'lose', reason: 'used' });
  });

  it('頭の字が違う「ん」で終わることば → 言い直し（2 が 6 より先）', () => {
    expect(judge('みかん', ctx({ head: 'り' }))).toMatchObject({ kind: 'retry', reason: 'head' });
  });

  it('文字数しばりに合わない → 言い直し（3 が 4 より先：出たことばでも負けにしない）', () => {
    const c = ctx({ shibari: { theme: null, length: 'three' }, used: new Set(['りす']) });
    expect(judge('りす', c)).toMatchObject({ kind: 'retry', reason: 'length' });
  });

  it('テーマしばりの一覧に無い → 言い直し', () => {
    const c = ctx({ head: 'ら', shibari: { theme: 'tabemono', length: 'any' } });
    expect(judge('らっぱ', c)).toMatchObject({ kind: 'retry', reason: 'theme' });
  });

  it('「みんなが OK」で通したことばが「ん」で終わる → 負け', () => {
    expect(judge('りあいうん', ctx({ accepted: true }))).toMatchObject({ kind: 'lose', reason: 'n' });
  });

  it('「みんなが OK」で通したことば → 通る。後でもう一度言うと負け', () => {
    const first = judge('りゅうぐう', ctx({ accepted: true }));
    expect(first).toEqual({ kind: 'ok', word: 'りゅうぐう', next: 'う' });
    const used = new Set(['しりとり', 'りゅうぐう']);
    expect(judge('りゅうぐう', ctx({ used }))).toMatchObject({ kind: 'lose', reason: 'used' });
  });

  it('「みんなが OK」でも頭の字・文字数は通さない', () => {
    expect(judge('すいか', ctx({ accepted: true }))).toMatchObject({ kind: 'retry', reason: 'head' });
  });

  it('文言', () => {
    const c = ctx({ head: 'る', shibari: { theme: 'tabemono', length: 'three' } });
    expect(retryMessage({ kind: 'retry', reason: 'head', word: '', endsWithN: false }, c)).toBe('「る」ではじまることばを入れてね');
    expect(retryMessage({ kind: 'retry', reason: 'length', word: '', endsWithN: false }, c)).toBe('3文字のことばを入れてね');
    expect(retryMessage({ kind: 'retry', reason: 'theme', word: '', endsWithN: false }, c)).toBe('「たべもの」の一覧にありません');
    expect(retryMessage({ kind: 'retry', reason: 'notInList', word: '', endsWithN: false }, c)).toBe(
      'このことばは一覧にありません（負けにはなりません）',
    );
    expect(retryMessage({ kind: 'retry', reason: 'notKana', word: '', endsWithN: false }, c)).toBe('ひらがなかカタカナで入れてね');
    expect(loseMessage('used', 'りんご')).toBe('「りんご」はもう出ました');
    expect(loseMessage('n')).toBe('「ん」で終わったので負け');
  });
});

describe('CPU', () => {
  const pc = { dict: SMALL, rules: R, shibari: { theme: null, length: 'any' as const }, head: 'り', used: new Set(['しりとり']) };

  it('ふつう：続けられることばから選ぶ（「ん」で終わることばを選ばない）', () => {
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const m = cpuMove({ ...pc, head: 'み' }, 'normal', () => r);
      expect(m).toEqual({ kind: 'giveUp' }); // みかん しか無い
    }
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const m = cpuMove(pc, 'normal', () => r);
      expect(m.kind).toBe('word');
      if (m.kind === 'word') expect(['りんご', 'りす']).toContain(m.word);
    }
  });

  it('よわい：10手に1回くらい「ん」で終わることばを言う（乱数が小さいとき）', () => {
    const m = cpuMove(pc, 'weak', () => 0.01);
    expect(m).toEqual({ kind: 'word', word: 'りんご', blunder: false });
    // 「り」ではじまる「ん」で終わる語が無いので、わざと負けは出ない（通常の手）
    const m2 = cpuMove({ ...pc, head: 'み' }, 'weak', () => 0.01);
    expect(m2).toEqual({ kind: 'word', word: 'みかん', blunder: true });
  });

  it('よわい：ふだんは「やさしい」ことばを選ぶ', () => {
    const m = cpuMove(pc, 'weak', () => 0.5);
    expect(m).toMatchObject({ kind: 'word', word: 'りんご' });
  });

  it('出せることばが無ければ「まいった」（例外・無限ループにしない）', () => {
    expect(cpuMove({ ...pc, head: 'ぬ' }, 'normal', Math.random)).toEqual({ kind: 'giveUp' });
    expect(cpuMove({ ...pc, head: 'ぬ' }, 'strong', Math.random)).toEqual({ kind: 'giveUp' });
    expect(cpuMove({ ...pc, head: 'ぬ' }, 'weak', Math.random)).toEqual({ kind: 'giveUp' });
  });

  it('つよい：残りの語数が少ない字で終わることばを選ぶ', () => {
    // 「か」ではじまる候補：からす（→す：すいか 1語）・かば（→ば：ばす・ばれえ 2語）
    const c = { ...pc, head: 'か' };
    expect(followCount(c, 'す')).toBe(1);
    expect(followCount(c, 'ば')).toBe(2);
    for (const r of [0, 0.5, 0.99]) expect(cpuMove(c, 'strong', () => r)).toMatchObject({ word: 'からす' });
  });

  it('つよい：自分の出すことばは数から除く', () => {
    const dict = buildDictionary([w('とまと'), w('とけい'), w('いと'), w('いし')]);
    // とまと → と：残り とけい 1語（とまと自身は除く）／ とけい → い：いと・いし 2語
    const c = { dict, rules: R, shibari: { theme: null, length: 'any' as const }, head: 'と', used: new Set<string>() };
    expect(cpuMove(c, 'strong', () => 0)).toMatchObject({ word: 'とまと' });
  });

  it('小さいかなを2文字で続けるとき、続かなければ CPU は「まいった」', () => {
    const c = { ...pc, rules: PAIR, head: lastKana('きしゃ', PAIR), used: new Set(['しりとり', 'きしゃ', 'しゃしん']) };
    expect(c.head).toBe('しゃ');
    expect(cpuMove(c, 'normal', Math.random)).toEqual({ kind: 'giveUp' });
  });

  it('しばり（テーマ）の候補だけから選ぶ', () => {
    const c = { ...pc, head: 'か', shibari: { theme: 'doubutsu' as const, length: 'any' as const } };
    const list = candidates(c).map((x) => x.kana).sort();
    expect(list).toEqual(['かば', 'からす']);
  });
});

describe('ヒント', () => {
  const pc = { dict: SMALL, rules: R, shibari: { theme: null, length: 'any' as const }, head: 'か', used: new Set(['しりとり']) };

  it('まだ出ていない・「ん」で終わらない・しばりに合うことば', () => {
    const word = hintWord(pc, new Set(), () => 0);
    expect(['かば', 'からす']).toContain(word);
  });

  it('押すたびに次のことば（出したものを避ける）', () => {
    const a = hintWord(pc, new Set(), () => 0)!;
    const b = hintWord(pc, new Set([a]), () => 0)!;
    expect(b).not.toBe(a);
  });

  it('見つからなければ null（画面は「見つかりません」）', () => {
    expect(hintWord({ ...pc, head: 'ぬ' }, new Set(), () => 0)).toBeNull();
    expect(hintWord({ ...pc, shibari: { theme: 'karada', length: 'any' } }, new Set(), () => 0)).toBeNull();
    expect(HINT_NONE).toBe('このルール・しばりでは、一覧に見つかりません');
  });

  it('伏せ字は1文字目と文字数だけ', () => {
    expect(maskedHint('からす')).toBe('か◯◯');
    expect(maskedHint('こーひー')).toBe('こ◯◯◯');
  });
});

describe('しばりの語数', () => {
  it('テーマ・文字数の掛け合わせで数える', () => {
    expect(countForShibari(SMALL, { theme: null, length: 'any' })).toBe(17);
    expect(countForShibari(SMALL, { theme: 'doubutsu', length: 'three' })).toBe(3); // ごりら・ぱんだ・からす
  });
});

describe('isSubmitKey（IME の Enter）', () => {
  it('isComposing が真なら決定しない', () => {
    expect(isSubmitKey({ key: 'Enter', isComposing: true, keyCode: 13 })).toBe(false);
  });
  it('keyCode 229（Safari の確定直後）なら決定しない', () => {
    expect(isSubmitKey({ key: 'Enter', isComposing: false, keyCode: 229 })).toBe(false);
  });
  it('ふつうの Enter は決定', () => {
    expect(isSubmitKey({ key: 'Enter', isComposing: false, keyCode: 13 })).toBe(true);
  });
  it('Enter 以外は決定しない', () => {
    expect(isSubmitKey({ key: 'a' })).toBe(false);
  });
});

describe('時計（裏のタブで止める）', () => {
  it('動いているあいだだけ減る', () => {
    let c = newClock(10);
    c = clockRun(c, 1000);
    expect(clockRemaining(c, 4000)).toBe(7000);
    c = clockPause(c, 4000); // hidden
    expect(clockRemaining(c, 60000)).toBe(7000); // 裏のあいだは減らない
    c = clockRun(c, 60000); // visible
    expect(clockRemaining(c, 62000)).toBe(5000);
    expect(clockExpired(c, 66999)).toBe(false);
    expect(clockExpired(c, 67000)).toBe(true);
  });

  it('止めたまま run を2度呼んでも二重に数えない', () => {
    let c = clockRun(newClock(20), 0);
    c = clockRun(c, 5000);
    expect(clockRemaining(c, 5000)).toBe(15000);
  });

  it('制限なしは Infinity で切れない', () => {
    const c = clockRun(newClock(0), 0);
    expect(clockRemaining(c, 1e9)).toBe(Infinity);
    expect(clockExpired(c, 1e9)).toBe(false);
  });
});

describe('読み上げの声', () => {
  it('localService: false の声しか無ければ null（ボタンを出さない）', () => {
    expect(pickVoice([{ lang: 'ja-JP', localService: false, name: 'Google 日本語' }])).toBeNull();
    expect(pickVoice([])).toBeNull();
  });
  it('端末内の日本語の声だけを選ぶ', () => {
    const v = pickVoice([
      { lang: 'en-US', localService: true },
      { lang: 'ja-JP', localService: false },
      { lang: 'ja-JP', localService: true, name: 'Kyoko' },
    ]);
    expect(v?.name).toBe('Kyoko');
  });
});

describe('結果', () => {
  it('往復の数・一番長いことば', () => {
    expect(roundsOf(1)).toBe(0);
    expect(roundsOf(3)).toBe(1);
    expect(roundsOf(48)).toBe(23);
    expect(longestWord(['しりとり', 'りす', 'すいか', 'からす'])).toBe('すいか');
    expect(longestWord(['しりとり'])).toBeNull();
  });

  it('ルールの1行', () => {
    expect(rulesLine(R)).toBe('ー：とばす・小さい字：大きく・濁点：そのまま');
    expect(rulesLine({ longVowel: 'vowel', smallKana: 'pair', dakuten: 'loose' })).toBe('ー：母音・小さい字：2文字・濁点：取ってよい');
  });

  it('共有文に出したことばは入れない', () => {
    const text = shareText({ mode: 'cpu', level: 'strong', won: true, rounds: 23, words: 47, url: 'https://hasokon.com/games/shiritori/' });
    expect(text).toBe('しりとりで CPU（つよい）に 23 往復で勝った\nhttps://hasokon.com/games/shiritori/');
    const party = shareText({ mode: 'party', rounds: 3, words: 7, url: 'u' });
    expect(party).toBe('みんなでしりとり、7 ことば続いた\nu');
  });
});
