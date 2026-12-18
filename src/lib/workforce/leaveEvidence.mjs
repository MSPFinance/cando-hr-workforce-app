// ENTERPRISE_LEAVE_METADATA_V2
const leaveTypes = new Set([
  "pto",
  "pto - planned",
  "pto - unplanned",
  "vto",
  "vto - planned",
  "vto - unplanned",
  "sick",
  "sick leave",
  "sick leave with certificate",
  "scheduled sick leave with certificate",
  "paid leave",
  "unpaid leave",
  "prize leave",
  "birthday leave",
  "day off due to swap"
]);

const clean = value =>
  String(value ?? "").trim();

const dateOnly = value => {
  const date = clean(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? date
    : "";
};

function quantity(value) {
  if (value == null || clean(value) === "") {
    return null;
  }

  const result = Number(value);

  return Number.isFinite(result) && result >= 0
    ? result
    : null;
}

export function buildLeaveEvidence({
  requests = [],
  employeeIds = [],
  startDate,
  endDate
}) {
  const ids = new Set(
    employeeIds.map(clean).filter(Boolean)
  );

  if (!ids.size) return [];

  const start = dateOnly(startDate);
  const end = dateOnly(endDate);

  if (!start || !end || start > end) return [];

  return requests.flatMap(request => {
    const employeeId = clean(
      request.employee_id ||
      request.Employee_ID
    );

    if (!ids.has(employeeId)) return [];

    const type = clean(
      request.type ||
      request.request_type ||
      request.Request_Type
    );

    if (!leaveTypes.has(type.toLowerCase())) {
      return [];
    }

    const from = dateOnly(
      request.start_date || request.Start_Date
    );

    const to = dateOnly(
      request.end_date ||
      request.End_Date ||
      from
    );

    if (
      !from ||
      !to ||
      from > to ||
      from > end ||
      to < start
    ) {
      return [];
    }

    const status = clean(
      request.status ||
      request.approval_status ||
      request.Status
    ) || "Unknown";

    return [{
      requestId: clean(
        request.app_request_id || request.id
      ),
      type: type.toLowerCase() === "sick"
        ? "Sick Leave"
        : type,
      status,
      startDate: from,
      endDate: to,
      requestedHours: quantity(
        request.requested_hours
      ),
      requestedDays: quantity(
        request.requested_days
      ),
      requestedAt: clean(
        request.submitted_at ||
        request.requested_at ||
        request.created_at
      ),
      approvedAt: clean(request.approved_at),
      approvedBy: clean(request.approved_by),
      partialPeriod:
        from < start || to > end
    }];
  }).sort((a, b) =>
    a.startDate.localeCompare(b.startDate) ||
    a.requestId.localeCompare(b.requestId)
  );
}
