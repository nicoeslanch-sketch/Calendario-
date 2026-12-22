export const fold=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const words=s=>fold(s).split(' ').filter(Boolean);

// Bounded edit distance, including transposed letters on the keyboard.
function edits(a,b,limit){
  if(a===b)return 0;
  if(!limit||Math.abs(a.length-b.length)>limit||a.length>36)return Infinity;
  let prev=Array.from({length:b.length+1},(_,i)=>i),before;
  for(let i=1;i<=a.length;i++){
    const row=[i];
    let min=i;
    for(let j=1;j<=b.length;j++){
      row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])row[j]=Math.min(row[j],before[j-2]+1);
      min=Math.min(min,row[j]);
    }
    if(min>limit)return Infinity;
    before=prev;prev=row;
  }
  return prev[b.length]<=limit?prev[b.length]:Infinity;
}
const spelling=s=>s.replace(/(.)\1{2,}/g,'$1').replace(/v/g,'b').replace(/z|c(?=[ei])/g,'s').replace(/ll/g,'y').replace(/h/g,'');
function distance(token,part){
  if(token===part)return 0;
  if(token.length<3||Math.min(token.length,part.length)<3||Math.max(token.length,part.length)<4)return Infinity;
  const score=edits(token,part,Math.max(token.length,part.length)>=7&&token.length>=5?2:1);
  if(score<=1)return score;
  return token.length>=5&&spelling(token)===spelling(part)?1.5:score;
}
export function nameLookup(people){
  const parts=new Set(people.flatMap(p=>words(p.name)));
  const cache=new Map();
  return token=>{
    if(!cache.has(token))cache.set(token,parts.has(token)||[...parts].some(w=>Number.isFinite(distance(token,w))));
    return cache.get(token);
  };
}

const shortcuts={paty:'patricia',pati:'patricia',patty:'patricia',patti:'patricia',kuants:'cuantas',cm:'como',q:'que',k:'que',ke:'que',x:'por',xfa:'porfa',porfis:'porfa',porfi:'porfa',plis:'porfa',cuants:'cuantas',
  kuantas:'cuantas',kuantos:'cuantos',cuantoas:'cuantas',cmo:'como',dnd:'donde',cuantass:'cuantas',
  lleba:'lleva',yeba:'lleva',yeva:'lleva',yebamos:'llevamos',lleban:'llevan',ufss:'ufs',uff:'uf',
  coordi:'coordinador',coord:'coordinador',supervisora:'coordinadora',ejec:'ejecutivo',ejecus:'ejecutivos',
  vtas:'ventas',vta:'venta',entrev:'entrevistas',entrv:'entrevistas',entres:'entrevistas',vendioo:'vendio',
  activ:'activacion',actv:'activacion',productiv:'productividad',produc:'productividad',prod:'productividad',prom:'promedio',sept:'septiembre'};
const corrections=words('cuantas cuantos cuanta cuanto cuando quienes quien tiene lleva llevan llevamos tiene tienen ventas venta vendido vendio entrevistas entrevista ejecutiva ejecutivo ejecutivos ejecutivas coordinador coordinadora coordinadores coordinadoras supervisora vendedor vendedora productividad activacion ultima ultimo proyeccion porcentaje cumplimiento objetivos dotacion formulario formularios semana mensual septiembre octubre noviembre diciembre pendientes');
export function normalizeQuery(input,names=new Set()){
  return words(input).map(w=>{
    if(names.has(w))return w;
    if(Object.hasOwn(shortcuts,w))return shortcuts[w];
    if(w.length<5||w.length>17||corrections.includes(w))return w;
    let best=Infinity,word=w;
    for(const key of corrections){
      const d=edits(w,key,key.length>=9&&w.length>=7?2:1);
      if(d<best){best=d;word=key;}
      else if(d===best)word=w;
    }
    return word;
  }).join(' ').replace(/\bu f s?\b/g,'uf');
}
function requestedRole(q){
  if(/\b(por|cada|segun) (coordinador|ejecutivo)/.test(q))return '';
  if(/\b(equipo|grupo|gente) de\b/.test(q))return 'coordinator';
  if(/\b(coordinadora?|supervisora?|coordi|coord)\b/.test(q))return 'coordinator';
  if(/\b(ejecutiv[oa]|vendedor[a]?|asesor[a]?)\b/.test(q))return 'executive';
  return '';
}
// A name like "Mauricio Durán" refers to a person, not automatically to a sales head.
export function personBeforeHead(query,tokens,people,heads){
  if(/\b(jefe|jefatura|gerente)\b/.test(query))return false;
  const known=nameLookup(people);
  const parts=tokens.filter(t=>known(t));
  if(!parts.some(t=>heads.some(h=>words(h).includes(t))))return false;
  if(parts.length<2&&!requestedRole(query))return false;
  return matchPeople(people,parts,query).length>0;
}
const role=p=>p.parent||p.group?'executive':'coordinator';
export const identity=p=>JSON.stringify([p.unit,role(p),p.id??p.key,p.name]);
export function matchPeople(people,tokens,query=''){
  const parts=[...new Set(tokens)];
  if(!parts.length)return [];
  const required=requestedRole(query);
  let best=Infinity,found=[];
  for(const p of people){
    if(required&&role(p)!==required)continue;
    const name=words(p.name);
    if(parts.length>name.length)continue;
    // One name word cannot satisfy two different parts of a query.
    const available=parts.map(t=>name.map(w=>distance(t,w)));
    if(available.some(row=>row.every(x=>!Number.isFinite(x))))continue;
    let score=Infinity;
    const used=new Set();
    function search(i,total){
      if(total>=score||total>best)return;
      if(i===parts.length){score=total;return;}
      available[i].forEach((cost,j)=>{
        if(!Number.isFinite(cost)||used.has(j))return;
        used.add(j);search(i+1,total+cost);used.delete(j);
      });
    }
    search(0,0);
    if(!Number.isFinite(score))continue;
    if(score<best){best=score;found=[];}
    if(score===best)found.push(p);
  }
  return found;
}
export function describeChoices(matches){
  return matches.map(p=>{
    const job=role(p)==='executive'?'Ejecutivo/a':'Coordinador/a';
    return {id:identity(p),name:p.name,unit:p.unit,parent:role(p)==='executive',group:p.group,
      label:[p.name,job,p.unit,p.group?'Equipo de '+p.group:''].filter(Boolean).join(' · ')};
  });
}
export function askWhich(choices){
  return '¿A quién te refieres? Agrega nombre y apellido, indica el cargo o elige una opción.\n'+
    choices.map((p,i)=>(i+1)+'. '+p.label).join('\n');
}
export function narrowChoices(input,options){
  const q=normalizeQuery(input);
  const index=/^(?:(?:el|la) )?(?:opcion |numero )?(\d+)$/.exec(q)?.[1];
  if(index)return options[index-1]?[options[index-1]]:options;
  const clicked=options.find(p=>fold(p.label)===fold(input));
  if(clicked)return [clicked];
  const order=/^(?:(?:el|la) )?(primer[oa]?|segund[oa]|tercer[oa]?)$/.exec(q);
  if(order){
    const pos=order[1].startsWith('prim')?0:order[1].startsWith('seg')?1:2;
    return options[pos]?[options[pos]]:options;
  }
  const job=requestedRole(q);
  const units=options.filter(p=>words(q).includes(fold(p.unit)));
  const pool=(units.length?units:options).filter(p=>!job||role(p)===job);
  const parts=words(q).filter(t=>!/^([ay]|el|la|de|del|es|en|esa|ese|me|refiero|nombre|apellido|que|dice|porfa|favor|por|equipo|coordinadora?|supervisora?|ejecutiv[oa]|vendedora?|asesora?)$/.test(t)&&!units.some(p=>fold(p.unit)===t));
  if(!parts.length)return job||units.length?pool:null;
  const matches=matchPeople(pool,parts);
  if(matches.length)return matches;
  const group=matchPeople(pool.filter(p=>p.group).map(p=>({...p,name:p.group})),parts);
  return group.length?pool.filter(p=>group.some(g=>g.id===p.id)):null;
}
