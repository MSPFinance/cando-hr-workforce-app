export const isDevRequestId = id => /^DEV-TXN-V2-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(id));
export function devLeavePayload(form, employeeId, id) {
  if (!/^TEST-(00[1-9]|010)$/.test(employeeId) || !isDevRequestId(id)) throw Error('Select a test employee.');
  if (!['PTO - Planned','PTO - Unplanned','VTO - Planned','VTO - Unplanned','Sick Leave'].includes(form.type)) throw Error('This leave type is not enabled in the test workspace.');
  const mode = form.durationMode || 'days';
  const dates = [form.start_date,form.end_date];
  if (dates.some(v=>typeof v!=='string'||!/^2026-12-\d{2}$/.test(v)||Number(v.slice(-2))<1||Number(v.slice(-2))>31)||dates[1]<dates[0]) throw Error('Select valid December dates.');
  if (!['days','hours'].includes(mode)) throw Error('Select duration type.');
  const hours = mode==='hours'? Number(form.requested_hours):null;
  if (mode==='hours' && (!form.type.startsWith('VTO') || dates[0]!==dates[1] || !Number.isFinite(hours) || hours<=0 || hours>8 || !Number.isInteger(hours*4))) throw Error('Enter VTO hours in 15-minute increments, up to 8 hours on one day.');
  const reason=String(form.reason||'');
  if(reason.length>500) throw Error('Notes must be 500 characters or fewer.');
  return {p_action:'Submit',p_id:id,p_employee:employeeId,p_type:form.type,p_start:dates[0],p_end:dates[1],p_mode:mode,p_hours:hours,p_reason:reason};
}
export function verifyLeaveResponse(data,id,employeeId,status) {
  const r=data?.request,b=data?.balance;
  if(!r||!b||r.app_request_id!==id||r.employee_id!==employeeId||b.employee_id!==employeeId||r.status!==status||(status!=='Pending'&&!data.transaction_id)) throw Error('Save response could not be verified. Refresh before retrying.');
  return {r,b};
}
