import {createClient} from 'npm:@supabase/supabase-js@2.95.0';
import postgres from 'npm:postgres@3.4.7';
import {makePhmsLineIdentityAdapter} from '../contracts/phms-line-identity-adapter.mjs';
import {makePhmsAuthorityAdapter} from '../contracts/phms-private-authority.mjs';

const ORIGIN='https://phmsfamilyhealth-oss.github.io';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKET='phms-medical-sources';
const MAX_BODY=4_000_000;
const env=(name:string)=>(Deno.env.get(name)||'').trim();
const serviceKey=()=>{if(env('SUPABASE_SERVICE_ROLE_KEY'))return env('SUPABASE_SERVICE_ROLE_KEY');try{return JSON.parse(env('SUPABASE_SECRET_KEYS'))?.default||''}catch{return ''}};
const json=(status:number,payload:any)=>new Response(JSON.stringify(payload),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const clamp=(v:any,max=300)=>typeof v==='string'?v.trim().slice(0,max):'';
const arr=(v:any)=>Array.isArray(v)?v:[];
function sanitizePayload(input:any){
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const out:any={};
 const scalar=['person','personOther','kind','source','related','name','householdName','generic','brand','strength','strengthUnit','strengthUnitOther','concentration','releaseType','form','formOther','route','site','regimen','frequency','dose','doseUnit','doseUnitOther','meal','interval','indication','start','end','durationDays','durationValue','durationUnit','periodType','periodBasis','instructions','hospital','department','doctor','sourceAppointmentId','sourceAppointmentLabel','warnings','sideEffects','prnSymptom','prnGap','prnMax','sequenceGroup','sequenceNumber','sequenceGap','storage','openDate','openLife','openUnit','supply','supplyUnit','supplyUnitOther','stockFactor','stockFactorKey','reserve','receivedDate','price','paidBy','note','recorder','changeReason'];
 for(const k of scalar)if(k in input)out[k]=clamp(input[k],k==='note'||k==='warnings'||k==='instructions'?2000:400);
 for(const k of ['sources','days'])out[k]=arr(input[k]).slice(0,20).map((x:any)=>clamp(x,160)).filter(Boolean);
 for(const k of ['times','rules','steps','lots'])out[k]=arr(input[k]).slice(0,30).map((row:any)=>{
  const x:any={};if(!row||typeof row!=='object'||Array.isArray(row))return x;
  for(const [rk,rv] of Object.entries(row))if(typeof rv==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,30}$/.test(rk))x[rk]=clamp(rv,400);
  return x;
 });
 out.stockTotalDoseConfirmed=input.stockTotalDoseConfirmed===true;
 out.photos=[]; // photos are server-owned descriptors only
 return out;
}
function timeDoseUnit(row:any){return row?.doseUnit==='อื่น ๆ'?clamp(row?.doseUnitOther,80):clamp(row?.doseUnit,80)}
function validatePayload(p:any,submit=false){
 if(!p)return 'invalid_payload';
 const size=new TextEncoder().encode(JSON.stringify(p)).length;if(size>120000)return 'payload_too_large';
 if(!submit)return null;
 if(!['เพิ่มยาใหม่','บันทึกยาที่ใช้อยู่','เติมยา / รับยาเพิ่ม'].includes(p.kind))return 'kind_required';
 if(!clamp(p.name,200))return 'medication_name_required';
 if(!clamp(p.form,120))return 'dosage_form_required';
 if(p.form==='อื่น ๆ'&&!clamp(p.formOther,160))return 'custom_dosage_form_required';
 if(['เพิ่มยาใหม่','บันทึกยาที่ใช้อยู่'].includes(p.kind)){
  if(!clamp(p.regimen,120))return 'regimen_required';
  const timeBased=['ทุกวัน','เฉพาะบางวัน','ตามเงื่อนไข'].includes(p.regimen);
  if(timeBased){const rows=arr(p.times),times=rows.map((x:any)=>String(x?.time||''));if(!rows.length||rows.length>30||rows.some((x:any)=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x?.time||''))||!Number.isFinite(Number(x?.dose))||Number(x?.dose)<=0||Number(x?.dose)>1000000||!timeDoseUnit(x)))return 'dose_required';if(new Set(times).size!==times.length)return 'duplicate_schedule_time'}
  else if(!Number.isFinite(Number(p.dose))||Number(p.dose)<=0||Number(p.dose)>1000000||!resolvedUnit(p,'doseUnit'))return 'dose_required';
  if(!clamp(p.route,120))return 'route_required';
  if(p.sourceAppointmentId&&!UUID.test(String(p.sourceAppointmentId)))return 'invalid_source_appointment';
 }
 if(p.kind==='เติมยา / รับยาเพิ่ม'&&!clamp(p.related,300))return 'related_medication_required';
 return null;
}
function isImage(bytes:Uint8Array,mime:string){
 if(mime==='image/jpeg')return bytes.length>3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(mime==='image/png')return bytes.length>8&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71;
 if(mime==='image/webp')return bytes.length>12&&bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80;
 return false;
}
function categoryType(category:string){return category==='label'?'medication_label':category==='prescription'?'prescription':category==='appearance'||category==='packaging'||category==='secondary_packaging'?'medication_photo':'medication_source'}
function resolvedUnit(p:any,key:string){return p?.[key]==='อื่น ๆ'?clamp(p?.[key+'Other'],80):clamp(p?.[key],80)}
function validDate(v:any){return /^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):null}
function routeValue(v:any){return clamp(v,120)}
function mealRelation(p:any){
 const xs=arr(p?.times).map((x:any)=>clamp(x?.meal,80)).filter(Boolean).map((v:string)=>v.startsWith('ก่อนอาหาร')?'before_meal':v.startsWith('หลังอาหาร')?'after_meal':v==='ไม่เกี่ยวกับอาหาร'||v==='ก่อนนอน'?'independent':'');
 const u=[...new Set(xs.filter(Boolean))];return u.length===1?u[0]:null;
}
function normalizedMedication(p:any){
 const form=p.form==='อื่น ๆ'?clamp(p.formOther,160):clamp(p.form,160),su=resolvedUnit(p,'strengthUnit');
 const timeBased=['ทุกวัน','เฉพาะบางวัน','ตามเงื่อนไข'].includes(p.regimen);
 const times=arr(p.times).filter((x:any)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x?.time||'')));
 const doseSchedule=times.map((x:any)=>({time:String(x.time),dose:Number(x.dose)>0?String(Number(x.dose)):'',dose_unit:timeDoseUnit(x)||null,meal:clamp(x.meal,80)||null}));
 const exactTimes=[...new Set(times.map((x:any)=>String(x.time)))];
 const days=arr(p.days).map((v:any)=>String(v));
 const signatures=doseSchedule.map(x=>[x.dose,x.dose_unit].join('|'));
 const commonTimeDose=timeBased&&doseSchedule.length>0&&signatures.every(x=>x===signatures[0]);
 const doseValue=timeBased?(commonTimeDose?doseSchedule[0].dose:null):(Number(p.dose)>0?String(Number(p.dose)):null);
 const du=timeBased?(commonTimeDose?doseSchedule[0].dose_unit||'':''):resolvedUnit(p,'doseUnit');
 let ft:string|null=null,fv:number|null=null,fu:string|null=null;
 if(p.regimen==='ทุกวัน'){ft='times_per_day';fv=exactTimes.length||Number(p.frequency)||null;fu='day'}
 else if(p.regimen==='เฉพาะบางวัน'){ft='times_per_week';fv=(exactTimes.length||Number(p.frequency)||0)*days.length||null;fu='week'}
 else if(p.regimen==='ทุกระยะเวลา'){ft='interval';fv=Number(p.interval)||null;fu='hour'}
 else if(p.regimen==='เมื่อมีอาการ (PRN)'){ft='prn';fu='as_needed'}
 else if(p.regimen==='ตามเงื่อนไข'){ft='conditional';fv=exactTimes.length||Number(p.frequency)||null;fu='day'}
 else if(p.regimen==='ครั้งเดียว'){ft='once';fv=1;fu='once'}
 const instructionParts=[clamp(p.instructions,2000)];
 if(times.length)instructionParts.push(times.map((x:any)=>{const unit=timeDoseUnit(x),dose=Number(x.dose)>0?String(Number(x.dose)):'';return [x.time,clamp(x.meal,80),dose?'ขนาด '+dose+' '+unit:''].filter(Boolean).join(' ')}).join('; '));
 if(p.regimen==='เมื่อมีอาการ (PRN)'&&clamp(p.prnSymptom,400))instructionParts.push('ใช้เมื่อมีอาการ: '+clamp(p.prnSymptom,400));
 if(p.regimen==='ตามเงื่อนไข'&&arr(p.rules).length)instructionParts.push(arr(p.rules).map((x:any)=>[clamp(x.metric,80),clamp(x.op,20),clamp(x.value,120),'→',clamp(x.action,300)].filter(Boolean).join(' ')).join('; '));
 const notes=[clamp(p.note,2000),clamp(p.warnings,2000)&&'ข้อควรระวัง: '+clamp(p.warnings,2000),clamp(p.sideEffects,1000)&&'อาการเฝ้าระวัง: '+clamp(p.sideEffects,1000),clamp(p.hospital,300)&&'โรงพยาบาล: '+clamp(p.hospital,300),clamp(p.department,300)&&'แผนก: '+clamp(p.department,300),clamp(p.doctor,300)&&'แพทย์: '+clamp(p.doctor,300)].filter(Boolean);
 const generic=clamp(p.generic,200)||clamp(p.name,200),brand=clamp(p.brand,200),strength=Number(p.strength)>0?String(Number(p.strength)):'',releaseType=clamp(p.releaseType,80);
 return {
  generic_name:generic,medication_name:clamp(p.name,200),brand_name:brand||null,
  strength_value:strength||null,strength_unit:su||null,concentration_text:clamp(p.concentration,300)||null,
  dosage_form:form||null,default_route:routeValue(p.route)||null,release_type:releaseType||null,standard_unit:du||null,
  normalized_key:[generic,brand,strength,su,form,...(releaseType?[releaseType]:[])].join('|'),
  source_appointment_id:UUID.test(String(p.sourceAppointmentId||''))?p.sourceAppointmentId:null,source_appointment_label:clamp(p.sourceAppointmentLabel,300)||null,
  indication:clamp(p.indication,500)||null,status:p.regimen==='เมื่อมีอาการ (PRN)'?'prn':'regular',
  start_date:validDate(p.start),end_date:validDate(p.end),
  dose_value:doseValue,dose_unit:du||null,dose_text:doseValue?[String(doseValue),du].filter(Boolean).join(' '):null,
  frequency_type:ft,frequency_value:Number.isFinite(fv as number)&&Number(fv)>0?String(fv):null,frequency_unit:fu,
  route:routeValue(p.route)||null,administration_site:clamp(p.site,200)||null,meal_relation:mealRelation(p),
  exact_times:exactTimes,time_of_day:[],
  instructions:instructionParts.filter(Boolean).join('\n')||clamp(p.instructions,2000)||null,
  notes:notes.join('\n')||null,
  source_text:arr(p.sources).map((x:any)=>clamp(x,120)).filter(Boolean).join(' · ')||clamp(p.source,300)||'LIFF structured medication form',
  input_values:{kind:clamp(p.kind,80),regimen:clamp(p.regimen,120),period_type:clamp(p.periodType,120),supply:clamp(p.supply,80),supply_unit:resolvedUnit(p,'supplyUnit'),received_date:validDate(p.receivedDate),ui_mode:clamp(p.uiMode,20),household_name:clamp(p.householdName,120),frequency_count:timeBased?String(times.length):null,dose_schedule:timeBased?doseSchedule:[]}
 };
}
async function sha256Text(value:string){const bytes=new TextEncoder().encode(value);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')}
function rawMedicationSummary(p:any){const timed=['ทุกวัน','เฉพาะบางวัน','ตามเงื่อนไข'].includes(p.regimen);const rows=arr(p.times).filter((x:any)=>x?.time).map((x:any)=>[x.time,clamp(x.dose,40),timeDoseUnit(x)].filter(Boolean).join(' '));const doseText=timed?rows.join('; '):[clamp(p.dose,50),resolvedUnit(p,'doseUnit')].filter(Boolean).join(' ');return ['ชื่อเรียกในบ้าน: '+clamp(p.householdName,120),'ชื่อยาตามฉลาก: '+clamp(p.name,200),'รูปแบบ: '+(p.form==='อื่น ๆ'?clamp(p.formOther,160):clamp(p.form,160)),'ลักษณะการปลดปล่อย: '+clamp(p.releaseType,80),'วิธีใช้: '+[doseText,clamp(p.regimen,120),routeValue(p.route)].filter(Boolean).join(' '),'วันที่เริ่ม: '+(validDate(p.start)||'-'),'วันสิ้นสุด: '+(validDate(p.end)||'-')].join('\n')}

let client:any=null,db:any=null,verifyLineIdentity:any=null,authority:any=null;
if(env('SUPABASE_URL')&&env('SUPABASE_DB_URL')&&serviceKey()){
 try{
  client=createClient(env('SUPABASE_URL'),serviceKey(),{auth:{persistSession:false,autoRefreshToken:false}});
  db=postgres(env('SUPABASE_DB_URL'),{max:3,prepare:false,connect_timeout:5,idle_timeout:10});
  authority=makePhmsAuthorityAdapter(async(q:string,args:any[])=>({rows:await db.unsafe(q,args)}));
  verifyLineIdentity=makePhmsLineIdentityAdapter({supabase:client,channelId:'2011619364',fetchImpl:fetch,onReject:(reason:string)=>console.warn('phms_med_write_auth_rejected',reason)});
 }catch{client=null;db=null;verifyLineIdentity=null;authority=null}
}
async function resolvePerson(actorUserId:string,familyPersonId:string){
 if(!UUID.test(familyPersonId||''))return null;
 if(await authority.centralCanAccess(actorUserId,familyPersonId,'medications','view')!==true)return null;
 if(await authority.centralCanAccess(actorUserId,familyPersonId,'medications','create')!==true)return null;
 const rows=await db.unsafe('select id,family_id,person_id,status from public.family_persons where id=$1::uuid limit 2',[familyPersonId]);
 if(rows.length!==1||rows[0].status==='inactive'||!rows[0].person_id||!rows[0].family_id)return null;
 return {familyPersonId:rows[0].id,familyId:rows[0].family_id,personId:rows[0].person_id};
}
async function draftRow(id:string,actor:string,person:string,editableOnly=false){
 if(!UUID.test(id||''))return null;
 const rows=await db.unsafe("select id,draft,status,created_at,updated_at,submitted_at from public.medication_intake_wizard_drafts where id=$1::uuid and created_by=$2::uuid and person_id=$3::uuid "+(editableOnly?"and status='DRAFT' ":"")+"limit 1",[id,actor,person]);
 return rows.length===1?rows[0]:null;
}
async function signedPayload(row:any){
 const payload=row?.draft&&typeof row.draft==='object'?structuredClone(row.draft):{};
 const photos=[];
 for(const p of arr(payload.photos).slice(0,30)){
  if(!p||typeof p.path!=='string'||!p.path.startsWith('medication-drafts/'))continue;
  const signed=await client.storage.from(BUCKET).createSignedUrl(p.path,600);
  photos.push({...p,data:signed.error?'':signed.data?.signedUrl||'',persisted:true});
 }
 payload.photos=photos;
 return payload;
}
Deno.serve(async(request:Request)=>{
 const requestOrigin=request.headers.get('origin');
 const cors=(response:Response)=>{const headers=new Headers(response.headers);if(requestOrigin===ORIGIN){headers.set('access-control-allow-origin',ORIGIN);headers.set('vary','Origin')}return new Response(response.body,{status:response.status,headers})};
 if(request.method==='OPTIONS')return requestOrigin===ORIGIN?new Response(null,{status:204,headers:{'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type','access-control-max-age':'300','vary':'Origin'}}):json(403,{ok:false,error:'origin_not_allowed'});
 if(requestOrigin&&requestOrigin!==ORIGIN)return json(403,{ok:false,error:'origin_not_allowed'});
 if(request.method!=='POST')return cors(json(405,{ok:false,error:'method_not_allowed'}));
 if(!client||!db||!verifyLineIdentity||!authority)return cors(json(503,{ok:false,error:'feature_not_available'}));
 const auth=/^Bearer ([^\s]+)$/.exec(request.headers.get('authorization')||'')?.[1];if(!auth)return cors(json(401,{ok:false,error:'unauthenticated'}));
 const actor=await verifyLineIdentity(auth);if(!actor?.userId)return cors(json(401,{ok:false,error:'unauthenticated'}));
 let raw:any;try{const body=await request.text();if(new TextEncoder().encode(body).length>MAX_BODY)return cors(json(413,{ok:false,error:'request_too_large'}));raw=JSON.parse(body)}catch{return cors(json(400,{ok:false,error:'invalid_request'}))}
 const action=String(raw?.action||''),person=await resolvePerson(actor.userId,String(raw?.selectedPersonCode||''));if(!person)return cors(json(403,{ok:false,error:'permission_denied'}));
 if(action==='link_existing_appointment'){
  const appointmentId=clamp(raw?.appointmentId,36),personMedicationId=clamp(raw?.personMedicationId,36),candidateId=clamp(raw?.candidateId,36);
  if(!UUID.test(appointmentId)||(!UUID.test(personMedicationId)&&!UUID.test(candidateId)))return cors(json(400,{ok:false,error:'invalid_link_request'}));
  if(await authority.centralCanAccess(actor.userId,person.familyPersonId,'appointments','view')!==true)return cors(json(403,{ok:false,error:'appointment_permission_denied'}));
  const appointmentRows=await db.unsafe("select id from public.appointments where id=$1::uuid and person_id=$2::uuid and family_id=$3::uuid and family_person_id=$4::uuid and deleted_at is null limit 2",[appointmentId,person.personId,person.familyId,person.familyPersonId]);
  if(appointmentRows.length!==1)return cors(json(404,{ok:false,error:'appointment_not_found'}));
  let resolvedMedicationId=UUID.test(personMedicationId)?personMedicationId:null;
  if(resolvedMedicationId){
   const medicationRows=await db.unsafe("select id from public.person_medications where id=$1::uuid and person_id=$2::uuid and deleted_at is null limit 2",[resolvedMedicationId,person.personId]);
   if(medicationRows.length!==1)return cors(json(404,{ok:false,error:'medication_not_found'}));
  }
  let linkedCandidateId=UUID.test(candidateId)?candidateId:null;
  if(linkedCandidateId){
   const candidateRows=await db.unsafe("select id,review_status,candidate_type,reconciliation_data from public.data_intake_candidates where id=$1::uuid and person_id=$2::uuid limit 2",[linkedCandidateId,person.personId]);
   if(candidateRows.length!==1||candidateRows[0].candidate_type!=='medication'||!['needs_review','accepted','committed'].includes(candidateRows[0].review_status))return cors(json(404,{ok:false,error:'medication_candidate_not_found'}));
   if(candidateRows[0].review_status==='committed'){
    const canonicalId=String(candidateRows[0].reconciliation_data?.canonical_result?.person_medication_id||'');
    if(!UUID.test(canonicalId))return cors(json(409,{ok:false,error:'committed_medication_not_resolved'}));
    if(resolvedMedicationId&&resolvedMedicationId!==canonicalId)return cors(json(409,{ok:false,error:'medication_candidate_mismatch'}));
    resolvedMedicationId=canonicalId;
   }
  }
  if(resolvedMedicationId&&linkedCandidateId){
   await db.unsafe("update public.medication_appointment_links set person_medication_id=coalesce(person_medication_id,$1::uuid) where intake_candidate_id=$2::uuid and appointment_id=$3::uuid and person_id=$4::uuid",[resolvedMedicationId,linkedCandidateId,appointmentId,person.personId]);
  }
  if(resolvedMedicationId){
   await db.unsafe("insert into public.medication_appointment_links(person_id,person_medication_id,intake_candidate_id,appointment_id,relationship_type,linked_by) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,'prescribed_at',$5::uuid) on conflict (person_medication_id,appointment_id) where person_medication_id is not null do nothing",[person.personId,resolvedMedicationId,linkedCandidateId,appointmentId,actor.userId]);
  }else{
   await db.unsafe("insert into public.medication_appointment_links(person_id,person_medication_id,intake_candidate_id,appointment_id,relationship_type,linked_by) values($1::uuid,null,$2::uuid,$3::uuid,'prescribed_at',$4::uuid) on conflict (intake_candidate_id,appointment_id) where intake_candidate_id is not null do nothing",[person.personId,linkedCandidateId,appointmentId,actor.userId]);
  }
  return cors(json(200,{ok:true,linked:true,linkStatus:resolvedMedicationId?'linked':'pending_commit'}));
 }
 if(action==='medication_search'){
  const term=clamp(raw?.query,80);
  if(term.length<2)return cors(json(200,{ok:true,items:[]}));
  const rows=await db.unsafe(`select m.id::text as id,m.generic_name,m.brand_name,m.strength_value::text as strength_value,m.strength_unit,m.concentration_text,m.dosage_form,m.default_route,m.release_type
   from public.medication_master m
   where m.status='active' and m.deleted_at is null
    and m.dosage_form is not null and length(trim(m.dosage_form))>0
    and length(trim(m.generic_name)) between 2 and 100
    and position(chr(10) in m.generic_name)=0 and position(chr(13) in m.generic_name)=0
    and (
     position(lower($1) in lower(m.generic_name))>0
     or position(lower($1) in lower(coalesce(m.brand_name,'')))>0
     or position(lower($1) in lower(coalesce(m.normalized_key,'')))>0
     or exists(select 1 from public.medication_aliases a
      where a.medication_id=m.id
       and (a.family_id is null or a.family_id=$2::uuid)
       and (a.person_id is null or a.person_id=$3::uuid)
       and position(lower($1) in lower(a.alias))>0)
    )
   order by case when lower(m.generic_name)=lower($1) or lower(coalesce(m.brand_name,''))=lower($1) then 0 else 1 end,m.generic_name,m.strength_value nulls last
   limit 8`,[term,person.familyId,person.personId]);
  return cors(json(200,{ok:true,items:rows.map((x:any)=>({
   id:String(x.id),generic_name:clamp(x.generic_name,100),brand_name:clamp(x.brand_name,100)||null,
   strength_value:x.strength_value==null?null:String(x.strength_value),strength_unit:clamp(x.strength_unit,40)||null,
   concentration_text:clamp(x.concentration_text,160)||null,dosage_form:clamp(x.dosage_form,80),
   default_route:clamp(x.default_route,80)||null,release_type:clamp(x.release_type,80)||null
  }))}));
 }
 if(action==='draft_list'){
  const rows=await db.unsafe("select id,draft,status,updated_at from public.medication_intake_wizard_drafts where created_by=$1::uuid and person_id=$2::uuid and status='DRAFT' order by updated_at desc limit 50",[actor.userId,person.personId]);
  return cors(json(200,{ok:true,drafts:rows.map((x:any)=>({id:x.id,title:clamp(x.draft?.householdName,100)||clamp(x.draft?.name,100)||'ยังไม่ระบุชื่อยา',householdName:clamp(x.draft?.householdName,120),medicationName:clamp(x.draft?.name,200),kind:clamp(x.draft?.kind,80),updatedAt:x.updated_at,photoCount:arr(x.draft?.photos).length}))}));
 }
 if(action==='draft_get'){
  const row=await draftRow(String(raw.draftId||''),actor.userId,person.personId,true);if(!row)return cors(json(404,{ok:false,error:'draft_not_found'}));
  return cors(json(200,{ok:true,draftId:row.id,draft:await signedPayload(row),updatedAt:row.updated_at}));
 }
 if(action==='draft_save'){
  const clean=sanitizePayload(raw.payload),issue=validatePayload(clean,false);if(issue)return cors(json(400,{ok:false,error:issue}));
  let id=String(raw.draftId||'');let existing:any=null;
  if(id){existing=await draftRow(id,actor.userId,person.personId,true);if(!existing)return cors(json(404,{ok:false,error:'draft_not_found'}))}
  else id=crypto.randomUUID();
  clean.photos=arr(existing?.draft?.photos).slice(0,30);
  await db.unsafe("insert into public.medication_intake_wizard_drafts(id,person_id,family_id,created_by,draft,status,created_at,updated_at) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::jsonb,'DRAFT',now(),now()) on conflict(id) do update set draft=excluded.draft,updated_at=now() where medication_intake_wizard_drafts.created_by=$4::uuid and medication_intake_wizard_drafts.person_id=$2::uuid and medication_intake_wizard_drafts.status='DRAFT'",[id,person.personId,person.familyId,actor.userId,db.json(clean)]);
  return cors(json(200,{ok:true,draftId:id,status:'DRAFT',photoCount:clean.photos.length}));
 }
 if(action==='draft_delete'){
  const row=await draftRow(String(raw.draftId||''),actor.userId,person.personId,true);if(!row)return cors(json(200,{ok:true,deleted:false}));
  const paths=arr(row.draft?.photos).map((p:any)=>p?.path).filter((x:any)=>typeof x==='string'&&x.startsWith('medication-drafts/'));
  await db.unsafe("delete from public.medication_intake_wizard_drafts where id=$1::uuid and created_by=$2::uuid and person_id=$3::uuid and status='DRAFT'",[row.id,actor.userId,person.personId]);
  if(paths.length)await client.storage.from(BUCKET).remove(paths);
  return cors(json(200,{ok:true,deleted:true}));
 }
 if(action==='draft_photo_put'){
  const row=await draftRow(String(raw.draftId||''),actor.userId,person.personId,true);if(!row)return cors(json(404,{ok:false,error:'draft_not_found'}));
  const category=clamp(raw.category,40),scopeHint=clamp(raw.scopeHint,80),name=clamp(raw.fileName,200)||'รูปยา',mime=String(raw.mimeType||'');
  if(!['appearance','packaging','secondary_packaging','label','prescription','other'].includes(category)||!['image/jpeg','image/png','image/webp'].includes(mime)||typeof raw.base64!=='string'||raw.base64.length>3_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw.base64))return cors(json(400,{ok:false,error:'invalid_photo'}));
  let bytes:Uint8Array;try{bytes=Uint8Array.from(atob(raw.base64),x=>x.charCodeAt(0))}catch{return cors(json(400,{ok:false,error:'invalid_photo'}))}
  if(bytes.length<16||bytes.length>2*1024*1024||!isImage(bytes,mime))return cors(json(400,{ok:false,error:'invalid_photo'}));
  const photos=arr(row.draft?.photos);if(photos.length>=30)return cors(json(409,{ok:false,error:'photo_limit'}));
  const photoId=crypto.randomUUID(),ext=mime==='image/png'?'png':mime==='image/webp'?'webp':'jpg',path='medication-drafts/'+actor.userId+'/'+person.familyPersonId+'/'+row.id+'/'+photoId+'.'+ext;
  const upload=await client.storage.from(BUCKET).upload(path,bytes,{contentType:mime,upsert:false});if(upload.error)return cors(json(503,{ok:false,error:'photo_storage_unavailable'}));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const descriptor={id:photoId,category,scopeHint,name,mime,path,size:bytes.length,sha256:hash};
  photos.push(descriptor);const next={...(row.draft||{}),photos};
  await db.unsafe("update public.medication_intake_wizard_drafts set draft=$1::jsonb,updated_at=now() where id=$2::uuid and created_by=$3::uuid and person_id=$4::uuid and status='DRAFT'",[db.json(next),row.id,actor.userId,person.personId]);
  return cors(json(200,{ok:true,photo:descriptor}));
 }
 if(action==='draft_photo_delete'){
  const row=await draftRow(String(raw.draftId||''),actor.userId,person.personId,true);if(!row)return cors(json(404,{ok:false,error:'draft_not_found'}));
  const photoId=String(raw.photoId||''),photos=arr(row.draft?.photos),item=photos.find((p:any)=>p?.id===photoId);if(!item)return cors(json(200,{ok:true,deleted:false}));
  const next={...(row.draft||{}),photos:photos.filter((p:any)=>p?.id!==photoId)};
  await db.unsafe("update public.medication_intake_wizard_drafts set draft=$1::jsonb,updated_at=now() where id=$2::uuid and created_by=$3::uuid and person_id=$4::uuid and status='DRAFT'",[db.json(next),row.id,actor.userId,person.personId]);
  if(typeof item.path==='string'&&item.path.startsWith('medication-drafts/'))await client.storage.from(BUCKET).remove([item.path]);
  return cors(json(200,{ok:true,deleted:true}));
 }
 if(action==='submit'){
  const draftId=String(raw.draftId||'');let row=await draftRow(draftId,actor.userId,person.personId,false);
  if(!row)return cors(json(404,{ok:false,error:'draft_not_found'}));
  const prior=row?.draft?._production;
  if(row.status!=='DRAFT')return cors(json(200,{ok:true,draftId:row.id,status:row.status,photoCount:arr(row.draft?.photos).length,...(prior&&typeof prior==='object'?prior:{reviewRequired:row.status!=='COMMITTED'})}));
  const clean=sanitizePayload(raw.payload),issue=validatePayload(clean,true);if(issue)return cors(json(400,{ok:false,error:issue}));
  const sourceAppointmentId=clamp(clean.sourceAppointmentId,36);
  if(sourceAppointmentId){
   if(!UUID.test(sourceAppointmentId))return cors(json(400,{ok:false,error:'invalid_source_appointment'}));
   if(await authority.centralCanAccess(actor.userId,person.familyPersonId,'appointments','view')!==true)return cors(json(403,{ok:false,error:'appointment_permission_denied'}));
   const appointmentRows=await db.unsafe("select id from public.appointments where id=$1::uuid and person_id=$2::uuid and family_id=$3::uuid and family_person_id=$4::uuid and deleted_at is null limit 2",[sourceAppointmentId,person.personId,person.familyId,person.familyPersonId]);
   if(appointmentRows.length!==1)return cors(json(409,{ok:false,error:'source_appointment_unavailable'}));
  }
  const photos=arr(row.draft?.photos).slice(0,30);clean.photos=photos;
  const normalized=normalizedMedication(clean),sourceId=crypto.randomUUID(),sessionId=crypto.randomUUID(),candidateId=crypto.randomUUID();
  const fingerprint=await sha256Text([person.personId,normalized.normalized_key||'',normalized.start_date||'',normalized.dose_value||'',normalized.dose_unit||'',normalized.route||''].join('|'));
  const result=await db.begin(async(tx:any)=>{
   for(const p of photos){
    if(!p?.path||!p?.mime)continue;
    const exists=await tx.unsafe("select id from public.medical_documents where person_id=$1::uuid and storage_bucket=$2 and storage_path=$3 and deleted_at is null limit 1",[person.personId,BUCKET,p.path]);
    if(!exists.length)await tx.unsafe("insert into public.medical_documents(person_id,document_type,document_date,title,storage_bucket,storage_path,source_channel,original_filename,mime_type,checksum_sha256,uploaded_by,metadata,received_at) values($1::uuid,$2,$3::date,$4,$5,$6,'line_liff',$7,$8,$9,$10::uuid,$11::jsonb,now())",[person.personId,categoryType(String(p.category||'')),clean.receivedDate||clean.start||null,'ข้อมูลประกอบยา: '+(clean.name||'ยา'),BUCKET,p.path,p.name||'รูปยา',p.mime,p.sha256||null,actor.userId,db.json({medication_intake_draft_id:row.id,family_person_id:person.familyPersonId,category:p.category,scope_hint:p.scopeHint})]);
   }
   await tx.unsafe("insert into public.data_intake_sessions(id,submitted_by,person_id,family_id,family_person_id,channel,status,input_count,context_snapshot) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,'line','review',1,$6::jsonb)",[sessionId,actor.userId,person.personId,person.familyId,person.familyPersonId,db.json({source:'liff_medication_v24',selected_family_person_id:person.familyPersonId,draft_id:row.id,final_review:true})]);
   await tx.unsafe("insert into public.data_intake_sources(id,session_id,submitted_by,source_kind,document_type,raw_text,source_metadata,classification_confidence) values($1::uuid,$2::uuid,$3::uuid,'text','medication_label',$4,$5::jsonb,1)",[sourceId,sessionId,actor.userId,rawMedicationSummary(clean),db.json({extraction_status:'completed',extraction_provider:'liff_structured_manual',ocr_location:'human_manual',review_required:true,auto_commit:false,canonical_commit:false,structured_form:true,draft_id:row.id})]);
   await tx.unsafe("insert into public.data_intake_candidates(id,session_id,source_id,person_id,candidate_type,ordinal,extracted_data,normalized_data,confidence_data,validation_data,conflict_data,reconciliation_data,review_status,fingerprint_sha256) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,'medication',1,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,'{}'::jsonb,'{}'::jsonb,'needs_review',$9)",[candidateId,sessionId,sourceId,person.personId,db.json({form_payload:clean}),db.json(normalized),db.json({provider:'liff_structured_manual',human_entered:true,quality_score:1,classification_confidence:1}),db.json({blocking_errors:[],warnings:[],validated_at:new Date().toISOString()}),fingerprint]);
   const val=(await tx.unsafe("select public.phms_intake_validate_candidate($1::uuid) as x",[candidateId]))[0]?.x||{};
   const rec=(await tx.unsafe("select public.phms_reconcile_intake_candidate($1::uuid) as x",[candidateId]))[0]?.x||{};
   let production:any={intakeSessionId:sessionId,intakeSourceId:sourceId,candidateId,canonicalCommit:false,reviewRequired:true,blockingConflicts:arr(rec?.blocking_conflicts)};
   const autoEligible=clean.kind!=='เติมยา / รับยาเพิ่ม'&&val?.ok===true&&rec?.ok===true&&arr(rec?.blocking_conflicts).length===0;
   if(autoEligible){
    await tx.unsafe("select public.phms_intake_review_candidate($1::uuid,$2::uuid,'confirm',null,'liff_final_review')",[candidateId,actor.userId]);
    await tx.unsafe("update public.data_intake_sessions set status='confirmed',updated_at=now() where id=$1::uuid and submitted_by=$2::uuid",[sessionId,actor.userId]);
    const committed=(await tx.unsafe("select public.phms_commit_confirmed_intake($1,$2) as x",[actor.lineUserId,String(sourceId).slice(0,12)]))[0]?.x||{};
    if(committed?.ok===true&&committed?.committed===true){
     const med=arr(committed.records).find((x:any)=>x?.resource_type==='medication')||{};
     production={...production,canonicalCommit:true,reviewRequired:false,commitBatchId:committed.batch_id,personMedicationId:med.person_medication_id||null,medicationMasterId:med.medication_master_id||null,medicationRegimenId:med.medication_regimen_id||null};
     const householdAlias=clamp(clean.householdName,120);
     if(householdAlias&&production.medicationMasterId){
      const sameAsDrugName=[clean.name,clean.generic,clean.brand].some(v=>clamp(v,200).toLocaleLowerCase()===householdAlias.toLocaleLowerCase());
      if(sameAsDrugName)production.householdAliasStatus='same_as_medication_name';
      else{
       const aliases=await tx.unsafe("select medication_id,family_id,person_id from public.medication_aliases where lower(alias)=lower($1)",[householdAlias]);
       const visibleConflict=aliases.some((x:any)=>String(x.medication_id)!==String(production.medicationMasterId)&&(x.family_id==null||String(x.family_id)===String(person.familyId))&&(x.person_id==null||String(x.person_id)===String(person.personId)));
       const sameVisible=aliases.some((x:any)=>String(x.medication_id)===String(production.medicationMasterId)&&(x.family_id==null||String(x.family_id)===String(person.familyId))&&(x.person_id==null||String(x.person_id)===String(person.personId)));
       const sameOtherScope=aliases.some((x:any)=>String(x.medication_id)===String(production.medicationMasterId));
       if(visibleConflict)production.householdAliasStatus='name_conflict';
       else if(sameVisible)production.householdAliasStatus='already_saved';
       else if(sameOtherScope)production.householdAliasStatus='scope_conflict';
       else{
        await tx.unsafe("insert into public.medication_aliases(medication_id,alias,alias_type,family_id,person_id,created_by) values($1::uuid,$2,'household',$3::uuid,$4::uuid,$5::uuid) on conflict(medication_id,alias) do nothing",[production.medicationMasterId,householdAlias,person.familyId,person.personId,actor.userId]);
        production.householdAliasStatus='saved';
       }
      }
     }
     if(production.personMedicationId){
      for(const p of photos){
       if(!p?.path||!p?.mime)continue;
       const exists=await tx.unsafe("select id from public.medication_media where person_id=$1::uuid and person_medication_id=$2::uuid and storage_bucket=$3 and storage_path=$4 and deleted_at is null limit 1",[person.personId,production.personMedicationId,BUCKET,p.path]);
       if(!exists.length)await tx.unsafe("insert into public.medication_media(person_id,person_medication_id,media_type,storage_bucket,storage_path,source_type,captured_at,uploaded_by,metadata) values($1::uuid,$2::uuid,$3,$4,$5,'line_liff',now(),$6::uuid,$7::jsonb)",[person.personId,production.personMedicationId,String(p.category||'other'),BUCKET,p.path,actor.userId,db.json({draft_id:row.id,sha256:p.sha256||null,original_filename:p.name||null,scope_hint:p.scopeHint||null})]);
       await tx.unsafe("update public.medical_documents set metadata=coalesce(metadata,'{}'::jsonb)||$1::jsonb,updated_at=now() where person_id=$2::uuid and storage_bucket=$3 and storage_path=$4 and deleted_at is null",[db.json({person_medication_id:production.personMedicationId,canonical_commit:true}),person.personId,BUCKET,p.path]);
      }
     }
    }else production={...production,commitBlocked:true,commitReason:committed?.guard?.reason||committed?.error||'commit_gate_blocked'};
   }else production={...production,reviewReason:clean.kind==='เติมยา / รับยาเพิ่ม'?'refill_link_required':arr(rec?.blocking_conflicts).length?'duplicate_or_conflict':'validation_required'};
   if(sourceAppointmentId){
    await tx.unsafe("insert into public.medication_appointment_links(person_id,person_medication_id,intake_candidate_id,appointment_id,relationship_type,linked_by) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,'prescribed_at',$5::uuid) on conflict do nothing",[person.personId,production.personMedicationId||null,candidateId,sourceAppointmentId,actor.userId]);
    production={...production,sourceAppointmentId,appointmentLinkStatus:production.canonicalCommit?'linked':'pending_commit'};
   }
   const status=production.canonicalCommit?'COMMITTED':'PENDING_REVIEW';
   const savedDraft={...clean,photos,_production:production};
   await tx.unsafe("update public.medication_intake_wizard_drafts set draft=$1::jsonb,status=$2,submitted_at=coalesce(submitted_at,now()),updated_at=now() where id=$3::uuid and created_by=$4::uuid and person_id=$5::uuid and status='DRAFT'",[db.json(savedDraft),status,row.id,actor.userId,person.personId]);
   return {ok:true,draftId:row.id,status,photoCount:photos.length,...production};
  });
  return cors(json(200,result));
 }
 return cors(json(400,{ok:false,error:'unsupported_action'}));
});