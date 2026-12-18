const types=["PTO - Planned","PTO - Unplanned","VTO - Planned","VTO - Unplanned","Sick Leave"];
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function leaveSubmissionError({type,start,end,days=null,hours=null,reason}={}){
 if(!types.includes(type))return "Select an authorized leave type.";
 if(!date(start)||!date(end)||end<start||(Date.parse(end)-Date.parse(start))/86400000>30)return "Choose a valid date range of up to 31 days.";
 if(typeof reason!=="string"||!reason.trim()||reason.length>1000)return "Enter a reason of 1 to 1000 characters.";
 if((days===null)===(hours===null))return "Choose either days or hours.";
 const span=(Date.parse(end)-Date.parse(start))/86400000+1;
 if(days!==null&&(!Number.isInteger(days)||days<1||days>span))return "Requested days must be whole days within the selected date range.";
 if(hours!==null&&(!type.startsWith("VTO")||start!==end||!Number.isFinite(hours)||hours<=0||hours>24||Math.abs(hours*100-Math.round(hours*100))>1e-8))return "Hourly VTO must be on one day, between 0.01 and 24 hours, with up to two decimals.";
 return null;
}
