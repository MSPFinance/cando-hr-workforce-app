// Aggregate-only evidence; no employee data or connection credentials.
export const productionEvidence = Object.freeze({
  "capturedAt": "2026-12-09T15:04:42.206946Z",
  "source": "Production Supabase — aggregate read-only snapshot",
  "activeProfiles": 84,
  "pendingRequests": 11,
  "totalLogs": 43994,
  "logs7d": 1880,
  "logs14d": 3978,
  "missingDate": 0,
  "queryMs": {
    "all": 88.709,
    "days14": 6.395,
    "days7": 5.527
  },
  "calendar": "America/Costa_Rica"
});
export function reduction(base, current) { if (!Number.isFinite(base)||!Number.isFinite(current)||base<=0||current<0||current>base) throw new Error("Invalid baseline"); return (1-current/base)*100; }
