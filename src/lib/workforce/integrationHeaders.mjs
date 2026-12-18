// Header-only preflight. No sheet IDs, credentials, employee data, or provider calls.
const required={
 Schedule_Exceptions:["Exception_ID","Employee_ID","Full_Name","Start_Date","End_Date","Weekday","Shift_Start_EST","Shift_End_EST","Break_1_Start_EST","Break_1_End_EST","Break_2_Start_EST","Break_2_End_EST","Enabled","Priority","Notes","Is_Scheduled"],
 App_Schedules:["employee_id","start_time_est","end_time_est","monday","tuesday","wednesday","thursday","friday","saturday","sunday","expected_productive_hours"],
 emailQueue:["Email_ID","Event_Type","To_Email","CC_Email","Employee_Email","Employee_Name","Request_ID","Subject","Body","Status","Created_At","Sent_At","Error"],
 Payroll:["Payroll_ID","Employee_ID","Employee_Name","Pay_Period_Start","Pay_Period_End","Regular_Hours","OT_Hours","PTO_Hours","Sick_Hours","Approved_By","Status"]
};
const norm=x=>String(x??"").trim().toLowerCase();
export function checkIntegrationHeaders(tabs){
 const findings=[];
 for(const [tab,fields] of Object.entries(required)){
  const values=tabs?.[tab];
  if(!Array.isArray(values)||!values.length){findings.push({tab,reason:"TAB_UNVERIFIED"});continue;}
  const keys=values.map(norm).filter(Boolean);
  if(new Set(keys).size!==keys.length)findings.push({tab,reason:"DUPLICATE_HEADERS"});
  for(const field of fields)if(!keys.includes(norm(field)))findings.push({tab,reason:"MISSING_FIELD",field});
 }
 return {headersReady:findings.length===0,findings,deliveryCertified:false};
}
