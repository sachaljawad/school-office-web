import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getDoc, getDocsByIds, listDocs, logAction, saveDocs, updateSettings } from "../lib/docs.js";
import { makeFeeCalc } from "../lib/fees.js";
import {
  MONTHS, byClass, classesOf, fmt, fmtDate, hasVal, inWords, isActive, isISODate, num, rc, rollSort, skey, today, uid, withDefaults
} from "../lib/school.js";
import { L } from "../lib/labels.jsx";
import { PageSize } from "../components/Print.jsx";
import { Alert, ErrorBox, Field, Loading, Modal, useAsync } from "../components/ui.jsx";

async function loadAll() {
  const [rows, settings, feeCols, calendar, concessions, structure, logo, plans, records] = await Promise.all([
    listDocs("student"), getDoc("settings", "main"), getDoc("cfg", "feeCols"), getDoc("cfg", "calendar"), getDoc("cfg", "concessions"),
    getDoc("cfg", "structure"), getDoc("cfg", "logo"), listDocs("plan"), listDocs("feerec")
  ]);
  rows.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  return {
    rows, settings: withDefaults(settings), feeCols: Array.isArray(feeCols) ? feeCols : [], calendar: calendar || {},
    concessions: Array.isArray(concessions) ? concessions : [], structure: structure || {}, logo: typeof logo === "string" ? logo : "", plans, records
  };
}

/* move advance money from older over-paid challans onto a new challan (a book entry, not cash) */
function moveCredit(records, k, rec, amount, changed) {
  let left = amount;
  records.filter(x => x.skey === k && x !== rec).sort((a, b) => (a.created || 0) - (b.created || 0)).forEach(x => {
    if (left <= 0) return;
    const over = -rc(x).bal; if (over <= 0) return;
    const take = Math.min(over, left); left -= take;
    const nx = { ...x, payments: [...(x.payments || []), { id: uid(), adj: true, date: today(), amount: -take, method: "Advance moved to " + rec.month, ref: "" }] };
    records[records.indexOf(x)] = nx; changed.set(nx.id, nx);
  });
  const used = amount - left;
  if (used > 0) rec.payments.push({ id: uid(), adj: true, date: today(), amount: used, method: "Advance adjusted", ref: "" });
}

/* advance money a family has paid beyond their challans so far */
const creditFor = (records, k) => records.filter(r => r.skey === k).reduce((s, r) => s + Math.max(0, -rc(r).bal), 0);

export default function Challans() {
  const { data, error, loading, reload } = useAsync(loadAll, []);
  if (loading && !data) return <Loading text="Preparing challans..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  return <ChallanScreen data={data} reload={reload} />;
}

function ChallanScreen({ data, reload }) {
  const [S, setS] = useState(data.settings);
  const [scope, setScope] = useState("all");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const pagesRef = useRef(null);

  const calc = useMemo(() => makeFeeCalc({ ...data, settings: S }), [data, S]);
  const month = calc.curMonth || "(No month)";
  const startNo = parseInt(S.startNo, 10) || 1;
  const noOf = (r, i) => hasVal(r.challanNo) ? String(r.challanNo).trim() : String(startNo + i);
  const active = data.rows.filter(isActive);
  const classes = classesOf(active);

  const targets = useMemo(() => data.rows.map((r, i) => ({ r, i })).filter(({ r }) => {
    if (!isActive(r) || (!hasVal(r.name) && !hasVal(r.rollNo))) return false;
    if (scope.startsWith("class:")) return String(r.cls).trim() === scope.slice(6);
    if (scope.startsWith("id:")) return r.id === scope.slice(3);
    return true;
  }), [data.rows, scope]);

  const copies = String(S.copies || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 3);
  if (!copies.length) copies.push("");
  const total = targets.reduce((s, { r }) => s + calc.rowTotal(r), 0);

  /* advance shown on the challan: already moved onto this month's record, or about to be */
  const creditShown = (r, tot) => {
    const rec = data.records.find(x => x.month === month && x.skey === skey(r));
    const amt = rec ? (rec.payments || []).filter(p => p.adj && num(p.amount) > 0).reduce((s, p) => s + num(p.amount), 0) : creditFor(data.records, skey(r));
    return Math.min(Math.max(0, tot), amt);
  };

  // shrink the text of any challan that would not fit on its page (same as the original)
  useLayoutEffect(() => {
    pagesRef.current?.querySelectorAll(".copy").forEach(c => {
      let fs = 8.6; c.style.fontSize = fs + "pt";
      while (c.scrollHeight > c.clientHeight + 1 && fs > 5.5) { fs -= 0.3; c.style.fontSize = fs + "pt"; }
    });
  });

  /* ---------- record printed challans in Fees (same as the original app) ---------- */
  async function record() {
    if (!targets.length) { setErr("There are no challans to record."); return null; }
    const [records, plans] = await Promise.all([listDocs("feerec"), listDocs("plan")]);   // newest copies
    const latestStudents = await getDocsByIds("student", targets.map(t => t.r.id));
    const changedRecs = new Map(), changedStudents = new Map(), changedPlans = new Map();
    let added = 0, updated = 0;
    targets.forEach(({ r, i }) => {
      const k = skey(r);
      const lines = calc.feeLines(r).filter(l => l.amount !== 0);
      const rowData = {
        challanNo: noOf(r, i), studentId: r.id, rollNo: r.rollNo || "", name: r.name || "", father: r.father || "", cls: r.cls || "", section: r.section || "", phone: r.phone || "",
        items: lines.map(l => [l.label, l.amount]), total: calc.rowTotal(r), issueDate: S.issueDate, dueDate: S.dueDate,
        fine: num(S.lateFine), fineMode: S.fineMode, fineCap: num(S.fineCap)
      };
      const idx = records.findIndex(x => x.month === month && x.skey === k);
      if (idx >= 0) {
        records[idx] = { ...records[idx], ...rowData }; changedRecs.set(records[idx].id, records[idx]); updated++;
      } else {
        const credit = creditFor(records, k);
        const rec = { id: uid(), month, skey: k, created: Date.now(), fineCharged: 0, carried: false, payments: [], ...rowData };
        records.push(rec); changedRecs.set(rec.id, rec); added++;
        if (credit > 0 && rowData.total > 0) moveCredit(records, k, rec, Math.min(credit, rowData.total), changedRecs);
      }
      // one-time fees and instalments now count as charged for this month
      const st = latestStudents.get(r.id);
      if (st) {
        let onceDone = st.onceDone || {}, touched = false;
        data.feeCols.forEach(c => {
          if (calc.calOf(c.id).mode === "once" && num(r.fees?.[c.id]) && !onceDone[c.id]) { onceDone = { ...onceDone, [c.id]: month }; touched = true; }
        });
        if (touched) changedStudents.set(r.id, { ...st, onceDone });
      }
      calc.planLines(r).forEach(p => {
        const pl = changedPlans.get(p.plan) || plans.find(x => x.id === p.plan);
        if (pl && !(pl.billed || []).includes(month)) changedPlans.set(pl.id, { ...pl, billed: [...(pl.billed || []), month] });
      });
    });
    await saveDocs([
      ...[...changedRecs.values()].map(d => ({ kind: "feerec", id: d.id, data: d })),
      ...[...changedStudents.values()].map(d => ({ kind: "student", id: d.id, data: d })),
      ...[...changedPlans.values()].map(d => ({ kind: "plan", id: d.id, data: d }))
    ]);
    if (added) await logAction("Challans recorded", added + " new challan(s) for " + month + (updated ? ", " + updated + " updated" : ""));
    return { added, updated };
  }

  async function run(print) {
    setBusy(true); setErr(""); setMsg("");
    try {
      if (!print || S.recordOnPrint) {
        const res = await record();
        if (res) setMsg(`${res.added} new${res.updated ? ", " + res.updated + " updated" : ""} challan(s) recorded in Fees for "${month}".`);
        await reload();   // show the newest records (advance credit) before printing
      }
      if (print) setTimeout(() => window.print(), 80);
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  async function toggleRecord(on) {
    setS(s => ({ ...s, recordOnPrint: on }));
    try { await updateSettings(() => ({ recordOnPrint: on })); } catch (e) { setErr(e.message); }
  }

  const students = useMemo(() => active.filter(r => hasVal(r.name)).sort((a, b) => byClass(a.cls, b.cls) || rollSort(a, b)), [active]);

  return (
    <>
      <PageSize orient="landscape" margin="0" />
      <div className="no-print">
        <div className="page-head">
          <div><h1>Challans</h1><p className="muted">Fee month: <b>{month}</b> · Due {fmtDate(S.dueDate)}</p></div>
          <button className="btn" onClick={() => setEditing(true)}>Challan settings</button>
        </div>
        <Alert onClose={() => setErr("")}>{err}</Alert>
        <Alert kind="success" onClose={() => setMsg("")}>{msg} {msg && <Link to="/fees">Open Fees</Link>}</Alert>
        <div className="card">
          <div className="toolbar">
            <label className="muted">Generate challans for</label>
            <select value={scope} onChange={e => setScope(e.target.value)} aria-label="Which students">
              <option value="all">All students ({active.length})</option>
              <optgroup label="Class">
                {classes.map(c => <option key={c} value={"class:" + c}>Class {c} ({active.filter(r => String(r.cls).trim() === c).length})</option>)}
              </optgroup>
              <optgroup label="One student">
                {students.map(r => <option key={r.id} value={"id:" + r.id}>{r.name} ({r.cls}{r.rollNo ? ", roll " + r.rollNo : ""})</option>)}
              </optgroup>
            </select>
            <span className="grow" />
            <label className="check"><input type="checkbox" checked={!!S.recordOnPrint} onChange={e => toggleRecord(e.target.checked)} /> Record in Fees when printing</label>
            <button className="btn" disabled={busy || !targets.length} onClick={() => run(false)}>Record in Fees only</button>
            <button className="btn primary big" disabled={busy || !targets.length} onClick={() => run(true)}>{busy ? "Recording..." : "Print / Save as PDF"}</button>
          </div>
          <div className="strip">
            <div><span>Challans</span><b>{targets.length}</b></div>
            <div><span>A4 pages ({copies.length} cop{copies.length > 1 ? "ies" : "y"} each)</span><b>{targets.length}</b></div>
            <div><span>Total fee for {month}</span><b>{S.currency} {fmt(total)}</b></div>
            <div><span>Due date</span><b>{fmtDate(S.dueDate)}</b></div>
          </div>
          <p className="muted small">In the print window choose <b>Landscape</b>, paper <b>A4</b>, margins <b>None</b>, and tick <b>Background graphics</b>. To get a PDF, choose "Save as PDF" as the printer.</p>
        </div>
      </div>

      {targets.length === 0 ? <div className="card empty no-print"><h3>Nothing to print yet</h3>Add students first.</div> : (
        <div className="pages" ref={pagesRef}>
          {targets.map(({ r, i }) => {
            const tot = calc.rowTotal(r), credit = creditShown(r, tot);
            return (
              <div className="page" key={r.id}>
                {copies.map((c, ci) => (
                  <Copy key={ci} cut={ci > 0} r={r} no={noOf(r, i)} copyName={c} S={S} logo={data.logo} lines={calc.feeLines(r)} total={tot} credit={credit} />
                ))}
              </div>
            );
          })}
        </div>
      )}

      {editing && <SettingsModal S={S} onClose={() => setEditing(false)} onSaved={next => { setS(next); setEditing(false); setMsg("Challan settings saved."); }} />}
    </>
  );
}

function fineText(S) {
  const f = num(S.lateFine), cur = S.currency || "";
  if (!f) return "";
  return S.fineMode === "daily" ? cur + " " + fmt(f) + " per day" + (num(S.fineCap) ? " (maximum " + cur + " " + fmt(num(S.fineCap)) + ")" : "") : cur + " " + fmt(f);
}

/* one copy of a challan (bank / school / student copy) - same layout as the original */
function Copy({ cut, r, no, copyName, S, logo, lines, total, credit }) {
  const both = S.printLang === "both", cur = S.currency || "";
  const net = total - (credit > 0 ? credit : 0);
  const n = lines.length + (credit > 0 ? 2 : 0);
  const bank = [["Bank", S.bankName], ["Branch", S.branch], ["A/C Title", S.accTitle], ["A/C No.", S.accNo]].filter(x => hasVal(x[1]));
  const fine = num(S.lateFine);
  let sn = 0;
  return (
    <>
      {cut && <div className="cut" />}
      <div className={"copy" + (n > 6 ? " dense" : "") + (n > 10 ? " xdense" : "")}>
        {copyName && <div className="copy-tag"><L en={copyName} both={both} /></div>}
        <div className="sch">
          {logo && <img src={logo} alt="" />}
          <div className="t"><b>{S.schoolName}</b>{hasVal(S.address) && <span>{S.address}</span>}{hasVal(S.phone) && <span>{S.phone}</span>}</div>
          {logo && <div style={{ width: "13mm" }} />}
        </div>
        {bank.length > 0 && <div className="bank">{bank.map(([k, v]) => <div key={k}><i><L en={k} both={both} />:</i><b>{v}</b></div>)}</div>}
        <div className="kv">
          <div><i><L en="Challan No." both={both} /></i><b>{no}</b></div>
          <div><i><L en="Fee Month" both={both} /></i><b>{S.feeMonth}</b></div>
          <div><i><L en="Issue Date" both={both} /></i><b>{fmtDate(S.issueDate)}</b></div>
          <div><i><L en="Due Date" both={both} /></i><b>{fmtDate(S.dueDate)}</b></div>
          <div className="full"><i><L en="Student Name" both={both} /></i><b>{r.name}</b></div>
          <div className="full"><i><L en="Father Name" both={both} /></i><b>{r.father}</b></div>
          <div><i><L en="Roll / GR No." both={both} /></i><b>{r.rollNo}</b></div>
          <div><i><L en="Class / Section" both={both} /></i><b>{[r.cls, r.section].filter(hasVal).join(" - ")}</b></div>
        </div>
        <table className="fees">
          <thead><tr><th className="sn">#</th><th><L en="Description" both={both} /></th><th className="a"><L en="Amount" both={both} /> ({cur})</th></tr></thead>
          <tbody>
            {!lines.length && <tr><td className="sn">-</td><td>No fee items</td><td className="a">0</td></tr>}
            {lines.map((l, i) => (
              <tr key={i}><td className="sn">{l.disc ? "" : ++sn}</td><td>{l.label}</td><td className="a">{l.blank ? "-" : (l.amount < 0 ? "-" : "") + fmt(Math.abs(l.amount))}</td></tr>
            ))}
            <tr className="tot"><td></td><td><L en="Total Payable" both={both} /></td><td className="a">{fmt(total)}</td></tr>
            {credit > 0 && <>
              <tr><td></td><td>Less: Advance already paid</td><td className="a">-{fmt(credit)}</td></tr>
              <tr className="tot"><td></td><td><L en="Net Payable" both={both} /></td><td className="a">{fmt(net)}</td></tr>
            </>}
          </tbody>
        </table>
        <div className="words"><b><L en="In words" both={both} />:</b> {cur} {net < 0 ? "Minus " : ""}{inWords(net)} Only</div>
        {fine > 0 && net > 0 && (
          <div className="late"><L en="Payable after due date" both={both} />: {S.fineMode === "daily"
            ? <b>{cur} {fmt(net)} + {fineText(S)} fine</b>
            : <><b>{cur} {fmt(net + fine)}</b> (incl. fine {cur} {fmt(fine)})</>}
          </div>
        )}
        {hasVal(S.notes) && <div className="notes">{S.notes}</div>}
        <div className="sign"><div><L en="Depositor" both={both} /></div><div><L en="Cashier / Bank Stamp" both={both} /></div></div>
      </div>
    </>
  );
}

/* ---------- the settings printed on challans (same fields as the original's Setup) ---------- */
const FIELDS = ["schoolName", "address", "phone", "bankName", "branch", "accTitle", "accNo", "feeMonth", "issueDate", "dueDate", "fineMode", "lateFine", "fineCap", "startNo", "currency", "printLang", "copies", "notes", "showZero", "showConcession"];
function SettingsModal({ S, onClose, onSaved }) {
  const [f, setF] = useState(() => Object.fromEntries(FIELDS.map(k => [k, S[k] ?? ""])));
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => { const v = e.target.type === "checkbox" ? e.target.checked : e.target.value; setF(o => ({ ...o, [k]: v })); setErrors(o => ({ ...o, [k]: "" })); };

  async function submit(e) {
    e.preventDefault();
    const er = {}, t = String(f.feeMonth).toLowerCase();
    if (!f.schoolName.trim()) er.schoolName = "Please enter the school name.";
    if (!MONTHS.some(m => t.includes(m.toLowerCase()) || t.includes(m.slice(0, 3).toLowerCase()))) er.feeMonth = "Write the month like: December 2026";
    if (!isISODate(f.issueDate)) er.issueDate = "Choose the issue date.";
    if (!isISODate(f.dueDate)) er.dueDate = "Choose the due date.";
    else if (isISODate(f.issueDate) && f.dueDate < f.issueDate) er.dueDate = "The due date cannot be before the issue date.";
    ["lateFine", "fineCap"].forEach(k => { if (hasVal(f[k]) && (Number.isNaN(Number(f[k])) || num(f[k]) < 0)) er[k] = "Enter an amount (0 or more)."; });
    if (!/^\d+$/.test(String(f.startNo).trim())) er.startNo = "Enter a whole number, e.g. 1001.";
    if (String(f.copies).split(",").filter(s => s.trim()).length > 3) er.copies = "At most 3 copies fit on one page.";
    setErrors(er); setErr("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const change = { ...f, feeMonth: f.feeMonth.trim(), startNo: String(f.startNo).trim() };
      const next = await updateSettings(() => change);
      await logAction("Challan settings changed", `Fee month ${change.feeMonth}, due ${fmtDate(change.dueDate)}`);
      onSaved(withDefaults(next));
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }

  const fld = (k, label, { wide, as, ...props } = {}, hint) => (
    <Field label={label} error={errors[k]} hint={hint} wide={wide}>
      {as === "textarea" ? <textarea rows={3} value={f[k]} onChange={set(k)} /> : <input value={f[k]} onChange={set(k)} {...props} />}
    </Field>
  );
  return (
    <Modal title="Challan settings" onClose={onClose}>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <form className="form-grid" onSubmit={submit} noValidate>
        <h3 className="wide sec">This challan run</h3>
        {fld("feeMonth", "Fee month", { placeholder: "e.g. December 2026" })}
        {fld("issueDate", "Issue date", { type: "date" })}
        {fld("dueDate", "Due date", { type: "date" })}
        <Field label="Late fine after due date"><select value={f.fineMode} onChange={set("fineMode")}><option value="fixed">Fixed amount</option><option value="daily">Per day late</option></select></Field>
        {fld("lateFine", "Fine amount", { inputMode: "decimal" }, "0 = no fine")}
        {fld("fineCap", "Maximum fine (per-day)", { inputMode: "decimal", placeholder: "No maximum" })}
        {fld("startNo", "Starting challan number", { inputMode: "numeric" }, "For students whose Challan No is blank.")}
        {fld("currency", "Currency label")}
        <Field label="Printout language"><select value={f.printLang} onChange={set("printLang")}><option value="en">English</option><option value="both">English + Urdu labels</option></select></Field>
        {fld("copies", "Copies on each page (comma separated, up to 3)", { wide: true })}
        {fld("notes", "Notes printed on the challan", { as: "textarea", wide: true })}
        <label className="check wide"><input type="checkbox" checked={!!f.showZero} onChange={set("showZero")} /> Show fee items with zero or blank amount</label>
        <label className="check wide"><input type="checkbox" checked={!!f.showConcession} onChange={set("showConcession")} /> Show the concession as a separate line (otherwise only the fee after concession is shown)</label>
        <h3 className="wide sec">School and bank</h3>
        {fld("schoolName", "School name")}
        {fld("address", "Address")}
        {fld("phone", "Phone / Email")}
        {fld("bankName", "Bank name")}
        {fld("branch", "Branch")}
        {fld("accTitle", "Account title")}
        {fld("accNo", "Account number")}
        <div className="row end wide">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? "Saving..." : "Save settings"}</button>
        </div>
      </form>
    </Modal>
  );
}
