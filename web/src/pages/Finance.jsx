import { useMemo, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { logAction, saveDoc, saveDocs } from "../lib/docs.js";
import { buildXlsx, download, readSheetFile } from "../lib/excel.js";
import { EXP_METHODS, allPayments, dueByStudent, ensureCats, inPeriod, loadFinance, moneyOf, periods, short, unlinkExpense } from "../lib/finance.js";
import { DEFAULT_CATS, classRank, fmt, fmtDate, hasVal, isISODate, key, num, rc, realPay, shiftDay, today, uid, ymLabel, ymOf } from "../lib/school.js";
import { DocHead, printedOn, usePrintDoc } from "../components/Print.jsx";
import { Alert, ErrorBox, Field, Loading, useAsync } from "../components/ui.jsx";
import FeeCollection from "./FeeCollection.jsx";

const TABS = [["overview", "Overview"], ["fees", "Fee Collection"], ["cash", "Daily Cash"], ["expenses", "Expenses"]];

export default function Finance() {
  const { tab = "overview" } = useParams();
  const { data, error, loading, reload } = useAsync(loadFinance, []);
  if (loading && !data) return <Loading text="Loading finance..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <>
      <div className="page-head"><div><h1>Finance</h1><p className="muted">Fees, expenses and the school's cash.</p></div></div>
      <div className="subtabs">{TABS.map(([t, l]) => <NavLink key={t} end to={t === "overview" ? "/finance" : "/finance/" + t} className={({ isActive }) => "subtab" + (isActive ? " active" : "")}>{l}</NavLink>)}</div>
      <ErrorBox error={error} onRetry={reload} />
      {tab === "fees" ? <FeeCollection data={data} reload={reload} /> : tab === "cash" ? <Cash data={data} /> : tab === "expenses" ? <Expenses data={data} reload={reload} /> : <Overview data={data} />}
    </>
  );
}

/* ---------- horizontal bars: expenses by category ---------- */
function CatBars({ rows, money }) {
  const by = new Map(); rows.forEach(x => by.set(x.cat, (by.get(x.cat) || 0) + num(x.amount)));
  const list = [...by.entries()].sort((a, b) => b[1] - a[1]);
  if (!list.length) return null;
  const max = list[0][1] || 1, tot = list.reduce((s, x) => s + x[1], 0);
  return list.map(([c, v]) => (
    <div className="hbar" key={c} title={`${c}: ${money(v)} (${Math.round(v / tot * 100)}% of expenses)`}>
      <div className="hl"><span>{c}</span><b>{money(v)}</b></div>
      <div className="track"><i style={{ width: Math.max(1.5, v / max * 100) + "%" }} /></div>
    </div>
  ));
}

/* ---------- fees vs expenses chart (same drawing as the original) ---------- */
function MonthlyChart({ series, money }) {
  const W = 620, H = 230, L = 52, R = 10, T = 12, B = 28, pw = W - L - R, ph = H - T - B;
  const maxV = Math.max(1, ...series.flatMap(s => [s.a, s.b]));
  const raw = maxV / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(v => v >= raw);
  const top = step * 4, y = v => T + ph - v / top * ph;
  const gw = pw / series.length, bw = Math.min(26, (gw - 18) / 2);
  const bar = (x, v, cls, tip) => {
    const h = Math.max(0, y(0) - y(v)); if (h <= 0) return null;
    const r = Math.min(4, bw / 2, h), yy = y(v);
    return <path className={cls} d={`M${x},${y(0)}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + bw - r}Q${x + bw},${yy} ${x + bw},${yy + r}V${y(0)}Z`}><title>{tip}</title></path>;
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Fees collected and expenses for six months">
      {[0, 1, 2, 3, 4].map(i => { const yy = y(step * i); return <g key={i}><line x1={L} x2={W - R} y1={yy} y2={yy} className={"gl" + (i ? "" : " base")} /><text x={L - 8} y={yy + 4} className="ax" textAnchor="end">{short(step * i)}</text></g>; })}
      {series.map((s, i) => { const cx = L + gw * i + gw / 2, lbl = ymLabel(s.ym); return (
        <g key={s.ym}>
          {bar(cx - bw - 1, s.a, "s1", `${lbl}\nFees collected: ${money(s.a)}`)}{bar(cx + 1, s.b, "s2", `${lbl}\nExpenses: ${money(s.b)}`)}
          <text x={cx} y={H - 8} className="ax" textAnchor="middle">{lbl}</text>
        </g>
      ); })}
    </svg>
  );
}

/* ================================================================
   Overview
   ================================================================ */
function Overview({ data }) {
  const S = data.settings, money = moneyOf(S);
  const opts = periods();
  const [p, setP] = useState(opts[0][0]);
  const [doc, printDoc] = usePrintDoc();
  const pays = useMemo(() => allPayments(data.records), [data.records]);
  const coll = pays.filter(x => inPeriod(x.date, p)).reduce((s, x) => s + num(x.amount), 0);
  const nPays = pays.filter(x => inPeriod(x.date, p)).length;
  const exps = data.expenses.filter(x => inPeriod(x.date, p));
  const spent = exps.reduce((s, x) => s + num(x.amount), 0), net = coll - spent;
  const dues = dueByStudent(data.records).sort((a, b) => b.amt - a.amt);
  const outTotal = dues.reduce((s, d) => s + d.amt, 0);
  // carried balances whose next challan is not recorded yet are still money owed
  const pending = data.records.filter(r => rc(r).st === "carried" && !data.records.some(n => n.skey === r.skey && (n.created || 0) > (r.carriedAt || 0))).reduce((s, r) => s + rc(r).bal, 0);
  const endYm = /^\d{4}-\d{2}$/.test(p) ? p : ymOf(today());
  const [ey, em] = endYm.split("-").map(Number);
  const series = [5, 4, 3, 2, 1, 0].map(i => { const d = new Date(ey, em - 1 - i, 1), ym = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    return { ym, a: pays.filter(x => ymOf(x.date) === ym).reduce((s, x) => s + num(x.amount), 0), b: data.expenses.filter(x => ymOf(x.date) === ym).reduce((s, x) => s + num(x.amount), 0) }; });
  const label = (opts.find(o => o[0] === p) || [, ""])[1];

  const report = () => {
    const rp = []; data.records.forEach(r => (r.payments || []).forEach(x => { if (inPeriod(x.date, p) && realPay(x)) rp.push({ r, x }); }));
    const byClass = new Map(); rp.forEach(({ r, x }) => { const c = String(r.cls || "-"); const v = byClass.get(c) || [0, 0]; v[0]++; v[1] += num(x.amount); byClass.set(c, v); });
    const outClass = new Map(); dues.forEach(d => { const c = String(d.r.cls || "-"); const v = outClass.get(c) || [0, 0]; v[0]++; v[1] += d.amt; outClass.set(c, v); });
    const classes = [...new Set([...byClass.keys(), ...outClass.keys()])].sort((a, b) => classRank(a) - classRank(b) || a.localeCompare(b, undefined, { numeric: true }));
    const byCat = new Map(); exps.forEach(x => byCat.set(x.cat, (byCat.get(x.cat) || 0) + num(x.amount)));
    printDoc(<>
      <DocHead settings={S} logo={data.logo} title="FINANCIAL REPORT" sub={label.replace(" (this month)", "")} />
      <div className="boxes"><div><span>Fees collected</span><b>{money(coll)}</b></div><div><span>Expenses</span><b>{money(spent)}</b></div><div><span>{net < 0 ? "Deficit" : "Surplus"}</span><b>{money(Math.abs(net))}</b></div><div><span>Outstanding fees (all months)</span><b>{money(outTotal)}</b></div></div>
      <h2>Fees by class</h2>
      <table className="dt"><tbody><tr><th>Class</th><th className="r">Payments</th><th className="r">Collected</th><th className="r">Students with dues</th><th className="r">Outstanding</th></tr>
        {classes.map(c => { const a = byClass.get(c) || [0, 0], b = outClass.get(c) || [0, 0]; return <tr key={c}><td>{c}</td><td className="r">{a[0]}</td><td className="r">{fmt(a[1])}</td><td className="r">{b[0]}</td><td className="r">{fmt(b[1])}</td></tr>; })}
        <tr className="tot"><td>Total</td><td className="r">{rp.length}</td><td className="r">{fmt(coll)}</td><td className="r">{dues.length}</td><td className="r">{fmt(outTotal)}</td></tr></tbody></table>
      <h2>Expenses by category</h2>
      {byCat.size ? <table className="dt"><tbody><tr><th>Category</th><th className="r">Amount</th><th className="r">Share</th></tr>
        {[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => <tr key={c}><td>{c}</td><td className="r">{fmt(v)}</td><td className="r">{spent ? Math.round(v / spent * 100) : 0}%</td></tr>)}
        <tr className="tot"><td>Total</td><td className="r">{fmt(spent)}</td><td className="r">100%</td></tr></tbody></table> : <p className="muted">No expenses in this period.</p>}
      <h2>Students with outstanding fees{dues.length > 25 ? ` (top 25 of ${dues.length})` : ""}</h2>
      {dues.length ? <table className="dt"><tbody><tr><th>Student</th><th>Father</th><th>Class</th><th>Months</th><th className="r">Due</th></tr>
        {dues.slice(0, 25).map(d => <tr key={d.r.skey}><td>{d.r.name}</td><td>{d.r.father}</td><td>{d.r.cls}</td><td>{d.months.join(", ")}</td><td className="r">{fmt(d.amt)}</td></tr>)}</tbody></table> : <p className="muted">No outstanding fees.</p>}
      <p className="muted">{printedOn()}</p><div className="sig"><div>Prepared by (Accounts)</div><div>Principal</div></div>
    </>, "portrait");
  };

  return (
    <>
      {doc}
      <div className="toolbar">
        <label className="muted">Period</label>
        <select value={p} onChange={e => setP(e.target.value)} aria-label="Period">{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <span className="grow" />
        <button className="btn primary" onClick={report}>Print monthly report</button>
      </div>
      <div className="kpis">
        <div className="kpi"><span>Fees collected</span><b>{money(coll)}</b><small>{nPays} payments received</small></div>
        <div className="kpi"><span>Expenses</span><b>{money(spent)}</b><small>{exps.length} expenses recorded</small></div>
        <div className="kpi"><span>Net balance</span><b className={net < 0 ? "warn" : "good"}>{net < 0 ? "− " : ""}{money(Math.abs(net))}</b><small>{net < 0 ? "Deficit: spent more than collected" : "Surplus: collected minus expenses"}</small></div>
        <div className="kpi"><span>Outstanding fees (all months)</span><b>{money(outTotal)}</b><small>{dues.length} student{dues.length === 1 ? "" : "s"} with unpaid balance{pending > 0 && <><br />+ {money(pending)} moved to Arrears for the next challans</>}</small></div>
      </div>
      <div className="two">
        <div className="card">
          <h2>Fees collected vs expenses</h2>
          <p className="muted small">6 months, by payment / expense date</p>
          <div className="legend"><span><i className="s1" />Fees collected</span><span><i className="s2" />Expenses</span></div>
          <MonthlyChart series={series} money={money} />
          <table className="list compact"><thead><tr><th>Month</th><th className="r">Fees collected</th><th className="r">Expenses</th><th className="r">Net</th></tr></thead>
            <tbody>{series.map(s => <tr key={s.ym}><td>{ymLabel(s.ym)}</td><td className="r">{fmt(s.a)}</td><td className="r">{fmt(s.b)}</td><td className="r">{s.a - s.b < 0 ? "−" : ""}{fmt(Math.abs(s.a - s.b))}</td></tr>)}</tbody></table>
        </div>
        <div className="card">
          <h2>Expenses by category</h2>
          <p className="muted small">{label}</p>
          <CatBars rows={exps} money={money} /> {!exps.length && <p className="muted">No expenses in this period. Add them in the Expenses tab.</p>}
        </div>
      </div>
      <div className="card mt">
        <div className="card-h"><h2>Students with outstanding dues</h2><NavLink className="btn sm" to="/finance/fees">Open Fee Collection →</NavLink></div>
        {!dues.length ? <p className="muted">{data.records.length ? "No outstanding dues. Every recorded challan is paid." : "No challans recorded yet. Print challans to start tracking fees."}</p> : <>
          <table className="list responsive"><thead><tr><th>Student</th><th>Roll / GR</th><th>Class</th><th>Unpaid challans</th><th className="r">Amount due</th></tr></thead>
            <tbody>{dues.slice(0, 15).map(d => <tr key={d.r.skey}><td data-label="Student"><b>{d.r.name}</b><div className="muted small">{d.r.father}</div></td><td data-label="Roll / GR">{d.r.rollNo}</td><td data-label="Class">{[d.r.cls, d.r.section].filter(hasVal).join(" - ")}</td><td data-label="Unpaid challans">{d.n}</td><td data-label="Amount due" className="r"><b>{fmt(d.amt)}</b></td></tr>)}</tbody></table>
          {dues.length > 15 && <p className="muted">and {dues.length - 15} more. See Fee Collection for the full list.</p>}
        </>}
      </div>
    </>
  );
}

/* ================================================================
   Daily cash closing
   ================================================================ */
function Cash({ data }) {
  const S = data.settings, money = moneyOf(S);
  const [day, setDay] = useState(today());
  const [doc, printDoc] = usePrintDoc();
  const d = useMemo(() => {
    const pays = []; data.records.forEach(r => (r.payments || []).forEach(p => { if (p.date === day && realPay(p)) pays.push({ r, p }); }));
    pays.sort((a, b) => String(a.p.rno).localeCompare(String(b.p.rno), undefined, { numeric: true }));
    const exps = data.expenses.filter(x => x.date === day);
    const sum = a => a.reduce((s, v) => s + v, 0), isCash = m => /cash/i.test(m || "");
    const feeTot = sum(pays.map(x => num(x.p.amount))), feeCash = sum(pays.filter(x => isCash(x.p.method)).map(x => num(x.p.amount)));
    const expTot = sum(exps.map(x => num(x.amount))), expCash = sum(exps.filter(x => isCash(x.method)).map(x => num(x.amount)));
    const byMethod = new Map();
    pays.forEach(x => { const m = x.p.method || "Other", v = byMethod.get(m) || [0, 0]; v[0] += num(x.p.amount); byMethod.set(m, v); });
    exps.forEach(x => { const m = x.method || "Other", v = byMethod.get(m) || [0, 0]; v[1] += num(x.amount); byMethod.set(m, v); });
    return { pays, exps, feeTot, feeCash, expTot, expCash, hand: feeCash - expCash, byMethod };
  }, [data, day]);
  const print = () => printDoc(<>
    <DocHead settings={S} logo={data.logo} title="DAILY CASH CLOSING" sub={fmtDate(day)} />
    <div className="boxes"><div><span>Fees received</span><b>{money(d.feeTot)}</b></div><div><span>Fees in cash</span><b>{money(d.feeCash)}</b></div><div><span>Cash expenses</span><b>{money(d.expCash)}</b></div><div><span>Cash to hand over</span><b>{money(d.hand)}</b></div></div>
    <h2>Summary by payment method</h2>
    <table className="dt"><tbody><tr><th>Method</th><th className="r">Fees received</th><th className="r">Expenses paid</th></tr>
      {[...d.byMethod.entries()].map(([m, v]) => <tr key={m}><td>{m}</td><td className="r">{fmt(v[0])}</td><td className="r">{fmt(v[1])}</td></tr>)}
      <tr className="tot"><td>Total</td><td className="r">{fmt(d.feeTot)}</td><td className="r">{fmt(d.expTot)}</td></tr></tbody></table>
    <h2>Fee receipts ({d.pays.length})</h2>
    {d.pays.length ? <table className="dt"><tbody><tr><th>Receipt</th><th>Student</th><th>Class</th><th>Month</th><th>Method</th><th className="r">Amount</th></tr>
      {d.pays.map(({ r, p }) => <tr key={p.id}><td>{p.rno || "-"}</td><td>{r.name}</td><td>{r.cls}</td><td>{r.month}</td><td>{p.method}</td><td className="r">{fmt(num(p.amount))}</td></tr>)}
      <tr className="tot"><td colSpan={5}>Total</td><td className="r">{fmt(d.feeTot)}</td></tr></tbody></table> : <p className="muted">None</p>}
    <h2>Expenses ({d.exps.length})</h2>
    {d.exps.length ? <table className="dt"><tbody><tr><th>Category</th><th>Details</th><th>Paid to</th><th>Method</th><th className="r">Amount</th></tr>
      {d.exps.map(x => <tr key={x.id}><td>{x.cat}</td><td>{x.desc}</td><td>{x.to}</td><td>{x.method}</td><td className="r">{fmt(num(x.amount))}</td></tr>)}
      <tr className="tot"><td colSpan={4}>Total</td><td className="r">{fmt(d.expTot)}</td></tr></tbody></table> : <p className="muted">None</p>}
    <div className="sig"><div>Prepared by</div><div>Cash received by</div><div>Principal</div></div>
  </>, "portrait");
  return (
    <>
      {doc}
      <div className="toolbar">
        <div className="day-nav">
          <button className="btn" aria-label="Previous day" onClick={() => setDay(shiftDay(day, -1))}>←</button>
          <input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Day" />
          <button className="btn" aria-label="Next day" onClick={() => setDay(shiftDay(day, 1))}>→</button>
          <button className="btn" onClick={() => setDay(today())}>Today</button>
        </div>
        <span className="grow" />
        <button className="btn primary" onClick={print}>Print closing sheet</button>
      </div>
      <div className="kpis">
        <div className="kpi"><span>Fees received</span><b>{money(d.feeTot)}</b><small>{d.pays.length} receipt(s) · {money(d.feeCash)} in cash</small></div>
        <div className="kpi"><span>Expenses paid</span><b>{money(d.expTot)}</b><small>{d.exps.length} expense(s) · {money(d.expCash)} in cash</small></div>
        <div className="kpi"><span>Cash to hand over</span><b className={d.hand < 0 ? "warn" : "good"}>{d.hand < 0 ? "− " : ""}{money(Math.abs(d.hand))}</b><small>{d.hand < 0 ? "More cash was paid out than received today" : "Cash fees minus cash expenses"}</small></div>
        <div className="kpi"><span>Received in bank / online</span><b>{money(d.feeTot - d.feeCash)}</b><small>Not part of the cash in hand</small></div>
      </div>
      <div className="two">
        <div className="card"><h2>Fees received</h2><p className="muted small">{fmtDate(day)}</p>
          {d.pays.length ? <table className="list compact"><thead><tr><th>Receipt</th><th>Student</th><th>Month</th><th>Method</th><th className="r">Amount</th></tr></thead>
            <tbody>{d.pays.map(({ r, p }) => <tr key={p.id}><td>{p.rno || "-"}</td><td><b>{r.name}</b><div className="muted small">Class {r.cls}</div></td><td>{r.month}</td><td>{p.method}</td><td className="r">{fmt(num(p.amount))}</td></tr>)}
              <tr className="tot"><td colSpan={4}>Total</td><td className="r">{fmt(d.feeTot)}</td></tr></tbody></table> : <p className="muted">No fee payments recorded on this day.</p>}
        </div>
        <div className="card"><h2>Expenses paid</h2><p className="muted small">{fmtDate(day)}</p>
          {d.exps.length ? <table className="list compact"><thead><tr><th>Category</th><th>Details</th><th>Method</th><th className="r">Amount</th></tr></thead>
            <tbody>{d.exps.map(x => <tr key={x.id}><td>{x.cat}</td><td>{x.desc}{hasVal(x.to) && <div className="muted small">{x.to}</div>}</td><td>{x.method}</td><td className="r">{fmt(num(x.amount))}</td></tr>)}
              <tr className="tot"><td colSpan={3}>Total</td><td className="r">{fmt(d.expTot)}</td></tr></tbody></table> : <p className="muted">No expenses recorded on this day.</p>}
        </div>
      </div>
    </>
  );
}

/* ================================================================
   Expenses
   ================================================================ */
const EMPTY_EX = { date: today(), cat: "", desc: "", to: "", amount: "", method: "Cash", ref: "" };
const ALIASES = {
  date: ["date", "expense date", "paid on"], cat: ["category", "head", "expense head", "type", "account"], desc: ["description", "details", "particulars", "detail", "narration", "item"],
  to: ["paid to", "payee", "vendor", "to", "name"], amount: ["amount", "amount rs", "rs", "cost", "total", "expense"], method: ["method", "paid by", "mode", "payment method", "payment mode"], ref: ["ref", "reference", "receipt", "receipt no", "ref no", "voucher no", "bill no"]
};
function anyDate(v) {
  const s = String(v ?? "").trim(); if (!s) return "";
  if (/^\d+(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5).toISOString().slice(0, 10);   // Excel date number
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s); if (m) return m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
  m = /^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3,})[-/. ,]+(\d{2,4})$/.exec(s);
  if (m) {
    const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    let mo = +m[2]; if (Number.isNaN(mo)) mo = MON.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    let yr = +m[3]; if (yr < 100) yr += 2000;
    if (mo >= 1 && mo <= 12) return yr + "-" + String(mo).padStart(2, "0") + "-" + m[1].padStart(2, "0");
  }
  const d = new Date(s); return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}
function Expenses({ data, reload }) {
  const S = data.settings, money = moneyOf(S);
  const [f, setF] = useState(EMPTY_EX);
  const [editId, setEditId] = useState(null);
  const [errors, setErrors] = useState({});
  const [month, setMonth] = useState(ymOf(today()));
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const cats = useMemo(() => { const s = new Set(data.cats); data.expenses.forEach(x => s.add(x.cat)); return [...s].filter(Boolean); }, [data]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data.expenses.filter(x => (!month || ymOf(x.date) === month) && (!cat || x.cat === cat) && (!t || [x.cat, x.desc, x.to, x.ref].some(v => String(v ?? "").toLowerCase().includes(t))))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.created || 0) - (a.created || 0));
  }, [data.expenses, month, cat, q]);
  const total = rows.reduce((s, x) => s + num(x.amount), 0);
  const set = k => e => { setF(o => ({ ...o, [k]: e.target.value })); setErrors(o => ({ ...o, [k]: "" })); };
  const reset = () => { setEditId(null); setF(o => ({ ...EMPTY_EX, date: o.date })); setErrors({}); };

  async function submit(e) {
    e.preventDefault();
    const er = {}, amt = num(f.amount), c = f.cat.trim();
    if (!isISODate(f.date)) er.date = "Choose the date.";
    if (!c) er.cat = "Choose or type a category.";
    if (Number.isNaN(Number(String(f.amount).replace(/,/g, ""))) || amt <= 0) er.amount = "Please enter the amount.";
    setErrors(er); setErr(""); setMsg("");
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const fields = { date: f.date, cat: c, desc: f.desc.trim(), to: f.to.trim(), amount: amt, method: f.method, ref: f.ref.trim() };
      if (editId) {
        const old = data.expenses.find(x => x.id === editId) || {};
        await saveDoc("expense", editId, { ...old, ...fields });
        await logAction("Expense changed", `${old.cat} ${money(num(old.amount))} -> ${c} ${money(amt)} (${fields.desc})`);
        setMsg("Expense updated.");
      } else {
        const x = { id: uid(), created: Date.now(), ...fields };
        await saveDoc("expense", x.id, x);
        await logAction("Expense added", `${c}: ${money(amt)}${fields.desc ? " (" + fields.desc + ")" : ""}`);
        setMsg(`Expense of ${money(amt)} added.`);
      }
      await ensureCats([c], DEFAULT_CATS);
      reset(); await reload();
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }
  async function remove(x) {
    if (!window.confirm(`Delete this expense (${x.cat}, ${money(num(x.amount))})?${x.link ? "\nIt was made by Payroll, so the salary payment or advance is undone too." : ""}`)) return;
    setBusy(true); setErr("");
    try {
      await saveDocs([{ kind: "expense", id: x.id, deleted: true }]);
      await unlinkExpense(x);
      await logAction("Expense deleted", `${x.cat}: ${money(num(x.amount))} (${x.desc}, ${fmtDate(x.date)})`);
      if (editId === x.id) reset();
      await reload();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  async function importFile(e) {
    const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const grid = (await readSheetFile(file)).filter(r => r && r.some(c => String(c).trim()));
      const hi = Math.max(0, grid.slice(0, 10).findIndex(r => r.some(c => ALIASES.amount.map(key).includes(key(c)))));
      const map = {}; (grid[hi] || []).forEach((h, i) => { for (const k in ALIASES) if (map[k] == null && ALIASES[k].map(key).includes(key(h))) map[k] = i; });
      if (map.amount == null) throw new Error('Could not find an "Amount" column in this file.');
      const list = [];
      grid.slice(hi + 1).forEach(r => {
        const g = k => map[k] == null ? "" : String(r[map[k]] ?? "").trim(), amt = num(g("amount"));
        if (!amt) return;
        list.push({ id: uid(), created: Date.now(), date: anyDate(g("date")) || today(), cat: g("cat") || "Miscellaneous", desc: g("desc"), to: g("to"), amount: amt, method: g("method") || "Cash", ref: g("ref") });
      });
      await saveDocs(list.map(x => ({ kind: "expense", id: x.id, data: x })));
      await ensureCats(list.map(x => x.cat), DEFAULT_CATS);
      await logAction("Expenses imported", `${list.length} expense(s) from ${file.name}`);
      setMonth(""); setMsg(`Imported ${list.length} expenses.`); await reload();
    } catch (e2) { setErr(e2.message || "Could not read this file."); }
    finally { setBusy(false); }
  }
  const exportXlsx = () => {
    const list = data.expenses.filter(x => (!month || ymOf(x.date) === month) && (!cat || x.cat === cat)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (!list.length) { setErr("Nothing to export."); return; }
    const body = list.map(x => [fmtDate(x.date), x.cat, x.desc, x.to, x.method, x.ref || "", num(x.amount)]);
    body.push(["", "", "", "", "", "Total", list.reduce((s, x) => s + num(x.amount), 0)]);
    download(buildXlsx([["Date", "Category", "Description", "Paid To", "Paid By", "Receipt / Ref", "Amount"], ...body], [13, 20, 34, 20, 14, 14, 12], "Expenses"), "Expenses-" + (month || "All") + ".xlsx");
  };

  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      <form className="card" onSubmit={submit} noValidate>
        <h2>{editId ? "Edit expense" : "Add an expense"}</h2>
        <div className="form-grid">
          <Field label="Date" error={errors.date}><input type="date" value={f.date} onChange={set("date")} /></Field>
          <Field label="Category" error={errors.cat}><input list="catList" value={f.cat} onChange={set("cat")} placeholder="e.g. Utilities" /></Field>
          <Field label="Description"><input value={f.desc} onChange={set("desc")} placeholder="e.g. Electricity bill, November" /></Field>
          <Field label="Paid to"><input value={f.to} onChange={set("to")} /></Field>
          <Field label="Amount" error={errors.amount}><input inputMode="decimal" value={f.amount} onChange={set("amount")} /></Field>
          <Field label="Paid by"><select value={f.method} onChange={set("method")}>{[...new Set([...EXP_METHODS, f.method])].map(m => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Receipt / Ref no"><input value={f.ref} onChange={set("ref")} /></Field>
        </div>
        <datalist id="catList">{cats.map(c => <option key={c} value={c} />)}</datalist>
        <div className="row end mt">{editId && <button type="button" className="btn" onClick={reset}>Cancel edit</button>}<button className="btn primary" disabled={busy}>{busy ? "Saving..." : editId ? "Save changes" : "Add expense"}</button></div>
      </form>
      <div className="two wl">
        <div className="card">
          <div className="toolbar">
            <input type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="Month" />
            <select value={cat} onChange={e => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{cats.map(c => <option key={c}>{c}</option>)}</select>
            <input type="search" placeholder="Search..." value={q} onChange={e => setQ(e.target.value)} aria-label="Search expenses" />
            <span className="grow" />
            <label className="btn">Import Excel<input type="file" accept=".xlsx,.csv" hidden onChange={importFile} /></label>
            <button type="button" className="btn" onClick={exportXlsx}>Export to Excel</button>
          </div>
          {!data.expenses.length ? <p className="empty">No expenses yet. Add your first expense with the form above, or import an Excel sheet with columns like Date, Category, Description, Paid To, Amount.</p>
            : !rows.length ? <p className="empty">No expenses match these filters.</p> : (
            <table className="list responsive">
              <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Paid to</th><th>Paid by</th><th className="r">Amount</th><th></th></tr></thead>
              <tbody>{rows.map(x => (
                <tr key={x.id} className={editId === x.id ? "editing" : ""}>
                  <td data-label="Date" className="nw">{fmtDate(x.date)}</td><td data-label="Category">{x.cat}</td>
                  <td data-label="Description">{x.desc}{hasVal(x.ref) && <div className="muted small">Ref: {x.ref}</div>}</td><td data-label="Paid to">{x.to}</td><td data-label="Paid by">{x.method}</td>
                  <td data-label="Amount" className="r">{fmt(num(x.amount))}</td>
                  <td className="r actions">
                    <button className="btn sm" onClick={() => { setEditId(x.id); setF({ date: x.date, cat: x.cat, desc: x.desc || "", to: x.to || "", amount: String(x.amount), method: x.method || "Cash", ref: x.ref || "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>
                    <button className="btn sm danger" disabled={busy} onClick={() => remove(x)}>Delete</button>
                  </td>
                </tr>
              ))}
                <tr className="tot"><td colSpan={5}>Total ({rows.length} expense{rows.length === 1 ? "" : "s"})</td><td className="r">{money(total)}</td><td></td></tr>
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <h2>Totals by category</h2>
          <p className="muted small">{(month ? ymLabel(month) : "All dates") + (cat ? " · " + cat : "")}</p>
          <CatBars rows={rows} money={money} />{!rows.length && <p className="muted">No expenses in this period.</p>}
        </div>
      </div>
    </>
  );
}
