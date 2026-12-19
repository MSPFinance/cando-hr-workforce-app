import React,{useCallback,useEffect,useMemo,useState} from "react";
import {dayIn} from "../../lib/workforce/myDayHelpers.mjs";

// Weekly schedule board: each person's real schedule (permanent schedule + exceptions), shown in their own local time.
const plus=(day,n)=>{const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const label=d=>new Date(d+"T12:00:00Z").toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"});

const DAYNAMES=["monday","tuesday","wednesday","thursday","friday","saturday","sunday"];
export default function TeamSchedule({ops}){
 const [edit,setEdit]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[rev,setRev]=useState(0),[conn,setConn]=useState("");
 const [date,setDate]=useState(dayIn("America/Costa_Rica")),[data,setData]=useState(null),[error,setError]=useState(""),[lob,setLob]=useState(""),[search,setSearch]=useState("");
 useEffect(()=>{let live=true;setData(null);setError("");
  ops.teamSchedule({date}).then(r=>{if(live)setData(r);}).catch(e=>{if(live){setData({rows:[]});setError(e?.detail||"Couldn't load schedules. Please try again.");}});
  return()=>{live=false;};},[ops,date,rev]);
 const openEdit=useCallback(async p=>{setError("");setNotice("");try{const c=await ops.scheduleCurrent({employee:p.employee_id});setEdit({employee:p.employee_id,name:p.full_name,start:c.start||"09:00",end:c.end||"18:00",days:Object.fromEntries(DAYNAMES.map(d=>[d,c.days?.[d]===true])),reason:""});}catch(e){setError(e?.detail||"Couldn't load this schedule.");}},[ops]);
 const saveEdit=useCallback(async()=>{if(busy)return;setBusy(true);setError("");setNotice("");try{const r=await ops.scheduleSave({eventId:crypto.randomUUID(),employee:edit.employee,start:edit.start,end:edit.end,days:edit.days,reason:edit.reason.trim()});setNotice(r.dbSaved?`${edit.name}'s schedule was saved in the sheet and in V2. It applies from today.`:r.message);setEdit(null);setRev(n=>n+1);}catch(e){setError(e?.detail||"The schedule wasn't saved.");}finally{setBusy(false);}},[busy,edit,ops]);
 const rows=data?.rows||[];
 const lobs=useMemo(()=>[...new Set(rows.map(r=>r.lob).filter(Boolean))].sort(),[rows]);
 const shown=rows.filter(r=>(!lob||r.lob===lob)&&(!search.trim()||String(r.full_name||"").toLowerCase().includes(search.trim().toLowerCase())));
 const days=rows[0]?.days||[];
 return <section className="card mgSecureCard mgTeamTime">
  <header><h2>Weekly schedules</h2><div className="mgHeaderButtons"><button onClick={()=>setDate(plus(date,-7))}>← Previous week</button><button onClick={()=>setDate(dayIn("America/Costa_Rica"))}>This week</button><button onClick={()=>setDate(plus(date,7))}>Next week →</button></div></header>
  <div className="mgSecureFilters mgInlineFilters">
   <label>Line of business<select value={lob} onChange={e=>setLob(e.target.value)}><option value="">All</option>{lobs.map(l=><option key={l}>{l}</option>)}</select></label>
   <label>Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name"/></label><button type="button" onClick={async()=>{setConn("Checking…");const r=await ops.scheduleSheetCheck().catch(()=>({ok:false}));setConn(r.ok?`Sheet connected (${r.scheduleRows} schedule rows).`:"Couldn't read the schedule sheet. "+(r.reason||""));}}>Test sheet connection</button>{conn&&<span className="helperText">{conn}</span>}
  </div>
  {error&&<p role="alert" className="mgSecureError">{error}</p>}{notice&&<p role="status" className="mgSecureNotice">{notice}</p>}
  {edit&&<form className="mgEntryForm" onSubmit={e=>{e.preventDefault();saveEdit();}}><h3>Edit schedule: {edit.name}</h3><fieldset disabled={busy}>
   <label>Start (Eastern time)<input type="time" required value={edit.start} onChange={e=>setEdit({...edit,start:e.target.value})}/></label>
   <label>End (Eastern time)<input type="time" required value={edit.end} onChange={e=>setEdit({...edit,end:e.target.value})}/></label>
   <label className="mgWide">Working days<span className="mgDays">{DAYNAMES.map(d=><label key={d}><input type="checkbox" checked={edit.days[d]} onChange={e=>setEdit({...edit,days:{...edit.days,[d]:e.target.checked}})}/> {d.slice(0,3)}</label>)}</span></label>
   <label className="mgWide">Reason<input required maxLength={500} value={edit.reason} onChange={e=>setEdit({...edit,reason:e.target.value})} placeholder="Why is the schedule changing?"/></label>
  </fieldset><p className="helperText">Times are Eastern, same as the schedule sheet. This updates the sheet first, then V2, and applies from today. Breaks stay as they are in the sheet.</p>
  <div className="mgFormButtons"><button className="primary" disabled={busy}>{busy?"Saving…":"Save schedule"}</button><button type="button" disabled={busy} onClick={()=>setEdit(null)}>Cancel</button></div></form>}
  {data===null?<p className="helperText">Loading…</p>:shown.length===0?<p className="helperText">No people to show.</p>:
  <div className="tableWrap"><table className="mgSchedGrid"><thead><tr><th>Employee</th>{days.map(d=><th key={d.date}>{label(d.date)}</th>)}</tr></thead><tbody>
   {shown.map(p=><tr key={p.employee_id}><td><strong>{p.full_name}</strong><br/><small>{p.lob} · {String(p.zone||"").replace("America/","").replace("_"," ")}</small><br/><button className="mgSecureLink" disabled={busy} onClick={()=>openEdit(p)}>Edit</button></td>
    {p.days.map(d=><td key={d.date} className={d.off===true?"mgSchedOff":d.off===null?"mgSchedNone":""}>{d.off===true?"Off":d.off===null?"—":<>{d.start}–{d.end}{d.source==="Exception"&&<><br/><small>Exception</small></>}</>}</td>)}</tr>)}
  </tbody></table></div>}
  <p className="helperText">Times are each person's local time. Edits save to the schedule sheet and to V2 together.</p>
 </section>;
}
