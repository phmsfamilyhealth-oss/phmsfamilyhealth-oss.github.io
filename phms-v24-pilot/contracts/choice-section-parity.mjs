import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const base=resolve(process.cwd(),'phms-v24-pilot');
const [layoutCss,choiceCss,medicationHtml,appointmentHtml,browserSmoke,medicationVersioned,appointmentVersioned]=await Promise.all([
 readFile(resolve(base,'shared/form-layout.css'),'utf8'),
 readFile(resolve(base,'shared/choice-section.css'),'utf8'),
 readFile(resolve(base,'medication/index.html'),'utf8'),
 readFile(resolve(base,'prototype/index.html'),'utf8'),
 readFile(resolve(base,'contracts/browser-ux-smoke.mjs'),'utf8'),
 readFile(resolve(base,'medication/v2.4.113.html'),'utf8'),
 readFile(resolve(base,'prototype/v2.4.90.163.html'),'utf8')
]);
assert.equal(medicationHtml,medicationVersioned,'Medication index must match the released versioned page');
assert.equal(appointmentHtml,appointmentVersioned,'Appointment index must match the released versioned page');
assert.match(medicationHtml,/class="[^"]*version[^"]*">v2\.4\.113<\/span>/);
assert.match(appointmentHtml,/id="phmsUiVersion" class="phms-ui-version">v2\.4\.90\.163<\/span>/);
assert.ok(medicationHtml.includes('choice-section.css?v=1'));
assert.ok(appointmentHtml.includes('choice-section.css?v=1'));
assert.ok(medicationHtml.includes('form-method-section'),'Medication method selector must be its own section');
assert.ok(medicationHtml.includes('form-type-section'),'Medication dosage-form selector must be its own section');
assert.ok(browserSmoke.includes('.form-type-options button[data-choice="form"]'),'Browser smoke must exercise the separate dosage-form section');
function assertChoiceStylesheetIsLast(html,label){
 const headEnd=html.indexOf('</head>');
 const lastStyle=html.lastIndexOf('</style>',headEnd);
 const link=html.indexOf('choice-section.css?v=1');
 assert.ok(link>lastStyle&&link<headEnd,label+' shared choice stylesheet must load after local CSS');
}
assertChoiceStylesheetIsLast(medicationHtml,'Medication');
assertChoiceStylesheetIsLast(appointmentHtml,'Appointment');
assert.ok(!appointmentHtml.includes("important(button,{"),'Appointment choices must not have inline !important geometry');
assert.ok(!appointmentHtml.includes("minHeight:'180px'"),'Legacy 180px card lock must be removed');
assert.ok(appointmentHtml.includes("personHint.classList.toggle('hidden',allowed)"),'Appointment hint must hide after a person is selected');
assert.ok(!browserSmoke.includes('2.4.75'),'Browser smoke must target the current medication release');

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage();
 const medCards='<button type="button" disabled><span class="choice-icon">📋</span><strong>ตัวเลือก</strong><small>คำอธิบาย</small></button><button type="button" aria-pressed="false"><span class="choice-icon">💊</span><strong>ตัวเลือก</strong><small>คำอธิบาย</small></button><button type="button" aria-pressed="true"><span class="choice-icon">📦</span><strong>ตัวเลือก</strong><small>คำอธิบาย</small></button>';
 const appointmentCards='<button type="button" class="scenario-option" disabled><span class="scenario-symbol">📋</span><span class="scenario-copy"><strong>ตัวเลือก</strong><small>คำอธิบาย</small></span></button><button type="button" class="scenario-option" aria-pressed="false"><span class="scenario-symbol">💊</span><span class="scenario-copy"><strong>ตัวเลือก</strong><small>คำอธิบาย</small></span></button><button type="button" class="scenario-option" aria-pressed="true"><span class="scenario-symbol">📦</span><span class="scenario-copy"><strong>ตัวเลือก</strong><small>คำอธิบาย</small></span></button>';
 async function measure(category,mode,viewport){
  await page.setViewportSize(viewport);
  const med=category==='medication';
  const title=med?'<h3>หัวข้อเลือกประเภท</h3>':'<h3 id="scenarioFlowTitle" class="appointment-section-title">หัวข้อเลือกประเภท</h3>';
  const hint=med?'<p class="kind-hint">เลือกบุคคลก่อนจึงเลือกประเภทได้</p>':'<p id="personFirstHint" class="help person-first-hint">เลือกบุคคลก่อนจึงเลือกประเภทได้</p>';
  const grid=med?'<div class="choices kind-cards">'+medCards+'</div>':'<div class="scenario-grid">'+appointmentCards+'</div>';
  const inner=med?'<div id="edit" class="panel"><div id="fields"><section class="main-section">'+title+hint+grid+'</section></div></div>':'<div id="editor" class="unified-appointment-editor"><div id="appointmentFlow"><section id="scenarioFlow" class="appointment-flow-section">'+title+hint+grid+'</section></div></div>';
  const local=med?'<style>:root{--med-choice:#fffafb;--med-choice-border:#c58a98;--med-selected:#f3dce2;--med-selected-border:#963f50;--med-heading:#f8edf0}#edit #fields .kind-cards>button{min-height:100px!important;padding:9px 7px!important}</style>':'<style>#editor #scenarioFlow .scenario-option{min-height:64px!important;padding:7px!important;border-radius:18px!important;background:#fffaf4!important}#editor #personFirstHint{font-size:15px!important;padding:8px 10px!important;border-radius:8px!important}</style>';
  const html='<!doctype html><html lang="th" data-phms-entry="'+category+'" data-phms-type="'+mode+'"><head><meta charset="utf-8">'+local+'</head><body><main>'+inner+'</main></body></html>';
  await page.setContent(html,{waitUntil:'domcontentloaded'});
  await page.addStyleTag({content:layoutCss});
  await page.addStyleTag({content:choiceCss});
  const result=await page.evaluate((med)=>{
   const $=s=>document.querySelector(s);
   const round=n=>Math.round(n*100)/100;
   const box=el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {width:round(r.width),height:round(r.height),minHeight:s.minHeight,padding:s.padding,margin:s.margin,gap:s.gap,borderRadius:s.borderRadius,borderWidth:s.borderWidth,fontSize:s.fontSize,lineHeight:s.lineHeight,fontWeight:s.fontWeight}};
   const title=med?'#edit #fields .main-section>h3':'#editor #appointmentFlow #scenarioFlowTitle';
   const hint=med?'#edit #fields .kind-hint':'#editor #appointmentFlow #personFirstHint';
   const grid=med?'#edit #fields .kind-cards':'#editor #appointmentFlow #scenarioFlow .scenario-grid';
   const card=med?'#edit #fields .kind-cards>button':'#editor #appointmentFlow #scenarioFlow .scenario-grid>.scenario-option';
   const icon=med?'#edit #fields .kind-cards>button .choice-icon':'#editor #appointmentFlow #scenarioFlow .scenario-grid>.scenario-option .scenario-symbol';
   const strong=med?'#edit #fields .kind-cards>button strong':'#editor #appointmentFlow #scenarioFlow .scenario-grid>.scenario-option strong';
   const small=med?'#edit #fields .kind-cards>button small':'#editor #appointmentFlow #scenarioFlow .scenario-grid>.scenario-option small';
   const g=$(grid),gs=getComputedStyle(g);
   const disabled=$(card+':disabled'),ds=getComputedStyle(disabled);
   return {title:box($(title)),hint:box($(hint)),grid:{...box(g),columns:gs.gridTemplateColumns},cards:[...document.querySelectorAll(card)].map(box),icon:box($(icon)),strong:box($(strong)),small:box($(small)),disabledColors:{background:ds.backgroundColor,border:ds.borderColor,color:ds.color},scrollbarGutter:getComputedStyle(document.documentElement).scrollbarGutter};
  },med);
  if(!med){
   const display=await page.locator('#personFirstHint').evaluate(el=>{el.classList.add('hidden');return getComputedStyle(el).display});
   assert.equal(display,'none','Appointment guidance should collapse after person selection');
  }
  return result;
 }
 for(const viewport of [{width:935,height:452},{width:390,height:844},{width:360,height:800}]){
  for(const mode of ['large','normal']){
   const med=await measure('medication',mode,viewport);
   const appointment=await measure('appointment',mode,viewport);
   assert.deepEqual(appointment,med,'Choice section geometry differs at '+viewport.width+'px in '+mode+' typography');
   assert.equal(med.cards[0].minHeight,mode==='normal'?'100px':'132px');
   assert.equal(med.scrollbarGutter,'stable');
  }
 }
 await page.close();
 console.log('PHMS_CHOICE_SECTION_PARITY_PASS');
}finally{await browser.close()}
