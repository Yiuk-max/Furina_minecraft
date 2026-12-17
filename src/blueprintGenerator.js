import { makeSheet } from './sheetOutput.js';
import { createBaseFaceCanvas } from './skinData.js';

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

function buildNetCanvas(skinCanvas, part, reliefMasks, outerMode = 'relief') {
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
      outerMode
    );
    ctx.drawImage(fc, pos.nx, pos.ny);
  }
  return { canvas: c, netW, netH, faces };
}

function pixels(canvas) {
  const {width,height} = canvas;
  const data = canvas.getContext('2d').getImageData(0,0,width,height).data;
  const tiles=[];
  for (let i=0;i<width*height;i++) {
    if (!data[4*i+3]) continue;
    const c=(data[4*i]<<16)|(data[4*i+1]<<8)|data[4*i+2];
    tiles.push([i%width,Math.floor(i/width),'#'+c.toString(16).padStart(6,'0')]);
  }
  return tiles;
}

export function blueprint(state, derived, mode) {
  const mains = derived.parts.map(part => ({...part,
    pixels:pixels(buildNetCanvas(state.skinCanvas,part,derived.reliefMasks,state.outerMode).canvas)}));
  const patches = derived.pieces.map(p => ({id: p.code, pixels: p.cells.map(({x,y,r,g,b}) =>
    [x,y,'#'+((r<<16)|(g<<8)|b).toString(16).padStart(6,'0')])}));
  return makeSheet(mains,patches,state.pxCm,mode);
}

export function drawSheet(canvas, sheet) {
  const {width,height,layers,tiles,tile}=sheet;
  // Whole display pixels per cell keep the grid and pixel fills coincident.
  const k = Math.max(1, Math.floor(tile * Math.min(5,4096/Math.max(width,height)))) / tile;
  canvas.width=Math.round(width*k);
  canvas.height=Math.round(height*k);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  for (const [x,y,c] of tiles) {
    ctx.fillStyle=c;
    const l=Math.round(x*k), t=Math.round(y*k);
    ctx.fillRect(l,t,Math.round((x+tile)*k)-l,Math.round((y+tile)*k)-t);
  }
  ctx.scale(k,k);
  for (const layer of layers) {
    ctx.strokeStyle=layer.color;
    ctx.lineWidth=layer.width;
    ctx.setLineDash(layer.dash || []);
    ctx.beginPath();
    for (const [start,...rest] of layer.paths) {
      ctx.moveTo(...start);
      for (const pt of rest) ctx.lineTo(...pt);
      if (layer.closed) ctx.closePath();
    }
    ctx.stroke();
  }
}
