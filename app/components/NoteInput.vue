<script setup lang="ts">
// The note of a food, shared by the tools and the food dialogs.
const model = defineModel<string | null>()
</script>

<template>
  <div>
    <label
      for="note"
      class="block text-sm font-medium leading-6 text-gray-900 dark:text-gray-300"
      >{{ $t('diary.note') }}</label
    >
    <div class="mt-1 mb-3">
      <textarea
        id="note"
        v-model="model"
        v-auto-grow
        name="note"
        rows="1"
        :placeholder="$t('common.optional')"
        class="block w-full rounded-lg border-0 bg-white py-1.5 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 sm:text-sm sm:leading-6 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
      />
    </div>
  </div>
</template>
