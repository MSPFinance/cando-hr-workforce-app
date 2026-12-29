import React,{useCallback,useEffect,useMemo,useState} from "react";
import {dayIn,inclusiveDays} from "../../lib/workforce/myDayHelpers.mjs";
import MonthCalendar from "./MonthCalendar.jsx";

// Manager time off (V1 approve / deny / cancel + "request for an employee").
// Balances move on the server exactly as V1 did; every action is audited and safe to retry.

const TYPES=["PTO - Planned","PTO - Unplanned","VTO - Planned","VTO - Unplanned","Sick Leave","Paid Leave","Unpaid Leave"];
const plus=(day,n)=>{const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const isPending=s=>String(s||"").toLowerCase().startsWith("pending");
const dates=r=>r.end_date&&r.end_date!==r.start_date?`${r.start_date} → ${r.end_date}`:r.start_date;
const amount=r=>r.requested_days!=null?`${Number(r.requested_days)} day${Number(r.requested_days)===1?"":"s"}`:r.requested_hours!=null?`${Number(r.requested_hours)} h`:"—";
const balanceOf=r=>r.kind==="PTO"?r.pto_balance_days:r.kind==="VTO"?r.vto_balance_days:r.kind==="SICK"?r.sick_balance_days:null;

export default function TimeOffReview({ops,profile,onChanged}){
 const today=dayIn("America/Costa_Rica");
 const [start,setStart]=useState(plus(today,-30)),[end,setEnd]=useState(plus(today,150)),[status,setStatus]=useState("pending"),[employee,setEmployee]=useState(""),[search,setSearch]=useState("");
 const [view,setView]=useState("list"),[month,setMonth]=useState(today.slice(0,7)),[sel,setSel]=useState(today),[rows,setRows]=useState(null),[people,setPeople]=useState([]),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[adding,setAdding]=useState(null),[notes,setNotes]=useState({});
 useEffect(()=>{let live=true;ops.workspace("people",today,today).then(r=>{if(live)setPeople((r.rows||[]).filter(p=>p.employee_id!==profile.employee_id));}).catch(()=>{});return()=>{live=false;};},[ops,today,profile.employee_id]);
 useEffect(()=>{let live=true;setRows(null);setError("");
  ops.teamTimeOff({start,end}).then(r=>{if(live)setRows(r.rows);}).catch(e=>{if(live){setRows([]);setError(e?.detail||"Couldn't load time off. Use a range of one year or less.");}});
  return()=>{live=false;};},[ops,start,end,revision]);
 const act=useCallback(async(fn,ok)=>{if(busy)return;setBusy(true);setError("");setNotice("");try{await fn();setNotice(ok);setAdding(null);setRevision(n=>n+1);onChanged?.();}catch(e){setError(e?.detail||"That action wasn't confirmed. Refresh and try again.");}finally{setBusy(false);}},[busy,onChanged]);
 const shown=useMemo(()=>(rows||[]).filter(r=>{
  const st=String(r.status||"").toLowerCase();
  if(status==="pending"&&!isPending(r.status))return false;
  if(status==="approved"&&st!=="approved")return false;
  if(status==="denied"&&st!=="denied")return false;
  if(status==="cancelled"&&st!=="cancelled")return false;
  if(employee&&r.employee_id!==employee)return false;
  const q=search.trim().toLowerCase();
  return !q||[r.employee_name,r.request_type,r.lob,r.reason].some(v=>String(v||"").toLowerCase().includes(q));
 }),[rows,status,employee,search]);
 const decide=(r,decision)=>{
  if(decision==="Cancelled"&&!window.confirm(`Cancel ${r.employee_name}'s approved ${r.request_type}? ${r.refundable?"Their balance will be given back.":""}`))return;
  act(()=>ops.decideTimeOff({eventId:crypto.randomUUID(),request:r.id,version:r.version,decision,notes:(notes[r.id]||"").trim()||null}),`${r.employee_name}: ${decision.toLowerCase()}.`);
 };
 const decisionCell=r=>(isPending(r.status)?<div className="mgDecision"><input aria-label="Note (optional)" placeholder="Note (optional)" maxLength={500} value={notes[r.id]||""} onChange={e=>setNotes({...notes,[r.id]:e.target.value})}/><button className="primary" disabled={busy} onClick={()=>decide(r,"Approved")}>Approve</button><button disabled={busy} onClick={()=>decide(r,"Denied")}>Deny</button></div>:String(r.status).toLowerCase()==="approved"?<button disabled={busy} onClick={()=>decide(r,"Cancelled")}>Cancel</button>:"—");
 const onDay=r=>(r.start_date<=sel&&(r.end_date||r.start_date)>=sel);
 const days=adding?inclusiveDays(adding.start,adding.end):0;
 const oneDayVto=adding&&adding.type.startsWith("VTO")&&adding.start===adding.end;
 const submit=()=>act(()=>ops.submitTimeOffFor({eventId:crypto.randomUUID(),employee:adding.employee,type:adding.type,start:adding.start,end:adding.end,days:adding.hours?null:Number(adding.days||days),hours:adding.hours?Number(adding.hours):null,reason:adding.reason.trim()}),"Request sent. It's waiting for approval below.");
 const set=p=>setAdding({...adding,...p});

 return <section className="card mgSecureCard mgTeamTime">
  <header><h2>Time off</h2><div className="mgHeaderButtons"><button className={view==="list"?"primary":""} onClick={()=>setView("list")}>List</button><button className={view==="calendar"?"primary":""} onClick={()=>setView("calendar")}>Calendar</button><button className="primary" disabled={busy} onClick={()=>setAdding({employee:"",type:"PTO - Planned",start:today,end:today,days:"",hours:"",reason:""})}>+ Request for an employee</button></div></header>
  {adding&&<form className="mgEntryForm" onSubmit={e=>{e.preventDefault();submit();}}><fieldset disabled={busy}>
   <label>Employee<select required value={adding.employee} onChange={e=>set({employee:e.target.value})}><option value="">Choose…</option>{people.map(p=><option key={p.employee_id} value={p.employee_id}>{p.full_name||p.employee_id}</option>)}</select></label>
   <label>Type<select value={adding.type} onChange={e=>set({type:e.target.value,hours:""})}>{TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
   <label>From<input type="date" required value={adding.start} onChange={e=>set({start:e.target.value,end:e.target.value>adding.end?e.target.value:adding.end})}/></label>
   <label>To<input type="date" required min={adding.start} value={adding.end} onChange={e=>set({end:e.target.value})}/></label>
   {oneDayVto?<label>Hours (blank = full day)<input type="number" min="0.5" max="24" step="0.5" value={adding.hours} onChange={e=>set({hours:e.target.value})}/></label>:<label>Days<input type="number" min="0.5" max={days} step="0.5" value={adding.days||days} onChange={e=>set({days:e.target.value})}/></label>}
   <label className="mgWide">Reason<input required maxLength={1000} value={adding.reason} onChange={e=>set({reason:e.target.value})} placeholder="Why is this being requested?"/></label>
  </fieldset><div className="mgFormButtons"><button className="primary" disabled={busy}>Send request</button><button type="button" disabled={busy} onClick={()=>setAdding(null)}>Cancel</button></div></form>}
  <div className="mgSecureFilters mgInlineFilters">
   <label>Employee<select value={employee} onChange={e=>setEmployee(e.target.value)}><option value="">Everyone</option>{people.map(p=><option key={p.employee_id} value={p.employee_id}>{p.full_name||p.employee_id}</option>)}</select></label>
   <label>From<input type="date" value={start} max={end} onChange={e=>setStart(e.target.value)}/></label>
   <label>To<input type="date" value={end} min={start} onChange={e=>setEnd(e.target.value)}/></label>
   <label>Show<select value={status} onChange={e=>setStatus(e.target.value)}><option value="pending">Needs a decision</option><option value="approved">Approved</option><option value="denied">Denied</option><option value="cancelled">Cancelled</option><option value="all">All</option></select></label>
   <label>Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, type, reason"/></label>
  </div>
  {error&&<p role="alert" className="mgSecureError">{error}</p>}{notice&&<p role="status" className="mgSecureNotice">{notice}</p>}
  {view==="calendar"&&rows!==null&&<>
   <MonthCalendar month={month} onMonth={m=>{setMonth(m);const f=m+"-01";setStart(plus(f,-7));setEnd(plus(f,42));}} today={today} selected={sel} onDay={setSel} renderDay={d=>{const l=shown.filter(r=>r.start_date<=d&&(r.end_date||r.start_date)>=d);if(!l.length)return null;const w=l.filter(r=>isPending(r.status)).length;return <span className={"mgChip "+(w?"mgChip-risk":"mgChip-ok")}><b>{l.length}</b>{w>0&&<i> · {w} to decide</i>}</span>;}}/>
   <h3>{sel}</h3>{shown.filter(onDay).length===0?<p className="helperText">No requests this day for these filters.</p>:<div className="mgDayCards">{shown.filter(onDay).map(r=><div key={r.id} className="mgDayCard"><div><strong>{r.employee_name}</strong> <small>{r.lob}</small><br/>{r.request_type} · {dates(r)} · {amount(r)}{balanceOf(r)!=null&&<> · balance {Number(balanceOf(r))} days</>}<br/><small>{r.reason||""}</small></div><div><em>{r.status}</em>{decisionCell(r)}</div></div>)}</div>}</>}
  {view==="calendar"?null:rows===null?<p className="helperText">Loading…</p>:shown.length===0?<p className="helperText">Nothing here for these filters.</p>:
  <div className="tableWrap"><table><thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Amount</th><th>Balance</th><th>Reason</th><th>Status</th><th>Decision</th></tr></thead><tbody>
   {shown.map(r=>{const bal=balanceOf(r);const low=isPending(r.status)&&bal!=null&&r.requested_days!=null&&Number(r.requested_days)>Number(bal);return <tr key={r.id}>
    <td><strong>{r.employee_name}</strong><br/><small>{r.lob}</small></td><td>{r.request_type}</td><td>{dates(r)}</td><td>{amount(r)}</td>
    <td>{bal==null?"—":<span className={low?"mgSecureError":""}>{Number(bal)} days{low?" · not enough":""}</span>}</td>
    <td>{r.reason||"—"}{r.manager_notes&&String(r.manager_notes).trim()!==String(r.reason||"").trim()?<><br/><small>{r.manager_notes}</small></>:null}</td><td>{r.status}</td>
    <td>{decisionCell(r)}</td></tr>;})}
  </tbody></table></div>}
  <p className="helperText">Approving takes the days off the employee's balance, the same as V1. Cancelling an approval made in V2 gives them back.</p>
 </section>;
}
