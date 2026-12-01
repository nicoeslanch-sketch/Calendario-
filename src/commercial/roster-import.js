import { read, utils } from 'xlsx';

const leads = {
  PIONEROS: ['BRAVO', 'RODOLFO'],
  MATRIX: ['SEGURA', 'MAURICIO'],
  OLIMPO: ['OLMEDO', 'MANUEL'],
};
const states = { VIGENTE: 'Activo', LICENCIA: 'Licencia', VACACIONES: 'Vacaciones', CURSO: 'Curso' };
const normalize = (s) =>
  String(s ?? '')
    .trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase();
async function memberId(raw, unit) {
  const value = normalize(raw).replace(/[.-]/g, '');
  if (!value) throw Error('Falta un identificador laboral.');
  // UUID v5 with the standard URL namespace, matching the offline XLS importer.
  const namespace = Uint8Array.from('6ba7b8119dad11d180b400c04fd430c8'.match(/../g), (x) => parseInt(x, 16));
  const name = new TextEncoder().encode('pdr:staff:' + unit + ':' + value),
    bytes = new Uint8Array(16 + name.length);
  bytes.set(namespace);
  bytes.set(name, 16);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
  digest[6] = (digest[6] & 15) | 80;
  digest[8] = (digest[8] & 63) | 128;
  const hex = Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
async function importRoster(bytes, unit, effective) {
  const sheetName = 'DOTACION VIG';
  if (bytes.byteLength > 15 * 1024 * 1024) throw Error('El límite de importación es de 15 MB.');
  const book = read(bytes, { sheets: [sheetName], cellFormula: false, cellHTML: false });
  const sheet = book.Sheets[sheetName];
  if (!sheet) throw Error('Falta la hoja DOTACION VIG.');
  const rows = utils.sheet_to_json(sheet, { header: 1, defval: '' }),
    pos = rows.findIndex((row) => row.includes('Nombre Jefe Ventas'));
  const columns = ['RUT', 'Nombre', 'Estado', 'Rut Sup.', 'Nombre Jefe Ventas', 'Nombre Centro Costo'];
  if (pos < 0 || columns.some((c) => !rows[pos].includes(c)))
    throw Error('Revisa los encabezados de la dotación.');
  const mapped = rows
    .slice(pos + 1)
    .map((row) => Object.fromEntries(columns.map((k) => [k, row[rows[pos].indexOf(k)]])));
  const selected = mapped.filter((row) =>
    leads[unit].every((word) => normalize(row['Nombre Jefe Ventas']).split(/\s+/).includes(word)),
  );
  if (!selected.length) throw Error('La hoja no contiene integrantes para esta unidad.');
  const members = await Promise.all(
    selected.map(async (r) => {
      const role = normalize(r['Nombre Centro Costo']),
        status = states[normalize(r.Estado)];
      if (!['COORDINADORES COMERCIALES', 'VENDEDORES TRADICIONALES'].includes(role) || !status)
        throw Error('Revisa el estado y centro de costo de los integrantes.');
      return {
        id: await memberId(r.RUT, unit),
        name: String(r.Nombre).trim(),
        status,
        effective,
        parent: role === 'COORDINADORES COMERCIALES' ? null : await memberId(r['Rut Sup.'], unit),
      };
    }),
  );
  const ids = new Set(members.map((m) => m.id)),
    coordinators = new Set(members.filter((m) => !m.parent).map((m) => m.id));
  if (ids.size !== members.length || members.some((m) => m.parent && !coordinators.has(m.parent)))
    throw Error('Hay duplicados o ejecutivos sin coordinador vigente.');
  return {
    unit,
    members: members.sort(
      (a, b) => Number(!!a.parent) - Number(!!b.parent) || a.name.localeCompare(b.name, 'es'),
    ),
  };
}

export { importRoster };
