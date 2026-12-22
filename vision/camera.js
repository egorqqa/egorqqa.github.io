import {geometry} from './overlay.js';

export function release(stream) {stream?.getTracks().forEach(track=>track.stop())}

export async function acquire() {
  if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    throw new Error('Для камеры откройте сайт по HTTPS в Chrome или Safari.');
  const video={facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}};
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

// Freeze the visible question synchronously, before any asynchronous OCR work.
export function snapshot(video,g,photo) {
  photo.width=Math.round(g.rw);
  photo.height=Math.round(g.rh);
  photo.getContext('2d').drawImage(video,g.rx,g.ry,g.rw,g.rh,0,0,photo.width,photo.height);
  const c=document.createElement('canvas');
  c.width=g.cw; c.height=g.ch;
  const ctx=c.getContext('2d');
  ctx.filter='grayscale(100%) contrast(115%)';
  ctx.drawImage(photo,0,0,g.cw,g.ch);
  return c;
}
