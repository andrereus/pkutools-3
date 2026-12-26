<script setup lang="ts">
import { useStore } from '../stores/index'
import { getAI, getGenerativeModel, GoogleAIBackend, type Part } from 'firebase/ai'
import { getApp, type FirebaseApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { format } from 'date-fns'
import type ModalDialog from '../components/ModalDialog.vue'
import type { FoodNutrients, NewDiaryFoodItem } from '../composables/useApi'
import {
  PHE_FACTORS,
  pheFactor,
  proteinPheReference,
  roundReference,
  scaleToWeight,
  scaleOptional,
  nutrientRows,
  isReported,
  type FoodType
} from '../utils/nutrition'
import { sumOfKnown } from '#shared/utils/day-total'
import { parseModelJson } from '../utils/model-json'
import { dayQuery } from '../utils/diary-day'
import type { OwnFoodSaveOutcome } from '../composables/useSaveToOwnFood'
import type { FieldValue } from '../types/form'

// One food read from the model's answer. Every number has passed
// parseNutrientNumber.
interface AiFood {
  source: 'estimate' | 'label'
  name: string | null
  emoji: string | null
  phePer100g: number | null
  proteinPer100g: number | null
  kcalPer100g: number | null
  weightInGrams: number | null
  explanation: string | null
  nutrients: FoodNutrients | null
}

// An ingredient of a split estimate, with the weight entered for it.
interface Ingredient extends AiFood {
  id: number
  weight: FieldValue
  showNutrients: boolean
}

interface SplitResult {
  name: string | null
  emoji: string | null
  ingredients: Ingredient[]
}

// Both references are always computed here, so they are plain numbers.
type AiEntry = NewDiaryFoodItem & { pheReference: number; kcalReference: number | null }

const store = useStore()
const { t, locale } = useI18n()
const { formatNumber } = useNumberFormat()
const localePath = useLocalePath()
const notifications = useNotifications()
const { isPremium, isPremiumAI } = useLicense()
const { addFoodItemToDiary, addFoodItemsToDiary } = useApi()
const { saveAlongsideDiary, reportSaved, reportSavedMany } = useSaveToOwnFood()
const { ensureEmojiForLogEntry } = useFoodEmoji()
const { confirmFoodType } = useFoodTypeSuggestion()
const route = useRoute()
const router = useRouter()

// Reactive state
// 'estimate' | 'label' — ?mode=label deep-links straight to the label scanner
// (used by the barcode scanner's label link)
const mode = ref<'estimate' | 'label'>(route.query.mode === 'label' ? 'label' : 'estimate')
// ?text= prefills the description (used by Food Search's AI estimate, offered
// after every search)
const description = ref(typeof route.query.text === 'string' ? route.query.text : '')
// Both are read once. The URL then drops them, so coming back to the page
// doesn't bring back the mode or text it was opened with.
onMounted(() => {
  if (!('mode' in route.query) && !('text' in route.query)) return
  const query = { ...route.query }
  delete query.mode
  delete query.text
  router.replace({ query })
})
const selectedDate = ref(format(new Date(), 'yyyy-MM-dd'))
const isEstimating = ref(false)
const isReadingLabel = ref(false)
const isSaving = ref(false)
const imageFile = ref<File | null>(null)
const imagePreview = ref<string | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const labelImageFile = ref<File | null>(null)
const labelFileInputRef = ref<HTMLInputElement | null>(null)
const labelFoodType = ref<FoodType>('other')
const correctionDialog = ref<InstanceType<typeof ModalDialog> | null>(null)
const correctionHint = ref('')
// Asks for one food per food or ingredient instead of one combined food
const splitIntoIngredients = ref(false)

// Result state
const result = ref<AiFood | null>(null)
// The input split into ingredients, each with the same fields as `result` plus
// its own editable weight
const splitResult = ref<SplitResult | null>(null)
// The consumed weight of a split result as typed, while the field is in use
const consumedWeightDraft = ref<FieldValue>(null)
const weight = ref<FieldValue>(null)
const saveToOwnFood = ref(false)
const labelNote = ref<string | null>(null)

// A new estimate or label is a new food, so the own-food option and the note
// start over
const resetSaveOptions = () => {
  saveToOwnFood.value = false
  labelNote.value = null
}

// Constants
const ESTIMATE_MODEL = 'gemini-3.8-flash'
const BASE_DAILY_ESTIMATE_LIMIT = 25
const PREMIUM_AI_DAILY_ESTIMATE_LIMIT = 100
const FREE_USER_DAILY_ESTIMATE_LIMIT = 3
const MAX_IMAGE_DIMENSION = 1024
const MAX_IMAGE_FILE_SIZE = 15 * 1024 * 1024 // 15MB
// Characters of user text passed to the model
const MAX_INPUT_LENGTH = 500

// Computed properties
const userIsAuthenticated = computed(() => store.user !== null)
const settings = computed(() => store.settings)

// Total estimates available per day for the current tier (not the remaining count)
const dailyEstimateLimit = computed(() => {
  if (!isPremium.value) return FREE_USER_DAILY_ESTIMATE_LIMIT
  if (isPremiumAI.value) return PREMIUM_AI_DAILY_ESTIMATE_LIMIT
  return BASE_DAILY_ESTIMATE_LIMIT
})

const remainingEstimates = computed(() => {
  // The server counts estimates by UTC day
  const today = new Date().toISOString().slice(0, 10)
  const estimateDate = settings.value.estimationDate
  const currentCount = estimateDate === today ? settings.value.estimationCount || 0 : 0
  return Math.max(0, dailyEstimateLimit.value - currentCount)
})

const isBusy = computed(() => isEstimating.value || isReadingLabel.value || isSaving.value)

// Longer text would be cut off before it reaches the model, so it is not sent.
// The description and the correction each have the full length.
const descriptionLength = computed(() => description.value.trim().length)
const isDescriptionTooLong = computed(() => descriptionLength.value > MAX_INPUT_LENGTH)
const correctionLength = computed(() => correctionHint.value.trim().length)
const isCorrectionTooLong = computed(() => correctionLength.value > MAX_INPUT_LENGTH)

const isLabelResult = computed(() => result.value?.source === 'label')

const labelFoodTypes = computed(() => [
  { title: t('phe-calculator.other'), value: 'other' },
  { title: t('phe-calculator.meat'), value: 'meat' },
  { title: t('phe-calculator.vegetable'), value: 'vegetable' },
  { title: t('phe-calculator.fruit'), value: 'fruit' }
])

const labelFactor = computed(() => pheFactor(labelFoodType.value))

// Computed Phe: use phePer100g directly, or fall back to protein × factor (the
// selectable food type factor for label results, the general one for estimates).
// The result below is computed from this exact value, so it and any later
// recalculation agree.
const pheReference = computed(() => {
  if (!result.value) return 0
  if (result.value.phePer100g !== null && !isNaN(result.value.phePer100g)) {
    return result.value.phePer100g
  }
  if (result.value.proteinPer100g !== null && !isNaN(result.value.proteinPer100g)) {
    return proteinPheReference(
      result.value.proteinPer100g,
      isLabelResult.value ? labelFoodType.value : 'other'
    )
  }
  return 0
})

const kcalReference = computed(() => {
  if (!result.value) return null
  if (result.value.kcalPer100g !== null && !isNaN(result.value.kcalPer100g)) {
    return result.value.kcalPer100g
  }
  return null
})

const isProteinFallback = computed(() => {
  if (!result.value) return false
  return (
    (result.value.phePer100g === null || isNaN(result.value.phePer100g)) &&
    result.value.proteinPer100g !== null &&
    !isNaN(result.value.proteinPer100g)
  )
})

const totalPhe = computed(() => scaleToWeight(pheReference.value, Number(weight.value)))

const totalKcal = computed(() => scaleOptional(kcalReference.value, Number(weight.value)))

const resultNutrientRows = computed(() =>
  nutrientRows(result.value?.nutrients, Number(weight.value), t)
)

const lacksPhe = (food: AiFood) => food.phePer100g === null && food.proteinPer100g === null

// An estimate's Phe per 100 g: the model's value, or protein × the general
// factor where it gave only protein. Estimates without either are refused when
// they arrive, so the last fallback is never shown.
const estimatedPheReference = (food: AiFood) => {
  if (food.phePer100g !== null) return food.phePer100g
  if (food.proteinPer100g !== null) return proteinPheReference(food.proteinPer100g, 'other')
  return 0
}

// Each ingredient with its values for the weight entered for it
const ingredientRows = computed(() =>
  (splitResult.value?.ingredients ?? []).map((ingredient) => {
    const pheReference = estimatedPheReference(ingredient)
    const kcalReference = ingredient.kcalPer100g
    return {
      ingredient,
      pheReference,
      kcalReference,
      phe: scaleToWeight(pheReference, Number(ingredient.weight)),
      kcal: scaleOptional(kcalReference, Number(ingredient.weight)),
      isProteinFallback: ingredient.phePer100g === null && ingredient.proteinPer100g !== null,
      nutrientRows: nutrientRows(ingredient.nutrients, Number(ingredient.weight), t)
    }
  })
)

// Summed from the rounded amounts, the same way the diary sums the entries
const ingredientsTotalPhe = computed(() =>
  ingredientRows.value.reduce((sum, row) => sum + row.phe, 0)
)
const ingredientsTotalKcal = computed(() => sumOfKnown(ingredientRows.value.map((row) => row.kcal)))
// Rounded like the weights it sums, so 0.1 + 0.2 shows as 0.3 and not as
// 0.30000000000000004
const ingredientsTotalWeight = computed(() =>
  roundReference(
    (splitResult.value?.ingredients ?? []).reduce(
      (sum, ingredient) => sum + (Number(ingredient.weight) || 0),
      0
    )
  )
)

// Methods
const resizeAndConvertToBase64 = (file: File) => {
  return new Promise<string>((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      let { width, height } = img
      if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
        const ratio = Math.min(MAX_IMAGE_DIMENSION / width, MAX_IMAGE_DIMENSION / height)
        width = Math.round(width * ratio)
        height = Math.round(height * ratio)
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      // A new canvas always has a 2D context, and a data URL always has a comma.
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, width, height)
      const dataUrl = canvas.toDataURL('image/jpeg', 0.8)
      resolve(dataUrl.split(',')[1]!)
      URL.revokeObjectURL(img.src)
    }
    img.onerror = () => {
      URL.revokeObjectURL(img.src)
      reject(new Error('Failed to load image'))
    }
    img.src = URL.createObjectURL(file)
  })
}

const onImageSelected = (event: Event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  if (!file.type.startsWith('image/')) {
    notifications.error(t('phe-calculator.estimate-error-invalid-image'))
    if (fileInputRef.value) fileInputRef.value.value = ''
    return
  }
  if (file.size > MAX_IMAGE_FILE_SIZE) {
    notifications.error(t('phe-calculator.estimate-error-image-too-large'))
    if (fileInputRef.value) fileInputRef.value.value = ''
    return
  }
  imageFile.value = file
  imagePreview.value = URL.createObjectURL(file)
}

const removeImage = () => {
  if (imagePreview.value) {
    URL.revokeObjectURL(imagePreview.value)
  }
  imageFile.value = null
  imagePreview.value = null
  if (fileInputRef.value) {
    fileInputRef.value.value = ''
  }
}

const sanitizePromptInput = (value: string) =>
  (value || '')
    .trim()
    .slice(0, MAX_INPUT_LENGTH)
    .replace(/"/g, '\\"')
    .replace(/\n/g, ' ')
    .replace(/\r/g, '')
    .replace(/\t/g, ' ')
    .trim()

// Checks the daily quota via server API and returns a ready-to-use model, or null
const requestAiModel = async () => {
  const auth = getAuth()
  const currentUser = auth.currentUser
  if (!currentUser) {
    notifications.error(t('phe-calculator.estimate-error-firebase'))
    return null
  }

  const token = await currentUser.getIdToken()

  const checkResponse = await $fetch<{ allowed: boolean; dailyLimit: number }>(
    '/api/gemini/check',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    }
  )

  if (!checkResponse.allowed) {
    notifications.error(
      t('phe-calculator.estimate-error-daily-limit', { limit: checkResponse.dailyLimit })
    )
    return null
  }

  let firebaseApp: FirebaseApp
  try {
    firebaseApp = getApp()
  } catch {
    notifications.error(t('phe-calculator.estimate-error-firebase'))
    return null
  }

  const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() })
  return getGenerativeModel(ai, {
    model: ESTIMATE_MODEL,
    generationConfig: { responseMimeType: 'application/json' }
  })
}

const notifyAiError = (error: unknown) => {
  type AiFailure = { message?: string; type?: string; error?: { message?: string; type?: string } }
  const failure = error as AiFailure | null
  const errorMessage = failure?.message || failure?.error?.message || ''
  const errorType = failure?.type || failure?.error?.type || ''

  if (
    errorType === 'RESOURCE_EXHAUSTED' ||
    errorMessage.includes('quota') ||
    errorMessage.includes('Quota exceeded') ||
    errorMessage.includes('rate limit')
  ) {
    notifications.error(t('phe-calculator.estimate-error-quota'))
  } else {
    notifications.error(t('phe-calculator.estimate-error'))
  }
}

const appLanguageName = () => {
  const languageMap: Record<string, string> = {
    en: 'English',
    de: 'German',
    es: 'Spanish',
    fr: 'French'
  }
  return languageMap[locale.value] || 'English'
}

// A model can return arbitrary precision, so everything it hands back is capped
// at the same two decimals the app uses for every value it computes itself
// (protein × factor in the Phe calculator and the scanner, g → mg in food
// search). Values copied from a food database or typed by the user are not
// rounded at all — they are stored exactly as published or entered.
const parseNutrientNumber = (value: unknown): number | null => {
  // Model output is free-form JSON, so `true`, `[]` or `[5]` can turn up where a
  // number belongs — all of which coerce to a plausible-looking number
  if (!isReported(value) || Number(value) < 0) return null
  const parsed = Number(value)
  const capped = roundReference(parsed)
  // The cap is there to trim excess decimals like 12.3456789, not to turn a
  // reported trace into "none". BLS keeps salt down to five decimals, so a
  // small value is kept at that depth and reaches the grid as "< 0.01" — the
  // same as it would from any other source, instead of a flat 0.
  return capped === 0 && parsed > 0 ? Math.round(parsed * 100000) / 100000 : capped
}

const COMMON_NUTRIENT_FIELDS = {
  protein: 'proteinPer100g',
  fat: 'fatPer100g',
  carbs: 'carbsPer100g',
  sugar: 'sugarPer100g',
  fiber: 'fiberPer100g',
  salt: 'saltPer100g'
}

// The common nutrients per 100 g, from either response shape. What the model
// left out is omitted rather than stored as null, so a label that only prints
// protein and salt yields just those two.
const parseCommonNutrients = (data: Record<string, unknown>): FoodNutrients | null => {
  const entries = Object.entries(COMMON_NUTRIENT_FIELDS)
    .map(([key, field]): [string, number | null] => [key, parseNutrientNumber(data[field])])
    .filter(([, value]) => value !== null)
  return entries.length > 0 ? Object.fromEntries(entries) : null
}

// Free-form model text, kept only where it is a non-empty string
const parseModelText = (value: unknown) =>
  value && typeof value === 'string' && value.trim() !== '' ? value.trim() : null

// One estimated food, from the whole-meal response or one of its ingredients
const parseEstimatedFood = (foodData: Record<string, unknown>): AiFood => {
  // A serving size of 0 or less is not a serving, so it falls back to the
  // default weight rather than being offered as one
  const servingSize = parseNutrientNumber(foodData.weightInGrams)

  return {
    source: 'estimate',
    name: parseModelText(foodData.name),
    emoji: parseModelText(foodData.emoji),
    phePer100g: parseNutrientNumber(foodData.phePer100g),
    proteinPer100g: parseNutrientNumber(foodData.proteinPer100g),
    kcalPer100g: parseNutrientNumber(foodData.kcalPer100g),
    weightInGrams: servingSize !== null && servingSize > 0 ? servingSize : null,
    explanation: parseModelText(foodData.explanation),
    nutrients: parseCommonNutrients(foodData)
  }
}

// With a correction, the result on screen is estimated again and stays if that
// fails.
const estimateFoodValues = async (correction = '') => {
  if (isBusy.value) return

  isEstimating.value = true
  const previousResult = result.value
  const previousSplitResult = splitResult.value
  const sanitizedCorrection = sanitizePromptInput(correction)
  const hasCorrection =
    sanitizedCorrection !== '' && (previousResult !== null || previousSplitResult !== null)
  result.value = null
  splitResult.value = null

  try {
    const hasText = description.value && description.value.trim() !== ''
    const hasImage = !!imageFile.value

    if (!hasText && !hasImage) {
      notifications.error(t('phe-calculator.estimate-error-no-input'))
      return
    }

    const sanitizedText = sanitizePromptInput(description.value)
    // A correction redoes the result on screen, so it keeps that result's
    // shape whatever the switch is set to now
    const split = hasCorrection ? previousSplitResult !== null : splitIntoIngredients.value

    const model = await requestAiModel()
    if (!model) return

    const appLanguage = appLanguageName()

    // A split result is corrected as it is shown: without the ingredients the
    // user removed and with the weights they entered
    const previousEstimate = !hasCorrection
      ? ''
      : previousSplitResult
        ? JSON.stringify({
            name: previousSplitResult.name,
            emoji: previousSplitResult.emoji,
            items: previousSplitResult.ingredients.map(
              ({ id, weight, showNutrients, ...food }) => ({ ...food, weightInGrams: weight })
            )
          })
        : JSON.stringify(previousResult)

    const prompt = split
      ? `Identify the food(s) and split each dish into its main ingredients. Estimate nutritional values for each item separately. Consider all provided inputs together (text description and/or image). Use ${appLanguage} for values. Use null for unknown values. Base estimates on typical nutritional databases. Cross-check that phePer100g is plausible relative to proteinPer100g.${hasText ? `\n\nText description: "${sanitizedText}"` : ''}${hasCorrection ? `\n\nPrevious estimate: ${previousEstimate}\nUser correction: "${sanitizedCorrection}"` : ''}

Return JSON:
{
  "name": string (short descriptive name) or null,
  "emoji": string (exactly one emoji character) or null,
  "items": [
    {
      "name": string (short descriptive name) or null,
      "phePer100g": number (phenylalanine in mg per 100g) or null,
      "kcalPer100g": number (calories in kcal per 100g) or null,
      "proteinPer100g": number (protein in g per 100g) or null,
      "fatPer100g": number (fat in g per 100g) or null,
      "carbsPer100g": number (carbohydrates in g per 100g) or null,
      "sugarPer100g": number (sugars in g per 100g) or null,
      "fiberPer100g": number (fiber in g per 100g) or null,
      "saltPer100g": number (salt in g per 100g) or null,
      "weightInGrams": number (weight or typical serving size in g) or null,
      "emoji": string (exactly one emoji character) or null,
      "explanation": string (maximum 140 characters) or null
    }
  ]
}`
      : `Identify the food(s) and estimate (combined) nutritional values. Consider all provided inputs together (text description and/or image). Use ${appLanguage} for values. Use null for unknown values. Base estimates on typical nutritional databases. Cross-check that phePer100g is plausible relative to proteinPer100g.${hasText ? `\n\nText description: "${sanitizedText}"` : ''}${hasCorrection ? `\n\nPrevious estimate: ${previousEstimate}\nUser correction: "${sanitizedCorrection}"` : ''}

Return JSON:
{
  "name": string (short descriptive name) or null,
  "phePer100g": number (phenylalanine in mg per 100g) or null,
  "kcalPer100g": number (calories in kcal per 100g) or null,
  "proteinPer100g": number (protein in g per 100g) or null,
  "fatPer100g": number (fat in g per 100g) or null,
  "carbsPer100g": number (carbohydrates in g per 100g) or null,
  "sugarPer100g": number (sugars in g per 100g) or null,
  "fiberPer100g": number (fiber in g per 100g) or null,
  "saltPer100g": number (salt in g per 100g) or null,
  "weightInGrams": number (total weight or typical serving size in g) or null,
  "emoji": string (exactly one emoji character) or null,
  "explanation": string (maximum 140 characters) or null
}`

    // Build content parts
    const contentParts: (string | Part)[] = [prompt]
    if (hasImage) {
      const base64Data = await resizeAndConvertToBase64(imageFile.value!)
      contentParts.push({
        type: 'inlineData',
        inlineData: { mimeType: 'image/jpeg', data: base64Data }
      })
    }

    const aiResult = await model.generateContent(contentParts)
    const text = aiResult.response.text()

    const foodData = parseModelJson(text)
    if (!foodData) throw new Error('No JSON found in response')

    if (split) {
      const items = Array.isArray(foodData.items)
        ? foodData.items.filter(
            (item: unknown): item is Record<string, unknown> =>
              item !== null && typeof item === 'object'
          )
        : []
      if (items.length === 0) throw new Error('No items in response')

      const foods = items.map(parseEstimatedFood)
      // Phe is what the result is for: without Phe or protein to derive it from,
      // the estimate failed, like a label without either
      if (foods.some(lacksPhe)) throw new Error('No Phe or protein in response')

      splitResult.value = {
        name: parseModelText(foodData.name),
        emoji: parseModelText(foodData.emoji),
        ingredients: foods.map((food, index) => {
          return { ...food, id: index, weight: food.weightInGrams || 100, showNutrients: false }
        })
      }
    } else {
      const food = parseEstimatedFood(foodData)
      if (lacksPhe(food)) throw new Error('No Phe or protein in response')
      result.value = food
      weight.value = food.weightInGrams || 100
    }

    resetSaveOptions()

    notifications.success(t('phe-calculator.estimate-success'))
  } catch (error) {
    console.error('Error estimating food values:', error)
    notifyAiError(error)
  } finally {
    if (hasCorrection && !result.value && !splitResult.value) {
      result.value = previousResult
      splitResult.value = previousSplitResult
    }
    isEstimating.value = false
  }
}

const readLabel = async () => {
  if (isBusy.value || !labelImageFile.value) return

  isReadingLabel.value = true
  result.value = null
  splitResult.value = null
  resetSaveOptions()

  try {
    const model = await requestAiModel()
    if (!model) return

    const prompt = `Read the nutrition facts label in the image. Extract only values printed on the label. Do not estimate or guess missing values. If values are printed per serving or per portion only, convert them to per 100g using the printed serving size. If energy is printed only in kJ, convert it to kcal. If phenylalanine is printed in g, convert it to mg.

Return JSON:
{
  "isNutritionLabel": boolean (true only if the image shows a nutrition facts label),
  "proteinPer100g": number (protein in g per 100g) or null,
  "kcalPer100g": number (energy in kcal per 100g) or null,
  "phePer100g": number (phenylalanine in mg per 100g, ONLY if phenylalanine is explicitly printed on the label) or null,
  "fatPer100g": number (fat in g per 100g) or null,
  "carbsPer100g": number (carbohydrates in g per 100g) or null,
  "sugarPer100g": number (sugars in g per 100g) or null,
  "fiberPer100g": number (fiber in g per 100g) or null,
  "saltPer100g": number (salt in g per 100g) or null,
  "servingSizeInGrams": number (serving size in g if printed) or null
}`

    const base64Data = await resizeAndConvertToBase64(labelImageFile.value)
    const aiResult = await model.generateContent([
      prompt,
      { type: 'inlineData', inlineData: { mimeType: 'image/jpeg', data: base64Data } }
    ])
    const text = aiResult.response.text()

    const labelData = parseModelJson(text)
    if (!labelData) throw new Error('No JSON found in response')

    const phePer100g = parseNutrientNumber(labelData.phePer100g)
    const proteinPer100g = parseNutrientNumber(labelData.proteinPer100g)
    const kcalPer100g = parseNutrientNumber(labelData.kcalPer100g)
    const servingSize = parseNutrientNumber(labelData.servingSizeInGrams)

    if (labelData.isNutritionLabel !== true || (phePer100g === null && proteinPer100g === null)) {
      notifications.error(t('ai-calculator.label-error'))
      return
    }

    result.value = {
      source: 'label',
      name: '',
      emoji: null,
      phePer100g,
      proteinPer100g,
      kcalPer100g,
      weightInGrams: servingSize && servingSize > 0 ? servingSize : null,
      explanation: null,
      nutrients: parseCommonNutrients(labelData)
    }

    weight.value = result.value.weightInGrams || 100
    labelFoodType.value = 'other'

    notifications.success(t('ai-calculator.label-success'))
  } catch (error) {
    console.error('Error reading label:', error)
    notifyAiError(error)
  } finally {
    isReadingLabel.value = false
  }
}

const onLabelImageSelected = async (event: Event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (labelFileInputRef.value) labelFileInputRef.value.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) {
    notifications.error(t('phe-calculator.estimate-error-invalid-image'))
    return
  }
  if (file.size > MAX_IMAGE_FILE_SIZE) {
    notifications.error(t('phe-calculator.estimate-error-image-too-large'))
    return
  }
  labelImageFile.value = file
  await readLabel()
}

const openCorrectionDialog = () => {
  correctionHint.value = ''
  correctionDialog.value?.openDialog()
}

const submitCorrection = async () => {
  if (!correctionHint.value || correctionHint.value.trim() === '') return
  if (isCorrectionTooLong.value) return
  correctionDialog.value?.closeDialog()
  await estimateFoodValues(correctionHint.value)
}

// Nothing is saved yet, but getting a removed ingredient back would take a new
// estimate, so the removal can be undone
const removeIngredient = (id: number) => {
  // Only offered while a split result is shown.
  const current = splitResult.value!
  const index = current.ingredients.findIndex((ingredient) => ingredient.id === id)
  if (index === -1) return
  const removed = current.ingredients[index]!
  current.ingredients = current.ingredients.filter((ingredient) => ingredient.id !== id)

  notifications.success(t('ai-calculator.ingredient-removed'), {
    undoAction: () => {
      // A newer estimate has replaced the list in the meantime
      if (splitResult.value !== current) return
      current.ingredients.splice(Math.min(index, current.ingredients.length), 0, removed)
    },
    undoLabel: t('common.undo')
  })
}

// The ingredients are a recipe and the total weight is the part of it that was
// eaten, so every ingredient is scaled by the same factor. A scaled weight is a
// value the app computes, so it gets the same two decimals as the others; the
// floor of 0.01 g keeps it a weight the diary accepts. Each typed value is
// applied to the weights from when typing started, so one typed on the way
// ("4" before "400") does not shrink the recipe for good. They are kept by
// ingredient id: an ingredient removed or restored meanwhile leaves the others'
// weights where they belong, and one new to the list joins at its own.
let recipeWeights: Map<number, number> | null = null

const startConsumedWeight = () => {
  recipeWeights = new Map()
}

// The field never sends undefined, but its type allows it; the template shows
// undefined and null alike.
const updateConsumedWeight = (value: FieldValue | undefined) => {
  consumedWeightDraft.value = value ?? null
  const weights = (recipeWeights ??= new Map())

  // Only shown while a split result is.
  const ingredients = splitResult.value!.ingredients
  for (const ingredient of ingredients) {
    if (!weights.has(ingredient.id)) {
      weights.set(ingredient.id, Number(ingredient.weight) || 0)
    }
  }

  // Every ingredient has a weight in the map after the loop above.
  const target = Number(value)
  const recipeTotal = ingredients.reduce((sum, ingredient) => sum + weights.get(ingredient.id)!, 0)
  if (!(target > 0) || !(recipeTotal > 0)) return

  for (const ingredient of ingredients) {
    const recipeWeight = weights.get(ingredient.id)!
    if (recipeWeight > 0) {
      ingredient.weight = Math.max(0.01, roundReference((recipeWeight * target) / recipeTotal))
    }
  }
}

// Afterwards the field shows the sum of the ingredients again
const endConsumedWeight = () => {
  consumedWeightDraft.value = null
  recipeWeights = null
}

// A new result is a new recipe. The field is not always left before one
// arrives, so nothing typed for the previous result carries over.
watch(splitResult, endConsumedWeight)

// Every ingredient becomes its own diary entry, written in one request so the
// diary never holds only part of the meal
const saveIngredients = async () => {
  if (!store.user || store.settings.healthDataConsent !== true) {
    notifications.error(t('health-consent.no-consent'))
    return
  }

  if (!splitResult.value) return

  const entryDate = selectedDate.value
  const shouldSaveToOwnFood = saveToOwnFood.value
  isSaving.value = true

  try {
    const logEntries = await Promise.all(
      ingredientRows.value.map((row) =>
        ensureEmojiForLogEntry<AiEntry>({
          name: row.ingredient.name || t('ai-calculator.title'),
          emoji: row.ingredient.emoji || null,
          icon: null,
          pheReference: row.pheReference,
          kcalReference: row.kcalReference,
          weight: Number(row.ingredient.weight),
          phe: row.phe,
          kcal: row.kcal,
          // The model's account of how it arrived at the values, as for a
          // single estimate
          note: row.ingredient.explanation,
          source: 'ai-estimate',
          ...(row.ingredient.nutrients && { nutrients: row.ingredient.nutrients }),
          // Only when the Phe above was derived from that protein
          ...(row.isProteinFallback && { factor: PHE_FACTORS.other })
        })
      )
    )

    // The diary comes first: if it fails, nothing is saved anywhere and a retry
    // starts clean. The own foods follow one at a time, since each save checks
    // the foods already stored.
    await addFoodItemsToDiary({ date: entryDate, items: logEntries })

    let ownFoodOutcomes: OwnFoodSaveOutcome[] | null = null
    if (shouldSaveToOwnFood) {
      ownFoodOutcomes = []
      for (const logEntry of logEntries) {
        ownFoodOutcomes.push(
          await saveAlongsideDiary({
            name: logEntry.name,
            icon: null,
            emoji: logEntry.emoji || null,
            phe: logEntry.pheReference,
            kcal: logEntry.kcalReference,
            note: logEntry.note,
            source: logEntry.source,
            ...(logEntry.nutrients && { nutrients: logEntry.nutrients }),
            ...(logEntry.factor && { factor: logEntry.factor })
          })
        )
      }
    }

    reportSavedMany(ownFoodOutcomes)
    navigateTo(localePath({ name: 'diary', query: dayQuery(entryDate) }))
  } catch (error) {
    console.error('Save error:', error)
  } finally {
    isSaving.value = false
  }
}

const save = async () => {
  if (!store.user || store.settings.healthDataConsent !== true) {
    notifications.error(t('health-consent.no-consent'))
    return
  }

  if (!result.value) return

  // Capture the options once for both records.
  const shouldSaveToOwnFood = saveToOwnFood.value
  const entryDate = selectedDate.value
  // A read label has a note field, an estimate brings the model's explanation
  const entryNote = isLabelResult.value ? labelNote.value : result.value.explanation

  let logEntry: AiEntry = {
    name: result.value.name || t('ai-calculator.title'),
    emoji: result.value.emoji || null,
    icon: null,
    pheReference: pheReference.value,
    kcalReference: kcalReference.value,
    weight: Number(weight.value),
    phe: totalPhe.value,
    kcal: totalKcal.value,
    note: entryNote?.trim() || null,
    // A read label is a calculation from printed values, so it is kept apart
    // from an estimate
    source: isLabelResult.value ? 'ai-label' : 'ai-estimate',
    ...(result.value.nutrients && { nutrients: result.value.nutrients }),
    // Only when the Phe above was derived from that protein
    ...(isProteinFallback.value && {
      factor: isLabelResult.value ? labelFactor.value : PHE_FACTORS.other
    })
  }

  isSaving.value = true

  // Only label results whose Phe was converted from protein have a type to check.
  if (isLabelResult.value && isProteinFallback.value) {
    const chosenType = labelFoodType.value
    const labelProtein = result.value.proteinPer100g
    const pheUnder = (foodType: FoodType) =>
      scaleToWeight(proteinPheReference(labelProtein, foodType), logEntry.weight)

    const correctedType = await confirmFoodType(logEntry.name, chosenType, pheUnder)
    if (correctedType === null) {
      isSaving.value = false
      return
    }
    if (correctedType !== chosenType) {
      const reference = proteinPheReference(labelProtein, correctedType)
      logEntry = {
        ...logEntry,
        pheReference: reference,
        phe: scaleToWeight(reference, logEntry.weight),
        factor: pheFactor(correctedType)
      }
      labelFoodType.value = correctedType
    }
  }

  // Reported together with the diary entry below, rather than as a failure of
  // the whole save
  let ownFoodOutcome: OwnFoodSaveOutcome | null = null

  try {
    logEntry = await ensureEmojiForLogEntry(logEntry)

    // The own food stores the same reference the diary entry is calculated
    // from, with the same note and provenance.
    if (shouldSaveToOwnFood) {
      ownFoodOutcome = await saveAlongsideDiary({
        name: logEntry.name,
        icon: null,
        emoji: logEntry.emoji || null,
        phe: logEntry.pheReference,
        kcal: logEntry.kcalReference,
        note: logEntry.note,
        source: logEntry.source,
        ...(logEntry.nutrients && { nutrients: logEntry.nutrients }),
        ...(logEntry.factor && { factor: logEntry.factor })
      })
    }

    await addFoodItemToDiary({
      date: entryDate,
      ...logEntry
    })
    reportSaved(ownFoodOutcome)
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
      en: '/ai-calculator',
      de: '/ki-rechner',
      es: '/calculadora-ia',
      fr: '/calculateur-ia'
    }
  }
})

useSeoMeta({
  title: () => t('ai-calculator.title'),
  description: () => t('ai-calculator.description')
})

defineOgImage('Default', {
  title: () => t('ai-calculator.title') + ' - PKU Tools',
  description: () => t('ai-calculator.description')
})
</script>

<template>
  <div>
    <PageHeader :title="$t('ai-calculator.title')" />

    <div v-if="!userIsAuthenticated">
      <p class="text-gray-600 dark:text-gray-400 mb-6">{{ $t('ai-calculator.description') }}</p>
      <NuxtLink
        type="button"
        :to="$localePath('sign-in')"
        class="rounded-full bg-black/5 dark:bg-white/15 px-3 py-1.5 text-sm font-semibold text-gray-900 dark:text-gray-300 shadow-xs hover:bg-black/10 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 mr-3 mb-6"
      >
        {{ $t('sign-in.title') }}
      </NuxtLink>
    </div>

    <input
      ref="fileInputRef"
      type="file"
      accept="image/*"
      capture="environment"
      class="hidden"
      :disabled="isBusy"
      @change="onImageSelected"
    />

    <input
      ref="labelFileInputRef"
      type="file"
      accept="image/*"
      capture="environment"
      class="hidden"
      :disabled="isBusy"
      @change="onLabelImageSelected"
    />

    <div v-if="userIsAuthenticated" class="mt-2">
      <div class="inline-flex rounded-full bg-black/5 dark:bg-white/10 p-1 mb-4">
        <button
          type="button"
          class="inline-flex items-center rounded-full px-4 py-1.5 text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          :class="
            mode === 'estimate'
              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
          "
          :aria-pressed="mode === 'estimate'"
          :disabled="isBusy"
          @click="mode = 'estimate'"
        >
          {{ $t('ai-calculator.mode-estimate') }}
        </button>
        <button
          type="button"
          class="inline-flex items-center rounded-full px-4 py-1.5 text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          :class="
            mode === 'label'
              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
          "
          :aria-pressed="mode === 'label'"
          :disabled="isBusy"
          @click="mode = 'label'"
        >
          {{ $t('ai-calculator.mode-label') }}
        </button>
      </div>

      <template v-if="mode === 'estimate'">
        <label
          for="description"
          class="block text-sm font-medium leading-6 text-gray-900 dark:text-gray-300"
        >
          {{ $t('ai-calculator.input-label') }}
        </label>
        <div class="mt-1">
          <textarea
            id="description"
            v-model="description"
            v-auto-grow
            rows="1"
            :disabled="isBusy"
            class="block w-full rounded-lg border-0 bg-white py-1.5 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-sky-500 sm:text-sm sm:leading-6 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
          />
        </div>
        <p
          v-if="isDescriptionTooLong"
          class="mt-1 text-right text-xs text-red-600 dark:text-red-400"
        >
          {{ descriptionLength }} / {{ MAX_INPUT_LENGTH }}
        </p>

        <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            type="button"
            class="rounded-full bg-black/5 px-3 py-1.5 text-sm font-semibold text-gray-900 shadow-xs hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:bg-white/15 dark:text-gray-300 dark:hover:bg-white/10 dark:focus-visible:outline-gray-400 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer h-9 flex items-center"
            :disabled="isBusy"
            :title="$t('phe-calculator.add-photo')"
            @click="fileInputRef?.click()"
          >
            <LucideCamera class="h-5 w-5" />
            <span class="ml-1">{{ $t('ai-calculator.analyze-photo') }}</span>
          </button>

          <label
            class="flex cursor-pointer items-center gap-2 text-sm font-medium text-gray-900 dark:text-gray-300"
          >
            <ToggleSwitch
              v-model="splitIntoIngredients"
              small
              thin
              :disabled="isBusy"
              class="disabled:opacity-50 disabled:cursor-not-allowed"
            />
            <span>{{ $t('ai-calculator.split-ingredients') }}</span>
          </label>
        </div>

        <div v-if="imageFile" class="flex items-center gap-4 mt-3">
          <div class="relative">
            <img
              :src="imagePreview ?? undefined"
              :alt="$t('phe-calculator.image-preview')"
              class="h-24 w-24 rounded-lg object-cover border border-gray-200 dark:border-gray-700"
            />
            <button
              type="button"
              class="absolute -top-2 -right-2 rounded-full bg-red-500 p-0.5 text-white shadow-xs hover:bg-red-600 cursor-pointer"
              :title="$t('phe-calculator.remove-photo')"
              :aria-label="$t('phe-calculator.remove-photo')"
              @click="removeImage"
            >
              <LucideX class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <button
          type="button"
          class="mt-3 rounded-full bg-sky-500 px-3 py-1.5 text-sm font-semibold text-white shadow-xs hover:bg-sky-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:bg-sky-500 dark:shadow-none dark:hover:bg-sky-400 dark:focus-visible:outline-sky-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer h-9 flex items-center"
          :disabled="
            isBusy ||
            ((!description || description.trim() === '') && !imageFile) ||
            isDescriptionTooLong ||
            remainingEstimates === 0
          "
          @click="estimateFoodValues()"
        >
          <span v-if="isEstimating">{{ $t('phe-calculator.estimating') }}</span>
          <span v-else>{{ $t('phe-calculator.estimate') }}</span>
        </button>
      </template>

      <div v-else>
        <p class="text-sm text-gray-600 dark:text-gray-400">
          {{ $t('ai-calculator.label-info') }}
        </p>
        <button
          type="button"
          class="mt-3 rounded-full bg-sky-500 px-3 py-1.5 text-sm font-semibold text-white shadow-xs hover:bg-sky-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:bg-sky-500 dark:shadow-none dark:hover:bg-sky-400 dark:focus-visible:outline-sky-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer h-9 flex items-center"
          :disabled="isBusy || remainingEstimates === 0"
          @click="labelFileInputRef?.click()"
        >
          <span>
            <template v-if="isReadingLabel">{{ $t('ai-calculator.reading-label') }}</template>
            <template v-else>{{ $t('ai-calculator.read-label') }}</template>
          </span>
        </button>
      </div>
    </div>

    <fieldset
      v-if="result"
      :disabled="isSaving"
      class="mt-6 min-w-0 rounded-xl border-0 bg-white p-4 shadow-sm ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-700"
    >
      <div class="flex items-start justify-between gap-3 mb-4">
        <h2 v-if="!isLabelResult" class="text-xl font-semibold text-gray-900 dark:text-white">
          <span v-if="result.emoji">{{ result.emoji }}&nbsp;</span>{{ result.name }}
        </h2>
        <NoteInput v-else v-model="labelNote" class="min-w-0 flex-1">
          <TextInput v-model="result.name" id-name="food-name" :label="$t('common.food-name')" />
        </NoteInput>
        <button
          v-if="!isLabelResult"
          type="button"
          class="shrink-0 inline-flex items-center gap-1 rounded-full bg-black/5 px-3 py-1.5 text-xs font-semibold text-gray-900 shadow-xs hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:bg-white/15 dark:text-gray-300 dark:hover:bg-white/10 dark:focus-visible:outline-gray-400 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          :disabled="isBusy || remainingEstimates === 0"
          :title="$t('ai-calculator.correct-title')"
          @click="openCorrectionDialog"
        >
          <LucidePencil class="h-4 w-4" />
          <span>{{ $t('ai-calculator.correct') }}</span>
        </button>
      </div>

      <div
        v-if="result.explanation"
        class="text-sm text-gray-600 dark:text-gray-400 italic wrap-break-word mb-4"
      >
        {{ result.explanation }}
      </div>

      <!-- A printed Phe value is used as it is, so protein is only shown when it
           is what the Phe is converted from. Everything else the label carries
           is in the nutrient grid below. -->
      <div v-if="isLabelResult" class="flex gap-4 text-gray-600 dark:text-gray-400 mb-4">
        <span v-if="result.phePer100g !== null" class="flex-1"
          >{{ formatNumber(result.phePer100g) }} {{ $t('common.mg-phe-per-100g') }}</span
        >
        <span v-else-if="result.proteinPer100g !== null" class="flex-1"
          >{{ formatNumber(result.proteinPer100g) }} {{ $t('common.g-protein-per-100g') }}</span
        >
        <span v-if="kcalReference !== null" class="flex-1"
          >{{ formatNumber(kcalReference) }} {{ $t('common.kcal-per-100g') }}</span
        >
      </div>
      <div v-else class="flex gap-4 text-gray-600 dark:text-gray-400 mb-4">
        <span class="flex-1"
          >{{ formatNumber(pheReference) }} {{ $t('common.mg-phe-per-100g') }}</span
        >
        <span v-if="kcalReference !== null" class="flex-1"
          >{{ formatNumber(kcalReference) }} {{ $t('common.kcal-per-100g') }}</span
        >
      </div>

      <div
        v-if="isProteinFallback && !isLabelResult"
        class="text-xs text-amber-600 dark:text-amber-400 mb-3"
      >
        {{ $t('ai-calculator.protein-fallback-note') }}
      </div>

      <SelectMenu
        v-if="isLabelResult && result.phePer100g === null"
        v-model="labelFoodType"
        id-name="food-type"
        :label="$t('common.food-type')"
      >
        <option v-for="option in labelFoodTypes" :key="option.value" :value="option.value">
          {{ option.title }}
        </option>
      </SelectMenu>

      <div class="-mb-3 flex items-end gap-3">
        <NumberInput
          v-model.number="weight"
          id-name="weight"
          :label="$t('ai-calculator.serving-size')"
          class="min-w-0 flex-1"
        />
        <DateButton v-model="selectedDate" id-name="date" :label="$t('common.date')" />
      </div>

      <div class="flex gap-4 my-4">
        <span class="flex-1 text-lg">
          <template v-if="isProteinFallback && !isLabelResult">≈</template>
          <template v-else>=</template>
          {{ totalPhe }} mg Phe
        </span>
        <span v-if="kcalReference !== null" class="flex-1 text-lg">= {{ totalKcal }} kcal</span>
      </div>

      <!-- Nutrient breakdown for the entered weight -->
      <div
        v-if="resultNutrientRows.length > 0"
        class="mb-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-400"
      >
        <div v-for="row in resultNutrientRows" :key="row.key" class="flex justify-between">
          <span>{{ row.label }}</span>
          <span>{{ formatNumber(row.value) }} g</span>
        </div>
      </div>

      <SaveToOwnFood v-model="saveToOwnFood" />

      <PrimaryButton
        :text="$t('common.add')"
        :loading="isSaving"
        :loading-text="$t('common.saving')"
        :disabled="isLabelResult && !result.name?.trim()"
        @click="save"
      />
    </fieldset>

    <fieldset
      v-if="splitResult"
      :disabled="isSaving"
      class="mt-6 min-w-0 rounded-xl border-0 bg-white p-4 shadow-sm ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-700"
    >
      <div class="flex items-start justify-between gap-3 mb-4">
        <h2 class="text-xl font-semibold text-gray-900 dark:text-white">
          <span v-if="splitResult.emoji">{{ splitResult.emoji }}&nbsp;</span>{{ splitResult.name }}
        </h2>
        <button
          type="button"
          class="shrink-0 inline-flex items-center gap-1 rounded-full bg-black/5 px-3 py-1.5 text-xs font-semibold text-gray-900 shadow-xs hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:bg-white/15 dark:text-gray-300 dark:hover:bg-white/10 dark:focus-visible:outline-gray-400 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          :disabled="isBusy || remainingEstimates === 0"
          :title="$t('ai-calculator.correct-title')"
          @click="openCorrectionDialog"
        >
          <LucidePencil class="h-4 w-4" />
          <span>{{ $t('ai-calculator.correct') }}</span>
        </button>
      </div>

      <div class="-mb-3 flex items-end gap-3">
        <NumberInput
          :model-value="consumedWeightDraft ?? ingredientsTotalWeight"
          id-name="total-weight"
          :label="$t('ai-calculator.total-weight')"
          class="min-w-0 flex-1"
          @update:model-value="updateConsumedWeight"
          @focusin="startConsumedWeight"
          @focusout="endConsumedWeight"
        />
        <DateButton v-model="selectedDate" id-name="date" :label="$t('common.date')" />
      </div>

      <div class="flex gap-4 my-4">
        <span class="flex-1">
          <template v-if="ingredientRows.some((row) => row.isProteinFallback)">≈</template>
          <template v-else>=</template>
          {{ ingredientsTotalPhe }} mg Phe {{ $t('app.total') }}
        </span>
        <span v-if="ingredientsTotalKcal !== null" class="flex-1"
          >= {{ ingredientsTotalKcal }} kcal {{ $t('app.total') }}</span
        >
      </div>

      <h3
        class="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mt-6"
      >
        {{ $t('ai-calculator.split-ingredients-heading') }}
      </h3>
      <ul class="divide-y divide-gray-200 dark:divide-gray-700 mb-2">
        <li v-for="row in ingredientRows" :key="row.ingredient.id" class="py-4">
          <div class="flex items-start justify-between gap-3 mb-1">
            <h4 class="font-semibold text-gray-900 dark:text-white">
              <span v-if="row.ingredient.emoji">{{ row.ingredient.emoji }}&nbsp;</span
              >{{ row.ingredient.name }}
            </h4>
            <button
              v-if="ingredientRows.length > 1"
              type="button"
              class="shrink-0 rounded-full p-1 text-gray-500 hover:bg-black/5 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-200 cursor-pointer"
              :title="$t('ai-calculator.remove-ingredient')"
              :aria-label="$t('ai-calculator.remove-ingredient')"
              @click="removeIngredient(row.ingredient.id)"
            >
              <LucideX class="h-4 w-4" />
            </button>
          </div>

          <div
            v-if="row.ingredient.explanation"
            class="text-sm text-gray-600 dark:text-gray-400 italic wrap-break-word mb-2"
          >
            {{ row.ingredient.explanation }}
          </div>

          <div v-if="row.isProteinFallback" class="text-xs text-amber-600 dark:text-amber-400 mb-2">
            {{ $t('ai-calculator.protein-fallback-note') }}
          </div>

          <NumberInput
            v-model.number="row.ingredient.weight"
            :id-name="`ingredient-weight-${row.ingredient.id}`"
            :label="$t('ai-calculator.serving-size')"
          />

          <div class="flex items-center gap-4">
            <span class="flex-1">
              <template v-if="row.isProteinFallback">≈</template>
              <template v-else>=</template>
              {{ row.phe }} mg Phe
            </span>
            <span class="flex flex-1 min-w-0 items-center justify-between gap-1">
              <span v-if="row.kcal !== null">= {{ row.kcal }} kcal</span>
              <button
                v-if="row.nutrientRows.length > 0"
                type="button"
                class="-my-1 ml-auto inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md py-1 text-sm font-medium text-gray-700 hover:text-gray-900 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-gray-300 dark:hover:text-white"
                :aria-expanded="row.ingredient.showNutrients"
                :aria-label="
                  $t(row.ingredient.showNutrients ? 'common.hide-details' : 'common.show-details')
                "
                @click="row.ingredient.showNutrients = !row.ingredient.showNutrients"
              >
                <span aria-hidden="true">{{ $t('common.more') }}</span>
                <LucideChevronDown
                  class="h-4 w-4 transition-transform"
                  :class="row.ingredient.showNutrients ? 'rotate-180' : ''"
                  aria-hidden="true"
                />
              </button>
            </span>
          </div>

          <!-- Nutrient breakdown for the entered weight -->
          <div
            v-if="row.ingredient.showNutrients && row.nutrientRows.length > 0"
            class="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-400"
          >
            <div
              v-for="nutrient in row.nutrientRows"
              :key="nutrient.key"
              class="flex justify-between"
            >
              <span>{{ nutrient.label }}</span>
              <span>{{ formatNumber(nutrient.value) }} g</span>
            </div>
          </div>
        </li>
      </ul>

      <!-- One option for every food in the list -->
      <SaveToOwnFood v-model="saveToOwnFood" class="mt-4" />

      <PrimaryButton
        :text="$t('common.add')"
        :loading="isSaving"
        :loading-text="$t('common.saving')"
        @click="saveIngredients"
      />
    </fieldset>

    <ModalDialog
      ref="correctionDialog"
      :title="$t('ai-calculator.correct-title')"
      :buttons="[
        {
          label: $t('ai-calculator.re-estimate'),
          type: 'submit',
          visible: true,
          disabled: isCorrectionTooLong
        },
        { label: $t('common.cancel'), type: 'simpleClose', visible: true }
      ]"
      :loading="isBusy"
      @submit="submitCorrection"
    >
      <label for="correction-hint" class="block text-sm text-gray-600 dark:text-gray-400 mb-3">
        {{ $t('ai-calculator.correct-description') }}
      </label>
      <textarea
        id="correction-hint"
        v-model="correctionHint"
        rows="3"
        :disabled="isBusy"
        class="block w-full rounded-lg border-0 bg-white py-1.5 text-gray-900 shadow-xs ring-1 ring-inset ring-gray-300 focus:ring-2 focus:ring-inset focus:ring-sky-500 sm:text-sm sm:leading-6 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600 dark:focus:ring-sky-500"
      />
      <p v-if="isCorrectionTooLong" class="mt-1 text-right text-xs text-red-600 dark:text-red-400">
        {{ correctionLength }} / {{ MAX_INPUT_LENGTH }}
      </p>
    </ModalDialog>

    <p v-if="userIsAuthenticated" class="mt-4 text-gray-600 dark:text-gray-400 italic text-sm">
      {{ mode === 'label' ? $t('ai-calculator.disclaimer-label') : $t('ai-calculator.disclaimer') }}
    </p>
    <p v-if="userIsAuthenticated" class="mt-2 text-gray-600 dark:text-gray-400 italic text-sm">
      {{ $t('ai-calculator.disclaimer-2') }}
    </p>

    <p v-if="userIsAuthenticated && !isPremium" class="mt-6 text-sm">
      <NuxtLink :to="$localePath('settings')">
        <LucideBadgeMinus class="h-5 w-5 inline-block mr-1" aria-hidden="true" />
        {{ $t('ai-calculator.trial-limit') }} ({{
          $t('ai-calculator.estimates-per-day', { count: dailyEstimateLimit })
        }})
      </NuxtLink>
    </p>
    <p v-if="isPremium && !isPremiumAI" class="mt-6 text-sm">
      <LucideBadgeCheck class="h-5 w-5 text-sky-500 inline-block mr-1" aria-hidden="true" />
      {{ $t('ai-calculator.premium-limit') }} ({{
        $t('ai-calculator.estimates-per-day', { count: dailyEstimateLimit })
      }})
    </p>
    <p v-if="isPremiumAI" class="mt-6 text-sm">
      <LucideBadgeCheck class="h-5 w-5 text-sky-500 inline-block mr-1" aria-hidden="true" />
      {{ $t('ai-calculator.premium-ai-limit') }}
    </p>
  </div>
</template>
