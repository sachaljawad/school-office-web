import { useState } from "react";
import { Link } from "react-router-dom";
import { getDoc, listDocs, listDocsByPrefix } from "../lib/docs.js";
import { loadSchool, loadStudents } from "../lib/cfg.js";
import { ST_LABEL, moneyOf } from "../lib/finance.js";
import { lastBackupAt } from "../lib/backup.js";
import { prNet } from "./Payroll.jsx";
import { classesOf, fmt, fmtDate, isActive, num, rc, realPay, shiftDay, today, ymLabel, ymOf } from "../lib/school.js";
import { useLock } from "../context/LockContext.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { ErrorBox, Loading, useAsync } from "../components/ui.jsx";

async function loadDashboard() {
  const [school, students, records, expenses, staff, attToday, sheet, logs] = await Promise.all([
    loadSchool(), loadStudents(), listDocs("feerec"), listDocs("expense"), listDocs("staff"),
    listDocsByPrefix("att", today() + "|"), getDoc("payroll", ymOf(today())), listDocs("log")
  ]);
  return { ...school, students, records, expenses, staff, attToday, sheet, logs };
}

/* the last 6 months as "YYYY-MM" */
function lastMonths(n) {
  const out = [], d = new Date();
  for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0")); }
  return out;
}

export default function Dashboard() {
  const { data, error, loading, reload } = useAsync(loadDashboard, []);
  const { pinOk } = useLock();
  const { user } = useAuth();
  const [snoozed, setSnoozed] = useState(false);
  if (loading && !data) return <Loading text="Loading the dashboard..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  const S = data.settings, money = moneyOf(S), d = today();
  const active = data.students.filter(isActive);
  const classes = classesOf(active);

  // attendance today
  let present = 0, absent = 0, marked = 0, clsMarked = 0;
  classes.forEach(c => { const a = data.attToday.find(x => x.cls === c); if (a && !a.holiday && Object.keys(a.marks || {}).length) { clsMarked++; Object.values(a.marks).forEach(v => { marked++; if (v === "P" || v === "T") present++; if (v === "A") absent++; }); } });

  // fees
  const pays = []; data.records.forEach(r => (r.payments || []).forEach(p => { if (realPay(p)) pays.push({ r, p }); }));
  const collToday = pays.filter(x => x.p.date === d), coll = collToday.reduce((s, x) => s + num(x.p.amount), 0);
  const outRecs = data.records.filter(r => rc(r).out > 0), outAmt = outRecs.reduce((s, r) => s + rc(r).out, 0);
  const months = lastMonths(6), byMonth = Object.fromEntries(months.map(m => [m, 0]));
  pays.forEach(({ p }) => { const m = ymOf(p.date); if (m in byMonth) byMonth[m] += num(p.amount); });
  const max = Math.max(1, ...Object.values(byMonth));   // 1 means there were no payments
  const soon = shiftDay(d, 7);
  const dueSoon = outRecs.filter(r => r.dueDate && r.dueDate <= soon).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)) || rc(b).out - rc(a).out);

  // today at a glance (same items as the original's Home)
  const items = [];
  const md = d.slice(5), bdays = active.filter(r => r.dob && r.dob.slice(5) === md);
  if (bdays.length) items.push(["Birthdays today", bdays.map(r => `${r.name} (${r.cls})`).join(", ")]);
  const recM = String(S.feeMonth || "").trim(), recN = data.records.filter(r => r.month === recM).length;
  items.push([`Challans for ${recM}`, recN ? `${recN} of ${active.length} recorded` : <Link to="/challans">Not printed yet</Link>]);
  if (pinOk) {
    const unpaid = data.sheet ? Object.values(data.sheet.rows || {}).filter(r => !r.paidDate) : [];
    items.push([`Salaries for ${ymLabel(ymOf(d))}`, !data.staff.length ? "No staff added" : !data.sheet ? <Link to="/payroll">Sheet not created</Link> : unpaid.length ? `${unpaid.length} unpaid (${money(unpaid.reduce((s, r) => s + prNet(r), 0))})` : "All paid"]);
    items.push(["Expenses today", money(data.expenses.filter(x => x.date === d).reduce((s, x) => s + num(x.amount), 0))]);
  }
  if (classes.length && clsMarked < classes.length) items.push(["Attendance", <Link to="/attendance">{classes.length - clsMarked} class(es) not marked yet</Link>]);
  const last = lastBackupAt();
  items.push(["Backup", last ? "Last downloaded " + new Date(last).toLocaleDateString() : <Link to="/setup/sec">No backup downloaded yet</Link>]);

  const days = num(S.backupDays);
  const backupDue = !snoozed && days > 0 && data.students.length > 0 && (!last || Date.now() - last > days * 864e5);
  const recent = data.logs.filter(l => l?.ts).sort((a, b) => String(b.ts).localeCompare(String(a.ts))).slice(0, 8);
  const Locked = ({ t }) => <div className="kpi"><span>{t}</span><b className="muted">Locked</b><small><Link to="/finance">Unlock with PIN</Link></small></div>;

  return (
    <>
      {backupDue && <div className="banner"><b>{last ? `Your last backup was ${Math.floor((Date.now() - last) / 864e5)} days ago.` : "You have not downloaded a backup yet."}</b> Keep an extra copy of the school's records somewhere safe.<span className="grow" /><Link className="btn sm primary" to="/setup/sec">Back up now</Link><button className="btn sm" onClick={() => setSnoozed(true)}>Remind me later</button></div>}
      <div className="page-head">
        <div><h1>Assalam-o-Alaikum{user?.name ? ", " + user.name.split(/[ (]/)[0] : ""}</h1><p className="muted">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · {S.schoolName}</p></div>
        <div className="row">
          <Link className="btn primary" to="/finance/fees">Receive a fee payment</Link>
          <Link className="btn" to="/attendance">Mark attendance</Link>
          <Link className="btn" to="/students/new">New admission</Link>
          <Link className="btn" to="/challans">Print challans</Link>
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />

      <div className="kpis">
        <div className="kpi"><span>Students studying</span><b>{active.length}</b><small>{classes.length} classes · {data.staff.filter(s => s.active !== false).length} staff</small></div>
        <div className="kpi"><span>Attendance today</span><b>{marked ? Math.round(present / marked * 100) + "%" : "-"}</b><small>{classes.length ? `${clsMarked} of ${classes.length} classes marked${absent ? ` · ${absent} absent` : ""}` : "No classes yet"}</small></div>
        {pinOk ? <>
          <div className="kpi"><span>Fees received today</span><b>{money(coll)}</b><small>{collToday.length} payment(s)</small></div>
          <div className="kpi"><span>Fees outstanding</span><b className={outAmt ? "warn" : ""}>{money(outAmt)}</b><small>{new Set(outRecs.map(r => r.skey)).size} student(s) owe fees</small></div>
        </> : <><Locked t="Fees received today" /><Locked t="Fees outstanding" /></>}
      </div>

      <div className="two">
        <div className="card">
          <div className="card-h"><h2>Fees due soon &amp; overdue</h2><Link className="btn sm" to="/finance/fees">Open Fee Collection</Link></div>
          {!pinOk ? <p className="muted">Finance is locked. <Link to="/finance">Unlock with PIN</Link> to see dues.</p> : !dueSoon.length ? <p className="empty">{data.records.length ? "Nothing due in the next 7 days." : "No challans recorded yet. Print challans to start tracking fees."}</p> : <>
            <table className="list"><tbody>{dueSoon.slice(0, 8).map(r => (
              <tr key={r.id}><td><b>{r.name}</b><div className="muted small">Class {r.cls} · {r.month}</div></td>
                <td><span className={"pill " + rc(r).st}>{ST_LABEL[rc(r).st]}</span><div className="muted small">due {fmtDate(r.dueDate)}</div></td>
                <td className="r"><b>{fmt(rc(r).out)}</b></td></tr>
            ))}</tbody></table>
            {dueSoon.length > 8 && <p className="muted">and {dueSoon.length - 8} more.</p>}
          </>}
        </div>
        <div className="card">
          <h2>Today</h2>
          <ul className="today-list">{items.map(([a, b], i) => <li key={i}><span>{a}</span><span>{b}</span></li>)}</ul>
        </div>
      </div>

      <div className="two">
        {pinOk && <div className="card">
          <h2>Fees collected</h2>
          <p className="muted small">Last 6 months, by payment date</p>
          {max === 1 && <p className="empty">No fee payments in the last 6 months yet.</p>}
          <div className="bars" role="img" aria-label="Bar chart of fees collected in the last 6 months">
            {months.map(m => (
              <div key={m} className="bar-col" title={ymLabel(m) + ": " + money(byMonth[m])}>
                <div className="bar-val">{byMonth[m] ? fmt(byMonth[m]) : ""}</div>
                <div className="bar" style={{ height: Math.round(byMonth[m] / max * 100) + "%" }} />
                <div className="bar-lbl">{ymLabel(m)}</div>
              </div>
            ))}
          </div>
        </div>}
        <div className="card">
          <div className="card-h"><h2>Recent activity</h2><Link className="btn sm" to="/setup/log">Full change log</Link></div>
          {!recent.length ? <p className="muted">Nothing yet. Changes and payments will appear here.</p> : recent.map(l => (
            <div className="log-line" key={l.id}><time>{new Date(l.ts).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time><span><b>{l.action}</b> {l.detail} <span className="muted">by {l.user}</span></span></div>
          ))}
        </div>
      </div>
    </>
  );
}
