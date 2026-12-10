// Authenticated, person-scoped transport for PHMS appointment wizard drafts.
// The browser sends only the selected family-person code and LINE ID token.
// Actor/family IDs and all authorization decisions remain server-side.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS=new Set(['draft_list','draft_get','draft_save','draft_delete','draft_photo_put']);

export function makeLiffAppointmentDraftClient({liff,endpoint,fetchImpl=fetch}={}){
 if(!liff?.getIDToken||typeof fetchImpl!=='function'||typeof endpoint!=='string')
  throw new Error('draft_client_unconfigured');
 const url=new URL(endpoint);
 if(url.protocol!=='https:'||!url.pathname.endsWith('/phms-v24-appointment-confirm'))
  throw new Error('unsafe_draft_endpoint');

 return async function request(action,{selectedPersonCode,draftId,payload,slot,mimeType,base64,fileName}={}){
  if(!ACTIONS.has(action))throw new Error('unsupported_draft_action');
  if(!UUID.test(selectedPersonCode||''))throw new Error('person_required');
  if(action!=='draft_list'&&!UUID.test(draftId||''))throw new Error('invalid_draft_id');
  if(action==='draft_save'&&(!payload||typeof payload!=='object'||Array.isArray(payload)||
    payload.version!==1||!payload.fields||typeof payload.fields!=='object'||Array.isArray(payload.fields)))
   throw new Error('invalid_draft');
  if(action==='draft_photo_put'&&(!/^(notice-[12]|main-[1-5]|step-[0-9]{1,2}-[1-5])$/.test(slot||'')||
    !['image/jpeg','image/png','image/webp'].includes(mimeType)||typeof base64!=='string'||!base64.length))
   throw new Error('invalid_photo');

  const token=liff.getIDToken();
  if(typeof token!=='string'||!token)throw new Error('unauthenticated');
  const body={action,selectedPersonCode};
  if(draftId)body.draftId=draftId;
  if(payload)body.payload=payload;
  if(slot)body.slot=slot;
  if(mimeType)body.mimeType=mimeType;
  if(base64)body.base64=base64;
  if(fileName)body.fileName=String(fileName).slice(0,200);

  let response;
  try{
   response=await fetchImpl(url.href,{
    method:'POST',
    headers:{'content-type':'application/json',authorization:'Bearer '+token},
    body:JSON.stringify(body),
    cache:'no-store'
   });
  }catch{
   throw new Error('network_error');
  }
  let result;
  try{result=await response.json();}catch{throw new Error('invalid_response');}
  if(!response.ok||result?.ok!==true)throw new Error(result?.error||'draft_request_failed');
  return result;
 }
}
