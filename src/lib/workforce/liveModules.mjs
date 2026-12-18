import {liveDirectoryColumns,liveDirectoryRows} from "./liveDirectory.mjs";
const specs={
 schedules:{title:"Employee schedules",fields:["employee_id","full_name","shift_start","shift_end","break_start","break_end","lunch_start","lunch_end","second_break_start","second_break_end","off_days","expected_productive_hours"],headers:["Employee ID","Employee","Shift start","Shift end","Break start","Break end","Lunch start","Lunch end","Second break start","Second break end","Off days","Expected productive hours"]},
 time:{title:"Time logs",fields:["employee_id","employee_name","date","lob","category","status","sub_status","clock_in","clock_out","duration_minutes","approval_status","payable_status","locked"],headers:["Employee ID","Employee","Date","LOB","Category","Status","Reason / sub-classification","Clock in (source)","Clock out (source)","Minutes","Approval","Payable status","Locked"]},
 leave:{title:"Leave requests",fields:["employee_id","employee_name","request_type","start_date","end_date","requested_hours","requested_days","status"],headers:["Employee ID","Employee","Request type","Start","End","Hours","Days","Status"]},
 balances:{title:"Leave balances",fields:["employee_id","full_name","pto_balance_days","sick_balance_days","vto_balance_hours","available_days_reference","last_balance_update"],headers:["Employee ID","Employee","PTO days","Sick days","VTO hours","Available days reference","Updated"]},
 payroll:{title:"Payroll evidence — not certified",fields:["employee_id","employee_name","category","approval_status","payable_status","log_count","recorded_minutes"],headers:["Employee ID","Employee","Category","Approval","Payable status","Log count","Recorded minutes"]},
 exceptions:{title:"Schedule exceptions",fields:["employee_id","full_name","start_date","end_date","weekday","shift_start_est","shift_end_est","enabled","is_scheduled","priority"],headers:["Employee ID","Employee","Start","End","Weekday","Start (source EST field)","End (source EST field)","Enabled","Scheduled","Priority"]},
 holidays:{title:"Country holidays",fields:["country_code","holiday_name","holiday_date","pay_rule","pay_multiplier","active"],headers:["Country","Holiday","Date","Pay rule","Multiplier","Active"]},
 breaks:{title:"Break schedules",fields:["employee_id","employee_name","day_name","first_break_start","first_break_end","second_break_start","second_break_end"],headers:["Employee ID","Employee","Day","First start","First end","Second start","Second end"]}
};
export const liveModuleNames=Object.freeze(["people",...Object.keys(specs)]);
export function liveModuleTitle(module){return module==="people"?"Employee directory":specs[module]?.title;}
export function validLiveRange(start,end){
 const valid=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
 return valid(start)&&valid(end)&&end>=start&&(Date.parse(end)-Date.parse(start))/86400000<=30;
}
export function projectLiveModule(module,rows){
 if(module==="people")return {headers:liveDirectoryColumns,rows:liveDirectoryRows(rows)};
 const spec=specs[module];if(!spec)throw Error("Unsupported live view");
 return {headers:spec.headers,rows:rows.map(row=>{
 if(!row||typeof row!=="object"||Array.isArray(row))throw Error("Invalid source record");
 return spec.fields.map(field=>{const v=row[field];return v==null||v===""?"Not available":typeof v==="boolean"?(v?"Yes":"No"):typeof v==="number"||typeof v==="string"?String(v):"Not available";});
 })};
}
