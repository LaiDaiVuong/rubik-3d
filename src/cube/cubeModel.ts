import {
  Axis,
  CubeMove,
  CubeSize,
  CubeState,
  CubieState,
  FACE_COLORS,
  FACE_DEFAULT_COLOR,
  FaceColor,
  FaceKey,
  LayerIndex,
  MoveDescriptor,
  RotationDir,
  SolvedFaceInfo,
} from './types';

export interface Vec3i {
  x: number;
  y: number;
  z: number;
}

const FACE_TO_VEC: Record<FaceKey, Vec3i> = {
  px: { x: 1, y: 0, z: 0 },
  nx: { x: -1, y: 0, z: 0 },
  py: { x: 0, y: 1, z: 0 },
  ny: { x: 0, y: -1, z: 0 },
  pz: { x: 0, y: 0, z: 1 },
  nz: { x: 0, y: 0, z: -1 },
};

export function vecToFaceKey(v: Vec3i): FaceKey {
  if (v.x === 1) return 'px';
  if (v.x === -1) return 'nx';
  if (v.y === 1) return 'py';
  if (v.y === -1) return 'ny';
  if (v.z === 1) return 'pz';
  return 'nz';
}

/**
 * Right-handed 90-degree rotation of a direction vector around axis (+X, +Y, or +Z) by dir * (pi/2).
 */
export function rotateVec90(v: Vec3i, axis: Axis, dir: RotationDir): Vec3i {
  const { x, y, z } = v;
  if (axis === 'x') {
    return dir === 1 ? { x, y: -z, z: y } : { x, y: z, z: -y };
  }
  if (axis === 'y') {
    return dir === 1 ? { x: z, y, z: -x } : { x: -z, y, z: x };
  }
  return dir === 1 ? { x: -y, y: x, z } : { x: y, y: -x, z };
}

/**
 * Right-handed 90-degree rotation of an integer cubie coordinate in [0 .. size - 1]^3
 * around the cube's center ((size - 1) / 2).
 */
export function rotateGridCoord90(
  v: Vec3i,
  size: CubeSize,
  axis: Axis,
  dir: RotationDir,
): Vec3i {
  const half = (size - 1) / 2;
  const cx = v.x - half;
  const cy = v.y - half;
  const cz = v.z - half;

  let rx = cx;
  let ry = cy;
  let rz = cz;

  if (axis === 'x') {
    if (dir === 1) {
      ry = -cz;
      rz = cy;
    } else {
      ry = cz;
      rz = -cy;
    }
  } else if (axis === 'y') {
    if (dir === 1) {
      rx = cz;
      rz = -cx;
    } else {
      rx = -cz;
      rz = cx;
    }
  } else {
    if (dir === 1) {
      rx = -cy;
      ry = cx;
    } else {
      rx = cy;
      ry = -cx;
    }
  }

  return {
    x: Math.round(rx + half),
    y: Math.round(ry + half),
    z: Math.round(rz + half),
  };
}

export function isInteriorCoord(x: number, y: number, z: number, size: CubeSize): boolean {
  const max = size - 1;
  return x > 0 && x < max && y > 0 && y < max && z > 0 && z < max;
}

/**
 * Creates all exterior (visible/stickered) cubies for an N×N×N Rubik's cube (2x2, 3x3, or 4x4).
 * Coordinates use integer indices 0 .. size - 1.
 */
export function createSolvedCube(size: CubeSize = 3): CubeState {
  const cubies: CubeState = [];
  const max = size - 1;
  let id = 0;

  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      for (let z = 0; z < size; z++) {
        if (isInteriorCoord(x, y, z, size)) continue;

        const stickers: Partial<Record<FaceKey, FaceColor>> = {};
        if (x === max) stickers.px = FACE_DEFAULT_COLOR.px;
        if (x === 0) stickers.nx = FACE_DEFAULT_COLOR.nx;
        if (y === max) stickers.py = FACE_DEFAULT_COLOR.py;
        if (y === 0) stickers.ny = FACE_DEFAULT_COLOR.ny;
        if (z === max) stickers.pz = FACE_DEFAULT_COLOR.pz;
        if (z === 0) stickers.nz = FACE_DEFAULT_COLOR.nz;
        cubies.push({ id: id++, x, y, z, stickers });
      }
    }
  }
  return cubies;
}

export function cloneCube(state: CubeState): CubeState {
  return state.map((c) => ({
    id: c.id,
    x: c.x,
    y: c.y,
    z: c.z,
    stickers: { ...c.stickers },
  }));
}

export function applyMove(state: CubeState, move: CubeMove, size: CubeSize = 3): CubeState {
  return state.map((cubie): CubieState => {
    const coord = cubie[move.axis];
    if (coord !== move.layer) {
      return cubie;
    }

    const nextPos = rotateGridCoord90(
      { x: cubie.x, y: cubie.y, z: cubie.z },
      size,
      move.axis,
      move.dir,
    );

    const nextStickers: Partial<Record<FaceKey, FaceColor>> = {};
    for (const [k, color] of Object.entries(cubie.stickers) as [FaceKey, FaceColor][]) {
      const nextNormal = rotateVec90(FACE_TO_VEC[k], move.axis, move.dir);
      nextStickers[vecToFaceKey(nextNormal)] = color;
    }

    return {
      id: cubie.id,
      x: nextPos.x,
      y: nextPos.y,
      z: nextPos.z,
      stickers: nextStickers,
    };
  });
}

export function applyMoves(
  state: CubeState,
  moves: readonly CubeMove[],
  size: CubeSize = 3,
): CubeState {
  let current = state;
  for (const move of moves) {
    current = applyMove(current, move, size);
  }
  return current;
}

export function invertMove(move: CubeMove): CubeMove {
  return {
    axis: move.axis,
    layer: move.layer,
    dir: (move.dir === 1 ? -1 : 1) as RotationDir,
  };
}

export function movesEqual(a: CubeMove, b: CubeMove): boolean {
  return a.axis === b.axis && a.layer === b.layer && a.dir === b.dir;
}

/**
 * Returns every outer face whose size×size stickers are all the same uniform color.
 * Works identically for 2x2, 3x3, and 4x4 cubes regardless of whole-cube orientation.
 */
export function getSolvedFaces(state: CubeState, size: CubeSize = 3): SolvedFaceInfo[] {
  const max = size - 1;
  const faces: { axis: Axis; layer: LayerIndex; key: FaceKey }[] = [
    { axis: 'x', layer: max, key: 'px' },
    { axis: 'x', layer: 0, key: 'nx' },
    { axis: 'y', layer: max, key: 'py' },
    { axis: 'y', layer: 0, key: 'ny' },
    { axis: 'z', layer: max, key: 'pz' },
    { axis: 'z', layer: 0, key: 'nz' },
  ];

  const solved: SolvedFaceInfo[] = [];

  for (const face of faces) {
    let expected: FaceColor | undefined;
    let count = 0;
    let uniform = true;
    for (const cubie of state) {
      if (cubie[face.axis] !== face.layer) continue;
      const color = cubie.stickers[face.key];
      if (!color) {
        uniform = false;
        break;
      }
      count++;
      if (expected === undefined) {
        expected = color;
      } else if (color !== expected) {
        uniform = false;
        break;
      }
    }
    if (uniform && expected && count === size * size) {
      solved.push({
        face: face.key,
        color: expected,
        colorHex: FACE_COLORS[expected],
      });
    }
  }

  return solved;
}

/**
 * Checks whether all 6 outer faces have uniform sticker colors.
 * Invariant to whole-cube orientation (works for 2x2, 3x3, and 4x4).
 */
export function isSolved(state: CubeState, size: CubeSize = 3): boolean {
  return getSolvedFaces(state, size).length === 6;
}

/**
 * Returns standard WCA keyboard move mapping for the active cube size (2x2, 3x3, or 4x4).
 */
export function getStandardMovesForSize(size: CubeSize): Record<string, CubeMove> {
  const max = size - 1;
  const moves: Record<string, CubeMove> = {
    R: { axis: 'x', layer: max, dir: -1 },
    "R'": { axis: 'x', layer: max, dir: 1 },
    L: { axis: 'x', layer: 0, dir: 1 },
    "L'": { axis: 'x', layer: 0, dir: -1 },
    U: { axis: 'y', layer: max, dir: -1 },
    "U'": { axis: 'y', layer: max, dir: 1 },
    D: { axis: 'y', layer: 0, dir: 1 },
    "D'": { axis: 'y', layer: 0, dir: -1 },
    F: { axis: 'z', layer: max, dir: -1 },
    "F'": { axis: 'z', layer: max, dir: 1 },
    B: { axis: 'z', layer: 0, dir: 1 },
    "B'": { axis: 'z', layer: 0, dir: -1 },
  };

  if (size === 3) {
    moves.M = { axis: 'x', layer: 1, dir: 1 };
    moves["M'"] = { axis: 'x', layer: 1, dir: -1 };
    moves.E = { axis: 'y', layer: 1, dir: 1 };
    moves["E'"] = { axis: 'y', layer: 1, dir: -1 };
    moves.S = { axis: 'z', layer: 1, dir: -1 };
    moves["S'"] = { axis: 'z', layer: 1, dir: 1 };
  } else if (size === 4) {
    moves['2R'] = { axis: 'x', layer: 2, dir: -1 };
    moves["2R'"] = { axis: 'x', layer: 2, dir: 1 };
    moves['2L'] = { axis: 'x', layer: 1, dir: 1 };
    moves["2L'"] = { axis: 'x', layer: 1, dir: -1 };
    moves['2U'] = { axis: 'y', layer: 2, dir: -1 };
    moves["2U'"] = { axis: 'y', layer: 2, dir: 1 };
    moves['2D'] = { axis: 'y', layer: 1, dir: 1 };
    moves["2D'"] = { axis: 'y', layer: 1, dir: -1 };
    moves['2F'] = { axis: 'z', layer: 2, dir: -1 };
    moves["2F'"] = { axis: 'z', layer: 2, dir: 1 };
    moves['2B'] = { axis: 'z', layer: 1, dir: 1 };
    moves["2B'"] = { axis: 'z', layer: 1, dir: -1 };
  }

  return moves;
}

export function describeMove(
  move: CubeMove,
  size: CubeSize = 3,
  state?: CubeState,
): MoveDescriptor {
  const { axis, layer, dir } = move;
  const max = size - 1;
  let notation = '';
  let clockwiseFromFace = true;
  let faceKey: FaceKey | null = null;
  let labelVi = '';

  if (axis === 'x' && layer === max) {
    clockwiseFromFace = dir === -1;
    notation = clockwiseFromFace ? 'R' : "R'";
    faceKey = 'px';
    labelVi = clockwiseFromFace ? 'Mặt phải · Thuận' : 'Mặt phải · Ngược';
  } else if (axis === 'x' && layer === 0) {
    clockwiseFromFace = dir === 1;
    notation = clockwiseFromFace ? 'L' : "L'";
    faceKey = 'nx';
    labelVi = clockwiseFromFace ? 'Mặt trái · Thuận' : 'Mặt trái · Ngược';
  } else if (axis === 'y' && layer === max) {
    clockwiseFromFace = dir === -1;
    notation = clockwiseFromFace ? 'U' : "U'";
    faceKey = 'py';
    labelVi = clockwiseFromFace ? 'Mặt trên · Thuận' : 'Mặt trên · Ngược';
  } else if (axis === 'y' && layer === 0) {
    clockwiseFromFace = dir === 1;
    notation = clockwiseFromFace ? 'D' : "D'";
    faceKey = 'ny';
    labelVi = clockwiseFromFace ? 'Mặt dưới · Thuận' : 'Mặt dưới · Ngược';
  } else if (axis === 'z' && layer === max) {
    clockwiseFromFace = dir === -1;
    notation = clockwiseFromFace ? 'F' : "F'";
    faceKey = 'pz';
    labelVi = clockwiseFromFace ? 'Mặt trước · Thuận' : 'Mặt trước · Ngược';
  } else if (axis === 'z' && layer === 0) {
    clockwiseFromFace = dir === 1;
    notation = clockwiseFromFace ? 'B' : "B'";
    faceKey = 'nz';
    labelVi = clockwiseFromFace ? 'Mặt sau · Thuận' : 'Mặt sau · Ngược';
  } else if (size === 3) {
    if (axis === 'x') {
      clockwiseFromFace = dir === 1;
      notation = clockwiseFromFace ? 'M' : "M'";
      labelVi = clockwiseFromFace ? 'Tầng giữa X · Xuống' : 'Tầng giữa X · Lên';
    } else if (axis === 'y') {
      clockwiseFromFace = dir === 1;
      notation = clockwiseFromFace ? 'E' : "E'";
      labelVi = clockwiseFromFace ? 'Tầng ngang · Phải' : 'Tầng ngang · Trái';
    } else {
      clockwiseFromFace = dir === -1;
      notation = clockwiseFromFace ? 'S' : "S'";
      labelVi = clockwiseFromFace ? 'Tầng giữa Z · Thuận' : 'Tầng giữa Z · Ngược';
    }
  } else {
    // 4x4 inner slices (layer 1 or 2)
    if (axis === 'x') {
      if (layer === 2) {
        clockwiseFromFace = dir === -1;
        notation = clockwiseFromFace ? '2R' : "2R'";
        faceKey = 'px';
        labelVi = clockwiseFromFace ? 'Tầng trong phải · Thuận' : 'Tầng trong phải · Ngược';
      } else {
        clockwiseFromFace = dir === 1;
        notation = clockwiseFromFace ? '2L' : "2L'";
        faceKey = 'nx';
        labelVi = clockwiseFromFace ? 'Tầng trong trái · Thuận' : 'Tầng trong trái · Ngược';
      }
    } else if (axis === 'y') {
      if (layer === 2) {
        clockwiseFromFace = dir === -1;
        notation = clockwiseFromFace ? '2U' : "2U'";
        faceKey = 'py';
        labelVi = clockwiseFromFace ? 'Tầng trong trên · Thuận' : 'Tầng trong trên · Ngược';
      } else {
        clockwiseFromFace = dir === 1;
        notation = clockwiseFromFace ? '2D' : "2D'";
        faceKey = 'ny';
        labelVi = clockwiseFromFace ? 'Tầng trong dưới · Thuận' : 'Tầng trong dưới · Ngược';
      }
    } else {
      if (layer === 2) {
        clockwiseFromFace = dir === -1;
        notation = clockwiseFromFace ? '2F' : "2F'";
        faceKey = 'pz';
        labelVi = clockwiseFromFace ? 'Tầng trong trước · Thuận' : 'Tầng trong trước · Ngược';
      } else {
        clockwiseFromFace = dir === 1;
        notation = clockwiseFromFace ? '2B' : "2B'";
        faceKey = 'nz';
        labelVi = clockwiseFromFace ? 'Tầng trong sau · Thuận' : 'Tầng trong sau · Ngược';
      }
    }
  }

  let faceColorHex = '#94a3b8';
  if (faceKey) {
    if (state && size === 3) {
      const centerLayer = layer === max ? max : 0;
      const center = state.find(
        (c) =>
          (axis === 'x' && c.x === centerLayer && c.y === 1 && c.z === 1) ||
          (axis === 'y' && c.y === centerLayer && c.x === 1 && c.z === 1) ||
          (axis === 'z' && c.z === centerLayer && c.x === 1 && c.y === 1),
      );
      const color = center?.stickers[faceKey] ?? FACE_DEFAULT_COLOR[faceKey];
      faceColorHex = FACE_COLORS[color];
    } else {
      faceColorHex = FACE_COLORS[FACE_DEFAULT_COLOR[faceKey]];
    }
  }

  return {
    move,
    notation,
    clockwiseFromFace,
    faceColorHex,
    labelVi,
  };
}

/**
 * Generates a realistic WCA-style scramble tailored to 2x2, 3x3, or 4x4.
 */
export function generateScramble(
  size: CubeSize = 3,
  length?: number,
  rng: () => number = Math.random,
): CubeMove[] {
  const defaultLen = size === 2 ? 11 : size === 3 ? 16 : 22;
  const count = length ?? defaultLen;
  const axes: Axis[] = ['x', 'y', 'z'];
  const dirs: RotationDir[] = [1, -1];
  const candidateLayers: LayerIndex[] =
    size === 2 ? [1] : size === 3 ? [0, 2] : [0, 1, 2, 3];

  const moves: CubeMove[] = [];
  let prevAxis: Axis | null = null;
  let prevLayer: LayerIndex | null = null;

  for (let i = 0; i < count; i++) {
    const candidateAxes: Axis[] = prevAxis ? axes.filter((a) => a !== prevAxis) : axes;
    const axis: Axis = candidateAxes[Math.floor(rng() * candidateAxes.length)];
    const layer: LayerIndex =
      candidateLayers[Math.floor(rng() * candidateLayers.length)];
    const dir: RotationDir = dirs[Math.floor(rng() * dirs.length)];

    if (axis === prevAxis && layer === prevLayer) {
      i--;
      continue;
    }

    moves.push({ axis, layer, dir });
    prevAxis = axis;
    prevLayer = layer;
  }

  return moves;
}

/**
 * Given a clicked cubie integer coordinate [0..size-1], the clicked face normal (unit axis vector),
 * and the world-space drag tangent vector (dominant cardinal axis), computes the exact CubeMove.
 */
export function computeDragMove(
  cubieCoord: Vec3i,
  faceNormal: Vec3i,
  dragAxisVec: Vec3i,
): CubeMove | null {
  const rx = faceNormal.y * dragAxisVec.z - faceNormal.z * dragAxisVec.y;
  const ry = faceNormal.z * dragAxisVec.x - faceNormal.x * dragAxisVec.z;
  const rz = faceNormal.x * dragAxisVec.y - faceNormal.y * dragAxisVec.x;

  if (Math.abs(rx) === 1 && ry === 0 && rz === 0) {
    return {
      axis: 'x',
      layer: cubieCoord.x,
      dir: (rx > 0 ? 1 : -1) as RotationDir,
    };
  }
  if (Math.abs(ry) === 1 && rx === 0 && rz === 0) {
    return {
      axis: 'y',
      layer: cubieCoord.y,
      dir: (ry > 0 ? 1 : -1) as RotationDir,
    };
  }
  if (Math.abs(rz) === 1 && rx === 0 && ry === 0) {
    return {
      axis: 'z',
      layer: cubieCoord.z,
      dir: (rz > 0 ? 1 : -1) as RotationDir,
    };
  }
  return null;
}
