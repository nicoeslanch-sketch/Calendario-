import { esc, fmt, projectionRow, showDay, table } from './model.js';
import { monthOf } from './insights.js';
import { monthName, rankedUf } from './ranking.js';
import { actuals } from './actuals.js';
import { sumUf } from './uf-daily.js';
import { words } from './chat-names.js';

// Match short names in the workspace only when they identify one ranking team.
export function rankingGroup(groups,name){
  const tokens=s=>words(s).filter(w=>!/^\d+$/.test(w));
  const a=tokens(name);
  const matches=groups.filter(g=>{
    const b=tokens(g.name);
    const [short,long]=a.length<=b.length?[a,b]:[b,a];
    return short.length>=2&&short.every(w=>long.includes(w));
  });
  return matches.length===1?matches[0]:null;
}

function result(net,pending,later,target){
  const close=net==null||pending==null&&later==null?null:sumUf([net,pending,later]);
  const gap=target==null||close==null?null:sumUf([close,-target]);
  return {net,pending,later,target,close,gap};
}
const amount=x=>x==null||x===''?null:Number(x);
export function committeeData(s){
  const {official,unit,week:w,projectionChanges:changes={},monthlyGoals=[]}=s;
  const groups=official?.units?.[unit]||[];
  const month=w?monthOf(s.team||s.data,w):s.period||s.goalMonth;
  const period=official?.ranking?.find(p=>p.month===month);
  const cut=official?.rankCut||official?.cut;
  const comparable=period&&(!w||period.start<=w.start_date&&period.end>=w.end_date);
  const forms=w?.forms||monthlyGoals.map(g=>({name:g.name,coordinator:g.id}));
  const linked=forms.map(f=>rankingGroup(groups,f.name));
  const rows=forms.map((f,i)=>{
    const group=linked[i]&&linked.indexOf(linked[i])===linked.lastIndexOf(linked[i])?linked[i]:null;
    const goal=monthlyGoals.find(g=>g.id===f.coordinator);
    const target=s.goalMonth===month?goal?.target:s.team?.goals?.[month+':'+f.coordinator]?.target;
    const net=group?.rank?.[month]?.uf??null;
    const weekReal=w&&group&&comparable?actuals(official,unit,w.start_date,w.end_date,group.name)?.uf:null;
    const edits=changes[f.id]||{};
    const plan=w?projectionRow(f,w.catalog,edits).ufPlan:null;
    const later=w&&w.end_date<period?.end?amount(edits.ufLater??f.projection?.ufLater):null;
    // A weekly plan includes sales already present in the monthly ranking.
    const base=!w||!comparable?null:cut<w.start_date?0:weekReal;
    const pending=plan==null||base==null?null:cut>=w.end_date?0:Math.max(0,sumUf([plan,-base]));
    const values=result(net,pending,later,target);
    if(!comparable||plan!=null&&pending==null||w&&cut>=w.end_date&&later!=null){
      values.close=values.gap=null;
    }
    return {...values,group,name:f.name,id:f.id,weekReal,plan,raw:edits.ufPlan??f.projection?.ufPlan};
  });
  const sum=key=>sumUf(rows.map(r=>r[key]));
  const net=period?rankedUf(groups,month):null;
  const target=rows.length&&rows.every(r=>r.target!=null)?sum('target'):null;
  const weekReal=w&&comparable?actuals(official,unit,w.start_date,w.end_date)?.uf:null;
  const plan=sum('plan'),later=sum('later');
  // Unit totals are authoritative even when a coordinator has no individual ranking.
  const combined=rows.some(r=>r.plan!=null&&r.pending==null);
  const pending=!combined?sum('pending'):weekReal==null?null:
    cut>=w.end_date?0:Math.max(0,sumUf([plan,-weekReal]));
  const total={...result(net,pending,later,target),name:'Total '+unit,plan,weekReal,combined};
  if(!comparable||combined&&pending==null||w&&cut>=w.end_date&&later!=null)total.close=total.gap=null;
  return {month,period,cut,rows,total,comparable};
}

const gapText=n=>n==null?'—':n===0?'En meta':(n<0?'Faltan ':'Sobre meta +')+fmt(Math.abs(n));
const value=(r,key)=>key==='gap'?gapText(r.gap):fmt(r[key]);
export function committeeView(s){
  if(!s.publicAccess)return '';
  const {rows,total,cut,month,period,comparable}=committeeData(s);
  const w=s.week;
  if(!period)return '<p class="sc-foot">Sin ranking oficial para este mes. La proyección del equipo se guarda por separado.</p>';
  const editable=w&&!w.closed&&comparable;
  const row=(r,i)=>{
    const cell=key=>`<td data-forecast="${key}">${value(r,key)}</td>`;
    const input=(key,v,label)=>`<td><input aria-label="${esc(label+' · '+r.name)}" type="number" inputmode="decimal" min="0" max="999999999.99" step="0.01" placeholder="${key==='ufPlan'?r.plan??'—':'—'}" value="${esc(v)}" data-form-id="${esc(r.id)}" data-projection-cell="${key}"></td>`;
    const canEdit=editable&&r!==total;
    return `<tr data-committee-row="${i}"><th scope="row">${esc(r.name)}</th>${cell('net')}${w?cell('weekReal')+(canEdit?input('ufPlan',r.raw,'Plan semanal UF'):cell('plan'))+cell('pending')+
      (canEdit&&cut<w.end_date&&w.end_date<period.end?input('ufLater',r.later,'UF después de la semana'):cell('later'))+cell('close'):''}${cell('target')}${w?cell('gap'):''}</tr>`;
  };
  const head=['Coordinador','Real mes',...(w?['Real semana','Plan semana','Pendiente semana','Resto del mes','Cierre estimado']:[]),'Meta mes',...(w?['Cierre vs. meta']:[])];
  return `<section class="committee" aria-label="Comparativo mensual en UF">
    <div class="sectionhead"><h2>${monthName(month)} · Real vs. proyección en UF</h2><span>Ranking al ${showDay(cut<period.end?cut:period.end)}</span></div>
    ${w?'<p>Ingresa el plan de la semana completa y las UF que esperas vender después de esta semana. Al real del mes solo se suma lo pendiente, sin repetir las ventas ya registradas.</p>':''}
    ${table(head,rows.map(row).join('')+row(total,rows.length))}
    <p>El real proviene del ranking. El total de la unidad puede diferir del detalle por coordinador. El guion indica que falta un dato. ${w?'El cierre incluye solo las proyecciones ingresadas. Usa «Guardar proyección» al final de la tabla.':''}</p>
    ${total.combined?'<p>Como falta el desglose semanal de alguna coordinación, el pendiente total se calcula con el plan y las ventas de toda la unidad.</p>':''}
    ${!comparable?'<p>La semana excede las fechas del ranking. Revisa el período antes de comparar.</p>':w&&cut>=w.end_date?'<p>El ranking ya cubre esta semana. Ajusta el resto del mes en una semana posterior al corte.</p>':''}
  </section>`;
}
export function updateCommittee(root,s){
  if(!root.querySelector('.committee'))return;
  const {rows,total}=committeeData(s);
  rows.push(total);
  for(const tr of root.querySelectorAll('[data-committee-row]')){
    const r=rows[Number(tr.dataset.committeeRow)];
    for(const cell of tr.querySelectorAll('[data-forecast]'))cell.textContent=value(r,cell.dataset.forecast);
    const input=tr.querySelector('input[data-projection-cell="ufPlan"]');
    if(input&&input!==document.activeElement){input.value=r.raw??'';input.placeholder=r.plan??'—';}
  }
}
