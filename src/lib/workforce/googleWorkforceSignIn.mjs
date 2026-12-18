// Google OAuth uses a PKCE authorization code and the same-tab session storage.
// The server derives the existing employee exclusively from the verified Google identity.
export function googleWorkforceEnabled(env, mode) {
 return mode === "production" && env?.VITE_GOOGLE_WORKFORCE_SIGNIN === "true";
}
export async function startGoogleWorkforceSignIn(auth, origin, configuredOrigin) {
 if (!origin || origin !== configuredOrigin || !/^https:\/\/[^/]+$/.test(origin)) throw Error("OAuth origin not configured");
 const { data, error } = await auth.signInWithOAuth({
  provider: "google",
  options: { redirectTo: origin + "/", queryParams: { prompt: "select_account" } }
 });
 if(error || !data?.url) throw Error("Google sign-in unavailable");
}
export async function resumeGoogleWorkforceSignIn(client, refresh) {
 const {data:sessionData,error:sessionError}=await client.auth.getSession();
 if(sessionError)throw Error("Google session not verified");
 if(!sessionData?.session)return false;
 try {
  const {data,error}=await client.auth.getUser();
  if(error||!data?.user?.id)throw Error("Google session not verified");
  const result=await client.rpc("magnemite_v2_bind_google_workforce");
  if(result.error||result.data!==true)throw Error("Workforce identity not authorized");
  await refresh();
  return true;
 } catch(e) {
  await client.auth.signOut({scope:"local"});
  throw e;
 }
}
