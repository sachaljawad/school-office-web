/* ================================================================
   This month's fee for each student - the same rules as the original
   app: fee calendar (monthly / some months / one time), instalment
   plans, concessions and the automatic sibling discount.
   ================================================================ */
import { MONTHS, classRank, currentFeeMonth, hasVal, key, num } from "./school.js";

/* ctx = { settings, feeCols, calendar, concessions, structure, plans, rows } */
export function makeFeeCalc(ctx) {
  const S = ctx.settings || {};
  const feeCols = ctx.feeCols || [];
  const calendar = ctx.calendar || {};
  const concessions = ctx.concessions || [];
  const plans = ctx.plans || [];
  const rows = ctx.rows || [];
  const curMonth = String(S.feeMonth || currentFeeMonth()).trim();   // the original app defaults to this month too

  const billMonthNo = () => {
    const t = curMonth.toLowerCase();
    return MONTHS.findIndex(m => t.includes(m.toLowerCase()) || new RegExp("\\b" + m.slice(0, 3).toLowerCase() + "\\b").test(t)) + 1;
  };
  const monthNo = billMonthNo();
  const calOf = id => calendar[id] || { mode: "every", months: [] };
  const findFeeCol = name => feeCols.find(c => key(c.name) === key(name));

  function billable(r, col) {
    const v = num(r.fees?.[col.id]); if (!v) return 0;
    const c = calOf(col.id);
    if (c.mode === "months") return !monthNo || (c.months || []).includes(monthNo) ? v : 0;
    if (c.mode === "once") { const done = (r.onceDone || {})[col.id]; return !done || done === curMonth ? v : 0; }
    return v;
  }
  function planLines(r) {
    const out = [];
    plans.filter(p => p.studentId === r.id).forEach(p => {
      const billed = p.billed || [];
      let n = billed.indexOf(curMonth) + 1;
      if (!n) { if (billed.length >= p.count) return; n = billed.length + 1; }
      const each = Math.round(num(p.total) / p.count), amt = n === p.count ? num(p.total) - each * (p.count - 1) : each;
      out.push({ label: p.name + " (instalment " + n + " of " + p.count + ")", amount: amt, plan: p.id });
    });
    return out;
  }

  /* younger brothers and sisters: same father name and phone, not the highest class */
  const isActive = r => r.status !== "left";
  const famKey = r => { const p = String(r.phone || "").replace(/\D/g, "").slice(-10); return hasVal(r.father) && p.length >= 7 ? key(r.father) + "|" + p : ""; };
  const younger = new Set();
  const fam = new Map();
  rows.filter(isActive).forEach(r => { const k = famKey(r); if (k) { if (!fam.has(k)) fam.set(k, []); fam.get(k).push(r); } });
  fam.forEach(list => { if (list.length > 1) list.slice().sort((a, b) => classRank(b.cls) - classRank(a.cls)).slice(1).forEach(r => younger.add(r.id)); });

  function ruleFor(r) {
    const v = String(r.concession || "").trim();
    if (v) {
      const named = concessions.find(c => key(c.name) === key(v)); if (named) return named;
      const tuition = (findFeeCol("Tuition Fee") || feeCols[0] || {}).name;
      const m = /^(\d+(?:\.\d+)?)\s*%$/.exec(v);
      if (m) return { name: "Concession", kind: "pct", value: +m[1], target: tuition };
      if (num(v) > 0) return { name: "Concession", kind: "amt", value: num(v), target: "__total" };
      return null;
    }
    const auto = concessions.find(c => c.auto === "sibling");
    return auto && younger.has(r.id) ? auto : null;
  }
  const feeGross = r => feeCols.reduce((s, c) => s + billable(r, c), 0);
  function concessionOf(r) {
    const rule = ruleFor(r); if (!rule) return null;
    const col = rule.target === "__total" ? null : findFeeCol(rule.target);
    const base = rule.target === "__total" ? feeGross(r) : col ? billable(r, col) : 0;
    if (base <= 0) return null;
    const amt = rule.kind === "pct" ? Math.round(base * num(rule.value) / 100) : Math.min(num(rule.value), base);
    if (amt <= 0) return null;
    return { name: rule.name, label: "Less: " + rule.name + (rule.kind === "pct" ? " (" + num(rule.value) + "% of " + (col ? col.name : "total") + ")" : ""), amount: amt, target: col ? col.name : "" };
  }
  const rowGross = r => feeGross(r) + planLines(r).reduce((s, p) => s + p.amount, 0);
  const rowTotal = r => { const d = concessionOf(r); return rowGross(r) - (d ? d.amount : 0); };

  /* the lines printed on this month's challan */
  function feeLines(r) {
    const out = [];
    feeCols.forEach(c => {
      const v = billable(r, c);
      if (v || (S.showZero && calOf(c.id).mode === "every")) out.push({ label: c.name, amount: v, blank: !hasVal(r.fees?.[c.id]), col: true });
    });
    planLines(r).forEach(p => out.push({ label: p.label, amount: p.amount }));
    const d = concessionOf(r);
    if (d && S.showConcession) out.push({ label: d.label, amount: -d.amount, disc: true });
    else if (d) foldConcession(out, d);   // default: show only the fee after concession
    return out;
  }
  /* take the concession off the fee itself, so the total stays exactly the same */
  function foldConcession(lines, d) {
    let left = d.amount;
    const tuition = (findFeeCol("Tuition Fee") || feeCols[0] || {}).name;
    [d.target, tuition].concat(feeCols.map(c => c.name)).filter(Boolean).forEach(name => {
      if (left <= 0) return;
      const l = lines.find(x => x.col && x.label === name && x.amount > 0);
      if (!l) return;
      const take = Math.min(left, l.amount); l.amount -= take; left -= take;
    });
  }

  const isOff = (r, col) => num(r.fees?.[col.id]) > 0 && !billable(r, col);
  const autoName = r => (!hasVal(r.concession) && ruleFor(r)) ? ruleFor(r).name : "";
  function structureFor(cls) {
    const st = ctx.structure || {};
    const k = Object.keys(st).find(x => key(x) === key(cls));
    return k ? st[k] : null;
  }

  return { rowTotal, concessionOf, feeLines, planLines, isOff, autoName, calOf, structureFor, curMonth };
}
