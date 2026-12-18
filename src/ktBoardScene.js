import * as THREE from 'three';
import { boxNet } from './cutLayout.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  createBaseFaceCanvas,
  canvasToNearestTexture,
  extractCraftReliefPieces,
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

function createPanelBumpTexture(pw, ph) {
  const cell = 16;
  const c = document.createElement('canvas');
  c.width = pw * cell;
  c.height = ph * cell;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, c.width, c.height);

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

  ctx.strokeStyle = '#999999';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, c.width - 3, c.height - 3);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createShadedFaceCanvas(rawCanvas) {
  const scale = 8;
  const c = document.createElement('canvas');
  c.width = rawCanvas.width * scale;
  c.height = rawCanvas.height * scale;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(rawCanvas, 0, 0, c.width, c.height);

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

// Tray clones share face-relative geometry with the assembled pieces. Pack the
// actual bounds, then compensate for the face origin without moving the originals.
function arrangeTray(clones, thickness) {
  const gap = 2, margin = 2, rowLimit = 30;
  const pieces = clones.map(mesh => {
    const geometry = mesh.geometry;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    return { mesh, min, max, width: max.x - min.x, height: max.y - min.y };
  }).sort((a, b) => b.height - a.height || b.width - a.width);

  const rows = [];
  for (const piece of pieces) {
    let row = rows.find(r => r.width + gap + piece.width <= rowLimit);
    if (!row) {
      row = { width: 0, height: piece.height, pieces: [] };
      rows.push(row);
    }
    row.width += (row.pieces.length ? gap : 0) + piece.width;
    row.pieces.push(piece);
  }
  // Even dimensions keep the tray origin on a grid intersection.
  const even = n => Math.ceil(n / 2) * 2;
  const width = even(Math.max(...rows.map(r => r.width)) + 2 * margin);
  const depth = even(rows.reduce((sum, row) => sum + row.height + gap, 2 * margin - gap));
  let z = -depth / 2 + margin;
  for (const row of rows) {
    let x = Math.floor(-row.width / 2);
    for (const {mesh, min, max, width: w} of row.pieces) {
      // Rotation -90° around X maps local +Y to tray -Z.
      mesh.position.set(x - min.x, thickness - min.z, z + Math.floor((row.height - (max.y - min.y)) / 2) + max.y);
      x += w + gap;
    }
    z += row.height + gap;
  }
  return { width, depth };
}

function buildCraftPieceReliefMeshes(piece, accent, thickness) {
  const { faceW, faceH } = piece;

  const tempGeo = new THREE.BoxGeometry(1, 1, 1);
  const posAttr = tempGeo.attributes.position;
  const normAttr = tempGeo.attributes.normal;
  const idxAttr = tempGeo.index;

  const buildLayer = (cells, zBase) => {
    const positions = [];
    const normals = [];
    const colors = [];
    const indices = [];
    let vertOffset = 0;

    for (const cell of cells) {
      const px = cell.gx;
      const py = cell.gy;

      const r = Math.pow(cell.r / 255, 2.2);
      const g = Math.pow(cell.g / 255, 2.2);
      const b = Math.pow(cell.b / 255, 2.2);

      const cx = -faceW / 2 + px + 0.5;
      const cy = faceH / 2 - py - 0.5;
      const cz = zBase + thickness / 2;

      for (let v = 0; v < posAttr.count; v++) {
        const vx = posAttr.getX(v) + cx;
        const vy = posAttr.getY(v) + cy;
        const vz = posAttr.getZ(v) * thickness + cz;
        const nx = normAttr.getX(v);
        const ny = normAttr.getY(v);
        const nz = normAttr.getZ(v);

        positions.push(vx, vy, vz);
        normals.push(nx, ny, nz);

        if (nz > 0.5) {
          colors.push(r, g, b);
        } else {
          colors.push(lerp(0.95, r, 0.16), lerp(0.96, g, 0.16), lerp(0.99, b, 0.16));
        }
      }

      for (let k = 0; k < idxAttr.count; k++) {
        indices.push(vertOffset + idxAttr.getX(k));
      }
      vertOffset += posAttr.count;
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

  const layer2 = buildLayer(piece.cells, 0);
  const layer3 = accent ? buildLayer(accent.cells, thickness) : null;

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
  const inset = depth / 3;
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

function createStandPlaqueTexture(text = 'MOON · KT 3D EDITION') {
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
  ctx.font = 'bold 38px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text.slice(0, 22), c.width / 2, 78);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class KTBoardScene {
  constructor(canvas, skinCanvas, options = {}) {
    this.canvas = canvas;
    this.skinCanvas = skinCanvas;
    this.modelType = options.modelType ?? 'alex';
    this.plaqueText = options.plaqueText ?? 'MOON · KT 3D EDITION';
    this.eyeProtectRect = options.eyeProtectRect ?? { x0: 1, y0: 4, x1: 6, y1: 7 };
    this.minReliefPixels = options.minReliefPixels ?? 10;
    this.pxCm = options.pxCm ?? 1.5;
    this.boardThickMm = options.boardThickMm ?? 5;
    this.outerMode = options.outerMode ?? 'relief';
    this.reliefDepth = options.reliefDepth ?? 'sculpted';
    this.showGuides = options.showGuides ?? true;
    this.showGrid = options.showGrid ?? true;
    this.showTabs = options.showTabs ?? true;
    this.poseEnabled = options.poseEnabled ?? false;
    this.explodeEnabled = false;
    this.selectedPartId = null;
    this.cameraMode = 'auto';

    this.progress = 0;
    this._raf = null;
    this._lastFrame = null;
    this._nextFrame = 0;
    this._elapsed = 0;
    this._suspended = document.hidden;
    this._frame = this._frame.bind(this);
    this.setFrameLimit(options.fps ?? 30);
    this.partRigMap = new Map();
    this.disposables = [];

    this._initRenderer(options.transparent ?? false);
    this._initLightingAndMat();
    this._buildCutterHead();
    this.setQuality(options.quality ?? 'balanced');
    this.rebuildModel();
  }

  _initRenderer(transparent) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#080d1a');
    this.scene.fog = new THREE.Fog('#080d1a', 160, 330);

    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.2, 600);
    this.camera.position.set(0, 74, 62);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: transparent,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, 2, 0);
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => {
      if (this.cameraMode !== 'manual') {
        this.cameraMode = 'manual';
        this.onCameraModeChange?.('manual');
      }
    });
  }

  _initLightingAndMat() {
    const hemi = new THREE.HemisphereLight('#e0f2fe', '#0f172a', 0.88);
    this.scene.add(hemi);

    this.benchLight = new THREE.DirectionalLight('#fff8f0', 1.1);
    this.benchLight.position.set(36, 86, 48);
    this.benchLight.castShadow = true;
    this.benchLight.shadow.camera.near = 10;
    this.benchLight.shadow.camera.far = 220;
    const d = 68;
    this.benchLight.shadow.camera.left = -d;
    this.benchLight.shadow.camera.right = d;
    this.benchLight.shadow.camera.top = d;
    this.benchLight.shadow.camera.bottom = -d;
    this.benchLight.shadow.bias = -0.0004;
    this.scene.add(this.benchLight);

    this.sculptLight = new THREE.DirectionalLight('#ffffff', 1.18);
    this.sculptLight.position.set(18, 34, 28);
    this.sculptLight.target.position.set(0, 16, 0);
    this.sculptLight.castShadow = true;
    this.sculptLight.shadow.camera.near = 4;
    this.sculptLight.shadow.camera.far = 110;
    const sd = 28;
    this.sculptLight.shadow.camera.left = -sd;
    this.sculptLight.shadow.camera.right = sd;
    this.sculptLight.shadow.camera.top = sd;
    this.sculptLight.shadow.camera.bottom = -sd;
    this.sculptLight.shadow.bias = -0.00018;
    this.sculptLight.shadow.normalBias = 0.025;
    this.scene.add(this.sculptLight);
    this.scene.add(this.sculptLight.target);

    this.rimLight = new THREE.DirectionalLight('#38bdf8', 0.82);
    this.rimLight.position.set(-34, 32, -32);
    this.scene.add(this.rimLight);

    this.kickLight = new THREE.DirectionalLight('#cbd5e1', 0.36);
    this.kickLight.position.set(26, 10, -28);
    this.scene.add(this.kickLight);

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
    this.deskMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.9 });
    const desk = new THREE.Mesh(deskGeo, this.deskMat);
    this.desk = desk;
    desk.position.y = -1.55;
    desk.receiveShadow = true;
    this.scene.add(desk);
  }

  setQuality(quality) {
    const [ratio, size] = {
      eco: [1, 0], balanced: [1.25, 1024], high: [2, 2048],
    }[quality];
    this._maxPixelRatio = ratio;
    for (const light of [this.benchLight, this.sculptLight]) {
      light.castShadow = size > 0;
      const shadow = light.shadow;
      if (shadow.mapSize.x !== size) {
        shadow.map?.dispose();
        shadow.map = null;
        if (size) shadow.mapSize.set(size, size);
      }
    }
    this.renderer.shadowMap.enabled = size > 0;
    this.renderer.shadowMap.needsUpdate = true;
    this.resize();
  }

  setTheme(theme = 'blue') {
    this.requestRender();
    this.theme = theme === 'amber' ? 'amber' : 'blue';
    const isAmber = this.theme === 'amber';
    const bgHex = isAmber ? '#101113' : '#080d1a';
    this.scene.background.set(bgHex);
    if (this.scene.fog) this.scene.fog.color.set(bgHex);
    if (this.rimLight) this.rimLight.color.set(isAmber ? '#dfe3e8' : '#38bdf8');
    if (this.kickLight) this.kickLight.color.set(isAmber ? '#f2c79d' : '#cbd5e1');
    if (this.deskMat) this.deskMat.color.set(isAmber ? '#141619' : '#0f172a');
    if (this.cutterLaser) this.cutterLaser.material.color.set(isAmber ? '#e56a28' : '#38bdf8');
    if (this.cutterLight) this.cutterLight.color.set(isAmber ? '#e56a28' : '#38bdf8');
    if (this.airStageRing) this.airStageRing.material.color.set(isAmber ? '#e56a28' : '#38bdf8');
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

  loadProject({ skinCanvas, modelType, plaqueText, pxCm, boardThickMm, eyeProtectRect, minReliefPixels, reliefDepth, outerMode }) {
    if (reliefDepth) this.reliefDepth = reliefDepth;
    if (outerMode) this.outerMode = outerMode;
    if (skinCanvas) this.skinCanvas = skinCanvas;
    if (modelType) this.modelType = modelType;
    if (plaqueText) this.plaqueText = plaqueText;
    if (pxCm !== undefined) this.pxCm = pxCm;
    if (boardThickMm !== undefined) this.boardThickMm = boardThickMm;
    if (eyeProtectRect) this.eyeProtectRect = eyeProtectRect;
    if (minReliefPixels !== undefined) this.minReliefPixels = minReliefPixels;
    this.rebuildModel();
  }

  // One batched guide per flat board. Local scene units correspond to skin pixels.
  _pixelGrid(width, depth, y) {
    const vertices = [], colors = [];
    const minor = new THREE.Color('#aab5c2'), major = new THREE.Color('#6c8298');
    const line = (i, x, z, dx, dz) => {
      vertices.push(x, y, z, x + dx, y, z + dz);
      const c = i % 5 === 0 ? major : minor;
      colors.push(c.r,c.g,c.b,c.r,c.g,c.b);
    };
    for (let i=0; i<=width; i++) line(i, i-width/2, -depth/2, 0, depth);
    for (let i=0; i<=depth; i++) line(i, -width/2, i-depth/2, width, 0);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.LineBasicMaterial({vertexColors:true, transparent:true, opacity:0.32, depthWrite:false});
    this.disposables.push(geometry, material);
    return new THREE.LineSegments(geometry, material);
  }

  rebuildModel() {
    this._clearModel();
    this.modelRoot = new THREE.Group();
    // Scale 3D model physically relative to the fixed 120x90cm A0 cutting mat (1.5 cm/px = 1.0, 1.0 cm/px = 0.667)
    this.physicalScale = this.pxCm / 1.5;
    this.modelRoot.scale.setScalar(this.physicalScale);
    this.scene.add(this.modelRoot);

    const t = Math.max(0.16, this.boardThickMm / (this.pxCm * 10));
    this.boardThickUnits = t;

    const foamMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.82 });
    const backMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.9 });
    const tabMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.82 });
    const scrapTopMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.72 });
    const dowelMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.55, metalness: 0.2 });
    const cutLineMat = new THREE.LineBasicMaterial({ color: '#000000' });
    const foldLineMat = new THREE.LineDashedMaterial({ color: '#3b82f6', dashSize: 0.31, gapSize: 0.19 });
    this.foldLineMat = foldLineMat;
    this.disposables.push(foamMat, backMat, tabMat, scrapTopMat, dowelMat, cutLineMat, foldLineMat);

    // Master Sheet 1 border frame
    const sheetW = 84;
    const sheetH = 60;
    this.masterSheetOrigin = { x: -sheetW / 2, z: -sheetH / 2 };

    this.masterGrid = this._pixelGrid(sheetW, sheetH, t + 0.015);
    this.modelRoot.add(this.masterGrid);
    this.trayGrid = null;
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

    // Size the tray after all the relief meshes have been built.
    this.sheet2Group = new THREE.Group();
    this.modelRoot.add(this.sheet2Group);

    // Subtle airborne workbench ring (visible during Stage 5 mid-air 360 relief mounting!)
    const ringGeo = new THREE.RingGeometry(24, 25.0, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: this.theme === 'amber' ? '#e56a28' : '#38bdf8',
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    });
    this.airStageRing = new THREE.Mesh(ringGeo, ringMat);
    this.airStageRing.rotation.x = -Math.PI / 2;
    this.airStageRing.position.y = 0.08;
    this.airStageRing.visible = false;
    this.modelRoot.add(this.airStageRing);
    this.disposables.push(ringGeo, ringMat);

    // Custom Dual-Layer KT Display Pedestal
    this.standGroup = new THREE.Group();
    const basePlinthMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65, metalness: 0.12 });
    const baseTopMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.5, metalness: 0.15 });
    const plaqueTex = createStandPlaqueTexture(this.plaqueText);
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

    // Anatomical Joint Dowels
    this.jointsGroup = new THREE.Group();
    const jointSpecs = [
      { x: 0, y: 24, z: 0, rx: 0, rz: 0, r: 1.0, len: 2.8 },
      { x: -4.0, y: 21, z: 0, rx: 0, rz: Math.PI / 2, r: 0.7, len: 2.2 },
      { x: 4.0, y: 21, z: 0, rx: 0, rz: Math.PI / 2, r: 0.7, len: 2.2 },
      { x: -2.0, y: 12, z: 0, rx: 0, rz: 0, r: 0.8, len: 2.4 },
      { x: 2.0, y: 12, z: 0, rx: 0, rz: 0, r: 0.8, len: 2.4 },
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

    const reliefOuter = this.outerMode === 'relief';
    this.craftData = extractCraftReliefPieces(this.skinCanvas, {
      modelType: this.modelType,
      minPixels: this.minReliefPixels,
      eyeProtectRect: this.eyeProtectRect,
      reliefDepth: this.reliefDepth,
      outerMode: this.outerMode,
    });
    const { parts, bases, accents, reliefMasks } = this.craftData;
    this.currentParts = parts;
    const pieceByKey = new Map(bases.map(p => [p.partId + ':' + p.face, p]));
    const accentByBase = new Map(accents.map(p => [p.parentCode, p]));
    const scrapPad = 1.4;
    this.scrapTravel = 6;
    const frameLimit = (sheetW / 2 + borderThick) * 1.08;
    let rightLimit = frameLimit;

    for (const part of parts) {
      const { w, h, d } = part;

      const sheetFrontX = this.masterSheetOrigin.x + part.sheetPx.x + d + w / 2;
      const sheetFrontZ = this.masterSheetOrigin.z + part.sheetPx.y + d + h / 2;
      const rightReach = w * 1.5 + d + scrapPad;
      rightLimit = Math.max(rightLimit, sheetFrontX + rightReach, part.splitPos.x + rightReach + this.scrapTravel);

      const partGroup = new THREE.Group();
      partGroup.position.set(sheetFrontX, t, sheetFrontZ);
      this.modelRoot.add(partGroup);

      const netRoot = new THREE.Group();
      netRoot.rotation.x = -Math.PI / 2;
      partGroup.add(netRoot);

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
        const baseRaw = createBaseFaceCanvas(
          this.skinCanvas,
          part,
          fname,
          reliefMasks,
          this.outerMode
        );
        const fc = createShadedFaceCanvas(baseRaw);
        const bumpTex = createPanelBumpTexture(cfg.fw, cfg.fh);
        const panel = createKTPanel(cfg.fw, cfg.fh, t, fc, bumpTex, foamMat, backMat);
        this.disposables.push(panel.mesh.geometry, panel.tex, panel.frontMat, bumpTex);

        let reliefObj = null;
        const piece = pieceByKey.get(`${part.id}:${fname}`);
        if (reliefOuter && piece) {
          const accent = accentByBase.get(piece.code);
          const { layer2, layer3 } = buildCraftPieceReliefMeshes(piece, accent, t);
          if (layer2) {
            this.disposables.push(layer2.geometry, layer2.material);
            if (layer3) this.disposables.push(layer3.geometry, layer3.material);
            reliefObj = {
              code: piece.code, accentCode: accent?.code,
              faceName: fname,
              isBackWave: fname === 'Back',
              layer2,
              layer3,
            };
            reliefMeshes.push(reliefObj);
          }
        }
        panels[fname] = { ...panel, cfg, reliefObj };
      }

      netRoot.add(panels.Front.mesh);
      const attachRelief = (parentPivot, offsetX, offsetY, rObj) => {
        if (!rObj) return;
        rObj.baseOffsetX = offsetX;
        rObj.baseOffsetY = offsetY;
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
      const tabDepth = 0.8;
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

      // Reuse the printable outline so the cutter passes around, not through, the tabs.
      const guideGroup = new THREE.Group();
      const net = boxNet(part);
      const toLocal = ([x,y]) => new THREE.Vector3(x/10-d-w/2, h/2+d+tabDepth-y/10, 0.05);
      const perimPts = net.cuts[0].map(toLocal);
      const cutLoop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(perimPts), cutLineMat);
      this.disposables.push(cutLoop.geometry);
      guideGroup.add(cutLoop);

      const foldGeo = new THREE.BufferGeometry().setFromPoints(net.folds.flat().map(toLocal));
      const foldLines = new THREE.LineSegments(foldGeo, foldLineMat);
      foldLines.computeLineDistances();
      this.disposables.push(foldGeo);
      guideGroup.add(foldLines);
      netRoot.add(guideGroup);

      // Scrap waste matrix
      const scrapGroup = new THREE.Group();
      const pad = scrapPad;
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
        for (const layer of [2, 3]) {
          const mesh = layer === 2 ? rm.layer2 : rm.layer3;
          if (!mesh) continue;
          const clone = new THREE.Mesh(mesh.geometry, mesh.material);
          clone.name = layer === 2 ? rm.code : rm.accentCode;
          clone.rotation.x = -Math.PI / 2;
          this.sheet2Group.add(clone);
          sheet2Placeholders.push({ clone, layer, mesh, targetObj: rm });
        }
      }

      this.partRigMap.set(part.id, {
        part,
        partGroup,
        netRoot,
        sheetFrontPos: new THREE.Vector3(sheetFrontX, t, sheetFrontZ),
        splitFrontPos: new THREE.Vector3(part.splitPos.x, t, part.splitPos.z),
        airShowcasePos: new THREE.Vector3(part.airPos.x, part.airPos.y, part.airPos.z),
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

    this.trayCenterX = 0;
    let rightEdge = frameLimit;
    if (this.sheet2Group.children.length) {
      const thickness = t * 0.85;
      const { width, depth } = arrangeTray(this.sheet2Group.children, thickness);
      const tray = new THREE.Mesh(new THREE.BoxGeometry(width, thickness, depth),
        [foamMat, foamMat, scrapTopMat, backMat, foamMat, foamMat]);
      tray.position.y = thickness / 2;
      tray.receiveShadow = true;
      this.trayGrid = this._pixelGrid(width, depth, thickness / 2 + t + 0.015);
      tray.add(this.trayGrid);
      this.sheet2Group.add(tray);
      this.disposables.push(tray.geometry);
      const left = Math.ceil(rightLimit + 4);
      this.trayCenterX = left + width / 2;
      rightEdge = left + width;
    }
    // Keep both boards on the work surface even at the larger display scale.
    this.overviewCenter = (rightEdge - frameLimit) * this.physicalScale / 2;
    this.overviewWidth = (rightEdge + frameLimit) * this.physicalScale;
    const benchWidth = Math.max(132, this.overviewWidth + 10);
    this.cuttingMat.scale.x = benchWidth / 132;
    this.desk.scale.x = (benchWidth + 10) / 142;
    this.cuttingMat.position.x = this.desk.position.x = Math.max(0, rightEdge * this.physicalScale + 4 - benchWidth / 2);
    this.setProgress(this.progress);
    if (this.cameraMode === 'top') this.setCameraPreset('top');
  }

  setParams({ pxCm, boardThickMm, outerMode, reliefDepth, showGuides, showGrid, showTabs, poseEnabled, explodeEnabled }) {
    let needRebuild = false;
    if (pxCm !== undefined && pxCm !== this.pxCm) { this.pxCm = pxCm; needRebuild = true; }
    if (boardThickMm !== undefined && boardThickMm !== this.boardThickMm) { this.boardThickMm = boardThickMm; needRebuild = true; }
    if (outerMode !== undefined && outerMode !== this.outerMode) { this.outerMode = outerMode; needRebuild = true; }
    if (reliefDepth !== undefined && reliefDepth !== this.reliefDepth) { this.reliefDepth = reliefDepth; needRebuild = true; }
    if (showGuides !== undefined) this.showGuides = showGuides;
    if (showGrid !== undefined) this.showGrid = showGrid;
    if (showTabs !== undefined) this.showTabs = showTabs;
    if (poseEnabled !== undefined) this.poseEnabled = poseEnabled;
    if (explodeEnabled !== undefined) this.explodeEnabled = explodeEnabled;

    if (needRebuild) {
      this.rebuildModel();
    } else {
      this.setProgress(this.progress);
    }
  }

  _overviewCamera(top, split = false) {
    const x = this.overviewCenter;
    const target = new THREE.Vector3(x, 0, 0);
    const offset = top ? new THREE.Vector3(0, 102, 12) :
      new THREE.Vector3(0, split ? 74 : 78, split ? 58 : 52);
    // Reserve the side panels and account for the near edge of the tilted mat.
    const space = Math.max(0.4, 1 - 620 / this.canvas.clientWidth);
    const halfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = this.overviewWidth / (2 * space * this.camera.aspect * halfFov);
    const nearEdge = 35 * this.physicalScale * offset.z / offset.length();
    offset.setLength(Math.max(offset.length(), distance + nearEdge, 110 * this.physicalScale));
    return { position: offset.add(target), target };
  }

  setCameraPreset(mode) {
    this.requestRender();
    this.cameraMode = mode;
    if (mode === 'top') {
      const view = this._overviewCamera(true);
      this._camTargetGoal = view.target;
      this._camPosGoal = view.position;
    } else if (mode === 'iso') {
      this._camTargetGoal = new THREE.Vector3(0, 15, 0);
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
    this.requestRender();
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

  /**
   * 6-STAGE TIMELINE:
   *   0.00 - 0.14 : Stage 1 - Master KT Sheet
   *   0.14 - 0.28 : Stage 2 - Board Split into 6 work zones
   *   0.28 - 0.44 : Stage 3 - Precision Cutting + Waste Peel + V-Groove highlight
   *   0.44 - 0.60 : Stage 4 - 90° Box Origami Folding on Cutting Mat
   *   0.60 - 0.85 : Stage 5 - AIRBORNE 360° RELIEF MOUNTING!
   *                   0.60 - 0.66: All 6 folded boxes levitate upright into a 2x3 mid-air gallery
   *                   0.66 - 0.72: Wave 1 (Front/Top/Side) relief pieces fly in & snap on in mid-air
   *                   0.71 - 0.76: All 6 levitating boxes spin 180° to face their BACK toward viewer
   *                   0.75 - 0.81: Wave 2 (Back) relief pieces fly in & snap onto the exposed BACK faces!
   *                   0.81 - 0.85: All 6 boxes smoothly spin 180° -> 360° back to Front-facing
   *   0.85 - 1.00 : Stage 6 - Final Assembly onto Custom KT Pedestal
   */
  setProgress(p) {
    const next = clamp01(p);
    // The first 12% is a static overview. Do not rebuild its transforms each tick.
    if (next < 0.12 && this.progress < 0.12 && this._inFrame && next !== this.progress) {
      this.progress = next;
      return;
    }
    this.progress = next;
    this.renderer.shadowMap.needsUpdate = true;
    this.requestRender();
    const t = this.boardThickUnits;

    const splitT = smoothstep(0.14, 0.28, this.progress);
    const weedT = smoothstep(0.36, 0.44, this.progress);
    const foldT = smoothstep(0.44, 0.60, this.progress);

    // Stage 5: Airborne levitation & 360° front+back relief mounting
    const airRiseT = smoothstep(0.60, 0.66, this.progress);
    const enhanced = this.craftData.accents.length > 0;
    const waveFront2T = smoothstep(0.65, enhanced ? 0.68 : 0.70, this.progress);
    const waveFront3T = smoothstep(0.68, 0.71, this.progress);
    const spinToBackT = smoothstep(0.71, 0.76, this.progress);
    const waveBack2T = smoothstep(0.75, enhanced ? 0.78 : 0.80, this.progress);
    const waveBack3T = smoothstep(0.78, 0.81, this.progress);
    const spinToFrontT = smoothstep(0.81, 0.855, this.progress);

    // Stage 6: Final assembly
    const asmT = smoothstep(0.855, 0.985, this.progress);

    const frameOut = smoothstep(0.12, 0.22, this.progress);
    this.masterGrid.visible = this.showGrid && splitT === 0;
    if (this.trayGrid) this.trayGrid.visible = this.showGrid && this.progress < 0.64;
    this.outerFrameGroup.visible = frameOut < 0.99;
    this.outerFrameGroup.position.y = frameOut * 10;
    this.outerFrameGroup.scale.setScalar(1 + frameOut * 0.08);

    const s2Vis = this.trayCenterX > 0 && this.progress < 0.80;
    this.sheet2Group.visible = s2Vis;
    if (s2Vis) {
      const s2Out = smoothstep(0.64, 0.76, this.progress);
      this.sheet2Group.position.x = this.trayCenterX + s2Out * 30;
    }

    // Glowing airborne showcase ring on cutting mat during Stage 5
    const airPresence = airRiseT * (1 - asmT);
    this.airStageRing.visible = airPresence > 0.02;
    if (this.airStageRing.visible) {
      this.airStageRing.material.opacity = airPresence * 0.28;
      this.airStageRing.scale.setScalar(lerp(0.65, 1.0, airPresence));
    }

    // Stand pedestal & joint dowels appear in Stage 6
    const standFade = smoothstep(0.86, 0.98, this.progress);
    this.standGroup.visible = standFade > 0.02;
    this.standGroup.position.y = (1 - standFade) * -4.0;
    this.standGroup.scale.setScalar(lerp(0.7, 1.0, standFade));

    const jointsFade = smoothstep(0.88, 0.97, this.progress);
    this.jointsGroup.visible = jointsFade > 0.05 && (this.explodeEnabled || jointsFade < 0.98);
    this.jointsGroup.scale.setScalar(jointsFade);

    // Animated cutter head during Stage 3 (0.28 - 0.39)
    if (this.progress >= 0.28 && this.progress <= 0.39) {
      this.cutterGroup.visible = true;
      const partIds = this.currentParts.map(pt => pt.id);
      const localCut = clamp01((this.progress - 0.28) / 0.11);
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
        const ps = this.physicalScale || 1;
        this.cutterGroup.position.set(
          (rig.splitFrontPos.x + lp.x) * ps,
          (t + 0.05) * ps,
          (rig.splitFrontPos.z - lp.y) * ps
        );
      }
    } else {
      this.cutterGroup.visible = false;
    }

    const vGlow = Math.sin(clamp01((this.progress - 0.39) / 0.06) * Math.PI);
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
          sp.mesh.position.x = sp.baseX + sp.dirX * localWeed * this.scrapTravel;
          sp.mesh.position.y = sp.baseY + sp.dirY * localWeed * this.scrapTravel;
          sp.mesh.position.z = -t / 2 + localWeed * 10;
          sp.mesh.rotation.x = localWeed * 0.45 * sp.dirY;
          sp.mesh.rotation.y = -localWeed * 0.35 * sp.dirX;
        }
      }

      // Origami box folding (Stage 4)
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

      // Airborne 2-Wave Relief Mounting (Front/Top/Side first, then Back while spun 180° in mid-air!)
      for (const { clone, layer, mesh, targetObj } of rig.sheet2Placeholders) {
        const accent = layer === 3;
        const progress = targetObj.isBackWave
          ? (accent ? waveBack3T : waveBack2T)
          : (accent ? waveFront3T : waveFront2T);
        clone.visible = progress <= 0.02;
        mesh.visible = !clone.visible;
        if (!mesh.visible) continue;
        const lift = this.explodeEnabled && accent ? 3 * asmT : 0;
        mesh.position.set(targetObj.baseOffsetX,
          targetObj.baseOffsetY + Math.sin(progress * Math.PI) * 2.2,
          (1 - progress) * (accent ? 12 : 14) + lift);
        mesh.scale.setScalar(lerp(0.65, 1, progress));
      }

      // Position interpolation: Sheet -> Split -> Airborne Gallery -> Final Assembled Character
      const flatX = lerp(rig.sheetFrontPos.x, rig.splitFrontPos.x, splitT);
      const flatZ = lerp(rig.sheetFrontPos.z, rig.splitFrontPos.z, splitT);
      const flatY = Math.max(t, d * Math.sin(Math.max(fSides, fLids) * (Math.PI / 2)));

      const airX = lerp(flatX, rig.airShowcasePos.x, airRiseT);
      const airY = lerp(flatY, rig.airShowcasePos.y, airRiseT);
      const airZ = lerp(flatZ, rig.airShowcasePos.z, airRiseT);

      const jointGapX = partId === 'R_ARM' ? -0.08 : partId === 'L_ARM' ? 0.08 : partId === 'R_LEG' ? -0.04 : partId === 'L_LEG' ? 0.04 : 0;
      const jointGapY = partId === 'HEAD' ? 0.08 : (partId === 'BODY' || partId === 'R_ARM' || partId === 'L_ARM') ? 0.05 : 0;

      const targetAsmX = (part.asmPos.x + jointGapX) * explodeScale;
      const targetAsmY = part.asmPos.y + jointGapY + (explodeScale - 1) * (partId === 'HEAD' ? 10 : partId === 'BODY' ? 4 : 0);
      const targetAsmZ = part.asmPos.z;

      partGroup.position.set(
        lerp(airX, targetAsmX, asmT),
        lerp(airY, targetAsmY, asmT),
        lerp(airZ, targetAsmZ, asmT)
      );

      // Stand upright & center on true 3D geometric center as soon as boxes rise into Stage 5!
      netRoot.rotation.x = lerp(-Math.PI / 2, 0, airRiseT);
      netRoot.position.z = lerp(0, d / 2, airRiseT);

      // 360° Airborne spin (0 -> 180° for Back relief mounting -> 360° back to Front!)
      const airSpinY = (spinToBackT * Math.PI) + (spinToFrontT * Math.PI);

      if (asmT < 0.05) {
        partGroup.rotation.set(0, airSpinY, 0);
      } else if (!this.poseEnabled) {
        const stance = smoothstep(0.85, 1.0, asmT);
        if (partId === 'R_ARM') partGroup.rotation.set(0.04 * stance, 0, -0.06 * stance);
        else if (partId === 'L_ARM') partGroup.rotation.set(-0.04 * stance, 0, 0.06 * stance);
        else if (partId === 'HEAD') partGroup.rotation.set(0.02 * stance, -0.07 * stance, 0);
        else partGroup.rotation.set(0, 0, 0);
      } else {
        partGroup.rotation.set(0, lerp(airSpinY, Math.PI * 2, asmT), 0);
      }
      partIndex++;
    }
  }

  _updateAutoCamera(dt) {
    if (this.cameraMode === 'manual') return;

    if (this.cameraMode === 'auto') {
      const p = this.progress;
      const ps = this.physicalScale || 1;
      let goalPos, goalTarget;
      if (p < 0.44) {
        const view = this._overviewCamera(false, p >= 0.16);
        goalPos = view.position;
        goalTarget = view.target;
      } else if (p < 0.60) {
        goalTarget = new THREE.Vector3(0, 3 * ps, 2 * ps);
        goalPos = new THREE.Vector3(22, 46, 56);
      } else if (p < 0.855) {
        // Stage 5 Airborne 360° Mounting: frame all 6 hovering boxes head-on with slight elevation!
        goalTarget = new THREE.Vector3(0, 17 * ps, 1 * ps);
        goalPos = new THREE.Vector3(4 * ps, lerp(18, 23, ps), lerp(44, 56, ps));
      } else {
        const a = smoothstep(0.855, 1.0, p);
        goalTarget = new THREE.Vector3(0, lerp(17 * ps, 16 * ps, a), 0);
        goalPos = new THREE.Vector3(lerp(4 * ps, 22 * ps + 4, a), lerp(lerp(18, 23, ps), 24 * ps + 4, a), lerp(lerp(44, 56, ps), 34 * ps + 6, a));
      }
      if (this.camera.position.distanceToSquared(goalPos) < 0.0001 &&
          this.controls.target.distanceToSquared(goalTarget) < 0.0001) {
        this.camera.position.copy(goalPos);
        this.controls.target.copy(goalTarget);
        return false;
      }
      this.camera.position.lerp(goalPos, 1 - Math.exp(-3.8 * dt));
      this.controls.target.lerp(goalTarget, 1 - Math.exp(-3.8 * dt));
      return true;
    } else if (this._camPosGoal && this._camTargetGoal) {
      this.camera.position.lerp(this._camPosGoal, 1 - Math.exp(-5 * dt));
      this.controls.target.lerp(this._camTargetGoal, 1 - Math.exp(-5 * dt));
      if (this.camera.position.distanceTo(this._camPosGoal) < 0.03 &&
          this.controls.target.distanceTo(this._camTargetGoal) < 0.03) {
        this.camera.position.copy(this._camPosGoal);
        this.controls.target.copy(this._camTargetGoal);
        this._camPosGoal = null;
        this._camTargetGoal = null;
      }
      return !!this._camPosGoal;
    }
    return false;
  }

  setFrameLimit(fps) {
    this._interval = fps > 0 ? 1000 / fps : 0;
    this._nextFrame = 0;
  }

  setSuspended(suspended) {
    if (this._suspended === suspended) return;
    this._suspended = suspended;
    if (suspended) {
      if (this._raf !== null) cancelAnimationFrame(this._raf);
      this._raf = this._lastFrame = null;
      this._nextFrame = 0;
    } else {
      this.requestRender();
    }
  }

  requestRender() {
    this._dirty = true;
    this._schedule();
  }

  _schedule() {
    if (!this._suspended && !this._inFrame && this._raf === null) {
      this._raf = requestAnimationFrame(this._frame);
    }
  }

  // One clock for timeline, stage transitions, camera damping and WebGL. Keep
  // fractional frame deadlines (e.g. 30 fps on 144 Hz) but never replay a backlog.
  _frame(now) {
    this._raf = null;
    if (this._suspended) return;
    if (now + 0.5 < this._nextFrame) {
      this._schedule();
      return;
    }
    const dt = this._lastFrame === null ? 0 : (now - this._lastFrame) / 1000;
    this._lastFrame = now;
    if (this._nextFrame + this._interval <= now) this._nextFrame = now;
    this._nextFrame += this._interval;
    this._inFrame = true;
    const advancing = this.advanceTimeline?.(dt);
    const posing = this.poseEnabled && this.progress === 1;
    const moving = advancing || posing;
    if (moving) this._elapsed += dt;
    const elapsed = this._elapsed;
    const hovering = advancing && this.progress > 0.63 && this.progress < 0.85;
    const swaying = moving && this.poseEnabled && this.progress > 0.95;
    // Gentle hover bob during Stage 5 airborne mounting
    if (hovering) {
      const hoverAmp = Math.sin(clamp01((this.progress - 0.63) / 0.22) * Math.PI) * 0.35;
      let idx = 0;
      for (const rig of this.partRigMap.values()) {
        rig.partGroup.position.y = rig.airShowcasePos.y + Math.sin(elapsed * 2.4 + idx * 0.9) * hoverAmp;
        idx++;
      }
    }

    if (swaying) {
      const w = smoothstep(0.95, 1.0, this.progress);
      const sway = Math.sin(elapsed * 1.9);
      const rArm = this.partRigMap.get('R_ARM')?.partGroup;
      const lArm = this.partRigMap.get('L_ARM')?.partGroup;
      const rLeg = this.partRigMap.get('R_LEG')?.partGroup;
      const lLeg = this.partRigMap.get('L_LEG')?.partGroup;
      const head = this.partRigMap.get('HEAD')?.partGroup;
      if (rArm) rArm.rotation.set(sway * 0.22 * w, 0, -0.07 * w);
      if (lArm) lArm.rotation.set(-sway * 0.22 * w, 0, 0.07 * w);
      if (rLeg) rLeg.rotation.set(-sway * 0.16 * w, 0, 0);
      if (lLeg) lLeg.rotation.set(sway * 0.16 * w, 0, 0);
      if (head) head.rotation.set(0.02 * w, Math.sin(elapsed * 0.9) * 0.15 * w, 0);
    }

    const travel = this._updateAutoCamera(Math.min(0.1, dt));
    const damping = this.controls.update();
    if (hovering || swaying) this.renderer.shadowMap.needsUpdate = true;
    if (this._dirty || travel || damping || hovering || swaying) {
      this.renderer.render(this.scene, this.camera);
      this._dirty = false;
    }
    this._inFrame = false;
    if (moving || travel || damping) this._schedule();
    else this._lastFrame = null;
  }

  // Use a dedicated scene instance so capturing a cover never alters the editor.
  captureViews() {
    this.setSuspended(true);
    this.setProgress(1);
    this.scene.background = null;
    this.cuttingMat.visible = this.desk.visible = this.standGroup.visible = false;
    this.renderer.setDrawingBufferSize(480, 560, 1);
    const s = this.physicalScale;
    const camera = new THREE.OrthographicCamera(-16*s, 16*s, 56*s/3, -56*s/3, 0.1, 300);
    return [24, 114, 204, 294].map(degrees => {
      const angle = THREE.MathUtils.degToRad(degrees);
      camera.position.set(80 * Math.sin(angle), 16*s + 14, 80 * Math.cos(angle));
      camera.lookAt(0, 16*s, 0);
      this.renderer.render(this.scene, camera);
      return this.canvas.toDataURL('image/png');
    });
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setDrawingBufferSize(w, h, Math.min(window.devicePixelRatio, this._maxPixelRatio));
    if (this.cameraMode === 'top') this.setCameraPreset('top');
    this.requestRender();
  }

  dispose() {
    this.setSuspended(true);
    this.controls.dispose();
    this.benchLight.shadow.dispose();
    this.sculptLight.shadow.dispose();
    this._clearModel();
    this.renderer.dispose();
  }
}
