export const normalize=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim().toLowerCase();
const marker=/^\s*(?:\(([A-Za-zА-Яа-яЁё]|\d{1,2})\)|([A-Za-zА-Яа-яЁё]|\d{1,2})[.):]|([○◯●□☐☑✓✔•]))\s*(.*)$/u;
export function parse(lines) {
  const options=[];
  let current;
  for(const [i,l] of lines.entries()) {
    const m=i>0 && l.text.match(marker);
    if(m){
      current={label:m[1]||m[2]||m[3],text:m[4],line_ids:[l.id]};
      options.push(current);
    }else if(current){
      current.text=(current.text+' '+l.text).trim();
      current.line_ids.push(l.id);
    }
  }
  return options;
}

export function readable({confidence,lines}) {
  const text=lines.map(l=>l.text).join(' ');
  const options=parse(lines);
  if(!Number.isFinite(confidence)||confidence<48 || text.length>9000 || lines.length>100 ||
     (text.match(/[\p{L}\d]/gu)||[]).length<4 || !lines.length ||
     lines.some(l=>l.confidence<20 || !l.bbox || l.bbox.x1<=l.bbox.x0)) return false;
  if(options.length===1 || options.some(o=>!o.text) || /(?:\.{3}|…|[,;:])$/.test(text)) return false;
  if(!options.length && !text.includes('?') &&
     /выберите|укажите вариант|choose|select|which of|из перечисленных/iu.test(text)) return false;
  return true;
}

export function identity(lines) {return JSON.stringify(lines.map(l=>normalize(l.text)))}
export function cacheKey(s,lines) {
  return JSON.stringify([s.provider,s.mode,s.mode==='proxy'?s.proxy:s.base,s.model,'v1',s.prompt,s.explain,identity(lines)]);
}
export class AnswerCache {
  #entries=new Map();
  get(key) {
    const item=this.#entries.get(key);
    if(!item) return;
    if(Date.now()-item.time>=1800000){this.#entries.delete(key);return}
    return item.value;
  }
  set(key,value) {
    this.#entries.delete(key);
    if(this.#entries.size>=100) this.#entries.delete(this.#entries.keys().next().value);
    this.#entries.set(key,{value,time:Date.now()});
  }
  clear(){this.#entries.clear()}
}

const nonempty=v=>typeof v==='string' && v.trim().length>0;
export function validate(data,id,lines) {
  if(!data || data.question_id!==id) throw new Error('ИИ вернул ID другого вопроса. Повторите анализ.');
  const {question_type:type,status,correct_options:chosen,answer,explanation,certainty}=data;
  if(!['single','multiple','boolean','open','unknown'].includes(type) ||
    !['answered','ambiguous','insufficient_data'].includes(status) ||
    !['low','medium','high'].includes(certainty) || !Array.isArray(chosen) ||
    typeof answer!=='string' || typeof explanation!=='string' ||
    (status==='answered' && !nonempty(answer)) ||
    !chosen.every(o=>o && typeof o.label==='string' && nonempty(o.text) &&
      Array.isArray(o.line_ids) && o.line_ids.every(nonempty))) throw new Error('Формат ответа ИИ неверен. Повторите анализ.');
  const result={answer,explanation,certainty,status,ids:[],options:[],warning:''};
  if(status!=='answered') return {...result,answer:status==='ambiguous'?'Вопрос неоднозначен. Оставьте в рамке один вопрос.':'Виден не весь вопрос. Покажите его целиком.'};
  const warn=()=>({...result,ids:[],warning:'Не удалось точно сопоставить строки. Проверьте ответ по тексту.'});
  if(type==='open') return chosen.length?warn():result;
  if(type==='unknown'||!chosen.length || (type!=='multiple' && chosen.length!==1)) return warn();
  const options=parse(lines);
  const seen=new Set();
  const selected=[];
  for(const opt of chosen) {
    const ids=opt.line_ids;
    const indexes=ids.map(key=>lines.findIndex(l=>l.id===key));
    if(!ids.length || indexes.some((n,i)=>n<=0 || n!==indexes[0]+i || seen.has(ids[i]))) return warn();
    const known=options.find(o=>o.line_ids[0]===ids[0]);
    if(options.length>=2) {
      if(!known || normalize(known.text)!==normalize(opt.text) ||
        (opt.label && normalize(known.label)!==normalize(opt.label)) ||
        JSON.stringify(known.line_ids)!==JSON.stringify(ids)) return warn();
    }else{
      const text=indexes.map(i=>lines[i].text).join(' ');
      if(normalize(text)!==normalize(opt.text) || /[?？]/.test(text)) return warn();
    }
    for(const key of ids) seen.add(key);
    // Keep the printed label and the entire option, even if answer is just a letter.
    selected.push(indexes.map(i=>lines[i].text.trim()).join(' '));
  }
  return {...result,ids:[...seen],options:selected};
}
