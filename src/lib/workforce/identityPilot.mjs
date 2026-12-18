import {resolveWorkforceProfile} from "./workforceIdentity.mjs";
import {isProductionUatAuth,UAT_EMAIL,UAT_EMPLOYEE} from "./productionUatAuth.mjs";
import {requestUatCode,verifyUatCode} from "./productionUatOtp.mjs";
export function createIdentityPilot(client,env){
 if(!isProductionUatAuth(env)||env.VITE_MANAGEMENT_DEMO==="true")throw Error("Pilot unavailable");
 const restricted={auth:{getUser:()=>client.auth.getUser()},rpc:name=>{if(name!=="magnemite_v2_workforce_profile")throw Error("Profile only");return client.rpc(name);}};
 return Object.freeze({
  send:email=>requestUatCode(client,email),
  async verify(email,code){try{await verifyUatCode(client,email,code);const p=await resolveWorkforceProfile(restricted);if(p.employee_id!==UAT_EMPLOYEE||String(p.email).toLowerCase()!==UAT_EMAIL)throw Error("Pilot identity mismatch");return p;}catch(e){await client.auth.signOut({scope:"local"});throw e;}},
  async readWorkspace(module,start,end){
   const p=await resolveWorkforceProfile(restricted);
   const valid=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
   if(p.employee_id!==UAT_EMPLOYEE||String(p.email).toLowerCase()!==UAT_EMAIL||!['time','leave','balances'].includes(module)||!valid(start)||!valid(end)||end<start||Date.parse(end)-Date.parse(start)>30*86400000)throw Error('Invalid pilot workspace request');
   const {data,error}=await client.rpc('magnemite_v2_pilot_workspace',{p_module:module,p_start:start,p_end:end});
   if(error||!data||data.employee_id!==p.employee_id||data.module!==module||data.start!==start||data.end!==end||!Array.isArray(data.rows)||data.rows.length>101||data.truncated!==(data.rows.length>100))throw Error('Unverified workspace response');
   return {...data,rows:data.rows.slice(0,100)};
  },
  signOut:()=>client.auth.signOut({scope:"local"})
 });
}
