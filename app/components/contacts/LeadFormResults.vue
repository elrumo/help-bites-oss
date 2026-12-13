<template>
  <div class="space-y-6">
    <p v-if="error" class="text-[13px] text-error">{{ error }}</p>

    <div v-if="loading && !results" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <USkeleton v-for="n in 4" :key="n" class="h-28 w-full rounded-xl" />
    </div>

    <template v-else-if="results">
      <!-- Overview -->
      <section class="space-y-3" :aria-label="$t('projectTools.forms.results.overview')">
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div class="rounded-xl border border-default p-4">
            <p class="text-xs font-medium text-muted">{{ survey ? $t('projectTools.forms.responses.title') : $t('projectTools.forms.leads') }}</p>
            <p class="mt-1 text-2xl font-semibold tabular-nums text-highlighted">{{ total.toLocaleString() }}</p>
            <p class="mt-1 flex items-center gap-1 text-xs text-muted">
              <UIcon :name="trend.icon" class="size-3.5 shrink-0" :class="trend.class" />
              <span>{{ $t('projectTools.forms.results.last7', { count: overview.last7.toLocaleString() }) }} · {{ trend.text }}</span>
            </p>
          </div>

          <div class="rounded-xl border border-default p-4">
            <div class="flex items-baseline justify-between gap-2">
              <p class="text-xs font-medium text-muted">{{ $t('projectTools.forms.results.last30') }}</p>
              <p class="text-xs tabular-nums text-muted">{{ overview.last30.toLocaleString() }}</p>
            </div>
            <div class="mt-3 flex h-12 items-end gap-0.5" role="img" :aria-label="$t('projectTools.forms.results.dailyLabel', { count: overview.last30.toLocaleString() })">
              <div v-for="(n, i) in overview.daily" :key="i" class="group relative flex h-full flex-1 items-end" :title="dayLabel(i, n)">
                <div class="w-full rounded-t-[2px] transition-colors" :class="n ? 'bg-primary/70 group-hover:bg-primary' : 'bg-accented'" :style="{ height: n ? `${Math.max((n / dailyMax) * 100, 8)}%` : '2px' }" />
              </div>
            </div>
            <div class="mt-1 flex justify-between text-[11px] text-dimmed"><span>{{ dayName(0) }}</span><span>{{ $t('projectTools.forms.results.today') }}</span></div>
          </div>

          <div v-if="survey" class="rounded-xl border border-default p-4">
            <p class="text-xs font-medium text-muted">{{ $t('projectTools.forms.results.completion') }}</p>
            <p class="mt-1 text-2xl font-semibold tabular-nums text-highlighted">{{ total ? `${overview.completion}%` : '—' }}</p>
            <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-elevated"><div class="h-full rounded-full bg-primary" :style="{ width: `${overview.completion}%` }" /></div>
            <p class="mt-1.5 text-xs text-muted">{{ $t('projectTools.forms.results.completionHint') }}</p>
          </div>
          <div v-else class="rounded-xl border border-default p-4">
            <p class="text-xs font-medium text-muted">{{ $t('projectTools.forms.results.onList') }}</p>
            <p class="mt-1 text-2xl font-semibold tabular-nums text-highlighted">{{ form.stats.confirmed.toLocaleString() }}</p>
            <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-elevated"><div class="h-full rounded-full bg-primary" :style="{ width: `${share(form.stats.confirmed, form.stats.leads)}%` }" /></div>
            <p class="mt-1.5 text-xs text-muted">{{ $t('projectTools.forms.results.confirmedShare', { share: share(form.stats.confirmed, form.stats.leads) }) }}</p>
          </div>

          <div class="rounded-xl border border-default p-4">
            <p class="text-xs font-medium text-muted">{{ $t('projectTools.forms.results.latest') }}</p>
            <p class="mt-1 text-2xl font-semibold text-highlighted">{{ overview.last ? relativeTime(overview.last, Date.now(), locale) : '—' }}</p>
            <p class="mt-1 text-xs text-muted">{{ overview.first ? $t('projectTools.forms.results.since', { date: longDate(overview.first) }) : $t('projectTools.forms.results.none') }}</p>
          </div>
        </div>

        <div v-if="languages.length" class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span class="mr-1">{{ $t('projectTools.forms.results.languages') }}</span>
          <UBadge v-for="l in languages" :key="l.locale" :label="`${l.name} · ${l.share}%`" color="neutral" variant="soft" size="sm" class="tabular-nums" />
        </div>
      </section>

      <!-- AI review -->
      <section class="rounded-xl border border-default p-4">
        <div class="flex flex-wrap items-center gap-2">
          <UIcon name="i-lucide-sparkles" class="size-4 text-primary" />
          <h3 class="mr-auto text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.results.ai.title') }}</h3>
          <span v-if="latestReview && newSince > 0" class="text-xs tabular-nums text-muted">{{ $t('projectTools.forms.results.ai.newSince', newSince) }}</span>
          <UButton icon="i-lucide-sparkles" :label="latestReview ? $t('projectTools.forms.results.ai.again') : $t('projectTools.forms.results.ai.run')" size="sm" :color="latestReview ? 'neutral' : 'primary'" :variant="latestReview ? 'soft' : 'solid'" :loading="reviewing" :disabled="!total" @click="review" />
        </div>
        <p v-if="!latestReview" class="mt-2 text-[13px] text-muted">{{ total ? $t('projectTools.forms.results.ai.hint') : $t('projectTools.forms.results.ai.noAnswers') }}</p>
        <p v-if="reviewing" class="mt-3 flex items-center gap-2 text-xs text-muted"><UIcon name="i-lucide-loader-circle" class="size-3.5 animate-spin" />{{ $t('projectTools.forms.results.ai.running', total) }}</p>
        <p v-if="reviewError" class="mt-2 text-xs text-error">{{ reviewError }}</p>

        <article v-if="latestReview" class="mt-3">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <UIcon name="i-lucide-calendar" class="size-3.5" />
            <time :datetime="latestReview.createdAt || ''" class="font-medium text-default">{{ longDateTime(latestReview.createdAt) }}</time>
            <span>· {{ $t('projectTools.forms.results.ai.covers', latestReview.count) }}</span>
            <span class="ml-auto flex gap-1">
              <UButton icon="i-lucide-copy" size="xs" color="neutral" variant="ghost" square :aria-label="$t('projectTools.forms.results.ai.copy')" @click="copy(latestReview.text)" />
              <UButton icon="i-lucide-trash-2" size="xs" color="neutral" variant="ghost" square :aria-label="$t('projectTools.forms.results.ai.delete')" @click="removeReview(latestReview)" />
            </span>
          </div>
          <MarkdownBlock :text="latestReview.text" class="mt-2" />
        </article>

        <details v-if="earlierReviews.length" class="mt-4 border-t border-default pt-3">
          <summary class="cursor-pointer select-none text-xs font-medium text-muted hover:text-default">{{ $t('projectTools.forms.results.ai.earlier', { count: earlierReviews.length }) }}</summary>
          <ul class="mt-2 divide-y divide-default rounded-lg border border-default">
            <li v-for="r in earlierReviews" :key="r.id">
              <details class="group px-3 py-2">
                <summary class="flex cursor-pointer select-none items-center gap-2 text-xs text-muted">
                  <UIcon name="i-lucide-chevron-right" class="size-3.5 transition-transform group-open:rotate-90" />
                  <time :datetime="r.createdAt || ''" class="font-medium text-default">{{ longDateTime(r.createdAt) }}</time>
                  <span class="mr-auto">· {{ $t('projectTools.forms.results.ai.covers', r.count) }}</span>
                  <UButton icon="i-lucide-copy" size="xs" color="neutral" variant="ghost" square :aria-label="$t('projectTools.forms.results.ai.copy')" @click.prevent="copy(r.text)" />
                  <UButton icon="i-lucide-trash-2" size="xs" color="neutral" variant="ghost" square :aria-label="$t('projectTools.forms.results.ai.delete')" @click.prevent="removeReview(r)" />
                </summary>
                <MarkdownBlock :text="r.text" class="mt-2" />
              </details>
            </li>
          </ul>
        </details>
      </section>

      <!-- By question -->
      <section v-if="results.fields.length" class="space-y-3">
        <h3 class="text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.results.questions') }}</h3>
        <div class="grid gap-3 lg:grid-cols-2">
          <article v-for="field in results.fields" :key="field.id" class="space-y-3 rounded-xl border border-default p-4">
            <header class="flex items-start gap-2">
              <UIcon :name="LEAD_FIELD_ICONS[field.type]" class="mt-0.5 size-4 shrink-0 text-muted" />
              <div class="min-w-0 flex-1">
                <h4 class="text-[13px] font-medium text-highlighted">{{ field.label }}</h4>
                <p class="text-xs tabular-nums text-muted">
                  {{ $t('projectTools.forms.responses.answered', { count: field.answered.toLocaleString(), total: total.toLocaleString() }) }} · {{ share(field.answered, total) }}%<span v-if="hiddenKeys.has(field.key)"> · {{ $t('projectTools.forms.results.hidden') }}</span>
                </p>
              </div>
            </header>

            <div v-if="field.type === 'checkbox' && field.counts" class="space-y-1.5">
              <div class="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                <div v-if="field.counts.true" class="h-full bg-primary" :style="{ width: `${share(field.counts.true, field.answered)}%` }" :title="`${$t('projectTools.forms.responses.yes')}: ${field.counts.true}`" />
                <div v-if="field.counts.false" class="h-full bg-accented" :style="{ width: `${share(field.counts.false || 0, field.answered)}%` }" :title="`${$t('projectTools.forms.responses.no')}: ${field.counts.false}`" />
                <div v-if="!field.answered" class="h-full w-full bg-elevated" />
              </div>
              <p class="flex flex-wrap gap-x-4 text-xs tabular-nums text-muted">
                <span class="flex items-center gap-1.5"><span class="size-2 rounded-full bg-primary" />{{ $t('projectTools.forms.responses.yes') }} {{ share(field.counts.true || 0, field.answered) }}% ({{ (field.counts.true || 0).toLocaleString() }})</span>
                <span class="flex items-center gap-1.5"><span class="size-2 rounded-full bg-accented" />{{ $t('projectTools.forms.responses.no') }} {{ share(field.counts.false || 0, field.answered) }}% ({{ (field.counts.false || 0).toLocaleString() }})</span>
              </p>
            </div>

            <div v-else-if="field.type === 'rating' && field.counts" class="flex items-end gap-4">
              <div class="shrink-0">
                <p class="text-2xl font-semibold tabular-nums text-highlighted">{{ field.stats ? number(field.stats.mean) : '–' }}<span class="text-sm font-normal text-muted"> / {{ ratingMax(field) }}</span></p>
                <p class="text-[11px] text-muted">{{ $t('projectTools.forms.results.average') }}</p>
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex h-12 items-end gap-0.5" role="img" :aria-label="$t('projectTools.forms.results.ratingLabel', { mean: field.stats ? number(field.stats.mean) : '–', max: ratingMax(field) })">
                  <div v-for="bar in bars(field)" :key="bar.value" class="group flex h-full flex-1 items-end" :title="`${bar.value}: ${bar.count.toLocaleString()} (${bar.share}%)`">
                    <div class="w-full rounded-t-[2px] transition-colors" :class="bar.count ? (bar.top ? 'bg-primary' : 'bg-primary/50 group-hover:bg-primary/70') : 'bg-accented'" :style="{ height: bar.count ? `${Math.max(bar.share, 8)}%` : '2px' }" />
                  </div>
                </div>
                <div class="mt-1 flex gap-0.5 text-center text-[11px] tabular-nums text-dimmed"><span v-for="bar in bars(field)" :key="bar.value" class="flex-1">{{ bar.value }}</span></div>
              </div>
            </div>

            <ul v-else-if="field.counts" class="space-y-2">
              <li v-for="bar in bars(field)" :key="bar.value" class="text-[13px]" :title="`${bar.label}: ${bar.count.toLocaleString()} (${bar.share}%)`">
                <div class="flex items-baseline gap-3">
                  <span class="min-w-0 flex-1 truncate" :class="bar.top ? 'font-medium text-highlighted' : 'text-default'">{{ bar.label }}</span>
                  <span class="shrink-0 text-xs tabular-nums text-muted">{{ bar.count.toLocaleString() }} · {{ bar.share }}%</span>
                </div>
                <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-elevated">
                  <div class="h-full rounded-full" :class="bar.top ? 'bg-primary' : 'bg-primary/50'" :style="{ width: `${bar.share}%` }" />
                </div>
              </li>
              <li v-if="field.other !== undefined" class="text-[13px]" :title="`${$t('projectTools.forms.results.other')}: ${field.other.toLocaleString()} (${share(field.other, field.answered)}%)`">
                <div class="flex items-baseline gap-3">
                  <span class="min-w-0 flex-1 truncate italic text-default">{{ $t('projectTools.forms.results.other') }}</span>
                  <span class="shrink-0 text-xs tabular-nums text-muted">{{ field.other.toLocaleString() }} · {{ share(field.other, field.answered) }}%</span>
                </div>
                <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-elevated">
                  <div class="h-full rounded-full bg-primary/50" :style="{ width: `${share(field.other, field.answered)}%` }" />
                </div>
                <blockquote v-for="(sample, n) in field.samples || []" :key="n" class="mt-1.5 line-clamp-2 border-l-2 border-default pl-3 text-xs text-default">{{ sample }}</blockquote>
              </li>
              <li v-if="field.type === 'multiselect'" class="text-[11px] text-dimmed">{{ $t('projectTools.forms.results.multiHint') }}<template v-if="maxChoicesOf(field.key)"> {{ $t('projectTools.forms.results.maxHint', { count: maxChoicesOf(field.key) }) }}</template></li>
            </ul>

            <template v-else-if="field.type === 'number'">
              <dl v-if="field.stats" class="grid grid-cols-4 gap-2 rounded-lg bg-elevated/60 p-2 text-center">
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

            <div v-else-if="field.samples" class="space-y-1.5">
              <p v-if="field.samples.length" class="text-[11px] font-medium uppercase tracking-wide text-dimmed">{{ $t('projectTools.forms.results.written') }}</p>
              <blockquote v-for="(sample, n) in field.samples" :key="n" class="line-clamp-3 border-l-2 border-default pl-3 text-[13px] text-default">{{ sample }}</blockquote>
              <UButton v-if="survey && field.answered > field.samples.length" :label="$t('projectTools.forms.results.seeAll', { count: field.answered.toLocaleString() })" trailing-icon="i-lucide-arrow-down" size="xs" color="neutral" variant="link" class="px-0" @click="scrollToAnswers" />
            </div>

            <p v-else-if="field.answered" class="text-xs text-muted">{{ survey ? $t('projectTools.forms.results.personalSurvey') : $t('projectTools.forms.results.personalLeads') }}</p>
          </article>
        </div>
      </section>
    </template>

    <!-- Every response, newest first -->
    <section v-if="survey" ref="answersEl" class="space-y-3 rounded-xl border border-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="mr-auto text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.responses.latest') }}</h3>
        <span class="text-xs tabular-nums text-muted">{{ $t('projectTools.forms.responseCount', total) }}</span>
        <UButton v-if="form.segment" icon="i-lucide-users" :label="$t('projectTools.forms.showAll')" size="xs" color="neutral" variant="ghost" :to="`/projects/${projectId}/contacts?segment=${form.segment}`" />
        <UButton icon="i-lucide-download" :label="$t('projectTools.forms.responses.downloadCsv')" size="xs" color="neutral" variant="soft" :loading="downloading" :disabled="!total" @click="downloadCsv" />
      </div>
      <p class="text-xs text-muted">{{ $t('projectTools.forms.responses.hint') }}</p>
      <p v-if="!loading && !total" class="text-xs text-dimmed">{{ $t('projectTools.forms.responses.none') }}</p>
      <ul v-if="responses.length" class="space-y-2">
        <li v-for="r in responses" :key="r.id" class="rounded-lg border border-default px-3 py-2.5 text-[13px]">
          <div class="flex items-center gap-2">
            <time :datetime="r.createdAt || ''" class="mr-auto text-xs font-medium text-muted">{{ longDateTime(r.createdAt) }}</time>
            <UBadge v-if="r.locale" :label="r.locale" color="neutral" variant="outline" size="sm" />
            <UButton v-if="r.contactId" icon="i-lucide-user" size="xs" color="neutral" variant="ghost" square :to="`/projects/${projectId}/contacts?contact=${r.contactId}`" :aria-label="$t('projectTools.forms.responses.contact')" />
            <UButton icon="i-lucide-trash-2" size="xs" color="neutral" variant="ghost" square :aria-label="$t('projectTools.forms.responses.delete')" @click="remove(r)" />
          </div>
          <dl class="mt-1.5 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            <div v-for="line in lines(r)" :key="line.key" :class="line.long ? 'sm:col-span-2' : ''">
              <dt class="text-xs text-muted">{{ line.label }}</dt>
              <dd class="whitespace-pre-line break-words text-highlighted">{{ line.value }}</dd>
            </div>
          </dl>
        </li>
      </ul>
      <div v-if="total > PAGE" class="flex items-center justify-end gap-2">
        <span class="mr-auto text-xs tabular-nums text-muted">{{ $t('projectTools.forms.responses.page', { from: offset + 1, to: offset + responses.length, total: total.toLocaleString() }) }}</span>
        <UButton icon="i-lucide-chevron-left" :label="$t('projectTools.forms.responses.newer')" size="xs" color="neutral" variant="ghost" :disabled="offset === 0" @click="page(-1)" />
        <UButton trailing-icon="i-lucide-chevron-right" :label="$t('projectTools.forms.responses.older')" size="xs" color="neutral" variant="ghost" :disabled="offset + PAGE >= total" @click="page(1)" />
      </div>
    </section>

    <!-- A sign-up form's people -->
    <section v-else ref="answersEl" class="space-y-3 rounded-xl border border-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="mr-auto text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.leads') }}</h3>
        <span class="text-xs tabular-nums text-muted">{{ $t('projectTools.forms.leadCount', form.stats.leads) }} · {{ $t('projectTools.forms.confirmedCount', { count: form.stats.confirmed.toLocaleString() }) }}</span>
      </div>
      <p class="text-xs text-muted">{{ $t('projectTools.forms.leadsHint') }}</p>
      <p v-if="!leads.length" class="text-xs text-dimmed">{{ $t('projectTools.forms.noLeads') }}</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default">
        <li v-for="c in leads" :key="c.id" class="flex items-center gap-2 px-3 py-2 text-[13px]">
          <span class="min-w-0 flex-1 truncate">{{ c.name || c.email }}<span v-if="c.name" class="text-muted"> · {{ c.email }}</span></span>
          <UBadge :label="$t(`contacts.subscription.${c.subscription}.label`)" :color="SUBSCRIPTION_STATUS[c.subscription].color" variant="subtle" size="sm" />
          <span class="w-14 text-right text-xs text-muted">{{ logTime(c.createdAt || '') }}</span>
        </li>
      </ul>
      <LeadFileList v-if="form.fields.some(f => f.type === 'file')" :project-id="projectId" :form="form.id" :fields="form.fields">
        <template #title><h4 class="text-xs font-semibold text-muted">{{ $t('projectTools.forms.files.title') }}</h4></template>
      </LeadFileList>
      <div class="flex flex-wrap gap-2">
        <UButton v-if="form.segment" icon="i-lucide-users" :label="$t('projectTools.forms.showAll')" size="xs" color="neutral" variant="soft" :to="`/projects/${projectId}/contacts?segment=${form.segment}`" />
        <UButton v-if="form.segment" icon="i-lucide-megaphone" :label="$t('projectTools.forms.emailThem')" size="xs" color="neutral" variant="ghost" :to="`/projects/${projectId}/email?view=campaigns`" />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import type { Contact } from '#shared/contacts'
import type { LeadFieldResult, LeadForm, LeadFormField, LeadFormResponse, LeadFormResults, LeadFormReview, LeadResultsOverview } from '#shared/leadForms'
import { localeName } from '#shared/locales'
import LeadFileList from '~/components/contacts/LeadFileList.vue'
import { relativeTime } from '~/utils/contactActivity'
import { SUBSCRIPTION_STATUS } from '~/utils/contactStatus'
import { logTime } from '~/utils/emailStatus'
import { LEAD_FIELD_ICONS } from '~/utils/leadFieldIcons'

// A form's results: an overview (how many, when, in which languages, how complete), the AI
// reviews of the answers (each kept with its date), every question added up, then the answers
// themselves: a questionnaire's responses newest first (and the CSV), or a sign-up form's leads.

const props = defineProps<{ form: LeadForm, projectId: string }>()

const PAGE = 20
const EMPTY: LeadResultsOverview = { first: null, last: null, last7: 0, prev7: 0, last30: 0, daily: Array.from({ length: 30 }, () => 0), locales: [], completion: 0 }
const { api, agentHeaders } = useAgent()
const { t, locale } = useI18n()
const toast = useToast()
const survey = computed(() => props.form.kind === 'survey')
const results = ref<LeadFormResults | null>(null)
const reviews = ref<LeadFormReview[]>([])
const responses = ref<LeadFormResponse[]>([])
const leads = ref<Contact[]>([])
const offset = ref(0)
const loading = ref(false)
const downloading = ref(false)
const reviewing = ref(false)
const error = ref('')
const reviewError = ref('')
const answersEl = ref<HTMLElement | null>(null)

const total = computed(() => results.value?.total ?? 0)
const overview = computed(() => results.value?.overview || EMPTY)
const dailyMax = computed(() => Math.max(1, ...overview.value.daily))
const hiddenKeys = computed(() => new Set(props.form.fields.filter(f => f.hidden).map(f => f.key)))
const maxChoicesOf = (key: string) => props.form.fields.find(f => f.key === key)?.maxChoices || 0
const latestReview = computed(() => reviews.value[0] || null)
const earlierReviews = computed(() => reviews.value.slice(1))
const newSince = computed(() => Math.max(0, total.value - (latestReview.value?.count ?? 0)))

const number = (n: number) => n.toLocaleString(locale.value, { maximumFractionDigits: 2 })
const share = (count: number, of: number) => (of ? Math.round((count / of) * 100) : 0)
const longDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const longDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale.value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
/** The day a bar of the 30-day chart stands for (UTC, like the server counts them). */
const dayOf = (i: number) => new Date(Date.now() - (29 - i) * 86_400_000)
const dayName = (i: number) => dayOf(i).toLocaleDateString(locale.value, { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayLabel = (i: number, n: number) => `${dayName(i)}: ${n.toLocaleString()}`

/** This week against the one before. */
const trend = computed(() => {
  const { last7, prev7 } = overview.value
  if (last7 > prev7) return { icon: 'i-lucide-trending-up', class: 'text-success', text: t('projectTools.forms.results.trendUp', { count: prev7.toLocaleString() }) }
  if (last7 < prev7) return { icon: 'i-lucide-trending-down', class: 'text-warning', text: t('projectTools.forms.results.trendDown', { count: prev7.toLocaleString() }) }
  return { icon: 'i-lucide-minus', class: 'text-dimmed', text: t('projectTools.forms.results.trendSame') }
})

const languages = computed(() => {
  const list = overview.value.locales
  if (!list.some(l => l.locale)) return []
  return list.map(l => ({ locale: l.locale, name: l.locale ? localeName(l.locale, locale.value) : t('projectTools.forms.results.noLanguage'), share: share(l.count, total.value) }))
})

/** A field's options as bars, in the form's order (an option removed since after them); the most picked stands out. */
function bars(field: LeadFieldResult) {
  const entries = Object.entries(field.counts || {})
  const top = Math.max(0, ...entries.map(([, count]) => count))
  const f = fieldOf(field.key)
  return entries.map(([value, count]) => ({ value, count, label: wordFor(f, value), share: share(count, field.answered), top: top > 0 && count === top }))
}

const fieldOf = (key: string) => props.form.fields.find(f => f.key === key)
/** What an option says in the form, else the value kept. */
const wordFor = (f: LeadFormField | undefined, value: string) => (f?.labels?.[f.options.indexOf(value)] || value)
const ratingMax = (field: LeadFieldResult) => fieldOf(field.key)?.max || Object.keys(field.counts || {}).length

/** A response's answers in the form's order, by label. */
function lines(r: LeadFormResponse) {
  return props.form.fields.filter(f => r.answers[f.key] !== undefined && r.answers[f.key] !== '').map((f) => {
    const value = r.answers[f.key]
    const shown = Array.isArray(value) ? value.map(v => wordFor(f, String(v))).join(', ') : typeof value === 'boolean' ? t(`projectTools.forms.responses.${value ? 'yes' : 'no'}`) : f.type === 'rating' ? `${value} / ${f.max}` : wordFor(f, String(value))
    return { key: f.key, label: f.label || f.key, long: f.type === 'textarea', value: shown }
  })
}

const base = computed(() => `/admin/lead-forms/${props.form.id}`)

async function loadAnswers() {
  if (survey.value) {
    const list = await api<{ responses: LeadFormResponse[], total: number }>(`${base.value}/responses`, { query: { offset: offset.value, limit: PAGE } })
    responses.value = list.responses
  } else {
    leads.value = (await api<{ contacts: Contact[] }>('/contacts', { query: { project: props.projectId, leadForm: props.form.id, limit: 10 } })).contacts
  }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [sum, saved] = await Promise.all([
      api<LeadFormResults>(`${base.value}/results`),
      api<{ reviews: LeadFormReview[] }>(`${base.value}/reviews`),
      loadAnswers()
    ])
    results.value = sum
    reviews.value = saved.reviews
  } catch (e: any) {
    error.value = e?.message || t('projectTools.forms.responses.loadError')
  } finally {
    loading.value = false
  }
}

async function review() {
  reviewing.value = true
  reviewError.value = ''
  try {
    const { review } = await api<{ review: LeadFormReview }>(`${base.value}/reviews`, { method: 'POST', body: { locale: locale.value } })
    reviews.value = [review, ...reviews.value]
  } catch (e: any) {
    reviewError.value = e?.message || t('projectTools.forms.results.ai.error')
  } finally {
    reviewing.value = false
  }
}

async function removeReview(r: LeadFormReview) {
  if (!confirm(t('projectTools.forms.results.ai.deleteConfirm'))) return
  try {
    await api(`${base.value}/reviews/${r.id}`, { method: 'DELETE' })
    reviews.value = reviews.value.filter(x => x.id !== r.id)
  } catch (e: any) {
    reviewError.value = e?.message || t('projectTools.forms.results.ai.deleteError')
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: t('projectTools.forms.copied'), icon: 'i-lucide-clipboard-check', color: 'success' })
  } catch {}
}

function scrollToAnswers() {
  answersEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function page(by: number) {
  offset.value = Math.max(0, offset.value + by * PAGE)
  try {
    await loadAnswers()
  } catch (e: any) {
    error.value = e?.message || t('projectTools.forms.responses.loadError')
  }
}

async function remove(r: LeadFormResponse) {
  if (!confirm(t('projectTools.forms.responses.deleteConfirm'))) return
  try {
    await api(`${base.value}/responses/${r.id}`, { method: 'DELETE' })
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
    const blob = await $fetch<Blob>(`/v1${base.value}/responses.csv`, { headers: agentHeaders(), responseType: 'blob' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${props.form.key || 'form'}-responses.csv`
    a.click()
    URL.revokeObjectURL(url)
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.message || t('projectTools.forms.responses.downloadError')
  } finally {
    downloading.value = false
  }
}

// A save can change the fields (and so the totals): read them again.
watch(() => [props.form.id, props.form.updatedAt], () => { offset.value = 0; load() }, { immediate: true })
</script>
