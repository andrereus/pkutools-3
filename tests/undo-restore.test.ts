import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeDatabase, installServerGlobals, requestEvent } from './helpers/server-harness'

// Undo brings a deleted entry back through the routes that create one. It has
// to work for an account that holds more entries than the free limit, without
// being a way to add entries past it.

installServerGlobals()

let fake = createFakeDatabase()

vi.mock(import('../server/utils/firebase-admin'), () => ({ getAdminDatabase: () => fake.db }))
vi.mock(import('../server/utils/auth'), () => ({ getAuthenticatedUser: async () => 'user-1' }))
vi.mock(import('../server/utils/license'), () => ({ checkPremiumStatus: async () => false }))

type Route = (event: unknown) => Promise<{ key: string }>
const route = async (module: Promise<{ default: unknown }>) => (await module).default as Route

const saveOwnFood = await route(import('../server/api/own-food/save.post'))
const deleteOwnFood = await route(import('../server/api/own-food/delete.post'))
const saveLabValue = await route(import('../server/api/lab-values/save.post'))
const deleteLabValue = await route(import('../server/api/lab-values/delete.post'))
const createDay = await route(import('../server/api/diary/days.post'))
const deleteDay = await route(import('../server/api/diary/days/[key].delete'))
const addFoodItem = await route(import('../server/api/diary/food-items.post'))
const deleteFoodItem = await route(import('../server/api/diary/food-items/[key].delete'))

const date = (index: number) =>
  `2026-0${1 + Math.floor(index / 28)}-${String((index % 28) + 1).padStart(2, '0')}`
const entries = (count: number, entry: (index: number) => object) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`entry${index}`, entry(index)]))

const list = (name: string) =>
  ((fake.data['user-1'] as Record<string, Record<string, unknown>>)[name] ?? {}) as Record<
    string,
    Record<string, unknown>
  >

const FOOD = { name: 'Apple', weight: 150, phe: 27, kcal: 78 }

// Each list above its free limit, with a way to delete its first entry, to
// restore it and to add another one
const lists = [
  {
    name: 'ownFood',
    count: 60,
    entry: (index: number) => ({ name: `Food ${index}`, phe: index }),
    remove: () => deleteOwnFood(requestEvent({ entryKey: 'entry0' })),
    create: (extra: object = {}) =>
      saveOwnFood(requestEvent({ name: 'Restored', phe: 999, ...extra }))
  },
  {
    name: 'labValues',
    count: 40,
    entry: (index: number) => ({ date: date(index), phe: 5 }),
    remove: () => deleteLabValue(requestEvent({ entryKey: 'entry0' })),
    create: (extra: object = {}) =>
      saveLabValue(requestEvent({ date: '2026-12-01', phe: 5, ...extra }))
  },
  {
    name: 'pheDiary',
    count: 20,
    entry: (index: number) => ({ date: date(index), phe: 100 }),
    remove: () => deleteDay(requestEvent(undefined, {}, { key: 'entry0' })),
    create: (extra: object = {}) =>
      createDay(requestEvent({ date: '2026-12-01', phe: 100, ...extra }))
  }
]

describe.each(lists)(
  'undo in $name above the free limit',
  ({ name, count, entry, remove, create }) => {
    beforeEach(() => {
      fake = createFakeDatabase({ 'user-1': { [name]: entries(count, entry) } })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('restores the deleted entry', async () => {
      await remove()
      expect(list(name)).not.toHaveProperty('entry0')

      const { key } = await create({ restoreKey: 'entry0' })

      expect(Object.keys(list(name))).toHaveLength(count)
      expect(list(name)[key]).not.toHaveProperty('restoreKey')
    })

    it('still rejects a new entry, and a restore that was not deleted', async () => {
      const rejected = { statusCode: 403, data: { code: 'limit-reached' } }
      await expect(create({ restoreKey: 'entry0' })).rejects.toMatchObject(rejected)

      await remove()
      await expect(create()).rejects.toMatchObject(rejected)
      await expect(create({ restoreKey: 'entry1' })).rejects.toMatchObject(rejected)
    })

    it('restores a deletion once', async () => {
      await remove()
      const { key } = await create({ restoreKey: 'entry0' })
      // The same request again, for an entry that is no duplicate of the first
      list(name)[key]!.date = '2026-12-02'
      list(name)[key]!.name = 'Renamed'

      await expect(create({ restoreKey: 'entry0' })).rejects.toMatchObject({ statusCode: 403 })
    })

    it('no longer restores after the undo has long gone', async () => {
      vi.useFakeTimers()
      await remove()
      vi.advanceTimersByTime(10 * 60 * 1000)

      await expect(create({ restoreKey: 'entry0' })).rejects.toMatchObject({ statusCode: 403 })
    })
  }
)

it('does not add a new entry and the deleted one at the limit', async () => {
  fake = createFakeDatabase({
    'user-1': { ownFood: entries(50, (index) => ({ name: `Food ${index}`, phe: index })) }
  })
  await deleteOwnFood(requestEvent({ entryKey: 'entry0' }))
  await saveOwnFood(requestEvent({ name: 'New', phe: 1 }))

  await expect(
    saveOwnFood(requestEvent({ name: 'Food 0', phe: 0, restoreKey: 'entry0' }))
  ).rejects.toMatchObject({ statusCode: 403 })
  expect(Object.keys(list('ownFood'))).toHaveLength(50)
})

it.each([deleteOwnFood, deleteLabValue])('deletes whole entries only', async (remove) => {
  await expect(remove(requestEvent({ entryKey: 'entry0/note' }))).rejects.toMatchObject({
    statusCode: 400
  })
})

describe('undo of a day', () => {
  const seedDay = (day: object) => {
    fake = createFakeDatabase({
      'user-1': { pheDiary: { ...entries(20, (index) => ({ date: date(index), phe: 1 })), day } }
    })
  }

  it('brings back a day deleted with its last food, flagged as incomplete', async () => {
    seedDay({ date: '2026-12-01', phe: 27, incomplete: true, log: [{ ...FOOD, itemId: 'a' }] })
    await deleteFoodItem(requestEvent({ itemId: 'a' }, {}, { key: 'day' }))
    expect(list('pheDiary')).not.toHaveProperty('day')

    const { key } = await addFoodItem(
      requestEvent({
        ...FOOD,
        itemId: 'a',
        date: '2026-12-01',
        incomplete: true,
        restoreKey: 'day'
      })
    )

    expect(list('pheDiary')[key]).toMatchObject({ phe: 27, incomplete: true })
    const [item] = list('pheDiary')[key]!.log as object[]
    expect(item).not.toHaveProperty('incomplete')
    expect(item).not.toHaveProperty('restoreKey')
  })

  it('brings back a day entered by hand, flagged as incomplete', async () => {
    seedDay({ date: '2026-12-01', phe: 250, incomplete: true })
    await deleteDay(requestEvent(undefined, {}, { key: 'day' }))

    const { key } = await createDay(
      requestEvent({ date: '2026-12-01', phe: 250, incomplete: true, restoreKey: 'day' })
    )

    expect(list('pheDiary')[key]).toMatchObject({ phe: 250, incomplete: true })
  })
})
