import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getDoc } from "../lib/docs.js";
import { useAuth } from "./AuthContext.jsx";

/* ================================================================
   PIN lock - the same PIN and rules as the original app:
   - the Lock button locks the whole screen until the PIN is typed
   - it locks by itself after some minutes with no activity
   - Finance and Payroll ask for the PIN once per visit
   The PIN is kept (as a hash) in the school settings, so it is shared
   with the original app.
   ================================================================ */
export function pinHash(p) {
  let h1 = 0xdeadbeef ^ 7, h2 = 0x41c6ce57 ^ 7; const s = "fcg|" + p;
  for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
const LOCK_KEY = "school-office-react.locked";
const isLockedStored = () => { try { return localStorage.getItem(LOCK_KEY) === "1"; } catch { return false; } };

const Ctx = createContext(null);
export function LockProvider({ children }) {
  const { status } = useAuth();
  const [cfg, setCfg] = useState({ pinHash: "", autoLockMin: "15" });
  const [locked, setLocked] = useState(isLockedStored());
  const [unlocked, setUnlocked] = useState(false);   // PIN typed during this visit
  const last = useRef(Date.now());

  const refresh = useCallback(async () => {
    try { const s = await getDoc("settings", "main"); setCfg({ pinHash: s?.pinHash || "", autoLockMin: s?.autoLockMin ?? "15" }); } catch { /* keep the last known */ }
  }, []);
  useEffect(() => { if (status === "in") refresh(); }, [status, refresh]);

  const lockNow = useCallback(() => {
    try { localStorage.setItem(LOCK_KEY, "1"); } catch { /* ignore */ }
    setUnlocked(false); setLocked(true);
  }, []);
  const tryPin = useCallback(p => {
    if (!cfg.pinHash || pinHash(String(p).trim()) === cfg.pinHash) {
      try { localStorage.removeItem(LOCK_KEY); } catch { /* ignore */ }
      setLocked(false); setUnlocked(true); last.current = Date.now(); return true;
    }
    return false;
  }, [cfg.pinHash]);

  /* lock automatically after no activity (only when a PIN is set) */
  useEffect(() => {
    const ms = (Number(cfg.autoLockMin) > 0 ? Number(cfg.autoLockMin) : 0) * 60000;
    if (!cfg.pinHash || !ms || status !== "in") return;
    const due = () => !isLockedStored() && Date.now() - last.current >= ms;
    const onAct = () => { if (due()) lockNow(); else last.current = Date.now(); };
    const evs = ["mousemove", "mousedown", "keydown", "touchstart", "wheel", "scroll", "click"];
    evs.forEach(t => window.addEventListener(t, onAct, true));
    const iv = setInterval(() => { if (due()) lockNow(); }, 15000);
    return () => { evs.forEach(t => window.removeEventListener(t, onAct, true)); clearInterval(iv); };
  }, [cfg, status, lockNow]);

  const value = {
    hasPin: !!cfg.pinHash, locked: locked && !!cfg.pinHash, pinOk: !cfg.pinHash || unlocked,
    lockNow, tryPin, refresh,
    unlockNow: () => setUnlocked(true)   // the person who just set the PIN stays unlocked
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useLock = () => useContext(Ctx);
