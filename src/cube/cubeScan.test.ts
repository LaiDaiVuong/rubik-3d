import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Cube = require('../../server/vendor/cube.cjs') as {
  initSolver: () => void;
  fromString: (str: string) => { isSolved: () => boolean; solve: () => string };
};
require('../../server/vendor/solve.cjs');
import {
  applyMoves,
  createSolvedCube,
  generateScramble,
  isSolved,
} from './cubeModel';
import {
  build2x2SolveDescriptor,
  cubeStateToScannedFaces,
  parseAlgorithmToMoves,
  rotateFaceGridCW,
  scannedFacesToCubeState,
  scannedFacesToKociembaString,
  validatePhysicalCubeState,
  validateScannedFaces,
} from './cubeScan';

test('facelet mapping round-trips cleanly between CubeState and ScannedFacesMap for 2x2, 3x3, and 4x4', () => {
  for (const size of [2, 3, 4] as const) {
    const solved = createSolvedCube(size);
    const scramble = generateScramble(size, 12, () => 0.42);
    const scrambled = applyMoves(solved, scramble, size);
    const faces = cubeStateToScannedFaces(scrambled, size);
    const validation = validateScannedFaces(faces, size);
    assert.equal(validation.errorVi, null);
    assert.equal(validation.countsBalanced, true);

    const rebuilt = scannedFacesToCubeState(faces, size);
    assert.ok(rebuilt);
    const roundTripped = cubeStateToScannedFaces(rebuilt, size);
    assert.deepEqual(roundTripped, faces);
  }
});

test('rotateFaceGridCW rotates a 3x3 grid 90 degrees clockwise accurately', () => {
  const input = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual(rotateFaceGridCW(input, 3), [6, 3, 0, 7, 4, 1, 8, 5, 2]);
});

test('scanned 3x3 Kociemba conversion solves back to solved state via cubejs', () => {
  Cube.initSolver();
  const solved = createSolvedCube(3);
  const sampleAlgs = [
    "R U R' U'",
    "F R U' R' U' R U R' F'",
    "R U2 D' L F B' R' U",
  ];

  for (const alg of sampleAlgs) {
    const moves = parseAlgorithmToMoves(alg, 3);
    const scrambled = applyMoves(solved, moves, 3);
    const faces = cubeStateToScannedFaces(scrambled, 3);
    const kociembaStr = scannedFacesToKociembaString(faces);
    assert.ok(kociembaStr);

    const cube = Cube.fromString(kociembaStr);
    const solutionAlg = cube.solve();
    const solutionMoves = parseAlgorithmToMoves(solutionAlg, 3);
    const afterSolve = applyMoves(scrambled, solutionMoves, 3);
    assert.equal(isSolved(afterSolve, 3), true, `Failed to solve alg: ${alg}`);
  }
});

test('scanned 2x2 cube converts and solves cleanly for both even and odd corner parity', () => {
  const solved = createSolvedCube(2);
  const sampleAlgs = [
    'U', // odd parity!
    "R U R' U'",
    "R U' F R' U F",
  ];

  for (const alg of sampleAlgs) {
    const moves = parseAlgorithmToMoves(alg, 2);
    const scrambled = applyMoves(solved, moves, 2);
    const faces = cubeStateToScannedFaces(scrambled, 2);
    const desc = build2x2SolveDescriptor(faces);
    assert.ok('kociembaString' in desc, `Unexpected error for ${alg}: ${'errorVi' in desc ? desc.errorVi : ''}`);

    const cube = Cube.fromString(desc.kociembaString);
    const rawSol = cube.isSolved() ? '' : cube.solve();
    const fullSolStr = [...desc.prefixNotation, ...rawSol.split(/\s+/).filter(Boolean)].join(' ');
    const solutionMoves = parseAlgorithmToMoves(fullSolStr, 2);
    const afterSolve = applyMoves(scrambled, solutionMoves, 2);
    assert.equal(isSolved(afterSolve, 2), true, `Failed to solve 2x2 alg: ${alg}`);
  }
});

test('validatePhysicalCubeState accepts valid scrambled cubes for 2x2, 3x3, and 4x4', () => {
  for (const size of [2, 3, 4] as const) {
    const solved = createSolvedCube(size);
    const scramble = generateScramble(size, 14, () => 0.37);
    const scrambled = applyMoves(solved, scramble, size);
    const faces = cubeStateToScannedFaces(scrambled, size);
    const result = validatePhysicalCubeState(faces, size);
    assert.equal(result.valid, true, `Expected valid ${size}x${size}, got: ${result.errorVi}`);
    assert.equal(result.errorVi, null);
    assert.equal(result.checks.complete, true);
    assert.equal(result.checks.countsOk, true);
    assert.equal(result.checks.centersOk, true);
    assert.equal(result.checks.piecesOk, true);
    assert.equal(result.checks.parityOk, true);
  }
});

test('validatePhysicalCubeState rejects impossible 3x3 opposite centers, twisted corner, flipped edge, and odd parity', () => {
  const solved3 = cubeStateToScannedFaces(createSolvedCube(3), 3);

  // 1. Invalid opposite centers (swap ny center with px center)
  const badCenters = structuredClone(solved3);
  const tmpCenter = badCenters.ny[4];
  badCenters.ny[4] = badCenters.px[4];
  badCenters.px[4] = tmpCenter;
  const rCenters = validatePhysicalCubeState(badCenters, 3);
  assert.equal(rCenters.valid, false);
  assert.equal(rCenters.checks.centersOk, false);

  // 2. Single twisted corner (cycle URF stickers: py[8] -> px[0] -> pz[2] -> py[8])
  const twistedCorner = structuredClone(solved3);
  const u8 = twistedCorner.py[8];
  const r0 = twistedCorner.px[0];
  const f2 = twistedCorner.pz[2];
  twistedCorner.py[8] = f2;
  twistedCorner.px[0] = u8;
  twistedCorner.pz[2] = r0;
  const rTwist = validatePhysicalCubeState(twistedCorner, 3);
  assert.equal(rTwist.valid, false);
  assert.equal(rTwist.checks.countsOk, true);
  assert.equal(rTwist.checks.centersOk, true);
  assert.equal(rTwist.checks.piecesOk, false);

  // 3. Single flipped edge (swap UF stickers: py[7] <-> pz[1])
  const flippedEdge = structuredClone(solved3);
  const u7 = flippedEdge.py[7];
  flippedEdge.py[7] = flippedEdge.pz[1];
  flippedEdge.pz[1] = u7;
  const rFlip = validatePhysicalCubeState(flippedEdge, 3);
  assert.equal(rFlip.valid, false);
  assert.equal(rFlip.checks.countsOk, true);
  assert.equal(rFlip.checks.piecesOk, false);

  // 4. Swapped single edge pair (UF <-> UR creates odd edge parity with even corner parity)
  const badParity = structuredClone(solved3);
  const ufU = badParity.py[7];
  const ufF = badParity.pz[1];
  badParity.py[7] = badParity.py[5];
  badParity.pz[1] = badParity.px[1];
  badParity.py[5] = ufU;
  badParity.px[1] = ufF;
  const rParity = validatePhysicalCubeState(badParity, 3);
  assert.equal(rParity.valid, false);
  assert.equal(rParity.checks.piecesOk, true);
  assert.equal(rParity.checks.parityOk, false);
});

