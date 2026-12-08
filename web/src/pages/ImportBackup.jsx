import { useState } from "react";
import { Link } from "react-router-dom";
import { logAction, saveDocs } from "../lib/docs.js";
import { allDocs, markBackedUp } from "../lib/backup.js";
import { supabaseHost } from "../lib/api.js";
import { Alert, Field } from "../components/ui.jsx";

const NAMES = {
  student: "Students", feerec: "Fee records", att: "Attendance days", settings: "Settings", cfg: "Setup lists",
  expense: "Expenses", staff: "Staff", payroll: "Payroll months", advance: "Staff advances", satt: "Staff attendance days",
  exam: "Exams", marks: "Exam marks", cert: "Certificates", photo: "Photos", plan: "Instalment plans", log: "Change log entries"
};
const MAX_MB = 50;

/* Bring in a backup file made with the original app's "Back up" button.
   Records are matched by their id, so importing the same file twice does not make duplicates. */
export default function ImportBackup() {
  const [file, setFile] = useState(null);
  const [backup, setBackup] = useState(null);
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [progress, setProgress] = useState(null);
  const [replace, setReplace] = useState(false);

  async function pick(e) {
    const f = e.target.files?.[0];
    setErr(""); setMsg(""); setBackup(null); setConfirm(""); setFile(f || null);
    if (!f) return;
    if (!/\.json$/i.test(f.name)) { setErr("Please choose the .json backup file made by the School Office app."); return; }
    if (f.size > MAX_MB * 1024 * 1024) { setErr(`This file is larger than ${MAX_MB} MB, which is too big for a School Office backup.`); return; }
    try {
      const b = JSON.parse(await f.text());
      if (b.app !== "school-office" || !Array.isArray(b.docs)) {
        if (b.state) throw new Error("This backup is from an older version of the app. Open it in the original app (Setup > PIN & Backup > Restore), then press Back up to save it in the new format.");
        throw new Error("This is not a School Office backup file.");
      }
      const docs = b.docs.filter(d => d && d.kind && d.id != null && d.data != null);
      const counts = {};
      docs.forEach(d => { counts[d.kind] = (counts[d.kind] || 0) + 1; });
      setBackup({ docs, counts, savedAt: b.savedAt });
    } catch (e2) {
      setErr(e2 instanceof SyntaxError ? "This file is damaged or is not a backup file." : e2.message);
    }
  }

  async function run() {
    if (confirm.trim().toUpperCase() !== "IMPORT") { setErr('Type IMPORT in the box to confirm.'); return; }
    setErr(""); setMsg("");
    const big = backup.docs.filter(d => d.kind === "photo"), small = backup.docs.filter(d => d.kind !== "photo");
    const total = backup.docs.length;
    try {
      setProgress({ done: 0, total });
      await saveDocs(small, done => setProgress({ done, total }));
      await saveDocs(big, done => setProgress({ done: small.length + done, total }), 20);
      let removed = 0;
      if (replace) {   // a full restore: records that are not in the backup are deleted (same as the original's Restore)
        const keep = new Set(backup.docs.map(d => d.kind + "/" + d.id));
        const extra = (await allDocs(false)).filter(d => !keep.has(d.kind + "/" + d.id)).map(d => ({ kind: d.kind, id: d.id, deleted: true }));
        await saveDocs(extra); removed = extra.length;
      }
      markBackedUp();
      await logAction(replace ? "Backup restored" : "Backup imported", `${total} records from ${file?.name || "backup file"}${removed ? `, ${removed} other records removed` : ""}`);
      setMsg(`Done. ${total} records were imported${removed ? ` and ${removed} records that were not in the backup were removed` : ""}.`);
      setBackup(null); setConfirm(""); setFile(null);
    } catch (e) {
      setErr(e.message + " Nothing is lost: you can run the import again, and records already imported are simply replaced.");
    } finally { setProgress(null); }
  }

  return (
    <>
      <div className="page-head"><div><h1>Import backup</h1><p className="muted">Load the school's records from a backup file made with the original School Office app.</p></div></div>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      {msg && <Alert kind="success" onClose={() => setMsg("")}>{msg} <Link to="/students">View students</Link></Alert>}

      <div className="card">
        <Alert kind="warn">
          This writes into the database at <b>{supabaseHost()}</b>. Records with the same id are replaced by the copy in the backup.
          Only import into the course/test database, never into the school's live database.
        </Alert>
        <Field label="Backup file (.json)">
          <input type="file" accept=".json,application/json" onChange={pick} disabled={!!progress} />
        </Field>

        {backup && (
          <>
            <h2 className="mt">What is in this backup</h2>
            {backup.savedAt && <p className="muted small">Made on {new Date(backup.savedAt).toLocaleString()}</p>}
            <table className="list compact"><tbody>
              {Object.entries(backup.counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                <tr key={k}><td>{NAMES[k] || k}</td><td className="r">{n}</td></tr>
              ))}
            </tbody></table>
            <label className="check mt"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} disabled={!!progress} /> Replace everything: also delete records that are not in this backup (a full restore)</label>
            <Field label='Type IMPORT to confirm'>
              <input value={confirm} onChange={e => setConfirm(e.target.value)} disabled={!!progress} />
            </Field>
            <div className="row">
              <button className="btn primary" onClick={run} disabled={!!progress || confirm.trim().toUpperCase() !== "IMPORT"}>
                {progress ? `Importing ${progress.done} of ${progress.total}...` : `Import ${backup.docs.length} records`}
              </button>
            </div>
            {progress && <div className="progress"><i style={{ width: (progress.done / Math.max(1, progress.total) * 100) + "%" }} /></div>}
          </>
        )}
      </div>
    </>
  );
}
