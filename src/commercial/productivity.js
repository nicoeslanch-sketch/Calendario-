import { sidebar } from './navigation.js';
import { sectionKeys } from './sections.js';
import { UNITS, cards, esc, fmt, options, showDay, table } from './model.js';
import { pct } from './insights.js';
import { readProductivity, summarize } from './productivity-model.js';
import { charts } from './charts.js';
import { mountChat } from './chat.js';
import './commercial.css';
import './team.css';

const root=document.querySelector('#app'),params=new URLSearchParams(location.search);
const admin=params.has('administracion'),scope=params.get('productividad');
const manager=scope==='Gerencia';
const back=admin?'/?inicio':manager?'/?gerencia':'/?unidad='+encodeURIComponent(scope)+'&publico=1';
const title=admin?'Administración':(manager?'Productividad · Santa Clara':'Productividad y 0 ventas');

document.body.classList.add('commercial');
document.title=title+' · Santa Clara';
let token='',versions={},preview,report,expiry,chat;
const el=id=>document.getElementById(id);
const normalized=value=>value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const month=period=>new Date(period+'-01T12:00:00Z').toLocaleDateString('es-CL',{month:'long',year:'numeric',timeZone:'UTC'});
const errors={denied:'Acceso denegado. Revisa tus datos o vuelve a entrar.',wait:'Espera cinco minutos antes de volver a intentar.',email:'Usa un correo de Gerencia distinto al de las jefaturas y Administración.',invalid:'El informe no tiene el formato esperado.',conflict:'Este corte cambió. Vuelve a elegir el archivo para revisar la nueva versión.'};
async function rpc(action,data={}){
  const response=await fetch(new URL('/rest/v1/rpc/pdr_productivity',import.meta.env.VITE_SUPABASE_URL),{
    method:'POST',headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({p_action:action,p_data:token?{...data,token}:data}),signal:AbortSignal.timeout(30000),
  });
  const result=response.ok?await response.json():null;
  if(!result)throw Error('No se pudo conectar. Verifica tu conexión e intenta nuevamente.');
  if(result.error)throw Object.assign(Error(errors[result.error]||errors.denied),{code:result.error});
  return result;
}
function frame(content,exit=false){
  const team=!admin&&!manager;
  root.innerHTML=`${team?'<div class="layout">'+sidebar({unit:scope,data:{},publicAccess:true,tab:6}):''}<main class="management prod-sheet"><header class="page-context"><a href="${back}">← ${admin?'Perfiles':manager?'Gerencia':esc(scope)}</a><span>${manager?'Gabriel De Luca · Gerencia':'Santa Clara'}</span>
  ${exit&&admin?'<button id="exit">Cerrar sesión</button>':''}</header>
  <div class="page-title"><h1>${esc(title)}</h1></div>
  ${content}<p class="prod-message" role="status" id="notice"></p></main>${team?'</div>':''}`;
  if(team){
    const go=index=>{if(sectionKeys[index])location.assign(back+'&seccion='+sectionKeys[index]);};
    root.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>go(button.dataset.tab));
    el('commercial-section').onchange=e=>go(e.target.value);
  }
  if(exit&&admin)el('exit').onclick=async()=>{
    const session=token;
    login();
    await rpc('logout',{token:session}).catch(()=>{});
  };
}
function notify(message,error=false){
  el('notice').classList.toggle('error',error);
  el('notice').textContent=message;
}
function bind(id,fn,event='submit'){
  el(id).addEventListener(event,async e=>{
    e.preventDefault();
    const element=e.currentTarget;
    const controls=[...element.querySelectorAll('button,input'),element];
    controls.forEach(item=>item.disabled=true);
    notify('');
    try{await fn(element);}
    catch(err){
      if(admin&&err.code==='denied'&&token)login();
      notify(err.message,true);
    }finally{controls.forEach(item=>item.disabled=false);}
  });
}
function login(){
  token='';preview=null;versions={};clearTimeout(expiry);
  frame(`<form class="prod-form" id="login"><h2>Nicolás Albornoz</h2><p>Publica el Excel de productividad para las tres jefaturas y Gerencia.</p>
    <label>Contraseña<input type="password" autocomplete="current-password" maxlength="72" required></label>
    <button class="primary">Entrar como administrador</button></form>`);
  bind('login',async form=>{
    const input=form.querySelector('input');
    const pending=rpc('login',{password:input.value});
    input.value='';
    const result=await pending;
    token=result.token;
    expiry=setTimeout(()=>{login();notify('Tu sesión terminó. Ingresa nuevamente.');},30*60000);
    await consoleView();
  });
}
function dates(r){
  return `<p>Ventas y UF de ${month(r.month)} al <b>${showDay(r.cut)}</b> · Productividad de ${month(r.prodMonth)} al <b>${showDay(r.prodCut)}</b></p>`;
}
const tr=values=>'<tr>'+values.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
async function consoleView(){
  const session=token;
  frame(`<div class="prod-form"><h2>Publicar productividad</h2>
    <p id="current">Consultando último corte…</p>
    <label>Archivo de Santa Clara (.xlsx)<input id="file" type="file" accept=".xlsx" /></label>
    <small>Guarda el Excel recalculado con los filtros en Todos. Solo se envían los indicadores y nombres necesarios al publicar.</small>
</div><div id="preview"></div>`,true);
  bind('file',async input=>{
    preview=null;
    el('preview').replaceChildren();
    const file=input.files[0];input.value='';
    if(!file)return;
    if(!/\.xlsx$/i.test(file.name)||file.size>24*1024*1024)throw Error('Elige una planilla .xlsx de hasta 24 MB.');
    notify('Validando totales y coordinaciones…');
    const r=await readProductivity(await file.arrayBuffer());
    const result=await rpc('list');
    if(token!==session)return;
    versions=result.versions;preview=r;
    const replace=versions[r.cut];
    el('preview').innerHTML=`<h2>Revisa antes de publicar</h2>${dates(r)}
      ${table(['Unidad','Ejecutivos','Cero venta','Negocios','UF','Productividad','Activación'],
        [...Object.entries(r.units),['Santa Clara',Object.values(r.units).flat()]].map(([name,groups])=>{
          const m=summarize(groups);
          return tr([name,m.count,m.zeros,m.sales,fmt(m.uf),fmt(m.productivity),pct(m.activation)]);
        }).join(''))}
      <form id="publish" class="prod-form"><button class="primary">${replace?'Reemplazar corte':'Publicar para los equipos'}</button></form>`;
    notify('');
    bind('publish',async()=>{
      if(!preview||token!==session)return;
      if(replace&&!confirm('¿Reemplazar los datos publicados del '+showDay(r.cut)+' para las tres unidades?'))return;
      const saved=await rpc('publish',{report:preview,version:replace});
      if(token!==session)return;
      versions[r.cut]=saved.version;
      preview=null;
      el('preview').replaceChildren();
      update();
      notify('Corte del '+showDay(r.cut)+' publicado para las tres unidades.');
    });
  },'change');
  function update(){
    const latest=Object.keys(versions).sort().at(-1);
    el('current').textContent=latest?'Último corte publicado · '+showDay(latest):'Aún no hay cortes publicados.';
  }
  const result=await rpc('list');
  if(session===token){versions=result.versions;update();}
}

function draw(selected,datesList){
  const units=Object.entries(report.units).filter(([key])=>!selected||key===selected);
  const groups=units.flatMap(([key,list])=>list.map(g=>({...g,unit:key})));
  const m=summarize(groups);
  frame(`<div class="toolbar"><label>Corte de ventas<select id="cut">${options(datesList.map(day=>[day,showDay(day)]),report.cut)}</select></label>
    ${manager?`<label>Unidad<select id="unit"><option value="">Santa Clara</option>${options(Object.keys(report.units),selected)}</select></label>`:''}</div>
    ${dates(report)}
    ${cards([['Ejecutivos',m.count],['Cero venta',m.zeros],['Negocios',m.sales],['UF del mes',fmt(m.uf)],['Productividad',fmt(m.productivity)],['Activación',pct(m.activation)]])}
    <small>Fuente · Excel de productividad. La activación divide los vendedores con venta al corte por la dotación promedio. Cero venta sigue la clasificación de la planilla.</small>
    ${manager&&!selected?charts(units.map(([name,list])=>({name,...summarize(list)})),[['UF del mes','uf'],['Cero venta','zeros'],['Activación','activation','%']]):''}
    <h2>Detalle por coordinador</h2>
    <div class="toolbar"><label>Buscar por nombre<input type="search" id="find" placeholder="Ejecutivo o coordinador"></label>
    <label><input type="checkbox" id="zero"> Solo cero venta</label></div><div id="groups"></div>`,true);
  function filter(){
    const q=normalized(el('find').value.trim()),zero=el('zero').checked;
    let count=0;
    const items=groups.map(g=>{
      const people=g.people.filter(p=>(!zero||p.zero)&&normalized(g.name+' '+p.name).includes(q));
      if(!people.length)return '';
      count+=people.length;
      const a=summarize([g]);
      return `<details class="group" ${q||zero?'open':''}><summary>${manager?esc(g.unit)+' · ':''}${esc(g.name)} · ${people.length} de ${a.count} visibles
        <br><small>Equipo completo · ${a.zeros} en cero · ${fmt(a.uf)} UF · Productividad ${fmt(a.productivity)} · Activación ${pct(a.activation)}</small></summary>
        ${table(['Ejecutivo','Estado','Última venta válida','Negocios','UF','Productividad','3 meses','6 meses','12 meses'],people.map(p=>
          tr([p.name,p.zero?'Cero venta':'Ventas',p.last?showDay(p.last):'Sin venta',p.sales,fmt(p.uf),fmt(p.productivity),fmt(p.p3),fmt(p.p6),fmt(p.p12)])).join(''))}</details>`;
    }).join('');
    el('groups').innerHTML=`<p>${count} de ${m.count} ejecutivos</p>`+items;
  }
  el('find').oninput=el('zero').onchange=filter;
  filter();
  if(manager)el('unit').onchange=e=>draw(e.target.value,datesList);
  bind('cut',async input=>{await read(input.value,selected);},'change');
  chat?.remove();
  chat=mountChat(async()=>({report,selected}),scope,true);
}
function clearReport(){
  chat?.remove();report=null;
}
let request=0;
async function read(cut,selected=''){
  const id=++request;
  clearReport();
  frame('Consultando productividad…',true);
  try{
    const result=await rpc('read',{scope,cut});
    if(request!==id)return;
    report=result.report;
    if(report)draw(selected,result.dates);
    else frame('<p>Aún no hay informes publicados. Nicolás puede cargar el archivo desde Administración.</p>',true);
  }catch{
    if(id!==request)return;
    frame('<p>No se pudo cargar el informe. <a href="">Volver a intentar</a></p>',true);
  }
}
async function start(){
  if(admin)return login();
  if(!manager&&!Object.hasOwn(UNITS,scope)){location.replace('/?inicio');return;}
  await read();
}
start();
