// Pure provider hierarchy for offline Smart Appointment. The server must query and
// revalidate current healthcare master data and permissions before writing anything.
export function providerChoices(master, organizationId, unitId=null) {
 const organizations=(master?.organizations??[]).filter(x=>x?.id&&!x.deleted_at);
 const org=organizations.find(x=>x.id===organizationId);
 const units=org?(master?.units??[]).filter(x=>x?.organization_id===org.id&&!x.deleted_at):[];
 const selectedUnit=units.find(x=>x.id===unitId);
 // Clinicians are shown only after a service unit is selected, and must belong
 // to that exact hospital AND exact service unit. Hospital-wide/null-unit entries
 // are not mixed into every department.
 const clinicians=org&&selectedUnit?(master?.clinicians??[]).filter(x=>x?.organization_id===org.id&&x?.service_unit_id===selectedUnit.id&&!x.deleted_at):[];
 return {organizations,units,clinicians};
}
export function verifyProviderSelection(master,selection){
 const {organizationId,unitId,clinicianId}=selection??{};
 if(!organizationId)return false;
 const {organizations,units,clinicians}=providerChoices(master,organizationId,unitId);
 if(!organizations.some(x=>x.id===organizationId))return false;
 if(unitId&&!units.some(x=>x.id===unitId))return false;
 if(clinicianId&&!clinicians.some(x=>x.id===clinicianId))return false;
 return true;
}


// Family fallback for hospital quick choices. Returns aggregate organization IDs only;
// no member names, diagnoses, clinician names, appointment details or member identifiers.
export function rankFamilyHospitalHistory(rows, allowedOrganizationIds, limit = 3) {
 const allowed = new Set(Array.isArray(allowedOrganizationIds) ? allowedOrganizationIds : []);
 const counts = new Map();
 for (const row of Array.isArray(rows) ? rows : []) {
  const id = String(row?.organization_id || '');
  if (!id || !allowed.has(id)) continue;
  const stamp = String(row?.planned_visit_date || row?.appointment_at || row?.created_at || '');
  const item = counts.get(id) || { id, count: 0, lastUsed: '' };
  item.count += 1;
  if (stamp > item.lastUsed) item.lastUsed = stamp;
  counts.set(id, item);
 }
 return [...counts.values()]
  .sort((a, b) => b.count - a.count || b.lastUsed.localeCompare(a.lastUsed) || a.id.localeCompare(b.id))
  .slice(0, Math.max(0, limit))
  .map(({ id, count }) => ({ id, count }));
}

export async function loadFamilyHospitalHistory({ supabase, actorUserId, person, centralCanAccess, allowedOrganizationIds }) {
 const empty = { organizations: [] };
 if (!supabase?.from || !actorUserId || !person?.familyId || !person?.familyPersonId || typeof centralCanAccess !== 'function') return empty;
 try {
  const members = await supabase.from('family_persons')
   .select('id,status')
   .eq('family_id', person.familyId)
   .eq('status', 'active')
   .neq('id', person.familyPersonId)
   .limit(100);
  if (members.error || !Array.isArray(members.data) || !members.data.length) return empty;

  const authorizedIds = [];
  for (let offset = 0; offset < members.data.length; offset += 4) {
   const batch = await Promise.all(members.data.slice(offset, offset + 4).map(async row => {
    if (!row?.id || row.id === person.familyPersonId) return null;
    try {
     return await centralCanAccess(actorUserId, row.id, 'appointments', 'view') === true ? row.id : null;
    } catch {
     return null;
    }
   }));
   for (const id of batch) if (id) authorizedIds.push(id);
  }
  if (!authorizedIds.length) return empty;

  // Select only provider IDs and timestamps, after permission checks.
  const history = await supabase.from('appointments')
   .select('organization_id,created_at,appointment_at,planned_visit_date')
   .eq('family_id', person.familyId)
   .in('family_person_id', authorizedIds)
   .is('deleted_at', null)
   .order('created_at', { ascending: false })
   .limit(500);
  if (history.error || !Array.isArray(history.data)) return empty;
  return { organizations: rankFamilyHospitalHistory(history.data, allowedOrganizationIds, 3) };
 } catch {
  // Family fallback is optional and must never block the selected person's own catalog.
  return empty;
 }
}
