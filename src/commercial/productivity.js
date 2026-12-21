import { closingView, workspaceTeams, preserveClosings } from './closing.js';
import { sidebar } from './navigation.js';
import { sectionKeys } from './sections.js';
import { UNITS, cards, esc, options, showDay, table } from './model.js';
import { indicatorColumns, readProductivity, summarize } from './productivity-model.js';
import { officialSales } from './actuals.js';
import { carryRanking, monthName, rankedUf, readRanking } from './ranking.js';
import { charts, drawCharts } from './charts.js';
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
const integers=new Intl.NumberFormat('es-CL',{maximumFractionDigits:0});
const fmt=value=>value==null?'—':integers.format(value);
const pct=value=>value==null?'—':fmt(value)+' %';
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
  return `<p>${r.ranking?'Ranking al '+showDay(r.rankCut||r.cut)+' · ':''}Dotación y cero ventas de ${month(r.month)} al <b>${showDay(r.cut)}</b> · Productividad hasta ${month(r.prodMonth)} al <b>${showDay(r.prodCut)}</b></p>`;
}
const tr=values=>'<tr>'+values.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
async function consoleView(){
  const session=token;
  frame(`<div class="prod-form"><h2>Publicar productividad</h2>
    <p id="current">Consultando último corte…</p>
    <label>Fecha de corte del ranking (opcional)<input type="date" id="rankCut"></label>
    <label>Productividad y ranking (.xlsx)<input id="file" type="file" multiple accept=".xlsx" /></label>
    <small>Selecciona juntos el Excel de productividad con los filtros en Todos y el archivo de ranking. Para actualizar solo las UF y negocios, selecciona el ranking con «Ranking» en el nombre. Se aplicará al último corte.</small>
</div><div id="preview"></div>`,true);
  el('rankCut').onchange=()=>{preview=null;el('preview').replaceChildren();notify('Selecciona los archivos para verificar la nueva fecha.');};
  bind('file',async input=>{
    preview=null;
    el('preview').replaceChildren();
    const files=[...input.files];input.value='';
    if(!files.length)return;
    if(files.length>2||files.some(f=>!f.name.toLowerCase().endsWith('.xlsx')||f.size>32*1024*1024))throw Error('Elige hasta dos archivos .xlsx de máximo 32 MB cada uno.');
    const ranking=files.find(f=>/ranking/i.test(f.name)&&!/productividad/i.test(f.name));
    const file=files.find(f=>f!==ranking);
    if(files.length===2&&!ranking)throw Error('Incluye «Ranking» en el nombre del segundo archivo.');
    notify('Validando totales y coordinaciones…');
    const result=await rpc('list');
    const latest=Object.keys(result.versions).length?(await rpc('read',{scope:'Gerencia'})).report:null;
    const base=file?await readProductivity(await file.arrayBuffer()):latest;
    if(!base)throw Error('Selecciona el Excel de productividad junto con el ranking.');
    const existing=result.versions[base.cut]&&latest?.cut!==base.cut
      ?(await rpc('read',{scope:'Gerencia',cut:base.cut})).report:latest;
    if(ranking){
      base.rankCut=el('rankCut').value||base.rankCut||base.cut;
      if(base.rankCut<base.cut)throw Error('El ranking debe cubrir al menos el corte de productividad.');
    }
    const r=ranking?await readRanking(base,await ranking.arrayBuffer()):carryRanking(base,existing);
    if(latest)preserveClosings(r,latest);
    if(existing&&existing!==latest)preserveClosings(r,existing);
    if(token!==session)return;
    versions=result.versions;preview=r;
    const replace=versions[r.cut];
    el('preview').innerHTML=`<h2>Revisa antes de publicar</h2>${dates(r)}
      ${table(['Unidad','Ejecutivos','Cero venta','Negocios',...(r.ranking?.map(p=>monthName(p.month)+' · UF netas')||['UF dotación'])],
        [...Object.entries(r.units),['Santa Clara',Object.values(r.units).flat()]].map(([name,groups])=>{
          const m=summarize(groups);
          return tr([name,m.count,m.zeros,r.ranking?fmt(officialSales(groups,r.month)):m.sales,...(r.ranking?rankingCells(r,groups):[fmt(m.uf)])]);
        }).join(''))}
      ${rankNote(r,Object.values(r.units).flat())}
      <form id="publish" class="prod-form"><button class="primary">${replace?'Reemplazar corte':'Publicar para los equipos'}</button></form>`;
    notify('');
    bind('publish',async()=>{
      if(preview!==r||token!==session)return;
      if(replace&&!confirm('¿Reemplazar los datos publicados del '+showDay(r.cut)+' para las tres unidades?'))return;
      const saved=await rpc('publish',{report:r,version:replace});
      if(preview!==r)return;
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

const rankingCells=(r,groups)=>r.ranking?.map(p=>fmt(rankedUf(groups,p.month)))??[];
function rankNote(r,groups){
  if(!r.ranking)return '<p class="sc-foot">Sin ranking cargado. Las UF corresponden solo a ejecutivos de la dotación.</p>';
  return r.ranking.map(p=>{
    const difference=Math.round(100*(rankedUf(groups,p.month)-(rankedUf(groups,p.month,true)??0)))/100;
    return difference?`<p class="sc-foot"><b>${monthName(p.month)}</b> · Diferencia entre el total de unidades y los equipos visibles del ranking · ${fmt(difference)} UF. Se conserva el total de unidades.</p>`:'';
  }).join('');
}
function alertPill(label){
  const color=({Verde:'green',Amarilla:'yellow',Roja:'red'})[label]||'';
  return `<span class="sc-pill ${color}">${esc(label||'—')}</span>`;
}
const htmlRow=(cells,cls='')=>`<tr class="${cls}">${cells.map(v=>`<td>${v}</td>`).join('')}</tr>`;
const groupName=g=>`${esc(g.name)}<small>${esc([g.team,g.unit].filter(Boolean).join(' · '))}</small>`;
function groupTable(groups){
  const months=report.indicatorMonths??{activation:[report.month],teamSales:[report.prodMonth],average:[report.prodMonth]};
  const columns=indicatorColumns.map(spec=>({...spec,months:months[spec.key]}));
  const headCell=label=>`<th scope="col" rowspan="2">${esc(label)}</th>`;
  const totals=['Nuevos','Negocios','Cero ventas',...(report.ranking?.map(p=>monthName(p.month)+' · UF')||['UF dotación'])];
  const head=`<thead><tr>${['Coordinador','Dotación'].map(headCell).join('')}
    ${columns.map(c=>`<th scope="colgroup" colspan="${c.months.length}">${esc(c.label)}</th>`).join('')}
    ${totals.map(headCell).join('')}</tr>
    <tr>${columns.flatMap(c=>c.months.map(m=>`<th scope="col" title="${esc(month(m))}">${monthName(m).slice(0,3)}.</th>`)).join('')}</tr></thead>`;
  const rows=groups.map(g=>{
    const m=summarize([g]);
    const indicators=g.indicators??{activation:[m.activation==null?null:m.activation/100],teamSales:[null],average:[m.productivity]};
    const metrics=columns.flatMap(c=>c.months.map((_,i)=>{
      const value=indicators[c.key]?.[i];
      return c.percent&&value!=null?pct(value*100):fmt(value);
    }));
    const newcomers=m.people.some(p=>p.alert)?m.people.filter(p=>p.alert?.startsWith('Nuevo')).length:'—';
    return htmlRow([
      `<button class="sc-link" data-group="${g.index}">${groupName(g)}</button>`,m.count,
      ...metrics,newcomers,
      report.ranking?fmt(officialSales([g],report.month,true)):m.sales,m.zeros?`<button class="sc-link" data-zero-group="${g.index}">${m.zeros}</button>`:0,
      ...(report.ranking?.map(p=>fmt(g.rank?.[p.month]?.uf))||[fmt(m.uf)])]);
  }).join('');
  return `<div class="scroll" tabindex="0" aria-label="Indicadores de equipos">
    <table class="prod-indicators">${head}<tbody>${rows}</tbody></table></div>`;
}
function executiveTable(groups,query){
  const headings=(report.prodMonths||[report.prodMonth]).map(m=>monthName(m).slice(0,3)+'.');
  const rows=groups.map(g=>g.people.filter(p=>normalized(p.name+' '+g.name+' '+(g.team||'')).includes(query)).map(p=>htmlRow([
    `${esc(p.name)}<small>${esc(g.team||g.name)} · ${esc(g.unit)}</small>`,
    ...(p.series||[p.productivity]).map(v=>v==null?'n.a.':fmt(v)),pct(p.sauce==null?null:p.sauce*100),
    alertPill(p.alert),p.zero?'<b class="prod-zero">Sí</b>':'No',p.last?showDay(p.last):'Sin venta',
    p.last?fmt(p.days??(Date.parse(report.cut)-Date.parse(p.last))/86400000):'Sin venta',fmt(p.uf),esc(g.name)
  ])).join('')).join('');
  return rows?table(['Ejecutivo',...headings,'SAUCE','Alerta al cierre','Cero venta','Última venta válida','Días sin vender','UF del mes','Coordinador'],rows):'';
}
function zeroTable(groups,query){
  return [...new Set(groups.map(g=>g.unit))].map(unit=>{
    let n=0;
    const rows=groups.filter(g=>g.unit===unit).map(g=>{
      const people=g.people.filter(p=>p.zero&&normalized(p.name+' '+g.name+' '+(g.team||'')).includes(query));
      n+=people.length;
      return people.map((p,i)=>`<tr>${i===0?`<td rowspan="${people.length}">${groupName(g)}</td><td rowspan="${people.length}"><b class="prod-zero">${people.length}</b></td>`:''}
        <td>${esc(p.name)}</td><td>${p.last?showDay(p.last):'Sin venta'}</td><td>${fmt(p.days)}</td></tr>`).join('');
    }).join('');
    return n?`<h2>${esc(unit)} · ${esc(UNITS[unit])} · ${n} en cero</h2>${table(['Coordinador','Cero ventas','Ejecutivo','Última venta válida','Días sin vender'],rows)}`:'';
  }).join('');
}
function draw(selected,datesList){
  const units=Object.entries(report.units).filter(([key])=>!selected||key===selected);
  const groups=units.flatMap(([key,list])=>list.map(g=>({...g,unit:key}))).map((g,index)=>({...g,index}));
  const m=summarize(groups);
  const ranked=!!report.ranking;
  const modeNames={teams:'Equipos',...(ranked?{closing:'Metas y cierre'}:{}),people:'Ejecutivos',zero:'Cero ventas'};
  let choice=report.month,teams=[],loadGoals;
  function refreshGoals(){
    if(loadGoals)return;
    loadGoals=workspaceTeams(units.map(([u])=>u)).then(result=>{
      if(!container.isConnected)return;
      teams=result;
      filter();
    }).catch(()=>{
      if(container.isConnected)el('explain').textContent='No se pudieron actualizar las metas de los equipos. Vuelve a abrir Metas y cierre.';
      loadGoals=null;
    });
  }
  let mode='teams';
  frame(`<div class="toolbar"><label>Corte de ventas<select id="cut">${options(datesList.map(day=>[day,showDay(day)]),report.cut)}</select></label>
    ${manager?`<label>Unidad<select id="unit"><option value="">Santa Clara</option>${options(Object.keys(report.units),selected)}</select></label>`:''}</div>
    ${dates(report)}
    ${cards([['Ejecutivos',m.count],['Cero venta',m.zeros],...(ranked?[['Negocios reales',fmt(officialSales(groups,report.month))]]:[]),...(ranked?report.ranking.map(p=>[monthName(p.month)+' · UF netas',fmt(rankedUf(groups,p.month))]):[['Negocios',m.sales],['UF dotación',fmt(m.uf)]])])}
    ${rankNote(report,groups)}
    ${manager&&!selected?charts(units.map(([name,list])=>{
      const summary=summarize(list);
      return {name,...summary,sales:ranked?officialSales(list,report.month):summary.sales,uf:ranked?rankedUf(list,report.month):summary.uf};
    }),[['UF del mes','uf'],['Cero ventas','zeros'],['Negocios del mes','sales']],{wholeNumbers:true}):''}
    <nav class="sc-switch" aria-label="Vista de productividad">${Object.entries(modeNames).map(([id,label])=>`<button data-mode="${id}">${label}</button>`).join('')}</nav>
    <div class="toolbar">
    <label>Coordinador<select id="coord"><option value="">Todos</option>${options(groups.map(g=>[String(g.index),g.name+(g.team?' · '+g.team:'')]),'')}</select></label>
    <label>Buscar por nombre<input type="search" id="find" placeholder="Ejecutivo o coordinador"></label>
    </div><div class="sc-surface" id="groups"></div>
    <p class="sc-foot" id="explain"></p>`,true);
  const container=el('groups');
  function filter(){
    const q=normalized(el('find').value.trim());
    const list=groups.filter(g=>el('coord').value===''||String(g.index)===el('coord').value);
    const filtered=list.filter(g=>normalized([g.name,g.team,...g.people.map(p=>p.name)].join(' ')).includes(q));
    const html=mode==='closing'?closingView(report,filtered,teams,choice,true,fmt):mode==='zero'?zeroTable(list,q):mode==='people'?executiveTable(list,q):filtered.length?groupTable(filtered):'';
    el('groups').innerHTML=html||'<p>No hay coincidencias para este filtro.</p>';
    for(const b of root.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
    el('explain').textContent=mode==='closing'?'Los totales de unidad provienen del ranking. El detalle puede diferir si hubo cambios de dotación.':mode==='teams'?'Activación: vendedores con venta válida por dotación promedio. Ventas del equipo: ventas válidas por dotación promedio. Promedio: productividad individual de la dotación vigente, incluidos los ceros. — indica dato sin publicar.':
      mode==='people'?'La productividad corresponde a los cuatro meses indicados. «n.a.» indica un mes no aplicable. Las UF individuales corresponden a la dotación del Excel de productividad.':
      'Se muestran las personas clasificadas como cero venta en el corte seleccionado.';
  }
  for(const b of root.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;filter();if(mode==='closing'){loadGoals=null;refreshGoals();}};
  el('groups').onclick=e=>{
    const period=e.target.closest('[data-period]');
    if(period){choice=period.dataset.period;filter();return;}
    const b=e.target.closest('[data-group],[data-zero-group]');
    if(!b)return;
    mode=b.hasAttribute('data-group')?'people':'zero';
    el('coord').value=b.dataset.group??b.dataset.zeroGroup;
    el('find').value='';
    filter();
    root.querySelector('[data-mode][aria-pressed="true"]').scrollIntoView({block:'nearest'});
  };
  el('find').oninput=el('coord').onchange=filter;
  filter();drawCharts(root);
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
