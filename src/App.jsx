import React, { useEffect, useMemo, useRef, useState } from "react";
import { recordFrontendTiming } from "./lib/frontendPerformance.js";
import { applyLivePtoSnapshot, classifyPtoSnapshot, ptoAvailabilityText } from "./lib/livePtoSnapshot.js";
import { canExportPayrollCsv, PAYROLL_CSV_DENIED_MESSAGE } from "./lib/payrollExportPermissions.js";
import { createClient } from "@supabase/supabase-js";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  BarChart3,
  CalendarDays,
  CheckCircle,
  Clock,
  Database,
  Download,
  FileCheck,
  Search,
  Upload,
  Users,
  XCircle,
  Settings,
} from "lucide-react";
import {
  getAvailablePrimaryStatuses,
  getAvailableSubStatuses,
  getDefaultSubStatus,
  isSecondaryRequired,
  shouldShowDispositionNote,
} from "./lib/dispositions";
import {
  calculateExcusedAttendance,
  hasApprovedFullDayAttendanceRequest,
  isApprovedExcusedAttendanceLog,
} from "./lib/attendancePolicy";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
// Keep the workforce client separate from Developer Usage OTP sessions.
// The latter must never change the workforce PostgREST role in this tab.
const supabase = SUPABASE_URL && SUPABASE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { storageKey: "magnemite-workforce-auth-v1" },
    })
  : null;

const APP_TIME_ZONE = "America/Costa_Rica";

function getAppDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getAppTimeKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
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

const today = getAppDateKey();

// Keep the manager's in-memory working set small. Historical rows stay in
// Supabase and can be retrieved through the existing date search controls.
function getRecentTimeLogStartDate(days = 7, anchorDateKey = getAppDateKey()) {
  const dateKey = anchorDateKey;
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (Number(days) - 1));
  return date.toISOString().slice(0, 10);
}
const DAILY_TIMER_STOP_TIME = "23:59";
const LOGO = "/cando-logo.png";

// DEMO MODE CONFIGURATION
// For demo/testing purposes this is intentionally blank so the app uses the built-in demo users below.
// When you are ready to reconnect live Google Sheets, replace "" with your working /exec Apps Script URL.
const GOOGLE_API_URL = import.meta.env.VITE_GOOGLE_API_URL || "";
/*
  Legacy Google Apps Script database bootstrap.

  Disabled because normal application startup
  now uses Supabase.

  This does NOT disable Sync Roster or the
  direct Google workforce schedule sync.
*/
const LEGACY_GOOGLE_DATABASE_BOOTSTRAP_ENABLED =
  false;

// WORKFORCE PLANNING SHEET SYNC
// Source: Google Sheet tab "New Team Roster(Lucho)" in GoDay & LC Team Schedules.
// This reads approved operational fields from the shared workforce sheet while protecting identity/auth fields.
// Protected fields that are NEVER overwritten by this sync: email, password/temp_password, role, access_level, hire_date, birthday, and employee id.
const WORKFORCE_SYNC_SHEET_ID = "1cmYlztzC9oc8z6LSD6ER_UqU2F17Lq7fiMAAWLnMy5s";
const WORKFORCE_SYNC_SHEET_NAMES = [
  "Roster",
  "App_Schedules",
];
const WORKFORCE_BREAKS_SHEET_NAMES = ["Breaks"];
const WORKFORCE_BALANCES_SHEET_NAMES = ["App_Balances", "employee_balances"];
const WORKFORCE_EXCEPTION_SHEET_NAMES = [
  "Schedule_Exceptions",
];
const WORKFORCE_SYNC_AUTOMATIC_ENABLED =
  false;
const WORKFORCE_SYNC_SCHEDULE_DAY = 6; // Saturday in the Magnemite app timezone.
const WORKFORCE_SYNC_SCHEDULE_TIME = "05:00"; // Saturday morning sync window.
const WORKFORCE_SYNC_LAST_RUN_KEY = "candoHrLastSaturdayWorkforceSync";
const ATTENDANCE_DAILY_EMAILS_ENABLED = true;
const DEFAULT_ATTENDANCE_EMAIL_SETTINGS = {
  enabled: true,
  deliveryMode: "Daily Summary",
  sendTime: "09:00",
  sendOnFirstLog: true,
  includeManager: true,
  includeSupervisor: true,
  includeHrWfm: true,
  hrWfmEmails: "",
  lobFilter: "All",
};
const WORKFORCE_SYNC_ALLOWED_FIELDS = [
  "country",
  "lob",
  "department",
  "sub_department",
  "supervisor",
  "manager",
  "employment_status",
  "employment_type",
  "off_days",
  "schedule_days",
  "expected_productive_hours",
  "shift_start",
  "shift_end",
  "break_start",
  "break_end",
  "lunch_start",
  "lunch_end",
  "second_break_start",
  "second_break_end",
  "break_minutes",
  "lunch_minutes",
  "breaks_by_day",
  "vacation_entitlement_days",
"vacation_taken_days",
  "pto_balance",
  "sick_balance",
  "vto_balance",
  "pto_balance_days",
  "sick_balance_days",
  "vto_balance_days",
];

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isWeeklyWorkforceSyncWindow(date = new Date()) {
  if (!WORKFORCE_SYNC_AUTOMATIC_ENABLED) return false;

  const currentTime = getAppTimeKey(date);

  const currentDay = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIME_ZONE,
    weekday: "short",
  }).format(date);

  return (
    currentDay === "Sat" &&
    currentTime >= WORKFORCE_SYNC_SCHEDULE_TIME
  );
}

// LOGIN + ROLE ACCESS
// Production path: this uses the Employees database to identify the user and role.
// For full enterprise security later, connect this to Google SSO or Supabase Auth.
const DEFAULT_LOGIN_EMAIL = "";
const DEFAULT_LOGIN_PASSWORD = "Welcome2026!";
const ADMIN_ACCESS_LEVELS = ["TL", "Team Lead", "Supervisor", "Manager", "Approvals", "Reporting", "HR", "Payroll", "Admin", "Executive"];
const OT_REQUESTS_ENABLED = true;
const EARLY_SHIFT_START_GRACE_MINUTES = 15;
const PAYROLL_VARIANCE_TOLERANCE_MINUTES = 5;
const PAYROLL_STANDARD_WORK_DAYS_PER_PERIOD = 10;

/*
  Employees listed here remain valid Magnemite users.

  They are NOT deleted from the employee database.

  They may still:
  - authenticate
  - retain management permissions
  - retain schedules
  - remain supervisors/managers
  - retain historical records

  They are excluded only from operational employee
  populations such as:
  - OPS employee dropdowns
  - Schedule employee population
  - Payroll reconciliation
  - Attendance population
  - Productivity / operational reporting
  - Live floor operational population
*/
const NON_TIME_TRACKED_EMPLOYEE_NAMES = new Set([
  // Executive / Management / Support profiles
  // that do not use Magnemite time for payroll.

  "jordan hyde",

  // JP / Juan Pablo aliases
  "jp",
  "jp chinchilla",
  "juan pablo chinchilla",

  // Eduardo / Ed aliases
  "eduardo valverde",
  "ed valverde",

  "luis gonzalez",

  // Maggie / Margarita aliases
  "maggie penon",
  "margarita penon",

  "karen calderon",

  // Additional non-time-tracked profiles
  "abrilclever",
  "clever",
  "kat johnson",
 ]);

/*
  ID matching is preferred when possible because
  employee names can later be changed in the roster.

  Name matching remains as a fallback.
*/
const NON_TIME_TRACKED_EMPLOYEE_IDS = new Set([
  "93970136",  // JP
  "139672677", // AbrilClever
  "4",         // Kat Johnson

  // Existing known exclusions
  "53002263",  // Maggie Penon
  "27095128",  // Karen Calderon
]);

/*
  Normalize employee names so capitalization,
  accents and surrounding spaces do not affect
  exclusion matching.

  Examples:
  "Maggie Penon" -> "maggie penon"
  "  JP  "       -> "jp"
*/
function normalizeOperationalEmployeeName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/*
  Determine whether an employee should remain
  outside Magnemite operational time populations.

  Matching priority:

  1. Employee ID
  2. Employee Name

  This function does NOT check employment status.
  Active / inactive filtering remains handled by
  isActiveEmployee().
*/
function isNonTimeTrackedEmployee(employee) {
  if (!employee) {
    return false;
  }

  /*
    Magnemite currently receives employee identity
    from several sources.

    Check every ID field that may exist so this works
    with Google roster records, Supabase records and
    merged employee records.
  */
  const employeeIds = [
    employee.id,
    employee.employee_id,
    employee.Employee_ID,
    employee.supabase_employee_id,
  ]
    .map((value) =>
      String(value || "").trim()
    )
    .filter(Boolean);

  /*
    Employee ID is the strongest match.

    If ANY known employee ID belongs to the exclusion
    Set, immediately exclude the employee from the
    operational population.
  */
  const excludedById =
    employeeIds.some((employeeId) =>
      NON_TIME_TRACKED_EMPLOYEE_IDS.has(
        employeeId
      )
    );

  if (excludedById) {
    return true;
  }

  /*
    Fall back to employee name.

    Different Magnemite data sources may expose the
    name under full_name, employee_name or name.
  */
  const employeeName =
    normalizeOperationalEmployeeName(
      employee.full_name ||
      employee.employee_name ||
      employee.name ||
      ""
    );

  return NON_TIME_TRACKED_EMPLOYEE_NAMES.has(
    employeeName
  );
}

const REQUEST_TYPE_OPTIONS = [
  "PTO - Planned",
  "PTO - Unplanned",
  "VTO - Planned",
  "VTO - Unplanned",
  "Sick Leave",
  "Paid Leave",
  "Unpaid Leave",
  "Day off due to Swap",
];

const APPROVED_ATTENDANCE_ABSENCE_TYPES = [
  // Explicit approved Planned leave is excused; Unplanned and
  // ambiguous legacy PTO/VTO do not receive automatic exemption.
  // New protected planned categories
  "PTO - Planned",
  "VTO - Planned",

  "Sick Leave",
  "Paid Leave",
  "Unpaid Leave",
  "Day off due to Swap",
];

const ROLE_PROFILE_OPTIONS = ["Employee", "TL", "Manager", "Approvals", "Reporting", "HR", "Payroll", "Admin", "Executive"];

const ROLE_ACCESS_PROFILES = {
  Employee: { label: "Agent", tasks: ["My Portal", "Start/End Shift", "Status Logs", "PTO/VTO/Sick Requests"], tabs: ["agent"] },
  TL: { label: "Supervisor / Team Lead", tasks: ["Team Review", "Time Edits", "Approvals Queue", "Live Floor View", "Basic Reporting"], tabs: ["agent", "dashboard", "schedule", "time", "requests", "manager", "payroll", "reporting"] },
  Manager: { label: "Approvals", tasks: ["Approvals Queue", "Schedule Review", "Payroll Review", "Reporting", "Rules"], tabs: ["agent", "dashboard", "employees", "schedule", "time", "requests", "manager", "payroll", "reporting", "rules"] },
  HR: { label: "HR", tasks: ["Employee Records", "Status Review", "Reporting"], tabs: ["agent", "dashboard", "employees", "reporting"] },
  Payroll: { label: "Payroll", tasks: ["Payroll Review", "Approved Time", "Country/Holiday Review"], tabs: ["agent", "dashboard", "payroll", "reporting"] },
  Admin: { label: "Admin", tasks: ["Full Admin Access", "Settings", "Rules", "Schedules", "Approvals", "Payroll"], tabs: ["agent", "dashboard", "employees", "schedule", "time", "requests", "manager", "payroll", "reporting", "rules"] },
Executive: {
  label: "Executive",
  tasks: ["Live Floor Dashboard"],
  tabs: ["dashboard"]
},  Reporting: { label: "Reporting", tasks: ["Reports", "Payroll Planning", "Schedule Visibility"], tabs: ["dashboard", "payroll", "reporting", "schedule"] },
};

// Schedule fields are treated as the employee's fixed master schedule.
// Agent clicks can create actual time logs, but they must never overwrite these fields.
const SCHEDULE_FIELDS = [
  "shift_start",
  "shift_end",
  "break_start",
  "break_end",
  "lunch_start",
  "lunch_end",
  "second_break_start",
  "second_break_end",
  "off_days",
  "sub_department",
];

const DEMO_ACCOUNTS = [
  { label: "Team Lead", email: "tl@goday.ca", password: "Cando123!", access: "Team lead / admin access" },
  { label: "Approvals", email: "manager@goday.ca", password: "Cando123!", access: "Approvals, reporting, rules" },
  { label: "HR", email: "hr@goday.ca", password: "Cando123!", access: "Employee records and HR review" },
  { label: "Payroll", email: "payroll@goday.ca", password: "Cando123!", access: "Payroll review and exceptions" },
  { label: "Admin", email: "admin@goday.ca", password: "Cando123!", access: "Full admin access" },
  { label: "Executive", email: "executive@goday.ca", password: "Cando123!", access: "Executive reporting view" },
];

const lobSeed = ["GoDay", "Lending Creative"];
const departmentSeed = ["Operations", "Customer Service", "Collections", "QA", "Training", "Compliance", "HR", "Payroll"];
const operationsSubDepartmentSeed = ["Customer Service", "Collections", "CLS", "Documents", "SME"];

const countryHolidaySeed = [
  { country: "Costa Rica", holiday_name: "New Year", holiday_date: `${new Date().getFullYear()}-01-01`, is_paid: true },
  { country: "Canada", holiday_name: "New Year", holiday_date: `${new Date().getFullYear()}-01-01`, is_paid: true },
];
const defaultOffDays = "Saturday, Sunday";

const employeesSeed = [
  {
    id: "EMP-001",
    full_name: "Sample Agent One",
    email: "",
    country: "Costa Rica",
    department: "Operations",
    sub_department: "Customer Service",
    lob: "GoDay",
    role: "Agent",
    access_level: "Employee",
    supervisor: "Sample TL",
    manager: "Operations Manager",
    hire_date: "2024-03-15",
    birthday: "1995-06-12",
    employment_status: "Inactive",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "08:00",
    shift_end: "17:00",
    break_start: "10:00",
    break_end: "10:15",
    lunch_start: "12:00",
    lunch_end: "13:00",
    second_break_start: "15:00",
    second_break_end: "15:15",
    lunch_minutes: 60,
    break_minutes: 60,
    pto_balance: 40,
    sick_balance: 16,
    vto_balance: 0,
    temp_password: "",
  },
  {
    id: "EMP-002",
    full_name: "Sample Team Lead",
    email: "tl@goday.ca",
    country: "Canada",
    department: "Operations",
    sub_department: "Collections",
    lob: "Lending Creative",
    role: "Team Lead",
    access_level: "TL",
    supervisor: "Operations Manager",
    manager: "Director of Operations",
    hire_date: "2022-09-01",
    birthday: "1990-11-02",
    employment_status: "Active",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "09:00",
    shift_end: "18:00",
    break_start: "11:00",
    break_end: "11:15",
    lunch_start: "13:00",
    lunch_end: "14:00",
    second_break_start: "16:00",
    second_break_end: "16:15",
    lunch_minutes: 60,
    break_minutes: 30,
    pto_balance: 80,
    sick_balance: 24,
    vto_balance: 0,
    temp_password: "Cando123!",
  },
  {
    id: "EMP-003",
    full_name: "Sample Agent Two",
    email: "agent2@goday.ca",
    country: "Costa Rica",
    department: "Operations",
    sub_department: "Customer Service",
    lob: "GoDay",
    role: "Agent",
    access_level: "Employee",
    supervisor: "Sample TL",
    manager: "Operations Manager",
    hire_date: "2023-01-10",
    birthday: "1994-08-20",
    employment_status: "Active",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "08:00",
    shift_end: "17:00",
    break_start: "10:15",
    break_end: "10:30",
    lunch_start: "12:30",
    lunch_end: "13:30",
    second_break_start: "15:15",
    second_break_end: "15:30",
    lunch_minutes: 60,
    break_minutes: 30,
    pto_balance: 56,
    sick_balance: 24,
    vto_balance: 0,
    temp_password: "Cando123!",
  },
  {
    id: "EMP-004",
    full_name: "Sample Manager",
    email: "manager@goday.ca",
    country: "Canada",
    department: "Operations",
    sub_department: "Customer Service",
    lob: "GoDay",
    role: "Approvals",
    access_level: "Approvals",
    supervisor: "Director of Operations",
    manager: "Executive Team",
    hire_date: "2021-05-03",
    birthday: "1988-04-15",
    employment_status: "Active",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "08:00",
    shift_end: "17:00",
    break_start: "10:00",
    break_end: "10:15",
    lunch_start: "12:00",
    lunch_end: "13:00",
    second_break_start: "15:00",
    second_break_end: "15:15",
    lunch_minutes: 60,
    break_minutes: 30,
    pto_balance: 96,
    sick_balance: 32,
    vto_balance: 0,
    temp_password: "Cando123!",
  },
  {
    id: "EMP-005",
    full_name: "Sample HR",
    email: "hr@goday.ca",
    country: "Costa Rica",
    department: "HR",
    sub_department: "HR",
    lob: "GoDay",
    role: "HR",
    access_level: "HR",
    supervisor: "Executive Team",
    manager: "Executive Team",
    hire_date: "2020-02-10",
    birthday: "1987-09-18",
    employment_status: "Active",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "08:00",
    shift_end: "17:00",
    break_start: "10:00",
    break_end: "10:15",
    lunch_start: "12:00",
    lunch_end: "13:00",
    second_break_start: "15:00",
    second_break_end: "15:15",
    lunch_minutes: 60,
    break_minutes: 30,
    pto_balance: 120,
    sick_balance: 40,
    vto_balance: 0,
    temp_password: "Cando123!",
  },
  {
    id: "EMP-006",
    full_name: "Sample Payroll",
    email: "payroll@goday.ca",
    country: "Canada",
    department: "Payroll",
    sub_department: "Payroll",
    lob: "Lending Creative",
    role: "Payroll",
    access_level: "Payroll",
    supervisor: "Finance Manager",
    manager: "Executive Team",
    hire_date: "2019-07-22",
    birthday: "1985-12-05",
    employment_status: "Active",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "09:00",
    shift_end: "18:00",
    break_start: "11:00",
    break_end: "11:15",
    lunch_start: "13:00",
    lunch_end: "14:00",
    second_break_start: "16:00",
    second_break_end: "16:15",
    lunch_minutes: 60,
    break_minutes: 30,
    pto_balance: 88,
    sick_balance: 24,
    vto_balance: 0,
    temp_password: "Cando123!",
  },
  {
    id: "EMP-007",
    full_name: "System Admin",
    email: "admin@goday.ca",
    country: "Costa Rica",
    department: "Compliance",
    sub_department: "Compliance",
    lob: "GoDay",
    role: "Admin",
    access_level: "Admin",
    supervisor: "Executive Team",
    manager: "Executive Team",
    hire_date: "2018-01-08",
    birthday: "1984-03-30",
    employment_status: "Active",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "08:00",
    shift_end: "17:00",
    break_start: "10:00",
    break_end: "10:15",
    lunch_start: "12:00",
    lunch_end: "13:00",
    second_break_start: "15:00",
    second_break_end: "15:15",
    lunch_minutes: 60,
    break_minutes: 30,
    pto_balance: 120,
    sick_balance: 40,
    vto_balance: 0,
    temp_password: "Cando123!",
  },
  {
    id: "EMP-008",
    full_name: "Executive User",
    email: "executive@goday.ca",
    country: "Canada",
    department: "Executive",
    sub_department: "Executive",
    lob: "Lending Creative",
    role: "Executive",
    access_level: "Executive",
    supervisor: "Board",
    manager: "Board",
    hire_date: "2017-11-01",
    birthday: "1980-01-22",
    employment_status: "Active",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "09:00",
    shift_end: "18:00",
    break_start: "11:00",
    break_end: "11:15",
    lunch_start: "13:00",
    lunch_end: "14:00",
    second_break_start: "16:00",
    second_break_end: "16:15",
    lunch_minutes: 60,
    break_minutes: 30,
    pto_balance: 160,
    sick_balance: 40,
    vto_balance: 0,
    temp_password: "Cando123!",
  },
];

const rulesSeed = [
  {
    id: "RULE-001",
    department: "Operations",
    sub_department: "Customer Service",
    lob: "GoDay",
    shift_start: "08:00",
    shift_end: "17:00",
    max_pto_out: 2,
    max_vto_out: 1,
    max_sick_out: 3,
    min_staff_required: 8,
    notes: "Default weekday staffing rule",
  },
  {
    id: "RULE-002",
    department: "Operations",
    sub_department: "Collections",
    lob: "Lending Creative",
    shift_start: "09:00",
    shift_end: "18:00",
    max_pto_out: 1,
    max_vto_out: 1,
    max_sick_out: 2,
    min_staff_required: 6,
    start_date: today,
    end_date: "",
    recurrence: "Daily",
    notes: "Default LC staffing rule",
  },
];

const timeCategories = [
  "Working",
  "Break",
  "Meeting",
  "Training",
  "Bathroom",
  "Coaching",
  "System Issue",

  // Historical categories kept for existing records
  "PTO",
  "VTO",

  // New planned / unplanned categories
  "PTO - Planned",
  "PTO - Unplanned",
  "VTO - Planned",
  "VTO - Unplanned",

  "Late Arrival",
  "VTO - Early Leave",
  "Prize - Early Leave",
  "Sick Leave",
  "Sick Leave - Early Leave",

  // System-managed categories below are intentionally kept in code for reporting and automation,
  // but disabled from manual selection in the UI.
  "Overtime",
  "Early Unscheduled",
  "Off-Day Unscheduled",
];

const SYSTEM_MANAGED_TIME_CATEGORIES = ["Overtime", "Early Unscheduled", "Off-Day Unscheduled"];

const NON_WORKED_TIME_CATEGORIES = new Set([
  "pto",
  "vto",
  "pto - planned",
  "pto - unplanned",
  "vto - planned",
  "vto - unplanned",
  "late arrival",
  "vto - early leave",
  "prize - early leave",
  "sick leave",
  "sick leave - early leave",
  "paid leave",
  "unpaid leave",
  "day off due to swap",
]);

function isNonWorkedTimeCategory(category) {
  return NON_WORKED_TIME_CATEGORIES.has(
    String(category || "")
      .trim()
      .toLowerCase()
  );
}

const ROLE_ACCESS = {
  Employee: ["portal"],
  Agent: ["portal"],
  Supervisor: ["portal", "dashboard", "schedule", "time", "requests", "approvals", "payroll", "reporting"],
  TL: [
    "portal",
    "dashboard",
    "schedule",
    "time",
    "requests",
    "approvals",
    "payroll",
    "reporting",
  ],
  "Team Lead": ["portal", "dashboard", "schedule", "time", "requests", "approvals", "payroll", "reporting"],
  Manager: ["portal", "dashboard", "employees", "schedule", "time", "requests", "approvals", "payroll", "reporting", "rules"],
  Approvals: [
  "portal",
  "dashboard",
  "employees",
  "schedule",
  "time",
  "requests",
  "approvals",
  "payroll",
  "reporting",
  "rules",
],
  Reporting: ["portal", "dashboard", "employees", "schedule", "time", "requests", "approvals", "payroll", "reporting"],
  HR: ["portal", "dashboard", "employees", "schedule", "time", "requests", "approvals", "payroll", "reporting", "rules"],
  Payroll: ["portal", "dashboard", "payroll", "reporting"],
  Admin: ["portal", "dashboard", "employees", "schedule", "time", "requests", "approvals", "payroll", "reporting", "rules"],
  Executive: ["dashboard"],
};

function canAccess(role, area, employee = null) {
  const normalizedRole = normalizeAccessRole(role);
  // Per-user privilege. Do not elevate the user's general role to Payroll/Admin.
  if (area === "payroll" && normalizedRole === "Employee") return false;
  if (area === "payroll" && employee?.payroll_tab_access === true) return true;
  return (ROLE_ACCESS[normalizedRole] || []).includes(area);
}

function canEditSchedules(role) {
  return ["TL", "Team Lead", "Supervisor", "Manager", "Reporting", "HR", "Admin"].includes(role);
}

function canEditTimeLogs(roleOrAccessLevel) {
  const value = String(roleOrAccessLevel || "")
    .trim()
    .toLowerCase();

  if (!value) return false;

  return (
    value === "tl" ||
    value === "team lead" ||
    value === "supervisor" ||
    value === "manager" ||
    value === "reporting" ||
    value === "hr" ||
    value === "payroll" ||
    value === "admin" ||
    value.includes("manager") ||
    value.includes("team lead") ||
    value.includes("supervisor")
  );
}

function isSystemManagedTimeCategory(category) {
  return SYSTEM_MANAGED_TIME_CATEGORIES.includes(category);
}
function TimeCategoryOptions({
  allowManualOvertime = false,
}) {
  return timeCategories.map((category) => {
    const manualOvertimeAllowed =
      OT_REQUESTS_ENABLED &&
      allowManualOvertime &&
      category === "Overtime";

    const disabled =
      isSystemManagedTimeCategory(category) &&
      !manualOvertimeAllowed;

    return (
      <option
        key={category}
        value={category}
        disabled={disabled}
      >
        {disabled
          ? `${category} (Automatic only)`
          : category}
      </option>
    );
  });
}
function AgentTimeCategoryOptions({
  accessRole,
}) {
  const categories =
    getAvailablePrimaryStatuses(
      accessRole
    );

  return categories.map(
    (category) => (
      <option
        key={category}
        value={category}
      >
        {category}
      </option>
    )
  );
}
const timeSeed = [
  {
    id: "TIME-001",
    employee_id: "EMP-001",
    employee_name: "Sample Agent One",
    date: today,
    scheduled_start: "08:00",
    scheduled_end: "17:00",
    clock_in: "08:04",
    clock_out: "17:01",
    category: "Working",
    category_start: "08:04",
    category_end: "10:00",
    approved: "Pending",
    lob: "GoDay",
    department: "Operations",
    notes: "Production time",
  },
  {
    id: "TIME-002",
    employee_id: "EMP-001",
    employee_name: "Sample Agent One",
    date: today,
    scheduled_start: "08:00",
    scheduled_end: "17:00",
    clock_in: "08:04",
    clock_out: "17:01",
    category: "Break",
    category_start: "10:00",
    category_end: "10:15",
    approved: "Approved",
    lob: "GoDay",
    department: "Operations",
    notes: "Morning break",
  },
  {
    id: "TIME-003",
    employee_id: "EMP-002",
    employee_name: "Sample Team Lead",
    date: today,
    scheduled_start: "09:00",
    scheduled_end: "18:00",
    clock_in: "09:00",
    clock_out: "18:00",
    category: "Meeting",
    category_start: "11:00",
    category_end: "11:45",
    approved: "Approved",
    lob: "Lending Creative",
    department: "Operations",
    notes: "Team meeting",
  },
  {
    id: "TIME-004",
    employee_id: "EMP-003",
    employee_name: "Sample Agent Two",
    date: today,
    scheduled_start: "08:00",
    scheduled_end: "17:00",
    clock_in: "08:01",
    clock_out: "17:30",
    category: "Overtime",
    category_start: "17:00",
    category_end: "17:30",
    approved: "Pending",
    lob: "GoDay",
    department: "Customer Service",
    notes: "End of day support",
  },
];

const activitySeed = [
  {
    id: "ACT-001",
    employee_id: "EMP-001",
    employee_name: "Sample Agent One",
    date: today,
    action: "Shift Started",
    time: "08:04",
    status: "Working",
    lob: "GoDay",
    department: "Operations",
  },
];

const requestsSeed = [
  {
    id: "REQ-001",
    employee_id: "EMP-001",
    employee_name: "Sample Agent One",
    type: "PTO",
    start_date: today,
    end_date: today,
    hours: 8,
    reason: "Personal time off",
    status: "Pending",
    manager: "Sample TL",
    current_balance: 40,
    projected_balance: 32,
    requested_days: 1,
  },
];

function safeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeBoolean(value) {
  if (value === true) return true;
  if (value === false) return false;
  if (value === null || value === undefined) return false;
  const normalized = String(value).trim().toLowerCase();
  return ["true", "yes", "y", "1", "required", "pending"].includes(normalized);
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

function minutesBetween(start, end) {
  const startMinutes = timeToMinutes(start);
  const endMinutes = timeToMinutes(end);
  if (startMinutes === null || endMinutes === null) return 0;
  // An approved shift ending after midnight belongs to its start date.
  const diff = endMinutes < startMinutes
    ? endMinutes + 24 * 60 - startMinutes
    : endMinutes - startMinutes;
  return Number.isFinite(diff) ? Math.max(0, diff) : 0;
}

function formatMinutes(minutes) {
  return `${safeNumber(minutes, 0)} min`;
}

function formatHours(minutes) {
  const value = safeNumber(minutes, 0);
  const hours = value / 60;
  return `${hours.toFixed(hours % 1 === 0 ? 0 : 2)}h`;
}

function getTimeLogDurationMinutes(
  entry,
  employeesList = []
) {
  const startValue =
    entry.category_start ||
    entry.clock_in;

  const endValue =
    entry.category_end ||
    entry.clock_out;

  if (!startValue || !endValue) {
    return 0;
  }

  /*
    Use the same minute-level employee-local
    times shown in Magnemite and used by Payroll.

    Do not trust historical duration_minutes
    because older rows may contain rounding
    differences from timestamp seconds.
  */
  const localStart =
    formatLogTimeForInput(
      startValue,
      entry,
      employeesList
    );

  const localEnd =
    formatLogTimeForInput(
      endValue,
      entry,
      employeesList
    );

  const startMinutes =
    timeToMinutes(localStart);

  let endMinutes =
    timeToMinutes(localEnd);

  if (
    startMinutes === null ||
    endMinutes === null
  ) {
    return 0;
  }

  /*
    Support an overnight log if one ever
    crosses midnight.
  */
  if (endMinutes < startMinutes) {
    endMinutes += 24 * 60;
  }

  return Math.max(
    0,
    endMinutes - startMinutes
  );
}

function getTimeLogDuration(
  entry,
  employeesList = []
) {
  const startValue =
    entry.category_start ||
    entry.clock_in;

  const endValue =
    entry.category_end ||
    entry.clock_out;

  if (startValue && endValue) {
    return formatHours(
      getTimeLogDurationMinutes(
        entry,
        employeesList
      )
    );
  }

  /*
    Preserve the existing live timer behavior
    for an open time log.
  */
  if (startValue) {
    const startTimestamp =
      new Date(startValue).getTime();

    if (!Number.isNaN(startTimestamp)) {
      return `${formatHours(
        Math.max(
          0,
          Math.floor(
            (
              Date.now() -
              startTimestamp
            ) / 60000
          )
        )
      )} active`;
    }
  }

  return "0h";
}

function csv(rows, headers) {
  const safe = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  return [headers.join(","), ...rows.map((row) => headers.map((h) => safe(row[h])).join(","))].join("\n");
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function tenure(hireDate) {
  if (!hireDate) return "N/A";
  const start = new Date(hireDate);
  const now = new Date();
  const months = Math.max(0, (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth());
  return `${Math.floor(months / 12)}y ${months % 12}m`;
}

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

function formatTimeRange(start, end) {
  const formattedStart = formatMilitaryTime(start);
  const formattedEnd = formatMilitaryTime(end);
  if (!formattedStart || !formattedEnd || formattedStart === "Not Available" || formattedEnd === "Not Available") return "Not Available";
  return `${formattedStart} - ${formattedEnd}`;
}

function format12HourTime(value) {
  const militaryTime = formatMilitaryTime(value);

  if (!militaryTime || militaryTime === "Not Available") {
    return militaryTime || "";
  }

  const match = militaryTime.match(/^(\d{1,2}):(\d{2})$/);

  if (!match) {
    return militaryTime;
  }

  const hour24 = Number(match[1]);
  const minutes = match[2];
  const meridian = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 || 12;

  return `${hour12}:${minutes} ${meridian}`;
}

function formatTimeRange12Hour(start, end) {
  const formattedStart = format12HourTime(start);
  const formattedEnd = format12HourTime(end);

  if (
    !formattedStart ||
    !formattedEnd ||
    formattedStart === "Not Available" ||
    formattedEnd === "Not Available"
  ) {
    return "Not Available";
  }

  return `${formattedStart} - ${formattedEnd}`;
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

function requestDaysInclusive(startDate, endDate, employee = null) {
  if (!startDate || !endDate) return 0;

  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);

  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime())
  ) {
    return 0;
  }

  let requestedDays = 0;

  const employeeOffDays = employee
    ? normalizeOffDays(employee.off_days).map((day) =>
        normalizeDayName(day)
      )
    : [];

  const current = new Date(start);

  while (current <= end) {
    const dayName = WEEK_DAYS[current.getDay()];

    const isOffDay =
      employeeOffDays.includes(dayName);

    if (!isOffDay) {
      requestedDays += 1;
    }

    current.setDate(current.getDate() + 1);
  }

  return requestedDays;
}

function calculateRequestHours(request, employee = null) {
  return requestDaysInclusive(
    request.start_date,
    request.end_date,
    employee
  );
}

function getBalance(employee, type) {
  if (
    [
      "PTO",
      "PTO - Planned",
      "PTO - Unplanned",
    ].includes(type)
  ) {
    return balanceDays(employee, "PTO");
  }

  if (type === "Sick Leave") {
    return balanceDays(employee, "Sick Leave");
  }

  if (
    [
      "VTO",
      "VTO - Planned",
      "VTO - Unplanned",
    ].includes(type)
  ) {
    return balanceDays(employee, "VTO");
  }

  return null;
}

function balanceField(type) {
  if (
    [
      "PTO",
      "PTO - Planned",
      "PTO - Unplanned",
    ].includes(type)
  ) {
    return "pto_balance_days";
  }

  if (type === "Sick Leave") {
    return "sick_balance_days";
  }

  if (
    [
      "VTO",
      "VTO - Planned",
      "VTO - Unplanned",
    ].includes(type)
  ) {
    return "vto_balance_days";
  }

  return null;
}

function groupBy(items, keyGetter) {
  const map = new Map();
  items.forEach((item) => {
    const key = keyGetter(item) || "Unassigned";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  });
  return map;
}

function cleanId(prefix) {
  return `${prefix}-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];

    if (char === '"' && inQuotes && next === '"') {
      current += '"';
      i += 1;
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      values.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  values.push(current);
  return values.map((value) => value.trim());
}

function parseCsvText(text) {
  // Google Sheets CSV can include line breaks and commas inside quoted cells.
  // Splitting on newlines first turns one person into malformed roster rows.
  const input = String(text || "").replace(/^\uFEFF/, "");
  const records = [];
  let row = [];
  let value = "";
  let inQuotes = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];
    if (ch === '"' && inQuotes && next === '"') {
      value += '"';
      i += 1;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      row.push(value.trim());
      value = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && next === "\n") i += 1;
      row.push(value.trim());
      if (row.some((cell) => cell !== "")) records.push(row);
      row = [];
      value = "";
    } else {
      value += ch;
    }
  }
  if (inQuotes) {
    console.warn("Workforce CSV has unclosed quoted fields; unsafe data ignored.");
    return [];
  }
  row.push(value.trim());
  if (row.some((cell) => cell !== "")) records.push(row);
  if (!records.length) return [];

  const headers = records[0].map(normalizeHeader);
  return records.slice(1)
    .filter((cells) => {
      if (cells.length > headers.length) {
        console.warn("Skipping misaligned workforce CSV row.");
        return false;
      }
      return true;
    })
    .map((cells) => headers.reduce((result, header, index) => {
      if (header) result[header] = cells[index] ?? "";
      return result;
    }, {}));
}

function firstValue(row, keys) {
  for (const key of keys) {
    const normalized = normalizeHeader(key);
    const value = row?.[normalized];
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  return "";
}

function normalizeNameKey(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeIdKey(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeDayName(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  const match = WEEK_DAYS.find((day) => day.toLowerCase() === raw || day.slice(0, 3).toLowerCase() === raw.slice(0, 3));
  return match || raw.charAt(0).toUpperCase() + raw.slice(1);
}

function splitTimeRange(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.toLowerCase() === "not available" || raw.toLowerCase() === "n/a") return { start: "", end: "" };
  const parts = raw.split(/\s*[-–—]\s*/).map((part) => part.trim()).filter(Boolean);
  return { start: parts[0] || "", end: parts[1] || "" };
}

function mapWorkforceSyncRow(row) {
  const employeeId = String(
  firstValue(row, [
    "Employee_ID",
    "Employee ID",
    "ID",
    "employee_id",
    "Employee Id",
    "Agent_ID",
    "Agent ID",
    "agent_id",
  ]) || ""
).trim();

const fullName = String(
  firstValue(row, [
    "Full_Name",
    "Full Name",
    "Employee",
    "Employee Name",
    "Name",
    "Agent",
    "Agent Name",
    "Agent_Name",
    "agent_name",
  ]) || ""
).trim();

const sourceEmail = String(
  firstValue(row, [
    "Email",
    "Auth_Email",
    "Work Email",
    "Company Email",
    "Email_Address",
    "Email Address",
    "email_address",
  ]) || ""
).trim();

  if (!employeeId && !fullName && !sourceEmail) return null;

  const payload = {};

  const setText = (field, keys) => {
    const value = firstValue(row, keys);
    if (String(value || "").trim() !== "") payload[field] = String(value).trim();
  };

  const setTime = (field, keys) => {
    const value = firstValue(row, keys);
    if (String(value || "").trim() !== "") payload[field] = formatMilitaryTime(value);
  };

  const setNumber = (field, keys) => {
    const value = firstValue(row, keys);
    if (String(value || "").trim() === "") return;
    const numericValue = Number(String(value).replace(/[^0-9.-]/g, ""));
    if (Number.isFinite(numericValue)) payload[field] = numericValue;
  };

  setText("country", [
  "Country",
  "Employee Country",
  "Country Code",
  "Team",
]);

setText("lob", [
  "LOB",
  "Line of Business",
  "Line_Of_Business",
  "Client",
]);

setText("department", [
  "Department",
  "Area",
]);

/*
  In the Roster tab, access_level represents the
  employee's operational team such as:
  CS, CS/LO, Collector, Emails, LO, etc.

  This is mapped only into sub_department.
  Supabase remains the source of truth for the
  actual Magnemite authentication access level.
*/
setText("sub_department", [
  "Sub_Department",
  "Sub Department",
  "SubDepartment",
  "Sub Team",
  "Queue",
  "Access_Level",
  "Access Level",
  "access_level",
]);

setText("supervisor", [
  "Supervisor",
  "TL",
  "Team_Leader",
  "Team Leader",
  "Team Lead",
  "Direct Supervisor",
  "team_leader",
]);

/*
  The operational Roster does not contain a separate
  department field for standard agents.
*/
if (!payload.department) {
  payload.department = "Operations";
}
  setText("manager", ["Manager", "Operations Manager", "OM"]);
  setText("employment_status", ["Employment_Status", "Employment Status", "Status"]);
  setText("employment_type", ["Employment_Type", "Employment Type"]);
  setText("off_days", ["Off_Days", "Off Days", "Rest Days", "Days Off"]);

  setTime("shift_start", [
  "start_time_est",
  "Start Time EST",
  "Start Time (EST)",
  "Shift_Start",
  "Shift Start",
  "Scheduled_Shift_Start",
  "Scheduled Shift Start",
  "Start Time"
]);

setTime("shift_end", [
  "end_time_est",
  "End Time EST",
  "End Time (EST)",
  "Shift_End",
  "Shift End",
  "Scheduled_Shift_End",
  "Scheduled Shift End",
  "End Time"
]);
const dayValues = {
  Sunday: firstValue(row, ["sunday", "Sunday"]),
  Monday: firstValue(row, ["monday", "Monday"]),
  Tuesday: firstValue(row, ["tuesday", "Tuesday"]),
  Wednesday: firstValue(row, ["wednesday", "Wednesday"]),
  Thursday: firstValue(row, ["thursday", "Thursday"]),
  Friday: firstValue(row, ["friday", "Friday"]),
  Saturday: firstValue(row, ["saturday", "Saturday"]),
};

payload.off_days = Object.entries(dayValues)
  .filter(([, value]) =>
    String(value || "").trim().toUpperCase() === "OFF"
  )
  .map(([day]) => day)
  .join(", ");

payload.schedule_days = dayValues;

  const shiftRange = splitTimeRange(firstValue(row, ["Shift", "Schedule", "Scheduled Shift"]));
  if (!payload.shift_start && shiftRange.start) payload.shift_start = formatMilitaryTime(shiftRange.start);
  if (!payload.shift_end && shiftRange.end) payload.shift_end = formatMilitaryTime(shiftRange.end);

  setNumber("pto_balance_days", [
  "Vacations",
  "vacations",
  "Available days",
  "Available Days",
  "PTO_Balance_Days",
  "PTO Balance Days",
  "PTO Days",
  "Vacation Balance",
  "Vacation_Balance"
]);
  setNumber("pto_balance", ["PTO_Balance", "PTO Balance", "PTO Hours"]);
  if (payload.pto_balance_days !== undefined && payload.pto_balance === undefined) payload.pto_balance = payload.pto_balance_days * 8;

  setNumber("sick_balance_days", ["Sick_Balance_Days", "Sick Balance Days", "Sick Days"]);
  setNumber("vto_balance_days", ["VTO_Balance_Days", "VTO Balance Days", "VTO Days"]);

  setNumber("break_minutes", ["Break_Minutes", "Break Minutes", "Break Min", "Lunch_Minutes", "Lunch Minutes", "Lunch Min"]);
 setNumber(
  "expected_productive_hours",
  [
    "expected_productive_hours",
    "Expected_Productive_Hours",
    "Expected Productive Hours",
    "exp_prod_hrs",
    "Exp Prod Hrs",
  ]
);
// setNumber("lunch_minutes", ["Lunch_Minutes", "Lunch Minutes", "Lunch Min"]);


  return { employeeId, fullName, sourceEmail, payload };
}

/*
  Reporting-line corrections are keyed by immutable employee ID rather than
  display name. App_Schedules intentionally contains schedule-only fields, so
  its absence of supervisor/manager columns must not preserve a stale assignment.
  Scope this remediation to the explicitly approved employee; a broader
  reporting-line synchronization requires separate workforce validation.
*/
const APPROVED_REPORTING_LINE_CORRECTIONS = new Set(["99004301"]);

async function reconcileApprovedReportingLines(workforceRows) {
  if (!Array.isArray(workforceRows) || !workforceRows.length) return workforceRows;

  const url = `https://docs.google.com/spreadsheets/d/${WORKFORCE_SYNC_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=App_Employees`;

  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const csv = await response.text();
    if (!csv || csv.toLowerCase().includes("<html")) {
      throw new Error("App_Employees returned an invalid CSV response");
    }

    const approvedById = new Map(
      parseCsvText(csv)
        .map(mapWorkforceSyncRow)
        .filter((row) =>
          APPROVED_REPORTING_LINE_CORRECTIONS.has(String(row?.employeeId || "").trim())
        )
        .map((row) => [String(row.employeeId).trim(), row])
    );

    return workforceRows.map((row) => {
      const employeeId = String(row?.employeeId || "").trim();
      const source = approvedById.get(employeeId);
      if (!source) return row;

      const supervisor = String(source.payload?.supervisor || "").trim();
      const manager = String(source.payload?.manager || "").trim();
      if (!supervisor || !manager) return row;

      return {
        ...row,
        payload: { ...row.payload, supervisor, manager },
      };
    });
  } catch (error) {
    console.warn("Approved reporting-line reconciliation skipped:", error?.message || error);
    return workforceRows;
  }
}

async function fetchWorkforceSheetRows() {
  if (!WORKFORCE_SYNC_SHEET_ID) return [];

  for (const sheetName of WORKFORCE_SYNC_SHEET_NAMES) {
    const url = `https://docs.google.com/spreadsheets/d/${WORKFORCE_SYNC_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;

    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) continue;

      const text = await response.text();
      if (!text || text.toLowerCase().includes("html")) continue;

      const rows = parseCsvText(text);
      const mappedRows = rows.map(mapWorkforceSyncRow).filter((row) => {
        if (!row) return false;
        // Never import a flattened comma-delimited spreadsheet row as one
        // employee name / id; valid source records remain in the Sheet.
        const name = String(row.fullName || "");
        const id = String(row.employeeId || "");
        const invalidName = name.length > 110 ||
          name.split(",").length > 3 || /[\r\n]/.test(name);
        const invalidId = id.length > 50 || /[,\r\n]/.test(id);
        if (invalidName || invalidId) {
          console.warn("Skipped malformed workforce identity row.");
          return false;
        }
        return true;
      });
      if (mappedRows.length) return await reconcileApprovedReportingLines(mappedRows);
    } catch (error) {
      console.warn(`Workforce sync sheet ${sheetName} failed:`, error?.message || error);
    }
  }

  return [];
}

function mapScheduleExceptionSyncRow(row) {
  const exceptionId = String(
    firstValue(row, [
      "Exception_ID",
      "Exception ID",
      "exception_id",
    ]) || ""
  ).trim();

  const employeeId = String(
    firstValue(row, [
      "Employee_ID",
      "Employee ID",
      "employee_id",
    ]) || ""
  ).trim();

  const fullName = String(
    firstValue(row, [
      "Full_Name",
      "Full Name",
      "Employee Name",
      "Employee",
      "full_name",
    ]) || ""
  ).trim();

  const weekday = normalizeDayName(
    firstValue(row, [
      "Weekday",
      "weekday",
      "Day",
      "day",
    ])
  );

  if (!employeeId || !weekday) {
    return null;
  }

  const startDate = formatDateOnly(
    firstValue(row, [
      "Start_Date",
      "Start Date",
      "start_date",
    ])
  );

  const endDate = formatDateOnly(
    firstValue(row, [
      "End_Date",
      "End Date",
      "end_date",
    ])
  );

  return {
    exception_id:
      exceptionId ||
      `EXC-${employeeId}-${weekday
        .slice(0, 3)
        .toUpperCase()}`,

    employee_id: employeeId,
    full_name: fullName,

    start_date: startDate || null,
    end_date: endDate || null,

    weekday,

    shift_start_est:
      formatMilitaryTime(
        firstValue(row, [
          "Shift_Start_EST",
          "Shift Start EST",
          "shift_start_est",
        ])
      ) || null,

    shift_end_est:
      formatMilitaryTime(
        firstValue(row, [
          "Shift_End_EST",
          "Shift End EST",
          "shift_end_est",
        ])
      ) || null,

    break_1_start_est:
      formatMilitaryTime(
        firstValue(row, [
          "Break_1_Start_EST",
          "Break 1 Start EST",
          "break_1_start_est",
        ])
      ) || null,

    break_1_end_est:
      formatMilitaryTime(
        firstValue(row, [
          "Break_1_End_EST",
          "Break 1 End EST",
          "break_1_end_est",
        ])
      ) || null,

    break_2_start_est:
      formatMilitaryTime(
        firstValue(row, [
          "Break_2_Start_EST",
          "Break 2 Start EST",
          "break_2_start_est",
        ])
      ) || null,

    break_2_end_est:
      formatMilitaryTime(
        firstValue(row, [
          "Break_2_End_EST",
          "Break 2 End EST",
          "break_2_end_est",
        ])
      ) || null,

    enabled: normalizeBoolean(
      firstValue(row, [
        "Enabled",
        "enabled",
      ])
    ),

    priority: safeNumber(
      firstValue(row, [
        "Priority",
        "priority",
      ]),
      1
    ),

    notes: String(
      firstValue(row, [
        "Notes",
        "notes",
      ]) || ""
    ).trim(),

    source:
      "Schedule_Exceptions Google Sheet",

    updated_at: new Date().toISOString(),
  };
}

async function syncScheduleExceptionsToSupabase(
  exceptionRows = []
) {
  if (!supabase) {
    throw new Error(
      "Supabase is not configured."
    );
  }

  if (!Array.isArray(exceptionRows)) {
    return {
      syncedCount: 0,
      deletedCount: 0,
    };
  }

  /*
    Deduplicate the Google Sheet rows.

    Each exception is identified by exception_id.
  */
  const uniqueRows = Array.from(
    new Map(
      exceptionRows.map((row) => [
        row.exception_id,
        row,
      ])
    ).values()
  );

 

  if (!uniqueRows.length) {
  return {
    syncedCount: 0,
    deletedCount: 0,
  };
}

  const {
  data: insertedRows,
  error: insertError,
} = await supabase
  .from("schedule_exceptions")
  .upsert(uniqueRows, {
    onConflict: "exception_id",
  })
  .select();

  if (insertError) {
    throw new Error(
      `Unable to sync schedule exceptions: ${insertError.message}`
    );
  }

  return {
  syncedCount:
    insertedRows?.length || 0,

  deletedCount: 0,
};
}

async function fetchScheduleExceptionRows() {
  if (!WORKFORCE_SYNC_SHEET_ID) {
    return [];
  }

  for (const sheetName of WORKFORCE_EXCEPTION_SHEET_NAMES) {
    const url =
      `https://docs.google.com/spreadsheets/d/` +
      `${WORKFORCE_SYNC_SHEET_ID}/gviz/tq?` +
      `tqx=out:csv&sheet=` +
      encodeURIComponent(sheetName);

    try {
      const response = await fetch(url, {
        cache: "no-store",
      });

      if (!response.ok) {
        continue;
      }

      const text = await response.text();

      if (
        !text ||
        text.toLowerCase().includes("<html")
      ) {
        continue;
      }

      const rows = parseCsvText(text);

      const mappedRows = rows
        .map(mapScheduleExceptionSyncRow)
        .filter(Boolean);

      if (mappedRows.length) {
        return mappedRows;
      }
    } catch (error) {
      console.warn(
        `Schedule exceptions sheet ${sheetName} failed:`,
        error?.message || error
      );
    }
  }

  return [];
}

function mapBreaksSyncRow(row) {
  const employeeId = String(
    firstValue(row, [
      "Employee_ID",
      "Employee ID",
      "ID",
      "employee_id",
    ]) || ""
  ).trim();

  const fullName = String(
    firstValue(row, [
      "Full_Name",
      "Full Name",
      "Employee",
      "Employee Name",
      "Name",
      "Agent",
    ]) || ""
  ).trim();

  const day = normalizeDayName(
    firstValue(row, ["Day", "Day_Name", "Day Name"])
  );

  if ((!employeeId && !fullName) || !day) {
    return null;
  }

  const firstBreak = splitTimeRange(
    firstValue(row, [
      "First Break",
      "First_Break",
      "Break 1",
      "Break_1",
    ])
  );

  const secondBreak = splitTimeRange(
    firstValue(row, [
      "Second Break",
      "Second_Break",
      "Break 2",
      "Break_2",
    ])
  );

  return {
    employeeId,
    fullName,
    payload: {
      breaks_by_day: {
        [day]: {
          first_break_start: firstBreak.start
            ? formatMilitaryTime(firstBreak.start)
            : "",
          first_break_end: firstBreak.end
            ? formatMilitaryTime(firstBreak.end)
            : "",
          second_break_start: secondBreak.start
            ? formatMilitaryTime(secondBreak.start)
            : "",
          second_break_end: secondBreak.end
            ? formatMilitaryTime(secondBreak.end)
            : "",
        },
      },
    },
  };
}

async function fetchBreaksSheetRows() {
  if (!WORKFORCE_SYNC_SHEET_ID) return [];

  for (const sheetName of WORKFORCE_BREAKS_SHEET_NAMES) {
    const url = `https://docs.google.com/spreadsheets/d/${WORKFORCE_SYNC_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;

    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) continue;

      const text = await response.text();
      if (!text || text.toLowerCase().includes("html")) continue;

      const rows = parseCsvText(text);
      const mappedRows = rows.map(mapBreaksSyncRow).filter(Boolean);
      if (mappedRows.length) return mappedRows;
    } catch (error) {
      console.warn(`Breaks sync sheet ${sheetName} failed:`, error?.message || error);
    }
  }

  return [];
}

function mapBalanceSyncRow(row) {
  const employeeId = String(firstValue(row, ["Employee_ID", "Employee ID", "ID"]) || "").trim();
  const fullName = String(firstValue(row, ["Full_Name", "Full Name", "Employee", "Employee Name", "Name"]) || "").trim();
  const sourceEmail = String(firstValue(row, ["Email", "Auth_Email", "Work Email"]) || "").trim();

  if (!employeeId && !fullName && !sourceEmail) return null;

  const payload = {};
  const setNumber = (field, keys) => {
    const value = firstValue(row, keys);
    if (String(value || "").trim() === "") return;
    const numericValue = Number(String(value).replace(/[^0-9.-]/g, ""));
    if (Number.isFinite(numericValue)) payload[field] = numericValue;
  };
setNumber("vacation_entitlement_days", [
  "vacation_entitlement_days",
  "Vacation_Entitlement_Days",
  "Vacation Entitlement Days"
]);

setNumber("vacation_taken_days", [
  "vacation_taken_days",
  "Vacation_Taken_Days",
  "Vacation Taken Days"
]);
  setNumber("pto_balance_days", [
  "pto_balance_days",
  "PTO_Balance_Days",
  "PTO Balance Days",

  "available_days",
  "Available_Days",
  "Available Days",

  "current_available_days",
  "Current_Available_Days",
  "Current Available Days"
]);
  setNumber("sick_balance_days", ["Sick_Balance_Days", "Sick Balance Days", "Sick Days"]);
  setNumber("vto_balance_days", ["VTO_Balance_Days", "VTO Balance Days", "VTO Days"]);
  setNumber("pto_balance", ["PTO_Balance", "PTO Balance", "PTO Hours"]);
  setNumber("sick_balance", ["Sick_Balance", "Sick Balance", "Sick Hours"]);
  setNumber("vto_balance", ["VTO_Balance", "VTO Balance", "VTO Hours"]);

  if (payload.pto_balance_days !== undefined && payload.pto_balance === undefined) payload.pto_balance = payload.pto_balance_days * 8;
  if (payload.sick_balance_days !== undefined && payload.sick_balance === undefined) payload.sick_balance = payload.sick_balance_days * 8;
  if (payload.vto_balance_days !== undefined && payload.vto_balance === undefined) payload.vto_balance = payload.vto_balance_days * 8;

  return { employeeId, fullName, sourceEmail, payload };
}

async function fetchBalanceSheetRows() {
  if (!WORKFORCE_SYNC_SHEET_ID) return [];

  for (const sheetName of WORKFORCE_BALANCES_SHEET_NAMES) {
    const url = `https://docs.google.com/spreadsheets/d/${WORKFORCE_SYNC_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;

    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) continue;

      const text = await response.text();
      if (!text || text.toLowerCase().includes("html")) continue;

      const rows = parseCsvText(text);
      const mappedRows = rows.map(mapBalanceSyncRow).filter(Boolean);
      if (mappedRows.length) return mappedRows;
    } catch (error) {
      console.warn(`Balance sync sheet ${sheetName} failed:`, error?.message || error);
    }
  }

  return [];
}

function buildEmployeeBreakRowsForSupabase(employeesList = []) {
  const rows = [];

  const cleanBreakTime = (value) => {
    if (!value || value === "Not Available" || value === "00:00" || value === "00:00:00") {
      return null;
    }
    return String(value).trim();
  };

  employeesList.forEach((employee) => {
    const breaksByDay = employee.breaks_by_day || {};

    WEEK_DAYS.forEach((day) => {
      const dayBreaks = breaksByDay[day] || {};

      rows.push({
        employee_id: String(employee.id || employee.employee_id || ""),
        employee_name: employee.full_name || "",
        day_name: day,

        
        first_break_start: cleanBreakTime(dayBreaks.first_break_start),
        first_break_end: cleanBreakTime(dayBreaks.first_break_end),

        second_break_start: cleanBreakTime(dayBreaks.second_break_start),
        second_break_end: cleanBreakTime(dayBreaks.second_break_end),

        source: "Magnemite Workforce Planning",
        updated_at: new Date().toISOString()
      });
    });
  });

  return rows.filter((item) => item.employee_id && item.day_name);
}

function mergeWorkforceRowsIntoEmployees(currentEmployees, workforceRows, options = {}) {
  const { importMissing = true } = options;

  if (!Array.isArray(workforceRows) || !workforceRows.length) {
    return { employees: currentEmployees, updatedCount: 0, importedCount: 0, missingCount: 0 };
  }

  let updatedCount = 0;
  let importedCount = 0;
  const matchedRosterKeys = new Set();
  const usedEmployeeIds = new Set(currentEmployees.map((employee) => String(employee.id || "").trim()).filter(Boolean));

  const normalizeName = (value) => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  const normalizeKey = (value) => String(value || "").trim().toLowerCase();
  const makeRosterKey = (row) => normalizeKey(row.employeeId) || normalizeName(row.fullName) || normalizeKey(row.sourceEmail);

  const byId = new Map();
  const byName = new Map();
  const byEmail = new Map();

  workforceRows.forEach((row) => {
    if (row.employeeId) byId.set(normalizeKey(row.employeeId), row);
    if (row.fullName) byName.set(normalizeName(row.fullName), row);
    if (row.sourceEmail) byEmail.set(normalizeKey(row.sourceEmail), row);
  });

  const buildSafePayload = (payload = {}) =>
    WORKFORCE_SYNC_ALLOWED_FIELDS.reduce((clean, field) => {
      if (payload[field] !== undefined && payload[field] !== null && payload[field] !== "") {
        clean[field] = payload[field];
      }
      return clean;
    }, {});

  const employees = currentEmployees.map((employee) => {
    const matchedRow =
      byId.get(normalizeKey(employee.id)) ||
      byName.get(normalizeName(employee.full_name)) ||
      byEmail.get(normalizeKey(employee.email));

    if (!matchedRow) return employee;

    matchedRosterKeys.add(makeRosterKey(matchedRow));
    const safePayload = buildSafePayload(matchedRow.payload);
    if (!Object.keys(safePayload).length) return employee;

    updatedCount += 1;

    return {
      ...employee,
      ...safePayload,
      full_name: employee.full_name || matchedRow.fullName || employee.full_name,
      // Protected identity/auth fields below intentionally remain from the app database.
      id: employee.id,
      email: employee.email,
      temp_password: employee.temp_password,
      role: employee.role,
      access_level: employee.access_level,
      hire_date: employee.hire_date,
      birthday: employee.birthday,
      last_sync_date: getLocalDateKey(new Date()),
      last_sync_source: "New Team Roster(Lucho)",
    };
  });

  if (importMissing) {
    workforceRows.forEach((row) => {
      const rosterKey = makeRosterKey(row);
      if (!rosterKey || matchedRosterKeys.has(rosterKey)) return;

      const safePayload = buildSafePayload(row.payload);
      const generatedIdBase = row.employeeId || `ROSTER-${String(row.fullName || "EMPLOYEE").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24)}`;
      let generatedId = generatedIdBase;
      let counter = 1;
      while (usedEmployeeIds.has(String(generatedId).trim())) {
        counter += 1;
        generatedId = `${generatedIdBase}-${counter}`;
      }
      usedEmployeeIds.add(String(generatedId).trim());

      employees.push({
        id: generatedId,
        full_name: row.fullName || "Roster Employee Pending Name",
        email: "", // Protected identity field. Complete manually before login access is granted.
        country: safePayload.country || "",
        lob: safePayload.lob || "",
        department: safePayload.department || "",
        sub_department: safePayload.sub_department || "",
        role: "Agent",
        access_level: "Employee",
        supervisor: safePayload.supervisor || "",
        manager: safePayload.manager || "",
        hire_date: "",
        birthday: "",
        employment_status: safePayload.employment_status || "Active",
        employment_type: safePayload.employment_type || "Full-Time",
        off_days: safePayload.off_days || defaultOffDays,
        shift_start: safePayload.shift_start || "08:00",
        shift_end: safePayload.shift_end || "17:00",
        break_start: safePayload.break_start || "10:00",
        break_end: safePayload.break_end || "10:15",
        lunch_start: safePayload.lunch_start || "12:00",
        lunch_end: safePayload.lunch_end || "13:00",
        second_break_start: safePayload.second_break_start || "15:00",
        second_break_end: safePayload.second_break_end || "15:15",
        break_minutes: safeNumber(safePayload.break_minutes, 30),
        lunch_minutes: safeNumber(safePayload.lunch_minutes, 60),
        pto_balance: 0,
        sick_balance: 0,
        vto_balance: 0,
        pto_balance_days: 0,
        sick_balance_days: 0,
        vto_balance_days: 0,
        temp_password: "",
        notes: "Imported from New Team Roster(Lucho). Add email/access details manually before production login.",
        last_sync_date: getLocalDateKey(new Date()),
        last_sync_source: "New Team Roster(Lucho)",
        ...safePayload,
      });

      importedCount += 1;
      matchedRosterKeys.add(rosterKey);
    });
  }

  return {
    employees,
    updatedCount,
    importedCount,
    missingCount: Math.max(0, workforceRows.length - matchedRosterKeys.size),
  };
}

function buildScheduleVersionSyncRows(
  workforceRows = [],
  employeesList = []
) {
  /*
    Build employee lookup once.

    This avoids repeatedly searching the full
    employee list for every weekday.
  */
  const employeeById =
    new Map();

  employeesList.forEach(
    (employee) => {
      [
        employee.id,
        employee.employee_id,
        employee.Employee_ID,
        employee.supabase_employee_id,
      ]
        .map((value) =>
          String(
            value || ""
          ).trim()
        )
        .filter(Boolean)
        .forEach((employeeId) => {
          employeeById.set(
            employeeId,
            employee
          );
        });
    }
  );

  const rows = [];

  workforceRows.forEach(
    (workforceRow) => {
      const employeeId =
        String(
          workforceRow?.employeeId ||
          ""
        ).trim();

      if (!employeeId) {
        return;
      }

      const employee =
        employeeById.get(
          employeeId
        ) || null;

      const payload =
        workforceRow?.payload ||
        {};

      const scheduleDays =
        payload.schedule_days ||
        {};

      /*
        IMPORTANT:
        Some App_Schedules rows are incomplete.

        If Google contains no explicit weekday
        markers for an employee, do NOT create
        new effective-dated versions. This keeps
        the existing baseline intact instead of
        guessing a schedule.
      */
      const hasExplicitSchedule =
        WEEK_DAYS.some((day) => {
          const rawValue =
            scheduleDays[day] ??
            scheduleDays[
              day.toLowerCase()
            ] ??
            "";

          return (
            String(
              rawValue || ""
            ).trim() !== ""
          );
        });

      if (!hasExplicitSchedule) {
        return;
      }

      WEEK_DAYS.forEach(
        (day) => {
          const rawMarker =
            scheduleDays[day] ??
            scheduleDays[
              day.toLowerCase()
            ] ??
            "";

          const marker =
            String(
              rawMarker || ""
            )
              .trim()
              .toUpperCase();

          /*
            Do not invent a weekday if that
            particular source cell is blank.
          */
          if (!marker) {
            return;
          }

          const isScheduled =
            marker !== "OFF";

          const dayBreaks =
            employee
              ?.breaks_by_day?.[
                day
              ] || {};

          rows.push({
            employee_id:
              employeeId,

            employee_name:
              employee?.full_name ||
              workforceRow?.fullName ||
              "",

            day_name:
              day,

            lob:
              employee?.lob ||
              "",

            department:
              employee?.department ||
              "",

            supervisor:
              employee?.supervisor ||
              employee?.team_leader ||
              "",

            shift_start:
              isScheduled
                ? (
                    payload.shift_start ||
                    ""
                  )
                : null,

            shift_end:
              isScheduled
                ? (
                    payload.shift_end ||
                    ""
                  )
                : null,

            is_scheduled:
              isScheduled,

            off_days:
              payload.off_days ||
              employee?.off_days ||
              "",

            lunch_start:
              employee?.lunch_start ||
              null,

            lunch_end:
              employee?.lunch_end ||
              null,

            break_1_start:
              dayBreaks
                .first_break_start ||
              null,

            break_1_end:
              dayBreaks
                .first_break_end ||
              null,

            break_2_start:
              dayBreaks
                .second_break_start ||
              null,

            break_2_end:
              dayBreaks
                .second_break_end ||
              null,

            expected_productive_hours:
              payload
                .expected_productive_hours ??
              employee
                ?.expected_productive_hours ??
              null,

            source_schedule_key:
              `${employeeId}_${day}`,

            source:
              "Google Sheets: App_Schedules",
          });
        }
      );
    }
  );

  return rows;
}


/*
  Send the current App_Schedules snapshot to the
  server-side effective-dated schedule version API.

  This helper does not write directly to Supabase.
  The API performs the historical comparison and
  only creates a new version when the actual
  employee schedule has changed.
*/
async function syncEffectiveDatedScheduleVersions(
  rows,
  effectiveDate = getAppDateKey()
) {
const scheduleRows = Array.isArray(rows) ? rows : [];

  /*
    Effective-dated schedule versions are written securely
    by Google Apps Script / server-side synchronization.

    Magnemite's browser must never contain SCHEDULE_SYNC_SECRET.
    This function remains as a compatibility layer so existing
    roster synchronization logic does not break.
  */

  const result = {
    success: true,
    skipped: true,
    source: "Google Apps Script / server-side sync",
    effectiveDate,
    receivedCount: scheduleRows.length,
    insertedCount: 0,
    sameDayUpdatedCount: 0,
    closedCount: 0,
    unchangedCount: scheduleRows.length,
    changedCount: 0,
    duplicateOpenKeys: [],
  };

  console.log(
    "Effective-dated schedule write delegated to secure server-side sync:",
    result
  );

  return result;
}

function mergeBreakRowsIntoEmployees(currentEmployees, breakRows) {
  if (!Array.isArray(breakRows) || !breakRows.length) {
    return { employees: currentEmployees, updatedCount: 0, missingCount: 0 };
  }

  const byId = new Map();
  const byName = new Map();

  breakRows.forEach((row) => {
    if (row.employeeId) {
      const key = normalizeIdKey(row.employeeId);
      byId.set(key, [...(byId.get(key) || []), row]);
    }
    const rowName = row.fullName || row.employee_name || row.name;

if (rowName) {
      const key = normalizeNameKey(rowName);
      byName.set(key, [...(byName.get(key) || []), row]);
    }
  });

  let updatedCount = 0;
  let matchedCount = 0;

  const employees = currentEmployees.map((employee) => {
    const rows = byId.get(normalizeIdKey(employee.id)) || byName.get(normalizeNameKey(employee.full_name)) || [];
    if (!rows.length) return employee;

    matchedCount += rows.length;
    updatedCount += 1;

    const mergedBreaks = { ...(employee.breaks_by_day || {}) };
    rows.forEach((row) => {
      Object.entries(row.payload?.breaks_by_day || {}).forEach(([day, values]) => {
        const normalizedDay = normalizeDayName(day);
        if (normalizedDay) {
          mergedBreaks[normalizedDay] = { ...(mergedBreaks[normalizedDay] || {}), ...values };
        }
      });
    });

    return { ...employee, breaks_by_day: mergedBreaks, last_break_sync_date: getLocalDateKey(new Date()) };
  });

  return { employees, updatedCount, missingCount: Math.max(0, breakRows.length - matchedCount) };
}

function mergeBalanceRowsIntoEmployees(currentEmployees, balanceRows) {
  if (!Array.isArray(balanceRows) || !balanceRows.length) {
    return { employees: currentEmployees, updatedCount: 0, missingCount: 0 };
  }

  const byId = new Map();
  const byName = new Map();
  const byEmail = new Map();

  balanceRows.forEach((row) => {
    if (row.employeeId) byId.set(normalizeIdKey(row.employeeId), row);
    if (row.fullName) byName.set(normalizeNameKey(row.fullName), row);
    if (row.sourceEmail) byEmail.set(normalizeEmail(row.sourceEmail), row);
  });

  let updatedCount = 0;
  let matchedCount = 0;

  const employees = currentEmployees.map((employee) => {
    const row =
      byId.get(normalizeIdKey(employee.id)) ||
      byName.get(normalizeNameKey(employee.full_name)) ||
      byEmail.get(normalizeEmail(employee.email));

    if (!row) return employee;
    matchedCount += 1;
    updatedCount += 1;

    return { ...employee, ...row.payload, last_balance_sync_date: getLocalDateKey(new Date()) };
  });

  return { employees, updatedCount, missingCount: Math.max(0, balanceRows.length - matchedCount) };
}


const WEEK_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function normalizeOffDays(value) {
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
  return String(value || "")
    .split(/[,|;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatOffDays(value) {
  const days = normalizeOffDays(value);
  return days.length ? days.join(", ") : "None assigned";
}

const SCHEDULE_SOURCE_TIME_ZONE = "America/New_York";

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

function formatLogTimeForEmployee(value, employee) {
  if (!value) return "";

  const date = new Date(value);

  if (isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-US", {
    timeZone: getEmployeeTimeZone(employee),
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}
function formatLogTimeForInput(value, timeEntry, employeesList = []) {
  if (!value) return "";

  // Values already stored as HH:mm should not be converted again.
  const simpleTime = String(value).match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);

  if (simpleTime) {
    return `${String(Number(simpleTime[1])).padStart(2, "0")}:${simpleTime[2]}`;
  }

  // Locate the employee connected to this time log.
// Support both application and Supabase employee IDs.
const employee =
  employeesList.find((item) => {
    const employeeIds = [
      item.id,
      item.employee_id,
      item.supabase_employee_id,
    ]
      .map((value) =>
        String(value || "").trim()
      )
      .filter(Boolean);

    return employeeIds.includes(
      String(
        timeEntry?.employee_id || ""
      ).trim()
    );
  }) || {};

  const parsedDate = new Date(value);

  if (Number.isNaN(parsedDate.getTime())) {
    return "";
  }

  // Convert the stored Supabase timestamp into the employee's local timezone.
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: getEmployeeTimeZone(employee),
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsedDate);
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

function getScheduleChangePayload(request) {
  if (!request || request.type !== "Schedule Change") return {};

  // Future-proofing: if a schedule-change request is later submitted with explicit
  // schedule fields, only these approved fields can update the employee master schedule.
  return SCHEDULE_FIELDS.reduce((payload, field) => {
    if (request[field] !== undefined && request[field] !== "") payload[field] = request[field];
    return payload;
  }, {});
}

function todayDayName(timeZone = APP_TIME_ZONE, date = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
  }).format(date);
}

function isTodayOffDay(employee) {
  if (!employee) return false;

  const employeeTimeZone = getEmployeeTimeZone(employee);
  const todayName = todayDayName(employeeTimeZone).toLowerCase();

  return normalizeOffDays(employee.off_days).some(
    (day) => day.toLowerCase() === todayName
  );
}

function getAutoWorkClassification(
  employee,
  currentTime,
  effectiveSchedule = null
) {
  if (!employee) {
    return {
      category: "Working",
      approval: "Auto Logged",
      payableStatus: "Regular",
      locked: false,
      reason: "No employee selected",
    };
  }

  const nowMinutes =
    timeToMinutes(currentTime);

  const schedule =
    effectiveSchedule ||
    getStableSchedule(employee);

  const shiftStart =
    timeToMinutes(schedule.shift_start);

  const shiftEnd =
    timeToMinutes(schedule.shift_end);

  /*
    A valid Schedule_Exceptions row replaces the
    employee's normal off-day rule for that date.
  */
  const effectiveOffDay =
  schedule.is_scheduled === false &&
  !schedule.has_schedule_exception;

  if (effectiveOffDay) {
    return {
      category: "Off-Day Unscheduled",
      approval: "Pending Approval",
      payableStatus:
        "Pending Manager Approval",
      locked: true,
      reason:
        "Employee is scheduled off today",
    };
  }

  // A status change after midnight can still belong to yesterday's
  // approved overnight shift. Evaluate it before early-arrival rules.
  if (schedule.overnight_shift_from_prior_day) {
    if (nowMinutes !== null && shiftEnd !== null && nowMinutes > shiftEnd) {
      return {
        category: "Overtime",
        approval: "Pending",
        payableStatus: "Pending Manager Approval",
        locked: false,
        reason: "After approved overnight shift end",
      };
    }
    return {
      category: "Working",
      approval: "Auto Logged",
      payableStatus: "Regular",
      locked: false,
      reason: "Within approved overnight shift continuing from prior day",
    };
  }

  if (
    nowMinutes !== null &&
    shiftStart !== null &&
    nowMinutes <
      shiftStart -
        EARLY_SHIFT_START_GRACE_MINUTES
  ) {
    return {
      category: "Early Unscheduled",
      approval: "Pending Approval",
      payableStatus:
        "Pending Manager Approval",
      locked: true,
      reason:
        `Employee started more than ${EARLY_SHIFT_START_GRACE_MINUTES} minutes before scheduled shift`,
    };
  }

  // Overnight shifts end on the following calendar day. The local clock
  // cannot be compared directly to the next-day end as though it were today.
  const isOvernightShift =
    shiftStart !== null &&
    shiftEnd !== null &&
    shiftEnd < shiftStart;

  if (isOvernightShift) {
    // The start-day portion of an overnight shift (e.g. 19:00-23:59)
    // is regular, even though 19:00 is numerically greater than 03:00.
    if (nowMinutes !== null && nowMinutes >= shiftStart) {
      return {
        category: "Working",
        approval: "Auto Logged",
        payableStatus: "Regular",
        locked: false,
        reason: "Within approved overnight shift",
      };
    }
  }

  if (
    !isOvernightShift &&
    nowMinutes !== null &&
    shiftEnd !== null &&
    nowMinutes > shiftEnd
  ) {
    return {
      category: "Overtime",
      approval: "Pending",
      payableStatus:
        "Pending Manager Approval",
      locked: false,
      reason:
        "Auto overtime after scheduled shift end",
    };
  }

  return {
    category: "Working",
    approval: "Auto Logged",
    payableStatus: "Regular",
    locked: false,
    reason: schedule.has_schedule_exception
      ? "Within approved schedule exception"
      : "Within scheduled shift",
  };
}

function shouldSplitAutoOvertime(employee, endTime) {
  if (!employee || isTodayOffDay(employee)) return false;

  const schedule = getStableSchedule(employee);
  const endMinutes = timeToMinutes(endTime);
  const shiftEnd = timeToMinutes(schedule.shift_end);

  return endMinutes !== null && shiftEnd !== null && endMinutes > shiftEnd;
}



function getShiftStartOrNow(employee, time) {
  if (!employee) return time;

  const schedule = getStableSchedule(employee);
  const nowMinutes = timeToMinutes(time);
  const shiftStart = timeToMinutes(schedule.shift_start);

  if (
    nowMinutes !== null &&
    shiftStart !== null &&
    nowMinutes < shiftStart
  ) {
    return time;
  }

  return schedule.shift_start || time;
}

function buildShiftSummaryFromSchedule(schedule) {
  if (!schedule) {
    return {
      isOff: false,
      label: "No schedule",
      detail: "Schedule not available.",
    };
  }

  return {
    isOff: false,
    label: `${schedule.shift_start || "Not Available"} - ${
      schedule.shift_end || "Not Available"
    }`,
    detail:
      `First Break: ${
        schedule.break_start || "Not Available"
      } - ${
        schedule.break_end || "Not Available"
      } · Second Break: ${
        schedule.second_break_start || "Not Available"
      } - ${
        schedule.second_break_end || "Not Available"
      }`,
  };
}


function hasPendingScheduleOverride(
  requestsList = [],
  employeeId,
  dateValue
) {
  const normalizedEmployeeId = String(employeeId || "")
    .trim()
    .toLowerCase();

  const normalizedDate = formatDateOnly(dateValue);

  return requestsList.some((request) => {
    const requestEmployeeId = String(
      request.employee_id ||
      request.Employee_ID ||
      ""
    )
      .trim()
      .toLowerCase();

    const requestType = String(
      request.type ||
      request.request_type ||
      request.Request_Type ||
      ""
    )
      .trim()
      .toLowerCase();

    const requestStatus = String(
      request.status ||
      request.approval_status ||
      request.Status ||
      ""
    )
      .trim()
      .toLowerCase();

    return (
      requestEmployeeId === normalizedEmployeeId &&
      requestType === "schedule override" &&
      ["pending", "pending manager approval"].includes(
        requestStatus
      ) &&
      (!normalizedDate ||
        requestCoversDate(request, normalizedDate))
    );
  });
}

function buildScheduleOverrideRequest(
  employee,
  reason,
  dateValue = getEmployeeDateKey(employee)
) {
  const overrideDate =
    formatDateOnly(dateValue) ||
    getEmployeeDateKey(employee);

  return {
    id: cleanId("REQ"),
    employee_id: employee.id,
    employee_name: employee.full_name,
    type: "Schedule Override",
    start_date: overrideDate,
    end_date: overrideDate,
    hours: 0,
    requested_days: 0,
    reason,
    status: "Pending Manager Approval",
    manager:
      employee.supervisor ||
      employee.manager ||
      "",
    current_balance: "N/A",
    projected_balance: "N/A",
    requested_at: new Date().toISOString(),
  };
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

function hasApprovedScheduleOverride(
  requestsList = [],
  employeeId,
  dateValue = today
) {
  const normalizedEmployeeId = String(employeeId || "")
    .trim()
    .toLowerCase();

  const normalizedDate = formatDateOnly(dateValue);

  return requestsList.some((request) => {
    const requestEmployeeId = String(
      request.employee_id ||
      request.Employee_ID ||
      ""
    )
      .trim()
      .toLowerCase();

    const requestType = String(
      request.type ||
      request.request_type ||
      request.Request_Type ||
      ""
    )
      .trim()
      .toLowerCase();

    const requestStatus = String(
      request.status ||
      request.approval_status ||
      request.Status ||
      ""
    )
      .trim()
      .toLowerCase();

    return (
      requestEmployeeId === normalizedEmployeeId &&
      requestType === "schedule override" &&
      requestStatus === "approved" &&
      requestCoversDate(request, normalizedDate)
    );
  });
}

function showSickBalanceForCountry(country) {
  return String(country || "").toLowerCase() === "canada";
}

function requestDaysValue(request, employee = null) {
  const requestType = String(
    request?.type ||
      request?.request_type ||
      request?.Request_Type ||
      ""
  )
    .trim()
    .toLowerCase();

  // These request types do not consume leave balances.
  if (
    requestType === "day off due to swap" ||
    requestType === "schedule override" ||
    requestType === "schedule change"
  ) {
    return 0;
  }

  const fullDayLeaveTypes = [
  "pto",
  "pto - planned",
  "pto - unplanned",
  "vto",
  "vto - planned",
  "vto - unplanned",
  "sick leave",
  "paid leave",
  "unpaid leave",
];

  if (fullDayLeaveTypes.includes(requestType)) {
    /*
      IMPORTANT:
      Once a request has been submitted, requested_days
      is the saved source of truth.

      This prevents a previously correct 2-day request
      from being recalculated as 3 calendar days when
      a weekend/off-day falls inside the date range.
    */
    const storedRequestedDays = safeNumber(
      request?.requested_days ??
        request?.days,
      -1
    );

    if (storedRequestedDays >= 0) {
      return storedRequestedDays;
    }

    /*
      For a new/legacy request that does not yet contain
      requested_days, calculate from the date range.

      When the employee is available, their off-days
      are excluded.
    */
    const startDate = formatDateOnly(
      request?.start_date ||
        request?.Start_Date ||
        ""
    );

    const endDate = formatDateOnly(
      request?.end_date ||
        request?.End_Date ||
        request?.start_date ||
        request?.Start_Date ||
        ""
    );

    if (startDate && endDate) {
      return requestDaysInclusive(
        startDate,
        endDate,
        employee
      );
    }

    return 0;
  }

  return safeNumber(
    request?.requested_days ??
      request?.days ??
      0,
    0
  );
}

function employeeMonthlyAttendance(employee, timeEntries = [], requests = []) {
  const monthKey = getEmployeeDateKey(employee).slice(0, 7);
  const entries = timeEntries.filter((entry) => entry.employee_id === employee?.id && String(entry.date || "").startsWith(monthKey));
  const approvedRequests = requests.filter((request) => request.employee_id === employee?.id && request.status === "Approved" && String(request.start_date || "").startsWith(monthKey));
  const sickApproved = approvedRequests.filter((request) => request.type === "Sick Leave");
  const ptoApproved = approvedRequests.filter((request) =>
  [
    "PTO",
    "PTO - Planned",
    "PTO - Unplanned",
  ].includes(request.type)
);

const vtoApproved = approvedRequests.filter((request) =>
  [
    "VTO",
    "VTO - Planned",
    "VTO - Unplanned",
  ].includes(request.type)
);
  return {
    monthLabel: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    workingHours: entries.filter((entry) => entry.category === "Working").reduce((sum, entry) => sum + minutesBetween(entry.category_start, entry.category_end), 0) / 60,
    sickApprovedDays: sickApproved.reduce((sum, request) => sum + requestDaysValue(request), 0),
    ptoApprovedDays: ptoApproved.reduce((sum, request) => sum + requestDaysValue(request), 0),
    vtoApprovedDays: vtoApproved.reduce((sum, request) => sum + requestDaysValue(request), 0),
    approvedRequests: approvedRequests.slice(0, 6),
  };
}
function isDemoEmployee(employee) {
  const employeeId = String(
    employee?.employee_id ||
    employee?.Employee_ID ||
    employee?.id ||
    ""
  )
    .trim()
    .toUpperCase();

  const fullName = String(
    employee?.full_name ||
    employee?.employee_name ||
    employee?.name ||
    ""
  )
    .trim()
    .toLowerCase();

  const email = normalizeEmail(
    employee?.email ||
    employee?.employee_email ||
    ""
  );

  return (
    employeeId.startsWith("EMP-") ||
    fullName.startsWith("sample ") ||
    fullName === "system admin" ||
    fullName === "executive user" ||
    DEMO_ACCOUNTS.some(
      (account) =>
        normalizeEmail(account.email) === email
    )
  );
}

function isActiveEmployee(employee) {
  const status = String(
    employee?.employment_status ||
      employee?.status ||
      ""
  )
    .trim()
    .toLowerCase();

  const fullName = String(
    employee?.full_name ||
      employee?.name ||
      ""
  ).trim();

  const employeeId = String(
    employee?.employee_id ||
      employee?.Employee_ID ||
      employee?.id ||
      ""
  ).trim();

  const isPlaceholderName =
    !fullName ||
    fullName.toLowerCase() ===
      "roster employee pending name";

  const hasValidIdentity =
    Boolean(employeeId) &&
    Boolean(fullName) &&
    !isPlaceholderName;

  return (
    status === "active" &&
    hasValidIdentity &&
    !isDemoEmployee(employee)
  );
}
function applyMagnemiteScopeToEmployees(
  employeesList = [],
  scopeRows = []
) {
  const byId = new Map();
  const byName = new Map();

  scopeRows.forEach((row) => {
    const employeeId = normalizeIdKey(
      row.employee_id ||
      row.Employee_ID ||
      ""
    );

    const employeeName = normalizeNameKey(
      row.employee_name ||
      row.Employee_Name ||
      ""
    );

    if (employeeId) {
      byId.set(employeeId, row);
    }

    if (employeeName) {
      byName.set(employeeName, row);
    }
  });

  return employeesList.map((employee) => {
    const employeeId = normalizeIdKey(
      employee.id ||
      employee.employee_id ||
      ""
    );

    const employeeName = normalizeNameKey(
      employee.full_name ||
      employee.employee_name ||
      ""
    );

    const scope =
      byId.get(employeeId) ||
      byName.get(employeeName) ||
      null;

    if (!scope) {
      return {
        ...employee,
        display_mode: "Default",
        searchable: true,
        include_attendance_email: true,
      };
    }

    const displayMode = String(
      scope.display_mode ||
      "Default"
    ).trim();

    const searchable =
      String(
        scope.searchable || "Yes"
      )
        .trim()
        .toLowerCase() !== "no";

    const includeAttendanceEmail =
      String(
        scope.include_attendance_email ||
        "Yes"
      )
        .trim()
        .toLowerCase() !== "no";

    return {
      ...employee,

      raw_lob:
        employee.lob || "",

      raw_department:
        employee.department || "",

      raw_sub_department:
        employee.sub_department || "",

      display_mode:
        displayMode,

      searchable,

      include_attendance_email:
        includeAttendanceEmail,

      lob:
        String(
          scope.display_lob ||
          employee.lob ||
          ""
        ).trim(),

      department:
        String(
          scope.display_department ||
          employee.department ||
          ""
        ).trim(),

      sub_department:
        String(
          scope.display_sub_department ||
          employee.sub_department ||
          ""
        ).trim(),
    };
  });
}

function normalizeAccessRole(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();

  if (!normalized) {
    return "Employee";
  }

  if (normalized === "executive") {
    return "Executive";
  }

  if (normalized === "admin") {
    return "Admin";
  }

  if (normalized === "hr") {
    return "HR";
  }

  if (normalized === "payroll") {
    return "Payroll";
  }

  if (normalized === "reporting") {
    return "Reporting";
  }

  if (normalized === "approvals") {
    return "Approvals";
  }

  if (
    normalized === "tl" ||
    normalized.includes("team lead") ||
    normalized.includes("team leader") ||
    normalized.includes("supervisor")
  ) {
    return "TL";
  }

  if (
    normalized === "manager" ||
    normalized.includes("manager")
  ) {
    return "Manager";
  }

  if (
    normalized === "employee" ||
    normalized === "agent"
  ) {
    return "Employee";
  }

  return "Employee";
}

function hasAdminAccess(employee) {
  const accessRole = normalizeAccessRole(
    employee?.access_level ||
    employee?.role
  );

  return [
    "TL",
    "Manager",
    "Approvals",
    "Reporting",
    "HR",
    "Payroll",
    "Admin",
    "Executive",
  ].includes(accessRole);
}

function getAccessProfile(employee) {
  const key = normalizeAccessRole(
    employee?.access_level ||
    employee?.role
  );

  return (
    ROLE_ACCESS_PROFILES[key] ||
    ROLE_ACCESS_PROFILES.Employee
  );
}

function balanceDays(employee, type) {
  if (!employee) return 0;

  if (
    [
      "PTO",
      "PTO - Planned",
      "PTO - Unplanned",
    ].includes(type)
  ) {
    return safeNumber(
      employee.pto_balance_days ??
        safeNumber(employee.pto_balance, 0) / 8,
      0
    );
  }

  if (type === "Sick Leave") {
    return safeNumber(
      employee.sick_balance_days ??
        safeNumber(employee.sick_balance, 0) / 8,
      0
    );
  }

  if (
    [
      "VTO",
      "VTO - Planned",
      "VTO - Unplanned",
    ].includes(type)
  ) {
    return safeNumber(
      employee.vto_balance_days ??
        safeNumber(employee.vto_balance, 0) / 8,
      0
    );
  }

  return 0;
}

function balanceFieldDays(type) {
  if (
    [
      "PTO",
      "PTO - Planned",
      "PTO - Unplanned",
    ].includes(type)
  ) {
    return "pto_balance_days";
  }

  if (type === "Sick Leave") {
    return "sick_balance_days";
  }

  if (
    [
      "VTO",
      "VTO - Planned",
      "VTO - Unplanned",
    ].includes(type)
  ) {
    return "vto_balance_days";
  }

  return null;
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

function getPayrollPeriodRange(
  monthKey,
  period
) {
  const cleanMonth =
    String(monthKey || today.slice(0, 7));

  const [year, month] =
    cleanMonth.split("-").map(Number);

  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month)
  ) {
    return {
      startDate: "",
      endDate: "",
      label: "",
    };
  }

  const lastDay =
    new Date(year, month, 0).getDate();

  const startDay =
    period === "second" ? 16 : 1;

  const endDay =
    period === "second" ? lastDay : 15;

  const pad = (value) =>
    String(value).padStart(2, "0");

  const startDate =
    `${year}-${pad(month)}-${pad(startDay)}`;

  const endDate =
    `${year}-${pad(month)}-${pad(endDay)}`;

  const monthLabel =
    new Date(
      year,
      month - 1,
      1
    ).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });

  return {
    startDate,
    endDate,
    label:
      `${monthLabel} · ` +
      `${startDay}-${endDay}`,
  };
}

function employeeLiveStatus(
  employee,
  timeEntries = [],
  effectiveSchedule = null
) {
  if (!employee) {
    return {
      status: "Offline",
      color: "gray",
      note: "Employee not found",
    };
  }

  const employeeDate =
    getEmployeeDateKey(employee);

  const employeeLogsToday = timeEntries
    .filter((entry) => {
      const sameEmployee =
        String(entry.employee_id || "") ===
        String(employee.id || employee.employee_id || "");

      const entryDate = String(
        entry.date ||
        entry.clock_in ||
        entry.category_start ||
        entry.created_at ||
        ""
      ).slice(0, 10);

      return (
        sameEmployee &&
        entryDate === employeeDate
      );
    })
    .sort((a, b) => {
      const aValue =
        a.category_start ||
        a.clock_in ||
        a.created_at ||
        "";

      const bValue =
        b.category_start ||
        b.clock_in ||
        b.created_at ||
        "";

      const aTime = new Date(aValue).getTime();
      const bTime = new Date(bValue).getTime();

      /*
        If timestamps cannot be parsed, retain the original
        array order rather than causing an invalid comparison.
      */
      if (
        Number.isNaN(aTime) ||
        Number.isNaN(bTime)
      ) {
        return 0;
      }

      return bTime - aTime;
    });

  /*
    A live status must be an open time log.
    Closed historical rows must never control the dashboard.
  */
  const openLog = employeeLogsToday.find(
    (entry) =>
      !entry.clock_out &&
      !entry.category_end
  );

  if (!openLog) {
  if (
    effectiveSchedule?.is_scheduled === false &&
    !effectiveSchedule?.has_schedule_exception
  ) {
    return {
      status: "Off Day",
      color: "gray",
      note: "Scheduled off",
    };
  }

    return {
      status: "Offline",
      color: "gray",
      note: "No active status",
    };
  }

  const status =
    openLog.category ||
    openLog.status ||
    "Working";

  if (status === "Working") {
    return {
      status: "Working",
      color: "green",
      note: "Currently working",
    };
  }

  if (
    ["Break", "Bathroom"].includes(status)
  ) {
    return {
      status,
      color: "yellow",
      note: "Away from production",
    };
  }

  if (
    [
      "Meeting",
      "Training",
      "Coaching",
      "System Issue",
    ].includes(status)
  ) {
    return {
      status,
      color: "blue",
      note: "Currently in assigned status",
    };
  }

  if (
    [
      "Overtime",
      "Early Unscheduled",
      "Off-Day Unscheduled",
    ].includes(status)
  ) {
    return {
      status,
      color: "red",
      note: "Requires review",
    };
  }

  return {
    status,
    color: "gray",
    note: "Active status",
  };
}

function requestStatusSummary(requestsList = []) {
  return {
    total: requestsList.length,
    pending: requestsList.filter((r) => ["Pending", "Pending Manager Approval"].includes(r.status)).length,
    approved: requestsList.filter((r) => r.status === "Approved").length,
    denied: requestsList.filter((r) => r.status === "Denied").length,
  };
}

function buildGoogleUrl(params = {}) {
  const base = String(GOOGLE_API_URL || "").trim();
  const connector = base.includes("?") ? "&" : "?";
  return `${base}${connector}${new URLSearchParams(params).toString()}`;
}

function googleJsonp(params = {}) {
  return new Promise((resolve, reject) => {
    if (!GOOGLE_API_URL) {
      reject(new Error("Google API URL is missing."));
      return;
    }

    const callbackName =
      "candoHrCallback_" +
      Date.now() +
      "_" +
      Math.floor(Math.random() * 100000);

    window[callbackName] = (data) => {
      clearTimeout(timeout);

      delete window[callbackName];

      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }

      resolve(data);
    };

    const script = document.createElement("script");

    const separator = GOOGLE_API_URL.includes("?") ? "&" : "?";

    const query = new URLSearchParams({
      ...params,
      callback: callbackName,
    }).toString();

    const timeout = setTimeout(() => {
      delete window[callbackName];

      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }

      reject(new Error("Google Sheets request timed out."));
    }, 30000);

    script.onerror = () => {
      clearTimeout(timeout);

      delete window[callbackName];

      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }

      reject(new Error("Google Sheets JSONP request failed."));
    };

    script.src = `${GOOGLE_API_URL}${separator}${query}`;

    document.body.appendChild(script);
  });
}

async function googleJsonpWithRetry(params = {}, attempts = 2) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await googleJsonp(params);
    } catch (error) {
      lastError = error;
      console.warn(`Google Sheets attempt ${attempt} failed:`, error?.message || error);
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 900 * attempt));
      }
    }
  }
  throw lastError || new Error("Google Sheets request failed.");
}

async function googleGetDatabase() {
    if (
    !LEGACY_GOOGLE_DATABASE_BOOTSTRAP_ENABLED ||
    !GOOGLE_API_URL ||
    GOOGLE_API_URL.includes(
      "PASTE_YOUR_WORKING"
    )
  ) {
    return null;
  }
  try {
    const responseData = await googleJsonpWithRetry({ action: "getAll" }, 2);
    console.log("Google Sheets GET result:", responseData);
    console.log("SCHEDULE DATA SOURCE DEBUG", {
  schedules: responseData?.data?.schedules,
  employeeSchedules: responseData?.data?.employee_schedules,
  topLevelEmployeeSchedules: responseData?.employee_schedules,
});
    return responseData?.success ? responseData.data : null;
  } catch (error) {
    console.error("Google Sheets GET error:", error);
    return null;
  }
}

async function googleAddRow(tab, data) {
  if (!GOOGLE_API_URL || GOOGLE_API_URL.includes("PASTE_YOUR_WORKING")) {
    console.warn("Google API URL is missing. Running in local demo mode.");
    return null;
  }

  try {
    const result = await googleJsonp({
      action: "addRow",
      tab,
      payload: JSON.stringify(data),
    });

    console.log("Google Sheets addRow result:", result);

    if (!result?.success) {
      console.warn(`Google Sheets write failed: ${result?.message || "Unknown error"}`);
    }

    return result;
    } catch (error) {
    console.warn("Google Sheets addRow skipped; Supabase is source of truth for time logs.", error);
    return null;
  }
}

async function googleUpdateRow(tab, idColumn, idValue, data) {
  if (!GOOGLE_API_URL || GOOGLE_API_URL.includes("PASTE_YOUR_WORKING")) {
    console.warn("Google API URL is missing. Google Sheets mirror skipped.");
    return null;
  }

  try {
    const result = await googleJsonp({
      action: "updateRow",
      tab,
      idColumn,
      idValue,
      payload: JSON.stringify(data),
    });

    console.log("Google Sheets updateRow result:", result);

    if (!result?.success) {
      console.warn(
        `Google Sheets mirror update failed: ${
          result?.message || "Unknown error"
        }`
      );
    }

    return result;
  } catch (error) {
    console.warn(
      "Google Sheets mirror update skipped:",
      error?.message || error
    );

    return null;
  }
}

async function googleDeleteRow(tab, idColumn, idValue) {
  if (!GOOGLE_API_URL || GOOGLE_API_URL.includes("PASTE_YOUR_WORKING")) {
    console.warn("Google API URL is missing. Running in local demo mode.");
    return null;
  }

  try {
    const result = await googleJsonp({
      action: "deleteRow",
      tab,
      idColumn,
      idValue,
    });

    console.log("Google Sheets deleteRow result:", result);

    if (!result?.success) {
      alert(`Google Sheets delete failed: ${result?.message || "Unknown error"}`);
    }

    return result;
  } catch (error) {
    console.error("Google Sheets deleteRow error:", error);
    alert(`Google Sheets connection error: ${error.message}`);
    return null;
  }
}


async function supabaseInsert(
  table,
  payload,
  context = "Supabase insert"
) {
  if (!supabase) {
    throw new Error(
      `${context}: Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.`
    );
  }

  const rows = Array.isArray(payload)
    ? payload
    : [payload];

  console.log(`${context} payload:`, rows);

  const { data, error } = await supabase
    .from(table)
    .insert(rows)
    .select();

  if (error) {
    console.error(
      `${context} failed on ${table}:`,
      error
    );

    throw new Error(
      `${context} failed: ${error.message}`
    );
  }

  if (!data?.length) {
    throw new Error(
      `${context} failed: Supabase did not return the saved row.`
    );
  }

  console.log(
    `${context} saved to ${table}:`,
    data
  );

  return data;
}
function toSupabaseTimestamp(dateValue, timeValue) {
  const cleanDate = formatDateOnly(dateValue || today) || today;
  const cleanTime = formatMilitaryTime(timeValue || "00:00") || "00:00";
  return `${cleanDate}T${cleanTime}:00`;
}

function localDateTimeToUtcIso(
  dateKey,
  timeKey,
  timeZone
) {
  const cleanDate = formatDateOnly(dateKey);

  const cleanTime =
    formatMilitaryTime(timeKey || "23:59") ||
    "23:59";

  if (!cleanDate) {
    return new Date().toISOString();
  }

  const [year, month, day] =
    cleanDate.split("-").map(Number);

  const [hour, minute] =
    cleanTime.split(":").map(Number);

  const initialUtcGuess = new Date(
    Date.UTC(
      year,
      month - 1,
      day,
      hour,
      minute,
      0
    )
  );

  const offsetMinutes =
    getTimeZoneOffsetMinutes(
      timeZone,
      initialUtcGuess
    );

  return new Date(
    initialUtcGuess.getTime() -
      offsetMinutes * 60000
  ).toISOString();
}

function mapTimeEntryToSupabaseLog(
  entry,
  employee = {}
) {
  return {
    app_log_id: String(
      entry.app_log_id ||
        entry.id ||
        ""
    ),

    employee_id: String(
      entry.employee_id ||
        employee.id ||
        ""
    ),

    employee_email:
      entry.employee_email ||
      employee.email ||
      employee.auth_email ||
      "",

    employee_name:
      entry.employee_name ||
      employee.full_name ||
      "",

      date: formatDateOnly(
  entry.date ||
    entry.clock_in ||
    entry.category_start ||
    today
),

    status:
      entry.category ||
      entry.status ||
      "Working",

    sub_status:
      entry.sub_status ||
      entry.subStatus ||
      "",

    disposition_note:
      entry.disposition_note ||
      entry.dispositionNote ||
      "",

    clock_in: toSupabaseTimestamp(
      entry.date,
      entry.category_start ||
        entry.clock_in
    ),

    clock_out:
      entry.category_end ||
      entry.clock_out
        ? toSupabaseTimestamp(
            entry.date,
            entry.category_end ||
              entry.clock_out
          )
        : null,

    break_start:
      entry.category === "Break"
        ? toSupabaseTimestamp(
            entry.date,
            entry.category_start
          )
        : null,

    break_end:
      entry.category === "Break" &&
      entry.category_end
        ? toSupabaseTimestamp(
            entry.date,
            entry.category_end
          )
        : null,

    category_start:
      entry.category_start
        ? toSupabaseTimestamp(
            entry.date,
            entry.category_start
          )
        : null,

    category_end:
      entry.category_end
        ? toSupabaseTimestamp(
            entry.date,
            entry.category_end
          )
        : null,

    duration_minutes:
      minutesBetween(
        entry.category_start,
        entry.category_end
      ),

    approval_status:
      entry.approved ||
      "Pending",

    payable_status:
      entry.payable_status ||
      "",

    notes:
      entry.notes ||
      "",

    lob:
      entry.lob ||
      employee.lob ||
      "",

    department:
      entry.department ||
      employee.department ||
      "",

    sub_department:
      entry.sub_department ||
      employee.sub_department ||
      "",
  };
}

function mapRequestToSupabaseRequest(item, employee = {}) {
  return {
    app_request_id: String(item.id || ""),
    employee_id: String(item.employee_id || employee.id || ""),
    employee_email: employee.email || item.employee_email || "",
    employee_name: item.employee_name || employee.full_name || "",
    request_type: item.type || item.request_type || "PTO",
    start_date: formatDateOnly(item.start_date || today),
    end_date: formatDateOnly(item.end_date || item.start_date || today),
    requested_hours: null,
    requested_days: safeNumber(item.requested_days ?? item.days ?? item.hours ?? item.requested_hours, 0),
    reason: item.reason || "",
    status: item.status || "Pending",
    manager_notes: item.reason || item.manager_notes || "",
    approved_at: item.status === "Approved" ? new Date().toISOString() : null,
    approved_by: item.status === "Approved" ? item.manager || "" : null,
  };
}

function mapEmailToSupabaseQueue({ recipient, subject, body, status = "Pending" }) {
  return {
    recipient: recipient || "",
    subject: subject || "HR Workforce Notification",
    body: body || "",
    status,
  };
}


async function updateSupabaseRequestDecision(localRequest, status, approverEmail, notes = "") {
  if (!supabase || !localRequest) return null;

  const updatePayload = {
    status,
    manager_notes: notes || localRequest.reason || "",
    approved_at: new Date().toISOString(),
    approved_by: approverEmail || "",
  };

  const matchByAppId = await supabase
    .from("requests")
    .update(updatePayload)
    .eq("app_request_id", String(localRequest.id || ""))
    .select();

  if (!matchByAppId.error && matchByAppId.data?.length) {
    console.log("Supabase request status updated by app_request_id:", matchByAppId.data);
    return matchByAppId.data;
  }

  const matchByFields = await supabase
    .from("requests")
    .update(updatePayload)
    .eq("employee_email", String(localRequest.employee_email || localRequest.email || "").toLowerCase() || String(localRequest.employee_email || ""))
    .eq("request_type", localRequest.type || localRequest.request_type || "PTO")
    .eq("start_date", formatDateOnly(localRequest.start_date || today))
    .eq("end_date", formatDateOnly(localRequest.end_date || localRequest.start_date || today))
    .eq("status", "Pending")
    .select();

  if (matchByFields.error) {
    console.error("Supabase request status update failed:", matchByFields.error);
    return null;
  }

  console.log("Supabase request status updated by fallback fields:", matchByFields.data);
  return matchByFields.data;
}

function mapApprovalToSupabaseApproval({ request, approverEmail, status, notes }) {
  return {
    app_request_id: String(request?.id || ""),
    employee_id: String(request?.employee_id || ""),
    employee_email: String(request?.employee_email || request?.email || ""),
    employee_name: request?.employee_name || "",
    request_type: request?.type || request?.request_type || "Request",
    approver_email: approverEmail || "",
    action: status || "Updated",
    notes: notes || "",
  };
}

function firstKnownValue(row, keys, fallback = "") {
  for (const key of keys) {
    if (row && row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== "") return row[key];
  }
  return fallback;
}

function keyForEmployeeRecord(row = {}) {
  return normalizeEmail(row.email || row.employee_email || row.Auth_Email) || String(row.employee_id || row.Employee_ID || row.id || "").trim().toLowerCase() || String(row.full_name || row.Full_Name || row.name || "").trim().toLowerCase();
}

function buildIndex(rows = []) {
  const index = new Map();
  rows.forEach((row) => {
    const keys = [
      normalizeEmail(row.email || row.employee_email || row.Auth_Email),
      String(row.employee_id || row.Employee_ID || row.id || "").trim().toLowerCase(),
      String(row.full_name || row.Full_Name || row.name || "").trim().toLowerCase(),
    ].filter(Boolean);
    keys.forEach((key) => index.set(key, row));
  });
  return index;
}

function mapSupabaseEmployee(row = {}, balance = {}, schedule = {}, base = {}) {
  const accessLevel = firstKnownValue(row, ["access_level", "role", "profile"], firstKnownValue(base, ["access_level", "role"], "Employee"));
  const role = accessLevel === "Employee" ? "Agent" : accessLevel;
  const appEmployeeId = firstKnownValue(base, ["id", "employee_id", "Employee_ID"], firstKnownValue(row, ["employee_id", "Employee_ID"], row.id || cleanId("EMP")));
  return {
    id: appEmployeeId,
    employee_id: appEmployeeId,
    supabase_employee_id: firstKnownValue(row, ["employee_id", "Employee_ID"], row.id || ""),
    full_name: firstKnownValue(row, ["full_name", "name", "employee_name", "Full_Name"], "Unnamed Employee"),
    email: firstKnownValue(row, ["email", "employee_email", "Auth_Email"], ""),
    country: firstKnownValue(
  row,
  ["country", "country_code"],
  firstKnownValue(
    base,
    ["country"],
    ""
  )
),
    lob: firstKnownValue(row, ["lob", "LOB"], "GoDay"),
    department: firstKnownValue(row, ["department", "area"], firstKnownValue(row, ["team"], "Operations")),
    sub_department: firstKnownValue(row, ["sub_department", "subDepartment", "queue", "team"], ""),
    role,
    access_level: accessLevel,
    payroll_tab_access: row.payroll_tab_access === true,
    supervisor: firstKnownValue(row, ["supervisor", "team_leader", "team_lead", "tl"], ""),
    manager: firstKnownValue(row, ["manager", "operations_manager"], ""),
    hire_date: formatDateOnly(firstKnownValue(row, ["hire_date", "start_date", "date_of_hire"], "")),
    birthday: formatDateOnly(firstKnownValue(row, ["birthday", "birth_date", "date_of_birth"], "")),
    employment_status: firstKnownValue(row, ["employment_status", "status"], "Active"),
    termination_date: formatDateOnly(firstKnownValue(row, ["termination_date"], "")),
    employment_type: firstKnownValue(row, ["employment_type", "type"], "Full-Time"),
    off_days: firstKnownValue(schedule, ["off_days", "Off_Days"], firstKnownValue(row, ["off_days", "Off_Days"], defaultOffDays)),
    shift_start: formatMilitaryTime(firstKnownValue(schedule, ["shift_start", "start_time"], firstKnownValue(row, ["shift_start", "Shift_Start"], "08:00"))),
    shift_end: formatMilitaryTime(firstKnownValue(schedule, ["shift_end", "end_time"], firstKnownValue(row, ["shift_end", "Shift_End"], "17:00"))),
    break_start: formatMilitaryTime(firstKnownValue(schedule, ["break_start", "break_1_start"], firstKnownValue(row, ["break_start", "Break_1_Start"], "10:00"))),
    break_end: formatMilitaryTime(firstKnownValue(schedule, ["break_end", "break_1_end"], firstKnownValue(row, ["break_end", "Break_1_End"], "10:15"))),
    lunch_start: formatMilitaryTime(firstKnownValue(schedule, ["lunch_start"], firstKnownValue(row, ["lunch_start", "Lunch_Start"], "12:00"))),
    lunch_end: formatMilitaryTime(firstKnownValue(schedule, ["lunch_end"], firstKnownValue(row, ["lunch_end", "Lunch_End"], "13:00"))),
    second_break_start: formatMilitaryTime(firstKnownValue(schedule, ["second_break_start", "break_2_start"], firstKnownValue(row, ["second_break_start", "Break_2_Start"], "15:00"))),
    second_break_end: formatMilitaryTime(firstKnownValue(schedule, ["second_break_end", "break_2_end"], firstKnownValue(row, ["second_break_end", "Break_2_End"], "15:15"))),
    break_minutes: safeNumber(firstKnownValue(schedule, ["break_minutes"], firstKnownValue(row, ["break_minutes"], 60)), 60),
    lunch_minutes: safeNumber(firstKnownValue(schedule, ["lunch_minutes"], firstKnownValue(row, ["lunch_minutes"], 60)), 60),
    pto_balance_status: classifyPtoSnapshot(balance),
    pto_balance: safeNumber(firstKnownValue(balance, ["available_hours_reference", "available_hours", "pto_balance", "pto_hours", "vacation_hours"], firstKnownValue(row, ["pto_balance"], 0)), 0),
    sick_balance: safeNumber(firstKnownValue(balance, ["sick_balance", "sick_hours"], firstKnownValue(row, ["sick_balance"], 0)), 0),
    vto_balance: safeNumber(firstKnownValue(balance, ["approved_vto_hours", "vto_balance", "vto_hours"], firstKnownValue(row, ["vto_balance"], 0)), 0),
pto_balance_days: safeNumber(
  firstKnownValue(
    balance,
    [
      "pto_balance_days",
      "available_days",
      "current_available_days",
      "vacation_balance_days",
      "available_days_reference",
      "vacation_days",
    ],
    firstKnownValue(
      row,
      ["pto_balance_days", "available_days"],
      0
    )
  ),
  0
),
    sick_balance_days: safeNumber(firstKnownValue(balance, ["approved_sick_days", "sick_balance_days", "sick_days", "available_sick_days", "sick_available_days"], firstKnownValue(row, ["sick_balance_days", "sick_days"], 0)), 0),
    vto_balance_days: safeNumber(firstKnownValue(balance, ["vto_balance_days", "vto_days"], firstKnownValue(row, ["vto_balance_days", "vto_days"], 0)), 0),
    tenure_days: safeNumber(firstKnownValue(balance, ["days_active", "tenure_days"], firstKnownValue(row, ["days_active", "tenure_days"], 0)), 0),
    off_day_approved: false,
    notes: firstKnownValue(row, ["notes"], ""),
    temp_password: firstKnownValue(row, ["temp_password", "temporary_password", "Auth_Password"], DEFAULT_LOGIN_PASSWORD),
    temporary_password: firstKnownValue(row, ["temporary_password", "temp_password", "Auth_Password"], DEFAULT_LOGIN_PASSWORD),
    must_change_password: normalizeBoolean(row.must_change_password) || normalizeBoolean(row.force_password_change) || normalizeBoolean(row.requires_password_reset),
    force_password_change: normalizeBoolean(row.force_password_change) || normalizeBoolean(row.must_change_password) || normalizeBoolean(row.requires_password_reset),
    requires_password_reset: normalizeBoolean(row.requires_password_reset) || normalizeBoolean(row.force_password_change) || normalizeBoolean(row.must_change_password),
    password_last_updated: firstKnownValue(row, ["password_last_updated"], ""),
  };
}

function mergeSupabaseEmployeeData(baseEmployees = [], supabaseEmployees = [], balances = [], schedules = []) {
  const balanceIndex = buildIndex(balances);
  const scheduleIndex = buildIndex(schedules);
  const baseIndex = buildIndex(baseEmployees);
  const merged = [];
  const used = new Set();

  supabaseEmployees.forEach((row) => {
    const key = keyForEmployeeRecord(row);
    const emailKey = normalizeEmail(row.email || row.employee_email || row.Auth_Email);
    const rowEmployeeIdKey = String(row.employee_id || row.Employee_ID || "").trim().toLowerCase();
    const base = baseIndex.get(key) || baseIndex.get(emailKey) || baseIndex.get(rowEmployeeIdKey) || {};
    const baseEmployeeIdKey = String(base.id || base.employee_id || base.Employee_ID || "").trim().toLowerCase();
    const balance =
      balanceIndex.get(baseEmployeeIdKey) ||
      balanceIndex.get(rowEmployeeIdKey) ||
      balanceIndex.get(emailKey) ||
      balanceIndex.get(key) ||
      {};
    const schedule =
      scheduleIndex.get(baseEmployeeIdKey) ||
      scheduleIndex.get(rowEmployeeIdKey) ||
      scheduleIndex.get(emailKey) ||
      scheduleIndex.get(key) ||
      {};
    const mapped = mapSupabaseEmployee(row, balance, schedule, base);
    merged.push({ ...base, ...mapped });
    used.add(keyForEmployeeRecord(mapped));
    if (emailKey) used.add(emailKey);
    if (baseEmployeeIdKey) used.add(baseEmployeeIdKey);
  });

  baseEmployees.forEach((employee) => {
    const key = keyForEmployeeRecord(employee);
    if (!used.has(key)) merged.push(employee);
  });

  return merged;
}

// Two startup flows can request the same identity/balance snapshot at once.
// Share only the in-flight network calls; never cache completed responses,
// change access policy, or suppress a later authorized refresh.
let referenceSnapshotInFlight = null;
function readEmployeeReferenceSnapshot() {
  if (!referenceSnapshotInFlight) {
    referenceSnapshotInFlight = Promise.all([
      supabase.from("employees").select("*"),
      supabase.from("employee_balances").select("*"),
    ]).finally(() => {
      referenceSnapshotInFlight = null;
    });
  }
  return referenceSnapshotInFlight;
}

async function loadSupabaseReferenceData(
  baseEmployees = [],
  applyEmployees,
  applyDatabaseStatus
) {
  if (!supabase) return false;

  try {
    const [employeeResult, balanceResult] =
      await readEmployeeReferenceSnapshot();

const supabaseEmployees =
  employeeResult.data || [];

const supabaseBalances =
  balanceResult.data || [];

const error =
  employeeResult.error;

if (balanceResult.error) {
  console.warn(
    "Supabase employee balance load failed:",
    balanceResult.error.message
  );
}

    if (error) {
      console.warn(
        "Supabase employee profile load skipped:",
        error.message
      );
      return false;
    }

    if (
      !Array.isArray(supabaseEmployees) ||
      !supabaseEmployees.length
    ) {
      return false;
    }

    const profileIndex = buildIndex(supabaseEmployees);
    const balanceIndex =
  buildIndex(supabaseBalances);

    const mergedEmployees = baseEmployees.map((base) => {
      const keys = [
        normalizeEmail(base.email),
        String(base.id || base.employee_id || "")
          .trim()
          .toLowerCase(),
        normalizeNameKey(base.full_name),
      ].filter(Boolean);

      let supabaseProfile = null;

      const balanceKeys = [
  normalizeEmail(base.email),
  String(
    base.id ||
    base.employee_id ||
    ""
  )
    .trim()
    .toLowerCase(),
  normalizeNameKey(base.full_name),
].filter(Boolean);

let supabaseBalance = null;

for (const key of balanceKeys) {
  const match = balanceIndex.get(key);

  if (match) {
    supabaseBalance = match;
    break;
  }
}

      for (const key of keys) {
        const match = profileIndex.get(key);

        if (match) {
          supabaseProfile = match;
          break;
        }
      }

      if (!supabaseProfile) return base;

      return {
  ...base,
pto_balance_status: classifyPtoSnapshot(supabaseBalance),
pto_balance_days: safeNumber(
  firstKnownValue(
    supabaseBalance || {},
    [
      "current_available_days",
      "pto_balance_days",
      "available_days",
      "vacation_balance_days",
    ],
    base.pto_balance_days || 0
  ),
  0
),

available_days: safeNumber(
  firstKnownValue(
    supabaseBalance || {},
    [
      "current_available_days",
      "pto_balance_days",
      "available_days",
    ],
    base.available_days || 0
  ),
  0
),

vacation_entitlement_days: safeNumber(
  firstKnownValue(
    supabaseBalance || {},
    [
      "vacation_days",
      "vacation_entitlement_days",
    ],
    base.vacation_entitlement_days || 0
  ),
  0
),

vacation_taken_days: safeNumber(
  firstKnownValue(
    supabaseBalance || {},
    [
      "vacation_taken",
      "vacation_taken_days",
    ],
    base.vacation_taken_days || 0
  ),
  0
),

pto_balance:
  safeNumber(
    firstKnownValue(
      supabaseBalance || {},
      [
        "current_available_days",
      "pto_balance_days",
      "available_days",
      ],
      base.pto_balance_days || 0
    ),
    0
  ) * 8,

  supabase_employee_id:
  supabaseProfile.employee_id ||
  supabaseProfile.Employee_ID ||
  "",

  // Identity data must come from the canonical Supabase employee profile.
  // This prevents corrupted CSV display names from breaking Payroll filters.
  full_name:
    supabaseProfile.full_name ||
    supabaseProfile.employee_name ||
    base.full_name,

  email:
    supabaseProfile.email ||
    supabaseProfile.employee_email ||
    base.email,

  role:
    supabaseProfile.account_role ||
    supabaseProfile.role ||
    base.role,

  access_level:
    supabaseProfile.access_level ||
    base.access_level,
  payroll_tab_access: supabaseProfile.payroll_tab_access === true,

  /*
    Supabase is the authentication source of truth.

    Do not use || for password fields or boolean reset flags.
    A valid false or null value must not fall back to an older
    Google Sheets/base value.
  */
  temp_password:
    supabaseProfile.temp_password ??
    base.temp_password ??
    "",

  temporary_password:
    supabaseProfile.temporary_password ??
    "",

  must_change_password:
    normalizeBoolean(
      supabaseProfile.must_change_password
    ),

  force_password_change:
    normalizeBoolean(
      supabaseProfile.force_password_change
    ),

  requires_password_reset:
    normalizeBoolean(
      supabaseProfile.requires_password_reset
    ),

  password_last_updated:
    supabaseProfile.password_last_updated ??
    "",
};
    });

    /*
  Ensure Supabase-only employees are also loaded.

  This is critical when the legacy Google database
  bootstrap is unavailable. Authentication and
  forgotten-shift cleanup must still have the
  complete employee roster.
*/
const mergedEmployeeKeys =
  new Set();

mergedEmployees.forEach(
  (employee) => {
    [
      normalizeEmail(
        employee.email
      ),

      String(
        employee.id ||
          employee.employee_id ||
          ""
      )
        .trim()
        .toLowerCase(),

      normalizeNameKey(
        employee.full_name
      ),
    ]
      .filter(Boolean)
      .forEach((key) =>
        mergedEmployeeKeys.add(key)
      );
  }
);

supabaseEmployees.forEach(
  (supabaseProfile) => {
    const profileKeys = [
      normalizeEmail(
        supabaseProfile.email ||
          supabaseProfile.employee_email
      ),

      String(
        supabaseProfile.employee_id ||
          supabaseProfile.Employee_ID ||
          supabaseProfile.id ||
          ""
      )
        .trim()
        .toLowerCase(),

      normalizeNameKey(
        supabaseProfile.full_name ||
          supabaseProfile.employee_name ||
          supabaseProfile.name
      ),
    ].filter(Boolean);

    const alreadyLoaded =
      profileKeys.some((key) =>
        mergedEmployeeKeys.has(key)
      );

    if (alreadyLoaded) {
      return;
    }

    let supabaseBalance = null;

    for (const key of profileKeys) {
      const match =
        balanceIndex.get(key);

      if (match) {
        supabaseBalance = match;
        break;
      }
    }

    const mappedEmployee =
      mapSupabaseEmployee(
        supabaseProfile,
        supabaseBalance || {},
        {},
        {}
      );

    /*
      Authentication credentials must come only
      from the actual Supabase profile.

      Do not apply demo/default passwords.
    */
    mergedEmployees.push({
      ...mappedEmployee,

      temp_password:
        supabaseProfile.temp_password ??
        "",

      temporary_password:
        supabaseProfile.temporary_password ??
        "",

      must_change_password:
        normalizeBoolean(
          supabaseProfile.must_change_password
        ),

      force_password_change:
        normalizeBoolean(
          supabaseProfile.force_password_change
        ),

      requires_password_reset:
        normalizeBoolean(
          supabaseProfile.requires_password_reset
        ),
    });

    profileKeys.forEach((key) =>
      mergedEmployeeKeys.add(key)
    );
  }
);

    if (typeof applyEmployees === "function") {
      applyEmployees(mergedEmployees);
    }

    if (typeof applyDatabaseStatus === "function") {
      applyDatabaseStatus(
        "Google Sheets connected for schedules and balances. Supabase connected for authentication, requests, approvals, and time logs."
      );
    }

    return true;
  } catch (error) {
    console.warn(
      "Supabase profile load failed:",
      error?.message || error
    );

    return false;
  }
}

function mapEmployeeFromSheet(row) {
  return {
    id: row.Employee_ID || cleanId("EMP"),
    full_name: row.Full_Name || "Unnamed Employee",
    email: row.Auth_Email || "",
    country: row.Country || "Costa Rica",
    lob: row.LOB || "GoDay",
    department: row.Department || "Operations",
    sub_department: row.Sub_Department || row.SubDepartment || row.Sub_Department_Name || "",
    role: row.Role || "Agent",
    access_level: row.Access_Level || "Employee",
    supervisor: row.Supervisor || "",
    manager: row.Manager || "",
    hire_date: row.Hire_Date || "",
    birthday: row.Birthday || "",
    employment_status: row.Employment_Status || "Active",
    termination_date: row.Termination_Date || "",
    employment_type: row.Employment_Type || "Full-Time",
    off_days: row.Off_Days || row.OffDays || defaultOffDays,
    shift_start: formatMilitaryTime(row.Shift_Start || "08:00"),
    shift_end: formatMilitaryTime(row.Shift_End || "17:00"),
    break_start: formatMilitaryTime(row.Break_1_Start || "10:00"),
    break_end: formatMilitaryTime(row.Break_1_End || "10:15"),
    lunch_start: formatMilitaryTime(row.Lunch_Start || "12:00"),
    lunch_end: formatMilitaryTime(row.Lunch_End || "13:00"),
    second_break_start: formatMilitaryTime(row.Break_2_Start || "15:00"),
    second_break_end: formatMilitaryTime(row.Break_2_End || "15:15"),
    break_minutes: safeNumber(row.Break_Minutes, 60),
    lunch_minutes: safeNumber(row.Lunch_Minutes, 60),
    pto_balance: safeNumber(row.PTO_Balance, 0),
    sick_balance: safeNumber(row.Sick_Balance, 0),
    vto_balance: safeNumber(row.VTO_Balance, 0),
    pto_balance_days: safeNumber(row.PTO_Balance_Days, safeNumber(row.PTO_Balance, 0) / 8),
    sick_balance_days: safeNumber(row.Sick_Balance_Days, safeNumber(row.Sick_Balance, 0) / 8),
    vto_balance_days: safeNumber(row.VTO_Balance_Days, safeNumber(row.VTO_Balance, 0) / 8),
    off_day_approved: String(row.Off_Day_Approved || "").toLowerCase() === "true",
    notes: row.Notes || "",
    temp_password: row.Temp_Password || row.Auth_Password || DEFAULT_LOGIN_PASSWORD,
  };
}

function mapEmployeeToSheet(employee) {
  return {
    Employee_ID: employee.id,
    Auth_Email: employee.email,
    Full_Name: employee.full_name,
    Country: employee.country,
    LOB: employee.lob,
    Department: employee.department,
    Sub_Department: employee.sub_department || "",
    Role: employee.role,
    Access_Level: employee.access_level,
    Supervisor: employee.supervisor,
    Manager: employee.manager,
    Hire_Date: employee.hire_date,
    Birthday: employee.birthday,
    Employment_Status: employee.employment_status,
    Termination_Date: employee.termination_date || "",
    Employment_Type: employee.employment_type,
    Off_Days: formatOffDays(employee.off_days),
    Shift_Start: employee.shift_start,
    Shift_End: employee.shift_end,
    Break_1_Start: employee.break_start,
    Break_1_End: employee.break_end,
    Lunch_Start: employee.lunch_start,
    Lunch_End: employee.lunch_end,
    Break_2_Start: employee.second_break_start,
    Break_2_End: employee.second_break_end,
    Break_Minutes: employee.break_minutes,
    Lunch_Minutes: employee.lunch_minutes,
    PTO_Balance: employee.pto_balance,
    Sick_Balance: employee.sick_balance,
    VTO_Balance: employee.vto_balance,
    PTO_Balance_Days: employee.pto_balance_days ?? safeNumber(employee.pto_balance, 0) / 8,
    Sick_Balance_Days: employee.sick_balance_days ?? safeNumber(employee.sick_balance, 0) / 8,
    VTO_Balance_Days: employee.vto_balance_days ?? safeNumber(employee.vto_balance, 0) / 8,
    Off_Day_Approved: employee.off_day_approved ? "TRUE" : "FALSE",
    Notes: employee.notes || "",
    Temp_Password: employee.temp_password || "",
  };
}

function mapTimeFromSheet(row) {
  return {
    id: row.Log_ID || cleanId("TIME"),
    employee_id: row.Employee_ID || "",
    employee_name: row.Employee_Name || "",
    lob: row.LOB || "",
    department: row.Department || "",
    sub_department: row.Sub_Department || "",
    date: row.Date || today,
    category: row.Disposition || "Working",
    category_start: row.Category_Start || "08:00",
    category_end: row.Category_End || "08:00",
    approved: row.Approved || "Pending",
    payable_status: row.Payable_Status || "",
    locked: String(row.Locked || "").toLowerCase() === "true",
    auto_rule: row.Auto_Rule || "",
    notes: row.Notes || "",
    scheduled_start: row.Scheduled_Start || row.Shift_Start || "08:00",
    scheduled_end: row.Scheduled_End || row.Shift_End || "17:00",
    schedule_break_1: row.Schedule_Break_1 || "",
    schedule_lunch: "",
    schedule_break_2: row.Schedule_Break_2 || "",
    schedule_off_days: row.Schedule_Off_Days || "",
    schedule_source: row.Schedule_Source || "Employee Master Schedule",
    clock_in: row.Clock_In || row.Category_Start || "08:00",
    clock_out: row.Clock_Out || row.Category_End || "17:00",
  };
}

function mapTimeToSheet(item) {
  return {
    Log_ID: item.id,
    Employee_ID: item.employee_id,
    Employee_Name: item.employee_name,
    LOB: item.lob,
    Department: item.department,
    Sub_Department: item.sub_department || "",
    Date: item.date,
    Scheduled_Start: item.scheduled_start || "",
    Scheduled_End: item.scheduled_end || "",
    Schedule_Break_1: item.schedule_break_1 || "",
    Schedule_Lunch: "",
    Schedule_Break_2: item.schedule_break_2 || "",
    Schedule_Off_Days: item.schedule_off_days || "",
    Schedule_Source: item.schedule_source || "Employee Master Schedule",
    Clock_In: item.clock_in || "",
    Clock_Out: item.clock_out || "",
    Disposition: item.category,
    Category_Start: item.category_start,
    Category_End: item.category_end,
    Duration_Minutes: minutesBetween(item.category_start, item.category_end),
    Approved: item.approved,
    Approved_By: item.approved_by || "",
    Payable_Status: item.payable_status || "",
    Locked: item.locked ? "TRUE" : "FALSE",
    Auto_Rule: item.auto_rule || "",
    Notes: item.notes,
  };
}

function mapRequestFromSheet(row) {
  return {
    id: row.Request_ID || cleanId("REQ"),
    employee_id: row.Employee_ID || "",
    employee_name: row.Employee_Name || "",
    type: row.Request_Type || "PTO",
    start_date: row.Start_Date || today,
    end_date: row.End_Date || today,
    hours: safeNumber(row.Hours_Requested, 0),
    status: row.Status || "Pending",
    manager: row.Manager_Approval || "",
    current_balance: row.Current_Balance || "",
    projected_balance: row.Projected_Balance || "",
    reason: row.Reason || "",
    requested_days: safeNumber(row.Hours_Requested, 0) / 8,
  };
}

function mapRequestToSheet(item) {
  return {
    Request_ID: item.id,
    Employee_ID: item.employee_id,
    Employee_Name: item.employee_name,
    Request_Type: item.type,
    Start_Date: item.start_date,
    End_Date: item.end_date,
    Hours_Requested: item.hours,
    Status: item.status,
    Manager_Approval: item.manager,
    Current_Balance: item.current_balance,
    Projected_Balance: item.projected_balance,
    Reason: item.reason,
    Submitted_Date: new Date(),
  };
}

function mapRuleFromSheet(row) {
  return {
    id: row.Rule_ID || cleanId("RULE"),
    lob: row.LOB || "GoDay",
    department: row.Department || "Operations",
    shift_start: formatMilitaryTime(row.Shift_Start || "08:00"),
    shift_end: formatMilitaryTime(row.Shift_End || "17:00"),
    max_pto_out: safeNumber(row.Max_PTO_Out, 0),
    max_vto_out: safeNumber(row.Max_VTO_Out, 0),
    max_sick_out: safeNumber(row.Max_Sick_Out, 0),
    min_staff_required: safeNumber(row.Minimum_Staff_Required, 0),
    start_date: row.Start_Date || row.Effective_Start || today,
    end_date: row.End_Date || row.Effective_End || "",
    recurrence: row.Recurrence || "Daily",
    notes: row.Notes || "",
  };
}

function mapRuleToSheet(rule) {
  return {
    Rule_ID: rule.id,
    LOB: rule.lob,
    Department: rule.department,
    Shift_Start: rule.shift_start,
    Shift_End: rule.shift_end,
    Max_PTO_Out: rule.max_pto_out,
    Max_VTO_Out: rule.max_vto_out,
    Max_Sick_Out: rule.max_sick_out,
    Minimum_Staff_Required: rule.min_staff_required,
    Start_Date: rule.start_date || "",
    End_Date: rule.end_date || "",
    Recurrence: rule.recurrence || "Daily",
    Notes: rule.notes,
    Last_Updated: new Date(),
  };
}

function mapApprovalToSheet(item) {
  return {
    Approval_ID: item.id || cleanId("APPROVAL"),
    Employee_ID: item.employee_id || "",
    Employee_Name: item.employee_name || "",
    Approval_Type: item.approval_type || "",
    Related_Record_ID: item.related_record_id || "",
    Request_Type: item.request_type || "",
    Decision: item.decision || "",
    Previous_Status: item.previous_status || "Pending",
    New_Status: item.new_status || item.decision || "",
    Approved_By: item.approved_by || "System",
    Approved_Date: item.approved_date || new Date(),
    Hours: item.hours || "",
    Current_Balance: item.current_balance ?? "",
    Projected_Balance: item.projected_balance ?? "",
    Notes: item.notes || "",
  };
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || "Unexpected application error." };
  }

  componentDidCatch(error, info) {
    console.error("HR Workforce app error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="errorPage">
          <style>{styles}</style>
          <section className="errorCard">
            <h1>Something needs attention</h1>
            <p>The app did not load this section correctly. This prevents a blank screen during testing.</p>
            <pre>{this.state.message}</pre>
            <button className="primary" onClick={() => window.location.reload()}>Reload app</button>
          </section>
        </div>
      );
    }

    return this.props.children;
  }
}
function ManagerOverrideModal({ title, message, onCancel, onConfirm }) {
  return (
    <div className="modalBackdrop">
      <div className="overrideCard">
        <h2>{title || "Manager approval required"}</h2>
        <p>
          {message ||
            "This action requires manager review before it can be completed."}
        </p>

        <div className="overrideActions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={onConfirm}>
            Approve Override
          </button>
        </div>
      </div>
    </div>
  );
}

function PayrollReviewModal({
  reviewers = [],
  selectedRecipients = [],
  setSelectedRecipients,
  periodLabel,
  filters,
  employeeCount,
  onClose,
  onSend,
}) {
  const toggleRecipient = (email) => {
    setSelectedRecipients((current) =>
      current.includes(email)
        ? current.filter(
            (item) => item !== email
          )
        : [...current, email]
    );
  };

  return (
    <div
      className="modalBackdrop"
      onMouseDown={(event) => {
        if (
          event.target ===
          event.currentTarget
        ) {
          onClose();
        }
      }}
    >
      <section
        className="payrollReviewModal"
        role="dialog"
        aria-modal="true"
        aria-label="Send Payroll for Review"
        onMouseDown={(event) =>
          event.stopPropagation()
        }
      >
        <header className="payrollDetailHeader">
          <div>
            <span className="payrollDetailEyebrow">
              Payroll workflow
            </span>

            <h2>
              Send Payroll for Review
            </h2>

            <p>
              Select only the Managers, TLs,
              and HR reviewers who should
              receive this payroll review.
            </p>
          </div>

          <button
            type="button"
            className="payrollDetailClose"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </header>

        <div className="payrollReviewBody">
          <div className="payrollReviewScope">
            <strong>
              Review Scope
            </strong>

            <div className="reportMiniGrid">
              <Info
                label="Pay Period"
                value={periodLabel}
              />

              <Info
                label="LOB"
                value={filters.lob}
              />

              <Info
                label="Country"
                value={filters.country}
              />

              <Info
                label="Manager / TL"
                value={
                  filters.teamLeader
                }
              />

              <Info
                label="Employees"
                value={employeeCount}
              />
            </div>
          </div>

          <div className="payrollReviewerSection">
            <strong>
              Select Reviewers
            </strong>

            <p className="helperText">
              No reviewer is selected
              automatically.
            </p>

            <div className="payrollReviewerList">
              {reviewers.length ? (
                reviewers.map(
                  (reviewer) => (
                    <label
                      key={reviewer.email}
                      className="payrollReviewerOption"
                    >
                      <input
                        type="checkbox"
                        checked={
                          selectedRecipients.includes(
                            reviewer.email
                          )
                        }
                        onChange={() =>
                          toggleRecipient(
                            reviewer.email
                          )
                        }
                      />

                      <span>
                        <strong>
                          {
                            reviewer.name
                          }
                        </strong>

                        <small>
                          {
                            reviewer.role
                          }
                          {" · "}
                          {
                            reviewer.email
                          }
                        </small>
                      </span>
                    </label>
                  )
                )
              ) : (
                <p className="helperText">
                  No eligible Manager,
                  TL, or HR reviewer
                  with an email address
                  was found.
                </p>
              )}
            </div>
          </div>
        </div>

        <footer className="payrollReviewFooter">
          <button
            type="button"
            className="btn"
            onClick={onClose}
          >
            Cancel
          </button>

          <button
            type="button"
            className="primary"
            disabled={
              !selectedRecipients.length
            }
            onClick={onSend}
          >
            Send for Review
          </button>
        </footer>
      </section>
    </div>
  );
}

function PayrollDetailModal({
  employee,
  periodLabel,
  onExport,
  onClose,
}) {
  useEffect(() => {
    const previousOverflow =
      document.body.style.overflow;

    document.body.style.overflow =
      "hidden";

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener(
      "keydown",
      handleKeyDown
    );

    return () => {
      document.body.style.overflow =
        previousOverflow;

      window.removeEventListener(
        "keydown",
        handleKeyDown
      );
    };
  }, [onClose]);

  if (!employee) {
    return null;
  }

  return (
    <div
      className="modalBackdrop"
      onMouseDown={(event) => {
        if (
          event.target ===
          event.currentTarget
        ) {
          onClose();
        }
      }}
    >
      <section
        className="payrollDetailModal"
        role="dialog"
        aria-modal="true"
        aria-label={`Daily Payroll Detail for ${employee.employeeName}`}
        onMouseDown={(event) =>
          event.stopPropagation()
        }
      >
        <header className="payrollDetailHeader">
          <div>
            <span className="payrollDetailEyebrow">
              Payroll reconciliation
            </span>

            <h2>
              Daily Payroll Detail ·{" "}
              {employee.employeeName}
            </h2>

            <p>
              {periodLabel}
              {employee.country
                ? ` · ${employee.country}`
                : ""}
              {" · "}
              Time outside the scheduled
              window is shown separately for
              review.
            </p>
          </div>

          <div className="payrollDetailHeaderActions">
  <button
    type="button"
    className="btn"
    onClick={onExport}
  >
    <Download size={16} />
    Export Employee CSV
  </button>

  <button
    type="button"
    className="payrollDetailClose"
    onClick={onClose}
    aria-label="Close payroll detail"
    title="Close"
  >
    ×
  </button>
</div>
        </header>

        <div className="payrollDetailSummary">
          <Info
            label="Scheduled"
            value={`${employee.scheduledHours.toFixed(
              2
            )}h`}
          />

          <Info
            label="Logged"
            value={`${employee.loggedHours.toFixed(
              2
            )}h`}
          />

          <Info
            label="Time Attendance"
            value={`${employee.timeAttendancePercent.toFixed(
              1
            )}%`}
          />

          <Info
            label="Missing"
            value={`${employee.missingHours.toFixed(
              2
            )}h`}
          />

          <Info
  label="Outside Schedule"
  value={`${employee.overtimeHours.toFixed(
    2
  )}h`}
/>

<Info
  label="Approved OT"
  value={`${employee.approvedOvertimeHours.toFixed(
    2
  )}h`}
/>

<Info
  label="Total Payable Hours"
  value={`${employee.totalPayableHours.toFixed(
    2
  )}h`}
/>
        </div>

        <div className="payrollDetailTable">
          <Table
            headers={[
              "Date",
              "Day",
              "Schedule",
              "Logged",
              "In Schedule",
              "Outside Schedule",
              "OT",
              "Leave",
              "Holiday",
              "Missing",
              "Time %",
              "Status",
            ]}
            rows={(employee.dailyRows || []).map(
              (day) => [
                day.date,

                day.dayName,

                day.schedule,

                `${day.loggedHours.toFixed(
                  2
                )}h`,

                `${day.inScheduleHours.toFixed(
                  2
                )}h`,

                `${day.outsideScheduleHours.toFixed(
                  2
                )}h`,

                `${day.approvedOvertimeHours.toFixed(
                  2
                )}h`,

                day.leaveType
                  ? `${day.leaveType} · ${day.leaveHours.toFixed(
                      2
                    )}h`
                  : "—",

                day.holidayName
                  ? `${day.holidayName} · ${(
                      day.holidayCreditHours +
                      day.holidayWorkedHours
                    ).toFixed(2)}h · ${
                      day.holidayRule
                    }`
                  : "—",

                `${day.missingHours.toFixed(
                  2
                )}h`,

                `${day.timeAttendancePercent.toFixed(
                  1
                )}%`,

                day.reviewReasons.length
                  ? `${
                      day.status
                    }: ${day.reviewReasons.join(
                      ", "
                    )}`
                  : day.status,
              ]
            )}
          />
        </div>
      </section>
    </div>
  );
}
function CurrentStatusTimer({ openStatusLog }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
  /*
    Immediately recalculate elapsed time whenever
    Magnemite switches to a different open status.
  */
  setNow(Date.now());

  if (!openStatusLog) {
    return undefined;
  }

  const timer = window.setInterval(() => {
    setNow(Date.now());
  }, 1000);

  return () => {
    window.clearInterval(timer);
  };
}, [
  openStatusLog?.id,
  openStatusLog?.clock_in,
  openStatusLog?.category_start,
]);

  const startValue =
    openStatusLog?.clock_in ||
    openStatusLog?.category_start ||
    openStatusLog?.created_at;

  const startTimestamp = startValue
    ? new Date(startValue).getTime()
    : null;

  const elapsedSeconds =
    startTimestamp &&
    !Number.isNaN(startTimestamp)
      ? Math.max(
          0,
          Math.floor(
            (now - startTimestamp) / 1000
          )
        )
      : 0;

  const hours = Math.floor(
    elapsedSeconds / 3600
  );

  const minutes = Math.floor(
    (elapsedSeconds % 3600) / 60
  );

  const seconds =
    elapsedSeconds % 60;

  const timerDisplay =
    hours > 0
      ? `${String(hours).padStart(2, "0")}:${String(
          minutes
        ).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
      : `${String(minutes).padStart(2, "0")}:${String(
          seconds
        ).padStart(2, "0")}`;

  const statusLabel =
    openStatusLog?.category ||
    openStatusLog?.status ||
    "No active status";

  return (
    <div
      style={{
        marginTop: "16px",
        padding: "16px",
        border: "1px solid #cfe5dc",
        borderRadius: "12px",
        background: openStatusLog
          ? "#f1fbf6"
          : "#f6f7f7",
        textAlign: "center",
      }}
    >
      <span
        style={{
          display: "block",
          fontSize: "12px",
          fontWeight: "700",
          textTransform: "uppercase",
          letterSpacing: "0.06em",
          color: "#50645c",
          marginBottom: "5px",
        }}
      >
        Time in current status
      </span>

      <strong
        style={{
          display: "block",
          fontSize: "30px",
          lineHeight: "1.1",
          color: openStatusLog
            ? "#087f5b"
            : "#66736e",
        }}
      >
        {openStatusLog
          ? timerDisplay
          : "00:00"}
      </strong>

      <span
        style={{
          display: "block",
          marginTop: "6px",
          fontWeight: "700",
        }}
      >
        {openStatusLog
          ? statusLabel
          : "No active status"}
      </span>

      {openStatusLog && (
        <small
          style={{
            display: "block",
            marginTop: "4px",
            color: "#66736e",
          }}
        >
          {Math.floor(
            elapsedSeconds / 60
          )} minute(s) in this status
        </small>
      )}
    </div>
  );
}

function DailyAttendanceSummary({
  employee,
  timeEntries = [],
  schedule,
  employeeDate,
}) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const hasOpenLog = timeEntries.some((entry) => {
  const sameEmployee =
    String(entry.employee_id || "") ===
    String(employee?.id || employee?.employee_id || "");

  const entryDate = String(
    entry.date ||
    entry.clock_in ||
    entry.category_start ||
    entry.created_at ||
    ""
  ).slice(0, 10);

  return (
    sameEmployee &&
    entryDate === employeeDate &&
    !entry.clock_out &&
    !entry.category_end
  );
});

    if (!hasOpenLog) {
      return undefined;
    }

    /*
      Update only this small attendance card.
      Do not rerender the entire application every second.
    */
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 30000);

    return () => {
      window.clearInterval(timer);
    };
}, [employee, employeeDate, timeEntries]);
  const summary = useMemo(() => {
    if (!employee || !schedule) {
      return {
        scheduledMinutes: 0,
        trackedMinutes: 0,
        attendancePercent: 0,
      };
    }

    const scheduledMinutes = minutesBetween(
      schedule.shift_start,
      schedule.shift_end
    );

    const employeeId = String(
      employee.id ||
      employee.employee_id ||
      ""
    );

    const todayEntries = timeEntries.filter((entry) => {
      const sameEmployee =
        String(entry.employee_id || "") === employeeId;

      const entryDate = String(
        entry.date ||
        entry.clock_in ||
        entry.category_start ||
        entry.created_at ||
        ""
      ).slice(0, 10);

      return (
        sameEmployee &&
        entryDate === employeeDate
      );
    });

    const trackedMinutes = todayEntries.reduce(
      (total, entry) => {
        /*
          Use the duration already calculated and saved by Supabase
          whenever it is available.
        */
        const savedDuration = Number(
          entry.duration_minutes
        );

        if (
          Number.isFinite(savedDuration) &&
savedDuration > 0
        ) {
          return total + savedDuration;
        }

        const endValue =
          entry.category_end ||
          entry.clock_out;

        /*
          Closed rows that contain simple HH:mm values.
        */
        if (endValue) {
          return (
            total +
            minutesBetween(
              entry.category_start ||
                entry.clock_in,
              endValue
            )
          );
        }

        /*
          Include the active open status in today's live attendance.
          Supabase clock_in is an actual timestamp.
        */
        const startValue =
          entry.clock_in ||
          entry.category_start ||
          entry.created_at;

        const startTimestamp =
          startValue
            ? new Date(startValue).getTime()
            : NaN;

        if (!Number.isNaN(startTimestamp)) {
          return (
            total +
            Math.max(
              0,
              Math.floor(
                (now - startTimestamp) /
                  60000
              )
            )
          );
        }

        return total;
      },
      0
    );

    const attendancePercent =
      scheduledMinutes > 0
        ? Math.min(
            100,
            (trackedMinutes /
              scheduledMinutes) *
              100
          )
        : 0;

    return {
      scheduledMinutes,
      trackedMinutes,
      attendancePercent,
    };
  }, [
    employee,
    employeeDate,
    now,
    schedule,
    timeEntries,
  ]);

  const scheduledHours =
    summary.scheduledMinutes / 60;

  const trackedHours =
    summary.trackedMinutes / 60;

  return (
    <div
      style={{
        marginTop: "12px",
        padding: "14px",
        border: "1px solid #cfe5dc",
        borderRadius: "12px",
        background: "#f6fbf8",
      }}
    >
      <strong
        style={{
          display: "block",
          marginBottom: "10px",
        }}
      >
        Today&apos;s attendance
      </strong>

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(3, minmax(0, 1fr))",
          gap: "10px",
        }}
      >
        <div
          style={{
            padding: "10px",
            border: "1px solid #dce9e3",
            borderRadius: "10px",
            background: "#ffffff",
          }}
        >
          <span
            style={{
              display: "block",
              fontSize: "11px",
              fontWeight: "700",
              textTransform: "uppercase",
              color: "#62716b",
            }}
          >
            Scheduled
          </span>

          <strong>
            {scheduledHours.toFixed(2)}h
          </strong>
        </div>

        <div
          style={{
            padding: "10px",
            border: "1px solid #dce9e3",
            borderRadius: "10px",
            background: "#ffffff",
          }}
        >
          <span
            style={{
              display: "block",
              fontSize: "11px",
              fontWeight: "700",
              textTransform: "uppercase",
              color: "#62716b",
            }}
          >
            Tracked
          </span>

          <strong>
            {trackedHours.toFixed(2)}h
          </strong>
        </div>

        <div
          style={{
            padding: "10px",
            border: "1px solid #dce9e3",
            borderRadius: "10px",
            background: "#ffffff",
          }}
        >
          <span
            style={{
              display: "block",
              fontSize: "11px",
              fontWeight: "700",
              textTransform: "uppercase",
              color: "#62716b",
            }}
          >
            Attendance
          </span>

          <strong>
            {summary.attendancePercent.toFixed(
              2
            )}
            %
          </strong>
        </div>
      </div>

      <div
        style={{
          height: "8px",
          marginTop: "12px",
          borderRadius: "999px",
          background: "#dfe9e4",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${Math.min(
              100,
              summary.attendancePercent
            )}%`,
            height: "100%",
            borderRadius: "999px",
            background: "#087f5b",
            transition: "width 0.3s ease",
          }}
        />
      </div>
    </div>
  );
}
/*
  Approved reporting-line correction for employee 99004301.
  Apply at the employee-state boundary so a subsequent Supabase refresh,
  roster reload, or independent UI filter cannot resurrect a stale supervisor.
  This changes reporting metadata only, never credentials, schedules or time logs.
  Remove this scoped safeguard after the production Supabase employee row is
  independently verified as matching the authoritative App_Employees record.
*/
function applyApprovedReportingLineCorrection(employee) {
  if (!employee) return employee;
  const employeeId = String(
    employee.id || employee.employee_id || employee.Employee_ID || employee.supabase_employee_id || ""
  ).trim();
  const email = String(employee.email || employee.employee_email || "").trim().toLowerCase();
  if (employeeId !== "99004301" && email !== "rmarquez@lendingcreative.com") {
    return employee;
  }
  if (employee.supervisor === "Jeannette Rodriguez" && employee.manager === "Jeannette Rodriguez") {
    return employee;
  }
  return {
    ...employee,
    supervisor: "Jeannette Rodriguez",
    manager: "Jeannette Rodriguez",
  };
}

function HRWorkforceApp() {
  const [rawEmployees, setRawEmployees] = useState([]);
  const employees = useMemo(
    () => rawEmployees.map(applyApprovedReportingLineCorrection),
    [rawEmployees]
  );
  const setEmployees = setRawEmployees;
  const [scheduleExceptions, setScheduleExceptions] = useState([]);
  const [scheduleVersions, setScheduleVersions] = useState([]);
  const [countryHolidays, setCountryHolidays] = useState([]);

  const [
  employeeBreakRows,
  setEmployeeBreakRows,
] = useState([]);
  const [timeEntries, setTimeEntries] = useState([]);
  const [requests, setRequests] = useState(requestsSeed);
  const [calendarMonthOffset, setCalendarMonthOffset] = useState(0);
  const [calendarDetailDate, setCalendarDetailDate] = useState(null);
  const [activityLog, setActivityLog] = useState([]);
  const [rules, setRules] = useState(rulesSeed);
  const [lobs, setLobs] = useState(lobSeed);
  const [departments, setDepartments] = useState(departmentSeed);
  const [subDepartments, setSubDepartments] = useState(operationsSubDepartmentSeed);
  useEffect(() => {
  const rosterSubDepartments =
    employees
      .map((employee) =>
        String(
          employee.sub_department || ""
        ).trim()
      )
      .filter(Boolean);

  if (!rosterSubDepartments.length) {
    return;
  }

  setSubDepartments((current) =>
    [
      ...new Set([
        ...current,
        ...rosterSubDepartments,
      ]),
    ].sort((a, b) =>
      a.localeCompare(b)
    )
  );
}, [employees]);
  const [newLob, setNewLob] = useState("");
  const [newDepartment, setNewDepartment] = useState("");
  const [tab, setTab] = useState("agent");
  const [adminMode, setAdminMode] = useState(false);
  const [search, setSearch] = useState("");
  const [reportView, setReportView] = useState("LOB");
  const [productivityRows, setProductivityRows] = useState([]);
  
const [productivityLoading, setProductivityLoading] = useState(false);
const [productivityError, setProductivityError] = useState("");

const [productivityFilters, setProductivityFilters] = useState({
  startDate: getAppDateKey(),
  endDate: getAppDateKey(),
  lob: "ALL",
  department: "ALL",
  subDepartment: "ALL",
  managerTl: "ALL",
  employeeName: "ALL",
  country: "ALL",
  category: "ALL",
});
const [productivityDetailOpen, setProductivityDetailOpen] = useState(false);
const [productivityDetailRow, setProductivityDetailRow] = useState(null);
const [productivityDetailRows, setProductivityDetailRows] = useState([]);
const [productivityDetailLoading, setProductivityDetailLoading] = useState(false);
const [productivityDetailError, setProductivityDetailError] = useState("");

const openProductivityDetail = async (row) => {
  if (!supabase || !row) return;

  setProductivityDetailOpen(true);
  setProductivityDetailRow(row);
  setProductivityDetailRows([]);
  setProductivityDetailError("");
  setProductivityDetailLoading(true);

  try {
    const { data, error } = await supabase
      .from("productivity_time_log_detail")
      .select(`
        activity_date,
        employee_id,
        employee_name,
        lob,
        department,
        sub_department,
        status,
        sub_status,
        duration_minutes,
        duration_hours,
        productivity_classification,
        is_auxiliary,
        is_business_utilized,
        is_open
      `)
      .eq("employee_id", String(row.employee_id))
.eq("activity_date", row.activity_date)
.neq("productivity_classification", "Unclassified");

    if (error) throw error;

    setProductivityDetailRows(data || []);
  } catch (error) {
    console.error("Productivity detail load failed:", error);
    setProductivityDetailError(
      error?.message || "Unable to load employee productivity details."
    );
  } finally {
    setProductivityDetailLoading(false);
  }
};

const productivityDetailStats = useMemo(() => {
  const logs = productivityDetailRows || [];

  const grouped = new Map();

  let bathroomCount = 0;
  let breakCount = 0;
  let meetingCount = 0;
  let trainingCount = 0;
  let coachingCount = 0;
  let systemIssueCount = 0;

  logs.forEach((log) => {
    const status = String(log.status || "Unclassified");
    const subStatus = String(
      log.sub_status || "No sub-category"
    );

    const minutes = Number(log.duration_minutes || 0);

    if (status === "Bathroom") bathroomCount += 1;
    if (status === "Break") breakCount += 1;
    if (status === "Meeting") meetingCount += 1;
    if (status === "Training") trainingCount += 1;
    if (status === "Coaching") coachingCount += 1;
    if (status === "System Issue") systemIssueCount += 1;

    const key = `${status}|||${subStatus}`;

    if (!grouped.has(key)) {
      grouped.set(key, {
        status,
        subStatus,
        count: 0,
        minutes: 0,
      });
    }

    const item = grouped.get(key);

    item.count += 1;
    item.minutes += minutes;
  });

  const breakdown = Array.from(grouped.values()).sort(
    (a, b) =>
      b.minutes - a.minutes ||
      b.count - a.count
  );

  return {
    totalEvents: logs.length,
    bathroomCount,
    breakCount,
    meetingCount,
    trainingCount,
    coachingCount,
    systemIssueCount,
    breakdown,
  };
}, [productivityDetailRows]);

const loadProductivityReporting = async () => {
  if (!supabase) return;

  try {
    setProductivityLoading(true);
    setProductivityError("");

    let query = supabase
      .from("productivity_employee_daily_summary")
      .select(`
        activity_date,
        employee_id,
        employee_name,
        lob,
        department,
        sub_department,
        total_logged_hours,
        productive_hours,
        unproductive_hours,
        auxiliary_hours,
        business_utilized_hours,
        productivity_percentage,
        business_utilization_percentage,
        break_hours,
        bathroom_hours,
        meeting_hours,
        training_hours,
        coaching_hours,
        system_issue_hours
      `)
      .gte(
        "activity_date",
        productivityFilters.startDate
      )
      .lte(
        "activity_date",
        productivityFilters.endDate
      )
      .order("activity_date", {
        ascending: false,
      })
      .order("employee_name", {
        ascending: true,
      });

    if (
      productivityFilters.lob !== "ALL"
    ) {
      query = query.eq(
        "lob",
        productivityFilters.lob
      );
    }

    if (
      productivityFilters.department !== "ALL"
    ) {
      query = query.eq(
        "department",
        productivityFilters.department
      );
    }

    if (
      productivityFilters.subDepartment !== "ALL"
    ) {
      query = query.eq(
        "sub_department",
        productivityFilters.subDepartment
      );
    }

    if (
      productivityFilters.employeeName !== "ALL"
    ) {
      query = query.eq(
        "employee_name",
        productivityFilters.employeeName
      );
    }

    const {
      data,
      error,
    } = await query;

    if (error) {
      throw error;
    }

    let resolvedRows =
      Array.isArray(data)
        ? data
        : [];

    /*
      TYPE FILTER

      The daily summary does not contain a single
      status field because it aggregates the whole day.

      When Type is selected, use the detailed
      productivity view to identify the exact
      employee/date combinations containing that
      status.
    */
    if (
      productivityFilters.category !== "ALL"
    ) {
      const selectedCategory =
        productivityFilters.category;

      if (
        timeCategories.includes(
          selectedCategory
        )
      ) {
        let detailQuery = supabase
          .from("productivity_time_log_detail")
          .select(`
            activity_date,
            employee_id,
            employee_name,
            lob,
            department,
            sub_department,
            status
          `)
          .gte(
            "activity_date",
            productivityFilters.startDate
          )
          .lte(
            "activity_date",
            productivityFilters.endDate
          )
          .eq(
            "status",
            selectedCategory
          );

        if (
          productivityFilters.lob !== "ALL"
        ) {
          detailQuery = detailQuery.eq(
            "lob",
            productivityFilters.lob
          );
        }

        if (
          productivityFilters.department !== "ALL"
        ) {
          detailQuery = detailQuery.eq(
            "department",
            productivityFilters.department
          );
        }

        if (
          productivityFilters.subDepartment !== "ALL"
        ) {
          detailQuery = detailQuery.eq(
            "sub_department",
            productivityFilters.subDepartment
          );
        }

        if (
          productivityFilters.employeeName !== "ALL"
        ) {
          detailQuery = detailQuery.eq(
            "employee_name",
            productivityFilters.employeeName
          );
        }

        const {
          data: detailData,
          error: detailError,
        } = await detailQuery;

        if (detailError) {
          throw detailError;
        }

        const matchingKeys = new Set(
          (detailData || []).map(
            (row) =>
              `${row.activity_date}|${row.employee_id}`
          )
        );

        resolvedRows =
          resolvedRows.filter(
            (row) =>
              matchingKeys.has(
                `${row.activity_date}|${row.employee_id}`
              )
          );
      } else {
        /*
          Request-only types such as Sick Leave,
          Paid Leave, Unpaid Leave and Schedule Change
          are not productivity time-log statuses.
        */
        resolvedRows = [];
      }
    }

    /*
      COUNTRY + MANAGER/TL

      These values live in the employee roster rather
      than the productivity summary view, so apply
      them using the employee master data.
    */
    resolvedRows =
      resolvedRows.filter((row) => {
        const rowEmployeeId =
          String(
            row.employee_id || ""
          ).trim();

        const rowEmployeeName =
          normalizeNameKey(
            row.employee_name
          );

        const employee =
          employees.find((item) => {
            const employeeIds = [
              item.id,
              item.employee_id,
              item.supabase_employee_id,
              item.Employee_ID,
            ]
              .map((value) =>
                String(
                  value || ""
                ).trim()
              )
              .filter(Boolean);

            return (
              employeeIds.includes(
                rowEmployeeId
              ) ||
              normalizeNameKey(
                item.full_name
              ) === rowEmployeeName
            );
          }) || null;

        if (
          productivityFilters.country !== "ALL"
        ) {
          if (
            !employee ||
            String(
              employee.country || ""
            ).trim() !==
              productivityFilters.country
          ) {
            return false;
          }
        }

        if (
          productivityFilters.managerTl !== "ALL"
        ) {
          const leader =
            String(
              employee?.team_leader ||
              employee?.supervisor ||
              employee?.manager ||
              ""
            ).trim();

          if (
            leader !==
            productivityFilters.managerTl
          ) {
            return false;
          }
        }

        return true;
      });

    setProductivityRows(
      resolvedRows
    );

    console.log(
      "Productivity reporting rows loaded:",
      resolvedRows.length,
      resolvedRows
    );
  } catch (error) {
    console.error(
      "Productivity reporting load failed:",
      error
    );

    setProductivityRows([]);

    setProductivityError(
      error?.message ||
        "Unable to load productivity reporting."
    );
    } finally {
    setProductivityLoading(false);
  }
};


useEffect(() => {
  if (tab !== "reporting") {
    return;
  }

  loadProductivityReporting();
}, [
  tab,
  productivityFilters.startDate,
  productivityFilters.endDate,
  productivityFilters.lob,
  productivityFilters.department,
  productivityFilters.subDepartment,
  productivityFilters.managerTl,
  productivityFilters.employeeName,
  productivityFilters.country,
  productivityFilters.category,
  employees,
]);

const productivitySummary = useMemo(() => {
  const totals = productivityRows.reduce(
    (summary, row) => {
      summary.totalLoggedHours += Number(
        row.total_logged_hours || 0
      );

      summary.productiveHours += Number(
        row.productive_hours || 0
      );

      summary.unproductiveHours += Number(
        row.unproductive_hours || 0
      );

      summary.auxiliaryHours += Number(
        row.auxiliary_hours || 0
      );

      summary.businessUtilizedHours += Number(
        row.business_utilized_hours || 0
      );

      return summary;
    },
    {
      totalLoggedHours: 0,
      productiveHours: 0,
      unproductiveHours: 0,
      auxiliaryHours: 0,
      businessUtilizedHours: 0,
    }
  );

  const productivityPercentage =
    totals.totalLoggedHours > 0
      ? (
          totals.productiveHours /
          totals.totalLoggedHours
        ) * 100
      : 0;

  const businessUtilizationPercentage =
    totals.totalLoggedHours > 0
      ? (
          totals.businessUtilizedHours /
          totals.totalLoggedHours
        ) * 100
      : 0;

  return {
    ...totals,
    productivityPercentage,
    businessUtilizationPercentage,
  };
}, [productivityRows]);

const [reportingNow, setReportingNow] = useState(
  Date.now()
);

const [payrollMonth, setPayrollMonth] = useState(
  today.slice(0, 7)
);

const [payrollPeriod, setPayrollPeriod] = useState(
  "first"
);

const initialPayrollRange = getPayrollPeriodRange(
  today.slice(0, 7),
  "first"
);

const [payrollStartDate, setPayrollStartDate] = useState(
  initialPayrollRange.startDate
);

const [payrollEndDate, setPayrollEndDate] = useState(
  initialPayrollRange.endDate
);

const [
  payrollSourceTimeEntries,
  setPayrollSourceTimeEntries,
] = useState([]);

const [
  payrollLogsLoading,
  setPayrollLogsLoading,
] = useState(false);
const [payrollLogsError, setPayrollLogsError] = useState("");
const [payrollLoadRetry, setPayrollLoadRetry] = useState(0);

const [
  payrollDetailEmployeeId,
  setPayrollDetailEmployeeId,
] = useState("");

const [
  payrollReviewModalOpen,
  setPayrollReviewModalOpen,
] = useState(false);

const [
  payrollReviewRecipients,
  setPayrollReviewRecipients,
] = useState([]);

const [filters, setFilters] = useState({
  lob: "All",
  department: "All",
  subDepartment: "All",
  teamLeader: "All",
  employee: "All",
  country: "All",
  category: "All",
  startDate: "",
  endDate: "",
});

useEffect(() => {
  /*
    The top Reporting filters are the single
    source of truth for Productivity Reporting.
  */

  const resolvedStartDate =
    filters.startDate ||
    filters.endDate ||
    getAppDateKey();

  const resolvedEndDate =
    filters.endDate ||
    filters.startDate ||
    getAppDateKey();

  setProductivityFilters({
    startDate:
      resolvedStartDate,

    endDate:
      resolvedEndDate,

    lob:
      filters.lob === "All"
        ? "ALL"
        : filters.lob,

    department:
      filters.department === "All"
        ? "ALL"
        : filters.department,

    subDepartment:
      filters.subDepartment === "All"
        ? "ALL"
        : filters.subDepartment,

    managerTl:
      filters.teamLeader === "All"
        ? "ALL"
        : filters.teamLeader,

    employeeName:
      filters.employee === "All"
        ? "ALL"
        : filters.employee,

    country:
      filters.country === "All"
        ? "ALL"
        : filters.country,

    category:
      filters.category === "All"
        ? "ALL"
        : filters.category,
  });
}, [
  filters.lob,
  filters.department,
  filters.subDepartment,
  filters.teamLeader,
  filters.employee,
  filters.country,
  filters.category,
  filters.startDate,
  filters.endDate,
]);
  const [
  agentStatus,
  setAgentStatus,
] = useState("Working");

const [
  agentSubStatus,
  setAgentSubStatus,
] = useState(
  getDefaultSubStatus("Working") || ""
);

const [
  agentDispositionNote,
  setAgentDispositionNote,
] = useState("");

  const [newTime, setNewTime] = useState({
  date: today,
  category: "Working",
  category_start: "08:00",
  category_end: "09:00",
  notes: "",
});
  const [newRequest, setNewRequest] = useState({
  type: "PTO - Planned",
  start_date: today,
  end_date: today,
  hours: 8,
  reason: "",
});
  const [newRule, setNewRule] = useState({
    department: "Operations",
    lob: "GoDay",
    shift_start: "08:00",
    shift_end: "17:00",
    max_pto_out: 2,
    max_vto_out: 1,
    max_sick_out: 2,
    min_staff_required: 6,
    start_date: today,
    end_date: "",
    recurrence: "Daily",
    notes: "",
  });
  const [newEmployee, setNewEmployee] = useState({
    full_name: "",
    email: "",
    country: "Costa Rica",
    department: "Operations",
    sub_department: "Customer Service",
    lob: "GoDay",
    role: "Agent",
    access_level: "Employee",
    supervisor: "",
    manager: "",
    hire_date: "",
    birthday: "",
    employment_status: "Active",
    employment_type: "Full-Time",
    off_days: defaultOffDays,
    shift_start: "08:00",
    shift_end: "17:00",
    break_start: "10:00",
    break_end: "10:15",
    lunch_start: "12:00",
    lunch_end: "13:00",
    second_break_start: "15:00",
    second_break_end: "15:15",
    lunch_minutes: 60,
    break_minutes: 60,
    pto_balance: 0,
    sick_balance: 0,
    vto_balance: 0,
  });
  const [databaseStatus, setDatabaseStatus] = useState("Demo mode active. Using built-in demo users and sample HR data.");
  const [attendanceEmailSettings, setAttendanceEmailSettings] = useState(DEFAULT_ATTENDANCE_EMAIL_SETTINGS);
  const [lastWorkforceSync, setLastWorkforceSync] = useState(null);
  const [sessionUserEmail, setSessionUserEmail] = useState(localStorage.getItem("candoHrUserEmail") || "");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [resetNotice, setResetNotice] = useState("");
  const [passwordResetUser, setPasswordResetUser] = useState(null);
  const [newPersonalPassword, setNewPersonalPassword] = useState("");
  const [confirmPersonalPassword, setConfirmPersonalPassword] = useState("");
  const [toast, setToast] = useState(null);
  const [processingModal, setProcessingModal] = useState(null);
  const [managerOverrideModal, setManagerOverrideModal] = useState(null);
  const actionLockRef = useRef(new Set());
  const toastTimerRef = useRef(null);
  const overrideResolverRef = useRef(null);
  const weeklyWorkforceSyncRef = useRef(localStorage.getItem(WORKFORCE_SYNC_LAST_RUN_KEY) || "");
  const liveAutoSyncRef = useRef(false);
  const attendanceEmailQueueRef = useRef(new Set());
  const [startupLoading, setStartupLoading] = useState(true);

  const [selectedTimeLogIds, setSelectedTimeLogIds] = useState([]);
  const [timeLogRefreshRevision, setTimeLogRefreshRevision] = useState(0);
  const [timeLogPage, setTimeLogPage] = useState(0);
  // Short default window protects startup. Managers can choose 14 days
  // or enter a custom date range to search all historical records.
  const [timeLogLookbackDays, setTimeLogLookbackDays] = useState(7);
  const [timeLogLoading, setTimeLogLoading] = useState(false);
  // Historical views fetch a bounded initial set. Additional pages are
  // requested by the manager only when necessary.
  const [timeLogHistoryHasMore, setTimeLogHistoryHasMore] = useState(false);
  const [timeLogHistoryOffset, setTimeLogHistoryOffset] = useState(0);
  const [timeLogLoadingMore, setTimeLogLoadingMore] = useState(false);
  const timeLogLoadMoreInFlightRef = useRef(false);
  const timeLogQueryKeyRef = useRef("");
  const [timeLogLoadError, setTimeLogLoadError] = useState("");
  const [attendanceDetailDepartment, setAttendanceDetailDepartment] =
  useState("");

const [attendanceDetailView, setAttendanceDetailView] =
  useState("Scheduled");

  const [timeLogTableFilters, setTimeLogTableFilters] = useState({
  category: "All",
  approval: "All",
  payable: "All",
  sortOrder: "newest",
});
useEffect(() => { setTimeLogPage(0); }, [filters.employee, filters.startDate, filters.endDate, filters.lob, filters.department, filters.subDepartment, filters.teamLeader, filters.country, timeLogTableFilters.category, timeLogTableFilters.approval, timeLogTableFilters.payable]);


useEffect(() => {
  if (tab !== "reporting") {
    return undefined;
  }

  // Update live reporting every 30 seconds so an
  // active Break/Bathroom/Working status continues
  // increasing without requiring a manual refresh.
  setReportingNow(Date.now());

  const timer = window.setInterval(() => {
    setReportingNow(Date.now());
  }, 30000);

  return () => {
    window.clearInterval(timer);
  };
}, [tab]);

  async function syncWorkforcePlanningSheet(options = {}) {
    const { silent = false, automatic = false } = options;

    try {
      const [
  workforceRows,
  breakRows,
  balanceRows,
  exceptionRows,
] = await Promise.all([
  fetchWorkforceSheetRows(),
  fetchBreaksSheetRows(),
  fetchBalanceSheetRows(),
  fetchScheduleExceptionRows(),
]);

      if (
  !workforceRows.length &&
  !breakRows.length &&
  !balanceRows.length &&
  !exceptionRows.length
) {
        if (!silent) {
          showToast(
            "Workforce sheet not synced",
            "No matching rows were found in Roster, Breaks, or employee_balances. Confirm the sheet is shared with viewer access and contains Employee ID or Name.",
            "warning"
          );
        }
        return { updatedCount: 0, importedCount: 0, missingCount: 0, breakUpdatedCount: 0, balanceUpdatedCount: 0 };
      }

      let rosterResult = { employees, updatedCount: 0, importedCount: 0, missingCount: 0 };
      let breakResult = { employees, updatedCount: 0, missingCount: 0 };
      let balanceResult = { employees, updatedCount: 0, missingCount: 0 };

      let finalSyncedEmployees = [];

rosterResult = mergeWorkforceRowsIntoEmployees(
  employees,
  workforceRows,
  { importMissing: false }
);
breakResult = mergeBreakRowsIntoEmployees(rosterResult.employees, breakRows);
balanceResult = mergeBalanceRowsIntoEmployees(breakResult.employees, balanceRows);

/*
  Schedule exceptions are synchronized securely by Google Apps Script.

  The browser intentionally does NOT call /api/sync-schedule-exceptions
  because SCHEDULE_SYNC_SECRET must remain server-side.

  After the Google Apps Script synchronization runs, simply reload
  the current Supabase schedule exceptions here.
*/
await loadScheduleExceptions();

const exceptionSyncResult = {
  syncedCount: 0,
  source: "Google Apps Script / server-side sync",
};

console.log(
  "Schedule exceptions loaded after server-side sync:",
  exceptionSyncResult
);

/*
  Use the fully merged workforce employee data
  when building schedule versions.

  At this point roster, break and balance data
  have already been resolved for this sync.
*/
finalSyncedEmployees =
  balanceResult.employees;

// The spreadsheet's planning balance may be stale. Preserve the live
// Supabase PTO ledger when applying a manual workforce/roster refresh.
if (supabase) {
  const { data: livePtoRows, error: livePtoError } = await supabase
    .from("employee_balances")
    .select("employee_id,current_available_days,available_days,pto_balance_days,vacation_days,vacation_taken");
  if (livePtoError) throw new Error("Live vacation balances could not be refreshed; roster sync was stopped to protect PTO.");
  finalSyncedEmployees = applyLivePtoSnapshot(finalSyncedEmployees, employees, livePtoRows || []);
}

/*
  Build one schedule-version row for every
  explicit employee + weekday coming from
  App_Schedules.

  Blank weekday source cells are intentionally
  ignored so Magnemite never invents schedules.
*/
const scheduleVersionRows =
  buildScheduleVersionSyncRows(
    workforceRows,
    finalSyncedEmployees
  );

console.log(
  "Schedule version rows prepared:",
  scheduleVersionRows.length,
  scheduleVersionRows.slice(0, 10)
);

/*
  Compare the current App_Schedules snapshot
  against the currently-open Supabase versions.

  The API will:
  - leave unchanged schedules alone
  - update a same-day version when necessary
  - close the previous version when a later
    schedule change becomes effective
  - insert the new effective-dated version
*/
const scheduleVersionSyncResult =
  await syncEffectiveDatedScheduleVersions(
    scheduleVersionRows,
    getAppDateKey()
  );

console.log(
  "Effective-dated schedule versions synced:",
  scheduleVersionSyncResult
);

/*
  Immediately reload schedule versions so
  Agent Portal, Payroll and historical schedule
  calculations use the newly synchronized data.
*/
await loadScheduleVersions();

setEmployees(finalSyncedEmployees);
if (false && supabase && finalSyncedEmployees.length) {
  const employeesForBreakSync =
  finalSyncedEmployees.length ? finalSyncedEmployees : breakResult.employees;

const breakRowsForSupabase =
  buildEmployeeBreakRowsForSupabase(employeesForBreakSync);

console.log(
  "Break rows prepared for Supabase:",
  breakRowsForSupabase.length,
  breakRowsForSupabase.slice(0, 5)
);


  console.log(
  "Break rows prepared for Supabase:",
  breakRowsForSupabase.length,
  breakRowsForSupabase.slice(0,5)
);

console.log("Break rows ready before upsert:", breakRowsForSupabase.length);
console.log("SUPABASE READY?", !!supabase);
console.log("BREAK ROWS READY?", breakRowsForSupabase.length);
console.log("FIRST BREAK ROW:", breakRowsForSupabase[0]);

const uniqueBreakRowsForSupabase = Array.from(
  new Map(
    breakRowsForSupabase.map((row) => [
      `${row.employee_id}-${row.day_name}`,
      row
    ])
  ).values()
);

console.log(
  "Unique break rows ready before upsert:",
  uniqueBreakRowsForSupabase.length
);

  if (breakRowsForSupabase.length) {
    
    const { data: breakUpsertData, error: breakUpsertError } = await supabase
  .from("employee_breaks")
  .upsert(uniqueBreakRowsForSupabase, {
    onConflict: "employee_id,day_name",
  })
  .select();

console.log("Employee breaks upsert result:", {
  count: breakUpsertData?.length || 0,
  error: breakUpsertError,
});

if (typeof refreshLiveData === "function") {
  await refreshLiveData();
}

    if (breakUpsertError) {
      console.warn("Employee breaks Supabase sync failed:", breakUpsertError.message);
    }
  }

  try {
  console.log("Employee sync timestamp update skipped for pilot stability.");
} catch (error) {
  console.warn("Employee sync timestamp update skipped:", error);
}
}

      const syncDate = getLocalDateKey(new Date());
      const syncedAt = new Date().toLocaleString();
      const syncMode = automatic ? "Automatic Saturday Sync" : "Manual Sync";

      if (automatic) {
        localStorage.setItem(WORKFORCE_SYNC_LAST_RUN_KEY, syncDate);
        weeklyWorkforceSyncRef.current = syncDate;
      }

      const syncResult = {
        ...rosterResult,
        breakUpdatedCount: breakResult.updatedCount,
        breakMissingCount: breakResult.missingCount,
        balanceUpdatedCount: balanceResult.updatedCount,
        balanceMissingCount: balanceResult.missingCount,
        exceptionSyncedCount:
  exceptionSyncResult.syncedCount,
      };

      setLastWorkforceSync({ ...syncResult, syncedAt, syncMode, nextScheduledSync: "Saturday 5:00 AM" });

      setDatabaseStatus(
  `${syncMode} completed: ${rosterResult.updatedCount} roster employee(s), ${breakResult.updatedCount} break schedule employee(s), ${balanceResult.updatedCount} balance row(s), and ${exceptionSyncResult.syncedCount} schedule exception row(s) synced. Protected identity fields were not overwritten.`
);

      if (!silent) {
  showToast(
    "Workforce sheet synced",
    `${rosterResult.updatedCount} roster employee(s), ${breakResult.updatedCount} break schedule employee(s), ${balanceResult.updatedCount} balance row(s), and ${exceptionSyncResult.syncedCount} schedule exception row(s) synced. Blank breaks show as Not Available.`,
    "success"
  );
}
if (finalSyncedEmployees?.length) {
  setEmployees(finalSyncedEmployees);
}

      return syncResult;
    } catch (error) {
      console.error("Workforce planning sync failed:", error);
      if (!silent) showToast("Workforce sync failed", error?.message || "Please verify the shared sheet access.", "danger");
      return { updatedCount: 0, importedCount: 0, missingCount: 0, breakUpdatedCount: 0, balanceUpdatedCount: 0 };
    }
  }

  
  useEffect(() => {
    async function loadGoogleDatabase() {
      const database = await googleGetDatabase();

      if (!database) {
  /*
    Legacy Google database bootstrap is disabled.

    Load the operational workforce sources directly
    before applying the Supabase authentication overlay.

    Source priority:
    1. App_Schedules
    2. Breaks
    3. App_Balances
    4. Supabase authentication/access
  */
  const [
    workforceRows,
    breakRows,
    balanceRows,
  ] = await Promise.all([
    fetchWorkforceSheetRows(),
    fetchBreaksSheetRows(),
    fetchBalanceSheetRows(),
  ]);

  /*
    Build the employee operational profile from
    App_Schedules.

    This restores:
    - LOB
    - Department
    - Sub-Department
    - Off Days
    - Country
    - Supervisor / Manager
    - operational schedule metadata
  */
  const rosterResult =
    mergeWorkforceRowsIntoEmployees(
      employeesSeed,
      workforceRows,
      { importMissing: true }
    );

  const breakResult =
    mergeBreakRowsIntoEmployees(
      rosterResult.employees,
      breakRows
    );

  const balanceResult =
    mergeBalanceRowsIntoEmployees(
      breakResult.employees,
      balanceRows
    );

  const workforceEmployees =
    (
      balanceResult.employees ||
      breakResult.employees ||
      rosterResult.employees ||
      employeesSeed
    ).filter(isActiveEmployee);

  /*
    Put the Google operational roster into state first.
  */
  setEmployees(workforceEmployees);

  /*
    Supabase is then applied only for authentication,
    access levels, passwords and other protected fields.

    It must not replace the Google operational schedule
    metadata above.
  */
  const loadedSupabase =
    await loadSupabaseReferenceData(
      workforceEmployees,
      setEmployees,
      setDatabaseStatus
    );

  if (!loadedSupabase) {
    setDatabaseStatus(
      workforceRows.length
        ? "Google Sheets workforce data loaded. Supabase authentication overlay was unavailable."
        : "Workforce data and Supabase profile data were unavailable."
    );
  }

  return;
}

      const sheetEmployees = (database.employees || []).map(mapEmployeeFromSheet);
      const scopeRows =
  Array.isArray(database.magnemite_scope)
    ? database.magnemite_scope
    : [];
      const sheetTime = (database.timeLogs || []).map(mapTimeFromSheet);
      const sheetRequests = (database.requests || []).map(mapRequestFromSheet);
      const sheetRules = (database.staffingRules || []).map(mapRuleFromSheet);
      const sheetLobs = (database.lobs || []).map((row) => row.LOB_Name).filter(Boolean);
      const sheetDepartments = (database.departments || []).map((row) => row.Department_Name).filter(Boolean);
      const sheetSubDepartments = (database.subDepartments || database.sub_departments || []).map((row) => row.Sub_Department_Name || row.Sub_Department || row.Name).filter(Boolean);

     const baseEmployees =
  sheetEmployees.length ? sheetEmployees : employeesSeed;

/*
  Google Sheets is the operational source of truth for:
  - schedules
  - days off
  - breaks
  - PTO balances

  Load these rows before applying the Supabase authentication overlay.
*/
const [
  workforceRows,
  breakRows,
  balanceRows,
  exceptionRows,
] = await Promise.all([
  fetchWorkforceSheetRows(),
  fetchBreaksSheetRows(),
  fetchBalanceSheetRows(),
  fetchScheduleExceptionRows(),
]);

const rosterResult = mergeWorkforceRowsIntoEmployees(
  baseEmployees,
  workforceRows,
  { importMissing: true }
);

const breakResult = mergeBreakRowsIntoEmployees(
  rosterResult.employees,
  breakRows
);

const balanceResult = mergeBalanceRowsIntoEmployees(
  breakResult.employees,
  balanceRows
);

const googleSourceEmployees =
  (balanceResult.employees || rosterResult.employees || [])
    .filter(isActiveEmployee);

const scopedGoogleEmployees =
  applyMagnemiteScopeToEmployees(
    googleSourceEmployees,
    scopeRows
  );

setEmployees(scopedGoogleEmployees);

if (sheetTime.length) {
  setTimeEntries(sheetTime);
}

if (sheetRequests.length) {
  setRequests(
    sheetRequests.map((request) => ({
      ...request,
      requested_days: requestDaysValue(request),
      hours: requestDaysValue(request),
    }))
  );
}

if (sheetRules.length) {
  setRules(sheetRules);
}

if (sheetLobs.length) {
  setLobs([...new Set(sheetLobs)]);
}

if (sheetDepartments.length) {
  setDepartments([...new Set(sheetDepartments)]);
}

if (sheetSubDepartments.length) {
  setSubDepartments([...new Set(sheetSubDepartments)]);
}

/*
  Supabase is applied afterward only for authentication and access fields.
  It does not replace the Google Sheets schedule.
*/
const loadedSupabase = await loadSupabaseReferenceData(
  scopedGoogleEmployees,
  setEmployees,
  setDatabaseStatus
);
      if (!loadedSupabase) setDatabaseStatus("Google Sheets database connected live. Workforce roster sync is scheduled for Saturday 5:00 AM or can be run manually by an admin.");
    }

    loadGoogleDatabase();
  }, []);

  useEffect(() => {
  // Do not run cleanup against an incomplete schedule snapshot:
  // otherwise a valid overnight shift could be mistaken for a day shift.
  if (
    !supabase ||
    !employees.length ||
    !scheduleVersions.length ||
    !scheduleExceptions.length
  ) {
    return undefined;
  }

  const runForgottenShiftCleanup = async () => {
    try {
      await autoStopDailyTimers();
    } catch (error) {
      console.warn(
        "Automatic forgotten-shift cleanup failed:",
        error?.message || error
      );
    }
  };

  /*
    Run once when live employee data becomes available.
    This catches shifts left open from a previous date,
    even when the browser was closed at 23:59.
  */
  runForgottenShiftCleanup();

  /*
    Recheck every five minutes while the application is open.
    The function only updates truly expired open logs.
  */
  const interval = window.setInterval(
    runForgottenShiftCleanup,
    5 * 60 * 1000
  );

  return () => {
    window.clearInterval(interval);
  };
}, [employees, scheduleVersions, scheduleExceptions, employeeBreakRows]);
 

  function showToast(title, message = "", type = "success") {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ title, message, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 4200);
  }

  const logUserAction = async ({
  actionType,
  actionCategory = null,
  employeeId = null,
  employeeName = null,
  targetTable = null,
  targetRecordId = null,
  recordsAffected = 1,
  metadata = {},
}) => {
  try {
    const { error } = await supabase.rpc("log_app_user_action", {
      p_action_type: actionType,
      p_action_category: actionCategory,
      p_employee_id: employeeId ? String(employeeId) : null,
      p_employee_name: employeeName || null,
      p_target_table: targetTable || null,
      p_target_record_id: targetRecordId
        ? String(targetRecordId)
        : null,
      p_records_affected: recordsAffected || 1,
      p_metadata: metadata || {},
    });

    if (error) {
      console.warn("Magnemite action logging failed:", error);
    }
  } catch (error) {
    console.warn("Magnemite action logging failed:", error);
  }
};

  async function runProtectedAction(key, title, handler) {
    if (actionLockRef.current.has(key)) {
      setProcessingModal({
        status: "warning",
        title: "Already processing",
        message: `${title} is already processing. Please wait a moment.`,
      });
      showToast("Duplicate click prevented", `${title} is already processing. Please wait a moment.`, "warning");
      setTimeout(() => setProcessingModal(null), 1800);
      return null;
    }

    actionLockRef.current.add(key);
    setProcessingModal({
      status: "processing",
      title: "Processing",
      message: `${title} is being saved. Please do not click again.`,
    });
    showToast("Processing", `${title} is being saved. Please do not click again.`, "info");

    try {
      const result = await handler();
      if (result !== "silent") {
        setProcessingModal({
          status: "success",
          title: "Saved successfully",
          message: `${title} was completed successfully.`,
        });
        showToast("Saved successfully", `${title} was completed.`, "success");
        setTimeout(() => setProcessingModal(null), 1600);
      } else {
        setProcessingModal(null);
      }
      return result;
    } catch (error) {
      console.error(error);
      setProcessingModal({
        status: "danger",
        title: "Action failed",
        message: error?.message || "The update was not saved. Please review and try again.",
      });
      showToast("Action failed", error?.message || "Please review the console or try again.", "danger");
      setTimeout(() => setProcessingModal(null), 2600);
      return null;
    } finally {
      actionLockRef.current.delete(key);
    }
  }

  function requestManagerOverride(message) {
    return new Promise((resolve) => {
      overrideResolverRef.current = resolve;
      setManagerOverrideModal({
        title: "Manager override required",
        message,
      });
    });
  }

  function resolveManagerOverride(approved) {
    if (overrideResolverRef.current) {
      overrideResolverRef.current(approved);
      overrideResolverRef.current = null;
    }
    setManagerOverrideModal(null);
  }

  const currentUser = sessionUserEmail
  ? employees.find(
      (employee) =>
        normalizeEmail(employee.email) ===
        normalizeEmail(sessionUserEmail)
    ) || null
  : null;
 const canAccessAdmin =
  hasAdminAccess(currentUser);

const isAuthenticated =
  Boolean(
    sessionUserEmail &&
      currentUser &&
      isActiveEmployee(currentUser)
  );

  // Measure startup only after the authenticated state is initialized.
  const firstReadyTrackedRef = useRef(false);
  useEffect(() => {
    if (isAuthenticated && !startupLoading && !firstReadyTrackedRef.current) {
      firstReadyTrackedRef.current = true;
      recordFrontendTiming("authenticated_startup_ready", performance.now());
    }
  }, [isAuthenticated, startupLoading]);

const userRole = normalizeAccessRole(
  currentUser?.access_level ||
  currentUser?.role
);

const managerRoles = [
  "Admin",
  "Manager",
  "TL",
  "Approvals",
  "Payroll",
  "Reporting",
  "HR",
  "Executive",
];

const isAgentOnly =
  !managerRoles.includes(userRole);
useEffect(() => {
  if (!isAuthenticated || !currentUser) {
    return;
  }

  const effectiveAccess =
    normalizeAccessRole(
      currentUser.access_level ||
      currentUser.role
    );

  const hasManagementAccess =
    managerRoles.includes(effectiveAccess);

  setAdminMode(hasManagementAccess);

 if (effectiveAccess === "Executive") {
  setTab("dashboard");
  return;
}

if (hasManagementAccess) {
  setTab((currentTab) =>
    currentTab === "agent"
      ? "dashboard"
      : currentTab
  );
  return;
}

/*
  If the user resolves as an employee / agent,
  always return them to their Agent Portal.

  This prevents a temporary management role during
  startup or HMR from leaving them on an inaccessible
  dashboard tab with a blank screen.
*/
setTab("agent");
}, [
  isAuthenticated,
  currentUser?.access_level,
  currentUser?.role,
]);
  const [selectedEmployeeId, setSelectedEmployeeId] =
  useState("");
  const [requestEmployeeId, setRequestEmployeeId] =
  useState("");
  const [
  selectedBalanceEmployeeIds,
  setSelectedBalanceEmployeeIds
] = useState([]);
const selectedEmployee =
  isAgentOnly
    ? currentUser
    : employees.find(
        (employee) =>
          String(
            employee.id ||
              employee.employee_id ||
              ""
          ) ===
          String(
            selectedEmployeeId || ""
          )
      ) ||
      currentUser ||
      null;
      const requestEmployee =
  isAgentOnly
    ? currentUser
    : tab === "agent"
    ? selectedEmployee
    : employees.find(
        (employee) =>
          String(
            employee.id ||
              employee.employee_id ||
              ""
          ) ===
          String(
            requestEmployeeId || ""
          )
      ) ||
      null;

useEffect(() => {
  if (isAgentOnly) {
    setRequestEmployeeId(
      currentUser?.id ||
      currentUser?.employee_id ||
      ""
    );
    return;
  }

  if (filters.employee === "All") {
    setRequestEmployeeId("");
    return;
  }

  const matchedEmployee =
    employees.find(
      (employee) =>
        String(
          employee.full_name || ""
        ).trim() ===
        String(
          filters.employee || ""
        ).trim()
    );

  setRequestEmployeeId(
    matchedEmployee?.id ||
      matchedEmployee?.employee_id ||
      ""
  );
}, [
  isAgentOnly,
  currentUser?.id,
  currentUser?.employee_id,
  filters.employee,
  employees,
]);

/*
  The app currently uses "Approvals" as the
  management profile in some records.

  For disposition visibility, treat it as
  Manager so TL / Manager users receive all
  approved disposition choices.
*/
const dispositionAccessRole =
  userRole === "Approvals"
    ? "Manager"
    : userRole;

/*
  Operational teams such as CS, LO, RET,
  Collector, CLS, Emails and Documents are
  normally stored in sub_department.

  Fall back to department when needed.
*/
const dispositionDepartment =
  selectedEmployee?.sub_department ||
  selectedEmployee?.department ||
  "";

const agentSubStatusOptions =
  useMemo(
    () =>
      getAvailableSubStatuses({
        status: agentStatus,

        lob:
          selectedEmployee?.lob ||
          "",

        department:
          dispositionDepartment,

        accessLevel:
          dispositionAccessRole,
      }),
    [
      agentStatus,
      selectedEmployee?.lob,
      dispositionDepartment,
      dispositionAccessRole,
    ]
  );

const agentDefaultSubStatus =
  getDefaultSubStatus(
    agentStatus
  ) || "";

useEffect(() => {
  setAgentSubStatus(
    getDefaultSubStatus(
      agentStatus
    ) || ""
  );

  if (
    agentStatus !==
    "System Issue"
  ) {
    setAgentDispositionNote("");
  }
}, [agentStatus]);

  
    const filteredLeaveEmployee =
  filters.employee !== "All"
    ? employees.find(
        (employee) =>
          String(employee.full_name || "").trim() ===
          String(filters.employee || "").trim()
      ) || null
    : null;

const selectedLeaveEmployee =
  filters.employee !== "All"
    ? filteredLeaveEmployee
    : null;

const selectedVacationEntitlement =
  Number(
    selectedLeaveEmployee?.vacation_entitlement_days || 0
  );

const selectedVacationTaken =
  Number(
    selectedLeaveEmployee?.vacation_taken_days || 0
  );

const selectedAvailableDays =
  Number(
    selectedLeaveEmployee?.pto_balance_days ??
    selectedLeaveEmployee?.available_days ??
    0
  );

const selectedPtoBalance =
  Number(
    selectedLeaveEmployee?.pto_balance_days ??
    selectedLeaveEmployee?.available_days ??
    0
  );
const filteredTimeLogEmployee =
  filters.employee !== "All"
    ? employees.find(
        (employee) =>
          employee.full_name === filters.employee
      ) || null
    : null;
const filteredTimeLogEmployeeId =
  filteredTimeLogEmployee?.supabase_employee_id ||
  filteredTimeLogEmployee?.employee_id ||
  filteredTimeLogEmployee?.id ||
  "";
const timeLogQueryKey = JSON.stringify([
  sessionUserEmail, isAuthenticated,
  filters.employee, String(filteredTimeLogEmployeeId),
  filters.startDate, filters.endDate,
  timeLogLookbackDays, timeLogRefreshRevision,
]);
timeLogQueryKeyRef.current = timeLogQueryKey;

  const searchingEmployees =
  tab === "employees" &&
  Boolean(search.trim());

const visibleEmployees =
  isAgentOnly && currentUser
    ? isActiveEmployee(currentUser)
      ? [currentUser]
      : []
    : employees.filter((employee) => {
        if (
          !employee ||
          !isActiveEmployee(employee)
        ) {
          return false;
        }

        const displayMode = String(
          employee.display_mode ||
          "Default"
        )
          .trim()
          .toLowerCase();

        const isSearchOnly =
          displayMode === "search only";

        if (!isSearchOnly) {
          return true;
        }

        return (
          searchingEmployees &&
          employee.searchable !== false
        );
      });

      /*
  Operational workforce.

  These employees are active and visible in Magnemite,
  but employees specifically marked as non-time-tracked
  are excluded from OPS/time/payroll interfaces.

  Their employee records remain in `employees` so:
  - authentication still works
  - management permissions still work
  - historical data remains intact
  - schedules remain stored in the database
*/
const operationalVisibleEmployees =
  visibleEmployees.filter(
    (employee) =>
      !isNonTimeTrackedEmployee(employee)
  );

 const visibleTime = isAgentOnly && currentUser?.id
  ? timeEntries.filter((t) => t.employee_id === currentUser.id)
  : timeEntries;

const visibleRequests = isAgentOnly && currentUser?.id
  ? requests.filter((r) => r.employee_id === currentUser.id)
  : requests;

const selectedEmployeeDate = selectedEmployee
  ? getEmployeeDateKey(selectedEmployee)
  : getAppDateKey();

  const [agentTimeLogs, setAgentTimeLogs] = useState([]);
  // Coalesce simultaneous initial and SUBSCRIBED reads without losing reconciliation.
  const agentRefreshInFlightRef = useRef(null);

/*
  Use one consistent employee ID for all agent
  time-log reads and timer calculations.

  Supabase employee_id is preferred because
  process_time_log_status uses the same identifier.
*/
const agentEmployeeTimeLogId =
  selectedEmployee?.supabase_employee_id ||
  selectedEmployee?.employee_id ||
  selectedEmployee?.Employee_ID ||
  selectedEmployee?.id ||
  "";
/*
  AUTHORITATIVE AGENT TIME-LOG REFRESH

  Supabase is the source of truth.

  We call this after every successful Agent action so
  the timer, My Activity Today and attendance cards do
  not depend only on a Realtime event arriving.
*/
async function refreshAgentTimeLogs() {
  if (
    !supabase ||
    !agentEmployeeTimeLogId
  ) {
    setAgentTimeLogs([]);
    return [];
  }

  const inFlightKey = String(agentEmployeeTimeLogId);
  if (agentRefreshInFlightRef.current?.key === inFlightKey) {
    return agentRefreshInFlightRef.current.promise;
  }
  const request = (async () => {
  const {
    data,
    error,
  } = await supabase
    .from("time_logs")
    .select(
      [
        "id",
        "app_log_id",
        "employee_id",
        "employee_name",
        "date",
        "status",
        "sub_status",
        "disposition_note",
        "clock_in",
        "clock_out",
        "category_start",
        "category_end",
        "duration_minutes",
        "approval_status",
        "payable_status",
        "notes",
        "created_at",
      ].join(",")
    )
    .eq(
      "employee_id",
      String(agentEmployeeTimeLogId)
    )
    .order("clock_in", {
      ascending: false,
    })
    .limit(250);

  if (error) {
    console.error(
      "Unable to refresh agent time logs:",
      error
    );

    return [];
  }

  const normalizedLogs =
    (data || []).map((log) => ({
      ...log,

      /*
        Keep Agent Portal compatible with the
        application's existing category property.
      */
      category:
        log.status ||
        log.category ||
        "Working",

      /*
        Some historical/RPC-created rows currently
        have date = NULL. Derive it from the timestamp
        until the database RPC is normalized later.
      */
      date:
        log.date ||
        String(
          log.clock_in ||
          log.category_start ||
          log.created_at ||
          ""
        ).slice(0, 10),
    }));

  setAgentTimeLogs(
    normalizedLogs
  );

  console.log(
    "Agent time logs refreshed:",
    normalizedLogs.length
  );

  return normalizedLogs;
  })();
  const activeRequest = { key: inFlightKey, promise: request };
  agentRefreshInFlightRef.current = activeRequest;
  try {
    return await request;
  } finally {
    if (agentRefreshInFlightRef.current === activeRequest) {
      agentRefreshInFlightRef.current = null;
    }
  }
}

const currentOpenStatusLog = useMemo(() => {
  if (!selectedEmployee || !agentEmployeeTimeLogId) {
    return null;
  }

  /*
    Agent Portal uses the dedicated Supabase-backed
    agentTimeLogs state.

    Management views continue using timeEntries.
  */
  const sourceLogs =
  tab === "agent"
    ? agentTimeLogs
    : timeEntries;

  return (
    sourceLogs
      .filter((entry) => {
        const sameEmployee =
          String(entry.employee_id || "") ===
          String(agentEmployeeTimeLogId);

        const entryDate = String(
          entry.date ||
          entry.clock_in ||
          entry.category_start ||
          entry.created_at ||
          ""
        ).slice(0, 10);

        /*
          A timer can only run from a genuinely
          open database time log.
        */
        const isOpen =
          !entry.clock_out &&
          !entry.category_end;

        return (
          sameEmployee &&
          entryDate === selectedEmployeeDate &&
          isOpen
        );
      })
      .sort((a, b) => {
        const aTime = new Date(
          a.clock_in ||
          a.category_start ||
          a.created_at ||
          0
        ).getTime();

        const bTime = new Date(
          b.clock_in ||
          b.category_start ||
          b.created_at ||
          0
        ).getTime();

        return bTime - aTime;
      })[0] || null
  );
}, [
  selectedEmployee,
  selectedEmployeeDate,
  agentEmployeeTimeLogId,
  timeEntries,
  agentTimeLogs,
  isAgentOnly,
  tab,
]);
useEffect(() => {
  /*
    Agent Portal realtime time-log synchronization.

    Initial load retrieves recent time_logs.
    Realtime keeps the open Agent Portal updated
    when INSERT / UPDATE / DELETE events occur.
  */
  if (
    tab !== "agent" ||
    !agentEmployeeTimeLogId ||
    !supabase
  ) {
    setAgentTimeLogs([]);
    return undefined;
  }

  let cancelled = false;

  const agentTimeLogChannel = supabase
    .channel(
      `magnemite-agent-time-logs-${String(
        agentEmployeeTimeLogId
      )}`
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "time_logs",
        filter:
          `employee_id=eq.${String(
            agentEmployeeTimeLogId
          )}`,
      },
      (payload) => {
        if (cancelled) {
          return;
        }

        const eventType =
          payload?.eventType || "";

        const changedRow =
          eventType === "DELETE"
            ? payload?.old
            : payload?.new;

        if (!changedRow?.id) {
          return;
        }

        console.log(
          "Agent realtime time-log event:",
          eventType,
          changedRow
        );

        setAgentTimeLogs((currentLogs) => {
          const remainingLogs =
            currentLogs.filter(
              (log) =>
                String(log.id || "") !==
                String(changedRow.id)
            );

          if (eventType === "DELETE") {
            return remainingLogs;
          }

          return [
            changedRow,
            ...remainingLogs,
          ]
            .sort((a, b) => {
              const aTime = new Date(
                a.clock_in ||
                  a.category_start ||
                  a.created_at ||
                  0
              ).getTime();

              const bTime = new Date(
                b.clock_in ||
                  b.category_start ||
                  b.created_at ||
                  0
              ).getTime();

              return bTime - aTime;
            })
            .slice(0, 250);
        });
      }
    )
    .subscribe((status) => {
      console.log(
        "Agent realtime subscription:",
        status
      );

      // Reconcile after subscription setup to close the gap between
      // initial fetch and realtime subscription activation.
      if (status === "SUBSCRIBED" && !cancelled) {
        void refreshAgentTimeLogs();
      }
    });

  /*
    Initial load does not wait for the
    realtime subscription to connect.
  */
  void refreshAgentTimeLogs();

  /*
    Remove the channel when leaving Agent Portal
    or changing employee.
  */
  return () => {
    cancelled = true;

    supabase.removeChannel(
      agentTimeLogChannel
    );
  };
}, [
  tab,
  agentEmployeeTimeLogId,
  supabase,
]);
const visibleActivity = useMemo(() => {
    if (!selectedEmployee) {
    return [];
  }

  /*
    Match every possible employee ID used by
    Magnemite / Supabase.
  */
  const employeeIds = [
    selectedEmployee.id,
    selectedEmployee.employee_id,
    selectedEmployee.supabase_employee_id,
    selectedEmployee.Employee_ID,
  ]
    .map((value) =>
      String(value || "").trim()
    )
    .filter(Boolean);

  /*
    Rebuild My Activity Today directly from
    Supabase time_logs instead of browser memory.
  */
  const activitySource =
  tab === "agent"
    ? agentTimeLogs
    : timeEntries;

const todaysLogs = activitySource
    .filter((entry) => {
      const entryEmployeeId =
        String(
          entry.employee_id || ""
        ).trim();

      const sameEmployee =
        employeeIds.includes(
          entryEmployeeId
        );

      const entryDate =
        String(
          entry.date ||
          entry.clock_in ||
          entry.category_start ||
          entry.created_at ||
          ""
        ).slice(0, 10);

      return (
        sameEmployee &&
        entryDate === selectedEmployeeDate
      );
    })
    .sort((a, b) => {
      const aTime = new Date(
        a.clock_in ||
        a.category_start ||
        a.created_at ||
        0
      ).getTime();

      const bTime = new Date(
        b.clock_in ||
        b.category_start ||
        b.created_at ||
        0
      ).getTime();

      return aTime - bTime;
    });

  /*
    Convert time_logs into the format expected
    by the existing ActivityList component.
  */
  const activities = todaysLogs.map(
    (entry, index) => ({
      id:
        `ACT-${
          entry.supabase_id ||
          entry.id ||
          entry.app_log_id ||
          index
        }`,

      employee_id:
        entry.employee_id,

      employee_name:
        entry.employee_name ||
        selectedEmployee.full_name ||
        "",

      date:
        selectedEmployeeDate,

      action:
        index === 0
          ? "Shift Started"
          : "Status Changed",

      time:
        formatLogTimeForInput(
          entry.clock_in ||
          entry.category_start ||
          entry.created_at,
          entry,
          employees
        ),

      status:
        entry.category ||
        entry.status ||
        "Working",

      sub_status:
        entry.sub_status || "",

      disposition_note:
        entry.disposition_note || "",
    })
  );

  /*
    If today's final time log is closed and
    there is no active/open log, show Shift Ended.
  */
  const lastLog =
    todaysLogs[
      todaysLogs.length - 1
    ];

  const hasOpenLog =
    todaysLogs.some(
      (entry) =>
        !entry.clock_out &&
        !entry.category_end
    );

  if (
    lastLog &&
    !hasOpenLog &&
    (
      lastLog.clock_out ||
      lastLog.category_end
    )
  ) {
    activities.push({
      id:
        `ACT-END-${
          lastLog.supabase_id ||
          lastLog.id ||
          lastLog.app_log_id ||
          "today"
        }`,

      employee_id:
        lastLog.employee_id,

      employee_name:
        lastLog.employee_name ||
        selectedEmployee.full_name ||
        "",

      date:
        selectedEmployeeDate,

      action:
        "Shift Ended",

      time:
        formatLogTimeForInput(
          lastLog.clock_out ||
          lastLog.category_end,
          lastLog,
          employees
        ),

      status:
        lastLog.category ||
        lastLog.status ||
        "Working",

      sub_status:
        lastLog.sub_status || "",

      disposition_note:
        lastLog.disposition_note || "",
    });
  }

  /*
    Display most recent activity first.
  */
  return activities.reverse();
}, [
  selectedEmployee,
  selectedEmployeeDate,
  timeEntries,
  employees,
  agentTimeLogs,
  isAgentOnly,
  tab,
]);

  
  const filteredVisibleEmployees = operationalVisibleEmployees.filter((employee) => {
  if (!employee) return false;
    const assignedLeader = String(
  employee.team_leader ||
    employee.supervisor ||
    employee.manager ||
    ""
).trim();

return (
  (filters.lob === "All" ||
    employee.lob === filters.lob) &&

  (filters.department === "All" ||
    employee.department === filters.department) &&

  (filters.subDepartment === "All" ||
    employee.sub_department === filters.subDepartment) &&

  (filters.teamLeader === "All" ||
    assignedLeader === filters.teamLeader) &&

  (filters.employee === "All" ||
    employee.full_name === filters.employee) &&

  (filters.country === "All" ||
    employee.country === filters.country)
);
  });

  /*
    Each weekday schedule row represents its own date in the current local
    week. Never evaluate all seven rows using today's date; that misapplies
    future-effective exceptions to earlier days and gives inconsistent views.
  */
  const getCurrentWeekdayDate = (employee, dayName) => {
    const localToday = getEmployeeDateKey(employee);
    const todayNoon = new Date(`${localToday}T12:00:00Z`);
    const todayIndex = todayNoon.getUTCDay();
    const dayIndex = WEEK_DAYS.indexOf(dayName);
    if (dayIndex < 0) return localToday;
    const offset = dayIndex - todayIndex;
    todayNoon.setUTCDate(todayNoon.getUTCDate() + offset);
    return getAppDateKey(todayNoon);
  };

  /*
    The Schedule Management grid represents the upcoming recurring assignment,
    not the past days in the Agent Portal's historical current-week overview.
    For dates earlier this week, evaluate the next occurrence instead.
  */
  const getNextRecurringScheduleDate = (employee, day) => {
    const today = getEmployeeDateKey(employee);
    const weekDate = getCurrentWeekdayDate(employee, day);
    if (weekDate >= today) return weekDate;
    const next = new Date(`${weekDate}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 7);
    return next.toISOString().slice(0, 10);
  };

  const getEffectiveOffDaysForEmployee = (employee) => {
  if (!employee) return "";

  /*
    Off-days field describes the current recurring assignment, rather than
    retrospectively including an already-past weekday before an approved
    midweek effective date. The historical day row itself retains its date.
  */

  return WEEK_DAYS
    .filter((day) => {
      const effectiveSchedule =
        getStableSchedule(
          employee,
          scheduleVersions,
          day,
          employeeBreakRows,
          scheduleExceptions,
          getNextRecurringScheduleDate(employee, day)
        );

      return (
        effectiveSchedule?.is_scheduled === false &&
        !effectiveSchedule?.has_schedule_exception
      );
    })
    .join(", ");
};

const scheduleRows =
  filters.employee !== "All"
    ? (() => {
        const employee =
          filteredVisibleEmployees[0];

        /*
          Never fall back to the signed-in manager.
          If the selected employee is not part of the
          operational workforce, show no schedule rows.
        */
        if (!employee) {
          return [];
        }

        return WEEK_DAYS.map((day) => ({
          employee,
          day,

          schedule: getStableSchedule(
            employee,
            scheduleVersions,
            day,
            employeeBreakRows,
            scheduleExceptions,
            getNextRecurringScheduleDate(employee, day)
          ),
        }));
      })()
    : filteredVisibleEmployees.map(
        (employee) => {
          const employeeDay =
            todayDayName(
              getEmployeeTimeZone(employee)
            );

          return {
            employee,
            day: employeeDay,

            schedule: getStableSchedule(
              employee,
              scheduleVersions,
              employeeDay,
              employeeBreakRows,
              scheduleExceptions
            ),
          };
        }
      );

  const attendanceHeadcount = useMemo(() => {
  /*
    The Start Date filter controls the attendance date.

    When no date is selected, the report defaults to today
    in the Magnemite application timezone.
  */
  const reportDate =
    filters.startDate ||
    getAppDateKey();

  const reportDateObject =
    new Date(`${reportDate}T12:00:00`);

  /*
    Employees with at least one time log on the selected
    date are considered Logged In.
  */
  const loggedEmployeeIds = new Set(
    timeEntries
      .filter((entry) => {
        const entryDate = String(
          entry.date ||
          entry.clock_in ||
          entry.category_start ||
          entry.created_at ||
          ""
        ).slice(0, 10);

        return entryDate === reportDate;
      })
      .map((entry) =>
        String(entry.employee_id || "").trim()
      )
      .filter(Boolean)
  );

  /*
    Only active employees are included in attendance.
  */
  const activeEmployees =
    filteredVisibleEmployees.filter((employee) => {
      const status = String(
        employee.employment_status ||
        employee.status ||
        ""
      )
        .trim()
        .toLowerCase();

      return status === "active";
    });

  /*
    Remove employees whose normal schedule marks the
    selected weekday as an off day.
  */
  const scheduledEmployees =
  activeEmployees.filter((employee) => {
    const employeeTimeZone =
      getEmployeeTimeZone(employee);

    const weekday = todayDayName(
      employeeTimeZone,
      reportDateObject
    );

    const schedule =
      getStableSchedule(
        employee,
        scheduleVersions,
        weekday,
        employeeBreakRows,
        scheduleExceptions,
        reportDate
      );

    return schedule.is_scheduled !== false;
  });

  /*
    Find one approved absence covering the selected date.

    A request counts only when:
    - it belongs to the employee;
    - its status is Approved;
    - its type is an approved absence type;
    - the selected report date falls inside the request.
  */
  const findApprovedAbsence = (employeeId) =>
    requests.find((request) => {
      const requestEmployeeId = String(
        request.employee_id ||
        request.Employee_ID ||
        ""
      ).trim();

      const requestStatus = String(
        request.status ||
        request.approval_status ||
        request.Status ||
        ""
      )
        .trim()
        .toLowerCase();

      const requestType = String(
        request.type ||
        request.request_type ||
        request.Request_Type ||
        ""
      ).trim();

      return (
        requestEmployeeId === String(employeeId) &&
        requestStatus === "approved" &&
        APPROVED_ATTENDANCE_ABSENCE_TYPES.includes(
          requestType
        ) &&
        requestCoversDate(
          request,
          reportDate
        )
      );
    });

  const departmentMap = new Map();

  scheduledEmployees.forEach((employee) => {
    const department =
      employee.department ||
      "Unassigned";

    if (!departmentMap.has(department)) {
      departmentMap.set(department, {
        department,

        scheduled: 0,
loggedIn: 0,
holiday: 0,
approvedAbsence: 0,
noLogin: 0,
attendancePercent: 0,

scheduledEmployees: [],
loggedInEmployees: [],
holidayEmployees: [],
approvedAbsenceEmployees: [],
noLoginEmployees: [],
      });
    }

    const row =
      departmentMap.get(department);

    row.scheduled += 1;

    const employeeId = String(
  employee.supabase_employee_id ||
  employee.employee_id ||
  employee.Employee_ID ||
  employee.id ||
  ""
).trim();

    const employeeTimeZone =
      getEmployeeTimeZone(employee);

    const employeeReportDay =
      todayDayName(
        employeeTimeZone,
        reportDateObject
      );

    const employeeSchedule =
  getStableSchedule(
    employee,
    scheduleVersions,
    employeeReportDay,
    employeeBreakRows,
    scheduleExceptions,
    reportDate
  );

    const scheduledMinutes =
      minutesBetween(
        employeeSchedule.shift_start,
        employeeSchedule.shift_end
      );

    const employeeLogsForDate =
      timeEntries.filter((entry) => {
        const sameEmployee =
          String(
            entry.employee_id || ""
          ).trim() === employeeId;

        const entryDate = String(
          entry.date ||
          entry.clock_in ||
          entry.category_start ||
          entry.created_at ||
          ""
        ).slice(0, 10);

        return (
          sameEmployee &&
          entryDate === reportDate
        );
      });

    const trackedMinutes =
      employeeLogsForDate.reduce(
        (total, entry) => {
          const isOpen =
            !entry.clock_out &&
            !entry.category_end;

          const savedDuration =
            Number(entry.duration_minutes);

          if (
            !isOpen &&
            Number.isFinite(savedDuration) &&
            savedDuration > 0
          ) {
            return total + savedDuration;
          }

          const startValue =
            entry.clock_in ||
            entry.category_start ||
            entry.created_at;

          const endValue =
            entry.clock_out ||
            entry.category_end;

          if (startValue && endValue) {
            const startTimestamp =
              new Date(startValue).getTime();

            const endTimestamp =
              new Date(endValue).getTime();

            if (
              !Number.isNaN(startTimestamp) &&
              !Number.isNaN(endTimestamp)
            ) {
              return (
                total +
                Math.max(
                  0,
                  Math.round(
                    (
                      endTimestamp -
                      startTimestamp
                    ) / 60000
                  )
                )
              );
            }

            return (
              total +
              minutesBetween(
                startValue,
                endValue
              )
            );
          }

          /*
            Include an open status only when reviewing
            the employee's current local date.
          */
          const employeeCurrentDate =
            getEmployeeDateKey(employee);

          if (
            isOpen &&
            reportDate === employeeCurrentDate
          ) {
            const openStartTimestamp =
              startValue
                ? new Date(
                    startValue
                  ).getTime()
                : NaN;

            if (
              !Number.isNaN(
                openStartTimestamp
              )
            ) {
              return (
                total +
                Math.max(
                  0,
                  Math.floor(
                    (
                      Date.now() -
                      openStartTimestamp
                    ) / 60000
                  )
                )
              );
            }
          }

          return total;
        },
        0
      );

    const timeAttendancePercent =
      scheduledMinutes > 0
        ? Math.min(
            100,
            (
              trackedMinutes /
              scheduledMinutes
            ) * 100
          )
        : 0;

    const approvedAbsence =
  findApprovedAbsence(employeeId);

const holiday =
  isHolidayForCountry(
    employee.country || "",
    reportDate,
    countryHolidays
  );

const holidayName =
  holiday?.holiday_name || "";

/*
  Classification priority:

  1. Logged In
  2. Holiday
  3. Approved Absence
  4. No Login / Unjustified

  Holiday takes priority over PTO/VTO when
  the employee did not work that day.
*/
const attendanceStatus =
  loggedEmployeeIds.has(employeeId)
    ? "Logged In"
    : holiday
    ? "Holiday"
    : approvedAbsence
    ? "Approved Absence"
    : "Unjustified No Login";

    const approvedAbsenceType =
      approvedAbsence
        ? String(
            approvedAbsence.type ||
            approvedAbsence.request_type ||
            approvedAbsence.Request_Type ||
            "Approved Leave"
          )
        : "";

    const employeeSummary = {
      id: employeeId,

      name:
        employee.full_name ||
        employee.employee_name ||
        employee.name ||
        "Unknown Employee",

      email:
        employee.email ||
        employee.employee_email ||
        "",

      department:
        employee.department ||
        "Unassigned",

      subDepartment:
        employee.sub_department ||
        "",

      accessLevel:
        employee.access_level ||
        employee.role ||
        "Employee",

      country:
        employee.country ||
        "",

      lob:
        employee.lob ||
        "",

      scheduledMinutes,
      trackedMinutes,

      scheduledHours:
        scheduledMinutes / 60,

      trackedHours:
        trackedMinutes / 60,

      timeAttendancePercent,

      attendanceStatus,
holidayName,
approvedAbsenceType,

      approvedAbsenceReason:
        approvedAbsence?.reason ||
        approvedAbsence?.manager_notes ||
        "",
    };

    row.scheduledEmployees.push(
      employeeSummary
    );

    if (
  attendanceStatus === "Logged In"
) {
  row.loggedIn += 1;

  row.loggedInEmployees.push(
    employeeSummary
  );
} else if (
  attendanceStatus === "Holiday"
) {
  row.holiday += 1;

  row.holidayEmployees.push(
    employeeSummary
  );
} else if (
  attendanceStatus ===
  "Approved Absence"
) {
      row.approvedAbsence += 1;

      row.approvedAbsenceEmployees.push(
        employeeSummary
      );
    } else {
      row.noLoginEmployees.push(
        employeeSummary
      );
    }
  });

  const departments =
    Array.from(departmentMap.values())
      .map((row) => {
        /*
          No Login now represents only employees who
          neither logged in nor had an approved absence.
        */
        const noLogin =
          Math.max(
            0,
            row.scheduled -
  row.loggedIn -
  row.holiday -
  row.approvedAbsence
          );

        /*
          Attendance Compliance includes employees who
          logged in plus employees with approved leave.
        */
        const attendancePercent =
          row.scheduled > 0
            ? Math.round(
                (
                  (
                    row.loggedIn +
row.holiday +
row.approvedAbsence
                  ) /
                  row.scheduled
                ) * 100
              )
            : 0;

        return {
          ...row,
          noLogin,
          attendancePercent,
        };
      })
      .sort((a, b) =>
        a.department.localeCompare(
          b.department
        )
      );

  const scheduled =
    departments.reduce(
      (total, row) =>
        total + row.scheduled,
      0
    );

  const loggedIn =
    departments.reduce(
      (total, row) =>
        total + row.loggedIn,
      0
    );
const holiday =
  departments.reduce(
    (total, row) =>
      total + row.holiday,
    0
  );

  const approvedAbsence =
    departments.reduce(
      (total, row) =>
        total + row.approvedAbsence,
      0
    );

  const noLogin =
  Math.max(
    0,
    scheduled -
      loggedIn -
      holiday -
      approvedAbsence
  );

  const attendancePercent =
  scheduled > 0
    ? Math.round(
        (
          (
            loggedIn +
            holiday +
            approvedAbsence
          ) /
          scheduled
        ) * 100
      )
    : 0;

  return {
  reportDate,
  scheduled,
  loggedIn,
  holiday,
  approvedAbsence,
  noLogin,
  attendancePercent,
  departments,
};

}, [
  filters.startDate,
  filteredVisibleEmployees,
  timeEntries,
  requests,
  countryHolidays,
  scheduleVersions,
  employeeBreakRows,
  scheduleExceptions,
]);

const selectedAttendanceDepartment =
  attendanceHeadcount.departments.find(
    (departmentRow) =>
      departmentRow.department ===
      attendanceDetailDepartment
  ) || null;

const selectedAttendanceEmployees =
  !selectedAttendanceDepartment
    ? []
    : attendanceDetailView === "Logged In"
    ? selectedAttendanceDepartment.loggedInEmployees
    : attendanceDetailView === "Holiday"
    ? selectedAttendanceDepartment.holidayEmployees
    : attendanceDetailView ===
      "Approved Absence"
    ? selectedAttendanceDepartment
        .approvedAbsenceEmployees
    : attendanceDetailView === "No Login"
    ? selectedAttendanceDepartment.noLoginEmployees
    : selectedAttendanceDepartment
        .scheduledEmployees;

  const agentWeeklySchedule = useMemo(() => {
  if (!selectedEmployee) return [];

  const scheduleEmployee =
    employees.find(
      (employee) =>
        String(
          employee.id ||
          employee.employee_id ||
          ""
        ) ===
        String(
          selectedEmployee.id ||
          selectedEmployee.employee_id ||
          ""
        )
    ) ||
    employees.find(
      (employee) =>
        normalizeEmail(employee.email) ===
        normalizeEmail(selectedEmployee.email)
    ) ||
    selectedEmployee;

  const employeeTimeZone =
    getEmployeeTimeZone(scheduleEmployee);

  const employeeTodayKey =
    getEmployeeDateKey(scheduleEmployee);

  const employeeToday =
    new Date(`${employeeTodayKey}T12:00:00`);

  /*
    JavaScript:
    Sunday = 0
    Monday = 1

    This calculates the Monday belonging to the
    employee's current local week.
  */
  const currentDayIndex =
    employeeToday.getDay();

  const daysFromMonday =
    currentDayIndex === 0
      ? -6
      : 1 - currentDayIndex;

  const mondayDate =
    new Date(employeeToday);

  mondayDate.setDate(
    employeeToday.getDate() +
      daysFromMonday
  );

  const weeklyDays = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ];

  return weeklyDays.map(
    (day, index) => {
      const rowDate =
        new Date(mondayDate);

      rowDate.setDate(
        mondayDate.getDate() + index
      );

      const dateKey =
        getLocalDateKey(rowDate);

      const schedule =
  getStableSchedule(
    scheduleEmployee,
    scheduleVersions,
    day,
    employeeBreakRows,
    scheduleExceptions,
    dateKey
  );

      const employeeIdentifierCandidates = [
  scheduleEmployee.employee_id,
  scheduleEmployee.Employee_ID,
  scheduleEmployee.id,
  scheduleEmployee.supabase_employee_id,
]
  .map((value) =>
    String(value || "").trim().toLowerCase()
  )
  .filter(Boolean);

      const matchingException =
        scheduleExceptions.find(
          (exceptionRow) => {
            const exceptionEmployeeId =
              String(
                exceptionRow?.employee_id ||
                exceptionRow?.Employee_ID ||
                ""
              ).trim();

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
                dateKey >=
                  exceptionStartDate) &&
              (!exceptionEndDate ||
                dateKey <=
                  exceptionEndDate);

            return (
              employeeIdentifierCandidates.includes(
  exceptionEmployeeId.toLowerCase()
) &&
              exceptionDay === day &&
              dateIsValid &&
              normalizeBoolean(
                exceptionRow?.enabled ??
                  exceptionRow?.Enabled
              )
            );
          }
        );

      /*
  Weekly Overview must use the resolved
  effective-dated schedule as the source of truth.

  Do not use employee.off_days here because that
  field may be older than the current schedule version.
*/
const isOffDay =
  schedule.is_scheduled === false &&
  !schedule.has_schedule_exception;

return {
  employee: scheduleEmployee,
  day,
  date: dateKey,
  schedule,
  isToday:
    dateKey === employeeTodayKey,
  isOffDay,
  isException:
    Boolean(
      schedule.has_schedule_exception
    ),
};
    }
  );
}, [
  employees,
  selectedEmployee,
  scheduleVersions,
  employeeBreakRows,
  scheduleExceptions,
]);

/*
  Preserve the existing single-day object because
  Today’s Attendance and other Agent Portal sections
  already depend on agentScheduleRow.
*/
const agentScheduleRow =
  agentWeeklySchedule.find(
    (row) => row.isToday
  ) ||
  agentWeeklySchedule[0] ||
  null;

const agentShiftSummary =
  buildShiftSummaryFromSchedule(
    agentScheduleRow?.schedule
  );

  const use12HourAgentShiftFormat =
  String(
    selectedEmployee?.id ||
    selectedEmployee?.employee_id ||
    ""
  ) === "93003954";

const agentShiftSummaryForDisplay =
  use12HourAgentShiftFormat
    ? {
        ...agentShiftSummary,
        label: formatTimeRange12Hour(
          agentScheduleRow?.schedule?.shift_start,
          agentScheduleRow?.schedule?.shift_end
        ),
        detail:
          `First Break: ${formatTimeRange12Hour(
            agentScheduleRow?.schedule?.break_start,
            agentScheduleRow?.schedule?.break_end
          )} · Second Break: ${formatTimeRange12Hour(
            agentScheduleRow?.schedule?.second_break_start,
            agentScheduleRow?.schedule?.second_break_end
          )}`,
      }
    : agentShiftSummary;

  const agentIsOffToday =
  agentScheduleRow?.schedule
    ?.is_scheduled === false;

      async function saveScheduleChanges() {
  showToast(
    "Schedule managed in Google Sheets",
    "App_Schedules is currently the schedule source of truth. Update schedules in Google Sheets and then select Sync Roster.",
    "info"
  );
}
async function loadScheduleExceptions() {
  if (!supabase) {
    setScheduleExceptions([]);
    return [];
  }

  const { data, error } = await supabase
    .from("schedule_exceptions")
    .select("*")
    .eq("enabled", true)
    .order("priority", { ascending: false });

  if (error) {
    console.warn("Schedule exceptions load failed:", error.message);
    return [];
  }

  const loadedExceptions = (Array.isArray(data) ? data : []).sort((a, b) => {
    const priorityDiff = Number(b.priority || 0) - Number(a.priority || 0);
    if (priorityDiff) return priorityDiff;
    const startDiff = String(b.start_date || "").localeCompare(String(a.start_date || ""));
    if (startDiff) return startDiff;
    return String(a.exception_id || "").localeCompare(String(b.exception_id || ""));
  });
  setScheduleExceptions(loadedExceptions);
  return loadedExceptions;
}

async function loadCountryHolidays() {
  if (!supabase) {
    return [];
  }

  const {
    data,
    error,
  } = await supabase
    .from("country_holidays")
    .select("*")
    .eq("active", true)
    .order("holiday_date", {
      ascending: true,
    });

  if (error) {
    console.warn(
      "Country holidays load failed:",
      error.message
    );

    return [];
  }

  const loadedHolidays =
    Array.isArray(data)
      ? data
      : [];

  setCountryHolidays(
    loadedHolidays
  );

  console.log(
    "Country holidays loaded:",
    loadedHolidays.length,
    loadedHolidays
  );

  return loadedHolidays;
}

async function loadScheduleVersions() {
  if (!supabase) {
    setScheduleVersions([]);
    return [];
  }

  try {
    const pageSize = 1000;
    let from = 0;
    let allRows = [];

    while (true) {
      const { data, error } = await supabase
        .from("employee_schedule_versions")
        .select("*")
        .order("employee_id", {
          ascending: true,
        })
        .order("effective_from", {
          ascending: true,
        })
        .range(
          from,
          from + pageSize - 1
        );

      if (error) {
        throw error;
      }

      const rows =
        Array.isArray(data)
          ? data
          : [];

      allRows = [
        ...allRows,
        ...rows,
      ];

      if (rows.length < pageSize) {
        break;
      }

      from += pageSize;
    }

    setScheduleVersions(allRows);

    console.log(
      "Schedule versions loaded:",
      allRows.length
    );

    return allRows;
  } catch (error) {
    console.warn(
      "Schedule versions load failed:",
      error?.message || error
    );

    setScheduleVersions([]);

    return [];
  }
}

  async function refreshLiveData() {
  /*
  Load independent reference data in parallel.

  Time logs are handled separately by the
  manager realtime loader to avoid duplicate
  historical time-log queries.
*/
  const [
    loadedExceptions,
    loadedHolidays,
    loadedSupabase,
  ] = await Promise.all([
    loadScheduleExceptions(),

    loadCountryHolidays(),

    loadSupabaseReferenceData(
      employees,
      setEmployees,
      setDatabaseStatus
    ),
  ]);

  if (supabase) {
  

  const { data: latestRequests, error: requestsError } = await supabase
    .from("requests")
    .select("*");

  if (!requestsError) {
  setRequests(
    (latestRequests || []).map((request) => ({
      ...request,

      id:
        request.app_request_id ||
        request.id,

      type:
  request.request_type ||
  request.Request_Type ||
  request.type ||
  "",

      status:
        request.status ||
        request.approval_status ||
        request.Status ||
        "Pending",

      employee_id:
        request.employee_id ||
        request.Employee_ID ||
        "",

      start_date: formatDateOnly(
        request.start_date ||
        request.Start_Date ||
        request.created_at
      ),

      end_date: formatDateOnly(
        request.end_date ||
        request.End_Date ||
        request.start_date ||
        request.Start_Date ||
        request.created_at
      ),

      requested_at:
        request.requested_at ||
        request.created_at ||
        "",
    }))
  );
} else {
  console.warn(
    "Requests refresh failed:",
    requestsError
  );
}

const {
  data: latestBreakRows,
  error: breakRowsError,
} = await supabase
  .from("employee_breaks")
  .select(
    [
      "employee_id",
      "employee_name",
      "day_name",
      "first_break_start",
      "first_break_end",
      "second_break_start",
      "second_break_end",
      "source",
      "updated_at",
    ].join(",")
  );

if (breakRowsError) {
  console.warn(
    "Employee breaks refresh failed:",
    breakRowsError
  );
} else {
  setEmployeeBreakRows(
    latestBreakRows || []
  );

  console.log(
    "Employee break rows loaded:",
    latestBreakRows?.length || 0
  );
}
}

  if (loadedSupabase) {
    showToast(
  "Live data refreshed",
  "Latest Supabase authentication, request, approval, and reference data loaded. Time logs remain synchronized through the realtime manager loader. Schedules and balances remain sourced from Google Sheets.",
  "success"
);
    return;
  }

 
}

useEffect(() => {
  if (!supabase || !isAuthenticated) {
    return undefined;
  }

  let cancelled = false;

  const loadAuthenticatedScheduleData = async () => {
    const {
      data: latestBreakRows,
      error: breakRowsError,
    } = await supabase
      .from("employee_breaks")
      .select(
        [
          "employee_id",
          "employee_name",
          "day_name",
          "first_break_start",
          "first_break_end",
          "second_break_start",
          "second_break_end",
          "source",
          "updated_at",
        ].join(",")
      );

    if (breakRowsError) {
      console.warn(
        "Authenticated employee breaks load failed:",
        breakRowsError.message
      );
      return;
    }

    if (!cancelled) {
      setEmployeeBreakRows(latestBreakRows || []);

      console.log(
        "Authenticated employee break rows loaded:",
        latestBreakRows?.length || 0
      );
    }
  };

  const loadAuthenticatedData = async () => {
    // Manager startup already loads exceptions, holidays, and breaks
    // through refreshLiveData(). Keep full loading for Agent Portal,
    // which does not enter that manager-only startup path.
    if (isAgentOnly) {
      await Promise.all([
        loadScheduleExceptions(),
        loadCountryHolidays(),
        loadScheduleVersions(),
        loadAuthenticatedScheduleData(),
      ]);
      return;
    }
    await loadScheduleVersions();
  };

loadAuthenticatedData();

return () => {
  cancelled = true;
};
}, [supabase, isAuthenticated, isAgentOnly]);

useEffect(() => {
  if (
    !supabase ||
    !isAuthenticated ||
    isAgentOnly
  ) {
    /*
      Reset the startup lock when the user
      logs out or is using the Agent portal.
    */
    liveAutoSyncRef.current = false;

    setStartupLoading(false);
    return;
  }

  let cancelled = false;

  const runLiveStartupSync = async () => {
    if (liveAutoSyncRef.current) {
      return;
    }

    liveAutoSyncRef.current = true;

    try {
      setStartupLoading(true);

      /*
        Google workforce synchronization is heavy.

        Do NOT run it during every manager login.

        Only run automatically during the configured
        Saturday synchronization window and only once
        for that date.
      */
      const syncDate =
        getLocalDateKey(new Date());

      const shouldRunSaturdaySync =
        isWeeklyWorkforceSyncWindow() &&
        weeklyWorkforceSyncRef.current !==
          syncDate;

      if (shouldRunSaturdaySync) {
        console.log(
          "Saturday workforce sync starting..."
        );

        await syncWorkforcePlanningSheet({
          silent: true,
          automatic: true,
        });
      }

      /*
        Normal startup uses Supabase.

        Requests, approvals, time logs and live
        operational information can therefore load
        without waiting for Google Sheets.
      */
      if (!cancelled) {
        await refreshLiveData();

        console.log(
          shouldRunSaturdaySync
            ? "Saturday workforce sync and live refresh completed."
            : "Fast Supabase startup refresh completed."
        );
      }
    } catch (error) {
      console.warn(
        "Live startup refresh failed:",
        error
      );
    } finally {
      if (!cancelled) {
        setStartupLoading(false);
      }
    }
  };

  runLiveStartupSync();

  return () => {
    cancelled = true;
  };
}, [
  supabase,
  isAuthenticated,
  isAgentOnly,
]);

useEffect(() => {
  if (
  !supabase ||
  !isAuthenticated ||
  isAgentOnly
) {
  return undefined;
}

let cancelled = false;

const reloadLiveLogsOnly = async () => {
  const refreshStartedAt = performance.now();
  setTimeLogLoading(true);
  setTimeLogLoadingMore(false);
  setTimeLogLoadError("");
  setTimeLogHistoryHasMore(false);
  setTimeLogHistoryOffset(0);
  try {
    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
      setTimeEntries([]);
      setSelectedTimeLogIds([]);
      throw new Error("The historical search start date must be on or before the end date.");
    }
    // Default to seven calendar days rather than loading five thousand
    // historical records on every login. Explicit Start/End filters always
    // override the rolling window and allow older dates to be retrieved.
    const customDateSearch = Boolean(filters.startDate || filters.endDate);
    // If only an end date is entered, search that 7/14-day window rather
    // than unintentionally retrieving the entire database from its start.
    const queryStartDate = filters.startDate ||
      getRecentTimeLogStartDate(timeLogLookbackDays, filters.endDate || getAppDateKey());
    const pageSize = 1000;
    const maxRows = 5000;
    const collected = [];
    // Keep older still-open shifts available for managers to close without
    // repeatedly fetching the complete historical time-log table.
    const openRowsPromise = !customDateSearch
      ? Promise.resolve((() => {
          let openQuery = supabase.from("time_logs").select("*")
            .is("clock_out", null)
            .order("created_at", { ascending: false })
            .limit(200);
          if (filters.employee !== "All" && filteredTimeLogEmployeeId) {
            openQuery = openQuery.eq("employee_id", String(filteredTimeLogEmployeeId));
          }
          return openQuery;
        })())
      : Promise.resolve({ data: [], error: null });
    for (let offset = 0; offset < maxRows; offset += pageSize) {
      let query = supabase.from("time_logs").select("*")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (filters.employee !== "All" && filteredTimeLogEmployeeId) {
        query = query.eq("employee_id", String(filteredTimeLogEmployeeId));
      }
      if (queryStartDate) query = query.gte("date", queryStartDate);
      if (filters.endDate) query = query.lte("date", filters.endDate);
      const { data, error } = await query;
      if (cancelled) return;
      if (error) throw error;
      collected.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    if (cancelled) return;
    const { data: stillOpenRows, error: openRowsError } = await openRowsPromise;
    if (cancelled) return;
    if (openRowsError) {
      console.warn("Open shift reference load failed:", openRowsError.message);
    }
    const allRows = [...collected, ...(!openRowsError ? stillOpenRows || [] : [])];
    const unique = [...new Map(allRows.map((log) => [String(log.id), log])).values()];
    const normalized = unique.map((log) => ({
      ...log,
      supabase_id: log.id,
      id: log.app_log_id || log.id,
      date: log.date || String(log.clock_in || log.category_start || log.created_at || "").slice(0, 10),
      category: log.category || log.status || "Working",
      approved: log.approval_status || log.approved || "Pending",
    }));
    setTimeEntries(normalized);
    setSelectedTimeLogIds([]);
    setTimeLogHistoryOffset(collected.length);
    setTimeLogHistoryHasMore(collected.length >= maxRows);
    console.log("Manager time logs refreshed from Supabase:", normalized.length);
    recordFrontendTiming("manager_time_logs_refresh_complete", performance.now() - refreshStartedAt);
    if (collected.length >= maxRows) {
      console.warn("Time log load reached 5,000 rows; narrow the date filters for a complete historical view.");
    }
  } catch (error) {
    if (!cancelled) {
      setTimeLogLoadError(error.message || "Unable to refresh time logs.");
      console.error("Manager time log refresh failed:", error);
      recordFrontendTiming("manager_time_logs_refresh_failed", performance.now() - refreshStartedAt, "failed");
      showToast("Time log refresh failed", error.message || "Please retry.", "danger");
    }
  } finally {
    if (!cancelled) setTimeLogLoading(false);
  }
};
reloadLiveLogsOnly();

const normalizeRealtimeLog = (log) => {
  if (!log) {
    return null;
  }

  return {
    ...log,

    supabase_id: log.id,

    id:
      log.app_log_id ||
      log.id,

    date:
      log.date ||
      String(
        log.clock_in ||
        log.category_start ||
        log.created_at ||
        ""
      ).slice(0, 10),

    category:
      log.category ||
      log.status ||
      "Working",

    approved:
      log.approval_status ||
      "Pending",
  };
};

const logMatchesCurrentFilters = (log) => {
  if (!log) {
    return false;
  }

  const logDate =
    String(
      log.date ||
      log.clock_in ||
      log.category_start ||
      log.created_at ||
      ""
    ).slice(0, 10);

  if (
    filters.employee !== "All" &&
    filteredTimeLogEmployeeId &&
    String(log.employee_id || "") !==
      String(filteredTimeLogEmployeeId)
  ) {
    return false;
  }

  const customDateSearch = Boolean(filters.startDate || filters.endDate);
  const effectiveStart = filters.startDate ||
    getRecentTimeLogStartDate(timeLogLookbackDays, filters.endDate || getAppDateKey());
  // Only retain older open shifts in the default recent view.
  // A historical date search should never include unrelated active shifts.
  if (effectiveStart && logDate < effectiveStart &&
      (customDateSearch || log.clock_out)) {
    return false;
  }

  if (filters.endDate && logDate > filters.endDate) {
    return false;
  }

  return true;
};

const channel = supabase
  .channel("magnemite-live-dashboard")
  .on(
    "postgres_changes",
    {
      event: "*",
      schema: "public",
      table: "time_logs",
    },
    (payload) => {
      const eventType =
        payload?.eventType || "";

      const rawLog =
        eventType === "DELETE"
          ? payload?.old
          : payload?.new;

      if (!rawLog?.id) {
        return;
      }

      const normalizedLog =
        normalizeRealtimeLog(rawLog);

      setTimeEntries((currentLogs) => {
        /*
          Remove the previous copy of this same
          Supabase row first.

          This handles UPDATE without creating
          duplicates.
        */
        const remainingLogs =
          currentLogs.filter((log) => {
            const existingSupabaseId =
              log.supabase_id ||
              log.id;

            return (
              String(existingSupabaseId) !==
              String(rawLog.id)
            );
          });

        /*
          DELETE:
          the existing row has already been removed.
        */
        if (eventType === "DELETE") {
          return remainingLogs;
        }

        /*
          If an INSERT/UPDATE does not belong to
          the currently selected employee/date
          filters, do not add it to this view.
        */
        if (
          !logMatchesCurrentFilters(
            normalizedLog
          )
        ) {
          return remainingLogs;
        }

        /*
          Add the changed log without re-querying
          the other 5,000 records.
        */
        return [
          normalizedLog,
          ...remainingLogs,
        ].sort((a, b) => {
          const aTime = new Date(
            a.clock_in ||
            a.category_start ||
            a.created_at ||
            0
          ).getTime();

          const bTime = new Date(
            b.clock_in ||
            b.category_start ||
            b.created_at ||
            0
          ).getTime();

          return bTime - aTime;
        });
      });
    }
  )
  .subscribe((status) => {
    console.log(
      "Live dashboard subscription:",
      status
    );
  });

return () => {
  cancelled = true;
  supabase.removeChannel(channel);
};
}, [
  isAuthenticated,
  isAgentOnly,
  filters.employee,
  filters.startDate,
  filters.endDate,
  filteredTimeLogEmployeeId,
  timeLogRefreshRevision,
  timeLogLookbackDays,
]);

// Opt-in pagination for historical date searches exceeding the 5,000-row
// initial safety limit. Avoid re-reading the already loaded 5,000 records.
async function loadMoreManagerTimeLogs() {
  if (!supabase || !isAuthenticated || isAgentOnly ||
      !timeLogHistoryHasMore || timeLogLoading || timeLogLoadingMore ||
      timeLogLoadMoreInFlightRef.current) {
    return;
  }

  const pageSize = 1000;
  const offset = timeLogHistoryOffset;
  const requestKey = timeLogQueryKey;
  const startedAt = performance.now();
  timeLogLoadMoreInFlightRef.current = true;
  setTimeLogLoadingMore(true);
  setTimeLogLoadError("");
  try {
    let query = supabase.from("time_logs").select("*")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (filters.employee !== "All" && filteredTimeLogEmployeeId) {
      query = query.eq("employee_id", String(filteredTimeLogEmployeeId));
    }
    const queryStartDate = filters.startDate ||
      getRecentTimeLogStartDate(timeLogLookbackDays, filters.endDate || getAppDateKey());
    query = query.gte("date", queryStartDate);
    if (filters.endDate) query = query.lte("date", filters.endDate);

    const { data, error } = await query;
    if (error) throw error;
    if (timeLogQueryKeyRef.current !== requestKey) return;

    const page = Array.isArray(data) ? data : [];
    const normalized = page.map((log) => ({
      ...log,
      supabase_id: log.id,
      id: log.app_log_id || log.id,
      date: log.date || String(log.clock_in || log.category_start || log.created_at || "").slice(0, 10),
      category: log.category || log.status || "Working",
      approved: log.approval_status || log.approved || "Pending",
    }));
    setTimeEntries((current) => {
      const byId = new Map(current.map((log) => [
        String(log.supabase_id || log.id), log,
      ]));
      for (const log of normalized) {
        const id = String(log.supabase_id);
        if (!byId.has(id)) byId.set(id, log);
      }
      return [...byId.values()];
    });
    setTimeLogHistoryOffset(offset + page.length);
    setTimeLogHistoryHasMore(page.length === pageSize);
    recordFrontendTiming("manager_time_logs_load_more", performance.now() - startedAt);
  } catch (error) {
    if (timeLogQueryKeyRef.current === requestKey) {
      setTimeLogLoadError(error.message || "Unable to load more time logs.");
      showToast("Historical search failed", error.message || "Please try again.", "danger");
    }
  } finally {
    timeLogLoadMoreInFlightRef.current = false;
    if (timeLogQueryKeyRef.current === requestKey) {
      setTimeLogLoadingMore(false);
    }
  }
}
  
/*
  Disabled temporarily because startup synchronization is already
  handled by runLiveStartupSync. Running both caused duplicate
  roster, breaks, and balance downloads during application startup.
*/

  function resetFilters() {
  setFilters({
    lob: "All",
    department: "All",
    subDepartment: "All",
    teamLeader: "All",
    employee: "All",
    country: "All",
    category: "All",
    startDate: "",
    endDate: "",
  });
}

  /*
  Disabled temporarily.

  runLiveStartupSync is now the only automatic startup roster sync.
  Manual Sync Roster and the planned Saturday automation remain
  available separately.
*/

  const lobOptions = [
  "All",
  ...new Set(
    operationalVisibleEmployees
      .map((employee) =>
        String(employee.lob || "").trim()
      )
      .filter(Boolean)
  ),
];

const departmentOptions = [
  "All",
  ...new Set(
    operationalVisibleEmployees
      .map((employee) =>
        String(
          employee.department || ""
        ).trim()
      )
      .filter(Boolean)
  ),
];
  const subDepartmentOptions = [
  "All",
  ...new Set(
    operationalVisibleEmployees
      .filter((employee) => {
        if (filters.department === "All") {
          return true;
        }

        return (
          String(employee.department || "").trim() ===
          filters.department
        );
      })
      .map((employee) =>
        String(
          employee.sub_department ||
          employee.subDepartment ||
          ""
        ).trim()
      )
      .filter(Boolean)
  ),
].sort((a, b) => {
  if (a === "All") return -1;
  if (b === "All") return 1;
  return a.localeCompare(b);
});
const teamLeaderOptions = [
  "All",
  ...new Set(
    operationalVisibleEmployees
      .filter((employee) => {
        const employeeDepartment = String(
          employee.department || ""
        ).trim();

        const employeeSubDepartment = String(
          employee.sub_department ||
          employee.subDepartment ||
          ""
        ).trim();

        const matchesDepartment =
          filters.department === "All" ||
          employeeDepartment === filters.department;

        const matchesSubDepartment =
          filters.subDepartment === "All" ||
          employeeSubDepartment === filters.subDepartment;

        return matchesDepartment && matchesSubDepartment;
      })
      .map((employee) =>
        String(
          employee.team_leader ||
          employee.supervisor ||
          employee.manager ||
          ""
        ).trim()
      )
      .filter(Boolean)
  ),
].sort((a, b) => {
  if (a === "All") return -1;
  if (b === "All") return 1;
  return a.localeCompare(b);
});
  const balanceFilteredEmployees =
  operationalVisibleEmployees.filter((employee) => {
  const employeeLob = String(employee.lob || "").trim();

  const employeeDepartment = String(
    employee.department || ""
  ).trim();

  const employeeSubDepartment = String(
    employee.sub_department ||
    employee.subDepartment ||
    ""
  ).trim();

  const employeeLeader = String(
    employee.team_leader ||
    employee.supervisor ||
    employee.manager ||
    ""
  ).trim();

  const employeeCountry = String(
    employee.country || ""
  ).trim();

  const matchesLob =
    filters.lob === "All" ||
    employeeLob === filters.lob;

  const matchesDepartment =
    filters.department === "All" ||
    employeeDepartment === filters.department;

  const matchesSubDepartment =
    filters.subDepartment === "All" ||
    employeeSubDepartment === filters.subDepartment;

  const matchesTeamLeader =
    filters.teamLeader === "All" ||
    employeeLeader === filters.teamLeader;

  const matchesCountry =
    filters.country === "All" ||
    employeeCountry === filters.country;

  const matchesEmployee =
  filters.employee === "All" ||
  String(
    employee.full_name || ""
  ).trim() ===
    String(
      filters.employee || ""
    ).trim();

return (
  matchesLob &&
  matchesDepartment &&
  matchesSubDepartment &&
  matchesTeamLeader &&
  matchesEmployee &&
  matchesCountry
);
});

const employeeOptions = [
  "All",
  ...balanceFilteredEmployees
    .map((employee) =>
      String(employee.full_name || employee.name || "").trim()
    )
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b)),
];

/*
  Reset an Employee filter that is no longer allowed
  in operational workforce views.

  This handles cases where:
  - an excluded Manager/Executive was selected before HMR
  - an employee becomes inactive
  - a demo/sample profile was previously selected
  - roster refresh removes the employee from operational scope
*/
useEffect(() => {
  if (filters.employee === "All") {
    return;
  }

  const selectedFilterEmployee =
    employees.find(
      (employee) =>
        String(
          employee.full_name ||
          employee.name ||
          ""
        ).trim() ===
        String(
          filters.employee || ""
        ).trim()
    ) || null;

  const shouldResetEmployeeFilter =
    !selectedFilterEmployee ||
    !isActiveEmployee(
      selectedFilterEmployee
    ) ||
    isNonTimeTrackedEmployee(
      selectedFilterEmployee
    );

  if (!shouldResetEmployeeFilter) {
    return;
  }

  setFilters((current) => {
    if (current.employee === "All") {
      return current;
    }

    return {
      ...current,
      employee: "All",
    };
  });
}, [
  filters.employee,
  employees,
]);

const getBalanceEmployeeId = (employee) =>
  String(
    employee?.id ||
    employee?.employee_id ||
    employee?.supabase_id ||
    ""
  );

const displayedBalanceEmployees =
  selectedBalanceEmployeeIds.length > 0
    ? balanceFilteredEmployees.filter((employee) =>
        selectedBalanceEmployeeIds.includes(
          getBalanceEmployeeId(employee)
        )
      )
    : balanceFilteredEmployees;

  const countryOptions = [
  "All",
  ...new Set(
    operationalVisibleEmployees
      .map((employee) =>
        String(employee.country || "").trim()
      )
      .filter(Boolean)
  ),
];

  const payrollReviewerOptions =
  useMemo(() => {
    return visibleEmployees
      .filter((employee) => {
        const role =
          normalizeAccessRole(
            employee.access_level ||
              employee.role
          );

        const email =
          normalizeEmail(
            employee.email
          );

        return (
          Boolean(email) &&
          [
            "Manager",
            "TL",
            "Approvals",
            "HR",
          ].includes(role)
        );
      })
      .map((employee) => ({
        id:
          employee.id ||
          employee.employee_id,

        name:
          employee.full_name ||
          employee.employee_name ||
          employee.email,

        email:
          normalizeEmail(
            employee.email
          ),

        role:
          normalizeAccessRole(
            employee.access_level ||
              employee.role
          ),
      }))
      .sort((a, b) => {
        if (
          a.role === "HR" &&
          b.role !== "HR"
        ) {
          return -1;
        }

        if (
          b.role === "HR" &&
          a.role !== "HR"
        ) {
          return 1;
        }

        return a.name.localeCompare(
          b.name
        );
      });
  }, [visibleEmployees]);

  const categoryOptions = ["All", ...timeCategories, "Sick Leave", "Paid Leave", "Unpaid Leave", "Schedule Change", "Day off due to Swap"];

  const normalizeDateForFilter = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return "";

  if (raw.includes("/")) {
    const [month, day, year] = raw.split("/");
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  return raw.slice(0, 10);
};
  const filteredTime = visibleTime.filter((timeLog) => {
  const timeLogEmployee =
    employees.find((employee) => {
      const employeeIds = [
        employee.id,
        employee.employee_id,
        employee.Employee_ID,
        employee.supabase_employee_id,
      ]
        .map((value) =>
          String(value || "").trim()
        )
        .filter(Boolean);

      return employeeIds.includes(
        String(timeLog.employee_id || "").trim()
      );
    }) || null;

  const entryDate =
    normalizeDateForFilter(
      timeLog.date ||
        timeLog.clock_in ||
        timeLog.category_start ||
        timeLog.created_at
    );

  const entryLob =
    timeLog.lob ||
    timeLogEmployee?.lob ||
    "";

  const entryDepartment =
    timeLog.department ||
    timeLogEmployee?.department ||
    "";

  const entrySubDepartment = String(
    timeLog.sub_department ||
      timeLogEmployee?.sub_department ||
      ""
  ).trim();

  const entryCountry =
    timeLog.country ||
    timeLogEmployee?.country ||
    "";

  const entryEmployeeName =
    timeLog.employee_name ||
    timeLogEmployee?.full_name ||
    "";

  const entryMatchesSelectedEmployee =
    filters.employee === "All" ||
    (
      filteredTimeLogEmployeeId &&
      String(timeLog.employee_id || "").trim() ===
        String(filteredTimeLogEmployeeId).trim()
    ) ||
    entryEmployeeName === filters.employee;

  const entryLeader = String(
    timeLogEmployee?.team_leader ||
      timeLogEmployee?.supervisor ||
      timeLogEmployee?.manager ||
      ""
  ).trim();

  const entryCategory =
    timeLog.category ||
    timeLog.status ||
    "Working";

  const dateOk =
    (!filters.startDate ||
      entryDate >= filters.startDate) &&
    (!filters.endDate ||
      entryDate <= filters.endDate);

  return (
    dateOk &&
    (
      filters.lob === "All" ||
      entryLob === filters.lob
    ) &&
    (
      filters.department === "All" ||
      entryDepartment === filters.department
    ) &&
    (
      filters.subDepartment === "All" ||
      entrySubDepartment.toLowerCase() ===
        String(filters.subDepartment || "")
          .trim()
          .toLowerCase()
    ) &&
    (
      filters.teamLeader === "All" ||
      entryLeader === filters.teamLeader
    ) &&
    entryMatchesSelectedEmployee &&
    (
      filters.country === "All" ||
      entryCountry === filters.country
    ) &&
    (
      filters.category === "All" ||
      entryCategory === filters.category
    )
  );
});

const payrollPresetRange = useMemo(
  () =>
    getPayrollPeriodRange(
      payrollMonth,
      payrollPeriod
    ),
  [payrollMonth, payrollPeriod]
);

useEffect(() => {
  setPayrollStartDate(
    payrollPresetRange.startDate
  );

  setPayrollEndDate(
    payrollPresetRange.endDate
  );
}, [
  payrollPresetRange.startDate,
  payrollPresetRange.endDate,
]);

const payrollDateRange = useMemo(() => {
  const startDate =
    payrollStartDate ||
    payrollPresetRange.startDate;

  const endDate =
    payrollEndDate ||
    payrollPresetRange.endDate;

  const isPresetRange =
    startDate === payrollPresetRange.startDate &&
    endDate === payrollPresetRange.endDate;

  return {
    startDate,
    endDate,

    label: isPresetRange
      ? payrollPresetRange.label
      : `Custom · ${startDate} to ${endDate}`,
  };
}, [
  payrollStartDate,
  payrollEndDate,
  payrollPresetRange,
]);

const payrollRangeValidation = useMemo(() => {
  const startDate =
    payrollDateRange.startDate;

  const endDate =
    payrollDateRange.endDate;

  const datePattern =
    /^\d{4}-\d{2}-\d{2}$/;

  if (
    !datePattern.test(startDate || "") ||
    !datePattern.test(endDate || "")
  ) {
    return {
      isValid: false,
      reason: "Enter complete payroll dates.",
    };
  }

  const startYear =
    Number(startDate.slice(0, 4));

  const endYear =
    Number(endDate.slice(0, 4));

  /*
    Protect Payroll from temporary or accidental
    years entered while editing a date field.
  */
  if (
    startYear < 2000 ||
    startYear > 2100 ||
    endYear < 2000 ||
    endYear > 2100
  ) {
    return {
      isValid: false,
      reason: "Payroll dates must use a valid year.",
    };
  }

  const startMs =
    new Date(`${startDate}T00:00:00Z`).getTime();

  const endMs =
    new Date(`${endDate}T00:00:00Z`).getTime();

  if (
    Number.isNaN(startMs) ||
    Number.isNaN(endMs) ||
    startMs > endMs
  ) {
    return {
      isValid: false,
      reason: "Payroll start date must be before the end date.",
    };
  }

  const dayCount =
    Math.floor(
      (endMs - startMs) /
        (24 * 60 * 60 * 1000)
    ) + 1;

  /*
    Payroll normally runs semi-monthly.
    Keep a generous safety ceiling for custom reviews
    while preventing accidental multi-year calculations.
  */
  if (dayCount > 62) {
    return {
      isValid: false,
      reason:
        "Custom Payroll ranges cannot exceed 62 days.",
    };
  }

  return {
    isValid: true,
    reason: "",
    dayCount,
  };
}, [
  payrollDateRange.startDate,
  payrollDateRange.endDate,
]);

const isPayrollDateRangeSafe =
  payrollRangeValidation.isValid;

useEffect(() => {
  if (
    !supabase ||
    !isAuthenticated ||
    isAgentOnly ||
    tab !== "payroll" ||
    !payrollDateRange.startDate ||
    !payrollDateRange.endDate ||
    !isPayrollDateRangeSafe
  ) {
    if (!isPayrollDateRangeSafe) {
      setPayrollLogsLoading(false);
      setPayrollSourceTimeEntries([]);
    }

    return undefined;
  }

  let cancelled = false;

  const loadPayrollPeriodLogs = async () => {
    const startedAt = performance.now();
    setPayrollLogsLoading(true);
    setPayrollLogsError("");
    // Never show stale rows from another payroll period as current.
    setPayrollSourceTimeEntries([]);
    try {
      const pageSize = 1000;
      const allRows = [];
      const nextDayAfterPeriod = addDaysToDateKey(payrollDateRange.endDate, 2);

      const fetchPage = (from, includeCount = false) => {
        // Preserve the historical clock-in boundaries and overnight margin.
        // Stable secondary sort ensures deterministic page ordering.
        return supabase.from("time_logs")
          .select("*", includeCount ? { count: "exact" } : undefined)
          .gte("clock_in", payrollDateRange.startDate)
          .lt("clock_in", nextDayAfterPeriod)
          .order("clock_in", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + pageSize - 1);
      };

      const firstPage = await fetchPage(0, true);
      if (firstPage.error) throw firstPage.error;
      if (cancelled) return;
      const initialRows = Array.isArray(firstPage.data) ? firstPage.data : [];
      allRows.push(...initialRows);

      // Fetch independent read-only pages concurrently rather than waiting
      // for up to 5+ sequential round trips each time Payroll is opened.
      if (Number.isFinite(firstPage.count)) {
        for (let start = pageSize; start < firstPage.count; start += pageSize * 3) {
          const offsets = Array.from({ length: 3 }, (_, i) => start + i * pageSize)
            .filter((offset) => offset < firstPage.count);
          const results = await Promise.all(offsets.map((offset) => fetchPage(offset)));
          if (cancelled) return;
          for (const result of results) {
            if (result.error) throw result.error;
            allRows.push(...(Array.isArray(result.data) ? result.data : []));
          }
        }
      } else {
        // Some PostgREST configurations omit the count header.
        // Keep a complete fallback so no payroll rows are silently skipped.
        let offset = pageSize;
        let received = initialRows.length;
        while (received === pageSize) {
          const result = await fetchPage(offset);
          if (result.error) throw result.error;
          if (cancelled) return;
          const pageRows = Array.isArray(result.data) ? result.data : [];
          allRows.push(...pageRows);
          received = pageRows.length;
          offset += pageSize;
        }
      }

      // Payroll must never silently treat a partially fetched period as
      // reconciled. The exact count is from the same bounded period query.
      if (Number.isFinite(firstPage.count) && allRows.length !== firstPage.count) {
        throw new Error(
          `Payroll incomplete: retrieved ${allRows.length} of ${firstPage.count} records. Retry before reviewing or exporting.`
        );
      }
      const unique = [...new Map(allRows.map((log) => [
        String(log.id), log,
      ])).values()];
      if (unique.length !== allRows.length) {
        throw new Error("Payroll contained repeated time-log IDs across pages. Retry before reconciling.");
      }
      const normalizedRows = unique.map((log) => ({
        ...log,
        supabase_id: log.id,
        id: log.app_log_id || log.id,
        date: log.date || String(
          log.clock_in || log.category_start || log.created_at || ""
        ).slice(0, 10),
        category: log.category || log.status || "Working",
        approved: log.approval_status || "Pending",
      }));

      if (!cancelled) {
        setPayrollSourceTimeEntries(normalizedRows);
        recordFrontendTiming("payroll_period_load_complete", performance.now() - startedAt);
        console.log("Payroll period loaded:", {
          from: payrollDateRange.startDate,
          through: payrollDateRange.endDate,
          count: normalizedRows.length,
        });
      }
    } catch (error) {
      if (!cancelled) {
        setPayrollSourceTimeEntries([]);
        setPayrollLogsError(error?.message || "Payroll could not be loaded from Supabase.");
        recordFrontendTiming("payroll_period_load_failed", performance.now() - startedAt, "failed");
        console.error("Payroll period load failed:", error);
      }
    } finally {
      if (!cancelled) setPayrollLogsLoading(false);
    }
  };
  loadPayrollPeriodLogs();

  return () => {
    cancelled = true;
  };
}, [
  supabase,
  isAuthenticated,
  isAgentOnly,
  tab,
  payrollDateRange.startDate,
  payrollDateRange.endDate,
  isPayrollDateRangeSafe,
  payrollLoadRetry,
]);

// Payroll may contain thousands of rows. Resolve employee identities once,
// instead of scanning the entire workforce for every log in each calculation.
const payrollEmployeeById = useMemo(() => {
  const index = new Map();
  for (const employee of employees) {
    for (const candidate of [
      employee.id, employee.employee_id, employee.Employee_ID,
      employee.supabase_employee_id,
    ]) {
      const id = String(candidate || "").trim();
      if (id && !index.has(id)) index.set(id, employee);
    }
  }
  return index;
}, [employees]);

const payrollTimeEntries = useMemo(() => {
  const selectedPayrollEmployee =
    filters.employee !== "All"
      ? employees.find(
          (employee) =>
            employee.full_name === filters.employee
        ) || null
      : null;

  const selectedPayrollEmployeeIds =
    selectedPayrollEmployee
      ? [
          selectedPayrollEmployee.id,
          selectedPayrollEmployee.employee_id,
          selectedPayrollEmployee.Employee_ID,
          selectedPayrollEmployee.supabase_employee_id,
        ]
          .map((value) =>
            String(value || "").trim()
          )
          .filter(Boolean)
      : [];

  return payrollSourceTimeEntries.filter((timeLog) => {
    const entryDate =
      normalizeDateForFilter(
        timeLog.date ||
          timeLog.clock_in ||
          timeLog.category_start ||
          timeLog.created_at
      );

    if (
      !entryDate ||
      entryDate < payrollDateRange.startDate ||
      entryDate > addDaysToDateKey(payrollDateRange.endDate, 1)
    ) {
      return false;
    }

    const timeLogEmployee =
      payrollEmployeeById.get(String(timeLog.employee_id || "").trim()) || null;

    const entryLob =
      timeLog.lob ||
      timeLogEmployee?.lob ||
      "";

    const entryDepartment =
      timeLog.department ||
      timeLogEmployee?.department ||
      "";

    const entrySubDepartment =
      timeLog.sub_department ||
      timeLogEmployee?.sub_department ||
      "";

    const entryCountry =
      timeLog.country ||
      timeLogEmployee?.country ||
      "";

    const entryEmployeeName =
      timeLog.employee_name ||
      timeLogEmployee?.full_name ||
      "";

    // Payroll filtering must include logs on the morning after
    // the selected end date. A later shift-date check in the
    // payroll index ensures these cannot leak into the next period.
    const entryMatchesSelectedEmployee =
      filters.employee === "All" ||
      selectedPayrollEmployeeIds.includes(
        String(timeLog.employee_id || "").trim()
      ) ||
      entryEmployeeName === filters.employee;

    const entryLeader = String(
      timeLogEmployee?.team_leader ||
        timeLogEmployee?.supervisor ||
        timeLogEmployee?.manager ||
        ""
    ).trim();

    return (
      (
        filters.lob === "All" ||
        entryLob === filters.lob
      ) &&
      (
        filters.department === "All" ||
        entryDepartment === filters.department
      ) &&
      (
        filters.subDepartment === "All" ||
        entrySubDepartment === filters.subDepartment
      ) &&
      (
        filters.teamLeader === "All" ||
        entryLeader === filters.teamLeader
      ) &&
      entryMatchesSelectedEmployee &&
      (
        filters.country === "All" ||
        entryCountry === filters.country
      )
    );
  });
}, [
  payrollSourceTimeEntries,
  employees,
  payrollEmployeeById,
  payrollDateRange.startDate,
  payrollDateRange.endDate,
  filters.lob,
  filters.department,
  filters.subDepartment,
  filters.teamLeader,
  filters.employee,
  filters.country,
]);
const payrollLogsByEmployeeDate =
  useMemo(() => {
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
  }, [
    payrollTimeEntries,
    employees,
    payrollEmployeeById,
    scheduleVersions,
    scheduleExceptions,
    employeeBreakRows,
  ]);

const payrollEmployeePeriodSummary = useMemo(() => {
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
}, [
  filteredVisibleEmployees,
  payrollLogsByEmployeeDate,
  payrollDateRange.startDate,
  payrollDateRange.endDate,
  isPayrollDateRangeSafe,
  scheduleVersions,
  employeeBreakRows,
  scheduleExceptions,
  requests,
  countryHolidays,
]);
const payrollDetailEmployee =
  payrollEmployeePeriodSummary.find(
    (employee) =>
      String(employee.employeeId) ===
      String(
        payrollDetailEmployeeId
      )
  ) || null;

  const editableTimeLogs = filteredTime.filter((t) => {
  const categoryOk =
    timeLogTableFilters.category === "All" ||
    t.category === timeLogTableFilters.category;

  const approvalOk =
    timeLogTableFilters.approval === "All" ||
    (t.approved || "Pending") === timeLogTableFilters.approval;

  const payableOk =
    timeLogTableFilters.payable === "All" ||
    (t.payable_status || "Regular") === timeLogTableFilters.payable;

  return categoryOk && approvalOk && payableOk;
});

// Read-only integrity screening of the currently loaded and filtered time logs.
// The authoritative full-history audit remains private in Supabase.
const timeLogIntegrityFindings = (() => {
  const groups = new Map();
  const now = Date.now();
  for (const log of filteredTime) {
    const day = String(log.date || "").slice(0, 10);
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(day)) continue;
    const dayMs = Date.parse(day + "T12:00:00Z");
    if (!Number.isFinite(dayMs) || now - dayMs > 46 * 86400000 || dayMs >= now) continue;
    const empId = String(log.employee_id || log.employeeId || "").trim();
    if (!empId) continue;
    const key = empId + "|" + day;
    if (!groups.has(key)) groups.set(key, { employeeId: empId, name: log.employee_name || log.employee || empId, date: day, rows: [] });
    groups.get(key).rows.push(log);
  }
  const results = [];
  const timestamp = (value) => {
    const ms = Date.parse(value || "");
    return Number.isFinite(ms) ? ms : null;
  };
  for (const group of groups.values()) {
    const working = group.rows.filter((r) => String(r.category || r.status || "").toLowerCase() === "working");
    const breaks = group.rows.filter((r) => ["break","lunch","bathroom"].includes(String(r.category || r.status || "").toLowerCase()));
    const end = (r) => timestamp(r.category_end || r.clock_out);
    const start = (r) => timestamp(r.category_start || r.clock_in);
    const latestBreakEnd = Math.max(0, ...breaks.map(end).filter((v) => v !== null));
    const open = working.some((r) => start(r) !== null && end(r) === null);
    const resumed = working.some((r) => start(r) !== null && start(r) >= latestBreakEnd - 120000);
    const laterEdit = group.rows.some((r) => r.edited_by && timestamp(r.edited_at) !== null && timestamp(r.edited_at) > Date.parse(group.date + "T23:59:59Z"));
    const issues = [];
    if (latestBreakEnd && !resumed) issues.push("No Working after final break");
    if (open) issues.push("Unclosed Working");
    if (laterEdit) issues.push("Edited after workday (review only)");
    if (issues.length) results.push({ ...group, issues });
  }
  return results.sort((a,b) => b.date.localeCompare(a.date)).slice(0, 100);
})();

const sortedEditableTimeLogs = [...editableTimeLogs].sort((a, b) => {
  const dateA = new Date(
    a.clock_in ||
    a.category_start ||
    a.created_at ||
    0
  );

  const dateB = new Date(
    b.clock_in ||
    b.category_start ||
    b.created_at ||
    0
  );

  return timeLogTableFilters.sortOrder === "oldest"
    ? dateA - dateB
    : dateB - dateA;
});

const displayedTimeLogs =
  sortedEditableTimeLogs.slice(timeLogPage * 100, (timeLogPage + 1) * 100);

  const filteredRequests = visibleRequests.filter((request) => {
  /*
    Find the employee connected to this request.

    Match all employee ID versions because Supabase
    employee_id and the Magnemite employee id can differ.
  */
  const requestEmployeeId = String(
    request.employee_id ||
    request.Employee_ID ||
    ""
  ).trim();

  const employee =
    employees.find((item) => {
      const employeeIds = [
        item.id,
        item.employee_id,
        item.supabase_employee_id,
        item.Employee_ID,
      ]
        .map((value) =>
          String(value || "").trim()
        )
        .filter(Boolean);

      return employeeIds.includes(
        requestEmployeeId
      );
    }) || null;

  /*
    Request dates.

    This allows a request spanning several days
    to remain visible when any part of it overlaps
    the selected reporting date range.
  */
  const requestStart = formatDateOnly(
    request.start_date ||
    request.Start_Date ||
    request.created_at ||
    ""
  );

  const requestEnd = formatDateOnly(
    request.end_date ||
    request.End_Date ||
    request.start_date ||
    request.Start_Date ||
    request.created_at ||
    ""
  );

  const dateOk =
    (
      !filters.startDate ||
      !requestEnd ||
      requestEnd >= filters.startDate
    ) &&
    (
      !filters.endDate ||
      !requestStart ||
      requestStart <= filters.endDate
    );

  /*
    Manager / TL source.

    Magnemite may store the leader as team_leader,
    supervisor, or manager depending on the employee.
  */
  const assignedLeader = String(
    employee?.team_leader ||
    employee?.supervisor ||
    employee?.manager ||
    ""
  ).trim();

  const requestType =
    request.type ||
    request.request_type ||
    request.Request_Type ||
    "";

  const requestEmployeeName =
    request.employee_name ||
    employee?.full_name ||
    "";

  return (
    dateOk &&

    (
      filters.lob === "All" ||
      employee?.lob === filters.lob
    ) &&

    (
      filters.department === "All" ||
      employee?.department ===
        filters.department
    ) &&

    (
      filters.subDepartment === "All" ||
      employee?.sub_department ===
        filters.subDepartment
    ) &&

    (
      filters.teamLeader === "All" ||
      assignedLeader ===
        filters.teamLeader
    ) &&

    (
      filters.employee === "All" ||
      requestEmployeeName ===
        filters.employee
    ) &&

    (
      filters.country === "All" ||
      employee?.country ===
        filters.country
    ) &&

    (
      filters.category === "All" ||
      requestType ===
        filters.category
    )
  );
});

  const filteredEmployees = filteredVisibleEmployees.filter((e) =>
    [e.full_name, e.email, e.lob, e.department, e.sub_department, e.role, e.country, e.supervisor, e.manager]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  const requestPreview = useMemo(() => {
  const requestedDays = calculateRequestHours(
    newRequest,
    requestEmployee
  );

  const currentBalance = getBalance(
    requestEmployee,
    newRequest.type
  );

  return {
    requestedHours: requestedDays,
    requestedDays,
    currentBalance,
    projectedBalance:
      currentBalance === null
        ? null
        : Math.max(
            0,
            currentBalance - requestedDays
          ),
    impactsBalance: currentBalance !== null,
  };
}, [newRequest, requestEmployee]);

  const stats = useMemo(() => {
    const total = filteredTime.reduce((sum, t) => sum + minutesBetween(t.category_start, t.category_end), 0);
    const working = filteredTime.filter((t) => t.category === "Working").reduce((sum, t) => sum + minutesBetween(t.category_start, t.category_end), 0);
    const overtimeMinutes = filteredTime.filter((t) => t.category === "Overtime").reduce((sum, t) => sum + minutesBetween(t.category_start, t.category_end), 0);
    return {
      active: filteredVisibleEmployees.filter((e) => e.employment_status === "Active").length,
      pendingRequests: visibleRequests.filter((r) => r.status === "Pending").length,
      payrollExceptions: visibleTime.filter((t) => t.approved === "Pending").length,
      productivity: total ? Math.round((working / total) * 100) : 0,
      overtimeMinutes,
      total,
    };
  }, [filteredTime, visibleEmployees, visibleRequests, visibleTime]);

  

  const teamStats = useMemo(() => {
    const result = new Map();
    filteredTime
      .filter((t) => ["Break", "Bathroom"].includes(t.category))
      .forEach((t) => {
        const key = `${t.lob} / ${t.department}`;
        result.set(key, (result.get(key) || 0) + minutesBetween(t.category_start, t.category_end));
      });
    return [...result.entries()].map(([label, minutes]) => ({ label, minutes }));
  }, [filteredTime]);

  
const liveReportingRows = useMemo(() => {
  /*
    Reporting is intentionally separate from Payroll.

    Reporting Date:
    - Start Date if selected
    - otherwise End Date if selected
    - otherwise today

    For today's report, Expected time represents
    the amount of scheduled time that should have
    elapsed up to the current moment.

    For previous dates, Expected represents the
    employee's complete scheduled shift.
  */
  const reportDate =
    filters.startDate ||
    filters.endDate ||
    getAppDateKey();

  const nowDate =
    new Date(reportingNow);

  /*
    Determine the employee-local date belonging to
    a time log.

    Prefer the saved date when available. Otherwise,
    convert the timestamp to the employee timezone.
  */
  const getEntryDateForEmployee = (
    entry,
    employee
  ) => {
    const explicitDate =
      String(entry?.date || "").trim();

    if (
      /^\d{4}-\d{2}-\d{2}/.test(
        explicitDate
      )
    ) {
      return explicitDate.slice(0, 10);
    }

    const timestamp =
      entry?.clock_in ||
      entry?.category_start ||
      entry?.created_at ||
      "";

    if (!timestamp) {
      return "";
    }

    const parsedDate =
      new Date(timestamp);

    if (
      Number.isNaN(
        parsedDate.getTime()
      )
    ) {
      return String(timestamp).slice(
        0,
        10
      );
    }

    return new Intl.DateTimeFormat(
      "en-CA",
      {
        timeZone:
          getEmployeeTimeZone(
            employee
          ),
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }
    ).format(parsedDate);
  };

  /*
    Convert either:
    - HH:mm
    - Supabase timestamp

    into employee-local minutes after midnight.
  */
  const getLocalMinutes = (
    value,
    employee
  ) => {
    if (!value) {
      return null;
    }

    const raw =
      String(value).trim();

    const simpleTime = raw.match(
      /^(\d{1,2}):(\d{2})(?::\d{2})?$/
    );

    if (simpleTime) {
      return (
        Number(simpleTime[1]) * 60 +
        Number(simpleTime[2])
      );
    }

    const parsedDate =
      new Date(value);

    if (
      Number.isNaN(
        parsedDate.getTime()
      )
    ) {
      return null;
    }

    const localTime =
      new Intl.DateTimeFormat(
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

    return timeToMinutes(localTime);
  };

  /*
    Calculate duration for both closed and currently
    open status records.
  */
  const getEntryMinutes = (
    entry,
    employee,
    employeeCurrentDate
  ) => {
    const isOpen =
      !entry?.clock_out &&
      !entry?.category_end;

    const savedDuration =
      Number(
        entry?.duration_minutes
      );

    if (
      !isOpen &&
      Number.isFinite(
        savedDuration
      ) &&
      savedDuration > 0
    ) {
      return savedDuration;
    }

    const startValue =
      entry?.category_start ||
      entry?.clock_in ||
      entry?.created_at ||
      "";

    let endValue =
      entry?.category_end ||
      entry?.clock_out ||
      "";

    /*
      An open status continues through "now"
      only when viewing the employee's current date.
    */
    if (
      isOpen &&
      reportDate ===
        employeeCurrentDate
    ) {
      endValue =
        nowDate.toISOString();
    }

    const startMinutes =
      getLocalMinutes(
        startValue,
        employee
      );

    const endMinutes =
      getLocalMinutes(
        endValue,
        employee
      );

    if (
      startMinutes !== null &&
      endMinutes !== null
    ) {
      const difference =
        endMinutes -
        startMinutes;

      return difference >= 0
        ? difference
        : difference + 1440;
    }

    /*
      Timestamp fallback.
    */
    const startTimestamp =
      startValue
        ? new Date(
            startValue
          ).getTime()
        : NaN;

    const endTimestamp =
      endValue
        ? new Date(
            endValue
          ).getTime()
        : NaN;

    if (
      !Number.isNaN(
        startTimestamp
      ) &&
      !Number.isNaN(
        endTimestamp
      )
    ) {
      return Math.max(
        0,
        Math.round(
          (
            endTimestamp -
            startTimestamp
          ) / 60000
        )
      );
    }

    return 0;
  };

  return filteredVisibleEmployees
    .map((employee) => {
      const employeeIds = [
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

      const employeeCurrentDate =
        getEmployeeDateKey(
          employee,
          nowDate
        );

      const employeeCurrentMinutes =
        timeToMinutes(
          getEmployeeTimeKey(
            employee,
            nowDate
          )
        );

      /*
        Only use records belonging to the selected
        Reporting date.
      */
      const employeeLogs =
        timeEntries.filter(
          (entry) => {
            const sameEmployee =
              employeeIds.includes(
                String(
                  entry.employee_id ||
                    ""
                ).trim()
              );

            if (!sameEmployee) {
              return false;
            }

            return (
              getEntryDateForEmployee(
                entry,
                employee
              ) === reportDate
            );
          }
        );

        /*
  APPROVED REPORTING ABSENCE

  Requests in the current Magnemite model are
  date-based/full-day requests. Therefore an
  approved PTO, VTO, or Sick Leave request that
  covers this reporting date excuses the employee
  from the scheduled-start lateness calculation.
*/
const approvedReportingAbsence =
  requests.find((request) => {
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

    return (
      employeeIds.includes(
        requestEmployeeId
      ) &&
      requestStatus === "approved" &&
      [
        "pto",
        "vto",
        "sick leave",
      ].includes(requestType) &&
      requestCoversDate(
        request,
        reportDate
      )
    );
  });

const approvedReportingAbsenceType =
  String(
    approvedReportingAbsence?.type ||
    approvedReportingAbsence?.request_type ||
    approvedReportingAbsence?.Request_Type ||
    ""
  )
    .trim()
    .toLowerCase();

const approvedAbsenceLabel =
  approvedReportingAbsenceType ===
  "pto"
    ? "PTO"
    : approvedReportingAbsenceType ===
      "vto"
    ? "VTO"
    : approvedReportingAbsenceType ===
      "sick leave"
    ? "Sick"
    : "";

const hasApprovedReportingAbsence =
  Boolean(
    approvedReportingAbsence
  );

 /*
  COUNTRY HOLIDAY FOR REPORTING DATE

  Determine whether the selected reporting date
  is a holiday for this employee's country.
*/
const reportingHoliday =
  isHolidayForCountry(
    employee.country || "",
    reportDate,
    countryHolidays
  );

const isReportingHoliday =
  Boolean(reportingHoliday);

const reportingHolidayName =
  reportingHoliday?.holiday_name ||
  "Holiday";

      /*
        Resolve the employee's schedule for the
        selected date, including Schedule Exceptions
        and employee_breaks.
      */
      const reportDateObject =
        new Date(
          `${reportDate}T12:00:00Z`
        );

      const dayName =
        todayDayName(
          getEmployeeTimeZone(
            employee
          ),
          reportDateObject
        );

      const schedule =
        getStableSchedule(
          employee,
          scheduleVersions,
          dayName,
          employeeBreakRows,
          scheduleExceptions,
          reportDate
        );

      /*
  Use the resolved effective-dated schedule
  as the source of truth for OFF days.
*/
const isOffDay =
  schedule.is_scheduled === false &&
  !schedule.has_schedule_exception;

      const shiftStart =
        isOffDay
          ? null
          : timeToMinutes(
              schedule.shift_start
            );

      const shiftEnd =
        isOffDay
          ? null
          : timeToMinutes(
              schedule.shift_end
            );

      const fullScheduledMinutes =
        shiftStart !== null &&
        shiftEnd !== null
          ? Math.max(
              0,
              shiftEnd -
                shiftStart
            )
          : 0;

      const isCurrentDate =
        reportDate ===
        employeeCurrentDate;

      const isPastDate =
        reportDate <
        employeeCurrentDate;

      const isFutureDate =
        reportDate >
        employeeCurrentDate;

        /*
  SCHEDULE START / LATE REPORTING

  Find the first actual activity recorded for the
  employee on the selected reporting date.

  This represents the first recorded arrival/start
  for comparison against the scheduled shift start.
*/
const firstActualStartMinutes =
  employeeLogs.reduce(
    (earliest, entry) => {
      const startValue =
        entry.clock_in ||
        entry.category_start ||
        entry.created_at ||
        "";

      const startMinutes =
        getLocalMinutes(
          startValue,
          employee
        );

      if (startMinutes === null) {
        return earliest;
      }

      return earliest === null
        ? startMinutes
        : Math.min(
            earliest,
            startMinutes
          );
    },
    null
  );

/*
  Late is not applicable when:
  - employee is OFF;
  - employee has approved PTO/VTO/Sick;
  - reporting date is in the future;
  - shift start is unavailable.

  For today, when the employee has not logged in yet,
  lateness increases live after scheduled start.
*/
const lateApplicable =
  !isOffDay &&
  !isReportingHoliday &&
  !hasApprovedReportingAbsence &&
  !isFutureDate &&
  shiftStart !== null &&
  (
    firstActualStartMinutes !== null ||
    (
      isCurrentDate &&
      employeeCurrentMinutes !== null &&
      employeeCurrentMinutes >
        shiftStart
    )
  );

const lateIsLive =
  lateApplicable &&
  isCurrentDate &&
  firstActualStartMinutes === null &&
  employeeCurrentMinutes !== null &&
  employeeCurrentMinutes >
    shiftStart;

const lateMinutes =
  !lateApplicable
    ? 0
    : firstActualStartMinutes !== null
    ? Math.max(
        0,
        firstActualStartMinutes -
          shiftStart
      )
    : Math.max(
        0,
        employeeCurrentMinutes -
          shiftStart
      );

      /*
        EXPECTED SCHEDULE TO DATE

        Historical date:
          full scheduled shift

        Current date:
          only scheduled minutes that should
          already have elapsed

        Future date:
          zero
      */
      let expectedToDateMinutes = 0;

      if (
  !isOffDay &&
  !isReportingHoliday &&
  fullScheduledMinutes > 0
) {
        if (isPastDate) {
          expectedToDateMinutes =
            fullScheduledMinutes;
        } else if (
          isCurrentDate &&
          employeeCurrentMinutes !== null &&
          shiftStart !== null &&
          shiftEnd !== null
        ) {
          expectedToDateMinutes =
            Math.max(
              0,
              Math.min(
                employeeCurrentMinutes,
                shiftEnd
              ) -
                shiftStart
            );
        }
      }

      /*
        Scheduled break windows.
        These come from employee_breaks /
        schedule exceptions rather than relying
        only on the generic employee break_minutes.
      */
      const breakWindows = [
        [
          schedule.break_start,
          schedule.break_end,
        ],
        [
          schedule.second_break_start,
          schedule.second_break_end,
        ],
      ];

      const fullExpectedBreakMinutes =
  isOffDay || isReportingHoliday
    ? 0
    : breakWindows.reduce(
              (
                total,
                [start, end]
              ) =>
                total +
                minutesBetween(
                  start,
                  end
                ),
              0
            );

      let expectedBreakMinutes = 0;

      if (
        !isOffDay &&
        !isFutureDate
      ) {
        if (isPastDate) {
          expectedBreakMinutes =
            fullExpectedBreakMinutes;
        } else if (
          employeeCurrentMinutes !==
          null
        ) {
          expectedBreakMinutes =
            breakWindows.reduce(
              (
                total,
                [start, end]
              ) => {
                const startMinutes =
                  timeToMinutes(
                    start
                  );

                const endMinutes =
                  timeToMinutes(
                    end
                  );

                if (
                  startMinutes === null ||
                  endMinutes === null
                ) {
                  return total;
                }

                if (
                  employeeCurrentMinutes <=
                  startMinutes
                ) {
                  return total;
                }

                if (
                  employeeCurrentMinutes >=
                  endMinutes
                ) {
                  return (
                    total +
                    Math.max(
                      0,
                      endMinutes -
                        startMinutes
                    )
                  );
                }

                return (
                  total +
                  Math.max(
                    0,
                    employeeCurrentMinutes -
                      startMinutes
                  )
                );
              },
              0
            );
        }
      }

      const expectedBreakEvents =
  isOffDay || isReportingHoliday
    ? 0
          : breakWindows.filter(
              ([start, end]) =>
                minutesBetween(
                  start,
                  end
                ) > 0
            ).length;

      let actualTrackedMinutes = 0;
      let actualInScheduleMinutes = 0;
      let outsideScheduleMinutes = 0;

      let actualBreakMinutes = 0;
      let actualBreakEvents = 0;

      let bathroomMinutes = 0;
      let bathroomEvents = 0;

      employeeLogs.forEach(
        (entry) => {
          const duration =
            getEntryMinutes(
              entry,
              employee,
              employeeCurrentDate
            );

          const category =
            String(
              entry.category ||
                entry.status ||
                ""
            )
              .trim()
              .toLowerCase();

          actualTrackedMinutes +=
            duration;

          if (
            category === "break"
          ) {
            actualBreakMinutes +=
              duration;

            actualBreakEvents += 1;
          }

          if (
            category ===
            "bathroom"
          ) {
            bathroomMinutes +=
              duration;

            bathroomEvents += 1;
          }

          const startValue =
            entry.category_start ||
            entry.clock_in ||
            entry.created_at ||
            "";

          let endValue =
            entry.category_end ||
            entry.clock_out ||
            "";

          const isOpen =
            !entry.clock_out &&
            !entry.category_end;

          if (
            isOpen &&
            isCurrentDate
          ) {
            endValue =
              nowDate.toISOString();
          }

          const entryStart =
            getLocalMinutes(
              startValue,
              employee
            );

          const entryEnd =
            getLocalMinutes(
              endValue,
              employee
            );

          if (
            shiftStart !== null &&
            shiftEnd !== null &&
            entryStart !== null &&
            entryEnd !== null &&
            !isOffDay
          ) {
            const inSchedule =
              Math.max(
                0,
                Math.min(
                  entryEnd,
                  shiftEnd
                ) -
                  Math.max(
                    entryStart,
                    shiftStart
                  )
              );

            actualInScheduleMinutes +=
              inSchedule;

            outsideScheduleMinutes +=
              Math.max(
                0,
                duration -
                  inSchedule
              );
          } else {
            outsideScheduleMinutes +=
              duration;
          }
        }
      );

      const adherencePercent =
        expectedToDateMinutes > 0
          ? Math.min(
              100,
              (
                actualInScheduleMinutes /
                expectedToDateMinutes
              ) * 100
            )
          : 0;

      const missingToDateMinutes =
        Math.max(
          0,
          expectedToDateMinutes -
            actualInScheduleMinutes
        );

      const breakVarianceMinutes =
        actualBreakMinutes -
        expectedBreakMinutes;

      /*
        Do NOT create an "expected bathroom"
        value. Bathroom use is reported as actual
        minutes/events only unless a formal policy
        is later configured.
      */

      let status = "On Track";

if (isReportingHoliday) {
  status =
    actualTrackedMinutes > 0
      ? `Holiday · ${reportingHolidayName} · Activity recorded`
      : `Holiday · ${reportingHolidayName}`;
} else if (isFutureDate) {
  status = "Upcoming";
} else if (isOffDay) {
  status =
    actualTrackedMinutes > 0
      ? "Review: Off-day activity"
      : "Off Day";
} else if (
  hasApprovedReportingAbsence
) {
  /*
    Approved leave takes priority over Late and
    Missing Scheduled Time.

    If time was nevertheless recorded, flag it
    for review instead of silently ignoring it.
  */
  status =
    actualTrackedMinutes > 0
      ? `Review: ${approvedAbsenceLabel} approved + activity`
      : `${approvedAbsenceLabel} · Approved`;
} else if (
  isCurrentDate &&
  employeeCurrentMinutes !== null &&
  shiftStart !== null &&
  employeeCurrentMinutes <
    shiftStart
) {
  status = "Upcoming";
} else if (
  isCurrentDate &&
  employeeCurrentMinutes !== null &&
  shiftEnd !== null &&
  employeeCurrentMinutes <
    shiftEnd
) {
  const liveStatus =
  employeeLiveStatus(
    employee,
    timeEntries,
    schedule
  );

  if (lateIsLive) {
    status =
      `Live · Late ${lateMinutes} min`;
  } else if (
    liveStatus.status === "Offline"
  ) {
    status =
      lateMinutes > 0
        ? `In Progress · Late ${lateMinutes} min`
        : "In Progress";
  } else {
    status =
      lateMinutes > 0
        ? `Live · ${liveStatus.status} · Late ${lateMinutes} min`
        : `Live · ${liveStatus.status}`;
  }
} else if (
  missingToDateMinutes >
  PAYROLL_VARIANCE_TOLERANCE_MINUTES
) {
  status =
    "Review: Missing scheduled time";
} else if (
  lateMinutes > 0
) {
  status =
    `Review: Late start ${lateMinutes} min`;
}
      return {
        employeeId:
          employee.id ||
          employee.employee_id ||
          "",

        employeeName:
          employee.full_name ||
          employee.employee_name ||
          "Unknown Employee",

        country:
          employee.country || "—",

        lob:
          employee.lob || "—",

        department:
          employee.department ||
          "—",

        subDepartment:
          employee.sub_department ||
          "—",

        managerTl:
          employee.team_leader ||
          employee.supervisor ||
          employee.manager ||
          "—",

        reportDate,

        scheduleLabel:
          isOffDay
            ? "OFF"
            : formatTimeRange(
                schedule.shift_start,
                schedule.shift_end
              ),

        fullScheduledMinutes,
        expectedToDateMinutes,

        actualTrackedMinutes,
        actualInScheduleMinutes,

        adherencePercent,
        missingToDateMinutes,

        lateMinutes,
lateApplicable,
lateIsLive,

approvedAbsence:
  hasApprovedReportingAbsence,

approvedAbsenceType:
  approvedAbsenceLabel,

holiday:
  isReportingHoliday,

holidayName:
  reportingHolidayName,

        expectedBreakMinutes,
        fullExpectedBreakMinutes,
        expectedBreakEvents,

        actualBreakMinutes,
        actualBreakEvents,
        breakVarianceMinutes,

        bathroomMinutes,
        bathroomEvents,

        outsideScheduleMinutes,

        status,
      };
    })
    .sort((a, b) =>
      a.employeeName.localeCompare(
        b.employeeName
      )
    );
}, [
  filteredVisibleEmployees,
  timeEntries,
  requests,
  filters.startDate,
  filters.endDate,
  scheduleVersions,
  employeeBreakRows,
  scheduleExceptions,
  reportingNow,
]);
const reportingSummary = useMemo(() => {
  const grouped = new Map();

  liveReportingRows.forEach((row) => {
    const groupName =
      reportView === "Department"
        ? row.department || "Unassigned"
        : row.lob || "Unassigned";

    if (!grouped.has(groupName)) {
      grouped.set(groupName, []);
    }

    grouped.get(groupName).push(row);
  });

  return Array.from(grouped.entries())
    .map(([groupName, rows]) => {
      const scheduledRows = rows.filter(
        (row) =>
          String(row.scheduleLabel || "")
            .trim()
            .toUpperCase() !== "OFF"
      );

      const loggedInRows = scheduledRows.filter(
        (row) =>
          safeNumber(
            row.actualTrackedMinutes,
            0
          ) > 0
      );

      const approvedAbsenceRows =
        scheduledRows.filter(
          (row) =>
            Boolean(row.approvedAbsence)
        );

      const adherenceRows =
        scheduledRows.filter(
          (row) =>
            !row.approvedAbsence &&
            safeNumber(
              row.expectedToDateMinutes,
              0
            ) > 0
        );

      const averageAdherence =
        adherenceRows.length
          ? adherenceRows.reduce(
              (sum, row) =>
                sum +
                safeNumber(
                  row.adherencePercent,
                  0
                ),
              0
            ) / adherenceRows.length
          : 0;

      const lateCount =
        scheduledRows.filter(
          (row) =>
            !row.approvedAbsence &&
            safeNumber(
              row.lateMinutes,
              0
            ) > 0
        ).length;

      const expectedBreakMinutes =
        rows.reduce(
          (sum, row) =>
            sum +
            safeNumber(
              row.expectedBreakMinutes,
              0
            ),
          0
        );

      const actualBreakMinutes =
        rows.reduce(
          (sum, row) =>
            sum +
            safeNumber(
              row.actualBreakMinutes,
              0
            ),
          0
        );

      const bathroomMinutes =
        rows.reduce(
          (sum, row) =>
            sum +
            safeNumber(
              row.bathroomMinutes,
              0
            ),
          0
        );

      const bathroomEvents =
        rows.reduce(
          (sum, row) =>
            sum +
            safeNumber(
              row.bathroomEvents,
              0
            ),
          0
        );

      const outsideScheduleMinutes =
        rows.reduce(
          (sum, row) =>
            sum +
            safeNumber(
              row.outsideScheduleMinutes,
              0
            ),
          0
        );

      const needsReview =
        rows.filter((row) =>
          String(row.status || "")
            .toLowerCase()
            .includes("review")
        ).length;

      const employeeIds = new Set(
        rows
          .map((row) =>
            String(
              row.employeeId || ""
            ).trim()
          )
          .filter(Boolean)
      );

      const pendingRequests =
        requests.filter((request) => {
          const employeeId = String(
            request.employee_id || ""
          ).trim();

          const status = String(
            request.status || ""
          )
            .trim()
            .toLowerCase();

          return (
            employeeIds.has(employeeId) &&
            [
              "pending",
              "pending manager approval",
            ].includes(status)
          );
        }).length;

      const breakVarianceMinutes =
        actualBreakMinutes -
        expectedBreakMinutes;

      let health = "Healthy";

      if (
        needsReview > 0 ||
        (adherenceRows.length &&
          averageAdherence < 90)
      ) {
        health = "Needs Attention";
      } else if (
        lateCount > 0 ||
        (adherenceRows.length &&
          averageAdherence < 95)
      ) {
        health = "Watch";
      }

      return {
        groupName,

        headcount: rows.length,
        scheduledCount:
          scheduledRows.length,

        loggedInCount:
          loggedInRows.length,

        approvedAbsenceCount:
          approvedAbsenceRows.length,

        averageAdherence,

        lateCount,

        expectedBreakMinutes,
        actualBreakMinutes,
        breakVarianceMinutes,

        bathroomMinutes,
        bathroomEvents,

        outsideScheduleMinutes,

        needsReview,
        pendingRequests,

        health,
      };
    })
    .sort((a, b) =>
      a.groupName.localeCompare(
        b.groupName
      )
    );
}, [
  liveReportingRows,
  reportView,
  requests,
]);
  
function requestIncludesCalendarDate(request, dateKey) {
  const selectedDate = String(dateKey || "").slice(0, 10);
  const startDate = String(request?.start_date || "").slice(0, 10);
  const endDate = String(
    request?.end_date ||
    request?.start_date ||
    ""
  ).slice(0, 10);

  if (!selectedDate || !startDate) return false;

  return (
    selectedDate >= startDate &&
    selectedDate <= endDate
  );
}
  function getRequestCalendarDays() {
  const selectedBaseDate = new Date(
    `${newRequest.start_date || today}T00:00:00`
  );

  if (Number.isNaN(selectedBaseDate.getTime())) {
    return {
      monthLabel: "",
      days: [],
      leadingBlanks: 0,
    };
  }

  const baseDate = new Date(
    selectedBaseDate.getFullYear(),
    selectedBaseDate.getMonth() + calendarMonthOffset,
    1
  );

  const year = baseDate.getFullYear();
  const month = baseDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const days = [];

    for (let day = 1; day <= lastDay.getDate(); day += 1) {
      const date = new Date(year, month, day);
      const dateKey = getLocalDateKey(date);
      days.push(buildRequestCalendarDay(dateKey));
    }

    return {
      monthLabel: baseDate.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      days,
      leadingBlanks: firstDay.getDay(),
    };
  }

  function buildRequestCalendarDay(dateKey) {
    const scopedEmployees = filteredVisibleEmployees.filter((employee) => {
      if (employee.employment_status !== "Active") return false;
      if (filters.lob !== "All" && employee.lob !== filters.lob) return false;
      if (filters.department !== "All" && employee.department !== filters.department) return false;
      if (filters.subDepartment !== "All" && employee.sub_department !== filters.subDepartment) return false;
      if (filters.country !== "All" && employee.country !== filters.country) return false;
      return true;
    });

    const dayName = WEEK_DAYS[new Date(`${dateKey}T00:00:00`).getDay()].toLowerCase();
    const offDayAgents = scopedEmployees.filter((employee) => normalizeOffDays(employee.off_days).some((day) => day.toLowerCase() === dayName));
    const scheduledAgents = scopedEmployees.filter((employee) => !offDayAgents.some((off) => off.id === employee.id));
    const approvedOnDate = requests.filter((request) => {
  const isApproved =
    String(request.status || "").toLowerCase() === "approved";

  const isLeaveType = [
  "PTO",
  "PTO - Planned",
  "PTO - Unplanned",
  "VTO",
  "VTO - Planned",
  "VTO - Unplanned",
  "Sick Leave",
].includes(request.type);

  return (
    isApproved &&
    isLeaveType &&
    requestIncludesCalendarDate(request, dateKey)
  );
});

const ptoAgents = approvedOnDate.filter(
  (request) =>
    [
      "PTO",
      "PTO - Planned",
      "PTO - Unplanned",
    ].includes(request.type)
).length;

const vtoAgents = approvedOnDate.filter(
  (request) =>
    [
      "VTO",
      "VTO - Planned",
      "VTO - Unplanned",
    ].includes(request.type)
).length;

const sickAgents = approvedOnDate.filter(
  (request) => request.type === "Sick Leave"
).length;

    const relatedRule = rules.find((rule) => {
      const dateAllowed = (!rule.start_date || dateKey >= formatDateOnly(rule.start_date)) && (!rule.end_date || dateKey <= formatDateOnly(rule.end_date));
      return dateAllowed &&
        (filters.lob === "All" || rule.lob === filters.lob) &&
        (filters.department === "All" || rule.department === filters.department);
    });

    const projectedPto =
  ptoAgents +
  (
    [
      "PTO",
      "PTO - Planned",
      "PTO - Unplanned",
    ].includes(newRequest.type)
      ? 1
      : 0
  );

const projectedVto =
  vtoAgents +
  (
    [
      "VTO",
      "VTO - Planned",
      "VTO - Unplanned",
    ].includes(newRequest.type)
      ? 1
      : 0
  );
    const projectedSick = sickAgents + (newRequest.type === "Sick Leave" ? 1 : 0);
    const projectedAvailable = scheduledAgents.length - projectedPto - projectedVto - projectedSick;

    const available = !relatedRule || (
      projectedPto <= safeNumber(relatedRule.max_pto_out, 999) &&
      projectedVto <= safeNumber(relatedRule.max_vto_out, 999) &&
      projectedSick <= safeNumber(relatedRule.max_sick_out, 999) &&
      projectedAvailable >= safeNumber(relatedRule.min_staff_required, 0)
    );

    return {
      dateKey,
      day: Number(dateKey.slice(-2)),
      offDayAgents: offDayAgents.length,
      scheduledAgents: scheduledAgents.length,
      ptoAgents,
      vtoAgents,
      sickAgents,
      available,
      rule: relatedRule,
      projectedAvailable,
    };
  }

  function getRuleUsage(rule) {
    const matchingEmployees = employees.filter((e) => e.department === rule.department && e.lob === rule.lob && e.shift_start === rule.shift_start && e.shift_end === rule.shift_end);
    const matchingRequests = requests.filter((r) => {
      const employee = employees.find((e) => e.id === r.employee_id);
      return employee?.department === rule.department && employee?.lob === rule.lob && employee?.shift_start === rule.shift_start && employee?.shift_end === rule.shift_end && r.status === "Approved";
    });
    const pto =
  matchingRequests.filter((r) =>
    [
      "PTO",
      "PTO - Planned",
      "PTO - Unplanned",
    ].includes(r.type)
  ).length;

const vto =
  matchingRequests.filter((r) =>
    [
      "VTO",
      "VTO - Planned",
      "VTO - Unplanned",
    ].includes(r.type)
  ).length;
    const sick = matchingRequests.filter((r) => r.type === "Sick Leave").length;
    const scheduled = matchingEmployees.length;
    const out = pto + vto + sick;
    const available = scheduled - out;
    return { scheduled, pto, vto, sick, out, available };
  }

  function addLob() {
    const value = newLob.trim();
    if (!value) return;
    if (!lobs.includes(value)) setLobs([...lobs, value]);
    googleAddRow("lobs", { LOB_ID: cleanId("LOB"), LOB_Name: value, Status: "Active", Created_Date: new Date() });
    setNewLob("");
  }

  function addDepartment() {
    const value = newDepartment.trim();
    if (!value) return;
    if (!departments.includes(value)) setDepartments([...departments, value]);
    googleAddRow("departments", { Department_ID: cleanId("DEPT"), Department_Name: value, Status: "Active", Created_Date: new Date() });
    setNewDepartment("");
  }

  function deleteLob(value) {
    setLobs(lobs.filter((lob) => lob !== value));
  }

  function deleteDepartment(value) {
    setDepartments(departments.filter((department) => department !== value));
  }

  function addSubDepartment(value) {
    const cleanValue = String(value || "").trim();
    if (!cleanValue) return;
    if (!subDepartments.includes(cleanValue)) setSubDepartments([...subDepartments, cleanValue]);
    googleAddRow("subDepartments", { Sub_Department_ID: cleanId("SUBDEPT"), Sub_Department_Name: cleanValue, Status: "Active", Created_Date: new Date() });
  }

  function deleteSubDepartment(value) {
    setSubDepartments(subDepartments.filter((subDepartment) => subDepartment !== value));
  }

  async function saveEmployee() {
    if (isAgentOnly) return;

    if (!newEmployee.full_name || !newEmployee.email) {
      showToast("Missing employee information", "Name and email are required before saving.", "warning");
      return;
    }

    return runProtectedAction("save-employee-" + normalizeEmail(newEmployee.email), "Employee profile", async () => {
      const generatedPassword = Math.random().toString(36).slice(-8) + "A1!";
      let authUserId = null;

      if (supabase) {
        const { data, error } = await supabase.auth.signUp({
          email: newEmployee.email,
          password: generatedPassword,
        });

        if (error) {
          console.error(error);
          throw new Error(error.message);
        }

        authUserId = data?.user?.id;
      }

      const item = {
        ...newEmployee,
        id: authUserId || cleanId("EMP"),
        temp_password: generatedPassword,
      };

      if (supabase) await supabase.from("employees").upsert(item);
      await googleAddRow("employees", mapEmployeeToSheet(item));

      setEmployees([item, ...employees]);
      setSelectedEmployeeId(item.id);
      setNewEmployee({ ...newEmployee, full_name: "", email: "" });

      setTimeout(() => {
        alert(
          `User created successfully.

Email: ${item.email}
Temporary Password: ${generatedPassword}

User can now log into the Agent Portal.`
        );
      }, 250);
    });
  }

  async function saveRule() {
    if (isAgentOnly) return;

    return runProtectedAction("save-staffing-rule", "Staffing rule", async () => {
      const item = {
        ...newRule,
        id: `RULE-${Date.now().toString().slice(-6)}`,
        max_pto_out: safeNumber(newRule.max_pto_out, 0),
        max_vto_out: safeNumber(newRule.max_vto_out, 0),
        max_sick_out: safeNumber(newRule.max_sick_out, 0),
        min_staff_required: safeNumber(newRule.min_staff_required, 0),
        start_date: newRule.start_date || today,
        end_date: newRule.end_date || "",
        recurrence: newRule.recurrence || "Daily",
      };
      setRules([item, ...rules]);
      await googleAddRow("staffingRules", mapRuleToSheet(item));
    });
  }

  function deleteRule(id) {
    setRules(rules.filter((r) => r.id !== id));
  }

  function updateEmployeeSchedule(employeeId, field, value) {
  if (!canEditSchedules(selectedEmployee?.access_level || selectedEmployee?.role || "Agent")) {
    showToast("Access denied", "Only Reporting, HR, Managers, and Admin users can modify schedules.", "danger");
    return;
  }
    const updated = employees.map((employee) => {
      if (employee.id !== employeeId) return employee;
      const next = { ...employee, [field]: value };
      if (["break_start", "break_end", "second_break_start", "second_break_end"].includes(field)) {
        next.break_minutes = minutesBetween(next.break_start, next.break_end) + minutesBetween(next.second_break_start, next.second_break_end);
      }
      if (["lunch_start", "lunch_end"].includes(field)) {
        next.lunch_minutes = minutesBetween(next.lunch_start, next.lunch_end);
      }
      return next;
    });
    setEmployees(updated);
    const changedEmployee = updated.find((employee) => employee.id === employeeId);
    if (changedEmployee) {
      googleUpdateRow("employees", "Employee_ID", employeeId, mapEmployeeToSheet(changedEmployee));
    }
  }

  async function updateEmployeeRole(employeeId, newAccessLevel) {
    if (!["Manager", "HR", "Admin"].includes(currentUser?.access_level || currentUser?.role || "")) {
      showToast("Access denied", "Only Manager, HR, or Admin users can update employee role access.", "danger");
      return;
    }

    const target = employees.find((employee) => employee.id === employeeId);
    if (!target) {
      showToast("Employee not found", "The selected employee profile could not be found.", "danger");
      return;
    }

    if (target.access_level === newAccessLevel) {
      showToast("No change needed", `${target.full_name} already has ${newAccessLevel} access.`, "info");
      return;
    }

    const key = `role-update-${employeeId}-${newAccessLevel}`;

    return runProtectedAction(key, "Employee role access update", async () => {
      const updatedEmployee = {
        ...target,
        access_level: newAccessLevel,
        role: newAccessLevel === "Employee" ? "Agent" : newAccessLevel,
      };

      setEmployees((current) =>
        current.map((employee) => (employee.id === employeeId ? updatedEmployee : employee))
      );

      await googleUpdateRow("employees", "Employee_ID", employeeId, mapEmployeeToSheet(updatedEmployee));

      await googleAddRow("approvals", mapApprovalToSheet({
        id: cleanId("ROLE"),
        employee_id: updatedEmployee.id,
        employee_name: updatedEmployee.full_name,
        approval_type: "Employee Role / Access",
        related_record_id: updatedEmployee.id,
        request_type: "Role Update",
        decision: "Updated",
        previous_status: target.access_level,
        new_status: newAccessLevel,
        approved_by: currentUser.email,
        approved_date: new Date(),
        notes: `Role access changed from ${target.access_level} to ${newAccessLevel}.`,
      }));

      if (sessionUserEmail && normalizeEmail(sessionUserEmail) === normalizeEmail(updatedEmployee.email)) {
        localStorage.setItem("candoHrUserEmail", updatedEmployee.email);
      }
    });
  }


  function getAttendanceEmailRecipients(employee) {
    if (!attendanceEmailSettings.enabled || !employee) return "";
    if (attendanceEmailSettings.lobFilter !== "All" && employee.lob !== attendanceEmailSettings.lobFilter) return "";

    const isEmail = (value) => /@/.test(String(value || ""));
    const managerNameOrEmail = String(employee.manager || "").trim();
    const supervisorNameOrEmail = String(employee.supervisor || "").trim();

    const managerEmployees = employees.filter((teamMember) => {
      if (teamMember.employment_status !== "Active") return false;
      if (attendanceEmailSettings.lobFilter !== "All" && teamMember.lob !== attendanceEmailSettings.lobFilter) return false;
      return String(teamMember.manager || "").trim().toLowerCase() === managerNameOrEmail.toLowerCase();
    });

    const supervisorEmployees = employees.filter((teamMember) => {
      if (teamMember.employment_status !== "Active") return false;
      if (attendanceEmailSettings.lobFilter !== "All" && teamMember.lob !== attendanceEmailSettings.lobFilter) return false;
      return String(teamMember.supervisor || "").trim().toLowerCase() === supervisorNameOrEmail.toLowerCase();
    });

    const recipients = [];
    if (attendanceEmailSettings.includeManager && isEmail(managerNameOrEmail)) recipients.push(managerNameOrEmail);
    if (attendanceEmailSettings.includeSupervisor && isEmail(supervisorNameOrEmail)) recipients.push(supervisorNameOrEmail);
    if (attendanceEmailSettings.includeHrWfm && attendanceEmailSettings.hrWfmEmails) {
      attendanceEmailSettings.hrWfmEmails
        .split(/[;,]/)
        .map((email) => email.trim())
        .filter(Boolean)
        .forEach((email) => recipients.push(email));
    }

    // If the manager/supervisor fields are names instead of emails, avoid sending to agents or invalid recipients.
    // Admin can add explicit HR/WFM emails until the employee roster stores manager/supervisor email addresses.
    if (!recipients.length && (managerEmployees.length || supervisorEmployees.length)) return "";

    return [...new Set(recipients.filter(Boolean))].join(", ");
  }

  function buildAttendanceEmailNotes(
  employee,
  savedEntries = []
) {
  const dateKey =
    getEmployeeDateKey(employee);

  const employeeDay =
    todayDayName(
      getEmployeeTimeZone(employee)
    );

  const schedule =
    getStableSchedule(
      employee,
      scheduleVersions,
      employeeDay,
      employeeBreakRows,
      scheduleExceptions,
      dateKey
    );

  const categories =
    savedEntries
      .map((entry) => entry.category)
      .filter(Boolean)
      .join(" / ") ||
    "Time Logged";

  const actions =
    savedEntries
      .map((entry) => entry.notes)
      .filter(Boolean)
      .join(" / ") ||
    "Attendance activity";

  return [
    `Date: ${dateKey}`,
    `Employee: ${
      employee.full_name || "Employee"
    }`,
    `LOB: ${employee.lob || "N/A"}`,
    `Department: ${
      employee.department || "N/A"
    }`,
    `Scheduled Shift: ${formatTimeRange(
      schedule.shift_start,
      schedule.shift_end
    )}`,
    `Latest Action: ${actions}`,
    `Latest Category: ${categories}`,
    `Delivery Mode: ${
      attendanceEmailSettings.deliveryMode
    }`,
    `Scheduled Daily Send Time: ${
      attendanceEmailSettings.sendTime
    }`,
  ].join(" | ");
}

  async function queueDailyAttendanceEmail(employee, savedEntries = []) {
    if (!ATTENDANCE_DAILY_EMAILS_ENABLED || !attendanceEmailSettings.enabled || !employee) return;

    const recipients = getAttendanceEmailRecipients(employee);
    if (!recipients) return;

    const dateKey = getLocalDateKey(new Date());
    const queueKey = `${employee.id}-${recipients}-${dateKey}-${attendanceEmailSettings.deliveryMode}`;

    // Daily Summary creates one pending emailQueue row per employee/recipient/date in the current app session.
    // Apps Script should process emailQueue rows with Status = "Pending Send" using GmailApp.sendEmail().
    if (attendanceEmailQueueRef.current.has(queueKey)) return;
    attendanceEmailQueueRef.current.add(queueKey);

    try {
      await googleAddRow("emailQueue", {
        Email_ID: cleanId("EMAIL"),
        Event_Type: "Daily Attendance Summary",
        To_Email: recipients,
        Employee_Email: employee.email || "",
        Employee_Name: employee.full_name || "",
        Request_ID: savedEntries.map((entry) => entry.id).join(", "),
        Subject: `Daily Attendance Report - ${employee.full_name || "Employee"} - ${dateKey}`,
        Status: "Pending Send",
        Send_Mode: attendanceEmailSettings.deliveryMode,
        Send_Time: attendanceEmailSettings.sendTime,
        Created_At: new Date(),
        Notes: buildAttendanceEmailNotes(employee, savedEntries),
      });
    } catch (error) {
      console.error("Daily attendance email queue failed:", error);
    }
  }

  async function queueAttendanceTestEmail() {
    if (isAgentOnly) return;
    const testEmployee = selectedEmployee || currentUser;
    const recipients = getAttendanceEmailRecipients(testEmployee);

    if (!recipients) {
      showToast("No recipients found", "Add a manager, supervisor, or HR/WFM email before sending a test queue item.", "warning");
      return;
    }

    return runProtectedAction("attendance-email-test", "Attendance email test", async () => {
      await googleAddRow("emailQueue", {
        Email_ID: cleanId("EMAIL"),
        Event_Type: "Attendance Email Test",
        To_Email: recipients,
        Employee_Email: testEmployee.email || "",
        Employee_Name: testEmployee.full_name || "",
        Request_ID: "TEST",
        Subject: `TEST - Daily Attendance Report - ${testEmployee.full_name || "Employee"}`,
        Status: "Pending Send",
        Send_Mode: attendanceEmailSettings.deliveryMode,
        Send_Time: attendanceEmailSettings.sendTime,
        Created_At: new Date(),
        Notes: buildAttendanceEmailNotes(testEmployee, [{ id: "TEST", category: "Test", notes: "Attendance email test queue item" }]),
      });
      showToast("Test queued", "A Pending Send row was added to emailQueue for Apps Script to send.", "success");
    });
  }

  async function agentAction(
  action,
  status = agentStatus,
  subStatusOverride = null
) {
    if (status === "Overtime" && action !== "Shift Ended") {
      showToast("Manual overtime disabled", "Overtime is created automatically after the scheduled shift end.", "warning");
      return null;
    }

  // Prevent crash if no employee is selected yet
  if (!selectedEmployee?.id) {
    console.warn("No selected employee. Agent action stopped.");
    return;
  }
  /*
  Capture the secondary disposition before
  the time-log transaction is processed.

  Start Shift defaults to the configured
  Working sub-status.

  Status Changed uses the employee's
  selected secondary classification.
*/
const isDispositionChange =
  action === "Status Changed";

const selectedSubStatus =
  isDispositionChange
    ? String(
        agentSubStatus ||
          getDefaultSubStatus(status) ||
          ""
      ).trim()
    : action === "Shift Started" &&
      status === "Working"
    ? String(
        getDefaultSubStatus(
          "Working"
        ) || ""
      ).trim()
    : "";

const selectedDispositionNote =
  isDispositionChange &&
  shouldShowDispositionNote(status)
    ? String(
        agentDispositionNote ||
          ""
      ).trim()
    : "";

/*
  Meeting, Training, Coaching, System Issue,
  and any other configured required-secondary
  statuses cannot be submitted without a reason.
*/
if (
  isDispositionChange &&
  isSecondaryRequired(status) &&
  !selectedSubStatus
) {
  showToast(
    "Reason required",
    "Please select a reason / sub-classification before logging this status.",
    "warning"
  );

  return null;
}

    const now = new Date();

const time =
  getEmployeeTimeKey(
    selectedEmployee,
    now
  );

const employeeDate =
  getEmployeeDateKey(
    selectedEmployee,
    now
  );

const employeeDay =
  todayDayName(
    getEmployeeTimeZone(selectedEmployee),
    now
  );

// An overnight shift spanning midnight belongs to the previous workday.
const previousWorkday = new Date(`${employeeDate}T12:00:00Z`);
previousWorkday.setUTCDate(previousWorkday.getUTCDate() - 1);
const previousWorkDateKey = previousWorkday.toISOString().slice(0, 10);
const previousDayName = WEEK_DAYS[previousWorkday.getUTCDay()];
const priorSchedule = getStableSchedule(
  selectedEmployee,
  scheduleVersions,
  previousDayName,
  employeeBreakRows,
  scheduleExceptions,
  previousWorkDateKey
);
const priorStartMinutes = timeToMinutes(priorSchedule?.shift_start);
const priorEndMinutes = timeToMinutes(priorSchedule?.shift_end);
const currentMinutes = timeToMinutes(time);
const previousShiftIsOvernight =
  priorSchedule?.is_scheduled !== false &&
  priorStartMinutes !== null &&
  priorEndMinutes !== null &&
  priorEndMinutes < priorStartMinutes;

// Keep the previous shift in scope for up to two hours after scheduled end,
// so additional work is pending manager overtime approval rather than
// misclassified as work on today's separate shift.
const isContinuingPreviousOvernight =
  previousShiftIsOvernight &&
  currentMinutes !== null &&
  currentMinutes <= priorEndMinutes + 120;

const workDate = isContinuingPreviousOvernight
  ? previousWorkDateKey
  : employeeDate;
const schedule = isContinuingPreviousOvernight
  ? { ...priorSchedule, overnight_shift_from_prior_day: true }
  : getStableSchedule(
      selectedEmployee,
      scheduleVersions,
      employeeDay,
      employeeBreakRows,
      scheduleExceptions,
      employeeDate
    );

const autoClass =
  getAutoWorkClassification(
    selectedEmployee,
    time,
    schedule
  );

console.log(
  "AGENT SCHEDULE CLASSIFICATION",
  {
    employee:
      selectedEmployee.full_name,
    employeeId:
      selectedEmployee.id,
    employeeDate,
    employeeDay,
    schedule,
    autoClass,
    scheduleExceptionsLoaded:
      scheduleExceptions.length,
  }
);

    let latestRequestsForEmployee = requests;

if (supabase) {
  const { data: liveOverrideRequests, error: overrideLookupError } =
    await supabase
      .from("requests")
      .select("*")
      .eq("employee_id", String(selectedEmployee.id))
      .eq("request_type", "Schedule Override");

  if (overrideLookupError) {
    console.warn(
      "Schedule override live check failed:",
      overrideLookupError.message
    );
  } else if (Array.isArray(liveOverrideRequests)) {
    const normalizedLiveRequests = liveOverrideRequests.map(
      (request) => ({
        ...request,

        id:
          request.app_request_id ||
          request.id,

        employee_id:
          request.employee_id ||
          request.Employee_ID ||
          "",

        type:
  request.request_type ||
  request.Request_Type ||
  request.type ||
  "",

        status:
          request.status ||
          request.approval_status ||
          request.Status ||
          "Pending",

        start_date: formatDateOnly(
          request.start_date ||
          request.Start_Date ||
          request.created_at
        ),

        end_date: formatDateOnly(
          request.end_date ||
          request.End_Date ||
          request.start_date ||
          request.Start_Date ||
          request.created_at
        ),
      })
    );

    latestRequestsForEmployee = [
      ...normalizedLiveRequests,
      ...requests.filter(
        (request) =>
          !normalizedLiveRequests.some(
            (liveRequest) =>
              String(liveRequest.id) === String(request.id)
          )
      ),
    ];

    setRequests(latestRequestsForEmployee);
  }
}

const approvedScheduleOverride =
  hasApprovedScheduleOverride(
    latestRequestsForEmployee,
    selectedEmployee.id,
    employeeDate
  );

if (
  ["Shift Started", "Status Changed"].includes(action) &&
  ["Off-Day Unscheduled", "Early Unscheduled"].includes(autoClass.category) &&
  !approvedScheduleOverride
) {
      const reason =
        autoClass.category === "Off-Day Unscheduled"
          ? "Attempted login on scheduled off day"
          : "Attempted login before scheduled shift start";

      if (
 !hasPendingScheduleOverride(
  latestRequestsForEmployee,
  selectedEmployee?.id,
  employeeDate
)
) {
        const overrideRequest = buildScheduleOverrideRequest(
  selectedEmployee,
  reason,
  employeeDate
);
        setRequests((current) => [overrideRequest, ...current]);

        try {
  await supabaseInsert(
    "requests",
    mapRequestToSupabaseRequest(
      overrideRequest,
      selectedEmployee
    ),
    "Schedule override request"
  );

  await googleAddRow(
    "requests",
    mapRequestToSheet(overrideRequest)
  );

  await googleAddRow("emailQueue", {
            Email_ID: cleanId("EMAIL"),
            Event_Type: "Schedule Override Pending Approval",
            To_Email: selectedEmployee.manager || selectedEmployee.supervisor || "",
            Employee_Email: selectedEmployee.email,
            Employee_Name: selectedEmployee.full_name,
            Request_ID: overrideRequest.id,
            Subject: "Schedule override pending manager approval",
            Status: "Pending Send",
            Created_At: new Date(),
          });
        } catch (error) {
          console.error("Schedule override sync failed:", error);
        }
      }

      window.alert("You are not available to log in at this time. Please reach your manager. A Schedule Override request has been created for manager approval.");
      showToast(
        "Manager approval required",
        "You are outside your approved schedule. A Schedule Override request was submitted and work is blocked until approval.",
        "warning"
      );
      return null;
    }

    const resolvedStatus =
  approvedScheduleOverride
    ? status
    : action === "Shift Started" || action === "Status Changed"
    ? autoClass.category === "Working"
      ? status
      : autoClass.category
    : status;

    const approvalStatus =
      resolvedStatus === "Off-Day Unscheduled" || resolvedStatus === "Early Unscheduled"
        ? "Pending Approval"
        : resolvedStatus === "Overtime"
          ? "Pending"
          : action.includes("Shift")
            ? "Pending"
            : "Auto Logged";

    const key = `agent-action-${selectedEmployee.id}-${action}-${resolvedStatus}-${time}`;
    return runProtectedAction(key, action, async () => {
      const selectedEmployeeTimeLogId =
  selectedEmployee.supabase_employee_id ||
  selectedEmployee.employee_id ||
  selectedEmployee.Employee_ID ||
  selectedEmployee.id;

     

      
      const activity = {
  id: `ACT-${Date.now().toString().slice(-6)}`,
  employee_id: selectedEmployee.id,
  employee_name: selectedEmployee.full_name,
  date: workDate,
  action,
  time,
  status: resolvedStatus,

  sub_status: selectedSubStatus || "",
  disposition_note: selectedDispositionNote || "",

  lob: selectedEmployee.lob,
  department: selectedEmployee.department,
  sub_department: selectedEmployee.sub_department || "",
};

      const baseTimeEntry = {
        id: `TIME-${Date.now().toString().slice(-6)}`,
        employee_id: selectedEmployeeTimeLogId,
        employee_name: selectedEmployee.full_name,
        date: workDate,
        scheduled_start: schedule.shift_start,
        scheduled_end: schedule.shift_end,
        schedule_break_1: formatTimeRange(schedule.break_start, schedule.break_end),
        schedule_lunch: "",
        schedule_break_2: formatTimeRange(schedule.second_break_start, schedule.second_break_end),
        schedule_off_days: schedule.off_days,
        schedule_source: "Employee Master Schedule",
        clock_in: new Date().toISOString(),
        clock_out: null,
        category: resolvedStatus,
        sub_status:
  selectedSubStatus,

disposition_note:
  selectedDispositionNote,
        category_start: time,
        category_end: null,
        duration_minutes: 0,
        approved: approvalStatus,
        payable_status: approvalStatus === "Pending Approval" || resolvedStatus === "Overtime" ? "Pending Manager Approval" : "Regular",
        locked: approvalStatus === "Pending Approval",
        auto_rule: autoClass.reason,
        lob: selectedEmployee.lob,
        department: selectedEmployee.department,
        sub_department: selectedEmployee.sub_department || "",
        notes: action,
      };
      if (!supabase) {
  throw new Error(
    "Supabase is not configured. The time status was not saved."
  );
}

/*
  END SHIFT IS A CLOSE-ONLY ACTION.

  Do not send Shift Ended through process_time_log_status
  because that RPC is designed for chronological status
  changes and can create another open time log.

  End Shift must only close the employee's existing
  open time log(s).
*/
if (action === "Shift Ended") {
  const endedAt = now.toISOString();

  const {
  data: openLogs,
  error: openLogsError,
} = await supabase
  .from("time_logs")
  .select(
    `
      id,
      app_log_id,
      employee_id,
      employee_name,
      date,
      status,
      sub_status,
      clock_in,
      clock_out,
      category_start,
      category_end,
      duration_minutes,
      notes,
      created_at
    `
  )
  .eq(
    "employee_id",
    String(selectedEmployeeTimeLogId)
  )
  .is("clock_out", null)
  .is("category_end", null)
  .order("clock_in", {
    ascending: false,
  });

  if (openLogsError) {
    throw new Error(
      `Unable to locate the active time log: ${openLogsError.message}`
    );
  }

  /*
    If Supabase has no open row, make sure stale
    browser state does not keep the timer running.
  */
  if (!openLogs?.length) {
    const closeStaleLocalLogs = (
      currentLogs
    ) =>
      currentLogs.map((log) => {
        const sameEmployee =
          String(
            log.employee_id || ""
          ) ===
          String(
            selectedEmployeeTimeLogId ||
              ""
          );

        const isOpen =
          !log.clock_out &&
          !log.category_end;

        if (
          sameEmployee &&
          isOpen
        ) {
          return {
            ...log,
            clock_out: endedAt,
            category_end: endedAt,
          };
        }

        return log;
      });

    setAgentTimeLogs(
      closeStaleLocalLogs
    );

    setTimeEntries(
      closeStaleLocalLogs
    );

    showToast(
      "No active shift found",
      "Supabase had no open time log. The local timer was cleared.",
      "warning"
    );

    return "silent";
  }

  const closedRows = [];

  /*
    Normally there should be one open row.

    Closing every open row for this employee/date
    also protects us from duplicate open logs left
    by the previous End Shift behavior.
  */
  for (const openLog of openLogs) {
    const startValue =
      openLog.clock_in ||
      openLog.category_start;

    const startTimestamp =
      startValue
        ? new Date(
            startValue
          ).getTime()
        : NaN;

    const durationMinutes =
      Number.isNaN(startTimestamp)
        ? 0
        : Math.max(
            0,
            Math.round(
              (
                now.getTime() -
                startTimestamp
              ) / 60000
            )
          );

    const existingNotes =
      String(
        openLog.notes || ""
      ).trim();

    const updatedNotes =
      existingNotes
        ? existingNotes.includes(
            "Shift Ended"
          )
          ? existingNotes
          : `${existingNotes} | Shift Ended`
        : "Shift Ended";

    const {
      data: updatedRows,
      error: closeError,
    } = await supabase
      .from("time_logs")
      .update({
        clock_out: endedAt,
        category_end: endedAt,
        duration_minutes:
          durationMinutes,
        notes: updatedNotes,
      })
      .eq("id", openLog.id)
      .select();

    if (closeError) {
      throw new Error(
        `Unable to close the active time log: ${closeError.message}`
      );
    }

    if (!updatedRows?.length) {
      throw new Error("Supabase did not confirm closing the active time log. Please refresh and contact your manager; do not repeatedly click End Shift.");
    }
    closedRows.push(...updatedRows);
  }

  /*
    Immediately close the timer in both
    Agent and Management browser states.
  */
  const closeLocalLogs = (
    currentLogs
  ) =>
    currentLogs.map((log) => {
      const sameEmployee =
        String(
          log.employee_id || ""
        ) ===
        String(
          selectedEmployeeTimeLogId ||
            ""
        );

      const isOpen =
        !log.clock_out &&
        !log.category_end;

      if (
        sameEmployee &&
        isOpen
      ) {
        const startValue =
          log.clock_in ||
          log.category_start;

        const startTimestamp =
          startValue
            ? new Date(
                startValue
              ).getTime()
            : NaN;

        const durationMinutes =
          Number.isNaN(
            startTimestamp
          )
            ? log.duration_minutes ||
              0
            : Math.max(
                0,
                Math.round(
                  (
                    now.getTime() -
                    startTimestamp
                  ) / 60000
                )
              );

        return {
          ...log,
          clock_out: endedAt,
          category_end: endedAt,
          duration_minutes:
            durationMinutes,
        };
      }

      return log;
    });

  setAgentTimeLogs(
    closeLocalLogs
  );

  setTimeEntries(
    closeLocalLogs
  );

  /*
  Re-read Supabase after closing the shift.

  This guarantees the Agent Portal timer and
  My Activity Today reflect the committed
  database state immediately.
*/
await refreshAgentTimeLogs();

  setActivityLog(
    (current) => [
      activity,
      ...current,
    ]
  );

  console.log(
    "Shift ended — closed Supabase rows:",
    closedRows
  );

  showToast(
    "Shift ended",
    "The active time log was closed successfully.",
    "success"
  );

  return "silent";
}

const { data: statusResults, error: statusError } =
  await supabase.rpc(
    "process_time_log_status",
    {
      p_employee_id:
        String(selectedEmployeeTimeLogId),

      p_employee_email:
        selectedEmployee.email ||
        selectedEmployee.auth_email ||
        "",

      p_employee_name:
        selectedEmployee.full_name || "",

      p_status:
        resolvedStatus,

      p_action:
        action,

      p_event_time:
        now.toISOString(),

      p_app_log_id:
        String(baseTimeEntry.id),

      p_approval_status:
        approvalStatus,

      p_payable_status:
        baseTimeEntry.payable_status,

      p_notes:
        action,

      p_lob:
        selectedEmployee.lob || "",

      p_department:
        selectedEmployee.department || "",

      p_sub_department:
  selectedEmployee.sub_department || "",

p_sub_status:
  subStatusOverride ?? selectedSubStatus ?? "",

p_disposition_note:
  selectedDispositionNote || "",
    }
  );

if (statusError) {
  throw new Error(
    `Unable to process the time status: ${statusError.message}`
  );
}

const statusResult =
  Array.isArray(statusResults)
    ? statusResults[0]
    : statusResults;
if (!statusResult) {
  throw new Error(
    "Supabase completed the request but did not return a time-log result."
  );
}

/*
  The RPC transaction has committed.

  Re-read the employee's time logs now so the
  Agent Portal immediately sees:
  - the previous status closed
  - the new status opened
  - the new timer start
  - the new My Activity Today row
*/
await refreshAgentTimeLogs();

/*
  Keep the agent's local time-log state synchronized with
  the database transaction.

  This is especially important for End Shift because the
  timer reads currentOpenStatusLog from agentTimeLogs.
*/
if (isAgentOnly && action === "Shift Ended") {
  const endedAt =
    statusResult.clock_out ||
    new Date().toISOString();

  setAgentTimeLogs((currentLogs) =>
    currentLogs.map((log) => {
      const sameEmployee =
        String(log.employee_id || "") ===
        String(
          statusResult.employee_id ||
          selectedEmployeeTimeLogId ||
          ""
        );

      const isOpen =
        !log.clock_out &&
        !log.category_end;

      if (sameEmployee && isOpen) {
        return {
          ...log,
          clock_out: endedAt,
          category_end: endedAt,
          duration_minutes:
            statusResult.duration_minutes ??
            log.duration_minutes ??
            0,
        };
      }

      return log;
    })
  );
}
setTimeEntries((currentLogs) =>
  currentLogs.map((log) => {
    const sameEmployee =
      String(log.employee_id || "") ===
      String(selectedEmployeeTimeLogId || "");

    const isOpen =
      !log.clock_out &&
      !log.category_end;

    if (sameEmployee && isOpen) {
      const resolvedEndAt =
        statusResult.clock_out ||
        statusResult.category_end ||
        new Date().toISOString();

      return {
        ...log,
        clock_out: resolvedEndAt,
        category_end: resolvedEndAt,
        duration_minutes:
          statusResult.duration_minutes ??
          log.duration_minutes ??
          0,
      };
    }

    return log;
  })
);

console.log(
  "Time-log transaction result:",
  statusResult
);
      /*
  End Shift only closes the employee's current open status.

  The open status was already closed in Supabase above, so we must
  not create another full-shift Working row. Creating that row caused
  "Regular shift completed" to duplicate the employee's hours.
*/
if (action === "Shift Ended") {
  setActivityLog((current) => [
    activity,
    ...current,
  ]);

  if (
    statusResult?.result_action ===
    "no_open_log"
  ) {
    showToast(
      "No active shift found",
      "There was no open time log to close.",
      "warning"
    );

    return "silent";
  }

  showToast(
    "Shift ended",
    "The active time log was closed. No additional full-shift row was created.",
    "success"
  );

  return;
}

if (
  statusResult?.result_action ===
  "same_status_ignored"
) {
  showToast(
    "Status already active",
    `${resolvedStatus} is already the employee's current status. No additional time log was created.`,
    "warning"
  );

  return "silent";
}
/*
  The existing process_time_log_status RPC owns
  the chronological status transaction.

  Once it creates the new time_logs record,
  enrich that exact database row with the
  selected secondary disposition information.
*/
const savedTimeEntry = {
  ...baseTimeEntry,

  supabase_id:
    statusResult?.log_id || "",

  id:
    statusResult?.app_log_id ||
    baseTimeEntry.id,

  app_log_id:
    statusResult?.app_log_id ||
    baseTimeEntry.id,

  employee_id:
    statusResult?.employee_id ||
    selectedEmployeeTimeLogId,

  category:
    statusResult?.status ||
    resolvedStatus,

  sub_status:
    selectedSubStatus || "",

  disposition_note:
    selectedDispositionNote || "",

  clock_in:
    statusResult?.clock_in ||
    baseTimeEntry.clock_in,
};

/*
  Shift Started and Status Changed still create a new open
  chronological time log.
*/


  
const entriesToSave = [savedTimeEntry];

// Supabase RPC has already committed the status transition. Secondary
// Google Sheets/email sync must not make a successful clock action appear
// to have failed, or encourage agents to repeat the action.
for (const entry of entriesToSave) {
  try {
    await googleAddRow("timeLogs", mapTimeToSheet(entry));
  } catch (syncError) {
    console.error("Time log committed in Supabase; Google Sheets sync pending:", syncError);
    showToast("Time log saved", "Saved in Supabase. Secondary reporting sync needs review.", "warning");
  }
}
try {
  await queueDailyAttendanceEmail(selectedEmployee, entriesToSave);
} catch (emailError) {
  console.error("Time log committed; attendance email queue failed:", emailError);
}

setActivityLog((current) => [
  activity,
  ...current,
]);

setTimeEntries((current) => [
  ...entriesToSave,
  ...current,
]);
  
  });
}
  
  async function autoStopDailyTimers() {
  if (!supabase || !employees.length) {
    return;
  }

  /*
    Query Supabase directly.

    This avoids relying on browser state that may be
    incomplete, stale, or limited to the most recent
    1,000 time-log records.
  */
  const { data: openLogs, error: openLogsError } =
    await supabase
      .from("time_logs")
      .select("*")
      .is("clock_out", null);

  if (openLogsError) {
    throw new Error(
      `Unable to check forgotten shifts: ${openLogsError.message}`
    );
  }

  if (!openLogs?.length) {
    return;
  }

  const closedRows = [];
  const autoActivities = [];

  for (const openLog of openLogs) {
  const openLogEmployeeId = String(
    openLog.employee_id || ""
  )
    .trim()
    .toLowerCase();

  const openLogEmployeeEmail = String(
    openLog.employee_email || ""
  )
    .trim()
    .toLowerCase();

  const openLogEmployeeName = String(
    openLog.employee_name || ""
  )
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

  const employee =
    employees.find((item) => {
      const employeeIds = [
        item.id,
        item.employee_id,
        item.supabase_employee_id,
      ]
        .map((value) =>
          String(value || "")
            .trim()
            .toLowerCase()
        )
        .filter(Boolean);

      const employeeEmail = String(
        item.email || ""
      )
        .trim()
        .toLowerCase();

      const employeeName = String(
        item.full_name || ""
      )
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");

      return (
        (
          openLogEmployeeId &&
          employeeIds.includes(
            openLogEmployeeId
          )
        ) ||
        (
          openLogEmployeeEmail &&
          employeeEmail ===
            openLogEmployeeEmail
        ) ||
        (
          openLogEmployeeName &&
          employeeName ===
            openLogEmployeeName
        )
      );
    });

    if (!employee) {
  console.warn(
    "Forgotten shift skipped because employee was not found:",
    {
      employee_id: openLog.employee_id,
      employee_name: openLog.employee_name || "",
      employee_email: openLog.employee_email || "",
    }
  );

  continue;
}

    const employeeTimeZone =
      getEmployeeTimeZone(employee);

    const startValue =
      openLog.clock_in ||
      openLog.category_start ||
      openLog.created_at;

    const startTimestamp =
      startValue
        ? new Date(startValue)
        : null;

    if (
      !startTimestamp ||
      Number.isNaN(
        startTimestamp.getTime()
      )
    ) {
      console.warn(
        "Forgotten shift skipped because its start time is invalid:",
        openLog.id
      );

      continue;
    }

    /*
      Determine the date when the open status began
      in the employee's own timezone.
    */
    const openLogDate =
      new Intl.DateTimeFormat("en-CA", {
        timeZone: employeeTimeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(startTimestamp);

    const employeeCurrentDate =
      getEmployeeDateKey(employee);

    /*
      Preserve approved overnight shifts across midnight.

      The normal 23:59 forgotten-shift cutoff is only for
      schedules that end on the same local calendar day.
      Resolve the approved effective-dated shift for the
      start date, including logs that began after midnight
      but still belong to the previous day's night shift.

      Prefer the authoritative effective-dated versions to
      a stale default roster entry. No hours are approved
      for payment merely because a timer is auto-closed.
    */
    let overnightScheduledEnd = null;
    const priorLocalDate = new Date(
      `${openLogDate}T12:00:00Z`
    );
    priorLocalDate.setUTCDate(
      priorLocalDate.getUTCDate() - 1
    );

    // The status segment may begin after midnight, or slightly before the
    // approved shift start. Prefer its recorded work date as another anchor.
    // This does not change the payroll date or any existing time log.
    const overnightCandidateDates = [...new Set([
      priorLocalDate.toISOString().slice(0, 10),
      openLogDate,
      /^\d{4}-\d{2}-\d{2}$/.test(String(openLog.date || ""))
        ? String(openLog.date)
        : null,
    ].filter(Boolean))];

    for (const shiftDate of overnightCandidateDates) {
      const shiftDay = new Date(
        `${shiftDate}T12:00:00Z`
      );
      const shiftDayName =
        WEEK_DAYS[shiftDay.getUTCDay()];

      const resolvedShift = getStableSchedule(
        employee,
        scheduleVersions,
        shiftDayName,
        employeeBreakRows,
        scheduleExceptions,
        shiftDate
      );

      const shiftStartMinutes = timeToMinutes(
        resolvedShift?.shift_start
      );
      const shiftEndMinutes = timeToMinutes(
        resolvedShift?.shift_end
      );

      if (
        resolvedShift?.is_scheduled === false ||
        shiftStartMinutes === null ||
        shiftEndMinutes === null ||
        shiftEndMinutes >= shiftStartMinutes
      ) {
        continue;
      }

      const scheduledStart = new Date(
        localDateTimeToUtcIso(
          shiftDate,
          resolvedShift.shift_start,
          employeeTimeZone
        )
      );
      const followingDay = new Date(
        `${shiftDate}T12:00:00Z`
      );
      followingDay.setUTCDate(
        followingDay.getUTCDate() + 1
      );
      const scheduledEnd = new Date(
        localDateTimeToUtcIso(
          followingDay.toISOString().slice(0, 10),
          resolvedShift.shift_end,
          employeeTimeZone
        )
      );

      // Allow a legitimate early clock-in to retain overnight protection.
      // A two-hour maximum prevents unrelated earlier shifts from matching.
      const earliestEligibleStart = new Date(
        scheduledStart.getTime() - 2 * 60 * 60 * 1000
      );
      if (
        startTimestamp >= earliestEligibleStart &&
        startTimestamp < scheduledEnd
      ) {
        overnightScheduledEnd = scheduledEnd;
        break;
      }
    }

    if (overnightScheduledEnd) {
      // Do not end an active overnight shift at midnight.
      if (new Date() < overnightScheduledEnd) {
        continue;
      }
    } else if (openLogDate >= employeeCurrentDate) {
      // Preserve the existing same-day rule.
      continue;
    }

    const automaticClockOut =
      overnightScheduledEnd
        ? overnightScheduledEnd.toISOString()
        : localDateTimeToUtcIso(
            openLogDate,
            DAILY_TIMER_STOP_TIME,
            employeeTimeZone
          );

    const automaticClockOutDate =
      new Date(automaticClockOut);

    const durationMinutes =
      Math.max(
        0,
        Math.round(
          (
            automaticClockOutDate.getTime() -
            startTimestamp.getTime()
          ) / 60000
        )
      );

    const existingNotes =
      String(openLog.notes || "").trim();

    const automaticNote =
      overnightScheduledEnd
        ? `System closed an unended overnight shift at its scheduled end; manager verification required. No automatic payroll approval.`
        : `System automatically closed forgotten shift at ${DAILY_TIMER_STOP_TIME} employee local time.`;

    const updatePayload = {
      clock_out: automaticClockOut,
      category_end: automaticClockOut,
      duration_minutes: durationMinutes,

      notes: existingNotes
        ? `${existingNotes} | ${automaticNote}`
        : automaticNote,

      approval_status:
        openLog.approval_status ||
        "Pending",

      payable_status:
        "Pending Manager Review",

      edited_by:
        "Magnemite Automatic Shift Cleanup",

      edited_at:
        new Date().toISOString(),
    };

    const { data: updatedRows, error: updateError } =
      await supabase
        .from("time_logs")
        .update(updatePayload)
        .eq("id", openLog.id)
        .is("clock_out", null)
        .select();

    if (updateError) {
      console.warn(
        `Unable to close forgotten shift ${openLog.id}:`,
        updateError.message
      );

      continue;
    }

    if (!updatedRows?.length) {
      /*
        Another action may already have closed the row.
        Do not create or update anything else.
      */
      continue;
    }

    closedRows.push(...updatedRows);

    autoActivities.push({
      id: cleanId("ACT"),

      employee_id:
        employee.id,

      employee_name:
        employee.full_name,

      date:
        openLogDate,

      action:
        "Automatic Shift Closure",

      time:
        overnightScheduledEnd
          ? getEmployeeTimeKey(employee, overnightScheduledEnd)
          : DAILY_TIMER_STOP_TIME,

      status:
        openLog.status ||
        openLog.category ||
        "Working",

      lob:
        employee.lob,

      department:
        employee.department,

      sub_department:
        employee.sub_department || "",
    });
  }

  if (!closedRows.length) {
    return;
  }

  /*
    Replace the existing open rows in browser state.
    Do not add new Auto Logout time rows.
  */
  setTimeEntries((current) =>
    current.map((entry) => {
      const closedLog =
        closedRows.find(
          (row) =>
            String(row.id || "") ===
              String(entry.id || "") ||
            String(
              row.app_log_id || ""
            ) ===
              String(
                entry.app_log_id ||
                  entry.id ||
                  ""
              )
        );

      if (!closedLog) {
        return entry;
      }

      return {
        ...entry,
        ...closedLog,

        category:
          closedLog.category ||
          closedLog.status ||
          entry.category,

        approved:
          closedLog.approval_status ||
          entry.approved,
      };
    })
  );

  /*
    Activity is an audit display only.
    It does not count as worked time.
  */
  if (autoActivities.length) {
    setActivityLog((current) => [
      ...autoActivities,
      ...current,
    ]);
  }

  showToast(
    "Forgotten shifts closed",
    `${closedRows.length} open time log(s) from a prior employee-local date were closed at ${DAILY_TIMER_STOP_TIME}. No Auto Logout time rows were created.`,
    "info"
  );
}

  async function managerEndSelectedEmployeeShift() {
  if (!canEditTimeLogs(currentUser?.access_level || currentUser?.role || "Employee")) {
    showToast("Access denied", "Only TLs, Managers, Reporting, HR, Payroll, and Admin users can end an agent shift.", "danger");
    return null;
  }

  const openLog = timeEntries.find(
    (entry) =>
      String(entry.employee_id) === String(selectedEmployee.id) &&
      !entry.clock_out
  );

  if (!openLog) {
    showToast("No open shift found", "This agent does not have an open active log to close.", "warning");
    return null;
  }

  const now = new Date();
  const time = getEmployeeTimeKey(selectedEmployee, now);
  const clockOut = now.toISOString();
  const durationMinutes = Math.max(
    0,
    Math.round((new Date(clockOut) - new Date(openLog.clock_in || openLog.category_start)) / 60000)
  );

  const closedLog = {
    ...openLog,
    clock_out: clockOut,
    category_end: time,
    duration_minutes: durationMinutes,
    notes: "Shift Ended by Manager",
    approved: openLog.approved || "Pending",
    edited_by: currentUser.email,
    edited_at: now.toISOString(),
  };

  if (supabase) {
    const { error } = await supabase
      .from("time_logs")
      .update({
        clock_out: clockOut,
        category_end: clockOut,
        duration_minutes: durationMinutes,
        notes: "Shift Ended by Manager",
        edited_by: currentUser.email,
        edited_at: now.toISOString(),
      })
      .eq("app_log_id", openLog.app_log_id || openLog.id);

    if (error) throw error;
  }

  setTimeEntries((current) =>
    current.map((entry) =>
      (entry.id === openLog.id || entry.app_log_id === openLog.app_log_id)
        ? closedLog
        : entry
    )
  );

  showToast("Shift ended", `${selectedEmployee.full_name}'s open shift was closed by manager.`, "success");
}
  async function saveTime() {
  if (
    !canEditTimeLogs(
      currentUser?.access_level ||
        currentUser?.role ||
        "Employee"
    )
  ) {
    showToast(
      "Access denied",
      "Only TLs, Managers, Reporting, HR, Payroll, and Admin users can edit time logs.",
      "danger"
    );

    return null;
  }

  if (!selectedEmployee?.id) {
    showToast(
      "Employee required",
      "Please select an employee before adding a manual time entry.",
      "warning"
    );

    return null;
  }

  if (!newTime.date) {
    showToast(
      "Date required",
      "Select the date for this time entry.",
      "warning"
    );

    return null;
  }

  if (
    !newTime.category_start ||
    !newTime.category_end
  ) {
    showToast(
      "Time required",
      "Select both the start and end time.",
      "warning"
    );

    return null;
  }

  if (
    timeToMinutes(newTime.category_end) <=
    timeToMinutes(newTime.category_start)
  ) {
    showToast(
      "Invalid time range",
      "The end time must be later than the start time.",
      "warning"
    );

    return null;
  }

  if (
  newTime.category === "Overtime" &&
  !OT_REQUESTS_ENABLED
) {
  showToast(
    "Manual overtime disabled",
    "Manual overtime entry is currently disabled.",
    "warning"
  );

  return null;
}
  const employeeDate =
  newTime.date ||
  getEmployeeDateKey(selectedEmployee);

const employeeDateObject =
  new Date(
    `${employeeDate}T12:00:00Z`
  );

const employeeDay =
  todayDayName(
    getEmployeeTimeZone(selectedEmployee),
    employeeDateObject
  );

const schedule =
  getStableSchedule(
    selectedEmployee,
    scheduleVersions,
    employeeDay,
    employeeBreakRows,
    scheduleExceptions,
    employeeDate
  );

  const selectedEmployeeTimeLogId =
    selectedEmployee.supabase_employee_id ||
    selectedEmployee.employee_id ||
    selectedEmployee.Employee_ID ||
    selectedEmployee.id;

  const key =
    `manual-time-${selectedEmployeeTimeLogId}-` +
    `${employeeDate}-` +
    `${newTime.category}-` +
    `${newTime.category_start}-` +
    `${newTime.category_end}-` +
    `${newTime.notes || ""}`;

  return runProtectedAction(
    key,
    "Manual time entry",
    async () => {
      // This record may be older than the seven-day working set.
      // Verify the same employee and date directly in Supabase before
      // creating a new entry, preventing history-window-induced duplicates.
      const { data: existingForDay, error: existingDayError } = await supabase
        .from("time_logs")
        .select("id,employee_id,date,category,status,category_start,clock_in,category_end,clock_out,notes")
        .eq("employee_id", String(selectedEmployeeTimeLogId))
        .eq("date", employeeDate);
      if (existingDayError) {
        throw new Error("Could not verify existing time entries in Supabase. No new log was created.");
      }
      const duplicate = [...timeEntries, ...(existingForDay || [])].some(
        (entry) =>
          String(entry.employee_id || "") ===
            String(
              selectedEmployeeTimeLogId || ""
            ) &&
          String(entry.date || "").slice(0, 10) ===
            employeeDate &&
          (entry.category ||
            entry.status) ===
            newTime.category &&
          formatLogTimeForInput(
            entry.category_start ||
              entry.clock_in,
            entry,
            employees
          ) ===
            formatMilitaryTime(
              newTime.category_start
            ) &&
          formatLogTimeForInput(
            entry.category_end ||
              entry.clock_out,
            entry,
            employees
          ) ===
            formatMilitaryTime(
              newTime.category_end
            ) &&
          String(entry.notes || "").trim() ===
            String(newTime.notes || "").trim()
      );

      if (duplicate) {
        showToast(
          "Duplicate time entry prevented",
          "This exact time entry already exists and was not added again.",
          "warning"
        );

        return "silent";
      }

      const manualClass =
  getAutoWorkClassification(
    selectedEmployee,
    newTime.category_start,
    schedule
  );

      const manualCategory =
        newTime.category === "Working" &&
        manualClass.category !== "Working"
          ? manualClass.category
          : newTime.category;

      const manualApproval = [
        "Off-Day Unscheduled",
        "Early Unscheduled",
      ].includes(manualCategory)
        ? "Pending Approval"
        : "Pending";

      const item = {
        id: `TIME-${Date.now()
          .toString()
          .slice(-6)}`,

        employee_id:
          selectedEmployeeTimeLogId,

        employee_name:
          selectedEmployee.full_name ||
          selectedEmployee.employee_name ||
          "",

        employee_email:
          selectedEmployee.email ||
          selectedEmployee.auth_email ||
          "",

        date: employeeDate,

        scheduled_start:
          schedule.shift_start,

        scheduled_end:
          schedule.shift_end,

        schedule_break_1:
          formatTimeRange(
            schedule.break_start,
            schedule.break_end
          ),

        schedule_lunch: "",

        schedule_break_2:
          formatTimeRange(
            schedule.second_break_start,
            schedule.second_break_end
          ),

        schedule_off_days:
          schedule.off_days,

        schedule_source:
  schedule.schedule_source ||
  "Employee Master Schedule",

        clock_in:
          newTime.category_start,

        clock_out:
          newTime.category_end,

        category_start:
          newTime.category_start,

        category_end:
          newTime.category_end,

        approved:
          manualApproval,

        payable_status:
          manualApproval ===
            "Pending Approval" ||
          manualCategory === "Overtime"
            ? "Pending Manager Approval"
            : "Pending Review",

        locked:
          manualApproval ===
          "Pending Approval",

        auto_rule:
          manualClass.reason,

        lob:
          selectedEmployee.lob || "",

        department:
          selectedEmployee.department || "",

        sub_department:
          selectedEmployee.sub_department || "",

        notes:
          newTime.notes || "",

        category:
          manualCategory,

        created_by:
          currentUser?.email || "",
      };

      console.log(
        "Manual item being saved:",
        item
      );

      const savedRows =
        await supabaseInsert(
          "time_logs",
          mapTimeEntryToSupabaseLog(
            item,
            selectedEmployee
          ),
          "Manual time log"
        );

      const savedRow =
        savedRows?.[0];

      if (!savedRow) {
        throw new Error(
          "Supabase did not return the saved manual time entry."
        );
      }

      const savedTimeEntry = {
        ...item,
        ...savedRow,

        supabase_id:
          savedRow.id,

        id:
          savedRow.app_log_id ||
          item.id ||
          savedRow.id,

        employee_id:
          savedRow.employee_id ||
          selectedEmployeeTimeLogId,

        employee_name:
          savedRow.employee_name ||
          item.employee_name,

        date:
          savedRow.date ||
          String(
            savedRow.clock_in ||
              savedRow.category_start ||
              item.date
          ).slice(0, 10),

        category:
          savedRow.category ||
          savedRow.status ||
          item.category,

        approved:
          savedRow.approval_status ||
          item.approved,

        payable_status:
          savedRow.payable_status ||
          item.payable_status,
      };

      await googleAddRow(
        "timeLogs",
        mapTimeToSheet(savedTimeEntry)
      );

      await queueDailyAttendanceEmail(
        selectedEmployee,
        [savedTimeEntry]
      );

      setTimeEntries((current) => {
        const withoutDuplicate =
          current.filter((entry) => {
            const sameSupabaseRow =
              savedTimeEntry.supabase_id &&
              String(
                entry.supabase_id ||
                  entry.id ||
                  ""
              ) ===
                String(
                  savedTimeEntry.supabase_id
                );

            // Application-generated TIME IDs are not unique; only UUID identifies a row.
            return !sameSupabaseRow;
          });

        return [
          savedTimeEntry,
          ...withoutDuplicate,
        ];
      });

      setFilters((current) => ({
        ...current,
        employee:
          selectedEmployee.full_name ||
          current.employee,
        startDate: employeeDate,
        endDate: employeeDate,
      }));

      setNewTime((current) => ({
        ...current,
        date: employeeDate,
        notes: "",
      }));

      return savedTimeEntry;
    }
  );
}

  async function saveRequest() {
  if (!requestEmployee) {
    showToast(
      "Select an employee",
      "Please select the employee before submitting the request.",
      "warning"
    );
    return null;
  }

  /*
    Capture the employee at the moment Submit is clicked.

    This prevents a filter/state refresh from changing
    the employee while the request is being saved.
  */
  const requestEmployeeRecord =
    requestEmployee;

  const employeeId =
    requestEmployeeRecord.id ||
    requestEmployeeRecord.employee_id ||
    "";

  if (!employeeId) {
    showToast(
      "Employee ID missing",
      "The selected employee does not have a valid employee ID.",
      "danger"
    );
    return null;
  }

  const key =
    `request-${employeeId}-` +
    `${newRequest.type}-` +
    `${newRequest.start_date}-` +
    `${newRequest.end_date}-` +
    `${newRequest.reason}`;

  return runProtectedAction(
    key,
    "Request submission",
    async () => {
      const duplicate = requests.some(
        (request) =>
          String(request.employee_id || "") ===
            String(employeeId) &&
          request.type === newRequest.type &&
          request.start_date ===
            newRequest.start_date &&
          request.end_date ===
            newRequest.end_date &&
          request.status === "Pending" &&
          String(
            request.reason || ""
          ).trim() ===
            String(
              newRequest.reason || ""
            ).trim()
      );

      if (duplicate) {
        showToast(
          "Duplicate request prevented",
          "A matching pending request already exists and was not submitted again.",
          "warning"
        );

        return "silent";
      }

      const item = {
        id: `REQ-${Date.now()
          .toString()
          .slice(-6)}`,

        employee_id: employeeId,

        employee_name:
          requestEmployeeRecord.full_name,

        manager:
          requestEmployeeRecord.supervisor ||
          requestEmployeeRecord.manager,

        status: "Pending",

        ...newRequest,

        hours:
          requestPreview.requestedHours,

        requested_days:
          requestPreview.requestedDays,

        current_balance:
          requestPreview.currentBalance,

        projected_balance:
          requestPreview.projectedBalance,
      };

      await supabaseInsert(
        "requests",
        mapRequestToSupabaseRequest(
          item,
          requestEmployeeRecord
        ),
        "Time-off request"
      );

      await googleAddRow(
        "requests",
        mapRequestToSheet(item)
      );

      await supabaseInsert(
        "email_queue",
        mapEmailToSupabaseQueue({
          recipient:
            requestEmployeeRecord.manager ||
            requestEmployeeRecord.supervisor ||
            "Manager",

          subject:
            `Pending ${item.type} request approval`,

          body:
            `${requestEmployeeRecord.full_name} submitted a ${item.type} request ` +
            `from ${formatDateOnly(item.start_date)} ` +
            `to ${formatDateOnly(item.end_date)}. ` +
            `Reason: ${item.reason || "N/A"}`,
        }),
        "Request approval email queue"
      );

      await googleAddRow(
        "emailQueue",
        {
          Email_ID: cleanId("EMAIL"),
          Event_Type:
            "Request Pending Approval",

          To_Email:
            requestEmployeeRecord.manager ||
            requestEmployeeRecord.supervisor ||
            "",

          Employee_Email:
            requestEmployeeRecord.email,

          Employee_Name:
            requestEmployeeRecord.full_name,

          Request_ID: item.id,

          Subject:
            `Pending ${item.type} request approval`,

          Status: "Pending Send",
          Created_At: new Date(),
        }
      );

      setRequests((current) => [
        item,
        ...current,
      ]);

      return item;
    }
  );
}

  function getApprovalRiskMessage(request) {
    const requestEmployeeId = String(
  request?.employee_id ||
  request?.Employee_ID ||
  ""
).trim();

const requestEmployeeEmail = normalizeEmail(
  request?.employee_email ||
  request?.email ||
  ""
);

const requestEmployeeName = normalizeNameKey(
  request?.employee_name ||
  request?.Employee_Name ||
  ""
);

const employee =
  employees.find((e) => {
    const employeeIds = [
      e?.id,
      e?.employee_id,
      e?.supabase_employee_id,
      e?.Employee_ID,
    ]
      .map((value) =>
        String(value || "").trim()
      )
      .filter(Boolean);

    return (
      (
        requestEmployeeId &&
        employeeIds.includes(
          requestEmployeeId
        )
      ) ||
      (
        requestEmployeeEmail &&
        normalizeEmail(e?.email) ===
          requestEmployeeEmail
      ) ||
      (
        requestEmployeeName &&
        normalizeNameKey(
          e?.full_name
        ) === requestEmployeeName
      )
    );
  }) || null;

if (!employee) {
  return `Employee profile could not be matched for ${request?.employee_name || "this request"}. Manager override is required before approving.`;
}

    const balance = getBalance(employee, request.type);

if (balance !== null && safeNumber(request.hours, 0) > safeNumber(balance, 0)) {
  return `${request.employee_name} is requesting ${request.hours} PTO day(s), but the available balance is ${balance} day(s). Manager override is required to continue.`;
}

    const rule = rules.find(
      (r) =>
        r.lob === employee.lob &&
        r.department === employee.department &&
        r.shift_start === employee.shift_start &&
        r.shift_end === employee.shift_end
    );

    if (!rule) return null;

    const usage = getRuleUsage(rule);
    const nextPto =
  usage.pto +
  (
    [
      "PTO",
      "PTO - Planned",
      "PTO - Unplanned",
    ].includes(request.type)
      ? 1
      : 0
  );

const nextVto =
  usage.vto +
  (
    [
      "VTO",
      "VTO - Planned",
      "VTO - Unplanned",
    ].includes(request.type)
      ? 1
      : 0
  );
    const nextSick = usage.sick + (request.type === "Sick Leave" ? 1 : 0);
    const nextAvailable = usage.scheduled - (nextPto + nextVto + nextSick);

    const exceedsRule =
      nextPto > safeNumber(rule.max_pto_out, 0) ||
      nextVto > safeNumber(rule.max_vto_out, 0) ||
      nextSick > safeNumber(rule.max_sick_out, 0) ||
      nextAvailable < safeNumber(rule.min_staff_required, 0);

    if (!exceedsRule) return null;

    return `Approving this ${request.type} may exceed the staffing rule for ${employee.lob} / ${employee.department}. Current after approval: PTO ${nextPto}/${rule.max_pto_out}, VTO ${nextVto}/${rule.max_vto_out}, Sick ${nextSick}/${rule.max_sick_out}, Available ${nextAvailable}, Minimum required ${rule.min_staff_required}. Manager override is required.`;
  }

  async function setRequestStatus(id, status) {
    if (isAgentOnly) return;

    const request = requests.find((r) => r.id === id);
    if (!request) return;

    if (status === "Approved") {
      const riskMessage = getApprovalRiskMessage(request);
      if (riskMessage) {
        const approvedOverride = await requestManagerOverride(riskMessage);
        if (!approvedOverride) {
          showToast("Approval cancelled", "The request was not approved because the override was cancelled.", "warning");
          return;
        }
      }
    }

    const key = `request-approval-${id}-${status}`;
    if (request.status === status) {
      showToast("Duplicate approval prevented", `This request is already marked as ${status}.`, "warning");
      return;
    }

    return runProtectedAction(key, `Request ${status}`, async () => {
      const latestRequest = requests.find((r) => r.id === id) || request;
      let updatedEmployees = employees;
      let updatedEmployee = employees.find((e) => e.id === latestRequest.employee_id);

      if (status === "Approved") {
  const requestedDays = requestDaysValue(latestRequest);

  updatedEmployees = employees.map((employee) => {
    if (
      String(employee.id || employee.employee_id || "") !==
      String(latestRequest.employee_id || "")
    ) {
      return employee;
    }

    /*
      PTO uses entitlement, taken, and available days.
    */
    if (
  [
    "PTO",
    "PTO - Planned",
    "PTO - Unplanned",
  ].includes(latestRequest.type)
) {
  const currentAvailable = safeNumber(
    employee.pto_balance_days ??
    employee.available_days ??
    employee.current_available_days,
    0
  );

  const currentTaken = safeNumber(
    employee.vacation_taken_days ??
    employee.vacation_taken,
    0
  );

  const nextTaken = currentTaken + requestedDays;

  const nextAvailable = Math.max(
    0,
    currentAvailable - requestedDays
  );

  return {
    ...employee,
    vacation_taken_days: nextTaken,
    vacation_taken: nextTaken,
    available_days: nextAvailable,
    current_available_days: nextAvailable,
    pto_balance_days: nextAvailable,
    pto_balance: nextAvailable * 8,
  };
}

    /*
      Sick Leave and VTO continue deducting
      their corresponding day balances.
    */
    const field =
      balanceFieldDays(latestRequest.type);

    if (!field) {
      return employee;
    }

    const nextBalance = Math.max(
      0,
      safeNumber(employee[field], 0) -
        requestedDays
    );

    const hoursField =
  latestRequest.type === "Sick Leave"
    ? "sick_balance"
    : [
        "VTO",
        "VTO - Planned",
        "VTO - Unplanned",
      ].includes(latestRequest.type)
    ? "vto_balance"
    : null;

    return {
      ...employee,
      [field]: nextBalance,
      ...(hoursField
        ? {
            [hoursField]:
              nextBalance * 8,
          }
        : {}),
    };
  });

  updatedEmployee =
    updatedEmployees.find(
      (employee) =>
        String(
          employee.id ||
            employee.employee_id ||
            ""
        ) ===
        String(
          latestRequest.employee_id ||
            ""
        )
    ) || updatedEmployee;

    const balanceUpdatePayload = {};

  if (
  [
    "PTO",
    "PTO - Planned",
    "PTO - Unplanned",
  ].includes(latestRequest.type)
) {
  const nextTaken = Number(
    updatedEmployee.vacation_taken_days ??
    updatedEmployee.vacation_taken ??
    0
  );

  const nextAvailable = Number(
    updatedEmployee.pto_balance_days ??
    updatedEmployee.available_days ??
    0
  );

  balanceUpdatePayload.vacation_taken = nextTaken;
  balanceUpdatePayload.available_days = nextAvailable;
  balanceUpdatePayload.current_available_days = nextAvailable;
  balanceUpdatePayload.pto_balance_days = nextAvailable;
}

  if (latestRequest.type === "Sick Leave") {
    balanceUpdatePayload.sick_balance_days = Number(
      updatedEmployee.sick_balance_days ??
      updatedEmployee.sick_balance ??
      0
    );
  }

  if (
  [
    "VTO",
    "VTO - Planned",
    "VTO - Unplanned",
  ].includes(latestRequest.type)
) {
  balanceUpdatePayload.vto_balance_days = Number(
    updatedEmployee.vto_balance_days ??
    updatedEmployee.vto_balance ??
    0
  );
}

  if (
  supabase &&
  Object.keys(balanceUpdatePayload).length
) {
    const { error: balanceUpdateError } = await supabase
      .from("employee_balances")
      .update(balanceUpdatePayload)
      .eq("employee_id", String(latestRequest.employee_id));

    if (balanceUpdateError) {
      throw new Error(
        `Balance update failed: ${balanceUpdateError.message}`
      );
    }
  }

  if (updatedEmployee) {
    void googleUpdateRow(
      "employees",
      "Employee_ID",
      latestRequest.employee_id,
      mapEmployeeToSheet(updatedEmployee)
    );
  }

        if (latestRequest.type === "Schedule Override" && updatedEmployee) {
          updatedEmployees = updatedEmployees.map((employee) =>
            employee.id === latestRequest.employee_id
              ? {
                  ...employee,
                  off_day_approved: true,
                  schedule_exception_date: latestRequest.start_date || today,
                  schedule_exception_reason: latestRequest.reason || "Approved schedule override",
                }
              : employee
          );
          updatedEmployee = updatedEmployees.find((employee) => employee.id === latestRequest.employee_id);
          if (updatedEmployee) {
            void googleUpdateRow("employees", "Employee_ID", latestRequest.employee_id, mapEmployeeToSheet(updatedEmployee));
          }
          showToast(
            "Schedule exception approved",
            `${latestRequest.employee_name} can now log in outside the standard schedule for ${formatDateOnly(latestRequest.start_date || today)} only.`,
            "success"
          );
        }

        if (latestRequest.type === "Schedule Change" && updatedEmployee) {
          const schedulePayload = getScheduleChangePayload(latestRequest);

          if (Object.keys(schedulePayload).length) {
            updatedEmployees = updatedEmployees.map((employee) => {
              if (employee.id !== latestRequest.employee_id) return employee;
              const next = { ...employee, ...schedulePayload };
              next.break_minutes = minutesBetween(next.break_start, next.break_end) + minutesBetween(next.second_break_start, next.second_break_end);
              next.lunch_minutes = minutesBetween(next.lunch_start, next.lunch_end);
              return next;
            });

            updatedEmployee = updatedEmployees.find((employee) => employee.id === latestRequest.employee_id);

            if (updatedEmployee) {
  void googleUpdateRow(
    "employees",
    "Employee_ID",
    latestRequest.employee_id,
    mapEmployeeToSheet(updatedEmployee)
  );
}
          }
        }
      }

      const updatedRequest = {
        ...latestRequest,
        status,
        manager: currentUser.email,
        projected_balance:
          status === "Approved" && updatedEmployee && balanceField(latestRequest.type)
            ? updatedEmployee[balanceField(latestRequest.type)]
            : latestRequest.projected_balance,
      };

      await updateSupabaseRequestDecision(
        { ...latestRequest, employee_email: updatedEmployee?.email || latestRequest.employee_email || "" },
        status,
        currentUser.email,
        `Manager decision recorded for ${latestRequest.type}`
      );

      await supabaseInsert(
        "approvals",
        mapApprovalToSupabaseApproval({
          request: { ...latestRequest, employee_email: updatedEmployee?.email || latestRequest.employee_email || "" },
          approverEmail: currentUser.email,
          status,
          notes: `${latestRequest.type} request ${status} for ${latestRequest.employee_name}. App request ID: ${latestRequest.id}`,
        }),
        "Approval decision"
      );

            await logUserAction({
        actionType:
          status === "Approved"
            ? "Request Approved"
            : "Request Denied",

        actionCategory:
          "Manager Approval",

        employeeId:
          latestRequest.employee_id,

        employeeName:
          latestRequest.employee_name,

        targetTable:
          "requests",

        targetRecordId:
          latestRequest.id,

        recordsAffected: 1,

        metadata: {
          requestType:
            latestRequest.type,

          decision:
            status,

          approverEmail:
            currentUser?.email || "",

          startDate:
            formatDateOnly(
              latestRequest.start_date
            ),

          endDate:
            formatDateOnly(
              latestRequest.end_date
            ),
        },
      });

      void googleUpdateRow("requests", "Request_ID", id, mapRequestToSheet(updatedRequest));
      await supabaseInsert(
        "email_queue",
        mapEmailToSupabaseQueue({
          recipient: updatedEmployee?.email || "",
          subject: `${latestRequest.type} request ${status}`,
          body: `Your ${latestRequest.type} request from ${formatDateOnly(latestRequest.start_date)} to ${formatDateOnly(latestRequest.end_date)} was ${status}.`,
        }),
        "Request decision email queue"
      );

      await googleAddRow("emailQueue", { Email_ID: cleanId("EMAIL"), Event_Type: `Request ${status}`, To_Email: updatedEmployee?.email || "", Employee_Email: updatedEmployee?.email || "", Employee_Name: latestRequest.employee_name, Request_ID: latestRequest.id, Subject: `${latestRequest.type} request ${status}`, Status: "Pending Send", Created_At: new Date() });

      await googleAddRow(
        "approvals",
        mapApprovalToSheet({
          id: cleanId("APPROVAL"),
          employee_id: latestRequest.employee_id,
          employee_name: latestRequest.employee_name,
          approval_type: "Time Off / Request",
          related_record_id: latestRequest.id,
          request_type: latestRequest.type,
          decision: status,
          previous_status: latestRequest.status,
          new_status: status,
          approved_by: currentUser.email,
          approved_date: new Date(),
          hours: latestRequest.hours,
          current_balance: latestRequest.current_balance,
          projected_balance: updatedRequest.projected_balance,
          notes: `Manager decision recorded for ${latestRequest.type}`,
        })
      );

      setEmployees(updatedEmployees);
      setRequests((current) => current.map((r) => (r.id === id ? updatedRequest : r)));
    });
  }

  async function cancelApprovedRequest(request) {
  if (!request) return;

  const requestAppId = String(
    request.app_request_id ||
    request.id ||
    ""
  );

  const employee =
    employees.find(
      (e) =>
        String(e.id || e.employee_id || "") ===
        String(request.employee_id || "")
    ) ||
    employees.find(
      (e) =>
        normalizeNameKey(e.full_name) ===
        normalizeNameKey(request.employee_name)
    );

  if (!employee) {
    showToast(
      "Unable to cancel",
      "Employee profile could not be matched.",
      "danger"
    );
    return;
  }

  const requestDays = requestDaysValue(request);

  if (!requestDays || requestDays <= 0) {
    showToast(
      "Unable to cancel",
      "The approved request does not contain a valid day amount.",
      "danger"
    );
    return;
  }

  const isPtoRequest = [
  "PTO",
  "PTO - Planned",
  "PTO - Unplanned",
].includes(request.type);

const isVtoRequest = [
  "VTO",
  "VTO - Planned",
  "VTO - Unplanned",
].includes(request.type);

const isSickRequest =
  request.type === "Sick Leave";

if (isPtoRequest) {
  const currentTaken = safeNumber(
    employee.vacation_taken_days ??
      employee.vacation_taken ??
      0
  );

  const currentAvailable = safeNumber(
    employee.pto_balance_days ??
      employee.available_days ??
      0
  );

  const restoredTaken = Math.max(
    0,
    currentTaken - requestDays
  );

  const restoredAvailable =
    currentAvailable + requestDays;

  const { error: balanceUpdateError } =
    await supabase
      .from("employee_balances")
      .update({
        vacation_taken: restoredTaken,
        available_days: restoredAvailable,
        current_available_days: restoredAvailable,
        pto_balance_days: restoredAvailable,
      })
      .eq(
        "employee_id",
        String(request.employee_id)
      );

  if (balanceUpdateError) {
    throw new Error(
      `Balance restoration failed: ${balanceUpdateError.message}`
    );
  }
}

if (isVtoRequest) {
  const restoredVto =
    safeNumber(
      employee.vto_balance_days ??
        safeNumber(employee.vto_balance, 0) / 8,
      0
    ) + requestDays;

  const { error: balanceUpdateError } =
    await supabase
      .from("employee_balances")
      .update({
        vto_balance_days: restoredVto,
      })
      .eq(
        "employee_id",
        String(request.employee_id)
      );

  if (balanceUpdateError) {
    throw new Error(
      `VTO balance restoration failed: ${balanceUpdateError.message}`
    );
  }
}

if (isSickRequest) {
  const restoredSick =
    safeNumber(
      employee.sick_balance_days ??
        safeNumber(employee.sick_balance, 0) / 8,
      0
    ) + requestDays;

  const { error: balanceUpdateError } =
    await supabase
      .from("employee_balances")
      .update({
        sick_balance_days: restoredSick,
      })
      .eq(
        "employee_id",
        String(request.employee_id)
      );

  if (balanceUpdateError) {
    throw new Error(
      `Sick balance restoration failed: ${balanceUpdateError.message}`
    );
  }
}

const { error: requestUpdateError } =
  await supabase
    .from("requests")
    .update({
      status: "Cancelled",
    })
    .eq("app_request_id", requestAppId);

if (requestUpdateError) {
  throw new Error(
    `Request cancellation failed: ${requestUpdateError.message}`
  );
}
  setRequests((current) =>
    current.map((item) =>
      String(item.id) === String(request.id)
        ? {
            ...item,
            status: "Cancelled",
          }
        : item
    )
  );

  setEmployees((current) =>
    current.map((item) => {
      const sameEmployee =
        String(item.id || item.employee_id || "") ===
        String(request.employee_id || "");

      if (!sameEmployee) return item;

      if (isPtoRequest) {
  const restoredTaken = Math.max(
    0,
    safeNumber(
      item.vacation_taken_days ??
        item.vacation_taken ??
        0
    ) - requestDays
  );

  const restoredAvailable =
    safeNumber(
      item.pto_balance_days ??
        item.available_days ??
        0
    ) + requestDays;

  return {
    ...item,
    vacation_taken_days: restoredTaken,
    vacation_taken: restoredTaken,
    available_days: restoredAvailable,
    current_available_days: restoredAvailable,
    pto_balance_days: restoredAvailable,
    pto_balance: restoredAvailable * 8,
  };
}

if (isVtoRequest) {
  const restoredVto =
    safeNumber(
      item.vto_balance_days ??
        safeNumber(item.vto_balance, 0) / 8,
      0
    ) + requestDays;

  return {
    ...item,
    vto_balance_days: restoredVto,
    vto_balance: restoredVto * 8,
  };
}

if (isSickRequest) {
  const restoredSick =
    safeNumber(
      item.sick_balance_days ??
        safeNumber(item.sick_balance, 0) / 8,
      0
    ) + requestDays;

  return {
    ...item,
    sick_balance_days: restoredSick,
    sick_balance: restoredSick * 8,
  };
}

return item;
    })
  );

  showToast(
    "Request cancelled",
    `${request.employee_name}'s ${request.type} request was cancelled and the balance was restored.`,
    "success"
  );
}

  async function setTimeStatus(id, approved) {
    if (isAgentOnly) return;

    const timeEntry = timeEntries.find((t) => t.id === id);
    if (!timeEntry) return;

    const key = `time-approval-${id}-${approved}`;
    if (timeEntry.approved === approved) {
      showToast("Duplicate approval prevented", `This time entry is already marked as ${approved}.`, "warning");
      return;
    }

    return runProtectedAction(key, `Time entry ${approved}`, async () => {
      const fullSaveStartedAt = performance.now();
      const latestTimeEntry = timeEntries.find((t) => t.id === id) || timeEntry;
      const updatedTimeEntry = {
        ...latestTimeEntry,
        approved,
        approved_by: currentUser.email,
        payable_status: approved === "Approved" ? "Approved Payable" : approved === "Denied" ? "Denied / Not Payable" : latestTimeEntry.payable_status,
        locked: false,
      };

      if (!supabase) throw new Error("Supabase is required to save time-log approvals.");
      const approvalUpdate = {
        approved,
        approval_status: approved,
        payable_status: updatedTimeEntry.payable_status,
        approved_by: currentUser.email,
        approved_at: approved === "Approved" ? new Date().toISOString() : null,
        edited_by: currentUser.email,
        edited_at: new Date().toISOString(),
      };
      let query = supabase.from("time_logs").update(approvalUpdate);
      if (latestTimeEntry.supabase_id) {
        query = query.eq("id", latestTimeEntry.supabase_id);
      } else if (latestTimeEntry.app_log_id) {
        query = query.eq("app_log_id", latestTimeEntry.app_log_id);
      } else {
        query = query.eq("id", latestTimeEntry.id);
      }
      const databaseSaveStartedAt = performance.now();
      const { data: persistedApproval, error: approvalError } = await query.select("id,approval_status,approved,payable_status");
      if (approvalError) throw approvalError;
      if (persistedApproval?.length !== 1 || persistedApproval[0].approval_status !== approved) {
        throw new Error("Time-log approval was not confirmed in Supabase. No success was recorded.");
      }
      recordFrontendTiming("manager_approval_supabase_confirm", performance.now() - databaseSaveStartedAt);

      await googleUpdateRow("timeLogs", "Log_ID", id, mapTimeToSheet(updatedTimeEntry));

      await googleAddRow(
        "approvals",
        mapApprovalToSheet({
          id: cleanId("APPROVAL"),
          employee_id: latestTimeEntry.employee_id,
          employee_name: latestTimeEntry.employee_name,
          approval_type: "Time Log / Overtime / Disposition",
          related_record_id: latestTimeEntry.id,
          request_type: latestTimeEntry.category,
          decision: approved,
          previous_status: latestTimeEntry.approved,
          new_status: approved,
          approved_by: currentUser.email,
          approved_date: new Date(),
          hours: (minutesBetween(latestTimeEntry.category_start, latestTimeEntry.category_end) / 60).toFixed(2),
          notes: `Manager decision recorded for ${latestTimeEntry.category}`,
        })
      );
      await logUserAction({
        actionType:
          approved === "Approved"
            ? "Time Log Approved"
            : approved === "Denied"
            ? "Time Log Denied"
            : "Time Log Status Changed",

        actionCategory:
          "Manager Approval",

        employeeId:
          latestTimeEntry.employee_id,

        employeeName:
          latestTimeEntry.employee_name,

        targetTable:
          "time_logs",

        targetRecordId:
          latestTimeEntry.app_log_id ||
          latestTimeEntry.supabase_id ||
          latestTimeEntry.id ||
          id,

        recordsAffected: 1,

        metadata: {
          decision:
            approved,

          previousStatus:
            latestTimeEntry.approved || "",

          payableStatus:
            updatedTimeEntry.payable_status || "",

          category:
            latestTimeEntry.category ||
            latestTimeEntry.status ||
            "",

          approverEmail:
            currentUser?.email || "",

          editorEmail:
            currentUser?.email || "",
        },
      });
      setTimeEntries((current) => current.map((t) => (t.id === id ? updatedTimeEntry : t)));
      recordFrontendTiming("manager_approval_complete", performance.now() - fullSaveStartedAt);
    });
  }

  function toggleTimeLogSelection(id) {
  setSelectedTimeLogIds((current) =>
    current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]
  );
}

function selectAllFilteredTimeLogs() {
  const ids = displayedTimeLogs
    .map(
      (entry) =>
        entry.supabase_id || entry.id
    )
    .filter(Boolean);

  setSelectedTimeLogIds(ids);
}

function clearSelectedTimeLogs() {
  setSelectedTimeLogIds([]);
}

async function bulkApproveSelectedTimeLogs() {
  if (!selectedTimeLogIds.length) {
    showToast("No rows selected", "Please select at least one time log.", "warning");
    return;
  }

  return runProtectedAction(
    "bulk-approve-time-logs",
    "Bulk time log approval",
    async () => {
      if (!supabase) {
        throw new Error("Supabase is unavailable. No bulk approval was attempted.");
      }

      const selectedEntries = timeEntries.filter((entry) => {
        const selectionId = entry.supabase_id || entry.id;
        return selectedTimeLogIds.includes(selectionId);
      });

      if (!selectedEntries.length) {
        throw new Error("The selected time logs could not be matched to loaded records.");
      }

      // app_log_id is NOT unique in production. Never update by this field:
      // it can approve records that the manager did not select.
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const ids = [...new Set(selectedEntries.map((entry) =>
        String(entry.supabase_id || (uuidPattern.test(String(entry.id || "")) ? entry.id : "")).trim()
      ))];

      if (ids.some((id) => !uuidPattern.test(id)) || ids.length !== selectedEntries.length) {
        throw new Error(
          "Some selected rows do not have unique Supabase record IDs. Refresh Live Data and select again; no bulk approval was attempted."
        );
      }

      const approvedAt = new Date().toISOString();
      const updates = {
        approved: "Approved",
        approval_status: "Approved",
        payable_status: "Approved Payable",
        approved_by: currentUser.email,
        approved_at: approvedAt,
        edited_by: currentUser.email,
        edited_at: approvedAt,
      };

      // Smaller batches avoid oversized URL queries and allow precise reconciliation.
      const chunkSize = 40;
      const confirmedIds = new Set();
      const failures = [];

      for (let offset = 0; offset < ids.length; offset += chunkSize) {
        const batchIds = ids.slice(offset, offset + chunkSize);
        const { data, error } = await supabase
          .from("time_logs")
          .update(updates)
          .in("id", batchIds)
          .select("id,approved,approval_status,payable_status,approved_by,approved_at");

        if (error) {
          failures.push(`Batch ${Math.floor(offset / chunkSize) + 1}: ${error.message}`);
          continue;
        }

        const returned = new Set((data || [])
          .filter((row) =>
            row.approved === "Approved" &&
            row.approval_status === "Approved" &&
            row.payable_status === "Approved Payable" &&
            row.approved_by === currentUser.email
          )
          .map((row) => String(row.id)));

        // Read back each batch: only database-confirmed IDs count as saved.
        const { data: verified, error: verifyError } = await supabase
          .from("time_logs")
          .select("id,approved,approval_status,payable_status,approved_by,approved_at")
          .in("id", batchIds);

        if (verifyError) {
          failures.push(`Verification batch ${Math.floor(offset / chunkSize) + 1}: ${verifyError.message}`);
          continue;
        }

        (verified || []).forEach((row) => {
          if (
            returned.has(String(row.id)) &&
            row.approved === "Approved" &&
            row.approval_status === "Approved" &&
            row.payable_status === "Approved Payable" &&
            row.approved_by === currentUser.email &&
            row.approved_at && Number.isFinite(Date.parse(row.approved_at)) && Math.abs(Date.parse(row.approved_at) - Date.parse(approvedAt)) < 1000
          ) confirmedIds.add(String(row.id));
        });
      }

      // Keep unconfirmed rows selected for safe retry; do not overwrite local state
      // for records the database did not confirm.
      setTimeEntries((current) => current.map((entry) =>
        confirmedIds.has(String(entry.supabase_id || entry.id))
          ? { ...entry, ...updates }
          : entry
      ));
      setSelectedTimeLogIds(selectedEntries
        .filter((entry) => !confirmedIds.has(String(entry.supabase_id || entry.id)))
        .map((entry) => entry.supabase_id || entry.id));

      if (confirmedIds.size) {
        await logUserAction({
          actionType: "Bulk Time Logs Approved",
          actionCategory: "Manager Approval",
          targetTable: "time_logs",
          targetRecordId: null,
          recordsAffected: confirmedIds.size,
          metadata: {
            approverEmail: currentUser?.email || "",
            recordsAffected: confirmedIds.size,
            requestedCount: ids.length,
            failedCount: ids.length - confirmedIds.size,
            approvalStatus: "Approved",
            payableStatus: "Approved Payable",
            approvedAt,
          },
        });
      }

      if (confirmedIds.size !== ids.length || failures.length) {
        throw new Error(
          `Bulk approval partially completed: ${confirmedIds.size} of ${ids.length} unique records verified. ${ids.length - confirmedIds.size} remain unconfirmed. ${failures.join("; ")} Refresh Live Data before retrying.`
        );
      }

      showToast(
        "Bulk approval completed",
        `${confirmedIds.size} unique time logs were approved and verified in Supabase.`,
        "success"
      );
    }
  );
}

  function editTimeEntryLocal(id, field, value) {
  setTimeEntries((current) =>
    current.map((entry) => {
      const matchesEntry =
        String(entry.id || "") === String(id) ||
        String(entry.app_log_id || "") === String(id) ||
        String(entry.supabase_id || "") === String(id);

      return matchesEntry
        ? { ...entry, [field]: value }
        : entry;
    })
  );
}

  async function saveEditedTimeEntry(id) {
  if (
    !canEditTimeLogs(
      currentUser?.access_level ||
        currentUser?.role ||
        "Employee"
    )
  ) {
    showToast(
      "Access denied",
      "Only TLs, Managers, Reporting, HR, Payroll, and Admin users can save time log corrections.",
      "danger"
    );

    return null;
  }

  const timeEntry = timeEntries.find(
    (entry) =>
      String(entry.id || "") === String(id) ||
      String(entry.app_log_id || "") === String(id) ||
      String(entry.supabase_id || "") === String(id)
  );

  if (!timeEntry) {
    showToast(
      "Time entry not found",
      "The selected time log could not be found.",
      "danger"
    );

    return null;
  }

  const employee =
  employees.find((item) => {
    const employeeIds = [
      item.id,
      item.employee_id,
      item.supabase_employee_id,
    ]
      .map((value) =>
        String(value || "").trim()
      )
      .filter(Boolean);

    return employeeIds.includes(
      String(
        timeEntry.employee_id || ""
      ).trim()
    );
  }) || {};

  const employeeTimeZone =
    getEmployeeTimeZone(employee);

  const correctedDate =
    formatDateOnly(timeEntry.date) ||
    getEmployeeDateKey(employee);

  const correctedStart =
  formatLogTimeForInput(
    timeEntry.category_start ||
      timeEntry.clock_in,
    timeEntry,
    employees
  );

const correctedEnd =
  timeEntry.category_end ||
  timeEntry.clock_out
    ? formatLogTimeForInput(
        timeEntry.category_end ||
          timeEntry.clock_out,
        timeEntry,
        employees
      )
    : null;

  if (
    !correctedStart ||
    correctedStart === "Not Available"
  ) {
    showToast(
      "Invalid start time",
      "Enter a valid start time before saving.",
      "warning"
    );

    return null;
  }

  const startMinutes =
    timeToMinutes(correctedStart);

  const endMinutes =
    correctedEnd
      ? timeToMinutes(correctedEnd)
      : null;

  let endDate = correctedDate;

  /*
    If the ending time is earlier than the starting
    time, treat the log as crossing midnight.
  */
  if (
    endMinutes !== null &&
    startMinutes !== null &&
    endMinutes < startMinutes
  ) {
    const nextDate =
      new Date(`${correctedDate}T12:00:00`);

    nextDate.setDate(
      nextDate.getDate() + 1
    );

    endDate =
      getLocalDateKey(nextDate);
  }

  const correctedClockIn =
    localDateTimeToUtcIso(
      correctedDate,
      correctedStart,
      employeeTimeZone
    );

  const correctedClockOut =
    correctedEnd
      ? localDateTimeToUtcIso(
          endDate,
          correctedEnd,
          employeeTimeZone
        )
      : null;

  const durationMinutes =
    correctedClockOut
      ? Math.max(
          0,
          Math.round(
            (
              new Date(
                correctedClockOut
              ).getTime() -
              new Date(
                correctedClockIn
              ).getTime()
            ) / 60000
          )
        )
      : 0;

  const key =
    `time-log-edit-${id}-` +
    `${correctedDate}-` +
    `${correctedStart}-` +
    `${correctedEnd || "open"}`;

  return runProtectedAction(
    key,
    "Time log correction",
    async () => {
      const updatePayload = {
        date: correctedDate,
        clock_in:
          correctedClockIn,

        clock_out:
          correctedClockOut,

        category_start:
          correctedClockIn,

        category_end:
          correctedClockOut,

        break_start:
    timeEntry.category === "Break"
      ? correctedClockIn
      : null,

break_end:
    timeEntry.category === "Break"
      ? correctedClockOut
      : null,  

        duration_minutes:
          durationMinutes,

        category:
  timeEntry.category ||
  timeEntry.status ||
  "Working",

status:
  timeEntry.category ||
  timeEntry.status ||
  "Working",

        approval_status:
          timeEntry.approved ||
          timeEntry.approval_status ||
          "Pending",
        approved:
          timeEntry.approved ||
          timeEntry.approval_status ||
          "Pending",

        payable_status:
          timeEntry.payable_status ||
          "",

        notes:
          timeEntry.notes || "",

        edited_by:
          currentUser.email,

        edited_at:
          new Date().toISOString(),

        // Keep the existing approver when correcting time without changing approval.
        approved_by: timeEntry.approved === "Approved" && timeEntry.approved_by
          ? timeEntry.approved_by : currentUser.email,
        approved_at: (timeEntry.approved || timeEntry.approval_status) === "Approved"
          ? (timeEntry.approved_at || new Date().toISOString()) : null,
      };

      let savedRow = null;

      if (supabase) {
        let updateQuery =
          supabase
            .from("time_logs")
            .update(updatePayload);

        /*
          Prefer the actual Supabase primary key.
          Fall back to app_log_id for older rows.
        */
        if (
          timeEntry.supabase_id ||
          (
            timeEntry.id &&
            timeEntry.id !==
              timeEntry.app_log_id
          )
        ) {
          updateQuery =
            updateQuery.eq(
              "id",
              timeEntry.supabase_id ||
                timeEntry.id
            );
        } else {
          updateQuery =
            updateQuery.eq(
              "app_log_id",
              String(
                timeEntry.app_log_id ||
                  timeEntry.id ||
                  id
              )
            );
        }

        const {
          data,
          error,
        } =
          await updateQuery.select();

        if (error) {
          console.error(
            "Supabase time-log update error:",
            error
          );

          throw new Error(
            error.message
          );
        }

        if (!data?.length) {
          throw new Error(
            "Supabase did not return an updated time-log row."
          );
        }

        savedRow = data[0];
      }

      const updatedFrontendRow =
        savedRow
          ? {
              ...timeEntry,
              ...savedRow,

              supabase_id:
                savedRow.id,

              id:
                savedRow.app_log_id ||
                timeEntry.id ||
                savedRow.id,

              app_log_id:
                savedRow.app_log_id ||
                timeEntry.app_log_id ||
                timeEntry.id,

              date:
                correctedDate,

              category:
                savedRow.category ||
                savedRow.status ||
                timeEntry.category,

              approved:
                savedRow.approval_status ||
                timeEntry.approved,

              /*
                Keep the table inputs in employee-local
                HH:mm after Supabase returns UTC.
              */
              category_start:
                formatLogTimeForInput(
                  savedRow.category_start ||
                    savedRow.clock_in,
                  {
                    ...timeEntry,
                    employee_id:
                      timeEntry.employee_id,
                  },
                  employees
                ),

              category_end:
                savedRow.category_end ||
                savedRow.clock_out
                  ? formatLogTimeForInput(
                      savedRow.category_end ||
                        savedRow.clock_out,
                      {
                        ...timeEntry,
                        employee_id:
                          timeEntry.employee_id,
                      },
                      employees
                    )
                  : "",

              clock_in:
                savedRow.clock_in,

              clock_out:
                savedRow.clock_out,

              duration_minutes:
                savedRow.duration_minutes ??
                durationMinutes,
            }
          : {
              ...timeEntry,

              date:
                correctedDate,

              category_start:
                correctedStart,

              category_end:
                correctedEnd || "",

              clock_in:
                correctedClockIn,

              clock_out:
                correctedClockOut,

              duration_minutes:
                durationMinutes,

              edited_by:
                currentUser.email,

              edited_at:
                new Date().toISOString(),
            };

      /*
        Replace the complete browser row with the
        exact row returned by Supabase.
      */
      setTimeEntries((current) =>
        current.map((entry) => {
          const sameRow =
            String(
              entry.supabase_id ||
                ""
            ) ===
              String(
                savedRow?.id ||
                  timeEntry.supabase_id ||
                  ""
              ) ||
            String(
              entry.app_log_id ||
                entry.id ||
                ""
            ) ===
              String(
                timeEntry.app_log_id ||
                  timeEntry.id ||
                  id
              );

          return sameRow
            ? updatedFrontendRow
            : entry;
        })
      );

            await logUserAction({
        actionType:
          "Time Log Corrected",

        actionCategory:
          "Manager Edit",

        employeeId:
          timeEntry.employee_id,

        employeeName:
          timeEntry.employee_name,

        targetTable:
          "time_logs",

        targetRecordId:
          savedRow?.id ||
          timeEntry.supabase_id ||
          timeEntry.app_log_id ||
          timeEntry.id ||
          id,

        recordsAffected: 1,

        metadata: {
          editorEmail:
            currentUser?.email || "",

          appLogId:
            timeEntry.app_log_id ||
            timeEntry.id ||
            "",

          date:
            correctedDate,

          category:
            timeEntry.category ||
            timeEntry.status ||
            "Working",

          correctedStart:
            correctedStart,

          correctedEnd:
            correctedEnd || null,

          durationMinutes:
            durationMinutes,

          approvalStatus:
            updatePayload.approval_status ||
            "",

          payableStatus:
            updatePayload.payable_status ||
            "",
        },
      });

      try {
        await googleAddRow(
          "approvals",
          mapApprovalToSheet({
            id:
              cleanId("TIMEEDIT"),

            employee_id:
              timeEntry.employee_id,

            employee_name:
              timeEntry.employee_name,

            approval_type:
              "Time Log Manual Correction",

            related_record_id:
              timeEntry.app_log_id ||
              timeEntry.id,

            request_type:
              timeEntry.category,

            decision:
              "Corrected",

            previous_status:
              timeEntry.approved ||
              "Pending Review",

            new_status:
              updatedFrontendRow.approved ||
              "Pending Review",

            approved_by:
              currentUser.email,

            approved_date:
              new Date(),

            hours:
              (
                durationMinutes / 60
              ).toFixed(2),

            notes:
              timeEntry.notes ||
              "Manager/TL time log correction saved from Time tab.",
          })
        );
      } catch (error) {
        console.warn(
          "Approval audit log skipped:",
          error
        );
      }

      showToast(
        "Time log saved",
        `The corrected time and ${durationMinutes}-minute duration were saved to Supabase and updated on screen.`,
        "success"
      );
    }
  );
}

  function importEmployees(event) {
    if (isAgentOnly) return;
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      const text = String(e.target?.result || "");
      const [headerLine, ...rows] = text.split(/\r?\n/).filter(Boolean);
      const headers = headerLine.split(",").map((h) => h.trim());
      const imported = rows.map((row, index) => {
        const values = row.split(",").map((v) => v.trim());
        const r = Object.fromEntries(headers.map((h, i) => [h, values[i] || ""]));
        return {
          id: r.Employee_ID || `IMP-${Date.now()}-${index}`,
          full_name: r.Full_Name || r.full_name || "Unnamed Employee",
          email: r.Email || r.email || "",
          country: r.Country || "Costa Rica",
          department: r.Department || "Operations",
          lob: r.LOB || r.lob || "GoDay",
          role: r.Role || "Agent",
          access_level: r.Access_Level || "Employee",
          supervisor: r.Supervisor || "",
          manager: r.Manager || "",
          hire_date: r.Hire_Date || "",
          birthday: r.Birthday || "",
          employment_status: r.Employment_Status || "Active",
          employment_type: r.Employment_Type || "Full-Time",
          shift_start: r.Scheduled_Shift_Start || "08:00",
          shift_end: r.Scheduled_Shift_End || "17:00",
          break_start: r.Break_Start || "10:00",
          break_end: r.Break_End || "10:15",
          lunch_start: r.Lunch_Start || "12:00",
          lunch_end: r.Lunch_End || "13:00",
          second_break_start: r.Second_Break_Start || "15:00",
          second_break_end: r.Second_Break_End || "15:15",
          lunch_minutes: safeNumber(r.Lunch_Minutes, 60),
          break_minutes: safeNumber(r.Break_Minutes, 60),
          pto_balance: safeNumber(r.PTO_Balance, 0),
          sick_balance: safeNumber(r.Sick_Balance, 0),
          vto_balance: safeNumber(r.VTO_Balance, 0),
        };
      });
      if (supabase && imported.length) await supabase.from("employees").upsert(imported);
      setEmployees([...imported, ...employees]);
    };
    reader.readAsText(file);
  }

  function exportTimeCsv() {
  const headers = ["employee_name", "date", "lob", "department", "log_status", "category_start", "category_end", "duration_minutes", "approved", "notes"];

  const rows = filteredTime.map((t) => ({
    employee_name: t.employee_name || "",
    date: t.date || "",
    lob: t.lob || "",
    department: t.department || "",
    log_status: t.category || t.status || t.disposition || "",
    category_start: t.category_start || t.clock_in || "",
    category_end: t.category_end || t.clock_out || "",
    duration_minutes: Number(t.duration_minutes || minutesBetween(t.category_start || t.clock_in, t.category_end || t.clock_out)) || 0,
    approved: t.approved || t.approval_status || "",
    notes: t.notes || "",
  }));

  downloadFile("cando-hr-time-report.csv", csv(rows, headers), "text/csv");
}

  function exportRequestsCsv() {
    const headers = ["employee_name", "type", "start_date", "end_date", "hours", "requested_days", "current_balance", "projected_balance", "status", "manager", "reason"];
    downloadFile("cando-hr-requests-report.csv", csv(filteredRequests, headers), "text/csv");
  }

  function exportReportingCsv() {
    const headers = ["groupName", "headcount", "totalMinutes", "workingMinutes", "breakMinutes", "scheduledBreakLunch", "otMinutes", "productivity", "pendingRequests", "approvedRequests", "adherenceRisk"];
    downloadFile(`cando-hr-reporting-by-${reportView.toLowerCase()}.csv`, csv(reportingSummary, headers), "text/csv");
  }

  function payrollFilenamePart(value) {
  return (
    String(value || "all")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") ||
    "all"
  );
}

function getPayrollSourceEmployee(
  summaryEmployee
) {
  const targetId = String(
    summaryEmployee?.employeeId || ""
  ).trim();

  return (
    employees.find((employee) => {
      const employeeIds = [
        employee.id,
        employee.employee_id,
        employee.supabase_employee_id,
      ]
        .map((value) =>
          String(value || "").trim()
        )
        .filter(Boolean);

      return employeeIds.includes(
        targetId
      );
    }) || {}
  );
}

function buildPayrollSummaryExportRows(
  summaryRows = []
) {
  return summaryRows.map(
    (summaryEmployee) => {
      const sourceEmployee =
        getPayrollSourceEmployee(
          summaryEmployee
        );

      const managerTl = String(
        sourceEmployee.team_leader ||
          sourceEmployee.supervisor ||
          sourceEmployee.manager ||
          ""
      ).trim();

      return {
        period_start:
          payrollDateRange.startDate,

        period_end:
          payrollDateRange.endDate,

        employee_id:
          summaryEmployee.employeeId ||
          "",

        employee_name:
          summaryEmployee.employeeName ||
          "",

        country:
          summaryEmployee.country || "",

        lob:
          sourceEmployee.lob || "",

        department:
          sourceEmployee.department || "",

        sub_department:
          sourceEmployee.sub_department ||
          "",

        manager_tl:
          managerTl,

        scheduled_hours:
          summaryEmployee.scheduledHours.toFixed(
            2
          ),

        logged_hours:
          summaryEmployee.loggedHours.toFixed(
            2
          ),

          total_payable_hours:
  summaryEmployee.totalPayableHours.toFixed(
    2
  ),

        in_schedule_hours:
          summaryEmployee.trackedWithinScheduleHours.toFixed(
            2
          ),

        time_attendance_percent:
          summaryEmployee.timeAttendancePercent.toFixed(
            1
          ),

        pto_hours:
          summaryEmployee.ptoHours.toFixed(
            2
          ),

        sick_hours:
          summaryEmployee.sickHours.toFixed(
            2
          ),

        vto_hours:
          summaryEmployee.vtoHours.toFixed(
            2
          ),

        paid_leave_hours:
          summaryEmployee.paidLeaveHours.toFixed(
            2
          ),

        prize_leave_hours:
          summaryEmployee.prizeLeaveHours.toFixed(
            2
          ),

        unpaid_hours:
          summaryEmployee.unpaidLeaveHours.toFixed(
            2
          ),

        swap_hours:
          summaryEmployee.swapHours.toFixed(
            2
          ),

        missing_hours:
          summaryEmployee.missingHours.toFixed(
            2
          ),

        outside_schedule_hours:
          summaryEmployee.overtimeHours.toFixed(
            2
          ),

          approved_ot_hours:
  summaryEmployee.approvedOvertimeHours.toFixed(
    2
  ),

        holiday_credit_hours:
          summaryEmployee.holidayCreditHours.toFixed(
            2
          ),

        holiday_worked_hours:
          summaryEmployee.holidayWorkedHours.toFixed(
            2
          ),

        holiday_names:
          (
            summaryEmployee.holidayNames ||
            []
          ).join("; "),

        holiday_rules:
          (
            summaryEmployee.holidayRules ||
            []
          ).join("; "),

        status:
          summaryEmployee.status || "",

        review_reasons:
          (
            summaryEmployee.reviewReasons ||
            []
          ).join("; "),
      };
    }
  );
}

function downloadPayrollSummaryCsv(
  summaryRows,
  scopeLabel
) {
  if (!canExportPayrollCsv(userRole)) {
    showToast("Export restricted", PAYROLL_CSV_DENIED_MESSAGE, "warning");
    return;
  }
  if (!summaryRows?.length) {
    showToast(
      "Nothing to export",
      "No Payroll records match this scope.",
      "warning"
    );

    return;
  }

  const headers = [
    "period_start",
    "period_end",
    "employee_id",
    "employee_name",
    "country",
    "lob",
    "department",
    "sub_department",
    "manager_tl",
    "scheduled_hours",
"logged_hours",
"total_payable_hours",
"in_schedule_hours",
"time_attendance_percent",
    "pto_hours",
    "sick_hours",
    "vto_hours",
    "paid_leave_hours",
    "prize_leave_hours",
    "unpaid_hours",
    "swap_hours",
    "missing_hours",
    "outside_schedule_hours",
    "approved_ot_hours",
    "holiday_credit_hours",
    "holiday_worked_hours",
    "holiday_names",
    "holiday_rules",
    "status",
    "review_reasons",
  ];

  const rows =
    buildPayrollSummaryExportRows(
      summaryRows
    );

  const filename =
    `magnemite-payroll-` +
    `${payrollFilenamePart(
      scopeLabel
    )}-` +
    `${payrollDateRange.startDate}-to-` +
    `${payrollDateRange.endDate}.csv`;

  downloadFile(
    filename,
    `\uFEFF${csv(rows, headers)}`,
    "text/csv;charset=utf-8;"
  );
}

function exportPayrollCurrentViewCsv() {
  downloadPayrollSummaryCsv(
    payrollEmployeePeriodSummary,
    "current-view"
  );
}

function exportPayrollCountryCsv() {
  if (
    filters.country === "All"
  ) {
    showToast(
      "Select a country",
      "Choose CR, MX, CAN, or another country before exporting the country Payroll file.",
      "warning"
    );

    return;
  }

  const otherScopeFiltersActive =
    filters.lob !== "All" ||
    filters.department !== "All" ||
    filters.subDepartment !== "All" ||
    filters.teamLeader !== "All" ||
    filters.employee !== "All";

  if (otherScopeFiltersActive) {
    showToast(
      "Country export needs country-only scope",
      "Reset LOB, Department, Manager/TL, and Employee filters so the file contains the entire selected country.",
      "warning"
    );

    return;
  }

  downloadPayrollSummaryCsv(
    payrollEmployeePeriodSummary,
    `country-${filters.country}`
  );
}

function exportPayrollAllCsv() {
  const payrollScopeFilterActive =
    filters.lob !== "All" ||
    filters.department !== "All" ||
    filters.subDepartment !== "All" ||
    filters.teamLeader !== "All" ||
    filters.employee !== "All" ||
    filters.country !== "All";

  if (payrollScopeFilterActive) {
    showToast(
      "Reset Payroll filters first",
      "Use Reset Payroll Filters before exporting the complete pay-period file.",
      "warning"
    );

    return;
  }

  downloadPayrollSummaryCsv(
    payrollEmployeePeriodSummary,
    "all-payroll"
  );
}

function exportPayrollEmployeeCsv(
  summaryEmployee
) {
  if (!canExportPayrollCsv(userRole)) {
    showToast("Export restricted", PAYROLL_CSV_DENIED_MESSAGE, "warning");
    return;
  }
  if (
    !summaryEmployee ||
    !summaryEmployee.dailyRows?.length
  ) {
    showToast(
      "Nothing to export",
      "No daily Payroll detail is available for this employee.",
      "warning"
    );

    return;
  }

  const sourceEmployee =
    getPayrollSourceEmployee(
      summaryEmployee
    );

  const managerTl = String(
    sourceEmployee.team_leader ||
      sourceEmployee.supervisor ||
      sourceEmployee.manager ||
      ""
  ).trim();

  const headers = [
    "period_start",
    "period_end",
    "employee_id",
    "employee_name",
    "country",
    "lob",
    "manager_tl",
    "date",
    "day",
    "schedule",
    "scheduled_hours",
    "logged_hours",
    "in_schedule_hours",
    "outside_schedule_hours",
    "approved_ot_hours",
    "leave_type",
    "leave_hours",
    "prize_leave_hours",
    "payable_hours",
    "holiday",
    "holiday_rule",
    "holiday_credit_hours",
    "holiday_worked_hours",
    "missing_hours",
    "time_attendance_percent",
    "status",
    "review_reasons",
  ];

  const rows =
    summaryEmployee.dailyRows.map(
      (day) => ({
        period_start:
          payrollDateRange.startDate,

        period_end:
          payrollDateRange.endDate,

        employee_id:
          summaryEmployee.employeeId ||
          "",

        employee_name:
          summaryEmployee.employeeName ||
          "",

        country:
          summaryEmployee.country || "",

        lob:
          sourceEmployee.lob || "",

        manager_tl:
          managerTl,

        date:
          day.date || "",

        day:
          day.dayName || "",

        schedule:
          day.schedule || "",

        scheduled_hours:
          safeNumber(
            day.scheduledHours,
            0
          ).toFixed(2),

        logged_hours:
          safeNumber(
            day.loggedHours,
            0
          ).toFixed(2),

        in_schedule_hours:
          safeNumber(
            day.inScheduleHours,
            0
          ).toFixed(2),

        outside_schedule_hours:
          safeNumber(
            day.outsideScheduleHours,
            0
          ).toFixed(2),

          approved_ot_hours:
            safeNumber(
            day.approvedOvertimeHours,
            0
          ).toFixed(2),

        leave_type:
          day.leaveType || "",

        leave_hours:
          safeNumber(
            day.leaveHours,
            0
          ).toFixed(2),

        prize_leave_hours:
          safeNumber(
            day.prizeLeaveHours,
            0
          ).toFixed(2),

          payable_hours:
  safeNumber(
    day.payableHours,
    0
  ).toFixed(2),
  
        holiday:
          day.holidayName || "",

        holiday_rule:
          day.holidayRule || "",

        holiday_credit_hours:
          safeNumber(
            day.holidayCreditHours,
            0
          ).toFixed(2),

        holiday_worked_hours:
          safeNumber(
            day.holidayWorkedHours,
            0
          ).toFixed(2),

        missing_hours:
          safeNumber(
            day.missingHours,
            0
          ).toFixed(2),

        time_attendance_percent:
          safeNumber(
            day.timeAttendancePercent,
            0
          ).toFixed(1),

        status:
          day.status || "",

        review_reasons:
          (
            day.reviewReasons || []
          ).join("; "),
      })
    );

  const filename =
    `magnemite-payroll-employee-` +
    `${payrollFilenamePart(
      summaryEmployee.employeeName
    )}-` +
    `${payrollDateRange.startDate}-to-` +
    `${payrollDateRange.endDate}.csv`;

  downloadFile(
    filename,
    `\uFEFF${csv(rows, headers)}`,
    "text/csv;charset=utf-8;"
  );
}

async function sendPayrollForReview() {
  if (
    !payrollReviewRecipients.length
  ) {
    showToast(
      "Select reviewers",
      "Select at least one Manager, TL, or HR reviewer.",
      "warning"
    );

    return;
  }

  if (
    !payrollEmployeePeriodSummary.length
  ) {
    showToast(
      "No Payroll records",
      "There are no Payroll records in the current view.",
      "warning"
    );

    return;
  }

  const totals =
    payrollEmployeePeriodSummary.reduce(
      (summary, employee) => {
        summary.scheduled +=
          safeNumber(
            employee.scheduledHours,
            0
          );

        summary.logged +=
          safeNumber(
            employee.loggedHours,
            0
          );

        summary.missing +=
          safeNumber(
            employee.missingHours,
            0
          );

        summary.outside +=
          safeNumber(
            employee.overtimeHours,
            0
          );

        if (
  [
    "Review",
    "Critical Review",
  ].includes(employee.status)
) {
  summary.reviewCount += 1;
}

        return summary;
      },
      {
        scheduled: 0,
        logged: 0,
        missing: 0,
        outside: 0,
        reviewCount: 0,
      }
    );

  const activeFilters = [
    filters.lob !== "All"
      ? `LOB: ${filters.lob}`
      : "",

    filters.country !== "All"
      ? `Country: ${filters.country}`
      : "",

    filters.department !== "All"
      ? `Department: ${filters.department}`
      : "",

    filters.subDepartment !==
      "All"
      ? `Sub-Department: ${filters.subDepartment}`
      : "",

    filters.teamLeader !== "All"
      ? `Manager/TL: ${filters.teamLeader}`
      : "",

    filters.employee !== "All"
      ? `Employee: ${filters.employee}`
      : "",
  ].filter(Boolean);

  const scopeDescription =
    activeFilters.length
      ? activeFilters.join(" | ")
      : "All Payroll";

  const subject =
    `Payroll Review Required · ` +
    `${payrollDateRange.label}`;

  const body =
    `Hello,\n\n` +
    `The Magnemite Payroll reconciliation for ${payrollDateRange.label} is ready for review prior to payroll processing.\n\n` +

    `Scope: ${scopeDescription}\n` +
    `Employees: ${payrollEmployeePeriodSummary.length}\n\n` +

    `Scheduled Hours: ${totals.scheduled.toFixed(2)}h\n` +
    `Logged Hours: ${totals.logged.toFixed(2)}h\n` +
    `Missing Hours: ${totals.missing.toFixed(2)}h\n` +
    `Outside Schedule: ${totals.outside.toFixed(2)}h\n` +
    `Employees Requiring Review: ${totals.reviewCount}\n\n` +

    `Please log in to Magnemite and open the Payroll tab to review the applicable employee records before payroll payments are processed.\n\n` +

    `Requested by: ${
      currentUser?.full_name ||
      currentUser?.email ||
      "Magnemite Payroll"
    }`;

  const queueRows =
    payrollReviewRecipients.map(
      (recipient) =>
        mapEmailToSupabaseQueue({
          recipient,
          subject,
          body,
          status: "Pending",
        })
    );

  const payrollScopeType =
  filters.employee !== "All"
    ? "EMPLOYEE"
    : filters.teamLeader !== "All"
    ? "MANAGER_TL"
    : filters.country !== "All"
    ? "COUNTRY"
    : filters.lob !== "All"
    ? "LOB"
    : "ALL";

const payrollScopeFilters = {
  lob: filters.lob,
  department: filters.department,
  sub_department: filters.subDepartment,
  manager_tl: filters.teamLeader,
  employee: filters.employee,
  country: filters.country,
  month: payrollMonth,
  pay_period: payrollPeriod,
};

await runProtectedAction(
  "send-payroll-review",
  "Send Payroll for Review",
  async () => {
    const reviewResponse = await fetch(
      "/api/payroll-review",
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          period_start:
            payrollDateRange.startDate,

          period_end:
            payrollDateRange.endDate,

          scope_type:
            payrollScopeType,

          scope_filters:
            payrollScopeFilters,

          employee_count:
            payrollEmployeePeriodSummary.length,

          requested_by_name:
            currentUser?.full_name ||
            currentUser?.email ||
            "Magnemite Payroll",

          requested_by_email:
            normalizeEmail(
              currentUser?.email
            ),

          actor_role:
            normalizeAccessRole(
              currentUser?.access_level ||
              currentUser?.role ||
              ""
            ),

          reviewer_emails:
            payrollReviewRecipients,
        }),
      }
    );

    let reviewResult = {};

    try {
      reviewResult =
        await reviewResponse.json();
    } catch {
      reviewResult = {};
    }

    if (
      !reviewResponse.ok ||
      !reviewResult?.success
    ) {
      throw new Error(
        reviewResult?.error ||
          "Unable to create the Payroll review record."
      );
    }

    /*
      Keep the existing Phase 1
      email notification process.
    */
    await supabaseInsert(
      "email_queue",
      queueRows,
      "Payroll review email queue"
    );

    setPayrollReviewModalOpen(
      false
    );

    setPayrollReviewRecipients(
      []
    );

    showToast(
      "Payroll review queued",
      `${queueRows.length} reviewer email(s) were queued.`,
      "success"
    );

    return "silent";
  }
);
}

  function exportPdf() {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text("Magnemite.app Workforce Report", 14, 16);
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 24);
    autoTable(doc, {
      startY: 32,
      head: [["Employee", "Date", "LOB", "Dept", "Category", "Time", "Duration", "Status"]],
      body: filteredTime.map((t) => [t.employee_name, t.date, t.lob, t.department, t.category, `${t.category_start}-${t.category_end}`, formatHours(minutesBetween(t.category_start, t.category_end)), t.approved]),
    });
    doc.save("cando-hr-report.pdf");
  }

  async function createArchiveBackup() {
    return runProtectedAction("archive-backup", "Archive backup", async () => {
      const archive = {
        archive_id: cleanId("ARCHIVE"),
        generated_at: new Date().toISOString(),
        generated_by: currentUser?.email || "demo-user",
        environment: GOOGLE_API_URL ? "google-sheets-enabled" : "demo-mode",
        employees,
        timeEntries,
        requests,
        activityLog,
        rules,
        lobs,
        departments,
      };

      downloadFile(
        `cando-hr-archive-${today}.json`,
        JSON.stringify(archive, null, 2),
        "application/json"
      );

      await googleAddRow("archiveActivity", {
        Archive_ID: archive.archive_id,
        Generated_At: archive.generated_at,
        Generated_By: archive.generated_by,
        Employees: employees.length,
        Time_Logs: timeEntries.length,
        Requests: requests.length,
        Notes: "Manual archive backup generated from HR Workforce staging/demo app.",
      });
    });
  }

  function login() {
    const employee = employees.find((e) => normalizeEmail(e.email) === normalizeEmail(loginEmail));

    if (!employee) {
      setAuthError("No active employee profile was found for this email. Please contact HR or your manager.");
      return;
    }

    const employeeStatus = String(employee.employment_status || employee.status || "Active").toLowerCase();
    if (employeeStatus !== "active") {
      setAuthError("This employee profile is not active. Please contact HR or your manager.");
      return;
    }

    const storedPasswords = [
  employee.temp_password,
  employee.temporary_password,
]
  .filter(
    (value) =>
      value !== undefined &&
      value !== null &&
      String(value).trim() !== ""
  )
  .map((value) => String(value));

/*
  The default password is allowed only for legacy profiles that
  do not yet have any password stored in Supabase.
*/
const acceptedPasswords = storedPasswords.length
  ? storedPasswords
  : [DEFAULT_LOGIN_PASSWORD];

    if (!acceptedPasswords.includes(String(loginPassword || ""))) {
      setAuthError("Invalid password. Please try again or request a reset from HR/Admin.");
      return;
    }

    const loginPasswordValue = String(loginPassword || "");

const savedTemporaryPassword =
  employee.temporary_password !== undefined &&
  employee.temporary_password !== null
    ? String(employee.temporary_password)
    : "";

const passwordMatchesTemporary =
  Boolean(savedTemporaryPassword) &&
  loginPasswordValue === savedTemporaryPassword;

const isLegacyFirstLogin =
  storedPasswords.length === 0 &&
  loginPasswordValue === DEFAULT_LOGIN_PASSWORD &&
  !employee.password_last_updated;

const mustCreatePersonalPassword = Boolean(
  normalizeBoolean(employee.requires_password_reset) ||
  normalizeBoolean(employee.force_password_change) ||
  normalizeBoolean(employee.must_change_password) ||
  passwordMatchesTemporary ||
  isLegacyFirstLogin
);

    if (mustCreatePersonalPassword) {
      setPasswordResetUser(employee);
      setNewPersonalPassword("");
      setConfirmPersonalPassword("");
      setAuthError("");
      setResetNotice("Temporary password accepted. Please create your personalized password to continue.");
      return;
    }

    localStorage.setItem("candoHrUserEmail", employee.email);
    setSessionUserEmail(employee.email);
    setSelectedEmployeeId(employee.id);
    setAdminMode(false);
    setAuthError("");
    setResetNotice("");
  }

  function logout() {
    localStorage.removeItem("candoHrUserEmail");
    setSessionUserEmail("");
    setLoginPassword("");
    setAdminMode(false);
    setTab("agent");
  }

  function generateTemporaryPassword() {
    return `Temp${Math.random().toString(36).slice(2, 8)}!${Math.floor(10 + Math.random() * 89)}`;
  }

  async function handleForgotPassword() {
    const targetEmail = normalizeEmail(loginEmail);
    const employee = employees.find((e) => normalizeEmail(e.email) === targetEmail);

    setAuthError("");
    setResetNotice("");

    if (!targetEmail) {
      setAuthError("Please enter your email first, then select Forgot password.");
      return;
    }

    if (!employee) {
      setAuthError("No active employee profile was found for this email. Please contact HR or your manager.");
      return;
    }

    const temporaryPassword = generateTemporaryPassword();
    const updatedEmployee = {
      ...employee,
      temp_password: temporaryPassword,
      temporary_password: temporaryPassword,
      must_change_password: true,
      force_password_change: true,
      requires_password_reset: true,
      password_reset_status: "Temporary Password Issued",
      password_reset_requested_at: new Date().toISOString(),
    };

    setEmployees((current) =>
      current.map((item) => (item.id === employee.id ? updatedEmployee : item))
    );

    try {
      if (supabase) {
        const { error: employeeUpdateError } = await supabase.from("employees").update({
          temp_password: temporaryPassword,
          temporary_password: temporaryPassword,
          must_change_password: true,
          force_password_change: true,
        }).eq("email", employee.email);

        if (employeeUpdateError) {
          console.warn("Supabase employee temp password update warning:", employeeUpdateError.message || employeeUpdateError);
        }
      }

      await supabaseInsert(
        "password_reset_requests",
        {
          employee_email: employee.email,
          temporary_password: temporaryPassword,
          status: "Pending",
        },
        "Forgot password request"
      );

      await supabaseInsert(
        "email_queue",
        [
          mapEmailToSupabaseQueue({
            recipient: employee.email,
            subject: "Temporary password for Magnemite.app",
            body: `Hello ${employee.full_name || "Employee"}, your temporary password is: ${temporaryPassword}. After login, the app will ask you to create a personalized password.`,
          }),
          mapEmailToSupabaseQueue({
            recipient: employee.manager || employee.supervisor || attendanceEmailSettings.hrWfmEmails || "HR/Admin",
            subject: "Password reset follow-up required",
            body: `${employee.full_name} (${employee.email}) requested a password reset. Temporary password generated: ${temporaryPassword}. Please confirm the user completes the personalized password reset after login.`,
          }),
        ],
        "Forgot password email queue"
      );

      await googleUpdateRow("employees", "Employee_ID", employee.id, mapEmployeeToSheet(updatedEmployee));

      await googleAddRow("emailQueue", {
        Email_ID: cleanId("EMAIL"),
        Event_Type: "Forgot Password Temporary Password",
        To_Email: employee.email,
        Employee_Email: employee.email,
        Employee_Name: employee.full_name,
        Request_ID: cleanId("PWD"),
        Subject: "Temporary password for Magnemite.app",
        Status: "Pending Send",
        Created_At: new Date(),
        Body: `Hello ${employee.full_name || "Employee"}, your temporary password is: ${temporaryPassword}. After logging in, you will be asked to create your own personal password.`,
      });

      await googleAddRow("emailQueue", {
        Email_ID: cleanId("EMAIL"),
        Event_Type: "Password Reset Manual Follow Up",
        To_Email: employee.manager || employee.supervisor || attendanceEmailSettings.hrWfmEmails || "",
        Employee_Email: employee.email,
        Employee_Name: employee.full_name,
        Request_ID: cleanId("PWD"),
        Subject: "Password reset follow-up required",
        Status: "Pending Send",
        Created_At: new Date(),
        Notes: `${employee.full_name} requested password reset. Temporary password was generated and personalized reset is required at next login.`,
      });
    } catch (error) {
      console.error("Password reset queue failed:", error);
    }

    setResetNotice("Temporary password request created. The email queue will send the temporary password, and the user will be asked to create a personalized password after login.");
    showToast("Password reset requested", "Temporary password email was queued and personalized reset will be required at next login.", "success");
  }

  async function completePasswordReset() {
  if (!passwordResetUser) return;

  const cleanPassword = String(newPersonalPassword || "");
  const cleanConfirmPassword = String(confirmPersonalPassword || "");

  setAuthError("");

  if (cleanPassword.length < 8) {
    setAuthError("Please create a password with at least 8 characters.");
    return;
  }

  if (cleanPassword !== cleanConfirmPassword) {
    setAuthError("The new passwords do not match.");
    return;
  }

  const updatedAt = new Date().toISOString();

  try {
    /*
      Supabase is the authentication source of truth.
      The user must not be logged in until this update succeeds.
    */
    if (!supabase) {
      throw new Error(
        "The authentication database is not connected. The password was not changed."
      );
    }

    const { data: updatedRows, error: updateError } = await supabase
      .from("employees")
      .update({
        temp_password: cleanPassword,
        temporary_password: null,
        must_change_password: false,
        force_password_change: false,
        password_last_updated: updatedAt,
      })
      .ilike("email", String(passwordResetUser.email || "").trim())
      .select();

    if (updateError) {
      console.error("Supabase password update failed:", updateError);
      throw new Error(
        `The personalized password could not be saved: ${updateError.message}`
      );
    }

    if (!updatedRows || updatedRows.length === 0) {
      throw new Error(
        "No employee authentication record was updated. Please verify the employee email in Supabase."
      );
    }

    const updatedEmployee = {
      ...passwordResetUser,
      temp_password: cleanPassword,
      temporary_password: "",
      must_change_password: false,
      force_password_change: false,
      requires_password_reset: false,
      password_last_updated: updatedAt,
      password_reset_status: "Completed",
      password_reset_completed_at: updatedAt,
    };

    /*
      Update the current React employee data only after Supabase confirms
      that the personalized password was saved.
    */
    setEmployees((current) =>
      current.map((item) =>
        normalizeEmail(item.email) ===
        normalizeEmail(passwordResetUser.email)
          ? updatedEmployee
          : item
      )
    );

    /*
      Google Sheets remains a secondary operational copy.
      A Google Sheets issue must not reverse a successful Supabase update.
    */
    try {
      await googleUpdateRow(
        "employees",
        "Employee_ID",
        passwordResetUser.id,
        mapEmployeeToSheet(updatedEmployee)
      );
    } catch (googleError) {
      console.warn(
        "Personalized password was saved in Supabase, but the Google Sheets copy was not updated:",
        googleError
      );
    }

    localStorage.setItem("candoHrUserEmail", updatedEmployee.email);

    setSessionUserEmail(updatedEmployee.email);
    setSelectedEmployeeId(updatedEmployee.id);
    setPasswordResetUser(null);
    setNewPersonalPassword("");
    setConfirmPersonalPassword("");
    setLoginPassword("");
    setAuthError("");
    setResetNotice("");

    showToast(
      "Password updated",
      "Your personalized password was saved successfully and will be used for future logins.",
      "success"
    );
  } catch (error) {
    console.error("Password reset completion failed:", error);

    setAuthError(
      error?.message ||
        "The personalized password could not be saved. Please try again."
    );

    showToast(
      "Password not changed",
      error?.message ||
        "The personalized password could not be saved.",
      "danger"
    );
  }
}

  const requestCalendar = useMemo(
  () => getRequestCalendarDays(),
  [
    newRequest.start_date,
    newRequest.type,
    calendarMonthOffset,
    filters,
    filteredVisibleEmployees,
    requests,
    rules,
  ]
);
const calendarDateApprovedRequests = calendarDetailDate
  ? requests.filter((request) => {
      const isApproved =
        String(request.status || "").toLowerCase() === "approved";

      const isLeaveType = [
  "PTO",
  "PTO - Planned",
  "PTO - Unplanned",
  "VTO",
  "VTO - Planned",
  "VTO - Unplanned",
  "Sick Leave",
].includes(request.type);

      return (
        isApproved &&
        isLeaveType &&
        requestIncludesCalendarDate(
          request,
          calendarDetailDate
        )
      );
    })
  : [];
  const headerRequestSummary = requestStatusSummary(filteredRequests);
  const activeEmployeeCount =
  filteredVisibleEmployees.length;

const scheduledTodayCount =
  filteredVisibleEmployees.filter(
    (employee) => {
      const employeeDate =
        getEmployeeDateKey(employee);

      const employeeDay =
        todayDayName(
          getEmployeeTimeZone(employee)
        );

      const schedule =
        getStableSchedule(
          employee,
          scheduleVersions,
          employeeDay,
          employeeBreakRows,
          scheduleExceptions,
          employeeDate
        );

      return (
        schedule.is_scheduled !== false
      );
    }
  ).length;

  function HeaderMetrics() {
    if (isAgentOnly) return null;

    if (["requests", "manager"].includes(tab)) {
      return (
        <section className="tabMetrics">
          <Metric icon={CalendarDays} label="Total Requests" value={headerRequestSummary.total} hint="All filtered requests" />
          <Metric icon={Clock} label="Pending" value={headerRequestSummary.pending} hint="Awaiting approval" />
          <Metric icon={CheckCircle} label="Approved" value={headerRequestSummary.approved} hint="Approved requests" />
          <Metric icon={XCircle} label="Denied" value={headerRequestSummary.denied} hint="Denied requests" />
        </section>
      );
    }

    if (["dashboard", "employees", "schedule"].includes(tab)) {
      return (
        <section className="tabMetrics compactMetrics">
          <Metric icon={Users} label="Active Employees" value={activeEmployeeCount} hint="Active profiles" />
          <Metric icon={CalendarDays} label="Scheduled Today" value={scheduledTodayCount} hint="Not on off day" />
        </section>
      );
    }

    return null;
  }

  const navItems = isAgentOnly
    ? [["agent", Clock]]
    : [
        ["agent", Clock],
        ["dashboard", BarChart3],
        ["employees", Users],
        ["schedule", CalendarDays],
        ["time", Clock],
        ["requests", CalendarDays],
        ["manager", CheckCircle],
        ["payroll", FileCheck],
        ["reporting", BarChart3],
        ["rules", Settings],
      ];

  if (!isAuthenticated) {
    return (
      <LoginScreen
        logo={LOGO}
        email={loginEmail}
        password={loginPassword}
        setEmail={setLoginEmail}
        setPassword={setLoginPassword}
        onLogin={login}
        onForgotPassword={handleForgotPassword}
        error={authError}
        resetNotice={resetNotice}
        passwordResetUser={passwordResetUser}
        newPersonalPassword={newPersonalPassword}
        confirmPersonalPassword={confirmPersonalPassword}
        setNewPersonalPassword={setNewPersonalPassword}
        setConfirmPersonalPassword={setConfirmPersonalPassword}
        onCompletePasswordReset={completePasswordReset}
        databaseStatus={databaseStatus}
        demoAccounts={[]}
      />
    );
  }
if (startupLoading) {
  return (
    <div className="appShell">
      <main className="mainArea">
        <section className="card">
          <h2>Loading Magnemite...</h2>
          <p>Refreshing the latest schedule and break data.</p>
        </section>
      </main>
    </div>
  );
}
  return (
    <div className="app">
      <style>{styles}</style>

      <aside className="sidebar">
        <div className="logoWrap">
          <img src={LOGO} alt="Magnemite.app" />
          <div><strong>Magnemite</strong><span>Workforce Management Made Simple</span></div>
        </div>
        <nav>
          {navItems
  .filter(([key]) => {
    const accessArea =
      key === "agent"
        ? "portal"
        : key === "manager"
          ? "approvals"
          : key;

    return canAccess(userRole, accessArea, currentUser);
  })
  .map(([key, Icon]) => (
    <button
      key={key}
      className={tab === key ? "active" : ""}
      onClick={() => setTab(key)}
    >
      <Icon size={18} />
      {key === "agent"
        ? "My Portal"
        : key === "manager"
          ? "Approvals"
          : key.charAt(0).toUpperCase() + key.slice(1)}
    </button>
  ))}
        </nav>
        {isAuthenticated && (
          <div className="sessionBox">
            <span>Signed in as</span>
            <strong>{currentUser.full_name}</strong>
            <small>{currentUser.email}</small>
            <button onClick={logout}>Logout</button>
          </div>
        )}
        <div className="syncBox"><Database size={16} /><span>{databaseStatus}</span></div>
        <DeveloperMark sidebar />
      </aside>

      <main>
        <header className="topbar">
          <div>
            <h1>{isAgentOnly ? "My HR Portal" : "Magnemite Workforce Command Center"}</h1>
            <p>{isAgentOnly ? "Manage your shift, status/disposition, balances, and time-off requests." : "Time tracking, schedules, PTO/VTO, OT, payroll review, rules, and reporting."}</p>
          </div>
          {isAgentOnly && (
            <div className="actions">
              {canAccessAdmin && <button className="primary" onClick={() => setAdminMode(true)}>Admin / Manager Access</button>}
              <button onClick={logout}>Logout</button>
            </div>
          )}
          {!isAgentOnly && (
            <div className="actions topActions">
              <button type="button" onClick={() => setTab("agent")}>Return to Agent View</button>
              <button type="button" onClick={exportPdf}><Download size={16} /> Download PDF</button>
              <button type="button" onClick={exportTimeCsv}><Download size={16} /> Time CSV</button>
              <button type="button" onClick={exportRequestsCsv}><Download size={16} /> Requests CSV</button>
              <button type="button" className="primary" onClick={() => syncWorkforcePlanningSheet({ silent: false, automatic: false })}><Upload size={16} /> Sync Roster</button>
              <label className="btn">
                <Upload size={16} /> Import Employees
                <input type="file" accept=".csv" onChange={importEmployees} />
              </label>
              <button type="button" onClick={createArchiveBackup}>Create Backup</button>
              <button type="button" onClick={logout}>Logout</button>
            </div>
          )}
        </header>

        <HeaderMetrics />

        {!isAgentOnly && lastWorkforceSync && (
          <section className="syncNotice">
            {lastWorkforceSync.syncMode || "Workforce planning sheet synced"}: {lastWorkforceSync.updatedCount} employee(s) updated · {lastWorkforceSync.missingCount} sheet row(s) not matched · {lastWorkforceSync.syncedAt}. Next automatic sync: Saturday 5:00 AM. Protected: email, password, role, access level, hire date, birthday, and employee ID.
          </section>
        )}

        {!isAgentOnly && (
          <section className="filterPanel">
            <Field label="LOB">
  <select value={filters.lob} onChange={(e) => setFilters({ ...filters, lob: e.target.value })}>
    {lobOptions.map((x) => (
      <option key={x} value={x}>
        {x}
      </option>
    ))}
  </select>
</Field>
            <Field label="Department">
  <select
    value={filters.department}
    onChange={(event) =>
      setFilters({
        ...filters,
        department: event.target.value,
        subDepartment: "All",
        teamLeader: "All",
        employee: "All",
      })
    }
  >
    {departmentOptions.map((department) => (
      <option
        key={department}
        value={department}
      >
        {department}
      </option>
    ))}
  </select>
</Field>

<Field label="Sub-Department">
  <select
    value={filters.subDepartment}
    onChange={(event) =>
      setFilters({
        ...filters,
        subDepartment: event.target.value,
        teamLeader: "All",
        employee: "All",
      })
    }
  >
    {subDepartmentOptions.map((subDepartment) => (
      <option
        key={subDepartment}
        value={subDepartment}
      >
        {subDepartment}
      </option>
    ))}
  </select>
</Field>

<Field label="Manager / TL">
  <select
    value={filters.teamLeader}
    onChange={(event) =>
      setFilters({
        ...filters,
        teamLeader: event.target.value,
        employee: "All",
      })
    }
  >
    {teamLeaderOptions.map((leader) => (
      <option
        key={leader}
        value={leader}
      >
        {leader}
      </option>
    ))}
  </select>
</Field>
            <Field label="Employee"><select value={filters.employee} onChange={(e) => setFilters({ ...filters, employee: e.target.value })}>{employeeOptions.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Country"><select value={filters.country} onChange={(e) => setFilters({ ...filters, country: e.target.value })}>{countryOptions.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Type"><select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>{categoryOptions.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Start"><input type="date" value={filters.startDate} onChange={(e) => setFilters({ ...filters, startDate: e.target.value })} /></Field>
            <Field label="End"><input type="date" value={filters.endDate} onChange={(e) => setFilters({ ...filters, endDate: e.target.value })} /></Field>
            <div className="filterActions"><button type="button" className="primary" onClick={async () => { setTimeLogPage(0); setTimeLogRefreshRevision((value) => value + 1); await refreshLiveData(); }}>Refresh Live Data</button><button type="button" onClick={resetFilters}>Reset Filters</button></div>
          </section>
        )}

        {tab === "agent" && (
          <section className="agentPortal">
            <div className="agentHero">
              <div>
                <span>Agent Portal</span>
                <h2>Welcome, {selectedEmployee?.full_name || "Employee"}</h2>
                <p>{selectedEmployee.role} · {selectedEmployee.lob} · {selectedEmployee.department}{selectedEmployee.sub_department ? ` · ${selectedEmployee.sub_department}` : ""}</p>
                <div className="profileGrid">
                  <Info label="LOB" value={selectedEmployee.lob} />
                  <Info label="Department" value={selectedEmployee.department} />
                  <Info label="Sub-Department" value={selectedEmployee.sub_department || "N/A"} />
                  <Info label="Role" value={selectedEmployee.role} />
                  <Info label="Supervisor" value={selectedEmployee.supervisor || "Not assigned"} />
                  <Info label="Country" value={selectedEmployee.country} />
                  <Info label="Employment Status" value={selectedEmployee.employment_status} />
                </div>
              </div>
              <div className={`agentShiftCard ${agentIsOffToday ? "offDay" : ""}`}>
                <span>{agentIsOffToday ? "Today’s Status" : "Today’s Shift"}</span>
                <strong>{agentShiftSummaryForDisplay.label}</strong>
                {agentIsOffToday ? (
                  <small className="shiftDetails offDetails">
                    <b>Scheduled off today</b>
                    <em>Assigned off days: {formatOffDays(selectedEmployee.off_days)}</em>
                  </small>
                ) : (
                  <small className="shiftDetails">
                    {agentShiftSummaryForDisplay.detail
  .split(" · ")
  .map((line) => (
    <b key={line}>{line}</b>
  ))}
                  </small>
                )}
              </div>
            </div>

            <div
  style={{
    marginTop: "18px",
    padding: "18px",
    border: "1px solid #d9e8e1",
    borderRadius: "14px",
    background: "#ffffff",
  }}
>
  <div
    style={{
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      gap: "12px",
      marginBottom: "14px",
    }}
  >
    <div>
      <span
        style={{
          display: "block",
          fontSize: "12px",
          fontWeight: "700",
          textTransform: "uppercase",
          color: "#62716b",
        }}
      >
        Current week
      </span>

      <strong
  style={{
    display: "block",
    marginTop: "3px",
    fontSize: "16px",
  }}
>
  Weekly Overview
</strong>
    </div>

    <small>
      {agentWeeklySchedule[0]?.date || ""}
      {" — "}
      {agentWeeklySchedule[
        agentWeeklySchedule.length - 1
      ]?.date || ""}
    </small>
  </div>

  <div
    style={{
      display: "grid",
      gap: "9px",
    }}
  >
    <div
  style={{
    display: "grid",
    gridTemplateColumns:
      "repeat(7, minmax(110px, 1fr))",
    gap: "8px",
    overflowX: "auto",
    paddingBottom: "4px",
  }}
>
  {agentWeeklySchedule.map((row) => {
  const isOff =
    row.isOffDay;

  const use12HourWeeklyFormat =
    String(
      selectedEmployee?.id ||
      selectedEmployee?.employee_id ||
      ""
    ) === "93003954";

    return (
      <div
        key={row.day}
        style={{
          minWidth: "110px",
          padding: "10px",
          borderRadius: "10px",
          border: row.isToday
            ? "1px solid #138a67"
            : row.isException
            ? "1px solid #d7a92f"
            : "1px solid #dfe8e3",

          background: isOff
            ? "#f3f5f4"
            : row.isToday
            ? "#edf9f4"
            : row.isException
            ? "#fff9e8"
            : "#ffffff",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "6px",
            marginBottom: "6px",
          }}
        >
          <strong
            style={{
              fontSize: "13px",
            }}
          >
            {row.day.slice(0, 3)}
          </strong>

          {row.isToday && (
            <span
              style={{
                fontSize: "9px",
                fontWeight: "700",
                color: "#087f5b",
                textTransform: "uppercase",
              }}
            >
              Today
            </span>
          )}
        </div>

        <small
          style={{
            display: "block",
            color: "#66736e",
            marginBottom: "6px",
          }}
        >
          {row.date.slice(5)}
        </small>

        {isOff ? (
          <strong
            style={{
              fontSize: "12px",
              color: "#66736e",
            }}
          >
            Off
          </strong>
        ) : (
          <>
            <strong
              style={{
                display: "block",
                fontSize: "12px",
                marginBottom: "5px",
              }}
            >
              {use12HourWeeklyFormat
  ? formatTimeRange12Hour(
      row.schedule.shift_start,
      row.schedule.shift_end
    )
  : formatTimeRange(
      row.schedule.shift_start,
      row.schedule.shift_end
    )}
            </strong>

            {row.isToday ? (
  <small
    style={{
      display: "block",
      lineHeight: "1.35",
      color: "#087f5b",
      fontWeight: "700",
    }}
  >
    See Today&apos;s Shift above
  </small>
) : (
  <small
    style={{
      display: "block",
      lineHeight: "1.35",
      color: "#62716b",
    }}
  >
    B1{" "}
{use12HourWeeklyFormat
  ? formatTimeRange12Hour(
      row.schedule.break_start,
      row.schedule.break_end
    )
  : formatTimeRange(
      row.schedule.break_start,
      row.schedule.break_end
    )}
    <br />
    B2{" "}
{use12HourWeeklyFormat
  ? formatTimeRange12Hour(
      row.schedule.second_break_start,
      row.schedule.second_break_end
    )
  : formatTimeRange(
      row.schedule.second_break_start,
      row.schedule.second_break_end
    )}
  </small>
)}

            {row.isException && (
              <span
                style={{
                  display: "block",
                  marginTop: "6px",
                  fontSize: "9px",
                  fontWeight: "700",
                  color: "#8a6700",
                  textTransform: "uppercase",
                }}
              >
                Exception
              </span>
            )}
          </>
        )}
      </div>
    );
  })}
</div>

            <div className="agentGrid">
              <Card title="My shift actions">
              <div className="agentActions">
                <button
                  className="primary"
                  onClick={() =>
  agentAction(
    "Shift Started",
    "Working",
    "Customer / Production Work"
  )
}
                >
                  Start Shift
                </button>

                <button onClick={() => agentAction("End Shift", "Working")}>
                  End Shift
                </button>
              </div>

              <div className="currentStatus">
  <label>
    <span>
      Current Status / Disposition
    </span>

    <select
      value={agentStatus}
      onChange={(event) =>
        setAgentStatus(
          event.target.value
        )
      }
    >
      <AgentTimeCategoryOptions
        accessRole={
          dispositionAccessRole
        }
      />
    </select>
  </label>

  {agentSubStatusOptions.length > 0 && (
    <label>
      <span>
        {isSecondaryRequired(
          agentStatus
        )
          ? "Reason / Sub-Classification *"
          : "Work Type / Sub-Classification"}
      </span>

      <select
        value={agentSubStatus}
        onChange={(event) =>
          setAgentSubStatus(
            event.target.value
          )
        }
      >
        {!agentDefaultSubStatus && (
          <option value="">
            Select reason
          </option>
        )}

        {agentDefaultSubStatus &&
          !agentSubStatusOptions.includes(
            agentDefaultSubStatus
          ) && (
            <option
              value={
                agentDefaultSubStatus
              }
            >
              {
                agentDefaultSubStatus
              }
              {" (Default)"}
            </option>
          )}

        {agentSubStatusOptions.map(
          (option) => (
            <option
              key={option}
              value={option}
            >
              {option}
            </option>
          )
        )}
      </select>
    </label>
  )}

  {shouldShowDispositionNote(
    agentStatus
  ) && (
    <label>
      <span>
        Ticket / Note
      </span>

      <input
        type="text"
        value={
          agentDispositionNote
        }
        onChange={(event) =>
          setAgentDispositionNote(
            event.target.value
          )
        }
        placeholder="Optional ticket or system issue note"
      />
    </label>
  )}

  <button
    className="primary"
    onClick={() =>
      agentAction(
        "Status Changed",
        agentStatus
      )
    }
  >
    Log Status
  </button>

  <button
    disabled
    className="disabledBtn otDisabledBtn"
    title="Manual overtime is disabled. Overtime is created automatically after the scheduled shift end."
  >
    Automatic OT Only
  </button>
</div>
              <CurrentStatusTimer
  openStatusLog={currentOpenStatusLog}
/>
            </Card>

            <Card title="My balances">
                <div className="balanceGrid">
                  <div><span>PTO</span><strong>{ptoAvailabilityText(selectedEmployee, balanceDays(selectedEmployee, "PTO"))}</strong></div>
                  {showSickBalanceForCountry(selectedEmployee.country) && (
                    <div><span>Sick</span><strong>{balanceDays(selectedEmployee, "Sick Leave")} day(s)</strong></div>
                  )}
                  <div><span>Tenure</span><strong>{tenure(selectedEmployee.hire_date)}</strong></div>
                </div>
                <DailyAttendanceSummary
  employee={selectedEmployee}
  timeEntries={
  tab === "agent"
    ? agentTimeLogs
    : timeEntries
}
  schedule={agentScheduleRow?.schedule}
  employeeDate={selectedEmployeeDate}
/>
                <div className="monthlyAttendanceBox">
                  <strong>Monthly attendance · {employeeMonthlyAttendance(selectedEmployee, timeEntries, requests).monthLabel}</strong>
                  <div className="reportMiniGrid">
                    <Info label="Worked" value={`${employeeMonthlyAttendance(selectedEmployee, timeEntries, requests).workingHours.toFixed(1)}h`} />
                    <Info label="Approved PTO" value={`${employeeMonthlyAttendance(selectedEmployee, timeEntries, requests).ptoApprovedDays} day(s)`} />
                    {!showSickBalanceForCountry(selectedEmployee.country) && (
                      <Info label="Approved Sick Status" value={`${employeeMonthlyAttendance(selectedEmployee, timeEntries, requests).sickApprovedDays} day(s)`} />
                    )}
                    <Info label="Approved VTO" value={`${employeeMonthlyAttendance(selectedEmployee, timeEntries, requests).vtoApprovedDays} day(s)`} />
                  </div>
                  <div className="miniRequestList">
                    {employeeMonthlyAttendance(selectedEmployee, timeEntries, requests).approvedRequests.length ? employeeMonthlyAttendance(selectedEmployee, timeEntries, requests).approvedRequests.map((request) => (
                      <span key={request.id}>{request.type}: {formatDateOnly(request.start_date)} · {requestDaysValue(request).toFixed(1)} day(s)</span>
                    )) : <span>No approved requests for this month yet.</span>}
                  </div>
                </div>
              </Card>

              <Card title="Submit my PTO / VTO / OT request">
                <p className="helperText">PTO, VTO, and sick requests are approved in full days. Select the start and end dates and the app calculates the number of requested days automatically.</p>
                <div className="requestPreview">
                  <Info label="Request Type" value={newRequest.type} />
                  <Info label="Requested" value={`${requestPreview.requestedHours} day(s)`} />
                  <Info label="Current Balance" value={requestPreview.impactsBalance ? (String(newRequest.type).startsWith("PTO") ? ptoAvailabilityText(requestEmployee, requestPreview.currentBalance) : `${requestPreview.currentBalance} day(s)`) : "N/A"} />
                  <Info label="After Approval" value={requestPreview.impactsBalance ? (String(newRequest.type).startsWith("PTO") ? ptoAvailabilityText(requestEmployee, requestPreview.projectedBalance) : `${requestPreview.projectedBalance} day(s)`) : "No deduction"} />
                </div>
                <FormGrid>
                  <select value={newRequest.type} onChange={(e) => setNewRequest({ ...newRequest, type: e.target.value })}>{REQUEST_TYPE_OPTIONS.map((x) => <option key={x}>{x}</option>)}</select>
                  <input type="date" value={newRequest.start_date} onChange={(e) => setNewRequest({ ...newRequest, start_date: e.target.value })} />
                  <input type="date" value={newRequest.end_date} onChange={(e) => setNewRequest({ ...newRequest, end_date: e.target.value })} />
                  <input type="number" min="0" step="0.25" title="Requests are now approved in full days." value={newRequest.start_date !== newRequest.end_date ? calculateRequestHours(newRequest) : newRequest.hours} disabled={true} onChange={(e) => setNewRequest({ ...newRequest, hours: e.target.value })} />
                  <input placeholder="Reason or notes" value={newRequest.reason} onChange={(e) => setNewRequest({ ...newRequest, reason: e.target.value })} />
                  <button className="primary wide" onClick={saveRequest}>Submit to Manager</button>
                </FormGrid>
              </Card>

              <Card title="My activity today">
                <ActivityList activities={visibleActivity} />
                                          </Card>
            </div>
          </div>
        </div>
      </section>
    )}

        {!isAgentOnly && tab === "dashboard" && (
          <section className="dashboardFloorSection">
            <Card title="Live floor traffic light view by LOB">
              <p className="helperText">
                Production-ready live floor view grouped by Line of Business.
              </p>

              <div className="lobTrafficSplit largeFloorView">
                {lobOptions
                  .filter((lob) => {
                    if (lob === "All") return false;
                    if (filters.lob && filters.lob !== "All") {
                      return lob === filters.lob;
                    }
                    return ["GoDay", "Lending Creative"].includes(lob);
                  })
                  .map((lob) => {
                    const lobEmployees = visibleEmployees.filter(
                      (employee) =>
                        employee.employment_status === "Active" &&
                        employee.lob === lob
                    );

                    const liveLobEmployees = lobEmployees.map((employee) => ({
  employee,
  live: getAgentLiveStatus(
    employee,
    timeEntries,
    requests,
    scheduleVersions,
    employeeBreakRows,
    scheduleExceptions
  )
}));

const alerts = liveLobEmployees.filter(({ live }) =>
  live.type === "red" || String(live.label || "").toLowerCase().includes("alert")
);

const active = liveLobEmployees.filter(({ live }) => live.type === "green");

const away = liveLobEmployees.filter(({ live }) =>
  live.type === "yellow" ||
  ["break", "lunch", "bathroom"].some((word) =>
    String(live.label || "").toLowerCase().includes(word)
  )
);

const noActivity = liveLobEmployees.filter(({ live }) =>
  live.type === "gray" ||
  String(live.label || "").toLowerCase().includes("offline") ||
  String(live.label || "").toLowerCase().includes("no activity")
);
                    return (
                      <section className="lobTrafficColumn" key={lob}>
                        <div className="lobTrafficHeader">
                          <h3>{lob}</h3>
                          <Badge>{liveLobEmployees.length} on floor / {lobEmployees.length} active</Badge>
                        </div>

                        

                        <div className="trafficKpiBar">
  <span>🚨 Alerts: {alerts.length}</span>
  <span>🟢 Active: {active.length}</span>
  <span>🟡 Break/Lunch/Bathroom: {away.length}</span>
  <span>⚪ No Activity: {noActivity.length}</span>
</div>

{[
  ["🚨 Alerts", alerts],
  ["🟢 Active", active],
  ["🟡 Break / Bathroom", away],
  ["⚪ No Activity", noActivity],
]
.filter(([title, list]) => list.length > 0)
.map(([title, list]) => (
  <details
  className="trafficStatusGroup"
  key={`${lob}-${title}`}
  open={title === "Alerts" ? list.length > 0 : title === "No Activity"}
>
    <summary className="trafficStatusHeader">
      <strong>{title}</strong>
      <span>{list.length}</span>
    </summary>

    {list.length ? (
      <div className="trafficGrid production compactFloor">
        {list.map(({ employee, live }) => (
          <div className={`trafficCard ${live.type || "gray"}`} key={`${title}-${employee.id}`}>
            <span className="trafficDot" />
            <strong>{employee.full_name}</strong>
            <small>{employee.department} · {employee.sub_department || "N/A"}</small>
            <b>{live.label || "No Activity"}</b>
            <em>{live.detail || ""}</em>
          </div>
        ))}
      </div>
    ) : (
      <p className="muted">No agents in this category.</p>
    )}
  </details>
))}
                      </section>
                    );
                  })}
              </div>
            </Card>

            <Card title="Break / Bathroom usage by team">
              {teamStats.length ? (
                teamStats.map((item) => (
                  <Progress
                    key={item.label}
                    label={item.label}
                    value={formatHours(item.minutes)}
                    percent={stats.total ? (item.minutes / stats.total) * 100 : 0}
                  />
                ))
              ) : (
                <p className="muted">No break-related data for this filter.</p>
              )}
            </Card>
          </section>
        )}

        {!isAgentOnly && tab === "employees" && (
          <section className="grid two">
            <Card title="Role-based access profiles">
              <p className="helperText">Reference guide for what each employee access profile can do. This has been moved from Dashboard to Employees so role management stays in one place.</p>
              <div className="roleProfileGrid">
                {Object.entries(ROLE_ACCESS_PROFILES).map(([key, profile]) => (
                  <div className="roleProfile" key={key}>
                    <strong>{profile.label}</strong>
                    <span>{profile.tasks.join(" · ")}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card title="Add employee">
              <FormGrid>
                <input placeholder="Full name" value={newEmployee.full_name} onChange={(e) => setNewEmployee({ ...newEmployee, full_name: e.target.value })} />
                <input placeholder="Email" value={newEmployee.email} onChange={(e) => setNewEmployee({ ...newEmployee, email: e.target.value })} />
                <input placeholder="Country" value={newEmployee.country} onChange={(e) => setNewEmployee({ ...newEmployee, country: e.target.value })} />
                <select value={newEmployee.lob} onChange={(e) => setNewEmployee({ ...newEmployee, lob: e.target.value })}>{lobs.map((lob) => <option key={lob}>{lob}</option>)}</select>
                <select value={newEmployee.department} onChange={(e) => setNewEmployee({ ...newEmployee, department: e.target.value })}>{departments.map((department) => <option key={department}>{department}</option>)}</select>
                <select value={newEmployee.sub_department} onChange={(e) => setNewEmployee({ ...newEmployee, sub_department: e.target.value })}>{subDepartments.map((subDepartment) => <option key={subDepartment}>{subDepartment}</option>)}</select>
                <input placeholder="Role" value={newEmployee.role} onChange={(e) => setNewEmployee({ ...newEmployee, role: e.target.value })} />
                <input type="time" value={newEmployee.shift_start} onChange={(e) => setNewEmployee({ ...newEmployee, shift_start: e.target.value })} />
                <input type="time" value={newEmployee.shift_end} onChange={(e) => setNewEmployee({ ...newEmployee, shift_end: e.target.value })} />
                <input placeholder="Off days, example: Saturday, Sunday" value={newEmployee.off_days} onChange={(e) => setNewEmployee({ ...newEmployee, off_days: e.target.value })} />
                <button className="primary wide" onClick={saveEmployee}>Save employee</button>
              </FormGrid>
            </Card>
          </section>
        )}

        {!isAgentOnly && tab === "schedule" && (
          <section className="schedulePage">
            <Card title="Employee schedule management">
              <p className="helperText">Edit each employee’s assigned shift, first break, second break, off days, LOB, department, and sub-department. Updates are reflected in the Agent Portal, reporting, payroll review, staffing rules, and Google Sheets when live sync is connected.</p>
              <div className="filterActions">
  <button type="button" className="primary" onClick={saveScheduleChanges}>
    Save Schedule Changes
  </button>
</div>
              
              <Table
                headers={["Employee", "Day", "LOB", "Department", "Sub-Department", "Off Days", "Status", "Shift Start", "Shift End", "First Break", "Second Break", "Total Break Min"]}
                rows={scheduleRows.map(({ employee: e, day, schedule }) => [
                  <strong>{e.full_name}</strong>,
                  day,
                  <select value={e.lob} onChange={(event) => updateEmployeeSchedule(e.id, "lob", event.target.value)}>{lobs.map((lob) => <option key={lob}>{lob}</option>)}</select>,
                  <select value={e.department} onChange={(event) => updateEmployeeSchedule(e.id, "department", event.target.value)}>{departments.map((department) => <option key={department}>{department}</option>)}</select>,
                  <select value={e.sub_department || ""} onChange={(event) => updateEmployeeSchedule(e.id, "sub_department", event.target.value)}>{subDepartments.map((subDepartment) => <option key={subDepartment}>{subDepartment}</option>)}</select>,
                  <input
  value={getEffectiveOffDaysForEmployee(e)}
  readOnly
  placeholder="No off days"
/>,
                  <Badge
  danger={schedule.is_scheduled === false}
  muted={schedule.is_scheduled !== false}
>
  {schedule.is_scheduled === false ? "Off" : "Scheduled"}
</Badge>,
                  <input type="time" value={schedule.shift_start} disabled={!canEditSchedules(selectedEmployee?.access_level || selectedEmployee?.role || "Agent")} onChange={(event) => updateEmployeeSchedule(e.id, "shift_start", event.target.value)} />,
                  <input type="time" value={schedule.shift_end} disabled={!canEditSchedules(selectedEmployee?.access_level || selectedEmployee?.role || "Agent")} onChange={(event) => updateEmployeeSchedule(e.id, "shift_end", event.target.value)} />,
                  <div className="miniTimes"><input type="time" value={schedule.break_start === "Not Available" ? "" : schedule.break_start} onChange={(event) => updateEmployeeSchedule(e.id, "break_start", event.target.value)} /><input type="time" value={schedule.break_end === "Not Available" ? "" : schedule.break_end} onChange={(event) => updateEmployeeSchedule(e.id, "break_end", event.target.value)} /></div>,
                  <div className="miniTimes"><input type="time" value={schedule.second_break_start === "Not Available" ? "" : schedule.second_break_start} onChange={(event) => updateEmployeeSchedule(e.id, "second_break_start", event.target.value)} /><input type="time" value={schedule.second_break_end === "Not Available" ? "" : schedule.second_break_end} onChange={(event) => updateEmployeeSchedule(e.id, "second_break_end", event.target.value)} /></div>,
                  `${Number(e.break_minutes || 60)} min`,
                ])}
              />
            </Card>
          </section>
        )}

        {!isAgentOnly && tab === "time" && (
          <section className="grid split reverse">
            <Card title="Manager / TL editable time log">
              <p className="helperText">Managers and TLs can add new time entries and edit previous time logs for agents. Each saved correction is retained in the approval/audit trail.</p>
              <FormGrid>
                <select
  value={selectedEmployeeId}
  onChange={(e) => setSelectedEmployeeId(e.target.value)}
>
  <option value="">Select employee</option>

  {filteredVisibleEmployees.map((employee) => {
    const employeeId =
      employee.id ||
      employee.employee_id ||
      employee.Employee_ID ||
      "";

    return (
      <option
        key={employeeId || employee.email}
        value={String(employeeId)}
      >
        {employee.full_name}
      </option>
    );
  })}
</select>
                <input
  type="date"
  value={newTime.date}
  max={today}
  onChange={(e) =>
    setNewTime({
      ...newTime,
      date: e.target.value,
    })
  }
/>
                <select
  value={newTime.category}
  onChange={(e) =>
    setNewTime({
      ...newTime,
      category: e.target.value,
    })
  }
>
  <TimeCategoryOptions allowManualOvertime />
</select>
                <input type="time" value={newTime.category_start} onChange={(e) => setNewTime({ ...newTime, category_start: e.target.value })} />
                <input type="time" value={newTime.category_end} onChange={(e) => setNewTime({ ...newTime, category_end: e.target.value })} />
                <input placeholder="Notes" value={newTime.notes} onChange={(e) => setNewTime({ ...newTime, notes: e.target.value })} />
                <button className="primary wide" onClick={saveTime}>Add time entry</button>
                <button type="button" onClick={managerEndSelectedEmployeeShift}>
  End selected agent shift
</button>
              </FormGrid>
            </Card>
            <Card title="Agent Time-Log Integrity Audit — Read Only">
  <p className="helperText">Screening of currently loaded time logs matching the Time filters, up to 45 days back. This is not a complete database-wide audit: unloaded records may change the findings. Review each case before changing hours or payroll.</p>
  <div className="filterActions">
    <strong>{timeLogIntegrityFindings.length} flagged employee-days (up to 100 displayed)</strong>
    <span>Missing post-break Working, unclosed Working, or later edits</span>
  </div>
  <div style={{overflowX:"auto"}}>
    <table className="dataTable">
      <thead><tr><th>Employee</th><th>Workday</th><th>Finding</th><th>Working segments</th></tr></thead>
      <tbody>
        {timeLogIntegrityFindings.length === 0 ? (
          <tr><td colSpan={4}>No issues detected in the currently loaded records. This does not certify completeness.</td></tr>
        ) : timeLogIntegrityFindings.map((item) => (
          <tr key={item.employeeId + "|" + item.date}>
            <td>{item.name}</td><td>{item.date}</td>
            <td>{item.issues.join("; ")}</td>
            <td>{item.rows.filter((r) => String(r.category || r.status || "").toLowerCase() === "working").length}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
</Card>
<Card title="Editable previous time logs">
              <p className="helperText">Use this table to correct historical clock-in/out, category, approval, payable status, or notes. Select Save on the corrected row to persist the update.</p>
              <div className="filterActions">
                <label>
                  Recent history
                  <select
                    aria-label="Time log recent history window"
                    value={timeLogLookbackDays}
                    onChange={(event) => setTimeLogLookbackDays(Number(event.target.value))}
                  >
                    <option value={7}>Last 7 days (fastest)</option>
                    <option value={14}>Last 14 days</option>
                  </select>
                </label>
                <label>
                  Search from
                  <input
                    aria-label="Historical time log start date"
                    type="date"
                    value={filters.startDate}
                    max={filters.endDate || undefined}
                    onChange={(event) => setFilters((current) => ({
                      ...current,
                      startDate: event.target.value,
                    }))}
                  />
                </label>
                <label>
                  Through
                  <input
                    aria-label="Historical time log end date"
                    type="date"
                    value={filters.endDate}
                    min={filters.startDate || undefined}
                    onChange={(event) => setFilters((current) => ({
                      ...current,
                      endDate: event.target.value,
                    }))}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setTimeLogLookbackDays(7);
                    setFilters((current) => ({ ...current, startDate: "", endDate: "" }));
                  }}
                >
                  Show Recent
                </button>
              </div>
              <p className="helperText">
                {filters.endDate && !filters.startDate
                  ? `Searching the ${timeLogLookbackDays}-day period ending ${filters.endDate}. Enter a start date for a wider historical range.`
                  : filters.startDate || filters.endDate
                    ? "Historical date search active. Select Show Recent to return to the fast view."
                    : `Showing the last ${timeLogLookbackDays} days by default, plus any still-open shifts. Older records remain in Supabase and can be searched by date.`}
              </p>
              
<div className="filterActions">
  <button type="button" className="primary" onClick={bulkApproveSelectedTimeLogs}>
    Approve Selected
  </button>

  <button type="button" onClick={selectAllFilteredTimeLogs}>
    Select All Loaded Filtered
  </button>

  <button type="button" onClick={clearSelectedTimeLogs}>
    Clear Selection
  </button>
  <select
  value={timeLogTableFilters.category}
  onChange={(e) => setTimeLogTableFilters({ ...timeLogTableFilters, category: e.target.value })}
>
  {["All", ...timeCategories.filter((category) => !isSystemManagedTimeCategory(category))].map((category) => (
  <option key={category} value={category}>
    {category}
  </option>
))}
</select>

<select
  value={timeLogTableFilters.approval}
  onChange={(e) => setTimeLogTableFilters({ ...timeLogTableFilters, approval: e.target.value })}
>
  {["All", "Pending", "Pending Approval", "Approved", "Denied", "Auto Logged"].map((status) => (
    <option key={status}>{status}</option>
  ))}
</select>

<select
  value={timeLogTableFilters.payable}
  onChange={(e) => setTimeLogTableFilters({ ...timeLogTableFilters, payable: e.target.value })}
>
  {["All", "Regular", "Pending Manager Approval", "Approved Payable", "Not Payable"].map((status) => (
  <option key={status}>{status}</option>
))}
</select>

<select
  value={timeLogTableFilters.sortOrder}
    onChange={(e) =>
    setTimeLogTableFilters({
      ...timeLogTableFilters,
      sortOrder: e.target.value,
    })
  }
>
  <option value="newest">
  Newest → Oldest
</option>

<option value="oldest">
  Oldest → Newest
</option>
</select>
</div>

<p className="helperText">
  Showing{" "}
  {editableTimeLogs.length ? timeLogPage * 100 + 1 : 0}–{Math.min((timeLogPage + 1) * 100, editableTimeLogs.length)} of{" "}
  {editableTimeLogs.length} matching loaded time logs.{" "}
  {timeLogLoading ? "Refreshing from Supabase..." : ""}
  {timeLogLoadError ? `Refresh error: ${timeLogLoadError}` : ""}
  {timeLogHistoryHasMore ? " More history is available to load on request." : ""}
</p>
{timeLogHistoryHasMore && !timeLogLoading && (
  <div className="filterActions">
    <button
      type="button"
      className="btn"
      disabled={timeLogLoadingMore}
      onClick={loadMoreManagerTimeLogs}
    >
      {timeLogLoadingMore ? "Loading next 1,000..." : "Load next 1,000 time logs"}
    </button>
    <span className="helperText">Older records remain in Supabase. Loading more will not delete or change them.</span>
  </div>
)}
<div className="filterActions">
  <button type="button" disabled={timeLogPage === 0} onClick={() => setTimeLogPage((page) => Math.max(0, page - 1))}>Previous 100</button>
  <span>Page {timeLogPage + 1} of {Math.max(1, Math.ceil(editableTimeLogs.length / 100))}</span>
  <button type="button" disabled={(timeLogPage + 1) * 100 >= editableTimeLogs.length} onClick={() => setTimeLogPage((page) => page + 1)}>Next 100</button>
</div>
<div
  style={{
    width: "100%",
    overflowX: "auto",
    overflowY: "hidden",
    paddingBottom: "10px",
  }}
>
  <div style={{ minWidth: "1250px" }}>
              <Table
                headers={[
  "Select",
  "Employee",
  "Date",
  "LOB",
  "Category",
  "Start",
  "End",
  "Duration",
  "Daily Hours",
  "Approval",
  "Payable",
  "Notes",
  "Save",
]}
                rows={displayedTimeLogs.map((t) => [
                 <input
  type="checkbox"
  checked={selectedTimeLogIds.includes(
    t.supabase_id || t.id
  )}
  onChange={() =>
    toggleTimeLogSelection(
      t.supabase_id || t.id
    )
  }
/>,
                  <strong>{t.employee_name}</strong>,
                  <input
  type="date"
    value={t.date || today}
  onChange={(event) =>
    editTimeEntryLocal(t.id, "date", event.target.value)
  }
/>,
                  <select
  value={t.category || t.status || "Working"}
  onChange={(event) =>
    editTimeEntryLocal(
      t.id || t.app_log_id,
      "category",
      event.target.value
    )
  }
>
  <TimeCategoryOptions allowManualOvertime />
</select>,

<input
  type="time"
  value={formatLogTimeForInput(
    t.category_start || t.clock_in,
    t,
    employees
  )}
  onChange={(event) =>
    editTimeEntryLocal(
      t.id || t.app_log_id,
      "category_start",
      event.target.value
    )
  }
/>,
<input
  type="time"
    value={formatLogTimeForInput(
    t.category_end || t.clock_out,
    t,
    employees
  )}
  onChange={(event) =>
    editTimeEntryLocal(
      t.id || t.app_log_id,
      "category_end",
      event.target.value
    )
  }
/>,
                  getTimeLogDuration(t, employees),

formatHours(
  timeEntries
    .filter((entry) => {
      const sameEmployee =
        String(
          entry.employee_id || ""
        ) ===
        String(
          t.employee_id || ""
        );

      const entryDate =
        normalizeDateForFilter(
          entry.date ||
            entry.clock_in ||
            entry.category_start ||
            entry.created_at
        );

      const rowDate =
        normalizeDateForFilter(
          t.date ||
            t.clock_in ||
            t.category_start ||
            t.created_at
        );

      const isWorkedTime =
  !isNonWorkedTimeCategory(
    entry.category ||
      entry.status
  );

return (
  sameEmployee &&
  entryDate === rowDate &&
  isWorkedTime
);
    })
    .reduce(
      (total, entry) =>
        total +
        getTimeLogDurationMinutes(
          entry,
          employees
        ),
      0
    )
),

  

<select value={t.approved || "Pending"} onChange={(event) => editTimeEntryLocal(t.id, "approved", event.target.value)}>
                    {["Pending", "Pending Approval", "Approved", "Denied", "Auto Logged"].map((status) => <option key={status}>{status}</option>)}
                  </select>,
                  <input value={t.payable_status || "Regular"} onChange={(event) => editTimeEntryLocal(t.id, "payable_status", event.target.value)} />,
                  <input value={t.notes || ""} onChange={(event) => editTimeEntryLocal(t.id, "notes", event.target.value)} placeholder="Correction notes" />,
                  <button className="primary" onClick={() => saveEditedTimeEntry(t.id)}>Save</button>,
                ])}
                            />
  </div>
</div>
            </Card>
          </section>
        )}

        {!isAgentOnly && tab === "requests" && (
          <section className="requestsPage">
            <div className="grid split reverse">
              <Card title="Submit PTO / VTO / leave"><p className="helperText">PTO, VTO, and sick requests are approved in full days. Select the start and end dates and the app calculates the number of requested days automatically.</p><FormGrid><select
  value={requestEmployeeId}
  onChange={(e) => {
    const employeeId =
      e.target.value;

    setRequestEmployeeId(
      employeeId
    );

    const employee =
      employees.find(
        (item) =>
          String(
            item.id ||
            item.employee_id ||
            ""
          ) ===
          String(employeeId)
      );

    if (employee) {
      setFilters((current) => ({
        ...current,
        employee:
          employee.full_name,
      }));
    }
  }}
>
  <option value="">
    Select employee
  </option>

  {visibleEmployees.map(
    (employee) => (
      <option
        key={
          employee.id ||
          employee.employee_id
        }
        value={
          employee.id ||
          employee.employee_id
        }
      >
        {employee.full_name}
      </option>
    )
  )}
</select><select value={newRequest.type} onChange={(e) => setNewRequest({ ...newRequest, type: e.target.value })}>{REQUEST_TYPE_OPTIONS.map((x) => <option key={x}>{x}</option>)}</select><input type="date" value={newRequest.start_date} onChange={(e) => setNewRequest({ ...newRequest, start_date: e.target.value, end_date: e.target.value })} /><input type="date" value={newRequest.end_date} onChange={(e) => setNewRequest({ ...newRequest, end_date: e.target.value })} /><input type="number" min="0" step="0.25" title="Requests are now approved in full days." value={requestPreview.requestedDays}disabled={true} onChange={(e) => setNewRequest({ ...newRequest, hours: e.target.value })} /><input placeholder="Reason" value={newRequest.reason} onChange={(e) => setNewRequest({ ...newRequest, reason: e.target.value })} /><button className="primary wide" onClick={saveRequest}>Submit request</button></FormGrid></Card>
<div>
  <Card title="Employee Vacation Balance">
  <p className="helperText">
    Use the filters above to review vacation balances by LOB, department,
    sub-department, Manager / TL, employee, or country.
  </p>

  {!isAgentOnly && balanceFilteredEmployees.length > 0 && (
    <div
      style={{
        display: "flex",
        gap: "8px",
        flexWrap: "wrap",
        marginBottom: "12px",
      }}
    >
      <button
        type="button"
        onClick={() =>
          setSelectedBalanceEmployeeIds(
            balanceFilteredEmployees
              .map((employee) => getBalanceEmployeeId(employee))
              .filter(Boolean)
          )
        }
      >
        Select All Filtered
      </button>

      <button
        type="button"
        onClick={() => setSelectedBalanceEmployeeIds([])}
      >
        Clear Selection
      </button>

      <span className="helperText">
        {balanceFilteredEmployees.length} employee(s) match current filters
      </span>
    </div>
  )}

  {!isAgentOnly && balanceFilteredEmployees.length > 0 && (
  <details
    style={{
      marginBottom: "14px",
      border: "1px solid #dce9e3",
      borderRadius: "10px",
      padding: "10px 12px",
      background: "#ffffff",
    }}
  >
    <summary
      style={{
        cursor: "pointer",
        fontWeight: "600",
      }}
    >
      {selectedBalanceEmployeeIds.length > 0
        ? `${selectedBalanceEmployeeIds.length} employee(s) selected`
        : `Select employees (${balanceFilteredEmployees.length} available)`}
    </summary>


    <div
      style={{
        marginTop: "10px",
        maxHeight: "180px",
        overflowY: "auto",
        display: "grid",
        gridTemplateColumns:
          "repeat(auto-fit, minmax(170px, 1fr))",
        gap: "6px",
      }}
    >
      {balanceFilteredEmployees.map((employee) => {
        const employeeId =
          getBalanceEmployeeId(employee);

        const employeeName = String(
          employee.full_name ||
            employee.name ||
            employee.email ||
            employeeId
        ).trim();

        const checked =
          selectedBalanceEmployeeIds.includes(
            employeeId
          );

        return (
          <label
            key={employeeId}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              cursor: "pointer",
              padding: "6px",
            }}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() => {
                setSelectedBalanceEmployeeIds(
                  (current) =>
                    current.includes(employeeId)
                      ? current.filter(
                          (id) =>
                            id !== employeeId
                        )
                      : [
                          ...current,
                          employeeId,
                        ]
                );
              }}
            />

            <span>{employeeName}</span>
          </label>
        );
      })}
    </div>
  </details>
)}

  {displayedBalanceEmployees.length === 0 ? (
    <p className="helperText">
      No employees match the current filters.
    </p>
  ) : (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
        gap: "12px",
      }}
    >
      {displayedBalanceEmployees.map((employee) => {
        const employeeId = getBalanceEmployeeId(employee);

        const employeeName = String(
          employee.full_name ||
          employee.name ||
          employee.email ||
          employeeId
        ).trim();

        const entitlement = Number(
          employee.vacation_entitlement_days ?? 0
        );

        const taken = Number(
          employee.vacation_taken_days ?? 0
        );

        const available = Number(
          employee.pto_balance_days ??
          employee.available_days ??
          entitlement - taken
        );

        const employeeDepartment = String(
          employee.department || ""
        ).trim();

        const employeeSubDepartment = String(
          employee.sub_department ||
          employee.subDepartment ||
          ""
        ).trim();

        const employeeLeader = String(
          employee.team_leader ||
          employee.supervisor ||
          employee.manager ||
          ""
        ).trim();

        return (
          <div
            key={employeeId}
            style={{
              padding: "12px",
              borderRadius: "10px",
              background: "#f6fbf8",
              border: "1px solid #dce9e3",
            }}
          >
            <strong style={{ display: "block" }}>
              {employeeName}
            </strong>

            <div
              className="helperText"
              style={{ marginBottom: "10px" }}
            >
              {[
                employeeDepartment,
                employeeSubDepartment,
                employeeLeader,
              ]
                .filter(Boolean)
                .join(" • ")}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: "8px",
              }}
            >
              <div>
                <small>Entitlement</small>
                <strong style={{ display: "block" }}>
                  {entitlement} day(s)
                </strong>
              </div>

              <div>
                <small>Taken / Approved</small>
                <strong style={{ display: "block" }}>
                  {taken} day(s)
                </strong>
              </div>

              <div>
                <small>Available</small>
                <strong style={{ display: "block" }}>
                  {ptoAvailabilityText(employee, available)}
                </strong>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  )}
</Card>

  <details style={{ marginTop: "12px" }}>
    <summary
      style={{
        cursor: "pointer",
        fontWeight: "700",
        padding: "12px",
      }}
    >
      View Request History
    </summary>

    <Card title="Request history">
      <Table
        headers={[
  "Employee",
  "Type",
  "Dates",
  "Days",
  "Current Balance",
  "After Approval",
  "Status",
  "Action"
]}
rows={filteredRequests.map((r) => [
  r.employee_name,
  r.type,
  `${r.start_date} to ${r.end_date}`,
  `${requestDaysValue(r)} day(s)`,
  r.current_balance ?? "N/A",
  r.projected_balance ?? "N/A",
  <Badge>{r.status}</Badge>,
  String(r.status || "").toLowerCase() === "approved" &&
  [
  "PTO",
  "PTO - Planned",
  "PTO - Unplanned",
  "VTO",
  "VTO - Planned",
  "VTO - Unplanned",
  "Sick Leave",
].includes(r.type)? (
    <button
      type="button"
      className="btn"
      onClick={() => cancelApprovedRequest(r)}
    >
      Cancel
    </button>
  ) : (
    "—"
  )
])}
      />
    </Card>
  </details>
</div>            </div>
            <Card title="Leave planning calendar and staffing capacity">
              <p className="helperText">Select a date to preview rule capacity by the current filters. Green dates are available by staffing rules; red dates may exceed PTO/VTO/Sick limits or minimum staffing.</p>
              <div
  style={{
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    margin: "14px 0",
  }}
>
  <button
    type="button"
    className="btn"
    onClick={() =>
      setCalendarMonthOffset(
        (current) => current - 1
      )
    }
  >
    ← Previous Month
  </button>

  <strong
    style={{
      fontSize: "16px",
      textAlign: "center",
    }}
  >
    {requestCalendar?.monthLabel}
  </strong>

  <button
    type="button"
    className="btn"
    onClick={() =>
      setCalendarMonthOffset(
        (current) => current + 1
      )
    }
  >
    Next Month →
  </button>
</div>
              <RequestCapacityCalendar calendar={requestCalendar} onSelectDate={(dateKey) => {
  setCalendarDetailDate(dateKey);

  setNewRequest({
    ...newRequest,
    start_date: dateKey,
    end_date: dateKey,
  });
}} selectedDate={newRequest.start_date} />
            </Card>
            {calendarDetailDate && (
  <div
    style={{
      position: "fixed",
      inset: 0,
      background: "rgba(0, 0, 0, 0.45)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 9999,
      padding: "20px",
    }}
    onClick={() => setCalendarDetailDate(null)}
  >
    <div
      style={{
        width: "100%",
        maxWidth: "560px",
        maxHeight: "80vh",
        overflowY: "auto",
        background: "white",
        borderRadius: "16px",
        padding: "24px",
        boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "16px",
          marginBottom: "16px",
        }}
      >
        <div>
          <h3 style={{ margin: 0 }}>
            Approved Time Off
          </h3>

          <p
            className="muted"
            style={{ margin: "4px 0 0" }}
          >
            {calendarDetailDate}
          </p>
        </div>

        <button
          type="button"
          className="btn"
          onClick={() => setCalendarDetailDate(null)}
        >
          Close
        </button>
      </div>

      {calendarDateApprovedRequests.length === 0 ? (
        <p className="muted">
          No approved PTO, VTO, or Sick Leave for this date.
        </p>
      ) : (
        <div
          style={{
            display: "grid",
            gap: "10px",
          }}
        >
          {calendarDateApprovedRequests.map((request) => (
            <div
              key={request.id}
              style={{
                border: "1px solid #dfe8e4",
                borderRadius: "12px",
                padding: "14px",
              }}
            >
              <strong>
                {request.employee_name || "Employee"}
              </strong>

              <div style={{ marginTop: "5px" }}>
                {request.type}
              </div>

              <div
                className="muted"
                style={{ marginTop: "4px" }}
              >
                {formatDateOnly(request.start_date)}
                {" → "}
                {formatDateOnly(
                  request.end_date || request.start_date
                )}
              </div>
              <button
  type="button"
  className="btn"
  style={{
    marginTop: "12px",
    width: "100%",
  }}
  onClick={() => cancelApprovedRequest(request)}
>
  Cancel Approved Request
</button>
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
)}
          </section>
        )}

        {!isAgentOnly && tab === "manager" && (
          <section className="grid two">
            <Card title="Approvals Queue - Time-Off & Schedule Requests">
              <p className="helperText">Use this queue for requests submitted by employees, including PTO, VTO, Sick Leave, Paid Leave, Unpaid Leave, Schedule Change, and OT requests submitted as a formal request. Approval updates the Requests tab, creates an Approvals audit record, and deducts balances when applicable.</p>
              {requests.filter((r) => ["Pending", "Pending Manager Approval"].includes(r.status)).length ? requests.filter((r) => ["Pending", "Pending Manager Approval"].includes(r.status)).map((r) => <Approval key={r.id} title={r.employee_name} detail={`${r.type} · ${formatDateOnly(r.start_date)} to ${formatDateOnly(r.end_date)} · ${requestDaysValue(r).toFixed(1)} day(s) · Current: ${r.current_balance ?? "N/A"} day(s) · After: ${r.projected_balance ?? "N/A"} day(s)`} approve={() => setRequestStatus(r.id, "Approved")} deny={() => setRequestStatus(r.id, "Denied")} />) : <p className="muted">No pending employee requests at this time.</p>}
            </Card>

<div className="manager-side-column">

  <div>
    <Card title="Leave planning calendar">
  <p className="helperText">
    Review staffing capacity while processing time-off requests.
  </p>

  <div
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "8px",
      margin: "10px 0",
    }}
  >
    <button
      type="button"
      className="btn"
      onClick={() =>
        setCalendarMonthOffset((current) => current - 1)
      }
    >
      ← Previous
    </button>

    <strong style={{ fontSize: "14px", textAlign: "center" }}>
      {requestCalendar?.monthLabel}
    </strong>

    <button
      type="button"
      className="btn"
      onClick={() =>
        setCalendarMonthOffset((current) => current + 1)
      }
    >
      Next →
    </button>
  </div>

  <RequestCapacityCalendar
  calendar={requestCalendar}
  onSelectDate={(dateKey) => {
    setCalendarDetailDate(dateKey);
  }}
  selectedDate={calendarDetailDate}
/>
</Card>

{calendarDetailDate && (
  <div
    style={{
      position: "fixed",
      inset: 0,
      background: "rgba(0, 0, 0, 0.45)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 9999,
      padding: "20px",
    }}
    onClick={() => setCalendarDetailDate(null)}
  >
    <div
      style={{
        width: "100%",
        maxWidth: "560px",
        maxHeight: "80vh",
        overflowY: "auto",
        background: "white",
        borderRadius: "16px",
        padding: "24px",
        boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "16px",
          marginBottom: "16px",
        }}
      >
        <div>
          <h3 style={{ margin: 0 }}>
            Approved Time Off
          </h3>

          <p
            className="muted"
            style={{ margin: "4px 0 0" }}
          >
            {calendarDetailDate}
          </p>
        </div>

        <button
          type="button"
          className="btn"
          onClick={() =>
            setCalendarDetailDate(null)
          }
        >
          Close
        </button>
      </div>

      {calendarDateApprovedRequests.length === 0 ? (
        <p className="muted">
          No approved PTO, VTO, or Sick Leave for this date.
        </p>
      ) : (
        <div
          style={{
            display: "grid",
            gap: "10px",
          }}
        >
          {calendarDateApprovedRequests.map(
            (request) => (
              <div
                key={request.id}
                style={{
                  border: "1px solid #dfe8e4",
                  borderRadius: "12px",
                  padding: "14px",
                }}
              >
                <strong>
                  {request.employee_name ||
                    "Employee"}
                </strong>

                <div style={{ marginTop: "5px" }}>
                  {request.type}
                </div>

                <div
                  className="muted"
                  style={{ marginTop: "4px" }}
                >
                  {formatDateOnly(
                    request.start_date
                  )}
                  {" → "}
                  {formatDateOnly(
                    request.end_date ||
                      request.start_date
                  )}
                </div>

                <button
                  type="button"
                  className="btn"
                  style={{
                    marginTop: "12px",
                    width: "100%",
                  }}
                  onClick={() =>
                    cancelApprovedRequest(
                      request
                    )
                  }
                >
                  Cancel Approved Request
                </button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  </div>
)}

  <details style={{ marginTop: "12px" }}>
    <summary
      style={{
        cursor: "pointer",
        fontWeight: "700",
        padding: "10px 0",
      }}
    >
      Time Log / Overtime Exception Data
    </summary>

    <Card title="Time Log / Overtime Exception Data Backed Up">
      <p className="helperText">
        Time log and overtime records remain available for audit purposes.
      </p>

      <Table
        headers={[
          "Employee",
          "Category",
          "Date",
          "Status",
          "Backup",
        ]}
        rows={timeEntries
          .filter((t) => t.approved === "Pending")
          .slice(0, 8)
          .map((t) => [
            t.employee_name,
            t.category,
            formatDateOnly(t.date),
            t.approved,
            "Retained",
          ])}
      />
    </Card>
  </details>
</div>

</div>
          </section>
        )}

        {!isAgentOnly && canAccess(userRole, "payroll", currentUser) && tab === "payroll" && (
  <section className="reportingPage">
    <div className="reportHeader">
      <div>
        <h2>Payroll Review</h2>
        <p>
          Review employee time logs by
          semi-monthly payroll period.
          Salary and payment amounts are
          intentionally excluded.
        </p>
      </div>

      <div className="reportControls">
  <label>
    Month
    <input
      type="month"
      value={payrollMonth}
      onChange={(event) =>
        setPayrollMonth(
          event.target.value
        )
      }
    />
  </label>

  <label>
    Pay Period
    <select
      value={payrollPeriod}
      onChange={(event) =>
        setPayrollPeriod(
          event.target.value
        )
      }
    >
      <option value="first">
        1st Half · 1–15
      </option>

      <option value="second">
        2nd Half · 16–End
      </option>
    </select>
  </label>

  <label>
  Start Date
  <input
    type="date"
    value={payrollStartDate}
    max={payrollEndDate || undefined}
    onChange={(event) => {
      const value = event.target.value;

      setPayrollStartDate(value);

      if (
        payrollEndDate &&
        value > payrollEndDate
      ) {
        setPayrollEndDate(value);
      }
    }}
  />
</label>

<label>
  End Date
  <input
    type="date"
    value={payrollEndDate}
    min={payrollStartDate || undefined}
    onChange={(event) => {
      const value = event.target.value;

      setPayrollEndDate(value);

      if (
        payrollStartDate &&
        value < payrollStartDate
      ) {
        setPayrollStartDate(value);
      }
    }}
  />
</label>

  <label>
    LOB
    <select
      value={filters.lob}
      onChange={(event) =>
        setFilters((current) => ({
          ...current,
          lob: event.target.value,
          department: "All",
          subDepartment: "All",
          teamLeader: "All",
          employee: "All",
        }))
      }
    >
      {lobOptions.map((lob) => (
        <option
          key={lob}
          value={lob}
        >
          {lob}
        </option>
      ))}
    </select>
  </label>

  <label>
    Country
    <select
      value={filters.country}
      onChange={(event) =>
        setFilters((current) => ({
          ...current,
          country: event.target.value,
          teamLeader: "All",
          employee: "All",
        }))
      }
    >
      {countryOptions.map((country) => (
        <option
          key={country}
          value={country}
        >
          {country}
        </option>
      ))}
    </select>
  </label>

  <label>
    Manager / TL
    <select
      value={filters.teamLeader}
      onChange={(event) =>
        setFilters((current) => ({
          ...current,
          teamLeader:
            event.target.value,
          employee: "All",
        }))
      }
    >
      {teamLeaderOptions.map(
        (leader) => (
          <option
            key={leader}
            value={leader}
          >
            {leader}
          </option>
        )
      )}
    </select>
  </label>

  <button
    type="button"
    className="btn"
    onClick={() =>
      setFilters((current) => ({
        ...current,
        lob: "All",
        department: "All",
        subDepartment: "All",
        teamLeader: "All",
        employee: "All",
        country: "All",
      }))
    }
  >
    Reset Payroll Filters
  </button>
</div>
    </div>

    <div className="reportMiniGrid">
      <Info
        label="Period Start"
        value={
          payrollDateRange.startDate
        }
      />

      <Info
        label="Period End"
        value={
          payrollDateRange.endDate
        }
      />

      <Info
  label="Time Log Records"
  value={
    payrollLogsLoading
      ? "Loading..."
      : payrollLogsError
        ? "Load failed"
        : payrollTimeEntries.length
  }
/>
    </div>
    {!isPayrollDateRangeSafe && (
  <div
    style={{
      margin: "12px 0",
      padding: "12px 14px",
      border: "1px solid #e0b44c",
      borderRadius: "10px",
      background: "#fff8e6",
    }}
  >
    <strong
      style={{
        display: "block",
        marginBottom: "4px",
      }}
    >
      Invalid Payroll date range
    </strong>

    <span>
      {payrollRangeValidation.reason}
    </span>
  </div>
)}
{payrollLogsError && (
  <div role="alert" style={{ margin: "12px 0", padding: "12px 14px", border: "1px solid #b91c1c", borderRadius: 10 }}>
    <strong>Payroll data could not be loaded. The figures below are not available for reconciliation.</strong>
    <p>{payrollLogsError}</p>
    <button type="button" onClick={() => setPayrollLoadRetry((value) => value + 1)}>
      Retry Payroll Load
    </button>
  </div>
)}
{payrollLogsLoading && (
  <p role="status" className="helperText">
    Retrieving payroll records for the selected period. Please do not review totals until loading completes.
  </p>
)}
<div className="payrollExportActions">
  {canExportPayrollCsv(userRole) && (<>
  <button
    type="button"
    className="btn"
    onClick={
      exportPayrollCurrentViewCsv
    }
  >
    <Download size={16} />
    Current View CSV
  </button>

  <button
    type="button"
    className="btn"
    onClick={
      exportPayrollCountryCsv
    }
  >
    <Download size={16} />
    Country CSV
  </button>

  <button
    type="button"
    className="btn"
    onClick={
      exportPayrollAllCsv
    }
  >
    <Download size={16} />
    All Payroll CSV
  </button>
  </>)}

  <button
  type="button"
  className="primary"
  onClick={() => {
    setPayrollReviewRecipients(
      []
    );

    setPayrollReviewModalOpen(
      true
    );
  }}
>
  <FileCheck size={16} />
  Send for Review
</button>
</div>
    {!payrollLogsLoading && !payrollLogsError && <Card
      title={`Payroll Period · ${payrollDateRange.label}`}
    >
      <Table
  headers={[
    "Employee",
    "Country",
    "Scheduled",
    "Logged",
    "Payable",
    "Time %",
    "PTO",
    "Sick",
    "VTO",
    "Unpaid",
    "Missing",
    "Outside",
    "OT",
    "Holiday",
    "Holiday Rule",
"Status",
"Details",
  ]}
  rows={payrollEmployeePeriodSummary.map(
    (employee) => [
      employee.employeeName,

      employee.country,

      `${employee.scheduledHours.toFixed(
        2
      )}h`,

      `${employee.loggedHours.toFixed(
        2
      )}h`,

      `${employee.totalPayableHours.toFixed(
  2
)}h`,

      `${employee.timeAttendancePercent.toFixed(
        1
      )}%`,

      `${employee.ptoHours.toFixed(
        2
      )}h`,

      `${employee.sickHours.toFixed(
        2
      )}h`,

      `${employee.vtoHours.toFixed(
        2
      )}h`,

      `${employee.unpaidLeaveHours.toFixed(
        2
      )}h`,

      `${employee.missingHours.toFixed(
        2
      )}h`,

      `${employee.overtimeHours.toFixed(
  2
)}h`,

`${employee.approvedOvertimeHours.toFixed(
  2
)}h`,

employee.holidayNames.length
  ? `${employee.holidayNames.join(
      ", "
    )} · ${
      (
        employee.holidayCreditHours +
        employee.holidayWorkedHours
      ).toFixed(2)
    }h`
  : "—",

      employee.holidayRules.length
        ? employee.holidayRules.join(
            ", "
          )
        : "—",

      (() => {
  const payrollDays =
    employee.dailyRows || [];

  const criticalDays =
    payrollDays.filter(
      (day) =>
        day.status === "Critical Review"
    ).length;

  const reviewDays =
    payrollDays.filter(
      (day) =>
        day.status === "Review"
    ).length;

  const minorVarianceDays =
    payrollDays.filter(
      (day) =>
        day.status === "Minor Variance"
    ).length;

  const reviewedReconciledDays =
    payrollDays.filter(
      (day) =>
        day.status ===
        "Reviewed & Reconciled"
    ).length;

  const daySummary = [
    criticalDays > 0
      ? `${criticalDays} critical`
      : "",
    reviewDays > 0
      ? `${reviewDays} review`
      : "",
    minorVarianceDays > 0
      ? `${minorVarianceDays} minor variance`
      : "",
    reviewedReconciledDays > 0
      ? `${reviewedReconciledDays} reviewed & reconciled`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div>
      <div>
        <strong>
          {employee.status}
        </strong>
      </div>

      {daySummary && (
        <div>
          {daySummary}
        </div>
      )}

      {employee.status !==
        "Reviewed & Reconciled" &&
        employee.reviewReasons.length >
          0 && (
          <div>
            {employee.reviewReasons.join(
              ", "
            )}
          </div>
        )}
    </div>
  );
})(),

        <button
  type="button"
  className="btn"
  onClick={() =>
    setPayrollDetailEmployeeId(
      employee.employeeId
    )
  }
>
  View
</button>,

    ]
  )}
/>
    </Card>}
    {!payrollLogsLoading && !payrollLogsError && payrollDetailEmployee && (
  <PayrollDetailModal
  employee={
    payrollDetailEmployee
  }
  periodLabel={
    payrollDateRange.label
  }
  onExport={() =>
    exportPayrollEmployeeCsv(
      payrollDetailEmployee
    )
  }
  onClose={() =>
    setPayrollDetailEmployeeId("")
  }
/>
)}
  </section>
)}

        {!isAgentOnly && tab === "reporting" && (
          <section className="reportingPage">
            <div className="reportHeader">
              <div>
                <h2>Admin Reporting Center</h2>
                <p>Review productivity, break adherence, overtime, requests, and schedule adherence by LOB, department, and agent.</p>
              </div>
              <div className="reportControls">
                <select value={reportView} onChange={(e) => setReportView(e.target.value)}>
                  <option>LOB</option>
                  <option>Department</option>
                </select>
                <button onClick={exportReportingCsv}><Download size={16} /> Export Summary CSV</button>
              </div>
            </div>
            <Card title="Productivity & Business Utilization">
  <p className="helperText">
    Productivity reporting from{" "}
    {productivityFilters.startDate} through{" "}
    {productivityFilters.endDate}.
    Productive time includes Working and approved
    productive activity. Business Utilization also
    recognizes approved auxiliary business time.
  </p>

  <div
    style={{
      display: "grid",
      gridTemplateColumns:
        "repeat(auto-fit, minmax(150px, 1fr))",
      gap: "12px",
      marginBottom: "18px",
    }}
  >
    <Info
      label="Total Logged"
      value={`${productivitySummary.totalLoggedHours.toFixed(
        2
      )}h`}
    />

    <Info
      label="Productive"
      value={`${productivitySummary.productiveHours.toFixed(
        2
      )}h`}
    />

    <Info
      label="Unproductive"
      value={`${productivitySummary.unproductiveHours.toFixed(
        2
      )}h`}
    />

    <Info
      label="Auxiliary"
      value={`${productivitySummary.auxiliaryHours.toFixed(
        2
      )}h`}
    />

    <Info
      label="Productivity %"
      value={`${productivitySummary.productivityPercentage.toFixed(
        2
      )}%`}
    />

    <Info
      label="Business Utilization %"
      value={`${productivitySummary.businessUtilizationPercentage.toFixed(
        2
      )}%`}
    />

    <Info
      label="Business Utilized"
      value={`${productivitySummary.businessUtilizedHours.toFixed(
        2
      )}h`}
    />
  </div>

  {productivityLoading && (
    <p className="helperText">
      Loading productivity reporting...
    </p>
  )}

  {productivityError && (
    <p
      className="helperText"
      style={{
        color: "#b42318",
        fontWeight: 600,
      }}
    >
      {productivityError}
    </p>
  )}

  {!productivityLoading &&
    !productivityError && (
      <Table
        headers={[
          "Date",
          "Employee",
          "LOB",
          "Department",
          "Logged",
          "Productive",
          "Unproductive",
          "Auxiliary",
          "Productivity %",
          "Business Utilization %",
          "Break",
          "Bathroom",
          "Meeting",
          "Training",
          "Coaching",
"System Issue",
"Details",
]}
        rows={productivityRows.map((row) => [
          row.activity_date || "—",

          row.employee_name || "—",

          row.lob || "—",

          row.department || "—",

          `${Number(
            row.total_logged_hours || 0
          ).toFixed(2)}h`,

          `${Number(
            row.productive_hours || 0
          ).toFixed(2)}h`,

          `${Number(
            row.unproductive_hours || 0
          ).toFixed(2)}h`,

          `${Number(
            row.auxiliary_hours || 0
          ).toFixed(2)}h`,

          `${Number(
            row.productivity_percentage || 0
          ).toFixed(2)}%`,

          `${Number(
            row.business_utilization_percentage ||
              0
          ).toFixed(2)}%`,

          `${Number(
            row.break_hours || 0
          ).toFixed(2)}h`,

          `${Number(
            row.bathroom_hours || 0
          ).toFixed(2)}h`,

          `${Number(
            row.meeting_hours || 0
          ).toFixed(2)}h`,

          `${Number(
            row.training_hours || 0
          ).toFixed(2)}h`,

          `${Number(
  row.coaching_hours || 0
).toFixed(2)}h`,

`${Number(
  row.system_issue_hours || 0
).toFixed(2)}h`,

<button
  type="button"
  className="btn"
  onClick={() =>
    openProductivityDetail(row)
  }
>
  View More
</button>,
])}
      />
    )}
</Card>
{productivityDetailOpen && (
  <div
    style={{
      position: "fixed",
      inset: 0,
      background: "rgba(0,0,0,0.45)",
      zIndex: 9999,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "24px",
    }}
    onClick={() => setProductivityDetailOpen(false)}
  >
    <div
      style={{
        background: "#ffffff",
        borderRadius: "16px",
        width: "min(1200px, 96vw)",
        maxHeight: "90vh",
        overflowY: "auto",
        padding: "24px",
        boxShadow: "0 20px 60px rgba(0,0,0,0.25)",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: "16px",
          alignItems: "flex-start",
          marginBottom: "20px",
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>
            Employee Productivity Deep Dive
          </h2>

          <p style={{ marginTop: "6px" }}>
            <strong>
              {productivityDetailRow?.employee_name || "Employee"}
            </strong>
            {" · "}
            {productivityDetailRow?.activity_date || "—"}
            {" · "}
            {productivityDetailRow?.lob || "—"}
            {" · "}
            {productivityDetailRow?.department || "—"}
          </p>
        </div>

        <button
          type="button"
          className="btn"
          onClick={() => setProductivityDetailOpen(false)}
        >
          Close
        </button>
      </div>

      {productivityDetailLoading && (
        <p>Loading employee details...</p>
      )}

      {productivityDetailError && (
        <p style={{ color: "#b42318" }}>
          {productivityDetailError}
        </p>
      )}

      {!productivityDetailLoading &&
        !productivityDetailError && (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(150px, 1fr))",
                gap: "10px",
                marginBottom: "18px",
              }}
            >
              <div className="metricCard">
                <strong>Total Logged</strong>
                <div>
                  {Number(
                    productivityDetailRow?.total_logged_hours || 0
                  ).toFixed(2)}
                  h
                </div>
              </div>

              <div className="metricCard">
                <strong>Productive</strong>
                <div>
                  {Number(
                    productivityDetailRow?.productive_hours || 0
                  ).toFixed(2)}
                  h
                </div>
              </div>

              <div className="metricCard">
                <strong>Unproductive</strong>
                <div>
                  {Number(
                    productivityDetailRow?.unproductive_hours || 0
                  ).toFixed(2)}
                  h
                </div>
              </div>

              <div className="metricCard">
                <strong>Auxiliary</strong>
                <div>
                  {Number(
                    productivityDetailRow?.auxiliary_hours || 0
                  ).toFixed(2)}
                  h
                </div>
              </div>

              <div className="metricCard">
                <strong>Productivity</strong>
                <div>
                  {Number(
                    productivityDetailRow?.productivity_percentage || 0
                  ).toFixed(2)}
                  %
                </div>
              </div>

              <div className="metricCard">
                <strong>Business Utilization</strong>
                <div>
                  {Number(
                    productivityDetailRow
                      ?.business_utilization_percentage || 0
                  ).toFixed(2)}
                  %
                </div>
              </div>
            </div>

            <h3>Disposition Counts</h3>

            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(140px, 1fr))",
                gap: "10px",
                marginBottom: "22px",
              }}
            >
              <div className="metricCard">
                <strong>All Events</strong>
                <div>{productivityDetailStats.totalEvents}</div>
              </div>

              <div className="metricCard">
                <strong>Bathroom</strong>
                <div>{productivityDetailStats.bathroomCount}</div>
              </div>

              <div className="metricCard">
                <strong>Break</strong>
                <div>{productivityDetailStats.breakCount}</div>
              </div>

              <div className="metricCard">
                <strong>Meeting</strong>
                <div>{productivityDetailStats.meetingCount}</div>
              </div>

              <div className="metricCard">
                <strong>Training</strong>
                <div>{productivityDetailStats.trainingCount}</div>
              </div>

              <div className="metricCard">
                <strong>Coaching</strong>
                <div>{productivityDetailStats.coachingCount}</div>
              </div>

              <div className="metricCard">
                <strong>System Issue</strong>
                <div>{productivityDetailStats.systemIssueCount}</div>
              </div>
            </div>

            <h3>Disposition & Sub-Category Usage</h3>

            <Table
              headers={[
                "Disposition",
                "Sub-Category",
                "Count",
                "Total Time",
                "% of Logged Time",
              ]}
              rows={productivityDetailStats.breakdown.map(
                (item) => {
                  const hours = item.minutes / 60;

                  const totalLogged = Number(
                    productivityDetailRow?.total_logged_hours || 0
                  );

                  const percentage =
                    totalLogged > 0
                      ? (hours / totalLogged) * 100
                      : 0;

                  return [
                    item.status,
                    item.subStatus,
                    item.count,
                    `${hours.toFixed(2)}h`,
                    `${percentage.toFixed(2)}%`,
                  ];
                }
              )}
            />

            <h3 style={{ marginTop: "24px" }}>
              Individual Disposition Entries
            </h3>

            <Table
              headers={[
                "Disposition",
                "Sub-Category",
                "Minutes",
                "Hours",
                "Classification",
                "Auxiliary",
              ]}
              rows={productivityDetailRows.map((log) => [
                log.status || "—",
                log.sub_status || "No sub-category",
                Number(log.duration_minutes || 0).toFixed(0),
                Number(log.duration_hours || 0).toFixed(2),
                log.productivity_classification || "—",
                log.is_auxiliary ? "Yes" : "No",
              ])}
            />
          </>
        )}
    </div>
  </div>
)}
            <Card title="Workforce Adherence & Activity">
  <p className="helperText">
    Live operational reporting for{" "}
    {filters.startDate ||
      filters.endDate ||
      getAppDateKey()}.
    Expected time represents scheduled time
    that should have elapsed through the current
    moment for today, or the full schedule for
    a previous date. Break and Bathroom usage are
    monitored separately.
  </p>

  <div
    style={{
      overflowX: "auto",
      width: "100%",
    }}
  >
    <table
      style={{
        width: "100%",
        borderCollapse: "collapse",
        minWidth: "1650px",
      }}
    >
      <thead>
        <tr>
          <th>Employee</th>
          <th>Department</th>
          <th>Manager / TL</th>
          <th>Schedule</th>
          <th>Expected to Date</th>
          <th>Actual In Schedule</th>
          <th>Adherence</th>
<th>Missing to Date</th>
<th>Late</th>
<th>Expected Break</th>
          <th>Actual Break</th>
          <th>Break Variance</th>
          <th>Bathroom</th>
          <th>Bathroom Events</th>
          <th>Outside Schedule</th>
          <th>Status</th>
        </tr>
      </thead>

      <tbody>
        {liveReportingRows.length === 0 ? (
          <tr>
            <td
              colSpan={16}
              style={{
                textAlign: "center",
                padding: "24px",
              }}
            >
              No workforce reporting data available
              for the selected date and filters.
            </td>
          </tr>
        ) : (
          liveReportingRows.map(
            (employee) => (
              <tr
                key={
                  employee.employeeId ||
                  employee.employeeName
                }
              >
                <td>
                  {employee.employeeName}
                </td>

                <td>
                  {employee.department}
                </td>

                <td>
                  {employee.managerTl}
                </td>

                <td>
                  {employee.scheduleLabel}
                </td>

                <td>
                  {formatHours(
                    employee.expectedToDateMinutes
                  )}
                </td>

                <td>
                  {formatHours(
                    employee.actualInScheduleMinutes
                  )}
                </td>

                <td>
                  <strong>
                    {!employee.approvedAbsence &&
employee.expectedToDateMinutes > 0
  ? `${employee.adherencePercent.toFixed(
      1
    )}%`
  : "—"}
                  </strong>
                </td>

                <td>
  {employee.approvedAbsence
    ? "—"
    : formatMinutes(
        employee.missingToDateMinutes
      )}
</td>

<td>
  {!employee.lateApplicable
    ? "—"
    : employee.lateIsLive
    ? `${formatMinutes(
        employee.lateMinutes
      )} · Live`
    : formatMinutes(
        employee.lateMinutes
      )}
</td>

<td>
  {employee.approvedAbsence
    ? "—"
    : formatMinutes(
        employee.expectedBreakMinutes
      )}
</td>

                <td>
                  {formatMinutes(
                    employee.actualBreakMinutes
                  )}
                </td>

                <td>
                  {employee.breakVarianceMinutes >
                  0
                    ? `+${formatMinutes(
                        employee.breakVarianceMinutes
                      )}`
                    : formatMinutes(
                        employee.breakVarianceMinutes
                      )}
                </td>

                <td>
                  {formatMinutes(
                    employee.bathroomMinutes
                  )}
                </td>

                <td>
                  {employee.bathroomEvents}
                </td>

                <td>
                  {formatMinutes(
                    employee.outsideScheduleMinutes
                  )}
                </td>

                <td>
                  {employee.status}
                </td>
              </tr>
            )
          )
        )}
      </tbody>
    </table>
  </div>
</Card>
            <Card title="Daily Attendance Headcount">
  <p className="helperText">
  Scheduled headcount classified as Logged In,
  Holiday, Approved Absence, or Unjustified No Login
  for the selected date. Attendance Compliance includes
  logged-in employees, applicable country holidays,
  and employees with approved leave.
</p>

  <div className="reportMiniGrid">
    <Info
      label="Report Date"
      value={attendanceHeadcount.reportDate}
    />

    <Info
      label="Scheduled"
      value={attendanceHeadcount.scheduled}
    />

    <Info
      label="Logged In"
      value={attendanceHeadcount.loggedIn}
    />
    <Info
  label="Holiday"
  value={attendanceHeadcount.holiday}
/>

    <Info
      label="Approved Absence"
      value={attendanceHeadcount.approvedAbsence}
    />

    <Info
      label="Unjustified No Login"
      value={attendanceHeadcount.noLogin}
    />

    <Info
      label="Attendance Compliance"
      value={`${attendanceHeadcount.attendancePercent}%`}
    />
  </div>

  <Table
    headers={[
  "Department",
  "Scheduled",
  "Logged In",
  "Holiday",
  "Approved Absence",
  "Unjustified",
  "Compliance",
  "Details",
]}
    rows={attendanceHeadcount.departments.map(
      (row) => [
        row.department,
row.scheduled,
row.loggedIn,
row.holiday,
row.approvedAbsence,
row.noLogin,
        `${row.attendancePercent}%`,

        <button
          type="button"
          className="btn"
          onClick={() => {
            if (
              attendanceDetailDepartment ===
              row.department
            ) {
              setAttendanceDetailDepartment("");
              return;
            }

            setAttendanceDetailDepartment(
              row.department
            );

            setAttendanceDetailView(
              "Scheduled"
            );
          }}
        >
          {attendanceDetailDepartment ===
          row.department
            ? "Hide"
            : "View"}
        </button>,
      ]
    )}
  />

  {selectedAttendanceDepartment && (
    <div
      style={{
        marginTop: "18px",
        paddingTop: "18px",
        borderTop: "1px solid #dce9e3",
      }}
    >
      <h3>
        {selectedAttendanceDepartment.department}
        {" — "}Attendance Details
      </h3>

      <div
        className="attendanceDetailFilters"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "8px",
          marginBottom: "14px",
        }}
      >
        <button
          type="button"
          className={
            attendanceDetailView === "Scheduled"
              ? "primary"
              : "btn"
          }
          onClick={() =>
            setAttendanceDetailView("Scheduled")
          }
        >
          Scheduled (
          {selectedAttendanceDepartment.scheduled})
        </button>

        <button
          type="button"
          className={
            attendanceDetailView === "Logged In"
              ? "primary"
              : "btn"
          }
          onClick={() =>
            setAttendanceDetailView("Logged In")
          }
        >
          Logged In (
          {selectedAttendanceDepartment.loggedIn})
        </button>

        <button
  type="button"
  className={
    attendanceDetailView === "Holiday"
      ? "primary"
      : "btn"
  }
  onClick={() =>
    setAttendanceDetailView("Holiday")
  }
>
  Holiday (
  {selectedAttendanceDepartment.holiday})
</button>

        <button
          type="button"
          className={
            attendanceDetailView ===
            "Approved Absence"
              ? "primary"
              : "btn"
          }
          onClick={() =>
            setAttendanceDetailView(
              "Approved Absence"
            )
          }
        >
          Approved Absence (
          {
            selectedAttendanceDepartment
              .approvedAbsence
          }
          )
        </button>

        <button
          type="button"
          className={
            attendanceDetailView === "No Login"
              ? "primary"
              : "btn"
          }
          onClick={() =>
            setAttendanceDetailView("No Login")
          }
        >
          Unjustified No Login (
          {selectedAttendanceDepartment.noLogin})
        </button>
      </div>

      <Table
        headers={[
  "Employee",
  "Status",
  "Holiday",
  "Scheduled",
  "Tracked",
  "Time Attendance",
  "Access Level",
  "Sub-Department",
  "LOB",
  "Country",
  "Email",
]}
        rows={selectedAttendanceEmployees.map(
          (employee) => [
            employee.name,

            employee.attendanceStatus ===
            "Approved Absence"
              ? `${employee.approvedAbsenceType} — Approved`
              : employee.attendanceStatus,

              employee.holidayName || "—",

            `${Number(
              employee.scheduledHours || 0
            ).toFixed(2)}h`,

            `${Number(
              employee.trackedHours || 0
            ).toFixed(2)}h`,

            `${Number(
              employee.timeAttendancePercent || 0
            ).toFixed(2)}%`,

            employee.accessLevel ||
              "Employee",

            employee.subDepartment ||
              "N/A",

            employee.lob ||
              "N/A",

            employee.country ||
              "N/A",

            employee.email ||
              "N/A",
          ]
        )}
      />
    </div>
  )}
</Card>
            <section className="reportGrid">
  {reportingSummary.map((group) => (
    <div
      className="reportCard"
      key={group.groupName}
    >
      <div className="reportCardHead">
        <div>
          <span>{reportView}</span>

          <strong>
            {group.groupName}
          </strong>
        </div>

        <Badge
          danger={
            group.health ===
            "Needs Attention"
          }
          muted={
            group.health ===
            "Healthy"
          }
        >
          {group.health}
        </Badge>
      </div>

      <div className="reportMiniGrid">
        <Info
          label="Headcount"
          value={group.headcount}
        />

        <Info
          label="Scheduled"
          value={group.scheduledCount}
        />

        <Info
          label="Logged In"
          value={group.loggedInCount}
        />

        <Info
          label="Approved Absence"
          value={group.approvedAbsenceCount}
        />

        <Info
          label="Avg. Adherence"
          value={`${group.averageAdherence.toFixed(
            1
          )}%`}
        />

        <Info
          label="Late"
          value={group.lateCount}
        />

        <Info
          label="Expected Break"
          value={formatMinutes(
            group.expectedBreakMinutes
          )}
        />

        <Info
          label="Actual Break"
          value={formatMinutes(
            group.actualBreakMinutes
          )}
        />

        <Info
          label="Break Variance"
          value={`${
            group.breakVarianceMinutes > 0
              ? "+"
              : ""
          }${formatMinutes(
            group.breakVarianceMinutes
          )}`}
        />

        <Info
          label="Bathroom"
          value={formatMinutes(
            group.bathroomMinutes
          )}
        />

        <Info
          label="Bathroom Events"
          value={group.bathroomEvents}
        />

        <Info
          label="Outside Schedule"
          value={formatMinutes(
            group.outsideScheduleMinutes
          )}
        />

        <Info
          label="Needs Review"
          value={group.needsReview}
        />

        <Info
          label="Pending Requests"
          value={group.pendingRequests}
        />
      </div>

      <Progress
        label="Average Schedule Adherence"
        value={`${group.averageAdherence.toFixed(
          1
        )}%`}
        percent={Math.min(
          100,
          group.averageAdherence
        )}
      />
    </div>
  ))}
</section>
            
          </section>
        )}

        {!isAgentOnly && tab === "rules" && (
          <section className="rulesPage">
            <section className="grid two">
              <Card title="Manage LOBs">
                <p className="helperText">Add or remove Lines of Business so managers can assign employees, reports, and staffing rules without editing the code.</p>
                <div className="inlineForm">
                  <input placeholder="Example: GoDay, Lending Creative, New Client" value={newLob} onChange={(e) => setNewLob(e.target.value)} />
                  <button className="primary" onClick={addLob}>Add LOB</button>
                </div>
                <div className="chipList">{lobs.map((lob) => <span className="chip" key={lob}>{lob}<button onClick={() => deleteLob(lob)}>×</button></span>)}</div>
              </Card>
              <Card title="Manage Departments">
                <p className="helperText">Add departments used for scheduling, reporting, PTO/VTO limits, and payroll tracking.</p>
                <div className="inlineForm">
                  <input placeholder="Example: Operations, QA, Training, HR" value={newDepartment} onChange={(e) => setNewDepartment(e.target.value)} />
                  <button className="primary" onClick={addDepartment}>Add Department</button>
                </div>
                <div className="chipList">{departments.map((department) => <span className="chip" key={department}>{department}<button onClick={() => deleteDepartment(department)}>×</button></span>)}</div>
              </Card>
              <Card title="Manage Operations Sub-Departments">
                <p className="helperText">Use sub-departments to filter agents within Operations, such as Customer Service, Collections, CLS, Documents, and SME.</p>
                <div className="inlineForm">
                  <input placeholder="Example: CLS, Documents, SME" onKeyDown={(e) => { if (e.key === "Enter") { addSubDepartment(e.currentTarget.value); e.currentTarget.value = ""; } }} />
                  <button className="primary" onClick={(e) => { const input = e.currentTarget.parentElement.querySelector("input"); addSubDepartment(input.value); input.value = ""; }}>Add Sub-Department</button>
                </div>
                <div className="chipList">{subDepartments.map((subDepartment) => <span className="chip" key={subDepartment}>{subDepartment}<button onClick={() => deleteSubDepartment(subDepartment)}>×</button></span>)}</div>
              </Card>
            </section>

            <Card title="Attendance Email Automation Settings">
              <p className="helperText">Attendance emails are queued in Google Sheets when time is logged. Apps Script should send rows from emailQueue where Status is Pending Send. This avoids sending emails directly from the React app.</p>
              <div className="describedForm">
                <DescribedField title="Enable Attendance Emails" description="When enabled, the app creates emailQueue rows after attendance/time logs are saved.">
                  <select
                    value={attendanceEmailSettings.enabled ? "Enabled" : "Disabled"}
                    onChange={(e) => setAttendanceEmailSettings({ ...attendanceEmailSettings, enabled: e.target.value === "Enabled" })}
                  >
                    <option>Enabled</option>
                    <option>Disabled</option>
                  </select>
                </DescribedField>
                <DescribedField title="Delivery Mode" description="Daily Summary is recommended to avoid manager email spam. The queue row is created and Apps Script handles the send process.">
                  <select
                    value={attendanceEmailSettings.deliveryMode}
                    onChange={(e) => setAttendanceEmailSettings({ ...attendanceEmailSettings, deliveryMode: e.target.value })}
                  >
                    <option>Daily Summary</option>
                    <option>First Log Alert</option>
                    <option>Manual Review Only</option>
                  </select>
                </DescribedField>
                <DescribedField title="Daily Send Time" description="Recommended daily send time for Apps Script processing of pending attendance reports.">
                  <input
                    type="time"
                    value={attendanceEmailSettings.sendTime}
                    onChange={(e) => setAttendanceEmailSettings({ ...attendanceEmailSettings, sendTime: e.target.value })}
                  />
                </DescribedField>
                <DescribedField title="Recipient Groups" description="Choose who receives attendance summaries. Manager and TL use each employee profile fields.">
                  <div className="checkboxGrid">
                    <label><input type="checkbox" checked={attendanceEmailSettings.includeManager} onChange={(e) => setAttendanceEmailSettings({ ...attendanceEmailSettings, includeManager: e.target.checked })} /> Manager</label>
                    <label><input type="checkbox" checked={attendanceEmailSettings.includeSupervisor} onChange={(e) => setAttendanceEmailSettings({ ...attendanceEmailSettings, includeSupervisor: e.target.checked })} /> TL / Supervisor</label>
                    <label><input type="checkbox" checked={attendanceEmailSettings.includeHrWfm} onChange={(e) => setAttendanceEmailSettings({ ...attendanceEmailSettings, includeHrWfm: e.target.checked })} /> HR / WFM</label>
                  </div>
                </DescribedField>
                <DescribedField title="HR / WFM Emails" description="Optional extra recipients. Separate multiple emails with comma or semicolon.">
                  <input
                    placeholder="wfm@company.com, hr@company.com"
                    value={attendanceEmailSettings.hrWfmEmails}
                    onChange={(e) => setAttendanceEmailSettings({ ...attendanceEmailSettings, hrWfmEmails: e.target.value })}
                  />
                </DescribedField>
                <DescribedField title="LOB Filter" description="Limit automation to one LOB or keep All enabled.">
                  <select
                    value={attendanceEmailSettings.lobFilter}
                    onChange={(e) => setAttendanceEmailSettings({ ...attendanceEmailSettings, lobFilter: e.target.value })}
                  >
                    <option>All</option>
                    {lobs.map((lob) => <option key={lob}>{lob}</option>)}
                  </select>
                </DescribedField>
              </div>
              <div className="emailAutomationSummary">
                <strong>Current setup:</strong> {attendanceEmailSettings.enabled ? "Enabled" : "Disabled"} · {attendanceEmailSettings.deliveryMode} · Send time {attendanceEmailSettings.sendTime} · Recipients: {attendanceEmailSettings.includeManager ? "Manager " : ""}{attendanceEmailSettings.includeSupervisor ? "TL/Supervisor " : ""}{attendanceEmailSettings.includeHrWfm ? "HR/WFM" : ""}
              </div>
              <button className="primary wide" onClick={queueAttendanceTestEmail}>Queue Test Attendance Email</button>
            </Card>

            <section className="grid split reverse">
              <Card title="Editable staffing rule engine">
                <div className="ruleGuide">
                  <h3>Rule setup instructions</h3>
                  <p>Complete each field below to control how many employees can be approved out of a specific LOB, department, and shift. These rules help managers avoid approving too many PTO, VTO, or sick leave requests when coverage is needed.</p>
                </div>
                <div className="describedForm">
                  <DescribedField title="LOB" description="Line of Business this rule applies to, such as GoDay or Lending Creative."><select value={newRule.lob} onChange={(e) => setNewRule({ ...newRule, lob: e.target.value })}>{lobs.map((lob) => <option key={lob}>{lob}</option>)}</select></DescribedField>
                  <DescribedField title="Department" description="Department or team covered by this staffing rule."><select value={newRule.department} onChange={(e) => setNewRule({ ...newRule, department: e.target.value })}>{departments.map((department) => <option key={department}>{department}</option>)}</select></DescribedField>
                  <DescribedField title="Shift Start" description="The beginning of the scheduled shift block this rule controls."><input type="time" value={newRule.shift_start} onChange={(e) => setNewRule({ ...newRule, shift_start: e.target.value })} /></DescribedField>
                  <DescribedField title="Shift End" description="The end of the scheduled shift block this rule controls."><input type="time" value={newRule.shift_end} onChange={(e) => setNewRule({ ...newRule, shift_end: e.target.value })} /></DescribedField>
                  <DescribedField title="Rule Start Date" description="When this staffing rule becomes active for planning."><input type="date" value={newRule.start_date} onChange={(e) => setNewRule({ ...newRule, start_date: e.target.value })} /></DescribedField>
                  <DescribedField title="Rule End Date" description="Optional expiration date. Leave blank for ongoing rules."><input type="date" value={newRule.end_date} onChange={(e) => setNewRule({ ...newRule, end_date: e.target.value })} /></DescribedField>
                  <DescribedField title="Repeat Frequency" description="Planning frequency for this rule."><select value={newRule.recurrence} onChange={(e) => setNewRule({ ...newRule, recurrence: e.target.value })}>{["None", "Daily", "Weekly", "Monthly", "Seasonal"].map((x) => <option key={x}>{x}</option>)}</select></DescribedField>
                  <DescribedField title="Max PTO Out" description="Maximum employees who can be approved for PTO during this shift."><input type="number" value={newRule.max_pto_out} onChange={(e) => setNewRule({ ...newRule, max_pto_out: e.target.value })} /></DescribedField>
                  <DescribedField title="Max VTO Out" description="Maximum employees who can be released early or off as VTO during this shift."><input type="number" value={newRule.max_vto_out} onChange={(e) => setNewRule({ ...newRule, max_vto_out: e.target.value })} /></DescribedField>
                  <DescribedField title="Max Sick Out" description="Coverage threshold for sick leave. If exceeded, the rule flags a staffing risk."><input type="number" value={newRule.max_sick_out} onChange={(e) => setNewRule({ ...newRule, max_sick_out: e.target.value })} /></DescribedField>
                  <DescribedField title="Minimum Staff Required" description="Minimum employees that must remain available after all approvals."><input type="number" value={newRule.min_staff_required} onChange={(e) => setNewRule({ ...newRule, min_staff_required: e.target.value })} /></DescribedField>
                  <DescribedField title="Notes" description="Optional business context, exception instructions, or manager notes."><input value={newRule.notes} onChange={(e) => setNewRule({ ...newRule, notes: e.target.value })} /></DescribedField>
                </div>
                <button className="primary wide" onClick={saveRule}>Save Staffing Rule</button>
              </Card>
              <Card title="Current coverage rules and usage">
                <Table
                  headers={["LOB", "Department", "Shift", "Effective Dates", "Repeat", "Scheduled", "Approved Out", "Available", "Limits", "Status", "Action"]}
                  rows={rules.map((rule) => {
                    const usage = getRuleUsage(rule);
                    const exceeds = usage.pto > rule.max_pto_out || usage.vto > rule.max_vto_out || usage.sick > rule.max_sick_out || usage.available < rule.min_staff_required;
                    return [rule.lob, rule.department, formatTimeRange(rule.shift_start, rule.shift_end), `${formatDateOnly(rule.start_date || today)}${rule.end_date ? ` to ${formatDateOnly(rule.end_date)}` : " onward"}`, rule.recurrence || "Daily", usage.scheduled, usage.out, usage.available, `PTO ${usage.pto}/${rule.max_pto_out} · VTO ${usage.vto}/${rule.max_vto_out} · Sick ${usage.sick}/${rule.max_sick_out} · Min ${rule.min_staff_required}`, <Badge danger={exceeds}>{exceeds ? "Risk" : "Within Rule"}</Badge>, <button onClick={() => deleteRule(rule.id)}>Delete</button>];
                  })}
                />
              </Card>
            </section>
          </section>
        )}

        
      </main>
      {processingModal && <ProcessingOverlay status={processingModal.status} title={processingModal.title} message={processingModal.message} />}
      {managerOverrideModal && (
  <ManagerOverrideModal
    title={managerOverrideModal.title}
    message={managerOverrideModal.message}
    onCancel={() => resolveManagerOverride(false)}
    onConfirm={() => resolveManagerOverride(true)}
  />
)}

{payrollReviewModalOpen && (
  <PayrollReviewModal
    reviewers={
      payrollReviewerOptions
    }
    selectedRecipients={
      payrollReviewRecipients
    }
    setSelectedRecipients={
      setPayrollReviewRecipients
    }
    periodLabel={
      payrollDateRange.label
    }
    filters={
      filters
    }
    employeeCount={
      payrollEmployeePeriodSummary.length
    }
    onClose={() => {
      setPayrollReviewModalOpen(false);
      setPayrollReviewRecipients([]);
    }}
    onSend={
      sendPayrollForReview
    }
  />
)}

{toast && <Toast toast={toast} onClose={() => setToast(null)} />}
    </div>
    
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <HRWorkforceApp />
    </AppErrorBoundary>
  );
}

function LoginScreen({ logo, email, password, setEmail, setPassword, onLogin, onForgotPassword, error, resetNotice, passwordResetUser, newPersonalPassword, confirmPersonalPassword, setNewPersonalPassword, setConfirmPersonalPassword, onCompletePasswordReset, databaseStatus, demoAccounts = [] }) {
  return (
    <div className="loginPage">
      <style>{styles}</style>
      <section className="loginCard">
        <div className="loginBrand">
          <img src={logo} alt="Magnemite.app" />
          <div>
            <strong>Magnemite</strong>
            <span>Workforce Management Made Simple</span>
          </div>
        </div>
        <h1>Sign in</h1>
        <p>
          Access your HR portal, time tracking, PTO/VTO/OT requests, approvals,
          payroll review, and reporting according to your assigned role.
        </p>
        {!passwordResetUser ? (
          <div className="loginForm">
            <label>
              Email
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@goday.ca" />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                onKeyDown={(e) => e.key === "Enter" && onLogin()}
              />
            </label>
            {error && <div className="loginError">{error}</div>}
            {resetNotice && <div className="loginSuccess">{resetNotice}</div>}
            <button className="primary wide" onClick={onLogin}>Login</button>
            <button type="button" className="linkButton wide" onClick={onForgotPassword}>
              Forgot password? Generate temporary password email
            </button>
          </div>
        ) : (
          <div className="loginForm">
            <div className="loginSuccess">
              Temporary password accepted for {passwordResetUser.full_name}. Please create your personalized password.
            </div>
            <label>
              New personalized password
              <input
                type="password"
                value={newPersonalPassword}
                onChange={(e) => setNewPersonalPassword(e.target.value)}
                placeholder="Create new password"
              />
            </label>
            <label>
              Confirm personalized password
              <input
                type="password"
                value={confirmPersonalPassword}
                onChange={(e) => setConfirmPersonalPassword(e.target.value)}
                placeholder="Confirm new password"
                onKeyDown={(e) => e.key === "Enter" && onCompletePasswordReset()}
              />
            </label>
            {error && <div className="loginError">{error}</div>}
            <button className="primary wide" onClick={onCompletePasswordReset}>Save Password and Continue</button>
          </div>
        )}

        <div className="loginNote">
          <strong>Access is role-based.</strong>
          <span>
            Employees see only their own portal. TL, Manager, HR, Payroll, Admin,
            and Executive users can access admin areas based on their profile.
          </span>
        </div>
         <div className="syncBox loginSync">
          <Database size={16} />
          <span>{databaseStatus}</span>
        </div>
        <DeveloperMark />
      </section>
    </div>
  );
}

function DeveloperMark({ sidebar = false }) {
  return (
    <div className={sidebar ? "developerMark sidebarMark" : "developerMark"}>
      Developed by M.P.
    </div>
  );
}

function Toast({ toast, onClose }) {
  return (
    <div className={`toast ${toast.type || "success"}`}>
      <div className="toastIcon">{toast.type === "danger" ? "!" : toast.type === "warning" ? "!" : "✓"}</div>
      <section>
        <strong>{toast.title}</strong>
        {toast.message && <span>{toast.message}</span>}
      </section>
      <button type="button" onClick={onClose}>×</button>
    </div>
  );
}

function ProcessingOverlay({ status = "processing", title, message }) {
  const icon = status === "success" ? "✓" : status === "danger" ? "!" : status === "warning" ? "!" : "⏳";
  return (
    <div className="modalOverlay">
      <section className={`processingCard ${status}`}>
        <div className="processingSpinner">{icon}</div>
        <h2>{title}</h2>
        <p>{message}</p>
      </section>
    </div>
  );
}



function Field({ label, children }) { return <label className="field"><span>{label}</span>{children}</label>; }
function Info({ label, value }) { return <div className="info"><span>{label}</span><strong>{value}</strong></div>; }
function DescribedField({ title, description, children }) { return <div className="describedField"><div><strong>{title}</strong><p>{description}</p></div>{children}</div>; }
function Metric({ icon: Icon, label, value, hint }) { return <div className="metric"><div><Icon size={22} /></div><section><span>{label}</span><strong>{value}</strong><p>{hint}</p></section></div>; }
function Card({ title, action, children }) { return <section className="card"><header><h2>{title}</h2>{action}</header>{children}</section>; }
function Table({ headers, rows }) { return <div className="table"><table><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>; }
function SearchBox({ value, onChange }) { return <div className="search"><Search size={16} /><input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Search..." /></div>; }
function FormGrid({ children }) { return <div className="formGrid">{children}</div>; }
function Badge({ children, muted, danger }) { return <span className={`badge ${muted ? "muted" : ""} ${danger ? "danger" : ""}`}>{children}</span>; }
function Progress({ label, value, percent }) { return <div className="progress"><div><span>{label}</span><strong>{value}</strong></div><i><b style={{ width: `${Math.max(4, percent)}%` }} /></i></div>; }
function Approval({ title, detail, approve, deny }) { return <div className="approval"><section><strong>{title}</strong><span>{detail}</span></section><div><button className="approve" onClick={approve}><CheckCircle size={18} /></button><button className="deny" onClick={deny}><XCircle size={18} /></button></div></div>; }
function getAgentLiveStatus(
  agent,
  statusLogs = [],
  approvals = [],
  schedules = [],
  employeeBreakRows = [],
  scheduleExceptions = []
) {
  if (!agent) {
    return {
      label: "OFFLINE",
      type: "gray",
      detail: "Employee not found",
    };
  }

  const cleanKey = (value) =>
    String(value || "")
      .trim()
      .toLowerCase();

  const agentIds = [
    agent.id,
    agent.employee_id,
    agent.employeeId,
    agent.employeeID,
  ]
    .map(cleanKey)
    .filter(Boolean);

  const agentName = cleanKey(
    agent.full_name ||
    agent.name
  );

  const agentEmail = cleanKey(
    agent.email
  );

  const employeeDate =
    getEmployeeDateKey(agent);

  const agentLogsToday = (
    statusLogs || []
  )
    .filter((log) => {
      const logIds = [
        log.employee_id,
        log.employeeId,
        log.employeeID,
      ]
        .map(cleanKey)
        .filter(Boolean);

      const idMatch = logIds.some(
        (id) => agentIds.includes(id)
      );

      const nameMatch =
        cleanKey(
          log.employee_name ||
          log.full_name ||
          log.name
        ) === agentName;

      const emailMatch =
        cleanKey(
          log.employee_email ||
          log.email
        ) === agentEmail;

      const logDate = String(
        log.date ||
        log.clock_in ||
        log.category_start ||
        log.created_at ||
        ""
      ).slice(0, 10);

      return (
        (idMatch ||
          nameMatch ||
          emailMatch) &&
        logDate === employeeDate
      );
    })
    .sort((a, b) => {
      const aDate = new Date(
        a.category_start ||
        a.clock_in ||
        a.created_at ||
        0
      ).getTime();

      const bDate = new Date(
        b.category_start ||
        b.clock_in ||
        b.created_at ||
        0
      ).getTime();

      if (
        Number.isNaN(aDate) ||
        Number.isNaN(bDate)
      ) {
        return 0;
      }

      return bDate - aDate;
    });

  /*
    The dashboard must display only an open record.
    Historical closed records must not control live status.
  */
  const openLog = agentLogsToday.find(
    (log) =>
      !log.clock_out &&
      !log.category_end
  );

  const approvedOverride = approvals.some(
    (approval) =>
      String(
        approval.employee_id ||
        approval.employeeId ||
        ""
      ) ===
        String(
          agent.employee_id ||
          agent.id ||
          ""
        ) &&
      String(
        approval.status || ""
      ).toLowerCase() === "approved" &&
      String(
        approval.type ||
        approval.request_type ||
        ""
      ).toLowerCase() ===
        "schedule override" &&
      requestCoversDate(
        approval,
        employeeDate
      )
  );
const employeeDay =
  todayDayName(
    getEmployeeTimeZone(agent)
  );

const scheduleForToday =
  getStableSchedule(
    agent,
    schedules,
    employeeDay,
    employeeBreakRows,
    scheduleExceptions,
    employeeDate
  );

  if (!openLog) {
  if (
    scheduleForToday.is_scheduled === false &&
    !scheduleForToday.has_schedule_exception
  ) {
    return {
      label: "OFF DAY",
      type: "gray",
      detail: "Scheduled off",
    };
  }

    return {
      label: "OFFLINE",
      type: "gray",
      detail: "No active status",
    };
  }

  const status = String(
    openLog.category ||
    openLog.status ||
    "Working"
  ).trim();

  const statusUpper =
    status.toUpperCase();

  const startValue =
    openLog.category_start ||
    openLog.clock_in ||
    openLog.created_at;

  const startDate = startValue
    ? new Date(startValue)
    : null;

  const elapsed =
    startDate &&
    !Number.isNaN(startDate.getTime())
      ? Math.max(
          0,
          Math.floor(
            (Date.now() -
              startDate.getTime()) /
              60000
          )
        )
      : 0;


  const firstBreakMinutes =
    minutesBetween(
      scheduleForToday.break_start,
      scheduleForToday.break_end
    );

  const secondBreakMinutes =
    minutesBetween(
      scheduleForToday.second_break_start,
      scheduleForToday.second_break_end
    );

  const scheduledBreakLimit =
    Math.max(
      firstBreakMinutes,
      secondBreakMinutes,
      safeNumber(
        agent.break_minutes,
        15
      )
    );

  if (
    statusUpper === "BREAK" &&
    elapsed > scheduledBreakLimit
  ) {
    return {
      label: "BREAK ALERT",
      type: "red",
      detail:
        `${elapsed} min on break · ` +
        `limit ${scheduledBreakLimit} min`,
    };
  }

  if (
    statusUpper === "BATHROOM" &&
    elapsed > 10
  ) {
    return {
      label: "BATHROOM ALERT",
      type: "red",
      detail:
        `${elapsed} min in bathroom · ` +
        "limit 10 min",
    };
  }

  if (
    [
      "OFF-DAY UNSCHEDULED",
      "EARLY UNSCHEDULED",
      "OVERTIME",
    ].includes(statusUpper) &&
    !approvedOverride
  ) {
    return {
      label: statusUpper,
      type: "red",
      detail: "Requires manager review",
    };
  }

  if (
    [
      "BREAK",
      "LUNCH",
      "BATHROOM",
    ].includes(statusUpper)
  ) {
    return {
      label: statusUpper,
      type: "yellow",
      detail:
        `${elapsed} min in current status`,
    };
  }

  if (
    [
      "MEETING",
      "TRAINING",
      "COACHING",
      "SYSTEM ISSUE",
    ].includes(statusUpper)
  ) {
    return {
      label: statusUpper,
      type: "blue",
      detail:
        `${elapsed} min in current status`,
    };
  }

  return {
    label:
      statusUpper ||
      "WORKING",

    type: "green",

    detail: approvedOverride
      ? "Approved schedule override"
      : `${elapsed} min in current status`,
  };
}


function RequestCapacityCalendar({ calendar, onSelectDate, selectedDate }) {
  const days = calendar?.days || [];
  const leadingBlanks = calendar?.leadingBlanks || 0;
  return (
    <div className="requestCalendar">
      <div className="calendarHeader"><strong>{calendar?.monthLabel || "Request Calendar"}</strong><span>Based on selected filters and staffing rules</span></div>
      <div className="calendarWeekdays">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <b key={day}>{day}</b>)}</div>
      <div className="calendarGrid">
        {Array.from({ length: leadingBlanks }).map((_, index) => <div className="calendarBlank" key={`blank-${index}`} />)}
        {days.map((day) => (
          <button
            type="button"
            key={day.dateKey}
            className={`calendarDay ${day.available ? "available" : "risk"} ${selectedDate === day.dateKey ? "selected" : ""}`}
            onClick={() => onSelectDate(day.dateKey)}
          >
            <strong>{day.day}</strong>
            <span>{day.available ? "Open" : "Review"}</span>
            <small>Scheduled {day.scheduledAgents}</small>
            <small>Off {day.offDayAgents} · PTO {day.ptoAgents} · VTO {day.vtoAgents} · Sick {day.sickAgents}</small>
            <em>Available after request: {day.projectedAvailable}</em>
          </button>
        ))}
      </div>
    </div>
  );
}

function ActivityList({ activities }) {
  if (!activities.length) return <p className="muted">No activity logged yet today.</p>;
  return (
    <div className="activityList">
      {activities.map((a) => (
        <div className="activityItem" key={a.id}>
          <div>
            <span>Action</span>
            <strong>{a.action}</strong>
          </div>
          <div>
  <span>Status</span>
  <Badge muted>{a.status}</Badge>

  {a.sub_status && (
    <small
      style={{
        display: "block",
        marginTop: "4px",
      }}
    >
      {a.sub_status}
    </small>
  )}
</div>
          <div>
            <span>Time</span>
            <strong>{formatMilitaryTime(a.time)}</strong>
          </div>
          <div>
            <span>Date</span>
            <strong>{formatDateOnly(a.date)}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}

const styles = `
* { box-sizing: border-box; }
:root { --green: #047857; --dark: #10251c; --deep: #062e23; --soft: #f4faf7; --border: #dfeee7; --muted: #64756d; }
html, body, #root { min-height: 100%; }\nbody { margin: 0; background: #f7faf8; color: var(--dark); font-family: Inter, Segoe UI, Roboto, Arial, sans-serif; }
.loginPage { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: radial-gradient(circle at top left, #e8fff3, #f7faf8 42%, #ffffff); }
.loginCard { width: min(520px, 100%); background: white; border: 1px solid var(--border); border-radius: 28px; padding: 28px; box-shadow: 0 28px 80px rgba(4,120,87,.14); overflow: hidden; }
.loginBrand { display: flex; align-items: center; gap: 12px; margin-bottom: 22px; }
.loginBrand img { width: 52px; height: 52px; max-width: 52px; max-height: 52px; object-fit: contain; border: 1px solid var(--border); border-radius: 14px; padding: 6px; background: white; flex: 0 0 52px; }
.loginBrand strong { display: block; font-size: 18px; }
.loginBrand span { display: block; color: var(--muted); font-size: 13px; margin-top: 2px; }
.loginCard h1 { margin: 0; font-size: 38px; }
.loginCard p { color: var(--muted); line-height: 1.55; margin: 10px 0 20px; }
.loginForm { display: grid; gap: 12px; }
.loginForm label { display: grid; gap: 6px; color: var(--muted); font-size: 13px; font-weight: 800; }
.loginError { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; border-radius: 14px; padding: 10px 12px; font-size: 13px; }
.loginSuccess { background: #ecfdf5; color: #065f46; border: 1px solid #bbf7d0; border-radius: 14px; padding: 10px 12px; font-size: 13px; }
.linkButton { background: transparent; color: var(--green); border: 0; box-shadow: none; text-decoration: underline; padding: 8px 6px; }
.linkButton:hover { box-shadow: none; transform: none; }
.loginNote { margin-top: 16px; background: #f5fbf8; border: 1px solid var(--border); border-radius: 16px; padding: 14px; display: grid; gap: 5px; color: var(--muted); line-height: 1.45; }
.loginNote strong { color: var(--dark); }
.demoAccounts { margin-top: 16px; background: #ffffff; border: 1px solid var(--border); border-radius: 16px; padding: 14px; display: grid; gap: 8px; }
.demoAccounts > strong { color: var(--dark); font-size: 14px; }
.demoHint { color: var(--muted); font-size: 12px; }
.demoAccounts > div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.demoAccounts button { text-align: left; display: grid; gap: 2px; align-items: start; padding: 9px 10px; border-radius: 12px; background: #f8fcfa; }
.demoAccounts button b { font-size: 12px; color: var(--dark); }
.demoAccounts button small { color: #047857; font-size: 11px; overflow-wrap: anywhere; }
.demoAccounts button em { color: var(--muted); font-size: 10px; font-style: normal; line-height: 1.25; }
.loginSync { margin-top: 14px; background: #0d2018; }
button, input, select { font: inherit; }
.app { min-height: 100vh; display: grid; grid-template-columns: 280px minmax(0, 1fr); width: 100%; overflow-x: hidden; align-items: stretch; }
.sidebar { background: linear-gradient(180deg, #063b2c 0%, #062e23 58%, #041c16 100%); color: white; padding: 22px; position: sticky; top: 0; min-height: 100vh; height: 100%; display: flex; flex-direction: column; gap: 22px; box-shadow: 18px 0 45px rgba(4, 37, 29, .12); }
.logoWrap { display: flex; align-items: center; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,.12); }
.logoWrap img { width: 46px; height: 46px; object-fit: contain; border-radius: 12px; background: white; padding: 5px; flex: 0 0 auto; }
.logoWrap strong { display: block; font-size: 16px; }
.logoWrap span { display: block; color: #a8c7b9; font-size: 12px; margin-top: 2px; }
.sidebar nav { display: grid; gap: 8px; }
.sidebar nav button { width: 100%; border: 0; background: transparent; color: #cce0d6; border-radius: 14px; padding: 12px; display: flex; align-items: center; gap: 10px; text-transform: capitalize; cursor: pointer; }
.sidebar nav button:hover, .sidebar nav button.active { background: #123d2c; color: white; }
.syncBox { margin-top: auto; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.12); border-radius: 16px; padding: 12px; display: flex; align-items: center; gap: 8px; color: #bfe0d2; font-size: 13px; }
main { padding: 26px 28px 18px; min-width: 0; width: 100%; overflow-x: hidden; }
.topbar { background: linear-gradient(135deg, white, #edf8f2); border: 1px solid var(--border); border-radius: 26px; padding: 22px; display: flex; justify-content: space-between; gap: 18px; align-items: center; box-shadow: 0 18px 40px rgba(4,120,87,.08); max-width: 100%; overflow: hidden; }
h1 { margin: 0; font-size: clamp(28px, 3vw, 42px); letter-spacing: -1px; }
.topbar p { margin: 8px 0 0; color: var(--muted); }
.actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.topActions { align-items: center; max-width: 760px; }
.topActions button, .topActions .btn { white-space: nowrap; }
button, .btn { border: 1px solid var(--border); background: white; color: var(--dark); border-radius: 13px; padding: 10px 12px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-weight: 700; text-decoration: none; }
button:hover, .btn:hover { transform: translateY(-1px); box-shadow: 0 10px 22px rgba(0,0,0,.08); }
.primary { background: var(--green); color: white; border-color: var(--green); }
.disabledBtn, button:disabled, select option:disabled {
  opacity: .46 !important;
  cursor: not-allowed !important;
  background: #d9d9d9 !important;
  color: #666 !important;
  border-color: #c9c9c9 !important;
  box-shadow: none !important;
  transform: none !important;
}
.restrictedField {
  opacity: .55;
  pointer-events: none;
}
.otDisabledBtn {
  justify-content: center;
  min-width: 150px;
}

.btn input { display: none; }
.syncNotice { margin-top: 18px; background: #ecfdf5; border: 1px solid #bbf7d0; color: #065f46; border-radius: 16px; padding: 12px 14px; font-size: 13px; line-height: 1.45; font-weight: 700; }

.filterActions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 10px 0 14px;
  grid-column: span 2;
}

.filterActions button {
  height: 40px;
  padding: 0 12px;
  white-space: nowrap;
}

.filterActions select {
  height: 40px;
  width: 150px;
  min-width: 150px;
}
.requestsPage { margin-top: 18px; display: grid; gap: 18px; }
.requestCalendar { display: grid; gap: 12px; }
.calendarHeader { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.calendarHeader span { color: var(--muted); font-size: 13px; }
.calendarWeekdays, .calendarGrid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 8px; }
.calendarWeekdays b { text-align: center; color: var(--muted); font-size: 12px; }
.calendarBlank { min-height: 118px; border-radius: 14px; background: #f8fafc; }
.calendarDay { min-height: 118px; display: grid; gap: 3px; align-content: start; text-align: left; border-radius: 14px; padding: 10px; }
.calendarDay strong { font-size: 18px; }
.calendarDay span { font-weight: 900; font-size: 12px; text-transform: uppercase; }
.calendarDay small, .calendarDay em { font-size: 11px; color: var(--muted); font-style: normal; line-height: 1.25; }
.calendarDay.available { background: #ecfdf5; border-color: #bbf7d0; }
.calendarDay.risk { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
.calendarDay.selected { outline: 3px solid rgba(4,120,87,.22); }
.trafficCard.red { background: #fef2f2; border-color: #ef4444; box-shadow: 0 0 0 3px rgba(239,68,68,.13), 0 12px 28px rgba(185,28,28,.15); }
.trafficCard.red strong, .trafficCard.red b { color: #991b1b; }

.filterPanel { margin-top: 18px; background: white; border: 1px solid var(--border); border-radius: 22px; padding: 16px; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; max-width: 100%; overflow: hidden; }
.field { display: grid; gap: 6px; }
.field span { color: var(--muted); font-size: 12px; font-weight: 800; }
input, select { width: 100%; border: 1px solid #d6e6de; background: white; color: var(--dark); border-radius: 12px; padding: 10px 11px; outline: none; min-height: 42px; }
input:focus, select:focus { border-color: var(--green); box-shadow: 0 0 0 4px rgba(4,120,87,.10); }
.metrics { margin-top: 18px; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; max-width: 100%; }
.metric { background: white; border: 1px solid var(--border); border-radius: 22px; padding: 18px; display: flex; gap: 14px; align-items: center; box-shadow: 0 8px 22px rgba(0,0,0,.035); min-width: 0; overflow: hidden; }
.metric > div { width: 46px; height: 46px; border-radius: 15px; background: #ecfdf5; color: var(--green); display: grid; place-items: center; }
.metric span { color: var(--muted); font-size: 13px; }
.metric strong { display: block; font-size: 30px; line-height: 1.05; margin: 4px 0; }
.metric p { margin: 0; color: #87958e; font-size: 12px; }
.grid { margin-top: 18px; display: grid; gap: 18px; }
.grid.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.grid.split { grid-template-columns: minmax(0, 2fr) 380px; }
.grid.split.reverse { grid-template-columns: minmax(320px, 420px) minmax(0, 2fr); }
.card { background: white; border: 1px solid var(--border); border-radius: 24px; padding: 18px; min-width: 0; max-width: 100%; overflow: hidden; box-shadow: 0 8px 22px rgba(0,0,0,.035); }
.card header { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
.card h2 { margin: 0; font-size: 20px; letter-spacing: -.2px; }
.search { display: flex; align-items: center; gap: 8px; border: 1px solid #d6e6de; border-radius: 13px; padding-left: 10px; min-width: 250px; color: var(--muted); }
.search input { border: 0; box-shadow: none; }
.table { border: 1px solid #e6f0eb; border-radius: 16px; overflow: auto; max-width: 100%; }
table { width: 100%; min-width: 860px; border-collapse: collapse; background: white; table-layout: auto; }
th { background: #f3faf6; color: #64756d; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; text-align: left; padding: 14px 12px; position: sticky; top: 0; z-index: 1; }
td { padding: 14px 12px; border-top: 1px solid #edf4f0; vertical-align: middle; max-width: 320px; overflow-wrap: break-word; word-break: normal; line-height: 1.45; }
td input, td select { min-width: 110px; }
.textBtn { padding: 0; border: 0; box-shadow: none; background: transparent; display: block; text-align: left; color: #064e3b; }
.textBtn small { display: block; color: #7b8b84; margin-top: 3px; }
.badge { display: inline-flex; align-items: center; border-radius: 999px; padding: 5px 10px; font-size: 12px; font-weight: 800; color: #047857; background: #ecfdf5; margin: 2px; white-space: nowrap; }
.badge.muted { color: #334155; background: #f1f5f9; }
.badge.danger { color: #b91c1c; background: #fef2f2; }
.formGrid { display: grid; gap: 10px; }
.wide { width: 100%; justify-content: center; }
.progress { margin: 15px 0; }
.progress div { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 8px; color: #425249; }
.progress i { display: block; height: 12px; background: #edf7f1; border-radius: 999px; overflow: hidden; }
.progress b { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #58d68d, #047857); }
.muted { color: var(--muted); }
.approval { border: 1px solid #e6f0eb; border-radius: 18px; padding: 14px; display: grid; grid-template-columns: minmax(0, 1fr) auto; justify-content: space-between; gap: 12px; align-items: center; margin-bottom: 10px; max-width: 100%; overflow: hidden; }
.approval strong { display: block; }
.approval span { color: var(--muted); font-size: 13px; display: block; margin-top: 3px; line-height: 1.45; overflow-wrap: anywhere; }
.approval button { width: 38px; height: 38px; padding: 0; justify-content: center; }
.activityList { display: grid; gap: 10px; max-width: 100%; overflow: hidden; }
.activityItem { display: grid; grid-template-columns: minmax(160px, 1.4fr) minmax(120px, .9fr) minmax(80px, .6fr) minmax(110px, .8fr); gap: 10px; align-items: center; border: 1px solid #e6f0eb; border-radius: 16px; padding: 12px; background: #ffffff; max-width: 100%; }
.activityItem div { min-width: 0; }
.activityItem span { display: block; color: var(--muted); font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: .05em; margin-bottom: 4px; }
.activityItem strong { display: block; font-size: 14px; overflow-wrap: anywhere; }
.approve { color: #047857; }
.deny { color: #b91c1c; }
.employeeFooter { margin-top: 18px; background: white; border: 1px solid var(--border); border-radius: 22px; padding: 16px; display: flex; justify-content: space-between; align-items: center; gap: 14px; }
.employeeFooter span:first-child { color: var(--muted); font-size: 12px; font-weight: 800; }
.employeeFooter strong { display: block; font-size: 18px; margin: 4px 0; }
.employeeFooter p { margin: 0; color: var(--muted); }
.agentPortal { margin-top: 18px; }
.agentHero { background: linear-gradient(135deg, #ffffff, #eafaf2); border: 1px solid var(--border); border-radius: 26px; padding: 22px; display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; box-shadow: 0 18px 40px rgba(4,120,87,.08); max-width: 100%; overflow: hidden; }
.agentHero span { color: var(--green); font-weight: 900; text-transform: uppercase; letter-spacing: .08em; font-size: 12px; }
.agentHero h2 { margin: 4px 0; font-size: clamp(26px, 3vw, 38px); }
.agentHero p { margin: 0; color: var(--muted); }
.profileGrid, .requestPreview { margin-top: 16px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; max-width: 100%; }
.info { background: white; border: 1px solid var(--border); border-radius: 16px; padding: 11px 12px; }
.info span { display: block; color: var(--muted); font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: .05em; }
.info strong { display: block; color: var(--dark); font-size: 14px; margin-top: 4px; }
.agentShiftCard { background: white; border: 1px solid var(--border); border-radius: 20px; padding: 16px; min-width: 280px; transition: background .2s ease, border-color .2s ease, box-shadow .2s ease; }
.agentShiftCard strong { display: block; font-size: 24px; margin: 4px 0 8px; }
.agentShiftCard small { color: var(--muted); display: block; line-height: 1.5; }
.shiftDetails { display: grid !important; gap: 4px; }
.shiftDetails b { display: block; color: #425249; font-weight: 700; }
.shiftDetails em { display: block; color: var(--muted); font-style: normal; margin-top: 2px; }
.agentShiftCard.offDay { background: #fef2f2; border-color: #fecaca; box-shadow: 0 12px 28px rgba(185, 28, 28, .08); }
.agentShiftCard.offDay span { color: #b91c1c; }
.agentShiftCard.offDay strong { color: #991b1b; }
.agentShiftCard.offDay .shiftDetails b { color: #991b1b; }
.agentShiftCard.offDay .shiftDetails em { color: #b91c1c; }
.agentGrid { margin-top: 18px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; max-width: 100%; }
.agentActions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.currentStatus { margin-top: 14px; display: grid; grid-template-columns: 1fr auto auto; gap: 10px; align-items: end; }
.currentStatus label { display: grid; gap: 6px; }
.currentStatus span { color: var(--muted); font-size: 12px; font-weight: 800; }
.balanceGrid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.balanceGrid div { background: #f5fbf8; border: 1px solid var(--border); border-radius: 18px; padding: 14px; }
.balanceGrid span { display: block; color: var(--muted); font-size: 12px; font-weight: 800; }
.balanceGrid strong { display: block; margin-top: 4px; font-size: 22px; }
.schedulePage { margin-top: 18px; }
.miniTimes { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; min-width: 190px; }
.rulesPage { margin-top: 18px; }\n.rulesPage .grid.split.reverse { grid-template-columns: minmax(320px, 430px) minmax(0, 1fr); align-items: start; }\n.rulesPage .table table { min-width: 980px; }
.helperText { margin: 0 0 12px; color: var(--muted); line-height: 1.45; max-width: 100%; overflow-wrap: anywhere; }
.roleAccessNote { color: var(--muted); font-size: 12px; line-height: 1.4; }
select:disabled { opacity: .55; cursor: not-allowed; background: #f1f5f9; }

.checkboxGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.checkboxGrid label { display: flex; align-items: center; gap: 8px; font-weight: 800; color: var(--dark); background: #f8fcfa; border: 1px solid var(--border); border-radius: 12px; padding: 9px 10px; }
.checkboxGrid input { width: auto; min-height: auto; }
.emailAutomationSummary { margin: 0 0 12px; background: #f5fbf8; border: 1px solid var(--border); border-radius: 14px; padding: 12px; color: var(--muted); line-height: 1.45; }
.emailAutomationSummary strong { color: var(--dark); }

.inlineForm { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: center; }
.chipList { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.chip { display: inline-flex; align-items: center; gap: 8px; background: #ecfdf5; color: #047857; border-radius: 999px; padding: 7px 10px; font-size: 12px; font-weight: 800; }
.chip button { width: 22px; height: 22px; border-radius: 999px; padding: 0; justify-content: center; color: #047857; }
.ruleGuide { background: #f5fbf8; border: 1px solid var(--border); border-radius: 16px; padding: 14px; margin-bottom: 14px; }
.ruleGuide h3 { margin: 0 0 8px; font-size: 16px; }
.ruleGuide p { margin: 0; color: var(--muted); line-height: 1.55; }
.describedForm { display: grid; gap: 12px; margin-bottom: 14px; }
.describedField { display: grid; grid-template-columns: minmax(180px, .8fr) 1fr; gap: 14px; align-items: center; border: 1px solid #e6f0eb; border-radius: 16px; padding: 12px; }
.describedField strong { display: block; margin-bottom: 4px; }
.describedField p { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.4; }
.reportingPage { margin-top: 18px; }
.reportHeader { background: white; border: 1px solid var(--border); border-radius: 24px; padding: 18px; display: flex; justify-content: space-between; align-items: center; gap: 16px; }
.reportHeader h2 { margin: 0; font-size: 26px; }
.reportHeader p { margin: 6px 0 0; color: var(--muted); }
.reportControls { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.reportGrid { margin-top: 18px; display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 18px; max-width: 100%; }
.reportCard { background: white; border: 1px solid var(--border); border-radius: 24px; padding: 18px; box-shadow: 0 8px 22px rgba(0,0,0,.035); min-width: 0; max-width: 100%; overflow: hidden; }
.reportCardHead { display: flex; justify-content: space-between; gap: 12px; align-items: center; margin-bottom: 12px; }
.reportCardHead span { display: block; color: var(--muted); font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: .05em; }
.reportCardHead strong { display: block; font-size: 22px; margin-top: 3px; }
.reportMiniGrid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 8px; }
.reportNote, .productivityHelp { margin-top: 16px; background: #f5fbf8; border: 1px solid var(--border); border-radius: 16px; padding: 14px; color: var(--muted); line-height: 1.5; }
.productivityHelp { margin: 0 0 16px; }
.productivityHelp strong { display: block; color: var(--dark); margin-bottom: 6px; }
.productivityHelp p { margin: 0; }

.developerMark { color: #7b8b84; font-size: 11px; text-align: center; margin: 18px 0 0; letter-spacing: .02em; }
.sidebarMark { color: rgba(255,255,255,.62); border-top: 1px solid rgba(255,255,255,.12); padding-top: 14px; margin-top: 0; }
.toast { position: fixed; left: 50%; top: 50%; bottom: auto; transform: translate(-50%, -50%); z-index: 9999; min-width: min(460px, calc(100vw - 32px)); max-width: 560px; background: #064e3b; color: white; border: 1px solid rgba(255,255,255,.14); border-radius: 16px; box-shadow: 0 24px 70px rgba(4, 78, 59, .35); display: grid; grid-template-columns: 42px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 14px 16px; }
.toast.info { background: #0f5132; }
.toast.warning { background: #92400e; }
.toast.danger { background: #991b1b; }
.toastIcon { width: 34px; height: 34px; border-radius: 999px; background: rgba(255,255,255,.16); display: grid; place-items: center; font-weight: 900; }
.toast section { min-width: 0; }
.toast strong { display: block; font-size: 14px; }
.toast span { display: block; margin-top: 3px; font-size: 12px; opacity: .9; line-height: 1.35; }
.toast button { color: white; background: transparent; border: 0; box-shadow: none; padding: 6px; font-size: 22px; line-height: 1; }

.errorPage { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #f7faf8; }
.errorCard { width: min(560px, 100%); background: white; border: 1px solid var(--border); border-radius: 24px; padding: 24px; box-shadow: 0 24px 70px rgba(4,120,87,.12); }
.errorCard h1 { margin: 0 0 8px; }
.errorCard p { color: var(--muted); line-height: 1.5; }
.errorCard pre { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px; white-space: pre-wrap; color: #991b1b; }
.sessionBox { background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.12); border-radius: 16px; padding: 12px; display: grid; gap: 4px; color: #d9f4e8; }
.sessionBox span { font-size: 11px; color: #a8c7b9; text-transform: uppercase; letter-spacing: .05em; font-weight: 900; }
.sessionBox strong { font-size: 14px; overflow-wrap: anywhere; }
.sessionBox small { color: #a8c7b9; overflow-wrap: anywhere; }
.sessionBox button { margin-top: 8px; justify-content: center; background: rgba(255,255,255,.12); border-color: rgba(255,255,255,.16); color: white; }
.modalBackdrop { position: fixed; inset: 0; z-index: 9998; background: rgba(4, 28, 22, .55); backdrop-filter: blur(4px); display: grid; place-items: center; padding: 22px; }
.processingCard, .overrideCard { width: min(520px, 100%); background: white; border: 1px solid var(--border); border-radius: 24px; padding: 24px; box-shadow: 0 28px 90px rgba(4, 37, 29, .28); text-align: center; }
.processingCard h2, .overrideCard h2 { margin: 10px 0 8px; font-size: 24px; }
.processingCard.success .processingSpinner { background: #dcfce7; color: #047857; }
.processingCard.danger .processingSpinner { background: #fee2e2; color: #b91c1c; }
.processingCard.warning .processingSpinner { background: #fef3c7; color: #92400e; }
.processingCard p, .overrideCard p { color: var(--muted); line-height: 1.5; margin: 0; }
.spinner { width: 44px; height: 44px; border-radius: 999px; border: 4px solid #dceee6; border-top-color: var(--green); margin: 0 auto; animation: spin .8s linear infinite; }
.overrideCard { text-align: left; }
.overrideActions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; flex-wrap: wrap; }

.payrollExportActions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin: 12px 0;
}

/* PAYROLL REVIEW MODAL — ADD THIS BLOCK HERE */

.payrollReviewModal {
  width: min(760px, 94vw);
  max-height: 88vh;
  background: #ffffff;
  border: 1px solid var(--border);
  border-radius: 22px;
  box-shadow: 0 28px 90px rgba(4, 37, 29, .28);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.payrollReviewBody {
  padding: 20px 24px;
  overflow-y: auto;
}

.payrollReviewScope {
  margin-bottom: 22px;
}

.payrollReviewerSection {
  border-top: 1px solid #e4eee9;
  padding-top: 18px;
}

.payrollReviewerList {
  display: grid;
  gap: 8px;
  margin-top: 10px;
}

.payrollReviewerOption {
  display: flex;
  align-items: center;
  gap: 12px;
  border: 1px solid #dce9e3;
  border-radius: 12px;
  padding: 11px 12px;
  cursor: pointer;
  background: #ffffff;
}

.payrollReviewerOption:hover {
  background: #f5fbf8;
}

.payrollReviewerOption input {
  width: 18px;
  height: 18px;
}

.payrollReviewerOption span {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.payrollReviewerOption small {
  color: var(--muted);
}

.payrollReviewFooter {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 16px 24px;
  border-top: 1px solid #e4eee9;
  background: #fbfdfc;
}

/* EXISTING PAYROLL DETAIL MODAL CONTINUES BELOW */

.payrollDetailModal {
  width: min(1480px, 96vw);
  height: min(820px, 88vh);
  background: #ffffff;
  border: 1px solid var(--border);
  border-radius: 24px;
  box-shadow: 0 28px 90px rgba(4, 37, 29, .28);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.payrollDetailHeader {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 20px;
  padding: 22px 24px 18px;
  border-bottom: 1px solid #e6f0eb;
  background: #ffffff;
  flex: 0 0 auto;
}

.payrollDetailHeader h2 {
  margin: 3px 0 5px;
  font-size: 24px;
}

.payrollDetailHeader p {
  margin: 0;
  color: var(--muted);
  line-height: 1.45;
}

.payrollDetailEyebrow {
  display: block;
  color: #047857;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: .08em;
  text-transform: uppercase;
}

.payrollDetailHeaderActions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

.payrollDetailClose {
  width: 40px;
  height: 40px;
  min-width: 40px;
  padding: 0;
  border-radius: 12px;
  display: grid;
  place-items: center;
  font-size: 26px;
  line-height: 1;
  background: #f8faf9;
  border: 1px solid #dce9e3;
  color: #425249;
}

.payrollDetailClose:hover {
  background: #eef7f2;
}

.payrollDetailSummary {
  display: grid;
  grid-template-columns:
    repeat(5, minmax(0, 1fr));
  gap: 10px;
  padding: 16px 24px;
  flex: 0 0 auto;
  background: #fbfdfc;
}

.payrollDetailTable {
  padding: 0 24px 24px;
  min-height: 0;
  flex: 1 1 auto;
  overflow: auto;
}

.payrollDetailTable .table {
  width: 100%;
  max-height: none;
  overflow: visible;
}

@media (max-width: 1120px) {
  .payrollDetailSummary {
    grid-template-columns:
      repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .payrollDetailModal {
    width: 98vw;
    max-height: 94vh;
  }

  .payrollDetailHeader {
    padding: 16px;
  }

  .payrollDetailSummary {
    grid-template-columns:
      repeat(2, minmax(0, 1fr));
    padding: 12px 16px;
  }

  .payrollDetailTable {
    padding: 0 16px 16px;
  }
}

@media (max-width: 520px) {
  .payrollDetailSummary {
    grid-template-columns: 1fr;
  }
}

@keyframes spin { to { transform: rotate(360deg); } }

.tabMetrics { margin-top: 18px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.compactMetrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.trafficGrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
.trafficCard { position: relative; border: 1px solid var(--border); border-radius: 16px; padding: 14px; background: #f8fafc; display: grid; gap: 4px; }
.trafficCard strong { padding-left: 22px; }
.trafficCard small, .trafficCard em { color: var(--muted); font-size: 12px; font-style: normal; }
.trafficCard b { font-size: 13px; text-transform: uppercase; }
.trafficDot { position: absolute; top: 16px; left: 14px; width: 12px; height: 12px; border-radius: 999px; background: #94a3b8; }
.trafficCard.green .trafficDot { background: #16a34a; }
.trafficCard.yellow .trafficDot { background: #f59e0b; }
.trafficCard.blue .trafficDot { background: #2563eb; }
.trafficCard.red .trafficDot { background: #dc2626; }
.trafficCard.gray .trafficDot { background: #64748b; }
.roleProfileGrid { display: grid; gap: 10px; }
.roleProfile { border: 1px solid var(--border); background: #f8fcfa; border-radius: 14px; padding: 12px; display: grid; gap: 4px; }
.roleProfile span { color: var(--muted); font-size: 12px; line-height: 1.45; }
option:disabled { color: #94a3b8; background: #f1f5f9; }

.disabledBtn, button:disabled, select option:disabled { opacity: .45; cursor: not-allowed; filter: grayscale(.3); }
button:disabled:hover { transform: none; box-shadow: none; }
@media (max-width: 1280px) { .metrics, .tabMetrics { grid-template-columns: repeat(3, minmax(0, 1fr)); } .filterPanel { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 1120px) { .app { grid-template-columns: 1fr; } .sidebar { position: static; min-height: auto; height: auto; } .sidebar nav { grid-template-columns: repeat(3, 1fr); } .syncBox { margin-top: 0; } .topbar, .reportHeader { flex-direction: column; align-items: stretch; } .actions { justify-content: flex-start; } .filterPanel { grid-template-columns: repeat(2, 1fr); } .agentHero { flex-direction: column; align-items: stretch; } .agentGrid, .reportGrid { grid-template-columns: 1fr; } .balanceGrid, .reportMiniGrid { grid-template-columns: repeat(2, 1fr); } .profileGrid, .requestPreview { grid-template-columns: repeat(2, 1fr); } .metrics, .grid.two, .grid.split, .grid.split.reverse { grid-template-columns: 1fr; } }
@media (max-width: 760px) { .topbar, .agentHero, .reportHeader { padding: 16px; } .metrics, .tabMetrics { grid-template-columns: 1fr; } .filterPanel { grid-template-columns: 1fr; } .approval { grid-template-columns: 1fr; } .approval div { display: flex; gap: 8px; } .activityItem { grid-template-columns: 1fr 1fr; } }
@media (max-width: 640px) { .demoAccounts > div { grid-template-columns: 1fr; } main, .sidebar { padding: 14px; } .filterPanel, .metrics, .profileGrid, .requestPreview, .reportMiniGrid, .inlineForm, .describedField, .activityItem { grid-template-columns: 1fr; } .currentStatus, .agentActions, .balanceGrid { grid-template-columns: 1fr; } .sidebar nav { grid-template-columns: 1fr; } .employeeFooter { flex-direction: column; align-items: flex-start; } .search { min-width: 0; width: 100%; } .card header { flex-direction: column; align-items: stretch; } }


.monthlyAttendanceBox { margin-top: 14px; padding: 14px; border: 1px solid #dceee7; border-radius: 16px; background: #f8fffc; }
.miniRequestList { display: grid; gap: 6px; margin-top: 10px; color: #546b61; font-size: 12px; }
.lobTrafficSplit { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 18px; align-items: start; }
.dashboardFloorSection { display: grid; gap: 18px; }
.largeFloorView { grid-template-columns: repeat(auto-fit, minmax(430px, 1fr)); gap: 12px; }
.lobTrafficHeader { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
.trafficGrid.production { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); max-height: none; overflow: visible; padding-right: 0; }
.compactFloor { gap: 8px; }
.compactFloor .trafficCard { min-height: 74px; padding: 9px 10px 8px 12px; border-radius: 13px; gap: 2px; }
.compactFloor .trafficCard strong { font-size: 12px; line-height: 1.2; padding-left: 16px; }
.compactFloor .trafficCard small, .compactFloor .trafficCard em { font-size: 10px; line-height: 1.2; }
.compactFloor .trafficCard b { font-size: 10px; line-height: 1.2; }
.compactFloor .trafficDot { top: 11px; left: 10px; width: 8px; height: 8px; }
.lobTrafficColumn { border: 1px solid #dceee7; border-radius: 18px; padding: 12px; background: #fbfffd; min-height: 220px; }
.lobTrafficColumn h3 { margin: 0 0 12px; color: #064a36; }
.trafficGrid.compact { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
.trafficGrid.compact {
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
}

.trafficKpiBar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0 12px;
}

.trafficKpiBar span {
  border: 1px solid #dceee7;
  background: #f8fffc;
  border-radius: 999px;
  padding: 6px 10px;
  font-weight: 900;
  font-size: 12px;
  color: #064a36;
}

.trafficStatusGroup {
  margin-top: 10px;
  border: 1px solid #dceee7;
  border-radius: 14px;
  padding: 10px;
  background: #fbfffd;
}

.trafficStatusHeader {
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: #064a36;
  font-size: 13px;
}

.trafficStatusHeader span {
  background: #e6fff2;
  border-radius: 999px;
  padding: 3px 9px;
  font-weight: 900;
}

`;