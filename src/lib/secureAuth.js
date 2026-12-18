import { resolveUatProfile, isProductionUatAuth, UAT_EMAIL } from "./workforce/productionUatAuth.mjs";

const PROFILE_COLUMNS = [
  "id",
  "employee_id",
  "full_name",
  "email",
  "account_role",
  "access_level",
  "status",
  "lob",
  "team",
  "country",
  "payroll_tab_access",
  "auth_user_id",
  "time_tracking_required"
].join(",");

function requireLocalEnvironment() {
  // Explicit, separate build mode; never silently fall back to a production connection.
  if (isProductionUatAuth(import.meta.env)) return;
  if (
    import.meta.env.VITE_APP_ENV !== "development" ||
    import.meta.env.VITE_SUPABASE_URL !==
      "http://127.0.0.1:54321"
  ) {
    throw new Error("Local development environment required.");
  }
}

export async function getAuthenticatedProfile(client) {
  requireLocalEnvironment();
  if (isProductionUatAuth(import.meta.env)) return resolveUatProfile(client);

  const { data, error } = await client.auth.getUser();

  if (error || !data?.user) {
    throw new Error("No valid authentication session.");
  }

  const { data: profile, error: profileError } = await client
    .from("employees")
    .select(PROFILE_COLUMNS)
    .eq("auth_user_id", data.user.id)
    .single();

  if (profileError || !profile) {
    throw new Error("No authorized employee profile.");
  }

  if (String(profile.status).toLowerCase() !== "active") {
    throw new Error("Employee profile is inactive.");
  }

  return profile;
}

export async function secureSignIn(client, email, password) {
  requireLocalEnvironment();

  if (isProductionUatAuth(import.meta.env) && String(email).trim().toLowerCase() !== UAT_EMAIL) throw new Error("This account is not authorized for V2 testing.");
  const { error } = await client.auth.signInWithPassword({
    email: String(email).trim().toLowerCase(),
    password
  });

  if (error) {
    throw new Error("Invalid login credentials.");
  }

  try {
    return await getAuthenticatedProfile(client);
  } catch (error) {
    await client.auth.signOut({ scope: "local" });
    throw error;
  }
}

export async function secureSignOut(client) {
  requireLocalEnvironment();

  const { error } = await client.auth.signOut({
    scope: "local"
  });

  if (error) throw error;
}
