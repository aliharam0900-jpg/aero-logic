import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Coord, GameState, GridConfig, LegalMove, coordKey } from '../engine/types';

export type CameraPreset = 'isometric' | 'topdown' | 'followA' | 'followB' | 'low';
export type ArenaAtmosphere = 'night' | 'dusk';

interface DroneArena3DProps {
  config: GridConfig;
  state: GameState;
  legalMoves: LegalMove[];
  recommendedMove?: Coord | null;
  interactive: boolean;
  cameraPreset: CameraPreset;
  atmosphere: ArenaAtmosphere;
  autoOrbit: boolean;
  gameOver: boolean;
  onCellClick: (coord: Coord) => void;
  onCellHover?: (coord: Coord | null) => void;
  onUserOrbit?: () => void;
  onContextLost?: () => void;
}

const CELL_SIZE = 2.55;
const CELL_GAP = 0.30;
const STEP = CELL_SIZE + CELL_GAP;

// Reusable math temporaries (zero GC in render loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camGoal = new THREE.Vector3();

interface BurstParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface FloatingProp {
  obj: THREE.Object3D;
  baseY: number;
  phase: number;
  amp: number;
  tiltAmp: number;
}

interface SurvivorEntry {
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  phase: number;
}

interface RescueSiteEntry {
  group: THREE.Group;
  sosRing: THREE.Mesh;
  survivors: SurvivorEntry[];
  beaconRing: THREE.Mesh;
  raftGroup: THREE.Group;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function gridToWorld(r: number, c: number, rows: number, cols: number): { x: number; z: number } {
  const x = (c - (cols + 1) / 2) * STEP;
  const z = (r - (rows + 1) / 2) * STEP;
  return { x, z };
}

function createFloodWaterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0e2d3b';
  ctx.fillRect(0, 0, 512, 512);

  // Organic subtle water caustics / silt currents
  for (let i = 0; i < 120; i++) {
    const x = (i * 137) % 512;
    const y = (i * 251) % 512;
    const rx = 28 + (i % 5) * 18;
    const ry = 8 + (i % 3) * 6;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(125, 211, 252, 0.08)' : 'rgba(6, 22, 32, 0.14)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (i % 4) * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // Fine ripple streaks
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.09)';
  ctx.lineWidth = 2;
  for (let y = 16; y < 512; y += 34) {
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 32) {
      const wave = Math.sin((x / 512) * Math.PI * 4 + y * 0.05) * 5;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

function createPadTexture(
  label: string,
  accentHex: string,
  variant: 'standard' | 'startA' | 'startB' | 'rescue',
  sublabel?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(256, 256, 24, 256, 256, 360);
  if (variant === 'startA') {
    grad.addColorStop(0, '#3c3024');
    grad.addColorStop(1, '#24201b');
  } else if (variant === 'startB') {
    grad.addColorStop(0, '#1f3240');
    grad.addColorStop(1, '#16212a');
  } else if (variant === 'rescue') {
    grad.addColorStop(0, '#3d3326');
    grad.addColorStop(1, '#26221b');
  } else {
    // Damp muddy village courtyard / wet earth concrete
    grad.addColorStop(0, '#323a3f');
    grad.addColorStop(1, '#20282e');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle surface grain / mud texture
  for (let i = 0; i < 900; i++) {
    const gx = (i * 193) % 512;
    const gy = (i * 317) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(10,16,20,0.12)';
    ctx.fillRect(gx, gy, 4, 4);
  }

  // Subtle paving / wooden pontoon lines on launch pads
  ctx.strokeStyle = variant === 'startA' || variant === 'startB' ? 'rgba(255,255,255,0.08)' : 'rgba(148,163,184,0.09)';
  ctx.lineWidth = 2;
  for (let i = 64; i < 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // Wet shoreline border frame
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.25)';
  ctx.lineWidth = 5;
  ctx.strokeRect(16, 16, 480, 480);

  if (variant === 'startA' || variant === 'startB') {
    ctx.save();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 9;
    ctx.setLineDash([30, 18]);
    ctx.beginPath();
    ctx.arc(256, 256, 152, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.globalAlpha = 0.28;
    ctx.fillStyle = accentHex;
    ctx.font = '700 120px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(variant === 'startA' ? 'H·A' : 'H·B', 256, 260);
    ctx.restore();
  } else if (variant === 'rescue') {
    ctx.save();
    ctx.strokeStyle = accentHex;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(256, 256, 166, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Corner ticks
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 7;
  const t = 40;
  const corners = [
    [26, 26, 1, 1],
    [486, 26, -1, 1],
    [26, 486, 1, -1],
    [486, 486, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * t, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * t);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.font = '600 40px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(label, 46, 42);

  if (sublabel) {
    ctx.fillStyle = accentHex;
    ctx.font = '700 44px "Outfit", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(sublabel, 466, 470);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHazardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#25211c';
  ctx.fillRect(0, 0, 256, 256);

  ctx.save();
  ctx.fillStyle = '#f59e0b';
  for (let i = -256; i < 512; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 20, 0);
    ctx.lineTo(i - 236, 256);
    ctx.lineTo(i - 256, 256);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(20, 24, 28, 0.48)';
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBeamGradientTexture(rgbaColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 256, 0, 0);
  grad.addColorStop(0, rgbaColor);
  grad.addColorStop(0.5, rgbaColor.replace('0.9)', '0.24)'));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAxisBadgeTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
  ctx.font = '700 44px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createValueSpriteTexture(value: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 192, 192);

  const isHigh = value >= 4;
  ctx.beginPath();
  ctx.arc(96, 96, 56, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10, 18, 28, 0.94)';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = isHigh ? '#fbbf24' : '#34d399';
  ctx.stroke();

  ctx.fillStyle = isHigh ? '#fef3c7' : '#ecfdf5';
  ctx.font = '700 54px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`+${value}`, 96, 98);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Builds a low-profile rural flooded village environment around the grid.
 * Intentionally keeps ALL surrounding props low & distant so NO camera angle (including Low!) is ever blocked.
 */
function buildFloodedVillageLandscape(isSoftwareGl: boolean): {
  group: THREE.Group;
  floatingProps: FloatingProp[];
} {
  const group = new THREE.Group();
  const floatingProps: FloatingProp[] = [];

  const mudMat = new THREE.MeshStandardMaterial({ color: 0x3b352c, roughness: 0.96, metalness: 0.04 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x2f4d36, roughness: 0.92, metalness: 0.02 });
  const sandbagMat = new THREE.MeshStandardMaterial({ color: 0x8d7b60, roughness: 0.95, metalness: 0.02 });
  const roofTerracotta = new THREE.MeshStandardMaterial({ color: 0x9a4b32, roughness: 0.85, metalness: 0.08 });
  const roofSlate = new THREE.MeshStandardMaterial({ color: 0x455360, roughness: 0.82, metalness: 0.16 });
  const woodWallMat = new THREE.MeshStandardMaterial({ color: 0x7a634b, roughness: 0.92, metalness: 0.04 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.95 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2d5a3b, roughness: 0.88 });
  const raftMat = new THREE.MeshStandardMaterial({ color: 0x6b4c32, roughness: 0.9 });
  const orangeVest = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6c3a5, roughness: 0.75 });

  // Distant low gentle rolling hills framing the flooded river valley (far outside camera range)
  const hillCount = 16;
  for (let i = 0; i < hillCount; i++) {
    const angle = (i / hillCount) * Math.PI * 2;
    const dist = 23.5 + (i % 3) * 3.2;
    const hx = Math.cos(angle) * dist;
    const hz = Math.sin(angle) * dist;
    const radius = 5.5 + (i % 4) * 1.4;
    const height = 2.0 + (i % 3) * 0.95;
    const hill = new THREE.Mesh(
      new THREE.ConeGeometry(radius, height, 10),
      i % 2 === 0 ? grassMat : mudMat
    );
    hill.position.set(hx, height / 2 - 0.55, hz);
    hill.scale.set(1.5, 1, 1.15);
    hill.rotation.y = angle;
    group.add(hill);
  }

  // Low half-submerged rural village huts (placed cleanly around wider perimeter)
  const huts = [
    { x: -12.6, z: -8.8, r: 0.4, roof: roofTerracotta, s: 1.15 },
    { x: -7.8, z: -12.4, r: -0.3, roof: roofSlate, s: 1.05 },
    { x: 2.6, z: -13.2, r: 0.25, roof: roofTerracotta, s: 1.1 },
    { x: 10.2, z: -11.4, r: -0.5, roof: roofTerracotta, s: 1.0 },
    { x: -14.2, z: 1.8, r: 0.15, roof: roofSlate, s: 1.05 },
    { x: -13.0, z: 9.2, r: -0.25, roof: roofTerracotta, s: 0.95 },
    { x: 13.8, z: -2.8, r: 0.6, roof: roofSlate, s: 1.0 },
    { x: 14.4, z: 6.8, r: -0.4, roof: roofTerracotta, s: 0.98 },
    { x: -3.6, z: 13.8, r: 0.2, roof: roofSlate, s: 0.9 },
  ];

  huts.forEach((h) => {
    const hut = new THREE.Group();
    hut.position.set(h.x, -0.3, h.z);
    hut.rotation.y = h.r;
    hut.scale.setScalar(h.s);

    // Small raised muddy island patch
    const island = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 0.22, 10), mudMat);
    island.position.y = 0.05;
    island.receiveShadow = true;
    hut.add(island);

    // Partially submerged wooden cottage walls
    const walls = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.65, 1.1), woodWallMat);
    walls.position.y = 0.36;
    walls.castShadow = !isSoftwareGl;
    walls.receiveShadow = true;
    hut.add(walls);

    // Warm faint window glow inside village hut
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.22),
      new THREE.MeshBasicMaterial({ color: 0xfde68a })
    );
    win.position.set(0.32, 0.42, 0.56);
    hut.add(win);

    // Low pitched gable roof (pyramid/prism)
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.18, 0.62, 4), h.roof);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.98;
    roof.scale.set(1.12, 1, 0.9);
    roof.castShadow = !isSoftwareGl;
    hut.add(roof);

    // Subtle flooded shoreline ripple ring around hut island
    const hutRipple = new THREE.Mesh(
      new THREE.RingGeometry(1.88, 2.02, 18),
      new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    hutRipple.rotation.x = -Math.PI / 2;
    hutRipple.position.y = 0.095;
    hut.add(hutRipple);

    group.add(hut);
  });

  // Scattered low-profile pine/village trees strictly in back/outer periphery
  const trees = [
    [-11.2, -10.8],
    [-5.4, -13.0],
    [0.2, -13.8],
    [6.8, -12.6],
    [12.0, -9.2],
    [-14.8, -4.2],
    [-14.6, 5.6],
    [14.2, -0.2],
    [-7.8, 13.0],
    [5.2, 14.0],
    [13.6, 10.2],
  ];
  trees.forEach(([tx, tz], idx) => {
    const t = new THREE.Group();
    t.position.set(tx, -0.28, tz);
    const sc = 0.72 + (idx % 3) * 0.14;
    t.scale.setScalar(sc);

    const bank = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 0.2, 8), grassMat);
    bank.position.y = 0.04;
    t.add(bank);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.65, 6), trunkMat);
    trunk.position.y = 0.36;
    t.add(trunk);

    const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.85, 7), leafMat);
    c1.position.y = 0.92;
    c1.castShadow = !isSoftwareGl;
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.7, 7), leafMat);
    c2.position.y = 1.42;
    t.add(c1, c2);

    group.add(t);
  });

  // Low floating rescue raft & drifting supply boat in the outer floodwater
  const raftConfigs = [
    { x: 10.6, z: -5.2, yaw: 0.6 },
    { x: -10.4, z: 5.4, yaw: -0.9 },
  ];
  raftConfigs.forEach((rc, idx) => {
    const boat = new THREE.Group();
    boat.position.set(rc.x, -0.18, rc.z);
    boat.rotation.y = rc.yaw;

    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.18, 0.62), raftMat);
    hull.castShadow = !isSoftwareGl;
    boat.add(hull);

    // Orange life ring / relief crate on boat
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.32), orangeVest);
    crate.position.set(-0.22, 0.2, 0);
    boat.add(crate);

    // Tiny rescuer figure
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.28, 8), orangeVest);
    torso.position.set(0.24, 0.22, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), skinMat);
    head.position.set(0.24, 0.42, 0);
    boat.add(torso, head);

    group.add(boat);
    floatingProps.push({
      obj: boat,
      baseY: -0.18,
      phase: idx * 2.4,
      amp: 0.045,
      tiltAmp: 0.04,
    });
  });

  // Gentle drifting driftwood logs in outer floodwater (far from grid & camera)
  const driftCoords = [
    { x: -11.2, z: -6.2, yaw: 0.45 },
    { x: 11.4, z: 7.4, yaw: -0.7 },
    { x: -4.8, z: -10.4, yaw: 1.1 },
    { x: 4.8, z: 10.6, yaw: 0.25 },
  ];
  const driftGeo = new THREE.CylinderGeometry(0.08, 0.1, 1.35, 7);
  driftGeo.rotateZ(Math.PI / 2);
  driftCoords.forEach((dc, idx) => {
    const log = new THREE.Mesh(driftGeo, trunkMat);
    log.position.set(dc.x, -0.21, dc.z);
    log.rotation.y = dc.yaw;
    group.add(log);
    floatingProps.push({
      obj: log,
      baseY: -0.21,
      phase: idx * 1.9 + 0.8,
      amp: 0.025,
      tiltAmp: 0.03,
    });
  });

  // Low sandbag levee edges directly alongside the playable command zone (height 0.18)
  const sandGeo = new THREE.CapsuleGeometry(0.125, 0.38, 4, 8);
  sandGeo.rotateZ(Math.PI / 2);
  const boardEdge = 2 * STEP + 0.38;
  for (let i = -3; i <= 3; i++) {
    const offset = i * 1.52;
    [
      [offset, -boardEdge],
      [offset, boardEdge],
    ].forEach(([sx, sz]) => {
      const bag = new THREE.Mesh(sandGeo, sandbagMat);
      bag.position.set(sx, -0.06, sz);
      bag.receiveShadow = true;
      group.add(bag);
    });
    [
      [-boardEdge, offset],
      [boardEdge, offset],
    ].forEach(([sx, sz]) => {
      const bag = new THREE.Mesh(sandGeo, sandbagMat);
      bag.rotation.y = Math.PI / 2;
      bag.position.set(sx, -0.06, sz);
      bag.receiveShadow = true;
      group.add(bag);
    });
  }

  return { group, floatingProps };
}

/**
 * Builds a low-profile Safe-Haven Relief Camp off-grid on dry ground for post-game visual drop-off.
 * Strictly visual epilogue — never affects game state, Prolog rules, or search algorithms.
 */
function buildSafeHavenCamp(team: 'A' | 'B', maxAniso: number, isSoftwareGl: boolean): {
  group: THREE.Group;
  survivorsGroup: THREE.Group;
  survivorFigs: Array<{ fig: THREE.Group; armL: THREE.Mesh; armR: THREE.Mesh; phase: number }>;
  dropX: number;
  dropZ: number;
  glowRing: THREE.Mesh;
} {
  const isA = team === 'A';
  const dropX = isA ? -8.6 : 8.6;
  const dropZ = isA ? -3.4 : 3.4;
  const accentHex = isA ? 0xf59e0b : 0x0ea5e9;

  const group = new THREE.Group();
  group.position.set(dropX, -0.14, dropZ);

  // Raised dry grass/earth relief bank (low profile so Low camera is never blocked)
  const bank = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 2.15, 0.28, 12),
    new THREE.MeshStandardMaterial({ color: 0x35543a, roughness: 0.94, metalness: 0.02 })
  );
  bank.position.y = 0.06;
  bank.receiveShadow = true;
  group.add(bank);

  // Subtle shoreline water ripple ring around Safe-Haven bank
  const bankRipple = new THREE.Mesh(
    new THREE.RingGeometry(2.14, 2.28, 28),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  bankRipple.rotation.x = -Math.PI / 2;
  bankRipple.position.y = -0.05;
  group.add(bankRipple);

  // Low weathered wooden rescue pier connecting bank toward the flooded grid edge
  const pierDir = isA ? 1 : -1;
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.92, metalness: 0.04 });
  const pier = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.08, 0.72), woodMat);
  pier.position.set(pierDir * 1.92, 0.04, 0);
  pier.receiveShadow = true;
  group.add(pier);
  [-0.26, 0.26].forEach((pz) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.36, 7), woodMat);
    post.position.set(pierDir * 2.55, 0.1, pz);
    group.add(post);
  });

  // Safe landing helipad disc
  const padCanvas = document.createElement('canvas');
  padCanvas.width = 256;
  padCanvas.height = 256;
  const ctx = padCanvas.getContext('2d')!;
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isA ? '#f59e0b' : '#0ea5e9';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 102, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 42px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`SAFE ${team}`, 128, 128);
  const padTex = new THREE.CanvasTexture(padCanvas);
  padTex.colorSpace = THREE.SRGBColorSpace;
  padTex.anisotropy = maxAniso;

  const pad = new THREE.Mesh(
    new THREE.CircleGeometry(1.05, 28),
    new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.72, metalness: 0.14 })
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.21;
  pad.receiveShadow = true;
  group.add(pad);

  // Low relief canopy tent beside the landing pad
  const tent = new THREE.Group();
  tent.position.set(isA ? -0.95 : 0.95, 0.21, -0.78);
  tent.rotation.y = isA ? 0.5 : -0.5;
  const tentBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.52, 0.68),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 })
  );
  tentBody.position.y = 0.26;
  tentBody.castShadow = !isSoftwareGl;
  const tentRoof = new THREE.Mesh(
    new THREE.ConeGeometry(0.78, 0.36, 4),
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.55 })
  );
  tentRoof.rotation.y = Math.PI / 4;
  tentRoof.position.y = 0.68;
  tentRoof.scale.set(1.08, 1, 0.82);
  tentRoof.castShadow = !isSoftwareGl;
  tent.add(tentBody, tentRoof);
  group.add(tent);

  // Subtle glowing safe-zone ring (pulses after drop-off!)
  const glowRing = new THREE.Mesh(
    new THREE.RingGeometry(1.12, 1.26, 32),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  glowRing.rotation.x = -Math.PI / 2;
  glowRing.position.y = 0.215;
  group.add(glowRing);

  // Rescued villagers group (hidden until gameOver drop-off; count matches score up to 5!)
  const survivorsGroup = new THREE.Group();
  survivorsGroup.visible = false;
  const survivorFigs: Array<{ fig: THREE.Group; armL: THREE.Mesh; armR: THREE.Mesh; phase: number }> = [];
  const vestMat = new THREE.MeshStandardMaterial({ color: isA ? 0xf59e0b : 0x38bdf8, roughness: 0.5 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xebc7a8, roughness: 0.72 });
  const armGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.2, 6);
  armGeo.translate(0, 0.08, 0);
  const spots = [
    [-0.55, 1.05],
    [0.0, 1.18],
    [0.55, 1.02],
    [-0.35, -1.05],
    [0.35, -1.05],
  ];
  spots.forEach(([sx, sz], idx) => {
    const fg = new THREE.Group();
    fg.position.set(sx, 0.2, sz);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.28, 8), vestMat);
    body.position.y = 0.14;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.072, 8, 8), skinMat);
    head.position.y = 0.36;
    const armL = new THREE.Mesh(armGeo, vestMat);
    armL.position.set(-0.095, 0.22, 0);
    armL.rotation.z = 0.65;
    const armR = new THREE.Mesh(armGeo, vestMat);
    armR.position.set(0.095, 0.22, 0);
    armR.rotation.z = -0.65;
    fg.add(body, head, armL, armR);
    survivorsGroup.add(fg);
    survivorFigs.push({ fig: fg, armL, armR, phase: idx * 1.15 + (isA ? 0 : 1.7) });
  });
  group.add(survivorsGroup);

  return { group, survivorsGroup, survivorFigs, dropX, dropZ, glowRing };
}

/**
 * Builds an upgraded composite rescue quadcopter drone with humanitarian relief crate & downward searchlight.
 */
function buildRescueDrone(team: 'A' | 'B', maxAniso: number): {
  group: THREE.Group;
  rotors: THREE.Group[];
  shadowMesh: THREE.Mesh;
} {
  const primaryHex = team === 'A' ? 0xf59e0b : 0x0ea5e9;
  const glowHex = team === 'A' ? 0xfbbf24 : 0x38bdf8;
  const glowRgba = team === 'A' ? 'rgba(251, 191, 36, 0.9)' : 'rgba(56, 189, 248, 0.9)';
  const group = new THREE.Group();
  const rotors: THREE.Group[] = [];

  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.28 });
  const liveryMat = new THREE.MeshPhysicalMaterial({
    color: primaryHex,
    metalness: 0.45,
    roughness: 0.22,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });
  const carbonMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.35, roughness: 0.58 });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c1522,
    metalness: 0.3,
    roughness: 0.08,
    clearcoat: 1.0,
  });
  const emissiveMat = new THREE.MeshStandardMaterial({
    color: glowHex,
    emissive: glowHex,
    emissiveIntensity: 1.9,
    roughness: 0.2,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.65,
    roughness: 0.3,
    side: THREE.DoubleSide,
  });
  const blurDiscMat = new THREE.MeshBasicMaterial({
    color: glowHex,
    transparent: true,
    opacity: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Beveled fuselage
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 0.46);
  hullShape.lineTo(0.28, 0.16);
  hullShape.lineTo(0.24, -0.32);
  hullShape.lineTo(0, -0.42);
  hullShape.lineTo(-0.24, -0.32);
  hullShape.lineTo(-0.28, 0.16);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.036,
    bevelThickness: 0.036,
  });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.center();
  const hullMesh = new THREE.Mesh(hullGeo, chassisMat);
  hullMesh.castShadow = true;
  group.add(hullMesh);

  // Team livery dome & optical canopy
  const topMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.27, 0.1, 6), liveryMat);
  topMesh.position.set(0, 0.11, -0.02);
  topMesh.rotation.y = Math.PI / 6;
  topMesh.castShadow = true;
  group.add(topMesh);

  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
    canopyMat
  );
  canopy.position.set(0, 0.14, 0.08);
  canopy.scale.set(0.95, 0.65, 1.35);
  group.add(canopy);

  // Nose headlight bar
  const noseLed = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.045), emissiveMat);
  noseLed.position.set(0, 0.03, 0.44);
  group.add(noseLed);

  // Underside humanitarian medical relief pod (white box with team cross strip)
  const pod = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.16, 0.24),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45, metalness: 0.12 })
  );
  pod.position.set(0, -0.18, 0);
  pod.castShadow = true;
  group.add(pod);
  const crossStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.04, 0.1),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 })
  );
  crossStripe.position.set(0, -0.18, 0);
  group.add(crossStripe);

  // Twin landing skids
  const skidGeo = new THREE.CylinderGeometry(0.019, 0.019, 0.74, 10);
  skidGeo.rotateX(Math.PI / 2);
  [-0.25, 0.25].forEach((sx) => {
    const skid = new THREE.Mesh(skidGeo, carbonMat);
    skid.position.set(sx, -0.28, 0);
    skid.castShadow = true;
    group.add(skid);
    [-0.19, 0.19].forEach((sz) => {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.22, 8), chassisMat);
      strut.position.set(sx * 0.85, -0.16, sz);
      strut.rotation.z = sx > 0 ? -0.32 : 0.32;
      group.add(strut);
    });
  });

  // 4 arms, shrouded ducts, blur discs & spinning blades
  const armAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  const armLength = 0.58;
  armAngles.forEach((angle) => {
    const ax = Math.cos(angle) * armLength;
    const az = Math.sin(angle) * armLength;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.042, armLength), carbonMat);
    arm.position.set(ax * 0.5, 0.02, az * 0.5);
    arm.lookAt(ax, 0.02, az);
    arm.castShadow = true;
    group.add(arm);

    const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.025, 10, 28), liveryMat);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(ax, 0.085, az);
    shroud.castShadow = true;
    group.add(shroud);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.066, 0.09, 12), chassisMat);
    hub.position.set(ax, 0.065, az);
    group.add(hub);

    const rotorBlur = new THREE.Mesh(new THREE.CircleGeometry(0.23, 22), blurDiscMat);
    rotorBlur.rotation.x = -Math.PI / 2;
    rotorBlur.position.set(ax, 0.118, az);
    group.add(rotorBlur);

    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(ax, 0.125, az);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.008, 0.045), bladeMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.43), bladeMat);
    rotorGroup.add(blade1, blade2);
    group.add(rotorGroup);
    rotors.push(rotorGroup);
  });

  // Downward spotlight cone
  const coneTex = createBeamGradientTexture(glowRgba);
  const spotCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.75, 0.95, 22, 1, true),
    new THREE.MeshBasicMaterial({
      map: coneTex,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  spotCone.rotation.x = Math.PI;
  spotCone.position.set(0, -0.5, 0);
  group.add(spotCone);

  const shadowTex = createContactShadowTexture();
  shadowTex.anisotropy = maxAniso;
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.85, 1.85),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.56 })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  group.scale.setScalar(1.16);

  return { group, rotors, shadowMesh };
}

/**
 * Builds a low-profile flood debris & collapsed bridge hazard (never blocks drones behind it).
 */
function buildFloodDebrisHazard(hazardTex: THREE.CanvasTexture, seed: number): {
  group: THREE.Group;
  buoy: THREE.Mesh;
} {
  const g = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.92, metalness: 0.08 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.95 });
  const stripeMat = new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.65 });

  // Hazard warning curb
  const curb = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE * 0.9, 0.12, CELL_SIZE * 0.9), stripeMat);
  curb.position.y = 0.06;
  curb.receiveShadow = true;
  g.add(curb);

  // Broken concrete bridge slab
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.34, 0.72), concreteMat);
  slab.position.set(-0.08, 0.26, -0.1);
  slab.rotation.set(0.14, 0.3 + seed * 0.12, -0.12);
  slab.castShadow = true;
  slab.receiveShadow = true;
  g.add(slab);

  // Fallen driftwood / timber logs blocking passage
  const logGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.48, 8);
  logGeo.rotateZ(Math.PI / 2);
  const log1 = new THREE.Mesh(logGeo, timberMat);
  log1.position.set(0.06, 0.26, 0.3);
  log1.rotation.y = 0.38;
  log1.castShadow = true;
  const log2 = new THREE.Mesh(logGeo, timberMat);
  log2.position.set(-0.18, 0.42, 0.05);
  log2.rotation.set(0.08, -0.55, 0.18);
  log2.scale.setScalar(0.84);
  log2.castShadow = true;
  g.add(log1, log2);

  // Red/amber floating hazard buoy beacon
  const buoy = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 14, 12),
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 1.0,
      roughness: 0.3,
    })
  );
  buoy.position.set(0.48, 0.3, -0.44);
  g.add(buoy);

  return { group: g, buoy };
}

/**
 * Builds an authentic Flooded Village Rescue Site:
 * A raised dry rooftop/timber shelter raft holding stranded people in bright life-vests waving for help!
 * Number of survivor figures matches the site's point value (2..5)!
 */
function buildSurvivorRescueSite(value: number, maxAniso: number): RescueSiteEntry {
  const g = new THREE.Group();
  const isHigh = value >= 4;
  const colorHex = isHigh ? 0xfbbf24 : 0x34d399;
  const beamRgba = isHigh ? 'rgba(251, 191, 36, 0.9)' : 'rgba(52, 211, 153, 0.9)';

  const raftGroup = new THREE.Group();
  g.add(raftGroup);

  // Submerged cottage base peeking slightly out of water + pitched terracotta dry rooftop
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({
    color: isHigh ? 0xb45309 : 0x9a4b32,
    roughness: 0.84,
    metalness: 0.08,
  });

  const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.22, 1.32), woodMat);
  basePlinth.position.y = 0.11;
  basePlinth.castShadow = true;
  basePlinth.receiveShadow = true;
  raftGroup.add(basePlinth);

  // Low gabled rooftop shelter / wooden rescue dock
  const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.1, 1.42), roofMat);
  roofDeck.position.y = 0.25;
  roofDeck.castShadow = true;
  roofDeck.receiveShadow = true;
  raftGroup.add(roofDeck);

  // Orange emergency tarp strip
  const tarp = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.03, 0.44),
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.6 })
  );
  tarp.position.set(0, 0.31, -0.32);
  raftGroup.add(tarp);

  // Stranded people in life-vests waving for rescue (count = value, max 5!)
  const survivors: SurvivorEntry[] = [];
  const vestMat = new THREE.MeshStandardMaterial({
    color: isHigh ? 0xf97316 : 0x10b981,
    emissive: isHigh ? 0xc2410c : 0x047857,
    emissiveIntensity: 0.35,
    roughness: 0.55,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xebc7a8, roughness: 0.72 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });

  const positions = [
    [0, 0.12],
    [-0.36, 0.18],
    [0.36, 0.18],
    [-0.32, -0.18],
    [0.32, -0.18],
  ];

  const figCount = Math.min(value, 5);
  for (let i = 0; i < figCount; i++) {
    const [fx, fz] = positions[i];
    const fig = new THREE.Group();
    fig.position.set(fx, 0.3, fz);

    // Legs
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.16, 8), pantsMat);
    legs.position.y = 0.08;
    fig.add(legs);

    // Torso in life-vest
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.24, 8), vestMat);
    torso.position.y = 0.26;
    torso.castShadow = true;
    fig.add(torso);

    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), skinMat);
    head.position.y = 0.46;
    head.castShadow = true;
    fig.add(head);

    // Two waving arms
    const armGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6);
    armGeo.translate(0, 0.09, 0);
    const armL = new THREE.Mesh(armGeo, vestMat);
    armL.position.set(-0.1, 0.33, 0);
    armL.rotation.z = 0.5;
    const armR = new THREE.Mesh(armGeo, vestMat);
    armR.position.set(0.1, 0.33, 0);
    armR.rotation.z = -0.5;
    fig.add(armL, armR);

    raftGroup.add(fig);
    survivors.push({ armL, armR, phase: i * 1.3 + value });
  }

  // Subtle vertical rescue flare beam (gentle so sightlines stay totally clean)
  const beamTex = createBeamGradientTexture(beamRgba);
  const beamH = 1.6 + value * 0.28;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.52, beamH, 16, 1, true),
    new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: isHigh ? 0.19 : 0.13,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  beam.position.y = beamH / 2 + 0.26;
  g.add(beam);

  // Expanding SOS water ripple ring
  const sosRing = new THREE.Mesh(
    new THREE.RingGeometry(0.76, 0.85, 32),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  sosRing.rotation.x = -Math.PI / 2;
  sosRing.position.y = 0.09;
  g.add(sosRing);

  // Rotating subtle halo ring above survivors
  const beaconRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.018, 8, 28),
    new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    })
  );
  beaconRing.rotation.x = Math.PI / 2;
  beaconRing.position.y = 0.96;
  g.add(beaconRing);

  // Crisp floating value badge (+2..+5 people)
  const spriteTex = createValueSpriteTexture(value);
  spriteTex.anisotropy = maxAniso;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: spriteTex, transparent: true, depthTest: false })
  );
  sprite.scale.set(0.92, 0.92, 1);
  sprite.position.y = 1.62 + (isHigh ? 0.18 : 0);
  sprite.renderOrder = 10;
  g.add(sprite);
  raftGroup.scale.setScalar(1.18);

  return { group: g, sosRing, survivors, beaconRing, raftGroup };
}

export const DroneArena3D: React.FC<DroneArena3DProps> = ({
  config,
  state,
  legalMoves,
  recommendedMove,
  interactive,
  cameraPreset,
  atmosphere,
  autoOrbit,
  gameOver,
  onCellClick,
  onCellHover,
  onUserOrbit,
  onContextLost,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const propsRef = useRef({
    config,
    state,
    legalMoves,
    recommendedMove,
    interactive,
    cameraPreset,
    atmosphere,
    autoOrbit,
    gameOver,
    onCellClick,
    onCellHover,
    onUserOrbit,
    onContextLost,
  });
  propsRef.current = {
    config,
    state,
    legalMoves,
    recommendedMove,
    interactive,
    cameraPreset,
    atmosphere,
    autoOrbit,
    gameOver,
    onCellClick,
    onCellHover,
    onUserOrbit,
    onContextLost,
  };

  const sceneApiRef = useRef<{
    rebuildGrid: () => void;
    syncStateVisuals: () => void;
    applyCameraPreset: (preset: CameraPreset) => void;
    applyAtmosphere: (mode: ArenaAtmosphere) => void;
    setAutoOrbit: (enabled: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 520);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x162435);
    scene.fog = new THREE.FogExp2(0x162435, 0.021);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 800) / Math.max(container.clientHeight || 520, 1),
      0.1,
      140
    );
    camera.position.set(9.2, 8.4, 10.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 4.6;
    controls.maxDistance = 24.5;
    controls.maxPolarAngle = Math.PI * 0.42; // Prevents dipping beneath water or behind hills
    controls.autoRotate = !isSoftwareGl && propsRef.current.autoOrbit;
    controls.autoRotateSpeed = 0.65;
    controls.target.set(0, 0.35, 0);
    controls.update();

    let camTransitionActive = false;
    controls.addEventListener('start', () => {
      camTransitionActive = false;
      propsRef.current.onUserOrbit?.();
    });

    // Balanced daylight-dusk rescue lighting rig
    const hemiLight = new THREE.HemisphereLight(0xd9ecff, 0x263845, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe0b2, 2.55);
    keyLight.position.set(12, 14, 9);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 36;
    const d = 8.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.95);
    rimLight.position.set(-10, 7, -10);
    scene.add(rimLight);

    // Animated Floodwater Sea Plane stretching seamlessly to horizon
    const waterTex = createFloodWaterTexture();
    waterTex.anisotropy = maxAniso;
    const waterPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(110, 110),
      new THREE.MeshStandardMaterial({
        map: waterTex,
        color: 0x164e63,
        roughness: 0.22,
        metalness: 0.62,
      })
    );
    waterPlane.rotation.x = -Math.PI / 2;
    waterPlane.position.y = -0.22;
    waterPlane.receiveShadow = true;
    scene.add(waterPlane);

    // Rural Flooded Village Landscape (distant low hills, submerged huts, boats, sandbags — ZERO blocking!)
    const { group: villageGroup, floatingProps } = buildFloodedVillageLandscape(isSoftwareGl);
    scene.add(villageGroup);

    // Off-grid Safe-Haven drop-off camps for Team A and Team B (purely visual post-game epilogue)
    const campA = buildSafeHavenCamp('A', maxAniso, isSoftwareGl);
    const campB = buildSafeHavenCamp('B', maxAniso, isSoftwareGl);
    const epilogueGroup = new THREE.Group();
    scene.add(campA.group, campB.group, epilogueGroup);
    let dropOffTriggered = false;

    // Gentle misty rain/spray motes
    const moteCount = 90;
    const moteArr = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      moteArr[i * 3] = (Math.random() - 0.5) * 22;
      moteArr[i * 3 + 1] = 0.5 + Math.random() * 7;
      moteArr[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(moteArr, 3));
    const rainMotes = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.065, transparent: true, opacity: 0.28 })
    );
    scene.add(rainMotes);

    const boardGroup = new THREE.Group();
    const trailsGroup = new THREE.Group();
    const burstGroup = new THREE.Group();
    const rescueSitesMap = new Map<string, RescueSiteEntry>();
    const hazardBuoys: THREE.Mesh[] = [];
    const tileInlayMap = new Map<string, THREE.Mesh>();
    const legalHighlightMap = new Map<string, THREE.Group>();
    const clickableMeshes: THREE.Mesh[] = [];
    let prevClaimedCount = 0;
    const bursts: BurstParticle[] = [];

    // Recommended move indicator ring + floating arrow
    const recBeaconGroup = new THREE.Group();
    const recRing = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.82, 4),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      })
    );
    recRing.rotation.x = -Math.PI / 2;
    recRing.rotation.z = Math.PI / 4;
    const recChevron = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.32, 4),
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x34d399,
        emissiveIntensity: 1.35,
        roughness: 0.2,
      })
    );
    recChevron.rotation.x = Math.PI;
    recChevron.position.y = 0.52;
    recBeaconGroup.add(recRing, recChevron);
    recBeaconGroup.visible = false;
    scene.add(recBeaconGroup);

    const hazardTex = createHazardTexture();
    hazardTex.anisotropy = maxAniso;

    scene.add(boardGroup, trailsGroup, burstGroup);

    const droneA = buildRescueDrone('A', maxAniso);
    const droneB = buildRescueDrone('B', maxAniso);
    scene.add(droneA.group, droneA.shadowMesh, droneB.group, droneB.shadowMesh);

    const initCfg = propsRef.current.config;
    const startPosA = gridToWorld(initCfg.startA.r, initCfg.startA.c, initCfg.rows, initCfg.cols);
    const startPosB = gridToWorld(initCfg.startB.r, initCfg.startB.c, initCfg.rows, initCfg.cols);

    const animA = {
      currX: startPosA.x,
      currZ: startPosA.z,
      fromX: startPosA.x,
      fromZ: startPosA.z,
      toX: startPosA.x,
      toZ: startPosA.z,
      progress: 1,
      yaw: Math.PI * 0.25,
    };
    const animB = {
      currX: startPosB.x,
      currZ: startPosB.z,
      fromX: startPosB.x,
      fromZ: startPosB.z,
      toX: startPosB.x,
      toZ: startPosB.z,
      progress: 1,
      yaw: -Math.PI * 0.75,
    };

    const spawnBurst = (x: number, z: number, colorHex: number) => {
      const geo = new THREE.OctahedronGeometry(0.11, 0);
      for (let i = 0; i < 16; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
        });
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, 0.75, z);
        const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.25;
        const spd = 1.6 + Math.random() * 2.2;
        burstGroup.add(m);
        bursts.push({
          mesh: m,
          vx: Math.cos(ang) * spd,
          vy: 2.2 + Math.random() * 2.4,
          vz: Math.sin(ang) * spd,
          life: 0,
          maxLife: 0.85 + Math.random() * 0.35,
        });
      }
    };

    const disposeGroup = (grp: THREE.Group) => {
      grp.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => {
              const std = mat as THREE.MeshStandardMaterial;
              if (std.map && std.map !== hazardTex && std.map !== waterTex) std.map.dispose();
              mat.dispose();
            });
          } else {
            const std = m.material as THREE.MeshStandardMaterial;
            if (std?.map && std.map !== hazardTex && std.map !== waterTex) std.map.dispose();
            m.material?.dispose();
          }
        }
        if ((child as THREE.Sprite).isSprite) {
          const s = child as THREE.Sprite;
          const sm = s.material as THREE.SpriteMaterial;
          sm.map?.dispose();
          sm.dispose();
        }
      });
      grp.clear();
    };

    const applyAtmosphere = (mode: ArenaAtmosphere) => {
      if (mode === 'dusk') {
        scene.background = new THREE.Color(0x1b2d42);
        scene.fog = new THREE.FogExp2(0x1b2d42, 0.02);
        hemiLight.color.setHex(0xe0efff);
        hemiLight.groundColor.setHex(0x283e4a);
        hemiLight.intensity = 1.25;
        keyLight.color.setHex(0xffe1b5);
        keyLight.intensity = 2.65;
        keyLight.position.set(12, 13, 9);
        rimLight.color.setHex(0x7dd3fc);
        rimLight.intensity = 1.05;
        (waterPlane.material as THREE.MeshStandardMaterial).color.setHex(0x155e75);
        renderer.toneMappingExposure = 1.22;
      } else {
        scene.background = new THREE.Color(0x09131e);
        scene.fog = new THREE.FogExp2(0x09131e, 0.026);
        hemiLight.color.setHex(0x9ec5f0);
        hemiLight.groundColor.setHex(0x12222c);
        hemiLight.intensity = 0.85;
        keyLight.color.setHex(0xdceeff);
        keyLight.intensity = 2.05;
        keyLight.position.set(10, 15, 8);
        rimLight.color.setHex(0x38bdf8);
        rimLight.intensity = 0.9;
        (waterPlane.material as THREE.MeshStandardMaterial).color.setHex(0x0c3444);
        renderer.toneMappingExposure = 1.12;
      }
    };

    const rebuildGrid = () => {
      disposeGroup(boardGroup);
      rescueSitesMap.clear();
      hazardBuoys.length = 0;
      tileInlayMap.clear();
      legalHighlightMap.clear();
      clickableMeshes.length = 0;
      prevClaimedCount = propsRef.current.state.claimedSites.length;

      const { config: cfg } = propsRef.current;
      const boardSpan = cfg.cols * STEP + 0.55;

      // Low submerged stone foundation border peeking out of floodwater
      const rimMat = new THREE.MeshStandardMaterial({ color: 0x2a333c, roughness: 0.88, metalness: 0.14 });
      const foundation = new THREE.Mesh(new THREE.BoxGeometry(boardSpan, 0.14, boardSpan), rimMat);
      foundation.position.y = -0.21;
      foundation.receiveShadow = true;
      boardGroup.add(foundation);

      // Subtle team-color water marker buoys along outer corners
      const trimMatA = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
      const trimMatB = new THREE.MeshBasicMaterial({ color: 0x0ea5e9 });
      const barTop = new THREE.Mesh(new THREE.BoxGeometry(boardSpan, 0.04, 0.07), trimMatA);
      barTop.position.set(0, -0.1, -boardSpan / 2);
      const barLeft = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, boardSpan), trimMatA);
      barLeft.position.set(-boardSpan / 2, -0.1, 0);
      const barBot = new THREE.Mesh(new THREE.BoxGeometry(boardSpan, 0.04, 0.07), trimMatB);
      barBot.position.set(0, -0.1, boardSpan / 2);
      const barRight = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, boardSpan), trimMatB);
      barRight.position.set(boardSpan / 2, -0.1, 0);
      boardGroup.add(barTop, barLeft, barBot, barRight);

      // Row and Column labels floating cleanly on water surface (larger, easy to read from distance)
      for (let r = 1; r <= cfg.rows; r++) {
        const { z } = gridToWorld(r, 1, cfg.rows, cfg.cols);
        const tex = createAxisBadgeTexture(`R${r}`);
        tex.anisotropy = maxAniso;
        const badge = new THREE.Mesh(
          new THREE.PlaneGeometry(0.95, 0.95),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
        );
        badge.rotation.x = -Math.PI / 2;
        badge.position.set(-boardSpan / 2 - 0.85, -0.1, z);
        boardGroup.add(badge);
      }
      for (let c = 1; c <= cfg.cols; c++) {
        const { x } = gridToWorld(1, c, cfg.rows, cfg.cols);
        const tex = createAxisBadgeTexture(`C${c}`);
        tex.anisotropy = maxAniso;
        const badge = new THREE.Mesh(
          new THREE.PlaneGeometry(0.95, 0.95),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
        );
        badge.rotation.x = -Math.PI / 2;
        badge.position.set(x, -0.1, -boardSpan / 2 - 0.85);
        boardGroup.add(badge);
      }

      // Subtle cardinal move-order badges on water edge matching manual tie-break (Up, Right, Down, Left)
      const dirMarkers = [
        { label: '↑U', x: 0, z: -boardSpan / 2 - 1.65 },
        { label: '→R', x: boardSpan / 2 + 1.05, z: 0 },
        { label: '↓D', x: 0, z: boardSpan / 2 + 1.05 },
        { label: '←L', x: -boardSpan / 2 - 1.65, z: 0 },
      ];
      dirMarkers.forEach((dm) => {
        const tex = createAxisBadgeTexture(dm.label);
        tex.anisotropy = maxAniso;
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(0.88, 0.88),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.58, depthWrite: false })
        );
        m.rotation.x = -Math.PI / 2;
        m.position.set(dm.x, -0.1, dm.z);
        boardGroup.add(m);
      });

      const blockedSet = new Set(cfg.blocked.map(coordKey));
      const rescueMap = new Map(cfg.rescueSites.map((s) => [coordKey(s), s.value]));

      for (let r = 1; r <= cfg.rows; r++) {
        for (let c = 1; c <= cfg.cols; c++) {
          const key = `${r},${c}`;
          const { x, z } = gridToWorld(r, c, cfg.rows, cfg.cols);
          const isStartA = r === cfg.startA.r && c === cfg.startA.c;
          const isStartB = r === cfg.startB.r && c === cfg.startB.c;
          const isBlocked = blockedSet.has(key);
          const rescueVal = rescueMap.get(key) ?? 0;

          const variant = isStartA
            ? 'startA'
            : isStartB
              ? 'startB'
              : rescueVal > 0
                ? 'rescue'
                : 'standard';

          const accent = isStartA
            ? '#f59e0b'
            : isStartB
              ? '#0ea5e9'
              : rescueVal >= 4
                ? '#fbbf24'
                : rescueVal > 0
                  ? '#34d399'
                  : 'rgba(186,230,253,0.45)';
          const sub = isStartA ? 'A' : isStartB ? 'B' : rescueVal > 0 ? `+${rescueVal}` : undefined;

          const padTex = createPadTexture(`(${r},${c})`, accent, variant, sub);
          padTex.anisotropy = maxAniso;

          const tileGeo = new THREE.BoxGeometry(CELL_SIZE, 0.24, CELL_SIZE);
          const sideMat = new THREE.MeshStandardMaterial({ color: 0x33302b, roughness: 0.9, metalness: 0.08 });
          const topMat = new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.78, metalness: 0.14 });
          const tile = new THREE.Mesh(tileGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
          tile.position.set(x, -0.06, z);
          tile.receiveShadow = true;
          tile.castShadow = !isSoftwareGl;
          tile.userData = { coord: { r, c }, key };
          boardGroup.add(tile);
          clickableMeshes.push(tile);

          // Subtle foam/wet shoreline collar where floodwater meets raised ground pad
          const shoreline = new THREE.Mesh(
            new THREE.BoxGeometry(CELL_SIZE + 0.14, 0.05, CELL_SIZE + 0.14),
            new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.12 })
          );
          shoreline.position.set(x, -0.175, z);
          boardGroup.add(shoreline);

          // Visited team inlay
          const inlay = new THREE.Mesh(
            new THREE.PlaneGeometry(CELL_SIZE - 0.12, CELL_SIZE - 0.12),
            new THREE.MeshBasicMaterial({
              color: 0xf59e0b,
              transparent: true,
              opacity: 0.25,
              depthWrite: false,
            })
          );
          inlay.rotation.x = -Math.PI / 2;
          inlay.position.set(x, 0.072, z);
          inlay.visible = false;
          boardGroup.add(inlay);
          tileInlayMap.set(key, inlay);

          // Legal move frame
          const hlGroup = new THREE.Group();
          hlGroup.position.set(x, 0.088, z);
          const hlMat = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.92 });
          const frameGeoH = new THREE.BoxGeometry(CELL_SIZE - 0.04, 0.036, 0.075);
          const frameGeoV = new THREE.BoxGeometry(0.075, 0.036, CELL_SIZE - 0.04);
          const fh1 = new THREE.Mesh(frameGeoH, hlMat);
          fh1.position.z = -CELL_SIZE / 2 + 0.04;
          const fh2 = new THREE.Mesh(frameGeoH, hlMat);
          fh2.position.z = CELL_SIZE / 2 - 0.04;
          const fv1 = new THREE.Mesh(frameGeoV, hlMat);
          fv1.position.x = -CELL_SIZE / 2 + 0.04;
          const fv2 = new THREE.Mesh(frameGeoV, hlMat);
          fv2.position.x = CELL_SIZE / 2 - 0.04;
          hlGroup.add(fh1, fh2, fv1, fv2);
          hlGroup.visible = false;
          boardGroup.add(hlGroup);
          legalHighlightMap.set(key, hlGroup);

          if (isBlocked) {
            const { group: debris, buoy } = buildFloodDebrisHazard(hazardTex, r + c);
            debris.position.set(x, 0.06, z);
            boardGroup.add(debris);
            hazardBuoys.push(buoy);
          } else if (rescueVal > 0) {
            const siteEntry = buildSurvivorRescueSite(rescueVal, maxAniso);
            siteEntry.group.position.set(x, 0.06, z);
            boardGroup.add(siteEntry.group);
            rescueSitesMap.set(key, siteEntry);
          }
        }
      }
    };

    const syncStateVisuals = () => {
      const { config: cfg, state: st, legalMoves: moves, recommendedMove: rec, interactive: isInter, gameOver: isOver } =
        propsRef.current;

      if (st.claimedSites.length > prevClaimedCount) {
        const newestKey = st.claimedSites[st.claimedSites.length - 1];
        const [nr, nc] = newestKey.split(',').map(Number);
        const w = gridToWorld(nr, nc, cfg.rows, cfg.cols);
        const siteVal = cfg.rescueSites.find((s) => s.r === nr && s.c === nc)?.value ?? 2;
        spawnBurst(w.x, w.z, siteVal >= 4 ? 0xfbbf24 : 0x34d399);
      }
      prevClaimedCount = st.claimedSites.length;

      // Trigger purely visual Safe-Haven drop-off flight when game ends
      if (isOver) {
        if (!dropOffTriggered) {
          dropOffTriggered = true;
          const endWorldA = gridToWorld(st.posA.r, st.posA.c, cfg.rows, cfg.cols);
          const endWorldB = gridToWorld(st.posB.r, st.posB.c, cfg.rows, cfg.cols);

          animA.fromX = animA.currX;
          animA.fromZ = animA.currZ;
          animA.toX = campA.dropX;
          animA.toZ = campA.dropZ;
          animA.progress = 0;
          animA.yaw = Math.atan2(campA.dropX - animA.currX, campA.dropZ - animA.currZ);

          animB.fromX = animB.currX;
          animB.fromZ = animB.currZ;
          animB.toX = campB.dropX;
          animB.toZ = campB.dropZ;
          animB.progress = 0;
          animB.yaw = Math.atan2(campB.dropX - animB.currX, campB.dropZ - animB.currZ);

          // Draw subtle glowing evacuation flight arcs from final grid cells to Safe-Haven camps
          disposeGroup(epilogueGroup);
          const addEvacArc = (fromX: number, fromZ: number, toX: number, toZ: number, colorHex: number) => {
            const midX = (fromX + toX) * 0.5;
            const midZ = (fromZ + toZ) * 0.5;
            const curve = new THREE.QuadraticBezierCurve3(
              new THREE.Vector3(fromX, 0.35, fromZ),
              new THREE.Vector3(midX, 2.55, midZ),
              new THREE.Vector3(toX, 0.42, toZ)
            );
            const arcMesh = new THREE.Mesh(
              new THREE.TubeGeometry(curve, 28, 0.042, 8, false),
              new THREE.MeshBasicMaterial({
                color: colorHex,
                transparent: true,
                opacity: 0.72,
              })
            );
            epilogueGroup.add(arcMesh);
          };
          addEvacArc(endWorldA.x, endWorldA.z, campA.dropX, campA.dropZ, 0xf59e0b);
          addEvacArc(endWorldB.x, endWorldB.z, campB.dropX, campB.dropZ, 0x0ea5e9);

          // Celebrate safely at both Safe-Haven camps (visible figure count mirrors score, up to 5)
          const showA = Math.min(5, st.scoreA);
          const showB = Math.min(5, st.scoreB);
          campA.survivorsGroup.visible = showA > 0;
          campA.survivorFigs.forEach((sv, idx) => {
            sv.fig.visible = idx < showA;
          });
          campB.survivorsGroup.visible = showB > 0;
          campB.survivorFigs.forEach((sv, idx) => {
            sv.fig.visible = idx < showB;
          });
          spawnBurst(campA.dropX, campA.dropZ, 0xf59e0b);
          spawnBurst(campB.dropX, campB.dropZ, 0x0ea5e9);
        }
      } else {
        if (dropOffTriggered) {
          dropOffTriggered = false;
          disposeGroup(epilogueGroup);
          campA.survivorsGroup.visible = false;
          campB.survivorsGroup.visible = false;
        }
        const targetA = gridToWorld(st.posA.r, st.posA.c, cfg.rows, cfg.cols);
        if (Math.hypot(targetA.x - animA.toX, targetA.z - animA.toZ) > 0.01) {
          animA.fromX = animA.currX;
          animA.fromZ = animA.currZ;
          animA.toX = targetA.x;
          animA.toZ = targetA.z;
          animA.progress = 0;
          animA.yaw = Math.atan2(animA.toX - animA.fromX, animA.toZ - animA.fromZ);
        }

        const targetB = gridToWorld(st.posB.r, st.posB.c, cfg.rows, cfg.cols);
        if (Math.hypot(targetB.x - animB.toX, targetB.z - animB.toZ) > 0.01) {
          animB.fromX = animB.currX;
          animB.fromZ = animB.currZ;
          animB.toX = targetB.x;
          animB.toZ = targetB.z;
          animB.progress = 0;
          animB.yaw = Math.atan2(animB.toX - animB.fromX, animB.toZ - animB.fromZ);
        }
      }

      rescueSitesMap.forEach((site, key) => {
        site.group.visible = !st.claimedSites.includes(key);
      });

      tileInlayMap.forEach((inlay, key) => {
        const owner = st.visitedBy[key];
        if (!owner) {
          inlay.visible = false;
        } else {
          inlay.visible = true;
          const mat = inlay.material as THREE.MeshBasicMaterial;
          const isA = owner === 'A' || owner === 'initA';
          mat.color.setHex(isA ? 0xf59e0b : 0x0ea5e9);
          mat.opacity = owner.startsWith('init') ? 0.16 : 0.28;
        }
      });

      const legalSet = new Set(moves.map((m) => coordKey(m.to)));
      const recKey = rec ? coordKey(rec) : null;
      const activeHex = st.currentPlayer === 'A' ? 0xfbbf24 : 0x38bdf8;
      legalHighlightMap.forEach((hl, key) => {
        const show = (isInter && legalSet.has(key)) || (!isInter && key === recKey);
        hl.visible = show;
        if (show) {
          const isRec = key === recKey;
          hl.traverse((ch) => {
            if ((ch as THREE.Mesh).isMesh) {
              const mat = (ch as THREE.Mesh).material as THREE.MeshBasicMaterial;
              mat.color.setHex(isRec ? 0x34d399 : activeHex);
              mat.opacity = isRec ? 1.0 : 0.58;
            }
          });
        }
      });

      if (rec && moves.some((m) => m.to.r === rec.r && m.to.c === rec.c)) {
        const w = gridToWorld(rec.r, rec.c, cfg.rows, cfg.cols);
        recBeaconGroup.position.set(w.x, 0.14, w.z);
        recBeaconGroup.visible = true;
      } else {
        recBeaconGroup.visible = false;
      }

      disposeGroup(trailsGroup);
      const buildTrail = (trail: Coord[], hex: number, yOffset: number) => {
        if (trail.length < 2) return;
        const pts = trail.map((p) => {
          const w = gridToWorld(p.r, p.c, cfg.rows, cfg.cols);
          return new THREE.Vector3(w.x, yOffset, w.z);
        });
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.18);
        const core = new THREE.Mesh(
          new THREE.TubeGeometry(curve, trail.length * 12, 0.056, 8, false),
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: hex,
            emissiveIntensity: 1.35,
            roughness: 0.2,
          })
        );
        const glow = new THREE.Mesh(
          new THREE.TubeGeometry(curve, trail.length * 12, 0.115, 8, false),
          new THREE.MeshBasicMaterial({
            color: hex,
            transparent: true,
            opacity: 0.26,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        trailsGroup.add(core, glow);
        pts.forEach((p) => {
          const node = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.14, 0.06, 12),
            new THREE.MeshStandardMaterial({
              color: hex,
              emissive: hex,
              emissiveIntensity: 1.1,
              roughness: 0.2,
            })
          );
          node.position.set(p.x, yOffset - 0.02, p.z);
          trailsGroup.add(node);
        });
      };
      buildTrail(st.trailA, 0xf59e0b, 0.15);
      buildTrail(st.trailB, 0x0ea5e9, 0.2);
    };

    const applyCameraPreset = (preset: CameraPreset) => {
      const { state: st, config: cfg } = propsRef.current;
      if (preset === 'isometric') {
        _camGoal.set(9.2, 8.4, 10.6);
        _camTarget.set(0, 0.35, 0);
      } else if (preset === 'topdown') {
        _camGoal.set(0, 15.8, 0.6);
        _camTarget.set(0, 0, 0);
      } else if (preset === 'low') {
        // 100% unobstructed low cinematic hero angle right over the floodwater valley
        _camGoal.set(8.6, 3.9, 8.6);
        _camTarget.set(0, 0.55, 0);
      } else if (preset === 'followA') {
        const w = gridToWorld(st.posA.r, st.posA.c, cfg.rows, cfg.cols);
        _camGoal.set(w.x + 4.4, 4.4, w.z + 4.8);
        _camTarget.set(w.x, 0.8, w.z);
      } else if (preset === 'followB') {
        const w = gridToWorld(st.posB.r, st.posB.c, cfg.rows, cfg.cols);
        _camGoal.set(w.x - 4.4, 4.4, w.z - 4.8);
        _camTarget.set(w.x, 0.8, w.z);
      }
      camTransitionActive = true;
    };

    const setAutoOrbit = (enabled: boolean) => {
      controls.autoRotate = !isSoftwareGl && enabled;
    };

    rebuildGrid();
    syncStateVisuals();
    applyAtmosphere(propsRef.current.atmosphere);
    applyCameraPreset(propsRef.current.cameraPreset);
    camera.position.copy(_camGoal);
    controls.target.copy(_camTarget);
    controls.update();
    camTransitionActive = false;

    sceneApiRef.current = { rebuildGrid, syncStateVisuals, applyCameraPreset, applyAtmosphere, setAutoOrbit };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverTime = 0;

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };
    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const coord = hits[0].object.userData.coord as Coord;
        propsRef.current.onCellHover?.(coord);
        const isLegal =
          propsRef.current.interactive &&
          propsRef.current.legalMoves.some((m) => m.to.r === coord.r && m.to.c === coord.c);
        renderer.domElement.style.cursor = isLegal ? 'pointer' : 'grab';
      } else {
        propsRef.current.onCellHover?.(null);
        renderer.domElement.style.cursor = 'grab';
      }
    };
    const handlePointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const coord = hits[0].object.userData.coord as Coord;
        propsRef.current.onCellClick(coord);
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      propsRef.current.onContextLost?.();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = Math.max(container.clientHeight || 520, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    let disposed = false;
    let frameId = 0;
    const clock = new THREE.Clock();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync?.(sync);
          return;
        }
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync?.(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const advanceDrone = (
      anim: typeof animA,
      drone: ReturnType<typeof buildRescueDrone>,
      dt: number,
      elapsed: number,
      phase: number
    ) => {
      let lift = 0;
      let pitch = 0;
      let roll = 0;
      if (anim.progress < 1) {
        anim.progress = Math.min(1, anim.progress + dt * 2.2);
        const eased = 1 - Math.pow(1 - anim.progress, 3);
        anim.currX = THREE.MathUtils.lerp(anim.fromX, anim.toX, eased);
        anim.currZ = THREE.MathUtils.lerp(anim.fromZ, anim.toZ, eased);
        lift = Math.sin(anim.progress * Math.PI) * 1.05;
        pitch = Math.sin(anim.progress * Math.PI) * 0.24;
        roll = Math.sin(anim.progress * Math.PI * 2) * 0.08;
      }

      const hoverY = 1.15 + Math.sin(elapsed * 2.3 + phase) * 0.065 + lift;
      drone.group.position.set(anim.currX, hoverY, anim.currZ);
      drone.group.rotation.y = THREE.MathUtils.damp(drone.group.rotation.y, anim.yaw, 6, dt);
      drone.group.rotation.x = THREE.MathUtils.damp(drone.group.rotation.x, pitch, 8, dt);
      drone.group.rotation.z = THREE.MathUtils.damp(drone.group.rotation.z, roll, 8, dt);

      drone.shadowMesh.position.set(anim.currX, 0.074, anim.currZ);
      const sScale = 1 + lift * 0.34;
      drone.shadowMesh.scale.set(sScale, sScale, 1);
      (drone.shadowMesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0.18, 0.56 - lift * 0.26);

      drone.rotors.forEach((r, idx) => {
        r.rotation.y += (idx % 2 === 0 ? 1 : -1) * dt * (anim.progress < 1 ? 40 : 24);
      });
    };

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // Gently drift floodwater texture
      waterTex.offset.x = elapsed * 0.018;
      waterTex.offset.y = Math.sin(elapsed * 0.15) * 0.04;

      // Bob outer floating rescue rafts & boats
      for (const fp of floatingProps) {
        fp.obj.position.y = fp.baseY + Math.sin(elapsed * 1.4 + fp.phase) * fp.amp;
        fp.obj.rotation.z = Math.sin(elapsed * 1.1 + fp.phase) * fp.tiltAmp;
      }

      // Bob hazard buoys
      hazardBuoys.forEach((b, idx) => {
        b.position.y = 0.28 + Math.sin(elapsed * 2.2 + idx * 1.5) * 0.04;
      });

      // Animate stranded survivors waving arms & SOS rings
      let sIdx = 0;
      rescueSitesMap.forEach((site) => {
        if (site.group.visible) {
          site.raftGroup.position.y = Math.sin(elapsed * 1.6 + sIdx) * 0.02;
          site.beaconRing.rotation.z = elapsed * 1.2 + sIdx;
          const pulse = (elapsed * 0.85 + sIdx * 0.3) % 1;
          const sc = 0.82 + pulse * 0.65;
          site.sosRing.scale.set(sc, sc, 1);
          (site.sosRing.material as THREE.MeshBasicMaterial).opacity = (1 - pulse) * 0.58;
          for (const sv of site.survivors) {
            const wave = Math.sin(elapsed * 5.2 + sv.phase) * 0.38;
            sv.armL.rotation.z = 0.55 + wave;
            sv.armR.rotation.z = -0.55 - wave;
          }
        }
        sIdx++;
      });

      advanceDrone(animA, droneA, dt, elapsed, 0);
      advanceDrone(animB, droneB, dt, elapsed, 2.2);

      if (recBeaconGroup.visible) {
        recChevron.position.y = 0.56 + Math.sin(elapsed * 4.2) * 0.14;
        recChevron.rotation.y = elapsed * 2.0;
      }

      for (let i = bursts.length - 1; i >= 0; i--) {
        const p = bursts[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          burstGroup.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          bursts.splice(i, 1);
          continue;
        }
        p.vy -= 5.8 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += dt * 6;
        p.mesh.rotation.y += dt * 5;
        const fade = 1 - p.life / p.maxLife;
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = fade;
        p.mesh.scale.setScalar(0.6 + fade * 0.8);
      }

      // Pulse Safe-Haven rings & animate celebrating villagers after drop-off
      if (dropOffTriggered) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.2);
        (campA.glowRing.material as THREE.MeshBasicMaterial).opacity = 0.35 + pulse * 0.45;
        (campB.glowRing.material as THREE.MeshBasicMaterial).opacity = 0.35 + pulse * 0.45;
        [campA, campB].forEach((camp) => {
          if (!camp.survivorsGroup.visible) return;
          camp.survivorFigs.forEach((sv) => {
            if (!sv.fig.visible) return;
            const hop = Math.abs(Math.sin(elapsed * 4.5 + sv.phase)) * 0.08;
            sv.fig.position.y = 0.2 + hop;
            const wave = Math.sin(elapsed * 5.8 + sv.phase) * 0.35;
            sv.armL.rotation.z = 0.65 + wave;
            sv.armR.rotation.z = -0.65 - wave;
          });
        });
      } else {
        (campA.glowRing.material as THREE.MeshBasicMaterial).opacity = 0.22;
        (campB.glowRing.material as THREE.MeshBasicMaterial).opacity = 0.22;
      }

      rainMotes.rotation.y = elapsed * 0.015;

      if (camTransitionActive) {
        camera.position.lerp(_camGoal, 1 - Math.exp(-5.5 * dt));
        controls.target.lerp(_camTarget, 1 - Math.exp(-5.5 * dt));
        _vecA.copy(camera.position).sub(_camGoal);
        _vecB.copy(controls.target).sub(_camTarget);
        if (_vecA.length() < 0.04 && _vecB.length() < 0.04) {
          camTransitionActive = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      disposeGroup(boardGroup);
      disposeGroup(trailsGroup);
      disposeGroup(burstGroup);
      disposeGroup(villageGroup);
      disposeGroup(epilogueGroup);
      disposeGroup(campA.group);
      disposeGroup(campB.group);
      hazardTex.dispose();
      waterTex.dispose();
      envRT.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    sceneApiRef.current?.rebuildGrid();
    sceneApiRef.current?.syncStateVisuals();
  }, [config]);

  useEffect(() => {
    sceneApiRef.current?.syncStateVisuals();
  }, [state, legalMoves, recommendedMove, interactive, gameOver]);

  useEffect(() => {
    sceneApiRef.current?.applyCameraPreset(cameraPreset);
  }, [cameraPreset]);

  useEffect(() => {
    sceneApiRef.current?.applyAtmosphere(atmosphere);
  }, [atmosphere]);

  useEffect(() => {
    sceneApiRef.current?.setAutoOrbit(autoOrbit);
  }, [autoOrbit]);

  if (webglFailed) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#0d141e] p-6">
        <div className="max-w-sm text-center space-y-2">
          <p className="text-sm font-semibold text-slate-200">3D Viewport Unavailable</p>
          <p className="text-xs text-slate-400">
            WebGL rendering could not start in this browser.
          </p>
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className="w-full h-full" />;
};
