import {planCutover} from "./cutoverPlan.mjs";
import {verifyShiftHandover} from "./shiftHandover.mjs";
// Orchestration contract only. The trusted adapter must independently verify evidence,
// implement durable exclusive leases, and enforce the write pause at the database boundary.
// No production adapter is bundled. Ambiguous outcomes retain the pause for operator recovery.
export async function executeCutover(input,adapter,{dryRun=true}={}){
 const plan=planCutover(input);
 if(!plan.ready)return {status:"BLOCKED",failures:plan.failures};
 if(dryRun)return {status:"DRY_RUN",steps:plan.steps};
 const required=["acquire","verify","prepare","pauseWrites","captureShifts","promote","checkLive","resumeWrites","recover","finish"];
 if(!adapter||required.some(k=>typeof adapter[k]!=="function"))throw Error("Trusted cutover adapter required");
 const lease=await adapter.acquire(input);
 if(!lease?.id)throw Error("Exclusive cutover lease not confirmed");
 let phase="preflight",paused=false,promotionAttempted=false,release=null;
 const requireTrue=(value,label)=>{if(value!==true)throw Error(label);};
 const same=(a,b)=>{if(!verifyShiftHandover(a,b).ready)throw Error("Active shift continuity failed");};
 try{
 requireTrue(await adapter.verify(input,lease),"Independent release evidence not verified");
 phase="prepare";
 release=await adapter.prepare(input,lease);
 if(!release?.id||release.candidateSha!==input.candidateSha||release.projectId!==input.production.projectId||release.state!=="READY"||release.smokeVerified!==true||release.domainAssigned!==false)throw Error("Staged production artifact not verified");
 phase="pause";
 paused=true;
 requireTrue(await adapter.pauseWrites(lease),"Exclusive write pause not confirmed");
 const before=await adapter.captureShifts(lease,"database");
 same(before,before);
 phase="pre-promotion";
 requireTrue(await adapter.verify(input,lease),"Release state changed");
 same(before,await adapter.captureShifts(lease,"staged"));
 phase="promote";
 promotionAttempted=true;
 requireTrue(await adapter.promote(release,lease),"Promotion outcome uncertain");
 phase="post-promotion";
 same(before,await adapter.captureShifts(lease,"live"));
 requireTrue(await adapter.checkLive(release,lease),"Live verification failed");
 phase="resume";
 requireTrue(await adapter.resumeWrites(lease),"Write resumption uncertain");
 paused=false;
 phase="finish";
 requireTrue(await adapter.finish(lease,{status:"RELEASED",deploymentId:release.id}),"Durable release finalization not confirmed");
 return {status:"RELEASED",deploymentId:release.id};
 }catch{
 // Never automatically restore a database or resume writes after ambiguous promotion.
 // Recovery adapter must reconcile external state and independently certify safe recovery.
 try{await adapter.recover(lease,{phase,paused,promotionAttempted,releaseId:release?.id??null,rollbackDeploymentId:input.production.rollbackDeploymentId});}catch{}
 return {status:"RECOVERY_REQUIRED",phase,paused,promotionAttempted};
 }
}
