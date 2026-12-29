import {expect,test} from 'vitest';
import {parseProductivity,summarize} from '../src/commercial/productivity-model.js';
import {createReportChat} from '../src/commercial/chat.js';
import {actuals,officialSales} from '../src/commercial/actuals.js';
import {compareWeek} from '../src/commercial/comparison.js';
import {applyRanking,carryRanking,rankedUf} from '../src/commercial/ranking.js';
import {UNITS} from '../src/commercial/model.js';

function workbook(){
  const cell=v=>({v});
  const row=(i,values)=>Object.fromEntries(Object.entries(values).map(([key,v])=>[key+i,cell(v)]));
  const Dashboard={D4:cell(46373),H4:cell(46360),D5:cell(46357),B6:cell('Todos'),D6:cell('Todos'),H6:cell('Todos'),...row(11,{A:3,E:1,I:2,M:1})};
  const Ejecutivos=row(8,{A:'RUT',B:'Ejecutivo',C:'Coordinador',D:'Jefe de ventas',F:46235,G:46266,H:46296,I:46327,J:'SAUCE',K:'Alerta al cierre',P:'Días sin vender',M:'Negocios mes',N:'Cero venta',O:'Última venta válida',T:'UF del mes'});
  const Equipos=row(8,{A:'Tipo',B:'Responsable',C:'Jefe de ventas',D:'Dotación actual',H:46357,AJ:'Dotación promedio al corte',AK:'Vendieron al corte'});
  Object.values(UNITS).forEach((head,i)=>{
    const name=['Carla','Patricia','Sebastián'][i],zero=i===1;
    Object.assign(Ejecutivos,row(9+i,{A:'id'+i,B:['Camila Rosas','Díaz Juana','Camila Suárez'][i],C:name,D:head,F:'n.a.',G:1,H:0,I:1,J:0.286,K:'Amarilla',P:zero?'Sin venta':8,M:zero?0:1,N:zero?'Cero Venta':'Ventas',O:zero?'Sin venta':46365,Q:1,R:1,S:1,T:zero?0:i?100.2:110.1}));
    const control={D:1,U:zero?0:1,V:zero?1:0,W:1};
    Object.assign(Equipos,row(9+i,{A:'Coordinador',B:name,C:head,...control,H:zero?0:1/(i+1),AJ:i+1,AK:zero?0:1}),row(65+i,{A:'Jefe',B:head,...control}));
  });
  return {Sheets:{Dashboard,Ejecutivos,Equipos}};
}
test('cuadra ejecutivo, coordinación, unidad y total sin exportar identificadores',()=>{
  const report=parseProductivity(workbook());
  const m=summarize(Object.values(report.units).flat());
  expect(m).toMatchObject({sales:2,count:3,zeros:1,uf:210.3,productivity:1});
  expect(m.activation).toBeCloseTo(100/3);
  expect(JSON.stringify(report)).not.toContain('id0');
  for(const [sheet,ref,v] of [['Dashboard','M11',2],['Ejecutivos','A10','id0'],['Ejecutivos','D10',UNITS.OLIMPO],['Equipos','H9',0],['Ejecutivos','T10',-2],['Ejecutivos','O9',47000],['Dashboard','B6','Matrix']]){
    const book=workbook();
    book.Sheets[sheet][ref].v=v;
    expect(()=>parseProductivity(book)).toThrow();
  }
});
test('importa los tres indicadores de Equipos sin redondear ni convertir datos ausentes en cero',()=>{
  const book=workbook(),sheet=book.Sheets.Equipos;
  const headers={E7:'Activación por mes comercial',I7:'Productividad por Ventas del equipo',M7:'Productividad promedio del equipo',
    E8:46235,F8:46296,G8:46327,I8:46235,J8:46266,K8:46296,L8:46327,M8:46266,N8:46296,O8:46327};
  for(const [ref,v] of Object.entries(headers))sheet[ref]={v};
  for(let i=9;i<=11;i++){
    for(const col of 'EFGIJKLMNO')sheet[col+i]={v:'Sin datos'};
  }
  sheet.I9={v:1.234};
  sheet.O9={v:0};
  const r=parseProductivity(book);
  expect(r.indicatorMonths.average).toEqual(['2026-09','2026-10','2026-11']);
  expect(r.units.PIONEROS[0].indicators).toEqual({activation:[null,null,null,1],teamSales:[1.234,null,null,null],average:[null,null,0]});
});
test('conserva el ranking previo y su fecha al publicar una dotación más reciente',()=>{
  const r=parseProductivity(workbook());
  const period={month:r.month,start:'2026-12-05',end:'2027-01-04'};
  const previous=structuredClone(r);
  previous.ranking=[period];
  for(const [unit,groups] of Object.entries(previous.units)){
    const group=groups[0];
    group.rank={[r.month]:{...period,unit,total:500.23,uf:499.01,reconciled:true}};
    group.officialDays={[r.cut]:{sales:1,uf:500.23}};
  }
  r.cut='2026-12-20';
  r.units.MATRIX.unshift({name:'Otra coordinación',people:[]});
  const next=carryRanking(r,previous);
  expect(next.rankCut).toBe(previous.cut);
  expect(rankedUf(next.units.MATRIX,r.month)).toBe(500.23);
  expect(next.units.MATRIX.map(g=>g.rank[r.month].uf)).toEqual([null,499.01]);
  expect(next.units.MATRIX.filter(g=>g.officialDays)).toHaveLength(1);
});
test('consulta los indicadores por mes y mantiene el equipo al repreguntar',()=>{
  const report=parseProductivity(workbook());
  report.indicatorMonths={activation:['2026-10','2026-11','2026-12'],teamSales:['2026-10','2026-11'],average:['2026-10','2026-11']};
  const [group]=report.units.MATRIX;
  group.name='Patricia Aponte';group.indicators={activation:[0.49,0.57,0.625],teamSales:[2.1,1.24],average:[null,0]};
  const chat=createReportChat(),ask=q=>chat.ask(q,{report});
  expect(ask('actvacion de paty ponte en novienbre')).toContain('Patricia Aponte · 57 %');
  expect(ask('y el mes anterior')).toContain('Patricia Aponte · 49 %');
  expect(ask('compara octubre y noviembre')).toContain('Patricia Aponte · 49 % → 57 % · +8 pp');
  expect(ask('¿y prod por ventas del equipo?')).toContain('Patricia Aponte · 1');
  expect(ask('prod promedio de Patricia en octubre y noviembre')).toContain('Sin dato → 0');
  expect(ask('activación de Patricia en septiembre')).toContain('Patricia Aponte · Sin dato');
  expect(ask('qué diferencia hay entre los tipos de productividad')).toContain('dotación promedio del mes');
  expect(ask('prod de Juana en octubre')).toContain('Díaz Juana · 0');
  const scoped={...report,units:{MATRIX:report.units.MATRIX}};
  expect(chat.ask('activacion de Rodolfo Bravo',{report:scoped})).toContain('solo puedo consultar MATRIX');
});
test('conversa sobre el corte, conserva equipo, evita ambigüedad y corrige errores',()=>{
  const report=parseProductivity(workbook());
  const chat=createReportChat(),ask=q=>chat.ask(q,{report});
  expect(ask('¿Quiénes siguen en cero?')).toContain('Díaz Juana');
  expect(ask('¿y en matix?')).toContain('1 de 1 en cero');
  expect(ask('y la actvacion por coordinador')).toContain('Patricia · Activación · 0 %');
  expect(ask('cuantas uf lleva mi equipo')).toContain('0 UF');
  expect(ask('última venta de Juana')).toContain('Sin venta registrada');
  expect(ask('¿Y la productividad de todo Santa Clara?')).toContain('Productividad · 1');
  expect(ask('cuando vendio Camila')).toContain('¿A quién te refieres?');
  expect(ask('camila suarez')).toContain('100,2 UF');
  expect(ask('quienes no han vendido en las tres unidades')).toContain('Díaz Juana');
  expect(ask('cuantas uf ayer')).toContain('registro diario');
  expect(ask('ultima venta de Zoraya')).toContain('No encontré');
  chat.reset();
  expect(ask('quien lleva mas tiempo sin vender')).toContain('Díaz Juana · Sin venta');
  expect(ask('por jefe')).toContain('OLIMPO');
  expect(ask('qué jefe lleva más UF').split('\n')[1]).toContain('PIONEROS · 110,1 UF');
  expect(ask('ranking de ejecutivos por uf').split('\n')[1]).toContain('Camila Rosas · 110,1 UF');
  expect(chat.ask('y en olimpo',{report:{...report,units:{MATRIX:report.units.MATRIX}}})).toContain('solo puedo consultar MATRIX');
});

test('las UF netas usan el ranking de unidades una sola vez, sin sumar los ejecutivos',()=>{
  const report=parseProductivity(workbook());
  expect(report.units.MATRIX[0].people[0]).toMatchObject({series:[null,1,0,1],sauce:0.286,alert:'Amarilla',days:null});
  Object.values(report.units).forEach(groups=>{groups[0].name+=' Pérez';});
  const cell=v=>({v});
  function month(start,end){
    const sheet={B1:cell(start),D1:cell(end),R2:cell('Unidad'),S2:cell('UF'),R13:cell('Equipo'),S11:cell(650.55)};
    Object.entries(report.units).forEach(([u,groups],i)=>{
      sheet['R'+(3+i)]=cell(u);sheet['S'+(3+i)]=cell([300.55,200,150][i]);
      sheet['AU'+(2+i)]=cell(groups[0].name);sheet['AV'+(2+i)]=cell('Equipo '+i);
      sheet['R'+(14+i)]=cell('Equipo '+i);sheet['S'+(14+i)]=cell([300.55,199,-20][i]);
    });
    return sheet;
  }
  const book={Sheets:{'Ranking Noviembre':month(46331,46360),'Ranking Diciembre':month(46361,46391)}};
  const r=applyRanking(report,book);
  const groups=Object.values(r.units).flat();
  expect(rankedUf([...groups,groups[0]],r.month)).toBe(650.55);
  expect(rankedUf(groups,'2026-11',true)).toBe(479.55);
  const chat=createReportChat();
  expect(chat.ask('UF en diciembre',{report:r})).toContain('650,55 UF');
  expect(chat.ask('UF de MATRIX en noviembre',{report:r})).toContain('200 UF');
  expect(chat.ask('UF de Patricia Pérez',{report:r})).toContain('199 UF');
  expect(chat.ask('UF de Sebastián Pérez',{report:r})).toContain('-20 UF');
  book.Sheets['Ranking Diciembre'].S11.v=2;
  expect(()=>applyRanking(report,book)).toThrow(/no cuadran/);
});
test('separa la meta, lo planificado y lo informado del resultado oficial y respeta el corte',()=>{
  const days={'2026-12-05':{uf:500,sales:5},'2026-12-07':{uf:32.002,sales:2},'2026-12-08':{uf:-2.008,sales:0}};
  const period={start:'2026-12-05',end:'2027-01-04',month:'2026-12'};
  const groups=[{name:'Ávila Sofía',teamDays:days,officialDays:days,rank:{'2026-12':{...period,reconciled:true}}}];
  const report={ranking:[period],cut:'2026-12-08',units:{MATRIX:groups}};
  const week={start_date:'2026-12-07',end_date:'2026-12-13',target:95,catalog:[],forms:[{name:'Sofía Ávila',id:'a',approved:[],projection:{'MALL:p':4,'MALL:r':3,ufPlan:81,ufReal:42}}]};
  expect(compareWeek(report,'MATRIX',week)).toMatchObject({actual:{uf:29.99,sales:2,partial:true},goal:95,plan:81,plannedSales:4,reported:42,reportedSales:3});
  expect(actuals(report,'MATRIX','2026-12-05','2026-12-05','Sofia Avila')).toMatchObject({uf:500,sales:5,partial:false});
  expect(actuals(report,'MATRIX','2026-12-06','2026-12-06')).toMatchObject({uf:0,sales:0});
  expect(actuals(report,'MATRIX','2026-12-09','2026-12-15')).toBeNull();
  expect(actuals(report,'MATRIX','2026-12-04','2026-12-11')).toBeNull();
  expect(officialSales(groups,'2026-12')).toBe(7);
});

test('cuenta cero ventas antes de interpretar la pregunta como ventas del ranking',()=>{
  const report=parseProductivity(workbook());
  report.units.MATRIX[0].name='Haidis Cárdenas';
  report.ranking=[{month:report.month,start:'2026-12-05',end:'2027-01-04'}];
  const chat=createReportChat();
  for(const [name,count] of [['Rodolfo',0],['Matrix',1],['Haidis',1]]){
    expect(chat.ask('cuantos 0 ventas tiene '+name,{report})).toContain(count+' de 1 en cero');
  }
});

test('recuerda el alcance de cero ventas y ordena los nombres por coordinación',()=>{
  const report=parseProductivity(workbook());
  const [haidis]=report.units.MATRIX;
  haidis.name='Haidis Cárdenas';
  haidis.people.push({...haidis.people[0],name:'Alba Pérez'});
  report.units.MATRIX.push({name:'Otra Coordinación',people:[{name:'Valentina Soto',zero:true}]});
  const chat=createReportChat(),ask=q=>chat.ask(q,{report});
  expect(ask('cuantos 0 ventas tiene Haidis')).toContain('2 de 2 en cero');
  expect(chat.suggestions()).toEqual(['¿Y quiénes son?']);
  const coordinator=ask('y quienes son?');
  expect(coordinator).toContain('Haidis Cárdenas');
  expect(coordinator.indexOf('Alba Pérez')).toBeLessThan(coordinator.indexOf('Díaz Juana'));
  expect(coordinator).not.toContain('Valentina Soto');
  expect(ask('cuantos cero ventas tiene Matrix')).toContain('3 de 3 en cero');
  expect(ask('dame los nombres')).toContain('Valentina Soto');
  expect(chat.presentation().sections.map(s=>s.title)).toEqual(['Haidis Cárdenas','Otra Coordinación']);
  expect(chat.ask('y quienes son?',{report,selected:'PIONEROS'})).toContain('Cambió el corte o la unidad');
});

test('reconoce más productivo y acota el top de coordinaciones',()=>{
  const r=parseProductivity(workbook());
  r.indicatorMonths={activation:[r.month],average:[r.prodMonth],teamSales:[r.prodMonth]};
  const period={month:r.month,start:'2026-12-05',end:'2027-01-04'};
  r.ranking=[period];
  Object.entries(r.units).forEach(([unit,[group]],i)=>{
    group.people[0].series[3]=i;
    group.rank={[r.month]:{...period,unit,uf:500+i,total:1200+i}};
  });
  const chat=createReportChat();
  const productivity=chat.ask('que ejecutivo es mas productivo',{report:r});
  expect(productivity).toContain('Camila Suárez');
  expect(productivity).not.toContain('Camila Rosas');
  const top=chat.ask('dame el top 2 de coordinadores en UF',{report:r});
  expect(top).toContain('1. Sebastián');
  expect(top).toContain('2. Patricia');
  expect(top).not.toContain('3.');
});
