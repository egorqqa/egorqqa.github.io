// The preview and the extraction use the very same object-fit transform.
export function geometry(vw,vh,w,h,settings,fit='cover',mirror=false) {
  const scale=(fit==='cover'?Math.max:Math.min)(w/vw,h/vh);
  const x=(w-vw*scale)/2, y=(h-vh*scale)/2;
  const rw=Math.min(vw,w*settings.roiW/100/scale);
  const rh=Math.min(vh,h*settings.roiH/100/scale);
  const cw=Math.min(Math.round(rw),settings.width);
  return {vw,vh,w,h,scale,x,y,mirror,rw,rh,rx:(vw-rw)/2,ry:(vh-rh)/2,cw,ch:Math.round(cw*rh/rw)};
}

export function project({x0,y0,x1,y1},g) {
  const left=g.rx+(g.mirror?g.cw-x1:x0)*g.rw/g.cw;
  return [g.x+left*g.scale,g.y+(g.ry+y0*g.rh/g.ch)*g.scale,
    (x1-x0)*g.rw/g.cw*g.scale,(y1-y0)*g.rh/g.ch*g.scale];
}

export function draw(canvas,lines=[],g,opacity=35) {
  const ctx=canvas.getContext('2d');
  ctx.resetTransform();
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(!lines.length) return;
  const dpr=window.devicePixelRatio || 1;
  canvas.width=Math.round(g.w*dpr);
  canvas.height=Math.round(g.h*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.lineWidth=2;
  ctx.fillStyle='rgba(20,224,116,'+opacity/100+')';
  ctx.strokeStyle='#00bc62';
  for(const {bbox} of lines) {
    const [x,y,w,h]=project(bbox,g);
    ctx.fillRect(x-3,y-2,w+6,h+4);
    ctx.strokeRect(x-3,y-2,w+6,h+4);
  }
}
