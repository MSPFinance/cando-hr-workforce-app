export const liveDirectoryColumns=["Employee ID","Full name","LOB","Team","Team leader","Country","Status","Account role"];
const fields=["employee_id","full_name","lob","team","team_leader","country","status","account_role"];
export function liveDirectoryRows(rows){
 const seen=new Set();
 return rows.map(row=>{
 if(!row||typeof row.employee_id!=="string"||!row.employee_id.trim()||typeof row.full_name!=="string"||!row.full_name.trim()||String(row.status).toLowerCase()!=="active"||seen.has(row.employee_id))throw Error("Invalid or duplicate active employee record");
 seen.add(row.employee_id);
 return fields.map(key=>{const value=row[key];return value==null||value===""?"Not available":typeof value==="string"||typeof value==="number"?String(value):"Not available";});
 });
}
