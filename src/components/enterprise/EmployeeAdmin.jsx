import React,{useCallback,useEffect,useMemo,useState} from "react";
import {toCsv,download} from "../../lib/workforce/csv.mjs";

// Employee administration (V1 "Add / edit employee" + role profiles). Server checks who may grant which role.
const ROLES=["Employee","TL","Manager","Approvals","Reporting","HR","Payroll","Admin","Executive"];
const ROLE_NOTE={Employee:"Own time and time off only",TL:"Team tools: time, time off, schedules",Manager:"Full management tools",Approvals:"Management tools",Reporting:"Management tools",HR:"Management tools + rules",Payroll:"Payroll and reports",Admin:"Everything",Executive:"Live floor only"};
const blank={employee:null,version:null,name:"",email:"",lob:"",team:"",teamLeader:"",country:"",status:"Active",hire:"",role:"Employee"};

export default function EmployeeAdmin({ops,profile}){
 const [data,setData]=useState(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[form,setForm]=useState(null),[q,setQ]=useState(""),[show,setShow]=useState("Active"),[rev,setRev]=useState(0);
 useEffect(()=>{let live=true;ops.employeeList().then(r=>{if(live)setData(r);}).catch(e=>{if(live){setData({rows:[]});setError(e?.detail||"Couldn't load employees.");}});return()=>{live=false;};},[ops,rev]);
 const rows=data?.rows||[];
 const lobs=useMemo(()=>[...new Set(rows.map(r=>r.lob).filter(Boolean))].sort(),[rows]);
 const shown=rows.filter(r=>(show==="All"||r.status===show)&&(!q.trim()||[r.full_name,r.email,r.lob,r.employee_id,r.team_leader].some(v=>String(v||"").toLowerCase().includes(q.trim().toLowerCase()))));
 const set=p=>setForm({...form,...p});
 const save=useCallback(async()=>{if(busy)return;setBusy(true);setError("");setNotice("");try{const r=await ops.employeeSave({eventId:crypto.randomUUID(),...form});setNotice(r.created?`${form.name} was added. To give them a login, ask support to create their account.`:`${form.name} was saved.`);setForm(null);setRev(n=>n+1);}catch(e){setError(e?.detail||"That wasn't confirmed. Refresh and try again.");}finally{setBusy(false);}},[busy,form,ops]);
 const edit=r=>setForm({employee:r.employee_id,version:r.version,name:r.full_name||"",email:r.email||"",lob:r.lob||"",team:r.team||"",teamLeader:r.team_leader||"",country:r.country||"",status:r.status||"Active",hire:r.hire_date||"",role:r.role||"Employee"});
 const exportCsv=()=>download("employees.csv",toCsv([{label:"Employee ID",key:"employee_id"},{label:"Name",key:"full_name"},{label:"Email",key:"email"},{label:"LOB",key:"lob"},{label:"Team",key:"team"},{label:"Team leader",key:"team_leader"},{label:"Country",key:"country"},{label:"Status",key:"status"},{label:"Hire date",key:"hire_date"},{label:"Role",key:"role"}],shown));
 const self=form?.employee&&form.employee===profile.employee_id;
 return <section className="card mgSecureCard mgTeamTime">
  <header><h2>People</h2><div className="mgHeaderButtons"><button onClick={exportCsv} disabled={!shown.length}>Download CSV</button><button className="primary" disabled={busy} onClick={()=>setForm({...blank})}>+ Add employee</button></div></header>
  {form&&<form className="mgEntryForm" onSubmit={e=>{e.preventDefault();save();}}><fieldset disabled={busy}>
   <label>Full name<input required maxLength={120} value={form.name} onChange={e=>set({name:e.target.value})}/></label>
   <label>Work email<input required type="email" value={form.email} onChange={e=>set({email:e.target.value})}/></label>
   <label>Line of business<input list="mgLobs" value={form.lob} onChange={e=>set({lob:e.target.value})}/></label><datalist id="mgLobs">{lobs.map(l=><option key={l} value={l}/>)}</datalist>
   <label>Team<input value={form.team} onChange={e=>set({team:e.target.value})}/></label>
   <label>Team leader<input value={form.teamLeader} onChange={e=>set({teamLeader:e.target.value})}/></label>
   <label>Country<input value={form.country} onChange={e=>set({country:e.target.value})}/></label>
   <label>Hire date<input type="date" value={form.hire} onChange={e=>set({hire:e.target.value})}/></label>
   <label>Role<select value={form.role} disabled={self} onChange={e=>set({role:e.target.value})}>{ROLES.map(r=><option key={r} value={r}>{r}</option>)}</select><small>{ROLE_NOTE[form.role]}</small></label>
   <label>Status<select value={form.status} disabled={self} onChange={e=>set({status:e.target.value})}><option>Active</option><option>Inactive</option></select></label>
  </fieldset>{form.status==="Inactive"&&form.employee&&<p className="helperText">Inactive people can no longer sign in. Their history stays.</p>}
  <div className="mgFormButtons"><button className="primary" disabled={busy}>{form.employee?"Save changes":"Add employee"}</button><button type="button" disabled={busy} onClick={()=>setForm(null)}>Cancel</button></div></form>}
  <div className="mgSecureFilters mgInlineFilters"><label>Search<input value={q} onChange={e=>setQ(e.target.value)} placeholder="Name, email, LOB, ID"/></label><label>Show<select value={show} onChange={e=>setShow(e.target.value)}><option>Active</option><option>Inactive</option><option>All</option></select></label></div>
  {error&&<p role="alert" className="mgSecureError">{error}</p>}{notice&&<p role="status" className="mgSecureNotice">{notice}</p>}
  {data===null?<p className="helperText">Loading…</p>:<div className="tableWrap"><table><thead><tr><th>Name</th><th>Email</th><th>LOB</th><th>Team leader</th><th>Role</th><th>Login</th><th>Status</th><th></th></tr></thead><tbody>
   {shown.map(r=><tr key={r.employee_id}><td><strong>{r.full_name}</strong><br/><small>{r.employee_id}</small></td><td>{r.email}</td><td>{r.lob||"—"}</td><td>{r.team_leader||"—"}</td><td>{r.role}</td><td>{r.has_login?"Yes":"No"}</td><td>{r.status}</td><td><button disabled={busy} onClick={()=>edit(r)}>Edit</button></td></tr>)}
  </tbody></table></div>}
  <p className="helperText">{shown.length} of {rows.length} people.</p>
 </section>;
}
