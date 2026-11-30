import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref, watch } from 'vue'
import type { NewsEntry } from '../app/composables/useNewsContext'
import { useNewsBadge } from '../app/composables/useNewsBadge'
import { streakMilestones } from '../app/utils/milestones'

const context = {
  milestoneEntries: ref<NewsEntry[]>([])
}
const seen = {
  ready: ref(true),
  lastReadAt: ref<number | null>(null),
  lastSeenRevision: ref<number | null>(null)
}
// The server's newest release note.
const latestNote = ref({ at: 0, revision: 0 })

vi.mock('../app/composables/useNewsContext', () => ({ useNewsContext: () => context }))

beforeEach(() => {
  context.milestoneEntries.value = []
  seen.ready.value = true
  seen.lastReadAt.value = null
  seen.lastSeenRevision.value = null
  latestNote.value = { at: 0, revision: 0 }
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('useNewsSeen', () => seen)
  vi.stubGlobal('useRoute', () => ({ path: '/diary' }))
  vi.stubGlobal('useFetch', () => ({ data: latestNote, refresh: vi.fn() }))
})

afterEach(() => vi.unstubAllGlobals())

describe('News unread badge', () => {
  it('notifies for a release note until it has been seen', () => {
    latestNote.value = { at: 100, revision: 1 }
    const { hasUnread } = useNewsBadge()
    expect(hasUnread.value).toBe(true)
    seen.lastReadAt.value = 100
    seen.lastSeenRevision.value = 1
    expect(hasUnread.value).toBe(false)
  })

  it('notifies when a milestone is reached after a News visit earlier that day', () => {
    seen.lastReadAt.value = new Date(2026, 0, 3, 9).getTime()
    const { hasUnread } = useNewsBadge()
    expect(hasUnread.value).toBe(false)

    const createdAt = new Date(2026, 0, 3, 14).getTime()
    context.milestoneEntries.value = streakMilestones([
      '2026-01-01',
      '2026-01-02',
      { date: '2026-01-03', createdAt }
    ]).map((milestone) => ({
      ...milestone,
      key: `streak-${milestone.count}-${milestone.date}`,
      kind: 'streak'
    }))

    expect(hasUnread.value).toBe(true)
    seen.lastReadAt.value = createdAt
    expect(hasUnread.value).toBe(false)
  })

  it('waits for read-state restoration before notifying', () => {
    latestNote.value = { at: 100, revision: 1 }
    seen.ready.value = false
    const { hasUnread } = useNewsBadge()
    expect(hasUnread.value).toBe(false)
    seen.ready.value = true
    expect(hasUnread.value).toBe(true)
  })
})
