import { GROUPS, esc, fmt, projectionRow, projectionTotals, ratio, action, cards } from './model.js';

 const groupColumns = GROUPS.flatMap((group) => [['p','Proyección'],['r','Real']].map(([kind,label]) => ({
   key: `${group}:${kind}`, label: `${group} ${label}`, short: kind.toUpperCase(),
 })));
 const endColumns = [
   {key:'p',label:'P'},
   {key:'r',label:'R'},
   {key:'ufPlan',label:'UF proy.'},
   {key:'ufReal',label:'UF inform.'},
   {key:'smad',label:'SMAD'},
 ];
 export function dailyMetricKey(day, metric) {
   return metric === 'ufReal' ? 'ufDay:' + day : 'day:' + day + ':' + metric;
 }
 function dayView(week, changes, day) {
   const keys = [...groupColumns.map(c => c.key),'ufPlan','ufReal'];
   return { ...week, forms:week.forms.map(f => {
     const values = { ...f.projection, ...changes[f.id] };
     return { ...f, approved:(f.approved ?? []).filter(row => row.day === day),
       projection:Object.fromEntries(keys.map(key => [key, values[dailyMetricKey(day,key)]])) };
   }) };
 }
 function updateProjection(form,week,changes) {
   const day = form.dataset.planDay;
   if (day) { week = dayView(week,changes,day); changes = {}; }
   for (const row of form.querySelectorAll('[data-projection-row]')) {
     const id = row.dataset.projectionRow;
     const values = id ? projectionRow(week.forms.find(f => f.id === id),week.catalog,changes[id]) : projectionTotals(week,changes);
     for (const cell of row.querySelectorAll('[data-projection-total]')) cell.textContent=fmt(values[cell.dataset.projectionTotal]);
     for (const input of row.querySelectorAll('[data-metric]')) {
       const key = input.dataset.metric;
       const f = week.forms.find(f => f.id === id);
       const value = changes[id]?.[key] ?? f.projection?.[key] ?? '';
       if (input !== document.activeElement) input.value = value;
       input.placeholder = values[key] ?? '—';
     }
   }
 }
 function projectionMatrix(week, changes, day = '', committee='') {
   const dirty = Object.keys(changes).length > 0;
   if (day) { week = dayView(week,changes,day); changes = {}; }
   const columns=[...groupColumns,...endColumns];
   function row(f) {
     const values=f?projectionRow(f,week.catalog,changes[f.id]):projectionTotals(week,changes);
     const cells=columns.map(({key,label})=>{
       const rollup=key==='p'||key==='r';
       if(!f||rollup||week.closed||(day && key === 'smad')) return `<td class="${rollup?'rollup':''}" data-projection-total="${esc(key)}">${fmt(values[key])}</td>`;
       const manual=changes[f.id]?.[key]??f.projection?.[key];
       const placeholder=values[key]==null||(manual!=null && manual!=='')?'—':String(values[key]);
       return `<td class="numeric"><input aria-label="${esc(f.name+' · '+label)}" type="number" min="0" max="999999999.99" step="0.01" value="${esc(manual)}" placeholder="${esc(placeholder)}" data-metric="${esc(key)}" data-projection-cell="${esc(day ? dailyMetricKey(day,key) : key)}"></td>`;
     }).join('');
     return `<tr data-projection-row="${esc(f?.id??'')}"><th scope="row">${esc(f?.name??('TOTAL '+week.unit))}</th>${cells}</tr>`;
   }
   const values=projectionTotals(week,changes);
   const completion=ratio(values.ufReal,week.target);
   const head=`<thead><tr><th rowspan="2" scope="col">Coordinador</th>${GROUPS.map(g=>`<th scope="colgroup" colspan="2">${esc(g)}</th>`).join('')}<th class="rollup" scope="colgroup" colspan="2">TOTAL</th>${endColumns.slice(2).map(c=>`<th rowspan="2" scope="col">${esc(c.label)}</th>`).join('')}</tr><tr>${groupColumns.map(c=>`<th scope="col" title="${esc(c.label)}">${c.short}</th>`).join('')}<th class="rollup">P</th><th class="rollup">R</th></tr></thead>`;
   return `<section class="screen-panel worksheet-panel" aria-label="Proyección por coordinador">
     <form data-form="projection" data-plan-day="${esc(day)}">
       ${committee}
       <div class="scroll worksheet-scroll" tabindex="0" aria-label="Desplazar tabla de proyección"><table class="worksheet"><colgroup><col class="worksheet-person"><col span="14"><col class="worksheet-total" span="2"><col class="worksheet-measure" span="3"></colgroup>${head}<tbody>${week.forms.map(row).join('')}</tbody><tfoot>${row()}</tfoot></table></div>
       <div class="worksheet-meta"><span>Dotación <b>${week.forms.length}</b></span><span>Ejecutivos <b>${week.forms.reduce((sum,f)=>sum+f.roster.length,0)}</b></span><span>Meta UF <b>${fmt(week.target)}</b></span></div>
       ${week.closed?'':`<div class="panel-actions"><span class="draft-state" role="status">${dirty?'Cambios por guardar':''}</span><button class="button" type="submit" ${dirty?'':'disabled'}>${day ? 'Guardar proyección diaria' : 'Guardar proyección'}</button>${day ? '' : action('close','Revisar y cerrar','',true)}</div>`}
     </form></section>`+(day ? '' : cards([['UF informadas',fmt(values.ufReal)],['Avance informado',completion==null?'—':fmt(completion)+' %'],['Respuestas aprobadas',week.forms.filter(f=>f.approved!=null).length+' / '+week.forms.length]]));
 }

export { projectionMatrix, updateProjection };
