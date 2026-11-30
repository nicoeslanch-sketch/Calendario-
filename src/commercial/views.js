import {
  UNITS,
  GROUPS,
  esc,
  fmt,
  today,
  offsetDay,
  monday,
  showDay,
  labelWeek,
  totals,
  approved,
  ratio,
  options,
  statusLabel,
  action,
  table,
  badge,
  empty,
  cards,
} from './model.js';

const tabs = [
  'Calendario',
  'Mi dotación',
  'Proyección semanal',
  'Entrevistas',
  'Minutas y compromisos',
  'Historial y reportes',
];
const navIcons = ['▦', '♧', '▥', '◷', '☑', '▤'];
const tr = (cols) => `<tr>${cols.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const title = (heading, controls = '') =>
  `<div class="sectionhead"><h2>${esc(heading)}</h2><div class="actions">${controls}</div></div>`;
function shell(s, content) {
  return `<div class="layout"><aside><a href="/" class="brand"><img src="/icons/parque-del-recuerdo.png" alt="Parque del Recuerdo"></a><div class="sideTitle">Workspace Comercial</div>
    <nav>${tabs.map((t, i) => `<button data-tab="${i}" aria-current="${s.tab === i ? 'page' : 'false'}"><span aria-hidden="true">${navIcons[i]}</span>${t}</button>`).join('')}</nav>
    <div class="identity"><strong>${esc(UNITS[s.unit])}</strong><small>${esc(s.unit)}</small><button data-action="logout">Cerrar sesión</button></div></aside>
    <main><header><span>Santa Clara &nbsp; / &nbsp; Gestión comercial</span><b>${esc(s.unit)}</b></header><h1>${tabs[s.tab]}</h1>
    ${s.data.admin ? `<label class="unitChoice">Unidad <select id="unit">${options(Object.keys(UNITS), s.unit)}</select></label>` : ''}
    ${
      s.tab >= 2 && s.tab <= 4
        ? `<div class="toolbar"><label>Semana comercial <select id="week">${options(
            s.data.weeks.map((w) => [w.id, labelWeek(w)]),
            s.week?.id,
          )}</select></label>${action('new-week', 'Crear semana', '', true)}${s.week ? badge(s.week.closed ? 'Cerrada' : 'Abierta') : ''}</div>`
        : ''
    }
    ${content}</main></div>`;
}
function calendar(s) {
  const day = s.day,
    first = day.slice(0, 7) + '-01',
    start = s.mode === 'Semana' ? monday(day) : monday(first);
  const monthLabel = new Intl.DateTimeFormat('es-CL', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(day + 'T12:00Z'));
  const items = [
    ...s.data.events.map((e) => ({
      day: e.day,
      text: e.begins.slice(0, 5) + ' ' + e.title,
      action: 'event',
      id: e.id,
    })),
    ...s.data.deadlines.map((e) => ({ day: e.day, text: 'Compromiso · ' + e.title })),
    ...s.data.weeks.map((w) => ({
      day: w.end_date,
      text: 'Cierre · ' + w.period,
      action: 'open-week',
      id: w.id,
    })),
  ];
  const entries = (arr) =>
    arr
      .map((e) =>
        e.action
          ? `<button class="event" data-action="${e.action}" data-id="${esc(e.id)}">${esc(e.text)}</button>`
          : `<span class="event">${esc(e.text)}</span>`,
      )
      .join('');
  const controls = `<div class="toolbar">${action('prev', 'Anterior')}${action('today', 'Hoy')}${action('next', 'Siguiente')}<select aria-label="Vista" id="mode">${options(['Mes', 'Semana', 'Lista'], s.mode)}</select></div>`;
  let body;
  if (s.mode === 'Lista') {
    const list = items
      .filter((e) => e.day.startsWith(day.slice(0, 7)))
      .sort((a, b) => a.day.localeCompare(b.day));
    body = list.length
      ? table(['Fecha', 'Actividad'], list.map((e) => tr([showDay(e.day), entries([e])])).join(''))
      : empty('Sin actividades este mes.');
  } else {
    const days =
      s.mode === 'Semana'
        ? 7
        : Math.ceil(
            (((new Date(first + 'T12:00Z').getUTCDay() + 6) % 7) +
              new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).getUTCDate()) /
              7,
          ) * 7;
    body = `<div class="cal-scroll"><div class="calendar">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => `<b>${d}</b>`).join('')}${Array.from(
      { length: days },
      (_, i) => {
        const d = offsetDay(start, i);
        return `<div class="day ${d === today() ? 'current' : ''} ${d.slice(0, 7) !== day.slice(0, 7) ? 'off' : ''}"><button data-action="new-event" data-id="${d}" aria-label="Programar el ${showDay(d)}">${+d.slice(-2)}</button>${entries(items.filter((e) => e.day === d))}</div>`;
      },
    ).join('')}</div></div>`;
  }
  return title(monthLabel, action('new-event', 'Programar actividad', day, true)) + controls + body;
}
function roster(s) {
  const live = s.data.roster.filter((m) => m.status !== 'Inactivo'),
    cs = live.filter((m) => !m.parent),
    es = live.filter((m) => m.parent);
  const list = s.data.roster.filter(
    (m) =>
      !m.parent &&
      (!s.search ||
        [m, ...es.filter((e) => e.parent === m.id)].some((e) =>
          e.name.toLocaleLowerCase().includes(s.search),
        )),
  );
  return (
    cards([
      ['Coordinadores', cs.length],
      ['Ejecutivos vigentes', es.length],
      ...['Activo', 'Licencia', 'Curso', 'Vacaciones'].map((k) => [
        k,
        es.filter((e) => e.status === k).length,
      ]),
    ]) +
    title(
      'Integrantes',
      action('member', 'Agregar integrante', '', true) +
        action('import', 'Importar dotación') +
        action('links', 'Formularios semanales'),
    ) +
    `<div class="toolbar"><label>Buscar integrante<input id="search" value="${esc(s.search)}" type="search"></label></div>` +
    (list.length
      ? list
          .map(
            (c) =>
              `<details class="group" ${s.search ? 'open' : ''}><summary>${esc(c.name)} <small>${es.filter((e) => e.parent === c.id).length} ejecutivos · ${esc(c.status)}</small></summary><div class="actions">${action('member', 'Editar coordinador', c.id)}${action('add-exec', 'Agregar ejecutivo', c.id)}</div>${table(
                ['Ejecutivo', 'Estado', 'Vigencia', ''],
                s.data.roster
                  .filter((e) => e.parent === c.id)
                  .map((e) =>
                    tr([
                      esc(e.name),
                      badge(e.status),
                      showDay(e.effective),
                      action('member', 'Editar', e.id),
                    ]),
                  )
                  .join(''),
              )}</details>`,
          )
          .join('')
      : empty('Agrega el primer coordinador de tu unidad.'))
  );
}
function projection(s) {
  const w = s.week,
    t = totals(approved(w)),
    pct = ratio(t.ufReal, w.target);
  const cols = [
    'Coordinador',
    ...GROUPS.flatMap((g) => [g + ' P', g + ' R']),
    'Total P',
    'Total R',
    'UF proyectadas',
    'UF vendidas',
  ];
  function row(label, rows) {
    const all = totals(rows);
    return tr([
      esc(label),
      ...GROUPS.flatMap((g) => {
        const vals = totals(rows.filter((r) => w.catalog.find((c) => c.name === r.source)?.grouping === g));
        return [fmt(vals.p), fmt(vals.r)];
      }),
      fmt(all.p),
      fmt(all.r),
      fmt(all.ufPlan),
      fmt(all.ufReal),
    ]);
  }
  const buttons = (f) =>
    w.closed
      ? ''
      : action('link', 'Generar enlace', f.id) +
        (f.expires ? action('revoke', 'Revocar', f.id) : '') +
        action('manual', 'Editar detalle', f.id);
  return (
    cards([
      ['Objetivo UF', fmt(w.target)],
      ['UF vendidas', fmt(t.ufReal)],
      ['Cumplimiento UF', pct == null ? '—' : fmt(pct) + ' %'],
      ['Aprobados', w.forms.filter((f) => f.approved != null).length + ' / ' + w.forms.length],
    ]) +
    title('Consolidado aprobado', w.closed ? '' : action('close', 'Revisar y cerrar', '', true)) +
    table(
      cols,
      w.forms.map((f) => row(f.name, f.approved ?? [])).join('') + row('Total ' + s.unit, approved(w)),
    ) +
    (w.catalog.some((c) => !c.grouping)
      ? '<p class="hint">Los totales incluyen las fuentes sin agrupación asignada.</p>'
      : '') +
    title(
      'Formularios por coordinador',
      w.closed ? '' : action('batch-links', 'Generar enlaces individuales'),
    ) +
    w.forms
      .map(
        (f) =>
          `<details class="group"><summary>${esc(f.name)} ${badge(statusLabel(f))}</summary><div class="actions">${buttons(f)}</div>${table(
            ['Ejecutivo', 'Estado', 'Entrevistas realizadas', 'UF vendidas'],
            f.roster
              .map((e) => {
                const t = totals((f.approved ?? []).filter((r) => r.executive === e.id));
                return tr([esc(e.name), esc(e.status), fmt(t.real), fmt(t.ufReal)]);
              })
              .join(''),
          )}</details>`,
      )
      .join('')
  );
}
function interviews(s) {
  const w = s.week,
    all = totals(approved(w));
  return (
    cards([
      ['Entrevistas proyectadas', fmt(all.plan)],
      ['Realizadas', fmt(all.real)],
      ['Pendientes', fmt(all.pending)],
      ['UF vendidas', fmt(all.ufReal)],
    ]) +
    title('Respuestas de coordinadores') +
    table(
      ['Coordinador', 'Estado', 'Gestiones informadas', ''],
      w.forms
        .map((f) =>
          tr([
            esc(f.name),
            badge(statusLabel(f)),
            f.reported.length,
            action('review', 'Revisar respuesta', f.id),
          ]),
        )
        .join(''),
    ) +
    title(
      'Entrevistas de jefatura',
      w.closed ? '' : action('new-event', 'Programar entrevista', w.start_date),
    ) +
    table(
      ['Fecha', 'Hora', 'Actividad', 'Estado'],
      w.events
        .filter((e) => e.kind === 'Entrevista')
        .map((e) =>
          tr([showDay(e.day), esc(e.begins.slice(0, 5)), action('event', e.title, e.id), badge(e.status)]),
        )
        .join(''),
    )
  );
}
function minutes(s) {
  const w = s.week;
  return (
    title('Minutas de la semana', w.closed ? '' : action('minute', 'Crear minuta', '', true)) +
    (w.minutes.length
      ? w.minutes
          .map(
            (m) =>
              `<details class="group"><summary>${esc(m.title)} <small>${showDay(m.day)}</small></summary>${['participants', 'goals', 'topics', 'agreements', 'notes'].map((k, i) => (m[k] ? `<p><strong>${['Asistentes', 'Objetivos', 'Temas tratados', 'Acuerdos', 'Observaciones'][i]}</strong><br>${esc(m[k])}</p>` : '')).join('')}${w.closed ? '' : action('task', 'Asignar compromiso', m.id)}</details>`,
          )
          .join('')
      : empty('Aún no hay minutas guardadas.')) +
    title('Compromisos') +
    table(
      ['Tarea', 'Responsable', 'Plazo', 'Prioridad', 'Estado', ''],
      w.tasks
        .map((t) =>
          tr([
            esc(t.title),
            esc(w.forms.find((f) => f.coordinator === t.coordinator)?.name),
            showDay(t.due),
            esc(t.priority),
            badge(
              t.due < today() && !['Completado', 'Cancelado'].includes(t.status)
                ? 'Atrasado · ' + t.status
                : t.status,
            ),
            w.closed ? '' : action('task-status', 'Actualizar', t.id),
          ]),
        )
        .join(''),
    )
  );
}
function history(s) {
  return (
    title(
      'Semanas de la unidad',
      action('report-preview', 'Vista previa') +
        action('export-xlsx', 'Descargar Excel') +
        action('export-pdf', 'Descargar PDF'),
    ) +
    `<div class="toolbar"><label>Desde <input type="date" id="from" value="${esc(s.from)}"></label><label>Hasta <input type="date" id="to" value="${esc(s.to)}"></label></div>` +
    table(
      ['Seleccionar', 'Semana', 'Período', 'Estado', 'Versiones'],
      s.data.weeks
        .filter((w) => (!s.from || w.end_date >= s.from) && (!s.to || w.start_date <= s.to))
        .map((w) =>
          tr([
            `<input type="checkbox" aria-label="Seleccionar ${labelWeek(w)}" data-week-id="${esc(w.id)}" ${s.selected.has(w.id) ? 'checked' : ''}>`,
            action('open-week', labelWeek(w), w.id),
            esc(w.period),
            badge(w.closed ? 'Cerrada' : 'Abierta'),
            action('history', 'Ver cierres', w.id),
          ]),
        )
        .join(''),
    ) +
    (s.data.admin
      ? title(
          'Administración',
          action('source', 'Catálogo de fuentes') + action('access', 'Gestionar permisos'),
        )
      : '')
  );
}
function view(s) {
  const renderer = [calendar, roster, projection, interviews, minutes, history][s.tab];
  return shell(
    s,
    s.tab >= 2 && s.tab <= 4 && !s.week ? empty('Crea la primera semana para comenzar.') : renderer(s),
  );
}

export { view, tr };
