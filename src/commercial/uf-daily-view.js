import { esc, fmt, showDay, today } from './model.js';
import { dailyUfKey, dailyUfSummary } from './uf-daily.js';

const weekday = new Intl.DateTimeFormat('es-CL', { weekday: 'long', timeZone: 'UTC' });

function dailyUfView(week, changes) {
  const summary = dailyUfSummary(week, changes);
  const coordinatorHeadings = week.forms.map(form => `<th scope="col">${esc(form.name)}</th>`).join('');
  const rows = summary.days.map(({ day, coordinatorValues, total, accumulated }) => {
    const date = new Date(`${day}T12:00:00Z`);
    const cells = week.forms.map((form, index) => {
      const key = dailyUfKey(day);
      const value = changes[form.id]?.[key] ?? form.projection?.[key] ?? '';
      const measured = coordinatorValues[index];
      if (week.closed) return `<td>${fmt(measured)}</td>`;
      return `<td class="daily-uf-cell"><input type="number" min="0" max="999999999.99" step="0.01" inputmode="decimal"
        aria-label="${esc(`${form.name} · UF ${showDay(day)}`)}" data-projection-cell="${key}" data-form-id="${esc(form.id)}"
        data-uf-day-index="${index}" placeholder="${esc(fmt(measured))}" value="${esc(value)}"></td>`;
    }).join('');
    return `<tr data-uf-day="${day}"${day === today() ? ' class="current-uf-day"' : ''}>
      <th scope="row"><span>${esc(weekday.format(date))}</span> <small>${showDay(day)}</small></th>
      ${cells}<td data-uf-total>${fmt(total)}</td><td data-uf-accumulated>${fmt(accumulated)}</td>
    </tr>`;
  }).join('');
  const foot = summary.coordinatorTotals.map((amount, index) =>
    `<td data-uf-coordinator="${index}">${fmt(amount)}</td>`).join('');
  return `<section class="screen-panel daily-uf-panel" aria-labelledby="daily-uf-title">
    <div class="daily-uf-heading"><h2 id="daily-uf-title">UF por día</h2><span class="tag">${esc(week.unit)}</span></div>
    <form data-form="projection" data-daily-uf>
      <div class="scroll daily-uf-scroll" tabindex="0" aria-label="Desplazar tabla de UF por día">
        <table class="daily-uf-table"><thead><tr><th scope="col">Día</th>${coordinatorHeadings}<th scope="col">Total del día</th><th scope="col">Acumulado</th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><th scope="row">Total con fecha</th>${foot}<td colspan="2" data-uf-dated-total>${fmt(summary.datedTotal)}</td></tr></tfoot>
        </table>
      </div>
      <p class="daily-uf-note">${week.closed ? 'Importes guardados al cierre.' : 'Estos importes son del equipo y no cambian el ranking. Las celdas vacías toman las UF aprobadas para esa fecha. Escribe un monto para corregirlo o borra la corrección para volver al cálculo automático.'}</p>
      <p class="daily-uf-note" data-uf-undated ${summary.undated == null ? 'hidden' : ''}>UF aprobadas sin fecha: <strong>${fmt(summary.undated)}</strong>. Se suman al total semanal automático.</p>
      <p class="daily-uf-note" data-uf-weekly ${summary.weeklyOverrides ? '' : 'hidden'}>La proyección semanal tiene un total de UF informadas ajustado manualmente. El acumulado de esta tabla usa los importes de cada día.</p>
      ${week.closed ? '' : `<div class="panel-actions"><span class="draft-state" role="status"></span>
        <button class="primary" type="submit" ${Object.keys(changes).length ? '' : 'disabled'}>Guardar UF por día</button></div>`}
    </form>
  </section>`;
}
function updateDailyUf(form, week, changes) {
  const summary = dailyUfSummary(week, changes);
  for (const [index, row] of [...form.querySelectorAll('[data-uf-day]')].entries()) {
    const { total, accumulated } = summary.days[index];
    row.querySelector('[data-uf-total]').textContent = fmt(total);
    row.querySelector('[data-uf-accumulated]').textContent = fmt(accumulated);
    for (const input of row.querySelectorAll('[data-uf-day-index]')) {
      if (input !== document.activeElement) {
        const id = input.dataset.formId;
        const key = input.dataset.projectionCell;
        input.value = changes[id]?.[key] ?? week.forms[Number(input.dataset.ufDayIndex)].projection?.[key] ?? '';
      }
      input.placeholder = fmt(summary.coordinatorUfs[Number(input.dataset.ufDayIndex)].approved.get(row.dataset.ufDay));
    }
  }
  for (const cell of form.querySelectorAll('[data-uf-coordinator]')) {
    cell.textContent = fmt(summary.coordinatorTotals[Number(cell.dataset.ufCoordinator)]);
  }
  form.querySelector('[data-uf-dated-total]').textContent = fmt(summary.datedTotal);
  const undated = form.querySelector('[data-uf-undated]');
  undated.hidden = summary.undated == null;
  undated.querySelector('strong').textContent = fmt(summary.undated);
  form.querySelector('[data-uf-weekly]').hidden = !summary.weeklyOverrides;
}

export { dailyUfView, updateDailyUf };
