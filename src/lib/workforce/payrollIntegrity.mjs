const PTO_TYPES = new Set([
  "pto",
  "pto - planned",
  "pto - unplanned"
]);

export function detectPtoConflict({
  approvedLeaveType,
  scheduledMinutes,
  loggedMinutes,
  approvedOvertimeMinutes = 0
}) {
  const type = String(approvedLeaveType ?? "")
    .trim()
    .toLowerCase();

  if (!PTO_TYPES.has(type)) return [];

  const conflicts = [];

  if (
    hasPtoWorkOverlap(loggedMinutes, approvedOvertimeMinutes)
  ) {
    conflicts.push("PTO_WORK_OVERLAP");
  }

  if (Number(scheduledMinutes) <= 0) {
    conflicts.push("PTO_WITHOUT_SCHEDULE");
  }

  return conflicts;
}

// Full-day PTO must not coexist with recorded presence or approved overtime.
// Preserve the source record for review; only suppress provisional credit.
export function hasPtoWorkOverlap(loggedMinutes, approvedOvertimeMinutes = 0) {
  return Number(loggedMinutes) > 0 || Number(approvedOvertimeMinutes) > 0;
}
