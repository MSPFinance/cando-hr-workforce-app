import React,{useEffect,useMemo,useState} from "react";
import {dayIn} from "../../lib/workforce/myDayHelpers.mjs";
import {toCsv,download} from "../../lib/workforce/csv.mjs";

// Productivity / attendance report and daily payroll detail, with CSV downloads (V1 reporting + payroll exports).
const minus=(day,n)=>{const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10);};
const hm=m=>{m=Math.round(Number(m)||0);return `${Math.floor(m/60)}h ${String(m%60).padStart(2,"0")}m`;};
const hrs=m=>Math.round((Number(m)||0)/6)/10;

export default function Reports({ops,canReport,canPayroll}){
 const today=dayIn("America/Costa_Rica");
 const [view,setView]=useState(canReport?"report":"payroll"),[start,setStart]=useState(minus(today,13)),[end,setEnd]=useState(today),[rows,setRows]=useState(null),[error,setError]=useState(""),[lob,setLob]=useState(""),[q,setQ]=useState("");
 useEffect(()=>{let live=true;setRows(null);setError("");
  (view==="report"?ops.report({start,end}):ops.payrollDetail({start,end})).then(r=>{if(live)setRows(r.rows);}).catch(e=>{if(live){setRows([]);setError(e?.detail||(view==="report"?"Couldn't load. Use 93 days or fewer.":"Couldn't load. Use 32 days or fewer."));}});
  return()=>{live=false;};},[ops,view,start,end]);
 const lobs=useMemo(()=>[...new Set((rows||[]).map(r=>r.lob).filter(Boolean))].sort(),[rows]);
 const shown=(rows||[]).filter(r=>(!lob||r.lob===lob)&&(!q.trim()||String(r.full_name||"").toLowerCase().includes(q.trim().toLowerCase())));
 const totals=view==="report"?shown.reduce((a,r)=>({w:a.w+r.working_min,b:a.b+r.break_min+r.lunch_min,bt:a.bt+r.bathroom_min,p:a.p+r.pending}),{w:0,b:0,bt:0,p:0}):null;
 const reportCols=[{label:"Employee ID",key:"employee_id"},{label:"Name",key:"full_name"},{label:"LOB",key:"lob"},{label:"Team leader",key:"team_leader"},{label:"Days worked",key:"days"},{label:"Working hours",get:r=>hrs(r.working_min)},{label:"Break hours",get:r=>hrs(r.break_min)},{label:"Lunch hours",get:r=>hrs(r.lunch_min)},{label:"Bathroom hours",get:r=>hrs(r.bathroom_min)},{label:"Meeting hours",get:r=>hrs(r.meeting_min)},{label:"Training hours",get:r=>hrs(r.training_min)},{label:"Coaching hours",get:r=>hrs(r.coaching_min)},{label:"System issue hours",get:r=>hrs(r.system_issue_min)},{label:"Other hours",get:r=>hrs(r.other_min)},{label:"Records to approve",key:"pending"}];
 const payCols=[{label:"Employee ID",key:"employee_id"},{label:"Name",key:"full_name"},{label:"LOB",key:"lob"},{label:"Date",key:"date"},{label:"Approved hours",get:r=>hrs(r.approved_min)},{label:"Waiting hours",get:r=>hrs(r.pending_min)},{label:"Denied hours",get:r=>hrs(r.denied_min)},{label:"Break/lunch/bathroom hours",get:r=>hrs(r.break_min)},{label:"First in (UTC)",key:"first_in"},{label:"Last out (UTC)",key:"last_out"},{label:"Locked",get:r=>r.locked?"Yes":"No"}];
 return <section className="card mgSecureCard mgTeamTime">
  <header><h2>{view==="report"?"Reports":"Payroll detail"}</h2><div className="mgHeaderButtons">{canReport&&canPayroll&&<><button className={view==="report"?"primary":""} onClick={()=>setView("report")}>Productivity</button><button className={view==="payroll"?"primary":""} onClick={()=>setView("payroll")}>Payroll detail</button></>}<button disabled={!shown.length} onClick={()=>download(`${view==="report"?"productivity":"payroll-detail"}_${start}_${end}.csv`,toCsv(view==="report"?reportCols:payCols,shown))}>Download CSV</button></div></header>
  <div className="mgSecureFilters mgInlineFilters"><label>From<input type="date" value={start} max={end} onChange={e=>setStart(e.target.value)}/></label><label>To<input type="date" value={end} min={start} onChange={e=>setEnd(e.target.value)}/></label>
   <label>LOB<select value={lob} onChange={e=>setLob(e.target.value)}><option value="">All</option>{lobs.map(l=><option key={l}>{l}</option>)}</select></label><label>Search<input value={q} onChange={e=>setQ(e.target.value)} placeholder="Name"/></label></div>
  {error&&<p role="alert" className="mgSecureError">{error}</p>}
  {rows===null?<p className="helperText">Loading…</p>:shown.length===0?<p className="helperText">No time recorded for these filters.</p>:view==="report"?<>
   <p className="helperText"><strong>{shown.length}</strong> people · working {hm(totals.w)} · breaks and lunch {hm(totals.b)} · bathroom {hm(totals.bt)} · <strong>{totals.p}</strong> records still to approve</p>
   <div className="tableWrap"><table><thead><tr><th>Employee</th><th>LOB</th><th>Days</th><th>Working</th><th>Break + lunch</th><th>Bathroom</th><th>Meeting / training / coaching</th><th>System issue</th><th>To approve</th></tr></thead><tbody>
    {shown.map(r=><tr key={r.employee_id}><td><strong>{r.full_name}</strong><br/><small>{r.team_leader}</small></td><td>{r.lob}</td><td>{r.days}</td><td>{hm(r.working_min)}</td><td>{hm(r.break_min+r.lunch_min)}</td><td>{hm(r.bathroom_min)}</td><td>{hm(r.meeting_min+r.training_min+r.coaching_min)}</td><td>{hm(r.system_issue_min)}</td><td>{r.pending||"—"}</td></tr>)}</tbody></table></div></>:
   <div className="tableWrap"><table><thead><tr><th>Employee</th><th>Date</th><th>Approved</th><th>Waiting</th><th>Denied</th><th>Breaks</th><th>Locked</th></tr></thead><tbody>
    {shown.map(r=><tr key={r.employee_id+r.date}><td><strong>{r.full_name}</strong><br/><small>{r.lob}</small></td><td>{r.date}</td><td>{hm(r.approved_min)}</td><td>{r.pending_min?hm(r.pending_min):"—"}</td><td>{r.denied_min?hm(r.denied_min):"—"}</td><td>{hm(r.break_min)}</td><td>{r.locked?"Yes":"No"}</td></tr>)}</tbody></table></div>}
 </section>;
}
