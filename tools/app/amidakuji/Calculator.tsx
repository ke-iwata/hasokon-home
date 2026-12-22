'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BOTTOM_ROWS,
  MAX_PEOPLE,
  MIN_PEOPLE,
  PRESETS,
  STORAGE_KEY,
  canPlaceUserRung,
  circledNumber,
  fitPrizes,
  openLadder,
  parseLines,
  parseSavedInput,
  presetById,
  presetPrizes,
  resultPairs,
  resultText,
  serializeInput,
  tracePath,
  ladderRows,
  visibleTopRows,
  type Ladder,
  type PresetId,
  type UserRung,
} from '@/lib/amidakuji';
import { trackToolUse } from '@/lib/analytics';

/**
 * あみだくじの画面。ロジックは lib/amidakuji.ts。仕様: docs/features/amidakuji.md
 *
 * - **結果は「開く」を押した瞬間に `openLadder` で初めて作る。** 開く前は state にも DOM にも
 *   `localStorage` にも結果・上の帯は無い（上の帯は幕で覆い、`visibleTopRows` が null を返す）
 * - 保存するのは名前・当たり・用途だけ（`serializeInput`）。結果は保存しない
 * - 縦線の間隔が 44px を割るときは、はしごを 90° 回す（参加者を左に縦に並べる）。横スクロールはさせない
 * - 色だけで当たりを区別しない（結果は一覧表の文字でも出す）
 */

const SLUG = 'amidakuji';

/** 縦線の間隔がこれを割ったら回す */
const MIN_LANE_GAP = 44;
/** 回した形で 1 行の高さがこれを割ったら、両端を番号だけにする */
const MIN_ROW_GAP = 28;
/** 辿るアニメーションの長さ */
const TRACE_MS = 2400;

const buttonStyle = (primary = false): React.CSSProperties => ({
  minHeight: 44,
  padding: '8px 16px',
  borderRadius: 8,
  border: `1px solid ${primary ? 'var(--accent)' : 'var(--border)'}`,
  background: primary ? 'var(--accent)' : 'var(--surface)',
  color: primary ? 'var(--on-accent)' : 'var(--text)',
  fontSize: 'var(--fs-sm)',
  fontWeight: 700,
  cursor: 'pointer',
});

const fieldStyle: React.CSSProperties = {
  width: '100%',
  fontSize: 16,
  padding: '6px 10px',
  borderRadius: 8,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  color: 'var(--text)',
  boxSizing: 'border-box',
};

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** 名前を幅に収める（はみ出すぶんは「…」） */
function clip(text: string, maxChars: number): string {
  const chars = [...text];
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

export default function Calculator() {
  const [preset, setPreset] = useState<PresetId>('free');
  const [namesText, setNamesText] = useState('Aさん\nBさん\nCさん\nDさん\nEさん');
  const [prizesText, setPrizesText] = useState('');
  const [together, setTogether] = useState(false);
  const [userRungs, setUserRungs] = useState<UserRung[]>([]);
  const [ladder, setLadder] = useState<Ladder | null>(null);
  const [tracing, setTracing] = useState<{ who: number | 'all'; start: number } | null>(null);
  const [progress, setProgress] = useState(1);
  const [cursor, setCursor] = useState({ row: 0, col: 0 });
  const [focused, setFocused] = useState(false);
  const [copied, setCopied] = useState(false);
  const [width, setWidth] = useState(640);
  const [viewHeight, setViewHeight] = useState(800);
  const loaded = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // 保存した名前・当たりを戻す（結果は保存していない）
  useEffect(() => {
    try {
      const saved = parseSavedInput(localStorage.getItem(STORAGE_KEY));
      if (saved) {
        setPreset(saved.preset);
        setNamesText(saved.names);
        setPrizesText(saved.prizes);
      }
    } catch {
      // 使えない環境では保存しないだけ
    }
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, serializeInput({ preset, names: namesText, prizes: prizesText }));
    } catch {
      // 使えない環境では保存しないだけ
    }
  }, [preset, namesText, prizesText]);

  // 幅を測る（はしごを回すかどうか）
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      setWidth(el.clientWidth || 640);
      setViewHeight(window.innerHeight || 800);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const names = useMemo(() => parseLines(namesText), [namesText]);
  const n = names.length;
  const validCount = n >= MIN_PEOPLE && n <= MAX_PEOPLE;
  const auto = preset === 'seat' || preset === 'present';
  const prizes = useMemo(
    () => fitPrizes(auto ? presetPrizes(preset, names) : parseLines(prizesText), n),
    [auto, preset, names, prizesText, n],
  );
  const extraPrizes = !auto ? Math.max(0, parseLines(prizesText).length - n) : 0;
  const derangement = presetById(preset).derangement;

  // 入力が変わったら結果を捨てる（幕を下ろす）。はみ出したみんなの線も落とす
  useEffect(() => {
    setLadder(null);
    setTracing(null);
    setUserRungs((rs) => rs.filter((r) => r.col <= n - 2));
    setCursor((c) => ({ row: c.row, col: Math.max(0, Math.min(c.col, n - 2)) }));
  }, [n, namesText, prizesText, preset]);

  // 辿るアニメーション
  useEffect(() => {
    if (!tracing) return;
    if (prefersReducedMotion()) {
      setProgress(1);
      return;
    }
    let raf = 0;
    const step = () => {
      const p = Math.min(1, (performance.now() - tracing.start) / TRACE_MS);
      setProgress(p);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [tracing]);

  const choosePreset = (id: PresetId) => {
    setPreset(id);
    if (id === 'batsu') setPrizesText(presetPrizes('batsu', names).join('\n'));
    if (id === 'role' || id === 'free') {
      // 自動で入れた当たり（罰ゲーム）が残っていたら空にする
      if (parseLines(prizesText).every((p) => p === '当たり' || p === 'はずれ')) setPrizesText('');
    }
  };

  const trace = useCallback((who: number | 'all') => {
    setProgress(prefersReducedMotion() ? 1 : 0);
    setTracing({ who, start: performance.now() });
  }, []);

  const open = () => {
    if (!validCount) return;
    // ここで初めて結果が決まる
    // みんなの線は「みんなで線を足す」が入っているときだけ使う（外したのに残った線で上の帯を作ると、
    // 画面のはしごと結果がずれる）
    const made = openLadder(n, derangement, together ? userRungs : []);
    setLadder(made);
    trackToolUse(SLUG, 'open');
    trace('all');
  };

  const again = () => {
    setLadder(null);
    setTracing(null);
    setCopied(false);
  };

  const placeRung = (row: number, col: number) => {
    if (ladder || !canPlaceUserRung(n, userRungs, row, col)) return;
    const turn = userRungs.length % Math.max(1, n);
    const by = [...(names[turn] ?? '')][0] ?? '';
    setUserRungs([...userRungs, { row, col, by }]);
  };

  const pairs = useMemo(
    () => (ladder ? resultPairs(names, prizes, ladder.result) : []),
    [ladder, names, prizes],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(resultText(pairs));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  // ------------------------------------------------------------------
  // はしごの形
  // ------------------------------------------------------------------
  const lanes = Math.max(n, MIN_PEOPLE);
  const rotated = width / lanes < MIN_LANE_GAP;
  const placing = together && !ladder;
  const fitRowGap = Math.floor((viewHeight - 200) / lanes);
  const numbersOnly = rotated && fitRowGap < MIN_ROW_GAP;
  const laneGap = rotated
    ? placing
      ? MIN_LANE_GAP
      : Math.max(MIN_ROW_GAP, Math.min(MIN_LANE_GAP, fitRowGap))
    : Math.min(120, width / lanes);
  const labelLen = rotated ? (numbersOnly || placing ? 32 : Math.min(96, Math.floor(width * 0.26))) : 44;
  const span = laneGap * lanes;
  let topLen: number;
  let bottomLen: number;
  if (rotated) {
    const depth = Math.max(120, width - 2 * labelLen - 8);
    topLen = placing ? Math.min(40, depth * 0.2) : together ? depth * 0.55 : depth;
    bottomLen = together ? depth - topLen : 0;
  } else {
    topLen = Math.max(220, lanes * 10);
    bottomLen = together ? BOTTOM_ROWS * MIN_LANE_GAP : 0;
  }
  const depthTotal = topLen + bottomLen;
  const svgW = rotated ? width : span;
  const svgH = rotated ? span : labelLen + depthTotal + labelLen;

  /** 縦線 i・深さ d の座標 */
  const pt = (lane: number, d: number): [number, number] => {
    const across = laneGap * (lane + 0.5);
    const along = labelLen + d;
    return rotated ? [along, across] : [across, along];
  };

  const topRows = visibleTopRows(ladder);
  const topCount = topRows?.length ?? 0;
  /** 下の帯の段数。開いた後は開いた時点のはしご（ladder.bottom）が唯一の情報源 */
  const bottomCount = ladder ? ladder.bottom.length : BOTTOM_ROWS;
  /** 段の位置（上の帯の 0 段目を 0、横線は k+0.5）→ 深さ */
  const depthOf = (y: number): number => {
    if (y <= topCount) return topCount === 0 ? 0 : (y / topCount) * topLen;
    return topLen + ((y - topCount) / Math.max(1, bottomCount)) * bottomLen;
  };

  const paths = useMemo(() => {
    if (!ladder) return [];
    const rows = ladderRows(ladder);
    return ladder.result.map((_, i) => tracePath(ladder.n, rows, i));
  }, [ladder]);

  const shownPaths =
    tracing === null ? [] : tracing.who === 'all' ? paths.map((p, i) => ({ p, i })) : [{ p: paths[tracing.who], i: tracing.who }];

  const labelFor = (text: string, i: number) => {
    if (numbersOnly) return circledNumber(i + 1);
    const maxChars = rotated ? Math.max(2, Math.floor(labelLen / 13)) : Math.max(1, Math.floor(laneGap / 13));
    return clip(text, maxChars);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!placing) return;
    const max = Math.max(0, n - 2);
    const move = (dr: number, dc: number) => {
      e.preventDefault();
      setCursor((c) => ({
        row: Math.max(0, Math.min(BOTTOM_ROWS - 1, c.row + dr)),
        col: Math.max(0, Math.min(max, c.col + dc)),
      }));
    };
    // 回した形では、縦線が横に流れるので矢印の向きも入れ替える
    if (e.key === 'ArrowLeft') return rotated ? move(-1, 0) : move(0, -1);
    if (e.key === 'ArrowRight') return rotated ? move(1, 0) : move(0, 1);
    if (e.key === 'ArrowUp') return rotated ? move(0, -1) : move(-1, 0);
    if (e.key === 'ArrowDown') return rotated ? move(0, 1) : move(1, 0);
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      placeRung(cursor.row, cursor.col);
    }
  };

  const rungLine = (col: number, d: number, key: string, stroke: string, widthPx = 3) => {
    const [x1, y1] = pt(col, d);
    const [x2, y2] = pt(col + 1, d);
    return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={widthPx} strokeLinecap="round" />;
  };

  const turnName = n > 0 ? names[userRungs.length % n] : '';

  return (
    <div className="card">
      <div ref={boxRef}>
      <div style={{ display: 'grid', gap: 12 }}>
        <label style={{ display: 'grid', gap: 4 }}>
          <span style={{ fontWeight: 700 }}>用途</span>
          <select
            value={preset}
            onChange={(e) => choosePreset(e.target.value as PresetId)}
            style={{ ...fieldStyle, minHeight: 44 }}
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontWeight: 700 }}>
              参加者（1行に1人・{MIN_PEOPLE}〜{MAX_PEOPLE}人）
            </span>
            <textarea
              value={namesText}
              onChange={(e) => setNamesText(e.target.value)}
              rows={6}
              style={fieldStyle}
            />
          </label>
          {auto ? (
            <div style={{ display: 'grid', gap: 4, alignContent: 'start' }}>
              <span style={{ fontWeight: 700 }}>当たり（自動）</span>
              <p style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>
                {preset === 'seat'
                  ? `席番号 1〜${n} を自動で入れます。`
                  : '「◯◯さんのプレゼント」を名前と同じ順で入れます。誰も自分の持ってきたものには当たりません。'}
              </p>
              {preset === 'present' && n === 2 && (
                <p className="note" style={{ margin: 0 }}>
                  2人のときは、お互いのプレゼントを交換する1通りだけになります。
                </p>
              )}
            </div>
          ) : (
            <label style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontWeight: 700 }}>当たり（1行に1つ。足りないぶんは「はずれ」）</span>
              <textarea
                value={prizesText}
                onChange={(e) => setPrizesText(e.target.value)}
                rows={6}
                style={fieldStyle}
                placeholder={'例：\n掃除当番\n黒板係\n日直'}
              />
            </label>
          )}
        </div>

        {n > MAX_PEOPLE && (
          <p className="note" role="alert" style={{ margin: 0 }}>
            {MAX_PEOPLE}人までです（いま{n}人）。それより多いときは、グループ分けやルーレットをお使いください。
          </p>
        )}
        {n < MIN_PEOPLE && (
          <p className="note" role="alert" style={{ margin: 0 }}>
            参加者を{MIN_PEOPLE}人以上入れてください。
          </p>
        )}
        {extraPrizes > 0 && (
          <p className="note" style={{ margin: 0 }}>
            当たりが参加者より{extraPrizes}個多いので、下の{extraPrizes}個は使いません。
          </p>
        )}

        <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 }}>
          <input
            type="checkbox"
            checked={together}
            onChange={(e) => {
              setTogether(e.target.checked);
              setLadder(null);
              setTracing(null);
            }}
          />
          みんなで線を足す（紙のあみだくじのように、下の段に横線を1本ずつ足してから開く）
        </label>
      </div>

      {validCount && (
        <div data-print="sheet" style={{ marginTop: 16 }}>
          {placing && (
            <p style={{ margin: '0 0 8px', fontSize: 'var(--fs-sm)' }} aria-live="polite">
              次は<strong>{turnName}</strong>の番です。下の段の好きなところをタップ（または矢印キーで選んで Enter）して横線を1本足してください。
              いま{userRungs.length}本。
            </p>
          )}
          <svg
            width={svgW}
            height={svgH}
            viewBox={`0 0 ${svgW} ${svgH}`}
            role={placing ? 'application' : 'img'}
            aria-label={
              placing
                ? `あみだくじ。下の段に横線を足せます。いま${cursor.row + 1}段目の${cursor.col + 1}本目と${cursor.col + 2}本目のあいだ`
                : ladder
                  ? 'あみだくじの結果のはしご。結果は下の表にもあります'
                  : 'あみだくじ。上の部分は開くまで隠れています'
            }
            tabIndex={placing ? 0 : undefined}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={{ display: 'block', maxWidth: '100%', margin: '0 auto', touchAction: 'manipulation' }}
          >
            {/* 縦線 */}
            {names.map((_, i) => {
              const [x1, y1] = pt(i, 0);
              const [x2, y2] = pt(i, depthTotal);
              return <line key={`v${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--text)" strokeWidth={2} />;
            })}

            {/* 上の帯：開く前は幕で覆い、横線は描かない */}
            {topRows
              ? topRows.flatMap((row, k) => row.map((c) => rungLine(c, depthOf(k + 0.5), `t${k}-${c}`, 'var(--text)')))
              : (() => {
                  const [x0, y0] = pt(-0.5, 0);
                  const [x1, y1] = pt(lanes - 0.5, topLen);
                  const [cx, cy] = pt((lanes - 1) / 2, topLen / 2);
                  return (
                    <g>
                      <rect
                        x={Math.min(x0, x1)}
                        y={Math.min(y0, y1)}
                        width={Math.abs(x1 - x0)}
                        height={Math.abs(y1 - y0)}
                        fill="var(--border)"
                        rx={6}
                      />
                      {topLen >= 60 && (
                        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" fontSize={13} fill="var(--muted)">
                          開くまで隠れています
                        </text>
                      )}
                    </g>
                  );
                })()}

            {/* 下の帯：みんなの線 */}
            {together &&
              userRungs.map((r, idx) => {
                const d = topLen + ((r.row + 0.5) / BOTTOM_ROWS) * bottomLen;
                const [mx, my] = pt(r.col + 0.5, d);
                return (
                  <g key={`u${idx}`}>
                    {rungLine(r.col, d, `ul${idx}`, 'var(--accent)')}
                    {r.by && (
                      <text x={mx} y={my - 6} textAnchor="middle" fontSize={11} fill="var(--accent)">
                        {r.by}
                      </text>
                    )}
                  </g>
                );
              })}

            {/* 線を置ける場所（タップ） */}
            {placing &&
              Array.from({ length: BOTTOM_ROWS }, (_, row) =>
                Array.from({ length: Math.max(0, n - 1) }, (_, col) => {
                  const d0 = topLen + (row / BOTTOM_ROWS) * bottomLen;
                  const d1 = topLen + ((row + 1) / BOTTOM_ROWS) * bottomLen;
                  const [ax, ay] = pt(col + 0.5, d0);
                  const [bx, by] = pt(col + 1.5, d1);
                  const ok = canPlaceUserRung(n, userRungs, row, col);
                  const isCursor = focused && cursor.row === row && cursor.col === col;
                  return (
                    <rect
                      key={`h${row}-${col}`}
                      x={Math.min(ax, bx)}
                      y={Math.min(ay, by)}
                      width={Math.abs(bx - ax)}
                      height={Math.abs(by - ay)}
                      fill="transparent"
                      stroke={isCursor ? 'var(--accent)' : 'none'}
                      strokeDasharray="4 3"
                      style={{ cursor: ok ? 'pointer' : 'not-allowed' }}
                      onClick={() => {
                        setCursor({ row, col });
                        placeRung(row, col);
                      }}
                    />
                  );
                }),
              )}

            {/* 辿る線 */}
            {shownPaths.map(({ p, i }) => (
              <polyline
                key={`p${i}`}
                points={p.map(([lane, y]) => pt(lane, depthOf(y)).join(',')).join(' ')}
                fill="none"
                stroke="var(--accent)"
                strokeOpacity={tracing?.who === 'all' ? 0.55 : 1}
                strokeWidth={4}
                strokeLinejoin="round"
                pathLength={1}
                strokeDasharray="1"
                strokeDashoffset={1 - progress}
              />
            ))}

            {/* 両端の名前と当たり */}
            {names.map((name, i) => {
              const [x, y] = pt(i, 0);
              return (
                <text
                  key={`n${i}`}
                  x={rotated ? x - 6 : x}
                  y={rotated ? y : y - 8}
                  textAnchor={rotated ? 'end' : 'middle'}
                  dominantBaseline={rotated ? 'middle' : 'auto'}
                  fontSize={13}
                  fontWeight={700}
                  fill="var(--text)"
                  style={{ cursor: ladder ? 'pointer' : 'default' }}
                  onClick={() => ladder && trace(i)}
                >
                  <title>{name}</title>
                  {labelFor(name, i)}
                </text>
              );
            })}
            {prizes.map((prize, i) => {
              const [x, y] = pt(i, depthTotal);
              return (
                <text
                  key={`z${i}`}
                  x={rotated ? x + 6 : x}
                  y={rotated ? y : y + 18}
                  textAnchor={rotated ? 'start' : 'middle'}
                  dominantBaseline={rotated ? 'middle' : 'auto'}
                  fontSize={12}
                  fill="var(--text)"
                >
                  <title>{prize}</title>
                  {labelFor(prize, i)}
                </text>
              );
            })}
          </svg>

          {(numbersOnly || rotated) && !ladder && (
            <p style={{ margin: '8px 0 0', fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
              人数が多いので、はしごを横向きにしています（左が参加者、右が当たり）。
              {numbersOnly && '名前は番号（①〜）で出し、結果は下の一覧表で名前つきで確かめられます。'}
            </p>
          )}

          {ladder && (
            <>
              <table style={{ marginTop: 16 }}>
                <caption>あみだくじの結果</caption>
                <thead>
                  <tr>
                    {numbersOnly && <th scope="col">番号</th>}
                    <th scope="col">名前</th>
                    {numbersOnly && <th scope="col">着いた番号</th>}
                    <th scope="col">当たり</th>
                  </tr>
                </thead>
                <tbody>
                  {pairs.map((p, i) => (
                    <tr key={i}>
                      {numbersOnly && <td>{circledNumber(i + 1)}</td>}
                      <th scope="row">{p.name}</th>
                      {numbersOnly && <td>{circledNumber(ladder.result[i] + 1)}</td>}
                      <td>{p.prize}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
        {!ladder ? (
          <>
            <button type="button" style={buttonStyle(true)} onClick={open} disabled={!validCount}>
              開く
            </button>
            {placing && userRungs.length > 0 && (
              <>
                <button type="button" style={buttonStyle()} onClick={() => setUserRungs(userRungs.slice(0, -1))}>
                  1本戻す
                </button>
                <button type="button" style={buttonStyle()} onClick={() => setUserRungs([])}>
                  線を全部消す
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <button type="button" style={buttonStyle(true)} onClick={() => trace('all')}>
              全員を一度に辿る
            </button>
            <button type="button" style={buttonStyle()} onClick={copy}>
              {copied ? 'コピーしました' : '結果をコピー'}
            </button>
            <button type="button" style={buttonStyle()} onClick={() => window.print()}>
              印刷
            </button>
            <button type="button" style={buttonStyle()} onClick={again}>
              同じメンバーでもう一度
            </button>
          </>
        )}
      </div>
      {ladder && (
        <p style={{ margin: '8px 0 0', fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
          はしごの上の名前を押すと、その人の線だけを辿ります。
        </p>
      )}
      </div>
    </div>
  );
}
