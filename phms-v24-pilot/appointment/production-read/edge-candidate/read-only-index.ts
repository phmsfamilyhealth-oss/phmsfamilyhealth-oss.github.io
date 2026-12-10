// PHMS v2.4 isolated read-only API. Does not import appointment persistence or write RPC.
// LINE channel ID comes from the owner-created LIFF app ID (LINE documents its prefix).
import {createClient} from 'npm:@supabase/supabase-js@2';
import postgres from 'npm:postgres@3.4.7';
import {makePhmsLineIdentityAdapter} from '../contracts/phms-line-identity-adapter.mjs';
import {makePhmsPersonResolver} from '../contracts/phms-person-resolver.mjs';
import {makePhmsAuthorityAdapter} from '../contracts/phms-private-authority.mjs';
import {makeAuthorizedProviderCatalogHandler} from '../contracts/authorized-provider-catalog.mjs';
import {makeAuthorizedAppointmentSources} from '../contracts/authorized-appointment-sources.mjs';
import {makeAuthorizedRescheduleContact} from '../contracts/authorized-reschedule-contact.mjs';
import {makeAuthorizedPersonPicker} from '../contracts/authorized-person-picker.mjs';
const origin='https://phmsfamilyhealth-oss.github.io';
const json=(error,status)=>new Response(JSON.stringify({ok:false,error}),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
const env=name=>(Deno.env.get(name)||'').trim();
const serviceKey=()=>{if(env('SUPABASE_SERVICE_ROLE_KEY'))return env('SUPABASE_SERVICE_ROLE_KEY');try{return JSON.parse(env('SUPABASE_SECRET_KEYS'))?.default||''}catch{return ''}};
let options=null,catalog=null,sources=null,contacts=null;
if(env('SUPABASE_URL')&&env('SUPABASE_DB_URL')&&serviceKey()){
 try{
  const client=createClient(env('SUPABASE_URL'),serviceKey(),{auth:{persistSession:false,autoRefreshToken:false}});
  const sql=postgres(env('SUPABASE_DB_URL'),{max:2,prepare:false,connect_timeout:5,idle_timeout:10});
  const query=async(q,args)=>({rows:await sql.unsafe(q,args)});
  const authority=makePhmsAuthorityAdapter(query);
  const verifyLineIdentity=makePhmsLineIdentityAdapter({supabase:client,channelId:'2011619364',fetchImpl:fetch,onReject:reason=>console.warn('phms_v24_auth_rejected',reason)});
  const resolvePerson=makePhmsPersonResolver({supabase:client,centralCanAccess:authority.centralCanAccess});
  sources=makeAuthorizedAppointmentSources({supabase:client,verifyLineIdentity,resolvePerson,isReleaseEnabled:authority.isReleaseEnabled,centralCanAccess:authority.centralCanAccess});
  contacts=makeAuthorizedRescheduleContact({supabase:client,verifyLineIdentity,resolvePerson,isReleaseEnabled:authority.isReleaseEnabled,centralCanAccess:authority.centralCanAccess});
  const getPersonPhoto=async(actorUserId,familyPersonId)=>{
   const rows=await sql.unsafe("select ph.bucket_id,ph.object_name,ph.mime_type,ph.byte_size\n    from public.family_persons fp\n    join public.person_photos ph on ph.family_person_id=fp.id and ph.family_id=fp.family_id and ph.person_id=fp.person_id\n    left join public.person_photo_preferences pref on pref.viewer_user_id=$1::uuid and pref.family_person_id=fp.id\n    where fp.id=$2::uuid and fp.status='active'\n      and private.user_can_access_family_person($1::uuid,fp.id,'persons','view')\n      and ph.status='active' and ph.bucket_id='phms-person-photos'\n      and (ph.visibility='shared' or ph.uploaded_by=$1::uuid)\n      and (pref.photo_id=ph.id or (ph.visibility='shared' and ph.is_person_shared_default=true))\n    order by (pref.photo_id=ph.id) desc nulls last, ph.is_person_shared_default desc, ph.created_at desc, ph.id\n    limit 1",[actorUserId,familyPersonId]);
   return rows[0]||null;
  };
  const signPersonPhoto=async(bucketId,objectName,mimeType,inlineLimit)=>{
   if(bucketId!=='phms-person-photos'||typeof objectName!=='string'||!objectName.trim())return null;
   // Deliver small authorized raster photos in the no-store JSON response.
   // This avoids signed URL expiry, gateway and LIFF image-request failures.
   if(inlineLimit>0&&['image/jpeg','image/png','image/webp','image/gif'].includes(mimeType)){
    try{
     const base=env('SUPABASE_URL').replace(/\/+$/,'');const key=serviceKey();
     const path=objectName.split('/').map(encodeURIComponent).join('/');
     const res=await fetch(base+'/storage/v1/object/authenticated/phms-person-photos/'+path,{headers:{apikey:key,authorization:'Bearer '+key},signal:AbortSignal.timeout(3500)});
     if(res.ok){
      const bytes=new Uint8Array(await res.arrayBuffer());
      const valid=mimeType==='image/jpeg'?bytes[0]===255&&bytes[1]===216:mimeType==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:mimeType==='image/gif'?bytes[0]===71&&bytes[1]===73&&bytes[2]===70:bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80;
      if(valid&&bytes.length>0&&bytes.length<=inlineLimit&&bytes.length<=512*1024){
       let binary='';for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
       return 'data:'+mimeType+';base64,'+btoa(binary);
      }
      console.warn('phms_person_photo_inline_invalid');
     }else{await res.body?.cancel();console.warn('phms_person_photo_inline_failed',res.status);}
    }catch{console.warn('phms_person_photo_inline_error');}
   }
   try{
    const base=env('SUPABASE_URL').replace(/\/+$/,'');const key=serviceKey();
    const path=objectName.split('/').map(encodeURIComponent).join('/');
    const response=await fetch(base+'/storage/v1/object/sign/phms-person-photos/'+path,{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify({expiresIn:900}),signal:AbortSignal.timeout(6000)});
    if(!response.ok){console.warn('phms_person_photo_sign_failed',response.status);return null;}
    const data=await response.json();const raw=String(data?.signedURL||data?.signedUrl||'');if(!raw)return null;
    const absolute=raw.startsWith('http')?raw:raw.startsWith('/storage/v1/')?base+raw:raw.startsWith('/object/')?base+'/storage/v1'+raw:base+'/storage/v1/'+raw.replace(/^\/+/, '');
    const parsed=new URL(absolute);if(parsed.origin!==new URL(base).origin||!parsed.pathname.startsWith('/storage/v1/object/sign/phms-person-photos/'))return null;
    return parsed.href;
   }catch(error){console.warn('phms_person_photo_sign_error',String(error).slice(0,120));return null;}
  };
  const getActivePerson=async actorUserId=>{
   // Read the PHMS context for this verified account, never a browser-supplied ID.
   // Multiple distinct active LINE identities are intentionally ambiguous.
   const rows=await sql.unsafe(
    "select distinct c.active_family_person_id::text as id from private.line_identity_contexts c join public.line_identities l on l.id=c.line_identity_id where c.user_id=$1::uuid and l.user_id=$1::uuid and l.is_active=true and c.active_scope='family' and c.active_family_person_id is not null limit 2",
    [actorUserId]
   );
   return rows.length===1?String(rows[0].id):null;
  };
  options=makeAuthorizedPersonPicker({supabase:client,verifyLineIdentity,isReleaseEnabled:authority.isReleaseEnabled,centralCanAccess:authority.centralCanAccess,getActivePerson,signPersonPhoto,getPersonPhoto});
  const fetchMaster=async()=>{const tables=[['healthcare_organizations','id,name,display_name,deleted_at'],['healthcare_service_units','id,organization_id,name,code,location_detail,building_name,floor_label,contact_point,contact_note,is_verified,deleted_at'],['healthcare_clinicians','id,organization_id,service_unit_id,display_name,deleted_at']];const values=await Promise.all(tables.map(async ([table,cols])=>[...await sql.unsafe('select '+cols+' from public.'+table+' where deleted_at is null limit 1000')]));return {organizations:values[0],units:values[1],clinicians:values[2]};};
  catalog=makeAuthorizedProviderCatalogHandler({supabase:client,verifyLineIdentity,resolvePerson,isReleaseEnabled:authority.isReleaseEnabled,centralCanAccess:authority.centralCanAccess,fetchMaster});
 }catch{options=null;catalog=null}
}
Deno.serve(async request=>{
 const requestOrigin=request.headers.get('origin');
 if(requestOrigin&&requestOrigin!==origin)return json('origin_not_allowed',403);
 const cors=response=>{if(!requestOrigin)return response;const headers=new Headers(response.headers);headers.set('access-control-allow-origin',origin);headers.set('vary','Origin');return new Response(response.body,{status:response.status,headers});};
 if(request.method==='OPTIONS')return requestOrigin===origin?new Response(null,{status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type','access-control-max-age':'300','vary':'Origin'}}):json('origin_not_allowed',403);
 if(request.method!=='POST')return cors(json('method_not_allowed',405));
 if(!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type')||''))return cors(json('invalid_request',400));
 if(!options||!catalog)return cors(json('feature_not_released',404));
 let raw;try{const body=await request.text();if(new TextEncoder().encode(body).length>32768)return cors(json('invalid_request',400));raw=JSON.parse(body)}catch{return cors(json('invalid_request',400))}
 if(raw?.action==='person_options')return cors(await options(request,raw));
 if(raw?.action==='provider_catalog')return cors(await catalog(request,raw));
 if(raw?.action==='appointment_sources'&&sources)return cors(await sources(request,raw));
 if(raw?.action==='reschedule_contact'&&contacts)return cors(await contacts(request,raw));
 return cors(json('unsupported_action',400));
});