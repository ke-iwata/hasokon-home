/**
 * しりとりの一覧に入れない語（差別語・性的な語・暴力的な語・からかいの語など）。
 *
 * **平文でリポジトリに並べない**（docs/features/game-shiritori.md の「ことばの一覧」。
 * ことば当てと同じ考え方）。各語を UTF-8 の Base64 にして持ち、テストの中でだけ戻す。
 * 足すときは `Buffer.from('（ひらがな）').toString('base64')` の結果を1行足す。
 */
export const NG_BASE64: readonly string[] = [
  '44GX44Gt',
  '44GT44KN44GZ',
  '44GT44KN44Gb',
  '44Gw44GL',
  '44GC44G7',
  '44GP44Ga',
  '44GL44GZ',
  '44G244GZ',
  '44Gn44G2',
  '44Gv44GS',
  '44Gh44Gz',
  '44GN44Gh44GM44GE',
  '44KB44GP44KJ',
  '44Gk44KT44G8',
  '44GK44GX',
  '44Gz44Gj44GT',
  '44GL44Gf44KP',
  '44Gh44KT44Gw',
  '44GI44Gf',
  '44Gy44Gr44KT',
  '44Gh44KH44KT',
  '44GY44KD44Gj44G3',
  '44GK44Gj44Gx44GE',
  '44Gh44KT44GT',
  '44Gh44KT44Gh44KT',
  '44G+44KT44GT',
  '44Gb44Gj44GP44GZ',
  '44KM44GE44G3',
  '44GU44GG44GL44KT',
  '44Gw44GE44GX44KF44KT',
  '44GY44GV44Gk',
  '44GV44Gk44GY44KT',
  '44GT44KN44GX44KE',
  '44GO44KD44GP44Gf44GE',
  '44GE44GY44KB',
  '44Gf44GE44G+',
  '44G+44KE44GP',
  '44GL44GP44Gb44GE44GW44GE',
  '44Gw44GP44Gg44KT',
  '44Gm44KN',
  '44GG44KT44GT',
  '44GK44GX44Gj44GT',
];

export function decodeNg(): string[] {
  return NG_BASE64.map((b) => Buffer.from(b, 'base64').toString('utf8'));
}
