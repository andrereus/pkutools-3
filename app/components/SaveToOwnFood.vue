<script setup lang="ts">
// The "also save to Own Food" option, shared by the Phe calculator, the barcode
// scanner and both AI modes. The note belongs to the own food, not to the diary
// entry the tool writes anyway.

defineProps({
  // False where the note is filled for the user — an AI estimate writes the
  // model's explanation. It stays editable in Own Food.
  showNote: { type: Boolean, default: true }
})

const model = defineModel<boolean>()
const note = defineModel<string | null>('note')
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

    <div v-if="model && showNote" class="mt-3">
      <label
        for="own-food-note"
        class="block text-sm font-medium leading-6 text-gray-900 dark:text-gray-300"
        >{{ $t('diary.note') }}</label
      >
      <div class="mt-1">
        <textarea
          id="own-food-note"
          v-model="note"
          v-auto-grow
          name="own-food-note"
          rows="1"
          :placeholder="$t('diary.note-placeholder')"
          class="block w-full rounded-lg border-0 bg-white py-1.5 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 sm:text-sm sm:leading-6 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
        />
      </div>
    </div>
  </div>
</template>
