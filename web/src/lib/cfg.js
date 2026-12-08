/* ================================================================
   The school's settings and setup lists (cfg/<name> records),
   loaded together. Missing lists get the original app's defaults.
   ================================================================ */
import { getDoc, getDocsByIds, listDocs, saveDoc, saveDocs } from "./docs.js";
import { DEFAULT_CATS, DEFAULT_GRADING, withDefaults } from "./school.js";

export async function loadSchool() {
  const [settings, feeCols, calendar, concessions, structure, cats, logo, subjects, grading] = await Promise.all([
    getDoc("settings", "main"), getDoc("cfg", "feeCols"), getDoc("cfg", "calendar"), getDoc("cfg", "concessions"), getDoc("cfg", "structure"),
    getDoc("cfg", "cats"), getDoc("cfg", "logo"), getDoc("cfg", "subjects"), getDoc("cfg", "grading")
  ]);
  return {
    settings: withDefaults(settings),
    feeCols: Array.isArray(feeCols) ? feeCols : [],
    calendar: calendar && typeof calendar === "object" ? calendar : {},
    concessions: Array.isArray(concessions) ? concessions : [],
    structure: structure && typeof structure === "object" ? structure : {},
    cats: Array.isArray(cats) && cats.length ? cats : DEFAULT_CATS.slice(),
    logo: typeof logo === "string" ? logo : "",
    subjects: subjects && typeof subjects === "object" ? subjects : {},
    grading: Array.isArray(grading) && grading.length ? grading : DEFAULT_GRADING.slice()
  };
}

/* change one setup list starting from its newest saved copy */
export async function updateCfg(id, change, fallback) {
  const cur = await getDoc("cfg", id);
  const next = change(cur ?? (typeof fallback === "function" ? fallback() : fallback));
  await saveDoc("cfg", id, next);
  return next;
}

/* change many students at once; each starts from its newest saved copy.
   change(student) returns the new student, or null to leave it alone. */
export async function updateStudents(ids, change) {
  const latest = await getDocsByIds("student", ids);
  const out = [];
  latest.forEach((s, id) => { const n = change(s); if (n) out.push({ kind: "student", id, data: n }); });
  await saveDocs(out);
  return out.length;
}
export const loadStudents = async () => (await listDocs("student")).sort((a, b) => (a.seq || 0) - (b.seq || 0));
