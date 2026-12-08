import { Link } from "react-router-dom";
import { listDocs, listDocsByPrefix } from "../lib/docs.js";
import { classesOf, fmt, isActive, realPay, rc, today, ymLabel, ymOf, fmtDate } from "../lib/school.js";
import { ErrorBox, Loading, useAsync } from "../components/ui.jsx";

async function loadDashboard() {
  const [students, records, attToday, settings] = await Promise.all([
    listDocs("student"), listDocs("feerec"), listDocsByPrefix("att", today() + "|"), listDocs("settings")
  ]);
  return { students, records, attToday, settings: settings[0] || {} };
}

/* the last 6 months as "YYYY-MM" */
function lastMonths(n) {
  const out = [], d = new Date(); d.setDate(1);
  for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0")); }
  return out;
}

export default function Dashboard() {
  const { data, error, loading, reload } = useAsync(loadDashboard, []);
  if (loading && !data) return <Loading text="Loading the dashboard..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  const cur = data.settings.currency || "Rs.";
  const active = data.students.filter(isActive);
  const classes = classesOf(active);

  let present = 0, absent = 0, marked = 0;
  data.attToday.forEach(d => { if (d.holiday) return; Object.values(d.marks || {}).forEach(v => { marked++; if (v === "P" || v === "T") present++; if (v === "A") absent++; }); });

  const thisMonth = ymOf(today());
  const months = lastMonths(6), byMonth = Object.fromEntries(months.map(m => [m, 0]));
  let collected = 0, outstanding = 0, overdue = 0;
  data.records.forEach(r => {
    const x = rc(r); outstanding += x.out; if (x.st === "overdue") overdue++;
    (r.payments || []).forEach(p => {
      if (!realPay(p)) return;
      const m = ymOf(p.date), a = Number(p.amount) || 0;
      if (m === thisMonth) collected += a;
      if (m in byMonth) byMonth[m] += a;
    });
  });
  const max = Math.max(1, ...Object.values(byMonth));   // 1 means there were no payments
  const dueSoon = data.records.map(r => ({ r, x: rc(r) })).filter(o => o.x.out > 0).sort((a, b) => String(a.r.dueDate).localeCompare(String(b.r.dueDate))).slice(0, 6);

  return (
    <>
      <div className="page-head">
        <div><h1>Assalam-o-Alaikum</h1><p className="muted">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p></div>
        <div className="row">
          <Link className="btn primary" to="/students/new">New admission</Link>
          <Link className="btn" to="/attendance">Mark attendance</Link>
          <Link className="btn" to="/finance/fees">Receive a fee</Link>
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />

      <div className="kpis">
        <div className="kpi"><span>Students</span><b>{active.length}</b><small>{classes.length} classes</small></div>
        <div className="kpi"><span>Present today</span><b>{marked ? present : "-"}</b><small>{marked ? absent + " absent" : "Attendance not marked yet"}</small></div>
        <div className="kpi"><span>Fees collected this month</span><b>{cur} {fmt(collected)}</b><small>{ymLabel(thisMonth)}</small></div>
        <div className="kpi"><span>Fees outstanding</span><b className={outstanding ? "warn" : ""}>{cur} {fmt(outstanding)}</b><small>{overdue} overdue</small></div>
      </div>

      <div className="two">
        <div className="card">
          <h2>Fees collected</h2>
          <p className="muted small">Last 6 months, by payment date</p>
          {max === 1 && <p className="empty">No fee payments in the last 6 months yet.</p>}
          <div className="bars" role="img" aria-label="Bar chart of fees collected in the last 6 months">
            {months.map(m => (
              <div key={m} className="bar-col" title={ymLabel(m) + ": " + cur + " " + fmt(byMonth[m])}>
                <div className="bar-val">{byMonth[m] ? fmt(byMonth[m]) : ""}</div>
                <div className="bar" style={{ height: Math.round(byMonth[m] / max * 100) + "%" }} />
                <div className="bar-lbl">{ymLabel(m)}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h2>Fees due</h2><Link className="btn sm" to="/finance/fees">Open fees</Link></div>
          {dueSoon.length === 0 ? <p className="empty">No unpaid fees. Well done!</p> : (
            <table className="list">
              <tbody>
                {dueSoon.map(({ r, x }) => (
                  <tr key={r.id}>
                    <td><b>{r.name}</b><div className="muted small">Class {r.cls} · {r.month}</div></td>
                    <td className="muted small">{r.dueDate ? "Due " + fmtDate(r.dueDate) : ""}</td>
                    <td className="r"><span className={"pill " + x.st}>{cur} {fmt(x.out)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
