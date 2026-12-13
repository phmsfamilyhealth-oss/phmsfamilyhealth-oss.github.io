import test from 'node:test';
import assert from 'node:assert/strict';
import {providerChoices,verifyProviderSelection,rankFamilyHospitalHistory} from './provider-hierarchy.mjs';

test('provider options are constrained to the selected hospital and exact department',()=>{
 const master={
  organizations:[{id:'hospital-a',name:'Hospital A'},{id:'hospital-b',name:'Hospital B'}],
  units:[
   {id:'unit-a1',organization_id:'hospital-a',name:'Medicine'},
   {id:'unit-a2',organization_id:'hospital-a',name:'Orthopedics'},
   {id:'unit-b1',organization_id:'hospital-b',name:'Medicine'}
  ],
  clinicians:[
   {id:'doctor-a1',organization_id:'hospital-a',service_unit_id:'unit-a1',display_name:'Doctor A1'},
   {id:'doctor-a2',organization_id:'hospital-a',service_unit_id:'unit-a2',display_name:'Doctor A2'},
   {id:'doctor-a0',organization_id:'hospital-a',service_unit_id:null,display_name:'Hospital-wide doctor'},
   {id:'doctor-b1',organization_id:'hospital-b',service_unit_id:'unit-b1',display_name:'Doctor B1'}
  ]
 };
 const beforeDepartment=providerChoices(master,'hospital-a');
 assert.deepEqual(beforeDepartment.clinicians,[]);
 const medicine=providerChoices(master,'hospital-a','unit-a1');
 assert.deepEqual(medicine.clinicians.map(x=>x.id),['doctor-a1']);
 assert.deepEqual(medicine.units.map(x=>x.id),['unit-a1','unit-a2']);
 assert.equal(verifyProviderSelection(master,{organizationId:'hospital-a',unitId:'unit-a1',clinicianId:'doctor-a1'}),true);
 assert.equal(verifyProviderSelection(master,{organizationId:'hospital-a',unitId:'unit-a1',clinicianId:'doctor-a2'}),false);
 assert.equal(verifyProviderSelection(master,{organizationId:'hospital-a',unitId:'unit-a1',clinicianId:'doctor-b1'}),false);
});

test('family hospital fallback ranks only authorized catalog organizations',()=>{
 const ranked=rankFamilyHospitalHistory([
  {organization_id:'hospital-a',created_at:'2026-01-01'},
  {organization_id:'hospital-b',created_at:'2026-03-01'},
  {organization_id:'hospital-a',created_at:'2026-02-01'},
  {organization_id:'hospital-c',created_at:'2026-04-01'},
  {organization_id:'not-in-catalog',created_at:'2026-05-01'}
 ],['hospital-a','hospital-b','hospital-c'],3);
 assert.deepEqual(ranked,[
  {id:'hospital-a',count:2},
  {id:'hospital-c',count:1},
  {id:'hospital-b',count:1}
 ]);
});
