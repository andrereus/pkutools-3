<script setup lang="ts">
// A slim bar with the target in the middle and a dot for the value. A single
// target sits halfway along a scale from 0 to twice the target. A range fills
// the middle third, with one range width of room on either side. The dot stops
// at the end when the value lies beyond the scale. Drawn in the accent color,
// like the target in the charts.
const props = defineProps<{
  value: number
  min?: number | null
  max?: number | null
}>()

const scale = computed(() => {
  const { min, max } = props
  if (min != null && max != null && max > min) {
    const width = max - min
    return { start: min - width, end: max + width, band: true, ticks: [100 / 3, 200 / 3] }
  }
  const target = max ?? min
  if (target == null || target <= 0) return null
  return { start: 0, end: target * 2, band: false, ticks: [50] }
})

const dotLeft = computed(() => {
  if (!scale.value) return 0
  const { start, end } = scale.value
  const share = (props.value - start) / (end - start)
  return Math.min(Math.max(share, 0), 1) * 100
})
</script>

<template>
  <div
    v-if="scale"
    class="relative mt-3 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700"
    aria-hidden="true"
  >
    <div v-if="scale.band" class="absolute inset-y-0 left-1/3 w-1/3 bg-sky-500/30" />
    <div
      v-for="tick in scale.ticks"
      :key="tick"
      class="absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500"
      :style="{ left: `${tick}%` }"
    />
    <div
      class="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500 ring-2 ring-white dark:ring-gray-900"
      :style="{ left: `${dotLeft}%` }"
    />
  </div>
</template>
