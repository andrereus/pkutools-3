<script setup lang="ts">
import type { PropType } from 'vue'
import { format } from 'date-fns'
import type { ChangelogEntry } from '../composables/useChangelogNotes'
import type { NewsEntry } from '../composables/useNewsContext'
import { entriesOfDay, entriesOfToday } from '../utils/day-digest'
import { isUnread } from '../utils/news-grouping'

// What happened on a diary day besides the log, as compact pills that each
// open the item in News, so an empty day is not a blank page. On today the
// day reaches back 24 hours.
const props = defineProps({
  /** The diary day, as yyyy-MM-dd. */
  date: { type: String, required: true },
  isToday: { type: Boolean, default: false },
  /** The release notes, loaded by the diary. */
  notes: { type: Array as PropType<ChangelogEntry[]>, default: () => [] }
})

const ENTRY_LIMIT = 3
const NOTE_EMOJI: Record<string, string> = { new: '✨', improved: '🔧', tip: '💡' }
const LATE_NOTE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000

const { t, locale } = useI18n()
const localePath = useLocalePath()
const { milestoneEntries, userIsAuthenticated } = useNewsContext()
const seenState = useNewsSeen()
const changelog = toRef(props, 'notes')

// What the reader has seen in News; until it has loaded, nothing counts as
// unread and no update arrived late.
const seen = computed(() =>
  seenState.ready.value
    ? { lastReadAt: seenState.lastReadAt.value, lastSeenRevision: seenState.lastSeenRevision.value }
    : null
)

// Unread as in News and the bell: newer than the reader's last News visit.
// Viewing the diary marks nothing as read.
const isEntryUnread = (entry: NewsEntry) => !!seen.value && isUnread(entry, seen.value)

// An update published behind its date arrives after the reader's last News
// visit but is dated before it, so its own day would hide it. It shows on
// today until News has been visited, then returns to the day it is dated.
// Only an update from the last week does: for a reader who hasn't opened News
// in months, an older one is no news of today.
const arrivedLate = (note: { revision: number; createdAt: number }) => {
  const state = seen.value
  return (
    state !== null &&
    state.lastReadAt !== null &&
    state.lastSeenRevision !== null &&
    note.revision > state.lastSeenRevision &&
    note.createdAt <= state.lastReadAt &&
    note.createdAt > now.value - LATE_NOTE_WINDOW_MS
  )
}

const noteEntries = computed<NewsEntry[]>(() => {
  const today = format(new Date(), 'yyyy-MM-dd')
  return changelog.value.map((note) => {
    const entry = {
      key: `note-${note.revision}`,
      kind: 'note' as const,
      createdAt: new Date(note.publishedAt).getTime(),
      revision: note.revision,
      category: note.category,
      title: (note[locale.value as 'de' | 'es' | 'fr'] ?? note.en).title
    }
    return arrivedLate(entry) ? { ...entry, date: today } : entry
  })
})

// Keeps today's 24-hour window moving while the diary stays open.
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  clock = setInterval(() => {
    now.value = Date.now()
  }, 60_000)
})
onUnmounted(() => clearInterval(clock))

const entries = computed(() => {
  if (!userIsAuthenticated.value) return []
  const all = [...milestoneEntries.value, ...noteEntries.value]
  return props.isToday ? entriesOfToday(all, now.value) : entriesOfDay(all, props.date)
})
const visibleEntries = computed(() => entries.value.slice(0, ENTRY_LIMIT))

const hiddenCount = computed(() => entries.value.length - visibleEntries.value.length)
// Opens News where the first item left out here is.
const moreLink = computed(() =>
  entries.value.length > ENTRY_LIMIT
    ? localePath({ name: 'news', hash: `#${entries.value[ENTRY_LIMIT]!.key}` })
    : localePath('news')
)

const emojiFor = (entry: NewsEntry) =>
  entry.kind === 'streak' ? '🔥' : (NOTE_EMOJI[entry.category ?? ''] ?? '✨')

const textFor = (entry: NewsEntry) =>
  entry.kind === 'streak' ? t('news.streak-title', { days: entry.count }) : entry.title

const pillClass =
  'inline-flex h-8 max-w-full items-center gap-1.5 rounded-full px-3 text-sm transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-sky-500'
</script>

<template>
  <section v-if="entries.length > 0" class="mb-6" :aria-label="$t('news.title')">
    <div class="flex items-center justify-between px-1">
      <h2 class="text-xs font-semibold tracking-wider text-gray-500 uppercase dark:text-gray-400">
        {{ $t('news.title') }}
        <!-- Today reaches back 24 hours, so late items from yesterday show on both days -->
        <span v-if="isToday" class="normal-case">{{ '(24h)' }}</span>
      </h2>
      <ActionChip v-if="hiddenCount > 0" :to="moreLink">
        {{ $t('diary.on-this-day-all', { count: entries.length }) }}
        <LucideChevronRight class="-mr-1 h-4 w-4" aria-hidden="true" />
      </ActionChip>
    </div>

    <ul class="mt-2 flex flex-wrap gap-2">
      <li v-for="entry in visibleEntries" :key="entry.key" class="max-w-[calc(50%-0.25rem)]">
        <NuxtLink
          :to="localePath({ name: 'news', hash: `#${entry.key}` })"
          :title="textFor(entry)"
          :class="[
            pillClass,
            'bg-black/2 text-gray-700 hover:bg-black/4 dark:bg-white/10 dark:text-gray-300 dark:hover:bg-white/15'
          ]"
        >
          <span class="shrink-0" aria-hidden="true">{{ emojiFor(entry) }}</span>
          <span class="min-w-0 truncate">{{ textFor(entry) }}</span>
          <span
            v-if="isEntryUnread(entry)"
            class="h-2 w-2 shrink-0 rounded-full bg-sky-500 dark:bg-sky-400"
          >
            <span class="sr-only">{{ $t('news.unread-item') }}</span>
          </span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
