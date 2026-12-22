import {decode,endpoint} from '../llm.js';
import {identity,readable,AnswerCache} from '../question.js';
import {geometry,project} from '../overlay.js';
import {moved} from '../camera.js';
import {prepare,recognize,stopOCR} from '../ocr.js';

let count=0;
const errors=[];
function check(condition,label){
  count++;
  if(!condition) errors.push(label);
}
function mustFail(fn,name){try{fn();check(false,name)}catch{check(true,name)}}
const report=document.querySelector('#report');
function mockAPI(f){
  const payload={question_id:f.id,...f.expected,certainty:'high',explanation:''};
  return {choices:[{message:{content:JSON.stringify(payload)}}]};
}
try{
  const fixtures=await (await fetch('./fixtures.json')).json();
  for(const f of fixtures){
    const lines=f.lines.map((text,i)=>({id:'L'+(i+1),text,bbox:{x0:1,y0:i*40,x1:50,y1:i*40+30},confidence:95}));
    const api=mockAPI(f);
    const raw=api.choices[0].message.content;
    const out=decode(raw,f.id,lines);
    const ids=f.expected.correct_options.flatMap(o=>o.line_ids);
    check(out.ids.join()===ids.join() && !out.warning,f.id+' · выбранные строки');
    const printed=f.expected.correct_options.map(o=>o.line_ids.map(id=>f.lines[Number(id.slice(1))-1]).join(' '));
    check(JSON.stringify(out.options)===JSON.stringify(printed),f.id+' · текст вариантов в диалоге');
    check(out.status===f.expected.status && (out.status!=='answered'||out.answer===f.expected.answer),f.id+' · ответ');
    check(readable({lines,confidence:95})===(out.status!=='insufficient_data'),f.id+' · полнота вопроса');
    if(ids.length){
      for(const field of ['text','line_ids']){
        const bad=JSON.parse(raw);
        bad.correct_options[0][field]=field==='text'?'unrelated':['L999'];
        const result=decode(JSON.stringify(bad),f.id,lines);
        check(!result.ids.length && !result.options.length && result.warning,f.id+' · отказ при ошибке '+field);
      }
    }
  }
  mustFail(()=>decode('oops','q1',[]),'JSON');
  mustFail(()=>decode(mockAPI(fixtures[0]).choices[0].message.content,'q2',[]),'question_id');
  check(endpoint({base:'https://example.org/v1/'})==='https://example.org/v1/chat/completions','Путь v1');
  mustFail(()=>endpoint({base:'http://example.org/'}),'HTTP');
  mustFail(()=>endpoint({base:'https://example.org/?key=x'}),'URL с параметрами');
  check(identity([{text:'  Ё   Ж'}])===identity([{text:'ё ж'}]),'NFC');
  check(identity([{text:'-1'}])!==identity([{text:'1'}]),'Знак числа');
  const cache=new AnswerCache();
  for(let i=0;i<101;i++) cache.set(i,i);
  check(cache.get(0)===undefined&&cache.get(100)===100,'Размер кеша');
  const now=Date.now;
  try{Date.now=()=>now()+1800001;check(cache.get(100)===undefined,'TTL')}finally{Date.now=now}
  check(moved([0,0],[90,90])&&!moved([4,3],[6,7]),'Движение');
  const white=new Uint8Array(1024).fill(255),marked=white.slice();
  marked.fill(60,0,6);
  check(moved(white,marked,{g:{cw:320,ch:320},lines:[{bbox:{x0:0,x1:100,y0:0,y1:20}}]}),'Смена текста на пустом листе');
  for(const [vw,vh,w,h] of [[1920,1080,360,540],[720,1280,740,330],[1280,720,640,360]]){
    for(const fit of ['cover','contain']) for(const mirror of [false,true]){
      const g=geometry(vw,vh,w,h,{width:640,roiW:85,roiH:65},fit,mirror);
      const box=project({x0:0,y0:g.ch/4,x1:g.cw/4,y1:g.ch/2},g);
      const rw=Math.min(w*.85,vw*g.scale),rh=Math.min(h*.65,vh*g.scale);
      const expected=[w/2+(mirror?.25:-.5)*rw,h/2-rh/4,rw/4,rh/4];
      check(box.every((v,i)=>Math.abs(v-expected[i])<.001),'Проекция '+fit+' '+w+' '+mirror);
    }
  }
  report.textContent=fixtures.length+' вопроса · '+(count-errors.length)+' из '+count+' проверок прошли.\n'+errors.join('\n');
}catch(e){report.textContent='Ошибка теста · '+e.message}
report.className='done';

function distance(a,b){
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];
    for(let j=1;j<=b.length;j++) next.push(Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]!==b[j-1])));
    row=next;
  }
  return row[b.length];
}
document.querySelector('#ocr').onclick=async e=>{
  const out=document.querySelector('#ocrResults'),button=e.currentTarget;
  button.disabled=true;out.textContent='Загрузка…';
  try{
    const worker=await prepare('rus+eng',p=>out.textContent='Загрузка OCR '+p+'%');
    out.textContent='';
    for(const lines of [['Столица России?','А. Казань','Б. Москва'],['Capital of Italy?','A. Rome','B. London']]){
      const canvas=document.createElement('canvas');
      canvas.width=760;canvas.height=310;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,760,310);
      ctx.fillStyle='black';ctx.font='44px Arial';
      lines.forEach((s,i)=>ctx.fillText(s,42,70+i*90));
      const data=await recognize(worker,canvas);
      const text=data.lines.map(l=>l.text).join('\n'),ref=lines.join('\n');
      out.textContent+=text+'\nCER '+(distance(ref,text)/ref.length*100).toFixed(1)+'% · рамок '+data.lines.filter(l=>l.bbox?.x1>l.bbox?.x0).length+'\n\n';
    }
  }catch{out.textContent='Не удалось запустить OCR.'}finally{stopOCR();button.disabled=false}
};
