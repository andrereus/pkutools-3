<script setup lang="ts">
import { isThisYear, parseISO } from 'date-fns'

// A compact date field: a calendar icon with the short date. The native date
// input lies invisibly on top, so a tap opens the device's own picker.
//
// It shares a row with the weight field and has the same bottom margin, which
// keeps the two level. The row takes that margin back with -mb-3: inside a flex
// row it would add to the next block's margin instead of collapsing with it.
const props = defineProps({
  idName: { type: String, required: true },
  label: { type: String, required: true }
})
const model = defineModel<string>({ required: true })

const { locale } = useI18n()

// The year only shows when it isn't the current one. A cleared date shows the
// label instead.
const shortDate = computed(() => {
  if (!model.value) return props.label
  const date = parseISO(model.value)
  return date.toLocaleDateString(locale.value, {
    day: 'numeric',
    month: 'short',
    ...(!isThisYear(date) && { year: 'numeric' })
  })
})
</script>

<template>
  <div class="relative mb-3 shrink-0">
    <!-- Chromium on the desktop only opens the picker from its own calendar
         indicator, so the indicator covers the whole input -->
    <input
      :id="idName"
      v-model="model"
      type="date"
      :name="idName"
      :aria-label="label"
      class="peer absolute inset-0 z-10 h-full w-full min-w-0 cursor-pointer appearance-none opacity-0 disabled:cursor-default [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:cursor-pointer"
    />
    <span
      aria-hidden="true"
      class="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-black/5 px-3 text-sm font-medium text-gray-700 peer-hover:bg-black/10 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky-500 dark:bg-white/15 dark:text-gray-300 dark:peer-hover:bg-white/10"
    >
      <LucideCalendar class="h-4 w-4" />
      {{ shortDate }}
    </span>
  </div>
</template>
