'use client';

import { OUT_OF_TABLE_LABEL, PET_KIND_SHORT_LABELS, quickTable, type PetKind } from '@/lib/petto-nenrei';
import { useCurrentAge } from './CurrentAge';

const ROWS = quickTable();
/** 列の並び（表の出典と同じく大型犬を先に） */
const COLUMNS: PetKind[] = ['large', 'small', 'cat'];

const cell = { padding: '4px 6px', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };

/**
 * 早見表（1〜20歳 × 3区分）。360px 幅で横スクロールなしに収めるため、列見出しを短くし余白を詰める。
 * 計算機に入れた満年齢の行と、選んだ種類の列に印を付ける
 */
export default function QuickTable() {
  const ctx = useCurrentAge();
  const years = ctx?.current.years ?? null;
  const kind = ctx?.current.kind ?? null;
  return (
    <table style={{ width: '100%', fontVariantNumeric: 'tabular-nums' }}>
      <thead>
        <tr>
          <th scope="col" style={{ ...cell, textAlign: 'left' }}>
            年齢
          </th>
          {COLUMNS.map((k) => (
            <th key={k} scope="col" style={{ ...cell, fontWeight: kind === k ? 800 : 700 }}>
              {PET_KIND_SHORT_LABELS[k]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ROWS.map((r) => {
          const here = years === r.petAge;
          return (
            <tr
              key={r.petAge}
              aria-current={here ? 'true' : undefined}
              style={here ? { background: 'var(--accent-soft)', fontWeight: 700 } : undefined}
            >
              <th scope="row" style={{ ...cell, textAlign: 'left' }}>
                {r.petAge}歳{here && '◀'}
                {r.outOfTable && <sup>※</sup>}
              </th>
              {COLUMNS.map((k) => (
                <td key={k} style={cell}>
                  {r.values[k]}歳
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
      <caption style={{ captionSide: 'bottom', textAlign: 'left', padding: '6px 0' }} className="hint">
        ※ 18〜20歳は{OUT_OF_TABLE_LABEL}。環境省の表は17歳までなので、最後の行の伸び方で延ばしています。
      </caption>
    </table>
  );
}
