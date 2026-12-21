import ExcelJS from 'exceljs';
import { UNITS } from './model.js';

const columns = [
  ['RUT', 10.21], ['Nombre', 45.07], ['Fecha nac.', 9.79], ['Fecha de Ing.', 10.64],
  ['Estado', 10.79], ['Rut Sup.', 10.21], ['Nombre Coordinador', 38.93], ['Rut JV', 10.21],
  ['Nombre Jefe Ventas', 31.79], ['Nombre Centro Costo', 26.07], ['Fec lic hasta', 9.79],
];
const salesperson = 'VENDEDORES TRADICIONALES';
const coordinator = 'COORDINADORES COMERCIALES';
const contractedStates = ['VIGENTE', 'LICENCIA', 'CURSO', 'VACACIONES'];
const statusFills = { CURSO: 'FFFF00', VACACIONES: '92D050', LICENCIA: 'FF0000' };
const gray = 'A6A6A6';
const blackLine = { style: 'thin', color: { argb: 'FF000000' } };
const fill = color => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color } });
const alphabetic = (a, b) => a.name.localeCompare(b.name, 'es');

function rosterRows(unit, roster) {
  roster=roster.filter(m=>!m.retired&&!/finiquit|desvincul/i.test(m.status));
  const leads = roster.filter(member => !member.parent).sort(alphabetic);
  const executives = roster.filter(member => member.parent).sort(alphabetic);
  const leadIds = new Set(leads.map(member => member.id));
  function row(member, supervisor) {
    const status = member.availabilityOnly || (member.available === false && member.status === 'Activo')
      ? 'FUERA DE ACTIVIDAD'
      : member.status === 'Activo' ? 'VIGENTE' : (member.status ?? '').toLocaleUpperCase('es-CL');
    return [null, member.name, null, null, status, null, supervisor, null,
      UNITS[unit], member.parent ? salesperson : coordinator, null];
  }
  return [
    ...leads.flatMap(lead => [row(lead, lead.name), ...executives
      .filter(member => member.parent === lead.id).map(member => row(member, lead.name))]),
    ...executives.filter(member => !leadIds.has(member.parent)).map(member => row(member, null)),
  ];
}

function colorBlock(sheet, top, left, bottom, right, color) {
  for (let row = top; row <= bottom; row++) {
    for (let col = left; col <= right; col++) {
      const cell = sheet.getCell(row, col);
      cell.fill = fill(color);
      cell.border = {
        ...(row === top ? { top: blackLine } : {}),
        ...(row === bottom ? { bottom: blackLine } : {}),
        ...(col === left ? { left: blackLine } : {}),
        ...(col === right ? { right: blackLine } : {}),
      };
    }
  }
}

async function rosterWorkbookBytes(unit, roster, date, logo) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('DOTACION VIG', {
    properties: { defaultRowHeight: 13.5 },
    views: [{ state: 'frozen', ySplit: 3 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = columns.map(([, width]) => ({
    width, style: { font: { name: 'Arial', size: 9 }, alignment: { vertical: 'middle' } },
  }));
  sheet.getColumn(12).width = 10;
  sheet.getColumn(13).width = 11;
  for (const col of ['C', 'D', 'K']) sheet.getColumn(col).numFmt = 'dd/mm/yyyy';
  sheet.mergeCells('B1:C1');
  sheet.mergeCells('D1:F2');
  const period = new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(date + 'T12:00:00Z')).replace(' de ', ' ');
  sheet.getCell('B1').value = ('DOTACIÓN ' + period).toLocaleUpperCase('es-CL');
  sheet.getCell('G1').value = 'PAV II SANTA CLARA';
  for (const address of ['B1', 'G1']) {
    sheet.getCell(address).font = { name: 'Arial', size: 18, bold: true, italic: true, underline: true };
  }
  sheet.getRow(1).height = 30.95;
  sheet.getRow(2).height = 31.5;
  const logoId = book.addImage({ buffer: logo, extension: 'png' });
  sheet.addImage(logoId, { tl: { col: 3.24, row: 0.16 }, ext: { width: 196, height: 55 }, editAs: 'oneCell' });

  colorBlock(sheet, 2, 2, 2, 3, 'FFFF00');
  colorBlock(sheet, 2, 7, 2, 9, 'FFFF00');
  colorBlock(sheet, 1, 10, 2, 11, '95B3D7');
  for (const [address, label] of [['M2', 'VACACIONES'], ['M3', 'HASTA']]) {
    const cell = sheet.getCell(address);
    cell.value = label;
    cell.fill = fill('92D050');
    cell.font = { name: 'Arial', size: 8, bold: true, color: { argb: 'FF7F2400' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  }

  const rows = rosterRows(unit, roster);
  const last = Math.max(4, 3 + rows.length);
  const states = `E4:E${last}`;
  const contracted = rows.filter(row => row[9] === salesperson && contractedStates.includes(row[4])).length;
  const count = status => rows.filter(row => row[4] === status).length;
  const summaries = [
    ['B2', 'TOTAL VENDEDORES CONTRATADOS   :'],
    ['C2', { formula: contractedStates.map(status => `COUNTIFS(J4:J${last},"${salesperson}",${states},"${status}")`).join('+'), result: contracted }],
    ['G2', 'TOTAL CON LICENCIA   :'],
    ['H2', { formula: `COUNTIF(${states},"LICENCIA")`, result: count('LICENCIA') }],
    ['I2', { formula: `IFERROR(H2/COUNTA(B4:B${last}),0)`, result: rows.length ? count('LICENCIA') / rows.length : 0 }],
    ['J1', 'EN VACACIONES:'],
    ['K1', { formula: `COUNTIF(${states},"VACACIONES")`, result: count('VACACIONES') }],
    ['J2', 'EN CURSO:'],
    ['K2', { formula: `COUNTIF(${states},"CURSO")`, result: count('CURSO') }],
  ];
  for (const [address, value] of summaries) {
    const cell = sheet.getCell(address);
    cell.value = value;
    if (typeof value === 'object') cell.numFmt = '0';
    cell.font = { name: 'Arial', size: 10, bold: true, italic: true };
    cell.alignment = { vertical: 'middle', horizontal: ['B2','G2','J1','J2'].includes(address) ? 'right' : 'center' };
  }
  sheet.getCell('I2').numFmt = '0.00%';
  sheet.getCell('I2').font = { name: 'Arial', size: 10, bold: true, italic: true, color: { argb: 'FFFF0000' } };
  sheet.getRow(3).height = 13.5;
  for (const [index, [header]] of columns.entries()) {
    const cell = sheet.getCell(3, index + 1);
    cell.value = header;
    cell.fill = fill(gray);
    cell.border = { top: blackLine, left: blackLine, right: blackLine, bottom: blackLine };
    cell.font = { name: 'Arial', size: 8, bold: true };
  }

  for (const row of rows) {
    const record = sheet.addRow(row);
    const isCoordinator = row[9] === coordinator;
    for (let col = 1; col <= columns.length; col++) {
      const cell = record.getCell(col);
      cell.border = { top: blackLine, left: blackLine, right: blackLine, bottom: blackLine };
      if (col !== 2) cell.alignment = { vertical: 'middle', horizontal: 'center' };
      if ([2, 7, 9, 10].includes(col)) cell.alignment = { ...cell.alignment, shrinkToFit: true };
      if (isCoordinator && col <= 10) cell.fill = fill(gray);
      if (isCoordinator && (col === 2 || col === 7 || col === 10)) cell.font = { name: 'Arial', size: 9, bold: true };
    }
    const state = record.getCell(5);
    if (statusFills[row[4]]) state.fill = fill(statusFills[row[4]]);
    if (row[4] === 'LICENCIA') state.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFF00' } };
    if (row[4] === 'FUERA DE ACTIVIDAD') {
      state.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      record.height = 25;
    }
  }
  sheet.pageSetup.printTitlesRow = '1:3';
  book.calcProperties.fullCalcOnLoad = true;
  return book.xlsx.writeBuffer();
}

export async function downloadRoster(unit, roster, date) {
  const response = await fetch('/icons/pdr-dotacion-logo.png');
  if (!response.ok) throw Error('No se pudo cargar el logo de la planilla.');
  const bytes = await rosterWorkbookBytes(unit, roster, date, await response.arrayBuffer());
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `Dotación-${unit}-${date}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
