import { describe, expect, it } from "vitest";
import { homeWithoutVan, routeAllowedWithoutVan, withoutVan } from "../shell";

const noVan = { defaults: { is_van_user: false }, hasVanShell: false };
const van = { defaults: { is_van_user: true }, hasVanShell: true };

describe("withoutVan", () => {
  it("is for a signed-in user with no van app who has approvals", () => {
    expect(withoutVan({ ...noVan, approvalsEnabled: true, vehicleEnabled: false })).toBe(true);
  });

  it("is for a signed-in user with no van app who drives a vehicle", () => {
    expect(withoutVan({ ...noVan, approvalsEnabled: false, vehicleEnabled: true })).toBe(true);
    expect(withoutVan({ ...noVan, approvalsEnabled: true, vehicleEnabled: true })).toBe(true);
  });

  it("is not for a user who has the van app, approvals and a vehicle or not", () => {
    expect(withoutVan({ ...van, approvalsEnabled: true, vehicleEnabled: true })).toBe(false);
    expect(withoutVan({ ...van, approvalsEnabled: false, vehicleEnabled: false })).toBe(false);
  });

  it("waits for the settings: unknown is not without-van", () => {
    expect(withoutVan({ defaults: null, hasVanShell: false, approvalsEnabled: true, vehicleEnabled: true })).toBe(false);
    expect(withoutVan({ defaults: null, hasVanShell: true, approvalsEnabled: true, vehicleEnabled: true })).toBe(false);
  });

  it("never traps anyone in a shell with nothing in it", () => {
    expect(withoutVan({ ...noVan, approvalsEnabled: false, vehicleEnabled: false })).toBe(false);
  });
});

describe("homeWithoutVan", () => {
  it("is the vehicle for a driver, approvals otherwise", () => {
    expect(homeWithoutVan({ vehicleEnabled: true })).toBe("vehicle");
    expect(homeWithoutVan({ vehicleEnabled: false })).toBe("approvals");
  });
});

describe("routeAllowedWithoutVan", () => {
  it.each(["vehicle", "approvals", "approval-detail", "more", "pin", "login", "setup"])("allows %s", (name) => {
    expect(routeAllowedWithoutVan(name)).toBe(true);
  });

  it.each([
    "dashboard",
    "customers",
    "customer-detail",
    "invoices",
    "invoice-new",
    "payment-new",
    "leads",
    "quotations",
    "orders",
    "returns",
    "route-today",
    "van-stock",
    "sync-errors",
    "sync-edit-entry",
    "print-view",
  ])("sends %s (a van screen) away", (name) => {
    expect(routeAllowedWithoutVan(name)).toBe(false);
  });

  it("does not allow an unnamed route", () => {
    expect(routeAllowedWithoutVan(undefined)).toBe(false);
    expect(routeAllowedWithoutVan(null)).toBe(false);
    expect(routeAllowedWithoutVan(Symbol("x"))).toBe(false);
  });
});
