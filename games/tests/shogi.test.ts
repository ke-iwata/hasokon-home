import { describe, expect, it } from 'vitest';
import {
  canClaimJishogi,
  chooseMove,
  endEvent,
  fastLegalMoves,
  firstTurn,
  gameEnd,
  HANDICAPS,
  humanSideFor,
  illegalReason,
  initialBoard,
  jishogiPoints,
  kifText,
  legalMoves,
  moveText,
  nextPly,
  outcomeFor,
  perft,
  positionKey,
  promotionChoice,
  recordVariant,
  repetition,
  SHOGI_ILLEGAL_MESSAGE,
  sq,
  startPly,
  type Board,
  type Move,
  type Ply,
  type Side,
  type Square,
} from '@/lib/shogi';
import { emptyHand, generateFromSeed, judge, ILLEGAL_MESSAGE } from '@/lib/tsume-shogi';
import { mulberry32 } from '@/lib/daily';

/** 空の盤に駒を置く。`pieces` は [筋, 段, 駒, 側] */
function boardOf(pieces: [number, number, Square['piece'], Side][], aHand: Partial<Board['attackerHand']> = {}, dHand: Partial<Board['defenderHand']> = {}): Board {
  const cells: (Square | null)[] = new Array(81).fill(null);
  for (const [f, r, piece, side] of pieces) cells[sq(f, r)] = { piece, side };
  return { cells, attackerHand: { ...emptyHand(), ...aHand }, defenderHand: { ...emptyHand(), ...dHand } };
}

const key = (m: Move) => `${m.from}-${m.to}-${m.piece}-${m.promote}`;

function play(history: Ply[], move: Move): Ply[] {
  return [...history, nextPly(history[history.length - 1], move)];
}

describe('初期配置と駒落ち', () => {
  it('平手は 40 枚、先手が下で先に指す', () => {
    const b = initialBoard();
    expect(b.cells.filter(Boolean)).toHaveLength(40);
    expect(b.cells[sq(5, 9)]).toEqual({ piece: 'K', side: 'A' });
    expect(b.cells[sq(5, 1)]).toEqual({ piece: 'K', side: 'D' });
    expect(b.cells[sq(8, 8)]).toEqual({ piece: 'B', side: 'A' });
    expect(b.cells[sq(2, 8)]).toEqual({ piece: 'R', side: 'A' });
    expect(b.cells[sq(8, 2)]).toEqual({ piece: 'R', side: 'D' });
    expect(b.cells[sq(2, 2)]).toEqual({ piece: 'B', side: 'D' });
    expect(firstTurn('hirate')).toBe('A');
  });

  it('駒落ちは上手（後手の位置）から外し、上手が先に指す', () => {
    expect(initialBoard('kyo').cells[sq(1, 1)]).toBeNull();
    expect(initialBoard('kyo').cells[sq(9, 1)]).toEqual({ piece: 'L', side: 'D' });
    expect(initialBoard('kaku').cells[sq(2, 2)]).toBeNull();
    expect(initialBoard('hisha').cells[sq(8, 2)]).toBeNull();
    const nimai = initialBoard('nimai');
    expect(nimai.cells[sq(2, 2)]).toBeNull();
    expect(nimai.cells[sq(8, 2)]).toBeNull();
    expect(nimai.cells.filter((c) => c?.side === 'D')).toHaveLength(18);
    expect(nimai.cells.filter((c) => c?.side === 'A')).toHaveLength(20);
    for (const h of ['kyo', 'kaku', 'hisha', 'nimai'] as const) expect(firstTurn(h)).toBe('D');
  });

  it('駒落ちではプレイヤーは必ず下手（選んだ手番は使わない）', () => {
    expect(humanSideFor('hirate', 'D')).toBe('D');
    expect(humanSideFor('kaku', 'D')).toBe('A');
    expect(humanSideFor('nimai', 'A')).toBe('A');
  });
});

describe('perft（合法手の数の既知値）', () => {
  it('初期局面 30 手、2 手目まで 900、3 手目まで 25,470', () => {
    const b = initialBoard();
    expect(perft(b, 'A', 1)).toBe(30);
    expect(perft(b, 'A', 2)).toBe(900);
    expect(perft(b, 'A', 3)).toBe(25470);
  });

  it('速い盤の合法手は詰将棋の判定（legalMoves）と一致する（乱数で進めた局面・持ち駒あり）', () => {
    const rng = mulberry32(20261216);
    let checked = 0;
    for (let game = 0; game < 6; game++) {
      let board = initialBoard(game % 2 === 0 ? 'hirate' : 'kaku');
      let turn: Side = firstTurn(game % 2 === 0 ? 'hirate' : 'kaku');
      for (let ply = 0; ply < 70; ply++) {
        const slow = legalMoves(board, turn).map(key).sort();
        const fast = fastLegalMoves(board, turn).map(key).sort();
        expect(fast).toEqual(slow);
        checked++;
        if (slow.length === 0) break;
        // 取る手を優先して、持ち駒が増える局面を作る
        const moves = legalMoves(board, turn);
        const caps = moves.filter((m) => m.from !== null && board.cells[m.to]);
        const pool = caps.length > 0 && rng() < 0.7 ? caps : moves;
        const m = pool[Math.floor(rng() * pool.length)];
        board = nextPly(startPly(board, turn), m).board;
        turn = turn === 'A' ? 'D' : 'A';
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe('反則（理由つきで止める）', () => {
  it('二歩', () => {
    const b = boardOf([[5, 9, 'K', 'A'], [5, 1, 'K', 'D'], [3, 7, 'P', 'A']], { P: 1 });
    const r = illegalReason(b, { from: null, to: sq(3, 5), piece: 'P', promote: false }, 'A');
    expect(r).toBe('nifu');
    expect(SHOGI_ILLEGAL_MESSAGE[r!]).toBe(ILLEGAL_MESSAGE.nifu);
  });

  it('打ち歩詰め（突き歩詰めは反則ではない）', () => {
    // 後手玉 1一、香 1二 の前は詰み筋：先手の金 2三 が 1二・2二 に利き、玉は逃げられない
    const b = boardOf([[5, 9, 'K', 'A'], [1, 1, 'K', 'D'], [2, 3, 'G', 'A'], [2, 1, 'N', 'D']], { P: 1 });
    expect(illegalReason(b, { from: null, to: sq(1, 2), piece: 'P', promote: false }, 'A')).toBe('uchifuzume');
    const pushed = boardOf([[5, 9, 'K', 'A'], [1, 1, 'K', 'D'], [2, 3, 'G', 'A'], [2, 1, 'N', 'D'], [1, 3, 'P', 'A']]);
    expect(illegalReason(pushed, { from: sq(1, 3), to: sq(1, 2), piece: 'P', promote: false }, 'A')).toBeNull();
  });

  it('行き所の無い駒：打つのは反則（dead-piece）、動かすのは強制で成る', () => {
    const b = boardOf([[5, 9, 'K', 'A'], [5, 1, 'K', 'D'], [3, 2, 'P', 'A'], [7, 3, 'N', 'A']], { L: 1, N: 1 });
    expect(illegalReason(b, { from: null, to: sq(1, 1), piece: 'L', promote: false }, 'A')).toBe('dead-piece');
    expect(illegalReason(b, { from: null, to: sq(1, 2), piece: 'N', promote: false }, 'A')).toBe('dead-piece');
    expect(promotionChoice(b, sq(3, 2), sq(3, 1), 'A')).toBe('forced');
    expect(promotionChoice(b, sq(7, 3), sq(6, 1), 'A')).toBe('forced');
    expect(promotionChoice(initialBoard(), sq(7, 7), sq(7, 6), 'A')).toBe('none');
    const silver = boardOf([[5, 9, 'K', 'A'], [5, 1, 'K', 'D'], [4, 4, 'S', 'A']]);
    expect(promotionChoice(silver, sq(4, 4), sq(4, 3), 'A')).toBe('choose');
    // 後手の向き
    const gote = boardOf([[5, 9, 'K', 'A'], [5, 1, 'K', 'D'], [3, 8, 'P', 'D']]);
    expect(promotionChoice(gote, sq(3, 8), sq(3, 9), 'D')).toBe('forced');
  });

  it('自玉が取られる手は self-check で、本将棋の言い方に直した説明を出す', () => {
    const b = boardOf([[5, 9, 'K', 'A'], [5, 8, 'G', 'A'], [5, 1, 'R', 'D'], [1, 1, 'K', 'D']]);
    expect(illegalReason(b, { from: sq(5, 8), to: sq(4, 8), piece: 'G', promote: false }, 'A')).toBe('self-check');
    expect(SHOGI_ILLEGAL_MESSAGE['self-check']).toContain('玉が取られる');
  });
});

describe('終局', () => {
  it('詰み：手番側に指せる手が無ければ、手番側の負け', () => {
    const b = boardOf([[5, 9, 'K', 'A'], [1, 1, 'K', 'D'], [1, 2, 'G', 'A'], [1, 3, 'P', 'A']]);
    expect(gameEnd([startPly(b, 'D')])).toEqual({ kind: 'mate', loser: 'D' });
    expect(gameEnd([startPly(initialBoard(), 'A')])).toBeNull();
  });

  it('千日手：同一局面 4 回で引き分け', () => {
    let h = [startPly(initialBoard(), 'A')];
    const shuffle: Move[] = [
      { from: sq(2, 8), to: sq(3, 8), piece: 'R', promote: false },
      { from: sq(8, 2), to: sq(7, 2), piece: 'R', promote: false },
      { from: sq(3, 8), to: sq(2, 8), piece: 'R', promote: false },
      { from: sq(7, 2), to: sq(8, 2), piece: 'R', promote: false },
    ];
    for (let k = 0; k < 2; k++) for (const m of shuffle) h = play(h, m);
    expect(repetition(h)).toBeNull(); // 3 回目
    for (const m of shuffle) h = play(h, m);
    expect(repetition(h)).toEqual({ kind: 'sennichite', loser: null });
  });

  it('連続王手の千日手は、王手をかけ続けた側の負け', () => {
    // 先手の飛車が 5 筋と 4 筋を行き来して後手玉に王手をかけ続ける。後手玉は 5一 ↔ 4一 で逃げる
    const b = boardOf([[9, 9, 'K', 'A'], [5, 1, 'K', 'D'], [5, 5, 'R', 'A']]);
    let h = [startPly(b, 'A')];
    // 先手の飛車を 4 五へ（王手ではない）→ 以降は王手の連続
    const cycle: Move[] = [
      { from: sq(5, 1), to: sq(4, 1), piece: 'K', promote: false },
      { from: sq(5, 5), to: sq(4, 5), piece: 'R', promote: false },
      { from: sq(4, 1), to: sq(5, 1), piece: 'K', promote: false },
      { from: sq(4, 5), to: sq(5, 5), piece: 'R', promote: false },
    ];
    h = [startPly(b, 'D')];
    expect(h[0].check).toBe(true);
    for (let k = 0; k < 3; k++) for (const m of cycle) h = play(h, m);
    expect(h[h.length - 1].key).toBe(h[0].key);
    expect(repetition(h)).toEqual({ kind: 'perpetual-check', loser: 'A' });
  });
});

describe('持将棋（24 点法）', () => {
  it('大駒 5 点・ほか 1 点・玉は数えない（盤上と持ち駒）', () => {
    const b = initialBoard();
    expect(jishogiPoints(b, 'A')).toBe(27);
    expect(jishogiPoints(b, 'D')).toBe(27);
    expect(jishogiPoints(initialBoard('nimai'), 'D')).toBe(17);
    const h = boardOf([[5, 9, 'K', 'A'], [5, 1, 'K', 'D'], [1, 1, '+R', 'A']], { B: 1, P: 3 });
    expect(jishogiPoints(h, 'A')).toBe(13);
  });

  it('両方の王が敵陣に入り、双方 24 点以上のときだけ', () => {
    const base = initialBoard();
    // 先手玉を 5 二、後手玉を 5 八 に入れ替えた局面（駒は平手のまま）
    const cells = base.cells.slice();
    cells[sq(5, 9)] = null;
    cells[sq(5, 1)] = null;
    cells[sq(4, 2)] = { piece: 'K', side: 'A' };
    cells[sq(6, 8)] = { piece: 'K', side: 'D' };
    const both: Board = { ...base, cells };
    expect(canClaimJishogi(both)).toBe(true);
    expect(canClaimJishogi(base)).toBe(false);
    // 点数が足りなければ出さない（先手の飛角を外すと 17 点）
    const poor = both.cells.slice();
    poor[sq(8, 8)] = null;
    poor[sq(2, 8)] = null;
    expect(canClaimJishogi({ ...both, cells: poor })).toBe(false);
  });
});

describe('棋譜', () => {
  it('▲７六歩 △３四歩 ▲２二角成 △同銀、KIF は (77) の形と「同　」', () => {
    let h = [startPly(initialBoard(), 'A')];
    h = play(h, { from: sq(7, 7), to: sq(7, 6), piece: 'P', promote: false });
    h = play(h, { from: sq(3, 3), to: sq(3, 4), piece: 'P', promote: false });
    h = play(h, { from: sq(8, 8), to: sq(2, 2), piece: 'B', promote: true });
    h = play(h, { from: sq(3, 1), to: sq(2, 2), piece: 'S', promote: false });
    h = play(h, { from: null, to: sq(4, 5), piece: 'B', promote: false });
    expect(h.slice(1).map((p) => p.label)).toEqual(['▲７六歩', '△３四歩', '▲２二角成', '△同銀', '▲４五角打']);
    expect(h.slice(1).map((p) => p.kif)).toEqual(['７六歩(77)', '３四歩(33)', '２二角成(88)', '同　銀(31)', '４五角打']);
    const kif = kifText({ handicap: 'hirate', names: { A: 'あなた', D: 'CPU（ふつう）' }, history: h, end: { kind: 'resign', loser: 'D' } });
    expect(kif).toContain('手合割：平手\n先手：あなた\n後手：CPU（ふつう）\n');
    expect(kif).toContain('   1 ７六歩(77)\n');
    expect(kif).toContain('   6 投了\nまで5手で先手の勝ち');
  });

  it('不成は明記する', () => {
    const b = boardOf([[5, 9, 'K', 'A'], [5, 1, 'K', 'D'], [4, 4, 'S', 'A']]);
    expect(moveText(b, { from: sq(4, 4), to: sq(4, 3), piece: 'S', promote: false }, 'A', null).kif).toBe('４三銀不成(44)');
  });

  it('駒落ちは手合割と上手・下手を付け、上手の初手から書く', () => {
    let h = [startPly(initialBoard('kaku'), firstTurn('kaku'))];
    h = play(h, { from: sq(3, 3), to: sq(3, 4), piece: 'P', promote: false });
    h = play(h, { from: sq(7, 7), to: sq(7, 6), piece: 'P', promote: false });
    expect(h[1].label).toBe('△３四歩');
    const kif = kifText({ handicap: 'kaku', names: { A: 'あなた', D: 'CPU（つよい）' }, history: h });
    expect(kif).toContain(`手合割：${HANDICAPS.kaku.label}\n下手：あなた\n上手：CPU（つよい）\n`);
    expect(kif).toContain('   1 ３四歩(33)\n   2 ７六歩(77)\n');
  });

  it('同一局面のキーは持ち駒と手番も見る', () => {
    const b = initialBoard();
    expect(positionKey(b, 'A')).not.toBe(positionKey(b, 'D'));
    expect(positionKey(b, 'A')).not.toBe(positionKey({ ...b, attackerHand: { ...emptyHand(), P: 1 } }, 'A'));
  });
});

describe('記録・計測', () => {
  it('勝敗・イベント名・記録の区分', () => {
    expect(outcomeFor('D', 'A')).toBe('win');
    expect(outcomeFor('A', 'A')).toBe('loss');
    expect(outcomeFor(null, 'A')).toBe('draw');
    expect(endEvent('loss', 'hard', false)).toBe('lose-hard');
    expect(endEvent('win', 'easy', true)).toBe('win-easy-undo');
    expect(endEvent('draw', 'normal', false, true)).toBe('draw-normal-jishogi');
    expect(recordVariant('normal', 'hirate')).toBe('cpu-normal');
    expect(recordVariant('normal', 'hisha')).toBe('cpu-normal-hisha');
  });
});

describe('CPU', () => {
  // 詰将棋の生成器で作った問題を使う（攻方＝先手。玉方は残りの駒をすべて持っている＝合駒もできる）
  const ones = [1, 2, 3].map((s) => generateFromSeed(s * 7919, 1));
  const threes = [1, 2].map((s) => generateFromSeed(s * 104729, 3));

  it('1 手詰めの局面では、どの強さも詰ます手を指す', () => {
    for (const p of ones) {
      for (const level of ['easy', 'normal', 'hard'] as const) {
        const r = chooseMove({ board: p.board, turn: 'A', level, seed: 1, thinkMs: 1000 });
        expect(r.move).not.toBeNull();
        expect(judge(p, r.move!)).toBe('mate');
      }
    }
  });

  it('「ふつう」は 3 手詰めの局面で詰ます初手を指す', () => {
    for (const p of threes) {
      const r = chooseMove({ board: p.board, turn: 'A', level: 'normal', seed: 1 });
      expect(r.move).not.toBeNull();
      expect(judge(p, r.move!, p.board, 1)).toBe('continue');
    }
  }, 20000);

  it('「つよい」は持ち時間を超えない', () => {
    // 序盤の、駒がぶつかって手の多い局面
    let h = [startPly(initialBoard(), 'A')];
    for (const m of [
      { from: sq(7, 7), to: sq(7, 6), piece: 'P', promote: false },
      { from: sq(3, 3), to: sq(3, 4), piece: 'P', promote: false },
      { from: sq(8, 8), to: sq(2, 2), piece: 'B', promote: true },
      { from: sq(3, 1), to: sq(2, 2), piece: 'S', promote: false },
    ] as Move[])
      h = play(h, m);
    const cur = h[h.length - 1];
    const thinkMs = 600;
    const t = Date.now();
    const r = chooseMove({ board: cur.board, turn: cur.turn, level: 'hard', seed: 3, thinkMs });
    expect(Date.now() - t).toBeLessThanOrEqual(thinkMs + 150);
    expect(r.move).not.toBeNull();
    expect(illegalReason(cur.board, r.move!, cur.turn)).toBeNull();
    expect(r.depth).toBeGreaterThanOrEqual(2);
  });

  it('「ふつう」は 3 手読みを終え、1 手 2 秒以内に指す', () => {
    const t = Date.now();
    const r = chooseMove({ board: initialBoard(), turn: 'A', level: 'normal', seed: 5 });
    expect(Date.now() - t).toBeLessThan(2000);
    expect(r.depth).toBe(3);
  });

  it('CPU の手はいつも合法（乱数で進めた局面、先手・後手とも）', () => {
    const rng = mulberry32(7);
    let board = initialBoard();
    let turn: Side = 'A';
    for (let ply = 0; ply < 24; ply++) {
      const r = chooseMove({ board, turn, level: ply % 3 === 0 ? 'easy' : 'normal', seed: Math.floor(rng() * 1e9) });
      if (!r.move) break;
      expect(illegalReason(board, r.move, turn)).toBeNull();
      board = nextPly(startPly(board, turn), r.move).board;
      turn = turn === 'A' ? 'D' : 'A';
    }
  }, 30000);

  it('平手の CPU の初手は 4 通りから選ぶ', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const r = chooseMove({ board: initialBoard(), turn: 'A', level: 'hard', seed, opening: true });
      seen.add(key(r.move!));
    }
    expect(seen.size).toBeGreaterThan(1);
    expect(seen.size).toBeLessThanOrEqual(4);
  });

  it('千日手になる手は、ほかに手があれば避ける', () => {
    const b = initialBoard();
    const after = nextPly(startPly(b, 'A'), { from: sq(2, 8), to: sq(3, 8), piece: 'R', promote: false });
    for (let seed = 1; seed <= 10; seed++) {
      const r = chooseMove({ board: b, turn: 'A', level: 'easy', seed, repeatKeys: [after.key] });
      expect(key(r.move!)).not.toBe(key({ from: sq(2, 8), to: sq(3, 8), piece: 'R', promote: false }));
    }
  });
});
