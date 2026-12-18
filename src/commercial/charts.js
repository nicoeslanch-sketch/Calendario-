import { esc, fmt, ratio } from './model.js';
import { pct } from './insights.js';
import './charts.css';

export function charts(rows,metrics){
  return `<div class="sc-charts">${metrics.map(([label,key,unit='',target])=>{
    const scale=Math.max(unit==='%'?100:1,...rows.flatMap(m=>[m[key]||0,m[target]||0]));
    const pos=n=>Math.min(100,Math.max(0,n/scale*100));
    return `<figure><figcaption>${esc(label)}${target?'<small>│ '+(target==='target'?'Meta':'Plan')+'</small>':''}</figcaption>
      ${rows.map(m=>{
        const value=m[key],goal=m[target];
        const caption=target?`${fmt(value)} / ${fmt(goal)} · ${pct(ratio(value,goal))}`:unit==='%'?pct(value):fmt(value);
        return `<div class="sc-bar"><b>${esc(m.name)}</b><span>${caption}</span>
          <div aria-hidden="true"><i style="width:${pos(value)}%"></i>${goal>0?`<em style="left:${pos(goal)}%"></em>`:''}</div></div>`;
      }).join('')}</figure>`;
  }).join('')}</div>`;
}

export function managerCharts(teams,all){
  const rows=teams.map(({unit},i)=>{
    const m=all[i];
    return {name:unit,...m,completed:ratio(m.done,m.tasks)};
  });
  return charts(rows,[['UF acumuladas','uf','','target'],['Entrevistas realizadas','real','','plan'],
    ['Tasa de cierre','closing','%'],['UF por ejecutivo activo','productivity'],
    ['Ventas','sales'],['Compromisos cumplidos','completed','%']]);
}
