// Magnemite V1 production payroll calculation parity port.
// From MSPFinance/cando-hr-workforce-app at 61d0b9c7e583c61964c1a20e0ac7984acea2a226.
// This module is pure: data is provided by the caller; no access or database mutations.
// The historical V1 calculation is preserved for certification, not silently replaced.
const APP_TIME_ZONE="America/Costa_Rica";
const countryHolidaySeed=[];
// Attendance-policy calculations are separate from payroll payable-hour rules.
// Treat only approved Planned PTO/VTO, Sick Leave and Prize Leave as excused.
const EXCUSED_LOG_CATEGORIES = new Set([
  "pto - planned",
  "vto - planned",
  "sick leave",
  "sick leave - early leave",
  "prize - early leave",
]);

const FULL_DAY_EXCUSED_REQUESTS = new Set([
  "pto - planned",
  "vto - planned",
  "sick leave",
]);

const normalize = (value) => String(value || "").trim().toLowerCase();

export function isApprovedExcusedAttendanceLog(category, approvalStatus) {
  return EXCUSED_LOG_CATEGORIES.has(normalize(category)) &&
    ["approved", "approve"].includes(normalize(approvalStatus));
}

export function hasApprovedFullDayAttendanceRequest(
  requests,
  employeeIds,
  activityDate,
  scheduledMinutes,
  coversDate
) {
  if (scheduledMinutes <= 0) return false;
  const ids = new Set(employeeIds.map((id) => String(id || "").trim()).filter(Boolean));
  return requests.some((request) => {
    const employeeId = String(request.employee_id || request.Employee_ID || "").trim();
    const type = normalize(request.type || request.request_type || request.Request_Type);
    const status = normalize(request.status || request.approval_status || request.Status);
    if (!ids.has(employeeId) || status !== "approved" ||
        !FULL_DAY_EXCUSED_REQUESTS.has(type) ||
        !coversDate(request, activityDate)) return false;

    // Do not assume that a request explicitly made for fewer hours
    // than the shift should excuse the entire day. Partial requests
    // require their approved time-log intervals for exact coverage.
    const totalHours = Number(request.requested_hours);
    const requestedDays = Number(request.requested_days);
    if (Number.isFinite(totalHours) && totalHours > 0) {
      const hoursPerDay = requestedDays > 0 ? totalHours / requestedDays : totalHours;
      return hoursPerDay * 60 >= scheduledMinutes - 0.5;
    }
    return true;
  });
}

function mergeIntervals(intervals) {
  const sorted = intervals
    .filter((i) => i && Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .map((i) => ({ start: i.start, end: i.end }))
    .sort((a, b) => a.start - b.start);
  const merged = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push(interval);
    }
  }
  return merged;
}

const minutes = (intervals) =>
  intervals.reduce((sum, range) => sum + range.end - range.start, 0);

export function calculateExcusedAttendance({
  scheduleRange,
  attendanceIntervals = [],
  excusedIntervals = [],
  fullDayExcused = false,
}) {
  if (!scheduleRange ||
      !Number.isFinite(scheduleRange.start) ||
      !Number.isFinite(scheduleRange.end) ||
      scheduleRange.end <= scheduleRange.start) {
    return {
      scheduledMinutes: 0, attendedMinutes: 0,
      excusedUncoveredMinutes: 0, eligibleMinutes: 0,
      attendancePercent: 0, fullyExcused: false,
    };
  }
  const scheduledMinutes = scheduleRange.end - scheduleRange.start;
  const clip = (intervals) => mergeIntervals(intervals.map((interval) => ({
    start: Math.max(scheduleRange.start, interval.start),
    end: Math.min(scheduleRange.end, interval.end),
  })));
  const attended = clip(attendanceIntervals);
  const excused = fullDayExcused ? [scheduleRange] : clip(excusedIntervals);
  const attendedMinutes = minutes(attended);
  // Only excused minutes that were not already covered by presence
  // reduce the denominator. This prevents overlapping/double credit.
  const coveredOrExcusedMinutes = minutes(mergeIntervals([...attended, ...excused]));
  const excusedUncoveredMinutes = Math.max(0, coveredOrExcusedMinutes - attendedMinutes);
  const eligibleMinutes = Math.max(0, scheduledMinutes - excusedUncoveredMinutes);
  const attendancePercent = eligibleMinutes > 0
    ? Math.min(100, Math.max(0, attendedMinutes / eligibleMinutes * 100))
    : 100;
  return {
    scheduledMinutes, attendedMinutes, excusedUncoveredMinutes,
    eligibleMinutes, attendancePercent, fullyExcused: eligibleMinutes === 0,
  };
}

function getEmployeeDateKey(employee, date = new Date()) {
  const employeeTimeZone = getEmployeeTimeZone(employee);

  return new Intl.DateTimeFormat("en-CA", {
    timeZone: employeeTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}


function getEmployeeTimeKey(employee, date = new Date()) {
  const employeeTimeZone = getEmployeeTimeZone(employee);

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: employeeTimeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}


function getEmployeeTimeZone(employee) {
  const explicitZone =
    employee?.time_zone ||
    employee?.timezone ||
    employee?.Time_Zone;

  if (explicitZone) {
    return String(explicitZone).trim();
  }

  const country = String(
    employee?.country ||
    employee?.team ||
    ""
  )
    .trim()
    .toUpperCase();

  const countryTimeZones = {
    CR: "America/Costa_Rica",
    "COSTA RICA": "America/Costa_Rica",

    MX: "America/Mexico_City",
    MEXICO: "America/Mexico_City",
    MÉXICO: "America/Mexico_City",

    CAN: "America/Toronto",
    CA: "America/Toronto",
    CANADA: "America/Toronto",

    US: "America/New_York",
    USA: "America/New_York",
    "UNITED STATES": "America/New_York",

    PH: "Asia/Manila",
    PHILIPPINES: "Asia/Manila",
  };

  return countryTimeZones[country] || SCHEDULE_SOURCE_TIME_ZONE;
}


function timeToMinutes(value) {
  const formatted = formatMilitaryTime(value);
  if (!formatted || typeof formatted !== "string") return null;
  const match = formatted.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}


function formatDateOnly(value) {
  if (!value) return "";
  if (typeof value === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return value;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return date.toISOString().slice(0, 10);
}

/*
  Returns a YYYY-MM-DD date key shifted by the
  requested number of days.

  Used for Supabase text timestamp filtering so
  both "2026-09-09 13:00..." and
  "2026-09-09T13:00..." are included correctly.
*/

function addDaysToDateKey(dateKey, days = 1) {
  const cleanDate = formatDateOnly(dateKey);

  if (!cleanDate) {
    return "";
  }

  const [year, month, day] =
    cleanDate.split("-").map(Number);

  const date = new Date(
    Date.UTC(
      year,
      month - 1,
      day
    )
  );

  date.setUTCDate(
    date.getUTCDate() + days
  );

  return date
    .toISOString()
    .slice(0, 10);
}


function getStableSchedule(
  employee,
  schedules = [],
  dayName = todayDayName(),
  employeeBreakRows = [],
  scheduleExceptions = [],
  scheduleDate = ""
) {
  if (!employee) {
    return {
      shift_start: "Not Available",
      shift_end: "Not Available",
      break_start: "Not Available",
      break_end: "Not Available",
      second_break_start: "Not Available",
      second_break_end: "Not Available",
      off_days: "",
      sub_department: "",
      is_scheduled: false,
      schedule_version_id: "",
      schedule_effective_from: "",
      schedule_effective_to: "",
      schedule_source: "",
    };
  }

  const employeeTimeZone =
    getEmployeeTimeZone(employee);

  const normalizedDay =
    normalizeDayName(
      dayName ||
        todayDayName(employeeTimeZone)
    );

  const targetScheduleDate =
    formatDateOnly(scheduleDate) ||
    getEmployeeDateKey(employee);

    const targetScheduleDateObject =
  new Date(
    `${targetScheduleDate}T12:00:00Z`
  );

  const employeeIdentifierCandidates = [
    employee?.employee_id,
    employee?.Employee_ID,
    employee?.id,
    employee?.supabase_employee_id,
  ]
    .map((value) =>
      String(value || "")
        .trim()
        .toLowerCase()
    )
    .filter(Boolean);

  const normalizedEmployeeId =
    employeeIdentifierCandidates[0] || "";

  /*
    Schedule exception has highest priority.
    It applies only when:
    - employee matches
    - weekday matches
    - selected date falls inside the exception
    - exception is enabled
  */
  const matchingScheduleException =
    Array.isArray(scheduleExceptions)
      ? scheduleExceptions.find(
          (exceptionRow) => {
            const exceptionEmployeeId =
              String(
                exceptionRow?.employee_id ||
                  exceptionRow?.Employee_ID ||
                  ""
              )
                .trim()
                .toLowerCase();

            const exceptionDay =
              normalizeDayName(
                exceptionRow?.weekday ||
                  exceptionRow?.Weekday ||
                  ""
              );

            const exceptionStartDate =
              formatDateOnly(
                exceptionRow?.start_date ||
                  exceptionRow?.Start_Date ||
                  ""
              );

            const exceptionEndDate =
              formatDateOnly(
                exceptionRow?.end_date ||
                  exceptionRow?.End_Date ||
                  ""
              );

            const dateIsValid =
              (!exceptionStartDate ||
                targetScheduleDate >=
                  exceptionStartDate) &&
              (!exceptionEndDate ||
                targetScheduleDate <=
                  exceptionEndDate);

            return (
              employeeIdentifierCandidates.includes(
                exceptionEmployeeId
              ) &&
              exceptionDay ===
                normalizedDay &&
              dateIsValid &&
              normalizeBoolean(
                exceptionRow?.enabled ??
                  exceptionRow?.Enabled
              )
            );
          }
        )
      : null;

  /*
    Supabase employee_breaks remains the
    primary source for daily break times.
  */
  const matchingBreakRow =
    Array.isArray(employeeBreakRows)
      ? employeeBreakRows.find((row) => {
          const rowEmployeeId =
            String(
              row?.employee_id ||
                row?.Employee_ID ||
                ""
            )
              .trim()
              .toLowerCase();

          const rowDay =
            normalizeDayName(
              row?.day_name ||
                row?.Day_Name ||
                row?.day ||
                row?.Day ||
                ""
            );

          return (
            employeeIdentifierCandidates.includes(
              rowEmployeeId
            ) &&
            rowDay === normalizedDay
          );
        })
      : null;

  const dayBreaks =
    matchingBreakRow || {};

  /*
    Find ALL schedule versions belonging
    to this employee + weekday.

    They are sorted oldest → newest.
  */
  const scheduleCandidates =
    Array.isArray(schedules)
      ? schedules
          .filter((scheduleRow) => {
            const scheduleEmployeeId =
              String(
                scheduleRow?.employee_id ||
                  scheduleRow?.Employee_ID ||
                  scheduleRow?.employeeId ||
                  ""
              )
                .trim()
                .toLowerCase();

            const scheduleDay =
              normalizeDayName(
                scheduleRow?.day_name ||
                  scheduleRow?.day ||
                  scheduleRow?.Day ||
                  ""
              );

            return (
              employeeIdentifierCandidates.includes(
                scheduleEmployeeId
              ) &&
              scheduleDay === normalizedDay
            );
          })
          .sort((a, b) =>
            String(
              a?.effective_from || ""
            ).localeCompare(
              String(
                b?.effective_from || ""
              )
            )
          )
      : [];

  /*
    Select the schedule version that was
    actually effective on targetScheduleDate.
  */
  let matchingDailySchedule =
    scheduleCandidates.find(
      (scheduleRow) => {
        const effectiveFrom =
          formatDateOnly(
            scheduleRow?.effective_from
          );

        const effectiveTo =
          formatDateOnly(
            scheduleRow?.effective_to
          );

        return (
          (!effectiveFrom ||
            targetScheduleDate >=
              effectiveFrom) &&
          (!effectiveTo ||
            targetScheduleDate <=
              effectiveTo)
        );
      }
    ) || null;

  /*
    Historical dates before 2026-09-12:

    We do not have older version history yet.

    Use the earliest frozen baseline instead
    of the employee's live/current schedule.

    This is important because future changes
    must not rewrite historical reporting.
  */
  if (
    !matchingDailySchedule &&
    scheduleCandidates.length
  ) {
    const earliestSchedule =
      scheduleCandidates[0];

    const earliestEffectiveFrom =
      formatDateOnly(
        earliestSchedule?.effective_from
      );

    if (
      earliestEffectiveFrom &&
      targetScheduleDate <
        earliestEffectiveFrom
    ) {
      matchingDailySchedule =
        earliestSchedule;
    }
  }

  const versionExplicitlyOff =
    Boolean(matchingDailySchedule) &&
    matchingDailySchedule
      ?.is_scheduled === false;

  /*
    Schedule exception overrides the
    normal/versioned schedule.

    An OFF version must NOT fall through
    to employee.shift_start / shift_end.
  */
  const rawShiftStart =
    matchingScheduleException
      ? (
          matchingScheduleException
            ?.shift_start_est ??
          matchingScheduleException
            ?.Shift_Start_EST ??
          ""
        )
      : versionExplicitlyOff
      ? ""
      : (
          matchingDailySchedule
            ?.shift_start ??
          matchingDailySchedule
            ?.start_time_est ??
          employee.start_time_est ??
          employee.Start_Time_EST ??
          employee.shift_start ??
          employee.Shift_Start ??
          ""
        );

  const rawShiftEnd =
    matchingScheduleException
      ? (
          matchingScheduleException
            ?.shift_end_est ??
          matchingScheduleException
            ?.Shift_End_EST ??
          ""
        )
      : versionExplicitlyOff
      ? ""
      : (
          matchingDailySchedule
            ?.shift_end ??
          matchingDailySchedule
            ?.end_time_est ??
          employee.end_time_est ??
          employee.End_Time_EST ??
          employee.shift_end ??
          employee.Shift_End ??
          ""
        );

  const rawFirstBreakStart =
    versionExplicitlyOff &&
    !matchingScheduleException
      ? "Not Available"
      : (
          (
            matchingScheduleException
              ?.break_1_start_est ??
            matchingScheduleException
              ?.Break_1_Start_EST
          ) ||
          matchingBreakRow
            ?.first_break_start ||
          dayBreaks.first_break_start ||
          matchingDailySchedule
            ?.first_break_start ||
          matchingDailySchedule
            ?.break_start ||
          employee.break_start ||
          "Not Available"
        );

  const rawFirstBreakEnd =
    versionExplicitlyOff &&
    !matchingScheduleException
      ? "Not Available"
      : (
          (
            matchingScheduleException
              ?.break_1_end_est ??
            matchingScheduleException
              ?.Break_1_End_EST
          ) ||
          matchingBreakRow
            ?.first_break_end ||
          dayBreaks.first_break_end ||
          matchingDailySchedule
            ?.first_break_end ||
          matchingDailySchedule
            ?.break_end ||
          employee.break_end ||
          "Not Available"
        );

  const rawSecondBreakStart =
    versionExplicitlyOff &&
    !matchingScheduleException
      ? "Not Available"
      : (
          (
            matchingScheduleException
              ?.break_2_start_est ??
            matchingScheduleException
              ?.Break_2_Start_EST
          ) ||
          matchingBreakRow
            ?.second_break_start ||
          dayBreaks.second_break_start ||
          matchingDailySchedule
            ?.second_break_start ||
          employee.second_break_start ||
          "Not Available"
        );

  const rawSecondBreakEnd =
    versionExplicitlyOff &&
    !matchingScheduleException
      ? "Not Available"
      : (
          (
            matchingScheduleException
              ?.break_2_end_est ??
            matchingScheduleException
              ?.Break_2_End_EST
          ) ||
          matchingBreakRow
            ?.second_break_end ||
          dayBreaks.second_break_end ||
          matchingDailySchedule
            ?.second_break_end ||
          employee.second_break_end ||
          "Not Available"
        );

  /*
    Determine whether this employee was
    actually scheduled on this date.

    Priority:
    1. Schedule Exception
    2. Effective-dated version
    3. Current employee master fallback
  */
  const fallbackOffDay =
    normalizeOffDays(
      employee.off_days
    )
      .map(normalizeDayName)
      .includes(normalizedDay);

  const isScheduled =
    matchingScheduleException
      ? true
      : matchingDailySchedule
      ? matchingDailySchedule
          ?.is_scheduled !== false
      : !fallbackOffDay;

  return {
    is_scheduled:
      isScheduled,

    has_schedule_exception:
      Boolean(
        matchingScheduleException
      ),

    schedule_exception_id:
      matchingScheduleException
        ?.exception_id || "",

    schedule_exception_notes:
      String(
        matchingScheduleException
          ?.notes || ""
      ).trim(),

    schedule_exception_source:
      matchingScheduleException
        ?.source || "",

    schedule_version_id:
      matchingDailySchedule?.id || "",

    schedule_effective_from:
      matchingDailySchedule
        ?.effective_from || "",

    schedule_effective_to:
      matchingDailySchedule
        ?.effective_to || "",

    schedule_source:
      matchingScheduleException
        ? "Schedule Exception"
        : matchingDailySchedule
        ? (
            matchingDailySchedule
              ?.source ||
            "Schedule Version"
          )
        : "Employee Master Schedule",

    shift_start:
  convertEasternScheduleToEmployeeLocal(
    rawShiftStart,
    employee,
    targetScheduleDateObject
  ),

shift_end:
  convertEasternScheduleToEmployeeLocal(
    rawShiftEnd,
    employee,
    targetScheduleDateObject
  ),

        break_start:
      convertEasternScheduleToEmployeeLocal(
        rawFirstBreakStart,
        employee,
        targetScheduleDateObject
      ),

    break_end:
      convertEasternScheduleToEmployeeLocal(
        rawFirstBreakEnd,
        employee,
        targetScheduleDateObject
      ),

    second_break_start:
      convertEasternScheduleToEmployeeLocal(
        rawSecondBreakStart,
        employee,
        targetScheduleDateObject
      ),

    second_break_end:
      convertEasternScheduleToEmployeeLocal(
        rawSecondBreakEnd,
        employee,
        targetScheduleDateObject
      ),

    off_days:
      matchingDailySchedule?.off_days ||
      employee.off_days ||
      "",

    sub_department:
      employee.sub_department || "",
  };
}


function isHolidayForCountry(
  country,
  date,
  holidays = countryHolidaySeed
) {
  const normalizeCountry = (value) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const targetCountry =
    normalizeCountry(country);

  const targetDate =
    formatDateOnly(date);

  return holidays.find((holiday) => {
    const holidayCountries = [
      holiday.country_code,
      holiday.country_name,
      holiday.country,
    ]
      .map(normalizeCountry)
      .filter(Boolean);

    return (
      holidayCountries.includes(
        targetCountry
      ) &&
      formatDateOnly(
        holiday.holiday_date
      ) === targetDate
    );
  });
}


function safeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}


function requestCoversDate(request, dateValue) {
  if (!request || !dateValue) return false;

  const requestedDate = String(dateValue).slice(0, 10);

  const startDate = String(
    request.start_date ||
    request.Start_Date ||
    request.date ||
    request.requested_at ||
    request.created_at ||
    ""
  ).slice(0, 10);

  const endDate = String(
    request.end_date ||
    request.End_Date ||
    request.start_date ||
    request.Start_Date ||
    request.date ||
    request.requested_at ||
    request.created_at ||
    ""
  ).slice(0, 10);

  if (!startDate) return false;

  return requestedDate >= startDate && requestedDate <= (endDate || startDate);
}


const WEEK_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];


const SCHEDULE_SOURCE_TIME_ZONE = "America/New_York";


const PAYROLL_VARIANCE_TOLERANCE_MINUTES = 5;

function formatMilitaryTime(value) {
  if (value === null || value === undefined || value === "") return "";
  const textValue = String(value).trim();
  if (!textValue || textValue.toLowerCase() === "not available" || textValue.toLowerCase() === "n/a") return "Not Available";

  if (typeof value === "number") {
    const fraction = value >= 1 ? value % 1 : value;
    const totalMinutes = Math.round(fraction * 24 * 60);
    const hours = String(Math.floor(totalMinutes / 60) % 24).padStart(2, "0");
    const minutes = String(totalMinutes % 60).padStart(2, "0");
    return `${hours}:${minutes}`;
  }

  const raw = textValue;
  const ampm = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*([AP]M)$/i);
  if (ampm) {
    let hours = Number(ampm[1]);
    const minutes = String(Number(ampm[2] || 0)).padStart(2, "0");
    const meridian = ampm[3].toUpperCase();
    if (meridian === "PM" && hours < 12) hours += 12;
    if (meridian === "AM" && hours === 12) hours = 0;
    return `${String(hours).padStart(2, "0")}:${minutes}`;
  }

  const cleanTime = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (cleanTime) {
    const hours = String(Number(cleanTime[1])).padStart(2, "0");
    return `${hours}:${cleanTime[2]}`;
  }

  const date = new Date(raw);
  if (!Number.isNaN(date.getTime())) {
    const hours = String(date.getUTCHours()).padStart(2, "0");
    const minutes = String(date.getUTCMinutes()).padStart(2, "0");
    return `${hours}:${minutes}`;
  }

  return raw;
}


function normalizeBoolean(value) {
  if (value === true) return true;
  if (value === false) return false;
  if (value === null || value === undefined) return false;
  const normalized = String(value).trim().toLowerCase();
  return ["true", "yes", "y", "1", "required", "pending"].includes(normalized);
}


function normalizeDayName(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  const match = WEEK_DAYS.find((day) => day.toLowerCase() === raw || day.slice(0, 3).toLowerCase() === raw.slice(0, 3));
  return match || raw.charAt(0).toUpperCase() + raw.slice(1);
}


function normalizeOffDays(value) {
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
  return String(value || "")
    .split(/[,|;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}


function convertEasternScheduleToEmployeeLocal(
  timeValue,
  employee,
  dateValue = new Date()
) {
  const formatted = formatMilitaryTime(timeValue);

  if (
    !formatted ||
    formatted === "Not Available" ||
    formatted === "EMPTY"
  ) {
    return formatted || "Not Available";
  }

  const match = formatted.match(/^(\d{1,2}):(\d{2})$/);

  if (!match) {
    return formatted;
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  /*
    Obtain the calendar date directly in the schedule source timezone.
    Do not use the employee computer's local date components.
  */
  const sourceDate = getDatePartsInTimeZone(
    dateValue,
    SCHEDULE_SOURCE_TIME_ZONE
  );

  const initialUtcGuess = new Date(
    Date.UTC(
      sourceDate.year,
      sourceDate.month - 1,
      sourceDate.day,
      hour,
      minute,
      0
    )
  );

  const sourceOffset = getTimeZoneOffsetMinutes(
    SCHEDULE_SOURCE_TIME_ZONE,
    initialUtcGuess
  );

  const realInstant = new Date(
    initialUtcGuess.getTime() - sourceOffset * 60000
  );

  const destinationZone = getEmployeeTimeZone(employee);
const convertedTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: destinationZone,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
}).format(realInstant);

return convertedTime;
  
}


function todayDayName(timeZone = APP_TIME_ZONE, date = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
  }).format(date);
}


function getTimeZoneOffsetMinutes(timeZone, date) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const values = {};

  parts.forEach(({ type, value }) => {
    if (type !== "literal") {
      values[type] = value;
    }
  });

  let hour = Number(values.hour);

  if (hour === 24) {
    hour = 0;
  }

  const representedUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    hour,
    Number(values.minute),
    Number(values.second)
  );

  return Math.round(
    (representedUtc - date.getTime()) / 60000
  );
}


function getDatePartsInTimeZone(
  dateValue = new Date(),
  timeZone = SCHEDULE_SOURCE_TIME_ZONE
) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(dateValue);

  const values = {};

  parts.forEach(({ type, value }) => {
    if (type !== "literal") {
      values[type] = value;
    }
  });

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  };
}

  const normalizeDateForFilter = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return "";

  if (raw.includes("/")) {
    const [month, day, year] = raw.split("/");
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  return raw.slice(0, 10);
};
export function normalizePayrollTimestamp(value){
  if(typeof value!=="string")return value;
  // PostgreSQL text columns may use an ISO offset without minutes or a space.
  if(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?[+-]\d{2}$/.test(value))return value.replace(" ","T")+":00";
  return value;
}
export function calculateV1Payroll({employees, timeLogs, scheduleVersions, employeeBreakRows, scheduleExceptions, requests, countryHolidays, startDate, endDate}){
  if(![employees,timeLogs,scheduleVersions,employeeBreakRows,scheduleExceptions,requests,countryHolidays].every(Array.isArray))throw Error("Complete payroll evidence is required");
  const payrollDateRange={startDate,endDate};
  const isPayrollDateRangeSafe=typeof startDate==="string"&&typeof endDate==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(startDate)&&/^\d{4}-\d{2}-\d{2}$/.test(endDate)&&endDate>=startDate&&Number.isFinite(Date.parse(startDate))&&Number.isFinite(Date.parse(endDate))&&new Date(startDate).toISOString().slice(0,10)===startDate&&new Date(endDate).toISOString().slice(0,10)===endDate&&((Date.parse(endDate)-Date.parse(startDate))/86400000)<=30;
  if(!isPayrollDateRangeSafe)throw Error("Invalid payroll date range");
  // V1 chooses highest exception priority, then newest effective start, then stable ID.
// Do not depend on arbitrary SQL row order for conflicting enabled exceptions.
scheduleExceptions=scheduleExceptions.filter(x=>normalizeBoolean(x.enabled)).slice().sort((a,b)=>
  Number(b.priority||0)-Number(a.priority||0) ||
  String(b.start_date||"").localeCompare(String(a.start_date||"")) ||
  String(a.exception_id||"").localeCompare(String(b.exception_id||"")));
const filteredVisibleEmployees=employees;
  const payrollEmployeeById=new Map();
  for(const employee of employees){for(const id of [employee.employee_id,employee.id,employee.supabase_employee_id])if(id)payrollEmployeeById.set(String(id).trim(),employee);}
  const payrollTimeEntries=timeLogs.map(t=>({...t,clock_in:normalizePayrollTimestamp(t.clock_in),clock_out:normalizePayrollTimestamp(t.clock_out),category_start:normalizePayrollTimestamp(t.category_start),category_end:normalizePayrollTimestamp(t.category_end),created_at:normalizePayrollTimestamp(t.created_at)})).filter(t=>{const d=normalizeDateForFilter(t.date||t.clock_in||t.category_start||t.created_at);return d>=startDate&&d<=addDaysToDateKey(endDate,1)&&payrollEmployeeById.has(String(t.employee_id||"").trim())});
  const payrollLogsByEmployeeDate=(()=>{
    const index = new Map();

    payrollTimeEntries.forEach((timeLog) => {
      const employeeId = String(timeLog.employee_id || "").trim();
      const employee = payrollEmployeeById.get(employeeId) || null;

      const storedDate = normalizeDateForFilter(
        timeLog.date ||
          timeLog.clock_in ||
          timeLog.category_start ||
          timeLog.created_at
      );
      if (!employeeId || !storedDate) return;

      let shiftDate = storedDate;
      const rawStart = timeLog.category_start ||
        timeLog.clock_in || timeLog.created_at;
      const startTimestamp = rawStart ? new Date(rawStart) : null;
      if (
        employee &&
        startTimestamp &&
        !Number.isNaN(startTimestamp.getTime())
      ) {
        const localLogDate = getEmployeeDateKey(employee, startTimestamp);
        const localStartMinutes = timeToMinutes(
          getEmployeeTimeKey(employee, startTimestamp)
        );
        const previousShiftDate = addDaysToDateKey(localLogDate, -1);
        const previousShiftDay = new Date(
          `${previousShiftDate}T12:00:00Z`
        );
        const previousDayName = WEEK_DAYS[
          previousShiftDay.getUTCDay()
        ];
        const previousSchedule = getStableSchedule(
          employee,
          scheduleVersions,
          previousDayName,
          employeeBreakRows,
          scheduleExceptions,
          previousShiftDate
        );
        const previousStart = timeToMinutes(previousSchedule.shift_start);
        const previousEnd = timeToMinutes(previousSchedule.shift_end);

        // Only a segment that actually begins inside the prior
        // night shift is assigned to that shift's payroll date.
        if (
          previousSchedule.is_scheduled !== false &&
          previousStart !== null &&
          previousEnd !== null &&
          previousEnd < previousStart &&
          localStartMinutes !== null &&
          localStartMinutes < previousEnd
        ) {
          shiftDate = previousShiftDate;
        } else {
          shiftDate = localLogDate;
        }
      }

      // Exactly one payroll date owns each time-log segment.
      // Never alter time_logs.date: it is an audit field.
      const key = `${employeeId}::${shiftDate}`;
      const existing = index.get(key) || [];
      existing.push({ ...timeLog, payroll_shift_date: shiftDate });
      index.set(key, existing);
    });

    return index;
  })();
  /*
    Payroll reconciliation engine.

    Magnemite does NOT calculate paycheck amounts.

    This engine reconciles:
    - scheduled time
    - actual logged time
    - time attendance %
    - approved leave
    - holidays
    - missing time
    - overtime / outside-schedule time

    The employee roster is the starting point so an employee
    with zero time logs still appears in Payroll.
  */

  if (
  !isPayrollDateRangeSafe ||
  !payrollDateRange.startDate ||
  !payrollDateRange.endDate
) {
  return [];
}

  /*
    Build every date belonging to the selected
    semi-monthly payroll period.
  */
  const payrollDates = [];

  const [startYear, startMonth, startDay] =
    payrollDateRange.startDate
      .split("-")
      .map(Number);

  const [endYear, endMonth, endDay] =
    payrollDateRange.endDate
      .split("-")
      .map(Number);

  const cursor = new Date(
    Date.UTC(
      startYear,
      startMonth - 1,
      startDay
    )
  );

  const periodEnd = new Date(
    Date.UTC(
      endYear,
      endMonth - 1,
      endDay
    )
  );

  while (cursor <= periodEnd) {
    payrollDates.push(
      cursor.toISOString().slice(0, 10)
    );

    cursor.setUTCDate(
      cursor.getUTCDate() + 1
    );
  }

  /*
    Converts either:
    - a simple HH:mm value
    - or a Supabase timestamp

    into the employee's local HH:mm time.
  */
  const getEmployeeLocalTime = (
    value,
    employee
  ) => {
    if (!value) {
      return "";
    }

    const simpleTime = String(
      value
    ).match(
      /^(\d{1,2}):(\d{2})(?::\d{2})?$/
    );

    if (simpleTime) {
      return `${String(
        Number(simpleTime[1])
      ).padStart(2, "0")}:${
        simpleTime[2]
      }`;
    }

    const parsedDate = new Date(value);

    if (
      Number.isNaN(
        parsedDate.getTime()
      )
    ) {
      return "";
    }

    return new Intl.DateTimeFormat(
      "en-GB",
      {
        timeZone:
          getEmployeeTimeZone(
            employee
          ),
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }
    ).format(parsedDate);
  };

  /*
    Convert HH:mm into a minute number.

    Overnight periods are supported by allowing
    an end time to continue beyond midnight.
  */
  const buildMinuteRange = (
    startValue,
    endValue
  ) => {
    const startMinutes =
      timeToMinutes(startValue);

    let endMinutes =
      timeToMinutes(endValue);

    if (
      startMinutes === null ||
      endMinutes === null
    ) {
      return null;
    }

    if (
      endMinutes < startMinutes
    ) {
      endMinutes += 24 * 60;
    }

    return {
      start: startMinutes,
      end: endMinutes,
    };
  };

  /*
    Merge overlapping intervals.

    This prevents duplicate or overlapping status logs
    from artificially increasing attendance.
  */
  const mergeIntervals = (
    intervals = []
  ) => {
    const validIntervals =
      intervals
        .filter(
          (interval) =>
            interval &&
            Number.isFinite(
              interval.start
            ) &&
            Number.isFinite(
              interval.end
            ) &&
            interval.end >
              interval.start
        )
        .sort(
          (a, b) =>
            a.start - b.start
        );

    if (!validIntervals.length) {
      return [];
    }

    const merged = [
      {
        ...validIntervals[0],
      },
    ];

    validIntervals
      .slice(1)
      .forEach((interval) => {
        const last =
          merged[
            merged.length - 1
          ];

        if (
          interval.start <=
          last.end
        ) {
          last.end = Math.max(
            last.end,
            interval.end
          );
        } else {
          merged.push({
            ...interval,
          });
        }
      });

    return merged;
  };

  const intervalMinutes = (
    intervals = []
  ) =>
    intervals.reduce(
      (total, interval) =>
        total +
        Math.max(
          0,
          interval.end -
            interval.start
        ),
      0
    );

  const result =
  filteredVisibleEmployees.map(
    (employee) => {
        const employeeIds =
  [
    employee.id,
    employee.employee_id,
    employee.supabase_employee_id,
  ]
            .map((value) =>
              String(
                value || ""
              ).trim()
            )
            .filter(Boolean);

        const employeeId =
  String(
    employee.employee_id ||
      employee.id ||
      employee.supabase_employee_id ||
      ""
  ).trim();

        const employeeName =
          employee.full_name ||
          employee.employee_name ||
          "Unknown";

        const country =
          employee.country ||
          "N/A";

        const hireDate =
          formatDateOnly(
            employee.hire_date
          );

        const terminationDate =
          formatDateOnly(
            employee.termination_date
          );

        
/*
  Payroll scheduled time is calculated from the
  actual scheduled dates that fall inside the
  selected semi-monthly payroll period.

  Do not cap the period at two recurring weeks.
*/
let scheduledDays = 0;
let scheduledMinutes = 0;
        let loggedMinutes = 0;
        let trackedWithinScheduleMinutes =
          0;
          let protectedAttendanceMinutes = 0;

        let ptoMinutes = 0;
        let sickMinutes = 0;
        let vtoMinutes = 0;
        let paidLeaveMinutes = 0;
        let prizeLeaveMinutes = 0;
        let unpaidLeaveMinutes = 0;
        let swapMinutes = 0;
        let holidayWorkedPremiumMinutes = 0;
let holidayPaidNotWorkedMinutes = 0;

        let holidayCreditMinutes = 0;
        let holidayWorkedMinutes = 0;

        let missingMinutes = 0;
        let overtimeMinutes = 0;
        let approvedOvertimeMinutes = 0;

        
        let noScheduleDays = 0;

        const loggedDates =
          new Set();

        const holidayNames =
          new Set();

        const holidayRules =
  new Set();

const criticalReviewReasons =
  new Set();

const reviewReasons =
  new Set();

const minorVarianceReasons =
  new Set();

/*
  Track whether a TL/Manager has reviewed or
  corrected any Payroll-supporting record during
  this pay period.

  This does not override a genuine unresolved
  Payroll exception. It is used only after the
  calculated time is reconciled.
*/
let managerReviewedPeriod = false;

/*
  Prevent one reviewed day from clearing a minor
  variance belonging to a different, unreviewed day.
*/
let unreviewedMinorVarianceExists = false;

const dailyRows = [];

        payrollDates.forEach(
          (dateKey) => {
            /*
              Do not evaluate dates before hire
              or after termination.
            */
            if (
              hireDate &&
              dateKey < hireDate
            ) {
              return;
            }

            if (
              terminationDate &&
              dateKey >
                terminationDate
            ) {
              return;
            }

const employeeTodayKey =
  getEmployeeDateKey(employee);

const isFutureDate =
  dateKey > employeeTodayKey;

  const isCurrentDate =
  dateKey === employeeTodayKey;

            const dateObject =
              new Date(
                `${dateKey}T12:00:00Z`
              );

            const dayName =
              WEEK_DAYS[
                dateObject.getUTCDay()
              ];

            const schedule =
              getStableSchedule(
                employee,
                scheduleVersions,
                dayName,
                employeeBreakRows,
                scheduleExceptions,
                dateKey
              );

            /*
  getStableSchedule already resolves:
  1. Schedule Exception
  2. Effective-dated Schedule Version
  3. Employee master fallback

  Payroll should therefore use its resolved
  scheduled/off-day state directly.
*/
const isOffDay =
  schedule.is_scheduled === false;

            const scheduleRange =
              buildMinuteRange(
                schedule.shift_start,
                schedule.shift_end
              );

              const employeeCurrentTimeMinutes =
  isCurrentDate
    ? timeToMinutes(
        getEmployeeTimeKey(employee)
      )
    : null;

const isCurrentShiftInProgress =
  isCurrentDate &&
  !isOffDay &&
  scheduleRange &&
  employeeCurrentTimeMinutes !== null &&
  employeeCurrentTimeMinutes <
    scheduleRange.end;

            const dayScheduledMinutes =
              !isOffDay &&
              scheduleRange
                ? Math.max(
                    0,
                    scheduleRange.end -
                      scheduleRange.start
                  )
                : 0;

                

            if (
  !isOffDay &&
  !scheduleRange &&
  !isFutureDate
) {
  noScheduleDays += 1;

  criticalReviewReasons.add(
    "Missing schedule"
  );
}

           

            /*
              Country holiday for this employee/date.
            */
            const holiday =
              isHolidayForCountry(
                country,
                dateKey,
                countryHolidays
              );

            if (holiday) {
              holidayNames.add(
                holiday.holiday_name ||
                  "Holiday"
              );

              const multiplier =
  safeNumber(
    holiday.pay_multiplier,
    1
  );

const holidayPayRule =
  String(
    holiday.pay_rule ||
    "REGULAR"
  ).toLowerCase();

const effectiveWorkedMultiplier =
  holidayPayRule ===
    "double_if_worked" &&
  holiday.additional_pay === true
    ? 1 + multiplier
    : multiplier;


   

holidayRules.add(
  holidayPayRule ===
      "double_if_worked" &&
    holiday.additional_pay === true
    ? `double_if_worked · +${multiplier.toFixed(
        2
      )}x premium · ${effectiveWorkedMultiplier.toFixed(
        2
      )}x total`
    : `${holidayPayRule} · ${multiplier.toFixed(
        2
      )}x`
);
            }

            /*
              Approved absence covering this day.
            */
            const approvedLeave =
  requests.find(
    (request) => {
      const requestEmployeeId =
        String(
          request.employee_id ||
            request.Employee_ID ||
            ""
        ).trim();

      const requestStatus =
        String(
          request.status ||
            request.approval_status ||
            request.Status ||
            ""
        )
          .trim()
          .toLowerCase();

      const requestType =
        String(
          request.type ||
            request.request_type ||
            request.Request_Type ||
            ""
        )
          .trim()
          .toLowerCase();

      const payrollLeaveTypes = [
        "pto",
        "pto - planned",
        "pto - unplanned",
        "vto",
        "sick leave",
        "paid leave",
        "unpaid leave",
        "day off due to swap",
      ];

      return (
        employeeIds.includes(
          requestEmployeeId
        ) &&
        requestStatus ===
          "approved" &&
        payrollLeaveTypes.includes(
          requestType
        ) &&
        requestCoversDate(
          request,
          dateKey
        )
      );
    }
  );

            const approvedLeaveType =
  String(
    approvedLeave?.type ||
      approvedLeave?.request_type ||
      approvedLeave?.Request_Type ||
      ""
  )
    .trim()
    .toLowerCase();

/*
  A Day off due to Swap does not consume
  scheduled payroll hours on the original
  day off.
*/
const isSwapDayOff =
  approvedLeaveType ===
  "day off due to swap";

/*
  Use the actual schedule for this calendar date.

  A Day off due to Swap removes the scheduled
  payroll requirement from the original date.
*/
const payrollDayScheduledMinutes =
  isSwapDayOff
    ? 0
    : dayScheduledMinutes;

const isPayrollScheduledDay =
  payrollDayScheduledMinutes > 0;

/*
  Build the employee's payroll-period scheduled
  totals from the actual dates inside the selected
  semi-monthly period.
*/
if (isPayrollScheduledDay) {
  scheduledDays += 1;
  scheduledMinutes +=
    payrollDayScheduledMinutes;
}

            /*
              Get all time logs belonging to the
              employee on this payroll date.
            */
            const uniqueEmployeeIds =
  Array.from(
    new Set(employeeIds)
  );

const dayLogs =
  uniqueEmployeeIds.flatMap(
    (candidateEmployeeId) =>
      payrollLogsByEmployeeDate.get(
        `${candidateEmployeeId}::${dateKey}`
      ) || []
  );

  /*
  A Payroll day is considered management-reviewed
  when either:

  - an approved PTO/VTO/Sick/Leave request covers it
  - a time log was manually edited by management
  - a time log was explicitly approved

  Auto Logged entries are not treated as a
  Manager/TL review.
*/
const dayWasManagerReviewed =
  Boolean(approvedLeave) ||
  dayLogs.some((timeLog) => {
    const approvalStatus = String(
      timeLog.approval_status ||
        timeLog.approved ||
        ""
    )
      .trim()
      .toLowerCase();

    const editedBy = String(
      timeLog.edited_by || ""
    ).trim();

    const approvedBy = String(
      timeLog.approved_by || ""
    ).trim();

    const reviewerValues = [
      editedBy,
      approvedBy,
    ].filter(Boolean);

    const isSystemReviewer =
      reviewerValues.some((value) => {
        const normalizedValue =
          value.toLowerCase();

        return (
          normalizedValue === "system" ||
          normalizedValue.startsWith(
            "magnemite automatic"
          )
        );
      });

    const hasHumanReviewer =
      reviewerValues.some((value) => {
        const normalizedValue =
          value.toLowerCase();

        return (
          normalizedValue !== "system" &&
          !normalizedValue.startsWith(
            "magnemite automatic"
          )
        );
      });

    const isAutoLogged =
      approvalStatus === "auto logged";

    return (
      !isAutoLogged &&
      (
        hasHumanReviewer ||
        (
          approvalStatus === "approved" &&
          !isSystemReviewer
        )
      )
    );
  });

if (dayWasManagerReviewed) {
  managerReviewedPeriod = true;
}

            const attendanceIntervals = [];
const approvedOvertimeIntervals = [];
// Attendance exemption is separate from payroll leave/payable approval.
const approvedAttendanceExcusalIntervals = [];

const leaveIntervalsByType = {
  pto: [],
  vto: [],

  "pto - planned": [],
  "pto - unplanned": [],
  "vto - planned": [],
  "vto - unplanned": [],

  "vto - early leave": [],
  "sick leave": [],
  "sick leave - early leave": [],
  "prize - early leave": [],
  "paid leave": [],
  "unpaid leave": [],
};

dayLogs.forEach((timeLog) => {
  const statusCategory = String(timeLog.status || "").trim().toLowerCase();
  // Approved leave status overrides stale category values so absence
  // logs cannot be mistaken for worked/presence intervals.
  const category = [
    "prize - early leave", "sick leave", "sick leave - early leave",
    "pto - planned", "pto - unplanned",
    "vto - planned", "vto - unplanned",
  ].includes(statusCategory)
    ? statusCategory
    : String(timeLog.category || timeLog.status || "").trim().toLowerCase();

  /*
    Keep leave time logs separate from actual
    worked/presence intervals.

    These intervals can reconcile scheduled time,
    but they must not become worked hours.
  */
  const isLeaveCategory =
    Object.prototype.hasOwnProperty.call(
      leaveIntervalsByType,
      category
    );

    const isAttendanceVarianceCategory =
  category === "late arrival";

    const approvalStatus = String(
  timeLog.approval_status ||
    timeLog.approved ||
    ""
)
  .trim()
  .toLowerCase();

  const payableStatus = String(
  timeLog.payable_status || ""
)
  .trim()
  .toLowerCase();

const isApprovedOvertime =
  category === "overtime" &&
  ["approved", "approve"].includes(
    approvalStatus
  ) &&
  payableStatus === "approved payable";

const isApprovedLeaveLog =
  isLeaveCategory &&
  ["approved", "approve"].includes(approvalStatus) &&
  // Prize credit requires an affirmative payroll approval as well.
  (category !== "prize - early leave" ||
    payableStatus === "approved payable");

  const startValue =
    timeLog.category_start ||
    timeLog.clock_in ||
    timeLog.created_at;

  let endValue =
    timeLog.category_end ||
    timeLog.clock_out;

  /*
    Only actual open work/status logs should run
    through the employee's current local time.

    Leave entries must have their own defined end.
  */
  if (
  !endValue &&
  !isLeaveCategory &&
  !isAttendanceVarianceCategory &&
  dateKey ===
    getEmployeeDateKey(employee)
) {
  endValue =
    getEmployeeTimeKey(employee);
}

  if (!endValue) {
  if (
    !isLeaveCategory &&
    !isAttendanceVarianceCategory
  ) {
    criticalReviewReasons.add(
      "Open time log"
    );
  }

  return;
}

  const localStart =
    getEmployeeLocalTime(
      startValue,
      employee
    );

  const localEnd =
    getEmployeeLocalTime(
      endValue,
      employee
    );

  const logRange =
  buildMinuteRange(
    localStart,
    localEnd
  );

  // A 00:00–03:00 status on Wednesday is part of
  // Tuesday's 19:00–03:00 overnight schedule.
  // Align the segment to the scheduled shift's minute axis.
  if (
    logRange &&
    scheduleRange &&
    scheduleRange.end > 24 * 60 &&
    timeLog.payroll_shift_date === dateKey &&
    logRange.start < scheduleRange.start
  ) {
    logRange.start += 24 * 60;
    logRange.end += 24 * 60;
  }

if (!logRange) {
  return;
}

if (isApprovedOvertime) {
  approvedOvertimeIntervals.push(logRange);
}

  if (isLeaveCategory) {
  /*
    Leave-category logs should never count as
    worked attendance.

    Only approved leave logs may reconcile
    scheduled Payroll time.
  */
  if (isApprovedExcusedAttendanceLog(category, approvalStatus)) {
    approvedAttendanceExcusalIntervals.push(logRange);
  }
  if (isApprovedLeaveLog) {
    leaveIntervalsByType[
      category
    ].push(logRange);
  }

  return;
}

/*
  Attendance variance categories describe
  scheduled time that was not worked.

  They must remain available for reporting
  without becoming worked/presence minutes.
*/
if (isAttendanceVarianceCategory) {
  return;
}

  attendanceIntervals.push(
    logRange
  );
});

            const mergedAttendance =
              mergeIntervals(
                attendanceIntervals
              );

            const dayLoggedMinutes =
              intervalMinutes(
                mergedAttendance
              );

            loggedMinutes +=
              dayLoggedMinutes;

            if (
              dayLoggedMinutes > 0
            ) {
              loggedDates.add(
                dateKey
              );
            }

            /*
              Calculate only the time that overlaps
              the scheduled working window.
            */
            let dayTrackedWithinSchedule =
              0;

            if (scheduleRange) {
              const insideIntervals =
                mergedAttendance
                  .map(
                    (interval) => {
                      const start =
                        Math.max(
                          interval.start,
                          scheduleRange.start
                        );

                      const end =
                        Math.min(
                          interval.end,
                          scheduleRange.end
                        );

                      if (
                        end <= start
                      ) {
                        return null;
                      }

                      return {
                        start,
                        end,
                      };
                    }
                  )
                  .filter(Boolean);

              dayTrackedWithinSchedule =
                intervalMinutes(
                  mergeIntervals(
                    insideIntervals
                  )
                );
            }

            /*
              Never permit duplicate logs to create
              more than 100% scheduled attendance.
            */
            dayTrackedWithinSchedule =
              Math.min(
                dayScheduledMinutes,
                dayTrackedWithinSchedule
              );

            trackedWithinScheduleMinutes +=
              dayTrackedWithinSchedule;

              const mergedApprovedOvertime =
  mergeIntervals(
    approvedOvertimeIntervals
  );

const dayApprovedOvertimeMinutes =
  intervalMinutes(
    mergedApprovedOvertime
  );

const dayApprovedOvertimeWithinScheduleMinutes =
  scheduleRange
    ? intervalMinutes(
        mergeIntervals(
          mergedApprovedOvertime
            .map((interval) => {
              const start = Math.max(
                interval.start,
                scheduleRange.start
              );

              const end = Math.min(
                interval.end,
                scheduleRange.end
              );

              if (end <= start) {
                return null;
              }

              return {
                start,
                end,
              };
            })
            .filter(Boolean)
        )
      )
    : 0;

approvedOvertimeMinutes +=
  dayApprovedOvertimeMinutes;

              /*
  Calculate approved leave-category time logs that
  overlap the employee's scheduled working window.

  These minutes reconcile the schedule but do not
  become worked/payable hours.
*/
const getLeaveLogMinutesWithinSchedule = (
  intervals
) => {
  if (
    !scheduleRange ||
    !intervals ||
    intervals.length === 0
  ) {
    return 0;
  }

  const insideLeaveIntervals =
    intervals
      .map((interval) => {
        const start = Math.max(
          interval.start,
          scheduleRange.start
        );

        const end = Math.min(
          interval.end,
          scheduleRange.end
        );

        if (end <= start) {
          return null;
        }

        return {
          start,
          end,
        };
      })
      .filter(Boolean);

  return Math.min(
    dayScheduledMinutes,
    intervalMinutes(
      mergeIntervals(
        insideLeaveIntervals
      )
    )
  );
};

const allApprovedPtoIntervals = [
  ...leaveIntervalsByType.pto,
  ...leaveIntervalsByType["pto - planned"],
  ...leaveIntervalsByType["pto - unplanned"],
];
const dayPtoLogMinutes = getLeaveLogMinutesWithinSchedule(allApprovedPtoIntervals);

const dayVtoLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType.vto
  );

// PTO intervals are merged across the three labels above.
const dayPtoPlannedLogMinutes = 0;
const dayPtoUnplannedLogMinutes = 0;

const dayVtoPlannedLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType[
      "vto - planned"
    ]
  );

const dayVtoUnplannedLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType[
      "vto - unplanned"
    ]
  );

  const dayVtoEarlyLeaveLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType[
      "vto - early leave"
    ]
  );


const daySickLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType[
      "sick leave"
    ]
  );

  const daySickEarlyLeaveLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType[
      "sick leave - early leave"
    ]
  );

const dayPrizeEarlyLeaveLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType[
      "prize - early leave"
    ]
  );

// Report paid prize release separately; do not classify it as PTO/VTO.
prizeLeaveMinutes += dayPrizeEarlyLeaveLogMinutes;


const dayPaidLeaveLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType[
      "paid leave"
    ]
  );

const dayUnpaidLeaveLogMinutes =
  getLeaveLogMinutesWithinSchedule(
    leaveIntervalsByType[
      "unpaid leave"
    ]
  );

const dayTimeLogLeaveMinutes =
  Math.min(
    dayScheduledMinutes,
    dayPtoLogMinutes +
      dayPtoPlannedLogMinutes +
      dayPtoUnplannedLogMinutes +
      dayVtoLogMinutes +
      dayVtoPlannedLogMinutes +
      dayVtoUnplannedLogMinutes +
      dayVtoEarlyLeaveLogMinutes +
      daySickLogMinutes +
      daySickEarlyLeaveLogMinutes +
      dayPrizeEarlyLeaveLogMinutes +
      dayPaidLeaveLogMinutes +
      dayUnpaidLeaveLogMinutes
  );

            /*
              Time outside the employee schedule is
              treated as OT / unscheduled time for review.

              We are NOT assigning a paycheck value.
            */
            const dayOutsideScheduleMinutes =
  Math.max(
    0,
    dayLoggedMinutes -
      dayTrackedWithinSchedule
  );

/*
  Always preserve the actual outside-schedule
  minutes in Payroll calculations.

  The tolerance only controls whether the
  variance requires review.
*/
if (
  dayOutsideScheduleMinutes > 0
) {
  overtimeMinutes +=
    dayOutsideScheduleMinutes;

  if (isOffDay) {
    /*
      Any work performed on a scheduled off-day
      requires explicit review.
    */
    criticalReviewReasons.add(
      "Worked on off day"
    );
  } else if (
    dayOutsideScheduleMinutes >
      PAYROLL_VARIANCE_TOLERANCE_MINUTES
  ) {
    reviewReasons.add(
      "Outside scheduled hours"
    );
  } else {
    minorVarianceReasons.add(
      "Minor outside-schedule variance"
    );
  }
}

            /*
              Apply approved leave only against
              scheduled time.

              Current Magnemite requests are primarily
              full-day requests, so the scheduled
              duration becomes the payroll reconciliation
              value for that date.
            */
            let dayLeaveCredit = 0;

            if (
              dayScheduledMinutes > 0 &&
              approvedLeave
            ) {
              if (
                [
  "pto",
  "pto - planned",
  "pto - unplanned",
].includes(approvedLeaveType)
              ) {
                ptoMinutes +=
                  dayScheduledMinutes;

                dayLeaveCredit =
                  dayScheduledMinutes;
              } else if (
                approvedLeaveType ===
                "sick leave"
              ) {
                sickMinutes +=
                  dayScheduledMinutes;

                dayLeaveCredit =
                  dayScheduledMinutes;
              } else if (
                [
  "vto",
  "vto - planned",
  "vto - unplanned",
].includes(approvedLeaveType)
              ) {
                vtoMinutes +=
                  dayScheduledMinutes;

                dayLeaveCredit =
                  dayScheduledMinutes;
              } else if (
                approvedLeaveType ===
                "paid leave"
              ) {
                paidLeaveMinutes +=
                  dayScheduledMinutes;

                dayLeaveCredit =
                  dayScheduledMinutes;
              } else if (
                approvedLeaveType ===
                "unpaid leave"
              ) {
                unpaidLeaveMinutes +=
                  dayScheduledMinutes;

                dayLeaveCredit =
                  dayScheduledMinutes;
              } else if (
                approvedLeaveType ===
                "day off due to swap"
              ) {
                swapMinutes +=
                  dayScheduledMinutes;

                dayLeaveCredit =
                  dayScheduledMinutes;
              }
            }

            /*
  Manager/TL-entered leave-category time logs
  can also reconcile scheduled time.

  Only use these when there is no full-day
  approved leave request, preventing duplicate
  leave credit.
*/
if (
  dayLeaveCredit === 0 &&
  dayTimeLogLeaveMinutes > 0
) {
  ptoMinutes +=
  dayPtoLogMinutes +
  dayPtoPlannedLogMinutes +
  dayPtoUnplannedLogMinutes;

vtoMinutes +=
  dayVtoLogMinutes +
  dayVtoPlannedLogMinutes +
  dayVtoUnplannedLogMinutes +
  dayVtoEarlyLeaveLogMinutes;

  sickMinutes +=
    daySickLogMinutes +
    daySickEarlyLeaveLogMinutes;

  paidLeaveMinutes +=
    dayPaidLeaveLogMinutes;

  unpaidLeaveMinutes +=
    dayUnpaidLeaveLogMinutes;

  /*
    Prize - Early Leave is already included in
    dayTimeLogLeaveMinutes.

    It reconciles scheduled time without being
    classified as VTO, Sick Leave, or Paid Leave.
  */
  dayLeaveCredit =
    dayTimeLogLeaveMinutes;
}

            /*
              A paid holiday can account for the
              scheduled day when the employee did
              not work and has no overlapping approved
              leave.

              Holiday payroll factor remains
              informational only.
            */
            let dayHolidayCredit = 0;

            if (
              holiday &&
              dayScheduledMinutes > 0
            ) {
              const paidIfNotWorked =
                holiday.paid_if_not_worked !==
                false;

              if (
                dayTrackedWithinSchedule >
                0
              ) {
                holidayWorkedMinutes +=
                  dayTrackedWithinSchedule;
              } else if (
                paidIfNotWorked &&
                dayLeaveCredit === 0
              ) {
                dayHolidayCredit =
                  dayScheduledMinutes;

                holidayCreditMinutes +=
                  dayHolidayCredit;
              }
            }

            /*
              Missing time = scheduled time that is
              neither:
              - actually logged within schedule
              - approved leave
              - nor an eligible paid holiday.
            */
            const dayAccountedMinutes =
  Math.min(
    payrollDayScheduledMinutes,
    dayTrackedWithinSchedule +
      dayLeaveCredit +
      dayHolidayCredit
  );

const dayMissingMinutes =
  isFutureDate ||
  isCurrentShiftInProgress
    ? 0
    : Math.max(
        0,
        payrollDayScheduledMinutes -
          dayAccountedMinutes
      );

            missingMinutes +=
  dayMissingMinutes;

/*
  Keep the employee/pay-period Payroll status
  consistent with the daily reconciliation logic.

  A variance within the Payroll tolerance is
  informational only and should not be treated
  as unresolved missing scheduled time.
*/
if (
  dayMissingMinutes >
  PAYROLL_VARIANCE_TOLERANCE_MINUTES
) {
  reviewReasons.add(
    "Missing scheduled time"
  );
} else if (
  dayMissingMinutes > 0
) {
  minorVarianceReasons.add(
    "Minor missing-time variance"
  );
}
            /*
  Preserve this individual payroll day so it can
  be displayed in the Payroll Detail modal.
*/
/*
  Attendance policy (separate from payroll):
  - Approved Planned PTO/VTO and Sick Leave: excused.
  - Approved Prize Leave: excused regardless of payable status.
  - Unplanned or pending/denied leave: not excused.
  - Only approved leave time outside actual presence is excluded
    from the attendance denominator (no double credit).
*/
const fullDayAttendanceExcused = hasApprovedFullDayAttendanceRequest(
  requests, employeeIds, dateKey, payrollDayScheduledMinutes, requestCoversDate
);
const dayAttendanceCoverage = calculateExcusedAttendance({
  scheduleRange: payrollDayScheduledMinutes > 0 ? scheduleRange : null,
  attendanceIntervals: mergedAttendance,
  excusedIntervals: approvedAttendanceExcusalIntervals,
  fullDayExcused: fullDayAttendanceExcused,
});
const dayProtectedAttendanceMinutes =
  dayAttendanceCoverage.excusedUncoveredMinutes;
const dayAttendanceEligibleMinutes =
  dayAttendanceCoverage.eligibleMinutes;

protectedAttendanceMinutes += dayProtectedAttendanceMinutes;

const dayTimeAttendancePercent =
  dayAttendanceCoverage.attendancePercent;

const dayCriticalReasons = [];
const dayReviewReasons = [];
const dayMinorVarianceReasons = [];

if (
  !isOffDay &&
  !scheduleRange
) {
  dayCriticalReasons.push(
    "Missing schedule"
  );
}

const hasOpenTimeLog =
  dayLogs.some(
    (timeLog) =>
      !(
        timeLog.category_end ||
        timeLog.clock_out
      )
  );

if (
  hasOpenTimeLog &&
  !isCurrentShiftInProgress
) {
  dayCriticalReasons.push(
    "Open time log"
  );
}

if (
  dayOutsideScheduleMinutes > 0
) {
  if (isOffDay) {
    dayCriticalReasons.push(
      "Worked on off day"
    );
  } else if (
    dayOutsideScheduleMinutes >
      PAYROLL_VARIANCE_TOLERANCE_MINUTES
  ) {
    dayReviewReasons.push(
      "Outside scheduled hours"
    );
  } else {
    dayMinorVarianceReasons.push(
      "Minor outside-schedule variance"
    );
  }
}

if (
  dayMissingMinutes > 0
) {
  if (
    dayMissingMinutes >
      PAYROLL_VARIANCE_TOLERANCE_MINUTES
  ) {
    dayReviewReasons.push(
      "Missing scheduled time"
    );
  } else {
    dayMinorVarianceReasons.push(
      "Minor missing-time variance"
    );
  }
}

/*
  A minor variance may be treated as reconciled only
  when that same Payroll day was reviewed by management.
*/
if (
  dayMinorVarianceReasons.length > 0 &&
  !dayWasManagerReviewed
) {
  unreviewedMinorVarianceExists = true;
}

let dayStatus = "Reconciled";

if (holiday?.holiday_name) {
  dayStatus = `Holiday · ${holiday.holiday_name}`;
} else if (isFutureDate) {
  dayStatus =
    isOffDay
      ? "Upcoming Off Day"
      : "Upcoming";
} else if (
  isCurrentShiftInProgress
) {
  dayStatus = "In Progress";
} else if (
  dayCriticalReasons.length > 0
) {
  dayStatus = "Critical Review";
} else if (
  dayReviewReasons.length > 0
) {
  dayStatus = "Review";
} else if (
  dayWasManagerReviewed
) {
  dayStatus = "Reviewed & Reconciled";
} else if (
  dayMinorVarianceReasons.length > 0
) {
  dayStatus = "Minor Variance";
} else if (
  isOffDay &&
  dayLoggedMinutes === 0
) {
  dayStatus = "Off Day";
} else if (
  dayHolidayCredit > 0 &&
  dayTrackedWithinSchedule === 0
) {
  dayStatus = "Holiday";
} else if (
  dayLeaveCredit > 0 &&
  dayTrackedWithinSchedule === 0
) {
  dayStatus = "Approved Leave";

} else if (
  dayScheduledMinutes === 0 &&
  dayLoggedMinutes > 0
) {
  dayStatus = "Unscheduled Work";
} else if (
  dayScheduledMinutes === 0
) {
  dayStatus = "No Scheduled Time";
}

const timeLogLeaveTypes = [
  dayPtoLogMinutes > 0
    ? "PTO"
    : null,

  dayVtoLogMinutes > 0
    ? "VTO"
    : null,

  dayVtoEarlyLeaveLogMinutes > 0
    ? "VTO - Early Leave"
    : null,

  daySickLogMinutes > 0
    ? "Sick Leave"
    : null,

  daySickEarlyLeaveLogMinutes > 0
    ? "Sick Leave - Early Leave"
    : null,

  dayPrizeEarlyLeaveLogMinutes > 0
    ? "Prize - Early Leave"
    : null,

  dayPaidLeaveLogMinutes > 0
    ? "Paid Leave"
    : null,

  dayUnpaidLeaveLogMinutes > 0
    ? "Unpaid Leave"
    : null,
].filter(Boolean);

const leaveType =
  approvedLeave
    ? (
        approvedLeave.type ||
        approvedLeave.request_type ||
        approvedLeave.Request_Type ||
        "Approved Leave"
      )
    : timeLogLeaveTypes.join(
        " + "
      );

const holidayName =
  holiday?.holiday_name ||
  "";

const holidayRule =
  holiday
    ? `${
        holiday.pay_rule ||
        "REGULAR"
      } · ${
  String(holiday?.pay_rule || "")
    .trim()
    .toLowerCase() === "double_if_worked" &&
  holiday?.additional_pay === true
    ? `+${safeNumber(
        holiday?.pay_multiplier,
        1
      ).toFixed(2)}x premium · ${(
        1 +
        safeNumber(
          holiday?.pay_multiplier,
          1
        )
      ).toFixed(2)}x if worked`
    : `${safeNumber(
        holiday?.pay_multiplier,
        1
      ).toFixed(2)}x`
}`
    : "";

    const dayHolidayPayRule =
  String(
    holiday?.pay_rule || ""
  )
    .trim()
    .toLowerCase();

const dayHolidayMultiplier =
  safeNumber(
    holiday?.pay_multiplier,
    1
  );

const dayEffectiveWorkedMultiplier =
  dayHolidayPayRule ===
      "double_if_worked" &&
    holiday?.additional_pay === true
    ? 1 + dayHolidayMultiplier
    : dayHolidayMultiplier;

const dayHolidayPremiumMinutes =
  holiday &&
  dayTrackedWithinSchedule > 0
    ? dayTrackedWithinSchedule *
      Math.max(
        0,
        dayEffectiveWorkedMultiplier - 1
      )
    : 0;

const dayHolidayPaidNotWorkedMinutes =
  holiday &&
  dayLoggedMinutes === 0 &&
  holiday?.paid_if_not_worked === true &&
  payrollDayScheduledMinutes > 0
    ? payrollDayScheduledMinutes
    : 0;

const dayPaidLeaveMinutes =
  approvedLeaveType === "paid leave"
    ? dayLeaveCredit
    : 0;

/*
  Prize - Early Leave is authorized paid release
  time.

  Keep it separate from the Paid Leave bucket for
  reporting, but include it in payable scheduled time.

  Cap scheduled payable time so overlapping records
  can never create duplicate payable minutes.
*/
// PTO is paid scheduled leave, never worked time. Holiday base pay already
// covers the schedule on a paid non-worked holiday. Merge intervals so
// overlapping work, prize leave and PTO cannot create extra base pay.
const fullDayPto = ["pto", "pto - planned", "pto - unplanned"].includes(approvedLeaveType);
const ptoPayableIntervals =
  dayHolidayPaidNotWorkedMinutes > 0 || (approvedLeave && !fullDayPto)
    ? []
    : fullDayPto && scheduleRange
      ? [scheduleRange]
      : allApprovedPtoIntervals;
const additionalPtoPayableMinutes = payrollDayScheduledMinutes > 0
  ? Math.max(0,
      getLeaveLogMinutesWithinSchedule([
        ...mergedAttendance,
        ...leaveIntervalsByType["prize - early leave"],
        ...ptoPayableIntervals,
      ]) -
      getLeaveLogMinutesWithinSchedule([
        ...mergedAttendance,
        ...leaveIntervalsByType["prize - early leave"],
      ]))
  : 0;
const dayScheduledPayableMinutes =
  Math.min(
    payrollDayScheduledMinutes,
    dayTrackedWithinSchedule +
      dayPaidLeaveMinutes +
      dayPrizeEarlyLeaveLogMinutes +
      additionalPtoPayableMinutes
  );

/*
  Approved OT is paid separately.

  If an approved OT interval overlaps scheduled time,
  remove that overlap from regular payable time first
  so the same minutes are not paid twice.
*/
const dayRegularPayableMinutes =
  Math.max(
    0,
    dayScheduledPayableMinutes -
      dayApprovedOvertimeWithinScheduleMinutes
  );

const dayTotalPayableMinutes =
  dayRegularPayableMinutes +
  dayApprovedOvertimeMinutes +
  dayHolidayPaidNotWorkedMinutes +
  dayHolidayPremiumMinutes;

  holidayWorkedPremiumMinutes +=
  dayHolidayPremiumMinutes;

holidayPaidNotWorkedMinutes +=
  dayHolidayPaidNotWorkedMinutes;

dailyRows.push({
  date: dateKey,

  dayName,

  schedule:
  isOffDay
    ? "OFF"
    : scheduleRange
    ? `${schedule.shift_start} - ${schedule.shift_end}`
    : "Missing schedule",

isOffDay,

isPayrollScheduledDay,

scheduledMinutes:
  payrollDayScheduledMinutes,

scheduledHours:
  payrollDayScheduledMinutes / 60,

  loggedMinutes:
    dayLoggedMinutes,

  loggedHours:
    dayLoggedMinutes / 60,

    payableMinutes:
  dayTotalPayableMinutes,

payableHours:
  dayTotalPayableMinutes / 60,

  inScheduleMinutes:
    dayTrackedWithinSchedule,

  inScheduleHours:
    dayTrackedWithinSchedule / 60,

  outsideScheduleMinutes:
    dayOutsideScheduleMinutes,

  outsideScheduleHours:
    dayOutsideScheduleMinutes / 60,

    approvedOvertimeMinutes:
  dayApprovedOvertimeMinutes,

approvedOvertimeHours:
  dayApprovedOvertimeMinutes / 60,

  leaveType,

  prizeLeaveMinutes: dayPrizeEarlyLeaveLogMinutes,
  prizeLeaveHours: dayPrizeEarlyLeaveLogMinutes / 60,

  leaveMinutes:
    dayLeaveCredit,

  leaveHours:
    dayLeaveCredit / 60,

  holidayName,

  holidayRule,

  holidayCreditMinutes:
    dayHolidayCredit,

  holidayCreditHours:
    dayHolidayCredit / 60,

  holidayWorkedMinutes:
    holiday &&
    dayTrackedWithinSchedule > 0
      ? dayTrackedWithinSchedule
      : 0,

  holidayWorkedHours:
    holiday &&
    dayTrackedWithinSchedule > 0
      ? dayTrackedWithinSchedule / 60
      : 0,

  missingMinutes:
    dayMissingMinutes,

  missingHours:
    dayMissingMinutes / 60,

  timeAttendancePercent:
    dayTimeAttendancePercent,

  status:
    dayStatus,

  reviewReasons:
    dayReviewReasons,
});
          }
        );

        const attendanceEligibleMinutes =
  Math.max(
    0,
    scheduledMinutes -
      protectedAttendanceMinutes
  );

const timeAttendancePercent =
  scheduledMinutes > 0
    ? attendanceEligibleMinutes > 0
      ? Math.min(
          100,
          (
            trackedWithinScheduleMinutes /
            attendanceEligibleMinutes
          ) * 100
        )
      : 100
    : 0;

        const approvedLeaveMinutes =
          ptoMinutes +
          sickMinutes +
          vtoMinutes +
          paidLeaveMinutes +
          unpaidLeaveMinutes +
          swapMinutes;

        const accountedMinutes =
          Math.min(
            scheduledMinutes,
            trackedWithinScheduleMinutes +
              approvedLeaveMinutes +
              holidayCreditMinutes
          );

        const deltaMinutes =
          accountedMinutes -
          scheduledMinutes;

        let status = "Reconciled";

if (
  criticalReviewReasons.size > 0
) {
  status = "Critical Review";
} else if (
  reviewReasons.size > 0
) {
  status = "Review";
} else if (
  managerReviewedPeriod &&
  !unreviewedMinorVarianceExists
) {
  status = "Reviewed & Reconciled";
} else if (
  minorVarianceReasons.size > 0
) {
  status = "Minor Variance";
} else if (
  scheduledMinutes === 0 &&
  loggedMinutes === 0
) {
          status = "No Scheduled Time";
        } else if (
          scheduledMinutes === 0 &&
          loggedMinutes > 0
        ) {
          status = "Unscheduled Work";
        } else if (
          approvedLeaveMinutes > 0 &&
          trackedWithinScheduleMinutes ===
            0
        ) {
          status =
            "Approved Leave";
        }

        /*
  Build the employee-period payable total from the
  already-reconciled daily payable values.

  This keeps the period summary aligned with the
  Daily Payroll Detail, including Prize Early Leave,
  paid leave, and holiday credits.
*/
const totalPayableMinutes =
  dailyRows.reduce(
    (total, day) =>
      total +
      safeNumber(
        day.payableMinutes,
        0
      ),
    0
  );

const totalPayableHours =
  totalPayableMinutes / 60;

        return {
          employeeId,
          employeeName,
          country,

          scheduledDays,

          loggedDays:
            loggedDates.size,

          scheduledMinutes,
          scheduledHours:
            scheduledMinutes / 60,

          loggedMinutes,
          loggedHours:
            loggedMinutes / 60,

            totalPayableMinutes,
totalPayableHours,

          trackedWithinScheduleMinutes,
          trackedWithinScheduleHours:
            trackedWithinScheduleMinutes /
            60,

          timeAttendancePercent,

          ptoMinutes,
          ptoHours:
            ptoMinutes / 60,

          sickMinutes,
          sickHours:
            sickMinutes / 60,

          vtoMinutes,
          vtoHours:
            vtoMinutes / 60,

          paidLeaveMinutes,
          paidLeaveHours:
            paidLeaveMinutes / 60,

          prizeLeaveMinutes,
          prizeLeaveHours:
            prizeLeaveMinutes / 60,

          unpaidLeaveMinutes,
          unpaidLeaveHours:
            unpaidLeaveMinutes / 60,

          swapMinutes,
          swapHours:
            swapMinutes / 60,

          holidayCreditMinutes,
          holidayCreditHours:
            holidayCreditMinutes / 60,

          holidayWorkedMinutes,
          holidayWorkedHours:
            holidayWorkedMinutes / 60,

          missingMinutes,
          missingHours:
            missingMinutes / 60,

          overtimeMinutes,
          overtimeHours:
            overtimeMinutes / 60,

            approvedOvertimeMinutes,
            approvedOvertimeHours:
            approvedOvertimeMinutes / 60,

          accountedMinutes,
          accountedHours:
            accountedMinutes / 60,

          deltaMinutes,
          deltaHours:
            deltaMinutes / 60,

          holidayNames:
            Array.from(
              holidayNames
            ),

          holidayRules:
            Array.from(
              holidayRules
            ),

          noScheduleDays,

          reviewReasons: Array.from(
  new Set([
    ...criticalReviewReasons,
    ...reviewReasons,
    ...(
      status === "Reviewed & Reconciled"
        ? []
        : minorVarianceReasons
    ),
  ])
),

dailyRows,

status,

          /*
            Temporary backwards-compatible values.

            The current Payroll table still expects
            workedDays / workedHours. We keep these
            until we replace the table in the next step.
          */
          workedDays:
            loggedDates.size,

          workedHours:
            loggedMinutes / 60,
        };
      }
    );

  return result.sort(
    (a, b) =>
      a.employeeName.localeCompare(
        b.employeeName
      )
  );
}

// Map the verified calculation to the existing scoped read-only workspace.
// A missing schedule is not an authorization to assume zero payable hours.
export function buildPayrollEvidenceRows(evidence) {
  if(!evidence||!Array.isArray(evidence.employees)||!evidence.employees.length||evidence.employees.length>100)throw Error("Incomplete payroll roster");
  const byId=new Map();
  for(const employee of evidence.employees) {
    const id=employee?.employee_id;
    if(typeof id!=="string"||!id||byId.has(id))throw Error("Ambiguous payroll identity");
    byId.set(id,employee);
  }
  for(const k of ["timeLogs","scheduleVersions","employeeBreakRows","scheduleExceptions","requests"]){
    if(!Array.isArray(evidence[k])||evidence[k].some(r=>!byId.has(r?.employee_id)))throw Error("Out-of-scope payroll evidence");
  }
  const result=calculateV1Payroll(evidence);
  if(result.length!==byId.size)throw Error("Incomplete calculation");
  const fixed=(v,d=2)=>{if(!Number.isFinite(v))throw Error("Invalid payroll result");return v.toFixed(d)};
  return result.map(r=>{
    const e=byId.get(r.employeeId);
    if(!e)throw Error("Calculation identity mismatch");
    const scheduleVerified=r.noScheduleDays===0;
    const dependent=(v,d=2)=>scheduleVerified?fixed(v,d):null;
    return {
      employee_id:r.employeeId,full_name:r.employeeName,country:r.country,lob:e.lob||"",team:e.team||"",
      scheduled_hours:dependent(r.scheduledHours),logged_hours:fixed(r.loggedHours),
      total_payable_hours:dependent(r.totalPayableHours),in_schedule_hours:dependent(r.trackedWithinScheduleHours),
      time_attendance_percent:dependent(r.timeAttendancePercent,1),pto_hours:dependent(r.ptoHours),
      sick_hours:dependent(r.sickHours),vto_hours:dependent(r.vtoHours),paid_leave_hours:dependent(r.paidLeaveHours),
      prize_leave_hours:dependent(r.prizeLeaveHours),unpaid_hours:dependent(r.unpaidLeaveHours),swap_hours:dependent(r.swapHours),
      missing_hours:dependent(r.missingHours),outside_schedule_hours:dependent(r.overtimeHours),
      approved_ot_hours:dependent(r.approvedOvertimeHours),holiday_credit_hours:dependent(r.holidayCreditHours),
      holiday_worked_hours:dependent(r.holidayWorkedHours),holiday_names:r.holidayNames.join("; "),holiday_rules:r.holidayRules.join("; "),
      status:scheduleVerified?r.status:"Missing schedule — review required",review_reasons:r.reviewReasons.join("; "),
      schedule_verified:scheduleVerified
    };
  });
}
