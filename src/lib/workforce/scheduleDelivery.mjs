// Server-only schedule delivery contract. No credentials, live writer or cloud endpoint.
const columns=Object.freeze({
 Exception_ID:"exception_id",Employee_ID:"employee_id",Full_Name:"full_name",Start_Date:"start_date",End_Date:"end_date",Weekday:"weekday",
 Shift_Start_EST:"shift_start_est",Shift_End_EST:"shift_end_est",Break_1_Start_EST:"break_1_start_est",Break_1_End_EST:"break_1_end_est",
 Break_2_Start_EST:"break_2_start_est",Break_2_End_EST:"break_2_end_est",Enabled:"enabled",Priority:"priority",Notes:"notes",Is_Scheduled:"is_scheduled"
});
const norm=v=>String(v??"").trim().toLowerCase();
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const day=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString().slice(0,10)===v;
const time=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const fail=()=>{throw Error("Schedule delivery requires reconciliation");};
export function projectScheduleReceipt(job,evidence,headers){
 if(job?.destination!=="sheets"||job.kind!=="schedule_decision"||!uuid(job.event_id)||!uuid(job.record_id)||evidence?.event_id!==job.event_id||evidence.record_id!==job.record_id)fail();
 const r=evidence.request_snapshot,x=evidence.exception_snapshot;
 if(evidence.application_verified!==true||evidence.request_id!==job.record_id||r?.id!==job.record_id||r.status!=="approved_pending_sync"||r.scope!=="exception"||r.required_approvals!==2||!x||x.employee_id!==r.employee_id||x.exception_id!==evidence.exception_id||x.start_date!==r.effective_from||x.end_date!==r.effective_to||!day(x.start_date)||x.start_date!==x.end_date||typeof x.is_scheduled!=="boolean"||x.enabled!==true||!Number.isInteger(x.priority)||typeof x.employee_id!=="string"||!x.employee_id.trim()||typeof x.exception_id!=="string"||!x.exception_id.trim())fail();
 if(x.weekday!==new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"long"}).format(new Date(x.start_date+"T12:00:00Z")))fail();
 const p=r.proposed;if(p?.is_scheduled!==x.is_scheduled||p.shift_start_est!==x.shift_start_est||p.shift_end_est!==x.shift_end_est)fail();
 if(x.is_scheduled?(!time(x.shift_start_est)||!time(x.shift_end_est)||x.shift_end_est<=x.shift_start_est):(x.shift_start_est!==null||x.shift_end_est!==null))fail();
 for(const [a,b] of [["break_1_start_est","break_1_end_est"],["break_2_start_est","break_2_end_est"]]){
 if((x[a]==null)!==(x[b]==null)||x[a]!=null&&(!x.is_scheduled||!time(x[a])||!time(x[b])||x[a]<x.shift_start_est||x[b]>x.shift_end_est||x[a]>=x[b]))fail();
 }
 if(x.break_1_end_est!=null&&x.break_2_start_est!=null&&x.break_2_start_est<x.break_1_end_est)fail();
 if(!Array.isArray(headers)||headers.length!==Object.keys(columns).length||new Set(headers.map(norm)).size!==headers.length)fail();
 const byHeader=new Map(Object.entries(columns).map(([k,v])=>[norm(k),v]));
 if(headers.some(h=>!byHeader.has(norm(h))))fail();
 // RAW input is mandatory: preserve literal employee names, IDs and notes; no formulas.
 const values=headers.map(h=>x[byHeader.get(norm(h))]??"");
 if(values.some(v=>!["string","number","boolean"].includes(typeof v)))fail();
 return {key:x.exception_id,headers:[...headers],values};
}
export async function deliverScheduleReceipt({job,evidence,idempotencyKey},adapter,target){
 if(typeof window!=="undefined"||target?.environment!=="isolated-test"||typeof target.spreadsheetId!=="string"||!target.spreadsheetId||target.tab!=="Schedule_Exceptions"||idempotencyKey!==job.event_id+":sheets")fail();
 if(!adapter||["inspect","putIfAbsent","readByKey"].some(k=>typeof adapter[k]!=="function"))fail();
 const info=await adapter.inspect(target);
 if(info?.spreadsheetId!==target.spreadsheetId||info.tab!==target.tab||info.isolated!==true)fail();
 const row=projectScheduleReceipt(job,evidence,info.headers);
 const matches=await adapter.readByKey(target,row.key);
 const exact=v=>Array.isArray(v)&&v.length===row.values.length&&v.every((c,i)=>c===row.values[i]);
 if(!Array.isArray(matches)||matches.length>1||matches.length===1&&!exact(matches[0].values))fail();
 if(matches.length===0){
 // Adapter must serialize insertion by key, verify header revision, use RAW and never overwrite.
 const result=await adapter.putIfAbsent(target,{...row,idempotencyKey,headerRevision:info.headerRevision,valueInputOption:"RAW"});
 if(result?.status!=="INSERTED"&&result?.status!=="ALREADY_EXISTS")fail();
 }
 const confirmed=await adapter.readByKey(target,row.key);
 if(!Array.isArray(confirmed)||confirmed.length!==1||!exact(confirmed[0].values)||typeof confirmed[0].reference!=="string"||!confirmed[0].reference.trim())fail();
 return {confirmed:true,reference:confirmed[0].reference};
}
