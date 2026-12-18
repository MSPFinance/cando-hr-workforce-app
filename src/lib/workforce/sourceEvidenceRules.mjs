import {isDeniedTimeLog} from "./payrollSafety.mjs";
export function validEvidenceDate(v){
 return typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
}
export function classifyEvidenceLog(row){
 const out=String(row.clock_out??"").trim(),end=String(row.category_end??"").trim();
 if(!out&&!end)return {kind:"open"};
 const v=row.duration_minutes;
 if(!out||!end||(typeof v!=="number"&&typeof v!=="string")||(typeof v==="string"&&!/^\d+(?:\.\d+)?$/.test(v.trim()))||!Number.isFinite(Number(v))||Number(v)<0)return {kind:"invalid"};
 return {kind:"closed",minutes:Number(v),denied:isDeniedTimeLog(row)};
}
