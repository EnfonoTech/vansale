/**
 * Session state — persists across app kill so offline PIN unlock still
 * knows who the user is, which credentials to present, and when the
 * last successful PIN verification happened (for 2h grace period).
 *
 * Also caches the user's Vansale Configuration defaults (company,
 * warehouse, cost center) so forms can pre-fill them even when offline.
 *
 * See fatehhr lesson §5.3: PIN session window stored as `pinVerifiedAt`.
 */
import { defineStore } from "pinia";
import { isOnline } from "@/app/online";
import type { ConfigDefaults } from "@/api/me";
import { clearApprovalsCache } from "@/features/approvals/cache";

const LS_KEY = "vansale.session";
const PIN_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours

interface Persisted {
  user: string | null;
  fullName: string | null;
  email: string | null;
  language: string;
  pinVerifiedAt: number | null;
  defaults: ConfigDefaults | null;
  /**
   * Effective PIN requirement (user row -> van -> global), delivered by the
   * login response and refreshed on every `configDefaults`. Persisted so an
   * offline relaunch does not fall back to prompting for a PIN the admin
   * switched off.
   */
  requirePin: boolean;
  /**
   * Whether the server has a PIN on file for this user (login response).
   * The PIN screen uses it to choose "Enter PIN" vs "Set a PIN"; deciding by
   * `pinVerifiedAt` asked to set a new PIN after every logout + login and
   * overwrote the existing one. null = unknown (sessions from older builds).
   */
  hasPin: boolean | null;
  /**
   * The Administrator impersonating `user` from the desk (User > Impersonate),
   * else null. The web app follows the browser's session (app/web-session.ts);
   * while impersonating there is no PIN: it is the user's own lock, and the
   * Administrator is already signed in on the desk.
   */
  impersonatedBy: string | null;
}

function loadPersisted(): Persisted {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (raw) return { ...initial(), ...(JSON.parse(raw) as Partial<Persisted>) };
  } catch {
    /* ignore corrupt localStorage */
  }
  return initial();
}

function initial(): Persisted {
  return {
    user: null,
    fullName: null,
    email: null,
    language: "en",
    pinVerifiedAt: null,
    defaults: null,
    requirePin: true,
    hasPin: null,
    impersonatedBy: null,
  };
}

function persist(state: Persisted): void {
  window.localStorage.setItem(LS_KEY, JSON.stringify(state));
}

export const useSessionStore = defineStore("session", {
  state: (): Persisted => loadPersisted(),
  getters: {
    isAuthenticated: (s) => Boolean(s.user),
    /** Someone else is acting as this user (desk impersonation). */
    impersonating: (s) => Boolean(s.impersonatedBy),
    /** False when the admin turned PIN unlock off for this user or van, or while impersonating. */
    pinRequired: (s) => !s.impersonatedBy && s.requirePin !== false,
    // A disabled PIN is always "valid" — the guard must not bounce the user
    // to a screen that would ask for a PIN they were never asked to set.
    // Nor is the PIN asked while impersonating: it is the user's own lock.
    pinStillValid: (s) =>
      Boolean(s.impersonatedBy) ||
      s.requirePin === false ||
      (s.pinVerifiedAt !== null && Date.now() - s.pinVerifiedAt < PIN_WINDOW_MS),
    defaultWarehouse: (s) => s.defaults?.default_warehouse ?? null,
    defaultCostCenter: (s) => s.defaults?.default_cost_center ?? null,
    defaultCompany: (s) => s.defaults?.company ?? null,
    currency: (s) => s.defaults?.currency ?? null,
    isVanUser: (s) => Boolean(s.defaults?.is_van_user),
    /**
     * The app has its van screens (Home, Sales, Customers, Stock or Route):
     * the user is a Van User or a Van Manager, a System Manager (or
     * Administrator), or has a van assigned (`van_code`). A salesman set up
     * with a van but without either role still sells from it, so the van alone
     * counts: the role flags are not the only way in. An administrator had the
     * van screens before approvals existed and keeps them. Anyone else, on a
     * site with approvals, gets the approvals-only shell and no van endpoint
     * is called for them.
     *
     * While the settings have not loaded (`defaults` is null) the answer is
     * yes, like the other getters for unloaded settings, so the nav does not
     * flicker and nobody is moved by a guess. Code that must not call a van
     * endpoint before it knows (App.vue's cache warm-up) checks `defaults`
     * itself as well.
     */
    hasVanShell: (s) =>
      s.defaults == null
        ? true
        : Boolean(
            s.defaults.is_van_user ||
              s.defaults.is_van_manager ||
              s.defaults.is_system_manager ||
              s.defaults.van_code,
          ),
    /** Approvals (Permission Manager) are on for this site; off on older servers. */
    approvalsEnabled: (s) => s.defaults?.approvals?.enabled === true,
    /** The user drives a vehicle (sf_fleet): the Vehicle screen is theirs; off on older servers. */
    vehicleEnabled: (s) => s.defaults?.vehicle?.enabled === true,
    requireLocation: (s) => Boolean(s.defaults?.require_location),
    /**
     * Route planning is opt-out per van. Defaults to true while `defaults`
     * is still null (first paint, or a site that predates the field) so the
     * Route tab never flickers away on an app that does use routes.
     */
    routeEnabled: (s) => s.defaults?.enable_route !== false,
    /**
     * Whether the driver may switch an invoice line to another of the item's
     * UOMs. Defaults to true while `defaults` is null so the selector does not
     * flicker away on first paint of a van that does allow it.
     */
    uomChangeAllowed: (s) => s.defaults?.allow_uom_change !== false,
    vanPriceList: (s) => s.defaults?.selling_price_list ?? null,
    /** Decimals for amounts and totals (System Settings currency precision). */
    currencyPrecision: (s) => s.defaults?.currency_precision ?? 2,
    /** Decimals for rates: Sales Invoice Item.rate's own precision when set in
     *  Customize Form, else the currency precision. */
    ratePrecision: (s) => s.defaults?.rate_precision ?? s.defaults?.currency_precision ?? 2,
    /** Configured print formats (null → the app's own defaults). */
    printFormats: (s) => s.defaults?.print_formats ?? null,
    printBehaviour: (s) => s.defaults?.print ?? null,
    /** "Show PDF button" setting (van → global); shown unless turned off. */
    showPdfButton: (s) => s.defaults?.print?.pdf_button !== false,
    showShareButton: (s) => s.defaults?.print?.share_button !== false,
    customerForm: (s) => s.defaults?.customer_form ?? null,
    /** Steel Force loyalty (write-off at payment); null = not offered. */
    loyalty: (s) => s.defaults?.loyalty ?? null,
    /** Steel Force site (sf_trading's rules run on every save). */
    steelforce: (s) => s.defaults?.steelforce === true,
    /** Lists a line may be priced from (offer lists); empty = no choice per line. */
    rowPriceLists: (s): string[] => s.defaults?.row_price_lists ?? [],
    splitPayment: (s) => Boolean(s.defaults?.split_payment),
    advancePayment: (s) => Boolean(s.defaults?.advance_payment),
    lineDiscount: (s) => s.defaults?.invoice_options?.line_discount !== false,
    applyDiscountOn: (s) => s.defaults?.invoice_options?.apply_discount_on ?? "Grand Total",
    defaultPaymentType: (s): "cash" | "credit" => s.defaults?.invoice_options?.default_payment ?? "cash",
    paymentDelete: (s) => s.defaults?.payment_delete !== false,
    confirmSubmit: (s) => s.defaults?.confirm_submit === true,
    returnWithoutInvoice: (s) => Boolean(s.defaults?.return_without_invoice),
    /** Invoice moves stock (van sale). On unless the server says otherwise. */
    updateStock: (s) => s.defaults?.selling_flow?.update_stock !== false,
    quotationNextStep: (s) => s.defaults?.selling_flow?.quotation_next_step ?? "Sales Order",
    askDriver: (s) => s.defaults?.selling_flow?.ask_driver === true,
    orderPaymentType: (s) => s.defaults?.selling_flow?.order_payment_type === true,
    /** Draft sales may be printed; on unless the server says the site refuses it. */
    draftSalePrint: (s) => s.defaults?.selling_flow?.draft_sale_print !== false,
    /** Server's return reasons; null = use the app's built-in list. */
    returnReasons: (s) => (s.defaults?.selling_flow?.return_reasons?.length ? s.defaults.selling_flow.return_reasons : null),
  },
  actions: {
    setLogin(payload: { user: string; fullName: string; email: string; language?: string; impersonatedBy?: string | null }) {
      this.user = payload.user;
      this.fullName = payload.fullName;
      this.email = payload.email;
      // A sign-in is the user's own unless the session says otherwise.
      this.impersonatedBy = payload.impersonatedBy ?? null;
      if (payload.language) this.language = payload.language;
      persist(this.$state);
    },
    markPinVerified() {
      this.pinVerifiedAt = Date.now();
      persist(this.$state);
    },
    clearPinWindow() {
      this.pinVerifiedAt = null;
      persist(this.$state);
    },
    setRequirePin(required: boolean) {
      this.requirePin = required;
      persist(this.$state);
    },
    setHasPin(hasPin: boolean) {
      this.hasPin = hasPin;
      persist(this.$state);
    },
    /**
     * Re-read the server's config for this user (module toggles, warehouse,
     * price list, currency).
     *
     * Needed because `defaults` used to be fetched only at login and PIN
     * unlock. Once login started persisting until uninstall, an admin
     * switching route planning or PIN off in ERPNext could take hours to
     * reach a running app — or never, if the driver's PIN window kept
     * renewing. Called on app start and on resume from background.
     *
     * Silent on failure: offline is the normal case in a van, and the
     * persisted copy stays authoritative until the next successful call.
     */
    async refreshDefaults(): Promise<void> {
      if (!this.user) return;
      if (!isOnline()) return;
      try {
        const { configDefaults } = await import("@/api/me");
        this.setDefaults(await configDefaults());
      } catch {
        /* keep the persisted defaults */
      }
    },
    setDefaults(defaults: ConfigDefaults) {
      this.defaults = defaults;
      if (typeof defaults.require_pin === "boolean") this.requirePin = defaults.require_pin;
      if (defaults.full_name) this.fullName = defaults.full_name;
      if (defaults.language) this.language = defaults.language;
      persist(this.$state);
    },
    logout() {
      // The saved approvals inbox is the user's own: it goes with them.
      clearApprovalsCache();
      this.$patch(initial());
      persist(this.$state);
    },
  },
});
