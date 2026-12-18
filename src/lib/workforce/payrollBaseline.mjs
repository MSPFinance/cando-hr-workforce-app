// In-browser comparison only. V1 export is evidence, not authoritative approval.
// Verified against V1 export at 26eba270b55605ee616d0491c26368c7743933f4.
export const metrics=Object.freeze({scheduled_hours:"scheduledHours",logged_hours:"loggedHours",total_payable_hours:"totalPayableHours",in_schedule_hours:"trackedWithinScheduleHours",time_attendance_percent:"timeAttendancePercent",pto_hours:"ptoHours",sick_hours:"sickHours",vto_hours:"vtoHours",paid_leave_hours:"paidLeaveHours",prize_leave_hours:"prizeLeaveHours",unpaid_hours:"unpaidLeaveHours",swap_hours:"swapHours",missing_hours:"missingHours",outside_schedule_hours:"overtimeHours",approved_ot_hours:"approvedOvertimeHours",holiday_credit_hours:"holidayCreditHours",holiday_worked_hours:"holidayWorkedHours"});
const precision=field=>field==="time_attendance_percent"?1:2;
const validDay=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString().slice(0,10)===v;
export function parseBaselineCsv(text){
 if(typeof text!=="string"||text.length>5000000)throw Error("Invalid or oversized CSV");
 const rows=[];let row=[],field="",quoted=false,closed=false;
 const input=text.replace(/^\uFEFF/,"");
 for(let i=0;i<input.length;i++){
 const c=input[i];
 if(quoted){if(c==='"'){if(input[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
 if(closed&&c!==","&&c!=="\r"&&c!=="\n")throw Error("Malformed quoted CSV");
 if(c==='"'){if(field||closed)throw Error("Malformed CSV quote");quoted=true;}
 else if(c===","){row.push(field);field="";closed=false;}
 else if(c==="\n"||c==="\r"){if(c==="\r"&&input[i+1]==="\n")i++;row.push(field);if(row.some(v=>v!==""))rows.push(row);row=[];field="";closed=false;}
 else field+=c;
 }
 if(quoted)throw Error("Unclosed CSV quote");row.push(field);if(row.some(v=>v!==""))rows.push(row);
 const header=rows.shift();if(!header||new Set(header).size!==header.length||!["period_start","period_end","employee_id",...Object.keys(metrics)].every(k=>header.includes(k)))throw Error("Required payroll export columns missing or duplicated");
 return rows.map(r=>{if(r.length!==header.length)throw Error("Invalid CSV row length");return Object.fromEntries(header.map((k,i)=>[k,r[i]]));});
}
const numeric=v=>{
 if(typeof v!=="number"&&typeof v!=="string"||typeof v==="string"&&!/^-?\d+(?:\.\d+)?$/.test(v.trim())||!Number.isFinite(Number(v)))throw Error("Missing or invalid payroll metric");return Number(v);
};
function checkPeriod(start,end){if(!validDay(start)||!validDay(end)||end<start)throw Error("Invalid payroll period");}
function sourceIndex(rows,start,end){
 if(!Array.isArray(rows)||!rows.length)throw Error("Payroll population missing");
 const seen=new Map();
 for(const row of rows){
 if(row.period_start!==start||row.period_end!==end)throw Error("Baseline period does not match selected payroll period");
 const id=String(row.employee_id??"").trim();if(!id||seen.has(id))throw Error("Invalid or duplicate export employee identity");
 const values={};
 for(const field of Object.keys(metrics)){const v=numeric(row[field]);if(Number(v.toFixed(precision(field)))!==v)throw Error("Unexpected export metric precision");values[field]=v;}
 seen.set(id,values);
 }
 return seen;
}
export function comparePayrollBaseline(baseline,current,start,end){
 checkPeriod(start,end);
 const source=sourceIndex(baseline,start,end);
 if(!Array.isArray(current)||!current.length)throw Error("Both payroll populations must be available");
 const index=new Map();for(const row of current){const id=String(row.employeeId??"").trim();if(!id||index.has(id))throw Error("Invalid V2 employee identity");const values={};for(const [field,key] of Object.entries(metrics))values[field]=Number(numeric(row[key]).toFixed(precision(field)));index.set(id,values);}
 const differences=[],missingV2=[],missingV1=[];let matched=0;
 for(const [id,values] of source){const other=index.get(id);if(!other){missingV2.push(id);continue;}matched++;
 for(const field of Object.keys(metrics)){const v1=values[field],v2=other[field];if(Math.abs(v1-v2)>0.000001)differences.push({id,field,v1,v2,delta:Number((v2-v1).toFixed(precision(field)))});}
 }
 for(const id of index.keys())if(!source.has(id))missingV1.push(id);
 return {matched,differences,missingV1,missingV2,metricCount:Object.keys(metrics).length,exact:!differences.length&&!missingV1.length&&!missingV2.length};
}
export function comparePayrollExports(v1Text,v2Text,start,end){
 checkPeriod(start,end);
 const baseline=parseBaselineCsv(v1Text),candidate=sourceIndex(parseBaselineCsv(v2Text),start,end);
 const current=[...candidate].map(([id,values])=>({employeeId:id,...Object.fromEntries(Object.entries(metrics).map(([field,key])=>[key,values[field]]))}));
 return comparePayrollBaseline(baseline,current,start,end);
}
export function summarizePayrollComparison(result){
 const metricsChecked=Object.keys(metrics).length;
 return {matched:result.matched,missingV1:result.missingV1.length,missingV2:result.missingV2.length,metricsPerEmployee:metricsChecked,comparisons:result.matched*metricsChecked,differences:result.differences.length,byMetric:Object.fromEntries(Object.keys(metrics).map(field=>[field,result.differences.filter(x=>x.field===field).length])),exact:result.exact,certified:false};
}

// Derive a bounded source range from the original V1 file; no manual date entry.
export function planPayrollBaseline(text){
 const rows=parseBaselineCsv(text);
 if(!rows.length)throw Error("Payroll population missing");
 const {period_start:start,period_end:end}=rows[0];
 checkPeriod(start,end);sourceIndex(rows,start,end);
 const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
 const snapshot={start:shift(start,-1),end:shift(end,1)};
 if(Date.parse(snapshot.end)-Date.parse(snapshot.start)>30*86400000)throw Error("Select a shorter payroll period (maximum 29 days with boundary coverage)");
 return {rows,start,end,snapshot};
}
export function buildPayrollComparisonReport(result,{start,end,asOf,baselineRows,sourceRows}){
 checkPeriod(start,end);
 if(!Number.isFinite(Date.parse(asOf))||!Number.isInteger(baselineRows)||baselineRows<1||!Number.isInteger(sourceRows)||sourceRows<0||result.matched+result.missingV2.length!==baselineRows)throw Error("Comparison source evidence incomplete");
 return {period:{start,end},asOf,baselineRows,sourceRows,source:"Read-only live snapshot; provisional comparison",...summarizePayrollComparison(result),certified:false};
}

// The baseline is an all-payroll export. A filtered workforce population is not
// evidence of missing employees. Disable comparison and exports until reset.
export function isFullPayrollComparisonScope(filters){
 return !!filters&&["lob","department","subDepartment","teamLeader","employee","country","category"].every(k=>filters[k]==="All")&&filters.startDate===""&&filters.endDate==="";
}

 // Separate signed aggregate differences from absolute differences; a net zero
 // across employees must never conceal individual discrepancies.
export function summarizePayrollVariances(result){
 const summary=summarizePayrollComparison(result);
 const fields=Object.keys(metrics);
 const byMetric=Object.fromEntries(fields.map(field=>{
  const scale=10**precision(field);
  const entries=result.differences.filter(x=>x.field===field);
  let net=0,absolute=0,max=0;
  for(const e of entries){
   const units=Math.round(e.delta*scale);
   if(!Number.isSafeInteger(units)||!Number.isSafeInteger(net+units)||!Number.isSafeInteger(absolute+Math.abs(units)))throw Error("Payroll variance exceeds safe precision");
   net+=units;absolute+=Math.abs(units);max=Math.max(max,Math.abs(units));
  }
  return [field,{count:entries.length,net:net/scale,absolute:absolute/scale,maxAbsolute:max/scale,unit:field==="time_attendance_percent"?"percentage_points":"hours"}];
 }));
 return {...summary,variances:byMetric,certified:false};
}
