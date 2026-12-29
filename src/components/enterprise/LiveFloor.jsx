import React,{useEffect,useMemo,useRef,useState} from "react";
import {dayIn,elapsed} from "../../lib/workforce/myDayHelpers.mjs";

// Live floor: one-screen board. LOB tiles reorder so alerts come first and pulse; agent lists stay folded until a tile is opened.
const AWAY=new Set(["Break","Lunch","Bathroom"]);
export const floorBucket=r=>r.activity_state==="Needs review"?"alert":r.activity_state!=="Active"?"idle":AWAY.has(r.category)?"away":"active";
const LABELS={alert:"Alerts",active:"Active",away:"Break / Lunch / Bathroom",idle:"No activity"};
const SHORT={alert:"Alerts",active:"Active",away:"Away",idle:"Idle"};
const ORDER=["alert","active","away","idle"];
// Teams hidden from the board (owner request 2026-12-29). Matching ignores case and spaces.
const HIDDEN=new Set(["operations","candocontact"]);
const hidden=l=>HIDDEN.has(String(l||"").toLowerCase().replace(/\s+/g,""));

export default function LiveFloor({ops,profile,onOpen}){
 const [rows,setRows]=useState(null),[error,setError]=useState(""),[tick,setTick]=useState(0),[now,setNow]=useState(Date.now()),[sel,setSel]=useState(null),[flash,setFlash]=useState({});
 const prev=useRef({});
 useEffect(()=>{const t=setInterval(()=>{setTick(n=>n+1);setNow(Date.now());},30000);return()=>clearInterval(t);},[]);
 useEffect(()=>{let live=true;const d=dayIn("America/Costa_Rica");ops.workspace("floor",d,d).then(r=>{if(live){setRows((r.rows||[]).filter(x=>x.employee_id!==profile.employee_id));setError("");}}).catch(()=>{if(live)setError("Couldn't refresh the live floor. It will retry in a moment.");});return()=>{live=false;};},[ops,profile.employee_id,tick]);
 const groups=useMemo(()=>{const g={};for(const r of rows||[]){const k=r.lob||"Unassigned";if(hidden(k))continue;(g[k]||={lob:k,alert:[],active:[],away:[],idle:[]})[floorBucket(r)].push(r);}
  return Object.values(g).map(x=>({...x,total:x.alert.length+x.active.length+x.away.length+x.idle.length,on:x.alert.length+x.active.length+x.away.length})).sort((a,b)=>b.alert.length-a.alert.length||a.lob.localeCompare(b.lob));},[rows]);
 const totals=useMemo(()=>groups.reduce((t,g)=>{for(const k of ORDER)t[k]+=g[k].length;t.total+=g.total;return t;},{alert:0,active:0,away:0,idle:0,total:0}),[groups]);
 useEffect(()=>{const ch={};for(const g of groups){const a=g.alert.length;if(prev.current[g.lob]!==undefined&&prev.current[g.lob]!==a)ch[g.lob]=true;prev.current[g.lob]=a;}
  if(Object.keys(ch).length){setFlash(ch);const t=setTimeout(()=>setFlash({}),3500);return()=>clearTimeout(t);}},[groups]);
 useEffect(()=>{if(!sel)return;const h=e=>{if(e.key==="Escape")setSel(null);};window.addEventListener("keydown",h);return()=>window.removeEventListener("keydown",h);},[sel]);
 if(error&&!rows)return <section className="card mgSecureCard"><p role="alert">{error}</p></section>;
 if(!rows)return <section className="card mgSecureCard"><p role="status">Loading the live floor…</p></section>;
 const cur=sel?groups.find(g=>g.lob===sel):null;
 const alerts=groups.flatMap(g=>g.alert.map(r=>({...r,lob:g.lob})));
 return <div className="lfWrap">
  <div className="lfTop">
   <span className="lfLive" role="status"><i aria-hidden="true"/>LIVE · {new Date(now).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</span>
   <span className="lfStat lf-active"><b>{totals.active}</b> Active</span>
   <span className="lfStat lf-away"><b>{totals.away}</b> Away</span>
   <span className={"lfStat lf-alert"+(totals.alert?" lfPulse":"")}><b>{totals.alert}</b> Alerts</span>
   <span className="lfStat lf-idle"><b>{totals.idle}</b> No activity</span>
   {error&&<span className="lfWarn" role="alert">{error}</span>}
   {onOpen&&<button className="mgSecureLink lfLink" onClick={()=>onOpen("team_time")}>Manage open shifts in Team time</button>}
  </div>
  {alerts.length>0?<div className="lfAlerts" role="alert"><b>Needs review</b>{alerts.slice(0,12).map(r=><button key={r.employee_id} onClick={()=>setSel(r.lob)}>{r.full_name||r.employee_id} <small>{r.lob}</small></button>)}{alerts.length>12&&<span>+{alerts.length-12} more</span>}</div>
   :<div className="lfClear">All clear: no records need review.</div>}
  <div className="lfGrid">{groups.map(g=><button key={g.lob} className={"lfTile"+(g.alert.length?" hasAlert":"")+(flash[g.lob]?" lfFlash":"")} onClick={()=>setSel(g.lob)} aria-label={`${g.lob}: ${g.on} on floor of ${g.total}, ${g.alert.length} alerts. Open the list.`}>
   <span className="lfName">{g.lob}</span>
   <span className="lfBig"><b>{g.on}</b><small>/ {g.total} · {g.active.length} active</small></span>
   <span className="lfBar" aria-hidden="true">{ORDER.map(k=>g[k].length>0&&<i key={k} className={"lf-"+k} style={{flexGrow:g[k].length}}/>)}</span>
   <span className="lfLists">{[["alert",4],["away",3],["idle",3]].map(([k,cap])=>g[k].length>0&&<span key={k} className={"lfRow lf-"+k}><b>{SHORT[k]} {g[k].length}</b>{g[k].slice(0,cap).map(r=><i key={r.employee_id}>{r.full_name||r.employee_id}{k==="away"?` · ${r.category} ${elapsed(r.clock_in,now)}`:""}</i>)}{g[k].length>cap&&<i>+{g[k].length-cap} more</i>}</span>)}</span>
  </button>)}</div>
  {cur&&<div className="lfScrim" onClick={()=>setSel(null)}><aside className="lfDrawer" role="dialog" aria-modal="true" aria-label={cur.lob+" agents"} onClick={e=>e.stopPropagation()}>
   <header><div><h2>{cur.lob}</h2><span>{cur.on} on floor / {cur.total} active</span></div><button className="lfClose" onClick={()=>setSel(null)} aria-label="Close">×</button></header>
   <div className="lfBody">{ORDER.map(k=>cur[k].length>0&&<details key={k} open={k!=="idle"} className={"lfSec lf-"+k}><summary>{LABELS[k]} <b>{cur[k].length}</b></summary>
    <ul>{cur[k].map(r=><li key={r.employee_id}><span>{r.full_name||r.employee_id}</span><small>{k==="idle"?(r.team||""):k==="alert"?"Needs review":`${r.category}${r.sub_status&&r.category!=="Working"?" · "+r.sub_status:""} · ${elapsed(r.clock_in,now)}`}</small></li>)}</ul>
   </details>)}</div>
  </aside></div>}
 </div>;
}
