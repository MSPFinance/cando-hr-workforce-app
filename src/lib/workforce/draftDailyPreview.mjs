import {draftScores} from './reviewPreview.mjs';
const review=reason=>({attendance:null,adherence:null,reason});
export function draftDailyPreview(day,requests=[]) {
 if(day.isOffDay) return review('Off day');
 if(!day.completedForPayReview) return review('Shift not complete');
 if(!day.confirmedPayBasis || !day.productiveTime || day.holidayName) return review('Schedule or holiday policy needs review');
 const expected=day.productiveTime.expectedProductiveMinutes,worked=day.productiveTime.productiveCoverageMinutes;
 if(expected!==480 || !Number.isFinite(worked) || worked<0 || worked>expected) return review('Working time needs review');
 const records=day.payrollEvidence||[];
 if(records.some(r=>r.isOpen || !['working','break','lunch','late arrival','early unscheduled','overtime'].includes(String(r.category||'').toLowerCase()) || ['denied','pending'].includes(String(r.approvalStatus||'').toLowerCase()))) return review('Activity or approval needs review');
 const approved=requests.filter(r=>r.status?.toLowerCase()==='approved' && r.startDate<=day.date && r.endDate>=day.date);
 if(approved.length>1)return review('Overlapping approved requests');
 if(!approved.length && day.leaveType)return review('Leave evidence needs review');
 let leave=0,type='';
 if(approved.length){
  const r=approved[0];type=String(r.type||'').toLowerCase();
  if(!['pto - planned','pto - unplanned','vto - planned','vto - unplanned'].includes(type))return review('Leave policy needs review');
  if(type.startsWith('pto')){
   if(!Number.isInteger(r.requestedDays)||r.requestedDays<=0||worked!==0||Number(day.loggedMinutes)>0)return review('Full-day PTO conflicts with work or duration');
   leave=expected;
  } else if(Number.isFinite(r.requestedHours)&&r.requestedHours>0 && !(Number.isInteger(r.requestedDays)&&r.requestedDays>=1)) {
   if(r.startDate!==r.endDate)return review('Hourly leave spans multiple days');
   leave=r.requestedHours*60;
  } else if(Number.isInteger(r.requestedDays)&&r.requestedDays>0) {
   if(worked!==0||Number(day.loggedMinutes)>0)return review('Full-day VTO conflicts with work');
   leave=expected;
  } else return review('Leave duration needs review');
 }
 if(!approved.length && !records.length)return review('No records: verify before scoring');
 const result=draftScores({scheduled:expected,worked,leave,type,approved:approved.length===1});
 return result?{...result,reason:'Draft; based on recorded working time'}:review('Working and leave hours conflict');
}
