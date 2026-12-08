/* ================================================================
   Student import / export, promotion - same rules as the original
   ================================================================ */
import { key, hasVal, newStudent, setFee, uid } from "./school.js";

export const INFO_COLS = [
  { k: "challanNo", label: "Challan No", xw: 13 }, { k: "rollNo", label: "Roll / GR No", xw: 14 }, { k: "name", label: "Student Name", xw: 26 },
  { k: "father", label: "Father Name", xw: 24 }, { k: "cls", label: "Class", xw: 10 }, { k: "section", label: "Section", xw: 10 },
  { k: "phone", label: "Parent Phone", xw: 16 }, { k: "concession", label: "Concession", xw: 16 }
];
export const PROFILE_COLS = [
  { k: "gender", label: "Gender" }, { k: "dob", label: "Date of Birth", date: true }, { k: "bform", label: "B-Form / CNIC" },
  { k: "admDate", label: "Admission Date", date: true }, { k: "admClass", label: "Admitted in Class" }, { k: "prevSchool", label: "Previous School" },
  { k: "address", label: "Address" }, { k: "fatherCnic", label: "Father CNIC" }, { k: "blood", label: "Blood Group" },
  { k: "status", label: "Status" }, { k: "leftDate", label: "Leaving Date", date: true }, { k: "leftReason", label: "Reason for Leaving" }, { k: "conduct", label: "Conduct" }
];
const ALIASES = {
  challanNo: ["challan no", "challan", "challan number", "challan #", "voucher no", "voucher", "voucher number", "invoice no", "challan id"],
  rollNo: ["roll no", "roll", "roll number", "gr no", "gr", "gr number", "reg no", "registration no", "registration number", "registration", "admission no", "adm no", "student id", "id", "enrollment no"],
  name: ["student name", "name", "student", "name of student", "student's name"],
  father: ["father name", "father's name", "fathers name", "father", "guardian", "guardian name", "parent name", "f name", "father/guardian name", "father / guardian"],
  cls: ["class", "grade", "class name", "standard"], section: ["section", "sec"],
  phone: ["parent phone", "phone", "phone no", "mobile", "mobile no", "mobile number", "contact", "contact no", "cell", "cell no", "whatsapp", "whatsapp no", "father phone", "father mobile", "father contact", "guardian phone", "parent mobile", "parent contact"],
  concession: ["concession", "discount", "scholarship", "fee concession", "discount type"],
  gender: ["gender", "sex"], dob: ["date of birth", "dob", "birth date", "d.o.b"], bform: ["b-form", "bform", "b form", "b-form no", "cnic", "student cnic"],
  admDate: ["admission date", "date of admission", "adm date"], admClass: ["admitted in class", "admission class"], prevSchool: ["previous school", "last school"],
  address: ["address", "home address", "residential address"], fatherCnic: ["father cnic", "father's cnic", "guardian cnic"], blood: ["blood group", "blood"],
  status: ["status"], leftDate: ["leaving date", "date of leaving", "left on"], leftReason: ["reason for leaving", "leaving reason"], conduct: ["conduct", "character"]
};
const IGNORE = new Set(["total", "total amount", "grand total", "total fee", "total fees", "net total", "payable", "amount payable", "sr", "sr no", "s no", "s#", "sr#", "#", "serial", "serial no", "no", "this month total"].map(key));
const ALIAS_MAP = {}; for (const k in ALIASES) ALIASES[k].forEach(a => { ALIAS_MAP[key(a)] = k; });
const DATE_KEYS = new Set(PROFILE_COLS.filter(c => c.date).map(c => c.k));

const pad = n => String(n).padStart(2, "0");
export function anyDate(v) {
  const s = String(v ?? "").trim(); if (!s) return "";
  if (/^\d+(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5).toISOString().slice(0, 10);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s); if (m) return m[1] + "-" + pad(m[2]) + "-" + pad(m[3]);
  m = /^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3,})[-/. ,]+(\d{2,4})$/.exec(s);
  if (m) {
    const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    let mo = +m[2]; if (Number.isNaN(mo)) mo = MON.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    let y = +m[3]; if (y < 100) y += 2000;
    if (mo >= 1 && mo <= 12) return y + "-" + pad(mo) + "-" + pad(m[1]);
  }
  const d = new Date(s); return Number.isNaN(d.getTime()) ? "" : d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
/* one cell from a sheet into a student */
export function setVal(row, k, v) {
  if (k.startsWith("fee:")) return setFee(row, k.slice(4), v);
  if (k === "status") return { ...row, status: /left|passed|struck|withdrawn/i.test(v) ? "left" : "" };
  if (DATE_KEYS.has(k)) return { ...row, [k]: anyDate(v) || v };
  return { ...row, [k]: v };
}
/* a sheet (rows of cells) into students; columns that are not student details become fee items */
export function gridToStudents(grid, feeCols0) {
  grid = grid.filter(r => r && r.some(c => String(c).trim() !== ""));
  if (!grid.length) throw new Error("The sheet is empty.");
  let hi = grid.slice(0, 10).findIndex(r => r.some(c => ALIAS_MAP[key(c)] === "name"));
  if (hi < 0) hi = 0;
  const map = [], feeCols = [...feeCols0], newCols = [], used = new Set();
  grid[hi].forEach((h, i) => {
    const k = key(h);
    if (!k || IGNORE.has(k)) { map[i] = null; return; }
    const info = ALIAS_MAP[k];
    if (info && !used.has(info)) { map[i] = info; used.add(info); return; }
    let col = feeCols.find(c => key(c.name) === k);
    if (!col) { col = { id: uid(), name: String(h).trim() }; feeCols.push(col); newCols.push(col.name); }
    map[i] = "fee:" + col.id;
  });
  if (!used.has("name")) throw new Error('Could not find a "Student Name" column. Make sure the first row has headings like: Roll No, Student Name, Father Name, Class, Tuition Fee...');
  const rows = grid.slice(hi + 1).map(cells => {
    let r = newStudent();
    map.forEach((k, i) => { if (k) r = setVal(r, k, String(cells[i] ?? "").trim()); });
    return r;
  }).filter(r => hasVal(r.name) || hasVal(r.rollNo) || Object.values(r.fees).some(hasVal));
  return { rows, feeCols, newCols };
}
/* the class a student moves to at year end */
export function nextClass(c) {
  const s = String(c).trim(), k = key(s);
  const named = { playgroup: "Nursery", pg: "Nursery", nursery: "Prep", prep: "1", kg: "1", kg1: "KG-2", kg2: "1", montessori: "1" };
  if (named[k]) return named[k];
  const m = /^(.*?)(\d+)(\D*)$/.exec(s);
  return m ? m[1] + (+m[2] + 1) + m[3] : s;
}
export const initials = n => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();
