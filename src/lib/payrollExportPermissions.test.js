import test from "node:test";
import assert from "node:assert/strict";
import { canExportPayrollCsv } from "./payrollExportPermissions.js";

test("authorized management, reporting and payroll roles can export", () => {
  for (const role of ["Manager", "Reporting", "Payroll", "HR", "Admin"]) {
    assert.equal(canExportPayrollCsv(role), true, role);
  }
});

test("temporary TL and approval access does not grant bulk payroll export", () => {
  for (const role of ["TL", "Approvals", "Executive", "Employee", "Agent", "", null, undefined]) {
    assert.equal(canExportPayrollCsv(role), false, String(role));
  }
});

test("job titles and unrelated case variants cannot elevate privileges", () => {
  for (const role of ["manager", "Manager, Employee", "Operations Manager", "agent"]) {
    assert.equal(canExportPayrollCsv(role), false, role);
  }
});
