import {expect,test} from 'vitest';
import {parseProductivity,summarize} from '../src/commercial/productivity-model.js';
import {createReportChat} from '../src/commercial/chat.js';
import {UNITS} from '../src/commercial/model.js';

function workbook(){
  const cell=v=>({v});
  const row=(i,values)=>Object.fromEntries(Object.entries(values).map(([key,v])=>[key+i,cell(v)]));
  const Dashboard={D4:cell(46373),H4:cell(46360),D5:cell(46357),B6:cell('Todos'),D6:cell('Todos'),H6:cell('Todos'),...row(11,{A:3,E:1,I:2,M:1})};
  const Ejecutivos=row(8,{A:'RUT',B:'Ejecutivo',C:'Coordinador',D:'Jefe de ventas',I:46327,M:'Negocios mes',N:'Cero venta',O:'Última venta válida',T:'UF del mes'});
  const Equipos=row(8,{A:'Tipo',B:'Responsable',C:'Jefe de ventas',D:'Dotación actual',H:46357,AJ:'Dotación promedio al corte',AK:'Vendieron al corte'});
  Object.values(UNITS).forEach((head,i)=>{
    const name=['Carla','Patricia','Sebastián'][i],zero=i===1;
    Object.assign(Ejecutivos,row(9+i,{A:'id'+i,B:['Camila Rosas','Díaz Juana','Camila Suárez'][i],C:name,D:head,I:1,M:zero?0:1,N:zero?'Cero Venta':'Ventas',O:zero?'Sin venta':46365,Q:1,R:1,S:1,T:zero?0:i?100.2:110.1}));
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
