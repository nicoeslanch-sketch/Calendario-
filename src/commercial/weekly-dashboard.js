import { GROUPS, cards, fmt, esc, table, totals, approved, projectionRow, projectionTotals, showDay, ratio } from './model.js';
import { pct } from './insights.js';
import { dailyUfSummary } from './uf-daily.js';
import { actuals } from './actuals.js';
import { monthName } from './ranking.js';
import { unitComparison } from './comparison.js';
import { plot, progress } from './charts.js';

const series=(name,values)=>({name,values});
export function latestOverview(report,unit,week){
  const prompt=week?'La semana seleccionada todavía no tiene un corte comparable.':'Elige «Crear semana» en el selector para ingresar tu primera proyección.';
  const period=report?.ranking?.at(-1);
  const total=period&&actuals(report,unit,period.start,period.end);
  if(!total)return `<p class="sc-foot">${prompt}</p>`;
  const groups=report.units[unit].map(g=>({name:g.team||g.name,...actuals(report,unit,period.start,period.end,g.name)}));
  return `<section class="sc-week"><h2>Último resultado oficial · ${monthName(period.month)}</h2>
    <div class="sc-kpis"><div><small>UF netas</small><strong>${fmt(total.uf)}</strong></div>
    <div><small>Negocios del ranking</small><strong>${fmt(total.sales)}</strong></div>
    <div><small>Corte de ventas</small><strong>${showDay(total.until)}</strong></div></div>
    <p class="sc-foot">${prompt} Los gráficos muestran el acumulado del ranking desde el ${showDay(period.start)} hasta el ${showDay(total.until)}.</p>
    <div class="sc-charts">${plot('UF netas por equipo',groups.map(g=>g.name),[series('UF netas',groups.map(g=>g.uf))],{horizontal:true})}
    ${plot('Negocios por equipo',groups.map(g=>g.name),[series('Negocios',groups.map(g=>g.sales))],{horizontal:true})}</div></section>`;
}
export function weeklyDashboard(w,changes={},report,unit){
  if(!w)return latestOverview(report,unit);
  const sum=projectionTotals(w,changes);
  const rows=w.forms.map(f=>({name:f.name,...projectionRow(f,w.catalog,changes[f.id]),...totalsForInterviews(f)}));
  const daily=dailyUfSummary(w,changes);
  const interviews=totals(approved(w));
  const details=rows.map(m=>`<tr><td>${esc(m.name)}</td><td>${fmt(m.p)}</td><td>${fmt(m.r)}</td><td>${fmt(m.ufPlan)}</td><td>${fmt(m.ufReal)}</td>
    <td>${progress(m.ufReal,m.ufPlan)}</td><td>${fmt(m.smad)}</td><td>${fmt(m.plan)} / ${fmt(m.real)}</td><td>${fmt(m.pending)}</td></tr>`).join('');
  const seriesBySource=['p','r'].map((key,i)=>series(i?'Realizado informado':'Proyección',GROUPS.map(g=>sum[g+':'+key])));
  const names=rows.map(m=>m.name.split(' ').slice(0,2).join(' '));
  return `<div class="sc-week">
    ${actuals(report,unit,w.start_date,w.end_date)?unitComparison(report,unit,w,changes):latestOverview(report,unit,w)}
    <h2>Gestión informada · ${showDay(w.start_date)} – ${showDay(w.end_date)}</h2>
    ${cards([['UF informadas',fmt(sum.ufReal)],['UF proyectadas',fmt(sum.ufPlan)],['Meta semanal',fmt(w.target)],['Avance informado',pct(ratio(sum.ufReal,w.target))],['P / R informados',fmt(sum.p)+' / '+fmt(sum.r)],['Entrevistas realizadas',fmt(interviews.real)+' de '+fmt(interviews.plan)]])}
    <p class="sc-foot">Proyección semanal · Incluye ajustes de jefatura y las respuestas incorporadas. ${Object.keys(changes).length?'Hay cambios locales sin guardar.':''}</p>
    <div class="sc-charts">
    ${!report?.ranking?plot('UF por coordinador',names,[series('Proyectadas',rows.map(v=>v.ufPlan)),series('Vendidas',rows.map(v=>v.ufReal))],{horizontal:true}):plot('Entrevistas por coordinador',names,[series('Programadas',rows.map(v=>v.plan)),series('Realizadas',rows.map(v=>v.real))],{horizontal:true})}
    ${plot('Proyección y resultado por fuente',GROUPS,seriesBySource,{horizontal:true})}
    </div>
    <section class="sc-surface">${table(['Coordinador','P','R','UF proy.','UF informada','Cumplimiento','SMAD','Entrevistas plan / real','Pendientes'],details)}</section>
    <div class="sc-charts">${plot('UF informadas por día',daily.days.map(d=>showDay(d.day).slice(0,5)),[series('UF vendidas',daily.days.map(d=>d.total))])}</div>
    ${sum.ufReal!==daily.datedTotal?'<p class="sc-foot">El gráfico diario solo incluye registros con fecha. Los ajustes semanales se reflejan en el total.</p>':''}
    </div>`;
}
function totalsForInterviews(f){
  const {plan,real,pending}=totals(f.approved??[]);
  return {plan,real,pending};
}
