/* ================================================================
   Finance helpers - the same rules as the original app
   ================================================================ */
import { getDoc, listDocs, saveDoc, saveDocs } from "./docs.js";
import { loadSchool, loadStudents } from "./cfg.js";
import { MONTHS, daysBetween, fmt, hasVal, key, num, rc, realPay, skey, ymOf } from "./school.js";

export const ST_LABEL = { paid: "Paid", partial: "Partly paid", unpaid: "Unpaid", overdue: "Overdue", carried: "Carried forward" };
export const PAY_METHODS = ["Cash", "Bank deposit", "Online transfer", "Cheque"];
export const EXP_METHODS = ["Cash", "Bank transfer", "Cheque", "Online"];

export async function loadFinance() {
  const [school, students, records, expenses, plans] = await Promise.all([loadSchool(), loadStudents(), listDocs("feerec"), listDocs("expense"), listDocs("plan")]);
  return { ...school, students, records, expenses, plans };
}
export const moneyOf = S => n => (S.currency || "") + " " + fmt(n);

/* 1.2k / 3.4 L / 1.1 Cr for chart axes */
export const short = n => {
  const a = Math.abs(n), s = n < 0 ? "-" : "";
  if (a >= 1e7) return s + +(a / 1e7).toFixed(1) + " Cr";
  if (a >= 1e5) return s + +(a / 1e5).toFixed(1) + " L";
  if (a >= 1e3) return s + +(a / 1e3).toFixed(1) + "k";
  return s + Math.round(a);
};
/* months that have fee records, newest first (by when they were recorded) */
export function finMonths(records) {
  const m = new Map();
  records.forEach(r => { if (!m.has(r.month) || m.get(r.month) > (r.created || 0)) m.set(r.month, r.created || 0); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
/* late fine for a challan paid on a given date */
export function fineFor(rec, payDate) {
  const f = num(rec.fine); if (!f || !rec.dueDate || !(payDate > rec.dueDate)) return 0;
  if (rec.fineMode === "daily") { const d = daysBetween(rec.dueDate, payDate), cap = num(rec.fineCap); const v = d * f; return cap > 0 ? Math.min(cap, v) : v; }
  return f;
}
/* students with money owed, one line each */
export function dueByStudent(recs) {
  const m = new Map();
  recs.forEach(r => {
    const o = rc(r).out; if (o <= 0) return;
    const d = m.get(r.skey) || { r, amt: 0, months: [], due: "", n: 0 };
    d.amt += o; d.n++; d.months.push(r.month); if ((r.created || 0) >= (d.r.created || 0)) d.r = r; if (!d.due || r.dueDate > d.due) d.due = r.dueDate;
    m.set(r.skey, d);
  });
  return [...m.values()];
}
export function stmtData(records, k) {
  const recs = records.filter(r => r.skey === k).sort((a, b) => (a.created || 0) - (b.created || 0));
  return { recs, paid: recs.reduce((s, r) => s + rc(r).paid, 0), due: recs.reduce((s, r) => s + rc(r).out, 0), last: recs[recs.length - 1] };
}
export const allPayments = records => { const o = []; records.forEach(r => (r.payments || []).forEach(p => { if (realPay(p)) o.push(p); })); return o; };
export const phoneFor = (rec, students) => hasVal(rec.phone) ? rec.phone : (students.find(s => skey(s) === rec.skey)?.phone || "");

/* periods for the Overview: last 12 months, this year, last year, all time */
export function periods() {
  const now = new Date(), out = [];
  for (let i = 0; i < 12; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); out.push([d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), MONTHS[d.getMonth()] + " " + d.getFullYear() + (i === 0 ? " (this month)" : "")]); }
  out.push(["y:" + now.getFullYear(), "Year " + now.getFullYear()], ["y:" + (now.getFullYear() - 1), "Year " + (now.getFullYear() - 1)], ["all", "All time"]);
  return out;
}
export const inPeriod = (iso, p) => p === "all" ? true : p.startsWith("y:") ? String(iso).slice(0, 4) === p.slice(2) : ymOf(iso) === p;

/* take several receipt numbers in one go (same numbering as the original) */
export async function takeReceiptNos(n) {
  const s = (await getDoc("settings", "main")) || {};
  const start = parseInt(s.receiptNext, 10) || 1, prefix = s.receiptPrefix ?? "R-";
  await saveDoc("settings", "main", { ...s, receiptNext: String(start + n), receiptPrefix: prefix });
  return Array.from({ length: n }, (_, i) => prefix + (start + i));
}

/* add an expense category if the school doesn't have it yet */
export async function ensureCats(names, defaults) {
  const cur = await getDoc("cfg", "cats");
  const list = Array.isArray(cur) && cur.length ? cur : defaults.slice();
  const add = [...new Set(names.filter(Boolean))].filter(n => !list.some(c => key(c) === key(n)));
  if (add.length || !Array.isArray(cur)) await saveDoc("cfg", "cats", [...list, ...add]);
}

/* deleting an expense made by Payroll also undoes the salary payment / advance (same as the original) */
export async function unlinkExpense(x) {
  if (!x.link) return;
  const [kind, a, b] = x.link.split(":");
  if (kind === "pay") {
    const sh = await getDoc("payroll", a);
    if (sh?.rows?.[b]) { const rows = { ...sh.rows, [b]: { ...sh.rows[b], paidDate: "", method: "", expId: "" } }; await saveDoc("payroll", a, { ...sh, rows }); }
  }
  if (kind === "adv") await saveDocs([{ kind: "advance", id: a, deleted: true }]);
}
