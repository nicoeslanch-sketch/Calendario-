import { test, expect } from '@playwright/test';

test('la jefatura ajusta el cierre y conserva el ranking al guardar',async({page})=>{
  const period={month:'2026-12',start:'2026-12-05',end:'2027-01-04'};
  const roster=[{id:'c',name:'Ana Pérez',available:true,generation:1}];
  const form={id:'f',coordinator:'c',name:'Ana Pérez',roster:[],approved:[],state:'No generado',version:0,projection:{ufReal:777}};
  const week={id:'w',unit:'MATRIX',month:period.month,start_date:'2026-12-14',end_date:'2026-12-20',catalog:[],forms:[form],tasks:[],minutes:[],closed:false};
  let state={meetings:[],roster,weeks:[week],periods:[],history:{},goals:{'2026-12:c':{target:1500}}};
  let revision=1;
  const group={name:'PEREZ SOTO ANA',rank:{'2026-12':{...period,unit:'MATRIX',total:800,uf:800,reconciled:true}},
    teamDays:{'2026-12-16':{uf:100,sales:1}},officialDays:{'2026-12-16':{uf:100,sales:1}}};
  const report={month:period.month,ranking:[period],cut:'2026-12-17',units:{MATRIX:[group]}};
  await page.route('**/rest/v1/rpc/*',async route=>{
    const req=route.request();
    if(req.method()==='OPTIONS')return route.fulfill({status:204});
    const {p_action,p_data}=req.postDataJSON();
    let json={};
    if(req.url().endsWith('pdr_productivity'))json={report};
    else if(p_action==='load')json={state,revision};
    else if(p_action==='roster')json={roster,catalog:[]};
    else if(p_action==='save'){state=p_data.state;json={revision:++revision};}
    else json={revision,roster:1};
    await route.fulfill({json});
  });
  await page.goto('/?unidad=MATRIX&publico=1&seccion=proyeccion&mes=2026-12');
  const row=page.locator('[data-committee-row="0"]');
  await expect(row.locator('[data-forecast="net"]')).toHaveText('800');
  await row.getByLabel('Plan semanal UF',{exact:false}).fill('500');
  await row.getByLabel('UF después de la semana',{exact:false}).fill('250');
  await expect(page.locator('.worksheet input[data-metric="ufPlan"]')).toHaveValue('500');
  await expect(row.locator('[data-forecast="close"]')).toHaveText('1.450');
  await page.getByRole('button',{name:'Guardar proyección',exact:true}).click();
  await expect(page.getByText('Proyección guardada.')).toBeVisible();
  await page.reload();
  await expect(row.locator('[data-forecast="close"]')).toHaveText('1.450');
  await page.locator('.worksheet input[data-metric="ufPlan"]').fill('550');
  await expect(row.getByLabel('Plan semanal UF',{exact:false})).toHaveValue('550');
  await expect(row.locator('[data-forecast="close"]')).toHaveText('1.500');
  await page.setViewportSize({width:390,height:844});
  expect(await page.locator('html').evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(390);
});
