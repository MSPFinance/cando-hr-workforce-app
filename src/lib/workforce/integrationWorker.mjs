// Server-only worker contract. No live destinations configured.
// A sender must use immutable event evidence, destination-specific idempotency
// and independently verified delivery receipts. Never blindly resend on timeout.
export async function processIntegrationJob(adapter,destination){
 if(typeof window!=="undefined"||!["sheets","email"].includes(destination))throw Error("Invalid worker context");
 if(!adapter||["claim","loadEvidence","deliver","complete"].some(k=>typeof adapter[k]!=="function"))throw Error("Trusted integration adapter required");
 const job=await adapter.claim(destination);
 if(!job)return {status:"EMPTY"};
 if(job.destination!==destination||!job.claim_id||!job.event_id||!job.record_id)throw Error("Invalid claimed job");
 try{
 const evidence=await adapter.loadEvidence(job);
 if(!evidence||evidence.event_id!==job.event_id||evidence.record_id!==job.record_id)throw Error("Missing immutable event evidence");
 const receipt=await adapter.deliver({job,evidence,idempotencyKey:job.event_id+":"+destination});
 if(!receipt?.confirmed||typeof receipt.reference!=="string"||!receipt.reference.trim())throw Error("Unconfirmed delivery");
 if(await adapter.complete(job.claim_id,"DELIVERED",receipt.reference)!==true)throw Error("Delivery record not confirmed");
 return {status:"DELIVERED",eventId:job.event_id};
 }catch{
 // Do not expose upstream errors or PII. A lost completion response may require
 // operator reconciliation; the claimed job is never automatically reclaimed.
 try{await adapter.complete(job.claim_id,"RECONCILE_REQUIRED","Uncertain delivery; verify external receipt");}catch{}
 return {status:"RECONCILE_REQUIRED",eventId:job.event_id};
 }
}
