// Server-side preparation only; no credentials, network calls or invitations.
export function prepareProvisioning(profiles,authUsers,approvedIds){
 if(!Array.isArray(profiles)||!Array.isArray(authUsers)||!Array.isArray(approvedIds))throw Error("Incomplete provisioning input");
 const norm=v=>String(v??"").trim().toLowerCase();
 const approved=new Set(approvedIds);if(approved.size!==approvedIds.length)throw Error("Repeated approval identity");
 const ids=new Map(),emails=new Map(),auth=new Map();
 const add=(m,k,v)=>{if(k)m.set(k,[...(m.get(k)||[]),v]);};
 for(const p of profiles){add(ids,String(p.employee_id??"").trim(),p);add(emails,norm(p.email),p);}
 for(const u of authUsers)add(auth,norm(u.email),u);
 const plan=[];
 for(const id of approved){
 const matches=ids.get(id)||[];if(matches.length!==1){plan.push({employeeId:id,action:"REVIEW_ID"});continue;}
 const p=matches[0],email=norm(p.email);
 if(norm(p.status)!=="active"||!email||!/^\S+@\S+\.\S+$/.test(email)||email!==norm(p.email)||String(p.email)!==String(p.email).trim()||(emails.get(email)||[]).length!==1){plan.push({employeeId:id,action:"REVIEW_PROFILE"});continue;}
 if((auth.get(email)||[]).length){plan.push({employeeId:id,action:"REVIEW_EXISTING_AUTH"});continue;}
 plan.push({employeeId:id,action:"INVITE_CANDIDATE",email});
 }
 return plan;
}
// An injected server-only adapter must recheck eligibility and persist a durable claim
// atomically before any outbound request. Uncertain outcomes are never retried blindly.
export async function executeProvisioningBatch({plan,adapter,authorization,dryRun=true}){
 if(!Array.isArray(plan)||plan.length>20)throw Error("Maximum 20 reviewed profiles per batch");
 const seen=new Set();for(const item of plan){if(!item.employeeId||seen.has(item.employeeId))throw Error("Duplicate or missing employee identity");seen.add(item.employeeId);}
 if(dryRun)return plan.map(({employeeId,action})=>({employeeId,action,status:"PREVIEW"}));
 if(!authorization?.approved||!authorization.reference||typeof adapter?.claim!=="function"||typeof adapter?.invite!=="function"||typeof adapter?.record!=="function")throw Error("Authorized durable provisioning adapter required");
 const results=[];
 for(const item of plan){
 if(item.action!=="INVITE_CANDIDATE"){results.push({employeeId:item.employeeId,status:"REVIEW"});continue;}
 const claim=await adapter.claim(item,authorization);
 if(!claim?.claimed||!claim.id){results.push({employeeId:item.employeeId,status:"NOT_CLAIMED"});continue;}
 try{const result=await adapter.invite(item,claim);if(!result?.authUserId)throw Error("Unknown invitation outcome");await adapter.record(claim,{status:"INVITED",authUserId:result.authUserId});results.push({employeeId:item.employeeId,status:"INVITED"});}
 catch{await adapter.record(claim,{status:"RECONCILE_REQUIRED"});results.push({employeeId:item.employeeId,status:"RECONCILE_REQUIRED"});break;}
 }
 return results;
}
