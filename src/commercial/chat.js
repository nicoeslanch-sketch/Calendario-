import { chapters } from './help-content.js';
import { UNITS, fmt, ratio, labelWeek, today, offsetDay, showDay } from './model.js';
import { covers, indicators, pct, currentMonth } from './insights.js';
import { sumUf } from './uf-daily.js';

const fold = s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const words = s=>fold(s).split(' ').filter(Boolean);
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const vocabulary={
  uf:'uf ufs suf sufs fomento facturado facturacion monto producido produccion',
  interview:'entrevista entrevistas entrev entrevstas entrevistas entevistas citas realizadas entrevistados',
  sale:'ventas venta vendido vendidos vendidas vendio vendieron cierres negocios contratos',
  closing:'cierre conversion efectividad tasa porcentaje ratio',
  productivity:'productividad rendimiento promedio',
  target:'meta metas objetivo objetivos alcanzar llegar cumplimiento avance falta faltan brecha',
  coordinator:'coordinador coordinadora coordinadores coordinadoras coord supervisor supervisores',
  executive:'ejecutivo ejecutivos ejecutiva ejecutivas vendedores vendedor vendedora asesor asesores',
  team:'unidad unidades equipo equipos jefe jefes jefatura gerencia gerente global general sucursal jefaturas gabriel luca',
  roster:'dotacion personal integrantes personas activos activo vigente vigentes licencias licencia curso cursos vacaciones inactivos inactivo',
  form:'formulario formularios enlace enlaces link links enviado enviado enviados enviada enviadas contestado contesto contestaron respondio respondieron reportar reportaron envio enviaron pendientes pendiente responder respondido falta faltan respuestas reportes recibidos respondido',
  task:'tareas tarea compromiso compromisos completados atrasados vencidos acuerdos minuta minutas',
  plan:'plan proyeccion proyecciones proyectado proyectadas proyectados estimadas planificado',
  overview:'indicador indicadores resumen estadisticas resultados comparativo resultado resultados kpi kpis vamos rendimiento balance',
  help:'como donde puedo ayuda usar funciona descargar enviar crear editar agregar eliminar agendar programar compartir guardar cerrar revisar archivar mover hacer configurar definir',
  calendar:'calendario reunion agenda agendar actividad evento',
  history:'historial reporte reportes excel pdf informe informes correo',
  month:'mes mensual acumulado acumulada mensuales', week:'semana semanal semanas',day:'hoy ayer dia fecha', daily:'diario diaria', preliminary:'preliminar preliminares',
  previous:'anterior pasada pasado ultima ultimo', approved:'aprobado aprobada aprobadas aprobados confirmadas confirmado definitivos',
  by:'por cada segun desglose desglosado separado separadas detalle desglosa desglosadas separa separar',
};
function near(a,b) {
  if(a===b)return true;
  if(Math.max(a.length,b.length)<4 || Math.abs(a.length-b.length)>1)return false;
  if(a.length<b.length) return near(b,a);
  let i=0;
  while(a[i]===b[i]) i++;
  return a.length>b.length?a.slice(i+1)===b.slice(i):
    a.slice(i+1)===b.slice(i+1)||(a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
}
const aliases=Object.fromEntries(Object.entries(vocabulary).map(([k,v])=>[k,v.split(' ')]));
const metrics=['uf','interview','sale','closing','productivity','target','plan','overview','task','form','roster'];
const groupKeys=['executive','coordinator','team'];
const timeKeys=['month','week','day','previous','daily'];
const stop=new Set(words('la los las del en de el es a y al que con quien quienes cuantos cuantas cuanto cuanta llevo lleva llevan tenemos tiene tienen van va este esta mis mi un una se le les por favor me dime muestra mostrar dame hay han hasta son sus su ha hizo hicieron registrar ya total todos todo toda para ver sin mas mejor hola tal buenas dias llevamos llevas realizado registrados registradas suman sumamos estamos andan acumulados acumuladas decir saber necesito quiero informacion he hacemos puedes quisiera actualmente ahora respecto tenido lograron trabajando cantidad cual cuales durante nos nuestros nuestras uno actualizado cada versus vs entre contra comparacion compara comparar comparame mostrarme muestrame indicame desglosame desglosar desglosado desglosadas segun solo solos solamente tambien registra registran mescomercial comercial parciales reportado reportada ganando primero primera mayor mayores lider lidera ranking top ordena ordenados menor mejorado punta puntero menos vendiendo llevada llevabamos datos tres ambos general nivel consolidado asi ahi desde todas jv aun todavia quedo queda quedan voy listame comparalos valor debo debiera hoydia gestion resto'));

function parse(input,names) {
  const tags=new Set(), unknown=[];
  for(const word of words(input)){
    if(stop.has(word)||/^\d+$/.test(word))continue;
    let keys=Object.keys(aliases).filter(k=>aliases[k].includes(word));
    if(!keys.length && !names.has(word) && !months.includes(word)){
      if(['cuantos','cuantas','cuanto','llevan','llevamos','tenemos','quienes','muestrame'].some(v=>near(word,v)))continue;
      keys=Object.keys(aliases).filter(k=>aliases[k].some(v=>v.length>=5&&near(word,v)));
    }
    if(keys.length) keys.forEach(k=>tags.add(k));
    else if(!months.includes(word)&&word.length>=3) unknown.push(word);
  }
  if(/\b(por|cada|segun|desglosa|desglosame)\b/.test(input))tags.add('by');
  if(/\b(por dia|dia a dia|cada dia|por fecha)\b/.test(input)){
    tags.delete('day');
    tags.add('daily');
  }
  if(/respon|formulario|reportar/.test(input) && !/meta|objetivo/.test(input))tags.delete('target');
  if(tags.has('task') || tags.has('target'))tags.delete('form');
  if(tags.has('target') && !/cierre|conversion/.test(input))tags.delete('closing');
  if(tags.has('overview') && metrics.some(k=>k!=='overview'&&tags.has(k)))tags.delete('overview');
  return {tags,unknown};
}
const hints='Puedes preguntar “UF del mes”, “entrevistas por coordinador”, “quién falta por responder” o “cómo envío un formulario”. Luego puedes preguntar “¿y por ejecutivo?” o “¿y ayer?”.';
function help(has,query) {
  const id=has('history')?'historial':has('task')?'minutas':/cerrar|archivar/.test(query)?'cierre':has('calendar')?'calendario':has('form')?'formularios':has('roster')||has('executive')?'dotacion':has('interview')?'entrevistas':has('month')||has('plan')||has('target')||has('uf')?'proyeccion':'inicio';
  const c=chapters.find(ch=>ch.id===id);
  return [c.title,c.intro,...c.steps.map((s,i)=>(i+1)+'. '+s),c.example].join('\n').replace(/<[^>]+>/g,'');
}
function matchPeople(people,tokens){
  const score=p=>tokens.reduce((n,t)=>n+(words(p.name).includes(t)?3:words(p.name).some(w=>near(w,t))?2:0),0);
  const scored=people.map(p=>[p,score(p)]);
  const max=Math.max(0,...scored.map(([,s])=>s));
  return scored.filter(([,s])=>s===max && s>0).map(([p])=>p);
}
function describe(m,has,person=false) {
  const result=[];
  if(has('overview')||has('uf')||has('target')||has('plan')){
    result.push(fmt(m.uf)+' UF');
    if(has('plan')) result.push(fmt(sumUf(m.items.map(i=>person?i.ufPlan:i.projection.ufPlan)))+' UF proyectadas');
    if(!person&&(has('target')||has('overview'))) result.push('meta '+fmt(m.target)+' UF · '+pct(m.attainment)+(m.uf!=null&&m.target!=null?' · faltan '+fmt(Math.max(0,m.target-m.uf))+' UF':''));
  }
  if(has('overview')||has('interview')||has('closing')) result.push(fmt(m.real)+' entrevistas · plan '+fmt(m.plan));
  if(has('overview')||has('sale')||has('closing')) result.push(fmt(m.sales)+' ventas · cierre '+pct(m.closing));
  if(!person&&(has('overview')||has('productivity')))result.push(fmt(m.productivity)+' UF por activo');
  if(!person&&(has('overview')||has('task')))result.push('compromisos '+m.done+'/'+m.tasks+' · '+pct(ratio(m.done,m.tasks)));
  if(!person&&has('form')&&!has('target')) {
    const names=list=>[...new Set(list.map(i=>i.f.name))].join(', ');
    result.push('sin respuesta '+m.pending.length+' '+names(m.pending)+' · por revisar '+m.received.length+' '+names(m.received));
  }
  return result.join(' · ')||'Sin indicador aplicable a ese nivel.';
}
// Keep query selections in this chat only. Recompute all figures from the fresh context.
export function createConversation(){
  let last=null,selection='';
  return {
    reset(){ last=null; },
    ask(input,ctx){
      const next=JSON.stringify([ctx.teams.map(t=>t.unit),ctx.month,ctx.range,ctx.week,ctx.confirmed]);
      if(next!==selection)last=null;
      selection=next;
      return answer(input,ctx,last,state=>{last=state;});
    }
  };
}
function ranking(entries,key){
  const available=entries.filter(e=>e[key]!=null).sort((a,b)=>b[key]-a[key]);
  if(!available.length)return 'Sin cifras suficientes para ordenar.';
  const suffix={uf:' UF',real:' entrevistas',sales:' ventas',closing:' % de cierre',attainment:' % de meta',productivity:' UF por activo'};
  return available.map((e,i)=>`${i+1}. ${e.name} · ${fmt(e[key])}${suffix[key]}`).join('\n')+
    (available.length<entries.length?'\nSin dato · '+(entries.length-available.length):'');
}
export function answer(input,ctx,last=null,remember=()=>{}) {
  const query=fold(input).replace(/\bu f s?\b/g,'uf').replace(/\bventa[s]? cerradas?\b/g,'ventas');
  if(!query||['hola','ayuda','que puedo preguntar','que puedes hacer'].includes(query))return hints;
  if(/^(reiniciar|borrar contexto|nueva consulta|empezar de nuevo)$/.test(query)){
    remember(null);
    return 'Listo. '+hints;
  }
  if(/quien es (el )?gerente|quien es gabriel|como entrar a gerencia/.test(query))return 'Gabriel De Luca es el gerente de Santa Clara. Abre su tarjeta en la portada para ver las tres unidades.';
  const people=ctx.teams.flatMap(t=>[...new Map([...t.weeks.flatMap(w=>w.forms.flatMap(f=>[{id:f.coordinator,name:f.name},...f.roster])),...t.roster].map(p=>[p.id,{...p,unit:t.unit}])).values()]);
  const names=new Set([...Object.keys(UNITS),...Object.values(UNITS),...people.map(p=>p.name)].flatMap(words));
  const {tags,unknown}=parse(query,names);
  const has=k=>tags.has(k);
  const ranked=/\b(ranking|top|lidera|primero|primera|mas|mayor|puntero|ordena|mejor)\b/.test(query);
  if(/calcula|formula del|significa|que es/.test(query)&&has('closing'))return 'El porcentaje de cierre es ventas cerradas dividido por entrevistas realizadas, multiplicado por 100. Con 2 ventas y 8 entrevistas es 25 %. Si faltan ventas o no hay entrevistas se muestra —.';
  if(/calcula|significa|que es/.test(query)&&has('productivity'))return 'La productividad divide las UF del período por el número de ejecutivos activos únicos.';
  if(has('help') && /gerencia|vision general|gabriel/.test(query))return 'En la portada elige Gabriel De Luca. Selecciona el mes o una semana y abre una jefatura. Despliega un coordinador para ver sus ejecutivos. Elige Aprobados y ajustes para excluir respuestas pendientes de revisión.';
  if(has('help') && !/\b(vamos|va|van|lleva|llevamos|llevan|estamos|andan|esta|estan)\b/.test(query))return help(has,query);
  const isHead=(n,t)=>fold(n)===t||(!names.has(t)&&near(fold(n),t));
  let heads=Object.keys(UNITS).filter(unit=>[unit,...words(UNITS[unit])].some(n=>unknown.some(t=>isHead(n,t))));
  const global=/\b(gerencia|global|general|todos|todas|tres unidades|consolidado|por jefe|por unidad|por equipo)\b/.test(query);
  const tokens=unknown.filter(t=>!heads.some(h=>[h,...words(UNITS[h])].some(n=>isHead(n,t))));
  const monthIndex=months.findIndex(m=>words(query).includes(m));
  let monthName=monthIndex;
  let year=query.match(/\b20\d{2}\b/)?.[0];
  let explicitDate=/\b(\d{1,2})[/-](\d{1,2})[/-](20\d\d)\b/.exec(input);
  let yesterday=query.includes('ayer');
  const hasTime=timeKeys.some(k=>k!=='daily'&&has(k))||monthIndex>=0||!!explicitDate;
  const follow=last && (/^y\b|^tambien\b|^por\b|^solo\b|^ahora\b/.test(query)||!metrics.some(has));
  if(follow){
    if(!metrics.some(has))last.metrics.forEach(k=>tags.add(k));
    if(!hasTime){
      last.time.filter(k=>!has('daily')||k!=='day').forEach(k=>tags.add(k));
      ({monthName,year,explicitDate,yesterday}=last);
      if(has('daily'))explicitDate=null;
    }
    if(!has('approved')&&!has('preliminary')&&last.approved)tags.add('approved');
    if(!heads.length&&!global&&!tokens.length)heads=last.heads;
    if(!has('daily')&&!groupKeys.some(has)&&!global&&!tokens.length && !heads.some(h=>!last.heads.includes(h)))last.groups.forEach(k=>tags.add(k));
  }
  if(!metrics.some(has)&&ranked)tags.add('uf');
  if(!metrics.some(has)&&(has('executive')||has('coordinator')))tags.add('roster');
  if(!metrics.some(has)&&heads.length)tags.add('overview');
  if(!metrics.some(has))return hints;
  const teams=ctx.teams.filter(t=>!heads.length||heads.includes(t.unit));
  if(!teams.length || heads.some(h=>!teams.some(t=>t.unit===h)))return 'Esa unidad queda fuera de esta vista.';
  const pool=people.filter(p=>teams.some(t=>t.unit===p.unit));
  const matches=matchPeople(pool,tokens);
  const state={metrics:metrics.filter(has),time:timeKeys.filter(has),groups:groupKeys.filter(has),heads,monthName,year,explicitDate,yesterday,approved:has('approved')};
  if(matches.length>1){
    remember(state);
    return '¿A quién te refieres? Agrega nombre y apellido.\n'+matches.slice(0,8).map(p=>p.name+' · '+p.unit).join('\n');
  }
  let p=matches[0];
  if(p && tokens.some(t=>!words(p.name).some(n=>near(n,t))))return 'No encontré ese nombre completo. Prueba con un apellido.';
  if(!p&&tokens.length)return 'No pude identificar “'+tokens.join(' ')+'”. Prueba con nombre y apellido o con la unidad. '+hints;
  if(follow&&!tokens.length&&!global && !has('coordinator') && last.person && !(last.person.parent&&has('executive'))){
    p=pool.find(e=>e.unit===last.person.unit&&e.id===last.person.id);
  }
  if(p?.parent && (has('task')||has('productivity')||has('target')) && !has('overview'))return 'Ese indicador se registra por coordinador o unidad.';
  if(p)state.heads=[p.unit];
  if(explicitDate){
    const iso=[explicitDate[3],explicitDate[2].padStart(2,'0'),explicitDate[1].padStart(2,'0')].join('-');
    if(!Number.isFinite(Date.parse(iso))||new Date(iso).toISOString().slice(0,10)!==iso)return 'Revisa la fecha. Usa el formato día/mes/año.';
  }
  remember({...state,person:p?{unit:p.unit,id:p.id,parent:p.parent}:null});
  const roster=has('roster')&&!metrics.some(k=>k!=='roster'&&has(k));
  const key=has('target')?'attainment':has('closing')?'closing':has('productivity')?'productivity':has('sale')?'sales':has('interview')?'real':'uf';
  const texts=[],values=[],leaders=[];
  for(const t of teams){
    if(p && p.unit!==t.unit)continue;
    const person=p?(p.parent?{executive:p.id}:{coordinator:p.id}):{};
    if(roster){
      const group=t.roster.filter(e=>!p||e.parent===p.id||e.id===p.id);
      const counts=['Activo','Licencia','Curso','Vacaciones','Inactivo','Finiquitado'].map(k=>k+' '+group.filter(e=>e.parent&&e.status===k).length);
      const list=has('coordinator')?group.filter(e=>!e.parent&&e.status==='Activo').map(c=>c.name+' · '+group.filter(e=>e.parent===c.id&&e.status==='Activo').length+' activos'):[];
      texts.push([t.unit+(p?' · '+p.name:'')+' · '+group.filter(e=>!e.parent&&e.status==='Activo').length+' coordinadores activos','Ejecutivos · '+counts.join(' · '),...list].join('\n'));
      continue;
    }
    let month=ctx.month||currentMonth(t);
    if(monthName>=0)month=(year||month.slice(0,4))+'-'+String(monthName+1).padStart(2,'0');
    else if(has('month')&&has('previous')) month=offsetDay(month+'-01',-1).slice(0,7);
    const date=explicitDate?[explicitDate[3],explicitDate[2].padStart(2,'0'),explicitDate[1].padStart(2,'0')].join('-'):offsetDay(today(),yesterday?-1:0);
    const week=ctx.range?t.weeks.find(w=>w.start_date+'/'+w.end_date===ctx.range):t.weeks.find(w=>w.id===ctx.week);
    const selected=has('week')?(has('previous')?t.weeks.filter(w=>w.end_date<(week?.start_date??today())).sort((a,b)=>b.end_date.localeCompare(a.end_date))[0]:t.weeks.find(w=>covers(w,today()))):week;
    const weekly=!has('month')&&monthName<0&&(has('week')||ctx.week||ctx.range);
    const period=has('day')||explicitDate?{day:date}:weekly?{week:selected?.id||'missing'}:{month};
    const filter={...person,...period,confirmed:ctx.confirmed||has('approved')};
    const m=indicators(t,filter);
    const label=t.unit+' · '+(p?p.name+' · ':'')+(period.day?showDay(date):weekly?selected?labelWeek(selected):'Sin semana':month);
    if(!m.items.length && !(has('target')&&m.target!=null)){
      texts.push(label+' · Sin registros.');
      if(ranked&&!has('coordinator')&&!has('executive'))leaders.push({name:UNITS[t.unit]});
      continue;
    }
    values.push(m);
    const lines=[label,describe(m,has,!!p?.parent)];
    if(has('daily')){
      const days=new Set();
      for(const {w} of m.items)for(let d=w.start_date,n=0;d<=w.end_date && n<=90;d=offsetDay(d,1),n++)days.add(d);
      const dated=[];
      for(const day of [...days].sort()){
        const dayResult=indicators(t,{...filter,day});
        if([dayResult.uf,dayResult.sales,dayResult.real].every(x=>x==null))continue;
        dated.push(dayResult.uf);
        lines.push(showDay(day)+' · '+describe(dayResult,has,!!p?.parent));
      }
      if(!dated.length)lines.push('Sin registros con fecha.');
      if(sumUf(dated)!==m.uf && m.uf!=null)lines.push('La suma diaria difiere del total. Hay UF sin fecha o ajustes semanales.');
    }
    if((has('by')||!p)&&(has('executive')||has('coordinator'))&&!p?.parent){
      const exec=has('executive');
      const list=new Map(m.items.flatMap(i=>exec?i.f.roster.map(e=>[e.id,e.name]):[[i.f.coordinator,i.f.name]]));
      const scores=[];
      for(const [id,name] of list){
        const detail=indicators(t,{...filter,[exec?'executive':'coordinator']:id});
        if(ranked)scores.push({name,...detail});
        else lines.push(name+' · '+describe(detail,has,exec));
      }
      if(ranked)leaders.push(...scores.map(e=>({...e,name:e.name+(teams.length>1?' · '+t.unit:'')})));
    } else if(ranked)leaders.push({name:UNITS[t.unit]+' · '+t.unit,...m});
    if(m.received.length) lines.push(m.received.length+' por revisar · '+(filter.confirmed?'excluidos':'incluidos como preliminares'));
    if(m.manual) lines.push('Hay ajustes de jefatura. El detalle por ejecutivo solo usa formularios.');
    texts.push(lines.join('\n'));
  }
  if(values.length>1){
    const sum=k=>sumUf(values.map(m=>m[k]));
    texts.unshift('Consolidado · '+values.length+' unidades con datos · '+fmt(sum('uf'))+' UF · '+fmt(sum('real'))+' entrevistas · cierre '+pct(values.some(m=>m.items.some(i=>i.missingSales))?null:ratio(sum('sales'),sum('real'))));
  }
  if(leaders.length)texts.unshift('De mayor a menor · '+ranking(leaders,key));
  return texts.join('\n\n')+(!roster?'\n\n— indica dato faltante o sin base de cálculo.':'');
}
export function mountChat(context,scope='') {
  const chat=createConversation();
  const host=document.createElement('div');
  host.className='pdr-assistant';
  host.innerHTML=`<section hidden aria-label="Asistente comercial"><header><div>Asistente comercial<small></small></div><button class="chat-reset">Reiniciar</button><button aria-label="Cerrar asistente">×</button></header>
    <div role="log" aria-live="polite"></div><div class="prompts"><button>UF del mes</button><button>Entrevistas por coordinador</button><button>Ayuda</button></div>
    <form><input aria-label="Pregunta comercial" maxlength="250" placeholder="Escribe una pregunta…" required><button type="submit">Enviar</button></form></section>
    <button class="bubble" aria-expanded="false" aria-label="Abrir asistente comercial"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 15a3 3 0 0 1-3 3H9l-6 4V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3zM7 8h9M7 12h6"/></svg></button>`;
  host.querySelector('header small').textContent=scope;
  if(scope==='Gerencia')host.querySelector('.prompts button').textContent='Ranking UF por jefe';
  document.body.append(host);
  const panel=host.querySelector('section'),trigger=host.querySelector('.bubble'),input=host.querySelector('input'),log=host.querySelector('[role=log]');
  function append(message,own=false){
    const line=document.createElement('p');
    line.textContent=message;
    if(own) line.className='mine';
    log.append(line);
    log.scrollTop=own?log.scrollHeight:Math.max(0,line.offsetTop-log.offsetTop-8);
  }
  append(hints);
  function toggle(){
    panel.hidden=!panel.hidden;
    trigger.hidden=!panel.hidden;
    trigger.setAttribute('aria-expanded',String(!panel.hidden));
    (panel.hidden?trigger:input).focus();
  }
  trigger.onclick=host.querySelector('header button:last-child').onclick=toggle;
  const reset=host.querySelector('.chat-reset');
  reset.onclick=()=>{
    chat.reset();
    log.replaceChildren();
    append(hints);
    input.value='';
    input.focus();
  };
  host.onkeydown=e=>{if(e.key==='Escape'&&!panel.hidden)toggle();};
  host.querySelector('form').onsubmit=async e=>{
    e.preventDefault();
    if(input.disabled)return;
    const q=input.value.trim();
    if(!q)return;
    append(q,true);
    input.value='';
    const controls=host.querySelectorAll('.prompts button,button[type=submit],.chat-reset,input');
    controls.forEach(el=>el.disabled=true);
    const loading=document.createElement('p');
    loading.textContent='Consultando…';
    log.append(loading);
    log.scrollTop=log.scrollHeight;
    try { const data=await context();loading.remove();append(chat.ask(q,data)); }
    catch { append('No pude actualizar las cifras. Vuelve a intentarlo.'); }
    finally {loading.remove();controls.forEach(el=>el.disabled=false);if(!panel.hidden)input.focus();}
  };
  for(const button of host.querySelectorAll('.prompts button'))button.onclick=()=>{input.value=button.textContent;input.form.requestSubmit();};
}
