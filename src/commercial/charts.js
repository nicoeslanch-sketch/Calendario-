import { Chart, BarController, BarElement, CategoryScale, LinearScale, LineController, LineElement, PointElement, Filler, Tooltip, Legend } from 'chart.js';
import { esc, fmt, ratio } from './model.js';
import { pct } from './insights.js';
import './charts.css';

Chart.register(BarController,BarElement,CategoryScale,LinearScale,LineController,LineElement,PointElement,Filler,Tooltip,Legend);
const colors=['#08765d','#25679d','#b05a16'];
const palette=['#97bad4','#08765d'];
const current=new Map();
const wholeFormat=new Intl.NumberFormat('es-CL',{maximumFractionDigits:0});
const numberFormat=wholeNumbers=>wholeNumbers?(n=>n==null?'—':wholeFormat.format(n)):fmt;
export function drawCharts(root){
  for(const [node,chart] of current)if(!node.isConnected){chart.destroy();current.delete(node);}
  for(const canvas of root.querySelectorAll('canvas[data-chart]')){
    if(current.has(canvas))continue;
    const {labels,series,line,percent,horizontal,wholeNumbers}=JSON.parse(canvas.dataset.chart);
    const format=numberFormat(wholeNumbers);
    const datasets=series.map(({name,values},i)=>({
      label:name,data:values,backgroundColor:line?colors[i%colors.length]+'24':series.length===1?colors:palette[i],
      borderColor:colors[i%colors.length],borderWidth:line?3:0,pointBackgroundColor:colors[i%colors.length],pointRadius:3,
      fill:!!line&&series.length===1,tension:0.2,borderRadius:5,maxBarThickness:42,
    }));
    const numbers={beginAtZero:true,suggestedMax:percent?100:undefined,grace:'12%',grid:{color:'#e2eae9'},border:{display:false},
      ticks:{maxTicksLimit:5,precision:wholeNumbers?0:undefined,callback:n=>format(n)+(percent?'%':'')}};
    const category={grid:{display:false},border:{display:false},ticks:{autoSkip:!!line,maxRotation:0,color:'#253e51',font:{weight:600,size:11}}};
    const chart=new Chart(canvas,{type:line?'line':'bar',data:{labels,datasets},options:{
      animation:false,locale:'es-CL',maintainAspectRatio:false,responsive:true,indexAxis:horizontal?'y':'x',
      interaction:{mode:'index',intersect:false},
      scales:horizontal?{x:numbers,y:category}:{y:numbers,x:category},
      plugins:{legend:{display:series.length>1,position:'bottom',labels:{usePointStyle:true,pointStyle:'circle',boxHeight:8,padding:16}},
        tooltip:{callbacks:{label:c=>c.dataset.label+' · '+format(c.raw)+(percent?' %':'')}}}
    }});
    current.set(canvas,chart);
  }
}
export function plot(title,labels,series,extra={}){
  const {percent=false,horizontal=false}=extra;
  const format=numberFormat(extra.wholeNumbers);
  const values=labels.map((l,i)=>[l,...series.map(s=>format(s.values[i])+(percent&&s.values[i]!=null?' %':''))]);
  const present=series.some(s=>s.values.some(v=>v!=null));
  const data=esc(JSON.stringify({labels,series,...extra}));
  const height=horizontal?Math.max(215,labels.length*44+68):235;
  return `<figure><figcaption>${esc(title)}</figcaption>
    ${present?`<div class="sc-plot" style="height:${height}px"><canvas data-chart="${data}" role="img" aria-label="${esc(title+' · '+series.map(s=>s.name).join(' / ')+' · '+values.map(row=>row.join(' / ')).join(' · '))}"></canvas></div>`:
      '<p class="sc-empty">Sin registros para este período</p>'}
    ${present&&!extra.line?`<div class="sc-legend">${values.map(row=>`<div><span>${esc(row[0])}</span><b>${esc(row.slice(1).join(' / '))}</b></div>`).join('')}</div>`:''}</figure>`;
}

export function charts(rows,metrics,extra={}){
  return `<div class="sc-charts">${metrics.map(([label,key,unit='',target])=>{
    const series=[{name:label,values:rows.map(r=>r[key]??null)}];
    if(target)series.unshift({name:target==='target'?'Meta':'Plan',values:rows.map(r=>r[target]??null)});
    return plot(label,rows.map(m=>m.name),series,{...extra,percent:unit==='%'});
  }).join('')}</div>`;
}
export function managerCharts(teams,all,hideEmpty=false){
  const rows=teams.map(({unit},i)=>{
    const m=all[i];
    return {name:unit,...m,completed:ratio(m.done,m.tasks)};
  });
  const metrics=[['UF informadas','uf','','target'],['Entrevistas realizadas','real','','plan'],
    ['Tasa de cierre','closing','%'],['UF por ejecutivo activo','productivity'],
    ['Ventas informadas','sales'],['Compromisos cumplidos','completed','%']];
  const shown=hideEmpty?metrics.filter(([,k,,target])=>rows.some(r=>r[k]!=null||r[target]!=null)):metrics;
  return shown.length?charts(rows,shown):'<p>Sin registros de los equipos para estas fechas.</p>';
}
export function progress(value,goal){
  const rate=ratio(value,goal);
  return `<span class="sc-progress"><span>${pct(rate)}</span><progress max="100" value="${Math.max(0,Math.min(rate||0,100))}" aria-label="Avance"></progress></span>`;
}
