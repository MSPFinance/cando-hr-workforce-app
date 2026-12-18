// Offline historical sample comparison. No employee identifiers or values leave the summary.
// The daily V1 archive is not an all-payroll baseline and never certifies payroll.
export const dailyMetrics=Object.freeze(["scheduled_hours","logged_hours","in_schedule_hours","outside_schedule_hours","approved_ot_hours","prize_leave_hours","payable_hours","holiday_credit_hours","missing_hours","time_attendance_percent"]);
const isoDay=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function canonicalDay(value){
 if(typeof value!=="string")throw Error("Invalid date");
 const s=value.trim(),m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
 const d=m?m[3]+"-"+m[1].padStart(2,"0")+"-"+m[2].padStart(2,"0"):s;
 if(!isoDay(d))throw Error("Invalid date");return d;
}
export function parseDailyCsv(text){
 if(typeof text!=="string"||text.length>5000000)throw Error("Invalid CSV");
 const rows=[];let row=[],field="",quoted=false,closed=false;
 const input=text.replace(/^\uFEFF/,"");
 const end=()=>{row.push(field);if(row.some(v=>v!==""))rows.push(row);row=[];field="";closed=false;};
 for(let i=0;i<input.length;i++){
  const c=input[i];
  if(quoted){if(c==='"'){if(input[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
  if(closed&&c!==","&&c!=="\r"&&c!=="\n")throw Error("Malformed CSV quote");
  if(c==='"'){if(field||closed)throw Error("Malformed CSV quote");quoted=true;}
  else if(c===","){row.push(field);field="";closed=false;}
  else if(c==="\r"||c==="\n"){if(c==="\r"&&input[i+1]==="\n")i++;end();}
  else field+=c;
 }
 if(quoted)throw Error("Unclosed CSV quote");end();
 const header=rows.shift();if(!header||new Set(header).size!==header.length||!["employee_id","date",...dailyMetrics].every(k=>header.includes(k)))throw Error("Daily payroll columns missing or duplicated");
 return rows.map(r=>{if(r.length!==header.length)throw Error("Invalid CSV row length");return Object.fromEntries(header.map((k,i)=>[k,r[i]]));});
}
function units(value,field){
 const scale=field==="time_attendance_percent"?10:100;
 if(typeof value!=="string"&&typeof value!=="number")return null;
 const s=String(value).trim();
 if(!/^-?\d+(?:\.\d+)?$/.test(s))return null;
 const n=Number(s),u=Math.round(n*scale);
 if(!Number.isSafeInteger(u)||Math.abs(n*scale-u)>0.000001)return null;
 return u;
}
function index(rows,start,end,candidate){
 if(!Array.isArray(rows)||!rows.length)throw Error("Daily population missing");
 const map=new Map(),employees=new Set();
 for(const r of rows){
  const date=canonicalDay(r.date),id=String(r.employee_id??"").trim();
  if(!id||date<start||date>end)throw Error("Employee or date outside selected scope");
  if(candidate&&(canonicalDay(r.period_start)!==start||canonicalDay(r.period_end)!==end))throw Error("V2 period does not match selected period");
  const key=JSON.stringify([id,date]);
  if(map.has(key))throw Error("Duplicate employee-day key");
  const vals=Object.fromEntries(dailyMetrics.map(k=>[k,units(r[k],k)]));
  map.set(key,vals);employees.add(id);
 }
 return {map,employees};
}
export function compareDailyPayrollSample(baseline,candidate,start,end){
 if(!isoDay(start)||!isoDay(end)||end<start||Date.parse(end)-Date.parse(start)>30*86400000)throw Error("Invalid comparison period");
 const a=index(baseline,start,end,false),b=index(candidate,start,end,true);
 let matched=0,missingCandidate=0,extraCandidate=0;const metrics={};
 for(const k of dailyMetrics)metrics[k]={compared:0,differences:0,invalidBaseline:0,invalidCandidate:0,netUnits:0,absoluteUnits:0};
 // Count invalid cells even when an employee-day is missing from the opposing extract.
 for(const vals of a.map.values())for(const k of dailyMetrics)if(vals[k]===null)metrics[k].invalidBaseline++;
 for(const vals of b.map.values())for(const k of dailyMetrics)if(vals[k]===null)metrics[k].invalidCandidate++;
 for(const [key,vals] of a.map){
  const other=b.map.get(key);if(!other){missingCandidate++;continue;}matched++;
  for(const k of dailyMetrics){if(vals[k]===null||other[k]===null)continue;const x=metrics[k],delta=other[k]-vals[k];x.compared++;if(delta){x.differences++;x.netUnits+=delta;x.absoluteUnits+=Math.abs(delta);if(!Number.isSafeInteger(x.netUnits)||!Number.isSafeInteger(x.absoluteUnits))throw Error("Unsafe metric total");}}
 }
 for(const key of b.map.keys())if(!a.map.has(key))extraCandidate++;
 const byMetric=Object.fromEntries(dailyMetrics.map(k=>{const x=metrics[k],scale=k==="time_attendance_percent"?10:100;return [k,{compared:x.compared,differences:x.differences,invalidBaseline:x.invalidBaseline,invalidCandidate:x.invalidCandidate,net:x.netUnits/scale,absolute:x.absoluteUnits/scale,unit:scale===10?"percentage_points":"hours"}];}));
 const values=Object.values(byMetric);const sum=k=>values.reduce((n,v)=>n+v[k],0);
 return {period:{start,end},baselineEmployees:a.employees.size,candidateEmployees:b.employees.size,baselineEmployeeDays:a.map.size,candidateEmployeeDays:b.map.size,matchedEmployeeDays:matched,missingCandidate,extraCandidate,metricsPerDay:dailyMetrics.length,comparisons:sum("compared"),differences:sum("differences"),invalidBaseline:sum("invalidBaseline"),invalidCandidate:sum("invalidCandidate"),byMetric,exactOnArchivedScope:matched>0&&missingCandidate===0&&!sum("differences")&&!sum("invalidBaseline")&&!sum("invalidCandidate"),certified:false};
}
