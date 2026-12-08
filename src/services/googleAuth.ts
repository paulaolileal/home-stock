import type { User } from "@supabase/supabase-js";
import { config } from "./config";
import { supabase } from "./supabaseClient";

export interface UserInfo {
  id: string;
  name: string;
  email: string;
  picture: string;
}

// Must match OAUTH_SCOPE in lealtek-api (src/lib/constants.ts) — a Drive
// refresh_token is only usable without extra reconsent across the LealTEK
// apps if they all request the exact same scope.
const OAUTH_SCOPE = "https://www.googleapis.com/auth/drive.file openid email profile";

function toUserInfo(user: User): UserInfo {
  const meta = user.user_metadata ?? {};
  return {
    id: user.id,
    email: user.email ?? (typeof meta.email === "string" ? meta.email : ""),
    name:
      (typeof meta.full_name === "string" && meta.full_name) ||
      (typeof meta.name === "string" && meta.name) ||
      "",
    picture:
      (typeof meta.avatar_url === "string" && meta.avatar_url) ||
      (typeof meta.picture === "string" && meta.picture) ||
      "",
  };
}

// Caches the Google Drive access_token obtained from lealtek-api (not the
// Supabase session token, which is a separate credential used only to call
// lealtek-api itself). Proactive refresh keeps this fresh in the background,
// same scheme as the previous Code+PKCE implementation.
let driveAccessToken: string | null = null;
let driveExpiresAt = 0;

let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightRefresh: Promise<string | null> | null = null;
let schedulerInitialized = false;

const PROACTIVE_LEAD_MS = 5 * 60_000; // schedule a silent refresh 5min before expiry
const FRESH_ENOUGH_MARGIN_MS = 60_000; // ensureAccessToken only refreshes if <60s remain

const SESSION_KEY = "drive_token";

interface StoredToken {
  token: string;
  expiresAt: number;
}

function saveTokenToSession(token: string, expiry: number) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token, expiresAt: expiry }));
  } catch {
    // sessionStorage unavailable (private mode edge cases) — token stays in memory only
  }
}

function loadTokenFromSession(): StoredToken | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredToken;
    if (Date.now() >= stored.expiresAt) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return stored;
  } catch {
    return null;
  }
}

function clearDriveToken() {
  driveAccessToken = null;
  driveExpiresAt = 0;
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  inFlightRefresh = null;
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

function scheduleProactiveRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  const delay = Math.max(0, driveExpiresAt - PROACTIVE_LEAD_MS - Date.now());
  refreshTimer = setTimeout(() => {
    void ensureAccessToken();
  }, delay);
}

function setDriveToken(token: string, expiresIn: number) {
  const expiry = Date.now() + expiresIn * 1000 - 30_000;
  driveAccessToken = token;
  driveExpiresAt = expiry;
  saveTokenToSession(token, expiry);
  scheduleProactiveRefresh();
}

// POSTs the refresh_token to lealtek-api right after an interactive sign-in
// that returned one (Google only issues it on first consent, or when
// prompt=consent was forced — see shouldForceConsent()). Best-effort: a
// failure here just means the next ensureAccessToken() call surfaces a
// GoogleAuthError, same as a genuinely missing/revoked grant.
async function persistDriveRefreshToken(
  supabaseAccessToken: string,
  providerRefreshToken: string,
): Promise<void> {
  try {
    await fetch(`${config.apiBaseUrl}/api/auth/drive-token`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${supabaseAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: providerRefreshToken }),
    });
  } catch {
    // ignore — best-effort
  }
}

async function fetchDriveAccessToken(
  supabaseAccessToken: string,
): Promise<{ access_token: string; expires_in: number } | null> {
  const res = await fetch(`${config.apiBaseUrl}/api/auth/drive-access-token`, {
    method: "POST",
    headers: { Authorization: `Bearer ${supabaseAccessToken}` },
  });
  if (!res.ok) return null;

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token || !data.expires_in) return null;
  return { access_token: data.access_token, expires_in: data.expires_in };
}

async function refreshFromServer(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) return null;

    const result = await fetchDriveAccessToken(session.access_token);
    if (!result) return null;

    setDriveToken(result.access_token, result.expires_in);
    return result.access_token;
  } catch {
    return null;
  }
}

export function getAccessToken(): string | null {
  if (driveAccessToken && Date.now() < driveExpiresAt) return driveAccessToken;

  const stored = loadTokenFromSession();
  if (stored) {
    driveAccessToken = stored.token;
    driveExpiresAt = stored.expiresAt;
    return driveAccessToken;
  }

  driveAccessToken = null;
  return null;
}

/**
 * Signs the user out of both the Supabase Auth session and the cached Drive
 * token. Best-effort — local state is cleared regardless of whether the
 * network call succeeds.
 */
export function signOut(): void {
  clearDriveToken();
  void supabase.auth.signOut();
}

/**
 * Returns a Google Drive access_token guaranteed to be fresh for at least
 * FRESH_ENOUGH_MARGIN_MS, transparently renewing it via lealtek-api's
 * `/api/auth/drive-access-token` (authenticated with the current Supabase
 * session) in the background if needed.
 *
 * Never throws — returns null when renewal genuinely fails (no Supabase
 * session, no Drive refresh_token on file, revoked grant, network error),
 * leaving the decision of what to do to the caller. Concurrent callers share
 * a single in-flight renewal.
 */
export async function ensureAccessToken(opts?: { forceRefresh?: boolean }): Promise<string | null> {
  if (inFlightRefresh) return inFlightRefresh;

  if (!opts?.forceRefresh) {
    const token = getAccessToken();
    if (token && driveExpiresAt - Date.now() > FRESH_ENOUGH_MARGIN_MS) return token;
  }

  inFlightRefresh = refreshFromServer().finally(() => {
    inFlightRefresh = null;
  });
  return inFlightRefresh;
}

/**
 * Starts the background session-keepalive: restores a cached Drive token
 * (if any) and schedules its proactive renewal, and subscribes to Supabase
 * Auth state changes to clear the cached Drive token on SIGNED_OUT. Call
 * once on app boot. Supabase's own client already handles the PKCE redirect
 * exchange and session auto-refresh internally. Persisting a freshly-granted
 * Drive refresh_token is handled by getCurrentUserInfo() instead of this
 * listener — see its comment for why.
 */
export function initAuthScheduler(): void {
  if (schedulerInitialized) return;
  schedulerInitialized = true;

  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") clearDriveToken();
  });

  const stored = loadTokenFromSession();
  if (stored) {
    driveAccessToken = stored.token;
    driveExpiresAt = stored.expiresAt;
    scheduleProactiveRefresh();
  }
}

// Google only (re)issues a refresh_token on the very first grant, or when
// prompt=consent is forced — mirrors the condition lealtek-api used to
// apply itself (its now-removed /api/auth/login, based on a refresh_token
// cookie). Here there's no local signal before the user is signed in, so a
// browser with no Supabase session yet always forces consent (nothing could
// be on file); once signed in, it asks lealtek-api whether a Drive
// refresh_token already exists for this user.
async function shouldForceConsent(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) return true;
    const result = await fetchDriveAccessToken(session.access_token);
    return result === null;
  } catch {
    return true;
  }
}

// Interactive sign-in: full-page redirect through Supabase Auth (GoTrue) to
// Google and back — not a popup, same reasoning as the previous
// implementation (more robust in the installed PWA/mobile browsers).
// Control returns to this app once Supabase's client finishes the PKCE code
// exchange, which fires a SIGNED_IN auth-state event.
export async function signIn(): Promise<void> {
  const forceConsent = await shouldForceConsent();
  await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      scopes: OAUTH_SCOPE,
      redirectTo: window.location.href,
      queryParams: {
        access_type: "offline",
        ...(forceConsent ? { prompt: "consent" } : {}),
      },
    },
  });
}

// Reads the current Supabase Auth user, if any. If the session just came
// from completing an interactive sign-in and Google included a fresh
// provider_refresh_token (issued on first consent, or because signIn()
// forced prompt=consent), persists it to lealtek-api and awaits that before
// returning — callers (LoginPage) immediately follow this with
// ensureAccessToken(), which would otherwise race a fire-and-forget persist
// and 404 against lealtek-api's /api/auth/drive-access-token.
export async function getCurrentUserInfo(): Promise<UserInfo | null> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return null;

  if (session.provider_refresh_token) {
    await persistDriveRefreshToken(session.access_token, session.provider_refresh_token);
  }

  return toUserInfo(session.user);
}
