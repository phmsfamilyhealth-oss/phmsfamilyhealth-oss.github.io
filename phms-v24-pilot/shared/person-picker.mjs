/* Shared PHMS person picker. Only renders caller-authorized select options. */
(function(){
 const states=new WeakMap();
 const profiles=new Map();let historyKey=null;
 window.phmsSetPersonPickerScope=function(form,scope){
  historyKey=/^(medication|appointment)$/.test(form)&&/^[0-9a-f]{64}$/.test(scope||'')?'phms.ui.person-picker.v1.'+form+'.'+scope:null;
 };
 window.phmsSetPersonProfiles=function(people){profiles.clear();for(const p of people||[]){if(p&&typeof p.id==='string')profiles.set(p.id,p);}};
 function history(){
  if(!historyKey)return [];
  try{const data=JSON.parse(localStorage.getItem(historyKey)||'[]');return Array.isArray(data)?data.filter(x=>x&&typeof x.id==='string'&&Number.isFinite(x.count)&&x.count>0&&Number.isFinite(x.last)).slice(0,100):[];}catch{return [];}
 }
 window.phmsRememberPerson=function(id){
  if(!historyKey||!profiles.has(id))return;
  const list=history(),previous=list.find(x=>x.id===id);
  const next=[{id,count:Math.min(100000,(previous?.count||0)+1),last:Date.now()},...list.filter(x=>x.id!==id)].slice(0,100);
  try{localStorage.setItem(historyKey,JSON.stringify(next));}catch{}
 };
 function ranked(options){
  const allowed=new Set(options.map(o=>o.value));const stats=history().filter(x=>allowed.has(x.id));
  const recent=stats.slice().sort((a,b)=>b.last-a.last)[0];
  const byFrequency=stats.filter(x=>x.id!==recent?.id).sort((a,b)=>b.count-a.count||b.last-a.last);
  const ids=[recent?.id,...byFrequency.map(x=>x.id)].filter(Boolean);
  const byId=new Map(options.map(o=>[o.value,o]));
  return [...ids.map(id=>byId.get(id)),...options.filter(o=>!ids.includes(o.value))];
 }
 function profileColor(id){const color=String(profiles.get(id)?.cardColor||'');return /^#[0-9a-f]{6}$/i.test(color)?color:null;}
 function avatar(id){
  const p=profiles.get(id),el=document.createElement('span');el.className='phms-person-avatar';el.setAttribute('aria-hidden','true');el.textContent='👤';
  el.style.setProperty('--phms-avatar-color',profileColor(id)||'#9ca3af');
  try{
   const src=String(p?.avatarUrl||'');
   const inline=src.length<=700000&&/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(src);
   const url=new URL(src);
   if(inline||(url.origin==='https://buxvdlfrikpwdscdlcfd.supabase.co'&&url.pathname.startsWith('/storage/v1/object/sign/phms-person-photos/'))){
    const img=document.createElement('img');img.alt='';img.referrerPolicy='no-referrer';img.addEventListener('error',()=>img.remove(),{once:true});img.src=inline?src:url.href;el.append(img);
   }
  }catch{}
  return el;
 }
 // Person status follows the actual access gate, never an unverified URL or
 // empty selector during startup. Keep pending selection in memory until ready.
 const headers=new Map();
 function accessState(){
  const state=document.documentElement?.dataset?.phmsAccess;
  const banner=document.querySelector('#lineHint, #connectionStatus');
  if(state==='blocked'||(state==='pending'&&banner?.dataset.state==='error'))return 'blocked';
  return state==='pending'?'pending':'ready';
 }
 function paintHeader(el,entry){
  const access=accessState(),state=access==='blocked'?'blocked':access==='pending'?'pending':entry.name?'selected':'unselected';
  const signature=JSON.stringify([state,entry.verb,entry.name,entry.id]);
  if(entry.signature===signature)return;
  entry.signature=signature;el.dataset.phmsPersonState=state;
  if(state!=='selected'){
   el.classList.remove('phms-person-header-line');
   el.textContent=state==='blocked'?'ไม่สามารถโหลดข้อมูลได้':state==='pending'?'กำลังเตรียมข้อมูล…':'กรุณาเลือกบุคคล';
   return;
  }
  const label=document.createElement('span');label.className='phms-person-header-name';label.textContent=' '+entry.verb+': '+entry.name;
  el.classList.add('phms-person-header-line');el.replaceChildren(avatar(entry.id),label);
 }
 window.phmsRenderPersonHeader=function(el,verb,name,id){
  if(!el)return;
  const entry={verb,name,id,signature:null};headers.set(el,entry);paintHeader(el,entry);
 };
 function refreshPersonHeaders(){
  for(const [el,entry] of headers)paintHeader(el,entry);
  const startup=document.querySelector('#medicationStartup .startup-person');
  if(startup){const blocked=accessState()==='blocked';startup.dataset.phmsPersonState=blocked?'blocked':'pending';startup.textContent=blocked?'ไม่สามารถโหลดข้อมูลได้':'กำลังเตรียมข้อมูล…';}
 }
 if(typeof MutationObserver==='function'){
  new MutationObserver(refreshPersonHeaders).observe(document.documentElement,{attributes:true,attributeFilter:['data-phms-access']});
  const watchBanner=()=>{const banner=document.querySelector('#lineHint, #connectionStatus');if(banner)new MutationObserver(refreshPersonHeaders).observe(banner,{attributes:true,attributeFilter:['data-state']});refreshPersonHeaders();};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watchBanner,{once:true});else watchBanner();
 }

 window.phmsRenderPersonPicker=function(host,select,opts={}){
  if(!host||!select)return;
  let state=states.get(host);
  if(!state){state={expanded:false,changing:false,last:''};states.set(host,state);}
  const options=ranked(Array.from(select.options).filter(o=>o.value&&!o.disabled));
  const selected=options.find(o=>o.value===select.value);
  if(state.last!==select.value){state.changing=false;state.expanded=false;state.last=select.value;}
  host.replaceChildren();host.classList.add('phms-person-grid');host.setAttribute('role','group');host.setAttribute('aria-label',opts.label||'เลือกบุคคล');
  select.classList.add('phms-person-native');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
  const redraw=()=>window.phmsRenderPersonPicker(host,select,opts);
  function button(text,cls,click,pressed){const el=document.createElement('button');el.type='button';el.className='phms-person-option '+cls;el.textContent=text;if(pressed!==undefined)el.setAttribute('aria-pressed',String(pressed));el.addEventListener('click',click);host.append(el);return el;}
  function choose(o){if(o.value===select.value){state.changing=false;redraw();return;}if(opts.beforeChange&&opts.beforeChange(o.value,select.value)===false)return;
   const previous=select.value;
   const commit=()=>{if(!host.isConnected||select.value!==previous||o.disabled||!Array.from(select.options).includes(o))return;if(opts.beforeChange&&opts.beforeChange(o.value,previous)===false)return;select.value=o.value;select.dispatchEvent(new Event('change',{bubbles:true}));if(host.isConnected)redraw();};
   if(previous&&opts.hasDraft?.()){host.querySelector('.phms-person-change-notice')?.remove();const notice=document.createElement('div');notice.className='phms-person-change-notice';notice.setAttribute('role','group');notice.setAttribute('aria-label','ยืนยันเปลี่ยนบุคคล');const msg=document.createElement('p');msg.textContent='เปลี่ยนเป็น '+o.textContent.trim()+'? ข้อมูลที่กำลังกรอกจะถูกล้าง แต่ข้อมูลที่บันทึกแล้วจะไม่ถูกลบ';notice.append(msg);for(const [label,action] of [['เปลี่ยนบุคคล',commit],['กรอกต่อคนเดิม',()=>notice.remove()]]){const b=document.createElement('button');b.type='button';b.className='phms-person-option';b.textContent=label;b.onclick=action;notice.append(b);}host.append(notice);notice.scrollIntoView({block:'nearest'});return;}commit();}
  function member(o){const el=button('', 'phms-person-member',()=>choose(o),o.value===select.value);const color=profileColor(o.value);if(color){el.style.setProperty('--phms-person-card-color',color);const rgb=color.slice(1).match(/../g).map(x=>parseInt(x,16));const mix=(target,t)=>rgb.map(v=>Math.round(v*(1-t)+target*t));const lum=a=>a.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);const solid=mix(0,.18);el.style.setProperty('--phms-person-card-soft','rgb('+mix(255,.92).join(',')+')');el.style.setProperty('--phms-person-card-solid','rgb('+solid.join(',')+')');el.style.setProperty('--phms-person-card-ink',lum(solid)>.179?'#000':'#fff');}const label=document.createElement('span');label.className='phms-person-name';label.textContent=o.textContent.trim();el.append(avatar(o.value),label);el.dataset.personValue=o.value;return el;}
  function more(text,click){return button(text,'phms-person-more',click);}
  if(selected&&!state.changing){member(selected);if(options.length>1)more('＋ เปลี่ยนบุคคล',()=>{state.changing=true;state.expanded=true;redraw();host.querySelector('button')?.focus();});return;}
  for(const o of (state.expanded?options:options.slice(0,3)))member(o);
  if(!state.expanded&&options.length>3)more('＋ ดูสมาชิกทั้งหมด',()=>{state.expanded=true;redraw();host.querySelectorAll('.phms-person-member')[3]?.focus();});
  if(state.expanded&&selected)more('ยกเลิกการเปลี่ยน',()=>{state.changing=false;state.expanded=false;redraw();});
  if(state.expanded&&!selected&&options.length>3)more('− แสดงน้อยลง',()=>{state.expanded=false;redraw();});
  if(!options.length){const note=document.createElement('p');note.className='phms-person-empty';note.textContent='ยังไม่มีรายชื่อบุคคลที่เลือกได้';host.append(note);}
 };
})();
