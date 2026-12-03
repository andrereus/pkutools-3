<script setup lang="ts">
import type { EditedNutrients, FieldValue } from '../types/form'
import { NUTRIENT_LABEL_KEYS } from '../utils/nutrition'
import { NUTRIENT_KEYS } from '#shared/utils/material-food'

// The optional nutrients per 100 g, shared by the Phe calculator and the food
// editors. They are collapsed behind a disclosure unless `expanded` is set.
const props = defineProps({
  // Distinguishes the field ids where two dialogs are in the DOM at once.
  idPrefix: { type: String, default: '' },
  // False where Phe is calculated from protein, which is then not optional.
  showProtein: { type: Boolean, default: true },
  // True inside another disclosure: the fields show without one of their own.
  expanded: { type: Boolean, default: false }
})

const nutrients = defineModel<EditedNutrients | null>()

const isOpen = ref(false)

const keys = computed(() => NUTRIENT_KEYS.filter((key) => props.showProtein || key !== 'protein'))

// Replaces the object instead of changing it: the editors hold the original for
// comparison, and it can belong to a stored entry.
const setNutrient = (key: (typeof NUTRIENT_KEYS)[number], value: FieldValue | undefined) => {
  nutrients.value = { ...nutrients.value, [key]: value }
}
</script>

<template>
  <div>
    <button
      v-if="!expanded"
      type="button"
      class="mt-1 mb-3 flex w-full cursor-pointer items-center justify-between text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
      :aria-expanded="isOpen"
      @click="isOpen = !isOpen"
    >
      {{ $t('common.more-nutrients') }}
      <LucideChevronDown class="h-4 w-4 transition-transform" :class="isOpen ? 'rotate-180' : ''" />
    </button>
    <!-- items-end keeps the inputs of a row aligned when one label wraps -->
    <div v-if="expanded || isOpen" class="grid grid-cols-2 items-end gap-x-4">
      <NumberInput
        v-for="key in keys"
        :key="key"
        :model-value="nutrients?.[key]"
        :id-name="`${idPrefix}nutrient-${key}`"
        :label="`${$t(NUTRIENT_LABEL_KEYS[key])} (g)`"
        @update:model-value="setNutrient(key, $event)"
      />
    </div>
  </div>
</template>
