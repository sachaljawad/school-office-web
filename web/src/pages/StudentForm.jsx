import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { getDoc, listDocs, logAction, saveDoc, saveDocs } from "../lib/docs.js";
import { loadSchool, updateCfg } from "../lib/cfg.js";
import { makeFeeCalc } from "../lib/fees.js";
import { attStats } from "../lib/exams.js";
import { moneyOf } from "../lib/finance.js";
import { classesOf, fmtDate, hasVal, isActive, isISODate, isPhone, key, newStudent, num, rc, readImage, setFee, skey, today, uid } from "../lib/school.js";
import { usePrintDoc } from "../components/Print.jsx";
import { CERT_TITLES, CertModal, IdCardsDoc } from "../components/Documents.jsx";
import { StatementModal } from "./FeeCollection.jsx";
import { useLock } from "../context/LockContext.jsx";
import { Alert, ErrorBox, Field, Loading, useAsync } from "../components/ui.jsx";

const TEXT_FIELDS = ["name", "father", "cls", "section", "rollNo", "phone", "gender", "dob", "admDate", "address", "challanNo", "concession",
  "bform", "admClass", "prevSchool", "fatherCnic", "blood", "leftDate", "leftReason", "conduct"];

async function loadForm(id) {
  const [school, all, plans, records, att, certs, photo, student] = await Promise.all([
    loadSchool(), listDocs("student"), listDocs("plan"), listDocs("feerec"), id ? listDocs("att") : [], id ? listDocs("cert") : [],
    id ? getDoc("photo", id) : null, id ? getDoc("student", id) : null
  ]);
  if (id && !student) { const e = new Error("This student was not found. They may have been deleted."); e.notFound = true; throw e; }
  return { ...school, all, plans, records, att, certs: certs.filter(c => c.studentId === id), photo: typeof photo === "string" ? photo : "", student };
}

export default function StudentForm() {
  const { id } = useParams();
  const { data, error, loading, reload } = useAsync(() => loadForm(id), [id]);
  if (loading && !data) return <Loading text="Loading..." />;
  if (error) return <><ErrorBox error={error} onRetry={error.notFound ? null : reload} /><Link className="btn" to="/students">Back to students</Link></>;
  return <Form key={id || "new"} id={id} data={data} reload={reload} />;
}

function Form({ id, data, reload }) {
  const editing = !!id, nav = useNavigate(), S = data.settings, money = moneyOf(S);
  const { pinOk } = useLock();
  const [form, setForm] = useState(() => {
    const s = data.student || { ...newStudent(), admDate: today() }, f = {};
    TEXT_FIELDS.forEach(k => { f[k] = s[k] ?? ""; }); f.status = s.status === "left" ? "left" : ""; return f;
  });
  const [fees, setFees] = useState(() => Object.fromEntries(data.feeCols.map(c => [c.id, data.student?.fees?.[c.id] ?? ""])));
  const [photo, setPhoto] = useState(data.photo);
  const [adm, setAdm] = useState({ amount: "", inst: "1" });
  const [plan, setPlan] = useState({ name: "", total: "", count: "3" });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  const [doc, printDoc] = usePrintDoc();

  const structKey = cls => Object.keys(data.structure).find(k => key(k) === key(cls));
  const admCol = data.feeCols.find(c => /admission/i.test(c.name));
  // new admission: fill fees and the admission fee from the class fee structure (same as the original)
  useEffect(() => {
    if (editing) return;
    const st = data.structure[structKey(form.cls)]; if (!st) return;
    setFees(f => { const n = { ...f }; data.feeCols.forEach(c => { if (hasVal(st[c.id]) && !hasVal(n[c.id]) && c !== admCol) n[c.id] = st[c.id]; }); return n; });
    if (admCol && hasVal(st[admCol.id])) setAdm(a => hasVal(a.amount) ? a : { ...a, amount: st[admCol.id] });
  }, [form.cls]);   // eslint-disable-line react-hooks/exhaustive-deps

  const set = k => e => { setForm(f => ({ ...f, [k]: e.target.value })); setErrors(x => ({ ...x, [k]: "" })); };
  const classes = [...new Set(classesOf(data.all).concat(Object.keys(data.structure)))];
  const me = data.student;
  const calc = useMemo(() => makeFeeCalc({ ...data, rows: data.all }), [data]);
  const recs = me ? data.records.filter(r => r.skey === skey(me)) : [];
  const due = recs.reduce((s, r) => s + rc(r).out, 0), paid = recs.reduce((s, r) => s + rc(r).paid, 0), credit = recs.reduce((s, r) => s + Math.max(0, -rc(r).bal), 0);
  const att = me ? attStats(data.att, me.id, S.sessionStart, today()) : null;
  const plans = me ? data.plans.filter(p => p.studentId === me.id) : [];

  function validate() {
    const er = {};
    if (form.name.trim().length < 2) er.name = "Please enter the student's name.";
    if (form.father.trim().length < 2) er.father = "Please enter the father's name.";
    if (!form.cls.trim()) er.cls = "Please enter the class.";
    if (hasVal(form.phone) && !isPhone(form.phone)) er.phone = "Enter a phone number with 10 to 13 digits, e.g. 03001234567.";
    ["dob", "admDate", "leftDate"].forEach(k => { if (hasVal(form[k]) && !isISODate(form[k])) er[k] = "Please choose a valid date."; });
    if (!er.dob && hasVal(form.dob) && form.dob > today()) er.dob = "The date of birth cannot be in the future.";
    if (hasVal(form.rollNo)) {
      const clash = data.all.find(s => s.id !== id && isActive(s) && key(s.rollNo) === key(form.rollNo) && key(s.cls) === key(form.cls));
      if (clash) er.rollNo = `Roll no ${form.rollNo} is already used by ${clash.name} in class ${clash.cls}.`;
    }
    data.feeCols.forEach(c => { if (num(fees[c.id]) < 0) er["fee_" + c.id] = "The fee cannot be negative."; });
    if (!editing && hasVal(adm.amount) && !(num(adm.amount) > 0)) er.adm = "Enter the admission fee, or leave blank.";
    return er;
  }

  async function submit(e) {
    e.preventDefault();
    const er = validate(); setErrors(er); setErr(""); setMsg("");
    if (Object.keys(er).length) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setBusy(true);
    try {
      const latest = editing ? await getDoc("student", id) : null;
      if (editing && !latest) throw new Error("This student was deleted by someone else while you were editing.");
      let next = { ...(latest || newStudent()) };
      const wasActive = isActive(next), changedCls = editing && key(next.cls) !== key(form.cls);
      TEXT_FIELDS.forEach(k => { next[k] = String(form[k] ?? "").trim(); });
      next.status = form.status;
      if (form.status === "left" && !next.leftDate) next.leftDate = today();
      data.feeCols.forEach(c => { const v = String(fees[c.id] ?? "").trim(); if (String(next.fees?.[c.id] ?? "") !== v) next = setFee(next, c.id, v); });
      if (changedCls) { const st = data.structure[structKey(next.cls)]; if (st) data.feeCols.forEach(c => { if (hasVal(st[c.id]) && !hasVal(next.fees?.[c.id])) next = setFee(next, c.id, st[c.id]); }); }
      const out = [{ kind: "student", id: next.id, data: next }];
      if (photo !== data.photo) out.push(photo ? { kind: "photo", id: next.id, data: photo } : { kind: "photo", id: next.id, deleted: true });
      let admNote = "";
      if (!editing && num(adm.amount) > 0) {
        const amt = num(adm.amount), inst = +adm.inst;
        if (inst > 1) {   // split over several months as an instalment plan
          const p = { id: uid(), studentId: next.id, name: "Admission Fee", total: amt, count: inst, billed: [] };
          out.push({ kind: "plan", id: p.id, data: p });
        } else {
          let col = admCol;
          if (!col) {   // the original adds a one-time "Admission Fee" item the first time
            col = { id: uid(), name: "Admission Fee" };
            await updateCfg("feeCols", cur => [...(cur || []), col], []);
            await updateCfg("calendar", cur => ({ ...(cur || {}), [col.id]: { mode: "once", months: [] } }), {});
          }
          next = setFee(next, col.id, String(amt)); out[0].data = next;
        }
        admNote = `, admission fee ${money(amt)}${inst > 1 ? ` in ${inst} instalments` : ""}`;
      }
      await saveDocs(out);
      if (!editing) await logAction("New admission", `${next.name} s/o, d/o ${next.father}, Class ${next.cls}${admNote}`);
      else if (wasActive && !isActive(next)) await logAction("Student left school", `${next.name} (${next.cls}), ${next.leftReason || "no reason given"}`);
      else if (!wasActive && isActive(next)) await logAction("Student re-admitted", next.name);
      else await logAction("Profile updated", next.name);
      nav("/students", { replace: true });
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }

  async function pickPhoto(e) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    try { setPhoto(await readImage(f, 360, "image/jpeg")); } catch (e2) { setErr(e2.message); }
  }
  async function addPlan(e) {
    e.preventDefault();
    if (!plan.name.trim() || !(num(plan.total) > 0)) { setErr("Enter the fee name and the total amount."); return; }
    try {
      const p = { id: uid(), studentId: me.id, name: plan.name.trim(), total: num(plan.total), count: +plan.count, billed: [] };
      await saveDoc("plan", p.id, p);
      await logAction("Instalment plan added", `${me.name}: ${p.name} ${money(p.total)} in ${p.count} months`);
      setPlan({ name: "", total: "", count: "3" }); await reload(); setMsg("Plan added. The first instalment goes on the next challan.");
    } catch (e2) { setErr(e2.message); }
  }
  async function removePlan(p) {
    if (!window.confirm(`Remove the instalment plan for ${p.name}?`)) return;
    try { await saveDocs([{ kind: "plan", id: p.id, deleted: true }]); await logAction("Instalment plan removed", `${me.name}: ${p.name}`); await reload(); } catch (e2) { setErr(e2.message); }
  }
  async function remove() {
    if (!window.confirm(`Delete ${me.name} completely?\n\nTip: to keep their record (for certificates and fee history), choose 'Left school' as the status instead.`)) return;
    try {
      await saveDocs([{ kind: "student", id: me.id, deleted: true }, { kind: "photo", id: me.id, deleted: true }, ...plans.map(p => ({ kind: "plan", id: p.id, deleted: true }))]);
      await logAction("Student deleted", `${me.name} (${me.cls})`); nav("/students", { replace: true });
    } catch (e2) { setErr(e2.message); }
  }
  const lastMonth = (recs.slice().sort((a, b) => (b.created || 0) - (a.created || 0))[0] || {}).month || "";
  const inp = (k, label, props = {}, hint) => <Field label={label} error={errors[k]} hint={hint}><input value={form[k]} onChange={set(k)} {...props} /></Field>;

  return (
    <>
      {doc}
      <div className="prof-head">
        <label className="photo-box" title={photo ? "Click to change the photo" : "Click to add a photo"}>{photo ? <img src={photo} alt="Student" /> : "Add photo"}<input type="file" accept="image/*" hidden onChange={pickPhoto} /></label>
        <div className="grow">
          <h1>{editing ? (me.name || "Student") : "New admission"}</h1>
          <p className="muted">{editing ? <>Class {[me.cls, me.section].filter(hasVal).join("-")}{hasVal(me.rollNo) && <> · Roll / GR {me.rollNo}</>}{me.admDate && <> · admitted {fmtDate(me.admDate)}</>} {!isActive(me) && <span className="pill unpaid">Left school</span>}</> : "Fill in the student's details. Fees are set from the fee structure of the class."}</p>
          {photo && <button type="button" className="linkbtn small" onClick={() => setPhoto("")}>Remove photo</button>}
        </div>
      </div>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      {Object.values(errors).some(Boolean) && <Alert>Please fix the highlighted fields.</Alert>}

      {editing && (
        <div className="two">
          <div className="card"><h2>Fees</h2>
            {!pinOk ? <p className="muted">Finance is locked.</p> : <div className="strip">
              <div><span>{calc.curMonth}</span><b>{money(calc.rowTotal(me))}</b></div><div><span>Paid so far</span><b>{money(paid)}</b></div>
              <div><span>Currently due</span><b className={due > 0 ? "warn" : ""}>{money(due)}</b></div>{credit > 0 && <div><span>Advance</span><b>{money(credit)}</b></div>}
            </div>}
          </div>
          <div className="card"><h2>Attendance this session</h2>
            {att.days ? <div className="strip"><div><span>Present</span><b>{att.P}</b></div><div><span>Absent</span><b>{att.A}</b></div><div><span>Leave</span><b>{att.L}</b></div><div><span>Attendance</span><b>{att.pct}%</b></div></div> : <p className="muted">No attendance marked yet.</p>}
          </div>
        </div>
      )}

      <form className="card mt" onSubmit={submit} noValidate>
        <h2>Student details</h2>
        <div className="form-grid">
          {inp("name", "Student name *", { autoFocus: !editing })}
          {inp("father", "Father name *")}
          <Field label="Class *" error={errors.cls}><input value={form.cls} onChange={set("cls")} list="class-list" placeholder="e.g. 5 or Nursery" /><datalist id="class-list">{classes.map(c => <option key={c} value={c} />)}</datalist></Field>
          {inp("section", "Section")}
          {inp("rollNo", "Roll / GR no")}
          {inp("phone", "Parent phone", { type: "tel", inputMode: "tel", placeholder: "03001234567" })}
          <Field label="Gender"><select value={form.gender} onChange={set("gender")}><option value="">-</option><option>Male</option><option>Female</option></select></Field>
          {inp("dob", "Date of birth", { type: "date", max: today() })}
          {inp("bform", "B-Form / CNIC")}
          {inp("admDate", "Admission date", { type: "date" })}
          {inp("admClass", "Admitted in class")}
          {inp("prevSchool", "Previous school")}
          {inp("fatherCnic", "Father CNIC")}
          {inp("blood", "Blood group")}
          {inp("challanNo", "Challan no", {}, "Leave blank to number it automatically when challans are printed.")}
          <Field label="Concession" hint="A concession name, a percentage like 25%, or an amount."><input value={form.concession} onChange={set("concession")} list="conc-list" /><datalist id="conc-list">{data.concessions.map(c => <option key={c.name} value={c.name} />)}</datalist></Field>
          <Field label="Status"><select value={form.status} onChange={set("status")}><option value="">Studying</option><option value="left">Left school</option></select></Field>
          {form.status === "left" && <>{inp("leftDate", "Leaving date", { type: "date" })}{inp("leftReason", "Reason for leaving")}</>}
          {inp("conduct", "Conduct")}
          <Field label="Address" wide><input value={form.address} onChange={set("address")} /></Field>
        </div>
        {data.feeCols.length > 0 && <>
          <h2 className="mt">Monthly fees</h2>
          <p className="muted small">Leave a fee blank if it does not apply to this student.</p>
          <div className="form-grid">{data.feeCols.filter(c => editing || c !== admCol).map(c => (
            <Field key={c.id} label={c.name} error={errors["fee_" + c.id]}><input inputMode="decimal" value={fees[c.id]} onChange={e => { setFees(f => ({ ...f, [c.id]: e.target.value })); setErrors(x => ({ ...x, ["fee_" + c.id]: "" })); }} /></Field>
          ))}</div>
        </>}
        {!editing && <>
          <h2 className="mt">Admission fee</h2>
          <div className="form-grid">
            <Field label="Admission fee" error={errors.adm} hint="Leave blank if none."><input inputMode="decimal" value={adm.amount} onChange={e => { setAdm(a => ({ ...a, amount: e.target.value })); setErrors(x => ({ ...x, adm: "" })); }} /></Field>
            <Field label="Pay it in"><select value={adm.inst} onChange={e => setAdm(a => ({ ...a, inst: e.target.value }))}><option value="1">One go (next challan)</option>{[2, 3, 4, 6, 12].map(n => <option key={n} value={n}>{n} monthly instalments</option>)}</select></Field>
          </div>
        </>}
        <div className="row end mt">
          {editing && <button type="button" className="btn danger" onClick={remove}>Delete student</button>}
          <span className="grow" />
          <Link className="btn" to="/students">Cancel</Link>
          <button className="btn primary" disabled={busy}>{busy ? "Saving..." : editing ? "Save" : "Admit student"}</button>
        </div>
      </form>

      {editing && <>
        <div className="card">
          <h2>Instalment plans</h2>
          {!plans.length ? <p className="muted">No instalment plans. Use this to split a big fee (e.g. admission fee) over several months.</p> : (
            <table className="list compact"><tbody>{plans.map(p => (
              <tr key={p.id}><td><b>{p.name}</b></td><td>{money(num(p.total))} in {p.count} instalments</td><td className="muted">{(p.billed || []).length ? "Charged: " + p.billed.join(", ") : "Not charged yet"}</td>
                <td className="r"><button className="x-del" aria-label={"Remove plan " + p.name} onClick={() => removePlan(p)}>×</button></td></tr>
            ))}</tbody></table>
          )}
          <form className="toolbar mt" onSubmit={addPlan}>
            <input placeholder="Fee name, e.g. Books" value={plan.name} onChange={e => setPlan(p => ({ ...p, name: e.target.value }))} aria-label="Plan fee name" />
            <input placeholder="Total amount" inputMode="decimal" value={plan.total} onChange={e => setPlan(p => ({ ...p, total: e.target.value }))} aria-label="Plan total" />
            <select value={plan.count} onChange={e => setPlan(p => ({ ...p, count: e.target.value }))} aria-label="Instalments">{[2, 3, 4, 5, 6, 8, 10, 12].map(n => <option key={n} value={n}>{n} months</option>)}</select>
            <button className="btn">+ Add plan</button>
          </form>
        </div>
        <div className="card">
          <h2>Certificates and documents</h2>
          <div className="toolbar">
            <button className="btn" onClick={() => setModal("slc")}>Leaving certificate</button>
            <button className="btn" onClick={() => setModal("char")}>Character certificate</button>
            <button className="btn" onClick={() => setModal("clear")}>Fee clearance</button>
            <button className="btn" onClick={() => setModal("bona")}>Bonafide certificate</button>
            <button className="btn" onClick={() => printDoc(<IdCardsDoc S={S} logo={data.logo} people={[me]} type="student" photos={new Map(photo ? [[me.id, photo]] : [])} />, "portrait")}>ID card</button>
            <button className="btn" disabled={!recs.length || !pinOk} title={!recs.length ? "No challans recorded for this student yet." : undefined} onClick={() => setModal("stmt")}>Fee statement</button>
          </div>
          {data.certs.length > 0 && <p className="muted small">Issued: {data.certs.map(c => `${c.title} No. ${c.no} (${fmtDate(c.date)})`).join(" · ")}</p>}
        </div>
      </>}

      {modal && CERT_TITLES[modal] && <CertModal type={modal} student={me} dues={due} lastMonth={lastMonth} money={money} S={S} logo={data.logo} photo={photo}
        onClose={() => setModal(null)} onPrint={el => printDoc(el, "portrait")} onDone={async m => { setModal(null); await reload(); setMsg(m); }} />}
      {modal === "stmt" && <StatementModal k={skey(me)} data={{ ...data, students: data.all }} onClose={() => setModal(null)} printDoc={printDoc} />}
    </>
  );
}
