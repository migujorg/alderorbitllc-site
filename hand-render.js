// Each set of four landmarks belongs to one digit, in detector
// order from thumb to pinky. Draw the tips last, including on curled fingers.
const colors = ['#ffce60', '#4dfaf2', '#ff75ab', '#cfacff', '#b4ff71'];
const tau = 2*Math.PI;

export function paintHand(ctx, {points, mesh, fretting}, view, joints) {
  const {x, y, k} = view;
  if (mesh) {
    const {canvas, w, h, left, top, scale} = mesh;
    ctx.drawImage(canvas, 0, 0, w, h, (left-x)*k, (top-y)*k, w*k/scale, h*k/scale);
  }
  if (!joints) return;
  const jointsXY = points.map(([u,v]) => [(u*1920-x)*k, (v*1080-y)*k]);
  const size = Math.max(1.03, Math.min(2.7, 2.55*Math.pow(k,.73)));
  ctx.lineCap = ctx.lineJoin = 'round';
  const edge = '#060d20aa';
  function node(i, radius, color, tip) {
    const [u,v] = jointsXY[i];
    ctx.beginPath();
    ctx.arc(u,v,radius,0,tau);
    ctx.fillStyle = color;
    ctx.strokeStyle = edge;
    ctx.lineWidth = .62*size;
    if (tip) {
      ctx.shadowBlur = 4*size;
      ctx.shadowColor = color;
    }
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    if (tip) {
      ctx.beginPath();
      ctx.arc(u,v,radius*.47,0,tau);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  }

  for (const [digit,color] of colors.entries()) {
    const first = digit*4+1;
    ctx.beginPath();
    ctx.moveTo(...jointsXY[0]);
    for (let j = first; j < first+4; j++) ctx.lineTo(...jointsXY[j]);
    ctx.strokeStyle = edge;
    ctx.lineWidth = size*1.9;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.stroke();
  }
  node(0, size*1.65, fretting ? '#c2a4ff' : '#57daff', true);
  for (let i = 1; i <= 20; i++) {
    if (i%4) node(i, size*1.16, colors[(i-1)>>2], false);
  }
  for (const [d,color] of colors.entries()) node((d+1)*4, size*1.96, color, true);
}

export function fingerKey(list) {
  for (const [i,name] of ['Thumb','Index','Middle','Ring','Pinky'].entries()) {
    const item = document.createElement('li');
    item.style.setProperty('--digit',colors[i]);
    item.textContent = name;
    list.append(item);
  }
}
