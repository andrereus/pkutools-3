<script setup lang="ts">
import { useStore, type DiaryDay, type Settings } from '../stores/index'
import { isReported } from '../utils/nutrition'

// The complete diary days in the period picked on the page. Days flagged
// incomplete and today are already left out, so they don't skew the average.
const props = defineProps<{ days: DiaryDay[] }>()

const store = useStore()
const { t } = useI18n()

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
    buildBlock('kcal', t('common.kcal'), t('common.kcal'), settings.value?.maxKcal)
  ].filter((block) => block !== null)
)
</script>

<template>
  <div
    class="overflow-hidden rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
  >
    <div class="px-4 py-5 sm:p-6">
      <h3 class="mb-4 text-sm font-semibold text-gray-900 dark:text-white">
        {{ $t('diet-report.averages') }}
      </h3>

      <div v-if="blocks.length" class="grid gap-6 sm:grid-cols-2">
        <div v-for="block in blocks" :key="block.key">
          <div class="flex items-center justify-between mb-1">
            <span class="text-sm font-medium text-gray-900 dark:text-white">{{ block.label }}</span>
            <span class="text-xs text-gray-500 dark:text-gray-400">
              {{ block.total }} {{ $t('diet-report.days') }}
            </span>
          </div>

          <div class="flex items-baseline gap-2">
            <span class="text-xl font-semibold text-gray-900 dark:text-white"
              >∅ {{ block.avg }}</span
            >
            <span class="text-xs text-gray-500 dark:text-gray-400">{{ block.unit }}</span>
          </div>

          <template v-if="block.target !== null">
            <TargetBar :value="block.avg" :max="block.target" />
            <p class="text-xs text-gray-500 dark:text-gray-400">
              {{ $t('diet-report.target') }} {{ block.target }} {{ block.unit }}
            </p>
          </template>
        </div>
      </div>
      <p v-else class="text-xs text-gray-400 dark:text-gray-500">
        {{ $t('diet-report.no-entries-period') }}
      </p>
    </div>
  </div>
</template>
