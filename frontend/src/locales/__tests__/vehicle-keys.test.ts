/**
 * The Vehicle screen's strings (`vehicle.*` in en.json and ar.json): the same
 * keys in both languages (a key missing in Arabic would show the English
 * text), none empty, and every key the screen and its rules use is there.
 */
import { describe, expect, it } from "vitest";
import en from "@/locales/en.json";
import ar from "@/locales/ar.json";

type Messages = Record<string, unknown>;

/** `{ a: { b: "x" } }` -> `["a.b"]`, sorted. */
function flatten(messages: unknown, prefix = ""): string[] {
  if (messages === null || typeof messages !== "object" || Array.isArray(messages)) return [prefix];
  return Object.entries(messages as Messages)
    .flatMap(([key, value]) => flatten(value, prefix ? `${prefix}.${key}` : key))
    .sort();
}

function leaf(messages: Messages, key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => (node as Messages | undefined)?.[part], messages);
}

const enVehicle = (en as Messages).vehicle as Messages;
const arVehicle = (ar as Messages).vehicle as Messages;

describe("vehicle strings", () => {
  it("has the same keys in en and ar", () => {
    expect(flatten(arVehicle)).toEqual(flatten(enVehicle));
  });

  it("has no empty string", () => {
    for (const messages of [enVehicle, arVehicle]) {
      for (const key of flatten(messages)) {
        const value = leaf(messages, key);
        expect(typeof value === "string" && value.trim().length > 0, key).toBe(true);
      }
    }
  });

  it("words every tracker status and every form problem the rules can give", () => {
    for (const key of ["moving", "parked", "stale", "noPosition", "syncLate", "unknownTracker"]) {
      expect(leaf(enVehicle, `tracker.${key}`), key).toBeTypeOf("string");
    }
    for (const key of ["vehicle", "type", "description", "odometer", "photos"]) {
      expect(leaf(enVehicle, `form.problem.${key}`), key).toBeTypeOf("string");
    }
  });
});
