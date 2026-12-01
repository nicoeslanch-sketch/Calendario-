import { beforeAll, afterAll, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { xlsxBytes, pdfBytes } from '../src/commercial/reports.js';
import ExcelJS from 'exceljs';
import { PDFDocument } from '../src/vendor/pdf-lib-1.17.1.js';
import { dailyUfSummary } from '../src/commercial/uf-daily.js';

let db;
const owner = '11111111-1111-4111-8111-111111111111',
  admin = '22222222-2222-4222-8222-222222222222';
const coord = crypto.randomUUID(),
  exec = crypto.randomUUID();
const rpc = async (unit, action, data = {}) =>
  (await db.query('select public.pdr_commercial($1,$2,$3::jsonb) as v', [unit, action, JSON.stringify(data)]))
    .rows[0].v;
const ufRpc = async (unit, action, data = {}) =>
  (await db.query('select public.pdr_commercial_uf($1,$2,$3::jsonb) as v', [unit, action, JSON.stringify(data)]))
    .rows[0].v;
const goalRpc = async (unit, action, data = {}) =>
  (await db.query('select public.pdr_commercial_goals($1,$2,$3::jsonb) as v', [unit, action, JSON.stringify(data)]))
    .rows[0].v;
const form = async (token, action = 'read', data = {}) =>
  (
    await db.query('select public.pdr_commercial_form($1,$2,$3::jsonb) as v', [
      token,
      action,
      JSON.stringify(data),
    ])
  ).rows[0].v;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema auth; create role anon; create role authenticated; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
   insert into auth.users values ('${owner}','manager@example.invalid',now()),('${admin}','admin@example.invalid',now());`);
  await db.exec(
    readFileSync(
      new URL('../supabase/migrations/20261130202238_commercial_workspace.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    readFileSync(
      new URL('../supabase/migrations/20261130211538_commercial_projection.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    `insert into commercial.invites values (sha256(convert_to('manager@example.invalid','UTF8')),'OLIMPO'); insert into commercial.access values ('${admin}','GLOBAL');`,
  );
  await db.exec(readFileSync(new URL('../supabase/migrations/20261201123455_commercial_daily_uf.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261201131201_commercial_monthly_goals.sql', import.meta.url), 'utf8'));
}, 30000);

it('publica solo los nombres autorizados por unidad en la demo', async () => {
  await db.exec('begin');
  try {
    await db.exec(`
      insert into commercial.members(unit,id,effective,name,parent,status)
      select unit,gen_random_uuid(),date '2026-11-30',unit||' ejemplo '||n,null,'Activo'
        from (values ('PIONEROS',6),('MATRIX',4),('OLIMPO',5)) v(unit,quantity)
        cross join lateral generate_series(1,v.quantity) n;
      insert into commercial.members(unit,id,effective,name,parent,status)
      select 'OLIMPO',gen_random_uuid(),date '2026-11-30','Ejecutivo de prueba',id,'Activo'
        from commercial.members where name='OLIMPO ejemplo 1';
    `);
    await db.exec(readFileSync(new URL('../supabase/migrations/20261201133514_commercial_public_demo_roster.sql', import.meta.url), 'utf8'));
    await db.exec(`
      insert into commercial.members(unit,id,effective,name,parent,status)
      values('MATRIX',gen_random_uuid(),date '2026-12-01','Ingreso posterior',null,'Activo');
      set local role anon;
    `);
    const matrix = (await db.query("select public.pdr_commercial_demo_roster('MATRIX') as names")).rows[0].names;
    expect(matrix).toEqual(['MATRIX ejemplo 1','MATRIX ejemplo 2','MATRIX ejemplo 3','MATRIX ejemplo 4']);
    const olimpo = (await db.query("select public.pdr_commercial_demo_roster('OLIMPO') as names")).rows[0].names;
    expect(olimpo).toHaveLength(5);
    expect(olimpo).not.toContain('Ejecutivo de prueba');
    expect((await db.query("select public.pdr_commercial_demo_roster('DESCONOCIDA') as names")).rows[0].names).toEqual([]);
    await expect(db.query('select * from commercial.public_demo_coordinators')).rejects.toThrow();
  } finally {
    await db.exec('rollback');
  }
}, 30000);

afterAll(async () => {
  await db?.close();
});
it('preserva unidad, versión, respuestas y fotografía de cierre durante todo el ciclo', async () => {
  await db.exec(`set role authenticated; set test.actor='${owner}'`);
  await expect(rpc('MATRIX', 'load')).rejects.toThrow('Sin acceso');
  await expect(db.query('select * from commercial.members')).rejects.toThrow();
  const initial = await rpc('OLIMPO', 'load');
  expect(initial.admin).toBe(false);
  const act = (a, p) => rpc('OLIMPO', a, p);
  const person = { effective: '2026-11-30', status: 'Activo' };
  await act('import', {
    members: [
      { ...person, id: coord, name: 'Coordinación de prueba' },
      { ...person, id: exec, name: 'Ejecutivo de prueba', parent: coord },
    ],
  });
  const { id: week } = await act('new_week', {
    start: '2026-11-30',
    end: '2026-12-06',
    period: 'Prueba',
    target: '3.90',
  });
  let w = await act('week', { week });
  const f = w.forms[0];
  const a = { week, form: f.id };
  const old = await act('link', { ...a, version: 0 });
  await db.exec('reset role');
  await db.query("update commercial.forms set expires=now()-interval '1 minute' where id=$1", [f.id]);
  await db.exec("set role anon");
  await expect(form(old.token)).rejects.toThrow('vencido');
  await db.exec("set role authenticated");
  await act('revoke', { ...a, version: 1 });
  await expect(form(old.token)).rejects.toThrow('revocado');
  const link = await act('link', { ...a, version: 2 });
  await db.exec('set role anon');
  await expect(act('week', { week })).rejects.toThrow();
  const info = await form(link.token);
  expect(info.roster).toHaveLength(1);
  expect(info.name).toMatch('prueba');
  const row = { executive: exec, status: 'Gestión', source: 'PV', day:'2026-12-01', ufReal: '1.20', real: '1', p: '2' };
  const rows = [row, { ...row, day:'', ufReal: '2.70', source: 'FYCE' }];
  await expect(
    form(link.token, 'submit', { version: 3, rows: [{ ...row, executive: crypto.randomUUID() }] }),
  ).rejects.toThrow('Ejecutivo');
  await form(link.token, 'draft', { rows, version: 3 });
  await expect(form(link.token, 'submit', { rows, version: 3 })).rejects.toThrow('cambió');
  await form(link.token, 'submit', { rows, version: 4 });
  await form(link.token, 'submit', { rows, version: 4 });
  await db.exec(`set role authenticated; set test.actor='${owner}'`);
  await act('review', { ...a, version: 5, decision: 'approve' });
  await expect(rpc('MATRIX', 'projection', {week,changes:[]})).rejects.toThrow('Sin acceso');
  const projection = {week, changes:[{id:f.id,version:6,cells:{'PORTEO:p':'4.25','ufPlan':'10','smad':'0.88'}}]};
  await act('projection',projection);
  await expect(act('projection',projection)).rejects.toThrow('Actualiza la semana');
  await expect(ufRpc('MATRIX','save',{week,changes:[]})).rejects.toThrow('Sin acceso');
  await expect(ufRpc('OLIMPO','save',{week,changes:[{id:f.id,version:7,cells:{'ufDay:2026-12-07':'5'}}]})).rejects.toThrow('dentro de la semana');
  await ufRpc('OLIMPO','save',{week,changes:[{id:f.id,version:7,cells:{'ufDay:2026-12-01':'0','ufDay:2026-12-02':'8.05'}}]});
  await act('minute', { week, day: '2026-12-01', title: 'Seguimiento', agreements: 'Revisar acuerdos' });
  w = await act('week', { week });
  await act('task', {
    week,
    minute: w.minutes[0].id,
    coordinator: coord,
    title: 'Revisar avance',
    due: '2026-12-02',
    priority: 'Alta',
  });
  await act('close', { week, date: '2026-12-06' });
  await expect(form(link.token)).rejects.toThrow('revocado');
  await expect(act('manual', { ...a, version: 7, rows })).rejects.toThrow('cerrada');
  await act('member', {
    ...person,
    id: exec,
    parent: coord,
    name: 'Nombre posterior',
    effective: '2026-12-08',
  });
  const [{ snapshot }] = await act('history', { week });
  expect(await ufRpc('OLIMPO','report_index')).toEqual([{ id:week,interviews:2,ufReal:10.75,closeDate:'2026-12-06' }]);
  expect(snapshot.forms[0].projection).toEqual({'PORTEO:p':4.25,ufPlan:10,smad:0.88,'ufDay:2026-12-01':0,'ufDay:2026-12-02':8.05});
  const daily = dailyUfSummary(snapshot);
  expect(daily.days.map(({total})=>total)).toEqual([null,0,8.05,null,null,null,null]);
  expect(daily.days.map(({accumulated})=>accumulated)).toEqual([null,0,8.05,8.05,8.05,8.05,8.05]);
  expect(daily.undated).toBe(2.7);
  const goal = {month:'2026-12',coordinator:coord,version:0,target:'20.50'};
  await expect(goalRpc('MATRIX','save',goal)).rejects.toThrow('Sin acceso');
  await expect(goalRpc('OLIMPO','save',{...goal,coordinator:exec})).rejects.toThrow('Coordinador no disponible');
  await goalRpc('OLIMPO','save',goal);
  await expect(goalRpc('OLIMPO','save',goal)).rejects.toThrow('La meta cambió');
  expect(await goalRpc('OLIMPO','load',{month:goal.month})).toEqual([
    {id:coord,name:'Coordinación de prueba',actual:8.05,target:20.5,version:1},
  ]);
  expect(await goalRpc('OLIMPO','load',{month:'2026-11'})).toEqual([
    {id:coord,name:'Coordinación de prueba',actual:0,target:null,version:0},
  ]);
  expect(dailyUfSummary(snapshot,{[f.id]:{'ufDay:2026-12-01':''}}).datedTotal).toBe(9.25);
  await expect(act('projection',projection)).rejects.toThrow('cerrada');
  await expect(ufRpc('OLIMPO','save',projection)).rejects.toThrow('cerrada');
  expect(snapshot.forms[0].roster[0].name).toBe('Ejecutivo de prueba');
  expect(snapshot.tasks).toHaveLength(1);
  await expect(act('reopen', { week, reason: 'Revisión' })).rejects.toThrow('autorización');
  await db.exec(`set test.actor='${admin}'`);
  await act('reopen', { week, reason: 'Corrección autorizada' });
  await act('close', { week, date: '2026-12-07' });
  expect(await act('history', { week })).toHaveLength(2);
  const { id: secondWeek } = await act('new_week', {
    start: '2026-12-14', end: '2026-12-20', period: 'Prueba', target: '5.00',
  });
  await expect(act('close', {week:secondWeek, date:'2026-12-20'})).rejects.toThrow('Justifica');
  await act('close', {week:secondWeek, date:'2026-12-20', reason:'Cierre controlado con pendientes'});
  const [{snapshot:secondSnapshot}] = await act('history', {week:secondWeek});
  const bytes = await xlsxBytes([snapshot,secondSnapshot]);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  expect(wb.getWorksheet('Resumen').getCell('I2').value).toBe(10.75);
  expect(wb.getWorksheet('UF por día').getCell('E5').value).toBe(8.05);
  expect(wb.getWorksheet('Gestiones').rowCount).toBe(3);
  expect(wb.getWorksheet('Resumen').rowCount).toBe(3);
  expect(wb.getWorksheet('2026-11-30').getCell('T4').value).toBe(3.9);
  expect(wb.getWorksheet('2026-11-30').getCell('C5').value).toBe(4.25);
  expect(wb.getWorksheet('2026-11-30').getCell('S5').value).toBe(10);
  expect(wb.getWorksheet('2026-12-14').getCell('T4').value).toBeNull();
  expect((await PDFDocument.load(await pdfBytes([snapshot,secondSnapshot]))).getPageCount()).toBe(2);
  expect((await PDFDocument.load(await pdfBytes([snapshot]))).getPageCount()).toBeGreaterThan(0);
}, 30000);
