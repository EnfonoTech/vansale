<script setup lang="ts">
/**
 * Vehicle: the driver's vehicle, Request Service, and their requests
 * (sf_fleet, `api/vehicle.ts`). For a user who is the Employee on a Vehicle
 * (`session.vehicleEnabled`): a van salesman reaches it from More; a driver
 * without a van gets it as the first screen (`features/shell.ts`).
 *
 * Needs a connection: nothing here is queued offline. A request is sent
 * first and its photos after it, one by one; a photo that fails leaves the
 * request standing and says so.
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { ApiError, NetworkError } from "@/api/client";
import * as api from "@/api/vehicle";
import type { DriverHome, NewRequest, ServiceRequest } from "@/api/vehicle";
import { readAttachment } from "@/features/approvals/detail-attach";
import { plainText } from "@/features/approvals/plain-text";
import { MAX_PHOTOS, kmText, requestProblem, requestTone, stampText, trackerStatus } from "@/features/vehicle/rules";
import { useOnline } from "@/app/online";
import { useConfirmStore } from "@/stores/confirm";
import { useToastStore } from "@/stores/toasts";
import Icon from "@/components/Icon.vue";

const { t, locale } = useI18n();
const online = useOnline();
const confirm = useConfirmStore();
const toasts = useToastStore();

const data = ref<DriverHome | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

/** The server's refusal as plain text, or the connection's. */
function messageOf(err: unknown): string {
  if (err instanceof NetworkError) return t("vehicle.offline");
  if (err instanceof ApiError) return plainText(err.serverMessage || err.message) || t("vehicle.failed");
  return t("vehicle.failed");
}

async function load() {
  if (!online.value) {
    error.value = t("vehicle.offline");
    return;
  }
  loading.value = true;
  error.value = null;
  try {
    data.value = await api.home();
  } catch (err) {
    error.value = messageOf(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch(online, (now) => {
  if (now && !data.value) void load();
});

const lang = computed(() => String(locale.value));
const vehicles = computed(() => data.value?.vehicles ?? []);
const requests = computed(() => data.value?.requests ?? []);

// ─── New request ────────────────────────────────────────────────────────────

const formOpen = ref(false);
const sending = ref(false);
const problem = ref<string | null>(null);
const form = reactive<NewRequest>({ vehicle: "", request_type: "", priority: "Normal", description: "", odometer: "" });

interface Photo {
  file: File;
  url: string;
}
const photos = ref<Photo[]>([]);

function dropPhotos() {
  for (const photo of photos.value) URL.revokeObjectURL(photo.url);
  photos.value = [];
}
onBeforeUnmount(dropPhotos);

function openForm(vehicle?: string) {
  form.vehicle = vehicle ?? vehicles.value[0]?.name ?? "";
  form.request_type = "";
  form.priority = "Normal";
  form.description = "";
  form.odometer = "";
  problem.value = null;
  dropPhotos();
  formOpen.value = true;
}

function closeForm() {
  formOpen.value = false;
  dropPhotos();
}

const formVehicle = computed(() => vehicles.value.find((v) => v.name === form.vehicle) ?? null);

function onPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const picked = Array.from(input.files ?? []).filter((file) => (file.type || "").startsWith("image/"));
  input.value = "";
  const room = MAX_PHOTOS - photos.value.length;
  if (picked.length > room) toasts.error(t("vehicle.form.problem.photos", { max: MAX_PHOTOS }));
  for (const file of picked.slice(0, Math.max(room, 0))) {
    photos.value.push({ file, url: URL.createObjectURL(file) });
  }
}

function removePhoto(index: number) {
  const [photo] = photos.value.splice(index, 1);
  if (photo) URL.revokeObjectURL(photo.url);
}

async function send() {
  problem.value = requestProblem(form, photos.value.length);
  if (problem.value) return;
  if (!online.value) {
    toasts.error(t("vehicle.offline"));
    return;
  }
  sending.value = true;
  try {
    const made = await api.createRequest({ ...form, description: form.description.trim(), odometer: form.odometer.trim() });
    let failed = 0;
    for (const photo of photos.value) {
      try {
        const payload = await readAttachment(photo.file);
        await api.attachPhoto(made.name, payload.filename, payload.base64);
      } catch {
        failed += 1;
      }
    }
    closeForm();
    if (failed) toasts.error(t("vehicle.form.photosFailed", { name: made.name, count: failed }), 6000);
    else toasts.success(plainText(made.message) || t("vehicle.form.sent", { name: made.name }), 3500);
    await load();
  } catch (err) {
    toasts.error(messageOf(err));
  } finally {
    sending.value = false;
  }
}

// ─── Requests ───────────────────────────────────────────────────────────────

const cancelling = ref<string | null>(null);

async function cancel(request: ServiceRequest) {
  const ok = await confirm.ask({
    title: t("vehicle.cancel.title"),
    message: t("vehicle.cancel.message", { name: request.name }),
    confirmText: t("vehicle.cancel.confirm"),
    cancelText: t("vehicle.cancel.keep"),
    danger: true,
  });
  if (!ok) return;
  cancelling.value = request.name;
  try {
    const out = await api.cancelRequest(request.name);
    toasts.success(plainText(out.message) || t("vehicle.cancel.done", { name: request.name }));
    await load();
  } catch (err) {
    toasts.error(messageOf(err));
  } finally {
    cancelling.value = null;
  }
}

function tracker(status: string) {
  const known = trackerStatus(status);
  if (!known) return null;
  return { text: known.key ? t(known.key) : known.text, tone: known.tone };
}

function mapsUrl(latitude: number | null, longitude: number | null): string | null {
  if (latitude == null || longitude == null) return null;
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}
</script>

<template>
  <div class="stack vehicle">
    <div v-if="loading && !data" class="stack" aria-busy="true">
      <div class="card skeleton block" />
      <div class="card skeleton block short" />
    </div>

    <div v-else-if="error && !data" class="empty">
      <Icon name="wifi-off" :size="32" class="empty-icon" />
      <strong>{{ error }}</strong>
      <button class="secondary" type="button" @click="load">
        <Icon name="refresh" :size="16" /> {{ t("vehicle.retry") }}
      </button>
    </div>

    <template v-else-if="data">
      <div v-if="!vehicles.length" class="empty">
        <Icon name="truck" :size="32" class="empty-icon" />
        <strong>{{ t("vehicle.none") }}</strong>
        <span class="small">{{ t("vehicle.noneHint") }}</span>
      </div>

      <!-- The driver's vehicles -->
      <section v-for="v in vehicles" :key="v.name" class="card stack vehicle-card">
        <div class="row head">
          <Icon name="truck" :size="22" class="truck" />
          <div class="grow">
            <strong class="plate">{{ v.name }}</strong>
            <span v-if="v.make || v.model" class="muted small">{{ [v.make, v.model].filter(Boolean).join(" ") }}</span>
          </div>
          <span v-if="tracker(v.status)" class="pill" :data-tone="tracker(v.status)?.tone">
            {{ tracker(v.status)?.text }}
          </span>
        </div>

        <div class="figures">
          <div>
            <span class="muted xsmall">{{ t("vehicle.odometer") }}</span>
            <strong>{{ v.odometer ? t("vehicle.km", { value: kmText(v.odometer, lang) }) : "—" }}</strong>
          </div>
          <div>
            <span class="muted xsmall">{{ t("vehicle.yesterday") }}</span>
            <strong>{{ t("vehicle.km", { value: kmText(v.km_yesterday, lang) }) }}</strong>
          </div>
          <div>
            <span class="muted xsmall">{{ t("vehicle.week") }}</span>
            <strong>{{ t("vehicle.km", { value: kmText(v.km_week, lang) }) }}</strong>
          </div>
        </div>

        <div v-if="v.address || v.seen" class="row place">
          <Icon name="map-pin" :size="16" class="muted" />
          <div class="grow">
            <span v-if="v.address" class="small">{{ v.address }}</span>
            <span v-if="v.seen" class="muted xsmall">{{ t("vehicle.seen", { when: stampText(v.seen, lang) }) }}</span>
          </div>
          <a
            v-if="mapsUrl(v.latitude, v.longitude)"
            class="small"
            :href="mapsUrl(v.latitude, v.longitude) ?? undefined"
            target="_blank"
            rel="noopener"
          >{{ t("vehicle.map") }}</a>
        </div>

        <button v-if="!formOpen" class="submit" type="button" @click="openForm(v.name)">
          <Icon name="plus" :size="18" /> {{ t("vehicle.request") }}
        </button>
      </section>

      <!-- New request -->
      <section v-if="formOpen" class="card stack form" :aria-label="t('vehicle.form.title')">
        <h3 class="section-h">{{ t("vehicle.form.title") }}</h3>

        <label v-if="vehicles.length > 1" class="field">
          <span>{{ t("vehicle.form.vehicle") }}</span>
          <select v-model="form.vehicle">
            <option v-for="v in vehicles" :key="v.name" :value="v.name">{{ v.name }}</option>
          </select>
        </label>
        <p v-else class="small"><strong>{{ form.vehicle }}</strong></p>

        <label class="field">
          <span>{{ t("vehicle.form.type") }}</span>
          <select v-model="form.request_type">
            <option value="" disabled>{{ t("vehicle.form.choose") }}</option>
            <option v-for="c in data.request_types" :key="c.value" :value="c.value">{{ c.label }}</option>
          </select>
        </label>

        <div class="field">
          <span>{{ t("vehicle.form.priority") }}</span>
          <div class="segments" role="radiogroup" :aria-label="t('vehicle.form.priority')">
            <button
              v-for="c in data.priorities"
              :key="c.value"
              type="button"
              role="radio"
              class="segment"
              :class="{ on: form.priority === c.value, stop: c.value === 'Vehicle Stopped' }"
              :aria-checked="form.priority === c.value"
              @click="form.priority = c.value"
            >{{ c.label }}</button>
          </div>
        </div>

        <label class="field">
          <span>{{ t("vehicle.form.odometer") }}</span>
          <input
            v-model="form.odometer"
            inputmode="numeric"
            :placeholder="formVehicle?.odometer ? String(formVehicle.odometer) : ''"
          />
          <span class="muted xsmall">{{ t("vehicle.form.odometerHint") }}</span>
        </label>

        <label class="field">
          <span>{{ t("vehicle.form.description") }}</span>
          <textarea v-model="form.description" rows="4" :placeholder="t('vehicle.form.descriptionHint')" />
        </label>

        <div class="field">
          <span>{{ t("vehicle.form.photos", { count: photos.length, max: MAX_PHOTOS }) }}</span>
          <div class="photos">
            <div v-for="(p, i) in photos" :key="p.url" class="photo">
              <img :src="p.url" alt="" />
              <button type="button" class="icon-only remove" :aria-label="t('vehicle.form.removePhoto')" @click="removePhoto(i)">
                <Icon name="x" :size="14" />
              </button>
            </div>
            <label v-if="photos.length < MAX_PHOTOS" class="photo add">
              <Icon name="plus" :size="20" />
              <span class="xsmall">{{ t("vehicle.form.addPhoto") }}</span>
              <input type="file" accept="image/*" capture="environment" multiple hidden @change="onPhotos" />
            </label>
          </div>
        </div>

        <p v-if="problem" class="error" role="alert">{{ t(`vehicle.form.problem.${problem}`, { max: MAX_PHOTOS }) }}</p>

        <div class="row actions">
          <button class="secondary" type="button" :disabled="sending" @click="closeForm">{{ t("vehicle.form.close") }}</button>
          <button class="submit grow" type="button" :disabled="sending" @click="send">
            {{ sending ? t("vehicle.form.sending") : t("vehicle.form.send") }}
          </button>
        </div>
      </section>

      <!-- The driver's requests -->
      <section class="stack">
        <div class="row">
          <h3 class="section-h grow">{{ t("vehicle.requests") }}</h3>
          <button class="ghost small" type="button" :disabled="loading" @click="load">
            <Icon name="refresh" :size="14" /> {{ t("vehicle.refresh") }}
          </button>
        </div>
        <p v-if="!requests.length" class="muted small">{{ t("vehicle.noRequests") }}</p>
        <article v-for="r in requests" :key="r.name" class="card stack request">
          <div class="row">
            <div class="grow">
              <strong>{{ r.type_label }}</strong>
              <span class="muted xsmall">{{ r.name }} · {{ r.vehicle }}</span>
            </div>
            <span class="pill" :data-tone="requestTone(r.status)">{{ r.status_label }}</span>
          </div>
          <span v-if="r.priority && r.priority !== 'Normal'" class="pill" data-tone="danger">
            {{ data.priorities.find((p) => p.value === r.priority)?.label ?? r.priority }}
          </span>
          <p class="small description">{{ r.description }}</p>
          <dl class="facts xsmall">
            <template v-if="r.requested_on">
              <dt class="muted">{{ t("vehicle.facts.asked") }}</dt>
              <dd>{{ stampText(r.requested_on, lang) }}</dd>
            </template>
            <template v-if="r.scheduled_on">
              <dt class="muted">{{ t("vehicle.facts.scheduled") }}</dt>
              <dd>{{ stampText(r.scheduled_on, lang, false) }}</dd>
            </template>
            <template v-if="r.completed_on">
              <dt class="muted">{{ t("vehicle.facts.completed") }}</dt>
              <dd>{{ stampText(r.completed_on, lang, false) }}</dd>
            </template>
            <template v-if="r.odometer">
              <dt class="muted">{{ t("vehicle.odometer") }}</dt>
              <dd>{{ t("vehicle.km", { value: kmText(r.odometer, lang) }) }}</dd>
            </template>
            <template v-if="r.photos">
              <dt class="muted">{{ t("vehicle.facts.photos") }}</dt>
              <dd>{{ r.photos }}</dd>
            </template>
          </dl>
          <p v-if="r.manager_remarks" class="small remarks">
            <strong>{{ t("vehicle.facts.remarks") }}</strong> {{ plainText(r.manager_remarks) }}
          </p>
          <button
            v-if="r.can_cancel"
            class="ghost small cancel"
            type="button"
            :disabled="cancelling === r.name"
            @click="cancel(r)"
          >
            <Icon name="x" :size="14" /> {{ t("vehicle.cancel.button") }}
          </button>
        </article>
      </section>
    </template>
  </div>
</template>

<style scoped>
.vehicle { padding-block-end: 1rem; }
.block { min-height: 9rem; }
.block.short { min-height: 5rem; }
.grow { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
.head .truck { color: var(--primary); flex: none; }
.plate { font-size: var(--text-lg); letter-spacing: 0.02em; }
.figures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.5rem; }
.figures > div { display: flex; flex-direction: column; gap: 0.15rem; }
.place { align-items: flex-start; }
.section-h { margin: 0; font-size: var(--text-sm); text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); }
.field { display: flex; flex-direction: column; gap: 0.35rem; font-size: var(--text-sm); font-weight: 600; }
.field > input, .field > select, .field > textarea { font-weight: 400; }
.segments { display: flex; gap: 0.4rem; flex-wrap: wrap; }
.segment {
  flex: 1;
  background: var(--surface-sunk);
  color: var(--text);
  font-size: var(--text-sm);
  min-height: 2.4rem;
  padding: 0.5rem 0.6rem;
}
.segment.on { background: var(--primary); color: var(--primary-ink); }
.segment.stop.on { background: var(--danger); color: #fff; }
.photos { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.photo {
  position: relative;
  width: 4.5rem;
  height: 4.5rem;
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--surface-sunk);
}
.photo img { width: 100%; height: 100%; object-fit: cover; }
.photo .remove { position: absolute; inset-block-start: 0.2rem; inset-inline-end: 0.2rem; width: 1.6rem; min-height: 1.6rem; padding: 0; }
.photo.add {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.15rem;
  color: var(--primary);
  border: 1px dashed var(--border);
  cursor: pointer;
  font-weight: 600;
}
.actions { gap: 0.6rem; }
.actions .grow { flex-direction: row; }
.request > .pill { align-self: flex-start; }
.request .description { margin: 0; white-space: pre-wrap; }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 0.2rem 0.75rem; margin: 0; }
.facts dd { margin: 0; }
.remarks { margin: 0; padding: 0.5rem 0.65rem; border-radius: var(--radius-sm); background: var(--surface-sunk); }
.cancel { align-self: flex-start; color: var(--danger); }
</style>
