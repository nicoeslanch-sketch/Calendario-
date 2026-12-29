import { committeeData } from './committee.js';
import { UNITS, fmt, monday, showDay, today, offsetDay, ratio } from './model.js';
import { indicators, pct, covers, monthOf } from './insights.js';
import { sumUf } from './uf-daily.js';
import { actuals, officialSales } from './actuals.js';
import { rankedUf, monthName } from './ranking.js';
import { progressOf } from './closing.js';
import { words, matchPeople, normalizeQuery } from './chat-names.js';

export function intentFor(input){
  const q=normalizeQuery(input);
  if(/\b(?:0|cero|ceros) ventas?\b/.test(q))return null;
  if(/\b(ayuda|agendar|agenda|crear|ingresar|editar|borrar|registrar|descargar|funciona|significa|calcula|configurar|guardar|formulario|minutas?|tareas?|compromisos?|tasa|conversion|porcentaje de cierre|cero|ceros|sin vender|sin ventas?|ultima venta|no han vendido|sauce|alerta|activacion|productividad)\b/.test(q))return null;
  const forecast=/pronostic|cuanto .*al cierre|cuantas uf .*a cerrar|estimacion de cierre|proyeccion (?:de|al) cierre|ritmo actual|a este ritmo|cerrariamos|terminariamos|vamos a cerrar|cerraremos|cerraria/.test(q);
  const goal=/\b(metas?|objetivos?|bonolandia|cumplimiento|cumplio|cumplieron|cerro|cerraron|emitidas?|cuota)\b/.test(q)&&!/ventas? cerr/.test(q);
  const summary=/resum|balance|panorama|como (?:le |les )?(?:van|va|vamos) (?:las tres unidades|mi equipo|pioneros|matrix|olimpo|rodolfo|mauricio|manuel)/.test(q);
  const interviews=/entrev|citas|entreb|hablaron con|con cuantas personas hablaron/.test(q);
  const uf=/\b(s?ufs?|fomento|facturado|facturacion|monto)\b|cuanto .*vendido/.test(q);
  const sales=/\b(negocios?|ventas?|vendieron|vendido|vendio|contratos?)\b/.test(q)&&!uf;
  const plan=/proyec|proyecion|planifica|\bplan\b|presupuest/.test(q);
  const reported=/informa|reporta|declara|cargaron|ingresaron|anotaron|segun (?:el |los )?(?:jefe|equipo|coordinador)/.test(q);
  const weekly=/\b(semana|semanal|semanales)\b/.test(q);
  const daily=/\b(hoy|ayer)\b/.test(q);
  const compare=/compar|versus|\bvs\b|diferencia/.test(q);
  const periodComparison=compare&&/meses|mes (?:anterior|actual|vigente|pasado)|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre/.test(q);
  const committee=!sales&&(/comite|cierre estimado|proyeccion (?:al|de) cierre|proyecta.*(?:al cierre|cerrar|fin de mes)/.test(q));
  const type=committee?'committee':forecast?'forecast':interviews?'interviews':summary?'summary':goal?'goal':plan?'plan':reported?'reported':uf||sales||periodComparison?'real':null;
  if(!type||/\b(por dia|dia a dia|cada dia|por fecha)\b|\d+[/-]\d+[/-]\d+/.test(input))return null;
  return {q,type,sales,uf,plan,reported,compare,weekly,daily,needsTeam:weekly||type!=='real'&&type!=='forecast'};
}

const span=(a,b)=>1+(Date.parse(b)-Date.parse(a))/86400000;
function closure(groups,teams,month,q,archived){
  const list=groups.map(g=>({g,...progressOf(g,month,teams,archived)}));
  const selected=list.filter(x=>x.target!=null).sort((a,b)=>(b.rate??-Infinity)-(a.rate??-Infinity));
  const won=selected.filter(x=>x.rate>=100);
  const onlyWon=/quien|cumplieron|cerraron/.test(q)&&!/quien.*(?:mas|menos|mejor|peor)/.test(q)&&!/falta|sin cumplir|no (?:han |la )?(?:cumpli|cerr)/.test(q);
  const rows=onlyWon?won:/no (?:han |la )?(?:cumpli|cerr)/.test(q)?selected.filter(x=>x.rate!=null&&x.rate<100):selected;
  const source=selected.find(x=>x.saved)?.saved;
  const title=monthName(month)+' · '+(source?'Bonolandia · UF emitidas al '+showDay(source.cut):'UF netas del ranking y metas de jefatura');
  if(!selected.length)return title+'\nSin metas cargadas para esta selección.';
  const missing=list.length-selected.length;
  return [title,won.length+' de '+selected.length+' metas cumplidas al 100 % o más.'+(missing?' Sin meta · '+missing+'.':''),
    ...rows.map(({g,amount,target,rate,status})=>g.name+' · '+g.unit+' · '+fmt(amount)+' de '+fmt(target)+' UF · '+pct(rate)+' · '+status)].join('\n');
}

function timeWindow(t,intent,day){
  const {q,weekly,daily}=intent;
  if(daily){
    const stamp=q.includes('ayer')?offsetDay(day,-1):day;
    return {start:stamp,end:stamp,filter:{day:stamp}};
  }
  if(!weekly)return null;
  const prev=/anterior|pasada/.test(q);
  const current=t?.weeks.find(w=>covers(w,day));
  const week=prev?t?.weeks.filter(w=>w.end_date<(current?.start_date||monday(day))).sort((a,b)=>b.end_date.localeCompare(a.end_date))[0]:current;
  const start=week?.start_date||offsetDay(monday(day),prev?-7:0);
  return {start,end:week?.end_date||offsetDay(start,6),filter:{week:week?.id||'missing'}};
}

function detail(report,ctx,entry,month,intent){
  const {unit,group,person,groups,name}=entry;
  const {q,type,plan,sales,compare}=intent;
  const t=ctx.teams?.find(t=>t.unit===unit);
  const period=report.ranking.find(p=>p.month===month);
  const cut=report.rankCut||report.cut;
  const range=timeWindow(t,intent,ctx.day||today());
  const dates=range?' · '+showDay(range.start)+' – '+showDay(range.end):'';
  const label=name+dates;
  const official=range?actuals(report,unit,range.start,range.end,group?.name):
    {uf:rankedUf(groups,month,!!group),sales:officialSales(groups,month,!!group)};
  const net=official?.uf;
  const count=official?.sales;
  const numeric=sales?count:net;
  const metric=sales?' negocios':' UF';
  const number=value=>value==null?'Sin dato':fmt(value)+metric;
  const result=(value,text)=>{
    const [primary,...detail]=text.split(' · ');
    return {value,line:label+' · '+text,card:{label,value:primary,detail:detail.join(' · ')}};
  };
  if(type==='committee'){
    if(!t||person||!period)return result(null,'El cierre se calcula por coordinación y unidad.');
    const weeks=t.weeks.filter(w=>monthOf(t,w)===month);
    const selected=weeks.find(w=>w.id===ctx.week||w.start_date+'/'+w.end_date===ctx.range);
    const w=weeks.find(w=>w.id===range?.filter.week)||selected||weeks.find(w=>covers(w,ctx.day||today()))||
      weeks.filter(w=>w.end_date>cut).sort((a,b)=>a.start_date.localeCompare(b.start_date))[0];
    if(!w)return result(null,'Sin semana con proyección de cierre para el mes.');
    const week={...w,forms:w.forms.map(f=>f.state==='Recibido'?{...f,approved:f.reported}:f)};
    const data=committeeData({official:report,unit,team:t,week});
    const r=group?data.rows.find(row=>row.group?.name===group.name):data.total;
    if(r?.close==null)return result(null,'Sin proyección de cierre comparable para esta semana.');
    return result(r.close,fmt(r.close)+' UF de cierre estimado · semana del '+showDay(w.start_date)+
      '\n'+fmt(r.net)+' UF reales · '+fmt(r.pending)+' pendientes de la semana · '+fmt(r.later)+' para el resto del mes');
  }
  if(type==='forecast'){
    if(!period||range||month!==report.month||cut<period.start||cut>=period.end||numeric==null||person)
      return result(null,'Sin pronóstico disponible para este período.');
    const projected=numeric*span(period.start,period.end)/span(period.start,cut);
    return result(projected,number(sales?Math.round(projected):projected)+(sales?' estimados al ':' estimadas al ')+showDay(period.end)+' · '+number(numeric)+' reales');
  }
  if(type==='real')return result(person?null:numeric,person?'Sin detalle diario individual en el ranking.':
    numeric==null?'Sin dato del ranking para el período.':number(numeric)+(official.partial?' hasta el '+showDay(official.until):''));
  if(!t)return result(null,'Gestión no disponible.');
  const filter={...(range?.filter||{month}),confirmed:ctx.confirmed||/aprobada|aprobado/.test(q)};
  if(group){
    const matches=matchPeople(t.roster.filter(p=>!p.parent),words(group.name).filter(w=>!/^\d+$/.test(w)));
    if(matches.length!==1)return result(null,'Sin coincidencia única en la dotación.');
    filter.coordinator=matches[0].id;
    if(person){
      const people=matchPeople(t.roster.filter(p=>p.parent===filter.coordinator),words(person.name));
      if(people.length!==1)return result(null,'Sin coincidencia única en la dotación.');
      filter.executive=people[0].id;
    }
  }
  const m=indicators(t,filter);
  const pending=m.received.length&&!filter.confirmed?' · '+m.received.length+' por revisar':'';
  const done=m.real,scheduled=m.plan;
  const attendance=done==null&&scheduled==null?'Sin entrevistas registradas':
    fmt(done)+' entrevistas realizadas · '+fmt(scheduled)+' proyectadas'+(ratio(done,scheduled)!=null?' · '+pct(ratio(done,scheduled))+' del plan':'');
  if(type==='interviews'){
    const lines=[];
    if(intent.weekly&&/cuales|lista|detalle|cuando|quienes|por dia/.test(q)){
      for(const {f,rows} of m.items)for(const r of rows){
        if(r.real==null&&r.plan==null)continue;
        const personName=f.roster.find(p=>p.id===r.executive)?.name||f.name;
        lines.push(showDay(r.day)+' · '+personName+' · '+fmt(r.real)+' de '+fmt(r.plan)+(r.source?' · '+r.source:''));
      }
    }
    return result(plan?scheduled:done,[attendance+pending,...lines].join('\n'));
  }
  if(intent.daily)return result(null,'La proyección se compara por semana o mes comercial.');
  const sum=k=>sumUf(m.items.map(i=>person?i[k]:i.projection[k]));
  const planned=sum(sales?'p':'ufPlan');
  if(type==='summary'){
    const real=person?'El ranking no detalla operaciones individuales por día.':range&&cut<range.start?'El ranking aún no cubre estas fechas.':'Ranking · '+(net==null?'sin UF disponibles':fmt(net)+' UF netas')+' · '+(count==null?'sin negocios disponibles':fmt(count)+' negocios');
    const weekly=m.items.length?'Proyección · '+fmt(sum('ufPlan'))+' UF · '+fmt(sum('p'))+' negocios\nEquipo · '+attendance+pending+' · '+m.pending.length+' formularios pendientes':'Sin registros del equipo para este período.';
    return result(net,real+'\n'+weekly);
  }
  const value=plan?planned:sales?sum('r'):m.uf;
  const actual=person?null:numeric;
  const delta=value!=null&&actual!=null?sumUf([actual,-value]):null;
  return result(value,(value==null?(plan?'Sin proyección registrada':'Sin registro del equipo'):number(value)+(plan?(sales?' proyectados':' proyectadas'):(sales?' informados':' informadas')))+pending+
    (plan||compare?' · Ranking real · '+number(actual)+(delta!=null?' · Diferencia '+(delta>0?'+':'')+number(delta):''):''));
}

export function performanceResponse(report,ctx,groups,month,intent,{person,byPerson,byGroup,byUnit,ranked,present=()=>{}}){
  const {type,q}=intent;
  const single=person?.people?person:person?groups.find(g=>g.unit===person.unit&&person.key.startsWith(g.key+'/')):null;
  if(single)groups=[single];
  if(type==='goal')return person&&!person.people?'Las metas corresponden a los coordinadores.':closure(groups,ctx.teams||[],month,q,Object.values(report.units).flat().some(g=>g.closings?.[month]));
  const units=[...new Set(groups.map(g=>g.unit))];
  const each=byGroup||single||ranked&&units.length===1&&!byUnit;
  const entries=byPerson||person&&!person.people?groups.flatMap(g=>g.people.filter(p=>!person||person.people||person.name===p.name).map(p=>({unit:g.unit,name:p.name,group:g,groups:[g],person:p}))):
    each?groups.map(g=>({unit:g.unit,name:g.name+' · '+g.unit,group:g,groups:[g]})):
    units.map(unit=>({unit,name:UNITS[unit]+' · '+unit,groups:groups.filter(g=>g.unit===unit)}));
  const rows=entries.map(entry=>detail(report,ctx,entry,month,intent));
  const sign=/menos|peor|menor/.test(q)?1:-1;
  if(ranked)rows.sort((a,b)=>a.value==null?1:b.value==null?-1:sign*(a.value-b.value));
  const cut=report.rankCut||report.cut;
  const period=report.ranking.find(p=>p.month===month);
  const source='Ranking oficial al '+showDay(!intent.weekly&&!intent.daily&&period?.end<cut?period.end:cut);
  const label=type==='committee'?'Proyección de cierre del equipo · '+source:type==='forecast'?'Pronóstico lineal al ritmo diario del ranking al '+showDay(cut)+' · estimación, no es el plan del equipo':
    type==='interviews'?'Entrevistas registradas por los equipos':type==='reported'&&!intent.compare?'Informado por el equipo':type==='real'?source:'Gestión del equipo y '+source;
  const header=(intent.weekly||intent.daily?'':monthName(month)+' · ')+label+
    (type==='plan'&&!intent.weekly?'\nPlan de las semanas registradas frente al acumulado del mes.':'');
  const total=type==='real'&&!intent.weekly&&!intent.daily&&!each&&!byPerson&&units.length>1?
    '\n'+(units.length===3?'Santa Clara':'Total')+' · '+fmt(intent.sales?officialSales(groups,month):rankedUf(groups,month))+(intent.sales?' negocios':' UF netas'):'';
  const unavailable=ranked&&type==='interviews'&&rows.length&&rows.every(r=>r.value==null)
    ?'Sin '+(intent.plan?'proyecciones':'entrevistas realizadas')+' para ordenar en este período.':'';
  const isUF=!intent.sales&&['real','plan','reported','forecast','committee'].includes(type);
  const title=type==='interviews'?'Entrevistas':isUF?({
    real:'UF oficiales',plan:'UF proyectadas',reported:'UF informadas',forecast:'Pronóstico de UF',committee:'Proyección de cierre',
  })[type]:null;
  const limit=Number(/\btop (\d{1,2})\b/.exec(q)?.[1]);
  const shown=limit>0?rows.filter(row=>row.value!=null).slice(0,limit):rows;
  if(title)present({
    title,caption:header,notes:[unavailable,total.trim()].filter(Boolean),
    rows:shown.map(({card,value},i)=>ranked&&value!=null?{...card,label:(i+1)+'. '+card.label}:card),
  });
  if(unavailable)return header+'\n'+unavailable+' Esto no equivale a cero.\n'+rows.map(r=>r.line).join('\n');
  return header+'\n'+shown.map(({line,value},i)=>(ranked&&value!=null?(i+1)+'. ':'')+line).join('\n')+total;
}
