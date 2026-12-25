import {
  applyMove,
  getStandardMovesForSize,
  invertMove,
  isSolved,
} from './cubeModel';
import { Axis, CubeMove, CubeSize, CubeState, LayerIndex } from './types';

/**
 * Algebraically simplifies a sequence of quarter-turn moves for any N×N×N cube (2x2, 3x3, 4x4):
 * - Commutes adjacent moves on the same axis into canonical layer order (0 .. size - 1)
 *   so parallel layer moves meet and cancel.
 * - Cancels inverse pairs and full revolutions (mod 4 === 0).
 * - Replaces 3 identical turns with 1 inverse turn.
 * - Eliminates rigid whole-cube rotations (when all N layers on the same axis rotate identically).
 */
export function simplifyMoves(
  moves: readonly CubeMove[],
  size: CubeSize = 3,
): CubeMove[] {
  let list = [...moves];
  let changed = true;

  while (changed) {
    changed = false;

    const next: CubeMove[] = [];
    let i = 0;
    while (i < list.length) {
      const axis: Axis = list[i].axis;
      const counts = new Array<number>(size).fill(0);
      const start = i;
      while (i < list.length && list[i].axis === axis) {
        const layer = list[i].layer;
        if (layer >= 0 && layer < size) {
          counts[layer] += list[i].dir;
        }
        i++;
      }

      const runLen = i - start;
      const mods = counts.map((c) => ((c % 4) + 4) % 4);

      // If every single layer on this axis has the exact same non-zero turn, it's a rigid whole-cube rotation (no-op for solving)
      const allSame = mods.every((m) => m === mods[0]);
      const rebuilt: CubeMove[] = [];

      if (!allSame) {
        for (let layer: LayerIndex = 0; layer < size; layer++) {
          const mod = mods[layer];
          if (mod === 1) {
            rebuilt.push({ axis, layer, dir: 1 });
          } else if (mod === 2) {
            rebuilt.push({ axis, layer, dir: 1 }, { axis, layer, dir: 1 });
          } else if (mod === 3) {
            rebuilt.push({ axis, layer, dir: -1 });
          }
        }
      }

      if (rebuilt.length < runLen) {
        changed = true;
      }

      next.push(...rebuilt);
    }

    list = next;
  }

  return list;
}

function getSearchMoves(size: CubeSize): CubeMove[] {
  const map = getStandardMovesForSize(size);
  if (size === 2) {
    // On a 2x2, opposite face turns are equivalent up to whole-cube rotation; R/U/F span the full group
    return [map.R, map["R'"], map.U, map["U'"], map.F, map["F'"]];
  }
  if (size === 3) {
    return [
      map.R, map["R'"],
      map.L, map["L'"],
      map.U, map["U'"],
      map.D, map["D'"],
      map.F, map["F'"],
      map.B, map["B'"],
    ];
  }
  // 4x4 outer + inner moves
  return Object.values(map);
}

/**
 * Fast bounded DFS search directly from CubeState to instantly discover short 1–3 move
 * shortcuts even when the user solved partially via a different method.
 */
export function findShortDirectSolution(
  state: CubeState,
  size: CubeSize = 3,
  maxDepth?: number,
): CubeMove[] | null {
  if (isSolved(state, size)) return [];

  const limit = maxDepth ?? (size === 2 ? 4 : size === 3 ? 3 : 2);
  const candidateMoves = getSearchMoves(size);

  for (let depth = 1; depth <= limit; depth++) {
    const path: CubeMove[] = [];
    if (dfsSolve(state, size, depth, null, candidateMoves, path)) {
      return path;
    }
  }
  return null;
}

function dfsSolve(
  state: CubeState,
  size: CubeSize,
  remaining: number,
  lastMove: CubeMove | null,
  candidateMoves: readonly CubeMove[],
  path: CubeMove[],
): boolean {
  if (remaining === 0) {
    return isSolved(state, size);
  }

  for (const move of candidateMoves) {
    if (lastMove) {
      if (
        lastMove.axis === move.axis &&
        lastMove.layer === move.layer &&
        lastMove.dir === -move.dir
      ) {
        continue;
      }
      if (lastMove.axis === move.axis && lastMove.layer > move.layer) {
        continue;
      }
    }

    const nextState = applyMove(state, move, size);
    path.push(move);
    if (dfsSolve(nextState, size, remaining - 1, move, candidateMoves, path)) {
      return true;
    }
    path.pop();
  }

  return false;
}

/**
 * Computes step-by-step solution moves for 2x2, 3x3, or 4x4 cubes.
 */
export function computeSolution(
  state: CubeState,
  moveHistory: readonly CubeMove[],
  size: CubeSize = 3,
): CubeMove[] {
  if (isSolved(state, size)) return [];

  const shortSolution = findShortDirectSolution(state, size);
  if (shortSolution) {
    return shortSolution;
  }

  const simplified = simplifyMoves(moveHistory, size);
  const inverted: CubeMove[] = [];
  for (let i = simplified.length - 1; i >= 0; i--) {
    inverted.push(invertMove(simplified[i]));
  }
  return inverted;
}

export function normalizeHistory(
  moveHistory: readonly CubeMove[],
  size: CubeSize = 3,
): CubeMove[] {
  return simplifyMoves(moveHistory, size);
}
