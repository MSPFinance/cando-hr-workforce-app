// Synthetic only. No live names, IDs, credentials or records.
export function buildManagementDemo(day) {
 const base={status:"Active",employment_status:"Active",country:"Costa Rica",lob:"GoDay",team:"Operations",department:"Operations",off_days:"Saturday,Sunday",shift_start:"08:00",shift_end:"17:00",break_start:"10:00",break_end:"10:15",lunch_start:"12:00",lunch_end:"13:00",second_break_start:"15:00",second_break_end:"15:15",break_minutes:30,lunch_minutes:60,pto_balance_days:8};
 const profiles=[
 {...base,employee_id:"DEMO-ADMIN",full_name:"Demo Administrator",email:"admin@example.invalid",account_role:"Admin",access_level:"Admin",payroll_tab_access:true,time_tracking_required:false},
 ...["Demo Agent A","Demo Agent B","Demo Agent C","Demo Agent D"].map((full_name,i)=>({...base,employee_id:"DEMO-00"+(i+1),full_name,email:"agent"+(i+1)+"@example.invalid",account_role:"Employee",access_level:"Employee",time_tracking_required:true,country:i===2?"Mexico":i===3?"Canada":"Costa Rica",lob:i%2?"Lending Creative":"GoDay",sub_department:i%2?"CLS":"CS",supervisor:"Demo Administrator",manager:"Demo Administrator"}))
 ];
 const logs=profiles.slice(1).flatMap((p,i)=>["Working","Break","Working","Lunch","Working"].map((category,j)=>{
 const start=["14:00","16:00","16:15","18:00","19:00"][j],end=["16:00","16:15","18:00","19:00","23:00"][j],minutes=[120,15,105,60,240][j];
 return {id:"DEMO-L"+i+j,employee_id:p.employee_id,employee_name:p.full_name,employee_email:p.email,lob:p.lob,department:p.department,date:day,category,status:category,clock_in:day+"T"+start+":00Z",clock_out:day+"T"+end+":00Z",category_start:day+"T"+start+":00Z",category_end:day+"T"+end+":00Z",duration_minutes:minutes,approval_status:i===1?"Pending Approval":"Approved",approved:i===1?"Pending Approval":"Approved",payable_status:i===1?"Pending Review":"Payable",locked:false};
 }));
 const requests=[{id:"DEMO-R1",employee_id:"DEMO-001",employee_name:"Demo Agent A",type:"PTO - Planned",request_type:"PTO - Planned",status:"Pending",start_date:day,end_date:day,requested_days:1,notes:"Synthetic example"}];
 return {profiles,logs,requests};
}
