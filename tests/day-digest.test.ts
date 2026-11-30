import { describe, expect, it } from 'vitest'
import { entriesOfDay, entriesOfToday } from '../app/utils/day-digest'

// The diary lists a day's News entries by the reader's calendar day.

const at = (iso: string) => new Date(iso).getTime()

describe('entries of a diary day', () => {
  const entries = [
    { key: 'note-2', kind: 'note', createdAt: at('2026-10-20T09:00:00') },
    { key: 'note-3', kind: 'note', createdAt: at('2026-10-20T15:00:00') },
    { key: 'note-1', kind: 'note', createdAt: at('2026-10-19T23:59:00') },
    { key: 'streak-30', kind: 'streak', createdAt: 0, date: '2026-10-20' }
  ]

  it('lists the streak first, then the rest newest first', () => {
    expect(entriesOfDay(entries, '2026-10-20').map((entry) => entry.key)).toEqual([
      'streak-30',
      'note-3',
      'note-2'
    ])
  })

  it('keeps entries on their own day', () => {
    expect(entriesOfDay(entries, '2026-10-19').map((entry) => entry.key)).toEqual(['note-1'])
  })
})

describe('entries of today', () => {
  const now = at('2026-10-20T08:00:00')
  const entries = [
    { key: 'note-evening', kind: 'note', createdAt: at('2026-10-19T21:00:00') },
    { key: 'note-morning', kind: 'note', createdAt: at('2026-10-19T07:00:00') },
    { key: 'note-today', kind: 'note', createdAt: at('2026-10-20T07:30:00') },
    { key: 'streak-yesterday', kind: 'streak', createdAt: 0, date: '2026-10-19' },
    { key: 'streak-today', kind: 'streak', createdAt: 0, date: '2026-10-20' }
  ]

  it('reaches back 24 hours, so last evening is still there in the morning', () => {
    expect(entriesOfToday(entries, now).map((entry) => entry.key)).toEqual([
      'streak-today',
      'note-today',
      'note-evening'
    ])
  })
})
