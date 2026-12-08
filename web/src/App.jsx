import { Navigate, Route, Routes } from "react-router-dom";
import { ProtectedLayout } from "./components/Layout.jsx";
import { Login, Register, Pending } from "./pages/Auth.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Students from "./pages/Students.jsx";
import StudentForm from "./pages/StudentForm.jsx";
import Attendance from "./pages/Attendance.jsx";
import Finance from "./pages/Finance.jsx";
import Challans from "./pages/Challans.jsx";
import Payroll from "./pages/Payroll.jsx";
import Setup from "./pages/Setup.jsx";
import Exams from "./pages/Exams.jsx";
import { PinGate } from "./components/Lock.jsx";
import ImportBackup from "./pages/ImportBackup.jsx";
import NotFound from "./pages/NotFound.jsx";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/pending" element={<Pending />} />
      <Route element={<ProtectedLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="students" element={<Students />} />
        <Route path="students/new" element={<StudentForm />} />
        <Route path="students/:id" element={<StudentForm />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="attendance/:tab" element={<Attendance />} />
        <Route path="challans" element={<Challans />} />
        <Route path="fees" element={<Navigate to="/finance/fees" replace />} />
        <Route path="finance" element={<PinGate what="Finance"><Finance /></PinGate>} />
        <Route path="finance/:tab" element={<PinGate what="Finance"><Finance /></PinGate>} />
        <Route path="payroll" element={<PinGate what="Payroll"><Payroll /></PinGate>} />
        <Route path="payroll/:tab" element={<PinGate what="Payroll"><Payroll /></PinGate>} />
        <Route path="exams" element={<Exams />} />
        <Route path="exams/:tab" element={<Exams />} />
        <Route path="setup" element={<Setup />} />
        <Route path="setup/:tab" element={<Setup />} />
        <Route path="import" element={<PinGate what="Backups"><ImportBackup /></PinGate>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
