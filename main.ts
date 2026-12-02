// Nonogram solver v2: v1's exact line solving (fwd/bwd DP) to a fixed point,
// single-cell probing, and depth-first search over cells, all counted in
// line solves (work) -- never the wall clock, so two runs agree byte for byte.
//
// v2 hardening (mid-tier budget tail): v1's 200k per-puzzle cap clipped the
// mid tier's long work tail (observed need up to ~262k), flipping ~1 set in
// 9 to 500,000. v2 reallocates budget: the 60-70 tier (proven out of reach
// for this method family) drops to a 40k token attempt, the mid tier rises
// to 500k, and any still-unsolved small/mid puzzle climbs a fixed
// deterministic strategy ladder -- transposed orientation, swapped branch
// value order, then look-ahead -- each rung with its own work cap, all
// under one global work budget. An unsolved puzzle is answered with the
// all-empty grid, which is validly formatted (0 points either way).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const U = 0, F = 1, E = 2;

function makeSolver(p) {
  const W = p.width, H = p.height;
  const maxL = Math.max(W, H);
  let maxK = 0;
  for (const c of [...p.rows, ...p.cols]) if (c.length > maxK) maxK = c.length;
  const S1 = maxL + 2, S2 = maxL + 2;
  // scratch, reused across all line solves of this puzzle
  const fwd = new Uint8Array((maxK + 1) * S1);
  const bwd = new Uint8Array((maxK + 1) * S2);
  const noF = new Int32Array(maxL + 1);
  const noE = new Int32Array(maxL + 1);
  const canE = new Uint8Array(maxL);
  const mark = new Int32Array(maxL + 1);
  const rowBuf = new Int8Array(W), rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H), colOut = new Int8Array(H);
  let work = 0;

  // Solve one line exactly; write forced cells into out (same length as line).
  // Returns false on contradiction.
  function solveLine(line, clue, out) {
    const L = line.length, k = clue.length;
    const W1 = L + 1;
    // The scratch fwd/bwd arrays are reused across calls; entries fwd[j][0]
    // (j>=1) are never written by the DP loops below but ARE read, so stale
    // values from a previous line would corrupt the placement count. Zero
    // both tables every call (they are small).
    fwd.fill(0);
    bwd.fill(0);
    for (let i = 0; i < L; i++) {
      noF[i + 1] = noF[i] + (line[i] === F ? 1 : 0);
      noE[i + 1] = noE[i] + (line[i] === E ? 1 : 0);
    }
    // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0,i)
    for (let i = 0; i <= L; i++) fwd[i] = noF[i] === 0 ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      const base = j * W1, pbase = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let ok = 0;
        if (line[i - 1] !== F && fwd[base + i - 1]) ok = 1;
        const s = i - len;
        if (!ok && s >= 0 && noE[i] - noE[s] === 0) {
          if (j === 1) ok = fwd[s] ? 1 : 0;
          else if (s >= 1 && line[s - 1] !== F) ok = fwd[pbase + s - 1] ? 1 : 0;
        }
        fwd[base + i] = ok;
      }
    }
    if (!fwd[k * W1 + L]) return false;
    const W2 = L + 2;
    for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noF[L] - noF[i] === 0 ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j];
      const base = j * W2, nbase = (j + 1) * W2;
      for (let i = L - 1; i >= 0; i--) {
        let ok = 0;
        if (line[i] !== F && bwd[base + i + 1]) ok = 1;
        const e = i + len;
        if (!ok && e <= L && noE[e] - noE[i] === 0) {
          if (j === k - 1) ok = bwd[k * W2 + e] ? 1 : 0;
          else if (e < L && line[e] !== F) ok = bwd[nbase + e + 1] ? 1 : 0;
        }
        bwd[base + i] = ok;
      }
    }
    for (let c = 0; c < L; c++) {
      if (line[c] === F) { out[c] = F; canE[c] = 0; continue; }
      let ce = 0;
      for (let j = 0; j <= k; j++) {
        if (fwd[j * W1 + c] && bwd[j * W2 + c + 1]) { ce = 1; break; }
      }
      canE[c] = ce;
    }
    for (let i = 0; i <= L; i++) mark[i] = 0;
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      const base = j * W1;
      for (let s = 0; s + len <= L; s++) {
        if (noE[s + len] - noE[s] !== 0) continue;
        let left;
        if (j === 0) left = fwd[s] ? 1 : 0;
        else left = (s >= 1 && line[s - 1] !== F && fwd[base + s - 1]) ? 1 : 0;
        if (!left) continue;
        const e = s + len;
        let right;
        if (j === k - 1) right = bwd[k * W2 + e] ? 1 : 0;
        else right = (e < L && line[e] !== F && bwd[(j + 1) * W2 + e + 1]) ? 1 : 0;
        if (!right) continue;
        mark[s]++; mark[e]--;
      }
    }
    let run = 0;
    for (let c = 0; c < L; c++) {
      run += mark[c];
      const f = run > 0, e = canE[c] === 1;
      if (!f && !e) return false;
      out[c] = f && e ? U : f ? F : E; // always write every cell: the out buffer is shared, and a stale value for a FILLED cell would flip it back to EMPTY
    }
    return true;
  }

  // Propagate to fixpoint on grid g (in place). dirtyRow/dirtyCol Uint8Arrays or null (=all).
  // Returns 'solved' | 'stuck' | 'contra' | 'budget'.
  function propagate(g, budget, dR, dC) {
    const rDirty = dR || new Uint8Array(H).fill(1);
    const cDirty = dC || new Uint8Array(W).fill(1);
    for (let more = true; more;) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rDirty[y]) continue;
        rDirty[y] = 0;
        let unk = 0;
        for (let x = 0; x < W; x++) { rowBuf[x] = g[y * W + x]; if (rowBuf[x] === U) unk++; }
        if (!unk) continue;
        if (++work > budget) return 'budget';
        if (!solveLine(rowBuf, p.rows[y], rowOut)) return 'contra';
        for (let x = 0; x < W; x++) if (rowOut[x] !== rowBuf[x]) { g[y * W + x] = rowOut[x]; cDirty[x] = 1; more = true; }
      }
      for (let x = 0; x < W; x++) {
        if (!cDirty[x]) continue;
        cDirty[x] = 0;
        let unk = 0;
        for (let y = 0; y < H; y++) { colBuf[y] = g[y * W + x]; if (colBuf[y] === U) unk++; }
        if (!unk) continue;
        if (++work > budget) return 'budget';
        if (!solveLine(colBuf, p.cols[x], colOut)) return 'contra';
        for (let y = 0; y < H; y++) if (colOut[y] !== colBuf[y]) { g[y * W + x] = colOut[y]; rDirty[y] = 1; more = true; }
      }
    }
    for (let i = 0; i < g.length; i++) if (g[i] === U) return 'stuck';
    // A line can become fully determined via the other dimension without its
    // own solveLine ever seeing the complete line, so a no-unknown grid is
    // NOT automatically valid. Verify every clue before declaring solved
    // (this is the kit's lineSolve verify() safety net).
    if (!verifyGrid(g)) return 'contra';
    return 'solved';
  }

  // Direct clue check of a fully-determined grid (O(W*H), no work counted).
  function verifyGrid(g) {
    for (let y = 0; y < H; y++) {
      const clue = p.rows[y];
      let j = 0, run = 0;
      for (let x = 0; x < W; x++) {
        if (g[y * W + x] === F) run++;
        else if (run > 0) { if (j >= clue.length || clue[j] !== run) return false; j++; run = 0; }
      }
      if (run > 0) { if (j >= clue.length || clue[j] !== run) return false; j++; }
      if (j !== clue.length) return false;
    }
    for (let x = 0; x < W; x++) {
      const clue = p.cols[x];
      let j = 0, run = 0;
      for (let y = 0; y < H; y++) {
        if (g[y * W + x] === F) run++;
        else if (run > 0) { if (j >= clue.length || clue[j] !== run) return false; j++; run = 0; }
      }
      if (run > 0) { if (j >= clue.length || clue[j] !== run) return false; j++; }
      if (j !== clue.length) return false;
    }
    return true;
  }

  function trial(g, cell, value, budget) {
    const g2 = g.slice();
    g2[cell] = value;
    const dR = new Uint8Array(H), dC = new Uint8Array(W);
    dR[(cell / W) | 0] = 1; dC[cell % W] = 1;
    const st = propagate(g2, budget, dR, dC);
    return { g: g2, st };
  }

  // Probing: try each unknown cell both ways; force what contradicts; set
  // cells both trials agree on. opts: {maxCells} limit cells tried per pass.
  function probe(g, budget, maxCells) {
    let st = propagate(g, budget);
    if (st !== 'stuck' || work > budget) return st;
    for (let moved = true; moved;) {
      moved = false;
      let tried = 0;
      for (let cell = 0; cell < g.length; cell++) {
        if (g[cell] !== U) continue;
        if (tried++ >= maxCells) break;
        const a = trial(g, cell, F, budget);
        if (a.st === 'solved') { g.set(a.g); return 'solved'; }
        const b = trial(g, cell, E, budget);
        if (work > budget) return 'budget';
        if (b.st === 'solved' && a.st === 'contra') { g.set(b.g); return 'solved'; }
        if (a.st === 'contra' && b.st === 'contra') return 'contra';
        let changed = false;
        if (a.st === 'contra') { g.set(b.g); changed = true; }
        else if (b.st === 'contra') { g.set(a.g); changed = true; }
        else {
          for (let i = 0; i < g.length; i++) {
            if (g[i] === U && a.g[i] !== U && a.g[i] === b.g[i]) { g[i] = a.g[i]; changed = true; }
          }
          if (changed) {
            st = propagate(g, budget);
            if (st !== 'stuck') return st;
          }
        }
        if (changed) moved = true;
      }
    }
    return 'stuck';
  }

  function branchCell(g) {
    let best = -1, bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0, first = -1;
      for (let x = 0; x < W; x++) if (g[y * W + x] === U) { n++; if (first < 0) first = y * W + x; }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    for (let x = 0; x < W; x++) {
      let n = 0, first = -1;
      for (let y = 0; y < H; y++) if (g[y * W + x] === U) { n++; if (first < 0) first = y * W + x; }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    return best;
  }

  // Look-ahead: trial both values for each unknown cell of the most
  // constrained line; force contradictions, else return the cell whose two
  // trials differ most (most informative branch). Returns {cell} or {solved}
  // or {forced:true} (g changed) or null.
  function lookahead(g, budget, maxCells) {
    // find line with fewest unknowns
    let bx = -1, by = -1, bn = Infinity, isRow = true;
    for (let y = 0; y < H; y++) {
      let n = 0;
      for (let x = 0; x < W; x++) if (g[y * W + x] === U) n++;
      if (n > 0 && n < bn) { bn = n; by = y; isRow = true; }
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      for (let y = 0; y < H; y++) if (g[y * W + x] === U) n++;
      if (n > 0 && n < bn) { bn = n; bx = x; isRow = false; }
    }
    if (bn === Infinity) return null;
    const cells = [];
    if (isRow) { for (let x = 0; x < W && cells.length < maxCells; x++) if (g[by * W + x] === U) cells.push(by * W + x); }
    else { for (let y = 0; y < H && cells.length < maxCells; y++) if (g[y * W + bx] === U) cells.push(y * W + bx); }
    let bestCell = -1, bestScore = -1;
    for (const cell of cells) {
      const a = trial(g, cell, F, budget);
      if (a.st === 'solved') return { solved: a.g };
      if (work > budget) return { budget: true };
      const b = trial(g, cell, E, budget);
      if (b.st === 'solved') return { solved: b.g };
      if (work > budget) return { budget: true };
      if (a.st === 'contra' && b.st === 'contra') return { contra: true };
      if (a.st === 'contra') { g.set(b.g); return { forced: true }; }
      if (b.st === 'contra') { g.set(a.g); return { forced: true }; }
      // score = number of cells where the two trials disagree
      let diff = 0;
      for (let i = 0; i < g.length; i++) if (a.g[i] !== b.g[i]) diff++;
      if (diff > bestScore) { bestScore = diff; bestCell = cell; }
    }
    return { cell: bestCell };
  }

  function solve(budget, opts) {
    work = 0;
    let nodes = 0;
    const probeDepth = opts.probeDepth ?? 0;
    const probeCells = opts.probeCells ?? Infinity;
    const useLA = !!opts.lookahead;
    const laCells = opts.laCells ?? 16;
    const order = opts.order ?? [F, E];
    const dfs = (g, depth) => {
      if (work > budget) return null;
      nodes++;
      let st;
      if (depth <= probeDepth) st = probe(g, budget, probeCells);
      else st = propagate(g, budget);
      if (st === 'solved') return g;
      if (st !== 'stuck') return null;
      let cell = -1;
      if (useLA) {
        for (;;) {
          const la = lookahead(g, budget, laCells);
          if (!la) return null;
          if (la.solved) return la.solved;
          if (la.budget || la.contra) return null;
          if (la.forced) {
            st = propagate(g, budget);
            if (st === 'solved') return g;
            if (st !== 'stuck') return null;
            continue;
          }
          cell = la.cell;
          break;
        }
      } else {
        cell = branchCell(g);
      }
      if (cell < 0) return null;
      for (const v of order) {
        const g2 = g.slice();
        g2[cell] = v;
        const r = dfs(g2, depth + 1);
        if (r) return r;
        if (work > budget) return null;
      }
      return null;
    };
    const sol = dfs(new Int8Array(W * H), 0);
    return { sol, work, nodes };
  }

  return { solve, probe: (g, budget) => probe(g, budget, Infinity), propagate: (g, budget) => propagate(g, budget), get work() { return work; } };
}

// ---- driver ----
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return { width, height, rows: lines.slice(1, 1 + height).map(clue), cols: lines.slice(1 + height, 1 + height + width).map(clue) };
}

const transposePuzzle = (p) => ({ width: p.height, height: p.width, rows: p.cols, cols: p.rows });
// gt is a solution of transposePuzzle(p): gt[y'][x'] with y' in [0,p.width),
// x' in [0,p.height). The original grid is g[y][x] = gt[x][y].
function untranspose(gt, p) {
  const g = new Int8Array(p.width * p.height);
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++)
      g[y * p.width + x] = gt[x * p.height + y];
  return g;
}

// Budgets are all in work units (line solves), never time. GLOBAL_BUDGET is
// the hard ceiling across both passes; per-attempt caps bind first.
const GLOBAL_BUDGET = 1200000;
let globalWork = 0;
const attempt = (puzzle, cap, opts) => {
  const budget = Math.min(cap, Math.max(0, GLOBAL_BUDGET - globalWork));
  if (budget <= 0) return null;
  const r = makeSolver(puzzle).solve(budget, opts);
  globalWork += r.work;
  return r.sol;
};

const entries = [];
for (const id of readdirSync(I).sort()) {
  const p = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  entries.push({ id, p, size: Math.max(p.width, p.height), sol: null });
}

// Pass 1: v1 strategy everywhere; budget reallocated by tier (mid up, big
// down -- the big tier's extra budget bought nothing in any tested set).
for (const e of entries) {
  const cap = e.size <= 30 ? 50000 : e.size <= 50 ? 500000 : 40000;
  e.sol = attempt(e.p, cap, { probeDepth: 99 });
}

// Pass 2: deterministic strategy ladder, only for unsolved small/mid
// puzzles (the big tier is out of scope by design). Fixed rung order:
// transposed orientation -> swapped branch value order -> look-ahead.
for (const e of entries) {
  if (e.sol || e.size > 50) continue;
  const tp = transposePuzzle(e.p);
  const gt = attempt(tp, 500000, { probeDepth: 99 });
  if (gt) { e.sol = untranspose(gt, e.p); continue; }
  e.sol = attempt(e.p, 500000, { probeDepth: 99, order: [E, F] });
  if (e.sol) continue;
  e.sol = attempt(e.p, 300000, { probeDepth: 0, lookahead: true });
}

for (const e of entries) {
  // Fallback for an unsolved puzzle: the all-empty grid. It is validly
  // formatted (0 points either way); forced cells would not change that.
  const grid = e.sol ?? new Int8Array(e.p.width * e.p.height);
  const rows = [];
  for (let y = 0; y < e.p.height; y++) {
    let line = '';
    for (let x = 0; x < e.p.width; x++) line += grid[y * e.p.width + x] === 1 ? '#' : '.';
    rows.push(line);
  }
  mkdirSync(join(O, e.id), { recursive: true });
  writeFileSync(join(O, e.id, 'solution.txt'), rows.join('\n') + '\n');
}
