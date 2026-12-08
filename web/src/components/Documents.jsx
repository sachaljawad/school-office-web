import { useState } from "react";
import { DocHead } from "./Print.jsx";
import { Alert, Field, Modal } from "./ui.jsx";
import { fmtDate, hasVal, isISODate, key, today, uid } from "../lib/school.js";
import { initials } from "../lib/students.js";
import { logAction, saveDoc, updateSettings, getDoc } from "../lib/docs.js";

/* ================================================================
   ID cards, 10 per A4 page (same layout as the original)
   ================================================================ */
export function IdCardsDoc({ S, logo, people, type, photos }) {
  const pages = []; for (let i = 0; i < people.length; i += 10) pages.push(people.slice(i, i + 10));
  return pages.map((pg, i) => (
    <div key={i}>
      <div className="idgrid">{pg.map(p => {
        const ph = photos?.get?.(type === "staff" ? "staff:" + p.id : p.id);
        const rows = type === "staff" ? [["Designation", p.desig], ["Phone", p.phone], ["Joined", fmtDate(p.join)]]
          : [["Father", p.father], ["Class", [p.cls, p.section].filter(hasVal).join(" - ")], ["Roll / GR", p.rollNo], ["Blood", p.blood], ["Emergency", p.phone]];
        return (
          <div className="idc" key={p.id}>
            <div className="ih">{logo && <img src={logo} alt="" />}<div><b>{S.schoolName}</b><span>{S.address}</span></div></div>
            <div className="ib">{ph ? <img className="ph" src={ph} alt="" /> : <div className="ph">{initials(p.name)}</div>}
              <div className="if"><div className="nm">{p.name}</div>{rows.filter(x => hasVal(x[1])).map(x => <div key={x[0]}><i>{x[0]}</i> {x[1]}</div>)}</div></div>
            <div className="ifoot"><span>{type === "staff" ? S.phone : "Valid till " + fmtDate(S.idValid)}</span><span className="tag">{type === "staff" ? "STAFF" : "STUDENT"}</span></div>
          </div>
        );
      })}</div>
      {i < pages.length - 1 && <div className="pb" />}
    </div>
  ));
}

/* ================================================================
   Certificates
   ================================================================ */
export const CERT_TITLES = {
  slc: ["SCHOOL LEAVING CERTIFICATE", "اسکول چھوڑنے کا سرٹیفکیٹ"], char: ["CHARACTER CERTIFICATE", "کریکٹر سرٹیفکیٹ"],
  clear: ["FEE CLEARANCE CERTIFICATE", "فیس کلیئرنس سرٹیفکیٹ"], bona: ["BONAFIDE CERTIFICATE", "تصدیقی سرٹیفکیٹ"]
};
const CONDUCT_UR = { excellent: "بہترین", verygood: "بہت اچھا", good: "اچھا", satisfactory: "تسلی بخش" };
const ORD = ["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth", "Thirteenth", "Fourteenth", "Fifteenth", "Sixteenth", "Seventeenth", "Eighteenth", "Nineteenth", "Twentieth", "Twenty First", "Twenty Second", "Twenty Third", "Twenty Fourth", "Twenty Fifth", "Twenty Sixth", "Twenty Seventh", "Twenty Eighth", "Twenty Ninth", "Thirtieth", "Thirty First"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function yearWords(y) {
  const a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? " " + a[x % 10] : "");
  return y >= 2000 && y < 2100 ? "Two Thousand" + (y % 100 ? " " + two(y % 100) : "") : y >= 1900 && y < 2000 ? "Nineteen " + (y % 100 ? two(y % 100) : "Hundred") : String(y);
}
const dateInWords = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? ORD[+m[3]] + " " + MONTHS[+m[2] - 1] + " " + yearWords(+m[1]) : ""; };

/* choose options, number the certificate, record it, then print it */
export function CertModal({ type, student: r, dues, lastMonth, money, S, logo, photo, onClose, onPrint, onDone }) {
  const [o, setO] = useState({ lang: "en", date: today(), cls: r.cls || "", left: r.leftDate || today(), reason: r.leftReason || "", conduct: r.conduct || "Good", remarks: "", markLeft: r.status !== "left" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = k => e => setO(v => ({ ...v, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const title = CERT_TITLES[type][0];
  async function submit(e) {
    e.preventDefault();
    if (!isISODate(o.date)) { setErr("Choose the certificate date."); return; }
    if (type === "slc" && !isISODate(o.left)) { setErr("Choose the date of leaving."); return; }
    if (type === "clear" && dues > 0 && !window.confirm(`This student still owes ${money(dues)}. Print the fee clearance certificate anyway?`)) return;
    setBusy(true); setErr("");
    try {
      let no = "";
      await updateSettings(s => { const n = parseInt(s.certNext, 10) || 1; no = String(n); return { certNext: String(n + 1) }; });
      const cert = { id: uid(), no, type, title, studentId: r.id, name: r.name, date: o.date, created: Date.now(), by: "" };
      await saveDoc("cert", cert.id, cert);
      let st = r;
      if (type === "slc") {
        const latest = (await getDoc("student", r.id)) || r;
        st = { ...latest, conduct: o.conduct };
        if (o.markLeft && latest.status !== "left") st = { ...st, status: "left", leftDate: o.left, leftReason: o.reason };
        await saveDoc("student", r.id, st);
      }
      await logAction("Certificate issued", `${title} No. ${no} for ${r.name}`);
      onPrint(<CertDoc type={type} r={st} o={o} no={no} dues={dues} lastMonth={lastMonth} money={money} S={S} logo={logo} photo={photo} />);
      onDone(`${title.charAt(0) + title.slice(1).toLowerCase()} No. ${no} issued.`);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <Modal title={title.charAt(0) + title.slice(1).toLowerCase()} onClose={onClose}>
      <p><b>{r.name}</b> · {r.father} · Class {r.cls}</p>
      {(type === "slc" || type === "clear") && dues > 0 && <Alert kind="warn">This student still owes {money(dues)}. {type === "clear" ? "A fee clearance certificate should only be issued after payment." : "The certificate will show the outstanding dues."}</Alert>}
      <Alert onClose={() => setErr("")}>{err}</Alert>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Language"><select value={o.lang} onChange={set("lang")}><option value="en">English</option><option value="ur">Urdu</option></select></Field>
        <Field label="Certificate date"><input type="date" value={o.date} onChange={set("date")} /></Field>
        <Field label={type === "slc" ? "Class at leaving" : "Class"}><input value={o.cls} onChange={set("cls")} /></Field>
        {type === "slc" && <>
          <Field label="Date of leaving"><input type="date" value={o.left} onChange={set("left")} /></Field>
          <Field label="Reason for leaving"><input value={o.reason} onChange={set("reason")} placeholder="e.g. Passed out, Shifted city" /></Field>
        </>}
        {(type === "slc" || type === "char") && <Field label="Conduct"><select value={o.conduct} onChange={set("conduct")}>{["Excellent", "Very Good", "Good", "Satisfactory"].map(c => <option key={c}>{c}</option>)}</select></Field>}
        <Field label={type === "bona" ? "Purpose (optional)" : "Remarks (optional)"} wide><input value={o.remarks} onChange={set("remarks")} /></Field>
        {type === "slc" && r.status !== "left" && <label className="check wide"><input type="checkbox" checked={o.markLeft} onChange={set("markLeft")} /> Also mark {r.name} as "Left school"</label>}
        <div className="row end wide"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? "Preparing..." : "Print certificate"}</button></div>
      </form>
    </Modal>
  );
}

export function CertDoc({ type, r, o, no, dues, lastMonth, money, S, logo, photo }) {
  const ur = o.lang === "ur", girl = /^f/i.test(r.gender || "");
  const he = girl ? "she" : "he", his = girl ? "her" : "his", His = girl ? "Her" : "His", him = girl ? "her" : "him", rel = girl ? "daughter" : "son";
  const cls = [o.cls || r.cls, r.section].filter(hasVal).join(" - "), active = r.status !== "left";
  const conductUr = CONDUCT_UR[key(o.conduct)] || o.conduct;
  const B = ({ children }) => <bdi>{children || "-"}</bdi>;
  let body;
  if (type === "slc") {
    const rows = ur ? [["طالب علم کا نام", <B>{r.name}</B>], ["والد کا نام", <B>{r.father}</B>], ["تاریخ پیدائش", <B>{fmtDate(r.dob)}</B>], ["داخلہ / جی آر نمبر", <B>{r.rollNo}</B>],
      ["تاریخ داخلہ", <B>{fmtDate(r.admDate)}</B>], ["داخلے کے وقت جماعت", <B>{r.admClass}</B>], ["اسکول چھوڑتے وقت جماعت", <B>{o.cls}</B>], ["اسکول چھوڑنے کی تاریخ", <B>{fmtDate(o.left)}</B>],
      ["اسکول چھوڑنے کی وجہ", <B>{o.reason}</B>], ["کردار", conductUr], ["واجبات", dues > 0 ? <>بقایا <B>{money(dues)}</B></> : "تمام واجبات ادا شدہ"], ["ریمارکس", <B>{o.remarks}</B>]]
      : [["Name of student", r.name], [(girl ? "Daughter" : "Son") + " of", r.father], ["Date of birth (in figures)", fmtDate(r.dob) || "-"], ["Date of birth (in words)", dateInWords(r.dob) || "-"],
        ["Admission / GR No.", r.rollNo || "-"], ["Date of admission", fmtDate(r.admDate) || "-"], ["Class at admission", r.admClass || "-"], ["Class at leaving", o.cls || "-"],
        ["Date of leaving", fmtDate(o.left) || "-"], ["Reason for leaving", o.reason || "-"], ["Conduct", o.conduct], ["School dues", dues > 0 ? "Outstanding: " + money(dues) : "All dues cleared"], ["Remarks", o.remarks || "-"]];
    body = <>
      <table className={"fields" + (ur ? " ur" : "")} style={{ width: "100%", borderCollapse: "collapse", direction: ur ? "rtl" : undefined }}><tbody>{rows.map(([a, b], i) => <tr key={i}><td>{a}</td><td><b>{b}</b></td></tr>)}</tbody></table>
      {ur ? <p className="ur-body ur">تصدیق کی جاتی ہے کہ مندرجہ بالا معلومات اسکول کے داخلہ رجسٹر کے مطابق درست ہیں۔</p> : <p className="body">Certified that the above information is correct according to the admission register of the school.</p>}
    </>;
  } else if (ur) {
    const of = girl ? "بنت" : "ولد";
    const t = type === "char" ? <>تصدیق کی جاتی ہے کہ <B>{r.name}</B> {of} <B>{r.father}</B>{girl ? " اس اسکول کی باقاعدہ طالبہ رہی ہے" : " اس اسکول کا باقاعدہ طالب علم رہا ہے"} اور جماعت <B>{cls}</B> تک تعلیم حاصل کی ہے۔ اسکول میں قیام کے دوران اس کا اخلاق اور کردار {conductUr} رہا۔ ہمارے علم کے مطابق وہ اچھے کردار {girl ? "کی" : "کا"} مالک ہے۔ ہم اس کی کامیابی کے لیے دعا گو ہیں۔</>
      : type === "clear" ? <>تصدیق کی جاتی ہے کہ <B>{r.name}</B> {of} <B>{r.father}</B>، جماعت <B>{cls}</B>، رول / جی آر نمبر <B>{r.rollNo}</B> نے {lastMonth ? <><B>{lastMonth}</B> تک </> : ""}اسکول کے تمام واجبات ادا کر دیے ہیں۔ مورخہ <B>{fmtDate(o.date)}</B> تک اس کے ذمے کوئی رقم واجب الادا نہیں ہے۔</>
      : <>تصدیق کی جاتی ہے کہ <B>{r.name}</B> {of} <B>{r.father}</B>{girl ? " اس اسکول کی باقاعدہ طالبہ ہے" : " اس اسکول کا باقاعدہ طالب علم ہے"} اور جماعت <B>{cls}</B> میں زیر تعلیم ہے۔ اس کا رول / جی آر نمبر <B>{r.rollNo}</B> ہے{r.dob ? <> اور اسکول ریکارڈ کے مطابق اس کی تاریخ پیدائش <B>{fmtDate(r.dob)}</B> ہے</> : ""}۔{o.remarks ? " " + o.remarks : ""}</>;
    body = <p className="ur-body ur" style={{ marginTop: "14mm" }}>{t}</p>;
  } else {
    const span = r.admDate ? (active ? " since " + fmtDate(r.admDate) : " from " + fmtDate(r.admDate) + " to " + fmtDate(r.leftDate || o.date)) : "";
    const t = type === "char" ? <>This is to certify that <b>{r.name}</b>, {rel} of <b>{r.father}</b>, has been a bonafide student of this school{span} and studied up to Class <b>{cls}</b>. During {his} time at the school, {he} showed <b>{o.conduct.toLowerCase()}</b> conduct and behaviour. To the best of our knowledge, {he} bears a good moral character. We wish {him} every success in life.</>
      : type === "clear" ? <>This is to certify that <b>{r.name}</b>, {rel} of <b>{r.father}</b>, Class <b>{cls}</b>, Roll / GR No. <b>{r.rollNo || "-"}</b>, has paid all school dues{lastMonth ? <> up to <b>{lastMonth}</b></> : ""}. Nothing is outstanding against {him} as of {fmtDate(o.date)}.</>
      : <>This is to certify that <b>{r.name}</b>, {rel} of <b>{r.father}</b>, is a bonafide student of this school, studying in Class <b>{cls}</b>, Roll / GR No. <b>{r.rollNo || "-"}</b>.{r.dob ? <> {His} date of birth according to the school record is <b>{fmtDate(r.dob)}</b> ({dateInWords(r.dob)}).</> : ""} This certificate is issued on the request of the parent{o.remarks ? " for " + o.remarks : ""}.</>;
    body = <><p className="body" style={{ marginTop: "14mm" }}>{t}</p>{o.remarks && type !== "bona" && <p className="body">Remarks: {o.remarks}</p>}</>;
  }
  return (
    <div className="cert">
      {S && <DocHead settings={S} logo={logo} title="" sub="" />}
      <div className={"ctitle" + (ur ? " ur" : "")}>{ur ? CERT_TITLES[type][1] : CERT_TITLES[type][0]}</div>
      <div className="cno"><span>{ur ? <span className="ur">سرٹیفکیٹ نمبر</span> : "Certificate No."} <b>{no}</b></span><span>{ur ? <span className="ur">تاریخ</span> : "Date:"} <b>{fmtDate(o.date)}</b></span></div>
      {photo && type !== "clear" && <img className="photo" src={photo} alt="" />}
      {body}
      <div className="sig"><div>{ur ? <span className="ur">دفتر</span> : "Office / Clerk"}</div><div>{ur ? <span className="ur">پرنسپل (مہر و دستخط)</span> : "Principal (Signature & Stamp)"}</div></div>
    </div>
  );
}
