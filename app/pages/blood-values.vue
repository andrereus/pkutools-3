<script setup lang="ts">
import { useStore, type LabValue, type Listed } from '../stores/index'
import { format, parseISO, formatISO, subMonths, type Locale } from 'date-fns'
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
import { h, ref, computed } from 'vue'
import { LucideStickyNote } from '@lucide/vue'
import { dataTableFeatures, valueUpdater } from '@/lib/table-utils'
import DataTableColumnHeader from '@/components/DataTableColumnHeader.vue'
import DataTablePagination from '@/components/DataTablePagination.vue'
import type ModalDialog from '../components/ModalDialog.vue'
import type { FieldValue } from '../types/form'

type ListedLabValue = Listed<LabValue>
type Analyte = 'phe' | 'tyrosine'
type YAxisAnnotation = NonNullable<NonNullable<ApexOptions['annotations']>['yaxis']>[number]

// The reading in the dialog. Its number fields hold what the inputs send.
interface EditedLabValue {
  date: string
  phe?: FieldValue
  tyrosine?: FieldValue
  note?: string | null
}

// The periods offered for the summary and the charts. 'all' has no cutoff.
type Period = '1m' | '3m' | '6m' | 'all'
const PERIOD_MONTHS: Partial<Record<Period, number>> = { '1m': 1, '3m': 3, '6m': 6 }

const store = useStore()
const { accentColor, accentPalette } = useAccentColor()
const { t, locale: i18nLocale } = useI18n()
const { formatNumber, formatChartNumber } = useNumberFormat()
const dialog = ref<InstanceType<typeof ModalDialog> | null>(null)
const notifications = useNotifications()
const confirm = useConfirm()
const { isPremium, isPremiumAI } = useLicense()
const { saveLabValue, updateLabValue, deleteLabValue } = useApi()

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

// Reactive state
const editedIndex = ref(-1)
const editedKey = ref<string | null>(null)

const defaultItem: EditedLabValue = {
  date: format(new Date(), 'yyyy-MM-dd'),
  phe: null,
  tyrosine: null,
  note: null
}

const editedItem = ref<EditedLabValue>({ ...defaultItem })

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)
const labValuesLoading = useUserDataLoading(() => store.labValuesLoaded && store.settingsLoaded)
const labValues = computed(() => store.labValues)
const settings = computed(() => store.settings)

// Date range for the averages card and the charts, mirroring the diet report's
// range buttons. Blood tests are infrequent, so the steps are 1M/3M/6M/ALL (no
// weekly options). A range counts back from the newest reading, so it holds the
// latest readings even after a long gap between tests.
const period = ref<Period>('all')
const PERIODS = ['1m', '3m', '6m', 'all'] as const
const PERIOD_LABELS = computed((): Record<Period, string> => ({
  '1m': t('common.period-1m'),
  '3m': t('common.period-3m'),
  '6m': t('common.period-6m'),
  all: t('common.period-all')
}))

const sortedLabDates = computed(() =>
  labValues.value.map((o) => parseISO(o.date)).sort((a, b) => a.getTime() - b.getTime())
)
const oldestLabDate = computed(() => sortedLabDates.value[0] ?? new Date())
const newestLabDate = computed(
  () => sortedLabDates.value[sortedLabDates.value.length - 1] ?? new Date()
)

const periodLabValues = computed(() => {
  const months = PERIOD_MONTHS[period.value]
  if (!months) return labValues.value
  const cutoff = subMonths(newestLabDate.value, months)
  return labValues.value.filter((o) => parseISO(o.date) >= cutoff)
})

// Average and target-range counts for one analyte over the given readings.
// Returns null when there are no readings (e.g. none fall in the selected period).
// Partial ranges are supported (e.g. only a minimum, as is common for tyrosine).
const rangeStats = (list: LabValue[], key: Analyte, min: number | null, max: number | null) => {
  const withVal = list.filter((o) => o[key] != null)
  const total = withVal.length
  if (total === 0) return null
  const status = (v: number) =>
    max != null && v > max ? 'above' : min != null && v < min ? 'below' : 'in'
  let inRange = 0
  let above = 0
  let below = 0
  let last: LabValue | null = null
  let sum = 0
  for (const o of withVal) {
    // Filtered above, so the value is there.
    const v = o[key]!
    sum += v
    const s = status(v)
    if (s === 'above') above++
    else if (s === 'below') below++
    else inRange++
    if (!last || parseISO(o.date) > parseISO(last.date)) last = o
  }
  // One decimal in mg/dL; µmol/L readings are whole numbers, and so is their average.
  const factor = settings.value.labUnit === 'mgdl' ? 10 : 1
  const avg = Math.round((sum / total) * factor) / factor
  // The loop ran at least once and set `last`, which has the value.
  const lastVal = last![key]!
  return {
    total,
    inRange,
    above,
    below,
    avg,
    avgStatus: status(avg),
    lastVal,
    lastStatus: status(lastVal)
  }
}

// The target as text: a range, or the one bound that is set.
const targetText = (min: number | null, max: number | null) =>
  min != null && max != null ? `${min}–${max}` : min != null ? `≥ ${min}` : `≤ ${max}`

// One block per analyte that has a target set and at least one reading ever, so
// the card stays visible even when the chosen period has no readings. `stats` is then null and the block shows a "no readings" note.
const summaryBlocks = computed(() => {
  const unit = settings.value.labUnit === 'mgdl' ? 'mg/dL' : 'µmol/L'
  const make = (key: Analyte, label: string, min: number | null, max: number | null) => {
    if (min == null && max == null) return null
    if (!labValues.value.some((o) => o[key] != null)) return null
    return {
      key,
      label,
      unit,
      min,
      max,
      target: targetText(min, max),
      stats: rangeStats(periodLabValues.value, key, min, max)
    }
  }
  return [
    make(
      'phe',
      t('blood-values.phe-header'),
      settings.value.bloodPheMin,
      settings.value.bloodPheMax
    ),
    make(
      'tyrosine',
      t('blood-values.tyrosine-header'),
      settings.value.bloodTyrMin,
      settings.value.bloodTyrMax
    )
  ].filter((block) => block !== null)
})

const statusArrow = (s: string) => (s === 'above' ? '▲' : s === 'below' ? '▼' : '✓')
const statusClass = (s: string) =>
  s === 'above'
    ? 'text-red-600 dark:text-red-400'
    : s === 'below'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-green-600 dark:text-green-400'

const license = computed(() => isPremium.value)

const formTitle = computed(() => {
  return editedIndex.value === -1 ? t('common.add') : t('common.edit')
})

const getlocalDate = (date: string) => {
  if (date) {
    const locales: Record<string, Locale> = { enUS, de, fr, es }
    return format(parseISO(date), 'eee P', { locale: locales[i18nLocale.value] })
  } else {
    return ''
  }
}

// Table state — newest readings first by default
const sorting = ref<SortingState>([{ id: 'date', desc: true }])
const columnFilters = ref<ColumnFiltersState>([])
const columnVisibility = ref<ColumnVisibilityState>({})

// The header component is generic over the row type, which h() can't work out
// on its own, so the type is named here.
const ColumnHeader = DataTableColumnHeader<ListedLabValue, CellData>

// Column definitions
const columns: ColumnDef<typeof dataTableFeatures, ListedLabValue>[] = [
  {
    accessorKey: 'date',
    header: ({ column }) => {
      return h(ColumnHeader, {
        column: column,
        title: t('blood-values.date')
      })
    },
    cell: ({ row }) => {
      const { date, note } = row.original
      return h('div', [
        getlocalDate(date),
        note
          ? h(
              'span',
              {
                class:
                  'inline-flex items-center align-middle rounded-full bg-sky-100 px-2 py-1 text-xs font-medium text-sky-800 dark:bg-sky-900/30 dark:text-sky-300 ml-1',
                title: note
              },
              [h(LucideStickyNote, { class: 'h-3.5 w-3.5' })]
            )
          : null
      ])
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
        title: t('blood-values.phe-header')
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
    accessorKey: 'tyrosine',
    header: ({ column }) => {
      return h(ColumnHeader, {
        column: column,
        title: t('blood-values.tyrosine-header')
      })
    },
    cell: ({ row }) => {
      return h('div', formatNumber(row.getValue('tyrosine')))
    },
    sortFn: (rowA, rowB) => {
      const tyrA = rowA.original.tyrosine ?? 0
      const tyrB = rowB.original.tyrosine ?? 0
      return tyrA - tyrB
    }
  }
]

// Table instance
const table = useTable({
  features: dataTableFeatures,
  data: labValues,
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

const graph = computed(() => {
  const newLabValues = labValues.value
  const chartLabValues = newLabValues
    .map((obj) => {
      return { x: obj.date, y: obj.phe }
    })
    .sort((a, b) => {
      return parseISO(a.x).getTime() - parseISO(b.x).getTime()
    })
  return [
    {
      name: t('blood-values.phe-header'),
      data: chartLabValues
    }
  ]
})

const graphTyrosine = computed(() => {
  const newLabValues = labValues.value
  const chartTyrosineValues = newLabValues
    .map((obj) => {
      return { x: obj.date, y: obj.tyrosine }
    })
    .sort((a, b) => {
      return parseISO(a.x).getTime() - parseISO(b.x).getTime()
    })
  return [
    {
      name: t('blood-values.tyrosine-header'),
      data: chartTyrosineValues
    }
  ]
})

// Therapeutic blood Phe target range (from settings): a shaded band between the
// two bounds with a dotted boundary line for each bound that is set (the dotted
// lines match the maxPhe line in the diet report).
const pheRangeAnnotations = computed(() => {
  const min = settings.value.bloodPheMin
  const max = settings.value.bloodPheMax
  const color = accentPalette.value.primary
  const dottedLine = (y: number) => ({ y, borderWidth: 2, borderColor: color, strokeDashArray: 6 })
  const annotations: YAxisAnnotation[] = []
  if (min != null && max != null) {
    annotations.push({ y: min, y2: max, fillColor: color, opacity: 0.1, borderWidth: 0 })
  }
  if (min != null) annotations.push(dottedLine(min))
  if (max != null) annotations.push(dottedLine(max))
  return annotations
})

// Upper bound for the Phe chart's y-axis: large enough that the target lines are
// always visible, even when every reading sits below (or above) the range.
const pheYAxisMax = computed(() => {
  const phes = labValues.value.map((o) => o.phe).filter((v) => v != null)
  const dataMax = phes.length ? Math.max(...phes) : 0
  const targetTop = Math.max(settings.value.bloodPheMin ?? 0, settings.value.bloodPheMax ?? 0)
  const top = Math.max(dataMax, targetTop)
  return top > 0 ? Math.ceil(top * 1.1) : undefined
})

// Tyrosine target range — same treatment as Phe (shaded band + dotted boundary
// lines).
const tyrosineRangeAnnotations = computed(() => {
  const min = settings.value.bloodTyrMin
  const max = settings.value.bloodTyrMax
  const color = accentPalette.value.primary
  const dottedLine = (y: number) => ({ y, borderWidth: 2, borderColor: color, strokeDashArray: 6 })
  const annotations: YAxisAnnotation[] = []
  if (min != null && max != null) {
    annotations.push({ y: min, y2: max, fillColor: color, opacity: 0.1, borderWidth: 0 })
  }
  if (min != null) annotations.push(dottedLine(min))
  if (max != null) annotations.push(dottedLine(max))
  return annotations
})

const tyrosineYAxisMax = computed(() => {
  const tyrs = labValues.value.map((o) => o.tyrosine).filter((v) => v != null)
  const dataMax = tyrs.length ? Math.max(...tyrs) : 0
  const targetTop = Math.max(settings.value.bloodTyrMin ?? 0, settings.value.bloodTyrMax ?? 0)
  const top = Math.max(dataMax, targetTop)
  return top > 0 ? Math.ceil(top * 1.1) : undefined
})

const pheChart = ref<InstanceType<typeof VueApexCharts> | null>(null)
const tyrosineChart = ref<InstanceType<typeof VueApexCharts> | null>(null)
// Which chart is shown. Starts on Phe at every visit.
const shownChart = ref<Analyte>('phe')
// The Phe/Tyr switch only appears once there is a tyrosine reading.
const hasTyrosine = computed(() => labValues.value.some((o) => o.tyrosine != null))

// X-axis window for the current period, applied in the chart options so a fresh
// render (mount, new reading, theme toggle) already starts at the right zoom.
// 'all' returns {} to keep ApexCharts' default padding.
const chartXAxisRange = computed((): { min?: number; max?: number } => {
  const months = PERIOD_MONTHS[period.value]
  if (!months) return {}
  return {
    min: subMonths(newestLabDate.value, months).getTime(),
    max: newestLabDate.value.getTime()
  }
})

// Switch period by panning the existing charts with zoomX (as the diet report
// does), so they aren't torn down and re-rendered. 'all' zooms to the full data
// extent so the reset actually applies — updateOptions merges, so an omitted
// min/max would leave the previous window stuck.
const setPeriod = (p: Period) => {
  period.value = p
  const months = PERIOD_MONTHS[p]
  const min = months
    ? subMonths(newestLabDate.value, months).getTime()
    : oldestLabDate.value.getTime()
  const max = newestLabDate.value.getTime()
  pheChart.value?.chart?.zoomX(min, max)
  tyrosineChart.value?.chart?.zoomX(min, max)
}

// Force a full chart re-render (instead of an in-place update) whenever the
// data, target range or theme changes. ApexCharts does not reliably recompute
// its yaxis scale or reposition yaxis annotations on a series/options update,
// so without this the chart keeps the old scale and target band until refresh.
const pheChartKey = computed(
  () =>
    `phe-${isDark.value}-${accentColor.value}-${settings.value.bloodPheMin}-${settings.value.bloodPheMax}-` +
    labValues.value.map((o) => `${o.date}:${o.phe}`).join(',')
)

const tyrosineChartKey = computed(
  () =>
    `tyrosine-${isDark.value}-${accentColor.value}-${settings.value.bloodTyrMin}-${settings.value.bloodTyrMax}-` +
    labValues.value.map((o) => `${o.date}:${o.tyrosine}`).join(',')
)

const chartOptions = computed((): ApexOptions => {
  const en = enChart
  const de = deChart
  const fr = frChart
  const es = esChart
  return {
    annotations: {
      yaxis: pheRangeAnnotations.value
    },
    chart: {
      locales: [en, de, fr, es],
      defaultLocale: i18nLocale.value,
      toolbar: {
        export: {
          csv: {
            filename: 'PKU Tools - Chart Data',
            headerCategory: 'Date',
            headerValue: 'Phe'
          },
          svg: {
            filename: 'PKU Tools - Chart'
          },
          png: {
            filename: 'PKU Tools - Chart'
          }
        }
      },
      zoom: {
        enabled: false
      },
      background: 'transparent'
    },
    stroke: {
      curve: 'smooth',
      width: 2
    },
    markers: {
      size: 1
    },
    grid: {
      show: false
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
      max: pheYAxisMax.value,
      labels: { formatter: formatChartNumber }
    },
    tooltip: {
      y: { formatter: formatChartNumber }
    },
    theme: {
      mode: isDark.value ? 'dark' : 'light'
    },
    fill: { opacity: 1 },
    colors: [accentPalette.value.primary]
  }
})

const chartOptionsTyrosine = computed((): ApexOptions => {
  const en = enChart
  const de = deChart
  const fr = frChart
  const es = esChart
  return {
    annotations: {
      yaxis: tyrosineRangeAnnotations.value
    },
    chart: {
      locales: [en, de, fr, es],
      defaultLocale: i18nLocale.value,
      toolbar: {
        export: {
          csv: {
            filename: 'PKU Tools - Chart Data (Tyrosine)',
            headerCategory: 'Date',
            headerValue: t('blood-values.tyrosine-header')
          },
          svg: {
            filename: 'PKU Tools - Chart (Tyrosine)'
          },
          png: {
            filename: 'PKU Tools - Chart (Tyrosine)'
          }
        }
      },
      zoom: {
        enabled: false
      },
      background: 'transparent'
    },
    stroke: {
      curve: 'smooth',
      width: 2
    },
    markers: {
      size: 1
    },
    grid: {
      show: false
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
      max: tyrosineYAxisMax.value,
      labels: { formatter: formatChartNumber }
    },
    tooltip: {
      y: { formatter: formatChartNumber }
    },
    theme: {
      mode: isDark.value ? 'dark' : 'light'
    },
    fill: { opacity: 1 },
    colors: [accentPalette.value.primary]
  }
})

// Methods

const editItem = (item: ListedLabValue) => {
  editedIndex.value = labValues.value.indexOf(item)
  editedKey.value = item['.key']
  editedItem.value = JSON.parse(JSON.stringify(item))
  dialog.value?.openDialog()
}

const deleteItem = async () => {
  // Capture values before closing (needed for API call and undo). Delete is
  // only offered for a stored reading, so there is a key.
  const entryKey = editedKey.value!
  const deletedItem: ListedLabValue = JSON.parse(
    JSON.stringify(labValues.value.find((item) => item['.key'] === entryKey))
  )

  // Close dialog immediately for instant feedback
  close()

  try {
    await deleteLabValue({
      entryKey: entryKey
    })

    notifications.success(t('blood-values.item-deleted'), {
      undoAction: async () => {
        try {
          // Restore the item by adding it back via save API
          // A stored 0 comes back empty, as an edit saves it: blood values
          // are positive or not there
          await saveLabValue({
            date: deletedItem.date,
            phe: deletedItem.phe || null,
            tyrosine: deletedItem.tyrosine || null,
            note: deletedItem.note || null,
            createdAt: deletedItem.createdAt,
            updatedAt: deletedItem.updatedAt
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
  dialog.value?.closeDialog()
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

  // Check limit before saving (for better UX)
  if (editedIndex.value === -1 && labValues.value.length >= 30 && !isPremium.value) {
    notifications.error(t('app.limit'))
    return
  }

  // Capture state (needed to determine if editing or adding)
  const isEditing = editedIndex.value > -1
  const entryKey = editedKey.value
  const entryDate = editedItem.value.date
  const entryPhe = editedItem.value.phe ? Number(editedItem.value.phe) : null
  const entryTyrosine = editedItem.value.tyrosine ? Number(editedItem.value.tyrosine) : null
  const entryNote = editedItem.value.note?.trim() || null

  // Empty and 0 both count as not entered; a reading needs Phe or tyrosine
  if (entryPhe === null && entryTyrosine === null) {
    notifications.error(t('blood-values.phe-or-tyrosine-required'))
    return
  }

  isSaving.value = true
  try {
    if (isEditing && entryKey) {
      // Update existing entry - validates server-side with Zod
      await updateLabValue({
        entryKey: entryKey,
        date: entryDate,
        phe: entryPhe,
        tyrosine: entryTyrosine,
        note: entryNote
      })
    } else {
      // Add new entry
      await saveLabValue({
        date: entryDate,
        phe: entryPhe,
        tyrosine: entryTyrosine,
        note: entryNote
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

const escapeCSV = (value: string | number | null | undefined) => {
  if (value === null || value === undefined) return ''
  return `"${value.toString().replace(/"/g, '""')}"`
}

const exportLabValues = async () => {
  const r = await confirm.confirm({
    title: t('blood-values.export'),
    message: t('common.export-description'),
    confirmLabel: t('common.export'),
    cancelLabel: t('common.cancel'),
    variant: 'default'
  })
  if (r === true) {
    let csvContent = 'data:text/csv;charset=utf-8,'
    csvContent += 'Date,Phe,Tyr,Note\n'

    labValues.value.forEach((entry) => {
      const date = formatISO(parseISO(entry.date), { representation: 'date' })
      const row =
        [
          escapeCSV(date),
          escapeCSV(entry.phe),
          escapeCSV(entry.tyrosine),
          escapeCSV(entry.note || '')
        ].join(',') + '\n'
      csvContent += row
    })
    triggerDownload(csvContent)
  }
}

const triggerDownload = (csvContent: string) => {
  const encodedUri = encodeURI(csvContent)
  const link = document.createElement('a')
  link.setAttribute('href', encodedUri)
  link.setAttribute('download', t('blood-values.export-filename') + '.csv')
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

definePageMeta({
  i18n: {
    paths: {
      en: '/blood-values',
      de: '/blutwerte',
      es: '/valores-sangre',
      fr: '/valeurs-sanguines'
    }
  }
})

useSeoMeta({
  title: () => t('blood-values.title'),
  description: () => t('blood-values.description')
})

defineOgImage('Default', {
  title: () => t('blood-values.title') + ' - PKU Tools',
  description: () => t('blood-values.description')
})
</script>

<template>
  <div>
    <header>
      <PageHeader :title="$t('blood-values.title')" />
    </header>

    <!-- Placeholder in the shape of the range picker, averages card, chart and table -->
    <div v-if="labValuesLoading" aria-hidden="true" class="animate-pulse">
      <div class="mb-4 h-7 w-52 rounded-lg bg-black/5 dark:bg-white/10" />
      <div
        class="mb-6 h-40 sm:h-42 rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
      />
      <div class="mb-6 h-64 rounded-xl bg-black/5 dark:bg-white/10" />
      <div class="space-y-3">
        <div v-for="n in 3" :key="n" class="h-12 rounded-lg bg-black/5 dark:bg-white/10" />
      </div>
    </div>

    <!-- Hidden rather than left out while loading, so the server-rendered page
         keeps the intro -->
    <div v-if="!userIsAuthenticated" v-show="!labValuesLoading">
      <p class="text-gray-600 dark:text-gray-400 mb-6">{{ $t('blood-values.description') }}</p>
      <NuxtLink
        type="button"
        :to="$localePath('sign-in')"
        class="rounded-full bg-black/5 dark:bg-white/15 px-3 py-1.5 text-sm font-semibold text-gray-900 dark:text-gray-300 shadow-xs hover:bg-black/10 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 mr-3 mb-6"
      >
        {{ $t('sign-in.title') }}
      </NuxtLink>
    </div>

    <div v-else-if="!labValuesLoading">
      <div v-if="summaryBlocks.length || labValues.length >= 2" class="flex gap-2 mb-4">
        <button
          v-for="p in PERIODS"
          :key="p"
          type="button"
          :class="[
            'px-3 py-1 text-sm rounded-lg',
            period === p ? 'bg-black/5 dark:bg-white/15' : 'text-gray-700 dark:text-gray-300'
          ]"
          :aria-pressed="period === p"
          @click="setPeriod(p)"
        >
          {{ PERIOD_LABELS[p] }}
        </button>
      </div>

      <!-- Text styled like the diary's progress card -->
      <div
        v-if="summaryBlocks.length"
        class="mb-6 py-4 px-3 sm:py-6 rounded-xl bg-white dark:bg-gray-900 shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
      >
        <h3
          class="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
        >
          {{ $t('blood-values.averages') }}
        </h3>
        <div class="grid gap-4 text-sm font-medium sm:grid-cols-2 sm:gap-6">
          <div v-for="block in summaryBlocks" :key="block.key">
            <div class="flex justify-between gap-x-2">
              <span class="text-gray-900 dark:text-gray-300">{{ block.label }}</span>
              <span v-if="block.stats" class="text-gray-500 dark:text-gray-400">
                {{ block.stats.total }} {{ $t('blood-values.readings') }}
              </span>
            </div>
            <template v-if="block.stats">
              <div class="flex flex-wrap justify-between gap-x-2">
                <span class="text-gray-900 dark:text-gray-300">
                  ∅ {{ formatNumber(block.stats.avg) }} {{ block.unit }}
                  <span :class="statusClass(block.stats.avgStatus)">
                    {{ statusArrow(block.stats.avgStatus) }}
                  </span>
                </span>
                <span class="text-gray-500 dark:text-gray-400">
                  {{ $t('blood-values.target-range') }} {{ formatNumber(block.target) }}
                  {{ block.unit }}
                </span>
              </div>
              <TargetBar :value="block.stats.avg" :min="block.min" :max="block.max" />
              <div class="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-gray-500 dark:text-gray-400">
                <span>{{ block.stats.inRange }} {{ $t('blood-values.in-range') }}</span>
                <span v-if="block.stats.below">
                  ▼ {{ block.stats.below }} {{ $t('blood-values.below-target') }}
                </span>
                <span v-if="block.stats.above">
                  ▲ {{ block.stats.above }} {{ $t('blood-values.above-target') }}
                </span>
                <span :class="statusClass(block.stats.lastStatus)">
                  {{ $t('blood-values.last-reading') }}: {{ formatNumber(block.stats.lastVal) }}
                  {{ block.unit }}
                  {{ statusArrow(block.stats.lastStatus) }}
                </span>
              </div>
            </template>
            <p v-else class="text-gray-500 dark:text-gray-400">
              {{ $t('blood-values.no-readings-period') }}
            </p>
          </div>
        </div>
      </div>

      <p v-if="labValues.length < 2" class="mb-6">{{ $t('blood-values.chart-info') }}</p>

      <ClientOnly>
        <div v-if="labValues.length >= 2">
          <div v-if="hasTyrosine" class="flex gap-1 mb-4">
            <button
              v-for="a in ['phe', 'tyrosine'] as const"
              :key="a"
              type="button"
              :class="[
                'px-3 py-1 text-sm rounded-lg',
                shownChart === a
                  ? 'bg-black/5 dark:bg-white/15'
                  : 'text-gray-700 dark:text-gray-300'
              ]"
              :aria-pressed="shownChart === a"
              @click="shownChart = a"
            >
              {{ $t(a === 'phe' ? 'blood-values.phe-header' : 'blood-values.tyrosine-header') }}
            </button>
          </div>
          <p v-else class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            {{ $t('blood-values.phe-header') }}
          </p>
          <VueApexCharts
            v-if="shownChart === 'phe' || !hasTyrosine"
            ref="pheChart"
            :key="pheChartKey"
            type="line"
            height="250"
            :options="chartOptions"
            :series="graph"
            class="-mb-2"
          />
          <VueApexCharts
            v-else
            ref="tyrosineChart"
            :key="tyrosineChartKey"
            type="line"
            height="250"
            :options="chartOptionsTyrosine"
            :series="graphTyrosine"
            class="-mb-2"
          />
        </div>
      </ClientOnly>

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
        <NoteInput v-model="editedItem.note">
          <DateInput v-model="editedItem.date" id-name="date" :label="$t('blood-values.date')" />
        </NoteInput>

        <!-- items-end keeps the inputs aligned when one label wraps -->
        <div class="grid grid-cols-2 items-end gap-x-4">
          <NumberInput
            v-model.number="editedItem.phe"
            id-name="phe"
            :label="
              $t('blood-values.phe-header') +
              (settings.labUnit === 'mgdl' ? ' (mg/dL)' : ' (µmol/L)')
            "
          />

          <NumberInput
            v-model.number="editedItem.tyrosine"
            id-name="tyrosine"
            :label="
              $t('blood-values.tyrosine') + (settings.labUnit === 'mgdl' ? ' (mg/dL)' : ' (µmol/L)')
            "
          />
        </div>

        <p class="text-sm mt-4">{{ $t('blood-values.unit-info') }}</p>
      </ModalDialog>

      <SecondaryButton v-if="license" :text="$t('blood-values.export')" @click="exportLabValues" />

      <p v-if="!license" class="mt-3 text-sm">
        <NuxtLink :to="$localePath('settings')">
          <LucideBadgeMinus class="h-5 w-5 inline-block mr-1" aria-hidden="true" />
          {{ $t('app.blood-values-limited') }}
        </NuxtLink>
      </p>
      <p v-if="license" class="mt-3 text-sm">
        <LucideBadgeCheck class="h-5 w-5 text-sky-500 inline-block mr-1" aria-hidden="true" />
        {{ isPremiumAI ? $t('app.unlimited-ai') : $t('app.unlimited') }}
      </p>
    </div>
  </div>
</template>
