import React,{useCallback,useEffect,useMemo,useState} from "react";
import {dayIn} from "../../lib/workforce/myDayHelpers.mjs";
import MonthCalendar,{monthDays} from "./MonthCalendar.jsx";

// Month calendar of who is off, by line of business, against staffing limits. Click a day for the detail.
const label=d=>new Date(d+"T12:00:00Z").toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric",timeZone:"UTC"});
const status=r=>{const out=r.approved,left=r.headcount-out;if(r.max_out!=null&&out>r.max_out)return"over";if(r.min_staff!=null&&left<r.min_staff)return"under";if(r.max_out!=null&&out+r.pending>r.max_out)return"risk";return"ok";};

export default function LeaveCalendar({ops}){
 const today=dayIn("America/Costa_Rica");
 const [month,setMonth]=useState(today.slice(0,7)),[sel,setSel]=useState(today),[lob,setLob]=useState(""),[cal,setCal]=useState(null),[rules,setRules]=useState(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[edit,setEdit]=useState({}),[rev,setRev]=useState(0);
 const days=useMemo(()=>monthDays(month),[month]);
 useEffect(()=>{let live=true;setCal(null);setError("");ops.leaveCalendar({start:days[0],end:days[41]}).then(r=>{if(live)setCal(r.rows);}).catch(e=>{if(live){setCal([]);setError(e?.detail||"Couldn't load the calendar.");}});return()=>{live=false;};},[ops,days,rev]);
 useEffect(()=>{let live=true;ops.staffingRules().then(r=>{if(live)setRules(r);}).catch(()=>{if(live)setRules({rows:[],can_edit:false});});return()=>{live=false;};},[ops,rev]);
 const saveRule=useCallback(async l=>{if(busy)return;setBusy(true);setError("");setNotice("");const v=edit[l]||{};const n=x=>x===""||x==null?null:Number(x);try{await ops.saveStaffingRule({eventId:crypto.randomUUID(),lob:l,maxOut:n(v.max_out),minStaff:n(v.min_staff)});setNotice(`${l} limits saved.`);setEdit({});setRev(x=>x+1);}catch(e){setError(e?.detail||"Not saved. Try again.");}finally{setBusy(false);}},[busy,edit,ops]);
 const byDay=useMemo(()=>(cal||[]).filter(r=>!lob||r.lob===lob).reduce((m,r)=>{(m[r.date]=m[r.date]||[]).push(r);return m;},{}),[cal,lob]);
 const lobs=useMemo(()=>[...new Set((rules?.rows||[]).map(r=>r.lob))],[rules]);
 const cell=d=>{const l=byDay[d];if(!l)return null;const off=l.reduce((a,r)=>a+r.approved,0),wait=l.reduce((a,r)=>a+r.pending,0);const worst=l.map(status).sort((a,b)=>["ok","risk","under","over"].indexOf(b)-["ok","risk","under","over"].indexOf(a))[0];
  return <span className={"mgChip mgChip-"+worst}>{off>0&&<b>{off} off</b>}{wait>0&&<i>{off>0?" · ":""}{wait} waiting</i>}{worst==="over"&&<em> over limit</em>}{worst==="under"&&<em> understaffed</em>}</span>;};
 const detail=byDay[sel]||[];
 return <section className="card mgSecureCard mgTeamTime">
  <header><h2>Leave calendar</h2><div className="mgHeaderButtons"><label className="mgInline">LOB <select value={lob} onChange={e=>setLob(e.target.value)}><option value="">All</option>{lobs.map(l=><option key={l}>{l}</option>)}</select></label></div></header>
  {error&&<p role="alert" className="mgSecureError">{error}</p>}{notice&&<p role="status" className="mgSecureNotice">{notice}</p>}
  <MonthCalendar month={month} onMonth={setMonth} today={today} selected={sel} onDay={setSel} renderDay={cell}/>
  <div className="mgLegend"><span className="mgChip mgChip-ok">people off</span><span className="mgChip mgChip-risk">limit at risk</span><span className="mgChip mgChip-over">over limit / understaffed</span></div>
  <h3>{label(sel)}</h3>
  {cal===null?<p className="helperText">Loading…</p>:detail.length===0?<p className="helperText">Nobody is off this day.</p>:<div className="tableWrap"><table><thead><tr><th>LOB</th><th>Off (approved)</th><th>Waiting</th><th>Staff left</th><th>Limits</th><th>Who</th></tr></thead><tbody>
   {detail.map(r=>{const st=status(r);return <tr key={r.lob} className={st==="over"||st==="under"?"mgCalBad":st==="risk"?"mgCalRisk":""}><td>{r.lob}</td><td>{r.approved}</td><td>{r.pending||"—"}</td><td>{r.headcount-r.approved} of {r.headcount}</td><td>{r.max_out==null&&r.min_staff==null?"—":`${r.max_out!=null?"max out "+r.max_out:""}${r.max_out!=null&&r.min_staff!=null?" · ":""}${r.min_staff!=null?"min staff "+r.min_staff:""}`}{st==="over"&&" · OVER LIMIT"}{st==="under"&&" · UNDERSTAFFED"}</td><td><small>{r.names.join(", ")}</small></td></tr>;})}</tbody></table></div>}
  <p className="helperText">(?) after a name means the request is still waiting.</p>
  <details><summary><strong>Staffing limits</strong></summary>
  {!rules?<p className="helperText">Loading…</p>:<div className="tableWrap"><table><thead><tr><th>LOB</th><th>Active people</th><th>Max people off per day</th><th>Minimum staff</th><th></th></tr></thead><tbody>
   {rules.rows.map(r=>{const v=edit[r.lob]||{max_out:r.max_out??"",min_staff:r.min_staff??""};return <tr key={r.lob}><td>{r.lob}</td><td>{r.headcount}</td>
    <td>{rules.can_edit?<input type="number" min="0" max="500" value={v.max_out} onChange={e=>setEdit({...edit,[r.lob]:{...v,max_out:e.target.value}})}/>:(r.max_out??"—")}</td>
    <td>{rules.can_edit?<input type="number" min="0" max="500" value={v.min_staff} onChange={e=>setEdit({...edit,[r.lob]:{...v,min_staff:e.target.value}})}/>:(r.min_staff??"—")}</td>
    <td>{rules.can_edit&&edit[r.lob]&&<button className="primary" disabled={busy} onClick={()=>saveRule(r.lob)}>Save</button>}</td></tr>;})}</tbody></table></div>}</details>
 </section>;
}
