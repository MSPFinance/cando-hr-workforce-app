// Client contract for a future independently authorized workforce profile RPC.
// Deliberately not connected to the existing single-identity production UAT.
export async function resolveWorkforceProfile(client){
 const fail=()=>{throw Error("No authorized workforce identity.");};
 const {data,error}=await client.auth.getUser();
 const u=data?.user;
 if(error||!u?.id||u.is_anonymous||!u.email_confirmed_at||!u.email)fail();
 const reply=await client.rpc("magnemite_v2_workforce_profile");
 const p=reply.data;
 if(reply.error||!p||Array.isArray(p)||!p.employee_id||p.auth_user_id!==u.id||String(p.email).toLowerCase()!==String(u.email).toLowerCase()||String(p.status).toLowerCase()!=="active")fail();
 return {...p,time_tracking_required:null};
}
