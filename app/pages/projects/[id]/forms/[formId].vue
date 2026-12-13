<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <PageHeader :project-id="id" :title="saved?.name || $t('projectTools.forms.form')" :crumbs="[{ label: $t('sections.forms'), to: `/projects/${id}/forms` }]">
      <template #actions>
        <UBadge v-if="saved" :label="saved.active ? $t('projectTools.forms.live') : $t('projectTools.forms.closed')" :color="saved.active ? 'success' : 'neutral'" variant="soft" size="sm" class="hidden sm:inline-flex" />
        <UButton v-if="saved && (view === 'edit' || dirty)" :label="$t('projectTools.shared.save')" size="sm" :disabled="!dirty" :loading="busy === 'save'" @click="save()" />
        <UDropdownMenu v-if="saved" :items="menu">
          <UButton icon="i-lucide-ellipsis" size="sm" color="neutral" variant="ghost" square :aria-label="$t('projectTools.shared.more')" />
        </UDropdownMenu>
      </template>
    </PageHeader>

    <div v-if="loading" class="mx-auto w-full max-w-6xl space-y-3 px-6 py-8"><USkeleton v-for="n in 4" :key="n" class="h-24 w-full" /></div>
    <p v-else-if="!saved" class="px-6 py-8 text-[13px] text-error">{{ error || $t('projectTools.forms.notFound') }}</p>

    <template v-else>
      <div class="shrink-0 border-b border-default">
        <UTabs v-model="view" :items="views" variant="link" size="sm" :content="false" class="mx-auto w-full max-w-6xl px-6" />
      </div>

      <div v-if="view === 'results'" class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto max-w-6xl px-6 py-8">
          <p v-if="dirty" class="mb-4 text-xs text-warning">{{ $t('projectTools.forms.results.unsaved') }}</p>
          <LeadFormResults :form="saved" :project-id="id" />
        </div>
      </div>

      <div v-else class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto grid max-w-6xl gap-8 px-6 py-8 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div class="min-w-0 space-y-5">
            <p v-if="error" class="text-[13px] text-error">{{ error }}</p>

            <section class="grid gap-4 rounded-xl border border-default p-4 sm:grid-cols-2">
              <UFormField :label="$t('projectTools.forms.name')">
                <UInput v-model="form.name" :maxlength="LEAD_FORM_LIMITS.name" class="w-full" />
              </UFormField>
              <UFormField :label="$t('projectTools.forms.key')" :help="$t('projectTools.forms.keyHint')" :error="keyValid ? undefined : $t('projectTools.forms.keyInvalid')">
                <UInput v-model="form.key" class="w-full font-mono" />
              </UFormField>
              <UFormField :label="$t('projectTools.forms.kind')" :help="$t(`projectTools.forms.kinds.${form.kind}Hint`)" class="sm:col-span-2">
                <div class="inline-flex rounded-lg bg-elevated p-0.5" role="radiogroup" :aria-label="$t('projectTools.forms.kind')">
                  <button v-for="kind in LEAD_FORM_KINDS" :key="kind" type="button" role="radio" :aria-checked="form.kind === kind" class="h-7 rounded-md px-2.5 text-xs font-medium transition-colors" :class="form.kind === kind ? 'bg-default text-highlighted shadow-[0_1px_2px_rgb(0_0_0/0.08)]' : 'text-muted hover:text-default'" @click="setKind(kind)">{{ $t(`projectTools.forms.kinds.${kind}`) }}</button>
                </div>
              </UFormField>
              <USwitch v-model="form.active" :label="$t('projectTools.forms.active')" :description="$t('projectTools.forms.activeHint')" class="sm:col-span-2" />
            </section>

            <LanguageTabs
              :source="form.locale" :languages="languages" :active="lang" :busy="busy === 'translate'" :error="translateError"
              @update:source="setSource" @select="lang = $event" @add="addLanguage" @remove="removeLanguage" @translate="translate"
            />

            <section class="space-y-3">
              <div class="flex items-baseline justify-between">
                <h3 class="text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.fields') }}</h3>
                <span class="text-xs tabular-nums text-dimmed">{{ form.fields.length }} / {{ LEAD_FORM_LIMITS.fields }}</span>
              </div>
              <div v-for="(field, i) in form.fields" :key="field.id" class="rounded-xl border border-default p-4">
                <div class="flex items-center gap-1">
                  <UIcon :name="LEAD_FIELD_ICONS[field.type]" class="size-4 text-muted" />
                  <span class="mr-auto ml-1.5 text-xs font-medium text-muted">{{ $t(`projectTools.forms.types.${field.type}`) }}<span v-if="field.type !== 'email' && field.type !== 'name'" class="font-mono"> · {{ field.key }}</span><UBadge v-if="field.hidden" :label="$t('projectTools.forms.hidden')" color="neutral" variant="soft" size="sm" class="ml-1.5" /></span>
                  <template v-if="!lang">
                    <UButton icon="i-lucide-arrow-up" size="xs" color="neutral" variant="ghost" square :disabled="i === 0" :aria-label="$t('projectTools.forms.moveUp')" @click="move(i, -1)" />
                    <UButton icon="i-lucide-arrow-down" size="xs" color="neutral" variant="ghost" square :disabled="i === form.fields.length - 1" :aria-label="$t('projectTools.forms.moveDown')" @click="move(i, 1)" />
                    <UButton icon="i-lucide-trash-2" size="xs" color="neutral" variant="ghost" square :disabled="field.type === 'email' && form.kind === 'signup'" :aria-label="$t('projectTools.forms.removeField')" @click="form.fields.splice(i, 1)" />
                  </template>
                </div>
                <div v-if="lang" class="mt-3 grid gap-3 sm:grid-cols-2">
                  <UFormField :label="$t('projectTools.forms.label')">
                    <UInput :model-value="fieldWord(field.id, 'label')" :placeholder="field.label || LEAD_FIELD_LABELS[field.type]" :maxlength="LEAD_FORM_LIMITS.label" class="w-full" @update:model-value="setFieldWord(field.id, 'label', $event)" />
                  </UFormField>
                  <UFormField v-if="hasPlaceholder(field)" :label="$t('projectTools.forms.placeholder')">
                    <UInput :model-value="fieldWord(field.id, 'placeholder')" :placeholder="field.placeholder" :disabled="!field.placeholder" :maxlength="LEAD_FORM_LIMITS.placeholder" class="w-full" @update:model-value="setFieldWord(field.id, 'placeholder', $event)" />
                  </UFormField>
                  <UFormField v-if="hasOptions(field)" :label="$t('projectTools.forms.options')" :hint="$t('projectTools.forms.optionsTranslateHint')" class="sm:col-span-2">
                    <div class="grid gap-2 sm:grid-cols-2">
                      <UInput v-for="(option, n) in field.options" :key="n" :model-value="optionWord(field.id, n)" :placeholder="option" :maxlength="LEAD_FORM_LIMITS.option" size="sm" class="w-full" @update:model-value="setOptionWord(field, n, $event)" />
                    </div>
                  </UFormField>
                </div>
                <div v-else class="mt-3 grid gap-3 sm:grid-cols-2">
                  <UFormField :label="$t('projectTools.forms.label')">
                    <UInput v-model="field.label" :maxlength="LEAD_FORM_LIMITS.label" :placeholder="LEAD_FIELD_LABELS[field.type]" class="w-full" @update:model-value="followKey(field)" />
                  </UFormField>
                  <UFormField v-if="hasPlaceholder(field)" :label="$t('projectTools.forms.placeholder')">
                    <UInput v-model="field.placeholder" :maxlength="LEAD_FORM_LIMITS.placeholder" class="w-full" />
                  </UFormField>
                  <UFormField v-if="field.type !== 'email' && field.type !== 'name'" :label="$t('projectTools.forms.fieldKey')" :help="field.type === 'file' ? $t('projectTools.forms.fileKeyHint') : form.kind === 'survey' ? $t('projectTools.forms.fieldKeyHintSurvey') : $t('projectTools.forms.fieldKeyHint')" :error="ATTRIBUTE_KEY_RE.test(field.key) ? undefined : $t('projectTools.forms.fieldKeyInvalid')">
                    <UInput v-model="field.key" class="w-full font-mono" @update:model-value="keyEdited.add(field.id)" />
                  </UFormField>
                  <UFormField v-if="hasOptions(field)" :label="$t('projectTools.forms.options')" :hint="$t('projectTools.forms.optionsHint')" class="sm:col-span-2">
                    <UInputTags :model-value="field.options" :max="LEAD_FORM_LIMITS.options" :placeholder="$t('projectTools.forms.addOption')" class="w-full" @update:model-value="setOptions(field, $event)" />
                  </UFormField>
                  <UFormField v-if="hasOptions(field) && field.options.length" :label="$t('projectTools.forms.optionLabels')" :hint="$t('projectTools.forms.optionLabelsHint')" class="sm:col-span-2">
                    <div class="grid gap-2 sm:grid-cols-2">
                      <UInput v-for="(option, n) in field.options" :key="option" :model-value="field.labels[n] || ''" :placeholder="option" :maxlength="LEAD_FORM_LIMITS.option" size="sm" class="w-full" @update:model-value="setLabel(field, n, $event)" />
                    </div>
                  </UFormField>
                  <UFormField v-if="field.type === 'rating'" :label="$t('projectTools.forms.ratingMax')" :help="$t('projectTools.forms.ratingMaxHint', { max: field.max })">
                    <UInputNumber v-model="field.max" :min="LEAD_RATING_MAX.min" :max="LEAD_RATING_MAX.max" class="w-full" />
                  </UFormField>
                  <UFormField v-if="field.type === 'multiselect'" :label="$t('projectTools.forms.maxChoices')" :help="field.maxChoices ? $t('projectTools.forms.maxChoicesHint', { count: field.maxChoices }) : $t('projectTools.forms.maxChoicesNone')">
                    <UInputNumber v-model="field.maxChoices" :min="0" :max="Math.min(LEAD_FORM_LIMITS.options, field.options.length + (field.other ? 1 : 0))" class="w-full" />
                  </UFormField>
                  <template v-if="field.type === 'file'">
                    <UFormField :label="$t('projectTools.forms.accept')" :help="$t('projectTools.forms.acceptHint', { types: LEAD_FILE_EXTENSIONS[field.accept || 'any'].join(', ') })">
                      <USelect :model-value="field.accept || 'any'" :items="acceptItems" value-key="value" class="w-full" @update:model-value="field.accept = $event" />
                    </UFormField>
                    <UFormField :label="$t('projectTools.forms.maxMB')" :hint="`1–${LEAD_FORM_LIMITS.fileMB} MB`">
                      <UInputNumber v-model="field.maxMB" :min="1" :max="LEAD_FORM_LIMITS.fileMB" class="w-full" />
                    </UFormField>
                  </template>
                </div>
                <div v-if="!lang && (field.type !== 'email' || form.kind === 'survey')" class="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                  <USwitch v-model="field.required" :disabled="field.hidden" :label="field.type === 'checkbox' ? $t('projectTools.forms.mustTick') : $t('projectTools.forms.required')" size="sm" />
                  <USwitch v-if="field.type !== 'file'" :model-value="field.hidden" :label="$t('projectTools.forms.hidden')" :description="$t('projectTools.forms.hiddenHint')" size="sm" @update:model-value="setHidden(field, $event)" />
                  <USwitch v-if="hasOptions(field)" v-model="field.other" :label="$t('projectTools.forms.other')" :description="$t('projectTools.forms.otherHint')" size="sm" />
                </div>
              </div>
              <UDropdownMenu v-if="!lang" :items="addItems">
                <UButton icon="i-lucide-plus" :label="$t('projectTools.forms.addField')" color="neutral" variant="soft" size="sm" :disabled="form.fields.length >= LEAD_FORM_LIMITS.fields" />
              </UDropdownMenu>
            </section>

            <section v-if="lang" class="space-y-3 rounded-xl border border-default p-4">
              <h3 class="text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.words') }}</h3>
              <UFormField v-for="key in shownContentKeys" :key="key" :label="$t(`projectTools.forms.content.${key}`)">
                <UTextarea v-if="key === 'description'" :model-value="contentWord(key)" :placeholder="form.content[key]" :maxlength="CONTENT_LIMIT[key]" autoresize :rows="2" :maxrows="6" class="w-full" @update:model-value="setContentWord(key, $event)" />
                <UInput v-else :model-value="contentWord(key)" :placeholder="form.content[key]" :maxlength="CONTENT_LIMIT[key]" class="w-full" @update:model-value="setContentWord(key, $event)" />
              </UFormField>
            </section>
            <section v-else class="space-y-3 rounded-xl border border-default p-4">
              <h3 class="text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.words') }}</h3>
              <UFormField :label="$t('projectTools.forms.content.title')">
                <UInput v-model="form.content.title" :maxlength="LEAD_FORM_LIMITS.title" class="w-full font-medium" />
              </UFormField>
              <UFormField :label="$t('projectTools.forms.content.description')">
                <UTextarea v-model="form.content.description" :maxlength="LEAD_FORM_LIMITS.description" autoresize :rows="2" :maxrows="6" class="w-full" />
              </UFormField>
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField :label="$t('projectTools.forms.content.buttonLabel')">
                  <UInput v-model="form.content.buttonLabel" :maxlength="LEAD_FORM_LIMITS.button" class="w-full" />
                </UFormField>
                <UFormField :label="$t('projectTools.forms.content.successTitle')">
                  <UInput v-model="form.content.successTitle" :maxlength="LEAD_FORM_LIMITS.title" class="w-full" />
                </UFormField>
              </div>
              <UFormField :label="$t('projectTools.forms.content.successMessage')">
                <UInput v-model="form.content.successMessage" :maxlength="LEAD_FORM_LIMITS.message" class="w-full" />
              </UFormField>
              <UFormField v-if="makesLeads(form) && form.settings.doubleOptIn" :label="$t('projectTools.forms.content.confirmMessage')" :hint="$t('projectTools.forms.content.confirmMessageHint')">
                <UInput v-model="form.content.confirmMessage" :maxlength="LEAD_FORM_LIMITS.message" class="w-full" />
              </UFormField>
              <UFormField :label="$t('projectTools.forms.content.footnote')" :hint="$t('projectTools.shared.optional')">
                <UInput v-model="form.content.footnote" :maxlength="LEAD_FORM_LIMITS.message" :placeholder="$t('projectTools.forms.content.footnotePlaceholder')" class="w-full" />
              </UFormField>
            </section>

            <section class="rounded-xl border border-default p-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.look') }}</h3>
                <StyleProjectActions :project-id="id" :from="styleOffer" />
              </div>
              <p class="mt-1 text-[13px] text-muted">{{ $t('projectTools.forms.followsProjectStyle') }}</p>
              <div class="mt-3 grid gap-4 sm:grid-cols-3">
                <UFormField v-for="colour in colourFields" :key="colour.key" :label="colour.label" :hint="form.style[colour.key] ? undefined : colour.empty">
                  <div class="flex items-center gap-2">
                    <input type="color" :value="form.style[colour.key] || colour.fallback" class="h-8 w-10 shrink-0 cursor-pointer rounded border border-default bg-transparent" :aria-label="colour.label" @input="form.style[colour.key] = ($event.target as HTMLInputElement).value">
                    <UInput v-model="form.style[colour.key]" :placeholder="colour.fallback" class="w-full font-mono" />
                    <UButton v-if="form.style[colour.key]" icon="i-lucide-x" size="xs" color="neutral" variant="ghost" square :aria-label="$t('projectTools.forms.reset')" @click="form.style[colour.key] = ''" />
                  </div>
                </UFormField>
              </div>
              <div class="mt-4 grid gap-4 sm:grid-cols-3">
                <UFormField :label="$t('projectTools.forms.layout')">
                  <USelect v-model="form.style.layout" :items="layoutItems" value-key="value" class="w-full" />
                </UFormField>
                <UFormField :label="$t('projectTools.forms.radius')" :hint="`${form.style.radius}px`">
                  <input v-model.number="form.style.radius" type="range" min="0" :max="LEAD_FORM_LIMITS.radius" step="1" class="mt-2 w-full accent-primary-600">
                </UFormField>
                <UFormField :label="$t('projectTools.forms.font')">
                  <USelect v-model="form.style.font" :items="fontItems" value-key="value" class="w-full" />
                </UFormField>
              </div>
            </section>

            <section v-if="makesLeads(form)" class="space-y-4 rounded-xl border border-default p-4">
              <div>
                <h3 class="text-[13px] font-semibold text-highlighted">{{ form.kind === 'survey' ? $t('projectTools.forms.afterSurvey') : $t('projectTools.forms.after') }}</h3>
                <p class="mt-1 text-xs text-muted">{{ form.kind === 'survey' ? $t('projectTools.forms.afterSurveyHint') : $t('projectTools.forms.afterHint') }}</p>
              </div>
              <USwitch v-model="form.settings.doubleOptIn" :label="$t('projectTools.forms.doubleOptIn')" :description="$t('projectTools.forms.doubleOptInHint')" />
              <div class="grid gap-4 sm:grid-cols-2">
                <UFormField v-if="form.settings.doubleOptIn" :label="$t('projectTools.forms.confirmTemplate')" :help="$t('projectTools.forms.confirmTemplateHint')">
                  <OptionalSelect v-model="form.settings.confirmTemplate" :items="templateItems" :none-label="$t('projectTools.forms.builtInConfirm')" class="w-full" />
                </UFormField>
                <UFormField :label="$t('projectTools.forms.welcomeTemplate')" :help="$t('projectTools.forms.welcomeTemplateHint')">
                  <OptionalSelect v-model="form.settings.welcomeTemplate" :items="templateItems" :none-label="$t('projectTools.forms.noWelcome')" class="w-full" />
                </UFormField>
                <UFormField :label="$t('projectTools.forms.sequence')" :help="$t('projectTools.forms.sequenceHint')">
                  <OptionalSelect v-model="form.settings.sequence" :items="sequenceItems" :none-label="$t('projectTools.forms.noSequence')" class="w-full" />
                </UFormField>
                <UFormField :label="$t('projectTools.forms.tags')" :help="$t('projectTools.forms.tagsHint')">
                  <UInputTags v-model="form.settings.tags" :max="LEAD_FORM_LIMITS.tags" :placeholder="$t('projectTools.forms.addTag')" class="w-full" />
                </UFormField>
                <UFormField :label="$t('projectTools.forms.redirectUrl')" :help="$t('projectTools.forms.redirectUrlHint')" class="sm:col-span-2">
                  <UInput v-model="form.settings.redirectUrl" placeholder="https://" class="w-full font-mono" />
                </UFormField>
              </div>
              <div class="flex flex-wrap gap-2">
                <UButton icon="i-lucide-mail-plus" :label="$t('projectTools.forms.newTemplate')" size="xs" color="neutral" variant="ghost" :to="`/projects/${id}/email`" />
                <UButton icon="i-lucide-workflow" :label="$t('projectTools.forms.manageSequences')" size="xs" color="neutral" variant="ghost" :to="`/projects/${id}/email?view=sequences`" />
              </div>
            </section>

            <section class="rounded-xl border border-default p-4">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="mr-auto text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.install') }}</h3>
                <div class="inline-flex rounded-lg bg-elevated p-0.5" role="tablist">
                  <button v-for="tab in installTabs" :key="tab.value" type="button" role="tab" :aria-selected="installTab === tab.value" class="h-7 rounded-md px-2.5 text-xs font-medium transition-colors" :class="installTab === tab.value ? 'bg-default text-highlighted shadow-[0_1px_2px_rgb(0_0_0/0.08)]' : 'text-muted hover:text-default'" @click="installTab = tab.value">{{ tab.label }}</button>
                </div>
              </div>
              <p class="mt-2 text-[13px] text-muted">{{ $t(`projectTools.forms.installHints.${installTab}`) }}</p>
              <p v-if="dirty" class="mt-1 text-xs text-warning">{{ $t('projectTools.forms.saveFirst') }}</p>
              <CodeBlock :code="snippet" :lang="installTab === 'api' ? 'bash' : installTab === 'swift' ? 'js' : 'html'" class="mt-3" />
              <div class="mt-2 flex flex-wrap gap-2">
                <UButton icon="i-lucide-copy" :label="$t('projectTools.forms.copy')" size="xs" color="neutral" variant="soft" @click="copy(snippet)" />
                <UButton v-if="installTab === 'link'" icon="i-lucide-external-link" :label="$t('projectTools.forms.openPage')" size="xs" color="neutral" variant="ghost" :to="pageUrl" target="_blank" />
                <UButton icon="i-lucide-book-open" :label="$t('projectTools.forms.readGuide')" size="xs" color="neutral" variant="ghost" :to="installTab === 'swift' ? '/docs/forms#plug-and-play-swift' : '/docs/forms'" target="_blank" />
              </div>
            </section>
          </div>

          <aside class="space-y-3 lg:sticky lg:top-6 lg:self-start">
            <div class="flex items-center gap-1">
              <h3 class="mr-auto text-[13px] font-semibold text-highlighted">{{ $t('projectTools.forms.preview') }}</h3>
              <div class="inline-flex rounded-lg bg-elevated p-0.5">
                <button v-for="state in (['form', 'success'] as const)" :key="state" type="button" class="h-6 rounded-md px-2 text-xs font-medium" :class="previewState === state ? 'bg-default text-highlighted shadow-[0_1px_2px_rgb(0_0_0/0.08)]' : 'text-muted'" @click="previewState = state">{{ $t(`projectTools.forms.previewStates.${state}`) }}</button>
              </div>
              <UButton :icon="previewTheme === 'dark' ? 'i-lucide-moon' : 'i-lucide-sun'" size="xs" color="neutral" variant="ghost" square :aria-label="$t('projectTools.forms.toggleTheme')" @click="previewTheme = previewTheme === 'dark' ? 'light' : 'dark'" />
            </div>
            <div class="rounded-2xl p-6 transition-colors" :class="previewTheme === 'dark' ? 'bg-stone-950' : 'bg-stone-100'">
              <div ref="previewEl" class="w-full" />
            </div>
            <p class="text-xs text-dimmed">{{ $t('projectTools.forms.previewHint') }}</p>
          </aside>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * One lead form, in two views. Edit: its fields, its words and look (with a
 * live preview drawn by the same forms.js sites load), what happens after
 * someone signs up, and how to put it on a site or in an app. Results
 * (`?view=results`): what the answers add up to, AI reviews of them, and the
 * responses or the people it brought in.
 */
import { ATTRIBUTE_KEY_RE } from '#shared/contacts'
import { ownLayer, resolveStyle, styleFrom } from '#shared/projectStyle'
import type { Sequence } from '#shared/marketing'
import {
  DEFAULT_LEAD_STYLE, LEAD_FIELD_LABELS, LEAD_FIELD_TYPES, LEAD_FILE_EXTENSIONS, LEAD_FILE_KINDS, LEAD_FORM_FONTS, LEAD_FORM_KEY, LEAD_FORM_KINDS, LEAD_FORM_LIMITS, LEAD_RATING_MAX, fieldKeyFrom, hasOptions, makesLeads, leadFormTexts, leadFormWords, leadTranslationTexts,
  localizeLeadForm, newFieldId, type LeadFieldText, type LeadFieldType, type LeadForm, type LeadFormContent, type LeadFormField, type LeadFormKind, type LeadFormTranslation
} from '#shared/leadForms'
import type { EmailTemplate } from '~~/server/utils/emails'
import LeadFormResults from '~/components/contacts/LeadFormResults.vue'
import { LEAD_FIELD_ICONS } from '~/utils/leadFieldIcons'

definePageMeta({ middleware: 'agent' })

type Editable = Pick<LeadForm, 'name' | 'key' | 'kind' | 'active' | 'fields' | 'content' | 'style' | 'settings' | 'locale' | 'translations'>

const { api, projects, loadProjects } = useAgent()
const { t } = useI18n()
const toast = useToast()
const appUrl = useAppUrl()
const route = useRoute()
const router = useRouter()
const id = String(route.params.id)
const formId = String(route.params.formId)
const project = computed(() => projects.value.find(p => p.id === id) || null)

const saved = ref<LeadForm | null>(null)
const form = ref<Editable>({ name: '', key: '', kind: 'signup', active: true, fields: [], content: { title: '', description: '', buttonLabel: '', successTitle: '', successMessage: '', confirmMessage: '', footnote: '' }, style: { accent: '', background: '', text: '', radius: 12, font: 'system', layout: 'stacked' }, settings: { doubleOptIn: true, confirmTemplate: '', welcomeTemplate: '', sequence: '', tags: [], redirectUrl: '' }, locale: 'en', translations: {} })
const snapshotText = ref('')
const loading = ref(true)
const error = ref('')
const busy = ref('')
const templates = ref<EmailTemplate[]>([])
const sequences = ref<Sequence[]>([])
// Fields whose key the operator typed: those no longer follow the label.
const keyEdited = reactive(new Set<string>())

const editable = (f: LeadForm): Editable => JSON.parse(JSON.stringify({ name: f.name, key: f.key, kind: f.kind || 'signup', active: f.active, fields: f.fields, content: f.content, style: f.style, settings: f.settings, locale: f.locale || 'en', translations: f.translations || {} }))
const snapshot = (f: Editable) => JSON.stringify(f)
const dirty = computed(() => !!saved.value && snapshot(form.value) !== snapshotText.value)
const keyValid = computed(() => LEAD_FORM_KEY.test(form.value.key.trim()))

function fill(next: LeadForm) {
  saved.value = next
  form.value = editable(next)
  snapshotText.value = snapshot(form.value)
  if (lang.value && !form.value.translations[lang.value]) lang.value = ''
  keyEdited.clear()
  for (const f of next.fields) keyEdited.add(f.id)
}

async function load() {
  try {
    fill((await api<{ form: LeadForm }>(`/admin/lead-forms/${formId}`)).form)
  } catch (e: any) {
    error.value = e?.message || t('projectTools.forms.loadError')
  } finally {
    loading.value = false
  }
}

async function save(quiet = false) {
  if (!keyValid.value) { error.value = t('projectTools.forms.keyInvalid'); return false }
  busy.value = 'save'
  error.value = ''
  try {
    // A language removed here is removed on the server too.
    const translations: Record<string, unknown> = { ...form.value.translations }
    for (const tag of Object.keys(saved.value?.translations || {})) if (!(tag in translations)) translations[tag] = null
    fill((await api<{ form: LeadForm }>(`/admin/lead-forms/${formId}`, { method: 'PATCH', body: { ...form.value, key: form.value.key.trim(), translations } })).form)
    if (!quiet) toast.add({ title: t('projectTools.forms.saved'), icon: 'i-lucide-check', color: 'success' })
    return true
  } catch (e: any) {
    error.value = e?.message || t('projectTools.forms.saveError')
    return false
  } finally {
    busy.value = ''
  }
}

async function remove() {
  if (!saved.value || !confirm(t('projectTools.forms.deleteConfirm', { name: saved.value.name }))) return
  try {
    await api(`/admin/lead-forms/${formId}`, { method: 'DELETE' })
    await navigateTo(`/projects/${id}/forms`)
  } catch (e: any) {
    error.value = e?.message || t('projectTools.forms.saveError')
  }
}

// ---- views: edit the form, or read what came in (`?view=results`, so it can be linked to) ----
const view = computed({
  get: () => (route.query.view === 'results' ? 'results' : 'edit'),
  set: (next: string) => { router.replace({ query: { ...route.query, view: next === 'results' ? 'results' : undefined } }) }
})
const views = computed(() => {
  const s = saved.value?.stats
  const count = !s ? 0 : saved.value?.kind === 'survey' ? s.responses : s.leads
  return [
    { label: t('projectTools.forms.views.edit'), value: 'edit', icon: 'i-lucide-pencil' },
    { label: t('projectTools.forms.views.results'), value: 'results', icon: 'i-lucide-chart-column', badge: count ? { label: count.toLocaleString(), color: 'neutral' as const, variant: 'soft' as const } : undefined }
  ]
})
const pageUrl = computed(() => `${appUrl.value}${saved.value?.pagePath || ''}`)
const menu = computed(() => [[
  { label: t('projectTools.forms.openPage'), icon: 'i-lucide-external-link', onSelect: () => window.open(pageUrl.value, '_blank') },
  { label: t('projectTools.forms.openJson'), icon: 'i-lucide-braces', onSelect: () => window.open(`${appUrl.value}${saved.value?.path}`, '_blank') }
], [
  { label: t('projectTools.forms.deleteForm'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: remove }
]])

// ---- fields ----
function move(index: number, by: number) {
  const fields = form.value.fields
  const [field] = fields.splice(index, 1)
  fields.splice(index + by, 0, field!)
}

/** A new field's key follows its label until the operator types one. */
function followKey(field: LeadFormField) {
  if (field.type === 'email' || field.type === 'name' || keyEdited.has(field.id)) return
  field.key = uniqueKey(fieldKeyFrom(field.label || LEAD_FIELD_LABELS[field.type]), field.id)
}

function uniqueKey(base: string, except = '') {
  const taken = new Set(form.value.fields.filter(f => f.id !== except).map(f => f.key))
  let key = base
  for (let n = 2; taken.has(key); n++) key = `${base.slice(0, 36)}_${n}`
  return key
}

function addField(type: LeadFieldType) {
  const label = LEAD_FIELD_LABELS[type]
  const field: LeadFormField = {
    id: newFieldId(), key: type === 'name' || type === 'email' ? type : uniqueKey(fieldKeyFrom(label)), type, label, placeholder: '', required: false,
    options: hasOptions({ type }) ? [t('projectTools.forms.optionA'), t('projectTools.forms.optionB')] : [], accept: type === 'file' ? 'any' : '', maxMB: type === 'file' ? 10 : 0, hidden: false, other: false, maxChoices: 0, labels: [], max: type === 'rating' ? LEAD_RATING_MAX.default : 0
  }
  // An email goes first, where a signup form has it.
  if (type === 'email') form.value.fields.unshift(field)
  else form.value.fields.push(field)
}

/** New, removed or moved options keep the words each one had. */
function setOptions(field: LeadFormField, options: string[]) {
  const words = new Map(field.options.map((option, i) => [option, field.labels[i] || '']))
  field.options = options
  field.labels = options.map(option => words.get(option) || '')
}

function setLabel(field: LeadFormField, n: number, value: string) {
  field.labels = field.options.map((_, i) => (i === n ? value : field.labels[i] || ''))
}

/** A hidden field is answered by the site or the app, so nobody has to fill it in. */
function setHidden(field: LeadFormField, hidden: boolean) {
  field.hidden = hidden
  if (hidden) field.required = false
}

/**
 * A questionnaire has no name or file field, and its email is optional; a
 * signup form always asks for an email. The working copy follows at once, so
 * the preview shows what saving keeps.
 */
function setKind(kind: LeadFormKind) {
  const f = form.value
  if (f.kind === kind) return
  f.kind = kind
  if (kind === 'survey') f.fields = f.fields.filter(field => field.type !== 'name' && field.type !== 'file')
  else if (!f.fields.some(field => field.type === 'email')) addField('email')
  if (kind === 'signup') for (const field of f.fields) if (field.type === 'email') Object.assign(field, { required: true, hidden: false })
}

const fileCount = computed(() => form.value.fields.filter(f => f.type === 'file').length)
// A questionnaire may add one email (an answer like any other), never a name or a file.
const addable = (type: LeadFieldType) => form.value.kind === 'survey'
  ? type !== 'name' && type !== 'file' && (type !== 'email' || !form.value.fields.some(f => f.type === 'email'))
  : type !== 'email' && (type !== 'name' || !form.value.fields.some(f => f.type === 'name'))
const addItems = computed(() => [LEAD_FIELD_TYPES.filter(addable).map(type => ({
  label: t(`projectTools.forms.types.${type}`), icon: LEAD_FIELD_ICONS[type], disabled: type === 'file' && fileCount.value >= LEAD_FORM_LIMITS.files, onSelect: () => addField(type)
}))])
const acceptItems = computed(() => LEAD_FILE_KINDS.map(value => ({ value, label: t(`projectTools.forms.accepts.${value}`) })))
const hasPlaceholder = (f: LeadFormField) => f.type !== 'checkbox' && !hasOptions(f) && f.type !== 'file' && f.type !== 'rating'

// ---- languages ----
const lang = ref('')
const translateError = ref('')
const CONTENT_LIMIT: Record<keyof LeadFormContent, number> = {
  title: LEAD_FORM_LIMITS.title, description: LEAD_FORM_LIMITS.description, buttonLabel: LEAD_FORM_LIMITS.button, successTitle: LEAD_FORM_LIMITS.title,
  successMessage: LEAD_FORM_LIMITS.message, confirmMessage: LEAD_FORM_LIMITS.message, footnote: LEAD_FORM_LIMITS.message
}
// Only words the original has can be translated; the confirm message only matters with double opt-in.
const shownContentKeys = computed(() => (Object.keys(CONTENT_LIMIT) as (keyof LeadFormContent)[]).filter(key => form.value.content[key] && (key !== 'confirmMessage' || (makesLeads(form.value) && form.value.settings.doubleOptIn))))
const languages = computed(() => {
  const total = Object.keys(leadFormTexts(form.value.content, form.value.fields)).length
  return Object.entries(form.value.translations).map(([locale, tr]) => ({ locale, filled: Math.min(total, Object.keys(leadTranslationTexts(tr)).length), total }))
})
const entry = (): LeadFormTranslation => (form.value.translations[lang.value] ||= { content: {}, fields: {} })
const contentWord = (key: keyof LeadFormContent) => form.value.translations[lang.value]?.content[key] ?? ''
function setContentWord(key: keyof LeadFormContent, value: string) { entry().content[key] = value }
const fieldWord = (id: string, key: 'label' | 'placeholder') => form.value.translations[lang.value]?.fields[id]?.[key] ?? ''
function setFieldWord(id: string, key: 'label' | 'placeholder', value: string) { (entry().fields[id] ||= {} as Partial<LeadFieldText>)[key] = value }
const optionWord = (id: string, n: number) => form.value.translations[lang.value]?.fields[id]?.options?.[n] ?? ''
function setOptionWord(field: LeadFormField, n: number, value: string) {
  const words = (entry().fields[field.id] ||= {} as Partial<LeadFieldText>)
  const options = field.options.map((_, i) => words.options?.[i] ?? '')
  options[n] = value
  words.options = options
}

function addLanguage(tag: string) {
  form.value.translations[tag] = { content: {}, fields: {} }
  lang.value = tag
}

function removeLanguage(tag: string) {
  if (!confirm(t('translations.removeConfirm', { language: tag }))) return
  delete form.value.translations[tag]
  if (lang.value === tag) lang.value = ''
}

function setSource(tag: string) {
  form.value.locale = tag
  delete form.value.translations[tag]
  if (lang.value === tag) lang.value = ''
}

// The server translates the saved form, so unsaved edits are saved first.
async function translate(locales: string[], overwrite: boolean) {
  if (dirty.value && !(await save(true))) return
  busy.value = 'translate'
  translateError.value = ''
  try {
    fill((await api<{ form: LeadForm }>(`/admin/lead-forms/${formId}/translate`, { method: 'POST', body: { locales, overwrite } })).form)
    toast.add({ title: t('translations.translated', { n: locales.length }), icon: 'i-lucide-sparkles', color: 'success' })
  } catch (e: any) {
    translateError.value = e?.message || t('translations.translateError')
  } finally {
    busy.value = ''
  }
}

// ---- look ----
const styleOffer = computed(() => styleFrom(form.value.style))
const projectAccent = computed(() => project.value?.theme?.accent || '#4f46e5')
// The finished look visitors get: the project's style with this form's own fields over it.
const previewLook = computed(() => (project.value ? resolveStyle(project.value.look.kit, project.value.style, ownLayer(form.value.style, project.value.style, { radius: DEFAULT_LEAD_STYLE.radius, font: DEFAULT_LEAD_STYLE.font })) : undefined))
const colourFields = computed(() => [
  { key: 'accent' as const, label: t('projectTools.forms.accent'), empty: t('projectTools.forms.projectAccent'), fallback: projectAccent.value },
  { key: 'background' as const, label: t('projectTools.forms.background'), empty: t('projectTools.forms.noBackground'), fallback: previewTheme.value === 'dark' ? '#18181b' : '#ffffff' },
  { key: 'text' as const, label: t('projectTools.forms.text'), empty: t('projectTools.forms.followsTheme'), fallback: previewTheme.value === 'dark' ? '#f4f4f5' : '#18181b' }
])
const fontItems = computed(() => LEAD_FORM_FONTS.map(value => ({ value, label: t(`projectTools.onboarding.fonts.${value}`) })))
const layoutItems = computed(() => [{ value: 'stacked', label: t('projectTools.forms.layouts.stacked') }, { value: 'inline', label: t('projectTools.forms.layouts.inline') }])

// ---- after sign-up ----
const templateItems = computed(() => templates.value.map(tpl => ({ label: tpl.master?.name || tpl.name, value: tpl.key || tpl.id })))
const sequenceItems = computed(() => sequences.value.map(s => ({ label: s.status === 'active' ? s.name : `${s.name} (${t(`projectTools.forms.sequenceStatus.${s.status}`)})`, value: s.id })))

// ---- install ----
type InstallTab = 'script' | 'html' | 'link' | 'swift' | 'api'
const installTab = ref<InstallTab>('script')
const installTabs = computed(() => [
  { value: 'script' as const, label: t('projectTools.forms.installTabs.script') },
  { value: 'html' as const, label: 'HTML' },
  { value: 'link' as const, label: t('projectTools.forms.installTabs.link') },
  { value: 'swift' as const, label: 'Swift' },
  { value: 'api' as const, label: 'API' }
])
const INPUT_TYPES: Partial<Record<LeadFieldType, string>> = { email: 'email', number: 'number', url: 'url', phone: 'tel' }
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const snippet = computed(() => {
  const pk = project.value?.publicKey || 'pk_…'
  const key = form.value.key.trim() || 'waitlist'
  const post = `${appUrl.value}/v1/forms/${pk}/${key}`
  if (installTab.value === 'html') {
    const inputs = form.value.fields.map((f) => {
      const req = f.required ? ' required' : ''
      const ph = f.placeholder || f.label
      if (f.hidden) return `  <input type="hidden" name="${f.key}" value="">`
      // One box per option under the same name: each ticked one is sent, and so is what someone types under "Other".
      const other = f.other ? `\n    <input type="text" name="${f.key}" placeholder="${escape(leadFormWords(form.value.locale).otherPlaceholder)}">` : ''
      if (f.type === 'multiselect') return `  <fieldset>\n    <legend>${escape(f.label)}</legend>\n${f.options.map((o, n) => `    <label><input type="checkbox" name="${f.key}" value="${escape(o)}"> ${escape(f.labels[n] || o)}</label>`).join('\n')}${other}\n  </fieldset>`
      if (f.type === 'rating') return `  <fieldset>\n    <legend>${escape(f.label)}</legend>\n${Array.from({ length: f.max }, (_, n) => `    <label><input type="radio" name="${f.key}" value="${n + 1}"${req}> ${n + 1}</label>`).join('\n')}\n  </fieldset>`
      if (f.type === 'file') return `  <input type="file" name="${f.key}" accept="${LEAD_FILE_EXTENSIONS[f.accept || 'any'].map(ext => `.${ext}`).join(',')}"${req}>`
      if (f.type === 'checkbox') return `  <label><input type="checkbox" name="${f.key}"${req}> ${escape(f.label)}</label>`
      if (f.type === 'textarea') return `  <textarea name="${f.key}" placeholder="${escape(ph)}"${req}></textarea>`
      if (f.type === 'select') return `  <select name="${f.key}"${f.other ? '' : req}>\n    <option value="">${escape(f.label)}</option>\n${f.options.map((o, n) => `    <option value="${escape(o)}">${escape(f.labels[n] || o)}</option>`).join('\n')}\n  </select>${other.replace('\n    ', '\n  ')}`
      return `  <input type="${INPUT_TYPES[f.type] || 'text'}" name="${f.key}" placeholder="${escape(ph)}"${req}>`
    })
    const multipart = form.value.fields.some(f => f.type === 'file') ? ' enctype="multipart/form-data"' : ''
    return `<form action="${post}" method="post"${multipart}>\n${inputs.join('\n')}\n  <!-- Leave this empty: bots fill it in. -->\n  <input type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-10000px">\n  <button type="submit">${escape(form.value.content.buttonLabel)}</button>\n</form>`
  }
  if (installTab.value === 'link') return `<a href="${appUrl.value}/f/${pk}/${key}">${escape(form.value.content.buttonLabel)}</a>\n\n<!-- or framed in your page -->\n<iframe src="${appUrl.value}/f/${pk}/${key}" title="${escape(form.value.content.title || form.value.name)}" style="width:100%;max-width:480px;height:520px;border:0"></iframe>`
  if (installTab.value === 'swift') return `// Add HelpBitesLeadForm.swift from the guide, then:\nHelpBitesLeadForm(host: URL(string: "${appUrl.value}")!, projectKey: "${pk}", form: "${key}")`
  if (installTab.value === 'api') {
    const sample: Record<string, unknown> = {}
    for (const f of form.value.fields) if (f.type !== 'file') sample[f.key] = f.type === 'email' ? 'ada@example.com' : f.type === 'name' ? 'Ada Lovelace' : f.type === 'checkbox' ? true : f.type === 'number' ? 3 : f.type === 'rating' ? Math.min(8, f.max) : f.type === 'select' ? (f.options[0] || '') : f.type === 'multiselect' ? f.options.slice(0, 2) : f.type === 'url' ? 'https://example.com' : '…'
    // A questionnaire keeps one response per clientId: send the same one when you retry.
    if (form.value.kind === 'survey') sample.clientId = 'a-uuid-of-yours'
    // A file goes as multipart: one -F per answer, the file with @.
    if (form.value.fields.some(f => f.type === 'file')) {
      const parts = [...Object.entries(sample).flatMap(([k, v]) => [v].flat().map(item => `-F '${k}=${item}'`)), ...form.value.fields.filter(f => f.type === 'file').map(f => `-F '${f.key}=@${f.accept === 'images' ? 'photo.png' : 'file.pdf'}'`)]
      return `curl -s ${post} \\\n  ${parts.join(' \\\n  ')}`
    }
    return `curl -s ${post} \\\n  -H 'content-type: application/json' \\\n  -d '${JSON.stringify(sample)}'`
  }
  return `<script src="${appUrl.value}/forms.js" data-project="${pk}" data-form="${key}" defer><\/script>`
})

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: t('projectTools.forms.copied'), icon: 'i-lucide-clipboard-check', color: 'success' })
  } catch {}
}

// ---- preview: the real forms.js draws the working copy ----
const previewEl = ref<HTMLElement | null>(null)
const previewState = ref<'form' | 'success'>('form')
const previewTheme = ref<'light' | 'dark'>(import.meta.client && document.documentElement.classList.contains('dark') ? 'dark' : 'light')

type Queue = { push: (command: unknown[]) => void }
function formsQueue(): Queue {
  const w = window as unknown as { HelpBitesForms?: Queue | unknown[] }
  w.HelpBitesForms ||= []
  if (!document.querySelector('script[data-hb-forms-preview]')) {
    const script = document.createElement('script')
    script.src = '/forms.js'
    script.dataset.hbFormsPreview = ''
    document.head.appendChild(script)
  }
  return w.HelpBitesForms as Queue
}

function drawPreview() {
  if (!previewEl.value || !saved.value) return
  const f = form.value
  // In a language tab the preview shows that translation, falling back word by word like visitors see it.
  const words = localizeLeadForm(f.content, f.fields, lang.value ? f.translations[lang.value] : undefined)
  formsQueue().push(['preview', {
    target: previewEl.value,
    theme: previewTheme.value,
    state: previewState.value,
    form: { key: f.key, name: f.name, kind: f.kind, locale: lang.value || f.locale, ...words, style: { ...f.style, accent: f.style.accent || previewLook.value?.light.accent || projectAccent.value }, look: previewLook.value, doubleOptIn: makesLeads(f) && f.settings.doubleOptIn, project: { name: project.value?.name || '', logoUrl: '' } }
  }])
}

watch([form, lang, previewState, previewTheme, previewEl, projectAccent, previewLook], drawPreview, { deep: true, flush: 'post' })

onMounted(async () => {
  if (!project.value) loadProjects().catch(() => {})
  await load()
  api<{ templates: EmailTemplate[] }>('/admin/emails', { query: { project: id } }).then((r) => { templates.value = r.templates }).catch(() => {})
  api<{ sequences: Sequence[] }>('/sequences', { query: { project: id } }).then((r) => { sequences.value = r.sequences }).catch(() => {})
})
</script>
