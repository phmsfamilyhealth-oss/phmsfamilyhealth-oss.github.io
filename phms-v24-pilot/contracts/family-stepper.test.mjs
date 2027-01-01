import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const appointment=readFileSync(new URL('../prototype/index.html',import.meta.url),'utf8');
const medication=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
const shared=readFileSync(new URL('../shared/family-stepper.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../shared/family-stepper.css',import.meta.url),'utf8');
function jsTextGuard(){return !shared.includes('phms-family-stepper-status')&&shared.includes('editor.dataset.phmsWizardStep=String(current+1)');}
test('both forms have one identical four-section progress component in the header',()=>{
 for(const page of [appointment,medication]){
  assert.ok(page.includes('../shared/family-stepper.js?v=9'));
  assert.ok(page.includes('../shared/family-stepper.css?v=8'));
 }
 assert.ok(shared.includes("header.append(nav)"));
 assert.ok(shared.includes("editor.append(footer)"));
 assert.ok(!shared.includes("phmsWizardDraftSave"));
 assert.ok(shared.includes("native.click()")); // Real final save delegates to the existing authorized native handler.
 assert.ok(shared.includes("footer.append(actions);editor.append(footer)"));
 assert.ok(!shared.includes("actions.append(prev,next);nav.append(list,actions);header.append(nav)"));
 assert.ok(css.includes(".phms-family-wizard-footer{"));
 assert.ok(css.includes("height:56px!important"));
 assert.ok(css.includes("background:#fff8ec!important"));
 assert.ok(css.includes("background:#fff4f6!important"));
 assert.ok(css.includes("font-size:18px!important"));
 assert.ok(!css.includes(".phms-family-wizard-draft-area{"));
 assert.ok(!css.includes('not([data-phms-wizard-step="4"]) #saveDraft'));
 assert.ok(shared.includes("['เลือกคน','ข้อมูลยา','วิธีใช้ยา','ตรวจทาน']"));
 assert.ok(shared.includes("['เลือกคน','เรื่องที่นัด','วัน/สถานที่','ตรวจทาน']"));
 assert.ok(shared.includes("setAttribute('aria-current','step')"));
 assert.ok(shared.includes("window.scrollTo"));
 assert.ok(shared.includes("new MutationObserver"));
 assert.ok(shared.includes("populateReview()"));
 assert.ok(!shared.includes('requiredBeforeNext'));
 assert.ok(css.includes('repeat(4,minmax(0,1fr))'));
 assert.ok(css.includes('min-height:58px'));
 assert.ok(css.includes('.phms-family-stepper-list>li:not(:last-child)::after'));
 assert.ok(jsTextGuard());
 assert.ok(css.includes('justify-content:space-between!important'));
 assert.ok(css.includes('[data-phms-wizard-step="4"] #fields'));
 assert.ok(css.includes('[data-phms-wizard-step="3"] #scenarioFlow'));
 assert.ok(!shared.includes('localStorage')&&!shared.includes('sessionStorage'));
});
test('appointment adds a general health checkup separately from laboratory tests',()=>{
 assert.ok(appointment.includes("['🩺','ตรวจสุขภาพ','Health check-up','ตรวจสุขภาพ']"));
 assert.ok(appointment.includes("['🧪','ตรวจเลือด / ตรวจพิเศษ'"));
});

test('medication original draft icon remains displayed, original save paths remain',()=>{
 assert.ok(medication.includes("$('saveDraft').hidden=false;"));
 assert.ok(medication.includes("persistRealDraft()"));
 assert.ok(appointment.includes("systemDraftSave.addEventListener('click',saveSystemDraft)"));
});

test('unverified provider names are retained in private drafts and not impersonated as registry IDs',()=>{
 for(const label of ['เพิ่มชื่อโรงพยาบาลเอง','เพิ่มชื่อแผนกเอง','เพิ่มชื่อแพทย์เอง'])assert.ok(appointment.includes(label));
 assert.ok(appointment.includes('comboState.hospital.selectedItem={draftOnly:true,label}'));
 assert.ok(appointment.includes('comboState.unit.selectedItem={draftOnly:true,label}'));
 assert.ok(appointment.includes('comboState.clinician.selectedItem={draftOnly:true,label}'));
 assert.ok(appointment.includes("providerPickerState(authorizedCatalog"));
});

test('the fourth step directly uses existing save handlers after automatic review',()=>{
 assert.ok(shared.includes("next.textContent=medication?'บันทึกยาเข้าระบบ':'บันทึกนัดหมาย'"));
 assert.ok(shared.includes("native.click();"));
 assert.ok(shared.includes("next.disabled=!reviewed||!saveButton||saveButton.disabled"));
 assert.ok(css.includes('#editor[data-phms-wizard-step="4"] #review'));
 assert.ok(css.includes('#edit[data-phms-wizard-step="4"] #reviewBtn'));
 assert.ok(medication.includes("const bridge=bridgedLineToken()"));
 assert.ok(medication.includes('if(productionEntry&&!realSession()){'));
});

test('expired medication ID tokens never claim draft or actual save and expose reconnect',()=>{
 assert.ok(medication.includes("LINE_BRIDGE_MAX_AGE=8*60*60*1000"));
 assert.ok(medication.includes("function showMedicationSessionRecovery()"));
 assert.ok(medication.includes("showMedicationSessionRecovery();throw Error('line_session_required')"));
 assert.ok(medication.includes("if(expired)showMedicationSessionRecovery()"));
 assert.ok(appointment.includes("if(typeof token!=='string'||!lineIdTokenIsFresh(token))throw new Error('unauthenticated')"));
});

test('wizard places the medication read-only review outside hidden fields on step four',()=>{
 assert.ok(shared.includes("editor.insertBefore(review,footer)"));
 assert.ok(!shared.includes("editor.querySelector('#errors')?.before(review)"));
 assert.ok(css.includes('#edit[data-phms-wizard-step="4"] #fields{display:none!important}'));
});
