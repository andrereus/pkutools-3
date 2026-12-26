<script setup lang="ts">
import { useStore, type DiaryDay, type DiaryEntry, type Listed } from '../stores/index'
import {
  format,
  parseISO,
  formatISO,
  subMonths,
  subWeeks,
  differenceInDays,
  type Locale
} from 'date-fns'
import { enUS, de, fr, es } from 'date-fns/locale'
import enChart from 'apexcharts/dist/locales/en.json'
import deChart from 'apexcharts/dist/locales/de.json'
import frChart from 'apexcharts/dist/locales/fr.json'
import esChart from 'apexcharts/dist/locales/es.json'
import type { ApexOptions } from 'apexcharts'
// Only inside <ClientOnly>, which keeps the library out of the server build
import VueApexCharts from 'vue3-apexcharts'
import {
  FlexRender,
  useTable,
  type CellData,
  type ColumnDef,
  type ColumnFiltersState,
  type ColumnVisibilityState,
  type SortingState
} from '@tanstack/vue-table'
import { h, ref, computed, watch, type VNode } from 'vue'
import { dataTableFeatures, valueUpdater } from '@/lib/table-utils'
import DataTableColumnHeader from '@/components/DataTableColumnHeader.vue'
import DataTablePagination from '@/components/DataTablePagination.vue'
import type DiaryEntryDialog from '../components/DiaryEntryDialog.vue'
import type ModalDialog from '../components/ModalDialog.vue'
import type { NewDiaryFoodItem } from '../composables/useApi'
import type { FieldValue } from '../types/form'
import { LucideStickyNote, LucideEyeOff } from '@lucide/vue'
import { parseReference, numericOrZero, diaryEntryForServer, isReported } from '../utils/nutrition'
import { csvChartDate, csvSeparator, toCsv, type CsvCell } from '../utils/csv'
import { dayTotalEntry, sumOfKnown } from '#shared/utils/day-total'

type ListedDay = Listed<DiaryDay>

// The day in the edit dialog. Its totals are number fields while the day has
// no log.
interface EditedDay {
  date: string
  phe: FieldValue
  kcal?: FieldValue
  incomplete?: boolean
  log?: DiaryEntry[]
  createdAt?: number
  updatedAt?: number
}

// A day's value on the chart. Days from older app versions have no kcal.
interface ChartPoint {
  x: string
  y: number | undefined
}

const store = useStore()
const { accentColor, accentPalette } = useAccentColor()
const { t, locale: i18nLocale } = useI18n()
const { formatNumber, formatChartNumber } = useNumberFormat()
const dialog = ref<InstanceType<typeof ModalDialog> | null>(null)
const logDialog = ref<InstanceType<typeof DiaryEntryDialog> | null>(null)
const notifications = useNotifications()
const confirm = useConfirm()
const { isPremium, isPremiumAI } = useLicense()
const { addFoodItemsToDiary, deleteDiaryDay, updateDiaryDay, createDiaryDay } = useApi()
const { ensureEmojiForLogEntry } = useFoodEmoji()

// Reactive state
const editedIndex = ref(-1)
const editedKey = ref<string | null>(null)

const defaultItem: EditedDay = {
  date: format(new Date(), 'yyyy-MM-dd'),
  phe: null,
  kcal: null,
  incomplete: false
}

const editedItem = ref<EditedDay>({ ...defaultItem })

// Date range for the averages card and the charts.
const selection = ref('all')
const RANGES = computed(() => [
  { value: 'one_week', label: t('common.period-1w') },
  { value: 'two_weeks', label: t('common.period-2w') },
  { value: 'one_month', label: t('common.period-1m') },
  { value: 'three_months', label: t('common.period-3m') },
  { value: 'all', label: t('common.period-all') }
])
// Toggle between the raw daily line and a smoothed trend line. Stays when the
// chart switches between Phe and kcal.
const showTrend = ref(false)
// Which chart is shown. Starts on Phe at every visit.
const shownChart = ref<'phe' | 'kcal'>('phe')
const chartRef = ref<InstanceType<typeof VueApexCharts> | null>(null)

// Reactive dark-mode flag so the charts (incl. the toolbar menu) re-theme when
// the theme is toggled, instead of only after a page refresh.
const isDark = ref(
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
)
let themeObserver: MutationObserver | null = null
onMounted(() => {
  const root = document.documentElement
  themeObserver = new MutationObserver(() => {
    isDark.value = root.classList.contains('dark')
  })
  themeObserver.observe(root, { attributes: true, attributeFilter: ['class'] })
})
onUnmounted(() => {
  themeObserver?.disconnect()
})
const defaultSelectionApplied = ref(false)

// Smart default: when there are many days, default to a shorter range so the chart isn't crowded
const DAYS_THRESHOLD_THREE_MONTHS = 90
const DAYS_THRESHOLD_ONE_MONTH = 30
const DAYS_THRESHOLD_TWO_WEEKS = 14

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)
const reportLoading = useUserDataLoading(() => store.pheDiaryLoaded && store.settingsLoaded)
const pheDiary = computed(() => store.pheDiary)
const settings = computed(() => store.settings)

const license = computed(() => isPremium.value)

const getlocalDate = (date: string) => {
  if (date) {
    const locales: Record<string, Locale> = { enUS, de, fr, es }
    return format(parseISO(date), 'eee P', { locale: locales[i18nLocale.value] })
  } else {
    return ''
  }
}

// Table state — newest days first by default
const sorting = ref<SortingState>([{ id: 'date', desc: true }])
const columnFilters = ref<ColumnFiltersState>([])
const columnVisibility = ref<ColumnVisibilityState>({})

// The header component is generic over the row type, which h() can't work out
// on its own, so the type is named here.
const ColumnHeader = DataTableColumnHeader<ListedDay, CellData>

// Column definitions
const columns: ColumnDef<typeof dataTableFeatures, ListedDay>[] = [
  {
    accessorKey: 'date',
    header: ({ column }) => {
      return h(ColumnHeader, {
        column: column,
        title: t('diet-report.date')
      })
    },
    cell: ({ row }) => {
      const children: (string | VNode)[] = [getlocalDate(row.original.date)]
      if (row.original.incomplete) {
        children.push(
          h(LucideEyeOff, {
            class: 'inline-block ml-2 h-4 w-4 text-gray-400 dark:text-gray-500 align-text-bottom',
            title: t('diet-report.incomplete-badge')
          })
        )
      }
      return h('div', children)
    },
    sortFn: (rowA, rowB) => {
      const dateA = parseISO(rowA.original.date)
      const dateB = parseISO(rowB.original.date)
      return dateA.getTime() - dateB.getTime()
    }
  },
  {
    accessorKey: 'phe',
    header: ({ column }) => {
      return h(ColumnHeader, {
        column: column,
        title: t('common.phe')
      })
    },
    cell: ({ row }) => {
      return h('div', formatNumber(row.getValue('phe')))
    },
    sortFn: (rowA, rowB) => {
      const pheA = rowA.original.phe ?? 0
      const pheB = rowB.original.phe ?? 0
      return pheA - pheB
    }
  },
  {
    accessorKey: 'kcal',
    header: ({ column }) => {
      return h(ColumnHeader, {
        column: column,
        title: t('common.kcal')
      })
    },
    cell: ({ row }) => {
      return h('div', formatNumber(row.getValue('kcal')))
    },
    sortFn: (rowA, rowB) => {
      const kcalA = rowA.original.kcal ?? 0
      const kcalB = rowB.original.kcal ?? 0
      return kcalA - kcalB
    }
  }
]

// Table instance
const table = useTable({
  features: dataTableFeatures,
  data: pheDiary,
  columns,
  initialState: {
    pagination: {
      pageIndex: 0,
      pageSize: 20
    }
  },
  onSortingChange: (updaterOrValue) => valueUpdater(updaterOrValue, sorting),
  onColumnFiltersChange: (updaterOrValue) => valueUpdater(updaterOrValue, columnFilters),
  onColumnVisibilityChange: (updaterOrValue) => valueUpdater(updaterOrValue, columnVisibility),
  state: {
    get sorting() {
      return sorting.value
    },
    get columnFilters() {
      return columnFilters.value
    },
    get columnVisibility() {
      return columnVisibility.value
    }
  }
})

const tableHeaders2 = computed(() => [
  { key: 'food', title: t('common.food') },
  { key: 'phe', title: t('common.phe') },
  { key: 'kcal', title: t('common.kcal') }
])

const formTitle = computed(() => {
  return editedIndex.value === -1 ? t('common.add') : t('common.edit')
})

// Days that feed the chart and date range: exclude days flagged incomplete and
// today, whose totals are still in progress (food tracking isn't finished yet).
const completeDiary = computed(() => {
  const today = format(new Date(), 'yyyy-MM-dd')
  return pheDiary.value.filter(
    (obj) => !obj.incomplete && format(parseISO(obj.date), 'yyyy-MM-dd') !== today
  )
})

// Centered rolling average ("trend"): for each logged day, the mean of all
// values within ±TREND_HALF_WINDOW calendar days. Smooths daily noise into a
// trend curve. Averages by date (not entry position) so gaps in logging don't
// distort it. Returns [] for <2 points so the chart falls back to nothing.
const TREND_HALF_WINDOW = 3 // ±3 days → 7-day window
const rollingAverage = (points: ChartPoint[]) => {
  const pts = points.filter((p): p is { x: string; y: number } => p.y != null)
  if (pts.length < 2) return []
  return pts.map((p) => {
    const center = parseISO(p.x)
    const window = pts.filter(
      (q) => Math.abs(differenceInDays(parseISO(q.x), center)) <= TREND_HALF_WINDOW
    )
    const avg = window.reduce((sum, q) => sum + q.y, 0) / window.length
    return { x: p.x, y: Math.round(avg) }
  })
}

// The Phe/kcal switch only appears once some day has a kcal total.
const hasKcal = computed(() => completeDiary.value.some((day) => isReported(day.kcal)))

// The metric of the shown chart, which the series and options below follow
const chartMetric = computed(() => (hasKcal.value ? shownChart.value : 'phe'))

const graph = computed(() => {
  const metric = chartMetric.value
  const points = completeDiary.value
    .map((day): ChartPoint => ({ x: day.date, y: day[metric] }))
    .sort((a, b) => {
      return parseISO(a.x).getTime() - parseISO(b.x).getTime()
    })
  if (!showTrend.value) {
    return [{ name: t(`common.${metric}`), data: points }]
  }
  // Trend mode: the smoothed curve (area) with the original daily values as dots
  // (scatter) on top. Scatter has no line or fill of its own, so the dots stay clean.
  return [
    { name: t('diet-report.chart-trend'), type: 'area', data: rollingAverage(points) },
    { name: t('diet-report.chart-actual'), type: 'scatter', data: points }
  ]
})

const chartTarget = computed(() =>
  chartMetric.value === 'phe' ? settings.value.maxPhe : settings.value.maxKcal
)

// Upper bound for the y-axis so the target line is always visible, even when
// every day's total stays below it.
const chartYAxisMax = computed(() => {
  const metric = chartMetric.value
  const values = completeDiary.value.map((day) => day[metric]).filter((v) => v != null)
  const dataMax = values.length ? Math.max(...values) : 0
  const top = Math.max(dataMax, chartTarget.value ?? 0)
  return top > 0 ? Math.ceil(top * 1.1) : undefined
})

// Files from the chart menu are in the app language, like the chart itself.
// The CSV names its value columns after the series.
const chartExport = (filename: string) => ({
  csv: {
    filename,
    columnDelimiter: csvSeparator(i18nLocale.value),
    headerCategory: t('common.date'),
    categoryFormatter: csvChartDate,
    valueFormatter: formatNumber
  },
  svg: { filename },
  png: { filename }
})

const chartOptions = computed((): ApexOptions => {
  const en = enChart
  const de = deChart
  const fr = frChart
  const es = esChart
  return {
    chart: {
      locales: [en, de, fr, es],
      defaultLocale: i18nLocale.value,
      toolbar: {
        tools: {
          zoom: false,
          zoomin: false,
          zoomout: false,
          pan: false,
          reset: false
        },
        export: chartExport(
          `${t('diet-report.export-filename')} (${chartMetric.value === 'phe' ? 'Phe' : 'kcal'})`
        )
      },
      zoom: {
        enabled: false
      },
      background: 'transparent'
    },
    stroke: {
      curve: 'smooth',
      // Trend mode: curve at the default width (series 0), no line for the dots
      // (series 1). Set in both branches so width can't persist across the toggle.
      width: showTrend.value ? [2, 0] : 2
    },
    markers: {
      // Trend mode: hide markers on the curve (series 0); show the daily values as
      // dots (series 1) with no ring — cleaner when there are many points. Daily mode
      // keeps the default 2px ring. strokeWidth is set in BOTH branches so it can't
      // persist across the toggle (updateOptions merges, it doesn't reset to default).
      size: showTrend.value ? [0, 2] : 1,
      strokeWidth: showTrend.value ? 0 : 2
    },
    // Trend mode: keep the gradient area under the curve (series 0), but give the
    // daily dots (series 1) a solid fill — otherwise the markers inherit the area's
    // gradient and the dot colour looks washed out / unchanged.
    fill: { opacity: 1, ...(showTrend.value && { type: ['gradient', 'solid'] }) },
    grid: {
      show: false
    },
    legend: {
      show: false
    },
    // Don't darken a marker on hover/tap, so a tapped dot doesn't flip to a darker
    // shade than the line.
    states: {
      hover: { filter: { type: 'none' } },
      active: { filter: { type: 'none' } }
    },
    // Shared, non-intersect tooltip tracks the x-position instead of requiring an exact
    // hit on the small dot — stops the popup flickering on touch.
    tooltip: {
      shared: true,
      intersect: false,
      y: { formatter: formatChartNumber }
    },
    dataLabels: {
      enabled: false
    },
    xaxis: {
      type: 'datetime',
      ...(chartXAxisRange.value.min !== undefined && {
        min: chartXAxisRange.value.min,
        max: chartXAxisRange.value.max
      })
    },
    yaxis: {
      min: 0,
      max: chartYAxisMax.value,
      labels: { formatter: formatChartNumber }
    },
    annotations: {
      yaxis: [
        {
          y: chartTarget.value || 0,
          borderWidth: 2,
          borderColor: accentPalette.value.primary,
          strokeDashArray: 6
        }
      ]
    },
    theme: {
      mode: isDark.value ? 'dark' : 'light'
    },
    // Trend mode: dots are the same colour as the line.
    colors: showTrend.value
      ? [accentPalette.value.primary, accentPalette.value.primary]
      : [accentPalette.value.primary]
  }
})

const newestDate = computed(() => {
  if (!completeDiary.value.length) return new Date()
  return completeDiary.value.reduce((newest, entry) => {
    const entryDate = parseISO(entry.date)
    return entryDate > newest ? entryDate : newest
  }, parseISO(completeDiary.value[0]!.date))
})

const oldestDate = computed(() => {
  if (!completeDiary.value.length) return new Date()
  return completeDiary.value.reduce((oldest, entry) => {
    const entryDate = parseISO(entry.date)
    return entryDate < oldest ? entryDate : oldest
  }, parseISO(completeDiary.value[0]!.date))
})

// Span of the data in days (so we use date range, not entry count, when someone doesn't log every day)
const dateRangeSpanInDays = computed(() => {
  if (!completeDiary.value.length || completeDiary.value.length < 2) return 0
  return differenceInDays(newestDate.value, oldestDate.value)
})

// Apply smart default selection once when diary date range is large (so chart doesn't show "all" and get crowded)
watch(
  () => dateRangeSpanInDays.value,
  (spanInDays) => {
    if (defaultSelectionApplied.value || spanInDays < 2) return
    defaultSelectionApplied.value = true
    if (spanInDays > DAYS_THRESHOLD_THREE_MONTHS) {
      selection.value = 'three_months'
    } else if (spanInDays > DAYS_THRESHOLD_ONE_MONTH) {
      selection.value = 'one_month'
    } else if (spanInDays > DAYS_THRESHOLD_TWO_WEEKS) {
      selection.value = 'two_weeks'
    }
  },
  { immediate: true }
)

// X-axis range from current selection (so chart renders with correct range from the start)
const chartXAxisRange = computed((): { min?: number; max?: number } => {
  const newest = newestDate.value
  const sel = selection.value
  if (sel === 'all') return {}
  if (sel === 'one_week') {
    return { min: subWeeks(newest, 1).getTime(), max: newest.getTime() }
  }
  if (sel === 'two_weeks') {
    return { min: subWeeks(newest, 2).getTime(), max: newest.getTime() }
  }
  if (sel === 'one_month') {
    return { min: subMonths(newest, 1).getTime(), max: newest.getTime() }
  }
  if (sel === 'three_months') {
    return { min: subMonths(newest, 3).getTime(), max: newest.getTime() }
  }
  return {}
})

// The days the averages card covers: the same range the charts show.
const periodDays = computed(() => {
  const { min } = chartXAxisRange.value
  if (min === undefined) return completeDiary.value
  return completeDiary.value.filter((day) => parseISO(day.date).getTime() >= min)
})

// The averages card shows once any day is not flagged incomplete, even when the
// selected range holds none; it then shows a "no entries" note.
const showAverages = computed(() => pheDiary.value.some((day) => !day.incomplete))

// Methods

// Store original state for restoring on cancel
const originalEditedItem = ref<EditedDay | null>(null)

// Day totals are derived from the log items, so days with a log show them
// read-only; manual days and new days keep live inputs. Computed so the state
// follows add/delete of items while the dialog is open.
const showDayTotalInputs = computed(
  () => !editedItem.value.log || editedItem.value.log.length === 0
)

const editItem = (item: ListedDay) => {
  editedIndex.value = pheDiary.value.indexOf(item)
  editedKey.value = item['.key']
  // Ensure log array exists (even if empty) for entries created via createDiaryDay
  const itemCopy: EditedDay = JSON.parse(JSON.stringify(item))
  if (!itemCopy.log) {
    itemCopy.log = []
  }
  editedItem.value = itemCopy
  originalEditedItem.value = JSON.parse(JSON.stringify(itemCopy)) // Store original state
  dialog.value?.openDialog()
}

const deleteItem = async () => {
  // Capture values before closing (needed for API call and undo). Delete is
  // only offered for a stored day, so there is a key.
  const entryKey = editedKey.value!
  const deletedItem: ListedDay = JSON.parse(
    JSON.stringify(pheDiary.value.find((item) => item['.key'] === entryKey))
  )

  // Close dialog immediately for instant feedback
  close()

  try {
    await deleteDiaryDay(entryKey)

    notifications.success(t('diary.entry-deleted'), {
      undoAction: async () => {
        try {
          // Restore the entry by recreating it. Log items go back as they were,
          // in one request, so the day returns complete or not at all.
          if (deletedItem.log && deletedItem.log.length > 0) {
            await addFoodItemsToDiary({
              date: deletedItem.date,
              items: deletedItem.log.map((logItem) => diaryEntryForServer(logItem)),
              incomplete: deletedItem.incomplete === true,
              restoreKey: entryKey
            })
          } else {
            // A day without log items is restored with createDiaryDay, so it
            // comes back as it was: its typed totals and no items
            await createDiaryDay({
              date: deletedItem.date,
              phe: deletedItem.phe || 0,
              kcal: deletedItem.kcal,
              incomplete: deletedItem.incomplete === true,
              createdAt: deletedItem.createdAt,
              updatedAt: deletedItem.updatedAt,
              restoreKey: entryKey
            })
          }
        } catch (error) {
          console.error('Undo error:', error)
          notifications.error(t('errors.restore-entry-failed'))
        }
      },
      undoLabel: t('common.undo')
    })
  } catch (error) {
    console.error('Delete error:', error)
  }
}

const close = () => {
  // Restore original state if it exists (user cancelled)
  // This restores any local changes (like deleted log items) back to original
  if (originalEditedItem.value) {
    editedItem.value = JSON.parse(JSON.stringify(originalEditedItem.value))
    originalEditedItem.value = null
  }
  dialog.value?.closeDialog()
  // Reset state after closing
  editedItem.value = { ...defaultItem }
  editedIndex.value = -1
  editedKey.value = null
}

const isSaving = ref(false)

const save = async () => {
  if (!store.user || store.settings.healthDataConsent !== true) {
    notifications.error(t('health-consent.no-consent'))
    return
  }

  // A day without entries has typed totals: Phe is required, kcal optional
  if (showDayTotalInputs.value && !isReported(editedItem.value.phe)) {
    notifications.error(t('errors.validation.required', { field: t('diet-report.phe') }))
    return
  }

  // Convert phe and kcal to numbers, handling null/undefined/NaN/empty string
  // v-model.number can produce NaN for empty inputs, so we need to handle that
  const pheNum = Number(editedItem.value.phe)

  const pheValue =
    editedItem.value.phe != null && editedItem.value.phe !== '' && !isNaN(pheNum) ? pheNum : 0
  const kcalValue = parseReference(editedItem.value.kcal)

  // Capture state (needed to determine if editing or creating)
  const isEditing = editedIndex.value > -1
  const entryKey = editedKey.value
  const entryDate = editedItem.value.date
  const entryLog = editedItem.value.log || []
  const entryIncomplete = editedItem.value.incomplete === true

  isSaving.value = true
  try {
    if (isEditing && entryKey) {
      // Update existing diary entry totals, date, and log items
      // This syncs the log items added, edited or deleted locally and a changed date
      await updateDiaryDay({
        entryKey: entryKey,
        date: entryDate,
        phe: pheValue,
        kcal: kcalValue,
        log: entryLog.map(diaryEntryForServer),
        baseUpdatedAt: editedItem.value.updatedAt ?? null,
        incomplete: entryIncomplete
      })
    } else {
      // Create a new day entry (not a food item). The server rejects a date that
      // already has one with a 409.
      await createDiaryDay({
        date: entryDate,
        phe: pheValue,
        kcal: kcalValue,
        incomplete: entryIncomplete
      })
    }
    notifications.success(t('common.saved'))
    // Close only on success so the user's input is preserved when it fails
    originalEditedItem.value = null
    close()
  } catch (error) {
    // Error shown by useApi composable; dialog stays open to fix the input
    console.error('Save error:', error)
  } finally {
    isSaving.value = false
  }
}

// Start add/edit log

// Changes to the log stay in the day dialog and are stored when the day is saved.

// The place of the entry in the log dialog, -1 while one is added
let editedLogIndex = -1

const editLogItem = (item: DiaryEntry, index: number) => {
  editedLogIndex = index
  logDialog.value?.edit(item)
}

const openAddLogItem = () => {
  editedLogIndex = -1
  logDialog.value?.add()
}

// The totals follow from the foods. Without foods the total fields start empty,
// as for a day added by hand: save then needs a Phe total, or the day is deleted.
const updateDayTotals = () => {
  const log = editedItem.value.log ?? []
  editedItem.value.phe =
    log.length > 0 ? log.reduce((sum, item) => sum + numericOrZero(item.phe), 0) : null
  editedItem.value.kcal = sumOfKnown(log.map((item) => item.kcal))
}

const deleteLogItem = () => {
  editedItem.value.log?.splice(editedLogIndex, 1)
  updateDayTotals()
}

const saveLogItem = async (entry: NewDiaryFoodItem, isShown: () => boolean) => {
  const savedEntry = await ensureEmojiForLogEntry(entry)
  // Cancelled while the emoji was on its way
  if (!isShown()) return

  const now = Date.now()
  const log = editedItem.value.log ?? []
  const original = log[editedLogIndex]
  if (original) {
    // The day save sends the whole log, so the id and the creation time have to
    // stay with the entry
    log[editedLogIndex] = {
      ...savedEntry,
      ...(original.itemId && { itemId: original.itemId }),
      ...(original.createdAt != null && { createdAt: original.createdAt }),
      updatedAt: now
    }
  } else {
    // The typed total of a day without foods stays as an entry of its own
    const dayTotal =
      log.length === 0 ? dayTotalEntry(editedItem.value, t('food-search.source-manual')) : null
    // The server assigns the item ids when it stores the log
    editedItem.value.log = [
      ...(dayTotal
        ? [{ ...dayTotal, createdAt: editedItem.value.createdAt ?? now, updatedAt: now }]
        : log),
      { ...savedEntry, createdAt: now, updatedAt: now }
    ]
  }
  updateDayTotals()
  notifications.success(t('common.saved'))
}

// End add/edit log

const exportAllFoodItems = async () => {
  const r = await confirm.confirm({
    title: t('diet-report.export-food'),
    message: `${t('diet-report.export-food-description')} ${t('common.export-language')}`,
    confirmLabel: t('common.export'),
    cancelLabel: t('common.cancel'),
    variant: 'default'
  })
  if (r === true) {
    const rows: CsvCell[][] = [
      [
        t('common.date'),
        t('common.food'),
        t('common.weight'),
        t('common.phe'),
        t('common.kcal'),
        t('common.note'),
        t('diet-report.incomplete-badge')
      ]
    ]

    pheDiary.value.forEach((diaryEntry) => {
      const date = formatISO(parseISO(diaryEntry.date), { representation: 'date' })
      const incomplete = diaryEntry.incomplete ? t('common.yes') : t('common.no')
      if (diaryEntry.log && diaryEntry.log.length > 0) {
        diaryEntry.log.forEach((logEntry) => {
          rows.push([
            date,
            logEntry.name,
            logEntry.weight,
            logEntry.phe,
            logEntry.kcal,
            logEntry.note || '',
            incomplete
          ])
        })
      }
    })
    triggerDownload(toCsv(rows, i18nLocale.value))
  }
}

const exportDailyPheTotals = async () => {
  const r = await confirm.confirm({
    title: t('diet-report.export-days'),
    message: `${t('diet-report.export-days-description')} ${t('common.export-language')}`,
    confirmLabel: t('common.export'),
    cancelLabel: t('common.cancel'),
    variant: 'default'
  })
  if (r === true) {
    const rows: CsvCell[][] = [
      [
        t('common.date'),
        t('diet-report.phe'),
        t('common.total-kcal'),
        t('diet-report.incomplete-badge')
      ]
    ]

    pheDiary.value.forEach((diaryEntry) => {
      const date = formatISO(parseISO(diaryEntry.date), { representation: 'date' })
      const incomplete = diaryEntry.incomplete ? t('common.yes') : t('common.no')
      rows.push([date, diaryEntry.phe, diaryEntry.kcal, incomplete])
    })
    triggerDownload(toCsv(rows, i18nLocale.value))
  }
}

// encodeURIComponent also encodes "#", which would otherwise end the link early
// and cut the file off there.
const triggerDownload = (csv: string) => {
  const link = document.createElement('a')
  link.setAttribute('href', 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv))
  link.setAttribute('download', t('diet-report.export-filename') + '.csv')
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

const getZoomRange = (timeline: string) => {
  const newest = newestDate.value
  const oldest = oldestDate.value
  switch (timeline) {
    case 'all':
      return { min: oldest.getTime(), max: newest.getTime() }
    case 'one_week':
      return { min: subWeeks(newest, 1).getTime(), max: newest.getTime() }
    case 'two_weeks':
      return { min: subWeeks(newest, 2).getTime(), max: newest.getTime() }
    case 'one_month':
      return { min: subMonths(newest, 1).getTime(), max: newest.getTime() }
    case 'three_months':
      return { min: subMonths(newest, 3).getTime(), max: newest.getTime() }
    default:
      return { min: oldest.getTime(), max: newest.getTime() }
  }
}

const updateData = (timeline: string) => {
  selection.value = timeline
  const { min, max } = getZoomRange(timeline)
  chartRef.value?.chart?.zoomX(min, max)
}

definePageMeta({
  i18n: {
    paths: {
      en: '/diet-report',
      de: '/diaetbericht',
      es: '/informe-dieta',
      fr: '/rapport-regime'
    }
  }
})

useSeoMeta({
  title: () => t('diet-report.title'),
  description: () => t('diet-report.description')
})

defineOgImage('Default', {
  title: () => t('diet-report.title') + ' - PKU Tools',
  description: () => t('diet-report.description')
})
</script>

<template>
  <div>
    <header>
      <PageHeader :title="$t('diet-report.tab-title')" class="inline-block" />
    </header>

    <!-- Placeholder in the shape of the range picker, averages card, chart and table -->
    <div v-if="reportLoading" aria-hidden="true" class="animate-pulse">
      <div class="mb-4 h-7 w-64 rounded-lg bg-black/5 dark:bg-white/10" />
      <div
        class="mb-6 h-48 sm:h-34 rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
      />
      <div class="mb-6 h-64 rounded-xl bg-black/5 dark:bg-white/10" />
      <div class="space-y-3">
        <div v-for="n in 3" :key="n" class="h-12 rounded-lg bg-black/5 dark:bg-white/10" />
      </div>
    </div>

    <!-- Hidden rather than left out while loading, so the server-rendered page
         keeps the intro -->
    <div v-if="!userIsAuthenticated" v-show="!reportLoading">
      <p class="text-gray-600 dark:text-gray-400 mb-6">{{ $t('diet-report.description') }}</p>
      <NuxtLink
        type="button"
        :to="$localePath('sign-in')"
        class="rounded-full bg-black/5 dark:bg-white/15 px-3 py-1.5 text-sm font-semibold text-gray-900 dark:text-gray-300 shadow-xs hover:bg-black/10 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 mr-3 mb-6"
      >
        {{ $t('sign-in.title') }}
      </NuxtLink>
    </div>

    <div v-else-if="!reportLoading">
      <div v-if="showAverages || pheDiary.length >= 2" class="flex gap-2 mb-4">
        <button
          v-for="range in RANGES"
          :key="range.value"
          :class="[
            'px-3 py-1 text-sm rounded-lg',
            selection === range.value
              ? 'bg-black/5 dark:bg-white/15'
              : 'text-gray-700 dark:text-gray-300'
          ]"
          :aria-pressed="selection === range.value"
          @click="updateData(range.value)"
        >
          {{ range.label }}
        </button>
      </div>

      <div v-if="showAverages" class="mb-6">
        <DietReportCard :days="periodDays" />
      </div>

      <p v-if="pheDiary.length < 2" class="mb-6">{{ $t('diet-report.chart-info') }}</p>

      <div v-if="pheDiary.length >= 2">
        <div class="flex items-center justify-between gap-2 flex-wrap mb-4">
          <div v-if="hasKcal" class="flex gap-1">
            <button
              type="button"
              :class="[
                'px-3 py-1 text-sm rounded-lg',
                shownChart === 'phe'
                  ? 'bg-black/5 dark:bg-white/15'
                  : 'text-gray-700 dark:text-gray-300'
              ]"
              :aria-pressed="shownChart === 'phe'"
              @click="shownChart = 'phe'"
            >
              {{ $t('common.phe') }}
            </button>
            <button
              type="button"
              :class="[
                'px-3 py-1 text-sm rounded-lg',
                shownChart === 'kcal'
                  ? 'bg-black/5 dark:bg-white/15'
                  : 'text-gray-700 dark:text-gray-300'
              ]"
              :aria-pressed="shownChart === 'kcal'"
              @click="shownChart = 'kcal'"
            >
              {{ $t('common.kcal') }}
            </button>
          </div>
          <p v-else class="text-sm font-medium text-gray-700 dark:text-gray-300">
            {{ $t('common.phe') }}
          </p>

          <div class="flex gap-1">
            <button
              type="button"
              :class="[
                'px-3 py-1 text-sm rounded-lg',
                !showTrend ? 'bg-black/5 dark:bg-white/15' : 'text-gray-700 dark:text-gray-300'
              ]"
              :aria-pressed="!showTrend"
              @click="showTrend = false"
            >
              {{ $t('diet-report.chart-daily') }}
            </button>
            <button
              type="button"
              :class="[
                'px-3 py-1 text-sm rounded-lg',
                showTrend ? 'bg-black/5 dark:bg-white/15' : 'text-gray-700 dark:text-gray-300'
              ]"
              :aria-pressed="showTrend"
              @click="showTrend = true"
            >
              {{ $t('diet-report.chart-trend') }}
            </button>
          </div>
        </div>

        <ClientOnly>
          <!-- The key draws a new chart for the other metric, theme or color -->
          <VueApexCharts
            ref="chartRef"
            :key="`${chartMetric}-${isDark}-${accentColor}`"
            type="area"
            height="250"
            :options="chartOptions"
            :series="graph"
            class="-mb-2"
          />
        </ClientOnly>
      </div>

      <div class="mb-8">
        <div class="mt-6 flow-root">
          <div class="-mx-4 -my-2 overflow-x-auto sm:-mx-6 lg:-mx-8">
            <div class="inline-block min-w-full py-2 align-middle sm:px-6 lg:px-8">
              <div
                class="overflow-hidden shadow-sm ring-1 ring-gray-200 dark:ring-gray-700 sm:rounded-xl"
              >
                <table class="min-w-full divide-y divide-gray-300 dark:divide-gray-600">
                  <thead class="bg-gray-50 dark:bg-gray-950">
                    <tr v-for="headerGroup in table.getHeaderGroups()" :key="headerGroup.id">
                      <th
                        v-for="(header, index) in headerGroup.headers"
                        :key="header.id"
                        :class="[
                          'py-3.5 text-left text-sm font-semibold text-gray-900 dark:text-gray-300 whitespace-nowrap',
                          index === 0 ? 'pl-4 pr-3 sm:pl-6' : 'px-3'
                        ]"
                      >
                        <FlexRender v-if="!header.isPlaceholder" :header="header" />
                      </th>
                    </tr>
                  </thead>
                  <tbody
                    class="divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-900"
                  >
                    <template v-if="table.getRowModel().rows?.length">
                      <tr
                        v-for="row in table.getRowModel().rows"
                        :key="row.id"
                        class="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800"
                        @click="editItem(row.original)"
                      >
                        <td
                          v-for="cell in row.getVisibleCells()"
                          :key="cell.id"
                          :class="[
                            'py-4 text-sm whitespace-nowrap',
                            cell.column.id === 'date'
                              ? 'pl-4 pr-3 sm:pl-6 font-medium text-gray-900 dark:text-gray-300'
                              : 'px-3 font-normal text-gray-500 dark:text-gray-400'
                          ]"
                        >
                          <FlexRender :cell="cell" />
                        </td>
                      </tr>
                    </template>
                    <tr v-else>
                      <td
                        :colspan="columns.length"
                        class="h-24 text-center text-gray-500 dark:text-gray-400"
                      >
                        {{ $t('common.no-entries') }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
        <DataTablePagination :table="table" />
      </div>

      <PrimaryButton :text="$t('common.add')" @click="dialog?.openDialog()" />

      <ModalDialog
        ref="dialog"
        :title="formTitle"
        :loading="isSaving"
        :buttons="[
          { label: $t('common.save'), type: 'submit', visible: true },
          { label: $t('common.delete'), type: 'delete', visible: editedIndex !== -1 },
          { label: $t('common.cancel'), type: 'close', visible: true }
        ]"
        @submit="save"
        @delete="deleteItem"
        @close="close"
      >
        <DateInput v-model="editedItem.date" id-name="date" :label="$t('diet-report.date')" />

        <div v-if="showDayTotalInputs" class="flex gap-4">
          <NumberInput
            v-model.number="editedItem.phe"
            id-name="total-phe"
            :label="$t('diet-report.phe')"
            class="flex-1"
          />
          <NumberInput
            v-model.number="editedItem.kcal"
            id-name="kcal"
            :label="$t('common.total-kcal')"
            class="flex-1"
          />
        </div>
        <!-- Days with a log: totals are derived from the items, so they are
             read-only (the server recomputes them on every item operation) -->
        <div v-else class="flex gap-4 text-gray-600 dark:text-gray-400 mt-5 mb-4">
          <span class="flex-1 ml-1"
            >{{ formatNumber(editedItem.phe || 0) }} mg Phe {{ $t('app.total') }}</span
          >
          <span class="flex-1 ml-1">
            <template v-if="editedItem.kcal != null"
              >{{ formatNumber(editedItem.kcal) }} kcal {{ $t('app.total') }}</template
            >
          </span>
        </div>

        <div
          v-if="editedItem.log"
          class="flex justify-between items-center"
          :class="editedItem.log.length > 0 ? '-mb-3' : 'mb-3'"
        >
          <h4 class="text-sm font-medium text-gray-900 dark:text-white">
            {{ $t('diary.title') }}
          </h4>
          <SecondaryButton :text="$t('common.add')" class="mr-0! mb-0!" @click="openAddLogItem" />
        </div>

        <!-- Hidden while the log is empty so a manual day shows only the header line -->
        <DataTable
          v-if="editedItem.log && editedItem.log.length > 0"
          :headers="tableHeaders2"
          class="mb-3"
        >
          <tr
            v-for="(item, index) in editedItem.log"
            :key="index"
            class="cursor-pointer"
            @click="editLogItem(item, index)"
          >
            <td class="py-4 pl-4 pr-3 text-sm font-medium text-gray-900 dark:text-gray-300 sm:pl-6">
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
            <td class="whitespace-nowrap px-3 py-4 text-sm text-gray-500 dark:text-gray-400">
              {{ formatNumber(item.phe) }}
            </td>
            <td class="whitespace-nowrap px-3 py-4 text-sm text-gray-500 dark:text-gray-400">
              {{ formatNumber(item.kcal) }}
            </td>
          </tr>
        </DataTable>

        <div class="flex items-center mb-2">
          <ToggleSwitch
            id="day-incomplete"
            v-model="editedItem.incomplete"
            small
            aria-labelledby="day-incomplete-label"
          />
          <span
            id="day-incomplete-label"
            class="ml-3 text-sm font-medium text-gray-900 dark:text-gray-300 cursor-pointer"
            @click="editedItem.incomplete = !editedItem.incomplete"
          >
            {{ $t('diet-report.day-incomplete') }}
          </span>
        </div>

        <!-- Nested inside the day dialog (not a sibling) so headlessui's inject-based
             dialog stack registers it: the day dialog then ignores Esc/outside clicks
             while this one is on top, instead of closing itself in the background. -->
        <DiaryEntryDialog ref="logDialog" :save="saveLogItem" @delete="deleteLogItem" />
      </ModalDialog>

      <SecondaryButton :text="$t('diet-report.export-food')" @click="exportAllFoodItems" />
      <SecondaryButton :text="$t('diet-report.export-days')" @click="exportDailyPheTotals" />

      <p v-if="!license" class="mt-3 text-sm">
        <NuxtLink :to="$localePath('settings')">
          <LucideBadgeMinus class="h-5 w-5 inline-block mr-1" aria-hidden="true" />
          {{ $t('app.diary-limited') }}
        </NuxtLink>
      </p>
      <p v-if="license" class="mt-3 text-sm">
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
</style>
