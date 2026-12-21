import { UNITS, ratio } from './model.js';
import { sumUf } from './uf-daily.js';

export const plain=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const isNum=v=>typeof v==='number' && Number.isFinite(v);
function unitOf(value,ref){
  const tokens=plain(value).split(' ');
  const found=Object.entries(UNITS).filter(([,name])=>plain(name).split(' ').every(k=>tokens.includes(k)));
  if(found.length!==1)throw Error('No se reconoce la jefatura en '+ref+'. Revisa la planilla.');
  return found[0][0];
}
export function date(value,ref){
  if(!isNum(value)||value<36526||value>73050)throw Error('Fecha inválida en '+ref+'.');
  return new Date((Math.floor(value)-25569)*86400000).toISOString().slice(0,10);
}
function amount(v,ref,optional=false){
  if(optional && ['SIN DATOS','N A'].includes(plain(v)))return null;
  if(!isNum(v)||v<0||v>1e8)throw Error('Falta un número válido en '+ref+'. Recalcula y guarda el Excel.');
  return v;
}
const avg=values=>values.length?values.reduce((n,v)=>n+v,0)/values.length:null;
export const indicatorColumns=[
  {key:'activation',label:'Activación por mes comercial',cols:['E','F','G','H'],percent:true},
  {key:'teamSales',label:'Productividad por Ventas del equipo',cols:['I','J','K','L']},
  {key:'average',label:'Productividad promedio del equipo',cols:['M','N','O']},
];
export function summarize(groups){
  const people=groups.flatMap(g=>g.people);
  const base=groups.every(g=>g.base!=null&&g.sellers!=null);
  return {people,count:people.length,zeros:people.filter(e=>e.zero).length,
    sales:people.reduce((n,e)=>n+e.sales,0),uf:sumUf(people.map(e=>e.uf)),
    productivity:avg(people.map(e=>e.productivity)),
    activation:base?ratio(sumUf(groups.map(g=>g.sellers)),sumUf(groups.map(g=>g.base))):null};
}

export function parseProductivity(book){
  const tab=name=>{
    const sheet=book.Sheets[name];
    if(!sheet)throw Error('Falta la hoja «'+name+'».');
    return ref=>{
      const c=sheet[ref];
      if(c?.t==='e'||(c?.f&&c.v==null))throw Error('Revisa '+name+'!'+ref+'. Recalcula y guarda en Excel antes de subir.');
      return c?.v;
    };
  };
  const d=tab('Dashboard'),e=tab('Ejecutivos'),g=tab('Equipos');
  if(book.Workbook?.WBProps?.date1904)throw Error('Usa el calendario de fechas estándar de Excel.');
  for(const [read,cols] of [[e,{A:'RUT',B:'Ejecutivo',C:'Coordinador',D:'Jefe de ventas',M:'Negocios mes',N:'Cero venta',O:'Última venta válida',T:'UF del mes'}],
    [g,{A:'Tipo',B:'Responsable',C:'Jefe de ventas',D:'Dotación actual',AJ:'Dotación promedio al corte',AK:'Vendieron al corte'}]]){
    for(const [col,title] of Object.entries(cols))if(plain(read(col+'8'))!==plain(title))throw Error('No se encontró la columna «'+title+'» en '+col+'8.');
  }
  const cut=date(d('D4'),'Dashboard D4'),prodCut=date(d('H4'),'Dashboard H4'),month=date(d('D5'),'Dashboard D5').slice(0,7);
  const monthly=['F','G','H','I'];
  const prodMonths=monthly.map(key=>date(e(key+'8'),'Ejecutivos '+key+'8').slice(0,7));
  const prodMonth=prodMonths.at(-1);
  if(new Set(prodMonths).size!==4||prodMonths.some((v,i)=>i&&v<=prodMonths[i-1]))throw Error('Revisa los meses de productividad en F8 a I8.');
  if(!['SAUCE','SAUSE'].includes(plain(e('J8')))||plain(e('K8'))!=='ALERTA AL CIERRE'||plain(e('P8'))!=='DIAS SIN VENDER')throw Error('Revisa las columnas SAUCE, alerta y días sin vender.');
  if(prodCut>cut||date(g('H8'),'Equipos H8').slice(0,7)!==month)throw Error('Las fechas de corte y el mes de activación no coinciden.');
  if(['B6','D6','H6'].some(c=>plain(d(c))!=='TODOS'))throw Error('Selecciona Todos en los filtros de Dashboard y guarda el Excel.');
  const hasIndicators=indicatorColumns.every(({label,cols})=>plain(g(cols[0]+'7'))===plain(label));
  const indicatorMonths=hasIndicators?Object.fromEntries(indicatorColumns.map(({key,cols})=>[
    key,cols.map(col=>date(g(col+'8'),'Equipos '+col+'8').slice(0,7)),
  ])):null;
  const groups=new Map(),ids=new Set(),heads=new Map();
  for(let i=9;i<=200;i++){
    const type=plain(g('A'+i));
    if(type==='JEFE'){
      const unit=unitOf(g('B'+i),'Equipos B'+i);
      if(heads.has(unit))throw Error('Jefatura repetida en Equipos.');
      heads.set(unit,[g('D'+i),g('U'+i),g('V'+i),g('W'+i)]);
    }
    if(type!=='COORDINADOR')continue;
    const unit=unitOf(g('C'+i),'Equipos C'+i), name=String(g('B'+i)??'').trim();
    const key=unit+':'+plain(name);
    if(!name||groups.has(key))throw Error('Coordinador vacío o repetido en Equipos B'+i+'.');
    const base=amount(g('AJ'+i),'Equipos AJ'+i,true),sellers=amount(g('AK'+i),'Equipos AK'+i,true);
    const rate=amount(g('H'+i),'Equipos H'+i,true);
    if((base>0&&sellers!=null&&(rate==null||Math.abs(sellers/base-rate)>0.00001))||
       (sellers!=null&&!Number.isInteger(sellers)))throw Error('Revisa la activación en Equipos H'+i+'.');
    const indicators=hasIndicators?Object.fromEntries(indicatorColumns.map(({key,cols})=>[
      key,cols.map(col=>amount(g(col+i),'Equipos '+col+i,true)),
    ])):null;
    groups.set(key,{unit,name,base,sellers,indicators,people:[],check:[g('D'+i),g('U'+i),g('V'+i),g('W'+i)]});
  }
  for(let i=9;i<=608;i++){
    const id=plain(e('A'+i)).replaceAll(' ','');
    const name=String(e('B'+i)??'').trim();
    if(!id&&!name)continue;
    if(!id||!name||ids.has(id))throw Error('Ejecutivo incompleto o repetido en fila '+i+'.');
    ids.add(id);
    const unit=unitOf(e('D'+i),'Ejecutivos D'+i);
    const group=groups.get(unit+':'+plain(e('C'+i)));
    if(!group)throw Error('La coordinación de Ejecutivos C'+i+' no corresponde a su jefatura en Equipos.');
    const sales=amount(e('M'+i),'M'+i),status=plain(e('N'+i));
    const last=plain(e('O'+i))==='SIN VENTA'?null:date(e('O'+i),'O'+i);
    const uf=amount(e('T'+i),'T'+i);
    if(!Number.isInteger(sales)||!['CERO VENTA','VENTAS'].includes(status)||last>cut||
      (sales>0&&(!last||status==='CERO VENTA'))||Math.abs(uf*100-Math.round(uf*100))>0.0001)throw Error('Datos inconsistentes en Ejecutivos, fila '+i+'.');
    const series=monthly.map(key=>amount(e(key+i),key+i,key!=='I'));
    const sauce=plain(e('J'+i))==='SIN DATO'?null:amount(e('J'+i),'J'+i);
    const alert=String(e('K'+i)??'').trim();
    const days=last?amount(e('P'+i),'P'+i):null;
    if(!['Roja','Amarilla','Verde','Nuevo (<4 meses)','Sin meses válidos'].includes(alert)||
       (last&&days!==(Date.parse(cut)-Date.parse(last))/86400000)||(!last&&plain(e('P'+i))!=='SIN VENTA'))
      throw Error('Revisa la alerta o los días sin vender en la fila '+i+'.');
    group.people.push({name,sales,zero:status==='CERO VENTA',last,uf:Math.round(uf*100)/100,
      productivity:series[3],series,sauce,alert,days});
  }
  function check(list,control,label){
    const m=summarize(list);
    if(!control||[m.count,m.sales,m.zeros,m.productivity].some((v,i)=>i===3&&m.count===0?false:!isNum(control[i])||Math.abs(v-control[i])>0.00001))
      throw Error('Los totales no cuadran en '+label+'. Revisa la dotación o recalcula el archivo.');
  }
  const units={};
  for(const unit of Object.keys(UNITS)){
    const list=[...groups.values()].filter(x=>x.unit===unit);
    for(const group of list)check([group],group.check,group.name);
    check(list,heads.get(unit),unit);
    units[unit]=list.map(({name,base,sellers,indicators,people})=>({
      name,base,sellers,people,...(indicators?{indicators}:{}),
    }));
  }
  check(Object.values(units).flat(),[d('A11'),d('I11'),d('M11'),d('E11')],'Dashboard');
  if(!ids.size)throw Error('No hay ejecutivos vigentes en la planilla.');
  return {cut,prodCut,month,prodMonth,prodMonths,units,...(indicatorMonths?{indicatorMonths}:{})};
}
export async function readProductivity(bytes){
  if(!bytes.byteLength||bytes.byteLength>24*1024*1024)throw Error('Elige un Excel de hasta 24 MB.');
  const {read}=await import('xlsx');
  return parseProductivity(read(bytes,{type:'array',sheets:['Dashboard','Equipos','Ejecutivos'],sheetRows:608,cellHTML:false,cellText:false}));
}
