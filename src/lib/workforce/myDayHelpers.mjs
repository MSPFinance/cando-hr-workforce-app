// Pure helpers for the one-page home (testable without React).
const ZONES={"costa rica":"America/Costa_Rica",cr:"America/Costa_Rica",mexico:"America/Mexico_City",mx:"America/Mexico_City",canada:"America/Toronto",ca:"America/Toronto"};
export const zoneFor=country=>ZONES[String(country||"").trim().toLowerCase()]||Intl.DateTimeFormat().resolvedOptions().timeZone;
export const dayIn=(zone,d=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
export const timeIn=(zone,iso)=>{if(!iso)return "—";const d=new Date(iso);return Number.isNaN(d.getTime())?String(iso):new Intl.DateTimeFormat("en-US",{timeZone:zone,hour:"2-digit",minute:"2-digit",hour12:false}).format(d);};
export const elapsed=(iso,now=Date.now())=>{const t=Date.parse(iso||"");if(!Number.isFinite(t)||now<t)return "00:00";const m=Math.floor((now-t)/60000);return String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");};
export const inclusiveDays=(start,end)=>{const a=Date.parse(start),b=Date.parse(end);return Number.isFinite(a)&&Number.isFinite(b)&&b>=a?Math.round((b-a)/86400000)+1:0;};
