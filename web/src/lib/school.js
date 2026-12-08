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
export const sessionStartGuess = () => { const d = new Date(); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return y + "-04-01"; };
export const MSG_EN = {
  waReminder: "Assalam-o-Alaikum {father},\n\nThis is a reminder that the school fee of {name} (Class {class}) amounting to {amount} for {months} is still unpaid. The due date was {due}.\n\nPlease pay at your earliest convenience. If you have already paid, kindly ignore this message.\n\nThank you,\n{school}",
  waReceipt: "Assalam-o-Alaikum {father},\n\nWe have received {paid} for {name} (Class {class}) for {month} on {date}.\nReceipt No: {receipt}\n{balance}\n\nThank you,\n{school}",
  waAbsent: "Assalam-o-Alaikum {father},\n\n{name} (Class {class}) is absent from school today, {date}. Please let us know the reason.\n\nThank you,\n{school}",
  waResult: "Assalam-o-Alaikum {father},\n\nResult of {name} (Class {class}) in {exam}:\nMarks: {obtained} out of {total} ({percent}%)\nGrade: {grade}  Position: {position}\n\n{school}"
};
export const MSG_UR = {
  waReminder: "السلام علیکم {father} صاحب،\n\nآپ کو یاد دہانی کرائی جاتی ہے کہ {name} (جماعت {class}) کی {months} کی فیس {amount} ابھی تک ادا نہیں ہوئی۔ آخری تاریخ {due} تھی۔\n\nبراہ کرم جلد از جلد فیس جمع کروا دیں۔ اگر آپ فیس ادا کر چکے ہیں تو اس پیغام کو نظر انداز کر دیں۔\n\nشکریہ\n{school}",
  waReceipt: "السلام علیکم {father} صاحب،\n\n{name} (جماعت {class}) کی {month} کی فیس {paid} مورخہ {date} کو وصول ہو گئی ہے۔\nرسید نمبر: {receipt}\n{balance}\n\nشکریہ\n{school}",
  waAbsent: "السلام علیکم {father} صاحب،\n\n{name} (جماعت {class}) آج مورخہ {date} اسکول سے غیر حاضر ہے۔ براہ کرم غیر حاضری کی وجہ سے آگاہ کریں۔\n\nشکریہ\n{school}",
  waResult: "السلام علیکم {father} صاحب،\n\n{exam} میں {name} (جماعت {class}) کا نتیجہ:\nحاصل کردہ نمبر: {obtained} / {total} ({percent}%)\nگریڈ: {grade}   پوزیشن: {position}\n\n{school}"
};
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
    receiptPrefix: "R-", receiptNext: "1", certNext: "1", backupDays: "7", pinHash: "", autoLockMin: "15",
    sessionStart: sessionStartGuess(), passPct: "33", salaryDays: "30", idValid: (now.getFullYear() + 1) + "-03-31",
    ...MSG_EN
  };
}
export const withDefaults = s => ({ ...defaultSettings(), ...(s || {}) });

/* change a student's fee; a changed one-time fee is charged again (same as the original) */
export function setFee(r, colId, v) {
  const next = { ...r, fees: { ...(r.fees || {}), [colId]: v } };
  if (r.onceDone && r.onceDone[colId]) { next.onceDone = { ...r.onceDone }; delete next.onceDone[colId]; }
  return next;
}
export const DEFAULT_CATS = ["Salaries", "Rent", "Utilities", "Stationery & Supplies", "Maintenance & Repairs", "Transport", "Events & Activities", "Staff Advances", "Miscellaneous"];
export const DEFAULT_GRADING = [
  { min: 80, grade: "A+", remark: "Excellent" }, { min: 70, grade: "A", remark: "Very Good" }, { min: 60, grade: "B", remark: "Good" },
  { min: 50, grade: "C", remark: "Fair" }, { min: 40, grade: "D", remark: "Needs improvement" }, { min: 33, grade: "E", remark: "Weak, work harder" }, { min: 0, grade: "F", remark: "Failed" }
];
export const DEFAULT_SUBJECTS = ["English", "Urdu", "Mathematics", "Science", "Islamiat", "Social Studies", "Computer"];
/* WhatsApp: Pakistani numbers to the international format wa.me needs */
export function waNumber(p) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "92" + d.slice(1);
  else if (d.length === 10 && d.startsWith("3")) d = "92" + d;
  return d.length >= 11 ? d : "";
}
export const fillTpl = (t, v) => String(t || "").replace(/\{(\w+)\}/g, (m, k) => v[k] != null ? v[k] : m);
export const waLink = (phone, msg) => { const n = waNumber(phone); return n ? "https://wa.me/" + n + "?text=" + encodeURIComponent(msg) : ""; };
export const ymLong = ym => { const [y, m] = String(ym).split("-"); return m ? MONTHS[+m - 1] + " " + y : ym; };
export const daysBetween = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 864e5);
/* resize a picture the user chose to a small image (keeps the database small) */
export function readImage(file, max, type) {
  return new Promise((res, rej) => {
    const rd = new FileReader();
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        const g = c.getContext("2d"); if (type !== "image/png") { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }
        g.drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL(type || "image/jpeg", 0.82));
      };
      img.onerror = () => rej(new Error("This file is not a picture the browser can read."));
      img.src = rd.result;
    };
    rd.onerror = () => rej(rd.error);
    rd.readAsDataURL(file);
  });
}
