import { approved, offsetDay, projectionRow, projectionTotals, totals } from './model.js';
import { dailyUfForForm, sumUf } from './uf-daily.js';
import { draftQueue } from './workspace-drafts.js';

const readActions = new Set(['load', 'report_index', 'monthly_goals', 'week', 'history']);
const tokenPattern = /^[a-f0-9]{64}$/;
const decimal = /^(?:\d{1,9}(?:\.\d{1,2})?|\.\d{1,2})$/;
const createToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
  byte.toString(16).padStart(2, '0')).join('');

async function openPublicWorkspace(unit, rpc) {
  const tokenKey = 'pdr-public-workspace:' + unit;
  const incoming = new URLSearchParams(location.hash.slice(1)).get('trabajo');
  if (tokenPattern.test(incoming ?? '')) {
    localStorage.setItem(tokenKey, incoming);
    history.replaceState(null, '', location.pathname + location.search);
  }
  const existing = localStorage.getItem(tokenKey);
  const token = tokenPattern.test(existing ?? '') ? existing : createToken();
  localStorage.setItem(tokenKey, token);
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
    deadlines: weeks.flatMap(week => week.tasks).filter(task => !['Completado', 'Cancelado'].includes(task.status))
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
  if (action === 'period') {
    state.periods ??= [];
    if (!/^\d{4}-\d{2}$/.test(data.month) || !data.start || data.end < data.start ||
        state.periods.some(p => p.month === data.month || (data.start < p.end && data.end > p.start))) throw Error('Revisa el mes y las fechas. Ya existe un período coincidente.');
    state.periods.push({ month:data.month, start:data.start, end:data.end });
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
  if (action === 'new_week') {
    const period = state.periods?.find(p => p.month === data.month);
    if (period && (data.start < period.start || data.end > period.end)) throw Error('La semana debe quedar dentro del mes comercial seleccionado.');
    if (data.end < data.start || data.end > offsetDay(data.start, 90)) throw Error('Revisa las fechas de la semana.');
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
    weeks.splice(weeks.indexOf(week), 1);
    delete history[week.id];
    for (const form of week.forms) if (state.formLinks) delete state.formLinks[form.id];
    for (const key of Object.keys(state.editorDrafts ?? {})) {
      if (key.endsWith(':' + week.id)) delete state.editorDrafts[key];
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
          if (key.startsWith('ufDay:')) {
            const day = key.slice('ufDay:'.length);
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
export { openPublicWorkspace };
