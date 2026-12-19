'use client';

/**
 * 画面のかなキーボード（2段入力：行キー → 段キー）
 *
 * 仕様: docs/features/game-kotoba-ate.md の「画面」（案ア）と
 * docs/features/game-mini-crossword.md の「入力」。
 * **ことば当て（wip）とミニ・クロスワードで共有する部品**として、ここに切り出してある
 * （先に作ったミニ・クロスワードの側で切り出した）。
 *
 * - 行キー「あ か さ た な / は ま や ら わ」の 5列×2段。押すと、その2段が段キー
 *   （あ い う え お。や行は や ゆ よ、わ行は わ を ん）に置き換わる。段キーを押すか、
 *   同じ行キーの場所をもう一度押すと行キーに戻る（キーの数を増やさない）
 * - 機能キーは1段。ゲームごとに `functionKeys` で並びを決める
 *   （ことば当て：゛ ゜ 小 消す 決定／ミニ・クロスワード：゛ ゜ ー 消す）
 * - `script` で表示と出力をひらがな・カタカナに切り替える
 * - 5列なので 320px 幅でも1キー約54px。高さは44px（画面の約束4）
 */

import { useState } from 'react';

export type KanaScript = 'hiragana' | 'katakana';
export type FunctionKey = '゛' | '゜' | '小' | 'ー' | '消す' | '決定';

const ROWS: readonly string[] = ['あ', 'か', 'さ', 'た', 'な', 'は', 'ま', 'や', 'ら', 'わ'];

const COLUMNS: Record<string, readonly string[]> = {
  あ: ['あ', 'い', 'う', 'え', 'お'],
  か: ['か', 'き', 'く', 'け', 'こ'],
  さ: ['さ', 'し', 'す', 'せ', 'そ'],
  た: ['た', 'ち', 'つ', 'て', 'と'],
  な: ['な', 'に', 'ぬ', 'ね', 'の'],
  は: ['は', 'ひ', 'ふ', 'へ', 'ほ'],
  ま: ['ま', 'み', 'む', 'め', 'も'],
  や: ['や', 'ゆ', 'よ'],
  ら: ['ら', 'り', 'る', 'れ', 'ろ'],
  わ: ['わ', 'を', 'ん'],
};

/** ひらがな → カタカナ（それ以外はそのまま） */
export function toKatakana(text: string): string {
  return Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return code >= 0x3041 && code <= 0x3096 ? String.fromCharCode(code + 0x60) : ch;
  }).join('');
}

const FUNCTION_LABEL: Record<FunctionKey, string> = {
  '゛': '゛（濁点）',
  '゜': '゜（半濁点）',
  小: '小さい字',
  ー: 'ー（長音）',
  消す: '1字消す',
  決定: '決定',
};

export default function KanaKeyboard({
  script,
  functionKeys,
  onKana,
  onFunction,
  disabled = false,
}: {
  script: KanaScript;
  functionKeys: readonly FunctionKey[];
  /** かなを1字押した（`script` の字で渡す） */
  onKana: (kana: string) => void;
  onFunction: (key: FunctionKey) => void;
  disabled?: boolean;
}) {
  const [row, setRow] = useState<string | null>(null);
  const show = (kana: string) => (script === 'katakana' ? toKatakana(kana) : kana);

  // 2段ぶん（10個）の場所に、行キーか段キーを並べる。段キーは押した行キーの段に寄せる
  const slots: { label: string; kana?: string; row?: string }[] = [];
  if (row === null) {
    for (const r of ROWS) slots.push({ label: show(r), row: r });
  } else {
    const upper = ROWS.indexOf(row) < 5;
    const columns = COLUMNS[row];
    for (let i = 0; i < 10; i++) {
      const inRow = upper ? i < 5 : i >= 5;
      const k = inRow ? columns[i % 5] : undefined;
      if (k !== undefined) slots.push({ label: show(k), kana: show(k) });
      // 段キーの無い場所は、押すと行キーに戻る（同じ場所の再タップ）
      else slots.push({ label: '', row });
    }
  }

  return (
    <div className="kana-kb" role="group" aria-label="かなキーボード">
      <div className="kana-kb-grid">
        {slots.map((slot, i) => (
          <button
            key={i}
            type="button"
            className={`kana-kb-key${slot.kana ? ' col' : ''}${slot.label === '' ? ' blank' : ''}`}
            disabled={disabled}
            aria-label={slot.kana ? slot.kana : slot.label === '' ? '行の選択に戻る' : `${slot.label}行`}
            onClick={() => {
              if (slot.kana) {
                onKana(slot.kana);
                setRow(null);
              } else if (row !== null) {
                setRow(null);
              } else if (slot.row) {
                setRow(slot.row);
              }
            }}
          >
            {slot.label}
          </button>
        ))}
      </div>
      <div className="kana-kb-fn" style={{ gridTemplateColumns: `repeat(${functionKeys.length}, 1fr)` }}>
        {functionKeys.map((key) => (
          <button
            key={key}
            type="button"
            className="kana-kb-key fn"
            disabled={disabled}
            aria-label={FUNCTION_LABEL[key]}
            onClick={() => {
              setRow(null);
              onFunction(key);
            }}
          >
            {key}
          </button>
        ))}
      </div>
    </div>
  );
}
