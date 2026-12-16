import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  PARTS,
  getFaceRects,
  createFaceCanvas,
  canvasToNearestTexture,
} from './skinData.js';

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Determine whether an outer-layer pixel qualifies for Layer-3 double-stacked KT relief
 * (hair ornaments, bangs rim, sailor collar/bow, cuffs & boot trim) to create rich 3D depth.
 */
function isLayer3AccentPixel(r, g, b, faceName, px, py, faceW, faceH, partId) {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const maxC = Math.max(rf, gf, bf);
  const minC = Math.min(rf, gf, bf);
  const lum = 0.299 * rf + 0.587 * gf + 0.114 * bf;
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

  // Hair ornaments & bangs tips on Head
  if (partId === 'HEAD') {
    if (lum < 0.55 || sat > 0.38) return true;
    if (faceName === 'Front' && py >= 4 && py <= 6) return true;
    return false;
  }
  // Collar, chest bow, belt trim on Body
  if (partId === 'BODY') {
    if (lum < 0.36 || sat > 0.55) return true;
    return false;
  }
  // Cuffs, ribbons & boot rims on Arms / Legs
  if (lum < 0.32 || sat > 0.52) return true;
  if (py >= faceH - 3 && lum < 0.65) return true;
  return false;
}

/**
 * Build procedural micro-bevel bumpMap + edge AO canvas texture for a panel of (pw x ph) MC pixels,
 * giving matte-laminated KT board faces tactile pixel micro-relief and crisp corner bevels.
 */
function createPanelBumpTexture(pw, ph) {
  const cell = 16;
  const c = document.createElement('canvas');
  c.width = pw * cell;
  c.height = ph * cell;
  const ctx = c.getContext('2d');

  // Base height
  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle pillow/bevel per MC pixel cell
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const gx = x * cell;
      const gy = y * cell;
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(gx + 1, gy + 1, cell - 2, cell - 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(gx + 3, gy + 3, cell - 6, cell - 6);
    }
  }

  // Outer panel fold-crease bevel darkening along the perimeter
  ctx.strokeStyle = '#999999';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, c.width - 3, c.height - 3);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a face color canvas with subtle fold-seam AO shading along panel edges
 * so 3D boxes look crisp and dimensional even on light colors.
 */
function createShadedFaceCanvas(skinCanvas, innerRect, outerRect) {
  const raw = createFaceCanvas(skinCanvas, innerRect, outerRect, true);
  const scale = 8;
  const c = document.createElement('canvas');
  c.width = innerRect.w * scale;
  c.height = innerRect.h * scale;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(raw, 0, 0, c.width, c.height);

  // Subtle edge AO vignette along folded seams
  const gradTop = ctx.createLinearGradient(0, 0, 0, scale * 0.7);
  gradTop.addColorStop(0, 'rgba(15, 23, 42, 0.16)');
  gradTop.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = gradTop;
  ctx.fillRect(0, 0, c.width, scale * 0.7);

  const gradBot = ctx.createLinearGradient(0, c.height - scale * 0.7, 0, c.height);
  gradBot.addColorStop(0, 'rgba(15, 23, 42, 0)');
  gradBot.addColorStop(1, 'rgba(15, 23, 42, 0.18)');
  ctx.fillStyle = gradBot;
  ctx.fillRect(0, c.height - scale * 0.7, c.width, scale * 0.7);

  const gradL = ctx.createLinearGradient(0, 0, scale * 0.6, 0);
  gradL.addColorStop(0, 'rgba(15, 23, 42, 0.14)');
  gradL.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = gradL;
  ctx.fillRect(0, 0, scale * 0.6, c.height);

  const gradR = ctx.createLinearGradient(c.width - scale * 0.6, 0, c.width, 0);
  gradR.addColorStop(0, 'rgba(15, 23, 42, 0)');
  gradR.addColorStop(1, 'rgba(15, 23, 42, 0.14)');
  ctx.fillStyle = gradR;
  ctx.fillRect(c.width - scale * 0.6, 0, scale * 0.6, c.height);

  return c;
}

/**
 * Build merged voxel-relief BufferGeometry for an outer-layer face.
 * Supports:
 *   - Layer 2 (base relief thickness = reliefThick, sits at z in [0, reliefThick])
 *   - Layer 3 (extra accent relief = accentThick, sits at z in [reliefThick, reliefThick + accentThick])
 */
function buildOuterFaceReliefMeshes(skinCanvas, outerRect, faceW, faceH, reliefThick, accentThick, partId, faceName) {
  const fc = createFaceCanvas(skinCanvas, outerRect, null, false);
  const ctx = fc.getContext('2d');
  const data = ctx.getImageData(0, 0, faceW, faceH).data;

  const tempGeo = new THREE.BoxGeometry(1, 1, 1);
  const posAttr = tempGeo.attributes.position;
  const normAttr = tempGeo.attributes.normal;
  const idxAttr = tempGeo.index;

  const buildLayer = (filterFn, zBase, layerThick, expandXY) => {
    const positions = [];
    const normals = [];
    const colors = [];
    const indices = [];
    let vertOffset = 0;

    for (let py = 0; py < faceH; py++) {
      for (let px = 0; px < faceW; px++) {
        const i = (py * faceW + px) * 4;
        const a = data[i + 3];
        if (a < 20) continue;

        const rByte = data[i];
        const gByte = data[i + 1];
        const bByte = data[i + 2];
        if (!filterFn(rByte, gByte, bByte, px, py)) continue;

        const r = Math.pow(rByte / 255, 2.2);
        const g = Math.pow(gByte / 255, 2.2);
        const b = Math.pow(bByte / 255, 2.2);

        const cx = -faceW / 2 + px + 0.5;
        const cy = faceH / 2 - py - 0.5;
        const cz = zBase + layerThick / 2;

        for (let v = 0; v < posAttr.count; v++) {
          const vx = posAttr.getX(v) * expandXY + cx;
          const vy = posAttr.getY(v) * expandXY + cy;
          const vz = posAttr.getZ(v) * layerThick + cz;
          const nx = normAttr.getX(v);
          const ny = normAttr.getY(v);
          const nz = normAttr.getZ(v);

          positions.push(vx, vy, vz);
          normals.push(nx, ny, nz);

          if (nz > 0.5) {
            colors.push(r, g, b);
          } else {
            // Crisp snow-white KT foam core along cut vertical walls (slight tint for contrast)
            colors.push(lerp(0.95, r, 0.16), lerp(0.96, g, 0.16), lerp(0.99, b, 0.16));
          }
        }

        for (let k = 0; k < idxAttr.count; k++) {
          indices.push(vertOffset + idxAttr.getX(k));
        }
        vertOffset += posAttr.count;
      }
    }

    if (vertOffset === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.05,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const layer2 = buildLayer(() => true, 0, reliefThick, 1.004);
  const layer3 = accentThick > 0
    ? buildLayer(
        (r, g, b, px, py) => isLayer3AccentPixel(r, g, b, faceName, px, py, faceW, faceH, partId),
        reliefThick,
        accentThick,
        0.96
      )
    : null;

  tempGeo.dispose();
  return { layer2, layer3 };
}

function createKTPanel(panelW, panelH, thick, faceCanvas, bumpTex, foamMat, backMat) {
  const geo = new THREE.BoxGeometry(panelW, panelH, thick);
  const tex = canvasToNearestTexture(faceCanvas);
  const frontMat = new THREE.MeshStandardMaterial({
    map: tex,
    bumpMap: bumpTex,
    bumpScale: 0.055,
    roughness: 0.46,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(geo, [foamMat, foamMat, foamMat, foamMat, frontMat, backMat]);
  mesh.position.set(0, 0, -thick / 2);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, tex, frontMat, bumpTex };
}

function createGlueTab(length, depth, thick, mat) {
  const shape = new THREE.Shape();
  const inset = Math.min(0.45, length * 0.18);
  shape.moveTo(-length / 2, 0);
  shape.lineTo(length / 2, 0);
  shape.lineTo(length / 2 - inset, depth);
  shape.lineTo(-length / 2 + inset, depth);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thick * 0.5,
    bevelEnabled: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = -thick * 0.55;
  return mesh;
}

function createCuttingMatTexture() {
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = 1200;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#112224';
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = 'rgba(110, 231, 183, 0.10)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= c.width; x += 25) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, c.height); ctx.stroke();
  }
  for (let y = 0; y <= c.height; y += 25) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(c.width, y); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(110, 231, 183, 0.28)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= c.width; x += 100) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, c.height); ctx.stroke();
  }
  for (let y = 0; y <= c.height; y += 100) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(c.width, y); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, c.width - 40, c.height - 40);

  ctx.fillStyle = 'rgba(167, 243, 208, 0.55)';
  ctx.font = 'bold 24px Consolas, monospace';
  ctx.fillText('A0 CUTTING MAT · 120 × 90 CM · KT BOARD FABRICATION BENCH', 42, 54);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createStandPlaqueTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
  ctx.fillStyle = '#e0f2fe';
  ctx.font = 'bold 42px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MOON · KT 3D EDITION', c.width / 2, 78);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class KTBoardScene {
  constructor(canvas, skinCanvas, options = {}) {
    this.canvas = canvas;
    this.skinCanvas = skinCanvas;
    this.pxCm = options.pxCm ?? 1.5;
    this.boardThickMm = options.boardThickMm ?? 5;
    this.outerMode = options.outerMode ?? 'relief'; // 'relief' | 'merged' | 'inner'
    this.reliefDepth = options.reliefDepth ?? 'sculpted'; // 'sculpted' | 'standard'
    this.showGuides = options.showGuides ?? true;
    this.showTabs = options.showTabs ?? true;
    this.poseEnabled = options.poseEnabled ?? true;
    this.explodeEnabled = false;
    this.selectedPartId = null;
    this.cameraMode = 'auto';

    this.progress = 0;
    this.clock = new THREE.Clock();
    this.partRigMap = new Map();
    this.disposables = [];

    this._initRenderer();
    this._initLightingAndMat();
    this._buildCutterHead();
    this.rebuildModel();
    this._animate();
  }

  _initRenderer() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#080d1a');
    this.scene.fog = new THREE.Fog('#080d1a', 150, 310);

    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.2, 600);
    this.camera.position.set(0, 74, 62);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, 2, 0);
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.controls.addEventListener('start', () => {
      if (this.cameraMode === 'auto') {
        this.cameraMode = 'manual';
        this.onCameraModeChange?.('manual');
      }
    });
  }

  _initLightingAndMat() {
    const hemi = new THREE.HemisphereLight('#e0f2fe', '#0f172a', 0.85);
    this.scene.add(hemi);

    // Broad workbench shadow light
    this.benchLight = new THREE.DirectionalLight('#fff8f0', 1.1);
    this.benchLight.position.set(36, 86, 48);
    this.benchLight.castShadow = true;
    this.benchLight.shadow.mapSize.set(2048, 2048);
    this.benchLight.shadow.camera.near = 10;
    this.benchLight.shadow.camera.far = 220;
    const d = 68;
    this.benchLight.shadow.camera.left = -d;
    this.benchLight.shadow.camera.right = d;
    this.benchLight.shadow.camera.top = d;
    this.benchLight.shadow.camera.bottom = -d;
    this.benchLight.shadow.bias = -0.0004;
    this.scene.add(this.benchLight);

    // High-resolution close-up relief shadow light (creates crisp 3D drop shadows from every KT relief piece!)
    this.sculptLight = new THREE.DirectionalLight('#ffffff', 1.15);
    this.sculptLight.position.set(18, 34, 24);
    this.sculptLight.target.position.set(0, 16, 0);
    this.sculptLight.castShadow = true;
    this.sculptLight.shadow.mapSize.set(2048, 2048);
    this.sculptLight.shadow.camera.near = 4;
    this.sculptLight.shadow.camera.far = 90;
    const sd = 24;
    this.sculptLight.shadow.camera.left = -sd;
    this.sculptLight.shadow.camera.right = sd;
    this.sculptLight.shadow.camera.top = sd;
    this.sculptLight.shadow.camera.bottom = -sd;
    this.sculptLight.shadow.bias = -0.00018;
    this.sculptLight.shadow.normalBias = 0.025;
    this.scene.add(this.sculptLight);
    this.scene.add(this.sculptLight.target);

    // Cool cyan rim light for sculpted edge separation
    const rim = new THREE.DirectionalLight('#38bdf8', 0.85);
    rim.position.set(-34, 32, -32);
    this.scene.add(rim);

    // Warm under-rim kick light
    const kick = new THREE.DirectionalLight('#f472b6', 0.35);
    kick.position.set(26, 10, -28);
    this.scene.add(kick);

    // Workbench cutting mat
    const matTex = createCuttingMatTexture();
    const matGeo = new THREE.PlaneGeometry(132, 98);
    const matMat = new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.cuttingMat = new THREE.Mesh(matGeo, matMat);
    this.cuttingMat.rotation.x = -Math.PI / 2;
    this.cuttingMat.position.y = -0.02;
    this.cuttingMat.receiveShadow = true;
    this.scene.add(this.cuttingMat);

    const deskGeo = new THREE.BoxGeometry(142, 3, 108);
    const deskMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.9 });
    const desk = new THREE.Mesh(deskGeo, deskMat);
    desk.position.y = -1.55;
    desk.receiveShadow = true;
    this.scene.add(desk);
  }

  _buildCutterHead() {
    this.cutterGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.25, 5.5, 16),
      new THREE.MeshStandardMaterial({ color: '#ef4444', metalness: 0.4, roughness: 0.3 })
    );
    body.position.y = 3.2;
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 1.1, 12),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.85, roughness: 0.2 })
    );
    tip.rotation.x = Math.PI;
    tip.position.y = 0.55;

    this.cutterLaser = new THREE.Mesh(
      new THREE.SphereGeometry(0.38, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#38bdf8' })
    );
    this.cutterLaser.position.y = 0.15;

    this.cutterLight = new THREE.PointLight('#38bdf8', 2.5, 14);
    this.cutterLight.position.y = 1.0;

    this.cutterGroup.add(body, tip, this.cutterLaser, this.cutterLight);
    this.cutterGroup.visible = false;
    this.scene.add(this.cutterGroup);
  }

  _clearModel() {
    if (this.modelRoot) {
      this.scene.remove(this.modelRoot);
    }
    for (const item of this.disposables) {
      item.dispose?.();
    }
    this.disposables = [];
    this.partRigMap.clear();
  }

  rebuildModel() {
    this._clearModel();
    this.modelRoot = new THREE.Group();
    this.scene.add(this.modelRoot);

    const t = Math.max(0.16, this.boardThickMm / (this.pxCm * 10));
    this.boardThickUnits = t;

    const isSculpted = this.reliefDepth === 'sculpted';
    const reliefThick = isSculpted ? t * 1.15 : t * 0.72;
    const accentThick = isSculpted ? t * 0.85 : 0;

    const foamMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.82 });
    const backMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.9 });
    const tabMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.82 });
    const scrapTopMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.72 });
    const dowelMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.55, metalness: 0.2 });
    const cutLineMat = new THREE.LineBasicMaterial({ color: '#ef4444' });
    const foldLineMat = new THREE.LineBasicMaterial({ color: '#3b82f6' });
    this.foldLineMat = foldLineMat;
    this.disposables.push(foamMat, backMat, tabMat, scrapTopMat, dowelMat, cutLineMat, foldLineMat);

    // Master Sheet 1 border frame
    const sheetW = 80;
    const sheetH = 60;
    this.masterSheetOrigin = { x: -sheetW / 2, z: -sheetH / 2 };

    this.outerFrameGroup = new THREE.Group();
    const borderThick = 2.4;
    const frameBars = [
      { w: sheetW + borderThick * 2, h: borderThick, x: 0, z: -sheetH / 2 - borderThick / 2 },
      { w: sheetW + borderThick * 2, h: borderThick, x: 0, z: sheetH / 2 + borderThick / 2 },
      { w: borderThick, h: sheetH, x: -sheetW / 2 - borderThick / 2, z: 0 },
      { w: borderThick, h: sheetH, x: sheetW / 2 + borderThick / 2, z: 0 },
    ];
    for (const fb of frameBars) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(fb.w, t, fb.h),
        [foamMat, foamMat, scrapTopMat, backMat, foamMat, foamMat]
      );
      m.position.set(fb.x, t / 2, fb.z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.outerFrameGroup.add(m);
      this.disposables.push(m.geometry);
    }
    this.modelRoot.add(this.outerFrameGroup);

    // Sheet 2 tray
    this.sheet2Group = new THREE.Group();
    const s2Tray = new THREE.Mesh(
      new THREE.BoxGeometry(28, t * 0.85, 52),
      [foamMat, foamMat, scrapTopMat, backMat, foamMat, foamMat]
    );
    s2Tray.position.set(52, t * 0.425, 0);
    s2Tray.receiveShadow = true;
    this.sheet2Group.add(s2Tray);
    this.disposables.push(s2Tray.geometry);
    this.modelRoot.add(this.sheet2Group);

    // Custom Dual-Layer KT Display Pedestal (appears smoothly in Stage 5 under feet)
    this.standGroup = new THREE.Group();
    const basePlinthMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65, metalness: 0.12 });
    const baseTopMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.5, metalness: 0.15 });
    const plaqueTex = createStandPlaqueTexture();
    const plaqueMat = new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.4 });
    const plinth1 = new THREE.Mesh(new THREE.BoxGeometry(20, t * 1.4, 14), [foamMat, foamMat, baseTopMat, backMat, foamMat, foamMat]);
    plinth1.position.y = -t * 0.7;
    plinth1.receiveShadow = true;
    plinth1.castShadow = true;
    const plinth2 = new THREE.Mesh(new THREE.BoxGeometry(23, t * 1.2, 17), [foamMat, foamMat, basePlinthMat, backMat, foamMat, foamMat]);
    plinth2.position.y = -t * 2.0;
    plinth2.receiveShadow = true;
    plinth2.castShadow = true;
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(11, 2.75, t * 0.8), [foamMat, foamMat, foamMat, foamMat, plaqueMat, foamMat]);
    plaque.position.set(0, 0.25, 7.3);
    plaque.rotation.x = -0.35;
    plaque.castShadow = true;
    this.standGroup.add(plinth1, plinth2, plaque);
    this.disposables.push(plinth1.geometry, plinth2.geometry, plaque.geometry, basePlinthMat, baseTopMat, plaqueTex, plaqueMat);
    this.modelRoot.add(this.standGroup);

    // Anatomical Joint Dowels (Neck, Left/Right Shoulder, Left/Right Hip pins)
    this.jointsGroup = new THREE.Group();
    const jointSpecs = [
      { x: 0, y: 24, z: 0, rx: 0, rz: 0, r: 1.0, len: 2.8 },       // Neck dowel
      { x: -4.0, y: 21, z: 0, rx: 0, rz: Math.PI / 2, r: 0.7, len: 2.2 }, // R shoulder dowel
      { x: 4.0, y: 21, z: 0, rx: 0, rz: Math.PI / 2, r: 0.7, len: 2.2 },  // L shoulder dowel
      { x: -2.0, y: 12, z: 0, rx: 0, rz: 0, r: 0.8, len: 2.4 },   // R hip dowel
      { x: 2.0, y: 12, z: 0, rx: 0, rz: 0, r: 0.8, len: 2.4 },    // L hip dowel
    ];
    for (const js of jointSpecs) {
      const dm = new THREE.Mesh(new THREE.CylinderGeometry(js.r, js.r, js.len, 12), dowelMat);
      dm.position.set(js.x, js.y, js.z);
      dm.rotation.set(js.rx, 0, js.rz);
      dm.castShadow = true;
      this.jointsGroup.add(dm);
      this.disposables.push(dm.geometry);
    }
    this.modelRoot.add(this.jointsGroup);

    const mergeOuter = this.outerMode === 'merged';
    const reliefOuter = this.outerMode === 'relief';

    for (const part of PARTS) {
      const { w, h, d } = part;

      const sheetFrontX = this.masterSheetOrigin.x + part.sheetPx.x + d + w / 2;
      const sheetFrontZ = this.masterSheetOrigin.z + part.sheetPx.y + d + h / 2;

      const partGroup = new THREE.Group();
      partGroup.position.set(sheetFrontX, t, sheetFrontZ);
      this.modelRoot.add(partGroup);

      const netRoot = new THREE.Group();
      netRoot.rotation.x = -Math.PI / 2;
      partGroup.add(netRoot);

      const innerRects = getFaceRects(part.inner.u, part.inner.v, w, h, d);
      const outerRects = getFaceRects(part.outer.u, part.outer.v, w, h, d);

      const faceConfigs = {
        Front:  { fw: w, fh: h },
        Right:  { fw: d, fh: h },
        Left:   { fw: d, fh: h },
        Back:   { fw: w, fh: h },
        Top:    { fw: w, fh: d },
        Bottom: { fw: w, fh: d },
      };

      const panels = {};
      const reliefMeshes = [];

      for (const [fname, cfg] of Object.entries(faceConfigs)) {
        const fc = createShadedFaceCanvas(
          this.skinCanvas,
          innerRects[fname],
          mergeOuter ? outerRects[fname] : null
        );
        const bumpTex = createPanelBumpTexture(cfg.fw, cfg.fh);
        const panel = createKTPanel(cfg.fw, cfg.fh, t, fc, bumpTex, foamMat, backMat);
        this.disposables.push(panel.mesh.geometry, panel.tex, panel.frontMat, bumpTex);

        let reliefObj = null;
        if (reliefOuter) {
          const { layer2, layer3 } = buildOuterFaceReliefMeshes(
            this.skinCanvas,
            outerRects[fname],
            cfg.fw,
            cfg.fh,
            reliefThick,
            accentThick,
            part.id,
            fname
          );
          if (layer2) {
            this.disposables.push(layer2.geometry, layer2.material);
            if (layer3) this.disposables.push(layer3.geometry, layer3.material);
            reliefObj = {
              layer2,
              layer3,
              sheetPos: new THREE.Vector3(
                52 + (Math.random() - 0.5) * 14,
                t * 0.9,
                (Math.random() - 0.5) * 38
              ),
            };
            reliefMeshes.push(reliefObj);
          }
        }
        panels[fname] = { ...panel, cfg, reliefObj };
      }

      netRoot.add(panels.Front.mesh);
      const attachRelief = (parentPivot, offsetX, offsetY, rObj) => {
        if (!rObj) return;
        rObj.layer2.position.set(offsetX, offsetY, 0);
        parentPivot.add(rObj.layer2);
        if (rObj.layer3) {
          rObj.layer3.position.set(offsetX, offsetY, 0);
          parentPivot.add(rObj.layer3);
        }
      };
      attachRelief(netRoot, 0, 0, panels.Front.reliefObj);

      const pivotRight = new THREE.Group();
      pivotRight.position.set(-w / 2, 0, 0);
      panels.Right.mesh.position.set(-d / 2, 0, -t / 2);
      pivotRight.add(panels.Right.mesh);
      attachRelief(pivotRight, -d / 2, 0, panels.Right.reliefObj);
      netRoot.add(pivotRight);

      const pivotLeft = new THREE.Group();
      pivotLeft.position.set(w / 2, 0, 0);
      panels.Left.mesh.position.set(d / 2, 0, -t / 2);
      pivotLeft.add(panels.Left.mesh);
      attachRelief(pivotLeft, d / 2, 0, panels.Left.reliefObj);
      netRoot.add(pivotLeft);

      const pivotBack = new THREE.Group();
      pivotBack.position.set(d, 0, 0);
      panels.Back.mesh.position.set(w / 2, 0, -t / 2);
      pivotBack.add(panels.Back.mesh);
      attachRelief(pivotBack, w / 2, 0, panels.Back.reliefObj);
      pivotLeft.add(pivotBack);

      const pivotTop = new THREE.Group();
      pivotTop.position.set(0, h / 2, 0);
      panels.Top.mesh.position.set(0, d / 2, -t / 2);
      pivotTop.add(panels.Top.mesh);
      attachRelief(pivotTop, 0, d / 2, panels.Top.reliefObj);
      netRoot.add(pivotTop);

      const pivotBottom = new THREE.Group();
      pivotBottom.position.set(0, -h / 2, 0);
      panels.Bottom.mesh.position.set(0, -d / 2, -t / 2);
      pivotBottom.add(panels.Bottom.mesh);
      attachRelief(pivotBottom, 0, -d / 2, panels.Bottom.reliefObj);
      netRoot.add(pivotBottom);

      // Glue tabs
      const tabDepth = 0.85;
      const tabPivots = [];
      const addTab = (parent, x, y, rotZ, len, axis, sign) => {
        const tp = new THREE.Group();
        tp.position.set(x, y, 0);
        const tabMesh = createGlueTab(len, tabDepth, t, tabMat);
        tabMesh.rotation.z = rotZ;
        tp.add(tabMesh);
        this.disposables.push(tabMesh.geometry);
        parent.add(tp);
        tabPivots.push({ tp, axis, sign });
        return tp;
      };
      addTab(pivotTop, 0, d, 0, w, 'x', 1);
      addTab(pivotTop, -w / 2, d / 2, Math.PI / 2, d, 'y', -1);
      addTab(pivotTop, w / 2, d / 2, -Math.PI / 2, d, 'y', 1);
      addTab(pivotBottom, 0, -d, Math.PI, w, 'x', -1);
      addTab(pivotBottom, -w / 2, -d / 2, Math.PI / 2, d, 'y', -1);
      addTab(pivotBottom, w / 2, -d / 2, -Math.PI / 2, d, 'y', 1);
      addTab(pivotBack, w, 0, -Math.PI / 2, h, 'y', 1);

      // Red cutting perimeter & Blue V-groove fold lines
      const guideGroup = new THREE.Group();
      const perimPts = [
        new THREE.Vector3(-w / 2, h / 2 + d, 0.04),
        new THREE.Vector3(w / 2, h / 2 + d, 0.04),
        new THREE.Vector3(w / 2, h / 2, 0.04),
        new THREE.Vector3(w / 2 + d + w, h / 2, 0.04),
        new THREE.Vector3(w / 2 + d + w, -h / 2, 0.04),
        new THREE.Vector3(w / 2, -h / 2, 0.04),
        new THREE.Vector3(w / 2, -h / 2 - d, 0.04),
        new THREE.Vector3(-w / 2, -h / 2 - d, 0.04),
        new THREE.Vector3(-w / 2, -h / 2, 0.04),
        new THREE.Vector3(-w / 2 - d, -h / 2, 0.04),
        new THREE.Vector3(-w / 2 - d, h / 2, 0.04),
        new THREE.Vector3(-w / 2, h / 2, 0.04),
      ];
      const cutLoop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(perimPts), cutLineMat);
      this.disposables.push(cutLoop.geometry);
      guideGroup.add(cutLoop);

      const foldGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-w / 2, -h / 2, 0.05), new THREE.Vector3(-w / 2, h / 2, 0.05),
        new THREE.Vector3(w / 2, -h / 2, 0.05),  new THREE.Vector3(w / 2, h / 2, 0.05),
        new THREE.Vector3(w / 2 + d, -h / 2, 0.05), new THREE.Vector3(w / 2 + d, h / 2, 0.05),
        new THREE.Vector3(-w / 2, h / 2, 0.05),  new THREE.Vector3(w / 2, h / 2, 0.05),
        new THREE.Vector3(-w / 2, -h / 2, 0.05), new THREE.Vector3(w / 2, -h / 2, 0.05),
      ]);
      const foldLines = new THREE.LineSegments(foldGeo, foldLineMat);
      this.disposables.push(foldGeo);
      guideGroup.add(foldLines);
      netRoot.add(guideGroup);

      // Scrap waste matrix
      const scrapGroup = new THREE.Group();
      const pad = 1.4;
      const scrapConfigs = [
        { sw: d + pad, sh: d + pad, x: -w / 2 - (d + pad) / 2, y: h / 2 + (d + pad) / 2 },
        { sw: d + w + pad, sh: d + pad, x: w / 2 + (d + w + pad) / 2, y: h / 2 + (d + pad) / 2 },
        { sw: d + pad, sh: d + pad, x: -w / 2 - (d + pad) / 2, y: -h / 2 - (d + pad) / 2 },
        { sw: d + w + pad, sh: d + pad, x: w / 2 + (d + w + pad) / 2, y: -h / 2 - (d + pad) / 2 },
        { sw: pad, sh: h, x: -w / 2 - d - pad / 2, y: 0 },
        { sw: pad, sh: h, x: w / 2 + d + w + pad / 2, y: 0 },
      ];
      const scrapPieces = [];
      for (const sc of scrapConfigs) {
        const sm = new THREE.Mesh(
          new THREE.BoxGeometry(sc.sw, sc.sh, t),
          [foamMat, foamMat, foamMat, foamMat, scrapTopMat, backMat]
        );
        sm.position.set(sc.x, sc.y, -t / 2);
        sm.castShadow = true;
        sm.receiveShadow = true;
        this.disposables.push(sm.geometry);
        scrapGroup.add(sm);
        scrapPieces.push({
          mesh: sm,
          baseX: sc.x,
          baseY: sc.y,
          dirX: Math.sign(sc.x) || 1,
          dirY: Math.sign(sc.y) || 1,
        });
      }
      netRoot.add(scrapGroup);

      // Sheet 2 static placeholders
      const sheet2Placeholders = [];
      for (const rm of reliefMeshes) {
        const clone = new THREE.Mesh(rm.layer2.geometry, rm.layer2.material);
        clone.position.copy(rm.sheetPos);
        clone.rotation.x = -Math.PI / 2;
        this.sheet2Group.add(clone);
        sheet2Placeholders.push({ clone, targetObj: rm });
      }

      this.partRigMap.set(part.id, {
        part,
        partGroup,
        netRoot,
        sheetFrontPos: new THREE.Vector3(sheetFrontX, t, sheetFrontZ),
        splitFrontPos: new THREE.Vector3(part.splitPos.x, t, part.splitPos.z),
        pivots: { pivotRight, pivotLeft, pivotBack, pivotTop, pivotBottom },
        tabPivots,
        guideGroup,
        scrapGroup,
        scrapPieces,
        reliefMeshes,
        sheet2Placeholders,
        perimPts,
      });
    }

    this.setProgress(this.progress);
  }

  setParams({ pxCm, boardThickMm, outerMode, reliefDepth, showGuides, showTabs, poseEnabled, explodeEnabled }) {
    let needRebuild = false;
    if (pxCm !== undefined && pxCm !== this.pxCm) { this.pxCm = pxCm; needRebuild = true; }
    if (boardThickMm !== undefined && boardThickMm !== this.boardThickMm) { this.boardThickMm = boardThickMm; needRebuild = true; }
    if (outerMode !== undefined && outerMode !== this.outerMode) { this.outerMode = outerMode; needRebuild = true; }
    if (reliefDepth !== undefined && reliefDepth !== this.reliefDepth) { this.reliefDepth = reliefDepth; needRebuild = true; }
    if (showGuides !== undefined) this.showGuides = showGuides;
    if (showTabs !== undefined) this.showTabs = showTabs;
    if (poseEnabled !== undefined) this.poseEnabled = poseEnabled;
    if (explodeEnabled !== undefined) this.explodeEnabled = explodeEnabled;

    if (needRebuild) {
      this.rebuildModel();
    } else {
      this.setProgress(this.progress);
    }
  }

  setCameraPreset(mode) {
    this.cameraMode = mode;
    if (mode === 'top') {
      this._camTargetGoal = new THREE.Vector3(0, 0, 0);
      this._camPosGoal = new THREE.Vector3(0, 102, 12);
    } else if (mode === 'iso') {
      this._camTargetGoal = new THREE.Vector3(0, 14, 0);
      this._camPosGoal = new THREE.Vector3(34, 34, 42);
    } else if (mode === 'front') {
      this._camTargetGoal = new THREE.Vector3(0, 16, 0);
      this._camPosGoal = new THREE.Vector3(0, 20, 48);
    } else if (mode === 'back') {
      this._camTargetGoal = new THREE.Vector3(0, 16, 0);
      this._camPosGoal = new THREE.Vector3(0, 22, -48);
    }
  }

  focusPart(partId) {
    this.selectedPartId = this.selectedPartId === partId ? null : partId;
    if (!this.selectedPartId) {
      this.setCameraPreset('auto');
      return;
    }
    const rig = this.partRigMap.get(partId);
    if (!rig) return;
    this.cameraMode = 'focus';
    const wp = new THREE.Vector3();
    rig.partGroup.getWorldPosition(wp);
    this._camTargetGoal = wp.clone();
    this._camPosGoal = wp.clone().add(new THREE.Vector3(14, 18, 22));
  }

  setProgress(p) {
    this.progress = clamp01(p);
    const t = this.boardThickUnits;

    const splitT = smoothstep(0.16, 0.34, this.progress);
    const weedT = smoothstep(0.45, 0.56, this.progress);
    const foldT = smoothstep(0.56, 0.74, this.progress);
    const relief2T = smoothstep(0.71, 0.80, this.progress);
    const relief3T = smoothstep(0.77, 0.86, this.progress);
    const asmT = smoothstep(0.79, 0.98, this.progress);

    const frameOut = smoothstep(0.14, 0.24, this.progress);
    this.outerFrameGroup.visible = frameOut < 0.99;
    this.outerFrameGroup.position.y = frameOut * 10;
    this.outerFrameGroup.scale.setScalar(1 + frameOut * 0.08);

    const s2Vis = this.outerMode === 'relief' && this.progress < 0.88;
    this.sheet2Group.visible = s2Vis;
    if (s2Vis) {
      const s2Out = smoothstep(0.78, 0.88, this.progress);
      this.sheet2Group.position.x = s2Out * 28;
    }

    // Stand plinth & joint dowels appear smoothly in Stage 5
    const standFade = smoothstep(0.82, 0.98, this.progress);
    this.standGroup.visible = standFade > 0.02;
    this.standGroup.position.y = (1 - standFade) * -4.0;
    this.standGroup.scale.setScalar(lerp(0.7, 1.0, standFade));

    const jointsFade = smoothstep(0.84, 0.96, this.progress);
    this.jointsGroup.visible = jointsFade > 0.05 && (this.explodeEnabled || jointsFade < 0.98);
    this.jointsGroup.scale.setScalar(jointsFade);

    // Animated cutter head
    if (this.progress >= 0.34 && this.progress <= 0.49) {
      this.cutterGroup.visible = true;
      const partIds = PARTS.map(pt => pt.id);
      const localCut = clamp01((this.progress - 0.34) / 0.14);
      const idxF = localCut * partIds.length;
      const idx = Math.min(partIds.length - 1, Math.floor(idxF));
      const sub = idxF - idx;
      const rig = this.partRigMap.get(partIds[idx]);
      if (rig) {
        const pts = rig.perimPts;
        const segF = sub * pts.length;
        const segI = Math.floor(segF) % pts.length;
        const segNext = (segI + 1) % pts.length;
        const segSub = segF - Math.floor(segF);
        const lp = new THREE.Vector3().lerpVectors(pts[segI], pts[segNext], segSub);
        this.cutterGroup.position.set(
          rig.splitFrontPos.x + lp.x,
          t + 0.05,
          rig.splitFrontPos.z - lp.y
        );
      }
    } else {
      this.cutterGroup.visible = false;
    }

    const vGlow = Math.sin(clamp01((this.progress - 0.50) / 0.08) * Math.PI);
    this.foldLineMat.color.setRGB(
      lerp(0.23, 0.25, vGlow),
      lerp(0.51, 0.95, vGlow),
      lerp(0.96, 1.0, vGlow)
    );

    const explodeScale = this.explodeEnabled ? 1.42 : 1.0;

    let partIndex = 0;
    for (const [partId, rig] of this.partRigMap.entries()) {
      const { part, partGroup, netRoot, pivots, tabPivots, guideGroup, scrapGroup, scrapPieces } = rig;
      const { d } = part;

      guideGroup.visible = this.showGuides && foldT < 0.95;
      for (const tb of tabPivots) {
        tb.tp.visible = this.showTabs && foldT < 0.98;
      }

      const localWeed = clamp01((weedT - partIndex * 0.04) / 0.75);
      scrapGroup.visible = localWeed < 0.98;
      if (scrapGroup.visible) {
        for (const sp of scrapPieces) {
          sp.mesh.position.x = sp.baseX + sp.dirX * localWeed * 6;
          sp.mesh.position.y = sp.baseY + sp.dirY * localWeed * 6;
          sp.mesh.position.z = -t / 2 + localWeed * 10;
          sp.mesh.rotation.x = localWeed * 0.45 * sp.dirY;
          sp.mesh.rotation.y = -localWeed * 0.35 * sp.dirX;
        }
      }

      const fTabs = smoothstep(0.00, 0.28, foldT);
      const fSides = smoothstep(0.10, 0.60, foldT);
      const fBack = smoothstep(0.40, 0.80, foldT);
      const fLids = smoothstep(0.55, 1.00, foldT);

      pivots.pivotRight.rotation.y = -fSides * (Math.PI / 2);
      pivots.pivotLeft.rotation.y = fSides * (Math.PI / 2);
      pivots.pivotBack.rotation.y = fBack * (Math.PI / 2);
      pivots.pivotTop.rotation.x = -fLids * (Math.PI / 2);
      pivots.pivotBottom.rotation.x = fLids * (Math.PI / 2);

      for (const tb of tabPivots) {
        if (tb.axis === 'x') tb.tp.rotation.x = tb.sign * fTabs * (Math.PI / 2);
        else tb.tp.rotation.y = tb.sign * fTabs * (Math.PI / 2);
      }

      // Layer 2 & Layer 3 relief mounting
      for (const holder of rig.sheet2Placeholders) {
        const showL2 = relief2T > 0.30;
        holder.clone.visible = relief2T < 0.55;
        holder.targetObj.layer2.visible = showL2;
        if (showL2) {
          const pop2 = smoothstep(0.30, 1.0, relief2T);
          holder.targetObj.layer2.position.z = (1 - pop2) * 7.5;
          holder.targetObj.layer2.scale.setScalar(lerp(0.65, 1.0, pop2));
        }
        if (holder.targetObj.layer3) {
          const showL3 = relief3T > 0.25;
          holder.targetObj.layer3.visible = showL3;
          if (showL3) {
            const pop3 = smoothstep(0.25, 1.0, relief3T);
            holder.targetObj.layer3.position.z = (1 - pop3) * 8.5;
            holder.targetObj.layer3.scale.setScalar(lerp(0.6, 1.0, pop3));
          }
        }
      }

      const flatX = lerp(rig.sheetFrontPos.x, rig.splitFrontPos.x, splitT);
      const flatZ = lerp(rig.sheetFrontPos.z, rig.splitFrontPos.z, splitT);
      const flatY = Math.max(t, d * Math.sin(Math.max(fSides, fLids) * (Math.PI / 2)));

      // Add subtle physical joint gap (0.28 px) between limbs and torso so sculpted joints read cleanly
      const jointGapX = partId === 'R_ARM' ? -0.35 : partId === 'L_ARM' ? 0.35 : partId === 'R_LEG' ? -0.15 : partId === 'L_LEG' ? 0.15 : 0;
      const jointGapY = partId === 'HEAD' ? 0.25 : (partId === 'BODY' || partId === 'R_ARM' || partId === 'L_ARM') ? 0.12 : 0;

      const targetAsmX = (part.asmPos.x + jointGapX) * explodeScale;
      const targetAsmY = part.asmPos.y + jointGapY + (explodeScale - 1) * (partId === 'HEAD' ? 10 : partId === 'BODY' ? 4 : 0);
      const targetAsmZ = part.asmPos.z;

      const liftArc = Math.sin(asmT * Math.PI) * 5.5;
      partGroup.position.set(
        lerp(flatX, targetAsmX, asmT),
        lerp(flatY, targetAsmY, asmT) + liftArc,
        lerp(flatZ, targetAsmZ, asmT)
      );

      netRoot.rotation.x = lerp(-Math.PI / 2, 0, asmT);
      netRoot.position.z = lerp(0, d / 2, asmT);

      // Subtle sculpted natural stance when assembled (arms splayed slightly outward, natural silhouette)
      if (!this.poseEnabled) {
        const stance = smoothstep(0.90, 1.0, asmT);
        if (partId === 'R_ARM') partGroup.rotation.set(0.05 * stance, 0, -0.09 * stance);
        else if (partId === 'L_ARM') partGroup.rotation.set(-0.04 * stance, 0, 0.09 * stance);
        else if (partId === 'HEAD') partGroup.rotation.set(0.03 * stance, -0.08 * stance, 0);
        else partGroup.rotation.set(0, 0, 0);
      }
      partIndex++;
    }
  }

  _updateAutoCamera(dt) {
    if (this.cameraMode === 'manual') return;

    if (this.cameraMode === 'auto') {
      const p = this.progress;
      let goalPos, goalTarget;
      if (p < 0.18) {
        goalTarget = new THREE.Vector3(0, 0, 0);
        goalPos = new THREE.Vector3(0, 78, 52);
      } else if (p < 0.56) {
        goalTarget = new THREE.Vector3(0, 1, 0);
        goalPos = new THREE.Vector3(0, 74, 58);
      } else if (p < 0.78) {
        goalTarget = new THREE.Vector3(0, 3, 2);
        goalPos = new THREE.Vector3(24, 46, 58);
      } else {
        const a = smoothstep(0.78, 1.0, p);
        // Three-quarter sculpted showcase angle so depth & shadows pop immediately!
        goalTarget = new THREE.Vector3(0, lerp(4, 16, a), 0);
        goalPos = new THREE.Vector3(lerp(24, 24, a), lerp(44, 26, a), lerp(58, 38, a));
      }
      this.camera.position.lerp(goalPos, 1 - Math.exp(-3.5 * dt));
      this.controls.target.lerp(goalTarget, 1 - Math.exp(-3.5 * dt));
    } else if (this._camPosGoal && this._camTargetGoal) {
      this.camera.position.lerp(this._camPosGoal, 1 - Math.exp(-5 * dt));
      this.controls.target.lerp(this._camTargetGoal, 1 - Math.exp(-5 * dt));
      if (this.camera.position.distanceTo(this._camPosGoal) < 0.25) {
        this._camPosGoal = null;
        this._camTargetGoal = null;
      }
    }
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    if (this.poseEnabled && this.progress > 0.94) {
      const w = smoothstep(0.94, 1.0, this.progress);
      const sway = Math.sin(elapsed * 1.9);
      const rArm = this.partRigMap.get('R_ARM')?.partGroup;
      const lArm = this.partRigMap.get('L_ARM')?.partGroup;
      const rLeg = this.partRigMap.get('R_LEG')?.partGroup;
      const lLeg = this.partRigMap.get('L_LEG')?.partGroup;
      const head = this.partRigMap.get('HEAD')?.partGroup;
      if (rArm) rArm.rotation.set(sway * 0.22 * w, 0, -0.09 * w);
      if (lArm) lArm.rotation.set(-sway * 0.22 * w, 0, 0.09 * w);
      if (rLeg) rLeg.rotation.set(-sway * 0.16 * w, 0, 0);
      if (lLeg) lLeg.rotation.set(sway * 0.16 * w, 0, 0);
      if (head) head.rotation.set(0.03 * w, Math.sin(elapsed * 0.9) * 0.15 * w, 0);
    }

    this._updateAutoCamera(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    this._clearModel();
    this.renderer.dispose();
  }
}
