const path=new URL('./vendor/',import.meta.url).href;
let worker, language, pending, revision=0, progress, interrupt;
export async function prepare(lang,report) {
  progress=report;
  if(language===lang && worker) return worker;
  if(pending) return pending;
  if(worker) stopOCR();
  const id=revision;
  const phases=['loading tesseract core','initializing tesseract','loading language traineddata','initializing api'];
  pending=(async()=>{
    let rejectWorker,timer;
    const fault=new Promise((_,reject)=>{
      interrupt=rejectWorker=reject;
      timer=setTimeout(()=>reject(new Error('OCR timeout')),60000);
    });
    const creation=globalThis.Tesseract.createWorker(lang,1,{
      workerPath:path+'worker.min.js',corePath:path,langPath:path,
      workerBlobURL:false,cacheMethod:'none',
      logger:({status,progress:p})=>{
        const i=phases.indexOf(status);
        if(id===revision && i>=0) progress(Math.min(100,Math.round((i+p)*25)));
      },errorHandler:rejectWorker
    });
    let instance;
    try{instance=await Promise.race([creation,fault])}
    catch(e){creation.then(late=>late.terminate(),()=>{});throw e}
    finally{clearTimeout(timer)}
    if(id!==revision){await instance.terminate();throw new DOMException('Stopped','AbortError')}
    worker=instance;
    language=lang;
    await Promise.race([instance.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'0'}),fault]);
    return instance;
  })();
  try{return await pending}finally{if(id===revision) pending=null}
}

export async function recognize(instance,canvas) {
  let timer;
  const stopped=new Promise((_,reject)=>{
    interrupt=reject;
    timer=setTimeout(()=>reject(new Error('OCR timeout')),45000);
  });
  const task=instance.recognize(canvas,{}, {text:true,blocks:true});
  const {data}=await Promise.race([task,stopped]).finally(()=>{clearTimeout(timer);interrupt=null});
  const lines=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines))
    .filter(line=>line.text.trim()).map((line,i)=>({
      id:'L'+(i+1),text:line.text.trim(),bbox:line.bbox,confidence:line.confidence,
      words:line.words.map(({text,bbox,confidence})=>({text,bbox,confidence}))
    }));
  return {lines,confidence:data.confidence};
}
export function stopOCR() {
  revision++;
  interrupt?.(new DOMException('Stopped','AbortError'));
  interrupt=null;
  worker?.terminate();
  worker=language=pending=null;
}
