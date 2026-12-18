// Server-only compatibility boundary for the legacy schedule-exception payload.
import { timingSafeEqual } from "node:crypto";
const fail=(status,error)=>({status,body:{success:false,error}});
const str=v=>typeof v==="string"?v.trim():"";
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export async function handleScheduleExceptionSync({method,secret,expectedSecret,body},adapter){
 if(method!=="POST")return fail(405,"Method not allowed.");
 if(typeof expectedSecret!=="string"||expectedSecret.length<32||!adapter||typeof adapter.applyApprovedBatch!=="function")return fail(503,"Schedule sync unavailable.");
 if(typeof secret!=="string"||secret.length>4096)return fail(401,"Unauthorized schedule exception sync request.");
 const a=Buffer.from(secret),b=Buffer.from(expectedSecret);
 if(a.length!==b.length||!timingSafeEqual(a,b))return fail(401,"Unauthorized schedule exception sync request.");
 if(!Array.isArray(body?.rows)||!body.rows.length||body.rows.length>500)return fail(400,"Invalid schedule exception batch.");
 const seen=new Set(),rows=[];
 for(const row of body.rows){
  const id=str(row?.exception_id),employee=str(row?.employee_id);
  if(!id||!employee||seen.has(id)||!date(row.start_date)||!date(row.end_date)||row.end_date<row.start_date)return fail(400,"Invalid or duplicate schedule exception.");
  if(row.enabled!==undefined&&typeof row.enabled!=="boolean")return fail(400,"Invalid enabled flag.");
  if(row.priority!==undefined&&(!Number.isSafeInteger(row.priority)||row.priority<0))return fail(400,"Invalid priority.");
  seen.add(id);
  const clean={exception_id:id,employee_id:employee,start_date:row.start_date,end_date:row.end_date,enabled:row.enabled!==false,priority:row.priority??0};
  for(const k of ["full_name","weekday","shift_start_est","shift_end_est","break_1_start_est","break_1_end_est","break_2_start_est","break_2_end_est","notes","source"]){if(row[k]!==undefined&&typeof row[k]!=="string")return fail(400,"Invalid schedule field.");clean[k]=str(row[k]);}
  rows.push(clean);
 }
 try{
  // Trusted adapter must atomically verify approved records, release gate and
  // idempotency against authoritative state; caller-provided rows are not approval.
  const receipt=await adapter.applyApprovedBatch(rows);
  if(receipt?.confirmed!==true||receipt.count!==rows.length)return fail(409,"Schedule sync requires reconciliation.");
  return {status:200,body:{success:true,syncedCount:receipt.count}};
 }catch{return fail(409,"Schedule sync requires reconciliation.");}
}
