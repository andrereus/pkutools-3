import { useStore, type DiaryEntry } from '../stores/index'
import type { NewDiaryFoodItem } from './useApi'
import type { EditedDiaryEntry } from '../types/form'
import {
  diaryProvenanceAfterEdit,
  emptyPheField,
  enteredNutrients,
  nutrientRows,
  parseReference,
  pheContradictsConversion,
  scaleToWeight
} from '../utils/nutrition'
import { hasMaterialFoodChange, type MaterialFoodValues } from '#shared/utils/material-food'

const emptyItem: EditedDiaryEntry = {
  name: '',
  emoji: null,
  icon: null,
  pheReference: null,
  kcalReference: null,
  weight: null,
  phe: null,
  kcal: null,
  note: null,
  nutrients: null,
  factor: null,
  source: null,
  sourceId: null,
  addedFrom: null
}

// The values that describe the food itself. Weight, notes and presentation
// fields are deliberately outside this shape.
const materialValues = (item: EditedDiaryEntry): MaterialFoodValues => ({
  name: item.name,
  phe: parseReference(item.pheReference),
  kcal: parseReference(item.kcalReference),
  nutrients: item.nutrients,
  factor: item.factor
})

/**
 * The form of DiaryEntryDialog: one diary entry while it is added or edited, the
 * amounts calculated from it, its emoji, and the entry as it is saved.
 */
export const useDiaryEntryForm = () => {
  const store = useStore()
  const { t, locale } = useI18n()
  const notifications = useNotifications()
  const { isPremium } = useLicense()
  const { fetchEmojiForFood } = useFoodEmoji()

  // Every opened entry is a new object, so work that finishes later can tell
  // whether the form still holds the entry it started with.
  const item = ref<EditedDiaryEntry>({ ...emptyItem })
  // False while an entry is added, whether it starts empty or as a copy
  const isEditing = ref(false)
  // True for an entry that starts empty: its values per 100 g are the form, so
  // they show without a disclosure.
  const isBlank = ref(false)
  const showReferences = ref(false)
  // The food as it was opened, which later edits are measured against
  const openedValues = ref<MaterialFoodValues | null>(null)

  // The name the current emoji was generated for
  const emojiBasisName = ref('')
  const hasRerolledEmoji = ref(false)
  const isRefreshingEmoji = ref(false)

  const load = (entry: EditedDiaryEntry) => {
    item.value = JSON.parse(JSON.stringify(entry))
    openedValues.value = materialValues(item.value)
    isBlank.value = false
    // A Phe that doesn't match its conversion is shown right away
    showReferences.value = pheContradictsConversion(
      item.value.pheReference,
      item.value.nutrients?.protein,
      item.value.factor
    )
    emojiBasisName.value = item.value.name?.trim() || ''
    hasRerolledEmoji.value = false
    isRefreshingEmoji.value = false
  }

  /** Opens a logged entry to change it. */
  const edit = (entry: DiaryEntry) => {
    load(entry)
    isEditing.value = true
  }

  /** Starts a new entry, as a copy of a logged one or empty. */
  const add = (entry?: DiaryEntry) => {
    load(entry ?? { ...emptyItem, source: 'manual' })
    isEditing.value = false
    if (!entry) {
      isBlank.value = true
      openedValues.value = null
    }
  }

  const reset = () => {
    item.value = { ...emptyItem }
    openedValues.value = null
    isEditing.value = false
    isRefreshingEmoji.value = false
  }

  // The result of an entry stored without a reference (the earliest entries
  // stored only the result). A reference cleared in the dialog leaves no result:
  // the one stored with it belongs to the cleared value.
  const storedResult = (key: 'phe' | 'kcal') =>
    openedValues.value?.[key] == null ? item.value[key] : null

  // Without a reference there is nothing to calculate from, so a stored result
  // stays authoritative. A reference of 0 is a reference: spirits and oils really
  // do contain no Phe, and treating that as "missing" would keep the previous
  // total against the new 0.
  const phe = computed(() => {
    const reference = parseReference(item.value.pheReference)
    if (reference === null) return Math.round(Number(storedResult('phe'))) || 0
    return scaleToWeight(reference, Number(item.value.weight))
  })

  // The same for kcal, except that an entry may have no kcal at all.
  const kcal = computed(() => {
    const reference = parseReference(item.value.kcalReference)
    if (reference === null) {
      const stored = parseReference(storedResult('kcal'))
      return stored === null ? null : Math.round(stored)
    }
    return scaleToWeight(reference, Number(item.value.weight))
  })

  const entryNutrientRows = computed(() =>
    nutrientRows(item.value.nutrients, Number(item.value.weight), t)
  )

  // When the opened entry was logged. Entries from older app versions have no
  // time.
  const loggedTime = computed(() => {
    if (!isEditing.value || !item.value.createdAt) return ''
    return new Date(item.value.createdAt).toLocaleTimeString(locale.value, {
      hour: 'numeric',
      minute: '2-digit'
    })
  })

  // An emoji can be generated for an entry that has none and replaced once the
  // name is edited away from the one it was generated for. Premium users can also
  // replace one that fits the name, once per opened dialog.
  const canRefreshEmoji = computed(() => {
    const name = item.value.name?.trim()
    if (!isEditing.value || !name) return false
    return (
      !item.value.emoji ||
      name !== emojiBasisName.value ||
      (isPremium.value && !hasRerolledEmoji.value)
    )
  })

  const refreshEmoji = async () => {
    if (!canRefreshEmoji.value) return
    const current = item.value
    const name = current.name.trim()
    // The same name with an emoji asks for a different one for the same food
    const isReroll = !!current.emoji && name === emojiBasisName.value
    const previousEmoji = isReroll ? current.emoji : null

    isRefreshingEmoji.value = true
    try {
      const emoji = await fetchEmojiForFood(name, previousEmoji)
      // The dialog has closed, or shows another food
      if (item.value !== current) return
      if (emoji && emoji !== previousEmoji) {
        current.emoji = emoji
        current.icon = null
        emojiBasisName.value = name
        if (isReroll) hasRerolledEmoji.value = true
      } else {
        // A reroll that came back with the same emoji isn't spent, so the retry
        // this message offers is actually available.
        notifications.error(t('errors.emoji-update-failed'))
      }
    } finally {
      if (item.value === current) isRefreshingEmoji.value = false
    }
  }

  /**
   * The entry as it is saved, or null when it can't be saved yet, which is
   * reported to the user.
   */
  const entryToSave = (): NewDiaryFoodItem | null => {
    if (!store.user || store.settings.healthDataConsent !== true) {
      notifications.error(t('health-consent.no-consent'))
      return null
    }

    const values = materialValues(item.value)
    const pheReference = parseReference(item.value.pheReference)

    // Without a reference the stored result counts, as in `phe`
    const emptyField = emptyPheField(
      pheReference ?? storedResult('phe'),
      item.value.nutrients?.protein,
      item.value.factor
    )
    if (emptyField) {
      notifications.error(
        t('errors.validation.required', { field: t(`common.${emptyField}-per-100g`) })
      )
      return null
    }

    const isMaterialChange =
      openedValues.value !== null && hasMaterialFoodChange(openedValues.value, values)

    return {
      name: item.value.name,
      emoji: item.value.emoji || null,
      icon: item.value.icon || null,
      pheReference,
      kcalReference: parseReference(item.value.kcalReference),
      weight: Number(item.value.weight),
      phe: phe.value,
      kcal: kcal.value,
      note: item.value.note?.trim() || null,
      nutrients: enteredNutrients(item.value.nutrients),
      // Where the values came from stays; only the edit flag can be added
      ...diaryProvenanceAfterEdit(item.value, isMaterialChange)
    }
  }

  return {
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
  }
}
