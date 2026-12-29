import { showDay, UNITS } from './model.js';
import { fold } from './chat-names.js';
import { monthName } from './ranking.js';

const alphabetic=(a,b)=>a.name.localeCompare(b.name,'es-CL',{sensitivity:'base'});

export function asksForZeroNames(input){
  const q=fold(input).replace(/\b(?:por favor|porfa)\b/g,'').trim();
  return /^(?:y )?(?:(?:dime )?(?:quienes|quien|cuales) (?:son|son ellos|estan en cero|siguen en cero)|(?:(?:dame|muestra(?:me)?|dime|lista(?:me)?|quiero ver|ver) )?(?:los |sus )?nombres|(?:la )?lista(?: completa)?)$/.test(q);
}

export function zeroSalesSummary(report,groups,person,{names=false,split,ranked=false,ascending=false}={}){
  const relevant=person?groups.filter(g=>g.unit===person.unit&&g.name===(person.group??person.name)):groups;
  const scoped=relevant.map(g=>{
    const people=person?.group?[person]:g.people;
    return {name:g.name,unit:g.unit,total:people.length,people:people.filter(p=>p.zero).sort(alphabetic)};
  });
  const units=[...new Set(scoped.map(g=>g.unit))];
  const title=person?.name??(units.length===1?UNITS[units[0]]+' · '+units[0]:units.join(' · ')||'Selección actual');
  const total=scoped.reduce((n,g)=>n+g.total,0);
  const count=scoped.reduce((n,g)=>n+g.people.length,0);
  const caption=[person?.unit,report.month&&monthName(report.month)+' '+report.month.slice(0,4),'Corte '+showDay(report.cut)].filter(Boolean).join(' · ');
  let sections=names||split==='coordinator'?scoped:
    split==='unit'?units.map(unit=>{
      const list=scoped.filter(g=>g.unit===unit);
      return {name:UNITS[unit],unit,total:list.reduce((n,g)=>n+g.total,0),people:list.flatMap(g=>g.people)};
    }):[];
  if(names)sections=sections.filter(g=>g.people.length);
  sections.sort(names||!ranked
    ?(a,b)=>a.unit.localeCompare(b.unit)||alphabetic(a,b)
    :(a,b)=>(ascending?1:-1)*(a.people.length-b.people.length)||alphabetic(a,b));
  return {title,caption,total,count,names,sections:sections.map(g=>({
    title:g.name+(units.length>1||split==='unit'?' · '+g.unit:''),
    total:g.total,count:g.people.length,
    people:names?g.people.map(p=>p.name):[],
  }))};
}

export function zeroSalesText(summary){
  const {title,caption,count,total,sections}=summary;
  const lead=total?count+' de '+total+' en cero':'Sin ejecutivos en el corte para esta selección.';
  return ['Cero ventas · '+title,caption,lead,...sections.flatMap(s=>[
    s.title+' · '+s.count+' de '+s.total+' en cero',...s.people.map(name=>'• '+name),
  ])].join('\n');
}

export function renderZeroSales(summary){
  const element=(tag,text,className)=>{
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    if(className)node.className=className;
    return node;
  };
  const {title,caption,count,total,sections}=summary;
  const card=element('article',null,'chat-zero');
  card.setAttribute('aria-label','Resultado de cero ventas');
  card.append(
    element('div','Cero ventas','chat-zero-label'),
    element('h3',title),
    element('div',caption,'chat-zero-caption'),
  );
  const tally=element('div',null,'chat-zero-tally');
  if(total)tally.append(element('strong',String(count)),element('span','de '+total+' ejecutivos sin ventas'));
  else tally.append(element('span','Sin ejecutivos en el corte para esta selección.'));
  card.append(tally);
  for(const section of sections){
    const group=element('div',null,'chat-zero-group');
    const heading=element('div',null,'chat-zero-group-heading');
    heading.append(element('h4',section.title),element('span',section.count+' de '+section.total));
    group.append(heading);
    if(section.people.length){
      const list=element('ul');
      list.setAttribute('aria-label','Ejecutivos sin ventas · '+section.title);
      for(const name of section.people)list.append(element('li',name));
      group.append(list);
    }
    card.append(group);
  }
  return card;
}
