import { chapters } from './help-content.js';
import { UNITS, fmt, ratio, labelWeek, today, offsetDay, showDay } from './model.js';
import { covers, indicators, pct, currentMonth } from './insights.js';
import { sumUf } from './uf-daily.js';

const fold = s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const words = s=>fold(s).split(' ').filter(Boolean);
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const vocabulary={
  uf:'uf ufs suf sufs unidades fomento facturado facturacion monto producido produccion',
  interview:'entrevista entrevistas entrev entrevstas citas realizadas entrevistados',
  sale:'ventas venta vendidos vendidas vendio vendieron cierres negocios contratos',
  closing:'cierre conversion efectividad tasa porcentaje ratio',
  productivity:'productividad rendimiento promedio',
  target:'meta metas objetivo objetivos cumplimiento avance falta faltan brecha',
  coordinator:'coordinador coordinadora coordinadores coordinadoras coord supervisor supervisores',
  executive:'ejecutivo ejecutivos ejecutiva ejecutivas vendedores vendedor vendedora asesor asesores',
  team:'unidad unidades equipo equipos jefe jefes jefatura gerencia global general sucursal',
  roster:'dotacion personal integrantes personas activos activo vigentes vigentes licencias licencia curso cursos vacaciones inactivos inactivo',
  form:'formulario formularios enlace enlaces link links respondio respondieron reportar reportaron envio enviaron pendientes pendiente responder respondido falta faltan respuestas reportes recibidos respondido',
  task:'tareas tarea compromiso compromisos completados acuerdos minuta minutas',
  plan:'plan proyeccion proyecciones proyectado proyectadas proyectados estimadas planificado',
  overview:'indicador indicadores resumen estadisticas resultado resultados kpi kpis vamos rendimiento balance',
  help:'como donde puedo ayuda usar funciona descargar enviar crear editar agregar eliminar agendar programar compartir guardar cerrar revisar archivar mover hacer configurar definir',
  calendar:'calendario reunion agenda agendar actividad evento',
  history:'historial reporte reportes excel pdf informe informes correo',
  month:'mes mensual acumulado acumulada mensuales', week:'semana semanal semanas',day:'hoy ayer diario diaria dia',
  previous:'anterior pasada pasado ultima ultimo', approved:'aprobado aprobadas aprobados confirmadas confirmado definitivos',
  by:'por cada segun desglose desglosado separado separadas detalle desglosa desglosadas',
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
const stop=new Set(words('la los las del en de el es a y al que con quien quienes cuants cntas cuantos cuantas cuanto cuanta llevo lleva llevan tenemos tiene tienen van va este esta mis mi un una se le les por favor me dime muestra mostrar dame hay han hasta son sus su ha hizo hizo hicieron registrar ya total todos todo toda para ver sin mas mejor del por favor hola tal buenas dias llevamos llevas realizado registrados registradas suman sumamos estamos andan acumulados acumuladas decir saber necesito quiero informacion he hacemos dame dime puedes quisiera actualmente ahora respecto tenido lograron trabajando hizo hicieron cantidad cual cuales durante nos nuestros nuestras mis uno actualizado tenemo'));
function parse(input,names) {
  const tags=new Set(), unknown=[];
  for(const word of words(input)){
    if(stop.has(word)||/^\d+$/.test(word))continue;
    let keys=Object.keys(aliases).filter(k=>aliases[k].includes(word));
    if(!keys.length && !names.has(word) && !months.includes(word))keys=Object.keys(aliases).filter(k=>aliases[k].some(v=>v.length>=5&&near(word,v)));
    if(keys.length) keys.forEach(k=>tags.add(k));
    else if(!months.includes(word)&&word.length>=3) unknown.push(word);
  }
  return {has:key=>tags.has(key),unknown};
}
const hints='Puedes preguntar “¿Cuántas UF llevamos este mes?”, “entrevistas por ejecutivo”, “quién falta por responder”, “indicadores por coordinador” o “cómo envío un formulario”.';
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
    if(has('target')||has('overview')) result.push('meta '+fmt(m.target)+' UF · '+pct(m.attainment)+(m.uf!=null&&m.target!=null?' · faltan '+fmt(Math.max(0,m.target-m.uf))+' UF':''));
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
export function answer(input,ctx) {
  const query=fold(input);
  if(!query||['hola','ayuda','que puedo preguntar','que puedes hacer'].includes(query))return hints;
  const names=new Set([...Object.keys(UNITS),...Object.values(UNITS),...ctx.teams.flatMap(t=>[...t.roster.map(e=>e.name),...t.weeks.flatMap(w=>w.forms.flatMap(f=>[f.name,...f.roster.map(e=>e.name)]))])].flatMap(words));
  const parsed=parse(input,names),unknown=parsed.unknown;
  const has=k=>{
    if(k==='by' && /\b(por|cada)\b/.test(query))return true;
    if(k==='target' && /respon|formulario|reportar/.test(query) && !/meta|objetivo/.test(query))return false;
    return parsed.has(k);
  };
  const metric=['uf','interview','sale','closing','productivity','overview','target','plan','form','task'].some(has);
  if(/calcula|formula del|significa|que es/.test(query)&&has('closing'))return 'El porcentaje de cierre es ventas cerradas dividido por entrevistas realizadas, multiplicado por 100. Con 2 ventas y 8 entrevistas es 25 %. Si faltan ventas o no hay entrevistas se muestra —.';
  if(/calcula|significa|que es/.test(query)&&has('productivity'))return 'La productividad divide las UF del período por el número de ejecutivos activos únicos.';
  if(has('help') && /gerencia|vision general/.test(query))return 'En la portada elige Visión general de gerencia. Selecciona el mes o una semana y abre una jefatura. Despliega un coordinador para ver sus ejecutivos. Elige Aprobados y ajustes para excluir respuestas pendientes de revisión.';
  if(has('help') && (!metric||!/\b(vamos|va|van|lleva|llevamos|llevan|estamos|andan|esta|estan)\b/.test(query)))return help(has,query);
  let teams=ctx.teams;
  const isHead=(n,t)=>fold(n)===t||(!names.has(t)&&near(fold(n),t));
  const heads=Object.keys(UNITS).filter(unit=>[unit,...words(UNITS[unit])].some(n=>unknown.some(t=>isHead(n,t))));
  if(heads.length)teams=teams.filter(t=>heads.includes(t.unit));
  if(!teams.length)return 'Esa unidad queda fuera de esta vista.';
  const tokens=unknown.filter(t=>!heads.some(h=>[h,...words(UNITS[h])].some(n=>isHead(n,t))));
  const people=teams.flatMap(t=>[...new Map([...t.roster,...t.weeks.flatMap(w=>w.forms.flatMap(f=>[{id:f.coordinator,name:f.name},...f.roster]))].map(p=>[p.id,{...p,unit:t.unit}])).values()]);
  const matches=matchPeople(people,tokens);
  if(matches.length>1)return '¿A quién te refieres? Agrega nombre y apellido.\n'+matches.slice(0,8).map(p=>p.name+' · '+p.unit).join('\n');
  const p=matches[0];
  if(p && tokens.length>1 && tokens.some(t=>!words(p.name).some(n=>near(n,t))))return 'No encontré ese nombre completo. Prueba con un apellido.';
  if(p?.parent && (has('task')||has('productivity')) && !has('overview'))return 'Ese indicador se registra por coordinador o unidad.';
  if(p)teams=teams.filter(t=>t.unit===p.unit);
  if(!p&&tokens.length)return 'No pude identificar “'+tokens.join(' ')+'”. Prueba con nombre y apellido o con la unidad. '+hints;
  const roster=has('roster')||(!metric&&(has('executive')||has('coordinator')));
  if(!metric&&!roster)return hints;
  const monthName=months.findIndex(m=>words(query).includes(m));
  const texts=[],values=[];
  for(const t of teams){
    const person=p?(p.parent?{executive:p.id}:{coordinator:p.id}):{};
    if(roster&&!metric){
      const group=t.roster.filter(e=>(!p||e.parent===p.id||e.id===p.id));
      const counts=['Activo','Licencia','Curso','Vacaciones','Inactivo','Finiquitado'].map(k=>k+' '+group.filter(e=>e.parent&&e.status===k).length);
      texts.push(t.unit+' · '+(p?.name??'')+' · '+group.filter(e=>!e.parent&&e.status==='Activo').length+' coordinadores activos · Ejecutivos · '+counts.join(' · '));
      continue;
    }
    let month=ctx.month||currentMonth(t);
    if(monthName>=0)month=(query.match(/\b20\d{2}\b/)?.[0]||month.slice(0,4))+'-'+String(monthName+1).padStart(2,'0');
    else if(has('month')&&has('previous')) month=offsetDay(month+'-01',-1).slice(0,7);
    const explicitDate=/\b(\d{1,2})[/-](\d{1,2})[/-](20\d\d)\b/.exec(input);
    const date=explicitDate?[explicitDate[3],explicitDate[2].padStart(2,'0'),explicitDate[1].padStart(2,'0')].join('-'):offsetDay(today(),query.includes('ayer')?-1:0);
    const week=ctx.range?t.weeks.find(w=>w.start_date+'/'+w.end_date===ctx.range):t.weeks.find(w=>w.id===ctx.week);
    const selected=has('week')?t.weeks.find(w=>covers(w,offsetDay(today(),has('previous')?-7:0))):week;
    const weekly=!has('month')&&monthName<0&&(has('week')||ctx.week||ctx.range);
    const period=has('day')||explicitDate?{day:date}:weekly?{week:selected?.id||'missing'}:{month};
    const filter={...person,...period,confirmed:ctx.confirmed||has('approved')};
    const m=indicators(t,filter);
    const label=t.unit+' · '+(p?p.name+' · ':'')+(period.day?showDay(date):weekly?selected?labelWeek(selected):'Sin semana':month);
    if(!m.items.length && !(has('target')&&m.target!=null)){texts.push(label+' · Sin registros.');continue;}
    values.push(m);
    const lines=[label,describe(m,has,!!p?.parent)];
    if((has('by')||!p)&&(has('executive')||has('coordinator'))&&!p?.parent){
      const exec=has('executive');
      const list=new Map(m.items.flatMap(i=>exec?i.f.roster.map(e=>[e.id,e.name]):[[i.f.coordinator,i.f.name]]));
      for(const [id,name] of list){
        const detail=indicators(t,{...filter,[exec?'executive':'coordinator']:id});
        lines.push(name+' · '+describe(detail,has,exec));
      }
    }
    if(m.received.length) lines.push(m.received.length+' por revisar · '+(filter.confirmed?'excluidos':'incluidos como preliminares'));
    if(m.manual) lines.push('Hay ajustes de jefatura. El detalle por ejecutivo solo usa formularios.');
    texts.push(lines.join('\n'));
  }
  if(values.length>1){
    const sum=k=>sumUf(values.map(m=>m[k]));
    texts.unshift('Consolidado · '+values.length+' unidades con datos · '+fmt(sum('uf'))+' UF · '+fmt(sum('real'))+' entrevistas · cierre '+pct(values.some(m=>m.items.some(i=>i.missingSales))?null:ratio(sum('sales'),sum('real'))));
  }
  return texts.join('\n\n')+(metric?'\n\n— indica dato faltante o sin base de cálculo.':'');
}
export function mountChat(context) {
  const host=document.createElement('div');
  host.className='pdr-assistant';
  host.innerHTML=`<section hidden aria-label="Asistente comercial"><header>Asistente comercial<button aria-label="Cerrar asistente">×</button></header>
    <div role="log" aria-live="polite"></div><div class="prompts"><button>UF del mes</button><button>Entrevistas por coordinador</button><button>Ayuda</button></div>
    <form><input aria-label="Pregunta comercial" maxlength="250" placeholder="Escribe una pregunta…" required><button type="submit">Enviar</button></form></section>
    <button class="bubble" aria-expanded="false" aria-label="Abrir asistente comercial"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 15a3 3 0 0 1-3 3H9l-6 4V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3zM7 8h9M7 12h6"/></svg></button>`;
  document.body.append(host);
  const panel=host.querySelector('section'),trigger=host.querySelector('.bubble'),input=host.querySelector('input'),log=host.querySelector('[role=log]');
  function append(message,own=false){
    const line=document.createElement('p');
    line.textContent=message;
    if(own) line.className='mine';
    log.append(line);
    log.scrollTop=log.scrollHeight;
  }
  append(hints);
  function toggle(){
    panel.hidden=!panel.hidden;
    trigger.hidden=!panel.hidden;
    trigger.setAttribute('aria-expanded',String(!panel.hidden));
    (panel.hidden?trigger:input).focus();
  }
  trigger.onclick=host.querySelector('header button').onclick=toggle;
  host.onkeydown=e=>{if(e.key==='Escape'&&!panel.hidden)toggle();};
  host.querySelector('form').onsubmit=async e=>{
    e.preventDefault();
    if(input.disabled)return;
    const q=input.value.trim();
    if(!q)return;
    append(q,true);
    input.value='';
    input.disabled=true;
    try { append(answer(q,await context())); }
    catch { append('No pude actualizar las cifras. Vuelve a intentarlo.'); }
    finally {input.disabled=false;if(!panel.hidden)input.focus();}
  };
  for(const button of host.querySelectorAll('.prompts button'))button.onclick=()=>{input.value=button.textContent;input.form.requestSubmit();};
}
