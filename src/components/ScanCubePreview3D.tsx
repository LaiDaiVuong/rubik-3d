import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  FACE_META,
  FACE_ORDER,
  faceletToCoord,
  ScannedFacesMap,
} from '../cube/cubeScan';
import { CubeSize, FACE_COLORS, FaceColor, FaceKey } from '../cube/types';
import { createBeveledTileGeometry, createCubieBodyGeometry } from '../three/cubeGeometry';

export interface ScanCubePreview3DProps {
  cubeSize: CubeSize;
  faces: ScannedFacesMap;
  activeFace: FaceKey;
  uncertainMap: Partial<Record<FaceKey, number[]>>;
  isLight: boolean;
  resetToken: number;
  onPaintCell: (faceKey: FaceKey, index: number) => void;
}

const TOTAL_CUBE_SIZE = 3.0;
const EMPTY_COLOR_DARK = 0x263447;
const EMPTY_COLOR_LIGHT = 0xb8c4d4;
const UNCERTAIN_RIM_COLOR = 0xfbbf24;
const ACTIVE_FRAME_COLOR = 0xfbbf24;
const CAMERA_DISTANCE = 9.4;
const TILT_BOTTOM_UP_RAD = 0.56; // ~32 deg tilt so bottom face center peeks clearly without distorting front face

// Reusable math helpers (zero per-frame allocations)
const _qYaw = new THREE.Quaternion();
const _qPitch = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisX = new THREE.Vector3(1, 0, 0);
const _ndc = new THREE.Vector2();

const FACE_BASIS: Record<
  FaceKey,
  {
    right: [number, number, number];
    up: [number, number, number];
    normal: [number, number, number];
  }
> = {
  py: { right: [1, 0, 0], up: [0, 0, -1], normal: [0, 1, 0] },
  ny: { right: [1, 0, 0], up: [0, 0, 1], normal: [0, -1, 0] },
  pz: { right: [1, 0, 0], up: [0, 1, 0], normal: [0, 0, 1] },
  px: { right: [0, 0, -1], up: [0, 1, 0], normal: [1, 0, 0] },
  nz: { right: [-1, 0, 0], up: [0, 1, 0], normal: [0, 0, -1] },
  nx: { right: [0, 0, 1], up: [0, 1, 0], normal: [-1, 0, 0] },
};

function getGuideQuaternion(faceKey: FaceKey, out = new THREE.Quaternion()): THREE.Quaternion {
  const b = FACE_BASIS[faceKey];
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(...b.right),
    new THREE.Vector3(...b.up),
    new THREE.Vector3(...b.normal),
  );
  const base = new THREE.Quaternion().setFromRotationMatrix(m).invert();
  const tilt = new THREE.Quaternion().setFromAxisAngle(_axisX, -TILT_BOTTOM_UP_RAD);
  return out.copy(tilt).multiply(base);
}

function getFaceLocalQuaternion(faceKey: FaceKey): THREE.Quaternion {
  const b = FACE_BASIS[faceKey];
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(...b.right),
    new THREE.Vector3(...b.up),
    new THREE.Vector3(...b.normal),
  );
  return new THREE.Quaternion().setFromRotationMatrix(m);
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

interface StickerSlotRecord {
  faceKey: FaceKey;
  index: number;
  mesh: THREE.Mesh;
  uncertainRing: THREE.LineSegments;
}

export function ScanCubePreview3D({
  cubeSize,
  faces,
  activeFace,
  uncertainMap,
  isLight,
  resetToken,
  onPaintCell,
}: ScanCubePreview3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onPaintCellRef = useRef(onPaintCell);
  onPaintCellRef.current = onPaintCell;
  const facesRef = useRef(faces);
  facesRef.current = faces;
  const activeFaceRef = useRef(activeFace);
  activeFaceRef.current = activeFace;
  const uncertainRef = useRef(uncertainMap);
  uncertainRef.current = uncertainMap;
  const isLightRef = useRef(isLight);
  isLightRef.current = isLight;

  const sceneApiRef = useRef<{
    rebuildCube: (size: CubeSize) => void;
    syncColors: () => void;
    orientToFace: (faceKey: FaceKey, instant?: boolean) => void;
    syncTheme: (light: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'scan-preview-3d');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isLightRef.current ? 0xe6edf5 : 0x09111d);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envMap = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envMap;
    scene.environmentIntensity = 0.48;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    camera.position.set(0, 0, CAMERA_DISTANCE);
    camera.lookAt(0, 0, 0);

    // Balanced glare-free lighting rig illuminating both the front active face & tilted bottom face
    const hemi = new THREE.HemisphereLight(0xdce8fa, 0x263347, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.35);
    keyLight.position.set(4.5, 5.5, 8.5);
    scene.add(keyLight);

    const bottomFill = new THREE.DirectionalLight(0xcce0ff, 0.92);
    bottomFill.position.set(-3.5, -5.5, 6.5);
    scene.add(bottomFill);

    const rimLight = new THREE.DirectionalLight(0xa5c8ff, 0.45);
    rimLight.position.set(-5, 3, -6);
    scene.add(rimLight);

    // Shared geometries & materials
    const sharedBodyGeo = createCubieBodyGeometry();
    const sharedTileGeo = createBeveledTileGeometry();
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x151a22,
      roughness: 0.46,
      metalness: 0.06,
      clearcoat: 0.18,
      clearcoatRoughness: 0.45,
    });

    const colorMats: Record<FaceColor, THREE.MeshPhysicalMaterial> = {} as Record<
      FaceColor,
      THREE.MeshPhysicalMaterial
    >;
    (Object.keys(FACE_COLORS) as FaceColor[]).forEach((c) => {
      colorMats[c] = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(FACE_COLORS[c]),
        roughness: 0.30,
        metalness: 0.02,
        clearcoat: 0.32,
        clearcoatRoughness: 0.28,
      });
    });

    const emptyMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(isLightRef.current ? EMPTY_COLOR_LIGHT : EMPTY_COLOR_DARK),
      roughness: 0.68,
      metalness: 0.02,
      clearcoat: 0.08,
    });

    const uncertainEdgesGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.84, 0.84));
    const uncertainLineMat = new THREE.LineBasicMaterial({
      color: UNCERTAIN_RIM_COLOR,
      transparent: true,
      opacity: 0.98,
    });

    // Active face framing border (sleek thin rounded-fit bracket hugging the active face perimeter)
    const activeFrameMat = new THREE.MeshBasicMaterial({
      color: ACTIVE_FRAME_COLOR,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const activeFrameGroup = new THREE.Group();
    const frameHalf = TOTAL_CUBE_SIZE / 2 + 0.02;
    const barThick = 0.034;
    const barLen = frameHalf * 2 + barThick;
    const barHGeo = new THREE.BoxGeometry(barLen, barThick, 0.022);
    const barVGeo = new THREE.BoxGeometry(barThick, barLen, 0.022);
    const topBar = new THREE.Mesh(barHGeo, activeFrameMat);
    topBar.position.set(0, frameHalf, 0);
    const botBar = new THREE.Mesh(barHGeo, activeFrameMat);
    botBar.position.set(0, -frameHalf, 0);
    const leftBar = new THREE.Mesh(barVGeo, activeFrameMat);
    leftBar.position.set(-frameHalf, 0, 0);
    const rightBar = new THREE.Mesh(barVGeo, activeFrameMat);
    rightBar.position.set(frameHalf, 0, 0);
    activeFrameGroup.add(topBar, botBar, leftBar, rightBar);
    activeFrameGroup.renderOrder = 5;

    // Crisp square highlight bracket framing the required bottom center sticker (3×3)
    const bottomCenterFrameGroup = new THREE.Group();
    const bHalf = 0.445;
    const bThick = 0.044;
    const bLen = bHalf * 2 + bThick;
    const bHGeo = new THREE.BoxGeometry(bLen, bThick, 0.022);
    const bVGeo = new THREE.BoxGeometry(bThick, bLen, 0.022);
    const bottomCenterFrameMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const btBar = new THREE.Mesh(bHGeo, bottomCenterFrameMat);
    btBar.position.set(0, bHalf, 0);
    const bbBar = new THREE.Mesh(bHGeo, bottomCenterFrameMat);
    bbBar.position.set(0, -bHalf, 0);
    const blBar = new THREE.Mesh(bVGeo, bottomCenterFrameMat);
    blBar.position.set(-bHalf, 0, 0);
    const brBar = new THREE.Mesh(bVGeo, bottomCenterFrameMat);
    brBar.position.set(bHalf, 0, 0);
    bottomCenterFrameGroup.add(btBar, bbBar, blBar, brBar);
    bottomCenterFrameGroup.renderOrder = 6;

    // Subtle colored bottom-edge bar shown only on 2×2 and 4×4 (where there is no single center sticker)
    const bottomStripGeo = new THREE.BoxGeometry(TOTAL_CUBE_SIZE * 0.46, 0.055, 0.055);
    const bottomStripMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(FACE_COLORS[FACE_META[activeFaceRef.current].bottomColor]),
      emissive: new THREE.Color(FACE_COLORS[FACE_META[activeFaceRef.current].bottomColor]),
      emissiveIntensity: 0.35,
      roughness: 0.25,
    });
    const bottomStrip = new THREE.Mesh(bottomStripGeo, bottomStripMat);
    bottomStrip.position.set(0, -frameHalf - 0.04, 0.02);
    bottomStrip.renderOrder = 6;
    activeFrameGroup.add(bottomStrip);

    const cubeRoot = new THREE.Group();
    const stickerGroup = new THREE.Group();
    cubeRoot.add(stickerGroup);
    cubeRoot.add(activeFrameGroup);
    cubeRoot.add(bottomCenterFrameGroup);
    scene.add(cubeRoot);

    let slots: StickerSlotRecord[] = [];
    let stickerMeshes: THREE.Mesh[] = [];
    let currentSize: CubeSize = cubeSize;

    const placeGuideIndicators = (faceKey: FaceKey) => {
      const faceQ = getFaceLocalQuaternion(faceKey);
      const halfOffset = TOTAL_CUBE_SIZE / 2 + 0.025;
      activeFrameGroup.quaternion.copy(faceQ);
      activeFrameGroup.position.set(0, 0, halfOffset).applyQuaternion(faceQ);

      const meta = FACE_META[faceKey];
      const botColor = new THREE.Color(FACE_COLORS[meta.bottomColor]);
      bottomStripMat.color.copy(botColor);
      bottomStripMat.emissive.copy(botColor);
      bottomStrip.visible = currentSize !== 3;

      // Crisp square border hugging the bottom center sticker on 3×3
      const botQ = getFaceLocalQuaternion(meta.bottomFaceKey);
      bottomCenterFrameGroup.visible = currentSize === 3;
      bottomCenterFrameGroup.quaternion.copy(botQ);
      bottomCenterFrameGroup.position.set(0, 0, TOTAL_CUBE_SIZE / 2 + 0.055).applyQuaternion(botQ);
    };

    const syncColors = () => {
      const curFaces = facesRef.current;
      const curUncertain = uncertainRef.current;
      for (const s of slots) {
        const col = curFaces[s.faceKey]?.[s.index] ?? null;
        s.mesh.material = col ? colorMats[col] : emptyMat;
        const isUncertain = Boolean(curUncertain[s.faceKey]?.includes(s.index));
        s.uncertainRing.visible = isUncertain;
      }
      requestRender();
    };

    const rebuildCube = (size: CubeSize) => {
      if (slots.length > 0 && currentSize === size) return;
      currentSize = size;
      while (stickerGroup.children.length > 0) {
        stickerGroup.remove(stickerGroup.children[0]);
      }
      slots = [];
      stickerMeshes = [];

      const scale = TOTAL_CUBE_SIZE / size;
      const half = (size - 1) / 2;
      const max = size - 1;

      // Fast lookup from (faceKey, x, y, z) -> row-major index matching faceletToCoord
      const coordIndexLookup = new Map<string, number>();
      for (const fk of FACE_ORDER) {
        for (let r = 0; r < size; r++) {
          for (let c = 0; c < size; c++) {
            const coord = faceletToCoord(fk, r, c, size);
            coordIndexLookup.set(`${fk}:${coord.x},${coord.y},${coord.z}`, r * size + c);
          }
        }
      }

      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          for (let z = 0; z < size; z++) {
            const isExterior =
              x === 0 || x === max || y === 0 || y === max || z === 0 || z === max;
            if (!isExterior) continue;

            const cubie = new THREE.Group();
            cubie.position.set((x - half) * scale, (y - half) * scale, (z - half) * scale);
            cubie.scale.setScalar(scale);

            const body = new THREE.Mesh(sharedBodyGeo, bodyMat);
            cubie.add(body);

            const addSticker = (fk: FaceKey, rx: number, ry: number, px: number, py: number, pz: number) => {
              const index = coordIndexLookup.get(`${fk}:${x},${y},${z}`);
              if (index === undefined) return;
              const mesh = new THREE.Mesh(sharedTileGeo, emptyMat);
              mesh.position.set(px, py, pz);
              mesh.rotation.set(rx, ry, 0);
              mesh.userData = { faceKey: fk, index };
              cubie.add(mesh);

              const ring = new THREE.LineSegments(uncertainEdgesGeo, uncertainLineMat);
              ring.position.set(0, 0, 0.056);
              ring.visible = false;
              mesh.add(ring);

              slots.push({ faceKey: fk, index, mesh, uncertainRing: ring });
              stickerMeshes.push(mesh);
            };

            const faceOffset = 0.482;
            if (x === max) addSticker('px', 0, Math.PI / 2, faceOffset, 0, 0);
            if (x === 0) addSticker('nx', 0, -Math.PI / 2, -faceOffset, 0, 0);
            if (y === max) addSticker('py', -Math.PI / 2, 0, 0, faceOffset, 0);
            if (y === 0) addSticker('ny', Math.PI / 2, 0, 0, -faceOffset, 0);
            if (z === max) addSticker('pz', 0, 0, 0, 0, faceOffset);
            if (z === 0) addSticker('nz', 0, Math.PI, 0, 0, -faceOffset);

            stickerGroup.add(cubie);
          }
        }
      }

      placeGuideIndicators(activeFaceRef.current);
      syncColors();
    };

    // Camera-relative gimbal-lock-free rotation state
    const targetQuat = getGuideQuaternion(activeFaceRef.current);
    cubeRoot.quaternion.copy(targetQuat);
    let animToTarget = false;
    let velYaw = 0;
    let velPitch = 0;
    let isDragging = false;
    let pointerDownId: number | null = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let movedDist = 0;
    let lastTickMs = performance.now();

    // On-demand coalesced rendering with software-WebGL pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min((now - lastTickMs) / 1000, 0.05);
        lastTickMs = now;

        let needsMore = false;

        if (animToTarget && !isDragging) {
          if (isSoftwareGl) {
            cubeRoot.quaternion.copy(targetQuat);
            animToTarget = false;
          } else {
            const alpha = 1 - Math.exp(-10 * dt);
            cubeRoot.quaternion.slerp(targetQuat, alpha);
            if (cubeRoot.quaternion.angleTo(targetQuat) < 0.004) {
              cubeRoot.quaternion.copy(targetQuat);
              animToTarget = false;
            } else {
              needsMore = true;
            }
          }
        } else if (!isDragging && !isSoftwareGl) {
          if (Math.abs(velYaw) > 0.0005 || Math.abs(velPitch) > 0.0005) {
            _qYaw.setFromAxisAngle(_axisY, velYaw);
            _qPitch.setFromAxisAngle(_axisX, velPitch);
            cubeRoot.quaternion.premultiply(_qYaw).premultiply(_qPitch).normalize();
            const damping = Math.exp(-8 * dt);
            velYaw *= damping;
            velPitch *= damping;
            needsMore = true;
          } else {
            velYaw = 0;
            velPitch = 0;
          }
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMore) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const orientToFace = (faceKey: FaceKey, instant = false) => {
      placeGuideIndicators(faceKey);
      getGuideQuaternion(faceKey, targetQuat);
      velYaw = 0;
      velPitch = 0;
      if (instant || isSoftwareGl) {
        cubeRoot.quaternion.copy(targetQuat);
        animToTarget = false;
      } else {
        animToTarget = true;
      }
      requestRender();
    };

    const syncTheme = (light: boolean) => {
      scene.background = new THREE.Color(light ? 0xe6edf5 : 0x09111d);
      emptyMat.color.setHex(light ? EMPTY_COLOR_LIGHT : EMPTY_COLOR_DARK);
      requestRender();
    };

    rebuildCube(cubeSize);
    orientToFace(activeFaceRef.current, true);

    // Pointer interaction: drag to freely orbit 3D cube, tap (<6px) to paint sticker color
    const raycaster = new THREE.Raycaster();
    const canvas = renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      pointerDownId = e.pointerId;
      isDragging = true;
      animToTarget = false;
      velYaw = 0;
      velPitch = 0;
      startX = e.clientX;
      startY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      movedDist = 0;
      canvas.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging || e.pointerId !== pointerDownId) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      movedDist += Math.hypot(dx, dy);

      const speed = 0.011;
      const dyaw = dx * speed;
      const dpitch = dy * speed;
      _qYaw.setFromAxisAngle(_axisY, dyaw);
      _qPitch.setFromAxisAngle(_axisX, dpitch);
      cubeRoot.quaternion.premultiply(_qYaw).premultiply(_qPitch).normalize();
      velYaw = dyaw * 0.65;
      velPitch = dpitch * 0.65;
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerDownId) return;
      isDragging = false;
      pointerDownId = null;
      canvas.releasePointerCapture?.(e.pointerId);

      // Click / tap paints the sticker directly under the pointer
      if (movedDist < 6) {
        const rect = canvas.getBoundingClientRect();
        _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(_ndc, camera);
        const hits = raycaster.intersectObjects(stickerMeshes, false);
        if (hits.length > 0) {
          const hit = hits[0].object;
          const fk = hit.userData?.faceKey as FaceKey | undefined;
          const idx = hit.userData?.index as number | undefined;
          if (fk && typeof idx === 'number') {
            onPaintCellRef.current(fk, idx);
          }
        }
      }
      requestRender();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.round(entry.contentRect.width), 1);
        const h = Math.max(Math.round(entry.contentRect.height), 1);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    sceneApiRef.current = { rebuildCube, syncColors, orientToFace, syncTheme };

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);

      sharedBodyGeo.dispose();
      sharedTileGeo.dispose();
      uncertainEdgesGeo.dispose();
      barHGeo.dispose();
      barVGeo.dispose();
      bHGeo.dispose();
      bVGeo.dispose();
      bottomStripGeo.dispose();

      bodyMat.dispose();
      emptyMat.dispose();
      uncertainLineMat.dispose();
      activeFrameMat.dispose();
      bottomCenterFrameMat.dispose();
      bottomStripMat.dispose();
      Object.values(colorMats).forEach((m) => m.dispose());
      envMap.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
      sceneApiRef.current = null;
    };
    // Mount WebGL once; updates sync through sceneApiRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneApiRef.current?.rebuildCube(cubeSize);
  }, [cubeSize]);

  useEffect(() => {
    sceneApiRef.current?.syncColors();
  }, [faces, uncertainMap]);

  useEffect(() => {
    sceneApiRef.current?.orientToFace(activeFace, false);
  }, [activeFace, resetToken]);

  useEffect(() => {
    sceneApiRef.current?.syncTheme(isLight);
  }, [isLight]);

  return (
    <div
      ref={mountRef}
      className={`relative aspect-square w-full overflow-hidden rounded-xl border cursor-grab active:cursor-grabbing ${
        isLight ? 'border-slate-900/12' : 'border-white/10'
      }`}
      aria-label={`Khối Rubik 3D xem trước ${cubeSize}×${cubeSize}, kéo để xoay hoặc chạm vào ô để đổi màu`}
    />
  );
}
