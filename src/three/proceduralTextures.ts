import * as THREE from 'three';
import { BACKGROUND_THEMES, BackgroundThemeId } from '../cube/types';

export interface ProceduralTextureSet {
  absBumpMap: THREE.CanvasTexture;
  tileRoughnessMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonBumpMap: THREE.CanvasTexture;
  centerEmblemMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  floorGradientMaps: Record<BackgroundThemeId, THREE.CanvasTexture>;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/**
 * Generates zero-dependency procedural PBR micro-textures for ABS plastic grain,
 * UV-coated polycarbonate sheen, woven carbon fiber, center logo, and studio contact shadows.
 */
export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Fine ABS polymer mold micro-grain (bump/roughness)
  const [absCanvas, absCtx] = makeCanvas(256);
  const absImg = absCtx.createImageData(256, 256);
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < absImg.data.length; i += 4) {
    const v = Math.floor(112 + nextRand() * 34);
    absImg.data[i] = v;
    absImg.data[i + 1] = v;
    absImg.data[i + 2] = v;
    absImg.data[i + 3] = 255;
  }
  absCtx.putImageData(absImg, 0, 0);
  const absBumpMap = new THREE.CanvasTexture(absCanvas);
  absBumpMap.wrapS = THREE.RepeatWrapping;
  absBumpMap.wrapT = THREE.RepeatWrapping;
  absBumpMap.repeat.set(3, 3);
  absBumpMap.anisotropy = maxAnisotropy;

  // 2. UV-coated polycarbonate micro-polish roughness map (very smooth center, faint edge micro-variation)
  const [tileCanvas, tileCtx] = makeCanvas(256);
  tileCtx.fillStyle = '#242424';
  tileCtx.fillRect(0, 0, 256, 256);
  const tileGrad = tileCtx.createRadialGradient(128, 128, 18, 128, 128, 155);
  tileGrad.addColorStop(0, '#1c1c1c');
  tileGrad.addColorStop(0.75, '#262626');
  tileGrad.addColorStop(1, '#3a3a3a');
  tileCtx.fillStyle = tileGrad;
  tileCtx.fillRect(0, 0, 256, 256);
  // Very subtle micro-swirl sheen
  tileCtx.strokeStyle = 'rgba(255,255,255,0.025)';
  tileCtx.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    tileCtx.beginPath();
    tileCtx.arc(128, 128, 18 + i * 3.2, nextRand() * Math.PI, nextRand() * Math.PI + 1.5);
    tileCtx.stroke();
  }
  const tileRoughnessMap = new THREE.CanvasTexture(tileCanvas);
  tileRoughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  tileRoughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  tileRoughnessMap.anisotropy = maxAnisotropy;

  // 3. Woven Carbon Fiber texture (albedo & bump)
  const [cCanvas, cCtx] = makeCanvas(128);
  const [cBumpCanvas, cBumpCtx] = makeCanvas(128);
  cCtx.fillStyle = '#14171c';
  cCtx.fillRect(0, 0, 128, 128);
  cBumpCtx.fillStyle = '#606060';
  cBumpCtx.fillRect(0, 0, 128, 128);

  const cell = 16;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const diag = ((x / cell + y / cell) % 2) === 0;
      const g = diag
        ? cCtx.createLinearGradient(x, y, x + cell, y)
        : cCtx.createLinearGradient(x, y, x, y + cell);
      g.addColorStop(0, '#12151a');
      g.addColorStop(0.5, '#2b313b');
      g.addColorStop(1, '#12151a');
      cCtx.fillStyle = g;
      cCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

      const bg = diag
        ? cBumpCtx.createLinearGradient(x, y, x + cell, y)
        : cBumpCtx.createLinearGradient(x, y, x, y + cell);
      bg.addColorStop(0, '#404040');
      bg.addColorStop(0.5, '#d8d8d8');
      bg.addColorStop(1, '#404040');
      cBumpCtx.fillStyle = bg;
      cBumpCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }
  const carbonMap = new THREE.CanvasTexture(cCanvas);
  carbonMap.colorSpace = THREE.SRGBColorSpace;
  carbonMap.wrapS = THREE.RepeatWrapping;
  carbonMap.wrapT = THREE.RepeatWrapping;
  carbonMap.repeat.set(3, 3);
  carbonMap.anisotropy = maxAnisotropy;

  const carbonBumpMap = new THREE.CanvasTexture(cBumpCanvas);
  carbonBumpMap.wrapS = THREE.RepeatWrapping;
  carbonBumpMap.wrapT = THREE.RepeatWrapping;
  carbonBumpMap.repeat.set(3, 3);
  carbonBumpMap.anisotropy = maxAnisotropy;

  // 4. Minimalist geometric center emblem for White center cap (flagship speedcube detail)
  const [embCanvas, embCtx] = makeCanvas(512);
  embCtx.fillStyle = '#f2f4f7';
  embCtx.fillRect(0, 0, 512, 512);

  embCtx.save();
  embCtx.translate(256, 256);
  embCtx.strokeStyle = 'rgba(20, 24, 32, 0.22)';
  embCtx.lineWidth = 10;
  embCtx.lineJoin = 'round';

  // Outer precision hexagon
  const r = 92;
  embCtx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) embCtx.moveTo(px, py);
    else embCtx.lineTo(px, py);
  }
  embCtx.closePath();
  embCtx.stroke();

  // Isometric inner Y spokes (minimalist cube crest)
  embCtx.lineWidth = 8;
  for (let i = 0; i < 3; i++) {
    const a = (Math.PI * 2 / 3) * i - Math.PI / 2;
    embCtx.beginPath();
    embCtx.moveTo(0, 0);
    embCtx.lineTo(Math.cos(a) * (r - 12), Math.sin(a) * (r - 12));
    embCtx.stroke();
  }

  // Tiny center precision dot
  embCtx.fillStyle = 'rgba(20, 24, 32, 0.30)';
  embCtx.beginPath();
  embCtx.arc(0, 0, 10, 0, Math.PI * 2);
  embCtx.fill();
  embCtx.restore();

  const centerEmblemMap = new THREE.CanvasTexture(embCanvas);
  centerEmblemMap.colorSpace = THREE.SRGBColorSpace;
  centerEmblemMap.anisotropy = maxAnisotropy;

  // 5. Soft Gaussian radial contact shadow disc
  const [shCanvas, shCtx] = makeCanvas(512);
  const shGrad = shCtx.createRadialGradient(256, 256, 22, 256, 256, 246);
  shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  shGrad.addColorStop(0.38, 'rgba(0, 0, 0, 0.42)');
  shGrad.addColorStop(0.72, 'rgba(0, 0, 0, 0.12)');
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 512, 512);
  const contactShadowMap = new THREE.CanvasTexture(shCanvas);

  // 6. Seamless studio floor radial spotlight (alpha-feathered so zero horizon seam ever appears)
  const floorGradientMaps = {} as Record<BackgroundThemeId, THREE.CanvasTexture>;
  for (const theme of Object.values(BACKGROUND_THEMES)) {
    const [flCanvas, flCtx] = makeCanvas(512);
    flCtx.clearRect(0, 0, 512, 512);
    const flGrad = flCtx.createRadialGradient(256, 256, 6, 256, 256, 246);
    flGrad.addColorStop(0, theme.floorInnerRgba);
    flGrad.addColorStop(0.36, theme.floorMidRgba);
    flGrad.addColorStop(0.75, theme.floorOuterRgba);
    flGrad.addColorStop(1, theme.floorOuterRgba);
    flCtx.fillStyle = flGrad;
    flCtx.fillRect(0, 0, 512, 512);
    const tex = new THREE.CanvasTexture(flCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    floorGradientMaps[theme.id] = tex;
  }

  return {
    absBumpMap,
    tileRoughnessMap,
    carbonMap,
    carbonBumpMap,
    centerEmblemMap,
    contactShadowMap,
    floorGradientMaps,
    dispose: () => {
      absBumpMap.dispose();
      tileRoughnessMap.dispose();
      carbonMap.dispose();
      carbonBumpMap.dispose();
      centerEmblemMap.dispose();
      contactShadowMap.dispose();
      Object.values(floorGradientMaps).forEach((t) => t.dispose());
    },
  };
}
