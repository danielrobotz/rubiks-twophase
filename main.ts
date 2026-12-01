// Multi-view two-phase Rubik's Cube solver plus a short meet-in-the-middle
// premove pass for make.fun rubiks-cube-solver-01-run-20261129.
// Search counts nodes only, never the clock, so two runs write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initSearch, search, improveMeet } from './search.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Fixed work per cube: 6-view two-phase, then ranked meet-premoves on leftovers.
const NODES = 10_000_000;

initSearch();
const jobs = [];
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  jobs.push({ id, cube, moves: search(cube, { nodes: NODES }) ?? [] });
}
for (const job of jobs) {
  job.moves = improveMeet(job.cube, job.moves) ?? [];
}
for (const job of jobs) {
  mkdirSync(join(O, job.id), { recursive: true });
  writeFileSync(join(O, job.id, 'solution.txt'), job.moves.map(moveName).join(' ') + '\n');
}
