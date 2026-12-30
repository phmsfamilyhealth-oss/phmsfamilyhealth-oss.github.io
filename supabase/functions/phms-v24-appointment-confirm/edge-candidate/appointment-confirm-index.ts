// PHMS v2.4 secure appointment persistence candidate.
// All authorization is server-side; the browser never supplies actor/family IDs.
import {createClient} from 'npm:@supabase/supabase-js@2';
import postgres from 'npm:postgres@3.4.7';
import {makePhmsLineIdentityAdapter} from '../contracts/phms-line-identity-adapter.mjs';
import {makePhmsPersonResolver} from '../contracts/phms-person-resolver.mjs';
import {makePhmsAuthorityAdapter} from '../contracts/phms-private-authority.mjs';

const ORIGIN='https://phmsfamilyhealth-oss.github.io';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isoDate=/^\d{4}-\d{2}-\d{2}$/;
const isoTime=/^([01]\d|2[0-3]):[0-5]\d$/;
const env=name=>(Deno.env.get(name)||'').trim();
const reply=(status,payload)=>new Response(JSON.stringify(payload),{status,headers:{
 'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'
}});
const serviceKey=()=>{if(env('SUPABASE_SERVICE_ROLE_KEY'))return env('SUPABASE_SERVICE_ROLE_KEY');
 try{return JSON.parse(env('SUPABASE_SECRET_KEYS'))?.default||''}catch{return ''}};
const digest=async text=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
async function deterministicId(actor,person,key){
 const bytes=(await digest('phms-v24-appointment:'+actor+':'+person+':'+key)).slice(0,16);
 bytes[6]=(bytes[6]&15)|80;bytes[8]=(bytes[8]&63)|128;
 const x=hex(bytes);return x.slice(0,8)+'-'+x.slice(8,12)+'-'+x.slice(12,16)+'-'+x.slice(16,20)+'-'+x.slice(20);
}
const str=(v,max)=>typeof v==='string'&&v.length<=max?v.trim():null;
const text=(v,max)=>v==null?'':str(v,max);
const arr=x=>Array.isArray(x)?x:null;
function normalizeDraft(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 if(!['booked','walk_in','historical'].includes(raw.scenario))return null;
 const date=str(raw.date,10),time=raw.time_known===true?str(raw.time,5):null;
 if(!date||!isoDate.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||
   new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||
   typeof raw.time_known!=='boolean'||(raw.time_known&&!isoTime.test(time||''))||
   (!raw.time_known&&raw.time))return null;
 if(raw.documents?.length||raw.document_metadata?.length)return null;
 const purpose=str(raw.purpose,160),selection=raw.provider_selection,details=raw.extended_details||{};
 // Verified organizations use UUIDs. Names entered by the household remain
 // appointment-scoped (organization_id=NULL), never promoted to global master.
 const orgId=String(selection?.organizationId||'');
 const manualHospital=str(raw.hospital,160);
 const manualOrg=!orgId&&!!manualHospital&&manualHospital.length>=2&&
   !/[\\u0000-\\u001f\\u007f]/.test(manualHospital);
 if(!purpose||!selection||typeof selection!=='object'||!(UUID.test(orgId)||manualOrg)||
   !details||typeof details!=='object'||Array.isArray(details))return null;
 if(manualOrg&&(selection.unitId||selection.clinicianId))return null;
 for(const k of ['department','doctor'])if(text(raw[k],160)===null)return null;
 for(const k of ['unitId','clinicianId'])if(selection[k]&&!UUID.test(selection[k]))return null;
 const fields=['hospital_hn','hospital_vn','location_detail','contact_phone','care_topic',
 'coverage_type','visit_outcome_notes','diagnosis_summary','treatment_summary',
 'test_results_summary','medication_plan_notes','next_steps','walk_in_reason'];
 for(const k of fields)if(text(details[k],1500)===null)return null;
 const lead=Number(details.arrival_lead_minutes??0);
 if(!Number.isInteger(lead)||lead<0||lead>720)return null;
 if(details.walk_in_reason&&!['queue_full','hospital_advised','no_booking','urgent','other'].includes(details.walk_in_reason))return null;
 const checklist=arr(raw.preparation_items)||[];
 if(checklist.length>30||checklist.some(t=>!t||!str(t.title,160)))return null;
 const tests=arr(raw.procedure_items)||[];
 if(tests.length>30||tests.some(t=>!str(t,160)))return null;
 if(raw.journey_details?.main?.photos?.length||raw.journey_details?.steps?.some(x=>x.photos?.length))return null;
 return {date,time,purpose,selection,details,lead,checklist,tests,raw};
}

// Appointment photo handling: private storage and linked medical records.
// Re-authenticate LINE and check authorization per person and appointment on every call.
async function appointmentPhotoAction(body,actor){
 const personCode=body?.selectedPersonCode,appointmentId=body?.appointmentId;
 if(!UUID.test(personCode||'')||!UUID.test(appointmentId||''))return reply(400,{ok:false,error:'invalid_request'});
 const person=await resolvePerson(actor.userId,personCode);
 if(!person)return reply(403,{ok:false,error:'permission_denied'});
 const appointment=await db.unsafe('select id,person_id,organization_id,planned_visit_date from public.appointments where id=$1::uuid and family_person_id=$2::uuid and deleted_at is null limit 1',[appointmentId,person.familyPersonId]);
 if(appointment.length!==1)return reply(404,{ok:false,error:'appointment_not_found'});
 const a=appointment[0],bucket='phms-medical-sources';
 if(body.action==='appointment_photo_list'){
  const found=await db.unsafe("select d.id,d.original_filename,d.mime_type,d.storage_path from public.medical_documents d join public.appointment_document_links l on l.medical_document_id=d.id where l.appointment_id=$1::uuid and d.person_id=$2::uuid and d.deleted_at is null and d.document_type='appointment_notice' order by d.created_at",[appointmentId,person.personId]);
  const photos=[];
  for(const row of found){
   if(!row.storage_path)continue;
   const signed=await client.storage.from(bucket).createSignedUrl(row.storage_path,120);
   if(!signed.error&&signed.data?.signedUrl)photos.push({id:row.id,name:row.original_filename,url:signed.data.signedUrl});
  }
  return reply(200,{ok:true,photos});
 }
 const position=Number(body.position),mimeType=body.mimeType;
 if(!Number.isInteger(position)||position<1||position>2||!['image/jpeg','image/png','image/webp'].includes(mimeType)||typeof body.base64!=='string'||body.base64.length>2800000||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.base64))return reply(400,{ok:false,error:'invalid_photo'});
 const path='appointments/'+person.familyPersonId+'/'+appointmentId+'/notice-'+position+'.'+({ 'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[mimeType]);
 const existing=await db.unsafe("select d.id from public.medical_documents d join public.appointment_document_links l on l.medical_document_id=d.id where l.appointment_id=$1::uuid and d.storage_bucket=$2 and d.storage_path=$3 and d.deleted_at is null limit 1",[appointmentId,bucket,path]);
 if(existing.length)return reply(200,{ok:true,documentId:existing[0].id,replayed:true});
 let bytes;
 try{bytes=Uint8Array.from(atob(body.base64),x=>x.charCodeAt(0))}catch{return reply(400,{ok:false,error:'invalid_photo'})}
 if(bytes.length<16||bytes.length>2*1024*1024)return reply(413,{ok:false,error:'photo_size'});
 const valid=mimeType==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mimeType==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80;
 if(!valid)return reply(400,{ok:false,error:'invalid_photo_type'});
 const upload=await client.storage.from(bucket).upload(path,bytes,{contentType:mimeType,upsert:false});
 if(upload.error){
  const retry=await db.unsafe("select d.id from public.medical_documents d join public.appointment_document_links l on l.medical_document_id=d.id where l.appointment_id=$1::uuid and d.storage_path=$2 and d.deleted_at is null limit 1",[appointmentId,path]);
  if(retry.length)return reply(200,{ok:true,documentId:retry[0].id,replayed:true});
  return reply(503,{ok:false,error:'photo_storage_unavailable'});
 }
 try{
  const docId=crypto.randomUUID(),name=String(body.fileName||'รูปใบนัด').slice(0,200);
  await db.begin(async tx=>{
   await tx.unsafe("insert into public.medical_documents(id,person_id,organization_id,document_type,document_date,title,storage_bucket,storage_path,source_channel,original_filename,mime_type,uploaded_by,metadata) values($1::uuid,$2::uuid,$3::uuid,'appointment_notice',$4::date,'รูปใบนัด',$5,$6,'line_liff',$7,$8,$9::uuid,$10::jsonb)",[docId,person.personId,a.organization_id,a.planned_visit_date,bucket,path,name,mimeType,actor.userId,db.json({appointment_id:appointmentId,position})]);
   await tx.unsafe("insert into public.appointment_document_links(appointment_id,medical_document_id,link_kind,usage_relation,created_by) values($1::uuid,$2::uuid,'source','origin',$3::uuid)",[appointmentId,docId,actor.userId]);
  });
  return reply(200,{ok:true,documentId:docId});
 }catch(e){
  console.error('phms_notice_link_failed',String(e?.code||'unknown'));
  await client.storage.from(bucket).remove([path]);
  return reply(503,{ok:false,error:'photo_link_unavailable'});
 }
}


const DRAFT_BUCKET='phms-medical-sources';
async function handleSystemDraft(body,actor){
 const personCode=body?.selectedPersonCode;
 if(!UUID.test(personCode||''))return reply(400,{ok:false,error:'person_required'});
 // Only users with current create + view permission can access a person's draft.
 const person=await resolvePerson(actor.userId,personCode);
 if(!person)return reply(403,{ok:false,error:'permission_denied'});
 const legacyDraftId=await deterministicId(actor.userId,person.familyPersonId,'server-draft-v1');
 const action=body.action;
 // Preserve existing single-draft records; newer clients send a distinct UUID for each appointment.
 const draftId=body.draftId===undefined?legacyDraftId:body.draftId;
 if(action!=='draft_list'&&!UUID.test(draftId||''))return reply(400,{ok:false,error:'invalid_draft_id'});
 if(action==='draft_list'){
  const rows=await db.unsafe('select id,payload,updated_at from private.phms_appointment_wizard_drafts where actor_user_id=$1::uuid and person_id=$2::uuid and expires_at>now() order by updated_at desc limit 50',[actor.userId,person.personId]);
  return reply(200,{ok:true,drafts:rows.map(x=>({
   id:x.id,updatedAt:x.updated_at,
   title:String(x.payload?.fields?.purpose||'ยังไม่ตั้งชื่อนัด').slice(0,80),
   date:String(x.payload?.fields?.date||'').slice(0,10),
   scenario:['booked','walk_in','historical'].includes(x.payload?.fields?.scenario)?x.payload.fields.scenario:'booked',
   detail:x.payload?.fields?.detail==='full'?'full':'simple',
   hospital:String(x.payload?.fields?.hospital||'').slice(0,120)
  }))});
 }
 const current=async()=>await db.unsafe('select id,payload,updated_at from private.phms_appointment_wizard_drafts where id=$1::uuid and actor_user_id=$2::uuid and person_id=$3::uuid and expires_at>now() limit 1',[draftId,actor.userId,person.personId]);
 if(action==='draft_get'){
  const rows=await current();
  if(!rows.length)return reply(200,{ok:true,draft:null});
  const payload=rows[0].payload,photos=[];
  for(const item of (Array.isArray(payload.photos)?payload.photos:[])){
   if(typeof item.path!=='string'||!item.path.startsWith('drafts/'+actor.userId+'/'+person.familyPersonId+'/'+draftId+'/'))continue;
   const signed=await client.storage.from(DRAFT_BUCKET).createSignedUrl(item.path,120);
   if(!signed.error&&signed.data?.signedUrl)photos.push({slot:item.slot,name:item.name||'รูป',url:signed.data.signedUrl,mimeType:item.mimeType||'image/jpeg'});
  }
  return reply(200,{ok:true,draftId, draft:{...payload,photos},updatedAt:rows[0].updated_at});
 }
 if(action==='draft_delete'){
  const rows=await current();
  if(rows.length){
   const paths=(Array.isArray(rows[0].payload.photos)?rows[0].payload.photos:[]).map(x=>x.path).filter(x=>typeof x==='string'&&x.startsWith('drafts/'+actor.userId+'/'+person.familyPersonId+'/'+draftId+'/'));
   await db.unsafe('delete from private.phms_appointment_wizard_drafts where id=$1::uuid and actor_user_id=$2::uuid and person_id=$3::uuid',[draftId,actor.userId,person.personId]);
   if(paths.length)await client.storage.from(DRAFT_BUCKET).remove(paths);
  }
  return reply(200,{ok:true});
 }
 if(action==='draft_save'){
  const input=body.payload;
  if(!input||typeof input!=='object'||Array.isArray(input)||input.version!==1||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields))return reply(400,{ok:false,error:'invalid_draft'});
  const content={version:1,fields:input.fields,checklist:Array.isArray(input.checklist)?input.checklist.slice(0,30):[],
   procedures:Array.isArray(input.procedures)?input.procedures.slice(0,30):[],
   contactPhones:Array.isArray(input.contactPhones)?input.contactPhones.slice(0,12):[],
   journey:input.journey&&typeof input.journey==='object'?input.journey:{},appointmentId:typeof input.appointmentId==='string'?input.appointmentId:'',
   uploadedSlots:Array.isArray(input.uploadedSlots)?input.uploadedSlots.slice(0,2):[],
   photos:[]};
  if(JSON.stringify(content).length>100000)return reply(413,{ok:false,error:'draft_too_large'});
  const previous=await current();
  content.photos=Array.isArray(previous[0]?.payload?.photos)?previous[0].payload.photos:[];
  await db.unsafe('insert into private.phms_appointment_wizard_drafts(id,actor_user_id,person_id,payload,updated_at,expires_at) values($1::uuid,$2::uuid,$3::uuid,$4::jsonb,now(),now()+interval \'30 days\') on conflict(id) do update set payload=excluded.payload,updated_at=now(),expires_at=excluded.expires_at where private.phms_appointment_wizard_drafts.actor_user_id=$2::uuid and private.phms_appointment_wizard_drafts.person_id=$3::uuid',[draftId,actor.userId,person.personId,db.json(content)]);
  return reply(200,{ok:true,draftId,photoCount:content.photos.length});
 }
 if(action==='draft_photo_put'){
  const slot=String(body.slot||''),mimeType=String(body.mimeType||'');
  if(!/^(notice-[12]|main-[1-5]|step-[0-9]{1,2}-[1-5])$/.test(slot)||!['image/jpeg','image/png','image/webp'].includes(mimeType)||typeof body.base64!=='string'||body.base64.length>2800000||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.base64))return reply(400,{ok:false,error:'invalid_photo'});
  const rows=await current();if(!rows.length)return reply(404,{ok:false,error:'draft_not_found'});
  let bytes;try{bytes=Uint8Array.from(atob(body.base64),c=>c.charCodeAt(0))}catch{return reply(400,{ok:false,error:'invalid_photo'})}
  if(bytes.length<16||bytes.length>2*1024*1024)return reply(413,{ok:false,error:'photo_too_large'});
  const valid=mimeType==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mimeType==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80;
  if(!valid)return reply(400,{ok:false,error:'invalid_photo_type'});
  const ext=mimeType==='image/png'?'png':mimeType==='image/webp'?'webp':'jpg';
  const path='drafts/'+actor.userId+'/'+person.familyPersonId+'/'+draftId+'/'+slot+'.'+ext;
  const existingPhotos=Array.isArray(rows[0].payload.photos)?rows[0].payload.photos:[];
  const old=existingPhotos.find(x=>x.slot===slot);
  const uploaded=await client.storage.from(DRAFT_BUCKET).upload(path,bytes,{contentType:mimeType,upsert:true});
  if(uploaded.error)return reply(503,{ok:false,error:'draft_photo_storage_unavailable'});
  const item={slot,path,name:String(body.fileName||'รูป').slice(0,200),mimeType};
  const next=[...existingPhotos.filter(x=>x.slot!==slot),item];
  await db.unsafe('update private.phms_appointment_wizard_drafts set payload=jsonb_set(payload,\'{photos}\',$1::jsonb,true),updated_at=now() where id=$2::uuid and actor_user_id=$3::uuid and person_id=$4::uuid',[db.json(next),draftId,actor.userId,person.personId]);
  if(old?.path&&old.path!==path)await client.storage.from(DRAFT_BUCKET).remove([old.path]);
  return reply(200,{ok:true,slot});
 }
 return reply(400,{ok:false,error:'unsupported_action'});
}

let db=null,client=null,verifyLine=null,authority=null,resolvePerson=null;
try{
 if(env('SUPABASE_URL')&&env('SUPABASE_DB_URL')&&serviceKey()){
  client=createClient(env('SUPABASE_URL'),serviceKey(),{auth:{persistSession:false,autoRefreshToken:false}});
  db=postgres(env('SUPABASE_DB_URL'),{max:3,prepare:false,connect_timeout:5,idle_timeout:10});
  const query=async(q,parameters)=>({rows:await db.unsafe(q,parameters)});
  authority=makePhmsAuthorityAdapter(query);
  verifyLine=makePhmsLineIdentityAdapter({supabase:client,channelId:'2011619364',fetchImpl:fetch,onReject:code=>console.warn('phms_appointment_auth_rejected',code)});
  resolvePerson=makePhmsPersonResolver({supabase:client,centralCanAccess:authority.centralCanAccess});
 }
}catch(e){console.error('phms_appointment_writer_configuration_failed');db=null;}
Deno.serve(async request=>{
 const origin=request.headers.get('origin');
 if(origin&&origin!==ORIGIN)return reply(403,{ok:false,error:'origin_not_allowed'});
 const cors=r=>{if(!origin)return r;const headers=new Headers(r.headers);
  headers.set('access-control-allow-origin',ORIGIN);headers.set('vary','Origin');
  return new Response(r.body,{status:r.status,headers});};
 if(request.method==='OPTIONS')return origin===ORIGIN?new Response(null,{status:204,headers:{
  'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, OPTIONS',
  'access-control-allow-headers':'authorization, content-type','access-control-max-age':'300','vary':'Origin'
 }}):reply(403,{ok:false,error:'origin_not_allowed'});
 if(request.method!=='POST')return cors(reply(405,{ok:false,error:'method_not_allowed'}));
 if(!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type')||''))
  return cors(reply(415,{ok:false,error:'invalid_content_type'}));
 if(!db||!verifyLine||!authority||!resolvePerson)return cors(reply(503,{ok:false,error:'service_not_configured'}));
 const bearer=/^Bearer ([^\s]+)$/.exec(request.headers.get('authorization')||'')?.[1];
 if(!bearer)return cors(reply(401,{ok:false,error:'unauthenticated'}));
 let body;
 try{const input=await request.text();if(new TextEncoder().encode(input).length>(input.includes('"action":"appointment_photo_put"')||input.includes('"action":"draft_photo_put"')?3100000:140000))
   return cors(reply(413,{ok:false,error:'payload_too_large'}));body=JSON.parse(input);
 }catch{return cors(reply(400,{ok:false,error:'invalid_json'}));}
 try{
  const actor=await verifyLine(bearer);
  if(!actor?.userId)return cors(reply(401,{ok:false,error:'unauthenticated'}));
  if(await authority.isReleaseEnabled(actor.userId)!==true)
   return cors(reply(404,{ok:false,error:'feature_not_released'}));
  if(body?.action==='capabilities')
   return cors(reply(200,{ok:true,canSave:true,canUploadAppointmentPhotos:true}));
  if(['appointment_photo_put','appointment_photo_list'].includes(body?.action))
   return cors(await appointmentPhotoAction(body,actor));
  if(['draft_list','draft_get','draft_save','draft_delete','draft_photo_put'].includes(body?.action))
   return cors(await handleSystemDraft(body,actor));
  if(!UUID.test(body?.selectedPersonCode||'')||!UUID.test(body?.operationKey||''))
   return cors(reply(400,{ok:false,error:'invalid_request'}));
  const person=await resolvePerson(actor.userId,body.selectedPersonCode);
  if(!person)return cors(reply(403,{ok:false,error:'permission_denied'}));
  const draft=normalizeDraft(body.draft);
  if(!draft)return cors(reply(422,{ok:false,error:'invalid_appointment'}));
  const id=await deterministicId(actor.userId,person.familyPersonId,body.operationKey);
  const payloadDigest=hex(await digest(JSON.stringify(draft.raw)));
  const result=await db.begin(async tx=>{
   const existing=await tx.unsafe(
    'select a.id,p.payload_sha256 from public.appointments a left join private.phms_v24_appointment_form_payloads p on p.appointment_id=a.id where a.id=$1::uuid and a.created_by=$2::uuid and a.family_person_id=$3::uuid',
    [id,actor.userId,person.familyPersonId]);
   if(existing.length){
    if(existing[0].payload_sha256!==payloadDigest)throw Error('idempotency_conflict');
    return {appointmentId:id,replayed:true};
   }
   const verifiedId=String(draft.selection.organizationId||'');
   const organization=verifiedId?await tx.unsafe(
    'select id,name,display_name from public.healthcare_organizations where id=$1::uuid and deleted_at is null limit 1',
    [verifiedId]):[];
   if(verifiedId&&organization.length!==1)throw Error('invalid_provider');
   const selectedOrganization=organization[0]||null;
   // Store the patient's entered provider name in this appointment only.
   // Server-side permission, feature gate and idempotent person-scoped writes
   // are unchanged. Never create or impersonate a verified master record. 
   let unit=null,clinician=null;
   if(draft.selection.unitId){
    const units=await tx.unsafe('select id,organization_id,name from public.healthcare_service_units where id=$1::uuid and deleted_at is null limit 1',[draft.selection.unitId]);
    if(units.length!==1||units[0].organization_id!==organization[0].id)throw Error('invalid_provider');
    unit=units[0];
   }
   if(draft.selection.clinicianId){
    const doctors=await tx.unsafe('select id,organization_id,service_unit_id,display_name from public.healthcare_clinicians where id=$1::uuid and deleted_at is null limit 1',[draft.selection.clinicianId]);
    if(doctors.length!==1||doctors[0].organization_id!==organization[0].id||
      (doctors[0].service_unit_id&&unit&&doctors[0].service_unit_id!==unit.id))throw Error('invalid_provider');
    clinician=doctors[0];
   }
   // Link only a previous appointment belonging to this exact family person.
   let linkedId=null;
   if(draft.raw.linked_appointment_id){
    if(!UUID.test(draft.raw.linked_appointment_id))throw Error('invalid_link');
    const linked=await tx.unsafe('select id from public.appointments where id=$1::uuid and family_person_id=$2::uuid and deleted_at is null limit 1',[draft.raw.linked_appointment_id,person.familyPersonId]);
    if(linked.length!==1)throw Error('invalid_link');
    linkedId=linked[0].id;
   }
   const isRescheduled=draft.raw.reschedule_origin==='rescheduled';
   const d=draft.details;
   const appointmentAt=draft.time?draft.date+'T'+draft.time+':00+07:00':null;
   const status=draft.raw.scenario==='historical'?'completed':'planned';
   const recordedEnd=status==='completed'&&appointmentAt?appointmentAt:null; // never invent an encounter time
   const values={
    id,family_id:person.familyId,family_person_id:person.familyPersonId,
    person_id:person.personId,title:draft.purpose,
    hospital_name:selectedOrganization
     ?String(selectedOrganization.display_name||selectedOrganization.name)
     :String(draft.raw.hospital).trim(),
    department:unit?.name||text(draft.raw.department,160),
    // Preserve manually supplied doctor names as appointment-scoped history.
    // Do not register an unverified name in the hospital-wide clinician master.
    doctor_name:clinician?.display_name||text(draft.raw.doctor,160),
    organization_id:selectedOrganization?.id||null,service_unit_id:unit?.id||null,clinician_id:clinician?.id||null,
    created_by:actor.userId,appointment_type:draft.raw.scenario==='walk_in'?'walk_in':(isRescheduled?'rescheduled':(linkedId?'follow_up':'other')),
    followup_of_appointment_id:linkedId&&!isRescheduled?linkedId:null,
    rescheduled_from_appointment_id:linkedId&&isRescheduled?linkedId:null,
    visit_mode:draft.raw.scenario==='walk_in'?'walk_in':draft.raw.scenario==='booked'?'booked':'unspecified',
    visit_time_known:draft.raw.time_known,appointment_at:appointmentAt,
    planned_visit_date:draft.date,status,completed_at:recordedEnd,
    external_reference:'liff-v24:'+body.operationKey,
    note:text(draft.raw.additional_note,4000),preparation_notes:draft.checklist.map(x=>x.title.trim()).join('\n'),
    coverage_type:text(d.coverage_type,200),hospital_hn:text(d.hospital_hn,120),
    hospital_vn:text(d.hospital_vn,120),location_detail:text(d.location_detail,500),
    contact_phone:text(d.contact_phone,500),care_topic:text(d.care_topic,500),
    arrival_lead_minutes:draft.lead,
    visit_outcome_notes:status==='completed'?text(d.visit_outcome_notes,1500):null,
    diagnosis_summary:status==='completed'?text(d.diagnosis_summary,1500):null,
    treatment_summary:status==='completed'?text(d.treatment_summary,1500):null,
    test_results_summary:status==='completed'?text(d.test_results_summary,1500):null,
    medication_plan_notes:status==='completed'?text(d.medication_plan_notes,1500):null,
    next_steps:status==='completed'?text(d.next_steps,1500):null,
    walk_in_reason:draft.raw.scenario==='walk_in'?text(d.walk_in_reason,100)||null:null
   };
   const keys=Object.keys(values),args=keys.map(k=>values[k]);
   await tx.unsafe('insert into public.appointments ('+keys.join(',')+') values ('+keys.map((_,i)=>'$'+(i+1)).join(',')+')',args);
   for(let i=0;i<draft.tests.length;i++){
    await tx.unsafe('insert into public.appointment_procedure_items (appointment_id,procedure_code,procedure_name_th,procedure_category,sequence_no,status,created_by) values ($1::uuid,$2,$3,$4,$5,$6,$7::uuid)',[
      id,'CUSTOM',draft.tests[i].trim(),'other',i+1,status==='completed'?'NEEDS_REVIEW':'PLANNED',actor.userId]);
   }
   await tx.unsafe('insert into private.phms_v24_appointment_form_payloads(appointment_id,actor_id,payload,payload_sha256) values ($1::uuid,$2::uuid,$3::jsonb,$4)',[id,actor.userId,db.json(draft.raw),payloadDigest]);
   const persisted=await tx.unsafe('select id from public.appointments where id=$1::uuid and family_person_id=$2::uuid and deleted_at is null',[id,person.familyPersonId]);
   if(persisted.length!==1)throw Error('not_persisted');
   return {appointmentId:id,replayed:false};
  });
  return cors(reply(200,{ok:true,...result}));
 }catch(error){
  const code=String(error?.message||'');
  if(['invalid_provider','idempotency_conflict','invalid_link'].includes(code))
   return cors(reply(409,{ok:false,error:code}));
  console.error('phms_v24_save_failed',String(error?.code||'unknown'));
  return cors(reply(503,{ok:false,error:'save_unavailable'}));
 }
});
