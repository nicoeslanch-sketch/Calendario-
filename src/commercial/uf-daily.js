const dailyUfKey = (day) => `ufDay:${day}`;
function sumUf(values) {
  const amounts = values.filter((value) => value != null && value !== '');
  return amounts.length ? amounts.reduce((sum, value) => sum + Math.round(Number(value) * 100), 0) / 100 : null;
}
function dailyUfForForm(form, changes = {}) {
  const approved = new Map();
  for (const row of form.approved ?? []) {
    if (row.ufReal == null || row.ufReal === '') continue;
    const day = row.day || '';
    approved.set(day, sumUf([approved.get(day), row.ufReal]));
  }
  const manual = { ...form.projection, ...changes };
  const byDay = new Map(approved);
  for (const [key, value] of Object.entries(manual)) {
    if (!key.startsWith('ufDay:') || value == null || value === '') continue;
    byDay.set(key.slice('ufDay:'.length), Number(value));
  }
  return {
    approved, byDay,
    total: sumUf([...byDay.values()]),
  };
}
function dailyUfSummary(week, changes = {}) {
  const first = Date.parse(week.start_date + 'T12:00:00Z');
  const last = Date.parse(week.end_date + 'T12:00:00Z');
  const dates = [];
  for (let ts = first; ts <= last; ts += 86400000) dates.push(new Date(ts).toISOString().slice(0, 10));
  const coordinatorUfs = week.forms.map(form => dailyUfForForm(form, changes[form.id]));
  let accumulated = null;
  const days = dates.map(day => {
    const coordinatorValues = coordinatorUfs.map(data => data.byDay.get(day) ?? null);
    const total = sumUf(coordinatorValues);
    accumulated = sumUf([accumulated, total]);
    return { day, coordinatorValues, total, accumulated };
  });
  const coordinatorTotals = week.forms.map((_,index) => sumUf(days.map(row => row.coordinatorValues[index])));
  const undated = sumUf(coordinatorUfs.map(data => data.byDay.get('')));
  const weeklyOverrides = week.forms.some(form => {
    const value = changes[form.id]?.ufReal ?? form.projection?.ufReal;
    return value != null && value !== '';
  });
  return { days, coordinatorTotals, datedTotal: accumulated, undated, weeklyOverrides, coordinatorUfs };
}

export { dailyUfKey, sumUf, dailyUfForForm, dailyUfSummary };
