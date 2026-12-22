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

// The crop follows the visible frame overlay. The photo is captured in colour
// because the vision model reads the image itself, not OCR text.
export function region(video,s) {
  const vw=video.videoWidth,vh=video.videoHeight,w=video.clientWidth,h=video.clientHeight;
  if(!vw || !vh || !w || !h) throw new Error('Нет видеосигнала');
  const scale=Math.max(w/vw,h/vh);
  const rw=Math.min(vw,w*s.roiW/100/scale);
  const rh=Math.min(vh,h*s.roiH/100/scale);
  const cw=Math.max(1,Math.min(Math.round(rw),Math.round(s.width)));
  const ch=Math.max(1,Math.round(cw*rh/rw));
  return {rx:(vw-rw)/2,ry:(vh-rh)/2,rw,rh,cw,ch};
}

export function snapshot(video,s,photo) {
  const g=region(video,s);
  photo.width=g.cw;
  photo.height=g.ch;
  const ctx=photo.getContext('2d');
  if(!ctx) throw new Error('Canvas недоступен');
  ctx.drawImage(video,g.rx,g.ry,g.rw,g.rh,0,0,g.cw,g.ch);
  const url=photo.toDataURL('image/jpeg',0.9);
  if(!url.startsWith('data:image/jpeg;base64,')) throw new Error('Не удалось закодировать снимок');
  return {url,width:g.cw,height:g.ch};
}
