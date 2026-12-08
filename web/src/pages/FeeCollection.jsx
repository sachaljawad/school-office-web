import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { deleteDoc, getDoc, logAction, saveDoc, saveDocs } from "../lib/docs.js";
import { updateCfg, updateStudents } from "../lib/cfg.js";
import { makeFeeCalc } from "../lib/fees.js";
import { buildXlsx, cellOut, download } from "../lib/excel.js";
import { PAY_METHODS, ST_LABEL, dueByStudent, finMonths, fineFor, moneyOf, phoneFor, stmtData, takeReceiptNos } from "../lib/finance.js";
import {
  MONTHS, byClass, currentFeeMonth, daysBetween, fillTpl, fmt, fmtDate, hasVal, inWords, isActive, isISODate, key, newFeeRecord, num, rc, realPay, rollSort,
  setFee, shiftDay, skey, today, uid, waLink, waNumber
} from "../lib/school.js";
import { L } from "../lib/labels.jsx";
import { DocHead, usePrintDoc } from "../components/Print.jsx";
import { Alert, Field, Modal } from "../components/ui.jsx";

const monthKey = m => { const t = String(m).toLowerCase(), y = +(/\d{4}/.exec(t) || [0])[0], i = MONTHS.findIndex(x => t.includes(x.toLowerCase())); return y * 100 + (i + 1); };
const Badge = ({ st }) => <span className={"pill " + st}>{ST_LABEL[st]}</span>;

export default function FeeCollection({ data, reload }) {
  const S = data.settings, money = moneyOf(S);
  const records = data.records;
  const months = useMemo(() => finMonths(records), [records]);
  const [month, setMonth] = useState("");
  const [cls, setCls] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(() => new Set());
  const [modal, setModal] = useState(null);   // { type, rec | k }
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [doc, printDoc] = usePrintDoc();

  const shownMonth = month === "__all" || months.includes(month) ? month : (months[0] || "__all");
  const classes = useMemo(() => [...new Set(records.map(r => String(r.cls).trim()).filter(Boolean))].sort(byClass), [records]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return records.filter(r => {
      if (shownMonth !== "__all" && r.month !== shownMonth) return false;
      if (cls && String(r.cls).trim() !== cls) return false;
      if (status) { const st = rc(r).st; if (status === "due" ? !["unpaid", "partial", "overdue"].includes(st) : st !== status) return false; }
      return !t || [r.name, r.father, r.rollNo, r.challanNo].some(v => String(v ?? "").toLowerCase().includes(t));
    }).sort((a, b) => a.month === b.month ? String(a.challanNo).localeCompare(String(b.challanNo), undefined, { numeric: true }) : (b.created || 0) - (a.created || 0));
  }, [records, shownMonth, cls, status, q]);
  let billed = 0, paid = 0, out = 0, nPaid = 0;
  rows.forEach(r => { const x = rc(r); billed += x.due; paid += x.paid; out += x.out; if (x.st === "paid") nPaid++; });
  const pct = billed ? Math.round(paid / billed * 100) : 0;
  const allSel = rows.length > 0 && rows.every(r => sel.has(r.id));

  // messages appear after the list has refreshed, so the two always agree
  const act = async fn => { setBusy(true); setErr(""); setMsg(""); try { const m = await fn(); await reload(); if (m) setMsg(m); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const done = async text => { setModal(null); await reload(); setMsg(text || ""); };
  const openRec = (type, r) => setModal({ type, id: r.id });
  const modalRec = modal?.id ? records.find(r => r.id === modal.id) : null;

  /* ---------- bulk actions ---------- */
  const bulkPaid = () => {
    const recs = records.filter(r => sel.has(r.id) && rc(r).bal > 0 && !r.carried);
    if (!recs.length) { setErr("Tick the unpaid challans you want to mark as paid."); return; }
    const total = recs.reduce((s, r) => s + rc(r).bal, 0);
    if (!window.confirm(`Mark ${recs.length} challan(s) as fully paid today (${money(total)}, cash)?\nLate fines are not added. Use 'Receive' for individual payments with a fine or a different method.`)) return;
    act(async () => {
      const nos = await takeReceiptNos(recs.length);
      const latest = await Promise.all(recs.map(r => getDoc("feerec", r.id)));
      const out2 = [];
      latest.forEach((l, i) => { if (!l) return; const amt = rc(l).bal; if (amt <= 0) return; out2.push({ kind: "feerec", id: l.id, data: { ...l, payments: [...(l.payments || []), { id: uid(), rno: nos[i], date: today(), amount: amt, method: "Cash", ref: "" }] } }); });
      await saveDocs(out2);
      await logAction("Marked as paid", `${out2.length} challan(s), total ${money(total)}: ${recs.map(r => r.name).join(", ")}`);
      setSel(new Set());
      return `${out2.length} challan(s) marked as paid.`;
    });
  };
  const carry = () => {
    const dues = new Map(), has = new Set();
    records.forEach(r => { has.add(r.skey); const o = rc(r).out; if (o > 0) dues.set(r.skey, (dues.get(r.skey) || 0) + o); });
    const targets = data.students.filter(isActive).filter(r => has.has(skey(r)));
    if (!targets.length) { setErr("None of the students in the list have recorded challans yet."); return; }
    const withDues = targets.filter(r => dues.get(skey(r)) > 0), total = withDues.reduce((s, r) => s + dues.get(skey(r)), 0);
    if (!window.confirm(`This prepares the next month's challans:\n\n• ${withDues.length} student(s) get their unpaid balance (total ${money(total)}) put in the Arrears column.\n• Students who have paid everything get Arrears cleared.\n• The old unpaid challans are marked 'Carried forward' so the amount is not counted twice.\n\nContinue?`)) return;
    act(async () => {
      let col = data.feeCols.find(c => key(c.name) === "arrears");
      if (!col) { const nc = { id: uid(), name: "Arrears" }; const cols = await updateCfg("feeCols", cur => (cur || []).some(c => key(c.name) === "arrears") ? cur : [...(cur || []), nc], []); col = cols.find(c => key(c.name) === "arrears"); }
      await updateStudents(targets.map(r => r.id), s => { const d = dues.get(skey(s)) || 0; return setFee(s, col.id, d > 0 ? String(Math.round(d * 100) / 100) : ""); });
      const keys = new Set(targets.map(skey)), now = Date.now();
      await saveDocs(records.filter(r => keys.has(r.skey) && rc(r).out > 0).map(r => ({ kind: "feerec", id: r.id, data: { ...r, carried: true, carriedAt: now } })));
      await logAction("Dues carried to Arrears", `${withDues.length} student(s), total ${money(total)}`);
      return `Arrears updated for ${targets.length} students. Change the fee month in Setup before printing the next challans.`;
    });
  };
  const delMonth = () => {
    if (shownMonth === "__all") { setErr("Choose a single month first."); return; }
    const recs = records.filter(r => r.month === shownMonth);
    if (!window.confirm(`Delete all ${recs.length} challan records for "${shownMonth}" (including their payments)? This cannot be undone.`)) return;
    act(async () => { await saveDocs(recs.map(r => ({ kind: "feerec", id: r.id, deleted: true }))); await logAction("Month's records deleted", `${recs.length} challan record(s) for ${shownMonth}`); setMonth(""); return `${recs.length} records deleted.`; });
  };
  const exportXlsx = () => {
    if (!rows.length) { setErr("Nothing to export."); return; }
    const head = ["Month", "Challan No", "Roll / GR No", "Student Name", "Father Name", "Class", "Section", "Fee Amount", "Late Fine", "Amount Due", "Paid", "Balance", "Status", "Last Payment Date", "Method"];
    const body = rows.map(r => { const x = rc(r), l = (r.payments || [])[(r.payments || []).length - 1] || {};
      return [r.month, cellOut(r.challanNo), cellOut(r.rollNo), r.name, r.father, cellOut(r.cls), r.section, num(r.total), num(r.fineCharged), x.due, x.paid, Math.max(0, x.bal), ST_LABEL[x.st], l.date ? fmtDate(l.date) : "", l.method || ""]; });
    download(buildXlsx([head, ...body], [14, 11, 12, 24, 22, 8, 8, 12, 10, 12, 12, 12, 15, 16, 14], "Fee Collection"),
      "Fee-Collection-" + (shownMonth !== "__all" ? shownMonth : "All").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") + ".xlsx");
  };
  const printReceipt = (rec, p) => printDoc(<ReceiptDoc S={S} logo={data.logo} rec={rec} p={p} />, "portrait");

  if (!records.length) return (
    <div className="card empty">
      <h3>No challans recorded yet</h3>
      <p>When you print challans they are recorded here, so you can mark them as paid and see who still owes fees.</p>
      <div className="row" style={{ justifyContent: "center" }}><Link className="btn primary" to="/challans">Go to Challans</Link><button className="btn" onClick={() => setModal({ type: "add" })}>+ Add fee record</button></div>
      {modal?.type === "add" && <AddRecordModal data={data} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );

  return (
    <>
      {doc}
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <div className="card">
        <div className="toolbar">
          <button className="btn primary" onClick={() => setModal({ type: "quick" })}>Receive a fee payment</button>
          <button className="btn" onClick={() => setModal({ type: "add" })}>+ Add fee record</button>
          <span className="grow" />
          <button className="btn" disabled={busy} onClick={bulkPaid}>Mark selected as paid</button>
          <button className="btn wa-btn" onClick={() => setModal({ type: "remind" })}>WhatsApp reminders</button>
          <button className="btn" disabled={busy} onClick={carry}>Carry dues to Arrears</button>
          <button className="btn" onClick={exportXlsx}>Export to Excel</button>
          <button className="btn danger" disabled={busy} onClick={delMonth}>Delete this month's records</button>
        </div>
        <div className="toolbar">
          <select value={shownMonth} onChange={e => setMonth(e.target.value)} aria-label="Month">{months.map(m => <option key={m}>{m}</option>)}<option value="__all">All months</option></select>
          <select value={cls} onChange={e => setCls(e.target.value)} aria-label="Class"><option value="">All classes</option>{classes.map(c => <option key={c} value={c}>{c}</option>)}</select>
          <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
            <option value="">All statuses</option><option value="due">Not fully paid</option>
            {Object.entries(ST_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input type="search" placeholder="Search name, roll no, challan..." value={q} onChange={e => setQ(e.target.value)} aria-label="Search" />
        </div>
        <div className="strip">
          <div><span>Challans</span><b>{rows.length}</b></div>
          <div><span>Billed</span><b>{money(billed)}</b></div>
          <div><span>Collected</span><b>{money(paid)}</b></div>
          <div><span>Still due</span><b className={out ? "warn" : ""}>{money(out)}</b></div>
          <div className="prog"><span>{nPaid} of {rows.length} paid · {pct}% of amount collected</span><div className="progress"><i style={{ width: Math.min(100, pct) + "%" }} /></div></div>
        </div>
        {!rows.length ? <p className="empty">No challans match these filters.</p> : (
          <div className="table-scroll">
            <table className="list responsive">
              <thead><tr>
                <th style={{ width: 34 }}><input type="checkbox" checked={allSel} aria-label="Select all shown" onChange={e => setSel(s => { const n = new Set(s); rows.forEach(r => e.target.checked ? n.add(r.id) : n.delete(r.id)); return n; })} /></th>
                {shownMonth === "__all" && <th>Month</th>}<th>Challan</th><th>Roll / GR</th><th>Student</th><th>Class</th><th className="r">Amount due</th><th className="r">Paid</th><th className="r">Balance</th><th>Status</th><th>Last payment</th><th></th>
              </tr></thead>
              <tbody>
                {rows.map(r => {
                  const x = rc(r), last = (r.payments || [])[(r.payments || []).length - 1];
                  return (
                    <tr key={r.id}>
                      <td data-label="Select"><input type="checkbox" checked={sel.has(r.id)} aria-label={"Select " + r.name} onChange={e => setSel(s => { const n = new Set(s); e.target.checked ? n.add(r.id) : n.delete(r.id); return n; })} /></td>
                      {shownMonth === "__all" && <td data-label="Month">{r.month}</td>}
                      <td data-label="Challan">{r.challanNo}</td><td data-label="Roll / GR">{r.rollNo}</td>
                      <td data-label="Student"><button className="linkbtn" title="Open account statement" onClick={() => setModal({ type: "stmt", k: r.skey })}><b>{r.name}</b></button><div className="muted small">{r.father}</div></td>
                      <td data-label="Class">{[r.cls, r.section].filter(hasVal).join(" - ")}</td>
                      <td data-label="Amount due" className="r">{fmt(x.due)}{num(r.fineCharged) > 0 && <div className="muted small">incl. fine</div>}</td>
                      <td data-label="Paid" className="r"><button className="linkbtn" onClick={() => openRec("hist", r)}>{fmt(x.paid)}</button></td>
                      <td data-label="Balance" className="r"><b>{x.bal > 0 ? fmt(x.bal) : x.bal < 0 ? "Advance " + fmt(-x.bal) : "-"}</b></td>
                      <td data-label="Status"><Badge st={x.st} /></td>
                      <td data-label="Last payment">{last ? <>{fmtDate(last.date)}<div className="muted small">{last.method}</div></> : <span className="muted">-</span>}</td>
                      <td className="r actions">{x.bal > 0 && !r.carried ? <button className="btn sm primary" onClick={() => openRec("pay", r)}>Receive</button> : <button className="btn sm" onClick={() => openRec("hist", r)}>Details</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal?.type === "pay" && modalRec && <PayModal rec={modalRec} data={data} onClose={() => setModal(null)} onDone={done} printReceipt={printReceipt} />}
      {modal?.type === "hist" && modalRec && <HistoryModal rec={modalRec} data={data} onClose={() => setModal(null)} onDone={done} reload={reload}
        onPay={() => setModal({ type: "pay", id: modalRec.id })} onStatement={() => setModal({ type: "stmt", k: modalRec.skey })} printReceipt={printReceipt} />}
      {modal?.type === "stmt" && <StatementModal k={modal.k} data={data} onClose={() => setModal(null)} printDoc={printDoc} />}
      {modal?.type === "remind" && <RemindersModal rows={rows} data={data} onClose={() => setModal(null)} />}
      {modal?.type === "quick" && <QuickPayModal data={data} onClose={() => setModal(null)} onPick={r => setModal({ type: "pay", id: r.id })} />}
      {modal?.type === "add" && <AddRecordModal data={data} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}

/* ================================================================
   Receive a payment
   ================================================================ */
function PayModal({ rec, data, onClose, onDone, printReceipt }) {
  const S = data.settings, money = moneyOf(S);
  const x = rc(rec), overdue = rec.dueDate && today() > rec.dueDate;
  const [f, setF] = useState({ date: today(), method: "Cash", ref: "", fine: !!overdue });
  const fineAmt = date => num(rec.fineCharged) ? 0 : fineFor(rec, date);
  const [amount, setAmount] = useState(String(Math.max(0, x.bal) + (overdue ? fineAmt(today()) : 0)));
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fine = f.fine ? fineAmt(f.date) : 0, fineNow = fineAmt(f.date);
  const extra = num(amount) - Math.max(0, x.bal) - fine;
  const student = data.students.find(s => skey(s) === rec.skey);
  const monthly = student ? makeFeeCalc({ ...data, rows: data.students }).rowTotal(student) : 0;
  const setField = k => e => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    const next = { ...f, [k]: v }; setF(next); setErrors(o => ({ ...o, [k]: "" }));
    if (k === "fine" || k === "date") setAmount(String(Math.max(0, x.bal) + (next.fine ? fineAmt(next.date) : 0)));
  };
  const wa = waNumber(phoneFor(rec, data.students));

  async function submit(how) {
    const er = {};
    if (!isISODate(f.date)) er.date = "Choose the payment date.";
    else if (f.date > today()) er.date = "The payment date cannot be in the future.";
    if (Number.isNaN(Number(String(amount).replace(/,/g, ""))) || num(amount) <= 0) er.amount = "Please enter the amount received.";
    setErrors(er); setErr("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const latest = await getDoc("feerec", rec.id);
      if (!latest) throw new Error("This fee record was deleted by someone else.");
      const [rno] = await takeReceiptNos(1);
      const pay = { id: uid(), rno, date: f.date, amount: num(amount), method: f.method, ref: f.ref.trim() };
      const next = { ...latest, payments: [...(latest.payments || []), pay] };
      if (fine > 0) next.fineCharged = fine;
      await saveDoc("feerec", rec.id, next);
      await logAction("Payment received", `${money(pay.amount)} from ${rec.name} for ${rec.month} (receipt ${rno}, ${pay.method})${fine ? ", fine " + money(fine) : ""}`);
      if (how === "print") printReceipt(next, pay);
      if (how === "wa") openReceiptWa(S, next, pay, phoneFor(rec, data.students));
      onDone(`Payment of ${money(pay.amount)} saved for ${rec.name} (receipt ${rno}).`);
    } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title="Receive payment" onClose={onClose}>
      <p><b>{rec.name}</b> · Challan {rec.challanNo} · {rec.month}{overdue && <span className="warn"> · due date {fmtDate(rec.dueDate)} has passed</span>}</p>
      <div className="strip"><div><span>Amount due</span><b>{fmt(x.due)}</b></div><div><span>Paid so far</span><b>{fmt(x.paid)}</b></div><div><span>Balance</span><b>{fmt(Math.max(0, x.bal))}</b></div></div>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <form className="form-grid" onSubmit={e => { e.preventDefault(); submit(""); }} noValidate>
        <Field label="Date" error={errors.date}><input type="date" max={today()} value={f.date} onChange={setField("date")} /></Field>
        <Field label={"Amount (" + (S.currency || "") + ")"} error={errors.amount}><input inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setErrors(o => ({ ...o, amount: "" })); }} autoFocus /></Field>
        <Field label="Method"><select value={f.method} onChange={setField("method")}>{PAY_METHODS.map(m => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Reference (optional)"><input value={f.ref} onChange={setField("ref")} placeholder="Slip or transaction no" /></Field>
        {fineNow > 0 && <label className="check wide"><input type="checkbox" checked={f.fine} onChange={setField("fine")} /> Add late payment fine ({money(fineNow)}{rec.fineMode === "daily" ? `, ${daysBetween(rec.dueDate, f.date)} days late` : ""})</label>}
        <p className="muted small wide">
          {extra > 0 ? <>The extra <b>{money(extra)}</b> will be kept as advance and taken off the next challan(s).</> :
            monthly > 0 ? <button type="button" className="linkbtn" onClick={() => setAmount(String(num(amount) + monthly))}>+ Also pay next month in advance ({money(monthly)})</button> : null}
        </p>
        <div className="row end wide">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          {wa && <button type="button" className="btn wa-btn" disabled={busy} onClick={() => submit("wa")}>Save &amp; WhatsApp receipt</button>}
          <button type="button" className="btn" disabled={busy} onClick={() => submit("print")}>Save &amp; print receipt</button>
          <button className="btn primary" disabled={busy}>{busy ? "Saving..." : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}

function openReceiptWa(S, rec, p, phone) {
  const money = moneyOf(S), pays = rec.payments || [], idx = pays.findIndex(q => q.id === p.id);
  const after = rc(rec).due - pays.slice(0, idx + 1).reduce((s, q) => s + num(q.amount), 0);
  const link = waLink(phone, fillTpl(S.waReceipt, {
    father: rec.father, name: rec.name, class: [rec.cls, rec.section].filter(hasVal).join("-"), paid: money(num(p.amount)), date: fmtDate(p.date),
    receipt: p.rno, month: rec.month, balance: after > 0 ? "Remaining balance: " + money(after) + "." : "The fee for " + rec.month + " is now fully paid.", school: S.schoolName
  }));
  if (link) window.open(link, "_blank", "noopener");
}

/* two copies of a receipt on one A4 page, same as the original */
function ReceiptDoc({ S, logo, rec, p }) {
  const both = S.printLang === "both", money = moneyOf(S);
  const pays = rec.payments || [], idx = pays.findIndex(q => q.id === p.id), x = rc(rec);
  const before = pays.slice(0, idx).reduce((s, q) => s + num(q.amount), 0), after = x.due - before - num(p.amount);
  const half = copy => (
    <div className="half">
      <div style={{ textAlign: "right" }}><span className="copylbl"><L en={copy} both={both} /></span></div>
      <DocHead settings={S} logo={logo} title={<L en="FEE RECEIPT" both={both} />} sub={<><L en="Receipt No." both={both} /> <b>{p.rno}</b></>} />
      <div className="kvd">
        <div><i><L en="Date" both={both} /></i><b>{fmtDate(p.date)}</b></div><div><i><L en="Fee Month" both={both} /></i><b>{rec.month}</b></div>
        <div><i><L en="Student" both={both} /></i><b>{rec.name}</b></div><div><i><L en="Father" both={both} /></i><b>{rec.father}</b></div>
        <div><i><L en="Class / Section" both={both} /></i><b>{[rec.cls, rec.section].filter(hasVal).join(" - ")}</b></div><div><i><L en="Roll / GR No." both={both} /></i><b>{rec.rollNo}</b></div>
        <div><i><L en="Challan No." both={both} /></i><b>{rec.challanNo}</b></div><div><i><L en="Paid by" both={both} /></i><b>{p.method}{hasVal(p.ref) ? ` (${p.ref})` : ""}</b></div>
      </div>
      <div className="bigamt"><span><L en="Amount received" both={both} /></span><b>{money(num(p.amount))}</b></div>
      <div className="muted" style={{ marginBottom: 6 }}><L en="In words" both={both} />: {S.currency} {inWords(num(p.amount))} Only</div>
      <table className="dt"><tbody>
        <tr><th><L en="Challan amount" both={both} />{num(rec.fineCharged) ? " (incl. fine)" : ""}</th><th><L en="Paid before" both={both} /></th><th><L en="This payment" both={both} /></th><th><L en="Balance remaining" both={both} /></th></tr>
        <tr><td className="r">{fmt(x.due)}</td><td className="r">{fmt(before)}</td><td className="r"><b>{fmt(num(p.amount))}</b></td><td className="r"><b>{after > 0 ? fmt(after) : "Nil"}</b></td></tr>
      </tbody></table>
      <div className="sig"><div><L en="Parent / Depositor" both={both} /></div><div><L en="Received by (Accounts)" both={both} /></div></div>
    </div>
  );
  return <>{half("Office copy")}<div className="cutline" />{half("Parent copy")}</>;
}

/* ================================================================
   Record details: items, fine, payments
   ================================================================ */
function HistoryModal({ rec, data, onClose, onDone, reload, onPay, onStatement, printReceipt }) {
  const S = data.settings, money = moneyOf(S), x = rc(rec);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const wa = waNumber(phoneFor(rec, data.students));
  const change = async (fn, logA, logD) => {
    setBusy(true); setErr("");
    try { const l = await getDoc("feerec", rec.id); if (!l) throw new Error("This fee record was deleted by someone else."); await saveDoc("feerec", rec.id, fn(l)); await logAction(logA, logD); await reload(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const delPay = p => { if (window.confirm(`Delete this payment of ${money(num(p.amount))}?`)) change(l => ({ ...l, payments: (l.payments || []).filter(q => q.id !== p.id) }), "Payment deleted", `${money(num(p.amount))} of ${rec.name} for ${rec.month} (receipt ${p.rno || "-"})`); };
  const delRec = async () => {
    if (!window.confirm("Delete this challan record and its payments from Finance?")) return;
    try { await deleteDoc("feerec", rec.id); await logAction("Challan record deleted", `${rec.name}, ${rec.month} (${money(x.due)})`); onDone("Record deleted."); } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title="Challan details" onClose={onClose}>
      <p><b>{rec.name}</b> · Challan {rec.challanNo} · {rec.month} · due {fmtDate(rec.dueDate)}</p>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <table className="list compact"><tbody>
        {(rec.items || []).map(([l, a], i) => <tr key={i}><td>{l}</td><td className="r">{fmt(num(a))}</td></tr>)}
        {num(rec.fineCharged) > 0 && <tr><td>Late fine <button className="linkbtn small" disabled={busy} onClick={() => change(l => ({ ...l, fineCharged: 0 }), "Late fine removed", `${money(num(rec.fineCharged))} for ${rec.name}, ${rec.month}`)}>(remove)</button></td><td className="r">{fmt(num(rec.fineCharged))}</td></tr>}
        <tr className="tot"><td>Amount due</td><td className="r">{fmt(x.due)}</td></tr>
      </tbody></table>
      <h3 className="sec mt">Payments</h3>
      {!(rec.payments || []).length ? <p className="muted">No payments yet.</p> : (
        <table className="list compact">
          <thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th className="r">Amount</th><th></th></tr></thead>
          <tbody>{rec.payments.map(p => p.adj ? (
            <tr key={p.id}><td className="muted">-</td><td>{fmtDate(p.date)}</td><td className="muted">{p.method}</td><td className="r">{fmt(num(p.amount))}</td><td></td></tr>
          ) : (
            <tr key={p.id}><td>{p.rno || "-"}</td><td>{fmtDate(p.date)}</td><td>{p.method}{hasVal(p.ref) && <div className="muted small">{p.ref}</div>}</td><td className="r">{fmt(num(p.amount))}</td>
              <td className="r nw"><button className="btn sm" onClick={() => printReceipt(rec, p)}>Receipt</button>{wa && <button className="btn sm wa-btn" onClick={() => openReceiptWa(S, rec, p, phoneFor(rec, data.students))}>WhatsApp</button>}
                <button className="x-del" title="Delete this payment" aria-label="Delete this payment" disabled={busy} onClick={() => delPay(p)}>×</button></td></tr>
          ))}</tbody>
        </table>
      )}
      <p>Balance: <b>{money(Math.max(0, x.bal))}</b> <Badge st={x.st} /> &nbsp; <button className="linkbtn" onClick={onStatement}>Full account statement</button></p>
      {rec.carried && x.bal > 0 ? <p className="note">This balance was moved to the Arrears column for the next challan, so it is collected there. <button className="linkbtn" disabled={busy} onClick={() => change(l => ({ ...l, carried: false }), "Carry forward undone", `${rec.name}, ${rec.month}`)}>Undo carry forward</button></p>
        : x.bal > 0 && <button className="btn primary sm" onClick={onPay}>Receive payment</button>}
      <div className="row end mt"><button className="btn danger" onClick={delRec}>Delete this record</button><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/* ================================================================
   A family's account statement
   ================================================================ */
function StmtTables({ recs, forPrint }) {
  const pays = []; recs.forEach(r => (r.payments || []).forEach(p => { if (realPay(p) || num(p.amount) > 0) pays.push({ r, p }); }));
  pays.sort((a, b) => String(a.p.date).localeCompare(String(b.p.date)));
  const cls = forPrint ? "dt" : "list compact";
  return (
    <>
      <table className={cls}><thead><tr><th>Month</th><th>Challan</th><th className="r">Amount due</th><th className="r">Paid</th><th className="r">Balance</th><th>Status</th></tr></thead>
        <tbody>{recs.map(r => { const x = rc(r); return <tr key={r.id}><td>{r.month}</td><td>{r.challanNo}</td><td className="r">{fmt(x.due)}</td><td className="r">{fmt(x.paid)}</td><td className="r">{x.bal > 0 ? fmt(x.bal) : "-"}</td><td>{forPrint ? ST_LABEL[x.st] : <Badge st={x.st} />}</td></tr>; })}</tbody></table>
      {forPrint ? <h2>Payments received</h2> : <h3 className="sec mt">Payments received</h3>}
      {pays.length ? <table className={cls}><thead><tr><th>Date</th><th>Receipt</th><th>For month</th><th>Method</th><th className="r">Amount</th></tr></thead>
        <tbody>{pays.map(({ r, p }) => <tr key={p.id}><td>{fmtDate(p.date)}</td><td>{p.rno || (p.adj ? "Adjusted" : "-")}</td><td>{r.month}</td><td>{p.method}</td><td className="r">{fmt(num(p.amount))}</td></tr>)}</tbody></table>
        : <p className="muted">No payments yet.</p>}
    </>
  );
}
export function StatementModal({ k, data, onClose, printDoc }) {
  const S = data.settings, money = moneyOf(S), d = stmtData(data.records, k), r = d.last;
  if (!r) return null;
  const both = S.printLang === "both", phone = phoneFor(r, data.students);
  const print = () => printDoc(
    <>
      <DocHead settings={S} logo={data.logo} title={<L en="STATEMENT OF ACCOUNT" both={both} />} sub={"As of " + fmtDate(today())} />
      <div className="kvd"><div><i>Student</i><b>{r.name}</b></div><div><i>Father</i><b>{r.father}</b></div><div><i>Class / Section</i><b>{[r.cls, r.section].filter(hasVal).join(" - ")}</b></div><div><i>Roll / GR No.</i><b>{r.rollNo}</b></div></div>
      <div className="boxes" style={{ gridTemplateColumns: "repeat(3,1fr)" }}><div><span>Challans</span><b>{d.recs.length}</b></div><div><span>Total paid</span><b>{money(d.paid)}</b></div><div><span>Amount currently due</span><b>{money(d.due)}</b></div></div>
      <h2>Challans</h2><StmtTables recs={d.recs} forPrint />
      <p className="muted">Balances marked "Carried forward" were added to a later challan as arrears.</p>
      <div className="sig"><div>Accounts Office</div><div>Principal</div></div>
    </>, "portrait");
  const wa = () => {
    const lines = d.recs.map(x => { const c = rc(x); return "- " + x.month + ": " + (c.st === "paid" ? "Paid" : c.st === "carried" ? "Moved to arrears" : "Due " + money(c.out)); });
    const link = waLink(phone, `Assalam-o-Alaikum ${r.father},\n\nFee statement of ${r.name} (Class ${r.cls}):\n${lines.join("\n")}\n\nTotal paid: ${money(d.paid)}\nAmount currently due: ${money(d.due)}\n\n${S.schoolName}`);
    if (link) window.open(link, "_blank", "noopener");
  };
  return (
    <Modal title="Account statement" onClose={onClose}>
      <p><b>{r.name}</b> · {r.father} · Class {[r.cls, r.section].filter(hasVal).join("-")} · Roll {r.rollNo}<br />Total paid: <b>{money(d.paid)}</b> · Currently due: <b>{money(d.due)}</b></p>
      <StmtTables recs={d.recs} />
      <div className="row end mt">{waNumber(phone) && <button className="btn wa-btn" onClick={wa}>Send on WhatsApp</button>}<button className="btn" onClick={print}>Print statement</button><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/* ================================================================
   WhatsApp reminders for everyone with unpaid fees in the list
   ================================================================ */
function RemindersModal({ rows, data, onClose }) {
  const S = data.settings, money = moneyOf(S);
  const keys = new Set(rows.filter(r => rc(r).out > 0).map(r => r.skey));
  const list = dueByStudent(data.records.filter(r => keys.has(r.skey))).sort((a, b) => b.amt - a.amt);
  const [sent, setSent] = useState(() => new Set());
  const noPhone = list.filter(d => !waNumber(phoneFor(d.r, data.students))).length;
  const send = d => {
    const link = waLink(phoneFor(d.r, data.students), fillTpl(S.waReminder, { father: d.r.father, name: d.r.name, class: [d.r.cls, d.r.section].filter(hasVal).join("-"), amount: money(d.amt), months: d.months.join(", "), due: fmtDate(d.due), school: S.schoolName, phone: S.phone }));
    if (link) { window.open(link, "_blank", "noopener"); setSent(s => new Set(s).add(d.r.skey)); }
  };
  return (
    <Modal title="WhatsApp fee reminders" onClose={onClose}>
      {!list.length ? <p className="muted">No unpaid challans in the current list. Change the filters to see students with dues.</p> : <>
        <p><b>{list.length}</b> student(s) with unpaid fees, total <b>{money(list.reduce((s, d) => s + d.amt, 0))}</b>.{noPhone > 0 && <span className="warn"> {noPhone} {noPhone === 1 ? "has" : "have"} no phone number.</span>}</p>
        <div className="scroll-box"><table className="list compact"><tbody>
          {list.map(d => { const ph = phoneFor(d.r, data.students), ok = waNumber(ph); return (
            <tr key={d.r.skey}><td><b>{d.r.name}</b><div className="muted small">{d.r.father} · Class {d.r.cls}</div></td><td className="small">{d.months.join(", ")}</td><td className="r"><b>{fmt(d.amt)}</b></td><td className="muted small">{ok ? ph : "No phone"}</td>
              <td className="r">{ok && <button className={"btn sm wa-btn" + (sent.has(d.r.skey) ? " sent" : "")} onClick={() => send(d)}>{sent.has(d.r.skey) ? "Sent ✓" : "Send"}</button>}</td></tr>
          ); })}
        </tbody></table></div>
        <p className="muted small">Each button opens WhatsApp with the message ready. Press send there, then come back for the next one.</p>
      </>}
      <div className="row end"><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/* ================================================================
   Find a student and receive their fee
   ================================================================ */
function QuickPayModal({ data, onClose, onPick }) {
  const money = moneyOf(data.settings);
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const recs = data.records.filter(r => rc(r).out > 0 && (!t || [r.name, r.father, r.rollNo, r.challanNo, r.cls].some(v => String(v ?? "").toLowerCase().includes(t))));
  const by = new Map(); recs.forEach(r => { if (!by.has(r.skey)) by.set(r.skey, []); by.get(r.skey).push(r); });
  const list = [...by.values()].slice(0, 40).flatMap(rs => rs.sort((a, b) => (a.created || 0) - (b.created || 0)));
  return (
    <Modal title="Receive a fee payment" onClose={onClose}>
      <p className="muted">Type a name, roll number or challan number.</p>
      <input type="search" className="full-input" autoFocus placeholder="Search..." value={q} onChange={e => setQ(e.target.value)} aria-label="Search unpaid challans" />
      <div className="scroll-box mt">
        {!list.length ? <p className="muted" style={{ padding: 10 }}>{data.records.length ? "No unpaid challans" + (t ? " match this search." : ".") : "No challans recorded yet. Print challans first."}</p>
          : list.map(r => (
            <button type="button" key={r.id} className="qp-item" onClick={() => onPick(r)}>
              <span><b>{r.name}</b> <span className="muted">{r.father} · Class {r.cls} · Challan {r.challanNo}</span><span className="muted small qp-sub">{r.month} <Badge st={rc(r).st} /></span></span>
              <b>{money(rc(r).out)}</b>
            </button>
          ))}
      </div>
      <div className="row end mt"><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/* ================================================================
   Add a fee record by hand (for a one-off charge)
   ================================================================ */
function AddRecordModal({ data, onClose, onDone }) {
  const students = useMemo(() => data.students.filter(isActive).sort((a, b) => byClass(a.cls, b.cls) || rollSort(a, b)), [data.students]);
  const calc = useMemo(() => makeFeeCalc({ ...data, rows: data.students }), [data]);
  const [f, setF] = useState({ studentId: "", month: data.settings.feeMonth || currentFeeMonth(), desc: "Tuition Fee", amount: "", dueDate: data.settings.dueDate || shiftDay(today(), 10) });
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => {
    const v = e.target.value;
    setF(o => { const n = { ...o, [k]: v }; if (k === "studentId") { const st = students.find(s => s.id === v); const t = st ? calc.rowTotal(st) : 0; if (t > 0) { n.amount = String(t); n.desc = "Monthly fee"; } } return n; });
    setErrors(o => ({ ...o, [k]: "" }));
  };
  async function submit(e) {
    e.preventDefault();
    const st = students.find(s => s.id === f.studentId), er = {}, month = f.month.trim().replace(/^\w/, c => c.toUpperCase());
    if (!st) er.studentId = "Please choose a student.";
    if (!/^[A-Za-z]+ \d{4}$/.test(month) || !MONTHS.some(m => month.toLowerCase().startsWith(m.toLowerCase()))) er.month = "Write the month like: December 2026";
    if (!f.desc.trim()) er.desc = "Please describe the fee.";
    if (Number.isNaN(Number(String(f.amount).replace(/,/g, ""))) || num(f.amount) <= 0) er.amount = "Enter an amount greater than 0.";
    if (!isISODate(f.dueDate)) er.dueDate = "Please choose the due date.";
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
          <select value={f.studentId} onChange={set("studentId")} autoFocus><option value="">Choose a student...</option>
            {students.map(s => <option key={s.id} value={s.id}>{s.name} ({s.father}) · Class {s.cls}{s.rollNo ? " · Roll " + s.rollNo : ""}</option>)}</select>
        </Field>
        <Field label="Fee month" error={errors.month}><input value={f.month} onChange={set("month")} /></Field>
        <Field label="Due date" error={errors.dueDate}><input type="date" value={f.dueDate} onChange={set("dueDate")} /></Field>
        <Field label="Description" error={errors.desc}><input value={f.desc} onChange={set("desc")} /></Field>
        <Field label="Amount" error={errors.amount}><input inputMode="decimal" value={f.amount} onChange={set("amount")} /></Field>
        <div className="row end wide"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? "Saving..." : "Add record"}</button></div>
      </form>
    </Modal>
  );
}
