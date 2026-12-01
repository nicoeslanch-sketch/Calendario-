import { GROUPS, esc, fmt, projectionRow, projectionTotals, ratio, action, cards } from './model.js';

 const groupColumns = GROUPS.flatMap((group) => [['p','Proyección'],['r','Real']].map(([kind,label]) => ({
   key: `${group}:${kind}`, label: `${group} ${label}`, short: kind.toUpperCase(),
 })));
 const endColumns = [
   {key:'p',label:'P'},
   {key:'r',label:'R'},
   {key:'ufPlan',label:'UF proy.'},
   {key:'ufReal',label:'UF real'},
   {key:'smad',label:'SMAD'},
 ];
 function updateProjection(form,week,changes) {
   for (const row of form.querySelectorAll('[data-projection-row]')) {
     const id = row.dataset.projectionRow;
     const values = id ? projectionRow(week.forms.find(f => f.id === id),week.catalog,changes[id]) : projectionTotals(week,changes);
     for (const cell of row.querySelectorAll('[data-projection-total]')) cell.textContent=fmt(values[cell.dataset.projectionTotal]);
     const uf = row.querySelector('[data-projection-cell=ufReal]');
     if (uf && !uf.value) uf.placeholder = values.ufReal ?? '—';
   }
 }
 function projectionMatrix(week, changes) {
   const columns=[...groupColumns,...endColumns];
   function row(f) {
     const values=f?projectionRow(f,week.catalog,changes[f.id]):projectionTotals(week,changes);
     const cells=columns.map(({key,label})=>{
       const rollup=key==='p'||key==='r';
       if(!f||rollup||week.closed) return `<td class="${rollup?'rollup':''}" data-projection-total="${esc(key)}">${fmt(values[key])}</td>`;
       const manual=changes[f.id]?.[key]??f.projection?.[key];
       const placeholder=values[key]==null||manual!=null?'—':String(values[key]);
       return `<td class="numeric"><input aria-label="${esc(f.name+' · '+label)}" type="number" min="0" max="999999999.99" step="0.01" value="${esc(manual)}" placeholder="${esc(placeholder)}" data-projection-cell="${esc(key)}"></td>`;
     }).join('');
     return `<tr data-projection-row="${esc(f?.id??'')}"><th scope="row">${esc(f?.name??('TOTAL '+week.unit))}</th>${cells}</tr>`;
   }
   const values=projectionTotals(week);
   const completion=ratio(values.ufReal,week.target);
   const head=`<thead><tr><th rowspan="2" scope="col">Coordinador</th>${GROUPS.map(g=>`<th scope="colgroup" colspan="2">${esc(g)}</th>`).join('')}<th class="rollup" scope="colgroup" colspan="2">TOTAL</th>${endColumns.slice(2).map(c=>`<th rowspan="2" scope="col">${esc(c.label)}</th>`).join('')}</tr><tr>${groupColumns.map(c=>`<th scope="col" title="${esc(c.label)}">${c.short}</th>`).join('')}<th class="rollup">P</th><th class="rollup">R</th></tr></thead>`;
   return `<section class="screen-panel worksheet-panel" aria-label="Proyección por coordinador">
     <form data-form="projection">
       <div class="scroll worksheet-scroll" tabindex="0" aria-label="Desplazar tabla de proyección"><table class="worksheet"><colgroup><col class="worksheet-person"><col span="14"><col class="worksheet-total" span="2"><col class="worksheet-measure" span="3"></colgroup>${head}<tbody>${week.forms.map(row).join('')}</tbody><tfoot>${row()}</tfoot></table></div>
       <div class="worksheet-meta"><span>Dotación <b>${week.forms.length}</b></span><span>Ejecutivos <b>${week.forms.reduce((sum,f)=>sum+f.roster.length,0)}</b></span><span>Meta UF <b>${fmt(week.target)}</b></span></div>
       ${week.closed?'':`<div class="panel-actions"><span class="draft-state" role="status">${Object.keys(changes).length?'Cambios por guardar':''}</span><button class="button" type="submit" ${Object.keys(changes).length?'':'disabled'}>Guardar proyección</button>${action('close','Revisar y cerrar','',true)}</div>`}
     </form></section>`+cards([['UF vendidas',fmt(values.ufReal)],['Cumplimiento UF',completion==null?'—':fmt(completion)+' %'],['Respuestas aprobadas',week.forms.filter(f=>f.approved!=null).length+' / '+week.forms.length]]);
 }

export { projectionMatrix, updateProjection };
