import { updateCommittee } from './committee.js';
import { createClient } from '@supabase/supabase-js';
import {
  UNITS,
  GROUPS,
  metrics,
  esc,
  fmt,
  today,
  isoDay,
  offsetDay,
  monday,
  showDay,
  labelWeek,
  approved,
  totals,
  projectionTotals,
  statusLabel,
  field,
  select,
  area,
  action,
  table,
  empty,
} from './model.js';
import { drawCharts } from './charts.js';
import { view, tr, roster } from './views.js';
import { sectionKeys } from './sections.js';
import { editor } from './editor.js';
import { belongsToPeriod, openPublicWorkspace } from './public-workspace.js';
import { reportComposer } from './weekly-mail.js';
import { updateProjection } from './projection.js';
import { updateDailyUf } from './uf-daily-view.js';
import './commercial.css';
import './team.css';
import { covers, currentMonth, latestTasks, meetingBrief, pendingTask } from './insights.js';
import { mountChat } from './chat.js';
import { readTeam } from './public-workspace.js';

const root = document.querySelector('#app'),
  params = new URLSearchParams(location.search);
const configUrl = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const token = params.has('formulario') ? location.hash.slice(1) : '';
const unit = params.get('unidad') || sessionStorage.getItem('pdr-selected-unit');
const periodKey = 'pdr-commercial-period:' + unit;
const rememberedPeriod = params.get('publico') === '1' || params.get('demo') === '1' ? sessionStorage.getItem(periodKey) || '' : '';
const s = {
  unit: Object.hasOwn(UNITS, unit) ? unit : 'OLIMPO',
  publicAccess: params.get('publico') === '1' || params.get('demo') === '1',
  data: null,
  week: null,
  day: today(),
  mode: 'Mes',
  tab: Math.max(0,sectionKeys.indexOf(params.get('seccion'))),
  projectionSection: 'summary',
  search: '',
  rosterFilter: 'active',
  rosterOpen: new Set(),
  selected: new Set(),
  from: '',
  to: '',
  projectionChanges: {},
  goalMonth: rememberedPeriod || today().slice(0, 7),
  period: rememberedPeriod,
  monthlyGoals: [],
};
const drafts = new Map();
const sharedForms = new Map();
const client =
  !s.publicAccess && configUrl && key
    ? createClient(configUrl, key, {
        auth: {
          persistSession: !params.has('formulario'),
          storage: sessionStorage,
          storageKey: 'pdr-commercial-session',
          detectSessionInUrl: !params.has('formulario'),
          autoRefreshToken: true,
        },
      })
    : null;
let publicWorkspace;
let draftTimer, draftSync;
const savedFormDrafts = new Set(['event','member','period','new_week','minute','task','status','monthly-goal']);
function formDraftKey(form) {
  const name = form.dataset.form;
  if (!savedFormDrafts.has(name)) return;
  if (name === 'monthly-goal') return `goal:${s.goalMonth}:${form.elements.coordinator.value}`;
  if (name === 'minute') return 'minute:' + s.week.id;
  if (name === 'new_week') return 'new-week:' + s.period;
  return name + ':' + (form.elements.id?.value || form.elements.minute?.value || 'new');
}
function draftReceipt(key) {
  return key && publicWorkspace ? publicWorkspace.draftReceipt(key) : undefined;
}
function writeDraft(key, field, value) {
  if (!publicWorkspace || !key) return;
  publicWorkspace.queue.change(key, field, value);
  const label = root.querySelector('[data-sync-state]');
  if (label) label.textContent = 'Guardando borrador…';
  scheduleDraftSync();
}
function scheduleDraftSync() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    if (!publicWorkspace?.queue.dirty) return;
    if (busy || draftSync) { scheduleDraftSync(); return; }
    draftSync = publicWorkspace.flushDrafts().then(() => {
      const label = root.querySelector('[data-sync-state]');
      if (label) label.textContent = publicWorkspace.queue.dirty ? 'Guardando borrador…' : 'Borrador sincronizado';
    }).catch(() => {
      const label = root.querySelector('[data-sync-state]');
      if (label) label.textContent = 'Borrador en este dispositivo · pendiente de sincronizar';
      if (navigator.onLine) setTimeout(() => { if (publicWorkspace.queue.dirty) scheduleDraftSync(); }, 15000);
    }).finally(() => { draftSync = null; });
  }, 650);
}
function restoreFormDraft(form) {
  const receipt = draftReceipt(formDraftKey(form));
  for (const [name, entry] of Object.entries(receipt?.fields ?? {})) {
    if (name === 'tasks') {
      form.querySelector('#minute-tasks').innerHTML = entry.value.map(minuteTask).join('');
      continue;
    }
    const el = form.elements.namedItem(name);
    if (el && el.type !== 'hidden') el.value = entry.value ?? '';
  }
}
function readMinuteTasks(form) {
  return [...form.querySelectorAll('.minute-task')].map(row => Object.fromEntries(
    [...row.querySelectorAll('input,select')].map(field => [field.name.replace(/^task_/,''),field.value]),
  ));
}
function minuteTask(task = {}) {
  return `<fieldset class="minute-task"><legend>${task.origin?'Pendiente anterior':'Compromiso'}</legend>${task.origin?`<input type="hidden" name="task_origin" value="${esc(task.origin)}">`:''}<div class="fields">${field('task_title','Compromiso','text',task.title,'required minlength="2" maxlength="500"')}
    ${select('task_coordinator','Responsable',task.coordinator===''?[['','Reasignar…'],...weekForms()]:weekForms(),task.coordinator ?? '', 'required')}${field('task_due','Plazo','date',task.due ?? s.week.end_date,'required')}
    ${select('task_priority','Prioridad',['Baja','Media','Alta','Urgente'],task.priority ?? 'Media')}</div>${action('minute-remove-task','Quitar compromiso')}</fieldset>`;
}
async function publicRpc(name, args) {
  if (!configUrl || !key) throw Error('El espacio comercial público no está configurado.');
  const response = await fetch(new URL('/rest/v1/rpc/' + name, configUrl), {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.message ?? 'No se pudo conectar con el espacio comercial.');
  return data;
}
const brand = '<div class="loginLogo"><img src="/icons/parque-del-recuerdo.png" alt=""><strong>Parque del Recuerdo</strong></div>';
const modal = document.createElement('dialog');
document.body.append(modal);
let cleanup = () => {},
  busy = false;
function notify(message, error = false) {
  const el = document.createElement('p');
  el.className = 'feedback ' + (error ? 'error' : '');
  el.role = error ? 'alert' : 'status';
  el.textContent = message;
  (modal.open ? modal : document.querySelector('#toast-region')).append(el);
  setTimeout(() => el.remove(), 8500);
}
function pop(title, content) {
  cleanup();
  cleanup = () => {};
  modal.innerHTML = `<div class="dialogTitle"><h2>${esc(title)}</h2><button type="button" data-dismiss aria-label="Cerrar">×</button></div>${content}`;
  modal.querySelectorAll('form[data-form]').forEach(restoreFormDraft);
  if (!modal.open) modal.showModal();
}
modal.addEventListener('close', () => {
  if (modal.open) return;
  cleanup();
  cleanup = () => {};
  modal.innerHTML = '';
});
const form = (name, fields, submit = 'Guardar') =>
  `<form data-form="${name}" class="fields">${fields}<div class="wide actions"><button type="button" data-dismiss>Cancelar</button><button class="primary">${esc(submit)}</button></div></form>`;
async function rpc(name, args) {
  if (!client) throw new Error('Falta configurar la conexión a Supabase.');
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
const call = (action, data = {}, receipt) => publicWorkspace
  ? publicWorkspace.request(action, data, receipt)
  : rpc('pdr_commercial', { p_unit: s.unit, p_action: action, p_data: data });
const callUf = (action, data = {}, receipt) => publicWorkspace
  ? publicWorkspace.request(action, data, receipt)
  : rpc('pdr_commercial_uf', { p_unit: s.unit, p_action: action, p_data: data });
const callGoals = (action, data = {}, receipt) => publicWorkspace
  ? publicWorkspace.request(action === 'load' ? 'monthly_goals' : 'save_goal', data, receipt)
  : rpc('pdr_commercial_goals', { p_unit: s.unit, p_action: action, p_data: data });
const capture = (action, data = {}) =>
  s.publicAccess ? publicRpc('pdr_commercial_public_form', { p_token: token, p_action: action, p_data: data })
    : rpc('pdr_commercial_form', { p_token: token, p_action: action, p_data: data });
const render = () => {
  s.projectionChanges = Object.fromEntries(
    [...(drafts.get(s.week?.id) ?? [])].map(([id, change]) => [id, change.cells]),
  );
  s.pendingRanking=false;
  root.innerHTML = view(s);
  drawCharts(root);
  if([2,3].includes(s.tab)&&s.officialUnit!==s.unit)loadOfficial();
  root.querySelectorAll('[data-form="monthly-goal"]').forEach(restoreFormDraft);
};
async function loadOfficial(){
  const unit=s.unit;
  if(!unit||s.officialLoading)return;
  s.officialLoading=true;
  try{
    const {report}=await publicRpc('pdr_productivity',{p_action:'read',p_data:{scope:unit}});
    if(unit!==s.unit)return;
    const changed=s.officialUnit!==unit||JSON.stringify(s.official)!==JSON.stringify(report);
    s.officialUnit=unit;s.official=report;
    if([2,3].includes(s.tab)&&changed){
      if(s.tab===2&&root.contains(document.activeElement)&&document.activeElement.matches('input,textarea,select')){
        s.pendingRanking=true;
      }else render();
    }
  }catch{ /* La vista semanal sigue disponible sin el ranking. */ }
  finally{s.officialLoading=false;}
}
root.addEventListener('focusout',()=>{
  if(s.pendingRanking)setTimeout(()=>{
    if(s.pendingRanking&&s.tab===2&&!document.activeElement?.matches('input,textarea,select'))render();
  },0);
});
setInterval(()=>{if([2,3].includes(s.tab)&&!document.hidden)loadOfficial();},90000);
const projectionKey = () => 'projection:' + s.week?.id;
function restoreProjectionDraft() {
  if (!publicWorkspace || !s.week || s.week.closed) return;
  const draft = new Map();
  for (const [field, entry] of Object.entries(draftReceipt(projectionKey()).fields)) {
    if (entry.value === null) continue;
    const [id, key] = field.split('|');
    const form = wf(id);
    if (!form || String(form.projection?.[key] ?? '') === entry.value.input) continue;
    if (!draft.has(id)) draft.set(id, { id, version:form.version, cells:{} });
    draft.get(id).cells[key] = entry.value.input;
  }
  if (draft.size) drafts.set(s.week.id, draft);
  else drafts.delete(s.week.id);
}
function showProjectionSection(id) {
  s.projectionSection = id;
  for (const button of root.querySelectorAll('[data-projection-section]')) {
    button.setAttribute('aria-pressed', String(button.dataset.projectionSection === id));
  }
  for (const pane of root.querySelectorAll('[data-projection-pane]')) {
    pane.hidden = pane.dataset.projectionPane !== id;
  }
}
async function saveProjection() {
  const draft = drafts.get(s.week?.id);
  const forms = [...root.querySelectorAll('[data-form=projection]')];
  const invalid = forms.find(form => !form.checkValidity());
  if (invalid) {
    showProjectionSection(invalid.closest('[data-projection-pane]').dataset.projectionPane);
    invalid.reportValidity();
    throw Error('Revisa los valores de la proyección.');
  }
  if (!draft?.size) return;
  for (const form of forms) form.inert = true;
  try {
    const changes = [...draft.values()];
    const receipt = draftReceipt(projectionKey());
    if (receipt && changes.some(({ id,cells }) => Object.keys(cells).some(key => {
      const edit = receipt.fields[id+'|'+key]?.value;
      return edit && String(wf(id).projection?.[key] ?? '') !== edit.base;
    }))) throw Error('Otro dispositivo guardó una cifra en la misma celda. Revisa y vuelve a ingresar ese valor para confirmarlo.');
    const hasDaily = changes.some(({ cells }) => Object.keys(cells).some(key => key.startsWith('ufDay:')));
    if (hasDaily) await callUf('save', { week: s.week.id, changes }, receipt);
    else await call('projection', { week: s.week.id, changes }, receipt);
    drafts.delete(s.week.id);
    await refresh();
  } finally {
    for (const form of forms) form.inert = false;
  }
}
async function refresh(weekId = s.week?.id) {
  if (publicWorkspace) {
    await publicWorkspace.sync();
    if (!s.data || s.prepareMonth || s.preparedOn!==today()) {
      s.prepareMonth=false;
      await publicWorkspace.prepare();
      s.preparedOn=today();
    }
    s.team=publicWorkspace.snapshot();
    s.legacy=publicWorkspace.legacy;
    s.hasLegacy=publicWorkspace.hasLegacy;
    if (!s.data) {
      const month=params.get('mes') || currentMonth(s.team);
      s.period=s.legacy?'':s.team.periods.find(p=>p.month===month)?.month || '';
      s.goalMonth=s.period || today().slice(0,7);
    }
  }
  const [data, reports, goals] = await Promise.all([
    call('load'),
    s.tab === 5 ? callUf('report_index') : null,
    s.tab === 2 ? callGoals('load', { month:s.goalMonth }) : [],
  ]);
  const period = data.periods?.find(p => p.month === s.period);
  if (!period) s.period = '';
  if (period && s.tab>=2) data.weeks = data.weeks.filter(w => belongsToPeriod(w, period));
  const id = data.weeks.find((w) => w.id === weekId)?.id || data.weeks.find(w=>covers(w,today()))?.id || data.weeks[0]?.id;
  const week = id ? await call('week', { week: id }) : null;
  s.data = data;
  s.reports = new Map((reports ?? []).map((report) => [report.id,report]));
  s.week = week;
  restoreProjectionDraft();
  if (!week && ['daily', 'forms'].includes(s.projectionSection)) s.projectionSection = 'summary';
  s.monthlyGoals = goals;
  render();
}
function login() {
  const section = s.tab === 1 ? '&amp;seccion=dotacion' : '';
  root.innerHTML = `<main class="access">${brand}<small>Santa Clara · Workspace Comercial</small><h1>${s.tab === 1 ? 'Mi dotación – ' : ''}${esc(s.unit)}</h1><p>Acceso de ${esc(UNITS[s.unit])} y administración autorizada.</p>
   <form data-form="login" class="fields">${field('email', 'Correo de trabajo', 'email', '', 'required autocomplete="email"')}
   <button class="primary" name="method" value="email">Recibir enlace por correo</button>
   <details><summary>Ya tengo contraseña</summary>${field('password', 'Contraseña', 'password', '', 'autocomplete="current-password"')}
   <button name="method" value="password">Entrar</button></details></form>
   <div class="actions"><a href="/?unidad=${esc(s.unit)}&amp;publico=1${section}">Abrir espacio público</a><a href="/?inicio">Volver a los perfiles</a></div></main>`;
}
function coords(list = s.data.roster) {
  return list.filter((m) => !m.parent && !['Inactivo','Finiquitado'].includes(m.status)).map((m) => [m.id, m.name]);
}
async function changeExecutive({ id, from, parent }, remove = false) {
  const { roster } = await call('load');
  const member = roster.find((m) => m.id === id);
  if (!member?.parent || member.parent !== from || member.status === 'Inactivo') {
    if (!modal.open) await refresh();
    throw Error('La dotación cambió. Actualiza la vista antes de continuar.');
  }
  if (!remove && (parent === from || !coords(roster).some(([id]) => id === parent))) {
    throw Error('Selecciona otro coordinador vigente.');
  }
  const coordinator = remove ? from : parent;
  await call('member', {
    id,
    parent: coordinator,
    name: member.name,
    status: remove ? (s.publicAccess?'Finiquitado':'Inactivo') : member.status,
    effective: today(),
  });
  s.rosterOpen.add(coordinator);
  if (modal.open) modal.close();
  await refresh();
  notify(remove ? 'Ejecutivo eliminado de la dotación vigente.' : 'Ejecutivo trasladado al coordinador seleccionado.');
}
const weekForms = () => s.week.forms.map((f) => [f.coordinator, f.name]);
const wf = (id) => s.week.forms.find((f) => f.id === id);
function changeMonth(delta) {
  if (s.mode === 'Semana') s.day = offsetDay(s.day, delta * 7);
  else {
    const d = new Date(s.day.slice(0, 7) + '-01T12:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + delta);
    s.day = isoDay(d);
  }
  render();
}
function requestedDayFields(week,dates){
  const days=[];
  const labels=new Intl.DateTimeFormat('es-CL',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
  for(let day=week.start_date;day<=week.end_date;day=offsetDay(day,1)){
    const label=labels.format(new Date(day+'T00:00:00Z'));
    days.push(`<label><input type="checkbox" name="requested-day" value="${day}" ${!dates||dates.includes(day)?'checked':''}> ${esc(label)}</label>`);
  }
  return `<fieldset class="wide requested-days"><legend>Días que debe completar</legend>
    <p>Marca uno o varios días. Todos irán en el mismo formulario de cada coordinador.</p>
    <label><input type="checkbox" data-all-requested-days ${!dates||dates.length===days.length?'checked':''}> Todos los días</label>${days.join('')}</fieldset>`;
}
function selectedDays(form){
  const days=[...form.querySelectorAll('[name="requested-day"]:checked')].map(el=>el.value);
  if(!days.length)throw Error('Marca al menos un día para preparar el enlace.');
  return days;
}
const selectedDateLabel=days=>days?.map(showDay).join(', ')??'';
async function shareUrl(form,days) {
  const url = new URL('/?formulario', location.origin);
  if (s.publicAccess) url.searchParams.set('publico', '1');
  const current = publicWorkspace?.savedFormLink(form.id) ?? sharedForms.get(form.id);
  const sameDays=!days||form.requestedDays?.join()===days.join()||
    (!form.requestedDays&&days.length===Math.round((Date.parse(s.week.end_date)-Date.parse(s.week.start_date))/86400000)+1);
  if (current && sameDays && Date.parse(form.expires) > Date.now() && current.expires === form.expires) {
    url.hash = current.token;
  } else {
    if (Date.parse(form.expires) > Date.now() && !confirm(`¿Reemplazar el enlace vigente de ${form.name}?`)) return null;
    const { token } = await call('link', { week: s.week.id, form: form.id, version: form.version, ...(days?{days}:{}) });
    await refresh();
    sharedForms.set(form.id, { token, expires: wf(form.id).expires });
    url.hash = token;
  }
  return url.href;
}
function shareControls(form, url, expanded = false) {
  const subject = `Formulario de entrevistas · ${s.unit}`;
  const dates=form.requestedDays?'para los días '+selectedDateLabel(form.requestedDays):'de la semana '+labelWeek(s.week);
  const message = `Hola, ${form.name}. Completa el formulario de entrevistas ${dates}.\n${url}`;
  return `<section class="share-form"><h3>${esc(form.name)}</h3><label>Enlace individual<input readonly data-share="${esc(form.id)}" value="${esc(url)}"></label>
    <div class="actions">${action('copy', 'Copiar enlace', form.id)}
      <a class="button primary" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(message)}">Enviar por WhatsApp</a>
      <a class="button" href="mailto:${encodeURIComponent(s.data.contacts?.[form.coordinator] ?? '')}?subject=${encodeURIComponent(subject)}&amp;body=${encodeURIComponent(message)}">Enviar por correo</a>
      <a class="button" target="_blank" rel="noopener noreferrer" href="${esc(url)}">Abrir formulario</a>
    </div><details ${expanded ? 'open' : ''}><summary>Ver formulario como coordinador</summary><iframe title="Vista previa del formulario de ${esc(form.name)}" loading="lazy" src="${esc(url.replace('#','&vista=1#'))}" style="width:100%;height:420px;border:0"></iframe></details></section>`;
}
function showCoordinatorPreview(host, initialId) {
  const week = s.week ?? {
    start_date: monday(today()), end_date: offsetDay(monday(today()),6), catalog:s.data.sources,
    forms:coords().map(([id,name]) => ({
      id, name, roster:s.data.roster.filter(m => m.parent === id && !['Inactivo','Finiquitado'].includes(m.status)),
    })),
  };
  if (!week.forms.length) {
    host.innerHTML = empty('Agrega un coordinador para ver su formulario.');
    return;
  }
  host.innerHTML = select('preview-coordinator','Coordinador',week.forms.map(f => [f.id,f.name]),initialId ?? week.forms[0].id) +
    '<div data-preview-entries></div>';
  const picker = host.querySelector('select');
  const entries = host.querySelector('[data-preview-entries]');
  let dispose = () => {};
  function updatePreview() {
    const f = week.forms.find(item => item.id === picker.value);
    dispose();
    entries.innerHTML = `<section class="capture-context"><span>Equipo <strong>${esc(s.unit)}</strong></span><span>Coordinador <strong>${esc(f.name)}</strong></span><span>Semana <strong>${labelWeek(week)}</strong></span></section><div data-readonly-form></div>`;
    dispose = editor(entries.querySelector('[data-readonly-form]'), {
      ...week, roster:f.roster, rows:[], requestedDays:f.requestedDays, preview:true,
    });
  }
  picker.addEventListener('change', updatePreview);
  updatePreview();
  cleanup = () => dispose();
}
async function handle(a, id) {
  const w = s.week;
  switch (a) {
    case 'export-roster': {
      if (publicWorkspace) await publicWorkspace.sync();
      const { roster } = await call('load');
      const { downloadRoster } = await import('./roster-export.js');
      await downloadRoster(s.unit, roster, today());
      break;
    }
    case 'edit-period':
    case 'edit-week': {
      const month = a === 'edit-period';
      const item = month ? s.data.periods.find(p => p.month === id) : s.data.weeks.find(w => w.id === id);
      if (!item) break;
      pop(month ? 'Editar fechas del mes ' + id : 'Editar fechas de la semana', form(a,
        field(month ? 'month' : 'week', '', 'hidden', id) +
        field('start','Desde','date',month ? item.start : item.start_date,'required') +
        field('end','Hasta (inclusive)','date',month ? item.end : item.end_date,'required') +
        (month || item.closed ? '' : field('target','Objetivo UF','number',item.target??'','min="0" max="999999999" step="0.01"')), 'Guardar fechas'));
      break;
    }
    case 'delete-period': {
      const count = s.data.weeks.length;
      pop('Eliminar mes comercial',form(a, field('month','','hidden',id) +
        `<p class="wide">¿Eliminar el mes ${esc(id)} de ${esc(s.unit)} con sus ${count} semanas y sus metas? Se eliminarán también sus proyecciones, formularios, minutas, compromisos y reportes. Esta acción es definitiva.</p>`,'Sí, eliminar el mes y sus semanas'));
      modal.querySelector('[data-dismiss]')?.focus();
      break;
    }
    case 'delete-week': {
      const week = s.data.weeks.find(w => w.id === id);
      if (!week) break;
      pop('Eliminar semana y reporte', form('delete-week',
        `<input type="hidden" name="week" value="${esc(id)}"><p class="wide">¿Estás seguro de eliminar la semana del <strong>${esc(labelWeek(week))}</strong> de ${esc(s.unit)}?</p>
        <p class="wide">Se eliminarán su proyección, formularios, respuestas, minutas, compromisos y cierres del historial. Sus enlaces dejarán de funcionar y sus UF se descontarán del mes. Esta acción es definitiva.</p>`,
        'Sí, eliminar semana y reporte'));
      modal.querySelector('[data-dismiss]')?.focus();
      break;
    }
    case 'mail-report':
      pop('Enviar reporte semanal','<div id="weekly-mail"></div>');
      await reportComposer(modal.querySelector('#weekly-mail'), s, call);
      break;
    case 'period':
      pop('Definir mes comercial',form('period',field('month','Mes comercial','month',s.goalMonth,'required') +
        field('start','Desde','date','','required') + field('end','Hasta (inclusive)','date','','required'),'Guardar mes comercial'));
      break;
    case 'transfer':
      pop('Copiar semana a la unidad',form('transfer',field('id','','hidden',id)+
        `<p class="wide">La semana ${labelWeek(s.data.weeks.find(w=>w.id===id))} quedará visible para cualquiera con acceso público a ${s.unit}. Incluye respuestas, minutas, compromisos, cierres y metas faltantes. Revisa los datos antes de compartirlos. Se conservan los originales, enlaces, agenda y borradores en el espacio anterior.</p>`,'Confirmar copia'));
      break;
    case 'workspace-link':
      pop('Enlace de trabajo', `<p>${s.legacy?'Este enlace abre el espacio anterior.':'La unidad es pública. Cualquier persona con acceso puede ver y editar los datos compartidos.'}</p>
        <label>Enlace de edición<input readonly data-share="workspace" value="${esc(publicWorkspace.workLink())}"></label>
        <div class="actions">${action('copy', 'Copiar enlace', 'workspace', true)}</div>
        <section><h3>Así verá el formulario un coordinador</h3><div data-coordinator-preview></div></section>`);
      showCoordinatorPreview(modal.querySelector('[data-coordinator-preview]'));
      break;
    case 'preview-form':
      pop('Así verá el formulario un coordinador', '<div data-coordinator-preview></div>');
      showCoordinatorPreview(modal.querySelector('[data-coordinator-preview]'),id);
      break;
    case 'logout':
      await client.auth.signOut();
      location.assign('/');
      break;
    case 'prev':
    case 'next':
      changeMonth(a === 'prev' ? -1 : 1);
      break;
    case 'today':
      s.day = today();
      render();
      break;
    case 'follow':
    case 'inbox':
    case 'open-week':
      if(s.tab===0 && s.team){
        s.period=s.team.periods.find(p=>belongsToPeriod(s.data.weeks.find(w=>w.id===id),p))?.month || '';
        s.goalMonth=s.period || today().slice(0,7);
      }
      s.tab = a==='follow'?4:2;
      s.projectionSection = a==='inbox'?'forms':'summary';
      await refresh(id);
      break;
    case 'new-week': {
      const period = s.data.periods?.find(p => p.month === s.period);
      const next = s.data.weeks[0] ? offsetDay(s.data.weeks[0].end_date,1) : period?.start;
      const start = period ? (next <= period.end ? next : period.start) : monday(today());
      pop(
        'Crear planificación semanal',
        form(
          'new_week',
          field('start', 'Inicio', 'date', start, 'required') +
            field('end', 'Término', 'date', period && offsetDay(start,6)>period.end ? period.end : offsetDay(start, 6), 'required') +
            (period ? `<input type="hidden" name="month" value="${esc(period.month)}">` : field('period', 'Período comercial', 'text', '', 'required maxlength="80"')) +
            field('target', 'Objetivo UF', 'number', '', 'min="0" step="0.01"'),
          'Crear semana',
        ),
      );
      break;
    }
    case 'member':
    case 'add-exec': {
      const m = a === 'member' ? s.data.roster.find((e) => e.id === id) : null;
      pop(
        m ? 'Editar integrante' : 'Agregar integrante',
        form(
          'member',
          (m ? `<input type="hidden" name="id" value="${esc(m.id)}">` : '') +
            field('name', 'Nombre completo', 'text', m?.name, 'required minlength="2" maxlength="140"') +
            select(
              'parent',
              'Depende de',
              [['', 'Jefatura de unidad'], ...coords().filter(([k]) => k !== m?.id)],
              m?.parent || (a === 'add-exec' ? id : ''),
            ) +
            (s.publicAccess && a !== 'add-exec' && !m?.parent ? field('email','Correo del coordinador','email',s.data.contacts?.[id] ?? '') : '') +
            select('status', 'Estado', ['Activo', 'Licencia', 'Curso', 'Vacaciones', 'Inactivo', ...(s.publicAccess ? ['Finiquitado'] : [])], m?.status) +
            field('effective', 'Vigencia desde', 'date', today(), 'required'),
        ),
      );
      break;
    }
    case 'move-exec':
    case 'remove-exec': {
      const m = s.data.roster.find((item) => item.id === id && item.parent && item.status !== 'Inactivo');
      if (!m) break;
      const identity = `<input type="hidden" name="id" value="${esc(m.id)}"><input type="hidden" name="from" value="${esc(m.parent)}">`;
      if (a === 'remove-exec') {
        pop('Eliminar de dotación', form(a, identity +
          `<p class="wide">¿Estás seguro de eliminar a <strong>${esc(m.name)}</strong> de la dotación vigente?</p>
          <p class="wide">Las semanas ya creadas conservan su registro.</p>`, 'Eliminar de dotación'));
      } else {
        const destinations = coords().filter(([id]) => id !== m.parent);
        pop('Mover ejecutivo', form(a, identity + `<p class="wide">${esc(m.name)}</p>` +
          select('parent', 'Nuevo coordinador', [['', 'Selecciona un coordinador'], ...destinations], '', 'required'), 'Confirmar traslado'));
      }
      break;
    }
    case 'import':
      pop(
        'Importar dotación',
        form(
          'import',
          `<p class="wide">Se importarán los integrantes de ${esc(s.unit)} desde la hoja DOTACION VIG.</p><label>Planilla de dotación<input type="file" name="file" accept=".xls,.xlsx,.json" required></label>` +
            field('effective', 'Vigente desde', 'date', today(), 'required'),
          'Revisar importación',
        ),
      );
      break;
    case 'new-interview':
    case 'new-event':
    case 'event': {
      const e = a === 'event' ? s.data.events.find((e) => e.id === id) : null;
      pop(
        e ? 'Editar actividad' : a === 'new-interview' ? 'Nueva entrevista' : 'Agendar y organizar',
        form(
          'event',
          (e ? `<input type="hidden" name="id" value="${esc(e.id)}">` : '') +
            field('title', 'Título', 'text', e?.title, 'required minlength="2" maxlength="180"') +
            select('kind', 'Tipo', ['Entrevista', 'Reunión', 'Actividad'], e?.kind) +
            field('day', 'Fecha', 'date', e?.day || id || today(), 'required') +
            field('begins', 'Inicio', 'time', e?.begins || '09:00', 'required') +
            field('ends', 'Término', 'time', e?.ends || '10:00', 'required') +
            select('coordinator', 'Coordinador', [['', 'Equipo completo'], ...coords()], e?.coordinator) +
            select(
              'status',
              'Estado',
              ['Programada', 'Realizada', 'Pendiente', 'Reprogramada', 'Cancelada'],
              e?.status,
            ) +
            area('goal', 'Objetivo', e?.goal) +
            area('notes', 'Observaciones', e?.notes),
        ),
      );
      break;
    }
    case 'event-detail': {
      const event = s.data.events.find(item => item.id === id);
      if (!event) break;
      const coordinator = s.data.roster.find(member => member.id === event.coordinator)?.name;
      const details = [
        ['Tipo', event.kind], ['Fecha', showDay(event.day)],
        ['Horario', event.begins.slice(0,5)+' – '+event.ends.slice(0,5)],
        ['Coordinador', coordinator ?? 'Equipo completo'], ['Estado', event.status],
        ['Objetivo', event.goal], ['Observaciones', event.notes],
      ];
      pop(event.title, '<dl class="event-details">' + details.filter(([,value]) => value)
        .map(([label,value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('') +
        '</dl><div class="actions">' + action('event','Editar actividad',id,true) + '</div>');
      break;
    }
    case 'link': {
      const f = wf(id);
      if(s.publicAccess){
        pop('Enviar formulario',form('prepare-link',field('id','','hidden',f.id)+requestedDayFields(w,f.requestedDays),'Preparar enlace'));
        break;
      }
      const url = await shareUrl(f);
      if (url) pop('Enviar formulario', shareControls(f, url, true));
      break;
    }
    case 'batch-links': {
      pop(
        'Enviar formularios',
        form(
          'batch-links',
          `<div class="wide"><label><input type="checkbox" id="all-links">Seleccionar todos</label>${w.forms.map((f) => `<label><input type="checkbox" name="chosen" value="${esc(f.id)}">${esc(f.name)} · ${esc(statusLabel(f))}</label>`).join('')}</div>${s.publicAccess?requestedDayFields(w):''}`,
          'Preparar enlaces',
        ),
      );
      break;
    }
    case 'copy': {
      const input = modal.querySelector('input[data-share="' + CSS.escape(id) + '"]');
      try {
        await navigator.clipboard.writeText(input.value);
        notify('Enlace copiado');
      } catch {
        input.select();
        notify('El enlace está seleccionado para copiarlo.');
      }
      break;
    }
    case 'revoke': {
      const f = wf(id);
      if (!confirm('¿Revocar este enlace individual?')) return;
      await call(a, { week: w.id, form: id, version: f.version });
      sharedForms.delete(id);
      await refresh();
      break;
    }
    case 'review': {
      const f = wf(id);
      pop(
        'Respuesta de ' + f.name,
        `<p>${esc(statusLabel(f))} · ${labelWeek(w)}</p>` +
          table(
            ['Ejecutivo', 'Estado', 'Fuente', ...Object.values(metrics), 'Observaciones', 'Compromiso'],
            f.reported
              .map((r) =>
                tr([
                  esc(f.roster.find((e) => e.id === r.executive)?.name),
                  esc(r.status),
                  esc(r.source),
                  ...Object.keys(metrics).map((k) => (r[k] === '' || r[k] == null ? '—' : fmt(+r[k]))),
                  esc(r.notes),
                  esc(r.commitment),
                ]),
              )
              .join(''),
          ) +
          (!w.closed && ['Recibido', 'Aprobado'].includes(f.state)
            ? form(
                'review',
                `<input type="hidden" name="form" value="${id}"><input type="hidden" name="version" value="${f.version}">` +
                  select('decision', 'Decisión', [
                    ['approve', 'Aprobar respuesta'],
                    ['return', 'Devolver para corrección'],
                  ]) +
                  area('reason', 'Motivo de devolución'),
              )
            : ''),
      );
      break;
    }
    case 'manual': {
      const f = wf(id);
      const key = `manual:${id}:${w.id}`;
      pop('Detalle semanal · ' + f.name, '<div id="manual"></div>');
      cleanup = editor(modal.querySelector('#manual'), {
        ...w,
        ...f,
        rows: draftReceipt(key)?.fields.rows?.value ?? f.approved ?? f.reported,
        onChange: rows => writeDraft(key, 'rows', structuredClone(rows)),
        finalLabel: 'Guardar en consolidado',
        onSave: async (rows) => {
          clearTimeout(draftTimer);
          await draftSync;
          await call('manual', { week: w.id, form: id, version: f.version, rows }, draftReceipt(key));
          modal.close();
          await refresh();
          notify('Detalle aprobado y guardado');
        },
      });
      break;
    }
    case 'minute': {
      const prior = latestTasks(s.team?.weeks.filter(v=>v.end_date<w.start_date)??[])
        .filter(t=>pendingTask(t) && !w.tasks.some(task=>task.origin===(t.origin||t.id)));
      const carried = prior.map(t=>minuteTask({...t,origin:t.origin||t.id,coordinator:w.forms.some(f=>f.coordinator===t.coordinator)?t.coordinator:''})).join('');
      pop(
        'Nueva minuta',
        form(
          'minute',
          field('title', 'Título', 'text', s.team?'Seguimiento · '+labelWeek(w):'', 'required minlength="2"') +
            field(
              'day',
              'Fecha de reunión',
              'date',
              covers(w,today())?today():w.start_date,
              `required min="${w.start_date}" max="${w.end_date}"`,
            ) +
            select('event', 'Actividad vinculada', [
              ['', 'Sin vincular'],
              ...w.events.map((e) => [e.id, e.title]),
            ]) +
            field('participants', 'Asistentes') +
            area('goals', 'Objetivos') +
            area('topics', 'Temas tratados',s.team?meetingBrief(w):'') +
            area('agreements', 'Acuerdos', '', true) +
            area('notes', 'Observaciones') +
            `<div id="minute-tasks" class="wide">${carried}</div>` + action('minute-add-task', '+ Agregar compromiso'),
        ),
      );
      break;
    }
    case 'minute-add-task':
      modal.querySelector('#minute-tasks').insertAdjacentHTML('beforeend', minuteTask());
      writeDraft('minute:' + w.id, 'tasks', readMinuteTasks(modal.querySelector('form')));
      break;
    case 'task':
      pop(
        'Asignar compromiso',
        form(
          'task',
          `<input type="hidden" name="minute" value="${esc(id)}">` +
            field('title', 'Tarea', 'text', '', 'required minlength="2"') +
            select('coordinator', 'Responsable', weekForms()) +
            field('due', 'Plazo', 'date', w.end_date, 'required') +
            select('priority', 'Prioridad', ['Baja', 'Media', 'Alta', 'Urgente'], 'Media') +
            area('notes', 'Seguimiento'),
        ),
      );
      break;
    case 'task-status': {
      const t = w.tasks.find((c) => c.id === id);
      pop(
        t.title,
        form(
          'status',
          `<input type="hidden" name="id" value="${esc(id)}">` +
            select('status', 'Estado', ['Pendiente', 'En progreso', 'Completado', 'Cancelado'], t.status) +
            area('notes', 'Seguimiento', t.notes),
        ),
      );
      break;
    }
    case 'close': {
      await saveProjection();
      const week = s.week;
      const p = week.forms.filter((f) => f.state !== 'Aprobado').length;
      const t = { ...totals(approved(week)), ...projectionTotals(week) };
      const checks = [
        [week.forms.some((f) => f.approved || Object.keys(f.projection ?? {}).length), 'Proyección semanal registrada'],
        [p === 0, p === 0 ? 'Respuestas consolidadas' : `${p} formularios por consolidar`],
        [week.minutes.length > 0, week.minutes.length ? 'Minuta guardada en esta semana' : 'Semana sin minuta'],
        [week.tasks.length > 0, `${week.tasks.length} compromisos registrados`],
      ];
      pop(
        'Revisar cierre de semana',
        `<p>${labelWeek(week)} · ${esc(s.unit)}</p><div class="stats">
          <article><small>Entrevistas realizadas</small><strong>${fmt(t.real)}</strong></article>
          <article><small>UF proyectadas</small><strong>${fmt(t.ufPlan)}</strong></article>
          <article><small>UF vendidas</small><strong>${fmt(t.ufReal)}</strong></article>
        </div><ul class="closing-list">${checks.map(([ok,label]) => `<li><span class="${ok?'checked':''}" aria-hidden="true">${ok?'✓':'–'}</span>${esc(label)}</li>`).join('')}</ul>` +
          form(
            'close',
            `<input type="hidden" name="date" value="${today()}"><p class="wide">La semana termina el ${showDay(week.end_date)}. El historial registrará hoy como fecha de archivo.</p>` +
              (s.publicAccess && week.forms.some(f=>f.state==='Recibido')?'<label class="wide inline-check"><input type="checkbox" required name="acceptReceived"> Aprobar e incluir las respuestas recibidas al cerrar</label>':'') +
              area('reason', s.publicAccess ? 'Nota de cierre (opcional)' : 'Justificación si quedan pendientes', '', !s.publicAccess && (p > 0 || !week.minutes.length)) +
              (s.publicAccess ? '<p class="wide">Al archivar se descarga un Excel y se actualiza el mes.</p>' : '<label class="wide inline-check"><input type="checkbox" required> Confirmo el cierre y el bloqueo de la edición semanal.</label>'),
            'Cerrar y archivar',
          ),
      );
      break;
    }
    case 'history': {
      const h = await call('history', { week: id }),
        closed = s.data.weeks.find((x) => x.id === id)?.closed;
      pop(
        'Versiones históricas',
        h
          .map(
            (v) =>
              `<section><strong>Revisión ${v.revision} · ${showDay(v.close_date)}</strong><p>${esc(v.reason || 'Cierre ordinario')} · ${v.snapshot.forms.length} coordinadores</p>${action('version-xlsx', 'Excel de esta revisión', id + '|' + v.revision)}${action('version-pdf', 'PDF de esta revisión', id + '|' + v.revision)}</section>`,
          )
          .join('') +
          (h.length ? '' : empty('Sin cierres registrados.')) +
          (closed && s.data.admin
            ? form(
                'reopen',
                `<input type="hidden" name="week" value="${id}">` +
                  area('reason', 'Motivo de reapertura', '', true),
                'Reabrir semana',
              )
            : ''),
      );
      break;
    }
    case 'version-xlsx':
    case 'version-pdf': {
      const [week, revision] = id.split('|'),
        history = await call('history', { week });
      const version = history.find((v) => v.revision === +revision);
      await (await import('./reports.js')).downloadReport([version.snapshot], a.split('-')[1]);
      break;
    }
    case 'report-preview':
    case 'export-xlsx':
    case 'export-pdf': {
      if (!s.selected.size) throw Error('Selecciona al menos una semana.');
      const weeks = [];
      for (const week of s.selected) {
        const entry = s.data.weeks.find((x) => x.id === week);
        weeks.push(
          entry.closed ? (await call('history', { week }))[0].snapshot : await call('week', { week }),
        );
      }
      if (a === 'report-preview') {
        pop(
          'Vista previa del informe',
          table(
            ['Semana', 'Estado', 'Coordinadores', 'Entrevistas realizadas', 'UF vendidas'],
            weeks
              .map((w) => {
                const t = totals(approved(w));
                const projected = projectionTotals(w);
                return tr([
                  labelWeek(w),
                  w.closed ? 'Cerrada' : 'Abierta',
                  w.forms.length,
                  fmt(t.real),
                  fmt(projected.ufReal),
                ]);
              })
              .join(''),
          ),
        );
        break;
      }
      await (await import('./reports.js')).downloadReport(weeks, a.split('-')[1]);
      break;
    }
    case 'source':
      pop(
        'Catálogo de fuentes',
        table(
          ['Fuente', 'Agrupación'],
          s.data.sources.map((c) => tr([esc(c.name), esc(c.grouping || 'Pendiente')])).join(''),
        ) +
          form(
            'source',
            field('name', 'Nombre de la fuente', 'text', '', 'required maxlength="80"') +
              select('grouping', 'Agrupación', [['', 'Sin asignar'], ...GROUPS]),
          ),
      );
      break;
    case 'access':
      pop(
        'Permisos comerciales',
        form(
          'access',
          field('email', 'Correo verificado', 'email', '', 'required') +
            select('scope', 'Alcance', [...Object.keys(UNITS), 'GLOBAL']) +
            select('mode', 'Operación', [
              ['grant', 'Otorgar'],
              ['remove', 'Retirar'],
            ]),
        ),
      );
      break;
  }
}
async function startCapture() {
  const data = await capture('read');
  const preview = params.get('vista') === '1';
  root.innerHTML = `<main class="mobileForm">${brand}<div class="sectionhead"><h1>Registro de entrevistas</h1><span class="tag">Enlace individual</span></div>
    <div class="capture-context"><span>Equipo <strong>${esc(data.unit)}</strong></span><span>Coordinador <strong>${esc(data.name)}</strong></span><span>Semana <strong>${labelWeek(data)}</strong></span></div>
    ${data.requestedDays?.length?`<p><b>Días solicitados</b> · ${selectedDateLabel(data.requestedDays)}</p>`:''}<p>${data.roster.length} ejecutivos · ${esc(data.state)}</p>${data.reason ? `<p class="hint">${esc(data.reason)}</p>` : ''}<div id="entries"></div></main>`;
  if (!preview && ['Recibido', 'Aprobado'].includes(data.state)) {
    root.querySelector('#entries').innerHTML = empty(
      'Tu información quedó guardada. Puedes cerrar esta página.',
    );
    return;
  }
  let version = data.version;
  cleanup = editor(root.querySelector('#entries'), {
    ...data,
    auto: !preview,
    preview,
    onSave: async (rows, final) => {
      if (preview) return;
      const r = await capture(final ? 'submit' : 'draft', { rows, version });
      version = r.version;
      if (final) {
        cleanup();
        await startCapture();
      }
    },
  });
}
async function run(work) {
  if (busy) return;
  busy = true;
  document.body.setAttribute('aria-busy', 'true');
  try {
    await draftSync;
    await work();
  } catch (e) {
    notify(e.message, true);
  } finally {
    busy = false;
    document.body.removeAttribute('aria-busy');
  }
}
root.addEventListener('toggle', (event) => {
  const { rosterCoordinator } = event.target.dataset;
  if (!rosterCoordinator || s.search || s.rosterFilter !== 'active') return;
  if (event.target.open) s.rosterOpen.add(rosterCoordinator);
  else s.rosterOpen.delete(rosterCoordinator);
}, true);
let draggedExecutive, rosterDropTarget, dragStartedOnAction;
function setRosterDropTarget(target) {
  if (target === rosterDropTarget) return;
  rosterDropTarget?.classList.remove('roster-drop-target');
  rosterDropTarget = target;
  rosterDropTarget?.classList.add('roster-drop-target');
}
function clearRosterDrag() {
  draggedExecutive = null;
  setRosterDropTarget(null);
}
root.addEventListener('pointerdown', (event) => {
  dragStartedOnAction = Boolean(event.target.closest('.roster-row-actions'));
});
root.addEventListener('dragstart', (event) => {
  const id = event.target.closest('[data-executive-drag]')?.dataset.executiveDrag;
  if (!id) return;
  const member = s.data.roster.find((item) => item.id === id);
  if (!member?.parent || busy || dragStartedOnAction) {
    event.preventDefault();
    return;
  }
  draggedExecutive = { id, from: member.parent };
  event.dataTransfer.setData('text/plain', id);
  event.dataTransfer.effectAllowed = 'move';
});
document.addEventListener('dragover', (event) => {
  if (!draggedExecutive) return;
  const target = event.target.closest('[data-roster-drop]');
  if (target && target.dataset.rosterCoordinator !== draggedExecutive.from) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setRosterDropTarget(target);
  } else setRosterDropTarget(null);
});
document.addEventListener('dragend', clearRosterDrag);
root.addEventListener('drop', (event) => {
  const target = event.target.closest('[data-roster-drop]');
  if (!draggedExecutive || !target || target.dataset.rosterCoordinator === draggedExecutive.from) return;
  event.preventDefault();
  const move = { ...draggedExecutive, parent: target.dataset.rosterCoordinator };
  clearRosterDrag();
  run(() => changeExecutive(move));
});
document.addEventListener('click', (event) => {
  const b = event.target.closest('button');
  if (!b) return;
  if (b.dataset.action === 'minute-remove-task') {
    const form = b.form;
    b.closest('.minute-task').remove();
    writeDraft(formDraftKey(form), 'tasks', readMinuteTasks(form));
    return;
  }
  if (b.hasAttribute('data-dismiss')) {
    modal.close();
    return;
  }
  if (b.dataset.projectionSection) {
    showProjectionSection(b.dataset.projectionSection);
    return;
  }
  if (b.dataset.tab != null) {
    run(async () => {
      if(b.dataset.tab==='6'){location.assign('/?productividad='+s.unit);return;}
      s.tab = Number(b.dataset.tab);
      await refresh();
      root.querySelector(`[data-tab="${s.tab}"]`)?.focus();
    });
    return;
  }
  if (b.dataset.action) run(() => handle(b.dataset.action, b.dataset.id));
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'plan-day') {
    s.planDay = el.value;
    render();
    root.querySelector('#plan-day').focus();
    return;
  }
  if (el.id === 'commercial-period') {
    if (el.value === 'new') { el.value=s.period; run(() => handle('period')); }
    else run(async () => {
      s.period=el.value;
      sessionStorage.setItem(periodKey,s.period);
      if (s.period) s.goalMonth=s.period;
      s.selected.clear();
      await refresh(null);
    });
    return;
  }
  if (el.id === 'roster-inactive'||el.id==='roster-all') {
    s.rosterFilter = el.checked ? (el.id==='roster-all'?'all':'inactive') : 'active';
    render();
    root.querySelector('#'+el.id).focus();
    return;
  }
  if (el.dataset.weekId) {
    if (el.checked) s.selected.add(el.dataset.weekId);
    else s.selected.delete(el.dataset.weekId);
    return;
  }
  if(el.matches('[data-all-requested-days],[name="requested-day"]')){
    const container=el.closest('.requested-days');
    const days=[...container.querySelectorAll('[name="requested-day"]')];
    const all=container.querySelector('[data-all-requested-days]');
    if(el===all)days.forEach(day=>{day.checked=all.checked;});
    all.checked=days.every(day=>day.checked);
    all.indeterminate=!all.checked&&days.some(day=>day.checked);
  }
  if (el.id === 'all-links')
    modal.querySelectorAll('[name=chosen]').forEach((c) => {
      c.checked = el.checked;
    });
  if (el.id === 'mode') {
    s.mode = el.value;
    render();
  }
  if (el.id === 'from' || el.id === 'to') {
    s[el.id] = el.value;
    s.selected.clear();
    render();
  }
  if (el.id === 'commercial-section') run(async () => {
    if(el.value==='6'){location.assign('/?productividad='+s.unit);return;}
    s.tab = Number(el.value);
    await refresh();
    root.querySelector('#commercial-section')?.focus();
  });
  if (el.id === 'week') {
    if (el.value === 'new') {
      el.value = s.week?.id ?? '';
      run(() => handle('new-week'));
    } else {
      run(() => refresh(el.value));
    }
  }
  if (el.id === 'goal-month' && el.value && el.value !== s.goalMonth) {
    run(async () => {
      s.monthlyGoals = await callGoals('load', { month:el.value });
      s.goalMonth = el.value;
      render();
    });
  }
  if (el.id === 'unit')
    run(async () => {
      s.unit = el.value;
      s.selected.clear();
      s.rosterOpen.clear();
      await refresh(null);
    });
});
document.addEventListener('input', (e) => {
  const edited = e.target;
  const form = edited.form;
  if (form?.dataset.form && edited.name && edited.type !== 'hidden' && !edited.validity?.badInput) {
    const key = formDraftKey(form);
    if (edited.name.startsWith('task_')) writeDraft(key, 'tasks', readMinuteTasks(form));
    else writeDraft(key, edited.name, edited.value);
  }
  if (e.target.dataset.projectionCell) {
    const input = e.target;
    const id = input.dataset.formId ?? input.closest('[data-projection-row]').dataset.projectionRow;
    const draft = drafts.get(s.week.id) ?? new Map();
    const f = wf(id);
    const change = draft.get(id) ?? { id, version: f.version, cells: {} };
    const key = input.dataset.projectionCell;
    function setCell(metric,value) {
      const base = String(f.projection?.[metric] ?? '');
      if (!input.validity.badInput) writeDraft(projectionKey(), id+'|'+metric, base === value ? null : { input:value, base });
      if (base === value) delete change.cells[metric];
      else change.cells[metric] = value;
    }
    setCell(key,input.value);
    const weeklyMetric = key.startsWith('ufDay:') ? 'ufReal' : key.startsWith('day:') ? key.slice(15) : '';
    if (weeklyMetric && !input.validity.badInput && (change.cells[weeklyMetric] ?? f.projection?.[weeklyMetric]) != null) setCell(weeklyMetric,'');
    if (Object.keys(change.cells).length) draft.set(id,change);
    else draft.delete(id);
    if (draft.size) drafts.set(s.week.id,draft);
    else drafts.delete(s.week.id);
    s.projectionChanges = Object.fromEntries([...draft].map(([id, entry]) => [id, entry.cells]));
    updateCommittee(root,s);
    for (const form of root.querySelectorAll('[data-form=projection]')) {
      if (form.hasAttribute('data-daily-uf')) updateDailyUf(form, s.week, s.projectionChanges);
      else updateProjection(form, s.week, s.projectionChanges);
      form.querySelector('button[type=submit]').disabled = !draft.size;
      form.querySelector('.draft-state').textContent = draft.size ? 'Cambios por guardar' : '';
    }
  }
  if (e.target.id === 'search') {
    s.search = e.target.value;
    const template = document.createElement('template');
    template.innerHTML = roster(s);
    root.querySelector('[data-roster-results]').replaceWith(template.content.querySelector('[data-roster-results]'));
  }
});
document.addEventListener('submit', (e) => {
  const name = e.target.dataset.form;
  if (!name) return;
  e.preventDefault();
  const p = Object.fromEntries([...new FormData(e.target)].filter(([key]) => !key.startsWith('task_')));
  const receipt = draftReceipt(formDraftKey(e.target));
  run(async () => {
    if (name==='transfer') { await publicWorkspace.importWeek(p.id); modal.close(); notify('Semana copiada. Vuelve a la unidad para consultarla.'); return; }
    if (name === 'move-exec' || name === 'remove-exec') {
      await changeExecutive(p, name === 'remove-exec');
      return;
    }
    if (name === 'monthly-goal') {
      await callGoals('save', { ...p, month:s.goalMonth }, receipt);
      s.monthlyGoals = await callGoals('load', { month:s.goalMonth });
      render();
      notify('Meta mensual guardada.');
      return;
    }
    if (name === 'projection') {
      await saveProjection();
      notify('Proyección guardada.');
      return;
    }
    if (name === 'minute') p.tasks = readMinuteTasks(e.target);
    if (name === 'login') {
      if (!client) throw Error('Falta configurar la conexión a Supabase.');
      sessionStorage.setItem('pdr-selected-unit', s.unit);
      if (e.submitter?.value !== 'password') {
        const redirect = new URL('/', location.origin);
        redirect.searchParams.set('unidad', s.unit);
        if (s.tab === 1) redirect.searchParams.set('seccion', 'dotacion');
        const { error } = await client.auth.signInWithOtp({
          email: p.email,
          options: { emailRedirectTo: redirect.href },
        });
        if (error) throw error;
        notify('Revisa tu correo para continuar.');
        return;
      }
      const { error } = await client.auth.signInWithPassword({ email: p.email, password: p.password });
      if (error) throw Error('Revisa tu correo y contraseña.');
      await refresh();
      return;
    }
    if(name==='prepare-link'){
      const f=wf(p.id);
      const url=await shareUrl(f,selectedDays(e.target));
      if(url)pop('Enviar formulario',shareControls(wf(f.id),url,true));
      return;
    }
    if (name === 'batch-links') {
      const days=s.publicAccess?selectedDays(e.target):undefined;
      const chosen = [...e.target.querySelectorAll('[name=chosen]:checked')].map((el) => wf(el.value));
      if (!chosen.length) throw Error('Selecciona al menos un coordinador.');
      pop('Enviar formularios', '<div id="generated"></div>');
      const list = modal.querySelector('#generated');
      for (const f of chosen) {
        try {
          const url = await shareUrl(wf(f.id),days);
          if (url) list.insertAdjacentHTML('beforeend', shareControls(wf(f.id), url));
        } catch (error) {
          list.insertAdjacentHTML('beforeend', `<p>${esc(f.name)} · ${esc(error.message)}</p>`);
        }
      }
      return;
    }
    if (name === 'import') {
      const data = /\.json$/i.test(p.file.name)
        ? JSON.parse(await p.file.text())
        : await (
            await import('./roster-import.js')
          ).importRoster(await p.file.arrayBuffer(), s.unit, p.effective);
      if (data.unit !== s.unit || !Array.isArray(data.members))
        throw Error('Selecciona un archivo de la unidad activa.');
      const coordinators = data.members.filter((m) => !m.parent).length;
      if (
        !confirm(
          `¿Importar ${coordinators} coordinadores y ${data.members.length - coordinators} ejecutivos de ${s.unit}?`,
        )
      )
        return;
      p.members = data.members;
      delete p.file;
    }
    if (publicWorkspace && ['edit-week','delete-week','delete-period'].includes(name)) await publicWorkspace.flushDrafts();
    const r = await call(name, { week: s.week?.id, ...p }, receipt);
    if (name === 'event' && s.tab === 0) s.day = p.day;
    if (name === 'delete-week') { drafts.delete(p.week); s.selected.delete(p.week); }
    if (name === 'delete-period') {
      for (const week of s.data.weeks) drafts.delete(week.id);
      s.period = '';
      sessionStorage.removeItem(periodKey);
      s.selected.clear();
    }
    if (name === 'period') { s.prepareMonth=true; s.period = p.month; s.goalMonth = p.month; sessionStorage.setItem(periodKey,p.month); s.selected.clear(); }
    await refresh(name === 'new_week' ? r.id : s.week?.id);
    modal.close();
    notify('Cambios guardados.');
    if(name==='close' && publicWorkspace) {
      try {
        const [archive]=await call('history',{week:s.week.id});
        import('./reports.js').then(r=>r.downloadReport([archive.snapshot],'xlsx'))
          .catch(()=>notify('Semana archivada. Descarga el Excel desde Historial y reportes.',true));
      } catch { notify('Semana archivada. Descarga el Excel desde Historial y reportes.',true); }
    }
  });
});
async function start() {
  document.body.classList.add('commercial');
  document.title = 'Workspace Comercial · Parque del Recuerdo';
  if (params.has('formulario')) {
    try {
      await startCapture();
    } catch (e) {
      root.innerHTML = `<main class="access">${brand}<h1>Formulario no disponible</h1><p>${esc(e.message)}</p></main>`;
    }
    return;
  }
  if (s.publicAccess) {
    root.innerHTML = `<main class="access">${brand}<p role="status">Cargando el espacio de ${esc(s.unit)}…</p></main>`;
    try {
      publicWorkspace = await openPublicWorkspace(s.unit, publicRpc);
      await refresh(params.get('semana'));
      mountChat(async()=>({teams:[s.legacy?s.team:await readTeam(s.unit,publicRpc)],week:s.tab===5?undefined:s.week?.id,month:s.period||s.goalMonth}),s.unit);
      if (publicWorkspace.queue.dirty) scheduleDraftSync();
    } catch (error) {
      root.innerHTML = `<main class="access">${brand}<h1>Espacio comercial no disponible</h1><p role="alert">${esc(error.message)}</p>
        <a href="${esc(location.pathname + location.search)}">Reintentar</a><a href="/?inicio">Volver a los perfiles</a></main>`;
    }
    return;
  }
  login();
  if (client) {
    const { data } = await client.auth.getSession();
    if (data.session) {
      try {
        await refresh();
      } catch (e) {
        notify(e.message, true);
      }
    }
  }
}
start();
function refreshLiveFigures() {
  if (!publicWorkspace || !s.data || document.hidden || modal.open || busy ||
      document.activeElement?.matches('input,textarea,select')) return;
  run(async () => { if (s.preparedOn!==today() || await publicWorkspace.changed()) await refresh(); });
}
setInterval(refreshLiveFigures, 15000);
window.addEventListener('focus', refreshLiveFigures);
window.addEventListener('online', scheduleDraftSync);
document.addEventListener('visibilitychange', () => { if (publicWorkspace?.queue.dirty) scheduleDraftSync(); });
window.addEventListener('beforeunload', (event) => {
  if (!publicWorkspace && drafts.size) event.preventDefault();
});
