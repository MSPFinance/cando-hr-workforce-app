// Local-only validation helpers; no secret is ever returned to a browser.
export function parseEnv(text){
 return Object.fromEntries(String(text).split(/\r?\n/).flatMap(line=>{
 const i=line.indexOf("=");if(i<1||line.trimStart().startsWith("#"))return [];
 const k=line.slice(0,i).trim(),v=line.slice(i+1).trim().replace(/^"(.*)"$/,"$1");
 return [[k,v]];
 }));
}
export function localGateway(gateway,db){
 const networks=x=>Object.keys(x?.NetworkSettings?.Networks||{});
 return gateway?.Name==="/supabase_kong_magnemite-local-db"&&db?.Name==="/supabase_db_magnemite-local-db"&&gateway.State?.Running===true&&db.State?.Running===true&&
 (gateway.NetworkSettings?.Ports?.["8000/tcp"]||[]).some(p=>p.HostIp==="127.0.0.1"&&p.HostPort==="54321")&&networks(gateway).some(n=>networks(db).includes(n));
}
export function localAdminKeys(envs){
 const names=["SUPABASE_SERVICE_KEY","SUPABASE_SERVICE_ROLE_KEY","SERVICE_ROLE_KEY","SUPABASE_SECRET_KEY","SECRET_KEY"];
 const valid=k=>{if(/^sb_secret_[A-Za-z0-9_-]+$/.test(k))return true;try{return JSON.parse(Buffer.from(k.split(".")[1],"base64url").toString()).role==="service_role"&&k.split(".").length===3;}catch{return false;}};
 return [...new Set(envs.flatMap(env=>names.map(n=>env[n]||"")).filter(valid))];
}
export function requireLocalConfig(env){
 if(env.VITE_SUPABASE_URL!=="http://127.0.0.1:54321"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.VITE_SUPABASE_ANON_KEY||""))throw Error("LOCAL_CONFIG_INVALID");
 return env.VITE_SUPABASE_ANON_KEY;
}
