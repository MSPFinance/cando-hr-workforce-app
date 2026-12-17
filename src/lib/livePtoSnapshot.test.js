import {test} from "node:test";
import assert from "node:assert/strict";
import {applyLivePtoSnapshot,classifyPtoSnapshot,ptoAvailabilityText} from "./livePtoSnapshot.js";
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

test("a missing balance is not presented as a verified zero",()=>{
 assert.equal(classifyPtoSnapshot(null),"missing");
 assert.equal(ptoAvailabilityText({pto_balance_status:"missing"},0),"Pending verification");
 assert.equal(ptoAvailabilityText({pto_balance_status:"recorded"},0),"0 day(s)");
});
test("diverging aliases display reconciliation status",()=>{
 assert.equal(classifyPtoSnapshot({current_available_days:0,pto_balance_days:4}),"conflict");
 assert.equal(ptoAvailabilityText({pto_balance_status:"conflict"},0),"Needs reconciliation");
});
