// make.fun's two-phase solver for rubiks-cube-solver-01: Herbert Kociemba's algorithm as cubejs 1.3.2 implements it
// (src/solve.coffee: its coordinates, move tables, pruning tables and move restrictions; MIT, "Copyright (c)
// 2013-2017 Petri Lehtinen <petri@digip.org>", "Copyright (c) 2018 Ludovic Fernandez"), ported to an ES module on
// typed arrays, with one change of driver: solve() keeps searching after its first solution for shorter ones, as
// Kociemba's own Cube Explorer does, until a node budget is spent. Deterministic: it counts nodes, never the clock.
//
//   initTables()                                     builds the tables once (about a second)
//   solve(cube, {maxLength, nodes, first})           {moves, nodes}: the shortest solution it found within maxLength
//                                                    moves and `nodes` search nodes; with `first`, the first one

import { BASIC, Cube } from './cube.mjs';

// ---------------------------------------------------------------- coordinates (cubejs's Include)

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** cubejs's permutationIndex: {get(cube), set(cube, index)} for the cubies start..end of the corners or the edges. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables (cubejs's moveTables and pruningTables)

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search

/**
 * The shortest solution of `cube` the search finds: phase 1 by iterative deepening to the subgroup <U, D, R2, F2, L2,
 * B2>, then for each phase-1 solution phase 2 inside the moves left. With `first` it stops at its first solution (as
 * cubejs's solve does); otherwise it goes on for shorter ones until `nodes` are spent. {moves, nodes}; moves null when
 * none fits maxLength.
 */
function d1Order(lo, hi) {
  const mid = 9;
  const out = [];
  const seen = new Set();
  for (let k = 0; k <= 20; k++) {
    for (const d of [mid - k, mid + k]) {
      if (d >= lo && d <= hi && !seen.has(d)) {
        seen.add(d);
        out.push(d);
      }
    }
  }
  return out;
}

export function solve(cube, { maxLength = 22, nodes = Infinity, first = false, d1Min = 0, d1Max = Infinity, perD1 = false } = {}) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  const d1Lo = Math.max(0, d1Min);
  const seq = d1Order(d1Lo, Math.min(maxLength, d1Max));
  let spentAll = 0;
  for (const d1 of seq) {
    if (d1 >= bestLen) continue;
    if (perD1) {
      spent = 0;
      stop = false;
    }
    if (stop) break;
    phase1(0, d1, flip0, twist0, slice0, 6);
    spentAll += spent;
  }
  return { moves: best, nodes: spentAll };
}



function packP1(flip, twist, slice) {
  return (flip * N_TWIST + twist) * N_SLICE1 + slice;
}

function packP2(urtodf, urftodlf, frtobr, parity) {
  return ((urtodf * N_URFtoDLF + urftodlf) * N_SLICE2 + frtobr) * 2 + parity;
}

function unpackP2(pk) {
  const parity = pk % 2;
  const t = (pk - parity) / 2;
  const frtobr = t % N_SLICE2;
  const t2 = (t - frtobr) / N_SLICE2;
  const urftodlf = t2 % N_URFtoDLF;
  const urtodf = (t2 - urftodlf) / N_URFtoDLF;
  return { urtodf, urftodlf, frtobr, parity };
}

const P1_EMPTY = 0xFFFFFFFF;
const P2_EMPTY = -1;
const U32 = 4294967296;

function hashU32(pk, mask) {
  return (Math.imul(pk, 2654435761) >>> 0) & mask;
}

function hashP2(pk, mask) {
  const lo = pk % U32;
  const hi = (pk / U32) | 0;
  return ((Math.imul(lo | 0, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca6b)) >>> 0) & mask;
}

function makeU32Table(slots) {
  return {
    slots,
    mask: slots - 1,
    keys: new Uint32Array(slots).fill(P1_EMPTY),
    dist: new Uint8Array(slots),
    parent: new Int32Array(slots),
    move: new Uint8Array(slots),
    fill: 0,
  };
}

function makeP2Table(slots) {
  return {
    slots,
    mask: slots - 1,
    keys: new Float64Array(slots).fill(P2_EMPTY),
    dist: new Uint8Array(slots),
    parent: new Int32Array(slots),
    move: new Uint8Array(slots),
    fill: 0,
  };
}

function tblFindP1(tbl, pk) {
  let i = hashU32(pk, tbl.mask);
  for (let n = 0; n < tbl.slots; n++) {
    const k = tbl.keys[i];
    if (k === P1_EMPTY) return -1;
    if (k === pk) return i;
    i = (i + 1) & tbl.mask;
  }
  return -1;
}

function tblInsertP1(tbl, pk, dist, parent, move) {
  let i = hashU32(pk, tbl.mask);
  for (let n = 0; n < tbl.slots; n++) {
    const k = tbl.keys[i];
    if (k === P1_EMPTY) {
      tbl.keys[i] = pk;
      tbl.dist[i] = dist;
      tbl.parent[i] = parent;
      tbl.move[i] = move;
      tbl.fill++;
      return i;
    }
    if (k === pk) return -1;
    i = (i + 1) & tbl.mask;
  }
  throw new Error('p1 table full');
}

function tblFindP2(tbl, pk) {
  let i = hashP2(pk, tbl.mask);
  for (let n = 0; n < tbl.slots; n++) {
    const k = tbl.keys[i];
    if (k === P2_EMPTY) return -1;
    if (k === pk) return i;
    i = (i + 1) & tbl.mask;
  }
  return -1;
}

function tblInsertP2(tbl, pk, dist, parent, move) {
  let i = hashP2(pk, tbl.mask);
  for (let n = 0; n < tbl.slots; n++) {
    const k = tbl.keys[i];
    if (k === P2_EMPTY) {
      tbl.keys[i] = pk;
      tbl.dist[i] = dist;
      tbl.parent[i] = parent;
      tbl.move[i] = move;
      tbl.fill++;
      return i;
    }
    if (k === pk) return -1;
    i = (i + 1) & tbl.mask;
  }
  throw new Error('p2 table full');
}

function reconstruct(tbl, slot) {
  const moves = [];
  let s = slot;
  while (tbl.dist[s] !== 0) {
    moves.push(tbl.move[s]);
    s = tbl.parent[s];
  }
  moves.reverse();
  return moves;
}

function invertPath(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) out.push(((moves[i] / 3) | 0) * 3 + (2 - (moves[i] % 3)));
  return out;
}

export function reduceHTM(moves) {
  const out = moves.slice();
  let guard = 0;
  for (;;) {
    if (++guard > 10000) break;
    let changed = false;
    for (let i = 0; i < out.length - 1; i++) {
      const f1 = (out[i] / 3) | 0;
      const f2 = (out[i + 1] / 3) | 0;
      if (f1 === f2) {
        const t = (((out[i] % 3) + 1) + ((out[i + 1] % 3) + 1)) % 4;
        if (t === 0) out.splice(i, 2);
        else out.splice(i, 2, f1 * 3 + (t - 1));
        changed = true;
        break;
      }
      if (f1 === f2 + 3) {
        const tmp = out[i];
        out[i] = out[i + 1];
        out[i + 1] = tmp;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return out;
}

function legalJoin(a, b) {
  if (!a.length || !b.length) return true;
  const m1 = a[a.length - 1], m2 = b[0];
  const f1 = (m1 / 3) | 0, f2 = (m2 / 3) | 0;
  if (f1 === f2) return true; // reduceHTM will merge
  if (f1 === f2 + 3) return true; // reduceHTM will swap
  return true;
}

let P1G1 = null;
let P2SOLVED = null;
const P1_MAXD = 6;
const P2_MAXD = 7;

function buildP1G1() {
  const tbl = makeU32Table(1 << 21);
  const q = new Int32Array(tbl.slots);
  const start = packP1(0, 0, 0);
  let head = 0, tail = 0;
  q[tail++] = tblInsertP1(tbl, start, 0, -1, 0);
  while (head < tail) {
    const s = q[head++];
    const d = tbl.dist[s];
    if (d >= P1_MAXD) continue;
    const pk = tbl.keys[s];
    const slice = pk % N_SLICE1;
    const t = (pk / N_SLICE1) | 0;
    const twist = t % N_TWIST;
    const flip = (t / N_TWIST) | 0;
    const last = d === 0 ? 6 : (tbl.move[s] / 3) | 0;
    const moves = NEXT1[last];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const np = packP1(T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
      if (tblFindP1(tbl, np) >= 0) continue;
      const ns = tblInsertP1(tbl, np, d + 1, s, m);
      q[tail++] = ns;
    }
  }
  return tbl;
}

function buildP2Solved() {
  const tbl = makeP2Table(1 << 21);
  const q = new Int32Array(1 << 21);
  let head = 0, tail = 0;
  q[tail++] = tblInsertP2(tbl, packP2(0, 0, 0, 0), 0, -1, 0);
  while (head < tail) {
    const s = q[head++];
    const d = tbl.dist[s];
    if (d >= P2_MAXD) continue;
    const { urtodf, urftodlf, frtobr, parity } = unpackP2(tbl.keys[s]);
    const last = d === 0 ? 6 : (tbl.move[s] / 3) | 0;
    const moves = NEXT2[last];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const np = packP2(T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m]);
      if (tblFindP2(tbl, np) >= 0) continue;
      const ns = tblInsertP2(tbl, np, d + 1, s, m);
      q[tail++] = ns;
    }
  }
  return tbl;
}

export function initMeet() {
  initTables();
  if (!P1G1) P1G1 = buildP1G1();
  if (!P2SOLVED) P2SOLVED = buildP2Solved();
}

export function meetStats() {
  return {
    p1fill: P1G1 && P1G1.fill,
    p2fill: P2SOLVED && P2SOLVED.fill,
  };
}


function encodePath(moves) {
  let x = 0;
  for (let i = 0; i < moves.length; i++) x |= (moves[i] & 31) << (i * 5);
  return x >>> 0;
}

function decodePath(enc, depth) {
  const m = new Array(depth);
  for (let i = 0; i < depth; i++) m[i] = (enc >>> (i * 5)) & 31;
  return m;
}

function lastFaceOf(enc, depth) {
  if (depth === 0) return 6;
  return ((enc >>> ((depth - 1) * 5)) & 31) / 3 | 0;
}

const CUBE_CAP = 4;
const CUBE_SLOTS = 1 << 21;
let LAYER_A = null, LAYER_B = null;

function makeCubeLayer() {
  return {
    keys: new Uint32Array(CUBE_SLOTS).fill(P1_EMPTY),
    encs: new Uint32Array(CUBE_SLOTS * CUBE_CAP),
    n: new Uint8Array(CUBE_SLOTS),
    occ: new Int32Array(CUBE_SLOTS),
    fill: 0,
  };
}

function layerReset(L) {
  for (let i = 0; i < L.fill; i++) {
    const s = L.occ[i];
    L.keys[s] = P1_EMPTY;
    L.n[s] = 0;
  }
  L.fill = 0;
}

function layerFind(L, pk) {
  let i = hashU32(pk, CUBE_SLOTS - 1);
  for (let n = 0; n < CUBE_SLOTS; n++) {
    const k = L.keys[i];
    if (k === P1_EMPTY) return -1;
    if (k === pk) return i;
    i = (i + 1) & (CUBE_SLOTS - 1);
  }
  return -1;
}

function layerAdd(L, pk, enc, capLimit = CUBE_CAP) {
  let i = hashU32(pk, CUBE_SLOTS - 1);
  for (let n = 0; n < CUBE_SLOTS; n++) {
    const k = L.keys[i];
    if (k === P1_EMPTY) {
      L.keys[i] = pk;
      L.n[i] = 1;
      L.encs[i * CUBE_CAP] = enc;
      L.occ[L.fill++] = i;
      return;
    }
    if (k === pk) {
      const n0 = L.n[i];
      const cap = capLimit < CUBE_CAP ? capLimit : CUBE_CAP;
      if (n0 < cap) {
        L.encs[i * CUBE_CAP + n0] = enc;
        L.n[i] = n0 + 1;
      }
      return;
    }
    i = (i + 1) & (CUBE_SLOTS - 1);
  }
  throw new Error('cube layer full');
}

function p2CoordsAfter(cube, moves) {
  let urftodlf = COORD.URFtoDLF.get(cube);
  let frtobr = COORD.FRtoBR.get(cube);
  let parity = cornerParity(cube);
  let urtoul = COORD.URtoUL.get(cube);
  let ubtodf = COORD.UBtoDF.get(cube);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    urftodlf = T.URFtoDLF[urftodlf * 18 + m];
    frtobr = T.FRtoBR[frtobr * 18 + m];
    parity = PARITY_MOVE[parity][m];
    urtoul = T.URtoUL[urtoul * 18 + m];
    ubtodf = T.UBtoDF[ubtodf * 18 + m];
  }
  return packP2(T.merge[urtoul * 336 + ubtodf], urftodlf, frtobr, parity);
}

function d2minOfPk(pk) {
  const { urtodf, urftodlf, frtobr, parity } = unpackP2(pk);
  if (frtobr >= N_SLICE2) return 99;
  return Math.max(
    T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
    T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity],
  );
}

function extendP2(startPk, maxC, maxD2) {
  let best = null;
  const seen = new Set([startPk]);
  let layer = new Map();
  layer.set(startPk, { enc: 0, last: 6 });
  const hit0 = tblFindP2(P2SOLVED, startPk);
  if (hit0 >= 0) {
    const d2 = P2SOLVED.dist[hit0];
    if (d2 < maxD2) return { d2, prefix: [], slot: hit0 };
  }
  for (let c = 0; c < maxC; c++) {
    const next = new Map();
    for (const [pk, rec] of layer) {
      const { urtodf, urftodlf, frtobr, parity } = unpackP2(pk);
      const moves = NEXT2[rec.last];
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        const np = packP2(T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m]);
        if (seen.has(np)) continue;
        seen.add(np);
        const nenc = (rec.enc | ((m & 31) << (c * 5))) >>> 0;
        const hit = tblFindP2(P2SOLVED, np);
        if (hit >= 0) {
          const d2 = c + 1 + P2SOLVED.dist[hit];
          if (d2 < maxD2 && (!best || d2 < best.d2)) best = { d2, prefix: decodePath(nenc, c + 1), slot: hit };
        }
        next.set(np, { enc: nenc, last: (m / 3) | 0 });
      }
    }
    layer = next;
  }
  return best;
}

function consider(cube, p1, bestWrap) {
  const pk2 = p2CoordsAfter(cube, p1);
  const d1 = p1.length;
  const hit = tblFindP2(P2SOLVED, pk2);
  if (hit >= 0) {
    const d2 = P2SOLVED.dist[hit];
    if (d1 + d2 < bestWrap.len) {
      const sol = reduceHTM(p1.concat(invertPath(reconstruct(P2SOLVED, hit))));
      if (sol.length < bestWrap.len) {
        bestWrap.moves = sol;
        bestWrap.len = sol.length;
      }
    }
    return;
  }
  const lb = d2minOfPk(pk2);
  if (d1 + lb >= bestWrap.len) return;
  // stash for extension
  bestWrap.pending.push({ p1, pk2, lb, d1 });
}

/**
 * Shortest solution found by meeting phase 1 (d1 <= 5+6) and looking up
 * (or extending to length 12) phase-2 solutions.
 */
export function phase1Dist(cube) {
  initTables();
  const flip = COORD.flip.get(cube);
  const twist = COORD.twist.get(cube);
  const slice = (COORD.FRtoBR.get(cube) / 24) | 0;
  return Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
}

export function solveMeet(cube, { maxLength = 20, extend = 400, maxDepth = 6 } = {}) {
  initMeet();
  if (!LAYER_A) {
    LAYER_A = makeCubeLayer();
    LAYER_B = makeCubeLayer();
  }
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const slice0 = (COORD.FRtoBR.get(cube) / 24) | 0;
  const bestWrap = { moves: null, len: maxLength + 1, pending: [], fills: [] };

  layerReset(LAYER_A);
  layerAdd(LAYER_A, packP1(flip0, twist0, slice0), 0);
  // depth 0
  {
    const s1 = tblFindP1(P1G1, packP1(flip0, twist0, slice0));
    if (s1 >= 0) consider(cube, invertPath(reconstruct(P1G1, s1)), bestWrap);
  }

  let cur = LAYER_A, nxt = LAYER_B;
  const cubeDepth = Math.max(0, Math.min(6, maxDepth));
  for (let a = 0; a < cubeDepth; a++) {
    layerReset(nxt);
    for (let oi = 0; oi < cur.fill; oi++) {
      const s = cur.occ[oi];
      const pk = cur.keys[s];
      const slice = pk % N_SLICE1;
      const t = (pk / N_SLICE1) | 0;
      const twist = t % N_TWIST;
      const flip = (t / N_TWIST) | 0;
      const nP = cur.n[s];
      for (let p = 0; p < nP; p++) {
        const enc = cur.encs[s * CUBE_CAP + p];
        const last = a === 0 ? 6 : lastFaceOf(enc, a);
        const moves = NEXT1[last];
        const remain = (cubeDepth - 1) - a;
        for (let i = 0; i < moves.length; i++) {
          const m = moves[i];
          const flip2 = T.flip[flip * 18 + m];
          const twist2 = T.twist[twist * 18 + m];
          const slice2 = (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0;
          const h = Math.max(T.sliceFlip[N_SLICE1 * flip2 + slice2], T.sliceTwist[N_SLICE1 * twist2 + slice2]);
          if (h > P1_MAXD + remain) continue;
          const np = packP1(flip2, twist2, slice2);
          const nenc = (enc | ((m & 31) << (a * 5))) >>> 0;
          layerAdd(nxt, np, nenc, h > P1_MAXD ? 1 : CUBE_CAP);
        }
      }
    }
    bestWrap.fills.push(nxt.fill);
    // evaluate new layer at depth a+1
    const depth = a + 1;
    for (let oi = 0; oi < nxt.fill; oi++) {
      const s = nxt.occ[oi];
      const s1 = tblFindP1(P1G1, nxt.keys[s]);
      if (s1 < 0) continue;
      const tail = invertPath(reconstruct(P1G1, s1));
      const nP = nxt.n[s];
      for (let p = 0; p < nP; p++) {
        const head = decodePath(nxt.encs[s * CUBE_CAP + p], depth);
        consider(cube, head.concat(tail), bestWrap);
      }
    }
    const tmp = cur; cur = nxt; nxt = tmp;
  }

  // Extend the most promising table-misses (lowest d1+d2min first).
  const pend = bestWrap.pending;
  pend.sort((x, y) => (x.d1 + x.lb) - (y.d1 + y.lb) || x.lb - y.lb);
  const lim = Math.min(extend, pend.length);
  for (let i = 0; i < lim; i++) {
    const it = pend[i];
    if (it.d1 + it.lb >= bestWrap.len) continue;
    const ext = extendP2(it.pk2, 4, bestWrap.len - it.d1);
    if (!ext) continue;
    const p2 = ext.prefix.concat(invertPath(reconstruct(P2SOLVED, ext.slot)));
    const sol = reduceHTM(it.p1.concat(p2));
    if (sol.length < bestWrap.len) {
      bestWrap.moves = sol;
      bestWrap.len = sol.length;
    }
  }
  return { moves: bestWrap.moves, pending: pend.length, fills: bestWrap.fills };
}
