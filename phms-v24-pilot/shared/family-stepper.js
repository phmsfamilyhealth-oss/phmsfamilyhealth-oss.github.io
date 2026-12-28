/* PHMS Family Health: shared, non-destructive four-section navigator. */
(function(){
'use strict';
const medication=!!document.querySelector('#edit .phms-medication-header');
const editor=document.querySelector(medication?'#edit':'#editor');
const header=editor?.querySelector(medication?'.phms-medication-header':'.phms-appointment-header');
if(!editor||!header||header.querySelector('#phmsFamilyStepper'))return;
const labels=medication?['เลือกคน','ข้อมูลยา','วิธีใช้ยา','ตรวจทาน']:['เลือกคน','เรื่องที่นัด','วัน/สถานที่','ตรวจทาน'];
const nav=document.createElement('nav');nav.id='phmsFamilyStepper';nav.className='phms-family-stepper';
nav.dataset.phmsStepper=medication?'medication':'appointment';nav.setAttribute('aria-label','นำทางขั้นตอนกรอกข้อมูล');
const top=document.createElement('div');top.className='phms-family-stepper-top';
const status=document.createElement('strong');status.className='phms-family-stepper-status';status.setAttribute('aria-live','polite');
const actions=document.createElement('div');actions.className='phms-family-stepper-actions';
const prev=document.createElement('button');prev.type='button';prev.textContent='‹ ย้อนกลับ';prev.setAttribute('aria-label','ไปส่วนก่อนหน้า');
const next=document.createElement('button');next.type='button';next.textContent='ถัดไป ›';next.setAttribute('aria-label','ไปส่วนถัดไป');
actions.append(prev,next);top.append(status,actions);
const list=document.createElement('ol');list.className='phms-family-stepper-list';
const buttons=labels.map((label,index)=>{
 const li=document.createElement('li');const button=document.createElement('button');button.type='button';
 button.className='phms-family-stepper-step';button.dataset.phmsStep=String(index+1);
 button.setAttribute('aria-label','ไปส่วนที่ '+(index+1)+' จาก 4 '+label);
 const number=document.createElement('span');number.className='phms-family-stepper-number';number.textContent=String(index+1);number.setAttribute('aria-hidden','true');
 const name=document.createElement('span');name.className='phms-family-stepper-name';name.textContent=label;
 button.append(number,name);li.append(button);list.append(li);return button;
});
nav.append(top,list);header.append(nav);
let current=0,frame=0;
function visible(el){return !!el&&el.getClientRects().length>0&&!el.closest('[hidden]');}
function medicationMethod(){
 const fields=document.getElementById('fields');if(!fields)return null;
 return [...fields.querySelectorAll('h2,h3,h4,label,strong')].find(el=>visible(el)&&/วิธีใช้ยา|วิธีให้ยา|ตารางการใช้ยา|ขนาดยาที่ใช้/.test(el.textContent||''))||null;
}
function target(index){
 if(medication&&index===2){const method=medicationMethod();if(method)return method;}
 const selectors=medication?
  [['#personArea','#requiredLegend'],['#fields'],['#fields .form-group-menu','#fields'],['#reviewBtn']]:
  [['#editor #requiredLegend'],['#scenarioFlow','#phmsPurposeQuickPick'],['#timeFlow','#mainFlow','#date'],['#review']];
 for(const selector of selectors[index]||[]){const el=document.querySelector(selector);if(visible(el))return el;}return null;
}
function update(index){
 current=Math.min(3,Math.max(0,index));
 status.textContent='ขั้นตอนที่ '+(current+1)+' จาก 4 · '+labels[current];
 buttons.forEach((b,i)=>{const active=i===current;b.classList.toggle('is-current',active);
  if(active)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');});
 prev.disabled=current===0;next.disabled=current===3;
}
function navigate(index){
 update(index);const dest=target(current);
 if(dest)dest.scrollIntoView({behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
}
buttons.forEach((button,index)=>button.addEventListener('click',()=>navigate(index)));
prev.addEventListener('click',()=>navigate(current-1));next.addEventListener('click',()=>navigate(current+1));
// The indicator reflects which area is being viewed, not whether clinical data
// is complete. Form validation, save and draft logic remain completely unchanged.
window.addEventListener('scroll',()=>{
 if(frame)return;frame=requestAnimationFrame(()=>{
  frame=0;if(!visible(editor))return;
  let index=0;for(let i=0;i<4;i++){const el=target(i);if(el&&el.getBoundingClientRect().top<=Math.min(220,innerHeight*.34))index=i;}
  if(index!==current)update(index);
 });
},{passive:true});
update(0);
})();