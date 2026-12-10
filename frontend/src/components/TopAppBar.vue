<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import { useBranding } from "@/app/branding";
import { useOnline } from "@/app/online";
import { useSessionStore } from "@/stores/session";
import { useSyncStore } from "@/stores/sync";
import Icon from "./Icon.vue";

const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const sync = useSyncStore();
const online = useOnline();
const { t } = useI18n();

const TITLES: Record<string, string> = {
  dashboard: "Home",
  customers: "Customers",
  "customer-new": "New customer",
  "customer-detail": "Customer",
  "customer-statement": "Statement",
  "customer-address": "Address",
  "customer-contact": "Contact",
  invoices: "Invoices",
  "invoice-new": "New invoice",
  "invoice-detail": "Invoice",
  "invoice-return": "Sales return",
  leads: "Leads",
  "lead-new": "New lead",
  "lead-edit": "Edit lead",
  "lead-detail": "Lead",
  quotations: "Quotations",
  "quotation-new": "New quotation",
  "quotation-edit": "Edit quotation",
  "quotation-detail": "Quotation",
  orders: "Sales orders",
  "order-new": "New sales order",
  "order-edit": "Edit sales order",
  "order-detail": "Sales order",
  returns: "Returns",
  "return-new": "Bulk return",
  payments: "Payments",
  "payment-new": "Collect payment",
  "payment-detail": "Payment",
  "route-today": "Today's route",
  "van-stock": "Van stock",
  "sync-errors": "Sync errors",
  more: "More",
  "print-view": "Print",
};

/** Screens whose title is translated (the language files), so it is not in `TITLES`. */
const TRANSLATED_TITLES: Record<string, string> = {
  approvals: "approvalsInbox.title",
  vehicle: "vehicle.title",
  "approval-detail": "approvalsInbox.detailTitle",
};

/**
 * Hierarchical back: each screen declares its parent so tapping
 * the top-bar back arrow walks UP the tree, not along raw browser
 * history. Detail → list → home. For screens that need to pass
 * params back to the parent (e.g. statement → customer-detail),
 * the mapper receives the current route params.
 *
 * Screens not in this map fall through to `router.back()` or home.
 */
type RouteTarget = { name: string; params?: Record<string, string> };
type RouteLike = { name?: string; params?: Record<string, unknown> };
const PARENTS: Record<string, (r: RouteLike) => RouteTarget> = {
  customers: () => ({ name: "dashboard" }),
  invoices: () => ({ name: "dashboard" }),
  returns: () => ({ name: "dashboard" }),
  leads: () => ({ name: "more" }),
  quotations: () => ({ name: "more" }),
  orders: () => ({ name: "more" }),
  "lead-new": () => ({ name: "leads" }),
  "lead-detail": () => ({ name: "leads" }),
  "lead-edit": (r) => ({ name: "lead-detail", params: { name: String(r.params?.name ?? "") } }),
  "quotation-new": () => ({ name: "quotations" }),
  "quotation-detail": () => ({ name: "quotations" }),
  "quotation-edit": (r) => ({ name: "quotation-detail", params: { name: String(r.params?.name ?? "") } }),
  "order-new": () => ({ name: "orders" }),
  "order-detail": () => ({ name: "orders" }),
  "order-edit": (r) => ({ name: "order-detail", params: { name: String(r.params?.name ?? "") } }),
  "route-today": () => ({ name: "dashboard" }),
  "van-stock": () => ({ name: "dashboard" }),
  more: () => ({ name: "dashboard" }),
  vehicle: () => ({ name: "more" }),
  "customer-new": () => ({ name: "customers" }),
  "customer-detail": () => ({ name: "customers" }),
  "customer-statement": (r) => ({
    name: "customer-detail",
    params: { name: String(r.params?.name ?? "") },
  }),
  "customer-address": (r) => ({
    name: "customer-detail",
    params: { name: String(r.params?.name ?? "") },
  }),
  "customer-contact": (r) => ({
    name: "customer-detail",
    params: { name: String(r.params?.name ?? "") },
  }),
  "invoice-new": () => ({ name: "invoices" }),
  "invoice-detail": () => ({ name: "invoices" }),
  "invoice-return": (r) => ({
    name: "invoice-detail",
    params: { name: String(r.params?.name ?? "") },
  }),
  "payment-new": () => ({ name: "dashboard" }),
  payments: () => ({ name: "dashboard" }),
  "payment-detail": () => ({ name: "payments" }),
  "return-new": () => ({ name: "returns" }),
  "sync-errors": () => ({ name: "more" }),
  "print-view": (r) => {
    // Print is launched from invoice detail or statement.
    // Default back to invoice-detail when we have the invoice name.
    const dt = String(r.params?.doctype ?? "");
    const nm = String(r.params?.name ?? "");
    if (dt === "Sales Invoice" && nm) {
      return { name: "invoice-detail", params: { name: nm } };
    }
    if (dt === "Quotation" && nm) return { name: "quotation-detail", params: { name: nm } };
    if (dt === "Sales Order" && nm) return { name: "order-detail", params: { name: nm } };
    return { name: "dashboard" };
  },
};

const { branding } = useBranding();

const title = computed(() => {
  const name = String(route.name ?? "");
  return TRANSLATED_TITLES[name] ? t(TRANSLATED_TITLES[name]) : (TITLES[name] ?? branding.value.appName);
});

const subtitle = computed(() => {
  if (!session.defaults) return "";
  const parts = [
    session.defaults.van_code,
    session.defaults.default_warehouse,
  ].filter(Boolean);
  return parts.join(" · ");
});

const showBack = computed(() => {
  const r = String(route.name ?? "");
  return [
    "customer-new",
    "customer-detail",
    "customer-statement",
    "customer-address",
    "customer-contact",
    "invoice-new",
    "invoice-detail",
    "invoice-return",
    "lead-new", "lead-detail", "lead-edit",
    "quotation-new", "quotation-detail", "quotation-edit",
    "order-new", "order-detail", "order-edit",
    "return-new",
    "payment-new",
    "sync-errors",
    "print-view",
    "approval-detail",
  ].includes(r);
});

const showSync = computed(() => {
  const r = String(route.name ?? "");
  return r && !["login", "pin"].includes(r);
});

const syncTone = computed(() => {
  if (!online.value) return "offline";
  if (sync.draining) return "syncing";
  if (sync.lastError || sync.pending > 0) return "pending";
  return "ok";
});

function onBack() {
  const rn = String(route.name ?? "");
  // A detail opened from the inbox goes back to it (and its tab); one opened
  // from a link, with nothing behind it, goes to the inbox.
  if (rn === "approval-detail") {
    if (window.history.state?.back) router.back();
    else void router.push({ name: "approvals" });
    return;
  }
  const parent = PARENTS[rn];
  if (parent) {
    void router.push(parent({ name: rn, params: route.params as Record<string, unknown> }));
    return;
  }
  router.back();
}

function onSyncTap() {
  if (sync.pending > 0 || sync.lastError) {
    void router.push({ name: "sync-errors" });
  } else if (online.value) {
    void sync.requestDrain();
  }
}
</script>

<template>
  <header class="top-bar">
    <button v-if="showBack" class="icon-only" type="button" @click="onBack" aria-label="Back">
      <Icon name="back" :size="20" />
    </button>
    <div class="title-block">
      <strong>{{ title }}</strong>
      <span v-if="subtitle" class="subtitle">{{ subtitle }}</span>
    </div>
    <button
      v-if="showSync"
      class="sync-chip"
      type="button"
      :data-tone="syncTone"
      @click="onSyncTap"
      aria-label="Sync status"
    >
      <Icon v-if="!online" name="wifi-off" :size="16" />
      <Icon v-else-if="sync.draining" name="sync" :size="16" class="spin" />
      <Icon v-else-if="syncTone === 'pending'" name="alert" :size="16" />
      <Icon v-else name="wifi" :size="16" />
      <span v-if="sync.pending > 0">{{ sync.pending }}</span>
    </button>
  </header>
</template>

<style scoped>
.top-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  height: var(--top-bar-height);
  /* Contents line up with the page column on wide screens. */
  padding: 0 max(0.75rem, calc((100% - var(--max-content)) / 2));
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--border);
}
.icon-only {
  background: var(--surface-sunk);
  color: var(--text);
}
.title-block {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.1;
}
.title-block strong {
  font-size: var(--text-lg);
  font-weight: 600;
  letter-spacing: -0.005em;
}
.subtitle {
  font-size: var(--text-xs);
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sync-chip {
  min-height: 2.25rem;
  padding: 0 0.7rem;
  border-radius: var(--radius-pill);
  background: var(--surface-sunk);
  color: var(--text-muted);
  font-size: var(--text-xs);
  font-weight: 600;
  gap: 0.3rem;
}
.sync-chip[data-tone="ok"] { color: var(--success); background: var(--success-soft); }
.sync-chip[data-tone="pending"] { color: var(--warning); background: var(--warning-soft); }
.sync-chip[data-tone="offline"] { color: var(--danger); background: var(--danger-soft); }
.sync-chip[data-tone="syncing"] { color: var(--primary); background: var(--primary-soft); }

.spin { animation: rotate 1.1s linear infinite; }
@keyframes rotate { to { transform: rotate(360deg); } }
</style>
