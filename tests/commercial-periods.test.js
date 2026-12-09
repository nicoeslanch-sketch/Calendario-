import { expect, it } from 'vitest';
import { update } from '../src/commercial/public-workspace.js';
import { projectionRow } from '../src/commercial/model.js';

it('corrige fechas conservando el cierre anterior y elimina solo el mes confirmado', () => {
  const state = { roster:[{id:'c',name:'Coordinación',status:'Activo'}], weeks:[], history:{}, goals:{}, meetings:[] };
  const run = (action,data) => update('MATRIX',[],state,action,data);
  run('period',{month:'2026-12',start:'2026-12-01',end:'2026-12-31'});
  const week = run('new_week',{month:'2026-12',start:'2026-12-01',end:'2026-12-07'}).id;
  const other = run('new_week',{start:'2027-01-01',end:'2027-01-07'}).id;
  expect(() => run('edit-period',{month:'2026-12',start:'2026-12-03',end:'2026-12-31'})).toThrow();
  run('edit-period',{month:'2026-12',start:'2026-11-30',end:'2026-12-31'});
  run('close',{week,date:'2026-12-07'});
  run('edit-week',{week,start:'2026-12-02',end:'2026-12-08'});
  expect(state.history[week].map(r => r.snapshot.start_date)).toEqual(['2026-12-02','2026-12-01']);
  state.goals = {'2026-12:c':{},'2027-01:c':{}};
  run('delete-period',{month:'2026-12'});
  expect(state.weeks.map(w => w.id)).toEqual([other]);
  expect(state.history).toEqual({});
  expect(Object.keys(state.goals)).toEqual(['2027-01:c']);
});

it('suma los días por fuente sin duplicar respuestas y conserva los ceros explícitos', () => {
  const form = {approved:[{source:'A',p:5,day:'2026-12-01'},{source:'A',p:2,day:'2026-12-02'}],
    projection:{'day:2026-12-01:PORTEO:p':0,'day:2026-12-03:PORTEO:p':3}};
  const catalog = [{name:'A',grouping:'PORTEO'}];
  expect(projectionRow(form,catalog).p).toBe(5);
  expect(projectionRow(form,catalog,{'PORTEO:p':'12'}).p).toBe(12);
});
