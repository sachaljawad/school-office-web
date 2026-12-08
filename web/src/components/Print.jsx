import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { fmtDate, hasVal, today } from "../lib/school.js";

/* Sets the paper size and margins for printing (A4 portrait / landscape) */
export function PageSize({ orient = "portrait", margin = "10mm" }) {
  useEffect(() => {
    let el = document.getElementById("page-size");
    if (!el) { el = document.createElement("style"); el.id = "page-size"; document.head.appendChild(el); }
    const prev = el.textContent;
    el.textContent = `@page{size:A4 ${orient};margin:${margin}}`;
    return () => { el.textContent = prev; };
  }, [orient, margin]);
  return null;
}

/* Print a document (payslips, salary sheet) without leaving the page.
   const [doc, printDoc] = usePrintDoc();  printDoc(<Payslips/>, "portrait");  then render {doc} */
export function usePrintDoc() {
  const [job, setJob] = useState(null);
  useEffect(() => {
    if (!job) return;
    document.body.classList.add("print-doc");
    const done = () => { document.body.classList.remove("print-doc"); setJob(null); };
    window.addEventListener("afterprint", done, { once: true });
    const t = setTimeout(() => window.print(), 120);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", done); document.body.classList.remove("print-doc"); };
  }, [job]);
  const el = job ? createPortal(<div id="print-area"><PageSize orient={job.orient} /><div className="doc">{job.node}</div></div>, document.body) : null;
  return [el, (node, orient = "portrait") => setJob({ node, orient, at: Date.now() })];
}

/* School name and address at the top of printed documents */
export function DocHead({ settings: S, logo, title, sub }) {
  return (
    <div className="dh">
      {logo && <img src={logo} alt="" />}
      <div className="t">
        <h1>{S.schoolName || "Your School Name"}</h1>
        {hasVal(S.address) && <span>{S.address}</span>}
        {hasVal(S.phone) && <span>{S.phone}</span>}
      </div>
      <div className="ttl"><b>{title}</b>{sub && <span>{sub}</span>}</div>
    </div>
  );
}
export const printedOn = () => "Printed on " + fmtDate(today());
