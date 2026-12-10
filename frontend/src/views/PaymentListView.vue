<script setup lang="ts">
/**
 * Payment Entries list — scoped by the backend to the logged-in user
 * (via `list_mine`). Drafts are included so the user can open them,
 * edit or delete. Submitted entries are read-only from here — tap
 * opens the receipt view where Print is available.
 */
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { listMine } from "@/api/payment";
import { useSessionStore } from "@/stores/session";
import Icon from "@/components/Icon.vue";
import ListSearch from "@/components/ListSearch.vue";
import SarSymbol from "@/components/SarSymbol.vue";
import CustomerName from "@/components/CustomerName.vue";

const router = useRouter();
const route = useRoute();
// ?awaiting=1 (from Home): only collections still waiting for the office.
const awaiting = computed(() => route.query.awaiting === "1");
watch(awaiting, () => { rows.value = []; void load(); });
const session = useSessionStore();
const rows = ref<Array<Record<string, unknown>>>([]);
const err = ref("");
const loading = ref(false);
// Searches on the server, so older entries beyond the latest page are found.
const search = ref("");
let searchTimer: number | undefined;
watch(search, () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(load, 300);
});

const CACHE_KEY = "vansale.payments.v1";

async function load() {
  err.value = "";

  // SWR paint: previous snapshot instantly, then refresh.
  const term = search.value.trim();
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!term && !awaiting.value && raw && rows.value.length === 0) {
      rows.value = JSON.parse(raw);
    }
  } catch { /* ignore */ }

  loading.value = rows.value.length === 0;
  try {
    const fresh = await listMine(awaiting.value ? 200 : 50, undefined, term || undefined, awaiting.value);
    rows.value = fresh;
    // The snapshot is the unfiltered list only.
    if (!term && !awaiting.value) {
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(fresh)); } catch { /* quota */ }
    }
  } catch (e) {
    if (rows.value.length === 0) err.value = e instanceof Error ? e.message : String(e);
  } finally {
    loading.value = false;
  }
}

onMounted(load);

function fmt(n: unknown): string {
  const num = typeof n === "number" ? n : Number(n) || 0;
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: session.currencyPrecision,
    minimumFractionDigits: session.currencyPrecision,
  }).format(num);
}

function tone(docstatus: unknown, status: unknown): string {
  if (Number(docstatus) === 0) return "info";
  const s = String(status || "").toLowerCase();
  if (s === "submitted") return "success";
  if (s === "cancelled") return "danger";
  return "success";
}

const awaitingTotal = computed(() => rows.value.reduce((t, r) => t + (Number(r.paid_amount) || 0), 0));

function statusLabel(docstatus: unknown, status: unknown): string {
  if (Number(docstatus) === 0) return "Draft";
  return String(status || "Submitted");
}
</script>

<template>
  <div class="stack">

    <!-- Search and New share one row (fits a small phone). -->
    <div class="toolbar">
      <ListSearch v-model="search" placeholder="Search payments" />
      <button class="new-btn" :aria-label="'New payment'" @click="router.push({ name: 'payment-new' })">
        <Icon name="plus" :size="18" /> New
      </button>
    </div>

    <div v-if="awaiting" class="filter-row">
      <span class="pill" data-tone="warning">
        <Icon name="clock" :size="14" /> Awaiting office approval
        <template v-if="rows.length"> · {{ rows.length }} · <SarSymbol :code="session.currency" />{{ fmt(awaitingTotal) }}</template>
      </span>
      <button type="button" class="link-btn" @click="router.replace({ name: 'payments' })">
        <Icon name="x" :size="13" /> Show all
      </button>
    </div>

    <p v-if="err" class="error">{{ err }}</p>

    <div v-if="loading && rows.length === 0" class="stack">
      <div class="skeleton" style="height:3.25rem" />
      <div class="skeleton" style="height:3.25rem" />
      <div class="skeleton" style="height:3.25rem" />
    </div>
    <div v-else-if="rows.length === 0 && search.trim()" class="empty">
      <Icon name="search" :size="32" class="empty-icon" />
      <strong>No matches</strong>
      <span class="muted">Nothing found for “{{ search.trim() }}”.</span>
    </div>
    <div v-else-if="rows.length === 0 && awaiting" class="empty">
      <Icon name="check" :size="32" class="empty-icon" />
      <strong>Nothing awaiting the office</strong>
      <span class="muted">Every collection has been approved.</span>
    </div>
    <div v-else-if="rows.length === 0" class="empty">
      <Icon name="payment" :size="32" class="empty-icon" />
      <strong>No payments yet</strong>
      <span class="muted">Collect your first payment of the day.</span>
      <button @click="router.push({ name: 'payment-new' })">Collect payment</button>
    </div>
    <ul v-else class="list">
      <li
        v-for="r in rows"
        :key="String(r.name)"
        class="item"
        role="button"
        tabindex="0"
        @click="router.push({ name: 'payment-detail', params: { name: String(r.name) } })"
        @keyup.enter="router.push({ name: 'payment-detail', params: { name: String(r.name) } })"
      >
        <div class="body">
          <CustomerName :title="r.party_title" :name="r.party_name" :id="r.party" />
          <span class="muted xsmall">
            {{ r.name }} · {{ r.posting_date }}
            <template v-if="r.mode_of_payment"> · {{ r.mode_of_payment }}</template>
          </span>
        </div>
        <div class="right">
          <strong><SarSymbol :code="session.currency" />{{ fmt(r.paid_amount) }}</strong>
          <span class="pill" :data-tone="tone(r.docstatus, r.status)">
            {{ statusLabel(r.docstatus, r.status) }}
          </span>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.filter-row { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; }
.link-btn { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 0.25rem; color: var(--primary); font-size: var(--text-sm); font-weight: 600; }
.toolbar { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.5rem; align-items: center; }
.new-btn { height: 2.75rem; min-height: 0; padding: 0 0.95rem; white-space: nowrap; }

.list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.5rem; }
.item {
  background: var(--surface);
  border-radius: var(--radius);
  padding: 0.75rem 0.85rem;
  box-shadow: var(--shadow-sm);
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.75rem;
  align-items: center;
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease), box-shadow var(--dur-fast) var(--ease);
}
.item:active { transform: scale(0.99); }
.item:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.body { display: flex; flex-direction: column; gap: 0.15rem; min-width: 0; }
.right { text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: 0.25rem; }
.right strong { font-variant-numeric: tabular-nums; }
.truncate { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
