'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { parseDate } from '@/lib/date-parts';
import { trackToolUse } from '@/lib/analytics';
import {
  compareZenno,
  deductionSplit,
  lastMonthBy60,
  lastMonthByJob,
  METHOD_LABELS,
  monthJa,
  PLAN_LABELS,
  type Method,
  type PlanId,
  type PlanResult,
  type ZennoResult,
} from '@/lib/kokunen-zenno';

const yen = (n: number) => `${Math.round(n).toLocaleString('ja-JP')}円`;

/** '2027-02-28' → '2027年2月28日（日）' */
const dateJa = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  const w = '日月火水木金土'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}年${m}月${d}日（${w}）`;
};

const METHODS: Method[] = ['account', 'cash', 'credit'];

/** 比較表の1列目は折り返さないので短く（スマホ幅で「払/い/方」と縦に割れないように。#669 レビュー2） */
const SHORT_LABELS: Record<PlanId, string> = {
  monthly: '毎月払い',
  hayawari: '早割',
  '6m': '6か月前納',
  '1y': '1年前納',
  '2y': '2年前納',
};

const radioRow = { display: 'flex', gap: 16, flexWrap: 'wrap' as const, fontSize: 'var(--fs-sm)' };
const radioLabel = { fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' };
const checkLabel = { display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400, marginTop: 12 };

type EndMode = 'horizon' | 'job';

/** 万円の入力 → 円。空・不正なら null */
const manToYen = (s: string): number | null => {
  if (s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10_000) : null;
};

/**
 * 国民年金保険料の前納の比較UI。ロジックは持たせない（すべて lib/kokunen-zenno.ts の純関数）。
 */
export default function Calculator() {
  const [start, setStart] = useState('2027-04');
  const [method, setMethod] = useState<Method>('account');
  const [endMode, setEndMode] = useState<EndMode>('horizon');
  const [jobMonth, setJobMonth] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [taxThis, setTaxThis] = useState('');
  const [taxNext, setTaxNext] = useState('');
  const [exempt, setExempt] = useState(false);
  /** 開いた日（申出の期限を過ぎたかの判定だけに使う。静的書き出しなのでマウント後に入れる） */
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    const d = new Date();
    setToday(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    );
  }, []);

  const birth = parseDate(birthDate);
  const ends = [
    endMode === 'job' && /^\d{4}-\d{2}$/.test(jobMonth) ? lastMonthByJob(jobMonth) : null,
    birth ? lastMonthBy60(birth) : null,
  ].filter((x): x is string => x !== null);
  const lastMonth = ends.sort()[0];
  const r = /^\d{4}-\d{2}$/.test(start) ? compareZenno({ start, method, lastMonth, exempt }) : null;

  const startYear = Number(start.slice(0, 4));

  return (
    <div className="card">
      <div className="field">
        <label htmlFor="zenno-start">納め始める月</label>
        <input
          id="zenno-start"
          type="month"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          onBlur={() => trackToolUse('kokunen-zenno', 'start-month')}
        />
        <p className="hint">退職して国民年金に切り替える月など、途中の月も選べます。</p>
      </div>

      <div className="field">
        <div style={{ fontWeight: 700, marginBottom: 6 }}>納付の方法</div>
        <div style={radioRow}>
          {METHODS.map((m) => (
            <label key={m} style={radioLabel}>
              <input
                type="radio"
                name="zenno-method"
                checked={method === m}
                onChange={() => {
                  setMethod(m);
                  trackToolUse('kokunen-zenno', 'method');
                }}
                style={{ width: 'auto' }}
              />
              {METHOD_LABELS[m]}
            </label>
          ))}
        </div>
      </div>

      <div className="field">
        <div style={{ fontWeight: 700, marginBottom: 6 }}>いつまで国民年金に加入する見込みか</div>
        <div style={radioRow}>
          <label style={radioLabel}>
            <input
              type="radio"
              name="zenno-end"
              checked={endMode === 'horizon'}
              onChange={() => setEndMode('horizon')}
              style={{ width: 'auto' }}
            />
            翌年度末まで（就職の予定は無い）
          </label>
          <label style={radioLabel}>
            <input
              type="radio"
              name="zenno-end"
              checked={endMode === 'job'}
              onChange={() => setEndMode('job')}
              style={{ width: 'auto' }}
            />
            就職（厚生年金に加入）する予定がある
          </label>
        </div>
        {endMode === 'job' && (
          <div style={{ marginTop: 8 }}>
            <label htmlFor="zenno-job">就職する月</label>
            <input id="zenno-job" type="month" value={jobMonth} onChange={(e) => setJobMonth(e.target.value)} />
            <p className="hint">就職した月から厚生年金に変わるので、国民年金はその前月までです。</p>
          </div>
        )}
      </div>

      <details className="field">
        <summary style={{ cursor: 'pointer' }}>詳しい条件（任意）</summary>

        <div style={{ marginTop: 12 }}>
          <label htmlFor="zenno-birth">生年月日（60歳になる人の判定）</label>
          <input id="zenno-birth" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
          <p className="hint">60歳になる誕生日の前日の月の、前月までが国民年金の加入期間です。</p>
        </div>

        <div style={{ marginTop: 12 }}>
          <label htmlFor="zenno-tax-this">{startYear}年の課税所得の目安（万円）</label>
          <input
            id="zenno-tax-this"
            type="number"
            inputMode="decimal"
            min={0}
            value={taxThis}
            onChange={(e) => setTaxThis(e.target.value)}
            onBlur={() => trackToolUse('kokunen-zenno', 'input-taxable')}
          />
        </div>
        <div style={{ marginTop: 12 }}>
          <label htmlFor="zenno-tax-next">{startYear + 1}年以降の課税所得の目安（万円）</label>
          <input
            id="zenno-tax-next"
            type="number"
            inputMode="decimal"
            min={0}
            value={taxNext}
            onChange={(e) => setTaxNext(e.target.value)}
          />
          <p className="hint">
            この保険料を引く前の課税所得（所得から基礎控除などを引いた額）。2年前納の社会保険料控除を、全額その年に入れるか按分するかの税の差に使います。
          </p>
        </div>

        <label style={checkLabel}>
          <input
            type="checkbox"
            checked={exempt}
            onChange={(e) => setExempt(e.target.checked)}
            style={{ width: 'auto', marginTop: 3 }}
          />
          <span className="hint">保険料の免除・納付猶予（学生納付特例を含む）を受けている</span>
        </label>
      </details>

      {r === null ? (
        <div className="panel quiet">
          <p className="hint" style={{ margin: 0 }}>
            納め始める月を選ぶと、払い方ごとの合計と割引額が出ます。
          </p>
        </div>
      ) : r.exempt ? (
        <div className="panel quiet">
          <p style={{ margin: 0 }}>
            免除・納付猶予を受けている期間は、前納の比較を出していません。免除の期間や、後から納める「追納」は年金事務所で確かめてください。
            出産・育児の期間の免除は
            <Link href="/kokunen-ikuji-menjo/">国民年金 産前産後・育児期間の保険料免除 計算機</Link>
            で出せます。
          </p>
        </div>
      ) : r.invalid ? (
        <div className="panel quiet">
          <p className="hint" style={{ margin: 0 }}>
            加入の終わり（就職の前月・60歳の前の月）が、納め始める月より前になっています。
          </p>
        </div>
      ) : (
        <Result r={r} method={method} today={today} taxThis={manToYen(taxThis)} taxNext={manToYen(taxNext)} />
      )}
    </div>
  );
}

function Result({
  r,
  method,
  today,
  taxThis,
  taxNext,
}: {
  r: ZennoResult;
  method: Method;
  today: string | null;
  taxThis: number | null;
  taxNext: number | null;
}) {
  const best = r.best!;
  // 控除の入れ方は2年前納が最も安いときだけ出す（就職で2年前納がほぼ還付になる人に按分を案内しない。#669 レビュー3）
  const twoBlock = best.id === '2y' ? best.blocks.find((b) => b.kind === '2y') : undefined;
  const deadlinePassed = r.deadline && today ? today > r.deadline.date : false;
  const leaving = r.payTo !== r.horizonTo;

  const split =
    twoBlock && taxThis !== null && taxNext !== null
      ? deductionSplit(twoBlock.amount, twoBlock.from, twoBlock.months, {
          [Number(twoBlock.from.slice(0, 4))]: taxThis,
          [Number(twoBlock.from.slice(0, 4)) + 1]: taxNext,
        })
      : null;

  return (
    <>
      <div className="panel" style={{ textAlign: 'center' }}>
        {best.id === 'monthly' ? (
          <p style={{ margin: 0 }}>この条件では前納・早割が使えないため、毎月払いになります。</p>
        ) : (
          <>
            <p style={{ margin: 0 }}>
              <strong>
                {METHOD_LABELS[method]}の{PLAN_LABELS[best.id]}
              </strong>
              が最も安く、
            </p>
            <div className="metric">
              <span className="value">{best.netSaving.toLocaleString('ja-JP')}</span>
              <span className="unit">円</span>
              <span className="label">
                毎月払いより少ない（{monthJa(r.horizonFrom)}〜{monthJa(r.payTo)}の{r.payMonths}か月）
              </span>
            </div>
          </>
        )}
        {r.deadline && (
          <p className="hint" style={{ margin: 0 }}>
            {r.deadline.label}：<strong>{dateJa(r.deadline.date)}まで</strong>。{r.deadline.note}
            {deadlinePassed && '（この開始月の期限は過ぎています。次の期間から申し込めます）'}
          </p>
        )}
        {r.estimated && (
          <p className="hint" style={{ margin: 0 }}>
            未公表の年度の保険料を含むため、額は<strong>概算（日本年金機構の公表前）</strong>
            です。翌年度の保険料と前納額は例年1月下旬に公表されます。
          </p>
        )}
      </div>

      <div style={{ overflowX: 'auto' }}>
        {/* 額の「円」や1列目が折り返さないよう nowrap にして、収まらない幅では横スクロールに任せる（#669 レビュー2） */}
        <table style={{ whiteSpace: 'nowrap' }}>
          <thead>
            <tr>
              <th style={{ whiteSpace: 'nowrap' }}>払い方</th>
              <th>合計</th>
              <th>割引</th>
              {leaving && <th>還付の見込み</th>}
              <th>実質の負担</th>
            </tr>
          </thead>
          <tbody>
            {r.plans.map((p) => (
              <PlanRow key={p.id} p={p} leaving={leaving} best={p.id === best.id} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        比較の期間は{monthJa(r.horizonFrom)}〜{monthJa(r.horizonTo)}
        （納め始める月から翌年度末まで）。前納の期間に入らない月は毎月払いで足しています。
      </p>

      {best.blocks.length > 0 && (
        <details className="field">
          <summary style={{ cursor: 'pointer' }}>
            {PLAN_LABELS[best.id]}で、いつ・いくら出ていくか
          </summary>
          <table>
            <tbody>
              {best.payments.map((x) => (
                <tr key={`${x.month}-${x.label}`}>
                  <td style={{ textAlign: 'left' }}>{monthJa(x.month)}末</td>
                  <td style={{ textAlign: 'left' }}>{x.label}</td>
                  <td>{yen(x.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      {leaving && (
        <div className="note">
          <strong>{monthJa(r.payTo)}で国民年金から外れる見込みです。</strong>
          前納した後に就職や60歳到達で資格を失うと、前納した保険料のうち資格を失った月以降の分は還付されます（請求の案内が届きます）。
          表の「還付の見込み」は、納める月だけを前納したときの額との差で見積もった目安です。
        </div>
      )}

      {twoBlock && (
        <>
          <h3>社会保険料控除の入れ方（2年前納）</h3>
          <p>
            2年前納した保険料は、<strong>全額を納めた年（{twoBlock.from.slice(0, 4)}年分）</strong>
            の社会保険料控除に入れるか、<strong>各年の分に按分</strong>して入れるかを選べます。
          </p>
          {split ? (
            <table>
              <tbody>
                <tr>
                  <td style={{ textAlign: 'left' }}>全額を{twoBlock.from.slice(0, 4)}年分に入れる</td>
                  <td>税の軽減 {yen(split.lumpSaving)}</td>
                </tr>
                <tr>
                  <td style={{ textAlign: 'left' }}>
                    按分する（{split.byYear.map((y) => `${y.year}年 ${yen(y.amount)}`).join('・')}）
                  </td>
                  <td>税の軽減 {yen(split.splitSaving)}</td>
                </tr>
                <tr>
                  <td style={{ textAlign: 'left' }}>
                    <strong>
                      {split.better === 'same'
                        ? 'どちらでもほぼ同じ'
                        : split.better === 'lump'
                          ? '全額をその年に入れるほうが軽い'
                          : '按分するほうが軽い'}
                    </strong>
                  </td>
                  <td>{split.better === 'same' ? '—' : `差 ${yen(Math.abs(split.lumpSaving - split.splitSaving))}`}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="hint">
              上の「詳しい条件」で課税所得の目安を2つ入れると、所得税（復興特別所得税等2.1%を含む）と住民税（10%）の合計の差を出します。
              按分するときの各年の額は前納期間の月数で割った目安です（
              {deductionSplit(twoBlock.amount, twoBlock.from, twoBlock.months, { 0: 0 })
                .byYear.map((y) => `${y.year}年 ${y.months}か月`)
                .join('・')}
              ）。
            </p>
          )}
          <p className="hint">
            税率は所得税の速算表と住民税10%で見た目安です（住民税は翌年度の分）。生計を一にする配偶者・子の国民年金保険料を払った場合も、払った人の控除に入れられます。
          </p>
        </>
      )}

      <p>
        <strong>申込のしかた：</strong>
        {method === 'account'
          ? '「国民年金保険料口座振替納付（変更）申出書」に前納の種類を書いて、金融機関・年金事務所に出します（郵送可）。'
          : method === 'credit'
            ? '「国民年金保険料クレジットカード納付（変更）申出書」に前納の種類を書いて、年金事務所に出します（郵送可）。'
            : '4月始まりの前納の納付書は4月上旬に届きます。途中の月からの前納や2年前納の納付書は年金事務所で受け取ります。'}
        マイナポータルからの電子申請は、対応する申出の種類が限られるため年金機構のページで確かめてください。
      </p>
    </>
  );
}

function PlanRow({ p, leaving, best }: { p: PlanResult; leaving: boolean; best: boolean }) {
  if (!p.available) {
    return (
      <tr>
        <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>{SHORT_LABELS[p.id]}</td>
        <td colSpan={leaving ? 4 : 3} className="hint" style={{ textAlign: 'left', whiteSpace: 'normal' }}>
          {p.unavailableReason}
        </td>
      </tr>
    );
  }
  // 現金で途中の月から始める前納は、24か月・12か月・6か月に満たないので月数を添える（#669 レビュー4）
  const partial = p.blocks.find((b) => b.kind === 'partial');
  const base = partial ? `${SHORT_LABELS[p.id]}（${partial.months}か月）` : SHORT_LABELS[p.id];
  const label = p.blocks.length > 1 ? `${base}×${p.blocks.length}回` : base;
  return (
    <tr style={best ? { fontWeight: 700 } : undefined}>
      <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
        {label}
        {p.monthlyMonths > 0 && p.blocks.length > 0 && (
          <>
            <br />
            <span className="hint">＋毎月払い{p.monthlyMonths}か月</span>
          </>
        )}
      </td>
      <td>{yen(p.total)}</td>
      <td>{p.discount > 0 ? `−${yen(p.discount)}` : '—'}</td>
      {leaving && <td>{p.refund > 0 ? yen(p.refund) : '—'}</td>}
      <td>{yen(p.net)}</td>
    </tr>
  );
}
