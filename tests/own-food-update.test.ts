import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createFakeDatabase, installServerGlobals, requestEvent } from './helpers/server-harness'

installServerGlobals()

let fake = createFakeDatabase()

vi.mock(import('../server/utils/firebase-admin'), () => ({ getAdminDatabase: () => fake.db }))
vi.mock(import('../server/utils/auth'), () => ({ getAuthenticatedUser: async () => 'owner-1' }))

const updateOwnFood = (await import('../server/api/own-food/update.post')).default as unknown as (
  event: unknown
) => Promise<{ key: string }>

const OWN_FOOD = { name: 'Protein shake', phe: 12, kcal: 90, note: null }

const storedOwnFood = () =>
  (fake.data['owner-1'] as { ownFood: Record<string, Record<string, unknown>> }).ownFood.entry1!

const request = (data: Record<string, unknown>) =>
  requestEvent({ entryKey: 'entry1', data: { ...OWN_FOOD, ...data } })

beforeEach(() => {
  fake = createFakeDatabase({ 'owner-1': { ownFood: { entry1: { ...OWN_FOOD } } } })
})

describe('editing an own food into a duplicate', () => {
  const seedTwo = () => {
    fake = createFakeDatabase({
      'owner-1': {
        ownFood: {
          entry1: { ...OWN_FOOD },
          entry2: { name: 'Breakfast bar', phe: 30, kcal: 210 }
        }
      }
    })
  }

  it('refuses an edit that collides with another own food', async () => {
    seedTwo()

    await expect(updateOwnFood(request({ name: 'breakfast BAR', phe: 30 }))).rejects.toMatchObject({
      statusCode: 409,
      data: { code: 'duplicate-own-food' }
    })
    expect(storedOwnFood()).toMatchObject({ name: 'Protein shake', phe: 12 })
  })

  it('matches a duplicate whose legacy Phe value is stored as a string', async () => {
    seedTwo()
    const ownFood = (fake.data['owner-1'] as { ownFood: Record<string, Record<string, unknown>> })
      .ownFood
    ownFood.entry2!.phe = '30'

    await expect(updateOwnFood(request({ name: 'breakfast BAR', phe: 30 }))).rejects.toMatchObject({
      statusCode: 409,
      data: { code: 'duplicate-own-food' }
    })
  })

  // A different Phe value is a different food under the same rule, so the same
  // name on its own must not block an edit.
  it('allows the same name with a different phe value', async () => {
    seedTwo()

    await updateOwnFood(request({ name: 'Breakfast bar', phe: 31 }))

    expect(storedOwnFood()).toMatchObject({ name: 'Breakfast bar', phe: 31 })
  })

  // The entry being edited is not its own duplicate — saving an unchanged form
  // is the most ordinary thing a user does here.
  it('lets an entry keep its own name and phe', async () => {
    seedTwo()

    await updateOwnFood(request({ note: 'Mixed with water' }))

    expect(storedOwnFood()).toMatchObject({
      name: 'Protein shake',
      phe: 12,
      note: 'Mixed with water'
    })
  })
})

// Two own foods can already collide, from before the check above existed.
// Re-checking the whole record on every update would trap both entries — every
// save would fail on a name the user isn't editing. Only what the rule looks at
// is checked.
describe('editing a food that already collides with another', () => {
  const seedColliding = (entry1: Record<string, unknown>) => {
    fake = createFakeDatabase({
      'owner-1': {
        ownFood: {
          entry1,
          entry2: { name: 'Protein shake', phe: 12, kcal: 90 }
        }
      }
    })
  }

  it('does not treat an unchanged legacy string Phe as an identity edit', async () => {
    seedColliding({ ...OWN_FOOD, phe: '12' })

    await updateOwnFood(request({ note: 'Mixed with water' }))

    expect(storedOwnFood()).toMatchObject({ phe: 12, note: 'Mixed with water' })
  })

  // The way out of the collision has to stay open.
  it('lets the food be renamed out of the collision', async () => {
    seedColliding({ ...OWN_FOOD })

    await updateOwnFood(request({ name: 'Protein shake XL' }))

    expect(storedOwnFood().name).toBe('Protein shake XL')
  })
})
