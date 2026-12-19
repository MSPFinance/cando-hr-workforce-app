import React from "react";

// Shared month grid (Monday first). The parent supplies what to show in each day.
const pad=n=>String(n).padStart(2,"0");
export const monthOf=day=>day.slice(0,7);
export const shiftMonth=(ym,n)=>{const [y,m]=ym.split("-").map(Number);const d=new Date(Date.UTC(y,m-1+n,1));return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}`;};
export function monthDays(ym){const [y,m]=ym.split("-").map(Number);const first=new Date(Date.UTC(y,m-1,1));const lead=(first.getUTCDay()+6)%7;const start=new Date(Date.UTC(y,m-1,1-lead));return Array.from({length:42},(_,i)=>{const d=new Date(start.getTime()+i*86400000);return d.toISOString().slice(0,10);});}
const title=ym=>new Date(ym+"-01T12:00:00Z").toLocaleDateString(undefined,{month:"long",year:"numeric",timeZone:"UTC"});

export default function MonthCalendar({month,onMonth,today,renderDay,onDay,selected}){
 const days=monthDays(month);
 return <div className="mgMonth">
  <div className="mgMonthBar"><button onClick={()=>onMonth(shiftMonth(month,-1))}>← Previous</button><strong>{title(month)}</strong><span><button onClick={()=>onMonth(today.slice(0,7))}>Today</button><button onClick={()=>onMonth(shiftMonth(month,1))}>Next →</button></span></div>
  <div className="mgMonthGrid" role="grid">
   {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d=><div key={d} className="mgMonthHead">{d}</div>)}
   {days.map(d=><button type="button" key={d} className={"mgMonthCell"+(d.slice(0,7)!==month?" mgOther":"")+(d===today?" mgToday":"")+(d===selected?" mgSelected":"")} onClick={()=>onDay(d)}><span className="mgDayNum">{Number(d.slice(8))}</span>{renderDay(d)}</button>)}
  </div>
 </div>;
}
