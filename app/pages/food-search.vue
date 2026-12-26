<script setup lang="ts">
import { useStore } from '../stores/index'
import { format } from 'date-fns'
import type ModalDialog from '../components/ModalDialog.vue'
import type { AddedFrom, FoodNutrients, FoodSource, NewDiaryFoodItem } from '../composables/useApi'
import {
  roundReference,
  scaleToWeight,
  scaleOptional,
  isReported,
  parseReference
} from '../utils/nutrition'
import type { FieldValue } from '../types/form'
import { dayQuery } from '../utils/diary-day'
import { createFoodSearch, type FoodSearch, type WordSearch } from '../utils/food-search'

// The nutrient fields both reference databases ship, null where a database
// has no value.
interface ReferenceNutrients {
  protein: number | null
  fat: number | null
  carbs: number | null
  sugar: number | null
  fiber: number | null
  salt: number | null
}

// Rows of the static files in public/data. Phe is in g per 100 g.
interface UsdaFood extends ReferenceNutrients {
  id: number
  en: string
  de: string
  es: string
  fr: string
  emoji: string
  phe: number
  kcal: number
}

interface BlsFood extends ReferenceNutrients {
  id: string
  name: string
  emoji: string
  phe: number
  kcal: number
}

// One search result: a reference database food or an own food.
interface SearchFood {
  name: string
  emoji?: string | null
  icon?: string | null
  phe: number
  kcal?: number
  note?: string | null
  nutrients: FoodNutrients | null
  factor?: number | null
  // Only a reference database has this; the list badges it.
  source?: 'usda' | 'bls'
  sourceId: string | null
  // Where an own food's values came from, kept apart from `source`.
  valueSource?: FoodSource | null
  materiallyEdited?: boolean
  isOwnFood: boolean
}

const store = useStore()
const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()
const { formatNumber } = useNumberFormat()
const dialog = ref<InstanceType<typeof ModalDialog> | null>(null)
const localePath = useLocalePath()
const notifications = useNotifications()
const { addFoodItemToDiary } = useApi()
const { ensureEmojiForLogEntry } = useFoodEmoji()

// Reactive state
// A search started elsewhere, such as the landing page, arrives as ?q=
const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
// The text the results are for: the last search run, so the results stay while
// the next one is typed
const searchedText = ref('')
const phe = ref<number | null>(null)
const weight = ref<FieldValue>(100)
const name = ref('')
const emoji = ref<string | null>('🌱')
const icon = ref<string | null>(null)
const advancedFood = ref<SearchFood[] | null>(null)
// Single words to search instead, offered when a search found nothing
const wordSearches = ref<WordSearch[]>([])
const visibleCount = ref(100)
const loading = ref(false)
const foodSearch = shallowRef<FoodSearch<SearchFood> | null>(null)
// The names in the index, for the suggestions under the search box
const suggestionNames = shallowRef<string[]>([])
const cachedStaticFood = ref<SearchFood[] | null>(null)
const nutrients = ref<FoodNutrients | null>(null)
// Where the selected food's values originally came from. For an own food that
// is the origin recorded when it was saved — a barcode, a label, a
// hand-entered number — not the list it was picked from.
const foodSource = ref<FoodSource | null>(null)
const foodSourceId = ref<string | null>(null)
const foodFactor = ref<number | null>(null)
const foodAddedFrom = ref<AddedFrom | null>(null)
const foodMateriallyEdited = ref(false)

// Source filter (all on by default, resets on every visit)
const showUsda = ref(true)
const showBls = ref(true)
const showOwn = ref(true)
const sourceRefs = { usda: showUsda, bls: showBls, own: showOwn }
type SourceKey = keyof typeof sourceRefs
const isSaving = ref(false)
// Own foods from older app versions have no kcal.
const kcalReference = ref<number | null | undefined>(null)
const selectedDate = ref(format(new Date(), 'yyyy-MM-dd'))
const note = ref<string | null>(null)

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)
const ownFood = computed(() => store.ownFood)

// Sources the filter offers; pills only appear when a source has content
const visibleSources = computed(() => {
  const sources: { key: SourceKey; label: string }[] = [
    { key: 'usda', label: 'USDA' },
    { key: 'bls', label: 'BLS' }
  ]
  if (ownFood.value.length > 0) sources.push({ key: 'own', label: t('food-search.own-food') })
  return sources
})

// The AI Calculator opens with the searched text as its description
const aiCalculatorPath = computed(() =>
  localePath({ name: 'ai-calculator', query: { text: searchedText.value } })
)

// Rendering thousands of rows at once freezes the page, so only a slice is mounted
const visibleFood = computed(() =>
  advancedFood.value ? advancedFood.value.slice(0, visibleCount.value) : []
)

const tableHeaders = computed(() => [
  { key: 'food', title: t('common.food') },
  { key: 'phe', title: t('common.phe') },
  { key: 'kcal', title: t('common.kcal') }
])

// Methods
const loadItem = (item: SearchFood) => {
  name.value = item.name
  emoji.value = item.emoji || null
  icon.value = item.icon !== undefined ? item.icon : null
  phe.value = item.phe
  weight.value = 100
  kcalReference.value = item.kcal
  nutrients.value = item.nutrients || null
  // The values' original source: for an own food it travels in `valueSource`
  // (the list reads `source` only for the BLS/USDA badge), for a reference
  // database it is the database itself.
  foodSource.value = item.valueSource || item.source || null
  foodSourceId.value = item.sourceId || null
  foodFactor.value = item.factor ?? null
  foodMateriallyEdited.value = item.materiallyEdited === true
  // Which list it was picked from, kept apart from where the values came from
  foodAddedFrom.value = item.isOwnFood ? 'own-food' : null
  note.value = item.note || null
  selectedDate.value = format(new Date(), 'yyyy-MM-dd')
  dialog.value?.openDialog()
}

const calculatePhe = () => scaleToWeight(Number(phe.value), Number(weight.value))

const calculateKcal = () => scaleOptional(parseReference(kcalReference.value), Number(weight.value))

// What the details rows describe. A reference database has no source row:
// it is badged in the list above and named in the search info below it.
const selectedFoodDetails = computed(() => ({
  nutrients: nutrients.value,
  source: foodSource.value,
  sourceId: foodSourceId.value,
  materiallyEdited: foodMateriallyEdited.value,
  factor: foodFactor.value
}))

const save = async () => {
  if (!store.user || store.settings.healthDataConsent !== true) {
    notifications.error(t('health-consent.no-consent'))
    return
  }

  // Sources publish different subsets, and missing values are left out rather
  // than stored as null
  const storedNutrients = nutrients.value
    ? Object.fromEntries(Object.entries(nutrients.value).filter(([, value]) => isReported(value)))
    : null

  let logEntry: NewDiaryFoodItem = {
    name: name.value,
    emoji: emoji.value || null,
    icon: icon.value || null,
    pheReference: phe.value,
    kcalReference: parseReference(kcalReference.value),
    weight: Number(weight.value),
    phe: calculatePhe(),
    kcal: calculateKcal(),
    note: note.value && note.value.trim() !== '' ? note.value.trim() : null,
    source: foodSource.value,
    sourceId: foodSourceId.value,
    addedFrom: foodAddedFrom.value,
    factor: foodFactor.value,
    ...(foodMateriallyEdited.value && { materiallyEdited: true }),
    ...(storedNutrients &&
      Object.keys(storedNutrients).length > 0 && {
        nutrients: storedNutrients
      })
  }

  // The day the save started on, for the entry and for the diary it opens
  const entryDate = selectedDate.value

  isSaving.value = true

  // Use server API for all writes - validates with Zod
  try {
    logEntry = await ensureEmojiForLogEntry(logEntry)

    await addFoodItemToDiary({
      date: entryDate,
      ...logEntry
    })
    notifications.success(t('common.saved'))
    // Close dialog and navigate after successful save
    dialog.value?.closeDialog()
    navigateTo(localePath({ name: 'diary', query: dayQuery(entryDate) }))
  } catch (error) {
    console.error('Save error:', error)
  } finally {
    isSaving.value = false
  }
}

// Build the search from cached data, honoring the source filter
const buildFuseIndex = () => {
  if (!cachedStaticFood.value) return

  const food = cachedStaticFood.value
    .filter((item) => (item.source === 'bls' ? showBls.value : showUsda.value))
    .concat(
      showOwn.value
        ? ownFood.value.map((item): SearchFood => ({
            name: item.name,
            icon: item.icon,
            emoji: item.emoji,
            phe: item.phe,
            kcal: item.kcal,
            note: item.note || null,
            // Own foods carry provenance of their own: the calculators and
            // scanners write it when they save one
            nutrients: item.nutrients || null,
            factor: item.factor ?? null,
            sourceId: item.sourceId || null,
            // Kept apart from `source`, which the list reads to badge a
            // reference database
            valueSource: item.source || null,
            materiallyEdited: item.materiallyEdited === true,
            isOwnFood: true
          }))
        : []
    )

  suggestionNames.value = food.map((item) => item.name)
  foodSearch.value = createFoodSearch(
    food,
    (item) => (item.isOwnFood ? 'own' : item.source === 'bls' ? 'bls' : 'usda'),
    locale.value
  )
}

// Load USDA and BLS data once, sharing one request across concurrent calls
let foodDataPromise: Promise<void> | null = null
const loadFoodData = () => {
  if (!foodDataPromise) {
    foodDataPromise = Promise.all([
      $fetch<UsdaFood[]>('/data/usda-phe-kcal.json'),
      // BLS ships one file per locale, each holding only that locale's names
      $fetch<BlsFood[]>(`/data/bls-nutrients-${locale.value}.json`)
    ])
      .then(([usdaData, blsData]) => {
        // Both files store Phe as g/100 g, so × 1000 gives mg. BLS carries up to
        // five decimals there, which a whole-mg rounding would throw away — keep
        // two decimals so the stored reference is the published value.
        const toMgPhe = (value: number) => roundReference(value * 1000)
        // Both files carry the same nutrient fields, null where the database
        // has no value
        const nutrientsOf = (item: ReferenceNutrients): FoodNutrients => ({
          protein: item.protein,
          fat: item.fat,
          carbs: item.carbs,
          sugar: item.sugar,
          fiber: item.fiber,
          salt: item.salt
        })
        const usdaFood = usdaData.map((item): SearchFood => ({
          name: item[locale.value] || item.en,
          emoji: item.emoji,
          phe: toMgPhe(item.phe),
          kcal: item.kcal,
          source: 'usda',
          sourceId: item.id != null ? String(item.id) : null,
          nutrients: nutrientsOf(item),
          isOwnFood: false
        }))
        const blsFood = blsData.map((item): SearchFood => ({
          name: item.name,
          emoji: item.emoji,
          phe: toMgPhe(item.phe),
          kcal: item.kcal,
          source: 'bls',
          sourceId: item.id != null ? String(item.id) : null,
          nutrients: nutrientsOf(item),
          isOwnFood: false
        }))
        cachedStaticFood.value = blsFood.concat(usdaFood)
      })
      .catch((error) => {
        // Allow the next search to retry the download
        foodDataPromise = null
        throw error
      })
  }
  return foodDataPromise
}

// Toggle a source on/off, always keeping at least one active
const toggleSource = (key: SourceKey) => {
  const target = sourceRefs[key]
  const otherActive = visibleSources.value.some((s) => s.key !== key && sourceRefs[s.key].value)
  if (target.value && !otherActive) return
  target.value = !target.value
  buildFuseIndex()
  if (searchedText.value.length >= 2) {
    searchFood(searchedText.value)
  }
}

// Rebuild index when user data changes, and run the search on screen again: a
// search from the address can finish before the own foods have loaded
watch(ownFood, () => {
  if (cachedStaticFood.value) {
    buildFuseIndex()
    if (searchedText.value.length >= 2) searchFood(searchedText.value)
  }
})

// Preload data and index so the first search is instant
onMounted(() => {
  if (search.value) searchFood(search.value.trim())
  loadFoodData()
    .then(() => {
      if (!foodSearch.value) {
        buildFuseIndex()
      }
    })
    .catch(() => {})
})

const searchFood = async (query: string) => {
  searchedText.value = query
  // The address holds the search run last, so coming back to the page shows it
  if ((route.query.q ?? '') !== query) {
    router.replace({ query: { ...route.query, q: query || undefined } })
  }

  // Fuse 7.3+ returns the entire collection for a blank query
  if (query.length < 2) {
    advancedFood.value = null
    loading.value = false
    return
  }

  loading.value = true
  try {
    // Load food data and build index once
    await loadFoodData()
    if (!foodSearch.value) {
      buildFuseIndex()
    }

    // On a slower phone the search can take a moment, so the loading
    // indicator is painted first
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
    // A newer search has taken over
    if (searchedText.value !== query) return

    // Built above, now that the data has loaded.
    const results = foodSearch.value!.search(query)
    visibleCount.value = 100
    advancedFood.value = results
    wordSearches.value = results.length === 0 ? foodSearch.value!.singleWordSearches(query) : []
  } finally {
    if (searchedText.value === query) loading.value = false
  }
}

// An offered word goes into the box and is searched
const searchWord = (word: string) => {
  search.value = word
  searchFood(word)
}

const showMore = () => {
  visibleCount.value += 100
}

// The search runs when the box submits it, not while typing, when its
// suggestions help to finish the text. An emptied box has nothing left to show
// results for.
watch(search, (text) => {
  if (text.trim() === '') searchFood('')
})

definePageMeta({
  i18n: {
    paths: {
      en: '/food-search',
      de: '/lebensmittelsuche',
      es: '/busqueda-de-alimentos',
      fr: '/recherche-alimentaire'
    }
  }
})

useSeoMeta({
  title: () => t('food-search.title'),
  description: () => t('food-search.description')
})

defineOgImage('Default', {
  title: () => t('food-search.title') + ' - PKU Tools',
  description: () => t('food-search.description')
})
</script>

<template>
  <div>
    <header>
      <PageHeader :title="$t('food-search.title')" />
    </header>

    <div>
      <div class="w-full mb-6">
        <SearchBox v-model="search" :names="suggestionNames" @submit="searchFood" />

        <!-- Source filter (only when there is more than one source) -->
        <div
          v-if="visibleSources.length > 1"
          class="mt-3 flex flex-wrap items-center gap-2 text-sm"
        >
          <button
            v-for="sourceOption in visibleSources"
            :key="sourceOption.key"
            type="button"
            :aria-pressed="sourceRefs[sourceOption.key].value"
            :class="[
              'rounded-full px-3 py-1.5 text-sm font-medium cursor-pointer',
              sourceRefs[sourceOption.key].value
                ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                : 'text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-400 line-through'
            ]"
            @click="toggleSource(sourceOption.key)"
          >
            {{ sourceOption.label }}
          </button>
        </div>
      </div>

      <p
        v-if="loading"
        class="inline-flex items-center gap-2 text-sm text-sky-600 dark:text-sky-400"
      >
        <LucideLoaderCircle class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ $t('barcode-scanner.please-wait') }}
      </p>

      <!-- A search that found nothing shows other searches to try instead of
           an empty table, each with the number of results it shows -->
      <div v-else-if="advancedFood?.length === 0">
        <p role="status" class="font-medium text-gray-900 dark:text-gray-300">
          {{ $t('food-search.no-results', { text: searchedText }) }}
        </p>
        <div v-if="wordSearches.length > 0" class="mt-3 flex flex-wrap items-center gap-2">
          <span class="text-sm text-gray-600 dark:text-gray-400">
            {{ $t('food-search.search-words') }}
          </span>
          <button
            v-for="offer in wordSearches"
            :key="offer.word"
            type="button"
            class="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full bg-gray-100 px-3 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-200 hover:text-gray-900 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-sky-500 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-white/15 dark:hover:text-white"
            @click="searchWord(offer.word)"
          >
            {{ offer.word }}
            <span class="font-normal text-gray-500">({{ offer.count }})</span>
          </button>
        </div>
        <p v-else class="mt-3 text-sm text-gray-600 dark:text-gray-400">
          {{ $t('food-search.no-results-tip') }}
        </p>
      </div>

      <DataTable v-else-if="advancedFood !== null" :headers="tableHeaders">
        <tr
          v-for="(item, index) in visibleFood"
          :key="index"
          class="cursor-pointer"
          @click="loadItem(item)"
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
                <!-- Reference database source badge -->
                <span
                  v-if="item.source"
                  class="inline-flex items-center align-middle rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                  :title="
                    item.source === 'bls' ? 'BLS (Max Rubner-Institut)' : 'USDA (fdc.nal.usda.gov)'
                  "
                >
                  {{ item.source === 'bls' ? 'BLS' : 'USDA' }}
                </span>
                <!-- Own food indicator badge -->
                <span
                  v-if="item.isOwnFood"
                  class="inline-flex items-center align-middle rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-900/30 dark:text-sky-300"
                  :title="$t('food-search.own-food-indicator')"
                >
                  <LucideUser class="h-3 w-3 mr-1" />
                  {{ $t('food-search.own-food-badge') }}
                </span>
              </span>
            </span>
          </td>
          <!-- Whole mg, the convention for a milligram value. The stored
               reference keeps its decimals; every calculation uses that, so
               what is shown here never feeds a result. -->
          <td class="whitespace-nowrap px-3 py-4 text-sm text-gray-500 dark:text-gray-400">
            {{ Math.round(item.phe) }}
          </td>
          <td class="whitespace-nowrap px-3 py-4 text-sm text-gray-500 dark:text-gray-400">
            {{ formatNumber(item.kcal) }}
          </td>
        </tr>
      </DataTable>

      <div
        v-if="!loading && advancedFood !== null && advancedFood.length > visibleCount"
        class="mt-4 flex justify-center"
      >
        <button
          type="button"
          class="rounded-full bg-white dark:bg-white/15 px-4 py-1.5 text-sm font-semibold text-gray-900 dark:text-gray-300 shadow-xs ring-1 ring-inset ring-gray-300 dark:ring-gray-600 hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 cursor-pointer"
          @click="showMore"
        >
          {{ $t('food-search.show-more') }}
        </button>
      </div>

      <!-- More ways to add a food: the barcode scanner and an AI estimate.
           They follow the results or the message that there are none, where
           someone who hasn't found their food ends up. The AI estimate names
           the searched text, which the AI Calculator opens with. -->
      <div v-if="!loading && advancedFood !== null" class="mt-4 grid gap-3 sm:grid-cols-2">
        <NuxtLink
          :to="$localePath('barcode-scanner')"
          class="flex items-center gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-gray-200 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:bg-gray-900 dark:ring-gray-700 dark:hover:bg-gray-800 dark:focus-visible:outline-gray-400"
        >
          <LucideScanBarcode
            class="h-5 w-5 shrink-0 text-sky-600 dark:text-sky-400"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 font-medium text-gray-900 dark:text-gray-300">
            {{ $t('food-search.scan-product') }}
          </span>
          <LucideArrowRight class="h-5 w-5 shrink-0 text-gray-400" aria-hidden="true" />
        </NuxtLink>
        <NuxtLink
          :to="aiCalculatorPath"
          class="flex items-center gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-gray-200 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:bg-gray-900 dark:ring-gray-700 dark:hover:bg-gray-800 dark:focus-visible:outline-gray-400"
        >
          <LucideSparkles
            class="h-5 w-5 shrink-0 text-sky-600 dark:text-sky-400"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 font-medium text-gray-900 wrap-anywhere dark:text-gray-300">
            {{ $t('food-search.estimate-with-ai', { text: searchedText }) }}
          </span>
          <LucideArrowRight class="h-5 w-5 shrink-0 text-gray-400" aria-hidden="true" />
        </NuxtLink>
      </div>

      <p class="mt-6 text-gray-600 dark:text-gray-400 italic text-sm">
        {{ $t('food-search.search-info') }}
      </p>

      <ModalDialog
        ref="dialog"
        :title="emoji ? emoji + ' ' + name : name"
        :loading="isSaving"
        :buttons="[
          { label: $t('common.add'), type: 'submit', visible: userIsAuthenticated },
          { label: $t('common.close'), type: 'simpleClose', visible: true }
        ]"
        @submit="save"
      >
        <div class="-mb-3 flex items-end gap-3">
          <NumberInput
            v-model.number="weight"
            id-name="weight"
            :label="$t('common.weight-in-g')"
            class="min-w-0 flex-1"
          />
          <DateButton
            v-if="userIsAuthenticated"
            v-model="selectedDate"
            id-name="date"
            :label="$t('common.date')"
          />
        </div>
        <!-- The blocks below follow one order and spacing on every card and
             dialog: values, details, note. -->
        <div class="mt-4 flex gap-4 font-semibold text-gray-900 dark:text-white">
          <span class="flex-1">= {{ calculatePhe() }} mg Phe</span>
          <span class="flex-1">
            <template v-if="calculateKcal() !== null">= {{ calculateKcal() }} kcal</template>
          </span>
        </div>

        <!-- Nutrients for the entered weight, then source and Phe calculation:
             the same rows as in Own Food -->
        <FoodDetails class="mt-3" :food="selectedFoodDetails" :weight="Number(weight) || 0" />

        <FoodNote v-if="note" class="mt-3" :note="note" />
      </ModalDialog>
    </div>
  </div>
</template>

<style scoped>
.food-icon {
  vertical-align: middle;
  display: inline-block;
}
</style>
