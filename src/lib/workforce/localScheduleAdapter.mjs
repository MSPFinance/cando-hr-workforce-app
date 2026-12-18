const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

const validTime = value =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(
    String(value ?? "").trim()
  );

function parseRange(value) {
  const parts = String(value ?? "")
    .split(/\s*[-–]\s*/);

  if (
    parts.length !== 2 ||
    !parts.every(validTime)
  ) {
    return ["", ""];
  }

  return parts;
}

export function adaptLocalSchedules(rows) {
  const seen = new Set();

  return rows.flatMap(row => {
    const employeeId = String(row.employee_id ?? "");

    // Restrict this adapter to our synthetic fixtures.
    if (!/^TEST-00[1-9]$|^TEST-010$/.test(employeeId)) {
      return [];
    }

    if (seen.has(employeeId)) {
      throw new Error("Duplicate local employee schedule");
    }

    seen.add(employeeId);

    const start = row.shift_start || row.start_time;
    const end = row.shift_end || row.end_time;

    if (
      !validTime(start) ||
      !validTime(end) ||
      start === end
    ) {
      throw new Error("Invalid local shift");
    }

    const offDays = String(row.off_days ?? "")
      .split(",")
      .map(value => value.trim().toLowerCase());

    if (offDays.some(day =>
      !DAYS.some(d => d.toLowerCase() === day)
    )) {
      throw new Error("Invalid local off-day configuration");
    }

    const first = parseRange(row.first_break);
    const second = parseRange(row.second_break);
    const lunch = parseRange(row.lunch);

    return DAYS.map(day => {
      const isScheduled =
        !offDays.includes(day.toLowerCase());

      return {
        id: `${row.id}-${day}`,
        employee_id: employeeId,
        day_name: day,
        is_scheduled: isScheduled,
        shift_start: isScheduled ? start : "",
        shift_end: isScheduled ? end : "",
        first_break_start: isScheduled
          ? row.break_start || first[0]
          : "",
        first_break_end: isScheduled
          ? row.break_end || first[1]
          : "",
        second_break_start: isScheduled
          ? row.second_break_start || second[0]
          : "",
        second_break_end: isScheduled
          ? row.second_break_end || second[1]
          : "",
        lunch_start: isScheduled
          ? row.lunch_start || lunch[0]
          : "",
        lunch_end: isScheduled
          ? row.lunch_end || lunch[1]
          : "",
        expected_productive_hours:
          row.expected_productive_hours,
        off_days: row.off_days,
        effective_from: "2026-12-01",
        effective_to: "2026-12-31",
        source: "Local synthetic schedule",
        source_time_basis: "employee_local"
      };
    });
  });
}
