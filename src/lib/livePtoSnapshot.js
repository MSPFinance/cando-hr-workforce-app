// The roster spreadsheet is operational schedule input, not the live PTO ledger.
const signedDayValue = value => value === null || value === undefined || String(value).trim() === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const dayValue = value => { const days = signedDayValue(value); return days === null || days < 0 ? null : days; };
export function classifyPtoSnapshot(row) {
  const values = [row?.current_available_days, row?.available_days, row?.pto_balance_days].map(signedDayValue).filter(value => value !== null);
  return !values.length ? "missing" : new Set(values).size > 1 ? "conflict" : "recorded";
}
export function ptoAvailabilityText(employee, days) {
  if (employee?.pto_balance_status === "missing") return "Pending verification";
  if (employee?.pto_balance_status === "conflict") return "Needs reconciliation";
  return `${days} day(s)`;
}
const employeeKey = employee => String(employee?.supabase_employee_id || employee?.employee_id || employee?.id || "").trim();
const keys = ["pto_balance_days", "available_days", "current_available_days", "pto_balance", "vacation_entitlement_days", "vacation_taken_days"];
export function applyLivePtoSnapshot(syncedEmployees, previousEmployees, balances) {
  const prior = new Map(previousEmployees.map(employee => [employeeKey(employee), employee]));
  const byId = new Map();
  const duplicateIds = new Set();
  for (const row of balances) {
    const id = String(row.employee_id || "").trim();
    if (!id) continue;
    if (byId.has(id)) duplicateIds.add(id);
    byId.set(id, row);
  }
  return syncedEmployees.map(employee => {
    const id = employeeKey(employee);
    const row = duplicateIds.has(id) ? null : byId.get(id);
    const previous = prior.get(id) || {};
    const result = {...employee};
    // Do not let the older sheet overwrite the previously known live values.
    for (const key of keys) {
      if (Object.hasOwn(previous, key)) result[key] = previous[key];
      else delete result[key];
    }
    result.pto_balance_status = duplicateIds.has(id) ? "conflict" : classifyPtoSnapshot(row);
    if (!row) return result;
    const days = signedDayValue(row.current_available_days) ?? signedDayValue(row.available_days) ?? signedDayValue(row.pto_balance_days);
    if (days !== null) Object.assign(result, {pto_balance_days:days,available_days:days,current_available_days:days,pto_balance:days*8});
    const entitlement = dayValue(row.vacation_days);
    const taken = dayValue(row.vacation_taken);
    if (entitlement !== null) result.vacation_entitlement_days = entitlement;
    if (taken !== null) result.vacation_taken_days = taken;
    return result;
  });
}
