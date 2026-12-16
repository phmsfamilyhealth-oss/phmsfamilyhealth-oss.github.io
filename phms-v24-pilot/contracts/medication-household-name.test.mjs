import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const page=readFileSync(new URL('../medication/index.html',import.meta.url),'utf8');
const write=readFileSync(new URL('../medication/production-write/edge-candidate/medication-write-index.ts',import.meta.url),'utf8');

test('medication form separates the package label from the household display name',()=>{
 assert.match(page,/field\('name','ชื่อยาตามฉลาก'/);
 assert.match(page,/field\('householdName','ชื่อเรียกในบ้าน'/);
 assert.match(page,/ชื่อที่สมาชิกทุกคนในบ้านใช้เรียกให้ตรงกัน/);
 assert.match(page,/householdName:'',generic:/);
 assert.match(page,/householdName\|\|x\.data\.name/);
 assert.match(page,/rr\('ชื่อเรียกในบ้าน',x\.householdName\)\+rr\('ชื่อยาตามฉลาก',x\.name\)/);
});

test('household name is optional and never replaces the canonical medication name',()=>{
 assert.match(write,/'name','householdName','generic'/);
 assert.match(write,/if\(!clamp\(p\.name,200\)\)return 'medication_name_required'/);
 assert.match(write,/generic_name:generic,medication_name:clamp\(p\.name,200\)/);
 assert.match(write,/household_name:clamp\(p\.householdName,120\)/);
});

test('family-scoped alias is registered only after canonical commit',()=>{
 assert.match(write,/if\(householdAlias&&production\.medicationMasterId\)/);
 assert.match(write,/canonicalCommit:true/);
 assert.match(write,/public\.medication_aliases/);
 assert.match(write,/'household'/);
 assert.match(write,/person\.familyId,person\.personId,actor\.userId/);
});

test('real draft list returns both the household label and the package label',()=>{
 assert.match(write,/householdName:clamp\(x\.draft\?\.householdName,120\)/);
 assert.match(write,/medicationName:clamp\(x\.draft\?\.name,200\)/);
});

test('medication Draft Center is in the header beside the retained font-size control',()=>{
 assert.ok(page.includes('<div class="phms-header-actions phms-medication-actions"><span class="version phms-ui-version">v2.4.116</span><div class="phms-header-action-buttons">'));
 assert.ok(page.includes('id="phmsHeaderModeToggle"')||page.includes("phmsHeaderModeToggle"));
 assert.ok(page.includes('phmsHeaderMoreToggle'));
 assert.ok(page.includes("menu.append(fontTools,draftArea,reset)"));
 assert.ok(page.includes("draftVisibleCount+10"));
 assert.ok(page.includes("กำลังโหลดร่างที่เก่ากว่า"));
 assert.ok(page.includes("height:min(460px,64dvh)"));
 assert.ok(page.includes('id="phmsFontToggle"'));
 assert.ok(page.includes('id="draftOpenArea" class="phms-draft-trigger"'));
 assert.ok(page.includes('id="draftFeedback"'));
 assert.match(page,/count\.hidden=drafts\.length===0/);
 assert.match(page,/trigger\.disabled=!personReady\(\)\|\|realDraftBusy/);
 assert.match(page,/draftListOpen=true;syncDraftPanel\(\);showMedDialog\('medDraftDialog'\)/);
 assert.match(page,/triggerTitle\.textContent='📂'/);
 assert.match(page,/dataset\.retryDrafts/);
 assert.doesNotMatch(page,/if\(d\.person!==selected\|\|!drafts\.length\)return/);
});

test('medication Draft Center has a visible retry state and shared compact card hierarchy',()=>{
 assert.match(page,/draftListLoading=false/);
 assert.doesNotMatch(page,/draftListLoading\?'⏳':draftListFailed\?'🔄':'📂'/);
 assert.match(page,/medicationDraftListState\('loading'\)/);
 assert.match(page,/medicationDraftListState\('error'\)/);
 assert.match(page,/ยังโหลดคลังร่างไม่สำเร็จ/);
 assert.match(page,/ลองโหลดอีกครั้ง/);
 assert.match(page,/async function loadRealDrafts\(\{prompt=false\}=\{\}\)/);
 assert.match(page,/await loadRealDrafts\(\)/);
 assert.match(page,/phms-draft-card-info/);
 assert.match(page,/phms-draft-card-tools/);
 assert.doesNotMatch(page,/const who=/);
 assert.match(page,/function loadMedicationDraftThumbnails/);
});
