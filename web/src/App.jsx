import { Route, Routes } from "react-router-dom";
import { ProtectedLayout } from "./components/Layout.jsx";
import { Login, Register, Pending } from "./pages/Auth.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Students from "./pages/Students.jsx";
import StudentForm from "./pages/StudentForm.jsx";
import Attendance from "./pages/Attendance.jsx";
import Fees from "./pages/Fees.jsx";
import Challans from "./pages/Challans.jsx";
import Payroll from "./pages/Payroll.jsx";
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
        <Route path="challans" element={<Challans />} />
        <Route path="fees" element={<Fees />} />
        <Route path="payroll" element={<Payroll />} />
        <Route path="payroll/:tab" element={<Payroll />} />
        <Route path="import" element={<ImportBackup />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
