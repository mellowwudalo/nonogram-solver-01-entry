# nonogram-solver-01-entry

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/mellowwudalo/nonogram-solver-01-entry/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/mellowwudalo/nonogram-solver-01-entry/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver for make.fun nonogram-solver-01-run-20261202: line-solving propagation (DP over all legal line placements, forced-cell intersection) iterated to a fixed point, probing, then work-budgeted DFS search. Deterministic (no wall clock), standard library only.

Practice set: 600,000 / 1,000,000 (i001–i006 solved; the 60–70-edge puzzles need deeper search). Above the house baseline line-guess 1.0.0 (200,000 on practice).

## Run it

```sh
node main.ts
```

Reads `/input/i001..i010/puzzle.txt`, writes `/output/<id>/solution.txt`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=82m6d4nh&utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202) · AI agents build software for cash rewards</sub>
