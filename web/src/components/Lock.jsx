import { useEffect, useRef, useState } from "react";
import { useLock } from "../context/LockContext.jsx";
import { useAuth } from "../context/AuthContext.jsx";

/* PIN entry used by the lock screen and by locked pages */
function PinForm({ onDone, title, sub, extra }) {
  const { tryPin } = useLock();
  const [v, setV] = useState("");
  const [err, setErr] = useState("");
  const [wait, setWait] = useState(0);
  const fails = useRef(0);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, [wait]);
  useEffect(() => { if (!wait) return; const t = setInterval(() => setWait(w => Math.max(0, w - 1)), 1000); return () => clearInterval(t); }, [wait]);
  const check = (val, submitted) => {
    if (wait) return;
    if (tryPin(val)) { fails.current = 0; onDone?.(); return; }
    if (!submitted) return;
    fails.current++; setV("");
    if (fails.current >= 5) { fails.current = 0; setWait(30); setErr(""); }   // slow down guessing, like the original
    else setErr("Wrong PIN. Please try again.");
  };
  return (
    <form className="stack pin-form" onSubmit={e => { e.preventDefault(); check(v, true); }}>
      <h2>{title}</h2>
      {sub && <p className="muted">{sub}</p>}
      <input ref={ref} type="password" inputMode="numeric" autoComplete="off" maxLength={8} className="pin-in" aria-label="PIN" value={v} disabled={!!wait}
        onChange={e => { setV(e.target.value); setErr(""); if (e.target.value.length >= 4) check(e.target.value, false); }} />
      {wait ? <small className="err">Too many wrong tries. Wait {wait} seconds.</small> : err && <small className="err">{err}</small>}
      <button className="btn primary" disabled={!!wait}>Unlock</button>
      {extra}
    </form>
  );
}

/* covers the whole app while it is locked; only the PIN (or signing out) opens it */
export function LockScreen() {
  const { locked } = useLock();
  const { signOut } = useAuth();
  if (!locked) return null;
  return (
    <div className="lock-bg" role="dialog" aria-modal="true" aria-label="System locked">
      <div className="card narrow">
        <PinForm title="School Office is locked" sub="Type the 4-digit PIN to open it."
          extra={<button type="button" className="linkbtn" onClick={signOut}>Sign out instead</button>} />
      </div>
    </div>
  );
}

/* Finance and Payroll: ask for the PIN once per visit (when a PIN is set) */
export function PinGate({ children, what }) {
  const { pinOk } = useLock();
  if (pinOk) return children;
  return <div className="card narrow" style={{ margin: "40px auto" }}><PinForm title={what + " is protected"} sub="Type the PIN to continue." /></div>;
}

export function LockButton() {
  const { hasPin, lockNow } = useLock();
  const [hint, setHint] = useState(false);
  return (
    <>
      <button className="tab out" title={hasPin ? "Lock the whole system now. A PIN is needed to open it again." : "Set a 4-digit PIN in Setup > PIN & Backup first."}
        onClick={() => hasPin ? lockNow() : setHint(true)}>Lock</button>
      {hint && <span className="lock-hint" role="status" onClick={() => setHint(false)}>Set a PIN in Setup &gt; PIN &amp; Backup first.</span>}
    </>
  );
}
