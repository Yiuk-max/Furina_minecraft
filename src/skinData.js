import * as THREE from 'three';

export const PARTS = [
  {
    id: 'HEAD',
    name: '头部 Head',
    shortName: '头部',
    w: 8, h: 8, d: 8,
    inner: { u: 0, v: 0 },
    outer: { u: 32, v: 0 },
    // Anatomical center in MC pixels (feet at y=0, total height 32)
    asmPos: { x: 0, y: 28, z: 0 },
    // Sheet 1 placement in MC pixels (on 80x60 MC-px sheet => 120x90 cm at 1.5cm/px)
    sheetPx: { x: 2.6, y: 5.2 },
    // Split workstation placement in world MC-px (on cutting mat)
    splitPos: { x: -24, z: -14 },
  },
  {
    id: 'BODY',
    name: '躯干 Body',
    shortName: '躯干',
    w: 8, h: 12, d: 4,
    inner: { u: 16, v: 16 },
    outer: { u: 16, v: 32 },
    asmPos: { x: 0, y: 18, z: 0 },
    sheetPx: { x: 37.0, y: 5.2 },
    splitPos: { x: 6, z: -14 },
  },
  {
    id: 'R_ARM',
    name: '右臂 Right Arm',
    shortName: '右臂',
    w: 3, h: 12, d: 4,
    inner: { u: 40, v: 16 },
    outer: { u: 40, v: 32 },
    asmPos: { x: -5.5, y: 18, z: 0 },
    sheetPx: { x: 63.3, y: 5.2 },
    splitPos: { x: 32, z: -14 },
  },
  {
    id: 'L_ARM',
    name: '左臂 Left Arm',
    shortName: '左臂',
    w: 3, h: 12, d: 4,
    inner: { u: 32, v: 48 },
    outer: { u: 48, v: 48 },
    asmPos: { x: 5.5, y: 18, z: 0 },
    sheetPx: { x: 2.6, y: 34.0 },
    splitPos: { x: -26, z: 16 },
  },
  {
    id: 'R_LEG',
    name: '右腿 Right Leg',
    shortName: '右腿',
    w: 4, h: 12, d: 4,
    inner: { u: 0, v: 16 },
    outer: { u: 0, v: 32 },
    asmPos: { x: -2.0, y: 6, z: 0 },
    sheetPx: { x: 20.3, y: 34.0 },
    splitPos: { x: -2, z: 16 },
  },
  {
    id: 'L_LEG',
    name: '左腿 Left Leg',
    shortName: '左腿',
    w: 4, h: 12, d: 4,
    inner: { u: 16, v: 48 },
    outer: { u: 0, v: 48 },
    asmPos: { x: 2.0, y: 6, z: 0 },
    sheetPx: { x: 39.6, y: 34.0 },
    splitPos: { x: 24, z: 16 },
  },
];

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

export async function loadSkinImage(url = '/skin.png') {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
  });
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, 64, 64);
  const imageData = ctx.getImageData(0, 0, 64, 64);
  return { img, canvas, ctx, imageData };
}

export function createFaceCanvas(skinCanvas, rect, outerRect = null, fillOpaqueWhite = true) {
  const c = document.createElement('canvas');
  c.width = rect.w;
  c.height = rect.h;
  const ctx = c.getContext('2d');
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

export function canvasToNearestTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Extract 8-connected outer-layer pixel islands for all 6 parts.
 */
export function extractOuterIslands(skinCanvas) {
  const islands = [];
  let idx = 1;
  for (const part of PARTS) {
    const outerRects = getFaceRects(part.outer.u, part.outer.v, part.w, part.h, part.d);
    for (const faceName of ['Front', 'Back', 'Left', 'Right', 'Top', 'Bottom']) {
      const rect = outerRects[faceName];
      const fc = createFaceCanvas(skinCanvas, rect, null, false);
      const fctx = fc.getContext('2d');
      const data = fctx.getImageData(0, 0, rect.w, rect.h).data;
      const visited = Array.from({ length: rect.h }, () => new Uint8Array(rect.w));

      const alphaAt = (x, y) => data[(y * rect.w + x) * 4 + 3];

      for (let y = 0; y < rect.h; y++) {
        for (let x = 0; x < rect.w; x++) {
          if (visited[y][x] || alphaAt(x, y) < 20) continue;
          const queue = [[x, y]];
          visited[y][x] = 1;
          const cells = [];
          while (queue.length > 0) {
            const [cx, cy] = queue.shift();
            cells.push([cx, cy]);
            for (let dx = -1; dx <= 1; dx++) {
              for (let dy = -1; dy <= 1; dy++) {
                if (dx === 0 && dy === 0) continue;
                const nx = cx + dx;
                const ny = cy + dy;
                if (nx >= 0 && nx < rect.w && ny >= 0 && ny < rect.h && !visited[ny][nx] && alphaAt(nx, ny) >= 20) {
                  visited[ny][nx] = 1;
                  queue.push([nx, ny]);
                }
              }
            }
          }
          const xs = cells.map(c => c[0]);
          const ys = cells.map(c => c[1]);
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
          const cellSet = new Set(cells.map(([cx, cy]) => `${cx},${cy}`));
          for (const [cx, cy] of cells) {
            const srcI = (cy * rect.w + cx) * 4;
            const dstI = ((cy - y0) * iw + (cx - x0)) * 4;
            subImg.data[dstI] = data[srcI];
            subImg.data[dstI + 1] = data[srcI + 1];
            subImg.data[dstI + 2] = data[srcI + 2];
            subImg.data[dstI + 3] = data[srcI + 3];
          }
          sctx.putImageData(subImg, 0, 0);

          const relCells = cells.map(([cx, cy]) => {
            const rIdx = (cy * rect.w + cx) * 4;
            return {
              x: cx - x0,
              y: cy - y0,
              r: data[rIdx],
              g: data[rIdx + 1],
              b: data[rIdx + 2],
              a: data[rIdx + 3],
            };
          });

          islands.push({
            code: `${part.id}-${faceName[0]}${idx}`,
            partId: part.id,
            partName: part.name,
            face: faceName,
            faceW: rect.w,
            faceH: rect.h,
            x0, y0, w: iw, h: ih,
            pixelCount: cells.length,
            cells: relCells,
            cellSet,
            canvas: subCanvas,
          });
          idx++;
        }
      }
    }
  }
  return islands;
}
