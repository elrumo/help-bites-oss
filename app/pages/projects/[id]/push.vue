<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <PageHeader :project-id="id" :title="$t('sections.push')">
      <template #actions>
        <UButton icon="i-lucide-book-open" :label="$t('push.guide')" to="/docs/push" target="_blank" size="sm" color="neutral" variant="ghost" />
        <UButton icon="i-lucide-plus" :label="$t('push.newPush')" size="sm" :disabled="!data?.settings.configured" @click="openCompose" />
      </template>
    </PageHeader>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-4xl space-y-6 px-6 py-8">
        <div>
          <h2 class="text-[15px] font-semibold text-highlighted">{{ $t('push.title') }}</h2>
          <p class="mt-1 text-[13px] text-muted">{{ $t('push.intro') }}</p>
        </div>

        <p v-if="error" class="text-[13px] text-error">{{ error }}</p>
        <div v-if="!data && !error" class="space-y-2"><USkeleton v-for="n in 3" :key="n" class="h-14 w-full" /></div>

        <template v-else-if="data">
          <div class="flex flex-wrap items-center gap-3 rounded-xl border border-default px-4 py-3" :class="data.settings.configured ? '' : 'bg-elevated/40'">
            <UIcon name="i-lucide-key-round" class="size-5 text-muted" />
            <div v-if="data.settings.configured" class="min-w-0 flex-1">
              <p class="text-[13px] font-medium text-highlighted">{{ $t('push.settings.isSet') }}</p>
              <p class="truncate text-xs text-muted">
                {{ $t('push.settings.ids', { keyId: data.settings.keyId, teamId: data.settings.teamId, bundleId: data.settings.bundleId }) }}<template v-if="data.settings.updatedAt"> · {{ $t('push.settings.updated', { date: shortDate(data.settings.updatedAt) }) }}</template>
              </p>
            </div>
            <p v-else class="min-w-0 flex-1 text-[13px] text-muted">
              {{ $t('push.settings.notSet') }} <NuxtLink to="/docs/push" class="font-medium text-default underline-offset-2 hover:underline">{{ $t('push.settings.howTo') }}</NuxtLink>
            </p>
            <UButton :label="data.settings.configured ? $t('push.settings.change') : $t('push.settings.add')" size="xs" color="neutral" variant="soft" @click="openSettings" />
          </div>

          <section class="space-y-3 rounded-xl border border-default p-4">
            <h3 class="text-[13px] font-semibold text-highlighted">{{ $t('push.installs.title') }}</h3>
            <div class="grid gap-2 sm:grid-cols-4">
              <div v-for="kpi in installKpis" :key="kpi.label" class="rounded-lg bg-elevated/50 p-3">
                <p class="text-xs text-muted">{{ kpi.label }}</p>
                <p class="mt-0.5 text-lg font-semibold tabular-nums text-highlighted">{{ kpi.value.toLocaleString() }}</p>
              </div>
            </div>
            <div v-if="data.installs.groups.length" class="overflow-x-auto">
              <table class="w-full min-w-[360px] text-xs">
                <thead class="text-left text-muted">
                  <tr>
                    <th class="py-1 font-medium">{{ $t('push.installs.platform') }}</th>
                    <th class="py-1 font-medium">{{ $t('push.installs.version') }}</th>
                    <th class="py-1 font-medium">{{ $t('push.installs.build') }}</th>
                    <th class="py-1 text-right font-medium">{{ $t('push.installs.title') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="group in data.installs.groups" :key="`${group.platform}\t${group.appVersion}\t${group.sandbox}`" class="border-t border-default">
                    <td class="py-1.5 text-default">{{ platformLabel(group.platform) }}</td>
                    <td class="py-1.5 tabular-nums">{{ group.appVersion || $t('push.installs.unknownVersion') }}</td>
                    <td class="py-1.5">{{ group.sandbox ? $t('push.installs.development') : $t('push.installs.release') }}</td>
                    <td class="py-1.5 text-right tabular-nums">{{ group.count.toLocaleString() }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="text-xs text-dimmed">{{ $t('push.installs.none') }}</p>
          </section>

          <section class="space-y-3">
            <h3 class="text-[13px] font-semibold text-highlighted">{{ $t('push.list.title') }}</h3>
            <EmptyState v-if="!data.pushes.length" icon="i-lucide-bell-ring" :title="$t('push.list.empty')" :description="$t('push.list.emptyDescription')" class="rounded-xl border border-dashed border-default">
              <UButton v-if="data.settings.configured" icon="i-lucide-plus" :label="$t('push.newPush')" @click="openCompose" />
            </EmptyState>
            <div v-else class="overflow-x-auto rounded-xl border border-default">
              <table class="w-full min-w-[760px] text-xs">
                <thead class="text-left text-muted">
                  <tr>
                    <th class="px-3 py-2 font-medium">{{ $t('push.list.push') }}</th>
                    <th class="px-3 py-2 font-medium">{{ $t('push.list.status') }}</th>
                    <th v-for="column in ['targeted', 'accepted', 'failed', 'unregistered', 'opened', 'openRate']" :key="column" class="px-3 py-2 text-right font-medium">{{ $t(`push.list.${column}`) }}</th>
                    <th class="px-3 py-2"><span class="sr-only">{{ $t('push.list.actions') }}</span></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="push in data.pushes" :key="push.id" class="border-t border-default align-top">
                    <td class="max-w-72 px-3 py-2">
                      <p class="truncate text-[13px] font-medium text-highlighted">{{ push.title || push.body }}</p>
                      <p v-if="push.title && push.body" class="truncate text-muted">{{ push.body }}</p>
                      <p class="mt-1 flex flex-wrap items-center gap-1.5 text-dimmed">
                        {{ audienceLabel(push.audience) }}
                        <UBadge v-if="push.audience.sandbox" :label="$t('push.list.testSend')" color="neutral" variant="soft" size="sm" />
                      </p>
                    </td>
                    <td class="whitespace-nowrap px-3 py-2">
                      <UBadge :label="$t(`push.status.${push.status}`)" :color="statusColor[push.status]" variant="soft" size="sm" :title="push.error || undefined" />
                      <p class="mt-1 text-dimmed">{{ dateTime(push.sentAt || push.sendAt || push.createdAt) }}</p>
                    </td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ push.counts.targeted.toLocaleString() }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ push.counts.accepted.toLocaleString() }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">
                      <UTooltip v-if="push.counts.failed" :text="reasons(push)">
                        <span class="cursor-help text-error underline decoration-dotted underline-offset-2">{{ push.counts.failed.toLocaleString() }}</span>
                      </UTooltip>
                      <template v-else>0</template>
                    </td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ push.counts.unregistered.toLocaleString() }}</td>
                    <td class="px-3 py-2 text-right tabular-nums" :title="$t('push.list.openedTitle', { count: push.opened.count, installs: push.opened.installs })">{{ push.opened.installs.toLocaleString() }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ push.openRate === null ? '–' : percent(push.openRate) }}</td>
                    <td class="whitespace-nowrap px-2 py-1.5 text-right">
                      <UButton v-if="push.status === 'sent'" icon="i-lucide-chart-column" size="xs" color="neutral" variant="ghost" square class="text-muted" :aria-label="$t('push.list.opensByDay')" :title="$t('push.list.opensByDay')" @click="showDays(subjectKey(PUSH_KIND, push.id))" />
                      <UButton icon="i-lucide-trash-2" size="xs" color="neutral" variant="ghost" square class="text-muted" :disabled="push.status === 'sending'" :loading="deleting === push.id" :aria-label="push.status === 'scheduled' ? $t('push.list.cancel') : $t('push.list.delete')" :title="push.status === 'sending' ? $t('push.list.sending') : undefined" @click="remove(push)" />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section class="space-y-4 rounded-xl border border-default p-4">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="mr-auto text-[13px] font-semibold text-highlighted">{{ $t('push.stats.title') }}</h3>
              <USelect v-model="days" :items="[7, 30, 90].map(n => ({ value: n, label: $t('push.stats.lastDays', { n }) }))" value-key="value" size="xs" class="w-32" />
            </div>
            <p class="text-xs text-muted">{{ $t('push.stats.intro') }}</p>
            <p v-if="statsError" class="text-xs text-error">{{ statsError }}</p>

            <USkeleton v-if="!stats && !statsError" class="h-20 w-full" />
            <template v-else-if="stats">
              <div v-if="stats.notifications.length" class="overflow-x-auto">
                <table class="w-full min-w-[520px] text-xs">
                  <thead class="text-left text-muted">
                    <tr>
                      <th class="py-1 font-medium">{{ $t('push.stats.kind') }}</th>
                      <th class="py-1 font-medium">{{ $t('push.stats.detail') }}</th>
                      <th v-for="action in PUSH_ACTIONS" :key="action" class="py-1 text-right font-medium">{{ $t(`push.actions.${action}`) }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in stats.notifications" :key="subjectKey(row.kind, row.detail)" class="border-t border-default">
                      <td class="py-1.5 font-mono text-default">{{ row.kind }}</td>
                      <td class="py-1.5 font-mono text-muted">{{ row.detail || '–' }}</td>
                      <td v-for="action in PUSH_ACTIONS" :key="action" class="py-1.5 text-right tabular-nums">
                        <template v-if="row.actions[action]">{{ row.actions[action].count.toLocaleString() }}<span class="text-dimmed"> · {{ row.actions[action].installs.toLocaleString() }}</span></template>
                        <span v-else class="text-dimmed">–</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p class="mt-1 text-[11px] text-dimmed">{{ $t('push.stats.cellHint') }}</p>
              </div>
              <p v-else class="text-xs text-dimmed">{{ $t('push.stats.empty') }}</p>

              <div v-if="subjectItems.length" ref="daysEl" class="space-y-2 border-t border-default pt-4">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="mr-auto text-xs font-medium text-muted">{{ $t('push.stats.byDay') }}</p>
                  <USelect :model-value="activeSubject" :items="subjectItems" value-key="value" size="xs" class="w-60" :aria-label="$t('push.stats.byDay')" @update:model-value="subject = String($event)" />
                </div>
                <div class="flex h-12 items-end gap-px" role="img" :aria-label="$t('push.stats.byDay')">
                  <div v-for="day in series" :key="day.day" class="min-w-0 flex-1 rounded-t-sm" :class="day.total ? 'bg-primary/60' : 'bg-elevated'" :style="{ height: day.total ? `${Math.max(6, (day.total / maxDay) * 100)}%` : '2px' }" :title="day.title" />
                </div>
                <table v-if="dayRows.length" class="w-full text-xs">
                  <thead class="text-left text-muted">
                    <tr>
                      <th class="py-1 font-medium">{{ $t('push.stats.day') }}</th>
                      <th v-for="action in PUSH_ACTIONS" :key="action" class="py-1 text-right font-medium">{{ $t(`push.actions.${action}`) }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in dayRows" :key="row.day" class="border-t border-default">
                      <td class="py-1.5 text-default">{{ shortDate(`${row.day}T12:00:00Z`) }}</td>
                      <td v-for="action in PUSH_ACTIONS" :key="action" class="py-1.5 text-right tabular-nums">
                        <template v-if="row.actions[action]">{{ row.actions[action].count.toLocaleString() }}<span class="text-dimmed"> · {{ row.actions[action].installs.toLocaleString() }}</span></template>
                        <span v-else class="text-dimmed">–</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p v-else class="text-xs text-dimmed">{{ $t('push.stats.noDays') }}</p>
              </div>
            </template>
          </section>
        </template>
      </div>
    </div>

    <UModal v-model:open="settingsOpen" :title="$t('push.settings.title')" :description="$t('push.settings.description')" :ui="{ content: 'sm:max-w-xl' }">
      <template #body>
        <form class="space-y-4" @submit.prevent="saveSettings">
          <UFormField :label="$t('push.settings.key')" :help="data?.settings.configured ? $t('push.settings.keyKeep') : $t('push.settings.keyHint')">
            <UTextarea v-model="keyForm.key" :rows="5" class="w-full font-mono text-xs" placeholder="-----BEGIN PRIVATE KEY-----" spellcheck="false" autocomplete="off" :required="!data?.settings.configured" />
          </UFormField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="$t('push.settings.keyId')">
              <UInput v-model="keyForm.keyId" class="w-full font-mono" maxlength="10" required />
            </UFormField>
            <UFormField :label="$t('push.settings.teamId')">
              <UInput v-model="keyForm.teamId" class="w-full font-mono" maxlength="10" required />
            </UFormField>
          </div>
          <UFormField :label="$t('push.settings.bundleId')">
            <UInput v-model="keyForm.bundleId" placeholder="com.example.app" class="w-full font-mono" required />
          </UFormField>
          <p v-if="settingsError" class="text-sm text-error">{{ settingsError }}</p>
          <div class="flex items-center gap-2 pt-2">
            <UButton v-if="data?.settings.configured" icon="i-lucide-trash-2" :label="$t('push.settings.forget')" color="error" variant="ghost" :disabled="savingSettings" @click="forgetSettings" />
            <UButton class="ml-auto" color="neutral" variant="ghost" :label="$t('common.cancel')" @click="settingsOpen = false" />
            <UButton type="submit" :label="$t('push.settings.save')" :loading="savingSettings" />
          </div>
        </form>
      </template>
    </UModal>

    <UModal v-model:open="composeOpen" :title="$t('push.compose.title')" :description="$t('push.compose.description')" :ui="{ content: 'sm:max-w-2xl' }">
      <template #body>
        <form class="space-y-4" @submit.prevent="send">
          <UFormField :label="$t('push.compose.pushTitle')">
            <UInput v-model="draft.title" :maxlength="PUSH_LIMITS.title" class="w-full" autofocus />
          </UFormField>
          <UFormField :label="$t('push.compose.body')">
            <UTextarea v-model="draft.body" :maxlength="PUSH_LIMITS.body" :rows="3" autoresize class="w-full" />
          </UFormField>

          <UFormField :label="$t('push.compose.payload')" :help="$t('push.compose.payloadHint')">
            <template #hint>
              <div class="inline-flex rounded-md bg-elevated p-0.5" role="radiogroup" :aria-label="$t('push.compose.payload')">
                <button v-for="mode in (['rows', 'json'] as const)" :key="mode" type="button" role="radio" :aria-checked="draft.payloadMode === mode" class="h-6 rounded px-2 text-xs font-medium transition-colors" :class="draft.payloadMode === mode ? 'bg-default text-highlighted shadow-[0_1px_2px_rgb(0_0_0/0.08)]' : 'text-muted hover:text-default'" @click="setPayloadMode(mode)">
                  {{ $t(`push.compose.${mode}`) }}
                </button>
              </div>
            </template>
            <div v-if="draft.payloadMode === 'rows'" class="space-y-2">
              <div v-for="(row, i) in draft.rows" :key="i" class="flex gap-2">
                <UInput v-model="row.key" :placeholder="$t('push.compose.keyPlaceholder')" class="w-40 font-mono" maxlength="40" />
                <UInput v-model="row.value" :placeholder="$t('push.compose.valuePlaceholder')" class="min-w-0 flex-1" />
                <UButton icon="i-lucide-x" color="neutral" variant="ghost" square class="text-muted" :aria-label="$t('push.compose.removeKey')" @click="draft.rows.splice(i, 1)" />
              </div>
              <UButton icon="i-lucide-plus" :label="$t('push.compose.addKey')" size="xs" color="neutral" variant="soft" @click="draft.rows.push({ key: '', value: '' })" />
            </div>
            <UTextarea v-else v-model="draft.json" :rows="4" class="w-full font-mono text-xs" placeholder="{ &quot;whatsNew&quot;: &quot;1.4&quot; }" spellcheck="false" />
            <p v-if="payload.errors.length" class="mt-1 text-xs text-error">{{ payload.errors.join(' ') }}</p>
          </UFormField>

          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="$t('push.compose.platform')">
              <USelect v-model="draft.platform" :items="platformItems" value-key="value" class="w-full" />
            </UFormField>
            <UFormField :label="$t('push.compose.versions')">
              <USelectMenu v-model="draft.versions" :items="versionItems" multiple class="w-full" :placeholder="$t('push.compose.allVersions')" />
            </UFormField>
          </div>
          <USwitch v-model="draft.sandbox" :label="$t('push.compose.testSend')" />

          <UFormField :label="$t('push.compose.when')">
            <div class="flex flex-wrap items-center gap-3">
              <URadioGroup v-model="draft.when" :items="[{ label: $t('push.compose.now'), value: 'now' }, { label: $t('push.compose.later'), value: 'later' }]" orientation="horizontal" />
              <UInput v-if="draft.when === 'later'" v-model="draft.sendAt" type="datetime-local" :min="scheduleRange.min" :max="scheduleRange.max" required />
            </div>
          </UFormField>

          <p class="text-[13px]" :class="reach ? 'text-muted' : 'text-warning'">
            {{ reach ? $t(draft.sandbox ? 'push.compose.reachesTest' : 'push.compose.reaches', reach) : $t('push.compose.reachesNone') }}
          </p>
          <p v-if="composeError" class="text-sm text-error">{{ composeError }}</p>
          <div class="flex justify-end gap-2 pt-2">
            <UButton color="neutral" variant="ghost" :label="$t('common.cancel')" @click="composeOpen = false" />
            <UButton type="submit" :icon="draft.when === 'later' ? 'i-lucide-calendar-clock' : 'i-lucide-send'" :label="draft.when === 'later' ? $t('push.compose.schedule') : $t('push.compose.send')" :loading="sending" />
          </div>
        </form>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { PUSH_ACTIONS, PUSH_KIND, PUSH_LIMITS, pushAudienceMatches, readPushAudience, readPushPayload, type PushAudience, type PushStatus } from '#shared/push'
import type { PushInstallGroup, PushItem, PushNotificationTotals, PushSettings, PushStatRow } from '~~/server/utils/push'

definePageMeta({ middleware: 'agent' })

type Overview = { settings: PushSettings, pushes: PushItem[], installs: { total: number, groups: PushInstallGroup[] } }
type Stats = { since: string, days: PushStatRow[], notifications: PushNotificationTotals[] }
type Counted = Partial<Record<string, { count: number, installs: number }>>

const { api } = useAgent()
const { t, locale } = useI18n()
const toast = useToast()
const id = String(useRoute().params.id)

const data = ref<Overview | null>(null)
const error = ref('')
const stats = ref<Stats | null>(null)
const statsError = ref('')
const days = ref(30)

// A push sent now goes within moments: look again a few times until none is on its way.
let followUp: ReturnType<typeof setTimeout> | undefined
let followUps = 0
async function load() {
  try {
    data.value = await api<Overview>('/admin/push', { query: { project: id } })
    error.value = ''
  } catch (e: any) {
    error.value = e?.message || t('push.loadError')
  }
  clearTimeout(followUp)
  const due = data.value?.pushes.some(p => p.status === 'sending' || (p.status === 'scheduled' && p.sendAt && Date.parse(p.sendAt) <= Date.now()))
  if (due && followUps++ < 10) followUp = setTimeout(() => Promise.all([load(), loadStats()]), 3000)
}

async function loadStats() {
  try {
    stats.value = await api<Stats>('/admin/push/stats', { query: { project: id, days: days.value } })
    statsError.value = ''
  } catch (e: any) {
    statsError.value = e?.message || t('push.stats.loadError')
  }
}

watch(days, () => loadStats())
onMounted(() => Promise.all([load(), loadStats()]))
onBeforeUnmount(() => clearTimeout(followUp))

const percentFormat = computed(() => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 }))
const percent = (n: number) => percentFormat.value.format(n)
const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '')
const platformLabel = (platform: string) => (platform === 'ios' || platform === 'macos' ? t(`push.platforms.${platform}`) : platform)
const statusColor: Record<PushStatus, 'neutral' | 'warning' | 'success' | 'error'> = { scheduled: 'neutral', sending: 'warning', sent: 'success', failed: 'error' }

function audienceLabel(audience: PushAudience) {
  const platform = audience.platform ? platformLabel(audience.platform) : t('push.platforms.all')
  return `${platform} · ${audience.versions.length ? audience.versions.join(', ') : t('push.list.allVersions')}`
}

const reasons = (push: PushItem) => [push.error, ...Object.entries(push.reasons).map(([reason, n]) => `${reason}: ${n}`)].filter(Boolean).join(' · ')

const installKpis = computed(() => {
  const groups = data.value?.installs.groups || []
  const sum = (match: (g: PushInstallGroup) => boolean) => groups.filter(match).reduce((total, g) => total + g.count, 0)
  return [
    { label: t('push.installs.total'), value: data.value?.installs.total || 0 },
    { label: t('push.platforms.ios'), value: sum(g => g.platform === 'ios') },
    { label: t('push.platforms.macos'), value: sum(g => g.platform === 'macos') },
    { label: t('push.installs.developmentBuilds'), value: sum(g => g.sandbox) }
  ]
})

// ---- delete ----
const deleting = ref('')
async function remove(push: PushItem) {
  const scheduled = push.status === 'scheduled'
  if (!confirm(t(scheduled ? 'push.list.cancelConfirm' : 'push.list.deleteConfirm'))) return
  deleting.value = push.id
  try {
    await api(`/admin/push/${push.id}`, { method: 'DELETE', query: { project: id } })
    if (data.value) data.value.pushes = data.value.pushes.filter(p => p.id !== push.id)
    toast.add({ title: t(scheduled ? 'push.list.cancelled' : 'push.list.deleted'), icon: 'i-lucide-check', color: 'success' })
  } catch (e: any) {
    toast.add({ title: e?.message || t('push.list.deleteError'), color: 'error' })
  } finally {
    deleting.value = ''
  }
}

// ---- the APNs key ----
const settingsOpen = ref(false)
const savingSettings = ref(false)
const settingsError = ref('')
const keyForm = reactive({ key: '', keyId: '', teamId: '', bundleId: '' })

function openSettings() {
  const settings = data.value?.settings
  Object.assign(keyForm, { key: '', keyId: settings?.keyId || '', teamId: settings?.teamId || '', bundleId: settings?.bundleId || '' })
  settingsError.value = ''
  settingsOpen.value = true
}

async function saveSettings() {
  savingSettings.value = true
  settingsError.value = ''
  try {
    const { settings } = await api<{ settings: PushSettings }>('/admin/push/settings', { method: 'PUT', body: { project: id, keyId: keyForm.keyId.trim(), teamId: keyForm.teamId.trim(), bundleId: keyForm.bundleId.trim(), ...(keyForm.key.trim() ? { key: keyForm.key.trim() } : {}) } })
    if (data.value) data.value.settings = settings
    keyForm.key = ''
    settingsOpen.value = false
    toast.add({ title: t('push.settings.saved'), icon: 'i-lucide-check', color: 'success' })
  } catch (e: any) {
    settingsError.value = e?.message || t('push.settings.saveError')
  } finally {
    savingSettings.value = false
  }
}

async function forgetSettings() {
  if (!confirm(t('push.settings.forgetConfirm'))) return
  savingSettings.value = true
  settingsError.value = ''
  try {
    const { settings } = await api<{ settings: PushSettings }>('/admin/push/settings', { method: 'DELETE', query: { project: id } })
    if (data.value) data.value.settings = settings
    settingsOpen.value = false
    toast.add({ title: t('push.settings.forgotten'), icon: 'i-lucide-check', color: 'success' })
  } catch (e: any) {
    settingsError.value = e?.message || t('push.settings.saveError')
  } finally {
    savingSettings.value = false
  }
}

// ---- compose ----
type Draft = { title: string, body: string, payloadMode: 'rows' | 'json', rows: { key: string, value: string }[], json: string, platform: 'all' | 'ios' | 'macos', versions: string[], sandbox: boolean, when: 'now' | 'later', sendAt: string }
const emptyDraft = (): Draft => ({ title: '', body: '', payloadMode: 'rows', rows: [], json: '', platform: 'all', versions: [], sandbox: true, when: 'now', sendAt: '' })
const draft = reactive<Draft>(emptyDraft())
const composeOpen = ref(false)
const sending = ref(false)
const composeError = ref('')
const scheduleRange = ref({ min: '', max: '' })

function openCompose() {
  Object.assign(draft, emptyDraft())
  composeError.value = ''
  scheduleRange.value = { min: toLocalInput(new Date().toISOString()), max: toLocalInput(new Date(Date.now() + PUSH_LIMITS.scheduleDays * 86_400_000).toISOString()) }
  composeOpen.value = true
}

const platformItems = computed(() => [
  { label: t('push.platforms.all'), value: 'all' },
  { label: t('push.platforms.ios'), value: 'ios' },
  { label: t('push.platforms.macos'), value: 'macos' }
])
const versionItems = computed(() => [...new Set((data.value?.installs.groups || []).map(g => g.appVersion).filter(Boolean))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })))

// The same readers the server uses, so what it would refuse shows before sending.
const payload = computed(() => {
  if (draft.payloadMode === 'rows') return readPushPayload(Object.fromEntries(draft.rows.filter(row => row.key.trim()).map(row => [row.key.trim(), row.value])))
  if (!draft.json.trim()) return readPushPayload(undefined)
  try {
    return readPushPayload(JSON.parse(draft.json))
  } catch {
    return { payload: {}, errors: [t('push.compose.badJson')] }
  }
})
const audience = computed(() => readPushAudience({ platform: draft.platform, versions: draft.versions, sandbox: draft.sandbox }))
const reach = computed(() => (data.value?.installs.groups || []).filter(g => pushAudienceMatches(audience.value.audience, g)).reduce((total, g) => total + g.count, 0))

function setPayloadMode(mode: Draft['payloadMode']) {
  if (mode === draft.payloadMode) return
  const value = payload.value
  if (mode === 'json') draft.json = Object.keys(value.payload).length ? JSON.stringify(value.payload, null, 2) : ''
  else if (value.errors.length) return
  else draft.rows = Object.entries(value.payload).map(([key, v]) => ({ key, value: typeof v === 'string' ? v : JSON.stringify(v) }))
  draft.payloadMode = mode
}

async function send() {
  const problems = [...(draft.title.trim() || draft.body.trim() ? [] : [t('push.compose.titleOrBody')]), ...payload.value.errors, ...audience.value.errors]
  const sendAt = draft.when === 'later' ? fromLocalInput(draft.sendAt) : null
  if (draft.when === 'later') {
    const at = sendAt ? Date.parse(sendAt) : Number.NaN
    if (!(at > Date.now() && at <= Date.now() + PUSH_LIMITS.scheduleDays * 86_400_000)) problems.push(t('push.compose.scheduleInvalid', { days: PUSH_LIMITS.scheduleDays }))
  }
  composeError.value = problems.join(' ')
  if (problems.length) return
  if (!draft.sandbox && !confirm(t(sendAt ? 'push.compose.confirmSchedule' : 'push.compose.confirmSend', reach.value))) return
  sending.value = true
  try {
    await api('/admin/push', { method: 'POST', body: { project: id, title: draft.title.trim(), body: draft.body.trim(), payload: payload.value.payload, audience: audience.value.audience, ...(sendAt ? { sendAt } : {}) } })
    composeOpen.value = false
    toast.add({ title: t(sendAt ? 'push.compose.scheduled' : 'push.compose.sent'), icon: 'i-lucide-check', color: 'success' })
    followUps = 0
    await load()
  } catch (e: any) {
    composeError.value = e?.message || t('push.compose.sendError')
  } finally {
    sending.value = false
  }
}

// ---- day by day, for one local notification or one push's opens ----
const subjectKey = (kind: string, detail: string) => `${kind}\t${detail}`
const subject = ref('')
const daysEl = ref<HTMLElement | null>(null)
const subjectItems = computed(() => [
  ...(stats.value?.notifications || []).map(row => ({ label: row.detail ? `${row.kind} · ${row.detail}` : row.kind, value: subjectKey(row.kind, row.detail) })),
  ...(data.value?.pushes || []).filter(p => p.status === 'sent').map(p => ({ label: t('push.stats.pushSubject', { title: p.title || p.body }), value: subjectKey(PUSH_KIND, p.id) }))
])
const activeSubject = computed(() => (subjectItems.value.some(item => item.value === subject.value) ? subject.value : subjectItems.value[0]?.value || ''))

function showDays(key: string) {
  subject.value = key
  nextTick(() => daysEl.value?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
}

const subjectDays = computed(() => {
  const byDay = new Map<string, Counted>()
  for (const row of stats.value?.days || []) {
    if (subjectKey(row.kind, row.detail) !== activeSubject.value) continue
    const actions = byDay.get(row.day) || {}
    actions[row.action] = { count: row.count, installs: row.installs }
    byDay.set(row.day, actions)
  }
  return byDay
})
const dayRows = computed(() => [...subjectDays.value].map(([day, actions]) => ({ day, actions })).sort((a, b) => b.day.localeCompare(a.day)))
// Every day of the range, so a quiet day shows as a gap.
const series = computed(() => Array.from({ length: days.value }, (_, i) => {
  const day = new Date(Date.now() - (days.value - 1 - i) * 86_400_000).toISOString().slice(0, 10)
  const actions = subjectDays.value.get(day) || {}
  const parts = PUSH_ACTIONS.filter(a => actions[a]).map(a => `${t(`push.actions.${a}`)} ${actions[a]!.count}`)
  return { day, total: Object.values(actions).reduce((sum, a) => sum + (a?.count || 0), 0), title: [shortDate(`${day}T12:00:00Z`), ...parts].join(' · ') }
}))
const maxDay = computed(() => Math.max(1, ...series.value.map(d => d.total)))
</script>
