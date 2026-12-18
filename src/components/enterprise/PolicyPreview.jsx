import {useState} from "react";
import {draftScores} from "../../lib/workforce/reviewPreview.mjs";
import {proposedWorkforcePolicy} from "../../lib/workforce/policyVersions.mjs";

const scenarios=[
 {label:"Full planned PTO",worked:0,leave:480,type:"PTO - Planned",approved:true},
 {label:"6h worked + 2h planned VTO",worked:360,leave:120,type:"VTO - Planned",approved:true},
 {label:"6h worked + 2h unplanned VTO",worked:360,leave:120,type:"VTO - Unplanned",approved:true},
 {label:"15 minutes late",worked:465,leave:0},
 {label:"Complete scheduled working time",worked:480,leave:0}
];
const pct=value=>value==null?"N/A":value+"%";
const names={
 UNPLANNED_VTO_ATTENDANCE_CONFIRMATION:"Unplanned VTO attendance treatment",
 SICK_LEAVE_CERTIFICATION:"Sick leave certification",
 SCHEDULED_CERTIFIED_SICK_LEAVE:"Scheduled certified sick leave",
 BIRTHDAY_ATTENDANCE_TREATMENT:"Birthday leave",
 BATHROOM_THRESHOLD_SCOPE:"Bathroom time threshold",
 OUTAGE_COUNTRY_RULES:"Country-specific outages",
 MEETING_APPROVAL_ROUTING:"Meeting approval routing",
 HOLIDAY_COUNTRY_RULES:"Country holiday rules",
 POLICY_EFFECTIVE_DATE:"Effective date",
 FINAL_MANAGEMENT_APPROVAL:"Final management approval"
};
export default function PolicyPreview(){
 const [selected,setSelected]=useState(2);
 const example=scenarios[selected];
 const result=draftScores({scheduled:480,...example});
 return <section className="card mgDraftPolicy">
  <h2>Attendance &amp; adherence — policy demonstration</h2>
  <p role="note">Draft scenarios only. No employee scores, Payroll values or policy activation are changed.</p>
  <label>Illustrative eight-hour working day
   <select value={selected} onChange={e=>setSelected(Number(e.target.value))}>
    {scenarios.map((s,i)=><option key={s.label} value={i}>{s.label}</option>)}
   </select>
  </label>
  <div className="mgPayrollMetrics">
   <div className="mgPayrollMetric"><span>Recorded working time</span><strong>{example.worked/60}h</strong></div>
   <div className="mgPayrollMetric"><span>Approved leave</span><strong>{example.leave/60}h</strong></div>
   <div className="mgPayrollMetric"><span>Attendance (draft)</span><strong>{pct(result?.attendance)}</strong></div>
   <div className="mgPayrollMetric"><span>Adherence (draft)</span><strong>{pct(result?.adherence)}</strong></div>
  </div>
  <div className="mgPayrollTable"><table><thead><tr><th>Scenario</th><th>Attendance</th><th>Adherence</th></tr></thead><tbody>
   {scenarios.map(s=>{const scores=draftScores({scheduled:480,...s});return <tr key={s.label}><td>{s.label}</td><td>{pct(scores?.attendance)}</td><td>{pct(scores?.adherence)}</td></tr>;})}
  </tbody></table></div>
  <details><summary>Decisions required before official activation ({proposedWorkforcePolicy.pendingDecisions.length})</summary>
   <ul>{proposedWorkforcePolicy.pendingDecisions.map(d=><li key={d}>{names[d]||d}</li>)}</ul>
  </details>
 </section>;
}
