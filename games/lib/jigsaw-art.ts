/**
 * ジグソーパズルの自前の絵（SVG を生成する）。
 *
 * 仕様: docs/features/game-jigsaw.md の「遊び方」の「絵」と「自前の絵の解きやすさ」
 *
 * - **写真や他人の絵は使わない。** 図形の組み合わせだけで描く（権利の問題を起こさない）
 * - 絵は 1000×1000 の正方形で描き、`preserveAspectRatio="xMidYMid slice"` で
 *   盤の縦横比（3:4・2:3 とその縦横入れ替え）に**中央で切り抜いて**使う。
 *   大事なものは中央の 667×667 に置く（横長でも縦長でも切れない範囲）
 * - 散らす飾り（花・星・泡など）の位置は絵ごとの種から決まる（`Math.random()` を使わない）。
 *   同じ絵はどの端末でも同じ見た目になる（今日の1枚を全員が同じ絵で解くため）
 * - **どのマスにも輪郭線か模様が1本以上入る**よう、全面に細かな地模様（`texture`）を敷く。
 *   地模様の繰り返し数は `maxPieces` の並びの短い辺の2倍以上（`tests/jigsaw.test.ts` が見張る）
 *
 * **絵の一覧を増減・並べ替えたら `lib/jigsaw.ts` の `JIGSAW_DAILY_VERSION` を上げる**
 * （今日の1枚が同じ日に端末ごとに変わらないように）。
 */

import { mulberry32 } from './daily';

export type ArtCategory = 'season' | 'animal' | 'vehicle' | 'pattern';

export const ART_CATEGORIES: { id: ArtCategory; label: string }[] = [
  { id: 'season', label: '季節' },
  { id: 'animal', label: 'どうぶつ' },
  { id: 'vehicle', label: '乗りもの' },
  { id: 'pattern', label: '模様' },
];

/** 全面に敷く地模様。`repeats` は 1000px の辺に何回くり返すか */
export interface ArtTexture {
  kind: 'dots' | 'lines' | 'grid' | 'waves';
  repeats: number;
  color: string;
  opacity: number;
}

export interface JigsawArt {
  id: string;
  name: string;
  category: ArtCategory;
  /**
   * 選べるピース数の上限。色の数が少なく模様の少ない絵を細かく切ると
   * 見分けがつかない「楽しくない難しさ」になるので、絵ごとに上限を持つ
   */
  maxPieces: 48 | 96 | 150;
  texture: ArtTexture;
  /** 1000×1000 の中身（`<svg>` の内側）。地模様は `artSvg` が重ねる */
  body: (rnd: () => number) => string;
}

// ---- 描画の小道具 ----

const f = (n: number) => Math.round(n * 10) / 10;

function circle(cx: number, cy: number, r: number, fill: string, extra = ''): string {
  return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`;
}

function rect(x: number, y: number, w: number, h: number, fill: string, extra = ''): string {
  return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`;
}

function path(d: string, fill: string, extra = ''): string {
  return `<path d="${d}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`;
}

function ellipse(cx: number, cy: number, rx: number, ry: number, fill: string, extra = ''): string {
  return `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`;
}

function line(x1: number, y1: number, x2: number, y2: number, stroke: string, width: number): string {
  return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}" stroke-width="${f(width)}" stroke-linecap="round"/>`;
}

/** 縦のグラデーションの地。`id` は絵の中で一意にする */
function sky(id: string, top: string, bottom: string, y = 0, h = 1000): string {
  return (
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>` +
    `<rect x="0" y="${y}" width="1000" height="${h}" fill="url(#${id})"/>`
  );
}

function times(n: number, fn: (i: number) => string): string {
  let s = '';
  for (let i = 0; i < n; i++) s += fn(i);
  return s;
}

/** 正多角形・星の頂点 */
function star(cx: number, cy: number, outer: number, inner: number, points: number, rot = -Math.PI / 2): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    pts.push(`${f(cx + r * Math.cos(a))},${f(cy + r * Math.sin(a))}`);
  }
  return `M${pts.join('L')}Z`;
}

/** 5枚の花びらの花 */
function flower(cx: number, cy: number, r: number, petal: string, center: string): string {
  let s = '';
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
    s += ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.5, r * 0.5, petal);
  }
  return s + circle(cx, cy, r * 0.3, center);
}

/** なだらかな丘（左端から右端まで） */
function hill(y: number, amp: number, phase: number, fill: string): string {
  let d = `M0,1000L0,${f(y)}`;
  for (let x = 0; x <= 1000; x += 50) {
    d += `L${x},${f(y + Math.sin(x / 160 + phase) * amp)}`;
  }
  return path(`${d}L1000,1000Z`, fill);
}

/** 波線（横いっぱい） */
function wave(y: number, amp: number, len: number, stroke: string, width: number, phase = 0): string {
  let d = `M-20,${f(y)}`;
  for (let x = -20; x <= 1020; x += len / 2) {
    const k = Math.round((x + 20) / (len / 2));
    d += `Q${f(x + len / 4)},${f(y + (k % 2 === 0 ? -amp : amp) + phase)} ${f(x + len / 2)},${f(y)}`;
  }
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;
}

function scatter(rnd: () => number, n: number, fn: (x: number, y: number, k: number, i: number) => string, box = [0, 0, 1000, 1000]): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = box[0] + rnd() * (box[2] - box[0]);
    const y = box[1] + rnd() * (box[3] - box[1]);
    s += fn(x, y, rnd(), i);
  }
  return s;
}

// ---- 絵の一覧 ----
// **増減・並べ替えたら `JIGSAW_DAILY_VERSION`（lib/jigsaw.ts）を上げる**

export const ARTS: readonly JigsawArt[] = [
  // ===== 季節 =====
  {
    id: 'haru-hanabatake',
    name: '春の花畑',
    category: 'season',
    maxPieces: 150,
    texture: { kind: 'dots', repeats: 40, color: '#ffffff', opacity: 0.25 },
    body: (rnd) =>
      sky('s', '#a7d8f5', '#e8f6ff', 0, 520) +
      circle(800, 170, 70, '#fff3b0') +
      scatter(rnd, 5, (x, y) => ellipse(x, y, 70, 22, '#ffffff', 'opacity="0.9"'), [60, 60, 940, 300]) +
      hill(470, 30, 0, '#9bd27a') +
      hill(600, 40, 2, '#6fbf5a') +
      hill(760, 30, 4, '#4fa448') +
      scatter(rnd, 140, (x, y, k) => {
        const colors = ['#ff7aa2', '#ffd23f', '#ffffff', '#c084fc', '#ff8c42'];
        return flower(x, y, 10 + (y - 480) / 30, colors[Math.floor(k * colors.length)], '#ffef8a');
      }, [0, 500, 1000, 1000]),
  },
  {
    id: 'natsu-umi',
    name: '夏の海',
    category: 'season',
    maxPieces: 96,
    texture: { kind: 'waves', repeats: 30, color: '#ffffff', opacity: 0.25 },
    body: (rnd) =>
      sky('s', '#3fa9f5', '#bfe8ff', 0, 560) +
      circle(220, 180, 80, '#ffe066') +
      times(12, (i) => line(220, 180, 220 + Math.cos(i / 1.91) * 125, 180 + Math.sin(i / 1.91) * 125, '#ffe066', 8)) +
      ellipse(700, 160, 110, 34, '#ffffff') +
      ellipse(780, 140, 70, 30, '#ffffff') +
      rect(0, 540, 1000, 260, '#1e88c8') +
      times(9, (i) => wave(570 + i * 26, 6, 80, i % 2 ? '#7cc6ee' : '#ffffff', 4)) +
      path('M0,800Q250,760 500,790T1000,780L1000,1000L0,1000Z', '#f4d8a0') +
      scatter(rnd, 40, (x, y) => circle(x, y, 4, '#d9b679'), [0, 830, 1000, 1000]) +
      path('M640,520L700,380L700,520Z', '#ffffff') +
      rect(600, 520, 130, 22, '#e2504c') +
      path('M330,900Q360,850 400,900Z', '#f28b82') +
      path('M330,900L330,960M300,960L360,960', 'none', 'stroke="#7a5c3a" stroke-width="6"'),
  },
  {
    id: 'aki-momiji',
    name: '秋のもみじ',
    category: 'season',
    maxPieces: 150,
    texture: { kind: 'lines', repeats: 40, color: '#7a2e0a', opacity: 0.12 },
    body: (rnd) =>
      sky('s', '#ffd59e', '#ff9f5a') +
      scatter(rnd, 120, (x, y, k) => {
        const colors = ['#e2481f', '#f08a24', '#c62d1f', '#f6b93b', '#a8321b'];
        const r = 26 + k * 34;
        return path(star(x, y, r, r * 0.45, 5, -Math.PI / 2 + k), colors[Math.floor(k * 5)]) +
          line(x, y, x, y + r * 0.9, '#7a3b16', 3);
      }),
  },
  {
    id: 'fuyu-yukigeshiki',
    name: '冬の雪景色',
    category: 'season',
    maxPieces: 96,
    texture: { kind: 'dots', repeats: 36, color: '#ffffff', opacity: 0.45 },
    body: (rnd) =>
      sky('s', '#2b3f6b', '#7b93c2', 0, 700) +
      circle(780, 180, 60, '#f5f1d6') +
      hill(620, 30, 1, '#dfe8f5') +
      hill(760, 25, 3, '#f5f8fc') +
      times(6, (i) => {
        const x = 90 + i * 170;
        const y = 600 + (i % 2) * 40;
        return path(`M${x},${y - 170}L${x - 60},${y}L${x + 60},${y}Z`, '#2f6b4c') +
          path(`M${x},${y - 170}L${x - 30},${y - 90}L${x + 30},${y - 90}Z`, '#ffffff', 'opacity="0.85"') +
          rect(x - 10, y, 20, 30, '#6b4a2b');
      }) +
      circle(500, 830, 90, '#ffffff') +
      circle(500, 700, 60, '#ffffff') +
      circle(480, 690, 7, '#222222') +
      circle(520, 690, 7, '#222222') +
      path('M500,705L540,715L500,722Z', '#f08a24') +
      rect(440, 750, 120, 14, '#d64545') +
      scatter(rnd, 160, (x, y, k) => circle(x, y, 2 + k * 5, '#ffffff', 'opacity="0.9"')),
  },
  {
    id: 'oshogatsu-tako',
    name: 'お正月のたこあげ',
    category: 'season',
    maxPieces: 96,
    texture: { kind: 'grid', repeats: 30, color: '#ffffff', opacity: 0.18 },
    body: (rnd) =>
      sky('s', '#5ab0e8', '#d6efff', 0, 760) +
      circle(500, 820, 280, '#ffffff', 'opacity="0.0"') +
      hill(760, 20, 0, '#c9b17c') +
      rect(0, 800, 1000, 200, '#b89a5e') +
      times(3, (i) => {
        const x = 260 + i * 240;
        const y = 220 + (i % 2) * 120;
        const c = ['#e2504c', '#f2c14e', '#3d7dd8'][i];
        return path(`M${x},${y - 110}L${x + 85},${y}L${x},${y + 120}L${x - 85},${y}Z`, c) +
          path(`M${x},${y - 110}L${x},${y + 120}M${x - 85},${y}L${x + 85},${y}`, 'none', 'stroke="#ffffff" stroke-width="5"') +
          circle(x, y, 26, '#ffffff', 'opacity="0.9"') +
          `<path d="M${x},${y + 120}Q${x + 40},${y + 300} ${x - 20},${y + 520}" fill="none" stroke="#6b4a2b" stroke-width="3"/>` +
          times(3, (j) => path(`M${x - 6 + j * 3},${y + 140 + j * 50}l-22,14l22,8z`, c));
      }) +
      scatter(rnd, 6, (x, y) => ellipse(x, y, 60, 18, '#ffffff', 'opacity="0.8"'), [0, 40, 1000, 160]),
  },
  {
    id: 'yozora-hanabi',
    name: '夜空の花火',
    category: 'season',
    maxPieces: 150,
    texture: { kind: 'dots', repeats: 44, color: '#ffffff', opacity: 0.18 },
    body: (rnd) =>
      sky('s', '#0b1033', '#2a2160') +
      times(7, (i) => {
        const cx = 140 + ((i * 263) % 760);
        const cy = 150 + ((i * 181) % 480);
        const colors = ['#ff6b6b', '#ffd93d', '#6bcBff', '#c77dff', '#7dff9b', '#ff9f43', '#ffffff'];
        const c = colors[i];
        const r = 90 + (i % 3) * 40;
        return times(24, (j) => {
          const a = (j / 24) * Math.PI * 2;
          return line(cx + Math.cos(a) * r * 0.25, cy + Math.sin(a) * r * 0.25, cx + Math.cos(a) * r, cy + Math.sin(a) * r, c, 4) +
            circle(cx + Math.cos(a) * r * 1.08, cy + Math.sin(a) * r * 1.08, 5, c);
        });
      }) +
      path('M0,880L80,860L120,800L200,820L260,760L340,800L420,740L500,790L580,750L660,800L740,770L820,820L900,790L1000,830L1000,1000L0,1000Z', '#120f22') +
      scatter(rnd, 60, (x, y, k) => rect(x, y, 6, 8, k > 0.5 ? '#ffd166' : '#ffe9a8'), [0, 860, 1000, 990]),
  },

  // ===== どうぶつ =====
  {
    id: 'neko',
    name: 'ねこと毛糸',
    category: 'animal',
    maxPieces: 96,
    texture: { kind: 'grid', repeats: 30, color: '#b08968', opacity: 0.18 },
    body: () =>
      rect(0, 0, 1000, 1000, '#fde2c8') +
      times(10, (i) => rect(i * 100, 0, 50, 1000, '#fbd2ad', 'opacity="0.6"')) +
      rect(0, 760, 1000, 240, '#c08552') +
      times(10, (i) => line(i * 100 + 50, 760, i * 100 + 50, 1000, '#a06a3c', 4)) +
      ellipse(480, 640, 190, 150, '#f29e4c') +
      circle(480, 430, 140, '#f29e4c') +
      path('M360,360L370,230L460,320Z', '#f29e4c') +
      path('M600,360L590,230L500,320Z', '#f29e4c') +
      path('M380,340L385,265L440,320Z', '#f8c6a0') +
      path('M580,340L575,265L520,320Z', '#f8c6a0') +
      times(3, (i) => path(`M${400 + i * 40},${330}l20,-2l-10,40z`, '#d9772b')) +
      ellipse(430, 430, 18, 26, '#2d2d2d') +
      ellipse(530, 430, 18, 26, '#2d2d2d') +
      circle(436, 420, 6, '#ffffff') +
      circle(536, 420, 6, '#ffffff') +
      path('M470,475L490,475L480,490Z', '#e86a7a') +
      `<path d="M480,490Q460,515 440,500M480,490Q500,515 520,500" fill="none" stroke="#2d2d2d" stroke-width="4"/>` +
      times(3, (i) => line(400, 470 + i * 14, 320, 455 + i * 22, '#2d2d2d', 3) + line(560, 470 + i * 14, 640, 455 + i * 22, '#2d2d2d', 3)) +
      times(4, (i) => path(`M${360 + i * 50},${560}l20,60l-40,0z`, '#d9772b', 'opacity="0.6"')) +
      `<path d="M660,700Q800,640 760,520" fill="none" stroke="#f29e4c" stroke-width="40" stroke-linecap="round"/>` +
      circle(780, 820, 80, '#5b8def') +
      times(6, (i) => `<path d="M${710 + i * 6},${780 + i * 12}Q780,${740 + i * 20} ${850 - i * 4},${790 + i * 10}" fill="none" stroke="#3a6bd1" stroke-width="5"/>`) +
      `<path d="M700,840Q600,900 520,860" fill="none" stroke="#5b8def" stroke-width="6"/>`,
  },
  {
    id: 'inu',
    name: 'いぬとボール',
    category: 'animal',
    maxPieces: 96,
    texture: { kind: 'dots', repeats: 30, color: '#ffffff', opacity: 0.3 },
    body: () =>
      sky('s', '#9fd7ff', '#e9f7ff', 0, 640) +
      hill(620, 18, 2, '#86c76a') +
      rect(0, 700, 1000, 300, '#6fb257') +
      times(20, (i) => line(i * 52 + 10, 760 + (i % 3) * 60, i * 52 + 22, 730 + (i % 3) * 60, '#4c8f3c', 5)) +
      ellipse(470, 640, 200, 120, '#d9a066') +
      circle(470, 430, 140, '#d9a066') +
      ellipse(345, 450, 50, 110, '#8a5a2b', 'transform="rotate(15 345 450)"') +
      ellipse(595, 450, 50, 110, '#8a5a2b', 'transform="rotate(-15 595 450)"') +
      ellipse(470, 500, 75, 55, '#f3d3ae') +
      circle(420, 410, 16, '#2d2d2d') +
      circle(520, 410, 16, '#2d2d2d') +
      circle(425, 404, 5, '#ffffff') +
      circle(525, 404, 5, '#ffffff') +
      ellipse(470, 470, 28, 20, '#2d2d2d') +
      path('M450,520Q470,560 490,520Z', '#e86a7a') +
      rect(370, 720, 50, 70, '#d9a066', 'rx="20"') +
      rect(520, 720, 50, 70, '#d9a066', 'rx="20"') +
      rect(385, 560, 170, 26, '#d64545', 'rx="12"') +
      circle(470, 600, 16, '#f2c14e') +
      circle(790, 800, 70, '#f2c14e') +
      `<path d="M725,780Q790,820 855,780M730,830Q790,790 850,830" fill="none" stroke="#ffffff" stroke-width="8"/>`,
  },
  {
    id: 'penguin',
    name: 'ペンギンの行進',
    category: 'animal',
    maxPieces: 96,
    texture: { kind: 'dots', repeats: 30, color: '#ffffff', opacity: 0.35 },
    body: (rnd) =>
      sky('s', '#9ad0f0', '#e9f6ff', 0, 640) +
      path('M0,560L160,380L280,520L420,330L560,540L700,400L860,560L1000,460L1000,640L0,640Z', '#ffffff') +
      path('M160,380L200,430L130,420Z M420,330L470,390L380,380Z M700,400L740,450L670,445Z', '#cfe6f5') +
      rect(0, 640, 1000, 360, '#eef6fb') +
      times(5, (i) => {
        const x = 150 + i * 175;
        const y = 740 + (i % 2) * 40;
        const s = 0.8 + (i % 3) * 0.12;
        return ellipse(x, y, 70 * s, 110 * s, '#1f2937') +
          ellipse(x, y + 15 * s, 48 * s, 85 * s, '#ffffff') +
          circle(x - 18 * s, y - 60 * s, 8 * s, '#1f2937') +
          circle(x + 18 * s, y - 60 * s, 8 * s, '#1f2937') +
          path(`M${x - 14 * s},${y - 40 * s}L${x + 14 * s},${y - 40 * s}L${x},${y - 22 * s}Z`, '#f2a03d') +
          ellipse(x - 25 * s, y + 110 * s, 22 * s, 9 * s, '#f2a03d') +
          ellipse(x + 25 * s, y + 110 * s, 22 * s, 9 * s, '#f2a03d') +
          ellipse(x - 70 * s, y + 10 * s, 14 * s, 50 * s, '#1f2937', `transform="rotate(20 ${x - 70 * s} ${y})"`) +
          ellipse(x + 70 * s, y + 10 * s, 14 * s, 50 * s, '#1f2937', `transform="rotate(-20 ${x + 70 * s} ${y})"`);
      }) +
      scatter(rnd, 80, (x, y, k) => circle(x, y, 2 + k * 4, '#ffffff'), [0, 0, 1000, 620]),
  },
  {
    id: 'usagi',
    name: 'うさぎと月',
    category: 'animal',
    maxPieces: 48,
    texture: { kind: 'dots', repeats: 24, color: '#ffffff', opacity: 0.3 },
    body: (rnd) =>
      sky('s', '#1d2b5a', '#4a5fa0', 0, 760) +
      circle(500, 340, 220, '#fff4c2') +
      circle(430, 290, 30, '#f1e2a0') +
      circle(560, 400, 40, '#f1e2a0') +
      hill(740, 25, 1, '#3c6e47') +
      rect(0, 780, 1000, 220, '#2e5a39') +
      ellipse(500, 700, 110, 90, '#ffffff') +
      circle(500, 590, 70, '#ffffff') +
      ellipse(470, 470, 22, 80, '#ffffff') +
      ellipse(530, 470, 22, 80, '#ffffff') +
      ellipse(470, 475, 10, 60, '#f7b7c5') +
      ellipse(530, 475, 10, 60, '#f7b7c5') +
      circle(478, 585, 8, '#d23b5f') +
      circle(522, 585, 8, '#d23b5f') +
      circle(500, 610, 6, '#f08aa5') +
      circle(608, 720, 22, '#ffffff') +
      scatter(rnd, 40, (x, y, k) => path(star(x, y, 6 + k * 6, 3, 5), '#fff8d0'), [0, 0, 1000, 220]),
  },
  {
    id: 'sakana',
    name: '海のさかな',
    category: 'animal',
    maxPieces: 150,
    texture: { kind: 'waves', repeats: 40, color: '#ffffff', opacity: 0.18 },
    body: (rnd) =>
      sky('s', '#2fb4e0', '#0a4f8a') +
      times(6, (i) => `<path d="M${120 + i * 160},1000Q${90 + i * 160},880 ${130 + i * 160},780Q${170 + i * 160},680 ${130 + i * 160},600" fill="none" stroke="#2e9e5b" stroke-width="18" stroke-linecap="round"/>`) +
      path('M0,920Q200,880 400,920T800,910T1000,920L1000,1000L0,1000Z', '#e8cf95') +
      scatter(rnd, 26, (x, y, k, i) => {
        const colors = ['#ff8c42', '#ffd23f', '#ff5d8f', '#9b5de5', '#00f5d4', '#f15bb5'];
        const c = colors[i % colors.length];
        const s = 24 + k * 30;
        const dir = k > 0.5 ? 1 : -1;
        return ellipse(x, y, s, s * 0.55, c) +
          path(`M${x - dir * s * 0.9},${y}L${x - dir * s * 1.5},${y - s * 0.5}L${x - dir * s * 1.5},${y + s * 0.5}Z`, c) +
          circle(x + dir * s * 0.5, y - s * 0.1, s * 0.12, '#ffffff') +
          circle(x + dir * s * 0.52, y - s * 0.1, s * 0.06, '#1b1b1b') +
          line(x, y - s * 0.5, x, y + s * 0.5, '#ffffff', 3);
      }, [80, 80, 920, 820]) +
      scatter(rnd, 50, (x, y, k) => circle(x, y, 3 + k * 9, 'none', 'stroke="#d6f3ff" stroke-width="2"')),
  },
  {
    id: 'kotori',
    name: '木の枝のことり',
    category: 'animal',
    maxPieces: 96,
    texture: { kind: 'lines', repeats: 30, color: '#ffffff', opacity: 0.18 },
    body: (rnd) =>
      sky('s', '#ffe6f0', '#d3ecff') +
      `<path d="M-20,640Q300,560 560,620T1020,560" fill="none" stroke="#6b4a2b" stroke-width="30" stroke-linecap="round"/>` +
      `<path d="M300,590Q360,470 330,360M700,600Q760,700 860,720" fill="none" stroke="#6b4a2b" stroke-width="14" stroke-linecap="round"/>` +
      scatter(rnd, 50, (x, y, k) => flower(x, y, 16 + k * 10, k > 0.5 ? '#ffb7c9' : '#ffffff', '#ff6f91'), [0, 250, 1000, 760]) +
      times(3, (i) => {
        const x = 260 + i * 230;
        const y = 560 - (i % 2) * 20;
        const c = ['#4d9de0', '#f2c14e', '#e15554'][i];
        return ellipse(x, y, 62, 48, c) +
          circle(x + 40, y - 40, 34, c) +
          ellipse(x - 5, y + 8, 38, 22, '#ffffff', 'opacity="0.85"') +
          path(`M${x - 50},${y - 10}L${x - 110},${y - 30}L${x - 95},${y + 15}Z`, c) +
          circle(x + 50, y - 46, 7, '#1b1b1b') +
          path(`M${x + 72},${y - 42}L${x + 95},${y - 34}L${x + 72},${y - 28}Z`, '#f08a24') +
          line(x - 8, y + 44, x - 8, y + 62, '#6b4a2b', 4) +
          line(x + 12, y + 44, x + 12, y + 62, '#6b4a2b', 4);
      }) +
      times(5, (i) => `<path d="M${120 + i * 170},${150 + (i % 2) * 60}q20,-20 40,0q20,-20 40,0" fill="none" stroke="#555555" stroke-width="4"/>`),
  },

  // ===== 乗りもの =====
  {
    id: 'densha',
    name: '鉄橋をわたる電車',
    category: 'vehicle',
    maxPieces: 96,
    texture: { kind: 'dots', repeats: 30, color: '#ffffff', opacity: 0.25 },
    body: (rnd) =>
      sky('s', '#7fc8f8', '#e3f4ff', 0, 700) +
      scatter(rnd, 5, (x, y) => ellipse(x, y, 80, 24, '#ffffff'), [40, 60, 960, 260]) +
      path('M0,640L200,420L380,620L560,380L780,640L1000,460L1000,700L0,700Z', '#7aa37a') +
      rect(0, 700, 1000, 300, '#3f88c5') +
      times(8, (i) => wave(740 + i * 30, 5, 70, '#9bd0f0', 3)) +
      rect(0, 560, 1000, 22, '#8c3b2e') +
      times(10, (i) => path(`M${i * 100},582L${i * 100 + 50},700L${i * 100 + 100},582`, 'none', 'stroke="#8c3b2e" stroke-width="10"')) +
      times(3, (i) => {
        const x = 150 + i * 240;
        return rect(x, 430, 220, 130, i === 0 ? '#e94f37' : '#f6f7eb', 'rx="20"') +
          rect(x, 500, 220, 20, '#2c6e9b') +
          times(3, (j) => rect(x + 20 + j * 66, 450, 48, 40, '#bde0fe', 'rx="6"')) +
          circle(x + 45, 562, 18, '#333333') +
          circle(x + 175, 562, 18, '#333333');
      }) +
      path('M150,450Q150,430 170,430L210,430L210,560L150,560Z', '#e94f37'),
  },
  {
    id: 'kikyu',
    name: '空の気球',
    category: 'vehicle',
    maxPieces: 96,
    texture: { kind: 'grid', repeats: 30, color: '#ffffff', opacity: 0.16 },
    body: (rnd) =>
      sky('s', '#ffb88c', '#8ec5ff') +
      scatter(rnd, 7, (x, y) => ellipse(x, y, 90, 26, '#ffffff', 'opacity="0.85"')) +
      times(4, (i) => {
        const x = [500, 230, 780, 360][i];
        const y = [380, 260, 300, 720][i];
        const s = [1.3, 0.8, 0.9, 0.6][i];
        const cs = [
          ['#e63946', '#f1faee', '#457b9d'],
          ['#ffb703', '#fb8500', '#219ebc'],
          ['#8338ec', '#ff006e', '#ffbe0b'],
          ['#2a9d8f', '#e9c46a', '#f4a261'],
        ][i];
        let s2 = ellipse(x, y, 110 * s, 130 * s, cs[0]);
        s2 += ellipse(x, y, 70 * s, 130 * s, cs[1]);
        s2 += ellipse(x, y, 28 * s, 130 * s, cs[2]);
        s2 += line(x - 50 * s, y + 115 * s, x - 22 * s, y + 175 * s, '#6b4a2b', 3) + line(x + 50 * s, y + 115 * s, x + 22 * s, y + 175 * s, '#6b4a2b', 3);
        s2 += rect(x - 24 * s, y + 175 * s, 48 * s, 36 * s, '#a0703c', 'rx="4"');
        return s2;
      }) +
      hill(900, 20, 0, '#5a9e5a'),
  },
  {
    id: 'yotto',
    name: '港のヨット',
    category: 'vehicle',
    maxPieces: 96,
    texture: { kind: 'waves', repeats: 30, color: '#ffffff', opacity: 0.25 },
    body: () =>
      sky('s', '#ffd29d', '#ffeccf', 0, 560) +
      circle(500, 480, 120, '#ff9f5a') +
      rect(0, 540, 1000, 460, '#2a6f97') +
      times(14, (i) => wave(570 + i * 30, 6, 90, i % 2 ? '#61a5c2' : '#a9d6e5', 4)) +
      times(3, (i) => {
        const x = 220 + i * 280;
        const y = 640 + (i % 2) * 120;
        const c = ['#e63946', '#ffffff', '#ffb703'][i];
        return path(`M${x - 110},${y}L${x + 110},${y}L${x + 80},${y + 50}L${x - 80},${y + 50}Z`, '#5c3d2e') +
          line(x, y, x, y - 260, '#3d2b1f', 6) +
          path(`M${x + 6},${y - 250}L${x + 6},${y - 20}L${x + 120},${y - 20}Z`, c) +
          path(`M${x - 6},${y - 220}L${x - 6},${y - 20}L${x - 90},${y - 20}Z`, '#f1faee');
      }),
  },
  {
    id: 'hikoki',
    name: '雲の上の飛行機',
    category: 'vehicle',
    maxPieces: 48,
    texture: { kind: 'dots', repeats: 24, color: '#ffffff', opacity: 0.35 },
    body: () =>
      sky('s', '#3a86ff', '#a7c7ff') +
      times(5, (i) => ellipse(100 + i * 200, 860, 160, 90, '#ffffff')) +
      times(4, (i) => ellipse(200 + i * 220, 780, 120, 70, '#f1f5ff')) +
      path('M180,480Q180,430 260,430L760,430Q860,430 880,480Q860,530 760,530L260,530Q180,530 180,480Z', '#ffffff') +
      path('M780,430L860,300L900,300L860,450Z', '#ff595e') +
      path('M420,500L560,500L420,680L360,680Z', '#d9e2ff') +
      path('M440,460L560,460L470,330L420,330Z', '#d9e2ff') +
      times(8, (i) => circle(300 + i * 55, 470, 13, '#1d3557')) +
      path('M180,480Q180,440 230,435L230,525Q180,520 180,480Z', '#1d3557') +
      rect(260, 505, 560, 10, '#ff595e'),
  },
  {
    id: 'roketto',
    name: '宇宙へロケット',
    category: 'vehicle',
    maxPieces: 150,
    texture: { kind: 'dots', repeats: 44, color: '#ffffff', opacity: 0.2 },
    body: (rnd) =>
      sky('s', '#05051a', '#26205a') +
      scatter(rnd, 130, (x, y, k) => circle(x, y, 1 + k * 3.5, '#ffffff', `opacity="${f(0.4 + k * 0.6)}"`)) +
      circle(820, 220, 110, '#e07a5f') +
      ellipse(820, 220, 180, 34, 'none', 'stroke="#f2cc8f" stroke-width="10"') +
      circle(180, 800, 70, '#81b29a') +
      circle(160, 780, 14, '#5c9a7d') +
      path('M500,180Q580,260 580,480L580,700L420,700L420,480Q420,260 500,180Z', '#f4f1de') +
      circle(500, 400, 46, '#3d405b') +
      circle(500, 400, 30, '#90e0ef') +
      path('M420,560L330,720L420,700Z M580,560L670,720L580,700Z', '#e63946') +
      rect(440, 700, 120, 30, '#adb5bd') +
      path('M450,730Q500,900 550,730Z', '#ffb703') +
      path('M470,730Q500,840 530,730Z', '#fb5607') +
      times(5, (i) => rect(420, 500 + i * 36, 160, 6, '#e63946', 'opacity="0.7"')),
  },
  {
    id: 'basu',
    name: 'まちのバス',
    category: 'vehicle',
    maxPieces: 96,
    texture: { kind: 'grid', repeats: 30, color: '#ffffff', opacity: 0.15 },
    body: () =>
      sky('s', '#a8dadc', '#f1faee', 0, 700) +
      times(7, (i) => {
        const x = i * 150 - 20;
        const h = 220 + ((i * 97) % 180);
        const c = ['#e9c46a', '#f4a261', '#2a9d8f', '#e76f51', '#8ab17d', '#b5838d', '#6d6875'][i];
        return rect(x, 680 - h, 130, h, c) +
          times(Math.floor(h / 70), (j) => rect(x + 20, 700 - h + j * 70, 34, 34, '#fefae0') + rect(x + 76, 700 - h + j * 70, 34, 34, '#fefae0'));
      }) +
      rect(0, 680, 1000, 320, '#495057') +
      times(6, (i) => rect(i * 180 + 40, 900, 100, 14, '#f8f9fa')) +
      rect(180, 560, 640, 260, '#ffb703', 'rx="34"') +
      rect(180, 700, 640, 28, '#fb8500') +
      times(5, (i) => rect(210 + i * 110, 590, 90, 80, '#caf0f8', 'rx="10"')) +
      rect(760, 590, 50, 160, '#caf0f8', 'rx="8"') +
      circle(320, 820, 52, '#212529') +
      circle(320, 820, 22, '#adb5bd') +
      circle(680, 820, 52, '#212529') +
      circle(680, 820, 22, '#adb5bd') +
      circle(812, 760, 14, '#fff3b0'),
  },

  // ===== 模様 =====
  {
    id: 'ichimatsu',
    name: '色の市松',
    category: 'pattern',
    maxPieces: 150,
    texture: { kind: 'dots', repeats: 40, color: '#ffffff', opacity: 0.25 },
    body: () => {
      const colors = ['#e63946', '#f4a261', '#e9c46a', '#2a9d8f', '#457b9d', '#8338ec', '#ff006e', '#06d6a0'];
      let s = '';
      for (let r = 0; r < 20; r++) {
        for (let c = 0; c < 20; c++) {
          const k = (r * 3 + c * 5 + ((r * c) % 7)) % colors.length;
          s += rect(c * 50, r * 50, 50, 50, (r + c) % 2 === 0 ? colors[k] : '#fdf6e3');
          if ((r + c) % 2 !== 0) s += circle(c * 50 + 25, r * 50 + 25, 10, colors[(k + 3) % colors.length]);
        }
      }
      return s;
    },
  },
  {
    id: 'seigaiha',
    name: '波の模様',
    category: 'pattern',
    maxPieces: 150,
    texture: { kind: 'lines', repeats: 40, color: '#ffffff', opacity: 0.12 },
    body: () => {
      let s = rect(0, 0, 1000, 1000, '#0b3c5d');
      const colors = ['#1d70a2', '#328cc1', '#5fb3d9', '#d9b310', '#f2f2f2'];
      for (let row = 0; row < 24; row++) {
        const y = row * 45;
        const off = row % 2 ? 50 : 0;
        for (let col = -1; col < 11; col++) {
          const x = col * 100 + off;
          for (let k = 0; k < 4; k++) {
            const c = colors[(row + col + k) % colors.length];
            s += circle(x, y, 50 - k * 12, k === 3 ? '#0b3c5d' : c, `stroke="#0b3c5d" stroke-width="3"`);
          }
        }
      }
      return s;
    },
  },
  {
    id: 'mangekyo',
    name: '万華鏡',
    category: 'pattern',
    maxPieces: 150,
    texture: { kind: 'dots', repeats: 44, color: '#ffffff', opacity: 0.2 },
    body: () => {
      let s = rect(0, 0, 1000, 1000, '#1b1035');
      const colors = ['#ff006e', '#fb5607', '#ffbe0b', '#3a86ff', '#8338ec', '#06d6a0'];
      for (let ring = 9; ring >= 1; ring--) {
        const r = ring * 75;
        const n = 6 + ring * 2;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + ring * 0.3;
          const x = 500 + Math.cos(a) * r;
          const y = 500 + Math.sin(a) * r;
          s += path(star(x, y, 34 + ring * 3, 14 + ring, 6, a), colors[(i + ring) % colors.length]);
          s += circle(x, y, 7, '#ffffff', 'opacity="0.8"');
        }
        s += circle(500, 500, r - 36, 'none', `stroke="${colors[ring % colors.length]}" stroke-width="4" opacity="0.6"`);
      }
      return s + path(star(500, 500, 60, 26, 8), '#ffffff');
    },
  },
  {
    id: 'mozaiku',
    name: 'モザイクタイル',
    category: 'pattern',
    maxPieces: 150,
    texture: { kind: 'grid', repeats: 40, color: '#ffffff', opacity: 0.2 },
    body: (rnd) => {
      let s = rect(0, 0, 1000, 1000, '#f1e9da');
      const colors = ['#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51', '#a8dadc', '#6d597a'];
      for (let r = 0; r < 16; r++) {
        for (let c = 0; c < 16; c++) {
          const x = c * 62.5;
          const y = r * 62.5;
          const k = Math.floor(rnd() * colors.length);
          const t = Math.floor(rnd() * 3);
          if (t === 0) s += rect(x + 3, y + 3, 56.5, 56.5, colors[k], 'rx="6"');
          else if (t === 1) s += path(`M${f(x + 3)},${f(y + 3)}L${f(x + 59.5)},${f(y + 3)}L${f(x + 3)},${f(y + 59.5)}Z`, colors[k]) + path(`M${f(x + 59.5)},${f(y + 59.5)}L${f(x + 59.5)},${f(y + 3)}L${f(x + 3)},${f(y + 59.5)}Z`, colors[(k + 2) % colors.length]);
          else s += rect(x + 3, y + 3, 56.5, 56.5, colors[(k + 4) % colors.length], 'rx="6"') + circle(x + 31, y + 31, 18, colors[k]);
        }
      }
      return s;
    },
  },
  {
    id: 'mizutama',
    name: '水玉と虹',
    category: 'pattern',
    maxPieces: 150,
    texture: { kind: 'lines', repeats: 40, color: '#ffffff', opacity: 0.15 },
    body: (rnd) => {
      const colors = ['#ef476f', '#f78c6b', '#ffd166', '#06d6a0', '#118ab2', '#073b4c', '#8338ec'];
      let s = '';
      for (let i = 0; i < 7; i++) s += rect(0, i * (1000 / 7), 1000, 1000 / 7 + 1, colors[i]);
      s += scatter(rnd, 170, (x, y, k, i) => circle(x, y, 10 + k * 34, colors[(i + 3) % colors.length], 'stroke="#ffffff" stroke-width="4"'));
      return s;
    },
  },
  {
    id: 'shima-gradation',
    name: 'しましまの夕焼け',
    category: 'pattern',
    maxPieces: 150,
    texture: { kind: 'dots', repeats: 44, color: '#ffffff', opacity: 0.2 },
    body: () => {
      let s = sky('s', '#ff7e5f', '#2b1055');
      for (let i = 0; i < 26; i++) {
        s += wave(20 + i * 40, 12 + (i % 4) * 4, 120 + (i % 5) * 20, i % 2 ? '#ffd166' : '#ffffff', 5, (i % 3) * 3);
      }
      for (let i = 0; i < 9; i++) {
        s += circle(110 * i + 60, 200 + ((i * 230) % 600), 26, 'none', 'stroke="#ffffff" stroke-width="5" opacity="0.7"');
      }
      return s;
    },
  },
];

/** 地模様の SVG（全面） */
function textureSvg(t: ArtTexture): string {
  const p = 1000 / t.repeats;
  let inner: string;
  switch (t.kind) {
    case 'dots':
      inner = `<circle cx="${f(p / 2)}" cy="${f(p / 2)}" r="${f(p * 0.12)}" fill="${t.color}"/>`;
      break;
    case 'lines':
      inner = `<path d="M0,${f(p)}L${f(p)},0" stroke="${t.color}" stroke-width="${f(p * 0.12)}"/>`;
      break;
    case 'grid':
      inner = `<path d="M0,0L${f(p)},0M0,0L0,${f(p)}" stroke="${t.color}" stroke-width="${f(p * 0.12)}"/>`;
      break;
    case 'waves':
      inner = `<path d="M0,${f(p / 2)}Q${f(p / 4)},${f(p * 0.2)} ${f(p / 2)},${f(p / 2)}T${f(p)},${f(p / 2)}" fill="none" stroke="${t.color}" stroke-width="${f(p * 0.1)}"/>`;
      break;
  }
  return (
    `<defs><pattern id="tx" width="${f(p)}" height="${f(p)}" patternUnits="userSpaceOnUse">${inner}</pattern></defs>` +
    `<rect width="1000" height="1000" fill="url(#tx)" opacity="${t.opacity}"/>`
  );
}

/** 絵の id からその絵の種（飾りの位置を決める） */
function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

/**
 * 盤の大きさ（`width`×`height` の px）に中央で切り抜いた SVG の文字列。
 * 画面ではこれを Blob にして `<img>` に読ませ、canvas に描く（外部へは何も送らない）
 */
export function artSvg(art: JigsawArt, width: number, height: number): string {
  const body = art.body(mulberry32(seedOf(art.id)));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}" ` +
    `viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice">${body}${textureSvg(art.texture)}</svg>`
  );
}

export function artById(id: string): JigsawArt | undefined {
  return ARTS.find((a) => a.id === id);
}
