// Transport shared by the production-data UAT consumers. No database keys, no writes.
const MODULES = new Set(["overview","people","time","leave","schedules","balances","payroll","exceptions","holidays","breaks"]);
export async function mirrorRequest(body,signal,fetcher=globalThis.fetch){
 if(!["read","login","logout"].includes(body?.action))throw Error("Unsupported mirror operation");
 if(body.action==="read"&&!MODULES.has(body.module))throw Error("Unknown mirror module");
 const r=await fetcher("/api/mirror",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"same-origin",signal});
 const j=await r.json();
 if(!r.ok){const e=Error(j.error||"Request failed");e.status=r.status;throw e;}
 if(body.action==="read")validatePage(j,body);
 return j;
}
export function validatePage(data,request){
 if(data?.mode!=="production-read-only"||data.source!=="live"||data.module!==request.module||data.start!==request.start||data.end!==request.end||data.page!==request.page||!Array.isArray(data.rows)||data.rows.length>200||typeof data.hasMore!=="boolean")throw Error("Unexpected live-data response; do not display partial results.");
 if(data.hasMore&&data.rows.length!==200)throw Error("Incomplete live-data page");
}
export async function loadAllMirrorRows(module,start,end,{signal,request=mirrorRequest,maxPages=251}={}){
 if(!MODULES.has(module))throw Error("Unknown mirror module");
 const rows=[],seen=new Set();
 for(let page=0;page<maxPages;page++){
  if(signal?.aborted)throw new DOMException("Aborted","AbortError");
  const query={action:"read",module,start,end,page};
  const data=await request(query,signal);
  validatePage(data,query);
  for(const row of data.rows){
   if(!row||typeof row!=="object")throw Error("Invalid live record");
   const key=row.id??(module==="people"?row.employee_id:null);
   if(key!=null){const id=String(key);if(seen.has(id))throw Error("Repeated record across pages; reload before reconciliation");seen.add(id);}
   rows.push(row);
  }
  if(!data.hasMore)return {rows,complete:true,asOf:data.asOf};
 }
 throw Error("Live-data page limit reached; narrow the period");
}
// Each page is a separate read transaction. Completeness here does not mean
// all pages represent one atomic snapshot; final reconciliation requires a
// consistent server snapshot or stable cursor and independent count.
export async function loadWorkforceReference(start,end,options={}){
 const names=["people","schedules","balances","breaks","exceptions","holidays","leave"];
 const results=await Promise.all(names.map(name=>loadAllMirrorRows(name,start,end,options)));
 return Object.fromEntries(names.map((name,i)=>[name,results[i].rows]));
}
