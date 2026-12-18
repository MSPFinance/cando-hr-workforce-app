// Compare authoritative database snapshots during a controlled write pause.
// No writes, no automatic closure, no inference from repeating legacy identifiers.
const fields=["employee_id","date","clock_in","category_start","category","sub_status","status","locked"];
export function verifyShiftHandover(before,after){
 const index=rows=>{if(!Array.isArray(rows))throw Error("Missing shift snapshot");const m=new Map(),employees=new Set();for(const r of rows){if(!r.id||!r.employee_id||!r.date||!r.clock_in||!r.category_start||!r.category||r.locked||r.clock_out!=null||r.category_end!=null||m.has(r.id)||employees.has(r.employee_id))throw Error("Invalid or ambiguous active shift");m.set(r.id,r);employees.add(r.employee_id);}return m;};
 const a=index(before),b=index(after),missing=[],unexpected=[],changed=[];
 for(const [id,row] of a){if(!b.has(id)){missing.push(id);continue;}const other=b.get(id);const difference=fields.filter(k=>(row[k]??null)!==(other[k]??null));if(difference.length)changed.push({id,fields:difference});}
 for(const id of b.keys())if(!a.has(id))unexpected.push(id);
 return {ready:!missing.length&&!unexpected.length&&!changed.length,count:a.size,missing,unexpected,changed};
}
