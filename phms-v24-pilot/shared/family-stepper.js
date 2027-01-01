/* PHMS Family Health v9 — four actual form screens. Navigation never validates or saves. */
(function(){
'use strict';
const medication=!!document.querySelector('#edit .phms-medication-header');
const editor=document.querySelector(medication?'#edit':'#editor');
const header=editor?.querySelector(medication?'.phms-medication-header':'.phms-appointment-header');
if(!editor||!header||header.querySelector('#phmsFamilyStepper'))return;
const labels=medication?['เลือกคน','ข้อมูลยา','วิธีใช้ยา','ตรวจทาน']:['เลือกคน','เรื่องที่นัด','วัน/สถานที่','ตรวจทาน'];
const nav=document.createElement('nav');nav.id='phmsFamilyStepper';nav.className='phms-family-stepper';
nav.dataset.phmsStepper=medication?'medication':'appointment';nav.setAttribute('aria-label','นำทางสี่หน้าของแบบฟอร์ม');
const list=document.createElement('ol');list.className='phms-family-stepper-list';
const buttons=labels.map((label,index)=>{
 const li=document.createElement('li');const button=document.createElement('button');button.type='button';
 button.className='phms-family-stepper-step';button.dataset.phmsStep=String(index+1);
 button.setAttribute('aria-label','ไปหน้าที่ '+(index+1)+' จาก 4 '+label);
 const number=document.createElement('span');number.className='phms-family-stepper-number';number.textContent=String(index+1);number.setAttribute('aria-hidden','true');
 const name=document.createElement('span');name.className='phms-family-stepper-name';name.textContent=label;
 button.append(number,name);li.append(button);list.append(li);return button;
});
const actions=document.createElement('div');actions.className='phms-family-stepper-actions';
const prev=document.createElement('button');prev.type='button';prev.className='phms-family-stepper-previous';prev.textContent='‹ ย้อนกลับ';prev.setAttribute('aria-label','ไปหน้าก่อนหน้า');
const next=document.createElement('button');next.type='button';next.className='phms-family-stepper-next';next.textContent='ถัดไป ›';next.setAttribute('aria-label','ไปหน้าถัดไป');
actions.append(prev,next);nav.append(list);header.append(nav);
// Shared bottom controls follow the active screen. No independent save implementation.
const footer=document.createElement('footer');footer.id='phmsWizardFooter';
footer.className='phms-family-wizard-footer';footer.setAttribute('aria-label','บันทึกและเปลี่ยนหน้า');
footer.append(actions);editor.append(footer);
// Keep exactly one save-draft action in the original top-right header.
// The original medication and appointment handlers enforce the proper access
// control, minimum identifying fields and server-backed persistence.
const review=document.createElement('section');review.id='phmsWizardReview';review.className='phms-family-wizard-review';review.setAttribute('aria-label','ตรวจทานข้อมูลก่อนบันทึก');
const title=document.createElement('h3');title.textContent='🔎 ตรวจทานก่อนบันทึก';
const description=document.createElement('p');description.className='phms-family-wizard-review-help';description.textContent='ตรวจสอบข้อมูลที่กรอกแล้ว หากข้อมูลจำเป็นยังไม่ครบ ให้กลับไปแก้ไขหรือบันทึกไว้เป็นร่าง';
const summary=document.createElement('dl');summary.className='phms-family-wizard-summary';
review.append(title,description,summary);
const empty=document.createElement('p');empty.id='phmsWizardEmpty';empty.className='phms-family-wizard-empty';empty.hidden=true;
if(medication){
 editor.querySelector('#fields')?.before(empty);editor.insertBefore(review,footer);
 const nativeReview=document.getElementById('reviewPanel');
 if(nativeReview)editor.insertBefore(nativeReview,footer);
}else{
 editor.querySelector('#appointmentFlow')?.before(empty);editor.querySelector('#error')?.before(review);
 const nativeConfirmation=document.getElementById('confirmation');
 if(nativeConfirmation)editor.insertBefore(nativeConfirmation,footer);
}
let current=0;
function syncFinalSaveButton(){
 if(current!==3)return;
 const native=document.getElementById(medication?'confirm':'save');
 const panel=document.getElementById(medication?'reviewPanel':'confirmation');
 const reviewed=!!(panel&&!panel.hidden&&!panel.classList.contains('hidden'));
 editor.dataset.phmsNativeReview=reviewed?'true':'false';
 const busy=!!native&&(native.disabled||native.dataset.phmsSubmitting==='true');
 next.disabled=!reviewed||!native||busy;
 next.setAttribute('aria-disabled',String(next.disabled));
 const status=document.getElementById(medication?'reviewSaveNotice':'saveStatus');
 if(status&&!reviewed)status.textContent='ข้อมูลยังไม่ครบหรือยังไม่ได้ยืนยันสิทธิ์ LINE กรุณากลับไปแก้ไขหรือบันทึกร่างก่อน';
}
const nativeFinalSave=document.getElementById(medication?'confirm':'save');
if(nativeFinalSave)new MutationObserver(syncFinalSaveButton).observe(nativeFinalSave,{attributes:true,attributeFilter:['disabled']});
function text(selector,attribute){
 const el=document.querySelector(selector);if(!el)return '';
 const value=attribute==='value'?el.value:el.textContent;
 return String(value||'').trim();
}
function row(name,value){
 const dt=document.createElement('dt');dt.textContent=name;
 const dd=document.createElement('dd');dd.textContent=String(value||'').trim()||'ยังไม่ระบุ';
 summary.append(dt,dd);
}
function selectedPerson(){
 const headerText=text(medication?'#headerPerson':'#appointmentHeaderPerson');
 const name=headerText.replace(/^.*?เพิ่ม(?:ยา|นัด)ให้[:：]?\s*/,'').trim();
 return /กำลังเตรียม|กรุณาเลือก|ไม่สามารถโหลด|ไม่ระบุ/.test(name)?'':name;
}
function populateReview(){
 summary.replaceChildren();
 if(medication){
  row('บุคคล',selectedPerson());row('การบันทึก',text('#fields .kind-cards button[aria-pressed="true"]'));
  row('ชื่อยา',text('#name','value')||text('#householdName','value'));
  row('รูปแบบยา',text('#form','value'));row('ความแรง',text('#strength','value'));
 }else{
  row('บุคคล',selectedPerson());
  row('ประเภทนัด',text('#scenarioFlow .scenario-grid button[aria-pressed="true"]'));
  row('นัดไปทำอะไร',text('#purpose','value'));
  row('โรงพยาบาล',text('#hospitalSearch','value')||text('#hospital','value'));
  row('วันที่นัด',text('#date','value'));
 }
}
function classifyMedication(){
 if(!medication)return;
 const details=document.querySelector('#medicationDetails');if(!details)return;
 [...details.children].forEach(el=>{
  const heading=el.querySelector(':scope > h3')?.textContent||'';
  const isInformation=/ข้อมูลยา|ยาที่ได้รับเพิ่ม/.test(heading);
  el.dataset.phmsWizardSection=isInformation?'2':'3';
 });
}
function updateEmpty(){
 const step=current+1;
 if(step!==2&&step!==3){empty.hidden=true;return;}
 if(medication){
  const details=document.getElementById('medicationDetails');
  const matching=details&&[...details.children].some(el=>el.dataset.phmsWizardSection===String(step));
  empty.hidden=!!matching;
  empty.textContent='ยังไม่มีรายละเอียดในส่วนนี้ · สามารถไปหน้าถัดไปได้ และกลับมากรอกเมื่อพร้อม';
 }else{
  const node=document.getElementById(step===2?'scenarioFlow':'timeFlow');
  empty.hidden=!!node&&!node.hidden&&!node.classList.contains('hidden');
  empty.textContent='ยังไม่เลือกข้อมูลก่อนหน้า · สามารถเปลี่ยนหน้าได้ และกลับมากรอกภายหลัง';
 }
}
function paint(index){
 current=Math.max(0,Math.min(3,index));
 editor.dataset.phmsWizardStep=String(current+1);
 buttons.forEach((button,i)=>{
  const active=i===current;button.classList.toggle('is-current',active);
  if(active)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');
 });
 prev.disabled=current===0;
 if(current===3){
  populateReview();
  // Entering page four runs the original local validation and presents its
  // authorized final-save control without a second review button.
  const nativeReview=document.getElementById(medication?'reviewBtn':'review');
  if(nativeReview&&!nativeReview.disabled)nativeReview.click();
  const savedReview=document.getElementById(medication?'reviewPanel':'confirmation');
  // Native review removes the .hidden class after successful validation.
  // The wizard previously left the HTML hidden property set from another page.
  // Synchronize it only when that native validation has actually succeeded.
  if(savedReview&&!savedReview.classList.contains('hidden'))savedReview.hidden=false;
  const reviewed=!!(savedReview&&!savedReview.hidden&&!savedReview.classList.contains('hidden'));
  editor.dataset.phmsNativeReview=reviewed?'true':'false';
  // Fourth screen is the actual review and final-save screen; no second
  // "ตรวจทานข้อมูล" press is required. Native submit validation is authoritative.
  next.textContent=medication?'บันทึกยาเข้าระบบ':'บันทึกนัดหมาย';
  const saveButton=document.getElementById(medication?'confirm':'save');
  next.disabled=!reviewed||!saveButton||saveButton.disabled;
  syncFinalSaveButton();
 }else{
  editor.dataset.phmsNativeReview='false';
  next.textContent='ถัดไป ›';next.disabled=false;
  // Remove any older review panel when returning to edit a prior screen.
  const previous=document.getElementById(medication?'reviewPanel':'confirmation');
  if(previous){previous.hidden=true;previous.classList.add('hidden');}
 }
 updateEmpty();
}
function navigate(index){
 paint(index);
 const y=window.scrollY+editor.getBoundingClientRect().top-10;
 window.scrollTo({top:Math.max(0,y),behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
buttons.forEach((button,index)=>button.addEventListener('click',()=>navigate(index)));
prev.addEventListener('click',()=>navigate(current-1));
next.addEventListener('click',()=>{
 if(current!==3){navigate(current+1);return;}
 const native=document.getElementById(medication?'confirm':'save');
 const panel=document.getElementById(medication?'reviewPanel':'confirmation');
 if(!native||native.disabled||!panel||panel.hidden||panel.classList.contains('hidden'))return;
 // The only final action delegates to the existing server-authorized submit handler.
 // Block repeated clicks synchronously, including rapid double taps on phones.
 next.disabled=true;
 next.setAttribute('aria-disabled','true');
 native.click();
 // Native submit changes disabled state while the request is in progress.
 // Restore only after its handler has completed or reported an error.
 queueMicrotask(syncFinalSaveButton);
});
if(medication){
 const fields=document.getElementById('fields');
 if(fields){
  new MutationObserver(()=>{classifyMedication();updateEmpty();if(current===3)populateReview();})
   .observe(fields,{childList:true});
 }
 classifyMedication();
}
editor.addEventListener('input',()=>{if(current===3)populateReview();},{capture:true});
editor.addEventListener('change',()=>{if(current===3)populateReview();updateEmpty();},{capture:true});
// Moving between pages never checks required fields. Real save continues to use
// the existing clinical validation/authorization logic, and drafts use the existing draft flow.
paint(0);
})();