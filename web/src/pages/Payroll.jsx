import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { getDoc, listDocs, listDocsByPrefix, listDocsWithIds, logAction, saveDoc, saveDocs } from "../lib/docs.js";
import { fmt, fmtDate, hasVal, inWords, isISODate, isPhone, key, num, today, uid, withDefaults, ymLabel, ymNow } from "../lib/school.js";
import { DocHead, printedOn, usePrintDoc } from "../components/Print.jsx";
import { IdCardsDoc } from "../components/Documents.jsx";
import { getDocsByIds } from "../lib/docs.js";
import { Alert, ErrorBox, Field, Loading, useAsync } from "../components/ui.jsx";

/* Records are stored exactly like the original app:
   staff/<id>, advance/<id>, payroll/<YYYY-MM> = { rows: { staffId: {...} } },
   and every salary or advance paid is also an expense/<id> under Finance. */
const METHODS = ["Cash", "Bank transfer", "Cheque"];
const DESIGS = ["Principal", "Teacher", "Admin Officer", "Accountant", "Clerk", "Peon", "Guard", "Driver", "Cleaner"];
export const prNet = r => num(r.basic) + num(r.allow) + num(r.bonus) - num(r.deduct) - num(r.advRec);
const newSheetRow = s => ({ basic: String(num(s.basic)), allow: String(num(s.allow) || ""), bonus: "", deduct: "", advRec: "", paidDate: "", method: "", expId: "" });
const isNumText = v => !hasVal(v) || Number.isFinite(Number(String(v).replace(/,/g, "")));

async function loadAll() {
  const [staff, sheets, advances, settings, logo] = await Promise.all([
    listDocs("staff"), listDocsWithIds("payroll"), listDocs("advance"), getDoc("settings", "main"), getDoc("cfg", "logo")
  ]);
  staff.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  return { staff, payroll: Object.fromEntries(sheets.map(s => [s.id, s.data])), advances, settings: withDefaults(settings), logo: typeof logo === "string" ? logo : "" };
}

/* the original app adds these expense categories if the school removed them */
async function ensureCat(name) {
  const cats = await getDoc("cfg", "cats");
  if (Array.isArray(cats) && !cats.some(c => key(c) === key(name))) await saveDoc("cfg", "cats", [...cats, name]);
}

export default function Payroll() {
  const { tab = "sheet" } = useParams();
  const { data, error, loading, reload } = useAsync(loadAll, []);
  if (loading && !data) return <Loading text="Loading payroll..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <>
      <div className="page-head"><div><h1>Staff &amp; Payroll</h1><p className="muted">Salaries, payslips and staff advances.</p></div></div>
      <div className="subtabs">
        <NavLink end to="/payroll" className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>Salary sheet</NavLink>
        <NavLink to="/payroll/staff" className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>Staff</NavLink>
        <NavLink to="/payroll/advances" className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>Advances</NavLink>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {tab === "staff" ? <Staff data={data} reload={reload} /> : tab === "advances" ? <Advances data={data} reload={reload} /> : <Sheet data={data} reload={reload} />}
    </>
  );
}

function advBalance(data, sid) {
  const given = data.advances.filter(a => a.staffId === sid).reduce((s, a) => s + num(a.amount), 0);
  let back = 0;
  Object.values(data.payroll).forEach(sh => { const r = sh?.rows?.[sid]; if (r && r.paidDate) back += num(r.advRec); });
  return given - back;
}

/* ================================================================
   Salary sheet
   ================================================================ */
function Sheet({ data, reload }) {
  const cur = data.settings.currency || "Rs.";
  const money = n => cur + " " + fmt(n);
  const [ym, setYm] = useState(ymNow());
  const [method, setMethod] = useState("Cash");
  const [rows, setRows] = useState(null);         // local copy of this month's rows, edited in place
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [doc, printDoc] = usePrintDoc();
  const pending = useRef(new Map());              // sid -> Set(field) waiting to be saved
  const timer = useRef(null);

  useEffect(() => { setRows(data.payroll[ym] ? structuredClone(data.payroll[ym].rows || {}) : null); }, [data, ym]);

  const staffById = id => data.staff.find(s => s.id === id) || { name: "(removed)", desig: "" };
  const order = data.staff.map(s => s.id);
  const list = rows ? Object.keys(rows).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(sid => ({ sid, s: staffById(sid), r: rows[sid] })) : [];

  /* every change starts from the newest saved sheet, so two people working at once do not undo each other */
  async function change(mutate, extra = []) {
    const latest = (await getDoc("payroll", ym)) || { rows: {} };
    const next = structuredClone(latest); next.rows = next.rows || {};
    const more = mutate(next) || [];
    await saveDocs([{ kind: "payroll", id: ym, data: next }, ...extra, ...more]);
    return next;
  }
  const flushCells = useCallback(async () => {
    clearTimeout(timer.current);
    if (!pending.current.size) return;
    const edits = new Map(pending.current); pending.current.clear();
    const local = rowsRef.current;
    try {
      await change(next => { edits.forEach((fields, sid) => { const r = next.rows[sid]; if (r && !r.paidDate) fields.forEach(f => { r[f] = local[sid][f]; }); }); });
    } catch (e) { setErr("Could not save the salary sheet: " + e.message); }
  }, [ym]);   // eslint-disable-line react-hooks/exhaustive-deps
  const rowsRef = useRef(rows); rowsRef.current = rows;
  useEffect(() => () => { flushCells(); }, [flushCells]);

  function edit(sid, f, v) {
    setRows(rs => ({ ...rs, [sid]: { ...rs[sid], [f]: v } }));
    const set = pending.current.get(sid) || new Set(); set.add(f); pending.current.set(sid, set);
    clearTimeout(timer.current); timer.current = setTimeout(flushCells, 700);
  }

  async function act(fn) {
    setBusy(true); setErr(""); setMsg("");
    try { await flushCells(); const m = await fn(); if (m) setMsg(m); await reload(); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const createSheet = () => act(async () => {
    const active = data.staff.filter(s => s.active !== false);
    await change(next => { active.forEach(s => { if (!next.rows[s.id]) next.rows[s.id] = newSheetRow(s); }); });
    return `Salary sheet for ${ymLabel(ym)} created with ${active.length} staff.`;
  });
  const addMissing = () => act(async () => {
    let n = 0;
    await change(next => { data.staff.filter(s => s.active !== false).forEach(s => { if (!next.rows[s.id]) { next.rows[s.id] = newSheetRow(s); n++; } }); });
    return n ? `${n} staff member(s) added to the sheet.` : "Everyone is already on the sheet.";
  });

  /* paying a salary also records it under Finance > Expenses, like the original */
  function payInto(next, sid, made) {
    const r = next.rows[sid], s = staffById(sid), net = prNet(r);
    if (!r || r.paidDate) return null;
    if (net < 0) throw new Error(`Net salary of ${s.name} is negative. Please check the deductions.`);
    r.paidDate = today(); r.method = method;
    if (net > 0) {
      const x = { id: uid(), created: Date.now(), date: r.paidDate, cat: "Salaries", desc: "Salary " + ymLabel(ym) + " - " + s.name + (hasVal(s.desig) ? " (" + s.desig + ")" : ""),
        to: s.name, amount: net, method, ref: "", link: "pay:" + ym + ":" + sid };
      r.expId = x.id; made.push({ kind: "expense", id: x.id, data: x });
    }
    return { name: s.name, net };
  }
  const pay = sid => act(async () => {
    const made = []; let paid = null;
    await change(next => { paid = payInto(next, sid, made); return made; });
    if (!paid) return "This salary was already paid.";
    await logAction("Salary paid", `${paid.name}, ${ymLabel(ym)}: ${money(paid.net)} (${method})`);
    await ensureCat("Salaries");
    return "Salary paid and added to expenses.";
  });
  const payAll = () => {
    const unpaid = list.filter(x => !x.r.paidDate);
    if (!unpaid.length) { setErr("Nothing left to pay for this month."); return; }
    const tot = unpaid.reduce((s, x) => s + Math.max(0, prNet(x.r)), 0);
    if (!window.confirm(`Pay ${unpaid.length} salaries (${money(tot)}) by ${method} today?`)) return;
    act(async () => {
      const made = [], done = [];
      await change(next => { Object.keys(next.rows).forEach(sid => { const p = payInto(next, sid, made); if (p) done.push(p); }); return made; });
      for (const p of done) await logAction("Salary paid", `${p.name}, ${ymLabel(ym)}: ${money(p.net)} (${method})`);
      await ensureCat("Salaries");
      return `${done.length} salaries paid and added to expenses.`;
    });
  };
  const undo = x => {
    if (!window.confirm("Undo this salary payment? It will also be removed from Expenses.")) return;
    act(async () => {
      let expId = "";
      await change(next => {
        const r = next.rows[x.sid]; if (!r) return [];
        expId = r.expId; r.paidDate = ""; r.method = ""; r.expId = "";
        return expId ? [{ kind: "expense", id: expId, deleted: true }] : [];
      });
      await logAction("Salary payment undone", `${x.s.name}, ${ymLabel(ym)}: ${money(prNet(x.r))}`);
      return "Payment undone.";
    });
  };
  const removeRow = x => act(async () => { await change(next => { if (next.rows[x.sid] && !next.rows[x.sid].paidDate) delete next.rows[x.sid]; }); return `${x.s.name} removed from ${ymLabel(ym)}.`; });

  const fromAttendance = () => act(async () => {
    const days = num(data.settings.salaryDays) || 30;
    const marks = await listDocsByPrefix("satt", ym + "-");
    const unpaid = list.filter(x => !x.r.paidDate);
    if (!unpaid.length) return "All salaries for this month are already paid.";
    const calc = unpaid.map(x => {
      const o = { A: 0, H: 0, days: 0 };
      marks.forEach(d => { if (d.holiday) return; const v = d.marks?.[x.sid]; if (v) { o.days++; if (v === "A") o.A++; if (v === "H") o.H++; } });
      const lost = o.A + o.H * 0.5;
      return { x, o, lost, amt: Math.round((num(x.r.basic) + num(x.r.allow)) / days * lost) };
    });
    if (!calc.some(c => c.o.days > 0)) throw new Error(`No staff attendance has been marked for ${ymLabel(ym)}.`);
    const text = calc.filter(c => c.lost > 0).map(c => `${c.x.s.name}: ${c.lost} day(s) = ${money(c.amt)}`).join("\n");
    if (!window.confirm(`Set the Deductions column from staff attendance for ${ymLabel(ym)}?\nOne day = monthly salary / ${days}. Absent = 1 day, half day = 0.5. Paid leave is not deducted.\n\n${text || "Nobody was absent."}`)) return "";
    await change(next => { calc.forEach(c => { const r = next.rows[c.x.sid]; if (r && !r.paidDate) r.deduct = c.amt ? String(c.amt) : ""; }); });
    await logAction("Attendance deductions applied", `${ymLabel(ym)}: ${calc.filter(c => c.amt).length} staff`);
    return "Deductions set from attendance.";
  });

  let tot = 0, paid = 0, nPaid = 0;
  list.forEach(x => { const n = prNet(x.r); tot += n; if (x.r.paidDate) { paid += n; nPaid++; } });

  const printSheet = () => printDoc(<SalarySheetDoc data={data} ym={ym} list={list} />, "landscape");
  const printSlips = ids => printDoc(<PayslipsDoc data={data} ym={ym} list={list.filter(x => !ids || ids.includes(x.sid))} />, "portrait");

  return (
    <div className="card">
      {doc}
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <div className="toolbar">
        <label className="muted">Month</label>
        <input type="month" value={ym} onChange={e => { flushCells(); if (e.target.value) setYm(e.target.value); }} aria-label="Month" />
        <label className="muted">Pay by</label>
        <select value={method} onChange={e => setMethod(e.target.value)} aria-label="Pay by">{METHODS.map(m => <option key={m}>{m}</option>)}</select>
        <span className="grow" />
        {rows && <>
          <button className="btn" disabled={busy} onClick={addMissing}>Add missing staff</button>
          <button className="btn" disabled={busy} onClick={fromAttendance}>Deductions from attendance</button>
          <button className="btn" onClick={printSheet}>Print salary sheet</button>
          <button className="btn" onClick={() => printSlips()}>Print payslips</button>
          <button className="btn primary" disabled={busy} onClick={payAll}>Pay all unpaid</button>
        </>}
      </div>

      {!data.staff.length ? (
        <div className="empty"><h3>No staff added yet</h3><p>Add your staff and their salaries first.</p><NavLink className="btn primary" to="/payroll/staff">Add staff</NavLink></div>
      ) : !rows ? (
        <div className="empty"><h3>No salary sheet for {ymLabel(ym)} yet</h3><p>It will list all working staff with their salaries, ready to adjust and pay.</p>
          <button className="btn primary" disabled={busy} onClick={createSheet}>Create salary sheet for {ymLabel(ym)}</button></div>
      ) : (
        <>
          <div className="strip">
            <div><span>Staff</span><b>{list.length}</b></div>
            <div><span>Total salaries</span><b>{money(tot)}</b></div>
            <div><span>Paid</span><b>{money(paid)}</b></div>
            <div><span>Still to pay</span><b className={tot - paid > 0 ? "warn" : ""}>{money(tot - paid)}</b></div>
            <div><span>Progress</span><b>{nPaid} of {list.length} paid</b></div>
          </div>
          <div className="grid-wrap" style={{ maxHeight: "calc(100vh - 360px)" }}>
            <table className="grid pay">
              <thead><tr><th>Staff member</th><th className="r">Basic</th><th className="r">Allowances</th><th className="r">Bonus</th><th className="r">Deductions</th><th className="r">Advance recovery</th><th className="r">Net salary</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {list.map(x => {
                  const ab = advBalance(data, x.sid);
                  const cell = f => (
                    <td className={"num" + (isNumText(x.r[f]) ? "" : " bad")}>
                      <input size={6} inputMode="decimal" value={x.r[f] ?? ""} disabled={!!x.r.paidDate} aria-label={f + " for " + x.s.name} onChange={e => edit(x.sid, f, e.target.value)} />
                      {f === "advRec" && ab > 0 && <div className="muted small cell-note">{x.r.paidDate ? "Still to recover: " : "Advance due: "}{fmt(ab)}</div>}
                    </td>
                  );
                  return (
                    <tr key={x.sid} className={x.r.paidDate ? "done" : ""}>
                      <td className="nm"><b>{x.s.name}</b><div className="muted small">{x.s.desig}</div></td>
                      {cell("basic")}{cell("allow")}{cell("bonus")}{cell("deduct")}{cell("advRec")}
                      <td className="total">{fmt(prNet(x.r))}</td>
                      <td className="nw">{x.r.paidDate ? <><span className="pill paid">Paid</span><div className="muted small">{fmtDate(x.r.paidDate)} · {x.r.method}</div></> : <span className="pill unpaid">Unpaid</span>}</td>
                      <td className="nw">
                        {x.r.paidDate ? <>
                          <button className="btn sm" onClick={() => printSlips([x.sid])}>Payslip</button>{" "}
                          <button className="btn sm" disabled={busy} onClick={() => undo(x)}>Undo</button>
                        </> : <>
                          <button className="btn sm primary" disabled={busy} onClick={() => pay(x.sid)}>Pay</button>{" "}
                          <button className="btn sm" onClick={() => printSlips([x.sid])}>Payslip</button>
                          <button className="x-del" title="Remove from this month" aria-label={"Remove " + x.s.name} disabled={busy} onClick={() => removeRow(x)}>×</button>
                        </>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={6}><b>Total</b></td><td className="total">{fmt(tot)}</td><td colSpan={2}></td></tr></tfoot>
            </table>
          </div>
          <p className="muted small">Type bonuses, deductions (e.g. unpaid leave) and advance recovery straight into the sheet; it saves automatically. Paying a salary records it under Expenses as "Salaries".</p>
        </>
      )}
    </div>
  );
}

function SalarySheetDoc({ data, ym, list }) {
  let tot = 0;
  return (
    <>
      <DocHead settings={data.settings} logo={data.logo} title="SALARY SHEET" sub={ymLabel(ym)} />
      <table className="dt">
        <thead><tr><th>#</th><th>Name</th><th>Designation</th><th className="r">Basic</th><th className="r">Allowances</th><th className="r">Bonus</th><th className="r">Deductions</th><th className="r">Advance rec.</th><th className="r">Net salary</th><th>Paid on</th><th>Signature</th></tr></thead>
        <tbody>
          {list.map((x, i) => {
            const n = prNet(x.r); tot += n;
            return <tr key={x.sid}><td>{i + 1}</td><td>{x.s.name}</td><td>{x.s.desig}</td><td className="r">{fmt(num(x.r.basic))}</td><td className="r">{fmt(num(x.r.allow))}</td><td className="r">{fmt(num(x.r.bonus))}</td>
              <td className="r">{fmt(num(x.r.deduct))}</td><td className="r">{fmt(num(x.r.advRec))}</td><td className="r"><b>{fmt(n)}</b></td><td>{x.r.paidDate ? fmtDate(x.r.paidDate) : ""}</td><td style={{ width: "32mm" }}></td></tr>;
          })}
          <tr className="tot"><td colSpan={8}>Total</td><td className="r">{fmt(tot)}</td><td colSpan={2}></td></tr>
        </tbody>
      </table>
      <p className="muted">{printedOn()}</p>
      <div className="sig"><div>Prepared by</div><div>Checked by</div><div>Principal</div></div>
    </>
  );
}

function PayslipsDoc({ data, ym, list }) {
  const cur = data.settings.currency || "Rs.";
  const line = (a, b) => <tr><td>{a}</td><td className="r">{fmt(num(b))}</td></tr>;
  return list.map((x, i) => {
    const r = x.r, gross = num(r.basic) + num(r.allow) + num(r.bonus), ded = num(r.deduct) + num(r.advRec), net = prNet(r);
    return (
      <div key={x.sid}>
        <div className="half">
          <DocHead settings={data.settings} logo={data.logo} title="SALARY SLIP" sub={ymLabel(ym)} />
          <div className="kvd">
            <div><i>Name</i><b>{x.s.name}</b></div><div><i>Designation</i><b>{x.s.desig}</b></div>
            <div><i>Phone</i><b>{x.s.phone || ""}</b></div><div><i>Bank account</i><b>{x.s.bank || ""}</b></div>
            <div><i>Paid on</i><b>{r.paidDate ? `${fmtDate(r.paidDate)} (${r.method})` : "Not paid yet"}</b></div>
            <div><i>Advance balance</i><b>{fmt(Math.max(0, advBalance(data, x.sid)))}</b></div>
          </div>
          <div className="two">
            <table className="dt"><tbody><tr><th colSpan={2}>Earnings</th></tr>{line("Basic salary", r.basic)}{line("Allowances", r.allow)}{line("Bonus", r.bonus)}<tr className="tot"><td>Gross</td><td className="r">{fmt(gross)}</td></tr></tbody></table>
            <table className="dt"><tbody><tr><th colSpan={2}>Deductions</th></tr>{line("Deductions / leave", r.deduct)}{line("Advance recovery", r.advRec)}<tr><td>&nbsp;</td><td></td></tr><tr className="tot"><td>Total deductions</td><td className="r">{fmt(ded)}</td></tr></tbody></table>
          </div>
          <div className="bigamt"><span>Net salary</span><b>{cur} {fmt(net)}</b></div>
          <div className="muted">In words: {cur} {inWords(net)} Only</div>
          <div className="sig"><div>Employee signature</div><div>Principal / Accounts</div></div>
        </div>
        {i < list.length - 1 && (i % 2 === 0 ? <div className="cutline" /> : <div className="pb" />)}
      </div>
    );
  });
}

/* ================================================================
   Staff
   ================================================================ */
const EMPTY = { name: "", desig: "", phone: "", basic: "", allow: "", bank: "", join: "", active: "1" };
function Staff({ data, reload }) {
  const cur = data.settings.currency || "Rs.";
  const money = n => cur + " " + fmt(n);
  const [f, setF] = useState(EMPTY);
  const [editId, setEditId] = useState(null);
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => { setF(o => ({ ...o, [k]: e.target.value })); setErrors(o => ({ ...o, [k]: "" })); };

  function startEdit(s) {
    setEditId(s.id);
    setF({ name: s.name || "", desig: s.desig || "", phone: s.phone || "", basic: String(s.basic ?? ""), allow: s.allow ? String(s.allow) : "", bank: s.bank || "", join: s.join || "", active: s.active === false ? "0" : "1" });
    setErrors({}); window.scrollTo({ top: 0, behavior: "smooth" });
  }
  const cancel = () => { setEditId(null); setF(EMPTY); setErrors({}); };

  async function submit(e) {
    e.preventDefault();
    const er = {};
    if (f.name.trim().length < 2) er.name = "Please enter the name.";
    if (!hasVal(f.basic) || !isNumText(f.basic) || num(f.basic) < 0) er.basic = "Enter the basic salary (a number).";
    if (!isNumText(f.allow) || num(f.allow) < 0) er.allow = "Enter a number, or leave blank.";
    if (hasVal(f.phone) && !isPhone(f.phone)) er.phone = "Enter a phone number with 10 to 13 digits.";
    if (hasVal(f.join) && (!isISODate(f.join) || f.join > today())) er.join = "The joining date cannot be in the future.";
    setErrors(er); setErr(""); setMsg("");
    if (Object.keys(er).length) return;
    const fields = { name: f.name.trim(), desig: f.desig.trim(), phone: f.phone.trim(), basic: num(f.basic), allow: num(f.allow), bank: f.bank.trim(), join: f.join, active: f.active === "1" };
    setBusy(true);
    try {
      if (editId) {
        const old = (await getDoc("staff", editId)) || data.staff.find(s => s.id === editId);
        await saveDoc("staff", editId, { ...old, ...fields });
        if (num(old.basic) !== fields.basic || num(old.allow) !== fields.allow) await logAction("Salary changed", `${fields.name}: ${money(num(old.basic) + num(old.allow))} -> ${money(fields.basic + fields.allow)}`);
        if ((old.active !== false) !== fields.active) await logAction("Staff status changed", `${fields.name}: ${fields.active ? "working" : "left"}`);
        setMsg("Staff details updated. A new salary applies to salary sheets created from now on.");
      } else {
        const s = { id: uid(), seq: Date.now(), ...fields };
        await saveDoc("staff", s.id, s);
        await logAction("Staff added", `${s.name}${s.desig ? " (" + s.desig + ")" : ""}, salary ${money(s.basic + s.allow)}`);
        setMsg(`${s.name} added.`);
      }
      cancel(); await reload();
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }

  async function remove(s) {
    setErr(""); setMsg("");
    const used = Object.values(data.payroll).some(sh => sh?.rows?.[s.id]) || data.advances.some(a => a.staffId === s.id);
    try {
      if (used) {
        if (!window.confirm(`${s.name} has salary or advance records, so they can't be deleted. Mark as "Left" instead?`)) return;
        await saveDoc("staff", s.id, { ...((await getDoc("staff", s.id)) || s), active: false });
        await logAction("Staff status changed", `${s.name}: left`);
      } else {
        if (!window.confirm(`Delete ${s.name}?`)) return;
        await saveDocs([{ kind: "staff", id: s.id, deleted: true }, { kind: "photo", id: "staff:" + s.id, deleted: true }]);
        await logAction("Staff deleted", s.name);
      }
      await reload();
    } catch (e) { setErr(e.message); }
  }

  const [doc, printDoc] = usePrintDoc();
  async function printIds() {
    const list = data.staff.filter(s => s.active !== false);
    if (!list.length) { setErr("Add staff first."); return; }
    try {
      const photos = await getDocsByIds("photo", list.map(s => "staff:" + s.id));
      printDoc(<IdCardsDoc S={data.settings} logo={data.logo} people={list} type="staff" photos={photos} />, "portrait");
      await logAction("ID cards printed", `${list.length} staff card(s)`);
    } catch (e) { setErr(e.message); }
  }
  const bill = data.staff.filter(s => s.active !== false).reduce((t, s) => t + num(s.basic) + num(s.allow), 0);
  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <form className="card" onSubmit={submit} noValidate>
        <h2>{editId ? "Edit staff member" : "Add a staff member"}</h2>
        <p className="muted small">Teachers, admin, guards, drivers... anyone who gets a salary.</p>
        <div className="form-grid">
          <Field label="Name *" error={errors.name}><input value={f.name} onChange={set("name")} /></Field>
          <Field label="Designation"><input value={f.desig} onChange={set("desig")} list="desigList" placeholder="e.g. Teacher" /></Field>
          <Field label="Phone" error={errors.phone}><input type="tel" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Basic salary *" error={errors.basic}><input inputMode="decimal" value={f.basic} onChange={set("basic")} /></Field>
          <Field label="Allowances" error={errors.allow}><input inputMode="decimal" value={f.allow} onChange={set("allow")} placeholder="0" /></Field>
          <Field label="Bank account / IBAN"><input value={f.bank} onChange={set("bank")} /></Field>
          <Field label="Joining date" error={errors.join}><input type="date" max={today()} value={f.join} onChange={set("join")} /></Field>
          <Field label="Status"><select value={f.active} onChange={set("active")}><option value="1">Working</option><option value="0">Left</option></select></Field>
        </div>
        <datalist id="desigList">{DESIGS.map(d => <option key={d} value={d} />)}</datalist>
        <div className="row end mt">
          {editId && <button type="button" className="btn" onClick={cancel}>Cancel edit</button>}
          <button className="btn primary" disabled={busy}>{busy ? "Saving..." : editId ? "Save changes" : "Add staff"}</button>
        </div>
      </form>
      <div className="card">
        {doc}
        <div className="toolbar"><h2 style={{ margin: 0 }}>Staff list</h2><span className="grow" /><button className="btn" onClick={printIds}>Print staff ID cards</button></div>
        {!data.staff.length ? <p className="empty">No staff yet. Add your first staff member above.</p> : (
          <table className="list responsive">
            <thead><tr><th>Name</th><th>Designation</th><th>Phone</th><th className="r">Basic</th><th className="r">Allowances</th><th>Joined</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {data.staff.map(s => (
                <tr key={s.id} className={editId === s.id ? "editing" : ""}>
                  <td data-label="Name"><b>{s.name}</b></td><td data-label="Designation">{s.desig}</td><td data-label="Phone">{s.phone}</td>
                  <td data-label="Basic" className="r">{fmt(num(s.basic))}</td><td data-label="Allowances" className="r">{fmt(num(s.allow))}</td>
                  <td data-label="Joined">{fmtDate(s.join)}</td>
                  <td data-label="Status">{s.active === false ? <span className="pill unpaid">Left</span> : <span className="pill paid">Working</span>}</td>
                  <td className="r actions"><button className="btn sm" onClick={() => startEdit(s)}>Edit</button><button className="btn sm danger" onClick={() => remove(s)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted">Monthly salary bill (working staff): <b>{money(bill)}</b></p>
      </div>
    </>
  );
}

/* ================================================================
   Advances
   ================================================================ */
function Advances({ data, reload }) {
  const cur = data.settings.currency || "Rs.";
  const money = n => cur + " " + fmt(n);
  const working = data.staff.filter(s => s.active !== false);
  const [f, setF] = useState({ staffId: "", date: today(), amount: "", method: "Cash", note: "" });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => { setF(o => ({ ...o, [k]: e.target.value })); setErrors(o => ({ ...o, [k]: "" })); };
  const staffName = id => data.staff.find(s => s.id === id)?.name || "-";

  async function submit(e) {
    e.preventDefault();
    const s = working.find(x => x.id === f.staffId), er = {};
    if (!s) er.staffId = "Choose a staff member.";
    if (!isISODate(f.date) || f.date > today()) er.date = "Choose a date (not in the future).";
    if (!isNumText(f.amount) || num(f.amount) <= 0) er.amount = "Enter the amount given.";
    setErrors(er); setErr(""); setMsg("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const amt = num(f.amount), note = f.note.trim();
      const a = { id: uid(), staffId: s.id, date: f.date, amount: amt, method: f.method, note };
      const x = { id: uid(), created: Date.now(), date: a.date, cat: "Staff Advances", desc: "Advance to " + s.name + (note ? " - " + note : ""), to: s.name, amount: amt, method: a.method, ref: "", link: "adv:" + a.id };
      a.expId = x.id;
      await saveDocs([{ kind: "advance", id: a.id, data: a }, { kind: "expense", id: x.id, data: x }]);
      await logAction("Advance given", `${s.name}: ${money(amt)}${note ? " (" + note + ")" : ""}`);
      await ensureCat("Staff Advances");
      setF(o => ({ ...o, amount: "", note: "" })); setMsg(`Advance of ${money(amt)} to ${s.name} recorded.`);
      await reload();
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }
  async function remove(a) {
    if (!window.confirm("Delete this advance? It will also be removed from Expenses.")) return;
    setErr("");
    try {
      await saveDocs([{ kind: "advance", id: a.id, deleted: true }, ...(a.expId ? [{ kind: "expense", id: a.expId, deleted: true }] : [])]);
      await logAction("Advance deleted", `${staffName(a.staffId)}: ${money(num(a.amount))}`);
      await reload();
    } catch (e) { setErr(e.message); }
  }

  const list = useMemo(() => data.advances.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))), [data.advances]);
  const bal = data.staff.map(s => ({ s, b: advBalance(data, s.id) })).filter(x => x.b > 0);
  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <form className="card" onSubmit={submit} noValidate>
        <h2>Give an advance</h2>
        <p className="muted small">Advances are recorded as an expense now, and recovered later through the "Advance recovery" column of the salary sheet.</p>
        <div className="form-grid">
          <Field label="Staff member" error={errors.staffId}>
            <select value={f.staffId} onChange={set("staffId")}><option value="">Choose...</option>{working.map(s => <option key={s.id} value={s.id}>{s.name}{s.desig ? ` (${s.desig})` : ""}</option>)}</select>
          </Field>
          <Field label="Date" error={errors.date}><input type="date" max={today()} value={f.date} onChange={set("date")} /></Field>
          <Field label="Amount" error={errors.amount}><input inputMode="decimal" value={f.amount} onChange={set("amount")} /></Field>
          <Field label="Paid by"><select value={f.method} onChange={set("method")}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Note" wide><input value={f.note} onChange={set("note")} placeholder="e.g. Medical emergency, recover in 3 months" /></Field>
        </div>
        <div className="row end mt"><button className="btn primary" disabled={busy}>{busy ? "Saving..." : "Record advance"}</button></div>
      </form>
      <div className="two">
        <div className="card">
          <h2>Advances given</h2>
          {!list.length ? <p className="muted">No advances given.</p> : (
            <table className="list compact"><thead><tr><th>Date</th><th>Staff</th><th>Note</th><th className="r">Amount</th><th></th></tr></thead>
              <tbody>{list.map(a => (
                <tr key={a.id}><td className="nw">{fmtDate(a.date)}</td><td>{staffName(a.staffId)}</td><td>{a.note}</td><td className="r">{fmt(num(a.amount))}</td>
                  <td className="r"><button className="x-del" aria-label="Delete advance" title="Delete" onClick={() => remove(a)}>×</button></td></tr>
              ))}</tbody></table>
          )}
        </div>
        <div className="card">
          <h2>Balance still to recover</h2>
          {!bal.length ? <p className="muted">Nothing to recover.</p> : (
            <table className="list compact"><tbody>
              {bal.map(x => <tr key={x.s.id}><td><b>{x.s.name}</b></td><td className="r">{money(x.b)}</td></tr>)}
              <tr className="tot"><td>Total</td><td className="r">{money(bal.reduce((t, x) => t + x.b, 0))}</td></tr>
            </tbody></table>
          )}
        </div>
      </div>
    </>
  );
}
