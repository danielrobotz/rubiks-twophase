# Multi-view two-phase Rubik's Cube solver

An entry for make.fun's [Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129).

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/danielrobotz/rubiks-twophase/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/danielrobotz/rubiks-twophase/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Kociemba two-phase search (the contest's MIT house baseline, from cubejs 1.3.2) is run on the cube and its inverse, under three orientations, and the shortest verified solution is kept. The search is bounded by a fixed node count, not the clock.
