export function renderMetricCards(cards){
  const container=document.createElement('div');
  container.className='chat-metrics';
  function add(parent,tag,text,className){
    const el=document.createElement(tag);
    if(text)el.textContent=text;
    if(className)el.className=className;
    parent.append(el);
    return el;
  }
  for(const {title,caption,rows,notes=[]} of cards){
    const card=add(container,'article',null,'chat-metric');
    card.setAttribute('aria-label',title);
    add(card,'h3',title);
    if(caption)add(card,'div',caption,'chat-metric-caption');
    for(const {label,value,detail} of rows){
      const row=add(card,'div',null,'chat-metric-row');
      if(label||value){
        const line=add(row,'div',null,'chat-metric-values');
        if(label)add(line,'span',label);
        if(value)add(line,'strong',value);
      }
      if(detail)add(row,'div',detail,'chat-metric-detail');
    }
    for(const note of notes)if(note)add(card,'div',note,'chat-metric-caption');
  }
  return container;
}
