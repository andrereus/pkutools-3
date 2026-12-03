<script setup lang="ts">
import { useStore } from '../stores/index'
import { format } from 'date-fns'
import type { NewDiaryFoodItem } from '../composables/useApi'
import type { OwnFoodSaveOutcome } from '../composables/useSaveToOwnFood'
import {
  enteredNutrients,
  nutrientRows,
  parseReference,
  pheFactor,
  proteinPheReference,
  scaleOptional,
  scaleToWeight,
  type FoodType
} from '../utils/nutrition'
import type { EditedNutrients, FieldValue } from '../types/form'

// The calculator always computes the Phe reference; kcal per 100 g is optional.
type CalculatorEntry = NewDiaryFoodItem & { pheReference: number; kcalReference: number | null }

const store = useStore()
const { t } = useI18n()
const localePath = useLocalePath()
const notifications = useNotifications()
const { addFoodItemToDiary } = useApi()
const { saveAlongsideDiary, reportSaved } = useSaveToOwnFood()
const { ensureEmojiForLogEntry } = useFoodEmoji()
const { confirmFoodType } = useFoodTypeSuggestion()

// Reactive state
const phe = ref<FieldValue>(null)
const protein = ref<FieldValue>(null)
const weight = ref<FieldValue>(null)
const name = ref('')
const emoji = ref<string | null>(null)
const kcalReference = ref<FieldValue>(null)
// Its protein is separate from the protein Phe is converted from: a value typed
// in one input mode must not be saved unseen in the other.
const optionalNutrients = ref<EditedNutrients | null>(null)
// 'phe' enters Phe directly, a food type converts from protein.
const select = ref<'phe' | FoodType>('phe')
const selectedDate = ref(format(new Date(), 'yyyy-MM-dd'))
const isSaving = ref(false)
const saveToOwnFood = ref(false)
const note = ref<string | null>(null)

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)

const type = computed(() => [
  { title: t('phe-calculator.phe'), value: 'phe' },
  { title: t('phe-calculator.other'), value: 'other' },
  { title: t('phe-calculator.meat'), value: 'meat' },
  { title: t('phe-calculator.vegetable'), value: 'vegetable' },
  { title: t('phe-calculator.fruit'), value: 'fruit' }
])

// Null in direct-Phe mode, where no protein conversion happens at all
const factor = computed(() => (select.value === 'phe' ? null : pheFactor(select.value)))

// Per-100 g Phe the entry is calculated from. In protein mode it is derived
// from protein × factor; the result below is computed from this exact value, so
// re-opening the entry in the diary recalculates to the same number.
const pheReference = computed(() =>
  select.value === 'phe' ? Number(phe.value) || 0 : proteinPheReference(protein.value, select.value)
)

// The nutrients entered, per 100 g
const nutrients = computed(() =>
  enteredNutrients({
    ...optionalNutrients.value,
    ...(select.value !== 'phe' && { protein: protein.value })
  })
)

const enteredNutrientRows = computed(() => nutrientRows(nutrients.value, Number(weight.value), t))

// Methods
const calculatePhe = () => scaleToWeight(pheReference.value, Number(weight.value))

const calculateKcal = () => scaleOptional(parseReference(kcalReference.value), Number(weight.value))

const save = async () => {
  if (!store.user || store.settings.healthDataConsent !== true) {
    notifications.error(t('health-consent.no-consent'))
    return
  }

  // Validate required fields client-side so every missing one is reported at
  // once (and so an empty Phe/protein, which would compute to 0 via calculatePhe's
  // `|| 0` and silently log a 0 mg-Phe food, is caught — the server can't, since
  // it only sees the computed value). An explicit 0 is allowed. Messages reuse
  // the same i18n keys as the server, so wording stays consistent and translated.
  const isEmpty = (v: unknown) => v === null || v === undefined || v === ''
  const nutritionalValue = select.value === 'phe' ? phe.value : protein.value
  const nutritionalLabel =
    select.value === 'phe' ? 'common.phe-per-100g' : 'common.protein-per-100g'

  const validationErrors: string[] = []
  if (!name.value?.trim()) {
    validationErrors.push(t('errors.validation.required', { field: t('common.food-name') }))
  }
  if (isEmpty(nutritionalValue)) {
    validationErrors.push(t('errors.validation.required', { field: t(nutritionalLabel) }))
  }
  if (isEmpty(weight.value) || !(Number(weight.value) > 0)) {
    validationErrors.push(
      t('errors.validation.must-be-positive', { field: t('common.consumed-weight') })
    )
  }
  if (validationErrors.length > 0) {
    notifications.error(validationErrors.join(' '))
    return
  }

  let logEntry: CalculatorEntry = {
    name: name.value,
    emoji: emoji.value || null,
    icon: null,
    pheReference: pheReference.value,
    kcalReference: parseReference(kcalReference.value),
    weight: Number(weight.value),
    phe: calculatePhe(),
    kcal: calculateKcal(),
    note: note.value?.trim() || null,
    source: 'manual',
    // Protein mode: the nutrients hold the protein the Phe was derived from, and
    // the factor completes the conversion, so the entry stays self-explaining
    ...(nutrients.value && { nutrients: nutrients.value }),
    ...(select.value !== 'phe' && { factor: factor.value })
  }

  // Keep one snapshot for both records while the asynchronous save runs.
  const shouldSaveToOwnFood = saveToOwnFood.value
  const entryDate = selectedDate.value

  isSaving.value = true

  // Direct-Phe mode has no protein conversion to check.
  const chosenType = select.value
  if (chosenType !== 'phe') {
    const pheUnder = (foodType: FoodType) =>
      scaleToWeight(proteinPheReference(logEntry.nutrients?.protein, foodType), logEntry.weight)

    const correctedType = await confirmFoodType(logEntry.name, chosenType, pheUnder)
    if (correctedType === null) {
      isSaving.value = false
      return
    }
    if (correctedType !== chosenType) {
      const reference = proteinPheReference(logEntry.nutrients?.protein, correctedType)
      logEntry = {
        ...logEntry,
        pheReference: reference,
        phe: scaleToWeight(reference, logEntry.weight),
        factor: pheFactor(correctedType)
      }
      // Keep a failed save on the correction the user accepted.
      select.value = correctedType
    }
  }

  // Reported together with the diary entry below, rather than as a failure of
  // the whole save
  let ownFoodOutcome: OwnFoodSaveOutcome | null = null

  // Use server API for all writes - validates with Zod
  try {
    logEntry = await ensureEmojiForLogEntry(logEntry)

    // In protein mode the stored reference is the converted value, the same
    // number the diary entry is calculated from — what it was converted from
    // travels with it, so the food stays self-explaining. Both come from the
    // entry above, so the two records can never disagree.
    if (shouldSaveToOwnFood) {
      ownFoodOutcome = await saveAlongsideDiary({
        name: logEntry.name,
        icon: null,
        emoji: logEntry.emoji || null,
        phe: logEntry.pheReference,
        kcal: logEntry.kcalReference,
        note: logEntry.note,
        source: 'manual',
        ...(logEntry.nutrients && { nutrients: logEntry.nutrients }),
        ...(logEntry.factor && { factor: logEntry.factor })
      })
    }

    await addFoodItemToDiary({
      date: entryDate,
      ...logEntry
    })
    reportSaved(ownFoodOutcome)
    // Navigate after successful save
    navigateTo(localePath('diary'))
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
      en: '/phe-calculator',
      de: '/phe-rechner',
      es: '/calculadora-phe',
      fr: '/calculateur-phe'
    }
  }
})

useSeoMeta({
  title: () => t('phe-calculator.title'),
  description: () => t('phe-calculator.description')
})

defineOgImage('Default', {
  title: () => t('phe-calculator.title') + ' - PKU Tools',
  description: () => t('phe-calculator.description')
})
</script>

<template>
  <div>
    <header>
      <PageHeader :title="$t('phe-calculator.title')" />
    </header>

    <fieldset :disabled="isSaving" class="m-0 min-w-0 border-0 p-0">
      <template v-if="userIsAuthenticated">
        <!-- mb-3 puts the button level with the input, which has the same margin -->
        <div class="flex items-end gap-3">
          <TextInput
            v-model="name"
            id-name="food"
            :label="$t('common.food-name')"
            class="min-w-0 flex-1"
          />
          <DateButton
            v-model="selectedDate"
            id-name="date"
            :label="$t('common.date')"
            class="mb-3"
          />
        </div>
        <NoteInput v-model="note" />
      </template>

      <SelectMenu v-model="select" id-name="factor" :label="$t('phe-calculator.mode')">
        <option v-for="option in type" :key="option.value" :value="option.value">
          {{ option.title }}
        </option>
      </SelectMenu>

      <div class="flex gap-4">
        <NumberInput
          v-if="select === 'phe'"
          v-model.number="phe"
          id-name="phe"
          :label="$t('common.phe-per-100g')"
          class="flex-1"
        />
        <NumberInput
          v-else
          v-model.number="protein"
          id-name="protein"
          :label="$t('common.protein-per-100g')"
          class="flex-1"
        />
        <NumberInput
          v-model.number="kcalReference"
          id-name="kcalRef"
          :label="$t('common.kcal-per-100g')"
          class="flex-1"
        />
      </div>
      <NutrientInputs v-model="optionalNutrients" :show-protein="select === 'phe'" />
      <NumberInput v-model.number="weight" id-name="weight" :label="$t('common.consumed-weight')" />

      <div class="flex gap-4 my-6">
        <span class="flex-1 ml-1 text-lg">
          <template v-if="select === 'phe'">= {{ calculatePhe() }} mg Phe</template>
          <template v-else>≈ {{ calculatePhe() }} mg Phe</template>
        </span>
        <span class="flex-1 ml-1 text-lg">
          <template v-if="calculateKcal() !== null"
            >= {{ calculateKcal() }} {{ $t('common.kcal') }}</template
          >
        </span>
      </div>

      <!-- Nutrient breakdown for the entered weight, as in the diary dialog -->
      <div
        v-if="enteredNutrientRows.length > 0"
        class="-mt-2 mb-6 grid grid-cols-2 gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-400"
      >
        <div v-for="row in enteredNutrientRows" :key="row.key" class="flex justify-between">
          <span>{{ row.label }}</span>
          <span>{{ row.value }} g</span>
        </div>
      </div>

      <SaveToOwnFood v-if="userIsAuthenticated" v-model="saveToOwnFood" />
    </fieldset>

    <PrimaryButton
      v-if="userIsAuthenticated"
      :text="$t('common.add')"
      :loading="isSaving"
      :loading-text="$t('common.saving')"
      @click="save"
    />
  </div>
</template>
