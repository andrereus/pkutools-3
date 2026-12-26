<script setup lang="ts">
import type ModalDialog from './ModalDialog.vue'
import type { NewDiaryFoodItem } from '../composables/useApi'
import type { DiaryEntry } from '../stores/index'

// Adds or edits one diary entry, in the diary and in the Diet Report. Where the
// entry is stored is up to the page.
const props = defineProps<{
  // Stores the entry. The dialog closes when it resolves and stays open when it
  // rejects, so the input is kept. `isShown` turns false once the user has closed
  // the dialog in the meantime.
  save: (entry: NewDiaryFoodItem, isShown: () => boolean) => Promise<void>
}>()
const emit = defineEmits<{ delete: [] }>()

const { formatNumber } = useNumberFormat()
const {
  item,
  isEditing,
  isBlank,
  showReferences,
  phe,
  kcal,
  entryNutrientRows,
  loggedTime,
  canRefreshEmoji,
  isRefreshingEmoji,
  refreshEmoji,
  edit,
  add,
  reset,
  entryToSave
} = useDiaryEntryForm()

const dialog = ref<InstanceType<typeof ModalDialog> | null>(null)
const isSaving = ref(false)

const close = () => {
  dialog.value?.closeDialog()
  reset()
}

const submit = async () => {
  const entry = entryToSave()
  if (!entry) return
  const current = item.value
  const isShown = () => item.value === current

  isSaving.value = true
  try {
    await props.save(entry, isShown)
    if (isShown()) close()
  } catch (error) {
    // useApi has shown the error
    console.error('Save error:', error)
  } finally {
    isSaving.value = false
  }
}

// Closes first, so the entry disappears right away
const remove = () => {
  if (!isEditing.value) return
  close()
  emit('delete')
}

defineExpose({
  edit: (entry: DiaryEntry) => {
    edit(entry)
    dialog.value?.openDialog()
  },
  // Without an entry to copy, the form starts empty
  add: (entry?: DiaryEntry) => {
    add(entry)
    dialog.value?.openDialog()
  }
})
</script>

<template>
  <ModalDialog
    ref="dialog"
    :title="isEditing ? $t('common.edit') : $t('common.add')"
    :meta="loggedTime"
    :emoji="isEditing ? item.emoji || '🍽' : ''"
    :emoji-refreshable="canRefreshEmoji"
    :emoji-refreshing="isRefreshingEmoji"
    :loading="isSaving"
    :buttons="[
      { label: $t('common.save'), type: 'submit', visible: true },
      { label: $t('common.delete'), type: 'delete', visible: isEditing },
      { label: $t('common.cancel'), type: 'close', visible: true }
    ]"
    @refresh-emoji="refreshEmoji"
    @submit="submit"
    @delete="remove"
    @close="close"
  >
    <NoteInput v-model="item.note">
      <TextInput v-model="item.name" id-name="food" :label="$t('common.food-name')" />
    </NoteInput>
    <!-- Disclosure: reveals the per-100g reference inputs. In an empty form they
         are what is filled in, so they show directly. -->
    <button
      v-if="!isBlank"
      type="button"
      class="mt-1 mb-3 flex w-full cursor-pointer items-center justify-between text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
      :aria-expanded="showReferences"
      @click="showReferences = !showReferences"
    >
      {{ $t('common.edit-per-100g') }}
      <LucideChevronDown
        class="h-4 w-4 transition-transform"
        :class="showReferences ? 'rotate-180' : ''"
      />
    </button>
    <!-- The prefix keeps the field ids apart from those of the day dialog, which
         is open underneath in the Diet Report -->
    <FoodReferenceInputs
      v-if="isBlank || showReferences"
      v-model:phe="item.pheReference"
      v-model:kcal="item.kcalReference"
      v-model:nutrients="item.nutrients"
      v-model:factor="item.factor"
      id-prefix="log-"
      :expand-nutrients="!isBlank"
    />
    <NumberInput
      v-model.number="item.weight"
      id-name="weight"
      :label="$t('common.consumed-weight')"
    />
    <div class="flex gap-4 mt-4">
      <span class="flex-1 ml-1">= {{ phe }} mg Phe</span>
      <span class="flex-1 ml-1">
        <template v-if="kcal !== null">= {{ kcal }} kcal</template>
      </span>
    </div>

    <!-- Nutrient breakdown for the entered weight, when the food was saved
         with one. Only the nutrients the entry actually carries are listed. -->
    <div
      v-if="entryNutrientRows.length > 0"
      class="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-400"
    >
      <div v-for="row in entryNutrientRows" :key="row.key" class="flex justify-between">
        <span>{{ row.label }}</span>
        <span>{{ formatNumber(row.value) }} g</span>
      </div>
    </div>
  </ModalDialog>
</template>
