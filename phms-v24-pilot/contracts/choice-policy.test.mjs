import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
let confirmCount=0,alertCount=0,answer=false;
const window={confirm:()=>{confirmCount++;return answer},alert:()=>{alertCount++}};
vm.runInNewContext(readFileSync(new URL('../shared/choice-policy.js',import.meta.url),'utf8'),{window});
const n=window.phmsChoice.next;
assert.equal(n('','a').value,'a');assert.equal(n('a','b').value,'b');assert.equal(n('a','a').value,'');assert.equal(confirmCount,0);
assert.equal(n('a','a',{required:true}).apply,false);answer=true;assert.equal(n('a','a',{required:true}).value,'');assert.equal(confirmCount,2);
assert.equal(n('a','a',{retain:true}).apply,false);assert.equal(alertCount,1);assert.equal(n('a','a',{empty:'none'}).value,'none');console.log('PHMS_CHOICE_POLICY_PASS');
