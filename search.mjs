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
  initMeet();
}

/** Shortest solution found across views, two-phase, and a short ranked-premove pass. */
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

  const views = viewsOf(cube);

  function meetView(v, maxDepth, extend, premove) {
    const cap = bestLen <= 15 ? 14 : bestLen === 99 ? 20 : bestLen - 1;
    if (premove == null) {
      const r = solveMeet(v.cube, { maxLength: cap, maxDepth, extend });
      if (r.moves) consider(v.mapBack(r.moves));
      return;
    }
    const src = v.cube.clone();
    src.apply([premove]);
    const r = solveMeet(src, { maxLength: Math.max(0, cap - 1), maxDepth, extend });
    if (r.moves) consider(v.mapBack(reduceHTM([premove, ...r.moves])));
  }

  for (const v of views) {
    if (bestLen <= 14) break;
    meetView(v, 5, 20, null);
  }
  if (bestLen > 17) {
    for (const v of views) {
      if (bestLen <= 17) break;
      const r = solve(v.cube, { maxLength: bestLen - 1, first: false, nodes, perD1: true, d1Min: 0, d1Max: 13 });
      if (r.moves) consider(v.mapBack(r.moves));
    }
  }
  // Deeper meet + a few ranked premoves, only when two-phase still left a long solution.
  if (bestLen >= 20) {
    if (bestLen > 16) {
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
        for (const o of opts.slice(0, 4)) ranked.push({ v, m: o.m });
      }
      for (const cand of ranked) {
        if (bestLen <= 16) break;
        meetView(cand.v, 6, 20, cand.m);
      }
    }
  }
  return best;
}
