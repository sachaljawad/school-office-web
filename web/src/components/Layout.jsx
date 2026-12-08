import { useEffect, useState } from "react";
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { Alert, ErrorBoundary, Loading } from "./ui.jsx";
import { LockButton, LockScreen } from "./Lock.jsx";

const LINKS = [
  ["/", "Dashboard"],
  ["/students", "Students"],
  ["/challans", "Challans"],
  ["/attendance", "Attendance"],
  ["/exams", "Exams"],
  ["/finance", "Finance"],
  ["/payroll", "Payroll"],
  ["/setup", "Setup"]
];

/* Pages inside this layout need a signed-in, approved account */
export function ProtectedLayout() {
  const { status } = useAuth();
  const loc = useLocation();
  if (status === "loading") return <div className="center-page"><Loading text="Checking your sign-in..." /></div>;
  if (status === "out") return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (status === "pending") return <Navigate to="/pending" replace />;
  return <Shell />;
}

function Shell() {
  const { user, signOut, notice, clearNotice } = useAuth();
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  return (
    <>
      <header className="topbar">
        <div className="brand"><b>School Office</b><span>{user?.name || user?.email}</span></div>
        <button className="menu-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>☰</button>
        <nav className={"tabs" + (open ? " open" : "")}>
          {LINKS.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => "tab" + (isActive ? " active" : "")}>{label}</NavLink>
          ))}
          <LockButton />
          <button className="tab out" onClick={async () => { await signOut(); nav("/login"); }}>Sign out</button>
        </nav>
      </header>
      {!online && <div className="offline-bar">No internet connection. Changes cannot be saved until the connection is back.</div>}
      <main>
        <Alert kind="info" onClose={clearNotice}>{notice}</Alert>
        <ErrorBoundary key={loc.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
      <LockScreen />
    </>
  );
}
