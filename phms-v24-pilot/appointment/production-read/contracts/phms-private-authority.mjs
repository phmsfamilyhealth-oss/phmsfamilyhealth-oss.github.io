// Trusted PHMS authority adapter: SQL function is in private schema and is not exposed
// to browser/PostgREST. This must run from an authenticated, server-only database driver.
export function makePhmsAuthorityAdapter(query){
 if(typeof query!=='function')throw new Error('private_authority_not_configured');
 const centralCanAccess=async(actorId,personId,resource,action)=>{
  const allowed=(['appointments','documents'].includes(resource)&&['view','create','update','delete'].includes(action))||(resource==='persons'&&action==='view');
  if(!actorId||!personId||!allowed)return false;
  try{
   const result=await query('select private.user_can_access_family_person($1::uuid,$2::uuid,$3::text,$4::text) as allowed',[actorId,personId,resource,action]);
   return result?.rows?.length===1&&result.rows[0]?.allowed===true;
  }catch{return false;}
 };
 // Release is controlled by per-person appointment permissions, not a pilot account list.
 // Caller must have already verified the LINE identity; all endpoints enforce
 // centralCanAccess for the selected family person before returning private data or writing.
 const isReleaseEnabled=async(actorId)=>typeof actorId==='string'&&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actorId);
 return {centralCanAccess,isReleaseEnabled};
}
