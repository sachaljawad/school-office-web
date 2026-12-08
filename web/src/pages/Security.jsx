import { useState } from "react";
import { Link } from "react-router-dom";
import { logAction, updateSettings } from "../lib/docs.js";
import { downloadBackup, lastBackupAt } from "../lib/backup.js";
import { pinHash, useLock } from "../context/LockContext.jsx";
import { Alert, Field } from "../components/ui.jsx";

/* Setup > PIN & Backup */
export function SecurityTab({ data, reload }) {
  const { refresh, unlockNow } = useLock();
  const S = data.settings, on = !!S.pinHash;
  const [p, setP] = useState({ cur: "", nw: "", nw2: "" });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(lastBackupAt());
  const set = k => e => { setP(o => ({ ...o, [k]: e.target.value.replace(/\D/g, "") })); setErrors(o => ({ ...o, [k]: "" })); };
  const valid = x => /^\d{4}$/.test(x);

  async function save(change, text) {
    setBusy(true); setErr(""); setMsg("");
    try { await updateSettings(() => change); unlockNow(); await refresh(); setP({ cur: "", nw: "", nw2: "" }); setMsg(text); await reload(); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  function turnOn(e) {
    e.preventDefault();
    const er = {};
    if (!valid(p.nw)) er.nw = "The PIN must be exactly 4 digits.";
    else if (p.nw !== p.nw2) er.nw2 = "The two PINs do not match.";
    setErrors(er); if (Object.keys(er).length) return;
    save({ pinHash: pinHash(p.nw) }, "PIN lock is now on.").then(() => logAction("PIN lock turned on", ""));
  }
  function change(off) {
    const er = {};
    if (pinHash(p.cur) !== S.pinHash) er.cur = "The current PIN is not correct.";
    if (!off && !valid(p.nw)) er.nw = "The new PIN must be exactly 4 digits.";
    setErrors(er); if (Object.keys(er).length) return;
    save({ pinHash: off ? "" : pinHash(p.nw) }, off ? "PIN lock turned off." : "PIN changed.").then(() => logAction(off ? "PIN lock turned off" : "PIN changed", ""));
  }
  async function backup() {
    setBusy(true); setErr(""); setMsg("");
    try { const n = await downloadBackup(); setLast(lastBackupAt()); setMsg(`Backup downloaded (${n} records). Keep it somewhere safe, e.g. a USB drive.`); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  const sel = (k, label, opts, hint) => (
    <Field label={label} hint={hint}>
      <select value={S[k]} disabled={busy} onChange={e => save({ [k]: e.target.value }, "Saved.")}>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </Field>
  );
  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <div className="card">
        <h2>PIN lock</h2>
        <p className="muted small">Set a 4-digit PIN here. Then the <b>Lock</b> button at the top locks the whole system instantly, and the PIN is needed to open it again. The PIN also protects Finance and Payroll. It is the same PIN as in the original app.</p>
        {on ? (
          <div className="form-grid">
            <p className="wide"><span className="pill paid">PIN lock is on</span></p>
            <Field label="Current PIN" error={errors.cur}><input type="password" inputMode="numeric" maxLength={8} value={p.cur} onChange={set("cur")} /></Field>
            <Field label="New PIN (4 digits, to change)" error={errors.nw}><input type="password" inputMode="numeric" maxLength={4} value={p.nw} onChange={set("nw")} /></Field>
            <div className="row wide"><button type="button" className="btn primary" disabled={busy} onClick={() => change(false)}>Change PIN</button><button type="button" className="btn danger" disabled={busy} onClick={() => change(true)}>Turn off PIN</button></div>
          </div>
        ) : (
          <form className="form-grid" onSubmit={turnOn} noValidate>
            <Field label="New PIN (4 digits)" error={errors.nw}><input type="password" inputMode="numeric" maxLength={4} value={p.nw} onChange={set("nw")} /></Field>
            <Field label="Type it again" error={errors.nw2}><input type="password" inputMode="numeric" maxLength={4} value={p.nw2} onChange={set("nw2")} /></Field>
            <div className="row wide"><button className="btn primary" disabled={busy}>Turn on PIN lock</button></div>
            <p className="muted small wide">Write the PIN down somewhere safe. If it is forgotten, the school owner can turn it off by clearing <code>pinHash</code> in the settings record in Supabase.</p>
          </form>
        )}
        <div className="form-grid mt">
          {sel("autoLockMin", "Lock the system automatically after no activity for", [["5", "5 minutes"], ["10", "10 minutes"], ["15", "15 minutes"], ["30", "30 minutes"], ["60", "1 hour"], ["0", "Never"]], "Works when a PIN is set.")}
        </div>
      </div>
      <div className="card">
        <h2>Backup</h2>
        <p className="muted small">Everything is already stored online in the database. A backup file is an extra copy you keep yourself: settings, students, fee records, expenses, payroll and more. It uses the same format as the original app, so it can be restored in either one.</p>
        <div className="toolbar">
          <button className="btn primary" disabled={busy} onClick={backup}>{busy ? "Preparing..." : "Download backup now"}</button>
          <Link className="btn" to="/import">Restore from a backup file</Link>
        </div>
        <p className="muted">{last ? "Last backup downloaded on " + new Date(last).toLocaleString() + " (on this computer)." : "No backup downloaded yet on this computer."}</p>
        <div className="form-grid">
          {sel("backupDays", "Remind me to make a backup every", [["3", "3 days"], ["7", "7 days"], ["14", "14 days"], ["30", "30 days"], ["0", "Never remind me"]])}
        </div>
      </div>
    </>
  );
}
