/**
 * The app of a user without the van screens.
 *
 * A user with no van app (neither Van User, Van Manager, System Manager nor an
 * assigned van: the session's `hasVanShell`) reads no van endpoint. When they
 * have something else to open, they get just that and More:
 *
 * - Vehicle, when they drive one (sf_fleet; `vehicleEnabled`);
 * - Approvals, when the site has them (Permission Manager; `approvalsEnabled`).
 *
 * With neither there would be nothing to show, so nobody is moved into this
 * shell: they keep the van shell as before. Unknown until the user's settings
 * have loaded (`defaults` is null): nobody is moved by a guess.
 */

/** The parts of the session store the rule reads. */
export interface ShellFlags {
  defaults: unknown;
  hasVanShell: boolean;
  approvalsEnabled: boolean;
  vehicleEnabled: boolean;
}

/** The user gets the shell without van screens (see above). */
export function withoutVan(session: ShellFlags): boolean {
  return (
    session.defaults != null && !session.hasVanShell && (session.approvalsEnabled || session.vehicleEnabled)
  );
}

/** Their first screen: their vehicle when they drive one, else Approvals. */
export function homeWithoutVan(session: Pick<ShellFlags, "vehicleEnabled">): "vehicle" | "approvals" {
  return session.vehicleEnabled ? "vehicle" : "approvals";
}

/** The screens a user without the van app may open; every other screen is a van screen. */
const WITHOUT_VAN = new Set(["vehicle", "approvals", "approval-detail", "more", "pin", "login", "setup"]);

/** Whether the route named `name` may be opened by a user without the van app. */
export function routeAllowedWithoutVan(name: string | symbol | null | undefined): boolean {
  return typeof name === "string" && WITHOUT_VAN.has(name);
}
