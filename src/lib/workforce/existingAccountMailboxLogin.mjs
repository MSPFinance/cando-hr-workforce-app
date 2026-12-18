import {operationalMode} from "./operationalClient.mjs";

// Existing Auth users only. The provider enforces email delivery/rate limits;
// the workforce profile and release RPCs still authorize every operation.
export function mailboxLoginEnabled(env){
 return operationalMode(env)==="production"&&env.VITE_WORKFORCE_MAILBOX_LOGIN==="true";
}
export function createExistingAccountMailboxLogin(client,env){
 if(!mailboxLoginEnabled(env))throw Error("Mailbox sign-in unavailable");
 const auth=client?.auth;
 if(!auth?.signInWithOtp||!auth?.verifyOtp||!auth?.signOut)throw Error("Authentication unavailable");
 return Object.freeze({
  async request(email){
   const address=typeof email==="string"?email.trim().toLowerCase():"";
   if(address.length>254||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address))throw Error("Valid email required");
   // Deliberately identical UI outcome for missing, throttled and eligible accounts.
   try{await auth.signInWithOtp({email:address,options:{shouldCreateUser:false}});}catch{/* generic outcome */}
   return address;
  },
  async verify(email,code,authorize){
   try{
    const token=typeof code==="string"?code.trim():"";
    if(!/^\d{6,8}$/.test(token)||typeof authorize!=="function")throw Error("Verification rejected");
    const {data,error}=await auth.verifyOtp({email,token,type:"email"});
    if(error||!data?.session)throw Error("Verification rejected");
    // The caller must resolve the current server-bound employee and release gate.
    await authorize();
   }catch{
    try{await auth.signOut({scope:"local"});}catch{/* never grant UI access */}
    throw Error("Verification or workforce authorization rejected");
   }
  }
 });
}
