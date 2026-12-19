import React,{useEffect,useMemo,useState} from "react";
import {dayIn,elapsed} from "../../lib/workforce/myDayHelpers.mjs";

// V1 "Live floor traffic light view by LOB": Alerts · Active · Break/Lunch/Bathroom · No activity.
const AWAY=new Set(["Break","Lunch","Bathroom"]);
export const floorBucket=r=>r.activity_state==="Needs review"?"alert":r.activity_state!=="Active"?"idle":AWAY.has(r.category)?"away":"active";
const LABELS={alert:"Alerts",active:"Active",away:"Break / Lunch / Bathroom",idle:"No activity"};

export default function LiveFloor({ops,profile,onOpen}){
 const [rows,setRows]=useState(null),[error,setError]=useState(""),[tick,setTick]=useState(0),[open,setOpen]=useState({}),[now,setNow]=useState(Date.now());
 useEffect(()=>{const t=setInterval(()=>{setTick(n=>n+1);setNow(Date.now());},60000);return()=>clearInterval(t);},[]);
 useEffect(()=>{let live=true;const d=dayIn("America/Costa_Rica");ops.workspace("floor",d,d).then(r=>{if(live){setRows((r.rows||[]).filter(x=>x.employee_id!==profile.employee_id));setError("");}}).catch(()=>{if(live)setError("Couldn't load the live floor. It will retry in a minute.");});return()=>{live=false;};},[ops,profile.employee_id,tick]);
 const groups=useMemo(()=>{const g={};for(const r of rows||[]){const k=r.lob||"Unassigned";(g[k]||={alert:[],active:[],away:[],idle:[]})[floorBucket(r)].push(r);}return Object.entries(g).sort(([a],[b])=>a.localeCompare(b));},[rows]);
 if(error&&!rows)return <section className="card mgSecureCard"><p role="alert">{error}</p></section>;
 if(!rows)return <section className="card mgSecureCard"><p role="status">Loading the live floor…</p></section>;
 return <div className="mgFloor">
  <p className="helperText">Updates every minute · {new Date(now).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}{onOpen&&<> · <button className="mgSecureLink" onClick={()=>onOpen("team_time")}>Manage open shifts in Team time</button></>}</p>
  <div className="mgFloorGrid">{groups.map(([lob,g])=>{const total=g.alert.length+g.active.length+g.away.length+g.idle.length;const on=g.active.length+g.away.length+g.alert.length;return <section key={lob} className="card mgSecureCard mgFloorLob">
   <header><h2>{lob}</h2><span className="mgSecureTag">{on} on floor / {total} active</span></header>
   <div className="mgFloorPills">{Object.keys(LABELS).map(k=><span key={k} className={"mgPill mg-"+k}>{LABELS[k]}: {g[k].length}</span>)}</div>
   {Object.keys(LABELS).map(k=>g[k].length>0&&<details key={k} open={k!=="idle"||open[lob]} onToggle={e=>k==="idle"&&setOpen(o=>({...o,[lob]:e.currentTarget.open}))} className={"mgFloorBucket mg-"+k}><summary>{LABELS[k]} <b>{g[k].length}</b></summary>
    <ul>{g[k].map(r=><li key={r.employee_id}><span>{r.full_name||r.employee_id}</span><small>{k==="idle"?(r.team||""):k==="alert"?"Needs review":`${r.category}${r.sub_status&&r.category!=="Working"?" · "+r.sub_status:""} · ${elapsed(r.clock_in,now)}`}</small></li>)}</ul>
   </details>)}
  </section>;})}</div>
 </div>;
}
