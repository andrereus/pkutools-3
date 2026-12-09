<script setup lang="ts">
import {
  LucideSearch,
  LucideArrowRight,
  LucideScanBarcode,
  LucideSparkles,
  LucideCalculator
} from '@lucide/vue'

// A search box that opens Food Search, with the other Phe tools below it
const localePath = useLocalePath()
const inputId = useId()
const searchText = ref('')

// The typed text opens Food Search already searched
const submitSearch = () => {
  const text = searchText.value.trim()
  navigateTo(
    text ? `${localePath('food-search')}?q=${encodeURIComponent(text)}` : localePath('food-search')
  )
}

// The typed text carries over as the AI Calculator's description
const aiCalculatorPath = computed(() => {
  const text = searchText.value.trim()
  return text
    ? `${localePath('ai-calculator')}?text=${encodeURIComponent(text)}`
    : localePath('ai-calculator')
})
</script>

<template>
  <div>
    <form role="search" @submit.prevent="submitSearch">
      <label :for="inputId" class="sr-only">{{ $t('food-search.search') }}</label>
      <div class="relative">
        <div class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4">
          <LucideSearch class="h-5 w-5 text-gray-400" aria-hidden="true" />
        </div>
        <input
          :id="inputId"
          v-model="searchText"
          type="search"
          name="q"
          autocomplete="off"
          enterkeyhint="search"
          :placeholder="$t('food-search.search')"
          class="block w-full rounded-full border-0 bg-white py-3 pl-12 pr-14 text-base text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
        />
        <button
          type="submit"
          :aria-label="$t('app.search')"
          :title="$t('app.search')"
          class="absolute inset-y-0 right-1.5 my-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/5 dark:bg-white/15 text-gray-700 dark:text-gray-300 hover:bg-black/10 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400"
        >
          <LucideArrowRight class="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </form>
    <!-- The other Phe tools, with the same names as the app's tool row -->
    <div class="mt-4 flex flex-wrap justify-center gap-2">
      <ActionChip :to="$localePath('barcode-scanner')">
        <LucideScanBarcode class="h-4 w-4" aria-hidden="true" />
        {{ $t('app.scanner') }}
      </ActionChip>
      <ActionChip :to="aiCalculatorPath">
        <LucideSparkles class="h-4 w-4" aria-hidden="true" />
        {{ $t('app.ai-calculator') }}
      </ActionChip>
      <ActionChip :to="$localePath('phe-calculator')">
        <LucideCalculator class="h-4 w-4" aria-hidden="true" />
        {{ $t('app.calculator') }}
      </ActionChip>
    </div>
  </div>
</template>
