/* PHMS repeat selection policy v2.0 — confirm only real dependent-data impact. */
(function(root){
 'use strict';
 function next(current,value,{impact=false,retain=false,empty='',warning=''}={}){
  const repeated=current===value;
  if(repeated&&retain)return {apply:false,value:current};
  const target=repeated?empty:value;
  if(impact&&!root.confirm(warning||'ข้อมูลที่กรอกในหมวดนี้อาจหายหรือไม่ถูกนำไปบันทึก ต้องการเปลี่ยนตัวเลือกหรือไม่?'))return {apply:false,value:current};
  return {apply:true,value:target};
 }
 root.phmsChoice=Object.freeze({next});
})(window);
