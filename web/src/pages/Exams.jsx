import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate, useParams } from "react-router-dom";
import { getDoc, getDocsByIds, listDocs, listDocsWithIds, logAction, saveDoc, saveDocs, updateSettings } from "../lib/docs.js";
import { loadSchool, loadStudents, updateCfg } from "../lib/cfg.js";
import { attStats, computeResults, gradeOf, ordinal, rowScore, subjectsFor } from "../lib/exams.js";
import { DEFAULT_GRADING, byClass, classesOf, fillTpl, fmt, fmtDate, hasVal, isActive, isISODate, key, num, rollSort, today, uid } from "../lib/school.js";
import { L } from "../lib/labels.jsx";
import { DocHead, printedOn, usePrintDoc } from "../components/Print.jsx";
import { SendListModal } from "../components/SendList.jsx";
import { Alert, ErrorBox, Field, Loading, useAsync } from "../components/ui.jsx";

const TABS = [["marks", "Marks Entry"], ["results", "Results & Cards"], ["list", "Exams"], ["subjects", "Subjects & Grades"]];

async function loadAll() {
  const [school, students, exams, marks] = await Promise.all([loadSchool(), loadStudents(), listDocs("exam"), listDocsWithIds("marks")]);
  exams.sort((a, b) => (b.created || 0) - (a.created || 0));
  return { ...school, students, exams, marks: Object.fromEntries(marks.map(m => [m.id, m.data])) };
}

export default function Exams() {
  const { tab = "marks" } = useParams();
  const { data, error, loading, reload } = useAsync(loadAll, []);
  if (loading && !data) return <Loading text="Loading exams..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <>
      <div className="page-head"><div><h1>Exams</h1><p className="muted">Marks, results, result cards and grades.</p></div></div>
      <div className="subtabs">{TABS.map(([t, l]) => <NavLink key={t} end to={t === "marks" ? "/exams" : "/exams/" + t} className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>{l}</NavLink>)}</div>
      <ErrorBox error={error} onRetry={reload} />
      {tab === "results" ? <Results data={data} reload={reload} /> : tab === "list" ? <ExamList data={data} reload={reload} /> : tab === "subjects" ? <Subjects data={data} reload={reload} /> : <Marks data={data} reload={reload} />}
    </>
  );
}

/* exam + class pickers shared by Marks Entry and Results (the choice is kept in the address, e.g. ?exam=..&cls=5) */
function usePick(data) {
  const loc = useLocation(), nav = useNavigate();
  const p = new URLSearchParams(loc.search);
  const classes = classesOf(data.students.filter(isActive));
  const examId = data.exams.some(x => x.id === p.get("exam")) ? p.get("exam") : (data.exams[0]?.id || "");
  const cls = classes.includes(p.get("cls")) ? p.get("cls") : (classes[0] || "");
  const set = (k, v) => { const n = new URLSearchParams(loc.search); n.set(k, v); nav(loc.pathname + "?" + n.toString(), { replace: true }); };
  const pickers = (
    <>
      <select value={examId} onChange={e => set("exam", e.target.value)} aria-label="Exam">{data.exams.length ? data.exams.map(x => <option key={x.id} value={x.id}>{x.name}</option>) : <option value="">No exams yet</option>}</select>
      <select value={cls} onChange={e => set("cls", e.target.value)} aria-label="Class">{classes.length ? classes.map(c => <option key={c} value={c}>Class {c}</option>) : <option value="">No classes</option>}</select>
    </>
  );
  return { examId, cls, pickers, exam: data.exams.find(x => x.id === examId) };
}

/* ================================================================
   Marks entry
   ================================================================ */
function Marks({ data }) {
  const { examId, cls, pickers } = usePick(data);
  const docId = examId + "|" + cls;
  const S = data.settings;
  const [doc, setDoc] = useState(null);
  const [state, setState] = useState("");
  const [err, setErr] = useState("");
  const pending = useRef({ cells: new Map(), totals: new Set() });
  const timer = useRef(null);
  const docRef = useRef(doc); docRef.current = doc;
  const list = useMemo(() => data.students.filter(isActive).filter(r => String(r.cls).trim() === cls).sort(rollSort), [data.students, cls]);

  useEffect(() => { setDoc(data.marks[docId] ? structuredClone(data.marks[docId]) : { examId, cls, subjects: subjectsFor(data.subjects, cls), marks: {}, remarks: {} }); setState(""); }, [data, docId, examId, cls]);

  /* save shortly after typing; only the cells changed here are written over the newest saved copy */
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const p = pending.current; if (!p.cells.size && !p.totals.size) return;
    const cells = new Map(p.cells), totals = new Set(p.totals); p.cells.clear(); p.totals.clear();
    const local = docRef.current; setState("Saving...");
    try {
      const latest = (await getDoc("marks", docId)) || { examId, cls, subjects: local.subjects.map(s => ({ ...s })), marks: {}, remarks: {} };
      const next = { ...latest, subjects: latest.subjects.map(s => ({ ...s })), marks: { ...(latest.marks || {}) }, remarks: { ...(latest.remarks || {}) } };
      totals.forEach(i => { if (next.subjects[i] && local.subjects[i]) next.subjects[i].total = local.subjects[i].total; });
      cells.forEach((subs, id) => { const m = { ...(next.marks[id] || {}) }; subs.forEach(sn => { const v = local.marks[id]?.[sn]; if (v == null || v === "") delete m[sn]; else m[sn] = v; }); next.marks[id] = m; });
      await saveDoc("marks", docId, next);
      setState("Saved automatically");
    } catch (e) { setErr("Could not save the marks: " + e.message); setState(""); }
  }, [docId, examId, cls]);
  useEffect(() => () => { flush(); }, [flush]);
  const schedule = () => { clearTimeout(timer.current); timer.current = setTimeout(flush, 700); setState("Unsaved changes..."); };

  function setMark(id, sub, raw) {
    const v = raw.trim();
    setDoc(d => { const m = { ...(d.marks[id] || {}) }; m[sub.name] = /^a$/i.test(v) ? "A" : raw; return { ...d, marks: { ...d.marks, [id]: m } }; });
    if (v && !/^a$/i.test(v) && (Number.isNaN(+v) || +v < 0)) return;   // not a number: shown in red, not saved
    const set = pending.current.cells.get(id) || new Set(); set.add(sub.name); pending.current.cells.set(id, set); schedule();
  }
  function setTotal(i, v) { setDoc(d => ({ ...d, subjects: d.subjects.map((s, j) => j === i ? { ...s, total: num(v) || 0 } : s) })); pending.current.totals.add(i); schedule(); }
  const onKey = (e, idx, si) => {
    if (e.key !== "Enter") return; e.preventDefault();
    const next = document.querySelector(`[data-mk="${idx + (e.shiftKey ? -1 : 1)}|${si}"]`); if (next) { next.focus(); next.select(); }
  };

  if (!data.exams.length) return <div className="card empty"><h3>No exams yet</h3><p>Create an exam first.</p><NavLink className="btn primary" to="/exams/list">Create an exam</NavLink></div>;
  return (
    <div className="card">
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <div className="toolbar">{pickers}<span className="grow" /><span className="muted small">{state}</span></div>
      {!doc ? <Loading /> : !list.length ? <p className="empty">No students in this class.</p> : (
        <div className="grid-wrap" style={{ maxHeight: "calc(100vh - 300px)" }}>
          <table className="grid marks">
            <thead><tr><th>Roll</th><th>Student</th>
              {doc.subjects.map((s, i) => <th key={s.name} className="c">{s.name}<br /><input className="tm" size={3} aria-label={"Total marks for " + s.name} value={s.total} onChange={e => setTotal(i, e.target.value)} /></th>)}
              <th className="r">Total</th><th className="r">%</th></tr></thead>
            <tbody>{list.map((r, idx) => {
              const m = doc.marks[r.id] || {}, sc = rowScore(doc, r.id, S.passPct);
              return (
                <tr key={r.id}>
                  <td className="c muted">{r.rollNo}</td><td className="nm"><b>{r.name}</b></td>
                  {doc.subjects.map((s, si) => {
                    const v = String(m[s.name] ?? ""), bad = v.trim() && !/^a$/i.test(v.trim()) && (Number.isNaN(+v) || +v < 0), over = !bad && num(v) > num(s.total);
                    return <td key={s.name} className={"c" + (bad || over ? " bad" : "")}><input size={3} data-mk={idx + "|" + si} aria-label={`${s.name} marks for ${r.name}`} value={v}
                      onChange={e => setMark(r.id, s, e.target.value)} onKeyDown={e => onKey(e, idx, si)} title={bad ? "Type a number, or A for absent" : over ? "More than the total marks" : undefined} /></td>;
                  })}
                  <td className="total">{sc.any ? `${fmt(sc.ob)} / ${fmt(sc.tot)}` : ""}</td>
                  <td className={"total" + (sc.fail ? " warn" : "")}>{sc.any ? sc.pct : ""}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      <p className="muted small">Type the marks obtained. Type <b>A</b> for absent. Change a subject's total marks in the header. Press Enter to move down.</p>
    </div>
  );
}

/* ================================================================
   Results, result sheet, result cards, WhatsApp
   ================================================================ */
function Results({ data, reload }) {
  const { examId, cls, pickers, exam } = usePick(data);
  const S = data.settings, both = S.printLang === "both";
  const doc = data.marks[examId + "|" + cls];
  const rows = useMemo(() => computeResults(doc, data.students, cls, S.passPct, data.grading), [doc, data, cls, S.passPct]);
  const byPos = rows.slice().sort((a, b) => a.position - b.position);
  const [remarks, setRemarks] = useState({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [send, setSend] = useState(null);
  const [pdoc, printDoc] = usePrintDoc();
  useEffect(() => setRemarks({}), [examId, cls]);

  async function saveRemark(id, v) {
    try {
      const latest = await getDoc("marks", examId + "|" + cls); if (!latest) return;
      await saveDoc("marks", examId + "|" + cls, { ...latest, remarks: { ...(latest.remarks || {}), [id]: v.trim() } });
      await reload();
    } catch (e) { setErr(e.message); }
  }
  const printSheet = () => printDoc(<>
    <DocHead settings={S} logo={data.logo} title="RESULT SHEET" sub={`${exam.name} · Class ${cls}`} />
    <table className="dt"><tbody>
      <tr><th>Pos.</th><th>Roll</th><th>Student</th>{doc.subjects.map(s => <th key={s.name} className="c">{s.name}<br />({fmt(num(s.total))})</th>)}<th className="c">Total</th><th className="c">%</th><th className="c">Grade</th><th className="c">Result</th></tr>
      {byPos.map(x => { const m = doc.marks[x.r.id] || {}; return <tr key={x.r.id}><td>{ordinal(x.position)}</td><td>{x.r.rollNo}</td><td>{x.r.name}</td>{doc.subjects.map(s => <td key={s.name} className="c">{m[s.name] ?? ""}</td>)}
        <td className="c">{fmt(x.ob)}</td><td className="c">{x.pct}</td><td className="c">{x.grade}</td><td className={"c" + (x.fail ? " fail" : "")}>{x.fail ? "Fail" : "Pass"}</td></tr>; })}
    </tbody></table>
    <p className="muted">{printedOn()}</p><div className="sig"><div>Class Teacher</div><div>Exam Incharge</div><div>Principal</div></div>
  </>, "landscape");
  async function printCards() {
    setBusy(true); setErr("");
    try {
      const ids = rows.map(x => x.r.id);
      const [photos, att] = await Promise.all([getDocsByIds("photo", ids), listDocs("att")]);
      const list = rows.slice().sort((a, b) => rollSort(a.r, b.r));
      printDoc(list.map((x, i) => <div key={x.r.id}><ResultCard S={S} logo={data.logo} exam={exam} doc={doc} x={x} photo={photos.get(x.r.id)} att={attStats(att, x.r.id, S.sessionStart, exam.date || today())} grading={data.grading} both={both} />{i < list.length - 1 && <div className="pb" />}</div>), "portrait");
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  const whatsapp = () => setSend({ title: "Results: " + exam.name, info: `${rows.length} student(s) in class ${cls}.`, items: rows.map(x => ({
    key: "res" + examId + x.r.id, name: x.r.name, sub: `${x.r.father} · ${x.pct}% · ${x.grade}`, phone: x.r.phone,
    msg: fillTpl(S.waResult, { father: x.r.father, name: x.r.name, class: [x.r.cls, x.r.section].filter(hasVal).join("-"), exam: exam.name, obtained: fmt(x.ob), total: fmt(x.tot), percent: x.pct, grade: x.grade, position: ordinal(x.position), school: S.schoolName })
  })) });

  const passN = rows.filter(x => !x.fail).length, avg = rows.length ? Math.round(rows.reduce((s, x) => s + x.pct, 0) / rows.length * 10) / 10 : 0;
  return (
    <div className="card">
      {pdoc}
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <div className="toolbar">{pickers}<span className="grow" />
        {rows.length > 0 && <><button className="btn wa-btn" onClick={whatsapp}>Send results on WhatsApp</button><button className="btn" onClick={printSheet}>Print result sheet</button><button className="btn primary" disabled={busy} onClick={printCards}>{busy ? "Preparing..." : "Print result cards"}</button></>}
      </div>
      {!rows.length ? <p className="empty">No marks entered for this class yet. Use Marks Entry first.</p> : <>
        <div className="strip"><div><span>Students</span><b>{rows.length}</b></div><div><span>Passed</span><b>{passN}</b></div><div><span>Failed</span><b className={rows.length - passN ? "warn" : ""}>{rows.length - passN}</b></div><div><span>Class average</span><b>{avg}%</b></div><div><span>Top</span><b>{byPos[0].r.name}</b></div></div>
        <div className="grid-wrap" style={{ maxHeight: "calc(100vh - 360px)" }}>
          <table className="grid results">
            <thead><tr><th className="c">Pos.</th><th>Student</th>{doc.subjects.map(s => <th key={s.name} className="c">{s.name}</th>)}<th className="r">Obtained</th><th className="r">%</th><th className="c">Grade</th><th style={{ minWidth: 240 }}>Remarks</th></tr></thead>
            <tbody>{byPos.map(x => { const m = doc.marks[x.r.id] || {}; return (
              <tr key={x.r.id}>
                <td className="c"><b>{ordinal(x.position)}</b></td><td className="nm"><b>{x.r.name}</b><div className="muted small">Roll {x.r.rollNo}</div></td>
                {doc.subjects.map(s => { const v = m[s.name]; const bad = v && (/^a/i.test(v) || num(v) < num(s.total) * num(S.passPct) / 100); return <td key={s.name} className={"c" + (bad ? " warn" : "")}>{v ?? ""}</td>; })}
                <td className="total">{fmt(x.ob)} / {fmt(x.tot)}</td><td className="total">{x.pct}</td>
                <td className="c">{x.fail ? <span className="pill overdue">F</span> : <span className="pill paid">{x.grade}</span>}</td>
                <td><input aria-label={"Remarks for " + x.r.name} value={remarks[x.r.id] ?? x.remark} onChange={e => setRemarks(o => ({ ...o, [x.r.id]: e.target.value }))} onBlur={e => { if (remarks[x.r.id] != null && e.target.value !== x.remark) saveRemark(x.r.id, e.target.value); }} /></td>
              </tr>
            ); })}</tbody>
          </table>
        </div>
        <p className="muted small">Positions, grades and remarks are worked out automatically. You can change a student's remarks in the table before printing.</p>
      </>}
      {send && <SendListModal {...send} onClose={() => setSend(null)} />}
    </div>
  );
}

function ResultCard({ S, logo, exam, doc, x, photo, att, grading, both }) {
  const r = x.r, m = doc.marks[r.id] || {};
  const T = en => <L en={en} both={both} />;
  return (
    <div className="rcard">
      <DocHead settings={S} logo={logo} title={T("RESULT CARD")} sub={exam.name} />
      <div style={{ display: "flex", gap: 12 }}>
        <div className="kvd" style={{ flex: 1 }}>
          <div><i>{T("Student")}</i><b>{r.name}</b></div><div><i>{T("Father")}</i><b>{r.father}</b></div>
          <div><i>{T("Class / Section")}</i><b>{[r.cls, r.section].filter(hasVal).join(" - ")}</b></div><div><i>{T("Roll / GR No.")}</i><b>{r.rollNo}</b></div>
        </div>
        {photo && <img src={photo} alt="" style={{ width: "24mm", height: "29mm", objectFit: "cover", border: "1px solid #555" }} />}
      </div>
      <table className="dt"><tbody>
        <tr><th>{T("Subject")}</th><th className="c">{T("Total Marks")}</th><th className="c">{T("Obtained")}</th><th className="c">{T("Percentage")}</th><th className="c">{T("Grade")}</th></tr>
        {doc.subjects.map(s => {
          const v = m[s.name]; if (v == null || v === "") return null;
          const ab = /^a/i.test(v), p = ab ? 0 : Math.round(num(v) / num(s.total) * 100), fail = ab || p < num(S.passPct);
          return <tr key={s.name}><td>{s.name}</td><td className="c">{fmt(num(s.total))}</td><td className={"c" + (fail ? " fail" : "")}>{ab ? T("Absent") : fmt(num(v))}</td><td className="c">{ab ? "-" : p + "%"}</td><td className="c">{fail ? "F" : gradeOf(p, grading).grade}</td></tr>;
        })}
        <tr className="tot"><td>{T("Total")}</td><td className="c">{fmt(x.tot)}</td><td className="c">{fmt(x.ob)}</td><td className="c">{x.pct}%</td><td className="c">{x.grade}</td></tr>
      </tbody></table>
      <div className="boxes five">
        <div><span>{T("Percentage")}</span><b>{x.pct}%</b></div><div><span>{T("Grade")}</span><b className="grade-big">{x.grade}</b></div>
        <div><span>{T("Position")}</span><b>{ordinal(x.position)}</b></div><div><span>{T("Result")}</span><b className={x.fail ? "fail" : ""}>{x.fail ? T("Fail") : T("Pass")}</b></div>
        <div><span>{T("Attendance")}</span><b>{att.days ? att.pct + "%" : "-"}</b></div>
      </div>
      <p><b>{T("Remarks")}:</b> {x.remark}</p>
      <div className="sig" style={{ marginTop: "auto" }}><div>{T("Class Teacher")}</div><div>{T("Principal")}</div><div>{T("Parent's Signature")}</div></div>
    </div>
  );
}

/* ================================================================
   Exams list
   ================================================================ */
function ExamList({ data, reload }) {
  const nav = useNavigate();
  const [f, setF] = useState({ name: "", date: today() });
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function create(e) {
    e.preventDefault();
    const er = {}, name = f.name.trim();
    if (name.length < 2) er.name = "Please enter the exam name.";
    else if (data.exams.some(x => key(x.name) === key(name))) er.name = "An exam with this name already exists.";
    if (!isISODate(f.date)) er.date = "Choose the start date.";
    setErrors(er); setErr(""); setMsg("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const x = { id: uid(), name, date: f.date, created: Date.now() };
      await saveDoc("exam", x.id, x); await logAction("Exam created", name);
      setF({ name: "", date: today() }); await reload(); setMsg(`"${name}" created. Now enter marks class by class.`);
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }
  async function remove(x) {
    if (!window.confirm(`Delete "${x.name}" and all marks entered for it?`)) return;
    setBusy(true); setErr("");
    try {
      const ids = Object.keys(data.marks).filter(k => data.marks[k]?.examId === x.id);
      await saveDocs([{ kind: "exam", id: x.id, deleted: true }, ...ids.map(id => ({ kind: "marks", id, deleted: true }))]);
      await logAction("Exam deleted", x.name); await reload();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <form className="card" onSubmit={create} noValidate>
        <h2>Create an exam</h2>
        <div className="form-grid">
          <Field label="Exam name" error={errors.name}><input value={f.name} onChange={e => { setF(o => ({ ...o, name: e.target.value })); setErrors({}); }} placeholder="e.g. Mid Term Examination 2026" /></Field>
          <Field label="Start date" error={errors.date}><input type="date" value={f.date} onChange={e => setF(o => ({ ...o, date: e.target.value }))} /></Field>
        </div>
        <div className="row end mt"><button className="btn primary" disabled={busy}>Create exam</button></div>
      </form>
      <div className="card">
        <h2>Exams</h2>
        {!data.exams.length ? <p className="muted">No exams yet.</p> : (
          <table className="list responsive"><thead><tr><th>Exam</th><th>Date</th><th>Classes with marks</th><th></th></tr></thead>
            <tbody>{data.exams.map(x => {
              const cls = Object.values(data.marks).filter(m => m?.examId === x.id && Object.keys(m.marks || {}).length).map(m => m.cls).sort(byClass);
              return <tr key={x.id}><td data-label="Exam"><b>{x.name}</b></td><td data-label="Date">{fmtDate(x.date)}</td><td data-label="Classes with marks">{cls.length ? cls.join(", ") : <span className="muted">None yet</span>}</td>
                <td className="r actions"><button className="btn sm" onClick={() => nav("/exams?exam=" + encodeURIComponent(x.id))}>Enter marks</button><button className="btn sm danger" disabled={busy} onClick={() => remove(x)}>Delete</button></td></tr>;
            })}</tbody></table>
        )}
      </div>
    </>
  );
}

/* ================================================================
   Subjects by class, grades, pass marks
   ================================================================ */
function Subjects({ data, reload }) {
  const classes = classesOf(data.students.filter(isActive));
  const [cls, setCls] = useState(classes[0] || "");
  const [subjects, setSubjects] = useState(data.subjects);
  const [grading, setGrading] = useState(data.grading);
  const [nw, setNw] = useState({ name: "", total: "100" });
  const [pass, setPass] = useState(String(data.settings.passPct ?? "33"));
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const subs = subjectsFor(subjects, cls);
  const run = async fn => { setErr(""); setMsg(""); try { const m = await fn(); if (m) setMsg(m); } catch (e) { setErr(e.message); } };

  const saveSubs = (c, list) => run(async () => {
    const next = await updateCfg("subjects", cur => { const o = { ...(cur || {}) }; const k = Object.keys(o).find(x => key(x) === key(c)) || c; o[k] = list; return o; }, {});
    setSubjects(next);
  });
  const add = e => {
    e.preventDefault();
    const n = nw.name.trim(); if (!n || !cls) return;
    if (subs.some(s => key(s.name) === key(n))) { setErr("This subject is already in the list."); return; }
    if (!(num(nw.total) > 0)) { setErr("Total marks must be more than 0."); return; }
    saveSubs(cls, [...subs, { name: n, total: num(nw.total) }]); setNw({ name: "", total: "100" });
  };
  const copyAll = () => {
    if (!cls || !window.confirm(`Give every class the same subjects as class ${cls}?`)) return;
    run(async () => {
      const next = await updateCfg("subjects", cur => { const o = { ...(cur || {}) }; classes.forEach(c => { const k = Object.keys(o).find(x => key(x) === key(c)) || c; o[k] = subs.map(s => ({ ...s })); }); return o; }, {});
      setSubjects(next); return "Subjects copied to all classes.";
    });
  };
  const saveGrades = list => run(async () => { const sorted = list.slice().sort((a, b) => num(b.min) - num(a.min)); await updateCfg("grading", () => sorted, DEFAULT_GRADING); setGrading(sorted); });
  const savePass = () => {
    if (!(num(pass) >= 0 && num(pass) <= 100) || !hasVal(pass)) { setErr("Pass marks must be between 0 and 100."); return; }
    run(async () => { await updateSettings(() => ({ passPct: String(num(pass)) })); await reload(); return "Pass marks saved."; });
  };
  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <div className="two">
        <div className="card">
          <h2>Subjects by class</h2>
          <p className="muted small">Each class's subjects and total marks. New marks sheets use these.</p>
          <div className="toolbar"><select value={cls} onChange={e => setCls(e.target.value)} aria-label="Class">{classes.length ? classes.map(c => <option key={c} value={c}>Class {c}</option>) : <option value="">No classes</option>}</select><span className="grow" /><button className="btn" onClick={copyAll}>Copy to all classes</button></div>
          {subs.map((s, i) => (
            <div className="sb-row" key={s.name}><b>{s.name}</b><span className="muted">Total</span>
              <input size={4} inputMode="numeric" aria-label={"Total marks for " + s.name} defaultValue={s.total} onBlur={e => { if (num(e.target.value) !== num(s.total) && num(e.target.value) > 0) saveSubs(cls, subs.map((x, j) => j === i ? { ...x, total: num(e.target.value) } : x)); }} />
              <button className="x-del" aria-label={"Remove " + s.name} onClick={() => saveSubs(cls, subs.filter((_, j) => j !== i))}>×</button></div>
          ))}
          <form className="toolbar mt" onSubmit={add}>
            <input placeholder="Subject name" value={nw.name} onChange={e => setNw(o => ({ ...o, name: e.target.value }))} aria-label="New subject" />
            <input size={4} placeholder="Total" inputMode="numeric" value={nw.total} onChange={e => setNw(o => ({ ...o, total: e.target.value }))} aria-label="New subject total" />
            <button className="btn">+ Add subject</button>
          </form>
        </div>
        <div className="card">
          <h2>Grades</h2>
          <p className="muted small">Minimum percentage for each grade, highest first.</p>
          <div className="gr-row muted small"><span>From %</span><span>Grade</span><span>Remarks</span><span></span></div>
          {grading.map((g, i) => (
            <div className="gr-row" key={i + g.grade + g.min}>
              <input inputMode="numeric" aria-label="From %" defaultValue={g.min} onBlur={e => { if (num(e.target.value) !== num(g.min)) saveGrades(grading.map((x, j) => j === i ? { ...x, min: num(e.target.value) } : x)); }} />
              <input aria-label="Grade" defaultValue={g.grade} onBlur={e => { if (e.target.value !== g.grade) saveGrades(grading.map((x, j) => j === i ? { ...x, grade: e.target.value } : x)); }} />
              <input aria-label="Remarks" defaultValue={g.remark} onBlur={e => { if (e.target.value !== g.remark) saveGrades(grading.map((x, j) => j === i ? { ...x, remark: e.target.value } : x)); }} />
              <button className="x-del" aria-label="Remove grade" onClick={() => saveGrades(grading.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <button className="btn sm mt" onClick={() => saveGrades([...grading, { min: 0, grade: "", remark: "" }])}>+ Add grade</button>
          <div className="toolbar mt">
            <Field label="Pass marks in each subject (%)"><input inputMode="numeric" value={pass} onChange={e => setPass(e.target.value)} /></Field>
            <button className="btn" onClick={savePass}>Save</button>
          </div>
        </div>
      </div>
    </>
  );
}
