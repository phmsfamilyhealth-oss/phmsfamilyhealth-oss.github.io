import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateAppointmentDraft} from './scenario-validator.mjs';
const edge=readFileSync(new URL('../../supabase/functions/phms-v24-appointment-confirm/edge-candidate/appointment-confirm-index.ts',import.meta.url),'utf8');
const migration=readFileSync(new URL('../../supabase/migrations/20261227134807_allow_booked_appointment_date_without_time.sql',import.meta.url),'utf8');
test('date-only Booked appointments pass validation without a synthetic time',()=>{
 const result=validateAppointmentDraft({scenario:'booked',date:'2026-12-28',time_known:false,time:null,status:'planned'});
 assert.deepEqual(result,{ok:true,errors:[]});
 assert.ok(edge.includes("typeof raw.time_known!=='boolean'"));
 assert.ok(!edge.includes("raw.scenario==='booked'&&!raw.time_known"));
 assert.ok(edge.includes("const appointmentAt=draft.time?draft.date+'T'+draft.time+':00+07:00':null;"));
 assert.ok(edge.includes('visit_time_known:draft.raw.time_known,appointment_at:appointmentAt'));
});
test('database constraint permits date-only booked and walk-in planned visits',()=>{
 assert.ok(migration.includes("visit_mode IN ('booked','walk_in')"));
 assert.ok(migration.includes('appointment_at IS NULL'));
 assert.ok(migration.includes('planned_visit_date IS NOT NULL'));
 assert.ok(migration.includes("status IN ('planned','scheduled')"));
});
