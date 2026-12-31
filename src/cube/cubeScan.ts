import { createSolvedCube, getStandardMovesForSize } from './cubeModel';
import {
  CubeMove,
  CubeSize,
  CubeState,
  FACE_DEFAULT_COLOR,
  FaceColor,
  FaceKey,
} from './types';

export const FACE_ORDER: FaceKey[] = ['py', 'ny', 'pz', 'px', 'nz', 'nx'];

export const FACE_META: Record<
  FaceKey,
  {
    key: FaceKey;
    shortVi: string;
    labelVi: string;
    kociembaCode: 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
    orientationTipVi: string;
    expectedDefaultColor: FaceColor;
    bottomFaceKey: FaceKey;
    bottomColor: FaceColor;
  }
> = {
  py: {
    key: 'py',
    shortVi: 'Trên',
    labelVi: 'Mặt Trên',
    kociembaCode: 'U',
    orientationTipVi: 'Cạnh Trước hướng xuống dưới',
    expectedDefaultColor: FACE_DEFAULT_COLOR.py,
    bottomFaceKey: 'pz',
    bottomColor: FACE_DEFAULT_COLOR.pz,
  },
  px: {
    key: 'px',
    shortVi: 'Phải',
    labelVi: 'Mặt Phải',
    kociembaCode: 'R',
    orientationTipVi: 'Mặt Trên hướng lên trên',
    expectedDefaultColor: FACE_DEFAULT_COLOR.px,
    bottomFaceKey: 'ny',
    bottomColor: FACE_DEFAULT_COLOR.ny,
  },
  pz: {
    key: 'pz',
    shortVi: 'Trước',
    labelVi: 'Mặt Trước',
    kociembaCode: 'F',
    orientationTipVi: 'Mặt Trên hướng lên trên',
    expectedDefaultColor: FACE_DEFAULT_COLOR.pz,
    bottomFaceKey: 'ny',
    bottomColor: FACE_DEFAULT_COLOR.ny,
  },
  ny: {
    key: 'ny',
    shortVi: 'Dưới',
    labelVi: 'Mặt Dưới',
    kociembaCode: 'D',
    orientationTipVi: 'Cạnh Trước hướng lên trên',
    expectedDefaultColor: FACE_DEFAULT_COLOR.ny,
    bottomFaceKey: 'nz',
    bottomColor: FACE_DEFAULT_COLOR.nz,
  },
  nx: {
    key: 'nx',
    shortVi: 'Trái',
    labelVi: 'Mặt Trái',
    kociembaCode: 'L',
    orientationTipVi: 'Mặt Trên hướng lên trên',
    expectedDefaultColor: FACE_DEFAULT_COLOR.nx,
    bottomFaceKey: 'ny',
    bottomColor: FACE_DEFAULT_COLOR.ny,
  },
  nz: {
    key: 'nz',
    shortVi: 'Sau',
    labelVi: 'Mặt Sau',
    kociembaCode: 'B',
    orientationTipVi: 'Mặt Trên hướng lên trên',
    expectedDefaultColor: FACE_DEFAULT_COLOR.nz,
    bottomFaceKey: 'ny',
    bottomColor: FACE_DEFAULT_COLOR.ny,
  },
};

export const ALL_FACE_COLORS: FaceColor[] = [
  'white',
  'yellow',
  'red',
  'orange',
  'blue',
  'green',
];

export const COLOR_LABELS_VI: Record<FaceColor, string> = {
  white: 'Trắng',
  yellow: 'Vàng',
  red: 'Đỏ',
  orange: 'Cam',
  blue: 'Xanh dương',
  green: 'Xanh lá',
};

export type ScannedFacesMap = Record<FaceKey, (FaceColor | null)[]>;

export function createEmptyScannedFaces(size: CubeSize): ScannedFacesMap {
  const len = size * size;
  const makeFace = (fk: FaceKey): (FaceColor | null)[] => {
    const arr = new Array<FaceColor | null>(len).fill(null);
    if (size === 3) {
      arr[4] = FACE_DEFAULT_COLOR[fk];
    }
    return arr;
  };
  return {
    py: makeFace('py'),
    ny: makeFace('ny'),
    pz: makeFace('pz'),
    px: makeFace('px'),
    nz: makeFace('nz'),
    nx: makeFace('nx'),
  };
}

export function createSolvedScannedFaces(size: CubeSize): ScannedFacesMap {
  const len = size * size;
  return {
    py: new Array<FaceColor | null>(len).fill(FACE_DEFAULT_COLOR.py),
    px: new Array<FaceColor | null>(len).fill(FACE_DEFAULT_COLOR.px),
    pz: new Array<FaceColor | null>(len).fill(FACE_DEFAULT_COLOR.pz),
    ny: new Array<FaceColor | null>(len).fill(FACE_DEFAULT_COLOR.ny),
    nx: new Array<FaceColor | null>(len).fill(FACE_DEFAULT_COLOR.nx),
    nz: new Array<FaceColor | null>(len).fill(FACE_DEFAULT_COLOR.nz),
  };
}

/**
 * Rotates an N×N flattened face grid 90 degrees clockwise (row-major).
 */
export function rotateFaceGridCW<T>(grid: readonly T[], size: CubeSize): T[] {
  const out = new Array<T>(size * size);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      out[c * size + (size - 1 - r)] = grid[r * size + c];
    }
  }
  return out;
}

/**
 * Maps a facelet (faceKey, row, col) with row/col in [0 .. size - 1]
 * to the exact 3D integer cubie coordinate (x, y, z) matching standard WCA / Kociemba URFDLB order.
 */
export function faceletToCoord(
  faceKey: FaceKey,
  row: number,
  col: number,
  size: CubeSize,
): { x: number; y: number; z: number } {
  const max = size - 1;
  switch (faceKey) {
    case 'py': // U: back->front (z=0..max), left->right (x=0..max)
      return { x: col, y: max, z: row };
    case 'ny': // D: front->back (z=max..0), left->right (x=0..max)
      return { x: col, y: 0, z: max - row };
    case 'pz': // F: top->bottom (y=max..0), left->right (x=0..max)
      return { x: col, y: max - row, z: max };
    case 'nz': // B: top->bottom (y=max..0), right->left (x=max..0)
      return { x: max - col, y: max - row, z: 0 };
    case 'px': // R: top->bottom (y=max..0), front->back (z=max..0)
      return { x: max, y: max - row, z: max - col };
    case 'nx': // L: top->bottom (y=max..0), back->front (z=0..max)
      return { x: 0, y: max - row, z: col };
  }
}

/**
 * Extracts a row-major ScannedFacesMap directly from a CubeState.
 */
export function cubeStateToScannedFaces(
  state: CubeState,
  size: CubeSize,
): ScannedFacesMap {
  const faces = createEmptyScannedFaces(size);
  const lookup = new Map<string, CubeState[number]>();
  for (const c of state) {
    lookup.set(`${c.x},${c.y},${c.z}`, c);
  }

  for (const faceKey of FACE_ORDER) {
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const coord = faceletToCoord(faceKey, r, c, size);
        const cubie = lookup.get(`${coord.x},${coord.y},${coord.z}`);
        faces[faceKey][r * size + c] = cubie?.stickers[faceKey] ?? null;
      }
    }
  }
  return faces;
}

/**
 * Builds a CubeState directly from a complete ScannedFacesMap.
 * Returns null if any sticker is still missing.
 */
export function scannedFacesToCubeState(
  faces: ScannedFacesMap,
  size: CubeSize,
): CubeState | null {
  const base = createSolvedCube(size);
  const lookup = new Map<string, CubeState[number]>();
  for (const c of base) {
    lookup.set(`${c.x},${c.y},${c.z}`, c);
  }

  for (const faceKey of FACE_ORDER) {
    const grid = faces[faceKey];
    if (!grid || grid.length !== size * size) return null;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const color = grid[r * size + c];
        if (!color) return null;
        const coord = faceletToCoord(faceKey, r, c, size);
        const cubie = lookup.get(`${coord.x},${coord.y},${coord.z}`);
        if (!cubie) return null;
        cubie.stickers[faceKey] = color;
      }
    }
  }

  return base;
}

export interface ScanColorCounts {
  counts: Record<FaceColor, number>;
  expected: number;
  filledTotal: number;
  expectedTotal: number;
  complete: boolean;
  countsBalanced: boolean;
  distinctCenters: boolean;
  errorVi: string | null;
}

export function validateScannedFaces(
  faces: ScannedFacesMap,
  size: CubeSize,
): ScanColorCounts {
  const expected = size * size;
  const expectedTotal = expected * 6;
  const counts: Record<FaceColor, number> = {
    white: 0,
    yellow: 0,
    red: 0,
    orange: 0,
    blue: 0,
    green: 0,
  };

  let filledTotal = 0;
  for (const fk of FACE_ORDER) {
    const grid = faces[fk];
    for (let i = 0; i < expected; i++) {
      const color = grid?.[i];
      if (color && ALL_FACE_COLORS.includes(color)) {
        counts[color] += 1;
        filledTotal += 1;
      }
    }
  }

  const complete = filledTotal === expectedTotal;
  const countsBalanced = ALL_FACE_COLORS.every((c) => counts[c] === expected);

  let distinctCenters = true;
  if (size === 3) {
    const seen = new Set<FaceColor>();
    for (const fk of FACE_ORDER) {
      const centerColor = faces[fk]?.[4];
      if (!centerColor || seen.has(centerColor)) {
        distinctCenters = false;
      } else {
        seen.add(centerColor);
      }
    }
  }

  let errorVi: string | null = null;
  if (!complete) {
    errorVi = `Đã điền ${filledTotal}/${expectedTotal} ô màu.`;
  } else if (size === 3 && !distinctCenters) {
    errorVi = '6 ô tâm ở giữa mỗi mặt phải có 6 màu khác nhau.';
  } else if (!countsBalanced) {
    const wrong = ALL_FACE_COLORS.filter((c) => counts[c] !== expected).map(
      (c) => `${COLOR_LABELS_VI[c]} (${counts[c]}/${expected})`,
    );
    errorVi = `Số lượng ô màu chưa cân đối: ${wrong.join(', ')}.`;
  }

  return {
    counts,
    expected,
    filledTotal,
    expectedTotal,
    complete,
    countsBalanced,
    distinctCenters,
    errorVi,
  };
}

/**
 * Converts a complete 3×3 ScannedFacesMap into a 54-char Kociemba URFDLB string
 * dynamically keyed by the 6 center sticker colors (so ANY holding orientation works).
 */
export function scannedFacesToKociembaString(faces: ScannedFacesMap): string | null {
  const colorToCode = new Map<FaceColor, 'U' | 'R' | 'F' | 'D' | 'L' | 'B'>();
  const kociembaOrder: FaceKey[] = ['py', 'px', 'pz', 'ny', 'nx', 'nz']; // U, R, F, D, L, B

  for (const fk of kociembaOrder) {
    const center = faces[fk]?.[4];
    if (!center || colorToCode.has(center)) return null;
    colorToCode.set(center, FACE_META[fk].kociembaCode);
  }

  let out = '';
  for (const fk of kociembaOrder) {
    const grid = faces[fk];
    if (!grid || grid.length !== 9) return null;
    for (let i = 0; i < 9; i++) {
      const color = grid[i];
      if (!color) return null;
      const code = colorToCode.get(color);
      if (!code) return null;
      out += code;
    }
  }
  return out;
}

const OPPOSITE_COLOR: Record<FaceColor, FaceColor> = {
  white: 'yellow',
  yellow: 'white',
  red: 'orange',
  orange: 'red',
  blue: 'green',
  green: 'blue',
};

const OPPOSITE_CODE: Record<string, string> = {
  U: 'D',
  D: 'U',
  R: 'L',
  L: 'R',
  F: 'B',
  B: 'F',
};

const CORNER_FACELETS: number[][] = [
  [8, 9, 20],  // URF
  [6, 18, 38], // UFL
  [0, 36, 47], // ULB
  [2, 45, 11], // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DLF
  [33, 53, 42], // DBL
  [35, 17, 51], // DRB
];

const REFERENCE_CORNERS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];

const EDGE_FACELETS: number[][] = [
  [5, 10],  // UR
  [7, 19],  // UF
  [3, 37],  // UL
  [1, 46],  // UB
  [32, 16], // DR
  [28, 25], // DF
  [30, 43], // DL
  [34, 52], // DB
  [23, 12], // FR
  [21, 41], // FL
  [50, 39], // BL
  [48, 14], // BR
];

const REFERENCE_EDGES = [
  'UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR',
];

export interface PhysicalCubeValidation {
  valid: boolean;
  checks: {
    complete: boolean;
    countsOk: boolean;
    centersOk: boolean;
    piecesOk: boolean;
    parityOk: boolean;
  };
  errorVi: string | null;
}

/**
 * Verifies complete physical and mathematical solvability of scanned faces
 * (color counts, opposite centers, unique corners/edges, twist/flip orientation sums,
 * and permutation parity) BEFORE ever allowing the 3D cube to scramble.
 */
export function validatePhysicalCubeState(
  faces: ScannedFacesMap,
  size: CubeSize,
): PhysicalCubeValidation {
  const base = validateScannedFaces(faces, size);
  const checks = {
    complete: base.complete,
    countsOk: base.complete && base.countsBalanced,
    centersOk: size !== 3 ? base.complete : base.complete && base.distinctCenters,
    piecesOk: false,
    parityOk: false,
  };

  if (!base.complete) {
    return { valid: false, checks, errorVi: null };
  }

  if (size === 3) {
    if (!base.distinctCenters) {
      return { valid: false, checks, errorVi: base.errorVi };
    }
    // Verify opposite center pairs match physical Rubik geometry (py↔ny, px↔nx, pz↔nz)
    const pairs: Array<[FaceKey, FaceKey]> = [
      ['py', 'ny'],
      ['px', 'nx'],
      ['pz', 'nz'],
    ];
    for (const [a, b] of pairs) {
      const ca = faces[a][4] as FaceColor;
      const cb = faces[b][4] as FaceColor;
      if (OPPOSITE_COLOR[ca] !== cb) {
        checks.centersOk = false;
        return {
          valid: false,
          checks,
          errorVi: `Cặp tâm đối diện chưa hợp lệ: ${FACE_META[a].shortVi} (${COLOR_LABELS_VI[ca]}) và ${FACE_META[b].shortVi} (${COLOR_LABELS_VI[cb]}).`,
        };
      }
    }
  }

  if (!base.countsBalanced) {
    return { valid: false, checks, errorVi: base.errorVi };
  }

  if (size === 3) {
    const facelets = scannedFacesToKociembaString(faces);
    if (!facelets) {
      checks.centersOk = false;
      return {
        valid: false,
        checks,
        errorVi: '6 ô tâm ở giữa mỗi mặt phải có 6 màu khác nhau.',
      };
    }

    const cp: number[] = [];
    let twistSum = 0;
    const usedCorners = new Set<number>();

    for (let slot = 0; slot < 8; slot++) {
      const triple = CORNER_FACELETS[slot].map((idx) => facelets[idx]);
      if (
        OPPOSITE_CODE[triple[0]] === triple[1] ||
        OPPOSITE_CODE[triple[0]] === triple[2] ||
        OPPOSITE_CODE[triple[1]] === triple[2]
      ) {
        return {
          valid: false,
          checks,
          errorVi: 'Phát hiện 1 viên góc chứa cặp màu đối diện không thể có thật. Hãy kiểm tra lại ảnh.',
        };
      }

      const sortedKey = [...triple].sort().join('');
      let matched = -1;
      let ori = -1;
      for (let r = 0; r < 8; r++) {
        if ([...REFERENCE_CORNERS[r]].sort().join('') === sortedKey) {
          matched = r;
          ori = triple.findIndex((c) => c === 'U' || c === 'D');
          break;
        }
      }

      if (matched === -1 || usedCorners.has(matched) || ori < 0) {
        return {
          valid: false,
          checks,
          errorVi: 'Có viên góc bị trùng hoặc sai thứ tự màu. Hãy kiểm tra lại 4 góc mỗi mặt.',
        };
      }
      usedCorners.add(matched);
      cp.push(matched);
      twistSum += ori;
    }

    if (twistSum % 3 !== 0) {
      return {
        valid: false,
        checks,
        errorVi: 'Một viên góc đang bị xoắn hoặc nhầm màu (thường gặp Đỏ/Cam hoặc Trắng/Vàng).',
      };
    }

    const ep: number[] = [];
    let flipSum = 0;
    const usedEdges = new Set<number>();

    for (let slot = 0; slot < 12; slot++) {
      const pair = EDGE_FACELETS[slot].map((idx) => facelets[idx]);
      if (OPPOSITE_CODE[pair[0]] === pair[1]) {
        return {
          valid: false,
          checks,
          errorVi: 'Phát hiện 1 viên cạnh chứa cặp màu đối diện không hợp lệ. Hãy kiểm tra lại ảnh.',
        };
      }

      const sortedKey = [...pair].sort().join('');
      let matched = -1;
      let ori = -1;
      for (let r = 0; r < 12; r++) {
        const ref = REFERENCE_EDGES[r];
        if ([...ref].sort().join('') === sortedKey) {
          matched = r;
          ori = pair[0] === ref[0] ? 0 : 1;
          break;
        }
      }

      if (matched === -1 || usedEdges.has(matched) || ori < 0) {
        return {
          valid: false,
          checks,
          errorVi: 'Có viên cạnh bị trùng hoặc sai thứ tự màu. Hãy kiểm tra lại các ô cạnh.',
        };
      }
      usedEdges.add(matched);
      ep.push(matched);
      flipSum += ori;
    }

    if (flipSum % 2 !== 0) {
      return {
        valid: false,
        checks,
        errorVi: 'Một viên cạnh đang bị lật ngược hoặc nhầm màu. Hãy rà soát lại các ô cạnh.',
      };
    }

    checks.piecesOk = true;

    let cornerInv = 0;
    for (let i = 0; i < 8; i++) {
      for (let j = i + 1; j < 8; j++) {
        if (cp[i] > cp[j]) cornerInv++;
      }
    }
    let edgeInv = 0;
    for (let i = 0; i < 12; i++) {
      for (let j = i + 1; j < 12; j++) {
        if (ep[i] > ep[j]) edgeInv++;
      }
    }

    if (cornerInv % 2 !== edgeInv % 2) {
      return {
        valid: false,
        checks,
        errorVi: 'Khối Rubik bị lệch chẵn-lẻ (parity). Hãy kiểm tra lại 2 ô góc/cạnh có thể bị đọc nhầm hoặc xoay ngược mặt.',
      };
    }

    checks.parityOk = true;
    return { valid: true, checks, errorVi: null };
  }

  if (size === 2) {
    const desc = build2x2SolveDescriptor(faces);
    if ('errorVi' in desc) {
      return { valid: false, checks, errorVi: desc.errorVi };
    }
    checks.piecesOk = true;
    checks.parityOk = true;
    return { valid: true, checks, errorVi: null };
  }

  // 4×4: verify all 8 corner cubies match valid opposite-free unique triplets & twist sum % 3 === 0
  const max = size - 1;
  const cornerAt = (fk: FaceKey, r: number, c: number) => faces[fk][r * size + c] as FaceColor;
  const dColor = cornerAt('ny', max, 0);
  const lColor = cornerAt('nx', max, 0);
  const bColor = cornerAt('nz', max, max);
  if (
    dColor === lColor ||
    dColor === bColor ||
    lColor === bColor ||
    OPPOSITE_COLOR[dColor] === lColor ||
    OPPOSITE_COLOR[dColor] === bColor ||
    OPPOSITE_COLOR[lColor] === bColor
  ) {
    return {
      valid: false,
      checks,
      errorVi: 'Màu ở góc dưới-trái-sau khối 4×4 chưa hợp lệ. Hãy kiểm tra lại ảnh.',
    };
  }

  const uColor = OPPOSITE_COLOR[dColor];
  const rColor = OPPOSITE_COLOR[lColor];
  const fColor = OPPOSITE_COLOR[bColor];
  const cmap = new Map<FaceColor, string>([
    [uColor, 'U'],
    [rColor, 'R'],
    [fColor, 'F'],
    [dColor, 'D'],
    [lColor, 'L'],
    [bColor, 'B'],
  ]);

  const slots: Array<[FaceColor, FaceColor, FaceColor]> = [
    [cornerAt('py', max, max), cornerAt('px', 0, 0), cornerAt('pz', 0, max)],
    [cornerAt('py', max, 0), cornerAt('pz', 0, 0), cornerAt('nx', 0, max)],
    [cornerAt('py', 0, 0), cornerAt('nx', 0, 0), cornerAt('nz', 0, max)],
    [cornerAt('py', 0, max), cornerAt('nz', 0, 0), cornerAt('px', 0, max)],
    [cornerAt('ny', 0, max), cornerAt('pz', max, max), cornerAt('px', max, 0)],
    [cornerAt('ny', 0, 0), cornerAt('nx', max, max), cornerAt('pz', max, 0)],
    [cornerAt('ny', max, 0), cornerAt('nz', max, max), cornerAt('nx', max, 0)],
    [cornerAt('ny', max, max), cornerAt('px', max, max), cornerAt('nz', max, 0)],
  ];

  const used = new Set<number>();
  let twistSum = 0;
  for (const raw of slots) {
    const triple = raw.map((c) => cmap.get(c)!);
    const key = [...triple].sort().join('');
    let matched = -1;
    let ori = -1;
    for (let r = 0; r < 8; r++) {
      if ([...REFERENCE_CORNERS[r]].sort().join('') === key) {
        matched = r;
        ori = triple.findIndex((ch) => ch === 'U' || ch === 'D');
        break;
      }
    }
    if (matched === -1 || used.has(matched) || ori < 0) {
      return {
        valid: false,
        checks,
        errorVi: 'Tổ hợp 8 góc khối 4×4 chưa hợp lệ. Hãy kiểm tra lại ảnh.',
      };
    }
    used.add(matched);
    twistSum += ori;
  }

  if (twistSum % 3 !== 0) {
    return {
      valid: false,
      checks,
      errorVi: 'Một góc khối 4×4 bị xoắn hoặc nhập sai màu. Hãy rà soát lại các góc.',
    };
  }

  checks.piecesOk = true;
  checks.parityOk = true;
  return { valid: true, checks, errorVi: null };
}

/**
 * Validates and converts a 2×2 scanned state into a solvable 3×3 Kociemba string
 * by fixing the DLB corner's color frame and embedding solved virtual edges.
 * Returns `{ kociembaString, prefixMoves }` where prefixMoves (either [] or [U])
 * ensures corner parity matches virtual even edge parity.
 */
export function build2x2SolveDescriptor(faces: ScannedFacesMap): {
  kociembaString: string;
  prefixNotation: string[];
} | {
  errorVi: string;
} {
  const validation = validateScannedFaces(faces, 2);
  if (validation.errorVi) {
    return { errorVi: validation.errorVi };
  }

  // Extract all 8 corner sticker triples in Kociemba 3x3 slot order:
  // URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB
  const idx = (fk: FaceKey, r: number, c: number): FaceColor => faces[fk][r * 2 + c] as FaceColor;

  // Determine the 3 reference colors from the DBL corner (held fixed at indices D=2, L=2, B=3)
  const dColor = idx('ny', 1, 0); // D face, bottom-left = DBL
  const lColor = idx('nx', 1, 0); // L face, bottom-left = DBL
  const bColor = idx('nz', 1, 1); // B face, bottom-right = DBL

  if (
    dColor === lColor ||
    dColor === bColor ||
    lColor === bColor ||
    OPPOSITE_COLOR[dColor] === lColor ||
    OPPOSITE_COLOR[dColor] === bColor ||
    OPPOSITE_COLOR[lColor] === bColor
  ) {
    return { errorVi: 'Các màu ở góc dưới-trái-sau không hợp lệ. Hãy kiểm tra lại ảnh.' };
  }

  const uColor = OPPOSITE_COLOR[dColor];
  const rColor = OPPOSITE_COLOR[lColor];
  const fColor = OPPOSITE_COLOR[bColor];

  const colorToCode = new Map<FaceColor, 'U' | 'R' | 'F' | 'D' | 'L' | 'B'>([
    [uColor, 'U'],
    [rColor, 'R'],
    [fColor, 'F'],
    [dColor, 'D'],
    [lColor, 'L'],
    [bColor, 'B'],
  ]);

  const toCode = (c: FaceColor) => colorToCode.get(c)!;

  // Map each 2x2 face into a 3x3 face with virtual solved edges matching the deduced frame
  const expandFace = (fk: FaceKey, code: 'U' | 'R' | 'F' | 'D' | 'L' | 'B'): string => {
    const c00 = toCode(idx(fk, 0, 0));
    const c01 = toCode(idx(fk, 0, 1));
    const c10 = toCode(idx(fk, 1, 0));
    const c11 = toCode(idx(fk, 1, 1));
    return `${c00}${code}${c01}${code}${code}${code}${c10}${code}${c11}`;
  };

  // Validate that every one of the 8 corners is unique and has a valid orientation
  const CORNER_SLOTS: Array<[FaceColor, FaceColor, FaceColor]> = [
    [idx('py', 1, 1), idx('px', 0, 0), idx('pz', 0, 1)], // URF
    [idx('py', 1, 0), idx('pz', 0, 0), idx('nx', 0, 1)], // UFL
    [idx('py', 0, 0), idx('nx', 0, 0), idx('nz', 0, 1)], // ULB
    [idx('py', 0, 1), idx('nz', 0, 0), idx('px', 0, 1)], // UBR
    [idx('ny', 0, 1), idx('pz', 1, 1), idx('px', 1, 0)], // DFR
    [idx('ny', 0, 0), idx('nx', 1, 1), idx('pz', 1, 0)], // DLF
    [idx('ny', 1, 0), idx('nz', 1, 1), idx('nx', 1, 0)], // DBL
    [idx('ny', 1, 1), idx('px', 1, 1), idx('nz', 1, 0)], // DRB
  ];

  const REFERENCE_CORNERS: string[] = [
    'URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB',
  ];

  const cp: number[] = [];
  const co: number[] = [];
  const used = new Set<number>();

  for (let slot = 0; slot < 8; slot++) {
    const triple = CORNER_SLOTS[slot].map(toCode);
    const key = [...triple].sort().join('');
    let matchedIdx = -1;
    let ori = -1;
    for (let r = 0; r < 8; r++) {
      const ref = REFERENCE_CORNERS[r];
      if ([...ref].sort().join('') === key) {
        matchedIdx = r;
        const udPos = triple.findIndex((ch) => ch === 'U' || ch === 'D');
        ori = udPos;
        break;
      }
    }
    if (matchedIdx === -1 || used.has(matchedIdx) || ori < 0) {
      return {
        errorVi: 'Tổ hợp màu ở các góc khối 2×2 chưa hợp lệ. Hãy kiểm tra lại ảnh bị chói hoặc xoay ngược.',
      };
    }
    used.add(matchedIdx);
    cp.push(matchedIdx);
    co.push(ori);
  }

  const twistSum = co.reduce((a, b) => a + b, 0);
  if (twistSum % 3 !== 0) {
    return {
      errorVi: 'Một góc đang bị xoắn hoặc nhập sai màu. Hãy rà soát lại các ô góc.',
    };
  }

  // Compute corner permutation parity (count inversions)
  let inversions = 0;
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) {
      if (cp[i] > cp[j]) inversions++;
    }
  }
  const oddParity = inversions % 2 === 1;

  if (!oddParity) {
    const kociembaString =
      expandFace('py', 'U') +
      expandFace('px', 'R') +
      expandFace('pz', 'F') +
      expandFace('ny', 'D') +
      expandFace('nx', 'L') +
      expandFace('nz', 'B');
    return { kociembaString, prefixNotation: [] };
  }

  // Apply one U turn to the 2x2 faces so corner parity becomes even to match virtual solved edges
  const uCw = rotateFaceGridCW(faces.py, 2);
  const rotated: ScannedFacesMap = {
    py: uCw,
    px: [faces.nz[0], faces.nz[1], faces.px[2], faces.px[3]],
    pz: [faces.px[0], faces.px[1], faces.pz[2], faces.pz[3]],
    nx: [faces.pz[0], faces.pz[1], faces.nx[2], faces.nx[3]],
    nz: [faces.nx[0], faces.nx[1], faces.nz[2], faces.nz[3]],
    ny: [...faces.ny],
  };

  const expandRot = (fk: FaceKey, code: 'U' | 'R' | 'F' | 'D' | 'L' | 'B'): string => {
    const c00 = toCode(rotated[fk][0] as FaceColor);
    const c01 = toCode(rotated[fk][1] as FaceColor);
    const c10 = toCode(rotated[fk][2] as FaceColor);
    const c11 = toCode(rotated[fk][3] as FaceColor);
    return `${c00}${code}${c01}${code}${code}${code}${c10}${code}${c11}`;
  };

  const kociembaString =
    expandRot('py', 'U') +
    expandRot('px', 'R') +
    expandRot('pz', 'F') +
    expandRot('ny', 'D') +
    expandRot('nx', 'L') +
    expandRot('nz', 'B');

  return { kociembaString, prefixNotation: ['U'] };
}

/**
 * Parses a standard WCA/Kociemba move string (e.g. "R U2 F' D2 L") into quarter-turn CubeMove[].
 */
export function parseAlgorithmToMoves(alg: string, size: CubeSize): CubeMove[] {
  const moveMap = getStandardMovesForSize(size);
  const tokens = alg
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const result: CubeMove[] = [];

  for (const token of tokens) {
    if (token.endsWith('2')) {
      const base = token.slice(0, -1);
      const mv = moveMap[base];
      if (!mv) continue;
      result.push({ ...mv }, { ...mv });
    } else {
      const mv = moveMap[token];
      if (!mv) continue;
      result.push({ ...mv });
    }
  }
  return result;
}
