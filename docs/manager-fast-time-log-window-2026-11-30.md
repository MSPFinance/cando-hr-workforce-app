# Manager time-log fast loading — 30 November 2026

## Goal
Only fetch the most recent **7 calendar days** of manager time logs by default, with a **14-day** option and custom historical date search. This is a smaller *in-memory working set*, not a deletion, pruning, TTL or cache expiry in Supabase.

## Production read-only evidence
- Time logs total: 41,296 (date is normalized ISO text; 0 missing dates observed)
- Last seven days (2026-11-24 to 2026-11-30): 2,021
- Last fourteen days (2026-11-17 to 2026-11-30): 4,224
- Older than fourteen days: 37,072; these stay stored and searchable
- Open clock-outs (including older records): 48 — still queried separately in the recent view
- Dedicated Payroll Review fetches its selected payroll period independently from `timeEntries`; this release does not change that loader, calculations, exports or audit records

## Changes in PR
- Seven-day default, manager filter for 14 days, historical Start/End search in the Time Logs tab, and Show Recent shortcut
- Supabase `date >=` server-side filtering, honoring existing employee filter
- Still-open shifts included alongside the recent window for safe manager clock-out actions
- Realtime edits respect the selected period but retain unclosed older shifts
- Existing cap of 5,000 per selected view remains: narrow wide historical ranges if cap reached

## Test matrix / safe rollout
1. Manager/TL login and current time-log view loads only recent seven days plus older open shifts, no 403 or startup errors.
2. Select 14 days; compare record count and a historical sample to Supabase.
3. Choose a historical date range (e.g. October 1–15) and confirm older records remain editable and persist after refresh.
4. Manager closes an older open shift; avoids silently missing active shift.
5. Payroll month and half-period show correct records independent of the time-log working window.
6. Agent portal clock-in/out, overnight Paula shifts, timezone dates, Realtime and bulk approval maintain behavior.
7. Dashboard/Reporting older periods require explicit date filters; verify accurate history with those filters.
8. Compare new `manager_time_logs_refresh_complete` browser timings and Supabase GET counts to matched operating windows; cannot claim performance-certified merely from preview build.

## Separate Apps Script errors
Screenshots show recurrent time-based `processEmailQueue` server failures November 26–29. Supabase read-only audit on Nov 30 shows statuses: 781 Sent, 560 Error, 325 Cancelled, 0 Pending/Processing; 19 Error rows created since Nov 26. AppScript's deployed live source and trigger schedule cannot be inspected or updated using the available connections. Never mark uncertain emails sent or retry them without recipient reconciliation. Prior Library candidate `Email_queue_v2_replacement.gs` has 25-item bounded batches, locking, and Processing claim; verify live script/version before applying it.
