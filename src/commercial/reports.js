import { GROUPS, metrics, labelWeek, fmt, totals, approved, ratio, projectionRow, projectionTotals } from './model.js';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib-1.17.1.js';
import { dailyUfSummary } from './uf-daily.js';

function reportTables(weeks) {
  const tables = {
    Resumen: [
      [
        'Unidad',
        'Semana',
        'Período',
        'Estado',
        'Coordinadores',
        'Ejecutivos',
        'Meta UF',
        'UF proyectadas',
        'UF vendidas',
        'Cumplimiento UF',
      ],
    ],
    Coordinadores: [['Unidad', 'Semana', 'Coordinador', 'Estado', ...Object.values(metrics).slice(0, -1)]],
    'UF por día': [['Unidad', 'Semana', 'Fecha', 'Coordinador', 'UF real']],
    Gestiones: [
      [
        'Unidad',
        'Semana',
        'Coordinador',
        'Ejecutivo',
        'Fecha',
        'Fuente',
        'Grupo',
        'Estado',
        ...Object.values(metrics),
        'Observaciones',
        'Compromisos',
      ],
    ],
    Minutas: [
      [
        'Unidad',
        'Semana',
        'Fecha',
        'Título',
        'Asistentes',
        'Objetivos',
        'Temas',
        'Acuerdos',
        'Observaciones',
      ],
    ],
    Compromisos: [
      ['Unidad', 'Semana', 'Minuta', 'Coordinador', 'Tarea', 'Plazo', 'Estado', 'Prioridad', 'Seguimiento'],
    ],
    Agenda: [
      [
        'Unidad',
        'Semana',
        'Fecha',
        'Inicio',
        'Término',
        'Tipo',
        'Actividad',
        'Estado',
        'Objetivo',
        'Observaciones',
      ],
    ],
  };
  for (const w of weeks) {
    const prefix = [w.unit, labelWeek(w)],
      t = projectionTotals(w),
      pct = ratio(t.ufReal, w.target);
    tables.Resumen.push([
      ...prefix,
      w.period,
      w.closed ? 'Cerrada' : 'Abierta',
      w.forms.length,
      w.forms.reduce((n, f) => n + f.roster.length, 0),
      w.target == null ? null : Number(w.target),
      t.ufPlan,
      t.ufReal,
      pct == null ? null : pct / 100,
    ]);
    const daily = dailyUfSummary(w);
    for (const { day, coordinatorValues, total, accumulated } of daily.days) {
      for (const [index, amount] of coordinatorValues.entries()) {
        if (amount != null) tables['UF por día'].push([...prefix, day, w.forms[index].name, amount]);
      }
      if (total != null) tables['UF por día'].push([...prefix, day, 'Total del día', total]);
      if (accumulated != null) tables['UF por día'].push([...prefix, day, 'Acumulado', accumulated]);
    }
    if (daily.undated != null) tables['UF por día'].push([...prefix, null, 'UF sin fecha', daily.undated]);
    for (const f of w.forms) {
      const ft = { ...totals(f.approved ?? []), ...projectionRow(f, w.catalog) };
      tables.Coordinadores.push([...prefix, f.name, f.state, ...Object.keys(metrics).slice(0,-1).map(k=>ft[k])]);
      for (const r of f.approved ?? [])
        tables.Gestiones.push([
          ...prefix,
          f.name,
          f.roster.find((e) => e.id === r.executive)?.name,
          r.day,
          r.source,
          w.catalog.find((c) => c.name === r.source)?.grouping ?? '',
          r.status,
          ...Object.keys(metrics).map((k) => (r[k] === '' || r[k] == null ? null : Number(r[k]))),
          r.notes,
          r.commitment,
        ]);
    }
    for (const m of w.minutes)
      tables.Minutas.push([
        ...prefix,
        m.day,
        m.title,
        m.participants,
        m.goals,
        m.topics,
        m.agreements,
        m.notes,
      ]);
    for (const c of w.tasks)
      tables.Compromisos.push([
        ...prefix,
        w.minutes.find((m) => m.id === c.minute)?.title,
        w.forms.find((f) => f.coordinator === c.coordinator)?.name,
        c.title,
        c.due,
        c.status,
        c.priority,
        c.notes,
      ]);
    for (const e of w.events)
      tables.Agenda.push([...prefix, e.day, e.begins, e.ends, e.kind, e.title, e.status, e.goal, e.notes]);
  }
  return tables;
}
function addWeeklySheet(book,w){
 const sheet=book.addWorksheet(w.start_date,{views:[{state:'frozen',ySplit:3,xSplit:2}]});
 const headings=['Coordinador','Ejecutivo',...GROUPS.flatMap(()=>['P','R']),'P total','R total','UF proyectadas','UF vendidas','SMAD'];
 sheet.mergeCells(1,1,1,headings.length);sheet.getCell('A1').value=`${w.unit} · ${labelWeek(w)} · ${w.period}`;
 sheet.addRow(['','','PORTEO','','REFERIDO','','REMOTO','','BASE MARC','','TURNO','','MALL','','FYCE','','Totales']);
 GROUPS.forEach((g,i)=>{const col=3+2*i;sheet.mergeCells(2,col,2,col+1);sheet.getCell(2,col).value=g});
 sheet.mergeCells('Q2:U2');sheet.addRow(headings);
 function add(label,person,t,subtotal=false){
   const groupValues=GROUPS.flatMap(group=>[t[group+':p'],t[group+':r']]);
   const row=sheet.addRow([label,person,...groupValues,t.p,t.r,t.ufPlan,t.ufReal,t.smad??null]);
   if(subtotal){row.font={bold:true};row.eachCell(c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE2F0E9'}}})}
 }
 for(const f of w.forms){const entries=f.approved??[];
   for(const e of f.roster){
     const rows=entries.filter(r=>r.executive===e.id);
     const values=projectionRow({approved:rows},w.catalog);
     const smad=rows.filter(r=>r.smad!==''&&r.smad!=null);
     add(f.name,e.name,{...values,smad:smad.length===1?Number(smad[0].smad):null});
   }
   add(f.name,'Subtotal',projectionRow(f,w.catalog),true);
 }
 add(w.unit,'Total unidad',projectionTotals(w),true);
 sheet.columns.forEach((c,i)=>{c.width=i<2?30:i>15?16:10});
 for(const i of [1,2,3])sheet.getRow(i).eachCell({includeEmpty:true},c=>{c.font={bold:true,color:{argb:'FFFFFFFF'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:i===1?'FF183B49':'FF176247'}}});
}
async function xlsxBytes(weeks) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  for (const [name, [headers, ...rows]] of Object.entries(reportTables(weeks))) {
    const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
    sheet.columns = headers.map((h) => ({ header: h, width: Math.max(16, Math.min(38, h.length + 6)) }));
    sheet.addRows(rows);
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
    sheet.getRow(1).eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF145D49' } };
    });
    if (name === 'Resumen') sheet.getColumn(10).numFmt = '0.0%';
  }
  for (const week of weeks) addWeeklySheet(book,week);
  return book.xlsx.writeBuffer();
}
async function pdfBytes(weeks) {
  const { pdfText } = await import('../lib/milestone-pdf.js');
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page, y, w;
  function newPage() {
    page = pdf.addPage([595, 842]);
    page.drawRectangle({ x: 0, y: 773, width: 595, height: 69, color: rgb(0.04, 0.2, 0.23) });
    page.drawText('Parque del Recuerdo | Gestión comercial', {
      x: 36,
      y: 808,
      size: 14,
      font: bold,
      color: rgb(1, 1, 1),
    });
    page.drawText(`${w.unit}  |  ${labelWeek(w)}`, { x: 36, y: 786, size: 11, font, color: rgb(1, 1, 1) });
    y = 744;
  }
  function line(text, strong = false) {
    const face = strong ? bold : font,
      size = strong ? 12 : 10;
    for (const paragraph of pdfText(text).split('\n')) {
      let part = '';
      const flush = () => {
        if (y < 54) newPage();
        page.drawText(part, { x: 36, y, font: face, size });
        y -= 16;
        part = '';
      };
      for (const word of paragraph.split(/\s+/)) {
        if (part && face.widthOfTextAtSize(part + ' ' + word, size) > 518) flush();
        for (const ch of word) {
          if (face.widthOfTextAtSize(part + ch, size) > 518) flush();
          part += ch;
        }
        part += ' ';
      }
      flush();
    }
  }
  for (w of weeks) {
    newPage();
    line(`${w.period} | ${w.closed ? 'Semana cerrada' : 'Semana abierta'}`, true);
    const t = { ...totals(approved(w)), ...projectionTotals(w) };
    line(`Meta ${fmt(w.target)} UF | Proyección ${fmt(t.ufPlan)} UF | Venta ${fmt(t.ufReal)} UF`);
    line(`Entrevistas proyectadas ${fmt(t.plan)} | Realizadas ${fmt(t.real)} | Pendientes ${fmt(t.pending)}`);
    line('Resultados por coordinador', true);
    for (const f of w.forms) {
      const ft = projectionRow(f,w.catalog);
      line(`${f.name} | ${f.state} | P ${fmt(ft.p)} | R ${fmt(ft.r)} | UF vendidas ${fmt(ft.ufReal)}`);
    }
    for (const m of w.minutes) {
      line(m.title, true);
      line(`${m.day} | ${m.participants || 'Sin asistentes registrados'}`);
      if (m.topics) line(m.topics);
      line(m.agreements);
      for (const c of w.tasks.filter((t) => t.minute === m.id))
        line(
          `${c.title} | ${w.forms.find((f) => f.coordinator === c.coordinator)?.name} | ${c.due} | ${c.status}`,
        );
    }
  }
  pdf
    .getPages()
    .forEach((p, i) =>
      p.drawText(`Santa Clara  |  ${i + 1} / ${pdf.getPageCount()}`, { x: 36, y: 26, size: 9, font }),
    );
  return pdf.save();
}
async function downloadReport(weeks, format) {
  const bytes = await (format === 'xlsx' ? xlsxBytes(weeks) : pdfBytes(weeks));
  const type =
    format === 'xlsx'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'application/pdf';
  const url = URL.createObjectURL(new Blob([bytes], { type })),
    a = document.createElement('a');
  a.href = url;
  a.download = `Gestion-${weeks[0].unit}-${weeks.length}-semanas.${format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export { reportTables, xlsxBytes, pdfBytes, downloadReport };
