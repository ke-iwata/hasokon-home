'use client';

import { useEffect, useRef, useState } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  isTargetYear,
  latestRevision,
  pctLabel,
  resultHeading,
  revise,
} from '@/lib/nenkin-kaitei';

const yen = (v: number) => `${Math.round(v).toLocaleString('ja-JP')}円`;
const signedYen = (v: number) => `${v >= 0 ? '+' : '−'}${yen(Math.abs(v))}`;
const num = (s: string) => Math.max(0, Number(s) || 0);

export default function Calculator() {
  const [birthStr, setBirthStr] = useState('');
  const [basic, setBasic] = useState('');
  const [earnings, setEarnings] = useState('');
  const [other, setOther] = useState('');
  const tracked = useRef(false);

  const row = latestRevision();
  const result = revise({
    basicYearly: num(basic),
    earningsYearly: num(earnings),
    otherYearly: num(other),
    birthDate: birthStr,
  });

  // 入力値は送らない。計算結果が初めて出たときに1回だけ
  const hasResult = result !== null;
  useEffect(() => {
    if (hasResult && !tracked.current) {
      tracked.current = true;
      trackToolUse('nenkin-kaitei', 'calculate');
    }
  }, [hasResult]);

  const amountField = (
    label: string,
    hint: string,
    value: string,
    set: (v: string) => void,
  ) => (
    <label>
      {label}
      <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
        {hint}
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        step={1000}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );

  return (
    <div className="card">
      <div style={{ display: 'grid', gap: 14 }}>
        <label>
          生年月日
          <input type="date" value={birthStr} onChange={(e) => setBirthStr(e.target.value)} min="1920-01-01" />
        </label>
        <p className="hint" style={{ margin: 0 }}>
          年額は、毎年6月ごろに届く「年金額改定通知書」の「基礎年金」「厚生年金保険」の年金額の欄を見てください
          （年金振込通知書の額は2か月分です）。
        </p>
        {amountField('老齢基礎年金（年額・円）', '国民年金の老齢基礎年金の額', basic, setBasic)}
        {amountField(
          '老齢厚生年金の報酬比例部分（年額・円）',
          '加給年金・経過的加算などを除いた額。無ければ 0',
          earnings,
          setEarnings,
        )}
        {amountField(
          'その他（加給年金・振替加算など。年額・円）',
          'ここには改定率を掛けません。無ければ空のまま',
          other,
          setOther,
        )}
      </div>

      {result && (
        <div style={{ marginTop: 18 }}>
          <h3 style={{ marginTop: 0 }}>{resultHeading(result.row)}</h3>
          {!isTargetYear(result.row) && (
            <p className="note" style={{ marginTop: 0 }}>
              <strong>令和9年度の額ではありません。</strong>
              令和9年度の改定率は1月下旬に厚生労働省が発表します。それまでは{result.row.era}の改定を当てはめた例です。
            </p>
          )}
          <table>
            <tbody>
              <tr>
                <th style={{ textAlign: 'left' }}>改定後の年額</th>
                <td>
                  <strong>{yen(result.totalNext)}</strong>
                </td>
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>6月の振込額（2か月分）</th>
                <td>
                  <strong>{yen(result.perPaymentNext)}</strong>
                </td>
              </tr>
              <tr>
                <th style={{ textAlign: 'left' }}>増える額</th>
                <td>
                  年 {signedYen(result.diffYearly)}／2か月ごとに {signedYen(result.diffPerPayment)}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="hint">
            2月の振込だけ数円多いことがあります（各回の1円未満を切り捨て、その分を2月にまとめて払うため。
            この例では2月は {yen(result.februaryNext)}）。
          </p>
          {num(other) > 0 && (
            <p className="hint">加給年金・振替加算は改定を反映していません（実際はこれらも毎年改定されます）。</p>
          )}

          <table>
            <thead>
              <tr>
                <th>内訳</th>
                <th>いま</th>
                <th>改定率</th>
                <th>改定後</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ textAlign: 'left' }}>老齢基礎年金</td>
                <td>{yen(num(basic))}</td>
                <td>{pctLabel(result.rates.basic)}</td>
                <td>{yen(result.basicNext)}</td>
              </tr>
              <tr>
                <td style={{ textAlign: 'left' }}>報酬比例部分</td>
                <td>{yen(num(earnings))}</td>
                <td>{pctLabel(result.rates.earnings)}</td>
                <td>{yen(result.earningsNext)}</td>
              </tr>
              <tr>
                <td style={{ textAlign: 'left' }}>その他</td>
                <td>{yen(num(other))}</td>
                <td>反映なし</td>
                <td>{yen(result.otherNext)}</td>
              </tr>
            </tbody>
          </table>
          <p className="hint">
            生年月日から<strong>{result.cohort}</strong>で、<strong>{result.rule}変動率</strong>
            を基準にした改定率が当たります。物価変動率（{pctLabel(result.row.priceRate)}）との差は
            基礎年金 {pctLabel(result.realChange.basic)}・報酬比例 {pctLabel(result.realChange.earnings)} です。
            報酬比例部分は個人ごとの再評価率で計算されるため、通知書の額と数円〜数百円ずれることがあります。
          </p>
        </div>
      )}
      {!result && (
        <p className="hint" style={{ marginTop: 14 }}>
          生年月日と年金額を入れると、{resultHeading(row)}の年額・振込額・増える額を出します。
        </p>
      )}
    </div>
  );
}
