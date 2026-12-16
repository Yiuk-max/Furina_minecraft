import { PARTS, getFaceRects, createFaceCanvas } from './skinData.js';

function getNetPlacementPixels(part) {
  const { w, h, d } = part;
  return {
    netW: d + w + d + w,
    netH: d + h + d,
    faces: {
      Right:  { nx: 0,         ny: d,     fw: d, fh: h },
      Front:  { nx: d,         ny: d,     fw: w, fh: h },
      Left:   { nx: d + w,     ny: d,     fw: d, fh: h },
      Back:   { nx: d + w + d, ny: d,     fw: w, fh: h },
      Top:    { nx: d,         ny: 0,     fw: w, fh: d },
      Bottom: { nx: d,         ny: d + h, fw: w, fh: d },
    },
  };
}

function buildNetCanvas(skinCanvas, part, mergeOuter) {
  const { netW, netH, faces } = getNetPlacementPixels(part);
  const c = document.createElement('canvas');
  c.width = netW;
  c.height = netH;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const innerRects = getFaceRects(part.inner.u, part.inner.v, part.w, part.h, part.d);
  const outerRects = getFaceRects(part.outer.u, part.outer.v, part.w, part.h, part.d);

  for (const [fname, pos] of Object.entries(faces)) {
    const fc = createFaceCanvas(skinCanvas, innerRects[fname], mergeOuter ? outerRects[fname] : null, true);
    ctx.drawImage(fc, pos.nx, pos.ny);
  }
  return { canvas: c, netW, netH, faces };
}

function tabPolygon(x1, y1, x2, y2, nx, ny, tabDepth, inset = 0.4) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const eff = Math.min(inset, len * 0.22);
  return [
    [x1, y1],
    [x2, y2],
    [x2 - ux * eff + nx * tabDepth, y2 - uy * eff + ny * tabDepth],
    [x1 + ux * eff + nx * tabDepth, y1 + uy * eff + ny * tabDepth],
  ];
}

/**
 * Compute real-world layout of Sheet 1 (in cm) scaled cleanly to current pxCm.
 */
function getMainSheetLayoutCm(pxCm) {
  const factor = pxCm / 1.5;
  return {
    sheetW: 120 * factor,
    sheetH: 90 * factor,
    positions: {
      HEAD:  { x: 4.0 * factor,  y: 8.0 * factor },
      BODY:  { x: 55.5 * factor, y: 8.0 * factor },
      R_ARM: { x: 95.0 * factor, y: 8.0 * factor },
      L_ARM: { x: 4.0 * factor,  y: 51.0 * factor },
      R_LEG: { x: 30.5 * factor, y: 51.0 * factor },
      L_LEG: { x: 59.5 * factor, y: 51.0 * factor },
    },
    legendPos: { x: 88.5 * factor, y: 49.5 * factor, w: 28.5 * factor, h: 36 * factor },
    factor,
  };
}

export function renderMainSheetToCanvas(targetCanvas, skinCanvas, { pxCm = 1.5, boardThickMm = 5, mergeOuter = false }) {
  const { sheetW, sheetH, positions, legendPos, factor } = getMainSheetLayoutCm(pxCm);
  const pxPerCm = Math.max(12, Math.round(20 / factor));
  const W = Math.round(sheetW * pxPerCm);
  const H = Math.round(sheetH * pxPerCm);
  targetCanvas.width = W;
  targetCanvas.height = H;
  const ctx = targetCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // 5cm grid
  const step = 5 * factor;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let gx = step; gx < sheetW; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx * pxPerCm, 0);
    ctx.lineTo(gx * pxPerCm, H);
    ctx.stroke();
  }
  for (let gy = step; gy < sheetH; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy * pxPerCm);
    ctx.lineTo(W, gy * pxPerCm);
    ctx.stroke();
  }

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, W, H);

  const modeLabel = mergeOuter ? '一体式平印版（外层合并）' : '主盒体展开图（配合Sheet2外层贴片）';
  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(1.9 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(`Minecraft KT板 1:1 工程展开刀模图 — ${modeLabel}`, 3.5 * factor * pxPerCm, 2.7 * factor * pxPerCm);

  ctx.fillStyle = '#475569';
  ctx.font = `${Math.round(1.1 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(
    `Alex纤细(3px臂) | 1px = ${pxCm.toFixed(1)} cm (成品总高 ${(32 * pxCm).toFixed(1)} cm) | ${boardThickMm}mm KT板 (${sheetW.toFixed(0)}×${sheetH.toFixed(0)} cm)`,
    3.5 * factor * pxPerCm,
    4.5 * factor * pxPerCm
  );

  const tabCm = 1.2 * factor;

  for (const part of PARTS) {
    const pos = positions[part.id];
    const { canvas: netCanvas, netW, netH } = buildNetCanvas(skinCanvas, part, mergeOuter);
    const wCm = part.w * pxCm;
    const hCm = part.h * pxCm;
    const dCm = part.d * pxCm;
    const nwCm = netW * pxCm;
    const nhCm = netH * pxCm;

    // Glue tabs
    const txTop = pos.x + dCm;
    const tyTop = pos.y;
    const txBot = pos.x + dCm;
    const tyBot = pos.y + dCm + hCm;
    const txBack = pos.x + dCm + wCm + dCm;
    const tyBack = pos.y + dCm;

    const tabs = [
      tabPolygon(txTop, tyTop, txTop, tyTop + dCm, -1, 0, tabCm, 0.4 * factor),
      tabPolygon(txTop, tyTop, txTop + wCm, tyTop, 0, -1, tabCm, 0.4 * factor),
      tabPolygon(txTop + wCm, tyTop, txTop + wCm, tyTop + dCm, 1, 0, tabCm, 0.4 * factor),
      tabPolygon(txBot, tyBot, txBot, tyBot + dCm, -1, 0, tabCm, 0.4 * factor),
      tabPolygon(txBot, tyBot + dCm, txBot + wCm, tyBot + dCm, 0, 1, tabCm, 0.4 * factor),
      tabPolygon(txBot + wCm, tyBot, txBot + wCm, tyBot + dCm, 1, 0, tabCm, 0.4 * factor),
      tabPolygon(txBack + wCm, tyBack, txBack + wCm, tyBack + hCm, 1, 0, tabCm, 0.4 * factor),
    ];

    for (const poly of tabs) {
      ctx.beginPath();
      poly.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo(px * pxPerCm, py * pxPerCm);
        else ctx.lineTo(px * pxPerCm, py * pxPerCm);
      });
      ctx.closePath();
      ctx.fillStyle = '#f1f5f9';
      ctx.fill();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Crisp pixel net
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      netCanvas,
      pos.x * pxPerCm,
      pos.y * pxPerCm,
      nwCm * pxPerCm,
      nhCm * pxPerCm
    );

    // Cut perimeter
    const x0 = pos.x;
    const x1 = pos.x + dCm;
    const x2 = pos.x + dCm + wCm;
    const x3 = pos.x + nwCm;
    const y0 = pos.y;
    const y1 = pos.y + dCm;
    const y2 = pos.y + dCm + hCm;
    const y3 = pos.y + nhCm;

    ctx.beginPath();
    [[x1, y0], [x2, y0], [x2, y1], [x3, y1], [x3, y2], [x2, y2], [x2, y3], [x1, y3], [x1, y2], [x0, y2], [x0, y1], [x1, y1]].forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(px * pxPerCm, py * pxPerCm);
      else ctx.lineTo(px * pxPerCm, py * pxPerCm);
    });
    ctx.closePath();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Fold lines
    const folds = [
      [x1, y1, x1, y2],
      [x2, y1, x2, y2],
      [x2 + dCm, y1, x2 + dCm, y2],
      [x1, y1, x2, y1],
      [x1, y2, x2, y2],
    ];
    ctx.save();
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    for (const [fx1, fy1, fx2, fy2] of folds) {
      ctx.beginPath();
      ctx.moveTo(fx1 * pxPerCm, fy1 * pxPerCm);
      ctx.lineTo(fx2 * pxPerCm, fy2 * pxPerCm);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = '#0f172a';
    ctx.font = `bold ${Math.round(1.15 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
    ctx.fillText(
      `[${part.id}] ${wCm.toFixed(1)}×${hCm.toFixed(1)}×${dCm.toFixed(1)}cm`,
      pos.x * pxPerCm,
      (pos.y - 1.6 * factor) * pxPerCm
    );
  }

  // Legend
  const lx = legendPos.x * pxPerCm;
  const ly = legendPos.y * pxPerCm;
  const lw = legendPos.w * pxPerCm;
  const lh = legendPos.h * pxPerCm;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(lx, ly, lw, lh);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(lx, ly, lw, lh);

  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(1.2 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText('KT板加工工艺图例 & 校准尺', lx + 1.4 * factor * pxPerCm, ly + 2.8 * factor * pxPerCm);

  ctx.font = `${Math.round(1.0 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillStyle = '#334155';
  ctx.fillText('红实线：全穿裁切 (美工刀切断)', lx + 1.4 * factor * pxPerCm, ly + 6.5 * factor * pxPerCm);
  ctx.fillText('蓝虚线：背面45°开V槽折90°', lx + 1.4 * factor * pxPerCm, ly + 9.5 * factor * pxPerCm);
  ctx.fillText('灰舌边：内折涂胶粘合边', lx + 1.4 * factor * pxPerCm, ly + 12.5 * factor * pxPerCm);
  ctx.fillText('10 cm 物理校准尺：', lx + 1.4 * factor * pxPerCm, ly + 22.0 * factor * pxPerCm);

  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#0f172a' : '#ffffff';
    ctx.fillRect(lx + (1.4 * factor + i) * pxPerCm, ly + 23.8 * factor * pxPerCm, pxPerCm, 1.4 * factor * pxPerCm);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(lx + (1.4 * factor + i) * pxPerCm, ly + 23.8 * factor * pxPerCm, pxPerCm, 1.4 * factor * pxPerCm);
  }
}

export function renderOuterSheetToCanvas(targetCanvas, islands, { pxCm = 1.5, boardThickMm = 5 }) {
  const factor = pxCm / 1.5;
  const sheetW = 120 * factor;
  const sheetH = 90 * factor;
  const pxPerCm = Math.max(12, Math.round(20 / factor));
  const W = Math.round(sheetW * pxPerCm);
  const H = Math.round(sheetH * pxPerCm);
  targetCanvas.width = W;
  targetCanvas.height = H;
  const ctx = targetCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, W, H);

  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(1.9 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText('Minecraft KT板 Sheet 2 — 外层立体浮雕贴片裁切图', 3 * factor * pxPerCm, 2.8 * factor * pxPerCm);
  ctx.fillStyle = '#475569';
  ctx.font = `${Math.round(1.1 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(`共 ${islands.length} 块独立贴片 | 建议 3mm/${boardThickMm}mm KT板裁切后粘贴 | 1px = ${pxCm} cm`, 3 * factor * pxPerCm, 4.6 * factor * pxPerCm);

  const padCm = 2.0 * factor;
  let curX = 3.0 * factor;
  let curY = 8.0 * factor;
  let rowH = 0;

  for (const isl of islands) {
    const wCm = isl.w * pxCm;
    const hCm = isl.h * pxCm;
    const boxW = Math.max(wCm + padCm, 6.5 * factor);
    const boxH = hCm + 3.0 * factor;
    if (curX + boxW > sheetW - 2.5 * factor) {
      curX = 3.0 * factor;
      curY += rowH + 1.4 * factor;
      rowH = 0;
    }

    ctx.drawImage(isl.canvas, curX * pxPerCm, curY * pxPerCm, wCm * pxPerCm, hCm * pxPerCm);

    // Outer boundary edges
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    for (const cell of isl.cells) {
      const gx = cell.x + isl.x0;
      const gy = cell.y + isl.y0;
      const rx = (curX + cell.x * pxCm) * pxPerCm;
      const ry = (curY + cell.y * pxCm) * pxPerCm;
      const sz = pxCm * pxPerCm;
      if (!isl.cellSet.has(`${gx},${gy - 1}`)) { ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + sz, ry); ctx.stroke(); }
      if (!isl.cellSet.has(`${gx},${gy + 1}`)) { ctx.beginPath(); ctx.moveTo(rx, ry + sz); ctx.lineTo(rx + sz, ry + sz); ctx.stroke(); }
      if (!isl.cellSet.has(`${gx - 1},${gy}`)) { ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx, ry + sz); ctx.stroke(); }
      if (!isl.cellSet.has(`${gx + 1},${gy}`)) { ctx.beginPath(); ctx.moveTo(rx + sz, ry); ctx.lineTo(rx + sz, ry + sz); ctx.stroke(); }
    }

    ctx.fillStyle = '#334155';
    ctx.font = `${Math.round(0.75 * factor * pxPerCm)}px Consolas, monospace`;
    ctx.fillText(`${isl.code} (${isl.face[0]}:${isl.x0},${isl.y0})`, curX * pxPerCm, (curY + hCm + 1.1 * factor) * pxPerCm);

    curX += boxW;
    rowH = Math.max(rowH, boxH);
  }
}

export function generateMainSheetSVG(skinCanvas, { pxCm = 1.5, boardThickMm = 5, mergeOuter = false }) {
  const { sheetW, sheetH, positions, legendPos, factor } = getMainSheetLayoutCm(pxCm);
  const tabCm = 1.2 * factor;
  const partsSvg = [];

  partsSvg.push(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     width="${sheetW.toFixed(1)}cm" height="${sheetH.toFixed(1)}cm" viewBox="0 0 ${sheetW.toFixed(2)} ${sheetH.toFixed(2)}">
  <defs>
    <style>
      .title { font-family: "Microsoft YaHei", sans-serif; font-size: ${(2.0 * factor).toFixed(2)}px; font-weight: 700; fill: #0f172a; }
      .sub { font-family: "Microsoft YaHei", sans-serif; font-size: ${(1.15 * factor).toFixed(2)}px; fill: #475569; }
      .lbl { font-family: "Microsoft YaHei", sans-serif; font-size: ${(1.3 * factor).toFixed(2)}px; font-weight: 700; fill: #0f172a; }
      .cut { fill: none; stroke: #ef4444; stroke-width: ${(0.14 * factor).toFixed(3)}; }
      .fold { fill: none; stroke: #2563eb; stroke-width: ${(0.12 * factor).toFixed(3)}; stroke-dasharray: ${(0.6 * factor).toFixed(2)} ${(0.4 * factor).toFixed(2)}; }
      .tab { fill: #f1f5f9; stroke: #ef4444; stroke-width: ${(0.12 * factor).toFixed(3)}; }
    </style>
  </defs>
  <rect x="0" y="0" width="${sheetW.toFixed(2)}" height="${sheetH.toFixed(2)}" fill="#ffffff" stroke="#0f172a" stroke-width="${(0.24 * factor).toFixed(2)}"/>
  <text x="${(3.5 * factor).toFixed(2)}" y="${(2.8 * factor).toFixed(2)}" class="title">Minecraft KT板 1:1 工程展开刀模图 — ${mergeOuter ? '一体平印版' : '主盒体展开图'}</text>
  <text x="${(3.5 * factor).toFixed(2)}" y="${(4.6 * factor).toFixed(2)}" class="sub">Alex纤细(3px臂) | 1px=${pxCm}cm (总高 ${(32 * pxCm).toFixed(1)}cm) | ${boardThickMm}mm KT板 (${sheetW.toFixed(0)}×${sheetH.toFixed(0)}cm)</text>`);

  for (const part of PARTS) {
    const pos = positions[part.id];
    const { canvas: netCanvas, netW, netH } = buildNetCanvas(skinCanvas, part, mergeOuter);
    // Upscale nearest-neighbor so SVG readers keep razor sharp pixels
    const hi = document.createElement('canvas');
    hi.width = netW * 24;
    hi.height = netH * 24;
    const hctx = hi.getContext('2d');
    hctx.imageSmoothingEnabled = false;
    hctx.drawImage(netCanvas, 0, 0, hi.width, hi.height);
    const dataUrl = hi.toDataURL('image/png');

    const wCm = part.w * pxCm;
    const hCm = part.h * pxCm;
    const dCm = part.d * pxCm;
    const nwCm = netW * pxCm;
    const nhCm = netH * pxCm;

    const txTop = pos.x + dCm;
    const tyTop = pos.y;
    const txBot = pos.x + dCm;
    const tyBot = pos.y + dCm + hCm;
    const txBack = pos.x + dCm + wCm + dCm;
    const tyBack = pos.y + dCm;
    const tabs = [
      tabPolygon(txTop, tyTop, txTop, tyTop + dCm, -1, 0, tabCm, 0.4 * factor),
      tabPolygon(txTop, tyTop, txTop + wCm, tyTop, 0, -1, tabCm, 0.4 * factor),
      tabPolygon(txTop + wCm, tyTop, txTop + wCm, tyTop + dCm, 1, 0, tabCm, 0.4 * factor),
      tabPolygon(txBot, tyBot, txBot, tyBot + dCm, -1, 0, tabCm, 0.4 * factor),
      tabPolygon(txBot, tyBot + dCm, txBot + wCm, tyBot + dCm, 0, 1, tabCm, 0.4 * factor),
      tabPolygon(txBot + wCm, tyBot, txBot + wCm, tyBot + dCm, 1, 0, tabCm, 0.4 * factor),
      tabPolygon(txBack + wCm, tyBack, txBack + wCm, tyBack + hCm, 1, 0, tabCm, 0.4 * factor),
    ];
    partsSvg.push(`  <g id="${part.id}">`);
    partsSvg.push(`    <text x="${pos.x.toFixed(2)}" y="${(pos.y - 1.6 * factor).toFixed(2)}" class="lbl">[${part.id}] ${wCm.toFixed(1)}×${hCm.toFixed(1)}×${dCm.toFixed(1)}cm</text>`);
    for (const poly of tabs) {
      partsSvg.push(`    <polygon points="${poly.map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ')}" class="tab"/>`);
    }
    partsSvg.push(`    <image x="${pos.x.toFixed(2)}" y="${pos.y.toFixed(2)}" width="${nwCm.toFixed(2)}" height="${nhCm.toFixed(2)}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="${dataUrl}"/>`);

    const x0 = pos.x, x1 = pos.x + dCm, x2 = pos.x + dCm + wCm, x3 = pos.x + nwCm;
    const y0 = pos.y, y1 = pos.y + dCm, y2 = pos.y + dCm + hCm, y3 = pos.y + nhCm;
    partsSvg.push(`    <path d="M ${x1.toFixed(2)},${y0.toFixed(2)} L ${x2.toFixed(2)},${y0.toFixed(2)} L ${x2.toFixed(2)},${y1.toFixed(2)} L ${x3.toFixed(2)},${y1.toFixed(2)} L ${x3.toFixed(2)},${y2.toFixed(2)} L ${x2.toFixed(2)},${y2.toFixed(2)} L ${x2.toFixed(2)},${y3.toFixed(2)} L ${x1.toFixed(2)},${y3.toFixed(2)} L ${x1.toFixed(2)},${y2.toFixed(2)} L ${x0.toFixed(2)},${y2.toFixed(2)} L ${x0.toFixed(2)},${y1.toFixed(2)} L ${x1.toFixed(2)},${y1.toFixed(2)} Z" class="cut"/>`);
    partsSvg.push(`    <line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x1.toFixed(2)}" y2="${y2.toFixed(2)}" class="fold"/>`);
    partsSvg.push(`    <line x1="${x2.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" class="fold"/>`);
    partsSvg.push(`    <line x1="${(x2 + dCm).toFixed(2)}" y1="${y1.toFixed(2)}" x2="${(x2 + dCm).toFixed(2)}" y2="${y2.toFixed(2)}" class="fold"/>`);
    partsSvg.push(`    <line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y1.toFixed(2)}" class="fold"/>`);
    partsSvg.push(`    <line x1="${x1.toFixed(2)}" y1="${y2.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" class="fold"/>`);
    partsSvg.push('  </g>');
  }

  partsSvg.push(`  <g transform="translate(${legendPos.x.toFixed(2)}, ${legendPos.y.toFixed(2)})">
    <rect x="0" y="0" width="${legendPos.w.toFixed(2)}" height="${legendPos.h.toFixed(2)}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="${(0.15 * factor).toFixed(2)}"/>
    <text x="${(1.4 * factor).toFixed(2)}" y="${(3.0 * factor).toFixed(2)}" class="lbl">10 cm 物理校准尺</text>`);
  for (let i = 0; i < 10; i++) {
    partsSvg.push(`    <rect x="${(1.4 * factor + i).toFixed(2)}" y="${(5.0 * factor).toFixed(2)}" width="1.00" height="${(1.4 * factor).toFixed(2)}" fill="${i % 2 === 0 ? '#0f172a' : '#ffffff'}" stroke="#0f172a" stroke-width="0.06"/>`);
  }
  partsSvg.push(`  </g>\n</svg>`);
  return partsSvg.join('\n');
}

export function generateOuterSheetSVG(islands, { pxCm = 1.5, boardThickMm = 5 }) {
  const factor = pxCm / 1.5;
  const sheetW = 120 * factor;
  const sheetH = 90 * factor;
  const svg = [`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     width="${sheetW.toFixed(1)}cm" height="${sheetH.toFixed(1)}cm" viewBox="0 0 ${sheetW.toFixed(2)} ${sheetH.toFixed(2)}">
  <defs><style>
    .title { font-family: "Microsoft YaHei", sans-serif; font-size: ${(2.0 * factor).toFixed(2)}px; font-weight: 700; fill: #0f172a; }
    .isl { font-family: Consolas, monospace; font-size: ${(0.75 * factor).toFixed(2)}px; fill: #334155; }
    .cut { fill: none; stroke: #ef4444; stroke-width: ${(0.11 * factor).toFixed(3)}; }
  </style></defs>
  <rect x="0" y="0" width="${sheetW.toFixed(2)}" height="${sheetH.toFixed(2)}" fill="#ffffff" stroke="#0f172a" stroke-width="${(0.22 * factor).toFixed(2)}"/>
  <text x="${(3.0 * factor).toFixed(2)}" y="${(2.8 * factor).toFixed(2)}" class="title">Sheet 2 — 外层立体浮雕贴片 (${boardThickMm}mm/3mm KT板, 1px=${pxCm}cm)</text>`];

  const padCm = 2.0 * factor;
  let curX = 3.0 * factor;
  let curY = 8.0 * factor;
  let rowH = 0;

  for (const isl of islands) {
    const wCm = isl.w * pxCm;
    const hCm = isl.h * pxCm;
    const boxW = Math.max(wCm + padCm, 6.5 * factor);
    const boxH = hCm + 3.0 * factor;
    if (curX + boxW > sheetW - 2.5 * factor) {
      curX = 3.0 * factor;
      curY += rowH + 1.4 * factor;
      rowH = 0;
    }

    const hi = document.createElement('canvas');
    hi.width = isl.w * 24;
    hi.height = isl.h * 24;
    const hctx = hi.getContext('2d');
    hctx.imageSmoothingEnabled = false;
    hctx.drawImage(isl.canvas, 0, 0, hi.width, hi.height);

    svg.push(`  <g>`);
    svg.push(`    <image x="${curX.toFixed(2)}" y="${curY.toFixed(2)}" width="${wCm.toFixed(2)}" height="${hCm.toFixed(2)}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="${hi.toDataURL('image/png')}"/>`);
    for (const cell of isl.cells) {
      const gx = cell.x + isl.x0;
      const gy = cell.y + isl.y0;
      const rx = curX + cell.x * pxCm;
      const ry = curY + cell.y * pxCm;
      if (!isl.cellSet.has(`${gx},${gy - 1}`)) svg.push(`    <line x1="${rx.toFixed(2)}" y1="${ry.toFixed(2)}" x2="${(rx + pxCm).toFixed(2)}" y2="${ry.toFixed(2)}" class="cut"/>`);
      if (!isl.cellSet.has(`${gx},${gy + 1}`)) svg.push(`    <line x1="${rx.toFixed(2)}" y1="${(ry + pxCm).toFixed(2)}" x2="${(rx + pxCm).toFixed(2)}" y2="${(ry + pxCm).toFixed(2)}" class="cut"/>`);
      if (!isl.cellSet.has(`${gx - 1},${gy}`)) svg.push(`    <line x1="${rx.toFixed(2)}" y1="${ry.toFixed(2)}" x2="${rx.toFixed(2)}" y2="${(ry + pxCm).toFixed(2)}" class="cut"/>`);
      if (!isl.cellSet.has(`${gx + 1},${gy}`)) svg.push(`    <line x1="${(rx + pxCm).toFixed(2)}" y1="${ry.toFixed(2)}" x2="${(rx + pxCm).toFixed(2)}" y2="${(ry + pxCm).toFixed(2)}" class="cut"/>`);
    }
    svg.push(`    <text x="${curX.toFixed(2)}" y="${(curY + hCm + 1.0 * factor).toFixed(2)}" class="isl">${isl.code} (${isl.face[0]}:${isl.x0},${isl.y0})</text>`);
    svg.push(`  </g>`);

    curX += boxW;
    rowH = Math.max(rowH, boxH);
  }
  svg.push('</svg>');
  return svg.join('\n');
}
