export const UAT_EMAIL="mpenon@goday.ca";
export const UAT_EMPLOYEE="53002263";
export function isProductionUatAuth(env){
 return env?.VITE_APP_ENV==="production-uat" && env?.VITE_SUPABASE_URL==="https://wfdzgkprhkeyebbdzjxl.supabase.co";
}
export async function resolveUatProfile(client){
 const {data,error}=await client.auth.getUser();
 const user=data?.user;
 if(error||!user?.id||user.is_anonymous||!user.email_confirmed_at||String(user.email).toLowerCase()!==UAT_EMAIL) throw Error("No authorized V2 test identity.");
 const reply=await client.rpc("magnemite_v2_uat_profile");
 const p=reply.data;
 if(reply.error||!p||Array.isArray(p)||p.employee_id!==UAT_EMPLOYEE||String(p.email).toLowerCase()!==UAT_EMAIL||String(p.status).toLowerCase()!=="active") throw Error("No authorized V2 employee profile.");
 // Production schema does not have these local-only fields. Do not infer tracking eligibility.
 return {...p,auth_user_id:user.id,time_tracking_required:null};
}
