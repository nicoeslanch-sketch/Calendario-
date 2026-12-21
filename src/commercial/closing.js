import { fmt, ratio, esc, showDay, table } from './model.js';
import { monthName, rankedUf } from './ranking.js';
import { matchPeople, words, fold } from './chat-names.js';
import { readTeam } from './public-workspace.js';

export async function workspaceTeams(units){
  async function rpc(name,args){
    const response=await fetch(new URL('/rest/v1/rpc/'+name,import.meta.env.VITE_SUPABASE_URL),{
      method:'POST',headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
      body:JSON.stringify(args),signal:AbortSignal.timeout(16000)
    });
    if(!response.ok)throw Error('No se pudo consultar la gestión.');
    return response.json();
  }
  return Promise.all(units.map(unit=>readTeam(unit,rpc)));
}

// Keep the historical snapshot with the same coordinator, never the successor in a team.
export function preserveClosings(report,previous){
  for(const [unit,groups] of Object.entries(report.units)){
    for(const g of groups){
      const prior=previous?.units[unit]?.find(p=>fold(p.name)===fold(g.name));
      const saved={...prior?.closings,...g.closings};
      const months=Object.keys(saved).filter(m=>m<=report.month).sort().slice(-2);
      if(months.length)g.closings=Object.fromEntries(months.map(m=>[m,saved[m]]));
    }
  }
  return report;
}

export function coordinatorGoal(g,t,month){
  const people=t?.roster.filter(e=>!e.parent)??[];
  const key=name=>words(name).filter(w=>!/^\d+$/.test(w));
  const matches=matchPeople(people,key(g.name));
  const target=matches.length===1?t.goals?.[month+':'+matches[0].id]?.target:null;
  return target>0?Number(target):null;
}

export function progressOf(g,month,teams,archived=false,format=fmt){
  const saved=g.closings?.[month];
  const target=saved?.target??(archived?null:coordinatorGoal(g,teams.find(t=>t.unit===g.unit),month));
  const net=g.rank?.[month]?.uf??null;
  const amount=saved?.issued??net;
  const rate=ratio(amount,target);
  const status=target==null?'Sin meta':rate==null?'Sin dato':amount>=target?'Cumplida':'Faltan '+format(target-amount)+' UF';
  return {net,amount,target,rate,status,saved};
}

export function closingView(report,groups,teams,choice,link=false,format=fmt){
  const pair=report.ranking.slice(-2).reverse().map(p=>p.month);
  const months=choice==='both'?pair.slice().reverse():[pair.includes(choice)?choice:pair[0]];
  const modes=[...pair,'both'];
  const nav=modes.map(m=>`<button data-period="${m}" aria-pressed="${m===(modes.includes(choice)?choice:pair[0])}">${m==='both'?'Comparar':monthName(m)}</button>`).join('');
  const scope=new Set(groups.map(g=>g.unit));
  const all=[...scope].flatMap(unit=>report.units[unit]||[]);
  const filtered=groups.length<all.length;
  const issued=months.map(m=>all.find(g=>g.closings?.[m])?.closings[m]);
  const rows=groups.map(g=>({g,points:months.map((m,i)=>progressOf(g,m,teams,!!issued[i],format))}))
    .sort((a,b)=>(b.points.at(-1).rate??-Infinity)-(a.points.at(-1).rate??-Infinity)||a.g.name.localeCompare(b.g.name,'es'));
  const titles=months.map((month,i)=>{
    const points=rows.map(r=>r.points[i]);
    const goals=points.filter(p=>p.target!=null);
    const won=goals.filter(p=>p.rate>=100);
    const total=rankedUf(groups,month,filtered);
    return `<div><strong>${monthName(month)} · ${format(total)} UF netas</strong><br>${goals.length?won.length+' de '+goals.length+' metas cumplidas':'Sin metas cargadas'}${goals.length&&goals.length<points.length?' · '+(points.length-goals.length)+' sin meta':''}</div>`;
  });
  const comparison=months.length>1;
  const head=['Coordinador',...months.flatMap((m,i)=>comparison?[monthName(m)+' · UF netas',...(issued[i]?['UF emitidas']:[]),'Meta UF',issued[i]?'Avance emitido':'Avance neto']:['UF netas',...(issued[i]?['UF emitidas']:[]),'Meta UF','Avance','Estado'])];
  const body=rows.map(({g,points})=>{
    const name=link?`<button class="sc-link" data-group="${g.index}">${esc(g.name)}</button>`:esc(g.name);
    const cells=points.map((p,i)=>{
      const rate=`<span class="sc-pill ${p.rate>=100?'green':''}">${p.rate==null?'—':format(p.rate)+' %'}</span>`;
      return `<td>${format(p.net)}</td>${issued[i]?'<td>'+format(p.saved?.issued)+'</td>':''}<td>${format(p.target)}</td><td>${rate}${comparison?'<small>'+p.status+'</small>':''}</td>${comparison?'':'<td>'+p.status+'</td>'}`;
    });
    return `<tr><td>${name}<small>${esc(g.unit)} · ${esc(g.team)}</small></td>${cells.join('')}</tr>`;
  });
  const notes=months.map((m,i)=>monthName(m)+' · '+(issued[i]?'Bonolandia al '+showDay(issued[i].cut)+', cumplimiento sobre UF emitidas. Sin meta del archivo no se evalúa.':'Avance sobre UF netas del ranking y metas del espacio de trabajo.'));
  return `<nav class="sc-switch" aria-label="Mes del ranking">${nav}</nav>
    <div class="sc-close-summary">${titles.join('')}</div>
    <p class="sc-foot">Ranking al ${showDay(report.rankCut||report.cut)}. ${notes.join(' ')} El guion indica un dato no disponible.</p>
    ${body.length?table(head,body):'<p>No hay coincidencias.</p>'}`;
}
