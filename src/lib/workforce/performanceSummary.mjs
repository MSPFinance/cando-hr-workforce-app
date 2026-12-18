export function summarizeTimings(rows) {
  const allowed = new Set(['authenticated_startup_ready','react_first_mount','manager_time_logs_refresh_complete','manager_time_logs_refresh_failed','manager_time_logs_load_more','payroll_period_load_complete','payroll_period_load_failed','protected_action','document_response','dom_content_loaded','window_load','first_contentful_paint','largest_contentful_paint']);
  const groups = new Map();
  for (const row of Array.isArray(rows) ? rows.slice(-120) : []) {
    if (!row || !allowed.has(row.metric) || typeof row.milliseconds !== 'number' || !Number.isFinite(row.milliseconds) || row.milliseconds < 0) continue;
    const name = row.metric.replace(/_failed$/, '_complete');
    const group = groups.get(name) || {metric:name, values:[], failed:0, unconfirmed:0};
    if (row.status === 'failed' || row.metric.endsWith('_failed')) group.failed++;
    else if (row.status === 'unconfirmed') group.unconfirmed++;
    else group.values.push(row.milliseconds);
    groups.set(name,group);
  }
  return [...groups.values()].map(({metric,values,failed,unconfirmed})=>{
    const sorted=values.sort((a,b)=>a-b), n=sorted.length;
    return {metric,n,failed,unconfirmed,average:n?Math.round(sorted.reduce((a,b)=>a+b,0)/n):null,p95:n?Math.round(sorted[Math.ceil(n*.95)-1]):null};
  });
}
