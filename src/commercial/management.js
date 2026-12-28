import { closingView } from './closing.js';
let closingMonth='';
import { UNITS, cards, esc, fmt, options, ratio, showDay, table, today, labelWeek } from './model.js';
import { indicators, monthOf, pct, currentMonth } from './insights.js';
import { readTeam } from './public-workspace.js';
import { mountChat } from './chat.js';
import { sumUf } from './uf-daily.js';
import './commercial.css';
import './team.css';
import { offsetDay, monday } from './model.js';
import { compareWeek, comparisonTable, comparisonCharts, cutoffNote } from './comparison.js';
import { actuals } from './actuals.js';
import { rankedUf, monthName } from './ranking.js';
import { managerCharts, drawCharts, plot, progress } from './charts.js';
let graphical=false,official=null;
function officialPanel(){
  if(!official?.ranking)return '';
  const periods=official.ranking, entries=Object.entries(official.units);
  const groups=entries.flatMap(([,list])=>list);
  const total=rankedUf(groups,official.month);
  const labels=entries.map(([unit])=>unit);
  const data=periods.map(p=>({name:monthName(p.month),values:entries.map(([,list])=>rankedUf(list,p.month))}));
  if(graphical)return `<section class="sc-charts manager-ranking" aria-label="Ranking y evolución de UF">
    ${plot('UF netas por unidad · mes vigente y anterior',labels,data)}
    ${rankingTrend(official,month,range)}
  </section>`;
  return `<section class="sc-official manager-ranking-summary">
    <div><small>RANKING · ${monthName(official.month).toUpperCase()} · AL ${showDay(official.rankCut||official.cut)}</small>
      <strong>${fmt(total)} UF</strong>
      <small>Mes anterior · ${fmt(rankedUf(groups,periods[0].month))} UF</small>
      <div class="sc-totals">${entries.sort((a,b)=>rankedUf(b[1],official.month)-rankedUf(a[1],official.month)).map(([unit,list])=>`<div><span>${esc(unit)}</span><b>${fmt(rankedUf(list,official.month))}</b></div>`).join('')}</div>
      <a href="/?productividad=Gerencia">Ver equipos y ejecutivos →</a></div>
    </section>
    <details data-key="goals" class="sc-closings"><summary>Metas y cierre por coordinador</summary>
      <div id="closing-panel">${closingView(official,entries.flatMap(([unit,list])=>list.map(g=>({...g,unit}))),teams,closingMonth)}</div>
    </details>`;
}
function rankingTrend(report,selectedMonth,selectedRange){
  const period=report.ranking.find(p=>p.month===selectedMonth);
  if(!period)return '<p>Sin ranking oficial para el mes seleccionado.</p>';
  const [from,to]=selectedRange?selectedRange.split('/'):[period.start,period.end];
  const start=[period.start,from].sort().at(-1);
  const end=[period.end,to,report.rankCut||report.cut].sort()[0];
  if(start>end)return '<p>Sin corte oficial para las fechas seleccionadas.</p>';
  const days=[];
  for(let day=start;day<=end;day=offsetDay(monday(day),7))days.push(offsetDay(monday(day),6)<end?offsetDay(monday(day),6):end);
  const series=Object.keys(report.units).map(unit=>({name:unit,values:days.map(day=>actuals(report,unit,start,day)?.uf??null)}));
  return plot('UF netas acumuladas · '+monthName(period.month),days.map(showDay),series,{line:true});
}
function comparison(all){
  if(!official?.ranking)return '';
  const period=official.ranking.find(p=>p.month===month);
  const rows=teams.flatMap(t=>t.weeks.filter(w=>monthOf(t,w)===month&&(!range||rangeKey(w)===range))
    .map(w=>({...compareWeek(official,t.unit,w),name:t.unit,detail:labelWeek(w),
      short:t.unit+' '+showDay(w.start_date).slice(0,5)}))).sort((a,b)=>a.week.start_date.localeCompare(b.week.start_date));
  if(!period)return '<p class="sc-foot">Sin ranking para este mes. Se muestran los registros de los equipos.</p>';
  const totals=teams.map((t,i)=>{
    const weeks=rows.filter(r=>r.unit===t.unit);
    const aligned=weeks.every(r=>r.week.start_date>=period.start&&r.week.end_date<=period.end);
    const actual=!aligned?null:range?weeks[0]?.actual:actuals(official,t.unit,period.start,period.end);
    const sum=key=>weeks.length&&weeks.every(w=>w[key]!=null)?sumUf(weeks.map(w=>w[key])):null;
    return {name:t.unit,actual,plan:sum('plan'),plannedSales:sum('plannedSales'),goal:all[i].target,
      detail:!aligned?'Fechas fuera del ranking':range?'Semana seleccionada':weeks.length+' semanas registradas'};
  });
  return `<h2>Proyectado y real · ${range?'Semana':monthName(month)}</h2>
    ${cutoffNote(official)}
    ${range?'':`<p class="sc-foot">Período del ranking · ${showDay(period.start)} – ${showDay(period.end)}. La proyección suma las semanas registradas. Sin proyección completa se muestra —.</p>`}
    ${graphical?comparisonCharts(totals):comparisonTable(totals,'Unidad')}
    ${!graphical&&!range&&rows.length?`<details class="group" data-key="weeks"><summary>Comparar semana a semana</summary>${comparisonTable(rows,'Unidad y semana')}</details>`:''}`;
}
function summaryTable(all){
  return `<div class="sc-surface">${table(['Unidad','UF inf. / meta','Avance','Entrevistas / plan','Ventas','Cierre','UF por activo','Compromisos'],all.map((m,i)=>{
    const unit=teams[i].unit;
    return `<tr><td><button class="sc-link" data-focus-unit="${unit}">${unit}</button><small>${esc(UNITS[unit])}</small></td>
      <td>${fmt(m.uf)} / ${fmt(m.target)}</td><td>${progress(m.uf,m.target)}</td><td>${fmt(m.real)} / ${fmt(m.plan)}</td>
      <td>${fmt(m.sales)}</td><td>${pct(m.closing)}</td><td>${fmt(m.productivity)}</td><td>${m.done} / ${m.tasks}</td></tr>`;
  }).join(''))}</div>`;
}

const root=document.querySelector('#app');
document.body.classList.add('commercial');
document.title='Gabriel De Luca · Gerencia Santa Clara';
let teams=[], month='', range='', confirmed=false, loading=false;
async function rpc(name,args) {
  const response=await fetch(new URL('/rest/v1/rpc/'+name,import.meta.env.VITE_SUPABASE_URL),{
    method:'POST',headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify(args),signal:AbortSignal.timeout(20000),
  });
  if(!response.ok) throw Error('Sin conexión con la unidad.');
  return response.json();
}
const load=()=>Promise.all(Object.keys(UNITS).map(unit=>readTeam(unit,rpc)));
const row=values=>'<tr>'+values.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
const rangeKey=w=>w.start_date+'/'+w.end_date;
const scope=t=>range?{week:t.weeks.find(w=>rangeKey(w)===range && monthOf(t,w)===month)?.id||'missing',confirmed}:{month,confirmed};
function unitDetail(t,m) {
  const period=t.periods.find(p=>p.month===month);
  const leaders=new Map(t.roster.filter(e=>!e.parent && e.status==='Activo').map(e=>[e.id,e.name]));
  for(const i of m.items) leaders.set(i.f.coordinator,i.f.name);
  return `<details class="group" data-key="${t.unit}"><summary>${t.unit} · ${UNITS[t.unit]} · ${fmt(m.uf)} UF · ${fmt(m.real)} entrevistas</summary>
    <div class="sectionhead"><p>${period?showDay(period.start)+' – '+showDay(period.end):'Sin mes definido'} · ${m.received.length} por revisar · ${m.pending.length} sin respuesta${m.manual?' · Hay ajustes manuales':''}</p>
    <a href="/?unidad=${t.unit}&amp;publico=1&amp;mes=${esc(month)}&amp;seccion=proyeccion${range?'&amp;semana='+esc(scope(t).week):''}">Gestionar unidad →</a></div>
    ${[...leaders].map(([id,name])=>{
      const filter={...scope(t),coordinator:id};
      const c=indicators(t,filter);
      const people=new Map((c.items.length?c.items.flatMap(i=>i.f.roster):t.roster.filter(e=>e.parent===id && e.status==='Activo')).map(e=>[e.id,e.name]));
      return `<details class="group" data-key="${esc(t.unit+id)}"><summary>${esc(name)} · ${fmt(c.uf)} UF · ${fmt(c.real)} entrevistas · ${pct(c.closing)} cierre</summary>
        <p>Meta UF · ${fmt(c.target)} &nbsp; Avance · ${pct(c.attainment)} &nbsp; Compromisos · ${c.done}/${c.tasks}</p>
        ${table(['Ejecutivo','Entrevistas / plan','Ventas','Cierre','UF informadas'],[...people].map(([executive,person])=>{
          const e=indicators(t,{...filter,executive});
          return row([person,fmt(e.real)+' / '+fmt(e.plan),fmt(e.sales),pct(e.closing),fmt(e.uf)]);
        }).join(''))}
        <small>Las UF por ejecutivo provienen de formularios. Los ajustes de jefatura quedan en el total del coordinador.</small></details>`;
    }).join('')}</details>`;
}
function render(){
  const expanded=new Set([...root.querySelectorAll('details[open]')].map(x=>x.dataset.key));
  const months=new Set([today().slice(0,7),...(official?.ranking?.map(p=>p.month)??[]),...teams.flatMap(t=>[...t.periods.map(p=>p.month),...t.weeks.map(w=>monthOf(t,w))])]);
  if(!month) month=teams.map(t=>currentMonth(t)).find((m,i)=>teams[i].periods.some(p=>p.month===m))||today().slice(0,7);
  const weeks=new Map(teams.flatMap(t=>t.weeks.filter(w=>monthOf(t,w)===month).map(w=>[rangeKey(w),labelWeek(w)])));
  if(!weeks.has(range)) range='';
  const all=teams.map(t=>indicators(t,scope(t)));
  const sum=k=>sumUf(all.map(m=>m[k]));
  const uf=sum('uf'), active=sum('active');
  const complete=all.every(m=>m.target!=null);
  const close=all.some(m=>m.items.some(i=>i.missingSales))?null:ratio(sum('sales'),sum('real'));
  const periods=new Set(teams.map(t=>t.periods.find(p=>p.month===month)).map(p=>p?.start+'/'+p?.end));
  root.innerHTML=`<main class="management"><header class="page-context"><a href="/?inicio">← Perfiles</a><span>Santa Clara · Actualizado ${new Date().toLocaleTimeString('es-CL')}</span></header>
    <div class="page-title"><div><h1>Visión general</h1><p>Gabriel De Luca · Gerente de Santa Clara</p></div></div>
    <nav aria-label="Vista de gerencia" class="sc-switch"><button data-panel="list" aria-pressed="${!graphical}">Resumen</button><button data-panel="charts" aria-pressed="${graphical}">Panel gráfico</button><a href="/?productividad=Gerencia">Productividad →</a></nav>
    <h2>${graphical?'Comparación y evolución':'Gestión comercial'}</h2>
    <div class="toolbar"><label>Mes comercial<select id="month">${options([...months].sort().reverse(),month)}</select></label>
    <label>Semana<select id="range"><option value="">Mes completo</option>${options([...weeks].sort(),range)}</select></label>
    <label>Datos<select id="confirmed">${options([['all','Con recibidos'],['yes','Aprobados y ajustes']],confirmed?'yes':'all')}</select></label></div>
    ${periods.size>1?'<p class="notice">Las fechas comerciales difieren entre unidades. Revisa cada rango antes de comparar.</p>':''}
    ${officialPanel()}
    ${comparison(all)}
    <h2>Gestión informada por los equipos</h2>
    ${graphical?'':cards([['UF informadas',fmt(uf)],['Avance informado',complete?pct(ratio(uf,sum('target'))):'Meta parcial'],['Entrevistas / plan',fmt(sum('real'))+' / '+fmt(sum('plan'))],['Cierre',pct(close)],['UF por activo',fmt(active&&uf!=null?uf/active:null)],['Compromisos',pct(ratio(sum('done'),sum('tasks')))]])}
    <p>${sum('received')} formularios por revisar · ${sum('pending')} sin respuesta · ${confirmed?'Solo aprobados y ajustes':'Incluye resultados preliminares'}.</p>
    ${graphical?managerCharts(teams,all,!!official?.ranking):summaryTable(all)}
    <small>— indica dato faltante o cálculo sin base. Cierre = ventas / entrevistas realizadas. La productividad usa ejecutivos activos únicos del período. Se excluyen tareas canceladas.</small>
    ${graphical?'':`<h2>Detalle por jefatura</h2>${teams.map((t,i)=>unitDetail(t,all[i])).join('')}`}<div role="status" id="sync"></div></main>`;
  drawCharts(root);
  for(const d of root.querySelectorAll('details')) d.open=expanded.has(d.dataset.key);
}
root.addEventListener('click',({target})=>{
  if(target.dataset.focusUnit){
    const group=root.querySelector('details[data-key="'+target.dataset.focusUnit+'"]');
    group.open=true;group.scrollIntoView({block:'start'});return;
  }
  if(target.dataset.period){
    closingMonth=target.dataset.period;
    render();
    root.querySelector('#closing-panel [aria-pressed="true"]')?.focus();
    return;
  }
  if(!target.dataset.panel)return;
  graphical=target.dataset.panel==='charts';
  render();
  root.querySelector('[aria-pressed="true"]').focus();
});
root.addEventListener('change',({target})=>{
  if(target.id==='month'){month=target.value;range='';}
  if(target.id==='range') range=target.value;
  if(target.id==='confirmed') confirmed=target.value==='yes';
  render();
  document.getElementById(target.id)?.focus();
});
async function refresh(){
  if(loading || document.hidden) return;
  loading=true;
  try{
    const fresh=await load();
    if(JSON.stringify(fresh)!==JSON.stringify(teams)||document.querySelector('#sync')?.textContent) {
      teams=fresh;
      render();
    }
  } catch {
    if(!teams.length) root.innerHTML='<main class="access">No se pudieron consultar las tres unidades. <a href="/?gerencia">Reintentar</a></main>';
    else document.querySelector('#sync').textContent='Datos sin actualizar. Reintentando…';
  } finally {loading=false;}
}
root.innerHTML='<main class="access">Consultando las tres unidades…</main>';
refresh();
async function refreshRanking(){
  if(document.hidden)return;
  try{
    const {report}=await rpc('pdr_productivity',{p_action:'read',p_data:{scope:'Gerencia'}});
    if(JSON.stringify(report)!==JSON.stringify(official)){
      official=report;
      if(teams.length)render();
    }
  }catch{ /* El resumen semanal funciona aunque el ranking no esté disponible. */ }
}
refreshRanking();
setInterval(refreshRanking,120000);
setInterval(refresh,30000);
window.addEventListener('focus',refresh);
mountChat(async()=>({teams:await load(),month,range,confirmed}), 'Gerencia');
