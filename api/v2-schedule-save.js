// Magnemite V2: permanent schedule edit that writes back to the Google Sheet (App_Schedules) and then to V2's database.
// Authorization and validation happen in the database under the caller's own login. The sheet is verified after writing and restored if it doesn't match.
import { createClient } from "@supabase/supabase-js";

export const config = { maxDuration: 60 };
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const norm = (k) => String(k ?? "").trim().toLowerCase().replace(/\s+/g, "_");
const isoMin = (v) => { const m = String(v ?? "").match(/^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const hmShift = (v, shift = 0) => {
  const im = isoMin(v);
  if (im === null) return hm(v);
  const t = (((im - shift) % 1440) + 1440) % 1440;
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
const hm = (v) => {
  if (typeof v === "number" && v >= 0 && v < 1) { const t = Math.round(v * 1440); return `${Math.floor(t / 60) % 24}:${String(t % 60).padStart(2, "0")}`; }
  const t = String(v ?? "").trim();
  const m = t.match(/^(\d{1,2}):(\d{2})/);
  if (m) return `${Number(m[1])}:${m[2]}`;
  if (/^0?\.\d+$/.test(t)) return hm(Number(t));
  const iso = t.match(/T(\d{2}):(\d{2})/); // time-of-day cells come back as a date on 1899-12-30
  return iso ? `${Number(iso[1])}:${iso[2]}` : "";
};
const flag = (v) => (String(v ?? "").trim().toUpperCase() === "X" ? "X" : "OFF");

async function script(base, params, f = fetch) {
  const step = params.action === "updateSchedule" ? "writing the change" : "reading the sheet";
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 24000);
  let r, text;
  try {
    r = await f(`${base}?${new URLSearchParams(params)}`, { redirect: "follow", signal: ac.signal });
    text = await r.text();
  } catch (e) {
    throw new Error(e?.name === "AbortError" ? `The schedule sheet took too long while ${step}. V2 was not updated. Check that person's row in the sheet before trying again.` : `Couldn't reach the schedule sheet while ${step}.`);
  } finally { clearTimeout(timer); }
  if (!r.ok) throw new Error(`The schedule sheet answered with status ${r.status}.`);
  try { return JSON.parse(text); } catch { throw new Error("The schedule sheet returned an unexpected answer (not data): " + text.replace(/\s+/g, " ").slice(0, 60)); }
}
function toObjects(arr) {
  if (!Array.isArray(arr) || !arr.length || !Array.isArray(arr[0])) return arr;
  const head = arr[0].map((h) => String(h ?? ""));
  return arr.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
function scheduleRows(all) {
  const d = all?.data || all || {};
  const looksRight = (arr0) => { const arr = toObjects(arr0); return Array.isArray(arr) && arr.length > 0 && arr[0] && typeof arr[0] === "object" &&
    (() => { const ks = Object.keys(arr[0]).map(norm); return ks.includes("monday") && ks.includes("start_time_est") && ks.includes("end_time_est") && ks.some((k) => k.includes("employee")); })(); };
  const named = Object.keys(d).find((k) => norm(k).replace(/_/g, "") === "appschedules" && Array.isArray(d[k]));
  const rows = (k) => { const o = toObjects(d[k]); Object.defineProperty(o, "sectionKey", { value: k, enumerable: false }); return o; };
  if (named) return rows(named);
  const byShape = Object.keys(d).find((k) => looksRight(d[k]));
  return byShape ? rows(byShape) : null;
}
const idOf = (v) => { const t = String(v ?? "").trim(); return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, "") : t.toLowerCase(); };
function findRow(rows, id) {
  const want = idOf(id);
  for (const row of rows) {
    const key = Object.keys(row).find((k) => norm(k) === "employee_id") || Object.keys(row).find((k) => /employee.*id|^id$/.test(norm(k)));
    if (key && idOf(row[key]) === want) return { row, idKey: key };
  }
  return null;
}
const describe = (rows, id) => {
  const k = rows[0] ? Object.keys(rows[0]) : [];
  const key = k.find((x) => /employee.*id|^id$/.test(norm(x)));
  const sample = key ? rows.slice(0, 3).map((r) => String(r[key]).slice(0, 12)).join(", ") : "none";
  return `Looked for ${id} in ${rows.length} rows; id column: ${key || "not found"}; columns: ${k.slice(0, 6).join(", ")}; first ids: ${sample}.`;
};
const same = (row, want, shift = 0) => {
  const get = (name) => row[Object.keys(row).find((k) => norm(k) === name)];
  if (hmShift(get("start_time_est"), shift) !== want.start || hmShift(get("end_time_est"), shift) !== want.end) return false;
  return DAYS.every((d) => flag(get(d)) === want.days[d]);
};

export function makeHandler({ createClient: cc = createClient, fetchImpl = fetch } = {}) {
  const script2 = (b, p) => script(b, p, fetchImpl);
  return async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const sheet = process.env.GOOGLE_SCRIPT_URL;
  if (!url || !anon || !sheet) return res.status(500).json({ error: "Schedule write-back isn't configured on the server." });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Sign in again." });
  let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body && typeof body === "object" ? body : {};
  const db = cc(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });

  try {
    if (body.check === true) {
      const { data: u } = await db.auth.getUser(token);
      if (!u?.user) return res.status(401).json({ error: "Sign in again." });
      const all = await script2(sheet, { action: "getAll" });
      const rows = scheduleRows(all);
      return res.status(200).json({ ok: !!rows, scheduleRows: rows ? rows.length : 0, columns: rows?.[0] ? Object.keys(rows[0]) : [], reason: rows ? "" : "The sheet answered, but the App_Schedules section was not found. Sections: " + Object.keys(all?.data || all || {}).slice(0, 12).join(", ") });
    }
    const { employee, start, end, days, reason, eventId } = body;
    if (typeof employee !== "string" || typeof start !== "string" || typeof end !== "string" || typeof eventId !== "string") return res.status(400).json({ error: "Missing fields." });
    const { data: prep, error: pe } = await db.rpc("magnemite_v2_schedule_prepare", { p_employee: employee, p_start: start, p_end: end, p_days: days });
    if (pe || !prep) return res.status(pe?.code === "42501" ? 403 : 400).json({ error: pe?.message || "Not allowed." });
    const want = { start: hm(prep.start), end: hm(prep.end), days: Object.fromEntries(DAYS.map((d) => [d, prep.days[d] ? "X" : "OFF"])) };

    const before = scheduleRows(await script2(sheet, { action: "getAll" }));
    if (!before) return res.status(502).json({ error: "Couldn't read the schedule sheet. Nothing was changed." });
    const found = findRow(before, employee);
    if (!found) return res.status(409).json({ error: "This person has no row in the schedule sheet. Nothing was changed. " + describe(before, employee) });
    const old = { ...found.row };
    let shift = 0; // the sheet sends time cells as dates in its own time zone; learn the offset from the unchanged start time
    try {
      const { data: cur } = await db.rpc("magnemite_v2_schedule_current", { p_employee: employee });
      const cm = String(cur?.start ?? "").match(/^(\d{1,2}):(\d{2})/);
      const oi = isoMin(old[Object.keys(old).find((k) => norm(k) === "start_time_est")]);
      if (cm && oi !== null) shift = (((oi - (Number(cm[1]) * 60 + Number(cm[2]))) % 1440) + 1440) % 1440;
    } catch { /* keep 0 */ }
    const keyOf = (name) => Object.keys(old).find((k) => norm(k) === name);

    const secret = process.env.SCHEDULE_SYNC_SECRET;
    if (!secret) return res.status(500).json({ error: "Schedule write-back isn't configured on the server." });
    const writeRow = (v) => script2(sheet, { action: "updateSchedule", token: secret, employee_id: found.row[found.idKey] ?? employee, ...v });
    const w = await writeRow({ start_time_est: want.start, end_time_est: want.end, ...Object.fromEntries(DAYS.map((d) => [d, want.days[d]])) });
    if (w?.updated !== true) return res.status(502).json({ error: w?.success === false ? `The schedule sheet refused the change: ${String(w.message || "").slice(0, 80)} Nothing was changed.` : "The schedule sheet's script hasn't been updated to accept schedule changes yet, so nothing was changed. Ask support to install the schedule update." });
    let afterRow = null;
    for (let i = 0; i < 4; i += 1) { // the sheet can serve an older copy for a moment; look again before giving up
      if (i > 0) await new Promise((r) => setTimeout(r, 2000));
      const afterRows = scheduleRows(await script2(sheet, { action: "getAll" }));
      afterRow = afterRows && findRow(afterRows, employee);
      if (afterRow && same(afterRow.row, want, shift)) break;
    }
    if (!afterRow || !same(afterRow.row, want, shift)) {
      const seen = afterRow ? Object.entries(afterRow.row).filter(([k]) => ["start_time_est", "end_time_est", "monday", "sunday"].includes(norm(k))).map(([k, v]) => `${k}=${String(v).slice(0, 28)}`).join("; ") : "row missing";
      const restore = { start_time_est: isoMin(old[keyOf("start_time_est")]) !== null ? hmShift(old[keyOf("start_time_est")], shift) : String(old[keyOf("start_time_est")] ?? ""), end_time_est: isoMin(old[keyOf("end_time_est")]) !== null ? hmShift(old[keyOf("end_time_est")], shift) : String(old[keyOf("end_time_est")] ?? "") };
      for (const d of DAYS) restore[d] = String(old[keyOf(d)] ?? "");
      await writeRow(restore).catch(() => {});
      return res.status(502).json({ error: `The sheet didn't save the change correctly, so it was put back. Nothing was changed. Sheet returned: ${seen}. Expected: ${want.start}-${want.end} (sheet clock offset ${shift / 60}h). Sheet's reply to the write: ${JSON.stringify(w).slice(0, 120)}.` });
    }
    const { data: saved, error: se } = await db.rpc("magnemite_v2_schedule_save", { p_event: eventId, p_employee: employee, p_start: start, p_end: end, p_days: days, p_reason: reason });
    if (se) return res.status(200).json({ sheetUpdated: true, dbSaved: false, message: "The sheet was updated, but V2 couldn't save it yet. It will appear in V2 after the next roster sync. Please tell support." });
    return res.status(200).json({ sheetUpdated: true, dbSaved: true, result: saved });
  } catch (e) {
    if (body.check === true) return res.status(200).json({ ok: false, reason: String(e?.message || "Couldn't reach the schedule sheet.").slice(0, 200) });
    return res.status(502).json({ error: String(e?.message || "Couldn't reach the schedule sheet. Nothing was changed.").slice(0, 200) });
  }
}
}

export default makeHandler();
