import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, ref, type EffectScope } from 'vue'
import type { DiaryEntry } from '../app/stores/index'
import { useDiaryEntryForm } from '../app/composables/useDiaryEntryForm'

let store: { user: { id: string } | null; settings: { healthDataConsent: boolean } }
vi.mock('../app/stores/index', () => ({ useStore: () => store }))

const fetchEmojiForFood = vi.fn()
const error = vi.fn()
const isPremium = ref(false)
let scope: EffectScope
let form: ReturnType<typeof useDiaryEntryForm>

const pasta: DiaryEntry = {
  itemId: 'item-1',
  name: 'Pasta',
  emoji: '🍝',
  icon: null,
  pheReference: 250,
  kcalReference: 150,
  weight: 200,
  phe: 500,
  kcal: 300,
  note: null,
  nutrients: { protein: 5 },
  factor: null,
  source: 'usda',
  sourceId: '42',
  addedFrom: 'own-food',
  createdAt: Date.UTC(2026, 0, 1, 12)
}

beforeEach(() => {
  store = { user: { id: 'user-1' }, settings: { healthDataConsent: true } }
  isPremium.value = false
  fetchEmojiForFood.mockReset()
  error.mockReset()
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useNotifications', () => ({ error }))
  vi.stubGlobal('useLicense', () => ({ isPremium }))
  vi.stubGlobal('useFoodEmoji', () => ({ fetchEmojiForFood }))
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, values?: { field: string }) => (values ? `${key}:${values.field}` : key),
    locale: ref('en')
  }))
  scope = effectScope()
  form = scope.run(() => useDiaryEntryForm())!
})

afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

describe('amounts', () => {
  it('scales the values per 100 g to the weight', () => {
    form.edit(pasta)
    form.item.value.weight = 150

    expect(form.phe.value).toBe(375)
    expect(form.kcal.value).toBe(225)
    expect(form.entryToSave()).toMatchObject({ weight: 150, phe: 375, kcal: 225 })
  })

  it('calculates with a Phe of 0', () => {
    form.edit(pasta)
    form.item.value.pheReference = 0

    expect(form.entryToSave()).toMatchObject({ pheReference: 0, phe: 0 })
  })

  it('keeps the result of an entry stored without values per 100 g', () => {
    form.edit({ ...pasta, pheReference: null, kcalReference: null, phe: 120, kcal: 80 })
    form.item.value.weight = 50

    expect(form.entryToSave()).toMatchObject({ pheReference: null, phe: 120, kcal: 80 })
  })

  it('leaves kcal empty when the entry has none', () => {
    form.edit({ ...pasta, kcalReference: null, kcal: null })

    expect(form.kcal.value).toBeNull()
    expect(form.entryToSave()).toMatchObject({ kcalReference: null, kcal: null })
  })

  it('drops the kcal result with its cleared value per 100 g', () => {
    form.edit(pasta)
    form.item.value.kcalReference = ''

    expect(form.entryToSave()).toMatchObject({ kcalReference: null, kcal: null })
  })
})

describe('required values', () => {
  it('asks for Phe once it is cleared', () => {
    form.edit(pasta)
    form.item.value.pheReference = ''

    expect(form.phe.value).toBe(0)
    expect(form.entryToSave()).toBeNull()
    expect(error).toHaveBeenCalledWith('errors.validation.required:common.phe-per-100g')
  })

  it('asks for protein when Phe is calculated from it', () => {
    form.edit({ ...pasta, factor: 50 })
    form.item.value.nutrients = { protein: '' }

    expect(form.entryToSave()).toBeNull()
    expect(error).toHaveBeenCalledWith('errors.validation.required:common.protein-per-100g')
  })

  it('needs the consent to store health data', () => {
    store.settings.healthDataConsent = false
    form.edit(pasta)

    expect(form.entryToSave()).toBeNull()
    expect(error).toHaveBeenCalledWith('health-consent.no-consent')
  })
})

describe('origin of the values', () => {
  it('stays unchanged for a new weight or note', () => {
    form.edit(pasta)
    form.item.value.weight = 80
    form.item.value.note = '  lunch  '

    const entry = form.entryToSave()
    expect(entry).toMatchObject({
      note: 'lunch',
      source: 'usda',
      sourceId: '42',
      addedFrom: 'own-food'
    })
    expect(entry).not.toHaveProperty('materiallyEdited')
  })

  it.each([
    ['name', { name: 'Rice pasta' }],
    ['Phe', { pheReference: 260 }],
    ['kcal', { kcalReference: 160 }],
    ['nutrients', { nutrients: { protein: 6 } }]
  ])('marks an edited %s', (_field, change) => {
    form.edit(pasta)
    Object.assign(form.item.value, change)

    expect(form.entryToSave()).toMatchObject({ source: 'usda', materiallyEdited: true })
  })

  it('marks an edited copy of a logged food', () => {
    form.add(pasta)
    form.item.value.pheReference = 260

    expect(form.entryToSave()).toMatchObject({ source: 'usda', materiallyEdited: true })
  })

  it('is manual for an entry that starts empty', () => {
    form.add()
    Object.assign(form.item.value, { name: 'Apple', pheReference: 10, weight: 100 })

    const entry = form.entryToSave()
    expect(entry).toMatchObject({ name: 'Apple', phe: 10, source: 'manual' })
    expect(entry).not.toHaveProperty('materiallyEdited')
  })
})

describe('opening', () => {
  it('leaves the logged entry untouched', () => {
    form.edit(pasta)
    form.item.value.name = 'Changed'
    form.item.value.nutrients!.protein = 9

    expect(pasta.name).toBe('Pasta')
    expect(pasta.nutrients).toEqual({ protein: 5 })
  })

  it('shows the time only for a logged entry', () => {
    form.edit(pasta)
    expect(form.isEditing.value).toBe(true)
    expect(form.loggedTime.value).not.toBe('')

    form.add(pasta)
    expect(form.isEditing.value).toBe(false)
    expect(form.loggedTime.value).toBe('')
  })

  it('shows the values per 100 g when Phe does not match its conversion', () => {
    form.edit({ ...pasta, factor: 50, pheReference: 250 })
    expect(form.showReferences.value).toBe(false)

    form.edit({ ...pasta, factor: 50, pheReference: 300 })
    expect(form.showReferences.value).toBe(true)
  })

  it('starts the next entry without values of the previous one', () => {
    form.edit({ ...pasta, note: 'lunch' })
    form.reset()
    form.add()

    expect(form.isBlank.value).toBe(true)
    expect(form.item.value).toMatchObject({ name: '', note: null, phe: null, nutrients: null })
    expect(form.item.value).not.toHaveProperty('itemId')
  })
})

describe('emoji', () => {
  it('is offered for an entry without one and after a new name', async () => {
    form.edit({ ...pasta, emoji: null })
    expect(form.canRefreshEmoji.value).toBe(true)

    form.edit(pasta)
    expect(form.canRefreshEmoji.value).toBe(false)
    form.item.value.name = 'Apple'
    expect(form.canRefreshEmoji.value).toBe(true)

    fetchEmojiForFood.mockResolvedValue('🍎')
    await form.refreshEmoji()

    expect(fetchEmojiForFood).toHaveBeenCalledWith('Apple', null)
    expect(form.item.value.emoji).toBe('🍎')
    expect(form.canRefreshEmoji.value).toBe(false)
  })

  it('is not offered while an entry is added', () => {
    isPremium.value = true
    form.add({ ...pasta, emoji: null })

    expect(form.canRefreshEmoji.value).toBe(false)
  })

  it('can be replaced once with Premium', async () => {
    isPremium.value = true
    form.edit(pasta)

    // The same emoji again doesn't use up the replacement
    fetchEmojiForFood.mockResolvedValue('🍝')
    await form.refreshEmoji()
    expect(error).toHaveBeenCalledWith('errors.emoji-update-failed')
    expect(form.canRefreshEmoji.value).toBe(true)

    fetchEmojiForFood.mockResolvedValue('🍜')
    await form.refreshEmoji()
    expect(fetchEmojiForFood).toHaveBeenLastCalledWith('Pasta', '🍝')
    expect(form.item.value.emoji).toBe('🍜')
    expect(form.canRefreshEmoji.value).toBe(false)
  })

  it('does not reach the next entry when it arrives late', async () => {
    let arrive!: (emoji: string) => void
    fetchEmojiForFood.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    form.edit({ ...pasta, emoji: null })
    const refresh = form.refreshEmoji()
    expect(form.isRefreshingEmoji.value).toBe(true)

    form.reset()
    form.edit({ ...pasta, name: 'Apple', emoji: null })
    arrive('🍝')
    await refresh

    expect(form.item.value).toMatchObject({ name: 'Apple', emoji: null })
    expect(form.isRefreshingEmoji.value).toBe(false)
  })
})
