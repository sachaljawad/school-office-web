/* Labels on printouts: English, or English + Urdu (Setup > printout language) */
const UR = {
  "Bank Copy": "بینک کاپی", "School Copy": "اسکول کاپی", "Student Copy": "طالب علم کاپی", "Parent Copy": "والدین کاپی",
  "Challan No.": "چالان نمبر", "Fee Month": "فیس کا مہینہ", "Issue Date": "تاریخ اجرا", "Due Date": "آخری تاریخ", "Student Name": "طالب علم کا نام",
  "Father Name": "والد کا نام", "Roll / GR No.": "رول / جی آر نمبر", "Class / Section": "جماعت / سیکشن", "Description": "تفصیل", "Amount": "رقم",
  "Total Payable": "کل قابل ادائیگی", "Net Payable": "خالص قابل ادائیگی", "In words": "الفاظ میں", "Payable after due date": "آخری تاریخ کے بعد", "Depositor": "جمع کنندہ",
  "Cashier / Bank Stamp": "کیشیئر / بینک مہر", "Bank": "بینک", "Branch": "برانچ", "A/C Title": "اکاؤنٹ ٹائٹل", "A/C No.": "اکاؤنٹ نمبر"
};
/* <L en="Due Date" both={true} /> */
export function L({ en, both }) {
  const ur = UR[en];
  return both && ur ? <>{en} <span className="ur">{ur}</span></> : <>{en}</>;
}
