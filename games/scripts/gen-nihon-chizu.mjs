#!/usr/bin/env node
/**
 * 日本地図パズルの地図データを作って `lib/nihon-chizu-data.ts` に書き出す。
 *
 * 仕様: docs/features/game-nihon-chizu-puzzle.md の「地図データと権利」
 *
 * 元データ：国土地理院「地球地図日本」第2.2版ベクタ（2016年公開。行政界は第2.1版＝2015-01-01 現在）
 *   https://www.gsi.go.jp/kankyochiri/gm_jpn.html
 *   https://www1.gsi.go.jp/geowww/globalmap-gsi/download/data/gm-japan/gm-jpn-all_u_2_2.zip
 *   取得日 2026-12-10。国土地理院コンテンツ利用規約により、出典を明記して加工・利用する。
 *   **元データ（ZIP・Shape）はリポジトリに入れない。** 出力の TypeScript だけを commit する。
 *
 *   cd games && node scripts/gen-nihon-chizu.mjs <gm-jpn-all_u_2_2 を展開したディレクトリ>
 *
 * 1. polbnda_jpn（市区町村の多角形）を読み、都道府県ごとに「同じ県の中で向かい合う辺」を消して県の形にまとめる
 * 2. 平面に写す（正距円筒。経度は北緯36度の cos を掛ける）。南西諸島（北緯30度より南の鹿児島県と沖縄県）は
 *    縮めて左下のはめ込み枠へ移す
 * 3. **トポロジー保持の簡略化**：3本以上の辺が集まる点（県境の分かれ目・海岸と県境の出会う点）で輪を弧に切り、
 *    同じ弧は一度だけ Douglas-Peucker で簡略化して両側の県で使い回す（県境が隣とずれない）
 * 4. 小さい島は落とす。ただし北方領土・竹島・尖閣諸島は残す（tests/nihon-chizu.test.ts が確かめる）
 *
 * 乱数は使わないので、何度回しても同じものが出る。**データを手で直さない。**
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = process.argv[2];
if (!SRC) {
  console.error('usage: node scripts/gen-nihon-chizu.mjs <gm-jpn-all_u_2_2 directory>');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 県の一覧（県名・読み・県庁所在地・地方）。総務省・各都道府県の公表どおり
// ---------------------------------------------------------------------------

/** [コード, 県名, 読み, 県庁所在地, 県庁所在地の読み, 地方] */
const PREFS = [
  [1, '北海道', 'ほっかいどう', '札幌市', 'さっぽろし', 'hokkaido-tohoku'],
  [2, '青森県', 'あおもりけん', '青森市', 'あおもりし', 'hokkaido-tohoku'],
  [3, '岩手県', 'いわてけん', '盛岡市', 'もりおかし', 'hokkaido-tohoku'],
  [4, '宮城県', 'みやぎけん', '仙台市', 'せんだいし', 'hokkaido-tohoku'],
  [5, '秋田県', 'あきたけん', '秋田市', 'あきたし', 'hokkaido-tohoku'],
  [6, '山形県', 'やまがたけん', '山形市', 'やまがたし', 'hokkaido-tohoku'],
  [7, '福島県', 'ふくしまけん', '福島市', 'ふくしまし', 'hokkaido-tohoku'],
  [8, '茨城県', 'いばらきけん', '水戸市', 'みとし', 'kanto'],
  [9, '栃木県', 'とちぎけん', '宇都宮市', 'うつのみやし', 'kanto'],
  [10, '群馬県', 'ぐんまけん', '前橋市', 'まえばしし', 'kanto'],
  [11, '埼玉県', 'さいたまけん', 'さいたま市', 'さいたまし', 'kanto'],
  [12, '千葉県', 'ちばけん', '千葉市', 'ちばし', 'kanto'],
  [13, '東京都', 'とうきょうと', '東京（新宿区）', 'とうきょう（しんじゅくく）', 'kanto'],
  [14, '神奈川県', 'かながわけん', '横浜市', 'よこはまし', 'kanto'],
  [15, '新潟県', 'にいがたけん', '新潟市', 'にいがたし', 'chubu'],
  [16, '富山県', 'とやまけん', '富山市', 'とやまし', 'chubu'],
  [17, '石川県', 'いしかわけん', '金沢市', 'かなざわし', 'chubu'],
  [18, '福井県', 'ふくいけん', '福井市', 'ふくいし', 'chubu'],
  [19, '山梨県', 'やまなしけん', '甲府市', 'こうふし', 'chubu'],
  [20, '長野県', 'ながのけん', '長野市', 'ながのし', 'chubu'],
  [21, '岐阜県', 'ぎふけん', '岐阜市', 'ぎふし', 'chubu'],
  [22, '静岡県', 'しずおかけん', '静岡市', 'しずおかし', 'chubu'],
  [23, '愛知県', 'あいちけん', '名古屋市', 'なごやし', 'chubu'],
  [24, '三重県', 'みえけん', '津市', 'つし', 'kinki'],
  [25, '滋賀県', 'しがけん', '大津市', 'おおつし', 'kinki'],
  [26, '京都府', 'きょうとふ', '京都市', 'きょうとし', 'kinki'],
  [27, '大阪府', 'おおさかふ', '大阪市', 'おおさかし', 'kinki'],
  [28, '兵庫県', 'ひょうごけん', '神戸市', 'こうべし', 'kinki'],
  [29, '奈良県', 'ならけん', '奈良市', 'ならし', 'kinki'],
  [30, '和歌山県', 'わかやまけん', '和歌山市', 'わかやまし', 'kinki'],
  [31, '鳥取県', 'とっとりけん', '鳥取市', 'とっとりし', 'chugoku'],
  [32, '島根県', 'しまねけん', '松江市', 'まつえし', 'chugoku'],
  [33, '岡山県', 'おかやまけん', '岡山市', 'おかやまし', 'chugoku'],
  [34, '広島県', 'ひろしまけん', '広島市', 'ひろしまし', 'chugoku'],
  [35, '山口県', 'やまぐちけん', '山口市', 'やまぐちし', 'chugoku'],
  [36, '徳島県', 'とくしまけん', '徳島市', 'とくしまし', 'shikoku'],
  [37, '香川県', 'かがわけん', '高松市', 'たかまつし', 'shikoku'],
  [38, '愛媛県', 'えひめけん', '松山市', 'まつやまし', 'shikoku'],
  [39, '高知県', 'こうちけん', '高知市', 'こうちし', 'shikoku'],
  [40, '福岡県', 'ふくおかけん', '福岡市', 'ふくおかし', 'kyushu-okinawa'],
  [41, '佐賀県', 'さがけん', '佐賀市', 'さがし', 'kyushu-okinawa'],
  [42, '長崎県', 'ながさきけん', '長崎市', 'ながさきし', 'kyushu-okinawa'],
  [43, '熊本県', 'くまもとけん', '熊本市', 'くまもとし', 'kyushu-okinawa'],
  [44, '大分県', 'おおいたけん', '大分市', 'おおいたし', 'kyushu-okinawa'],
  [45, '宮崎県', 'みやざきけん', '宮崎市', 'みやざきし', 'kyushu-okinawa'],
  [46, '鹿児島県', 'かごしまけん', '鹿児島市', 'かごしまし', 'kyushu-okinawa'],
  [47, '沖縄県', 'おきなわけん', '那覇市', 'なはし', 'kyushu-okinawa'],
];

/**
 * 小さくても落とさない島（緯度・経度の代表点）。領土の描き方は国土地理院の地図に合わせる。
 * テスト（tests/nihon-chizu.test.ts）も同じ点で「その県の多角形に入っているか」を確かめる
 */
const KEEP = [
  { name: '択捉島', pref: 1, lon: 147.85, lat: 45.05 },
  { name: '国後島', pref: 1, lon: 145.85, lat: 44.05 },
  { name: '色丹島', pref: 1, lon: 146.75, lat: 43.8 },
  { name: '歯舞群島（志発島）', pref: 1, lon: 146.2, lat: 43.48 },
  { name: '竹島', pref: 32, lon: 131.868, lat: 37.242 },
  { name: '尖閣諸島（魚釣島）', pref: 47, lon: 123.475, lat: 25.745 },
];

// ---------------------------------------------------------------------------
// Shape・dBASE を読む（依存を増やさないため自前）
// ---------------------------------------------------------------------------

function readDbf(path) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(4);
  const headerLen = b.readUInt16LE(8);
  const recLen = b.readUInt16LE(10);
  const fields = [];
  for (let i = 32; b[i] !== 0x0d; i += 32) {
    const name = b.subarray(i, i + 11).toString('latin1').replace(/\0.*$/, '');
    fields.push({ name, len: b[i + 16] });
  }
  const rows = [];
  for (let r = 0; r < n; r++) {
    let off = headerLen + r * recLen + 1;
    const row = {};
    for (const f of fields) {
      row[f.name] = b.subarray(off, off + f.len).toString('utf8').trim();
      off += f.len;
    }
    rows.push(row);
  }
  return rows;
}

function readShp(path) {
  const b = readFileSync(path);
  const shapes = [];
  let off = 100;
  while (off < b.length) {
    const len = b.readInt32BE(off + 4) * 2;
    const c = off + 8;
    const type = b.readInt32LE(c);
    const rings = [];
    if (type === 5) {
      const numParts = b.readInt32LE(c + 36);
      const numPoints = b.readInt32LE(c + 40);
      const parts = [];
      for (let i = 0; i < numParts; i++) parts.push(b.readInt32LE(c + 44 + i * 4));
      parts.push(numPoints);
      const p0 = c + 44 + numParts * 4;
      for (let i = 0; i < numParts; i++) {
        const ring = [];
        for (let j = parts[i]; j < parts[i + 1]; j++) {
          ring.push([b.readDoubleLE(p0 + j * 16), b.readDoubleLE(p0 + j * 16 + 8)]);
        }
        rings.push(ring);
      }
    }
    shapes.push(rings);
    off = c + len;
  }
  return shapes;
}

const rows = readDbf(join(SRC, 'polbnda_jpn.dbf'));
const shapes = readShp(join(SRC, 'polbnda_jpn.shp'));
if (rows.length !== shapes.length) throw new Error('dbf と shp の件数が合わない');

// 県名（ローマ字）→ コード。adm_code が UNK の行（東京都の島しょ部の一部）は県名で引く
const namToCode = new Map();
for (const r of rows) {
  if (/^\d{5}$/.test(r.adm_code)) namToCode.set(r.nam, Number(r.adm_code.slice(0, 2)));
}

// ---------------------------------------------------------------------------
// 1. 県ごとにまとめる（同じ県の中で向かい合う辺を消す）
// ---------------------------------------------------------------------------

const key = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
const coordOf = new Map();

/** 県コード → 向きつきの辺の集合 */
const edgesByPref = new Map();
rows.forEach((r, i) => {
  const code = /^\d{5}$/.test(r.adm_code) ? Number(r.adm_code.slice(0, 2)) : namToCode.get(r.nam);
  if (!code) throw new Error(`県が分からない行: ${JSON.stringify(r)}`);
  let set = edgesByPref.get(code);
  if (!set) edgesByPref.set(code, (set = new Map()));
  for (const ring of shapes[i]) {
    for (let j = 0; j + 1 < ring.length; j++) {
      const a = key(ring[j]);
      const b = key(ring[j + 1]);
      if (a === b) continue;
      coordOf.set(a, ring[j]);
      coordOf.set(b, ring[j + 1]);
      const rev = `${b}|${a}`;
      if (set.has(rev)) {
        set.delete(rev);
      } else {
        set.set(`${a}|${b}`, [a, b]);
      }
    }
  }
});

/** 残った辺をつないで輪にする */
function stitch(edges) {
  const out = new Map();
  for (const [a, b] of edges.values()) {
    if (!out.has(a)) out.set(a, []);
    out.get(a).push(b);
  }
  const rings = [];
  for (const start of [...out.keys()].sort()) {
    while (out.get(start)?.length) {
      const ring = [start];
      let cur = start;
      for (;;) {
        const nexts = out.get(cur);
        if (!nexts || nexts.length === 0) throw new Error('輪が閉じない');
        const nxt = nexts.shift();
        if (nxt === start) break;
        ring.push(nxt);
        cur = nxt;
      }
      rings.push(ring);
    }
  }
  return rings;
}

const prefRings = new Map();
for (const [code, edges] of edgesByPref) prefRings.set(code, stitch(edges));

// ---------------------------------------------------------------------------
// 2. 平面に写す
// ---------------------------------------------------------------------------

const K = 60; // 緯度1度 = 60
const COS = Math.cos((36 * Math.PI) / 180);
const LON0 = 128.3;
const LAT0 = 45.6;
/** 本土の枠の下端（これより南の鹿児島県と沖縄県は、はめ込み枠へ移す） */
const NANSEI_LAT = 30.0;
/** はめ込み枠に写す範囲（緯度・経度）と縮め方 */
const INSET_SRC = { lon0: 122.8, lon1: 131.5, lat0: 30.05, lat1: 24.0 };
const INSET_SCALE = 0.7;
const MAIN_BOTTOM = (LAT0 - NANSEI_LAT) * K; // 本土の枠の下端の y
const INSET_X = 4;
const INSET_Y = Math.round(MAIN_BOTTOM + 12);

function project([lon, lat]) {
  return [(lon - LON0) * COS * K, (LAT0 - lat) * K];
}
function projectInset([lon, lat]) {
  return [
    INSET_X + (lon - INSET_SRC.lon0) * COS * K * INSET_SCALE,
    INSET_Y + (INSET_SRC.lat0 - lat) * K * INSET_SCALE,
  ];
}
const INSET = {
  x: INSET_X,
  y: INSET_Y,
  w: Math.round((INSET_SRC.lon1 - INSET_SRC.lon0) * COS * K * INSET_SCALE),
  h: Math.round((INSET_SRC.lat0 - INSET_SRC.lat1) * K * INSET_SCALE),
};

function ringCenter(ring) {
  let sx = 0;
  let sy = 0;
  for (const k of ring) {
    const p = coordOf.get(k);
    sx += p[0];
    sy += p[1];
  }
  return [sx / ring.length, sy / ring.length];
}

function inNansei(code, c) {
  return code === 47 || (code === 46 && c[1] < NANSEI_LAT);
}

/**
 * 「本土側」（判定と棚のピースに使う形）か「離島」（地図には描くが判定に使わない）か。
 * 仕様：伊豆・小笠原（東京）・奄美（鹿児島）などの離島はピースに含めて描くが、判定は本土側の形で行う
 */
function isFar(code, c) {
  const [lon, lat] = c;
  if (code === 13) return lat < 35.0; // 伊豆諸島・小笠原諸島
  if (code === 46) return lat < NANSEI_LAT; // 吐噶喇・奄美
  if (code === 32) return lat > 36.6; // 竹島
  if (code === 47) return !(lon > 126.6 && lon < 128.4 && lat > 25.9 && lat < 27.2); // 先島・大東・尖閣
  return false;
}

/** 地図の枠に入らない島（火山列島・沖ノ鳥島・南鳥島）は描かない */
function outOfMap(code, c) {
  const [lon, lat] = c;
  if (code === 13) return lon > 150 || lat < 26;
  return false;
}

// ---------------------------------------------------------------------------
// 3. トポロジー保持の簡略化
// ---------------------------------------------------------------------------

/** 県ごとの輪（キーの並び）。範囲外の島を除く */
const ringsOut = [];
for (const [code, rings] of [...prefRings].sort((a, b) => a[0] - b[0])) {
  for (const ring of rings) {
    const c = ringCenter(ring);
    if (outOfMap(code, c)) continue;
    ringsOut.push({ code, ring, far: isFar(code, c), inset: inNansei(code, c) });
  }
}

// 各点につながる（向きなしの）隣の点。3つ以上つながる点で弧を切る
const nbr = new Map();
for (const { ring } of ringsOut) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (!nbr.has(a)) nbr.set(a, new Set());
    if (!nbr.has(b)) nbr.set(b, new Set());
    nbr.get(a).add(b);
    nbr.get(b).add(a);
  }
}
const isJunction = (k) => nbr.get(k).size !== 2;

const TOL = 0.9; // 簡略化の許容（地図の単位。全国を約1000の幅で描く）

function perpDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function dp(pts, tol) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let best = -1;
    let bi = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpDist(pts[i], pts[s], pts[e]);
      if (d > best) {
        best = d;
        bi = i;
      }
    }
    if (bi >= 0 && best > tol) {
      keep[bi] = 1;
      stack.push([s, bi], [bi, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** 弧の簡略化の結果（キーの並び）。向きを逆にした弧も同じものを使う */
const arcCache = new Map();
function simplifyArc(keys, proj, tol) {
  const fwd = keys.join(';');
  if (arcCache.has(fwd)) return arcCache.get(fwd);
  const rev = [...keys].reverse().join(';');
  if (arcCache.has(rev)) return [...arcCache.get(rev)].reverse();
  const pts = keys.map((k) => [...proj(coordOf.get(k)), k]);
  const kept = dp(pts, tol).map((p) => p[2]);
  arcCache.set(fwd, kept);
  return kept;
}

function ringArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

function pointInRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * 行って戻るだけの「とげ」（p→q→p）を取る。簡略化で幅が0になった細長い土地
 * （福島県の飯豊山の細い県域など）が残ると、両隣の県の境界が同じ向きで重なってしまう
 */
function removeSpikes(pts) {
  let a = pts;
  let changed = true;
  while (changed && a.length >= 3) {
    changed = false;
    for (let i = 0; i < a.length; i++) {
      const prev = a[(i + a.length - 1) % a.length];
      const next = a[(i + 1) % a.length];
      if (prev[0] === next[0] && prev[1] === next[1]) {
        // i とその次（prev と同じ点）を取り除く
        const j = (i + 1) % a.length;
        a = a.filter((_, k) => k !== i && k !== j);
        changed = true;
        break;
      }
    }
  }
  return a;
}

const MIN_AREA = 6; // これより小さい島・湖は落とす（地図の単位の2乗）

const out = new Map(); // code → { main: [], far: [] }（整数の点の並び）
for (const { code, ring, far, inset } of ringsOut) {
  const proj = inset ? projectInset : project;
  const raw = ring.map((k) => proj(coordOf.get(k)));
  const area = ringArea(raw);
  // 代表点が輪の中、または輪の外接矩形（0.05度ぶん広げる）に入れば、その島を残す
  const keep = KEEP.some((k) => {
    if (k.pref !== code) return false;
    if (pointInRing(proj([k.lon, k.lat]), raw)) return true;
    const ll = ring.map((x) => coordOf.get(x));
    const lons = ll.map((q) => q[0]);
    const lats = ll.map((q) => q[1]);
    const m = 0.05;
    return (
      k.lon >= Math.min(...lons) - m &&
      k.lon <= Math.max(...lons) + m &&
      k.lat >= Math.min(...lats) - m &&
      k.lat <= Math.max(...lats) + m
    );
  });
  const shared = ring.some((k) => isJunction(k));
  if (!keep && !shared && Math.abs(area) < MIN_AREA) continue;

  let keys;
  const start = ring.findIndex((k) => isJunction(k));
  if (start < 0) {
    // 隣と接しない島：最初の点と最も遠い点で2つの弧に割る
    let far2 = 0;
    let fi = 0;
    for (let i = 1; i < raw.length; i++) {
      const d = (raw[i][0] - raw[0][0]) ** 2 + (raw[i][1] - raw[0][1]) ** 2;
      if (d > far2) {
        far2 = d;
        fi = i;
      }
    }
    const tol = keep ? Math.min(TOL, Math.sqrt(far2) / 6) : TOL;
    const a = simplifyArc(ring.slice(0, fi + 1), proj, tol);
    const b = simplifyArc([...ring.slice(fi), ring[0]], proj, tol);
    keys = [...a.slice(0, -1), ...b.slice(0, -1)];
  } else {
    const rot = [...ring.slice(start), ...ring.slice(0, start), ring[start]];
    keys = [];
    let s = 0;
    for (let i = 1; i < rot.length; i++) {
      if (isJunction(rot[i])) {
        const arc = simplifyArc(rot.slice(s, i + 1), proj, TOL);
        keys.push(...arc.slice(0, -1));
        s = i;
      }
    }
  }
  let pts = keys.map((k) => proj(coordOf.get(k)).map((v) => Math.round(v)));
  pts = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length];
    return p[0] !== q[0] || p[1] !== q[1];
  });
  pts = removeSpikes(pts);
  if (pts.length < 3) {
    if (!keep) continue;
    // 領土として残す小島は、点に潰れても見える大きさの菱形にする
    const c = proj(ringCenter(ring)).map((v) => Math.round(v));
    pts = [
      [c[0], c[1] - 1],
      [c[0] + 1, c[1]],
      [c[0], c[1] + 1],
      [c[0] - 1, c[1]],
    ];
  }
  if (Math.abs(ringArea(pts)) < 0.5 && !keep) continue;
  if (!out.has(code)) out.set(code, { main: [], far: [] });
  out.get(code)[far ? 'far' : 'main'].push(pts);
}

// ---------------------------------------------------------------------------
// 4. 書き出す
// ---------------------------------------------------------------------------

/** 整数の点の並びを短いパスに（最初だけ絶対、あとは相対） */
function toPath(rings) {
  return rings
    .map((pts) => {
      let s = `M${pts[0][0]} ${pts[0][1]}l`;
      const parts = [];
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0];
        const dy = pts[i][1] - pts[i - 1][1];
        parts.push(`${dx}${dy < 0 ? '' : ' '}${dy}`);
      }
      // 区切りは「次が負なら省ける」
      s += parts.reduce((acc, p) => (acc === '' ? p : acc + (p.startsWith('-') ? '' : ' ') + p), '');
      return `${s}z`;
    })
    .join('');
}

let maxX = 0;
let maxY = 0;
for (const { main, far } of out.values()) {
  for (const r of [...main, ...far]) {
    for (const [x, y] of r) {
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
}
maxY = Math.max(maxY, INSET.y + INSET.h);

const lines = [];
lines.push(`/**
 * 日本地図パズルの地図と都道府県のデータ。**scripts/gen-nihon-chizu.mjs が生成する。手で直さない。**
 *
 * 仕様: docs/features/game-nihon-chizu-puzzle.md
 *
 * 出典：国土地理院 地球地図日本（第2.2版ベクタ・行政界は2015-01-01現在。2026-12-10 取得）を加工して作成。
 * 正距円筒（経度に cos36° を掛ける）で写し、県境を共有したまま簡略化している。
 * 南西諸島（北緯30度より南の鹿児島県と沖縄県）は ${INSET_SCALE} 倍に縮めて左下のはめ込み枠（INSET）に描く。
 *
 * - \`main\`：本土側の形。**棚のピースと判定に使う**
 * - \`far\`：離島（伊豆・小笠原・奄美・先島・大東・竹島など）。地図には描くが判定には使わない
 * - 火山列島（硫黄島など）・沖ノ鳥島・南鳥島は地図の枠に入らないので描いていない
 */

export type RegionId =
  | 'hokkaido-tohoku'
  | 'kanto'
  | 'chubu'
  | 'kinki'
  | 'chugoku'
  | 'shikoku'
  | 'kyushu-okinawa';

export interface Prefecture {
  /** 都道府県コード（JIS X 0401） */
  code: number;
  name: string;
  /** 県名の読み（ふりがな） */
  kana: string;
  /** 県庁所在地（地方自治法4条の事務所の位置）。東京都は「東京（新宿区）」 */
  capital: string;
  capitalKana: string;
  region: RegionId;
  /** 本土側の形（SVG のパス。絶対座標の M と相対の l だけを使う） */
  main: string;
  /** 離島の形（無ければ空文字） */
  far: string;
}

/** 地図全体の大きさ（SVG の viewBox は 0 0 MAP_W MAP_H） */
export const MAP_W = ${maxX + 4};
export const MAP_H = ${maxY + 4};

/** 南西諸島のはめ込み枠（地図の左下） */
export const INSET = ${JSON.stringify(INSET)} as const;

/** 地図の座標に写すための定数（テストで緯度・経度の点を写すのに使う） */
export const PROJECTION = ${JSON.stringify({
    k: K,
    cos: COS,
    lon0: LON0,
    lat0: LAT0,
    nanseiLat: NANSEI_LAT,
    inset: { ...INSET_SRC, scale: INSET_SCALE, x: INSET_X, y: INSET_Y },
  })} as const;

export const PREFECTURES: readonly Prefecture[] = [`);
for (const [code, name, kana, capital, capitalKana, region] of PREFS) {
  const o = out.get(code);
  if (!o || o.main.length === 0) throw new Error(`${name} の形が無い`);
  lines.push(
    `  { code: ${code}, name: '${name}', kana: '${kana}', capital: '${capital}', capitalKana: '${capitalKana}', region: '${region}',`,
    `    main: '${toPath(o.main)}',`,
    `    far: '${toPath(o.far)}' },`,
  );
}
lines.push('];', '');

const target = fileURLToPath(new URL('../lib/nihon-chizu-data.ts', import.meta.url));
const text = lines.join('\n');
writeFileSync(target, text);
console.log(`wrote ${target}: ${text.length} bytes, ${maxX + 4}x${maxY + 4}`);
