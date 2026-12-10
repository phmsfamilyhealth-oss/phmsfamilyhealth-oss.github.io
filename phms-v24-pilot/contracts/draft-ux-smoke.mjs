import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium} from 'playwright';

// Offline browser integration: all LINE/Supabase calls are synthetic and person-scoped.
const root=process.cwd();
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const full=resolve(root,'.'+pathname);
  if(!full.startsWith(root+sep))throw Error('invalid_path');
  const data=await readFile(full);
  const type=full.endsWith('.html')?'text/html; charset=utf-8':
   full.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8';
  res.writeHead(200,{'Content-Type':type});res.end(data);
 }catch{res.writeHead(404);res.end('not_found');}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port+'/phms-v24-pilot/prototype/index.html';
const member='11111111-1111-4111-8111-111111111111';
const member2='11111111-1111-4111-8111-111111111112';
const hospital='22222222-2222-4222-8222-222222222221';
const clinic='33333333-3333-4333-8333-333333333331';
const drafts=new Map();
const calls=[];
let revision=0;
let browser;
try{
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844},locale:'th-TH'});
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.stack||error.message));
 await page.route('https://static.line-scdn.net/liff/edge/2/sdk.js',route=>route.fulfill({
  status:200,contentType:'text/javascript',
  body:`window.liff={init:async()=>{},isLoggedIn:()=>true,isInClient:()=>true,getIDToken:()=>'synthetic-token',login:()=>{},logout:()=>{},closeWindow:()=>{}}`
 }));
 await page.route('**/functions/v1/phms-v24-appointment-read',async route=>{
  let request={};try{request=JSON.parse(route.request().postData()||'{}')}catch{}
  const response=request.action==='person_options'
   ?{ok:true,people:[{id:member,name:'ผู้ป่วยทดสอบ'},{id:member2,name:'สมาชิกทดสอบ 2'}],activePersonId:member}
   :request.action==='provider_catalog'
    ?{ok:true,catalog:{organizations:[{id:hospital,name:'โรงพยาบาลทดสอบ',display_name:'โรงพยาบาลทดสอบ'}],
      units:[{id:clinic,organization_id:hospital,name:'อายุรกรรม',is_verified:true}],
      clinicians:[],personHospitalHns:[]}}
    :request.action==='appointment_sources'?{ok:true,appointments:[]}:{ok:true,items:[]};
  await route.fulfill({status:200,contentType:'application/json',
   headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(response)});
 });
 await page.route('**/functions/v1/phms-v24-appointment-confirm',async route=>{
  if(route.request().method()==='OPTIONS'){
   await route.fulfill({status:204,headers:{
    'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS',
    'Access-Control-Allow-Headers':'authorization, content-type'
   }});return;
  }
  let request={};try{request=JSON.parse(route.request().postData()||'{}')}catch{}
  calls.push(request.action);
  const person=request.selectedPersonCode;
  let response={ok:false,error:'unsupported_action'};
  if(request.action==='capabilities')response={ok:true,canSave:true,canUploadAppointmentPhotos:true};
  else if(request.action==='draft_list'){
   const rows=[...drafts.values()].filter(row=>row.person===person)
    .sort((a,b)=>b.updatedAt-a.updatedAt).map(row=>({
     id:row.id,updatedAt:new Date(row.updatedAt).toISOString(),
     title:row.payload.fields?.purpose||'ยังไม่ตั้งชื่อนัด',
     date:row.payload.fields?.date||'',
     scenario:row.payload.fields?.scenario||'booked',
     detail:row.payload.fields?.detail||'simple',
     hospital:row.payload.fields?.hospital||''
    }));
   response={ok:true,drafts:rows};
  }else if(request.action==='draft_save'){
   const row={id:request.draftId,person,payload:{...request.payload,photos:[]},updatedAt:++revision};
   drafts.set(row.id,row);response={ok:true,draftId:row.id,photoCount:0};
  }else if(request.action==='draft_get'){
   const row=drafts.get(request.draftId);
   response=row&&row.person===person
    ?{ok:true,draftId:row.id,draft:row.payload,updatedAt:new Date(row.updatedAt).toISOString()}
    :{ok:false,error:'draft_not_found'};
  }else if(request.action==='draft_delete'){
   const row=drafts.get(request.draftId);
   if(row&&row.person===person)drafts.delete(request.draftId);
   response={ok:true};
  }else if(request.action==='draft_photo_put')response={ok:true,slot:request.slot};
  await route.fulfill({status:response.ok?200:400,contentType:'application/json',
   headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(response)});
 });
 await page.route('**/functions/v1/phms-v24-family-reschedule-contact',route=>route.fulfill({
  status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},
  body:JSON.stringify({ok:true,contact:null,canWrite:false})
 }));
 await page.route('**/functions/v1/phms-v24-journey-guide',route=>route.fulfill({
  status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},
  body:JSON.stringify({ok:true,template:null,canSaveTemplate:false})
 }));

 await page.goto(base+'?member='+member,{waitUntil:'load'});
 await page.waitForFunction(()=>document.getElementById('personSelect')?.value==='11111111-1111-4111-8111-111111111111');
 // The LINE preselection is deliberately collapsed; simulate entering the in-form picker state for this switch regression.
 await page.evaluate(()=>{
  const select=document.getElementById('personSelect');
  select.dispatchEvent(new Event('change',{bubbles:true}));
 });
 await page.waitForFunction(()=>!document.getElementById('personPicker').hidden&&Array.from(document.querySelectorAll('#personPicker button')).some(button=>button.textContent.includes('เปลี่ยนบุคคล')),null,{timeout:15000});
 await page.waitForFunction(()=>{
  const open=document.getElementById('draftOpenArea'),button=document.getElementById('systemDraftOpen');
  return open&&button&&!open.hidden&&!button.disabled;
 },null,{timeout:15000});
 assert.ok(calls.includes('draft_list'),'Selecting a person must request that person’s draft library');
 const layout=await page.evaluate(()=>({
  openAfterPerson:!!(document.getElementById('personPicker').compareDocumentPosition(document.getElementById('draftOpenArea'))&Node.DOCUMENT_POSITION_FOLLOWING),
  saveBeforeReview:!!(document.getElementById('systemDraftBar').compareDocumentPosition(document.getElementById('review'))&Node.DOCUMENT_POSITION_FOLLOWING),
  deleteFolded:document.getElementById('draftManagement').hidden,
  saveHiddenInitially:getComputedStyle(document.getElementById('systemDraftBar')).display==='none',
  openText:document.getElementById('systemDraftOpen').textContent,
   personChangeVisible:Array.from(document.querySelectorAll('#personPicker button')).some(button=>button.textContent.includes('เปลี่ยนบุคคล')),
   draftButtonWidth:document.getElementById('systemDraftOpen').getBoundingClientRect().width,
   draftAreaWidth:document.getElementById('draftOpenArea').getBoundingClientRect().width
 }));
 assert.equal(layout.openAfterPerson,true,'Draft library trigger must follow person selection');
 assert.equal(layout.saveBeforeReview,true,'Save draft must appear before final review');
 assert.equal(layout.deleteFolded,true,'Legacy bulk-delete control must stay hidden');
 assert.equal(layout.saveHiddenInitially,true,'Save draft must remain hidden before minimum fields are complete');
 assert.match(layout.openText,/คลังร่างนัดหมาย/);
 assert.equal(layout.personChangeVisible,true,'A selected person must remain visible with a change-person action in direct-entry mode');
 assert.ok(layout.draftButtonWidth<layout.draftAreaWidth*.75,`Draft library trigger must remain compact (button ${layout.draftButtonWidth}px / area ${layout.draftAreaWidth}px)`);

 // Empty library: no automatic prompt, and the library is opened only on request.
 await page.waitForFunction(()=>!document.getElementById('draftPromptDialog').open);
 await page.locator('#systemDraftOpen').click();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open);
 await page.waitForFunction(()=>document.getElementById('draftChoiceList').textContent.includes('ยังไม่มีร่างนัดหมาย'));
 assert.equal(drafts.size,0);
 await page.locator('#draftLibraryDialog .phms-draft-dialog-actions button').filter({hasText:'ปิด'}).click();

 // Save is gated by person + appointment type + appointment name.
 await page.locator('.scenario-option[data-scenario="booked"]').click();
 assert.equal(await page.locator('#systemDraftBar').isVisible(),false,'A type alone must not reveal Save draft');
 await page.locator('#purpose').fill('ตรวจเข่าครั้งแรก');
 await page.waitForFunction(()=>getComputedStyle(document.getElementById('systemDraftBar')).display!=='none');
 const saveGeometry=await page.locator('#systemDraftSave').evaluate(el=>({button:el.getBoundingClientRect().width,bar:el.parentElement.getBoundingClientRect().width}));
 assert.ok(saveGeometry.button>=saveGeometry.bar*.95,'Save draft button must span the full available width');
 await page.locator('#prepDisclosure-notes > summary').click();
 await page.locator('#additionalNote').fill('หมายเหตุทดสอบ');
 await page.locator('#systemDraftSave').click();
 await page.waitForFunction(()=>document.getElementById('draftSaveStatus').textContent.includes('บันทึกร่างแล้ว'));
 assert.equal(drafts.size,1);
 const first=[...drafts.values()][0];
 assert.equal(first.person,member);
 assert.equal(first.payload.fields.purpose,'ตรวจเข่าครั้งแรก');
 assert.equal(first.payload.fields.additionalNote,'หมายเหตุทดสอบ');
 assert.match(first.id,/^[0-9a-f-]{36}$/i);

 // A second draft for the same person receives a different ID; the server list supports both.
 await page.locator('#systemDraftOpen').click();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open);
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#draftLibraryDialog .phms-draft-dialog-actions button').filter({hasText:'เริ่มกรอกนัดใหม่'}).click();
 await page.waitForFunction(()=>document.getElementById('purpose').value==='');
 await page.locator('.scenario-option[data-scenario="booked"]').click();
 await page.locator('#purpose').fill('ติดตามเบาหวาน');
 await page.locator('#prepDisclosure-notes > summary').click();
 await page.locator('#additionalNote').fill('ติดตามผลครั้งที่สอง');
 await page.locator('#systemDraftSave').click();
 await page.waitForFunction(()=>document.getElementById('draftSaveStatus').textContent.includes('บันทึกร่างแล้ว'));
 assert.equal(drafts.size,2);
 const ids=[...drafts.keys()];
 assert.notEqual(ids[0],ids[1],'Multiple drafts must not overwrite the same legacy draft ID');
 assert.equal([...drafts.values()].filter(row=>row.person===member).length,2);
 assert.equal([...drafts.values()].filter(row=>row.person===member2).length,0);

 // Switching person does not expose the previous person's drafts; returning shows one prompt.
 const scrollBefore=await page.evaluate(id=>{
  const max=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
  window.scrollTo(0,Math.min(320,max));
  window.__scrollBeforePersonSwitch=window.scrollY;
  const select=document.getElementById('personSelect');select.value=id;
  select.dispatchEvent(new Event('change',{bubbles:true}));
  return window.__scrollBeforePersonSwitch;
 },member2);
 assert.ok(scrollBefore>100,'Person-switch test must start from a real non-zero scroll position');
 await page.waitForFunction(()=>document.getElementById('personSelect').value==='11111111-1111-4111-8111-111111111112');
 await page.waitForTimeout(100);
 const scrollAfter=await page.evaluate(()=>({scrollY:window.scrollY,activeElement:document.activeElement?.id||'',expected:window.__scrollBeforePersonSwitch}));
 console.log('PERSON_SWITCH_SCROLL_DIAGNOSTIC',JSON.stringify({before:scrollBefore,...scrollAfter}));
 assert.ok(Math.abs(scrollAfter.scrollY-scrollBefore)<=2,`Person switch must retain scroll: before=${scrollBefore}, after=${scrollAfter.scrollY}, active=${scrollAfter.activeElement}`);
 const switchFocus=await page.evaluate(()=>document.activeElement?.id||'');
 assert.notEqual(switchFocus,'purpose','Changing person must not auto-focus the appointment name field');
 await page.waitForFunction(()=>document.getElementById('systemDraftOpen')?.textContent==='📂 คลังร่างนัดหมาย');
 assert.equal(await page.locator('#draftPromptDialog').evaluate(el=>el.open),false,
  'A person with no drafts must not receive a draft prompt');
 assert.equal(await page.locator('#purpose').inputValue(),'','A different person must never inherit prior patient data');
 await page.evaluate(id=>{
  const select=document.getElementById('personSelect');select.value=id;
  select.dispatchEvent(new Event('change',{bubbles:true}));
 },member);
 await page.waitForFunction(()=>document.getElementById('draftPromptDialog').open);
 assert.equal(await page.locator('#purpose').inputValue(),'ติดตามเบาหวาน','Switching back must restore the same-person unfinished form');
 assert.match(await page.locator('#draftPromptText').textContent(),/ผู้ป่วยทดสอบ.*2 รายการ/);
 await page.locator('#draftPromptDialog button').filter({hasText:'ดูคลังร่างทั้งหมด'}).click();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open);
 assert.equal(await page.locator('.phms-draft-list-open').count(),2);

 // The library supports a compact detail disclosure, opening, overwrite confirmation and deletion.
 await page.locator('.phms-draft-list-details summary').first().click();
 assert.match(await page.locator('.phms-draft-list-details').first().textContent(),/โรงพยาบาล:/);
 await page.locator('.phms-draft-list-open').filter({hasText:'ติดตามเบาหวาน'}).click();
 await page.waitForFunction(()=>document.getElementById('draftSaveStatus').textContent.includes('เปิดร่างแล้ว'));
 assert.equal(await page.locator('#purpose').inputValue(),'ติดตามเบาหวาน');
 assert.equal(await page.locator('#additionalNote').inputValue(),'ติดตามผลครั้งที่สอง');
 assert.equal(await page.locator('#personSelect').inputValue(),member);

 await page.locator('#purpose').fill('ข้อมูลใหม่ที่ยังไม่บันทึก');
 await page.locator('#systemDraftOpen').click();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open);
 await page.locator('.phms-draft-list-open').filter({hasText:'ติดตามเบาหวาน'}).click();
 await page.waitForFunction(()=>document.getElementById('draftOverwriteDialog').open);
 await page.locator('#draftOverwriteDialog button').filter({hasText:'ยกเลิก'}).click();
 assert.equal(await page.locator('#purpose').inputValue(),'ข้อมูลใหม่ที่ยังไม่บันทึก',
  'Cancel must preserve the currently entered form');

 await page.locator('#systemDraftOpen').click();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open);
 await page.locator('.phms-draft-list-open').filter({hasText:'ติดตามเบาหวาน'}).click();
 await page.waitForFunction(()=>document.getElementById('draftOverwriteDialog').open);
 await page.locator('#draftOverwriteDialog .phms-draft-accept').click();
 await page.waitForFunction(()=>document.getElementById('draftSaveStatus').textContent.includes('เปิดร่างแล้ว'));
 assert.equal(await page.locator('#purpose').inputValue(),'ติดตามเบาหวาน');

 await page.locator('#systemDraftOpen').click();
 await page.waitForFunction(()=>document.getElementById('draftLibraryDialog').open);
 await page.locator('.phms-draft-list-delete').first().click();
 await page.waitForFunction(()=>document.getElementById('draftDeleteDialog').open);
 await page.locator('#draftDeleteDialog .phms-draft-danger').click();
 await page.waitForFunction(()=>document.querySelectorAll('.phms-draft-list-item').length===1);
 assert.equal(drafts.size,1);
 assert.equal(await page.locator('#purpose').inputValue(),'ติดตามเบาหวาน',
  'Deleting a saved draft must not clear the current form');

 // Prompt is shown once for a person in the current page session.
 await page.evaluate(id=>{
  const select=document.getElementById('personSelect');select.value=id;
  select.dispatchEvent(new Event('change',{bubbles:true}));
 },member2);
 await page.waitForFunction(()=>document.getElementById('personSelect').value==='11111111-1111-4111-8111-111111111112');
 await page.evaluate(id=>{
  const select=document.getElementById('personSelect');select.value=id;
  select.dispatchEvent(new Event('change',{bubbles:true}));
 },member);
 await page.waitForFunction(()=>document.getElementById('systemDraftOpen')?.textContent.includes('(1)'));
 assert.equal(await page.locator('#draftPromptDialog').evaluate(el=>el.open),false,
  'The same person must not receive the same draft prompt repeatedly');
 assert.deepEqual(errors,[]);
 assert.ok(calls.includes('draft_list')&&calls.includes('draft_get')&&calls.includes('draft_save')&&calls.includes('draft_delete'));
 console.log('PHMS_DRAFT_UI_OK',JSON.stringify({layout,calls,draftCount:drafts.size,scriptErrors:errors}));
 await context.close();
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
