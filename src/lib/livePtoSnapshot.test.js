import {test} from "node:test";
import assert from "node:assert/strict";
import {applyLivePtoSnapshot} from "./livePtoSnapshot.js";
const old = [{id:"E",pto_balance_days:7,available_days:7,pto_balance:56,full_name:"Employee"}];
const synced = [{id:"E",pto_balance_days:3,available_days:3,pto_balance:24,shift_start:"09:00"}];
test("live balance wins over stale spreadsheet while retaining schedule",()=>{
 const [e]=applyLivePtoSnapshot(synced,old,[{employee_id:"E",current_available_days:7,vacation_days:11,vacation_taken:0}]);
 assert.equal(e.pto_balance_days,7);assert.equal(e.available_days,7);assert.equal(e.pto_balance,56);assert.equal(e.shift_start,"09:00");
});
test("genuine zero wins over legacy fields",()=>assert.equal(applyLivePtoSnapshot(synced,old,[{employee_id:"E",current_available_days:0,available_days:7}])[0].pto_balance_days,0));
test("missing or ambiguous live row preserves prior balance instead of sheet amount",()=>{
 assert.equal(applyLivePtoSnapshot(synced,old,[])[0].pto_balance_days,7);
 assert.equal(applyLivePtoSnapshot(synced,old,[{employee_id:"E",current_available_days:1},{employee_id:"E",current_available_days:2}])[0].pto_balance_days,7);
});
