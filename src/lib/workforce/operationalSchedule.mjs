// Server-side schedule decision contract. Inputs must be fetched by the trusted
// gateway for the bound employee; never accept browser-provided schedule/approval data.
const zones={CR:"America/Costa_Rica","COSTA RICA":"America/Costa_Rica",MX:"America/Mexico_City",MEXICO:"America/Mexico_City","MÉXICO":"America/Mexico_City",CA:"America/Toronto",CAN:"America/Toronto",CANADA:"America/Toronto",US:"America/New_York",USA:"America/New_York","UNITED STATES":"America/New_York",PH:"Asia/Manila",PHILIPPINES:"Asia/Manila"};
const parts=(instant,zone)=>Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",weekday:"long"}).formatToParts(instant).map(x=>[x.type,x.value]));
const dateKey=p=>p.year+"-"+p.month+"-"+p.day;
const dayBefore=d=>new Date(Date.parse(d+"T12:00:00Z")-86400000).toISOString().slice(0,10);
const minutes=s=>{const m=/^([01][0-9]|2[0-3]):([0-5][0-9])(?::00)?$/.exec(String(s??""));if(!m)throw Error("Unverified schedule time");return Number(m[1])*60+Number(m[2]);};
const weekday=d=>new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"long"}).format(new Date(d+"T12:00:00Z")).toLowerCase();
const matchDay=(s,d)=>String(s??"").trim().toLowerCase()===weekday(d);
const within=(d,a,b)=>(!a||a<=d)&&(!b||d<=b);
// Resolve Eastern wall time to a unique instant. DST gaps/ambiguities require review.
function easternLocal(d,m,zone){
 const guess=Date.parse(d+"T00:00:00Z")+m*60000;
 const matches=[];
 for(const offset of [240,300]){
 const t=new Date(guess+offset*60000),p=parts(t,"America/New_York");
 if(dateKey(p)===d&&Number(p.hour)*60+Number(p.minute)===m)matches.push(t);
 }
 if(matches.length!==1)throw Error("Ambiguous Eastern schedule time");
 const p=parts(matches[0],zone);
 return Number(p.hour)*60+Number(p.minute);
}
export function resolveOperationalSchedule({employee,versions,exceptions,master,now,openWorkday=null,approvedOverrideDates=[]}){
 if(!employee?.employee_id||!Array.isArray(versions)||!Array.isArray(exceptions)||!Array.isArray(master)||!Array.isArray(approvedOverrideDates)||!(now instanceof Date)||!Number.isFinite(now.getTime()))throw Error("Incomplete schedule evidence");
 const zone=String(employee.time_zone||employee.timezone||zones[String(employee.country??"").trim().toUpperCase()]||"").trim();
 if(!zone)throw Error("Unverified employee timezone");
 const p=parts(now,zone),today=dateKey(p),previous=dayBefore(today),localMinute=Number(p.hour)*60+Number(p.minute),id=employee.employee_id;
 function resolve(d){
 const ex=exceptions.filter(x=>x.employee_id===id&&x.enabled===true&&matchDay(x.weekday,d)&&within(d,x.start_date,x.end_date));
 const vs=versions.filter(x=>x.employee_id===id&&matchDay(x.day_name,d)&&within(d,x.effective_from,x.effective_to));
 if(ex.length>1||(!ex.length&&vs.length>1))throw Error("Ambiguous effective schedule");
 let row=ex[0]||vs[0],source=ex.length?"exception":vs.length?"version":"master";
 let start,end,off;
 if(row){
 if(typeof row.is_scheduled!=="boolean")throw Error("Missing schedule eligibility");
 off=!row.is_scheduled;
 if(!off){start=ex.length?row.shift_start_est:row.shift_start;end=ex.length?row.shift_end_est:row.shift_end;}
 }else{
 const ms=master.filter(x=>x.employee_id===id);
 if(ms.length!==1||ms[0].off_days==null)throw Error("Missing or ambiguous master schedule");
 row=ms[0];const offDays=String(row.off_days).split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
 if(offDays.some(x=>!["monday","tuesday","wednesday","thursday","friday","saturday","sunday"].includes(x)))throw Error("Unverified off-day format");
 off=offDays.includes(weekday(d));
 if(!off){start=row.shift_start||row.start_time;end=row.shift_end||row.end_time;}
 }
 if(off)return {workday:d,off:true,source};
 const s=easternLocal(d,minutes(start),zone),e=easternLocal(d,minutes(end),zone);
 if(s===e)throw Error("Zero or ambiguous shift length");
 return {workday:d,off:false,start:s,end:e,overnight:e<s,source};
 }
 if(openWorkday&&openWorkday!==today&&openWorkday!==previous)throw Error("Stale active workday");
 const prior=resolve(previous);
 const continuing=!prior.off&&prior.overnight&&localMinute<=prior.end+120;
 const schedule=openWorkday===previous?prior:continuing&&!openWorkday?prior:resolve(today);
 if(openWorkday&&schedule.workday!==openWorkday)throw Error("Active workday mismatch");
 const override=approvedOverrideDates.includes(schedule.workday);
 let classification;
 if(schedule.off)classification="Off-Day Unscheduled";
 else if(schedule.workday===previous){if(!continuing)throw Error("Overnight continuation outside verified window");classification=localMinute>schedule.end?"Overtime":"Working";}
 else if(localMinute<schedule.start-15)classification="Early Unscheduled";
 else if(!schedule.overnight&&localMinute>schedule.end)classification="Overtime";
 else classification="Working";
 if(override)classification="Working";
 return {...schedule,timezone:zone,localMinute,classification,allowed:!["Off-Day Unscheduled","Early Unscheduled"].includes(classification),approvedOverride:override,payableStatus:classification==="Overtime"?"Pending Manager Approval":classification==="Working"?"Regular":"Pending Manager Approval"};
}
