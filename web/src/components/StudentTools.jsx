import { useState } from "react";
import { getDocsByIds, logAction, saveDocs } from "../lib/docs.js";
import { updateCfg, updateStudents } from "../lib/cfg.js";
import { downloadBackup } from "../lib/backup.js";
import { INFO_COLS, PROFILE_COLS, gridToStudents, nextClass } from "../lib/students.js";
import { buildXlsx, cellOut, download, readSheetFile } from "../lib/excel.js";
import { byClass, classesOf, fmtDate, hasVal, isActive, isISODate, key, num, rollSort, setFee, today, uid } from "../lib/school.js";
import { IdCardsDoc } from "./Documents.jsx";
import { Alert, Field, Modal } from "./ui.jsx";
import { updateSettings } from "../lib/docs.js";

/* ---------- Excel export and blank template (same columns as the original) ---------- */
export function exportStudents(rows, feeCols, calc, S) {
  const head = INFO_COLS.map(c => c.label).concat(feeCols.map(c => c.name), ["This month total"], PROFILE_COLS.map(c => c.label));
  const body = rows.map(r => INFO_COLS.map(c => cellOut(r[c.k])).concat(feeCols.map(c => cellOut(r.fees?.[c.id])), [calc.rowTotal(r)],
    PROFILE_COLS.map(c => c.k === "status" ? (isActive(r) ? "Studying" : "Left") : c.date ? fmtDate(r[c.k]) : (r[c.k] || ""))));
  const widths = INFO_COLS.map(c => c.xw).concat(feeCols.map(() => 14), [12], PROFILE_COLS.map(() => 14));
  const month = (S.feeMonth || "students").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-");
  download(buildXlsx([head, ...body], widths, "Students"), "Students-Fees-" + month + ".xlsx");
}
export function downloadTemplate(feeCols) {
  download(buildXlsx([INFO_COLS.map(c => c.label).concat(feeCols.map(c => c.name))], INFO_COLS.map(c => c.xw).concat(feeCols.map(() => 14)), "Students"), "Students-Template.xlsx");
}

/* ---------- import: read the file, then ask whether to replace or add ---------- */
export async function readImport(file, feeCols) {
  if (/\.xls$/i.test(file.name)) throw new Error("Old .xls files aren't supported. In Excel use File > Save As > Excel Workbook (.xlsx), then import that.");
  const res = gridToStudents(await readSheetFile(file), feeCols);
  if (!res.rows.length) throw new Error("No student rows found under the header row.");
  return { ...res, fileName: file.name };
}
export function ImportModal({ res, existing, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function apply(mode) {
    setBusy(true); setErr("");
    try {
      await updateCfg("feeCols", cur => { const list = [...(cur || [])]; res.feeCols.forEach(c => { if (!list.some(x => x.id === c.id || key(x.name) === key(c.name))) list.push(c); }); return list; }, []);
      let seq = Date.now() * 100;
      const docs = res.rows.map(r => ({ kind: "student", id: r.id, data: { ...r, seq: seq++ } }));
      if (mode === "replace") docs.push(...existing.map(s => ({ kind: "student", id: s.id, deleted: true })));
      await saveDocs(docs);
      await logAction("Students imported", `${res.rows.length} student(s), ${mode === "append" ? "added to the list" : "replaced the list"}`);
      onDone(`Imported ${res.rows.length} students.${res.newCols.length ? " New fee items: " + res.newCols.join(", ") : ""}`);
    } catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal title="Import students" onClose={onClose}>
      <p>Found <b>{res.rows.length}</b> students in <b>{res.fileName}</b>.{res.newCols.length > 0 && <><br />New fee items: {res.newCols.join(", ")}.</>}{existing.length > 0 && <><br />You already have {existing.length} students in the app.</>}</p>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <div className="row end">
        <button className="btn" onClick={onClose}>Cancel</button>
        {existing.length > 0 && <button className="btn" disabled={busy} onClick={() => apply("append")}>Add to current list</button>}
        <button className={"btn " + (existing.length ? "danger" : "primary")} disabled={busy} onClick={() => { if (!existing.length || window.confirm(`Replace all ${existing.length} current students with the ${res.rows.length} from the file?`)) apply("replace"); }}>{existing.length ? "Replace current list" : "Import"}</button>
      </div>
    </Modal>
  );
}

/* ---------- add a fee item, or set an amount for many students ---------- */
export function FeeItemModal({ feeCols, rows, selected, defClass, onClose, onDone }) {
  const active = rows.filter(isActive), classes = classesOf(active);
  const [f, setF] = useState({ col: "__new", name: "", amount: "", scope: selected.size ? "selected" : defClass ? "class" : "all", cls: defClass || classes[0] || "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => setF(o => ({ ...o, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    if (f.col === "__new" && !f.name.trim()) { setErr("Please type a name for the new fee item."); return; }
    if (hasVal(f.amount) && num(f.amount) < 0) { setErr("The amount cannot be negative."); return; }
    setBusy(true); setErr("");
    try {
      let col = feeCols.find(c => c.id === f.col);
      if (f.col === "__new") {
        const name = f.name.trim();
        const list = await updateCfg("feeCols", cur => (cur || []).some(c => key(c.name) === key(name)) ? cur : [...(cur || []), { id: uid(), name }], []);
        col = list.find(c => key(c.name) === key(name));
      }
      let count = 0;
      if (hasVal(f.amount)) {
        const amt = f.amount.trim();
        const ids = active.filter(r => f.scope === "all" || (f.scope === "selected" && selected.has(r.id)) || (f.scope === "class" && String(r.cls).trim() === f.cls) || (f.scope === "empty" && !hasVal(r.fees?.[col.id]))).map(r => r.id);
        count = await updateStudents(ids, s => setFee(s, col.id, amt));
        await logAction("Fee set", `${col.name} = ${amt} for ${count} student(s)`);
      }
      onDone(hasVal(f.amount) ? `"${col.name}" set to ${f.amount.trim()} for ${count} student(s).` : `"${col.name}" column added.`);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <Modal title="Add or set a fee item" onClose={onClose}>
      <p className="muted">Create a new fee item (e.g. Exam Fee, Fine) or set the amount of an existing one for some or all students.</p>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Fee item"><select value={f.col} onChange={set("col")}><option value="__new">+ New fee item...</option>{feeCols.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        {f.col === "__new" && <Field label="New item name"><input value={f.name} onChange={set("name")} placeholder="e.g. Exam Fee" autoFocus /></Field>}
        <Field label="Amount" hint="Leave blank to only add the column."><input inputMode="decimal" value={f.amount} onChange={set("amount")} /></Field>
        <Field label="Set it for"><select value={f.scope} onChange={set("scope")}>
          <option value="all">All studying students</option>{selected.size > 0 && <option value="selected">Selected students ({selected.size})</option>}
          <option value="class">One class</option><option value="empty">Only students where it is blank</option>
        </select></Field>
        {f.scope === "class" && <Field label="Class"><select aria-label="Class for this fee" value={f.cls} onChange={set("cls")}>{classes.map(c => <option key={c} value={c}>{c}</option>)}</select></Field>}
        <div className="row end wide"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Apply</button></div>
      </form>
    </Modal>
  );
}

/* ---------- student ID cards ---------- */
export function IdModal({ rows, selected, S, logo, onClose, printDoc, onDone }) {
  const active = rows.filter(isActive), classes = classesOf(active);
  const [who, setWho] = useState(selected.size ? "selected" : "all");
  const [valid, setValid] = useState(S.idValid || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!isISODate(valid)) { setErr("Choose the 'valid till' date."); return; }
    const list = active.filter(r => who === "all" || (who === "selected" && selected.has(r.id)) || (who.startsWith("class:") && String(r.cls).trim() === who.slice(6))).sort((a, b) => byClass(a.cls, b.cls) || rollSort(a, b));
    if (!list.length) { setErr("Nobody to print."); return; }
    setBusy(true);
    try {
      if (valid !== S.idValid) await updateSettings(() => ({ idValid: valid }));
      const photos = await getDocsByIds("photo", list.map(r => r.id));
      printDoc(<IdCardsDoc S={{ ...S, idValid: valid }} logo={logo} people={list} type="student" photos={photos} />, "portrait");
      await logAction("ID cards printed", `${list.length} student card(s)`);
      onDone();
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <Modal title="Print student ID cards" onClose={onClose}>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Print cards for"><select value={who} onChange={e => setWho(e.target.value)}>
          {selected.size > 0 && <option value="selected">Selected students ({selected.size})</option>}
          <option value="all">All students ({active.length})</option>
          {classes.map(c => <option key={c} value={"class:" + c}>Class {c} ({active.filter(r => String(r.cls).trim() === c).length})</option>)}
        </select></Field>
        <Field label="Valid till"><input type="date" value={valid} onChange={e => setValid(e.target.value)} /></Field>
        <p className="muted small wide">10 cards fit on one A4 page. Add photos in each student's profile.</p>
        <div className="row end wide"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Print</button></div>
      </form>
    </Modal>
  );
}

/* ---------- year-end promotion ---------- */
export function PromoModal({ rows, feeCols, structure, onClose, onDone }) {
  const active = rows.filter(isActive), classes = classesOf(active);
  const [map, setMap] = useState(() => Object.fromEntries(classes.map(c => [c, nextClass(c)])));
  const [leaving, setLeaving] = useState(() => new Set());
  const [pct, setPct] = useState("");
  const [cols, setCols] = useState(() => new Set(feeCols.filter(c => /tuition|monthly/i.test(c.name)).map(c => c.id)));
  const hasStruct = Object.keys(structure).length > 0;
  const [useStruct, setUseStruct] = useState(hasStruct);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (hasVal(pct) && !(num(pct) >= 0)) { setErr("The fee increase must be a number."); return; }
    const p = num(pct), nLeave = active.filter(r => leaving.has(String(r.cls).trim())).length;
    if (!window.confirm(`Promote ${active.length - nLeave} students${nLeave ? ` and mark ${nLeave} passed-out students as 'Left school'` : ""}${p ? `, with a ${p}% fee increase` : ""}?\n\nA backup file is downloaded first, just in case.`)) return;
    setBusy(true); setErr("");
    try {
      await downloadBackup();   // the original also refuses to promote without a fresh backup
      const up = v => hasVal(v) && num(v) ? String(Math.round(num(v) * (1 + p / 100) / 10) * 10) : v;
      let st = structure;
      if (p) st = await updateCfg("structure", cur => { const o = JSON.parse(JSON.stringify(cur || {})); Object.values(o).forEach(s => cols.forEach(id => { if (hasVal(s[id])) s[id] = up(s[id]); })); return o; }, {});
      const sk = cls => Object.keys(st).find(k => key(k) === key(cls));
      await updateStudents(active.map(r => r.id), r0 => {
        if (r0.status === "left") return null;
        const c = String(r0.cls).trim();
        if (leaving.has(c)) return { ...r0, status: "left", leftDate: today(), leftReason: r0.leftReason || "Passed out" };
        let r = { ...r0, cls: map[c] ?? r0.cls };
        if (useStruct && sk(r.cls)) feeCols.forEach(col => { const v = st[sk(r.cls)][col.id]; if (hasVal(v) && r.fees?.[col.id] !== v) r = setFee(r, col.id, v); });
        else if (p) cols.forEach(id => { const v = up(r.fees?.[id]); if (v !== r.fees?.[id]) r = setFee(r, id, v); });
        return r;
      });
      await logAction("Year-end promotion", `${active.length - nLeave} promoted${nLeave ? `, ${nLeave} passed out` : ""}${p ? `, fees +${p}%` : ""}`);
      onDone(`Promotion done.${nLeave ? ` ${nLeave} passed-out students marked as left.` : ""} Remember to set the new fee month in Setup.`);
    } catch (e2) { setErr("Promotion was not done: " + e2.message); setBusy(false); }
  }
  return (
    <Modal title="Year-end promotion" onClose={onClose}>
      <p className="muted">Moves every student to the next class. Check the "promote to" names, and tick the classes that are leaving the school. A backup is downloaded first, just in case.</p>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <form onSubmit={submit} noValidate>
        <div className="scroll-box">
          <div className="promo-row muted small"><span>Current class</span><span></span><span>Promote to</span><span>Leaving school</span></div>
          {classes.map(c => (
            <div className="promo-row" key={c}>
              <span><b>Class {c}</b> <span className="muted small">({active.filter(r => String(r.cls).trim() === c).length} students)</span></span><span>→</span>
              <input aria-label={"Promote class " + c + " to"} value={map[c]} disabled={leaving.has(c)} onChange={e => setMap(m => ({ ...m, [c]: e.target.value }))} />
              <label className="check"><input type="checkbox" checked={leaving.has(c)} onChange={e => setLeaving(s => { const n = new Set(s); e.target.checked ? n.add(c) : n.delete(c); return n; })} /> Passed out</label>
            </div>
          ))}
        </div>
        <div className="form-grid mt">
          <Field label="Increase fees by (%)"><input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} placeholder="0 = no increase" /></Field>
        </div>
        <div className="chips mt">{feeCols.filter(c => !/arrear/i.test(c.name)).map(c => <label key={c.id} className="check"><input type="checkbox" checked={cols.has(c.id)} onChange={e => setCols(s => { const n = new Set(s); e.target.checked ? n.add(c.id) : n.delete(c.id); return n; })} /> {c.name}</label>)}</div>
        {hasStruct && <label className="check mt"><input type="checkbox" checked={useStruct} onChange={e => setUseStruct(e.target.checked)} /> Set each student's fees from the fee structure of their new class</label>}
        <div className="row end mt"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? "Working..." : "Promote students"}</button></div>
      </form>
    </Modal>
  );
}
