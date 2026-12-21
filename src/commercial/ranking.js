import { addActuals } from './actuals.js';
import { date,plain } from './productivity-model.js';
import { sumUf } from './uf-daily.js';

const months='Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre'.split(' ');
export const monthName=m=>months[Number(m.slice(5))-1];
const teamKey=v=>plain(v).replace(/^LA ROCA /,'ROCA ');
const monthPair=month=>{
  const start=new Date(month+'-01T00:00:00Z');
  start.setUTCMonth(start.getUTCMonth()-1);
  return [start.toISOString().slice(0,7),month];
};
function net(cell,label){
  if(cell?.t==='e'||!Number.isFinite(cell?.v)||Math.abs(Math.round(cell.v*100)-cell.v*100)>0.0001)
    throw Error('UF no válidas en '+label+'. Recalcula y guarda el ranking.');
  return Math.round(cell.v*100)/100;
}
function period(sheet,month){
  if(!sheet||plain(sheet.R2?.v)!=='UNIDAD'||plain(sheet.R13?.v)!=='EQUIPO'||plain(sheet.S2?.v)!=='UF')
    throw Error('Falta el ranking de unidades y equipos de '+monthName(month)+'.');
  const start=date(sheet.B1?.v,'Desde'),end=date(sheet.D1?.v,'Hasta');
  if(start.slice(0,7)!==month||end<start)throw Error('El período del ranking no corresponde a '+month+'.');
  const read=(a,b)=>{
    const map=new Map();
    for(let i=a;i<=b;i++){
      const cell=sheet['S'+i],key=teamKey(sheet['R'+i]?.v);
      if(!key&&(cell?.v==null||cell.v===''))continue;
      if(!key||map.has(key))throw Error('Revisa la fila '+i+' del ranking de '+month+'.');
      map.set(key,net(cell,month+' S'+i));
    }
    return map;
  };
  const units=read(3,10),teams=read(14,43);
  if(units.size!==3||sumUf([...units.values()])!==net(sheet.S11,month+' S11'))
    throw Error('Las UF de las unidades no cuadran con el total neto de '+month+'.');
  return {start,end,month,units,teams};
}
export function applyRanking(report,book){
  const names=monthPair(report.month);
  const sheets=names.map(m=>book.Sheets['Ranking '+monthName(m)]);
  const periods=sheets.map((sheet,i)=>period(sheet,names[i]));
  const cut=report.rankCut||report.cut;
  if(cut<periods[1].start||cut>periods[1].end||Date.parse(periods[1].start)-Date.parse(periods[0].end)!==86400000)
    throw Error('Revisa las fechas de los dos rankings y el corte de productividad.');
  const directory=[];
  for(let i=2;i<=80;i++){
    const name=plain(sheets[1]['AU'+i]?.v),team=String(sheets[1]['AV'+i]?.v??'').trim();
    if(name&&team)directory.push({tokens:name.split(' '),team});
  }
  const assigned=new Set();
  const units={};
  for(const [unit,groups] of Object.entries(report.units)){
    if(periods.some(p=>!p.units.has(unit)))throw Error('Faltan UF de '+unit+'.');
    units[unit]=groups.map(g=>{
      const name=plain(g.name).split(' ');
      const possible=directory.filter(d=>d.tokens.length>=2&&d.tokens.every(t=>name.includes(t)));
      if(possible.length!==1)throw Error('Revisa el equipo de '+g.name+' en columnas AU y AV.');
      const team=possible[0].team,key=teamKey(team);
      if(assigned.has(key))throw Error('El equipo '+team+' aparece más de una vez.');
      assigned.add(key);
      // The source ranking omits zero rows. Preserve negatives and distinguish a missing position.
      const rank=Object.fromEntries(periods.map(p=>[p.month,{unit,start:p.start,end:p.end,total:p.units.get(unit),uf:p.teams.get(key)??null}]));
      return {...g,team,rank};
    });
  }
  for(const p of periods)for(const key of p.teams.keys())if(!assigned.has(key))throw Error('El equipo '+key+' no tiene coordinador asignado.');
  return {...report,units,ranking:periods.map(({month,start,end})=>({month,start,end}))};
}
export async function readRanking(report,bytes){
  if(!bytes.byteLength||bytes.byteLength>32*1024*1024)throw Error('Elige un ranking de hasta 32 MB.');
  const {read}=await import('xlsx');
  const names=monthPair(report.month).map(m=>'Ranking '+monthName(m));
  const book=read(bytes,{type:'array',sheets:[...names,'BASE ANUAL','Anulaciones'],sheetRows:6000,cellHTML:false,cellText:false,cellFormula:false});
  return addActuals(applyRanking(report,book),book,names.map(key=>book.Sheets[key]));
}
export function rankedUf(groups,month,team=false){
  const ranks=groups.map(g=>g.rank?.[month]);
  if(!ranks.length||ranks.some(r=>!r))return null;
  if(team)return sumUf(ranks.map(r=>r.uf));
  return sumUf([...new Map(ranks.map(r=>[r.unit,r.total])).values()]);
}

// A newer productivity sheet can arrive between official ranking releases.
export function carryRanking(report,previous){
  if(!previous?.ranking||previous.month!==report.month)return report;
  const units={};
  for(const [unit,groups] of Object.entries(report.units)){
    const prior=previous.units[unit]??[];
    const removed=prior.some(g=>!groups.some(next=>plain(next.name)===plain(g.name)));
    if(!prior.length||removed)throw Error('Cambió la coordinación. Incluye el ranking para conciliar el corte.');
    const officialDays=prior.find(g=>g.officialDays)?.officialDays;
    units[unit]=groups.map((g,i)=>{
      const match=prior.find(p=>plain(p.name)===plain(g.name));
      const rank=match?.rank??Object.fromEntries(previous.ranking.map(p=>[
        p.month,{...p,unit,total:prior[0].rank[p.month].total,uf:null,reconciled:false},
      ]));
      return {
        ...g,rank,
        ...(match?.team ? {team:match.team} : {}),
        ...(match?.teamDays ? {teamDays:match.teamDays} : {}),
        ...(i===0 && officialDays ? {officialDays} : {}),
      };
    });
  }
  return {...report,units,ranking:previous.ranking,rankCut:previous.rankCut||previous.cut};
}
