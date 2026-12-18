export function reconcileLeaveDay({
  scheduledMinutes,
  workedMinutes = 0,
  leaveType = "",
  approved = false,
  requestedMinutes = null,
  fullDay = false
}) {
  const scheduled = Number(scheduledMinutes);
  const worked = Number(workedMinutes);

  if (
    !Number.isFinite(scheduled) ||
    !Number.isFinite(worked) ||
    scheduled < 0 ||
    worked < 0
  ) {
    throw new Error("Invalid payroll duration");
  }

  const type = String(leaveType).trim().toLowerCase();
  const isPto = ["pto", "pto - planned",
    "pto - unplanned"].includes(type);
  const isVto = ["vto", "vto - planned",
    "vto - unplanned"].includes(type);

  const conflicts = [];
  let leaveMinutes = 0;

  if (approved && isPto) {
    if (worked > 0) {
      conflicts.push("PTO_WORK_OVERLAP");
    } else if (scheduled === 0) {
      conflicts.push("LEAVE_WITHOUT_SCHEDULE");
    } else {
      leaveMinutes = scheduled;
    }
  }

  if (approved && isVto) {
    const duration = fullDay
      ? scheduled
      : Number(requestedMinutes);

    if (
      (!fullDay && requestedMinutes === null) ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > scheduled
    ) {
      conflicts.push("INVALID_VTO_DURATION");
    } else if (worked + duration > scheduled) {
      conflicts.push("VTO_WORK_CONFLICT");
    } else {
      leaveMinutes = duration;
    }
  }

  if (approved && type && !isPto && !isVto) {
    conflicts.push("UNSUPPORTED_LEAVE_TYPE");
  }

  const accountedMinutes = Math.min(
    scheduled,
    worked + leaveMinutes
  );

  const missingMinutes = Math.max(
    0,
    scheduled - accountedMinutes
  );

  return {
    scheduledMinutes: scheduled,
    workedMinutes: worked,
    leaveMinutes,
    missingMinutes,
    conflicts,
    requiresReview:
      conflicts.length > 0 || missingMinutes > 0
  };
}

// A full-day request may cover consecutive calendar dates when the approved
// integer day count exactly matches the inclusive interval. Do not guess
// allocation for fractional days, partial multi-day hours or ambiguous spans.
export function approvedVtoDayDuration(request,date,resolveScheduledDay){
 const day=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?Date.parse(v):null;
 const invalid={fullDay:false,requestedMinutes:null};
 if(String(request?.status??"").trim().toLowerCase()!=="approved"||!["vto","vto - planned","vto - unplanned"].includes(String(request?.type||request?.request_type||"").trim().toLowerCase()))return invalid;
 const start=day(request.start_date),end=day(request.end_date||request.start_date),current=day(date);
 if([start,end,current].some(v=>v===null)||end<start||current<start||current>end)return invalid;
 const present=v=>v!=null&&String(v).trim()!=="";
 const hours=request.requested_hours,days=request.requested_days;
 if(present(hours)&&present(days))return invalid;
 if(present(hours)&&start===end&&Number.isFinite(Number(hours))&&Number(hours)>0)return {fullDay:false,requestedMinutes:Number(hours)*60};
 if(present(days)&&Number.isInteger(Number(days))&&Number(days)===(end-start)/86400000+1)return {fullDay:true,requestedMinutes:null};
 // For spans including days off, require a verified schedule for every day,
 // including dates outside the selected payroll period. Never guess allocation.
 if(present(days)&&Number.isInteger(Number(days))&&Number(days)>0&&typeof resolveScheduledDay==="function"&&(end-start)/86400000<366){
   let count=0,currentScheduled=false;
   for(let t=start;t<=end;t+=86400000){
     const scheduled=resolveScheduledDay(new Date(t).toISOString().slice(0,10));
     if(typeof scheduled!=="boolean")return invalid;
     if(scheduled)count++;
     if(t===current)currentScheduled=scheduled;
   }
   if(currentScheduled&&count===Number(days))return {fullDay:true,requestedMinutes:null};
 }
 return invalid;
}

// PTO is full-day only. Invalid or zero approved duration must not generate credit.
export function validPtoRequestDuration(request) {
  const days=request?.requested_days??request?.Requested_Days;
  const hours=request?.requested_hours??request?.Requested_Hours;
  return days!=null&&String(days).trim()!==""&&Number.isInteger(Number(days))&&Number(days)>0&&(hours==null||String(hours).trim()==="");
}
