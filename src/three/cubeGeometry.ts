import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CubeMove, CubeSize } from '../cube/types';

/**
 * Creates a rounded-square beveled speedcube tile geometry centered at (0, 0, 0),
 * with front face pointing toward +Z.
 */
export function createBeveledTileGeometry(): THREE.ExtrudeGeometry {
  const size = 0.77;
  const half = size / 2;
  const radius = 0.115;

  const shape = new THREE.Shape();
  shape.moveTo(-half + radius, -half);
  shape.lineTo(half - radius, -half);
  shape.quadraticCurveTo(half, -half, half, -half + radius);
  shape.lineTo(half, half - radius);
  shape.quadraticCurveTo(half, half, half - radius, half);
  shape.lineTo(-half + radius, half);
  shape.quadraticCurveTo(-half, half, -half, half - radius);
  shape.lineTo(-half, -half + radius);
  shape.quadraticCurveTo(-half, -half, -half + radius, -half);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.026,
    bevelOffset: 0,
    bevelSegments: 4,
    curveSegments: 10,
  });

  // Normalize planar UVs to [0, 1] across the front face so procedural textures map cleanly
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const spanX = bb.max.x - bb.min.x || 1;
  const spanY = bb.max.y - bb.min.y || 1;
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - bb.min.x) / spanX;
    const v = (pos.getY(i) - bb.min.y) / spanY;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates the sculpted chamfered ABS plastic core block for each cubie.
 */
export function createCubieBodyGeometry(): THREE.BufferGeometry {
  return new RoundedBoxGeometry(0.96, 0.96, 0.96, 5, 0.095);
}

/**
 * Builds the precision internal metallic speedcube core visible when layers turn mid-rotation:
 * central titanium sphere, 6 stainless-steel axles, and 6 machined brass hexagonal tension collars.
 */
export function createInternalCoreGroup(): THREE.Group {
  const coreGroup = new THREE.Group();
  coreGroup.name = 'internal-speedcube-core';

  const titaniumMat = new THREE.MeshPhysicalMaterial({
    color: 0x3b424d,
    metalness: 0.88,
    roughness: 0.24,
    clearcoat: 0.3,
  });

  const steelMat = new THREE.MeshPhysicalMaterial({
    color: 0xbac4d1,
    metalness: 0.94,
    roughness: 0.16,
  });

  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd4a442,
    metalness: 0.92,
    roughness: 0.22,
  });

  // Central machined core hub
  const hubGeo = new THREE.SphereGeometry(0.56, 24, 24);
  const hub = new THREE.Mesh(hubGeo, titaniumMat);
  coreGroup.add(hub);

  // 3 orthogonal stainless-steel spider axles
  const axleGeo = new THREE.CylinderGeometry(0.085, 0.085, 2.05, 16);
  const axleY = new THREE.Mesh(axleGeo, steelMat);
  const axleX = new THREE.Mesh(axleGeo, steelMat);
  axleX.rotation.z = Math.PI / 2;
  const axleZ = new THREE.Mesh(axleGeo, steelMat);
  axleZ.rotation.x = Math.PI / 2;
  coreGroup.add(axleY, axleX, axleZ);

  // 6 brass magnetic tension collars near the center caps
  const collarGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.11, 6);
  const offsets: [number, number, number, number, number, number][] = [
    [0, 0.92, 0, 0, 0, 0],
    [0, -0.92, 0, 0, 0, 0],
    [0.92, 0, 0, 0, 0, Math.PI / 2],
    [-0.92, 0, 0, 0, 0, Math.PI / 2],
    [0, 0, 0.92, Math.PI / 2, 0, 0],
    [0, 0, -0.92, Math.PI / 2, 0, 0],
  ];

  for (const [x, y, z, rx, ry, rz] of offsets) {
    const collar = new THREE.Mesh(collarGeo, brassMat);
    collar.position.set(x, y, z);
    collar.rotation.set(rx, ry, rz);
    coreGroup.add(collar);
  }

  return coreGroup;
}

/**
 * Creates a sleek 3D curved guide arrow hovering around the target layer to show
 * the exact suggested move visually right in 3D space.
 */
export function buildHintArrowMesh(
  move: CubeMove,
  size: CubeSize,
  cubieStep: number,
  accentHex: string,
  isLightBg = false,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'hint-arrow-3d';

  const radius = 2.08;
  const arcAngle = Math.PI * 0.44;
  const segments = 24;

  const color = new THREE.Color(accentHex);
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);

  // Ensure unmistakable contrast on both dark studio and white studio backgrounds
  const arrowColor =
    isLightBg && hsl.l > 0.78
      ? new THREE.Color('#2563eb')
      : isLightBg
        ? new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.1), Math.min(0.46, Math.max(0.32, hsl.l)))
        : new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.05), Math.max(0.6, hsl.l));

  const arrowMat = new THREE.MeshStandardMaterial({
    color: arrowColor,
    emissive: arrowColor,
    emissiveIntensity: isLightBg ? 0.35 : 0.95,
    roughness: 0.2,
    metalness: 0.1,
    transparent: true,
    opacity: 0.96,
  });

  // Create two symmetric curved arrows (180 degrees apart) so one always faces the viewer clearly
  const baseAngles = [-Math.PI * 0.25, Math.PI * 0.75];
  for (const baseOffset of baseAngles) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const angle = baseOffset + (t - 0.5) * arcAngle * move.dir;
      const px = Math.cos(angle) * radius;
      const py = Math.sin(angle) * radius;
      points.push(new THREE.Vector3(px, py, 0));
    }

    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.062, 12, false);
    const shaft = new THREE.Mesh(tubeGeo, arrowMat);
    shaft.renderOrder = 10;
    group.add(shaft);

    const tipPos = curve.getPoint(1);
    const tangent = curve.getTangent(1).normalize();
    const coneGeo = new THREE.ConeGeometry(0.17, 0.4, 18);
    const cone = new THREE.Mesh(coneGeo, arrowMat);
    cone.position.copy(tipPos);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    cone.renderOrder = 10;
    group.add(cone);
  }

  // Subtle luminous guide ring framing the target slice
  const ringGeo = new THREE.TorusGeometry(radius, 0.018, 10, 72);
  const ringMat = new THREE.MeshBasicMaterial({
    color: arrowColor,
    transparent: true,
    opacity: isLightBg ? 0.48 : 0.42,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 9;
  group.add(ring);

  // Orient canonical +Z ring/arcs onto the target axis & N×N×N layer offset
  const half = (size - 1) / 2;
  const layerOffset = (move.layer - half) * cubieStep;
  if (move.axis === 'z') {
    group.position.set(0, 0, layerOffset);
  } else if (move.axis === 'x') {
    group.rotation.y = Math.PI / 2;
    group.position.set(layerOffset, 0, 0);
  } else {
    group.rotation.x = -Math.PI / 2;
    group.position.set(0, layerOffset, 0);
  }

  return group;
}
