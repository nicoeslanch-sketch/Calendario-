import { describe,it,expect } from 'vitest';
import { createConversation,createReportChat } from '../src/commercial/chat.js';
import { update } from '../src/commercial/public-workspace.js';

function fixture(){
  const group='APÓNTE NORTE PATRICIA ANA';
  const names=['Rojas Sur Patricia Elisa','Campos Palma Patricia Luz','Muñoz Bravo Diego'];
  const roster=[{name:group,id:'g',status:'Activo'},...names.map((name,i)=>({name,id:'p'+i,parent:'g',status:'Activo'}))];
  const data={unit:'OLIMPO',roster,weeks:[],history:{},meetings:[],goals:{},periods:[{month:'2026-12',start:'2026-12-01',end:'2026-12-31'}]};
  const w=update(data.unit,[],data,'new_week',{start:'2026-12-07',end:'2026-12-13',month:'2026-12',target:'40'});
  const reported=names.map((name,i)=>({day:'2026-12-09',executive:'p'+i,real:i+2,plan:7,sales:1,ufReal:i+10}));
  Object.assign(w.forms[0],{state:'Recibido',reported,projection:{'ufDay:2026-12-09':33}});
  const people=names.map((name,i)=>({name,sales:1,uf:i+10,last:'2026-12-0'+(i+1),zero:false,productivity:1}));
  const report={cut:'2026-12-17',units:{OLIMPO:[{name:group,people,base:3,sellers:3}]}};
  const ctx={teams:[data],month:'2026-12'};
  return {ctx,report};
}

for(const excel of [true,false])describe(excel?'Corte de productividad':'Registro semanal',()=>{
  const ask=()=>{
    const {ctx,report}=fixture();
    const chat=excel?createReportChat():createConversation();
    return q=>chat.ask(q,excel?{report}:ctx);
  };
  it('acepta nombres en otro orden, sin tilde, incompletos y con errores',()=>{
    for(const q of ['patricia aponte','PATRICIA Ponte','APOnTE patricia','Paty Aponet','cuants uf yeva patrisia ponte','coordinadora patricia','Ponte','uf de patrcia apnte','como va el equipo de patricia']){
      expect(ask()(q),q).toContain('APÓNTE NORTE');
    }
    expect(ask()('UF de Diego Bravo')).toContain('12 UF');
    expect(ask()('uf de Diego Inexistente')).toContain('No encontré');
    expect(ask()('uf de patricia muñoz')).not.toContain('33 UF');
  });
  it('ofrece opciones con cargo y unidad sin asumir que la consulta es por el jefe',()=>{
    const q=ask();
    const choices=q('uf de patricia');
    expect(choices).toMatch(/Coordinador.*OLIMPO/);
    expect(choices).toMatch(/Ejecutivo.*OLIMPO/);
    expect(q('la ejecutiva')).not.toContain('Coordinador/a');
    expect(q('la de apellido rojas')).toContain('10 UF');
    expect(q('¿Y Campos?')).toContain('11 UF');
    expect(q('uf de patricia')).toContain('¿A quién');
    expect(q('la coordi')).toContain('33 UF');
    q('uf de patricia');
    expect(q('2')).toContain('10 UF');
  });
});
it('mantiene métrica y fecha tras aclarar y descarta opciones al cambiar de contexto',async()=>{
  const {ctx}=fixture();
  const chat=createConversation(async()=>null);
  expect(await chat.converse('entrvists de patrica del 09/12/2026',ctx)).toContain('¿A quién');
  const reply=await chat.converse('la segunda',ctx);
  expect(reply).toContain('09/12/2026');
  expect(reply).toContain('2 entrevistas');
  chat.ask('uf de patricia',ctx);
  expect(chat.ask('2',{...ctx,month:'2027-01'})).not.toContain('Rojas');
});
it('retiene la pregunta de última venta y permite responder con un apellido',()=>{
  const {report}=fixture();
  const chat=createReportChat();
  chat.ask('ultima vta de patricia',{report});
  expect(chat.ask('campos',{report})).toContain('02/12/2026');
  chat.ask('uf de patricia',{report});
  expect(chat.ask('2',{report:{...report,cut:'2026-12-18'}})).toContain('Cambió el corte');
});
