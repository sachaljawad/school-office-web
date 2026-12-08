/* Labels on printouts: English, or English + Urdu (Setup > printout language) */
const UR = {
  "Bank Copy": "بینک کاپی", "School Copy": "اسکول کاپی", "Student Copy": "طالب علم کاپی", "Parent Copy": "والدین کاپی",
  "Challan No.": "چالان نمبر", "Fee Month": "فیس کا مہینہ", "Issue Date": "تاریخ اجرا", "Due Date": "آخری تاریخ", "Student Name": "طالب علم کا نام",
  "Father Name": "والد کا نام", "Roll / GR No.": "رول / جی آر نمبر", "Class / Section": "جماعت / سیکشن", "Description": "تفصیل", "Amount": "رقم",
  "Total Payable": "کل قابل ادائیگی", "Net Payable": "خالص قابل ادائیگی", "In words": "الفاظ میں", "Payable after due date": "آخری تاریخ کے بعد", "Depositor": "جمع کنندہ",
  "Cashier / Bank Stamp": "کیشیئر / بینک مہر", "Bank": "بینک", "Branch": "برانچ", "A/C Title": "اکاؤنٹ ٹائٹل", "A/C No.": "اکاؤنٹ نمبر",
  "Office copy": "دفتری کاپی", "Parent copy": "والدین کاپی",
  "FEE RECEIPT": "فیس رسید", "Receipt No.": "رسید نمبر", "Date": "تاریخ", "Student": "طالب علم", "Father": "والد", "Paid by": "ادائیگی کا طریقہ",
  "Amount received": "وصول شدہ رقم", "Challan amount": "چالان کی رقم", "Paid before": "پہلے ادا شدہ", "This payment": "یہ ادائیگی", "Balance remaining": "بقایا رقم",
  "Parent / Depositor": "والدین / جمع کنندہ", "Received by (Accounts)": "وصول کنندہ (اکاؤنٹس)", "STATEMENT OF ACCOUNT": "فیس کا حساب",
  "RESULT CARD": "رزلٹ کارڈ", "Subject": "مضمون", "Total Marks": "کل نمبر", "Obtained": "حاصل کردہ", "Percentage": "فیصد", "Grade": "گریڈ", "Position": "پوزیشن",
  "Remarks": "ریمارکس", "Attendance": "حاضری", "Result": "نتیجہ", "Pass": "کامیاب", "Fail": "ناکام", "Class Teacher": "کلاس ٹیچر", "Principal": "پرنسپل",
  "Parent's Signature": "والدین کے دستخط", "Total": "کل", "Absent": "غیر حاضر", "Class": "جماعت", "Exam": "امتحان",
  "STUDENT ID CARD": "طالب علم کارڈ", "STAFF ID CARD": "اسٹاف کارڈ", "Valid till": "تاریخ تنسیخ", "Name": "نام", "Phone": "فون", "Designation": "عہدہ"
};
/* <L en="Due Date" both={true} /> */
export function L({ en, both }) {
  const ur = UR[en];
  return both && ur ? <>{en} <span className="ur">{ur}</span></> : <>{en}</>;
}
