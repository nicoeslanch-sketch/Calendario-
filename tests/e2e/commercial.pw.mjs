import { test, expect } from '@playwright/test';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';

test('la jefatura recibe una respuesta móvil y exporta la semana cerrada', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const db = new PGlite(),
    user = '11111111-1111-4111-8111-111111111111';
  const now = new Date().toISOString(),
    identity = {
      id: user,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'test@example.invalid',
      email_confirmed_at: now,
      app_metadata: {},
      user_metadata: {},
      created_at: now,
      updated_at: now,
    };
  const accessToken = [
    { alg: 'HS256', typ: 'JWT' },
    { sub: user, exp: Math.floor(Date.now() / 1000) + 3600 },
    'synthetic',
  ]
    .map((o) => Buffer.from(JSON.stringify(o)).toString('base64url'))
    .join('.');
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const setup = async (ctx) => {
    await ctx.route('http://127.0.0.1:4198/**', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      let data;
      if (url.pathname === '/auth/v1/token')
        data = {
          access_token: accessToken,
          token_type: 'bearer',
          expires_in: 3600,
          refresh_token: 'synthetic',
          user: identity,
        };
      else if (url.pathname === '/auth/v1/user') data = identity;
      else if (url.pathname.startsWith('/rest/v1/rpc/')) {
        const p = req.postDataJSON();
        try {
          if (url.pathname.endsWith('pdr_commercial_form'))
            data = (
              await db.query('select public.pdr_commercial_form($1,$2,$3) v', [
                p.p_token,
                p.p_action,
                p.p_data,
              ])
            ).rows[0].v;
          else if (url.pathname.endsWith('pdr_commercial'))
            data = (
              await db.query('select public.pdr_commercial($1,$2,$3) v', [p.p_unit, p.p_action, p.p_data])
            ).rows[0].v;
          else if (url.pathname.endsWith('pdr_commercial_uf'))
            data = (
              await db.query('select public.pdr_commercial_uf($1,$2,$3) v', [p.p_unit, p.p_action, p.p_data])
            ).rows[0].v;
          else if (url.pathname.endsWith('pdr_commercial_goals'))
            data = (
              await db.query('select public.pdr_commercial_goals($1,$2,$3) v', [p.p_unit, p.p_action, p.p_data])
            ).rows[0].v;
          else if (url.pathname.endsWith('pdr_commercial_changes'))
            data = (await db.query('select public.pdr_commercial_changes($1,$2) v',[p.p_unit,p.p_token])).rows[0].v;
          else if (url.pathname.endsWith('pdr_shared_member'))
            data = (await db.query('select public.pdr_shared_member($1,$2,$3,$4,$5) v',[p.p_unit,p.p_token,p.p_data,p.p_member,p.p_generation])).rows[0].v;
          else if (url.pathname.endsWith('pdr_commercial_public'))
            data = (
              await db.query('select public.pdr_commercial_public($1,$2,$3,$4) v', [p.p_unit,p.p_action,p.p_token,p.p_data])
            ).rows[0].v;
          else if (url.pathname.endsWith('pdr_commercial_public_form'))
            data = (
              await db.query('select public.pdr_commercial_public_form($1,$2,$3) v', [p.p_token,p.p_action,p.p_data])
            ).rows[0].v;
          else if (url.pathname.endsWith('pdr_profiles')) data = [
            { id:'nicolas',name:'Nicolás Albornoz',locked:true },
            { id:'benjamin',name:'Benjamín Hernández',locked:true },
            { id:'tomas',name:'Tomás Espinoza',locked:true },
            { id:'shared',name:'Compartido',locked:false },
          ];
          else data = [];
        } catch (e) {
          await route.fulfill({ status: 400, json: { message: e.message } });
          return;
        }
      } else data = {};
      await route.fulfill({ json: data });
    });
  };
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL });
  try {
    await db.exec(
      `create schema auth; create role anon; create role authenticated; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz); create function auth.uid() returns uuid language sql as $$ select '${user}'::uuid $$;insert into auth.users values('${user}','test@example.invalid',now());`,
    );
    await db.exec(
      await readFile(
        new URL('../../supabase/migrations/20261130202238_commercial_workspace.sql', import.meta.url),
        'utf8',
      ),
    );
    await db.exec(`insert into commercial.access values('${user}','OLIMPO');`);
    await db.exec(await readFile(
      new URL('../../supabase/migrations/20261130211538_commercial_projection.sql', import.meta.url), 'utf8',
    ));
    await db.exec(await readFile(new URL('../../supabase/migrations/20261201123455_commercial_daily_uf.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migrations/20261201131201_commercial_monthly_goals.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migrations/20261201200356_commercial_public_workspace.sql', import.meta.url), 'utf8'));
    await db.exec(`with coordinators as (
      insert into commercial.public_roster
      select 'OLIMPO', gen_random_uuid(), 'Coordinación ' || label, null, date '2026-11-30'
      from unnest(array['uno','dos','tres','cuatro']) label returning id,name
    )
    insert into commercial.public_roster select 'OLIMPO', gen_random_uuid(), 'Ejecutivo de ' || name, id, date '2026-11-30'
    from coordinators;`);
    await db.exec(`insert into commercial.public_roster values
      ('MATRIX',gen_random_uuid(),'Coordinación de Matrix',null,date '2026-11-30'),
      ('PIONEROS',gen_random_uuid(),'Coordinación de Pioneros',null,date '2026-11-30');`);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261202122648_shared_unit_roster.sql', import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migrations/20261217161233_shared_roster_display_status.sql', import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migrations/20261221140500_archive_departed_staff.sql', import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('../../supabase/migrations/20261229100000_coordinator_requested_days.sql', import.meta.url),'utf8'));
    await setup(page.context());
    await setup(mobile);
    await page.goto('/');
    await expect(page.getByRole('heading', {name:'Workspace Comercial PDR'})).toBeVisible();
    await expect(page.locator('.portal-card')).toHaveCount(8);
    await page.screenshot({path:testInfo.outputPath('portada.png')});
    await page.locator('[data-profile="nicolas"]').click();
    await expect(page.getByRole('link',{name:'Entrar como administrador'})).toHaveAttribute('href','/?administracion');
    await page.getByRole('button',{name:'Entrar a espacio de trabajo'}).click();
    await expect(page.locator('#pin-form')).toBeVisible();
    await page.locator('.dialog-close').click();
    await page.getByRole('link', {name:'Manuel Olmedo OLIMPO'}).click();
    await expect(page.getByRole('button',{name:'Productividad y 0 ventas'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Enlace de trabajo'})).toBeVisible();
    const assistant=page.getByRole('button',{name:'Abrir asistente comercial'});
    await expect(assistant.locator('img')).toHaveAttribute('src','/icons/parque-del-recuerdo.png');
    await assistant.click();
    await expect(page.locator('.pdr-assistant .bubble')).toBeHidden();
    await page.locator('#commercial-chat').screenshot({path:testInfo.outputPath('saludo-manuel.png')});
    await expect(page.getByRole('log')).toContainText('¡Hola, Manuel! ¿Qué necesitas?');
    await page.getByRole('button',{name:'¿Cómo envío un formulario?'}).click();
    await expect(page.getByRole('log')).toContainText('Ver formulario');
    await page.getByRole('button',{name:'Cerrar asistente'}).click();
    await page.getByRole('button',{name:'Enlace de trabajo'}).click();
    const workLink = await page.getByLabel('Enlace de edición').inputValue();
    await expect(page.getByRole('heading',{name:'Así verá el formulario un coordinador'})).toBeVisible();
    await expect(page.getByRole('dialog').getByLabel('UF vendidas').first()).toBeDisabled();
    await page.getByRole('button',{name:'Cerrar',exact:true}).click();
    await page.getByRole('button',{name:'Agendar y organizar'}).click();
    await page.getByRole('dialog').getByLabel('Título').fill('Actividad sincronizada');
    await page.getByRole('dialog').getByLabel('Objetivo').fill('Organizar la semana');
    await expect(page.locator('[data-sync-state]')).toHaveText('Borrador sincronizado');
    await page.getByRole('button',{name:'Cerrar',exact:true}).click();
    const agendaPeer = await mobile.newPage();
    await agendaPeer.goto(workLink);
    await agendaPeer.getByRole('button',{name:'Agendar y organizar'}).click();
    await expect(agendaPeer.getByRole('dialog').getByLabel('Título')).toHaveValue('Actividad sincronizada');
    await agendaPeer.getByRole('dialog').getByLabel('Tipo').selectOption('Reunión');
    await agendaPeer.getByRole('dialog').getByRole('button',{name:'Guardar',exact:true}).click();
    await agendaPeer.getByRole('button',{name:/Actividad sincronizada/}).click();
    await expect(agendaPeer.getByRole('dialog')).toContainText('Organizar la semana');
    await expect(agendaPeer.getByRole('dialog')).toContainText('09:00 – 10:00');
    await agendaPeer.close();
    await page.getByRole('button', {name:'Mi dotación'}).click();
    await expect(page.getByText('Coordinación cuatro', {exact:true})).toBeVisible();
    const search = page.getByLabel('Buscar integrante');
    await search.pressSequentially('Cod');
    await search.press('ArrowLeft');
    await search.pressSequentially('or');
    await expect(search).toHaveValue('Coord');
    await expect(page.getByText('Coordinación cuatro', {exact:true})).toBeVisible();
    await search.fill('');
    async function exportRoster(option) {
      await expect(page.locator('summary').filter({hasText:'Más acciones'})).toHaveCount(0);
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button',{name:option,exact:true}).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^Dotación-OLIMPO-.*\.xlsx$/);
      await download.saveAs(testInfo.outputPath('dotacion-olimpo.xlsx'));
      const book = new ExcelJS.Workbook();
      await book.xlsx.readFile(await download.path());
      expect(book.worksheets.map(sheet => sheet.name)).toEqual(['DOTACION VIG']);
      return book.getWorksheet('DOTACION VIG');
    }
    const rosterOption = 'Descargar dotación';
    const originalRoster = await exportRoster(rosterOption);
    expect(originalRoster.getCell('G3').value).toBe('Nombre Coordinador');
    expect(originalRoster.getCell('C2').result).toBe(4);
    expect(originalRoster.getCell('J1').fill.fgColor.argb).toBe('FF95B3D7');
    expect(originalRoster.getCell('B4').fill.fgColor.argb).toBe('FFA6A6A6');
    expect(originalRoster.getImages()).toHaveLength(1);
    for (let row = 4; row <= 10; row += 2) {
      const lead = originalRoster.getCell('B' + row).value;
      expect(originalRoster.getCell('J' + row).value).toBe('COORDINADORES COMERCIALES');
      expect(originalRoster.getCell('B' + (row + 1)).value).toBe('Ejecutivo de ' + lead);
      expect(originalRoster.getCell('G' + (row + 1)).value).toBe(lead);
    }
    await page.locator('.roster-group summary').filter({hasText:'Coordinación tres'}).click();
    await page.getByRole('row').filter({hasText:'Ejecutivo de Coordinación tres'}).getByRole('button',{name:'Editar',exact:true}).click();
    await page.getByRole('dialog').getByLabel('Estado').selectOption('Curso');
    await page.getByRole('button',{name:'Guardar',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    const currentRoster = await exportRoster(rosterOption);
    const rows = currentRoster.getColumn('B').values;
    const changed = rows.indexOf('Ejecutivo de Coordinación tres');
    expect(currentRoster.getCell('E'+changed).value).toBe('CURSO');
    expect(currentRoster.getCell('G'+changed).value).toBe('Coordinación tres');
    expect(currentRoster.getCell('A'+changed).value).toBeNull();
    expect(currentRoster.getCell('K2').result).toBe(1);
    const rosterPeer = await browser.newContext();
    await setup(rosterPeer);
    const independentRoster = await rosterPeer.newPage();
    await independentRoster.goto(baseURL+'/?unidad=OLIMPO&publico=1&seccion=dotacion');
    await independentRoster.getByLabel('Mostrar inactivos').check();
    await expect(independentRoster.getByRole('row').filter({hasText:'Ejecutivo de Coordinación tres'})).toContainText('Curso');
    const showAll = independentRoster.getByRole('checkbox',{name:'Ver todo'});
    await showAll.click();
    await expect(showAll).toBeChecked();
    await expect(independentRoster.getByLabel('Mostrar inactivos')).not.toBeChecked();
    await expect(independentRoster.getByRole('row').filter({hasText:'Ejecutivo de Coordinación tres'})).toContainText('Curso');
    await expect(independentRoster.getByRole('row').filter({hasText:'Ejecutivo de Coordinación cuatro'})).toContainText('Activo');
    await rosterPeer.close();
    expect(rows).not.toContain('Coordinación de Matrix');
    expect(rows).not.toContain('Coordinación de Pioneros');
    const independent = await mobile.newPage();
    await independent.goto('/?unidad=OLIMPO&publico=1&seccion=dotacion');
    await independent.getByRole('checkbox',{name:'Mostrar inactivos'}).check();
    await expect(independent.getByText('Ejecutivo de Coordinación tres',{exact:true})).toBeVisible();
    await independent.close();
    const desktop = page.viewportSize();
    await page.setViewportSize({width:390,height:844});
    const mobileNavigation = page.getByLabel('Sección comercial');
    await mobileNavigation.selectOption({label:'Proyección semanal'});
    await expect(page.getByRole('heading',{name:'Proyección semanal'})).toBeVisible();
    await expect(mobileNavigation).toHaveValue('2');
    await page.setViewportSize(desktop);
    await expect(page.getByText('Elige «Crear semana» en el selector de Semana.')).toBeVisible();
    await expect(page.getByRole('button',{name:'Crear semana',exact:true})).toHaveCount(0);
    await page.locator('#commercial-period').selectOption('new');
    await page.getByRole('dialog').getByLabel('Mes comercial').fill('2026-12');
    await page.getByLabel('Desde',{exact:true}).fill('2026-11-05');
    await page.getByLabel('Hasta (inclusive)').fill('2026-12-06');
    await page.getByRole('button',{name:'Guardar mes comercial'}).click();
    await expect(page.locator('#commercial-period')).toHaveValue('2026-12');
    await page.getByText('Gestionar fechas',{exact:true}).click();
    await page.getByRole('button',{name:'Editar fechas del mes'}).click();
    await page.getByRole('dialog').getByLabel('Desde').fill('2026-11-04');
    await page.getByRole('button',{name:'Guardar fechas'}).click();
    await expect(page.locator('#commercial-period option:checked')).toContainText('04/11/2026');
    await page.locator('#week').selectOption('new');
    await page.getByRole('dialog').getByRole('button',{name:'Cancelar'}).click();
    await expect(page.locator('#week')).toHaveValue('');
    await page.locator('#week').selectOption('new');
    await page.getByLabel('Inicio',{exact:true}).fill('2026-11-30');
    await page.getByLabel('Término',{exact:true}).fill('2026-12-06');
    await page.getByRole('dialog').getByRole('button',{name:'Crear semana'}).click();
    await expect(page.getByRole('rowheader', { name:'Coordinación cuatro',exact:true }).first()).toBeVisible();
    const dayPicker = page.getByLabel('Completar proyección');
    await dayPicker.selectOption({index:1});
    await page.locator('[data-plan-day] [data-metric="ufPlan"]').first().fill('10.25');
    await dayPicker.selectOption({index:2});
    await page.locator('[data-plan-day] [data-metric="ufPlan"]').first().fill('3.5');
    await dayPicker.selectOption('');
    await expect(page.locator('[data-plan-day] [data-metric="ufPlan"]').first()).toHaveAttribute('placeholder','13.75');
    await page.getByRole('button',{name:'Guardar proyección', exact:true}).click();
    await expect(page.getByText('Proyección guardada.')).toBeVisible();
    await page.getByRole('button', {name:'UF por día',exact:true}).click();
    await expect(page.getByRole('heading', {name:'UF por día'})).toBeVisible();
    await expect(page.locator('[data-uf-dated-total]')).toHaveText('—');
    const publicCell = page.locator('[data-uf-day] input').first();
    await expect(publicCell).toHaveValue('');
    await publicCell.fill('25.5');
    await expect(page.locator('[data-sync-state]')).toHaveText('Borrador sincronizado');
    const peer = await mobile.newPage();
    await peer.goto(workLink);
    await peer.getByLabel('Sección comercial').selectOption({label:'Proyección semanal'});
    await peer.getByRole('button',{name:'UF por día',exact:true}).click();
    await expect(peer.locator('[data-uf-day] input').first()).toHaveValue('25.5');
    await expect(peer.locator('[data-uf-dated-total]')).toHaveText('25,5');
    await peer.getByRole('button',{name:'Guardar UF por día'}).click();
    await expect(peer.getByText('Proyección guardada.')).toBeVisible();
    await peer.close();
    await page.reload();
    await page.getByRole('button',{name:'Proyección semanal'}).click();
    await page.getByRole('button',{name:'Formularios',exact:true}).click();
    await page.locator('[data-projection-pane="forms"] summary').filter({hasText:'Coordinación dos'}).click();
    await page.getByRole('button',{name:'Ver formulario',exact:true}).click();
    await expect(page.getByRole('dialog').getByLabel('Ventas cerradas')).toBeDisabled();
    await page.getByRole('button',{name:'Cerrar',exact:true}).click();
    await page.getByRole('button',{name:'Enviar formularios', exact:true}).click();
    await page.getByRole('checkbox',{name:/Coordinación dos/}).check();
    const dateChoices=page.locator('[name="requested-day"]');
    for(const choice of await dateChoices.all())await choice.uncheck();
    await page.locator('[name="requested-day"][value="2026-12-01"]').check();
    await page.locator('[name="requested-day"][value="2026-12-03"]').check();
    await page.getByRole('button',{name:'Preparar enlaces'}).click();
    const publicFormLink = await page.getByLabel('Enlace individual').inputValue();
    const linkPeer = await mobile.newPage();
    await linkPeer.goto(workLink);
    await linkPeer.getByLabel('Sección comercial').selectOption({label:'Proyección semanal'});
    await linkPeer.getByRole('button',{name:'Formularios',exact:true}).click();
    const coordinatorGroup = linkPeer.locator('[data-projection-pane="forms"] .group').filter({hasText:'Coordinación dos'});
    await coordinatorGroup.locator(':scope > summary').click();
    await coordinatorGroup.getByRole('button',{name:'Enviar formulario',exact:true}).click();
    await expect(linkPeer.locator('[name="requested-day"]:checked')).toHaveCount(2);
    await linkPeer.getByRole('button',{name:'Preparar enlace',exact:true}).click();
    await expect(linkPeer.getByLabel('Enlace individual')).toHaveValue(publicFormLink);
    await linkPeer.close();
    const publicForm = await mobile.newPage();
    await publicForm.goto(publicFormLink);
    await expect(publicForm.locator('details.executive > summary')).toContainText('Ejecutivo de Coordinación dos');
    await publicForm.locator('select[name=source]').selectOption('PV');
    const date=publicForm.locator('select[name=day]');
    await expect(date.locator('option')).toHaveCount(3);
    await expect(date.locator('option[value="2026-12-02"]')).toHaveCount(0);
    const publicToken=new URL(publicFormLink).hash.slice(1);
    const opened=(await db.query('select public.pdr_commercial_public_form($1,$2,$3) v',[publicToken,'read',{}])).rows[0].v;
    const [executive]=opened.roster;
    await expect(db.query('select public.pdr_commercial_public_form($1,$2,$3) v',[publicToken,'draft',{
      version:opened.version,rows:[{executive:executive.id,day:'2026-12-02',status:'Gestión'}],
    }])).rejects.toThrow('fechas solicitadas');
    await date.selectOption('2026-12-01');
    await publicForm.getByLabel('Entrevistas realizadas',{exact:true}).fill('1');
    await publicForm.getByLabel('Ventas cerradas').fill('1');
    await publicForm.getByLabel('UF vendidas').fill('5.25');
    await publicForm.getByRole('button',{name:'Enviar al jefe'}).click();
    await expect(publicForm.getByText(/Tu información quedó guardada/)).toBeVisible();
    await publicForm.reload();
    await expect(publicForm.getByText(/Tu información quedó guardada/)).toBeVisible();
    await publicForm.close();
    await page.getByRole('button',{name:'Cerrar',exact:true}).click();
    await page.locator('nav button').filter({hasText:'Entrevistas'}).click();
    await expect(page.locator('.sc-week .sc-surface')).toContainText('5,25');
    await expect(page.locator('.sc-week canvas').first()).toBeVisible();
    const received = page.getByRole('row').filter({hasText:'Coordinación dos',has:page.getByRole('button',{name:'Revisar respuesta'})});
    await expect(received).toContainText('Recibido');
    await received.getByRole('button',{name:'Revisar respuesta'}).click();
    await expect(page.getByRole('dialog')).toContainText('Ejecutivo de Coordinación dos');
    await page.getByRole('button',{name:'Cerrar',exact:true}).click();
    await page.locator('nav button').filter({hasText:'Proyección'}).click();
    await page.getByRole('button',{name:'UF por día',exact:true}).click();
    await expect(page.locator('[data-uf-dated-total]')).toHaveText('30,75');
    await page.getByRole('button',{name:'Metas mensuales',exact:true}).click();
    const monthly = page.locator('.monthly-goals tbody tr');
    await expect(monthly.filter({hasText:'Coordinación cuatro'}).locator('td').nth(1)).toHaveText('25,5');
    await expect(monthly.filter({hasText:'Coordinación dos'}).locator('td').nth(1)).toHaveText('5,25');
    await page.getByRole('button',{name:'Proyección',exact:true}).click();
    await page.locator('#plan-day').selectOption('month');
    await expect(page.locator('[data-projection-pane="summary"]')).toContainText('30,75');
    await page.locator('#plan-day').selectOption('');
    await page.getByRole('button',{name:'Revisar y cerrar'}).click();
    await page.getByLabel('Aprobar e incluir').check();
    await page.getByRole('button',{name:'Cerrar y archivar'}).click();
    await expect(page.getByText('Cerrada',{exact:true})).toBeVisible();
    await page.locator('nav button').filter({hasText:'Historial'}).click();
    const reportRow = page.getByRole('row').filter({hasText:'30,75'});
    const manager=await mobile.newPage();
    const errors=[];
    manager.on('pageerror',error=>errors.push(error.message));
    manager.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await manager.goto('/?inicio');
    await manager.getByRole('link',{name:/Gabriel De Luca/}).click();
    await expect(manager).toHaveURL(/\?gerencia/);
    await expect(manager).toHaveTitle(/Gabriel De Luca/);
    await expect(manager.getByText(/Gabriel De Luca · Gerente/)).toBeVisible();
    await expect(manager.locator('vite-error-overlay')).toHaveCount(0);
    await manager.locator('#month').selectOption('2026-12');
    await expect(manager.locator('.management .stats')).toContainText('30,75');
    await expect(manager.getByRole('heading',{name:'Detalle por jefatura'})).toBeVisible();
    await manager.getByRole('button',{name:'Panel gráfico'}).click();
    await expect(manager.getByRole('heading',{name:'Detalle por jefatura'})).toHaveCount(0);
    await expect(manager.getByRole('heading',{name:'Comparación y evolución'})).toBeVisible();
    await expect(manager.locator('.sc-charts figure')).toHaveCount(6);
    await expect(manager.locator('.sc-charts figure').first()).toContainText('30,75');
    await manager.getByRole('button',{name:'Resumen',exact:true}).click();
    await manager.locator('details[data-key="OLIMPO"] > summary').click();
    await manager.locator('details[data-key="OLIMPO"] details summary').filter({hasText:'Coordinación dos'}).click();
    await expect(manager.getByText('Ejecutivo de Coordinación dos',{exact:true})).toBeVisible();
    await manager.getByRole('button',{name:'Abrir asistente comercial'}).click();
    await expect(manager.getByRole('log')).toContainText('¡Hola, Gabriel! ¿Qué necesitas?');
    await expect(manager.getByRole('group',{name:'Preguntas sugeridas'}).getByRole('button')).toHaveCount(5);
    await manager.getByRole('button',{name:'¿Qué jefe lleva más UF este mes?'}).click();
    await expect(manager.getByRole('log').locator('.chat-metric').last()).toContainText('Manuel Olmedo · OLIMPO · 30,75 UF');
    await manager.getByRole('button',{name:'Reiniciar'}).click();
    await expect(manager.getByRole('log')).toContainText('¡Hola, Gabriel!');
    await manager.getByLabel('Pregunta comercial').fill('cuantas uf llevamos en olimpo');
    await manager.getByLabel('Pregunta comercial').press('Enter');
    await expect(manager.getByRole('log')).toContainText('30,75 UF');
    await manager.getByLabel('Pregunta comercial').fill('¿y por ejecutivo?');
    await manager.getByLabel('Pregunta comercial').press('Enter');
    await expect(manager.getByRole('log').locator('.chat-metric').last()).toContainText('Ejecutivo de Coordinación dos · 5,25 UF');
    await expect(manager.getByRole('log').locator('.chat-metric').last()).not.toContainText('MATRIX');
    await expect(manager.locator('html').evaluate(el=>el.scrollWidth)).resolves.toBe(390);
    await manager.screenshot({path:testInfo.outputPath('chat-gerencia.png')});
    await manager.getByLabel('Pregunta comercial').fill('Oye, ¿me puedes contar cómo le está yendo a la gente de Manuel?');
    await manager.getByLabel('Pregunta comercial').press('Enter');
    await expect(manager.getByRole('log').locator(':scope > :last-child')).toContainText('30,75 UF');
    await manager.getByRole('button',{name:'Reiniciar'}).click();
    await expect(manager.getByRole('log').locator('p')).toHaveCount(1);
    await manager.keyboard.press('Escape');
    await expect(manager.getByRole('button',{name:'Abrir asistente comercial'})).toBeVisible();
    expect(errors).toEqual([]);
    await manager.close();
    await reportRow.getByRole('checkbox').check();
    await page.getByText('Descargar',{exact:true}).click();
    const [ufFile] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button',{name:'Descargar Excel',exact:true}).click(),
    ]);
    const ufBook = new ExcelJS.Workbook();
    await ufBook.xlsx.readFile(await ufFile.path());
    expect(ufBook.getWorksheet('Resumen').getCell('I2').value).toBe(30.75);
    expect(ufBook.getWorksheet('UF por día').getColumn(5).values).toEqual(expect.arrayContaining([25.5,5.25,30.75]));
    await page.getByRole('button',{name:'Enviar reporte semanal'}).click();
    await page.getByLabel('Destinatarios').selectOption('all');
    await expect(page.getByLabel('Mensaje')).toHaveValue(/100 %/);
    await page.getByRole('button',{name:'Cerrar',exact:true}).click();
    await page.getByRole('button',{name:'Eliminar semana y reporte',exact:true}).click();
    await page.getByRole('button',{name:'Cancelar',exact:true}).click();
    await page.getByRole('button',{name:'Eliminar semana y reporte',exact:true}).click();
    await page.getByRole('button',{name:'Sí, eliminar semana y reporte'}).click();
    await expect(page.getByRole('button',{name:'Eliminar semana y reporte',exact:true})).toHaveCount(0);
    await page.locator('#commercial-period').selectOption('2026-12');
    await page.getByText('Gestionar fechas',{exact:true}).click();
    await page.getByRole('button',{name:'Eliminar mes comercial',exact:true}).click();
    await page.getByRole('button',{name:'Sí, eliminar el mes y sus semanas'}).click();
    await expect(page.locator('#commercial-period option[value="2026-12"]')).toHaveCount(0);
    const deletedForm = await mobile.newPage();
    await deletedForm.goto(publicFormLink);
    await expect(deletedForm.getByRole('heading',{name:'Formulario no disponible'})).toBeVisible();
    await deletedForm.close();
    await page.goto('/?unidad=OLIMPO&publico=1&seccion=dotacion');
    await page.getByRole('checkbox',{name:'Ver todo'}).check();
    const retiredName='Ejecutivo de Coordinación tres';
    await page.getByRole('row').filter({hasText:retiredName}).getByRole('button',{name:'Eliminar'}).click();
    await page.getByRole('button',{name:'Eliminar de dotación',exact:true}).click();
    await expect(page.getByText(retiredName,{exact:true})).toHaveCount(0);
    await page.reload();
    await page.getByRole('checkbox',{name:'Mostrar inactivos'}).check();
    await expect(page.getByText(retiredName,{exact:true})).toHaveCount(0);
    await page.getByRole('checkbox',{name:'Ver todo'}).check();
    await expect(page.getByText(retiredName,{exact:true})).toHaveCount(0);
    await page.goto('/?unidad=OLIMPO&seccion=dotacion');
    await page.getByLabel('Correo de trabajo').fill(identity.email);
    await page.getByText('Ya tengo contraseña',{exact:true}).click();
    await page.getByLabel('Contraseña', { exact: true }).fill('solo-prueba-local');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mi dotación – OLIMPO' })).toBeVisible();
    await page.getByRole('button', { name: 'Agregar integrante' }).click();
    await page.getByLabel('Nombre completo').fill('Coordinación de prueba');
    await page.getByLabel('Vigencia desde').fill('2026-11-01');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.locator('summary').filter({ hasText: 'Coordinación de prueba' }).click();
    await page.getByRole('button', { name: 'Agregar ejecutivo' }).click();
    await page.getByLabel('Nombre completo').fill('Ejecutivo de prueba');
    await page.getByLabel('Vigencia desde').fill('2026-11-01');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.getByRole('button', { name: 'Proyección semanal', exact: false }).click();
    await page.getByRole('button',{name:'Metas mensuales',exact:true}).click();
    await page.locator('#goal-month').fill('2026-12');
    await page.getByLabel('Meta UF · Coordinación de prueba',{exact:true}).fill('20');
    await page.getByRole('button',{name:'Guardar meta de Coordinación de prueba'}).click();
    await expect(page.getByText('Meta mensual guardada.')).toBeVisible();
    await page.locator('#week').selectOption('new');
    await page.getByLabel('Inicio', { exact: true }).fill('2026-11-30');
    await page.getByLabel('Término', { exact: true }).fill('2026-12-06');
    await page.getByLabel('Período comercial').fill('Diciembre');
    await page.getByLabel('Objetivo UF').fill('10');
    await page.getByRole('dialog').getByRole('button', { name: 'Crear semana' }).click();
    await page.getByRole('button',{name:'Proyección',exact:true}).click();
    await page.getByLabel('Coordinación de prueba · PORTEO Proyección', {exact:true}).fill('5');
    await page.getByRole('button',{name:'UF por día',exact:true}).click();
    await page.getByRole('button',{name:'Proyección',exact:true}).click();
    await expect(page.getByLabel('Coordinación de prueba · PORTEO Proyección', {exact:true})).toHaveValue('5');
    await expect(page.locator('.worksheet tfoot')).toContainText('5');
    await page.getByRole('button', { name: 'Guardar proyección' }).click();
    await expect(page.getByRole('status').filter({hasText:'Proyección guardada.'})).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Proyección semanal' }).click();
    await expect(page.getByLabel('Coordinación de prueba · PORTEO Proyección', {exact:true})).toHaveValue('5');
    await page.screenshot({path:testInfo.outputPath('proyeccion.png')});
    await page.locator('#week').selectOption('new');
    await expect(page.getByRole('dialog').getByRole('heading', {name:'Crear planificación semanal'})).toBeVisible();
    await page.getByRole('button',{name:'Cancelar',exact:true}).click();
    await page.getByRole('button',{name:'Formularios',exact:true}).click();
    await page.locator('summary').filter({ hasText: 'Coordinación de prueba' }).click();
    await page.getByRole('button', { name: 'Enviar formulario', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const link = await dialog.getByLabel('Enlace individual').inputValue();
    await expect(dialog.getByRole('link',{name:'Enviar por WhatsApp'})).toHaveAttribute('href', /\/\?text=/);
    await expect(dialog.getByRole('link',{name:'Enviar por correo'})).toHaveAttribute('href', /^mailto:/);
    await page.getByRole('button',{name:'Cerrar',exact:true}).click();
    await page.locator('summary').filter({hasText:'Coordinación de prueba'}).click();
    await page.getByRole('button', { name: 'Enviar formulario', exact: true }).click();
    await expect(dialog.getByLabel('Enlace individual')).toHaveValue(link);
    const participant = await mobile.newPage();
    await participant.goto(link);
    await expect(participant.locator('main')).toContainText('Ejecutivo de prueba', { timeout: 10000 });
    await participant.locator('select[name=source]').selectOption('PV');
    await participant.getByLabel('Fecha', { exact:true }).fill('2026-12-01');
    await participant.getByLabel('Entrevistas realizadas', { exact: true }).fill('2');
    await participant.getByLabel('UF vendidas').fill('9.50');
    await participant.screenshot({path:testInfo.outputPath('formulario-movil.png')});
    await participant.getByRole('button', { name: 'Enviar al jefe' }).click();
    await expect(participant.getByText(/Tu información quedó guardada/)).toBeVisible();
    await participant.reload();
    await expect(participant.getByText(/Tu información quedó guardada/)).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await page.locator('nav button').filter({ hasText: 'Entrevistas' }).click();
    await page.getByRole('button', { name: 'Revisar respuesta' }).click();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.locator('nav button').filter({ hasText: 'Minutas' }).click();
    await page.getByRole('button', { name: 'Crear minuta' }).click();
    await page.getByLabel('Título', { exact: true }).fill('Revisión semanal');
    await page.getByLabel('Acuerdos', { exact: true }).fill('Revisar las fuentes de la semana');
    await page.getByRole('button', {name:'+ Agregar compromiso'}).click();
    await page.getByLabel('Compromiso', {exact:true}).fill('Preparar la próxima reunión');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.getByText('Revisión semanal', { exact: false }).first().click();
    await page.getByRole('button', { name: 'Asignar compromiso' }).click();
    await page.getByLabel('Tarea', { exact: true }).fill('Revisar seguimiento');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.locator('nav button').filter({ hasText: 'Proyección' }).click();
    await page.getByRole('button',{name:'UF por día',exact:true}).click();
    const ufDay = page.getByLabel('Coordinación de prueba · UF 01/12/2026', {exact:true});
    await expect(ufDay).toHaveAttribute('placeholder','9,5');
    await page.getByLabel('Coordinación de prueba · UF 02/12/2026', {exact:true}).fill('1.25');
    await expect(page.locator('[data-uf-dated-total]')).toHaveText('10,75');
    await page.getByRole('button',{name:'Guardar UF por día'}).click();
    await expect(page.getByRole('status').filter({hasText:'Proyección guardada.'})).toBeVisible();
    await page.locator('.daily-uf-panel').screenshot({path:testInfo.outputPath('uf-por-dia.png')});
    await page.getByRole('button',{name:'Metas mensuales',exact:true}).click();
    await page.locator('#goal-month').fill('2026-12');
    await expect(page.locator('[data-goal-remaining]')).toHaveText('9,25');
    await page.getByRole('button',{name:'Proyección',exact:true}).click();
    await page.getByRole('button', { name: 'Revisar y cerrar' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Cerrar y archivar' }).click();
    await expect(page.getByText('Cerrada', {exact:true})).toBeVisible();
    await page.locator('nav button').filter({ hasText: 'Historial' }).click();
    await expect(page.getByRole('heading',{name:'Historial y reportes'})).toBeVisible();
    await expect(page.getByText('10,75',{exact:true})).toBeVisible();
    await page.getByRole('checkbox').check();
    await page.getByText('Descargar',{exact:true}).click();
    for (const [label, ext] of [
      ['Descargar Excel', 'xlsx'],
      ['Descargar PDF', 'pdf'],
    ]) {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: label }).click();
      expect((await download).suggestedFilename()).toMatch(new RegExp('\\.' + ext + '$'));
    }
    await participant.reload();
    await expect(participant.getByRole('heading', { name: 'Formulario no disponible' })).toBeVisible();
    await page.getByRole('button', { name: 'Mi dotación' }).click();
    await page.getByRole('button', { name: 'Agregar integrante' }).click();
    await page.getByLabel('Nombre completo').fill('Coordinación de destino');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    const origin = page.locator('.roster-group').filter({has:page.getByText('Coordinación de prueba',{exact:true})});
    const dest = page.locator('.roster-group').filter({has:page.getByText('Coordinación de destino',{exact:true})});
    if (await origin.getAttribute('open') === null) await origin.locator('summary').click();
    await origin.getByText('Ejecutivo de prueba', {exact:true}).dragTo(dest.locator('summary'));
    const memberRow = (group) => group.getByRole('row').filter({hasText:'Ejecutivo de prueba'});
    await expect(memberRow(dest)).toBeVisible();
    await expect(memberRow(origin)).toHaveCount(0);

    await page.keyboard.press('Tab');
    await memberRow(dest).getByRole('button',{name:'Mover',exact:true}).focus();
    await page.keyboard.press('Enter');
    await dialog.getByLabel('Nuevo coordinador').selectOption({label:'Coordinación de prueba'});
    await dialog.getByRole('button',{name:'Confirmar traslado'}).click();
    await expect(memberRow(origin)).toBeVisible();

    await memberRow(origin).getByRole('button',{name:'Eliminar',exact:true}).click();
    await expect(dialog.getByText(/¿Estás seguro de eliminar/)).toContainText('Ejecutivo de prueba');
    await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
    await expect(memberRow(origin)).toBeVisible();
    await memberRow(origin).getByRole('button',{name:'Eliminar',exact:true}).click();
    await dialog.getByRole('button',{name:'Eliminar de dotación',exact:true}).click();
    await expect(memberRow(origin)).toHaveCount(0);
    await page.getByRole('checkbox',{name:'Mostrar inactivos'}).check();
    await expect(memberRow(origin)).toContainText('Inactivo');
    expect(errs).toEqual([]);
  } finally {
    await mobile.close();
    await db.close();
  }
});
