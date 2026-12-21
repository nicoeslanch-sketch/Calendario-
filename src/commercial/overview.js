import { action, cards, GROUPS, esc, empty, fmt, labelWeek, table, today } from './model.js';
import { indicators, monthOf, records, covers } from './insights.js';
import { sumUf } from './uf-daily.js';

export function morning(s) {
  if(!s.team) return '';
  const w=s.team.weeks.find(w=>covers(w,today()));
  if(!w) return '<div class="notice">Sin semana para hoy. <button data-tab="2">Ir a planificación</button></div>';
  const m=indicators(s.team,{week:w.id});
  const names=list=>list.map(i=>i.f.name).join(', ');
  return `<section class="morning"><div class="sectionhead"><strong>${labelWeek(w)} · ${w.closed?'Cerrada':m.received.length?'Preliminar':'En curso'}</strong>${action('open-week','Ver semana',w.id)}</div>
    ${cards([['UF informadas / meta semanal',fmt(m.uf)+' / '+fmt(m.target)],['Entrevistas / plan',fmt(m.real)+' / '+fmt(m.plan)],['Por revisar',m.received.length],['Sin respuesta',m.pending.length],['Compromisos abiertos',m.tasks-m.done]])}
    ${w.closed?'':[[m.pending,'Falta respuesta'],[m.received,'Revisar']].filter(([list])=>list.length).map(([list,label])=>`<p>${label} · ${esc(names(list))}</p>`).join('')+(m.pending.length+m.received.length?action('inbox','Ir a formularios',w.id):'')}
    ${m.tasks>m.done?action('follow','Ver compromisos',w.id):''}</section>`;
}
export function monthMatrix(s,w) {
  const month=monthOf(s.team,w);
  const rows=new Map();
  for(const i of records(s.team,{month})) {
    if(!rows.has(i.f.coordinator)) rows.set(i.f.coordinator,{name:i.f.name,values:[]});
    rows.get(i.f.coordinator).values.push(i.projection);
  }
  const keys=[...GROUPS.flatMap(g=>[g+':p',g+':r']),'p','r','ufPlan','ufReal'];
  const row=(name,values)=>'<tr><td>'+esc(name)+'</td>'+keys.map(k=>'<td>'+fmt(sumUf(values.map(v=>v[k])))+'</td>').join('')+'</tr>';
  const list=[...rows.values()];
  return `<p class="hint">Mes ${esc(month)} · Datos guardados, con ajustes manuales y respuestas por revisar. Edita en la vista semanal o diaria.</p>`+
    table(['Coordinador',...GROUPS.flatMap(g=>[g+' P',g+' R']),'Total P','Total R','UF proy.','UF informadas'],
    list.map(r=>row(r.name,r.values)).join('')+row('Total',list.flatMap(r=>r.values)));
}
export function groupedHistory(s,display) {
  const groups=new Map();
  for(const w of s.data.weeks.filter(w=>(!s.from||w.end_date>=s.from)&&(!s.to||w.start_date<=s.to))) {
    const key=monthOf(s.data,w);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(w);
  }
  return [...groups].map(([key,weeks],n)=>{
    const sum=field=>fmt(sumUf(weeks.map(w=>s.reports.get(w.id)?.[field])));
    return `<details class="group" ${n===0||weeks.some(w=>s.selected.has(w.id))?'open':''}><summary>${esc(key)} · ${weeks.length} sem. · ${sum('ufReal')} UF · ${sum('interviews')} entrevistas${weeks.some(w=>!w.closed)?' · Incluye semanas abiertas':''}</summary>${display(weeks)}</details>`;
  }).join('')||empty('Sin semanas para estas fechas.');
}
