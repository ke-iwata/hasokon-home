'use client';

import { trackToolUse } from '@/lib/analytics';
import { useEffect, useState } from 'react';
import { useNextStepQuery } from '@/app/useNextStepQuery';
import { yenToManInput } from '@/lib/handoff';
import Link from 'next/link';
import {
  DAYTIME_STUDENT_EXCLUSION_NOTE,
  HOKENRYO_CHOSEI_NOTE,
  evaluateKabe,
  evaluateShaho,
  isStudentFor,
  nextWall,
  toYmd,
  type Position,
  type Workplace,
} from '@/lib/nenshu-kabe';
import { HOKENRYO_CHOSEI_STARTS_ON } from '@/lib/shaho-ryoritsu';

const fmtMan = (yen: number) => {
  const man = yen / 10_000;
  return Number.isInteger(man) ? `${man.toLocaleString('ja-JP')}万円` : `約${Math.round(man).toLocaleString('ja-JP')}万円`;
};

const POSITIONS: { value: Position; label: string }[] = [
  { value: 'spouse', label: '配偶者の扶養内で働いている（パート等）' },
  { value: 'age19to22', label: '親の扶養内・19〜22歳' },
  { value: 'dependent', label: '親の扶養内・それ以外の年齢' },
  { value: 'none', label: '扶養には入っていない' },
];

/**
 * 勤務先の3択。従業員50人以下でも、労使の合意で短時間労働者を加入対象にしている
 * 勤務先（任意特定適用事業所）があるので、「51人以上か」だけでは足りない。
 */
const WORKPLACES: { value: Workplace; label: string }[] = [
  { value: 'over51', label: '従業員51人以上' },
  { value: 'optional-covered', label: '50人以下だが、社会保険に加入することになった' },
  { value: 'not-covered', label: '50人以下で、社会保険には加入しない' },
];

/**
 * @param buildDate ビルド時刻（ISO文字列）。静的書き出しなので、サーバ描画と
 *   ハイドレーション直後はこの固定値で判定し（両者が一致しないとReactが警告を出す）、
 *   マウント後に実際の「画面を開いた日」で評価し直す。こうしないと、8月にビルドした
 *   HTMLを10月に開いたとき、106万円の壁が消えないまま表示されてしまう。
 */
export default function Calculator({ buildDate }: { buildDate: string }) {
  const [incomeMan, setIncomeMan] = useState('120');
  // 「この条件で次を計算する」から来たら年収を引き継ぐ（docs/features/result-handoff-next-step.md）
  useNextStepQuery('nenshu-kabe', (v) => {
    if (v.salary !== undefined) setIncomeMan(yenToManInput(v.salary));
  });
  const [position, setPosition] = useState<Position>('spouse');
  const [workplace, setWorkplace] = useState<Workplace>('not-covered');
  const [hours20, setHours20] = useState(false);
  const [isStudent, setIsStudent] = useState(false);
  const [asOf, setAsOf] = useState(() => new Date(buildDate));

  useEffect(() => {
    setAsOf(new Date());
  }, []);

  const income = (Number(incomeMan) || 0) * 10_000;
  // 学生のチェックボックスは配偶者の扶養では隠れる。先にチェックしてから切り替えても
  // 隠れた値が効かないよう、lib には false で渡す（チェックの状態そのものは残す）
  const showStudentInput = position !== 'spouse';
  const input = { income, position, workplace, hours20, isStudent: showStudentInput && isStudent, asOf };
  const results = evaluateKabe(input);
  const next = nextWall(results);
  const shaho = evaluateShaho(input);
  const showShahoInputs = position !== 'none';
  // 昼間部の学生は適用除外だが、この選択肢だけでは昼間部かどうかが分からないので
  // 判定は変えず、加入の可能性を出しているときに注記だけ添える（施行の前後どちらも）
  const showStudentNote = isStudentFor(input) && shaho.kind !== 'not-applicable';
  // 施行日前に「損得計算機で計算できます」と案内すると、あちらは年目のセレクトを
  // 出さないので行き止まりになる。施行日の扱いを2ツールで揃える
  const choseiStarted = toYmd(asOf) >= HOKENRYO_CHOSEI_STARTS_ON;

  return (
    <div className="card">
      <div style={{ display: 'grid', gap: 14 }}>
        <label>
          年収（額面・万円）
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={incomeMan}
            onChange={(e) => setIncomeMan(e.target.value)}
            onBlur={() => trackToolUse('nenshu-kabe', 'input-income')}
          />
        </label>
        <label>
          あなたの立場
          <select
            value={position}
            onChange={(e) => {
              setPosition(e.target.value as Position);
              trackToolUse('nenshu-kabe', 'select-position');
            }}
          >
            {POSITIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
            19〜22歳は12月31日時点の年齢。学生でなくても選べます
          </span>
        </label>
        {showStudentInput && (
          <div style={{ fontSize: 'var(--fs-sm)' }}>
            <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={isStudent}
                onChange={(e) => setIsStudent(e.target.checked)}
                style={{ width: 'auto' }}
              />
              学生（昼間部・夜間部とも）
            </label>
          </div>
        )}
        {showShahoInputs && (
          <label>
            勤務先
            <select value={workplace} onChange={(e) => setWorkplace(e.target.value as Workplace)}>
              {WORKPLACES.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {showShahoInputs && (
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 'var(--fs-sm)' }}>
            <label style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={hours20}
                onChange={(e) => setHours20(e.target.checked)}
                style={{ width: 'auto' }}
              />
              週20時間以上働いている
            </label>
          </div>
        )}
      </div>

      {/*
        賃金要件の撤廃後（2026年10月1日〜）は「106万円を超えないように」が誤った助言になる。
        金額の壁の一覧より先に、加入が確定していることを出す
      */}
      {shaho.kind === 'enrolled' && (
        <div className="note" style={{ margin: '18px 0 4px', fontSize: 'var(--fs-md)' }}>
          <strong>勤務先の社会保険に加入します（年収の多少にかかわらず）。</strong>
          <div style={{ marginTop: 4, lineHeight: 1.6 }}>
            2026年10月1日に賃金要件（月8.8万円＝年収106万円相当）が撤廃されました。
            短時間労働者が加入対象の勤務先で週20時間以上働く方は、年収がいくらでも厚生年金・健康保険に加入します。
            手取りを気にするなら、調整すべきは年収ではなく<strong>週の所定労働時間</strong>です。
          </div>
        </div>
      )}

      {/*
        金額は出さない。このファイルは保険料も手取りも計算しないので、
        「制度がある」ことだけ伝えて社会保険 損得計算機に送る（同じ計算を2か所に置かない）
      */}
      {shaho.kind !== 'not-applicable' && shaho.choseiEligible && choseiStarted && (
        <div
          className="note"
          style={{ margin: '10px 0 4px', fontSize: 'var(--fs-sm)', lineHeight: 1.6 }}
        >
          ※ {HOKENRYO_CHOSEI_NOTE}
          <div style={{ marginTop: 4 }}>
            軽減後の保険料と手取りは{' '}
            <Link href="/hatarakizon/">社会保険 損得計算機</Link> で計算できます。
          </div>
        </div>
      )}

      {showStudentNote && (
        <div
          className="note"
          style={{ margin: '10px 0 4px', fontSize: 'var(--fs-sm)', lineHeight: 1.6 }}
        >
          ※ {DAYTIME_STUDENT_EXCLUSION_NOTE}
        </div>
      )}

      {next ? (
        <p
          className="panel" style={{margin: '18px 0 4px',
            fontSize: 'var(--fs-md)'}}
        >
          次の壁は <strong style={{ color: 'var(--accent)' }}>{next.label}</strong>
          {next.diff === 0 ? '（ちょうど到達）' : <>（あと <strong>{fmtMan(next.diff)}</strong>）</>}
        </p>
      ) : (
        <p style={{ margin: '18px 0 4px', fontSize: 'var(--fs-md)' }}>
          該当するすべての壁を超えています。
        </p>
      )}

      <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
        {results.map((r) => (
          <div
            key={r.label}
            style={{
              border: '1px solid var(--border)',
              borderLeft: `4px solid ${r.over ? '#f59e0b' : r.impact === 'high' ? 'var(--accent)' : 'var(--border)'}`,
              borderRadius: 10,
              padding: '10px 14px',
              background: 'var(--surface)',
              fontSize: 'var(--fs-sm)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
              <strong>
                {r.label}
                <span
                  style={{
                    marginLeft: 8,
                    fontSize: 'var(--fs-xs)',
                    color: 'var(--muted)',
                    fontWeight: 600,
                    border: '1px solid var(--border)',
                    borderRadius: 999,
                    padding: '1px 8px',
                  }}
                >
                  {r.category}
                </span>
              </strong>
              <span style={{ color: r.over ? '#b45309' : 'var(--muted)' }}>
                {/* 壁ちょうどは「+0万円」「あと0万円」だと不自然なので専用の文言にする */}
                {r.diff === 0
                  ? r.over
                    ? 'ちょうど（超えています）'
                    : 'ちょうど（まだ超えていません）'
                  : r.over
                    ? `超えています（+${fmtMan(r.diff)}）`
                    : `あと${fmtMan(r.diff)}`}
              </span>
            </div>
            <div style={{ color: 'var(--muted)', marginTop: 4, lineHeight: 1.6 }}>{r.effect}</div>
            {r.note && (
              <div style={{ color: 'var(--muted)', marginTop: 4, fontSize: 'var(--fs-sm)' }}>※ {r.note}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
