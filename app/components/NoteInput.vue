<script setup lang="ts">
// The optional note of a food or a blood value, shared by the tools and the
// dialogs. It is behind a button next to the first field, the food's name or the
// reading's date, which goes in the slot. Both the field and the button have a
// bottom margin of mb-3, which keeps the two level.
defineProps({
  // False where no note can be saved, which leaves only the name.
  showNote: { type: Boolean, default: true }
})
const model = defineModel<string | null>()

const isOpen = ref(false)
const textarea = ref<HTMLTextAreaElement | null>(null)

// A note with text always shows, and emptying it doesn't close the field.
watch(
  model,
  (note) => {
    if (note) isOpen.value = true
  },
  { immediate: true }
)

// Opens the field to type in. Only an empty one closes again.
const toggle = async () => {
  isOpen.value = !isOpen.value || !!model.value
  await nextTick()
  textarea.value?.focus()
}
</script>

<template>
  <!-- flow-root keeps the bottom margin the same, whether the field is open or not -->
  <div class="flow-root">
    <div class="flex items-end gap-3">
      <div class="min-w-0 flex-1">
        <slot />
      </div>
      <button
        v-if="showNote"
        type="button"
        class="mb-3 flex h-9 shrink-0 cursor-pointer items-center rounded-lg bg-black/5 px-3 text-gray-700 hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:cursor-default dark:bg-white/15 dark:text-gray-300 dark:hover:bg-white/10"
        :aria-label="$t('diary.note')"
        :title="$t('diary.note')"
        :aria-expanded="isOpen"
        @click="toggle"
      >
        <LucideStickyNote class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
    <template v-if="showNote && isOpen">
      <label
        for="note"
        class="block text-sm font-medium leading-6 text-gray-900 dark:text-gray-300"
        >{{ $t('diary.note') }}</label
      >
      <div class="mt-1 mb-3">
        <textarea
          id="note"
          ref="textarea"
          v-model="model"
          v-auto-grow
          name="note"
          rows="1"
          :placeholder="$t('common.optional')"
          class="block w-full rounded-lg border-0 bg-white py-1.5 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 sm:text-sm sm:leading-6 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
        />
      </div>
    </template>
  </div>
</template>
