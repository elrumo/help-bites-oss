<template>
  <div class="space-y-2">
    <div class="flex flex-row gap-2 items-center">
      <h3 class="text-sm font-semibold">
        {{ $t('attachments.title') }}
      </h3>
      <UButton
        icon="i-lucide-paperclip"
        :label="addLabel || $t('attachments.add')"
        size="xs"
        color="neutral"
        variant="soft"
        :loading="uploading > 0"
        :disabled="model.length >= ITEM_ATTACHMENTS_MAX"
        @click="input?.click()"
      />
    </div>

    <div ref="box" :data-attachments-panel="panel || undefined" class="space-y-2 rounded-lg transition-shadow" :class="dragging && !panel ? 'ring-2 ring-primary/60 ring-offset-2 ring-offset-default' : ''" v-on="panel ? {} : { dragenter: onDragEnter, dragleave: onDragLeave, dragover: onDragOver, drop: onDrop }">
      <ul v-if="model.length" class="grid gap-2 sm:grid-cols-2">
        <li v-for="(file, i) in model" :key="file.url" class="group flex items-center gap-2 rounded-lg border border-default p-1.5 text-[13px]">
          <component :is="isMediaMime(file.mime) ? 'button' : 'a'" v-bind="isMediaMime(file.mime) ? { type: 'button', onClick: () => (viewing = file) } : { href: file.url, target: '_blank', rel: 'noopener' }" class="flex min-w-0 flex-1 items-center gap-2 text-left">
            <img v-if="isImageMime(file.mime)" :src="file.url" :alt="file.name" class="size-10 shrink-0 rounded object-cover" loading="lazy">
            <span v-else-if="isVideoMime(file.mime)" class="grid size-10 shrink-0 place-items-center rounded bg-elevated text-muted"><UIcon name="i-lucide-play" class="size-4" /></span>
            <span v-else class="grid size-10 shrink-0 place-items-center rounded bg-elevated text-muted"><UIcon name="i-lucide-file" class="size-4" /></span>
            <span class="min-w-0"><span class="block truncate">{{ file.name }}</span><span class="block text-[11px] text-muted">{{ size(file.size) }}</span></span>
          </component>
          <UButton icon="i-lucide-x" size="xs" color="neutral" variant="ghost" square :aria-label="$t('attachments.remove', { name: file.name })" @click="model = model.filter((_, n) => n !== i)" />
        </li>
      </ul>
      <input ref="input" type="file" multiple class="hidden" :accept="imagesOnly ? ITEM_IMAGE_ACCEPT : undefined" @change="upload([...(($event.target as HTMLInputElement).files || [])])">
      <p v-if="!model.length" class="text-xs text-muted">{{ $t('attachments.dropHint') }}</p>
      <p v-if="error" class="text-xs text-error">{{ error }}</p>
    </div>
    <AttachmentViewer v-model="viewing" :project-id="projectId" @replace="(original, edited) => (model = model.map(f => (f.url === original.url ? edited : f)))" />
    <!-- With `panel`, a file dragged anywhere over the page covers the sidebar with where it will go -->
    <Teleport v-if="sidebar" :to="sidebar">
      <div v-if="dragging && !inOtherField" class="pointer-events-none absolute inset-0 z-50 grid place-items-center bg-primary/10 ring-2 ring-inset ring-primary/60">
        <span class="flex items-center gap-2 rounded-lg bg-default px-3 py-2 text-sm font-medium shadow"><UIcon name="i-lucide-paperclip" class="size-4" />{{ $t('attachments.dropToAttach') }}</span>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { formatLimit, isImageMime, isMediaMime, isVideoMime, ITEM_ATTACHMENTS_MAX, ITEM_IMAGE_ACCEPT, itemFileMaxBytes, type ItemAttachment } from '#shared/itemAttachments'

// Images, files and videos on a post or board item, or only images on a changelog entry (`imagesOnly`). Uploads go to
// POST /v1/feedback/attachments; the page saves the list with the post or item, so this only edits it.

// `panel`: the field is what its sidebar is for (a board item), so a file dropped anywhere on the page while it is open is
// attached here, the way a paste is; without it only a drop on the field itself counts.
const props = defineProps<{ projectId: string, imagesOnly?: boolean, addLabel?: string, panel?: boolean }>()
const model = defineModel<ItemAttachment[]>({ default: () => [] })
const { api } = useAgent()
const { t } = useI18n()
const input = ref<HTMLInputElement | null>(null)
const box = ref<HTMLElement | null>(null)
// With `panel`: the sidebar the drop overlay covers, and whether the file is over another field (a comment's) that takes it.
const sidebar = ref<HTMLElement | null>(null)
const inOtherField = ref(false)
const uploading = ref(0)
// Files being dragged over the panel: the count of enter events less leave events, so moving over children does not flicker.
const dragging = ref(0)
const error = ref('')
// The image or video open in the viewer.
const viewing = ref<ItemAttachment | null>(null)

const size = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

async function upload(files: File[]) {
  error.value = ''
  for (const file of files) {
    if (model.value.length >= ITEM_ATTACHMENTS_MAX) break
    if (file.size > itemFileMaxBytes(file.type || file.name)) { error.value = t('attachments.tooLarge', { name: file.name, limit: formatLimit(itemFileMaxBytes(file.type || file.name)) }); continue }
    uploading.value++
    try {
      const body = new FormData()
      body.append('file', file)
      const uploaded = await api<ItemAttachment>('/feedback/attachments', { method: 'POST', query: { project: props.projectId }, body })
      // The list is read after the upload: the v-model prop only catches up with the last file's add once the parent renders.
      model.value = [...model.value, uploaded]
    } catch (e: any) {
      error.value = e?.data?.statusMessage || e?.message || t('attachments.uploadError')
    } finally {
      uploading.value--
    }
  }
  if (input.value) input.value.value = ''
}

// An image pasted anywhere while this field is open (it is only mounted while its sidebar is) is uploaded and attached,
// the same as a picked file. Text pastes are left alone. A panel field hears pastes on the page; any other field hears them
// in its own dialog, which runs first, so the nearer field wins. Next to a panel field (the comment box on a board item,
// mounted even while collapsed) a field only takes a paste made in its own form, and the panel takes the rest.
let pasteScope: ParentNode = document
function onPaste(event: ClipboardEvent) {
  if (event.defaultPrevented) return
  if (!props.panel && pasteScope.querySelector('[data-attachments-panel]') && !box.value?.closest('form')?.contains(event.target as Node)) return
  const images = [...(event.clipboardData?.items || [])]
    .filter(item => item.kind === 'file' && isImageMime(item.type))
    .map(item => item.getAsFile())
    .filter((file): file is File => Boolean(file))
  if (!images.length) return
  event.preventDefault()
  void upload(images)
}

// Files dropped on the panel are uploaded the same way; a changelog entry takes images only, so other files are skipped there.
const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types || []).includes('Files')
function onDragEnter(event: DragEvent) {
  if (hasFiles(event)) dragging.value++
}
function onDragLeave() {
  dragging.value = Math.max(0, dragging.value - 1)
}
// On the page (`panel`), a field nearer the file has already taken the event by the time it gets here: that one wins.
function onDragOver(event: DragEvent) {
  if (!hasFiles(event)) return
  inOtherField.value = event.defaultPrevented
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}
function onDrop(event: DragEvent) {
  dragging.value = 0
  if (!hasFiles(event) || event.defaultPrevented) return
  event.preventDefault()
  const files = [...(event.dataTransfer?.files || [])].filter(file => !props.imagesOnly || isImageMime(file.type))
  void upload(files)
}

const pageDrops = { dragenter: onDragEnter, dragleave: onDragLeave, dragover: onDragOver, drop: onDrop } as Record<string, (event: any) => void>
onMounted(() => {
  if (!props.panel) pasteScope = box.value?.closest('[role="dialog"]') || document
  pasteScope.addEventListener('paste', onPaste as EventListener)
  if (!props.panel) return
  sidebar.value = box.value?.closest<HTMLElement>('[role="dialog"]') || null
  for (const [name, handler] of Object.entries(pageDrops)) document.addEventListener(name, handler)
})
onBeforeUnmount(() => {
  pasteScope.removeEventListener('paste', onPaste as EventListener)
  for (const [name, handler] of Object.entries(pageDrops)) document.removeEventListener(name, handler)
})
</script>
