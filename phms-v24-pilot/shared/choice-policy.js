/* PHMS repeat selection policy v1.0. UI state only; no authorization or data writes. */
(function(root){
 'use strict';
 function next(current,value,{required=false,retain=false,empty='',warning=''}={}){
  if(current!==value)return {apply:true,value};
  if(retain){root.alert(warning||'รายการนี้ต้องมีค่าเสมอ กรุณาเลือกตัวเลือกอื่นแทน');return {apply:false,value:current};}
  if(required&&!root.confirm(warning||'ยกเลิกตัวเลือกนี้หรือไม่? จำเป็นต้องเลือกใหม่ก่อนบันทึก'))return {apply:false,value:current};
  return {apply:true,value:empty};
 }
 root.phmsChoice=Object.freeze({next});
})(window);
