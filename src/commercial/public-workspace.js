import { approved, offsetDay, projectionRow, projectionTotals, totals } from './model.js';
import { dailyUfForForm, sumUf } from './uf-daily.js';
import { latestTasks, pendingTask, suggestedWeek } from './insights.js';
import { draftQueue } from './workspace-drafts.js';

const readActions = new Set(['load', 'report_index', 'monthly_goals', 'week', 'history']);
const tokenPattern = /^[a-f0-9]{64}$/;
const decimal = /^(?:\d{1,9}(?:\.\d{1,2})?|\.\d{1,2})$/;
const createToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
  byte.toString(16).padStart(2, '0')).join('');

// Public units share a stable identifier. This is routing, never an access credential.
async function unitKey(unit) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode('pdr-public-team-v1:'+unit));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function readTeam(unit,rpc) {
  const token = await unitKey(unit);
  const load = action => rpc('pdr_commercial_public',{p_unit:unit,p_action:action,p_token:action==='load'?token:null,p_data:{}});
  const [remote,shared] = await Promise.all([load('load'),load('roster')]);
  return { unit,weeks:remote.state?.weeks??[],periods:remote.state?.periods??[],goals:remote.state?.goals??{},meetings:remote.state?.meetings??[],
    roster:shared.roster.map(m=>({...m,status:m.available===false?m.public_status||'Inactivo':'Activo'})) };
}
async function openPublicWorkspace(unit, rpc, forceOfficial=false) {
  const tokenKey = 'pdr-public-workspace:' + unit;
  const official = await unitKey(unit);
  const incoming = new URLSearchParams(location.hash.slice(1)).get('trabajo');
  const existing = localStorage.getItem(tokenKey);
  if (incoming && tokenPattern.test(incoming) && incoming!==official) localStorage.setItem(tokenKey,incoming);
  const old = localStorage.getItem(tokenKey);
  const legacy = !forceOfficial && tokenPattern.test(old??'') && old!==official && (incoming===old || new URLSearchParams(location.search).has('anterior'));
  const token = legacy ? old : official;
  if (incoming) {
    const url = new URL(location.href);
    url.hash = '';
    if (legacy) url.searchParams.set('anterior','1');
    history.replaceState(null, '', url);
  }
  const hasLegacy = tokenPattern.test(existing??'') && existing!==official;
  const queue = draftQueue(unit + ':' + token);
  const call = (action, data = {}) => rpc('pdr_commercial_public', {
    p_unit: unit, p_action: action, p_token: action === 'roster' ? null : token, p_data: data,
  });
  let initial;
  let current;
  let revision;
  async function sync() {
    const [remote, shared] = await Promise.all([call('load'), call('roster')]);
    initial = shared;
    current = remote.state ?? {
      roster: initial.roster, meetings: [], weeks: [], history: {}, goals: {},
    };
    revision = remote.revision;
    const personal = new Map(current.roster.map(person => [person.id, person]));
    current.roster = shared.roster.map(person => {
      const known = personal.get(person.id);
      if (person.available === false && ['Licencia', 'Curso'].includes(person.public_status)) {
        return { ...person, status: person.public_status, availabilityOnly: false };
      }
      const status = person.available === false ? (known?.status && known.status !== 'Activo' ? known.status : 'Inactivo') : 'Activo';
      return { ...person, status, availabilityOnly: !person.available && (!known || known.status === 'Activo' || known.availabilityOnly === true) };
    });
  }
  function workLink() {
    const url = new URL('/', location.origin);
    url.search = new URLSearchParams({ unidad: unit, publico: '1' });
    url.hash = new URLSearchParams({ trabajo: token });
    return url.href;
  }
  async function request(action, data, receipt, retry = true) {
    if (readActions.has(action)) return structuredClone(update(unit, initial.catalog, current, action, data));
    const next = structuredClone(current);
    const result = update(unit, initial.catalog, next, action, data);
    if (receipt) {
      const saved = next.editorDrafts?.[receipt.scope];
      for (const [name, entry] of Object.entries(receipt.fields)) {
        if (saved?.[name]?.id === entry.id) delete saved[name];
      }
      if (saved && !Object.keys(saved).length) delete next.editorDrafts[receipt.scope];
    }
    const link = action === 'link' ? { token: result.token, week: data.week, form: data.form } : null;
    const payload = { revision, state: next, link };
    const response = action === 'member' ? await rpc('pdr_shared_member', {
      p_unit:unit, p_token:token, p_data:payload, p_member:result.id,
      p_generation:current.roster.find(person => person.id === result.id)?.generation ?? -1,
    }) : await call('save', payload);
    if (response.conflict) {
      await sync();
      if (action === 'editor-drafts' && retry) return request(action, data, null, false);
      throw Error('El espacio cambió en otra pestaña o recibió una respuesta. Vuelve a abrir la sección y reintenta.');
    }
    current = next;
    revision = response.revision;
    if (receipt) queue.acknowledge({ [receipt.scope]:receipt.fields });
    return structuredClone(result);
  }
  async function changed() {
    const status = await rpc('pdr_commercial_changes', {p_unit:unit,p_token:token});
    return status.revision !== revision || status.roster !== initial.roster.reduce((sum,m) => sum + (m.generation ?? 0),0);
  }
  function draftReceipt(scope) {
    return { scope, fields:queue.receipt(scope,current.editorDrafts ?? {}) };
  }
  async function flushDrafts() {
    if (!queue.dirty) return;
    const patches = queue.snapshot();
    await request('editor-drafts',patches);
    queue.acknowledge(patches);
  }
  return {
    legacy,hasLegacy,
    snapshot:()=>structuredClone({unit,weeks:current.weeks,periods:current.periods??[],goals:current.goals,meetings:current.meetings,roster:current.roster}),
    async prepare() {
      const suggestion = suggestedWeek(current);
      if (!legacy && suggestion && current.roster.some(m=>!m.parent && m.status==='Activo')) {
        try { await request('new_week',suggestion); }
        catch (error) { if(suggestedWeek(current)) throw error; }
      }
    },
    async importWeek(id) {
      if (!legacy) throw Error('Abre el espacio anterior para copiar semanas.');
      await flushDrafts();
      await sync();
      const target = await openPublicWorkspace(unit,rpc,true);
      await target.sync();
      return target.request('import-week',{source:current,id});
    },
    request, sync, workLink, changed, draftReceipt, flushDrafts, queue,
    savedFormLink: id => current.formLinks?.[id],
  };
}

function replaceRecord(list, data) {
  const { id = crypto.randomUUID() } = data;
  const index = list.findIndex(record => record.id === id);
  const item = { ...data, id };
  if (index < 0) list.push(item);
  else list[index] = item;
  return item;
}

function saveMember(roster, data) {
  const source = roster.find(person => person.id === data.id);
  const parent = data.parent || null;
  const status = data.status;
  const name = data.name.trim();
  if (name.length < 2 || name.length > 140 || !['Activo','Licencia','Curso','Vacaciones','Inactivo','Finiquitado'].includes(status)) {
    throw Error('Revisa el nombre y estado del integrante.');
  }
  if (source && Boolean(source.parent) !== Boolean(parent)) throw Error('El tipo de integrante no puede cambiar.');
  if (parent && !roster.some(person => person.id === parent && !person.parent && !['Inactivo','Finiquitado'].includes(person.status))) {
    throw Error('Coordinador no vigente.');
  }
  if (!parent && ['Inactivo','Finiquitado'].includes(status) && roster.some(person => person.parent === data.id && !['Inactivo','Finiquitado'].includes(person.status))) {
    throw Error('Reasigna primero los ejecutivos vigentes.');
  }
  return replaceRecord(roster, { id: data.id, name, status, parent, effective: data.effective });
}

function removeWeek(state, week) {
  state.weeks.splice(state.weeks.indexOf(week), 1);
  delete state.history[week.id];
  for (const form of week.forms) if (state.formLinks) delete state.formLinks[form.id];
  for (const key of Object.keys(state.editorDrafts ?? {})) {
    if (key.endsWith(':' + week.id)) delete state.editorDrafts[key];
  }
}

function validRange(start, end) {
  return [start,end].every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day)) && start <= end;
}

function update(unit, catalog, state, action, data) {
  const { roster, meetings, weeks, history, goals } = state;
  if (action === 'editor-drafts') {
    state.editorDrafts ??= {};
    for (const [scope, fields] of Object.entries(data)) {
      const saved = state.editorDrafts[scope] ??= {};
      for (const [name, entry] of Object.entries(fields)) {
        if (!saved[name] || entry.editedAt >= (saved[name].editedAt ?? 0)) saved[name] = entry;
      }
    }
    return {};
  }
  const weekDetail = week => ({
    ...week, forms: week.forms.map(f => f.state === 'Recibido' ? { ...f, approved:f.reported } : f),
    events: meetings.filter(event => event.day >= week.start_date && event.day <= week.end_date),
  });
  const coordinators = roster.filter(member => !member.parent && !['Inactivo','Finiquitado'].includes(member.status));
  if (action === 'load') return {
    admin: false, periods: state.periods ?? [], contacts: state.contacts ?? {}, roster: [...roster].sort((a,b) => a.name.localeCompare(b.name, 'es')), events: meetings, sources: catalog,
    weeks: weeks.map(({ id, start_date, end_date, period, month, target, closed }) => ({ id, start_date, end_date, period, month, target, closed }))
      .sort((a, b) => b.start_date.localeCompare(a.start_date)),
    deadlines: latestTasks(weeks).filter(pendingTask)
      .map(task => ({ day: task.due, title: task.title, status: task.status })),
  };
  if (action === 'report_index') return weeks.map(weekDetail).map(week => ({
    id: week.id, interviews: totals(approved(week)).real, ufReal: projectionTotals(week).ufReal,
  }));
  if (action === 'monthly_goals') return coordinators.map(member => {
    const goal = goals[data.month + ':' + member.id];
    const period = state.periods?.find(p => p.month === data.month);
    const amounts = period ? weeks.filter(w => belongsToPeriod(w, period)).map(weekDetail).flatMap(w => w.forms.filter(f => f.coordinator === member.id)
      .map(f => projectionRow(f, w.catalog).ufReal)) : weeks.map(weekDetail).flatMap(week => week.forms.filter(form => form.coordinator === member.id)
      .flatMap(form => [...dailyUfForForm(form).byDay]
        .filter(([day]) => day.startsWith(data.month + '-')).map(([, amount]) => amount)));
    return { id: member.id, name: member.name, target: goal?.target ?? null, version: goal?.version ?? 0, actual: sumUf(amounts) };
  });
  if (action === 'save_goal') {
    const key = data.month + ':' + data.coordinator;
    const previous = goals[key];
    if (!coordinators.some(member => member.id === data.coordinator) ||
        Number(data.version) !== (previous?.version ?? 0) ||
        (data.target !== '' && !decimal.test(data.target))) {
      throw Error('Revisa la meta y vuelve a cargar el mes.');
    }
    goals[key] = { target: data.target === '' ? null : Number(data.target), version: Number(data.version) + 1 };
    return { saved: true };
  }
  if (action === 'delete-period') {
    const period = state.periods?.find(p => p.month === data.month);
    if (!period) throw Error('Mes comercial no disponible.');
    for (const week of weeks.filter(w => belongsToPeriod(w, period))) removeWeek(state, week);
    state.periods = state.periods.filter(p => p !== period);
    for (const key of Object.keys(goals)) if (key.startsWith(period.month + ':')) delete goals[key];
    for (const key of Object.keys(state.editorDrafts ?? {})) {
      if (key === 'new-week:' + period.month || key.startsWith('goal:' + period.month + ':')) delete state.editorDrafts[key];
    }
    return {};
  }
  if (action === 'period' || action === 'edit-period') {
    state.periods ??= [];
    const existing = action === 'edit-period' && state.periods.find(p => p.month === data.month);
    if (action === 'edit-period' && !existing) throw Error('Mes comercial no disponible.');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(data.month) || !validRange(data.start,data.end) ||
        state.periods.some(p => p !== existing && (p.month === data.month || (data.start < p.end && data.end > p.start)))) throw Error('Revisa el mes y las fechas del período.');
    if (existing && weeks.some(w => belongsToPeriod(w,existing) && (w.start_date < data.start || w.end_date > data.end))) throw Error('Las semanas del mes deben quedar dentro del período. Ajusta primero sus fechas.');
    if (existing) Object.assign(existing, { start:data.start, end:data.end });
    else state.periods.push({ month:data.month, start:data.start, end:data.end });
    return {};
  }
  if (action === 'member') {
    const member = saveMember(roster, data);
    if (!member.parent && data.email !== undefined) (state.contacts ??= {})[member.id] = data.email.trim();
    return member;
  }
  if (action === 'event') {
    if (data.begins >= data.ends) throw Error('La hora de término debe ser posterior al inicio.');
    return replaceRecord(meetings, data);
  }
  if (action === 'import-week') {
    const source=data.source;
    const item=source.weeks.find(w=>w.id===data.id);
    if (!item || item.unit!==unit || weeks.some(w=>w.id===item.id || w.start_date<=item.end_date && w.end_date>=item.start_date)) {
      throw Error('Ya hay una semana con esas fechas. Revisa las semanas en el espacio compartido. No se sobrescribió nada.');
    }
    const period=source.periods?.find(p=>belongsToPeriod(item,p));
    const existing=state.periods?.find(p=>p.month===period?.month);
    if (!period && state.periods?.some(p=>item.start_date<=p.end && item.end_date>=p.start && !belongsToPeriod(item,p))) throw Error('La semana cruza los límites de un mes compartido.');
    if (period && !existing) update(unit,catalog,state,'period',period);
    if (existing && (item.start_date<existing.start || item.end_date>existing.end)) throw Error('Ajusta primero las fechas del mes compartido.');
    const copied=structuredClone(item);
    for (const f of copied.forms) {
      f.expires=null;
      if(f.state==='Enlace generado') f.state='No generado';
    }
    weeks.push(copied);
    if (source.history[item.id]) history[item.id]=structuredClone(source.history[item.id]);
    for(const [key,value] of Object.entries(source.goals)) if(period && key.startsWith(period.month+':')) goals[key]??=value;
    return {id:item.id};
  }
  if (action === 'new_week') {
    const period = state.periods?.find(p => p.month === data.month);
    if (period && (data.start < period.start || data.end > period.end)) throw Error('La semana debe quedar dentro del mes comercial seleccionado.');
    if(data.target && !decimal.test(data.target)) throw Error('Objetivo UF inválido.');
    if (!validRange(data.start,data.end) || data.end > offsetDay(data.start, 90)) throw Error('Revisa las fechas de la semana.');
    if (weeks.some(item => data.start <= item.end_date && data.end >= item.start_date)) {
      throw Error('Las fechas coinciden con una semana existente. Selecciona otra semana.');
    }
    if (!coordinators.length) throw Error('Agrega un coordinador vigente.');
    return replaceRecord(weeks, {
      unit, start_date: data.start, end_date: data.end, month:period?.month, period: period?.month ?? data.period, target: !data.target ? null : Number(data.target),
      closed: false, catalog, forms: coordinators.map(member => ({
        id: crypto.randomUUID(), coordinator: member.id, name: member.name,
        roster: roster.filter(person => person.parent === member.id && !['Inactivo','Finiquitado'].includes(person.status)),
        approved: null, reported: [], projection: {}, state: 'No generado', version: 0,
      })), minutes: [], tasks: [],
    });
  }
  const week = weeks.find(item => item.id === data.week);
  if (!week) throw Error('Semana no disponible.');
  if (action === 'week') return weekDetail(week);
  if (action === 'history') return history[week.id] ?? [];
  if (action === 'delete-week') {
    (state.skipped??=[]).push({start_date:week.start_date,end_date:week.end_date});
    removeWeek(state,week);
    return {};
  }
  if (action === 'edit-week') {
    const period = state.periods?.find(p => belongsToPeriod(week,p));
    if (!validRange(data.start,data.end) || data.end > offsetDay(data.start,90) ||
        (period && (data.start < period.start || data.end > period.end)) ||
        weeks.some(w => w !== week && w.start_date <= data.end && w.end_date >= data.start)) throw Error('Revisa que las fechas estén dentro del mes y no coincidan con otra semana.');
    const days = week.forms.flatMap(f => [
      ...[...(f.approved ?? []), ...(f.reported ?? [])].map(row => row.day),
      ...Object.keys(f.projection ?? {}).filter(k => /^(ufDay|day):/.test(k)).map(k => k.split(':')[1]),
    ]).concat(week.minutes.map(m => m.day ?? m.date));
    for (const [key,entry] of Object.entries(state.editorDrafts?.['projection:' + week.id] ?? {})) {
      const match = /\|(?:ufDay|day):(\d{4}-\d{2}-\d{2})/.exec(key);
      if (match && entry.value?.input) days.push(match[1]);
    }
    days.push(...week.forms.flatMap(f=>f.requestedDays??[]));
    if (days.some(day => day && (day < data.start || day > data.end))) throw Error('Hay registros fuera de las nuevas fechas. Elige un rango que los incluya.');
    if(!week.closed && data.target!==undefined){
      if(data.target!=='' && !decimal.test(data.target)) throw Error('Objetivo UF inválido.');
      week.target=data.target===''?null:Number(data.target);
    }
    Object.assign(week, { start_date:data.start, end_date:data.end });
    if (week.closed) {
      const revisions = history[week.id] ??= [];
      revisions.unshift({ revision:(revisions[0]?.revision ?? 0) + 1, close_date:revisions[0]?.close_date ?? data.end,
        reason:'Corrección de fechas de la semana', snapshot:structuredClone(weekDetail(week)) });
    }
    return {};
  }
  if (week.closed) throw Error('La semana está cerrada.');
  const form = week.forms.find(item => item.id === data.form);
  if (['link', 'revoke', 'manual', 'review'].includes(action) && (!form || form.version !== Number(data.version))) {
    throw Error('El formulario cambió. Actualiza la semana.');
  }
  switch (action) {
    case 'link': {
      if(data.days!==undefined){
        const days=[...new Set(data.days)].sort();
        if(!days.length||days.some(day=>!validRange(day,day)||day<week.start_date||day>week.end_date))
          throw Error('Elige al menos un día dentro de la semana.');
        if((form.reported??[]).some(row=>row.day&&!days.includes(row.day)))
          throw Error('La selección debe incluir los días que el coordinador ya registró.');
        form.requestedDays=days;
      }
      const token = createToken();
      form.expires = new Date(Date.now() + 7 * 86400000).toISOString();
      if (['No generado', 'Revocado'].includes(form.state)) form.state = 'Enlace generado';
      form.version++;
      (state.formLinks ??= {})[form.id] = { token, expires:form.expires };
      return { token };
    }
    case 'revoke':
      if (state.formLinks) delete state.formLinks[form.id];
      form.expires = null;
      if (!['Recibido','Aprobado'].includes(form.state)) form.state = 'Revocado';
      form.version++;
      return {};
    case 'projection':
    case 'save':
      for (const { id, cells, version } of data.changes) {
        const row = week.forms.find(item => item.id === id);
        if (!row || row.version !== version) throw Error('La proyección cambió. Actualiza la semana.');
        for (const [key, value] of Object.entries(cells)) {
          if (value !== '' && !decimal.test(value)) throw Error('Ingresa una cifra válida de hasta dos decimales.');
          if (key.startsWith('ufDay:') || key.startsWith('day:')) {
            const day = key.split(':')[1];
            if (day < week.start_date || day > week.end_date) throw Error('La fecha de UF debe estar dentro de la semana.');
          }
          if (value === '') delete row.projection[key];
          else row.projection[key] = Number(value);
        }
        row.version++;
      }
      return { saved: true };
    case 'manual':
    case 'review':
      if (data.decision === 'return') {
        Object.assign(form, { state: 'Devuelto', reason: data.reason, approved: null });
      } else {
        Object.assign(form, { state: 'Aprobado', reason: null, approved: data.rows ?? form.reported });
      }
      form.version++;
      return {};
    case 'minute': {
      const { tasks = [], ...record } = data;
      const minute = replaceRecord(week.minutes, record);
      for (const task of tasks) replaceRecord(week.tasks, { ...task, minute: minute.id, status: 'Pendiente' });
      return minute;
    }
    case 'task':
      return replaceRecord(week.tasks, { ...data, status: 'Pendiente' });
    case 'status':
      return replaceRecord(week.tasks, { ...week.tasks.find(task => task.id === data.id), ...data });
    case 'close':
      if (!data.acceptReceived && week.forms.some(f=>f.state==='Recibido')) throw Error('Revisa las respuestas recibidas antes de archivar.');
      for(const f of week.forms) if(f.state==='Recibido') {
        f.approved=structuredClone(f.reported);
        f.state='Aprobado';
        f.approvedAtClose=true;
      }
      week.closed = true;
      for (const item of week.forms) {
        item.expires = null;
        if (state.formLinks) delete state.formLinks[item.id];
      }
      history[week.id] = [{ revision: 1, close_date: data.date, reason: data.reason, snapshot: structuredClone(weekDetail(week)) }];
      return {};
    default:
      throw Error('Acción no disponible en este espacio.');
  }
}

export function belongsToPeriod(week, period) {
  return week.month ? week.month === period.month : week.start_date >= period.start && week.end_date <= period.end;
}
export { openPublicWorkspace, update };
