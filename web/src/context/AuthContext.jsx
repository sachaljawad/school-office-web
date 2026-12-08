import { createContext, useCallback, useContext, useEffect, useState } from "react";
import * as Api from "../lib/api.js";

/* status:
   "loading"  - checking the saved sign-in
   "out"      - not signed in
   "pending"  - signed in, but the school owner has not approved this account yet
   "in"       - signed in and approved                                   */
const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [status, setStatus] = useState("loading");
  const [user, setUser] = useState(null);
  const [notice, setNotice] = useState("");

  const check = useCallback(async () => {
    const s = Api.getSession();
    if (!s) { setUser(null); setStatus("out"); return; }
    setUser({ email: s.email, name: s.name });
    try {
      setStatus((await Api.checkMember()) ? "in" : "pending");
    } catch (e) {
      if (!Api.getSession()) { setStatus("out"); return; }   // sign-in expired
      if (e.offline) { setNotice(e.message); setStatus("in"); return; }   // let pages show their own offline errors
      setNotice(e.message); setStatus("pending");
    }
  }, []);

  useEffect(() => {
    const fromUrl = Api.takeSessionFromUrl();
    if (fromUrl?.error) setNotice(fromUrl.error);
    if (fromUrl?.ok) setNotice("Your email is confirmed. Welcome!");
    check();
    return Api.onSessionChange(s => { if (!s) { setUser(null); setStatus("out"); } });
  }, [check]);

  const value = {
    status, user, notice, clearNotice: () => setNotice(""),
    signIn: async (email, password) => { await Api.signIn(email, password); await check(); },
    signUp: async (name, email, password) => {
      const r = await Api.signUp(name, email, password);
      if (r === "signed-in") await check();
      return r;
    },
    signOut: async () => { await Api.signOut(); },
    recheck: check
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const v = useContext(AuthCtx);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}
