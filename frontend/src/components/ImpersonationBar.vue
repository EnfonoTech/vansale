<script setup lang="ts">
/**
 * Shown while the Administrator impersonates this user from the desk (see
 * app/web-session.ts), like the desk's "Impersonating" pill: everything done
 * here is done as the user. Stop signs the session out, as the desk's Log out
 * ends an impersonation.
 */
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { logout } from "@/api/auth";
import Icon from "@/components/Icon.vue";
import { useApprovalsStore } from "@/stores/approvals";
import { useConfirmStore } from "@/stores/confirm";
import { usePushStore } from "@/stores/push";
import { useSessionStore } from "@/stores/session";
import { useSyncStore } from "@/stores/sync";

const { t } = useI18n();
const router = useRouter();
const session = useSessionStore();
const sync = useSyncStore();
const confirm = useConfirmStore();
const approvals = useApprovalsStore();
const push = usePushStore();

const who = computed(() => session.fullName || session.user || "");
const busy = ref(false);

async function stop() {
  if (busy.value) return;
  busy.value = true;
  try {
    // The user's unsent work would wait on this browser for them to sign in
    // here: let it reach the server first, as Log out in More asks.
    await sync.refresh();
    if (sync.pending > 0) {
      await confirm
        .ask({
          title: t("impersonation.syncFirstTitle"),
          message: t("impersonation.syncFirst", { count: sync.pending }),
          confirmText: "OK",
          cancelText: t("impersonation.close"),
        })
        .catch(() => false);
      return;
    }
    const sure = await confirm
      .ask({
        title: t("impersonation.stopTitle"),
        message: t("impersonation.stopMessage"),
        confirmText: t("impersonation.stopConfirm"),
        cancelText: t("impersonation.cancel"),
        danger: true,
      })
      .catch(() => false);
    if (!sure) return;
    try {
      await logout();
    } catch {
      // Offline or refused: the server session (and the impersonation) stays,
      // and the next start here takes it on again. Forgotten here either way.
    } finally {
      approvals.reset();
      push.reset();
      session.logout();
      await router.replace({ name: "login" });
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="impersonation-bar" role="status">
    <Icon name="user" :size="16" />
    <span class="impersonation-bar__text">{{ t("impersonation.banner", { user: who }) }}</span>
    <button type="button" class="impersonation-bar__stop" :disabled="busy" @click="stop">
      {{ t("impersonation.stop") }}
    </button>
  </div>
</template>

<style scoped>
.impersonation-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.4rem max(0.75rem, calc((100% - var(--max-content)) / 2));
  background: var(--danger);
  color: #fff;
  font-size: 0.85rem;
  font-weight: 600;
}
.impersonation-bar__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.impersonation-bar__stop {
  flex: none;
  padding: 0.2rem 0.75rem;
  border: 1px solid rgba(255, 255, 255, 0.7);
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.impersonation-bar__stop:disabled {
  opacity: 0.6;
}
</style>
