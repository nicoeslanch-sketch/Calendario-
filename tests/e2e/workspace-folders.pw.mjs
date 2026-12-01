import { test, expect } from '@playwright/test';

test('permite ocultar carpetas vacías y distribuye las tareas por título de carpeta', async ({ page }) => {
  const profile = { id: 'tomas', name: 'Tomás Espinoza', locked: false };
  const folders = [
    { id: 'zeta', name: 'Ventas', assignee: profile.id },
    { id: 'alpha', name: 'Acuerdos', assignee: profile.id },
    { id: 'empty', name: 'Carpeta libre', assignee: profile.id },
  ];
  const draft = {
    id: 'minute-1', title: 'Minuta semanal', state: 'draft', folders,
    notes: [
      { id: 'note-zeta', folder_id: 'zeta', text: 'Revisar ventas', priority: 'alta' },
      { id: 'note-alpha', folder_id: 'alpha', text: 'Confirmar acuerdos', priority: 'media' },
    ],
  };
  const assignments = [];
  await page.addInitScript(({ profile, draft }) => {
    globalThis.sessionStorage.setItem('pdr-workspace-session-v1', JSON.stringify({
      profile: profile.id, token: 'sesion-de-prueba', expires_at: new Date(Date.now() + 60000).toISOString(),
    }));
    globalThis.sessionStorage.setItem('pdr-draft-' + profile.id, JSON.stringify(draft));
  }, { profile, draft });
  await page.route('http://127.0.0.1:4198/rest/v1/rpc/**', async (route) => {
    const path = route.request().url();
    let result = [];
    if (path.endsWith('/pdr_profiles')) result = [profile];
    if (path.endsWith('/pdr_workspace')) {
      const { p_action: action, p_payload: payload } = route.request().postDataJSON();
      if (action === 'save_minute') {
        for (const folder of payload.analysis.folders) {
          for (const task of folder.tasks) {
            assignments.push({
              id: task.source_id, title: task.title, minute_title: payload.title,
              assignee: task.assignee, owner_id: profile.id, folder_name: folder.name,
              priority: task.priority, status: 'sin_iniciar',
            });
          }
        }
      }
      result = { minutes: [], folders, milestones: [], tasks: assignments };
    }
    await route.fulfill({ json: result });
  });

  await page.goto('/?view=minutes');
  await page.getByRole('button', { name: /Crear una minuta/ }).click();
  const board = page.getByRole('region', { name: 'Carpetas de la minuta' });
  const hide = page.getByRole('checkbox', { name: 'Ocultar carpetas vacías' });
  await expect(board.getByRole('heading', { name: 'Carpeta libre' })).toBeVisible();
  await hide.check();
  await expect(board.getByRole('heading', { name: 'Carpeta libre' })).toHaveCount(0);
  await expect(page.getByText('1 carpeta oculta')).toBeVisible();
  const move = page.locator('[data-move-note=note-zeta]');
  await expect(move.locator('option[value=empty]')).toHaveText('Carpeta libre');
  await hide.uncheck();
  await expect(board.getByRole('heading', { name: 'Carpeta libre' })).toBeVisible();
  await hide.check();
  const more = page.locator('.minute-more summary');
  await expect(page.getByRole('button', { name: 'Guardar borrador' })).toBeHidden();
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Guardar borrador' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analizar minuta' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: /Guardar minuta y distribuir/ }).click();

  await expect(page.locator('.assignment-group-heading h2')).toHaveText(['Acuerdos', 'Ventas']);
  await expect(page.getByRole('region', { name: 'Acuerdos' }).getByRole('heading', { name: 'Confirmar acuerdos' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ventas' }).getByText('Minuta · Minuta semanal')).toBeVisible();
  await page.getByLabel('Buscar tareas', { exact: true }).fill('Ventas');
  await expect(page.locator('.assignment-group-heading h2')).toHaveText(['Ventas']);
});
