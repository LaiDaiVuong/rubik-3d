export type Axis = 'x' | 'y' | 'z';
export type CubeSize = 2 | 3 | 4;
export type LayerIndex = number; // 0 .. size - 1
export type RotationDir = 1 | -1; // +1 = +90deg right-hand rule, -1 = -90deg right-hand rule

export type FaceKey = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';

export type FaceColor = 'white' | 'yellow' | 'red' | 'orange' | 'blue' | 'green';

export type CubeFinish = 'uv-gloss' | 'matte' | 'carbon';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type BackgroundThemeId = 'navy' | 'graphite' | 'plum' | 'slate';

export const DEFAULT_BG_THEME: BackgroundThemeId = 'navy';

export interface BackgroundTheme {
  id: BackgroundThemeId;
  labelVi: string;
  isLight: boolean;
  bgHex: string;
  floorInnerRgba: string;
  floorMidRgba: string;
  floorOuterRgba: string;
  swatchHex: string;
  swatchBorderHex: string;
  contactShadowOpacity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  envIntensity: number;
}

export const BACKGROUND_THEMES: Record<BackgroundThemeId, BackgroundTheme> = {
  navy: {
    id: 'navy',
    labelVi: 'Xanh đêm',
    isLight: false,
    bgHex: '#0e1b2c',
    floorInnerRgba: 'rgba(46, 86, 140, 0.44)',
    floorMidRgba: 'rgba(24, 48, 84, 0.22)',
    floorOuterRgba: 'rgba(14, 27, 44, 0.0)',
    swatchHex: '#152b47',
    swatchBorderHex: 'rgba(147,197,253,0.42)',
    contactShadowOpacity: 0.72,
    hemiSkyHex: 0xa8ccf8,
    hemiGroundHex: 0x0d192a,
    hemiIntensity: 0.58,
    envIntensity: 0.52,
  },
  graphite: {
    id: 'graphite',
    labelVi: 'Xám than',
    isLight: false,
    bgHex: '#1c222d',
    floorInnerRgba: 'rgba(66, 78, 98, 0.40)',
    floorMidRgba: 'rgba(40, 48, 62, 0.20)',
    floorOuterRgba: 'rgba(28, 34, 45, 0.0)',
    swatchHex: '#283140',
    swatchBorderHex: 'rgba(203,213,225,0.34)',
    contactShadowOpacity: 0.66,
    hemiSkyHex: 0xcbd5e1,
    hemiGroundHex: 0x161b24,
    hemiIntensity: 0.58,
    envIntensity: 0.50,
  },
  plum: {
    id: 'plum',
    labelVi: 'Tím trầm',
    isLight: false,
    bgHex: '#1b152a',
    floorInnerRgba: 'rgba(78, 56, 122, 0.40)',
    floorMidRgba: 'rgba(44, 32, 72, 0.20)',
    floorOuterRgba: 'rgba(27, 21, 42, 0.0)',
    swatchHex: '#2b2045',
    swatchBorderHex: 'rgba(196,181,253,0.38)',
    contactShadowOpacity: 0.70,
    hemiSkyHex: 0xd8c8ff,
    hemiGroundHex: 0x150f24,
    hemiIntensity: 0.56,
    envIntensity: 0.50,
  },
  slate: {
    id: 'slate',
    labelVi: 'Xám sương',
    isLight: true,
    bgHex: '#d5dde8',
    floorInnerRgba: 'rgba(246, 249, 253, 0.62)',
    floorMidRgba: 'rgba(222, 230, 240, 0.26)',
    floorOuterRgba: 'rgba(213, 221, 232, 0.0)',
    swatchHex: '#c6d1e0',
    swatchBorderHex: 'rgba(15,23,42,0.24)',
    contactShadowOpacity: 0.42,
    hemiSkyHex: 0xf8fafc,
    hemiGroundHex: 0xc2ccd9,
    hemiIntensity: 0.55,
    envIntensity: 0.46,
  },
};

export const BACKGROUND_THEME_ORDER: BackgroundThemeId[] = [
  'navy',
  'graphite',
  'plum',
  'slate',
];

export interface CubeMove {
  axis: Axis;
  layer: LayerIndex;
  dir: RotationDir;
}

export interface CubieState {
  id: number;
  x: LayerIndex;
  y: LayerIndex;
  z: LayerIndex;
  stickers: Partial<Record<FaceKey, FaceColor>>;
}

export type CubeState = CubieState[];

export interface SolvedFaceInfo {
  face: FaceKey;
  color: FaceColor;
  colorHex: string;
}

export interface MoveDescriptor {
  move: CubeMove;
  notation: string;
  clockwiseFromFace: boolean;
  faceColorHex: string;
  labelVi: string;
}

export const FACE_COLORS: Record<FaceColor, string> = {
  white: '#eef1f6',
  yellow: '#ebb400',
  red: '#bc121a',
  orange: '#e65000',
  blue: '#0042ad',
  green: '#007d3c',
};

export const FACE_DEFAULT_COLOR: Record<FaceKey, FaceColor> = {
  py: 'white',
  ny: 'yellow',
  px: 'red',
  nx: 'orange',
  pz: 'blue',
  nz: 'green',
};

export type AppPhase = 'ready' | 'playing' | 'scrambling' | 'solving' | 'solved';
