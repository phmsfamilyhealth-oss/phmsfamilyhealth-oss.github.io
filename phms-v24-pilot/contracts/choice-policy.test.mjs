import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
let calls=0,answer=false;const window={confirm:()=>{calls++;return answer}};
vm.runInNewContext(readFileSync(new URL('../shared/choice-policy.js',import.meta.url),'utf8'),{window});
const n=window.phmsChoice.next;
assert.equal(n('','a').value,'a');assert.equal(n('a','b').value,'b');assert.equal(n('a','a').value,'');assert.equal(n('a','a',{required:true}).value,'');assert.equal(n('a','a',{retain:true}).apply,false);assert.equal(calls,0);
for(const target of ['a','b']){assert.equal(n('a',target,{impact:true}).apply,false);}
answer=true;assert.equal(n('a','a',{impact:true}).value,'');assert.equal(n('a','b',{impact:true}).value,'b');assert.equal(calls,4);console.log('PHMS_CHOICE_POLICY_PASS');
