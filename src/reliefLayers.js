function isLayer3AccentPixel(r, g, b, faceName, px, py, faceW, faceH, partId) {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const maxC = Math.max(rf, gf, bf);
  const minC = Math.min(rf, gf, bf);
  const lum = 0.299 * rf + 0.587 * gf + 0.114 * bf;
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

  if (partId === 'HEAD') {
    if (lum < 0.55 || sat > 0.38) return true;
    if (faceName === 'Front' && py >= 4 && py <= 6) return true;
    return false;
  }
  if (partId === 'BODY') {
    if (lum < 0.36 || sat > 0.55) return true;
    return false;
  }
  if (lum < 0.32 || sat > 0.52) return true;
  if (py >= faceH - 3 && lum < 0.65) return true;
  return false;
}

// Keep one continuous accent per face. Coordinates stay in the original face's
// pixel grid, so placement on the parent and physical cut offsets agree.
export function accentPieces(parents, minPixels, eye) {
  const accents = [];
  for (const p of parents) {
    const grid = new Map();
    const key = (x, y) => y * (p.faceW + 1) + x;
    for (const c of p.cells) {
      const {gx:x, gy:y, r, g, b} = c;
      if (eye && p.partId === 'HEAD' && p.face === 'Front' &&
          x >= eye.x0 && x <= eye.x1 && y >= eye.y0 && y <= eye.y1) continue;
      if (isLayer3AccentPixel(r, g, b, p.face, x, y, p.faceW, p.faceH, p.partId)) {
        grid.set(key(x, y), c);
      }
    }
    let best = [];
    for (let y = 0; y < p.faceH; y++) for (let x = 0; x < p.faceW; x++) {
      const start = key(x, y);
      if (!grid.has(start)) continue;
      const group = [grid.get(start)];
      grid.delete(start);
      for (const cell of group) {
        const k = key(cell.gx, cell.gy);
        for (const next of [k-1, k+1, k-p.faceW-1, k+p.faceW+1]) {
          if (!grid.has(next)) continue;
          group.push(grid.get(next));
          grid.delete(next);
        }
      }
      if (group.length > best.length) best = group;
    }
    if (!best.length || best.length < minPixels) continue;
    const xs = best.map(c => c.gx), ys = best.map(c => c.gy);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    accents.push({
      code: 'A' + p.code.slice(1), layer: 3, parentCode: p.code,
      partId: p.partId, face: p.face, faceCn: p.faceCn, faceW: p.faceW, faceH: p.faceH,
      x0, y0, w: Math.max(...xs) - x0 + 1, h: Math.max(...ys) - y0 + 1,
      pixelCount: best.length,
      cells: best.map(c => ({...c, x: c.gx - x0, y: c.gy - y0})),
    });
  }
  return accents;
}
