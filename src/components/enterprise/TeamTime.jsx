import React,{useCallback,useEffect,useMemo,useState} from "react";
import {dayIn,timeIn} from "../../lib/workforce/myDayHelpers.mjs";

// Manager time grid (V1 "Manager / TL editable time log" + "Add time entry" + "Approve selected").
// Every save goes through V2's server checks: role, team, payroll lock, overlaps, audit.

const ACTIVITIES={Working:["Customer / Production Work","Project / Assigned Task"],Break:["Scheduled Break"],Lunch:[],Bathroom:["Bathroom"],Meeting:["Team Building","TownHall","Team Huddle","1:1 / Performance Review","HR / Compliance Meeting","RoundTable"],Training:["Training / Refresher"],Coaching:["QA Coaching","Performance Coaching","Attendance / Schedule Coaching"],"System Issue":["Infinity","uContact","Internet / Connectivity","Computer / Hardware","Access / Credentials","Receiving Support"]};
const PENDING=new Set(["","Pending","Pending Approval","Auto Logged"]);
const minus=(day,n)=>{const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10);};
const blank=day=>({employee:"",date:day,category:"Working",sub:"Customer / Production Work",start:"",end:"",note:"",approval:"Pending"});

function EntryForm({value,onChange,people,lockEmployee,busy,onSubmit,onCancel,submitLabel}){
 const set=patch=>onChange({...value,...patch});
 return <form className="mgEntryForm" onSubmit={e=>{e.preventDefault();onSubmit();}}>
  <fieldset disabled={busy}>
   <label>Employee<select required value={value.employee} disabled={lockEmployee} onChange={e=>set({employee:e.target.value})}><option value="">Choose…</option>{people.map(p=><option key={p.employee_id} value={p.employee_id}>{p.full_name||p.employee_id}</option>)}</select></label>
   <label>Date<input type="date" required value={value.date} disabled={lockEmployee} onChange={e=>set({date:e.target.value})}/></label>
   <label>Activity<select value={value.category} onChange={e=>set({category:e.target.value,sub:ACTIVITIES[e.target.value][0]||""})}>{Object.keys(ACTIVITIES).map(x=><option key={x}>{x}</option>)}</select></label>
   {ACTIVITIES[value.category].length>0&&<label>Type<select value={value.sub} onChange={e=>set({sub:e.target.value})}>{ACTIVITIES[value.category].map(x=><option key={x}>{x}</option>)}</select></label>}
   <label>Start<input type="time" required value={value.start} onChange={e=>set({start:e.target.value})}/></label>
   <label>End<input type="time" required value={value.end} onChange={e=>set({end:e.target.value})}/></label>
   <label>Approval<select value={value.approval} onChange={e=>set({approval:e.target.value})}><option>Pending</option><option>Approved</option><option>Denied</option></select></label>
   <label className="mgWide">Note<input maxLength={1000} value={value.note} onChange={e=>set({note:e.target.value})} placeholder="Reason for the change (recommended)"/></label>
  </fieldset>
  <div className="mgFormButtons"><button className="primary" disabled={busy}>{submitLabel}</button><button type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
 </form>;
}

export default function TeamTime({ops,profile,onChanged}){
 const today=dayIn("America/Costa_Rica");
 const [start,setStart]=useState(minus(today,6)),[end,setEnd]=useState(today),[employee,setEmployee]=useState(""),[status,setStatus]=useState("pending"),[search,setSearch]=useState("");
 const [rows,setRows]=useState(null),[people,setPeople]=useState([]),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[selected,setSelected]=useState([]),[editing,setEditing]=useState(null),[adding,setAdding]=useState(null),[revision,setRevision]=useState(0);
 useEffect(()=>{let live=true;ops.workspace("people",today,today).then(r=>{if(live)setPeople((r.rows||[]).filter(p=>p.employee_id!==profile.employee_id));}).catch(()=>{});return()=>{live=false;};},[ops,today,profile.employee_id]);
 useEffect(()=>{let live=true;setRows(null);setError("");setSelected([]);
  ops.teamTime({employee:employee||null,start,end}).then(r=>{if(live)setRows(r.rows);}).catch(e=>{if(live){setRows([]);setError(e?.detail||"Couldn't load team time. Use a range of one year or less.");}});
  return()=>{live=false;};},[ops,employee,start,end,revision]);
 const act=useCallback(async(fn,ok)=>{if(busy)return;setBusy(true);setError("");setNotice("");try{await fn();setNotice(ok);setEditing(null);setAdding(null);setRevision(n=>n+1);onChanged?.();}catch(e){setError(e?.detail||"That action wasn't confirmed. Please refresh and try again.");}finally{setBusy(false);}},[busy,onChanged]);
 const shown=useMemo(()=>(rows||[]).filter(r=>{
  const st=r.approval_status||"";
  if(status==="pending"&&!PENDING.has(st))return false;
  if(status==="approved"&&st!=="Approved")return false;
  if(status==="denied"&&st!=="Denied")return false;
  if(status==="open"&&r.clock_out)return false;
  const q=search.trim().toLowerCase();
  return !q||[r.employee_name,r.category,r.sub_status,r.lob,r.notes].some(v=>String(v||"").toLowerCase().includes(q));
 }),[rows,status,search]);
 const reviewable=r=>r.clock_out&&r.duration_minutes>0&&r.locked!==true&&PENDING.has(r.approval_status||"")&&String(r.edited_by||"").toLowerCase()!==String(profile.email||"").toLowerCase();
 const selectable=shown.filter(reviewable);
 const review=decision=>act(async()=>{const items=shown.filter(r=>selected.includes(r.id)).map(r=>({id:r.id,edited_at:r.edited_at}));for(let i=0;i<items.length;i+=100)await ops.review({eventId:crypto.randomUUID(),items:items.slice(i,i+100),decision});},`${selected.length} record${selected.length===1?"":"s"} ${decision.toLowerCase()}.`);
 const save=(form,row)=>act(()=>ops.managerTimeSave({eventId:crypto.randomUUID(),log:row?.id??null,employee:form.employee,date:form.date,category:form.category,sub:ACTIVITIES[form.category].length?form.sub:null,start:form.start,end:form.end,note:form.note.trim()||null,approval:form.approval,expected:row?.edited_at??null}),row?"Entry updated.":"Time entry added.");
 const endShift=row=>{if(window.confirm(`End ${row.employee_name}'s open ${row.category} now?`))act(()=>ops.managerEndShift({eventId:crypto.randomUUID(),employee:row.employee_id,open:row.id}),`${row.employee_name}'s shift was ended.`);};
 const startEdit=r=>setEditing({id:r.id,form:{employee:r.employee_id,date:r.date,category:ACTIVITIES[r.category]?r.category:"Working",sub:r.sub_status||ACTIVITIES[ACTIVITIES[r.category]?r.category:"Working"][0]||"",start:timeIn(r.zone,r.clock_in),end:timeIn(r.zone,r.clock_out),note:"",approval:PENDING.has(r.approval_status||"")?"Pending":r.approval_status}});

 return <section className="card mgSecureCard mgTeamTime">
  <header><h2>Entries</h2><div className="mgHeaderButtons"><button className="primary" disabled={busy} onClick={()=>{setAdding(blank(today));setEditing(null);}}>+ Add time entry</button></div></header>
  <div className="mgSecureFilters mgInlineFilters">
   <label>Employee<select value={employee} onChange={e=>setEmployee(e.target.value)}><option value="">Everyone</option>{people.map(p=><option key={p.employee_id} value={p.employee_id}>{p.full_name||p.employee_id}</option>)}</select></label>
   <label>From<input type="date" value={start} max={end} onChange={e=>setStart(e.target.value)}/></label>
   <label>To<input type="date" value={end} min={start} onChange={e=>setEnd(e.target.value)}/></label>
   <label>Show<select value={status} onChange={e=>setStatus(e.target.value)}><option value="pending">Needs approval</option><option value="open">Open now</option><option value="approved">Approved</option><option value="denied">Denied</option><option value="all">All</option></select></label>
   <label>Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, activity, note"/></label>
  </div>
  {notice&&<p role="status" className="mgSecureNotice">{notice}</p>}
  {error&&<p role="alert" className="mgSecureNotice mgError">{error}</p>}
  {adding&&<div className="mgEntryPanel"><h3>Add time entry</h3><EntryForm value={adding} onChange={setAdding} people={people} busy={busy} submitLabel="Add entry" onCancel={()=>setAdding(null)} onSubmit={()=>save(adding,null)}/></div>}
  {rows===null?<p role="status">Loading…</p>:<>
   <div className="mgBulkBar"><span>{shown.length} entr{shown.length===1?"y":"ies"}{selected.length?` · ${selected.length} selected`:""}</span><button disabled={busy||!selected.length} className="primary" onClick={()=>review("Approved")}>Approve selected</button><button disabled={busy||!selected.length} onClick={()=>review("Denied")}>Deny selected</button></div>
   <div className="mgSecureTable"><table><thead><tr><th><input type="checkbox" aria-label="Select all" disabled={!selectable.length} checked={selectable.length>0&&selectable.every(r=>selected.includes(r.id))} onChange={e=>setSelected(e.target.checked?selectable.map(r=>r.id):[])}/></th><th>Employee</th><th>Date</th><th>Activity</th><th>Start</th><th>End</th><th>Min</th><th>Status</th><th></th></tr></thead>
   <tbody>{shown.map(r=><React.Fragment key={r.id}><tr className={editing?.id===r.id?"mgEditingRow":""}>
    <td><input type="checkbox" aria-label={"Select "+r.employee_name} disabled={!reviewable(r)} checked={selected.includes(r.id)} onChange={e=>setSelected(a=>e.target.checked?[...a,r.id]:a.filter(x=>x!==r.id))}/></td>
    <td><strong>{r.employee_name}</strong><small className="mgSub">{r.lob||""}</small></td><td>{r.date}</td>
    <td>{r.category}{r.sub_status?<small className="mgSub">{r.sub_status}</small>:null}</td>
    <td>{timeIn(r.zone,r.clock_in)}</td><td>{r.clock_out?timeIn(r.zone,r.clock_out):<span className="mgOpenPill">open</span>}</td><td>{r.duration_minutes??"—"}</td>
    <td><span className={"mgStatus "+(r.approval_status==="Approved"?"ok":r.approval_status==="Denied"?"no":"wait")}>{r.approval_status||"Pending"}</span></td>
    <td className="mgRowActions">{r.clock_out?<button disabled={busy||r.locked===true} onClick={()=>startEdit(r)}>Edit</button>:<button disabled={busy||r.locked===true} className="mgEnd" onClick={()=>endShift(r)}>End shift</button>}</td>
   </tr>{editing?.id===r.id&&<tr><td colSpan={9}><EntryForm value={editing.form} onChange={form=>setEditing({...editing,form})} people={people.length?people:[{employee_id:r.employee_id,full_name:r.employee_name}]} lockEmployee busy={busy} submitLabel="Save changes" onCancel={()=>setEditing(null)} onSubmit={()=>save(editing.form,r)}/></td></tr>}</React.Fragment>)}</tbody></table></div>
   {!shown.length&&<p className="helperText">Nothing here for these filters.</p>}
  </>}
 </section>;
}
