import React,{useEffect,useMemo,useState} from "react";
import {leaveSubmissionError} from "../../lib/workforce/leaveSubmissionValidation.mjs";
import {zoneFor,dayIn,timeIn,elapsed,inclusiveDays} from "../../lib/workforce/myDayHelpers.mjs";

// One-page employee home (V1-style portal on the V2 secure engine).
// Everything an agent does daily is here: today's shift, clock actions, balances,
// time-off request and today's activity. All writes still go through V2's server checks.

const LEAVE_TYPES=["PTO - Planned","PTO - Unplanned","VTO - Planned","VTO - Unplanned","Sick Leave"];
const fmt=n=>n==null||n===""?"—":Number(n).toLocaleString(undefined,{maximumFractionDigits:2});

function useWorkspace(ops,employeeId,module,start,end,revision){
 const [data,setData]=useState({loading:true,rows:[],error:false});
 useEffect(()=>{let live=true;setData(d=>({...d,loading:true,error:false}));
  ops.workspace(module,start,end).then(r=>{if(live&&r.employee_id===employeeId)setData({loading:false,rows:r.rows||[],error:false});})
   .catch(()=>{if(live)setData({loading:false,rows:[],error:true});});
  return()=>{live=false;};},[ops,employeeId,module,start,end,revision]);
 return data;
}

export default function MyDay({ops,profile,state,busy,revision,clock,category,setCategory,sub,setSub,note,setNote,options,leaveSubmit,reviewCount,isManager,canReview,onOpen}){
 const zone=zoneFor(profile.country);
 const today=dayIn(zone);
 const schedule=useWorkspace(ops,profile.employee_id,"effective_schedule",today,today,revision);
 const balances=useWorkspace(ops,profile.employee_id,"balances",today,today,revision);
 const activity=useWorkspace(ops,profile.employee_id,"time",today,today,revision);
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(t);},[]);
 const mine=schedule.rows.find(r=>r.employee_id===profile.employee_id);
 const bal=balances.rows[0]||null;
 const active=state.active;

 // Time-off request: dates default to today and the day count fills itself in.
 const [type,setType]=useState(LEAVE_TYPES[0]),[start,setStart]=useState(today),[end,setEnd]=useState(today),[byHours,setByHours]=useState(false),[hours,setHours]=useState("4"),[reason,setReason]=useState(""),[formError,setFormError]=useState("");
 useEffect(()=>{setType(LEAVE_TYPES[0]);setStart(today);setEnd(today);setByHours(false);setHours("4");setReason("");setFormError("");},[revision,today]);
 const days=inclusiveDays(start,end);
 const balanceFor=type.startsWith("PTO")?bal?.pto_balance_days:type.startsWith("VTO")?bal?.vto_balance_days:bal?.sick_balance_days;
 const hourly=byHours&&type.startsWith("VTO");
 const after=balanceFor==null||hourly?null:Number(balanceFor)-days;
 const submitLeave=e=>{e.preventDefault();if(busy)return;const input={type,start,end:hourly?start:end,days:hourly?null:days,hours:hourly?Number(hours):null,reason};const issue=leaveSubmissionError(input);setFormError(issue||"");if(!issue)leaveSubmit(input);};

 const todays=useMemo(()=>[...activity.rows].sort((a,b)=>String(b.clock_in||"").localeCompare(String(a.clock_in||""))),[activity.rows]);

 return <div className="mgDay">
  <section className="mgDayHero card">
   <div>
    <span className="mgEyebrow">Today</span>
    <h2>{active?"You're on the clock":"Ready when you are"}</h2>
    <p>{[profile.access_level,profile.lob,profile.team].filter(Boolean).join(" · ")}</p>
   </div>
   <div className="mgShiftBox" aria-live="polite">
    <span className="mgEyebrow">Today's shift</span>
    {schedule.loading?<strong>Loading…</strong>:mine?(mine.shift_start&&mine.shift_end?<strong>{mine.shift_start} – {mine.shift_end}</strong>:<strong>{mine.schedule_state||"Off today"}</strong>):<strong>No schedule found</strong>}
    <small>{zone.replace("America/","").replace("_"," ")} time</small>
   </div>
  </section>

  <div className="mgDayGrid">
   <section className="card mgSecureCard mgClockCard">
    <header><h2>My shift</h2>{active&&<span className="mgStatusPill">{active.category}{active.sub_status?" · "+active.sub_status:""}</span>}</header>
    {!state.tracking_enabled?<p className="mgSecureNotice">{isManager?"Your role doesn't use clock-in. Your team tools are in the menu.":"Clock-in isn't set up for your account yet. Please contact HR."}</p>:<>
     <div className="mgTimer"><span>{active?"Time in current status":"Not clocked in"}</span><strong>{active?elapsed(active.clock_in,now):"--:--"}</strong>{active&&<small>since {timeIn(zone,active.clock_in)}</small>}</div>
     <div className="mgClockButtons">
      <button className="primary mgBig" disabled={busy||!!active} onClick={()=>clock("Shift Started")}>Start Shift</button>
      <button className="mgBig mgEnd" disabled={busy||!active||active.locked===true} onClick={()=>{if(window.confirm("End your shift now?"))clock("Shift Ended");}}>End Shift</button>
     </div>
     {active&&<div className="mgStatusRow">
      <label>Change status<select value={category} disabled={busy} onChange={e=>{setCategory(e.target.value);setSub(options[e.target.value][0]||"");setNote("");}}>{Object.keys(options).map(x=><option key={x}>{x}</option>)}</select></label>
      {options[category].length>1&&<label>Type<select value={sub} disabled={busy} onChange={e=>setSub(e.target.value)}>{options[category].map(x=><option key={x}>{x}</option>)}</select></label>}
      {category==="System Issue"&&<label className="mgWide">What happened?<input maxLength={1000} value={note} disabled={busy} onChange={e=>setNote(e.target.value)} placeholder="Short description"/></label>}
      <button className="primary" disabled={busy||active.locked===true} onClick={()=>clock("Status Changed")}>Log status</button>
     </div>}
    </>}
   </section>

   <section className="card mgSecureCard">
    <header><h2>My balances</h2></header>
    {balances.loading?<p>Loading…</p>:!bal?<p className="helperText">No balance on file yet. This doesn't mean your balance is zero. Ask HR if it looks wrong.</p>:
     <div className="mgBalanceGrid"><div><span>PTO</span><strong>{fmt(bal.pto_balance_days)}</strong><small>days</small></div><div><span>VTO</span><strong>{fmt(bal.vto_balance_days)}</strong><small>days</small></div><div><span>Sick</span><strong>{fmt(bal.sick_balance_days)}</strong><small>days</small></div></div>}
    {canReview&&<button className="mgApprovalsLink" onClick={()=>onOpen("team_time")}>{reviewCount>0?`${reviewCount>=100?"100+":reviewCount} time record${reviewCount===1?"":"s"} waiting for approval →`:"No time records waiting for approval"}</button>}
   </section>
  </div>

  <div className="mgDayGrid">
   <section className="card mgSecureCard">
    <header><h2>Request time off</h2></header>
    <form onSubmit={submitLeave} className="mgLeaveForm">
     <fieldset disabled={busy}>
      <label>Type<select value={type} onChange={e=>{setType(e.target.value);setByHours(false);}}>{LEAVE_TYPES.map(x=><option key={x}>{x}</option>)}</select></label>
      <label>From<input type="date" required value={start} onChange={e=>{setStart(e.target.value);if(end<e.target.value)setEnd(e.target.value);}}/></label>
      {!hourly&&<label>To<input type="date" required min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label>}
      {type.startsWith("VTO")&&<label className="mgCheck"><input type="checkbox" checked={byHours} onChange={e=>setByHours(e.target.checked)}/> Part of a day (hours)</label>}
      {hourly&&<label>Hours<input type="number" min="0.25" max="24" step="0.25" required value={hours} onChange={e=>setHours(e.target.value)}/></label>}
      <label className="mgWide">Reason<input required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} placeholder="e.g. family trip"/></label>
     </fieldset>
     <div className="mgLeaveSummary"><span><b>{hourly?`${hours||0} h`:`${days} day${days===1?"":"s"}`}</b> requested</span>{balanceFor!=null&&<span>Balance <b>{fmt(balanceFor)}</b></span>}{after!=null&&<span>After approval <b className={after<0?"mgNeg":""}>{fmt(after)}</b></span>}</div>
     {formError&&<p role="alert" className="mgSecureNotice">{formError}</p>}
     <button className="primary" disabled={busy}>Send to my manager</button>
    </form>
   </section>

   <section className="card mgSecureCard">
    <header><h2>My activity today</h2><button className="mgSecureLink" onClick={()=>onOpen("time")}>See all my time logs</button></header>
    {activity.loading?<p>Loading…</p>:activity.error?<p className="helperText">Couldn't load today's activity. Use Refresh to try again.</p>:!todays.length?<p className="helperText">Nothing logged yet today.</p>:
     <ul className="mgActivityList">{todays.map((r,i)=><li key={r.id||i}><span className="mgDot" data-cat={r.category}/><div><strong>{r.category}{r.sub_status?" · "+r.sub_status:""}</strong><small>{timeIn(zone,r.clock_in)} – {r.clock_out?timeIn(zone,r.clock_out):"now"}{r.duration_minutes?` · ${fmt(r.duration_minutes)} min`:""}</small></div><em>{r.approval_status||""}</em></li>)}</ul>}
   </section>
  </div>
 </div>;
}
