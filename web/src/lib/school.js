/* ================================================================
   School rules and small helpers. These follow the original app
   exactly (same ids, same student keys, same fee status rules),
   so records made here look identical to records made there.
   ================================================================ */
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

let uidCounter = 0;
export const uid = () => Date.now().toString(36) + (uidCounter++ % 1296).toString(36).padStart(2, "0") + Math.random().toString(36).slice(2, 6);

export const num = v => { const n = parseFloat(String(v ?? "").replace(/[,\s]/g, "")); return Number.isFinite(n) ? n : 0; };
export const hasVal = v => String(v ?? "").trim() !== "";
export const fmt = n => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
export const key = s => String(s || "").toLowerCase().replace(/[^a-z0-9#]/g, "");
const pad = n => String(n).padStart(2, "0");
export const isoDate = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
export const today = () => isoDate(new Date());
export const shiftDay = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoDate(d); };
export const ymOf = iso => String(iso || "").slice(0, 7);
export const ymLabel = ym => { const [y, m] = String(ym).split("-"); return m ? MONTHS[+m - 1].slice(0, 3) + " " + y : ym; };
export const currentFeeMonth = () => { const d = new Date(); return MONTHS[d.getMonth()] + " " + d.getFullYear(); };
export function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? m[3] + "-" + MONTHS[+m[2] - 1].slice(0, 3) + "-" + m[1] : (iso || "");
}

/* ---------- classes ---------- */
export function classRank(c) {
  const k = key(c), pre = { playgroup: -5, pg: -5, nursery: -4, montessori: -3, prep: -2, kg: -2, kg1: -2, kg2: -1 };
  if (k in pre) return pre[k];
  const m = /\d+/.exec(String(c)); return m ? +m[0] : -6;
}
export const byClass = (a, b) => classRank(a) - classRank(b) || String(a).localeCompare(String(b), undefined, { numeric: true });
export const rollSort = (a, b) => (num(a.rollNo) - num(b.rollNo)) || String(a.rollNo).localeCompare(String(b.rollNo), undefined, { numeric: true }) || String(a.name).localeCompare(String(b.name));
export const classesOf = students => [...new Set(students.map(s => String(s.cls || "").trim()).filter(Boolean))].sort(byClass);

/* ---------- students ---------- */
export const isActive = s => s.status !== "left";
let seqCounter = 0;
export const newStudent = () => ({
  id: uid(), seq: Date.now() * 100 + (seqCounter++ % 100),
  challanNo: "", rollNo: "", name: "", father: "", cls: "", section: "", phone: "", concession: "", fees: {}
});
/* the key the original app uses to link a student to their fee records */
export const skey = r => hasVal(r.rollNo) ? "r:" + key(r.rollNo) + "|" + key(r.name) : "n:" + key(r.name) + "|" + key(r.father);

/* ---------- fees ---------- */
export const realPay = p => !p.adj;   // advance adjustments are book entries, not cash
export function rc(rec) {
  const paid = (rec.payments || []).reduce((s, p) => s + num(p.amount), 0);
  const due = num(rec.total) + num(rec.fineCharged);
  const bal = due - paid;
  let st;
  if (bal <= 0) st = "paid";
  else if (rec.carried) st = "carried";
  else if (paid > 0) st = "partial";
  else if (rec.dueDate && today() > rec.dueDate) st = "overdue";
  else st = "unpaid";
  return { paid, due, bal, st, out: st === "carried" || st === "paid" ? 0 : bal };
}
export const STATUS_LABEL = { paid: "Paid", partial: "Part paid", unpaid: "Unpaid", overdue: "Overdue", carried: "Carried to next" };
export const PAY_METHODS = ["Cash", "Bank deposit", "Online transfer", "Cheque"];
export const money = (n, cur = "Rs.") => cur + " " + fmt(n);

/* a fee record in the same shape the original app creates when it prints challans */
export function newFeeRecord(student, { month, items, dueDate, issueDate }) {
  const total = items.reduce((s, [, a]) => s + num(a), 0);
  return {
    id: uid(), month, skey: skey(student), created: Date.now(), fineCharged: 0, carried: false, payments: [],
    challanNo: student.challanNo || "", studentId: student.id,
    rollNo: student.rollNo || "", name: student.name || "", father: student.father || "", cls: student.cls || "", section: student.section || "", phone: student.phone || "",
    items: items.map(([l, a]) => [l, num(a)]), total, issueDate: issueDate || today(), dueDate: dueDate || "",
    fine: 0, fineMode: "fixed", fineCap: 0
  };
}

/* ---------- form checks ---------- */
export const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim());
export const isPhone = v => { const d = String(v).replace(/[\s\-()+]/g, ""); return /^\d{10,13}$/.test(d); };
export const isISODate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !Number.isNaN(new Date(v + "T00:00:00").getTime());

/* ---------- amounts in words (Pakistani style: lakh, crore) ---------- */
export function inWords(n) {
  n = Math.round(Math.abs(n));
  if (n === 0) return "Zero";
  const a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? " " + a[x % 10] : "");
  const three = x => (x >= 100 ? a[Math.floor(x / 100)] + " Hundred" + (x % 100 ? " " : "") : "") + (x % 100 ? two(x % 100) : "");
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const th = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push((crore >= 1000 ? inWords(crore) : three(crore)) + " Crore");
  if (lakh) parts.push(two(lakh) + " Lakh");
  if (th) parts.push(two(th) + " Thousand");
  if (n) parts.push(three(n));
  return parts.join(" ");
}
export const ymNow = () => ymOf(today());

/* The original app's default settings; saved settings are laid over these */
export function defaultSettings() {
  const now = new Date(), due = new Date(now.getTime() + 10 * 864e5);
  return {
    schoolName: "Your School Name", address: "School address, City", phone: "",
    bankName: "", branch: "", accTitle: "", accNo: "",
    feeMonth: MONTHS[now.getMonth()] + " " + now.getFullYear(), issueDate: isoDate(now), dueDate: isoDate(due),
    lateFine: "0", fineMode: "fixed", fineCap: "", startNo: "1001", currency: "Rs.",
    copies: "Bank Copy, School Copy, Student Copy",
    notes: "1. Fee must be paid on or before the due date.\n2. A fine will be charged after the due date.\n3. Please keep the student copy for your record.",
    showZero: false, showConcession: false, recordOnPrint: true, printLang: "en",
    receiptPrefix: "R-", receiptNext: "1", salaryDays: "30"
  };
}
export const withDefaults = s => ({ ...defaultSettings(), ...(s || {}) });
