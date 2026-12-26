import { describe, expect, it, vi } from 'vitest'
import { createFakeDatabase, installServerGlobals, requestEvent } from './helpers/server-harness'
import { convertBloodValue, type LabUnit } from '../shared/utils/blood-units'

installServerGlobals()

let fake = createFakeDatabase()

vi.mock(import('../server/utils/firebase-admin'), () => ({ getAdminDatabase: () => fake.db }))
vi.mock(import('../server/utils/auth'), () => ({ getAuthenticatedUser: async () => 'user-1' }))

const updateSettings = (await import('../server/api/settings/update.post')).default as unknown as (
  event: unknown
) => Promise<{ success: boolean }>

describe('converting a blood value', () => {
  it('converts Phe and tyrosine by their molar mass', () => {
    expect(convertBloodValue(2, 'phe', 'umoll')).toBe(121)
    expect(convertBloodValue(360, 'phe', 'mgdl')).toBe(5.95)
    expect(convertBloodValue(1, 'tyrosine', 'umoll')).toBe(55)
    expect(convertBloodValue(60, 'tyrosine', 'mgdl')).toBe(1.09)
  })

  it('keeps a decimal in µmol/L where a whole number would not convert back', () => {
    expect(convertBloodValue(1.55, 'phe', 'umoll')).toBe(94)
    expect(convertBloodValue(1.56, 'phe', 'umoll')).toBe(94.4)
  })

  it('gives every value back after a round trip', () => {
    const changed = (values: number[], from: LabUnit, to: LabUnit) =>
      (['phe', 'tyrosine'] as const).flatMap((substance) =>
        values.filter(
          (value) =>
            convertBloodValue(convertBloodValue(value, substance, to), substance, from) !== value
        )
      )
    const micromoles = Array.from({ length: 3000 }, (_, i) => i + 1)
    const milligrams = Array.from({ length: 5000 }, (_, i) => (i + 1) / 100)

    expect(changed(micromoles, 'umoll', 'mgdl')).toEqual([])
    expect(changed(milligrams, 'mgdl', 'umoll')).toEqual([])
  })
})

describe('saving a new blood value unit', () => {
  const seed = (settings: object) => {
    fake = createFakeDatabase({
      'user-1': {
        settings,
        labValues: {
          both: { date: '2026-01-01', phe: 2, tyrosine: 1, note: 'fasting' },
          // Older records can hold numbers as text
          pheOnly: { date: '2026-02-01', phe: '6' }
        }
      }
    })
  }
  const stored = () =>
    fake.data['user-1'] as { settings: object; labValues: Record<string, object> }

  it('converts the stored values along with the unit', async () => {
    // An account without a stored unit uses mg/dL
    seed({ maxPhe: 300 })
    await updateSettings(
      requestEvent({ labUnit: 'umoll', bloodPheMax: 363, convertBloodValues: true })
    )

    expect(stored().settings).toEqual({ maxPhe: 300, labUnit: 'umoll', bloodPheMax: 363 })
    expect(stored().labValues).toEqual({
      both: { date: '2026-01-01', phe: 121, tyrosine: 55, note: 'fasting' },
      pheOnly: { date: '2026-02-01', phe: 363 }
    })
  })

  it('converts once when the request is repeated', async () => {
    seed({ labUnit: 'mgdl' })
    const request = () =>
      updateSettings(requestEvent({ labUnit: 'umoll', convertBloodValues: true }))
    await request()
    await request()

    expect(stored().labValues.both).toMatchObject({ phe: 121, tyrosine: 55 })
  })

  it('leaves the values alone when only the unit changes', async () => {
    seed({ labUnit: 'mgdl' })
    await updateSettings(requestEvent({ labUnit: 'umoll' }))

    expect(stored().settings).toEqual({ labUnit: 'umoll' })
    expect(stored().labValues.both).toMatchObject({ phe: 2, tyrosine: 1 })
  })
})
