/**
 * The impersonation bar's strings (`impersonation.*` in en.json and ar.json):
 * the same keys in both languages, none empty, and the ones the bar uses.
 */
import { describe, expect, it } from "vitest";
import en from "@/locales/en.json";
import ar from "@/locales/ar.json";

type Messages = Record<string, string>;

const enBar = (en as Record<string, unknown>).impersonation as Messages;
const arBar = (ar as Record<string, unknown>).impersonation as Messages;

describe("impersonation strings", () => {
  it("has the same keys in en and ar", () => {
    expect(Object.keys(arBar).sort()).toEqual(Object.keys(enBar).sort());
  });

  it("has no empty string", () => {
    for (const messages of [enBar, arBar]) {
      for (const [key, value] of Object.entries(messages)) {
        expect(typeof value === "string" && value.trim().length > 0, key).toBe(true);
      }
    }
  });

  it("words everything the bar shows, with its placeholders", () => {
    for (const key of ["banner", "stop", "stopTitle", "stopMessage", "stopConfirm", "cancel", "syncFirstTitle", "syncFirst", "close"]) {
      expect(enBar[key], key).toBeTypeOf("string");
    }
    for (const messages of [enBar, arBar]) {
      expect(messages.banner).toContain("{user}");
      expect(messages.syncFirst).toContain("{count}");
    }
  });
});
