import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { deleteDocs, getDoc, getDocsByIds, listDocs, logAction, saveDocs } from "../lib/docs.js";
import { usePrintDoc } from "../components/Print.jsx";
import { FeeItemModal, IdModal, ImportModal, PromoModal, downloadTemplate, exportStudents, readImport } from "../components/StudentTools.jsx";
import { makeFeeCalc } from "../lib/fees.js";
import { classesOf, fmt, hasVal, isActive, isPhone, key, newStudent, withDefaults } from "../lib/school.js";
import { Alert, ErrorBox, Loading, useAsync } from "../components/ui.jsx";

/* Same columns, in the same order, as the original app's spreadsheet */
const INFO_COLS = [
  { k: "challanNo", label: "Challan No", w: 95 },
  { k: "rollNo", label: "Roll / GR No", w: 95 },
  { k: "name", label: "Student Name", w: 180 },
  { k: "father", label: "Father Name", w: 170 },
  { k: "cls", label: "Class", w: 75 },
  { k: "section", label: "Section", w: 70 },
  { k: "phone", label: "Parent Phone", w: 125 },
  { k: "concession", label: "Concession", w: 150 }
];
const LOGGED = new Set(["name", "cls", "concession"]);   // changes to these go in the change log, like the original
const SAVE_DELAY = 800;

async function loadAll() {
  const [rows, settings, feeCols, calendar, concessions, structure, plans, logo] = await Promise.all([
    listDocs("student"), getDoc("settings", "main"), getDoc("cfg", "feeCols"), getDoc("cfg", "calendar"),
    getDoc("cfg", "concessions"), getDoc("cfg", "structure"), listDocs("plan"), getDoc("cfg", "logo")
  ]);
  rows.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  return {
    rows, settings: withDefaults(settings), feeCols: Array.isArray(feeCols) ? feeCols : [], calendar: calendar || {},
    concessions: Array.isArray(concessions) ? concessions : [], structure: structure || {}, plans, logo: typeof logo === "string" ? logo : ""
  };
}

const getVal = (r, k) => k.startsWith("fee:") ? (r.fees?.[k.slice(4)] ?? "") : (r[k] ?? "");
function withVal(r, k, v) {
  if (!k.startsWith("fee:")) return { ...r, [k]: v };
  const id = k.slice(4), next = { ...r, fees: { ...(r.fees || {}), [id]: v } };
  if (r.onceDone && r.onceDone[id]) { next.onceDone = { ...r.onceDone }; delete next.onceDone[id]; }   // a changed one-time fee is charged again
  return next;
}

export default function Students() {
  const { data, error, loading, reload } = useAsync(loadAll, []);
  if (loading && !data) return <Loading text="Loading students..." />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  return <Sheet initial={data} reload={reload} />;
}

function Sheet({ initial, reload }) {
  const nav = useNavigate();
  const [rows, setRows] = useState(initial.rows);
  const [q, setQ] = useState("");
  const [cls, setCls] = useState("");
  const [show, setShow] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [save, setSave] = useState({ state: "saved", msg: "" });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [tool, setTool] = useState(null);   // which dialog is open
  const [doc, printDoc] = usePrintDoc();

  const { feeCols, settings } = initial;
  const cols = useMemo(() => INFO_COLS.map(c => c.k).concat(feeCols.map(c => "fee:" + c.id)), [feeCols]);

  /* ---------- saving: changed cells are collected and sent together ---------- */
  const rowsRef = useRef(rows); rowsRef.current = rows;
  const dirty = useRef(new Map());     // id -> { keys:Set, isNew, ver }
  const logs = useRef([]);
  const timer = useRef(null);
  const saving = useRef(false);
  const ver = useRef(0);

  useEffect(() => { if (!dirty.current.size) setRows(initial.rows); }, [initial]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (saving.current) { timer.current = setTimeout(() => flush(), 300); return; }
    if (!dirty.current.size) return;
    saving.current = true; setSave({ state: "saving", msg: "" });
    const batch = new Map(dirty.current);
    try {
      const ids = [...batch.keys()];
      const latest = await getDocsByIds("student", ids);
      const out = [], gone = [];
      ids.forEach(id => {
        const d = batch.get(id), local = rowsRef.current.find(r => r.id === id);
        if (!local) return;
        const base = latest.get(id);
        if (!base && !d.isNew) { gone.push(local.name || "a student"); return; }
        // start from the newest saved copy and apply only the cells changed here
        let next = base ? { ...base } : { ...local };
        if (base) d.keys.forEach(k => { next = withVal(next, k, getVal(local, k)); });
        out.push({ kind: "student", id, data: next });
      });
      await saveDocs(out);
      const l = logs.current.splice(0);
      for (const e of l) await logAction(e.action, e.detail);
      batch.forEach((d, id) => { const cur = dirty.current.get(id); if (cur && cur.ver === d.ver) dirty.current.delete(id); });
      if (gone.length) setErr(`Not saved: ${gone.join(", ")} was deleted on another computer. Reload the page to see the latest list.`);
      setSave(dirty.current.size ? { state: "pending", msg: "" } : { state: "saved", msg: "" });
      if (dirty.current.size) timer.current = setTimeout(() => flush(), SAVE_DELAY);
    } catch (e) {
      setSave({ state: "error", msg: e.message });
    } finally { saving.current = false; }
  }, []);

  const markDirty = useCallback((id, k, isNew) => {
    const d = dirty.current.get(id) || { keys: new Set(), isNew: false, ver: 0 };
    if (k) d.keys.add(k);
    if (isNew) d.isNew = true;
    d.ver = ++ver.current;
    dirty.current.set(id, d);
    setSave({ state: "pending", msg: "" });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), SAVE_DELAY);
  }, [flush]);

  // save before leaving the page, and warn if the browser is closed with unsaved cells
  useEffect(() => {
    const warn = e => { if (dirty.current.size) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); flush(); };
  }, [flush]);

  /* ---------- fee rules and filters ---------- */
  const calc = useMemo(() => makeFeeCalc({ ...initial, rows }), [initial, rows]);
  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter(r => {
      if (show === "" && !isActive(r)) return false;
      if (show === "left" && isActive(r)) return false;
      if (cls && String(r.cls).trim() !== cls) return false;
      return !t || [r.name, r.father, r.rollNo, r.challanNo, r.cls, r.section].some(v => String(v ?? "").toLowerCase().includes(t));
    });
  }, [rows, q, cls, show]);
  const classes = useMemo(() => classesOf(rows), [rows]);
  const dupRolls = useMemo(() => {
    const seen = new Map(), dup = new Set();
    rows.filter(isActive).forEach(r => { if (!hasVal(r.rollNo)) return; const k = key(r.cls) + "|" + key(r.rollNo); if (seen.has(k)) { dup.add(r.id); dup.add(seen.get(k)); } else seen.set(k, r.id); });
    return dup;
  }, [rows]);
  const indexOf = useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows]);

  /* ---------- editing ---------- */
  const focusVal = useRef(null);
  const setCell = useCallback((id, k, v) => {
    setRows(rs => rs.map(r => r.id === id ? withVal(r, k, v) : r));
    markDirty(id, k);
  }, [markDirty]);

  const onFocus = useCallback(e => { focusVal.current = e.target.value; }, []);
  const onBlur = useCallback((id, k, v) => {
    const old = focusVal.current; focusVal.current = null;
    if (old === null || old === v) return;
    const r = rowsRef.current.find(x => x.id === id); if (!r) return;
    if (k.startsWith("fee:") || LOGGED.has(k)) {
      const label = k.startsWith("fee:") ? (feeCols.find(c => c.id === k.slice(4))?.name || "Fee") : INFO_COLS.find(c => c.k === k).label;
      logs.current.push({ action: "Student changed", detail: `${r.name || "New student"}: ${label} ${old || "(blank)"} -> ${v || "(blank)"}` });
    }
    if (k === "cls") {   // fill blank fees from the class fee structure, like the original
      const st = calc.structureFor(v); if (!st) return;
      let n = 0, next = r;
      feeCols.forEach(c => { if (hasVal(st[c.id]) && !hasVal(next.fees?.[c.id])) { next = withVal(next, "fee:" + c.id, st[c.id]); markDirty(id, "fee:" + c.id); n++; } });
      if (n) { setRows(rs => rs.map(x => x.id === id ? next : x)); setMsg(`Fees for class ${v} filled in from the fee structure.`); }
    }
  }, [calc, feeCols, markDirty]);

  const focusCell = (id, k) => requestAnimationFrame(() => {
    const el = document.querySelector(`[data-cell="${CSS.escape(id + "|" + k)}"]`);
    if (el) { el.focus(); el.select(); el.scrollIntoView({ block: "nearest" }); }
  });

  const addRow = useCallback((focus = true) => {
    let r = newStudent();
    if (cls) {
      r.cls = cls;
      const st = calc.structureFor(cls);
      if (st) feeCols.forEach(c => { if (hasVal(st[c.id])) r = withVal(r, "fee:" + c.id, st[c.id]); });
    }
    setRows(rs => [...rs, r]);
    markDirty(r.id, null, true);
    if (focus) { setQ(""); focusCell(r.id, "rollNo"); }
    return r;
  }, [cls, calc, feeCols, markDirty]);

  const onKeyDown = useCallback((e, id, k) => {
    if (e.key !== "Enter" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const i = visible.findIndex(r => r.id === id), up = e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey);
    const next = visible[i + (up ? -1 : 1)];
    if (next) focusCell(next.id, k);
    else if (!up && e.key === "Enter") { const r = addRow(false); focusCell(r.id, k); }
  }, [visible, addRow]);

  /* paste a block of cells copied from Excel */
  const onPaste = useCallback((e, id, k) => {
    let text = e.clipboardData.getData("text/plain").replace(/\r/g, "").replace(/\n+$/, "");
    if (!/[\t\n]/.test(text)) return;
    e.preventDefault();
    const lines = text.split("\n").map(l => l.split("\t"));
    const c0 = cols.indexOf(k), r0 = visible.findIndex(r => r.id === id);
    const targets = visible.slice(r0, r0 + lines.length).map(r => r.id);
    const added = [];
    while (targets.length < lines.length) { const r = newStudent(); if (cls) r.cls = cls; added.push(r); targets.push(r.id); }
    setRows(rs => {
      let out = [...rs, ...added];
      lines.forEach((cells, i) => {
        const idx = out.findIndex(r => r.id === targets[i]);
        let r = out[idx];
        cells.forEach((v, j) => { const kk = cols[c0 + j]; if (kk) r = withVal(r, kk, v.trim()); });
        out[idx] = r;
      });
      return out;
    });
    added.forEach(r => markDirty(r.id, null, true));
    lines.forEach((cells, i) => cells.forEach((_, j) => { const kk = cols[c0 + j]; if (kk) markDirty(targets[i], kk); }));
    setMsg(`Pasted ${lines.length} row(s).`);
  }, [cols, visible, cls, markDirty]);

  /* ---------- deleting ---------- */
  async function removeIds(ids, label) {
    setErr("");
    try {
      ids.forEach(id => dirty.current.delete(id));
      await deleteDocs("student", ids);
      await logAction(ids.length > 1 ? "Students deleted" : "Student deleted", label);
      setRows(rs => rs.filter(r => !ids.includes(r.id)));
      setSelected(s => { const n = new Set(s); ids.forEach(id => n.delete(id)); return n; });
      setMsg(ids.length > 1 ? `${ids.length} students deleted.` : "Student deleted.");
    } catch (e) { setErr(e.message); }
  }
  const delOne = useCallback(r => {
    if (hasVal(r.name) && !window.confirm(`Delete ${r.name}? (To keep their record, open Profile and mark them as "Left school" instead.)`)) return;
    removeIds([r.id], `${r.name || "Blank row"} (${r.cls || "-"})`);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  function delSelected() {
    if (!selected.size) { setErr("Tick the students you want to delete first."); return; }
    if (!window.confirm(`Delete ${selected.size} selected student(s)?`)) return;
    const ids = [...selected];
    removeIds(ids, `${ids.length} student(s): ` + rows.filter(r => selected.has(r.id)).map(r => r.name).join(", "));
  }
  const toggle = useCallback((id, on) => setSelected(s => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n; }), []);
  const allSel = visible.length > 0 && visible.every(r => selected.has(r.id));

  async function importFile(e) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    setErr(""); setMsg("");
    try { await flush(); setTool({ t: "import", res: await readImport(f, feeCols) }); } catch (e2) { setErr(e2.message || "Could not read this file."); }
  }
  async function toolDone(text) { setTool(null); setSelected(new Set()); await reload(); setMsg(text || ""); }
  async function clearAll() {
    if (!rows.length) return;
    if (!window.confirm(`Remove ALL ${rows.length} students from the list? (Settings are kept.) Export to Excel first if you need a copy.`)) return;
    setErr("");
    try {
      dirty.current.clear();
      await deleteDocs("student", rows.map(r => r.id));
      await logAction("All students removed", `${rows.length} student(s)`);
      await reload(); setSelected(new Set()); setMsg("All students removed.");
    } catch (e) { setErr(e.message); }
  }

  const openProfile = useCallback(async id => { await flush(); nav("/students/" + encodeURIComponent(id)); }, [flush, nav]);

  /* ---------- totals ---------- */
  const active = rows.filter(isActive);
  const monthTotal = active.reduce((s, r) => s + calc.rowTotal(r), 0);
  const startNo = parseInt(settings.startNo ?? "1001", 10) || 1;   // the original app starts at 1001
  const cur = settings.currency || "Rs.";

  return (
    <>
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <Alert kind="success" onClose={() => setMsg("")}>{msg}</Alert>
      {save.state === "error" && <Alert>Could not save your changes: {save.msg} <button className="btn sm" onClick={flush}>Try again</button></Alert>}

      {doc}
      <div className="card sheet-card">
        <div className="toolbar">
          <Link className="btn primary" to="/students/new" onClick={() => flush()}>+ New admission</Link>
          <label className="btn">Import Excel / CSV<input type="file" accept=".xlsx,.xlsm,.csv,.xls" hidden onChange={importFile} /></label>
          <button className="btn" onClick={() => rows.length ? exportStudents(rows, feeCols, calc, settings) : setErr("There are no students to export yet.")}>Export to Excel</button>
          <button className="btn" onClick={() => downloadTemplate(feeCols)}>Download blank template</button>
          <span className="sep" />
          <button className="btn" onClick={() => addRow()}>+ Quick add row</button>
          <button className="btn" onClick={async () => { await flush(); setTool({ t: "fee" }); }}>+ Add / set fee item</button>
          <button className="btn danger" onClick={delSelected}>Delete selected</button>
          <span className="grow" />
          <span className={"save-state " + save.state}>{{ saved: "All changes saved", pending: "Unsaved changes...", saving: "Saving...", error: "Not saved" }[save.state]}</span>
        </div>
        <div className="toolbar">
          <input type="search" placeholder="Search name, roll no..." value={q} onChange={e => setQ(e.target.value)} aria-label="Search students" />
          <select value={cls} onChange={e => setCls(e.target.value)} aria-label="Class">
            <option value="">All classes</option>
            {classes.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={show} onChange={e => setShow(e.target.value)} aria-label="Status">
            <option value="">Studying</option>
            <option value="left">Left school</option>
            <option value="all">All students</option>
          </select>
        </div>

        {rows.length === 0 ? (
          <div className="empty">
            <h3>No students yet</h3>
            <p>Add a student, type straight into a new row, or import a backup from the original app.</p>
            <div className="row" style={{ justifyContent: "center" }}>
              <button className="btn primary" onClick={() => addRow()}>+ Quick add row</button>
              <Link className="btn" to="/import">Import backup</Link>
            </div>
          </div>
        ) : (
          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th className="c" style={{ width: 34 }}><input type="checkbox" checked={allSel} aria-label="Select all shown"
                    onChange={e => setSelected(s => { const n = new Set(s); visible.forEach(r => e.target.checked ? n.add(r.id) : n.delete(r.id)); return n; })} /></th>
                  <th className="c">#</th>
                  {INFO_COLS.map(c => <th key={c.k} style={{ minWidth: c.w }}>{c.label}</th>)}
                  {feeCols.map(c => {
                    const cal = initial.calendar[c.id];
                    const ct = cal?.mode === "once" ? "One time" : cal?.mode === "months" ? "Some months" : "";
                    return <th key={c.id} className="fee" style={{ minWidth: 95 }}>{c.name}{ct && <div className="muted small">{ct}</div>}</th>;
                  })}
                  <th className="r" style={{ minWidth: 95 }}>This month</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {visible.map(r => (
                  <Row key={r.id} r={r} n={indexOf.get(r.id) + 1} feeCols={feeCols} startNo={startNo}
                    sel={selected.has(r.id)} dupRoll={dupRolls.has(r.id)} total={calc.rowTotal(r)} disc={calc.concessionOf(r)}
                    autoConc={calc.autoName(r)} offCols={feeCols.filter(c => calc.isOff(r, c)).map(c => c.id).join(",")}
                    concessions={initial.concessions}
                    onCell={setCell} onFocus={onFocus} onBlur={onBlur} onKeyDown={onKeyDown} onPaste={onPaste}
                    onToggle={toggle} onProfile={openProfile} onDelete={delOne} />
                ))}
              </tbody>
            </table>
            {visible.length === 0 && <p className="empty">No students match your search.</p>}
            <datalist id="concList">{initial.concessions.map(c => <option key={c.name} value={c.name} />)}</datalist>
          </div>
        )}

        <div className="toolbar sheet-foot">
          <span className="muted">
            {active.length} students studying{rows.length > active.length ? ` (${rows.length - active.length} left school)` : ""} · {visible.length} shown · {selected.size} selected
            {calc.curMonth ? ` · ${calc.curMonth} fee: ${cur} ${fmt(monthTotal)}` : ""}
          </span>
          <span className="grow" />
          <button className="btn" onClick={() => setTool({ t: "id" })}>Print ID cards</button>
          <button className="btn" onClick={async () => { await flush(); classes.length ? setTool({ t: "promo" }) : setErr("Add students with classes first."); }}>Year-end promotion</button>
          <button className="btn danger" onClick={clearAll}>Clear all students</button>
          <button className="btn" onClick={async () => { await flush(); reload(); }}>Reload</button>
        </div>
        <p className="muted small">Tip: copy a block of cells from Excel and paste it into any cell here. Press Enter to move down. Changes save automatically.</p>
      </div>
      {tool?.t === "import" && <ImportModal res={tool.res} existing={rows} onClose={() => setTool(null)} onDone={toolDone} />}
      {tool?.t === "fee" && <FeeItemModal feeCols={feeCols} rows={rows} selected={selected} defClass={cls} onClose={() => setTool(null)} onDone={toolDone} />}
      {tool?.t === "id" && <IdModal rows={rows} selected={selected} S={settings} logo={initial.logo} printDoc={printDoc} onClose={() => setTool(null)} onDone={() => setTool(null)} />}
      {tool?.t === "promo" && <PromoModal rows={rows} feeCols={feeCols} structure={initial.structure} onClose={() => setTool(null)} onDone={toolDone} />}
    </>
  );
}

const Row = memo(function Row({ r, n, feeCols, startNo, sel, dupRoll, total, disc, autoConc, offCols, onCell, onFocus, onBlur, onKeyDown, onPaste, onToggle, onProfile, onDelete }) {
  const off = new Set(offCols ? offCols.split(",") : []);
  const cell = (k, extra = {}) => {
    const v = getVal(r, k);
    return (
      <input {...extra} size={4} data-cell={r.id + "|" + k} value={v} aria-label={k}
        onChange={e => onCell(r.id, k, e.target.value)} onFocus={onFocus} onBlur={e => onBlur(r.id, k, e.target.value)}
        onKeyDown={e => onKeyDown(e, r.id, k)} onPaste={e => onPaste(e, r.id, k)} />
    );
  };
  const phoneBad = hasVal(r.phone) && !isPhone(r.phone);
  return (
    <tr className={(sel ? "sel " : "") + (isActive(r) ? "" : "left")}>
      <td className="c"><input type="checkbox" checked={sel} onChange={e => onToggle(r.id, e.target.checked)} aria-label={"Select " + (r.name || "row")} /></td>
      <td className="c muted">{n}</td>
      <td>{cell("challanNo", { placeholder: String(startNo + n - 1) })}</td>
      <td className={dupRoll ? "bad" : ""} title={dupRoll ? "Another student in this class has the same roll no" : undefined}>{cell("rollNo")}</td>
      <td className={!hasVal(r.name) && hasVal(r.father) ? "bad" : ""}>{cell("name")}</td>
      <td>{cell("father")}</td>
      <td>{cell("cls")}</td>
      <td>{cell("section")}</td>
      <td className={phoneBad ? "bad" : ""} title={phoneBad ? "This does not look like a phone number" : undefined}>{cell("phone", { inputMode: "tel" })}</td>
      <td>{cell("concession", { list: "concList", placeholder: autoConc ? autoConc + " (auto)" : "" })}</td>
      {feeCols.map(c => (
        <td key={c.id} className={"num" + (off.has(c.id) ? " off" : "")} title={off.has(c.id) ? "Not charged this month" : undefined}>{cell("fee:" + c.id, { inputMode: "decimal" })}</td>
      ))}
      <td className="total" title={disc ? `${disc.label}: -${fmt(disc.amount)}` : undefined}>
        {fmt(total)}{disc && <div className="muted small">-{fmt(disc.amount)} off</div>}
      </td>
      <td className="c nw">
        <button className="btn sm" onClick={() => onProfile(r.id)}>Profile</button>
        {!isActive(r) && <span className="pill carried">Left</span>}
        <button className="x-del" title="Delete student" aria-label={"Delete " + (r.name || "row")} onClick={() => onDelete(r)}>×</button>
      </td>
    </tr>
  );
});
