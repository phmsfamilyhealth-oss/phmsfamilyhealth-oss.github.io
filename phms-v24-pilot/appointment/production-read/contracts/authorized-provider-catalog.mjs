// Trusted read-only route. No catalog before LINE verification, family-person
// resolution, central view permission and the owner-controlled release gate.
import {fetchProviderMaster} from './supabase-provider-master.mjs';
const response=(data,status)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
export function makeAuthorizedProviderCatalogHandler({supabase,verifyLineIdentity,resolvePerson,isReleaseEnabled,centralCanAccess,fetchMaster=fetchProviderMaster}={}){
 if(!supabase?.from||[verifyLineIdentity,resolvePerson,isReleaseEnabled,centralCanAccess].some(f=>typeof f!=='function'))throw new Error('catalog_security_not_configured');
 return async(request,raw)=>{
  if(request.method!=='POST'||!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type')||''))return response({ok:false,error:'invalid_request'},400);
  if(!raw||raw.action!=='provider_catalog'||typeof raw.selectedPersonCode!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.selectedPersonCode)))return response({ok:false,error:'invalid_request'},400);
  const token=/^Bearer ([^\s]+)$/.exec(request.headers.get('authorization')||'')?.[1];
  if(!token)return response({ok:false,error:'unauthenticated'},401);
  try{
   const actor=await verifyLineIdentity(token);
   if(!actor?.userId)return response({ok:false,error:'unauthenticated'},401);
   if(await isReleaseEnabled(actor.userId)!==true)return response({ok:false,error:'feature_not_released'},404);
   const person=await resolvePerson(actor.userId,raw?.selectedPersonCode);
   if(!person?.familyPersonId)return response({ok:false,error:'person_not_found'},404);
   if(await centralCanAccess(actor.userId,person.familyPersonId,'appointments','view')!==true)return response({ok:false,error:'permission_denied'},403);
   // Execute independent reads concurrently only after authorized person checks pass.
   const [catalog,{data:identifiers,error:identifierError}]=await Promise.all([
    fetchMaster(supabase),
    supabase.from('person_identifiers')
     .select('issuer_organization_id,identifier_value,is_verified')
     .eq('person_id',person.personId).eq('identifier_type','hospital_hn')
     .not('issuer_organization_id','is',null).limit(100)
   ]);
   if(identifierError)return response({ok:false,error:'catalog_unavailable'},503);
   const allowedOrgs=new Set(catalog.organizations.map(org=>org.id));
   const grouped=new Map();
   for(const row of identifiers||[]){
    const orgId=row.issuer_organization_id;
    if(!allowedOrgs.has(orgId)||typeof row.identifier_value!=='string'||!row.identifier_value.trim())continue;
    const values=grouped.get(orgId)||[];values.push({value:row.identifier_value.trim(),verified:row.is_verified===true});grouped.set(orgId,values);
   }
   catalog.personHospitalHns=[];
   for(const [organizationId,values] of grouped){
    if(values.length===1)catalog.personHospitalHns.push({organizationId,value:values[0].value,verified:values[0].verified});
   }
   return response({ok:true,catalog},200);
  }catch{return response({ok:false,error:'catalog_unavailable'},503);}
 };
}
