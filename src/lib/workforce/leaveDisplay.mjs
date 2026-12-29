const number = value => value === null || value === undefined || String(value).trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value);
const signed = value => value === null || value === undefined || String(value).trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value); // HR-confirmed PTO balances may be negative; durations and entitlement may not
export function leaveDuration(request) {
  const type = String(request.type || request.request_type || '').toLowerCase();
  const h = number(request.requested_hours);
  const d = number(request.requested_days);
  if (type.startsWith('vto') && h > 0 && !(d >= 1 && Number.isInteger(d))) return { quantity: h, unit: 'hours' };
  if (d > 0 && Number.isInteger(d)) return { quantity: d, unit: 'days' };
  return null;
}
export function formatDuration(duration) {
  return duration ? `${duration.quantity.toLocaleString('en-US', {maximumFractionDigits: 4})} ${duration.unit}` : 'Duration needs review';
}
export function verifiedPtoDays(row) {
  const counters = [row?.pto_balance_days, row?.current_available_days, row?.available_days].map(signed);
  return counters[0] !== null && counters.every(value => value === counters[0]) ? counters[0] : null;
}
export function balanceSnapshot(employeeId, row) {
  if (!row || !employeeId || String(row.employee_id) !== String(employeeId)) return null;
  return {ptoDays:verifiedPtoDays(row), vtoHours:number(row.vto_balance_hours), sickDays:number(row.sick_balance_days), entitlement:number(row.vacation_days), taken:number(row.vacation_taken)};
}
export function approvalPreview(request, employee) {
  const duration = leaveDuration(request);
  const b = employee?.verifiedLeaveBalance;
  const type = String(request.type || request.request_type || '').toLowerCase();
  let current = null;
  if (duration && b && String(employee.employee_id || employee.id) === String(request.employee_id)) {
    if (type.startsWith('vto') && duration.unit === 'hours') current = b.vtoHours;
    if (type.startsWith('pto') && duration.unit === 'days') current = b.ptoDays;
    if (type === 'sick leave' && duration.unit === 'days') current = b.sickDays;
  }
  const projected = current === null ? null : current - duration.quantity;
  return {duration, current, projected};
}
export function approvalDetail(request, employee) {
  const p = approvalPreview(request, employee);
  return `${formatDuration(p.duration)} · Current: ${p.current === null ? 'Not verified' : formatDuration({...p.duration,quantity:p.current})} · After: ${p.projected === null ? 'Not verified' : p.projected < 0 ? 'Insufficient balance' : formatDuration({...p.duration,quantity:p.projected})}`;
}
export function productivePeriod(days) {
  const scheduled = days.filter(d => d.isPayrollScheduledDay);
  const verified = scheduled.filter(d => d.productiveTime && Number.isFinite(d.productiveTime.expectedProductiveMinutes));
  return {scheduledDays:scheduled.length, verifiedDays:verified.length, expectedHours:verified.reduce((s,d)=>s+d.productiveTime.expectedProductiveMinutes,0)/60, grossHours:verified.reduce((s,d)=>s+d.productiveTime.grossMinutes,0)/60, ptoDiscrepancies:verified.filter(d=>String(d.leaveType || '').toLowerCase().startsWith('pto') && Number.isFinite(d.leaveHours) && Math.abs(d.leaveHours-d.productiveTime.expectedProductiveMinutes/60)>0.001).map(d=>d.date)};
}
