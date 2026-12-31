import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { CubeAudioEngine } from '../audio/cubeAudio';
import { computeDragMove, isInteriorCoord } from '../cube/cubeModel';
import {
  Axis,
  BACKGROUND_THEMES,
  BackgroundThemeId,
  CubeFinish,
  CubeMove,
  CubeSize,
  CubeState,
  DEFAULT_BG_THEME,
  FACE_COLORS,
  FaceColor,
  FaceKey,
  GraphicsQuality,
  LayerIndex,
  RotationDir,
} from '../cube/types';
import { CubeCelebrationSystem } from './celebrationEffects';
import {
  buildHintArrowMesh,
  createBeveledTileGeometry,
  createCubieBodyGeometry,
  createInternalCoreGroup,
} from './cubeGeometry';
import { createProceduralTextures, ProceduralTextureSet } from './proceduralTextures';

interface CubieMeshRecord {
  group: THREE.Group;
  grid: THREE.Vector3; // exact integer coords in [0 .. size - 1]
}

interface QueuedTurn {
  move: CubeMove;
  durationMs: number;
  isScramble?: boolean;
  isAutoSolve?: boolean;
  silent?: boolean;
  onDone?: () => void;
}

interface ActiveTurn {
  move: CubeMove;
  cubies: CubieMeshRecord[];
  startAngle: number;
  targetAngle: number;
  elapsed: number;
  duration: number; // seconds
  isScramble: boolean;
  isAutoSolve: boolean;
  silent: boolean;
  snapPlayed: boolean;
  onDone?: () => void;
}

interface DragState {
  pointerId: number;
  cubie: CubieMeshRecord;
  faceNormal: THREE.Vector3;
  startScreenX: number;
  startScreenY: number;
  lockedMove: CubeMove | null;
  attachedCubies: CubieMeshRecord[];
  dragScreenDir: THREE.Vector2;
  currentAngle: number;
  passedTick: boolean;
  lastTime: number;
  lastAngle: number;
  angularVelocity: number;
}

export interface RubikSceneCallbacks {
  onMoveCommitted: (move: CubeMove, meta: { isScramble: boolean; isAutoSolve: boolean }) => void;
  onQueueIdle: () => void;
}

const BASE_CUBIE_STEP = 1.006; // base 3x3 cubie pitch
const TOTAL_CUBE_SIZE = BASE_CUBIE_STEP * 3; // constant outer cube width across 2x2, 3x3, 4x4
const DEFAULT_CAMERA_DIR = new THREE.Vector3(0.56, 0.44, 0.70).normalize();
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0, -0.36, 0);

// Reusable zero-GC math scratch variables
const _ndc = new THREE.Vector2();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _mat4 = new THREE.Matrix4();
const _spherical = new THREE.Spherical();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();

function computeIdealCameraDistance(aspect: number): number {
  // Desktop landscape: ~10.3 units so cube floats cleanly above bottom dock & hint/theme bars.
  // Portrait mobile (aspect ~0.46): pull camera further back so cube never clips horizontally.
  if (aspect >= 1) {
    return 10.3;
  }
  return THREE.MathUtils.clamp(9.8 / Math.max(aspect, 0.42), 11.0, 17.2);
}

function getIdealCameraPosition(aspect: number, out = new THREE.Vector3()): THREE.Vector3 {
  const dist = computeIdealCameraDistance(aspect);
  return out.copy(DEFAULT_CAMERA_DIR).multiplyScalar(dist).add(DEFAULT_CAMERA_TARGET);
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * Silky-smooth S-curve (quintic smoothstep / easeInOutCubic hybrid) with zero jerk
 * at both start and end — ideal for flowing multi-turn scramble & auto-solve sequences.
 */
function easeFluidInOut(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5
    ? 4 * t * t * t
    : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Velvety quintic ease-out for drag-release snapping (preserves natural hand momentum).
 */
function easeVelvetOut(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.pow(1 - t, 4);
}

/**
 * Precision speedcube single-turn easing: swift fluid launch with a whisper-smooth
 * magnetic lock-in (zero harsh bounce).
 */
function easePrecisionTurn(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Blend easeInOutCubic (smooth start) with easeOutQuart (silky magnetic settle)
  const inOut = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const out = 1 - Math.pow(1 - t, 4);
  return inOut * 0.65 + out * 0.35;
}

export class RubikSceneController {
  private container: HTMLElement;
  private audio: CubeAudioEngine;
  private callbacks: RubikSceneCallbacks;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private textures: ProceduralTextureSet;
  private envMap: THREE.Texture;

  private cubeSize: CubeSize = 3;
  private cubieStep = BASE_CUBIE_STEP;
  private bgThemeId: BackgroundThemeId = DEFAULT_BG_THEME;
  private currentFinish: CubeFinish = 'uv-gloss';
  private graphicsQuality: GraphicsQuality = 'high';

  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private softboxes: THREE.RectAreaLight[] = [];
  private floorMat!: THREE.MeshBasicMaterial;
  private shadowCatcher: THREE.Mesh | null = null;
  private floorShadowMat: THREE.ShadowMaterial | null = null;
  private contactShadowMat!: THREE.MeshBasicMaterial;
  private internalCore!: THREE.Group;
  private celebrationFx!: CubeCelebrationSystem;
  private victoryAnim: { elapsed: number; duration: number; kind: 'face' | 'grand' } | null = null;

  private cubeSwayWrapper: THREE.Group;
  private cubeRoot: THREE.Group;
  private pivotGroup: THREE.Group;
  private swayAngle = new THREE.Vector3();
  private swayVel = new THREE.Vector3();
  private cubies: CubieMeshRecord[] = [];
  private interactableMeshes: THREE.Object3D[] = [];
  private hintGroup: THREE.Group | null = null;
  private hintLabelEl: HTMLElement | null = null;
  private currentHintKey = '';
  private lastHintMove: CubeMove | null = null;
  private lastHintAccent = '#f5c400';

  private bodyMaterial: THREE.MeshPhysicalMaterial;
  private stickerMaterials: Record<FaceColor, THREE.MeshPhysicalMaterial>;
  private whiteCenterMaterial: THREE.MeshPhysicalMaterial;
  private sharedBodyGeo: THREE.BufferGeometry;
  private sharedTileGeo: THREE.BufferGeometry;

  private raycaster = new THREE.Raycaster();
  private drag: DragState | null = null;
  private dragDisplayAngle = 0;
  private activeTurn: ActiveTurn | null = null;
  private turnQueue: QueuedTurn[] = [];

  private cameraResetTarget: THREE.Vector3 | null = null;
  private cameraOrbitVel = new THREE.Vector2(0, 0);

  // On-demand / paced rendering state
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private lastTickTime = 0;
  private disposed = false;

  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    audio: CubeAudioEngine,
    callbacks: RubikSceneCallbacks,
  ) {
    this.container = container;
    this.audio = audio;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'rubik-canvas');
    container.appendChild(this.renderer.domElement);

    // Scene & studio atmosphere (default dark studio theme)
    const initialTheme = BACKGROUND_THEMES[this.bgThemeId];
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(initialTheme.bgHex);
    this.scene.fog = new THREE.FogExp2(initialTheme.bgHex, 0.022);

    // Camera (aspect-aware framing so cube has generous breathing room on desktop & mobile)
    const aspect = width / height;
    this.camera = new THREE.PerspectiveCamera(36, aspect, 0.1, 80);
    getIdealCameraPosition(aspect, this.camera.position);
    this.camera.lookAt(DEFAULT_CAMERA_TARGET);

    // Procedural Studio IBL Environment (RoomEnvironment) on EVERY device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envMap = pmrem.fromScene(roomEnv, 0.04).texture;
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = initialTheme.envIntensity;
    roomEnv.dispose();
    pmrem.dispose();

    // Procedural PBR textures
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    // Studio lighting rig
    this.setupLighting();
    this.setupStudioStage();

    // Shared geometries & PBR materials
    this.sharedBodyGeo = createCubieBodyGeometry();
    this.sharedTileGeo = createBeveledTileGeometry();

    this.bodyMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x15181e,
      roughness: 0.42,
      metalness: 0.05,
      bumpMap: this.textures.absBumpMap,
      bumpScale: 0.004,
      clearcoat: 0.28,
      clearcoatRoughness: 0.35,
    });

    this.stickerMaterials = {
      white: this.makeStickerMat(FACE_COLORS.white),
      yellow: this.makeStickerMat(FACE_COLORS.yellow),
      red: this.makeStickerMat(FACE_COLORS.red),
      orange: this.makeStickerMat(FACE_COLORS.orange),
      blue: this.makeStickerMat(FACE_COLORS.blue),
      green: this.makeStickerMat(FACE_COLORS.green),
    };

    this.whiteCenterMaterial = this.makeStickerMat('#ffffff');
    this.whiteCenterMaterial.map = this.textures.centerEmblemMap;

    // Assemble Rubik's Cube inside an outer sway wrapper so cubeRoot local space stays exact identity
    this.cubeSwayWrapper = new THREE.Group();
    this.cubeSwayWrapper.name = 'rubik-sway-wrapper';
    this.scene.add(this.cubeSwayWrapper);

    this.cubeRoot = new THREE.Group();
    this.cubeRoot.name = 'rubik-cube-root';
    this.cubeSwayWrapper.add(this.cubeRoot);

    this.pivotGroup = new THREE.Group();
    this.pivotGroup.name = 'layer-pivot';
    this.cubeRoot.add(this.pivotGroup);

    this.internalCore = createInternalCoreGroup();
    this.cubeRoot.add(this.internalCore);

    this.celebrationFx = new CubeCelebrationSystem();
    this.scene.add(this.celebrationFx.group);

    this.buildCubies();

    // OrbitControls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.78;
    this.controls.zoomSpeed = 0.75;
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 20.0;
    this.controls.target.copy(DEFAULT_CAMERA_TARGET);

    this.controls.addEventListener('start', () => {
      // Cancel any scripted camera reset immediately when the user grabs the camera
      this.cameraResetTarget = null;
    });
    this.controls.addEventListener('change', () => {
      this.requestRender();
    });

    // Pre-warm shaders on hardware GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind interaction listeners
    this.bindEvents();

    // Live ResizeObserver
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    // Render first frame
    this.requestRender();
  }

  private makeStickerMat(hex: string): THREE.MeshPhysicalMaterial {
    // Satin-UV speedcube finish: refined bevel luster without blinding white top-down glare
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      roughness: 0.25,
      roughnessMap: this.textures.tileRoughnessMap,
      metalness: 0.01,
      clearcoat: 0.36,
      clearcoatRoughness: 0.28,
      reflectivity: 0.42,
      envMapIntensity: 0.56,
    });
  }

  private setupLighting(): void {
    const initialTheme = BACKGROUND_THEMES[this.bgThemeId];
    // Adaptive sky/ground hemisphere fill tuned per background theme
    this.hemiLight = new THREE.HemisphereLight(
      initialTheme.hemiSkyHex,
      initialTheme.hemiGroundHex,
      initialTheme.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    // Feathered 45-degree warm studio key light (angled off-zenith so top-down view never glares white)
    this.keyLight = new THREE.DirectionalLight(0xfff4e4, 1.32);
    this.keyLight.position.set(7.2, 5.4, 6.4);
    if (!this.isSoftwareGl) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.near = 2;
      this.keyLight.shadow.camera.far = 24;
      const d = 4.2;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
      this.keyLight.shadow.radius = 3;
    }
    this.scene.add(this.keyLight);

    // Cool studio rim light from rear-left for crisp bevel edge separation
    const rimLight = new THREE.DirectionalLight(0xc6deff, 0.95);
    rimLight.position.set(-6.8, 4.2, -5.8);
    this.scene.add(rimLight);

    // Subtle warm bounce from below so lower tiles remain legible
    const bounceLight = new THREE.DirectionalLight(0xffe8cc, 0.36);
    bounceLight.position.set(2.2, -5.8, 3.0);
    this.scene.add(bounceLight);

    // Feathered side-bank studio softboxes on GPU (never directly overhead, zero top-face whiteout!)
    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const frontSideBank = new THREE.RectAreaLight(0xfff8ee, 1.05, 4.4, 2.6);
      frontSideBank.position.set(7.4, 3.4, 5.4);
      frontSideBank.lookAt(0, 0, 0);
      this.scene.add(frontSideBank);

      const rearSideBank = new THREE.RectAreaLight(0xd8e8ff, 0.9, 3.6, 4.8);
      rearSideBank.position.set(-7.2, 2.6, 2.4);
      rearSideBank.lookAt(0, 0, 0);
      this.scene.add(rearSideBank);

      this.softboxes = [frontSideBank, rearSideBank];
    }
  }

  private setupStudioStage(): void {
    const initialTheme = BACKGROUND_THEMES[this.bgThemeId];
    // Seamless alpha-feathered studio stage glow (zero horizon band on any theme)
    const floorGeo = new THREE.CircleGeometry(14, 64);
    this.floorMat = new THREE.MeshBasicMaterial({
      map: this.textures.floorGradientMaps[this.bgThemeId],
      transparent: true,
      depthWrite: false,
    });
    const floor = new THREE.Mesh(floorGeo, this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.42;
    this.scene.add(floor);

    // Real-time directional shadow catcher plane on GPU (invisible except for soft cast shadow)
    if (!this.isSoftwareGl) {
      const catcherGeo = new THREE.PlaneGeometry(18, 18);
      this.floorShadowMat = new THREE.ShadowMaterial({
        opacity: initialTheme.isLight ? 0.14 : 0.34,
        depthWrite: false,
      });
      this.shadowCatcher = new THREE.Mesh(catcherGeo, this.floorShadowMat);
      this.shadowCatcher.rotation.x = -Math.PI / 2;
      this.shadowCatcher.position.y = -2.408;
      this.shadowCatcher.receiveShadow = true;
      this.scene.add(this.shadowCatcher);
    }

    // Soft radial contact shadow plane directly beneath the cube (clean Y separation, zero Z-fighting)
    const shadowGeo = new THREE.PlaneGeometry(5.6, 5.6);
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadowMap,
      transparent: true,
      opacity: initialTheme.contactShadowOpacity,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(shadowGeo, this.contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -2.392;
    this.scene.add(contactShadow);
  }

  private buildCubies(customState?: CubeState): void {
    // Clean existing cubies if resetting or switching cube size
    for (const rec of this.cubies) {
      this.cubeRoot.remove(rec.group);
      this.pivotGroup.remove(rec.group);
    }
    this.cubies = [];
    this.interactableMeshes = [];

    const size = this.cubeSize;
    const max = size - 1;
    const half = max / 2;
    const cubieScale = this.cubieStep / BASE_CUBIE_STEP;
    const tileOffset = 0.456;

    const stateLookup = customState
      ? new Map(customState.map((c) => [`${c.x},${c.y},${c.z}`, c]))
      : null;

    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        for (let z = 0; z < size; z++) {
          // Skip interior invisible cubies (center occupied by internal metallic core)
          if (isInteriorCoord(x, y, z, size)) continue;

          const customCubie = stateLookup?.get(`${x},${y},${z}`);
          const stickers = customCubie?.stickers;

          const group = new THREE.Group();
          group.scale.setScalar(cubieScale);
          group.position.set(
            (x - half) * this.cubieStep,
            (y - half) * this.cubieStep,
            (z - half) * this.cubieStep,
          );

          const body = new THREE.Mesh(this.sharedBodyGeo, this.bodyMaterial);
          body.castShadow = !this.isSoftwareGl;
          body.receiveShadow = !this.isSoftwareGl;
          group.add(body);

          const record: CubieMeshRecord = {
            group,
            grid: new THREE.Vector3(x, y, z),
          };
          body.userData.cubieRecord = record;
          this.interactableMeshes.push(body);

          const addTile = (
            colorKey: FaceColor,
            pos: [number, number, number],
            rot: [number, number, number],
            useCenterEmblem = false,
          ) => {
            const mat = useCenterEmblem
              ? this.whiteCenterMaterial
              : this.stickerMaterials[colorKey];
            const tile = new THREE.Mesh(this.sharedTileGeo, mat);
            tile.position.set(pos[0], pos[1], pos[2]);
            tile.rotation.set(rot[0], rot[1], rot[2]);
            tile.castShadow = false;
            tile.receiveShadow = !this.isSoftwareGl;
            tile.userData.cubieRecord = record;
            group.add(tile);
            this.interactableMeshes.push(tile);
          };

          if (x === max) {
            const c = stickers?.px ?? 'red';
            addTile(c, [tileOffset, 0, 0], [0, Math.PI / 2, 0]);
          }
          if (x === 0) {
            const c = stickers?.nx ?? 'orange';
            addTile(c, [-tileOffset, 0, 0], [0, -Math.PI / 2, 0]);
          }
          if (y === max) {
            const c = stickers?.py ?? 'white';
            const isWhiteCenter = size === 3 && x === 1 && z === 1 && c === 'white';
            addTile(c, [0, tileOffset, 0], [-Math.PI / 2, 0, 0], isWhiteCenter);
          }
          if (y === 0) {
            const c = stickers?.ny ?? 'yellow';
            addTile(c, [0, -tileOffset, 0], [Math.PI / 2, 0, 0]);
          }
          if (z === max) {
            const c = stickers?.pz ?? 'blue';
            addTile(c, [0, 0, tileOffset], [0, 0, 0]);
          }
          if (z === 0) {
            const c = stickers?.nz ?? 'green';
            addTile(c, [0, 0, -tileOffset], [0, Math.PI, 0]);
          }

          this.cubeRoot.add(group);
          this.cubies.push(record);
        }
      }
    }
  }

  public setCubeSize(size: CubeSize): void {
    if (size === this.cubeSize && this.cubies.length > 0) return;
    this.cubeSize = size;
    this.cubieStep = TOTAL_CUBE_SIZE / size;
    const coreScale = size === 2 ? 0.66 : size === 3 ? 1.0 : 0.86;
    this.internalCore.scale.setScalar(coreScale);
    this.resetCubeVisuals();
  }

  public setBackgroundTheme(themeId: BackgroundThemeId): void {
    this.bgThemeId = themeId;
    const theme = BACKGROUND_THEMES[themeId];
    const bgColor = new THREE.Color(theme.bgHex);

    this.scene.background = bgColor;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(bgColor);
      this.scene.fog.density = theme.isLight ? 0.018 : 0.022;
    }

    this.floorMat.map = this.textures.floorGradientMaps[themeId];
    this.floorMat.needsUpdate = true;

    if (this.floorShadowMat) {
      this.floorShadowMat.opacity = theme.isLight ? 0.14 : 0.34;
      this.floorShadowMat.needsUpdate = true;
    }

    this.contactShadowMat.opacity = theme.contactShadowOpacity;
    this.contactShadowMat.needsUpdate = true;

    this.hemiLight.color.setHex(theme.hemiSkyHex);
    this.hemiLight.groundColor.setHex(theme.hemiGroundHex);
    this.hemiLight.intensity = theme.hemiIntensity;
    this.updateEnvIntensity();

    // Refresh active 3D hint arrow so contrast adapts immediately
    if (this.lastHintMove) {
      this.currentHintKey = '';
      this.setHintMove(this.lastHintMove, this.lastHintAccent);
    } else {
      this.requestRender();
    }
  }

  private updateEnvIntensity(): void {
    const theme = BACKGROUND_THEMES[this.bgThemeId];
    const mult =
      this.graphicsQuality === 'low' ? 0.58 : this.graphicsQuality === 'medium' ? 0.85 : 1.0;
    this.scene.environmentIntensity = theme.envIntensity * mult;
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const dpr = window.devicePixelRatio || 1;

    const targetRatio =
      this.isSoftwareGl || quality === 'low'
        ? 1
        : quality === 'medium'
          ? Math.min(dpr, 1.5)
          : Math.min(dpr, 2);

    this.renderer.setPixelRatio(targetRatio);
    this.renderer.setSize(width, height, false);

    // Shadows: disabled in low quality, 512px in medium, 1024px in high (on hardware GPU)
    const shadowsEnabled = !this.isSoftwareGl && quality !== 'low';
    this.renderer.shadowMap.enabled = shadowsEnabled;
    this.keyLight.castShadow = shadowsEnabled;
    if (shadowsEnabled) {
      const mapSize = quality === 'medium' ? 512 : 1024;
      if (this.keyLight.shadow.mapSize.x !== mapSize) {
        this.keyLight.shadow.mapSize.set(mapSize, mapSize);
        if (this.keyLight.shadow.map) {
          this.keyLight.shadow.map.dispose();
          this.keyLight.shadow.map = null;
        }
      }
    }
    this.renderer.shadowMap.needsUpdate = true;
    if (this.shadowCatcher) {
      this.shadowCatcher.visible = shadowsEnabled;
    }

    // Expensive LTC RectAreaLight softboxes active only on High quality GPU
    const useSoftboxes = !this.isSoftwareGl && quality === 'high';
    for (const box of this.softboxes) {
      box.visible = useSoftboxes;
    }

    // Scale 3D celebration particle counts smoothly for weak devices
    this.celebrationFx.setQualityScale(
      quality === 'low' ? 0.35 : quality === 'medium' ? 0.65 : 1.0,
    );

    this.updateEnvIntensity();
    this.applyFinishMaterials();
    this.requestRender();
  }

  public setFinish(finish: CubeFinish): void {
    this.currentFinish = finish;
    this.applyFinishMaterials();
    this.requestRender();
  }

  private applyFinishMaterials(): void {
    const finish = this.currentFinish;
    const isLow = this.graphicsQuality === 'low';
    const allStickerMats = [
      ...Object.values(this.stickerMaterials),
      this.whiteCenterMaterial,
    ];

    if (finish === 'uv-gloss') {
      this.bodyMaterial.color.setHex(0x15181e);
      this.bodyMaterial.map = null;
      this.bodyMaterial.bumpMap = isLow ? null : this.textures.absBumpMap;
      this.bodyMaterial.bumpScale = 0.004;
      this.bodyMaterial.roughness = 0.44;
      this.bodyMaterial.clearcoat = isLow ? 0 : 0.24;
      this.bodyMaterial.needsUpdate = true;

      for (const m of allStickerMats) {
        m.roughness = isLow ? 0.42 : 0.25;
        m.roughnessMap = isLow ? null : this.textures.tileRoughnessMap;
        m.metalness = 0.01;
        m.clearcoat = isLow ? 0 : 0.36;
        m.clearcoatRoughness = 0.28;
        m.reflectivity = isLow ? 0.2 : 0.42;
        m.envMapIntensity = isLow ? 0.28 : 0.56;
        m.bumpMap = null;
        m.needsUpdate = true;
      }
    } else if (finish === 'matte') {
      this.bodyMaterial.color.setHex(0x181c24);
      this.bodyMaterial.map = null;
      this.bodyMaterial.bumpMap = isLow ? null : this.textures.absBumpMap;
      this.bodyMaterial.bumpScale = 0.007;
      this.bodyMaterial.roughness = 0.64;
      this.bodyMaterial.clearcoat = 0;
      this.bodyMaterial.needsUpdate = true;

      for (const m of allStickerMats) {
        m.roughness = 0.54;
        m.roughnessMap = isLow ? null : this.textures.tileRoughnessMap;
        m.metalness = 0.0;
        m.clearcoat = isLow ? 0 : 0.05;
        m.clearcoatRoughness = 0.55;
        m.reflectivity = 0.22;
        m.envMapIntensity = isLow ? 0.24 : 0.40;
        m.bumpMap = isLow ? null : this.textures.absBumpMap;
        m.bumpScale = 0.003;
        m.needsUpdate = true;
      }
    } else {
      // Carbon luxury speedcube edition
      this.bodyMaterial.color.setHex(0xffffff);
      this.bodyMaterial.map = this.textures.carbonMap;
      this.bodyMaterial.bumpMap = isLow ? null : this.textures.carbonBumpMap;
      this.bodyMaterial.bumpScale = 0.012;
      this.bodyMaterial.roughness = 0.36;
      this.bodyMaterial.clearcoat = isLow ? 0 : 0.55;
      this.bodyMaterial.needsUpdate = true;

      for (const m of allStickerMats) {
        m.roughness = isLow ? 0.40 : 0.30;
        m.roughnessMap = isLow ? null : this.textures.tileRoughnessMap;
        m.metalness = 0.14;
        m.clearcoat = isLow ? 0 : 0.46;
        m.clearcoatRoughness = 0.26;
        m.reflectivity = isLow ? 0.25 : 0.48;
        m.envMapIntensity = isLow ? 0.30 : 0.58;
        m.bumpMap = isLow ? null : this.textures.carbonBumpMap;
        m.bumpScale = 0.0045;
        m.needsUpdate = true;
      }
    }
  }

  public setHintMove(move: CubeMove | null, accentHex = '#f5c400'): void {
    this.lastHintMove = move;
    this.lastHintAccent = accentHex;
    const isLightBg = BACKGROUND_THEMES[this.bgThemeId].isLight;
    const key = move
      ? `${this.cubeSize}:${move.axis}:${move.layer}:${move.dir}:${accentHex}:${isLightBg}`
      : '';
    if (key === this.currentHintKey) return;
    this.currentHintKey = key;

    if (this.hintGroup) {
      this.cubeRoot.remove(this.hintGroup);
      this.disposeGroup(this.hintGroup);
      this.hintGroup = null;
    }

    if (move) {
      this.hintGroup = buildHintArrowMesh(
        move,
        this.cubeSize,
        this.cubieStep,
        accentHex,
        isLightBg,
      );
      this.cubeRoot.add(this.hintGroup);
      if (this.hintLabelEl) {
        this.updateHintAnchor();
      }
    }

    this.requestRender();
  }

  public setHintLabelElement(el: HTMLElement | null): void {
    this.hintLabelEl = el;
    if (el && this.lastHintMove) {
      this.updateHintAnchor();
    }
  }

  public refreshHintAnchor(): void {
    if (this.hintLabelEl && this.lastHintMove) {
      this.updateHintAnchor();
    }
  }

  private updateHintAnchor(): void {
    const el = this.hintLabelEl;
    const move = this.lastHintMove;
    if (!el || !move) return;

    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;

    this.cubeRoot.updateMatrixWorld();
    this.camera.updateMatrixWorld();

    // 1. Project all 8 outer corners of the cube to compute exact 2D screen bounding box
    const halfExtent = TOTAL_CUBE_SIZE / 2 + 0.14;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        for (let sz = -1; sz <= 1; sz += 2) {
          _v1.set(sx * halfExtent, sy * halfExtent, sz * halfExtent);
          _v1.applyMatrix4(this.cubeRoot.matrixWorld);
          _v1.project(this.camera);
          const px = (_v1.x * 0.5 + 0.5) * width;
          const py = (-_v1.y * 0.5 + 0.5) * height;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    }

    // 2. Project cube center and outer normal of the rotating slice
    _v1.set(0, 0, 0).applyMatrix4(this.cubeRoot.matrixWorld).project(this.camera);
    const cx = (_v1.x * 0.5 + 0.5) * width;
    const cy = (-_v1.y * 0.5 + 0.5) * height;

    const max = this.cubeSize - 1;
    _v2.set(0, 0, 0);
    if (move.axis === 'x') _v2.x = move.layer >= max / 2 ? 1 : -1;
    else if (move.axis === 'y') _v2.y = move.layer >= max / 2 ? 1 : -1;
    else _v2.z = move.layer >= max / 2 ? 1 : -1;

    if (this.cubeSize === 3 && move.layer === 1) {
      if (move.axis === 'x') _v2.set(-1, 0, 0);
      else if (move.axis === 'y') _v2.set(0, -1, 0);
      else _v2.set(0, 0, 1);
    }

    _v2.multiplyScalar(halfExtent * 1.45).applyMatrix4(this.cubeRoot.matrixWorld).project(this.camera);
    const fx = (_v2.x * 0.5 + 0.5) * width;
    const fy = (-_v2.y * 0.5 + 0.5) * height;

    let dx = fx - cx;
    let dy = fy - cy;
    const len = Math.hypot(dx, dy);
    if (len < 6) {
      dx = 0.86;
      dy = -0.5;
    } else {
      dx /= len;
      dy /= len;
    }

    // 3. Push cleanly OUTSIDE the cube's 2D bounding box along ray (dx, dy)
    const labelHalfW = Math.max(30, (el.offsetWidth || 68) / 2);
    const labelHalfH = Math.max(32, (el.offsetHeight || 72) / 2);
    const pad = width < 520 ? 28 : 42;
    const boxL = minX - pad - labelHalfW * 0.35;
    const boxR = maxX + pad + labelHalfW * 0.35;
    const boxT = minY - pad - labelHalfH * 0.3;
    const boxB = maxY + pad + labelHalfH * 0.3;

    const tx = dx > 1e-4 ? (boxR - cx) / dx : dx < -1e-4 ? (boxL - cx) / dx : Infinity;
    const ty = dy > 1e-4 ? (boxB - cy) / dy : dy < -1e-4 ? (boxT - cy) / dy : Infinity;
    const tExit = Math.min(tx, ty);

    const safeMarginX = Math.max(48, labelHalfW + 16);
    const safeTop = Math.max(96, labelHalfH + 72);
    const safeBottom = Math.max(134, labelHalfH + 108);

    let finalX = cx + dx * tExit;
    let finalY = cy + dy * tExit;

    const canPlaceLeft = boxL >= safeMarginX;
    const canPlaceRight = boxR <= width - safeMarginX;

    // On narrow portrait viewports, if clamping X pulls the letter over the cube, lift/drop cleanly outside Y bounds
    if (finalX < safeMarginX || finalX > width - safeMarginX) {
      finalX = THREE.MathUtils.clamp(finalX, safeMarginX, width - safeMarginX);
      finalY = dy >= 0 ? boxB : boxT;
    }

    // On wider viewports, if vertical exit collides with TopBarHud or BottomDock, sidestep to the cube's flank
    if ((finalY > height - safeBottom || finalY < safeTop) && (canPlaceLeft || canPlaceRight)) {
      const preferRight =
        Math.abs(dx) < 0.14
          ? width - maxX >= minX
          : dx >= 0;
      const useRight = preferRight ? canPlaceRight : !canPlaceLeft;
      finalX = useRight ? boxR : boxL;
      finalY =
        finalY > height - safeBottom
          ? minY + (maxY - minY) * 0.78
          : minY + (maxY - minY) * 0.22;
    }

    finalX = THREE.MathUtils.clamp(finalX, safeMarginX, width - safeMarginX);
    finalY = THREE.MathUtils.clamp(finalY, safeTop, height - safeBottom);

    el.style.left = `${finalX.toFixed(1)}px`;
    el.style.top = `${finalY.toFixed(1)}px`;
    el.style.transform = 'translate(-50%, -50%)';
    el.style.opacity = '1';
  }

  public triggerFaceSolvedEffect(face: FaceKey, faceColorHex: string): void {
    this.celebrationFx.triggerFaceSolved(face, faceColorHex);
    if (!this.victoryAnim || this.victoryAnim.kind === 'face') {
      this.victoryAnim = { elapsed: 0, duration: 0.48, kind: 'face' };
    }
    this.requestRender();
  }

  public triggerGrandVictoryEffect(): void {
    this.celebrationFx.triggerGrandVictory();
    this.victoryAnim = { elapsed: 0, duration: 1.65, kind: 'grand' };
    this.requestRender();
  }

  private disposeGroup(group: THREE.Group): void {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }

  public enqueueMove(
    move: CubeMove,
    options?: {
      durationMs?: number;
      isScramble?: boolean;
      isAutoSolve?: boolean;
      silent?: boolean;
      onDone?: () => void;
    },
  ): void {
    this.turnQueue.push({
      move,
      durationMs: options?.durationMs ?? 195,
      isScramble: options?.isScramble ?? false,
      isAutoSolve: options?.isAutoSolve ?? false,
      silent: options?.silent ?? false,
      onDone: options?.onDone,
    });
    this.pumpQueue();
    this.requestRender();
  }

  public clearQueue(): void {
    this.turnQueue = [];
  }

  public isBusy(): boolean {
    return this.activeTurn !== null || this.turnQueue.length > 0 || this.drag !== null;
  }

  public resetCubeVisuals(customState?: CubeState): void {
    this.turnQueue = [];
    if (this.activeTurn) {
      this.detachPivotWithoutSnap(this.activeTurn.cubies);
      this.activeTurn = null;
    }
    if (this.drag) {
      this.detachPivotWithoutSnap(this.drag.attachedCubies);
      this.drag = null;
      this.controls.enabled = true;
    }
    this.pivotGroup.rotation.set(0, 0, 0);
    this.swayAngle.set(0, 0, 0);
    this.swayVel.set(0, 0, 0);
    this.victoryAnim = null;
    this.cubeSwayWrapper.position.set(0, 0, 0);
    this.cubeSwayWrapper.rotation.set(0, 0, 0);
    this.celebrationFx.clear();
    this.buildCubies(customState);
    this.setHintMove(null);
    this.requestRender();
  }

  public setCubeState(state: CubeState): void {
    this.resetCubeVisuals(state);
  }

  public resetCameraView(): void {
    const aspect = Math.max(this.container.clientWidth, 1) / Math.max(this.container.clientHeight, 1);
    this.cameraResetTarget = getIdealCameraPosition(aspect);
    this.requestRender();
  }

  public nudgeCameraOrbit(dAzimuth: number, dPolar: number): void {
    this.cameraResetTarget = null;
    this.cameraOrbitVel.x += dAzimuth;
    this.cameraOrbitVel.y += dPolar;
    this.requestRender();
  }

  private detachPivotWithoutSnap(cubies: CubieMeshRecord[]): void {
    for (const c of cubies) {
      this.cubeRoot.attach(c.group);
    }
    this.pivotGroup.rotation.set(0, 0, 0);
  }

  private getLayerCubies(axis: Axis, layer: LayerIndex): CubieMeshRecord[] {
    return this.cubies.filter((c) => Math.round(c.grid[axis]) === layer);
  }

  private pumpQueue(initialElapsed = 0): void {
    if (this.activeTurn || this.drag) return;
    const next = this.turnQueue.shift();
    if (!next) {
      this.callbacks.onQueueIdle();
      return;
    }

    const layerCubies = this.getLayerCubies(next.move.axis, next.move.layer);
    this.pivotGroup.position.set(0, 0, 0);
    this.pivotGroup.rotation.set(0, 0, 0);
    this.pivotGroup.updateMatrixWorld(true);

    for (const c of layerCubies) {
      this.pivotGroup.attach(c.group);
    }

    if (!next.silent) {
      this.audio.playSlide(next.isScramble ? 0.62 : 1.0, !!next.isScramble);
    }

    // Impart a gentle organic follow-through sway impulse to the outer wrapper
    if (!this.isSoftwareGl) {
      const impulse = (next.isScramble ? 0.22 : 0.16) * next.move.dir;
      this.swayVel[next.move.axis] += impulse;
    }

    this.activeTurn = {
      move: next.move,
      cubies: layerCubies,
      startAngle: 0,
      targetAngle: next.move.dir * (Math.PI / 2),
      elapsed: initialElapsed,
      duration: Math.max(0.08, next.durationMs / 1000),
      isScramble: !!next.isScramble,
      isAutoSolve: !!next.isAutoSolve,
      silent: !!next.silent,
      snapPlayed: false,
      onDone: next.onDone,
    };
  }

  private finalizeTurn(turn: ActiveTurn, committed: boolean, overflowDt = 0): void {
    const { axis, dir } = turn.move;
    const finalAngle = committed ? turn.targetAngle : 0;
    this.pivotGroup.rotation.set(
      axis === 'x' ? finalAngle : 0,
      axis === 'y' ? finalAngle : 0,
      axis === 'z' ? finalAngle : 0,
    );
    this.pivotGroup.updateMatrixWorld(true);

    const max = this.cubeSize - 1;
    const half = max / 2;

    for (const rec of turn.cubies) {
      this.cubeRoot.attach(rec.group);
      // Snap world-aligned positions and rotations to exact 90-degree increments to eliminate float drift
      const gx = THREE.MathUtils.clamp(
        Math.round(rec.group.position.x / this.cubieStep + half),
        0,
        max,
      );
      const gy = THREE.MathUtils.clamp(
        Math.round(rec.group.position.y / this.cubieStep + half),
        0,
        max,
      );
      const gz = THREE.MathUtils.clamp(
        Math.round(rec.group.position.z / this.cubieStep + half),
        0,
        max,
      );
      rec.grid.set(gx, gy, gz);
      rec.group.position.set(
        (gx - half) * this.cubieStep,
        (gy - half) * this.cubieStep,
        (gz - half) * this.cubieStep,
      );
      this.snapQuaternionToRightAngles(rec.group.quaternion);
    }

    this.pivotGroup.rotation.set(0, 0, 0);
    this.activeTurn = null;

    if (committed) {
      if (!turn.silent && !turn.snapPlayed) {
        this.audio.playMagneticSnap(turn.isScramble ? 0.68 : 1.0, turn.isScramble);
      }
      this.callbacks.onMoveCommitted(
        { axis, layer: turn.move.layer, dir },
        { isScramble: turn.isScramble, isAutoSolve: turn.isAutoSolve },
      );
      turn.onDone?.();
    }

    this.pumpQueue(overflowDt);
  }

  private snapQuaternionToRightAngles(q: THREE.Quaternion): void {
    // Zero-GC orthogonalization onto the nearest exact cardinal unit vectors
    _mat4.makeRotationFromQuaternion(q);
    const ex = _v1;
    const ey = _v2;
    const ez = _v3;
    _mat4.extractBasis(ex, ey, ez);

    const snapAxis = (v: THREE.Vector3) => {
      const ax = Math.abs(v.x);
      const ay = Math.abs(v.y);
      const az = Math.abs(v.z);
      if (ax >= ay && ax >= az) v.set(Math.sign(v.x) || 1, 0, 0);
      else if (ay >= ax && ay >= az) v.set(0, Math.sign(v.y) || 1, 0);
      else v.set(0, 0, Math.sign(v.z) || 1);
    };

    snapAxis(ex);
    snapAxis(ey);
    ez.crossVectors(ex, ey).normalize();
    _mat4.makeBasis(ex, ey, ez);
    q.setFromRotationMatrix(_mat4);
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private onContextRestored = (): void => {
    this.requestRender();
  };

  private updateNdcFromEvent(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.audio.unlock();
    if (this.activeTurn || this.turnQueue.length > 0 || this.drag) return;

    this.updateNdcFromEvent(e);
    this.raycaster.setFromCamera(_ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactableMeshes, false);

    if (hits.length === 0) {
      // Background drag -> allow OrbitControls
      return;
    }

    const hit = hits[0];
    const record = hit.object.userData.cubieRecord as CubieMeshRecord | undefined;
    if (!record || !hit.face) return;

    // Transform local hit face normal into world space and snap to nearest cardinal cube face
    _normalMat.getNormalMatrix(hit.object.matrixWorld);
    const worldNormal = hit.face.normal.clone().applyMatrix3(_normalMat).normalize();

    const ax = Math.abs(worldNormal.x);
    const ay = Math.abs(worldNormal.y);
    const az = Math.abs(worldNormal.z);
    const snappedNormal = new THREE.Vector3();
    if (ax >= ay && ax >= az) snappedNormal.set(Math.sign(worldNormal.x), 0, 0);
    else if (ay >= ax && ay >= az) snappedNormal.set(0, Math.sign(worldNormal.y), 0);
    else snappedNormal.set(0, 0, Math.sign(worldNormal.z));

    this.controls.enabled = false;
    this.drag = {
      pointerId: e.pointerId,
      cubie: record,
      faceNormal: snappedNormal,
      startScreenX: e.clientX,
      startScreenY: e.clientY,
      lockedMove: null,
      attachedCubies: [],
      dragScreenDir: new THREE.Vector2(),
      currentAngle: 0,
      passedTick: false,
      lastTime: performance.now(),
      lastAngle: 0,
      angularVelocity: 0,
    };
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;

    const dx = e.clientX - this.drag.startScreenX;
    const dy = e.clientY - this.drag.startScreenY;
    const dist = Math.hypot(dx, dy);

    if (!this.drag.lockedMove) {
      if (dist < 10) return;

      // Determine the two orthogonal world tangent axes on the clicked face
      const n = this.drag.faceNormal;
      const tangents: THREE.Vector3[] = [];
      if (n.x === 0) tangents.push(new THREE.Vector3(1, 0, 0));
      if (n.y === 0) tangents.push(new THREE.Vector3(0, 1, 0));
      if (n.z === 0) tangents.push(new THREE.Vector3(0, 0, 1));

      const rect = this.renderer.domElement.getBoundingClientRect();
      _p0.copy(this.drag.cubie.group.position).project(this.camera);
      const sx0 = ((_p0.x + 1) * 0.5) * rect.width;
      const sy0 = ((-_p0.y + 1) * 0.5) * rect.height;

      const dragUnit = new THREE.Vector2(dx, dy).normalize();
      let bestDot = -1;
      let bestWorldTangent = tangents[0];
      let bestScreenTangent = new THREE.Vector2(1, 0);

      for (const baseTangent of tangents) {
        for (const sign of [1, -1]) {
          const candidate = baseTangent.clone().multiplyScalar(sign);
          _p1.copy(this.drag.cubie.group.position).add(candidate).project(this.camera);
          const sx1 = ((_p1.x + 1) * 0.5) * rect.width;
          const sy1 = ((-_p1.y + 1) * 0.5) * rect.height;
          const screenVec = new THREE.Vector2(sx1 - sx0, sy1 - sy0);
          if (screenVec.lengthSq() < 1e-4) continue;
          screenVec.normalize();
          const dot = dragUnit.dot(screenVec);
          if (dot > bestDot) {
            bestDot = dot;
            bestWorldTangent = candidate;
            bestScreenTangent = screenVec;
          }
        }
      }

      const move = computeDragMove(
        {
          x: Math.round(this.drag.cubie.grid.x),
          y: Math.round(this.drag.cubie.grid.y),
          z: Math.round(this.drag.cubie.grid.z),
        },
        {
          x: Math.round(n.x),
          y: Math.round(n.y),
          z: Math.round(n.z),
        },
        {
          x: Math.round(bestWorldTangent.x),
          y: Math.round(bestWorldTangent.y),
          z: Math.round(bestWorldTangent.z),
        },
      );

      if (!move) return;

      this.drag.lockedMove = move;
      this.drag.dragScreenDir.copy(bestScreenTangent);
      const layerCubies = this.getLayerCubies(move.axis, move.layer);
      this.pivotGroup.position.set(0, 0, 0);
      this.pivotGroup.rotation.set(0, 0, 0);
      this.pivotGroup.updateMatrixWorld(true);
      for (const c of layerCubies) {
        this.pivotGroup.attach(c.group);
      }
      this.drag.attachedCubies = layerCubies;
      this.dragDisplayAngle = 0;
      this.audio.playSlide(0.85, false);
    }

    // Project total pointer displacement onto the locked screen-space swipe vector
    const projectedPx =
      dx * this.drag.dragScreenDir.x + dy * this.drag.dragScreenDir.y;
    const rawAngle = (projectedPx / 155) * (Math.PI / 2) * this.drag.lockedMove.dir;
    const maxAngle = Math.PI * 0.62;
    const clampedAngle = THREE.MathUtils.clamp(rawAngle, -maxAngle, maxAngle);

    const now = performance.now();
    const dtSec = Math.max(0.004, (now - this.drag.lastTime) / 1000);
    this.drag.angularVelocity = (clampedAngle - this.drag.lastAngle) / dtSec;
    this.drag.lastAngle = clampedAngle;
    this.drag.lastTime = now;
    this.drag.currentAngle = clampedAngle;

    if (!this.drag.passedTick && Math.abs(clampedAngle) > 0.52) {
      this.drag.passedTick = true;
      this.audio.playDragTick();
    }

    if (this.isSoftwareGl) {
      this.dragDisplayAngle = clampedAngle;
      const { axis } = this.drag.lockedMove;
      this.pivotGroup.rotation.set(
        axis === 'x' ? clampedAngle : 0,
        axis === 'y' ? clampedAngle : 0,
        axis === 'z' ? clampedAngle : 0,
      );
    }
    this.requestRender();
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;

    const drag = this.drag;
    this.drag = null;
    this.controls.enabled = true;

    if (!drag.lockedMove || drag.attachedCubies.length === 0) {
      return;
    }

    const angle = this.isSoftwareGl ? drag.currentAngle : this.dragDisplayAngle;
    const vel = drag.angularVelocity;
    const committedDir: RotationDir | 0 =
      Math.abs(drag.currentAngle) > 0.32 || Math.abs(vel) > 2.2
        ? ((Math.sign(drag.currentAngle || vel) || drag.lockedMove.dir) as RotationDir)
        : 0;

    if (committedDir !== 0) {
      const targetAngle = committedDir * (Math.PI / 2);
      const remainingRatio = Math.min(1, Math.abs(targetAngle - angle) / (Math.PI / 2));
      this.activeTurn = {
        move: {
          axis: drag.lockedMove.axis,
          layer: drag.lockedMove.layer,
          dir: committedDir,
        },
        cubies: drag.attachedCubies,
        startAngle: angle,
        targetAngle,
        elapsed: 0,
        duration: Math.max(0.11, 0.19 * remainingRatio),
        isScramble: false,
        isAutoSolve: false,
        silent: false,
        snapPlayed: false,
      };
    } else {
      // Glide smoothly back to 0° without committing a move
      this.activeTurn = {
        move: drag.lockedMove,
        cubies: drag.attachedCubies,
        startAngle: angle,
        targetAngle: 0,
        elapsed: 0,
        duration: 0.16,
        isScramble: false,
        isAutoSolve: false,
        silent: true,
        snapPlayed: true,
      };
    }

    this.requestRender();
  };

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const prevAspect = this.camera.aspect;
    const nextAspect = width / height;
    this.camera.aspect = nextAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);

    // Adjust camera distance proportionally when crossing between landscape and portrait viewports
    const prevIdeal = computeIdealCameraDistance(prevAspect);
    const nextIdeal = computeIdealCameraDistance(nextAspect);
    if (Math.abs(nextIdeal - prevIdeal) > 0.25) {
      const offset = _v1.copy(this.camera.position).sub(this.controls.target);
      const currentDist = offset.length();
      if (currentDist > 0.01) {
        offset.multiplyScalar(nextIdeal / prevIdeal);
        this.camera.position.copy(this.controls.target).add(offset);
        this.camera.lookAt(this.controls.target);
      }
    }

    this.requestRender();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private requestRender(): void {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame((now) => {
      if (this.disposed) return;
      this.renderDirty = false;
      const rawDt = this.lastTickTime ? (now - this.lastTickTime) / 1000 : 0.016;
      const dt = this.isSoftwareGl ? Math.min(0.2, rawDt) : Math.min(0.05, rawDt);
      this.lastTickTime = now;

      const needsMoreFrames = this.stepSimulation(dt);
      this.renderer.render(this.scene, this.camera);
      this.updateHintAnchor();

      const done = () => {
        this.renderBusy = false;
        if (!this.disposed && (this.renderDirty || needsMoreFrames)) {
          this.requestRender();
        } else {
          this.lastTickTime = 0;
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  private stepSimulation(dt: number): boolean {
    let keepAnimating = false;

    // 1. Update OrbitControls damping (on GPU)
    if (this.controls.enableDamping) {
      const moved = this.controls.update();
      if (moved) keepAnimating = true;
    }

    // 2. Smooth keyboard camera orbit impulse (zero-GC _spherical)
    if (this.cameraOrbitVel.lengthSq() > 1e-5) {
      const offset = _v1.copy(this.camera.position).sub(this.controls.target);
      _spherical.setFromVector3(offset);
      _spherical.theta += this.cameraOrbitVel.x * dt * 2.4;
      _spherical.phi = THREE.MathUtils.clamp(
        _spherical.phi + this.cameraOrbitVel.y * dt * 2.0,
        0.25,
        Math.PI - 0.25,
      );
      offset.setFromSpherical(_spherical);
      this.camera.position.copy(this.controls.target).add(offset);
      this.camera.lookAt(this.controls.target);
      const decay = Math.exp(-9 * dt);
      this.cameraOrbitVel.multiplyScalar(decay);
      keepAnimating = true;
    }

    // 3. Smooth scripted camera reset damping
    if (this.cameraResetTarget) {
      const lambda = 7.5;
      this.camera.position.x = THREE.MathUtils.damp(
        this.camera.position.x,
        this.cameraResetTarget.x,
        lambda,
        dt,
      );
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        this.cameraResetTarget.y,
        lambda,
        dt,
      );
      this.camera.position.z = THREE.MathUtils.damp(
        this.camera.position.z,
        this.cameraResetTarget.z,
        lambda,
        dt,
      );
      this.camera.lookAt(DEFAULT_CAMERA_TARGET);
      if (this.camera.position.distanceToSquared(this.cameraResetTarget) < 0.0004) {
        this.camera.position.copy(this.cameraResetTarget);
        this.camera.lookAt(DEFAULT_CAMERA_TARGET);
        this.cameraResetTarget = null;
      } else {
        keepAnimating = true;
      }
    }

    // 4. Ultra-responsive damped visual follow while user is manually dragging a layer
    if (this.drag && this.drag.lockedMove && !this.isSoftwareGl) {
      this.dragDisplayAngle = THREE.MathUtils.damp(
        this.dragDisplayAngle,
        this.drag.currentAngle,
        34,
        dt,
      );
      const { axis } = this.drag.lockedMove;
      this.pivotGroup.rotation.set(
        axis === 'x' ? this.dragDisplayAngle : 0,
        axis === 'y' ? this.dragDisplayAngle : 0,
        axis === 'z' ? this.dragDisplayAngle : 0,
      );
      if (Math.abs(this.dragDisplayAngle - this.drag.currentAngle) > 0.0008) {
        keepAnimating = true;
      }
    }

    // 5. Advance active layer turn with seamless sub-frame carryover between consecutive moves
    if (this.activeTurn) {
      let remainingDt = dt;
      let safetySteps = 0;

      while (this.activeTurn && safetySteps < 4) {
        safetySteps++;
        const turn = this.activeTurn;
        turn.elapsed += remainingDt;
        remainingDt = 0;

        if (turn.elapsed >= turn.duration) {
          const overflow = turn.elapsed - turn.duration;
          const committed = turn.targetAngle !== 0;
          this.finalizeTurn(turn, committed, 0);
          // Carry leftover sub-frame time directly into the next queued turn so there is ZERO pause!
          remainingDt = overflow;
          continue;
        }

        const progress = THREE.MathUtils.clamp(turn.elapsed / turn.duration, 0, 1);
        let eased: number;
        if (turn.targetAngle === 0 || turn.startAngle !== 0) {
          // Returning from drag or finishing a manual drag flick
          eased = easeVelvetOut(progress);
        } else if (turn.isScramble || turn.isAutoSolve) {
          // Flowing continuous S-curve for scramble & auto-solve choreography
          eased = easeFluidInOut(progress);
        } else {
          // Crisp yet velvety single-turn feel for keyboard / hint turns
          eased = easePrecisionTurn(progress);
        }

        const angle = THREE.MathUtils.lerp(turn.startAngle, turn.targetAngle, eased);
        const { axis } = turn.move;
        this.pivotGroup.rotation.set(
          axis === 'x' ? angle : 0,
          axis === 'y' ? angle : 0,
          axis === 'z' ? angle : 0,
        );

        // Fire crisp magnetic snap right as layer glides into slot (~88% progress)
        if (!turn.snapPlayed && !turn.silent && turn.targetAngle !== 0 && progress >= 0.88) {
          turn.snapPlayed = true;
          this.audio.playMagneticSnap(turn.isScramble ? 0.68 : 1.0, turn.isScramble);
        }
        break;
      }

      if (this.activeTurn || this.turnQueue.length > 0) {
        keepAnimating = true;
      }
    }

    // 6. Victory triumph spin / buoyant hop OR critically-damped organic recoil sway
    if (this.victoryAnim && !this.drag && !this.activeTurn) {
      this.victoryAnim.elapsed += dt;
      const t = THREE.MathUtils.clamp(this.victoryAnim.elapsed / this.victoryAnim.duration, 0, 1);
      if (t >= 1) {
        this.victoryAnim = null;
        this.cubeSwayWrapper.position.set(0, 0, 0);
        this.cubeSwayWrapper.rotation.set(0, 0, 0);
      } else {
        if (this.victoryAnim.kind === 'grand') {
          // Grand 6-face victory: silky 360-degree celebratory spin + graceful floating arc
          const spinEase = easeFluidInOut(t);
          const lift = Math.sin(t * Math.PI) * 0.42;
          const tilt = Math.sin(t * Math.PI * 2) * 0.12 * (1 - t);
          this.cubeSwayWrapper.position.set(0, lift, 0);
          this.cubeSwayWrapper.rotation.set(tilt, spinEase * Math.PI * 2, tilt * 0.5);
        } else {
          // Single-face solved: crisp celebratory buoyant hop
          const hop = Math.sin(t * Math.PI) * 0.16;
          this.cubeSwayWrapper.position.set(0, hop, 0);
        }
        keepAnimating = true;
      }
    } else {
      if (this.victoryAnim) {
        // Cancel celebration spin immediately if player grabs/turns the cube
        this.victoryAnim = null;
        this.cubeSwayWrapper.position.set(0, 0, 0);
      }
      if (!this.isSoftwareGl && this.graphicsQuality !== 'low') {
        const swayEnergy = this.swayAngle.lengthSq() + this.swayVel.lengthSq();
        if (swayEnergy > 1e-7) {
          const stiffness = 125;
          const damping = 22;
          const stepDt = Math.min(dt, 0.033);
          for (const ax of ['x', 'y', 'z'] as const) {
            const acc = -stiffness * this.swayAngle[ax] - damping * this.swayVel[ax];
            this.swayVel[ax] += acc * stepDt;
            this.swayAngle[ax] = THREE.MathUtils.clamp(
              this.swayAngle[ax] + this.swayVel[ax] * stepDt,
              -0.045,
              0.045,
            );
          }
          this.cubeSwayWrapper.rotation.set(
            this.swayAngle.x,
            this.swayAngle.y,
            this.swayAngle.z,
          );
          keepAnimating = true;
        } else if (
          this.cubeSwayWrapper.rotation.x !== 0 ||
          this.cubeSwayWrapper.rotation.y !== 0 ||
          this.cubeSwayWrapper.rotation.z !== 0
        ) {
          this.swayAngle.set(0, 0, 0);
          this.swayVel.set(0, 0, 0);
          this.cubeSwayWrapper.rotation.set(0, 0, 0);
        }
      }
    }

    // 7. Advance 3D celebration confetti, sparks, fireworks, and shockwave rings
    if (this.celebrationFx.update(dt)) {
      keepAnimating = true;
    }

    // 8. Gentle pulse animation on 3D hint arrow (disabled on low quality / software WebGL)
    if (this.hintGroup && !this.isSoftwareGl && this.graphicsQuality !== 'low') {
      const t = performance.now() * 0.003;
      const scale = 1 + Math.sin(t * 1.4) * 0.028;
      this.hintGroup.scale.setScalar(scale);
      keepAnimating = true;
    }

    return keepAnimating;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.controls.dispose();
    this.sharedBodyGeo.dispose();
    this.sharedTileGeo.dispose();
    this.bodyMaterial.dispose();
    Object.values(this.stickerMaterials).forEach((m) => m.dispose());
    this.whiteCenterMaterial.dispose();
    this.textures.dispose();
    this.envMap.dispose();
    if (this.hintGroup) {
      this.disposeGroup(this.hintGroup);
    }
    this.celebrationFx.dispose();

    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
