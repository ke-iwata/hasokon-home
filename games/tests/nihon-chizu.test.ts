import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@/lib/daily';
import {
  capitalChoiceLabel,
  codesOf,
  dailyChallenge,
  DIFFERENT_CAPITAL_CODES,
  farRings,
  findPrefecture,
  isCleared,
  isCorrectPlacement,
  mainRings,
  makeCapitalQuiz,
  makeWhereQuiz,
  MAP_H,
  MAP_W,
  newPuzzle,
  parsePath,
  placePiece,
  pointInRings,
  prefBounds,
  prefCentroid,
  prefsNear,
  PREFECTURES,
  PROJECTION,
  REGIONS,
  resolveTap,
  snapRadiusPx,
  stageView,
  type Point,
} from '@/lib/nihon-chizu';

const DATA = fileURLToPath(new URL('../lib/nihon-chizu-data.ts', import.meta.url));

/** 緯度・経度を地図の座標へ（生成器と同じ式。南西諸島ははめ込み枠へ） */
function project(lon: number, lat: number, code: number): Point {
  const P = PROJECTION;
  if (code === 47 || (code === 46 && lat < P.nanseiLat)) {
    const I = P.inset;
    return [I.x + (lon - I.lon0) * P.cos * P.k * I.scale, I.y + (I.lat0 - lat) * P.k * I.scale];
  }
  return [(lon - P.lon0) * P.cos * P.k, (P.lat0 - lat) * P.k];
}

const allRings = (code: number) => [...mainRings(code), ...farRings(code)];

describe('地図データ', () => {
  it('生成した nihon-chizu-data.ts が 60KB 以下', () => {
    expect(statSync(DATA).size).toBeLessThanOrEqual(60 * 1024);
  });

  it('47都道府県がそろい、どの県も地図の中に形がある', () => {
    expect(PREFECTURES.map((p) => p.code)).toEqual(Array.from({ length: 47 }, (_, i) => i + 1));
    for (const p of PREFECTURES) {
      const b = prefBounds(p.code);
      expect(b.w, p.name).toBeGreaterThan(0);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(MAP_W);
      expect(b.y + b.h).toBeLessThanOrEqual(MAP_H);
    }
  });

  it('出典を生成器とデータの両方に書いている（版と取得日）', () => {
    const data = readFileSync(DATA, 'utf8');
    const gen = readFileSync(fileURLToPath(new URL('../scripts/gen-nihon-chizu.mjs', import.meta.url)), 'utf8');
    for (const text of [data, gen]) {
      expect(text).toContain('地球地図日本');
      expect(text).toContain('第2.2版');
      expect(text).toContain('2026-12-10');
    }
  });

  it('隣り合う県の境界がずれていない（共有する辺は両県で同じ点の並び・向きは逆）', () => {
    // 県ごとの向きつきの辺
    const edges = new Map<number, Set<string>>();
    const verts = new Map<number, Set<string>>();
    for (const p of PREFECTURES) {
      const e = new Set<string>();
      const v = new Set<string>();
      for (const ring of allRings(p.code)) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i].join(',');
          const b = ring[(i + 1) % ring.length].join(',');
          e.add(`${a}|${b}`);
          v.add(a);
        }
      }
      edges.set(p.code, e);
      verts.set(p.code, v);
    }
    let shared = 0;
    const pairs = new Set<string>();
    for (const a of PREFECTURES) {
      for (const b of PREFECTURES) {
        if (a.code >= b.code) continue;
        const vb = verts.get(b.code)!;
        const eb = edges.get(b.code)!;
        const ea = edges.get(a.code)!;
        for (const e of ea) {
          const [p, q] = e.split('|');
          if (!vb.has(p) || !vb.has(q)) continue;
          // 両端が隣の県の点でもある辺は、どこかの県（ふつうはその隣の県）に逆向きの辺として入っていなければならない
          // （県境の3県が集まるあたりでは、両端が別の県の点で、辺は3つ目の県と共有することがある）
          const rev = `${q}|${p}`;
          const owner = eb.has(rev) || PREFECTURES.some((o) => o.code !== a.code && edges.get(o.code)!.has(rev));
          expect(owner, `${a.name}→${b.name} ${e}`).toBe(true);
          shared++;
          pairs.add(`${a.code}-${b.code}`);
        }
      }
    }
    expect(shared).toBeGreaterThan(300);
    // 陸でつながる県どうしの組（北海道・沖縄以外の45県のつながり）が十分にある
    expect(pairs.size).toBeGreaterThan(80);
    // 例：埼玉と東京、京都と大阪、福岡と佐賀は境界を共有する
    for (const pair of ['11-13', '26-27', '40-41']) expect(pairs.has(pair), pair).toBe(true);
  });

  it('北海道と沖縄以外の本州・四国・九州の県は、どれかの県と境界を共有する', () => {
    const v = new Map(PREFECTURES.map((p) => [p.code, new Set(allRings(p.code).flat().map((x) => x.join(',')))]));
    for (const p of PREFECTURES) {
      if (p.code === 1 || p.code === 47) continue;
      const mine = v.get(p.code)!;
      const touches = PREFECTURES.some((q) => q.code !== p.code && [...v.get(q.code)!].some((x) => mine.has(x)));
      expect(touches, p.name).toBe(true);
    }
  });
});

describe('領土の描き方（国土地理院の地図に合わせる）', () => {
  const cases = [
    { name: '択捉島', code: 1, lon: 147.85, lat: 45.05 },
    { name: '国後島', code: 1, lon: 145.85, lat: 44.05 },
    { name: '色丹島', code: 1, lon: 146.75, lat: 43.8 },
    { name: '歯舞群島（志発島）', code: 1, lon: 146.2, lat: 43.48 },
    { name: '竹島', code: 32, lon: 131.868, lat: 37.242 },
    { name: '尖閣諸島（魚釣島）', code: 47, lon: 123.475, lat: 25.745 },
  ];
  for (const c of cases) {
    it(`${c.name}は${findPrefecture(c.code).name}の多角形に入っている`, () => {
      const p = project(c.lon, c.lat, c.code);
      const rings = allRings(c.code);
      // 簡略化で小島は数単位の大きさに丸めているので、点そのものか、そのすぐ隣（1.5単位以内）が入っていればよい
      const near = [p, ...[-1.5, 0, 1.5].flatMap((dx) => [-1.5, 0, 1.5].map((dy) => [p[0] + dx, p[1] + dy] as Point))];
      expect(near.some((q) => pointInRings(q, rings))).toBe(true);
      // ほかの県の形には入っていない
      for (const other of PREFECTURES) {
        if (other.code === c.code) continue;
        expect(pointInRings(p, allRings(other.code)), other.name).toBe(false);
      }
    });
  }
});

describe('都道府県の一覧', () => {
  it('47県がそれぞれちょうど1つの地方に属し、地方は7面', () => {
    expect(REGIONS).toHaveLength(7);
    const counts = REGIONS.map((r) => codesOf(r.id).length);
    expect(counts).toEqual([7, 7, 9, 7, 5, 4, 8]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(47);
    const seen = new Set<number>();
    for (const r of REGIONS) {
      for (const c of codesOf(r.id)) {
        expect(seen.has(c)).toBe(false);
        seen.add(c);
      }
    }
    expect(seen.size).toBe(47);
    expect(codesOf('all')).toHaveLength(47);
  });

  it('県名と県庁所在地が違う18都道県：18件・埼玉を含まない・東京の表記', () => {
    expect(DIFFERENT_CAPITAL_CODES).toHaveLength(18);
    expect(new Set(DIFFERENT_CAPITAL_CODES).size).toBe(18);
    expect(DIFFERENT_CAPITAL_CODES).not.toContain(11);
    expect(DIFFERENT_CAPITAL_CODES.map((c) => findPrefecture(c).capital)).toEqual([
      '札幌市',
      '盛岡市',
      '仙台市',
      '水戸市',
      '宇都宮市',
      '前橋市',
      '東京（新宿区）',
      '横浜市',
      '金沢市',
      '甲府市',
      '名古屋市',
      '津市',
      '大津市',
      '神戸市',
      '松江市',
      '高松市',
      '松山市',
      '那覇市',
    ]);
    expect(findPrefecture(13).capital).toBe('東京（新宿区）');
    expect(capitalChoiceLabel(13)).toBe('東京');
    expect(findPrefecture(11).capital).toBe('さいたま市');
  });

  it('18件以外の29県は、県名と県庁所在地の名前が同じ（埼玉はひらがな）', () => {
    for (const p of PREFECTURES) {
      if (DIFFERENT_CAPITAL_CODES.includes(p.code)) continue;
      const stem = p.name.replace(/[都道府県]$/, '');
      const cap = p.capital.replace(/市$/, '');
      if (p.code === 11) expect(cap).toBe('さいたま');
      else expect(cap, p.name).toBe(stem);
    }
  });

  it('ふりがなは「ひらがな」だけ', () => {
    for (const p of PREFECTURES) {
      expect(p.kana).toMatch(/^[ぁ-ゖー]+$/);
      expect(p.capitalKana).toMatch(/^[ぁ-ゖー（）]+$/);
    }
  });
});

describe('パスの読み取り', () => {
  it('M と相対の l から点に戻す', () => {
    expect(parsePath('M10 20l5 0 0-5-5 0zM0 0l1 1-1 1z')).toEqual([
      [
        [10, 20],
        [15, 20],
        [15, 15],
        [10, 15],
      ],
      [
        [0, 0],
        [1, 1],
        [0, 2],
      ],
    ]);
  });
});

describe('置いた場所の判定', () => {
  const pxPerUnit = 1;
  const code = 20; // 長野県

  it('多角形の内側なら正しい', () => {
    expect(isCorrectPlacement(code, prefCentroid(code), pxPerUnit)).toBe(true);
  });

  it('一定距離は max(24px, 外接矩形の短辺 × 0.6)', () => {
    const b = prefBounds(code);
    expect(snapRadiusPx(code, pxPerUnit)).toBeCloseTo(Math.max(24, Math.min(b.w, b.h) * 0.6));
    // 小さい県（東京）を小さく描くと 24px が下限になる
    expect(snapRadiusPx(13, 0.1)).toBe(24);
  });

  it('重心から一定距離ちょうどは正しい・それより外で多角形の外は間違い', () => {
    // 多角形の外に出るまで、重心から右へ一定距離ちょうどの点を探す（拡大率を上げると多角形が相対的に遠くなる）
    const c = prefCentroid(37); // 香川県（小さいので、拡大率が低いと 24px が効く）
    const ppu = 0.5;
    const r = snapRadiusPx(37, ppu) / ppu;
    const exact: Point = [c[0], c[1] - r];
    const outside: Point = [c[0], c[1] - r - 0.5];
    expect(pointInRings(exact, mainRings(37))).toBe(false);
    expect(isCorrectPlacement(37, exact, ppu)).toBe(true);
    expect(pointInRings(outside, mainRings(37))).toBe(false);
    expect(isCorrectPlacement(37, outside, ppu)).toBe(false);
  });

  it('となりの県の真ん中に置くと間違い', () => {
    expect(isCorrectPlacement(20, prefCentroid(21), 1)).toBe(false);
    expect(isCorrectPlacement(13, prefCentroid(11), 2)).toBe(false);
  });

  it('沖縄ははめ込み枠の中で判定する（本当の緯度経度の位置では間違い）', () => {
    expect(isCorrectPlacement(47, prefCentroid(47), 1)).toBe(true);
    expect(isCorrectPlacement(47, project(127.7, 26.3, 0), 1)).toBe(false);
  });
});

describe('タップと吹き出し（スマホの全国の面）', () => {
  const all = codesOf('all');

  it('広い県の真ん中を押せば、その県', () => {
    const ppu = 0.375; // 幅375pxに全国を描いたとき
    expect(resolveTap(prefCentroid(1), all, ppu)).toEqual({ kind: 'pref', code: 1 });
  });

  it('海を押すと何もしない', () => {
    expect(resolveTap([900, 900], all, 0.375)).toEqual({ kind: 'none' });
  });

  it('小さい県のまわりは吹き出し（最大3県・かかった面積の大きい順）', () => {
    const ppu = 0.375;
    const res = resolveTap(prefCentroid(13), all, ppu);
    expect(res.kind).toBe('bubble');
    if (res.kind !== 'bubble') return;
    expect(res.codes.length).toBeGreaterThanOrEqual(2);
    expect(res.codes.length).toBeLessThanOrEqual(3);
    expect(res.codes).toContain(13);
  });

  it('大きく描いた地方の面では、境目の近くでも吹き出しを出さない', () => {
    const ppu = 4;
    const res = resolveTap(prefCentroid(20), codesOf('chubu'), ppu);
    expect(res).toEqual({ kind: 'pref', code: 20 });
  });

  it('prefsNear は円にかかる県だけを返す', () => {
    const near = prefsNear(prefCentroid(27), 30, all);
    expect(near).toContain(27);
    expect(near).not.toContain(1);
  });
});

describe('パズルの進行', () => {
  it('正しく置くと棚から消え、全部置くとクリア。間違いは数えるだけで棚に残る', () => {
    let s = newPuzzle('shikoku', mulberry32(1));
    expect([...s.remaining].sort((a, b) => a - b)).toEqual([36, 37, 38, 39]);
    let r = placePiece(s, 36, false);
    expect(r.ok).toBe(false);
    expect(r.state.misses).toBe(1);
    expect(r.state.remaining).toContain(36);
    s = r.state;
    for (const c of [36, 37, 38, 39]) {
      r = placePiece(s, c, true);
      expect(r.ok).toBe(true);
      s = r.state;
    }
    expect(isCleared(s)).toBe(true);
    expect(s.placed).toEqual([36, 37, 38, 39]);
    expect(s.misses).toBe(1);
  });

  it('置いた県をもう一度置こうとしても何も起きない', () => {
    const s = placePiece(newPuzzle('shikoku', mulberry32(1)), 37, true).state;
    const r = placePiece(s, 37, true);
    expect(r.ok).toBe(false);
    expect(r.state).toBe(s);
  });

  it('面の表示範囲はその面の県をすべて含む', () => {
    for (const stage of [...REGIONS.map((r) => r.id), 'all' as const]) {
      const v = stageView(stage);
      for (const c of codesOf(stage)) {
        const b = prefBounds(c);
        expect(b.x).toBeGreaterThanOrEqual(v.x);
        expect(b.y).toBeGreaterThanOrEqual(v.y);
        expect(b.x + b.w).toBeLessThanOrEqual(v.x + v.w);
        expect(b.y + b.h).toBeLessThanOrEqual(v.y + v.h);
      }
    }
  });
});

describe('クイズ', () => {
  it('どこ？クイズは10問・47問で、同じ県が2度出ない', () => {
    for (const n of [10, 47] as const) {
      const q = makeWhereQuiz(n, mulberry32(7));
      expect(q).toHaveLength(n);
      expect(new Set(q).size).toBe(n);
    }
  });

  it('県庁所在地クイズ：47問と、違うものだけの18問。4択に正解がちょうど1つ', () => {
    const all = makeCapitalQuiz('all', mulberry32(3));
    expect(all).toHaveLength(47);
    const diff = makeCapitalQuiz('different', mulberry32(3));
    expect(diff.map((q) => q.code).sort((a, b) => a - b)).toEqual([...DIFFERENT_CAPITAL_CODES]);
    for (const q of [...all, ...diff]) {
      expect(q.choices).toHaveLength(4);
      expect(new Set(q.choices).size).toBe(4);
      expect(q.choices.filter((c) => c === q.code)).toHaveLength(1);
      // 「新宿区」は選択肢に出さない
      expect(q.choices.map(capitalChoiceLabel).join()).not.toContain('新宿区');
    }
  });

  it('今日の1問は日付で決まり、同じ日は同じ・日が変わると変わる', () => {
    const a = dailyChallenge('2027-01-07');
    expect(dailyChallenge('2027-01-07')).toEqual(a);
    expect(REGIONS.map((r) => r.id)).toContain(a.region);
    expect(a.where).toHaveLength(10);
    const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'].map(
      (d) => dailyChallenge(d).where.join(),
    );
    expect(new Set(days).size).toBeGreaterThan(1);
  });
});
