const apiUrl = import.meta.env.VITE_LEALTEK_API_URL as string | undefined;
if (!apiUrl) throw new Error("VITE_LEALTEK_API_URL is required");

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
if (!supabaseUrl) throw new Error("VITE_SUPABASE_URL is required");

const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
if (!supabaseAnonKey) throw new Error("VITE_SUPABASE_ANON_KEY is required");

export const config = {
  // No trailing slash, so callers can safely do `${config.apiBaseUrl}/api/...`.
  apiBaseUrl: apiUrl.replace(/\/$/, ""),
  supabaseUrl,
  supabaseAnonKey,
};
