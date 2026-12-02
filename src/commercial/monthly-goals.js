import { esc, field, fmt, ratio } from './model.js';

function monthlyGoalsView(month, goals, period) {
  const rows = goals.map((goal) => {
    const formId = 'goal-' + goal.id;
    const remaining = goal.target == null ? null : Math.max(0, Math.round(goal.target * 100) - Math.round(goal.actual * 100)) / 100;
    const progress = ratio(goal.actual, goal.target);
    return `<tr>
      <th scope="row">${esc(goal.name)}</th>
      <td><form id="${esc(formId)}" data-form="monthly-goal">
        <input type="hidden" name="coordinator" value="${esc(goal.id)}">
        <input type="hidden" name="version" value="${esc(goal.version)}">
        ${field('target', 'Meta UF · ' + goal.name, 'number', goal.target,
          'min="0" max="999999999.99" step="0.01" inputmode="decimal" placeholder="Sin meta"')}
      </form></td>
      <td>${fmt(goal.actual)}</td><td data-goal-remaining>${fmt(remaining)}</td>
      <td>${progress == null ? '—' : fmt(progress) + ' %'}</td>
      <td><button type="submit" class="primary" form="${esc(formId)}" aria-label="Guardar meta de ${esc(goal.name)}">Guardar</button></td>
    </tr>`;
  }).join('');
  return `<section class="screen-panel monthly-goals" aria-labelledby="monthly-goals-title">
    <div class="daily-uf-heading">
      <h2 id="monthly-goals-title">Metas mensuales por coordinador</h2>
      ${period ? '' : `<label>Mes <input id="goal-month" type="month" value="${esc(month)}" required></label>`}
    </div>
    ${rows ? `<div class="scroll" tabindex="0" aria-label="Desplazar tabla de metas mensuales">
      <table><thead><tr><th scope="col">Coordinador</th><th scope="col">Meta UF</th>
        <th scope="col">UF acumuladas</th><th scope="col">UF faltantes</th><th scope="col">Cumplimiento</th><th scope="col">Guardar meta</th>
      </tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="daily-uf-note">No hay coordinadores vigentes en el mes seleccionado.</p>'}
    <p class="daily-uf-note">${period ? 'El avance suma las UF reales de las semanas de este mes comercial.' : 'El avance suma las UF registradas por fecha del mes calendario.'}</p>
  </section>`;
}
export { monthlyGoalsView };
