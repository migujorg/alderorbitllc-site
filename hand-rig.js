// Native SOMA right-hand bind mesh remapped to the 21 observed joints.
// See vendor/soma/NOTICE.txt for source, changes, units and attribution.
const add = (a,b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const mul = (a,s) => [a[0]*s, a[1]*s, a[2]*s];
const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => Math.sqrt(dot(a,a));
const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
const roots = [1,5,9,13,17];

function unit(a,fallback = [0,1,0]) {
  const n = norm(a);
  return n > 1e-9 ? mul(a,1/n) : fallback;
}

function apply(m,v) {
  return add(add(mul(m[0],v[0]),mul(m[1],v[1])),mul(m[2],v[2]));
}

// Shortest-arc rotation transports the local cross-section along the
// finger. Using the parent rotation avoids arbitrary twist at every bone.
function swing(m,axis,dir) {
  const src = apply(m,axis), v = cross(src,dir), cos = clamp(dot(src,dir),-1,1);
  if (cos < -.99999) {
    const n = unit(cross(src,Math.abs(src[0]) < .8 ? [1,0,0] : [0,1,0]));
    return m.map(col => sub(mul(n,2*dot(n,col)),col));
  }
  return m.map(col => {
    const q = cross(v,col);
    return add(col,add(q,mul(cross(v,q),1/(1+cos))));
  });
}

export function createRig(mesh, fretting) {
  const rest = Array.from({length:21},(_,i) => mesh.joints.slice(3*i,3*i+3));
  const boneLengths = rest.map((p,i) => norm(sub(p,rest[i%4 === 1 || !i ? 0 : i-1])));
  const axes = rest.map((p,i) => i%4 === 0 ? null : unit(sub(rest[i+1],p)));
  const breadth = norm(sub(rest[5],rest[17]));
  const vertices = new Float32Array(mesh.vertices), faces = new Uint16Array(mesh.faces);
  const indices = new Uint16Array(mesh.indices), weights = new Float32Array(mesh.weights);
  const xform = new Float64Array(21*12);

  function palmScale(points) {
    const lengths = [5,9,13,17].map(i => norm(sub(points[i],points[0]))/boneLengths[i]);
    lengths.push(norm(sub(points[5],points[17]))/breadth);
    return lengths.sort((a,b) => a-b)[2];
  }

  // Infer display depth while keeping every measured camera XY unchanged.
  // This take looks at the back of the picking hand. Both hands curl away
  // from the camera toward the strings.
  function liftHand(hand,aspect) {
    const points = hand.map(([x,y]) => [x,y/aspect,0]);
    const scale = palmScale(points);
    if (!(scale > 1e-6 && scale < .08)) return null;
    if (fretting) {
      // The fretting palm turns edge-on. Restore depth across the row of
      // knuckles so the palm normal stays continuous through that turn.
      const along = unit(sub(points[9],points[0]));
      const across = sub(points[5],points[17]);
      const seen = norm(cross(across,along))/(scale*(rest[5][0]-rest[17][0]));
      const depth = Math.sqrt(Math.max(.16,1-seen*seen));
      for (const i of roots) points[i][2] = scale*(rest[i][0]*depth - .26*rest[i][1]);
    }
    for (const base of roots) {
      for (let j = base+1; j <= base+3; j++) {
        const length = scale*boneLengths[j];
        const projected = Math.hypot(points[j][0]-points[j-1][0],points[j][1]-points[j-1][1]);
        const dz = Math.sqrt(Math.max(0,length*length-projected*projected));
        points[j][2] = points[j-1][2] + .8*dz;
      }
    }
    return points;
  }

  function skin(points,out) {
    const y = unit(sub(points[9],points[0]));
    const z = unit(cross(sub(points[5],points[17]),y));
    // Mirror the right-hand bind template for Pete's left hand.
    const orientation = [cross(y,z),y,fretting ? mul(z,-1) : z];
    const scale = palmScale(points);
    function set(index,m) {
      const offset = sub(points[index],apply(m,rest[index]));
      for (let axis = 0; axis < 3; axis++) {
        const k = 12*index + axis*4;
        xform[k] = m[0][axis];
        xform[k+1] = m[1][axis];
        xform[k+2] = m[2][axis];
        xform[k+3] = offset[axis];
      }
    }
    const palmWidth = fretting ? scale : norm(sub(points[5],points[17]))/breadth;
    set(0,[
      mul(orientation[0],clamp(palmWidth,.64*scale,1.35*scale)),
      mul(orientation[1],norm(sub(points[9],points[0]))/boneLengths[9]),
      mul(orientation[2],scale)
    ]);
    for (const base of roots) {
      let m = orientation;
      for (let i = base; i < base+3; i++) {
        const target = sub(points[i+1],points[i]), ax = axes[i];
        const dir = unit(target,apply(m,ax));
        m = swing(m,ax,dir);
        const axial = clamp(norm(target)/boneLengths[i+1],.28*scale,1.85*scale);
        set(i,m.map((column,k) => add(mul(column,scale),mul(dir,(axial-scale)*ax[k]))));
      }
    }
    // Blend up to four local bone transforms per vertex.
    for (let i = 0, j = 0; i < vertices.length; i += 3, j += 4) {
      const x = vertices[i], y = vertices[i+1], z = vertices[i+2];
      let a = 0, b = 0, c = 0;
      for (let q = j; q < j+4 && weights[q]; q++) {
        const k = indices[q]*12, f = weights[q];
        a += f*(x*xform[k]   + y*xform[k+1] + z*xform[k+2]  + xform[k+3]);
        b += f*(x*xform[k+4] + y*xform[k+5] + z*xform[k+6]  + xform[k+7]);
        c += f*(x*xform[k+8] + y*xform[k+9] + z*xform[k+10] + xform[k+11]);
      }
      out[i] = a; out[i+1] = b; out[i+2] = c;
    }
    return out;
  }

  return {liftHand, skin, vertices, faces};
}
