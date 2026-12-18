import {productionEvidence as e,reduction} from "../../lib/workforce/productionEvidence.mjs";
export default function ProductionEvidence(){
 const metrics=[["Active profiles",e.activeProfiles],["Historical time logs",e.totalLogs],["Pending requests",e.pendingRequests],["Missing log dates",e.missingDate]];
 const rows=[["All history",e.totalLogs,e.queryMs.all],["14 calendar days",e.logs14d,e.queryMs.days14],["7 calendar days",e.logs7d,e.queryMs.days7]];
 return <section className="card" aria-label="Production performance evidence" style={{marginBottom:16,padding:20}}>
 <h2>Production database — measured evidence</h2>
 <p><strong>Captured snapshot, not a live connection.</strong> {new Date(e.capturedAt).toLocaleString("en-US",{timeZone:e.calendar})} Costa Rica. All other demo modules use synthetic data.</p>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12,margin:"16px 0"}}>{metrics.map(([label,value])=><article key={label} style={{border:"1px solid #dceee7",borderRadius:12,padding:14}}><div>{label}</div><strong style={{fontSize:26}}>{value.toLocaleString()}</strong></article>)}</div>
 <table style={{width:"100%"}}><thead><tr><th>Query scope</th><th>Rows counted</th><th>Database execution</th></tr></thead><tbody>{rows.map(([label,count,ms])=><tr key={label}><td>{label}</td><td>{count.toLocaleString()}</td><td>{ms.toFixed(2)} ms</td></tr>)}</tbody></table>
 <p><strong>{reduction(e.totalLogs,e.logs7d).toFixed(1)}% fewer records</strong> in the seven-day window. Single count-query measurements, not browser timings or V1/V2 comparison. No historical rows deleted.</p>
 </section>;
}
