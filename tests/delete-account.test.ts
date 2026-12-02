import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Auth } from 'firebase-admin/auth'
import { createFakeDatabase, installServerGlobals, requestEvent } from './helpers/server-harness'

installServerGlobals()

let fake = createFakeDatabase()
const deleteUser = vi.fn()

vi.mock(import('../server/utils/firebase-admin'), () => ({
  getAdminDatabase: () => fake.db,
  getAdminAuth: () => ({ deleteUser }) as unknown as Auth
}))
vi.mock(import('../server/utils/auth'), () => ({ getAuthenticatedUser: async () => 'user-1' }))

const deleteAccount = (await import('../server/api/settings/delete-account.post'))
  .default as unknown as (event: unknown) => Promise<{ success: boolean }>

beforeEach(() => {
  deleteUser.mockReset()
  fake = createFakeDatabase({
    'user-1': { ownFood: { own1: { name: 'My food' } }, settings: { maxPhe: 300 } },
    'user-2': { ownFood: { own2: { name: 'Their food' } } }
  })
})

describe('deleting an account', () => {
  it("removes the account's data and its sign-in, and nothing else", async () => {
    await expect(deleteAccount(requestEvent({}))).resolves.toEqual({ success: true })

    expect(fake.data['user-1']).toBeUndefined()
    expect(fake.data['user-2']).toEqual({ ownFood: { own2: { name: 'Their food' } } })
    expect(deleteUser).toHaveBeenCalledWith('user-1')
  })
})
