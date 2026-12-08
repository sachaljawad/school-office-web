import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { isConfigured } from "../lib/api.js";
import { isEmail } from "../lib/school.js";
import { Alert, Field, Loading } from "../components/ui.jsx";

function AuthCard({ title, sub, children }) {
  return (
    <div className="center-page">
      <div className="card narrow auth">
        <div className="auth-brand">School Office</div>
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
        {!isConfigured() && <Alert kind="error">This site is not connected to a database yet. Set SUPABASE_URL and SUPABASE_KEY, then build again (see README).</Alert>}
        {children}
      </div>
    </div>
  );
}

export function Login() {
  const { status, signIn, notice, clearNotice } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (status === "loading") return <div className="center-page"><Loading /></div>;
  if (status === "in") return <Navigate to={loc.state?.from || "/"} replace />;
  if (status === "pending") return <Navigate to="/pending" replace />;

  const set = k => e => { setForm(f => ({ ...f, [k]: e.target.value })); setErrors(x => ({ ...x, [k]: "" })); };
  async function submit(e) {
    e.preventDefault();
    const er = {};
    if (!isEmail(form.email)) er.email = "Please enter a valid email address.";
    if (!form.password) er.password = "Please enter your password.";
    setErrors(er); setError("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try { await signIn(form.email.trim(), form.password); nav(loc.state?.from || "/", { replace: true }); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <AuthCard title="Sign in" sub="Use the email and password of your school account.">
      <Alert kind="info" onClose={clearNotice}>{notice}</Alert>
      <Alert>{error}</Alert>
      <form onSubmit={submit} noValidate className="stack">
        <Field label="Email" error={errors.email}>
          <input type="email" autoComplete="email" value={form.email} onChange={set("email")} autoFocus />
        </Field>
        <Field label="Password" error={errors.password}>
          <input type="password" autoComplete="current-password" value={form.password} onChange={set("password")} />
        </Field>
        <button className="btn primary big" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
      </form>
      <p className="muted center">No account yet? <Link to="/register">Register</Link></p>
    </AuthCard>
  );
}

export function Register() {
  const { status, signUp } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  if (status === "in") return <Navigate to="/" replace />;
  if (status === "pending") return <Navigate to="/pending" replace />;

  const set = k => e => { setForm(f => ({ ...f, [k]: e.target.value })); setErrors(x => ({ ...x, [k]: "" })); };
  function validate() {
    const er = {};
    if (form.name.trim().length < 2) er.name = "Please enter your full name.";
    if (!isEmail(form.email)) er.email = "Please enter a valid email address.";
    if (form.password.length < 8) er.password = "Use at least 8 characters.";
    else if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) er.password = "Use both letters and numbers.";
    if (form.confirm !== form.password) er.confirm = "The two passwords do not match.";
    return er;
  }
  async function submit(e) {
    e.preventDefault();
    const er = validate(); setErrors(er); setError("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const r = await signUp(form.name.trim(), form.email.trim(), form.password);
      if (r === "confirm-email") setDone(true);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (done) return (
    <AuthCard title="Check your email" sub={"We sent a confirmation link to " + form.email + ". Open it to finish creating your account, then sign in."}>
      <Link className="btn primary big" to="/login">Go to sign in</Link>
    </AuthCard>
  );

  return (
    <AuthCard title="Create an account" sub="The first account becomes the school owner. Later accounts need the owner's approval.">
      <Alert>{error}</Alert>
      <form onSubmit={submit} noValidate className="stack">
        <Field label="Full name" error={errors.name}><input autoComplete="name" value={form.name} onChange={set("name")} autoFocus /></Field>
        <Field label="Email" error={errors.email}><input type="email" autoComplete="email" value={form.email} onChange={set("email")} /></Field>
        <Field label="Password" error={errors.password} hint="At least 8 characters, with letters and numbers.">
          <input type="password" autoComplete="new-password" value={form.password} onChange={set("password")} />
        </Field>
        <Field label="Confirm password" error={errors.confirm}><input type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} /></Field>
        <button className="btn primary big" disabled={busy}>{busy ? "Creating account..." : "Register"}</button>
      </form>
      <p className="muted center">Already have an account? <Link to="/login">Sign in</Link></p>
    </AuthCard>
  );
}

/* signed in, but not yet on the school's members list */
export function Pending() {
  const { status, user, signOut, recheck, notice } = useAuth();
  const [busy, setBusy] = useState(false);
  if (status === "loading") return <div className="center-page"><Loading /></div>;
  if (status === "out") return <Navigate to="/login" replace />;
  if (status === "in") return <Navigate to="/" replace />;
  return (
    <AuthCard title="Waiting for approval" sub={"You are signed in as " + (user?.email || "") + ", but the school owner has not approved this account yet."}>
      {notice && <Alert kind="info">{notice}</Alert>}
      <p className="muted">The owner approves you by running this line in Supabase &gt; SQL Editor:</p>
      <pre className="errpre">{"insert into public.members (email) values ('" + (user?.email || "").replace(/'/g, "''") + "') on conflict do nothing;"}</pre>
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); await recheck(); setBusy(false); }}>{busy ? "Checking..." : "Check again"}</button>
        <button className="btn" onClick={signOut}>Sign out</button>
      </div>
    </AuthCard>
  );
}
