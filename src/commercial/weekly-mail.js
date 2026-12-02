import { area, esc, field, fmt, labelWeek, projectionRow, select, showDay, totals } from './model.js';

function reportText(week, forms, joint) {
  const lines = [`Reporte semanal de ${week.unit} · ${labelWeek(week)}`];
  for (const form of forms) {
    const rows = form.approved ?? [];
    const { real } = totals(rows);
    const interviews = rows.filter(row => Number(row.real) > 0);
    const complete = interviews.length && interviews.every(row => row.sales != null && row.sales !== '');
    const rate = complete && real > 0 ? fmt(100 * interviews.reduce((sum,row) => sum + Number(row.sales),0) / real) + ' %' : 'Sin datos suficientes';
    const uf = projectionRow(form, week.catalog);
    lines.push('', form.name, `Entrevistas realizadas: ${fmt(real)} · Cierre (ventas / entrevistas): ${rate}`,
      `UF proyectadas: ${fmt(uf.ufPlan)} · UF vendidas: ${fmt(uf.ufReal)}`);
    for (const row of interviews) {
      const person = form.roster.find(p => p.id === row.executive);
      lines.push(`  ${showDay(row.day)} · ${person?.name ?? 'Ejecutivo'} · ${row.source ?? 'Sin fuente'} · ${fmt(row.real)} entrevistas`);
    }
  }
  for (const minute of week.minutes) {
    const tasks = week.tasks.filter(t => t.minute === minute.id && (joint || t.coordinator === forms[0]?.coordinator));
    const attendees = (minute.participants ?? '').toLowerCase().split(/[,;\n]/).map(name => name.trim());
    if (!joint && !tasks.length && !attendees.includes(forms[0]?.name.toLowerCase()) &&
        !week.events?.some(e => e.id === minute.event && e.coordinator === forms[0]?.coordinator)) continue;
    lines.push('', `Minuta · ${minute.title} · ${showDay(minute.day)}`, minute.agreements ?? '',
      ...tasks.map(t => `• ${t.title} · ${showDay(t.due)} · ${t.status}`));
  }
  return lines.join('\n');
}

export async function reportComposer(host, s, call) {
  host.innerHTML = select('report-week','Semana',s.data.weeks.map(w => [w.id,labelWeek(w)]),s.week?.id) + '<div data-report-content></div>';
  const weekField = host.querySelector('select');
  const content = host.querySelector('[data-report-content]');
  async function selectWeek() {
    const id = weekField.value;
    const week = await call('week',{week:id});
    if (id !== weekField.value) return;
    content.innerHTML = select('audience','Destinatarios',[['all','Equipo completo (reporte conjunto)'],...week.forms.map(f => [f.coordinator,f.name])],week.forms[0]?.coordinator) +
      field('to','Correos','email','','multiple required') + field('subject','Asunto','text','','required') +
      area('body','Mensaje') + '<p data-missing></p><button type="button" class="primary" data-compose>Abrir en mi correo</button>';
    const find = n => content.querySelector('[name="'+n+'"]');
    function fill() {
      const joint = find('audience').value === 'all';
      const forms = week.forms.filter(f => joint || f.coordinator === find('audience').value);
      find('to').value = forms.map(f => s.data.contacts?.[f.coordinator]).filter(Boolean).join(', ');
      const missing = forms.filter(f => !s.data.contacts?.[f.coordinator]);
      content.querySelector('[data-missing]').textContent = missing.length ? 'Falta el correo de '+missing.map(f => f.name).join(', ')+'. Puedes ingresarlo arriba.' : '';
      find('subject').value = 'Reporte semanal · '+week.unit+' · '+labelWeek(week);
      find('body').value = reportText(week,forms,joint);
    }
    find('audience').onchange = fill;
    content.querySelector('[data-compose]').onclick = () => {
      if (!find('to').reportValidity() || !find('subject').reportValidity()) return;
      const recipients = find('to').value.split(',').map(a => encodeURIComponent(a.trim())).join(',');
      location.href = 'mailto:'+recipients+'?subject='+encodeURIComponent(find('subject').value)+'&body='+encodeURIComponent(find('body').value);
    };
    fill();
  }
  weekField.onchange = () => selectWeek().catch(error => { content.innerHTML = '<p role="alert">'+esc(error.message)+'</p>'; });
  await selectWeek();
}
