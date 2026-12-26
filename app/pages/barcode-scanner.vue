<script setup lang="ts">
import { useStore } from '../stores/index'
import { QrcodeStream, type DetectedBarcode, type EmittedError } from 'vue-qrcode-reader'
import { format } from 'date-fns'
import type ModalDialog from '../components/ModalDialog.vue'
import type { NewDiaryFoodItem } from '../composables/useApi'
import type { OwnFoodSaveOutcome } from '../composables/useSaveToOwnFood'
import type { FieldValue } from '../types/form'
import {
  pheFactor,
  proteinPheReference,
  roundReference,
  scaleToWeight,
  scaleOptional,
  nutrientRows,
  isReported,
  parseReference,
  type FoodType
} from '../utils/nutrition'
import { foodTypeFromCategories } from '../utils/food-category'
import { dayQuery } from '../utils/diary-day'

// The parts of an Open Food Facts product the scanner reads. Products carry
// different fields, so nutrient values are checked where they are used.
interface OffProduct {
  product_name?: string
  nutriments?: Record<string, unknown>
  image_small_url?: string
  categories_tags?: unknown
}

interface OffLookup {
  status?: string
  product?: OffProduct
}

// The scanner always derives the Phe reference from protein.
type ScannerEntry = NewDiaryFoodItem & { pheReference: number }

const store = useStore()
const { accentPalette } = useAccentColor()
const { t } = useI18n()
const { formatNumber } = useNumberFormat()
const dialog = ref<InstanceType<typeof ModalDialog> | null>(null)
const localePath = useLocalePath()
const notifications = useNotifications()
const { addFoodItemToDiary } = useApi()
const { saveAlongsideDiary, reportSaved } = useSaveToOwnFood()
const { ensureEmojiForLogEntry } = useFoodEmoji()
const { suggestFoodType, describeSuggestion, offerFoodType } = useFoodTypeSuggestion()

// Reactive state
const loaded = ref(false)
const open = ref(false)
const paused = ref(false)
const code = ref('')
const error = ref('')
// The most recent barcode whose lookup failed, shown with a "scan again" action.
const lastFailedCode = ref('')
// True while a product lookup is in flight (drives the in-dialog spinner).
const looking = ref(false)
// A found product with the code it was found by. Lookups without one are never
// kept.
const result = ref<{ status?: string; code: string; product: OffProduct } | null>(null)
const weight = ref<FieldValue>(100)
const select = ref<FoodType>('other')
const selectedDate = ref(format(new Date(), 'yyyy-MM-dd'))
const isSaving = ref(false)
const saveToOwnFood = ref(false)
const note = ref<string | null>(null)
// Open Food Facts has products with nutriments but no name. The name is what
// every entry is found by later, so it is asked for rather than guessed.
const nameOverride = ref('')
// A conservative suggestion from the product's categories. It never changes
// the calculation until the user explicitly applies it: the type is inferred
// from the categories, and a lower factor must not silently lower the Phe
// result.
const categorySuggestion = ref<FoodType | null>(null)
// Which evidence the suggestion above rests on: the product's own categories,
// or — when those say nothing — the product name alone. Only the sentence the
// user reads differs; neither source applies itself.
const suggestionSource = ref<'category' | 'name'>('category')
// Invalidates a pending name suggestion after any manual choice.
let typeChoices = 0
// The name suggestion for the product on screen while it is on its way, so a
// save can wait for it rather than skip the question.
let nameSuggestion: Promise<void> | null = null

// Camera selection.
// The MediaDevices API exposes no lens metadata, so there's no reliable way to
// detect which rear lens can focus on a barcode (ultra-wide/macro lenses can't).
// Instead the user picks from a dropdown when the device has more than one camera;
// we default to the OS choice (facingMode: environment) and remember the selection.
const CAMERA_STORAGE_KEY = 'barcode_camera'
const LEGACY_CAMERA_STORAGE_KEY = 'pku-barcode-camera'
const cameras = ref<{ deviceId: string; label: string }[]>([])
const selectedCameraId = ref('') // '' = OS default, otherwise a specific deviceId

// `advanced` requests continuous autofocus on top of the chosen camera (best-effort;
// silently ignored where unsupported, e.g. iOS Safari). The library deep-watches
// this, so changing the selection re-acquires the camera.
// focusMode comes from the Image Capture spec, which TypeScript's DOM types
// don't describe.
interface CameraConstraints extends MediaTrackConstraints {
  advanced: (MediaTrackConstraintSet & { focusMode: string })[]
}

const constraints = computed((): CameraConstraints => {
  const base = selectedCameraId.value
    ? { deviceId: { exact: selectedCameraId.value } }
    : { facingMode: { ideal: 'environment' } }
  return { ...base, advanced: [{ focusMode: 'continuous' }] }
})

// Persist the choice (including '' for "default") so it survives across visits.
watch(selectedCameraId, (id) => {
  try {
    localStorage.setItem(CAMERA_STORAGE_KEY, id)
  } catch {
    // storage unavailable (e.g. private mode) — the choice just won't persist
  }
})

// Restore the remembered camera. Guarded for SSR (no localStorage on the server).
onMounted(() => {
  try {
    // Carry a saved camera choice to the current key.
    const legacy = localStorage.getItem(LEGACY_CAMERA_STORAGE_KEY)
    if (legacy !== null && localStorage.getItem(CAMERA_STORAGE_KEY) === null) {
      localStorage.setItem(CAMERA_STORAGE_KEY, legacy)
    }
    if (legacy !== null) {
      localStorage.removeItem(LEGACY_CAMERA_STORAGE_KEY)
    }
    selectedCameraId.value = localStorage.getItem(CAMERA_STORAGE_KEY) || ''
  } catch {
    // ignore
  }
})

// Populate the dropdown before opening and again when the stream is ready. Device
// labels are available after permission has been granted; until then use fallbacks.
const refreshCameras = async () => {
  if (!navigator.mediaDevices?.enumerateDevices) return
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    cameras.value = devices
      .filter((d) => d.kind === 'videoinput')
      .map((d, i) => ({
        deviceId: d.deviceId,
        label: d.label || `${t('barcode-scanner.camera')} ${i + 1}`
      }))
    // A remembered camera can disappear (unplugged / id rotated) — fall back to default.
    // Before permission is granted the ids are empty, so nothing is known about it yet.
    if (
      selectedCameraId.value &&
      cameras.value.some((c) => c.deviceId) &&
      !cameras.value.some((c) => c.deviceId === selectedCameraId.value)
    ) {
      selectedCameraId.value = ''
    }
  } catch {
    // ignore — the dropdown just won't populate
  }
}

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)

const type = computed(() => [
  { title: t('phe-calculator.other'), value: 'other' },
  { title: t('phe-calculator.meat'), value: 'meat' },
  { title: t('phe-calculator.vegetable'), value: 'vegetable' },
  { title: t('phe-calculator.fruit'), value: 'fruit' }
])

const factor = computed(() => pheFactor(select.value))

const categorySuggestionLabel = computed(
  () => type.value.find((option) => option.value === categorySuggestion.value)?.title || ''
)

// A suggestion from the product name, fetched only when the categories yielded
// nothing. It is deliberately not awaited by the scan: the product is on screen
// straight away, and the box appears underneath it when the answer arrives. A
// save waits for it instead. A suggestion that only repeats the active type is
// dropped rather than shown.
const suggestFromName = async (forCode: string, foodName: string) => {
  const choicesWhenAsked = typeChoices
  const suggested = await suggestFoodType(foodName)
  // Drop the result when the scan or selection changed while it was pending.
  if (code.value !== forCode || !result.value) return
  if (typeChoices !== choicesWhenAsked) return
  if (!suggested || suggested === select.value || categorySuggestion.value) return
  suggestionSource.value = 'name'
  categorySuggestion.value = suggested
}

const applyCategorySuggestion = () => {
  if (!categorySuggestion.value) return
  select.value = categorySuggestion.value
  categorySuggestion.value = null
}

// A manual choice overrides every pending or visible suggestion.
const selectFoodType = (foodType: FoodType) => {
  typeChoices += 1
  select.value = foodType
  categorySuggestion.value = null
}

// Methods
const paintBoundingBox = (detectedCodes: DetectedBarcode[], ctx: CanvasRenderingContext2D) => {
  for (const detectedCode of detectedCodes) {
    const {
      boundingBox: { x, y, width, height }
    } = detectedCode

    ctx.lineWidth = 2
    ctx.strokeStyle = accentPalette.value.primary
    ctx.strokeRect(x, y, width, height)
  }
}

const onReady = () => {
  loaded.value = true
  // Camera permission is now granted, so device labels are readable — populate the
  // picker (no-op'd to a single entry, and hidden, on single-camera devices).
  refreshCameras()
}

// Counts up with every lookup and whenever the dialog opens or closes, so an
// answer that arrives after that is dropped.
let lookups = 0

const onDetect = async (detectedCodes: DetectedBarcode[]) => {
  const scannedCode = detectedCodes[0]?.rawValue
  // Look up the first detected code immediately — a clean single-frame read is
  // enough. Freeze the camera right away; the `looking` guard ignores any stray
  // detect that races the pause.
  if (!scannedCode || looking.value) return

  const lookup = ++lookups
  paused.value = true
  looking.value = true
  error.value = ''

  try {
    const response = await $fetch<OffLookup>(
      `https://world.openfoodfacts.org/api/v3/product/${scannedCode}.json?fields=product_name,nutriments,image_small_url,categories_tags`
    )
    if (lookup !== lookups) return
    // v3 reports found products as "success" or "success_with_warnings", so
    // don't match on "success" alone. Keep result null on failure so the
    // template (and calc helpers) never deref result.product.
    if (response?.status?.startsWith('success') && response.product) {
      result.value = { ...response, code: scannedCode, product: response.product }
      code.value = scannedCode
      // A new product is a new decision — the own-food option and the note start
      // over rather than carrying over from the product scanned before it.
      saveToOwnFood.value = false
      note.value = null
      nameOverride.value = ''
      // Every product starts on the general factor, which is the highest one.
      // A definite category is offered separately and only affects the result
      // after the user accepts it; the previous product's choice never carries
      // over silently.
      select.value = 'other'
      suggestionSource.value = 'category'
      categorySuggestion.value = foodTypeFromCategories(response.product.categories_tags)
      // Success: close the dialog and show the product on the page.
      cancel()
      // Where the categories name a type, that is the suggestion. Where they
      // leave it open, the name is asked instead — a product Open Food Facts
      // publishes no name for has nothing to ask about.
      nameSuggestion =
        !categorySuggestion.value && response.product.product_name
          ? suggestFromName(scannedCode, response.product.product_name)
          : null
      return
    }
    showLookupError(scannedCode, t('barcode-scanner.error-not-found'))
  } catch (err) {
    if (lookup !== lookups) return
    // Open Food Facts returns 404 for unknown barcodes; treat anything else as
    // a real lookup/network failure.
    const failure = err as { statusCode?: number; response?: { status?: number } } | null
    const status = failure?.statusCode ?? failure?.response?.status
    showLookupError(
      scannedCode,
      status === 404 ? t('barcode-scanner.error-not-found') : t('barcode-scanner.error')
    )
    console.error(err)
  } finally {
    if (lookup === lookups) looking.value = false
  }
}

// A lookup failed. The camera stays frozen (paused) showing the captured frame;
// we surface the code + message and the user resumes via "scan again". No
// automatic rescan: on difficult surfaces it tends to pick up misread numbers.
const showLookupError = (scannedCode: string, message: string) => {
  result.value = null
  code.value = ''
  error.value = message
  lastFailedCode.value = scannedCode
}

const scanAgain = () => {
  // Resume the frozen camera. loaded=false shows the camera-loading spinner
  // until the stream is reacquired and @camera-on (onReady) fires.
  error.value = ''
  lastFailedCode.value = ''
  loaded.value = false
  paused.value = false
}

const onError = (err: EmittedError) => {
  // A selected deviceId can go stale (camera unplugged / id rotated). Fall back to
  // the OS default once, rather than surfacing a hard error.
  if (err.name === 'OverconstrainedError' && selectedCameraId.value) {
    selectedCameraId.value = ''
    return
  }

  let translationKey = ''
  switch (err.name) {
    case 'NotAllowedError':
      translationKey = 'barcode-scanner.error-camera-permission'
      break
    case 'NotFoundError':
      translationKey = 'barcode-scanner.error-no-camera'
      break
    case 'NotSupportedError':
      translationKey = 'barcode-scanner.error-not-supported'
      break
    case 'NotReadableError':
      translationKey = 'barcode-scanner.error-not-readable'
      break
    case 'OverconstrainedError':
      translationKey = 'barcode-scanner.error-overconstrained'
      break
    case 'StreamApiNotSupportedError':
      translationKey = 'barcode-scanner.error-stream-api'
      break
    case 'InsecureContextError':
      translationKey = 'barcode-scanner.error-insecure-context'
      break
    default:
      translationKey = 'barcode-scanner.error-generic'
  }
  error.value = t(translationKey, { message: err.message })
}

const openDialog = async () => {
  paused.value = false
  loaded.value = false
  error.value = ''
  lastFailedCode.value = ''
  lookups += 1
  looking.value = false
  // Show the dialog (and its loading spinner) immediately, then refresh the camera
  // list so the picker is pre-populated if permission was granted on a prior visit.
  dialog.value?.openDialog()
  await refreshCameras()
  open.value = true
}

const cancel = () => {
  lookups += 1
  looking.value = false
  paused.value = true
  loaded.value = false
  open.value = false
  dialog.value?.closeDialog()
}

const nutriments = computed(() => result.value?.product?.nutriments || {})

// What the product is called: what Open Food Facts publishes, or what the user
// typed when it publishes nothing
const productName = computed(() => {
  const published = result.value?.product?.product_name
  return typeof published === 'string' && published.trim() !== ''
    ? published.trim()
    : nameOverride.value.trim()
})

// Open Food Facts publishes protein, not Phe, so the per-100 g reference is
// derived from protein × factor. The result is computed from this exact value,
// so re-opening the entry in the diary recalculates to the same number.
const pheReference = computed(() => {
  const protein = nutriments.value.proteins_100g
  if (!isReported(protein)) return 0
  return roundReference(Number(protein) * factor.value)
})

// The common nutrients the product carries, per 100 g. Absent ones are left
// out rather than stored as null.
const scannedNutrients = computed(() => {
  const fields = {
    protein: nutriments.value.proteins_100g,
    fat: nutriments.value.fat_100g,
    carbs: nutriments.value.carbohydrates_100g,
    sugar: nutriments.value.sugars_100g,
    fiber: nutriments.value.fiber_100g,
    salt: nutriments.value.salt_100g
  }
  const available = Object.entries(fields).filter(([, value]) => isReported(value))
  if (available.length === 0) return null
  return Object.fromEntries(available.map(([key, value]) => [key, Number(value)]))
})

const productNutrientRows = computed(() =>
  nutrientRows(scannedNutrients.value, Number(weight.value), t)
)

const calculatePhe = () => scaleToWeight(pheReference.value, Number(weight.value))

// A product without kcal on Open Food Facts stays without kcal.
const kcalReference = computed(() => parseReference(nutriments.value['energy-kcal_100g']))

const calculateKcal = () => scaleOptional(kcalReference.value, Number(weight.value))

// The suggestion while it would change the entry. A product without protein
// comes out the same under every type, so there is nothing to decide.
const openSuggestion = computed(() => {
  const suggested = categorySuggestion.value
  if (!suggested) return null
  const reference = proteinPheReference(nutriments.value.proteins_100g, suggested)
  return reference !== pheReference.value ? suggested : null
})

// The hint under the food type and the question on save read the same, in the
// mg Phe the entry comes to for the weight entered.
const suggestionMessage = computed(() => {
  const suggested = openSuggestion.value
  if (!suggested) return ''
  const reason = t(
    suggestionSource.value === 'name'
      ? 'barcode-scanner.type-suggestion-name'
      : 'barcode-scanner.type-suggestion',
    { type: categorySuggestionLabel.value }
  )
  const corrected = scaleToWeight(
    proteinPheReference(nutriments.value.proteins_100g, suggested),
    Number(weight.value)
  )
  return describeSuggestion(reason, calculatePhe(), corrected)
})

const save = async () => {
  if (!store.user || store.settings.healthDataConsent !== true) {
    notifications.error(t('health-consent.no-consent'))
    return
  }

  if (!productName.value) {
    notifications.error(t('errors.validation.required', { field: t('common.food-name') }))
    return
  }

  isSaving.value = true

  // A suggestion still open is asked about before anything is built, so keeping
  // the general factor is a choice rather than a hint scrolled past. A name
  // suggestion still on its way is waited for, or a quick tap would skip it.
  const forCode = code.value
  await nameSuggestion
  if (code.value !== forCode) {
    // A scan landed while waiting; the button was pressed for another product.
    isSaving.value = false
    return
  }
  if (openSuggestion.value) {
    const chosen = await offerFoodType(suggestionMessage.value, select.value, openSuggestion.value)
    if (chosen === null) {
      isSaving.value = false
      return
    }
    // Either answer is the user's choice: the hint goes, and a failed save keeps it.
    selectFoodType(chosen)
  }

  let logEntry: ScannerEntry = {
    name: productName.value,
    emoji: null,
    icon: null,
    pheReference: pheReference.value,
    kcalReference: kcalReference.value,
    weight: Number(weight.value),
    phe: calculatePhe(),
    kcal: calculateKcal(),
    note: note.value?.trim() || null,
    source: 'barcode',
    // The barcode is a real product identifier, so it can match this entry
    // against the same product scanned elsewhere later
    sourceId: code.value || null,
    factor: factor.value,
    ...(scannedNutrients.value && { nutrients: scannedNutrients.value })
  }

  // The intent, taken before the emoji lookup awaits below. A scan can land
  // while that request is in flight and would replace the product underneath
  // it; both records have to describe the one the button was pressed for.
  const shouldSaveToOwnFood = saveToOwnFood.value
  // The date picker stays editable too, and the entry belongs to the day that
  // was selected when the button was pressed
  const entryDate = selectedDate.value

  // Reported together with the diary entry below, rather than as a failure of
  // the whole save
  let ownFoodOutcome: OwnFoodSaveOutcome | null = null

  // Use server API for all writes - validates with Zod
  try {
    logEntry = await ensureEmojiForLogEntry(logEntry)

    // The stored reference is the converted value; the protein it came from,
    // the factor and the barcode travel with it, so a later scan of the same
    // product recognises the food instead of saving it a second time. All of it
    // comes from the entry above, so the two records can never disagree.
    if (shouldSaveToOwnFood) {
      ownFoodOutcome = await saveAlongsideDiary({
        name: logEntry.name,
        icon: null,
        emoji: logEntry.emoji || null,
        phe: logEntry.pheReference,
        kcal: logEntry.kcalReference,
        note: logEntry.note,
        source: 'barcode',
        sourceId: logEntry.sourceId,
        factor: logEntry.factor,
        ...(logEntry.nutrients && { nutrients: logEntry.nutrients })
      })
    }

    await addFoodItemToDiary({
      date: entryDate,
      ...logEntry
    })
    reportSaved(ownFoodOutcome)
    // Navigate after successful save
    navigateTo(localePath({ name: 'diary', query: dayQuery(entryDate) }))
  } catch (error) {
    // The food is already in Own Food, so a retry must not save it a second
    // time. Unticking happens here rather than the moment it was written: on the
    // way to a successful save the tick would vanish under the user while the
    // diary write is still running.
    if (ownFoodOutcome && !ownFoodOutcome.failure) {
      saveToOwnFood.value = false
    }
    console.error('Save error:', error)
  } finally {
    isSaving.value = false
  }
}

definePageMeta({
  i18n: {
    paths: {
      en: '/barcode-scanner',
      de: '/barcode-scanner',
      es: '/escaner-codigo-barras',
      fr: '/scanner-code-barres'
    }
  }
})

useSeoMeta({
  title: () => t('barcode-scanner.title'),
  description: () => t('barcode-scanner.description')
})

defineOgImage('Default', {
  title: () => t('barcode-scanner.title') + ' - PKU Tools',
  description: () => t('barcode-scanner.description')
})
</script>

<template>
  <div>
    <header>
      <PageHeader :title="$t('barcode-scanner.title')" />
    </header>

    <PrimaryButton :text="$t('barcode-scanner.scan-barcode')" class="mt-2" @click="openDialog" />
    <SecondaryButton
      :text="$t('ai-calculator.read-label')"
      class="mt-2"
      @click="navigateTo(localePath('ai-calculator') + '?mode=label')"
    />

    <ModalDialog
      ref="dialog"
      :title="$t('barcode-scanner.scan-barcode')"
      :buttons="[{ type: 'close', label: $t('common.cancel') }]"
      @close="cancel"
    >
      <p
        v-if="loaded === false"
        class="inline-flex items-center gap-2 text-sm text-sky-600 dark:text-sky-400"
      >
        <LucideLoaderCircle class="h-4 w-4 animate-spin" />
        {{ $t('barcode-scanner.please-wait') }}
      </p>

      <!-- Do not remove -->
      <!-- Camera errors only; lookup failures are shown grouped below. -->
      <p
        v-if="error !== '' && !lastFailedCode"
        role="alert"
        class="mb-4 rounded-lg bg-red-50 px-3 py-2 text-left text-sm text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/20"
      >
        {{ error }}
      </p>

      <SelectMenu
        v-if="open && cameras.length > 1"
        v-model="selectedCameraId"
        id-name="camera"
        :label="$t('barcode-scanner.camera-select')"
      >
        <option value="">{{ $t('barcode-scanner.camera-default') }}</option>
        <option v-for="cam in cameras" :key="cam.deviceId" :value="cam.deviceId">
          {{ cam.label }}
        </option>
      </SelectMenu>

      <QrcodeStream
        v-if="open"
        :paused="paused"
        :constraints="constraints"
        :track="paintBoundingBox"
        :formats="['ean_13', 'ean_8']"
        @camera-on="onReady"
        @detect="onDetect"
        @error="onError"
      />

      <!-- Lookup in progress -->
      <p
        v-if="looking"
        class="mt-4 inline-flex items-center gap-2 text-sm text-sky-600 dark:text-sky-400"
      >
        <LucideLoaderCircle class="h-4 w-4 animate-spin" />
        {{ $t('barcode-scanner.looking-up') }}
      </p>

      <!-- Last lookup failed: message + the code that was read, grouped, + retry. -->
      <div v-else-if="lastFailedCode" class="mt-4">
        <div
          role="alert"
          class="rounded-lg bg-red-50 px-3 py-2 text-left text-sm text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/20"
        >
          <p>{{ error }}</p>
          <p class="mt-0.5 font-mono text-red-700/70 dark:text-red-300/70">
            Code: {{ lastFailedCode }}
          </p>
        </div>
        <SecondaryButton :text="$t('barcode-scanner.scan-again')" class="mt-3" @click="scanAgain" />
      </div>
    </ModalDialog>

    <div
      v-if="result"
      class="mt-6 rounded-xl bg-white dark:bg-gray-900 p-4 shadow-sm ring-1 ring-gray-200 dark:ring-gray-700"
    >
      <img
        v-if="result.product.image_small_url"
        :src="result.product.image_small_url"
        max-height="200"
        max-width="200"
        class="mb-4"
      />

      <!-- Keyed by the product, so each one starts with the note field closed -->
      <NoteInput
        :key="result.code"
        v-model="note"
        :show-note="userIsAuthenticated && isReported(nutriments.proteins_100g)"
      >
        <!-- py-1 makes a line of the name as high as the note button -->
        <h2
          v-if="result.product.product_name"
          class="mb-3 py-1 text-xl font-semibold wrap-break-word text-gray-900 dark:text-white"
        >
          {{ result.product.product_name }}
        </h2>

        <!-- Open Food Facts knows the product but not its name: without one there
             is nothing to log, so it is asked for instead of failing on save. -->
        <TextInput
          v-else
          v-model="nameOverride"
          id-name="product-name"
          :label="$t('common.food-name')"
          :placeholder="$t('barcode-scanner.no-name')"
        />
      </NoteInput>

      <!-- Do not remove -->
      <p v-if="code !== ''" class="text-sm text-gray-600 dark:text-gray-400 mb-4">
        Code: {{ code }}
      </p>

      <div v-if="isReported(nutriments.proteins_100g)">
        <div class="flex gap-4 text-gray-600 dark:text-gray-400 mb-4">
          <span class="flex-1">
            {{ formatNumber(String(nutriments.proteins_100g)) }}
            {{ nutriments.proteins_unit }}
            {{ $t('common.short-protein-per-100g') }}
          </span>
          <span v-if="kcalReference !== null" class="flex-1">
            {{ formatNumber(kcalReference) }}
            {{ $t('common.kcal-per-100g') }}
          </span>
        </div>

        <!-- The options are exactly the four food types -->
        <SelectMenu
          :model-value="select"
          id-name="factor"
          :label="$t('common.food-type')"
          @update:model-value="selectFoodType($event as FoodType)"
        >
          <option v-for="option in type" :key="option.value" :value="option.value">
            {{ option.title }}
          </option>
        </SelectMenu>

        <!-- A category or a name is a suggestion, not evidence. Keep the
             conservative general factor active until the user chooses this,
             here or in the question on save. -->
        <div
          v-if="openSuggestion"
          class="-mt-2 mb-3 rounded-lg bg-sky-50 p-3 text-sm text-gray-700 dark:bg-sky-950/50 dark:text-gray-300"
        >
          <p>{{ suggestionMessage }}</p>
          <SecondaryButton
            :text="$t('barcode-scanner.use-suggestion')"
            class="mt-2 mr-0! mb-0!"
            @click="applyCategorySuggestion"
          />
        </div>

        <div class="-mb-3 flex items-end gap-3">
          <NumberInput
            v-model.number="weight"
            id-name="weight"
            :label="$t('common.consumed-weight')"
            class="min-w-0 flex-1"
          />
          <DateButton
            v-if="userIsAuthenticated"
            v-model="selectedDate"
            id-name="date"
            :label="$t('common.date')"
          />
        </div>

        <div class="flex gap-4 my-4">
          <span class="flex-1 text-lg">≈ {{ calculatePhe() }} mg Phe</span>
          <span v-if="kcalReference !== null" class="flex-1 text-lg">
            = {{ calculateKcal() }} kcal
          </span>
        </div>

        <!-- Nutrient breakdown for the entered weight -->
        <div
          v-if="productNutrientRows.length > 0"
          class="mb-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-400"
        >
          <div v-for="row in productNutrientRows" :key="row.key" class="flex justify-between">
            <span>{{ row.label }}</span>
            <span>{{ formatNumber(row.value) }} g</span>
          </div>
        </div>

        <SaveToOwnFood v-if="userIsAuthenticated" v-model="saveToOwnFood" />

        <PrimaryButton
          v-if="userIsAuthenticated"
          :text="$t('common.add')"
          :loading="isSaving"
          :loading-text="$t('common.saving')"
          :disabled="!productName"
          @click="save"
        />
      </div>

      <p v-if="!isReported(nutriments.proteins_100g)">
        {{ $t('barcode-scanner.no-protein') }}
        {{ ' ' }}
        <i18n-t keypath="barcode-scanner.no-protein-link" tag="span" scope="global">
          <template #ai>
            <NuxtLink
              :to="$localePath('ai-calculator') + '?mode=label'"
              class="text-sky-600 dark:text-sky-400 hover:underline"
              >{{ $t('ai-calculator.title') }}</NuxtLink
            >
          </template>
          <template #phe>
            <NuxtLink
              :to="$localePath('phe-calculator')"
              class="text-sky-600 dark:text-sky-400 hover:underline"
              >{{ $t('phe-calculator.title') }}</NuxtLink
            >
          </template>
        </i18n-t>
      </p>
    </div>

    <p class="mt-4 text-gray-600 dark:text-gray-400 italic text-sm">
      {{ $t('barcode-scanner.info') }}
    </p>
  </div>
</template>
