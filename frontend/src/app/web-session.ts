/**
 * The web app follows the browser's Frappe session, as the HRMS app does.
 *
 * The desk and this app share one session cookie, and every call the web app
 * makes runs on it. When someone signs in on the desk as another user, or the
 * Administrator impersonates a user (User > Impersonate), the calls already
 * run as that user while the app still showed the user it saved. On start,
 * and when the tab comes back into view, the app compares the cookie's user
 * (`user_id`, set by Frappe at sign-in) with the saved one and switches:
 *
 *   - another user signed in: that user, with their PIN as at a sign-in;
 *   - impersonating: that user, without a PIN (it is the user's own lock),
 *     and a bar saying so (ImpersonationBar.vue);
 *   - the impersonation ended (cookie gone or another user): it is forgotten.
 *
 * Native (APK) is untouched: it runs on its own API token, not on a cookie.
 */
import { whoami, type WhoAmI } from "@/api/auth";
import { SessionExpiredError } from "@/app/frappe";
import { isOnline } from "@/app/online";
import { forgetPin, forgetPinOfOthers } from "@/app/pin-offline";
import { isNative } from "@/app/platform";
import { useApprovalsStore } from "@/stores/approvals";
import { usePushStore } from "@/stores/push";
import { useSessionStore } from "@/stores/session";

/** The user the session cookie names, or null for a guest or no cookie. */
export function cookieUser(cookie: string = document.cookie): string | null {
  for (const part of cookie.split(";")) {
    const at = part.indexOf("=");
    if (at < 0 || part.slice(0, at).trim() !== "user_id") continue;
    let value = part.slice(at + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try {
      value = decodeURIComponent(value);
    } catch {
      /* not encoded */
    }
    return value && value !== "Guest" ? value : null;
  }
  return null;
}

export interface SavedSession {
  user: string | null;
  impersonatedBy: string | null;
}

/**
 * What the cookie means for the saved session:
 *   keep  — nothing to do (also a plain session whose cookie is gone: the
 *           first call finds the session ended, as before);
 *   ask   — ask the server who the session is, then follow it;
 *   drop  — an impersonation that has ended: forget it.
 */
export function sessionAction(saved: SavedSession, cookie: string | null): "keep" | "ask" | "drop" {
  if (cookie === null) return saved.impersonatedBy ? "drop" : "keep";
  if (cookie !== saved.user) return "ask";
  // Same user while impersonating: the impersonation may have ended and the
  // user signed in themselves since, so ask.
  return saved.impersonatedBy ? "ask" : "keep";
}

/** The cookie now names someone else than the app shows: the page should start again. */
export function cookieChanged(saved: SavedSession, cookie: string | null): boolean {
  return cookie === null ? Boolean(saved.impersonatedBy) : cookie !== saved.user;
}

function forgetUser(): void {
  useApprovalsStore().reset();
  usePushStore().reset();
  useSessionStore().logout();
}

/** Take on the session's user, as a sign-in does (LoginView), or as an impersonation. */
async function adopt(who: WhoAmI): Promise<void> {
  const session = useSessionStore();
  if (who.user !== session.user) forgetUser();
  session.setLogin({
    user: who.user,
    fullName: who.full_name,
    email: who.email,
    language: who.language,
    impersonatedBy: who.impersonated_by ?? null,
  });
  if (!who.impersonated_by) {
    // The user's own session: their PIN as after a password sign-in.
    if (who.has_pin) forgetPinOfOthers(who.email);
    else forgetPin();
    session.setHasPin(Boolean(who.has_pin));
    session.setRequirePin(who.require_pin !== false);
    if (who.require_pin === false) session.markPinVerified();
    else session.clearPinWindow();
  }
  await session.refreshDefaults();
}

/**
 * Bring the saved session in line with the browser's (see the top of this
 * file). Never throws: offline, or when the server does not answer, the saved
 * session stays as it was.
 */
export async function followWebSession(): Promise<"kept" | "switched" | "dropped"> {
  if (isNative()) return "kept";
  const session = useSessionStore();
  const saved: SavedSession = { user: session.user, impersonatedBy: session.impersonatedBy };
  const action = sessionAction(saved, cookieUser());
  if (action === "keep") return "kept";
  if (action === "drop") {
    forgetUser();
    return "dropped";
  }
  if (!isOnline()) return "kept";

  let who: WhoAmI;
  try {
    who = await whoami();
  } catch (error) {
    // The cookie outlived its session: the same as no cookie.
    if (error instanceof SessionExpiredError && saved.impersonatedBy) {
      forgetUser();
      return "dropped";
    }
    return "kept";
  }
  if (who.user === saved.user && (who.impersonated_by ?? null) === saved.impersonatedBy) return "kept";
  await adopt(who);
  return "switched";
}
