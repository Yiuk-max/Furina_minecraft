import * as THREE from 'three';
import { accentPieces } from './reliefLayers.js';

export const KTPACK_SCHEMA = 'kt-skin-package/v1';

export const FACE_CN = {
  Front: '正面',
  Back: '背面',
  Left: '左侧',
  Right: '右侧',
  Top: '顶面',
  Bottom: '底面',
};

/**
 * Dynamically generate the 6-part Minecraft structural definition for either
 * 'alex' (3px slim arms) or 'steve' (4px classic arms).
 * Inner contact faces are ALWAYS excluded from 3D relief to ensure flush collision-free assembly.
 */
export function getPartsConfig(modelType = 'alex') {
  const armW = modelType === 'steve' ? 4 : 3;
  const armAsmX = modelType === 'steve' ? 6.0 : 5.5;
  const armLabel = modelType === 'steve' ? '4px标准' : '3px纤细';

  return [
    {
      id: 'HEAD',
      name: '头部 Head',
      shortName: '头部',
      w: 8, h: 8, d: 8,
      inner: { u: 0, v: 0 },
      outer: { u: 32, v: 0 },
      allowedReliefFaces: ['Front', 'Back', 'Left', 'Right', 'Top'],
      asmPos: { x: 0, y: 28, z: 0 },
      sheetPx: { x: 2, y: 5 },
      splitPos: { x: -24, z: -14 },
      airPos: { x: -16, y: 25, z: -3 },
    },
    {
      id: 'BODY',
      name: '躯干 Body',
      shortName: '躯干',
      w: 8, h: 12, d: 4,
      inner: { u: 16, v: 16 },
      outer: { u: 16, v: 32 },
      allowedReliefFaces: ['Front', 'Back'],
      asmPos: { x: 0, y: 18, z: 0 },
      sheetPx: { x: 37, y: 5 },
      splitPos: { x: 6, z: -14 },
      airPos: { x: 0, y: 25, z: -3 },
    },
    {
      id: 'R_ARM',
      name: `右臂 Right Arm (${armLabel})`,
      shortName: '右臂',
      w: armW, h: 12, d: 4,
      inner: { u: 40, v: 16 },
      outer: { u: 40, v: 32 },
      allowedReliefFaces: ['Front', 'Back', 'Right', 'Top', 'Bottom'],
      asmPos: { x: -armAsmX, y: 18, z: 0 },
      sheetPx: { x: 64, y: 5 },
      splitPos: { x: 32, z: -14 },
      airPos: { x: 16, y: 25, z: -3 },
    },
    {
      id: 'L_ARM',
      name: `左臂 Left Arm (${armLabel})`,
      shortName: '左臂',
      w: armW, h: 12, d: 4,
      inner: { u: 32, v: 48 },
      outer: { u: 48, v: 48 },
      allowedReliefFaces: ['Front', 'Back', 'Left', 'Top', 'Bottom'],
      asmPos: { x: armAsmX, y: 18, z: 0 },
      sheetPx: { x: 2, y: 34 },
      splitPos: { x: -26, z: 16 },
      airPos: { x: -16, y: 9, z: 5 },
    },
    {
      id: 'R_LEG',
      name: '右腿 Right Leg',
      shortName: '右腿',
      w: 4, h: 12, d: 4,
      inner: { u: 0, v: 16 },
      outer: { u: 0, v: 32 },
      allowedReliefFaces: ['Front', 'Back', 'Right', 'Bottom'],
      asmPos: { x: -2.0, y: 6, z: 0 },
      sheetPx: { x: 21, y: 34 },
      splitPos: { x: -2, z: 16 },
      airPos: { x: 0, y: 9, z: 5 },
    },
    {
      id: 'L_LEG',
      name: '左腿 Left Leg',
      shortName: '左腿',
      w: 4, h: 12, d: 4,
      inner: { u: 16, v: 48 },
      outer: { u: 0, v: 48 },
      allowedReliefFaces: ['Front', 'Back', 'Left', 'Bottom'],
      asmPos: { x: 2.0, y: 6, z: 0 },
      sheetPx: { x: 40.0, y: 34.0 },
      splitPos: { x: 24, z: 16 },
      airPos: { x: 16, y: 9, z: 5 },
    },
  ];
}

// Default export for compatibility
export const PARTS = getPartsConfig('alex');

export function getFaceRects(u, v, w, h, d) {
  return {
    Right:  { x: u,             y: v + d, w: d, h: h, flipY: false },
    Front:  { x: u + d,         y: v + d, w: w, h: h, flipY: false },
    Left:   { x: u + d + w,     y: v + d, w: d, h: h, flipY: false },
    Back:   { x: u + d + w + d, y: v + d, w: w, h: h, flipY: false },
    Top:    { x: u + d,         y: v,     w: w, h: d, flipY: false },
    Bottom: { x: u + d + w,     y: v,     w: w, h: d, flipY: true },
  };
}

/**
 * Normalize any uploaded Minecraft skin image (64x64, legacy 64x32, or 128x128 HD)
 * into a crisp 64x64 RGBA canvas and automatically detect Alex (3px) vs Steve (4px).
 */
export function normalizeSkinImageToCanvas(img) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;

  const isLegacy64x32 = img.width === img.height * 2;
  if (isLegacy64x32) {
    // Draw top 64x32
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, 64, 32);
    // Copy Right Leg (0..15, 16..31) -> Left Leg (16..31, 48..63)
    ctx.drawImage(canvas, 0, 16, 16, 16, 16, 48, 16, 16);
    // Copy Right Arm (40..55, 16..31) -> Left Arm (32..47, 48..63)
    ctx.drawImage(canvas, 40, 16, 16, 16, 32, 48, 16, 16);
  } else {
    ctx.drawImage(img, 0, 0, 64, 64);
  }

  return canvas;
}

export function detectSkinModelType(skinCanvas) {
  const ctx = skinCanvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, 64, 64).data;
  const alphaAt = (x, y) => data[(y * 64 + x) * 4 + 3];

  // Check Right Arm columns 54,55 (y=20..31) and Left Arm columns 46,47 (y=52..63)
  let opaqueCount = 0;
  for (let y = 20; y < 32; y++) {
    if (alphaAt(54, y) > 40) opaqueCount++;
    if (alphaAt(55, y) > 40) opaqueCount++;
  }
  for (let y = 52; y < 64; y++) {
    if (alphaAt(46, y) > 40) opaqueCount++;
    if (alphaAt(47, y) > 40) opaqueCount++;
  }
  // If almost all of these columns are transparent, it's Alex (3px slim arm)
  return opaqueCount < 10 ? 'alex' : 'steve';
}

export async function loadSkinImage(url = './skin.png') {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error('无法读取皮肤图片，请检查文件格式'));
  });
  if (img.width < 64 || img.width > 2048 || img.width % 64 || ![img.width, img.width / 2].includes(img.height)) {
    throw new Error('请使用 64×64、64×32 或等比例高清皮肤');
  }
  const canvas = normalizeSkinImageToCanvas(img);
  const modelType = detectSkinModelType(canvas);
  return { img, canvas, modelType };
}

export async function loadSkinFromFileOrDataUrl(src) {
  return loadSkinImage(src);
}

/**
 * Parse either a standardized .ktpack.json file OR a raw skin .png file
 * into a unified project payload that immediately drives the 3D scene & blueprints.
 */
export async function parseUploadedAsset(file) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json') || lower.endsWith('.ktpack')) {
    const text = await file.text();
    const pkg = JSON.parse(text);
    if (typeof pkg.skinDataUrl !== 'string' || !/^data:image[/](png|jpeg|webp);base64,/i.test(pkg.skinDataUrl)) {
      throw new Error('交付包缺少 skinDataUrl 字段（请使用标准 kt-skin-package/v1 格式）');
    }
    const loaded = await loadSkinImage(pkg.skinDataUrl);
    const modelType = (pkg.modelType === 'alex' || pkg.modelType === 'steve')
      ? pkg.modelType
      : loaded.modelType;
    return {
      sourceType: 'ktpack',
      projectName: pkg.projectName || file.name.replace(/\.(ktpack\.json|json|ktpack)$/i, ''),
      plaqueText: pkg.plaqueText || `${(pkg.projectName || 'CUSTOM').toUpperCase()} · KT 3D`,
      modelType,
      pxCm: Number(pkg.scalePxCm) || 1,
      boardThickMm: Number(pkg.boardThickMm) || 5,
      minReliefPixels: Number(pkg.minReliefPixels) || 1,
      reliefDepth: ['standard','sculpted'].includes(pkg.reliefDepth) ? pkg.reliefDepth : undefined,
      outerMode: ['inner','merged','relief'].includes(pkg.outerMode) ? pkg.outerMode : undefined,
      eyeProtectRect: (pkg.eyeProtectRect && (pkg.eyeProtectRect.x1 > pkg.eyeProtectRect.x0 || pkg.eyeProtectRect.y1 > pkg.eyeProtectRect.y0)) ? pkg.eyeProtectRect : null,
      craftNotes: pkg.craftNotes || '',
      skinCanvas: loaded.canvas,
      skinDataUrl: loaded.canvas.toDataURL('image/png'),
    };
  }

  // Raw PNG / WebP / JPG skin image
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const loaded = await loadSkinImage(dataUrl);
  const baseName = file.name.replace(/\.[^.]+$/, '');
  return {
    sourceType: 'png',
    projectName: baseName,
    plaqueText: `${baseName.slice(0, 14).toUpperCase()} · KT 3D`,
    modelType: loaded.modelType,
    pxCm: 1,
    boardThickMm: 5,
    minReliefPixels: 1,
    eyeProtectRect: null,
    craftNotes: `自动识别模型：${loaded.modelType === 'alex' ? 'Alex 3px纤细臂' : 'Steve 4px标准臂'}；已自动剔除内侧接触面浮雕并精简实心大件。`,
    skinCanvas: loaded.canvas,
    skinDataUrl: loaded.canvas.toDataURL('image/png'),
  };
}

export function buildKtPackJson(projectState, skinCanvas) {
  return JSON.stringify({
    schema: KTPACK_SCHEMA,
    projectName: projectState.projectName || 'Custom MC Skin',
    plaqueText: projectState.plaqueText || 'KT 3D EDITION',
    modelType: projectState.modelType || 'alex',
    scalePxCm: projectState.pxCm ?? 1,
    boardThickMm: projectState.boardThickMm ?? 5,
    minReliefPixels: projectState.minReliefPixels ?? 10,
    reliefDepth: projectState.reliefDepth,
    outerMode: projectState.outerMode,
    eyeProtectRect: projectState.eyeProtectRect ?? null,
    craftNotes: projectState.craftNotes || '内侧接触面零浮雕防干涉，外露面4-连通整体加厚件。',
    skinDataUrl: skinCanvas.toDataURL('image/png'),
  }, null, 2);
}

export function createFaceCanvas(skinCanvas, rect, outerRect = null, fillOpaqueWhite = true) {
  const c = document.createElement('canvas');
  c.width = rect.w;
  c.height = rect.h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;

  if (fillOpaqueWhite) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, rect.w, rect.h);
  }

  const drawRect = (r) => {
    ctx.save();
    if (r.flipY) {
      ctx.translate(0, r.h);
      ctx.scale(1, -1);
    }
    ctx.drawImage(skinCanvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    ctx.restore();
  };

  drawRect(rect);
  if (outerRect) {
    drawRect(outerRect);
  }
  return c;
}

export function createBaseFaceCanvas(skinCanvas, part, faceName, reliefMasks, mode = 'relief') {
  const innerRect = getFaceRects(part.inner.u, part.inner.v, part.w, part.h, part.d)[faceName];
  const outerRect = getFaceRects(part.outer.u, part.outer.v, part.w, part.h, part.d)[faceName];

  if (mode === 'inner') {
    return createFaceCanvas(skinCanvas, innerRect, null, true);
  }
  if (mode === 'merged') {
    return createFaceCanvas(skinCanvas, innerRect, outerRect, true);
  }

  const key = `${part.id}:${faceName}`;
  const keptSet = reliefMasks?.get(key);
  if (!keptSet || keptSet.size === 0) {
    return createFaceCanvas(skinCanvas, innerRect, outerRect, true);
  }

  const baseCanvas = createFaceCanvas(skinCanvas, innerRect, null, true);
  const outerCanvas = createFaceCanvas(skinCanvas, outerRect, null, false);
  const octx = outerCanvas.getContext('2d', { willReadFrequently: true });
  const oData = octx.getImageData(0, 0, outerRect.w, outerRect.h);
  for (let y = 0; y < outerRect.h; y++) {
    for (let x = 0; x < outerRect.w; x++) {
      if (keptSet.has(`${x},${y}`)) {
        const i = (y * outerRect.w + x) * 4;
        oData.data[i + 3] = 0;
      }
    }
  }
  octx.putImageData(oData, 0, 0);
  const bctx = baseCanvas.getContext('2d');
  bctx.imageSmoothingEnabled = false;
  bctx.drawImage(outerCanvas, 0, 0);
  return baseCanvas;
}

export function canvasToNearestTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function solidifyMask(rawMask, fw, fh, protectFn = null) {
  let m = rawMask.map(row => row.slice());

  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      if (!m[y][x]) continue;
      let n8 = 0;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < fw && ny >= 0 && ny < fh && rawMask[ny][nx]) n8++;
        }
      }
      if (n8 === 0) m[y][x] = 0;
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    const nxt = m.map(row => row.slice());
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        if (m[y][x] || (protectFn && protectFn(x, y))) continue;
        const n4 =
          (y > 0 && m[y - 1][x] ? 1 : 0) +
          (y < fh - 1 && m[y + 1][x] ? 1 : 0) +
          (x > 0 && m[y][x - 1] ? 1 : 0) +
          (x < fw - 1 && m[y][x + 1] ? 1 : 0);
        if (n4 >= 3) nxt[y][x] = 1;
      }
    }
    m = nxt;
  }

  const nxt = m.map(row => row.slice());
  for (let y = 0; y < fh - 1; y++) {
    for (let x = 0; x < fw - 1; x++) {
      const a = m[y][x], b = m[y][x + 1], c = m[y + 1][x], d = m[y + 1][x + 1];
      if (a && d && !b && !c) {
        if (!(protectFn && protectFn(x + 1, y))) nxt[y][x + 1] = 1;
        else if (!(protectFn && protectFn(x, y + 1))) nxt[y + 1][x] = 1;
      } else if (b && c && !a && !d) {
        if (!(protectFn && protectFn(x, y))) nxt[y][x] = 1;
        else if (!(protectFn && protectFn(x + 1, y + 1))) nxt[y + 1][x + 1] = 1;
      }
    }
  }
  return nxt;
}

export function extractCraftReliefPieces(
  skinCanvas,
  {
    modelType = 'alex',
    minPixels = 1,
    reliefDepth = 'standard',
    outerMode = 'relief',
    eyeProtectRect = null,
  } = {}
) {
  const parts = getPartsConfig(modelType);
  const pieces = [];
  const reliefMasks = new Map();
  if (outerMode !== 'relief') return { parts, pieces, bases: [], accents: [], reliefMasks };
  let idx = 1;

  for (const part of parts) {
    const innerRects = getFaceRects(part.inner.u, part.inner.v, part.w, part.h, part.d);
    const outerRects = getFaceRects(part.outer.u, part.outer.v, part.w, part.h, part.d);

    for (const faceName of part.allowedReliefFaces) {
      const iRect = innerRects[faceName];
      const oRect = outerRects[faceName];
      const outerCanvas = createFaceCanvas(skinCanvas, oRect, null, false);
      const mergedCanvas = createFaceCanvas(skinCanvas, iRect, oRect, true);

      const fw = oRect.w;
      const fh = oRect.h;
      const oData = outerCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, fw, fh).data;
      const mData = mergedCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, fw, fh).data;

      const raw = Array.from({ length: fh }, (_, y) =>
        Array.from({ length: fw }, (_, x) => (oData[(y * fw + x) * 4 + 3] >= 120 ? 1 : 0))
      );

      const protectFn = (part.id === 'HEAD' && faceName === 'Front' && eyeProtectRect)
        ? (x, y) => x >= eyeProtectRect.x0 && x <= eyeProtectRect.x1 && y >= eyeProtectRect.y0 && y <= eyeProtectRect.y1
        : null;

      const sol = protectFn
        ? raw.map((row, y) => row.map((v, x) => (v && !protectFn(x, y) ? 1 : 0)))
        : raw;

      const visited = Array.from({ length: fh }, () => new Uint8Array(fw));
      const comps = [];
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          if (visited[y][x] || !sol[y][x]) continue;
          const queue = [[x, y]];
          visited[y][x] = 1;
          const cells = [];
          while (queue.length > 0) {
            const [cx, cy] = queue.shift();
            cells.push([cx, cy]);
            for (const [dx, dy] of [
              [-1, 0], [1, 0], [0, -1], [0, 1],
              [-1, -1], [1, -1], [-1, 1], [1, 1],
            ]) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx >= 0 && nx < fw && ny >= 0 && ny < fh && !visited[ny][nx] && sol[ny][nx]) {
                visited[ny][nx] = 1;
                queue.push([nx, ny]);
              }
            }
          }
          if (cells.length >= minPixels) {
            comps.push(cells);
          }
        }
      }

      if (comps.length === 0) continue;
      comps.sort((a, b) => b.length - a.length);

      const keptSet = new Set();
      reliefMasks.set(`${part.id}:${faceName}`, keptSet);

      for (const bestCells of comps) {
        const pieceSet = new Set(bestCells.map(([cx, cy]) => `${cx},${cy}`));
        for (const k of pieceSet) keptSet.add(k);

        const xs = bestCells.map(c => c[0]);
        const ys = bestCells.map(c => c[1]);
        const x0 = Math.min(...xs);
        const x1 = Math.max(...xs);
        const y0 = Math.min(...ys);
        const y1 = Math.max(...ys);
        const iw = x1 - x0 + 1;
        const ih = y1 - y0 + 1;

        const subCanvas = document.createElement('canvas');
        subCanvas.width = iw;
        subCanvas.height = ih;
        const sctx = subCanvas.getContext('2d');
        const subImg = sctx.createImageData(iw, ih);

        const relCells = [];
        for (const [cx, cy] of bestCells) {
          const srcI = (cy * fw + cx) * 4;
          const dstI = ((cy - y0) * iw + (cx - x0)) * 4;
          const r = mData[srcI];
          const g = mData[srcI + 1];
          const b = mData[srcI + 2];
          const a = 255;
          subImg.data[dstI] = r;
          subImg.data[dstI + 1] = g;
          subImg.data[dstI + 2] = b;
          subImg.data[dstI + 3] = a;
          relCells.push({ x: cx - x0, y: cy - y0, gx: cx, gy: cy, r, g, b, a });
        }
        sctx.putImageData(subImg, 0, 0);

        pieces.push({
          num: idx, layer: 2,
          code: `R${String(idx).padStart(2, '0')}`,
          partId: part.id,
          partName: part.name,
          face: faceName,
          faceCn: FACE_CN[faceName],
          faceW: fw,
          faceH: fh,
          x0, y0, w: iw, h: ih,
          pixelCount: bestCells.length,
          cells: relCells,
          cellSet: pieceSet,
          canvas: subCanvas,
        });
        idx++;
      }
    }
  }

  const accents = reliefDepth === 'sculpted' ? accentPieces(pieces, minPixels, eyeProtectRect) : [];
  return { parts, bases: pieces, accents, pieces: [...pieces, ...accents], reliefMasks };
}
