// Sheet coordinates are millimetres at 1 cm / skin pixel. Scale the entire net,
// not the cutter stroke. A rectangle is [left, top, right, bottom].
export function boxNet({w, h, d}) {
  const a = d * 10, b = a + w * 10, end = b * 2, y = 8 + a, z = y + h * 10, bottom = z + a;
  const outline = [], folds = [];
  // Traversing the perimeter clockwise puts each glue tab outside the net.
  function tab(x1, y1, x2, y2) {
    const u = Math.sign(x2 - x1), v = Math.sign(y2 - y1), inset = 8 / 3;
    const last = outline.at(-1);
    if (!last || last[0] !== x1 || last[1] !== y1) outline.push([x1,y1]);
    outline.push([x1+8*v+inset*u,y1-8*u+inset*v],
      [x2+8*v-inset*u,y2-8*u-inset*v], [x2,y2]);
    folds.push([[x1,y1], [x2,y2]]);
  }
  tab(a,y,a,8); tab(a,8,b,8); tab(b,8,b,y);
  tab(end,y,end,z);
  tab(b,z,b,bottom); tab(b,bottom,a,bottom); tab(a,bottom,a,z);
  outline.push([0,z], [0,y]);
  for (const x of [a,b,b+a]) folds.push([[x,y],[x,z]]);
  for (const row of [y,z]) folds.push([[a,row],[b,row]]);
  return {cuts:[outline], folds, rects:[[0,y,end+8,z], [a-8,8,b+8,y], [a-8,z,b+8,bottom],
    [a,0,b,8], [a,bottom,b,bottom+8]]};
}

// Trace only exposed cell sides, including holes. Resolve a shared diagonal
// vertex by turning left, keeping the adjacent void on the same side.
function relief(pixels) {
  const filled = new Set(pixels.map(([x,y]) => `${x},${y}`));
  const edges = new Map(), rects = [];
  const dirs = [[1,0],[0,1],[-1,0],[0,-1]];
  for (const [x,y] of pixels) {
    if (!filled.has(`${x-1},${y}`)) {
      let end = x+1;
      while (filled.has(`${end},${y}`)) end++;
      rects.push([10*x,10*y,10*end,10*y+10]);
    }
    for (const [u,v,dir] of [[x,y,0],[x+1,y,1],[x+1,y+1,2],[x,y+1,3]]) {
      const [dx,dy] = dirs[dir];
      if (filled.has(`${x+dy},${y-dx}`)) continue;
      const key = `${u},${v}`;
      if (!edges.has(key)) edges.set(key, new Set());
      edges.get(key).add(dir);
    }
  }
  const cuts = [];
  while (edges.size) {
    const start = edges.keys().next().value;
    let [x,y] = start.split(',').map(Number), prev;
    const points = [];
    do {
      const key = `${x},${y}`, options = edges.get(key);
      const dir = options.has((prev+3)%4) ? (prev+3)%4 : options.values().next().value;
      if (prev !== dir) points.push([10*x,10*y]);
      options.delete(dir);
      if (!options.size) edges.delete(key);
      x += dirs[dir][0]; y += dirs[dir][1]; prev = dir;
    } while (`${x},${y}` !== start);
    cuts.push(points);
  }
  return {cuts, folds:[], rects};
}

function oriented(part, turns) {
  const shape = part.d ? boxNet(part) : relief(part.pixels);
  const width = Math.max(...shape.rects.map(r => r[2]));
  const height = Math.max(...shape.rects.map(r => r[3]));
  function rotate([x,y]) {
    return [[x,y],[height-y,x],[width-x,height-y],[y,width-x]][turns];
  }
  function rect([x,y,X,Y]) {
    const [l,t] = rotate([x,y]), [r,b] = rotate([X,Y]);
    return [Math.min(l,r),Math.min(t,b),Math.max(l,r),Math.max(t,b)];
  }
  return {id:part.id, turns, width:turns%2 ? height : width, height:turns%2 ? width : height,
    rects:shape.rects.map(rect), cuts:shape.cuts.map(path => path.map(rotate)),
    folds:shape.folds.map(path => path.map(rotate)),
    pixels:part.pixels.map(([x,y,color]) => {
      const u = x*10, v = y*10 + (part.d ? 8 : 0);
      const [left,top] = rect([u,v,u+10,v+10]);
      return [left,top,color];
    })};
}

// Pre-optimised 600 x 500 nest. Apply it only when the actual parts fit,
// including their tabs, per-row silhouettes and the cutter clearance.
const nest = [
  [16,241,0],[347,281,0],[208,176,1],[36,87,3],[208,3,3],[379,110,1],
  [382,10,2],[5,414,2],[5,242,3],[172,6,0],[292,412,1],[6,4,3],[475,3,1],
  [190,257,0],[187,419,3],[551,109,2],[484,286,3],[459,76,1],[39,208,2],
  [6,106,2],[129,3,2],[554,203,2],[187,465,1],[485,457,1],[39,93,2],
];

function place(form,x,y) {
  return {...form,x,y, bounds:form.rects.map(([l,t,r,b]) => [l+x,t+y,r+x,b+y])};
}
function fits(item,placed,gap) {
  for (const other of placed) {
    if (item.x >= other.x+other.width+gap || other.x >= item.x+item.width+gap ||
        item.y >= other.y+other.height+gap || other.y >= item.y+item.height+gap) continue;
    for (const [l,t,r,b] of item.bounds) for (const [L,T,R,B] of other.bounds) {
      if (l<R+gap && L<r+gap && t<B+gap && T<b+gap) return false;
    }
  }
  return true;
}

// Bottom-left strip packing: for each x jump to the bottom of the blocking
// rectangle, rather than scanning the entire board. Try multiple strip widths.
function pack(forms,gap) {
  const measure = f => f.rects.reduce((n,[l,t,r,b]) => n+(r-l)*(b-t),0);
  const sorted = forms.slice().sort((a,b) => measure(b[0])-measure(a[0]));
  const side = Math.sqrt(sorted.reduce((n,p) => n+measure(p[0]),0));
  const minWidth = Math.max(...forms.map(([f]) => Math.min(f.width,f.height))) + 2*gap;
  let best, score = Infinity;
  for (const ratio of [1,1.16,1.28,1.44,1.6,1.85]) {
    const limit = Math.max(minWidth,Math.ceil(side*ratio));
    const items = [];
    let width = 0, height = 0;
    for (const rotations of sorted) {
      let choice, rank = Infinity;
      for (const f of rotations) {
        const last = limit - f.width - gap;
        for (let x=gap; x<=last; x+=gap) {
          let y=gap;
          for (;;) {
            let next=y;
            for (const o of items) {
              if (x>=o.x+o.width+gap || x+f.width+gap<=o.x || y>=o.y+o.height+gap || y+f.height+gap<=o.y) continue;
              for (const [l,t,r,b] of f.rects) for (const [L,T,R,B] of o.bounds) {
                if (x+l<R+gap && x+r+gap>L && y+t<B+gap && y+b+gap>T) next=Math.max(next,B+gap-t);
              }
            }
            if (next===y) break;
            y=next;
          }
          const cost = Math.max(height,y+f.height+gap) + 0.18*y + 0.025*x;
          if (cost<rank) { choice=place(f,x,y); rank=cost; }
        }
      }
      items.push(choice);
      width=Math.max(width,choice.x+choice.width+gap);
      height=Math.max(height,choice.y+choice.height+gap);
    }
    const area=width*height*(1+0.02*Math.max(width/height,height/width));
    if (area<score) { score=area; best={items,width,height}; }
  }
  return best;
}

export function layout(parts,scale,combined=false) {
  if (!parts.length) return null;
  if (!Number.isFinite(scale) || scale<=0) throw Error('Invalid print scale');
  const gap=Math.max(3,Math.ceil(3/scale));
  const forms=parts.map(part => [0,1,2,3].map(turns => oriented(part,turns)));
  let sheet;
  if (combined && forms.length===nest.length) {
    const items=nest.map(([x,y,t],i) => place(forms[i][t],x,y));
    if (items.every((p,i) => p.x>=gap && p.y>=gap && p.x+p.width<=600-gap &&
      p.y+p.height<=500-gap && fits(p,items.slice(0,i),gap))) sheet={items,width:600,height:500};
  }
  sheet ??= pack(forms,gap);
  for (const [i,p] of sheet.items.entries()) {
    if (p.x<gap || p.y<gap || p.x+p.width>sheet.width-gap || p.y+p.height>sheet.height-gap ||
        !fits(p,sheet.items.slice(0,i),gap)) throw Error(`Invalid cut layout: ${p.id}`);
  }
  return {...sheet,scale};
}
