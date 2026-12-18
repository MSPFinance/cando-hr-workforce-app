// Diagnostic source reconciliation, never a payable-hours calculation.
import {validEvidenceDate,classifyEvidenceLog} from "./sourceEvidenceRules.mjs";
export function summarizeLivePeriod(snapshot){
 const {start,end,asOf,logs}=snapshot||{};
 if(!validEvidenceDate(start)||!validEvidenceDate(end)||start>end||!Number.isFinite(Date.parse(asOf))||!Array.isArray(logs))throw Error("Incomplete live period evidence");
 const seen=new Set(),employees=new Set();let rows=0,minutes=0,open=0,invalid=0,denied=0,outside=0;
 for(const r of logs){
  const id=String(r.id??"").trim();if(!id||seen.has(id))throw Error("Invalid live log identity");seen.add(id);
  if(!validEvidenceDate(r.date)){invalid++;continue;}
  if(r.date<start||r.date>end){outside++;continue;}
  const employee=String(r.employee_id??"").trim();if(!employee)throw Error("Unassigned source record");
  rows++;employees.add(employee);
  const evidence=classifyEvidenceLog(r);
  if(evidence.kind==="open"){open++;continue;}
  if(evidence.kind==="invalid"){invalid++;continue;}
  if(evidence.denied)denied++;
  minutes+=evidence.minutes;
 }
 return {start,end,asOf,rows,employees:employees.size,minutes,open,invalid,denied,outside};
}
