// Aggregate actual source rows by employee/day using database identities, not legacy IDs.
import {validEvidenceDate,classifyEvidenceLog} from "./sourceEvidenceRules.mjs";
export function employeeDayEvidence(logs,start,end){
 if(!Array.isArray(logs)||!validEvidenceDate(start)||!validEvidenceDate(end)||start>end)throw Error("Invalid source period");
 const seen=new Set(),days=new Map();
 for(const r of logs){
  const id=String(r.id??"").trim();if(!id||seen.has(id))throw Error("Duplicate or missing database identity");seen.add(id);
  if(!validEvidenceDate(r.date)||r.date<start||r.date>end)continue;
  const employee=String(r.employee_id??"").trim();if(!employee)throw Error("Unassigned source record");
  const key=JSON.stringify([employee,r.date]);const d=days.get(key)||{employeeId:employee,date:r.date,records:0,recordedMinutes:0,deniedMinutes:0,open:0,invalid:0};
  d.records++;const evidence=classifyEvidenceLog(r);
  if(evidence.kind==="open")d.open++;
  else if(evidence.kind==="invalid")d.invalid++;
  else{d.recordedMinutes+=evidence.minutes;if(evidence.denied)d.deniedMinutes+=evidence.minutes;}
  days.set(key,d);
 }
 return [...days.values()].sort((a,b)=>a.employeeId.localeCompare(b.employeeId)||a.date.localeCompare(b.date));
}
