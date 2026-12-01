// Multi-view wrapper around the kit's two-phase solver: the cube and its inverse,
// each under three whole-cube orientations so the two-phase UD axis may lie along
// any of the cube's three axes. Every search is a fixed node budget, never a clock.

import { Cube, FACES } from './cube.mjs';
import { initTables, initMeet, solve, solveMeet, reduceHTM, phase1Dist } from './twophase.mjs';

function faceletCoords() {
  const out = [];
  const seq = [-1, 0, 1];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ x: seq[c], y: 1.5, z: seq[r] });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ x: 1.5, y: seq[2 - r], z: seq[2 - c] });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ x: seq[c], y: seq[2 - r], z: 1.5 });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ x: seq[c], y: -1.5, z: -seq[r] });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ x: -1.5, y: seq[2 - r], z: seq[c] });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ x: seq[2 - c], y: seq[2 - r], z: -1.5 });
  return out;
}

function nearestFacelet(coords, x, y, z) {
  let best = 0, bd = 1e9;
  for (let i = 0; i < 54; i++) {
    const d = (coords[i].x - x) ** 2 + (coords[i].y - y) ** 2 + (coords[i].z - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function makePerm(fwd) {
  const coords = faceletCoords();
  const p = new Int16Array(54);
  for (let old = 0; old < 54; old++) {
    const { x, y, z } = coords[old];
    const [nx, ny, nz] = fwd(x, y, z);
    p[nearestFacelet(coords, nx, ny, nz)] = old;
  }
  return p;
}

const ROT_X = makePerm((x, y, z) => [x, -z, y]);
const ROT_Y = makePerm((x, y, z) => [-z, y, x]);
const ORIENTS = [[], [ROT_X], [ROT_Y]];

function applyPerm(s, p) {
  const a = new Array(54);
  for (let i = 0; i < 54; i++) a[i] = s[p[i]];
  return a.join('');
}

function relabel(s) {
  const map = {};
  for (let i = 0; i < 6; i++) map[s[9 * i + 4]] = FACES[i];
  return [...s].map((c) => map[c]).join('');
}

function orient(cube, perms) {
  let s = cube.toFacelets();
  for (const p of perms) s = applyPerm(s, p);
  const c = Cube.fromFacelets(relabel(s));
  if (!c) throw new Error('orientation produced no cube');
  return c;
}

function invFaceOf(perms) {
  let s = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
  for (const p of perms) s = applyPerm(s, p);
  const inv = {};
  for (let i = 0; i < 6; i++) inv[FACES[i]] = s[9 * i + 4];
  return inv;
}

function mapMoves(moves, invFace) {
  return moves.map((m) => FACES.indexOf(invFace[FACES[(m / 3) | 0]]) * 3 + (m % 3));
}

function invertMoves(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) out.push(((moves[i] / 3) | 0) * 3 + (2 - (moves[i] % 3)));
  return out;
}

function inverseCube(c) {
  const inv = new Cube();
  for (let p = 0; p < 8; p++) {
    inv.cp[c.cp[p]] = p;
    inv.co[c.cp[p]] = (3 - c.co[p]) % 3;
  }
  for (let p = 0; p < 12; p++) {
    inv.ep[c.ep[p]] = p;
    inv.eo[c.ep[p]] = c.eo[p];
  }
  return inv;
}


/** Six (oriented cube, map-back) views: 3 axes × cube/inverse. */
export function viewsOf(cube) {
  const out = [];
  for (const perms of ORIENTS) {
    const oc = orient(cube, perms);
    const invFace = invFaceOf(perms);
    for (const dir of [0, 1]) {
      const src = dir === 0 ? oc : inverseCube(oc);
      out.push({
        cube: src,
        mapBack(moves) {
          let mv = moves.slice();
          if (dir === 1) mv = invertMoves(mv);
          if (perms.length) mv = mapMoves(mv, invFace);
          return mv;
        },
      });
    }
  }
  return out;
}

export function initSearch() {
  initTables();
}

/** Six-view two-phase search. Meet tables are not built here, so this stays lean. */
export function search(cube, { nodes = 10_000_000 } = {}) {
  let best = null;
  let bestLen = 99;

  function consider(mv) {
    const red = reduceHTM(mv);
    if (red.length >= bestLen) return;
    if (!cube.clone().apply(red).isSolved()) return;
    best = red;
    bestLen = red.length;
  }

  for (const v of viewsOf(cube)) {
    if (bestLen <= 14) break;
    const r = solve(v.cube, { maxLength: bestLen === 99 ? 22 : bestLen - 1, first: false, nodes });
    if (r.moves) consider(v.mapBack(r.moves));
  }
  return best;
}

/**
 * After every cube has a two-phase solution, try a short ranked-premove meet
 * search on leftover 20-move (or unsolved) cubes. Builds meet tables once.
 */
export function improveMeet(cube, moves, { maxLength = 20 } = {}) {
  const startLen = moves && moves.length ? moves.length : 99;
  if (startLen < 20) return moves;
  initMeet();
  let best = moves && moves.length ? moves.slice() : null;
  let bestLen = startLen;
  function consider(mv) {
    const red = reduceHTM(mv);
    if (red.length >= bestLen) return;
    if (!cube.clone().apply(red).isSolved()) return;
    best = red;
    bestLen = red.length;
  }
  const views = viewsOf(cube);
  const ranked = [];
  const nViews = Math.min(3, views.length);
  for (let vi = 0; vi < nViews; vi++) {
    const v = views[vi];
    const opts = [];
    for (let m = 0; m < 18; m++) {
      const src = v.cube.clone();
      src.apply([m]);
      opts.push({ m, h: phase1Dist(src) });
    }
    opts.sort((a, b) => a.h - b.h || a.m - b.m);
    for (const o of opts.slice(0, 2)) ranked.push({ v, m: o.m });
  }
  for (const cand of ranked) {
    if (bestLen <= 16) break;
    const src = cand.v.cube.clone();
    src.apply([cand.m]);
    const r = solveMeet(src, { maxLength: Math.max(0, bestLen - 2), maxDepth: 6, extend: 20 });
    if (r.moves) consider(cand.v.mapBack(reduceHTM([cand.m, ...r.moves])));
  }
  return best;
}
