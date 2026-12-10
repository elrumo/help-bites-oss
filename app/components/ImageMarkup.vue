<template>
  <!-- Draws on an image with the pointer or a finger: a pen, arrows, boxes and text (a canvas: no library needed), and hands back a PNG. -->
  <div class="space-y-3">
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex gap-1 rounded-md bg-stone-900 p-0.5" role="radiogroup" :aria-label="$t('attachments.markup.tool')">
        <UButton v-for="option in TOOLS" :key="option.value" :icon="option.icon" size="xs" :color="tool === option.value ? 'primary' : 'neutral'" :variant="tool === option.value ? 'solid' : 'ghost'" role="radio" :aria-checked="tool === option.value" :aria-label="$t(option.label)" @click="tool = option.value" />
      </div>
      <button v-for="c in COLORS" :key="c" type="button" class="size-6 rounded-full border-2" :class="color === c ? 'border-white' : 'border-transparent'" :style="{ background: c }" :aria-label="c" @click="color = c" />
      <input v-model.number="width" type="range" min="2" max="24" class="w-24" :aria-label="$t('attachments.markup.size')">
      <UInput v-if="tool === 'text'" v-model="words" size="xs" class="w-48" :maxlength="200" :placeholder="$t('attachments.markup.textPlaceholder')" :aria-label="$t('attachments.markup.text')" />
      <UButton icon="i-lucide-undo-2" size="xs" color="neutral" variant="soft" :disabled="!marks.length" :label="$t('attachments.markup.undo')" @click="undo" />
      <span class="flex-1" />
      <UButton size="xs" color="neutral" variant="ghost" :label="$t('attachments.markup.cancel')" @click="emit('cancel')" />
      <UButton size="xs" icon="i-lucide-save" :loading="saving" :disabled="!marks.length" :label="$t('attachments.markup.save')" @click="save" />
    </div>
    <p v-if="error" class="text-xs text-error">{{ error }}</p>
    <canvas v-show="ready" ref="canvas" class="mx-auto block max-h-[70vh] w-auto max-w-full touch-none rounded" :class="tool === 'text' ? 'cursor-text' : 'cursor-crosshair'" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" />
    <p v-if="!ready && !error" class="text-center text-xs text-stone-300">{{ $t('attachments.markup.loading') }}</p>
  </div>
</template>

<script setup lang="ts">
// The picture is fetched as bytes (the storage allows any origin to read) so the canvas can be exported; the marks
// are kept as points, so Undo redraws without them. Saving gives the page a PNG to upload.
const props = defineProps<{ src: string }>()
const emit = defineEmits<{ cancel: [], save: [blob: Blob] }>()
const { t } = useI18n()

type Tool = 'pen' | 'arrow' | 'box' | 'text'
const TOOLS: { value: Tool, icon: string, label: string }[] = [
  { value: 'pen', icon: 'i-lucide-pen-line', label: 'attachments.markup.pen' },
  { value: 'arrow', icon: 'i-lucide-move-up-right', label: 'attachments.markup.arrow' },
  { value: 'box', icon: 'i-lucide-square', label: 'attachments.markup.box' },
  { value: 'text', icon: 'i-lucide-type', label: 'attachments.markup.text' }
]
const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ffffff', '#000000']
// A pen stroke is every point; an arrow or a box its two corners; text its corner and words.
type Mark = { tool: Tool, color: string, width: number, points: [number, number][], text?: string }

const canvas = ref<HTMLCanvasElement | null>(null)
const tool = ref<Tool>('pen')
const color = ref(COLORS[0]!)
const width = ref(6)
const words = ref('')
const marks = ref<Mark[]>([])
const ready = ref(false)
const saving = ref(false)
const error = ref('')
let picture: ImageBitmap | null = null
let drawing: Mark | null = null

onMounted(async () => {
  try {
    const response = await fetch(props.src, { mode: 'cors' })
    if (!response.ok) throw new Error(String(response.status))
    picture = await createImageBitmap(await response.blob())
    const el = canvas.value!
    el.width = picture.width
    el.height = picture.height
    ready.value = true
    draw()
  } catch {
    error.value = t('attachments.markup.unreadable')
  }
})

// A mark's width is in screen pixels, so it is scaled to the picture's own size.
const scale = () => (canvas.value ? canvas.value.width / canvas.value.getBoundingClientRect().width : 1)

function paint(ctx: CanvasRenderingContext2D, mark: Mark) {
  ctx.strokeStyle = mark.color
  ctx.fillStyle = mark.color
  ctx.lineWidth = mark.width
  const [first, ...rest] = mark.points
  if (!first) return
  const last = rest.at(-1) || first
  if (mark.tool === 'text') {
    ctx.font = `600 ${mark.width * 4}px system-ui, sans-serif`
    ctx.textBaseline = 'top'
    // A thin outline in the opposite shade keeps the words readable on any picture.
    ctx.lineWidth = Math.max(2, mark.width / 2)
    ctx.strokeStyle = mark.color === '#000000' ? '#ffffff' : '#000000'
    ctx.strokeText(mark.text || '', first[0], first[1])
    ctx.fillText(mark.text || '', first[0], first[1])
    return
  }
  if (mark.tool === 'box') {
    ctx.strokeRect(first[0], first[1], last[0] - first[0], last[1] - first[1])
    return
  }
  if (!rest.length) { ctx.beginPath(); ctx.arc(first[0], first[1], mark.width / 2, 0, Math.PI * 2); ctx.fill(); return }
  ctx.beginPath()
  ctx.moveTo(first[0], first[1])
  for (const [x, y] of mark.tool === 'arrow' ? [last] : rest) ctx.lineTo(x, y)
  ctx.stroke()
  if (mark.tool === 'arrow') {
    // The head: two strokes back from the tip, as long as the line is thick (and never longer than the line).
    const angle = Math.atan2(last[1] - first[1], last[0] - first[0])
    const length = Math.min(mark.width * 4, Math.hypot(last[0] - first[0], last[1] - first[1]))
    ctx.beginPath()
    for (const side of [-1, 1]) {
      ctx.moveTo(last[0], last[1])
      ctx.lineTo(last[0] - length * Math.cos(angle + side * Math.PI / 6), last[1] - length * Math.sin(angle + side * Math.PI / 6))
    }
    ctx.stroke()
  }
}

function draw() {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx || !picture) return
  ctx.drawImage(picture, 0, 0)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const mark of [...marks.value, ...(drawing ? [drawing] : [])]) paint(ctx, mark)
}

function point(event: PointerEvent): [number, number] {
  const box = canvas.value!.getBoundingClientRect()
  return [(event.clientX - box.left) * scale(), (event.clientY - box.top) * scale()]
}
function down(event: PointerEvent) {
  if (tool.value === 'text') {
    // Text goes where the picture is clicked, with the words typed in the toolbar.
    const text = words.value.trim()
    if (text) marks.value = [...marks.value, { tool: 'text', color: color.value, width: width.value * scale(), points: [point(event)], text }]
    draw()
    return
  }
  canvas.value?.setPointerCapture(event.pointerId)
  drawing = { tool: tool.value, color: color.value, width: width.value * scale(), points: [point(event)] }
  draw()
}
function move(event: PointerEvent) {
  if (!drawing) return
  if (drawing.tool === 'pen') drawing.points.push(point(event))
  else drawing.points = [drawing.points[0]!, point(event)]
  draw()
}
function up() {
  if (!drawing) return
  marks.value = [...marks.value, drawing]
  drawing = null
  draw()
}
function undo() {
  marks.value = marks.value.slice(0, -1)
  draw()
}
function save() {
  saving.value = true
  canvas.value?.toBlob((blob) => {
    saving.value = false
    if (blob) emit('save', blob)
    else error.value = t('attachments.markup.unreadable')
  }, 'image/png')
}
</script>
