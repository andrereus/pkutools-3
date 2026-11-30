import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeDatabase, installServerGlobals, requestEvent } from './helpers/server-harness'

installServerGlobals()

let fake = createFakeDatabase()

vi.mock(import('../server/utils/firebase-admin'), () => ({ getAdminDatabase: () => fake.db }))
vi.mock(import('../server/utils/auth'), () => ({ getAuthenticatedUser: async () => 'owner-1' }))

const deleteOwnFood = (await import('../server/api/own-food/delete.post')).default as unknown as (
  event: unknown
) => Promise<{ success: boolean; key: string }>

const ownFoods = () =>
  (fake.data['owner-1'] as { ownFood?: Record<string, unknown> } | undefined)?.ownFood

beforeEach(() => {
  fake = createFakeDatabase({
    'owner-1': {
      ownFood: {
        entry1: { name: 'Oat drink', phe: 50, kcal: 45 },
        entry2: { name: 'Soy drink', phe: 140, kcal: 33 }
      }
    }
  })
})

describe('deleting an own food', () => {
  it('removes only the requested food', async () => {
    await expect(deleteOwnFood(requestEvent({ entryKey: 'entry1' }))).resolves.toEqual({
      success: true,
      key: 'entry1'
    })

    expect(ownFoods()).toEqual({ entry2: { name: 'Soy drink', phe: 140, kcal: 33 } })
  })

  it('reports a food that does not exist', async () => {
    await expect(deleteOwnFood(requestEvent({ entryKey: 'missing' }))).rejects.toMatchObject({
      statusCode: 404
    })
    expect(Object.keys(ownFoods() ?? {})).toHaveLength(2)
  })
})
