import { labelWeek, monday, offsetDay, showDay, today, UNITS } from './model.js';
import { covers, currentMonth, monthOf } from './insights.js';
import { fold, normalizeQuery, words } from './chat-names.js';

export function operationsTopic(input){
  const q=normalizeQuery(input);
  if(/\b(donde|como se|como puedo|como hago)\b/.test(q)&&/\b(enviar|crear|agendar|guardar)\b/.test(q))return null;
  if(/\b(calendario|agenda|agendad[oa]s?)\b|\bmis planes\b|\b(tengo|tenemos) (?:programad[oa]|planificad[oa])/.test(q))return 'agenda';
  const report=/\b(reportes?|proyeccion(?:es)?|formularios?|respuestas?|informes?)\b/.test(q);
  const pending=/\b(no (?:me )?(?:ha[n]? |he )?(?:envi|mand|entreg|respond|subid)|falta(?:n)?|pendientes?|sin (?:enviar|respuesta|entreg)|quien (?:me )?(?:debe|envio|mando)|quienes (?:enviaron|mandaron|respondieron))/.test(q);
  return report&&pending?'forms':null;
}

const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const pendingStates=new Set(['No generado','Enlace generado','En edición','Devuelto','Revocado']);
function scope(q,ctx){
  const tokens=words(q);
  const unit=Object.entries(UNITS).find(([key,name])=>tokens.includes(fold(key))||words(name).some(n=>tokens.includes(n)))?.[0];
  return unit?ctx.teams.filter(t=>t.unit===unit):ctx.teams;
}

function dates(q,team,ctx,type){
  const now=ctx.today||today();
  const tokens=words(q);
  const named=months.findIndex(m=>tokens.includes(m));
  const previous=/pasad[oa]|anterior/.test(q);
  if(/\b(hoy|manana|ayer)\b/.test(q)){
    const day=offsetDay(now,tokens.includes('manana')?1:tokens.includes('ayer')?-1:0);
    return {start:day,end:day,label:showDay(day)};
  }
  const defaultMonth=type==='forms'&&!/\bsemana\b/.test(q)&&!ctx.week&&!ctx.range?ctx.month:null;
  if(/\bmes\b/.test(q)||named>=0||defaultMonth){
    const base=currentMonth(team,now);
    let month=named>=0?(tokens.find(t=>/^20\d\d$/.test(t))??base.slice(0,4))+'-'+String(named+1).padStart(2,'0'):defaultMonth||base;
    if(previous&&named<0)month=offsetDay(month+'-01',-1).slice(0,7);
    const custom=team.periods?.find(p=>p.month===month);
    const start=custom?.start??month+'-01';
    const end=custom?.end??offsetDay(new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,10),-1);
    return {start,end,label:labelWeek({start_date:start,end_date:end}),month};
  }
  if(type==='forms'&&!/\bsemana\b/.test(q)){
    const selected=team.weeks.find(w=>w.id===ctx.week||w.start_date+'/'+w.end_date===ctx.range);
    if(selected)return {start:selected.start_date,end:selected.end_date,label:labelWeek(selected)};
  }
  const start=offsetDay(monday(now),previous?-7:0);
  const end=offsetDay(start,6);
  return {start,end,label:labelWeek({start_date:start,end_date:end})};
}

export function operationsResponse(input,ctx,topic=operationsTopic(input)){
  if(!topic)return null;
  const q=normalizeQuery(input);
  const teams=scope(q,ctx);
  if(!teams.length)return 'La unidad solicitada queda fuera de esta vista.';
  return teams.map(team=>{
    const {start,end,label,month}=dates(q,team,ctx,topic);
    if(topic==='agenda'){
      const events=(team.meetings??[]).filter(e=>e.day>=start&&e.day<=end&&e.status!=='Cancelada')
        .sort((a,b)=>(a.day+(a.begins??'')).localeCompare(b.day+(b.begins??'')));
      const lines=events.map(e=>[showDay(e.day),e.begins&&e.ends?e.begins+'–'+e.ends:e.begins,e.title,
        team.roster.find(p=>p.id===e.coordinator)?.name,e.status].filter(Boolean).join(' · '));
      return [team.unit+' · Calendario · '+label,...(lines.length?lines:['Sin actividades agendadas para estas fechas.'])].join('\n');
    }
    const weeks=team.weeks.filter(w=>month?monthOf(team,w)===month:covers(w,start)||covers(w,end)||w.start_date>=start&&w.end_date<=end);
    const completed=/quien(?:es)? (?:me )?(?:envio|mando|enviaron|mandaron|respondieron)/.test(q);
    const open=completed?weeks:weeks.filter(w=>!w.closed);
    if(!open.length)return team.unit+' · '+label+'\n'+(weeks.length?'Las semanas de este período ya están cerradas.':'No hay una semana creada para estas fechas. Puedes crearla en Proyección semanal para preparar los formularios.');
    return [team.unit+' · '+(completed?'Formularios enviados':'Formularios pendientes'),...open.map(w=>{
      const forms=w.forms.filter(f=>completed?['Recibido','Aprobado'].includes(f.state):pendingStates.has(f.state));
      const names=forms.map(f=>f.name+' · '+(f.state==='No generado'?'enlace por preparar':f.state==='En edición'?'en borrador':f.state));
      const none=completed?'Aún no se reciben respuestas.':'Todos los formularios fueron enviados.';
      const received=w.forms.filter(f=>f.state==='Recibido').length;
      return [labelWeek(w)+(received&&!completed?' · por revisar '+received:''),...(names.length?names:[none])].join('\n');
    })].join('\n');
  }).join('\n\n');
}
