/**
 * ローマ字の自由入力（答えを見ない ローマ字 → カタカナ 変換）
 *
 * 仕様: docs/features/game-mini-crossword.md の「ローマ字の自由入力」
 *
 * ## `typing-romaji.ts` を使わない理由
 *
 * あちらは「決まったかなの語に、打たれたローマ字が妥当か」を照らし合わせるもので、
 * **答えを知っていることが前提**になっている。クロスワードで答えに照らすと、
 * 「受け付けられた打鍵」から正解が漏れる。だからここは答えを一切見ない
 * 自由入力の変換にする（変換表もこのモジュールが持つ。`typing-romaji.ts` は参照にとどめる）。
 *
 * ## 何を返すか
 *
 * `romajiToKana(state, key)` は1打ごとに呼ぶ純関数で、
 * 「確定したカタカナ（マスに入れる字。**大きい字に直したもの**）」と
 * 「まだ確定していないローマ字（`pending`）」を返す。マスへの入れ方
 * （拗音は2マス・語の最後のマスでは入るぶんだけ）は呼び出し側（`crossword.ts`）が決める。
 *
 * ## 決めごと（テストで固定）
 *
 * - ヘボン式・訓令式の両方を受け付ける（shi / si、chi / ti、tsu / tu、fu / hu、ja / zya / jya）
 * - **拗音は2文字**：`kya` → キ・ヤ（クロスワードは小さい字を大きい字で書く）
 * - **促音はツ**：同じ子音の重ね打ち（`kk`）でツを確定し、子音は次へ持ち越す。`xtu`・`ltu` もツ
 * - **長音**：`-` → ー
 * - **「n」の確定**：`n` の次が母音・`y` なら な行・にゃ行、`n`・`'`・それ以外の子音なら ン。
 *   未確定の `n` のまま移動したとき・語の最後のマスで止まったときは ン（`flushPending`）
 * - 小さい字の打ち方（`xa`・`la` など）は大きい字として入れる（ァ → ア）
 */

/** 入力の途中の状態。未確定のローマ字だけを持つ */
export interface RomajiState {
  /** まだかなになっていないローマ字（小文字）。例：`'k'`・`'ky'`・`'n'` */
  pending: string;
}

/** 1打の結果 */
export interface RomajiOutcome {
  state: RomajiState;
  /** この1打で確定した字（大きい字のカタカナ・ー）。マスに順に入れる */
  out: string[];
}

export const EMPTY_ROMAJI: RomajiState = { pending: '' };

/** 小さい字 → 大きい字（クロスワードは大きい字で書く） */
const SMALL_TO_LARGE: Record<string, string> = {
  ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ',
  ッ: 'ツ', ャ: 'ヤ', ュ: 'ユ', ョ: 'ヨ', ヮ: 'ワ', ヵ: 'カ', ヶ: 'ケ',
};

/** カタカナの小さい字を大きい字に直す（それ以外はそのまま） */
export function toLargeKana(text: string): string {
  return Array.from(text, (ch) => SMALL_TO_LARGE[ch] ?? ch).join('');
}

const VOWELS = 'aiueo';

/** 行ごとの5文字（あ段〜お段）。空文字はその段が無い */
const ROWS: Record<string, string> = {
  '': 'アイウエオ',
  k: 'カキクケコ',
  g: 'ガギグゲゴ',
  s: 'サシスセソ',
  z: 'ザジズゼゾ',
  t: 'タチツテト',
  d: 'ダヂヅデド',
  n: 'ナニヌネノ',
  h: 'ハヒフヘホ',
  b: 'バビブベボ',
  p: 'パピプペポ',
  m: 'マミムメモ',
  y: 'ヤイユイェヨ',
  r: 'ラリルレロ',
  w: 'ワウィウウェヲ',
  x: 'ァィゥェォ',
  l: 'ァィゥェォ',
  v: 'ヴァヴィヴヴェヴォ',
  f: 'ファフィフフェフォ',
  j: 'ジャジジュジェジョ',
};

/** 1段ずつ文字数が違う行（ヤ行・ワ行・ヴ・フ・ジ）を正しく切るための表 */
const ROW_SPLIT: Record<string, string[]> = {
  y: ['ヤ', 'イ', 'ユ', 'イェ', 'ヨ'],
  w: ['ワ', 'ウィ', 'ウ', 'ウェ', 'ヲ'],
  v: ['ヴァ', 'ヴィ', 'ヴ', 'ヴェ', 'ヴォ'],
  f: ['ファ', 'フィ', 'フ', 'フェ', 'フォ'],
  j: ['ジャ', 'ジ', 'ジュ', 'ジェ', 'ジョ'],
};

/** 拗音（子音＋y＋母音）の頭のかな。`kya` → キ＋ャ */
const YOUON_HEAD: Record<string, string> = {
  ky: 'キ', gy: 'ギ', sy: 'シ', zy: 'ジ', jy: 'ジ', ty: 'チ', cy: 'チ', dy: 'ヂ',
  ny: 'ニ', hy: 'ヒ', by: 'ビ', py: 'ピ', my: 'ミ', ry: 'リ', xy: '', ly: '',
};
const YOUON_TAIL = ['ャ', 'ィ', 'ュ', 'ェ', 'ョ'];

/** 子音2文字の行（sh・ch・ts・th・dh）。`sha` → シャ */
const DIGRAPH_ROWS: Record<string, string[]> = {
  sh: ['シャ', 'シ', 'シュ', 'シェ', 'ショ'],
  ch: ['チャ', 'チ', 'チュ', 'チェ', 'チョ'],
  ts: ['ツァ', 'ツィ', 'ツ', 'ツェ', 'ツォ'],
  th: ['テャ', 'ティ', 'テュ', 'テェ', 'テョ'],
  dh: ['デャ', 'ディ', 'デュ', 'デェ', 'デョ'],
};

/** ローマ字 → カタカナ（小さい字を含むことがある）の表。モジュール読み込み時に1回だけ作る */
const TABLE: ReadonlyMap<string, string> = (() => {
  const table = new Map<string, string>();
  for (const [head, chars] of Object.entries(ROWS)) {
    const split = ROW_SPLIT[head] ?? Array.from(chars);
    split.forEach((kana, i) => table.set(head + VOWELS[i], kana));
  }
  // ヤ行の「yi」「ye」、ワ行の「wi」「we」は IME によって扱いが違うので、
  // 打てば何かは入るように残しておく（上の表のまま）
  for (const [head, kana] of Object.entries(YOUON_HEAD)) {
    YOUON_TAIL.forEach((tail, i) => table.set(head + VOWELS[i], kana + tail));
  }
  for (const [head, split] of Object.entries(DIGRAPH_ROWS)) {
    split.forEach((kana, i) => table.set(head + VOWELS[i], kana));
  }
  // ヘボン式と訓令式の揺れ・単独の表記
  table.set('shi', 'シ');
  table.set('chi', 'チ');
  table.set('tsu', 'ツ');
  table.set('fu', 'フ');
  table.set('ji', 'ジ');
  table.set('ca', 'カ');
  table.set('cu', 'ク');
  table.set('co', 'コ');
  table.set('qa', 'クァ');
  table.set('qi', 'クィ');
  table.set('qu', 'ク');
  table.set('qe', 'クェ');
  table.set('qo', 'クォ');
  table.set('nn', 'ン');
  table.set('xn', 'ン');
  table.set('xtu', 'ッ');
  table.set('ltu', 'ッ');
  table.set('xtsu', 'ッ');
  table.set('ltsu', 'ッ');
  table.set('xya', 'ャ');
  table.set('xyu', 'ュ');
  table.set('xyo', 'ョ');
  table.set('lya', 'ャ');
  table.set('lyu', 'ュ');
  table.set('lyo', 'ョ');
  table.set('xwa', 'ヮ');
  table.set('lwa', 'ヮ');
  table.set('xka', 'ヵ');
  table.set('xke', 'ヶ');
  table.set('wo', 'ヲ');
  return table;
})();

/** 表のどれかの書き出しになっているか（まだ続きを待つべきか） */
const PREFIXES: ReadonlySet<string> = (() => {
  const set = new Set<string>();
  for (const key of TABLE.keys()) {
    for (let i = 1; i < key.length; i++) set.add(key.slice(0, i));
  }
  return set;
})();

/** 子音（重ね打ちで促音になるもの）。n は「ン」になるので入れない */
const GEMINATE = new Set(Array.from('kgsztdhbpmyrwfjvcq'));

/** カタカナ（小さい字を含む）を、マスに入れる大きい字の配列にする */
function chars(kana: string): string[] {
  return Array.from(toLargeKana(kana));
}

/**
 * 1打ぶん進める。`key` は1文字（英字・`-`・`'`）。それ以外は何もしない。
 *
 * 表に無い並びを打ったときは、**それまでの未確定を捨てて**今の1打から打ち直す
 * （IME と同じく、打ち間違いでマスに妙な字が入らないようにする）。
 */
export function romajiToKana(state: RomajiState, key: string): RomajiOutcome {
  const k = key.toLowerCase();
  const out: string[] = [];

  if (k === '-') {
    if (state.pending === 'n') out.push('ン');
    out.push('ー');
    return { state: EMPTY_ROMAJI, out };
  }
  if (k === "'") {
    if (state.pending === 'n') out.push('ン');
    return { state: EMPTY_ROMAJI, out };
  }
  if (!/^[a-z]$/.test(k)) return { state, out };

  let buffer = state.pending + k;
  // 確定できるところまで繰り返す（`kk` → ツ＋`k` のように、1打で2回確定することがある）
  for (;;) {
    // n の確定：次が母音・y なら な行・にゃ行に続く。n なら「nn」で ン（表にある）。
    // それ以外の子音なら ン を確定して、子音は次へ持ち越す
    if (buffer.length === 2 && buffer[0] === 'n' && !VOWELS.includes(buffer[1]) && buffer[1] !== 'y' && buffer[1] !== 'n') {
      out.push('ン');
      buffer = buffer[1];
      continue;
    }
    // 促音：同じ子音の重ね打ち
    if (buffer.length === 2 && buffer[0] === buffer[1] && GEMINATE.has(buffer[0])) {
      out.push('ツ');
      buffer = buffer[1];
      continue;
    }
    const kana = TABLE.get(buffer);
    if (kana !== undefined && buffer !== 'n') {
      out.push(...chars(kana));
      return { state: EMPTY_ROMAJI, out };
    }
    if (PREFIXES.has(buffer)) return { state: { pending: buffer }, out };
    // 表に無い並び：未確定を捨てて、今の1打だけで打ち直す
    if (buffer.length > 1) {
      buffer = k;
      continue;
    }
    return { state: EMPTY_ROMAJI, out };
  }
}

/**
 * 未確定のローマ字を確定する（移動したとき・語の最後のマスで止まったとき）。
 *
 * 未確定の `n` だけが ン になる。ほかの途中の子音（`k`・`ky`）は字にならないので捨てる。
 */
export function flushPending(state: RomajiState): string[] {
  return state.pending === 'n' ? ['ン'] : [];
}

/**
 * 未確定の `n` を、今のマスに仮に入れておく字（ン）。それ以外は null。
 *
 * 語の最後のマスで `n` を打ったときに「ン で止まれる」ようにするため。
 * 続けて母音を打てば ナ行 に置き換わる。
 */
export function tentativeOf(state: RomajiState): string | null {
  return state.pending === 'n' ? 'ン' : null;
}

/** 文字列をまとめて打ったときの結果（テストと、貼り付けの確認用） */
export function typeAll(text: string, state: RomajiState = EMPTY_ROMAJI): RomajiOutcome {
  let current = state;
  const out: string[] = [];
  for (const key of Array.from(text)) {
    const r = romajiToKana(current, key);
    out.push(...r.out);
    current = r.state;
  }
  return { state: current, out };
}
