const day=v=>{if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;const t=Date.parse(v+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v?t:null;};
// Snapshot includes one day on each boundary to support overnight assignment.
export function provisionalPayrollCoverage({snapshot,start,end,requested,authenticated,authorized,loading,error}){
 if(!authenticated||!authorized||loading||error||!snapshot||!requested)return false;
 const s=day(start),e=day(end),a=day(snapshot.start),b=day(snapshot.end);
 return [s,e,a,b].every(v=>v!==null)&&s<=e&&a<=s-86400000&&b>=e+86400000&&b-a<=30*86400000&&snapshot.start===requested.start&&snapshot.end===requested.end&&Number.isFinite(Date.parse(snapshot.asOf))&&Array.isArray(snapshot.logs);
}
