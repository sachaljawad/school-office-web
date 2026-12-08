import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { getDoc, listDocs, logAction, saveDoc } from "../lib/docs.js";
import { classesOf, hasVal, isActive, isISODate, isPhone, key, newStudent, num, today } from "../lib/school.js";
import { Alert, ErrorBox, Field, Loading, useAsync } from "../components/ui.jsx";

const TEXT_FIELDS = ["name", "father", "cls", "section", "rollNo", "phone", "gender", "dob", "admDate", "address", "challanNo", "concession"];

async function loadForm(id) {
  const [all, cfgFees, student] = await Promise.all([
    listDocs("student"),
    getDoc("cfg", "feeCols"),
    id ? getDoc("student", id) : Promise.resolve(null)
  ]);
  if (id && !student) { const e = new Error("This student was not found. They may have been deleted."); e.notFound = true; throw e; }
  return { all, feeCols: Array.isArray(cfgFees) ? cfgFees : [], student };
}

export default function StudentForm() {
  const { id } = useParams();
  const editing = !!id;
  const nav = useNavigate();
  const { data, error, loading, reload } = useAsync(() => loadForm(id), [id]);
  const [form, setForm] = useState(null);
  const [fees, setFees] = useState({});
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    const s = data.student || { ...newStudent(), admDate: today() };
    const f = {}; TEXT_FIELDS.forEach(k => f[k] = s[k] ?? "");
    f.status = s.status === "left" ? "left" : "";
    setForm(f);
    setFees(Object.fromEntries(data.feeCols.map(c => [c.id, s.fees?.[c.id] ?? ""])));
  }, [data]);

  if (loading && !data) return <Loading text="Loading..." />;
  if (error) return <><ErrorBox error={error} onRetry={error.notFound ? null : reload} /><Link className="btn" to="/students">Back to students</Link></>;
  if (!form) return <Loading />;

  const set = k => e => { setForm(f => ({ ...f, [k]: e.target.value })); setErrors(x => ({ ...x, [k]: "" })); };

  function validate() {
    const er = {};
    if (form.name.trim().length < 2) er.name = "Please enter the student's name.";
    if (form.father.trim().length < 2) er.father = "Please enter the father's name.";
    if (!form.cls.trim()) er.cls = "Please enter the class.";
    if (hasVal(form.phone) && !isPhone(form.phone)) er.phone = "Enter a phone number with 10 to 13 digits, e.g. 03001234567.";
    if (hasVal(form.dob) && (!isISODate(form.dob) || form.dob > today())) er.dob = "The date of birth cannot be in the future.";
    if (hasVal(form.admDate) && !isISODate(form.admDate)) er.admDate = "Please choose a valid date.";
    if (hasVal(form.rollNo)) {
      const clash = data.all.find(s => s.id !== id && isActive(s) && key(s.rollNo) === key(form.rollNo) && key(s.cls) === key(form.cls));
      if (clash) er.rollNo = `Roll no ${form.rollNo} is already used by ${clash.name} in class ${clash.cls}.`;
    }
    for (const c of data.feeCols) {
      if (num(fees[c.id]) < 0) er["fee_" + c.id] = "The fee cannot be negative.";
    }
    return er;
  }

  async function submit(e) {
    e.preventDefault();
    const er = validate(); setErrors(er); setErr("");
    if (Object.keys(er).length) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setBusy(true);
    try {
      // start from the newest saved copy, so details changed elsewhere (e.g. in the original app) are kept
      const latest = editing ? (await getDoc("student", id)) : null;
      if (editing && !latest) throw new Error("This student was deleted by someone else while you were editing.");
      const base = latest || { ...newStudent() };
      const next = { ...base };
      TEXT_FIELDS.forEach(k => { next[k] = String(form[k] ?? "").trim(); });
      next.status = form.status;
      if (form.status === "left" && base.status !== "left") next.leftDate = today();
      next.fees = { ...(base.fees || {}) };
      data.feeCols.forEach(c => { next.fees[c.id] = String(fees[c.id] ?? "").trim(); });
      await saveDoc("student", next.id, next);
      await logAction(editing ? "Student edited" : "New admission", `${next.name} (Class ${next.cls})`);
      nav("/students", { replace: true });
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }

  const classes = classesOf(data.all);
  return (
    <>
      <div className="page-head"><div><h1>{editing ? "Edit student" : "New admission"}</h1>{editing && <p className="muted">{data.student.name}</p>}</div></div>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      {Object.keys(errors).some(k => errors[k]) && <Alert>Please fix the highlighted fields.</Alert>}
      <form className="card" onSubmit={submit} noValidate>
        <h2>Student details</h2>
        <div className="form-grid">
          <Field label="Student name *" error={errors.name}><input value={form.name} onChange={set("name")} autoFocus={!editing} /></Field>
          <Field label="Father name *" error={errors.father}><input value={form.father} onChange={set("father")} /></Field>
          <Field label="Class *" error={errors.cls}>
            <input value={form.cls} onChange={set("cls")} list="class-list" placeholder="e.g. 5 or Nursery" />
            <datalist id="class-list">{classes.map(c => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Section"><input value={form.section} onChange={set("section")} /></Field>
          <Field label="Roll / GR no" error={errors.rollNo}><input value={form.rollNo} onChange={set("rollNo")} /></Field>
          <Field label="Parent phone" error={errors.phone}><input type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} placeholder="03001234567" /></Field>
          <Field label="Gender">
            <select value={form.gender} onChange={set("gender")}><option value="">-</option><option>Male</option><option>Female</option></select>
          </Field>
          <Field label="Date of birth" error={errors.dob}><input type="date" value={form.dob} max={today()} onChange={set("dob")} /></Field>
          <Field label="Admission date" error={errors.admDate}><input type="date" value={form.admDate} onChange={set("admDate")} /></Field>
          <Field label="Challan no" hint="Leave blank to number it automatically when challans are printed."><input value={form.challanNo} onChange={set("challanNo")} /></Field>
          <Field label="Concession" hint="A concession name, a percentage like 25%, or an amount."><input value={form.concession} onChange={set("concession")} /></Field>
          <Field label="Status">
            <select value={form.status} onChange={set("status")}><option value="">Studying</option><option value="left">Left school</option></select>
          </Field>
          <Field label="Address" wide><input value={form.address} onChange={set("address")} /></Field>
        </div>

        {data.feeCols.length > 0 && <>
          <h2 className="mt">Monthly fees</h2>
          <p className="muted small">Leave a fee blank if it does not apply to this student.</p>
          <div className="form-grid">
            {data.feeCols.map(c => (
              <Field key={c.id} label={c.name} error={errors["fee_" + c.id]}>
                <input inputMode="decimal" value={fees[c.id]} onChange={e => { setFees(f => ({ ...f, [c.id]: e.target.value })); setErrors(x => ({ ...x, ["fee_" + c.id]: "" })); }} />
              </Field>
            ))}
          </div>
        </>}

        <div className="row end mt">
          <Link className="btn" to="/students">Cancel</Link>
          <button className="btn primary" disabled={busy}>{busy ? "Saving..." : editing ? "Save changes" : "Add student"}</button>
        </div>
      </form>
    </>
  );
}
