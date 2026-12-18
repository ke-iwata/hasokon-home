'use client';

import { trackToolUse } from '@/lib/analytics';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DEFAULT_INPUT,
  MAX_YEN,
  NENDOS,
  compareNendo,
  parseQuery,
  type HitorioyaKind,
  type JuminzeiInput,
  type JuminzeiResult,
  type Nendo,
  type SelfDisability,
  type SpouseKind,
} from '@/lib/juminzei-keisan';
import { NENDO_RULES, type Kyuchi } from '@/lib/juminzei-hikazei';

const SLUG = 'juminzei-keisan';
const fmtYen = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;
const fmtMan = (yen: number) => `${(yen / 10_000).toLocaleString('ja-JP')}万円`;

/** 入力欄の文字列 → 円（数値以外・負数・上限超えは丸める） */
const toYen = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(MAX_YEN, Math.max(0, Math.floor(n))) : 0;
};
const toCount = (v: string) => Math.min(10, Math.max(0, Math.floor(Number(v) || 0)));

/** 文字列のまま持つ入力（空欄を「未入力」として扱うため） */
type Draft = Record<
  | 'salary'
  | 'socialInsurance'
  | 'pension'
  | 'otherIncome'
  | 'lifeIppan'
  | 'lifeIppanOld'
  | 'lifeKaigo'
  | 'lifeNenkin'
  | 'lifeNenkinOld'
  | 'earthquake'
  | 'medical'
  | 'ideco'
  | 'spouseSalary'
  | 'dependentsGeneral'
  | 'dependentsElderly'
  | 'dependentsDokyoRoshin'
  | 'childrenUnder16'
  | 'familyDisabled'
  | 'familyDisabledSpecial'
  | 'familyDisabledSpecialCohabiting'
  | 'donation'
  | 'housingLoanRemaining'
  | 'kintowariExtra',
  string
>;

const INITIAL_DRAFT: Draft = {
  salary: '4000000',
  socialInsurance: '',
  pension: '0',
  otherIncome: '0',
  lifeIppan: '0',
  lifeIppanOld: '0',
  lifeKaigo: '0',
  lifeNenkin: '0',
  lifeNenkinOld: '0',
  earthquake: '0',
  medical: '0',
  ideco: '0',
  spouseSalary: '0',
  dependentsGeneral: '0',
  dependentsElderly: '0',
  dependentsDokyoRoshin: '0',
  childrenUnder16: '0',
  familyDisabled: '0',
  familyDisabledSpecial: '0',
  familyDisabledSpecialCohabiting: '0',
  donation: '0',
  housingLoanRemaining: '0',
  kintowariExtra: '0',
};

function YenField({
  id,
  label,
  value,
  onChange,
  hint,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
  placeholder?: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={MAX_YEN}
        step={1000}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => trackToolUse(SLUG, `input-${id}`)}
      />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

function CountField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {Array.from({ length: 7 }, (_, n) => (
          <option key={n} value={n}>
            {n}人
          </option>
        ))}
      </select>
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details style={{ marginTop: 12 }}>
      <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>{title}</summary>
      <div style={{ marginTop: 8 }}>{children}</div>
    </details>
  );
}

/** 決定通知書の欄の名前（結果の行に小さく添える） */
function Ran({ children }: { children: React.ReactNode }) {
  return <span className="hint" style={{ display: 'block', margin: 0 }}>通知書：{children}</span>;
}

export default function Calculator() {
  const [nendo, setNendo] = useState<Nendo>(DEFAULT_INPUT.nendo);
  const [d, setD] = useState<Draft>(INITIAL_DRAFT);
  const [over65, setOver65] = useState(false);
  const [kaigo, setKaigo] = useState(false);
  const [spouse, setSpouse] = useState<SpouseKind>('none');
  const [children1922, setChildren1922] = useState<string[]>([]);
  const [selfDisability, setSelfDisability] = useState<SelfDisability>('none');
  const [hitorioya, setHitorioya] = useState<HitorioyaKind>('none');
  const [student, setStudent] = useState(false);
  const [onestop, setOnestop] = useState(true);
  const [seirei, setSeirei] = useState(false);
  const [kyuchi, setKyuchi] = useState<Kyuchi>(1);

  // juminzei-hikazei から渡された入力（?nendo=R9&salary=…）。数値以外は parseQuery が捨てる
  useEffect(() => {
    const q = parseQuery(window.location.search);
    if (q.nendo && NENDOS.includes(q.nendo)) setNendo(q.nendo);
    if (q.salary !== undefined) setD((x) => ({ ...x, salary: String(q.salary) }));
    if (q.pension !== undefined) setD((x) => ({ ...x, pension: String(q.pension) }));
    if (q.over65 !== undefined) setOver65(q.over65);
  }, []);

  const set = (k: keyof Draft) => (v: string) => setD((x) => ({ ...x, [k]: v }));
  const rule = NENDO_RULES[nendo];

  const input: JuminzeiInput = {
    ...DEFAULT_INPUT,
    nendo,
    salary: toYen(d.salary),
    socialInsurance: d.socialInsurance.trim() === '' ? null : toYen(d.socialInsurance),
    kaigo,
    pension: toYen(d.pension),
    over65,
    otherIncome: toYen(d.otherIncome),
    lifeIppan: toYen(d.lifeIppan),
    lifeIppanOld: toYen(d.lifeIppanOld),
    lifeKaigo: toYen(d.lifeKaigo),
    lifeNenkin: toYen(d.lifeNenkin),
    lifeNenkinOld: toYen(d.lifeNenkinOld),
    earthquake: toYen(d.earthquake),
    medical: toYen(d.medical),
    ideco: toYen(d.ideco),
    spouse,
    spouseSalary: toYen(d.spouseSalary),
    dependentsGeneral: toCount(d.dependentsGeneral),
    dependentsElderly: toCount(d.dependentsElderly),
    dependentsDokyoRoshin: toCount(d.dependentsDokyoRoshin),
    childrenUnder16: toCount(d.childrenUnder16),
    children1922: children1922.map(toYen),
    selfDisability,
    familyDisabled: toCount(d.familyDisabled),
    familyDisabledSpecial: toCount(d.familyDisabledSpecial),
    familyDisabledSpecialCohabiting: toCount(d.familyDisabledSpecialCohabiting),
    hitorioya,
    student,
    donation: toYen(d.donation),
    onestop,
    housingLoanRemaining: toYen(d.housingLoanRemaining),
    kintowariExtra: toYen(d.kintowariExtra),
    seirei,
    kyuchi,
  };
  const cmp = compareNendo(input);
  const r = cmp.current;
  const o = cmp.other;

  return (
    <div className="card">
      <div className="field">
        <span className="field-label">年度</span>
        <div style={{ display: 'grid', gap: 6 }}>
          {NENDOS.map((n) => (
            <label key={n} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
              <input
                type="radio"
                name="nendo"
                checked={nendo === n}
                onChange={() => {
                  setNendo(n);
                  trackToolUse(SLUG, 'select-year');
                }}
                style={{ width: 'auto' }}
              />
              {NENDO_RULES[n].label}（{NENDO_RULES[n].incomeYear}年の所得
              {n === 'R9' ? '。2027年6月から' : '。いま払っている分'}）
            </label>
          ))}
        </div>
      </div>

      <YenField
        id="salary"
        label={`${rule.incomeYear}年の給与収入（年額・額面・円）`}
        value={d.salary}
        onChange={set('salary')}
        hint="源泉徴収票の「支払金額」。賞与も含みます。"
      />
      <YenField
        id="socialInsurance"
        label="社会保険料（年額・円）"
        value={d.socialInsurance}
        onChange={set('socialInsurance')}
        placeholder={`空欄なら概算（${fmtYen(r.socialInsuranceEstimated ? r.socialInsurance : 0)}）`}
        hint="源泉徴収票の「社会保険料等の金額」。空欄なら給与から概算します（協会けんぽの全国平均。手取り計算機と同じ）。"
      />
      {d.socialInsurance.trim() === '' && (
        <Checkbox checked={kaigo} onChange={setKaigo}>
          40〜64歳（概算に介護保険料を入れる）
        </Checkbox>
      )}

      <Section title="年金・副業の所得">
        <YenField id="pension" label="公的年金等の収入（年額・円）" value={d.pension} onChange={set('pension')} />
        <Checkbox checked={over65} onChange={setOver65}>
          {rule.incomeYear}年12月31日時点で65歳以上
        </Checkbox>
        <YenField
          id="otherIncome"
          label="その他の所得（副業の雑所得・事業所得など。円）"
          value={d.otherIncome}
          onChange={set('otherIncome')}
          hint="収入ではなく、経費を引いた後の「所得」で入れます。株式・土地の譲渡など分離課税の所得は対象外です。"
        />
      </Section>

      <Section title="家族（配偶者・扶養・障害者・ひとり親など）">
        <div className="field">
          <label htmlFor="spouse">配偶者</label>
          <select id="spouse" value={spouse} onChange={(e) => setSpouse(e.target.value as SpouseKind)}>
            <option value="none">いない・控除を受けない</option>
            <option value="general">いる（69歳以下）</option>
            <option value="elderly">いる（70歳以上）</option>
          </select>
        </div>
        {spouse !== 'none' && (
          <YenField
            id="spouseSalary"
            label="配偶者の給与収入（円）"
            value={d.spouseSalary}
            onChange={set('spouseSalary')}
            hint={`${fmtMan(rule.dependentSalaryMax)}以下なら配偶者控除、それを超えると配偶者特別控除（合計所得133万円まで）。`}
          />
        )}
        <CountField id="dependentsGeneral" label="扶養親族（16〜18歳・23〜69歳）" value={d.dependentsGeneral} onChange={set('dependentsGeneral')} />
        <CountField id="dependentsElderly" label="扶養親族（70歳以上・同居老親等を除く）" value={d.dependentsElderly} onChange={set('dependentsElderly')} />
        <CountField id="dependentsDokyoRoshin" label="同居老親等（同居の70歳以上の親・祖父母）" value={d.dependentsDokyoRoshin} onChange={set('dependentsDokyoRoshin')} />
        <CountField id="childrenUnder16" label="16歳未満の子" value={d.childrenUnder16} onChange={set('childrenUnder16')} />
        <p className="hint">16歳未満の子は控除がありませんが、非課税の線の人数には数えます。</p>

        <div className="field">
          <span className="field-label">19〜22歳の子（1人ずつ給与収入を入れる。なければ0）</span>
          {children1922.map((v, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
              <input
                aria-label={`19〜22歳の子 ${i + 1} の給与収入`}
                type="number"
                inputMode="numeric"
                min={0}
                step={10000}
                value={v}
                onChange={(e) => setChildren1922((cs) => cs.map((c, k) => (k === i ? e.target.value : c)))}
              />
              <button type="button" onClick={() => setChildren1922((cs) => cs.filter((_, k) => k !== i))}>
                外す
              </button>
            </div>
          ))}
          {children1922.length < 6 && (
            <button
              type="button"
              onClick={() => {
                setChildren1922((cs) => [...cs, '0']);
                trackToolUse(SLUG, 'add-child');
              }}
            >
              19〜22歳の子を足す
            </button>
          )}
          <p className="hint">
            {rule.label}は給与{fmtMan(rule.dependentSalaryMax)}以下なら特定扶養控除、それを超え
            {fmtMan(1_230_000 + rule.salaryMin)}以下なら特定親族特別控除です。
          </p>
        </div>

        <div className="field">
          <label htmlFor="selfDisability">本人の障害</label>
          <select id="selfDisability" value={selfDisability} onChange={(e) => setSelfDisability(e.target.value as SelfDisability)}>
            <option value="none">なし</option>
            <option value="general">障害者</option>
            <option value="special">特別障害者</option>
          </select>
        </div>
        <CountField id="familyDisabled" label="障害者である配偶者・扶養親族" value={d.familyDisabled} onChange={set('familyDisabled')} />
        <CountField id="familyDisabledSpecial" label="特別障害者である配偶者・扶養親族（同居でない）" value={d.familyDisabledSpecial} onChange={set('familyDisabledSpecial')} />
        <CountField
          id="familyDisabledSpecialCohabiting"
          label="同居特別障害者である配偶者・扶養親族"
          value={d.familyDisabledSpecialCohabiting}
          onChange={set('familyDisabledSpecialCohabiting')}
        />
        <div className="field">
          <label htmlFor="hitorioya">寡婦・ひとり親</label>
          <select id="hitorioya" value={hitorioya} onChange={(e) => setHitorioya(e.target.value as HitorioyaKind)}>
            <option value="none">当たらない</option>
            <option value="kafu">寡婦</option>
            <option value="hitorioyaMother">ひとり親（母）</option>
            <option value="hitorioyaFather">ひとり親（父）</option>
          </select>
        </div>
        <p className="hint">寡婦・ひとり親は本人の合計所得500万円以下が条件です。</p>
        <Checkbox checked={student} onChange={setStudent}>
          勤労学生（合計所得85万円以下で、給与など勤労による所得以外が10万円以下）
        </Checkbox>
      </Section>

      <Section title="保険料・医療費・iDeCo">
        <YenField id="lifeIppan" label="生命保険料（一般・新契約。年間の支払額）" value={d.lifeIppan} onChange={set('lifeIppan')} />
        <YenField id="lifeIppanOld" label="生命保険料（一般・旧契約＝2011年までの契約）" value={d.lifeIppanOld} onChange={set('lifeIppanOld')} />
        <YenField id="lifeKaigo" label="介護医療保険料" value={d.lifeKaigo} onChange={set('lifeKaigo')} />
        <YenField id="lifeNenkin" label="個人年金保険料（新契約）" value={d.lifeNenkin} onChange={set('lifeNenkin')} />
        <YenField id="lifeNenkinOld" label="個人年金保険料（旧契約）" value={d.lifeNenkinOld} onChange={set('lifeNenkinOld')} />
        <p className="hint">
          住民税の生命保険料控除は合計7万円まで（所得税は12万円）。所得税側の23歳未満の扶養親族がいる場合の特例は、16歳未満・19〜22歳の子を入れたときだけ当てています（16〜18歳の子だけのときは「扶養親族（16〜18歳・23〜69歳）」と区別できないため、所得税の比較が少し高めに出ます）。
        </p>
        <YenField
          id="earthquake"
          label="地震保険料（年間の支払額）"
          value={d.earthquake}
          onChange={set('earthquake')}
          hint="住民税は支払額の半分・2.5万円まで（所得税は5万円まで）。"
        />
        <YenField id="medical" label="医療費控除の額（控除額そのもの）" value={d.medical} onChange={set('medical')} />
        <YenField id="ideco" label="iDeCo・小規模企業共済の掛金（年額）" value={d.ideco} onChange={set('ideco')} />
      </Section>

      <Section title="ふるさと納税・住宅ローン控除">
        <YenField id="donation" label="ふるさと納税の寄附額（年間・円）" value={d.donation} onChange={set('donation')} />
        <Checkbox checked={onestop} onChange={setOnestop}>
          ワンストップ特例を使う（確定申告をしない）
        </Checkbox>
        <YenField
          id="housingLoanRemaining"
          label="住宅ローン控除のうち、所得税で引ききれなかった額（円）"
          value={d.housingLoanRemaining}
          onChange={set('housingLoanRemaining')}
          hint="源泉徴収票の「住宅借入金等特別控除可能額」−「住宅借入金等特別控除の額」。住民税からは課税総所得金額等の5%・97,500円まで引けます（令和4年以降の入居）。"
        />
      </Section>

      <Section title="お住まいの地域（指定都市・均等割の上乗せ）">
        <Checkbox checked={seirei} onChange={setSeirei}>
          指定都市に住んでいる（市民税8%・県民税2%。合計は同じ10%）
        </Checkbox>
        <YenField
          id="kintowariExtra"
          label="均等割の上乗せ（森林・水源などの県・市の超過課税。円）"
          value={d.kintowariExtra}
          onChange={set('kintowariExtra')}
          hint="分からなければ0。通知書の均等割が5,000円より多い場合、その差を入れます（例：広島県 500円、宮城県 1,200円）。"
        />
        <div className="field">
          <label htmlFor="kyuchi">級地（均等割がかからない線だけに効く）</label>
          <select id="kyuchi" value={kyuchi} onChange={(e) => setKyuchi(Number(e.target.value) as Kyuchi)}>
            <option value={1}>1級地（東京23区・指定都市の多く）</option>
            <option value={2}>2級地</option>
            <option value={3}>3級地</option>
          </select>
        </div>
      </Section>

      <div
        className="panel"
        style={{ position: 'sticky', bottom: 8, zIndex: 1, boxShadow: 'var(--shadow-md)', padding: '8px 12px', marginTop: 16 }}
        aria-live="polite"
      >
        <strong>
          {rule.label}の住民税：年{fmtYen(r.annual)}
        </strong>
        {r.annual > 0 && (
          <span className="hint" style={{ display: 'block', margin: 0 }}>
            給与天引きなら6月{fmtYen(r.tokucho.june)}・7月〜翌5月は毎月{fmtYen(r.tokucho.monthly)}
          </span>
        )}
      </div>

      {r.status === 'none' && (
        <p>
          <strong>非課税（均等割も所得割もかからない）見込みです。</strong>
          {r.bySpecial && '障害者・ひとり親・寡婦の合計所得135万円以下の基準です。'}
          <Link href={`/juminzei-hikazei/`}>住民税 非課税 判定</Link>で線を確かめられます。
        </p>
      )}
      {r.status === 'kintowari' && (
        <p>
          <strong>所得割はかからず、均等割だけかかる見込みです。</strong>
        </p>
      )}

      <Result r={r} />

      <div className="panel quiet">
        <strong>
          {o.nendo === 'R8' ? '令和8年度（いま払っている分）' : '令和9年度（2027年6月から）'}と比べると
        </strong>
        <p style={{ margin: '6px 0 0' }}>
          {NENDO_RULES[o.nendo].label}は年{fmtYen(o.annual)}。{rule.label}は
          {cmp.diff === 0 ? '同じです' : `${fmtYen(Math.abs(cmp.diff))}${cmp.diff > 0 ? '上がります' : '下がります'}`}
          （同じ入力のまま年度だけ入れ替えた場合）。
        </p>
        {cmp.reasons.length > 0 && (
          <ul style={{ margin: '6px 0 0', paddingLeft: '1.2em' }}>
            {cmp.reasons.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="panel quiet">
        <strong>所得税（{rule.incomeYearLabel}）と比べると</strong>
        <p style={{ margin: '6px 0 0' }}>
          所得税（復興特別所得税等を含む・住宅ローン控除の前）は年{fmtYen(r.incomeTax.amount)}の見込みです。
          {r.incomeTaxZeroBand &&
            ` 所得税は0円ですが、住民税はかかります。所得税の基礎控除が${fmtMan(r.incomeTax.basicDeduction)}なのに対し、住民税の基礎控除は43万円のままだからです。`}
        </p>
      </div>

      <div className="note">
        所得割・均等割の税率が標準と違う自治体があります（市民税の減税をしている市、所得割にも県独自の上乗せがある県など）。その場合は通知書と合いません。
        結果は見込みで、最終的な税額はお住まいの市区町村の決定（6月ごろに届く通知書）によります。入力した値はこの端末の中で計算し、送信しません。
      </div>
    </div>
  );
}

function Result({ r }: { r: JuminzeiResult }) {
  const row = (label: React.ReactNode, value: string, ran?: string) => (
    <div>
      <dt>
        {label}
        {ran && <Ran>{ran}</Ran>}
      </dt>
      {/* 金額と「円」が別の行に割れないように。長い行（普通徴収の内訳など）は折り返してよい（#638 レビュー） */}
      <dd style={value.length <= 16 ? { whiteSpace: 'nowrap' } : undefined}>{value}</dd>
    </div>
  );
  const income = r.income;
  return (
    <>
      <h3 style={{ fontSize: 'var(--fs-md)', marginBottom: 4 }}>内訳</h3>
      <dl className="kv">
        {row(
          <>
            総所得金額（給与所得 {fmtYen(income.kyuyo)}
            {income.nenkin > 0 && `＋年金 ${fmtYen(income.nenkin)}`}
            {income.other > 0 && `＋その他 ${fmtYen(income.other)}`}）
          </>,
          fmtYen(income.total),
          '総所得金額',
        )}
        {row('所得控除の合計', fmtYen(r.deductionTotal), '所得控除額合計')}
        {row('課税標準額（1,000円未満切り捨て）', fmtYen(r.taxable), '課税標準額')}
        {row('算出税額（市町村分＋道府県分）', `${fmtYen(r.city.gross)}＋${fmtYen(r.pref.gross)}`, '算出所得割額')}
        {row('調整控除', `−${fmtYen(r.adjustment)}`, '税額控除額（調整控除）')}
        {r.taxCredit > 0 && row('住宅ローン控除・寄附金税額控除', `−${fmtYen(r.taxCredit)}`, '税額控除額')}
        {row(
          `所得割（市町村分${r.city.rate}%・道府県分${r.pref.rate}%を別々に100円未満切り捨て）`,
          `${fmtYen(r.city.levy)}＋${fmtYen(r.pref.levy)}＝${fmtYen(r.shotokuwari)}`,
          '所得割額',
        )}
        {row(
          '均等割（市町村・道府県・森林環境税' + (r.kintowari.extra > 0 ? '・上乗せ' : '') + '）',
          fmtYen(r.kintowari.total),
          '均等割額（森林環境税）',
        )}
        {row('年額', fmtYen(r.annual))}
        {r.annual > 0 &&
          row(
            '普通徴収（自分で納める）の4回払いの目安',
            `6月 ${fmtYen(r.futsu.first)}・8月/10月/翌1月 各${fmtYen(r.futsu.rest)}`,
          )}
      </dl>
      {r.annual > 0 && (
        <p className="hint">普通徴収の端数の寄せ方は自治体で違います（ここでは第2〜4期を千円単位にしています）。</p>
      )}
      {r.ineligible.includes('hitorioya') && (
        <p className="hint">合計所得が500万円を超えるので、寡婦控除・ひとり親控除は入れていません。</p>
      )}
      {r.ineligible.includes('student') && (
        <p className="hint">所得の要件（合計所得85万円以下・勤労による所得以外が10万円以下）を満たさないので、勤労学生控除は入れていません。</p>
      )}
      {income.chosei > 0 && <p className="hint">給与と年金の両方があるので、所得金額調整控除 {fmtYen(income.chosei)} を給与所得から引いています。</p>}

      <details style={{ marginTop: 8 }}>
        <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>所得控除の内訳（住民税・所得税）</summary>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>控除</th>
                <th>住民税</th>
                <th>所得税</th>
              </tr>
            </thead>
            <tbody>
              {r.deductions.map((l) => (
                <tr key={l.key}>
                  <td>{l.label}</td>
                  <td>{fmtYen(l.resident)}</td>
                  <td>{fmtYen(l.incomeTax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r.socialInsuranceEstimated && <p className="hint">社会保険料は給与からの概算です。</p>}
        {r.children.map((c, i) => (
          <p key={i} className="hint">
            19〜22歳の子 {i + 1}（合計所得 {fmtYen(c.total)}）：
            {c.kind === 'specific' ? '特定扶養控除' : c.kind === 'specialRelative' ? '特定親族特別控除' : '控除なし（所得が多い）'}
            （住民税 {fmtYen(c.resident)}・所得税 {fmtYen(c.incomeTax)}）
          </p>
        ))}
        <p className="hint">調整控除に使う人的控除の差：{fmtYen(r.humanDiff)}</p>
      </details>

      {r.donation.amount > 0 && r.status === 'taxed' && (
        <p className="hint">
          ふるさと納税：住民税から基本分 {fmtYen(r.donation.basic)}・特例分 {fmtYen(r.donation.special)}
          {r.donation.onestop > 0 && `・申告特例控除 ${fmtYen(r.donation.onestop)}`}を引いています。
          {r.donation.onestop > 0 && `ワンストップのため所得税分 ${fmtYen(r.donation.onestop)} も住民税から引いています。`}
          {r.donation.specialCapped && '特例分が所得割の20%で頭打ちになり、自己負担が2,000円を超えています。'}
        </p>
      )}
      {r.housingLoan.remaining > 0 && r.status === 'taxed' && (
        <p className="hint">
          住宅ローン控除：住民税から {fmtYen(r.housingLoan.applied)} を引いています（限度額 {fmtYen(r.housingLoan.cap)}）。
        </p>
      )}
    </>
  );
}
