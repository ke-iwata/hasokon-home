'use client';

import { trackToolUse } from '@/lib/analytics';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  calcKomuinBonus,
  calcTedori,
  CHIIKI_RATES,
  defaultTerm,
  DEFAULT_SHORT_RATE_PERCENT,
  KASAN_BY_GRADE,
  KASAN_MAX_PERCENT,
  monthsLabel,
  parseMonths,
  PRE_REVISION,
  SERVICE_PERIODS,
  termsFor,
  type BonusTerm,
  type ServicePeriodId,
} from '@/lib/komuin-bonus';
import { TABLE_YEAR_LABEL } from '@/lib/shoyo-gensen-table';
import { rateLabel } from '@/lib/shoyo-tedori';

const SLUG = 'komuin-bonus';
const yen = (v: number) => `${Math.round(v).toLocaleString('ja-JP')}円`;
const signedYen = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v)).toLocaleString('ja-JP')}円`;
const num = (text: string) => Math.max(0, Number(text) || 0);

const toToday = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const DEPENDENT_OPTIONS = Array.from({ length: 8 }, (_, n) => ({
  value: String(n),
  label: n === 7 ? '7人以上' : `${n}人`,
}));

/**
 * @param buildDate ビルド時刻（ISO文字列）。静的書き出しなので、最初はこの日付で期を選び、
 *   マウント後に「画面を開いた日」で選び直す（shoyo-tedori と同じ）
 */
export default function Calculator({ buildDate }: { buildDate: string }) {
  const [today, setToday] = useState(() => toToday(new Date(buildDate)));
  const [kubun, setKubun] = useState<'kuni' | 'chiho'>('kuni');
  const [termId, setTermId] = useState(() => defaultTerm(toToday(new Date(buildDate))).id);
  const [salaryText, setSalaryText] = useState('300000');
  const [fuyoText, setFuyoText] = useState('0');
  const [chiikiText, setChiikiText] = useState('0');
  const [kasanText, setKasanText] = useState('0');
  const [period, setPeriod] = useState<ServicePeriodId>('6m');
  const [kimatsuText, setKimatsuText] = useState('');
  const [kinbenText, setKinbenText] = useState('');
  const [prevText, setPrevText] = useState('250000');
  const [dependents, setDependents] = useState('0');
  const [shortText, setShortText] = useState(String(DEFAULT_SHORT_RATE_PERCENT));

  useEffect(() => {
    const now = toToday(new Date());
    setToday(now);
    setTermId(defaultTerm(now).id);
  }, []);

  const terms = termsFor(today);
  const term: BonusTerm = terms.find((t) => t.id === termId) ?? defaultTerm(today);

  // 期を変えたら、上書き用の月数・成績率をその期の値に戻す
  useEffect(() => {
    setKimatsuText(monthsLabel(term.kimatsu));
    setKinbenText(monthsLabel(term.kinbenStandard));
  }, [term.id, term.kimatsu, term.kinbenStandard]);

  const kimatsuMonths =
    kubun === 'chiho' ? (parseMonths(kimatsuText) ?? term.kimatsu) : term.kimatsu;
  const kinbenRate = parseMonths(kinbenText) ?? term.kinbenStandard;

  const salary = num(salaryText);
  const common = {
    salary,
    fuyo: num(fuyoText),
    chiikiPercent: num(chiikiText),
    kasanPercent: Math.min(KASAN_MAX_PERCENT, num(kasanText)),
    period,
  };
  const r = calcKomuinBonus({ ...common, kimatsuMonths, kinbenRate });
  const before = calcKomuinBonus({
    ...common,
    kimatsuMonths: PRE_REVISION.kimatsu,
    kinbenRate: PRE_REVISION.kinbenStandard,
  });
  const t = calcTedori({
    bonus: r.total,
    prevAfterSocial: num(prevText),
    dependents: Number(dependents),
    shortRatePercent: num(shortText),
  });

  return (
    <div className="card">
      <div style={{ display: 'grid', gap: 14 }}>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 600, marginBottom: 6 }}>区分</legend>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {(
              [
                ['kuni', '国家公務員'],
                ['chiho', '地方公務員'],
              ] as const
            ).map(([v, label]) => (
              <label key={v} style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 400 }}>
                <input
                  type="radio"
                  name="kubun"
                  checked={kubun === v}
                  onChange={() => {
                    setKubun(v);
                    trackToolUse(SLUG, 'select-kubun');
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          <p className="hint" style={{ margin: '6px 0 0' }}>
            一般の職員（定年前）が対象です。<strong>会計年度任用職員の方は対象外です</strong>
            （雇用保険・社会保険の扱いが違うため）。
          </p>
        </fieldset>

        {kubun === 'chiho' && (
          <div className="note" style={{ lineHeight: 1.7 }}>
            地方公務員の月数は<strong>自治体の給与条例</strong>で決まります。既定は国と同じ値です。
            条例の月数が違うときは書き換えてください。
            <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
              <label>
                期末手当の月数（{term.label}）
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.0125}
                  value={kimatsuText}
                  onChange={(e) => setKimatsuText(e.target.value)}
                  onBlur={() => trackToolUse(SLUG, 'input-kimatsu-months')}
                />
              </label>
              <label>
                勤勉手当の成績率（標準）
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.0125}
                  value={kinbenText}
                  onChange={(e) => setKinbenText(e.target.value)}
                  onBlur={() => trackToolUse(SLUG, 'input-kinben-rate')}
                />
              </label>
            </div>
          </div>
        )}

        <label>
          期
          <select
            value={term.id}
            onChange={(e) => {
              setTermId(e.target.value);
              trackToolUse(SLUG, 'select-term');
            }}
          >
            {terms.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}（支給日 {Number(x.payDate.slice(5, 7))}/{Number(x.payDate.slice(8))}）
                {x.assumed ? '・月数未確定' : ''}
              </option>
            ))}
          </select>
        </label>
        {term.assumed && (
          <div className="note">
            <strong>次の期の月数は未確定です（前の期と同じと仮定）。</strong>
            例年11月ごろの給与法の改正で変わることがあります。
          </div>
        )}

        <label>
          俸給月額（給料月額）（円）
          <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
            給与明細の「俸給」「給料」の額。手当は含めません
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={100}
            value={salaryText}
            onChange={(e) => setSalaryText(e.target.value)}
            onBlur={() => trackToolUse(SLUG, 'input-salary')}
          />
        </label>
        <label>
          扶養手当の月額（円）
          <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
            期末手当の基礎額にだけ入ります（勤勉手当には入りません）
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={100}
            value={fuyoText}
            onChange={(e) => setFuyoText(e.target.value)}
            onBlur={() => trackToolUse(SLUG, 'input-fuyo')}
          />
        </label>
        <div>
          <label htmlFor="komuin-chiiki">地域手当の率（%）</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0' }}>
            {CHIIKI_RATES.map((c) => (
              <button
                key={c.percent}
                type="button"
                aria-pressed={num(chiikiText) === c.percent}
                style={{
                  padding: '4px 10px',
                  fontSize: 'var(--fs-sm)',
                  fontWeight: num(chiikiText) === c.percent ? 700 : 400,
                  background: num(chiikiText) === c.percent ? 'var(--accent-soft)' : undefined,
                }}
                onClick={() => {
                  setChiikiText(String(c.percent));
                  trackToolUse(SLUG, 'select-chiiki');
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
          <input
            id="komuin-chiiki"
            type="number"
            inputMode="decimal"
            min={0}
            max={20}
            step={0.5}
            value={chiikiText}
            onChange={(e) => setChiikiText(e.target.value)}
          />
          <span className="hint" style={{ display: 'block' }}>
            経過措置中の率や自治体独自の率は直接入れてください
          </span>
        </div>

        <details>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
            詳しく（役職段階別加算・在職期間・成績率）
          </summary>
          <div style={{ display: 'grid', gap: 12, marginTop: 10 }}>
            <label>
              役職段階別加算の割合（%）
              <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                行政職俸給表（一）なら職務の級で決まります。0〜{KASAN_MAX_PERCENT}%
              </span>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value !== '') setKasanText(e.target.value);
                }}
              >
                <option value="">職務の級から選ぶ（行政職（一））</option>
                {KASAN_BY_GRADE.map((g) => (
                  <option key={g.grade} value={String(g.percent)}>
                    {g.grade}級 → {g.percent}%
                  </option>
                ))}
              </select>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={KASAN_MAX_PERCENT}
                step={1}
                value={kasanText}
                onChange={(e) => setKasanText(e.target.value)}
                style={{ marginTop: 6 }}
              />
              <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                7級以上の多くは特定管理職員で月数が違うため、このツールでは計算しません
              </span>
            </label>
            <label>
              在職期間（基準日以前6か月）
              <select value={period} onChange={(e) => setPeriod(e.target.value as ServicePeriodId)}>
                {SERVICE_PERIODS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            {kubun === 'kuni' && (
              <label>
                勤勉手当の成績率
                <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                  既定は「良好（標準）」の {monthsLabel(term.kinbenStandard)}。
                  「優秀」以上の方は勤め先から示された率を入れてください
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.0125}
                  value={kinbenText}
                  onChange={(e) => setKinbenText(e.target.value)}
                  onBlur={() => trackToolUse(SLUG, 'input-kinben-rate')}
                />
              </label>
            )}
          </div>
        </details>
      </div>

      {salary <= 0 ? (
        <div className="note" style={{ marginTop: 18 }}>俸給月額を入力するとボーナスの額が出ます。</div>
      ) : (
        <>
          <div className="panel" style={{ marginTop: 18 }}>
            <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--muted)' }}>
              {term.label}のボーナス（概算）
            </div>
            <div className="metric" style={{ marginTop: 4 }}>
              <span className="value">{yen(r.total)}</span>
            </div>
            <div style={{ fontSize: 'var(--fs-sm)', marginTop: 4 }}>
              期末手当 {yen(r.kimatsu)} ＋ 勤勉手当 {yen(r.kinben)}
            </div>
          </div>

          <h3 style={{ marginTop: 22 }}>内訳</h3>
          <dl className="kv">
            <div>
              <dt>期末手当の基礎額</dt>
              <dd>{yen(r.kimatsuBase)}</dd>
            </div>
            <div>
              <dt>× 期末の月数</dt>
              <dd>{monthsLabel(kimatsuMonths)}か月</dd>
            </div>
            <div>
              <dt>× 在職期間別割合</dt>
              <dd>{r.kimatsuRatio}%</dd>
            </div>
            <div>
              <dt>＝ 期末手当</dt>
              <dd>{yen(r.kimatsu)}</dd>
            </div>
            <div>
              <dt>勤勉手当の基礎額</dt>
              <dd>{yen(r.kinbenBase)}</dd>
            </div>
            <div>
              <dt>× あなたに当てた成績率</dt>
              <dd>{monthsLabel(kinbenRate)}</dd>
            </div>
            <div>
              <dt>× 期間率</dt>
              <dd>{r.kikanritsu}%</dd>
            </div>
            <div>
              <dt>＝ 勤勉手当</dt>
              <dd>{yen(r.kinben)}</dd>
            </div>
            <div>
              <dt>（参考）勤勉手当の平均の月数</dt>
              <dd>{monthsLabel(term.kinbenAverage)}か月</dd>
            </div>
          </dl>
          <p className="hint" style={{ marginTop: 8, lineHeight: 1.7 }}>
            期末の基礎額は俸給＋扶養手当＋それらに対する地域手当
            {r.kasan > 0 ? `＋役職段階別加算額 ${yen(r.kasan)}` : ''}
            、勤勉の基礎額は俸給＋俸給に対する地域手当{r.kasan > 0 ? '＋役職段階別加算額' : ''}
            です（扶養手当とそれに対する地域手当は入りません）。
            勤勉手当の「平均の月数」は支給総額の枠で、「良好（標準）」の成績率はそれより低く決められています（上位の成績区分に配る原資を残すため）。
            {kubun === 'kuni' && <> 月数は{term.basis}によります。</>}
          </p>

          {term.revised && (
            <details
              style={{ marginTop: 14 }}
              onToggle={(e) => {
                if ((e.currentTarget as HTMLDetailsElement).open) trackToolUse(SLUG, 'open-diff');
              }}
            >
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                改正前（年4.65月）との差：{signedYen(r.total - before.total)}
              </summary>
              <dl className="kv" style={{ marginTop: 8 }}>
                <div>
                  <dt>改正前の月数での額</dt>
                  <dd>{yen(before.total)}</dd>
                </div>
                <div>
                  <dt>期末手当の差</dt>
                  <dd>{signedYen(r.kimatsu - before.kimatsu)}</dd>
                </div>
                <div>
                  <dt>勤勉手当の差</dt>
                  <dd>{signedYen(r.kinben - before.kinben)}</dd>
                </div>
              </dl>
              <p className="hint" style={{ lineHeight: 1.7 }}>
                改正前は期末 {monthsLabel(PRE_REVISION.kimatsu)}・勤勉（標準）
                {monthsLabel(PRE_REVISION.kinbenStandard)}。
                {kubun === 'chiho' ? (
                  <>
                    <strong>国の改正前の月数との比較です。</strong>
                    書き換えた月数が改正前の条例の値のときは、この差は後で支払われる差額にはなりません。
                  </>
                ) : (
                  '地方公務員で12月議会で条例が改正される場合、12月の支給は改正前の月数で、この差額が条例の改正後に支払われるのが一般的です（時期は自治体によります）。'
                )}
              </p>
            </details>
          )}

          <details style={{ marginTop: 14 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>手取りも出す（共済の掛金・源泉所得税）</summary>
            <div style={{ display: 'grid', gap: 12, marginTop: 10 }}>
              <label>
                前月の給与（社会保険料等控除後・円）
                <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                  前月の総支給額から共済の掛金を引いた額。所得税の率がこれで決まります
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1000}
                  value={prevText}
                  onChange={(e) => setPrevText(e.target.value)}
                  onBlur={() => trackToolUse(SLUG, 'input-prev-salary')}
                />
              </label>
              <label>
                扶養親族等の数
                <select value={dependents} onChange={(e) => setDependents(e.target.value)}>
                  {DEPENDENT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                共済の短期・介護の掛金率の合計（%）
                <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                  組合ごとに違います。既定の {DEFAULT_SHORT_RATE_PERCENT}% は目安です（40〜64歳は介護分を足す）
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.01}
                  value={shortText}
                  onChange={(e) => setShortText(e.target.value)}
                />
              </label>
            </div>
            <dl className="kv" style={{ marginTop: 12 }}>
              <div>
                <dt>ボーナス（期末＋勤勉）</dt>
                <dd>{yen(r.total)}</dd>
              </div>
              <div>
                <dt>− 厚生年金（9.15%）</dt>
                <dd>{yen(t.premiums.pension)}</dd>
              </div>
              <div>
                <dt>− 退職等年金給付（0.75%）</dt>
                <dd>{yen(t.premiums.taishoku)}</dd>
              </div>
              <div>
                <dt>− 短期・介護</dt>
                <dd>{yen(t.premiums.short)}</dd>
              </div>
              <div>
                <dt>− 雇用保険料</dt>
                <dd>0円</dd>
              </div>
              <div>
                <dt>− 所得税（復興特別所得税込み）</dt>
                <dd>{t.incomeTax === null ? '（月額表で計算）' : yen(t.incomeTax)}</dd>
              </div>
              <div>
                <dt>− 住民税</dt>
                <dd>0円（賞与からは引かれません）</dd>
              </div>
              {t.net !== null && (
                <div>
                  <dt>＝ 手取り（概算）</dt>
                  <dd>{yen(t.net)}</dd>
                </div>
              )}
            </dl>
            {t.rate && (
              <p className="hint" style={{ marginTop: 8 }}>
                所得税の率は {rateLabel(t.rate.rateMilli)}（{TABLE_YEAR_LABEL}の賞与の算出率の表・甲欄）。
              </p>
            )}
            {t.special && (
              <div className="note" style={{ marginTop: 8 }}>
                {t.special === 'no-prev-salary'
                  ? '前月に給与が無い場合は'
                  : 'ボーナス（掛金を引いた額）が前月の給与の10倍を超える場合は'}
                、所得税を算出率の表ではなく月額表で計算するため、所得税と手取りは出しません。
              </div>
            )}
            {t.premiums.pensionCapped && (
              <div className="note" style={{ marginTop: 8 }}>
                標準期末手当等の額が150万円を超えているため、厚生年金・退職等年金給付の掛金は150万円で頭打ちです。
              </div>
            )}
            <p className="hint" style={{ marginTop: 8, lineHeight: 1.7 }}>
              <strong>常勤の国家・地方公務員は雇用保険の適用除外のため、雇用保険料はかかりません。</strong>
              住民税は賞与からは引かれません（毎月の給与から）。民間の賞与は
              <Link href="/shoyo-tedori/">賞与（ボーナス）手取り計算機</Link>をお使いください。
            </p>
          </details>
        </>
      )}
    </div>
  );
}
