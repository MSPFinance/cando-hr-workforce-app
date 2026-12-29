import {resolveWorkforceProfile} from "./workforceIdentity.mjs";
import {verifyClockTransaction} from "./clockTransaction.mjs";
import {leaveSubmissionError} from "./leaveSubmissionValidation.mjs";
import {buildPayrollEvidenceRows} from "./v1PayrollParity.mjs";
// Production-compatible mode requires a server-side release gate. UAT remains isolated.
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const fail=()=>{throw Error("Operational transaction not confirmed; reconcile before retrying.");};
const validDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const validRange=(start,end)=>validDate(start)&&validDate(end)&&end>=start&&(Date.parse(end)-Date.parse(start))/86400000<=366;
export function operationalMode(env){
 if(env?.VITE_MANAGEMENT_DEMO==="true")return null;
 if(env?.VITE_APP_ENV==="operational-integration"&&env?.VITE_SUPABASE_URL==="http://127.0.0.1:54321")return "local";
 if(env?.VITE_APP_ENV==="production-operational"&&env?.VITE_SUPABASE_URL==="https://wfdzgkprhkeyebbdzjxl.supabase.co"&&/^[0-9a-f]{40}$/.test(env?.VITE_RELEASE_SHA||""))return "production";
 return null;
}
export function createOperationalClient(client,env){
 const mode=operationalMode(env);if(!mode)throw Error("Verified operational integration environment required.");
 if(!client?.auth?.getUser||!client?.rpc)throw Error("Authenticated client required.");
 const safe={auth:{getUser:()=>client.auth.getUser()},rpc:(name,args)=>{if(name!=="magnemite_v2_workforce_profile")throw Error("Profile endpoint only");return client.rpc(name,args);}};
 async function verifiedProfile(){const p=await resolveWorkforceProfile(safe);if(mode==="production"){const {data,error}=await client.rpc("magnemite_v2_operational_release",{p_candidate:env.VITE_RELEASE_SHA});if(error||data?.enabled!==true||data?.candidate!==env.VITE_RELEASE_SHA||data?.employee_id!==p.employee_id)throw Error("Production release not authorized");}return p;}
 // A PostgREST error with a SQLSTATE code means the database refused and rolled back the call.
 // Anything else (no response, network failure, unexpected payload) stays uncertain.
 const refused=error=>Object.assign(Error("Refused by server"),{code:"SERVER_REFUSED",detail:String(error?.message||"")});
 async function call(name,args){const p=await verifiedProfile();const {data,error}=await client.rpc(name,args);if(error&&/^[0-9A-Z]{5}$/.test(String(error.code||"")))throw refused(error);if(error||data==null)fail();return {p,data};}
 // Manager tools: same authorization path, but the server's plain-language refusal is shown to the user.
 async function managerCall(name,args){const p=await verifiedProfile();const {data,error}=await client.rpc(name,args);if(error){const msg=String(error.message||"");throw Object.assign(Error(msg||"Not confirmed"),{code:"SERVER_REFUSED",detail:/^[A-Z][^\n]{3,200}$/.test(msg)&&!/permission denied|violates|syntax|relation|function/i.test(msg)?msg:"That action wasn't confirmed. Please refresh and try again."});}if(data==null)fail();return {p,data};}
 const hhmm=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
 return Object.freeze({
 profile:verifiedProfile,
 async workspace(module,start,end){
 if(!["time","leave","balances","people","audit","floor","schedule","payroll","leave_review","corrections","effective_schedule","access","payroll_exceptions","schedule_changes"].includes(module)||!validRange(start,end))fail();
 if(module==="effective_schedule"&&start!==end)fail();
 if(module==="payroll"){
 const {p,data}=await call("magnemite_v2_workspace",{p_module:"payroll_inputs",p_start:start,p_end:end});
 if(data.employee_id!==p.employee_id||data.module!=="payroll_inputs"||data.start!==start||data.end!==end||data.evidence?.startDate!==start||data.evidence?.endDate!==end||!data.evidence?.employees?.some(e=>e.employee_id===p.employee_id))fail();
 const rows=buildPayrollEvidenceRows(data.evidence);
 return {employee_id:p.employee_id,module,start,end,rows,truncated:false,as_of:data.as_of};
 }
 const {p,data}=await call("magnemite_v2_workspace",{p_module:module,p_start:start,p_end:end});
 if(data.employee_id!==p.employee_id||data.module!==module||data.start!==start||data.end!==end||!Array.isArray(data.rows)||data.rows.length>101||typeof data.truncated!=="boolean"||data.truncated!==(data.rows.length>100))fail();
 return {...data,rows:data.rows.slice(0,100)};
 },
 async submitSchedule({eventId,day,scheduled,start=null,end=null,reason}){
 if(!uuid(eventId)||!validDate(day)||typeof scheduled!=="boolean"||typeof reason!=="string"||!reason.trim())fail();
 const {p,data}=await call("magnemite_v2_submit_schedule_exception",{p_event:eventId,p_day:day,p_scheduled:scheduled,p_start:start,p_end:end,p_reason:reason});
 if(data.id!==eventId||data.employee_id!==p.employee_id||data.effective_from!==day||data.status!=="pending_first_approval"||data.proposed?.is_scheduled!==scheduled||data.proposed?.shift_start_est!==start||data.proposed?.shift_end_est!==end)fail();return data;
 },
 async reviewSchedule({eventId,request,updated,decision,notes}){
 if(!uuid(eventId)||!uuid(request)||!Number.isFinite(Date.parse(updated))||!["approved","rejected"].includes(decision)||typeof notes!=="string"||!notes.trim())fail();
 const {data}=await call("magnemite_v2_review_schedule_exception",{p_event:eventId,p_request:request,p_updated:updated,p_decision:decision,p_notes:notes});
 if(data.id!==request||!Number.isFinite(Date.parse(data.updated_at))||!(decision==="rejected"?data.status==="rejected":["pending_second_approval","approved_pending_sync"].includes(data.status)))fail();return data;
 },
 async submitLeave({eventId,type,start,end,days=null,hours=null,reason}){
 if(!uuid(eventId)||leaveSubmissionError({type,start,end,days,hours,reason}))fail();
 const {p,data}=await call("magnemite_v2_submit_leave",{p_event:eventId,p_type:type,p_start:start,p_end:end,p_days:days,p_hours:hours,p_reason:reason});
 if(data.id!==eventId||data.employee_id!==p.employee_id||data.status!=="Pending"||data.request_type!==type||data.start_date!==start||data.end_date!==end||data.requested_days!==days||data.requested_hours!==hours)fail();return data;
 },
 async decideLeave({eventId,request,version,decision,reason}){
 if(!uuid(eventId)||!uuid(request)||!/^[0-9a-f]{32}$/.test(version)||!["Approved","Denied","Cancelled"].includes(decision)||typeof reason!=="string"||!reason.trim())fail();
 const {data}=await call("magnemite_v2_leave_decision",{p_event:eventId,p_request:request,p_version:version,p_decision:decision,p_reason:reason});
 if(data.id!==request||data.status!==decision||!Number.isFinite(data.balance_delta_days))fail();return data;
 },
 async applyCorrection({eventId,authorization,logId}){
 if(!uuid(eventId)||!uuid(authorization)||!uuid(logId))fail();
 const {data}=await call("magnemite_v2_apply_correction",{p_event:eventId,p_authorization:authorization});
 if(data.id!==logId||data.approval_status!=="Pending Approval"||!Number.isFinite(data.duration_minutes)||data.duration_minutes<=0||!data.edited_at)fail();
 return data;
 },
 async teamTime({employee=null,start,end}){
 if(!validRange(start,end)||(employee!==null&&(typeof employee!=="string"||!employee)))fail();
 const {p,data}=await managerCall("magnemite_v2_team_time",{p_employee:employee,p_start:start,p_end:end});
 if(data.employee_id!==p.employee_id||!Array.isArray(data.rows)||data.rows.some(r=>!uuid(r.id)))fail();
 return {...data,rows:data.rows.slice(0,500)};
 },
 async employeeList(){const {p,data}=await managerCall("magnemite_v2_employee_list",{});if(data.employee_id!==p.employee_id||!Array.isArray(data.rows))fail();return data;},
 async employeeSave({eventId,employee=null,version=null,name,email,lob,team,teamLeader,country,status,hire,role}){
 if(!uuid(eventId)||typeof name!=="string"||typeof email!=="string"||(hire&&!validDate(hire)))fail();
 const {data}=await managerCall("magnemite_v2_employee_save",{p_event:eventId,p_employee:employee,p_version:version,p_full_name:name,p_email:email,p_lob:lob||null,p_team:team||null,p_team_leader:teamLeader||null,p_country:country||null,p_status:status,p_hire_date:hire||null,p_role:role});
 if(typeof data.employee_id!=="string")fail();return data;
 },
 async staffingRules(){const {p,data}=await managerCall("magnemite_v2_staffing_rules",{});if(data.employee_id!==p.employee_id||!Array.isArray(data.rows))fail();return data;},
 async saveStaffingRule({eventId,lob,maxOut=null,minStaff=null}){if(!uuid(eventId)||typeof lob!=="string"||!lob)fail();const {data}=await managerCall("magnemite_v2_staffing_rule_save",{p_event:eventId,p_lob:lob,p_max_out:maxOut,p_min_staff:minStaff});return data;},
 async leaveCalendar({start,end}){if(!validDate(start)||!validDate(end)||end<start)fail();const {p,data}=await managerCall("magnemite_v2_leave_calendar",{p_start:start,p_end:end});if(data.employee_id!==p.employee_id||!Array.isArray(data.rows))fail();return data;},
 async report({start,end}){if(!validDate(start)||!validDate(end)||end<start)fail();const {p,data}=await managerCall("magnemite_v2_report",{p_start:start,p_end:end});if(data.employee_id!==p.employee_id||!Array.isArray(data.rows))fail();return data;},
 async payrollDetail({start,end}){if(!validDate(start)||!validDate(end)||end<start)fail();const {p,data}=await managerCall("magnemite_v2_payroll_detail",{p_start:start,p_end:end});if(data.employee_id!==p.employee_id||!Array.isArray(data.rows))fail();return data;},
 async scheduleCurrent({employee}){if(typeof employee!=="string"||!employee)fail();const {data}=await managerCall("magnemite_v2_schedule_current",{p_employee:employee});return data;},
 async scheduleSave({eventId,employee,start,end,days,reason}){
 if(!uuid(eventId)||typeof employee!=="string"||!employee)fail();
 await verifiedProfile();
 const {data:sess}=await client.auth.getSession();const token=sess?.session?.access_token;if(!token)throw Object.assign(Error("Sign in again"),{code:"SERVER_REFUSED",detail:"Sign in again."});
 const r=await fetch("/api/v2-schedule-save",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({eventId,employee,start,end,days,reason})});
 const body=await r.json().catch(()=>({}));
 if(!r.ok)throw Object.assign(Error("refused"),{code:"SERVER_REFUSED",detail:String(body.error||"The schedule wasn't saved.")});
 return body;
 },
 async scheduleSheetCheck(){await verifiedProfile();const {data:sess}=await client.auth.getSession();const r=await fetch("/api/v2-schedule-save",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+sess?.session?.access_token},body:JSON.stringify({check:true})});const b=await r.json().catch(()=>({}));return r.ok?b:{ok:false,reason:b.error||"The server refused the check."};},
 async teamSchedule({date}){
 if(!validDate(date))fail();
 const {p,data}=await managerCall("magnemite_v2_team_schedule",{p_date:date});
 if(data.employee_id!==p.employee_id||!Array.isArray(data.rows))fail();
 return data;
 },
 async teamTimeOff({start,end}){
 if(!validDate(start)||!validDate(end)||end<start||(Date.parse(end)-Date.parse(start))/86400000>365)fail();
 const {p,data}=await managerCall("magnemite_v2_team_time_off",{p_start:start,p_end:end});
 if(data.employee_id!==p.employee_id||!Array.isArray(data.rows)||data.rows.some(r=>!uuid(r.id)))fail();
 return {...data,rows:data.rows.slice(0,500)};
 },
 async decideTimeOff({eventId,request,version,decision,notes=null}){
 if(!uuid(eventId)||!uuid(request)||typeof version!=="string"||!["Approved","Denied","Cancelled"].includes(decision))fail();
 const {data}=await managerCall("magnemite_v2_decide_time_off",{p_event:eventId,p_request:request,p_version:version,p_decision:decision,p_notes:notes});
 if(data.id!==request||data.status!==decision)fail();return data;
 },
 async submitTimeOffFor({eventId,employee,type,start,end,days=null,hours=null,reason}){
 if(!uuid(eventId)||typeof employee!=="string"||!employee||!validDate(start)||!validDate(end)||typeof reason!=="string")fail();
 const {data}=await managerCall("magnemite_v2_submit_time_off_for",{p_event:eventId,p_employee:employee,p_type:type,p_start:start,p_end:end,p_days:days,p_hours:hours,p_reason:reason});
 if(!uuid(data.id)||data.status!=="Pending")fail();return data;
 },
 async managerTimeSave({eventId,log=null,employee,date,category,sub=null,start,end,note=null,approval,expected=null}){
 if(!uuid(eventId)||(log!==null&&!uuid(log))||typeof employee!=="string"||!employee||!validDate(date)||typeof category!=="string"||!hhmm(start)||!hhmm(end)||!["Pending","Approved","Denied"].includes(approval))fail();
 const {data}=await managerCall("magnemite_v2_manager_time_save",{p_event:eventId,p_log:log,p_employee:employee,p_date:date,p_category:category,p_sub:sub,p_start:start,p_end:end,p_note:note,p_approval:approval,p_expected_edit:expected});
 if(!uuid(data.id)||data.approval_status!==approval)fail();return data;
 },
 async managerEndShift({eventId,employee,open}){
 if(!uuid(eventId)||typeof employee!=="string"||!employee||!uuid(open))fail();
 const {data}=await managerCall("magnemite_v2_manager_end_shift",{p_event:eventId,p_employee:employee,p_open:open});
 if(data.id!==open||!data.clock_out)fail();return data;
 },
 async state(){
 const {p,data}=await call("magnemite_v2_operational_state",{});
 if(data.employee_id!==p.employee_id||typeof data.tracking_enabled!=="boolean"||!Array.isArray(data.review_queue)||data.review_queue.length>100||data.review_queue.some(x=>!uuid(x.id)||!Object.hasOwn(x,"edited_at"))||(data.active!==null&&(!uuid(data.active?.id)||data.active.employee_id!==p.employee_id)))fail();
 return data;
 },
 async clock({eventId,action,category=null,expected=null,sub=null,note=null}){
 if(!uuid(eventId)||(expected!==null&&!uuid(expected))||!["Shift Started","Status Changed","Shift Ended"].includes(action))fail();
 const {p,data}=await call("magnemite_v2_clock",{p_event:eventId,p_action:action,p_category:category,p_expected_open:expected,p_sub:sub,p_note:note});
 let resolved=category;
 if(action!=="Shift Ended"){
 if(data.requested_category!==category)fail();
 if(data.opened?.category==="Overtime"&&data.opened?.payable_status==="Pending Manager Approval")resolved="Overtime";
 }
 return verifyClockTransaction(data,{eventId,action,actor:p.employee_id,expected,category:resolved,sub,note});
 },
 async review({eventId,items,decision}){
 if(!uuid(eventId)||!Array.isArray(items)||items.length<1||items.length>100||!["Approved","Denied"].includes(decision)||items.some(x=>!uuid(x.id)||!Object.hasOwn(x,"edited_at"))||new Set(items.map(x=>x.id)).size!==items.length)fail();
 const {data}=await call("magnemite_v2_review_time",{p_event:eventId,p_items:items.map(x=>({id:x.id,edited_at:x.edited_at})),p_decision:decision});
 if(!Array.isArray(data)||data.length!==items.length||new Set(data.map(x=>x.id)).size!==items.length||data.some(x=>!items.some(i=>i.id===x.id)||x.approval_status!==decision))fail();return data;
 }
 });
}
