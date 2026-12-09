import { dailyUfForForm, sumUf as sumCells } from './uf-daily.js';

const UNITS = { PIONEROS: 'Rodolfo Bravo', MATRIX: 'Mauricio Segura', OLIMPO: 'Manuel Olmedo' };
const GROUPS = ['PORTEO', 'REFERIDO', 'REMOTO', 'BASE MARC', 'TURNO', 'MALL', 'FYCE'];
const metrics = {
  plan: 'Entrevistas proyectadas',
  real: 'Entrevistas realizadas',
  pending: 'Entrevistas pendientes',
  p: 'P · Proyección',
  r: 'R · Real',
  ufPlan: 'UF proyectadas',
  ufReal: 'UF vendidas',
  smad: 'SMAD informado',
};
const esc = (value = '') =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const fmt = (n) => (n == null ? '—' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(n));
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format(new Date());
const isoDay = (date) => date.toISOString().slice(0, 10);
const offsetDay = (day, delta) => isoDay(new Date(Date.parse(day + 'T12:00:00Z') + delta * 86400000));
const showDay = (day) => (day ? day.slice(0, 10).split('-').reverse().join('/') : '—');
const monday = (day) => offsetDay(day, -((new Date(day + 'T12:00Z').getUTCDay() + 6) % 7));
const labelWeek = (w) => `${showDay(w.start_date)} – ${showDay(w.end_date)}`;
function totals(rows) {
  const sum = {};
  for (const key of Object.keys(metrics).filter((k) => k !== 'smad')) {
    const values = rows.map((r) => r[key]).filter((v) => v !== '' && v != null);
    sum[key] = values.length
      ? values.reduce((total, n) => total + Math.round(Number(n) * 100), 0) / 100
      : null;
  }
  return sum;
}
const approved = (w) => w.forms.flatMap((f) => f.approved ?? []);
function projectionRow(form, catalog, changes = {}) {
  const manual = { ...form.projection, ...changes };
  const rows = form.approved ?? [];
  function weeklyValue(metric, records) {
    if (manual[metric] != null && manual[metric] !== '') return Number(manual[metric]);
    const byDate = new Map();
    const field = metric.includes(':') ? metric.split(':')[1] : metric;
    for (const row of records) {
      if (row[field] != null && row[field] !== '') byDate.set(row.day, sumCells([byDate.get(row.day),row[field]]));
    }
    for (const [key,value] of Object.entries(manual)) {
      if (key.startsWith('day:') && key.slice(15) === metric && value != null && value !== '') byDate.set(key.slice(4,14),Number(value));
    }
    return sumCells([...byDate.values()]);
  }
  const cells = Object.fromEntries(GROUPS.flatMap((group) => {
    const records = rows.filter((r) => catalog.find((s) => s.name === r.source)?.grouping === group);
    return ['p', 'r'].map((kind) => {
      const key = `${group}:${kind}`;
      return [key, weeklyValue(key, records)];
    });
  }));
  const ungrouped = totals(rows.filter((row) => !catalog.find((s) => s.name === row.source)?.grouping));
  for (const kind of ['p', 'r']) {
    cells[kind] = sumCells([...GROUPS.map((group) => cells[`${group}:${kind}`]), ungrouped[kind]]);
  }
  cells.ufPlan = weeklyValue('ufPlan', rows);
  cells.ufReal = manual.ufReal != null && manual.ufReal !== '' ? manual.ufReal : dailyUfForForm(form, changes).total;
  cells.smad = manual.smad === '' ? null : manual.smad ?? null;
  return cells;
}
function projectionTotals(week, changes = {}) {
  const rows = week.forms.map((form) => projectionRow(form, week.catalog, changes[form.id]));
  return Object.fromEntries([...GROUPS.flatMap((g) => [`${g}:p`, `${g}:r`]), 'p', 'r', 'ufPlan', 'ufReal']
    .map((key) => [key, sumCells(rows.map((row) => row[key]))]));
}
const ratio = (a, b) => (a != null && b > 0 ? (100 * a) / b : null);
const option = (value, text, selected) =>
  `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(text)}</option>`;
const options = (items, selected) =>
  items.map((x) => (Array.isArray(x) ? option(x[0], x[1], selected) : option(x, x, selected))).join('');
const statusLabel = (f) =>
  f.expires && new Date(f.expires) < new Date() && !['Recibido', 'Aprobado'].includes(f.state)
    ? 'Vencido'
    : f.state;
const field = (name, label, type = 'text', value = '', attrs = '') =>
  `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const select = (name, label, items, selected = '', attrs = '') =>
  `<label>${esc(label)}<select name="${name}" ${attrs}>${options(items, selected)}</select></label>`;
const area = (name, label, value = '', required = false) =>
  `<label class="wide">${esc(label)}<textarea name="${name}" rows="3" maxlength="4000" ${required ? 'required' : ''}>${esc(value)}</textarea></label>`;
const action = (name, label, id = '', primary = false) =>
  `<button type="button" class="${primary ? 'primary' : ''}" data-action="${name}" data-id="${esc(id)}">${esc(label)}</button>`;
const table = (head, body) =>
  `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
const badge = (label) => {
  const tone = /Pendiente|Vencido|Atrasado|Devuelto|Licencia/.test(label) ? 'wait'
    : /No generado|Inactivo|Revocado|Cancelado/.test(label) ? 'neutral' : 'success';
  return `<span class="tag" data-tone="${tone}">${esc(label)}</span>`;
};
const empty = (message) => `<p class="empty">${esc(message)}</p>`;
const cards = (pairs) =>
  `<section class="stats">${pairs.map(([l, v]) => `<article><small>${esc(l)}</small><strong>${esc(v)}</strong></article>`).join('')}</section>`;

export {
  UNITS,
  GROUPS,
  metrics,
  esc,
  fmt,
  today,
  isoDay,
  offsetDay,
  showDay,
  monday,
  labelWeek,
  totals,
  approved,
  projectionRow,
  projectionTotals,
  ratio,
  option,
  options,
  statusLabel,
  field,
  select,
  area,
  action,
  table,
  badge,
  empty,
  cards,
};
