import { actuals } from './actuals.js';
import { esc, fmt, projectionTotals, showDay, table } from './model.js';
import { sumUf } from './uf-daily.js';
import { plot, progress } from './charts.js';

export function compareWeek(report,unit,w,changes={},coord){
  const subset=coord?{...w,forms:[coord]}:w;
  const projection=projectionTotals(subset,changes);
  const actual=actuals(report,unit,w.start_date,w.end_date,coord?.name);
  return {unit,week:w,actual,goal:coord?null:w.target,plan:projection.ufPlan,plannedSales:projection.p,
    reported:projection.ufReal,reportedSales:projection.r};
}
const delta=(a,b)=>a==null||b==null?'—':(a>b?'+':'')+fmt(sumUf([a,-b]));
function status(m){
  return !m.actual?'Sin corte':m.actual.partial?'Parcial al '+showDay(m.actual.until):m.week?'Semana completa':'Mes completo';
}
export function comparisonTable(rows,heading='Semana'){
  return `<div class="sc-surface">${table([heading,'Meta UF','UF proyectadas','UF reales','Real − proy.','Avance meta','Neg. proyectados','Neg. reales','Real − proy.'],
    rows.map(m=>`<tr><td><b>${esc(m.name)}</b><small>${esc(m.detail||'')} · ${status(m)}</small></td>
    <td>${fmt(m.goal)}</td><td>${fmt(m.plan)}</td><td><b>${fmt(m.actual?.uf)}</b></td><td>${delta(m.actual?.uf,m.plan)}</td>
    <td>${progress(m.actual?.uf,m.goal)}</td><td>${fmt(m.plannedSales)}</td><td><b>${fmt(m.actual?.sales)}</b></td><td>${delta(m.actual?.sales,m.plannedSales)}</td></tr>`).join(''))}</div>`;
}
export function comparisonCharts(rows){
  const labels=rows.map(m=>m.short||m.name);
  const series=(key,metric)=>[{name:'Proyectado',values:rows.map(m=>m[key]??null)},{name:'Real',values:rows.map(m=>m.actual?.[metric]??null)}];
  return `<div class="sc-charts">${plot('UF netas',labels,series('plan','uf'),{horizontal:true})}
    ${plot('Negocios',labels,series('plannedSales','sales'),{horizontal:true})}</div>`;
}
export function cutoffNote(report){
  return `<p class="sc-foot">Real · Ranking neto al ${showDay(report?.rankCut||report?.cut)}. La proyección cubre la semana completa. En semanas parciales solo se cuentan movimientos hasta el corte.</p>`;
}
export function unitComparison(report,unit,w,changes){
  const m=compareWeek(report,unit,w,changes);
  if(!m.actual)return '<p class="sc-foot">Sin corte del ranking para estas fechas. Las cifras siguientes son las informadas por la unidad.</p>';
  const groups=w.forms.map(f=>({...compareWeek(report,unit,w,changes,f),name:f.name,short:f.name.split(' ').slice(0,2).join(' ')}));
  const gap=m.goal!=null?sumUf([m.goal,-m.actual.uf]):null;
  return `<h2>Proyectado y real · ${status(m)}</h2>
    <div class="sc-kpis">
      <div><small>Meta semanal</small><strong>${fmt(m.goal)} UF</strong>${gap==null?'Sin meta':gap>0?'Faltan '+fmt(gap)+' UF':'Meta alcanzada'}</div>
      <div><small>UF reales</small><strong>${fmt(m.actual.uf)}</strong>${fmt(m.plan)} proyectadas</div>
      <div><small>Negocios reales</small><strong>${m.actual.sales}</strong>${fmt(m.plannedSales)} proyectados</div>
    </div>${cutoffNote(report)}
    ${comparisonCharts(groups)}
    <div class="sc-surface">${table(['Coordinador','UF proyectadas','UF reales','Diferencia UF','Neg. proyectados','Neg. reales','Diferencia neg.'],
      groups.map(g=>`<tr><td>${esc(g.name)}</td><td>${fmt(g.plan)}</td><td>${fmt(g.actual?.uf)}</td><td>${delta(g.actual?.uf,g.plan)}</td><td>${fmt(g.plannedSales)}</td><td>${fmt(g.actual?.sales)}</td><td>${delta(g.actual?.sales,g.plannedSales)}</td></tr>`).join(''))}</div>
    ${groups.some(g=>!g.actual)?'<p class="sc-foot">— indica que falta un valor o que no se pudo conciliar el equipo con el ranking.</p>':''}`;
}
