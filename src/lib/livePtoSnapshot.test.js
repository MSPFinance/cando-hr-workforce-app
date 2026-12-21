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

test("aligned negative PTO is a recorded balance and renders with its sign",()=>{
 const [e]=applyLivePtoSnapshot(synced,old,[{employee_id:"E",current_available_days:-4,available_days:"-4",pto_balance_days:-4,vacation_days:12,vacation_taken:16}]);
 assert.equal(e.pto_balance_days,-4);assert.equal(e.available_days,-4);assert.equal(e.current_available_days,-4);assert.equal(e.pto_balance,-32);assert.equal(e.pto_balance_status,"recorded");assert.equal(ptoAvailabilityText(e,e.pto_balance_days),"-4 day(s)");
});
test("negative conflicting aliases still require reconciliation; entitlement cannot be negative",()=>{
 assert.equal(classifyPtoSnapshot({current_available_days:-4,available_days:0,pto_balance_days:-4}),"conflict");
 const [e]=applyLivePtoSnapshot(synced,old,[{employee_id:"E",current_available_days:-4,vacation_days:-1,vacation_taken:-1}]);
 assert.equal(e.vacation_entitlement_days,undefined);assert.equal(e.vacation_taken_days,undefined);
});
