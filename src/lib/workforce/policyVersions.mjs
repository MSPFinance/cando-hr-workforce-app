export const proposedWorkforcePolicy = Object.freeze({
  version: "2.0-DRAFT-01",
  status: "DRAFT",
  effectiveDate: null,
  productionEnabled: false,

  attendance: {
    lateArrivalPenalty: true,
    unexcusedEarlyLeavePenalty: true,
    unplannedVtoPenalty: true,
    approvedPlannedPtoExempt: true,
    approvedPlannedVtoExempt: true,
    approvedPrizeLeaveExempt: true,
    firstSickDayPenalty: true,
    consecutiveCertifiedSickDaysExempt: true,
    maximumScore: 100,
    offDayScore: null
  },

  adherence: {
    lateArrivalPenalty: true,
    unexcusedEarlyLeavePenalty: true,
    extendedBreakPenalty: true,
    approvedPlannedPtoExempt: true,
    approvedPlannedVtoExempt: true,
    approvedUnplannedVtoExempt: true,
    approvedSickLeaveExempt: true,
    approvedPrizeLeaveExempt: true,
    approvedMeetingExempt: true,
    approvedTrainingExempt: true,
    approvedCoachingExempt: true,
    overtimeOutsideScheduleExempt: true,
    offDayScore: null
  },

  payroll: {
    ptoFullDayOnly: true,
    vtoPartialDayAllowed: true,
    vtoFullDayAllowed: true,
    preventPtoWorkOverlap: true,
    approvedOvertimeRequired: true,
    historicalChangesRequireApproval: true,
    varianceToleranceMinutes: 5
  },

  exceptions: {
    requireAuditTrail: true,
    requireSupervisorValidation: true,
    preserveOriginalTimeLogs: true
  },

  pendingDecisions: [
    "UNPLANNED_VTO_ATTENDANCE_CONFIRMATION",
    "SICK_LEAVE_CERTIFICATION",
    "SCHEDULED_CERTIFIED_SICK_LEAVE",
    "BIRTHDAY_ATTENDANCE_TREATMENT",
    "BATHROOM_THRESHOLD_SCOPE",
    "OUTAGE_COUNTRY_RULES",
    "MEETING_APPROVAL_ROUTING",
    "HOLIDAY_COUNTRY_RULES",
    "POLICY_EFFECTIVE_DATE",
    "FINAL_MANAGEMENT_APPROVAL"
  ]
});

export function canActivatePolicy(policy) {
  return Boolean(
    policy &&
    policy.status === "APPROVED" &&
    policy.productionEnabled === true &&
    policy.effectiveDate &&
    Array.isArray(policy.pendingDecisions) &&
    policy.pendingDecisions.length === 0
  );
}
