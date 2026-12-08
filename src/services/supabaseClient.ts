import { createClient } from "@supabase/supabase-js";
import { config } from "./config";

// Shared Supabase Auth (GoTrue) project across the LealTEK ecosystem
// (agent-board/syncr/pokemon-world/dice-n-tales) — identity only. The
// user's actual data stays in their own Google Sheets spreadsheet; see
// src/services/googleAuth.ts for how the Google Drive access token is
// obtained via the lealtek-api backend instead of from this session.
export const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
  auth: {
    flowType: "pkce",
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
