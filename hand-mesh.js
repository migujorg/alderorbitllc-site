// Software depth buffer adapted from the Fretlight SOMA renderer. Work in
// source pixels, then composite the same transparent surface in both views.
import { createRig } from './hand-rig.js';

export function createMesh(mesh, fretting) {
  const { liftHand, skin, faces, vertices } = createRig(mesh, fretting);
  const xyz = new Float32Array(vertices.length);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let depth, shading, image, stride;
  let scale;

  function allocate(w, h) {
    if (image && w <= stride && h <= canvas.height) return;
    stride = canvas.width = Math.max(stride || 0, Math.ceil(w / 64) * 64);
    canvas.height = Math.max(canvas.height, Math.ceil(h / 64) * 64);
    image = ctx.createImageData(stride, canvas.height);
    depth = new Float32Array(stride * canvas.height);
    shading = new Float32Array(depth.length);
  }

  function raster(w, h) {
    depth.fill(Infinity, 0, stride * h);
    for (let j = 0; j < faces.length; j += 3) {
      const a = faces[j]*3, b = faces[j+1]*3, c = faces[j+2]*3;
      const ax = xyz[a], ay = xyz[a+1], az = xyz[a+2];
      const bx = xyz[b], by = xyz[b+1], cx = xyz[c], cy = xyz[c+1];
      const ux = bx-ax, uy = by-ay, uz = xyz[b+2]-az;
      const vx = cx-ax, vy = cy-ay, vz = xyz[c+2]-az;
      const det = ux*vy - uy*vx;
      const area = Math.abs(det);
      if (area < .01) continue;
      const left = Math.ceil(Math.min(ax,bx,cx)), top = Math.ceil(Math.min(ay,by,cy));
      const right = Math.floor(Math.max(ax,bx,cx)), bottom = Math.floor(Math.max(ay,by,cy));
      if (right < left || top > bottom) continue;

      const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz;
      const normal = Math.sqrt(nx*nx + ny*ny + det*det);
      const diffuse = Math.max(0, (.34*nx + .52*ny + .78*det) * Math.sign(det) / normal);
      const light = .06 + .39*diffuse + .23*(1 - area/normal);
      // Barycentric edge distances keep the wire thickness independent of
      // triangle size. Suppress subpixel slivers at the silhouette.
      const edgeScale = area / (.86 * scale);
      const da = edgeScale / Math.sqrt((bx-cx)**2 + (by-cy)**2);
      const db = edgeScale / Math.sqrt(vx*vx + vy*vy);
      const dc = edgeScale / Math.sqrt(ux*ux + uy*uy);
      const wire = .66 * Math.min(1, area / (scale*scale*9));
      for (let y = top; y <= bottom; y++) {
        let i = y*stride + left;
        let s = ((left-ax)*vy - (y-ay)*vx) / det;
        let t = ((y-ay)*ux - (left-ax)*uy) / det;
        for (let x = left; x <= right; x++, i++, s += vy/det, t -= uy/det) {
          if (s < -.0001 || t < -.0001 || s+t > 1.0001) continue;
          const z = az + s*uz + t*vz;
          if (z >= depth[i]) continue;
          depth[i] = z;
          const edge = 1 - Math.min(1, da*(1-s-t), db*s, dc*t);
          shading[i] = Math.min(1, light + wire*edge);
        }
      }
    }
    const out = image.data;
    for (let y = 0; y < h; y++) {
      for (let i = y*stride; i < y*stride + w; i++) {
        const p = i*4;
        if (depth[i] === Infinity) { out[p+3] = 0; continue; }
        const rim = depth[i-1] === Infinity || depth[i+1] === Infinity ||
          depth[i-stride] === Infinity || depth[i+stride] === Infinity;
        const f = rim ? 1 : shading[i];
        out[p] = fretting ? 77 + 158*f : 4 + 166*f*f;
        out[p+1] = fretting ? 21 + 195*f*f : 91 + 164*f;
        out[p+2] = fretting ? 207 + 48*f : 194 + 61*f;
        out[p+3] = rim ? 217 : 23 + 147*f;
      }
    }
    // Bilinear sampling can reach just outside this pose's bounding box.
    // Clear the previous pose so a wider hand leaves no edge behind.
    ctx.clearRect(0,0,stride,canvas.height);
    ctx.putImageData(image, 0, 0, 0, 0, w, h);
  }

  return function pose(hand, displayScale) {
    // Oversample at the close-up's density. The full scene reuses this
    // pass, so raster cost follows the actual device and viewport.
    scale = Math.min(1.35, Math.max(.76, displayScale * 1.17));
    const points = liftHand(hand, 1920 / 1080);
    if (!points || !skin(points, xyz)) return null;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (let i = 0; i < xyz.length; i += 3) {
      const x = xyz[i]*1920, y = xyz[i+1]*1920;
      left = Math.min(left,x); right = Math.max(right,x);
      top = Math.min(top,y); bottom = Math.max(bottom,y);
    }
    left -= 2; top -= 2;
    const w = Math.ceil((right-left+2)*scale), h = Math.ceil((bottom-top+2)*scale);
    allocate(w,h);
    for (let i = 0; i < xyz.length; i += 3) {
      xyz[i] = (xyz[i]*1920 - left)*scale;
      xyz[i+1] = (xyz[i+1]*1920 - top)*scale;
      xyz[i+2] *= 1920*scale;
    }
    raster(w,h);
    return { canvas, w, h, left, top, scale };
  };
}
