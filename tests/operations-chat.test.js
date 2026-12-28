import { expect,it } from 'vitest';
import { answer } from '../src/commercial/chat.js';

const ctx={today:'2026-12-16',teams:[{
  unit:'OLIMPO',roster:[],periods:[],meetings:[
    {day:'2026-12-16',begins:'09:00',ends:'10:00',title:'Reunión comercial',status:'Programada'},
    {day:'2026-12-22',title:'Taller de diciembre',status:'Programada'},
    {day:'2026-12-17',title:'Cita cancelada',status:'Cancelada'},
  ],weeks:[{id:'a',start_date:'2026-12-14',end_date:'2026-12-20',forms:[
    {name:'Coordinación Norte',state:'En edición',roster:[]},
    {name:'Coordinación Sur',state:'Recibido',roster:[]},
  ]}],
}]};

it('responde por los eventos guardados del mes y de la semana',()=>{
  expect(answer('que tengo agendado para este mes?',ctx)).toContain('Taller de diciembre');
  const week=answer('en el calendario, que tengo para esta semana',ctx);
  expect(week).toContain('Reunión comercial');
  expect(week).not.toContain('Cita cancelada');
  expect(week).not.toContain('Taller de diciembre');
  expect(answer('dime mis planes del mes',ctx)).toContain('Taller de diciembre');
});

it('distingue un formulario en borrador de uno recibido y de una semana sin crear',()=>{
  for(const q of ['quien no me ha mandado su reporte?','quien no me ha mandado su proyeccion?']){
    const pending=answer(q,ctx);
    expect(pending).toContain('Coordinación Norte · en borrador');
    expect(pending).not.toContain('Coordinación Sur');
  }
  expect(answer('quien no me ha mandado su reporte?',{...ctx,today:'2026-12-24'})).toContain('No hay una semana creada');
});
