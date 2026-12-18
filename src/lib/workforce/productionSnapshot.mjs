import {UAT_EMPLOYEE} from "./productionUatAuth.mjs";
export function restrictedUatClient(client){
 const allowed=new Set(["magnemite_v2_uat_profile","magnemite_v2_uat_snapshot"]);
 return Object.freeze({auth:Object.freeze({getUser:()=>client.auth.getUser(),signInWithPassword:p=>client.auth.signInWithPassword(p),signOut:p=>client.auth.signOut(p),signInWithOtp:p=>client.auth.signInWithOtp(p),verifyOtp:p=>client.auth.verifyOtp(p)}),rpc:(name,args)=>{if(!allowed.has(name))throw Error("UAT RPC not allowed");return client.rpc(name,args);}});
}
export async function loadProductionSnapshot(client,start,end){
 const date=/^\d{4}-\d{2}-\d{2}$/;
 const valid=v=>date.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 if(!valid(start)||!valid(end)||Date.parse(end)<Date.parse(start)||Date.parse(end)-Date.parse(start)>30*86400000)throw Error("Select a maximum 31-day range.");
 const {data,error}=await client.rpc("magnemite_v2_uat_snapshot",{p_start:start,p_end:end});
 if(error||data?.identity?.employee_id!==UAT_EMPLOYEE||data.start!==start||data.end!==end||typeof data.as_of!=="string"||!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(data.as_of)||!Number.isFinite(Date.parse(data.as_of)))throw Error("Workforce snapshot unavailable.");
 for(const key of ["profiles","balances","schedules","schedule_versions","logs","requests","breaks","exceptions","holidays"])if(!Array.isArray(data[key]))throw Error("Incomplete workforce snapshot.");
 if(data.profiles.some(p=>Object.keys(p).some(k=>/password/i.test(k))))throw Error("Unexpected credential field.");
 return data;
}
function index(rows){const m=new Map();for(const r of rows){if(!r.employee_id||m.has(r.employee_id))throw Error("Missing or duplicate employee reference.");m.set(r.employee_id,r);}return m;}
export function mapProductionSnapshot(data,mapEmployee){
 const balances=index(data.balances), schedules=index(data.schedules);index(data.profiles);
 const employees=data.profiles.map(p=>{const b=balances.get(p.employee_id),s=schedules.get(p.employee_id);const mapped=mapEmployee(p,b||{},s||{});return {...mapped,temp_password:"",temporary_password:"",time_tracking_required:null,production_profile:true,production_schedule_present:!!s,production_balance_present:!!b,verifiedLeaveBalance:b?mapped.verifiedLeaveBalance:null,shift_start:s?.shift_start||s?.start_time||"",shift_end:s?.shift_end||s?.end_time||"",off_days:s?.off_days??"",production_off_days_known:s?.off_days!==null&&s?.off_days!==undefined&&String(s.off_days).trim()!=="",break_start:s?.break_start??"",break_end:s?.break_end??"",lunch_start:s?.lunch_start??"",lunch_end:s?.lunch_end??"",second_break_start:s?.second_break_start??"",second_break_end:s?.second_break_end??""};});
 // Production database primary keys are authoritative; legacy application keys can repeat.
 function uniqueRows(rows,label){const primary=new Set();return rows.map(r=>{const id=String(r.id??"").trim();if(!id||primary.has(id))throw Error(`Duplicate or missing ${label} ID.`);primary.add(id);return {...r,supabase_id:r.id,id};});}
 const logs=uniqueRows(data.logs,"log").map(r=>({...r,category:r.category||r.status||"",approved:r.approval_status||"Pending"}));
 const requests=uniqueRows(data.requests,"request").map(r=>({...r,type:r.request_type||"",requested_at:r.submitted_at||""}));
 const scheduleVersions=data.schedule_versions.map(r=>({...r}));
 return {employees,logs,requests,scheduleVersions};
}
