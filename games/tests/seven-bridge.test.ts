import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seededRng, type Rank, type Suit } from '@/lib/cards';
import {
  allCards,
  bestMelds,
  canLayOff,
  cardPoints,
  chiCards,
  claimOptions,
  classifyMeld,
  cpuView,
  discardCard,
  drawCard,
  drawWashes,
  handPoints,
  HUMAN,
  isMeld,
  layOff,
  layOffError,
  layOffResult,
  MAX_RESHUFFLES,
  meldError,
  newGame,
  nextRound,
  placeOf,
  playMeld,
  ponCards,
  resolveClaim,
  ROUNDS,
  skippedSeats,
  totals,
  type GameState,
  type Level,
  type Meld,
  type SCard,
} from '@/lib/seven-bridge';
import { chooseDiscard, cpuStep, resolveWithChoice } from '@/lib/seven-bridge-cpu';

/**
 * セブンブリッジのテスト。仕様: docs/features/game-seven-bridge.md の「テスト」
 */

const SUIT: Record<string, Suit> = { s: 'spade', h: 'heart', d: 'diamond', c: 'club' };
const RANK: Record<string, number> = { A: 1, J: 11, Q: 12, K: 13 };
let nextId = 1000;

/** `'7h'` `'10s'` `'Qc'` `'X'`（ジョーカー）から札を作る */
function c(code: string): SCard {
  nextId += 1;
  if (code === 'X') return { id: nextId, joker: true };
  const suit = SUIT[code.slice(-1)];
  const r = code.slice(0, -1);
  const rank = (RANK[r] ?? Number(r)) as Rank;
  return { id: nextId, joker: false, suit, rank };
}
const cs = (codes: string) => codes.split(' ').map(c);

function meldOf(codes: string, owner = 1): Meld {
  const k = classifyMeld(cs(codes));
  if (!k) throw new Error(`組でない: ${codes}`);
  return { id: 99, owner, kind: k.kind, cards: k.cards };
}

/** 局面を手で組む。手番は 0 番の `play`（山札から引いた後） */
function stateWith(hands: SCard[][], patch: Partial<GameState> = {}): GameState {
  const base = newGame({ players: hands.length, joker: false }, seededRng(1));
  return {
    ...base,
    hands,
    stock: cs('2c 3c 4c 5c'),
    discard: cs('9d'),
    melds: [],
    phase: 'play',
    turn: 0,
    took: 'draw',
    meldedBeforeTurn: false,
    discards: 10,
    ...patch,
  };
}

describe('組の判定', () => {
  it.each([
    ['7s', true],
    ['7s 7h', true],
    ['6h 7h', true],
    ['7h 8h', true],
    ['6h 7s', false],
    ['5h 6h 7h', true],
    ['5h 6h', false],
    ['Qc Kc Ac', false],
    ['Kc Ac 2c', false],
    ['3d 3s 3c 3h', true],
    ['3d 3s 3c', true],
    ['3d 3s', false],
    ['9s 10s Js Qs Ks', true],
    ['5h 7h', false],
  ])('%s → %s', (codes, ok) => {
    expect(isMeld(cs(codes))).toBe(ok);
  });

  it('7 1枚は「seven」、2枚の7は同じ数字、7を含む2枚の連番は連番', () => {
    expect(classifyMeld(cs('7s'))?.kind).toBe('seven');
    expect(classifyMeld(cs('7s 7h'))?.kind).toBe('set');
    expect(classifyMeld(cs('6h 7h'))?.kind).toBe('run');
  });

  it('ジョーカーは穴か端を埋める。2枚の組には使えない', () => {
    expect(classifyMeld(cs('5h X 7h'))?.kind).toBe('run');
    expect(classifyMeld(cs('3d 3s X'))?.kind).toBe('set');
    expect(isMeld(cs('7h X'))).toBe(false);
    expect(isMeld(cs('3d X'))).toBe(false);
  });

  it('3d 3s 3c 3h に 3 は付けられない（同じ数字は4枚まで）', () => {
    expect(canLayOff(meldOf('3d 3s 3c 3h'), c('3s'))).toBe(false);
    expect(canLayOff(meldOf('3d 3s 3c 3h'), c('X'))).toBe(false);
    expect(canLayOff(meldOf('3d 3s 3c'), c('3h'))).toBe(true);
  });
});

describe('付ける', () => {
  it('7 の1枚の組に同じマークの6を付けると連番になり、その後は7を付けられない', () => {
    const run = layOffResult(meldOf('7s'), c('6s')) as Meld;
    expect(run.kind).toBe('run');
    expect(canLayOff(run, c('7h'))).toBe(false);
    expect(canLayOff(run, c('8s'))).toBe(true);
    expect(canLayOff(run, c('5s'))).toBe(true);
  });

  it('7 の1枚の組に別の7を付けると同じ数字になり、その後は6・8を付けられない', () => {
    const set = layOffResult(meldOf('7s'), c('7h')) as Meld;
    expect(set.kind).toBe('set');
    expect(canLayOff(set, c('6s'))).toBe(false);
    expect(canLayOff(set, c('8h'))).toBe(false);
    expect(canLayOff(set, c('7d'))).toBe(true);
  });

  it('違うマークの6は7の1枚の組に付けられない。連番は A の下・K の上に伸びない', () => {
    expect(canLayOff(meldOf('7s'), c('6h'))).toBe(false);
    expect(canLayOff(meldOf('Jc Qc Kc'), c('Ac'))).toBe(false);
    expect(canLayOff(meldOf('Ad 2d 3d'), c('Kd'))).toBe(false);
  });

  it('自分が組を出す前は付けられない。出した後は他人の組にも付けられる', () => {
    const other = meldOf('5h 6h 7h', 1);
    const card = c('8h');
    const s = stateWith([[card, c('Kd'), c('2s')], cs('Ac Ad')], { melds: [other] });
    expect(layOffError(s, 0, card.id, other.id)).toMatch(/自分の組/);
    const withMine = { ...s, melds: [other, { ...meldOf('9s 9d 9c', 0), id: 100 }] };
    expect(layOffError(withMine, 0, card.id, other.id)).toBeNull();
    const after = layOff(withMine, 0, card.id, other.id);
    expect(after.melds.find((m) => m.id === other.id)?.cards).toHaveLength(4);
    expect(after.hands[0]).toHaveLength(2);
  });
});

describe('手番と上がり', () => {
  it('組と付けで手札を0枚にできない（捨てる1枚を残す）', () => {
    const hand = cs('7s 7h');
    const s = stateWith([hand, cs('Ac Ad')]);
    expect(meldError(s, 0, hand.map((x) => x.id))).toMatch(/捨てる1枚/);
    expect(meldError(s, 0, [hand[0].id])).toBeNull();
  });

  it('最後の1枚を捨てて上がる。残り札が失点になる', () => {
    const last = c('4s');
    const s = stateWith([[last], cs('Ac 7d Kh')], { meldedBeforeTurn: true });
    const out = discardCard(s, 0, last.id);
    expect(out.phase).toBe('roundOver');
    expect(out.results[0].winner).toBe(0);
    expect(out.results[0].penalties).toEqual([0, 31]);
  });

  it('失点：A,7,K が残ったら 1+20+10＝31。ジョーカーは50', () => {
    expect(handPoints(cs('Ac 7d Kh'))).toBe(31);
    expect(cardPoints(c('X'))).toBe(50);
    expect(cardPoints(c('10h'))).toBe(10);
    expect(cardPoints(c('Jh'))).toBe(10);
  });

  it('一度に全部出して上がり（7枚の組→最後の1枚を捨てる）で失点2倍', () => {
    const hand = cs('3s 3h 3d 7c 8c 9c 7d Kd');
    const s = stateWith([hand, cs('Ac 2d Kh')], { meldedBeforeTurn: false, took: 'draw' });
    let t = playMeld(s, 0, hand.slice(0, 3).map((x) => x.id));
    t = playMeld(t, 0, hand.slice(3, 6).map((x) => x.id));
    t = playMeld(t, 0, [hand[6].id]);
    t = discardCard(t, 0, hand[7].id);
    expect(t.results[0].allAtOnce).toBe(true);
    expect(t.results[0].penalties).toEqual([0, (1 + 2 + 10) * 2]);
  });

  it('前の手番に組を出していたら、一度に全部出して上がりにならない', () => {
    const last = c('4s');
    const s = stateWith([[last], cs('Ac')], { meldedBeforeTurn: true });
    expect(discardCard(s, 0, last.id).results[0].allAtOnce).toBe(false);
  });
});

describe('ポン', () => {
  /** 0 番が 5h を捨てた直後の局面を作る */
  function afterDiscard(hands: SCard[][], card = c('5h')): GameState {
    const s = stateWith([[card, ...hands[0]], ...hands.slice(1)]);
    return discardCard(s, 0, card.id);
  }

  it('同じ数字を2枚以上持つ人だけがポンできる', () => {
    const s = afterDiscard([cs('Ks Qs'), cs('2c 3c 4d'), cs('5s 5d Jc'), cs('5c 9d 9s')]);
    expect(s.phase).toBe('claim');
    expect(claimOptions(s).map((o) => o.pon)).toEqual([false, false, true, false]);
  });

  it('取った人は山札を引かず、取った人の次から順番が続く（間の人を飛ばす）', () => {
    const s = afterDiscard([cs('Ks Qs'), cs('2c 3c 4d'), cs('5s 5d Jc'), cs('9c 9d 9s')]);
    const stock = s.stock.length;
    const t = resolveClaim(s, ['pass', 'pass', 'pon', 'pass']);
    expect(t.turn).toBe(2);
    expect(t.phase).toBe('play');
    expect(t.took).toBe('pon');
    expect(t.stock).toHaveLength(stock);
    expect(t.hands[2].map((x) => (x.joker ? 0 : x.rank))).toEqual([11]);
    expect(t.melds.at(-1)?.cards.map((x) => (x.joker ? 0 : x.rank))).toEqual([5, 5, 5]);
    expect(t.last).toMatchObject({ kind: 'pon', player: 2, skipped: [1] });
    const u = discardCard(t, 2, t.hands[2][0].id);
    // ポンで手札が 1 枚になり、それを捨てて上がれる
    expect(u.phase).toBe('roundOver');
    expect(u.results[0].winner).toBe(2);
    expect(u.results[0].allAtOnce).toBe(false);
  });

  it('ポンとチーが重なったらポン', () => {
    // 1 番は 6h 7h でチーでき、3 番は 5s 5d でポンできる
    const s = afterDiscard([cs('Ks Qs'), cs('6h 7h 2c 9s'), cs('2d 3d 4d'), cs('5s 5d Jc')]);
    expect(claimOptions(s)[1]).toEqual({ pon: false, chi: true });
    expect(claimOptions(s)[3]).toEqual({ pon: true, chi: false });
    const t = resolveClaim(s, ['pass', 'chi', 'pass', 'pon']);
    expect(t.turn).toBe(3);
    expect(t.took).toBe('pon');
  });

  it('手札が2枚だけ（同じ数字2枚）ならポンできない（捨てる札が残らない）', () => {
    expect(ponCards(cs('5s 5d'), c('5h'))).toBeNull();
    expect(ponCards(cs('5s 5d 9c'), c('5h'))).toHaveLength(2);
  });

  it('飛ばされる席：捨てた人の次から取った人の手前まで', () => {
    expect(skippedSeats(0, 2, 4)).toEqual([1]);
    expect(skippedSeats(3, 2, 4)).toEqual([0, 1]);
    expect(skippedSeats(0, 1, 4)).toEqual([]);
  });

  it('人のポン・チーの確認は時間で打ち切らない（時計を何度進めても「取らない」にならない）', () => {
    // 1 番が捨て、遊ぶ人（0 番）がポンできる
    const card = c('5h');
    const s0 = stateWith([cs('5s 5d Kc'), [card, ...cs('Jd Qd')], cs('2c 3c 4s')], { turn: 1 });
    const s = discardCard(s0, 1, card.id);
    expect(s.phase).toBe('claim');
    let t = s;
    for (let tick = 0; tick < 100; tick += 1) t = cpuStep(t, 'strong', seededRng(tick));
    expect(t).toBe(s);
    // ボタンを押すと進む
    expect(resolveWithChoice(s, 'pass', 'strong').phase).toBe('draw');
    expect(resolveWithChoice(s, 'pon', 'strong').turn).toBe(HUMAN);
  });
});

describe('チー', () => {
  it('直前の人の捨て札だけ（次の人だけがチーできる）', () => {
    const card = c('5h');
    const s0 = stateWith([[card, ...cs('Ks Qs')], cs('9c 9d 9s'), cs('6h 7h 2c')]);
    const s = discardCard(s0, 0, card.id);
    expect(claimOptions(s).map((o) => o.chi)).toEqual([false, false, false]);
    expect(s.phase).toBe('draw');
  });

  it('チーした人は捨て札で連番を出す。7 を含めば2枚でもよい', () => {
    expect(chiCards(cs('7h 2c 3c'), c('6h'))?.map((x) => (x.joker ? 0 : x.rank))).toEqual([7]);
    expect(chiCards(cs('4h 2c 3c'), c('5h'))).toBeNull();
    expect(chiCards(cs('3h 4h 2c 9c'), c('5h'))).toHaveLength(2);
  });

  it('チーで上がれない（チーの後は2枚残す）', () => {
    // 手札 3 枚のうち 2 枚で連番を作ると 1 枚しか残らないので、チーできない
    expect(chiCards(cs('3h 4h 9c'), c('5h'))).toBeNull();
    const card = c('5h');
    const s0 = stateWith([[card, ...cs('Ks Qs')], cs('3h 4h 7c 7d')]);
    const s = discardCard(s0, 0, card.id);
    const t = resolveClaim(s, ['pass', 'chi']);
    expect(t.took).toBe('chi');
    expect(t.hands[1]).toHaveLength(2);
    // 7c 7d で組を出すと 0 枚残り＝チーの後の上がりになるので出せない
    expect(meldError(t, 1, t.hands[1].map((x) => x.id))).toMatch(/チーの後/);
  });

  it('最初の1巡目は捨て札を取れない', () => {
    const card = c('5h');
    const s0 = stateWith([[card, ...cs('Ks Qs')], cs('5s 5d 9c')], { discards: 0 });
    const s = discardCard(s0, 0, card.id);
    expect(s.phase).toBe('draw');
    expect(s.turn).toBe(1);
  });
});

describe('山札切れ', () => {
  it('捨て札の一番上を残して切り直す', () => {
    const top = c('Kd');
    const s = stateWith([cs('2s 3s'), cs('4d 5d')], {
      phase: 'draw',
      took: null,
      stock: [],
      discard: [...cs('6c 7c 8c'), top],
    });
    const t = drawCard(s, 0, seededRng(3));
    expect(t.discard).toEqual([top]);
    expect(t.stock).toHaveLength(2);
    expect(t.hands[0]).toHaveLength(3);
    expect(t.last).toMatchObject({ kind: 'draw', reshuffled: true });
  });

  it('切り直しを使い切って山札がまた尽きたら回戦を流す', () => {
    const s = stateWith([cs('2s 3s'), cs('4d 5d')], {
      phase: 'draw',
      took: null,
      stock: [],
      discard: cs('6c 8c Kd'),
      reshuffles: MAX_RESHUFFLES,
    });
    expect(drawCard(s, 0).results[0]?.winner).toBeNull();
  });

  it('drawWashes：引くと流れるかどうか（画面の文言を分ける）', () => {
    const base = { stock: [] as SCard[], discard: cs('6c 8c Kd'), reshuffles: 0 };
    expect(drawWashes(base)).toBe(false);
    expect(drawWashes({ ...base, reshuffles: MAX_RESHUFFLES })).toBe(true);
    expect(drawWashes({ ...base, discard: cs('Kd') })).toBe(true);
    expect(drawWashes({ ...base, stock: cs('2c') , reshuffles: MAX_RESHUFFLES })).toBe(false);
  });

  it('山札も捨て札も尽きたら回戦を流す（全員の失点を数えて次へ）', () => {
    const s = stateWith([cs('2s 3s'), cs('4d 7d')], { phase: 'draw', took: null, stock: [], discard: cs('Kd') });
    const t = drawCard(s, 0);
    expect(t.phase).toBe('roundOver');
    expect(t.results[0].winner).toBeNull();
    expect(t.results[0].penalties).toEqual([5, 24]);
  });
});

describe('配りと進行', () => {
  it('同じ種で同じ配りになる', () => {
    const a = newGame({ players: 3, joker: false }, seededRng(42));
    const b = newGame({ players: 3, joker: false }, seededRng(42));
    expect(a.hands).toEqual(b.hands);
    expect(a.discard).toEqual(b.discard);
  });

  it('各自7枚・捨て札1枚・残りが山札。ジョーカーありは53枚', () => {
    const s = newGame({ players: 4, joker: false }, seededRng(1));
    expect(s.hands.map((h) => h.length)).toEqual([7, 7, 7, 7]);
    expect(s.discard).toHaveLength(1);
    expect(allCards(s)).toHaveLength(52);
    expect(allCards(newGame({ players: 2, joker: true }, seededRng(1)))).toHaveLength(53);
    expect(s.turn).toBe(HUMAN);
  });

  it('回戦ごとに最初に引く人がずれる', () => {
    const s = { ...newGame({ players: 3, joker: false }, seededRng(1)), phase: 'roundOver' as const };
    expect(nextRound(s, seededRng(2)).turn).toBe(1);
  });

  /** CPU だけで遊ぶ（遊ぶ人の席も CPU が代わる） */
  function simulate(seed: number, players: number, joker: boolean, level: Level): GameState {
    const rng = seededRng(seed);
    let s = newGame({ players, joker }, rng);
    const total = joker ? 53 : 52;
    for (let step = 0; step < 20000 && s.phase !== 'over'; step += 1) {
      if (s.phase === 'roundOver') {
        s = nextRound(s, rng);
        continue;
      }
      // 遊ぶ人の席は CPU と同じ判断で動かす
      if (s.phase === 'claim') s = resolveWithChoice(s, claimOptions(s)[HUMAN].pon ? 'pon' : 'pass', level);
      else if (s.turn === HUMAN && s.phase === 'draw') s = drawCard(s, HUMAN, rng);
      else if (s.turn === HUMAN && s.phase === 'play') {
        const card = chooseDiscard(cpuView(s, HUMAN), level, rng);
        // 組は出せるだけ出す
        for (const m of bestMelds(s.hands[HUMAN], s.hands[HUMAN].length - (s.took === 'chi' ? 2 : 1))) {
          s = playMeld(s, HUMAN, m.map((x) => x.id));
        }
        const still = s.hands[HUMAN].find((x) => x.id === card.id) ?? s.hands[HUMAN][0];
        s = discardCard(s, HUMAN, still.id);
      } else s = cpuStep(s, level, rng);
      if (s.phase !== 'over' && s.phase !== 'roundOver') expect(allCards(s)).toHaveLength(total);
      for (const m of s.melds) expect(isMeld(m.cards)).toBe(true);
    }
    return s;
  }

  it.each([
    [1, 2, false, 'easy'],
    [2, 3, false, 'normal'],
    [3, 4, false, 'strong'],
    [4, 3, true, 'strong'],
    [5, 4, true, 'normal'],
  ] as const)('種 %i・%i人・ジョーカー %s・%s で5回戦が終わる', (seed, players, joker, level) => {
    const s = simulate(seed, players, joker, level);
    expect(s.phase).toBe('over');
    expect(s.results).toHaveLength(ROUNDS);
    expect(totals(s)).toHaveLength(players);
    expect(placeOf(s, HUMAN)).toBeGreaterThanOrEqual(1);
  });
});

describe('CPU', () => {
  it('CPU の判断には他人の手札と山札が渡らない（CpuView に入っていない）', () => {
    const s = newGame({ players: 4, joker: false }, seededRng(7));
    const view = cpuView(s, 2);
    expect(Object.keys(view)).not.toContain('hands');
    expect(Object.keys(view)).not.toContain('stock');
    const others = new Set(s.hands.filter((_, i) => i !== 2).flat().map((x) => x.id));
    const stock = new Set(s.stock.map((x) => x.id));
    const json = JSON.stringify(view);
    const ids = [...json.matchAll(/"id":(\d+)/g)].map((m) => Number(m[1]));
    for (const id of ids) {
      if (s.discard.some((x) => x.id === id)) continue;
      expect(others.has(id)).toBe(false);
      expect(stock.has(id)).toBe(false);
    }
  });

  it('CPU の判断の関数は GameState を受け取らない（型と実装で CpuView だけ）', () => {
    const src = readFileSync(new URL('../lib/seven-bridge-cpu.ts', import.meta.url), 'utf8');
    for (const fn of ['chooseClaim', 'chooseMelds', 'chooseLayOff', 'chooseDiscard', 'candidateIds']) {
      const sig = new RegExp(`export function ${fn}\\(view: CpuView`);
      expect(src, fn).toMatch(sig);
    }
  });

  it('かんたんは 7 を捨てない', () => {
    const s = stateWith([cs('7s 2c Kd'), cs('Ac')]);
    for (let i = 0; i < 30; i += 1) {
      const card = chooseDiscard(cpuView(s, 0), 'easy', seededRng(i));
      expect(card.joker ? 0 : card.rank).not.toBe(7);
    }
  });

  it('ふつうは組の候補に入っていない札のうち点数の高いものを捨てる', () => {
    // 9s 9d は候補、Kd・2c は候補でない → Kd（10 点）
    const s = stateWith([cs('9s 9d Kd 2c'), cs('Ac')]);
    const card = chooseDiscard(cpuView(s, 0), 'normal');
    expect(card.joker ? '' : `${card.rank}${card.suit}`).toBe('13diamond');
  });

  it('つよいは他人が残り2枚以下なら高い札から捨てる', () => {
    const s = stateWith([cs('Ks Qs Js 2c'), cs('Ac 2d')]);
    const card = chooseDiscard(cpuView(s, 0), 'strong');
    expect(card.joker ? 0 : card.rank).toBeGreaterThanOrEqual(11);
  });
});

describe('ページ', () => {
  it('robots: robotsFor(\'seven-bridge\') が書かれている', () => {
    const src = readFileSync(new URL('../app/seven-bridge/page.tsx', import.meta.url), 'utf8');
    expect(src).toContain("robots: robotsFor('seven-bridge')");
  });
});
