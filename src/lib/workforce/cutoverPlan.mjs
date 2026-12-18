import {evaluateRelease} from "./releaseGate.mjs";
// Non-mutating cutover planner. External evidence must be independently authenticated.
export function planCutover({candidateSha,evidence,production,preview,approval}={}){
 const gate=evaluateRelease(evidence,candidateSha,"full");
 const failures=[...gate.failures];
 if(production?.repository!=="MSPFinance/cando-hr-workforce-app"||production?.database!=="wfdzgkprhkeyebbdzjxl"||production?.projectId!=="prj_zZ0qM9tdSXN1wcPgG9coJfHJtOXH")failures.push("Production target mismatch");
 if(!/^[0-9a-f]{40}$/.test(production?.sha||"")||!production?.rollbackDeploymentId)failures.push("Production baseline or rollback artifact absent");
 if(preview?.sha!==candidateSha||preview?.state!=="READY"||preview?.projectId!=="prj_8ti8QxmX2uscKA8ecS9qY6WUoaNg")failures.push("Candidate preview not verified");
 if(approval?.candidateSha!==candidateSha||approval?.productionSha!==production?.sha||approval?.authorized!==true||!approval?.reference?.trim?.())failures.push("Exact cutover authorization missing");
 return {ready:failures.length===0,failures,mutatesProduction:false,steps:failures.length?[]:["Recheck immutable candidate and production baseline","Verify backup and migration rehearsal","Apply approved compatible migration set","Stage reviewed production artifact without assigning domain","Verify authenticated smoke tests and reconciliation","Promote exact tested artifact","Verify live transactions and integrations","Record release or execute approved rollback"]};
}
