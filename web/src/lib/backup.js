/* ================================================================
   Backup files: the same format as the original app's "Back up"
   button, so a backup made here can be restored there and back.
   ================================================================ */
import { api } from "./api.js";
import { download } from "./excel.js";
import { today } from "./school.js";

const LAST_KEY = "school-office-react.lastBackup";
export const lastBackupAt = () => { try { return +localStorage.getItem(LAST_KEY) || 0; } catch { return 0; } };

/* every live record in the database */
export async function allDocs(withData = true) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const rows = await api(`/rest/v1/docs?select=kind,id${withData ? ",data" : ""}&deleted=eq.false&order=kind.asc,id.asc&limit=1000&offset=${offset}`) || [];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

export async function downloadBackup() {
  const docs = (await allDocs()).filter(d => d.data != null).map(d => ({ kind: d.kind, id: d.id, data: d.data }));
  const snap = { app: "school-office", version: 3, savedAt: new Date().toISOString(), docs };
  download(new Blob([JSON.stringify(snap)], { type: "application/json" }), "School-Office-Backup-" + today() + ".json");
  try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch { /* ignore */ }
  return docs.length;
}
export const markBackedUp = () => { try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch { /* ignore */ } };
