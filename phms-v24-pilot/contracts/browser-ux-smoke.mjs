import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

// Browser regression for the approved PHMS v2.4 UI: verifies that the real
// ES modules BOOT, not merely that GitHub Pages returns an HTML document.
// No real LINE account, medical record, Supabase write, or API key is used.
const root = process.cwd();
const mime = p => p.endsWith('.html') ? 'text/html; charset=utf-8' : p.endsWith('.mjs') ? 'text/javascript; charset=utf-8' : p.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/plain; charset=utf-8';
const server = createServer(async (req,res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const path = resolve(root, '.' + pathname);
    if(!path.startsWith(root + sep)) throw new Error('outside_repository');
    const body = await readFile(path);
    res.writeHead(200, {'Content-Type':mime(path),'Cache-Control':'no-store'});
    res.end(body);
  } catch {
    res.writeHead(404,{'Content-Type':'text/plain'});res.end('not found');
  }
});
await new Promise(ok => server.listen(0,'127.0.0.1',ok));
const port = server.address().port;
const base = 'http://127.0.0.1:'+port+'/phms-v24-pilot/prototype/index.html';
let browser;
const member='11111111-1111-4111-8111-111111111111';
const avatarUrl='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
async function setAppointmentMode(page,mode){
 const targetSimple=mode==='simple';
 const currentSimple=await page.locator('#editor').evaluate(el=>el.classList.contains('simple-ui'));
 if(currentSimple!==targetSimple){
  await page.locator('#phmsHeaderModeToggle').click();
  await page.waitForFunction(expected=>document.getElementById('editor').classList.contains('simple-ui')===expected,targetSimple);
 }
}
async function clickHeaderFont(page){
 const more=page.locator('#phmsHeaderMoreToggle');
 if(await more.count()&&await more.getAttribute('aria-expanded')!=='true')await more.click();
 await page.locator('#phmsFontToggle').click();
}
async function assertBilingualHeadingFlow(page){
 for(const width of [320,390,680]){
  await page.setViewportSize({width,height:844});
  const state=await page.evaluate(()=>{
   const heading=document.querySelector('#mainFlowTitle');
   const purpose=document.querySelector('#phmsPurposeQuickPickTitle');
   const person=document.querySelector('#personPicker label[for="personSelect"]');
   const buttons=[...document.querySelectorAll('#phmsPurposeQuickPick button')];
   const style=buttons[0]?getComputedStyle(buttons[0]):null;
   const title=buttons[0]?.querySelector('strong'),sub=buttons[0]?.querySelector('small');
   return {headingReference:heading?.dataset.phmsClinicalRef||'',purposeReference:purpose?.dataset.phmsClinicalRef||'',personReference:person?.dataset.phmsClinicalRef||'',
     count:buttons.length, border:style?.borderTopWidth,radius:style?.borderTopLeftRadius,minHeight:style?.minHeight,textAlign:style?.textAlign,
     mainFont:title?getComputedStyle(title).fontSize:'',subFont:sub?getComputedStyle(sub).fontSize:'',mainText:title?.textContent||'',
     iconDisplay:buttons[0]?.querySelector('.phms-purpose-quickpick-icon')?getComputedStyle(buttons[0].querySelector('.phms-purpose-quickpick-icon')).display:'',
     dividerWidth:buttons[0]?.querySelector('.phms-purpose-quickpick-icon')?getComputedStyle(buttons[0].querySelector('.phms-purpose-quickpick-icon')).borderRightWidth:'',
     flexDirection:style?.flexDirection};
  });
  assert.equal(state.headingReference,'');
  assert.equal(state.purposeReference,'');
  assert.equal(state.personReference,'');
  assert.equal(state.count,8);
  assert.ok(['1px','1.5px'].includes(state.border),'Fractional 1.5px CSS border may be pixel-snapped at DPR=1: '+state.border);
  assert.equal(state.radius,'13px');
  assert.equal(state.minHeight,'88px');
  assert.equal(state.textAlign,'left');
  assert.equal(state.flexDirection,'row');
  assert.equal(state.iconDisplay,'flex');
  assert.equal(state.dividerWidth,'1px');
  assert.equal(state.mainFont,'19px');
  assert.equal(state.subFont,'16px');
  assert.equal(state.mainText,'ติดตามอาการ');
 }
 await page.setViewportSize({width:390,height:844});
 console.log('BROWSER_APPOINTMENT_THAI_HEADERS_MEDICATION_CARD_PARITY_PASS');
}
async function assertLoadingSurface(page,category,changeState=false){
 const actual=await page.evaluate(({category,changeState})=>{
  const root=document.documentElement,previous=root.dataset.phmsAccess;
  const card=document.querySelector(category==='medication'?'#edit.panel':'#editor.unified-appointment-editor');
  const header=card?.querySelector(category==='medication'?'.phms-medication-header':'.phms-appointment-header');
  if(!card||!header)throw Error('loading card missing');
  function read(){const c=getComputedStyle(card),h=getComputedStyle(header);return {page:getComputedStyle(root).backgroundColor,body:getComputedStyle(document.body).backgroundColor,card:c.backgroundColor,header:h.backgroundColor,padding:c.paddingBottom,margin:h.marginBottom,seam:Math.round(card.getBoundingClientRect().bottom-header.getBoundingClientRect().bottom-parseFloat(c.borderBottomWidth))};}
  const originalPage=getComputedStyle(root).backgroundColor;const out={};try{if(changeState){for(const state of ['pending','blocked']){root.dataset.phmsAccess=state;out[state]=read();}}else{out[previous]=read();}}finally{if(changeState)root.dataset.phmsAccess=previous;}
  if(getComputedStyle(root).backgroundColor!==originalPage)throw Error("page canvas changed after access transition");
  return out;
 },{category,changeState});
 assert.ok(Object.keys(actual).length);
 for(const [state,result] of Object.entries(actual)){
  assert.ok(['pending','blocked'].includes(state));
  assert.equal(result.page,category==="medication"?"rgb(248, 245, 246)":"rgb(247, 246, 242)");
  assert.equal(result.body,result.page);
  assert.notEqual(result.page,result.header,category+" canvas must contrast with header");
  assert.equal(result.header,category==='medication'?'rgb(255, 244, 246)':'rgb(255, 248, 236)');
  assert.equal(result.card,result.header,category+' '+state+' must have one surface');
  assert.equal(result.padding,'0px');assert.equal(result.margin,'0px');
  assert.ok(Math.abs(result.seam)<=1,category+' '+state+' white seam: '+JSON.stringify(result));
 }
 console.log('BROWSER_LOADING_SURFACE_PASS',category,JSON.stringify(actual));
}
try {
 browser=await chromium.launch({headless:true});
 // Block the application modules: catch the frame before JS layout enhancement.
 for(const category of ['appointment','medication']){
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  const p=await ctx.newPage();
  await p.route('**/contracts/*.mjs',route=>route.abort());
  await p.route('**/sdk.js',route=>route.abort());
  await p.goto(base+'?view='+category,{waitUntil:'domcontentloaded'});
  const card=category==='appointment'?'#editor':'#medicationStartup';
  assert.equal(await p.locator(card).isVisible(),true);
  assert.equal(await p.locator(card+' h1').textContent(),category==='appointment'?'📅 เพิ่มนัดหมาย':'💊 เพิ่มข้อมูลยา');
  if(category==='appointment')assert.equal(await p.locator('#editor .phms-header-mode-switch').isVisible(),false,'Appointment must not show the duplicate long mode bar');
  else {assert.equal(await p.locator('#medicationStartup .startup-mode span').count(),2);assert.equal(await p.locator('#edit #mode').isVisible(),false,'Medication must not show the duplicate long mode bar');}
  assert.equal(await p.locator('#requiredLegend').isVisible(),false);
  assert.equal(await p.locator(category==='appointment'?'#medicationStartup':'#editor').isVisible(),false);
  await ctx.close();
 }
 console.log('BROWSER_FIRST_PAINT_HEADER_PASS');
 for(const scenario of ['line-selected','direct-unselected']){
  const context=await browser.newContext({viewport:{width:390,height:844},locale:'th-TH'});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror', e=>{errors.push(e.stack||e.message);console.log('BROWSER_PAGEERROR_STACK',e.stack||e.message)});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('https://buxvdlfrikpwdscdlcfd.supabase.co/storage/v1/object/sign/phms-person-photos/**',route=>route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="black"/></svg>'}));
  await page.route('https://static.line-scdn.net/liff/edge/2/sdk.js',route=>route.fulfill({
   status:200,contentType:'text/javascript',
   body:`window.liff={
    init:async()=>{},isLoggedIn:()=>true,isInClient:()=>true,
    getIDToken:()=> 'eyJhbGciOiJub25lIn0.eyJleHAiOjk5OTk5OTk5OTl9.synthetic-identity-token',
    login:()=>{},logout:()=>{},sendMessages:async()=>{}
   }`
  }));
  await page.route('**/functions/v1/phms-v24-appointment-read',async route=>{
   let data={};try{data=JSON.parse(route.request().postData()||'{}')}catch{}
   const body=data.action==='person_options'
    ?{ok:true,people:[{id:member,name:'ยายปุ',cardColor:'#aabbcc',avatarUrl}],activePersonId:member}
    :data.action==='provider_catalog'
      ?{ok:true,catalog:{
       organizations:[
        {id:'22222222-2222-4222-8222-222222222221',name:'โรงพยาบาลทดสอบ ก',display_name:'รพ.ทดสอบ ก'},
        {id:'22222222-2222-4222-8222-222222222222',name:'โรงพยาบาลทดสอบ ข',display_name:'รพ.ทดสอบ ข'}],
       units:[
        {id:'33333333-3333-4333-8333-333333333331',organization_id:'22222222-2222-4222-8222-222222222221',name:'อายุรกรรม',location_detail:'อาคาร A ชั้น 2 ช่องยื่นใบนัด',is_verified:true},
        {id:'33333333-3333-4333-8333-333333333332',organization_id:'22222222-2222-4222-8222-222222222222',name:'กระดูกและข้อ',location_detail:'',is_verified:false}
       ],clinicians:[],
       personHospitalHns:[
        {organizationId:'22222222-2222-4222-8222-222222222221',value:'HN-TEST-A',verified:true},
        {organizationId:'22222222-2222-4222-8222-222222222222',value:'HN-TEST-B',verified:false}
       ]}}
      :data.action==='reschedule_contact'
      ?{ok:true,contact:{verified:true,source:'service_unit_reschedule',phone:'02-123-4567 ต่อ 1234\\n081-234-5678',hours:'วันราชการ',instructions:'แจ้ง HN ก่อนเลื่อนนัด',minNoticeMinutes:4320}}
      :data.action==='appointment_sources'
      ?{ok:true,appointments:[
       {id:'44444444-4444-4444-8444-444444444443',title:'ติดตามอายุรกรรม',hospital_name:'รพ.ทดสอบ ก',department_name:'อายุรกรรม',organization_id:'22222222-2222-4222-8222-222222222221',service_unit_id:'33333333-3333-4333-8333-333333333331',location_detail:'อาคาร A จุดเดิม',created_at:'2026-11-01T00:00:00Z'},
       {id:'44444444-4444-4444-8444-444444444444',title:'ตรวจตามนัด',hospital_name:'รพ.ทดสอบ ข',department_name:'กระดูกและข้อ',organization_id:'22222222-2222-4222-8222-222222222222',service_unit_id:'33333333-3333-4333-8333-333333333332',location_detail:'อาคาร B ชั้น 1 จุดบริการเดิม',created_at:'2026-10-01T00:00:00Z'}
      ]}
      :{ok:true,items:[]};
   await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
  });
  const appointmentWrites=[];
  await page.route('**/functions/v1/phms-v24-appointment-confirm',async route=>{
   let data={};try{data=JSON.parse(route.request().postData()||'{}')}catch{}
   if(data.draft||data.action==='appointment_photo_put')appointmentWrites.push(data);
   const body=data.action==='capabilities'?{ok:true,canSave:true}:data.action==='draft_list'?{ok:true,drafts:[]}:data.action==='appointment_photo_put'?{ok:true,documentId:'77777777-7777-4777-8777-777777777777'}:data.draft?{ok:true,appointmentId:'66666666-6666-4666-8666-666666666666'}:{ok:true};
   await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
  });
  let familyContactRecord=null;
  const familyContactWrites=[];
  await page.route('**/functions/v1/phms-v24-family-reschedule-contact',async route=>{
   let data={};try{data=JSON.parse(route.request().postData()||'{}')}catch{}
   if(data.action==='put'){
    familyContactRecord=data.contact;familyContactWrites.push(data);
   }
   await route.fulfill({status:200,contentType:'application/json',
    headers:{'Access-Control-Allow-Origin':'*'},
    body:JSON.stringify({ok:true,contact:familyContactRecord,canWrite:true,scope:'family_only'})});
  });
  const journeyActions=[];
  let photoSerial=40;
  await page.route('**/functions/v1/phms-v24-journey-guide',async route=>{
   let data={};try{data=JSON.parse(route.request().postData()||'{}')}catch{}
   journeyActions.push(data);
   const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
   const body=data.action==='template_get'
    ?{ok:true,template:null,canSaveTemplate:scenario==='line-selected'}
    :data.action==='template_save'
    ?{ok:true,id:id(1),version:1}
    :data.action==='photo_put'
    ?{ok:true,id:id(++photoSerial)}
    :{ok:true};
   await route.fulfill({status:200,contentType:'application/json',
    headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
  });
  // An older versioned test URL must forward to live HTML, not freeze an outdated UI.
  const aliasUrl=base.replace('/index.html','/index-photo-equal-20261110.html');
  const versioned=await page.request.get(aliasUrl);
  assert.equal(versioned.status(),200,'Compatibility URL must exist');
  const aliasHtml=await versioned.text();
  assert.ok(aliasHtml.includes('name="phms-forward-to-canonical" content="index.html"'),'Old test link must forward to the canonical form');
  assert.ok(aliasHtml.includes("canonical.search=window.location.search"),'Forwarding must preserve LINE person context');
  assert.ok(aliasHtml.includes("window.location.replace(canonical.href)"),'Old test link must not serve a stale copy');
  const url=base+(scenario==='line-selected'?'?member='+member:'');
  await page.goto(url,{waitUntil:'load'});
  await page.waitForTimeout(1400);
  await assertBilingualHeadingFlow(page);
  await page.waitForSelector('#phmsHeaderModeToggle',{timeout:8000});
  await page.waitForSelector('#phmsFamilyStepper',{timeout:8000});
  assert.equal(await page.locator('#phmsFamilyStepper button.phms-family-stepper-step').count(),4);
  assert.equal(await page.locator('#phmsFamilyStepper .phms-family-stepper-actions').count(),0);
  assert.equal(await page.locator('#phmsWizardFooter .phms-family-stepper-actions > button').count(),2);
  assert.equal(await page.locator('#phmsWizardDraftSave').count(),0,'Remove the duplicate bottom save draft');
  const footerButtons=await page.locator('#phmsWizardFooter .phms-family-stepper-actions>button').evaluateAll(els=>els.map(el=>({w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height),f:getComputedStyle(el).fontSize})));
  assert.equal(footerButtons.length,2);
  assert.equal(footerButtons[0].w,footerButtons[1].w,'Footer buttons must have equal width');
  assert.equal(footerButtons[0].h,56);assert.equal(footerButtons[1].h,56);
  assert.equal(footerButtons[0].f,footerButtons[1].f,'Navigation font sizes must match');
  assert.ok([18,19].includes(Number.parseFloat(footerButtons[0].f)),'Footer font must remain large and readable');
  assert.equal(await page.locator('.phms-family-stepper-status').count(),0,'Cluttered step status must be removed');
  assert.equal(await page.locator('#editor').getAttribute('data-phms-wizard-step'),'1');
  assert.equal(await page.locator('#appointmentFlow').isVisible(),false,'Step 1 must hide the other real pages');
  await page.locator('#phmsWizardFooter .phms-family-stepper-next').click();
  assert.equal(await page.locator('#editor').getAttribute('data-phms-wizard-step'),'2');
  await page.locator('#phmsWizardFooter .phms-family-stepper-previous').click();
  await page.locator('#phmsFamilyStepper button[data-phms-step="4"]').click();
  assert.equal(await page.locator('#editor').getAttribute('data-phms-wizard-step'),'4','No required-field validation may block page navigation');
  assert.equal(await page.locator('#confirmation').isVisible(),false,'Incomplete appointment cannot display final save confirmation');
  await page.locator('#phmsFamilyStepper button[data-phms-step="1"]').click();
  assert.equal(await page.locator('#editor').getAttribute('data-phms-wizard-step'),'1');
  // Separate wizard UI checks from legacy underlying-data regression. The old
  // tests below intentionally inspect all original fields, without changing
  // how real user sessions display one screen at a time.
  await page.evaluate(()=>{const e=document.getElementById('editor');e.removeAttribute('data-phms-wizard-step');document.getElementById('phmsWizardReview').hidden=true;});
  const state=await page.evaluate(()=>{
   const id=n=>document.getElementById(n);
   const visible=n=>{const el=id(n);return !!el&&getComputedStyle(el).display!=='none'&&el.getClientRects().length>0};
   return {
    header:id('appointmentHeaderPerson')?.textContent,
    selected:id('personSelect')?.value,
    pickerVisible:visible('personPicker'),
    flowVisible:visible('appointmentFlow'),
    scenarioVisible:visible('scenarioFlow'),
    cards:document.querySelectorAll('#scenarioFlow .scenario-option').length,
    modeBarVisible:(()=>{const el=document.querySelector('.phms-header-mode-switch');return !!el&&getComputedStyle(el).display!=='none'&&el.getClientRects().length>0;})(),
    headerModeButtonVisible:(()=>{const el=document.querySelector('#phmsHeaderModeToggle');return !!el&&getComputedStyle(el).display!=='none'&&el.getClientRects().length>0;})(),
    simpleMode: id('editor')?.classList.contains('simple-ui'),
    originalModeSelectVisible:visible('detail')&&!id('detail')?.classList.contains('visually-hidden-form'),
    rawOldHeaderVisible:!!document.querySelector('#editor>h2')&&!document.querySelector('#editor>h2').classList.contains('visually-hidden'),
    saveDisabled:id('save')?.disabled===true,
    bodyText:document.body.textContent.slice(0,250)
   };
  });
  const purposeCard=await page.locator('#phmsPurposeQuickPick button').first().evaluate(el=>{
   const s=getComputedStyle(el);return {count:document.querySelectorAll('#phmsPurposeQuickPick button').length,
    borderWidth:s.borderTopWidth,borderColor:s.borderTopColor,borderStyle:s.borderTopStyle,
    radius:s.borderTopLeftRadius,background:s.backgroundColor,minHeight:s.minHeight};
  });
  assert.equal(purposeCard.count,8,'All eight appointment-purpose shortcuts include health check-up');
  assert.ok(['1px','1.5px'].includes(purposeCard.borderWidth),'Purpose cards must use the Hospital Order border thickness');
  assert.equal(purposeCard.borderColor,'rgb(197, 138, 85)');
  assert.equal(purposeCard.borderStyle,'solid');
  assert.equal(purposeCard.radius,'13px');
  assert.equal(purposeCard.background,'rgb(255, 250, 244)');
  assert.equal(purposeCard.minHeight,'88px');
  const initialSimple=await page.locator('#editor').evaluate(el=>el.classList.contains('simple-ui'));
  await page.locator('#phmsHeaderModeToggle').click();
  await page.waitForFunction(()=>!document.getElementById('editor').classList.contains('simple-ui'));
  await page.locator('#phmsHeaderModeToggle').click();
  await page.waitForFunction(expected=>document.getElementById('editor').classList.contains('simple-ui')===expected,initialSimple);
  const avatarSelector=scenario==='line-selected'?'#appointmentHeaderPerson .phms-person-avatar img':'#personPicker .phms-person-avatar img';
  await page.waitForFunction(selector=>{const img=document.querySelector(selector);return img?.complete&&img.naturalWidth>0;},avatarSelector,{timeout:8000});
  await assertLoadingSurface(page,'appointment',true);
  console.log('BROWSER_APPOINTMENT_AVATAR_PASS',scenario);
  console.log('BROWSER_UI_SMOKE',scenario,JSON.stringify({...state,errors}));
  assert.equal(errors.length,0,'Browser JS errors indicate the OLD bare HTML will show');
  assert.equal(state.flowVisible,true,'Approved dynamic appointment flow missing');
  assert.equal(state.cards,3,'Approved three appointment type cards missing');
  assert.equal(state.modeBarVisible,false,'Duplicate long simple/detailed bar must be hidden');
  assert.equal(await page.locator('#editor .phms-appointment-header .phms-header-person-mode-row').count(),0,'Hidden mode wrapper must not reserve header space');
  assert.equal(state.headerModeButtonVisible,true,'Top-right mode toggle must remain available');
  assert.equal(state.originalModeSelectVisible,false,'Legacy plain mode dropdown visible');
  assert.equal(state.rawOldHeaderVisible,false,'Legacy static details heading visible');
  assert.equal(state.saveDisabled,scenario==='direct-unselected','Save must remain disabled until an authorized person is selected');
  if(scenario==='line-selected'){
   assert.equal(state.selected,member,'Deep link was not preselected');
   assert.equal(state.header,'👤 เพิ่มนัดให้: ยายปุ','Header person must match authorized selection');
   assert.equal(state.pickerVisible,false,'Do not show repeated person selection from LINE');
   assert.equal(state.scenarioVisible,true,'Appointment type choices should be visible');
  } else {
   // The fresh direct entry still requires choosing a person.
   assert.equal(state.pickerVisible,true);
   assert.equal(state.header,'กรุณาเลือกบุคคล');
   // Compare actual geometry of two authorized, unselected forms, not screenshots
   // with different viewport sizes, banners or account preferences.
   const layoutPage=await context.newPage();
   await layoutPage.route('https://static.line-scdn.net/liff/edge/2/sdk.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:"window.liff={init:async()=>{},isLoggedIn:()=>true,getIDToken:()=> 'eyJhbGciOiJub25lIn0.eyJleHAiOjk5OTk5OTk5OTl9.synthetic-layout-token',isInClient:()=>true}"}));
   await layoutPage.route('**/functions/v1/phms-v24-medication-read',route=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:true,people:[{id:member,name:'ยายปุ'}]})}));
   await layoutPage.goto(base.replace('/prototype/index.html','/medication/index.html'),{waitUntil:'load'});
   await layoutPage.waitForFunction(()=>document.documentElement.dataset.phmsAccess==='ready');
   await layoutPage.evaluate(()=>{const e=document.getElementById('edit');e.removeAttribute('data-phms-wizard-step');document.getElementById('phmsWizardReview').hidden=true;});
   const layoutMetrics=(p,isMed)=>p.evaluate(m=>{
    const q=s=>document.querySelector(s),rect=e=>e.getBoundingClientRect();
    const h=q(m?'.phms-medication-header':'.phms-appointment-header'),l=q('#requiredLegend');
    const title=q(m?'#personArea .phms-person-heading':'#personPicker label[for="personSelect"]');
    const grid=q(m?'#medPersonCards':'#personSelectionCard'),card=grid.querySelector('button');
    const props=(e,keys)=>Object.fromEntries(keys.map(k=>[k,getComputedStyle(e)[k]]));
    const relative=(start,end)=>Math.round(rect(end).top-rect(start).bottom);
    return {headerGap:relative(h,l),legendGap:relative(l,title),headingGap:relative(title,grid),
      gridGap:getComputedStyle(grid).gap,cardHeight:Math.round(rect(card).height),
      heading:props(title,['fontFamily','fontSize','fontWeight','lineHeight','paddingTop','paddingLeft','borderRadius']),
      choice:props(card,['fontFamily','fontSize','fontWeight','lineHeight','borderRadius','paddingTop','paddingLeft'])};
   },isMed);
   for(const width of [360,390,680]){
    await page.setViewportSize({width,height:844});await layoutPage.setViewportSize({width,height:844});
    for(const size of ['normal','large']){
     for(const p of [page,layoutPage])if(await p.locator('html').getAttribute('data-phms-type')!==size)await clickHeaderFont(p);
     const actual=await layoutMetrics(page,false),other=await layoutMetrics(layoutPage,true);
     console.log('SHARED_FORM_METRICS',width,size,JSON.stringify({appointment:actual,medication:other}));
     assert.deepEqual(actual,other,'Shared form geometry must match at '+width+'px '+size);
     // Measure the actual rendered form border, not an isolated card fixture.
     const bottomMetrics=(p,med)=>p.evaluate(m=>{
      const panel=document.querySelector(m?'#edit':'#editor');
      const footer=panel.querySelector('#phmsWizardFooter');
      // Legacy baseline measurement excludes the new footer, which has its
      // own independent visibility and button-placement assertions.
      footer?.style.setProperty('display','none','important');
      const grid=panel.querySelector(m?'.kind-cards':'.scenario-grid');
      const end=Math.max(...Array.from(grid.children).map(c=>c.getBoundingClientRect().bottom));
      const gap=panel.getBoundingClientRect().bottom-end;
      const tail=Array.from(panel.children).filter(e=>getComputedStyle(e).display!=='none'&&getComputedStyle(e).position!=='absolute'&&e.getBoundingClientRect().bottom>=end).map(e=>({id:e.id,tag:e.tagName,height:e.getBoundingClientRect().height,margin:getComputedStyle(e).margin,padding:getComputedStyle(e).padding}));
      footer?.style.removeProperty('display');
      return {gap:Math.round(gap*100)/100,tail};
     },med);
     const apptBottom=await bottomMetrics(page,false),medBottom=await bottomMetrics(layoutPage,true);
     console.log('REAL_CHOICE_BOTTOM_GAP',width,size,JSON.stringify({appointment:apptBottom,medication:medBottom}));
     assert.ok(Math.abs(apptBottom.gap-medBottom.gap)<=1,'Bottom edge gap must match medication at '+width+'px '+size+'; appointment='+apptBottom.gap+' medication='+medBottom.gap);

     assert.equal(actual.headerGap,14);assert.equal(actual.legendGap,12);assert.equal(actual.headingGap,12);assert.equal(actual.gridGap,'8px');
    }
   }
   // Direct person selection: exercise the real user action, not only the unselected form.
   await page.locator('#personSelectionCard .phms-person-member').first().click();
   await layoutPage.locator('#medPersonCards .phms-person-member').first().click();
   await page.waitForFunction(()=>document.getElementById('personSelect').value&& !document.getElementById('relatedAppointmentBox').hidden);
   await layoutPage.waitForFunction(()=>document.getElementById('person').value && !document.querySelector('.kind-cards button').disabled);
   const selectedBottom=(p,med)=>p.evaluate(m=>{
    const panel=document.querySelector(m?'#edit':'#editor');
    const footer=panel.querySelector('#phmsWizardFooter');
    footer?.style.setProperty('display','none','important');
    const grid=panel.querySelector(m?'.kind-cards':'.scenario-grid');
    const disclosure=m?null:document.getElementById('relatedAppointmentBox');
    const visible=!!disclosure&&!disclosure.hidden&&getComputedStyle(disclosure).display!=='none';
    const last=visible?disclosure:grid;
    const gap=Math.round((panel.getBoundingClientRect().bottom-last.getBoundingClientRect().bottom)*100)/100;
    footer?.style.removeProperty('display');
    return {gap,related:visible,enabled:!grid.querySelector('button').disabled,pressed:!!grid.querySelector('button[aria-pressed="true"]')};
   },med);
   for(const width of [360,390,680]){
    await page.setViewportSize({width,height:844});await layoutPage.setViewportSize({width,height:844});
    for(const size of ['normal','large']){
     for(const p of [page,layoutPage])if(await p.locator('html').getAttribute('data-phms-type')!==size)await clickHeaderFont(p);
     const appt=await selectedBottom(page,false),med=await selectedBottom(layoutPage,true);
     console.log('SELECTED_CHOICE_BOTTOM_GAP',width,size,JSON.stringify({appt,med}));
     assert.equal(appt.related,true,'Existing appointment disclosure must stay visible');
     assert.equal(appt.enabled,true);assert.equal(med.enabled,true);
     assert.equal(appt.pressed,false);assert.equal(med.pressed,false);
     assert.ok(Math.abs(appt.gap-med.gap)<=1,'Selected-person last-visible-element clearance must match medication: '+JSON.stringify({appt,med}));
    }
   }
   // Check no related records through the actual read route, with selected person retained.
   const noRelatedRoute=async route=>{
    let data={};try{data=JSON.parse(route.request().postData()||'{}')}catch{}
    if(data.action!=='appointment_sources')return route.fallback();
    await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:true,appointments:[]})});
   };
   await page.route('**/functions/v1/phms-v24-appointment-read',noRelatedRoute);
   await page.goto(base+'?member='+member,{waitUntil:'load'});
   await page.waitForFunction(()=>document.documentElement.dataset.phmsAccess==='ready'&&document.getElementById('personSelect').value);
   await page.waitForFunction(()=>document.getElementById('relatedAppointmentBox').hidden);
   await page.evaluate(()=>{document.getElementById('editor').removeAttribute('data-phms-wizard-step');document.getElementById('phmsWizardReview').hidden=true;});
   const noRelated=await selectedBottom(page,false),medSelected=await selectedBottom(layoutPage,true);
   console.log('SELECTED_NO_RELATED_BOTTOM_GAP',JSON.stringify({noRelated,medSelected}));
   assert.equal(noRelated.related,false);assert.equal(noRelated.enabled,true);
   assert.ok(Math.abs(noRelated.gap-medSelected.gap)<=1);
   await page.unroute('**/functions/v1/phms-v24-appointment-read',noRelatedRoute);
   await page.goto(base,{waitUntil:'load'});
   await page.waitForFunction(()=>document.documentElement.dataset.phmsAccess==='ready');
   await page.setViewportSize({width:390,height:844});await layoutPage.close();
   console.log('BROWSER_SHARED_FORM_LAYOUT_PARITY_PASS');

  }
  // Three equal header actions; font, draft library, and reset live inside More.
   const fontToggle=page.locator('#phmsFontToggle');
   const moreToggle=page.locator('#phmsHeaderMoreToggle');
   const fontSnapshot=async()=>{
    if(await moreToggle.getAttribute('aria-expanded')!=='true')await moreToggle.click();
    return fontToggle.evaluate(el=>{
     const style=getComputedStyle(el),rect=el.getBoundingClientRect();
     const version=document.getElementById('phmsUiVersion').getBoundingClientRect();
     const folder=document.getElementById('systemDraftOpen').getBoundingClientRect();
     const save=document.getElementById('systemDraftSave').getBoundingClientRect();
     const mode=document.getElementById('phmsHeaderModeToggle').getBoundingClientRect();
     const more=document.getElementById('phmsHeaderMoreToggle').getBoundingClientRect();
     const menu=document.getElementById('phmsHeaderMoreMenu');
     const size=r=>[Math.round(r.width),Math.round(r.height)];
     return {pressed:el.getAttribute('aria-pressed'),height:Math.round(rect.height),width:Math.round(rect.width),border:style.borderTopWidth,radius:style.borderTopLeftRadius,
      versionRight:version.right,versionBottom:version.bottom,versionTag:document.getElementById('phmsUiVersion').tagName,
      versionBg:getComputedStyle(document.getElementById('phmsUiVersion')).backgroundColor,versionBorder:getComputedStyle(document.getElementById('phmsUiVersion')).borderTopWidth,
      moreRight:more.right,moreTop:more.top,saveRight:save.right,folderWidth:Math.round(folder.width),folderHeight:Math.round(folder.height),folderRadius:getComputedStyle(document.getElementById('systemDraftOpen')).borderTopLeftRadius,
      saveSize:size(save),modeSize:size(mode),moreSize:size(more),menuOpen:!menu.hidden,
      headerOrder:[...document.querySelector('.phms-header-action-buttons').children].map(node=>node.classList.contains('phms-header-more-wrap')?'more':node.id),
      fontLabel:el.querySelector('.phms-header-menu-text')?.textContent,draftLabel:document.querySelector('#systemDraftOpen .phms-header-menu-text')?.textContent,resetLabel:document.querySelector('#resetAppointmentDraft .phms-header-menu-text')?.textContent,
      menuHasFont:menu.contains(el),menuHasDraft:menu.contains(document.getElementById('draftOpenArea')),menuHasReset:menu.contains(document.getElementById('resetAppointmentDraft'))};
    });
   };
   const initialFont=await fontSnapshot();
   for(let i=0;i<2;i++){
    const current=await fontSnapshot();
    assert.equal(current.menuOpen,true);
    assert.equal(current.height,44,'Font menu item keeps a 44px touch target');
    assert.ok(current.width>=180&&Math.abs(current.width-current.folderWidth)<1,'Font and draft controls are full-width menu rows');
    assert.equal(current.border,'1px');assert.equal(current.radius,'10px');
    assert.equal(current.versionTag,'SPAN');
    assert.equal(current.versionBg,'rgba(0, 0, 0, 0)');assert.equal(current.versionBorder,'0px');
    assert.ok(current.versionBottom<=current.moreTop,'Version label sits above the header action row');
    assert.ok(Math.abs(current.versionRight-current.saveRight)<1,'Version label aligns with the right edge of the three-button row');
    assert.deepEqual(current.headerOrder,['more','phmsHeaderModeToggle','systemDraftSave'],'Header order is More, mode, save');
    assert.equal(current.fontLabel,'ฟอนต์');assert.equal(current.draftLabel,'คลังร่าง');assert.equal(current.resetLabel,'รีเซต');
    assert.deepEqual(current.saveSize,[44,44]);assert.deepEqual(current.modeSize,[44,44]);assert.deepEqual(current.moreSize,[44,44]);
    assert.ok(current.folderWidth>=180);assert.equal(current.folderHeight,44);
    assert.equal(current.folderRadius,'10px');
    assert.equal(current.menuHasFont,true);assert.equal(current.menuHasDraft,true);assert.equal(current.menuHasReset,true);
    await fontToggle.click();
   }
   assert.equal((await fontSnapshot()).pressed,initialFont.pressed,'Restore initial font size');
   await moreToggle.click();
   console.log('BROWSER_APPOINTMENT_HEADER_ACTIONS_PASS');
  // Compare actual header metrics against the canonical medication form.
  if(scenario==='line-selected'){
   const medPage=await context.newPage();
   await medPage.route('https://static.line-scdn.net/liff/edge/2/sdk.js',route=>route.fulfill({
    status:200,contentType:'text/javascript',body:'window.liff={init:async()=>{},isLoggedIn:()=>false,getIDToken:()=>null}'
   }));
   await medPage.goto(base.replace('/prototype/index.html','/medication/index.html')+'?preview=1',{waitUntil:'load'});
   const headerMetrics=async (p,med)=>p.evaluate(isMed=>{
    const h=document.querySelector(isMed?'.phms-medication-header':'.phms-appointment-header');
    const box=h.closest(isMed?'#edit':'#editor'),top=h.querySelector(isMed?'.header-top':'.phms-appointment-header-top');
    const title=h.querySelector('h1'),person=h.querySelector(isMed?'#headerPerson':'#appointmentHeaderPerson');
    const button=h.querySelector('#phmsHeaderModeToggle'); // Single visible mode control in both forms.
    const props=(el,keys)=>Object.fromEntries(keys.map(k=>[k,getComputedStyle(el)[k]]));
    return {corner:props(box,['borderTopLeftRadius','borderTopRightRadius','borderTopWidth']),/* Absolute page position depends on the external LINE status panel; compare component geometry only. */padding:props(h,['paddingTop','paddingRight','paddingBottom','paddingLeft','marginBottom']),
     top:props(top,['gap','alignItems']),title:props(title,['fontSize','fontWeight','fontFamily','lineHeight']),
     person:props(person,['fontSize','fontWeight','fontFamily','lineHeight']),
     mode:props(button,['height','fontSize','fontWeight','fontFamily','lineHeight']),
     metadata:props(h.querySelector('.phms-header-actions'),['width','flexDirection','alignItems']),
     actionButtons:props(h.querySelector('.phms-header-action-buttons'),['width','gap','flexDirection'])};
   },med);
   for(const width of [390,360,680]){
    await page.setViewportSize({width,height:844});await medPage.setViewportSize({width,height:844});
    for(const size of ['large','normal']){
     for(const p of [page,medPage]){if(await p.locator('html').getAttribute('data-phms-type')!==size)await clickHeaderFont(p);}
     const appointmentMetrics=await headerMetrics(page,false),medicationMetrics=await headerMetrics(medPage,true);
     // The appointment form keeps three header actions; medication preview can
     // hide its save action until it has an authorized person. Compare geometry
     // of shared controls, not conditional action-row total width.
     delete appointmentMetrics.metadata.width;delete medicationMetrics.metadata.width;
     delete appointmentMetrics.actionButtons.width;delete medicationMetrics.actionButtons.width;
     assert.deepEqual(appointmentMetrics,medicationMetrics,'Shared visible header typography and control metrics must match at '+width+'px '+size);
     const legend=async p=>p.locator('#requiredLegend').evaluate(el=>{
      const c=getComputedStyle(el),star=getComputedStyle(el.firstElementChild),word=getComputedStyle(el.lastElementChild);
      return {text:el.textContent.trim(),font:c.fontSize,weight:c.fontWeight,color:c.color,line:c.lineHeight,margin:c.marginBottom,
       starSize:star.fontSize,starWeight:star.fontWeight,wordSize:word.fontSize,wordWeight:word.fontWeight};
     });
     const actual=await legend(page);
     assert.deepEqual(actual,await legend(medPage),'Required legend must match across forms');
     const expected=size==='large'?'18px':'16px';
     assert.equal(actual.font,expected);assert.equal(actual.starSize,expected);assert.equal(actual.wordSize,expected);
     assert.equal(actual.weight,'700');assert.equal(actual.color,'rgb(180, 35, 24)');assert.equal(actual.margin,'12px');

    }
   }
   await page.setViewportSize({width:390,height:844});await medPage.setViewportSize({width:390,height:844});
   const readDraftModal=async(p,id)=>p.evaluate(id=>{
    const dialog=document.getElementById(id);if(!dialog.open)dialog.showModal();
    const rect=dialog.getBoundingClientRect(),style=getComputedStyle(dialog);
    return {width:Math.round(rect.width*100)/100,height:Math.round(rect.height*100)/100,minHeight:style.minHeight,maxHeight:style.maxHeight,radius:style.borderTopLeftRadius,padding:style.padding,background:style.backgroundColor,border:style.borderTopColor,color:style.color};
   },id);
   const appointmentDraftModal=await readDraftModal(page,'draftLibraryDialog');
   const medicationDraftModal=await readDraftModal(medPage,'medDraftDialog');
   assert.equal(appointmentDraftModal.width,medicationDraftModal.width,'Draft libraries must have the same rendered width');
   assert.equal(appointmentDraftModal.height,medicationDraftModal.height,'Draft libraries must have the same rendered height');
   for(const key of ['minHeight','maxHeight','radius','padding','background','border','color'])assert.equal(appointmentDraftModal[key],medicationDraftModal[key],'Draft library '+key+' must match');
   assert.equal(appointmentDraftModal.background,'rgb(255, 249, 250)','Both draft libraries use the medication base surface');
   await page.evaluate(()=>document.getElementById('draftLibraryDialog').close());
   await medPage.evaluate(()=>document.getElementById('medDraftDialog').close());
   console.log('BROWSER_DRAFT_LIBRARY_GEOMETRY_PARITY_PASS');
   await page.setViewportSize({width:390,height:844});
   if(await page.locator('html').getAttribute('data-phms-type')!=='large')await clickHeaderFont(page);
   // Isolate form settings and account settings without production credentials.
   const prefToken=(subject)=>'test.'+Buffer.from(JSON.stringify({aud:'2011619364',sub:subject})).toString('base64url')+'.test';
   const accountA=prefToken('U'+'a'.repeat(32)),accountB=prefToken('U'+'b'.repeat(32));
   const account=async (p,token)=>p.evaluate(token=>window.phmsSetTypographyAccount(token),token);
   const font=async p=>p.locator('html').getAttribute('data-phms-type');
   await account(page,accountA);await account(medPage,accountA);
   assert.equal(await font(page),'large');assert.equal(await font(medPage),'large');
   await clickHeaderFont(medPage);
   assert.equal(await font(medPage),'normal');assert.equal(await font(page),'large','Medication must not alter appointment');
   await account(medPage,accountB);assert.equal(await font(medPage),'large','New account must default to large');
   await account(medPage,accountA);assert.equal(await font(medPage),'normal','Account A preference must persist');
   await clickHeaderFont(page);
   await clickHeaderFont(medPage);
   assert.equal(await font(page),'normal');assert.equal(await font(medPage),'large','Appointment must not follow medication');
   await account(page,accountB);assert.equal(await font(page),'large');
   await account(page,accountA);assert.equal(await font(page),'normal');
   await clickHeaderFont(page);
   await medPage.close();
   console.log('BROWSER_INDEPENDENT_UI_PREFERENCES_PASS');
   console.log('BROWSER_SHARED_HEADER_PARITY_PASS');
  }
  // Default preparation items belong to every NEW appointment, not to the UI
  // render cycle. Verify edit/delete survive mode/scenario switches.
  const checklistValues=()=>page.locator('#prepItems .checklist-row textarea[aria-label^="แก้ไขรายการ"]').evaluateAll(rows=>rows.map(x=>x.value));
  assert.deepEqual(await checklistValues(),[
   '🪪 บัตรประชาชน',
   '📅 ใบนัด (ตรวจสอบวันเวลาอีกครั้ง)'
  ],'Two Thai preparation defaults must be present on first load');
  assert.equal(await page.locator('#prepItems .checklist-row input[type="checkbox"]:checked').count(),0,'Initial items must be pending, not completed');
  if(scenario==='line-selected'){
   const typeCard=page.locator('#scenarioFlow .scenario-option[data-scenario="booked"]');
   await typeCard.click();
   let emptyTypeDialogs=0;const emptyTypeHandler=d=>{emptyTypeDialogs++;void d.dismiss();};
   page.on('dialog',emptyTypeHandler);await typeCard.click();page.off('dialog',emptyTypeHandler);
   assert.equal(emptyTypeDialogs,0,'Empty appointment category must not prompt');
   assert.equal(await typeCard.getAttribute('aria-pressed'),'false');
   assert.equal(await page.locator('#mainFlow').isVisible(),false);
   await typeCard.click();
   assert.equal(await typeCard.getAttribute('aria-pressed'),'true');
   const walkCard=page.locator('#scenarioFlow .scenario-option[data-scenario="walk_in"]');
   await page.locator('#time').evaluate(node=>{node.value='09:00';node.dispatchEvent(new Event('input',{bubbles:true}));});
   page.once('dialog',d=>d.dismiss());await walkCard.click();
   assert.equal(await typeCard.getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#time').inputValue(),'09:00');
   page.once('dialog',d=>d.accept());await walkCard.click();
   assert.equal(await walkCard.getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#time').inputValue(),'');
   await typeCard.click();
   console.log('APPOINTMENT_EMPTY_AND_DIRTY_CHOICE_PASS');
   await setAppointmentMode(page,'full');
   // One elder-first question tracks a history count in Detailed mode, not current booking lifecycle.
   assert.equal(await page.locator('#appointmentOriginCards .phms-state-card').count(),2);
   assert.equal(await page.locator('#appointmentLifecycleCards').count(),0,'Do not show four misleading lifecycle buttons');
   assert.equal(await page.locator('#reschedulePhase').count(),0,'Contact progress should not duplicate appointment history');
   assert.ok(await page.locator('#appointmentHistoryDisclosure').isVisible());
   await page.locator('#appointmentHistoryDisclosure > summary').click();
   assert.ok(await page.locator('#appointmentStateBox').isVisible());
   assert.equal(await page.locator('#appointmentOrigin').inputValue(),'new');
   assert.equal(await page.locator('#appointmentRescheduleCountArea').isVisible(),false);
   await page.locator('#appointmentOriginCards [data-choice="rescheduled"]').click();
   assert.equal(await page.locator('#appointmentOrigin').inputValue(),'rescheduled');
   assert.ok(await page.locator('#appointmentRescheduleCountArea').isVisible());
   assert.equal(await page.locator('#appointmentRescheduleCountText').textContent(),'1 ครั้ง');
   await page.locator('#appointmentReschedulePlus').click();
   await page.locator('#appointmentReschedulePlus').click();
   assert.equal(await page.locator('#appointmentRescheduleCountText').textContent(),'3 ครั้ง');
   await page.locator('#appointmentRescheduleMinus').click();
   assert.equal(await page.locator('#appointmentRescheduleCount').inputValue(),'2');
   assert.match(await page.locator('#appointmentStateNote').textContent(),/ไม่ได้สั่งเลื่อนนัด/);
   await page.locator('#appointmentOriginCards [data-choice="new"]').click();
   assert.equal(await page.locator('#appointmentRescheduleCountArea').isVisible(),false);
   await page.locator('#appointmentOriginCards [data-choice="rescheduled"]').click();
   assert.equal(await page.locator('#appointmentRescheduleCountText').textContent(),'2 ครั้ง','History count persists when toggled within one form');
   await page.locator('#appointmentOriginCards [data-choice="new"]').click();

   // The arrival selector has exactly eight options, two columns, with 30 minutes default.
   assert.equal(await page.locator('#arrivalLeadChoices .arrival-lead-choice').count(),8);
   assert.equal(await page.locator('#arrival_lead_minutes').inputValue(),'30');
   assert.ok(await page.locator('#arrivalLeadChoices').evaluate(node=>getComputedStyle(node).gridTemplateColumns.includes('2')||getComputedStyle(node).gridTemplateColumns.includes('1fr')),'Grid CSS must specify two columns');
   await page.locator('#arrivalLeadChoices [data-minutes="15"]').evaluate(node=>node.click());
   assert.equal(await page.locator('#arrival_lead_minutes').inputValue(),'15');
   assert.equal(await page.locator('#known').isVisible(),false,'Time-known question is removed from the elder-facing form');
   assert.equal(await page.locator('#timebox').isVisible(),true,'Clock time remains visible but optional');
   assert.equal(await page.locator('#time').getAttribute('required'),null,'Clock time has no required attribute');
   assert.equal(await page.locator('#time').getAttribute('aria-required'),null,'Clock time is not announced as required');
   assert.equal(await page.locator('#time').inputValue(),'','Booked date-only state starts valid without a clock time');
   await page.locator('#time').evaluate(node=>{
     node.value='09:00';node.dispatchEvent(new Event('input',{bubbles:true}));
   });
   assert.match(await page.locator('#arrivalLeadPreview').textContent(),/08:45 น./);

   // Department and doctor labels must stay hidden until their parent choice exists.
   assert.equal(await page.locator('#providerExtras').isVisible(),false,'Department and doctor block must be hidden before hospital selection');
   assert.equal(await page.locator('label[for="unitSearch"]').isVisible(),false,'Department heading must be hidden before hospital selection');
   assert.equal(await page.locator('label[for="clinicianSearch"]').isVisible(),false,'Doctor heading must be hidden before hospital selection');
   // Hospital picker sets a hidden select programmatically. It must still trigger HN sync.
   const hospitalButtons=page.locator('#hospitalQuickCards .adaptive-provider-choice:not(.adaptive-provider-more)');
   await page.waitForFunction(()=>document.querySelectorAll('#hospitalQuickCards .adaptive-provider-choice:not(.adaptive-provider-more)').length===2,null,{timeout:8000});
   assert.equal(await hospitalButtons.count(),2,'Synthetic authorized hospital cards must load after authorized catalog resolves');
   assert.match(await page.locator('#hospitalQuickCards .adaptive-provider-more:not(.phms-provider-other)').textContent(),/ค้นหาโรงพยาบาล/,'Use a search action instead of an all-hospitals list');
   await hospitalButtons.nth(0).click();
   await page.waitForFunction(()=>document.getElementById('hospital_hn').value==='HN-TEST-A');
   await page.waitForFunction(()=>!document.getElementById('providerExtras').hidden);
   assert.equal(await page.locator('label[for="unitSearch"]').isVisible(),true,'Department heading appears after hospital selection');
   assert.equal(await page.locator('label[for="clinicianSearch"]').isVisible(),false,'Doctor heading remains hidden until department selection');
   await page.waitForFunction(()=>document.querySelectorAll('#unitQuickCards .adaptive-provider-choice:not(.adaptive-provider-more)').length>0,null,{timeout:8000});
   await page.locator('#unitQuickCards .adaptive-provider-choice:not(.adaptive-provider-more)').first().click();
   await page.waitForFunction(()=>document.getElementById('location_detail').value==='อาคาร A ชั้น 2 ช่องยื่นใบนัด');
   assert.equal(await page.locator('label[for="clinicianSearch"]').isVisible(),true,'Doctor heading appears only after department selection');
   assert.match(await page.locator('#hospitalLocationSyncNote').textContent(),/ทะเบียนแผนก/,'Verified master location has provenance');
   assert.equal(await page.locator('#hospital_vn').inputValue(),'','VN starts blank for each new visit');
   await page.locator('#hospital_vn').evaluate(input=>{input.value='VN-FROM-FIRST-VISIT';input.dispatchEvent(new Event('input',{bubbles:true}));});
   await page.locator('#hospitalQuickCards .adaptive-provider-more').click();
   await page.locator('#hospitalSearch').fill('ทดสอบ ข');
   await page.waitForFunction(()=>document.querySelectorAll('#hospitalSearchResults button[role="option"]').length===1,null,{timeout:8000});
   const hospitalBOption=page.locator('#hospitalSearchResults button[role="option"]').first();
   page.once('dialog',d=>d.dismiss());await hospitalBOption.click();
   assert.equal(await page.locator('#hospital_vn').inputValue(),'VN-FROM-FIRST-VISIT');
   page.once('dialog',d=>d.accept());await hospitalBOption.click();
   await page.waitForFunction(()=>document.getElementById('hospital_hn').value==='HN-TEST-B');
   assert.equal(await page.locator('#location_detail').inputValue(),'','Changing hospital must remove the prior clinic location');
   await page.locator('#unitQuickCards .adaptive-provider-choice:not(.adaptive-provider-more)').first().click();
   await page.waitForFunction(()=>document.getElementById('location_detail').value==='อาคาร B ชั้น 1 จุดบริการเดิม');
   assert.match(await page.locator('#hospitalLocationSyncNote').textContent(),/นัดเดิม/,'Fallback remains labeled as needing verification');
   await page.locator('#location_detail').evaluate(input=>{input.value='จุดแก้ไขเฉพาะนัด';input.dispatchEvent(new Event('input',{bubbles:true}));});
   await page.waitForTimeout(150);
   assert.equal(await page.locator('#location_detail').inputValue(),'จุดแก้ไขเฉพาะนัด','Manual clinic location must remain editable');
   assert.equal(await page.locator('#hospital_vn').inputValue(),'','Switching hospital clears the previous visit number');
   await page.locator('#hospital_hn').evaluate(input=>{input.value='HN-CORRECTED-IN-DRAFT';input.dispatchEvent(new Event('input',{bubbles:true}));});
   await page.waitForTimeout(200);
   assert.equal(await page.locator('#hospital_hn').inputValue(),'HN-CORRECTED-IN-DRAFT','Manual HN override must not be overwritten');
   await page.locator('#hospitalQuickCards .adaptive-provider-more').click();
   await page.locator('#hospitalSearch').fill('ทดสอบ ก');
   await page.waitForFunction(()=>document.querySelectorAll('#hospitalSearchResults button[role="option"]').length===1,null,{timeout:8000});
   page.once('dialog',d=>d.accept());await page.locator('#hospitalSearchResults button[role="option"]').first().click();
   await page.waitForFunction(()=>document.getElementById('hospital_hn').value==='HN-TEST-A');
   assert.equal(await page.locator('#location_detail').inputValue(),'','Old hospital location must never bleed into a new hospital');
   await page.locator('#unitQuickCards .adaptive-provider-choice:not(.adaptive-provider-more)').first().click();
   await page.waitForFunction(()=>document.getElementById('location_detail').value==='อาคาร A ชั้น 2 ช่องยื่นใบนัด');
   assert.equal(await page.locator('#hospital_vn').inputValue(),'','Returning to a hospital must not restore a stale VN');
   // No hospital workflow is prefilled. A caregiver may add and order multiple stops.
   assert.equal(await page.locator('#visitStepsList .visit-stop-card').count(),0);
   await setAppointmentMode(page,'full');

   // Contact is loaded when the section opens: no redundant second button.
   assert.equal(await page.locator('#contactLoad').count(),0);
   await page.locator('#contactRescheduleBox > summary').click();
   await page.waitForFunction(()=>document.getElementById('contact_phone').value.includes('1234'));
   assert.equal(await page.locator('#rescheduleDays').inputValue(),'government');
   assert.match(await page.locator('#contactDetails').textContent(),/ทะเบียนแผนก/);
   // Verified government schedule preselects Monday–Friday and suggested office hours.
   assert.equal(await page.locator('#rescheduleHours').inputValue(),'office');
   assert.match(await page.locator('#rescheduleHoursSummary').textContent(),/08:30–16:30/);
   assert.equal(await page.locator('#rescheduleWeekdaysBox').isVisible(),false);
   await page.locator('#rescheduleNoticeCards [data-choice="3"]').click();
   assert.equal(await page.locator('#rescheduleNotice').inputValue(),'3');
   assert.equal(await page.locator('#rescheduleNoticeUnit').inputValue(),'working');
   assert.match(await page.locator('#rescheduleNoticeHint').textContent(),/3 วันทำการ/);
   await page.locator('#rescheduleNoticeUnitCards [data-choice="calendar"]').click();
   assert.match(await page.locator('#rescheduleNoticeHint').textContent(),/3 วันปฏิทิน/);
   // Full weekday labels only appear when the user explicitly selects custom days.
   await page.locator('#rescheduleDayCards [data-choice="specific"]').click();
   assert.equal(await page.locator('#rescheduleWeekdaysBox').isVisible(),true);
   assert.equal((await page.locator('#rescheduleWeekdaysBox .phms-contact-days-title').textContent()).trim(),'🗓️ เลือกวันที่ติดต่อได้');
   const weekdayBoxBorder=await page.locator('#rescheduleWeekdaysBox').evaluate(el=>parseFloat(getComputedStyle(el).borderTopWidth));
   assert.ok(weekdayBoxBorder>=2,'Custom weekdays need a clear visual separator');
   assert.equal(await page.locator('#rescheduleWeekdays .phms-pick').count(),7);
   assert.equal((await page.locator('#rescheduleWeekdays .phms-pick').nth(0).locator('span').textContent()).trim(),'💛 วันจันทร์');
   assert.equal((await page.locator('#rescheduleWeekdays .phms-pick').nth(0).locator('small').textContent()).trim(),'MON');
   assert.equal(await page.locator('#rescheduleDayCards .phms-pick').count(),2);
   assert.equal(await page.locator('#rescheduleNoticeCards [data-choice="7"]').textContent().then(t=>t.trim()),'7 วันก่อนนัด');
   // Day card hint is intentionally short even when the selected mode supplies office hours.
   const officeDay=page.locator('#rescheduleDayCards [data-choice="government"]');
   assert.equal((await officeDay.locator('span').textContent()).trim(),'🏛️ วันราชการ');
   assert.equal((await officeDay.locator('small').textContent()).trim(),'จันทร์–ศุกร์');
   assert.ok(!(await officeDay.textContent()).includes('08:30'),'Day card must not repeat office time');
   assert.ok(!(await officeDay.textContent()).includes('แนะนำ'),'Day card should not add an advisory label');
   // Accessibility stress: on a narrow iPhone with 175% heading text,
   // labels must wrap rather than silently truncate or overlap the status badge.
   await page.setViewportSize({width:320,height:700});
   const enlargedTitle=await page.locator('#contactRescheduleBox > summary').evaluate(summary=>{
    const label=summary.querySelector('.phms-summary-label');
    if(!label)return {found:false};
    summary.style.setProperty('font-size','1.75rem','important');
    const computed=getComputedStyle(label),rect=label.getBoundingClientRect();
    const result={found:true,whiteSpace:computed.whiteSpace,
      clipped:label.scrollWidth>label.clientWidth+1,height:rect.height};
    summary.style.removeProperty('font-size');
    return result;
   });
   assert.equal(enlargedTitle.found,true,'Optional summary should expose its label to assistive technology');
   assert.equal(enlargedTitle.whiteSpace,'normal','Large fonts must wrap instead of ellipsizing');
   assert.equal(enlargedTitle.clipped,false,'Large-font headings must not be horizontally clipped');
   await page.setViewportSize({width:390,height:844});
   assert.equal(await page.locator('#rescheduleHourCards .phms-pick').count(),4);
   const actualHoursOrder=await page.locator('#rescheduleHourCards .phms-pick').evaluateAll(items=>items.map(el=>el.dataset.choice));
   assert.deepEqual(actualHoursOrder,['office','morning','custom','afternoon'],'Office/custom must share left column, morning/afternoon the right');
   await page.locator('#rescheduleHourCards [data-choice="morning"]').click();
   assert.equal(await page.locator('#rescheduleHours').inputValue(),'morning');
   await page.locator('#rescheduleHourCards [data-choice="afternoon"]').click();
   assert.equal(await page.locator('#rescheduleHours').inputValue(),'morning-afternoon');
   assert.equal(await page.locator('#rescheduleHourCards [data-choice="morning"]').getAttribute('aria-pressed'),'true');
   assert.equal(await page.locator('#rescheduleHourCards [data-choice="afternoon"]').getAttribute('aria-pressed'),'true');
   assert.equal(await page.locator('#rescheduleCustomHours').isVisible(),false);
   await page.locator('#rescheduleWeekdays [data-weekday="tue"]').click();
   await page.locator('#rescheduleWeekdays [data-weekday="fri"]').click();
   assert.match(await page.locator('#rescheduleDaysSummary').textContent(),/วันอังคาร/);
   assert.match(await page.locator('#rescheduleDaysSummary').textContent(),/วันศุกร์/);
   // Custom phone hours are select-backed, in exact 30-minute increments.
   await page.locator('#rescheduleHourCards [data-choice="custom"]').click();
   const times=await page.locator('#rescheduleStart option').evaluateAll(items=>items.filter(el=>el.value).map(el=>el.value));
   assert.equal(times.length,48);
   assert.ok(times.includes('08:30')&&times.includes('09:00')&&!times.includes('08:45'));
   await page.locator('#rescheduleStart').selectOption('08:30');
   const timeLimit=await page.locator('#rescheduleEnd option[value="08:30"]').evaluate(option=>({
    disabled:option.disabled,start:document.getElementById('rescheduleStart').value,
    end:document.getElementById('rescheduleEnd').value,
    hours:document.getElementById('rescheduleHours').value
   }));
   assert.ok(timeLimit.disabled,'End must be later than start: '+JSON.stringify(timeLimit));
   assert.ok(await page.locator('#rescheduleEnd option[value="08:00"]').evaluate(option=>option.disabled),'End cannot precede start');
   await page.locator('#rescheduleEnd').selectOption('09:00');
   await page.locator('#rescheduleStart').selectOption('09:30');
   assert.equal(await page.locator('#rescheduleEnd').inputValue(),'','Changing start invalidates an earlier end');
   await page.locator('#rescheduleStart').selectOption('08:30');
   await page.locator('#rescheduleEnd').selectOption('09:00');
   assert.match(await page.locator('#rescheduleHoursSummary').textContent(),/08:30–09:00/);
   // Phone cards preserve extension strings, separate entries, and editable rows.
   assert.equal(await page.locator('#contactPhoneList .phms-contact-phone-row').count(),2);
   await page.locator('#contactPhoneEntry').fill('089-123-4567 ต่อ 321');
   await page.locator('#contactPhoneEntry').press('Enter');
   assert.equal(await page.locator('#contactPhoneList .phms-contact-phone-row').count(),3);
   assert.match(await page.locator('#contact_phone').inputValue(),/089-123-4567 ต่อ 321/);
   const checkPhoneRow=async()=>page.locator('#contactPhoneList .phms-contact-phone-row').first().evaluate(row=>{
    const card=row.getBoundingClientRect(),input=row.querySelector('input').getBoundingClientRect(),
      remove=row.querySelector('button.phms-delete-button').getBoundingClientRect();
    return {inside:remove.right<=card.right-2&&remove.left>=card.left+2&&remove.bottom<=card.bottom+1,
      gap:remove.left-input.right,cardWidth:card.width,buttonWidth:remove.width};
   });
   const phone390=await checkPhoneRow();
   assert.ok(phone390.inside&&phone390.gap>=4,'Phone delete must stay INSIDE its card with spacing: '+JSON.stringify(phone390));
   await page.setViewportSize({width:320,height:700});
   const phone320=await checkPhoneRow();
   assert.ok(phone320.inside&&phone320.gap>=3,'Phone delete must fit 320px mobile: '+JSON.stringify(phone320));
   await page.setViewportSize({width:390,height:844});
   await page.locator('#rescheduleDayCards [data-choice="government"]').click();
   assert.equal(await page.locator('#rescheduleWeekdaysBox').isVisible(),false);
   assert.equal(await page.locator('#rescheduleHours').inputValue(),'office');
   assert.equal(await page.locator('#rescheduleNoticeUnit').inputValue(),'working');
   assert.match(await page.locator('#rescheduleDaysSummary').textContent(),/วันหยุดราชการ/);
   assert.equal(await page.locator('#rescheduleCustomHours').isVisible(),false);
   // The retired "save contact for next time" action is intentionally hidden in the
   // current appointment UI. Contact edits still belong to this appointment draft.
   assert.equal(await page.locator('#familyContactSave').isVisible(),false,'Retired family-contact save action must stay out of the appointment form');
   assert.equal(familyContactWrites.length,0,'Editing appointment contact details must not silently write family contact master data');
   assert.equal(await page.locator('#rescheduleDays').inputValue(),'government');
   assert.ok((await page.locator('#contact_phone').inputValue()).includes('ต่อ 321'));
   assert.equal(await page.locator('#rescheduleNotice').inputValue(),'3');
   // Hospital information must not show a second telephone editor.
   assert.equal(await page.locator('#contact_phone').count(),1);
   // Seven bilingual procedure cards can be selected, unselected and edited.
   await page.locator('#procedurePreviewBox > summary').click();
   const bloodCard=page.locator('#procedureCommonCards .phms-pick').first();
   await bloodCard.click();
   assert.equal(await bloodCard.getAttribute('aria-pressed'),'true');
   assert.equal(await page.locator('#procedureItems .phms-procedure-row').count(),0,'Selected procedure stays on its selected card and is not duplicated below');
   await bloodCard.click();
   assert.equal(await bloodCard.getAttribute('aria-pressed'),'false');
   // Preparation is sourced exclusively from an explicit user tap.
   const preparationGroup=page.locator('#prepDisclosure-instructions');
   if(!(await preparationGroup.evaluate(x=>x.open)))await preparationGroup.locator(':scope > summary').click();
   await page.locator('#prepOrderGrid .phms-pick').nth(2).click();
   await page.locator('#prepTimeSelect').selectOption('22:00');
   assert.equal(await page.locator('#examPrepChoice').inputValue(),'fasting');
   assert.match(await page.locator('#examPrepDetails').inputValue(),/น้ำเปล่าดื่มได้/);
   assert.match(await page.locator('#examPrepDetails').inputValue(),/22:00/);
   // Restore initial disclosure state for the existing Simple Mode regression flow.
   if(await preparationGroup.evaluate(x=>x.open))await preparationGroup.locator(':scope > summary').click();

   // Journey location photos belong ONLY to detailed mode and have a separate 5-photo cap.
   const hospitalDetail=page.locator('#primaryLocationDetails');
   const detailInitiallyOpen=await hospitalDetail.evaluate(el=>el.open);
   if(!detailInitiallyOpen)await hospitalDetail.locator(':scope > summary').click();
   assert.ok(await page.locator('#primaryJourneyPhotos').isVisible(),'The detailed photo editor wrapper must be visible');
   const journeyPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGMUiWpigAEmBiSAmwMAL3YA+JxkA3AAAAAASUVORK5CYII=','base64');
   const journeyFile=(name)=>({name,mimeType:'image/png',buffer:journeyPng});
   await page.locator('#primaryJourneyFileInput').setInputFiles(
    Array.from({length:6},(_,i)=>journeyFile('point-'+i+'.png')));
   await page.waitForFunction(()=>document.querySelectorAll('#primaryJourneyGallery .phms-journey-photo-tile').length===5);
   assert.equal(await page.locator('#primaryJourneyPhotoCount').textContent(),'5/5 รูป','Main point has own five-photo limit');
   assert.ok(await page.locator('#primaryJourneyAddPhoto').evaluate(x=>x.hidden),'Cannot add sixth point photo');
   const locationCaptions=page.locator('#primaryJourneyGallery input[aria-label^="คำอธิบายรูป"]');
   await locationCaptions.first().fill('หน้าลิฟต์ทางขวา');
   await page.locator('#primaryJourneyGallery .phms-journey-photo-tile').nth(1).locator('.phms-journey-cover').click();
   assert.match(await page.locator('#primaryJourneyGallery .phms-journey-photo-name').first().textContent(),/point-1.png/,'Choosing cover moves the full photo');
   await page.locator('#primaryJourneyGallery .phms-delete-button').first().click();
   assert.equal(await page.locator('#primaryJourneyPhotoCount').textContent(),'4/5 รูป','Deletion updates location gallery count');
   assert.ok(!(await page.locator('#primaryJourneyAddPhoto').evaluate(x=>x.hidden)),'Add is available after delete');
   await page.locator('#visitStepsDetails > summary').click();
   await page.locator('#visitStepAdd').click();
   await page.locator('#visitStepAdd').click();
   assert.equal(await page.locator('#visitStepsList .visit-stop-card').count(),2);
   const stopNames=page.locator('#visitStepsList input[aria-label^="ทำอะไร"]');
   await stopNames.nth(0).fill('เจาะเลือด');
   await stopNames.nth(1).fill('เอกซเรย์');
   const stops=page.locator('#visitStepsList .visit-stop-card');
   await stops.nth(0).locator('input[type=file]').setInputFiles([
    journeyFile('blood-left.png'),journeyFile('blood-right.png')]);
   await page.waitForFunction(()=>document.querySelectorAll('#visitStepsList .visit-stop-card:first-child .phms-journey-photo-tile').length===2);
   await stops.nth(1).locator('input[type=file]').setInputFiles(journeyFile('xray.png'));
   await page.waitForFunction(()=>document.querySelectorAll('#visitStepsList .visit-stop-card:nth-child(2) .phms-journey-photo-tile').length===1);
   await stops.nth(0).locator('.visit-stop-instructions button.secondary').click();
   await stops.nth(0).locator('input[aria-label^="วิธีทำข้อ"]').first().fill('กดบัตรคิว');
   await stops.nth(1).locator('button.visit-move').first().click();
   assert.equal(await stops.nth(0).locator('.phms-journey-photo-tile').count(),1,'Step photo follows X-ray during reorder');
   assert.equal(await stops.nth(1).locator('.phms-journey-photo-tile').count(),2,'Both blood draw angles stay with that stop');
   assert.equal(await stops.nth(1).locator('input[aria-label^="วิธีทำข้อ"]').first().inputValue(),'กดบัตรคิว','Substep follows its parent');
   assert.deepEqual(await stopNames.evaluateAll(xs=>xs.map(x=>x.value)),['เอกซเรย์','เจาะเลือด']);
   assert.deepEqual(await stopNames.evaluateAll(xs=>xs.map(x=>x.value)),['เอกซเรย์','เจาะเลือด']);
   // A different hospital's route must not be displayed until the caregiver reviews it.
   assert.ok(await page.locator('#journeyContextWarning').isVisible(),'Changing hospital requires route review');
   await page.locator('#journeyKeepAfterReview').click();
   await page.locator('#visitStepsList .visit-stop-card').first().locator('.visit-stop-heading button.phms-delete-button').click();
   assert.equal(await page.locator('#visitStepsList .visit-stop-card').count(),1,'One stop is removable without deleting the other');
   if(await page.locator('#journeyContextWarning').isVisible())await page.locator('#journeyKeepAfterReview').click();
   assert.ok(await page.locator('#journeySavePanel').evaluate(el=>el.hidden),'Standalone route save is retired; route is persisted only after appointment confirmation');
   assert.equal(journeyActions.filter(x=>x.action==='template_save').length,0,'No silent family route write before confirming the appointment');
   assert.equal(await page.locator('#showJourneyElderPreview').count(),0,'Redundant detailed-mode viewer button is removed');
   assert.equal((await page.locator('#primaryLocationDetails > summary .phms-summary-label').textContent()).trim(),'📍 จุดติดต่อ','Primary point summary is concise without optional suffix');
   assert.equal((await page.locator('#visitStepsDetails > summary .phms-summary-label').textContent()).trim(),'🧭 ขั้นตอนวันนัด','Journey steps summary is concise without optional suffix');
   await setAppointmentMode(page,'simple');
   assert.ok(await page.locator('#details').evaluate(x=>x.classList.contains('hidden')),'Journey editing stays hidden in simple mode');
   assert.equal(await page.locator('#primaryJourneyPhotoCount').textContent(),'4/5 รูป','Switching modes preserves detailed photo draft');
   // The day-of-visit route viewer was intentionally removed from the NEW appointment editor.
   // In Simple mode no pre-confirmation route viewer or editing controls may be exposed.
   assert.ok(!(await page.locator('#simpleJourneyGuide').isVisible()),'No day-of-visit route viewer before appointment confirmation');
   assert.ok(!(await page.locator('#journeyElderPreviewDialog').isVisible()),'The read-only journey dialog remains closed in the new-appointment form');
   assert.equal(await page.locator('#visitStepsList .visit-stop-card').count(),1,'Mode switch preserves the reviewed route draft for confirmation');
   const getSummaryGeometry=async()=>page.locator('#prepDisclosure-things>summary').evaluate(summary=>{
    const label=summary.querySelector(':scope > .phms-summary-label');
    const badge=summary.querySelector(':scope > .filled-indicator');
    const header=summary.getBoundingClientRect(),l=label?.getBoundingClientRect(),b=badge?.getBoundingClientRect();
    return {status:badge?.textContent?.trim(),shown:badge&&!badge.hidden,
     labelText:label?.textContent?.trim(),labelFits:!!label&&label.scrollWidth<=label.clientWidth+1,
     flex:getComputedStyle(summary).display,headerHeight:header.height,
     badgeWithin:!!b&&b.left>=header.left&&b.right<=header.right+.5&&b.top>=header.top&&b.bottom<=header.bottom+.5,
     sameRow:!!l&&!!b&&Math.abs((l.top+l.bottom)/2-(b.top+b.bottom)/2)<3,
     badgeLeft:b?.left,labelRight:l?.right};
   });
   let statusLine=await getSummaryGeometry();
   assert.equal(statusLine.labelText,'🎒 สิ่งที่ต้องนำไป','Preparation heading uses the short, consistent Thai name');
   assert.ok(statusLine.labelFits,'Preparation heading must be fully visible next to its badge on iPhone');
   assert.equal(statusLine.status,'มีข้อมูล','All disclosure badges use one exact label');
   assert.ok(statusLine.shown&&statusLine.flex==='flex'&&statusLine.badgeWithin&&statusLine.sameRow,'Status stays on the title line');
   assert.ok(statusLine.headerHeight<=70,'Disclosure must not gain a second badge row');
   await page.setViewportSize({width:320,height:700});
   statusLine=await getSummaryGeometry();
   assert.ok(statusLine.badgeWithin&&statusLine.sameRow&&statusLine.headerHeight<=70,'At 320px the badge stays on the same title row');
   assert.ok(statusLine.labelFits,'At 320px preparation title must not be clipped');
   await page.setViewportSize({width:390,height:844});
   const things=page.locator('#prepDisclosure-things');
   if(!(await things.evaluate(x=>x.open)))await things.locator(':scope > summary').click();
   const statuses=await page.locator('#editor .filled-indicator:not([hidden]), #editor .prep-choice-filled:not(.hidden)').evaluateAll(nodes=>nodes.map(el=>el.textContent.trim()));
   assert.ok(statuses.length>0&&statuses.every(text=>text==='มีข้อมูล'),'All populated disclosures and prep choices say มีข้อมูล');
   await page.locator('#prepItems .checklist-row textarea[aria-label^="แก้ไขรายการ"]').first().fill('🪪 บัตรประชาชน (ตัวจริง)');
   await page.locator('#prepItems .checklist-row textarea[aria-label^="แก้ไขรายการ"]').first().dispatchEvent('change');
   assert.deepEqual(await checklistValues(),[
    '🪪 บัตรประชาชน (ตัวจริง)',
    '📅 ใบนัด (ตรวจสอบวันเวลาอีกครั้ง)'
   ],'Default items must remain editable');
   await page.locator('#prepItems .checklist-row button.phms-delete-button').first().click();
   await page.waitForFunction(()=>{const values=[...document.querySelectorAll('#prepItems .checklist-row textarea[aria-label^="แก้ไขรายการ"]')].map(el=>el.value);return values.length===1&&values[0]==='📅 ใบนัด (ตรวจสอบวันเวลาอีกครั้ง)';});
   assert.deepEqual(await checklistValues(),['📅 ใบนัด (ตรวจสอบวันเวลาอีกครั้ง)'],'Deleted default must disappear');
   const buttonDimensions=await page.locator('#prepItems .phms-delete-button').first().evaluate(button=>{
    const face=button.querySelector('.phms-delete-face');
    return {text:face.textContent.trim(),hit:button.getBoundingClientRect().height,pill:face.getBoundingClientRect().height,bg:getComputedStyle(face).backgroundColor};
   });
   assert.equal(buttonDimensions.text,'ลบ');
   assert.ok(buttonDimensions.hit>=44,'Delete touch target must be at least 44px high');
   assert.ok(buttonDimensions.pill<=34,'Visible delete pill should be compact');
   assert.ok(['rgb(255, 242, 243)','rgb(252, 227, 231)'].includes(buttonDimensions.bg),'Delete pill uses the standard pink or its hovered shade');
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGMUiWpigAEmBiSAmwMAL3YA+JxkA3AAAAAASUVORK5CYII=','base64');
   await page.locator('#documents').setInputFiles({name:'appointment-test.png',mimeType:'image/png',buffer:png});
   assert.equal(await page.locator('#appointmentPhotoList .appointment-photo-item').count(),1,'Photo is visible after selecting it');
   assert.equal((await page.locator('#appointmentPhotoList .phms-delete-face').first().textContent()).trim(),'ลบ');
   const photoActionSizes=await page.locator('#appointmentPhotoList .appointment-photo-actions').evaluate(actions=>{
    const view=actions.querySelector('.phms-photo-view').getBoundingClientRect();
    const remove=actions.querySelector('.phms-delete-button').getBoundingClientRect();
    return {viewWidth:view.width,deleteWidth:remove.width,viewHeight:view.height,deleteHeight:remove.height};
   });
   assert.ok(Math.abs(photoActionSizes.viewWidth-photoActionSizes.deleteWidth)<1,'Photo View and Delete must have equal width');
   assert.ok(Math.abs(photoActionSizes.viewHeight-photoActionSizes.deleteHeight)<1,'Photo View and Delete must have equal height');
   assert.ok(photoActionSizes.viewHeight>=44,'Photo actions remain accessible on iPhone');

   await page.setViewportSize({width:320,height:700});
   const narrowPhotoActions=await page.locator('#appointmentPhotoList .appointment-photo-actions').evaluate(actions=>{
    const a=actions.querySelector('.phms-photo-view').getBoundingClientRect();
    const b=actions.querySelector('.phms-delete-button').getBoundingClientRect();
    return {aW:a.width,bW:b.width,aH:a.height,bH:b.height,overflow:actions.scrollWidth-actions.clientWidth};
   });
   assert.ok(Math.abs(narrowPhotoActions.aW-narrowPhotoActions.bW)<1,'Buttons must be equally wide at 320px');
   assert.ok(Math.abs(narrowPhotoActions.aH-narrowPhotoActions.bH)<1,'Buttons must be equally tall at 320px');
   assert.ok(narrowPhotoActions.overflow<=1,'Photo action row must not overflow on narrow phones');
   await page.setViewportSize({width:390,height:844});
   await page.locator('#appointmentPhotoList .phms-photo-view').click();
   assert.equal(await page.locator('#appointmentPhotoDialog').evaluate(el=>el.open),true,'Preview is not deletion');
   await page.locator('#closeAppointmentPhoto').click();
   assert.equal(await page.locator('#appointmentPhotoList .appointment-photo-item').count(),1);
   await page.locator('#appointmentPhotoList .phms-delete-button').click();
   assert.equal(await page.locator('#appointmentPhotoList .appointment-photo-item').count(),0,'Delete immediately removes the draft photo');
   assert.equal(await page.locator('#checklistUndoNotice').count(),0,'No undo banner should return');

   if(!(await things.evaluate(x=>x.open)))await things.locator(':scope > summary').click();
   await page.locator('#prepEntry').fill('💊 ยาประจำตัว');
   await page.locator('#prepAdd').click();
   assert.deepEqual(await checklistValues(),['📅 ใบนัด (ตรวจสอบวันเวลาอีกครั้ง)','💊 ยาประจำตัว']);
   await setAppointmentMode(page,'full');
   await setAppointmentMode(page,'simple');
   // This fixture already contains entered appointment-specific fields. Accept any
   // data-impact warning before asserting the next state, rather than auto-dismissing.
   const acceptImpact=d=>d.accept();
   page.on('dialog',acceptImpact);
   try{
    await page.locator('#scenarioFlow .scenario-option[data-scenario="walk_in"]').click();
    assert.equal(await page.locator('#scenarioFlow .scenario-option[data-scenario="walk_in"]').getAttribute('aria-pressed'),'true');
    await page.locator('#scenarioFlow .scenario-option[data-scenario="booked"]').click();
    assert.equal(await page.locator('#scenarioFlow .scenario-option[data-scenario="booked"]').getAttribute('aria-pressed'),'true');
   }finally{page.off('dialog',acceptImpact);}
   assert.deepEqual(await checklistValues(),['📅 ใบนัด (ตรวจสอบวันเวลาอีกครั้ง)','💊 ยาประจำตัว'],'Mode/type changes must not re-seed deleted defaults');
   // Exercise the current authenticated confirmation path, including both photo kinds.
   await setAppointmentMode(page,'full');
   if(await page.locator('#journeyContextWarning').isVisible())await page.locator('#journeyKeepAfterReview').click();
   await page.locator('#appointmentDateButton').click();
   await page.locator('#todayAppointmentCalendar').click();
   await page.locator('#time').evaluate(node=>{node.value='09:00';node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));});
   await page.locator('#purpose').fill('นัดทดสอบระบบ');
   await page.locator('#documents').setInputFiles({name:'appointment-test.png',mimeType:'image/png',buffer:png});
   // A hospital slip may confirm the date without specifying a clock time.
   await page.locator('#time').evaluate(node=>{node.value='';node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));});
   assert.equal(await page.locator('#time').inputValue(),'','Date-only Booked appointment has an empty clock time');
   await page.locator('#phmsFamilyStepper button[data-phms-step="4"]').click();
   assert.ok(await page.locator('#confirmation').isVisible(),'Date-only wizard review failed: '+await page.locator('#error').textContent());
   assert.match(await page.locator('#confirmation').textContent(),/ยังไม่ระบุเวลา/,'Review must clearly show that the hospital did not specify a time');
   console.log('FINAL_WIZARD_DIAGNOSTIC',JSON.stringify(await page.evaluate(()=>{
    const next=document.querySelector('#phmsWizardFooter .phms-family-stepper-next'),native=document.getElementById('save'),confirmation=document.getElementById('confirmation'),review=document.getElementById('review'),editor=document.getElementById('editor');
    return {wizard:editor.dataset.phmsWizardStep,reviewed:editor.dataset.phmsNativeReview,nextDisabled:next.disabled,nativeDisabled:native.disabled,nativeHidden:native.hidden,confirmVisible:!!confirmation&&!!confirmation.getClientRects().length,confirmHidden:confirmation.hidden,confirmClass:confirmation.className,reviewDisabled:review.disabled,reviewedDraft:!!document.getElementById('preview')?.children.length,error:document.getElementById('error').textContent,connection:document.getElementById('connectionStatus').textContent.slice(0,100)};
   })));
   await page.locator('#phmsWizardFooter .phms-family-stepper-next').click();
   await page.waitForTimeout(2500);
   const saveDiag=await page.evaluate(()=>({
     saveStatus:document.querySelector('#saveStatus')?.textContent,
     journeySaveStatus:document.querySelector('#journeySaveStatus')?.textContent,
     saveText:document.querySelector('#save')?.textContent,
     saveDisabled:document.querySelector('#save')?.disabled,
     providerOrg:document.querySelector('#providerOrg')?.value,
     providerUnit:document.querySelector('#providerUnit')?.value,
     person:document.querySelector('#personSelect')?.value,
     successHidden:document.querySelector('#appointmentSuccess')?.hidden,
     confirmationHidden:document.querySelector('#confirmation')?.classList.contains('hidden')
   }));
   console.log('BROWSER_SAVE_DIAGNOSTICS',JSON.stringify({saveDiag,journeyActions:journeyActions.map(x=>x.action),appointmentWrites:appointmentWrites.map(x=>x.action||(x.draft?'confirm':'unknown')),errors}));
   assert.equal(errors.length,0,'No uncaught browser errors during appointment save and checklist editing');
   await page.locator('#appointmentSuccess').waitFor({state:'visible',timeout:10000});
   assert.equal(appointmentWrites.filter(x=>x.draft).length,1,'One canonical appointment confirmation');
   assert.equal(appointmentWrites.find(x=>x.draft).selectedPersonCode,member,'Save uses the authorized selected person');
   assert.equal(appointmentWrites.find(x=>x.draft).draft.time_known,false,'Date-only Booked save records time_known=false');
   assert.equal(appointmentWrites.find(x=>x.draft).draft.time,null,'Date-only Booked save does not synthesize a clock time');
   assert.equal(appointmentWrites.filter(x=>x.action==='appointment_photo_put').length,1,'Appointment notice photo uploaded after confirmation');
   assert.equal(journeyActions.filter(x=>x.action==='template_save').length,1,'One authorized family route save after confirmation');
   assert.equal(journeyActions.filter(x=>x.action==='photo_put').length,6,'Each of the six route photos uploaded individually');
   assert.equal(journeyActions.filter(x=>x.action==='photo_reorder').length,2,'Image ordering rechecked before and after upload');
   assert.equal(journeyActions.find(x=>x.action==='template_save').template.steps[0].time,'','Reusable route never copies appointment-specific time');
   // A fresh entry after success is used to exercise explicit reset independently.
   await page.goto(url,{waitUntil:'load'});
   await page.waitForFunction(()=>document.getElementById('personSelect')?.value==="11111111-1111-4111-8111-111111111111");
   await page.locator('#phmsFamilyStepper button[data-phms-step="2"]').click();
   await page.locator('#scenarioFlow .scenario-option[data-scenario="booked"]').click();
   await page.locator('#phmsFamilyStepper button[data-phms-step="3"]').click();
   const resetThings=page.locator('#prepDisclosure-things');
   if(!(await resetThings.evaluate(x=>x.open)))await resetThings.locator(':scope > summary').click();
   await page.locator('#prepItems .checklist-row button.phms-delete-button').first().click();
   await page.waitForFunction(()=>document.querySelectorAll('#prepItems .checklist-row textarea[aria-label^="แก้ไขรายการ"]').length===1);
   assert.equal((await checklistValues()).length,1);
   await page.locator('#phmsHeaderMoreToggle').click();
   await page.locator('#resetAppointmentDraft').click();
   await page.locator('#confirmAppointmentReset').click();
   assert.deepEqual(await checklistValues(),[
    '🪪 บัตรประชาชน',
    '📅 ใบนัด (ตรวจสอบวันเวลาอีกครั้ง)'
   ],'Explicit clear begins a fresh form with editable defaults');
   console.log('BROWSER_PREPARATION_DEFAULTS_PASS');
  }
  await context.close();
 }
 // A callback without a recoverable category must not show an appointment header.
 {
  const context=await browser.newContext({viewport:{width:390,height:844},locale:'th-TH'});
  const page=await context.newPage();
  await page.route('https://static.line-scdn.net/liff/edge/2/sdk.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:`window.liff={init:()=>new Promise(()=>{}),isLoggedIn:()=>false}`}));
  await page.goto(base+'?code=synthetic&state=synthetic',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.getElementById('connectionStatus')?.textContent.includes('ขั้นที่ 2/3'));
  assert.equal(await page.locator('#neutralStartup').isVisible(),true);
  assert.equal(await page.locator('.phms-appointment-header').isVisible(),false);
  assert.equal(await page.locator('#medicationStartup').isVisible(),false);
  console.log('BROWSER_UNKNOWN_ENTRY_NO_WRONG_FORM_PASS');
  await context.close();
 }
 // LIFF gateway must authenticate at the configured endpoint, then hand off the
 // token inside same-origin sessionStorage without putting credentials in the URL.
 {
  const context=await browser.newContext({viewport:{width:390,height:844},locale:'th-TH'});
  const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('https://buxvdlfrikpwdscdlcfd.supabase.co/storage/v1/object/sign/phms-person-photos/**',route=>route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="black"/></svg>'}));
  let releaseSdk;const sdkGate=new Promise(resolve=>releaseSdk=resolve);
  let releasePeople;const peopleGate=new Promise(resolve=>releasePeople=resolve);
  await page.route('https://static.line-scdn.net/liff/edge/2/sdk.js',async route=>{await sdkGate;return route.fulfill({
   status:200,contentType:'text/javascript',
   body:`window.liff={init:async()=>{if(!sessionStorage.getItem('test-init-done')){await new Promise(resolve=>window.__finishLiffInit=resolve);sessionStorage.setItem('test-init-done','1')}},isLoggedIn:()=>true,isInClient:()=>true,getIDToken:()=> 'eyJhbGciOiJub25lIn0.eyJleHAiOjk5OTk5OTk5OTl9.synthetic-medication-token-abcdefghijklmnopqrstuvwxyz',login:()=>{},logout:()=>{}}`
  })});
  let unexpectedAppointmentCalls=0,appointmentSourceReadCalls=0;
  await page.route('**/functions/v1/phms-v24-appointment-read',async route=>{
   let data={};try{data=JSON.parse(route.request().postData()||'{}')}catch{}
   if(data.action==='appointment_sources'&&data.selectedPersonCode===member){
    appointmentSourceReadCalls++;
    return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:true,appointments:[]})});
   }
   unexpectedAppointmentCalls++;return route.abort();
  });
  await page.route('**/functions/v1/phms-v24-medication-read',async route=>{await peopleGate;return route.fulfill({
   status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},
   body:JSON.stringify({ok:true,people:[{id:member,name:'ยายปุ',cardColor:'#aabbcc',avatarUrl}],activePersonId:member})
  })});
  let medDraftListCalls=0,medDraftListFailures=0,medDraftForLoad=false,medDraftGetCalls=0;
  await page.route('**/functions/v1/phms-v24-medication-write',async route=>{
   let data={};try{data=JSON.parse(route.request().postData()||'{}')}catch{}
   let status=200,body={ok:true};
   if(data.action==='draft_list'){
    medDraftListCalls++;
    if(medDraftListFailures>0){medDraftListFailures--;status=200;body={ok:false,error:'temporary_unavailable'};}
    else body={ok:true,drafts:medDraftForLoad?[{id:'med-draft-loading-1',medicationName:'Losartan',householdName:'ยาความดันตอนเช้า',kind:'บันทึกยาที่ใช้อยู่',updatedAt:'2026-12-16T06:00:00Z'}]:[]};
   }else if(data.action==='draft_get'){
    medDraftGetCalls++;
    await new Promise(resolve=>setTimeout(resolve,700));
    body={ok:true,draft:{person:member,kind:'บันทึกยาที่ใช้อยู่',name:'Losartan',householdName:'ยาความดันตอนเช้า',form:'เม็ด',strength:'50',strengthUnit:'mg',route:'รับประทาน',regimen:'ทุกวัน',times:[{time:'08:00',dose:'1',doseUnit:'เม็ด'}]}};
   }
   await route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
  });
  await page.goto(base+'?liff.state='+encodeURIComponent('?view=medication&member='+member),{waitUntil:'domcontentloaded'});
  async function assertStartupStage(step){
   await page.waitForFunction(step=>document.getElementById('connectionStatus')?.textContent.includes('ขั้นที่ '+step+'/3'),step,{timeout:8000});
   assert.equal(await page.locator('#medicationStartup').isVisible(),true);
   assert.equal(await page.locator('#medicationStartup h1').textContent(),'💊 เพิ่มข้อมูลยา');
   assert.equal(await page.locator('#medicationStartup .startup-person').textContent(),'กำลังเตรียมข้อมูล…');
   assert.equal(await page.locator('#medicationStartup .startup-version').textContent(),'v2.4.128');
   assert.equal(await page.locator('#medicationStartup .startup-version').evaluate(el=>getComputedStyle(el).fontSize),'11px');
   assert.equal(await page.locator('#startupFontToggle').evaluate(el=>getComputedStyle(el).height),'44px');
   assert.equal(await page.locator('#editor').isVisible(),false,'Appointment editor must never paint during medication startup');
   assert.equal(await page.locator('.phms-appointment-header').isVisible(),false);
   assert.equal(await page.locator('#connectionStatus').getAttribute('data-theme'),'medication');
   assert.equal(await page.locator('#connectionStatus').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 244, 246)');
   assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(248, 245, 246)');
   assert.equal(await page.title(),'PHMS — เพิ่มข้อมูลยา');
   console.log('BROWSER_MEDICATION_STARTUP_STAGE_'+step+'_PASS');
  }
  await assertStartupStage(1);
  releaseSdk();
  await assertStartupStage(2);
  // Reproduce LIFF's actual secondary full-document redirect, where the
  // explicit view may be absent but the old medication version remains.
  await page.goto(base+'?v=2.4.45&member='+member,{waitUntil:'domcontentloaded'});
  await assertStartupStage(2);
  console.log('BROWSER_MEDICATION_SECONDARY_REDIRECT_PASS');
  await page.waitForFunction(()=>typeof window.__finishLiffInit==='function');
  // LIFF may normalize the URL after init: original route and member must survive.
  await page.evaluate(()=>{history.replaceState(null,'',location.pathname);window.__finishLiffInit()});
  await page.waitForURL(/\/phms-v24-pilot\/medication\/v2\.4\.128\.html/,{timeout:8000});
  assert.equal(new URL(page.url()).searchParams.get('v'),'2.4.128','Medication handoff version query must match the released page');
  await page.waitForFunction(()=>document.getElementById('lineHint')?.textContent.includes('ขั้นที่ 3/3'),null,{timeout:8000});
  assert.equal(await page.locator('.phms-medication-header h1').textContent(),'💊 เพิ่มข้อมูลยา');
  assert.equal(await page.locator('#requiredLegend').isVisible(),false);
  assert.equal(await page.locator('#lineHint').getAttribute('data-theme'),'medication');
  assert.equal(await page.locator('.phms-appointment-header').count(),0);
  assert.equal(unexpectedAppointmentCalls,0,'Medication form may read same-patient appointment sources but must not call appointment write actions');
  assert.ok(appointmentSourceReadCalls<=1,'Medication form must not issue duplicate appointment-source reads during startup');
  await assertLoadingSurface(page,'medication');
  assert.equal(await page.locator('#headerPerson').textContent(),'กำลังเตรียมข้อมูล…');
  console.log('BROWSER_MEDICATION_STARTUP_STAGE_3_PASS');
  releasePeople();
  await page.waitForFunction(()=>document.getElementById('headerPerson')?.textContent==='👤 เพิ่มยาให้: ยายปุ'&&document.getElementById('personArea')?.hidden===true&&!document.getElementById('person'),null,{timeout:8000});
  await page.waitForFunction(()=>{const img=document.querySelector('#headerPerson .phms-person-avatar img');return img?.complete&&img.naturalWidth>0;},null,{timeout:8000});
  await assertLoadingSurface(page,'medication',true);
  console.log('BROWSER_MEDICATION_LOCKED_HEADER_AVATAR_PASS');
  const med=await page.evaluate(()=>({
   version:document.querySelector('.version')?.textContent?.trim(),
   personBanner:document.getElementById('headerPerson')?.textContent?.trim(),
   personPicker:!!document.getElementById('person'),
   lineHint:document.getElementById('lineHint')?.textContent||'',
   href:location.href,
   bridge:sessionStorage.getItem('phms.medication.lineBridge.v1'),
   font:document.documentElement.style.fontFamily||getComputedStyle(document.documentElement).fontFamily
  }));
  assert.equal(errors.length,0,'Medication LIFF gateway must boot without browser errors');
  assert.equal(med.version,'v2.4.128','Medication UI must load released version');
  assert.equal(med.personBanner,'👤 เพิ่มยาให้: ยายปุ','LINE-selected patient must appear only in header');
  assert.equal(await page.locator('#headerPerson').textContent(),'👤 เพิ่มยาให้: ยายปุ','Medication header must follow shared selected-person wording');
  const medCorner=await page.locator('#edit').evaluate(el=>({radius:getComputedStyle(el).borderTopLeftRadius,otherRadius:getComputedStyle(el).borderTopRightRadius,stripe:getComputedStyle(el).borderTopWidth,pseudo:getComputedStyle(el,'::before').content}));
  assert.equal(medCorner.radius,'17px');assert.equal(medCorner.otherRadius,'17px');
  assert.equal(medCorner.stripe,'6px');assert.equal(medCorner.pseudo,'none');

  assert.equal(med.personPicker,false,'LINE-selected patient must not be changeable in this form');
  assert.match(med.lineHint,/สิทธิ์หมวดยา/);
  await page.waitForFunction(()=>document.documentElement.dataset.phmsAccess==='ready');
  assert.equal(await page.locator('#lineHint').isVisible(),false,'Successful medication connection banner must disappear');
  medDraftListFailures=1;
  await page.locator('#phmsHeaderMoreToggle').click();
  await page.locator('#openDraft').click();
  await page.waitForFunction(()=>document.getElementById('medDraftDialog')?.open);
  await page.waitForFunction(()=>document.querySelector('#draftChoiceList [data-retry-drafts]'));
  assert.ok((await page.locator('#openDraft').textContent()).includes('📂'),'Folder icon remains stable while draft loading fails');
  assert.equal(await page.locator('#openDraft .phms-draft-count').evaluate(el=>el.hidden),true,'Zero drafts hide only the count badge');
  await page.locator('#draftChoiceList [data-retry-drafts]').click();
  await page.waitForFunction(()=>document.querySelector('#draftChoiceList .phms-draft-empty')?.textContent.includes('ยังไม่มีร่างข้อมูลยา'));
  assert.ok(medDraftListCalls>=3,'The retry action inside the medication library repeats the authorized request');
  await page.locator('#closeMedDraftDialog').click();
  assert.equal(await page.locator('#requiredLegend').isVisible(),true);
  await page.evaluate(()=>{const prompt=document.getElementById('medDraftPrompt');if(prompt?.open)prompt.close();try{medicationDraftPromptedPeople.add(document.getElementById('person').value)}catch(e){}});
  medDraftForLoad=true;
  await page.locator('#openDraft').evaluate(el=>el.click());
  await page.waitForFunction(()=>document.getElementById('medDraftDialog')?.open&&document.querySelector('#draftChoiceList [data-load="med-draft-loading-1"]'));
  await page.locator('#draftChoiceList [data-load="med-draft-loading-1"]').evaluate(el=>el.click());
  medDraftForLoad=false;
  await page.waitForFunction(()=>{const el=document.getElementById('phmsDraftOpeningOverlay');return !!el&&!el.hidden;});
  const medLoadingGeometry=await page.locator('#phmsDraftOpeningOverlay').evaluate(el=>{const content=el.querySelector('.phms-draft-opening-content'),r=content.getBoundingClientRect();return {position:getComputedStyle(el).position,centerX:r.left+r.width/2,centerY:r.top+r.height/2,width:innerWidth,height:innerHeight};});
  assert.equal(medLoadingGeometry.position,'fixed','Medication draft loading must stay fixed in the viewport');
  assert.ok(Math.abs(medLoadingGeometry.centerX-medLoadingGeometry.width/2)<=2&&Math.abs(medLoadingGeometry.centerY-medLoadingGeometry.height/2)<=2,'Medication loading status must remain centered');
  await page.evaluate(()=>window.scrollTo(0,Math.max(0,document.body.scrollHeight-innerHeight)));
  const medLoadingAfterScroll=await page.locator('#phmsDraftOpeningOverlay').evaluate(el=>{const r=el.querySelector('.phms-draft-opening-content').getBoundingClientRect();return {centerX:r.left+r.width/2,centerY:r.top+r.height/2,width:innerWidth,height:innerHeight};});
  assert.ok(Math.abs(medLoadingAfterScroll.centerX-medLoadingAfterScroll.width/2)<=2&&Math.abs(medLoadingAfterScroll.centerY-medLoadingAfterScroll.height/2)<=2,'Medication loading status must remain centered after scrolling');
  await page.waitForFunction(()=>document.getElementById('phmsDraftOpeningOverlay')?.hidden===true);
  assert.equal(await page.locator('#name').inputValue(),'Losartan');
  assert.equal(await page.locator('#householdName').inputValue(),'ยาความดันตอนเช้า');
  assert.equal(medDraftGetCalls,1,'Opening a medication draft fetches the full saved record once');
  const palettes=await page.locator('#lineHint').evaluate(el=>{
   const box=el.cloneNode();box.removeAttribute('id');box.hidden=false;el.after(box);
   const read=()=>({color:getComputedStyle(box).color,bg:getComputedStyle(box).backgroundColor});
   box.dataset.state='loading';box.dataset.theme='medication';const medication=read();
   box.dataset.theme='appointment';const appointment=read();
   box.dataset.state='error';const error=read();
   box.dataset.state='ready';const hidden=getComputedStyle(box).display;
   box.remove();return {medication,appointment,error,hidden};
  });
  assert.deepEqual(palettes.medication,{color:'rgb(130, 53, 72)',bg:'rgb(255, 244, 246)'});
  assert.deepEqual(palettes.appointment,{color:'rgb(118, 83, 47)',bg:'rgb(255, 248, 236)'});
  assert.deepEqual(palettes.error,{color:'rgb(155, 36, 26)',bg:'rgb(255, 241, 238)'});
  assert.equal(palettes.hidden,'none');
  const householdNameKind=page.locator('.kind-cards button').first();
  await householdNameKind.click();
  await page.locator('#phmsFamilyStepper button[data-phms-step="2"]').click();
  assert.equal(await page.locator('#edit').getAttribute('data-phms-wizard-step'),'2');
  assert.equal(await page.locator('#name').isVisible(),true,'Medication identity is its own screen');
  await page.locator('#phmsFamilyStepper button[data-phms-step="3"]').click();
  assert.equal(await page.locator('#edit').getAttribute('data-phms-wizard-step'),'3');
  await page.locator('#phmsFamilyStepper button[data-phms-step="4"]').click();
  const reviewState=await page.evaluate(()=>{const a=document.getElementById('phmsWizardReview'),e=document.getElementById('edit'),p=document.getElementById('reviewPanel');return {step:e.dataset.phmsWizardStep,native:e.dataset.phmsNativeReview,parent:a?.parentElement?.id,hidden:a?.hidden,display:a?getComputedStyle(a).display:null,reviewClass:p?.className,reviewHidden:p?.hidden,reviewDisplay:p?getComputedStyle(p).display:null,editHidden:e.hidden,editDisplay:getComputedStyle(e).display};});
   assert.equal(await page.locator('#phmsWizardReview').isVisible(),true,'Incomplete medication can reach read-only review: '+JSON.stringify(reviewState));
  assert.equal(await page.locator('#reviewPanel').isVisible(),false,'Incomplete medication cannot show final submit');
  await page.locator('#phmsFamilyStepper button[data-phms-step="2"]').click();
  // The existing medication data and mode regressions exercise the original
  // fields together, independent of the four-screen presentation checks.
  await page.evaluate(()=>{document.getElementById('edit').removeAttribute('data-phms-wizard-step');document.getElementById('phmsWizardReview').hidden=true;});
  await page.locator('#name').fill('Losartan');
  await page.locator('#householdName').fill('ยาความดันตอนเช้า');
  await page.locator('#phmsHeaderModeToggle').click();
  assert.equal(await page.locator('#name').inputValue(),'Losartan','Label drug name must persist in detailed mode');
  assert.equal(await page.locator('#householdName').inputValue(),'ยาความดันตอนเช้า','Household name must appear in detailed mode');
  await page.locator('#phmsHeaderModeToggle').click();
  assert.equal(await page.locator('#name').inputValue(),'Losartan','Label drug name must persist in simple mode');
  assert.equal(await page.locator('#householdName').inputValue(),'ยาความดันตอนเช้า','Household name must persist in simple mode');
  console.log('BROWSER_MEDICATION_HOUSEHOLD_NAME_MODE_PASS');
  assert.match(med.href,/member=11111111-1111-4111-8111-111111111111/);
  assert.ok(med.bridge&&med.bridge.includes('synthetic-medication-token'),'Gateway token must stay in same-origin sessionStorage');
  assert.ok(!med.href.includes('synthetic-medication-token'),'Identity token must never be placed in URL');
  // An authenticated generic entry must NOT infer a patient from activePersonId.
  await page.unroute('**/functions/v1/phms-v24-medication-read');
  const many=Array.from({length:5},(_,i)=>({id:'11111111-1111-4111-8111-11111111111'+(i+1),name:'สมาชิก '+(i+1),cardColor:'#aabbcc',avatarUrl:i===0?avatarUrl:null}));
  await page.route('**/functions/v1/phms-v24-medication-read',route=>route.fulfill({
   status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},
   body:JSON.stringify({ok:true,people:many,activePersonId:member})
  }));
  await page.goto(base+'?view=medication',{waitUntil:'load'});
  await page.waitForURL(/\/phms-v24-pilot\/medication\/v2\.4\.128\.html/,{timeout:8000});
  await page.locator('#medPersonCards .phms-person-more').waitFor({state:'visible'});
  assert.equal(await page.locator('#person').inputValue(),'');
  assert.equal(await page.locator('#headerPerson').textContent(),'กรุณาเลือกบุคคล');
  assert.equal(await page.locator('#medPersonCards .phms-person-member').count(),3);
  assert.equal(await page.locator('#medPersonCards .phms-person-avatar').first().evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(170, 187, 204)');
  await page.waitForFunction(()=>{const img=document.querySelector('#medPersonCards .phms-person-avatar img');return img?.complete&&img.naturalWidth>0;},null,{timeout:8000});
  console.log('BROWSER_MEDICATION_PICKER_AVATAR_PASS');
  assert.equal(await page.locator('#medPersonCards .phms-person-member').first().evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(170, 187, 204)');
  const more=page.locator('#medPersonCards .phms-person-more');
  assert.equal(await more.evaluate(el=>getComputedStyle(el).borderTopStyle),'dashed');
  await more.click();
  assert.equal(await page.locator('#medPersonCards .phms-person-member').count(),5);
  await page.locator('#medPersonCards .phms-person-member').last().click();
  assert.equal(await page.locator('#person').inputValue(),many[4].id);
  assert.equal(await page.locator('#headerPerson').textContent(),'👤 เพิ่มยาให้: สมาชิก 5');
  assert.equal(await page.locator('#personArea').isVisible(),true);
  const medKind=page.locator('.kind-cards button').first();
  await medKind.click();assert.equal(await medKind.getAttribute('aria-pressed'),'true');
  let emptyMedDialogs=0;const emptyMedHandler=d=>{emptyMedDialogs++;void d.dismiss();};
  page.on('dialog',emptyMedHandler);await medKind.click();page.off('dialog',emptyMedHandler);
  assert.equal(emptyMedDialogs,0,'Empty medication category must not prompt');assert.equal(await medKind.getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('#reviewBtn').isDisabled(),true);
  await medKind.click();assert.equal(await medKind.getAttribute('aria-pressed'),'true');
  const groupCards=page.locator('.form-group-menu button[data-form-group]');
  assert.equal(await groupCards.count(),4);
  const methodSection=page.locator('.form-method-section');
  const typeSection=page.locator('.form-type-section');
  assert.equal(await methodSection.count(),1,'Medication method selector must have its own section');
  assert.equal(await typeSection.count(),0,'Dosage-form section must remain hidden until a method is selected');
  assert.equal(await methodSection.locator('.form-group-menu button[data-form-group]').count(),4,'All four method options appear before selection');
  assert.equal(await methodSection.locator('.form-group-card small').count(),4,'Each method choice has one short second line');
  assert.equal(await methodSection.locator('.form-group-card strong').count(),4,'Emoji and Thai method name share the first line');
  assert.equal(await methodSection.locator('.form-picker-help').count(),0,'Method section must not show technical helper text');
  const oralGroup=page.locator('.form-group-menu button[data-form-group="oral"]');
  await page.locator('#phmsFamilyStepper button[data-phms-step="2"]').click();
  assert.equal(await oralGroup.isVisible(),true,'Medication methods belong to page 2');
  // Legacy dosage-form interactions inspect all underlying controls together.
  await page.evaluate(()=>{document.getElementById('edit').removeAttribute('data-phms-wizard-step');document.getElementById('phmsWizardReview').hidden=true;});
  await oralGroup.click();
  assert.equal(await methodSection.locator('.form-group-menu button[data-form-group]').count(),0,'Selecting a method collapses the other method options');
  assert.equal(await methodSection.locator('[data-selected-method]').count(),1,'Selected method remains visible');
  assert.equal(await methodSection.locator('[data-change-method]').count(),1,'Selected method exposes a dashed change control');
  assert.equal(await methodSection.locator('[data-change-method]').evaluate(el=>getComputedStyle(el).borderTopStyle),'dashed','Change method control uses a dashed border');
  assert.equal(await typeSection.count(),1,'Dosage-form section appears after method selection');
  await methodSection.locator('[data-selected-method]').click();
  assert.equal(await typeSection.count(),0,'Tapping the selected method card deselects it');
  assert.equal(await methodSection.locator('.form-group-menu button[data-form-group]').count(),4,'Deselecting the method reopens its options');
  await page.locator('.form-group-menu button[data-form-group="oral"]').click();
  assert.equal(await typeSection.count(),1,'Method can be selected again after deselection');
  assert.equal(await typeSection.locator('.form-type-options button strong').count(),5,'Each dosage-form choice has one first line');
  assert.equal(await typeSection.locator('.form-type-options button small').count(),5,'Each dosage-form choice has one short second line');
  await methodSection.locator('[data-change-method]').click();
  assert.equal(await methodSection.locator('.form-group-menu button[data-form-group]').count(),4,'Change method expands the method options');
  assert.equal(await typeSection.count(),1,'Current dosage-form selection area remains visible while changing method');
  const localGroup=page.locator('.form-group-menu button[data-form-group="local"]');
  let emptyCategoryDialogs=0;const emptyCategoryHandler=d=>{emptyCategoryDialogs++;void d.dismiss();};
  page.on('dialog',emptyCategoryHandler);await localGroup.click();page.off('dialog',emptyCategoryHandler);
  assert.equal(emptyCategoryDialogs,0,'Changing category with no dependent data must not prompt');
  assert.equal(await methodSection.locator('.form-group-menu button[data-form-group]').count(),0,'New method selection collapses method options again');
  assert.equal(await typeSection.locator('.form-type-options button[data-choice="form"]').count(),6,'New method reveals its dosage-form choices');
  const firstForm=page.locator('.form-type-options button[data-choice="form"]').first();
  await firstForm.click();
  assert.equal(await typeSection.locator('.form-type-options button[data-choice="form"]').count(),0,'Selecting a dosage form collapses the other dosage-form options');
  assert.equal(await typeSection.locator('[data-selected-form]').count(),1,'Selected dosage form remains visible');
  assert.equal(await typeSection.locator('[data-change-form]').count(),1,'Selected dosage form exposes a dashed change control');
  assert.equal(await typeSection.locator('[data-change-form]').evaluate(el=>getComputedStyle(el).borderTopStyle),'dashed','Change dosage-form control uses a dashed border');
  await typeSection.locator('[data-selected-form]').click();
  assert.equal(await typeSection.locator('.form-type-options button[data-choice="form"]').count(),6,'Tapping the selected dosage-form card deselects it and reopens choices');
  assert.equal(await typeSection.locator('.form-type-options button[aria-pressed="true"][data-choice="form"]').count(),0,'Deselected dosage form has no active option');
  const firstLocalForm=page.locator('.form-type-options button[data-choice="form"]').first();
  await firstLocalForm.click();await page.locator('#strength').fill('0.05');
  await typeSection.locator('[data-change-form]').click();
  const secondLocalForm=page.locator('.form-type-options button[data-choice="form"]').nth(1);
  page.once('dialog',d=>d.dismiss());await secondLocalForm.click();
  assert.equal(await page.locator('#strength').inputValue(),'0.05','Cancelled dosage-form change retains dependent data');
  page.once('dialog',d=>d.accept());await secondLocalForm.click();
  assert.equal(await page.locator('#strength').count(),1,'Confirmed dosage-form change keeps the new form active');
  assert.equal(await page.locator('#strength').inputValue(),'','Confirmed dosage-form change clears old dependent data');
  await methodSection.locator('[data-change-method]').click();
  await page.locator('.form-group-menu button[data-form-group="other"]').click();
  assert.equal(await typeSection.locator('.form-type-options button[data-choice="form"]').count(),3,'Other method reveals injection, suppository, and custom forms');
  const customOption=typeSection.locator('.form-type-options button[data-value="อื่น ๆ"]');
  assert.equal(await customOption.count(),1,'Custom dosage-form option is available');
  assert.equal(await customOption.evaluate(el=>getComputedStyle(el).borderTopStyle),'dashed','Custom dosage-form option uses a dashed border');
  await customOption.click();
  assert.equal(await typeSection.locator('[data-selected-form]').count(),1,'Custom dosage form collapses after selection');
  assert.equal(await page.locator('#formOther').count(),1,'Custom dosage form reveals its own input');
  assert.match(await page.locator('#fields label[for="formOther"]').textContent(),/ชื่อรูปแบบยา/,'Custom input uses a field label, not a duplicate section heading');
  await page.locator('#formOther').fill('ยาฉีดพ่นเฉพาะทาง');
  assert.ok((await typeSection.locator('[data-selected-form]').textContent()).includes('ยาฉีดพ่นเฉพาะทาง'),'Custom entered name appears in the selected card');
  await methodSection.locator('[data-change-method]').click();
  page.once('dialog',d=>d.dismiss());await page.locator('.form-group-menu button[data-form-group="oral"]').click();
  assert.equal(await page.locator('#formOther').inputValue(),'ยาฉีดพ่นเฉพาะทาง','Cancelled method change preserves custom form data');
  page.once('dialog',d=>d.accept());await page.locator('.form-group-menu button[data-form-group="oral"]').click();
  assert.equal(await page.locator('#formOther').count(),0,'Confirmed method change clears custom form data');
  assert.equal(await typeSection.locator('.form-type-options button[data-choice="form"]').count(),5,'New method opens its own form choices');
  await methodSection.locator('[data-change-method]').click();
  let finalMethodDialogs=0;const finalMethodHandler=d=>{finalMethodDialogs++;void d.dismiss();};
  page.on('dialog',finalMethodHandler);await page.locator('.form-group-menu button[data-form-group="oral"]').click();page.off('dialog',finalMethodHandler);
  assert.equal(finalMethodDialogs,0,'Deselecting a method with no dependent data must not prompt');
  assert.equal(await typeSection.count(),0,'Deselecting the method hides dosage forms');
  assert.equal(await methodSection.locator('.form-group-menu button[data-form-group]').count(),4,'Deselected method returns to the full method list');
  console.log('MEDICATION_CATEGORY_FIRST_AND_DIRTY_CHOICE_PASS');
  // Scope and ranking are independent; ranking never changes the selected field.
  await page.evaluate(ids=>{
   window.phmsSetPersonPickerScope('medication','a'.repeat(64));
   for(let i=0;i<3;i++)window.phmsRememberPerson(ids[1]);
   window.phmsRememberPerson(ids[4]);
   const select=document.createElement('select');for(const id of ids)select.add(new Option(id,id));
   select.value='';const host=document.createElement('div');host.id='ranking-test';document.body.append(host);
   window.phmsRenderPersonPicker(host,select);
   if(select.value!=='')throw Error('ranking preselected patient');
  },many.map(x=>x.id));
  const order=await page.locator('#ranking-test .phms-person-member').evaluateAll(els=>els.map(e=>e.dataset.personValue));
  assert.deepEqual(order,[many[4].id,many[1].id,many[0].id]);
  console.log('BROWSER_MEDICATION_EXPLICIT_PERSON_PICKER_PASS');
  // A failed authenticated handoff must not fall through to sample patients.
  await page.unroute('**/functions/v1/phms-v24-medication-read');
  await page.route('**/functions/v1/phms-v24-medication-read',route=>route.fulfill({
   status:401,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},
   body:JSON.stringify({ok:false,error:'unauthenticated'})
  }));
  await page.goto(base+'?view=medication&member='+member,{waitUntil:'load'});
  await page.waitForURL(/\/phms-v24-pilot\/medication\/v2\.4\.128\.html/,{timeout:8000});
  await page.waitForFunction(()=>document.getElementById('connectLine')?.hidden===false,{timeout:8000});
  assert.equal(await page.locator('#person').count(),0,'Production failure cannot show sample patient picker');
  assert.equal(await page.locator('#saveDraft').isDisabled(),true,'Production failure must disable draft save');
  assert.match(await page.locator('#lineHint').textContent(),/ยังไม่เปิดให้บันทึกจริง/);
  assert.equal(await page.locator('#lineHint').getAttribute('data-state'),'error');
  assert.equal(await page.locator('#lineHint').isVisible(),true);
  assert.equal(await page.locator('#requiredLegend').isVisible(),false);
  assert.equal(await page.locator('#edit > header').isVisible(),true);
  assert.equal(await page.locator('html').getAttribute('data-phms-access'),'blocked');
  assert.equal(await page.locator('#headerPerson').textContent(),'ไม่สามารถโหลดข้อมูลได้');
  await context.close();
 }
 console.log('BROWSER_MEDICATION_GATEWAY_PASS');
 console.log('BROWSER_UI_SMOKE_PASS');
} finally {
 if(browser) await browser.close();
 await new Promise(ok=>server.close(ok));
}
