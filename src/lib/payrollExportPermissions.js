// This is a UI workflow permission only. Server-side authorization and
// database RLS must enforce access to payroll records independently.
// Do not infer export rights from job titles, department, or the general
// payroll_tab_access flag used for temporary TL visibility.
const PAYROLL_CSV_EXPORT_ROLES = new Set([
  "Manager",
  "Reporting",
  "Payroll",
  "HR",
  "Admin",
]);

export function canExportPayrollCsv(effectiveAccessRole) {
  return PAYROLL_CSV_EXPORT_ROLES.has(effectiveAccessRole);
}

export const PAYROLL_CSV_DENIED_MESSAGE =
  "Payroll CSV exports require an authorized Manager, Reporting, Payroll, HR, or Admin access level.";
