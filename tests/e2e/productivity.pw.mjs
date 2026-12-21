import {test,expect} from '@playwright/test';
import {Buffer} from 'node:buffer';
test('publicación privada y lectura pública con chat por perfil',async({page})=>{
  const person={name:'Camila Díaz',uf:0,sales:0,zero:true,productivity:1,last:null,p3:1,p6:1,p12:1};
  const indicators={activation:[0.615],teamSales:[1.78],average:[1.34]};
  const units={MATRIX:[{name:'Díaz Montes Camila',base:2,sellers:1,indicators,people:[person,{...person,name:'Lucas Ríos',uf:21.23,sales:1,zero:false,last:'2026-12-13'}]}],OLIMPO:[],PIONEROS:[]};
  const report={units,cut:'2026-12-17',prodCut:'2026-12-04',month:'2026-12',prodMonth:'2026-11',
    indicatorMonths:{activation:['2026-12'],teamSales:['2026-11'],average:['2026-11']}};
  await page.route('**/rest/v1/rpc/pdr_productivity',async route=>{
    const {p_action:a,p_data:d}=route.request().postDataJSON();
    const data=a==='login'?{token:'synthetic'}:a==='list'?{versions:{}}:a==='read'?
      {dates:[report.cut],report:{...report,units:d.scope==='Gerencia'?units:{[d.scope]:units[d.scope]}}}:{ok:true};
    await route.fulfill({json:data});
  });
  await page.goto('/?administracion');
  await page.getByLabel('Contraseña').fill('synthetic');
  await page.getByRole('button',{name:'Entrar como administrador'}).click();
  await expect(page.getByText('Aún no hay cortes publicados.')).toBeVisible();
  await page.locator('#file').setInputFiles({name:'bad.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('invalid')});
  await expect(page.locator('#notice')).toContainText('Falta la hoja');
  await page.locator('#exit').click();
  await expect(page.locator('#file')).toHaveCount(0);
  await page.goto('/?productividad=MATRIX');
  await expect(page.locator('.stats')).toContainText('21');
  const groups=page.locator('.prod-indicators');
  for(const label of ['Activación por mes comercial','Productividad por Ventas del equipo','Productividad promedio del equipo'])
    await expect(groups.getByRole('columnheader',{name:label})).toBeVisible();
  for(const label of ['Rojas','Amarillas','Verdes'])
    await expect(groups.getByRole('columnheader',{name:label})).toHaveCount(0);
  await expect(groups.locator('tbody td').nth(2)).toHaveText('62 %');
  await expect(groups.locator('tbody td').nth(3)).toHaveText('2');
  await expect(groups.locator('tbody td').nth(4)).toHaveText('1');
  await page.getByRole('button',{name:'Cero ventas',exact:true}).click();
  await expect(page.getByText('Camila Díaz')).toBeVisible();
  await expect(page.getByText('Lucas Ríos')).toHaveCount(0);
  await page.getByRole('button',{name:'Ejecutivos',exact:true}).click();
  await page.locator('#find').fill('rios');
  await expect(page.getByText('13/12/2026')).toBeVisible();
  await page.getByRole('button',{name:'Abrir asistente comercial'}).click();
  await page.getByRole('button',{name:'¿Quiénes siguen en cero?'}).click();
  await expect(page.getByRole('log')).toContainText('Camila Díaz');
  await page.getByLabel('Pregunta comercial').fill('y la ultima venta de lucas');
  await page.getByLabel('Pregunta comercial').press('Enter');
  await expect(page.getByRole('log')).toContainText('13/12/2026');
  await page.setViewportSize({width:390,height:820});
  const question=page.getByLabel('Pregunta comercial');
  await question.fill('cuantas uf lleba camlia');
  await question.press('Enter');
  const matches=page.getByRole('group',{name:'Personas encontradas'});
  await expect(matches.getByRole('button')).toHaveCount(2);
  await matches.getByRole('button',{name:/Coordinador/}).click();
  await expect(page.getByRole('log').locator('p').last()).toContainText('21,23 UF');
  await expect(matches).toHaveCount(0);
  await question.fill('y camila');
  await question.press('Enter');
  await matches.getByRole('button',{name:/Ejecutivo/}).click();
  await expect(page.getByRole('log').locator('p').last()).toContainText('0 UF');
  await page.goto('/?productividad=Gerencia');
  await expect(page.locator('.sc-charts figure')).toHaveCount(3);
  await page.locator('#unit').selectOption('MATRIX');
  await expect(page.locator('.stats')).toContainText('21');
  await expect(groups.getByRole('columnheader',{name:'Activación por mes comercial'})).toBeVisible();
  await expect(page.locator('.pdr-assistant')).toHaveCount(1);
  expect(await page.locator('html').evaluate(node=>node.scrollWidth)).toBeLessThanOrEqual(390);
});
