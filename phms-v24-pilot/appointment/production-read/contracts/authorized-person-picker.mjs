// Profile enrichment runs only after category authorization; additionally enforce persons/view.
async function visualProfile(supabase,actor,rows,centralCanAccess,signPersonPhoto){
 const map=new Map();
 let inlineBudget=3*1024*1024; // Bound the authorized response across all families.
 for(let offset=0;offset<rows.length;offset+=4){
  await Promise.all(rows.slice(offset,offset+4).map(async row=>{
   try{
    if(await centralCanAccess(actor.userId,row.id,'persons','view')!==true)return;
    const [color,pref,photos]=await Promise.all([
     supabase.from('person_ui_preferences').select('card_color').eq('person_id',row.person_id).maybeSingle(),
     supabase.from('person_photo_preferences').select('photo_id').eq('viewer_user_id',actor.userId).eq('family_person_id',row.id).maybeSingle(),
     supabase.from('person_photos').select('id,uploaded_by,visibility,is_person_shared_default,object_name,bucket_id,mime_type,byte_size').eq('family_person_id',row.id).eq('family_id',row.family_id).eq('person_id',row.person_id).eq('status','active').order('created_at',{ascending:false}).limit(100)
    ]);
    const value=String(color.data?.card_color||'');
    const profile={cardColor:/^#[0-9a-f]{6}$/i.test(value)?value:null,avatarUrl:null};
    map.set(row.id,profile);
    if(photos.error||!Array.isArray(photos.data))return;
    const allowed=photos.data.filter(p=>(p.visibility==='shared'||p.uploaded_by===actor.userId)&&p.bucket_id==='phms-person-photos'&&typeof p.object_name==='string'&&/^image\/(jpeg|png|webp|gif)$/.test(p.mime_type||''));
    const photo=allowed.find(p=>p.id===pref.data?.photo_id)||allowed.find(p=>p.visibility==='shared'&&p.is_person_shared_default);
    if(!photo)return;
    const size=Number(photo.byte_size);
    const inlineLimit=Number.isFinite(size)&&size>0&&size<=512*1024&&size<=inlineBudget?size:0;
    inlineBudget-=inlineLimit;
    const signed=typeof signPersonPhoto==='function'?await signPersonPhoto(photo.bucket_id,photo.object_name,photo.mime_type,inlineLimit):null;
    if(typeof signed==='string'&&signed)profile.avatarUrl=signed;
   }catch{/* profile failure never blocks existing authorized member list */}
  }));
 }
 return map;
}
// Trusted owner-pilot member discovery. No family or actor identifier is accepted from the browser.
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
export function makeAuthorizedPersonPicker({supabase,verifyLineIdentity,isReleaseEnabled,centralCanAccess,getActivePerson,signPersonPhoto}={}){
 if(!supabase?.from||[verifyLineIdentity,isReleaseEnabled,centralCanAccess].some(x=>typeof x!=='function'))throw Error('person_picker_not_configured');
 return async function listPeople(request,raw){
  if(request.method!=='POST'||raw?.action!=='person_options')return response({ok:false,error:'invalid_request'},400);
  const token=/^Bearer ([^\s]+)$/.exec(request.headers.get('authorization')||'')?.[1];
  if(!token)return response({ok:false,error:'unauthenticated'},401);
  try{
   const actor=await verifyLineIdentity(token);
   if(!actor?.userId)return response({ok:false,error:'unauthenticated'},401);
   if(await isReleaseEnabled(actor.userId)!==true)return response({ok:false,error:'feature_not_released'},404);
   const memberships=await supabase.from('family_memberships').select('family_id').eq('user_id',actor.userId).eq('status','active').limit(100);
   if(memberships.error||!Array.isArray(memberships.data))return response({ok:false,error:'members_unavailable'},503);
   const families=[...new Set(memberships.data.map(x=>x.family_id).filter(Boolean))];
   if(!families.length)return response({ok:true,people:[]});
   const rows=await supabase.from('family_persons').select('id,family_id,person_id,status').in('family_id',families).limit(500);
   if(rows.error||!Array.isArray(rows.data))return response({ok:false,error:'members_unavailable'},503);
   const authorized=[];
   // Bounded concurrency: central view AND create permissions remain individually required.
   for(let offset=0;offset<rows.data.length;offset+=4){
    const batch=await Promise.all(rows.data.slice(offset,offset+4).map(async row=>{
     if(row.status==='inactive'||!row.id||!row.person_id)return null;
     if(await centralCanAccess(actor.userId,row.id,'appointments','view')!==true)return null;
     if(await centralCanAccess(actor.userId,row.id,'appointments','create')!==true)return null;
     return row;
    }));
    for(const row of batch)if(row)authorized.push(row);
   }
   const ids=[...new Set(authorized.map(x=>x.person_id))];
   if(!ids.length)return response({ok:true,people:[]});
   // These reads occur only AFTER successful authorization for each person.
   const [names,labels,selected]=await Promise.all([
    supabase.from('persons').select('id,display_name,nickname,first_name,last_name').in('id',ids).limit(500),
    supabase.from('family_person_view_labels').select('family_person_id,display_label').eq('viewer_user_id',actor.userId).in('family_person_id',authorized.map(x=>x.id)).limit(500),
    (async()=>{try{return typeof getActivePerson==='function'?await getActivePerson(actor.userId):null}catch{return null}})()
   ]);
   if(names.error||!Array.isArray(names.data)||labels.error)return response({ok:false,error:'members_unavailable'},503);
   const byId=new Map(names.data.map(n=>[n.id,n]));
   const customById=new Map((labels.data||[]).map(x=>[x.family_person_id,String(x.display_label||'').trim()]));
   const people=authorized.map(row=>{
    const n=byId.get(row.person_id);
    return n?{id:row.id,name:String(customById.get(row.id)||String(n.nickname||'').trim()||[n.first_name,n.last_name].filter(Boolean).join(' ').trim()||String(n.display_name||'').trim()||'สมาชิกครอบครัว').slice(0,160)}:null;
   }).filter(Boolean);
   const visuals=await visualProfile(supabase,actor,authorized,centralCanAccess,signPersonPhoto);
   for(const p of people)Object.assign(p,visuals.get(p.id)||{cardColor:null,avatarUrl:null});
   // Only share the currently selected PHMS LINE context when that person is in
   // the actor's independently authorized appointment-create list.
   const activePersonId=typeof selected==='string'&&people.some(x=>x.id===selected)?selected:null;
   return response({ok:true,people,activePersonId});
  }catch{return response({ok:false,error:'members_unavailable'},503)}
 };
}
