// Offline evidence comparison only. Never writes a balance or infers a missing event.
const SCALE = 10000;
const id = value => typeof value === "string" && value.trim() === value && value.length > 0;
const reference = value => typeof value === "string" && value.trim().length > 0;
const time = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString() === (value.length === 20 ? value.replace("Z", ".000Z") : value) ? t : null;
};
const days = value => {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+(?:\.\d{1,4})?$/.test(value))) return null;
  const n = Number(value), units = Math.round(n * SCALE);
  return Number.isSafeInteger(units) && n >= 0 && n === units / SCALE ? units : null;
};
const wholeDays = value => {
  const d = days(value);
  return d !== null && d > 0 && d % SCALE === 0 ? d : null;
};
const scalar = units => units === null ? null : units / SCALE;

function group(rows, roster, kind) {
  if (!Array.isArray(rows)) throw Error("Missing " + kind);
  const grouped = new Map();
  for (const row of rows) {
    if (!row || !roster.has(row.employeeId)) throw Error("Unscoped " + kind);
    if (!grouped.has(row.employeeId)) grouped.set(row.employeeId, []);
    grouped.get(row.employeeId).push(row);
  }
  return grouped;
}

export function reconcileProtectedPto(input) {
  const cutoff = time(input?.asOf);
  if (cutoff === null || !Array.isArray(input?.employeeIds) || !input.employeeIds.length ||
      input.employeeIds.some(x => !id(x)) || new Set(input.employeeIds).size !== input.employeeIds.length ||
      !reference(input.rosterReference)) throw Error("Missing or ambiguous roster or cutoff");
  const roster = new Set(input.employeeIds);
  const baselines = group(input.baselines, roster, "baseline");
  const events = group(input.events, roster, "event");
  const current = group(input.currentBalances, roster, "current balance");
  const eventIds = new Set(), owners = new Map();
  function claim(employeeId, requestId) {
    if (!id(requestId)) throw Error("Missing request ID");
    if (owners.has(requestId) && owners.get(requestId) !== employeeId) throw Error("Conflicting request ownership");
    owners.set(requestId, employeeId);
  }
  for (const e of input.events) {
    if (!id(e.eventId) || eventIds.has(e.eventId)) throw Error("Duplicate or missing event ID");
    eventIds.add(e.eventId);
    if (e.kind !== "accrued" && e.kind !== "adjusted") claim(e.employeeId, e.requestId);
  }
  for (const b of input.baselines) if (Array.isArray(b.baselineReservations)) {
    for (const r of b.baselineReservations) claim(b.employeeId, r?.requestId);
  }
  const rows = input.employeeIds.map(employeeId => {
    const b = baselines.get(employeeId) || [], c = current.get(employeeId) || [];
    const history = events.get(employeeId) || [];
    const issues = [];
    let expected = null, actual = null;
    if (c.length !== 1) issues.push(c.length ? "duplicate_current" : "missing_current");
    else {
      const values = [c[0].pto_balance_days,c[0].current_available_days,c[0].available_days].map(days);
      if (values[0] === null || values.some(v => v !== values[0])) issues.push("unverified_current");
      else if (time(c[0].asOf) !== cutoff || !reference(c[0].sourceReference)) issues.push("unverified_current_cutoff");
      else actual = values[0];
    }
    const review = code => {issues.push(code);return {employeeId,status:"needs_evidence",expectedDays:null,currentDays:scalar(actual),deltaDays:null,issues};};
    if (b.length !== 1) return review(b.length ? "duplicate_baseline" : "missing_baseline");
    const base = b[0], from = time(base.asOf), opening = days(base.availableDays);
    if (from === null || from > cutoff || opening === null || !reference(base.sourceReference)) return review("invalid_baseline");
    if (base.coverage?.complete !== true || base.coverage?.otherChangesReviewed !== true ||
        time(base.coverage?.through) !== cutoff || !reference(base.coverage?.reference) ||
        !Array.isArray(base.baselineReservations)) return review("unverified_ledger_coverage");
    expected = opening;
    const reservations = new Map();
    for (const r of base.baselineReservations) {
      const quantity = wholeDays(r.days);
      if (quantity === null || reservations.has(r.requestId) || !reference(r.reference)) return review("unverified_baseline_reservation");
      reservations.set(r.requestId,{quantity,refunded:false,at:from});
    }
    // Optional opening breakdown (entitlement - prior taken = opening available).
    // When supplied it must reconcile exactly; it never replaces the protected value.
    if (base.entitlementDays !== undefined || base.priorTakenDays !== undefined) {
      const entitled = days(base.entitlementDays), taken = days(base.priorTakenDays);
      if (entitled === null || taken === null || entitled - taken !== opening) return review("baseline_breakdown_mismatch");
    }
    // approved/refunded: whole-day PTO reservations. accrued: post-baseline accrual
    // credit (may be fractional). adjusted: separately authorized credit/debit.
    const quantityOf = e => e.kind === "approved" || e.kind === "refunded" ? wholeDays(e.days)
      : e.kind === "accrued" ? (days(e.days) > 0 ? days(e.days) : null)
      : e.kind === "adjusted" ? (days(e.days) > 0 && ["credit","debit"].includes(e.direction) && reference(e.authorization) ? days(e.days) : null)
      : null;
    const ordered = history.map(e => ({...e,at:time(e.occurredAt),quantity:quantityOf(e)}));
    if (ordered.some(e => e.at === null || e.at <= from || e.at > cutoff || e.quantity === null || !reference(e.reference) ||
        !["approved","refunded","accrued","adjusted"].includes(e.kind))) return review("invalid_or_out_of_period_event");
    ordered.sort((a,b) => a.at-b.at || a.eventId.localeCompare(b.eventId));
    for (const e of ordered) {
      if (e.kind === "accrued" || e.kind === "adjusted") {
        expected += e.kind === "adjusted" && e.direction === "debit" ? -e.quantity : e.quantity;
        if (!Number.isSafeInteger(expected) || expected < 0) return review("invalid_projected_balance");
        continue;
      }
      const previous = reservations.get(e.requestId);
      if (e.kind === "approved") {
        if (previous) return review("duplicate_or_reopened_approval");
        reservations.set(e.requestId,{quantity:e.quantity,refunded:false,at:e.at});
        expected -= e.quantity;
      } else {
        if (!previous || previous.refunded || previous.quantity !== e.quantity || previous.at >= e.at) return review("unverified_or_duplicate_refund");
        previous.refunded = true;
        expected += e.quantity;
      }
      if (!Number.isSafeInteger(expected) || expected < 0) return review("invalid_projected_balance");
    }
    const status = actual === null ? "needs_evidence" : actual === expected ? "matched" : "mismatch";
    return {employeeId,status,expectedDays:scalar(expected),currentDays:scalar(actual),
      deltaDays:actual === null ? null : scalar(expected-actual),issues};
  });
  const counts = {matched:0,mismatch:0,needs_evidence:0};
  for (const r of rows) counts[r.status]++;
  return {asOf:input.asOf,employees:rows.length,counts,exactOnProvidedEvidence:counts.mismatch===0&&counts.needs_evidence===0,
    certified:false,rows};
}
