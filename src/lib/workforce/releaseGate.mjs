export const requiredGates = Object.freeze(["liveIntegration","existingCredentialContinuity","legacyWriterIsolation","operationalTransactions","transactionDataIntegrity","notificationAndSheetsParity","leastPrivilege","authenticatedBrowser","payrollParity","attendanceReconciliation","leaveParity","performanceComparison","responsiveLayout","backupVerified","rollbackVerified","managementApproval"]);
export const applicationGates=Object.freeze([...requiredGates.filter(k=>k!=="attendanceReconciliation"),"legacyAttendanceParity","newAttendancePublicationDisabled"]);
export const attendanceActivationGates=Object.freeze([...requiredGates,"legacyAttendanceParity","newAttendanceFormulaQA","attendanceActivationApproval"]);
export function evaluateRelease(evidence,sha,scope="full"){
 const failures=[];
 if(!/^[0-9a-f]{40}$/.test(sha||"")) failures.push("Invalid candidate SHA");
 if(evidence?.candidateSha!==sha) failures.push("Evidence is not bound to candidate SHA");
 const gates=scope==="application"?applicationGates:scope==="attendance"?attendanceActivationGates:scope==="full"?requiredGates:null;
 if(!gates)return {ready:false,failures:[...failures,"Unknown release scope"]};
 if((scope!=="full"||evidence?.scope!==undefined)&&evidence?.scope!==scope)failures.push("Evidence is not bound to release scope");
 for(const gate of gates){
  const record=evidence?.gates?.[gate];
  if(record?.status!=="PASS"||typeof record.reference!=="string"||!record.reference.trim()) failures.push(gate);
 }
 return {ready:failures.length===0,failures};
}
