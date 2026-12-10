'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { trackToolUse } from '@/lib/analytics';
import {
  DOC_KINDS,
  DOC_SHORT,
  ELECTRONIC_THRESHOLD,
  FUDOSAN_THRESHOLDS,
  HOSHU_CATEGORIES,
  NOTE_TEXT,
  PAYER_LABEL,
  baseCountHint,
  baseCountLabel,
  docAppliesTo,
  judge,
  manYen,
  submissionFor,
  type BaseCount,
  type DocInput,
  type DocKind,
  type Method,
  type PayerKind,
  type ReportMethod,
} from '@/lib/hotei-chosho';

const SLUG = 'hotei-chosho';

const TEBIKI_URL = 'https://www.nta.go.jp/publication/pamph/hotei/tebiki2026/PDF/14.pdf';

function toYmd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function ymdJa(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const w = '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  return `${y}年${m}月${d}日（${w}）`;
}

/** 数字の欄（全角数字も受ける） */
function toInt(s: string): number {
  const half = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，\s]/g, '');
  const v = Number(half);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function NumberField({
  label,
  hint,
  value,
  onChange,
  unit,
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: string;
  onChange: (v: string) => void;
  unit: string;
}) {
  return (
    <label style={{ fontSize: 'var(--fs-sm)', display: 'block' }}>
      {label}
      <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0"
          style={{ maxWidth: 140 }}
        />
        {unit}
      </span>
      {hint && (
        <span className="hint" style={{ display: 'block', marginTop: 4, fontWeight: 400 }}>
          {hint}
        </span>
      )}
    </label>
  );
}

function RadioGroup<T extends string>({
  name,
  label,
  value,
  options,
  onChange,
}: {
  name: string;
  label: ReactNode;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
      <legend style={{ fontWeight: 700, marginBottom: 6, fontSize: 'var(--fs-sm)' }}>{label}</legend>
      <div style={{ display: 'grid', gap: 4, fontSize: 'var(--fs-sm)' }}>
        {options.map((o) => (
          <label key={o.value} style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="radio"
              name={name}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              style={{ width: 'auto' }}
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type BaseMode = 'count' | 'none' | 'unknown';

interface DocState {
  baseMode: BaseMode;
  base: string;
  /** 退職手当・その他の人数・枚数 */
  count: string;
  /** 報酬：区分 id → 人数 */
  hoshu: Record<string, string>;
  reportMethod: ReportMethod;
}

const EMPTY_DOC: DocState = { baseMode: 'count', base: '', count: '', hoshu: {}, reportMethod: 'electronic' };

const METHOD_BADGE: Record<Method, string> = {
  electronic: 'e-Tax 等が必要',
  paper: '紙でもよい',
  pending: '保留',
};

export default function Calculator({ buildDate }: { buildDate: string }) {
  const [today, setToday] = useState(() => toYmd(new Date(buildDate)));
  useEffect(() => setToday(toYmd(new Date())), []);
  const ctx = submissionFor(today);

  const [payer, setPayer] = useState<PayerKind>('corporation');
  const [checked, setChecked] = useState<Partial<Record<DocKind, boolean>>>({ kyuyo: true });
  const [docs, setDocs] = useState<Partial<Record<DocKind, DocState>>>({});
  const [shown, setShown] = useState(false);

  const visibleKinds = DOC_KINDS.filter((k) => docAppliesTo(k, payer));
  const activeKinds = visibleKinds.filter((k) => checked[k]);

  const get = (k: DocKind): DocState => docs[k] ?? EMPTY_DOC;
  const update = (k: DocKind, patch: Partial<DocState>) =>
    setDocs((prev) => ({ ...prev, [k]: { ...(prev[k] ?? EMPTY_DOC), ...patch } }));

  const toInput = (k: DocKind): DocInput => {
    const s = get(k);
    const base: BaseCount =
      s.baseMode === 'none' ? { kind: 'none' } : s.baseMode === 'unknown' ? { kind: 'unknown' } : { kind: 'count', n: toInt(s.base) };
    const count =
      k === 'hoshu'
        ? HOSHU_CATEGORIES.reduce((sum, c) => sum + toInt(s.hoshu[c.id] ?? ''), 0)
        : k === 'kyuyo'
          ? 0
          : toInt(s.count);
    return { base, count, reportMethod: k === 'kyuyo' ? s.reportMethod : undefined };
  };

  const result =
    activeKinds.length > 0
      ? judge({ payer, docs: Object.fromEntries(activeKinds.map((k) => [k, toInput(k)])) }, ctx)
      : null;

  /** 送るのは「判定したか」と種類の数・電子が要る種類があるかだけ。枚数は送らない */
  const onJudge = () => {
    setShown(true);
    if (!result) return;
    const electronic = result.docs.some((d) => d.method === 'electronic' || d.localReport?.method === 'electronic');
    trackToolUse(SLUG, electronic ? 'judge-electronic' : 'judge-paper');
  };

  return (
    <>
      <div className="note" style={{ marginBottom: 14 }}>
        {ctx.confirmed && ctx.deadline ? (
          <>
            <strong>
              今回：{ctx.submitYear}年1月の提出（{ctx.bunLabel}）
            </strong>
            ・期限 <strong>{ymdJa(ctx.deadline)}</strong>
            {ctx.daysLeft === 0 ? '（今日が期限）' : `（あと${ctx.daysLeft}日）`}
            ・電子提出の判定に使う基準年は <strong>{ctx.baseYear}年</strong>
          </>
        ) : (
          <>
            <strong>
              次回：{ctx.submitYear}年の提出（{ctx.bunLabel}）
            </strong>
            ・基準年は {ctx.baseYear}年（{ctx.baseBunLabel.replace('分', '')}分を中心に）。次回の期限は国税庁の公表待ちです（例年1月31日。土日なら翌平日）。下の金額基準は前回の手引のものです
          </>
        )}
      </div>

      <div className="card">
        <div style={{ display: 'grid', gap: 16 }}>
          <RadioGroup
            name="payer"
            label="1. 支払者の種類"
            value={payer}
            onChange={setPayer}
            options={(Object.keys(PAYER_LABEL) as PayerKind[]).map((v) => ({ value: v, label: PAYER_LABEL[v] }))}
          />

          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={{ fontWeight: 700, marginBottom: 6, fontSize: 'var(--fs-sm)' }}>
              2. {ctx.bunLabel}に支払いがある種類にチェック
            </legend>
            <div style={{ display: 'grid', gap: 4, fontSize: 'var(--fs-sm)' }}>
              {visibleKinds.map((k) => (
                <label key={k} style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={!!checked[k]}
                    onChange={(e) => setChecked((p) => ({ ...p, [k]: e.target.checked }))}
                    style={{ width: 'auto' }}
                  />
                  {DOC_SHORT[k]}
                </label>
              ))}
            </div>
            {payer === 'individual' && (
              <p className="hint" style={{ marginTop: 6 }}>
                不動産の使用料・譲渡の対価・あっせん手数料の支払調書は、法人と不動産業者である個人だけが出すものなので、欄を出していません。
              </p>
            )}
          </fieldset>

          {activeKinds.map((k) => {
            const s = get(k);
            return (
              <fieldset
                key={k}
                style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, margin: 0, display: 'grid', gap: 12 }}
              >
                <legend style={{ fontWeight: 700, padding: '0 4px' }}>{DOC_SHORT[k]}</legend>

                <RadioGroup
                  name={`base-${k}`}
                  label={
                    <>
                      {baseCountLabel(ctx)}
                      <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                        （{baseCountHint(ctx)}）
                      </span>
                    </>
                  }
                  value={s.baseMode}
                  onChange={(v) => update(k, { baseMode: v })}
                  options={[
                    { value: 'count', label: '枚数を入れる' },
                    { value: 'none', label: '0枚・その年は提出が無かった（開業・設立前など）' },
                    { value: 'unknown', label: 'わからない' },
                  ]}
                />
                {s.baseMode === 'count' && (
                  <NumberField
                    label={`${ctx.baseYear}年に提出すべきだった${DOC_SHORT[k]}の調書の枚数`}
                    value={s.base}
                    onChange={(v) => update(k, { base: v })}
                    unit="枚"
                    hint={
                      k === 'kyuyo'
                        ? '税務署へ出す範囲（年末調整した人のうち役員150万円超・その他500万円超 など、改正前の範囲）で数えます。給与支払報告書の枚数ではありません'
                        : '出し忘れた分も含めます。訂正・取消で出し直した分は、同じ人を二重に数えません'
                    }
                  />
                )}
                {s.baseMode === 'unknown' && (
                  <p className="hint" style={{ margin: 0 }}>
                    {ctx.baseYear}年1〜12月に税務署へ出した控え（e-Tax の送信履歴・法定調書合計表の控え）の枚数を数えてください。それまでこの種類の提出方法は保留にします。
                  </p>
                )}

                {k === 'kyuyo' && (
                  <RadioGroup
                    name="report-method"
                    label={`${ctx.bunLabel}の給与支払報告書を市区町村へどう出すか`}
                    value={s.reportMethod}
                    onChange={(v) => update(k, { reportMethod: v })}
                    options={[
                      { value: 'electronic', label: 'eLTAX 等の電子で出す' },
                      { value: 'paper', label: '紙で出す' },
                      { value: 'undecided', label: '未定' },
                    ]}
                  />
                )}
                {k === 'taishoku' && (
                  <NumberField
                    label={`${ctx.bunLabel}として支払が確定した人数（居住者）`}
                    value={s.count}
                    onChange={(v) => update(k, { count: v })}
                    unit="人"
                    hint="役員かどうか・金額にかかわらず数えます"
                  />
                )}
                {k === 'hoshu' && (
                  <div style={{ display: 'grid', gap: 10 }}>
                    <p className="hint" style={{ margin: 0 }}>
                      {ctx.bunLabel}に、同じ人へ1年で支払った合計がしきい値を<strong>超える</strong>人数を区分ごとに（ちょうどの額は入りません）
                    </p>
                    {HOSHU_CATEGORIES.map((c, i) =>
                      i === 0 ? (
                        <NumberField
                          key={c.id}
                          label={`${c.label}：${manYen(c.threshold)}超`}
                          value={s.hoshu[c.id] ?? ''}
                          onChange={(v) => update(k, { hoshu: { ...s.hoshu, [c.id]: v } })}
                          unit="人"
                        />
                      ) : null,
                    )}
                    <details>
                      <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
                        ほかの区分（外交員・ホステス等・賞金・診療報酬）
                      </summary>
                      <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
                        {HOSHU_CATEGORIES.slice(1).map((c) => (
                          <NumberField
                            key={c.id}
                            label={`${c.label}：${manYen(c.threshold)}超`}
                            value={s.hoshu[c.id] ?? ''}
                            onChange={(v) => update(k, { hoshu: { ...s.hoshu, [c.id]: v } })}
                            unit="人"
                          />
                        ))}
                      </div>
                    </details>
                  </div>
                )}
                {(k === 'fudosanShiyo' || k === 'fudosanJoto' || k === 'fudosanAssen') && (
                  <NumberField
                    label={`同じ人へ1年で${manYen(FUDOSAN_THRESHOLDS[k])}を超えて支払った人数`}
                    value={s.count}
                    onChange={(v) => update(k, { count: v })}
                    unit="人"
                    hint={`${manYen(FUDOSAN_THRESHOLDS[k])}ちょうどは入りません`}
                  />
                )}
                {k === 'sonota' && (
                  <NumberField
                    label={`${ctx.bunLabel}として税務署へ出す枚数`}
                    value={s.count}
                    onChange={(v) => update(k, { count: v })}
                    unit="枚"
                    hint="配当・利子・生命保険の支払調書など。提出範囲は種類ごとに手引で確かめてください"
                  />
                )}
              </fieldset>
            );
          })}

          <button
            type="button"
            onClick={onJudge}
            disabled={activeKinds.length === 0}
            style={{ padding: '10px 0', fontWeight: 700 }}
          >
            判定する
          </button>
        </div>
      </div>

      {activeKinds.length === 0 && (
        <div className="note" style={{ marginTop: 14 }}>
          支払いがある種類に1つ以上チェックを入れてください。
        </div>
      )}

      {shown && result && (
        <div className="panel" style={{ marginTop: 20 }} aria-live="polite">
          <p style={{ marginTop: 0, fontSize: 'var(--fs-sm)' }}>
            公表されている基準（電子提出は基準年に<strong>{ELECTRONIC_THRESHOLD}枚以上</strong>
            の種類ごと）に当てはめると、次のようになります。
          </p>
          {result.docs.map((d) => (
            <div key={d.doc} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <strong>{d.name}</strong>
                <span className="chip">
                  {d.submit && d.method ? METHOD_BADGE[d.method] : d.doc === 'kyuyo' ? 'みなし提出' : '出さなくてよい'}
                </span>
              </div>
              <div style={{ fontSize: '0.95rem', marginTop: 4 }}>
                基準に当てはめると、<strong>{d.conclusion}</strong>にあたります
              </div>
              <div className="hint" style={{ marginTop: 2 }}>
                {d.reason}
              </div>
              {d.localReport && (
                <div style={{ fontSize: '0.9rem', marginTop: 6 }}>
                  {d.localReport.text}
                  {d.localReport.paperConflict && (
                    <strong style={{ display: 'block', marginTop: 4 }}>
                      紙で出す予定とのことですが、この枚数では紙で出しても提出したことになりません。eLTAX か光ディスク等で出してください。
                    </strong>
                  )}
                  {d.localReport.method === 'paper' && get('kyuyo').reportMethod === 'paper' && (
                    <span className="hint" style={{ display: 'block', marginTop: 4 }}>
                      eLTAX で出すと、従業員の確定申告でマイナポータル連携に使われます（紙では使われません）。
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}

          <dl className="kv" style={{ marginTop: 8 }}>
            <div>
              <dt>法定調書合計表</dt>
              <dd>{result.summaryTableNeeded ? '要る' : '要らない'}</dd>
            </div>
            <div>
              <dt>提出期限</dt>
              <dd>
                {ctx.deadline
                  ? `${ymdJa(ctx.deadline)}${ctx.daysLeft === 0 ? '（今日）' : `（あと${ctx.daysLeft}日）`}`
                  : '国税庁の公表待ち'}
              </dd>
            </div>
          </dl>
          <p className="hint" style={{ margin: '4px 0 0' }}>
            {result.summaryTableReason}
          </p>

          {result.notes.length > 0 && (
            <div className="note" style={{ marginTop: 14 }}>
              <strong>注意</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: '1.2em' }}>
                {result.notes.map((n) => (
                  <li key={n} style={{ marginBottom: 4 }}>
                    {NOTE_TEXT[n]}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="hint" style={{ marginBottom: 0 }}>
            この結果は公表された基準への当てはめで、税務の相談への回答ではありません。最終的には
            <a href={TEBIKI_URL} target="_blank" rel="nofollow noopener noreferrer">
              国税庁「法定調書の作成と提出の手引」
            </a>
            で確かめてください。
          </p>
        </div>
      )}
    </>
  );
}

