<script setup lang="ts">
import {
  useStore,
  type DiaryDay,
  type DiaryEntry,
  type Listed,
  type Settings
} from '../stores/index'
import { format, parseISO, subDays, addDays } from 'date-fns'
import type { ApexOptions } from 'apexcharts'
// Only inside <ClientOnly>, which keeps the library out of the server build
import VueApexCharts from 'vue3-apexcharts'
import type ModalDialog from '../components/ModalDialog.vue'
import type { NewDiaryFoodItem } from '../composables/useApi'
import type { EditedDiaryEntry } from '../types/form'
import {
  LucideCalendar,
  LucideSparkles,
  LucideStickyNote,
  LucideSun,
  LucideCoffee,
  LucideHeart,
  LucideZap
} from '@lucide/vue'
import {
  scaleToWeight,
  nutrientRows,
  dayNutrientRows,
  isReported,
  parseReference,
  pheContradictsConversion,
  diaryProvenanceAfterEdit,
  diaryEntryForServer,
  emptyPheField,
  enteredNutrients
} from '../utils/nutrition'
import { hasMaterialFoodChange, type MaterialFoodValues } from '#shared/utils/material-food'
import { dayFromQuery } from '../utils/diary-day'

// A food from the recent days, ranked by how often and how recently it was logged.
type RecentFood = DiaryEntry & { score: number }

const store = useStore()
const { accentColor, accentPalette } = useAccentColor()
const { t, locale } = useI18n()
const { formatNumber } = useNumberFormat()
const dialog2 = ref<InstanceType<typeof ModalDialog> | null>(null)
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const notifications = useNotifications()
const { isPremium, isPremiumAI } = useLicense()
const {
  addFoodItemToDiary,
  updateFoodItemInDiary,
  deleteFoodItemFromDiary,
  updateDiaryDay,
  updateGettingStarted
} = useApi()
const { ensureEmojiForLogEntry, fetchEmojiForFood } = useFoodEmoji()

// Reactive state
const editedIndex = ref(-1)
const editedKey = ref<string | null>(null)
// References are collapsed by default; the disclosure reveals the inputs
const showReferenceInputs = ref(false)
// The food name the current emoji was generated for; when the name is edited
// away from this, a refresh button offers to regenerate the emoji
const emojiBasisName = ref('')
const isRefreshingEmoji = ref(false)
// Premium users may replace an emoji they don't like once per opened dialog,
// without having to change the food name
const hasRerolledEmoji = ref(false)
// A tool that saved to another day opens the diary on that day. The URL then
// drops the day, so it doesn't stay behind once another day is shown.
const date = ref(dayFromQuery(route.query.date))
onMounted(() => {
  if (!('date' in route.query)) return
  const query = { ...route.query }
  delete query.date
  router.replace({ query })
})
const visibleItems = ref(5)
const ensuredOnboarding = ref(false)

const defaultItem: EditedDiaryEntry = {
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

const editedItem = ref<EditedDiaryEntry>({ ...defaultItem })

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)
const diaryLoading = useUserDataLoading(() => store.pheDiaryLoaded && store.settingsLoaded)
const pheDiary = computed(() => store.pheDiary)
const settings = computed(() => store.settings)

const license = computed(() => isPremium.value)

// The last column follows the Phe/Kcal toggle above the table
const tableHeaders = computed(() => [
  { key: 'food', title: t('common.food') },
  { key: 'weight', title: t('common.weight') },
  { key: shareMetric.value, title: t(`common.${shareMetric.value}`) }
])

const formTitle = computed(() => {
  return editedIndex.value === -1 ? t('common.add') : t('common.edit')
})

// Show the emoji-refresh button once the name is edited away from what the
// current emoji represents (only when there is an emoji to replace)
const showEmojiRefresh = computed(() => {
  const name = editedItem.value.name?.trim()
  return !!editedItem.value.emoji && !!name && name !== emojiBasisName.value.trim()
})

// Premium extra: one replacement per opened dialog for an emoji that fits the
// name but isn't wanted. Free users get a new emoji by editing the name.
const canRerollEmoji = computed(() => {
  const name = editedItem.value.name?.trim()
  return isPremium.value && !!editedItem.value.emoji && !!name && !hasRerolledEmoji.value
})

// The corner button generates an emoji for an entry that has none (legacy or a
// failed generation), updates it after a name change, or spends the premium
// reroll, as in Own Food
const showEmojiAction = computed(() => {
  if (editedIndex.value === -1 || !editedItem.value.name?.trim()) return false
  return !editedItem.value.emoji || showEmojiRefresh.value || canRerollEmoji.value
})

const refreshEmoji = async () => {
  const item = editedItem.value
  const name = item.name?.trim()
  if (!name) return

  // Same name plus an existing emoji means the user wants a different emoji for
  // the same food — the premium reroll. The button is hidden when that isn't
  // allowed, so this only guards against a stale click.
  const isReroll = !!editedItem.value.emoji && name === emojiBasisName.value.trim()
  if (isReroll && !canRerollEmoji.value) return
  const previousEmoji = isReroll ? editedItem.value.emoji : null

  isRefreshingEmoji.value = true
  try {
    const emoji = await fetchEmojiForFood(name, previousEmoji)
    // The dialog has closed, or shows another food
    if (editedItem.value !== item) return
    if (emoji && emoji !== previousEmoji) {
      item.emoji = emoji
      item.icon = null
      // Advance the basis so the button hides until the name is edited again;
      // on a failed fetch it stays so the user can retry
      emojiBasisName.value = name
      if (isReroll) hasRerolledEmoji.value = true
    } else {
      // Surface the failure so the user isn't left re-clicking a silent button.
      // A reroll that came back with the same emoji isn't spent, so the retry
      // this message offers is actually available.
      notifications.error(t('errors.emoji-update-failed'))
    }
  } finally {
    if (editedItem.value === item) isRefreshingEmoji.value = false
  }
}

// Time the opened entry was logged, shown in the dialog's top-right corner.
// Empty when adding a new item and for legacy entries without createdAt.
const editedItemTime = computed(() => {
  if (editedIndex.value === -1 || !editedItem.value.createdAt) return ''
  return new Date(editedItem.value.createdAt).toLocaleTimeString(locale.value, {
    hour: 'numeric',
    minute: '2-digit'
  })
})

const selectedDayLog = computed(() => {
  const entry = pheDiary.value.find((entry) => entry.date === date.value)
  return entry?.log || []
})

// Available greetings (headlines)
const greetings = [
  'diary.empty-state.greeting-1',
  'diary.empty-state.greeting-2',
  'diary.empty-state.greeting-3',
  'diary.empty-state.greeting-4',
  'diary.empty-state.greeting-5',
  'diary.empty-state.greeting-6'
]

// Available messages (text)
const messages = [
  'diary.empty-state.message-1',
  'diary.empty-state.message-2',
  'diary.empty-state.message-3',
  'diary.empty-state.message-4',
  'diary.empty-state.message-5',
  'diary.empty-state.message-6'
]

// Available icons
const icons = [LucideSun, LucideSparkles, LucideCoffee, LucideHeart, LucideZap, LucideCalendar]

// greeting-1 alone varies with the current clock time, so it is the one greeting
// that does not stay fixed for a given date
const getTimeBasedGreeting = (greetingKey: string) => {
  if (greetingKey === 'diary.empty-state.greeting-1') {
    const hour = new Date().getHours()
    if (hour >= 5 && hour < 12) {
      return 'diary.empty-state.greeting-1-morning'
    } else if (hour >= 12 && hour < 18) {
      return 'diary.empty-state.greeting-1-afternoon'
    } else {
      return 'diary.empty-state.greeting-1-evening'
    }
  }
  return greetingKey
}

// Date-derived indices stay stable for a day; equal-length arrays keep the
// three selections coupled.
const selectedGreeting = computed(() => {
  const dateHash = date.value.split('-').join('')
  const dateNum = parseInt(dateHash)

  const iconIndex = dateNum % icons.length
  const greetingIndex = (dateNum + 1000) % greetings.length
  const messageIndex = (dateNum + 2000) % messages.length

  // Each index is taken modulo its list's length, so it is always in the list.
  return {
    icon: icons[iconIndex]!,
    greeting: getTimeBasedGreeting(greetings[greetingIndex]!),
    message: messages[messageIndex]!
  }
})

const userName = computed(() => {
  return store.user?.name || store.user?.email?.split('@')[0] || null
})

const selectedDiaryEntry = computed(
  () => pheDiary.value.find((entry) => entry.date === date.value) || null
)

// The sum of the log, or the typed total of a day entered by hand in the Diet
// Report, which has no log
const dayResult = (key: 'phe' | 'kcal') =>
  selectedDayLog.value.length > 0
    ? selectedDayLog.value.reduce((sum, item) => sum + (Number(item[key]) || 0), 0)
    : Number(selectedDiaryEntry.value?.[key]) || 0

const pheResult = computed(() => dayResult('phe'))

const kcalResult = computed(() => dayResult('kcal'))

// Which value the table's last column and the share bars show, Phe or Kcal.
// Transient per visit like `viewStyle`, so the diary always opens on Phe.
const shareMetric = ref<'phe' | 'kcal'>('phe')

// Each row's share bar is measured against the metric's target, or against the
// day's total once that is higher (or no target is set), so bars never overflow.
// A segment starts where the previous rows' shares end, so the rows add up to the
// day's progress.
const shareSegments = computed(() => {
  const isPhe = shareMetric.value === 'phe'
  const target = (isPhe ? settings.value?.maxPhe : settings.value?.maxKcal) || 0
  const base = Math.max(target, isPhe ? pheResult.value : kcalResult.value)
  // Where the target sits on the row. Past it, a piece uses the darker over shade,
  // like the circles; a piece that crosses the target is split there.
  const limit = target > 0 ? (target * 100) / base : 100
  let start = 0
  return selectedDayLog.value.map((item) => {
    const value = Number(item[shareMetric.value]) || 0
    const width = value > 0 && base > 0 ? (value * 100) / base : 0
    const end = start + width
    // Both parts are measured from the limit instead of subtracted from each other:
    // a subtraction can round to a tiny negative width, which the browser rejects
    // and keeps the previous value instead.
    const under = Math.max(0, Math.min(end, limit) - start)
    const over = Math.max(0, end - Math.max(start, limit))
    const segment = { start, under, over }
    start += width
    return segment
  })
})

// Over the target, a linear progress bar fills with the accent like the circles,
// and the overage takes the right end in the darker shade. The bar then stands for
// the day's total, so the overage starts where the food bars turn dark.
const progressBar = (result: number, max: number | null | undefined) => {
  const over = !!max && result > max
  const width = over ? ((result - max) * 100) / result : (result * 100) / (max || 1)
  return { over, width }
}
const pheBar = computed(() => progressBar(pheResult.value, settings.value?.maxPhe))
const kcalBar = computed(() => progressBar(kcalResult.value, settings.value?.maxKcal))

// Progress display style. `viewStyle` is a transient per-visit override that can
// be toggled freely without changing the saved preference; while it's null the
// view follows the saved default (settings.progressStyle), which is set in
// Settings. Re-entering the diary remounts this page, so the default shows first.
const viewStyle = ref<Settings['progressStyle'] | null>(null)
const progressStyle = computed(() => viewStyle.value ?? settings.value?.progressStyle ?? 'bars')

// The totals view. Phe and kcal are the same totals as in the other views, kcal
// marked as a minimum when a food, or a day entered by hand, has none.
const totalRows = computed(() => {
  const kcalKnown =
    selectedDayLog.value.length > 0 || !selectedDiaryEntry.value
      ? selectedDayLog.value.every((item) => isReported(item.kcal))
      : isReported(selectedDiaryEntry.value.kcal)
  return [
    { key: 'phe', label: t('common.phe'), value: `${pheResult.value} mg` },
    {
      key: 'kcal',
      label: t('common.calories'),
      value: `${kcalKnown ? '' : '≥ '}${kcalResult.value} kcal`
    },
    ...dayNutrientRows(selectedDayLog.value, t)
  ]
})

const phePercent = computed(() =>
  settings.value?.maxPhe ? Math.round((pheResult.value * 100) / settings.value.maxPhe) : 0
)
const kcalPercent = computed(() =>
  settings.value?.maxKcal ? Math.round((kcalResult.value * 100) / settings.value.maxKcal) : 0
)

// Amount still left (positive) or over the limit (negative) for the circle captions
const pheRemaining = computed(() => (settings.value?.maxPhe ?? 0) - pheResult.value)
const kcalRemaining = computed(() => (settings.value?.maxKcal ?? 0) - kcalResult.value)

// Reactive dark-mode flag (kept in sync with the <html> class by an observer in
// onMounted). Reading the DOM class directly inside the options isn't reactive,
// so without this the rings wouldn't re-theme until a page refresh.
const isDark = ref(
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
)

// Radial bar options shared by both circles, themed for the current color mode.
// When over budget the track shows the full ring in the accent color (100%
// reached) and the overage continues on top in a darker shade, conveying how
// far past the limit.
const buildCircleOptions = (
  label: string,
  percent: number,
  total: number,
  size: number
): ApexOptions => {
  const dark = isDark.value
  const over = percent > 100
  const small = size < 96
  const accent = accentPalette.value.primary
  // Over-budget overage colour: a darker shade of the same accent, used in both
  // light and dark mode. The full accent ring + darker overage on top reads as
  // "over budget" consistently.
  const overColor = accentPalette.value.strong
  return {
    chart: {
      type: 'radialBar',
      background: 'transparent',
      offsetY: 0
    },
    plotOptions: {
      radialBar: {
        // Smaller hollow on phones keeps the ring band thick on the small circle.
        hollow: { size: small ? '46%' : '56%' },
        track: { background: over ? accent : dark ? '#374151' : '#e5e7eb' },
        dataLabels: {
          // Metric name comes from the caption beside the chart, so only the
          // day's total is shown in the centre (vertically centred); the ring
          // itself already shows the share of the target.
          name: { show: false },
          value: {
            offsetY: small ? 5 : 6,
            fontSize: small ? '14px' : '17px',
            fontWeight: 600,
            color: dark ? '#f3f4f6' : '#111827',
            formatter: () => formatNumber(total)
          }
        }
      }
    },
    labels: [label],
    colors: [over ? overColor : accent],
    // Match the progress bars: neither a gradient nor the default 85% opacity.
    fill: { type: 'solid', opacity: 1 },
    stroke: { lineCap: 'round' },
    theme: { mode: dark ? 'dark' : 'light' }
  }
}

// Arc length to draw: under budget shows the actual %, over budget shows just
// the overage (0–100) layered on top of the full accent-colored track.
const circleSeries = (percent: number) => (percent > 100 ? Math.min(percent - 100, 100) : percent)

const pheCircleOptions = computed(() =>
  buildCircleOptions(t('common.phe'), phePercent.value, pheResult.value, circleSize.value)
)
const kcalCircleOptions = computed(() =>
  buildCircleOptions(t('common.kcal'), kcalPercent.value, kcalResult.value, circleSize.value)
)
const pheCircleSeries = computed(() => circleSeries(phePercent.value))
const kcalCircleSeries = computed(() => circleSeries(kcalPercent.value))

// Circle diameter: smaller on phones so the two circles + their labels still fit
// side by side, larger on wider screens. ApexCharts takes a fixed pixel size, so
// we drive it from a media query rather than CSS.
const circleSize = ref(
  typeof window !== 'undefined' && !window.matchMedia('(min-width: 640px)').matches ? 88 : 92
)
let circleMq: MediaQueryList | null = null
const applyCircleSize = () => {
  if (circleMq) circleSize.value = circleMq.matches ? 92 : 88
}
let themeObserver: MutationObserver | null = null
onMounted(() => {
  circleMq = window.matchMedia('(min-width: 640px)')
  applyCircleSize()
  circleMq.addEventListener('change', applyCircleSize)

  const root = document.documentElement
  themeObserver = new MutationObserver(() => {
    isDark.value = root.classList.contains('dark')
  })
  themeObserver.observe(root, { attributes: true, attributeFilter: ['class'] })
})
onUnmounted(() => {
  if (circleMq) circleMq.removeEventListener('change', applyCircleSize)
  themeObserver?.disconnect()
})

const setProgressStyle = (style: Settings['progressStyle']) => {
  // Transient: only changes what's shown this visit, not the saved default.
  viewStyle.value = style
}

const lastAdded = computed(() => {
  // Get the food items from the last diary entries that have a log
  const lastEntries = pheDiary.value
    .filter((obj): obj is Listed<DiaryDay> & { log: DiaryEntry[] } => Array.isArray(obj.log))
    .slice(-5)
    .map((obj) => obj.log)

  // Flatten and reverse the array to prioritize the most recent items
  const flattenedLogs = ([] as DiaryEntry[]).concat(...lastEntries).reverse()

  // Use a Map to filter out duplicates and keep track of their recency-weighted score
  const itemMap = new Map<string, RecentFood>()

  flattenedLogs.forEach((item, index) => {
    const recencyWeight = flattenedLogs.length / (index + 1) // More recent items have higher weight
    const entry = itemMap.get(item.name)
    if (entry) {
      entry.score += recencyWeight
    } else {
      itemMap.set(item.name, { ...item, score: recencyWeight })
    }
  })

  // Convert the Map back to an array and sort by combined score (recency-weighted frequency)
  const sortedItems = Array.from(itemMap.values()).sort((a, b) => b.score - a.score)

  // The template pages through these, so the full ranked list is returned
  return sortedItems
})

// Methods

const showMoreItems = () => {
  visibleItems.value += 5
}

// The result of an entry stored without a reference (the earliest entries
// stored only the result). A reference cleared in the dialog leaves no result:
// the one stored with it belongs to the cleared value.
const storedResult = (key: 'phe' | 'kcal') =>
  openedMaterialValues.value?.[key] == null ? editedItem.value[key] : null

// Without a reference there is nothing to calculate from, so a stored result
// stays authoritative. A reference of 0 is a reference: spirits and oils really
// do contain no Phe, and treating that as "missing" would keep the previous
// total against the new 0.
const calculatePhe = () => {
  const reference = parseReference(editedItem.value.pheReference)
  if (reference === null) return Math.round(Number(storedResult('phe'))) || 0
  return scaleToWeight(reference, Number(editedItem.value.weight))
}

// The same for kcal, except that an entry may have no kcal at all.
const calculateKcal = () => {
  const reference = parseReference(editedItem.value.kcalReference)
  if (reference === null) {
    const stored = parseReference(storedResult('kcal'))
    return stored === null ? null : Math.round(stored)
  }
  return scaleToWeight(reference, Number(editedItem.value.weight))
}

const entryNutrientRows = computed(() =>
  nutrientRows(editedItem.value.nutrients, Number(editedItem.value.weight), t)
)

const itemContradictsConversion = (item: EditedDiaryEntry) =>
  pheContradictsConversion(item.pheReference, item.nutrients?.protein, item.factor)

// Material edits are measured against the snapshot that opened the dialog.
// Weight, notes and presentation fields are deliberately outside this shape.
const materialValues = (item: EditedDiaryEntry): MaterialFoodValues => ({
  name: item.name,
  phe: parseReference(item.pheReference),
  kcal: parseReference(item.kcalReference),
  nutrients: item.nutrients,
  factor: item.factor
})
const openedMaterialValues = ref<MaterialFoodValues | null>(null)

const editItem = (item: DiaryEntry, index: number) => {
  editedIndex.value = index
  editedItem.value = JSON.parse(JSON.stringify(item))
  openedMaterialValues.value = materialValues(editedItem.value)
  // Expand inconsistent conversions automatically.
  showReferenceInputs.value = itemContradictsConversion(editedItem.value)
  emojiBasisName.value = editedItem.value.name || ''
  hasRerolledEmoji.value = false
  dialog2.value?.openDialog()
}

const addLastAdded = (item: RecentFood) => {
  editedItem.value = JSON.parse(JSON.stringify(item))
  openedMaterialValues.value = materialValues(editedItem.value)
  // Expand inconsistent conversions automatically.
  showReferenceInputs.value = itemContradictsConversion(editedItem.value)
  emojiBasisName.value = editedItem.value.name || ''
  hasRerolledEmoji.value = false
  dialog2.value?.openDialog()
}

const deleteItem = async () => {
  if (!selectedDiaryEntry.value || editedIndex.value < 0) {
    return
  }

  // Capture values before closing (needed for API call and undo)
  const entryKey = selectedDiaryEntry.value['.key']
  const logIndex = editedIndex.value
  const entryDate = selectedDiaryEntry.value.date
  const entryIncomplete = selectedDiaryEntry.value.incomplete === true
  const deletedItem: DiaryEntry = JSON.parse(
    JSON.stringify(selectedDayLog.value[editedIndex.value])
  )
  const itemLocator = deletedItem.itemId ? { itemId: deletedItem.itemId } : { logIndex: logIndex }

  // Close dialog immediately for instant feedback
  close()

  try {
    const { deletedLogIndex } = await deleteFoodItemFromDiary({
      entryKey: entryKey,
      ...itemLocator
    })

    notifications.success(t('diary.item-deleted'), {
      undoAction: async () => {
        try {
          // The entry goes back as it was, without filling in anything, and to
          // the position the server removed it from
          await addFoodItemToDiary({
            date: entryDate,
            ...diaryEntryForServer(deletedItem),
            logIndex: deletedLogIndex ?? logIndex,
            // For a day that was deleted with its last entry
            incomplete: entryIncomplete,
            restoreKey: entryKey
          })
        } catch (error) {
          console.error('Undo error:', error)
          notifications.error(t('errors.restore-failed'))
        }
      },
      undoLabel: t('common.undo')
    })
  } catch (error) {
    console.error('Delete error:', error)
  }
}

const close = () => {
  dialog2.value?.closeDialog()
  editedItem.value = { ...defaultItem }
  openedMaterialValues.value = null
  editedIndex.value = -1
  editedKey.value = null
  showReferenceInputs.value = false
  emojiBasisName.value = ''
  isRefreshingEmoji.value = false
  hasRerolledEmoji.value = false
}

const isSaving = ref(false)

const save = async () => {
  if (!store.user || store.settings.healthDataConsent !== true) {
    notifications.error(t('health-consent.no-consent'))
    return
  }

  // Without a reference the stored result counts, as in calculatePhe
  const emptyField = emptyPheField(
    parseReference(editedItem.value.pheReference) ?? storedResult('phe'),
    editedItem.value.nutrients?.protein,
    editedItem.value.factor
  )
  if (emptyField) {
    notifications.error(
      t('errors.validation.required', { field: t(`common.${emptyField}-per-100g`) })
    )
    return
  }

  // Capture state (needed to determine if editing or adding)
  const isEditing = selectedDiaryEntry.value && editedIndex.value > -1
  const entryKey = selectedDiaryEntry.value?.['.key']
  const logIndex = editedIndex.value
  const itemLocator = editedItem.value.itemId
    ? { itemId: editedItem.value.itemId }
    : { logIndex: logIndex }
  const entryDate = date.value

  const pheReference = parseReference(editedItem.value.pheReference)
  const kcalReference = parseReference(editedItem.value.kcalReference)
  const materialChange =
    openedMaterialValues.value !== null &&
    hasMaterialFoodChange(openedMaterialValues.value, {
      name: editedItem.value.name,
      phe: pheReference,
      kcal: kcalReference,
      nutrients: editedItem.value.nutrients,
      factor: editedItem.value.factor
    })

  let newLogEntry: NewDiaryFoodItem = {
    name: editedItem.value.name,
    emoji: editedItem.value.emoji || null,
    icon: editedItem.value.icon || null,
    pheReference,
    kcalReference,
    weight: Number(editedItem.value.weight),
    phe: calculatePhe(),
    kcal: calculateKcal(),
    note:
      editedItem.value.note && editedItem.value.note.trim() !== ''
        ? editedItem.value.note.trim()
        : null,
    nutrients: enteredNutrients(editedItem.value.nutrients),
    // Original provenance and collection history survive; only the monotonic
    // edit flag changes.
    ...diaryProvenanceAfterEdit(editedItem.value, materialChange)
  }

  isSaving.value = true
  try {
    newLogEntry = await ensureEmojiForLogEntry(newLogEntry)

    if (isEditing && entryKey && logIndex > -1) {
      // Update existing item - validates server-side with Zod
      await updateFoodItemInDiary({
        entryKey: entryKey,
        ...itemLocator,
        entry: newLogEntry
      })
    } else {
      // Add new item - validates server-side with Zod
      await addFoodItemToDiary({
        date: entryDate,
        ...newLogEntry
      })
    }
    notifications.success(t('common.saved'))
    // Close only on success so the user's input is preserved when it fails
    close()
  } catch (error) {
    // Error shown by useApi composable; dialog stays open to fix the input
    console.error('Save error:', error)
  } finally {
    isSaving.value = false
  }
}

const toggleIncomplete = async () => {
  if (!selectedDiaryEntry.value) return
  const entry = selectedDiaryEntry.value
  const incomplete = !entry.incomplete
  // Flip the store entry before the request so the switch reacts instantly;
  // the RTDB echo confirms it, and an error reverts it.
  entry.incomplete = incomplete
  try {
    await updateDiaryDay({
      entryKey: entry['.key'],
      date: entry.date,
      phe: entry.phe ?? 0,
      kcal: entry.kcal ?? null,
      incomplete
    })
  } catch (error) {
    entry.incomplete = !incomplete
    console.error('Toggle incomplete error:', error)
  }
}

const prevDay = () => {
  const currentDate = parseISO(date.value)
  date.value = format(subDays(currentDate, 1), 'yyyy-MM-dd')
}

const nextDay = () => {
  const currentDate = parseISO(date.value)
  date.value = format(addDays(currentDate, 1), 'yyyy-MM-dd')
}

const isToday = computed(() => date.value === format(new Date(), 'yyyy-MM-dd'))

// The News section's release notes start loading with the page, not once the
// log has appeared, so the section is usually there with it.
const { notes: newsNotes } = useChangelogNotes()

const goToday = () => {
  date.value = format(new Date(), 'yyyy-MM-dd')
}

// The date field is empty when it is cleared, and while a typed date isn't valid
// yet. The day shown stays until there is a new one.
const pickedDate = computed({
  get: () => date.value,
  set: (value: string) => {
    if (value) date.value = value
  }
})

// Leaving the field empty brings back the day shown
const restorePickedDate = (event: FocusEvent) => {
  const input = event.target as HTMLInputElement
  if (!input.value) input.value = date.value
}

// Swiping the day's content: left for the next day, right for the previous one.
// A swipe is quick, mostly sideways and long enough to not be a tap or a scroll.
const SWIPE_MIN_DISTANCE = 60
const SWIPE_MAX_DURATION = 600
// iOS uses swipes from the screen edges for back and forward
const SWIPE_EDGE = 24
let swipeStart: { x: number; y: number; time: number } | null = null

// Sideways swipes on an element that scrolls sideways, such as the log on a
// narrow screen, scroll it instead
const scrollsSideways = (element: Element, boundary: EventTarget | null) => {
  for (let el: Element | null = element; el && el !== boundary; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) {
      return true
    }
  }
  return false
}

const onSwipeStart = (event: TouchEvent) => {
  swipeStart = null
  if (event.touches.length !== 1) return
  // Exactly one touch, checked above.
  const touch = event.touches[0]!
  // A touch always starts on an element.
  const target = event.target as Element
  if (touch.clientX < SWIPE_EDGE || touch.clientX > window.innerWidth - SWIPE_EDGE) return
  if (target.closest('input, textarea, select')) return
  if (scrollsSideways(target, event.currentTarget)) return
  swipeStart = { x: touch.clientX, y: touch.clientY, time: event.timeStamp }
}

const onSwipeEnd = (event: TouchEvent) => {
  if (!swipeStart) return
  // A touchend always carries the touch that ended.
  const touch = event.changedTouches[0]!
  const dx = touch.clientX - swipeStart.x
  const dy = touch.clientY - swipeStart.y
  const duration = event.timeStamp - swipeStart.time
  swipeStart = null
  if (duration > SWIPE_MAX_DURATION) return
  if (Math.abs(dx) < SWIPE_MIN_DISTANCE || Math.abs(dx) < 2 * Math.abs(dy)) return
  if (dx < 0) nextDay()
  else prevDay()
}

const onSwipeCancel = () => {
  swipeStart = null
}

// Which way the day moved, for the slide between days. Set before the render
// that swaps the day, so the leaving day slides the same way.
const dayDirection = ref('forward')
watch(date, (newDate, oldDate) => {
  dayDirection.value = newDate > oldDate ? 'forward' : 'back'
})

// Watchers
watch(userIsAuthenticated, (newVal) => {
  if (!newVal) {
    navigateTo(localePath('index'))
  }
})

// For legacy users: if consent was already set but onboarding flag is missing, set it
watch(
  () => [store.settings?.healthDataConsent, store.settings?.gettingStartedCompleted, store.user],
  async ([healthConsent, onboardingCompleted, user]) => {
    if (
      user &&
      healthConsent === true &&
      onboardingCompleted !== true &&
      !ensuredOnboarding.value
    ) {
      ensuredOnboarding.value = true
      try {
        await updateGettingStarted(true)
      } catch (error) {
        console.error('Update getting started error:', error)
      }
    }
  },
  { immediate: true }
)

definePageMeta({
  i18n: {
    paths: {
      en: '/diary',
      de: '/tagebuch',
      es: '/diario',
      fr: '/journal'
    }
  }
})

useSeoMeta({
  title: () => t('diary.title'),
  description: () => t('diary.description')
})

defineOgImage('Default', {
  title: () => t('diary.title') + ' - PKU Tools',
  description: () => t('diary.description')
})
</script>

<template>
  <div>
    <header>
      <PageHeader :title="$t('diary.tab-title')" class="inline-block" />
    </header>

    <!-- Placeholder in the shape of the date row, progress card and log -->
    <div v-if="diaryLoading" aria-hidden="true" class="animate-pulse">
      <div class="mb-6 h-9 rounded-lg bg-black/5 dark:bg-white/10" />
      <div
        class="mb-6 h-36 rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
      />
      <div class="space-y-3">
        <div v-for="n in 3" :key="n" class="h-12 rounded-lg bg-black/5 dark:bg-white/10" />
      </div>
    </div>

    <!-- Hidden rather than left out while loading, so the server-rendered page
         keeps the intro -->
    <div v-if="!userIsAuthenticated" v-show="!diaryLoading">
      <p class="text-gray-600 dark:text-gray-400 mb-6">{{ $t('diary.description') }}</p>
      <NuxtLink
        type="button"
        :to="$localePath('sign-in')"
        class="rounded-full bg-black/5 dark:bg-white/15 px-3 py-1.5 text-sm font-semibold text-gray-900 dark:text-gray-300 shadow-xs hover:bg-black/10 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 mr-3 mb-6"
      >
        {{ $t('sign-in.title') }}
      </NuxtLink>
    </div>

    <div v-else-if="!diaryLoading">
      <div class="flex justify-between items-center gap-4 mb-6">
        <button
          :aria-label="$t('common.previous')"
          class="p-1 rounded-full bg-black/5 dark:bg-white/15 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400"
          @click="prevDay"
        >
          <LucideChevronLeft class="h-6 w-6" aria-hidden="true" />
        </button>
        <input
          id="date"
          v-model="pickedDate"
          type="date"
          name="date"
          class="flex-1 block w-full rounded-lg border-0 bg-white py-1.5 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 sm:text-sm sm:leading-6 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
          @blur="restorePickedDate"
        />
        <button
          :disabled="isToday"
          class="rounded-lg bg-black/5 dark:bg-white/15 px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-black/10 dark:hover:bg-white/10 disabled:cursor-default disabled:opacity-40 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
          @click="goToday"
        >
          {{ $t('common.today') }}
        </button>
        <button
          :aria-label="$t('common.next')"
          class="p-1 rounded-full bg-black/5 dark:bg-white/15 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400"
          @click="nextDay"
        >
          <LucideChevronRight class="h-6 w-6" aria-hidden="true" />
        </button>
      </div>

      <!-- The day's progress and log. Swiping it left or right changes the day.
           Keyed by the date, so on every day change the old day slides out while
           the new one slides in -->
      <div
        class="relative"
        :data-day-direction="dayDirection"
        @touchstart.passive="onSwipeStart"
        @touchend.passive="onSwipeEnd"
        @touchcancel.passive="onSwipeCancel"
      >
        <Transition name="day">
          <div :key="date">
            <div
              class="relative mb-6 py-3 px-3 rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
            >
              <!-- Header: label + view toggle (circles, bars or totals) -->
              <div class="flex items-center justify-between mb-2">
                <h2
                  class="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
                >
                  {{ $t('diary.progress') }}
                </h2>
                <div class="flex items-center gap-2">
                  <div class="inline-flex rounded-lg bg-black/5 dark:bg-white/10 p-0.5">
                    <button
                      type="button"
                      :aria-label="$t('diary.progress-bars')"
                      :title="$t('diary.progress-bars')"
                      :aria-pressed="progressStyle === 'bars'"
                      class="rounded-md p-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                      :class="
                        progressStyle === 'bars'
                          ? 'bg-white dark:bg-gray-700 text-sky-600 dark:text-sky-400 shadow-sm'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                      "
                      @click="setProgressStyle('bars')"
                    >
                      <LucideAlignJustify class="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      :aria-label="$t('diary.progress-circles')"
                      :title="$t('diary.progress-circles')"
                      :aria-pressed="progressStyle === 'circles'"
                      class="rounded-md p-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                      :class="
                        progressStyle === 'circles'
                          ? 'bg-white dark:bg-gray-700 text-sky-600 dark:text-sky-400 shadow-sm'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                      "
                      @click="setProgressStyle('circles')"
                    >
                      <LucideCircleGauge class="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      :aria-label="$t('diary.progress-totals')"
                      :title="$t('diary.progress-totals')"
                      :aria-pressed="progressStyle === 'totals'"
                      class="rounded-md p-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                      :class="
                        progressStyle === 'totals'
                          ? 'bg-white dark:bg-gray-700 text-sky-600 dark:text-sky-400 shadow-sm'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                      "
                      @click="setProgressStyle('totals')"
                    >
                      <LucideSigma class="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <NuxtLink
                    :to="$localePath('settings')"
                    :aria-label="$t('settings.title')"
                    :title="$t('settings.title')"
                    class="rounded-md p-1.5 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                  >
                    <LucideSettings class="h-4 w-4" aria-hidden="true" />
                  </NuxtLink>
                </div>
              </div>

              <div v-if="progressStyle === 'circles'" class="grid grid-cols-2 gap-2">
                <div class="flex items-center gap-2 max-[400px]:gap-0 sm:justify-center sm:gap-6">
                  <template v-if="settings?.maxPhe">
                    <!-- Sized like the fallback before ApexCharts has drawn, so a new
                         day doesn't start with a lower row -->
                    <ClientOnly>
                      <VueApexCharts
                        :key="`phe-${phePercent}-${pheResult}-${circleSize}-${isDark}-${accentColor}`"
                        type="radialBar"
                        :width="circleSize"
                        :height="circleSize"
                        :options="pheCircleOptions"
                        :series="[pheCircleSeries]"
                        class="h-22 w-22 shrink-0 sm:h-23 sm:w-23"
                      />
                      <template #fallback>
                        <div class="h-22 w-22 sm:h-23 sm:w-23" />
                      </template>
                    </ClientOnly>
                    <div class="min-w-0 sm:w-24">
                      <p class="text-sm font-medium leading-tight text-gray-900 dark:text-gray-300">
                        {{ formatNumber(Math.abs(pheRemaining)) }} Phe
                      </p>
                      <p class="text-sm font-medium leading-tight text-gray-500 dark:text-gray-400">
                        {{ pheRemaining < 0 ? $t('app.over') : $t('app.left') }}
                      </p>
                    </div>
                  </template>
                  <NuxtLink
                    v-else
                    class="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                    :to="$localePath('settings')"
                    >{{ $t('diary.set-phe') }}</NuxtLink
                  >
                </div>
                <div class="flex items-center gap-2 max-[400px]:gap-0 sm:justify-center sm:gap-6">
                  <!-- Without a calorie requirement there is no ring, only the total -->
                  <ClientOnly v-if="settings?.maxKcal">
                    <VueApexCharts
                      :key="`kcal-${kcalPercent}-${kcalResult}-${circleSize}-${isDark}-${accentColor}`"
                      type="radialBar"
                      :width="circleSize"
                      :height="circleSize"
                      :options="kcalCircleOptions"
                      :series="[kcalCircleSeries]"
                      class="h-22 w-22 shrink-0 sm:h-23 sm:w-23"
                    />
                    <template #fallback>
                      <div class="h-22 w-22 sm:h-23 sm:w-23" />
                    </template>
                  </ClientOnly>
                  <div class="min-w-0 sm:w-24">
                    <template v-if="settings?.maxKcal">
                      <p class="text-sm font-medium leading-tight text-gray-900 dark:text-gray-300">
                        {{ formatNumber(Math.abs(kcalRemaining)) }} kcal
                      </p>
                      <p class="text-sm font-medium leading-tight text-gray-500 dark:text-gray-400">
                        {{ kcalRemaining < 0 ? $t('app.over') : $t('app.left') }}
                      </p>
                    </template>
                    <template v-else>
                      <p class="text-sm font-medium leading-tight text-gray-900 dark:text-gray-300">
                        {{ formatNumber(kcalResult) }} kcal
                      </p>
                      <p class="text-sm font-medium leading-tight text-gray-500 dark:text-gray-400">
                        {{ $t('app.total') }}
                      </p>
                    </template>
                  </div>
                </div>
              </div>

              <!-- Bars view: Phe and kcal stacked, side by side from sm up -->
              <div
                v-else-if="progressStyle === 'bars'"
                class="py-2 grid gap-2 sm:grid-cols-2 sm:gap-6"
              >
                <div>
                  <div class="text-sm font-medium flex justify-between">
                    <span class="text-gray-900 dark:text-gray-300"
                      >{{ formatNumber(pheResult) }} Phe {{ $t('app.total') }}</span
                    >
                    <span v-if="settings?.maxPhe" class="text-gray-500 dark:text-gray-400"
                      >{{ formatNumber(Math.abs(pheRemaining)) }} Phe
                      {{ pheRemaining < 0 ? $t('app.over') : $t('app.left') }}</span
                    >
                    <NuxtLink
                      v-if="!settings?.maxPhe"
                      class="font-medium text-sky-600 hover:underline dark:text-sky-400"
                      :to="$localePath('settings')"
                      >{{ $t('diary.set-phe') }}</NuxtLink
                    >
                  </div>
                  <div
                    class="relative w-full rounded-full overflow-hidden h-1 mt-2"
                    :class="pheBar.over ? 'bg-sky-500' : 'bg-gray-200 dark:bg-gray-700'"
                  >
                    <div
                      class="h-full rounded-full transition-[width] duration-500 ease-out"
                      :class="pheBar.over ? 'ml-auto bg-sky-700' : 'bg-sky-500'"
                      :style="{ width: `${pheBar.width}%` }"
                    />
                  </div>
                </div>
                <div>
                  <div class="text-sm font-medium flex justify-between">
                    <span class="text-gray-900 dark:text-gray-300"
                      >{{ formatNumber(kcalResult) }} kcal {{ $t('app.total') }}</span
                    >
                    <span v-if="settings?.maxKcal" class="text-gray-500 dark:text-gray-400"
                      >{{ formatNumber(Math.abs(kcalRemaining)) }} kcal
                      {{ kcalRemaining < 0 ? $t('app.over') : $t('app.left') }}</span
                    >
                  </div>
                  <!-- Without a calorie requirement only the total shows; Settings is one tap away -->
                  <div
                    v-if="settings?.maxKcal"
                    class="relative w-full rounded-full overflow-hidden h-1 mt-2"
                    :class="kcalBar.over ? 'bg-sky-500' : 'bg-gray-200 dark:bg-gray-700'"
                  >
                    <div
                      class="h-full rounded-full transition-[width] duration-500 ease-out"
                      :class="kcalBar.over ? 'ml-auto bg-sky-700' : 'bg-sky-500'"
                      :style="{ width: `${kcalBar.width}%` }"
                    />
                  </div>
                </div>
              </div>

              <!-- Totals view: Phe and kcal in the first row, then the other nutrients -->
              <div v-else class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:gap-x-6">
                <div
                  v-for="row in totalRows"
                  :key="row.key"
                  class="flex flex-wrap gap-x-2"
                  :class="
                    row.key === 'phe' || row.key === 'kcal'
                      ? 'font-medium text-gray-900 dark:text-gray-300'
                      : 'text-gray-600 dark:text-gray-400'
                  "
                >
                  <span>{{ row.label }}</span>
                  <span class="ml-auto whitespace-nowrap">{{ formatNumber(row.value) }}</span>
                </div>
              </div>
            </div>

            <!-- What happened that day in News, so an empty day is not blank -->
            <DiaryDayDigest :date="date" :is-today="isToday" :notes="newsNotes" />

            <div
              v-if="selectedDayLog.length === 0"
              class="mt-6 mb-6 flex flex-col items-center justify-center py-6 px-4 text-center"
            >
              <component
                :is="selectedGreeting.icon"
                class="h-8 w-8 text-sky-500 dark:text-sky-400 mb-4"
                aria-hidden="true"
              />
              <h2 class="text-xl font-semibold text-gray-900 dark:text-white mb-2">
                <template v-if="userName">
                  <span class="ph-no-capture">
                    {{ $t(selectedGreeting.greeting, { name: userName }) }}
                  </span>
                </template>
                <template v-else>
                  {{ $t(selectedGreeting.greeting, { name: $t('diary.empty-state.friend') }) }}
                </template>
              </h2>
              <p class="text-sm text-gray-600 dark:text-gray-400 max-w-md">
                {{ $t(selectedGreeting.message) }}
              </p>
            </div>

            <template v-else>
              <!-- Heading, and the toggle for what the last column and the share bars show -->
              <div class="flex items-center justify-between -mb-3">
                <h2
                  class="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 px-1"
                >
                  {{ $t('diary.log') }}
                </h2>
                <div class="inline-flex rounded-lg bg-black/5 dark:bg-white/10 p-0.5">
                  <button
                    type="button"
                    :aria-pressed="shareMetric === 'phe'"
                    class="rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                    :class="
                      shareMetric === 'phe'
                        ? 'bg-white dark:bg-gray-700 text-sky-600 dark:text-sky-400 shadow-sm'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                    "
                    @click="shareMetric = 'phe'"
                  >
                    {{ $t('common.phe') }}
                  </button>
                  <button
                    type="button"
                    :aria-pressed="shareMetric === 'kcal'"
                    class="rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
                    :class="
                      shareMetric === 'kcal'
                        ? 'bg-white dark:bg-gray-700 text-sky-600 dark:text-sky-400 shadow-sm'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                    "
                    @click="shareMetric = 'kcal'"
                  >
                    {{ $t('common.kcal') }}
                  </button>
                </div>
              </div>
              <DataTable :headers="tableHeaders" class="mb-6">
                <template v-for="(item, index) in selectedDayLog" :key="index">
                  <tr class="cursor-pointer border-b-0" @click="editItem(item, index)">
                    <td
                      class="py-4 pl-4 pr-3 text-sm font-medium text-gray-900 dark:text-gray-300 sm:pl-6"
                    >
                      <span class="flex items-center gap-1">
                        <img
                          v-if="item.icon !== undefined && item.icon !== null && item.icon !== ''"
                          :src="'/images/food-icons/' + item.icon + '.svg'"
                          onerror="this.src = '/images/food-icons/organic-food.svg'"
                          width="25"
                          class="food-icon"
                          alt="Food Icon"
                        />
                        <span
                          v-if="
                            (item.icon === undefined || item.icon === null || item.icon === '') &&
                            (item.emoji === undefined || item.emoji === null)
                          "
                          class="ml-0.5 mr-1 text-xl opacity-50 inline-block align-middle leading-none"
                          aria-hidden="true"
                          >🍽</span
                        >
                        <span
                          v-if="
                            (item.icon === undefined || item.icon === null || item.icon === '') &&
                            item.emoji !== undefined &&
                            item.emoji !== null
                          "
                          class="ml-0.5 mr-1 text-xl inline-block align-middle leading-none"
                        >
                          {{ item.emoji }}
                        </span>
                        <!-- Name and badge share one inline block, so the badge wraps with the text -->
                        <span class="wrap-anywhere">
                          {{ item.name }}
                          <span
                            v-if="item.note"
                            class="inline-flex items-center align-middle rounded-full bg-sky-100 px-2 py-1 text-xs font-medium text-sky-800 dark:bg-sky-900/30 dark:text-sky-300"
                            :title="item.note"
                          >
                            <LucideStickyNote class="h-3.5 w-3.5" />
                          </span>
                        </span>
                      </span>
                    </td>
                    <td
                      class="whitespace-nowrap px-3 py-4 text-sm text-gray-500 dark:text-gray-400"
                    >
                      {{ formatNumber(item.weight) }}
                    </td>
                    <td
                      class="whitespace-nowrap px-3 py-4 text-sm text-gray-500 dark:text-gray-400"
                    >
                      {{ formatNumber(item[shareMetric]) }}
                    </td>
                  </tr>
                  <!-- Share of the day's Phe or Kcal across the full row: gray for the rows
                 above, the accent color for this food; a small share stays a short dash.
                 No dividers, so these lines separate the rows -->
                  <tr aria-hidden="true" class="border-b-0">
                    <!-- A gap under the last line keeps it off the table's bottom border -->
                    <td
                      colspan="3"
                      class="h-0.5"
                      :class="index === selectedDayLog.length - 1 ? 'px-0 pt-0 pb-1.5' : 'p-0'"
                    >
                      <!-- Rendered once settings have loaded, like the progress bar, so it
                     appears at its final width instead of being scaled to the day's total first.
                     shareSegments has one segment per log row. -->
                      <div v-if="store.settingsLoaded && shareSegments[index]" class="flex h-0.5">
                        <div
                          class="shrink-0 bg-gray-200 dark:bg-gray-700 transition-[width] duration-500 ease-out"
                          :style="{ width: `${shareSegments[index].start}%` }"
                        />
                        <div
                          class="shrink-0 bg-sky-500 transition-[width] duration-500 ease-out"
                          :class="{
                            'rounded-r-full': !shareSegments[index].over,
                            'min-w-1.5':
                              shareSegments[index].under > 0 && !shareSegments[index].over
                          }"
                          :style="{ width: `${shareSegments[index].under}%` }"
                        />
                        <div
                          class="shrink-0 rounded-r-full bg-sky-700 transition-[width] duration-500 ease-out"
                          :class="{
                            'min-w-1.5':
                              shareSegments[index].over > 0 && !shareSegments[index].under
                          }"
                          :style="{ width: `${shareSegments[index].over}%` }"
                        />
                      </div>
                    </td>
                  </tr>
                </template>
              </DataTable>
            </template>
          </div>
        </Transition>
      </div>

      <ModalDialog
        ref="dialog2"
        :title="formTitle"
        :meta="editedItemTime"
        :emoji="editedIndex > -1 ? editedItem.emoji || '🍽' : ''"
        :emoji-refreshable="showEmojiAction"
        :emoji-refreshing="isRefreshingEmoji"
        :loading="isSaving"
        :buttons="[
          { label: $t('common.save'), type: 'submit', visible: true },
          { label: $t('common.delete'), type: 'delete', visible: editedIndex !== -1 },
          { label: $t('common.cancel'), type: 'close', visible: true }
        ]"
        @refresh-emoji="refreshEmoji"
        @submit="save"
        @delete="deleteItem"
        @close="close"
      >
        <NoteInput v-model="editedItem.note">
          <TextInput v-model="editedItem.name" id-name="food" :label="$t('common.food-name')" />
        </NoteInput>
        <!-- Disclosure: reveals the per-100g reference inputs -->
        <button
          type="button"
          class="mt-1 mb-3 flex w-full cursor-pointer items-center justify-between text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          :aria-expanded="showReferenceInputs"
          @click="showReferenceInputs = !showReferenceInputs"
        >
          {{ $t('common.edit-per-100g') }}
          <LucideChevronDown
            class="h-4 w-4 transition-transform"
            :class="showReferenceInputs ? 'rotate-180' : ''"
          />
        </button>
        <FoodReferenceInputs
          v-if="showReferenceInputs"
          v-model:phe="editedItem.pheReference"
          v-model:kcal="editedItem.kcalReference"
          v-model:nutrients="editedItem.nutrients"
          v-model:factor="editedItem.factor"
          expand-nutrients
        />
        <NumberInput
          v-model.number="editedItem.weight"
          id-name="weight"
          :label="$t('common.consumed-weight')"
        />
        <div class="flex gap-4 mt-4">
          <span class="flex-1 ml-1">= {{ calculatePhe() }} mg Phe</span>
          <span class="flex-1 ml-1">
            <template v-if="calculateKcal() !== null">= {{ calculateKcal() }} kcal</template>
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

      <div v-if="lastAdded.length !== 0" class="mt-3">
        <h3
          class="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3 px-1"
        >
          {{ $t('diary.suggestions') }}
        </h3>
        <div class="flex flex-wrap">
          <SecondaryButton
            v-for="(item, index) in lastAdded.slice(0, visibleItems)"
            :key="index"
            :text="`${item.emoji || '🍽️'} ${item.name}`"
            class="max-w-[calc(50%-0.75rem)] truncate font-normal!"
            @click="addLastAdded(item)"
          />
          <SecondaryButton
            v-if="visibleItems < lastAdded.length"
            :text="$t('diary.more')"
            class="font-normal!"
            @click="showMoreItems"
          />
        </div>
      </div>

      <div v-if="selectedDiaryEntry" class="mt-6 flex items-center">
        <ToggleSwitch
          id="diary-day-incomplete"
          :model-value="!!selectedDiaryEntry.incomplete"
          small
          aria-labelledby="diary-day-incomplete-label"
          @update:model-value="toggleIncomplete"
        />
        <span
          id="diary-day-incomplete-label"
          class="ml-3 text-sm font-medium text-gray-900 dark:text-gray-300 cursor-pointer"
          @click="toggleIncomplete"
        >
          {{ $t('diet-report.day-incomplete') }}
        </span>
      </div>

      <p v-if="!license" class="mt-6 text-sm">
        <NuxtLink :to="$localePath('settings')">
          <LucideBadgeMinus class="h-5 w-5 inline-block mr-1" aria-hidden="true" />
          {{ $t('app.diary-limited') }}
        </NuxtLink>
      </p>
      <p v-if="license" class="mt-6 text-sm">
        <LucideBadgeCheck class="h-5 w-5 text-sky-500 inline-block mr-1" aria-hidden="true" />
        {{ isPremiumAI ? $t('app.unlimited-ai') : $t('app.unlimited') }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.food-icon {
  vertical-align: bottom;
  display: inline-block;
}

/* Between days the old day slides out one screen width while the new one slides
   in from the other side, the way a swipe moves them. The leaving day is taken
   out of the flow where it is, so the new day takes its place, and taps go
   through it to the new day. */
.day-enter-active,
.day-leave-active {
  transition: transform 0.3s cubic-bezier(0.32, 0.72, 0, 1);
}

.day-leave-active {
  position: absolute;
  inset-inline: 0;
  top: 0;
  pointer-events: none;
}

[data-day-direction='forward'] .day-enter-from,
[data-day-direction='back'] .day-leave-to {
  transform: translateX(100vw);
}

[data-day-direction='forward'] .day-leave-to,
[data-day-direction='back'] .day-enter-from {
  transform: translateX(-100vw);
}

/* On wide screens the days don't slide across the screen. Like the pages between
   tabs, they cross-fade quickly while both shift a short way in the direction of
   travel, the old day half as far. */
@media (min-width: 1024px) {
  .day-enter-active {
    transition:
      opacity 0.15s ease-out,
      transform 0.3s cubic-bezier(0.33, 1, 0.68, 1);
  }

  .day-leave-active {
    transition:
      opacity 0.12s ease-out,
      transform 0.12s ease-out;
  }

  [data-day-direction] .day-enter-from,
  [data-day-direction] .day-leave-to {
    opacity: 0;
  }

  [data-day-direction='forward'] .day-enter-from {
    transform: translateX(32px);
  }

  [data-day-direction='back'] .day-enter-from {
    transform: translateX(-32px);
  }

  [data-day-direction='forward'] .day-leave-to {
    transform: translateX(-16px);
  }

  [data-day-direction='back'] .day-leave-to {
    transform: translateX(16px);
  }
}
</style>
