import { GROUPS, approved, monday, offsetDay, projectionTotals, today, totals } from './model.js';
import { dailyUfForForm, sumUf } from './uf-daily.js';

function createDemo(unit, coordinatorNames, captureParams = null) {
  const start = monday(today());
  const end = offsetDay(start, 6);
  const roster = coordinatorNames.flatMap((name, index) => {
    const coordinator = 'coord-' + (index + 1);
    return [
      { id: coordinator, name, status: 'Activo', effective: start },
      { id: 'agent-' + (index + 1), name: 'Ejecutivo de ejemplo ' + (index + 1), status: 'Activo', parent: coordinator, effective: start },
    ];
  });
  const catalog = GROUPS.map(group => ({ name: group, grouping: group }));
  const meetings = [
    { id: 'event-a', title: 'Entrevista de seguimiento', kind: 'Entrevista', day: start,
      coordinator: 'coord-1', begins: '10:00', ends: '10:30', status: 'Realizada', goal: 'Revisar avance de la semana' },
    { id: 'event-b', title: 'Revisión de proyección', kind: 'Reunión', day: offsetDay(start, 3),
      coordinator: 'coord-2', begins: '09:30', ends: '10:00', status: 'Programada', goal: 'Revisar compromisos' },
  ];
  const history = new Map();
  const goals = new Map();
  const weeks = [];
  const formFor = (member, rows = null) => ({
    id: crypto.randomUUID(), coordinator: member.id, name: member.name,
    roster: roster.filter(person => person.parent === member.id && person.status !== 'Inactivo'),
    approved: rows, reported: rows ?? [], projection: {}, state: rows ? 'Aprobado' : 'No generado', version: 0,
  });
  function activeForms() {
    return roster.filter(member => !member.parent && member.status !== 'Inactivo').map(member => formFor(member));
  }
  function exampleWeek(weekStart, period, closed = false) {
    const forms = activeForms();
    const examples = [[24.5, 38, 19.75], [16, 28.25, 35], [20, 34.5, 25], [31, 23.5, 28], [19, 29, 33.5], [30, 26, 18.5]];
    for (const [index, form] of forms.entries()) {
      const rows = examples[index % examples.length].map((ufReal, day) => ({
        executive: form.roster[0].id, day: offsetDay(weekStart, day),
        status: 'Gestión', source: GROUPS[index % GROUPS.length], ufReal, ufPlan: 35, real: 1, plan: 2, p: 2, r: 1,
      }));
      Object.assign(form, { approved: rows, reported: rows, state: 'Aprobado' });
    }
    const week = {
      id: crypto.randomUUID(), unit, start_date: weekStart, end_date: offsetDay(weekStart, 6),
      period, target: forms.length * 110, closed, catalog, forms, minutes: [], tasks: [], events: [],
    };
    weeks.push(week);
    return week;
  }
  const current = exampleWeek(start, 'Semana de demostración');
  for (const [index, form] of current.forms.entries()) {
    goals.set(today().slice(0,7) + ':' + form.coordinator, { target:120 + (index % 3) * 15, version:1 });
  }
  current.minutes.push({
    id: 'minute-a', title: 'Seguimiento comercial', day: start, participants: current.forms.slice(0,2).map(form => form.name).join(', '),
    goals: 'Revisar avance por jornada', agreements: 'Actualizar la proyección antes del cierre',
  });
  current.tasks.push({
    id: 'task-a', minute: 'minute-a', title: 'Actualizar proyección', coordinator: 'coord-1',
    due: offsetDay(start, 4), priority: 'Media', status: 'Pendiente',
  });
  const previous = exampleWeek(offsetDay(start, -7), 'Semana anterior de ejemplo', true);
  history.set(previous.id, [{ revision: 1, close_date: previous.end_date, snapshot: structuredClone(previous) }]);
  function weekDetail(week) {
    return { ...week, events: meetings.filter(event => event.day >= week.start_date && event.day <= week.end_date) };
  }
  function saveProjection(week, data) {
    for (const { id, cells } of data.changes) {
      const form = week.forms.find(item => item.id === id);
      for (const [key, value] of Object.entries(cells)) {
        if (value === '') delete form.projection[key];
        else form.projection[key] = Number(value);
      }
      form.version++;
    }
    return { saved: true };
  }
  function replaceRecord(list, data) {
    const { id = crypto.randomUUID() } = data;
    const index = list.findIndex(record => record.id === id);
    const item = { ...data, id };
    if (index < 0) list.push(item);
    else list[index] = item;
    return item;
  }
  function request(action, data = {}) {
    if (action === 'load') {
      const deadlines = weeks.flatMap(week => week.tasks).filter(task => !['Completado','Cancelado'].includes(task.status));
      return {
        admin: false, roster, events: meetings, sources: catalog,
        weeks: weeks.map(({ id, start_date, end_date, period, target, closed }) => ({ id, start_date, end_date, period, target, closed }))
          .sort((a, b) => b.start_date.localeCompare(a.start_date)),
        deadlines: deadlines.map(task => ({ day: task.due, title: task.title })),
      };
    }
    if (action === 'report_index') return weeks.map(week => ({
      id: week.id, interviews: totals(approved(week)).real, ufReal: projectionTotals(week).ufReal,
    }));
    if (action === 'monthly_goals') {
      return roster.filter(member => !member.parent && member.status !== 'Inactivo').map(member => {
        const goal = goals.get(data.month + ':' + member.id);
        const amounts = weeks.flatMap(week => week.forms
          .filter(form => form.coordinator === member.id)
          .flatMap(form => [...dailyUfForForm(form).byDay]
            .filter(([day]) => day.startsWith(data.month + '-')).map(([,amount]) => amount)));
        return { id:member.id,name:member.name,target:goal?.target??null,version:goal?.version??0,actual:sumUf(amounts)??0 };
      });
    }
    if (action === 'save_goal') {
      goals.set(data.month + ':' + data.coordinator, {
        target: data.target === '' ? null : Number(data.target),
        version: Number(data.version) + 1,
      });
      return { saved:true };
    }
    const week = weeks.find(item => item.id === data.week);
    if (action === 'week') return weekDetail(week);
    if (action === 'history') return history.get(week.id) ?? [];
    if (week?.closed && !['member','event','new_week'].includes(action)) throw Error('La semana está cerrada.');
    switch (action) {
      case 'member':
        return replaceRecord(roster, data);
      case 'event':
        if (data.begins >= data.ends) throw Error('La hora de término debe ser posterior al inicio.');
        return replaceRecord(meetings, data);
      case 'new_week':
        if (data.end < data.start || data.end > offsetDay(data.start, 90)) throw Error('Revisa las fechas de la semana.');
        if (weeks.some(item => data.start <= item.end_date && data.end >= item.start_date)) {
          throw Error('Las fechas coinciden con una semana existente. Selecciona otra semana.');
        }
        return replaceRecord(weeks, {
          unit, start_date: data.start, end_date: data.end, period: data.period, target: data.target || null,
          closed: false, catalog, forms: activeForms(), minutes: [], tasks: [],
        });
      case 'projection':
      case 'save':
        return saveProjection(week, data);
      case 'manual':
      case 'review': {
        const form = week.forms.find(item => item.id === data.form);
        if (data.decision === 'return') {
          Object.assign(form, { state: 'Devuelto', reason: data.reason, approved: null });
        } else {
          Object.assign(form, { state: 'Aprobado', reason: null, approved: data.rows ?? form.reported });
        }
        return {};
      }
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
        history.set(week.id, [{ revision: 1, close_date: data.date, reason: data.reason, snapshot: structuredClone(weekDetail(week)) }]);
        return {};
      default:
        throw Error('Acción disponible con el acceso de trabajo.');
    }
  }
  const selected = captureParams?.get('coordinador');
  const index = selected == null ? 0 : Number(selected);
  const sample = { ...current.forms[index], reported: [], version: 0, state: 'Enlace generado' };
  const sampleStart = captureParams?.get('inicio') ?? start;
  const sampleEnd = captureParams?.get('termino') ?? end;
  const days = [sampleStart, sampleEnd];
  if (captureParams && (!Number.isInteger(index) || !sample.roster ||
    !days.every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && offsetDay(day, 0) === day) ||
    sampleEnd < sampleStart || sampleEnd > offsetDay(sampleStart, 90))) {
    throw Error('El enlace del formulario no es válido.');
  }
  function capture(action, data) {
    if (action !== 'read') {
      sample.reported = data.rows;
      sample.version++;
      sample.state = action === 'submit' ? 'Recibido' : 'En edición';
    }
    return {
      name: sample.name, unit, start_date: sampleStart, end_date: sampleEnd, catalog,
      roster: sample.roster, rows: sample.reported, version: sample.version, state: sample.state,
    };
  }

  return {
    request: (action, data) => structuredClone(request(action, data)),
    capture: (action, data) => structuredClone(capture(action, data)),
    coordinatorIndex: (id) => coordinatorNames.findIndex((_, index) => id === 'coord-' + (index + 1)),
  };
}

export { createDemo };
