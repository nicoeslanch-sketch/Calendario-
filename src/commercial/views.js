import {
  UNITS,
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
import { morning, monthMatrix, groupedHistory } from './overview.js';
import { projectionMatrix } from './projection.js';
import { dailyUfView } from './uf-daily-view.js';
import { monthlyGoalsView } from './monthly-goals.js';
import { sectionKeys } from './sections.js';

const tabs = [
  'Calendario',
  'Mi dotación',
  'Proyección semanal',
  'Entrevistas',
  'Minutas y compromisos',
  'Historial y reportes',
];
const navIcons = ['calendar', 'people', 'chart', 'clock', 'clipboard', 'file'];
const descriptions = [
  'Entrevistas programadas con coordinadores',
  'Coordinadores, ejecutivos y enlaces de registro',
  'Planificación por coordinador y fuente de venta',
  'Registro y revisión de gestiones comerciales',
  'Reuniones, acuerdos y tareas de seguimiento',
  'Consulta cierres y descarga informes consolidados',
];
const tr = (cols, attributes = '') => `<tr${attributes}>${cols.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const title = (heading, controls = '') =>
  `<div class="sectionhead"><h2>${esc(heading)}</h2><div class="actions">${controls}</div></div>`;
const projectionSections = [
  ['summary', 'Proyección'], ['goals', 'Metas mensuales'], ['daily', 'UF por día'], ['forms', 'Formularios'],
];
const actionMenu = (label, buttons) => `<details class="action-menu"><summary class="button">${esc(label)}</summary>
  <div class="action-menu-options">${buttons}</div></details>`;
function shell(s, content) {
  const useWeek = s.tab >= 2 && s.tab <= 4;
  const help = '/?ayuda&unidad=' + encodeURIComponent(s.unit) + (s.publicAccess ? '&publico=1' : '') +
    '&seccion=' + sectionKeys[s.tab] + '#' + sectionKeys[s.tab];
  return `<div class="layout"><aside><a href="/?inicio" class="brand"><img src="/icons/parque-del-recuerdo.png" alt=""><strong>Parque del Recuerdo</strong></a><div class="sideTitle">Workspace Comercial</div>
    <nav aria-label="Secciones comerciales">${tabs.map((t, i) => `<button data-tab="${i}" aria-current="${s.tab === i ? 'page' : 'false'}"><span class="nav-icon nav-${navIcons[i]}" aria-hidden="true"></span>${t}</button>`).join('')}</nav>
    <label class="mobile-sections">Sección comercial<select id="commercial-section">${options(tabs.map((t,i) => [String(i),t]),String(s.tab))}</select></label>
    <div class="identity"><strong>${s.data.admin ? 'Administrador comercial' : esc(UNITS[s.unit])}</strong><small>${esc(s.unit)}</small>${s.publicAccess ? '<a href="/?inicio">Volver a los perfiles</a>' : '<button data-action="logout">Cerrar sesión</button>'}</div></aside>
    <main><header class="page-context"><span>PDR · Workspace Comercial</span><a class="commercial-help-link" href="${esc(help)}">Ayuda</a></header>
    ${s.publicAccess ? `<div class="public-banner"><span>${s.legacy ? 'Espacio anterior · <a href="/?unidad='+s.unit+'&amp;publico=1">Volver a la unidad</a>' : 'Unidad compartida · '+esc(s.unit)+(s.hasLegacy?' · <a href="/?unidad='+s.unit+'&amp;publico=1&amp;anterior=1&amp;seccion=historial">Mis semanas anteriores</a>':'')} <small data-sync-state role="status"></small></span>${action('workspace-link', 'Enlace de trabajo')}</div>` : ''}
    <section class="page-title"><div><h1>${tabs[s.tab]}${s.tab < 2 ? ' – ' + esc(s.unit) : ''}</h1><p>${descriptions[s.tab]}</p></div>
      ${s.tab === 0 ? action('new-event', 'Agendar y organizar', s.day, true) : ''}
      </section>
    ${s.data.admin || useWeek || (s.publicAccess && s.tab === 5) ? `<div class="toolbar week-controls">
      ${s.publicAccess && s.tab >= 2 ? `<label>Mes comercial<select id="commercial-period"><option value="">Todas las semanas</option>${options(s.data.periods.map(p => [p.month, p.month+' · '+showDay(p.start)+' – '+showDay(p.end)]),s.period)}<option value="new">Definir mes comercial…</option></select></label>` : ''}
      ${useWeek ? `<label>Semana <select id="week">
      ${s.data.weeks.length ? options(s.data.weeks.map(w => [w.id, labelWeek(w)]),s.week?.id) : '<option value="" disabled selected>Sin semanas registradas</option>'}
      <option value="new">+ Crear semana…</option>
      </select></label>` : ''}
      ${s.data.admin ? `<label>Equipo <select id="unit">${options(Object.keys(UNITS),s.unit)}</select></label>` : ''}
      ${useWeek && s.week ? badge(s.week.closed?'Cerrada':'Abierta') : ''}
      ${s.publicAccess && [2,5].includes(s.tab) && (s.period || (s.week && useWeek)) ? actionMenu('Gestionar fechas',
        (s.period ? action('edit-period','Editar fechas del mes',s.period) + action('delete-period','Eliminar mes comercial',s.period) : '') +
        (useWeek && s.week ? action('edit-week','Editar fechas de la semana',s.week.id) + action('delete-week','Eliminar semana',s.week.id) : '')) : ''}
    </div>` : ''}
    ${s.publicAccess && s.tab>=2 && s.tab<=4 && s.week?.forms.some(f=>f.state==='Recibido')?'<p class="notice">Cifras preliminares · Incluyen formularios recibidos pendientes de aprobación.</p>':''}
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
      action: 'event-detail',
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
  const range = s.mode === 'Semana' ? `${showDay(start)} – ${showDay(offsetDay(start, 6))}` : monthLabel;
  const controls = `<div class="calendar-toolbar"><div class="actions"><button data-action="prev" aria-label="Anterior">‹</button><button data-action="next" aria-label="Siguiente">›</button>${action('today','Hoy')}</div><strong>${esc(range)}</strong><select aria-label="Vista" id="mode">${options(['Mes', 'Semana', 'Lista'], s.mode)}</select></div>`;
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
  return morning(s) + '<section class="screen-panel calendar-panel">' + controls + body + '</section>';
}
function roster(s) {
  const showAll = s.rosterFilter === 'all';
  const showInactive = s.rosterFilter === 'inactive';
  const live = s.data.roster.filter((m) => !['Inactivo','Finiquitado'].includes(m.status)),
    cs = live.filter((m) => !m.parent),
    es = live.filter((m) => m.parent),
    displayed = showAll ? s.data.roster : s.data.roster.filter(m => (m.status !== 'Activo') === showInactive);
  const list = s.data.roster.filter(
    (m) =>
      !m.parent && (displayed.includes(m) || displayed.some(e => e.parent === m.id)) &&
      (!s.search ||
        [m, ...displayed.filter((e) => e.parent === m.id)].some((e) =>
          e.name.toLocaleLowerCase().includes(s.search.toLocaleLowerCase()),
        )),
  );
  return (
    cards(!showAll&&!showInactive?[
      ['Coordinadores activos',cs.filter(c=>c.status==='Activo').length],
      ['Ejecutivos activos',es.filter(e=>e.status==='Activo').length],
    ]:[
      ['Coordinadores', cs.length],
      ['Ejecutivos contratados', es.length],
      ...['Activo', 'Licencia', 'Curso', 'Vacaciones'].map((k) => [
        k,
        es.filter((e) => e.status === k).length,
      ]),
    ]) +
    title(
      showAll?'Dotación completa':showInactive?'Dotación inactiva':'Dotación vigente',
      action('member', 'Agregar integrante', '', true) +
        action('export-roster', 'Descargar dotación') + (s.publicAccess ? '' : action('import', 'Importar dotación')),
    ) +
    `<div class="toolbar roster-controls"><label>Buscar integrante<input id="search" value="${esc(s.search)}" type="search"></label>
      <div class="roster-filters">
        <label><input id="roster-inactive" type="checkbox" ${showInactive ? 'checked' : ''}> Mostrar inactivos</label>
        <label class="inline-check"><input type="checkbox" id="roster-all" ${showAll?'checked':''}> Ver todo</label>
      </div></div>` +
    (cs.length > 1 && es.length ? '<p class="roster-drag-help">Arrastra la fila de un ejecutivo hasta el nombre de otro coordinador.</p>' : '') +
    '<div data-roster-results>' + (list.length
      ? '<div class="roster-register"><div class="roster-head"><span>Coordinador</span><span>Ejecutivos</span><span>Estado</span></div>' + list
          .map(
            (c) =>
              `<details class="group roster-group" data-roster-coordinator="${esc(c.id)}" ${c.status === 'Activo' ? 'data-roster-drop' : ''} ${showAll || showInactive || s.search || s.rosterOpen.has(c.id) ? 'open' : ''}>
                <summary><span>${esc(c.name)}</span><small>${displayed.filter((e) => e.parent === c.id).length} ejecutivos${showAll?' · '+['Activo','Licencia','Curso','Vacaciones','Inactivo','Finiquitado'].map(k=>[k,displayed.filter(e=>e.parent===c.id&&e.status===k).length]).filter(([,n])=>n).map(([k,n])=>k+' '+n).join(' · '):''}</small>${badge(c.availabilityOnly ? 'Fuera de actividad' : c.status)}</summary>
                <div class="actions">${action('member', 'Editar coordinador', c.id)}${['Inactivo','Finiquitado'].includes(c.status) ? '' : action('add-exec', 'Agregar ejecutivo', c.id)}</div>${table(
                ['Ejecutivo', 'Estado', 'Vigencia', 'Acciones'],
                displayed
                  .filter((e) => e.parent === c.id)
                  .map((e) => {
                    const active = !['Inactivo','Finiquitado'].includes(e.status);
                    const movable = active && cs.length > 1;
                    return tr([
                      `${movable ? '<span class="roster-grip" aria-hidden="true">⠿</span>' : ''}<span>${esc(e.name)}</span>`,
                      badge(e.availabilityOnly ? 'Fuera de actividad' : e.status),
                      showDay(e.effective),
                      `<div class="roster-row-actions">${action('member', 'Editar', e.id)}${movable ? action('move-exec', 'Mover', e.id) : ''}
                        ${active ? action('remove-exec', 'Eliminar', e.id) : ''}</div>`,
                    ], movable ? ` draggable="true" data-executive-drag="${esc(e.id)}"` : '');
                  })
                  .join(''),
              )}</details>`,
          )
          .join('') + '</div>'
      : empty('No hay integrantes para este filtro.')) + '</div>'
  );
}
function projection(s) {
  const w = s.week;
  const buttons = (f) =>
    action('review','Revisar respuesta',f.id) + action('preview-form', 'Ver formulario', f.id) + (w.closed
      ? ''
      : action('link', 'Enviar formulario', f.id, true) + actionMenu('Más acciones',
        action('manual', 'Editar detalle', f.id) + (f.expires ? action('revoke', 'Revocar enlace', f.id) : '')));
  const dates = [];
  if (w && s.publicAccess) {
    for (let day = w.start_date; day <= w.end_date; day = offsetDay(day,1)) dates.push([day, 'Diario · ' + showDay(day)]);
  }
  if(s.team && w) dates.push(['month','Mensual · acumulado']);
  const planDay = dates.some(([day]) => day === s.planDay) ? s.planDay : '';
  const detail = dates.length ? `<div class="toolbar"><label>Completar proyección<select id="plan-day"><option value="">Semanal · toda la semana</option>${options(dates,planDay)}</select></label></div>
    ${w && !w.closed && w.target==null?'<p class="hint">Para definir el objetivo UF, abre Gestionar fechas y edita la semana.</p>':''}
    <p class="hint">Puedes ingresar el total semanal o completar cada día. Al editar un día, la cifra semanal de ese coordinador y columna pasa a ser la suma diaria.</p>` : '';
  const worksheet = planDay==='month' ? detail+monthMatrix(s,w) : w ? detail + projectionMatrix(w, s.projectionChanges,planDay) +
    (w.catalog.some((c) => !c.grouping)
      ? '<p class="hint">Los totales incluyen las fuentes sin agrupación asignada.</p>'
      : '') : empty('Elige «Crear semana» en el selector de Semana.');
  const forms = w ? title('Formularios por coordinador', w.forms.length && !w.closed ? action('batch-links', 'Enviar formularios', '', true) : '') +
    w.forms
      .map(
        (f) =>
          `<details class="group"><summary>${esc(f.name)} ${badge(statusLabel(f))} ${Object.keys(f.projection??{}).length?badge('Ajuste manual'):''}</summary><div class="actions">${buttons(f)}</div>${table(
            ['Ejecutivo', 'Estado', 'Entrevistas realizadas', 'UF vendidas'],
            f.roster
              .map((e) => {
                const t = totals((f.approved ?? []).filter((r) => r.executive === e.id));
                return tr([esc(e.name), esc(e.status), fmt(t.real), fmt(t.ufReal)]);
              })
              .join(''),
          )}</details>`,
      )
      .join('') : '';
  const panes = {
    summary: worksheet,
    goals: monthlyGoalsView(s.goalMonth,s.monthlyGoals,s.period),
    daily: w ? dailyUfView(w, s.projectionChanges) : '',
    forms,
  };
  const sections = projectionSections.filter(([id]) => w || id === 'summary' || id === 'goals');
  return `<div class="projection-sections" role="group" aria-label="Vistas de proyección">
      ${sections.map(([id,label]) => `<button type="button" data-projection-section="${id}" aria-pressed="${s.projectionSection === id}">${label}</button>`).join('')}
    </div>${sections.map(([id]) => `<div data-projection-pane="${id}" ${s.projectionSection === id ? '' : 'hidden'}>${panes[id]}</div>`).join('')}`;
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
    title('Respuestas de coordinadores',action('inbox','Ver todos los formularios',w.id)) +
    table(['Coordinador','Estado','Gestiones informadas',''],w.forms.map(f=>tr([
      esc(f.name),badge(statusLabel(f)),f.reported.length,action('review','Revisar respuesta',f.id),
    ])).join('')) +
    title(
      'Entrevistas de jefatura',
      w.closed ? '' : action('new-interview', 'Programar entrevista', w.start_date),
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
      (s.publicAccess && s.data.weeks.length ? action('mail-report', 'Enviar reporte semanal') : '') + action('report-preview', 'Vista previa') +
        actionMenu('Descargar', action('export-xlsx', 'Descargar Excel') + action('export-pdf', 'Descargar PDF')),
    ) +
    `<div class="toolbar"><label>Desde <input type="date" id="from" value="${esc(s.from)}"></label><label>Hasta <input type="date" id="to" value="${esc(s.to)}"></label></div>` +
    groupedHistory(s, weeks=> table(
      ['Seleccionar', 'Semana', 'Período', 'Estado', 'Entrevistas', 'UF real', 'Cumplimiento', 'Acciones'],
      weeks
        .map((w) => {
          const report = s.reports.get(w.id);
          const completion = ratio(report?.ufReal,w.target);
          return tr([
            `<input type="checkbox" aria-label="Seleccionar ${labelWeek(w)}" data-week-id="${esc(w.id)}" ${s.selected.has(w.id) ? 'checked' : ''}>`,
            action('open-week', labelWeek(w), w.id),
            esc(w.period),
            badge(w.closed ? 'Cerrada' : 'Abierta'),
            fmt(report?.interviews),
            fmt(report?.ufReal),
            completion == null ? '—' : fmt(completion)+' %',
            (s.legacy?action('transfer','Copiar a la unidad',w.id):'')+action('history', 'Ver cierres', w.id) + (s.publicAccess ? action('edit-week','Editar fechas de la semana',w.id) + action('delete-week', 'Eliminar semana y reporte', w.id) : ''),
          ]);
        })
        .join(''),
    )) +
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
  const content = (s.tab === 3 || s.tab === 4) && !s.week
    ? empty('Elige «Crear semana» en el selector de Semana.')
    : renderer(s);
  return shell(
    s,
    content,
  );
}

export { view, tr, roster };
