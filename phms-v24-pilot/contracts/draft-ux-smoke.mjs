import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

// Synthetic, offline-integration check: no real LINE, Supabase patient data, or writes.
const root=process.cwd();
const medicationSource=await readFile(resolve(root,'phms-v24-pilot/medication/v2.4.117.html'),'utf8');
for(const token of ['phmsHeaderModeToggle','phmsHeaderMoreToggle','draftVisibleCount+10','กำลังโหลดร่างที่เก่ากว่า','height:min(460px,64dvh)'])assert.ok(medicationSource.includes(token),'Medication form missing '+token);
const server=createServer(async (req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const full=resolve(root,'.'+pathname);
  if(!full.startsWith(root+sep))throw Error('invalid_path');
  const data=await readFile(full);
  res.writeHead(200,{'Content-Type':full.endsWith('.html')?'text/html; charset=utf-8':full.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'});
  res.end(data);
 }catch{res.writeHead(404);res.end('not_found');}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port+'/phms-v24-pilot/prototype/index.html';
const member='11111111-1111-4111-8111-111111111111';
const hospital='22222222-2222-4222-8222-222222222221';
const clinic='33333333-3333-4333-8333-333333333331';
let browser;
try{
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844},locale:'th-TH'});
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',e=>errors.push(e.stack||e.message));
 page.on('console',m=>{if(m.text().startsWith('phms_draft_restore_failed'))console.log('DRAFT_STACK',m.text())});
 let stored=null,storedId=null,draftListFailures=2,delayDraftGet=false,manyDrafts=false;
 const calls=[];
 await page.route('https://static.line-scdn.net/liff/edge/2/sdk.js',route=>route.fulfill({
  status:200,contentType:'text/javascript',
  body:`window.liff={init:async()=>{},isLoggedIn:()=>true,isInClient:()=>true,getIDToken:()=>'eyJhbGciOiJub25lIn0.eyJleHAiOjk5OTk5OTk5OTl9.synthetic-token',login:()=>{},logout:()=>{},closeWindow:()=>{}}`
 }));
 await page.route('**/functions/v1/phms-v24-appointment-read',async route=>{
  let request={};try{request=JSON.parse(route.request().postData()||'{}')}catch{}
  const response=request.action==='person_options'
   ?{ok:true,people:[{id:member,name:'ผู้ป่วยทดสอบ'}],activePersonId:member}
   :request.action==='provider_catalog'
    ?{ok:true,catalog:{organizations:[{id:hospital,name:'โรงพยาบาลทดสอบ',display_name:'โรงพยาบาลทดสอบ'}],
      units:[{id:clinic,organization_id:hospital,name:'อายุรกรรม',is_verified:true}],
      clinicians:[],personHospitalHns:[]}}
    :request.action==='appointment_sources'
     ?{ok:true,appointments:[]}
     :{ok:true,items:[]};
  await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(response)});
 });
 await page.route('**/functions/v1/phms-v24-appointment-confirm',async route=>{
  let request={};try{request=JSON.parse(route.request().postData()||'{}')}catch{}
  calls.push(request.action);
  let response;
  if(request.action==='capabilities')response={ok:true,canSave:true};
  else if(request.action==='draft_list'&&draftListFailures>0){draftListFailures--;response={ok:false,error:'temporary_unavailable'};}
  else if(request.action==='draft_list'&&manyDrafts)response={ok:true,drafts:Array.from({length:25},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),title:'ร่างนัดหมาย '+(i+1),scenario:'booked',date:'2027-01-22',detail:'simple',updatedAt:'2026-11-'+String(19-Math.floor(i/2)).padStart(2,'0')+'T07:05:00Z'}))};
  else if(request.action==='draft_list')response={ok:true,drafts:stored&&storedId?[{id:storedId,title:stored.fields?.purpose||'ร่างนัดหมาย',scenario:'booked',date:'2027-01-22',detail:'full',photoCount:2,updatedAt:'2026-11-19T07:05:00Z'}]:[]};
  else if(request.action==='draft_get'){if(delayDraftGet)await new Promise(resolve=>setTimeout(resolve,700));response=stored&&storedId?{ok:true,draftId:storedId,draft:stored,updatedAt:'2026-11-19T01:00:00Z'}:{ok:false,error:'draft_not_found'};}
  else if(request.action==='draft_save'){storedId=request.draftId;stored={...request.payload,photos:[{slot:'notice-1',url:'https://mock-phms.invalid/notice-1.svg',name:'ใบใบนัดเดิม.svg',mimeType:'image/svg+xml',createdAt:'2026-11-18T07:00:00Z'},{slot:'notice-2',url:'https://mock-phms.invalid/notice-2.svg',name:'ใบใบนัดล่าสุด.svg',mimeType:'image/svg+xml',createdAt:'2026-11-19T07:00:00Z'}]};response={ok:true,draftId:storedId};}
  else if(request.action==='draft_delete'){stored=null;storedId=null;response={ok:true};}
  else response={ok:false,error:'unsupported_action'};
  await route.fulfill({status:response.ok?200:400,contentType:'application/json',
   headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(response)});
 });
 await page.route('https://mock-phms.invalid/**',route=>route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#65482e"/></svg>'}));
 await page.route('**/functions/v1/phms-v24-family-reschedule-contact',route=>route.fulfill({
  status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:true,contact:null,canWrite:false})
 }));
 await page.route('**/functions/v1/phms-v24-journey-guide',route=>route.fulfill({
  status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:true,template:null,canSaveTemplate:false})
 }));
 await page.goto(base+'?view=appointment&v=2.4.90.167&member='+member,{waitUntil:'load'});
 await page.waitForFunction(()=>document.getElementById('personSelect')?.value==='11111111-1111-4111-8111-111111111111');
 await page.waitForFunction(()=>{
  const area=document.getElementById('draftOpenArea'),button=document.getElementById('systemDraftOpen'),editor=document.getElementById('editor'),menu=document.getElementById('phmsHeaderMoreMenu');
  return area&&!area.hidden&&menu?.contains(area)&&button&&!button.disabled&&editor&&editor.getBoundingClientRect().height>0&&button.dataset.listState==='error';
 },{timeout:8000});
 const openDraftLibrary=async()=>{await page.locator('#phmsHeaderMoreToggle').click();await page.locator('#systemDraftOpen').click();};
 const layout=await page.evaluate(()=>{
  const open=document.getElementById('draftOpenArea'),save=document.getElementById('systemDraftBar');
  const review=document.getElementById('review');
  return {openInHeader:document.querySelector('.phms-header-actions')?.contains(open),
   fontControlPresent:!!document.getElementById('phmsFontToggle'),
   fontLabel:document.querySelector('#phmsFontToggle [data-font-label]')?.textContent,
   openVisible:!open.hidden,
   saveBeforeReview:!!(save.compareDocumentPosition(review)&Node.DOCUMENT_POSITION_FOLLOWING),
   deleteFolded:document.getElementById('draftManagement').hidden,
   oldControlAbsent:!document.getElementById('draftPersonSelect'),
   saveText:document.getElementById('systemDraftSave').textContent,
   openLabel:document.getElementById('systemDraftOpen').getAttribute('aria-label')};
 });
 assert.equal(layout.openInHeader,true,'Draft control must be inside the header actions');
 assert.equal(layout.fontControlPresent,true,'Font-size control must remain in the header');
 assert.equal(layout.fontLabel,'ตัวใหญ่','Large text remains the default');
 assert.equal(layout.openVisible,true,'Draft control remains visible when the library is empty');
 assert.equal(layout.saveBeforeReview,true,'Save draft must be near final review');
 assert.equal(layout.deleteFolded,true,'Delete draft must be initially hidden');
 assert.equal(layout.oldControlAbsent,true,'Do not show redundant draft person selector');
 assert.match(layout.saveText,/บันทึกไว้กรอกต่อ/);
 assert.match(layout.openLabel,/คลังร่างนัดหมาย/);
 const headerButtonSizes=await page.evaluate(()=>['systemDraftSave','phmsHeaderModeToggle','phmsHeaderMoreToggle'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)];}));
 assert.deepEqual(headerButtonSizes,[[44,44],[44,44],[44,44]],'The three header actions use equal square targets');
 const headerOrder=await page.evaluate(()=>[...document.querySelector('.phms-header-action-buttons').children].map(node=>node.classList.contains('phms-header-more-wrap')?'more':node.id));
 assert.deepEqual(headerOrder,['more','phmsHeaderModeToggle','systemDraftSave'],'Header order is More, mode, save');
 const originalMode=await page.locator('#detail').inputValue();
 await page.locator('#phmsHeaderModeToggle').click();
 assert.notEqual(await page.locator('#detail').inputValue(),originalMode,'The center button toggles Simple/Detail mode');
 await page.locator('#phmsHeaderModeToggle').click();
 assert.equal(await page.locator('#detail').inputValue(),originalMode);
 await page.locator('#phmsHeaderMoreToggle').click();
 assert.equal(await page.locator('#phmsHeaderMoreMenu #phmsFontToggle').count(),1);
 assert.equal(await page.locator('#phmsHeaderMoreMenu #draftOpenArea').count(),1);
 assert.equal(await page.locator('#phmsHeaderMoreMenu #resetAppointmentDraft').count(),1);
 assert.equal(await page.locator('#phmsHeaderMoreMenu #phmsFontToggle .phms-header-menu-text').textContent(),'ฟอนต์');
 assert.equal(await page.locator('#phmsHeaderMoreMenu #systemDraftOpen .phms-header-menu-text').textContent(),'คลังร่าง');
 assert.equal(await page.locator('#phmsHeaderMoreMenu #resetAppointmentDraft .phms-header-menu-text').textContent(),'รีเซต');
 await page.locator('#resetAppointmentDraft').click();
 await page.waitForFunction(()=>document.getElementById('resetAppointmentDialog').open);
 await page.locator('#cancelAppointmentReset').click();

 // The folder icon stays stable; loading and retry feedback live inside the library.
 assert.equal(stored,null);
 assert.equal(await page.locator('#draftOpenArea').evaluate(el=>el.hidden),false);
 assert.ok((await page.locator('#systemDraftOpen').textContent()).includes('📂'));
 assert.equal(await page.locator('#systemDraftOpen .phms-draft-count').evaluate(el=>el.hidden),true);
 await openDraftLibrary();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open);
 await page.waitForFunction(()=>document.querySelector('#draftChoiceList [data-retry-drafts]'));
 assert.match(await page.locator('#draftChoiceList').textContent(),/ยังโหลดคลังร่างไม่สำเร็จ/);
 assert.ok((await page.locator('#systemDraftOpen').textContent()).includes('📂'));
 await page.locator('#draftChoiceList [data-retry-drafts]').click();
 await page.waitForFunction(()=>document.querySelector('#draftChoiceList').textContent.includes('ยังไม่มีร่างนัดหมาย'));
 assert.ok(calls.filter(x=>x==='draft_list').length>=3,'The retry action inside the library repeats the authorized request');
 assert.equal(await page.locator('#systemDraftOpen .phms-draft-count').evaluate(el=>el.hidden),true);
 const fontBeforeEmptyOpen=await page.locator('#phmsFontToggle').getAttribute('aria-pressed');
 const scrollBeforeEmptyOpen=await page.evaluate(()=>window.scrollY);
 await page.locator('#draftLibraryDialog .phms-draft-library-close').click();
 await page.waitForFunction(()=>!document.getElementById('draftLibraryDialog').open);
 assert.equal(await page.evaluate(()=>window.scrollY),scrollBeforeEmptyOpen,'Closing Draft Center must preserve scroll position');
 assert.equal(await page.locator('#phmsFontToggle').getAttribute('aria-pressed'),fontBeforeEmptyOpen,'Closing Draft Center must preserve font preference');
 assert.equal(await page.locator('#draftPromptDialog').evaluate(el=>el.open),false);
 // A user can jump straight to the fourth page even with empty required fields.
 await page.locator('#phmsFamilyStepper button[data-phms-step="4"]').click();
 assert.equal(await page.locator('#editor').getAttribute('data-phms-wizard-step'),'4');
 assert.equal(await page.locator('#editor').getAttribute('data-phms-wizard-step'),'4');
  assert.equal(await page.locator('#phmsWizardReview').isVisible(),true,'Incomplete appointment shows fallback summary without enabling save');
 // The remaining draft-regression steps exercise the original underlying
 // appointment controls together, independent of the wizard-only presentation.
 await page.evaluate(()=>{document.getElementById('editor').removeAttribute('data-phms-wizard-step');document.getElementById('phmsWizardReview').hidden=true;});
 await page.locator('.scenario-option[data-scenario="booked"]').click();
 await page.locator('#purpose').evaluate(el=>{el.value='ตรวจเข่าครั้งแรก';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.locator('#additionalNote').evaluate(el=>{el.value='หมายเหตุทดสอบ';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.locator('#systemDraftSave').click();
 await page.waitForFunction(()=>document.getElementById('draftSaveStatus').textContent.includes('เก็บร่างแล้ว'));
 await page.waitForFunction(()=>!document.getElementById('draftOpenArea').hidden&&document.querySelector('#systemDraftOpen .phms-draft-count')?.textContent==='1'&&!document.querySelector('#systemDraftOpen .phms-draft-count')?.hidden);
 assert.equal(stored.fields.purpose,'ตรวจเข่าครั้งแรก');
 assert.equal(stored.fields.additionalNote,'หมายเหตุทดสอบ');
 assert.equal(await page.locator('#draftManagement').evaluate(el=>el.hidden),false);

 // Re-entry shows the latest saved draft, not a generic folder prompt.
 await page.reload();
 await page.waitForFunction(()=>document.getElementById('draftPromptDialog')?.open);
 assert.match(await page.locator('#draftPromptText').textContent(),/1 รายการ/);
 assert.match(await page.locator('#draftPromptLatestSummary').textContent(),/ตรวจเข่าครั้งแรก/);
 assert.equal(await page.locator('#draftPromptDialog button').count(),2);
 assert.equal(await page.locator('#draftPromptDialog button').filter({hasText:'ดูคลังร่าง'}).count(),0);
 await page.locator('#draftPromptDialog button').last().click();
 await page.waitForFunction(()=>!document.getElementById('draftPromptDialog').open);

 // A new unsaved value must not be silently replaced: show a clear confirmation.
 await page.locator('#purpose').evaluate(el=>{el.value='ข้อความที่ยังไม่ได้เก็บ';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await openDraftLibrary();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open&&document.querySelectorAll('#draftChoiceList .phms-draft-list-item').length===1);
 assert.equal(await page.locator('#draftChoiceList .phms-draft-card').count(),1,'Drafts render as consistent library cards');
 await page.waitForFunction(()=>document.querySelector('#draftChoiceList .phms-draft-card-icon img')?.getAttribute('src')?.includes('notice-2.svg'));
 const draftCard=page.locator('#draftChoiceList .phms-draft-card').first();
 assert.doesNotMatch(await draftCard.textContent(),/2027-01-22|แบบละเอียด/,'Date and mode are omitted from the compact card');
 assert.match(await draftCard.locator('.phms-draft-card-time').textContent(),/แก้ไขล่าสุด/,'Last-edited time replaces date/mode metadata');
 assert.equal((await draftCard.locator('.phms-draft-card-type-row .phms-draft-card-badge').textContent()).trim(),'นัดตามใบนัด','Appointment type sits under the title, left aligned');
 assert.equal(await draftCard.locator('.phms-draft-card-type-row .phms-draft-card-detail').count(),1,'Details sits immediately beside the appointment type');
 assert.equal(await draftCard.locator('.phms-draft-card-tools').count(),0,'Details and delete no longer occupy a separate tools row');
 assert.equal(await draftCard.locator('.phms-draft-card-actions .phms-draft-card-open').count(),1,'Resume remains the primary action');
 assert.equal(await draftCard.locator('.phms-draft-card-actions .phms-draft-card-delete').count(),1,'Resume and trash share one action row');
 assert.match(await page.locator('#draftChoiceList .phms-draft-card-open').first().textContent(),/กรอกต่อ/,'Resume is the primary action');
 assert.ok(await page.locator('#draftChoiceList .phms-draft-card-delete').first().getAttribute('aria-label'),'Delete icon has an accessible label');
 assert.match(await page.locator('#draftLibraryScope').textContent(),/ร่างของ/,'Library is scoped to the selected person');
 assert.equal(await page.locator('#draftLibraryDialog .phms-draft-library-actions').count(),0,'The library is only for saved drafts, not starting a new appointment');
 assert.equal(await page.locator('#draftPromptDialog button').count(),2,'The prompt has only latest-draft resume and start-new actions');
 assert.equal(await page.locator('#draftPromptDialog button').filter({hasText:'ดูคลังร่าง'}).count(),0,'The prompt does not duplicate the folder action');
 delayDraftGet=true;
 await page.locator('#draftChoiceList .phms-draft-list-open').first().click();
 await page.waitForFunction(()=>{const el=document.getElementById('phmsDraftOpeningOverlay');return !!el&&!el.hidden;});
 const loadingGeometry=await page.locator('#phmsDraftOpeningOverlay').evaluate(el=>{const content=el.querySelector('.phms-draft-opening-content'),r=content.getBoundingClientRect(),o=el.getBoundingClientRect();return {position:getComputedStyle(el).position,centerX:r.left+r.width/2,centerY:r.top+r.height/2,width:innerWidth,height:innerHeight,overlay:{left:o.left,top:o.top,width:o.width,height:o.height}};});
 console.log('APPOINTMENT_DRAFT_LOADING_GEOMETRY',JSON.stringify(loadingGeometry));
 assert.equal(loadingGeometry.position,'fixed','Appointment draft loading must stay fixed in the viewport');
 assert.ok(Math.abs(loadingGeometry.centerX-loadingGeometry.width/2)<=3&&Math.abs(loadingGeometry.centerY-loadingGeometry.height/2)<=3,'Appointment loading status must remain centered');
 await page.waitForFunction(()=>document.getElementById('draftOverwriteDialog').open);
 assert.equal(await page.locator('#phmsDraftOpeningOverlay').evaluate(el=>el.hidden),true,'Hide loading overlay while asking before replacing current edits');
 assert.equal(await page.locator('#purpose').inputValue(),'ข้อความที่ยังไม่ได้เก็บ');
 await page.locator('#draftOverwriteDialog .phms-draft-accept').click();
 await page.waitForTimeout(1000);
 console.log('DRAFT_OPEN_DIAGNOSTIC',JSON.stringify({ui:await page.evaluate(()=>({status:document.getElementById('draftOpenStatus')?.textContent,formPurpose:document.getElementById('purpose')?.value,formError:document.getElementById('error')?.textContent,person:document.getElementById('personSelect')?.value})),scriptErrors:errors}));
 await page.waitForFunction(()=>document.getElementById('draftOpenStatus').textContent.includes('เปิดร่างแล้ว'),{timeout:5000});
 assert.equal(await page.locator('#purpose').inputValue(),'ตรวจเข่าครั้งแรก');
 assert.equal(await page.locator('#additionalNote').inputValue(),'หมายเหตุทดสอบ');
 assert.equal(await page.locator('#personSelect').inputValue(),member);
 assert.equal(await page.locator('#draftManagement').evaluate(el=>el.hidden),false);

 await openDraftLibrary();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open);
 await page.locator('#systemDraftDelete').click();
 await page.waitForFunction(()=>document.getElementById('draftDeleteDialog').open);
 assert.ok(stored,'Delete must require confirmation');
 await page.locator('#draftDeleteDialog .phms-draft-danger').click();
 await page.waitForFunction(()=>document.getElementById('draftOpenStatus').textContent.includes('ลบร่างแล้ว'));
 assert.equal(stored,null);
 assert.equal(await page.locator('#draftOpenArea').evaluate(el=>el.hidden),false);
 assert.equal(await page.locator('#systemDraftOpen .phms-draft-count').evaluate(el=>el.hidden),true);
 assert.equal(await page.locator('#draftManagement').evaluate(el=>el.hidden),true);
 assert.equal(await page.locator('#purpose').inputValue(),'ตรวจเข่าครั้งแรก','Deleting stored draft must not clear current form');
 await page.locator('#draftLibraryDialog .phms-draft-library-close').click();
 await page.waitForFunction(()=>!document.getElementById('draftLibraryDialog').open);
 manyDrafts=true;
 await openDraftLibrary();
 await page.waitForFunction(()=>document.querySelectorAll('#draftChoiceList .phms-draft-list-item').length===12);
 const draftScroll=page.locator('#draftChoiceList');
 await draftScroll.evaluate(el=>{el.scrollTop=el.scrollHeight;el.dispatchEvent(new Event('scroll',{bubbles:true}));});
 await page.waitForFunction(()=>!!document.querySelector('#draftChoiceList .phms-draft-more-state'));
 await page.waitForFunction(()=>document.querySelectorAll('#draftChoiceList .phms-draft-list-item').length===22);
 await draftScroll.evaluate(el=>{el.scrollTop=el.scrollHeight;el.dispatchEvent(new Event('scroll',{bubbles:true}));});
 await page.waitForFunction(()=>document.querySelectorAll('#draftChoiceList .phms-draft-list-item').length===25);
 assert.equal(await page.locator('#draftChoiceList .phms-draft-more-state').count(),0,'The loading indicator disappears after older drafts render');
 await page.locator('#draftLibraryDialog .phms-draft-library-close').click();
 assert.ok(calls.includes('draft_list')&&calls.includes('draft_get')&&calls.includes('draft_save')&&calls.includes('draft_delete'));
 console.log('PHMS_DRAFT_UI_OK',JSON.stringify({layout,calls,scriptErrors:errors}));
 await context.close();
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
