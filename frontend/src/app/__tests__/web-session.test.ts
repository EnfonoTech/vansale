/**
 * The web app following the browser's Frappe session (app/web-session.ts):
 * reading the cookie, what each cookie means for the saved session, and the
 * switch itself (another user signed in on the desk, an impersonation
 * starting and ending). The server is mocked; the session store is the real one.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { NetworkError, SessionExpiredError } from "@/app/frappe";

const auth = vi.hoisted(() => ({ whoami: vi.fn() }));
vi.mock("@/api/auth", () => auth);
const me = vi.hoisted(() => ({ configDefaults: vi.fn() }));
vi.mock("@/api/me", () => me);
const online = vi.hoisted(() => ({ isOnline: vi.fn(() => true) }));
vi.mock("@/app/online", () => online);
const pins = vi.hoisted(() => ({ forgetPin: vi.fn(), forgetPinOfOthers: vi.fn() }));
vi.mock("@/app/pin-offline", () => pins);
const platform = vi.hoisted(() => ({ native: false }));
vi.mock("@/app/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/platform")>()),
  isNative: () => platform.native,
}));

import { cookieChanged, cookieUser, followWebSession, sessionAction } from "../web-session";
import { useSessionStore } from "@/stores/session";

function setCookie(user: string | null) {
  // jsdom keeps cookies per name: expire the old one, then set the new.
  document.cookie = "user_id=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  if (user !== null) document.cookie = `user_id=${encodeURIComponent(user)}; path=/`;
}

function who(user: string, extra: Partial<Record<string, unknown>> = {}) {
  return {
    user,
    full_name: user === "driver@example.com" ? "Driver One" : "Someone",
    email: user,
    language: "en",
    has_pin: true,
    require_pin: true,
    impersonated_by: null,
    ...extra,
  };
}

/** The app as a signed-in Administrator left it: PIN unlocked, settings loaded. */
function savedAs(user: string, impersonatedBy: string | null = null) {
  const session = useSessionStore();
  session.setLogin({ user, fullName: user, email: user, impersonatedBy });
  session.setRequirePin(true);
  session.markPinVerified();
  session.setDefaults({ is_van_user: true, is_van_manager: false, van_code: "VAN-1" } as never);
  return session;
}

describe("cookieUser", () => {
  it("reads user_id among the other cookies", () => {
    expect(cookieUser("sid=abc; system_user=yes; user_id=driver%40example.com; full_name=Driver")).toBe(
      "driver@example.com",
    );
  });

  it("reads a plain or quoted value", () => {
    expect(cookieUser("user_id=driver@example.com")).toBe("driver@example.com");
    expect(cookieUser('user_id="driver@example.com"')).toBe("driver@example.com");
  });

  it("is nobody for a guest, an empty value or no cookie", () => {
    expect(cookieUser("user_id=Guest; sid=Guest")).toBeNull();
    expect(cookieUser("user_id=")).toBeNull();
    expect(cookieUser("sid=abc")).toBeNull();
    expect(cookieUser("")).toBeNull();
  });

  it("does not take a cookie that only ends in user_id", () => {
    expect(cookieUser("old_user_id=someone@example.com")).toBeNull();
  });
});

describe("sessionAction", () => {
  const own = { user: "admin@example.com", impersonatedBy: null };
  const impersonating = { user: "driver@example.com", impersonatedBy: "Administrator" };

  it("keeps the user's own session while the cookie is theirs", () => {
    expect(sessionAction(own, "admin@example.com")).toBe("keep");
  });

  it("keeps a session whose cookie is gone: the first call finds it ended, as before", () => {
    expect(sessionAction(own, null)).toBe("keep");
  });

  it("asks when the cookie names someone else (desk sign-in or impersonation)", () => {
    expect(sessionAction(own, "driver@example.com")).toBe("ask");
    expect(sessionAction({ user: null, impersonatedBy: null }, "driver@example.com")).toBe("ask");
  });

  it("drops an impersonation whose cookie is gone", () => {
    expect(sessionAction(impersonating, null)).toBe("drop");
  });

  it("asks again while impersonating: it may have ended and the user signed in themselves", () => {
    expect(sessionAction(impersonating, "driver@example.com")).toBe("ask");
    expect(sessionAction(impersonating, "admin@example.com")).toBe("ask");
  });
});

describe("cookieChanged", () => {
  it("is true when the cookie names another user, or an impersonation lost its cookie", () => {
    expect(cookieChanged({ user: "a@example.com", impersonatedBy: null }, "b@example.com")).toBe(true);
    expect(cookieChanged({ user: "b@example.com", impersonatedBy: "Administrator" }, null)).toBe(true);
  });

  it("is false for the same user, or a plain session without a cookie", () => {
    expect(cookieChanged({ user: "a@example.com", impersonatedBy: null }, "a@example.com")).toBe(false);
    expect(cookieChanged({ user: "b@example.com", impersonatedBy: "Administrator" }, "b@example.com")).toBe(false);
    expect(cookieChanged({ user: "a@example.com", impersonatedBy: null }, null)).toBe(false);
  });
});

describe("followWebSession", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setActivePinia(createPinia());
    vi.clearAllMocks();
    online.isOnline.mockReturnValue(true);
    platform.native = false;
    me.configDefaults.mockResolvedValue({ is_van_user: false, is_van_manager: false, van_code: null, full_name: "Driver One" });
    setCookie(null);
  });

  it("takes on the impersonated user without a PIN", async () => {
    savedAs("Administrator");
    setCookie("driver@example.com");
    auth.whoami.mockResolvedValue(who("driver@example.com", { impersonated_by: "Administrator" }));

    expect(await followWebSession()).toBe("switched");

    const session = useSessionStore();
    expect(session.user).toBe("driver@example.com");
    expect(session.fullName).toBe("Driver One");
    expect(session.impersonatedBy).toBe("Administrator");
    expect(session.impersonating).toBe(true);
    expect(session.pinStillValid).toBe(true);
    expect(session.pinRequired).toBe(false);
    // The Administrator's settings went; the user's were read.
    expect(session.defaults?.van_code).toBeNull();
    expect(me.configDefaults).toHaveBeenCalledOnce();
    // The offline PIN store is the device owner's: an impersonation leaves it.
    expect(pins.forgetPin).not.toHaveBeenCalled();
    expect(pins.forgetPinOfOthers).not.toHaveBeenCalled();
  });

  it("takes on a user who signed in on the desk, with their PIN as at a sign-in", async () => {
    savedAs("admin@example.com");
    setCookie("driver@example.com");
    auth.whoami.mockResolvedValue(who("driver@example.com"));

    expect(await followWebSession()).toBe("switched");

    const session = useSessionStore();
    expect(session.user).toBe("driver@example.com");
    expect(session.email).toBe("driver@example.com");
    expect(session.impersonatedBy).toBeNull();
    expect(session.hasPin).toBe(true);
    expect(session.pinStillValid).toBe(false);
    expect(pins.forgetPinOfOthers).toHaveBeenCalledWith("driver@example.com");
  });

  it("lets a desk user with no PIN required straight in", async () => {
    setCookie("driver@example.com");
    auth.whoami.mockResolvedValue(who("driver@example.com", { require_pin: false, has_pin: false }));

    expect(await followWebSession()).toBe("switched");

    const session = useSessionStore();
    expect(session.pinStillValid).toBe(true);
    expect(pins.forgetPin).toHaveBeenCalledOnce();
  });

  it("forgets an impersonation once its cookie is gone, without asking the server", async () => {
    savedAs("driver@example.com", "Administrator");
    setCookie(null);

    expect(await followWebSession()).toBe("dropped");

    const session = useSessionStore();
    expect(session.isAuthenticated).toBe(false);
    expect(session.impersonatedBy).toBeNull();
    expect(auth.whoami).not.toHaveBeenCalled();
  });

  it("forgets an impersonation whose cookie outlived its session", async () => {
    savedAs("driver@example.com", "Administrator");
    setCookie("driver@example.com");
    auth.whoami.mockRejectedValue(new SessionExpiredError());

    expect(await followWebSession()).toBe("dropped");
    expect(useSessionStore().isAuthenticated).toBe(false);
  });

  it("keeps a still-running impersonation as it is", async () => {
    savedAs("driver@example.com", "Administrator");
    setCookie("driver@example.com");
    auth.whoami.mockResolvedValue(who("driver@example.com", { impersonated_by: "Administrator" }));

    expect(await followWebSession()).toBe("kept");
    expect(useSessionStore().defaults?.van_code).toBe("VAN-1");
    expect(me.configDefaults).not.toHaveBeenCalled();
  });

  it("asks for the PIN once the user signed in themselves after the impersonation", async () => {
    savedAs("driver@example.com", "Administrator");
    setCookie("driver@example.com");
    auth.whoami.mockResolvedValue(who("driver@example.com"));

    expect(await followWebSession()).toBe("switched");

    const session = useSessionStore();
    expect(session.impersonatedBy).toBeNull();
    expect(session.pinStillValid).toBe(false);
  });

  it("asks nothing while the cookie is the saved user's own", async () => {
    savedAs("admin@example.com");
    setCookie("admin@example.com");

    expect(await followWebSession()).toBe("kept");
    expect(auth.whoami).not.toHaveBeenCalled();
  });

  it("keeps the saved user offline or when the server does not answer", async () => {
    savedAs("admin@example.com");
    setCookie("driver@example.com");
    online.isOnline.mockReturnValue(false);
    expect(await followWebSession()).toBe("kept");
    expect(auth.whoami).not.toHaveBeenCalled();

    online.isOnline.mockReturnValue(true);
    auth.whoami.mockRejectedValue(new NetworkError());
    expect(await followWebSession()).toBe("kept");
    expect(useSessionStore().user).toBe("admin@example.com");
  });

  it("leaves the APK alone: it runs on its own token", async () => {
    platform.native = true;
    savedAs("admin@example.com");
    setCookie("driver@example.com");

    expect(await followWebSession()).toBe("kept");
    expect(auth.whoami).not.toHaveBeenCalled();
  });
});
