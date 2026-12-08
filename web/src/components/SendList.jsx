import { useState } from "react";
import { waLink, waNumber } from "../lib/school.js";
import { Modal } from "./ui.jsx";

/* A list of people with a "Send" button each; every button opens WhatsApp
   with the message ready (same as the original app's send list). */
export function SendListModal({ title, info, items, onClose }) {
  const [sent, setSent] = useState(() => new Set());
  const noPhone = items.filter(i => !waNumber(i.phone)).length;
  const send = it => { const link = waLink(it.phone, it.msg); if (link) { window.open(link, "_blank", "noopener"); setSent(s => new Set(s).add(it.key)); } };
  return (
    <Modal title={title} onClose={onClose}>
      <p>{info}{noPhone > 0 && <span className="warn"> {noPhone} {noPhone === 1 ? "has" : "have"} no phone number.</span>}</p>
      <div className="scroll-box"><table className="list compact"><tbody>
        {items.map(it => { const ok = waNumber(it.phone); return (
          <tr key={it.key}><td><b>{it.name}</b><div className="muted small">{it.sub}</div></td><td className="muted small">{ok ? it.phone : "No phone"}</td>
            <td className="r">{ok && <button className={"btn sm wa-btn" + (sent.has(it.key) ? " sent" : "")} onClick={() => send(it)}>{sent.has(it.key) ? "Sent ✓" : "Send"}</button>}</td></tr>
        ); })}
      </tbody></table></div>
      <div className="row mt" style={{ justifyContent: "space-between" }}>
        <span className="muted small">Each button opens WhatsApp with the message ready. Press send there, then come back for the next one.</span>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
