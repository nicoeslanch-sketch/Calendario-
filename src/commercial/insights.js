import { projectionRow, ratio, fmt, monday, offsetDay, today, totals } from './model.js';
import { dailyUfForForm, sumUf } from './uf-daily.js';

export const covers = (w, day) => w.start_date <= day && w.end_date >= day;
export const monthOf = (data,w) => w.month || data.periods?.find(p => p.start <= w.start_date && p.end >= w.end_date)?.month || w.start_date.slice(0,7);
export const currentMonth = (data, day=today()) => data.periods?.filter(p => p.start <= day && p.end >= day)
  .sort((a,b)=>b.start.localeCompare(a.start))[0]?.month || day.slice(0,7);
export function suggestedWeek(data, day=today()) {
  const period = data.periods?.find(p=>p.month===currentMonth(data,day) && p.start<=day && day<=p.end);
  if (!period || data.weeks.some(w=>covers(w,day)) || data.skipped?.some(w=>covers(w,day))) return;
  const start = [period.start,monday(day),...data.weeks.filter(w=>w.end_date<day).map(w=>offsetDay(w.end_date,1))].sort().at(-1);
  const end = [period.end,offsetDay(monday(day),6),...data.weeks.filter(w=>w.start_date>day).map(w=>offsetDay(w.start_date,-1))].sort()[0];
  return {month:period.month, start,end};
}
export function latestTasks(weeks) {
  const tasks = new Map();
  for(const w of [...weeks].sort((a,b)=>a.start_date.localeCompare(b.start_date))) {
    for (const task of w.tasks ?? []) tasks.set(task.origin || task.id, task);
  }
  return [...tasks.values()];
}
export const pendingTask = t => !['Completado','Cancelado'].includes(t.status);
export const pct = n => n == null ? '—' : fmt(n)+' %';
export function records(data, {month,week,day,coordinator,executive,confirmed=false}={}) {
  const weeks = data.weeks.filter(w=>(!month||monthOf(data,w)===month) && (!week||week===w.id) && (!day||covers(w,day)));
  const items = [];
  for(const w of weeks) for(const f of w.forms) {
    if (coordinator && f.coordinator!==coordinator) continue;
    if (executive && !f.roster.some(e=>e.id===executive)) continue;
    const preliminary = f.state==='Recibido';
    const approved = (preliminary ? confirmed ? [] : f.reported : f.approved) ?? [];
    const rows = approved.filter(r=>(!executive||r.executive===executive) && (!day||day===r.day));
    const summary = totals(rows);
    const form = {...f,approved};
    const projection = projectionRow(form,w.catalog);
    const uf = executive ? summary.ufReal : day ? dailyUfForForm(form).byDay.get(day) : projection.ufReal;
    const missingSales = rows.some(r=>Number(r.real)>0 && (r.sales==null || r.sales==='') && r.status!=='Sin ventas');
    items.push({w,f,rows,...summary,uf,projection,preliminary,missingSales,
      sales:sumUf(rows.map(r=>r.status==='Sin ventas'?0:r.sales))});
  }
  return items;
}
export function indicators(data, filter={}) {
  const items = records(data,filter);
  const sum = key=>sumUf(items.map(i=>i[key]));
  const weeks = [...new Set(items.map(i=>i.w))];
  const tasks = latestTasks(weeks).filter(t=>t.status!=='Cancelado' && (!filter.coordinator||filter.coordinator===t.coordinator));
  const people = (weeks.length ? weeks.flatMap(w=>w.forms.flatMap(f=>f.roster)) : data.roster)
    .filter(e=>e.parent && e.status==='Activo' && (!filter.coordinator||e.parent===filter.coordinator));
  const active = new Set(people.map(e=>e.id)).size;
  const uf=sum('uf'), real=sum('real'), sales=sum('sales');
  const targets=filter.month && !filter.day && !filter.week ? Object.entries(data.goals??{})
    .filter(([key])=>key.startsWith(filter.month+':') && (!filter.coordinator||key===filter.month+':'+filter.coordinator))
    .map(([,goal])=>goal.target) : weeks.map(w=>w.target);
  const missingTarget=filter.month && !filter.coordinator && items.some(i=>data.goals?.[filter.month+':'+i.f.coordinator]?.target==null);
  const target=missingTarget || filter.executive || filter.day || (filter.coordinator && !filter.month) ? null : sumUf(targets);
  return {items,active,uf,real,sales,plan:sum('plan'),target,attainment:ratio(uf,target),
    closing:items.some(i=>i.missingSales) ? null : ratio(sales,real),
    productivity:active && uf!=null ? uf/active : null,
    done:tasks.filter(t=>t.status==='Completado').length,tasks:tasks.length,
    pending:items.filter(i=>!['Recibido','Aprobado'].includes(i.f.state)),
    received:items.filter(i=>i.preliminary), manual:items.some(i=>Object.keys(i.f.projection??{}).length)};
}
export function meetingBrief(week) {
  const m = indicators({weeks:[week],roster:[]});
  return `Entrevistas realizadas: ${fmt(m.real)} de ${fmt(m.plan)} proyectadas. UF: ${fmt(m.uf)} de ${fmt(m.target)}. Cierre: ${pct(m.closing)}. Formularios pendientes: ${m.pending.length}. Por revisar: ${m.received.length}.`;
}
