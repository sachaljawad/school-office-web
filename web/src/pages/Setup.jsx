import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { listDocs, logAction, saveDoc, updateSettings } from "../lib/docs.js";
import { loadSchool, loadStudents, updateCfg, updateStudents } from "../lib/cfg.js";
import { buildXlsx, download } from "../lib/excel.js";
import {
  MONTHS, MSG_EN, MSG_UR, classRank, classesOf, currentFeeMonth, fmt, fmtDate, hasVal, isActive, isISODate, isoDate, key, num, readImage, setFee, today, uid
} from "../lib/school.js";
import { makeFeeCalc } from "../lib/fees.js";
import { Alert, ErrorBox, Field, Loading, useAsync } from "../components/ui.jsx";
import { SecurityTab } from "./Security.jsx";
import { PinGate } from "../components/Lock.jsx";

const TABS = [["school", "School & Challan"], ["structure", "Fee Structure"], ["conc", "Concessions"], ["msg", "Messages & Receipts"], ["sec", "PIN & Backup"], ["log", "Change Log"]];

async function loadAll() {
  const [school, students] = await Promise.all([loadSchool(), loadStudents()]);
  return { ...school, students };
}

export default function Setup() {
  const { tab = "school" } = useParams();
  const { data, error, loading, reload } = useAsync(loadAll, []);
  if (loading && !data) return <Loading text="Loading setup..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <>
      <div className="page-head"><div><h1>Setup</h1><p className="muted">School details, fees, concessions, messages and security.</p></div></div>
      <div className="subtabs">
        {TABS.map(([t, label]) => <NavLink key={t} end to={t === "school" ? "/setup" : "/setup/" + t} className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>{label}</NavLink>)}
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {tab === "structure" ? <StructureTab data={data} reload={reload} /> :
       tab === "conc" ? <ConcessionsTab data={data} reload={reload} /> :
       tab === "msg" ? <MessagesTab data={data} reload={reload} /> :
       tab === "sec" ? <PinGate what="PIN & Backup"><SecurityTab data={data} reload={reload} /></PinGate> :
       tab === "log" ? <LogTab /> :
       <SchoolTab data={data} reload={reload} />}
    </>
  );
}

/* ---------- a settings form: edits fields of settings/main, saves with one button ---------- */
function useSettingsForm(data, fields) {
  const [f, setF] = useState(() => Object.fromEntries(fields.map(k => [k, data.settings[k] ?? ""])));
  const [errors, setErrors] = useState({});
  const set = k => e => { const v = e.target.type === "checkbox" ? e.target.checked : e.target.value; setF(o => ({ ...o, [k]: v })); setErrors(o => ({ ...o, [k]: "" })); };
  return { f, setF, errors, setErrors, set };
}

/* ================================================================
   School & Challan
   ================================================================ */
const SCHOOL_FIELDS = ["schoolName", "address", "phone", "bankName", "branch", "accTitle", "accNo", "feeMonth", "issueDate", "dueDate", "fineMode", "lateFine", "fineCap", "startNo", "currency", "printLang", "sessionStart", "copies", "notes", "showZero", "showConcession"];
function SchoolTab({ data, reload }) {
  const { f, errors, setErrors, set } = useSettingsForm(data, SCHOOL_FIELDS);
  const [logo, setLogo] = useState(data.logo);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const er = {}, t = String(f.feeMonth).toLowerCase();
    if (!String(f.schoolName).trim()) er.schoolName = "Please enter the school name.";
    if (!MONTHS.some(m => t.includes(m.toLowerCase()) || new RegExp("\\b" + m.slice(0, 3).toLowerCase() + "\\b").test(t))) er.feeMonth = "Write the month like: December 2026";
    if (!isISODate(f.issueDate)) er.issueDate = "Choose the issue date.";
    if (!isISODate(f.dueDate)) er.dueDate = "Choose the due date.";
    else if (isISODate(f.issueDate) && f.dueDate < f.issueDate) er.dueDate = "The due date cannot be before the issue date.";
    ["lateFine", "fineCap"].forEach(k => { if (hasVal(f[k]) && (Number.isNaN(Number(f[k])) || num(f[k]) < 0)) er[k] = "Enter an amount (0 or more)."; });
    if (!/^\d+$/.test(String(f.startNo).trim())) er.startNo = "Enter a whole number, e.g. 1001.";
    if (String(f.copies).split(",").filter(s => s.trim()).length > 3) er.copies = "At most 3 copies fit on one page.";
    if (hasVal(f.sessionStart) && !isISODate(f.sessionStart)) er.sessionStart = "Choose a date.";
    setErrors(er); setErr(""); setMsg("");
    if (Object.keys(er).length) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setBusy(true);
    try {
      const old = data.settings;
      await updateSettings(() => ({ ...f, feeMonth: String(f.feeMonth).trim(), startNo: String(f.startNo).trim() }));
      if (old.feeMonth !== f.feeMonth || old.dueDate !== f.dueDate) await logAction("Challan settings changed", `Fee month ${f.feeMonth}, due ${fmtDate(f.dueDate)}`);
      setMsg("Settings saved."); await reload();
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }
  async function pickLogo(e) {
    const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
    setErr("");
    try { const img = await readImage(file, 240, "image/png"); await saveDoc("cfg", "logo", img); setLogo(img); setMsg("Logo saved."); }
    catch (e2) { setErr(e2.message); }
  }
  async function removeLogo() { try { await saveDoc("cfg", "logo", ""); setLogo(""); setMsg("Logo removed."); } catch (e2) { setErr(e2.message); } }

  const inp = (k, label, props = {}, hint) => <Field label={label} error={errors[k]} hint={hint}><input value={f[k]} onChange={set(k)} {...props} /></Field>;
  return (
    <form onSubmit={submit} noValidate>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      {Object.values(errors).some(Boolean) && <Alert>Please fix the highlighted fields.</Alert>}
      <div className="card">
        <h2>School information</h2>
        <p className="muted small">Printed at the top of every challan, receipt and report.</p>
        <div className="form-grid">
          {inp("schoolName", "School name *")}
          {inp("address", "Address")}
          {inp("phone", "Phone / Email")}
          <div className="field"><label>School logo (optional)</label>
            <div className="logo-row">
              <div className="logo-prev">{logo ? <img src={logo} alt="School logo" /> : "No logo"}</div>
              <label className="btn">Choose image<input type="file" accept="image/*" hidden onChange={pickLogo} /></label>
              {logo && <button type="button" className="btn danger" onClick={removeLogo}>Remove</button>}
            </div>
          </div>
        </div>
      </div>
      <div className="card">
        <h2>Bank details</h2>
        <p className="muted small">Where parents deposit the fee.</p>
        <div className="form-grid">{inp("bankName", "Bank name")}{inp("branch", "Branch")}{inp("accTitle", "Account title")}{inp("accNo", "Account number")}</div>
      </div>
      <div className="card">
        <h2>This challan run</h2>
        <p className="muted small">Change these each month before printing.</p>
        <div className="form-grid">
          {inp("feeMonth", "Fee month", { placeholder: "e.g. " + currentFeeMonth() })}
          {inp("issueDate", "Issue date", { type: "date" })}
          {inp("dueDate", "Due date", { type: "date" })}
          <Field label="Late fine after due date"><select value={f.fineMode} onChange={set("fineMode")}><option value="fixed">Fixed amount</option><option value="daily">Per day late</option></select></Field>
          {inp("lateFine", "Fine amount", { inputMode: "decimal" }, "Fixed amount, or amount per day. 0 = no fine.")}
          {inp("fineCap", "Maximum fine (per-day fines)", { inputMode: "decimal", placeholder: "No maximum" })}
          {inp("startNo", "Starting challan number", { inputMode: "numeric" }, "Used for students whose Challan No is blank.")}
          {inp("currency", "Currency label")}
          <Field label="Printout language" hint="Challans, receipts, result cards and statements."><select value={f.printLang} onChange={set("printLang")}><option value="en">English</option><option value="both">English + Urdu labels</option></select></Field>
          {inp("sessionStart", "Academic session starts on", { type: "date" }, "Used for attendance totals.")}
          <Field label="Copies on each page (comma separated, up to 3)" error={errors.copies} wide><input value={f.copies} onChange={set("copies")} /></Field>
          <Field label="Notes / instructions printed on challan" wide><textarea rows={3} value={f.notes} onChange={set("notes")} /></Field>
          <label className="check wide"><input type="checkbox" checked={!!f.showZero} onChange={set("showZero")} /> Show fee items with zero or blank amount on challans</label>
          <label className="check wide"><input type="checkbox" checked={!!f.showConcession} onChange={set("showConcession")} /> Show the concession as a separate line on challans (leave unticked to show only the fee after concession)</label>
        </div>
      </div>
      <div className="row end"><button className="btn primary big" disabled={busy}>{busy ? "Saving..." : "Save settings"}</button></div>
    </form>
  );
}

/* ================================================================
   Fee items, fee structure by class, and when each fee is charged
   ================================================================ */
function StructureTab({ data, reload }) {
  const [feeCols, setFeeCols] = useState(data.feeCols);
  const [structure, setStructure] = useState(data.structure);
  const [calendar, setCalendar] = useState(data.calendar);
  const [newItem, setNewItem] = useState("");
  const [newClass, setNewClass] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const active = data.students.filter(isActive);
  const pending = useRef(new Map());   // class -> Set(colId)
  const timer = useRef(null);
  const structRef = useRef(structure); structRef.current = structure;

  const classes = Object.keys(structure).sort((a, b) => classRank(a) - classRank(b) || a.localeCompare(b, undefined, { numeric: true }));
  const structKey = cls => Object.keys(structRef.current).find(k => key(k) === key(cls));
  const run = async fn => { setBusy(true); setErr(""); setMsg(""); try { const m = await fn(); if (m) setMsg(m); } catch (e) { setErr(e.message); } finally { setBusy(false); } };

  /* fee structure cells save shortly after typing, merged into the newest saved copy */
  async function flush() {
    clearTimeout(timer.current);
    if (!pending.current.size) return;
    const edits = new Map(pending.current); pending.current.clear();
    try {
      await updateCfg("structure", cur => {
        const next = { ...(cur || {}) };
        edits.forEach((cols, cl) => { if (!structRef.current[cl]) return; next[cl] = { ...(next[cl] || {}) }; cols.forEach(c => { next[cl][c] = structRef.current[cl][c]; }); });
        return next;
      }, {});
    } catch (e) { setErr("Could not save the fee structure: " + e.message); }
  }
  useEffect(() => () => { flush(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  function editCell(cl, colId, v) {
    setStructure(s => ({ ...s, [cl]: { ...s[cl], [colId]: v } }));
    const set = pending.current.get(cl) || new Set(); set.add(colId); pending.current.set(cl, set);
    clearTimeout(timer.current); timer.current = setTimeout(flush, 700);
  }

  /* ---- fee items ---- */
  const addItem = e => {
    e.preventDefault();
    const name = newItem.trim();
    if (!name) { setErr("Type a name for the new fee item, e.g. Exam Fee."); return; }
    if (feeCols.some(c => key(c.name) === key(name))) { setErr(`"${name}" is already a fee item.`); return; }
    run(async () => {
      const next = await updateCfg("feeCols", cur => [...(cur || []), { id: uid(), name }], []);
      setFeeCols(next); setNewItem("");
      await logAction("Fee item added", name);
      return `"${name}" added. Set amounts in the fee structure below or in the Students sheet.`;
    });
  };
  const removeItem = col => {
    const users = data.students.filter(s => hasVal(s.fees?.[col.id]));
    if (!window.confirm(`Remove the fee item "${col.name}" and its amounts for all students${users.length ? ` (${users.length} students have an amount)` : ""}?`)) return;
    run(async () => {
      const next = await updateCfg("feeCols", cur => (cur || []).filter(c => c.id !== col.id), []);
      await updateStudents(users.map(s => s.id), s => { if (!s.fees || !(col.id in s.fees)) return null; const fees = { ...s.fees }; delete fees[col.id]; return { ...s, fees }; });
      setFeeCols(next);
      await logAction("Fee item removed", col.name);
      await reload();
      return `"${col.name}" removed.`;
    });
  };

  /* ---- classes ---- */
  const addClass = e => {
    e.preventDefault();
    const name = newClass.trim(); if (!name) return;
    if (structKey(name)) { setErr(`Class "${name}" is already in the list.`); return; }
    run(async () => {
      await flush();
      const next = await updateCfg("structure", cur => ({ ...(cur || {}), [name]: (cur || {})[name] || {} }), {});
      setStructure(next); setNewClass("");
    });
  };
  const fromStudents = () => run(async () => {
    await flush();
    let n = 0;
    const next = await updateCfg("structure", cur => {
      const st = { ...(cur || {}) };
      classesOf(active).forEach(c => {
        if (Object.keys(st).some(k => key(k) === key(c))) return;
        n++; st[c] = {};
        // start from the amounts most students of that class already pay (same as the original)
        const rows = data.students.filter(r => key(r.cls) === key(c));
        feeCols.forEach(col => {
          const counts = {}; rows.forEach(r => { const v = String(r.fees?.[col.id] ?? "").trim(); if (v && num(v)) counts[v] = (counts[v] || 0) + 1; });
          const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
          if (best && best[1] >= Math.max(2, rows.length / 2) && !/arrear/i.test(col.name)) st[c][col.id] = best[0];
        });
      });
      return st;
    }, {});
    setStructure(next);
    return n ? `${n} class(es) added. Amounts most students already pay were filled in; please check them.` : "All classes from the student list are already here.";
  });
  const removeClass = cl => {
    if (!window.confirm(`Remove class "${cl}" from the fee structure? (Students are not changed.)`)) return;
    run(async () => { await flush(); const next = await updateCfg("structure", cur => { const s = { ...(cur || {}) }; delete s[cl]; return s; }, {}); setStructure(next); });
  };
  /* fill blank fees, or replace all listed fees, from the class structure */
  const apply = mode => {
    const targets = active.filter(r => structKey(r.cls));
    if (!targets.length) { setErr("No students are in the classes listed here."); return; }
    if (mode === "all" && !window.confirm(`Set the fees of ${targets.length} students from this fee structure?\nOnly fee items filled in above are changed; arrears and other blank items stay as they are.`)) return;
    run(async () => {
      await flush();
      let cells = 0;
      await updateStudents(targets.map(r => r.id), s => {
        const st = structRef.current[structKey(s.cls)]; if (!st) return null;
        let next = s, changed = false;
        feeCols.forEach(c => {
          const v = st[c.id];
          if (hasVal(v) && (mode === "all" || !hasVal(next.fees?.[c.id])) && next.fees?.[c.id] !== v) { next = setFee(next, c.id, v); changed = true; cells++; }
        });
        return changed ? next : null;
      });
      if (mode === "all") await logAction("Fee structure applied", `${cells} fee amount(s) updated for ${targets.length} students`);
      await reload();
      return mode === "all" ? `${cells} fee amount(s) updated.` : cells ? `${cells} blank fee cell(s) filled from the fee structure.` : "Nothing to fill: no blank fee cells for listed classes.";
    });
  };

  /* ---- when each fee is charged ---- */
  const calc = useMemo(() => makeFeeCalc({ ...data, feeCols, calendar }), [data, feeCols, calendar]);
  const billMonthNo = (() => { const t = calc.curMonth.toLowerCase(); return MONTHS.findIndex(m => t.includes(m.toLowerCase()) || new RegExp("\\b" + m.slice(0, 3).toLowerCase() + "\\b").test(t)) + 1; })();
  const setCal = (col, cal) => { setCalendar(c => ({ ...c, [col.id]: cal })); return run(async () => {   // show the change at once, then save
    const next = await updateCfg("calendar", cur => ({ ...(cur || {}), [col.id]: cal }), {});
    setCalendar(next);
    await logAction("Fee calendar changed", `${col.name}: ${cal.mode === "every" ? "every month" : cal.mode === "once" ? "one time" : "only " + (cal.months.length ? cal.months.slice().sort((a, b) => a - b).map(m => MONTHS[m - 1].slice(0, 3)).join(", ") : "never")}`);
  }); };

  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <div className="card">
        <h2>Fee items</h2>
        <p className="muted small">The columns of fees in the Students sheet and on challans (Tuition Fee, Exam Fee, Transport...).</p>
        {feeCols.length === 0 ? <p className="muted">No fee items yet. Add the first one below.</p> : (
          <div className="chips">
            {feeCols.map(c => <span key={c.id} className="chip">{c.name} <small className="muted">({data.students.filter(s => num(s.fees?.[c.id])).length})</small><button type="button" className="x-del" aria-label={"Remove " + c.name} disabled={busy} onClick={() => removeItem(c)}>×</button></span>)}
          </div>
        )}
        <form className="toolbar mt" onSubmit={addItem}>
          <input value={newItem} onChange={e => setNewItem(e.target.value)} placeholder="New fee item, e.g. Exam Fee" aria-label="New fee item" />
          <button className="btn" disabled={busy}>+ Add fee item</button>
        </form>
      </div>

      <div className="card">
        <h2>Fee structure by class</h2>
        <p className="muted small">Set each class's fees once. When you type a class for a new student, these amounts are filled in automatically. Leave a cell blank if that fee does not apply to the class.</p>
        <form className="toolbar" onSubmit={addClass}>
          <input value={newClass} onChange={e => setNewClass(e.target.value)} placeholder="Class name, e.g. Nursery" aria-label="New class" />
          <button className="btn" disabled={busy}>+ Add class</button>
          <button type="button" className="btn" disabled={busy} onClick={fromStudents}>Add all classes from student list</button>
          <span className="grow" />
          <button type="button" className="btn" disabled={busy} onClick={() => apply("blank")}>Fill blank fees of students</button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => apply("all")}>Apply to all students</button>
        </form>
        {!classes.length ? <p className="empty">No classes yet. Add your classes one by one above, or click "Add all classes from student list".</p> : (
          <div className="grid-wrap" style={{ maxHeight: "none" }}>
            <table className="grid">
              <thead><tr><th>Class</th>{feeCols.map(c => <th key={c.id} className="fee r">{c.name}</th>)}<th className="r">Monthly total</th><th className="r">Students</th><th></th></tr></thead>
              <tbody>
                {classes.map(cl => {
                  const s = structure[cl] || {};
                  return (
                    <tr key={cl}>
                      <td className="nm"><b>{cl}</b></td>
                      {feeCols.map(c => <td key={c.id} className="num"><input size={6} inputMode="decimal" aria-label={`${c.name} for class ${cl}`} value={s[c.id] ?? ""} onChange={e => editCell(cl, c.id, e.target.value.trim())} /></td>)}
                      <td className="total">{fmt(feeCols.reduce((t, c) => t + num(s[c.id]), 0))}</td>
                      <td className="total muted">{active.filter(r => key(r.cls) === key(cl)).length}</td>
                      <td className="c"><button className="x-del" aria-label={"Remove class " + cl} onClick={() => removeClass(cl)}>×</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small"><b>Fill blank fees</b> only fills empty cells in the Students sheet. <b>Apply to all students</b> replaces the amounts of every student whose class is listed here (only for fees filled in above), e.g. after a fee increase.</p>
      </div>

      <div className="card">
        <h2>When each fee is charged</h2>
        <p className="muted small">Most fees are charged every month. Annual charges or exam fees can be charged only in certain months, and admission or security fees just once. The fee month (School &amp; Challan) decides what goes on each challan.</p>
        {!feeCols.length ? <p className="muted">No fee items yet.</p> : (
          <div className="table-scroll"><table className="list">
            <thead><tr><th>Fee item</th><th>Charged</th><th>Months</th><th>On {calc.curMonth} challans?</th></tr></thead>
            <tbody>
              {feeCols.map(c => {
                const cal = calendar[c.id] || { mode: "every", months: [] }, months = cal.months || [];
                const on = cal.mode === "every" || (cal.mode === "months" && (!billMonthNo || months.includes(billMonthNo)));
                return (
                  <tr key={c.id}>
                    <td><b>{c.name}</b></td>
                    <td><select value={cal.mode} aria-label={"When " + c.name + " is charged"} onChange={e => {
                      const mode = e.target.value;
                      setCal(c, { mode, months: mode === "months" && !months.length && billMonthNo ? [billMonthNo] : months });
                    }}><option value="every">Every month</option><option value="months">Only in selected months</option><option value="once">One time only</option></select></td>
                    <td>{cal.mode === "months" ? (
                      <div className="month-chips">{MONTHS.map((m, i) => (
                        <label key={m}><input type="checkbox" checked={months.includes(i + 1)}
                          onChange={e => setCal(c, { mode: "months", months: e.target.checked ? [...months, i + 1] : months.filter(x => x !== i + 1) })} />{m.slice(0, 3)}</label>
                      ))}</div>
                    ) : cal.mode === "once" ? <span className="muted small">Charged on the next challan, then not again (until the amount is changed)</span> : <span className="muted">-</span>}</td>
                    <td>{cal.mode === "once" ? <span className="muted small">If not charged yet</span> : on ? <span className="pill paid">Yes</span> : <span className="pill unpaid">No</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  );
}

/* ================================================================
   Concessions
   ================================================================ */
const EMPTY_CC = { name: "", kind: "pct", value: "", target: "", auto: "none" };
function ConcessionsTab({ data, reload }) {
  const [list, setList] = useState(data.concessions);
  const [f, setF] = useState({ ...EMPTY_CC, target: data.feeCols[0]?.name || "__total" });
  const [editing, setEditing] = useState(null);   // name of the concession being edited
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => { setF(o => ({ ...o, [k]: e.target.value })); setErrors(o => ({ ...o, [k]: "" })); };
  const cur = data.settings.currency || "Rs.";
  const ruleText = c => { const target = c.target === "__total" ? "the whole challan" : c.target; return c.kind === "pct" ? `${num(c.value)}% of ${target}` : `${cur} ${fmt(num(c.value))} off ${target}`; };
  const calc = useMemo(() => makeFeeCalc({ ...data, concessions: list, rows: data.students }), [data, list]);
  const usedBy = c => data.students.filter(isActive).filter(r => key(r.concession) === key(c.name) || (!hasVal(r.concession) && c.auto === "sibling" && calc.autoName(r) === c.name)).length;

  const reset = () => { setEditing(null); setF({ ...EMPTY_CC, target: data.feeCols[0]?.name || "__total" }); setErrors({}); };
  async function submit(e) {
    e.preventDefault();
    const name = f.name.trim(), value = num(f.value), er = {};
    if (!name) er.name = "Please enter a name.";
    else if (list.some(c => key(c.name) === key(name) && c.name !== editing)) er.name = "A concession with this name already exists.";
    if (!(value > 0)) er.value = "Enter a value greater than 0.";
    else if (f.kind === "pct" && value > 100) er.value = "A percentage cannot be more than 100.";
    setErrors(er); setErr(""); setMsg("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const item = { name, kind: f.kind, value, target: f.target || "__total", auto: f.auto };
      const next = await updateCfg("concessions", c0 => {
        let arr = (c0 || []).map(c => (item.auto === "sibling" && c.name !== editing) ? { ...c, auto: "none" } : c);   // only one automatic rule
        const i = editing ? arr.findIndex(c => c.name === editing) : -1;
        if (i >= 0) arr[i] = { ...arr[i], ...item }; else arr = [...arr, item];
        return arr;
      }, []);
      if (editing && key(editing) !== key(name)) {   // renamed: students keep their concession
        const ids = data.students.filter(s => key(s.concession) === key(editing)).map(s => s.id);
        await updateStudents(ids, s => key(s.concession) === key(editing) ? { ...s, concession: name } : null);
      }
      await logAction("Concession " + (editing ? "changed" : "added"), `${name}: ${ruleText(item)}${item.auto === "sibling" ? ", automatic for siblings" : ""}`);
      setList(next); reset(); setMsg("Concession saved."); await reload();
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }
  async function remove(c) {
    if (!window.confirm(`Delete the concession "${c.name}"? Students who have it will pay the full fee.`)) return;
    setBusy(true); setErr("");
    try {
      const next = await updateCfg("concessions", c0 => (c0 || []).filter(x => x.name !== c.name), []);
      const ids = data.students.filter(s => key(s.concession) === key(c.name)).map(s => s.id);
      await updateStudents(ids, s => key(s.concession) === key(c.name) ? { ...s, concession: "" } : null);
      await logAction("Concession deleted", c.name);
      setList(next); if (editing === c.name) reset(); await reload();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  return (
    <div className="card">
      <h2>Concessions &amp; discounts</h2>
      <p className="muted small">Create discount types once, then choose one in the <b>Concession</b> column for a student. You can also type a percentage (e.g. <b>25%</b>) or an amount (e.g. <b>500</b>) straight into that column.</p>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      {!list.length ? <p className="muted">No concession types yet.</p> : (
        <table className="list">
          <tbody>
            {list.map(c => (
              <tr key={c.name} className={editing === c.name ? "editing" : ""}>
                <td><b>{c.name}</b></td><td>{ruleText(c)}</td>
                <td>{c.auto === "sibling" && <span className="pill">Automatic for siblings</span>}</td>
                <td className="muted">{usedBy(c)} student{usedBy(c) === 1 ? "" : "s"}</td>
                <td className="r actions">
                  <button className="btn sm" onClick={() => { setEditing(c.name); setF({ name: c.name, kind: c.kind, value: String(c.value), target: c.target, auto: c.auto || "none" }); setErrors({}); }}>Edit</button>
                  <button className="btn sm danger" disabled={busy} onClick={() => remove(c)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2 className="mt">{editing ? "Edit concession" : "Add a concession type"}</h2>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Name" error={errors.name}><input value={f.name} onChange={set("name")} placeholder="e.g. Sibling Discount" /></Field>
        <Field label="Type"><select value={f.kind} onChange={set("kind")}><option value="pct">Percentage (%)</option><option value="amt">Fixed amount</option></select></Field>
        <Field label="Value" error={errors.value}><input inputMode="decimal" value={f.value} onChange={set("value")} placeholder="e.g. 10" /></Field>
        <Field label="Discount on"><select value={f.target} onChange={set("target")}>{data.feeCols.map(c => <option key={c.id}>{c.name}</option>)}<option value="__total">Whole challan total</option></select></Field>
        <Field label="When to apply"><select value={f.auto} onChange={set("auto")}><option value="none">Only to students I choose</option><option value="sibling">Automatically to younger siblings</option></select></Field>
        <div className="row end wide">
          {editing && <button type="button" className="btn" onClick={reset}>Cancel</button>}
          <button className="btn primary" disabled={busy}>{editing ? "Save changes" : "Add"}</button>
        </div>
      </form>
      <p className="muted small">Siblings are matched by the <b>same father name and the same parent phone number</b>. The child in the highest class pays the full fee; younger brothers and sisters get the discount. A concession chosen for a student always takes priority.</p>
    </div>
  );
}

/* ================================================================
   WhatsApp messages and receipt numbering
   ================================================================ */
const MSG_FIELDS = ["waReminder", "waReceipt", "waAbsent", "waResult", "receiptPrefix", "receiptNext", "certNext"];
function MessagesTab({ data, reload }) {
  const { f, setF, errors, setErrors, set } = useSettingsForm(data, MSG_FIELDS);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const er = {};
    ["receiptNext", "certNext"].forEach(k => { if (!/^\d+$/.test(String(f[k]).trim())) er[k] = "Enter a whole number."; });
    ["waReminder", "waReceipt", "waAbsent", "waResult"].forEach(k => { if (!String(f[k]).trim()) er[k] = "The message cannot be empty."; });
    setErrors(er); setErr(""); setMsg("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try { await updateSettings(() => ({ ...f, receiptNext: String(f.receiptNext).trim(), certNext: String(f.certNext).trim() })); setMsg("Saved."); await reload(); }
    catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }
  const use = lang => { setF(o => ({ ...o, ...(lang === "ur" ? MSG_UR : MSG_EN) })); setMsg(lang === "ur" ? "Urdu messages filled in. Press Save to use them." : "English messages filled in. Press Save to use them."); };
  const ta = (k, label, vars, rows = 7) => <Field label={label} error={errors[k]} hint={vars}><textarea rows={rows} value={f[k]} onChange={set(k)} dir="auto" /></Field>;
  return (
    <form onSubmit={submit} noValidate>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <div className="card">
        <h2>WhatsApp messages</h2>
        <p className="muted small">The wording used for WhatsApp messages. Words in {"{curly brackets}"} are filled in for each student automatically.</p>
        <div className="toolbar"><button type="button" className="btn" onClick={() => use("ur")}>Use Urdu messages</button><button type="button" className="btn" onClick={() => use("en")}>Use English messages</button></div>
        <div className="form-grid two-col">
          {ta("waReminder", "Fee reminder", "{father} {name} {class} {amount} {months} {due} {school}")}
          {ta("waReceipt", "Payment receipt", "{father} {name} {class} {paid} {date} {receipt} {month} {balance} {school}")}
          {ta("waAbsent", "Absent from school", "{father} {name} {class} {date} {school}", 5)}
          {ta("waResult", "Exam result", "{father} {name} {class} {exam} {obtained} {total} {percent} {grade} {position} {school}", 5)}
        </div>
      </div>
      <div className="card">
        <h2>Receipts</h2>
        <p className="muted small">Every payment gets its own receipt number automatically.</p>
        <div className="form-grid">
          <Field label="Receipt number prefix"><input value={f.receiptPrefix} onChange={set("receiptPrefix")} /></Field>
          <Field label="Next receipt number" error={errors.receiptNext}><input inputMode="numeric" value={f.receiptNext} onChange={set("receiptNext")} /></Field>
          <Field label="Next certificate number" error={errors.certNext}><input inputMode="numeric" value={f.certNext} onChange={set("certNext")} /></Field>
        </div>
      </div>
      <div className="row end"><button className="btn primary big" disabled={busy}>{busy ? "Saving..." : "Save"}</button></div>
    </form>
  );
}

/* ================================================================
   Change log (cannot be edited or deleted)
   ================================================================ */
function LogTab() {
  const { data, error, loading, reload } = useAsync(() => listDocs("log"), []);
  const [q, setQ] = useState("");
  const [month, setMonth] = useState("");
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data || []).filter(l => l && l.ts && (!month || l.ts.slice(0, 7) === month) && (!t || `${l.action} ${l.detail} ${l.user}`.toLowerCase().includes(t)))
      .sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
  }, [data, q, month]);
  const exportXlsx = () => {
    if (!rows.length) return;
    download(buildXlsx([["Date", "Time", "Who", "What", "Details"], ...rows.map(l => { const d = new Date(l.ts); return [fmtDate(isoDate(d)), d.toLocaleTimeString(), l.user, l.action, l.detail]; })], [13, 12, 22, 24, 70], "Change Log"), "Change-Log-" + today() + ".xlsx");
  };
  return (
    <div className="card">
      <div className="toolbar">
        <h2 style={{ margin: 0 }}>Change log</h2>
        <span className="grow" />
        <input type="search" placeholder="Search..." value={q} onChange={e => setQ(e.target.value)} aria-label="Search the change log" />
        <input type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="Month" />
        <button className="btn" disabled={!rows.length} onClick={exportXlsx}>Export to Excel</button>
      </div>
      <p className="muted small">Every payment, deletion and important change is recorded here with the date, time and who did it. Entries cannot be edited or deleted.</p>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? <p className="empty">Nothing recorded{q || month ? " for this search" : " yet"}.</p> : (
        <div className="grid-wrap" style={{ maxHeight: "calc(100vh - 320px)" }}>
          <table className="list">
            <thead><tr><th>Date &amp; time</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
            <tbody>{rows.slice(0, 500).map(l => <tr key={l.id}><td className="nw">{new Date(l.ts).toLocaleString()}</td><td>{l.user}</td><td><b>{l.action}</b></td><td>{l.detail}</td></tr>)}</tbody>
          </table>
          {rows.length > 500 && <p className="muted small" style={{ padding: 8 }}>Showing the latest 500 of {rows.length}. Export to Excel to see all.</p>}
        </div>
      )}
    </div>
  );
}

