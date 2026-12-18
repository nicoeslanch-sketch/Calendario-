import { describe, it, expect } from 'vitest';
import { deviceMeaning, validMeaning } from '../src/commercial/language.js';
import { answer, createConversation, welcome } from '../src/commercial/chat.js';
import { indicators, latestTasks, suggestedWeek } from '../src/commercial/insights.js';
import { update } from '../src/commercial/public-workspace.js';

function fixture() {
  const roster=[{id:'c',name:'Mariela Lazo',status:'Activo'},{id:'e',name:'Andrés Díaz',parent:'c',status:'Activo'}];
  const data={unit:'MATRIX',roster,weeks:[],history:{},meetings:[],goals:{'2026-12:c':{target:100}},periods:[{month:'2026-12',start:'2026-12-06',end:'2027-01-04'}]};
  const week=update(data.unit,[],data,'new_week',{start:'2026-12-07',end:'2026-12-13',month:'2026-12',target:'40'});
  Object.assign(week.forms[0],{state:'Recibido',reported:[{day:'2026-12-09',executive:'e',real:4,plan:6,sales:1,ufReal:15.35}],projection:{'ufDay:2026-12-09':20.55}});
  return {data,week,ask:q=>answer(q,{teams:[data],month:'2026-12'})};
}
describe('Indicadores de operación',()=>{
  it('separa ajustes, ventas y respuestas de los ejecutivos',()=>{
    const {data}=fixture();
    expect(indicators(data,{month:'2026-12'})).toMatchObject({real:4,uf:20.55,target:100,closing:25,productivity:20.55});
    expect(indicators(data,{month:'2026-12',executive:'e'}).uf).toBe(15.35);
    expect(indicators(data,{confirmed:true})).toMatchObject({real:null,uf:20.55,closing:null});
    expect(indicators(data,{month:'2027-01'}).uf).toBeNull();
  });
  it('responde preguntas en español sin depender de signos o tildes',()=>{
    const {ask}=fixture();
    for(const q of ['cuantas uf llevamos','¿Cuántas UFs llevan?','uf de mauricio','?uf matrix','UF del mes','uf de mariela lazo','cuantas uf lleva Marila'])expect(ask(q),q).toContain('20,55 UF');
    expect(ask('entrevstas por coordnador')).toContain('Mariela Lazo · 4 entrevistas');
    expect(ask('entrevistas por ejecutivo')).toContain('Andrés Díaz · 4 entrevistas');
    expect(ask('cuantas UF lleva andres diaz')).toContain('15,35 UF');
    expect(ask('cómo envío el formulario')).toContain('Ver formulario');
    expect(ask('quien aun no ha enviado su formulario')).toContain('por revisar 1');
    expect(ask('quien falta por responder')).toContain('por revisar 1');
    expect(ask('indicadores')).toContain('25 %');
    expect(ask('UF de OLIMPO')).toContain('fuera');
    expect(ask('uf de Pepe')).not.toContain('20,55');
    expect(ask('?')).toContain('Puedes preguntar');
  });
  it('evita atribuir cifras a nombres ambiguos y distingue ventas faltantes',()=>{
    const {data,week,ask}=fixture();
    data.roster.push({id:'z',name:'Andrés Pérez',parent:'c',status:'Activo'});
    expect(ask('uf de andres')).toContain('Agrega nombre');
    delete week.forms[0].reported[0].sales;
    expect(indicators(data,{}).closing).toBeNull();
  });
  it('prepara semanas recortadas al mes y respeta una eliminación',()=>{
    const {data,week}=fixture();
    expect(suggestedWeek(data,'2027-01-04')).toMatchObject({start:'2027-01-04',end:'2027-01-04'});
    expect(suggestedWeek(data,'2026-12-09')).toBeUndefined();
    update(data.unit,[],data,'delete-week',{week:week.id});
    expect(suggestedWeek(data,'2026-12-09')).toBeUndefined();
  });
  it('archiva con aceptación explícita, conserva el original y evita solapamientos',()=>{
    const {data,week}=fixture();
    expect(()=>update(data.unit,[],data,'close',{week:week.id})).toThrow();
    update(data.unit,[],data,'close',{week:week.id,acceptReceived:'on'});
    const target={...data,history:{},weeks:[],goals:{},periods:[]};
    const transfer=()=>update(data.unit,[],target,'import-week',{source:data,id:week.id});
    transfer();
    expect(transfer).toThrow();
    expect(target.history[week.id][0].snapshot.forms[0].approved).toHaveLength(1);
    expect(target.weeks[0]).not.toBe(week);
    expect(target.goals['2026-12:c'].target).toBe(100);
  });
  it('cuenta solo el último estado de cada compromiso arrastrado',()=>{
    expect(latestTasks([{start_date:'2026-12-14',tasks:[{id:'b',origin:'a',status:'Completado'}]},
      {start_date:'2026-12-07',tasks:[{id:'a',status:'Pendiente'}]}])).toEqual([{id:'b',origin:'a',status:'Completado'}]);
  });
});

describe('Consultas de gerencia',()=>{
  it('permite desglosar en varios turnos y conserva mes y jefatura',()=>{
    const {data}=fixture();
    const other=fixture().data;
    other.unit='OLIMPO';
    const chat=createConversation();
    const ctx={teams:[data,other],month:'2027-01'};
    expect(chat.ask('cuantas uf lleva mauricio en diciembre 2026?',ctx)).toContain('20,55 UF');
    expect(chat.ask('y por coordinador',ctx)).toContain('Mariela Lazo · 20,55 UF');
    const detail=chat.ask('¿Y por ejecutivo?',ctx);
    expect(detail).toContain('Andrés Díaz · 15,35 UF');
    expect(detail).not.toContain('OLIMPO');
    expect(chat.ask('y por dia',ctx)).toContain('09/12/2026');
    expect(chat.ask('y en enero 2027',ctx)).toContain('Sin registros');
    expect(chat.ask('y por ejecutivo',{...ctx,month:'2026-12'})).not.toContain('15,35 UF');
  });
  it('desambigua el nombre sin pedir que se repita el indicador',()=>{
    const {data}=fixture();
    data.roster.push({id:'z',name:'Andrés Pérez',parent:'c',status:'Activo'});
    const chat=createConversation(),ctx={teams:[data],month:'2026-12'};
    expect(chat.ask('uf de andres',ctx)).toContain('Agrega nombre');
    expect(chat.ask('diaz',ctx)).toContain('15,35 UF');
    expect(chat.ask('y en olimpo',ctx)).toContain('fuera');
    chat.reset();
    expect(chat.ask('y por ejecutivo',ctx)).not.toContain('15,35 UF');
  });
  it('ordena cifras reales y no convierte faltantes en cero',()=>{
    const {data}=fixture();
    const other=fixture().data;
    other.unit='OLIMPO';
    other.weeks[0].forms[0].projection.ufReal=30;
    const ctx={teams:[data,other],month:'2026-12'};
    expect(answer('qué jefe lleva más UF',ctx)).toContain('1. Manuel Olmedo · OLIMPO · 30 UF');
    expect(answer('ranking de entrevistas por coordinador',ctx)).toContain('1. Mariela Lazo · MATRIX · 4 entrevistas');
    expect(answer('entrevistas del 31/02/2026',ctx)).toContain('Revisa la fecha');
    expect(answer('uf por dia',ctx)).toContain('09/12/2026 · 20,55 UF');
    expect(answer('¿quién es el gerente?',ctx)).toContain('Gabriel De Luca');
  });
});

describe('Lenguaje natural',()=>{
  it('acepta frases coloquiales y conserva referentes sin repetir nombres',()=>{
    const {data,ask}=fixture();
    const chat=createConversation(),ctx={teams:[data],month:'2026-12'};
    expect(ask('Oye, ¿me puedes contar cómo le está yendo a la gente de Mauricio?')).toContain('20,55 UF');
    expect(ask('¿A quién tengo que insistirle para que mande sus datos?')).toContain('por revisar 1');
    expect(ask('qué tan lejos estamos de cumplir lo que nos propusimos')).toContain('faltan 79,45 UF');
    expect(ask('¿Con cuántas personas hablaron?')).toContain('4 entrevistas');
    expect(ask('me das una mano, no sé cómo sacar la planilla con mis vendedores')).toContain('Descargar dotación');
    expect(ask('¿cómo mando esto a los coordinadores para que lo rellenen?')).toContain('Ver formulario');
    expect(chat.ask('¿Qué tal va Mariela?',ctx)).toContain('Mariela Lazo');
    expect(chat.ask('¿cuánto le falta para alcanzar su meta?',ctx)).toContain('Mariela Lazo');
    expect(chat.ask('y sus entrevistas?',ctx)).toContain('4 entrevistas');
  });
  it('pide aclaración cuando no se ha especificado cómo comparar',()=>{
    const {data}=fixture();
    const chat=createConversation(),ctx={teams:[data],month:'2026-12'};
    expect(chat.ask('Quién va más atrás?',ctx)).toContain('Qué quieres comparar');
    expect(chat.ask('en entrevistas',ctx)).toContain('De menor a mayor');
  });
  it('usa solo la intención del modelo disponible y calcula con los datos de la vista',async()=>{
    const {data}=fixture();
    const ctx={teams:[data],month:'2026-12'};
    const intent={intent:'interview',when:'month',group:'executive',guide:'none',order:'none'};
    let destroyed=false;
    const api={availability:async()=> 'available',create:async()=>({
      prompt:async message=>{
        expect(message).not.toContain('Mariela');
        return JSON.stringify(intent);
      },
      destroy(){destroyed=true;},
    })};
    const chat=createConversation((q,last)=>deviceMeaning(q,last,api));
    expect(await chat.converse('Pásame las charlas que tuvieron los muchachos',ctx)).toContain('Andrés Díaz · 4 entrevistas');
    expect(destroyed).toBe(true);
    expect(validMeaning({...intent,uf:500})).toBeNull();
    expect(validMeaning({...intent,group:'otra-unidad'})).toBeNull();
    expect(await deviceMeaning('hola',null,{availability:async()=>'downloadable'})).toBeNull();
    expect(await deviceMeaning('hola',null,{availability:async()=>{throw Error();}})).toBeNull();
  });
});

describe('Atención según el perfil comercial',()=>{
  it('saluda por el nombre de cada perfil y ofrece consultas válidas',()=>{
    const {ask}=fixture();
    for(const [scope,name] of Object.entries({Gerencia:'Gabriel',MATRIX:'Mauricio',OLIMPO:'Manuel',PIONEROS:'Rodolfo'})){
      const {title,questions}=welcome(scope);
      expect(title).toBe('¡Hola, '+name+'! ¿Qué necesitas?');
      expect(questions).toHaveLength(5);
      for(const q of questions)expect(ask(q),q).not.toMatch(/No tengo claro|No pude identificar|Qué quieres comparar|Qué quieres desglosar|Puedes preguntar como/);
    }
    expect(ask(welcome('MATRIX').questions[1])).toContain('faltan 79,45 UF');
    expect(ask(welcome('MATRIX').questions[2])).toContain('por revisar 1');
    expect(ask(welcome('MATRIX').questions[3])).toContain('Andrés Díaz · 4 entrevistas');
    expect(ask(welcome('Gerencia').questions[2])).toContain('25 %');
  });
  it('detalla vencimientos y responsables sin reabrir tareas completadas',()=>{
    const {week,data}=fixture();
    week.tasks=[{id:'a',title:'Seguimiento',coordinator:'c',due:'2000-01-03',status:'Pendiente'},
      {id:'b',title:'Editar agenda',coordinator:'c',due:'2000-01-01',status:'Completado'},
      {id:'c',title:'Verificar visitas',coordinator:'c',due:'2099-01-01',status:'En progreso'}];
    const chat=createConversation(),ctx={teams:[data],month:'2026-12'};
    expect(chat.ask('¿Qué tareas me quedan pendientes?',ctx)).toContain('Verificar visitas');
    const reply=chat.ask('¿Y las vencidas?',ctx);
    expect(reply).toContain('Mariela Lazo · Seguimiento · 03/01/2000');
    expect(reply).not.toMatch(/Editar agenda|Verificar visitas/);
  });
  it('mantiene el desglose cuando se aclara el indicador',()=>{
    const {data}=fixture();
    const chat=createConversation(),ctx={teams:[data],month:'2026-12'};
    expect(chat.ask('por ejecutivo',ctx)).toContain('Qué quieres desglosar');
    expect(chat.ask('Ventas',ctx)).toContain('Andrés Díaz · 1 venta');
  });
});
