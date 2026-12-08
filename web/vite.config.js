import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/* The Supabase address and key come from environment variables:
   - on Cloudflare: Settings > Variables (SUPABASE_URL, SUPABASE_KEY)
   - on your computer: a file called .env.local in this folder (see .env.example)
   The same names as the live app are used, so nothing new to learn. */
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), "SUPABASE_"), ...pick(process.env) };
  const key = (env.SUPABASE_KEY || "").trim();
  if (/^sb_secret_/.test(key)) {
    throw new Error("SUPABASE_KEY is a SECRET key. Use the publishable (anon) key instead.");
  }
  if (!env.SUPABASE_URL || !key) {
    console.warn("\n[warning] SUPABASE_URL / SUPABASE_KEY are not set. The app will build, but sign-in will not work.\n");
  }
  return {
    plugins: [react()],
    define: {
      __SUPABASE_URL__: JSON.stringify((env.SUPABASE_URL || "").trim()),
      __SUPABASE_KEY__: JSON.stringify(key)
    }
  };
});

function pick(e) {
  const o = {};
  if (e.SUPABASE_URL) o.SUPABASE_URL = e.SUPABASE_URL;
  if (e.SUPABASE_KEY) o.SUPABASE_KEY = e.SUPABASE_KEY;
  return o;
}
