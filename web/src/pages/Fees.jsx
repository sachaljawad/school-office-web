import { useMemo, useState } from "react";
import { deleteDoc, getDoc, listDocs, logAction, saveDoc, takeReceiptNo } from "../lib/docs.js";
import {
  MONTHS, PAY_METHODS, STATUS_LABEL, byClass, currentFeeMonth, fmt, fmtDate, hasVal, isActive, isISODate,
  newFeeRecord, num, rc, rollSort, shiftDay, skey, today, uid
} from "../lib/school.js";
import { Alert, ErrorBox, Field, Loading, Modal, useAsync } from "../components/ui.jsx";

async function loadFees() {
  const [records, students, settings, feeCols] = await Promise.all([
    listDocs("feerec"), listDocs("student"), getDoc("settings", "main"), getDoc("cfg", "feeCols")
  ]);
  return { records, students, settings: settings || {}, feeCols: Array.isArray(feeCols) ? feeCols : [] };
}
/* "December 2026" -> 202612 so months sort newest first */
const monthKey = m => { const t = String(m).toLowerCase(), y = +(/\d{4}/.exec(t) || [0])[0], i = MONTHS.findIndex(x => t.includes(x.toLowerCase())); return y * 100 + (i + 1); };

export default function Fees() {
  const { data, error, loading, reload } = useAsync(loadFees, []);
  const [month, setMonth] = useState("");
  const [cls, setCls] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [payFor, setPayFor] = useState(null);
  const [histFor, setHistFor] = useState(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const records = data?.records || [];
  const cur = data?.settings.currency || "Rs.";
  const months = useMemo(() => [...new Set(records.map(r => r.month))].sort((a, b) => monthKey(b) - monthKey(a)), [records]);
  const shownMonth = (month === "__all" || months.includes(month)) ? month : (months[0] || "__all");
  const classes = useMemo(() => [...new Set(records.map(r => String(r.cls).trim()).filter(Boolean))].sort(byClass), [records]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return records.filter(r => {
      if (shownMonth !== "__all" && r.month !== shownMonth) return false;
      if (cls && String(r.cls).trim() !== cls) return false;
      const st = rc(r).st;
      if (status === "due" && !["unpaid", "partial", "overdue"].includes(st)) return false;
      if (status && status !== "due" && st !== status) return false;
      return !t || [r.name, r.father, r.rollNo, r.challanNo].some(v => String(v || "").toLowerCase().includes(t));
    }).sort((a, b) => monthKey(b.month) - monthKey(a.month) || byClass(a.cls, b.cls) || rollSort(a, b));
  }, [records, shownMonth, cls, status, q]);

  const sum = rows.reduce((s, r) => { const x = rc(r); s.due += x.due; s.paid += x.paid; s.out += x.out; return s; }, { due: 0, paid: 0, out: 0 });

  async function removeRecord(r) {
    if (!window.confirm(`Delete the ${r.month} fee record of ${r.name}, including its ${r.payments?.length || 0} payment(s)? This cannot be undone.`)) return;
    setErr("");
    try { await deleteDoc("feerec", r.id); await logAction("Challan record deleted", `${r.name}, ${r.month}`); setMsg("Fee record deleted."); await reload(); }
    catch (e) { setErr(e.message); }
  }
  const done = async text => { setPayFor(null); setHistFor(null); setAdding(false); setMsg(text); await reload(); };

  if (loading && !data) return <Loading text="Loading fee records..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  return (
    <>
      <div className="page-head">
        <div><h1>Fee collection</h1><p className="muted">Receive payments and track what is still due.</p></div>
        <button className="btn primary" onClick={() => setAdding(true)}>+ Add fee record</button>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>

      <div className="card">
        <div className="toolbar">
          <select value={shownMonth} onChange={e => setMonth(e.target.value)} aria-label="Month">
            {months.map(m => <option key={m}>{m}</option>)}
            <option value="__all">All months</option>
          </select>
          <select value={cls} onChange={e => setCls(e.target.value)} aria-label="Class">
            <option value="">All classes</option>
            {classes.map(c => <option key={c} value={c}>Class {c}</option>)}
          </select>
          <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
            <option value="">Any status</option>
            <option value="due">Still due</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input type="search" placeholder="Search name, roll no, challan..." value={q} onChange={e => setQ(e.target.value)} aria-label="Search" />
        </div>
        <div className="strip">
          <div><span>Records</span><b>{rows.length}</b></div>
          <div><span>Billed</span><b>{cur} {fmt(sum.due)}</b></div>
          <div><span>Collected</span><b>{cur} {fmt(sum.paid)}</b></div>
          <div><span>Outstanding</span><b className={sum.out ? "warn" : ""}>{cur} {fmt(sum.out)}</b></div>
        </div>

        {rows.length === 0 ? <p className="empty">{records.length ? "No fee records match." : "No fee records yet. Add one, or import a backup from the original app."}</p> : (
          <table className="list responsive">
            <thead><tr><th>Student</th><th>Month</th><th className="r">Due</th><th className="r">Paid</th><th className="r">Balance</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.map(r => {
                const x = rc(r);
                return (
                  <tr key={r.id}>
                    <td data-label="Student"><b>{r.name}</b><div className="muted small">Class {r.cls}{r.rollNo ? " · Roll " + r.rollNo : ""}{r.challanNo ? " · Challan " + r.challanNo : ""}</div></td>
                    <td data-label="Month">{r.month}{r.dueDate && <div className="muted small">Due {fmtDate(r.dueDate)}</div>}</td>
                    <td data-label="Due" className="r">{fmt(x.due)}</td>
                    <td data-label="Paid" className="r"><button className="linkbtn" onClick={() => setHistFor(r)}>{fmt(x.paid)}</button></td>
                    <td data-label="Balance" className="r"><b>{x.bal > 0 ? fmt(x.bal) : x.bal < 0 ? "Advance " + fmt(-x.bal) : "-"}</b></td>
                    <td data-label="Status"><span className={"pill " + x.st}>{STATUS_LABEL[x.st]}</span></td>
                    <td className="r actions">
                      {x.bal > 0 && !r.carried && <button className="btn sm primary" onClick={() => setPayFor(r)}>Receive</button>}
                      <button className="btn sm" onClick={() => setHistFor(r)}>Payments</button>
                      <button className="btn sm danger" onClick={() => removeRecord(r)}>Delete</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {payFor && <PayModal rec={payFor} cur={cur} onClose={() => setPayFor(null)} onDone={done} />}
      {histFor && <HistoryModal rec={histFor} cur={cur} onClose={() => setHistFor(null)} onDone={done} />}
      {adding && <AddRecordModal data={data} onClose={() => setAdding(false)} onDone={done} />}
    </>
  );
}

/* ---------------- receive a payment ---------------- */
function PayModal({ rec, cur, onClose, onDone }) {
  const x = rc(rec);
  const [f, setF] = useState({ date: today(), amount: String(Math.max(0, x.bal)), method: "Cash", ref: "" });
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => { setF(v => ({ ...v, [k]: e.target.value })); setErrors(v => ({ ...v, [k]: "" })); };
  const extra = num(f.amount) - Math.max(0, x.bal);

  async function submit(e) {
    e.preventDefault();
    const er = {};
    if (!isISODate(f.date)) er.date = "Please choose the payment date.";
    else if (f.date > today()) er.date = "The payment date cannot be in the future.";
    if (!hasVal(f.amount) || Number.isNaN(Number(String(f.amount).replace(/,/g, ""))) || num(f.amount) <= 0) er.amount = "Enter the amount received.";
    if (f.method !== "Cash" && f.ref.trim().length > 60) er.ref = "Keep the reference under 60 characters.";
    setErrors(er); setErr("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const latest = await getDoc("feerec", rec.id);
      if (!latest) throw new Error("This fee record was deleted by someone else.");
      const rno = await takeReceiptNo();
      const pay = { id: uid(), rno, date: f.date, amount: num(f.amount), method: f.method, ref: f.ref.trim() };
      await saveDoc("feerec", rec.id, { ...latest, payments: [...(latest.payments || []), pay] });
      await logAction("Payment received", `${cur} ${fmt(pay.amount)} from ${rec.name} for ${rec.month} (receipt ${rno}, ${pay.method})`);
      onDone(`Payment of ${cur} ${fmt(pay.amount)} saved for ${rec.name} (receipt ${rno}).`);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }

  return (
    <Modal title="Receive payment" onClose={onClose}>
      <p><b>{rec.name}</b> · {rec.month}{rec.challanNo ? " · Challan " + rec.challanNo : ""}</p>
      <div className="strip">
        <div><span>Amount due</span><b>{fmt(x.due)}</b></div>
        <div><span>Paid so far</span><b>{fmt(x.paid)}</b></div>
        <div><span>Balance</span><b>{fmt(Math.max(0, x.bal))}</b></div>
      </div>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Date" error={errors.date}><input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
        <Field label={"Amount (" + cur + ")"} error={errors.amount} hint={extra > 0 ? `The extra ${cur} ${fmt(extra)} is kept as advance.` : ""}>
          <input inputMode="decimal" value={f.amount} onChange={set("amount")} autoFocus />
        </Field>
        <Field label="Method"><select value={f.method} onChange={set("method")}>{PAY_METHODS.map(m => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Reference (optional)" error={errors.ref}><input value={f.ref} onChange={set("ref")} placeholder="Slip or transaction no" /></Field>
        <div className="row end wide">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? "Saving..." : "Save payment"}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- payment history (delete a wrong payment) ---------------- */
function HistoryModal({ rec, cur, onClose, onDone }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const pays = rec.payments || [];
  async function remove(p) {
    if (!window.confirm(`Delete this payment of ${cur} ${fmt(num(p.amount))}?`)) return;
    setBusy(p.id); setErr("");
    try {
      const latest = await getDoc("feerec", rec.id);
      if (!latest) throw new Error("This fee record was deleted by someone else.");
      await saveDoc("feerec", rec.id, { ...latest, payments: (latest.payments || []).filter(q => q.id !== p.id) });
      await logAction("Payment deleted", `${cur} ${fmt(num(p.amount))} of ${rec.name} for ${rec.month} (receipt ${p.rno || "-"})`);
      onDone("Payment deleted.");
    } catch (e) { setErr(e.message); setBusy(""); }
  }
  return (
    <Modal title={"Payments: " + rec.name + ", " + rec.month} onClose={onClose}>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      {(rec.items || []).length > 0 && (
        <table className="list compact"><tbody>
          {rec.items.map(([l, a], i) => <tr key={i}><td>{l}</td><td className="r">{fmt(num(a))}</td></tr>)}
          {num(rec.fineCharged) > 0 && <tr><td>Late fine</td><td className="r">{fmt(num(rec.fineCharged))}</td></tr>}
          <tr className="tot"><td>Total</td><td className="r">{fmt(rc(rec).due)}</td></tr>
        </tbody></table>
      )}
      {pays.length === 0 ? <p className="empty">No payments yet.</p> : (
        <table className="list compact">
          <thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th className="r">Amount</th><th></th></tr></thead>
          <tbody>
            {pays.map(p => (
              <tr key={p.id}>
                <td>{p.adj ? "-" : p.rno || "-"}</td><td>{fmtDate(p.date)}</td>
                <td>{p.method}{p.ref ? <div className="muted small">{p.ref}</div> : null}</td>
                <td className="r">{fmt(num(p.amount))}</td>
                <td className="r">{!p.adj && <button className="btn sm danger" disabled={busy === p.id} onClick={() => remove(p)}>Delete</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row end"><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/* ---------------- add a fee record by hand ---------------- */
function AddRecordModal({ data, onClose, onDone }) {
  const students = useMemo(() => data.students.filter(isActive).sort((a, b) => byClass(a.cls, b.cls) || rollSort(a, b)), [data.students]);
  const feeTotal = s => data.feeCols.reduce((t, c) => t + num(s?.fees?.[c.id]), 0);
  const [f, setF] = useState({ studentId: "", month: currentFeeMonth(), desc: "Tuition Fee", amount: "", dueDate: shiftDay(today(), 10) });
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => {
    const v = e.target.value;
    setF(o => {
      const n = { ...o, [k]: v };
      if (k === "studentId") { const t = feeTotal(students.find(s => s.id === v)); if (t > 0) { n.amount = String(t); n.desc = "Monthly fee"; } }
      return n;
    });
    setErrors(o => ({ ...o, [k]: "" }));
  };

  async function submit(e) {
    e.preventDefault();
    const st = students.find(s => s.id === f.studentId), er = {};
    if (!st) er.studentId = "Please choose a student.";
    if (!/^[A-Za-z]+ \d{4}$/.test(f.month.trim()) || !MONTHS.some(m => f.month.trim().toLowerCase().startsWith(m.toLowerCase()))) er.month = "Write the month like: December 2026";
    if (!f.desc.trim()) er.desc = "Please describe the fee.";
    if (Number.isNaN(Number(String(f.amount).replace(/,/g, ""))) || num(f.amount) <= 0) er.amount = "Enter an amount greater than 0.";
    if (!isISODate(f.dueDate)) er.dueDate = "Please choose the due date.";
    const month = f.month.trim().replace(/^\w/, c => c.toUpperCase());
    if (st && data.records.some(r => r.month === month && (r.studentId === st.id || r.skey === skey(st)))) er.month = `${st.name} already has a fee record for ${month}.`;
    setErrors(er); setErr("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const rec = newFeeRecord(st, { month, items: [[f.desc.trim(), num(f.amount)]], dueDate: f.dueDate });
      await saveDoc("feerec", rec.id, rec);
      await logAction("Challans recorded", `1 new challan(s) for ${month} (${st.name})`);
      onDone(`Fee record added for ${st.name}, ${month}.`);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }

  return (
    <Modal title="Add fee record" onClose={onClose}>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Student" error={errors.studentId} wide>
          <select value={f.studentId} onChange={set("studentId")} autoFocus>
            <option value="">Choose a student...</option>
            {students.map(s => <option key={s.id} value={s.id}>{s.name} ({s.father}) · Class {s.cls}{s.rollNo ? " · Roll " + s.rollNo : ""}</option>)}
          </select>
        </Field>
        <Field label="Fee month" error={errors.month}><input value={f.month} onChange={set("month")} /></Field>
        <Field label="Due date" error={errors.dueDate}><input type="date" value={f.dueDate} onChange={set("dueDate")} /></Field>
        <Field label="Description" error={errors.desc}><input value={f.desc} onChange={set("desc")} /></Field>
        <Field label="Amount" error={errors.amount}><input inputMode="decimal" value={f.amount} onChange={set("amount")} /></Field>
        <div className="row end wide">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? "Saving..." : "Add record"}</button>
        </div>
      </form>
    </Modal>
  );
}
