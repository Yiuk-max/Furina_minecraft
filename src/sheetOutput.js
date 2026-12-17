// One drawing model for the browser and the CLI. All paths are in physical mm.
import { layout } from './cutLayout.js';

const round = value => +value.toFixed(5);
// Grid paths are guides only, never closed cutting contours. Derive every
// coordinate from an integer index, not from accumulated fractional offsets.
function gridLayers(columns, rows, pitch) {
  const minor = [], major = [];
  for (let i=1; i<columns; i++) {
    const x = round(i * pitch);
    (i % 5 ? minor : major).push([[x,0],[x,round(rows*pitch)]]);
  }
  for (let i=1; i<rows; i++) {
    const y = round(i * pitch);
    (i % 5 ? minor : major).push([[0,y],[round(columns*pitch),y]]);
  }
  return [
    {grid:'minor', paths:minor, color:'#c4ccd3', width:0.14},
    {grid:'major', paths:major, color:'#9daab6', width:0.21},
  ];
}

export function makeSheet(mains, reliefs, scale, mode) {
  const combined = mode === 'cad' || mode === 'combined';
  const parts = combined ? [...mains,...reliefs] : mode === 'main' ? mains : reliefs;
  const sheet = layout(parts,scale);
  if (!sheet) return null;
  const guide = mode === 'cad';
  const tiles = [], cuts = [], folds = [], placements = {};
  for (const item of sheet.items) {
    const point = ([x,y]) => [round((item.x+x)*scale),round((item.y+y)*scale)];
    // Zero-based grid position of the coloured bounding box, excluding tabs.
    const col = (item.x + Math.min(...item.pixels.map(p => p[0]))) / 10;
    const row = (item.y + Math.min(...item.pixels.map(p => p[1]))) / 10;
    placements[item.id] = {origin:point([0,0]),cell:[col,row],turns:item.turns};
    for (const [x,y,color] of item.pixels) tiles.push([...point([x,y]),color]);
    for (const path of item.cuts) cuts.push(path.map(point));
    if (guide) for (const path of item.folds) folds.push(path.map(point));
  }
  const columns = sheet.width / 10, rows = sheet.height / 10;
  const layers = gridLayers(columns, rows, 10 * scale);
  if (guide) {
    layers.push({paths:folds,color:'#ffffff',width:1.16},
      {paths:folds,color:'#0d52e6',width:0.66,dash:[3.1,1.9]},
      {paths:cuts,closed:true,color:'#ffffff',width:1.54});
  }
  layers.push({paths:cuts,closed:true,color:'#000000',width:guide ? 0.94 : 0.46});
  return {width:round(sheet.width*scale),height:round(sheet.height*scale),tile:round(10*scale),
    tiles,layers,columns,rows,placements,count:sheet.items.length,holes:cuts.length-sheet.items.length};
}

export function toSVG({width,height,tile,tiles,layers}) {
  const svg = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">`,
    '<g shape-rendering="crispEdges">'];
  for (const [x,y,color] of tiles) svg.push(`<rect x="${x}" y="${y}" width="${tile}" height="${tile}" fill="${color}"/>`);
  svg.push('</g>');
  for (const layer of layers) {
    const dash = layer.dash ? ` stroke-dasharray="${layer.dash.join(' ')}"` : '';
    const id = layer.grid ? ' id="grid-' + layer.grid + '"' : '';
    svg.push(`<g${id} fill="none" stroke="${layer.color}" stroke-width="${layer.width}"${dash}>`);
    for (const path of layer.paths) svg.push(`<path d="M${path.join(' L')}${layer.closed?' Z':''}"/>`);
    svg.push('</g>');
  }
  return [...svg,'</svg>'].join('\n');
}

// Single-page, uncompressed ASCII vector PDF. Keep the artwork in RGB and
// the cut strokes in pure K. ASCII means byte offsets equal string lengths.
export function toPDF({width,height,tile,tiles,layers}) {
  const mm=72/25.4, w=round(width*mm), h=round(height*mm);
  const rgb = color => color.slice(1).match(/../g).map(c => round(parseInt(c,16)/255)).join(' ');
  const stream = [`${mm} 0 0 ${-mm} 0 ${h} cm`];
  // Small underpaint within the original cells prevents viewer hairlines.
  const occupied = new Set(tiles.map(([x,y]) => `${x},${y}`));
  for (const [x,y,c] of tiles) {
    const right=occupied.has(`${round(x+tile)},${y}`), down=occupied.has(`${x},${round(y+tile)}`);
    if (right || down) stream.push(`${rgb(c)} rg`);
    if (right) stream.push(`${x} ${y} ${round(tile*1.1)} ${tile} re f`);
    if (down) stream.push(`${x} ${y} ${tile} ${round(tile*1.1)} re f`);
  }
  for (const [x,y,c] of tiles) stream.push(`${rgb(c)} rg ${x} ${y} ${tile} ${tile} re f`);
  for (const layer of layers) {
    stream.push(layer.color==='#000000' ? '0 0 0 1 K' : `${rgb(layer.color)} RG`);
    stream.push(`${layer.width} w [${(layer.dash||[]).join(' ')}] 0 d`);
    for (const path of layer.paths) {
      stream.push(path.map(([x,y],i) => `${x} ${y} ${i?'l':'m'}`).join(' ') + (layer.closed?' h S':' S'));
    }
  }
  const content=stream.join('\n')+'\n';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
  ];
  let pdf='%PDF-1.6\n', xref='xref\n0 5\n0000000000 65535 f \n';
  objects.forEach((obj,i) => {
    xref+=`${String(pdf.length).padStart(10,'0')} 00000 n \n`;
    pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;
  });
  return pdf+xref+`trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
}
