import { createMesh } from './hand-mesh.js';
import { paintHand } from './hand-render.js';

const clamp = (v,lo,hi) => Math.max(lo, Math.min(hi,v));
const mix = (a,b,t) => a + (b-a)*t;
const interpolate = (a,b,t) => a.map((row,i) => row.map((v,j) => mix(v,b[i][j],t)));
const sides = ['fretting','picking'];

// Model dimensions are millimeters. Each view has one isotropic transform
// from the original 1920 x 1080 frame to video, strings, mask and hands.
function instrument({neckModelMm, cameraIntrinsics1920x1080}) {
  const {scaleLengthMm: length, nutSpreadMm: spread, octaveGainMm: taper} = neckModelMm;
  const [kx,ky] = cameraIntrinsics1920x1080;
  const wire = n => length * (1 - 2 ** (-n / 12));
  const cell = n => n ? (wire(n) + wire(n-1)) / 2 : 0;
  return function draw(view, matrix, mask, active) {
    const {ctx,x,y,k,dpr} = view;
    function project(distance, string) {
      const lateral = (string - 3.5) * (spread + taper*distance/length) / 5;
      const [u,v,w] = matrix.map(([a,b,,t]) => a*distance + b*lateral + t);
      return [(kx[0]*u/w + kx[2] - x)*k, (ky[1]*v/w + ky[2] - y)*k];
    }
    function stroke(a,b,width,color) {
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    function fade(string, color) {
      const from = project(0,string), end = project(594,string);
      const gradient = ctx.createLinearGradient(...from,...end);
      gradient.addColorStop(0,color);
      gradient.addColorStop(.91,color);
      gradient.addColorStop(1,'transparent');
      return gradient;
    }

    const unit = Math.max(.47,k);
    ctx.save();
    ctx.lineCap = 'round';
    for (let fret = 0; fret <= 12; fret++) {
      const distance = wire(fret);
      stroke(project(distance,.54), project(distance,6.46),
        (fret ? 1.45 : 3)*unit, fret ? '#d9fff897' : '#e3fff7de');
    }
    for (let string = 1; string <= 6; string++) {
      stroke(project(0,string), project(594,string), 1.5*unit, fade(string,'#9bf5f9b0'));
    }
    for (const note of active) {
      const {string,fret,different} = note;
      const start = project(0,string), end = project(594,string);
      const hue = different ? '#ff563b' : '#ff951f';
      ctx.shadowColor = hue;
      ctx.shadowBlur = 11*unit*dpr;
      stroke(start,end,6.3*unit,fade(string,hue+'a3'));
      ctx.shadowBlur = 4*unit*dpr;
      stroke(start,end,3.4*unit,fade(string,different ? '#ff7050' : '#ffbe47'));
      ctx.shadowBlur = 0;
      stroke(start,end,1.65*unit,fade(string,'#fffbcc'));

      const [u,v] = project(cell(fret),string);
      const r = Math.max(4.6,10*k);
      ctx.beginPath();
      ctx.arc(u,v,r,0,2*Math.PI);
      ctx.fillStyle = hue;
      ctx.shadowColor = hue;
      ctx.shadowBlur = 12*unit*dpr;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff5d5';
      ctx.lineWidth = 1.8*unit;
      ctx.stroke();
      if (different) {
        ctx.beginPath();
        ctx.arc(u,v,r*1.64,0,2*Math.PI);
        ctx.strokeStyle = '#ff8060';
        ctx.lineWidth = 2.8*unit;
        ctx.stroke();
      }
    }

    // Only erase the instrument. The real fingers and the two independently
    // switchable hand layers remain in front of the glowing strings.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(mask,-x*k,-y*k,1920*k,1080*k);
    ctx.globalCompositeOperation = 'source-over';
    if (view.side !== 'picking') {
      const size = clamp(k*19, 9, 15);
      ctx.font = '600 '+size+'px JetBrains,monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const fret of [1,3,5,7,9,12]) {
        const [u,v] = project(cell(fret),8.3);
        if (u < size || v < size || u > view.width-size || v > view.height-size) continue;
        if (view.side && u < 106 && v < 34) continue;
        ctx.beginPath();
        ctx.roundRect(u-size*.86, v-size*.8, size*1.72, size*1.6, size*.45);
        ctx.fillStyle = '#060b12be';
        ctx.fill();
        ctx.fillStyle = '#f5ffff';
        ctx.fillText(fret,u,v+.3);
      }
    }
    ctx.restore();
  };
}

// Average the whole hand over a centered 21-frame window. The crop follows
// long movements without following a single pluck, even after a random seek.
function centers(frames, side) {
  const means = frames.map(frame => {
    const {points} = frame.hands[side];
    return points.reduce(([x,y],[u,v]) => [x+u*1920/21,y+v*1080/21],[0,0]);
  });
  return means.map((_,i) => {
    let x = 0, y = 0, sum = 0;
    for (let j = -10; j <= 10; j++) {
      const weight = 11-Math.abs(j);
      const [u,v] = means[clamp(i+j,0,means.length-1)];
      x += u*weight; y += v*weight; sum += weight;
    }
    return [x/sum, y/sum];
  });
}

function makeView(feed, side, frames) {
  const canvas = feed.querySelector('.tracking');
  const crop = feed.querySelector('.crop');
  return {
    side, canvas, crop, ctx: canvas.getContext('2d'),
    film: crop?.getContext('2d',{alpha:false}),
    centers: side && centers(frames,side)
  };
}

function place(view, index, video) {
  const {side,width,height} = view;
  const aspect = width/height;
  let h, cx, cy;
  if (side) {
    const [u,v] = view.centers[index];
    const fret = side === 'fretting';
    h = Math.max(fret ? 331 : 305, 382/aspect);
    // Reserve clearance above the fingerboard and thumb for the feed
    // labels, including during the widest reaches on a narrow phone.
    const offset = fret ? clamp(350-1.4*width,61,140) : clamp(370-1.4*width,52,135);
    cx = u-offset;
    cy = fret ? v+24 : v-5;
  } else {
    h = Math.min(1080, 1920/aspect);
    cx = 1120;
    cy = 1080-h/2;
  }
  const w = h*aspect;
  view.k = height/h;
  view.x = clamp(cx-w/2,0,1920-w);
  view.y = clamp(cy-h/2,0,1080-h);
  if (!side) {
    const {x,y,k} = view;
    Object.assign(video.style, {width:1920*k+'px',height:1080*k+'px',left:-x*k+'px',top:-y*k+'px'});
  }
}

export function optics(video, data, mesh) {
  const frames = data.framesGeometry;
  const drawBoard = instrument(data);
  const views = Array.from(document.querySelectorAll('.feed'), (el,i) => makeView(el,sides[i-1],frames));
  const models = sides.map(side => createMesh(mesh,side === 'fretting'));
  const mask = document.createElement('canvas');
  mask.width = 320; mask.height = 180;
  const cut = mask.getContext('2d');
  // Sheet music covers the bottom of the guitar throughout this take.
  const sheet = cut.createLinearGradient(0,164,0,169);
  sheet.addColorStop(0,'transparent');
  sheet.addColorStop(1,'black');
  const poster = new Image();
  poster.src = video.poster;
  let last = -1;
  function resize() {
    for (const view of views) {
      const {width,height} = view.canvas.getBoundingClientRect();
      const dpr = Math.min(2, Math.max(1.12,window.devicePixelRatio));
      Object.assign(view,{width,height,dpr});
      for (const ctx of [view.ctx,view.film]) {
        if (!ctx) continue;
        const w = Math.round(width*dpr), h = Math.round(height*dpr);
        if (ctx.canvas.width !== w) ctx.canvas.width = w;
        if (ctx.canvas.height !== h) ctx.canvas.height = h;
        ctx.setTransform(ctx.canvas.width/width,0,0,ctx.canvas.height/height,0,0);
      }
      place(view,0,video);
    }
    last = -1;
  }

  function draw(index, sample, active, layers) {
    const source = video.readyState >= 2 ? video : poster;
    if (source === poster && (last !== -1 || !poster.naturalWidth)) return;
    // The supplied poster was taken at frame 6162, 2.08 s into the clip.
    if (source === poster) index = sample = 52;
    if (index !== last) {
      cut.clearRect(0,0,320,180);
      cut.fillStyle = sheet;
      cut.fillRect(0,164,320,16);
      cut.fillStyle = 'black';
      for (const [row,start,end] of frames[index].handMaskRuns320x180) {
        cut.fillRect(start,row,end-start,1);
      }
      for (const v of views) {
        if (!v.side) continue;
        place(v,index,video);
        v.film.drawImage(source,v.x,v.y,v.width/v.k,v.height/v.k,0,0,v.width,v.height);
      }
      last = index;
    }
    const base = Math.floor(sample), fraction = sample-base;
    const frame = frames[base], next = frames[base+1] || frame;
    const neck = interpolate(frame.T_neck,next.T_neck,fraction);
    const hands = sides.map((side,i) => {
      const points = interpolate(frame.hands[side].points,next.hands[side].points,fraction);
      return {side,points,fretting:i === 0,mesh:layers.mesh && models[i](points,views[i+1].k*views[i+1].dpr)};
    });
    for (const view of views) {
      view.ctx.clearRect(0,0,view.width,view.height);
      if (layers.strings) drawBoard(view,neck,mask,active);
      for (const hand of hands) {
        if (!view.side || view.side === hand.side) paintHand(view.ctx,hand,view,layers.joints);
      }
    }
  }
  return {resize,draw};
}
