import { useEffect, useMemo, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { getDoc, listDocs, listDocsByPrefix, logAction, saveDoc, saveDocs } from "../lib/docs.js";
import { loadSchool, loadStudents } from "../lib/cfg.js";
import { classesOf, fillTpl, fmtDate, hasVal, isActive, rollSort, shiftDay, today, ymLong, ymOf } from "../lib/school.js";
import { DocHead, printedOn, usePrintDoc } from "../components/Print.jsx";
import { SendListModal } from "../components/SendList.jsx";
import { Alert, ErrorBox, Loading, useAsync } from "../components/ui.jsx";

/* Saved exactly like the original app:
   att/<date>|<class>  = { date, cls, holiday, marks: { studentId: P|A|L|T } }
   satt/<date>         = { date, holiday, marks: { staffId: P|A|H|L|T } }          */
const NAMES = { P: "Present", A: "Absent", L: "Leave", T: "Late", H: "Half day" };
const STU_CODES = ["P", "A", "L", "T"], STAFF_CODES = ["P", "A", "H", "L", "T"];

async function loadAll() {
  const [school, students, staff] = await Promise.all([loadSchool(), loadStudents(), listDocs("staff")]);
  staff.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  return { ...school, students, staff };
}

export default function Attendance() {
  const { tab = "students" } = useParams();
  const { data, error, loading, reload } = useAsync(loadAll, []);
  if (loading && !data) return <Loading text="Loading..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <>
      <div className="page-head"><div><h1>Attendance</h1><p className="muted">Mark students and staff day by day.</p></div></div>
      <div className="subtabs">
        <NavLink end to="/attendance" className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>Students</NavLink>
        <NavLink to="/attendance/staff" className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>Staff</NavLink>
        <NavLink to="/attendance/register" className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>Monthly Register</NavLink>
      </div>
      {tab === "staff" ? <Marker key="staff" data={data} staffMode /> : tab === "register" ? <Register data={data} /> : <Marker key="stu" data={data} />}
    </>
  );
}

/* ================================================================
   Marking one day (students of one class, or all staff)
   ================================================================ */
function Marker({ data, staffMode }) {
  const S = data.settings;
  const active = useMemo(() => data.students.filter(isActive), [data.students]);
  const classes = useMemo(() => classesOf(active), [active]);
  const [date, setDate] = useState(today());
  const [cls, setCls] = useState(classes[0] || "");
  const kind = staffMode ? "satt" : "att";
  const docId = staffMode ? date : date + "|" + cls;
  const codes = staffMode ? STAFF_CODES : STU_CODES;

  const day = useAsync(() => (staffMode || cls) ? getDoc(kind, docId) : Promise.resolve(null), [kind, docId]);
  const [marks, setMarks] = useState({});
  const [holiday, setHoliday] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [send, setSend] = useState(null);

  useEffect(() => { if (day.loading) return; setMarks({ ...(day.data?.marks || {}) }); setHoliday(!!day.data?.holiday); setDirty(false); }, [day.data, day.loading]);
  useEffect(() => {
    if (!dirty) return;
    const warn = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  // arrow keys move between days, like the original
  useEffect(() => {
    const k = e => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || document.querySelector(".modal-bg")) return;
      if (e.key === "ArrowLeft") changeDate(shiftDay(date, -1));
      if (e.key === "ArrowRight" && date < today()) changeDate(shiftDay(date, 1));
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  });

  const list = useMemo(() => staffMode
    ? data.staff.filter(s => s.active !== false).map(s => ({ id: s.id, name: s.name, sub: s.desig || "", left: "" }))
    : active.filter(s => String(s.cls).trim() === cls).sort(rollSort).map(s => ({ id: s.id, name: s.name, sub: s.father, left: s.rollNo })), [staffMode, data.staff, active, cls]);
  const counts = useMemo(() => { const c = { P: 0, A: 0, L: 0, T: 0, H: 0 }; list.forEach(p => { const v = marks[p.id]; if (v in c) c[v]++; }); return c; }, [list, marks]);
  const unmarked = list.filter(p => !marks[p.id]).length;

  const okToLeave = () => !dirty || window.confirm("You have not saved this attendance. Leave without saving?");
  function changeDate(d) { if (d && okToLeave()) { setDate(d); setMsg(""); } }
  const mark = (id, v) => { setMarks(m => ({ ...m, [id]: v })); setDirty(true); setMsg(""); };
  const fill = all => { setMarks(m => { const n = { ...m }; list.forEach(p => { if (all || !n[p.id]) n[p.id] = "P"; }); return n; }); setDirty(true); };

  async function save() {
    if (date > today()) { setErr("You cannot mark attendance for a future date."); return; }
    if (unmarked) { setErr(`${unmarked} ${staffMode ? "staff member(s)" : "student(s)"} are not marked yet. Mark them, or press "Mark the rest present".`); return; }
    setBusy(true); setErr("");
    try {
      const latest = (await getDoc(kind, docId)) || {};
      const m = { ...(latest.marks || {}) }; list.forEach(p => { m[p.id] = marks[p.id]; });
      await saveDoc(kind, docId, staffMode ? { ...latest, date, holiday: false, marks: m } : { ...latest, date, cls, holiday: false, marks: m });
      if (counts.A) await logAction("Attendance marked", `${staffMode ? "Staff" : "Class " + cls}, ${fmtDate(date)}: ${counts.A} absent`);
      setDirty(false); setHoliday(false);
      setMsg(`Attendance saved for ${staffMode ? "staff" : "class " + cls} on ${fmtDate(date)}.`);
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  /* holiday for every class on this day (same as the original) */
  async function markHoliday() {
    if (!window.confirm(`Mark ${fmtDate(date)} as a holiday for ALL classes?`)) return;
    setBusy(true); setErr("");
    try {
      const existing = await listDocsByPrefix("att", date + "|");
      const byCls = new Map(existing.map(d => [d.cls, d]));
      await saveDocs(classes.map(c => ({ kind: "att", id: date + "|" + c, data: { ...(byCls.get(c) || { date, cls: c, marks: {} }), date, cls: c, holiday: true } })));
      await logAction("Holiday marked", fmtDate(date));
      setHoliday(true); setDirty(false); setMsg(`${fmtDate(date)} marked as a holiday for all classes.`);
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  async function absentees() {
    setErr("");
    try {
      const docs = (await listDocsByPrefix("att", date + "|")).filter(d => !d.holiday);
      const items = [];
      docs.forEach(d => Object.entries(d.marks || {}).forEach(([id, v]) => {
        const r = data.students.find(s => s.id === id); if (v !== "A" || !r) return;
        items.push({ key: "abs" + date + id, name: r.name, sub: `${r.father} · Class ${r.cls}`, phone: r.phone,
          msg: fillTpl(S.waAbsent, { father: r.father, name: r.name, class: [r.cls, r.section].filter(hasVal).join("-"), date: fmtDate(date), school: S.schoolName }) });
      }));
      if (!items.length) { setErr(`Nobody is marked absent on ${fmtDate(date)}${dirty ? " (save the attendance first)" : ""}.`); return; }
      setSend({ title: "Absent students, " + fmtDate(date), info: `${items.length} student(s) absent in all classes.`, items });
    } catch (e) { setErr(e.message); }
  }

  const dayName = new Date(date + "T00:00:00").toLocaleDateString(undefined, { weekday: "long" });
  const empty = staffMode ? "Add staff in Payroll > Staff first." : (classes.length ? "No students in this class." : "No students yet.");
  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <div className="card">
        <div className="toolbar">
          <div className="day-nav">
            <button className="btn" onClick={() => changeDate(shiftDay(date, -1))} aria-label="Previous day">←</button>
            <input type="date" value={date} max={today()} onChange={e => changeDate(e.target.value)} aria-label="Date" />
            <button className="btn" onClick={() => changeDate(shiftDay(date, 1))} disabled={date >= today()} aria-label="Next day">→</button>
            <button className="btn" onClick={() => changeDate(today())}>Today</button>
          </div>
          {!staffMode && <select value={cls} onChange={e => { if (okToLeave()) { setCls(e.target.value); setMsg(""); } }} aria-label="Class">
            {!classes.length && <option value="">No classes</option>}{classes.map(c => <option key={c} value={c}>Class {c}</option>)}
          </select>}
          <span className="grow" />
          <button className="btn" onClick={() => fill(true)} disabled={!list.length || holiday}>Everyone present</button>
          {!staffMode && <button className="btn" disabled={busy || !classes.length} onClick={markHoliday}>Mark as holiday</button>}
          {!staffMode && <button className="btn wa-btn" onClick={absentees}>WhatsApp absent students</button>}
        </div>
        <ErrorBox error={day.error} onRetry={day.reload} />
        {day.loading ? <Loading /> : !list.length ? <p className="empty">{empty}</p> : holiday ? (
          <div className="note">This day is marked as a holiday{staffMode ? "" : " for class " + cls}. <button className="btn sm" onClick={() => { setHoliday(false); setDirty(true); }}>Undo holiday</button></div>
        ) : (
          <>
            <div className="strip">
              <div><span>{dayName}</span><b>{fmtDate(date)}</b></div>
              <div><span>{staffMode ? "Staff" : "Students"}</span><b>{list.length}</b></div>
              <div><span>Present</span><b>{counts.P + counts.T}</b></div>
              <div><span>Absent</span><b className={counts.A ? "warn" : ""}>{counts.A}</b></div>
              {staffMode && <div><span>Half day</span><b>{counts.H}</b></div>}
              <div><span>Leave</span><b>{counts.L}</b></div>
              <div><span>Not marked</span><b>{unmarked}</b></div>
            </div>
            <div className="att-list">
              {list.map(p => (
                <div className="att-row" key={p.id}>
                  <span className="muted">{p.left}</span>
                  <span className="nm"><b>{p.name}</b> <span className="muted">{p.sub}</span></span>
                  <div className="seg" role="group" aria-label={"Attendance for " + p.name}>
                    {codes.map(c => <button key={c} type="button" title={NAMES[c]} aria-pressed={marks[p.id] === c} className={marks[p.id] === c ? "on " + c : ""} onClick={() => mark(p.id, c)}>{c}</button>)}
                  </div>
                </div>
              ))}
            </div>
            <div className="row end mt">
              {unmarked > 0 && <button className="btn" onClick={() => fill(false)}>Mark the rest present</button>}
              <button className="btn primary" onClick={save} disabled={busy || (!dirty && !!day.data)}>{busy ? "Saving..." : (!dirty && day.data) ? "Saved" : "Save attendance"}</button>
            </div>
          </>
        )}
        <p className="muted small">{staffMode ? "P present, A absent (salary is deducted), H half day, L paid leave, T late. Use \"Deductions from attendance\" on the salary sheet to apply absences." : "P present, A absent, L leave, T late. Use the arrow keys to move between days."}</p>
      </div>
      {send && <SendListModal {...send} onClose={() => setSend(null)} />}
    </>
  );
}

/* ================================================================
   Monthly register (a class, or staff)
   ================================================================ */
function Register({ data }) {
  const active = useMemo(() => data.students.filter(isActive), [data.students]);
  const classes = useMemo(() => classesOf(active), [active]);
  const [ym, setYm] = useState(ymOf(today()));
  const [who, setWho] = useState(classes[0] || "__staff");
  const [doc, printDoc] = usePrintDoc();
  const staff = who === "__staff";
  const docs = useAsync(() => listDocsByPrefix(staff ? "satt" : "att", ym + "-"), [ym, staff]);
  const [y, m] = ym.split("-").map(Number), n = new Date(y, m, 0).getDate();
  const days = Array.from({ length: n }, (_, i) => ym + "-" + String(i + 1).padStart(2, "0"));
  const people = staff ? data.staff.filter(s => s.active !== false).map(s => ({ id: s.id, name: s.name, sub: s.desig }))
    : active.filter(r => String(r.cls).trim() === who).sort(rollSort).map(r => ({ id: r.id, name: r.name, sub: r.rollNo }));
  const byDay = new Map((docs.data || []).filter(d => staff || d.cls === who).map(d => [d.date, d]));

  const Table = ({ forPrint }) => (
    <table className={forPrint ? "dt reg-p" : "reg"}>
      <thead><tr><th style={{ textAlign: "left" }}>Name</th>{days.map(d => <th key={d}>{+d.slice(8)}</th>)}<th>P</th><th>A</th><th>L</th><th>%</th></tr></thead>
      <tbody>{people.map(p => {
        const c = { P: 0, A: 0, L: 0, T: 0, H: 0 };
        const cells = days.map(d => {
          const dd = byDay.get(d);
          if (dd?.holiday) return <td key={d} className="hol">-</td>;
          const v = dd?.marks?.[p.id]; if (v) c[v]++;
          return <td key={d} className={v || ""}>{v === "P" ? (forPrint ? "P" : "·") : v || ""}</td>;
        });
        const tot = c.P + c.A + c.L + c.T + c.H, pres = c.P + c.T + c.H * 0.5;
        return <tr key={p.id}><td className="nm">{p.name}{p.sub ? <span className="muted"> {p.sub}</span> : null}</td>{cells}<td>{pres}</td><td>{c.A + c.H * 0.5}</td><td>{c.L}</td><td>{tot ? Math.round(pres / tot * 100) : ""}</td></tr>;
      })}</tbody>
    </table>
  );
  const print = () => printDoc(<>
    <DocHead settings={data.settings} logo={data.logo} title="ATTENDANCE REGISTER" sub={(staff ? "Staff" : "Class " + who) + " · " + ymLong(ym)} />
    <Table forPrint />
    <p className="muted">P present, A absent, L leave, T late, H half day, - holiday. {printedOn()}</p>
    <div className="sig"><div>Class Teacher</div><div>Principal</div></div>
  </>, "landscape");
  return (
    <div className="card">
      {doc}
      <div className="toolbar">
        <input type="month" value={ym} onChange={e => e.target.value && setYm(e.target.value)} aria-label="Month" />
        <select value={who} onChange={e => setWho(e.target.value)} aria-label="Class or staff">{classes.map(c => <option key={c} value={c}>Class {c}</option>)}<option value="__staff">Staff</option></select>
        <span className="grow" />
        <button className="btn primary" disabled={!people.length} onClick={print}>Print register</button>
      </div>
      <ErrorBox error={docs.error} onRetry={docs.reload} />
      {docs.loading && !docs.data ? <Loading /> : !people.length ? <p className="empty">Nobody to show.</p> : <div className="grid-wrap" style={{ maxHeight: "calc(100vh - 300px)" }}><Table /></div>}
    </div>
  );
}
