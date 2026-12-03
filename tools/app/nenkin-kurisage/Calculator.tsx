'use client';

import { useEffect, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  AGE65,
  chartWidth,
  xTickStep,
  BASIC_FULL_AMOUNT,
  MINASHI_FROM,
  MINASHI_UNTIL,
  ageLabel,
  ageMonthAt,
  amountsFor,
  averagePayoutRatio,
  breakEven,
  choiceError,
  cumulativeSeries,
  kakyuLost,
  kuriagePermillePerMonth,
  kurisageMaxAge,
  minashiZougaku,
  monthLabel,
  parseYmd,
  rateLabel,
  readHandoff,
  selectBlock,
  selectableMonths,
  selectableYears,
  startCategory,
  startTable,
  type BreakEven,
  type PensionInput,
  type SelectBlock,
  type StartChoice,
} from '@/lib/nenkin-kurisage';

const yen = (v: number) => `${Math.round(v).toLocaleString('ja-JP')}円`;
const num = (s: string) => Math.max(0, Number(s) || 0);

/** 日本時間の今日（'YYYY-MM-DD'） */
function todayJst(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

const BLOCK_TEXT: Record<SelectBlock, string> = {
  ok: '',
  'before-60': '60歳より前は選べません',
  'gap-65': '66歳になる前は繰下げの申出ができません',
  'over-max': '上限を超えています',
  past: 'いまからは選べません',
  'already-receiving': 'すでに受け取り始めているため選べません',
};

/** GA4 には開始年齢の区分（繰上げ／65歳／繰下げ）だけを送る。金額・生年月日は送らない */
function trackStart(c: StartChoice) {
  const k = startCategory(c);
  if (k === 'kuriage') trackToolUse('nenkin-kurisage', 'select-kuriage');
  else if (k === 'kurisage') trackToolUse('nenkin-kurisage', 'select-kurisage');
  else trackToolUse('nenkin-kurisage', 'select-age65');
}

function beText(be: BreakEven | null): string {
  if (!be) return '—';
  return `${ageLabel(be.ageMonth)}（${monthLabel(be.calendarMonth)}分）`;
}

function StartPicker({
  label,
  birth,
  value,
  onChange,
  disabled,
}: {
  label: string;
  birth: ReturnType<typeof parseYmd>;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const years = birth ? selectableYears(birth) : [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75];
  const y = Math.floor(value / 12);
  const months = birth ? selectableMonths(birth, y) : Array.from({ length: 12 }, (_, i) => i);
  return (
    <div>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>{label}</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <select
          aria-label={`${label}（歳）`}
          value={y}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value) * 12)}
        >
          {years.map((a) => (
            <option key={a} value={a}>
              {a}歳
            </option>
          ))}
        </select>
        <select
          aria-label={`${label}（か月）`}
          value={value % 12}
          disabled={disabled || months.length <= 1}
          onChange={(e) => onChange(y * 12 + Number(e.target.value))}
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {m}か月
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** 累計受取額のグラフ（65歳受給と選んだ開始の2本。色だけに頼らず線の形も変える） */
function CumulativeChart({
  input,
  choice,
  be,
}: {
  input: PensionInput;
  choice: StartChoice;
  be: BreakEven | null;
}) {
  const fromAge = 60 * 12;
  const toAge = Math.max(90 * 12, be ? be.ageMonth + 36 : 0);
  const base = cumulativeSeries(input, { basic: AGE65, kosei: AGE65 }, fromAge, toAge, 3);
  const mine = cumulativeSeries(input, choice, fromAge, toAge, 3);
  const maxY = Math.max(1, ...base.map((p) => p.total), ...mine.map((p) => p.total));
  // viewBox の幅を実際の表示幅に合わせ、文字を実寸の 12〜13px で描く。
  // 640 固定だと 375px 幅のスマホで縮尺 0.36 になり、目盛りが約4pxになっていた（#582 レビュー）
  const wrapRef = useRef<HTMLElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setW(chartWidth(el.clientWidth));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = Math.round((W * 10) / 16);
  const L = 56;
  const R = 12;
  const T = 12;
  const B = 36;
  const x = (a: number) => L + ((a - fromAge) / (toAge - fromAge)) * (W - L - R);
  const yy = (v: number) => T + (1 - v / maxY) * (H - T - B);
  const path = (pts: { ageMonth: number; total: number }[]) =>
    pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.ageMonth).toFixed(1)},${yy(p.total).toFixed(1)}`).join(' ');
  const ticks: number[] = [];
  for (let a = 60; a * 12 <= toAge; a += xTickStep(W)) ticks.push(a);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => r * maxY);
  return (
    <figure ref={wrapRef} style={{ margin: '12px 0' }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="累計受取額のグラフ。65歳から受け取る場合と、選んだ開始年齢の場合"
        width={W}
        height={H}
        style={{ display: 'block', width: '100%', height: 'auto' }}
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={yy(v)} y2={yy(v)} stroke="var(--border)" strokeWidth={1} />
            <text x={L - 6} y={yy(v) + 4} textAnchor="end" fontSize={12} fill="var(--muted)">
              {Math.round(v / 10_000).toLocaleString('ja-JP')}万
            </text>
          </g>
        ))}
        {ticks.map((a) => (
          <text key={a} x={x(a * 12)} y={H - 12} textAnchor="middle" fontSize={12} fill="var(--muted)">
            {a}歳
          </text>
        ))}
        <path d={path(base)} fill="none" stroke="var(--muted)" strokeWidth={2.5} strokeDasharray="7 5" />
        <path d={path(mine)} fill="none" stroke="var(--accent)" strokeWidth={3} />
        {be && (
          <g>
            <line
              x1={x(be.ageMonth)}
              x2={x(be.ageMonth)}
              y1={T}
              y2={H - B}
              stroke="var(--text)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />
            <text
              x={x(be.ageMonth) + (x(be.ageMonth) > W - 90 ? -4 : 4)}
              y={T + 14}
              textAnchor={x(be.ageMonth) > W - 90 ? 'end' : 'start'}
              fontSize={13}
              fill="var(--text)"
            >
              {ageLabel(be.ageMonth)}
            </text>
          </g>
        )}
      </svg>
      <figcaption style={{ fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
        実線：選んだ開始年齢（{ageLabel(choice.basic)}
        {choice.kosei !== choice.basic ? `・厚生 ${ageLabel(choice.kosei)}` : ''}）／ 破線：65歳から受け取る場合。
        縦の点線が損益分岐の年齢です（額面）。
      </figcaption>
    </figure>
  );
}

export default function Calculator() {
  const [birthStr, setBirthStr] = useState('');
  const [basic, setBasic] = useState('');
  const [kosei, setKosei] = useState('');
  const [baseDate, setBaseDate] = useState('');
  const [basicStart, setBasicStart] = useState(AGE65);
  const [separate, setSeparate] = useState(false);
  const [koseiStart, setKoseiStart] = useState(AGE65);
  const [alreadyReceiving, setAlreadyReceiving] = useState(false);
  const [kakyu, setKakyu] = useState('');
  const [spouseBirthStr, setSpouseBirthStr] = useState('');
  const [stopped, setStopped] = useState('');
  const [retireAge, setRetireAge] = useState('');
  const [claimAge, setClaimAge] = useState(72 * 12);
  const [handedOff, setHandedOff] = useState(false);

  // 計算基準日は「開いた日」。サーバ描画と食い違わないようマウント後に入れる。
  // 在職老齢年金 計算機からの受け渡しも、ここで読んで即削除する（URL には載せない）
  useEffect(() => {
    setBaseDate(todayJst());
    try {
      const h = readHandoff(window.sessionStorage);
      if (h) {
        setStopped(String(h.stoppedMonthly));
        if (h.koseiYearly) setKosei(String(h.koseiYearly));
        if (h.basicYearly) setBasic(String(h.basicYearly));
        setHandedOff(true);
      }
    } catch {
      // sessionStorage が使えない環境では何もしない
    }
  }, []);

  const birth = parseYmd(birthStr);
  const base = parseYmd(baseDate) ?? parseYmd(todayJst())!;
  const spouseBirth = parseYmd(spouseBirthStr);

  const choice: StartChoice = { basic: basicStart, kosei: separate ? koseiStart : basicStart };
  const choiceErr = choiceError(choice);

  const input: PensionInput | null =
    birth && num(basic) + num(kosei) > 0
      ? {
          birth,
          basicYearly: num(basic),
          koseiYearly: num(kosei),
          kakyuYearly: num(kakyu),
          spouseBirth,
          stoppedMonthly: num(stopped),
          retireAge: retireAge ? Number(retireAge) : null,
        }
      : null;

  const ctx = birth ? { birth, base, alreadyReceiving } : null;

  // 生年月日で上限が変わったら、選んでいた開始年齢を上限に寄せる
  const maxAge = birth ? kurisageMaxAge(birth) : 75 * 12;
  const clamp = (v: number) => {
    let s = Math.min(v, maxAge);
    if (s > AGE65 && s < 66 * 12) s = AGE65;
    return s;
  };

  const result = (() => {
    if (!input || !ctx || choiceErr) return null;
    const c = { basic: clamp(choice.basic), kosei: clamp(choice.kosei) };
    return {
      c,
      amounts: amountsFor(input, c),
      be: breakEven(input, c),
      beNoKakyu: num(kakyu) > 0 ? breakEven(input, c, { kakyu: false }) : null,
      lost: kakyuLost(input, c),
      table: startTable(input, ctx),
      blocks: [selectBlock(c.basic, ctx), selectBlock(c.kosei, ctx)],
      payout: c.kosei > AGE65 && num(stopped) > 0 ? averagePayoutRatio(input, c.kosei) : null,
    };
  })();

  const onBasicStart = (v: number) => {
    setBasicStart(v);
    trackStart({ ...choice, basic: v, kosei: separate ? choice.kosei : v });
  };
  const onKoseiStart = (v: number) => {
    setKoseiStart(v);
    trackStart({ ...choice, kosei: v });
  };

  const ageNow = birth ? ageMonthAt(birth, base) : null;
  const minashi = input && claimAge >= MINASHI_FROM ? minashiZougaku(input, claimAge) : null;
  const choiceIsLate = result && (result.c.basic >= MINASHI_FROM || result.c.kosei >= MINASHI_FROM);

  return (
    <div className="card">
      <div style={{ display: 'grid', gap: 14 }}>
        <label>
          生年月日
          <input type="date" value={birthStr} onChange={(e) => setBirthStr(e.target.value)} min="1940-01-01" />
          {birth && (
            <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
              繰上げの減額率は<strong>月{kuriagePermillePerMonth(birth) / 10}%</strong>、繰下げの上限は
              <strong>{kurisageMaxAge(birth) / 12}歳</strong>（最大{rateLabel((kurisageMaxAge(birth) - AGE65) * 7)}）です
              {ageNow !== null && `。計算基準日の時点で ${ageLabel(Math.max(0, ageNow))}`}
            </span>
          )}
        </label>

        <label>
          65歳時点の老齢基礎年金（年額・円）
          <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
            ねんきん定期便の「老齢基礎年金」の欄
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={10000}
            value={basic}
            onChange={(e) => setBasic(e.target.value)}
          />
          <button
            type="button"
            style={{ marginTop: 6, width: 'auto' }}
            onClick={() => {
              setBasic(String(BASIC_FULL_AMOUNT.yearly));
              trackToolUse('nenkin-kurisage', 'basic-full');
            }}
          >
            満額の目安を入れる（{BASIC_FULL_AMOUNT.fiscalYear} {yen(BASIC_FULL_AMOUNT.yearly)}）
          </button>
        </label>

        <label>
          65歳時点の老齢厚生年金（年額・円）
          <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
            定期便の「老齢厚生年金」の欄。加給年金は含めない。自営業などで無ければ 0
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={10000}
            value={kosei}
            onChange={(e) => setKosei(e.target.value)}
          />
        </label>

        <StartPicker
          label={separate ? '受け取り開始（老齢基礎年金）' : '受け取り開始'}
          birth={birth}
          value={clamp(basicStart)}
          onChange={onBasicStart}
        />
        <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={!separate}
            onChange={(e) => {
              setSeparate(!e.target.checked);
              setKoseiStart(AGE65);
            }}
            style={{ width: 'auto' }}
          />
          老齢厚生年金も同じ年齢から受け取る
        </label>
        {separate && (
          <StartPicker
            label="受け取り開始（老齢厚生年金）"
            birth={birth}
            value={clamp(koseiStart)}
            onChange={onKoseiStart}
          />
        )}
        {choiceErr && <div className="note">{choiceErr}</div>}

        <details>
          <summary>加給年金・在職老齢年金・計算基準日（任意）</summary>
          <div style={{ display: 'grid', gap: 14, marginTop: 12 }}>
            <label>
              加給年金（年額・円）
              <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                厚生年金20年以上で、年下の配偶者（65歳未満）がいる場合。定期便・ねんきんネットで確認
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={10000}
                value={kakyu}
                onChange={(e) => setKakyu(e.target.value)}
              />
            </label>
            <label>
              配偶者の生年月日
              <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                入れると、加給年金を配偶者が65歳になる月の分までで打ち切ります
              </span>
              <input type="date" value={spouseBirthStr} onChange={(e) => setSpouseBirthStr(e.target.value)} />
            </label>
            <label>
              在職で止まる老齢厚生年金（月額・円）
              <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                65歳以後も働いて、在職老齢年金で止まる額。待っている間もずっと同じ額が止まるとして計算します
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                value={stopped}
                onChange={(e) => setStopped(e.target.value)}
              />
              {handedOff && (
                <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                  在職老齢年金 計算機の結果を入れました（このブラウザのタブの中だけで受け渡し、どこにも送っていません）
                </span>
              )}
            </label>
            <label>
              退職する年齢
              <select value={retireAge} onChange={(e) => setRetireAge(e.target.value)}>
                <option value="">受け取り始めた後も働き続ける</option>
                {Array.from({ length: 16 }, (_, i) => 65 + i).map((a) => (
                  <option key={a} value={a}>
                    {a}歳0か月で退職（翌月分から止まらない）
                  </option>
                ))}
              </select>
            </label>
            <label>
              計算基準日
              <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                既定は今日（日本時間）。この日より前の開始年齢は「いまからは選べません」になります
              </span>
              <input type="date" value={baseDate} onChange={(e) => setBaseDate(e.target.value)} />
            </label>
            <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={alreadyReceiving}
                onChange={(e) => setAlreadyReceiving(e.target.checked)}
                style={{ width: 'auto' }}
              />
              すでに年金を受け取り始めている（繰下げはできません）
            </label>
          </div>
        </details>
      </div>

      {!input && (
        <p className="hint" style={{ marginTop: 18 }}>
          生年月日と、65歳時点の年金額（基礎・厚生の少なくとも一方）を入れると計算します。
        </p>
      )}

      {result && input && (
        <>
          <div className="panel" style={{ marginTop: 18, lineHeight: 1.8 }}>
            {result.c.basic === AGE65 && result.c.kosei === AGE65 ? (
              <>
                65歳0か月から受け取ると、月額は <strong>{yen(result.amounts.totalMonthly)}</strong>
                （年額 {yen(result.amounts.totalYearly)}）です。開始年齢を変えると、65歳受給と比べた損益分岐を出します。
              </>
            ) : (
              <>
                {result.c.basic === result.c.kosei
                  ? `${ageLabel(result.c.basic)}から受け取ると`
                  : `基礎を${ageLabel(result.c.basic)}・厚生を${ageLabel(result.c.kosei)}から受け取ると`}
                、月額は <strong>{yen(result.amounts.totalMonthly)}</strong>（65歳より{' '}
                {rateLabel(result.amounts.totalRatePermille)}）。
                {result.be ? (
                  <strong>
                    {ageLabel(result.be.ageMonth)}（{monthLabel(result.be.calendarMonth)}分）まで受け取ると、
                    {result.be.overtaker === 'choice'
                      ? '65歳から受け取るより'
                      : `65歳から受け取るほうが${ageLabel(result.c.basic)}から受け取るより`}
                    累計で多くなります。
                  </strong>
                ) : (
                  '120歳までに累計が逆転しません。'
                )}
              </>
            )}
            {result.blocks.some((b) => b !== 'ok') && (
              <div style={{ color: '#b45309', fontSize: 'var(--fs-sm)' }}>
                ※ この開始年齢は{BLOCK_TEXT[result.blocks.find((b) => b !== 'ok')!]}（比べるための参考の計算です）
              </div>
            )}
          </div>

          <CumulativeChart input={input} choice={result.c} be={result.be} />

          <h3 style={{ marginTop: 22 }}>開始年齢ごとの額と損益分岐（基礎・厚生とも同じ年齢）</h3>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>開始</th>
                  <th>増減率</th>
                  <th>月額（年額）</th>
                  <th>損益分岐</th>
                </tr>
              </thead>
              <tbody>
                {result.table.map((r) => (
                  <tr key={r.age} style={r.block !== 'ok' ? { color: 'var(--muted)' } : undefined}>
                    <td style={{ textAlign: 'left' }}>
                      <span style={{ whiteSpace: 'nowrap' }}>{r.age}歳</span>
                      {r.block !== 'ok' && (
                        <span style={{ display: 'block', fontSize: 'var(--fs-xs)' }}>{BLOCK_TEXT[r.block]}</span>
                      )}
                    </td>
                    <td>{rateLabel(r.amounts.totalRatePermille)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {yen(r.amounts.totalMonthly)}
                      <span style={{ display: 'block', fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
                        {yen(r.amounts.totalYearly)}
                      </span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.age === 65 ? (
                        '（基準）'
                      ) : r.breakEven ? (
                        <>
                          {ageLabel(r.breakEven.ageMonth)}
                          <span style={{ display: 'block', fontSize: 'var(--fs-xs)', color: 'var(--muted)' }}>
                            {monthLabel(r.breakEven.calendarMonth)}分
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint" style={{ marginTop: 8 }}>
            損益分岐は「その月の分まで受け取ると、後から受け取り始めた側の累計が先の側を超える」最初の年齢（額面）です。
            繰上げの行は「65歳から受け取るほうが超える」年齢です。加給年金・在職停止を入れたときはそれも反映しています。
          </p>

          {(num(kakyu) > 0 || num(stopped) > 0) && (
            <>
              <h3 style={{ marginTop: 22 }}>繰り下げても増えない分</h3>
              {num(kakyu) > 0 && (
                <p>
                  {result.lost.months > 0 ? (
                    <>
                      厚生年金を繰り下げると、待っている {ageLabel(result.lost.months).replace('歳', '年')}の間、
                      加給年金 <strong>{yen(result.lost.amount)}</strong> も受け取れず、増額もされません。
                      加給年金を入れない場合の損益分岐は {beText(result.beNoKakyu)}、入れた場合は{' '}
                      <strong>{beText(result.be)}</strong> です。
                    </>
                  ) : (
                    <>老齢厚生年金を65歳から受け取るので、加給年金は減りません（基礎年金だけの繰下げは加給年金に影響しません）。</>
                  )}
                </p>
              )}
              {num(stopped) > 0 && (
                <p>
                  在職老齢年金で止まっている分は<strong>増額の対象になりません</strong>。止まるのは老齢厚生年金だけで、
                  老齢基礎年金からは引きません。
                  {result.payout !== null && (
                    <>
                      {' '}
                      待っている間の平均支給率は <strong>{(result.payout * 100).toFixed(1)}%</strong>
                      で、繰下げの増額は「65歳時点の老齢厚生年金 × 平均支給率」に対してかかります。
                    </>
                  )}{' '}
                  受け取り始めた後も働いていれば、本来の額の部分は引き続き止まります（繰下げで増えた分は止まりません）。
                  老齢厚生年金が全部止まる月は、加給年金も止まります。
                </p>
              )}
            </>
          )}

          {(choiceIsLate || (ageNow !== null && ageNow >= MINASHI_FROM)) && (
            <>
              <h3 style={{ marginTop: 22 }}>70歳以後に、さかのぼって受け取ると（特例的な繰下げみなし増額）</h3>
              <label>
                請求する年齢
                <select value={claimAge} onChange={(e) => setClaimAge(Number(e.target.value))}>
                  {Array.from({ length: 10 }, (_, i) => (71 + i) * 12).map((a) => (
                    <option key={a} value={a}>
                      {a / 12}歳0か月
                    </option>
                  ))}
                </select>
              </label>
              {minashi &&
                (minashi.eligible ? (
                  <p>
                    {ageLabel(claimAge)}で繰下げをやめて65歳からの年金をさかのぼって請求すると、
                    <strong>{ageLabel(minashi.deemedAgeMonth!)}で繰下げの申出をしたとみなして</strong>
                    {rateLabel(minashi.ratePermille!)} 増額され、5年分 <strong>{yen(minashi.lumpSum!)}</strong>{' '}
                    を一括で受け取ります。その後の年額は {yen(minashi.yearlyAfter!)} です（在職停止・加給年金は含めていません）。
                  </p>
                ) : (
                  <p>{minashi.reason}</p>
                ))}
              <p className="hint">
                {MINASHI_UNTIL / 12}歳以後の請求と、請求の5年前より前から障害年金・遺族年金を受け取る権利がある場合は対象外です。
                一括で受け取る分は過去の年分の所得になるため、税・保険料がさかのぼって変わることがあります。
              </p>
            </>
          )}
        </>
      )}

      <div className="note" style={{ lineHeight: 1.7 }}>
        <strong>
          この計算は目安です。実際の見込額と、繰上げ・繰下げができるかは、ねんきんネットや年金事務所でご確認ください。
        </strong>
        <ul style={{ margin: '8px 0 0', paddingLeft: '1.2em' }}>
          <li>繰上げは請求後に取り消せません。基礎年金と厚生年金は同時に繰り上げます</li>
          <li>繰り上げると、障害年金（事後重症）・寡婦年金を受け取れなくなり、国民年金の任意加入・追納もできなくなります</li>
          <li>繰り上げると iDeCo に加入できなくなります</li>
          <li>65歳になるまでは、雇用保険の基本手当（失業給付）を受けている間、老齢厚生年金が止まります</li>
          <li>繰下げで増えた分（繰下げ加算額）は、遺族厚生年金の額には反映されません</li>
          <li>繰下げの申出は本人だけができ、亡くなった後に遺族が代わりにすることはできません</li>
          <li>基礎年金を繰り下げると、待っている間は振替加算も受け取れず、増額もされません</li>
          <li>特別支給の老齢厚生年金（65歳前）は繰下げ制度がないので、受給開始年齢になったら請求してください</li>
        </ul>
      </div>
    </div>
  );
}
