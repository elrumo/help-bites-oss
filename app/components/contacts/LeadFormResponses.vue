<template>
  <section class="space-y-4 rounded-xl border border-default p-4">
    <div class="flex flex-wrap items-center gap-2">
      <h3 class="mr-auto text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.responses.title') }}</h3>
      <span class="text-xs tabular-nums text-muted">{{ $t('projectTools.forms.responseCount', total) }}</span>
      <UButton icon="i-lucide-download" :label="$t('projectTools.forms.responses.downloadCsv')" size="xs" color="neutral" variant="soft" :loading="downloading" :disabled="!total" @click="downloadCsv" />
    </div>
    <p class="text-xs text-muted">{{ $t('projectTools.forms.responses.hint') }}</p>
    <p v-if="error" class="text-xs text-error">{{ error }}</p>
    <p v-if="!loading && !total" class="text-xs text-dimmed">{{ $t('projectTools.forms.responses.none') }}</p>

    <template v-if="results && total">
      <div v-for="field in results.fields" :key="field.id" class="space-y-2">
        <div class="flex items-baseline gap-2">
          <h4 class="mr-auto min-w-0 truncate text-[13px] font-medium text-highlighted">{{ field.label }}<span class="font-mono text-xs font-normal text-dimmed"> · {{ field.key }}</span></h4>
          <span class="shrink-0 text-xs tabular-nums text-muted">{{ $t('projectTools.forms.responses.answered', { count: field.answered.toLocaleString(), total: total.toLocaleString() }) }}</span>
        </div>
        <ul v-if="field.counts" class="space-y-1.5">
          <li v-for="bar in bars(field)" :key="bar.value" class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-[13px]">
            <span class="truncate">{{ bar.label }}</span>
            <span class="text-xs tabular-nums text-muted">{{ bar.count.toLocaleString() }} · {{ bar.share }}%</span>
            <UProgress :model-value="bar.share" :max="100" size="xs" class="col-span-2" />
          </li>
        </ul>
        <template v-else-if="field.type === 'number' && field.stats">
          <dl class="grid grid-cols-4 gap-2 rounded-lg bg-elevated/60 p-2 text-center">
            <div v-for="stat in (['min', 'median', 'mean', 'max'] as const)" :key="stat">
              <dt class="text-[11px] text-muted">{{ $t(`projectTools.forms.responses.${stat}`) }}</dt>
              <dd class="text-[13px] font-medium tabular-nums text-highlighted">{{ number(field.stats[stat]) }}</dd>
            </div>
          </dl>
          <p v-if="field.values?.length" class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span>{{ $t('projectTools.forms.responses.common') }}</span>
            <UBadge v-for="v in field.values.slice(0, 10)" :key="v.value" :label="`${number(v.value)} × ${v.count.toLocaleString()}`" color="neutral" variant="soft" size="sm" class="tabular-nums" />
          </p>
        </template>
      </div>
    </template>

    <div v-if="responses.length" class="space-y-2">
      <h4 class="text-xs font-semibold text-muted">{{ $t('projectTools.forms.responses.latest') }}</h4>
      <ul class="divide-y divide-default rounded-lg border border-default">
        <li v-for="r in responses" :key="r.id" class="space-y-1.5 px-3 py-2 text-[13px]">
          <div class="flex items-center gap-2">
            <span class="mr-auto text-xs text-muted">{{ logTime(r.createdAt || '') }}</span>
            <UBadge v-if="r.locale" :label="r.locale" color="neutral" variant="outline" size="sm" />
            <UButton icon="i-lucide-trash-2" size="xs" color="neutral" variant="ghost" square :aria-label="$t('projectTools.forms.responses.delete')" @click="remove(r)" />
          </div>
          <dl class="space-y-1">
            <div v-for="line in lines(r)" :key="line.key">
              <dt class="text-xs text-muted">{{ line.label }}</dt>
              <dd class="break-words">{{ line.value }}</dd>
            </div>
          </dl>
        </li>
      </ul>
      <div v-if="total > PAGE" class="flex items-center justify-end gap-2">
        <span class="mr-auto text-xs tabular-nums text-muted">{{ $t('projectTools.forms.responses.page', { from: offset + 1, to: offset + responses.length, total: total.toLocaleString() }) }}</span>
        <UButton icon="i-lucide-chevron-left" :label="$t('projectTools.forms.responses.newer')" size="xs" color="neutral" variant="ghost" :disabled="offset === 0" @click="page(-1)" />
        <UButton trailing-icon="i-lucide-chevron-right" :label="$t('projectTools.forms.responses.older')" size="xs" color="neutral" variant="ghost" :disabled="offset + PAGE >= total" @click="page(1)" />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { LeadFieldResult, LeadFormField, LeadFormResponse, LeadFormResults } from '#shared/leadForms'
import { logTime } from '~/utils/emailStatus'

// A questionnaire's responses: what they add up to (a bar per option, a
// number's spread), the answers themselves newest first, and the CSV.

const props = defineProps<{ formId: string, formKey: string, fields: LeadFormField[] }>()

const PAGE = 20
const { api, agentHeaders } = useAgent()
const { t } = useI18n()
const results = ref<LeadFormResults | null>(null)
const responses = ref<LeadFormResponse[]>([])
const total = ref(0)
const offset = ref(0)
const loading = ref(false)
const downloading = ref(false)
const error = ref('')

const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const share = (count: number, of: number) => (of ? Math.round((count / of) * 100) : 0)

/** A field's counts as bars (a checkbox's true and false as yes and no). */
function bars(field: LeadFieldResult) {
  return Object.entries(field.counts || {}).map(([value, count]) => ({
    value,
    count,
    share: share(count, field.answered),
    label: field.type === 'checkbox' ? t(`projectTools.forms.responses.${value === 'true' ? 'yes' : 'no'}`) : value
  }))
}

/** A response's answers in the form's order, by label. */
function lines(r: LeadFormResponse) {
  return props.fields.filter(f => r.answers[f.key] !== undefined && r.answers[f.key] !== '').map((f) => {
    const value = r.answers[f.key]
    return { key: f.key, label: f.label || f.key, value: Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? t(`projectTools.forms.responses.${value ? 'yes' : 'no'}`) : String(value) }
  })
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [sum, list] = await Promise.all([
      api<LeadFormResults>(`/admin/lead-forms/${props.formId}/results`),
      api<{ responses: LeadFormResponse[], total: number }>(`/admin/lead-forms/${props.formId}/responses`, { query: { offset: offset.value, limit: PAGE } })
    ])
    results.value = sum
    responses.value = list.responses
    total.value = list.total
  } catch (e: any) {
    error.value = e?.message || t('projectTools.forms.responses.loadError')
  } finally {
    loading.value = false
  }
}

function page(by: number) {
  offset.value = Math.max(0, offset.value + by * PAGE)
  load()
}

async function remove(r: LeadFormResponse) {
  if (!confirm(t('projectTools.forms.responses.deleteConfirm'))) return
  try {
    await api(`/admin/lead-forms/${props.formId}/responses/${r.id}`, { method: 'DELETE' })
    // The last one on a later page: step back a page.
    if (responses.value.length === 1 && offset.value) offset.value = Math.max(0, offset.value - PAGE)
    await load()
  } catch (e: any) {
    error.value = e?.message || t('projectTools.forms.responses.deleteError')
  }
}

async function downloadCsv() {
  downloading.value = true
  error.value = ''
  try {
    const blob = await $fetch<Blob>(`/v1/admin/lead-forms/${props.formId}/responses.csv`, { headers: agentHeaders(), responseType: 'blob' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${props.formKey || 'form'}-responses.csv`
    a.click()
    URL.revokeObjectURL(url)
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.message || t('projectTools.forms.responses.downloadError')
  } finally {
    downloading.value = false
  }
}

watch(() => props.formId, () => { offset.value = 0; load() }, { immediate: true })
</script>
