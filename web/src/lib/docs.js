/* ================================================================
   The school's records live in ONE Supabase table, "docs".
   Each row is one record:  kind (student, feerec, att, ...), id, data (JSON).
   This is exactly the same format the original School Office app uses,
   so both apps can read each other's data and backups.
   Deleting writes a "deleted" marker (data = null) instead of removing the
   row, so other computers running the original app also see the deletion.
   ================================================================ */
import { api, getSession } from "./api.js";
import { uid } from "./school.js";

const PAGE = 1000;
const enc = encodeURIComponent;

/* all live records of one kind, e.g. listDocs("student") */
export async function listDocs(kind, extraFilter = "") {
  const out = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = await api(`/rest/v1/docs?select=id,data&kind=eq.${enc(kind)}&deleted=eq.false${extraFilter}&order=id.asc&limit=${PAGE}&offset=${offset}`) || [];
    rows.forEach(r => { if (r.data) out.push(r.data); });
    if (rows.length < PAGE) break;
  }
  return out;
}

/* like listDocs, but keeps each record's id: [{ id, data }] (for records whose data has no id inside, e.g. payroll months) */
export async function listDocsWithIds(kind) {
  const out = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = await api(`/rest/v1/docs?select=id,data&kind=eq.${enc(kind)}&deleted=eq.false&order=id.asc&limit=${PAGE}&offset=${offset}`) || [];
    rows.forEach(r => { if (r.data != null) out.push({ id: r.id, data: r.data }); });
    if (rows.length < PAGE) break;
  }
  return out;
}

/* records whose id starts with a prefix, e.g. attendance for one day: "2026-12-08|" */
export function listDocsByPrefix(kind, prefix) {
  return listDocs(kind, `&id=like.${enc(prefix.replace(/[*%_]/g, ""))}*`);
}

/* one record, or null */
export async function getDoc(kind, id) {
  const rows = await api(`/rest/v1/docs?select=data,deleted&kind=eq.${enc(kind)}&id=eq.${enc(id)}&limit=1`) || [];
  return rows.length && !rows[0].deleted ? rows[0].data : null;
}

/* several records by id, in one request per 100: returns Map(id -> data) for the ones that still exist */
export async function getDocsByIds(kind, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const list = ids.slice(i, i + 100).map(id => '"' + String(id).replace(/["\\]/g, "") + '"').join(",");
    const rows = await api(`/rest/v1/docs?select=id,data,deleted&kind=eq.${enc(kind)}&id=in.(${enc(list)})`) || [];
    rows.forEach(r => { if (!r.deleted && r.data) out.set(r.id, r.data); });
  }
  return out;
}

/* delete several records at once */
export async function deleteDocs(kind, ids) {
  for (let i = 0; i < ids.length; i += 250) {
    await api("/rest/v1/docs?on_conflict=kind,id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: ids.slice(i, i + 250).map(id => ({ kind, id: String(id), data: null, deleted: true }))
    });
  }
}

/* create or replace records: [{ kind, id, data }] or [{ kind, id, deleted: true }].
   Sent in groups of 250; each group is saved all together or not at all. */
export async function saveDocs(list, onProgress, size = 250) {
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size).map(d => ({ kind: d.kind, id: String(d.id), data: d.deleted ? null : d.data, deleted: !!d.deleted }));
    await api("/rest/v1/docs?on_conflict=kind,id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: chunk
    });
    if (onProgress) onProgress(Math.min(i + size, list.length), list.length);
  }
}
export const saveDoc = (kind, id, data) => saveDocs([{ kind, id, data }]);

export async function deleteDoc(kind, id) {
  await api("/rest/v1/docs?on_conflict=kind,id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: [{ kind, id: String(id), data: null, deleted: true }]
  });
}

/* Change log entry, shown in the original app under Setup > Change Log */
export async function logAction(action, detail) {
  const s = getSession();
  const entry = { id: uid(), ts: new Date().toISOString(), user: s?.email || "Admin", action, detail: String(detail || "") };
  try { await saveDoc("log", entry.id, entry); } catch { /* the log must never block real work */ }
}

/* Settings are a single record (settings/main). Only the fields we change are
   replaced; everything else the original app stored there is kept. */
export async function updateSettings(change) {
  const cur = (await getDoc("settings", "main")) || {};
  const next = { ...cur, ...change(cur) };
  await saveDoc("settings", "main", next);
  return next;
}

/* next receipt number, same numbering as the original app */
export async function takeReceiptNo() {
  let rno = "";
  await updateSettings(s => {
    const n = parseInt(s.receiptNext, 10) || 1;
    rno = (s.receiptPrefix ?? "R-") + n;
    return { receiptNext: String(n + 1), receiptPrefix: s.receiptPrefix ?? "R-" };
  });
  return rno;
}
