// Medication-specific person options only. No clinical writes.
import {createClient} from 'npm:@supabase/supabase-js@2.95.0';
import postgres from 'npm:postgres@3.4.7';
import {makePhmsLineIdentityAdapter} from '../contracts/phms-line-identity-adapter.mjs';
import {makePhmsAuthorityAdapter} from '../contracts/phms-private-authority.mjs';
import {makeAuthorizedPersonPicker} from '../contracts/authorized-person-picker.mjs';
const origin='https://phmsfamilyhealth-oss.github.io';
const env=(name:string)=>(Deno.env.get(name)||'').trim();
const serviceKey=()=>{if(env('SUPABASE_SERVICE_ROLE_KEY'))return env('SUPABASE_SERVICE_ROLE_KEY');try{return JSON.parse(env('SUPABASE_SECRET_KEYS'))?.default||''}catch{return ''}};
const reply=(status:number,error:string)=>new Response(JSON.stringify({ok:false,error}),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
let options:any=null;
if(env('SUPABASE_URL')&&env('SUPABASE_DB_URL')&&serviceKey()){
 try{
  const client=createClient(env('SUPABASE_URL'),serviceKey(),{auth:{persistSession:false,autoRefreshToken:false}});
  const sql=postgres(env('SUPABASE_DB_URL'),{max:2,prepare:false,connect_timeout:5,idle_timeout:10});
  const authority=makePhmsAuthorityAdapter(async(q:string,args:any[])=>({rows:await sql.unsafe(q,args)}));
  const verifyLineIdentity=makePhmsLineIdentityAdapter({supabase:client,channelId:'2011619364',fetchImpl:fetch,onReject:(reason:string)=>console.warn('phms_med_auth_rejected',reason)});
  const getActivePerson=async(actorUserId:string)=>{const rows=await sql.unsafe("select distinct c.active_family_person_id::text as id from private.line_identity_contexts c join public.line_identities l on l.id=c.line_identity_id where c.user_id=$1::uuid and l.user_id=$1::uuid and l.is_active=true and c.active_scope='family' and c.active_family_person_id is not null limit 2",[actorUserId]);return rows.length===1?String(rows[0].id):null};
  options=makeAuthorizedPersonPicker({supabase:client,verifyLineIdentity,isReleaseEnabled:authority.isReleaseEnabled,centralCanAccess:authority.centralCanAccess,getActivePerson});
 }catch{options=null}
}
Deno.serve(async(request:Request)=>{
 const requestOrigin=request.headers.get('origin');
 if(requestOrigin&&requestOrigin!==origin)return reply(403,'origin_not_allowed');
 const cors=(response:Response)=>{const headers=new Headers(response.headers);if(requestOrigin===origin){headers.set('access-control-allow-origin',origin);headers.set('vary','Origin')}return new Response(response.body,{status:response.status,headers})};
 if(request.method==='OPTIONS')return requestOrigin===origin?new Response(null,{status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type','access-control-max-age':'300','vary':'Origin'}}):reply(403,'origin_not_allowed');
 if(request.method!=='POST')return cors(reply(405,'method_not_allowed'));
 if(!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type')||''))return cors(reply(400,'invalid_request'));
 if(!/^Bearer [^\s]+$/.test(request.headers.get('authorization')||''))return cors(reply(401,'unauthenticated'));
 if(!options)return cors(reply(503,'feature_not_available'));
 let raw;try{const body=await request.text();if(body.length>4096)return cors(reply(400,'invalid_request'));raw=JSON.parse(body)}catch{return cors(reply(400,'invalid_request'))}
 if(raw?.action!=='person_options'||Object.keys(raw).length!==1)return cors(reply(400,'unsupported_action'));
 return cors(await options(request,raw));
});