import { createReportChat } from '../src/commercial/chat.js';
import { it,expect } from 'vitest';
import { committeeData,committeeView,rankingGroup } from '../src/commercial/committee.js';
import { monthlyGoalsView } from '../src/commercial/monthly-goals.js';
import { update } from '../src/commercial/public-workspace.js';

function sample(){
  const month='2026-12',unit='MATRIX',day='2026-12-17';
  const period={month,start:'2026-12-05',end:'2027-01-04'};
  const g={name:'PÉREZ MARTÍNEZ ANA',rank:{[month]:{...period,unit,total:830.2,uf:800.2,reconciled:true}},
    officialDays:{[day]:{uf:100.2,sales:1}},teamDays:{[day]:{uf:100.2,sales:1}}};
  const official={units:{[unit]:[g]},ranking:[period],cut:day};
  const name='Ana Pérez',monthlyGoals=[{id:'c',name,target:1500,actual:2000,version:0}];
  const week={id:'w',unit,month,catalog:[],start_date:'2026-12-14',end_date:'2026-12-20',
    forms:[{id:'f',name,coordinator:'c',version:0,projection:{ufPlan:500.55,ufReal:2000,ufLater:300}}]};
  return {unit,official,week,monthlyGoals,goalMonth:month,publicAccess:true};
}

it('compara el ranking sin sumar dos veces lo vendido ni usar la UF informada',()=>{
  const s=sample();
  const {rows,total}=committeeData(s);
  expect(rows[0]).toMatchObject({net:800.2,weekReal:100.2,pending:400.35,later:300,close:1500.55,gap:0.55});
  expect(total).toMatchObject({net:830.2,close:1530.55});
  expect(committeeView(s)).toContain('1.500,55');
  expect(monthlyGoalsView(s.goalMonth,s.monthlyGoals,true,s.official,s.unit)).toContain('699,8');
  s.projectionChanges={f:{ufPlan:'90',ufLater:'0'}};
  expect(committeeData(s).rows[0]).toMatchObject({pending:0,close:800.2,gap:-699.8});
  s.official.cut='2026-12-12';
  expect(committeeData(s).rows[0]).toMatchObject({pending:90,close:890.2});
});

it('mantiene los ajustes del jefe al recargar y respeta los planes diarios',()=>{
  const s=sample(),state={weeks:[s.week],roster:[],goals:{},meetings:[],history:{}};
  update(s.unit,[],state,'projection',{week:'w',changes:[{id:'f',version:0,cells:{ufLater:'500.07',ufPlan:'','day:2026-12-18:ufPlan':'55','day:2026-12-19:ufPlan':'100'}}]});
  const saved=structuredClone(s);
  expect(committeeData(saved).rows[0]).toMatchObject({plan:155,later:500.07,close:1355.07});
  saved.week.closed=true;
  expect(committeeView(saved)).not.toContain('<input');
});

it('no inventa cifras para un corte ausente o un coordinador ambiguo',()=>{
  const s=sample();
  const groups=s.official.units.MATRIX;
  expect(rankingGroup([...groups,...groups],'Ana Pérez')).toBeNull();
  groups[0].rank[s.goalMonth].reconciled=false;
  expect(committeeData(s).rows[0].close).toBeNull();
  s.official.ranking=[];
  expect(committeeView(s)).toContain('Sin ranking oficial');
  expect(committeeData(s).total.close).toBeNull();
});

it('el asistente distingue el cierre ingresado del pronóstico lineal',()=>{
  const s=sample();
  s.official.month=s.goalMonth;
  s.official.units.MATRIX[0].people=[];
  const ctx={report:s.official,teams:[{unit:s.unit,weeks:[s.week]}],week:'w'};
  const chat=createReportChat();
  expect(chat.ask('proyección de cierre de Matrix',ctx)).toContain('1.530,55 UF de cierre estimado');
  expect(chat.ask('pronóstico de cierre de Matrix',ctx)).toContain('Pronóstico lineal');
});

it('calcula el cierre de la unidad aunque falte el desglose de una coordinación',()=>{
  const s=sample();
  const rank=s.official.units.MATRIX[0].rank[s.goalMonth];
  rank.uf=null;
  rank.reconciled=false;
  const partial=committeeData(s);
  expect(partial.rows[0].close).toBeNull();
  expect(partial.total).toMatchObject({close:1530.55,combined:true});
  s.official.cut='2026-12-13';
  const before=committeeData(s);
  expect(before.rows[0].close).toBeNull();
  expect(before.total).toMatchObject({close:1630.75,combined:false});
});
