import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createFakeDatabase, installServerGlobals, requestEvent } from './helpers/server-harness'

// The calculators and scanners can save what they computed as an own food.
// What travels with those values is what Food Search and Own Food later tell
// about the food's origin.

installServerGlobals()

let fake = createFakeDatabase()

vi.mock(import('../server/utils/firebase-admin'), () => ({ getAdminDatabase: () => fake.db }))
vi.mock(import('../server/utils/auth'), () => ({ getAuthenticatedUser: async () => 'owner-1' }))
vi.mock(import('../server/utils/license'), async (importOriginal) => ({
  ...(await importOriginal()),
  checkPremiumStatus: async () => true
}))

const saveOwnFood = (await import('../server/api/own-food/save.post')).default as unknown as (
  event: unknown
) => Promise<{ key: string; alreadyExists?: boolean }>
const updateOwnFood = (await import('../server/api/own-food/update.post')).default as unknown as (
  event: unknown
) => Promise<{ key: string }>

// A product scanned in the barcode scanner: Phe converted from the declared
// protein, with the barcode and the nutrients the label reports.
const SCANNED = {
  name: 'Oat drink',
  phe: 50,
  kcal: 45,
  note: null,
  source: 'barcode',
  sourceId: '4009233001234',
  factor: 50,
  nutrients: { protein: 1, fat: 1.5, salt: 0.09 }
}

const ownFoods = () =>
  (fake.data['owner-1'] as { ownFood: Record<string, Record<string, unknown>> } | undefined)
    ?.ownFood ?? {}
const firstOwnFood = () => Object.values(ownFoods())[0]!
const storedOwnFood = () =>
  (fake.data['owner-1'] as { ownFood: Record<string, Record<string, unknown>> }).ownFood.entry1!

beforeEach(() => {
  fake = createFakeDatabase()
})

describe('saving a calculated food as an own food', () => {
  it('keeps the provenance the tool computed it from', async () => {
    await saveOwnFood(requestEvent(SCANNED))

    expect(firstOwnFood()).toMatchObject({
      phe: 50,
      source: 'barcode',
      sourceId: '4009233001234',
      factor: 50
    })
    expect(firstOwnFood().nutrients).toEqual({ protein: 1, fat: 1.5, salt: 0.09 })
  })
})

// Scanning the same product again is the same food, so the second save is
// not a request for a second copy of the food.
describe('saving the same product twice', () => {
  it('reports the food it already has instead of refusing the save', async () => {
    await saveOwnFood(requestEvent(SCANNED))
    const [firstKey] = Object.keys(ownFoods())

    const second = await saveOwnFood(requestEvent(SCANNED))

    expect(second).toMatchObject({ success: true, key: firstKey, alreadyExists: true })
    expect(Object.keys(ownFoods())).toHaveLength(1)
  })

  // Open Food Facts is user-edited, so the same barcode can come back with a
  // different protein value. It is still the same product, and the entry the
  // user already has is not overwritten behind their back.
  it('recognises the product even when the values moved', async () => {
    await saveOwnFood(requestEvent(SCANNED))

    const second = await saveOwnFood(
      requestEvent({ ...SCANNED, phe: 65, name: 'Oat drink (new recipe)' })
    )

    expect(second.alreadyExists).toBe(true)
    expect(firstOwnFood()).toMatchObject({ name: 'Oat drink', phe: 50 })
  })

  it('keeps a different product apart', async () => {
    await saveOwnFood(requestEvent(SCANNED))

    await saveOwnFood(requestEvent({ ...SCANNED, name: 'Soy drink', sourceId: '4009233009999' }))

    expect(Object.keys(ownFoods())).toHaveLength(2)
  })

  // Without a source id there is nothing to recognise the food by, so the
  // name + Phe rule still decides.
  it('still refuses a duplicate that carries no source id', async () => {
    await saveOwnFood(requestEvent({ name: 'Shake', phe: 12, kcal: 90 }))

    await expect(
      saveOwnFood(requestEvent({ name: 'shake', phe: 12, kcal: 90 }))
    ).rejects.toMatchObject({ statusCode: 409, data: { code: 'duplicate-own-food' } })
  })

  it('matches a duplicate whose legacy Phe value is stored as a string', async () => {
    fake = createFakeDatabase({
      'owner-1': {
        ownFood: { legacy: { name: 'Shake', phe: '12', kcal: '90' } }
      }
    })

    await expect(
      saveOwnFood(requestEvent({ name: 'shake', phe: 12, kcal: 90 }))
    ).rejects.toMatchObject({ statusCode: 409, data: { code: 'duplicate-own-food' } })
  })

  it('does not let a nameless legacy own food block every subsequent save', async () => {
    fake = createFakeDatabase({
      'owner-1': {
        ownFood: { legacy: { phe: 5, kcal: 20 } }
      }
    })

    await saveOwnFood(requestEvent({ name: 'Shake', phe: 12, kcal: 90 }))

    expect(Object.keys(ownFoods())).toHaveLength(2)
    expect(Object.values(ownFoods())).toContainEqual(
      expect.objectContaining({ name: 'Shake', phe: 12 })
    )
  })
})

describe('editing an own food', () => {
  const seed = (ownFood: Record<string, unknown>) => {
    fake = createFakeDatabase({ 'owner-1': { ownFood: { entry1: ownFood } } })
  }

  const editRequest = (data: Record<string, unknown>) =>
    requestEvent({
      entryKey: 'entry1',
      data: { name: 'Oat drink', phe: 50, kcal: 45, ...data }
    })

  // The form carries no provenance, and the stored record keeps it because the
  // update merges.
  it('keeps the provenance when only the note changes', async () => {
    seed({
      name: 'Oat drink',
      phe: 50,
      kcal: 45,
      source: 'barcode',
      sourceId: '4009233001234',
      factor: 50
    })

    await updateOwnFood(editRequest({ note: 'Unsweetened' }))

    expect(storedOwnFood()).toMatchObject({
      note: 'Unsweetened',
      source: 'barcode',
      sourceId: '4009233001234',
      factor: 50
    })
    expect(storedOwnFood()).not.toHaveProperty('materiallyEdited')
  })

  it('preserves where the food came from and marks a material edit', async () => {
    seed({
      name: 'Oat drink',
      phe: 50,
      kcal: 45,
      source: 'barcode',
      sourceId: '4009233001234',
      factor: 50
    })

    await updateOwnFood(editRequest({ phe: 62, source: 'manual', sourceId: null }))

    expect(storedOwnFood()).toMatchObject({
      phe: 62,
      source: 'barcode',
      sourceId: '4009233001234',
      factor: 50,
      materiallyEdited: true
    })
  })

  it('takes a corrected factor and marks it as a material edit', async () => {
    seed({
      name: 'Apple',
      phe: 54,
      kcal: 52,
      source: 'manual',
      sourceId: null,
      factor: 50,
      nutrients: { protein: 2 }
    })

    await updateOwnFood(
      editRequest({ name: 'Apple', phe: 54, kcal: 52, factor: 27, nutrients: { protein: 2 } })
    )

    expect(storedOwnFood()).toMatchObject({
      phe: 54,
      factor: 27,
      source: 'manual',
      materiallyEdited: true
    })
  })

  it('keeps the stored factor when the form sends none', async () => {
    seed({
      name: 'Oat drink',
      phe: 50,
      kcal: 45,
      source: 'barcode',
      sourceId: '4009233001234',
      factor: 50
    })

    await updateOwnFood(editRequest({ note: 'Unsweetened' }))

    expect(storedOwnFood()).toMatchObject({ factor: 50 })
  })
})
