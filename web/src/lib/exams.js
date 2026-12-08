/* ================================================================
   Exam results - the same rules as the original app.
   marks/<examId>|<class> = { examId, cls, subjects:[{name,total}], marks:{ studentId:{ subject:"45"|"A" } }, remarks:{} }
   ================================================================ */
import { DEFAULT_SUBJECTS, fmt, key, num, rollSort } from "./school.js";

export function subjectsFor(subjects, cls) {
  const k = Object.keys(subjects || {}).find(c => key(c) === key(cls));
  return (k ? subjects[k] : DEFAULT_SUBJECTS.map(n => ({ name: n, total: 100 }))).map(s => ({ ...s }));
}
export function rowScore(doc, id, passPct) {
  const m = (doc.marks || {})[id] || {}; let ob = 0, tot = 0, any = false, fail = false, absent = 0;
  const pass = num(passPct) / 100;
  doc.subjects.forEach(s => {
    const v = String(m[s.name] ?? "").trim(); if (!v) return;
    any = true; tot += num(s.total);
    if (/^a/i.test(v)) { absent++; fail = true; return; }
    ob += num(v); if (num(v) < num(s.total) * pass) fail = true;
  });
  return { ob, tot, any, fail, absent, pct: tot ? Math.round(ob / tot * 1000) / 10 : 0 };
}
export const gradeOf = (pct, grading) => grading.slice().sort((a, b) => b.min - a.min).find(x => pct >= num(x.min)) || { grade: "-", remark: "" };
export const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");

/* results of one class: students who have marks (and still study in that class, or have left) */
export function computeResults(doc, students, cls, passPct, grading) {
  if (!doc) return [];
  const isActive = r => r.status !== "left";
  const rows = students.filter(r => doc.marks?.[r.id] && (isActive(r) ? String(r.cls).trim() === cls : true)).sort(rollSort)
    .map(r => ({ r, ...rowScore(doc, r.id, passPct) })).filter(x => x.any);
  rows.forEach(x => { const g = gradeOf(x.pct, grading); x.grade = x.fail ? "F" : g.grade; x.remark = doc.remarks?.[x.r.id] || (x.fail ? "Needs to work harder; failed in one or more subjects" : g.remark); });
  const sorted = rows.slice().sort((a, b) => b.pct - a.pct);
  sorted.forEach((x, i) => { x.position = i && sorted[i - 1].pct === x.pct ? sorted[i - 1].position : i + 1; });
  return rows;
}
/* attendance % between two dates from att records */
export function attStats(attDocs, id, from, to) {
  const o = { P: 0, A: 0, L: 0, T: 0, days: 0, pct: 0 };
  attDocs.forEach(d => { if (d.holiday || d.date < from || d.date > to) return; const v = d.marks?.[id]; if (v) { o[v] = (o[v] || 0) + 1; o.days++; } });
  o.pct = o.days ? Math.round((o.P + o.T) / o.days * 100) : 0;
  return o;
}
export { fmt };
