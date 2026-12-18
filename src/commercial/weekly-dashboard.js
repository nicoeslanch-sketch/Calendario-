import { GROUPS, cards, fmt, esc, table, totals, approved, projectionRow, projectionTotals, showDay, ratio } from './model.js';
import { pct } from './insights.js';
import { dailyUfSummary } from './uf-daily.js';
import { unitComparison } from './comparison.js';
import { plot, progress } from './charts.js';

const series=(name,values)=>({name,values});
export function weeklyDashboard(w,changes={},report,unit){
  const sum=projectionTotals(w,changes);
  const rows=w.forms.map(f=>({name:f.name,...projectionRow(f,w.catalog,changes[f.id]),...totalsForInterviews(f)}));
  const daily=dailyUfSummary(w,changes);
  const interviews=totals(approved(w));
  const details=rows.map(m=>`<tr><td>${esc(m.name)}</td><td>${fmt(m.p)}</td><td>${fmt(m.r)}</td><td>${fmt(m.ufPlan)}</td><td>${fmt(m.ufReal)}</td>
    <td>${progress(m.ufReal,m.ufPlan)}</td><td>${fmt(m.smad)}</td><td>${fmt(m.plan)} / ${fmt(m.real)}</td><td>${fmt(m.pending)}</td></tr>`).join('');
  const seriesBySource=['p','r'].map((key,i)=>series(i?'Realizado informado':'Proyección',GROUPS.map(g=>sum[g+':'+key])));
  const names=rows.map(m=>m.name.split(' ').slice(0,2).join(' '));
  return `<div class="sc-week">
    ${unitComparison(report,unit,w,changes)}
    <h2>Gestión informada por la unidad</h2>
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
