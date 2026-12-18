import React, { useState } from "react";
import PolicyPreview from "./PolicyPreview.jsx";

export default function ReadOnlyUAT() {
  const [token, setToken] = useState("");
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(null);
  async function load(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setData(null); setError(""); setElapsed(null);
    const start = performance.now();
    try {
      const response = await fetch("/api/uat-dashboard", {
        method: "GET", headers: { Authorization: "Bearer " + token },
        cache: "no-store", credentials: "omit", redirect: "error",
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error(response.status === 401 ? "Access denied." : "Read-only source unavailable.");
      const payload = await response.json();
      if (payload.mode !== "production-read-only" ||
          !["employees","time_logs_14d","requests_pending"].every(k => Number.isSafeInteger(payload[k]) && payload[k]>=0)) {
        throw new Error("Invalid read-only response.");
      }
      setData(payload); setElapsed(Math.round(performance.now()-start));
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <main style={{maxWidth:1100,margin:"32px auto",padding:24,fontFamily:"system-ui"}}>
    <p style={{fontWeight:700,letterSpacing:1}}>MAGNEMITE / ENTERPRISE UAT</p>
    <h1>Production read-only dashboard</h1>
    <p role="status" style={{padding:16,border:"1px solid #b7791f",borderRadius:8}}>TESTING ONLY — no employee, payroll, time-log or leave writes. No production notifications or synchronization.</p>
    <form onSubmit={load} style={{display:"flex",gap:12,flexWrap:"wrap",alignItems:"end"}}>
      <label>Authorized tester access token<br/><input type="password" value={token} onChange={e=>{setToken(e.target.value);setData(null);setError("");}} autoComplete="off" required disabled={busy}/></label>
      <button disabled={busy || !token}>{busy?"Loading…":"Load / refresh live metrics"}</button>
      <button type="button" disabled={busy} onClick={()=>{setToken("");setData(null);setError("");setElapsed(null);}}>Clear session</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {data && <section aria-label="Live aggregate dashboard">
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:16,margin:"24px 0"}}>
      {[["Active employee profiles",data.employees],["Time logs — 14 days",data.time_logs_14d],["Pending requests",data.requests_pending]].map(([label,value])=><article key={label} style={{border:"1px solid #8885",borderRadius:12,padding:20}}><p>{label}</p><strong style={{fontSize:32}}>{value.toLocaleString()}</strong></article>)}
      </div>
      <p>Source timestamp: {data.as_of} · Request duration: {elapsed} ms (not a V1/V2 benchmark).</p>
      <p>Calendar basis: Costa Rica. Counts are descriptive, not payroll totals or certified attendance scores.</p>
    </section>}
    <hr/><PolicyPreview/>
    <p>Policy scenarios are illustrative only. Actual transactions remain in isolated certification.</p>
  </main>;
}
