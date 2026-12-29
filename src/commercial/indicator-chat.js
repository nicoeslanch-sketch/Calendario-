import { offsetDay, showDay, UNITS } from './model.js';
import { fold, words, normalizeQuery } from './chat-names.js';
import { monthName } from './ranking.js';
import { summarize } from './productivity-model.js';

const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const descriptions={
  activation:['Activación','Ejecutivos distintos con venta válida divididos por la dotación promedio del mes.'],
  teamSales:['Productividad por ventas del equipo','Todas las ventas válidas del equipo divididas por la dotación promedio del mes.'],
  average:['Productividad promedio','Promedio de la productividad individual de la dotación vigente. Incluye valores cero.'],
};
const format=new Intl.NumberFormat('es-CL',{maximumFractionDigits:0});
const monthLabel=month=>monthName(month)+' '+month.slice(0,4);
const priorMonth=month=>offsetDay(month+'-01',-1).slice(0,7);

export function indicatorTopic(input){
  const q=normalizeQuery(input);
  const activation=/\bactivacion\b|(?:porcentaje|proporcion) (?:de |del )?(?:equipo |dotacion |ejecutivos? )?(?:que )?(?:vendio|vendieron|con venta)/.test(q);
  const productivity=/\bproductiv(?:idad(?:es)?|[oa]s?)\b|\brendimiento (?:promedio|por ventas)\b/.test(q);
  const teamSales=/\bventas validas por (?:ejecutivo|persona)|ventas por (?:ejecutivo|persona) en promedio|promedio de ventas|ventas (?:validas )?por dotacion\b/.test(q)||
    productivity&&/\bpor (?:las )?ventas\b|ventas (?:del|de mi|de su) equipo/.test(q);
  if(/\b(?:los tres indicadores|indicadores de productividad|tipos de productividad)\b/.test(q)||
    activation&&(productivity||teamSales)||teamSales&&/productividad promedio/.test(q))return 'indicators';
  if(activation)return 'activation';
  if(teamSales)return 'teamSales';
  if(productivity)return 'average';
  return null;
}

export function indicatorExplanation(input,metric=indicatorTopic(input)){
  const q=normalizeQuery(input);
  if(!metric)return null;
  if(/\b(?:donde|como) (?:puedo )?(?:ver|veo|encuentro|consulto)\b/.test(q))
    return 'Abre Productividad y elige Equipos. Las tres series están agrupadas por indicador y mes. En Ejecutivos puedes ver la productividad individual.';
  if(!/\bque (?:es|significa|mide)|como (?:se )?(?:calcula|mide)|diferencia (?:hay )?entre\b/.test(q))return null;
  const keys=metric==='indicators'||/diferencia (?:hay )?entre/.test(q)?Object.keys(descriptions):[metric];
  return keys.map(k=>descriptions[k].join(' · ')).join('\n');
}

export function indicatorFollow(input){
  const q=fold(input);
  return /^(?:y|ahora|solo|por|de|en|compara\w*|versus)\b/.test(q)||
    /^(?:este mes|mes anterior|mes pasado|mes vigente)$/.test(q)||months.includes(q);
}

function requestedMonths(q,available,latest,last,commercial){
  const tokens=words(q);
  const named=months.filter(m=>tokens.includes(m));
  const year=tokens.find(t=>/^20\d\d$/.test(t));
  const known=[...new Set([...available,...(last??[])])];
  const dates=named.map(m=>{
    const suffix=String(months.indexOf(m)+1).padStart(2,'0');
    const exact=known.filter(p=>p.endsWith('-'+suffix)).sort().at(-1);
    return year?year+'-'+suffix:exact??latest.slice(0,4)+'-'+suffix;
  });
  const previous=/\b(?:mes|periodo) (?:pasado|anterior)\b/.test(q);
  const current=/\b(?:este mes|mes (?:vigente|actual))\b/.test(q);
  const compare=/compar|diferencia|versus|\bvs\b/.test(q);
  if(/todos los meses|histori[ac]|evoluc/.test(q)&&!dates.length)return [...available].sort();
  if(dates.length>=2)return dates.sort();
  const focus=dates[0]??(current?commercial:last?.at(-1)??(previous?commercial:latest));
  if(compare)return [priorMonth(focus),focus];
  if(previous)return [priorMonth(focus)];
  return [focus];
}

function average(values){
  const known=values.filter(v=>v!=null);
  return known.length?known.reduce((a,b)=>a+b,0)/known.length:null;
}

function valueFor(metric,month,report,groups,person){
  if(metric==='average'&&person?.group){
    return person.series?.[(report.prodMonths??[report.prodMonth]).indexOf(month)]??(month===report.prodMonth?person.productivity:null);
  }
  if(groups.length===1){
    const i=report.indicatorMonths?.[metric]?.indexOf(month)??-1;
    if(i>=0&&groups[0].indicators)return groups[0].indicators[metric]?.[i]??null;
  }
  if(metric==='activation'&&month===report.month){
    const v=summarize(groups).activation;
    return v==null?null:v/100;
  }
  if(metric==='average'){
    const index=(report.prodMonths??[report.prodMonth]).indexOf(month);
    if(index<0)return null;
    return average(groups.flatMap(g=>g.people.map(p=>p.series?.[index]??(month===report.prodMonth?p.productivity:null))));
  }
  return null;
}

export function indicatorReply(report,groups,person,mode,q,{byGroup,byUnit,byPerson,ranked,previous}){
  const metrics=mode==='indicators'?Object.keys(descriptions):[mode];
  const sections=[],cards=[];
  const periods={};
  for(const metric of metrics){
    const available=report.indicatorMonths?.[metric]??(metric==='activation'?[report.month]:report.prodMonths??[report.prodMonth]);
    const latest=metric==='activation'?report.month:available.at(-1)??report.prodMonth;
    const selected=requestedMonths(q,available,latest,previous?.[metric],report.month);
    periods[metric]=selected;
    const units=[...new Set(groups.map(g=>g.unit))];
    const individual=metric==='average'&&(byPerson||person?.group);
    const single=person?.group?groups.find(g=>g.name===person.group&&g.unit===person.unit):person;
    const list=single?[single]:groups;
    const detail=byGroup||metric==='teamSales'||metric==='activation'&&selected.some(m=>m!==report.month);
    const entries=individual?(person?.group?[person]:list.flatMap(g=>g.people.map(p=>({...p,group:g.name,unit:g.unit}))))
      .map(p=>({label:p.name,groups:list,person:p})):
      detail||single||ranked&&units.length===1&&!byUnit?list.map(g=>({label:g.name,groups:[g]})):
        units.map(unit=>({label:UNITS[unit]+' · '+unit,groups:list.filter(g=>g.unit===unit)}));
    const rows=entries.map(e=>({...e,values:selected.map(m=>valueFor(metric,m,report,e.groups,e.person))}));
    const asc=/\b(menor|menos|peor|baja)\b/.test(q)?1:-1;
    if(ranked)rows.sort((a,b)=>a.values.at(-1)==null?1:b.values.at(-1)==null?-1:asc*(a.values.at(-1)-b.values.at(-1)));
    const per=metric==='activation';
    const number=v=>v==null?'Sin dato':format.format(per?v*100:v)+(per?' %':'');
    const title=(individual?'Productividad individual':descriptions[metric][0])+' · '+selected.map(monthLabel).join(' / ');
    const notes=[];
    if((byUnit||ranked&&units.length>1)&&detail)notes.push('Detalle por coordinación para los meses solicitados.');
    if(ranked&&rows.length&&rows.every(e=>e.values.at(-1)==null))notes.push('No hay cifras para ordenar en '+monthLabel(selected.at(-1))+'.');
    let shown=rows;
    if(ranked&&individual){
      const scored=rows.filter(row=>row.values.at(-1)!=null);
      const top=Number(/\btop (\d{1,2})\b/.exec(q)?.[1]);
      const extreme=/\b(?:que|cual) ejecutiv[oa]\b|\bquien es\b|\b(peor|mejor)\b/.test(q);
      const eligible=extreme&&!top?scored.filter(row=>row.values.at(-1)===scored[0]?.values.at(-1)):scored;
      shown=eligible.slice(0,top||10);
      if(eligible.length>shown.length)notes.push('Se muestran '+shown.length+' de '+eligible.length+(extreme?' con la misma cifra.':' personas con datos.'));
      if(extreme&&eligible.length>1&&eligible.length===shown.length)notes.push('Hay '+eligible.length+' personas con la misma cifra.');
    }
    const lines=shown.map(({label,values})=>{
      const [a,b]=values;
      const variation=values.length===2&&a!=null&&b!=null?b-a:null;
      return label+' · '+values.map(number).join(' → ')+(variation!=null&&per?' · '+(variation>0?'+':'')+format.format(variation*100)+' pp':'');
    });
    cards.push({
      title:individual?'Productividad individual':descriptions[metric][0],
      caption:selected.map(monthLabel).join(' → ')+' · Corte '+showDay(report.cut),
      rows:shown.length?shown.map(({label,values})=>({label,value:values.map(number).join(' → '),
        detail:per&&values.length===2&&values.every(v=>v!=null)?format.format((values[1]-values[0])*100)+' pp de variación':null,
      })):[{detail:'Sin equipos para esta selección.'}],
      notes,
    });
    sections.push([title,...notes,...(lines.length?lines:['Sin equipos para esta selección.'])].join('\n'));
  }
  return {periods,cards,text:'Productividad · corte '+showDay(report.cut)+'\n'+sections.join('\n\n')};
}
