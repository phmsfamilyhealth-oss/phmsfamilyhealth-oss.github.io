import test from 'node:test';
import assert from 'node:assert/strict';
import {makeLiffAppointmentDraftClient} from './liff-appointment-draft-client.mjs';

const person='00000000-0000-4000-8000-000000000001';
const draftId='00000000-0000-4000-8000-000000000002';

test('draft client sends the LINE bearer token and person-scoped list action',async()=>{
 let captured;
 const client=makeLiffAppointmentDraftClient({
  liff:{getIDToken:()=> 'line-id-token'},
  endpoint:'https://example.supabase.co/functions/v1/phms-v24-appointment-confirm',
  fetchImpl:async(url,options)=>{captured={url,options};return {ok:true,json:async()=>({ok:true,drafts:[]})};}
 });
 const result=await client('draft_list',{selectedPersonCode:person});
 assert.deepEqual(result,{ok:true,drafts:[]});
 assert.equal(captured.options.method,'POST');
 assert.equal(captured.options.headers.authorization,'Bearer line-id-token');
 assert.deepEqual(JSON.parse(captured.options.body),{action:'draft_list',selectedPersonCode:person});
 assert.equal(captured.options.cache,'no-store');
});

test('draft client requires a verified selected person and a UUID for individual drafts',async()=>{
 const client=makeLiffAppointmentDraftClient({
  liff:{getIDToken:()=> 'token'},
  endpoint:'https://example.supabase.co/functions/v1/phms-v24-appointment-confirm',
  fetchImpl:async()=>({ok:true,json:async()=>({ok:true})})
 });
 await assert.rejects(()=>client('draft_list',{}),/person_required/);
 await assert.rejects(()=>client('draft_get',{selectedPersonCode:person,draftId:'not-a-uuid'}),/invalid_draft_id/);
 await assert.rejects(()=>client('unknown',{selectedPersonCode:person}),/unsupported_draft_action/);
});

test('draft client validates save payload and photo slot contract before network access',async()=>{
 let calls=0;
 const client=makeLiffAppointmentDraftClient({
  liff:{getIDToken:()=> 'token'},
  endpoint:'https://example.supabase.co/functions/v1/phms-v24-appointment-confirm',
  fetchImpl:async()=>{calls++;return {ok:true,json:async()=>({ok:true})};}
 });
 await assert.rejects(()=>client('draft_save',{selectedPersonCode:person,draftId,payload:{version:1}}),/invalid_draft/);
 await assert.rejects(()=>client('draft_photo_put',{selectedPersonCode:person,draftId,slot:'wrong',mimeType:'image/jpeg',base64:'AA=='}),/invalid_photo/);
 assert.equal(calls,0);
});

test('draft client propagates server authorization errors without exposing client-supplied actor IDs',async()=>{
 let body;
 const client=makeLiffAppointmentDraftClient({
  liff:{getIDToken:()=> 'token'},
  endpoint:'https://example.supabase.co/functions/v1/phms-v24-appointment-confirm',
  fetchImpl:async(_url,options)=>{body=JSON.parse(options.body);return {ok:false,status:403,json:async()=>({ok:false,error:'permission_denied'})};}
 });
 await assert.rejects(()=>client('draft_delete',{selectedPersonCode:person,draftId}),/permission_denied/);
 assert.deepEqual(Object.keys(body).sort(),['action','draftId','selectedPersonCode']);
});

test('draft client rejects non-HTTPS or unrelated endpoints',()=>{
 assert.throws(()=>makeLiffAppointmentDraftClient({liff:{getIDToken:()=> 'token'},endpoint:'http://example.supabase.co/functions/v1/phms-v24-appointment-confirm'}),/unsafe_draft_endpoint/);
 assert.throws(()=>makeLiffAppointmentDraftClient({liff:{getIDToken:()=> 'token'},endpoint:'https://example.supabase.co/functions/v1/other'}),/unsafe_draft_endpoint/);
});
