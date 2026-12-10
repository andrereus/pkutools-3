<script setup lang="ts">
import { LucideScanBarcode, LucideSparkles, LucideCalculator } from '@lucide/vue'

// A search box that opens Food Search, with the other Phe tools below it
const localePath = useLocalePath()
const searchText = ref('')

// The suggestions come from the names Food Search searches, loaded once the box
// is first used
const { names: foodNames, load: loadFoodNames } = useReferenceFoodNames()

// The typed text opens Food Search already searched
const openFoodSearch = (text: string) => {
  navigateTo(
    text ? `${localePath('food-search')}?q=${encodeURIComponent(text)}` : localePath('food-search')
  )
}
</script>

<template>
  <div>
    <SearchBox
      v-model="searchText"
      :names="foodNames"
      @submit="openFoodSearch"
      @focusin="loadFoodNames"
    />
    <!-- The other Phe tools, with the same names as the app's tool row -->
    <div class="mt-4 flex flex-wrap justify-center gap-2">
      <ActionChip :to="$localePath('barcode-scanner')">
        <LucideScanBarcode class="h-4 w-4" aria-hidden="true" />
        {{ $t('app.scanner') }}
      </ActionChip>
      <ActionChip :to="$localePath('ai-calculator')">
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
