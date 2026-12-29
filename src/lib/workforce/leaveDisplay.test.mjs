import test from "node:test";
import assert from "node:assert/strict";
import { verifiedPtoDays, balanceSnapshot, approvalDetail, leaveDuration } from "./leaveDisplay.mjs";
const row = (v) => ({ employee_id: "1", pto_balance_days: v, current_available_days: v, available_days: v, vacation_days: 12, vacation_taken: 3 });
test("negative HR-confirmed PTO balance is shown signed", () => { assert.equal(verifiedPtoDays(row(-6)), -6); assert.equal(balanceSnapshot("1", row(-2.5)).ptoDays, -2.5); });
test("positive and zero balances unchanged", () => { assert.equal(verifiedPtoDays(row(4)), 4); assert.equal(verifiedPtoDays(row(0)), 0); });
test("conflicting or missing counters stay unverified", () => { assert.equal(verifiedPtoDays({ pto_balance_days: -1, current_available_days: -2, available_days: -1 }), null); assert.equal(verifiedPtoDays({ pto_balance_days: -1 }), null); assert.equal(verifiedPtoDays(null), null); });
test("entitlement and durations still reject negatives", () => { const b = balanceSnapshot("1", { ...row(1), vacation_days: -5, vacation_taken: -1 }); assert.equal(b.entitlement, null); assert.equal(b.taken, null); assert.equal(leaveDuration({ type: "PTO", requested_days: -1 }), null); });
test("approval from a negative balance says insufficient", () => { const d = approvalDetail({ type: "PTO - Planned", employee_id: "1", requested_days: 1 }, { employee_id: "1", verifiedLeaveBalance: balanceSnapshot("1", row(-2)) }); assert.match(d, /Current: -2 days/); assert.match(d, /Insufficient balance/); });
