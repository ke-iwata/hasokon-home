import { describe, expect, it } from 'vitest';
import {
  CHUN,
  countsOf,
  decompose,
  doraFromIndicator,
  EAST,
  evaluateWin,
  faceIdOf,
  HAKU,
  isAgariShape,
  kindName,
  shanten,
  SOUTH,
  ukeire,
  waitingKinds,
  type Call,
  type WinContext,
} from '@/lib/mahjong-yaku';
import { faceById } from '@/lib/mahjong-tiles';

/**
 * lib/mahjong-yaku.ts（和了の形・役・符・点数）のテスト。
 * 仕様: docs/features/game-mahjong-yonin.md の「確かめること」1〜4
 *
 * 手は「123m456p789s11z」の書き方で書く（z は 1東 2南 3西 4北 5白 6發 7中）。
 */

function kinds(text: string): number[] {
  const out: number[] = [];
  let digits: number[] = [];
  for (const ch of text.replace(/\s/g, '')) {
    if (/[0-9]/.test(ch)) digits.push(Number(ch));
    else {
      const base = { m: 0, p: 9, s: 18, z: 27 }[ch as 'm' | 'p' | 's' | 'z'];
      if (base === undefined) throw new Error(`知らない記号 ${ch}`);
      for (const d of digits) out.push(base + d - 1);
      digits = [];
    }
  }
  return out;
}

function k1(text: string): number {
  return kinds(text)[0];
}

function chi(text: string): Call {
  const ks = kinds(text);
  return { type: 'chi', kind: Math.min(...ks), from: 3, tiles: ks.map((k) => k * 4) };
}
function pon(text: string): Call {
  const ks = kinds(text);
  return { type: 'pon', kind: ks[0], from: 2, tiles: ks.map((k, i) => k * 4 + i) };
}
function ankan(text: string): Call {
  const ks = kinds(text);
  return { type: 'ankan', kind: ks[0], from: 0, tiles: ks.map((k, i) => k * 4 + i) };
}

/** 手（和了牌を含む）と和了牌から評価する。既定は子・東場・南家・ロン */
function win(hand: string, winTile: string, opts: Partial<WinContext> = {}) {
  return evaluateWin({
    concealed: countsOf(kinds(hand)),
    calls: [],
    winTile: k1(winTile),
    tsumo: false,
    seatWind: SOUTH,
    roundWind: EAST,
    dealer: false,
    ...opts,
  });
}

function names(r: ReturnType<typeof win>): string[] {
  if (!r) return [];
  return [...r.yaku.map((y) => y.name), ...r.yakuman.map((y) => y.name)];
}

describe('牌', () => {
  it('34種すべてが牌の絵の ID に対応する', () => {
    for (let k = 0; k < 34; k++) expect(faceById(faceIdOf(k)).name).toBe(kindName(k));
  });

  it('ドラ表示牌の次の牌（9→1・北→東・中→白）', () => {
    expect(doraFromIndicator(k1('9m'))).toBe(k1('1m'));
    expect(doraFromIndicator(k1('5p'))).toBe(k1('6p'));
    expect(doraFromIndicator(k1('4z'))).toBe(EAST);
    expect(doraFromIndicator(CHUN)).toBe(HAKU);
  });
});

describe('和了の形', () => {
  it('一般形・七対子・国士無双', () => {
    expect(isAgariShape(countsOf(kinds('123m456p789s11122z')), 0)).toBe(true);
    expect(isAgariShape(countsOf(kinds('1133m5577p99s1122z')), 0)).toBe(true);
    expect(isAgariShape(countsOf(kinds('19m19p19s12345677z')), 0)).toBe(true);
    expect(isAgariShape(countsOf(kinds('123m456p789s11123z')), 0)).toBe(false);
  });

  it('七対子は同じ牌4枚を2対子と数えない', () => {
    expect(isAgariShape(countsOf(kinds('1111m5577p99s1122z')), 0)).toBe(false);
  });

  it('鳴きがあれば手の中は 3n+2 枚で判定する', () => {
    expect(isAgariShape(countsOf(kinds('456p789s123s11z')), 1)).toBe(true);
    expect(decompose(countsOf(kinds('11z')), 4)).toHaveLength(1);
  });

  const waits: [string, string, string][] = [
    ['両面', '23m456p789s11122z', '14m'],
    ['嵌張', '13m456p789s11122z', '2m'],
    ['辺張', '12m456p789s11122z', '3m'],
    ['単騎', '123m456p789s1112z', '2z'],
    ['双碰', '123m456p789s1122z', '12z'],
    ['延べ単', '1234m456p789s111z', '14m'],
    ['多面張（九蓮の形）', '1112345678999m', '123456789m'],
    ['三面張', '2345678m456p111z', '258m'],
  ];
  for (const [label, hand, expected] of waits) {
    it(`待ちの形：${label}`, () => {
      expect(waitingKinds(countsOf(kinds(hand)), 0)).toEqual(kinds(expected));
    });
  }
});

describe('シャンテン数と受け入れ', () => {
  it('テンパイは0・和了は-1', () => {
    expect(shanten(countsOf(kinds('23m456p789s11122z')), 0)).toBe(0);
    expect(shanten(countsOf(kinds('234m456p789s11122z')), 0)).toBe(-1);
  });
  it('一向聴', () => {
    expect(shanten(countsOf(kinds('23m4567p789s11z35s')), 0)).toBe(1);
  });
  it('七対子と国士無双のシャンテン数も見る', () => {
    expect(shanten(countsOf(kinds('1133m5577p99s112z')), 0)).toBe(0);
    expect(shanten(countsOf(kinds('19m19p19s1234567z')), 0)).toBe(0);
  });
  it('受け入れは見えている枚数を引く', () => {
    const counts = countsOf(kinds('23m456p789s11122z'));
    const visible = countsOf(kinds('23m456p789s11122z1m1m1m'));
    const u = ukeire(counts, 0, visible);
    expect(u.kinds).toEqual(kinds('14m'));
    expect(u.total).toBe(1 + 4);
  });
});

describe('役（成立する手と、似ていて成立しない手）', () => {
  it('立直・一発・門前清自摸和', () => {
    const r = win('234m456p789s11122z', '4m', { tsumo: true, riichi: true, ippatsu: true });
    expect(names(r)).toEqual(expect.arrayContaining(['立直', '一発', '門前清自摸和']));
  });

  it('断么九（喰いタンあり／なし）', () => {
    expect(names(win('234m456p678s23455p', '5p'))).toContain('断么九');
    const open = { calls: [chi('234m')] };
    expect(names(win('456p678s23455p', '5p', open))).toContain('断么九');
    expect(win('456p678s23455p', '5p', { ...open, kuitan: false })).toBeNull();
  });

  it('平和：両面待ちだけ。鳴いた形・雀頭が役牌・嵌張は平和にならない', () => {
    expect(names(win('234m456p789s23455s', '2s'))).toContain('平和');
    expect(names(win('234m456p789s23455s', '2s', { riichi: true, calls: [] }))).toContain('平和');
    // 雀頭が自風（南）
    expect(names(win('234m456p789s23422z', '2s', { riichi: true }))).not.toContain('平和');
    // 嵌張
    expect(names(win('234m456p789s24355s', '3s', { riichi: true }))).not.toContain('平和');
    // 鳴いている（断么九も無いので役なし）
    expect(win('456p789s23455s', '2s', { calls: [chi('234m')] })).toBeNull();
  });

  it('一盃口と二盃口', () => {
    expect(names(win('223344m456p789s11z', '2m', { riichi: true }))).toContain('一盃口');
    const r = win('223344m556677p88s', '8s');
    expect(names(r)).toContain('二盃口');
    expect(names(r)).not.toContain('七対子');
    expect(names(win('223344m456p789s11z', '2m', { riichi: true, calls: [] }))).not.toContain('二盃口');
  });

  it('役牌（三元牌・場風・自風）。客風の刻子は役にならない', () => {
    expect(names(win('234m456p789s55z777z', '7z'))).toContain('役牌 中');
    expect(names(win('234m456p789s55z111z', '1z'))).toContain('場風 東');
    expect(names(win('234m456p789s55z222z', '2z'))).toContain('自風 南');
    expect(win('234m456p789s55z333z', '3z')).toBeNull();
  });

  it('ダブ東（親の東は場風と自風で2翻）', () => {
    const r = win('234m456p789s55z111z', '1z', { seatWind: EAST, dealer: true });
    expect(names(r)).toEqual(expect.arrayContaining(['場風 東', '自風 東']));
  });

  it('嶺上開花・槍槓・海底摸月・河底撈魚', () => {
    expect(names(win('234m456p789s55z777z', '7z', { tsumo: true, rinshan: true }))).toContain('嶺上開花');
    expect(names(win('234m456p789s55z777z', '7z', { chankan: true }))).toContain('槍槓');
    expect(names(win('234m456p789s55z777z', '7z', { tsumo: true, haitei: true }))).toContain('海底摸月');
    expect(names(win('234m456p789s55z777z', '7z', { houtei: true }))).toContain('河底撈魚');
  });

  it('ダブル立直は立直と重ならない', () => {
    const n = names(win('234m456p789s11122z', '4m', { riichi: true, doubleRiichi: true }));
    expect(n).toContain('ダブル立直');
    expect(n).not.toContain('立直');
  });

  it('三色同順（鳴くと1翻）。数がずれていれば無い', () => {
    const r = win('123m123p123s45699m', '9m');
    expect(r?.yaku.find((y) => y.name === '三色同順')?.han).toBe(2);
    const open = win('123p123s45699m', '9m', { calls: [chi('123m')] });
    expect(open?.yaku.find((y) => y.name === '三色同順')?.han).toBe(1);
    expect(names(win('123m123p234s45699m', '9m', { riichi: true }))).not.toContain('三色同順');
  });

  it('一気通貫（鳴くと1翻）', () => {
    expect(win('123456789m456p11z', '1z')?.yaku.find((y) => y.name === '一気通貫')?.han).toBe(2);
    expect(names(win('123456788m456p11z', '1z', { riichi: true }))).not.toContain('一気通貫');
  });

  it('混全帯么九と純全帯么九', () => {
    expect(names(win('123m789p123s99s111z', '1z'))).toContain('混全帯么九');
    expect(names(win('123m789p123s789s11m', '1m'))).toContain('純全帯么九');
    expect(names(win('123m789p234s99s111z', '1z'))).not.toContain('混全帯么九');
  });

  it('七対子（25符）。同じ牌4枚は七対子にならない', () => {
    const r = win('1133m5577p99s1122z', '2z');
    expect(names(r)).toContain('七対子');
    expect(r?.fu).toBe(25);
  });

  it('対々和・三暗刻・三色同刻・三槓子・小三元・混老頭', () => {
    expect(names(win('222m444p666s88s', '8s', { calls: [pon('999m')] }))).toContain('対々和');
    expect(names(win('222m444p666s789s11z', '1z', { tsumo: true }))).toContain('三暗刻');
    expect(names(win('222m222p222s789s11z', '1z', { tsumo: true }))).toContain('三色同刻');
    const kans = [ankan('2222m'), ankan('4444p'), ankan('6666s')];
    expect(names(win('789s11z', '1z', { calls: kans, tsumo: true }))).toContain('三槓子');
    expect(names(win('555z666z77z234m456p', '4p'))).toContain('小三元');
    expect(names(win('111m999p111z22z', '2z', { calls: [pon('999s')] }))).toContain('混老頭');
  });

  it('双碰のロンで完成した刻子は暗刻と数えない（三暗刻にならない）', () => {
    // 222m 444p は暗刻、66s と 11z の双碰で 6s をロン
    const r = win('222m444p666s789s11z', '6s');
    expect(names(r)).not.toContain('三暗刻');
    expect(win('222m444p666s789s11z', '6s', { tsumo: true })?.yaku.map((y) => y.name)).toContain('三暗刻');
  });

  it('混一色・清一色（鳴くと1翻下がる）', () => {
    expect(win('123456m789m11z222z', '2z')?.yaku.find((y) => y.name === '混一色')?.han).toBe(3);
    expect(win('123456789m11122m', '2m')?.yaku.find((y) => y.name === '清一色')?.han).toBe(6);
    const open = win('456789m11z', '1z', { calls: [chi('123m'), pon('222z')] });
    expect(open?.yaku.find((y) => y.name === '混一色')?.han).toBe(2);
  });

  it('役が無い（ドラだけ）手は和了にならない', () => {
    expect(win('456p789s23455s', '2s', { calls: [chi('234m')], doraIndicators: [k1('1s')] })).toBeNull();
  });
});

describe('役満', () => {
  it('国士無双・十三面待ちはダブル役満', () => {
    expect(names(win('19m19p19s11234567z', '7z'))).toEqual(['国士無双']);
    const r = win('19m19p19s12345677z', '7z');
    expect(names(r)).toEqual(['国士無双十三面待ち']);
    expect(r?.score.limit).toBe('ダブル役満');
  });

  it('四暗刻（ツモ）。双碰のロンなら対々和＋三暗刻', () => {
    expect(names(win('222m444p666s11z999s', '9s', { tsumo: true }))).toContain('四暗刻');
    const ron = win('222m444p666s11z999s', '9s');
    expect(names(ron)).toEqual(expect.arrayContaining(['対々和', '三暗刻']));
    expect(names(win('222m444p666s999s11z', '1z'))).toContain('四暗刻単騎');
  });

  it('大三元・小四喜・大四喜・字一色・緑一色・清老頭・九蓮宝燈・四槓子・天和・地和', () => {
    expect(names(win('555z666z777z234m11p', '1p'))).toContain('大三元');
    expect(names(win('111z222z333z44z234m', '2m'))).toContain('小四喜');
    expect(names(win('111z222z333z444z11m', '1m'))).toContain('大四喜');
    expect(names(win('111z222z333z55z666z', '6z'))).toContain('字一色');
    expect(names(win('223344s666s888s66z', '6z'))).toContain('緑一色');
    expect(names(win('111m999m111p999p11s', '1s'))).toContain('清老頭');
    expect(names(win('11123456789995m', '5m'))).toContain('純正九蓮宝燈');
    expect(names(win('11123455678999m', '1m', { riichi: true }))).toContain('九蓮宝燈');
    const kans = [ankan('2222m'), ankan('4444p'), ankan('6666s'), ankan('8888s')];
    expect(names(win('11z', '1z', { calls: kans, tsumo: true }))).toContain('四槓子');
    expect(names(win('13m456p789s11122z2m', '2m', { tsumo: true, tenhou: true, dealer: true }))).toContain('天和');
    expect(names(win('13m456p789s11122z2m', '2m', { tsumo: true, chiihou: true }))).toContain('地和');
  });

  it('ダブル役満を認めないルールでは1倍で止める', () => {
    const rules = { kiriageMangan: false, renpuFu: 2 as const, kazoeYakuman: true, doubleYakuman: false };
    expect(win('19m19p19s12345677z', '7z', { rules })?.score.limit).toBe('役満');
  });
});

describe('符と点数（tools の点数計算と同じ結果）', () => {
  it('平和ツモは20符・平和ロンは30符', () => {
    const t = win('234m456p789s23455s', '2s', { tsumo: true });
    expect(t?.fu).toBe(20);
    expect(t?.han).toBe(2);
    // 子の 20符2翻 ツモ = 400・700
    expect([t?.score.tsumoKo, t?.score.tsumoOya]).toEqual([400, 700]);
    const r = win('234m456p789s23455s', '2s', { riichi: true });
    expect(r?.fu).toBe(30);
    expect(r?.score.ron).toBe(2000);
  });

  it('符の内訳の見出しは tools と同じ（副底・門前でロン・面子・待ち）', () => {
    const r = win('123m456p789s99m777z', '7z');
    expect(r?.fuItems.map((i) => i.label)).toEqual(['副底', '門前でロン', '明刻 么九（ロンで完成した刻子）']);
    expect(r?.fu).toBe(40);
  });

  it('嵌張待ちの2符・役牌の雀頭の2符', () => {
    const r = win('123m456p789s234s55z', '2m', { riichi: true });
    expect(r?.fuItems.map((i) => i.label)).toEqual(['副底', '門前でロン', '雀頭が役牌', '嵌張待ち']);
    expect(r?.fu).toBe(40);
  });

  it('連風牌の雀頭はルールで2符／4符', () => {
    const base = { riichi: true, seatWind: EAST, dealer: true };
    const r2 = win('234m456p789s234s11z', '2s', base);
    expect(r2?.fuItems.find((i) => i.label === '雀頭が連風牌')?.fu).toBe(2);
    const rules = { kiriageMangan: false, renpuFu: 4 as const, kazoeYakuman: true, doubleYakuman: true };
    const r4 = win('234m456p789s234s11z', '2s', { ...base, rules });
    expect(r4?.fuItems.find((i) => i.label === '雀頭が連風牌')?.fu).toBe(4);
  });

  it('喰い平和形のロンは30符', () => {
    const r = win('456p678s23455s', '2s', { calls: [chi('234m')] });
    expect(r?.fu).toBe(30);
    expect(r?.score.ron).toBe(1000);
  });

  it('親の満貫ロン 12,000・本場と供託', () => {
    const r = win('123456789m11z222z', '2z', { dealer: true, seatWind: EAST, honba: 2, kyotaku: 1 });
    // 一気通貫2・混一色3・役牌南(場風東・自風東なので南は役でない)…で確認
    expect(r).not.toBeNull();
    expect(r?.score.limit).toBe('満貫');
    expect(r?.score.ron).toBe(12000);
    expect(r?.score.total).toBe(12000 + 600 + 1000);
  });

  it('ドラ・赤ドラ・裏ドラ（裏ドラは立直のときだけ）', () => {
    const r = win('234m456p789s55z777z', '7z', {
      doraIndicators: [k1('6z')],
      uraIndicators: [k1('1m')],
      akaCount: 1,
    });
    expect(r?.dora).toEqual([
      { name: 'ドラ', han: 3 },
      { name: '赤ドラ', han: 1 },
    ]);
    const rr = win('234m456p789s55z777z', '7z', { riichi: true, uraIndicators: [k1('1m')] });
    expect(rr?.dora).toEqual([{ name: '裏ドラ', han: 1 }]);
  });

  it('数え役満（13翻以上）', () => {
    const k = win('11223344556677p', '7p', { riichi: true, tsumo: true, doraIndicators: [k1('1p')] });
    expect(k?.han).toBeGreaterThanOrEqual(13);
    expect(k?.score.limit).toBe('数え役満');
  });
});

describe('高点法（分け方が複数あるときは点数の高いほう）', () => {
  it('222333444m：三暗刻（40符3翻）を一盃口＋平和（20符3翻）より採る', () => {
    const r = win('222333444m678p99s', '2m', { tsumo: true });
    expect(names(r)).toContain('三暗刻');
    expect(r?.fu).toBe(40);
  });

  it('ロンでは三暗刻にならないので、一盃口の分け方を採る', () => {
    const r = win('222333444m678p99s', '2m', { riichi: true });
    expect(names(r)).toContain('一盃口');
  });

  it('二盃口（3翻）を七対子（2翻）より採る', () => {
    expect(names(win('223344m556677p88s', '8s'))).toContain('二盃口');
  });
});
