import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium} from 'playwright';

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
const base='http://127.0.0.1:'+server.address().port+'/phms-v24-pilot/medication/index.html?preview=1';
let browser;
try{
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844},locale:'th-TH'});
 const page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.stack||error.message));
 await page.goto(base,{waitUntil:'load'});
 await page.waitForSelector('#medPersonCards .phms-person-member',{state:'visible'});
 assert.equal(await page.locator('#saveDraft').isVisible(),false,'Save draft must be hidden before person, type and name are ready');

 await page.evaluate(value=>{const select=document.getElementById('person');select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));},'ผู้ป่วยตัวอย่าง 1');
 await page.waitForSelector('#fields button[data-choice="kind"]',{state:'visible'});
 assert.equal(await page.locator('#saveDraft').isVisible(),false,'Save draft must remain hidden before a medication type is chosen');
 await page.locator('#fields button[data-choice="kind"]').first().click();
 await page.waitForSelector('#fields [data-key="name"]',{state:'visible'});
 assert.equal(await page.locator('#saveDraft').isVisible(),false,'Save draft must remain hidden until the medicine name is entered');

 await page.locator('#fields [data-key="name"]').fill('ยาทดสอบคนที่หนึ่ง');
 await page.waitForFunction(()=>getComputedStyle(document.getElementById('saveDraft')).display!=='none');
 await page.locator('#saveDraft').click();
 await page.waitForFunction(()=>document.getElementById('draftFeedback').textContent.includes('บันทึกร่างในหน้านี้แล้ว'));
 assert.match(await page.locator('#openDraft').textContent(),/\(1\)/);

 // Draft library offers details and a true new-form action.
 await page.locator('#openDraft').click();
 await page.waitForFunction(()=>document.getElementById('medDraftDialog').open);
 await page.locator('.draft-item-details summary').first().click();
 await page.waitForFunction(()=>document.querySelector('.draft-item-details p')?.textContent.includes('ประเภท:'));
 const details=await page.locator('.draft-item-details p').first().textContent();
 assert.match(details,/ประเภท:/);
 assert.match(details,/รูปภาพ:/);
 await page.locator('#newMedicationFromDraft').click();
 await page.waitForFunction(()=>!document.getElementById('medDraftDialog').open);
 await page.locator('#fields button[data-choice="kind"]').first().click();
 await page.locator('#fields [data-key="name"]').fill('ยาทดสอบคนที่หนึ่ง รุ่นสอง');
 await page.locator('#saveDraft').click();
 await page.waitForFunction(()=>document.getElementById('draftFeedback').textContent.includes('บันทึกร่างในหน้านี้แล้ว'));
 assert.match(await page.locator('#openDraft').textContent(),/\(2\)/);

 // Required type cannot be toggled off; optional choice cards can.
 const selectedKind=page.locator('#fields button[data-choice="kind"][aria-pressed="true"]').first();
 await selectedKind.click();
 assert.match(await page.locator('#errors').textContent(),/จำเป็นต้องเลือกไว้/);
 assert.equal(await page.locator('#fields button[data-choice="kind"][aria-pressed="true"]').count(),1);

 const optional=page.locator('#fields button[data-choice][data-required="false"]');
 let optionalIndex=-1;
 for(let i=0;i<await optional.count();i++){if(await optional.nth(i).isVisible()){optionalIndex=i;break;}}
 assert.notEqual(optionalIndex,-1,'At least one optional choice must be rendered for toggle behavior');
 const optionalKey=await optional.nth(optionalIndex).getAttribute('data-choice');
 const optionalValue=await optional.nth(optionalIndex).getAttribute('data-value');
 const optionalSelector='#fields button[data-choice="'+optionalKey+'"][data-value="'+optionalValue.replaceAll('"','\\\"')+'"]';
 await page.locator(optionalSelector).click();
 assert.equal(await page.locator(optionalSelector).getAttribute('aria-pressed'),'true');
 await page.locator(optionalSelector).click();
 assert.equal(await page.locator(optionalSelector).getAttribute('aria-pressed'),'false','Tapping the same optional choice again must clear it');

 // Each person has an isolated in-memory form and draft list.
 await page.evaluate(value=>{const select=document.getElementById('person');select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));},'ผู้ป่วยตัวอย่าง 2');
 await page.waitForSelector('#fields button[data-choice="kind"]',{state:'visible'});
 await page.locator('#fields button[data-choice="kind"]').first().click();
 await page.waitForSelector('#fields [data-key="name"]',{state:'visible'});
 assert.equal(await page.locator('#fields [data-key="name"]').inputValue(),'','A new person must not inherit prior medication data');

 await page.evaluate(value=>{const select=document.getElementById('person');select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));},'ผู้ป่วยตัวอย่าง 1');
 await page.waitForFunction(()=>document.querySelector('#fields [data-key="name"]')?.value==='ยาทดสอบคนที่หนึ่ง รุ่นสอง');
 assert.match(await page.locator('#openDraft').textContent(),/\(2\)/);
 assert.deepEqual(errors,[]);
 console.log('PHMS_MEDICATION_DRAFT_UI_OK',JSON.stringify({details,optionalKey,optionalValue,draftCount:2,scriptErrors:errors}));
 await context.close();
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
