import { getPartsConfig, createBaseFaceCanvas } from './skinData.js';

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

function buildNetCanvas(skinCanvas, part, reliefMasks, mergeOuter = false) {
  const { netW, netH, faces } = getNetPlacementPixels(part);
  const c = document.createElement('canvas');
  c.width = netW;
  c.height = netH;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  for (const [fname, pos] of Object.entries(faces)) {
    const fc = createBaseFaceCanvas(
      skinCanvas,
      part,
      fname,
      reliefMasks,
      mergeOuter ? 'merged' : 'relief'
    );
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

function getMainLayoutCm(pxCm) {
  const factor = pxCm / 1.5;
  return {
    factor,
    sheetW: 120 * factor,
    sheetH: 90 * factor,
    combinedH: 145 * factor,
    positions: {
      HEAD:  { x: 4.0 * factor,  y: 10.8 * factor },
      BODY:  { x: 55.5 * factor, y: 10.8 * factor },
      R_ARM: { x: 95.0 * factor, y: 10.8 * factor },
      L_ARM: { x: 4.0 * factor,  y: 54.2 * factor },
      R_LEG: { x: 30.5 * factor, y: 54.2 * factor },
      L_LEG: { x: 59.5 * factor, y: 54.2 * factor },
    },
    legendPos: { x: 88.5 * factor, y: 53.5 * factor, w: 29.0 * factor, h: 27.0 * factor },
  };
}

function drawPartToCanvas(ctx, skinCanvas, part, pos, reliefMasks, { pxCm, factor, pxPerCm, cleanPrint, mergeOuter }) {
  const { canvas: netCanvas, netW, netH } = buildNetCanvas(skinCanvas, part, reliefMasks, mergeOuter);
  const wCm = part.w * pxCm;
  const hCm = part.h * pxCm;
  const dCm = part.d * pxCm;
  const nwCm = netW * pxCm;
  const nhCm = netH * pxCm;
  const tabCm = 1.2 * factor;

  const x0 = pos.x;
  const x1 = pos.x + dCm;
  const x2 = pos.x + dCm + wCm;
  const x2b = pos.x + dCm + wCm + dCm;
  const x3 = pos.x + nwCm;
  const y0 = pos.y;
  const y1 = pos.y + dCm;
  const y2 = pos.y + dCm + hCm;
  const y3 = pos.y + nhCm;

  // Label in white waste margin above net
  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(1.15 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(
    `[${part.id}] ${part.name} (${wCm.toFixed(1)}×${hCm.toFixed(1)}×${dCm.toFixed(1)}cm)`,
    pos.x * pxPerCm,
    (pos.y - 3.3 * factor) * pxPerCm
  );

  // Glue tabs (fold strictly inside box — safe hidden area)
  const tabs = [
    tabPolygon(x1, y0, x1, y0 + dCm, -1, 0, tabCm, 0.4 * factor),
    tabPolygon(x1, y0, x1 + wCm, y0, 0, -1, tabCm, 0.4 * factor),
    tabPolygon(x1 + wCm, y0, x1 + wCm, y0 + dCm, 1, 0, tabCm, 0.4 * factor),
    tabPolygon(x1, y2, x1, y2 + dCm, -1, 0, tabCm, 0.4 * factor),
    tabPolygon(x1, y2 + dCm, x1 + wCm, y2 + dCm, 0, 1, tabCm, 0.4 * factor),
    tabPolygon(x1 + wCm, y2, x1 + wCm, y2 + dCm, 1, 0, tabCm, 0.4 * factor),
    tabPolygon(x2b + wCm, y1, x2b + wCm, y1 + hCm, 1, 0, tabCm, 0.4 * factor),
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
    if (cleanPrint) {
      // Stroke ONLY outer 3 edges of trapezoid (not edge shared with colored artwork)
      ctx.beginPath();
      ctx.moveTo(poly[1][0] * pxPerCm, poly[1][1] * pxPerCm);
      ctx.lineTo(poly[2][0] * pxPerCm, poly[2][1] * pxPerCm);
      ctx.lineTo(poly[3][0] * pxPerCm, poly[3][1] * pxPerCm);
      ctx.lineTo(poly[0][0] * pxPerCm, poly[0][1] * pxPerCm);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Crisp pixel artwork (UNTOUCHED in cleanPrint mode!)
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(netCanvas, pos.x * pxPerCm, pos.y * pxPerCm, nwCm * pxPerCm, nhCm * pxPerCm);

  if (cleanPrint) {
    // External blue V-groove ticks strictly in open white waste margins
    const gap = 0.35 * factor;
    const tick = 1.15 * factor;
    const extTicks = [
      [x1, y0 - tabCm - gap, x1, y0 - tabCm - gap - tick],
      [x1, y3 + tabCm + gap, x1, y3 + tabCm + gap + tick],
      [x2, y0 - tabCm - gap, x2, y0 - tabCm - gap - tick],
      [x2, y3 + tabCm + gap, x2, y3 + tabCm + gap + tick],
      [x2b, y1 - gap, x2b, y1 - gap - tick],
      [x2b, y2 + gap, x2b, y2 + gap + tick],
      [x0 - gap, y1, x0 - gap - tick, y1],
      [x3 + tabCm + gap, y1, x3 + tabCm + gap + tick, y1],
      [x0 - gap, y2, x0 - gap - tick, y2],
      [x3 + tabCm + gap, y2, x3 + tabCm + gap + tick, y2],
    ];
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2;
    for (const [tx1, ty1, tx2, ty2] of extTicks) {
      ctx.beginPath();
      ctx.moveTo(tx1 * pxPerCm, ty1 * pxPerCm);
      ctx.lineTo(tx2 * pxPerCm, ty2 * pxPerCm);
      ctx.stroke();
    }

    // Helpful text strictly inside the big white waste block to upper-right of Top panel
    const noteX = x2 + tabCm + 0.7 * factor;
    const noteY = y0 + 1.4 * factor;
    if (noteX + 10.5 * factor <= x3 + 2.0 * factor && dCm >= 5.5 * factor) {
      ctx.fillStyle = '#64748b';
      ctx.font = `${Math.round(0.85 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
      ctx.fillText('折痕对位：连蓝刻度背面开V槽', noteX * pxPerCm, noteY * pxPerCm);
      ctx.fillText('面序(左→右): 右-正-左-背', noteX * pxPerCm, (noteY + 1.4 * factor) * pxPerCm);
      ctx.fillText('上盖=顶面  下盖=底面', noteX * pxPerCm, (noteY + 2.8 * factor) * pxPerCm);
    }
  } else {
    // Reference CAD overlay lines
    ctx.beginPath();
    [[x1, y0], [x2, y0], [x2, y1], [x3, y1], [x3, y2], [x2, y2], [x2, y3], [x1, y3], [x1, y2], [x0, y2], [x0, y1], [x1, y1]].forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(px * pxPerCm, py * pxPerCm);
      else ctx.lineTo(px * pxPerCm, py * pxPerCm);
    });
    ctx.closePath();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    const folds = [
      [x1, y1, x1, y2],
      [x2, y1, x2, y2],
      [x2b, y1, x2b, y2],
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
  }
}

function drawLegendToCanvas(ctx, legendPos, factor, pxPerCm, cleanPrint) {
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
  ctx.font = `bold ${Math.round(1.15 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(
    cleanPrint ? '纯净印刷版说明 (图案零覆盖线)' : '刀模参考图例 (仅供对照)',
    lx + 1.3 * factor * pxPerCm,
    ly + 2.5 * factor * pxPerCm
  );

  ctx.font = `${Math.round(0.95 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillStyle = '#334155';
  const notes = [
    '• 图案内部无任何印刷线条，可直出打印',
    '• 蓝外置刻度：钢尺连线，背面开V槽折90°',
    '• 灰舌边：保留切下并内折涂热熔胶粘合',
    '• 内侧接触面(含两腿间)零装饰防干涉',
  ];
  notes.forEach((txt, i) => {
    ctx.fillText(txt, lx + 1.3 * factor * pxPerCm, ly + (5.2 + i * 2.3) * factor * pxPerCm);
  });

  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(1.05 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText('10 cm 物理尺寸校准尺', lx + 1.3 * factor * pxPerCm, ly + 17.6 * factor * pxPerCm);

  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#0f172a' : '#ffffff';
    ctx.fillRect(lx + (1.3 * factor + i) * pxPerCm, ly + 19.2 * factor * pxPerCm, pxPerCm, 1.4 * factor * pxPerCm);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.strokeRect(lx + (1.3 * factor + i) * pxPerCm, ly + 19.2 * factor * pxPerCm, pxPerCm, 1.4 * factor * pxPerCm);
  }
}

function drawReliefPiecesToCanvas(ctx, pieces, startX, startY, maxX, { pxCm, factor, pxPerCm, cleanPrint }) {
  const padX = 2.6 * factor;
  let curX = startX;
  let curY = startY;
  let rowH = 0;

  for (const isl of pieces) {
    const wCm = isl.w * pxCm;
    const hCm = isl.h * pxCm;
    const boxW = Math.max(wCm + padX, 9.2 * factor);
    const boxH = hCm + 3.4 * factor;
    if (curX + boxW > maxX) {
      curX = startX;
      curY += rowH + 1.5 * factor;
      rowH = 0;
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(isl.canvas, curX * pxPerCm, curY * pxPerCm, wCm * pxPerCm, hCm * pxPerCm);

    if (cleanPrint) {
      // Corner framing brackets strictly in white margin outside artwork
      const g = 0.22 * factor;
      const bl = 0.65 * factor;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      const segs = [
        [curX - g, curY - g, curX - g + bl, curY - g],
        [curX - g, curY - g, curX - g, curY - g + bl],
        [curX + wCm + g, curY - g, curX + wCm + g - bl, curY - g],
        [curX + wCm + g, curY - g, curX + wCm + g, curY - g + bl],
        [curX - g, curY + hCm + g, curX - g + bl, curY + hCm + g],
        [curX - g, curY + hCm + g, curX - g, curY + hCm + g - bl],
        [curX + wCm + g, curY + hCm + g, curX + wCm + g - bl, curY + hCm + g],
        [curX + wCm + g, curY + hCm + g, curX + wCm + g, curY + hCm + g - bl],
      ];
      for (const [x1, y1, x2, y2] of segs) {
        ctx.beginPath();
        ctx.moveTo(x1 * pxPerCm, y1 * pxPerCm);
        ctx.lineTo(x2 * pxPerCm, y2 * pxPerCm);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      for (const cell of isl.cells) {
        const rx = (curX + cell.x * pxCm) * pxPerCm;
        const ry = (curY + cell.y * pxCm) * pxPerCm;
        const sz = pxCm * pxPerCm;
        if (!isl.cellSet.has(`${cell.gx},${cell.gy - 1}`)) { ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + sz, ry); ctx.stroke(); }
        if (!isl.cellSet.has(`${cell.gx},${cell.gy + 1}`)) { ctx.beginPath(); ctx.moveTo(rx, ry + sz); ctx.lineTo(rx + sz, ry + sz); ctx.stroke(); }
        if (!isl.cellSet.has(`${cell.gx - 1},${cell.gy}`)) { ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx, ry + sz); ctx.stroke(); }
        if (!isl.cellSet.has(`${cell.gx + 1},${cell.gy}`)) { ctx.beginPath(); ctx.moveTo(rx + sz, ry); ctx.lineTo(rx + sz, ry + sz); ctx.stroke(); }
      }
    }

    ctx.fillStyle = '#334155';
    ctx.font = `${Math.round(0.85 * factor * pxPerCm)}px "Microsoft YaHei", Consolas, monospace`;
    ctx.fillText(
      `${isl.code} ${isl.partId}·${isl.faceCn}(${isl.x0},${isl.y0})`,
      curX * pxPerCm,
      (curY + hCm + 1.35 * factor) * pxPerCm
    );

    curX += boxW;
    rowH = Math.max(rowH, boxH);
  }
}

export function renderCombinedPrintReadyToCanvas(targetCanvas, skinCanvas, pieces, reliefMasks, { pxCm = 1.5, boardThickMm = 5, modelType = 'alex', projectName = '' }) {
  const parts = getPartsConfig(modelType);
  const { factor, sheetW, combinedH, positions, legendPos } = getMainLayoutCm(pxCm);
  const pxPerCm = Math.max(11, Math.round(18 / factor));
  const W = Math.round(sheetW * pxPerCm);
  const H = Math.round(combinedH * pxPerCm);
  targetCanvas.width = W;
  targetCanvas.height = H;
  const ctx = targetCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, W, H);

  const modelLabel = modelType === 'steve' ? 'Steve标准(4px臂)' : 'Alex纤细(3px臂)';
  const nameSuffix = projectName ? ` · ${projectName}` : '';
  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(1.9 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(`Minecraft KT板 1:1 完整可打印工程图${nameSuffix}（图案零覆盖线）`, 3.5 * factor * pxPerCm, 2.7 * factor * pxPerCm);
  ctx.fillStyle = '#475569';
  ctx.font = `${Math.round(1.08 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(
    `${modelLabel} | 1px=${pxCm}cm (总高 ${(32 * pxCm).toFixed(1)}cm) | ${boardThickMm}mm KT板 (${sheetW.toFixed(0)}×${combinedH.toFixed(0)}cm) | 6大主盒 + ${pieces.length}块精简贴片`,
    3.5 * factor * pxPerCm,
    4.6 * factor * pxPerCm
  );

  for (const part of parts) {
    drawPartToCanvas(ctx, skinCanvas, part, positions[part.id], reliefMasks, {
      pxCm, factor, pxPerCm, cleanPrint: true, mergeOuter: false,
    });
  }
  drawLegendToCanvas(ctx, legendPos, factor, pxPerCm, true);

  // Divider in white margin
  const divY = 90.5 * factor;
  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 8]);
  ctx.beginPath();
  ctx.moveTo(3.5 * factor * pxPerCm, divY * pxPerCm);
  ctx.lineTo(116.5 * factor * pxPerCm, divY * pxPerCm);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(1.15 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(
    `▼ 外层立体浮雕贴片区（共 ${pieces.length} 块整体加厚件 · 已剔除所有内侧接触面与小碎块 · 沿彩色轮廓直裁粘贴）`,
    3.5 * factor * pxPerCm,
    (divY + 2.5 * factor) * pxPerCm
  );

  drawReliefPiecesToCanvas(ctx, pieces, 3.5 * factor, divY + 4.8 * factor, 117.0 * factor, {
    pxCm, factor, pxPerCm, cleanPrint: true,
  });
}

export function renderMainSheetToCanvas(targetCanvas, skinCanvas, reliefMasks, { pxCm = 1.5, boardThickMm = 5, cleanPrint = true, mergeOuter = false, modelType = 'alex', projectName = '' }) {
  const parts = getPartsConfig(modelType);
  const { factor, sheetW, sheetH, positions, legendPos } = getMainLayoutCm(pxCm);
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

  const modelLabel = modelType === 'steve' ? 'Steve标准(4px臂)' : 'Alex纤细(3px臂)';
  const modeLabel = cleanPrint ? '纯净可打印版 Sheet 1（图案零覆盖线）' : '刀模参考图（含红蓝裁切/折痕示意线）';
  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(1.9 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(`Minecraft KT板 1:1 工程图${projectName ? ' · ' + projectName : ''} — ${modeLabel}`, 3.5 * factor * pxPerCm, 2.7 * factor * pxPerCm);
  ctx.fillStyle = '#475569';
  ctx.font = `${Math.round(1.08 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(
    `${modelLabel} | 1px=${pxCm}cm (总高 ${(32 * pxCm).toFixed(1)}cm) | ${boardThickMm}mm KT板 (${sheetW.toFixed(0)}×${sheetH.toFixed(0)}cm)`,
    3.5 * factor * pxPerCm,
    4.6 * factor * pxPerCm
  );

  for (const part of parts) {
    drawPartToCanvas(ctx, skinCanvas, part, positions[part.id], reliefMasks, {
      pxCm, factor, pxPerCm, cleanPrint, mergeOuter,
    });
  }
  drawLegendToCanvas(ctx, legendPos, factor, pxPerCm, cleanPrint);
}

export function renderOuterSheetToCanvas(targetCanvas, pieces, { pxCm = 1.5, boardThickMm = 5, cleanPrint = true }) {
  const factor = pxCm / 1.5;
  const sheetW = 90 * factor;
  const sheetH = 74 * factor;
  const pxPerCm = Math.max(12, Math.round(22 / factor));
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
  ctx.fillText(`Minecraft KT板 1:1 可打印版 Sheet 2 — 精简立体浮雕贴片 (${pieces.length}块)`, 3 * factor * pxPerCm, 2.8 * factor * pxPerCm);
  ctx.fillStyle = '#475569';
  ctx.font = `${Math.round(1.05 * factor * pxPerCm)}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(
    `仅外露面整体成型(无内侧接触件/无小碎块) | 图案零覆盖线 | 建议3mm/${boardThickMm}mm KT板 | 1px=${pxCm}cm`,
    3 * factor * pxPerCm,
    4.7 * factor * pxPerCm
  );

  drawReliefPiecesToCanvas(ctx, pieces, 3.0 * factor, 8.2 * factor, sheetW - 2.5 * factor, {
    pxCm, factor, pxPerCm, cleanPrint,
  });
}

function appendPartSvg(partsSvg, skinCanvas, part, pos, reliefMasks, { pxCm, factor, cleanPrint, mergeOuter }) {
  const { canvas: netCanvas, netW, netH } = buildNetCanvas(skinCanvas, part, reliefMasks, mergeOuter);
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
  const tabCm = 1.2 * factor;

  const x0 = pos.x, x1 = pos.x + dCm, x2 = pos.x + dCm + wCm, x2b = pos.x + dCm + wCm + dCm, x3 = pos.x + nwCm;
  const y0 = pos.y, y1 = pos.y + dCm, y2 = pos.y + dCm + hCm, y3 = pos.y + nhCm;

  const tabs = [
    tabPolygon(x1, y0, x1, y0 + dCm, -1, 0, tabCm, 0.4 * factor),
    tabPolygon(x1, y0, x1 + wCm, y0, 0, -1, tabCm, 0.4 * factor),
    tabPolygon(x1 + wCm, y0, x1 + wCm, y0 + dCm, 1, 0, tabCm, 0.4 * factor),
    tabPolygon(x1, y2, x1, y2 + dCm, -1, 0, tabCm, 0.4 * factor),
    tabPolygon(x1, y2 + dCm, x1 + wCm, y2 + dCm, 0, 1, tabCm, 0.4 * factor),
    tabPolygon(x1 + wCm, y2, x1 + wCm, y2 + dCm, 1, 0, tabCm, 0.4 * factor),
    tabPolygon(x2b + wCm, y1, x2b + wCm, y1 + hCm, 1, 0, tabCm, 0.4 * factor),
  ];

  partsSvg.push(`  <g id="${part.id}">`);
  partsSvg.push(`    <text x="${pos.x.toFixed(2)}" y="${(pos.y - 3.1 * factor).toFixed(2)}" class="lbl">[${part.id}] ${part.name} (${wCm.toFixed(1)}×${hCm.toFixed(1)}×${dCm.toFixed(1)}cm)</text>`);
  for (const poly of tabs) {
    const pts = poly.map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ');
    if (cleanPrint) {
      partsSvg.push(`    <polygon points="${pts}" fill="#f1f5f9" stroke="none"/>`);
      partsSvg.push(`    <polyline points="${poly[1][0].toFixed(2)},${poly[1][1].toFixed(2)} ${poly[2][0].toFixed(2)},${poly[2][1].toFixed(2)} ${poly[3][0].toFixed(2)},${poly[3][1].toFixed(2)} ${poly[0][0].toFixed(2)},${poly[0][1].toFixed(2)}" class="tab-outer"/>`);
    } else {
      partsSvg.push(`    <polygon points="${pts}" class="tab"/>`);
    }
  }
  partsSvg.push(`    <image x="${pos.x.toFixed(2)}" y="${pos.y.toFixed(2)}" width="${nwCm.toFixed(2)}" height="${nhCm.toFixed(2)}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="${dataUrl}"/>`);

  if (cleanPrint) {
    const gap = 0.35 * factor;
    const tick = 1.15 * factor;
    const extTicks = [
      [x1, y0 - tabCm - gap, x1, y0 - tabCm - gap - tick],
      [x1, y3 + tabCm + gap, x1, y3 + tabCm + gap + tick],
      [x2, y0 - tabCm - gap, x2, y0 - tabCm - gap - tick],
      [x2, y3 + tabCm + gap, x2, y3 + tabCm + gap + tick],
      [x2b, y1 - gap, x2b, y1 - gap - tick],
      [x2b, y2 + gap, x2b, y2 + gap + tick],
      [x0 - gap, y1, x0 - gap - tick, y1],
      [x3 + tabCm + gap, y1, x3 + tabCm + gap + tick, y1],
      [x0 - gap, y2, x0 - gap - tick, y2],
      [x3 + tabCm + gap, y2, x3 + tabCm + gap + tick, y2],
    ];
    for (const [tx1, ty1, tx2, ty2] of extTicks) {
      partsSvg.push(`    <line x1="${tx1.toFixed(2)}" y1="${ty1.toFixed(2)}" x2="${tx2.toFixed(2)}" y2="${ty2.toFixed(2)}" class="ext-fold"/>`);
    }
    const noteX = x2 + tabCm + 0.7 * factor;
    const noteY = y0 + 1.4 * factor;
    if (noteX + 10.5 * factor <= x3 + 2.0 * factor && dCm >= 5.5 * factor) {
      partsSvg.push(`    <text x="${noteX.toFixed(2)}" y="${noteY.toFixed(2)}" class="note">折痕对位：连蓝刻度背面开V槽</text>`);
      partsSvg.push(`    <text x="${noteX.toFixed(2)}" y="${(noteY + 1.45 * factor).toFixed(2)}" class="note">面序(左→右): 右-正-左-背</text>`);
    }
  } else {
    partsSvg.push(`    <path d="M ${x1.toFixed(2)},${y0.toFixed(2)} L ${x2.toFixed(2)},${y0.toFixed(2)} L ${x2.toFixed(2)},${y1.toFixed(2)} L ${x3.toFixed(2)},${y1.toFixed(2)} L ${x3.toFixed(2)},${y2.toFixed(2)} L ${x2.toFixed(2)},${y2.toFixed(2)} L ${x2.toFixed(2)},${y3.toFixed(2)} L ${x1.toFixed(2)},${y3.toFixed(2)} L ${x1.toFixed(2)},${y2.toFixed(2)} L ${x0.toFixed(2)},${y2.toFixed(2)} L ${x0.toFixed(2)},${y1.toFixed(2)} L ${x1.toFixed(2)},${y1.toFixed(2)} Z" class="cut"/>`);
    partsSvg.push(`    <line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x1.toFixed(2)}" y2="${y2.toFixed(2)}" class="fold"/>`);
    partsSvg.push(`    <line x1="${x2.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" class="fold"/>`);
    partsSvg.push(`    <line x1="${x2b.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2b.toFixed(2)}" y2="${y2.toFixed(2)}" class="fold"/>`);
    partsSvg.push(`    <line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y1.toFixed(2)}" class="fold"/>`);
    partsSvg.push(`    <line x1="${x1.toFixed(2)}" y1="${y2.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" class="fold"/>`);
  }
  partsSvg.push('  </g>');
}

function appendReliefSvg(svg, pieces, startX, startY, maxX, { pxCm, factor, cleanPrint }) {
  const padX = 2.6 * factor;
  let curX = startX;
  let curY = startY;
  let rowH = 0;

  for (const isl of pieces) {
    const wCm = isl.w * pxCm;
    const hCm = isl.h * pxCm;
    const boxW = Math.max(wCm + padX, 9.2 * factor);
    const boxH = hCm + 3.4 * factor;
    if (curX + boxW > maxX) {
      curX = startX;
      curY += rowH + 1.5 * factor;
      rowH = 0;
    }

    const hi = document.createElement('canvas');
    hi.width = isl.w * 24;
    hi.height = isl.h * 24;
    const hctx = hi.getContext('2d');
    hctx.imageSmoothingEnabled = false;
    hctx.drawImage(isl.canvas, 0, 0, hi.width, hi.height);

    svg.push('  <g>');
    svg.push(`    <image x="${curX.toFixed(2)}" y="${curY.toFixed(2)}" width="${wCm.toFixed(2)}" height="${hCm.toFixed(2)}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="${hi.toDataURL('image/png')}"/>`);
    if (cleanPrint) {
      const g = 0.22 * factor;
      const bl = 0.65 * factor;
      const segs = [
        [curX - g, curY - g, curX - g + bl, curY - g],
        [curX - g, curY - g, curX - g, curY - g + bl],
        [curX + wCm + g, curY - g, curX + wCm + g - bl, curY - g],
        [curX + wCm + g, curY - g, curX + wCm + g, curY - g + bl],
        [curX - g, curY + hCm + g, curX - g + bl, curY + hCm + g],
        [curX - g, curY + hCm + g, curX - g, curY + hCm + g - bl],
        [curX + wCm + g, curY + hCm + g, curX + wCm + g - bl, curY + hCm + g],
        [curX + wCm + g, curY + hCm + g, curX + wCm + g, curY + hCm + g - bl],
      ];
      for (const [x1, y1, x2, y2] of segs) {
        svg.push(`    <line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" class="tab-outer"/>`);
      }
    }
    svg.push(`    <text x="${curX.toFixed(2)}" y="${(curY + hCm + 1.35 * factor).toFixed(2)}" class="isl">${isl.code} ${isl.partId}·${isl.faceCn}(${isl.x0},${isl.y0})</text>`);
    svg.push('  </g>');

    curX += boxW;
    rowH = Math.max(rowH, boxH);
  }
}

function buildSvgHeader(sheetW, sheetH, factor) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     width="${sheetW.toFixed(1)}cm" height="${sheetH.toFixed(1)}cm" viewBox="0 0 ${sheetW.toFixed(2)} ${sheetH.toFixed(2)}">
  <defs>
    <style>
      .title { font-family: "Microsoft YaHei", sans-serif; font-size: ${(2.0 * factor).toFixed(2)}px; font-weight: 700; fill: #0f172a; }
      .sub { font-family: "Microsoft YaHei", sans-serif; font-size: ${(1.12 * factor).toFixed(2)}px; fill: #475569; }
      .lbl { font-family: "Microsoft YaHei", sans-serif; font-size: ${(1.25 * factor).toFixed(2)}px; font-weight: 700; fill: #0f172a; }
      .note { font-family: "Microsoft YaHei", sans-serif; font-size: ${(0.9 * factor).toFixed(2)}px; fill: #64748b; }
      .isl { font-family: "Microsoft YaHei", Consolas, monospace; font-size: ${(0.88 * factor).toFixed(2)}px; fill: #334155; }
      .cut { fill: none; stroke: #ef4444; stroke-width: ${(0.14 * factor).toFixed(3)}; }
      .fold { fill: none; stroke: #2563eb; stroke-width: ${(0.12 * factor).toFixed(3)}; stroke-dasharray: ${(0.6 * factor).toFixed(2)} ${(0.4 * factor).toFixed(2)}; }
      .tab { fill: #f1f5f9; stroke: #ef4444; stroke-width: ${(0.12 * factor).toFixed(3)}; }
      .tab-outer { fill: none; stroke: #94a3b8; stroke-width: ${(0.11 * factor).toFixed(3)}; }
      .ext-fold { fill: none; stroke: #2563eb; stroke-width: ${(0.14 * factor).toFixed(3)}; }
    </style>
  </defs>
  <rect x="0" y="0" width="${sheetW.toFixed(2)}" height="${sheetH.toFixed(2)}" fill="#ffffff" stroke="#0f172a" stroke-width="${(0.24 * factor).toFixed(2)}"/>`;
}

export function generateCombinedPrintReadySVG(skinCanvas, pieces, reliefMasks, { pxCm = 1.5, boardThickMm = 5, modelType = 'alex', projectName = '' }) {
  const parts = getPartsConfig(modelType);
  const modelLabel = modelType === 'steve' ? 'Steve标准(4px臂)' : 'Alex纤细(3px臂)';
  const { factor, sheetW, combinedH, positions, legendPos } = getMainLayoutCm(pxCm);
  const svg = [buildSvgHeader(sheetW, combinedH, factor)];
  svg.push(`  <text x="${(3.5 * factor).toFixed(2)}" y="${(2.8 * factor).toFixed(2)}" class="title">Minecraft KT板 1:1 完整可打印工程图${projectName ? ' · ' + projectName : ''}（图案零覆盖线）</text>`);
  svg.push(`  <text x="${(3.5 * factor).toFixed(2)}" y="${(4.7 * factor).toFixed(2)}" class="sub">${modelLabel} | 1px=${pxCm}cm (总高 ${(32 * pxCm).toFixed(1)}cm) | ${boardThickMm}mm KT板 (${sheetW.toFixed(0)}×${combinedH.toFixed(0)}cm) | 6大主盒 + ${pieces.length}块精简贴片</text>`);

  for (const part of parts) {
    appendPartSvg(svg, skinCanvas, part, positions[part.id], reliefMasks, {
      pxCm, factor, cleanPrint: true, mergeOuter: false,
    });
  }

  svg.push(`  <g transform="translate(${legendPos.x.toFixed(2)}, ${legendPos.y.toFixed(2)})">
    <rect x="0" y="0" width="${legendPos.w.toFixed(2)}" height="${legendPos.h.toFixed(2)}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="${(0.15 * factor).toFixed(2)}"/>
    <text x="${(1.3 * factor).toFixed(2)}" y="${(2.8 * factor).toFixed(2)}" class="lbl">10 cm 物理尺寸校准尺</text>`);
  for (let i = 0; i < 10; i++) {
    svg.push(`    <rect x="${(1.3 * factor + i).toFixed(2)}" y="${(5.0 * factor).toFixed(2)}" width="1.00" height="${(1.4 * factor).toFixed(2)}" fill="${i % 2 === 0 ? '#0f172a' : '#ffffff'}" stroke="#0f172a" stroke-width="0.06"/>`);
  }
  svg.push('  </g>');

  const divY = 90.5 * factor;
  svg.push(`  <line x1="${(3.5 * factor).toFixed(2)}" y1="${divY.toFixed(2)}" x2="${(116.5 * factor).toFixed(2)}" y2="${divY.toFixed(2)}" stroke="#cbd5e1" stroke-width="${(0.16 * factor).toFixed(2)}" stroke-dasharray="1.0 0.6"/>`);
  svg.push(`  <text x="${(3.5 * factor).toFixed(2)}" y="${(divY + 2.6 * factor).toFixed(2)}" class="lbl">▼ 外层立体浮雕贴片区（共 ${pieces.length} 块整体加厚件 · 已剔除内侧接触面与小碎块）</text>`);
  appendReliefSvg(svg, pieces, 3.5 * factor, divY + 4.8 * factor, 117.0 * factor, { pxCm, factor, cleanPrint: true });
  svg.push('</svg>');
  return svg.join('\n');
}

export function generateMainSheetSVG(skinCanvas, reliefMasks, { pxCm = 1.5, boardThickMm = 5, cleanPrint = true, mergeOuter = false, modelType = 'alex', projectName = '' }) {
  const parts = getPartsConfig(modelType);
  const modelLabel = modelType === 'steve' ? 'Steve标准(4px臂)' : 'Alex纤细(3px臂)';
  const { factor, sheetW, sheetH, positions, legendPos } = getMainLayoutCm(pxCm);
  const svg = [buildSvgHeader(sheetW, sheetH, factor)];
  svg.push(`  <text x="${(3.5 * factor).toFixed(2)}" y="${(2.8 * factor).toFixed(2)}" class="title">Minecraft KT板 1:1 工程图${projectName ? ' · ' + projectName : ''} — ${cleanPrint ? '纯净可打印版 Sheet 1' : '刀模参考图'}</text>`);
  svg.push(`  <text x="${(3.5 * factor).toFixed(2)}" y="${(4.6 * factor).toFixed(2)}" class="sub">${modelLabel} | 1px=${pxCm}cm (总高 ${(32 * pxCm).toFixed(1)}cm) | ${boardThickMm}mm KT板</text>`);
  for (const part of parts) {
    appendPartSvg(svg, skinCanvas, part, positions[part.id], reliefMasks, {
      pxCm, factor, cleanPrint, mergeOuter,
    });
  }
  svg.push(`  <g transform="translate(${legendPos.x.toFixed(2)}, ${legendPos.y.toFixed(2)})">
    <rect x="0" y="0" width="${legendPos.w.toFixed(2)}" height="${legendPos.h.toFixed(2)}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="${(0.15 * factor).toFixed(2)}"/>
    <text x="${(1.3 * factor).toFixed(2)}" y="${(2.8 * factor).toFixed(2)}" class="lbl">10 cm 物理尺寸校准尺</text>`);
  for (let i = 0; i < 10; i++) {
    svg.push(`    <rect x="${(1.3 * factor + i).toFixed(2)}" y="${(5.0 * factor).toFixed(2)}" width="1.00" height="${(1.4 * factor).toFixed(2)}" fill="${i % 2 === 0 ? '#0f172a' : '#ffffff'}" stroke="#0f172a" stroke-width="0.06"/>`);
  }
  svg.push('  </g>\n</svg>');
  return svg.join('\n');
}

export function generateOuterSheetSVG(pieces, { pxCm = 1.5, boardThickMm = 5, cleanPrint = true }) {
  const factor = pxCm / 1.5;
  const sheetW = 90 * factor;
  const sheetH = 74 * factor;
  const svg = [buildSvgHeader(sheetW, sheetH, factor)];
  svg.push(`  <text x="${(3.0 * factor).toFixed(2)}" y="${(2.8 * factor).toFixed(2)}" class="title">Sheet 2 — 精简立体浮雕贴片 (${pieces.length}块, ${boardThickMm}mm/3mm KT板)</text>`);
  appendReliefSvg(svg, pieces, 3.0 * factor, 8.2 * factor, sheetW - 2.5 * factor, { pxCm, factor, cleanPrint });
  svg.push('</svg>');
  return svg.join('\n');
}
