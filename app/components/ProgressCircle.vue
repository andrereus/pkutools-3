<script setup lang="ts">
import type { ApexOptions } from 'apexcharts'
import VueApexCharts from 'vue3-apexcharts'

// The day's total as a ring that fills up to the target. Used as
// <LazyProgressCircle> inside <ClientOnly>: the chart library then loads with the
// first ring and stays out of the server build.
const props = defineProps<{
  label: string
  total: number
  target: number
  palette: { primary: string; strong: string }
}>()

const { formatNumber } = useNumberFormat()

const percent = computed(() => Math.round((props.total * 100) / props.target))

// Follows the class on <html>, so the ring changes with the theme
const root = document.documentElement
const isDark = ref(root.classList.contains('dark'))
const themeObserver = new MutationObserver(() => {
  isDark.value = root.classList.contains('dark')
})

// Smaller on phones, so two rings and their captions fit side by side. The chart
// takes its size in pixels, matching the box the diary reserves for it.
const wideScreen = window.matchMedia('(min-width: 640px)')
const currentSize = () => (wideScreen.matches ? 92 : 88)
const size = ref(currentSize())
const updateSize = () => {
  size.value = currentSize()
}

onMounted(() => {
  themeObserver.observe(root, { attributes: true, attributeFilter: ['class'] })
  wideScreen.addEventListener('change', updateSize)
})
onUnmounted(() => {
  themeObserver.disconnect()
  wideScreen.removeEventListener('change', updateSize)
})

// Up to the target the ring fills in the accent color. Past it, the full ring is
// the track, and the overage continues on top in a darker shade.
const series = computed(() => [
  percent.value > 100 ? Math.min(percent.value - 100, 100) : percent.value
])

const options = computed((): ApexOptions => {
  const { primary, strong } = props.palette
  const dark = isDark.value
  const over = percent.value > 100
  return {
    chart: {
      type: 'radialBar',
      background: 'transparent',
      offsetY: 0
    },
    plotOptions: {
      radialBar: {
        // Keeps the band thick on a ring this small
        hollow: { size: '46%' },
        track: { background: over ? primary : dark ? '#374151' : '#e5e7eb' },
        dataLabels: {
          // Only the total is in the center: the caption next to the ring names
          // the metric, and the ring itself shows the share of the target
          name: { show: false },
          value: {
            offsetY: 5,
            fontSize: '14px',
            fontWeight: 600,
            color: dark ? '#f3f4f6' : '#111827',
            formatter: () => formatNumber(props.total)
          }
        }
      }
    },
    labels: [props.label],
    colors: [over ? strong : primary],
    // Match the progress bars: neither a gradient nor the default 85% opacity.
    fill: { type: 'solid', opacity: 1 },
    stroke: { lineCap: 'round' },
    theme: { mode: dark ? 'dark' : 'light' }
  }
})
</script>

<template>
  <!-- The key draws a new chart for new values: options are merged into an existing
       one, which would keep what is left out -->
  <VueApexCharts
    :key="`${total}-${target}-${size}-${isDark}-${palette.primary}`"
    type="radialBar"
    :width="size"
    :height="size"
    :options="options"
    :series="series"
    class="h-full w-full"
  />
</template>
