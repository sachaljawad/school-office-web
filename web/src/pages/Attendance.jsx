import { useEffect, useMemo, useState } from "react";
import { getDoc, listDocs, logAction, saveDoc } from "../lib/docs.js";
import { classesOf, fmtDate, isActive, rollSort, shiftDay, today } from "../lib/school.js";
import { Alert, ErrorBox, Loading, useAsync } from "../components/ui.jsx";

const CODES = [["P", "Present"], ["A", "Absent"], ["L", "Leave"], ["T", "Late"]];
/* attendance is saved per day and class: id "2026-12-08|5" (same as the original app) */
const docId = (date, cls) => date + "|" + cls;

export default function Attendance() {
  const students = useAsync(() => listDocs("student"), []);
  const active = useMemo(() => (students.data || []).filter(isActive), [students.data]);
  const classes = useMemo(() => classesOf(active), [active]);
  const [date, setDate] = useState(today());
  const [cls, setCls] = useState("");
  useEffect(() => { if (!cls && classes.length) setCls(classes[0]); }, [classes, cls]);

  const day = useAsync(() => cls ? getDoc("att", docId(date, cls)) : Promise.resolve(null), [date, cls]);
  const [marks, setMarks] = useState({});
  const [holiday, setHoliday] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (day.loading) return;
    setMarks({ ...(day.data?.marks || {}) });
    setHoliday(!!day.data?.holiday);
    setDirty(false);
  }, [day.data, day.loading]);

  useEffect(() => {
    if (!dirty) return;
    const warn = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const list = useMemo(() => active.filter(s => String(s.cls).trim() === cls).sort(rollSort), [active, cls]);
  const counts = useMemo(() => {
    const c = { P: 0, A: 0, L: 0, T: 0 };
    list.forEach(s => { const v = marks[s.id]; if (v in c) c[v]++; });
    return c;
  }, [list, marks]);
  const unmarked = list.filter(s => !marks[s.id]).length;

  const okToLeave = () => !dirty || window.confirm("You have not saved this attendance. Leave without saving?");
  const changeDate = d => { if (d && okToLeave()) { setDate(d); setMsg(""); } };
  const changeClass = c => { if (okToLeave()) { setCls(c); setMsg(""); } };
  const mark = (id, v) => { setMarks(m => ({ ...m, [id]: v })); setDirty(true); setMsg(""); };
  const markRest = () => { setMarks(m => { const n = { ...m }; list.forEach(s => { if (!n[s.id]) n[s.id] = "P"; }); return n; }); setDirty(true); };
  const allPresent = () => { setMarks(m => { const n = { ...m }; list.forEach(s => { n[s.id] = "P"; }); return n; }); setDirty(true); };

  async function save() {
    if (date > today()) { setErr("You cannot mark attendance for a future date."); return; }
    if (unmarked) { setErr(`${unmarked} student(s) are not marked yet. Mark them, or press "Mark the rest present".`); return; }
    setBusy(true); setErr("");
    try {
      const latest = (await getDoc("att", docId(date, cls))) || {};
      const marksNow = { ...(latest.marks || {}) };
      list.forEach(s => { marksNow[s.id] = marks[s.id]; });
      await saveDoc("att", docId(date, cls), { ...latest, date, cls, holiday: false, marks: marksNow });
      if (counts.A) await logAction("Attendance marked", `Class ${cls}, ${fmtDate(date)}: ${counts.A} absent`);
      setDirty(false); setHoliday(false);
      setMsg(`Attendance saved for class ${cls} on ${fmtDate(date)}.`);
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  if (students.loading && !students.data) return <Loading text="Loading students..." />;
  if (students.error) return <ErrorBox error={students.error} onRetry={students.reload} />;

  const dayName = new Date(date + "T00:00:00").toLocaleDateString(undefined, { weekday: "long" });
  return (
    <>
      <div className="page-head"><div><h1>Attendance</h1><p className="muted">{dayName}, {fmtDate(date)}</p></div></div>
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
          <select value={cls} onChange={e => changeClass(e.target.value)} aria-label="Class">
            {classes.length === 0 && <option value="">No classes</option>}
            {classes.map(c => <option key={c} value={c}>Class {c}</option>)}
          </select>
          <span className="grow" />
          <button className="btn" onClick={allPresent} disabled={!list.length || holiday}>Everyone present</button>
        </div>

        <ErrorBox error={day.error} onRetry={day.reload} />
        {day.loading ? <Loading /> : !list.length ? <p className="empty">No students in this class.</p> : holiday ? (
          <div className="note">This day is marked as a holiday for class {cls}. <button className="btn sm" onClick={() => { setHoliday(false); setDirty(true); }}>Undo holiday</button></div>
        ) : (
          <>
            <div className="strip">
              <div><span>Students</span><b>{list.length}</b></div>
              <div><span>Present</span><b>{counts.P + counts.T}</b></div>
              <div><span>Absent</span><b className={counts.A ? "warn" : ""}>{counts.A}</b></div>
              <div><span>Leave</span><b>{counts.L}</b></div>
              <div><span>Not marked</span><b>{unmarked}</b></div>
            </div>
            <div className="att-list">
              {list.map(s => (
                <div className="att-row" key={s.id}>
                  <span className="muted">{s.rollNo}</span>
                  <span className="nm"><b>{s.name}</b> <span className="muted">{s.father}</span></span>
                  <div className="seg" role="group" aria-label={"Attendance for " + s.name}>
                    {CODES.map(([c, label]) => (
                      <button key={c} type="button" title={label} aria-pressed={marks[s.id] === c} className={marks[s.id] === c ? "on " + c : ""} onClick={() => mark(s.id, c)}>{c}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="row end mt">
              {unmarked > 0 && <button className="btn" onClick={markRest}>Mark the rest present</button>}
              <button className="btn primary" onClick={save} disabled={busy || (!dirty && !!day.data)}>{busy ? "Saving..." : (!dirty && day.data) ? "Saved" : "Save attendance"}</button>
            </div>
          </>
        )}
        <p className="muted small">P present, A absent, L leave, T late.</p>
      </div>
    </>
  );
}
