import { expect, test } from '@playwright/test';

test('la ayuda de portada explica las unidades y permite ampliar las capturas', async ({ page, request }) => {
  await page.route('**/rest/v1/rpc/pdr_profiles', route => route.fulfill({ json: [] }));
  await page.goto('/?inicio');
  await page.getByRole('link', { name: 'Ayuda', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ayuda para jefes de venta' })).toBeVisible();
  const teams = page.getByRole('navigation', { name: 'Acceso a unidades' });
  await expect(teams.getByRole('link')).toHaveCount(3);
  await expect(teams.getByRole('link', { name: 'Mauricio Segura MATRIX' })).toHaveAttribute('href', '/?unidad=MATRIX&publico=1');
  const index = page.getByRole('navigation', { name: 'Secciones de ayuda' });
  await expect(index.getByRole('link')).toHaveCount(9);
  await index.getByRole('link', { name: 'Ver y enviar formularios' }).click();
  await expect(page).toHaveURL(/#formularios$/);
  const preview = page.getByRole('link', { name: 'Ampliar captura de Ver y enviar formularios' });
  await preview.click();
  const zoom = page.getByRole('dialog', { name: 'Ver y enviar formularios' });
  await expect(zoom.getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(zoom).toBeHidden();
  await expect(preview).toBeFocused();
  const captures = await page.locator('.guide-preview img').evaluateAll(images => images.map(img => img.src));
  for (const src of captures) {
    const image = await request.get(src);
    expect(image.ok()).toBe(true);
    expect(image.headers()['content-type']).toContain('image/webp');
  }
});

test('la ayuda se adapta al celular y conserva la unidad y la sección de origen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ayuda&unidad=MATRIX&publico=1&seccion=dotacion#dotacion');
  const index = page.getByRole('navigation', { name: 'Secciones de ayuda' });
  await expect(index.getByRole('link', { name: 'Mi dotación' })).toHaveAttribute('aria-current', 'location');
  await expect(page.getByRole('link', { name: 'Volver a MATRIX' })).toHaveAttribute('href', '/?unidad=MATRIX&publico=1&seccion=dotacion');
  expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(390);
});
