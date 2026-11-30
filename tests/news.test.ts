import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { dateToTime, streakMilestones } from '../app/utils/milestones'
import { parseNewsSeenMarker } from '../app/composables/useNewsSeen'
import { format } from 'date-fns'
import {
  emptySeen,
  filterNewsItems,
  isUnread,
  newsCountToReveal,
  seenAfterVisit,
  utcDayForLocalFormatting,
  visibleNewsItems
} from '../app/utils/news-grouping'

// News combines changelog content with derived store data and browser-local
// read markers.

const changelog = JSON.parse(
  readFileSync(resolve(__dirname, '../content/changelog.json'), 'utf8')
) as Array<{
  revision: number
  publishedAt: string
  category: string
  en?: { title: string; body: string }
  de?: { title: string; body: string }
}>

const CATEGORIES = new Set(['new', 'improved', 'tip'])

describe('browser-local read state', () => {
  it('accepts only a positive safe chronological marker', () => {
    expect(parseNewsSeenMarker('1788170400000')).toBe(1788170400000)
    expect(parseNewsSeenMarker(null)).toBeNull()
    expect(parseNewsSeenMarker('0')).toBeNull()
    expect(parseNewsSeenMarker('not-a-number')).toBeNull()
    expect(parseNewsSeenMarker(Number.MAX_SAFE_INTEGER + 1)).toBeNull()
  })
})

describe('changelog file', () => {
  it('has entries', () => {
    expect(changelog.length).toBeGreaterThan(0)
  })

  // English is the fallback every other language resolves to, so an entry
  // without it renders empty for three of four locales.
  it('gives every entry an English title and body', () => {
    for (const entry of changelog) {
      expect(entry.en?.title?.trim(), entry.publishedAt).toBeTruthy()
      expect(entry.en?.body?.trim(), entry.publishedAt).toBeTruthy()
    }
  })

  it('uses only the categories the app renders', () => {
    for (const entry of changelog) {
      expect(CATEGORIES.has(entry.category), `${entry.publishedAt}: ${entry.category}`).toBe(true)
    }
  })

  // A real publication instant, not a day. It orders notes among every other
  // item and places them against the same chronological read boundary.
  it('stamps every entry with a readable instant', () => {
    for (const entry of changelog) {
      expect(entry.publishedAt, 'instant format').toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
      expect(Number.isNaN(new Date(entry.publishedAt).getTime()), entry.publishedAt).toBe(false)
    }
  })

  it('gives every entry one unique positive revision', () => {
    const revisions = changelog.map((entry) => entry.revision)
    expect(new Set(revisions).size, 'revisions are unique').toBe(revisions.length)
    for (const revision of revisions) {
      expect(Number.isSafeInteger(revision), `revision ${revision}`).toBe(true)
      expect(revision).toBeGreaterThan(0)
    }
  })

  it('contains no unfinished helper placeholders', () => {
    for (const entry of changelog) {
      expect(entry.en?.title).not.toBe('TITLE')
      expect(entry.en?.body).not.toBe('One short sentence.')
    }
  })

  it('carries no redundant legacy identity or timestamp fields', () => {
    for (const entry of changelog as unknown as Record<string, unknown>[]) {
      expect(entry.id, String(entry.publishedAt)).toBeUndefined()
      expect(entry.at, String(entry.publishedAt)).toBeUndefined()
      expect(entry.date, String(entry.publishedAt)).toBeUndefined()
    }
  })

  it('has no two entries claiming the same title at the same instant', () => {
    const seen = new Set(changelog.map((entry) => `${entry.publishedAt}::${entry.en?.title}`))
    expect(seen.size).toBe(changelog.length)
  })
})

// Milestones are read out of dates already in the diary. Nothing is stored, so
// the arithmetic is the whole feature: a run counted wrong is a claim about
// someone's own record that they can check.
describe('streak milestones', () => {
  const run = (from: string, days: number) => {
    const start = new Date(`${from}T12:00:00Z`).getTime()
    return Array.from({ length: days }, (_, index) =>
      new Date(start + index * 86400000).toISOString().slice(0, 10)
    )
  }
  const reached = (count: number, date: string) => ({ count, date, createdAt: dateToTime(date) })

  it('finds nothing in a run too short to reach the first mark', () => {
    expect(streakMilestones(run('2026-01-01', 2))).toEqual([])
  })

  it('marks a third day', () => {
    expect(streakMilestones(run('2026-01-01', 3))).toEqual([reached(3, '2026-01-03')])
  })

  it('notifies for a milestone reached after an earlier News visit on the same day', () => {
    const morning = new Date(2026, 0, 3, 9).getTime()
    const afternoon = new Date(2026, 0, 3, 14).getTime()
    const milestones = streakMilestones([
      ...run('2026-01-01', 2),
      { date: '2026-01-03', createdAt: afternoon }
    ])
    expect(milestones).toEqual([{ count: 3, date: '2026-01-03', createdAt: afternoon }])
    const entry = { ...milestones[0]!, key: 'streak-3-2026-01-03' }
    expect(isUnread(entry, { lastReadAt: morning, lastSeenRevision: null })).toBe(true)
    expect(isUnread(entry, seenAfterVisit([entry]))).toBe(false)
  })

  it('does not make a seen milestone unread again when the diary day is edited', () => {
    const createdAt = new Date(2026, 0, 3, 9).getTime()
    const updatedAt = new Date(2026, 0, 3, 14).getTime()
    const day = { date: '2026-01-03', createdAt, updatedAt }
    const [milestone] = streakMilestones([...run('2026-01-01', 2), day])
    expect(milestone?.createdAt).toBe(createdAt)
    expect(
      isUnread(
        { ...milestone!, key: 'streak-3-2026-01-03' },
        { lastReadAt: createdAt, lastSeenRevision: null }
      )
    ).toBe(false)
  })

  it('uses the earliest same-day creation time if legacy days are duplicated', () => {
    const early = new Date(2026, 0, 3, 9).getTime()
    const late = new Date(2026, 0, 3, 14).getTime()
    const entries = [
      ...run('2026-01-01', 2),
      { date: '2026-01-03', createdAt: late },
      { date: '2026-01-03', createdAt: early }
    ]
    const expected = [{ count: 3, date: '2026-01-03', createdAt: early }]
    expect(streakMilestones(entries)).toEqual(expected)
    expect(streakMilestones([...entries].reverse())).toEqual(expected)
  })

  it('keeps invalid, backfilled, and pre-entered timestamps at the calendar date', () => {
    for (const createdAt of [
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER,
      new Date(2026, 0, 2, 14).getTime(),
      new Date(2026, 0, 4, 14).getTime()
    ]) {
      expect(
        streakMilestones([...run('2026-01-01', 2), { date: '2026-01-03', createdAt }])
      ).toEqual([reached(3, '2026-01-03')])
    }
  })

  // The day the seventh consecutive entry was made, not the day the run began.
  it('dates a milestone to the day it was reached', () => {
    expect(streakMilestones(run('2026-01-01', 7))).toEqual([
      reached(3, '2026-01-03'),
      reached(7, '2026-01-07')
    ])
  })

  it('passes through every mark a longer run crosses', () => {
    expect(streakMilestones(run('2026-01-01', 30))).toEqual([
      reached(3, '2026-01-03'),
      reached(7, '2026-01-07'),
      reached(14, '2026-01-14'),
      reached(30, '2026-01-30')
    ])
  })

  it('starts again after a gap', () => {
    const dates = [...run('2026-01-01', 7), ...run('2026-01-10', 7)]
    expect(streakMilestones(dates)).toEqual([
      reached(3, '2026-01-03'),
      reached(7, '2026-01-07'),
      reached(3, '2026-01-12'),
      reached(7, '2026-01-16')
    ])
  })

  it('is unmoved by duplicate or unordered dates', () => {
    const dates = [...run('2026-01-01', 7)].reverse()
    dates.push('2026-01-03', '2026-01-03')
    expect(streakMilestones(dates)).toEqual([reached(3, '2026-01-03'), reached(7, '2026-01-07')])
  })

  // A run crossing a month boundary is still a run; date arithmetic has to
  // count days rather than compare strings.
  it('counts across a month end', () => {
    expect(streakMilestones(run('2026-01-28', 7))).toEqual([
      reached(3, '2026-01-30'),
      reached(7, '2026-02-03')
    ])
  })

  it('ignores entries with no date at all', () => {
    expect(streakMilestones([undefined, '', ...run('2026-01-01', 7)])).toEqual([
      reached(3, '2026-01-03'),
      reached(7, '2026-01-07')
    ])
  })

  it('ignores malformed legacy dates instead of producing an invalid milestone', () => {
    expect(streakMilestones(['not-a-date', '2026-02-30', ...run('2026-01-01', 3)])).toEqual([
      reached(3, '2026-01-03')
    ])
  })

  it('keeps a backfilled streak at its calendar date despite timestamps on other days', () => {
    const backfilled = [
      { date: '2026-01-01', createdAt: 100 },
      { date: '2026-01-02', createdAt: Date.UTC(2030, 0, 1) },
      { date: '2026-01-03', createdAt: 300 }
    ]

    expect(streakMilestones(backfilled)).toEqual([reached(3, '2026-01-03')])
  })

  it('places a calendar milestone at local midnight rather than in the future', () => {
    expect(dateToTime('2026-01-03')).toBe(new Date(2026, 0, 3).getTime())
    expect(dateToTime('2026-01-03')).toBeLessThanOrEqual(new Date(2026, 0, 3, 0, 1).getTime())
  })
})

// Time covers ordinary chronological entries. Revision independently covers a
// release note that is deployed after its displayed publication time.
describe('what counts as unread', () => {
  const NOW = Date.UTC(2026, 7, 31, 12)
  const daysAgo = (days: number) => NOW - days * 24 * 60 * 60 * 1000
  const item = (key: string, createdAt: number, revision?: number) => ({
    key,
    createdAt,
    revision
  })

  it('marks ordinary entries unread when there has been no visit', () => {
    expect(isUnread(item('latest', daysAgo(1)), emptySeen())).toBe(true)
    expect(isUnread(item('older', daysAgo(200)), emptySeen())).toBe(true)
  })

  it('calls only items newer than the last chronological marker unread', () => {
    const seen = { lastReadAt: daysAgo(5), lastSeenRevision: 10 }
    expect(isUnread(item('new-note', daysAgo(2)), seen)).toBe(true)
    expect(isUnread(item('seen-streak', daysAgo(5)), seen)).toBe(false)
    expect(isUnread(item('older-streak', daysAgo(20)), seen)).toBe(false)
  })

  it('keeps a late-deployed release note unread through its revision', () => {
    const seen = { lastReadAt: daysAgo(5), lastSeenRevision: 10 }
    expect(isUnread(item('late-note', daysAgo(20), 11), seen)).toBe(true)
    expect(isUnread(item('seen-note', daysAgo(20), 10), seen)).toBe(false)
  })
})

describe('what a visit records', () => {
  const item = (key: string, createdAt: number, revision?: number) => ({
    key,
    createdAt,
    revision
  })

  it('records the newest time and release-note revision independently', () => {
    expect(
      seenAfterVisit([
        item('newer-note', 500),
        item('backdated-note', 10, 117),
        item('streak', 200)
      ])
    ).toEqual({ lastReadAt: 500, lastSeenRevision: 117 })
  })

  it('copes with nothing to record', () => {
    expect(seenAfterVisit([])).toEqual(emptySeen())
  })

  it('does not move the time into the future for an item dated ahead', () => {
    expect(seenAfterVisit([item('today', 500), item('dated-ahead', 900, 120)], 600)).toEqual({
      lastReadAt: 500,
      lastSeenRevision: 120
    })
  })

  it('ignores an invalid timestamp instead of freezing the marker at NaN', () => {
    expect(seenAfterVisit([item('valid', 500), item('invalid', Number.NaN)])).toEqual({
      lastReadAt: 500,
      lastSeenRevision: null
    })
    expect(isUnread(item('invalid', Number.NaN), emptySeen())).toBe(false)
  })
})

describe('feed pagination', () => {
  const items = Array.from({ length: 116 }, (_, index) => index)

  it('mounts only the requested page for a signed-in feed', () => {
    expect(visibleNewsItems(items, 20, true)).toEqual(items.slice(0, 20))
  })

  it('keeps the complete public changelog for signed-out readers and crawlers', () => {
    expect(visibleNewsItems(items, 20, false)).toEqual(items)
  })
})

describe('revealing a linked card', () => {
  const items = Array.from({ length: 45 }, (_, index) => ({ key: `note-${index}` }))

  it('includes an older target beyond the first page', () => {
    const count = newsCountToReveal(items, 20, 'note-35')
    expect(count).toBe(36)
    expect(visibleNewsItems(items, count!, true)).toContainEqual({ key: 'note-35' })
  })

  it('keeps already revealed items visible when the target is near the top', () => {
    expect(newsCountToReveal(items, 40, 'note-2')).toBe(40)
  })

  it('does not change pagination for a card that no longer exists', () => {
    expect(newsCountToReveal(items, 20, 'removed')).toBeNull()
  })
})

describe('post-type filters', () => {
  const note = (key: number) => ({ key: `note-${key}`, kind: 'note' as const })
  const streak = { key: 'streak-3', kind: 'streak' as const }

  it('filters the real post kinds without changing their order', () => {
    const items = [note(1), streak, note(2)]
    expect(filterNewsItems(items, 'all')).toEqual(items)
    expect(filterNewsItems(items, 'note')).toEqual([note(1), note(2)])
    expect(filterNewsItems(items, 'streak')).toEqual([streak])
  })
})

// Read status is decoration, not a grouping operation: a backdated unread note
// stays between the entries immediately newer and older than its date.
describe('chronological ordering', () => {
  const NOW = Date.UTC(2026, 7, 31, 12)
  const at = (days: number) => NOW - days * 24 * 60 * 60 * 1000
  const item = (key: string, days: number, revision?: number) => ({
    key,
    createdAt: at(days),
    revision
  })

  it('does not move a backdated unread note out of date order', () => {
    const items = [item('newer-streak', 1), item('late-note', 10, 117), item('older-streak', 20)]
    const seen = { lastReadAt: at(5), lastSeenRevision: 116 }

    expect(items.map((entry) => entry.key)).toEqual(['newer-streak', 'late-note', 'older-streak'])
    expect(items.filter((entry) => isUnread(entry, seen)).map((entry) => entry.key)).toEqual([
      'newer-streak',
      'late-note'
    ])
  })
})

// The first render must not depend on where the reader is. The server has no
// timezone to speak of, so an instant formatted locally there and locally in the
// browser can name two different days for the same node.
describe('timezone-free first render', () => {
  it('reads an instant as the same day whatever the reader timezone', () => {
    const instant = new Date('2026-08-28T15:10:55Z')
    expect(format(utcDayForLocalFormatting(instant), 'yyyy-MM-dd')).toBe('2026-08-28')
  })

  it('does not assume the offset survives crossing a DST boundary', () => {
    const instant = new Date('2026-04-24T00:00:00Z')
    expect(format(utcDayForLocalFormatting(instant), 'yyyy-MM-dd')).toBe('2026-04-24')
  })

  // The failure this prevents, spelled out: the same instant is already the next
  // day past UTC+12.
  it('would name a different day if formatted locally past UTC+12', () => {
    const local = new Date('2026-08-28T15:10:55Z').toLocaleDateString('en-CA', {
      timeZone: 'Pacific/Kiritimati'
    })
    expect(local).toBe('2026-08-29')
  })
})
