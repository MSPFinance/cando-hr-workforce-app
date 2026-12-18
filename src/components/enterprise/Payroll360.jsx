import {draftDailyPreview} from "../../lib/workforce/draftDailyPreview.mjs";
import { summarizePayBasis } from "../../lib/workforce/confirmedPayBasis.mjs";
import { productivePeriod } from "../../lib/workforce/leaveDisplay.mjs";
import { useState } from "react";

const hours = value =>
  Number.isFinite(value) ? `${value.toFixed(2)}h` : "—";

export default function Payroll360({ employee }) {
  const [view, setView] = useState("overview");
  const [selectedDate, setSelectedDate] = useState("");

  const days = employee.dailyRows || [];
  const basis = productivePeriod(days);
  const confirmed = summarizePayBasis(days);
  const unconfirmedPto = basis.ptoDiscrepancies.filter(date => !days.some(d => d.date === date && d.confirmedPayBasis));

  const leaveEvidence = employee.leaveEvidence || [];

  const [leaveStatus, setLeaveStatus] = useState("all");

  const filteredLeaveEvidence = leaveEvidence.filter(
    request =>
      leaveStatus === "all" ||
      request.status.toLowerCase() === leaveStatus
  );


  // ENTERPRISE_LEAVE_METADATA_V2

  const duration = request => {
    const type = String(request.type || "").toLowerCase();
    const h = request.requestedHours;
    const d = request.requestedDays;

    if (type.startsWith("pto")) {
      if (d !== null && d > 0) {
        return `${d} day(s)`;
      }

      return "Full-day duration needs review";
    }

    if (type.startsWith("vto")) {
      if (d !== null && d >= 1 && Number.isInteger(d)) {
        return `${d} day(s)`;
      }

      if (h !== null && h > 0) {
        return hours(h);
      }
    }

    if (d !== null && d > 0) {
      return `${d} day(s)`;
    }

    if (h !== null && h > 0) {
      return hours(h);
    }

    return "Not recorded";
  };

  const evidenceDate = value => {
    if (!value) return "Not recorded";

    const recorded = value.replace("T", " ");

    const hasTimezone =
      /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);

    return hasTimezone
      ? recorded
      : `${recorded} (TZ not recorded)`;
  };


  const exceptions = days.filter(day =>
    (day.reviewReasons || []).length > 0
  );

  const leaveDays = days.filter(day =>
    day.leaveType || day.leaveHours > 0
  );

  const selectedDays = selectedDate
    ? days.filter(day => day.date === selectedDate)
    : days;

  const metrics = [
    ["Scheduled shift hours", employee.scheduledHours],
    ["Recorded hours", employee.loggedHours],
    ["Hours payable", employee.totalPayableHours],
    ["PTO", employee.ptoHours],
    ["VTO", employee.vtoHours],
    ["Sick", employee.sickHours],
    ["Approved OT", employee.approvedOvertimeHours],
    ["Hours requiring review", employee.missingHours]
  ];

  const views = [
    ["overview", "Overview"],
    ["daily", "Daily reconciliation"],
    ["leave", "Leave breakdown"],
    ["productive", "Productive time"],
    ["evidence", "Time records"],
    ["schedule", "Schedules"],
    ["policy", "Policy preview"],
    ["exceptions", `Exceptions (${exceptions.length})`]
  ];

  return (
    <div className="mgPayroll360">
      <div className="mgPayrollStatus">
        <strong>Employee reconciliation</strong>
        <span>{employee.status || "Not available"}</span>
      </div>

      <div className="mgPayrollMetrics">
        {metrics.map(([label, value]) => (
          <div className="mgPayrollMetric" key={label}>
            <span>{label}</span>
            <strong>{hours(value)}</strong>
          </div>
        ))}
      </div>

      <div
        className="mgPayrollTabs"
        role="group"
        aria-label="Payroll detail views"
      >
        {views.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            className={view === key ? "selected" : ""}
            onClick={() => setView(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "overview" && (
        <div className="mgPayrollPanel">
          <h3>Period summary</h3>

          <div className="mgPayrollOverviewGrid">
            <div>
              <span>Scheduled days</span>
              <strong>{employee.scheduledDays ?? "—"}</strong>
            </div>
            <div>
              <span>Days with logs</span>
              <strong>{employee.loggedDays ?? "—"}</strong>
            </div>
            <div>
              <span>Days with leave</span>
              <strong>{leaveDays.length}</strong>
            </div>
            <div>
              <span>Days requiring review</span>
              <strong>{exceptions.length}</strong>
            </div>
          </div>

          <h3>Schedule summary</h3>
          <div className="mgPayrollOverviewGrid">
            <div><span>Shift hours checked</span><strong>{hours(basis.grossHours)}</strong></div>
            <div><span>Breaks and lunch</span><strong>{hours(basis.grossHours - basis.expectedHours)}</strong></div>
            <div><span>Expected working hours</span><strong>{hours(basis.expectedHours)}</strong></div>
            <div><span>Schedules checked</span><strong>{basis.verifiedDays} / {basis.scheduledDays}</strong></div>
          </div>
          {basis.verifiedDays !== basis.scheduledDays && <p role="alert">Some schedules need checking. Totals above include checked schedules only.</p>}
          {confirmed.confirmedDays > 0 && <>
            <div className="mgPayrollOverviewGrid">
              <div><span>Expected paid hours</span><strong>{hours(confirmed.expectedPayableHours)}</strong></div>
              <div><span>Paid breaks and lunch</span><strong>{hours(confirmed.paidRestHours)}</strong></div>
              <div><span>Pay schedule confirmed</span><strong>{confirmed.confirmedDays} / {confirmed.scheduledDays}</strong></div>
            </div>
            <p className="mgPayrollNote">Test schedule: breaks and lunch are paid. Recorded pay still depends on time records and approved leave.</p>
          </>}
          {confirmed.ptoMismatch.length > 0 && <p role="alert">Check PTO against expected paid hours: {confirmed.ptoMismatch.join(", ")}.</p>}
          {unconfirmedPto.length > 0 && <p role="alert">Confirm the pay schedule for PTO on {unconfirmedPto.join(", ")}.</p>}
          {confirmed.recordReview.length > 0 && <p role="alert">Working time is covered, but paid time records need checking: {confirmed.recordReview.join(", ")}.</p>}
          <details className="mgPayrollNote">
            <summary>How these hours are calculated</summary>
            <p>Working hours exclude breaks and lunch. Expected paid hours include them where the pay schedule confirms they are paid. Unconfirmed schedules keep their existing calculations.</p>
          </details>
          <h3>Items to review</h3>

          {(employee.reviewReasons || []).length ? (
            <ul>
              {employee.reviewReasons.map(reason => (
                <li key={reason}>{reason === "Missing scheduled time" ? "Missing scheduled time — check time logs and leave." : reason}</li>
              ))}
            </ul>
          ) : (
            <p>No issues flagged in this summary.</p>
          )}

          <p className="mgPayrollNote">
            Check time records and approved leave before finalizing payroll.
          </p>
        </div>
      )}

      {view === "daily" && (
        <div className="mgPayrollPanel">
          <label>
            Review date
            <select
              value={selectedDate}
              onChange={event =>
                setSelectedDate(event.target.value)
              }
            >
              <option value="">Entire period</option>
              {days.map(day => (
                <option key={day.date} value={day.date}>
                  {day.date}
                </option>
              ))}
            </select>
          </label>

          <div className="mgPayrollTable">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Schedule</th>
                  <th>Logged</th>
                  <th>Payable</th>
                  <th>Leave</th>
                  <th>Missing</th>
                  <th>Approved OT</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {selectedDays.map(day => (
                  <tr key={day.date}>
                    <td>{day.date}</td>
                    <td>{day.schedule}</td>
                    <td>{hours(day.loggedHours)}</td>
                    <td>{hours(day.payableHours)}</td>
                    <td>
                      {day.leaveType || "—"}
                      {day.leaveType && (
                        <small>{hours(day.leaveHours)}</small>
                      )}
                    </td>
                    <td>{hours(day.missingHours)}</td>
                    <td>{hours(day.approvedOvertimeHours)}</td>
                    <td>{day.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === "leave" && (
        <div className="mgPayrollPanel">
          <h3>Leave included in reconciliation</h3>

          {!leaveDays.length && (
            <p>No leave credits recorded for this period.</p>
          )}

          {leaveDays.map(day => (
            <div className="mgPayrollRecord" key={day.date}>
              <div>
                <strong>{day.leaveType || "Leave credit"}</strong>
                <span>{day.date}</span>
              </div>
              <strong>{hours(day.leaveHours)}</strong>
              <span>{day.status}</span>
            </div>
          ))}

          <p className="mgPayrollNote">
            These are calculated payroll leave credits,
            not the complete request approval history.
          </p>
          {/* ENTERPRISE_LEAVE_APPROVAL_VIEW_V1 */}

          <hr />

          <h3>Original leave requests</h3>

          <div className="mgPayrollOverviewGrid">
            {["Approved", "Pending", "Denied", "Cancelled"]
              .map(status => (
                <div key={status}>
                  <span>{status}</span>
                  <strong>
                    {leaveEvidence.filter(
                      request =>
                        request.status.toLowerCase() ===
                        status.toLowerCase()
                    ).length}
                  </strong>
                </div>
              ))}
          </div>

          <label>
            Request status
            <select
              value={leaveStatus}
              onChange={event =>
                setLeaveStatus(event.target.value)
              }
            >
              <option value="all">All statuses</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending</option>
              <option value="denied">Denied</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>

          <div className="mgPayrollTable">
            <table>
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Leave dates</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Decision recorded</th>
                  <th>Approver</th>
                </tr>
              </thead>

              <tbody>
                {filteredLeaveEvidence.map(
                  (request, index) => (
                    <tr key={`${request.requestId}-${index}`}>
                      <td>
                        <strong>{request.type}</strong>
                        <small>
                          {request.requestId || "ID unavailable"}
                        </small>
                      </td>

                      <td>
                        {request.startDate}
                        {request.endDate !== request.startDate
                          ? ` — ${request.endDate}`
                          : ""}
                        {request.partialPeriod && (
                          <small>Cross-period request</small>
                        )}
                      </td>

                      <td>{duration(request)}</td>
                      <td>{request.status}</td>

                      <td>
                        {evidenceDate(request.requestedAt)}
                      </td>

                      <td>
                        {evidenceDate(request.approvedAt)}
                      </td>

                      <td>
                        {request.approvedBy || "Not recorded"}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>

          {!filteredLeaveEvidence.length && (
            <p>
              No matching leave requests in the
              currently loaded records.
            </p>
          )}

          <p className="mgPayrollNote">
            Request durations represent original records,
            not additional payroll credits.
            Cross-period requests show their complete
            requested duration. Approval metadata reflects
            the current stored record and is not a
            certified historical approval trail.
          </p>

        </div>
      )}


      {/* ENTERPRISE_PRODUCTIVE_VIEW_V1 */}

      {view === "productive" && (
        <div className="mgPayrollPanel">
          <h3>Scheduled productive time</h3>

          <p className="mgPayrollNote">
            Preliminary working-time coverage.
            This is not an official Attendance,
            Adherence or payable-hours calculation.
            Approved leave is not deducted from
            these coverage figures.
          </p>

          <div className="mgPayrollTable">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Gross shift</th>
                  <th>Breaks / lunch</th>
                  <th>Expected work</th>
                  <th>Work covered</th>
                  <th>Uncovered</th>
                </tr>
              </thead>
              <tbody>
                {days.map(day => {
                  const p = day.productiveTime;

                  return (
                    <tr key={day.date}>
                      <td>{day.date}</td>
                      {p ? (
                        <>
                          <td>{hours(p.grossMinutes / 60)}</td>
                          <td>{hours(
                            p.scheduledNonproductiveMinutes / 60
                          )}</td>
                          <td>{hours(
                            p.expectedProductiveMinutes / 60
                          )}</td>
                          <td>{hours(
                            p.productiveCoverageMinutes / 60
                          )}</td>
                          <td>{hours(
                            p.uncoveredProductiveMinutes / 60
                          )}</td>
                        </>
                      ) : (
                        <td colSpan={5}>
                          {day.isOffDay
                            ? "Off day"
                            : day.productiveTimeIssue ||
                              "Verified schedule unavailable"}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === "evidence" && (
        <div className="mgPayrollPanel">
          <h3>Time records supporting reconciliation</h3>

          <label>
            Review date
            <select
              value={selectedDate}
              onChange={event =>
                setSelectedDate(event.target.value)
              }
            >
              <option value="">Entire period</option>
              {days.map(day => (
                <option key={day.date} value={day.date}>
                  {day.date}
                </option>
              ))}
            </select>
          </label>

          <div className="mgPayrollTable">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Activity</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Duration</th>
                  <th>Approval</th>
                  <th>Payable status</th>
                </tr>
              </thead>
              <tbody>
                {selectedDays.flatMap(day =>
                  (day.payrollEvidence || []).map(
                    (record, index) => (
                      <tr key={`${day.date}-${index}`}>
                        <td>{day.date}</td>
                        <td>{record.category || "—"}</td>
                        <td>{record.start}</td>
                        <td>
                          {record.end}
                          {record.isOpen ? " (open)" : ""}
                        </td>
                        <td>{hours(
                          record.durationMinutes / 60
                        )}</td>
                        <td>{record.approvalStatus || "—"}</td>
                        <td>{record.payableStatus || "—"}</td>
                      </tr>
                    )
                  )
                )}
              </tbody>
            </table>
          </div>

          <p className="mgPayrollNote">
            Read-only evidence from the current payroll
            calculation. Records without usable intervals
            may be excluded. Overlapping records must not
            be summed as independent payable hours.
          </p>
        </div>
      )}

      {view === "schedule" && (
        <div className="mgPayrollPanel">
          <h3>Daily schedules used by Payroll</h3>

          <div className="mgPayrollTable">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Day</th>
                  <th>Schedule</th>
                  <th>Scheduled hours</th>
                  <th>Outside schedule</th>
                </tr>
              </thead>
              <tbody>
                {days.map(day => (
                  <tr key={day.date}>
                    <td>{day.date}</td>
                    <td>{day.dayName}</td>
                    <td>{day.schedule}</td>
                    <td>{hours(day.scheduledHours)}</td>
                    <td>{hours(day.outsideScheduleHours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === "policy" && (
        <div className="mgPayrollPanel">
          <h3>Attendance and adherence preview</h3>
          <p className="mgPayrollNote">Draft policy — not an employee score or pay calculation. Only verified, completed local test schedules are included.</p>
          <div className="mgPayrollTable"><table><thead><tr><th>Date</th><th>Attendance (draft)</th><th>Adherence (draft)</th><th>Review note</th></tr></thead><tbody>{days.map(day=>{const r=draftDailyPreview(day,leaveEvidence);return <tr key={day.date}><td>{day.date}</td><td>{r.attendance==null?"—":`${r.attendance}%`}</td><td>{r.adherence==null?"—":`${r.adherence}%`}</td><td>{r.reason}</td></tr>;})}</tbody></table></div>
        </div>
      )}

      {view === "exceptions" && (
        <div className="mgPayrollPanel">
          <h3>Recorded daily discrepancies</h3>

          {!exceptions.length && (
            <p>No daily review reasons recorded.</p>
          )}

          {exceptions.map(day => (
            <div
              className="mgPayrollException"
              key={day.date}
            >
              <strong>{day.date} · {day.status}</strong>
              <ul>
                {day.reviewReasons.map(reason => (
                  <li key={reason}>{reason === "Missing scheduled time" ? "Missing scheduled time — check time logs and leave." : reason}</li>
                ))}
              </ul>
              <small>
                Missing: {hours(day.missingHours)}
                {" · "}
                Outside schedule: {hours(day.outsideScheduleHours)}
              </small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
