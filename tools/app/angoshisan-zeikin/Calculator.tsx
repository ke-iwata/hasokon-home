'use client';

import { trackToolUse } from '@/lib/analytics';
import { useState } from 'react';
import { ToolLink } from '@/app/PublicToolLink';
import { isPublicTool } from '@/lib/registry';
import { parseYenInput } from '@/lib/shotokuzei-keisan';
import {
  MAX_COINS,
  MAX_ROWS,
  METHOD_LABEL,
  SEPARATE_TAX_CHECKED_AT,
  SEPARATE_TAX_START_YEAR,
  SEPARATE_TAX_STATUS,
  TRADE_KIND_LABEL,
  cryptoIncome,
  extraTax,
  formatQty,
  separateTaxEstimate,
  type AgeBand,
  type CoinError,
  type CoinInput,
  type Method,
  type TradeKind,
} from '@/lib/angoshisan-zeikin';

const SLUG = 'angoshisan-zeikin';
const fmtYen = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;
const signedYen = (yen: number) => (yen < 0 ? `△${fmtYen(-yen)}` : fmtYen(yen));
const pct = (r: number) => `${(Math.round(r * 1000) / 10).toFixed(1)}%`;
/** '2026-12-24' → '2026年12月24日' */
const jaDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}年${m}月${d}日`;
};

/** 公開前かもしれないツールへのリンク。public ならリンク、そうでなければ文字だけ */
function MaybeToolLink({ slug, children }: { slug: string; children: React.ReactNode }) {
  return isPublicTool(slug) ? <ToolLink slug={slug}>{children}</ToolLink> : <>{children}</>;
}

/** 「−30万」「△120,000」のような赤字も読む円の欄 */
function parseSignedYen(raw: string): number | null {
  const s = raw.trim();
  const neg = /^[-−ー△▲]/.test(s);
  const v = parseYenInput(neg ? s.slice(1) : s);
  return v === null ? null : neg ? -v : v;
}

function YenInput({
  id,
  label,
  value,
  onChange,
  hint,
  signed,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
  signed?: boolean;
}) {
  const invalid = (signed ? parseSignedYen(value) : parseYenInput(value)) === null;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder="0"
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => trackToolUse(SLUG, `input-${id.replace(/-\d+/g, '')}`)}
      />
      {invalid && <p className="hint">数字で入れてください（「30万」「1,234,567」も読めます）。</p>}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="field" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ width: 'auto', marginTop: 3 }} />
      <span>{children}</span>
    </label>
  );
}

// ---------------------------------------------------------------- 取引の下書き（文字列のまま持つ）

interface TradeDraft {
  date: string;
  kind: TradeKind;
  qty: string;
  yen: string;
  fee: string;
  receiveCoin: string;
  receiveQty: string;
}
interface CoinDraft {
  name: string;
  openingQty: string;
  openingCost: string;
  trades: TradeDraft[];
}

const emptyTrade = (kind: TradeKind = 'buy'): TradeDraft => ({ date: '', kind, qty: '', yen: '', fee: '', receiveCoin: '', receiveQty: '' });
const emptyCoin = (name = ''): CoinDraft => ({ name, openingQty: '', openingCost: '', trades: [emptyTrade('buy'), emptyTrade('sell')] });

const YEN_LABEL: Record<TradeKind, string> = {
  buy: '支払った代金（円）',
  sell: '受け取った代金（円）',
  exchange: '受け取った暗号資産の時価（円）',
  pay: '商品・サービスの価額（円）',
};

function errorText(e: CoinError): string {
  switch (e.kind) {
    case 'badQty':
      return e.row < 0 ? '年初の数量が読めません（小数8桁まで）' : `${e.row + 1}行目の数量が読めません（小数8桁まで）`;
    case 'oversell':
      return `${e.row + 1}行目（${e.date || '日付なし'}）で、その時点で持っている数量より多く手放しています。日付・数量・年初の残高を確かめてください`;
    case 'tooManyRows':
      return `取引は1銘柄${MAX_ROWS}行までです。超えた分は計算に入れていません`;
    case 'noReceiveCoin':
      return `${e.row + 1}行目の交換で、受け取った暗号資産の名前が空です`;
    case 'duplicateName':
      return 'この銘柄の名前は、ほかの銘柄と同じです。銘柄ごとに別の名前にしてください';
    case 'selfExchange':
      return `${e.row + 1}行目の交換で、受け取った暗号資産が同じ名前です`;
  }
}

const INCOME_TAX_ANSWER = {
  required: '所得税の確定申告が必要です',
  notRequired: '所得税の確定申告は不要です',
  notRequiredButRefund: '所得税の確定申告の義務はありませんが、還付申告をするなら暗号資産の所得も含めて申告します',
} as const;

export default function Calculator() {
  // ---- 他の所得
  const [salary, setSalary] = useState('500万');
  const [pension, setPension] = useState('');
  const [age, setAge] = useState<AgeBand>('under40');
  const [otherIncome, setOtherIncome] = useState('');
  const [siAuto, setSiAuto] = useState(true);
  const [si, setSi] = useState('');
  const [otherDeductions, setOtherDeductions] = useState('');
  const [yearEndAdjusted, setYearEndAdjusted] = useState(true);
  const [filingForRefund, setFilingForRefund] = useState(false);
  // ---- 暗号資産
  const [mode, setMode] = useState<'direct' | 'trades'>('direct');
  const [direct, setDirect] = useState('30万');
  const [method, setMethod] = useState<Method>('total');
  const [coins, setCoins] = useState<CoinDraft[]>([emptyCoin('ビットコイン')]);
  const [otherZatsu, setOtherZatsu] = useState('');

  const yen = (s: string) => parseYenInput(s) ?? 0;

  const coinInputs: CoinInput[] = coins.map((c) => ({
    name: c.name || '（名前なし）',
    openingQty: c.openingQty,
    openingCost: yen(c.openingCost),
    trades: c.trades.map((t) => ({
      date: t.date,
      kind: t.kind,
      qty: t.qty,
      yen: yen(t.yen),
      fee: yen(t.fee),
      receiveCoin: t.receiveCoin,
      receiveQty: t.receiveQty,
    })),
  }));
  const ci = cryptoIncome(coinInputs, method);
  const crypto = mode === 'direct' ? (parseSignedYen(direct) ?? 0) : ci.income;

  const r = extraTax(
    {
      salary: yen(salary),
      pension: yen(pension),
      age,
      otherIncome: yen(otherIncome),
      otherZatsu: yen(otherZatsu),
      socialInsurance: siAuto ? null : yen(si),
      otherDeductions: yen(otherDeductions),
      yearEndAdjusted,
      filingForRefund,
    },
    crypto,
  );
  const sep = separateTaxEstimate(crypto);
  // 取引の入力に誤りがあるときは、結果を言い切らない（誤りの文言は銘柄の欄の下にあり、スマホでは結果から離れている）
  const inputError = mode === 'trades' && ci.hasError;
  const errorCoins = ci.coins
    .filter((c) => c.errors.length > 0)
    .map((c) => c.name)
    .join('・');

  const updateCoin = (i: number, f: (c: CoinDraft) => CoinDraft) => setCoins((prev) => prev.map((c, j) => (j === i ? f(c) : c)));
  const updateTrade = (i: number, k: number, patch: Partial<TradeDraft>) =>
    updateCoin(i, (c) => ({ ...c, trades: c.trades.map((t, j) => (j === k ? { ...t, ...patch } : t)) }));

  return (
    <div className="card">
      <h2 style={{ fontSize: 'var(--fs-md)', marginTop: 0 }}>1. ほかの所得（2026年）</h2>
      <YenInput id="salary" label="給与の収入（年額・額面）" value={salary} onChange={setSalary} hint="源泉徴収票の「支払金額」。無ければ0" />
      <YenInput id="pension" label="公的年金等の収入（年額）" value={pension} onChange={setPension} />
      <div className="field">
        <label htmlFor="age">2026年12月31日の年齢</label>
        <select
          id="age"
          value={age}
          onChange={(e) => {
            setAge(e.target.value as AgeBand);
            trackToolUse(SLUG, 'select-age');
          }}
        >
          <option value="under40">40歳未満</option>
          <option value="40to64">40〜64歳</option>
          <option value="over65">65歳以上</option>
        </select>
      </div>
      <details style={{ marginTop: 8 }}>
        <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>そのほかの所得・所得控除（任意）</summary>
        <YenInput id="otherIncome" label="その他の所得（事業所得・不動産所得など。経費を引いた後）" value={otherIncome} onChange={setOtherIncome} />
        <Checkbox checked={siAuto} onChange={setSiAuto}>
          社会保険料は給与から概算する（協会けんぽ・厚生年金・雇用保険）
        </Checkbox>
        {!siAuto && (
          <YenInput
            id="si"
            label="社会保険料（年額）"
            value={si}
            onChange={setSi}
            hint="源泉徴収票の「社会保険料等の金額」と、自分で払った国民年金・国民健康保険の合計"
          />
        )}
        <YenInput
          id="otherDeductions"
          label="そのほかの所得控除の合計（生命保険料・扶養・iDeCo など）"
          value={otherDeductions}
          onChange={setOtherDeductions}
          hint="基礎控除と社会保険料控除は自動で入ります。所得税と住民税の両方から同じ額を引く近似です"
        />
        <Checkbox checked={yearEndAdjusted} onChange={setYearEndAdjusted}>
          給与は1か所からで、年末調整を受けた
        </Checkbox>
        <Checkbox checked={filingForRefund} onChange={setFilingForRefund}>
          医療費控除・ふるさと納税（6団体以上）などで確定申告をする
        </Checkbox>
      </details>

      <h2 style={{ fontSize: 'var(--fs-md)' }}>2. 暗号資産の所得</h2>
      <div className="field" role="radiogroup" aria-label="暗号資産の所得の出し方">
        {(
          [
            ['direct', 'A. 所得をそのまま入れる'],
            ['trades', 'B. 取引を入れて計算する'],
          ] as const
        ).map(([v, l]) => (
          <label key={v} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input
              type="radio"
              name="mode"
              checked={mode === v}
              onChange={() => {
                setMode(v);
                trackToolUse(SLUG, `mode-${v}`);
              }}
              style={{ width: 'auto' }}
            />
            {l}
          </label>
        ))}
      </div>

      {mode === 'direct' ? (
        <YenInput
          id="direct"
          label="暗号資産の雑所得（売却額などの収入 − 取得価額 − 手数料）"
          value={direct}
          onChange={setDirect}
          signed
          hint="損益計算サービスや国税庁の「暗号資産の計算書」で出した額。赤字は「−30万」のように入れます"
        />
      ) : (
        <>
          <div className="field">
            <label htmlFor="method">取得価額の計算方法</label>
            <select
              id="method"
              value={method}
              onChange={(e) => {
                setMethod(e.target.value as Method);
                trackToolUse(SLUG, 'select-method');
              }}
            >
              <option value="total">総平均法（届出をしていなければこちら）</option>
              <option value="moving">移動平均法（届出をした人）</option>
            </select>
          </div>
          {coins.map((c, i) => {
            const res = ci.coins[i];
            return (
              <div key={i} className="panel" style={{ marginTop: 12, padding: '8px 12px' }}>
                <div className="field">
                  <label htmlFor={`coin-name-${i}`}>銘柄の名前</label>
                  <input id={`coin-name-${i}`} type="text" value={c.name} onChange={(e) => updateCoin(i, (x) => ({ ...x, name: e.target.value }))} />
                </div>
                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)' }}>前年から持ち越した分（年初の残高）</summary>
                  <div className="field">
                    <label htmlFor={`opening-qty-${i}`}>年初の数量</label>
                    <input
                      id={`opening-qty-${i}`}
                      type="text"
                      inputMode="decimal"
                      value={c.openingQty}
                      placeholder="0"
                      onChange={(e) => updateCoin(i, (x) => ({ ...x, openingQty: e.target.value }))}
                    />
                  </div>
                  <YenInput
                    id={`opening-cost-${i}`}
                    label="年初の取得価額（前年の計算書の年末残高の金額）"
                    value={c.openingCost}
                    onChange={(v) => updateCoin(i, (x) => ({ ...x, openingCost: v }))}
                  />
                </details>
                {c.trades.map((t, k) => (
                  <fieldset key={k} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '4px 10px 8px', marginTop: 8 }}>
                    <legend style={{ fontSize: 'var(--fs-sm)' }}>取引 {k + 1}</legend>
                    <div className="field">
                      <label htmlFor={`kind-${i}-${k}`}>種類</label>
                      <select id={`kind-${i}-${k}`} value={t.kind} onChange={(e) => updateTrade(i, k, { kind: e.target.value as TradeKind })}>
                        {(Object.keys(TRADE_KIND_LABEL) as TradeKind[]).map((kd) => (
                          <option key={kd} value={kd}>
                            {TRADE_KIND_LABEL[kd]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor={`date-${i}-${k}`}>日付</label>
                      <input
                        id={`date-${i}-${k}`}
                        type="date"
                        min="2026-01-01"
                        max="2026-12-31"
                        value={t.date}
                        onChange={(e) => updateTrade(i, k, { date: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`qty-${i}-${k}`}>数量（{t.kind === 'buy' ? '買った' : '手放した'}数量。小数8桁まで）</label>
                      <input
                        id={`qty-${i}-${k}`}
                        type="text"
                        inputMode="decimal"
                        value={t.qty}
                        placeholder="0"
                        onChange={(e) => updateTrade(i, k, { qty: e.target.value })}
                      />
                    </div>
                    <YenInput id={`yen-${i}-${k}`} label={YEN_LABEL[t.kind]} value={t.yen} onChange={(v) => updateTrade(i, k, { yen: v })} />
                    <YenInput
                      id={`fee-${i}-${k}`}
                      label={t.kind === 'buy' ? '手数料（円。取得価額に含めます）' : '手数料（円。必要経費として引きます）'}
                      value={t.fee}
                      onChange={(v) => updateTrade(i, k, { fee: v })}
                    />
                    {t.kind === 'exchange' && (
                      <>
                        <div className="field">
                          <label htmlFor={`recv-${i}-${k}`}>受け取った暗号資産の名前</label>
                          <input id={`recv-${i}-${k}`} type="text" value={t.receiveCoin} onChange={(e) => updateTrade(i, k, { receiveCoin: e.target.value })} />
                        </div>
                        <div className="field">
                          <label htmlFor={`recvq-${i}-${k}`}>受け取った数量</label>
                          <input
                            id={`recvq-${i}-${k}`}
                            type="text"
                            inputMode="decimal"
                            value={t.receiveQty}
                            placeholder="0"
                            onChange={(e) => updateTrade(i, k, { receiveQty: e.target.value })}
                          />
                        </div>
                        <p className="hint">受け取った側の取得価額にも同じ時価が入ります（同じ名前の銘柄が無ければ自動で足します）。</p>
                      </>
                    )}
                    <button
                      type="button"
                      style={{ minHeight: 44 }}
                      onClick={() => updateCoin(i, (x) => ({ ...x, trades: x.trades.filter((_, j) => j !== k) }))}
                    >
                      この取引を消す
                    </button>
                  </fieldset>
                ))}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                  <button
                    type="button"
                    style={{ minHeight: 44 }}
                    disabled={c.trades.length >= MAX_ROWS}
                    onClick={() => {
                      updateCoin(i, (x) => ({ ...x, trades: [...x.trades, emptyTrade('sell')] }));
                      trackToolUse(SLUG, 'add-trade');
                    }}
                  >
                    取引を足す
                  </button>
                  {coins.length > 1 && (
                    <button type="button" style={{ minHeight: 44 }} onClick={() => setCoins((prev) => prev.filter((_, j) => j !== i))}>
                      この銘柄を消す
                    </button>
                  )}
                </div>
                {res?.errors.map((e, n) => (
                  <p key={n} className="hint" role="alert">
                    {errorText(e)}
                  </p>
                ))}
              </div>
            );
          })}
          {coins.length < MAX_COINS && (
            <button type="button" style={{ marginTop: 8, minHeight: 44 }} onClick={() => setCoins((prev) => [...prev, emptyCoin('')])}>
              銘柄を足す
            </button>
          )}
        </>
      )}

      <YenInput
        id="otherZatsu"
        label="ほかの雑所得（副業の原稿料など。経費を引いた後・任意）"
        value={otherZatsu}
        onChange={setOtherZatsu}
        hint="暗号資産と同じ雑所得の中で合計します（赤字はこの中でだけ相殺されます）"
      />

      <h2 style={{ fontSize: 'var(--fs-md)' }}>3. 結果</h2>
      <div className="panel" aria-live="polite" style={{ padding: '8px 12px' }}>
        {inputError && (
          <p role="alert" style={{ margin: '0 0 6px', fontWeight: 600 }}>
            取引の入力に誤りがあります（{errorCoins}）。上の取引の欄を直すまで、この結果は正しくありません。
          </p>
        )}
        <strong style={{ fontSize: 'var(--fs-lg)' }}>
          {inputError
            ? '入力を確かめてください'
            : r.total > 0
              ? `税金はおよそ ${fmtYen(r.total)} 増えます`
              : r.total < 0
                ? `税金はおよそ ${fmtYen(-r.total)} 減ります`
                : r.loss
                  ? '税金は増えません（暗号資産は赤字）'
                  : '税金は増えません'}
        </strong>
        {!inputError && (
          <>
            <ul style={{ margin: '6px 0 0', paddingLeft: '1.2em' }}>
              <li>所得税：{signedYen(r.incomeTax)}</li>
              <li>復興特別所得税：{signedYen(r.reconstruction)}</li>
              <li>住民税（令和9年度＝2027年6月から）：{signedYen(r.resident)}</li>
            </ul>
            {r.effectiveRate !== null && (
              <p className="hint" style={{ margin: '4px 0 0' }}>
                暗号資産の所得 {fmtYen(r.cryptoIncome)} に対する上乗せ率：{pct(r.effectiveRate)}
              </p>
            )}
          </>
        )}
      </div>

      {r.loss && !inputError && (
        <p className="hint">
          令和8年分は、暗号資産の赤字は雑所得の中でしか相殺できず、給与などほかの所得とは相殺できません。翌年に繰り越すこともできません。
          {r.pensionOffsetIgnored && ' 公的年金等の雑所得とも相殺されますが、この計算には入れていません（実際は税が少し減ることがあります）。'}
        </p>
      )}
      {r.residentCapped && <p className="hint">所得が1億円を超えるので、住民税は1億円で丸めて計算しています。</p>}
      {r.socialInsuranceEstimated && r.socialInsurance > 0 && <p className="hint">社会保険料は給与から {fmtYen(r.socialInsurance)} と概算しました。</p>}

      <h3 style={{ fontSize: 'var(--fs-md)', marginBottom: 4 }}>確定申告が要るか</h3>
      <ul>
        <li>{INCOME_TAX_ANSWER[r.hantei.incomeTax]}</li>
        {r.hantei.incomeTax !== 'required' && r.hantei.residentTax === 'required' && (
          <li>
            <strong>住民税の申告は必要です</strong>。所得税の「20万円以下なら申告不要」は住民税にはありません（お住まいの市区町村へ、2027年3月15日まで）
          </li>
        )}
        {r.hantei.notes.includes('refund-include-other-income') && <li>医療費控除などで確定申告をするときは、20万円以下の暗号資産の所得も含めて申告します</li>}
        {r.hantei.incomeTax === 'required' && <li>確定申告をすれば、住民税の申告は別に要りません（申告書の内容が市区町村に回ります）</li>}
      </ul>
      <p className="hint">
        判定は<MaybeToolLink slug="kakutei-shinkoku-hantei">確定申告が必要か 判定</MaybeToolLink>
        と同じ条件です（給与2,000万円以下・1か所・年末調整済み、公的年金等400万円以下など）。
      </p>

      {mode === 'trades' && (
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>計算書（{METHOD_LABEL[method]}）</summary>
          {ci.coins.map((c, i) => (
            <div key={i} style={{ marginTop: 8 }}>
              <h4 style={{ margin: '8px 0 4px' }}>{c.name}</h4>
              <div style={{ overflowX: 'auto' }}>
                <table>
                  <tbody>
                    <tr>
                      <td>年初の残高</td>
                      <td style={{ textAlign: 'right' }}>
                        {formatQty(c.openingQty)}／{fmtYen(c.openingCost)}
                      </td>
                    </tr>
                    <tr>
                      <td>年中に取得（手数料・交換を含む）</td>
                      <td style={{ textAlign: 'right' }}>
                        {formatQty(c.acquiredQty)}／{fmtYen(c.acquiredCost)}
                      </td>
                    </tr>
                    <tr>
                      <td>収入金額（売却・交換・支払い）</td>
                      <td style={{ textAlign: 'right' }}>{fmtYen(c.proceeds)}</td>
                    </tr>
                    <tr>
                      <td>売った分の取得価額</td>
                      <td style={{ textAlign: 'right' }}>{fmtYen(c.cost)}</td>
                    </tr>
                    <tr>
                      <td>手数料（必要経費）</td>
                      <td style={{ textAlign: 'right' }}>{fmtYen(c.fees)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>所得金額</strong>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <strong>{signedYen(c.income)}</strong>
                      </td>
                    </tr>
                    <tr>
                      <td>年末の残高（翌年の年初に写す）</td>
                      <td style={{ textAlign: 'right' }}>
                        {formatQty(c.closingQty)}／{fmtYen(c.closingCost)}
                      </td>
                    </tr>
                    <tr>
                      <td>年末の1単位あたりの取得価額（目安）</td>
                      <td style={{ textAlign: 'right' }}>{fmtYen(c.closingUnitPrice)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          <p className="hint">売った分の取得価額の1円未満は、国税庁の「暗号資産の計算書」と同じく切り上げています。</p>
        </details>
      )}

      {/* separate-tax:start */}
      <details style={{ marginTop: 12 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
          {SEPARATE_TAX_START_YEAR}年分からの申告分離課税（{SEPARATE_TAX_STATUS}・適用開始は政令で決まる）なら
        </summary>
        <p className="hint">
          {jaDate(SEPARATE_TAX_CHECKED_AT)}時点の{SEPARATE_TAX_STATUS}
          です。改正法は成立していますが、適用は金融商品取引法等の改正法の施行日（政令で決まる）の翌年1月1日からです。
          対象は国内の登録業者を通じた特定暗号資産の取引で、ここでは暗号資産の所得の全額が対象として計算しています。
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>同じ所得 {fmtYen(Math.max(0, crypto))} に対して</th>
                <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>税額</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>いま（総合課税）の増加額</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{signedYen(r.total)}</td>
              </tr>
              <tr>
                <td>分離課税 20.315%（所得税15%・復興0.315%・住民税5%）</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtYen(sep.total)}</td>
              </tr>
              <tr>
                <td>差（総合課税 − 分離課税）</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{signedYen(r.total - sep.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {sep.loss > 0 && !inputError && <p className="hint">分離課税になると、赤字 {fmtYen(sep.loss)} は翌年以後3年間の繰越控除ができる見込みです。</p>}
        <p className="hint">税額の違いを並べた表示で、売買の時期についての助言ではありません。</p>
      </details>
      {/* separate-tax:end */}

      <div className="note">
        この計算は目安です。所得税は令和8年分、住民税は令和9年度（2026年の所得）の計算です。人的控除の違い・医療費控除などは「そのほかの所得控除」の1欄にまとめた近似です。
        マイニング・ステーキングの報酬、法人の暗号資産、海外業者の扱いは対象外です。入力した値はこの端末の中で計算し、送信・保存しません。
      </div>
    </div>
  );
}
