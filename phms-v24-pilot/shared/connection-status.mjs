/* PHMS Shared Connection & Access v1 — no patient selection or write authorization. */
(function(){
 const messages={sdk:'กำลังเปิด LINE… (ขั้นที่ 1/3)',login:'กำลังยืนยันตัวตนกับ LINE… (ขั้นที่ 2/3)',people:'กำลังตรวจสิทธิ์และรายชื่อบุคคล… (ขั้นที่ 3/3)',catalog:'กำลังโหลดข้อมูลโรงพยาบาล…',drafts:'กำลังโหลดร่างข้อมูลยา…'};
 const errors={unauthenticated:'การเข้าสู่ระบบ LINE หมดอายุหรือยืนยันไม่ผ่าน',feature_not_released:'บัญชี LINE นี้ยังไม่ได้รับสิทธิ์ใช้งานฟอร์มนี้',members_timeout:'โหลดรายชื่อบุคคลนานเกินไป กรุณาลองเปิดใหม่',members_unavailable:'ยังโหลดรายชื่อสมาชิกไม่ได้ กรุณาลองเปิดใหม่',no_people:'บัญชี LINE นี้ยังไม่มีสิทธิ์เพิ่มข้อมูลให้สมาชิกในครอบครัว',invalid_member:'บุคคลที่เลือกจาก LINE ไม่อยู่ในรายการที่ได้รับอนุญาต กรุณากลับไปเลือกใหม่'};
 function controller(el){
  let generation=0,warningTimer=null,retryTimer=null,explicitMessage=null,explicitState=null;
  function stop(){generation++;clearTimeout(warningTimer);clearTimeout(retryTimer);warningTimer=retryTimer=null;}
  function set(state,message){stop();el.dataset.state=state;el.hidden=state==='ready';el.textContent=message||'';explicitMessage=el.textContent;explicitState=state;}
  function show(phase,message){set('loading','⏳ '+(message||messages[phase]||'กำลังโหลดข้อมูล…'));const current=generation;
   warningTimer=setTimeout(()=>{if(current!==generation)return;const advice=document.createElement('span');advice.className='phms-loading-advice';advice.textContent='ใช้เวลานานกว่าปกติ กำลังตรวจสอบอยู่…';el.append(advice);},3500);
   retryTimer=setTimeout(()=>{if(current!==generation)return;const retry=document.createElement('button');retry.type='button';retry.className='secondary phms-loading-retry';retry.textContent='🔄 ลองเปิดใหม่';retry.addEventListener('click',()=>location.reload());el.append(retry);},9000);
  }
  function fail(message){set('error',message);}
  function ready(message){set('ready',message);}
  function observeLegacy(){
   const sync=()=>{
    if(el.classList.contains('phms-preview-banner')){el.dataset.state='preview';el.hidden=false;return;}
    const t=el.textContent||'';
    if(t===explicitMessage){el.dataset.state=explicitState;el.hidden=explicitState==='ready';return;}
    // Legacy appointment callers assign status text; preserve explicit loading/error states.
    if(t.startsWith('⏳ ')){el.dataset.state='loading';el.hidden=false;return;}
    const state=/ไม่สำเร็จ|ไม่พร้อม|ไม่ได้|ข้อผิดพลาด|ล้มเหลว|นานเกินไป|หมดอายุ|ยืนยันไม่ผ่าน|ยังไม่อยู่|ไม่พบสิทธิ์|ไม่มีสิทธิ์|ไม่ได้รับอนุญาต|ไม่อยู่ในรายการ/.test(t)?'error':/กำลัง|โหลด|ตรวจสอบการเชื่อมต่อ/.test(t)?'loading':'ready';
    el.dataset.state=state;el.hidden=state==='ready';
   };
   new MutationObserver(sync).observe(el,{childList:true,characterData:true,subtree:true});
   sync();
  }
  return {show,stop,fail,ready,observeLegacy};
 }
 function timeout(p,ms){return new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('startup_timeout')),ms);Promise.resolve(p).then(v=>{clearTimeout(t);resolve(v)},e=>{clearTimeout(t);reject(e)});});}
 async function openLine(id,status){
  status.show('sdk');
  if(!window.liff){await timeout(new Promise((resolve,reject)=>{const sdk=document.createElement('script');sdk.src='https://static.line-scdn.net/liff/edge/2/sdk.js';sdk.onload=resolve;sdk.onerror=reject;document.head.append(sdk);}),8000);}
  status.show('login');
  await timeout(window.liff.init({liffId:id,withLoginOnExternalBrowser:false}),12000);
  return window.liff;
 }
 async function readPeople(endpoint,token){
  if(!endpoint||!token)return {ok:false,error:'unauthenticated'};
  const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),12000);
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({action:'person_options'}),signal:controller.signal});
   const data=await response.json().catch(()=>null);
   if(response.status===401)return {ok:false,error:'unauthenticated'};
   if(!response.ok||data?.ok!==true||!Array.isArray(data.people))return {ok:false,error:data?.error||'members_unavailable'};
   const people=data.people.filter(x=>/^[0-9a-f-]{36}$/i.test(x?.id)&&typeof x.name==='string');
   return {ok:true,people,activePersonId:people.some(x=>x.id===data.activePersonId)?data.activePersonId:''};
  }catch(error){return {ok:false,error:error?.name==='AbortError'?'members_timeout':'members_unavailable'};}
  finally{clearTimeout(deadline);}
 }
 // Access gate is separate from banner state. Only explicit successful initialization
 // (or intentional, non-production preview) may reveal the form body.
 function gate(state){
  if(!['pending','ready','preview','blocked'].includes(state))return;
  document.documentElement.dataset.phmsAccess=state;
 }
 function retry(status){const button=document.createElement('button');button.type='button';button.className='secondary phms-loading-retry';button.textContent='🔄 ลองเปิดใหม่';button.addEventListener('click',()=>location.reload());status.append(button);}
 window.phmsConnection={controller,openLine,readPeople,gate,retry,errorMessage:code=>errors[code]||errors.members_unavailable};
})();
