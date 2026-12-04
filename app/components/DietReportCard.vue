<script setup lang="ts">
import { useStore, type DiaryDay, type Settings } from '../stores/index'
import { isReported } from '../utils/nutrition'

// The complete diary days in the period picked on the page. Days flagged
// incomplete and today are already left out, so they don't skew the average.
const props = defineProps<{ days: DiaryDay[] }>()

const store = useStore()
const { t } = useI18n()
const { formatNumber } = useNumberFormat()

const settings = computed(() => store.settings)

// Only days with a usable total count. A total stored as text, like "400", counts as 400.
const dayValues = (key: 'phe' | 'kcal') =>
  props.days.filter((e) => isReported(e[key])).map((e) => Number(e[key]))
const average = (vals: number[]) => Math.round(vals.reduce((s, v) => s + v, 0) / vals.length)

// Both nutrients show the average over the selected range, next to the daily
// target (maxPhe / maxKcal) when one is set.
const buildBlock = (
  key: 'phe' | 'kcal',
  label: string,
  unit: string,
  target: Settings['maxPhe'] | undefined
) => {
  const vals = dayValues(key)
  if (!vals.length) return null
  const goal = target ? Number(target) : null
  return { key, label, unit, total: vals.length, avg: average(vals), target: goal }
}

const blocks = computed(() =>
  [
    buildBlock('phe', t('common.phe'), 'mg', settings.value?.maxPhe),
    buildBlock('kcal', t('common.kcal'), 'kcal', settings.value?.maxKcal)
  ].filter((block) => block !== null)
)
</script>

<template>
  <!-- Text styled like the diary's progress card -->
  <div
    class="py-4 px-3 sm:py-6 rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
  >
    <h3
      class="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
    >
      {{ $t('diet-report.averages') }}
    </h3>

    <div v-if="blocks.length" class="grid gap-4 text-sm font-medium sm:grid-cols-2 sm:gap-6">
      <div v-for="block in blocks" :key="block.key">
        <div class="flex justify-between gap-x-2">
          <span class="text-gray-900 dark:text-gray-300">{{ block.label }}</span>
          <span class="text-gray-500 dark:text-gray-400">
            {{ block.total }} {{ $t('diet-report.days') }}
          </span>
        </div>
        <div class="flex flex-wrap justify-between gap-x-2">
          <span class="text-gray-900 dark:text-gray-300">∅ {{ block.avg }} {{ block.unit }}</span>
          <span v-if="block.target !== null" class="text-gray-500 dark:text-gray-400">
            {{ $t('diet-report.target') }} {{ formatNumber(block.target) }} {{ block.unit }}
          </span>
        </div>
        <TargetBar v-if="block.target !== null" :value="block.avg" :max="block.target" />
      </div>
    </div>
    <p v-else class="text-sm font-medium text-gray-500 dark:text-gray-400">
      {{ $t('diet-report.no-entries-period') }}
    </p>
  </div>
</template>
