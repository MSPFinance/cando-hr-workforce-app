import React,{useEffect,useMemo,useState} from "react";
import {dayIn} from "../../lib/workforce/myDayHelpers.mjs";
import {toCsv,download} from "../../lib/workforce/csv.mjs";

// Payroll review: compact by default, grouped by LOB (collapsible), click a person for the full breakdown and daily detail.
const FULL=[["full_name","Employee"],["country","Country"],["lob","LOB"],["scheduled_hours","Scheduled hours"],["logged_hours","Logged hours"],["total_payable_hours","Calculated payable hours"],["in_schedule_hours","In-schedule hours"],["time_attendance_percent","Attendance %"],["pto_hours","PTO hours"],["sick_hours","Sick hours"],["vto_hours","VTO hours"],["paid_leave_hours","Paid leave"],["prize_leave_hours","Prize leave"],["unpaid_hours","Unpaid leave"],["swap_hours","Swap hours"],["missing_hours","Missing hours"],["outside_schedule_hours","Outside schedule"],["approved_ot_hours","Approved OT"],["holiday_credit_hours","Holiday credit"],["holiday_worked_hours","Holiday worked"],["status","Review status"],["review_reasons","Review reasons"]];
const COMPACT=["full_name","scheduled_hours","logged_hours","total_payable_hours","time_attendance_percent","missing_hours","status"];
const SUM=["scheduled_hours","logged_hours","total_payable_hours","missing_hours"];
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0;};
const r2=v=>v==null||v===""?"—":(typeof v==="number"||/^-?\d+(\.\d+)?$/.test(String(v)))&&!/^\d{4}-/.test(String(v))?String(Math.round(Number(v)*100)/100):String(v);
const mins=m=>m==null?"—":(Math.round(m/6)/10)+" h";
const plus=(d,n)=>new Date(new Date(d+"T12:00:00Z").getTime()+n*86400000).toISOString().slice(0,10);

export default function PayrollBoard({ops,employeeId,revision}){
 const today=dayIn("America/Costa_Rica");
 const [start,setStart]=useState(plus(today,-6)),[end,setEnd]=useState(today),[rows,setRows]=useState(null),[error,setError]=useState(""),[q,setQ]=useState(""),[lob,setLob]=useState(""),[onlyIssues,setOnlyIssues]=useState(false),[compact,setCompact]=useState(true),[group,setGroup]=useState(true),[closed,setClosed]=useState({}),[open,setOpen]=useState(null),[detail,setDetail]=useState(null),[derr,setDerr]=useState("");
 const span=(Date.parse(end)-Date.parse(start))/86400000;
 const preset=(a,b)=>{setStart(a);setEnd(b);};
 const monthStart=today.slice(0,8)+"01";
 useEffect(()=>{let live=true;setRows(null);setError("");if(span>30){setRows([]);setError("Payroll review covers up to 31 days at a time (a pay period or one month). Pick a shorter range, or use Reports for longer periods.");return;}ops.workspace("payroll",start,end).then(r=>{if(live&&r.employee_id===employeeId)setRows(r.rows);}).catch(()=>{if(live){setRows([]);setError("Couldn't load payroll. Check the dates (31 days or less), then Refresh.");}});return()=>{live=false;};},[ops,employeeId,start,end,revision]);
 useEffect(()=>{if(!open){setDetail(null);return;}let live=true;setDetail(null);setDerr("");ops.payrollDetail({start,end}).then(r=>{if(live)setDetail(r.rows.filter(x=>(open.employee_id&&x.employee_id===open.employee_id)||(!open.employee_id&&x.full_name===open.full_name)));}).catch(e=>{if(live){setDetail([]);setDerr(e?.detail||"Couldn't load the daily detail.");}});return()=>{live=false;};},[open,ops,start,end]);
 const cols=compact?FULL.filter(([k])=>COMPACT.includes(k)):FULL;
 const lobs=useMemo(()=>[...new Set((rows||[]).map(r=>r.lob).filter(Boolean))].sort(),[rows]);
 const shown=useMemo(()=>(rows||[]).filter(r=>(!lob||r.lob===lob)&&(!onlyIssues||(r.status&&!/^(ok|ready|reviewed|clear)/i.test(r.status))||num(r.missing_hours)>0)&&(!q||String(r.full_name||"").toLowerCase().includes(q.toLowerCase()))),[rows,lob,q,onlyIssues]);
 const groups=useMemo(()=>{const m={};shown.forEach(r=>{const k=r.lob||"Unassigned";(m[k]=m[k]||[]).push(r);});return Object.entries(m).sort(([a],[b])=>a.localeCompare(b));},[shown]);
 const total=list=>SUM.reduce((a,k)=>({...a,[k]:list.reduce((s,r)=>s+num(r[k]),0)}),{});
 const Row=r=><tr key={(r.employee_id||r.full_name)} className="mgClickRow" onClick={()=>setOpen(r)}>{cols.map(([k])=><td key={k}>{k==="full_name"?<strong>{r[k]}</strong>:r2(r[k])}</td>)}<td><button type="button" onClick={e=>{e.stopPropagation();setOpen(r);}}>Details</button></td></tr>;
 const sum=(label,list,cls)=>{const t=total(list);return <tr className={cls}>{cols.map(([k],i)=><td key={k}>{i===0?label:SUM.includes(k)?r2(t[k]):""}</td>)}<td/></tr>;};
 return <section className="card mgSecureCard mgTeamTime">
  <header><h2>Payroll review</h2><div className="mgHeaderButtons"><button className={compact?"primary":""} onClick={()=>setCompact(true)}>Compact</button><button className={!compact?"primary":""} onClick={()=>setCompact(false)}>All columns</button><button className={group?"primary":""} onClick={()=>setGroup(!group)}>{group?"Grouped by LOB":"Flat list"}</button><button disabled={!shown.length} onClick={()=>download(`payroll_${start}_${end}.csv`,toCsv(FULL.map(([k,l])=>({label:l,key:k})),shown))}>Download CSV</button></div></header>
  <p className="helperText">Reconciled with V1 payroll rules. Calculated hours are not a certified payroll export. Click a person for the full breakdown.</p>
  <div className="mgSecureFilters"><div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}><button type="button" onClick={()=>preset(plus(today,-13),today)}>Last 14 days</button><button type="button" onClick={()=>preset(monthStart,today)}>This month</button><button type="button" onClick={()=>{const e=plus(monthStart,-1);preset(e.slice(0,8)+"01",e);}}>Last month</button></div><label>From<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Through<input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label><label>Search<input value={q} onChange={e=>setQ(e.target.value)} placeholder="Name"/></label><label>LOB<select value={lob} onChange={e=>setLob(e.target.value)}><option value="">All</option>{lobs.map(l=><option key={l}>{l}</option>)}</select></label><label className="mgInline"><input type="checkbox" checked={onlyIssues} onChange={e=>setOnlyIssues(e.target.checked)}/> Needs review only</label></div>
  {error&&<p role="alert" className="mgSecureError">{error}</p>}
  {rows===null?<p className="helperText">Loading…</p>:<><p className="helperText">Showing {shown.length} of {rows.length} people</p>
  <div className="mgSecureTable mgPayTable"><table><thead><tr>{cols.map(([k,l])=><th key={k}>{l}</th>)}<th/></tr></thead><tbody>
   {group?groups.flatMap(([name,list])=>[<tr key={"g"+name} className="mgGroupRow" onClick={()=>setClosed({...closed,[name]:!closed[name]})}>{cols.map(([k],i)=><td key={k}>{i===0?<strong>{closed[name]?"▸":"▾"} {name} <small>({list.length})</small></strong>:SUM.includes(k)?<strong>{r2(total(list)[k])}</strong>:""}</td>)}<td/></tr>,...(closed[name]?[]:list.map(Row))]):shown.map(Row)}
   {shown.length>0&&sum("Total",shown,"mgTotalRow")}
  </tbody></table></div></>}
  {open&&<aside className="mgDrawer" role="dialog" aria-label={"Payroll detail for "+open.full_name}>
   <div className="mgDrawerHead"><div><h3>{open.full_name}</h3><small>{open.lob} · {open.country} · {start} to {end}</small></div><button onClick={()=>setOpen(null)}>Close</button></div>
   <div className="mgDrawerGrid">{FULL.filter(([k])=>!["full_name","country","lob"].includes(k)).map(([k,l])=><div key={k}><small>{l}</small><strong>{r2(open[k])}</strong></div>)}</div>
   <h4>Day by day</h4>{derr&&<p role="alert" className="mgSecureError">{derr}</p>}
   {detail===null?<p className="helperText">Loading…</p>:detail.length===0?<p className="helperText">No time entries in this range.</p>:<div className="tableWrap"><table><thead><tr><th>Date</th><th>Approved</th><th>Waiting</th><th>Denied</th><th>Breaks</th><th>Locked</th></tr></thead><tbody>{detail.map(d=><tr key={d.date}><td>{d.date}</td><td>{mins(d.approved_min)}</td><td>{mins(d.pending_min)}</td><td>{mins(d.denied_min)}</td><td>{mins(d.break_min)}</td><td>{d.locked?"Yes":"No"}</td></tr>)}</tbody></table></div>}
  </aside>}
 </section>;
}
