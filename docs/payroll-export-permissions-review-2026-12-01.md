# Payroll CSV export access — December 1, 2026

## Root cause
The temporary TL Payroll-access hotfix committed on November 20, 2026 (Costa Rica time; UTC Nov 21) intentionally restricted all Payroll CSV export actions to effective access levels `HR` and `Admin`, while allowing broader Payroll UI viewing. This also inadvertently blocks authorized users with dedicated `Payroll`, `Manager`, or `Reporting` access.

## Proposed workflow policy (UI only)
- Allow Payroll CSV exports for effective access levels `Manager`, `Reporting`, `Payroll`, `HR`, and `Admin`.
- Preserve existing bans for `Employee`, `Agent`, `TL`, `Approvals` and `Executive` (these users must not obtain global CSV exports through temporary viewing grants).
- Apply the same permission to current-view, country, full-period, and individual-employee export actions.
- The Agent Portal displays `employee.role` whereas authorization uses `employee.access_level || employee.role`; audit both fields before changing anyone's privileges. Sub-department "Manager" does not automatically authorize anything.
- Do **not** change production user roles, payroll rows, attendance, schedules or database policies as part of this frontend patch.

## Security blocker (separate workstream)
The Nov 20 hotfix documentation reports broad anonymous read/update policies in production `employees` and `time_logs`. Frontend permissions are **not security boundaries**. Do not claim payroll secrecy or secure authorization until Supabase RLS and authenticated API enforcement have been independently reviewed, corrected, and tested.

## Required UAT before production release
1. Verify actual `access_level` for the requester and Kevin Ocaranza in the **production** database, including whether any employee portal label differs from effective access. Do not change values based on the displayed job title alone.
2. Test authorized `Manager`, `Reporting`, `Payroll`, `HR`, `Admin` accounts can export all four formats; verify correct data, date range, filters and CSV download.
3. Test `Employee`/`Agent`, `TL`, `Approvals`, `Executive` cannot export any format, including when assigned `payroll_tab_access=true`.
4. Validate that exporting does not mutate time logs, payroll reconciliations, approvals, or schedules.
5. Validate database RLS and compare exports with authorized Supabase payroll calculations. Roll back by reverting the frontend commit if UAT fails.

**Status:** Branch-only proposal, not merged or deployed.
