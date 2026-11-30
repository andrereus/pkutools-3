// Feed order, displayed dates and read state use each entry's time. Release
// notes also carry a revision so a note deployed after its displayed date can
// still be new without moving it out of chronological position.

export interface SeenEntry {
  key: string
  createdAt: number
  revision?: number
}

export interface SeenState {
  lastReadAt: number | null
  lastSeenRevision: number | null
}

export type NewsPostFilter = 'all' | 'note' | 'streak'

type NewsKind = 'note' | 'streak'

interface FilterableNewsItem {
  kind: NewsKind
}

export const NEWS_PAGE_SIZE = 20

export const filterNewsItems = <T extends FilterableNewsItem>(
  items: readonly T[],
  filter: NewsPostFilter
): T[] => (filter === 'all' ? [...items] : items.filter((item) => item.kind === filter))

export const emptySeen = (): SeenState => ({ lastReadAt: null, lastSeenRevision: null })

/** Values safe to compare, persist, and pass to Date. */
export const isNewsTimestamp = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/**
 * A timestamp covers ordinary chronological events. A release-note revision is
 * a second, independent check for a note that first appears behind that time.
 */
export const isUnread = (entry: SeenEntry, seen: SeenState): boolean => {
  const newerThanTime =
    isNewsTimestamp(entry.createdAt) &&
    (seen.lastReadAt === null || entry.createdAt > seen.lastReadAt)
  const newerRevision =
    isNewsTimestamp(entry.revision) &&
    (seen.lastSeenRevision === null || entry.revision > seen.lastSeenRevision)

  return newerThanTime || newerRevision
}

/**
 * The two monotonic positions covered by a visit. An item dated after `now`
 * has not been seen yet: counting it would move the marker into the future
 * and leave everything up to then looking read.
 */
export const seenAfterVisit = (items: SeenEntry[], now = Date.now()): SeenState => {
  const seen = emptySeen()
  for (const item of items) {
    if (isNewsTimestamp(item.createdAt) && item.createdAt <= now) {
      seen.lastReadAt =
        seen.lastReadAt === null ? item.createdAt : Math.max(seen.lastReadAt, item.createdAt)
    }
    if (isNewsTimestamp(item.revision)) {
      seen.lastSeenRevision =
        seen.lastSeenRevision === null
          ? item.revision
          : Math.max(seen.lastSeenRevision, item.revision)
    }
  }
  return seen
}

/** Signed-in feeds page; the public changelog remains complete for crawlers. */
export const visibleNewsItems = <T>(items: readonly T[], count: number, paginate: boolean): T[] =>
  paginate ? items.slice(0, count) : [...items]

/** Reveal a linked card without shrinking the part of the feed already visible. */
export const newsCountToReveal = (
  items: readonly { key: string }[],
  count: number,
  key: string
): number | null => {
  const index = items.findIndex((item) => item.key === key)
  return index === -1 ? null : Math.max(count, index + 1)
}

/**
 * Stable server-rendered calendar day for a real instant. The browser switches
 * to local formatting after hydration.
 */
export const utcDayForLocalFormatting = (value: Date): Date =>
  new Date(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), 12)
