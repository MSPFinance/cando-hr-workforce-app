export function uatConnectPolicy(env){
 if(env.VITE_MANAGEMENT_DEMO==="true")return null;
 if(env.VITE_APP_ENV!=="production-uat"&&env.VITE_APP_ENV!=="production-operational")return null;
 if(env.VITE_SUPABASE_URL!=="https://wfdzgkprhkeyebbdzjxl.supabase.co")throw Error("Unexpected production database origin");
 return "connect-src 'self' https://wfdzgkprhkeyebbdzjxl.supabase.co wss://wfdzgkprhkeyebbdzjxl.supabase.co;";
}
export function transformUatCsp(html,env){
 const policy=uatConnectPolicy(env);
 if(!policy)return html;
 const old="connect-src 'self' http://127.0.0.1:54321 ws://127.0.0.1:54321 ws://127.0.0.1:5173;";
 if(!html.includes(old))throw Error("Expected CSP directive missing");
 return html.replace(old,policy);
}
