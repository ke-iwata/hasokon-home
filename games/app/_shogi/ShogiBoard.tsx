'use client';

/**
 * 将棋盤（9×9）と駒の SVG。詰将棋とはさみ将棋で使い回す。
 *
 * 仕様: docs/features/game-hasami-shogi.md の「実装メモ」（詰将棋の盤を共通部品に切り出してから使う）。
 * 元は `app/tsume-shogi/Game.tsx` の中にあった描画とタップ・キー操作で、**詰将棋の見た目は変えていない**
 * （クラス名は `ts-` のまま。CSS は `app/globals.css` の「詰将棋」の節）。
 *
 * ここは描画と入力だけを持つ。どのマスを選んでいるか・どこへ動けるかは呼ぶ側が決めて渡す。
 * 操作は「マスを押す（`onCell`）」と、キーボードの矢印でカーソルを動かして Enter で押す、の 2 通り。
 *
 * 本将棋（docs/features/game-shogi.md）のために足したものは、**どれも省略すると無効**で、
 * 詰将棋・はさみ将棋の見た目と操作は変わらない：
 * - `flip`：盤を 180 度回して描く（後手を持ったとき）。添字は盤の添字のまま受け渡す
 * - `pentagon`：駒の字の下に五角形の駒を描く（自作の SVG。書体はシステムのもの）
 * - `canDrag` / `onDrop`：駒のドラッグ（押して 6px 以上動かしたらドラッグ。未満はタップのまま。
 *   `lib/card-drag.ts` の閾値）。落とした先が盤の外なら `onDrop(from, null)`
 */

import { useCallback, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { isDragDistance } from '@/lib/card-drag';

export const SHOGI_SIZE = 9;

/** 盤の外の番号のぶん、SVG の座標を広げる（上に筋、右に段） */
const PAD = 0.6;
const FILE_LABELS = '９８７６５４３２１';
const RANK_LABELS = '一二三四五六七八九';

const KEY_DIR: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

export interface ShogiPiece {
  /** 駒の字（歩・と など） */
  char: string;
  /** 相手側の駒として 180 度回して描く */
  flip: boolean;
  /** `ts-piece` に足すクラス（成駒の赤字など） */
  className?: string;
}

export function ShogiBoard({
  cells,
  cellClass,
  dots,
  cursor,
  onCursor,
  onCell,
  onEscape,
  ariaLabel,
  className,
  coords = true,
  children,
  flip = false,
  pentagon = false,
  canDrag,
  onDrop,
}: {
  /** 81 マスぶん。添字は `行 * 9 + 列`（行 0 が上） */
  cells: readonly (ShogiPiece | null)[];
  /** `ts-cell` に足すクラス（selected / target / moved など） */
  cellClass?: (i: number) => string;
  /** 空きマスに点を打つマス（動ける先） */
  dots?: ReadonlySet<number>;
  /** キーボードのカーソルのマス */
  cursor: number;
  onCursor: (i: number) => void;
  onCell: (i: number) => void;
  onEscape?: () => void;
  ariaLabel: string;
  /** `ts-board` に足すクラス */
  className?: string;
  /** 盤の外に筋・段の番号を出す（詰将棋は出す。はさみ将棋は向きを入れ替えるので出さない） */
  coords?: boolean;
  /** 駒の上に重ねる SVG（はさみ将棋の取られた駒の残像など） */
  children?: ReactNode;
  /** 盤を 180 度回して描く */
  flip?: boolean;
  /** 駒を五角形の形で描く */
  pentagon?: boolean;
  /** このマスの駒をドラッグしてよいか */
  canDrag?: (i: number) => boolean;
  /** ドラッグして落とした（盤の外なら to は null） */
  onDrop?: (from: number, to: number | null) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const pad = coords ? PAD : 0;
  const view = SHOGI_SIZE + pad;
  const size = SHOGI_SIZE;
  const last = size * size - 1;
  /** 盤の添字 ↔ 画面の位置（回しているときは 80 - i。どちら向きにも同じ式） */
  const toView = useCallback((i: number) => (flip ? last - i : i), [flip, last]);

  const pointToSvg = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      return { x: ((clientX - rect.left) / rect.width) * view, y: ((clientY - rect.top) / rect.height) * view - pad };
    },
    [view, pad],
  );

  const cellAt = useCallback(
    (clientX: number, clientY: number): number | null => {
      const p = pointToSvg(clientX, clientY);
      if (!p) return null;
      const c = Math.floor(p.x);
      const r = Math.floor(p.y);
      if (r < 0 || c < 0 || r >= size || c >= size) return null;
      return toView(r * size + c);
    },
    [pointToSvg, size, toView],
  );

  // ドラッグ（canDrag を渡したときだけ）
  const press = useRef<{ from: number; x: number; y: number; id: number; dragging: boolean } | null>(null);
  /** ドラッグの直後に来る click を 1 回だけ捨てる（落とした先を「押した」ことにしない） */
  const swallowClick = useRef(false);
  const [drag, setDrag] = useState<{ from: number; x: number; y: number } | null>(null);

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (!canDrag || e.button !== 0) return;
    const i = cellAt(e.clientX, e.clientY);
    if (i === null || !canDrag(i)) return;
    press.current = { from: i, x: e.clientX, y: e.clientY, id: e.pointerId, dragging: false };
  };

  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.dragging) {
      if (!isDragDistance(e.clientX - p.x, e.clientY - p.y)) return;
      p.dragging = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 捕まえられなくても盤の上なら動く
      }
    }
    const pt = pointToSvg(e.clientX, e.clientY);
    if (pt) setDrag({ from: p.from, x: pt.x, y: pt.y });
  };

  const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || !p.dragging) return;
    setDrag(null);
    swallowClick.current = true;
    onDrop?.(p.from, cellAt(e.clientX, e.clientY));
  };

  const onPointerCancel = () => {
    press.current = null;
    setDrag(null);
  };

  const onClick = useCallback(
    (e: MouseEvent<SVGSVGElement>) => {
      if (swallowClick.current) {
        swallowClick.current = false;
        return;
      }
      const i = cellAt(e.clientX, e.clientY);
      if (i !== null) onCell(i);
    },
    [onCell, cellAt],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent<SVGSVGElement>) => {
      const dir = KEY_DIR[e.key];
      if (dir) {
        e.preventDefault();
        // 見た目の向きで動かす（回しているときは添字の向きが逆になる）
        const v = toView(cursor);
        const r = Math.min(size - 1, Math.max(0, Math.floor(v / size) + dir[0]));
        const c = Math.min(size - 1, Math.max(0, (v % size) + dir[1]));
        onCursor(toView(r * size + c));
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onCell(cursor);
        return;
      }
      if (e.key === 'Escape') onEscape?.();
    },
    [cursor, onCell, onCursor, onEscape, size, toView],
  );

  return (
    <svg
      ref={svgRef}
      className={`ts-board${className ? ` ${className}` : ''}`}
      viewBox={`0 0 ${view} ${view}`}
      role="application"
      aria-label={ariaLabel}
      tabIndex={0}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onPointerDown={canDrag ? onPointerDown : undefined}
      onPointerMove={canDrag ? onPointerMove : undefined}
      onPointerUp={canDrag ? onPointerUp : undefined}
      onPointerCancel={canDrag ? onPointerCancel : undefined}
      onContextMenu={(e) => e.preventDefault()}
    >
      {coords
        ? Array.from({ length: size }, (_, c) => (
            <text key={`f${c}`} className="ts-coord" x={c + 0.5} y={PAD * 0.62}>
              {FILE_LABELS[flip ? size - 1 - c : c]}
            </text>
          ))
        : null}
      {coords
        ? Array.from({ length: size }, (_, r) => (
            <text key={`r${r}`} className="ts-coord" x={size + PAD / 2} y={PAD + r + 0.62}>
              {RANK_LABELS[flip ? size - 1 - r : r]}
            </text>
          ))
        : null}
      <rect className="ts-ground" x={0} y={pad} width={size} height={size} />
      {cells.map((_, v) => {
        const i = toView(v);
        const s = cells[i];
        const x = v % size;
        const y = Math.floor(v / size) + pad;
        const extra = cellClass?.(i);
        const lifted = drag !== null && drag.from === i;
        return (
          <g key={i}>
            <rect className={extra ? `ts-cell ${extra}` : 'ts-cell'} x={x} y={y} width={1} height={1} />
            {dots?.has(i) && !s ? <circle className="ts-dot" cx={x + 0.5} cy={y + 0.5} r={0.12} /> : null}
            {s && !lifted ? <PieceGlyph piece={s} cx={x + 0.5} cy={y + 0.5} pentagon={pentagon} /> : null}
          </g>
        );
      })}
      {children}
      {drag && cells[drag.from] ? (
        <g className="ts-drag">
          <PieceGlyph piece={cells[drag.from]!} cx={drag.x} cy={drag.y + pad} pentagon={pentagon} />
        </g>
      ) : null}
      <rect
        className="ts-cursor"
        x={toView(cursor) % size}
        y={Math.floor(toView(cursor) / size) + pad}
        width={1}
        height={1}
      />
    </svg>
  );
}

/** 五角形の駒の輪郭（マスの中心を原点に、幅 0.78・高さ 0.88。先が細くなる将棋の駒の形） */
const KOMA_PATH = 'M0,-0.44 L0.3,-0.3 L0.39,0.42 L-0.39,0.42 L-0.3,-0.3 Z';

/** 駒 1 つ（字と、`pentagon` のときは五角形）。相手の駒は 180 度回す */
function PieceGlyph({ piece, cx, cy, pentagon }: { piece: ShogiPiece; cx: number; cy: number; pentagon: boolean }) {
  const rotate = piece.flip ? `rotate(180 ${cx} ${cy})` : undefined;
  if (!pentagon) {
    return (
      <text className={`ts-piece${piece.className ? ` ${piece.className}` : ''}`} x={cx} y={cy} transform={rotate}>
        {piece.char}
      </text>
    );
  }
  return (
    <g transform={rotate}>
      <path className="ts-koma" d={KOMA_PATH} transform={`translate(${cx} ${cy})`} />
      <text
        className={`ts-piece ts-piece-koma${piece.className ? ` ${piece.className}` : ''}`}
        x={cx}
        y={cy + 0.04}
      >
        {piece.char}
      </text>
    </g>
  );
}
