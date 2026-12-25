import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMove,
  applyMoves,
  computeDragMove,
  createSolvedCube,
  describeMove,
  generateScramble,
  getSolvedFaces,
  getStandardMovesForSize,
  invertMove,
  isSolved,
} from './cubeModel';
import { computeSolution, simplifyMoves } from './solver';
import { CubeSize } from './types';

function makeSeededRng(seedVal: number) {
  let seed = seedVal;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

test('fresh 2x2, 3x3, and 4x4 cubes start solved with exact exterior cubie counts', () => {
  const c2 = createSolvedCube(2);
  const c3 = createSolvedCube(3);
  const c4 = createSolvedCube(4);

  assert.equal(c2.length, 8);
  assert.equal(c3.length, 26);
  assert.equal(c4.length, 56);

  assert.equal(isSolved(c2, 2), true);
  assert.equal(isSolved(c3, 3), true);
  assert.equal(isSolved(c4, 4), true);
});

test('every standard move on 2x2, 3x3, and 4x4 (including 4x4 inner slices) has order 4 and exact inverse', () => {
  for (const size of [2, 3, 4] as CubeSize[]) {
    const base = createSolvedCube(size);
    const moves = getStandardMovesForSize(size);

    for (const [name, move] of Object.entries(moves)) {
      const once = applyMove(base, move, size);
      assert.equal(isSolved(once, size), false, `${size}x${size} ${name} should change state`);

      const undone = applyMove(once, invertMove(move), size);
      assert.equal(isSolved(undone, size), true, `${size}x${size} ${name} + inverse should be solved`);

      const fourTimes = applyMoves(base, [move, move, move, move], size);
      assert.equal(isSolved(fourTimes, size), true, `${size}x${size} ${name} x4 should return to solved`);
    }
  }
});

test('sexy move (R U R\' U\') repeated 6 times returns to solved state on 2x2, 3x3, and 4x4', () => {
  for (const size of [2, 3, 4] as CubeSize[]) {
    const base = createSolvedCube(size);
    const m = getStandardMovesForSize(size);
    const sexy = [m.R, m.U, m["R'"], m["U'"]];

    let current = base;
    for (let i = 0; i < 6; i++) {
      current = applyMoves(current, sexy, size);
      if (i < 5) {
        assert.equal(isSolved(current, size), false);
      }
    }
    assert.equal(isSolved(current, size), true);
  }
});

test('simplifyMoves cancels inverses, commutes parallel slices, and drops whole-cube rotations', () => {
  const m3 = getStandardMovesForSize(3);
  const reduced = simplifyMoves([m3.R, m3.L, m3["R'"]], 3);
  assert.equal(reduced.length, 1);
  assert.deepEqual(reduced[0], m3.L);

  const triple = simplifyMoves([m3.U, m3.U, m3.U], 3);
  assert.equal(triple.length, 1);
  assert.deepEqual(triple[0], m3["U'"]);

  // Whole-cube rotation on 2x2 (both x=0 and x=1 turning dir=-1) cancels to empty
  const whole2 = simplifyMoves(
    [
      { axis: 'x', layer: 0, dir: -1 },
      { axis: 'x', layer: 1, dir: -1 },
    ],
    2,
  );
  assert.equal(whole2.length, 0);
});

test('deterministic scramble + computeSolution solves 2x2, 3x3, and 4x4 back to solved state', () => {
  for (const size of [2, 3, 4] as CubeSize[]) {
    const rng = makeSeededRng(100 + size * 37);
    const base = createSolvedCube(size);
    const scramble = generateScramble(size, undefined, rng);
    const scrambled = applyMoves(base, scramble, size);

    assert.equal(isSolved(scrambled, size), false, `${size}x${size} scramble must mix cube`);

    const solution = computeSolution(scrambled, scramble, size);
    assert.ok(solution.length > 0);
    assert.ok(solution.length <= scramble.length);

    const solved = applyMoves(scrambled, solution, size);
    assert.equal(isSolved(solved, size), true, `${size}x${size} solution must restore solved state`);
  }
});

test('computeDragMove maps face clicks and inner slices accurately on 2x2, 3x3, and 4x4', () => {
  const m3 = getStandardMovesForSize(3);
  const uMove = computeDragMove(
    { x: 2, y: 2, z: 2 },
    { x: 0, y: 0, z: 1 },
    { x: -1, y: 0, z: 0 },
  );
  assert.deepEqual(uMove, m3.U);

  // 4x4 inner right slice drag (x = 2, clicking front face z = 3 and dragging up +Y -> 2R)
  const m4 = getStandardMovesForSize(4);
  const innerRight = computeDragMove(
    { x: 2, y: 1, z: 3 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 1, z: 0 },
  );
  assert.deepEqual(innerRight, m4['2R']);

  const desc4 = describeMove(m4["2R'"], 4);
  assert.equal(desc4.notation, "2R'");
  assert.equal(desc4.clockwiseFromFace, false);
});

test('getSolvedFaces accurately counts completed faces on 2x2, 3x3, and 4x4', () => {
  for (const size of [2, 3, 4] as CubeSize[]) {
    const solved = createSolvedCube(size);
    assert.equal(getSolvedFaces(solved, size).length, 6);

    const m = getStandardMovesForSize(size);
    // Single outer turn R leaves R (px) and L (nx) intact -> exactly 2 solved faces
    const afterR = applyMove(solved, m.R, size);
    const facesAfterR = getSolvedFaces(afterR, size);
    assert.equal(facesAfterR.length, 2);
    assert.ok(facesAfterR.some((f) => f.face === 'px'));
    assert.ok(facesAfterR.some((f) => f.face === 'nx'));

    // R then U leaves only L (nx) intact? Wait: U messes up px, nx, pz, nz and keeps py, ny? Let's verify exact count:
    // After R + U: only ny (bottom) has untouched original stickers? Actually R moved bottom-right edge out of ny, so 0 faces solved!
    const afterRU = applyMove(afterR, m.U, size);
    const afterRUF = applyMove(afterRU, m.F, size);
    assert.equal(getSolvedFaces(afterRUF, size).length, 0);
  }
});
