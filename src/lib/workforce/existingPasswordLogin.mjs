// Standard existing-account password login only. Never fall back to legacy credentials.
// Optional checkStatus() asks the server whether this account still holds a temporary
// password. If so, the session is kept only so the employee can set a new password;
// the server refuses every workforce operation until that is done.
export async function signInExistingPassword(auth,email,password,authorize,checkStatus){
 const address=typeof email==="string"?email.trim().toLowerCase():"";
 const reject=code=>Object.assign(Error("Sign-in rejected"),{code});
 if(!auth?.signInWithPassword||!auth?.signOut||typeof authorize!=="function"||!address||typeof password!=="string"||!password)throw reject("LOCAL_LOGIN_REJECTED");
 let phase="LOCAL_LOGIN_REJECTED";
 try{
  const {data,error}=await auth.signInWithPassword({email:address,password});
  if(error||!data?.session)throw Error("No session");
  if(typeof checkStatus==="function"){
   phase="LOCAL_PROFILE_REJECTED";
   const status=await checkStatus();
   if(!status||typeof status.change_required!=="boolean")throw Error("No status");
   if(status.change_required&&status.expired){phase="TEMPORARY_PASSWORD_EXPIRED";throw Error("Expired");}
   if(status.change_required)return {changeRequired:true};
  }
  phase="LOCAL_PROFILE_REJECTED";
  await authorize();
  return {changeRequired:false};
 }catch{
  try{await auth.signOut({scope:"local"});}catch{/* UI stays closed */}
  throw reject(phase);
 }
}

// Client-side rules for the replacement password. The server and Supabase Auth remain
// authoritative; this only gives the employee clear feedback before submitting.
export function newPasswordProblem(next,confirm,current){
 if(typeof next!=="string"||next.length<10)return "Use at least 10 characters.";
 if(!/[A-Za-z]/.test(next)||!/[0-9]/.test(next))return "Include at least one letter and one number.";
 if(typeof current==="string"&&current&&next.toLowerCase()===current.toLowerCase())return "Choose a password different from your temporary password.";
 if(next!==confirm)return "The two passwords don't match.";
 return null;
}
