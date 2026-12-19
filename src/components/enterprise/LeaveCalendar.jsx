import React,{useCallback,useEffect,useState} from "react";
import {dayIn} from "../../lib/workforce/myDayHelpers.mjs";

// Who is off, by day and line of business, against staffing limits (V1 leave planning + staffing capacity).
const plus=(day,n)=>{const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const label=d=>new Date(d+"T12:00:00Z").toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"});

export default function LeaveCalendar({ops}){
 const today=dayIn("America/Costa_Rica");
 const [start,setStart]=useState(today),[cal,setCal]=useState(null),[rules,setRules]=useState(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[edit,setEdit]=useState({}),[rev,setRev]=useState(0);
 const end=plus(start,27);
 useEffect(()=>{let live=true;setCal(null);ops.leaveCalendar({start,end}).then(r=>{if(live)setCal(r.rows);}).catch(e=>{if(live){setCal([]);setError(e?.detail||"Couldn't load the calendar.");}});return()=>{live=false;};},[ops,start,end,rev]);
 useEffect(()=>{let live=true;ops.staffingRules().then(r=>{if(live)setRules(r);}).catch(()=>{if(live)setRules({rows:[],can_edit:false});});return()=>{live=false;};},[ops,rev]);
 const saveRule=useCallback(async lob=>{if(busy)return;setBusy(true);setError("");setNotice("");const v=edit[lob]||{};const n=x=>x===""||x==null?null:Number(x);try{await ops.saveStaffingRule({eventId:crypto.randomUUID(),lob,maxOut:n(v.max_out),minStaff:n(v.min_staff)});setNotice(`${lob} limits saved.`);setEdit({});setRev(x=>x+1);}catch(e){setError(e?.detail||"Not saved. Try again.");}finally{setBusy(false);}},[busy,edit,ops]);
 const byDay=(cal||[]).reduce((m,r)=>{(m[r.date]=m[r.date]||[]).push(r);return m;},{});
 const status=r=>{const out=r.approved;const left=r.headcount-out;if(r.max_out!=null&&out>r.max_out)return"over";if(r.min_staff!=null&&left<r.min_staff)return"under";if(r.max_out!=null&&out+r.pending>r.max_out)return"risk";return"ok";};
 return <section className="card mgSecureCard mgTeamTime">
  <header><h2>Leave calendar</h2><div className="mgHeaderButtons"><button onClick={()=>setStart(plus(start,-28))}>← Earlier</button><button onClick={()=>setStart(today)}>Today</button><button onClick={()=>setStart(plus(start,28))}>Later →</button></div></header>
  {error&&<p role="alert" className="mgSecureError">{error}</p>}{notice&&<p role="status" className="mgSecureNotice">{notice}</p>}
  {cal===null?<p className="helperText">Loading…</p>:Object.keys(byDay).length===0?<p className="helperText">Nobody is off between {label(start)} and {label(end)}.</p>:
  <div className="tableWrap"><table><thead><tr><th>Day</th><th>LOB</th><th>Off (approved)</th><th>Waiting</th><th>Staff left</th><th>Limits</th><th>Who</th></tr></thead><tbody>
   {Object.entries(byDay).flatMap(([d,list])=>list.map((r,i)=>{const st=status(r);return <tr key={d+r.lob} className={st==="over"||st==="under"?"mgCalBad":st==="risk"?"mgCalRisk":""}>
    <td>{i===0?label(d):""}</td><td>{r.lob}</td><td>{r.approved}</td><td>{r.pending||"—"}</td><td>{r.headcount-r.approved} of {r.headcount}</td>
    <td>{r.max_out==null&&r.min_staff==null?"—":`${r.max_out!=null?"max out "+r.max_out:""}${r.max_out!=null&&r.min_staff!=null?" · ":""}${r.min_staff!=null?"min staff "+r.min_staff:""}`}{st==="over"&&" · OVER LIMIT"}{st==="under"&&" · UNDERSTAFFED"}{st==="risk"&&" · limit at risk if approved"}</td><td><small>{r.names.join(", ")}</small></td></tr>;}))}
  </tbody></table></div>}
  <p className="helperText">(?) after a name means the request is still waiting. Showing {label(start)} to {label(end)}.</p>
  <h3>Staffing limits</h3>
  {!rules?<p className="helperText">Loading…</p>:<div className="tableWrap"><table><thead><tr><th>LOB</th><th>Active people</th><th>Max people off per day</th><th>Minimum staff</th><th></th></tr></thead><tbody>
   {rules.rows.map(r=>{const v=edit[r.lob]||{max_out:r.max_out??"",min_staff:r.min_staff??""};return <tr key={r.lob}><td>{r.lob}</td><td>{r.headcount}</td>
    <td>{rules.can_edit?<input type="number" min="0" max="500" value={v.max_out} onChange={e=>setEdit({...edit,[r.lob]:{...v,max_out:e.target.value}})}/>:(r.max_out??"—")}</td>
    <td>{rules.can_edit?<input type="number" min="0" max="500" value={v.min_staff} onChange={e=>setEdit({...edit,[r.lob]:{...v,min_staff:e.target.value}})}/>:(r.min_staff??"—")}</td>
    <td>{rules.can_edit&&edit[r.lob]&&<button className="primary" disabled={busy} onClick={()=>saveRule(r.lob)}>Save</button>}</td></tr>;})}
  </tbody></table></div>}
 </section>;
}
