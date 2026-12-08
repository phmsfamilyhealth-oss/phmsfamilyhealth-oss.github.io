/* Shared PHMS person picker. Only renders caller-authorized select options. */
(function(){
 const states=new WeakMap();
 window.phmsRenderPersonPicker=function(host,select,opts={}){
  if(!host||!select)return;
  let state=states.get(host);
  if(!state){state={expanded:false,changing:false,last:''};states.set(host,state);}
  const options=Array.from(select.options).filter(o=>o.value&&!o.disabled);
  const selected=options.find(o=>o.value===select.value);
  if(state.last!==select.value){state.changing=false;state.expanded=false;state.last=select.value;}
  host.replaceChildren();host.classList.add('phms-person-grid');host.setAttribute('role','group');host.setAttribute('aria-label',opts.label||'เลือกบุคคล');
  select.classList.add('phms-person-native');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
  const redraw=()=>window.phmsRenderPersonPicker(host,select,opts);
  function button(text,cls,click,pressed){const el=document.createElement('button');el.type='button';el.className='phms-person-option '+cls;el.textContent=text;if(pressed!==undefined)el.setAttribute('aria-pressed',String(pressed));el.addEventListener('click',click);host.append(el);return el;}
  function choose(o){if(o.value===select.value){state.changing=false;redraw();return;}if(opts.beforeChange&&opts.beforeChange(o.value,select.value)===false)return;select.value=o.value;select.dispatchEvent(new Event('change',{bubbles:true}));if(host.isConnected)redraw();}
  function member(o){const el=button('👤 '+o.textContent.trim(),'phms-person-member',()=>choose(o),o.value===select.value);el.dataset.personValue=o.value;return el;}
  function more(text,click){return button(text,'phms-person-more',click);}
  if(selected&&!state.changing){member(selected);if(options.length>1)more('＋ เปลี่ยนบุคคล',()=>{state.changing=true;state.expanded=true;redraw();host.querySelector('button')?.focus();});return;}
  for(const o of (state.expanded?options:options.slice(0,3)))member(o);
  if(!state.expanded&&options.length>3)more('＋ ดูสมาชิกทั้งหมด',()=>{state.expanded=true;redraw();host.querySelectorAll('.phms-person-member')[3]?.focus();});
  if(state.expanded&&selected)more('ยกเลิกการเปลี่ยน',()=>{state.changing=false;state.expanded=false;redraw();});
  if(state.expanded&&!selected&&options.length>3)more('− แสดงน้อยลง',()=>{state.expanded=false;redraw();});
  if(!options.length){const note=document.createElement('p');note.className='phms-person-empty';note.textContent='ยังไม่มีรายชื่อบุคคลที่เลือกได้';host.append(note);}
 };
})();
