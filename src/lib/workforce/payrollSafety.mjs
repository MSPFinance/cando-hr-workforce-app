// Preserve source evidence; denial never becomes credited time.
export function isDeniedTimeLog(log) {
  const normalize = value => String(value ?? "").trim().toLowerCase();
  return [log?.approval_status, log?.approved].some(v => ["denied", "rejected"].includes(normalize(v))) || ["denied", "denied / not payable", "rejected"].includes(normalize(log?.payable_status));
}
export async function loadRequiredReference(fetchRows) {
  try {
    const result = await fetchRows();
    if (!result || result.error || !Array.isArray(result.data)) return {ok:false, rows:[]};
    return {ok:true, rows:result.data};
  } catch { return {ok:false, rows:[]}; }
}
