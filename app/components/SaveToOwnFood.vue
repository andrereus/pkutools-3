<script setup lang="ts">
// The "also save to Own Food" option, shared by the Phe calculator, the barcode
// scanner and both AI modes.
const model = defineModel<boolean>()
</script>

<template>
  <div class="mb-6">
    <div class="flex items-start">
      <div class="flex h-6 items-center">
        <input
          id="save-own-food"
          v-model="model"
          name="save-own-food"
          type="checkbox"
          class="h-4 w-4 rounded border-gray-300 text-sky-600 focus:ring-sky-600 dark:border-gray-600 dark:bg-gray-800"
        />
      </div>
      <div class="ml-3 text-sm leading-6">
        <label for="save-own-food" class="font-medium text-gray-900 dark:text-gray-300">
          {{ $t('phe-calculator.save-to-own-food') }}
        </label>
      </div>
    </div>
  </div>
</template>
