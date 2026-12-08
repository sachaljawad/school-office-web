/* ================================================================
   Talking to Supabase with the browser's Fetch API.
   - /auth/v1/...  sign up, sign in, refresh, sign out
   - /rest/v1/...  read and write the school's records
   No extra library is needed.
   ================================================================ */
/* global __SUPABASE_URL__, __SUPABASE_KEY__ */
export const SUPABASE_URL = String(__SUPABASE_URL__ || "").replace(/\/+$/, "");
export const SUPABASE_KEY = __SUPABASE_KEY__ || "";
export const isConfigured = () => !!(SUPABASE_URL && SUPABASE_KEY);
export const supabaseHost = () => { try { return new URL(SUPABASE_URL).host; } catch { return "(not set)"; } };

const SESSION_KEY = "school-office-react.session";
const TIMEOUT_MS = 20000;

export class ApiError extends Error {
  constructor(message, { status = 0, offline = false } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.offline = offline;
  }
}

/* ---------------- session (kept in this browser) ---------------- */
let session = readSession();
const listeners = new Set();
function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
}
function writeSession(s) {
  session = s;
  try { s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); } catch { /* private mode */ }
  listeners.forEach(f => f(s));
}
export const getSession = () => session;
export const onSessionChange = f => { listeners.add(f); return () => listeners.delete(f); };

function takeSession(j) {
  writeSession({
    access: j.access_token,
    refresh: j.refresh_token,
    expires: Date.now() + (j.expires_in || 3600) * 1000,
    email: j.user?.email || session?.email || "",
    name: j.user?.user_metadata?.name || session?.name || ""
  });
}

/* ---------------- low level request ---------------- */
async function raw(path, { method = "GET", body, headers = {}, auth = true } = {}) {
  if (!isConfigured()) throw new ApiError("The app is not connected to a database yet. Set SUPABASE_URL and SUPABASE_KEY (see README).");
  const h = { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...headers };
  if (auth && session?.access) h.Authorization = "Bearer " + session.access;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(SUPABASE_URL + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
  } catch (e) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    throw new ApiError(offline ? "No internet connection. Please check the connection and try again."
      : e.name === "AbortError" ? "The server took too long to answer. Please try again."
      : "Could not reach the database server. If this keeps happening, the Supabase project may be paused (open supabase.com and click Restore).", { offline: true });
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.msg || data.message || data.error_description || data.error)) || ("Request failed (" + res.status + ")");
    throw new ApiError(friendly(msg, res.status), { status: res.status });
  }
  return data;
}

function friendly(msg, status) {
  const m = String(msg);
  if (/invalid login credentials/i.test(m)) return "Wrong email or password.";
  if (/email not confirmed/i.test(m)) return "Please open the link in the confirmation email first, then sign in.";
  if (/user already registered/i.test(m)) return "An account with this email already exists. Please sign in instead.";
  if (/signups not allowed/i.test(m)) return "New accounts are switched off for this school. Ask the school owner to create your account.";
  if (/password should be at least/i.test(m)) return m;
  if (/rate limit/i.test(m)) return "Too many attempts. Please wait a minute and try again.";
  if (/relation .* does not exist|schema cache/i.test(m)) return "The database tables are missing. Run supabase/course-setup.sql in the Supabase SQL Editor.";
  if (status === 401 || status === 403 || /permission denied|row-level security/i.test(m)) return "You do not have permission to do this. Ask the school owner to approve your account.";
  return m;
}

/* refresh the sign-in when it is about to expire (only one refresh at a time) */
let refreshing = null;
async function refresh() {
  if (!session?.refresh) throw new ApiError("Please sign in again.", { status: 401 });
  if (!refreshing) {
    refreshing = raw("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refresh }, auth: false })
      .then(takeSession)
      .catch(e => { if (!e.offline) writeSession(null); throw e; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

/* request with sign-in; tries once more after refreshing an expired token */
export async function api(path, opt = {}) {
  if (session?.refresh && Date.now() > (session.expires || 0) - 60000) await refresh();
  try {
    return await raw(path, opt);
  } catch (e) {
    if (e.status === 401 && session?.refresh) { await refresh(); return raw(path, opt); }
    throw e;
  }
}

/* ---------------- authentication ---------------- */
export async function signIn(email, password) {
  const j = await raw("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password }, auth: false });
  takeSession(j);
  return session;
}

/* Returns "signed-in" or "confirm-email" (when Supabase sends a verification email first) */
export async function signUp(name, email, password) {
  const redirect = encodeURIComponent(window.location.origin + "/login");
  const j = await raw("/auth/v1/signup?redirect_to=" + redirect, { method: "POST", body: { email, password, data: { name } }, auth: false });
  if (j && j.access_token) { takeSession(j); return "signed-in"; }
  // Supabase returns a fake user with no identities when the email is already registered
  if (j && Array.isArray(j.identities) && j.identities.length === 0) throw new ApiError("An account with this email already exists. Please sign in instead.");
  return "confirm-email";
}

export async function signOut() {
  try { if (session?.access) await raw("/auth/v1/logout", { method: "POST" }); } catch { /* still sign out here */ }
  writeSession(null);
}

/* After clicking the link in the confirmation email, Supabase sends the user
   back with the sign-in in the address (#access_token=...). Keep it and tidy the address. */
export function takeSessionFromUrl() {
  const h = window.location.hash;
  if (!h || !h.includes("access_token=")) {
    if (h.includes("error_description=")) {
      const p = new URLSearchParams(h.slice(1));
      history.replaceState(null, "", window.location.pathname);
      return { error: p.get("error_description") };
    }
    return null;
  }
  const p = new URLSearchParams(h.slice(1));
  takeSession({ access_token: p.get("access_token"), refresh_token: p.get("refresh_token"), expires_in: +p.get("expires_in") || 3600, user: { email: emailFromJwt(p.get("access_token")) } });
  history.replaceState(null, "", window.location.pathname);
  return { ok: true };
}
function emailFromJwt(t) {
  try { return JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email || ""; } catch { return ""; }
}

/* Is this account on the school's members list? (row-level security only shows your own row) */
export async function checkMember() {
  const rows = await api("/rest/v1/members?select=email&limit=1");
  return Array.isArray(rows) && rows.length > 0;
}
