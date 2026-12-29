import { operationsTopic, operationsResponse } from './operations-chat.js';
import { asksForZeroNames, renderZeroSales, zeroSalesSummary, zeroSalesText } from './zero-sales-chat.js';
import { renderMetricCards } from './metric-chat-card.js';
import { workspaceTeams } from './closing.js';
import { intentFor, performanceResponse } from './performance-chat.js';
import { indicatorExplanation, indicatorFollow, indicatorReply, indicatorTopic } from './indicator-chat.js';
import { deviceMeaning, isConversationWord, localMeaning } from './language.js';
import { chapters } from './help-content.js';
import { UNITS, fmt, ratio, labelWeek, today, offsetDay, showDay } from './model.js';
import { covers, indicators, pct, currentMonth, latestTasks, pendingTask } from './insights.js';
import { sumUf } from './uf-daily.js';

import { fold, words, normalizeQuery, nameLookup, personBeforeHead, matchPeople, identity, describeChoices, askWhich, narrowChoices } from './chat-names.js';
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
// A second unknown surname must not silently turn a person's question into a team total.
function unmatchedSurname(query,parts,candidates){
  const tokens=words(query);
  const end=tokens.at(-1);
  return parts.includes(tokens.at(-2))&&candidates.includes(end)&&!parts.includes(end)&&
    !isConversationWord(end)&&!/^(actualmente|ahorita|nom[a]?s|plis|favor|apellido|equipo|hizo|logro|mismo|lleva|yendo|rinde|trabaja|anda|avanza|general|dime|gracias|pues|hasta|entonces|periodo|vendiendo|vendo|activo|inactiva|activa)$/.test(end);
}
const hints='Puedes preguntar como hablas. Prueba «¿Cómo le ha ido a mi equipo?» o «¿A quién tengo que insistirle para que mande sus datos?». Después puedes seguir con «¿Y ayer?».';
function help(has,query,guide) {
  const id=has('history')?'historial':has('task')?'minutas':/cerrar|archivar/.test(query)?'cierre':has('calendar')?'calendario':has('form')?'formularios':has('roster')||has('executive')?'dotacion':has('interview')?'entrevistas':has('month')||has('plan')||has('target')||has('uf')?'proyeccion':'inicio';
  const c=chapters.find(ch=>ch.id===(guide||id));
  return [c.title,c.intro,...c.steps.map((s,i)=>(i+1)+'. '+s),c.example].join('\n').replace(/<[^>]+>/g,'');
}
function describe(m,has,person=false) {
  const result=[];
  if(has('overview')||has('uf')||has('target')||has('plan')){
    result.push(fmt(m.uf)+' UF informadas por el equipo');
    if(has('plan')) result.push(fmt(sumUf(m.items.map(i=>person?i.ufPlan:i.projection.ufPlan)))+' UF proyectadas');
    if(!person&&(has('target')||has('overview'))){
      if(m.target==null)result.push('Sin meta completa para este período');
      else {
        const difference=sumUf([m.target,m.uf==null?0:-m.uf]);
        const progress=m.uf==null?'':difference>0?' · faltan '+fmt(difference)+' UF':difference===0?' · meta alcanzada':' · meta superada por '+fmt(-difference)+' UF';
        result.push('meta '+fmt(m.target)+' UF · '+pct(m.attainment)+progress);
      }
    }
  }
  if(has('overview')||has('interview')||has('closing')) result.push(fmt(m.real)+(m.real===1?' entrevista · plan ':' entrevistas · plan ')+fmt(m.plan));
  if(has('overview')||has('sale')||has('closing')) result.push(fmt(m.sales)+(m.sales===1?' venta · cierre ':' ventas · cierre ')+pct(m.closing));
  if(!person&&(has('overview')||has('productivity')))result.push(fmt(m.productivity)+' UF por activo');
  if(!person&&(has('overview')||has('task')))result.push('compromisos '+m.done+'/'+m.tasks+' · '+pct(ratio(m.done,m.tasks)));
  if(!person&&has('form')&&!has('target')) {
    const names=list=>[...new Set(list.map(i=>i.f.name))].join(', ');
    result.push((m.pending.length?'Falta la respuesta de '+names(m.pending)+'.':'Todos respondieron.')+
      (m.received.length?' Quedan por revisar '+m.received.length+' · '+names(m.received)+'.':' No hay respuestas por revisar.'));
  }
  return result.join(has('overview')?'\n':' · ')||'Sin indicador aplicable a ese nivel.';
}
// Keep query selections in this chat only. Recompute all figures from the fresh context.
export function createConversation(interpret=deviceMeaning){
  let last=null,selection='';
  function select(ctx){
      const next=JSON.stringify([ctx.teams.map(t=>t.unit),ctx.month,ctx.range,ctx.week,ctx.confirmed]);
      if(next!==selection)last=null;
      selection=next;
  }
  return {
    reset(){last=null;},
    selection(){return last;},
    async converse(input,ctx){
      select(ctx);
      const meaning=last?.pending?null:await interpret(input,last);
      return answer(input,ctx,last,state=>{last=state;},meaning);
    },
    ask(input,ctx){
      select(ctx);
      return answer(input,ctx,last,state=>{last=state;});
    }
  };
}
function ranking(entries,key,ascending=false){
  const available=entries.filter(e=>e[key]!=null).sort((a,b)=>ascending?a[key]-b[key]:b[key]-a[key]);
  if(!available.length)return 'Sin cifras suficientes para ordenar.';
  const suffix={uf:' UF',real:' entrevistas',sales:' ventas',closing:' % de cierre',attainment:' % de meta',productivity:' UF por activo'};
  return available.map((e,i)=>`${i+1}. ${e.name} · ${fmt(e[key])}${suffix[key]}`).join('\n')+
    (available.length<entries.length?'\nSin dato · '+(entries.length-available.length):'');
}
export function answer(input,ctx,last=null,remember=()=>{},model=null,selectedId=null) {
  if(last?.pending){
    const {choices,question,previous,meaning}=last.pending;
    const remaining=narrowChoices(input,choices);
    if(remaining?.length===1)return answer(question,ctx,previous,remember,meaning,remaining[0].id);
    if(remaining){
      const subset=remaining.length?remaining:choices;
      remember({...last,pending:{...last.pending,choices:subset}});
      return askWhich(subset);
    }
    remember(null);last=null;
  }
  const people=ctx.teams.flatMap(t=>{
    const entries=new Map([...t.weeks.flatMap(w=>w.forms.flatMap(f=>[{id:f.coordinator,name:f.name},...f.roster.map(e=>({...e,parent:f.coordinator}))])),...t.roster].map(p=>[p.id,p]));
    return [...entries.values()].map(p=>({...p,unit:t.unit,group:entries.get(p.parent)?.name}));
  });
  const names=new Set([...Object.keys(UNITS),...Object.values(UNITS),...people.map(p=>p.name)].flatMap(words));
  const query=normalizeQuery(input,names).replace(/\b(a la fecha|hasta el momento|hasta ahora|en lo que va del mes)\b/g,'mes').replace(/\b(?:wena|holaa+|hola|buenas|oye|porfa|por favor|compa|consulta)\b/g,' ').trim().replace(/\s+/g,' ').replace(/\b(?:la gente de|los de|el grupo de)\b/g,'equipo de').replace(/\b(?:colaboradores|vendedoras|asesoras|ejecs)\b/g,'ejecutivos').replace(/\b(?:los cabros|los chiquillos)\b/g,'equipo').replace(/\b(?:coordinaciones|coordinas|coordis)\b/g,'coordinadores').replace(/\b(?:la otra vez|semana recien pasada)\b/g,'semana pasada').replace(/\bu f s?\b/g,'uf').replace(/\bventa[s]? cerradas?\b/g,'ventas');
  const operation=operationsResponse(query,ctx);
  if(operation)return operation;
  if(/^(gracias|muchas gracias|te pasaste|genial gracias|perfecto gracias)$/.test(query))return '¡De nada! Puedes seguir con otra pregunta.';
  if(!query||['hola','ayuda','que puedo preguntar','que puedes hacer'].includes(query))return hints;
  if(/^(reiniciar|borrar contexto|nueva consulta|empezar de nuevo)$/.test(query)){
    remember(null);
    return 'Listo. '+hints;
  }
  if(/quien es (el )?gerente|quien es gabriel|como entrar a gerencia/.test(query))return 'Gabriel De Luca es el gerente de Santa Clara. Abre su tarjeta en la portada para ver las tres unidades.';
  const {tags,unknown}=parse(query,names);
  if(/como (?:uso|utilizo|entro a) (?:la )?(?:vista de )?gerencia/.test(query))
    return 'Selecciona el mes o la semana. Abre la fila de un jefe y después el nombre de un coordinador para ver a sus ejecutivos. Elige «Aprobados y ajustes» para dejar fuera los formularios por revisar.';
  if(/como (?:reviso|apruebo|devuelvo) (?:una |las |la )?respuestas?/.test(query))return help(()=>false,query,'entrevistas');
  const overdue=/\b(atrasad\w*|vencid\w*|fuera de plazo|pasad\w* de (?:la )?fecha|se (?:nos )?paso el plazo)\b/.test(query);
  const followTasks=last?.metrics.includes('task') && /^(y |solo )/.test(query);
  if(overdue && (tags.has('task')||followTasks||/plazo/.test(query)))tags.add('task');
  const local=localMeaning(query);
  const guide=local.guide||(model?.guide!=='none'?model?.guide:null);
  if(guide)return help(k=>tags.has(k),query,guide);
  const modelMetric=metrics.includes(model?.intent)?model.intent:null;
  if(tags.has('task')&&overdue)tags.delete('form');
  const specific=metrics.filter(k=>k!=='overview'&&tags.has(k));
  const meaning=tags.has('task')&&overdue?'task':local.intent||modelMetric;
  const highConfidence=['closing','target','form','task','productivity'].includes(meaning);
  if(meaning && (!specific.length || specific.every(k=>k==='roster') || highConfidence || (meaning==='uf' && specific[0]==='sale'))){
    if(highConfidence||meaning==='uf'||specific.every(k=>k==='roster'))specific.forEach(k=>tags.delete(k));
    tags.delete('overview');
    tags.add(meaning);
    tags.delete('help');
  }
  if(model && model.group!=='none'&&!groupKeys.some(k=>tags.has(k))){
    tags.add(model.group);
    tags.add('by');
  }
  if(!timeKeys.some(k=>tags.has(k)) && model?.when){
    const wordsByPeriod={today:['day'],yesterday:['day'],week:['week'],month:['month'],previousWeek:['week','previous'],previousMonth:['month','previous'],daily:['daily']};
    for(const k of wordsByPeriod[model.when]??[])tags.add(k);
  }
  if(/(?:como (?:nos |le |les |te )?(?:fue|ha ido|va|vamos|andan|estan)|que tal|en que estamos|como estamos|como vamos|como viene|resumeme|cuentame como|como (?:le |les )?esta yendo)/.test(query)){
    if(!metrics.some(k=>tags.has(k)))tags.add('overview');
    tags.delete('help');
  }
  const has=k=>tags.has(k);
  const ascending=(last?.ascending===true&&last.clarify)||model?.order==='asc'||/\b(menos|peor|ultimo lugar|mas bajo|atras|rezagad\w*|menor|colista|mas lejos|al debe)\b/.test(query);
  const ranked=(last?.ranked===true&&last.clarify)||ascending||model?.order==='desc'||/\b(ranking|top|lidera|primero|primera|mas|mayor|puntero|ordena|mejor|delantera|cabeza|adelante|encabeza)\b/.test(query);
  if(/calcula|formula del|significa|que es/.test(query)&&has('closing'))return 'El porcentaje de cierre es ventas cerradas dividido por entrevistas realizadas, multiplicado por 100. Con 2 ventas y 8 entrevistas es 25 %. Si faltan ventas o no hay entrevistas se muestra —.';
  if(/calcula|significa|que es/.test(query)&&has('productivity'))return 'La productividad divide las UF del período por el número de ejecutivos activos únicos.';
  if(has('help') && /gerencia|vision general|gabriel/.test(query))return 'En la portada elige Gabriel De Luca. Selecciona el mes o una semana y abre una jefatura. Despliega un coordinador para ver sus ejecutivos. Elige Aprobados y ajustes para excluir respuestas pendientes de revisión.';
  if(has('help') && !/\b(vamos|va|van|lleva|llevamos|llevan|estamos|andan|esta|estan)\b/.test(query))return help(has,query);
  const isHead=(n,t)=>fold(n)===t||(!names.has(t)&&near(fold(n),t));
  const personFirst=personBeforeHead(query,unknown.filter(t=>!isConversationWord(t)),people,Object.values(UNITS));
  const headTokens=unit=>personFirst?[unit]:[unit,...words(UNITS[unit])];
  let heads=Object.keys(UNITS).filter(unit=>headTokens(unit).some(n=>unknown.some(t=>isHead(n,t))));
  const global=/\b(gerencia|global|general|todos|todas|tres unidades|consolidado|por jefe|por unidad|por equipo)\b/.test(query);
  const candidates=unknown.filter(t=>!heads.some(h=>headTokens(h).some(n=>isHead(n,t))));
  // Only resolve words that point to someone. Ordinary prose isn't a list of surnames.
  const known=nameLookup(people);
  const tokens=candidates.filter(t=>names.has(t)||(!isConversationWord(t)&&known(t)));
  const unresolved=candidates.find(t=>!tokens.includes(t)&&!isConversationWord(t)
    && !/^(atras|rezagad\w*|bajo|peor|colista|cabeza|delantera|adelante|encabeza|lugar|debe|cumplir|alcanz\w*|cuota|debo|reportarse|recordar\w*|insistir\w*|informa\w*|convirti\w*|periodo|ultim[oa]s?|mand\w*|numeros|arriba|abajo|liderando|dato|mismo|mismos|andando|yendo|separa\w*|dejo|entreg\w*|obtuvo|nadie|sigue|siguen|comentame|orejas|solicitar|pinta|andamos|planilla|terreno|cargo|avanzar|trabaj\w*|factur\w*)$/.test(t)
    && (new RegExp('\\b(?:de|para|segun|lleva|tiene|equipo|ejecutivo|coordinador|unidad|a) '+t+'\\b').test(query)
      ||query===t||query==='y '+t||/^[a-z]+ (?:uf|ventas|entrevistas)$/.test(query)));
  if(unmatchedSurname(query,tokens,candidates))return 'No encontré ese nombre completo. Revisa el apellido o pregunta solo por el nombre.';
  if(unresolved)return 'No pude identificar «'+unresolved+'». ¿A qué persona o equipo te refieres?';
  const monthIndex=months.findIndex(m=>words(query).includes(m));
  let monthName=monthIndex;
  let year=query.match(/\b20\d{2}\b/)?.[0];
  let explicitDate=/\b(\d{1,2})[/-](\d{1,2})[/-](20\d\d)\b/.exec(input);
  let yesterday=query.includes('ayer')||model?.when==='yesterday';
  const hasTime=timeKeys.some(k=>k!=='daily'&&has(k))||monthIndex>=0||!!explicitDate;
  const follow=last && (local.follow||last.clarify||model?.intent==='same'||/^y\b|^tambien\b|^por\b|^solo\b|^ahora\b/.test(query)||!metrics.some(has));
  if(follow){
    if(!metrics.some(has))last.metrics.forEach(k=>tags.add(k));
    if(last.clarify&&last.groups.length&&!groupKeys.some(has))last.groups.forEach(k=>tags.add(k));
    if(!hasTime){
      last.time.filter(k=>!has('daily')||k!=='day').forEach(k=>tags.add(k));
      ({monthName,year,explicitDate,yesterday}=last);
      if(has('daily'))explicitDate=null;
    }
    if(!has('approved')&&!has('preliminary')&&last.approved)tags.add('approved');
    if(!heads.length&&!global&&!tokens.length)heads=last.heads;
    if(!has('daily')&&!groupKeys.some(has)&&!global&&!tokens.length && !heads.some(h=>!last.heads.includes(h)))last.groups.forEach(k=>tags.add(k));
  }
  if(ranked&&!metrics.some(has)){
    remember({clarify:true,ascending,ranked:true,metrics:[],time:timeKeys.filter(has),groups:groupKeys.filter(has),heads,monthName,year,explicitDate,yesterday,approved:has('approved')});
    return '¿Qué quieres comparar? Puede ser el monto en UF, las ventas, las entrevistas o el avance de la meta.';
  }
  if(!metrics.some(has)&&tokens.length)tags.add('overview');
  if(!metrics.some(has)&&(has('executive')||has('coordinator'))){
    if(has('by')&&!last){
      remember({clarify:true,metrics:[],time:timeKeys.filter(has),groups:groupKeys.filter(has),heads,monthName,year,explicitDate,yesterday,approved:has('approved')});
      return '¿Qué quieres desglosar? Puedes elegir UF, entrevistas, ventas o porcentaje de cierre.';
    }
    tags.add('roster');
  }
  if(!metrics.some(has)&&heads.length)tags.add('overview');
  if(!last && !metrics.some(has) && has('team'))tags.add('overview');
  if(!metrics.some(has))return 'No tengo claro qué quieres consultar. ¿Buscas cifras del equipo, pendientes o ayuda para usar la plataforma?';
  const teams=ctx.teams.filter(t=>!heads.length||heads.includes(t.unit));
  if(!teams.length || heads.some(h=>!teams.some(t=>t.unit===h)))return 'Esa unidad queda fuera de esta vista.';
  const pool=people.filter(p=>teams.some(t=>t.unit===p.unit));
  const matches=selectedId?pool.filter(p=>identity(p)===selectedId):matchPeople(pool,tokens,query);
  if(selectedId&&!matches.length)return 'La dotación cambió. Vuelve a preguntar por el nombre.';
  const state={metrics:metrics.filter(has),time:timeKeys.filter(has),groups:groupKeys.filter(has),heads,monthName,year,explicitDate,yesterday,approved:has('approved')};
  if(matches.length>1){
    const choices=describeChoices(matches);
    remember({...state,pending:{choices,question:input,previous:last,meaning:model}});
    return askWhich(choices);
  }
  let p=matches[0];
  if(!p&&tokens.length)return 'No pude identificar “'+tokens.join(' ')+'”. Prueba con nombre y apellido o con la unidad. '+hints;
  if(follow&&!tokens.length&&!global && !has('coordinator') && last.person && !(last.person.parent&&has('executive'))){
    p=pool.find(e=>e.unit===last.person.unit&&e.id===last.person.id);
  }
  if(p&&/\b(quien es|a que equipo pertenece|con quien trabaja|quien coordina a|quien es el coordinador de)\b/.test(query)){
    remember({...state,metrics:['overview'],heads:[p.unit],person:{unit:p.unit,id:p.id,parent:p.parent}});
    return describeChoices([p])[0].label;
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
    const label=t.unit+' · '+(p?p.name+' · '+(p.parent?'Ejecutivo/a':'Coordinador/a')+' · ':'')+(period.day?showDay(date):weekly?selected?labelWeek(selected):'Sin semana':month);
    if(!m.items.length && !(has('target')&&m.target!=null)){
      texts.push(label+' · Sin registros. '+(period.week?'Revisa la semana seleccionada.':'Elige otro período o revisa las fechas en Proyección semanal.'));
      if(ranked&&!has('coordinator')&&!has('executive'))leaders.push({name:UNITS[t.unit]});
      continue;
    }
    values.push(m);
    const lines=[label,describe(m,has,!!p?.parent)];
    if(has('task')&&!has('overview')){
      const selectedWeeks=[...new Set(m.items.map(i=>i.w))];
      const owners=new Map(m.items.map(i=>[i.f.coordinator,i.f.name]));
      const tasks=latestTasks(selectedWeeks).filter(task=>pendingTask(task)&&(!p||task.coordinator===p.id))
        .filter(task=>!overdue||task.due&&task.due<today())
        .sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
      const heading=overdue?'Atrasados':'Pendientes';
      lines.push(tasks.length?heading+' · '+tasks.length:overdue?'Sin compromisos atrasados.':'Sin compromisos pendientes.');
      for(const task of tasks)lines.push('• '+(owners.get(task.coordinator)||'Sin responsable')+' · '+task.title+' · '+showDay(task.due));
    }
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
    if(m.received.length&&!has('form')&&!has('task')) lines.push(m.received.length+' por revisar · '+(filter.confirmed?'excluidos':'incluidos como preliminares'));
    if(m.manual&&(has('uf')||has('overview')||has('target')||has('plan'))) lines.push('Hay ajustes de jefatura. El detalle por ejecutivo solo usa formularios.');
    texts.push(lines.join('\n'));
  }
  if(values.length>1&&!has('task')&&!has('form')){
    const sum=k=>sumUf(values.map(m=>m[k]));
    texts.unshift('Consolidado · '+values.length+' unidades con datos · '+fmt(sum('uf'))+' UF informadas · '+fmt(sum('real'))+' entrevistas · cierre '+pct(values.some(m=>m.items.some(i=>i.missingSales))?null:ratio(sum('sales'),sum('real'))));
  }
  if(leaders.length)texts.unshift((ascending?'De menor a mayor':'De mayor a menor')+'\n'+ranking(leaders,key,ascending));
  return texts.join('\n\n')+(!roster&&texts.some(t=>t.includes('—'))?'\n\n— indica dato faltante o sin base de cálculo.':'');
}
const brandIcon='<img src="/icons/parque-del-recuerdo.png" alt="" width="40" height="40">';
export function welcome(scope){
  const manager=scope==='Gerencia';
  const first=manager?'Gabriel':UNITS[scope]?.split(' ')[0];
  return {
    title:first?'¡Hola, '+first+'! ¿Qué necesitas?':'¡Hola! ¿Qué necesitas?',
    questions:manager?[
      '¿Cómo van las tres unidades?',
      '¿Qué jefe lleva más UF este mes?',
      '¿Cómo va el cierre por equipo?',
      '¿Qué compromisos están atrasados?',
      '¿Cómo uso la vista de gerencia?',
    ]:[
      '¿Cómo va mi equipo?',
      '¿Cuánto nos falta para la meta del mes?',
      '¿Quién falta por responder?',
      '¿Cuántas entrevistas lleva cada ejecutivo?',
      '¿Cómo envío un formulario?',
    ],
  };
}

function nextQuestions(reply,state,scope){
  if(reply.includes('¿Qué quieres comparar?')||reply.includes('¿Qué quieres desglosar?'))return ['UF','Entrevistas','Ventas','Avance de meta'];
  if(reply.includes('¿A quién te refieres?'))return [];
  if(reply.includes('Sin registros.')||!state)return ['Mi dotación','¿Cómo creo una semana?'];
  if(state.metrics.includes('form'))return ['¿Cómo envío un formulario?','¿Cómo reviso las respuestas?'];
  if(state.metrics.includes('task'))return [reply.includes('Atrasados ·')||reply.includes('Sin compromisos atrasados')?'¿Qué tareas me quedan pendientes?':'¿Y las vencidas?','¿Cómo creo una minuta?'];
  if(state.metrics.includes('roster'))return ['¿Y por coordinador?','¿Cómo descargo la dotación?'];
  if(state.metrics.includes('target'))return ['¿Y por coordinador?','¿Y el mes pasado?'];
  if(state.person?.parent)return ['¿Y sus entrevistas?','¿Y sus UF?'];
  const groups=scope==='Gerencia'&&!state.heads.length?['¿Y por jefe?']:['¿Y por coordinador?'];
  const follow=[];
  if(!state.groups.includes('coordinator')&&!state.groups.includes('team'))follow.push(...groups);
  if(!state.groups.includes('executive'))follow.push('¿Y por ejecutivo?');
  else follow.push('¿Y por día?');
  follow.push(state.yesterday?'¿Y hoy?':'¿Y ayer?');
  return follow;
}

import { officialSales } from './actuals.js';
import { rankedUf, monthName } from './ranking.js';
import { summarize } from './productivity-model.js';

const productQuestions=['¿Quién lleva más UF?','¿Quiénes siguen en cero?','¿Cómo va la activación por coordinador?','Compara la productividad promedio de octubre y noviembre','¿Qué diferencia hay entre los tipos de productividad?'];
const zeroSalesQuery=q=>/\b(?:(?:cero|ceros|0)(?: ventas?)?|sin ventas?|no (?:ha[n]? |me ha[n]? )?(?:vendido|vendieron|vende[n]?)|no (?:se )?estrena[n]?|sin vender)\b/.test(q);
function metricFollow(q){
  return /^(?:y|ahora|solo|por|de|en|comparalos|versus)\b/.test(q)||
    /\b(?:del? mism[oa] (?:equipo|unidad|coordinador[ao]?)|de es[ea] (?:equipo|unidad|coordinador[ao]?)|de el(?:la)?)\b/.test(q)||
    /^(?:(?:las?|los?) )?(?:ufs?|entrevistas?|productividad|activacion)(?: (?:de este mes|este mes|esta semana|en \w+))?$/.test(q)||
    /^(?:cuant(?:as|os) (?:ufs?|entrevistas?|citas) (?:tiene|lleva|tuvo|hizo)|(?:como|cual) (?:va|es|fue) su productividad)(?: (?:este mes|esta semana|en \w+))?$/.test(q)||
    months.includes(q);
}
function reportTopic(input){
  const q=normalizeQuery(input);
  const tokens=words(q);
  return !!indicatorTopic(q)||/\b(uf netas|uf reales|negocios reales|ranking oficial|sauce|alerta al cierre)\b/.test(q)||tokens.some(w=>near(w,'activacion'))||/\b(cuando.*vendio|no.*han vendido|quien.*sin vender)\b/.test(fold(q))||/\b(cero|ceros|0|sin ventas?|sin vender|no (han |ha |ha[n]? logrado )?(vendido|vendieron|vende|venden|vender)|no (se )?estrena[n]?|ultima[s]? venta[s]?|ultima vez que vendio|cuando vendio|planilla de productividad|excel de productividad)\b/.test(fold(q));
}
export function createReportChat(){
  let last=null,pending=null,zeroCard=null,metricCards=[];
  function showZero(report,groups,person,options){
    zeroCard=zeroSalesSummary(report,groups,person,options);
    return zeroSalesText(zeroCard);
  }
  return {
    reset(){last=null;pending=null;zeroCard=null;metricCards=[];},
    choices(){return pending?.choices;},
    presentation(){return zeroCard;},
    metricPresentation(){return metricCards;},
    zeroFollow(input){return last?.metric==='zero'&&asksForZeroNames(input);},
    suggestions(){
      if(zeroCard)return !zeroCard.names&&zeroCard.count?['¿Y quiénes son?']:[];
      if(last?.indicator)return ['¿Y el mes anterior?','¿Y las UF?','¿Y las entrevistas?'];
      if(last?.intent?.type==='interviews')return ['¿Y las UF?','¿Y su productividad?','¿Y la semana pasada?'];
      if(last?.intent?.uf||last?.metric==='uf')return ['¿Y las entrevistas?','¿Y su productividad?','¿Y el mes anterior?'];
      return ['¿Y por coordinador?','¿Y el mes anterior?','¿Resumen de esta semana?'];
    },
    follows(input){
      if(pending)return true;
      if(!last)return false;
      if(this.zeroFollow(input))return true;
      const q=fold(input);
      if(/\b(tareas?|formularios?|minutas?|compromisos?)\b/.test(q))return false;
      if(last.indicator&&(indicatorFollow(q)||q.includes('mide este indicador')))return true;
      if((last.intent||last.indicator||['uf','productivity','interview'].includes(last.metric))&&metricFollow(q))return true;
      if(last.intent&&/^(y |ahora |solo |por |en |compara|versus)/.test(q))return true;
      return /^(y |ahora |solo |los de |por |de |quienes|cuales|cuantos|sus |uf$)/.test(q)&&
        !/\b(entrevistas?|proyeccion|semana|meta|ayer|hoy)\b/.test(q);
    },
    ask(input,ctx){
      const {report:r,selected=''}=ctx;
      zeroCard=null;
      metricCards=[];
      const general=indicatorExplanation(input);
      if(general)return general;
      let selectedId;
      if(pending){
        if(!r||r.cut!==pending.cut||selected!==pending.selected){pending=null;last=null;return 'Cambió el corte o la unidad. Vuelve a preguntar por el nombre.';}
        const remaining=narrowChoices(input,pending.choices);
        if(remaining?.length===1){
          selectedId=remaining[0].id;
          input=pending.question;
        }else if(remaining){
          if(remaining.length)pending.choices=remaining;
          return askWhich(pending.choices);
        }
        pending=null;
      }
      if(!r)return 'Todavía no se ha publicado un corte de productividad.';
      if(this.zeroFollow(input)){
        if(r.cut!==last.cut||selected!==last.selected){
          last=null;
          return 'Cambió el corte o la unidad. Vuelve a pedir el total de cero ventas para ver los nombres correspondientes.';
        }
        const groups=Object.entries(r.units)
          .filter(([unit])=>last.zeroUnits.includes(unit))
          .flatMap(([unit,list])=>list.map(g=>({...g,unit})));
        if(!groups.length)return 'La selección anterior ya no está disponible.';
        return showZero(r,groups,last.person,{names:true});
      }
      const names=new Set(Object.values(r.units).flat().flatMap(g=>[g,...g.people]).flatMap(p=>words(p.name)));
      const q=normalizeQuery(input,names),tokens=words(q),like=key=>tokens.some(w=>near(w,key));
      if(last?.cut!==r.cut||last?.selected!==undefined&&last.selected!==selected)last=null;
      const continuation=indicatorFollow(q);
      const follow=last&&(metricFollow(q)||last.indicator&&continuation);
      const definition=last?.indicator&&/mide este indicador/.test(q)&&indicatorExplanation(q,last.indicator);
      if(definition)return definition;
      const recognized=indicatorTopic(q);
      const requestedIntent=intentFor(q);
      const changingMetric=requestedIntent&&(requestedIntent.type!=='real'||requestedIntent.uf||requestedIntent.sales);
      const inherited=follow&&last.indicator&&!changingMetric&&!/\b(uf|ufs|cero|ultim[ao]|vende|ventas|negocios|entrevistas?|proyeccion|semana|minutas?|tareas?|formularios?|compromisos?|metas?)\b/.test(q)?last.indicator:null;
      const indicator=!zeroSalesQuery(q)&&r.indicatorMonths&&(recognized||inherited);
      const intent=indicator||zeroSalesQuery(q)?null:requestedIntent||(follow&&last.intent&&!reportTopic(q)&&!/productividad|venta|cero/.test(q)?{...last.intent,q,compare:/compar|versus/.test(q)}:null);
      if(intent&&follow){
        if(/\b(reales?|oficiales?|netas?|del ranking)\b/.test(q)&&!requestedIntent){
          intent.type='real';intent.plan=false;intent.reported=false;
        }
        if(!/mes|semana|hoy|ayer/.test(q)&&!months.some(m=>tokens.includes(m))&&last.intent?.weekly)intent.weekly=true;
        if(!intent.uf&&!intent.sales&&['reported','plan','forecast'].includes(intent.type))intent.sales=last.intent?.sales;
        if(/semana|ayer|hoy/.test(q)){intent.weekly=q.includes('semana');intent.daily=/ayer|hoy/.test(q);}
        else if(tokens.includes('mes')||months.some(m=>tokens.includes(m)))intent.weekly=intent.daily=false;
      }
      const performance=intent&&r.ranking?.length;
      if(!performance&&/\b(ayer|hoy|semana|entrevistas?|proyeccion|meta|minuta|tareas?|compromisos?)\b/.test(q))
        return 'El Excel muestra un corte al '+showDay(r.cut)+'. Para consultar el registro diario o semanal, abre el asistente en Proyección semanal.';
      if(/^gracias/.test(q))return '¡De nada!';
      const all=/\b(santa clara|tres unidades|tres equipos|todos los equipos|todas las unidades|general|todos los jefes|por (jefe|unidad)|cada (jefe|unidad))\b/.test(q);
      const directory=Object.values(r.units).flat().flatMap(g=>[g,...g.people.map(p=>({...p,group:g.name}))]);
      const visible=nameLookup(directory);
      const terms=tokens.filter(t=>t.length>=3&&!stop.has(t)&&!isConversationWord(t)&&!Object.values(aliases).some(v=>v.includes(t)));
      const fullHead=Object.values(UNITS).some(h=>q.includes(fold(h)))&&!/\b(?:coordinador|ejecutivo) (?:manuel|mauricio|rodolfo)\b/.test(q);
      const personFirst=!fullHead&&personBeforeHead(q,terms,directory,Object.values(UNITS));
      const explicit=Object.entries(UNITS).filter(([key,head])=>like(fold(key))||(!personFirst&&words(head).some(n=>tokens.includes(n)))).map(([unit])=>unit);
      if(explicit.some(unit=>!r.units[unit]))return 'En este perfil solo puedo consultar '+Object.keys(r.units).join(', ')+'.';
      const newName=terms.some(t=>visible(t)&&!words(Object.keys(UNITS).join(' ')).includes(t));
      const initialUnits=[selected].filter(Boolean);
      const own=/\b(mi|nuestro) (equipo|unidad)\b/.test(q);
      const freshScope=(!follow&&(performance||indicator||zeroSalesQuery(q)))||newName;
      const units=explicit.length?explicit:all?Object.keys(r.units):
        own?(initialUnits.length?initialUnits:last?.units||initialUnits):
          freshScope?initialUnits:last?.units||initialUnits;
      const groups=Object.entries(r.units).filter(([key])=>!units.length||units.includes(key)).flatMap(([unit,list])=>list.map((g,i)=>({...g,unit,key:String(i)})));
      const byGroup=/\b(por|cada|segun|los) (coordinador|coordi|equipo)/.test(q)||/coordinador.*(mas|menos|mejor|peor|mayor|menor)|(?:ranking|top).*coordinador/.test(q);
      const ranked=/\b(mas|menos|mejor|peor|ranking|mayor|menor|lidera|primero|puntero|encabeza|ganando|delantera|top)\b/.test(q)&&!/tiempo|dias|hace|ranking oficial/.test(q)||!!(follow&&last.ranked&&!/por |cada |solo /.test(q));
      const byUnit=/\b(por|cada|segun|los) (jefe|unidad|jv)/.test(q)||(ranked&&/jefe|unidad/.test(q));
      const byPerson=/\b(por|cada|segun|los) (ejecutiv|vendedor)/.test(q)||(ranked&&!byUnit&&/ejecutiv|vendedor/.test(q));
      const zeros=/\b(cero|ceros|0|sin ventas?|no (han |ha )?vendido|no vendieron|no vende[n]?|no (se )?estrena[n]?|sin vender)\b/.test(q);
      const oldest=/mas (tiempo|dias)|hace mas|mas antigu/.test(q);
      const lastSale=oldest||/ultima.*(venta|vend)|cuando.*vend|hace cuanto/.test(q);
      const metric=lastSale?'last':zeros?'zero':like('activacion')?'activation':like('productividad')||like('productividades')?'productivity':
        /\b(uf|ufs|u f|unidades de fomento)\b/.test(q)?'uf':zeros?'zero':/\b(ventas?|vendido|negocios|vendieron)\b/.test(q)?'sales':last?.metric;
      const rest=tokens.filter(w=>!/^(?:20\d\d|informa\w*|declara\w*|reporte\w*|cargaron|ingresaron|anotaron|neto|neta|real|oficiales|proyec\w*|plan\w*|entrev\w*|semana\w*|hoy|ayer|cumpli\w*|cerr\w*|cierre|ritmo|actual|emitid\w*|bonolandia|estimacion|pronostic\w*|falta\w*|meta\w*|objetivos?|anterior|pasad[oa]|vigente|resum\w*|balance|panorama|respecto|meses|pronostico|versus|diferencia|contra|compar\w*|delantera|puntero|encabeza|ambos|esta|anuales|fuera|comercial|hablaron|detalle|mes|datos|periodo|mism[oa]|es[ea]|ell[oa]|mas|han|llego|llegaron|quedo|lograron|alcanzo|alcanzaron|vendido|total|global|nos|u[fs]+)$/.test(w)&&w.length>=3&&!months.includes(w)&&!['alerta','sauce','netas','oficial','reales'].includes(w)&&!stop.has(w)&&!isConversationWord(w)&&
        !words((personFirst?Object.keys(UNITS):Object.entries(UNITS).flat()).join(' ')).includes(w)&&
        !/^(por|tus|cero|ceros|vend|mes|lleva|tiene|van|ultima|activa|produc|coordi|jefe|cada|equipo|unida|ejecut|vendedor|esta|sigu|aun|sin|han|salido|negocio|tiempo|hace|cuan|quien|muestr|dime|lista|nombres|peor|ranking|trabaja|dias|gente|ventas?|con|toda|no|como|cual|registr|fomento|primera|total|mayor|menor|mas|menos|que|ahora|solo|planilla|excel|general|santa|clara|promedio|detalle|ufs|tienen|llevan)/.test(w));
      const people=groups.flatMap(g=>g.people.map((p,i)=>({...p,group:g.name,unit:g.unit,key:g.key+'/'+i})));
      const candidates=[...groups,...people];
      const parts=rest.filter(t=>visible(t)&&!Object.values(aliases).some(v=>v.includes(t)));
      if(unmatchedSurname(q,parts,rest))return 'No encontré ese nombre completo en este corte. Revisa el apellido o pregunta solo por el nombre.';
      const matches=selectedId?candidates.filter(p=>identity(p)===selectedId):matchPeople(candidates,parts,q);
      if(selectedId&&!matches.length)return 'La dotación cambió. Vuelve a preguntar por el nombre.';
      if(matches.length>1){
        pending={choices:describeChoices(matches),question:input,cut:r.cut,selected};
        return askWhich(pending.choices);
      }
      if(parts.length&&!matches.length)return 'No encontré ese nombre y cargo en este corte. Prueba con el apellido.';
      const specific=matches[0]||groups.find(g=>g.team&&(' '+q+' ').includes(' '+fold(g.team)+' '));
      if(!specific&&rest.length&&(/\b(de|para|vendio|ejecutiv[oa]|coordinador[a]?) (?:la |el )?\w+(?: \w+)?$/.test(q)||rest.length===tokens.length)&&rest.includes(tokens.at(-1)))
        return 'No encontré ese nombre en este corte. Prueba con el apellido.';
      if(specific&&/\b(quien es|a que equipo pertenece|con quien trabaja)\b/.test(q)){
        last={units,person:specific,cut:r.cut};
        return describeChoices([specific])[0].label;
      }
      const keepPerson=follow||!(performance||indicator||zeros)&&!/\b(quienes|cuantos|cuantas personas)\b/.test(q);
      const person=specific||(keepPerson&&!own&&!explicit.length&&!all&&!byGroup&&!byUnit&&!byPerson&&!/\b(todos|completo)\b/.test(q)?last?.person:null);
      const rememberedScope={units:person?[person.unit]:units,person,cut:r.cut,selected};
      if(indicator){
        const split=byGroup||!!(follow&&last.byGroup&&!byPerson&&!byUnit);
        const unitsSplit=byUnit||!!(follow&&last.byUnit&&!byPerson&&!byGroup);
        const response=indicatorReply(r,groups,person,indicator,q,{byGroup:split,byUnit:unitsSplit,byPerson,ranked,previous:follow?last.periods:null});
        last={...rememberedScope,indicator,periods:response.periods,ranked,byGroup:split,byUnit:unitsSplit};
        metricCards=response.cards;
        return response.text;
      }
      if(performance){
        const named=r.ranking.filter(p=>tokens.includes(fold(monthName(p.month))));
        const prev=/mes (?:anterior|pasado)|periodo anterior/.test(q);
        const comparing=named.length>1||intent.compare&&!intent.plan&&!intent.reported&&(!named.length||/ambos|meses/.test(q));
        const requested=months.filter(m=>tokens.includes(m));
        const year=tokens.find(w=>/^20\d\d$/.test(w));
        if(requested.length>named.length)return 'Solo tengo el mes vigente y el anterior en el ranking.';
        const month=prev?r.ranking[0].month:named[0]?.month||(follow&&!/este mes|mes (actual|vigente)/.test(q)?last.month:null)||r.month;
        if(year&&!comparing&&!month.startsWith(year))return 'No hay cifras del ranking para ese año.';
        const split=byGroup||!!(follow&&last.byGroup&&!byUnit&&!byPerson);
        if(intent.type==='real'&&(person&&!person.people||byPerson)&&!intent.weekly&&!intent.daily){
          if(comparing||month!==r.month)return 'El detalle por ejecutivo solo está disponible para el mes vigente.';
        }else{
          last={...rememberedScope,metric:intent.type==='interviews'?'interview':intent.sales?'sales':'uf',intent,ranked,month:comparing?r.month:month,byGroup:split};
          return (comparing?r.ranking.map(p=>p.month):[month]).map(m=>
            performanceResponse(r,ctx,groups,m,intent,{person,byPerson,byGroup:split,byUnit,ranked,present:card=>metricCards.push(card)})).join('\n\n');
        }
      }
      if(!metric&&!person&&!/como|resumen|avance/.test(q))return 'Puedo revisar quiénes van en cero, la última venta, UF, activación y productividad. Prueba con el nombre de un ejecutivo.';
      const mode=metric||'summary';
      if(mode==='zero'&&/\b(?:mes (?:pasado|anterior)|octubre|noviembre|septiembre|agosto)\b/.test(q)&&!q.includes(fold(monthName(r.month))))
        return 'Los cero ventas disponibles corresponden a '+monthName(r.month)+' · corte '+showDay(r.cut)+'.';
      if(mode==='zero'){
        const names=/\b(quien(?:es)?|cuales|nombres|lista)\b/.test(q)||
          !byGroup&&!byUnit&&!ranked&&!/\b(cuantos|cuantas|cantidad|total)\b/.test(q);
        const split=byGroup?'coordinator':byUnit||ranked?'unit':undefined;
        last={units,selected,metric:mode,person,cut:r.cut,zeroUnits:[...new Set(groups.map(g=>g.unit))]};
        return showZero(r,groups,person,{names,split,ranked,ascending:/menos|menor/.test(q)});
      }
      const requested=months.findIndex(m=>tokens.includes(m));
      const period=requested<0?r.month:r.ranking?.find(p=>Number(p.month.slice(5))===requested+1)?.month;
      if((mode==='uf'||mode==='sales')&&requested>=0&&(!period||((person&&!person.people||byPerson)&&period!==r.month)))return 'No hay cifras de ese mes para este detalle.';
      const measures=gs=>{
        const m=summarize(gs);
        if(r.ranking){
          m.uf=rankedUf(gs,period,!!person||byGroup);
          m.sales=officialSales(gs,period,!!person||byGroup);
        }
        return m;
      };
      last={...rememberedScope,metric:mode};
      const prefix=(r.ranking&&['uf','sales','summary'].includes(mode)&&(!person||person.people)&&!byPerson?'Ranking · '+monthName(period):'Excel de productividad · '+showDay(r.cut))+' · '+(person?describeChoices([person])[0].label:units.join(' y ')||Object.keys(r.units).join(' · '))+'\n';
      function send(text){
        if(['uf','productivity','activation'].includes(mode)){
          const title={uf:'UF de la dotación',productivity:'Productividad',activation:'Activación'}[mode];
          const rows=text.split('\n').map(detail=>({detail}));
          metricCards.push({title,caption:prefix.trim(),rows});
        }
        return prefix+text;
      }
      const sale=p=>p.last?showDay(p.last):'Sin venta registrada';
      if(person&&!person.people){
        const p=person;
        if(mode==='activation')return prefix+'La activación se calcula por equipo. Consulta la de '+p.group+'.';
        const history=(r.prodMonths??[r.prodMonth]).map((m,i)=>(m?monthName(m)+' · ':'')+fmt(p.series?.[i]??(m===r.prodMonth?p.productivity:null))).join(' | ');
        return send((p.zero?'Cero venta':'Ventas')+' · '+p.sales+(p.sales===1?' negocio · ':' negocios · ')+fmt(p.uf)+' UF\nÚltima venta válida · '+sale(p)+'\nProductividad · '+history);
      }
      const list=person?[person]:groups;
      const result=gs=>{
        const m=measures(gs);
        if(mode==='last'){
          const ordered=m.people.slice().sort((a,b)=>(a.last||'').localeCompare(b.last||''));
          return ordered.map(p=>p.name+' · '+sale(p)).join('\n')||'Sin registros.';
        }
        if(mode==='activation')return 'Activación · '+pct(m.activation);
        if(mode==='productivity')return 'Productividad · '+fmt(m.productivity)+' ('+r.prodMonth+', corte '+showDay(r.prodCut)+')';
        if(mode==='sales')return fmt(m.sales)+(m.sales===1?' negocio':' negocios');
        if(mode==='uf')return fmt(m.uf)+' UF';
        return fmt(m.uf)+' UF · '+fmt(m.sales)+' negocios · '+m.zeros+' en cero';
      };
      const sorted=(entries,value)=>{
        if(!ranked)return entries;
        const sign=/menos|peor|menor/.test(q)?1:-1;
        return entries.slice().sort((a,b)=>value(a)==null?1:value(b)==null?-1:sign*(value(a)-value(b)));
      };
      if(byPerson&&['sales','productivity','uf'].includes(mode)){
        const unit={sales:'negocios',productivity:'de productividad',uf:'UF'}[mode];
        return send(sorted(list.flatMap(g=>g.people),p=>p[mode]).map(p=>p.name+' · '+fmt(p[mode])+' '+unit).join('\n'));
      }
      if((byGroup||byUnit)&&ranked){
        const rows=byUnit?[...new Set(list.map(g=>g.unit))].map(name=>({name,gs:list.filter(g=>g.unit===name)})):list.map(g=>({name:g.name,gs:[g]}));
        return send(sorted(rows,row=>measures(row.gs)[mode]).map(row=>row.name+' · '+result(row.gs)).join('\n'));
      }
      if(byUnit)return send([...new Set(list.map(g=>g.unit))].map(unit=>unit+' · '+result(list.filter(g=>g.unit===unit))).join('\n'));
      if(byGroup)return send(list.map(g=>g.name+' · '+result([g])).join('\n'));
      return send(result(list));
    },
  };
}

async function latestReport(scope){
  const response=await fetch(new URL('/rest/v1/rpc/pdr_productivity',import.meta.env.VITE_SUPABASE_URL),{
    method:'POST',headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({p_action:'read',p_data:{scope}}),signal:AbortSignal.timeout(16000)
  });
  if(!response.ok)throw Error('No se pudo consultar el Excel.');
  return response.json();
}
export function mountChat(context,scope='',product=false) {
  const reportChat=createReportChat();
  const chat=createConversation();
  const profile=welcome(scope);
  if(product)profile.questions=productQuestions;
  const host=document.createElement('div');
  host.className='pdr-assistant';
  host.innerHTML=`<section id="commercial-chat" hidden aria-label="Asistente comercial">
    <header><span class="chat-brand">${brandIcon}</span><div>Asistente comercial<small></small></div>
      <button class="chat-reset">Reiniciar</button><button aria-label="Cerrar asistente">×</button></header>
    <div role="log" aria-live="polite"></div><div class="prompts" hidden></div>
    <form><input aria-label="Pregunta comercial" maxlength="400" placeholder="Escribe tu pregunta…" required><button type="submit">Enviar</button></form></section>
    <button class="bubble" aria-controls="commercial-chat" aria-expanded="false" aria-label="Abrir asistente comercial" title="Asistente comercial">${brandIcon}</button>`;
  host.querySelector('header small').textContent=scope;
  document.body.append(host);
  const panel=host.querySelector('section'),trigger=host.querySelector('.bubble'),input=host.querySelector('input'),log=host.querySelector('[role=log]');
  const prompts=host.querySelector('.prompts');
  function suggestions(parent,questions){
    parent.replaceChildren();
    parent.hidden=!questions.length;
    for(const q of questions){
      const button=document.createElement('button');
      button.type='button';
      button.textContent=q;
      button.onclick=()=>{
        if(input.disabled)return;
        input.value=q;
        input.form.requestSubmit();
      };
      parent.append(button);
    }
  }
  function greet(){
    chat.reset();reportChat.reset();
    log.replaceChildren();
    suggestions(prompts,[]);
    const greeting=document.createElement('p');
    greeting.className='chat-hello';
    greeting.textContent=profile.title;
    const list=document.createElement('div');
    list.className='chat-questions';
    list.setAttribute('role','group');
    list.setAttribute('aria-label','Preguntas sugeridas');
    suggestions(list,profile.questions);
    log.append(greeting,list);
    log.scrollTop=0;
    input.value='';
  }
  function append(message,own=false){
    const line=document.createElement('p');
    line.textContent=message;
    if(own) line.className='mine';
    log.append(line);
    log.scrollTop=own?log.scrollHeight:Math.max(0,line.offsetTop-8);
  }
  function appendZeroSales(summary){
    const card=renderZeroSales(summary);
    log.append(card);
    log.scrollTop=Math.max(0,card.offsetTop-8);
  }
  function appendMetrics(cards){
    const block=renderMetricCards(cards);
    log.append(block);
    log.scrollTop=Math.max(0,block.offsetTop-8);
  }
  greet();
  function focusChat(){
    // Avoid opening the phone keyboard over the suggested questions.
    if(matchMedia('(pointer:coarse)').matches)host.querySelector('header button:last-child').focus({preventScroll:true});
    else input.focus({preventScroll:true});
  }
  function toggle(){
    panel.hidden=!panel.hidden;
    trigger.hidden=!panel.hidden;
    trigger.setAttribute('aria-expanded',String(!panel.hidden));
    if(panel.hidden)trigger.focus({preventScroll:true});
    else focusChat();
  }
  trigger.onclick=host.querySelector('header button:last-child').onclick=toggle;
  host.querySelector('.chat-reset').onclick=()=>{greet();focusChat();};
  host.onkeydown=e=>{if(e.key==='Escape'&&!panel.hidden)toggle();};
  host.querySelector('form').onsubmit=async e=>{
    e.preventDefault();
    if(input.disabled)return;
    const q=input.value.trim();
    if(!q)return;
    log.querySelector('.chat-questions')?.remove();
    suggestions(prompts,[]);
    append(q,true);
    input.value='';
    const controls=host.querySelectorAll('button[type=submit],.chat-reset,input');
    controls.forEach(el=>el.disabled=true);
    const loading=document.createElement('p');
    loading.textContent='Consultando…';
    log.append(loading);
    log.scrollTop=log.scrollHeight;
    try {
      const operation=operationsTopic(q);
      if(operation){
        const contextData=await context();
        const data=product?{...contextData,teams:await workspaceTeams([contextData.selected].filter(Boolean).length
          ?[contextData.selected]:Object.keys(contextData.report.units))}:contextData;
        reportChat.reset();
        loading.remove();
        append(operationsResponse(q,data,operation));
        return;
      }
      const explanation=indicatorExplanation(q);
      if(explanation){
        loading.remove();
        append(explanation);
        return;
      }
      const intent=indicatorTopic(q)?null:intentFor(q);
      let useExcel=product||(!chat.selection()?.pending&&(intent||reportTopic(q)||reportChat.follows(q)));
      let data;
      if(useExcel){
        data=product?await context():await latestReport(scope).catch(()=>null);
        if(!data?.report?.ranking&&intent&&!product)useExcel=false;
        if(useExcel&&!data)throw Error('No se pudo consultar el corte.');
        if(useExcel&&data?.report?.ranking&&(intent?.needsTeam||!indicatorTopic(q)&&reportChat.follows(q)&&!reportChat.zeroFollow(q)||reportChat.choices())){
          const teamData=await (product?workspaceTeams(Object.keys(data.report.units)).then(teams=>({teams})):context()).catch(()=>({teams:[]}));
          data={...teamData,...data};
        }
      }
      if(!useExcel)data=await context();
      if(!useExcel)reportChat.reset();
      else chat.reset();
      let reply=useExcel?reportChat.ask(q,data):profile.questions.includes(q)?chat.ask(q,data):await chat.converse(q,data);
      if(!useExcel&&intent&&intent.type!=='interviews')reply='Sin ranking oficial disponible. Solo registros del equipo.\n'+reply;
      loading.remove();
      const choices=useExcel?reportChat.choices():chat.selection()?.pending?.choices;
      if(choices?.length){
        append(reply.split('\n')[0]);
        const list=document.createElement('div');
        list.className='chat-questions';
        list.setAttribute('role','group');
        list.setAttribute('aria-label','Personas encontradas');
        suggestions(list,choices.map(p=>p.label));
        [...list.children].forEach((button,i)=>{
          button.textContent=(i+1)+'. '+choices[i].label;
          button.onclick=()=>{
            if(input.disabled)return;
            input.value=String(i+1);
            input.form.requestSubmit();
          };
        });
        log.append(list);
        log.scrollTop=Math.max(0,list.previousElementSibling.offsetTop-8);
      }else{
        suggestions(prompts,useExcel?reportChat.suggestions():nextQuestions(reply,chat.selection(),scope));
        const zeroSummary=useExcel?reportChat.presentation():null;
        if(zeroSummary)appendZeroSales(zeroSummary);
        else {
          const cards=useExcel?reportChat.metricPresentation():[];
          const metric=useExcel?null:chat.selection()?.metrics?.find(m=>['uf','interview','productivity'].includes(m));
          if(cards.length)appendMetrics(cards);
          else if(metric)appendMetrics([{title:{uf:'UF informadas',interview:'Entrevistas',productivity:'Productividad informada'}[metric],
            rows:reply.split('\n\n').map(detail=>({detail})),
          }]);
          else append(reply);
        }
      }
    } catch {
      loading.remove();
      suggestions(prompts,[q]);
      append('No pude actualizar las cifras. Puedes repetir la pregunta.');
    } finally {
      controls.forEach(el=>el.disabled=false);
      if(!panel.hidden)focusChat();
    }
  };
  return host;
}
