import { UNITS } from './model.js';
import { plain, date } from './productivity-model.js';

const round=n=>Math.round((n+Math.sign(n)*1e-9)*100)/100;
const parts=s=>plain(s).split(' ').filter(t=>t&&!/^\d+$/.test(t));
function same(a,b){
  const x=parts(a),y=parts(b);
  const [short,long]=x.length<=y.length?[x,y]:[y,x];
  return short.length>=2&&short.every(w=>long.includes(w));
}
function unitOf(value){
  return Object.keys(UNITS).find(unit=>same(value,UNITS[unit]))||
    (same(value,'Karin Etcheverry')?'OLIMPO':null);
}
function add(dayMap,day,uf,sales){
  const current=dayMap[day]??={uf:0,sales:0};
  current.uf+=uf;
  current.sales+=sales;
}
function aggregate(map,start,end){
  if(!map)return null;
  let uf=0,sales=0;
  for(const [day,row] of Object.entries(map))if(day>=start&&day<=end){
    uf+=row.uf;sales+=row.sales;
  }
  return {uf:round(uf),sales};
}
// Only daily aggregates leave the browser. Keep decimal precision until the subtotal,
// because cancellations may have fractions of a hundredth of a UF.
export function addActuals(report,book,monthly){
  const base=book.Sheets['BASE ANUAL'],discount=book.Sheets.Anulaciones;
  if(!base||!discount)throw Error('Faltan las hojas de respaldo del ranking.');
  const heads={},coords=new Map();
  const cut=report.rankCut||report.cut;
  for(const [unit,groups] of Object.entries(report.units)){
    heads[unit]={};
    groups[0].officialDays=heads[unit];
    for(const g of groups)g.teamDays={};
  }
  for(const [sheet,cancel] of [[base,false],[discount,true]]){
    for(let i=2;i<=(cancel?3000:6000);i++){
      const value=k=>sheet[k+i]?.v;
      const serial=value(cancel?'AC':'AN');
      if(!Number.isFinite(serial)||serial<36526||serial>73050)continue;
      const day=date(serial,'ranking');
      const idx=report.ranking.findIndex(period=>period.start<=day&&day<=period.end);
      if(idx<0||(!cancel&&value('AV')!==0))continue;
      const amount=value(cancel?'AD':'AP');
      const sales=cancel?0:monthly[idx]['AD'+i]?.v;
      if(!Number.isFinite(amount)||![0,1].includes(sales))throw Error('Falta recalcular la base del ranking en la fila '+i+'.');
      const uf=cancel?-amount:amount;
      if(!uf&&!sales)continue;
      if(day>cut)throw Error('El ranking tiene movimientos posteriores al corte. Revisa la fecha del ranking.');
      const unit=unitOf(value(cancel?'AO':'AR'));
      if(!unit)throw Error('Jefatura sin identificar en el ranking, fila '+i+'.');
      add(heads[unit],day,uf,sales);
      const name=value(cancel?'AN':'AS');
      const key=unit+':'+name;
      if(!coords.has(key)){
        const matches=report.units[unit].filter(g=>same(name,g.name)||
          (same(name,'María Pía Sepulveda')&&same(g.name,'Manuel Olmedo')));
        coords.set(key,matches.length===1?matches[0]:null);
      }
      const group=coords.get(key);
      if(group)add(group.teamDays,day,uf,sales);
    }
  }
  for(const [unit,groups] of Object.entries(report.units)){
    for(const period of report.ranking){
      const totals=aggregate(heads[unit],period.start,period.end);
      if(totals.uf!==groups[0].rank[period.month].total)
        throw Error('Las fechas de la base no cuadran con las UF de '+unit+' en '+period.month+'.');
      for(const g of groups){
        const rank=g.rank[period.month];
        const detail=aggregate(g.teamDays,period.start,period.end);
        rank.reconciled=detail.uf===(rank.uf??0);
      }
    }
  }
  return report;
}

export function actuals(report,unit,start,end,coordinator){
  const period=report?.ranking?.find(p=>p.start<=start&&p.end>=end);
  const groups=report?.units?.[unit];
  const cut=report?.rankCut||report?.cut;
  if(!period||!groups?.length||cut<start)return null;
  const until=end<cut?end:cut;
  let map=groups.find(g=>g.officialDays)?.officialDays;
  if(coordinator){
    const matches=groups.filter(g=>same(g.name,coordinator));
    if(matches.length!==1||!matches[0].rank[period.month]?.reconciled)return null;
    map=matches[0].teamDays;
  }
  const result=aggregate(map,start,until);
  return result?{...result,until,partial:until<end}:null;
}

export function officialSales(groups,month,team=false){
  const ranks=groups.map(g=>g.rank?.[month]);
  if(!ranks.length||ranks.some(r=>!r))return null;
  if(team&&ranks.some(r=>!r.reconciled))return null;
  const maps=groups.map(g=>team?g.teamDays:g.officialDays).filter(Boolean);
  if(!maps.length)return null;
  const period=ranks[0];
  if(!period.start||!period.end)return null;
  return maps.reduce((n,map)=>n+aggregate(map,period.start,period.end).sales,0);
}
