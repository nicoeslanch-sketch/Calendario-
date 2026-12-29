import { expect,it } from 'vitest';
import { createReportChat } from '../src/commercial/chat.js';
import { preserveClosings, closingView } from '../src/commercial/closing.js';

function fixture(){
  const month='2027-01',previous='2026-12',day='2027-01-10';
  const ranking=[{month:previous,start:'2026-12-05',end:'2027-01-04'},{month,start:'2027-01-05',end:'2027-02-04'}];
  const groups=(unit,name,total,issued)=>[{
    name,unit,team:'Equipo de '+name,people:[{name:'Lucía Fernández',sales:1,uf:1}],
    rank:Object.fromEntries(ranking.map(p=>[p.month,{...p,unit,total:p.month===month?total:80,uf:total-10,reconciled:true}])),
    closings:{[previous]:{target:100,issued,cut:'2027-01-04'}},
    officialDays:{[day]:{uf:total,sales:3}},teamDays:{[day]:{uf:total-10,sales:2}}
  }];
  const report={month,cut:day,ranking,units:{MATRIX:groups('MATRIX','Elena Pérez',120,105),PIONEROS:groups('PIONEROS','Luis Contreras',90,85)}};
  const teams=Object.entries(report.units).map(([unit,[{name}]])=>{
    const roster=[{id:'c',name,status:'Activo'},{id:'e',name:'Lucía Fernández',parent:'c',status:'Activo'}];
    const forms=[{coordinator:'c',name,roster:roster.slice(1),state:'Recibido',reported:[{day,executive:'e',real:unit==='MATRIX'?3:7,plan:10,p:5,ufPlan:200,ufReal:55}]}];
    return {unit,roster,goals:{[month+':c']:{target:150}},weeks:[{id:'week',month,start_date:'2027-01-07',end_date:'2027-01-13',forms,catalog:[]}]};
  });
  const chat=createReportChat();
  const ask=q=>chat.ask(q,{report,teams,day});
  return {ask,report,teams};
}

it('clasifica jefaturas por UF netas aun sin planificación y recuerda el período',()=>{
  const {ask,teams}=fixture();
  teams.length=0;
  expect(ask('quien lleva mas uf?').split('\n')[1]).toContain('Mauricio Segura · MATRIX · 120 UF');
  expect(ask('y en diciembre?')).toContain('80 UF');
  expect(ask('UF de Rodolfo Bravo')).toContain('90 UF');
  expect(ask('y lo proyectado?')).not.toContain('120 UF');
  expect(ask('comparar meses')).toContain('Total · 160 UF netas');
  expect(ask('compara diciembre y enero en UF')).toContain('210 UF netas');
});
it('separa entrevistas, proyección, UF informadas, ritmo de cierre y ranking',()=>{
  const {ask}=fixture();
  expect(ask('quien lleva mas entrevistas').split('\n')[1]).toContain('PIONEROS · 7 entrevistas');
  expect(ask('cómo van en entrevistas respecto a este mes en pioneros')).toContain('70 % del plan');
  expect(ask('cuáles son las entrevistas de esta semana de Rodolfo Bravo')).toContain('Lucía Fernández');
  expect(ask('dame un resumen de la semana de pioneros')).toContain('90 UF netas');
  expect(ask('UF proyectadas de Pioneros esta semana')).toContain('200 UF proyectadas');
  expect(ask('y las reales?')).toContain('90 UF');
  expect(ask('y las reales?')).not.toContain('proyectadas');
  expect(ask('UF informadas por Pioneros')).toContain('55 UF informadas');
  expect(ask('pronóstico de cierre en Pioneros')).toContain('465 UF estimadas');
  expect(ask('negocios reales esta semana de Pioneros')).toContain('3 negocios');
});
it('usa el criterio del cierre histórico, conserva la meta al republicar y filtra unidades',()=>{
  const {ask,report,teams}=fixture();
  expect(ask('quien cerro el mes anterior')).toContain('Elena Pérez');
  expect(ask('quién cumplió la meta en diciembre')).not.toContain('Luis Contreras');
  const copy=structuredClone(report);
  delete copy.units.MATRIX[0].closings;
  preserveClosings(copy,report);
  const view=closingView(copy,copy.units.MATRIX,teams,'both');
  expect(view).toContain('105 %');
  expect(view).toContain('73,33 %');
  expect(view).not.toContain('Luis Contreras');
  delete report.units.PIONEROS;
  expect(ask('UF de Rodolfo Bravo')).toContain('solo puedo consultar MATRIX');
  expect(ask('quien lleva mas uf')).toContain('Elena Pérez · MATRIX · 110 UF');
});

it('conserva coordinación y unidad al cambiar entre UF, entrevistas y productividad',()=>{
  const {report,teams}=fixture();
  report.prodMonth='2026-12';
  report.prodMonths=[report.prodMonth];
  report.indicatorMonths={average:[report.prodMonth]};
  report.units.MATRIX[0].indicators={average:[2.5]};
  report.units.PIONEROS[0].indicators={average:[1.2]};
  const chat=createReportChat();
  const ask=q=>chat.ask(q,{report,teams,day:'2027-01-10'});
  expect(ask('cuantas UF lleva Elena Pérez')).toContain('Elena Pérez · MATRIX · 110 UF');
  expect(chat.metricPresentation()[0]).toMatchObject({
    title:'UF oficiales',rows:[{label:'Elena Pérez · MATRIX',value:'110 UF'}],
  });
  expect(ask('¿y cuántas entrevistas tiene?')).toContain('Elena Pérez · MATRIX · 3 entrevistas realizadas');
  expect(chat.metricPresentation()[0].title).toBe('Entrevistas');
  expect(ask('¿y su productividad?')).toContain('Elena Pérez · 3');
  expect(chat.metricPresentation()[0]).toMatchObject({title:'Productividad promedio',rows:[{label:'Elena Pérez',value:'3'}]});
  expect(ask('¿y las UF de Rodolfo Bravo?')).toContain('90 UF');
  expect(ask('¿y en diciembre?')).toContain('80 UF');
  expect(ask('¿y las entrevistas este mes?')).toContain('Rodolfo Bravo · PIONEROS · 7 entrevistas');
  expect(ask('y las UF de matrix')).toContain('Mauricio Segura · MATRIX · 120 UF');
});
