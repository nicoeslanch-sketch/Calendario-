import { esc, metrics, field, select, area, action, totals, fmt } from './model.js';

const statuses = ['Gestión', 'Sin entrevistas', 'Sin ventas', 'Licencia', 'Curso', 'Vacaciones'];
function editor(
  host,
  { roster, catalog, rows, start_date, end_date, requestedDays, onSave, onChange, finalLabel = 'Enviar al jefe', auto = false, preview = false },
) {
  let entries = structuredClone(rows),
    timer,
    queue = Promise.resolve(),
    dirty = false,
    generation = 0;
  const feedback = document.createElement('p');
  feedback.role = 'status';
  const msg = (text) => {
    feedback.textContent = text;
  };
  function add(exec) {
    entries.push({ executive: exec, status: 'Gestión', ...(requestedDays?.length===1?{day:requestedDays[0]}:{}) });
  }
  for (const e of roster) if (!entries.some((r) => r.executive === e.id)) add(e.id);
  function rowHtml(row, i) {
    const numeric = (key) => field(
      key, metrics[key], 'number', row[key],
      `min="0" max="999999999.99" step="${['plan', 'real', 'pending'].includes(key) ? '1' : '0.01'}"`,
    );
    return `<fieldset data-row="${i}" class="capture-row">
      <legend>Gestión ${entries.slice(0, i + 1).filter((r) => r.executive === row.executive).length}</legend>
      <div class="capture-main">${select('status', 'Estado', statuses, row.status)}
        ${requestedDays?.length
          ?select('day','Fecha',[['','Elegir día'],...requestedDays.map(day=>[day,day.split('-').reverse().join('/')])],row.day,'required')
          :field('day', 'Fecha', 'date', row.day, `min="${esc(start_date)}" max="${esc(end_date)}"`)}
        ${select('source', 'Fuente', [['', 'Seleccionar'], ...catalog.map((c) => c.name)], row.source)}
        ${numeric('real')}${field('sales','Ventas cerradas','number',row.sales,'min="0" step="1" max="999999999"')}${numeric('ufReal')}
      </div>
      <details class="capture-extra"><summary>Proyección, observaciones y compromisos</summary><div class="fields">
        ${['plan','pending','p','r','ufPlan','smad'].map(numeric).join('')}
        ${area('notes', 'Observaciones', row.notes)}${area('commitment', 'Compromiso', row.commitment)}
      </div></details>
      ${entries.filter((r) => r.executive === row.executive).length > 1 ? action('remove-row', 'Quitar gestión', String(i)) : ''}</fieldset>`;
  }
  function summary() {
    const t = totals(entries);
    const done = roster.filter((e) =>
      entries.some(
        (r) =>
          r.executive === e.id &&
          (r.status !== 'Gestión' ||
            (r.source && Object.keys(metrics).some((k) => k !== 'smad' && r[k] != null && r[k] !== ''))),
      ),
    ).length;
    return `${done} de ${roster.length} ejecutivos informados · ${fmt(t.real)} entrevistas realizadas · ${fmt(t.ufReal)} UF vendidas`;
  }
  function render() {
    host.innerHTML = `<form class="capture">${roster.map((e,index) => `<details class="executive" ${roster.length === 1 || (preview && index === 0) ? 'open' : ''}><summary>${esc(e.name)} <small>${esc(e.status)}</small></summary>${entries.map((r, i) => (r.executive === e.id ? rowHtml(r, i) : '')).join('')}${action('add-row', '+ Agregar entrevista o gestión', e.id)}</details>`).join('')}
       <div class="capture-footer"><p class="summary"></p><div class="actions">${auto ? action('save-draft', 'Guardar borrador') : ''}<button class="primary" type="submit">${esc(finalLabel)}</button></div></div></form>`;
    host.querySelector('.summary').textContent = summary();
    host.append(feedback);
    if (preview) host.querySelectorAll('input,select,textarea,button').forEach(el => { el.disabled = true; });
  }
  function changed() {
    dirty = true;
    generation++;
    msg('Cambios sin guardar');
    onChange?.(entries);
    clearTimeout(timer);
    if (auto) timer = setTimeout(() => save(false), 1200);
  }
  function save(final) {
    clearTimeout(timer);
    const snapshot = structuredClone(entries),
      version = generation;
    queue = queue.then(async () => {
      if (!host.isConnected) return;
      try {
        host.querySelector('button[type=submit]').disabled = true;
        await onSave(snapshot, final);
        if (generation === version) {
          dirty = false;
          msg(final ? 'Información guardada' : 'Borrador guardado');
        }
      } catch (e) {
        msg(e.message);
      } finally {
        const b = host.querySelector('button[type=submit]');
        if (b) b.disabled = false;
      }
    });
    return queue;
  }
  host.oninput = (e) => {
    const key = e.target.name,
      fs = e.target.closest('[data-row]');
    if (!key || !fs) return;
    entries[Number(fs.dataset.row)][key] = e.target.value;
    host.querySelector('.summary').textContent = summary();
    changed();
  };
  host.onclick = (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (!['add-row', 'remove-row', 'save-draft'].includes(btn.dataset.action)) return;
    e.stopPropagation();
    if (btn.dataset.action === 'save-draft') {
      save(false);
      return;
    }
    let exec = btn.dataset.id;
    if (btn.dataset.action === 'add-row') add(exec);
    else {
      const ix = Number(exec);
      exec = entries[ix].executive;
      entries.splice(ix, 1);
    }
    render();
    host.querySelectorAll('.executive')[roster.findIndex((e) => e.id === exec)].open = true;
    changed();
  };
  host.onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    save(true);
  };
  const warn = (e) => {
    if (dirty && host.isConnected) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  if (!preview) window.addEventListener('beforeunload', warn);
  render();
  return () => {
    clearTimeout(timer);
    window.removeEventListener('beforeunload', warn);
  };
}

export { editor };
