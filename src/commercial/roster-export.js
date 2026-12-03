import ExcelJS from 'exceljs';
import { UNITS } from './model.js';

const columns = [
  ['RUT', 13], ['Nombre', 45], ['Fecha nac.', 13], ['Fecha de Ing.', 15],
  ['Estado', 23], ['Rut Sup.', 13], ['Nombre Coordinador', 42], ['Rut JV', 13],
  ['Nombre Jefe Ventas', 31], ['Nombre Centro Costo', 33], ['Fec lic hasta', 14],
];
const statusFills = { CURSO: 'FFFF00', VACACIONES: '99CC00', LICENCIA: 'FF0000' };
const salesperson = 'VENDEDORES TRADICIONALES';
const coordinator = 'COORDINADORES COMERCIALES';
const fill = color => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color } });
const order = (a, b) => a.name.localeCompare(b.name, 'es');

function rowsFor(unit, roster) {
  const coordinators = new Map(roster.filter(member => !member.parent).map(member => [member.id, member]));
  const supervisor = member => coordinators.get(member.parent)?.name ?? '';
  return [...roster].sort((a, b) => Number(Boolean(a.parent)) - Number(Boolean(b.parent)) ||
    supervisor(a).localeCompare(supervisor(b), 'es') || order(a, b)).map(member => {
    const status = member.availabilityOnly || (member.available === false && member.status === 'Activo')
      ? 'FUERA DE ACTIVIDAD'
      : member.status === 'Activo' ? 'VIGENTE' : (member.status ?? '').toLocaleUpperCase('es-CL');
    return [null, member.name, null, null, status, null, supervisor(member), null,
      UNITS[unit], member.parent ? salesperson : coordinator, null];
  });
}

async function rosterWorkbookBytes(unit, roster, date) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('DOTACION VIG', {
    views: [{ state: 'frozen', ySplit: 3 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = columns.map(([, width]) => ({ width, style: { font: { name: 'Arial', size: 10 }, alignment: { vertical: 'middle' } } }));
  sheet.mergeCells('B1:C1');
  sheet.mergeCells('D1:F2');
  const period = new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(date + 'T12:00:00Z')).replace(' de ', ' ');
  sheet.getCell('B1').value = ('DOTACIÓN ' + period).toLocaleUpperCase('es-CL');
  sheet.getCell('D1').value = unit;
  sheet.getCell('G1').value = 'PAV II SANTA CLARA';
  for (const address of ['B1', 'D1', 'G1']) sheet.getCell(address).font = { name: 'Arial', size: 12, bold: true };
  sheet.getRow(1).height = 23;

  const rows = rowsFor(unit, roster);
  sheet.getRow(3).values = columns.map(([header]) => header);
  sheet.getRow(3).height = 20;
  sheet.getRow(3).eachCell(cell => {
    cell.fill = fill('969696');
    cell.font = { name: 'Arial', size: 10, bold: true };
  });
  const lastRow = Math.max(4, 3 + rows.length);
  const states = `E4:E${lastRow}`;
  const contracted = rows.filter(row => row[9] === salesperson && ['VIGENTE','LICENCIA','CURSO','VACACIONES'].includes(row[4])).length;
  const summary = [
    ['B2', 'C2', 'TOTAL VENDEDORES CONTRATADOS', 'FFFF00',
      ['VIGENTE','LICENCIA','CURSO','VACACIONES'].map(status => `COUNTIFS(J4:J${lastRow},"${salesperson}",${states},"${status}")`).join('+'), contracted],
    ['G2', 'H2', 'TOTAL CON LICENCIA', 'FFFF00', `COUNTIF(${states},"LICENCIA")`, rows.filter(row => row[4] === 'LICENCIA').length],
    ['J1', 'K1', 'EN VACACIONES', '0066CC', `COUNTIF(${states},"VACACIONES")`, rows.filter(row => row[4] === 'VACACIONES').length],
    ['J2', 'K2', 'EN CURSO', '0066CC', `COUNTIF(${states},"CURSO")`, rows.filter(row => row[4] === 'CURSO').length],
  ];
  for (const [label, value, caption, color, formula, result] of summary) {
    sheet.getCell(label).value = caption;
    sheet.getCell(value).value = { formula, result };
    for (const address of [label, value]) {
      const cell = sheet.getCell(address);
      cell.fill = fill(color);
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: color === '0066CC' ? 'FFFFFFFF' : 'FF000000' } };
    }
  }
  for (const row of rows) {
    const record = sheet.addRow(row);
    const color = statusFills[row[4]];
    if (color) record.getCell(5).fill = fill(color);
    if (row[9] === coordinator) {
      for (const index of [1, 2, 10]) record.getCell(index).fill = fill('969696');
    }
  }
  sheet.autoFilter = `A3:K${lastRow}`;
  sheet.pageSetup.printTitlesRow = '1:3';
  book.calcProperties.fullCalcOnLoad = true;
  return book.xlsx.writeBuffer();
}

export async function downloadRoster(unit, roster, date) {
  const bytes = await rosterWorkbookBytes(unit, roster, date);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `Dotación-${unit}-${date}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
