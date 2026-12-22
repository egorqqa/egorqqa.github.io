import {geometry} from './overlay.js';

export function release(stream) {stream?.getTracks().forEach(track=>track.stop())}

export async function acquire() {
  if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    throw new Error('Для камеры откройте сайт по HTTPS в Chrome или Safari.');
  const video={facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}};
  try {return await navigator.mediaDevices.getUserMedia({video,audio:false})}
  catch(e) {
    if(!['OverconstrainedError','NotFoundError','TypeError'].includes(e.name)) throw e;
    return navigator.mediaDevices.getUserMedia({video:true,audio:false});
  }
}

export function cameraError(e) {
  return ({
    NotAllowedError:'Доступ к камере запрещён. Разрешите его в настройках сайта и попробуйте снова.',
    NotFoundError:'Камера не найдена. Подключите её и повторите попытку.',
    NotReadableError:'Камера занята. Закройте другие приложения с камерой.',
    SecurityError:'Браузер заблокировал камеру. Проверьте разрешения сайта.'
  })[e.name] || (e.name==='Error'?e.message:'Не удалось запустить камеру. Повторите попытку.');
}

export async function attach(video,stream,signal) {
  video.srcObject=stream;
  await new Promise((resolve,reject)=>{
    const done=err=>{
      clearTimeout(timer);
      for(const type of ['loadedmetadata','resize','canplay']) video.removeEventListener(type,ready);
      signal.removeEventListener('abort',cancel);
      if(err) reject(err); else resolve();
    };
    const ready=()=>{if(video.videoWidth && video.videoHeight && video.readyState>=2) done()};
    const cancel=()=>done(new DOMException('Stopped','AbortError'));
    const timer=setTimeout(()=>done(new Error('Нет видеосигнала. Попробуйте ещё раз.')),12000);
    signal.addEventListener('abort',cancel,{once:true});
    for(const type of ['loadedmetadata','resize','canplay']) video.addEventListener(type,ready);
    video.play().then(ready,done);
  });
}

export function region(video,s) {
  return geometry(video.videoWidth,video.videoHeight,video.clientWidth,video.clientHeight,s);
}

const tiny=document.createElement('canvas');
tiny.width=tiny.height=32;
const tinyCtx=tiny.getContext('2d',{willReadFrequently:true});
export function sample(video,g) {
  tinyCtx.drawImage(video,g.rx,g.ry,g.rw,g.rh,0,0,32,32);
  const pixels=tinyCtx.getImageData(0,0,32,32).data;
  const grey=new Uint8Array(1024);
  for(let i=0;i<1024;i++) grey[i]=(pixels[4*i]+2*pixels[4*i+1]+pixels[4*i+2])/4;
  tinyCtx.clearRect(0,0,32,32);
  return grey;
}
// A few changed lines on otherwise blank paper can be invisible in a global average.
export function moved(a,b,frame) {
  if(!a||!b) return false;
  let sum=0,large=0;
  for(let i=0;i<a.length;i++){
    const d=Math.abs(a[i]-b[i]);
    sum+=d;
    if(d>28) large++;
  }
  if(sum/a.length>10 || large/a.length>.035) return true;
  if(!frame || large<4) return false;
  const {cw,ch}=frame.g;
  let changed=0, measured=0;
  for(const {bbox:box} of frame.lines){
    const x0=Math.max(0,Math.floor(32*box.x0/cw)),y0=Math.max(0,Math.floor(32*box.y0/ch));
    const x1=Math.min(32,Math.ceil(32*box.x1/cw)),y1=Math.min(32,Math.ceil(32*box.y1/ch));
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){
      const i=32*y+x;
      if(Math.abs(a[i]-b[i])>36) changed++;
      measured++;
    }
  }
  return changed>=4 && changed>measured*.15;
}
export function snapshot(video,g) {
  const c=document.createElement('canvas');
  c.width=g.cw; c.height=g.ch;
  const ctx=c.getContext('2d');
  ctx.filter='grayscale(100%) contrast(115%)';
  ctx.drawImage(video,g.rx,g.ry,g.rw,g.rh,0,0,g.cw,g.ch);
  return c;
}
