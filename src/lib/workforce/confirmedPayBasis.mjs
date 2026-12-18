// Confirmed policy for the isolated December 2026 test fixtures only.
export function syntheticPayBasis({local,employeeId,country,date,productiveTime}) {
  if (local !== true || !/^TEST-(00[1-9]|010)$/.test(employeeId || '') || country !== 'Costa Rica' || !/^2026-12-(0[1-9]|[12][0-9]|3[01])$/.test(date || '') || !productiveTime) return null;
  const {grossMinutes,expectedProductiveMinutes,scheduledNonproductiveMinutes}=productiveTime;
  if(grossMinutes!==540 || expectedProductiveMinutes!==480 || scheduledNonproductiveMinutes!==60) return null;
  return {policy:'LOCAL-PAID-REST-2026-12',expectedPayableMinutes:540,expectedProductiveMinutes:480,paidRestMinutes:60};
}
export function summarizePayBasis(days) {
  const scheduled=days.filter(d=>d.isPayrollScheduledDay);
  const confirmed=scheduled.filter(d=>d.confirmedPayBasis?.policy==='LOCAL-PAID-REST-2026-12');
  const ptoMismatch=confirmed.filter(d=>/^pto(?:$| - )/i.test(d.leaveType || '') && (!Number.isFinite(d.leaveMinutes) || d.leaveMinutes!==d.confirmedPayBasis.expectedPayableMinutes)).map(d=>d.date);
  const recordReview=confirmed.filter(d=>d.completedForPayReview===true && d.productiveTime?.uncoveredProductiveMinutes===0 && d.missingMinutes>0 && !d.leaveType && !d.holidayName).map(d=>d.date);
  return {confirmedDays:confirmed.length,scheduledDays:scheduled.length,expectedPayableHours:confirmed.reduce((sum,d)=>sum+d.confirmedPayBasis.expectedPayableMinutes,0)/60,paidRestHours:confirmed.reduce((sum,d)=>sum+d.confirmedPayBasis.paidRestMinutes,0)/60,ptoMismatch,recordReview};
}
