import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';
import {validateAppointmentDraft} from './scenario-validator.mjs';

const page=readFileSync(new URL('../prototype/index.html',import.meta.url),'utf8');
const script=page.split('<script type="module">')[1]?.split('</script>')[0]||'';
function assertSequence(parts){
 let cursor=-1;
 for(const part of parts){
  const next=script.indexOf(part,cursor+1);
  assert.ok(next>cursor,'Expected JS layout order: '+part);
  cursor=next;
 }
}
test('all original HTML id attributes remain unique',()=>{
 const ids=[...page.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(ids.length,new Set(ids).size,'Duplicate DOM id prevents accessible field selection');
});
test('elder-first flow has one set of source fields and the correct order',()=>{
 assertSequence([
  "const scenarioSection=makeFlowSection('scenarioFlow'",
  "const mainSection=makeFlowSection('mainFlow'",
  "moveLabelAndInput('purpose',mainSection)",
  "moveLabelAndInput('hospitalSearch',mainSection",
  "const timeSection=makeFlowSection('timeFlow'",
  "moveLabelAndInput('date',timeSection",
  "timeSection.append($('timebox'),conflictNotice,$('appointmentPhotosSection'))",
  "const extrasSection=makeFlowSection('extrasFlow'"
 ]);
 for(const id of ['purpose','hospitalSearch','date','time','known','documents','personSelect'])assert.match(page,new RegExp('id="'+id+'"'));
});
test('detail mode shares existing controls and keeps data on display changes',()=>{
 assert.match(script,/const modeButtons=Array\.from\(modeChoices\.querySelectorAll/);
 assert.match(script,/editor\.classList\.toggle\('simple-ui',simple\)/);
 assert.ok(script.includes('unitFieldLabel.before(providerExtras)'),'Optional provider block must be inserted once before the moved fields');
 assert.match(script,/moveRangeTo\(unitFieldLabel,\$\('doctorHint'\),providerExtras\)/);
 assert.ok(script.includes("linkedDisclosure.hidden=true")&&script.includes("linkedDisclosure.classList.add('hidden')"));
 assert.match(script,/updateFilledIndicators\(\)/);
 assert.ok(script.includes("$('scenario').addEventListener('change',()=>{syncKnownTimeFromClock();refresh();});"),'Scenario changes keep the hidden time-known flag synchronized with the optional clock field');
 assert.ok(script.includes("updateAppointmentPhotoVisibility();"),'Scenario refresh must preserve the existing appointment photo guard');
});
test('scenario-specific date, time and photo guards survive layout',()=>{
 assert.match(script,/function checkDateRule\(\)/);
 assert.match(script,/\$\('date'\)\.min=/);
 assert.match(script,/\$\('date'\)\.max=/);
 assert.match(script,/function updateAppointmentPhotoVisibility\(\)/);
 assert.match(script,/\$\('scenario'\)\.value==='historical'/);
 assert.match(script,/function syncKnownTimeFromClock\(\)/);
 assert.match(script,/const timeBox=\$\('timebox'\);timeBox\.hidden=false/);
});
test('pilot remains fail-closed for persistence and retains canonical handoffs',()=>{
 assert.match(page,/id="save" disabled/);
 assert.match(page,/id="openCanonicalFinance"/);
 assert.match(page,/id="openCanonicalMedication"/);
 assert.match(script,/canHandoffSavedVisit/);
 assert.match(script,/existingPHMSLineCommand/);
});

test('LINE-selected authorized person is shown in the header without a second person step',()=>{
 assert.ok(script.includes('function resolveAppointmentMemberDeepLink()'));
 assert.ok(script.includes('people.people.some(x=>x.id===memberId)'));
 assert.ok(script.includes('if(memberId)select.value=memberId;'));
 assert.ok(script.includes('personSection.hidden=locked'));
 assert.ok(script.includes("personSection.classList.toggle('hidden',locked)"));
 assert.ok(script.includes("👤 เพิ่มนัดให้: '+person"));
 assert.ok(page.includes('#personPicker[hidden]'));
 const modules=page.split('<script type="module">');
 assert.equal(modules.length,4,'Main module, auxiliary module and independent safety-net must remain');
 assert.ok(modules[3].includes('authorizedLineSelection'));
 assert.ok(modules[3].includes('picker.hidden=true'));
 assert.ok(modules[3].includes("select.addEventListener('change',sync)"));
});

test('all three appointment browser modules parse as JavaScript',()=>{
 const scripts=page.split('<script type="module">').slice(1).map(fragment=>fragment.split('</script>')[0]);
 assert.equal(scripts.length,3);
 for(const [index,source] of scripts.entries()){
  const result=spawnSync(process.execPath,['--check','--input-type=module'],{input:source,encoding:'utf8'});
  assert.equal(result.status,0,'Invalid script module '+(index+1)+': '+result.stderr);
 }
});

test('LINE login or active context never preselects a patient without an explicit authorized member',()=>{
 assert.ok(script.includes("authorizedPersonFromLine=!!memberId&&memberId===requestedMember"));
 assert.ok(!script.includes("memberId=people.activePersonId;"));
 assert.ok(script.includes("if(memberId&&!people.people.some(x=>x.id===memberId)){memberId=''"));
 assert.ok(script.includes("authorizedPersonFromLine=false;select.dataset.phmsLinePerson='0'"));
 assert.ok(script.includes("!!requested&&selected===requested&&authorizedPersonFromLine&&selected===memberId"));
 assert.ok(page.includes('../shared/person-picker.mjs?v=10'));
 assert.ok(page.includes('id="save" disabled'));
});
test('real person-header fallback execution hides repeated selection only when LINE person is already chosen',()=>{
 const inline=page.split('<script type="module">')[3]?.split('</script>')[0];
 assert.ok(inline?.includes('authorizedLineSelection'),'UI fallback missing');
 const uuid='11111111-1111-4111-8111-111111111111';
 const render=({person='',fromLine=false,member='',active=false}={})=>{
  const callbacks={};
  const picker={hidden:false,classList:{add(){},remove(){}}};
  const header={textContent:'กรุณาเลือกบุคคล',hidden:false};
  const select={
   value:person,options:[{value:'',textContent:'เลือกบุคคล'},{value:uuid,textContent:'ยายปุ'}],
   dataset:{phmsLinePerson:active?'1':'0'},addEventListener(name,callback){callbacks[name]=callback}
  };
  const fake={
   document:{getElementById(id){return {personSelect:select,personPicker:picker,appointmentHeaderPerson:header}[id]}},
   window:{liff:{isInClient(){return fromLine}},addEventListener(){}},
   location:{search:member?'?member='+member:''},
   URLSearchParams,
   MutationObserver:class{observe(){}}
  };
  vm.runInNewContext(inline,fake);
  return {header,picker,select,callbacks};
 };
 const chosenLine=render({person:uuid,fromLine:true});
 assert.equal(chosenLine.header.textContent,'👤 เพิ่มนัดให้: ยายปุ');
 assert.equal(chosenLine.picker.hidden,false,'LINE client alone must not lock selection');
 const selectedByAuthorizedContext=render({person:uuid,fromLine:false,active:true});
 assert.equal(selectedByAuthorizedContext.picker.hidden,false,'Context flag without explicit member cannot lock');
 const chosenDeepLink=render({person:uuid,member:uuid,active:true});
 assert.equal(chosenDeepLink.picker.hidden,true);
 const direct=render({person:uuid});
 assert.equal(direct.picker.hidden,false,'Direct link must retain a person-change control');
 const unselected=render({fromLine:true});
 assert.equal(unselected.picker.hidden,false,'Do not hide picker without verified selection');
 assert.equal(unselected.header.textContent,'กรุณาเลือกบุคคล');
 assert.ok(!page.includes('<h2>1. เลือกบุคคลที่จะเพิ่มนัด</h2>'));
});

test('two editable preparation defaults seed once per new appointment draft',()=>{
 assert.ok(script.includes("'🪪 บัตรประชาชน'"));
 assert.ok(script.includes("'📅 ใบนัด (ตรวจสอบวันเวลาอีกครั้ง)'"));
 assert.ok(script.includes('function resetChecklistToDefaults()'));
 assert.ok(script.includes("checklistItems=DEFAULT_APPOINTMENT_CHECKLIST.map(title=>({title,status:'pending'}))"));
 assert.equal(script.split('resetChecklistToDefaults();').length-1,2,'Only initial draft and explicit full reset/person-change may re-seed defaults');
 assert.ok(script.includes("makePhmsDeleteButton('ลบ '+item.title,()=>removeChecklistItem(item))"),'Checklist uses shared immediate-delete control');
 assert.ok(script.includes("checklistItems.splice(index,1);\n requestAnimationFrame(()=>{\n  renderChecklist();"),'Delete removes only the selected item and refreshes the list after blur completes');
 assert.ok(!script.includes('checklistUndo')&&!script.includes('เลิกทำ')&&!script.includes('askChecklistDelete'),'Checklist has no undo button or confirmation dialog');
 assert.ok(script.includes("item.title=v;requestAnimationFrame(()=>renderChecklist());"),'User edit stays available without replacing a focused textarea during blur');
 assert.ok(script.includes("checklistItems.push({title:v,status:'pending'})"),'User can add new items');
 assert.ok(!script.includes("checklistItems=[];renderChecklist();"),'Full reset must initialize a fresh draft with defaults');
 assert.ok(script.includes("preparation_items:isPastAppointment()?[]:checklistItems.map(x=>({...x}))"),'Review continues to use only the items retained by the user');
});

test('shared PHMS delete action is consistent across every local-draft removal',()=>{
 assert.ok(page.includes('PHMS DELETE ACTION v1'),'Shared visual tokens must be present');
 assert.ok(page.includes('button.phms-delete-button .phms-delete-face'),'The accessible delete pill must have one shared style');
 assert.ok(page.includes('width:66px!important;height:32px!important'),'Visible delete pill must stay compact');
 assert.ok(page.includes('height:44px!important;min-height:44px!important'),'Delete target must remain easy to tap');
 assert.ok(script.includes('function makePhmsDeleteButton(label,handler)'),'Do not create a second competing delete style');
 assert.equal((script.match(/const remove=makePhmsDeleteButton\(/g)||[]).length,5,'Current checklist, phone, photo, procedure and journey controls use the shared delete button');
 assert.ok(script.includes("makePhmsDeleteButton('ลบรูปใบนัด '+(index+1)"),'Photo removal uses shared delete action');
 assert.ok(script.includes("view.className='secondary phms-photo-view phms-photo-action'"),'Photo preview stays visually distinct from delete');
 assert.ok(!script.includes("remove.textContent='🗑️'"),'Emoji-only deletion is not acceptable');
 assert.ok(!script.includes("remove.className='photo-remove'"),'Old large picture delete button must not reappear');
 assert.ok(!script.includes('checklistUndo')&&!script.includes('askChecklistDelete'),'Local draft deletion stays immediate and without undo');
});

test('journey guide image controls are detailed-mode only and fail closed on private persistence',()=>{
 assert.ok(page.includes('id="primaryJourneyPhotos"'),'Location photographs belong to the existing detailed section');
 assert.ok(page.includes('id="primaryJourneyFileInput"'),'Main location has its own file picker');
 assert.ok(page.includes('id="visitStepsDetails"'),'Journey steps reuse the existing advanced section');
 assert.ok(script.includes('const JOURNEY_PHOTO_MAX=5'),'Each location has a strict five-photo cap');
 assert.ok(script.includes('function prepareJourneyImage(file)'),'Images are processed on-device');
 assert.ok(script.includes("canvas.toBlob(done,'image/jpeg',quality)"),'EXIF stripped by adaptive JPEG recompression');
 assert.ok(script.includes('makeStopGallery(stop'),'Each stop has its own photo gallery');
 assert.ok(script.includes('stop.instructions.push('),'Instruction substeps are editable');
 assert.ok(script.includes('clearJourneyDraft()'),'Draft reset must release private photos');
 assert.ok(!script.includes("supabase.storage.from('public'"),'Do not upload photos to public storage');
});


test('fixed arrival lead uses eight accessible choices and preserves the safe 30-minute default',()=>{
 const match=page.match(/<select id="arrival_lead_minutes">([\s\S]*?)<\/select>/);
 assert.ok(match,'Arrival must remain a select-backed field in the form');
 const entries=[...match[1].matchAll(/<option value="(\d+)"/g)].map(x=>Number(x[1]));
 assert.deepEqual(entries,[15,30,45,60,90,120,150,180]);
 assert.ok(match[1].includes('<option value="30" selected>30 นาที</option>'));
 assert.ok(!page.includes('<input id="arrival_lead_minutes" type="number"'));
 assert.match(page,/id="arrivalLeadChoices"/);
 assert.match(page,/id="arrivalLeadPreview"/);
 assert.match(script,/button\.setAttribute\('aria-pressed'/);
 assert.match(script,/setArrivalLeadMinutes\(30\)/);
 assert.match(script,/sourceFilled\.set\('arrival_lead_minutes'/);
});

test('arrival lead calculations handle every option, unknown time and crossing midnight',()=>{
 const from=script.indexOf('function normalizeArrivalLeadMinutes');
 const to=script.indexOf('function updateArrivalLeadUI',from);
 assert.ok(from>0&&to>from,'The pure arrival math must be present');
 const state={scenario:{value:'booked'},known:{value:'yes'},time:{value:'09:00'},arrival_lead_minutes:{value:'30'}};
 const options=[[15,'15 นาที'],[30,'30 นาที'],[45,'45 นาที'],[60,'1 ชั่วโมง'],[90,'1 ชั่วโมงครึ่ง'],[120,'2 ชั่วโมง'],[150,'2 ชั่วโมงครึ่ง'],[180,'3 ชั่วโมง']];
 const ctx={state,options};
 const calculate=vm.runInNewContext(
   'const ARRIVAL_LEAD_OPTIONS=options;const $=id=>state[id];const arrivalLeadSelect=state.arrival_lead_minutes;'+script.slice(from,to)+';({normalize:normalizeArrivalLeadMinutes,clock:arrivalTimeForAppointment})',
   ctx);
 for(const [offset,expected] of [[15,'08:45 น.'],[30,'08:30 น.'],[45,'08:15 น.'],[60,'08:00 น.'],[90,'07:30 น.'],[120,'07:00 น.'],[150,'06:30 น.'],[180,'06:00 น.']]){
  state.arrival_lead_minutes.value=String(offset);
  assert.equal(calculate.clock(),expected);
 }
 for(const invalid of ['','0','14','29','31','720']){
  assert.equal(calculate.normalize(invalid),30);
 }
 state.arrival_lead_minutes.value='180';state.time.value='00:20';
 assert.equal(calculate.clock(),'21:20 น. (วันก่อนนัด)');
 state.known.value='no';state.time.value='';
 assert.equal(calculate.clock(),'');
 state.known.value='yes';state.scenario.value='historical';
 assert.equal(calculate.clock(),'');
});


test('reschedule contact opens on disclosure with one editor and verified-source guard',()=>{
 assert.equal((page.match(/id="contact_phone"/g)||[]).length,1,'No duplicate hospital telephone editors');
 assert.equal((page.match(/id="rescheduleContactEditor"/g)||[]).length,1);
 assert.ok(!page.includes('id="contactLoad"'),'Do not demand a second fetch button');
 for(const id of ['rescheduleDays','rescheduleDayCards','rescheduleWeekdaysBox','rescheduleWeekdays','rescheduleHoursSection','rescheduleHours','rescheduleHourCards','rescheduleStart','rescheduleEnd','contact_phone','rescheduleNotice','rescheduleNoticeCards','rescheduleNoticeUnit','rescheduleNoticeUnitCards','rescheduleInstructions']){
  assert.ok(page.includes('id="'+id+'"'),id+' missing from one editable contact panel');
 }
 assert.match(script,/contactRescheduleBox'\)\.addEventListener\('toggle'/);
 assert.match(script,/loadRescheduleContacts\(\)/);
 assert.match(script,/if\(!c\.verified\)/);
 assert.match(script,/if\(generation!==contactLoadGeneration/,'Late results must not refill a different hospital/person');
 assert.match(script,/function resetContactDraft\(\)/);
 assert.match(script,/selectedContactDays\(\)/);
 assert.match(script,/selectedContactHours\(\)/);
 assert.match(script,/selectedContactNotice\(\)/);
 assert.ok(page.includes('ยังไม่บันทึกการแก้ไขกลับทะเบียนกลาง'),'Never claim per-appointment edits update the master');
});

test('procedure cards allow 7 bilingual options and manual additions without preselecting',()=>{
 const names=['🩸 เจาะเลือด','🧪 เก็บปัสสาวะ','🧫 เก็บอุจจาระ','🫁 เก็บเสมหะ','🩻 เอกซเรย์','💓 ตรวจคลื่นไฟฟ้าหัวใจ','💻 พบแพทย์ออนไลน์'];
 for(const name of names)assert.ok(script.includes(name),'Missing procedure option: '+name);
 for(const term of ['Blood test','Urine sample','Stool sample','Sputum sample','X-ray','ECG / EKG','Telemedicine'])assert.ok(script.includes(term));
 assert.ok(page.includes('id="procedureCommonCards"'));
 assert.ok(page.includes('id="procedureOtherCards"'));
 assert.match(script,/procedurePreviewItems\.findIndex\(item=>procedureKey\(item\)===row\.key\)/);
 assert.match(script,/function syncProcedureChoices\(\)/);
 assert.match(script,/function addProcedurePreview\(\)/);
 assert.ok(page.includes('id="procedureEntry"'),'Other procedure manual entry remains possible');
});

test('hospital preparation cards explicitly distinguish fasting, water, medications, and source time',()=>{
 assert.match(script,/const prepOrderPresets=/);
 for(const key of ["none","stop-food-water","water-ok","no-fast"]){
  assert.ok(script.includes("'"+key+"'"));
 }
 for(const time of ["20:00","22:00","00:00","02:00"])assert.ok(script.includes("'"+time+"'"));
 assert.ok(script.includes("prepMedicineText.placeholder='ระบุชื่อยาและคำสั่งจริง"));
 assert.ok(script.includes("'bring-water'"));
 assert.ok(script.includes("'hold-urine'"));
 assert.ok(script.includes("'medicine'"));
 assert.match(script,/function resetPrepOrderCards\(\)/);
 assert.match(script,/selectedPrepOrder='none'/,'No unverified hospital instruction is auto-selected');
 assert.match(script,/examPrepChoice\.value=fasting/,'Existing review flow receives selected structured category');
 assert.match(script,/examPrepDetails\.value=texts\.join/,'Review retains full explicit instructions');
 assert.ok(script.includes("รุ่นทดลองยังไม่บันทึกการแก้ไขกลับทะเบียนกลาง"));
});

test('draft packager allows 15 minutes without changing 30-minute default',async()=>{
 const {prepareDraftForReview}=await import('./draft-packager.mjs');
 const fifteen=prepareDraftForReview({arrival_lead_minutes:15});
 assert.equal(fifteen.ok,true);
 assert.equal(fifteen.draft.arrival_lead_minutes,15);
 const fallback=prepareDraftForReview({});
 assert.equal(fallback.draft.arrival_lead_minutes,30);
 for(const minutes of [0,14,16,29,181,720])assert.deepEqual(prepareDraftForReview({arrival_lead_minutes:minutes}).errors,['invalid_arrival_lead_minutes']);
});


test('required label is explicitly readable red without changing field validation',()=>{
 const requiredCss=readFileSync(new URL('../shared/form-required-legend.css',import.meta.url),'utf8');
 const medication=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 for(const form of [page,medication]){
  assert.ok(form.includes('<p id="requiredLegend" class="phms-required-legend"><span class="phms-required-mark" aria-hidden="true">*</span> <span>จำเป็นต้องกรอก</span></p>'));
  assert.ok(form.includes('<link rel="stylesheet" href="../shared/form-required-legend.css?v=1">'));
 }
 assert.ok(requiredCss.includes('--phms-type-required-legend:18px'));
 assert.ok(requiredCss.includes('--phms-type-required-legend:16px'));
 assert.ok(requiredCss.includes('--phms-required-legend-color:#b42318'));
 assert.ok(!script.includes("requiredLegend').innerHTML="));
 assert.match(page, /<p class="notice phms-connection-status" id="connectionStatus" role="status" aria-live="polite" data-state="loading" data-theme="appointment">/);
});
test('LINE boot uses shared phase controller and bounded authorized member read',()=>{
 const shared=readFileSync(new URL('../shared/connection-status.mjs',import.meta.url),'utf8');
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 for(const form of [page,med]){
  assert.ok(form.includes('../shared/connection-status.mjs?v=2'));
  assert.ok(form.includes('../shared/connection-status.css?v=6'));
  assert.ok(form.includes('../shared/form-layout.css?v=14'));
  if(form===page)assert.ok(form.includes('window.phmsConnection.openLine'));
  assert.ok(form.includes('window.phmsConnection.readPeople'));
  assert.ok(form.includes('data-phms-access="pending"'));
  assert.ok(form.includes("window.phmsConnection.gate('ready')"));
 }
 assert.ok(med.includes('reconnectMedicationLine();return;'),'Medication must return to the canonical LIFF endpoint when its short-lived bridge is missing or expired');
 for(const phrase of ['กำลังเปิด LINE','กำลังยืนยันตัวตน','กำลังตรวจสิทธิ์และรายชื่อบุคคล'])assert.ok(shared.includes(phrase));
 assert.ok(shared.includes('controller.abort(),12000'));
 assert.ok(shared.includes('3500'));assert.ok(shared.includes('9000'));
 const palette=readFileSync(new URL('../shared/connection-status.css',import.meta.url),'utf8');
 for(const form of ['medication','appointment'])assert.ok(palette.includes('[data-theme="'+form+'"]'));
 assert.ok(palette.includes('var(--phms-connection-ink'));
 assert.ok(palette.includes('[data-state="error"]'));
 assert.ok(shared.includes("state==='ready'"));
 assert.ok(script.includes("people.error==='members_timeout'"));
 assert.ok(script.includes("appointmentConnection.observeLegacy()"));
});


test('reschedule exposes seven fully spelled Thai weekday emoji cards only in custom-day mode',()=>{
 for(const day of ['💛 วันจันทร์','🩷 วันอังคาร','💚 วันพุธ','🧡 วันพฤหัสบดี','💙 วันศุกร์','💜 วันเสาร์','❤️ วันอาทิตย์']){
  assert.ok(script.includes(day),'A weekday full label is missing '+day);
 }
 assert.match(page,/#rescheduleContactEditor \.phms-choice-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(script,/rescheduleWeekdaysBox'\)\.classList\.toggle\('hidden',!specific\)/);
 assert.match(script,/rescheduleHoursSection'\)\.classList\.toggle\('hidden',!hasDay\)/);
 assert.match(script,/mode==='government'/);
 assert.match(script,/rescheduleHours'\)\.value='office'/);
 assert.ok(script.includes('ยังไม่มีการตรวจวันหยุดพิเศษอัตโนมัติ'));
});
test('custom contact time uses only selectable half-hour slots and 1 3 5 7 day cards',()=>{
 assert.ok(!page.includes('id="rescheduleNoticeNumber"'),'No free-form day count');
 assert.ok(!page.includes('<input id="rescheduleStart" type="time"')&&!page.includes('<input id="rescheduleEnd" type="time"'),'Unrestricted minute pickers removed from contact panel');
 assert.match(script,/for\(let minute=0;minute<24\*60;minute\+=30\)/);
 assert.match(script,/minute%60/);
 assert.match(script,/for\(const value of \['1','3','5','7'\]\)/);
 assert.match(script,/function selectedContactNotice\(\)/);
 assert.ok(script.includes("['calendar','📅 วันปฏิทิน'"));
 assert.ok(script.includes("['working','🏛️ วันทำการ'"));
 assert.ok(script.includes("'rescheduleNoticeUnit').value='working'"));
 assert.match(script,/function selectedContactHours\(\)/);
 assert.match(script,/08:30–16:30 น./);
});

test('booked appointment shows one understandable reschedule-history question and count',()=>{
 for(const value of [
  'appointmentOrigin','appointmentRescheduleCount','appointmentReschedulePlus',
  'appointmentRescheduleMinus','updateAppointmentStateUI'
 ])assert.ok(script.includes(value),value+' not found');
 for(const caption of ['🔄 ประวัติการเลื่อนนัดนี้','📅 ยังไม่เคยเลื่อนนัดนี้','🔄 เคยเลื่อนนัดนี้','นัดนี้เลื่อนมาแล้วกี่ครั้ง?'])
  assert.ok(script.includes(caption),'Missing elder wording: '+caption);
 assert.ok(script.includes('appointmentHistoryDisclosure.append(appointmentHistorySummary,appointmentStateBox)'));
 assert.ok(script.includes("appointmentHistoryDisclosure.classList.toggle('hidden',!eligible)"));
 assert.ok(script.includes('appointmentRescheduleCountArea.hidden=!rescheduled'));
 assert.ok(script.includes('Math.max(1,Math.min(99'));
 assert.ok(script.includes("previewField('ประวัติการเลื่อนนัด'"));
 assert.ok(!script.includes('appointmentLifecycle'),'Creation UI must not contain unrelated cancellation/completion states');
 assert.ok(!script.includes('reschedulePhase'),'Remove duplicate contact progress status');
 assert.ok(!page.includes('ความคืบหน้าการติดต่อเพื่อเลื่อนนัด'));
 assert.ok(script.includes('ยังไม่ได้เปลี่ยนวันนัดเดิม'),'Do not imply that booking was changed');
});

test('family save explains access in Thai, without leaking role codes into elder UI',()=>{
 assert.ok(page.includes('💾 เก็บข้อมูลติดต่อไว้ใช้ครั้งหน้า'));
 assert.ok(page.includes('เลือกคนและโรงพยาบาลก่อน จึงจะบันทึกให้ครอบครัวใช้ซ้ำได้'));
 assert.ok(!page.includes('Owner/Admin'),'Visible instructions should use plain Thai');
 assert.ok(script.includes('บัญชีนี้ยังไม่มีสิทธิ์บันทึก กรุณาให้ผู้ดูแลหลักของครอบครัวบันทึก'));
 assert.ok(script.includes('button.disabled=familyContactSaving||!ready||!familyContactCanWrite'));
 assert.ok(script.includes("familyContactApi('put'"),'Authorized family save remains functional');
});
test('reschedule has two day options, bilingual weekday cards and safe time order',()=>{
 const days=page.match(/<select id="rescheduleDays"[^>]*>([\s\S]*?)<\/select>/)?.[1]||'';
 assert.ok(days.includes('value="government"')&&days.includes('value="specific"'));
 for(const old of ['mon-fri','mon-sat','everyday'])assert.ok(!days.includes('value="'+old+'"'));
 for(const day of ['MON','TUE','WED','THU','FRI','SAT','SUN'])assert.ok(script.includes("'"+day+"'"));
 assert.ok(script.includes("en.lang='en'"));
 assert.ok(script.includes('function syncRescheduleTimeLimits()'));
 assert.ok(script.includes('option.disabled=!!start&&option.value<=start'));
});

test('family phone entries and contact-hour cards expose elder-friendly editing',()=>{
 assert.ok(page.includes('id="contactPhoneEntry"'));
 assert.ok(page.includes('id="contactPhoneList"'));
 assert.ok(page.includes('id="contactPhoneAdd"'));
 assert.ok(page.includes('id="familyContactSave"'));
 assert.ok(page.includes('phms-v24-family-reschedule-contact'));
 for(const id of ['rescheduleHours','rescheduleHourCards','rescheduleCustomHours','rescheduleStart','rescheduleEnd'])assert.ok(page.includes('id="'+id+'"'));
 for(const label of ['1 วันก่อนนัด','3 วันก่อนนัด','5 วันก่อนนัด','7 วันก่อนนัด'])assert.ok(page.includes(label));
 assert.ok(script.includes('function toggleContactHours(value)'));
 assert.ok(script.includes("'morning-afternoon'"));
 assert.ok(script.includes('contactPhoneItems.join'));
 assert.ok(script.includes('function appendContactPhone(text)'));
 assert.ok(script.includes("e.key==='Enter'"));
 assert.ok(script.includes('function setContactPhoneItems(text'));
 assert.ok(script.includes('applyLoadedFamilyContact('));
 assert.ok(script.includes("familyContactApi('put'"));
});
test('family contact server validation checks extensions, 30-minute time order and notice units',async()=>{
 const {validateFamilyRescheduleContact:validate}=await import('./family-reschedule-contact-schema.mjs');
 const base={daysMode:'specific',weekdays:['mon','tue'],hoursMode:'morning-afternoon',phones:['02-123-4567 ต่อ 1234','089-123-4567'],noticeDays:3,noticeUnit:'working',instructions:'แจ้ง HN'};
 assert.equal(validate(base).ok,true);
 assert.equal(validate({...base,hoursMode:'custom',startTime:'08:30',endTime:'09:00'}).ok,true);
 assert.equal(validate({...base,hoursMode:'custom',startTime:'08:30',endTime:'08:30'}).error,'invalid_time_range');
 assert.equal(validate({...base,hoursMode:'custom',startTime:'08:45',endTime:'09:15'}).error,'invalid_time_range');
 assert.equal(validate({...base,phones:[base.phones[0],base.phones[0]]}).error,'invalid_phones');
 assert.equal(validate({...base,noticeDays:4}).error,'invalid_notice');
 assert.equal(validate({...base,weekdays:['mon','mon']}).error,'invalid_weekdays');
 assert.equal(validate({...base,daysMode:'government',weekdays:['mon','tue']}).ok,true);
});

test('optional section headings stay concise, and government card shows weekdays only',()=>{
 for(const heading of [
  '🩺 เรื่องที่รักษา','🏥 ข้อมูล รพ.','📍 จุดติดต่อ','🧭 ขั้นตอนวันนัด',
  '🪪 สิทธิและเดินทาง','🔬 รายการตรวจ','📞 ติดต่อเลื่อนนัด'
 ])assert.ok(page.includes('<summary>'+heading+'</summary>'),heading+' missing');
 assert.ok(script.includes("['government','🏛️ วันราชการ','จันทร์–ศุกร์']"));
 assert.ok(!script.includes("['government','🏛️ วันราชการ','จันทร์–ศุกร์ 08:30"));
 assert.ok(script.includes("if($('rescheduleDays').value==='government')"),'Selecting government days still preselects office hours');
 assert.ok(page.includes('white-space:normal!important;overflow:visible!important;text-overflow:clip!important'),'Labels must wrap, not ellipsize');
});

test('reschedule cards use ergonomic 2-column order and no weekday brackets',()=>{
 const expected=["['office','🏛️ เวลาราชการ'","['morning','🌤️ ช่วงเช้า'","['custom','🕘 เลือกเวลาเอง'","['afternoon','🌇 ช่วงบ่าย'"];
 let last=-1;
 for(const e of expected){const next=script.indexOf(e,last+1);assert.ok(next>last,'Out-of-order contact hour card: '+e);last=next;}
 assert.ok(script.includes("en.textContent=short;en.lang='en'"),'English weekday abbreviations must be unparenthesized');
 assert.ok(page.includes('class="phms-contact-days-title"'),'Custom day choices must have their own heading');
 assert.ok(page.includes('#editor #rescheduleWeekdaysBox:not(.hidden)'),'Weekday selector must have a visual separator');
 assert.ok(!page.includes('7 วันก่อนนัด (1 สัปดาห์)'),'7-day notice should not duplicate one-week wording');
});
test('phone delete and family save fit mobile and never hide the permission-gated button',()=>{
 assert.ok(page.includes('grid-template-columns:minmax(0,1fr) 68px!important'),'Phone row must reserve room for the shared delete control');
 assert.ok(page.includes('grid-template-columns:minmax(0,1fr) 62px!important'),'Phone row remains fitted on narrow screens');
 assert.ok(page.includes('id="familyContactSaveBox">'),'Save container must not have hidden class');
 assert.ok(page.includes('id="familyContactSave" class="secondary" disabled'),'Save action starts disabled before rights check');
 assert.ok(page.includes('id="familyContactSaveHint"'),'The disabled reason must be visible');
 assert.ok(script.includes('function syncFamilyContactSaveUI('));
 assert.ok(script.includes("syncFamilyContactSaveUI(saved.ok?'':'unavailable')"));
 assert.ok(!script.includes("$('familyContactSaveBox').classList.toggle('hidden'"),'Do not hide action from non-owners');
 assert.ok(!script.includes("$('familyContactSaveBox').classList.add('hidden')"),'Reset cannot make the save action disappear');
 assert.ok(script.includes("button.disabled=familyContactSaving||!ready||!familyContactCanWrite"),'Client gate must stay denied by default');
});


test('person picker visual identity uses the central persons:view permission without widening person writes',()=>{
 const medAuthority=readFileSync(new URL('../medication/production-read/contracts/phms-private-authority.mjs',import.meta.url),'utf8');
 const appointmentAuthority=readFileSync(new URL('../appointment/production-read/contracts/phms-private-authority.mjs',import.meta.url),'utf8');
 const medPicker=readFileSync(new URL('../medication/production-read/contracts/authorized-person-picker.mjs',import.meta.url),'utf8');
 const appointmentPicker=readFileSync(new URL('../appointment/production-read/contracts/authorized-person-picker.mjs',import.meta.url),'utf8');
 for(const authority of [medAuthority,appointmentAuthority]){
  assert.ok(authority.includes("resource==='persons'&&action==='view'"),'visual identity must be authorized through persons:view');
  assert.ok(!authority.includes("resource==='persons'&&['view','create','update','delete']"),'do not widen person write permissions');
 }
 for(const picker of [medPicker,appointmentPicker]){
  assert.ok(picker.includes("centralCanAccess(actor.userId,row.id,'persons','view')"));
  assert.ok(picker.includes("supabase.from('person_ui_preferences').select('card_color')"));
 }
});


test('shared person picker paints each family member outline from the saved person color',()=>{
 const sharedJs=readFileSync(new URL('../shared/person-picker.mjs',import.meta.url),'utf8');
 const sharedCss=readFileSync(new URL('../shared/person-picker.css',import.meta.url),'utf8');
 assert.ok(sharedJs.includes("--phms-person-card-color"));
 assert.ok(sharedCss.includes("border-color:var(--phms-person-card-color,var(--phms-person-accent))!important"));
 assert.ok(page.includes('../shared/person-picker.css?v=8'));
 assert.ok(page.includes('../shared/person-picker.mjs?v=10'));
});


test('empty appointment person status cannot add legacy paragraph spacing',()=>{
 const sharedCss=readFileSync(new URL('../shared/person-picker.css',import.meta.url),'utf8');
 assert.ok(sharedCss.includes('#personStatus:empty{display:none!important'));
 assert.ok(page.includes('../shared/person-picker.css?v=8'));
});


test('profile photo transport is bounded and authorized',()=>{
 const shared=readFileSync(new URL('../shared/person-picker.mjs',import.meta.url),'utf8');
 assert.ok(shared.includes('src.length<=700000'));
 for(const category of ['medication','appointment']){
  const contract=readFileSync(new URL('../'+category+'/production-read/contracts/authorized-person-picker.mjs',import.meta.url),'utf8');
  assert.ok(contract.includes("centralCanAccess(actor.userId,row.id,'persons','view')"));
  assert.ok(contract.includes('inlineBudget=3*1024*1024'));
  assert.ok(contract.includes('photo.mime_type,inlineLimit'));
 }
});


test('private person photo metadata bypasses no permissions and uses only the authorized SQL adapter',()=>{
 for(const [category,entry] of [['medication','medication-person-options-index.ts'],['appointment','read-only-index.ts']]){
  const contract=readFileSync(new URL('../'+category+'/production-read/contracts/authorized-person-picker.mjs',import.meta.url),'utf8');
  const server=readFileSync(new URL('../'+category+'/production-read/edge-candidate/'+entry,import.meta.url),'utf8');
  assert.ok(contract.includes('getPersonPhoto(actor.userId,row.id)'));
  assert.ok(!contract.includes("supabase.from('person_photos')"));
  assert.ok(!contract.includes("supabase.from('person_photo_preferences')"));
  assert.ok(server.includes("private.user_can_access_family_person($1::uuid,fp.id,'persons','view')"));
  assert.ok(server.includes('pref.viewer_user_id=$1::uuid'));
  assert.ok(server.includes("ph.visibility='shared' or ph.uploaded_by=$1::uuid"));
  assert.ok(server.includes('getPersonPhoto}'));
 }
});

test('category canvases remain independent of the access gate',()=>{
 const layout=readFileSync(new URL('../shared/form-layout.css',import.meta.url),'utf8');
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 const versioned=readFileSync(new URL('../medication/v2.4.125.html',import.meta.url),'utf8');
 assert.equal(med,versioned);
 assert.ok(med.includes('>v2.4.125</span>'));assert.match(page,/id="phmsUiVersion" class="phms-ui-version">v2\.4\.90\.\d+<\/span>/);
 assert.ok(med.includes('data-phms-entry="medication" data-phms-access="pending"'));
 assert.ok(med.includes("legacyMode.style.setProperty('display','none','important')"));
 assert.ok(med.includes('#mode{display:none!important}'));
 assert.ok(med.includes('phmsHeaderModeToggle'));
 assert.ok(med.includes('medicationPersonStateCache'));
 assert.ok(page.includes('appointmentPersonStateCache'));
 assert.ok(layout.includes('--phms-page-bg:#f8f5f6;--phms-header-bg:#fff4f6'));
 assert.ok(layout.includes('--phms-page-bg:#f7f6f2;--phms-header-bg:#fff8ec'));
 assert.ok(!med.includes('color:#292529;background:#f7f6f3'));
 assert.ok(page.includes('html[data-phms-entry="medication"] body{background:#f8f5f6!important}'));
});

test('header uses plain pending wording and shared state-based person copy',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 const person=readFileSync(new URL('../shared/person-picker.mjs',import.meta.url),'utf8');
 for(const form of [page,med]){
  assert.ok(form.includes('data-phms-person-state="pending">กำลังเตรียมข้อมูล…'));
  assert.ok(!form.includes('ยังไม่ได้เลือกบุคคล'));
 }
 for(const text of ['กำลังเตรียมข้อมูล…','กรุณาเลือกบุคคล','ไม่สามารถโหลดข้อมูลได้'])assert.ok(person.includes(text));
 assert.ok(person.includes("attributeFilter:['data-phms-access']"));
});

test('appointment first paint contains final header and both mode controls without module execution',()=>{
 assert.match(page,/<section id="editor" class="box simple-ui unified-appointment-editor"><header class="phms-appointment-header"/);
 assert.ok(!script.includes("prepend(document.querySelector('.phms-appointment-header'))"));
 assert.ok(page.includes('id="startupFontToggle"'));
});

test('person cards retain selected state without visual checkmark',()=>{const picker=readFileSync(new URL('../shared/person-picker.mjs',import.meta.url),'utf8');assert.ok(!picker.includes('phms-person-check'));assert.ok(picker.includes('o.value===select.value'));});

test('large typography is the release default in both forms',()=>{const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');for(const form of [page,med]){assert.ok(form.includes("size='large'"));assert.ok(form.includes("phms.ui.typography.v4."));assert.ok(form.includes("phms.ui.startup-type.v4."));}});

test('person switch is immediate without confirmation',()=>{const picker=readFileSync(new URL('../shared/person-picker.mjs',import.meta.url),'utf8');assert.ok(!picker.includes('phms-person-change-notice'));assert.ok(picker.includes('commit();'));assert.ok(picker.includes('lum(solid)>.175'));});

test('person colors and preview theme are shared',()=>{const css=readFileSync(new URL('../shared/person-picker.css',import.meta.url),'utf8');assert.ok(css.includes('--phms-person-card-solid'));assert.ok(css.includes('--phms-person-card-soft'));assert.ok(page.includes("liveLink.className='phms-preview-connect'"));});


test('medication and appointment headers share a horizontal version, font and folder control row',()=>{
 const layout=readFileSync(new URL('../shared/draft-trigger.css',import.meta.url),'utf8');
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 for(const token of [
  'grid-template-columns:minmax(0,1fr) auto!important',
  'flex-direction:row!important;align-items:center!important;justify-content:flex-end!important',
  'width:auto!important;min-width:0!important;max-width:none!important',
  'width:44px!important;min-width:44px!important;max-width:44px!important',
  'height:44px!important;min-height:44px!important;max-height:44px!important',
  'border-radius:10px!important',
  'height:min(620px,88dvh)!important;min-height:min(620px,88dvh)!important',
  '@media(max-width:480px)'
 ])assert.ok(layout.includes(token),'Missing horizontal header geometry: '+token);
 assert.ok(med.includes('../shared/draft-trigger.css?v=12'));
 assert.ok(page.includes('../shared/draft-trigger.css?v=12'));
});


test('appointment person changes preserve per-person state and viewport without restarting the form',()=>{
 assert.ok(page.includes('appointmentPersonStateCache.set(previousPerson,snapshotAppointmentPersonFields())'));
 assert.ok(page.includes('appointmentPersonSwitchGeneration++'));
 assert.ok(page.includes('function captureAppointmentScrollAnchor()'));
 assert.ok(page.includes('function restoreAppointmentScrollAnchor(anchor,generation=appointmentPersonSwitchGeneration)'));
 assert.ok(page.includes('resetCurrentAppointmentDraft({preserveOpenSections:true})'));
 assert.ok(page.includes('loadSelectedCatalog(window.liff,readEndpoint,{keepFormVisible:true})'));
 assert.ok(page.includes('void loadAppointmentDrafts({prompt:true})'));assert.ok(page.includes('appointmentDraftPromptedPeople.has(person)'));assert.ok(page.includes('!scenarioChoiceMade'));
 assert.ok(page.includes('photoFiles:photoFiles.slice()'));
 assert.ok(page.includes('primaryJourney:gallery(primaryJourney)'));
 assert.ok(page.includes('visitStops:visitStops.map'));
 assert.ok(page.includes('function maybeRestoreAppointmentProviderFields(person)'));
 assert.ok(page.includes('if(appointmentPersonSwitching)return;'));
 assert.ok(page.includes('async function systemDraftRequest(action,payload={})'));
 assert.ok(page.includes("selectedPersonCode:person"));
 assert.ok(page.includes("['draft_list','draft_get','draft_save','draft_delete','draft_photo_put']"));
 assert.ok(page.includes('item.title=v;requestAnimationFrame(()=>renderChecklist());'));
 assert.ok(page.includes('requestAnimationFrame(()=>renderChecklist());'));
});
test('shared person picker supports tap-again deselection',()=>{
 const picker=readFileSync(new URL('../shared/person-picker.mjs',import.meta.url),'utf8');
 assert.ok(picker.includes("select.value='';state.changing=false;state.expanded=false;state.last='';"));
 assert.ok(picker.includes("select.dispatchEvent(new Event('change',{bubbles:true}))"));
});


test('appointment draft save control stays hidden until person, scenario and title are supplied',()=>{
 assert.ok(page.includes("const draftReady=!!memberId&&memberId===$('personSelect').value&&scenarioChoiceMade&&!!$('purpose').value.trim()"));
 assert.ok(page.includes("systemDraftBar.style.display=draftReady?'flex':'none'"));
});

test('appointment draft library uses person-scoped modal and latest-draft prompt',()=>{
 assert.ok(page.includes("draftLibraryDialog.id='draftLibraryDialog'"));
 assert.ok(page.includes("draftPromptDialog.id='draftPromptDialog'"));
 assert.ok(page.includes('async function loadAppointmentDrafts({prompt=false}={})'));
 assert.ok(page.includes('if(prompt&&appointmentDraftRows.length&&!appointmentDraftPromptedPeople.has(person)'));
 assert.ok(page.includes('draftOpenArea.hidden=false'));
 assert.ok(page.includes('draftPromptLatestSummary.textContent'));
 assert.ok(page.includes('draftPromptActions.append(draftPromptLatest,draftPromptNew)'));
 assert.ok(!page.includes('draftPromptLibrary'));
 assert.ok(!page.includes('draftLibraryNew'));
 assert.ok(page.includes("renderAppointmentDraftListState('loading')"));
 assert.ok(page.includes("renderAppointmentDraftListState('error')"));
});
test('medication and appointment draft libraries share the resume-first card pattern',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 assert.ok(med.includes('phms-draft-library-scope'));
 assert.ok(med.includes('phms-draft-card--medication'));
 assert.ok(med.includes('phms-draft-card-open'));
 assert.ok(med.includes('phms-draft-card-delete'));
 assert.ok(page.includes('phms-draft-card--appointment'));
 assert.ok(page.includes('draftLibraryScope'));
 assert.ok(page.includes('draftLibraryCount'));
 assert.ok(page.includes('phms-draft-card-delete'));
 assert.ok(page.includes('phms-draft-empty phms-draft-list-title'));
});
test('medication draft library uses modal and only prompts when person drafts exist',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 assert.ok(med.includes('id="medDraftDialog"'));
 assert.ok(med.includes('id="medDraftPrompt"'));
 assert.ok(med.includes('loadRealDrafts({prompt=false}={})'));
 assert.ok(med.includes('if(prompt)offerMedicationDrafts()'));
 assert.ok(med.includes("const draftReady=ready&&!!String(d.name||'').trim()"));
});
test('shared person picker avoids duplicate redraw after person change event',()=>{
 const picker=readFileSync(new URL('../shared/person-picker.mjs',import.meta.url),'utf8');
 assert.ok(!picker.includes("if(host.isConnected)redraw();return;"));
});

test('dosage-form picker collapses selected method and form with explicit change controls',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 const start=med.indexOf('const dosageFormGroups=['),end=med.indexOf('const formGroupFor=',start);
 assert.ok(start>=0&&end>start);
 const groups=new Function(med.slice(start,end)+';return dosageFormGroups;')();
 assert.equal(groups.length,4);
 const formStart=med.indexOf('const formUnits={'),formEnd=med.indexOf('const unitOptions=',formStart);
 const forms=new Function(med.slice(formStart,formEnd)+';return Object.keys(formUnits);')();
 const listed=groups.flatMap(x=>x.forms);
 assert.deepEqual([...listed].sort(),[...forms].sort());
 assert.equal(new Set(listed).size,listed.length);
 assert.ok(med.includes("if(a.formGroup)"));
 assert.ok(med.includes("if(a.changeMethod!==undefined)"));
 assert.ok(med.includes("if(a.changeForm!==undefined)"));
 assert.ok(med.includes("window.phmsChoice.next(currentGroup||'',group.key"));
 assert.ok(med.includes("if(next.value===''){d.form='';clearFormDependentData();expandedFormGroup='';showMethodChoices=true;showFormChoices=false}"));
 assert.ok(med.includes("field('formOther','ชื่อรูปแบบยา','text','พิมพ์ชื่อรูปแบบยาตามฉลาก',true)"));
 assert.ok(med.includes("showFormChoices=false"));
 assert.ok(med.includes('form-custom-option'));
 assert.ok(med.includes('data-change-method="1"'));
 assert.ok(med.includes('data-change-form="1"'));
 assert.ok(med.includes('data-selected-method aria-pressed="true"'));
 assert.ok(med.includes('data-selected-form'));
 assert.ok(med.includes('data-choice="form" data-value="\'+esc(selected)+\'" aria-pressed="true" data-selected-form'));
 assert.ok(med.includes('อื่น ๆ (ระบุเอง)'));
 assert.ok(!med.includes("field('formOther','📝 ระบุรูปแบบยาเอง'"));
 assert.ok(!med.includes('เลือกรูปแบบยาก่อน เพื่อแสดงหน่วยความแรงที่เกี่ยวข้อง'));
 const dynamicFormStart=med.indexOf('const formUnits={'),dynamicFormEnd=med.indexOf('const unitOptions=',dynamicFormStart);
 const dynamicGroupStart=med.indexOf('const dosageFormGroups=['),dynamicGroupEnd=med.indexOf('const medicationNameEditor=',dynamicGroupStart);
 const renderForm=(form,category,methodOpen=false,formOpen=false,formOther='')=>new Function('d','expandedFormGroup','showMethodChoices','showFormChoices',
  'const esc=x=>String(x??"");const labelText=(k,t)=>t;const choiceLabel=(k,v)=>k==="form"&&v==="อื่น ๆ"?(d.formOther||"อื่น ๆ (ระบุเอง)"):v;const field=(k,t)=>"<label>"+t+"</label><input>";'+
  med.slice(dynamicFormStart,dynamicFormEnd)+med.slice(dynamicGroupStart,dynamicGroupEnd)+'return formControl();'
 )({form,formOther},category,methodOpen,formOpen);
 const initial=renderForm('','');
 assert.equal((initial.match(/data-form-group=/g)||[]).length,4);
 assert.ok(initial.includes('form-method-section'));
 assert.ok(!initial.includes('form-type-section'));
 assert.ok(initial.includes('วิธีใช้ยา'));
 assert.ok(!initial.includes('รูปแบบยา'));
 assert.equal((initial.match(/<small>/g)||[]).length,4);
 assert.ok(initial.includes('กลืน ดื่ม หรืออม'));
 assert.ok(initial.includes('สูดหรือพ่นเข้าทางปาก'));
 const oral=renderForm('','oral');
 assert.equal((oral.match(/data-form-group=/g)||[]).length,1,'Only the selected method card remains after selection');
 assert.ok(oral.includes('data-selected-method'));
 assert.ok(oral.includes('data-change-method'));
 assert.ok(oral.includes('form-type-section'));
 assert.equal((oral.match(/data-choice="form"/g)||[]).length,5);
 assert.equal((oral.match(/<small>/g)||[]).length,6);
 assert.ok(oral.includes('ยาเม็ดสำหรับกิน'));
 assert.ok(oral.includes('ชงหรือละลายก่อนใช้'));
 const selected=renderForm('เม็ด','oral');
 assert.equal((selected.match(/data-choice="form"/g)||[]).length,1,'Only the selected dosage-form card remains after selection');
 assert.ok(!selected.includes('form-type-options'),'Unselected dosage-form alternatives are collapsed');
 assert.ok(selected.includes('data-selected-form'));
 assert.ok(selected.includes('data-change-form'));
 assert.ok(selected.includes('ยาเม็ดสำหรับกิน'));
 const expanded=renderForm('เม็ด','oral',false,true);
 assert.equal((expanded.match(/data-choice="form"/g)||[]).length,5,'Change control reopens dosage-form options');
 assert.equal((expanded.match(/data-choice="form" data-value="[^"]+" aria-pressed="true"/g)||[]).length,1,'Current dosage form remains marked in expanded list');
 const changingMethod=renderForm('เม็ด','oral',true,false);
 assert.equal((changingMethod.match(/data-form-group=/g)||[]).length,4,'Change method reopens method options');
 assert.ok(changingMethod.includes('data-selected-form'),'Current dosage form remains visible during method change');
 const custom=renderForm('อื่น ๆ','other',false,false,'ยาฉีดพ่นเฉพาะทาง');
 assert.ok(custom.includes('ยาฉีดพ่นเฉพาะทาง'));
 assert.ok(custom.includes('ชื่อรูปแบบยา'));
 assert.ok(!custom.includes('ระบุรูปแบบยาเอง'));
 const customExpanded=renderForm('','other',false,true);
 assert.ok(customExpanded.includes('form-custom-option'));
 assert.ok(med.includes('form-custom-option{border-style:dashed!important}'));
 assert.ok(!initial.includes('form-group-panel'),'Legacy nested panel must not render in the method-first picker');
});
test('medication catalog suggestions require explicit label confirmation and preserve dosage dimensions',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 assert.ok(med.includes("medApi('medication_search'"));
 assert.ok(med.includes('function applyMedicationCatalogItem'));
 assert.ok(med.includes('ยืนยันว่าฉลากยาที่ถืออยู่ตรงกับรายการนี้หรือไม่?'));
 assert.ok(med.includes('releaseType'));
 assert.ok(med.includes("field('releaseType'"));
});
test('appointment medication handoff opens the current released medication version',()=>{
 assert.ok(page.includes("medication/v2.4.125.html"));
 assert.ok(page.includes("target.searchParams.set('v','2.4.125')"));
});

test('change controls use one bidirectional symbol and medication strength is decimal-only',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 const picker=readFileSync(new URL('../shared/person-picker.mjs',import.meta.url),'utf8');
 assert.ok(picker.includes("more('⇄ เปลี่ยนบุคคล'"));
 assert.ok(med.includes('⇄ เปลี่ยนวิธีใช้ยา'));
 assert.ok(med.includes('⇄ เปลี่ยนรูปแบบยา'));
 for(const phrase of ['เปลี่ยนโรงพยาบาล','เปลี่ยนแผนก','⇄ เปลี่ยนแพทย์ / ค้นหา'])assert.ok(page.includes(phrase),phrase);
 assert.ok(med.includes('inputmode="decimal"'));
 assert.ok(med.includes('data-numeric-only="decimal"'));
 assert.ok(med.includes('ความแรงต้องเป็นตัวเลขเท่านั้น'));
 assert.ok(!med.includes('↻ เปลี่ยนวิธีใช้ยา'));
});


test('department picker waits for a hospital before offering search',()=>{
 const start=script.indexOf('function drawAdaptiveProviderCards');
 const end=script.indexOf('function normalizedDoctorName',start);
 const picker=script.slice(start,end);
 assert.ok(picker.includes("const unitNeedsHospital=kind==='unit'&&!$('providerOrg').value"));
 assert.ok(picker.includes('if(!unitNeedsHospital)ui.cards.append(more)'));
 assert.ok(picker.includes('เลือกโรงพยาบาลก่อน เพื่อแสดง 3 แผนกที่เกี่ยวข้อง'));
});


test('provider quick choices prioritize personal history and use family/common defaults only when history is absent',()=>{
 const start=script.indexOf('function providerQuickChoices(kind,entries)');
 const end=script.indexOf('// Confirm only dependent input',start);
 const quick=script.slice(start,end);
 assert.ok(quick.includes('const limit=3,result=[],seen=new Set()'));
 assert.ok(quick.includes('rankedPersonProviderHistory(kind,organizationId)'));
 assert.ok(quick.includes('if(personal.length)'));
 assert.ok(quick.includes('authorizedCatalog?.familyProviderHistory?.organizations'));
 assert.ok(quick.includes('เวชปฏิบัติทั่วไป'));
 assert.ok(quick.includes('อายุรกรรม'));
 assert.ok(quick.includes('กระดูก'));
 assert.ok(quick.includes('ER is intentionally excluded'));
 assert.ok(!quick.includes('rankedCatalogChoices(kind,entries'));
});



test('appointment provider fields reveal progressively and manual names are appointment-scoped',()=>{
 assert.ok(page.includes('<label for="unitSearch" hidden>🏷️ แผนก / คลินิก</label>'));
 assert.ok(page.includes('<label for="clinicianSearch" hidden>👨‍⚕️ แพทย์</label>'));
 assert.ok(page.includes('function syncProviderFieldVisibility'));
 assert.ok(page.includes('const showUnit=permitted&&hospitalChosen,showDoctor=showUnit&&departmentChosen'));
  assert.ok(script.includes("set(document.getElementById('providerExtras'),showUnit)"),'The entire department/doctor block must wait for hospital selection');
  assert.ok(page.includes('#editor #mainFlow #providerExtras.provider-inline-fields[hidden]'));
  assert.ok(page.includes('#editor #mainFlow #providerExtras.provider-inline-fields>label[hidden]'));
 assert.ok(page.includes("title.textContent='✍️ เพิ่มชื่อโรงพยาบาลเอง'"));
 assert.ok(page.includes("ui.search.placeholder='พิมพ์ชื่อโรงพยาบาล'"));
 assert.ok(page.includes('ชื่อที่ระบุเองจะบันทึกกับนัดหมายนี้ ไม่ได้เพิ่มเข้าเป็นทะเบียนโรงพยาบาลที่ยืนยันแล้ว'));
 assert.ok(page.includes('🔎 ค้นหาโรงพยาบาล'));
  assert.ok(!page.includes('ดูโรงพยาบาลทั้งหมด'));
 assert.ok(!page.includes('ประวัติโรงพยาบาลของสมาชิกครอบครัว'));
 assert.ok(page.includes('min-height:88px!important'));
 assert.ok(page.includes('providerPickerState(authorizedCatalog'));
});
test('per-time dose values and units survive medication intake normalization',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 const write=readFileSync(new URL('../medication/production-write/edge-candidate/medication-write-index.ts',import.meta.url),'utf8');
 assert.ok(med.includes("dose:String(t.dose||''),unit:resolvedUnit(t,'doseUnit')"));
 assert.ok(med.includes("doseUnit:String(t.doseUnit||x.doseUnit||'')"));
 assert.ok(write.includes('function timeDoseUnit(row:any)'));
 assert.ok(write.includes('dose_schedule:timeBased?doseSchedule:[]'));
 assert.ok(write.includes("dose?'ขนาด '+dose+' '+unit:''"));
 assert.ok(write.includes("if(timeBased){const rows=arr(p.times)"));
 assert.ok(write.includes('new Set(times).size!==times.length'),'server rejects duplicate administration times');
 assert.ok(write.includes('Number.isFinite(Number(x?.dose))'),'server rejects non-finite per-time doses');
});

test('appointment reference is a subordinate part of treatment information',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 assert.ok(med.includes("details('🏥 ข้อมูลการรักษ',appointmentLinkEditor())"));
  assert.ok(!med.includes('function treatmentSourceFields()'),'Unlinked forms must not expose blank manual hospital, department, and doctor fields');
  assert.ok(med.includes('ยังไม่มีนัดหมายของบุคคลนี้'),'An empty appointment list must show a clear empty state');
 assert.ok(med.includes("const wrap=content=>'<div class=\"treatment-appointment-reference\"><h4>🔗 เชื่อมโยงนัดหมาย</h4>'+content+'</div>'"));
 assert.ok(med.includes("'🏥 ข้อมูลการรักษ':['sourceAppointmentId','hospital','department','doctor']"));
 assert.ok(!med.includes('อ้างอิงนัดหมาย (ไม่บังคับ)'));
 assert.ok(med.includes("if(a.appointmentClear!==undefined){d.sourceAppointmentId='';d.sourceAppointmentLabel='';d.hospital='';d.department='';d.doctor='';appointmentSourcesError=''"),'unlinking an appointment clears all appointment-derived treatment details');
});
test('medication duration is a core optional section in both form modes',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 assert.ok(med.includes("section('🗓️ ระยะเวลาการใช้ยา',periodEditor())"));
 assert.ok(!med.includes("details('📅 ระยะเวลาการใช้ยา (ไม่บังคับ)'"));
 assert.ok(!med.includes('ไม่จำเป็นต้องกรอกทุกครั้ง'));
 assert.ok(med.includes('เลือกตามฉลากหรือคำสั่งแพทย์'));
});
test('medication schedule, readable units, and existing-appointment linkage are available',()=>{
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 assert.ok(med.includes('const schedule=()=>{')&&med.includes("if(!doseNeeded())return '';"),'schedule renderer remains available for selected medication types');
 assert.ok(med.includes("nested('times',i,'dose'"),'each time entry needs its own dose amount');
 assert.ok(med.includes("nestedSelect('times',i,'doseUnit'"),'each time entry needs its own dose unit');
 assert.ok(med.includes("เพิ่มแล้ว '+d.times.length+' เวลา"),'time-entry count is derived automatically');
 assert.ok(med.includes('out.frequency=String(out.times.length)'),'legacy frequency is derived from the time rows');
 assert.ok(!med.includes("field('frequency','จำนวนครั้งต่อวัน'"),'manual daily frequency input must be removed');
 assert.ok(med.includes("details('📷 รูปภาพประกอบข้อมูลยา'"),'image heading has no redundant optional marker');
  assert.ok(med.includes("(mode==='detail'?photoEditor():'')"),'photos are available in detailed mode only');
 assert.ok(med.indexOf("(mode==='detail'?photoEditor():'')")>med.indexOf("details('🗒️ บันทึกอื่น ๆ'"),'photo section must appear at the end of detailed mode');
 assert.ok(med.includes("unitThaiNames")&&med.includes("มิลลิกรัมต่อมิลลิลิตร"),'unit abbreviations must have Thai explanations');
 assert.ok(med.includes("routeForForm")&&!med.includes("choose('route','วิธีให้ยา'"),'common administration routes must be derived from dosage form instead of a duplicate picker');
 assert.ok(med.includes("ครั้งเดียว"),'single-dose frequency must be supported');
 assert.ok(med.includes("action:'appointment_sources'")&&med.includes("data-appointment-source"),'medication form must be able to reference existing appointments');
 assert.ok(med.includes("link_existing_appointment")&&med.includes("data-link-later-open"),'a saved medication or pending candidate must be linkable from the result surface');
});

test('draft center is in the header and preserves the existing font-size control',()=>{
 assert.ok(page.includes('<div class="phms-header-actions phms-appointment-actions"><span id="phmsUiVersion" class="phms-ui-version">v2.4.90.185</span><div class="phms-header-action-buttons">'));
 assert.ok(page.includes('phmsHeaderModeToggle'));
 assert.ok(page.includes('phmsHeaderMoreToggle'));
 assert.ok(page.includes('menu.append(fontButton,draftArea,reset)'));
 assert.ok(page.includes('buttons.replaceChildren(moreWrap,modeButton,save)'),'Header order must be More, mode, save');
 assert.ok(page.includes("label.textContent='คลังร่าง'"),'Draft menu row keeps its visible text beside the icon');
 assert.ok(page.includes("resetText.textContent='รีเซต'"),'Reset menu row has an icon and label');
 assert.ok(page.includes("fontLabel.textContent='ฟอนต์'"),'Font menu row has a fixed action label');
 assert.ok(page.includes('const appointmentPath=/\\/prototype\\/v?2\\.4\\.90(?:\\.\\d+)?\\.html$/i.test(path)'),'Appointment entry can be identified from its versioned path');
 assert.ok(page.includes("target.searchParams.set('view',view);target.searchParams.set('entry',view);"),'LIFF login redirect keeps explicit appointment view metadata');
 assert.ok(page.includes('appointmentDraftVisibleCount+10'));
 assert.ok(page.includes('กำลังโหลดร่างที่เก่ากว่า'));
 assert.ok(page.includes('height:min(460px,64dvh)'));
 assert.ok(page.includes('class="phms-header-action-buttons"'));
 assert.ok(page.includes("draftLibraryDialog.className='phms-draft-dialog phms-draft-library'"));
 assert.ok(page.includes('id="phmsFontToggle"'));
 assert.match(script,/document\.querySelector\('\.phms-header-action-buttons'\)\.append\(draftOpenArea\)/);
 assert.match(script,/count\.hidden=appointmentDraftRows\.length===0/);
 assert.match(script,/systemDraftOpen\.dataset\.listState=appointmentDraftListLoading\?'loading':appointmentDraftListFailed\?'error':'ready'/);
 assert.match(script,/draftLibraryDialog\.showModal\(\)/);
 assert.doesNotMatch(script,/personSection\.after\(draftOpenArea\)/);
});

test('appointment Draft Center shows loading and retry inside the library and keeps the folder icon stable',()=>{
 assert.match(page,/appointmentDraftListLoading=false,appointmentDraftListFailed=false/);
 assert.match(page,/title\.textContent='📂'/);
 assert.doesNotMatch(page,/appointmentDraftListFailed\?'🔄':'📂'/);
 assert.match(page,/systemDraftOpen\.addEventListener\('click',async\(\)=>/);
 assert.match(page,/draftLibraryDialog\.showModal\(\)/);
 assert.match(page,/dataset\.retryDrafts='1'/);
 assert.match(page,/function renderAppointmentDraftListState/);
 assert.match(page,/function loadAppointmentDraftThumbnails/);
 assert.match(page,/notice-/);
 assert.match(page,/phms-draft-card-type-row/);
 assert.match(page,/actions\.append\(open,del\)/);
 assert.doesNotMatch(page,/draftLibraryNew|draftLibraryActions|draftPromptLibrary/);
 assert.doesNotMatch(page,/item\.detail==='full'\?'แบบละเอียด'/);
});

test('booked appointments may be confirmed with a date and no clock time',()=>{
 const noClock=validateAppointmentDraft({scenario:'booked',date:'2026-12-28',time_known:false,time:null,status:'planned'});
 assert.deepEqual(noClock,{ok:true,errors:[]});
 const withClock=validateAppointmentDraft({scenario:'booked',date:'2026-12-28',time_known:true,time:'09:30',status:'planned'});
 assert.deepEqual(withClock,{ok:true,errors:[]});
 const invalidClock=validateAppointmentDraft({scenario:'booked',date:'2026-12-28',time_known:true,time:'25:90',status:'planned'});
 assert.ok(invalidClock.errors.includes('time_required'));
});
test('v2.4.90.185 uses concise bilingual appointment cards and purpose options',()=>{
 assert.ok(page.includes('phmsPurposeQuickPick'));
 for(const term of ['F/U','Initial visit','Lab / Diagnostic','Rx','Procedure','Rehab','(Booked)','(Walk-in)','(Historical)'])assert.ok(page.includes(term));
 assert.ok(page.includes("heading.textContent='📌 นัดไปทำอะไร?'"));
 assert.ok(page.includes('phms-has-clinical-ref'));
 assert.ok(!page.includes('แตะเพื่อใส่ชื่อเริ่มต้น'));
 assert.ok(!page.includes('phmsDateDraftHint'));
 assert.ok(!page.includes('phmsTimeDraftHint'));
 assert.ok(!page.includes('id="timeRequired"'));
 assert.ok(page.includes('id="time" step="300"'));
});
test('large appointment section headings have no English subtitle, clinical field references remain',()=>{
 for(const x of ["heading.dataset.phmsClinicalRef='Appointment purpose'","label.dataset.phmsClinicalRef='Hospital Order'","headings={scenarioFlowTitle:"])assert.ok(!page.includes(x));
 assert.ok(page.includes("content:none!important"));
 assert.ok(page.includes("const refs={purpose:'Appointment title'"));
});
test('purpose options mirror medication card geometry and typography',()=>{
 for(const x of ['flex-direction:row;align-items:center;justify-content:flex-start','min-height:88px;padding:11px 9px','border:1.5px solid #c58a55;border-radius:13px','font-size:19px;line-height:1.3;font-weight:700','font-size:16px;line-height:1.3','strong.textContent=label','button.append(icon,copy)','border-right:1px solid #dfcbb2'])assert.ok(page.includes(x),x);
 assert.ok(page.includes('.phms-purpose-quickpick{margin:8px 0 14px;padding:0;border:0'));
});
test('appointment header uses medication-like compact height without empty mode row spacing',()=>{
 assert.ok(page.includes('html body #editor .phms-appointment-header .phms-header-person-mode-row{display:none!important;margin:0!important;padding:0!important}'));
 assert.ok(page.includes('legacyMode.remove(); // Remove the empty wrapper and its reserved margin'));
 assert.ok(page.includes("modeButton.id='phmsHeaderModeToggle'"));
 assert.ok(page.includes('id="requiredLegend"'));
});
test('elder-readable workflow cards are concise without changing scenario data keys',()=>{
 for(const row of [
  "['booked','📅','มีนัดแล้ว','(Booked)']",
  "['walk_in','🚶','ไม่ได้นัด','(Walk-in)']",
  "['historical','📋','ไปมาแล้ว','(Historical)']"
 ])assert.ok(page.includes(row),row);
 for(const value of ['booked','walk_in','historical'])assert.ok(page.includes('value="'+value+'"'));
 assert.ok(!page.includes("['booked','📅','มีใบนัดจากโรงพยาบาล'"));
});
test('booked date-only appointments are reviewable and clock time remains optional',()=>{
 assert.ok(script.includes("function syncKnownTimeFromClock(){ $('known').value=$('time').value?'yes':'no'; }"));
 assert.ok(script.includes("const timeBox=$('timebox');timeBox.hidden=false;timeBox.classList.remove('hidden');$('time').disabled=false;"));
 assert.ok(script.includes("const clock=$('time').value.trim();const v={scenario:$('scenario').value,date:$('date').value,time_known:!!clock,time:clock||null"));
 assert.ok(!script.includes("missing.push('เวลา')"));
 assert.ok(!script.includes("กรุณาระบุเวลาให้ครบก่อนตรวจทาน"));
});

test('appointment purpose shortcuts match Hospital Order cards and keep only the header mode toggle',()=>{
 assert.ok(page.includes('border:1.5px solid #c58a55;border-radius:13px;'));
 assert.ok(page.includes('background:#fffaf4;color:#3a2618;text-align:left;white-space:normal;'));
 assert.ok(page.includes('html body #editor .phms-appointment-header .phms-header-person-mode-row .appointment-mode-bar.phms-header-mode-switch{display:none!important}'));
 assert.ok(page.includes("duplicateModeBar.style.setProperty('display','none','important')"));
 assert.ok(page.includes("modeButton.id='phmsHeaderModeToggle'"));
});

test('stepper is linked on appointment and medication without affecting save behavior',()=>{
 assert.ok(page.includes('../shared/family-stepper.js?v=5'));
 const med=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
 assert.ok(med.includes('../shared/family-stepper.js?v=5'));
});

test('manual hospital appointment is allowed to review and canonical persistence is person-scoped',()=>{
 assert.ok(page.includes("const manualHospitalForSave="));
 assert.ok(page.includes("const verifiedProviderForSave="));
 assert.ok(page.includes("ชื่อที่ระบุเอง ยังไม่ยืนยันทะเบียน"));
 const api=readFileSync(new URL('../../supabase/functions/phms-v24-appointment-confirm/edge-candidate/appointment-confirm-index.ts',import.meta.url),'utf8');
 assert.ok(api.includes('const manualOrg=!orgId'));
 assert.ok(api.includes("if(manualOrg&&(selection.unitId||selection.clinicianId))return null"));
 assert.ok(api.includes("organization_id:selectedOrganization?.id||null"));
 assert.ok(api.includes("hospital_name:selectedOrganization"));
 assert.ok(api.includes("if(!person)return cors(reply(403"));
 assert.ok(api.includes("if(await authority.isReleaseEnabled(actor.userId)!==true)"));
 assert.ok(api.includes("idempotency_conflict"));
});

test('versioned appointment page is a pre-auth redirect to the canonical registered LIFF endpoint',()=>{
 const legacy=readFileSync(new URL('../prototype/v2.4.90.184.html',import.meta.url),'utf8');
 const fresh=readFileSync(new URL('../prototype/v2.4.90.185.html',import.meta.url),'utf8');
 for(const html of [legacy,fresh]){
  assert.ok(html.indexOf('phmsCanonicalLiffEntryRedirect')<html.indexOf('phmsEntryBootstrap'));
  assert.ok(html.includes("new URL('./index.html',location.href)"));
  assert.ok(html.includes("url.search=own.search"));
  assert.ok(html.includes("location.replace(url.href)"));
 }
 assert.ok(page.includes("function liffLoginRedirect(){"));
 assert.ok(page.includes("const target=new URL('./index.html',location.href)"));
 assert.ok(!page.includes("const target=new URL(location.origin+location.pathname);"));
});
